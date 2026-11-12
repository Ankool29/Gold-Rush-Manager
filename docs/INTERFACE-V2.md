# Interface du moteur géologique V2 — M0 à M8B

**Statut** : contrat préparé en M0, complété par les fondations M1
(`StrataStore`, `GeologyState`, événements, érosion datée), par l'hydrologie
M2 (`computeHydrology`, `HydrologyState`), par l'érosion M3
(`computeErosionPlan`, `ErosionState`, `SedimentLedger`), par la sédimentation
M4 (`SedimentationState`, `SedimentTransportLedger`, `routeSediment`), par la
géomorphologie M5 (`GeomorphologyState`, paléochenaux, terrasses), puis par le
cycle de l'or M6 et l'orchestrateur expérimental M7 (`runV2Simulation`, état
initial, diagnostic, export). Le **générateur V2 jouable n'est toujours pas implémenté**
et aucun module V2 n'est branché sur `pipeline.js`. Le moteur `legacy` reste le
moteur par défaut et la référence de comparaison. Détails M1 :
`docs/V2-STRATES-M1.md` ; détails M2 : `docs/V2-HYDRO-M2.md` ; détails M3 :
`docs/V2-EROSION-M3.md` ; détails M4 : `docs/V2-SEDIMENTATION-M4.md` ; détails
M5 : `docs/V2-PALEO-M5.md` ; détails M6 : `docs/V2-GOLD-CYCLE-M6.md` ; détails
M7/M7B : `docs/V2-INTEGRATION-M7.md` ; M8B :
`docs/V2-PROSPECTION-M8B.md`.

Ce document définit ce qu'un futur moteur V2 devra respecter pour être
utilisable sans modifier l'interface tactile, les tests de non-régression ni le
système d'audit.

---

## 1. Sélection du moteur

Point d'entrée unique : `src/pipeline.js`.

```js
import {
  generateWorld,
  DEFAULT_ENGINE,
  listEngines,
  resolveEngine,
} from "./src/pipeline.js";

generateWorld({ seed: "yukon-1901" });                 // legacy (défaut)
generateWorld({ seed: "yukon-1901", engine: "legacy" }); // explicite
generateWorld({ seed: "yukon-1901", engine: "v2" });     // lève une erreur (M0 à M8B)
```

- `DEFAULT_ENGINE` vaut `"legacy"`.
- `listEngines()` renvoie `["legacy", "v2"]`.
- `resolveEngine(nom)` renvoie `{ name, generate }` ou lève une erreur explicite
  pour un moteur inconnu.
- L'option `engine` est consommée par le sélecteur et **n'est jamais transmise
  aux paramètres géologiques**. Les paramètres legacy restent identiques.
- Le monde retourné porte `world.engine = "legacy" | "v2"`.

En M0 à M8B, `engine: "v2"` lève une erreur `Moteur V2 non implémenté` :
c'est volontaire. M1 fournit les fondations de stockage et d'érosion ; M2
fournit l'hydrologie évolutive ; M3 fournit l'érosion et le registre
sédimentaire ; M4 fournit le transport, le tri et le dépôt chronologique ; M5
fournit les paléochenaux et les terrasses ; M6 fournit le cycle de l'or couplé ;
M7 fournit un orchestrateur expérimental complet et des outils de diagnostic,
mais aucune génération jouable ni branchement. Le générateur V2 sera branché
dans une mission ultérieure, après validation et comparaison A/B.

---

## 2. Entrée attendue

Le générateur reçoit un objet d'options :

| Champ | Type | Rôle |
|---|---|---|
| `seed` | string | Graine texte ; tout aléa passe par le PRNG seedé |
| `engine` | `"legacy"` ou `"v2"` | Sélection du moteur, consommée par le sélecteur |
| autres champs | selon moteur | Surcharges de paramètres ; le legacy conserve `DEFAULT_PARAMS` |

Contraintes :

- aucun `Math.random()` ;
- même graine + même moteur ⇒ mêmes empreintes ;
- ordre d'itération stable et tie-breaks déterministes ;
- les paramètres legacy existants doivent rester interprétés de la même façon
  tant que le legacy est la référence.

---

## 3. Sortie attendue

Le monde retourné doit exposer au minimum les champs utilisés aujourd'hui par
l'interface, les tests et l'audit. Des champs supplémentaires sont autorisés
(strates datées, événements, bilans par période), mais ils ne doivent pas
casser ce contrat.

### 3.1 Métadonnées

| Champ | Type | Rôle |
|---|---|---|
| `engine` | string | Moteur effectif |
| `seed` | string | Graine normalisée |
| `params` | object | Paramètres effectifs, sérialisables |
| `size` | number | Côté de la grille (256) |
| `cellMeters` | number | Taille d'une cellule (4 m) |

### 3.2 Relief et hydrologie

