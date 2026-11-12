# Transport, tri et dépôt chronologique des sédiments V2 — GÉO-02G / M4

**Statut** : implémentation M4 terminée, validée. Le générateur V2 n'est
**toujours pas disponible** ; `legacy` reste le moteur par défaut et la
référence. M4 n'est pas branché sur `src/pipeline.js` et ne modifie ni le
gameplay ni l'interface tactile.

---

## 1. Portée

M4 consomme le registre sédimentaire produit par M3 et ajoute une passe de
transport/dépôt déterministe au-dessus de `GeologyState` et de l'hydrologie M2 :

- ingestion des nouveaux enregistrements du `SedimentLedger` ;
- transport le long du réseau hydrologique réel, cellule par cellule ;
- capacité de transport dépendante du débit, de la pente et de la classe
  granulométrique ;
- distinction suspension / charriage ;
- tri naturel : le gravier et les roches se déposent avant le sable, qui se
  dépose avant le limon et l'argile ;
- dépôt dans les zones calmes : chenal, barre, plaine d'inondation, lac,
  bassin fermé ;
- export explicite aux exutoires ouverts ;
- stocks en transit persistants entre périodes ;
- création de vraies strates datées, avec événement de dépôt et référence à
  l'événement d'érosion source ;
- modification de la surface, puis recalcul de l'hydrologie ;
- bilans de matière et d'or vérifiables.

M4 ne réalise pas :

- les terrasses, les paléochenaux et la migration de chenaux (M5) ;
- la concentration préférentielle de l'or, les pièges et la remobilisation
  avancée (M6) ;
- la déplétion des sources géologiques et les veines aurifères (M6) ;
- la génération V2 jouable ni le branchement dans `pipeline.js` (M7) ;
- l'interface tactile ou l'adaptateur legacy → strates.

---

## 2. Fichiers et exports

| Fichier | Rôle |
|---|---|
| `src/v2/sedimentTransport.js` | capacité de transport, routage D8, tri, dépôt, export |
| `src/v2/transportLedger.js` | registre des paquets de sédiment, stocks en transit, dépôts et exports |
| `src/v2/sedimentationState.js` | séquence hydrologie → transport → dépôt → surface → hydrologie |
| `src/v2/geologyState.js` | `addDeposit` accepte des métadonnées d'événement (`eventData`) |
| `src/v2/constants.js` | modes de transport, propriétés granulométriques, défauts M4, `LITHO.ROCK` |
| `src/v2/index.js` | exports publics M4 |

Exports publics :

```js
import {
  SedimentationState,
  SedimentTransportLedger,
  computeTransportCapacity,
  routeSediment,
  SEDIMENTATION_DEFAULTS,
  TRANSPORT_MODE,
  TRANSPORT_MODE_NAMES,
  TRANSPORT_PROPERTIES,
  TRANSPORT_STATUS,
  TRANSPORT_STATUS_NAMES,
} from "./src/v2/index.js";
```

---

## 3. Séquence M4

La séquence complète d'une période est :

1. hydrologie avant érosion ;
2. érosion M3 et production des sédiments ;
3. hydrologie après érosion ;
4. ingestion des nouveaux enregistrements du registre M3 ;
5. transport et dépôt en utilisant l'hydrologie **avant dépôt** ;
6. application des dépôts et mise à jour des strates et de la surface ;
7. recalcul de l'hydrologie après dépôt ;
8. enregistrement des événements et des bilans.

`ErosionState` et `SedimentationState` peuvent partager la même instance de
géologie, d'hydrologie et de registre sédimentaire :

```js
const erosion = new ErosionState({ geology, hydrologyOptions: { ... } });
const sedimentation = new SedimentationState({ erosionState: erosion });

erosion.erodePeriod({ period: 3 });
sedimentation.depositPeriod({ period: 3 });
```

Le transport est calculé avant toute modification de surface. Les dépôts d'une
même période ne modifient donc pas le routage des autres paquets de la même
période. C'est un choix explicite pour éviter les rétroactions dépendantes de
l'ordre des paquets.

---

## 4. Modèle de transport

### 4.1 Capacité de transport

Pour une cellule et une classe granulométrique :

```text
E = (Q / Qref)^a × (S / Sref)^b
capacité = capacityScale × referenceThickness × cellArea × E
```

- `Q` : débit relatif M2 (`hydrology.discharge`) ;
- `S` : pente vers le récepteur D8, calculée sur `hydrology.filled` ;
- `Qref` : `cellArea × max(1, channelThreshold)` par défaut ;
- `Sref` : `referenceSlope`, `0,02 m/m` par défaut ;
- `a` : `dischargeExponent`, `0,5` par défaut ;
- `b` : `slopeExponent`, `1` par défaut ;
- `capacityScale` : propriété de la classe granulométrique ;
- `referenceThickness` : épaisseur de calibration, `1 m` par défaut.

