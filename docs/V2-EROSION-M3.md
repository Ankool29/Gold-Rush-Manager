# Érosion géologique et production sédimentaire V2 — GÉO-02F / M3

**Statut** : implémentation M3 terminée et testée localement, en attente de
validation utilisateur. Le générateur V2 n'est **toujours pas disponible** ;
`legacy` reste le moteur par défaut et la référence. M3 n'est pas branché sur
`src/pipeline.js` et ne modifie ni le gameplay ni l'interface tactile.

---

## 1. Portée

M3 ajoute une passe d'érosion déterministe au-dessus de `GeologyState` et de
l'hydrologie M2 :

- calcul d'un plan d'érosion à partir du réseau, du débit et de la pente ;
- incision verticale avec résistance lithologique ;
- érosion latérale limitée aux berges hors réseau ;
- retrait des strates du haut vers le bas, partiel ou complet, sur plusieurs
  couches ;
- érosion de la roche mère après épuisement des sédiments ;
- mise à jour de la surface et recalcul de l'hydrologie après érosion ;
- production d'un registre sédimentaire explicite, avec volume, masse, origine,
  lithologie, classe granulométrique, or fin/grossier, événement et période ;
- conservation des événements et de l'historique par période.

M3 ne réalise pas :

- le transport de sédiments entre cellules ; il est réalisé par M4
  (`SedimentationState`, `routeSediment`) ;
- le dépôt automatique de strates ; il est réalisé par M4 ;
- les terrasses, paléochenaux complets ou la migration de chenaux ;
- le tri, la concentration ou le dépôt de l'or ;
- la déplétion des sources géologiques : l'or libéré provient des strates
  érodées, pas encore d'un modèle de veines ou de sources ;
- la génération V2 jouable ni le branchement dans `pipeline.js` ;
- l'interface tactile ou l'adaptateur legacy → strates.

Ces éléments relèvent de M4 à M7. Le registre produit par M3 est consommé par
M4 ; voir `docs/V2-SEDIMENTATION-M4.md`.

---

## 2. Fichiers et exports

| Fichier | Rôle |
|---|---|
| `src/v2/erosion.js` | plan d'érosion, application verticale/latérale, érosion de roche mère |
| `src/v2/erosionState.js` | séquence hydrologie → érosion → hydrologie, historique et validation |
| `src/v2/sedimentLedger.js` | registre SoA des sédiments produits, interface M4 |
| `src/v2/geologyState.js` | `erodeBedrock`, budgets roche mère, validation |
| `src/v2/constants.js` | matériaux, classes, mécanismes, propriétés, défauts, tolérances |
| `src/v2/index.js` | exports publics M3 |

Exports publics :

```js
import {
  computeErosionPlan,
  applyErosionPlan,
  erodeTerrain,
  ErosionState,
  SedimentLedger,
  EROSION_DEFAULTS,
  EROSION_MECHANISM,
  GRAIN_CLASS,
  MATERIAL,
  MATERIAL_PROPERTIES,
} from "./src/v2/index.js";
```

---

## 3. Modèle d'érosion

### 3.1 Puissance de crue

Pour chaque cellule du réseau avec un récepteur aval :

```text
P = (Q / Qref)^a × (S / Sref)^b
```

- `Q` : débit relatif M2 (`hydrology.discharge`) ;
- `S` : pente vers le récepteur D8, calculée sur `hydrology.filled` ;
- `Qref` : `cellArea × max(1, channelThreshold)` par défaut ;
- `Sref` : `referenceSlope`, `0.02 m/m` par défaut ;
- `a` : `dischargeExponent`, `0.5` par défaut ;
- `b` : `slopeExponent`, `1` par défaut.

Une cellule n'entre dans le plan que si elle est dans `network.mask`, possède un
récepteur, a une pente strictement positive et vérifie
`P >= minStreamPower`.

### 3.2 Profondeur potentielle et résistance

La puissance est convertie en profondeur potentielle :

```text
D = baseDepth × P
```

Chaque lithologie oppose une résistance :

```text
capacité d'une couche = D × erodibility
```

La profondeur réellement retirée est plafonnée par :

- l'épaisseur de la couche ;
- `maxDepthPerPeriod` pour les sédiments ;
- `maxBedrockDepthPerPeriod` pour la roche mère ;
- l'épuisement de la profondeur potentielle.

Le retrait se fait toujours **du haut vers le bas**. Une couche partiellement
érodée arrête la passe : les couches inférieures ne sont pas contournées. Une
couche non érodable (`erodibility <= 0`) protège les couches situées dessous.
Les marqueurs de discordance à épaisseur nulle sont traversés et retirés par
`GeologyState.erode()`.

### 3.3 Propriétés des matériaux

| Lithologie | Classe | Densité des grains (kg/m³) | Érodabilité |
|---|---|---:|---:|
| Roche mère | `ROCK` | 2 700 | 0,05 |
| Gravier | `GRAVEL` | 2 650 | 0,70 |
| Sable | `SAND` | 2 650 | 1,00 |
| Limon | `SILT` | 2 650 | 0,55 |
| Argile | `CLAY` | 2 600 | 0,30 |
| Matière organique | `ORGANIC` | 1 400 | 1,20 |
| Aucune | `MIXED` | 0 | 0 |

