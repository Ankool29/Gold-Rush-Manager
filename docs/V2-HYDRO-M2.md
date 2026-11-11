# Hydrologie évolutive V2 — GÉO-02E / M2

**Statut** : terminé. 32/32 tests ; empreintes legacy strictement identiques
sur les 5 graines. Le générateur V2 n'est **toujours pas disponible** ;
`legacy` reste le moteur par défaut et la référence. M2 n'est pas branché sur
`src/pipeline.js` et ne modifie ni le gameplay ni l'interface tactile. M3
s'appuie depuis sur cette hydrologie ; voir `docs/V2-EROSION-M3.md`.

---

## 1. Portée

M2 fournit un calcul hydrologique déterministe à partir de la surface réelle de
`GeologyState` :

- remplissage des dépressions par priorité-flood ;
- directions d'écoulement multi-flux (MFD) et récepteur D8 dominant ;
- accumulation de flux, débits et bassins versants ;
- identification et classification des dépressions ;
- extraction du réseau, ordre de Strahler et hiérarchie tronc/secondaire/mineur ;
- bilan d'eau et métriques de diagnostic ;
- historique des réseaux par période, avec différences entre périodes.

M2 ne réalise pas :

- le transport ou le dépôt de sédiments ;
- l'érosion de roche mère et la production sédimentaire ;
- le dépôt automatique de strates ;
- le transport, le dépôt ou le recyclage de l'or ;
- les terrasses, paléochenaux exploitables ou la prospection ;
- la boucle complète de périodes ni le générateur V2.

Ces éléments relèvent de M3 et des missions suivantes.

---

## 2. Fichiers et exports

| Fichier | Rôle |
|---|---|
| `src/v2/hydrology.js` | calcul pur de l'hydrologie, validation |
| `src/v2/hydrologyState.js` | état hydrologique par période, historique, différences |
| `src/v2/constants.js` | `EVENT_TYPE.HYDROLOGY`, `TOLERANCE.water` |
| `src/v2/index.js` | exports publics |

Exports publics :

```js
import {
  computeHydrology,
  validateHydrology,
  HydrologyState,
  diffHydrology,
} from "./src/v2/index.js";
```

---

## 3. API `computeHydrology`

```js
const hydrology = computeHydrology({
  surface,          // Float32Array ou Float64Array, size * size
  size,             // entier > 0
  cellMeters,       // taille d'une cellule, mètres
  boundary,         // "open" (défaut) ou "closed"
  outlets,          // indices d'exutoires supplémentaires, optionnel
  epsilon,          // incrément de remplissage, mètres
  channelThreshold, // seuil d'accumulation du réseau, cellules-équivalentes
  artifactVolume,   // volume sous lequel une dépression est un artefact, m³
  flowExponent,     // exposant MFD, sans dimension
  minSlope,         // pente minimale d'écoulement, m/m
  runoff,           // ruissellement par cellule, unités arbitraires
});
```

### 3.1 Options et valeurs par défaut

| Option | Défaut | Rôle |
|---|---|---|
| `boundary` | `"open"` | toutes les cellules de bord sont des exutoires |
| `outlets` | `null` | exutoires explicites, ajoutés au bord ouvert |
| `epsilon` | `1e-4 m` | évite les surfaces plates après remplissage |
| `channelThreshold` | `max(4, floor(cellCount / 1024))` | seuil du réseau |
| `artifactVolume` | `1e-3 m³` | seuil des dépressions artefactuelles |
| `flowExponent` | `1.1` | concentration du MFD |
| `minSlope` | `1e-9` | pente minimale pour un voisin aval |
| `runoff` | `1` | apport uniforme par cellule |

Avec une grille 256 × 256, le seuil de réseau par défaut est `64`
cellules-équivalentes.

### 3.2 Sortie principale