La capacité est un **volume solide transportable par cellule, par classe et par
période**. Elle augmente avec le débit et la pente. Une cellule sans récepteur,
sans pente positive ou sans débit a une capacité nulle.

### 4.2 Routage

Chaque enregistrement M3 devient un **paquet** dans
`SedimentTransportLedger`. Le paquet conserve :

- l'événement et la période d'érosion source ;
- la cellule source ;
- la cellule courante ;
- l'origine, la lithologie, la classe, le mécanisme et le caractère partiel ;
- le mode de transport ;
- les volumes en place et solide, la masse et l'or fin/grossier initiaux ;
- les quantités restantes, déposées et exportées ;
- les événements de dépôt et d'export.

Le routage suit `hydrology.down` (D8), du haut vers le bas. À chaque cellule :

- si la cellule est un exutoire ouvert, le reliquat est exporté ;
- si la cellule est un puits fermé ou une dépression fermée, le reliquat est
  déposé localement ;
- sinon, la capacité disponible est consommée. Si la charge dépasse la
  capacité, l'excédent est déposé et le reste continue vers l'aval.

La capacité est partagée entre les paquets d'une même cellule et d'une même
classe pour une période. L'ordre de traitement est l'ordre déterministe de
création des paquets. Cette approximation évite de transporter plusieurs fois
la même capacité.

### 4.3 Tri granulométrique

Les propriétés sont des **hypothèses de calibration**, pas des mesures de
terrain :

| Classe | Mode | Mobilité | `capacityScale` | Vitesse de chute relative |
|---|---|---:|---:|---:|
| Gravier | charriage | 0,15 | 0,18 | 0,50 |
| Sable | charriage | 0,50 | 0,80 | 0,05 |
| Limon | suspension | 1,00 | 1,50 | 0,002 |
| Argile | suspension | 1,25 | 2,00 | 0,0005 |
| Matière organique | suspension | 1,40 | 1,80 | 0,001 |
| Roche remaniée | charriage | 0,08 | 0,10 | 0,80 |
| Mixte | charriage | 0,50 | 0,80 | 0,05 |

À conditions égales, une classe fine a une capacité plus grande et se dépose
donc plus loin qu'une classe grossière. Le tri est émergent : il n'y a pas de
règle qui force artificiellement le gravier à rester près de la source.

### 4.4 Dépôt et environnements

Le processus de dépôt dépend de la cellule et du mode de transport :

| Contexte | Processus de strate | Environnement |
|---|---|---|
| Exutoire ouvert | aucun dépôt | `outlet` |
| Dépression / lac | `LAKE` | `lake` |
| Puits fermé | `COLLUVIUM` | `closedSink` |
| Hors réseau | `OVERBANK` | `floodplain` |
| Suspension en faible énergie | `OVERBANK` | `overbank` |
| Gravier ou roche dans le réseau | `BAR` | `bar` |
| Autres dépôts dans le réseau | `CHANNEL` | `channel` |

Le seuil de faible énergie est `lowEnergyThreshold`, `0,5` par défaut.

### 4.5 Export et bassins fermés

- En mode `open`, les cellules de bord sont des exutoires : le matériau qui les
  atteint est exporté et enregistré dans un événement `SEDIMENT_EXPORT`.
- En mode `closed`, les puits de bord et les dépressions fermées ne sont pas des
  exutoires : le matériau y est déposé. Aucun export n'est créé.
- Un paquet peut rester **en transit** à la fin d'une période si
  `maxTravelSteps` est atteint. Il reprend son trajet à la période suivante.

---

## 5. Volumes, porosité, densité et or

### 5.1 Conventions

- `bulkVolume` : volume en place, pores inclus ;
- `solidVolume` : volume des grains ;
- `porosity = 1 − solidVolume / bulkVolume` ;
- `thickness = bulkVolume / cellArea` ;
- `mass = solidVolume × grainDensity` pour les matériaux M3 ;
- l'or est transporté avec le sédiment hôte, sans enrichissement préférentiel
  en M4.

### 5.2 Fractionnement

Lorsqu'un paquet dépose une fraction `f` de son volume solide, tous ses
composants sont réduits dans la même proportion :

```text
déposé = restant × f
restant = restant × (1 − f)
```

Cela conserve le volume en place, le volume solide, la masse, l'or fin et l'or
grossier. La porosité de la strate déposée est déduite du rapport
`solidVolume / bulkVolume` du paquet.