Les valeurs sont des **hypothèses de calibration**, pas des mesures de
terrain.

### 3.4 Érosion latérale

L'érosion latérale n'est appliquée qu'après une incision verticale réussie :

- la cellule source doit avoir retiré plus que `TOLERANCE.thickness` ;
- le voisin doit être hors réseau hydrologique ;
- la berge doit être plus haute que le fond du chenal d'au moins
  `lateralMinBankHeight` ;
- la puissance latérale vaut
  `(profondeur_verticale / baseDepth) × lateralFraction × facteur_pente`,
  avec `facteur_pente = min(1, pente_berge / referenceSlope)` ;
- seule la puissance maximale parmi les chenaux voisins est retenue ;
- les plafonds `maxLateralDepthPerPeriod` et
  `maxLateralBedrockDepthPerPeriod` s'appliquent.

L'érosion latérale est volontairement limitée : elle ne crée pas de chenal
secondaire, ne transporte pas les sédiments et ne dépose rien.

### 3.5 Roche mère

Après le retrait des strates, la profondeur potentielle restante peut éroder la
roche mère. `GeologyState.erodeBedrock()` :

- enregistre un événement `BEDROCK_EROSION` ;
- met à jour `bedrockTop` et la surface ;
- alimente `budgets.bedrock` en volume, volume solide et masse ;
- ne libère aucun or : la roche mère M3 est stérile par hypothèse.

---

## 4. Paramètres et unités

| Paramètre | Défaut | Unité | Rôle |
|---|---:|---|---|
| `baseDepth` | 0,5 | m | profondeur pour `P = 1` |
| `maxDepthPerPeriod` | 2 | m | plafond sédimentaire par cellule et période |
| `maxBedrockDepthPerPeriod` | 0,2 | m | plafond roche mère par cellule et période |
| `dischargeExponent` | 0,5 | — | exposant du débit |
| `slopeExponent` | 1 | — | exposant de la pente |
| `referenceDischarge` | `null` | m³ / temps relatif | débit de référence ; dérivé si nul |
| `referenceSlope` | 0,02 | m/m | pente de référence |
| `minStreamPower` | 0,05 | — | seuil de puissance |
| `lateralFraction` | 0,1 | — | fraction latérale de la profondeur verticale |
| `lateralMinBankHeight` | 0,25 | m | hauteur minimale de berge |
| `maxLateralDepthPerPeriod` | 0,5 | m | plafond latéral sédimentaire |
| `maxLateralBedrockDepthPerPeriod` | 0,05 | m | plafond latéral roche mère |

La période est un entier relatif sans durée absolue. Le débit reste un débit
**relatif** M2 : M3 ne définit toujours pas d'échelle hydraulique absolue.

---

## 5. API

### 5.1 `computeErosionPlan`

```js
const plan = computeErosionPlan({
  geology,
  hydrology,
  options: {
    baseDepth: 0.5,
    maxDepthPerPeriod: 2,
  },
});
```

Retourne `{ cells, config, referenceDischarge, referenceSlope }`. Chaque
cellule du plan contient `cell`, `receiver`, `slope`, `discharge` et `power`.
Le plan est déterministe et ne modifie aucun état.

### 5.2 `applyErosionPlan`

```js
const applied = applyErosionPlan({
  geology,
  hydrology,
  plan,
  period: 3,
});
```

Retourne :

- `results` : cellules incisées verticalement ;
- `lateralResults` : berges érodées latéralement ;
- `materials` : enregistrements prêts pour `SedimentLedger` ;
- `surfaceChanged` : indique si un recalcul hydrologique est nécessaire ;
- `verticalRemoved`, `stats`.

### 5.3 `erodeTerrain`

```js
const applied = erodeTerrain({
  geology,
  hydrology,
  period: 3,
  options: {},
});
```

Combine `computeErosionPlan` et `applyErosionPlan`.

### 5.4 `ErosionState`

```js
const erosion = new ErosionState({
  geology,
  hydrologyState,          // optionnel
  sediment,                // optionnel
  erosionOptions: {},
  hydrologyOptions: {},
});

const { result, record, hydrologyBefore, hydrologyAfter } =
  erosion.erodePeriod({ period: 3, reason: "période 3" });
```

`erodePeriod()` applique la séquence suivante, en une seule passe :

1. recalcul hydrologique avant érosion ;
2. calcul du plan ;
3. application aux strates et à la roche mère ;
4. mise à jour de la surface par `GeologyState` ;
5. recalcul hydrologique après érosion si la surface a changé ;
6. ajout des sédiments au registre et enregistrement de l'historique.

Autres méthodes :

| Méthode | Rôle |
|---|---|
| `getHistory()` | copie des enregistrements d'érosion |
| `getCurrent()` | dernier résultat complet |
| `getHydrology()` | état hydrologique M2 |
| `getSediment()` | registre sédimentaire M4 |
| `snapshot()` | résumé sérialisable |
| `validate()` | validation géologie, hydrologie, registre et bilans |

