# Paléochenaux et terrasses alluviales V2 — GÉO-02H / M5

**Statut** : implémentation M5 terminée et testée localement, en attente de
validation utilisateur. 61/61 tests ; empreintes legacy strictement identiques
sur les 5 graines ; générateur V2 toujours indisponible.

Le moteur `legacy` reste le moteur par défaut et la référence. M5 n'est pas
branché sur `src/pipeline.js` et ne modifie ni le gameplay ni l'interface
tactile.

---

## 1. Portée

M5 lit l'**historique hydrologique réel** conservé par M2 et les **strates
datées** produites par M3/M4. Il en déduit des objets géomorphologiques sans
créer de matière, de strates ni d'or :

- détection des chenaux abandonnés entre deux périodes ;
- distinction entre abandon par avulsion et abandon par capture ;
- conservation d'un corps de paléochenal avec cellules, axe, géométrie,
  période d'activité et période d'abandon ;
- calcul de l'enfouissement, de la préservation et de l'érosion depuis les
  colonnes réelles ;
- reconnaissance des réactivations et des recoupements ;
- construction de terrasses alluviales à partir des anciennes surfaces
  alluvionnaires et de leur hauteur relative par rapport au chenal actif ;
- préparation des champs nécessaires à M6 : cellules de gravier, contact avec
  la roche mère, épaisseur du corps, or fin/grossier, phases de remaniement et
  périodes.

M5 ne réalise pas :

- la concentration préférentielle de l'or, les pièges et la remobilisation
  avancée (M6) ;
- la déplétion des sources géologiques et les veines aurifères (M6) ;
- la génération V2 jouable ni le branchement dans `pipeline.js` (M7) ;
- l'adaptateur legacy → strates ou l'interface tactile.

Aucun nombre fixe de paléochenaux ou de terrasses n'est imposé. Une absence
complète de structures est un résultat valide.

---

## 2. Fichiers et exports

| Fichier | Rôle |
|---|---|
| `src/v2/geomorphology.js` | détection des abandons, corps de chenal, préservation, terrasses |
| `src/v2/geomorphologyState.js` | orchestration chronologique et API M5 |
| `src/v2/hydrologyState.js` | conserve désormais `discharge` dans les champs d'historique |
| `src/v2/constants.js` | événements, statuts, types de terrasse, défauts et tolérances M5 |
| `src/v2/index.js` | exports publics M5 |

Exports publics :

```js
import {
  GeomorphologyState,
  detectAbandonedReaches,
  describePaleochannelCells,
  analyzePaleochannelPreservation,
  detectTerraceCandidates,
  analyzeTerracePreservation,
  collectChannelBody,
  collectTerraceSurface,
  isActive,
  summarizeStrata,
  EVENT_TYPE,
  GEOMORPHIC_STATUS,
  TERRACE_TYPE,
  GEOMORPHOLOGY_DEFAULTS,
} from "./src/v2/index.js";
```

Constantes ajoutées :

- `EVENT_TYPE.PALEOCHANNEL`, `PALEOCHANNEL_REACTIVATION`,
  `PALEOCHANNEL_DESTRUCTION`, `TERRACE`, `TERRACE_DESTRUCTION` ;
- `GEOMORPHIC_STATUS` : `ACTIVE`, `VISIBLE`, `BURIED`, `PARTIAL`, `RECUT`,
  `REACTIVATED`, `DESTROYED` ;
- `TERRACE_TYPE` : `EROSION`, `ACCUMULATION`, `MIXED` ;
- `GEOMORPHOLOGY_DEFAULTS` et `TOLERANCE.geomorphology`.

---

## 3. Séquence et chronologie

`GeomorphologyState` consomme un `HydrologyState` dont l'historique conserve
les champs complets (`retainHistoryFields: true`, valeur par défaut) :

```js
const hydrology = new HydrologyState({ geology });
hydrology.recompute({ period: 1, reason: "initiale" });
// ... érosion, dépôt, modification du relief ...
hydrology.recompute({ period: 2, reason: "après dépôt" });

const geomorphology = new GeomorphologyState({ geology, hydrology });
geomorphology.analyzePeriod({ period: 2 });
```

`analyzePeriod` utilise le **dernier enregistrement hydrologique de chaque
période**. La période précédente est la période finale immédiatement antérieure
dans l'historique. Les périodes doivent être analysées dans l'ordre croissant :
une période antérieure à `currentPeriod` lève une erreur.