| Champ | Type | Rôle |
|---|---|---|
| `relief.elev` | Float32Array | Relief initial |
| `relief.yMain` | Float32Array | Axe de la vallée principale |
| `relief.zMain` | Float32Array | Profil longitudinal |
| `relief.distMain` | Float32Array | Distance à l'axe de la vallée |
| `relief.tributaries` | array | Affluents (métadonnées) |
| `hydroBed` | object | Hydrologie sur la roche mère |
| `hydroBed.filled` | Float32Array | Surface après remplissage des dépressions |
| `hydroBed.down` | Int32Array | Direction d'écoulement aval |
| `hydroBed.accum` | Float64Array | Accumulation de flux |
| `hydroSurface` | object | Même structure, appliquée à la surface finale |

### 3.3 Roche mère, chenaux et sources

| Champ | Type | Rôle |
|---|---|---|
| `bedrockTop` | Float32Array | Toit de la roche mère |
| `paths` | array | Chenaux `{ name, base, width, y, level(x) }` |
| `pathMasks` | Uint8Array[] | Empreintes des chenaux |
| `sources` | array | `{ x, y, idx, radius, mass, releasedMass, phase }` |
| `phaseGold` | Float32Array[] | Or déposé par phase |
| `terraceMask` | Uint8Array | Terrasses observables |

### 3.4 Colonnes et or

`world.columns` doit rester compatible avec `getColumn()` et l'inspecteur :

| Champ | Type | Rôle |
|---|---|---|
| `surface` | Float32Array | Topographie finale |
| `bedrockTop` | Float32Array | Roche mère finale sous la surface |
| `thickness` | Float32Array[5] | Épaisseurs des 5 couches visibles |
| `litho` | Uint8Array[5] | Identifiants de lithofaciès |
| `goldMass` | Float32Array[5] | Masse d'or par couche |
| `basement` | Uint8Array | Type de socle |
| `inValley` | Uint8Array | Masque de vallée |
| `payThickness` | Float32Array | Épaisseur du paquet L2+L3 |
| `payMass` | Float32Array | Masse du paquet L2+L3 |
| `payGrade` | Float32Array | Teneur du paquet L2+L3 |
| `cellArea` | number | Surface d'une cellule (16 m²) |

Un moteur V2 peut remplacer les 5 couches par des strates datées, mais doit
fournir un **adaptateur** produisant ces champs pour l'interface actuelle. Une
future mission d'interface pourra exposer directement les strates, mais ce
n'est pas dans le périmètre M0/M1/M2/M3/M4.

### 3.5 Audit et bilans

`world.ledger` doit rester interrogeable :

| Champ | Rôle |
|---|---|
| `seed`, `params` | Contexte de génération |
| `stages` | Étapes `{ name, stats, hashes }` |
| `gold` | `{ released, deposited, inTransit, reworked, byPhase }` |
| `snapshot()` | Rapport d'audit sérialisable |
| `addStage(name, stats, hashes)` | Enregistrement d'étape |

Le moteur V2 peut ajouter des champs (`exported`, bilans sédimentaires,
empreintes par période, strates) et des étapes d'audit supplémentaires.

---

## 4. Invariants exigés

### Déterminisme

- Même graine + même moteur ⇒ empreintes strictement identiques.
- Aucun appel à `Math.random()`.
- Les sous-flux du PRNG doivent être nommés par période/processus.

### Conservation de la matière

- Or : `libéré + remobilisé = déposé + exporté + en transit`.
- Sédiments : `produits + hérités = déposés + exportés + en transit`.
- Roche : `érodée = sédiments produits` (aux approximations documentées près).
- Aucune masse ou épaisseur négative, aucune création arbitraire d'or.

### Colonnes

- `bedrockTop + Σ épaisseurs = surface` (tolérance numérique).
- Périodes non décroissantes du bas vers le haut pour les strates datées ; les
  sous-événements d'une même période restent ordonnés par `eventId` et par
  l'ordre d'appel déterministe.

### Compatibilité legacy

Tant que le legacy est la référence :

- ses empreintes multi-graines doivent rester strictement identiques ;
- sa distribution d'or ne doit pas changer ;
- ses paramètres et son bilan doivent rester comparables ;
- l'interface tactile ne doit pas être modifiée.

---

## 5. Référence et outils de comparaison

### Référence legacy

`audit/legacy-reference.json` contient les empreintes et bilans de référence
pour cinq graines :

- `yukon-1901`
- `bonanza-creek-42`
- `klondike-1898`
- `eldorado-7`
- `fortymile-3`

Régénération explicite :

```bash
node tools/generate-reference.js
```

Ce fichier ne doit être régénéré qu'après une décision explicite de changement
de référence. Les tests le comparent au legacy courant.

### Comparaison de moteurs

```bash
node tools/compare-engines.js --seeds=yukon-1901 --engines=legacy,v2
node tools/compare-engines.js --json
node tools/compare-engines.js --strict
```

Le rapport indique, pour chaque graine :

- les moteurs disponibles ;
- les erreurs de moteur indisponible ;
- les comparaisons d'empreintes et le nombre de divergences.