### 5.3 Roche mère remaniée

La roche mère érodée par M3 est stérile en or. Pour éviter de créer une strate
de « roche mère » au-dessus de la roche mère, M4 la dépose sous la lithologie
`LITHO.ROCK` (« roche remaniée »), de classe `ROCK`. L'origine
`MATERIAL.BEDROCK` reste conservée dans les métadonnées de l'événement de
dépôt et dans le registre de transport.

### 5.4 Budgets et tolérances

`SedimentationState.validate()` vérifie :

- la conservation de chaque paquet :
  `initial = restant + déposé + exporté` ;
- l'égalité entre le total initial des paquets et les enregistrements M3
  traités ;
- l'égalité entre les dépôts M4 et l'incrément des budgets de `GeologyState` ;
- l'absence de valeurs invalides ou négatives ;
- la validité de la géologie et de l'hydrologie.

Les budgets de `GeologyState` utilisent la porosité stockée en `Float32` dans
`StrataStore`. Les volumes solides déposés peuvent donc différer de quelques
1e-5 relatifs du registre de transport. La validation applique une tolérance
relative documentée pour ce volume, tout en conservant les tolérances absolues
pour l'or et la masse.

---

## 6. Paramètres et unités

| Paramètre | Défaut | Unité | Rôle |
|---|---:|---|---|
| `referenceDischarge` | `null` | m³ / temps relatif | débit de référence ; dérivé si nul |
| `referenceSlope` | 0,02 | m/m | pente de référence |
| `referenceThickness` | 1 | m | épaisseur de calibration de la capacité |
| `dischargeExponent` | 0,5 | — | exposant du débit |
| `slopeExponent` | 1 | — | exposant de la pente |
| `maxTravelSteps` | `null` | cellules | étapes maximales par paquet et par période ; `cellCount` si nul |
| `lowEnergyThreshold` | 0,5 | — | seuil de dépôt de la suspension en plaine |

La période est un entier relatif sans durée absolue. Le débit reste un débit
**relatif** M2 : M4 ne définit pas encore d'échelle hydraulique absolue.

---

## 7. API

### 7.1 `computeTransportCapacity`

```js
const info = computeTransportCapacity({
  hydrology,
  cell: 24,
  grainClass: GRAIN_CLASS.SILT,
  options: { referenceDischarge: 1, referenceSlope: 0.02 },
});
```

Retourne `{ cell, grainClass, capacity, energy, slope, discharge, mode,
mobility }`. La fonction ne modifie aucun état.

### 7.2 `routeSediment`

```js
const routing = routeSediment({
  geology,
  hydrology,
  transport,
  period: 3,
  options: { maxTravelSteps: 8 },
});
```

Retourne `{ config, deposits, exports, stats, surfaceChanged }`. Les paquets du
registre de transport sont mis à jour sur place. Les dépôts ne sont **pas**
encore appliqués à `GeologyState` : c'est le rôle de `SedimentationState`.

### 7.3 `SedimentationState`

```js
const state = new SedimentationState({
  geology,
  hydrologyState,
  sediment,
  transportOptions: { referenceSlope: 0.02 },
});

const out = state.depositPeriod({ period: 3, reason: "crue" });
```

Retourne `{ routing, deposits, exports, record, hydrologyBefore,
hydrologyAfter, recomputed }`. Les dépôts sont appliqués avec
`GeologyState.addDeposit()`, les exports et le résumé de transport sont ajoutés
à `EventLog`.

Méthodes disponibles :

- `getHistory()` : historique par période ;
- `getCurrent()` : dernier résultat complet ;
- `getHydrology()` : état hydrologique partagé ;
- `getSediment()` : registre M3 ;
- `getTransport()` : registre M4 des paquets ;
- `snapshot()` : instantané sérialisable pour les tests et l'audit ;
- `validate()` : validation géologie + hydrologie + sédiments + transport +
  bilans.

### 7.4 Reprise et `processedCount`

`SedimentationState` traite les enregistrements du `SedimentLedger` à partir de
`processedCount`. Par défaut, un état neuf traite tout le registre existant.
Pour reprendre un état sauvegardé, il faut fournir `processedCount` et le
registre de transport déjà rempli. Sans cette précaution, les anciens
enregistrements seraient ingérés une seconde fois.

---

## 8. Événements et traçabilité

M4 ajoute ou enrichit les événements suivants :