L'historique contient notamment la période, la raison, les identifiants
d'événements hydrologiques avant/après, les empreintes de surface, les
identifiants d'érosion, le nombre de cellules érodées, les volumes, masses et
or retirés, ainsi que les métriques hydrologiques avant/après.

---

## 6. Registre sédimentaire

`SedimentLedger` est un stockage SoA dynamique. Chaque enregistrement contient :

| Champ | Rôle |
|---|---|
| `eventId` | événement `EROSION` ou `BEDROCK_EROSION` |
| `period` | période de l'érosion |
| `cell` | origine spatiale |
| `origin` | `SEDIMENT` ou `BEDROCK` |
| `process` | processus de la strate ou `ROCK` |
| `litho` | lithologie source |
| `grainClass` | classe granulométrique |
| `mechanism` | `VERTICAL` ou `LATERAL` |
| `partial` | couche partiellement érodée |
| `bulkVolume` | volume en place retiré, m³ |
| `solidVolume` | volume solide, m³ |
| `mass` | masse solide, kg |
| `goldFine` | or fin libéré, g |
| `goldCoarse` | or grossier libéré, g |

Relations :

```text
solidVolume = bulkVolume × (1 − porosité)      pour les sédiments
solidVolume = bulkVolume                        pour la roche mère
mass = solidVolume × densité des grains
```

Méthodes : `push`, `record`, `forEach`, `byEvent`, `byCell`, `totals`,
`snapshot`, `validate`. `totals()` ventile par origine et par classe
granulométrique ; `snapshot()` regroupe aussi par événement.

---

## 7. Conservation et validation

`ErosionState.validate()` vérifie :

- la géologie (`GeologyState.validate()`) ;
- l'hydrologie courante (`validateHydrology()`) ;
- le registre (`SedimentLedger.validate()`) ;
- l'égalité entre le volume du registre et
  `budgets.sediment.erodedBulkVolume + budgets.bedrock.erodedBulkVolume` ;
- l'égalité de l'or fin/grossier avec les budgets d'or érodé ;
- l'égalité de la masse de roche mère avec `budgets.bedrock.erodedMass` ;
- l'absence de volumes, masses ou or négatifs, NaN ou infinis.

Limite explicite : M1 ne stocke pas de masse sédimentaire par strate. La masse
des sédiments est donc calculée dans le registre à partir du volume solide et
de la densité des grains ; elle n'est pas comparée à un budget de masse
géologique équivalent. Le registre est la source de vérité pour la masse
sédimentaire M4.

---

## 8. Interfaces préparées pour M4

M4 consomme désormais :

- `ErosionState.getSediment()` : registre complet, avec `byEvent`, `byCell`,
  `totals` et `snapshot` ;
- `ErosionState.getHydrology().getCurrent()` : réseau après érosion ;
- `ErosionState.getHistory()` : bilan et empreintes par période ;
- `geology.getColumn(cell)` et `geology.events` : état et chronologie ;
- `result.materials` : production d'une passe avant insertion dans le registre.

M4 ajoute le transport, le dépôt, l'export et l'empilement des strates ; voir
`docs/V2-SEDIMENTATION-M4.md`.
M3 ne doit pas être utilisé pour interpréter des placers, des terrasses ou des
teneurs : le tri et la concentration de l'or ne sont pas encore simulés.

---

## 9. Tests

`npm test` exécute **41 tests**, dont 9 nouveaux tests M3 :

- plan d'érosion dépendant du réseau, du débit et de la pente ;
- différence meubles / roche mère ;
- érosion partielle, complète et multi-strates du haut vers le bas ;
- relief, surface et réseau cohérents après érosion ;
- conservation des volumes, masses, or et traçabilité ;
- déterminisme et stabilité sur plusieurs événements ;
- érosion latérale sous conditions, hors réseau ;
- plusieurs topographies et cas limites ;
- registre sédimentaire exploitable par M4.

Les tests legacy restent inchangés. Les cinq graines de référence conservent
exactement leurs empreintes et `audit/legacy-reference.json` n'est pas
régénéré (SHA-256 inchangé).

---

## 10. Limites scientifiques

- Modèle simplifié de stream power, non calibré sur des bassins réels.
- Pas de transport, de dépôt, d'export ni de remaniement : les sédiments
  produits restent dans le registre.
- Pas de tri granulométrique, de concentration aurifère ni de piège
  sédimentaire.
- Pas de terrasses, de paléochenaux exploitables ni de migration de chenaux.
- Pas de modèle hydraulique, de Manning, de crue ni de durée absolue.
- La roche mère est stérile en M3 ; l'or provient uniquement des strates déjà
  déposées.
- Aucune déplétion de sources géologiques : le couplage sources → or →
  sédiments relève de M6.
- Les propriétés des matériaux sont des hypothèses de calibration.
- Aucune mesure de performance Android pour M3.
- Aucune validation de terrain ; voir `docs/RAPPORT.md`.