En M0 à M8B, `v2` est volontairement indisponible. `--strict` échoue donc tant que
le générateur V2 n'est pas implémenté ; le mode par défaut reste informatif.

### Tests

`tests/run_tests.js` vérifie :

- le moteur par défaut ;
- la sélection explicite `legacy` ;
- l'erreur explicite pour `v2` et pour un moteur inconnu ;
- l'absence de fuite de `engine` dans les paramètres ;
- l'égalité stricte du legacy courant avec `audit/legacy-reference.json` sur
  les cinq graines ;
- le comparateur d'empreintes ;
- depuis M1, le stockage dynamique des strates, l'ordre des périodes, la
  surface, l'érosion partielle/complète, les discordances, les budgets et le
  déterminisme ;
- depuis M2, le déterminisme hydrologique, les directions et poids MFD,
  l'absence de cycles, les bassins, la conservation de l'eau, les dépressions
  ouvertes/fermées/artefacts, le réseau de Strahler et l'historique des
  captures après modification du relief ;
- depuis M3, le plan d'érosion, l'incision verticale/latérale, la résistance
  des matériaux, l'érosion de roche mère, la conservation des volumes, masses
  et de l'or, le registre sédimentaire et le déterminisme multi-événements ;
- depuis M4, la capacité débit/pente/granulométrie, le routage sur le réseau
  réel, le tri fin/grossier, les dépôts de faible énergie, les lacs et bassins
  fermés, les strates datées, la conservation matière/or avec exports et
  stocks en transit, le recalcul hydrologique après dépôt, l'historique et le
  déterminisme multi-topographies ;
- depuis M5, les paléochenaux, les captures/avulsions, l'enfouissement, la
  préservation, les réactivations, les terrasses et les champs préparatoires à
  M6 ;
- depuis M6, les sources finies, la libération proportionnelle, le transport
  fin/grossier de l'or, les pièges M5, la concentration sans création de masse,
  les pièges stériles, le gravier basal, le remaniement, la conservation avec
  exports/transit et le déterminisme multi-cycles ;
- depuis M7/M7B, l'orchestrateur M1–M6, le relief initial, les sources, le
  calendrier, les flux/cumuls, les compteurs géomorphologiques, les unités
  stratigraphiques, l'invariant global de conservation, l'inspection/export et
  l'isolation du pipeline legacy ;
- depuis M8B, les prélèvements destructifs locaux, la battée statistique, la
  conservation avec or prélevé et la connaissance joueur filtrée, toujours hors
  pipeline et hors gameplay.

---

## 6. Périmètre M0

Inclus :

- générateur legacy figé dans `src/legacy/` ;
- sélecteur `legacy` / `v2` dans `src/pipeline.js` et `src/engines.js` ;
- stub V2 explicite dans `src/v2/` ;
- empreintes et bilans de référence multi-graines ;
- outil de comparaison ;
- tests de non-régression ;
- documentation du contrat V2.

Exclus en M0 :

- tout algorithme V2 (strates, périodes, hydrologie évolutive, érosion,
  transport, or couplé) ;
- les étapes M1 à M7 ;
- toute modification du gameplay ou de l'interface tactile ;
- toute modification de la distribution d'or legacy.

---

## 7. Périmètre M1

Inclus :

- `src/v2/constants.js` : processus, lithologies, types d'événements, tolérances ;
- `src/v2/events.js` : journal déterministe des événements ;
- `src/v2/strataStore.js` : stockage SoA dynamique, érosion, colonnes ;
- `src/v2/geologyState.js` : état global, dépôts, érosion, discordances,
  surface, budgets, validation ;
- `src/v2/index.js` : exports publics des fondations ;
- 6 tests V2, soit 28/28 au total ;
- documentation `docs/V2-STRATES-M1.md`.

Exclus en M1 :

- branchement du générateur V2 dans `src/pipeline.js` ;
- hydrologie évolutive, sédimentation automatique, transport d'or V2 ;
- adaptateur legacy → strates synthétiques pour l'interface ;
- toute modification du gameplay ou de l'interface tactile ;
- toute modification de la distribution d'or legacy.

---

## 8. Périmètre M2

Inclus :

- `src/v2/hydrology.js` : calcul pur de l'hydrologie à partir d'une surface ;
  priorité-flood, MFD, récepteur D8 dominant, accumulation, bassins,
  dépressions, réseau de Strahler, bilan d'eau, métriques, empreintes ;
- `src/v2/hydrologyState.js` : `HydrologyState` et `diffHydrology` ;
  recalcul par période, historique, événements `HYDROLOGY` et différences de
  réseau (chenaux abandonnés, nouveaux, captures) ;
- `src/v2/constants.js` : `EVENT_TYPE.HYDROLOGY`, `TOLERANCE.water` ;
- `src/v2/index.js` : exports publics de M2 ;
- 4 tests V2 supplémentaires, soit 32/32 au total ;
- documentation `docs/V2-HYDRO-M2.md`.

Contrat public M2 :