`analyzeAll()` parcourt les périodes finales dans l'ordre. `refresh()` met à
jour la préservation et les statuts avec l'hydrologie courante sans recréer de
structures ni dupliquer les événements.

---

## 4. Détection des paléochenaux

### 4.1 Cellules candidates

Une cellule est candidate si :

```text
précédent.network.mask && précédent.discharge > 0
et non (suivant.network.mask && suivant.discharge > 0)
et suivant.discharge <= précédent.discharge × maxResidualDischargeFraction
```

Le seuil `maxResidualDischargeFraction` vaut `0,5` par défaut. Un chenal encore
actif, même avec un débit réduit, n'est donc pas classé comme abandonné.

### 4.2 Composantes et longueur minimale

Les cellules candidates sont regroupées en composantes 8-connexes. Une
composante doit contenir au moins `minAbandonedReachLength` cellules (`3` par
défaut) pour devenir un paléochenal.

### 4.3 Changement de flux obligatoire

Par défaut (`requireFlowChange: true`), l'abandon doit être accompagné d'un
changement réel de flux :

- changement de récepteur D8 d'une cellule de la composante ;
- changement de récepteur d'un affluent qui alimentait la composante ;
- changement de bassin versant.

Le changement de bassin est classé comme **capture** ; sinon l'abandon est
classé comme **avulsion**. Ce critère évite de transformer une simple baisse de
débit en fausse migration.

### 4.4 Géométrie

Chaque paléochenal conserve :

- `cells` : cellules triées ;
- `path` : axe ordonné de l'amont vers l'aval selon le réseau précédent ;
- `area`, `length`, `width`, `centroid` ;
- `meanDischarge`, `maxDischarge`, `meanAccum`, `maxAccum` ;
- `basinIds`, `flowChangedCells`, `basinChangedCells` ;
- `activeFrom`, `activeTo`, `abandonedPeriod`, `age`.

`activeFrom` est recherché dans l'historique : on remonte les périodes tant
qu'une fraction suffisante (`minActiveFraction`, `0,5` par défaut) des cellules
du chenal est active.

---

## 5. Corps, préservation et statuts

### 5.1 Corps de chenal

Le corps est constitué des strates de processus `CHANNEL` ou `BAR` déposées
entre `activeFrom` et `activeTo`. Si des identifiants d'événements de corps
sont déjà connus, ils sont utilisés en priorité pour suivre le même corps après
recalcul.

Chaque corps conserve :

- `bodyEventIds`, `fillStrata`, `coverStrata` ;
- `bodyTopAltitude`, `bodyBottomAltitude`, `bodyThickness` ;
- `goldFine`, `goldCoarse` ;
- `gravelCells` : cellules contenant du gravier ;
- `bedrockContactCells` : cellules dont la base du corps touche la roche mère.

L'épaisseur et la profondeur d'enfouissement sont calculées depuis les
`topAltitude`/`bottomAltitude` réels des colonnes, pas depuis une valeur
arbitraire.

### 5.2 Préservation

À chaque période, la préservation est réévaluée cellule par cellule :

- corps encore présent : cellule préservée ;
- corps absent mais trace de surface encore compatible : préservation de
  surface, utilisée notamment pour les chenaux érodés ;
- corps absent et surface abaissée au-delà de `maxSurfaceErosion` : cellule
  érodée.

Les cellules préservées sont classées `BURIED` si leur couverture dépasse
`coverVisibilityTolerance`, sinon `VISIBLE`.

### 5.3 Statuts

| Statut | Signification |
|---|---|
| `VISIBLE` | corps ou trace conservé et affleurant |
| `BURIED` | corps conservé sous des strates plus récentes |
| `PARTIAL` | préservation partielle, une partie des cellules est érodée |
| `RECUT` | chenal recoupé par un écoulement actif |
| `REACTIVATED` | ancien chenal réoccupé puis abandonné de nouveau |
| `DESTROYED` | corps et trace de surface suffisamment effacés |

Une transition vers `DESTROYED` crée un événement
`EVENT_TYPE.PALEOCHANNEL_DESTRUCTION`. Une réoccupation détectée entre deux
périodes crée `EVENT_TYPE.PALEOCHANNEL_REACTIVATION` et incrémente
`reactivationCount`.

---

## 6. Terrasses alluviales