| Événement | Contenu |
|---|---|
| `DEPOSIT` | strate déposée, période, cellule, processus, lithologie, épaisseur, porosité, or, `sourceEventId`, `sourcePeriod`, `sourceCell`, `sourceMaterial`, `grainClass`, `transportMode`, `environment`, fraction déposée, capacité et énergie |
| `SEDIMENT_EXPORT` | cellule d'exutoire, bassin, volumes, masse, or, source et classe |
| `SEDIMENT_TRANSPORT` | résumé de la période : nombre de paquets, dépôts, exports, stocks en transit, événements de dépôt/export, hydrologie avant/après |

Chaque strate déposée conserve son `eventId` de dépôt et sa période. L'événement
de dépôt référence l'événement d'érosion source, ce qui permet à M5 de
retrouver l'origine d'un matériau sans fusionner les couches d'époques
distinctes.

---

## 9. Tests M4

Huit tests ont été ajoutés dans `tests/run_tests.js` :

1. capacité dépendante du débit, de la pente et de la granulométrie ;
2. transport le long du réseau réel et tri fin/grossier ;
3. dépôts de faible énergie, lacs et bassins fermés ;
4. strates datées, volume, porosité et épaisseur ;
5. relief modifié et hydrologie recalculée ;
6. conservation matière/or, exports et stocks en transit ;
7. déterminisme multi-événements et plusieurs topographies ;
8. historique, événements et interface M5.

La suite complète passe **49/49**. Les empreintes legacy et
`audit/legacy-reference.json` n'ont pas été modifiés.

---

## 10. Limites connues

- Le routage est D8, pas MFD : les paquets ne se répartissent pas entre
  plusieurs récepteurs. C'est une simplification déterministe du réseau M2.
- Aucune remobilisation des sédiments déjà déposés : M4 ne fait qu'éroder via
  M3, transporter et déposer. Le recyclage des dépôts relève de M5/M6.
- Pas d'échange vertical explicite entre suspension et charriage : le mode est
  fixé par la classe granulométrique.
- Pas de tri préférentiel de l'or : l'or suit la fraction de sédiment hôte.
  La concentration aurifère est réservée à M6.
- Les capacités et les propriétés granulométriques sont des hypothèses de
  calibration. Elles devront être comparées à des morphologies plausibles.
- Le nombre de strates peut croître rapidement : chaque dépôt partiel crée un
  événement et une strate. Aucun plafond arbitraire n'est imposé, mais la
  compaction et le budget mémoire restent à valider sur Android.
- Les dépôts de roche mère remaniée utilisent `LITHO.ROCK`, nouvelle
  lithologie M4 ; l'adaptateur d'interface devra la prendre en compte.
- `processedCount` doit être fourni explicitement lors d'une reprise ; ce n'est
  pas encore un mécanisme de sauvegarde complet.
- Les performances Android ne sont pas mesurées.
- Aucun branchement dans `pipeline.js` : `engine: "v2"` lève toujours
  `Moteur V2 non implémenté`.

---

## 11. Interface préparée pour M5

M5 (chenaux, terrasses, paléochenaux) pourra s'appuyer sur :

- `SedimentationState.getTransport()` pour les paquets, leurs cellules de
  dépôt, leurs volumes et leurs événements ;
- `SedimentationState.getHistory()` pour les périodes, les exports, les dépôts
  et les changements de surface ;
- `GeologyState.getColumn(cell)` pour les strates datées et leurs
  métadonnées d'événement ;
- `EventLog` pour retrouver les événements `DEPOSIT`, `SEDIMENT_EXPORT` et
  `SEDIMENT_TRANSPORT` ;
- `hydrology` recalculée après dépôt pour détecter les captures, les
  dépressions et les changements de réseau ;
- les champs `environment`, `process`, `grainClass`, `transportMode` et
  `sourceEventId` des dépôts pour distinguer chenal, barre, plaine, lac et
  bassin fermé.

M5 ne doit pas modifier les paquets M4 ni les strates déjà déposées ; il devra
ajouter ses propres événements et métadonnées de chenaux/terrasses.

## Checkpoint restaurable V1 — M11E-4

Les méthodes `snapshot()` ci-dessus restent des rapports d'audit. La reprise
fidèle utilise désormais le contrat séparé [Checkpoint M4 V1](V2-M4-CHECKPOINT-V1.md).
`preparePeriod(options)` expose la frontière après ingestion ; `depositPeriod()`
sans options reprend sa préparation en conservant l'hydrologie et les options.
L'appel traditionnel `depositPeriod(options)` reste disponible. Cette extraction
ne corrige ni les fragments sautés C4 ni les seuils du transport.
Les quatre frontières sont après M3, après M6, après ingestion et après M4.
Un état incohérent résultant de C4 est refusé ; reprendre le dernier checkpoint
valide. La publication durable nécessite un adaptateur atomique conforme.