```js
const hydrology = computeHydrology({
  surface,
  size,
  cellMeters,
  boundary: "open",
});

const validation = validateHydrology(hydrology);

const state = new HydrologyState({ geology });
const { hydrology: current, record, recomputed } =
  state.recompute({ period: 1, reason: "initiale" });

const oldNetwork = state.getNetwork(1);
const history = state.getHistory();
const summary = state.snapshot();
```

Champs stables pour les missions suivantes :

- `surface`, `filled`, `down`, `accum`, `discharge` ;
- `flowWeights`, `flowDirs`, `basinId`, `basins` ;
- `depressionId`, `depressionMask`, `depressions`, `lakes` ;
- `network.mask`, `network.order`, `network.streamClass`,
  `network.mainStemMask`, `network.secondaryMask`, `network.minorMask` ;
- `outlets`, `sinks`, `mainOutlet`, `mainSink` ;
- `balance`, `metrics`, `fingerprint`.

M2 ne fournit pas :

- le transport ou le dépôt de sédiments ;
- l'érosion de roche mère et la production sédimentaire ;
- le dépôt automatique de strates ou l'or ;
- les terrasses, paléochenaux exploitables ou la prospection ;
- le branchement du générateur V2 dans `src/pipeline.js` ;
- l'adaptateur legacy → strates pour l'interface ;
- toute modification du gameplay ou de l'interface tactile ;
- toute modification de la distribution d'or legacy.

M3 a depuis ajouté l'érosion et le registre sédimentaire sans modifier les
tableaux hydrologiques en place. Voir la section 9 et `docs/V2-EROSION-M3.md`.

---

## 9. Périmètre M3

Inclus :

- `src/v2/erosion.js` : `computeErosionPlan`, `applyErosionPlan`,
  `erodeTerrain` ; stream power fondé sur le débit et la pente M2, incision
  verticale, érosion latérale conditionnelle, résistance des lithologies,
  retrait du haut vers le bas et érosion de roche mère ;
- `src/v2/erosionState.js` : `ErosionState` ; séquence hydrologie → plan →
  application → surface → recalcul hydrologie, historique et validation ;
- `src/v2/sedimentLedger.js` : `SedimentLedger` ; registre SoA des sédiments
  produits avec volume, masse, or fin/grossier, origine, lithologie, classe,
  mécanisme, événement et période ;
- `src/v2/constants.js` : `MATERIAL`, `GRAIN_CLASS`, `EROSION_MECHANISM`,
  `MATERIAL_PROPERTIES`, `EROSION_DEFAULTS`, `EVENT_TYPE.BEDROCK_EROSION`,
  `TOLERANCE.mass` ;
- `src/v2/geologyState.js` : `erodeBedrock`, budget de roche mère et validation ;
- `src/v2/index.js` : exports publics M3 ;
- 9 tests V2 supplémentaires, soit 41/41 au total ;
- documentation `docs/V2-EROSION-M3.md`.

Contrat public M3 :

```js
const plan = computeErosionPlan({ geology, hydrology, options });

const applied = applyErosionPlan({
  geology,
  hydrology,
  plan,
  period: 1,
});

const terrain = erodeTerrain({
  geology,
  hydrology,
  period: 1,
  options,
});

const state = new ErosionState({ geology });
const { result, record, hydrologyBefore, hydrologyAfter } =
  state.erodePeriod({ period: 1, reason: "initiale" });

const ledger = state.getSediment();
const totals = ledger.totals();
const history = state.getHistory();
const summary = state.snapshot();
```

Champs stables pour M4 :

- `plan.cells` : `cell`, `receiver`, `slope`, `discharge`, `power` ;
- `applied.results`, `applied.lateralResults`, `applied.materials` ;
- `record.eventIds`, `record.beforeSurfaceHash`, `record.afterSurfaceHash`,
  `record.beforeMetrics`, `record.afterMetrics` ;
- `ledger.record(i)` : `eventId`, `period`, `cell`, `origin`, `process`,
  `litho`, `grainClass`, `mechanism`, `partial`, `bulkVolume`, `solidVolume`,
  `mass`, `goldFine`, `goldCoarse` ;
- `ledger.totals()` : totaux et ventilations par origine et classe ;
- `ledger.snapshot()` : regroupement par événement.

M3 ne fournit pas :

- le transport de sédiments entre cellules ;
- le dépôt automatique de strates, l'export ou l'empilement sédimentaire ;
- les terrasses, paléochenaux complets ou la migration de chenaux ;
- le branchement du générateur V2 dans `src/pipeline.js` ;
- l'adaptateur legacy → strates pour l'interface ;
- toute modification du gameplay ou de l'interface tactile ;
- toute modification de la distribution d'or legacy.

M4 consomme désormais le registre sédimentaire, le réseau après érosion et
l'historique M3. Le tri préférentiel, la concentration et la déplétion des
sources sont fournis par M6. Voir la section 10 et
`docs/V2-SEDIMENTATION-M4.md`.

---

## 10. Périmètre M4

Inclus :