### 6.1 Surface ancienne

Pour chaque cellule d'un paléochenal, `collectTerraceSurface` recherche la
surface alluvionnaire la plus haute déposée au plus tard à la période
d'abandon, parmi les processus `CHANNEL`, `BAR` et `OVERBANK`.

La terrasse n'est pas déduite d'un simple seuil d'altitude : elle doit
provenir d'une ancienne surface alluvionnaire réelle.

### 6.2 Hauteur relative et regroupement

La référence est la surface active la plus basse trouvée dans un rayon
`terraceSearchRadius` (`2` cellules) ou sur le trajet aval du chenal actif.
Une cellule devient candidate si :

```text
surface_ancienne - surface_active >= terraceMinRiserHeight
```

Les candidats sont regroupés par altitude de surface avec
`terraceSurfaceTolerance`. Un groupe doit contenir au moins
`terraceMinCells` cellules.

### 6.3 Types

| Type | Critère |
|---|---|
| `ACCUMULATION` | toutes les cellules ont une épaisseur alluvionnaire significative |
| `EROSION` | aucune cellule n'a d'alluvion significative |
| `MIXED` | cas intermédiaire |

Les terrasses conservent `age` (période d'abandon du paléochenal),
`surfaceAltitude`, `relativeHeight`, `alluvialThickness`,
`cellSurfaceAltitudes`, `cellSurfaceEventIds`, `bedrockContactCells` et
`paleochannelId`.

Une terrasse complètement érodée passe à `DESTROYED` et crée un événement
`EVENT_TYPE.TERRACE_DESTRUCTION`.

---

## 7. API

```js
const state = new GeomorphologyState({ geology, hydrology, options });

const result = state.analyzePeriod({ period: 3, reason: "abandon" });
const all = state.analyzeAll();
const refreshed = state.refresh({ period: 3 });

const paleochannels = state.getPaleochannels();
const paleochannel = state.getPaleochannel(id);
const terraces = state.getTerraces();
const terrace = state.getTerrace(id);
const snapshot = state.snapshot();
const validation = state.validate();
```

`analyzePeriod` retourne les compteurs `createdPaleochannels`,
`createdTerraces`, `updatedPaleochannels`, `updatedTerraces`, ainsi que les
structures courantes et `recomputed`.

`getPaleochannels`, `getTerraces`, `getPaleochannel` et `getTerrace` renvoient
des copies : modifier le résultat ne modifie pas l'état interne.

`validate()` vérifie les identifiants, les événements associés, la chronologie,
les statuts, les types de préservation et l'appartenance des cellules.

---

## 8. Tests et validation

M5 ajoute 12 tests, soit **61/61** au total :

1. détection depuis un historique hydrologique synthétique ;
2. intégration à un historique `HydrologyState` réel avec avulsion ;
3. absence de classification d'un cours d'eau resté actif ;
4. seuils de débit résiduel, de longueur et de changement de flux ;
5. enfouissement calculé depuis les strates ;
6. érosion partielle, destruction et événements associés ;
7. réactivation, chronologie et identité des objets ;
8. terrasses d'accumulation et d'érosion ;
9. champs M6 et conservation de la matière et de l'or ;
10. déterminisme, analyse complète et idempotence ;
11. rafraîchissement sans recréation d'événements ;
12. validation, erreurs et historique sans abandon.

Les tests vérifient aussi que `geology.totals()`, le nombre de strates et l'or
restent inchangés : M5 ne crée ni ne détruit de matière.

---

## 9. Limites connues

- Détection fondée sur les périodes finales de l'historique hydrologique ; les
  recalculs intermédiaires d'une même période ne créent pas de structure.
- Composantes 8-connexes et longueur en cellules : la longueur physique est
  ensuite calculée le long de l'axe, mais le seuil de détection reste discret.
- Le corps est déduit des processus `CHANNEL`/`BAR` et des identifiants
  d'événements ; les faciès plus subtils ne sont pas encore distingués.
- Les terrasses sont regroupées par altitude absolue ; deux terrasses distinctes
  à la même altitude peuvent être fusionnées.
- Pas de migration latérale explicite, de remobilisation des dépôts ni de
  concentration préférentielle de l'or : ces points relèvent de M6.
- Pas de branchement `pipeline.js`, pas d'interface tactile, pas de générateur
  V2 complet.
- `audit/legacy-reference.json` n'est pas régénéré.