| Champ | Type | Rôle |
|---|---|---|
| `surface` | `Float32Array` | copie de la surface d'entrée ; limite de précision conservée même si l'entrée est en `Float64` |
| `filled` | `Float64Array` | surface après remplissage, m |
| `flow.weights` | `Float64Array` | poids MFD par cellule et par direction |
| `flow.dirs` | `Uint8Array` | masque binaire des directions MFD |
| `down` | `Int32Array` | récepteur D8 dominant, `-1` si terminal |
| `flowWeights` | `Float64Array` | alias direct de `flow.weights` |
| `flowDirs` | `Uint8Array` | alias direct de `flow.dirs` |
| `accum` | `Float64Array` | accumulation, cellules-équivalentes |
| `discharge` | `Float64Array` | débit relatif, `accum × cellArea × runoff` |
| `basinId` | `Int32Array` | identifiant de bassin par cellule |
| `basins` | array | métadonnées des bassins |
| `depressionId` | `Int32Array` | identifiant de dépression, `-1` sinon |
| `depressionMask` | `Uint8Array` | masque des cellules en dépression |
| `depressions` | array | dépressions classées |
| `lakes` | object | `{ mask, level, depressions }` |
| `network` | object | réseau extrait et hiérarchisé |
| `outlets` | `Int32Array` | cellules terminales de type exutoire |
| `sinks` | `Int32Array` | cellules terminales sans exutoire |
| `mainOutlet` | number | exutoire au plus grand bassin, `-1` sinon |
| `mainSink` | number | puits au plus grand bassin, `-1` sinon |
| `balance` | object | bilan d'eau |
| `metrics` | object | métriques agrégées |
| `fingerprint` | object | empreintes FNV-1a des champs principaux |
| `sinkMask` | `Uint8Array` | masque des cellules terminales |

### 3.3 Réseau

`network` contient :

| Champ | Rôle |
|---|---|
| `mask` | cellules dont `accum >= channelThreshold` |
| `order` | ordre de Strahler, 0 hors réseau |
| `streamClass` | 3 = tronc, 2 = secondaire, 1 = mineur |
| `mainStemMask`, `secondaryMask`, `minorMask` | masques de classe |
| `mainOutlet`, `mainTerminal` | terminal principal du réseau |
| `channelThreshold` | seuil effectif |
| `cellCount`, `mainStemCellCount`, `secondaryCellCount`, `minorCellCount` | compteurs |
| `maxOrder` | ordre maximal |
| `area` | surface du réseau, m² |
| `discharge` | débit relatif au terminal principal |

### 3.4 Dépressions

Chaque dépression contient :

| Champ | Rôle |
|---|---|
| `type` | `"overflow"`, `"closed"` ou `"artifact"` |
| `cellCount`, `cells` | cellules membres |
| `area` | surface, m² |
| `volume` | volume stocké, m³ ; `0` si inconnu |
| `volumeKnown` | `true` pour un remplissage calculé |
| `meanDepth`, `maxDepth` | profondeurs moyennes et maximales, m |
| `spillElevation` | altitude de débordement ou de bord, m |
| `spillCell` | cellule de débordement, ou `null` |
| `outletCell` | exutoire de débordement, ou `null` |
| `basinId` | bassin associé, `-1` si inconnu |
| `retainsWater` | `false` pour un artefact |

---

## 4. API `HydrologyState`

```js
const hydrologyState = new HydrologyState({
  geology,
  seed: null,
  boundary: "open",
  outlets: null,
  epsilon: 1e-4,
  channelThreshold: null,
  artifactVolume: 1e-3,
  flowExponent: 1.1,
  minSlope: 1e-9,
  runoff: 1,
  retainHistoryFields: true,
});

const { hydrology, record, recomputed } =
  hydrologyState.recompute({ period: 1, reason: "initiale" });
```

`recompute()` :

- utilise `period` fourni ou `geology.currentPeriod` ;
- refuse une période antérieure à la période hydrologique courante ;
- la copie de surface reste en `Float32Array` : les variations d'altitude
  inférieures à l'ULP Float32 ne sont pas visibles par l'hydrologie avant de
  s'accumuler ; les autres champs hydrologiques restent en `Float64` ;
- évite un recalcul si la période et l'empreinte de surface sont identiques et
  qu'aucune option hydrologique n'est fournie, sauf avec `force: true` ;
- ajoute un événement `EVENT_TYPE.HYDROLOGY` dans `geology.events` ;
- conserve un enregistrement d'historique ;
- retourne `{ hydrology, record, recomputed }`.

Autres méthodes :

| Méthode | Rôle |
|---|---|
| `getNetwork(period)` | dernier enregistrement de la période, ou `null` |
| `getHistory()` | copie de la liste des enregistrements |
| `getCurrent()` | hydrologie courante |
| `validate()` | validation de l'hydrologie courante |
| `snapshot()` | résumé sérialisable de l'historique |

### 4.1 Enregistrement d'historique

Chaque `record` contient :

- `period`, `eventId`, `reason`, `surfaceHash` ;
- `metrics`, `fingerprint` ;
- `changes` : différences avec l'état précédent ;
- `fields` : `surface`, `filled`, `down`, `accum`, `basinId`,
  `depressionId`, `networkMask` si `retainHistoryFields` vaut `true` ;
- `historyIndex`.

`changes` contient :