- `src/v2/sedimentTransport.js` : `computeTransportCapacity` et
  `routeSediment` ; capacité fondée sur le débit, la pente et la classe
  granulométrique, routage D8, tri suspension/charriage, dépôt et export ;
- `src/v2/transportLedger.js` : `SedimentTransportLedger` ; paquets avec
  quantités initiales, restantes, déposées et exportées, cellules source,
  courante et de dépôt, mode de transport, événements de dépôt/export ;
- `src/v2/sedimentationState.js` : `SedimentationState` ; ingestion du registre
  M3, transport, dépôt, strates, surface, recalcul hydrologique, historique et
  validation ;
- `src/v2/geologyState.js` : `addDeposit` accepte `eventData` pour conserver
  les métadonnées de source et d'environnement ;
- `src/v2/constants.js` : `TRANSPORT_MODE`, `TRANSPORT_STATUS`,
  `TRANSPORT_PROPERTIES`, `SEDIMENTATION_DEFAULTS`, `LITHO.ROCK`,
  `EVENT_TYPE.SEDIMENT_TRANSPORT`, `EVENT_TYPE.SEDIMENT_EXPORT` ;
- `src/v2/index.js` : exports publics M4 ;
- 8 tests V2 supplémentaires, soit 49/49 au total ;
- documentation `docs/V2-SEDIMENTATION-M4.md`.

Contrat public M4 — appel direct (alternative à `SedimentationState`) :

```js
const capacity = computeTransportCapacity({
  hydrology,
  cell,
  grainClass,
  options,
});

const routing = routeSediment({
  geology,
  hydrology,
  transport,
  period: 1,
  options,
});
```

Alternative avec `SedimentationState` : utiliser cette passe à la place de
l'appel direct précédent, pas après lui sur les mêmes sédiments.

```js
const state = new SedimentationState({
  erosionState,
  transportOptions: { referenceSlope: 0.02 },
});
const { routing, deposits, exports, record, hydrologyBefore, hydrologyAfter } =
  state.depositPeriod({ period: 1, reason: "crue" });

const transport = state.getTransport();
const history = state.getHistory();
const snapshot = state.snapshot();
```

Contrat M11E-5 : `routeSediment()` exécute et valide les dépôts/exports avant
leur retour. Les tableaux `deposits` et `exports` contiennent des reçus avec leurs
`eventId`, jamais des instructions à réappliquer. Choisir l'appel direct ou
`SedimentationState.depositPeriod()` pour une passe ; ne pas rejouer les reçus.
Les reliquats des transactions impossibles ou partielles restent actifs dans
`remaining`. Après une erreur, reprendre le dernier checkpoint valide plutôt que
réappliquer des reçus sur l'état en erreur. Voir le contrat M4 pour l'atomicité
par transaction et les limites numériques.

Champs stables pour M5 :

- `transport.record(i)` : source, cellule courante, classe, mode, quantités
  initiales/restantes/déposées/exportées, événements de dépôt/export ;
- `transport.totals()` : totaux et ventilations par classe et origine ;
- `deposits[]` : cellule, processus, lithologie, épaisseur, porosité, volumes,
  masse, or, `sourceEventId`, `sourcePeriod`, `sourceCell`, `grainClass`,
  `transportMode`, `environment`, capacité et énergie ;
- `exports[]` : cellule d'exutoire, bassin, volumes, masse, or et source ;
- `record` : périodes, événements, nombres de dépôts/exports, stocks en transit,
  changements de surface et empreintes hydrologiques avant/après ;
- événements `DEPOSIT` enrichis, `SEDIMENT_EXPORT` et `SEDIMENT_TRANSPORT` ;
- `GeologyState.getColumn(cell)` : strates datées avec `eventId` et période.

M4 ne fournit pas :

- les terrasses, paléochenaux et la migration de chenaux (M5) ;
- le branchement du générateur V2 dans `src/pipeline.js` ;
- l'adaptateur legacy → strates pour l'interface ;
- toute modification du gameplay ou de l'interface tactile ;
- toute modification de la distribution d'or legacy.

M5 s'appuie sur les dépôts datés, les événements et l'historique hydrologique
sans modifier les strates M4 déjà déposées. Voir la section 11 et
`docs/V2-PALEO-M5.md`.

---

## 11. Périmètre M5

Inclus :

- `src/v2/geomorphology.js` : `detectAbandonedReaches`,
  `describePaleochannelCells`, `analyzePaleochannelPreservation`,
  `detectTerraceCandidates`, `analyzeTerracePreservation`,
  `collectChannelBody`, `collectTerraceSurface`, `isActive` et
  `summarizeStrata` ;
- `src/v2/geomorphologyState.js` : `GeomorphologyState` ; analyse par période,
  analyse complète, rafraîchissement, requêtes, instantané et validation ;
- `src/v2/hydrologyState.js` : `discharge` conservé dans les champs
  d'historique pour comparer deux périodes ;
- `src/v2/constants.js` : `EVENT_TYPE.PALEOCHANNEL`,
  `PALEOCHANNEL_REACTIVATION`, `PALEOCHANNEL_DESTRUCTION`, `TERRACE`,
  `TERRACE_DESTRUCTION`, `GEOMORPHIC_STATUS`, `TERRACE_TYPE`,
  `GEOMORPHOLOGY_DEFAULTS` et `TOLERANCE.geomorphology` ;
- `src/v2/index.js` : exports publics M5 ;
- 12 tests V2 supplémentaires, soit 61/61 au total ;
- documentation `docs/V2-PALEO-M5.md`.

Contrat public M5 :

```js
const geomorphology = new GeomorphologyState({ geology, hydrology });

const result = geomorphology.analyzePeriod({ period: 3, reason: "abandon" });
const all = geomorphology.analyzeAll();
const refreshed = geomorphology.refresh({ period: 3 });

const paleochannels = geomorphology.getPaleochannels();
const paleochannel = geomorphology.getPaleochannel(id);
const terraces = geomorphology.getTerraces();
const terrace = geomorphology.getTerrace(id);
const snapshot = geomorphology.snapshot();
const validation = geomorphology.validate();
```

Champs stables pour M6 :

- paléochenal : `id`, `eventId`, `eventIds`, `cells`, `path`, `area`, `length`,
  `width`, `centroid`, `activeFrom`, `activeTo`, `abandonedPeriod`, `age`,
  `cause`, `meanDischarge`, `maxDischarge`, `meanAccum`, `maxAccum`,
  `basinIds`, `flowChangedCells`, `basinChangedCells` ;
- corps : `bodyEventIds`, `fillStrata`, `coverStrata`, `bodyTopAltitude`,
  `bodyBottomAltitude`, `bodyThickness`, `goldFine`, `goldCoarse`,
  `gravelCells`, `bedrockContactCells` ;
- préservation : `preservation`, `preservedFraction`, `burialDepth`,
  `maxBurialDepth`, `status`, `reactivationCount`, `lastReactivationPeriod` ;
- terrasse : `id`, `eventId`, `eventIds`, `paleochannelId`, `cells`,
  `cellSurfaceAltitudes`, `cellSurfaceEventIds`, `surfaceAltitude`,
  `relativeHeight`, `alluvialThickness`, `bedrockContactCells`, `type`, `age`,
  `mappedPeriod`, `status`, `preservation`, `burialDepth`,
  `preservedFraction` ;
- événements `PALEOCHANNEL`, `PALEOCHANNEL_REACTIVATION`,
  `PALEOCHANNEL_DESTRUCTION`, `TERRACE`, `TERRACE_DESTRUCTION`.

M5 ne fournit pas :

- le branchement du générateur V2 dans `src/pipeline.js` ;
- l'adaptateur legacy → strates pour l'interface ;
- toute modification du gameplay ou de l'interface tactile ;
- toute modification de la distribution d'or legacy.

M5 ne crée ni ne détruit de strates, de matière ou d'or. Il ajoute uniquement
des événements, des métadonnées et des objets géomorphologiques dérivés de
l'histoire simulée. Le tri préférentiel, la concentration et la déplétion des
sources sont fournis par M6.

---

## 12. Périmètre M6

Inclus :

- `src/v2/goldCycle.js` : `GoldSourceLedger`, `classifyGoldTraps` et
  `concentrateGoldInTraps` ; sources finies, libération proportionnelle,
  classification des pièges M5 et redistribution verticale de l'or ;
- `src/v2/goldCycleState.js` : `GoldCycleState` ; inventaire, libération avant
  M4, remaniement, concentration, historique, instantané et validation ;
- `src/v2/geologyState.js` : budgets `sourceReleasedFine/Coarse` et
  redistribution d'or entre strates sans modifier la matière ;
- `src/v2/strataStore.js` : `adjustGold` ;
- `src/v2/sedimentLedger.js` et `src/v2/transportLedger.js` : ajout d'or aux
  sédiments et autorisation explicite de l'or de roche mère ;
- `src/v2/erosionState.js` : validation de l'or libéré par les sources ;
- `src/v2/constants.js` : `GOLD_CYCLE_DEFAULTS` et événements
  `GOLD_RELEASE`, `GOLD_REWORKING`, `GOLD_CONCENTRATION` ;
- `src/v2/index.js` : exports publics M6 ;
- 15 tests V2 supplémentaires, soit 76/76 au total ;
- documentation `docs/V2-GOLD-CYCLE-M6.md`.

Contrat public M6 :

```js
const gold = new GoldCycleState({
  geology,
  erosionState,
  sedimentationState,
  geomorphology: null,
});

gold.addSources([
  { cell, goldFine, goldCoarse, thickness },
  { cell, concentrationFine, concentrationCoarse, thickness },
]);

const release = gold.releaseSources({ period: 1 });
const traps = classifyGoldTraps({ geology, hydrology, geomorphology });
const concentration = gold.applyTrapConcentration({
  period: 1,
  geomorphology,
  hydrology,
  traps,
});

const inventory = gold.inventory();
const history = gold.getHistory();
const concentrationHistory = gold.getConcentrationHistory();
const snapshot = gold.snapshot();
const validation = gold.validate();
```