- `changedFlowCellCount`, `watershedChangedCellCount` ;
- `abandonedReachCells`, `newReachCells` ;
- `captureCells`, `captureOldBasins`, `captureNewBasins` ;
- `outletChanges` ;
- `mainStemChanged`.

`diffHydrology(previous, next)` peut être utilisé directement. Il exige des
hydrologies de même taille.

---

## 5. Algorithmes

### 5.1 Remplissage des dépressions

Priorité-flood 8-connexe depuis les exutoires. Les exutoires prennent leur
altitude de surface ; chaque cellule visitée prend
`max(surface, altitude_du_précédent + epsilon)`. Le résultat `filled` est une
surface sans cuvette fermée **par rapport aux exutoires choisis**.

### 5.2 Directions d'écoulement

Pour chaque cellule non-exutoire :

1. calculer la pente vers chaque voisin 8-connexe sur `filled` ;
2. retenir les voisins strictement plus bas que `minSlope` ;
3. pondérer par `(pente / distance)^flowExponent` ;
4. normaliser les poids à 1 ;
5. choisir comme récepteur D8 le voisin de poids maximal, avec égalité
   départagée par l'ordre fixe des directions.

Le MFD transporte l'eau vers plusieurs voisins ; le D8 sert de topologie
principale pour les bassins et le réseau. Une cellule sans voisin plus bas est
terminale.

### 5.3 Accumulation et bassins

Les cellules sont traitées de l'altitude `filled` la plus haute vers la plus
basse. Chaque cellule contribue pour `1` et répartit son accumulation selon les
poids MFD. Chaque terminal définit un bassin ; les cellules remontent vers leur
récepteur D8 pour recevoir l'identifiant du bassin.

Un terminal est un `outlet` s'il est dans le masque des exutoires, sinon un
`sink`. Le bassin principal est celui dont l'exutoire a la plus grande
accumulation.

### 5.4 Dépressions

- **Mode avec exutoires** : les cellules où `filled - surface > 1e-6 m` sont
  marquées, regroupées en composantes 8-connexes. Une dépression est
  `overflow` si un exutoire de débordement est trouvé, `closed` sinon, et
  `artifact` si elle ne contient qu'une cellule ou si son volume est inférieur
  à `artifactVolume`.
- **Mode sans exutoire** : aucune surface n'est remplie ; les puits terminaux
  internes sont des dépressions fermées. Les puits situés sur le bord du
  domaine sont traités comme stockage de bord, pas comme dépressions.

Le volume d'une dépression ouverte est `Σ (filled - surface) × cellArea`. Le
volume d'une dépression fermée sans exutoire n'est pas calculé : `volumeKnown`
vaut `false`.

### 5.5 Réseau

Le réseau est l'ensemble des cellules dont `accum >= channelThreshold`.
L'ordre de Strahler est calculé par un tri topologique sur les liens réseau :
une cellule sans amont est d'ordre 1 ; un confluent de deux amonts d'ordre
maximal augmente l'ordre de 1 ; sinon l'ordre maximal est conservé.

La classe d'un cours d'eau est :

- `3` si son ordre égale `maxOrder` (tronc) ;
- `2` si son ordre vaut `maxOrder - 1` et `maxOrder >= 2` ;
- `1` sinon.

### 5.6 Bilan d'eau

Chaque cellule apporte `1` unité. Le bilan compare :

- `inputCells = cellCount` ;
- `outletAccum + sinkAccum` aux terminaux ;
- `residual = cellCount - terminalAccum`.

Les débits sont obtenus en multipliant par `cellArea × runoff`. Le résidu est
également exprimé en débit.

### 5.7 Empreintes

Les empreintes FNV-1a couvrent `surface`, `filled`, `down`, `accum`, `basinId`,
`depressionId` et `networkMask`. Elles servent au déterminisme et à la
comparaison de périodes.

---

## 6. Unités, hypothèses et limites

### 6.1 Unités

| Grandeur | Unité |
|---|---|
| altitude, remplissage, profondeur | mètre (m) |
| `cellMeters` | mètre (m) |
| surface de cellule, `area` | mètre carré (m²) |
| volume de dépression | mètre cube (m³) |
| `accum`, `channelThreshold` | cellules-équivalentes |
| `discharge` | m³ par unité de temps relative, avec `runoff = 1` |
| `flowWeights` | fraction sans dimension, 0–1 |
| ordre de Strahler | entier sans dimension |
| période | entier relatif, sans durée absolue |

Aucune échelle de temps absolue n'est définie. `runoff` est un apport uniforme
par cellule ; sa valeur physique devra être calibrée en M3/M4.