Séquence obligatoire :

1. érosion M3 ;
2. `releaseSources()` avant l'ingestion M4 des sédiments concernés ;
3. transport et dépôt M4 ;
4. analyse M5 des paléochenaux et terrasses ;
5. `applyTrapConcentration()` avec les pièges M5 ;
6. `geomorphology.refresh()` facultatif pour recalculer les champs d'or des
   structures.

Champs stables :

- source : `cell`, `initialFine`, `initialCoarse`, `remainingFine`,
  `remainingCoarse`, `releasedFine`, `releasedCoarse`, `initialVolume`,
  `erodedVolume` ;
- piège : `cell`, `weight`, `types`, `paleochannelIds`, `terraceIds`,
  `gravel`, `bedrockContact`, `buried`, `reactivated` ;
- inventaire : `initialFine/Coarse`, `storedFine/Coarse`,
  `inTransitFine/Coarse`, `exportedFine/Coarse`, `pendingFine/Coarse`,
  `sourceRemainingFine/Coarse`, `primaryFine/Coarse`, `reworkedFine/Coarse`,
  `concentratedFine/Coarse` ;
- événements `GOLD_RELEASE`, `GOLD_REWORKING`, `GOLD_CONCENTRATION`.

M6 ne fournit pas :

- la génération V2 jouable ni le branchement dans `src/pipeline.js` (M7) ;
- la calibration finale des teneurs, pay streaks et distributions (M7) ;
- l'adaptateur legacy → strates pour l'interface ;
- toute modification du gameplay ou de l'interface tactile ;
- toute modification de la distribution d'or legacy.

M6 ne crée pas d'or : la concentration déplace de l'or existant et la
libération retire l'or des sources. La conservation fine/grossière est vérifiée
par `GoldCycleState.validate()`.


---

## 13. Périmètre M7

Inclus :

- `src/v2/initialState.js` : `buildInitialTerrain`, `buildInitialGeology` et
  `placeGoldSources` ;
- `src/v2/simulation.js` : `runV2Simulation`, `validateV2Simulation`,
  `summarizeV2Simulation`, `snapshotV2Simulation`, `inspectV2Cell`,
  `exportV2CellData`, `SimulationV2Error`, `M7_EROSION_DEFAULTS` et
  `M7_SEDIMENTATION_DEFAULTS` ;
- `src/v2/constants.js` : `INITIAL_STATE_DEFAULTS` et `M7_DEFAULTS` ;
- `src/v2/conservation.js` : `computeConservationBalance` ;
- `src/v2/stratigraphy.js` : `buildStratigraphicUnits`,
  `summarizeStratigraphy` ;
- `src/v2/index.js` : exports publics M7/M7B ;
- `tools/diagnose-v2.js` et `tools/benchmark-v2.js` ;
- 10 tests d'intégration supplémentaires, soit 86/86 ;
- documentation `docs/V2-INTEGRATION-M7.md`.

Contrat public M7 :

```js
const result = runV2Simulation({
  seed: "yukon-1901",
  size: 64,
  cellMeters: 4,
  periods: 6,
  startPeriod: 1,
  runoff: 1,
  channelThreshold: null,
  validateEachPeriod: true,
  strict: true,
  refreshAfterConcentration: true,
  schedule: null,
});

const validation = validateV2Simulation(result);
const summary = summarizeV2Simulation(result);
const snapshot = snapshotV2Simulation(result);
const cell = inspectV2Cell(result, 123);
const exportData = exportV2CellData(result);
const units = buildStratigraphicUnits(result.geology, { cell: 123 });
const stratigraphy = summarizeStratigraphy(result.geology);
const conservation = computeConservationBalance({
  geology: result.geology,
  transport: result.sedimentation.getTransport(),
  gold: result.gold,
  initialTotals: result.initialTotals,
  initialSourceTotals: result.initialSourceTotals,
});
```

Champs stables du résultat :

- `engine`, `seed`, `size`, `cellMeters`, `periods`, `startPeriod` ;
- `terrain`, `initial`, `sources` ;
- `geology`, `hydrology`, `erosion`, `sedimentation`, `gold`, `geomorphology` ;
- `periodRecords`, `timings`, `validation`, `summary`, `warnings` ;
- `initialTotals`, `initialSourceTotals`, `conservation` ;
- `summary.periods` est un nombre ; les détails par période sont dans
  `summary.periodRecords` ;
- `summary.fingerprint` combine surface, toit de roche mère et or fin/grossier.

Champs M7B :

- `periodRecords[].erosion.removedBulkVolumePeriod` (flux) et
  `removedBulkVolumeCumulative` (cumul) ; `removedBulkVolume` reste le flux ;
- `periodRecords[].sedimentation.depositedBulkVolumePeriod` et
  `exportedBulkVolumePeriod` (flux) ; `depositedBulkVolume` et
  `exportedBulkVolume` restent les cumuls, avec les alias
  `depositedBulkVolumeCumulative` et `exportedBulkVolumeCumulative` ;