### 6.2 Hypothèses

- Régime permanent : une seule étape de routage par période.
- Ruissellement uniforme : chaque cellule contribue pour la même quantité.
- Pas de précipitation, évaporation, infiltration ni stockage transitoire.
- Pas de routage hydraulique, de Manning, de rugosité ni de crue.
- Pas de sédiments, d'érosion de berges ni de dépôt.
- Le MFD est calculé sur la surface remplie ; le D8 dominant sert de topologie.
- Le mode `open` considère toutes les cellules de bord comme des exutoires.
- Le mode `closed` sans exutoire ne remplit pas les cuvettes ; les puits de
  bord sont du stockage de bord et ne sont pas classés comme dépressions.
- Les dépressions d'une seule cellule ou de volume inférieur à
  `artifactVolume` sont des artefacts de discrétisation et ne retiennent pas
  l'eau dans le réseau.
- Aucun aléa : le calcul est entièrement déterministe et ne dépend que de la
  surface et des options.

### 6.3 Limites scientifiques

- Modèle simplifié, non validé scientifiquement.
- La priorité-flood crée des surfaces plates artificielles ; `epsilon` les
  incline, mais peut déplacer finement les crêtes de partage.
- Le récepteur D8 peut produire des chemins en escalier ; le MFD limite la
  concentration mais ne remplace pas un modèle hydraulique.
- Les dépressions fermées n'ont pas de volume calculé sans niveau d'eau imposé.
- Aucune calibration sur des bassins réels, aucune mesure Android.
- Les périodes sont relatives ; M2 ne fournit pas de chronologie absolue.
- M2 ne doit pas être utilisé pour interpréter des teneurs, des terrasses ou
  des placers : ces objets ne sont pas encore produits.

### 6.4 Performances observées

Mesure locale Node.js sur une grille 256 × 256, cellules de 4 m :

- `computeHydrology` : environ 195 ms ;
- `validateHydrology` : environ 19 ms ;
- mémoire résidente du processus : environ 63 Mo.

Ces valeurs sont indicatives et doivent être revérifiées sur Android. L'état
courant utilise des tableaux `Float64` pour `filled`, `accum`, `flowWeights` et
`discharge` afin de préserver le bilan d'eau. L'historique complet conserve
environ 2 Mo de champs par période sur 256 × 256 ; `retainHistoryFields:
false` réduit cet historique aux métriques et empreintes.

---

## 7. Tests

`npm test` exécute **32 tests**, dont 4 nouveaux tests M2 :

- déterminisme, directions descendantes, poids MFD, réseau et validations
  d'entrée ;
- absence de cycles, bassins et conservation de l'eau sur quatre topographies ;
- dépressions ouvertes, fermées et artefacts ;
- capture et conservation de l'historique après un dépôt puis une érosion
  (intégration `GeologyState` + `HydrologyState`).

Les tests legacy existants restent inchangés. Les cinq graines de référence
conservent exactement leurs empreintes et `audit/legacy-reference.json` n'est
pas régénéré (SHA-256 inchangé).

---

## 8. Interfaces préparées pour M3

M3 pourra consommer, sans modifier M2 :

- `computeHydrology({ surface, size, cellMeters, ... })` pour recalculer après
  une érosion ;
- `HydrologyState.recompute({ period, reason })` pour conserver l'historique ;
- `hydrology.accum`, `hydrology.discharge`, `hydrology.network.mask`,
  `hydrology.basinId`, `hydrology.depressions` et `hydrology.outlets` pour
  localiser l'érosion, le transport et les dépôts ;
- `hydrology.fingerprint` et `record.changes` pour l'audit des périodes ;
- `EVENT_TYPE.HYDROLOGY` et `geology.events` pour la chronologie.

Contrat attendu pour M3 :

1. modifier la surface via `GeologyState` ;
2. appeler `HydrologyState.recompute()` après chaque modification ;
3. ne pas modifier les tableaux hydrologiques en place ;
4. utiliser les exports publics de `src/v2/index.js` ;
5. définir explicitement les unités de temps et de ruissellement avant toute
   production sédimentaire ;
6. ne pas activer le générateur V2 dans le jeu avant la fin du cycle M3–M7.

M3 a depuis ajouté l'érosion de roche mère et la production sédimentaire à
partir des strates, avec un registre d'or fin/grossier ; la déplétion des
sources reste hors périmètre. Voir `docs/V2-EROSION-M3.md`. M4 devra ajouter le
transport, le dépôt et l'empilement des strates. Aucun de ces éléments n'est
inclus dans M2.