- `summary.conservation` : `initial`, `bedrockEroded`, `final`, `balances`,
  `ok` et `issues` ;
- `summary.geomorphology` : `abandonmentEvents`, `paleochannelSegments`,
  `paleochannelSpatialGroups`, `preservedPaleochannels`,
  `destroyedPaleochannels`, `terraceIndividuals`, `terraceSets`,
  `terraceSetsByPaleochannel`, `preservedTerraces`, `destroyedTerraces` ;
- `summary.stratigraphy` : `strataCount`, `depositStrataCount`,
  `unconformityCount`, `zeroThicknessCount`, `unitCount`, `maxUnitsPerCell`,
  `meanStrataPerUnit`, `groupedDeposits` ;
- `inspectV2Cell().stratigraphicUnits` : unités dérivées de la cellule, avec
  `eventIds`, volumes, or, âges, processus, lithologie et provenances.

Invariant global M7B :

```text
volume initial + roche mère érodée
  = stock géologique final + transit + exports

or initial (alluvions + sources)
  = or stocké + transit + exports + source restante + attente
```

Les budgets internes M3/M4/M6 ne sont pas additionnés à nouveau. Les unités
stratigraphiques sont une vue dérivée : `StrataStore` et le journal
d'événements restent les sources de vérité, sans plafond de strates.

Séquence obligatoire par période :

1. hydrologie éventuelle ;
2. érosion M3 ;
3. libération de l'or M6 ;
4. transport et dépôt M4 ;
5. analyse M5 ;
6. concentration M6 ;
7. rafraîchissement M5 facultatif ;
8. validation.

M7 ne fournit pas :

- le branchement du générateur V2 dans `src/pipeline.js` ;
- une interface tactile ou un rendu des strates datées ;
- l'adaptateur legacy → strates ;
- la validation scientifique ou la calibration définitive ;
- de mesure dans l'application Android native.

---

## 14. Périmètre M8B

M8B ajoute une couche de prospection expérimentale au-dessus de la simulation
V2. Elle n'est pas branchée dans `src/pipeline.js` et ne change pas
`generateWorld({ engine: "v2" })`, qui reste indisponible.

Modules :

- `src/prospection/constants.js` : `PROSPECTION_TOOLS`,
  `PROSPECTION_DEFAULTS`, conditions par défaut ;
- `src/prospection/sampling.js` : `computeExtractionPlan`, `computePanPlan`,
  `simulatePan`, `simulateGoldClass` ;
- `src/prospection/sampleLedger.js` : `SampleLedger` ;
- `src/prospection/playerKnowledge.js` : `PlayerKnowledge` ;
- `src/prospection/prospectionState.js` : `ProspectionState` ;
- `src/prospection/prospectionService.js` : `ProspectionService` ;
- `src/prospection/index.js` : exports publics M8B ;
- `tools/prospect-v2.js` : démonstration CLI.

Contrat public M8B :

```js
const service = ProspectionService.fromSimulation(result, {
  seed: "yukon-1901/prospection",
  conditions: { season: "été", waterAvailable: 0 },
});

const observation = service.observeCell({ cell: 123 });
const sample = service.extractSample({
  cell: 123,
  volume: 0.02,
  sampleArea: 0.05,
  tool: "shovel",
  period: 1,
});
const pan = service.panSample(sample.id, {
  tool: "pan",
  waterAvailable: 100,
  durationSeconds: 240,
});
const knowledge = service.getKnowledge();
const publicSnapshot = service.snapshot();
const internalAudit = service.getInternalAudit();
const validation = service.validate();
```

`snapshot()` et `getKnowledge()` sont filtrés : ils ne contiennent pas l'or
exact prélevé, récupéré ou perdu. `getInternalAudit()` expose les ledgers exacts
et les budgets `sample` pour le diagnostic et la conservation.

Ajouts M8B au moteur V2 :

- `StrataStore.extract(cell, { volume, sampleArea })` ;
- `GeologyState.extractMaterial(cell, options)` et `geology.budgets.sample` ;
- `EVENT_TYPE.SAMPLE` ;
- `computeConservationBalance({ ..., samples })` ;
- `validateV2Simulation(result, { samples })` et
  `GoldCycleState.validate({ samples })`.

Invariant global étendu :

```text
volume initial + roche mère érodée
  = stock géologique final + transit + exports + prélèvements

or initial (alluvions + sources)
  = or stocké + transit + exports + source restante + attente + or prélevé
```

M8B ne fournit pas :

- le branchement dans `src/pipeline.js` ou dans le gameplay ;
- une interface tactile ou un rendu des prélèvements ;
- une géométrie de trou 2D/3D, une nappe phréatique ou un pompage ;
- l'économie, les machines, les sondages, les saisons complètes ou l'eau
  industrielle ;
- une validation scientifique des paramètres de battée ;
- une sauvegarde/restauration de l'état de prospection.
