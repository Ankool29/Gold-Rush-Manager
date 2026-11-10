# Intégration expérimentale V2 — GÉO-02J / M7

**Statut** : implémentation M7 terminée et testée localement, en attente de
validation utilisateur. **86/86 tests** ; les 76 tests M1–M6 restent verts ;
empreintes legacy inchangées sur les 5 graines ; générateur V2 toujours
indisponible dans `src/pipeline.js`.

M7 fournit un orchestrateur expérimental complet M1–M6, des outils de diagnostic
et de mesure, une calibration multi-graines et une documentation de performance.
Il **n'active pas** le moteur V2 dans le jeu et ne modifie ni le gameplay, ni
l'interface tactile, ni le générateur legacy.

---

## 1. Portée

Inclus :

- état initial déterministe : relief, vallée, affluents, remplissage alluvial
  et sources aurifères ;
- simulation chronologique configurable : érosion M3, libération M6, transport
  et dépôt M4, analyse M5, concentration M6, rafraîchissement M5 ;
- validation par période et validation finale, avec conservation fine/grossière ;
- calendrier de périodes (`schedule`) pour modifier le ruissellement, le seuil
  de réseau, l'érosion, la sédimentation ou les options de concentration ;
- résumé, empreinte, instantané, inspection de cellule et export cellulaire ;
- outil de diagnostic JSON/texte et export ;
- outil de benchmark multi-tailles, multi-graines et multi-répétitions ;
- tests d'intégration et calibration sur plusieurs graines ;
- documentation des performances mesurées et des limites Android.

Exclus :

- branchement de V2 dans `src/pipeline.js` ;
- génération jouable, interface, gameplay ou rendu des strates datées ;
- adaptation legacy → strates ;
- validation scientifique du modèle ;
- modification de `src/legacy/generator.js`, des empreintes legacy ou de
  `audit/legacy-reference.json`.

---

## 2. Fichiers et exports

| Fichier | Rôle |
|---|---|
| `src/v2/initialState.js` | `buildInitialTerrain`, `buildInitialGeology`, `placeGoldSources` |
| `src/v2/simulation.js` | `runV2Simulation`, validation, résumé, instantané, inspection, export |
| `src/v2/conservation.js` | invariant global volume/solide/or, sans double comptage |
| `src/v2/stratigraphy.js` | registre complet et unités stratigraphiques dérivées |
| `src/v2/constants.js` | `INITIAL_STATE_DEFAULTS`, `M7_DEFAULTS` |
| `src/v2/index.js` | exports publics M7 |
| `tools/diagnose-v2.js` | diagnostic texte/JSON, inspection et export cellulaire |
| `tools/benchmark-v2.js` | mesures de temps par taille, graine et phase |
| `tests/run_tests.js` | 10 tests d'intégration M7/M7B, soit 86/86 |

Exports publics principaux :

```js
import {
  runV2Simulation,
  validateV2Simulation,
  summarizeV2Simulation,
  snapshotV2Simulation,
  inspectV2Cell,
  exportV2CellData,
  buildInitialTerrain,
  buildInitialGeology,
  placeGoldSources,
  SimulationV2Error,
  INITIAL_STATE_DEFAULTS,
  M7_DEFAULTS,
  M7_EROSION_DEFAULTS,
  M7_SEDIMENTATION_DEFAULTS,
  buildStratigraphicUnits,
  summarizeStratigraphy,
  computeConservationBalance,
} from "./src/v2/index.js";
```

---

## 3. État initial

### 3.1 Relief

`buildInitialTerrain()` construit une grille carrée avec :

- hauts plateaux par bruit fractal ;
- vallée principale ouest→est, sinueuse, à profil longitudinal concave ;
- affluents latéraux seedés ;
- lissage des versants ;
- distance à la vallée et épaisseur de remplissage initial.

La largeur effective de vallée est réduite sur les petites grilles pour éviter
les débordements de bord. Le relief est entièrement déterministe pour une graine
donnée.

### 3.2 Remplissage alluvial

`buildInitialGeology()` dépose, pour chaque cellule de vallée, trois couches
initiales datées P0 :

| Lithologie | Fraction indicative | Processus |
|---|---:|---|
| gravier | 35 % | chenal |
| sable | 45 % | barre |
| silt | 20 % | débordement |

Ces couches ne contiennent pas d'or initial. L'or provient uniquement des
sources de roche mère de M6. Le volume, le nombre de cellules et le nombre de
strates initiales sont exposés dans le résumé.

### 3.3 Sources aurifères

`placeGoldSources()` sélectionne des cellules du réseau hydrologique initial :

- répartition par quantiles de `x` pour couvrir le domaine ;
- séparation minimale seedée ;
- masse totale entre `700` et `2200 g` par source ;
- fraction fine `0,6`, fraction grossière `0,4` ;
- épaisseur minéralisée de `2 m` ;
- aucune source si le réseau est absent.

Les sources sont finies et suivent la libération proportionnelle de M6.

---

## 4. Simulation

### 4.1 API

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
  terrain: {},
  initialFill: {},
  erosion: {},
  sedimentation: {},
  gold: {},
  geomorphology: {},
  hydrology: {},
  sources: null,
  schedule: null,
});
```

Le résultat contient les états M1–M6, `periodRecords`, `timings`, `validation`,
`summary`, `warnings` et une empreinte stable.

### 4.2 Séquence par période

```text
1. hydrologie éventuelle (schedule)
2. érosion M3
3. libération de l'or M6
4. transport et dépôt M4
5. analyse des paléochenaux et terrasses M5
6. concentration dans les pièges M6
7. rafraîchissement M5 facultatif
8. validation et enregistrement de la période
```

Cet ordre est obligatoire : la libération précède l'ingestion M4, et la
concentration intervient après le dépôt et l'analyse M5.

### 4.3 Valeurs par défaut

`M7_DEFAULTS` :

```js
{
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
}
```

Le seuil de réseau par défaut est :

```text
max(4, floor(size × size / 4096))
```

Soit `4` pour 64×64 et `16` pour 256×256.

`M7_EROSION_DEFAULTS` renforce l'incision par rapport à M3 :

- `baseDepth: 1`, `maxDepthPerPeriod: 3` ;
- `maxBedrockDepthPerPeriod: 0,6` ;
- `lateralFraction: 0,15`, profondeur latérale maximale `0,5` ;
- roche mère latérale maximale `0,1`.

`M7_SEDIMENTATION_DEFAULTS` utilise `referenceThickness: 0,75` et
`referenceSlope: 0,02`.

### 4.4 Calendrier

Un tableau indexé par position ou par période permet de modifier une période :

```js
runV2Simulation({
  seed: "yukon-1901",
  size: 64,
  periods: 2,
  schedule: [
    { period: 1, runoff: 2, reason: "crue" },
    { period: 2, runoff: 0.1, reason: "étiage" },
  ],
});
```

Chaque entrée accepte `runoff`, `channelThreshold`, `hydrology`, `erosion`,
`sedimentation`/`transport`, `gold` et `reason`. Le ruissellement et le seuil de
réseau peuvent aussi être fournis directement.

---

## 5. Diagnostic et export

### 5.1 Outil de diagnostic

```bash
node tools/diagnose-v2.js
node tools/diagnose-v2.js --seed=yukon-1901 --size=64 --periods=6
node tools/diagnose-v2.js --json --out=/tmp/v2-report.json
node tools/diagnose-v2.js --details --out=/tmp/v2-snapshot.json
node tools/diagnose-v2.js --cell=123
node tools/diagnose-v2.js --export=/tmp/v2-cells.json
```

Options utiles :

| Option | Rôle |
|---|---|
| `--seed`, `--size`, `--periods`, `--cell-meters` | paramètres de simulation |
| `--start-period`, `--runoff`, `--channel-threshold` | conditions initiales |
| `--validate=false` | désactive la validation par période |
| `--json` | sortie JSON complète |
| `--details` | sections détaillées en texte ; avec `--json`/`--out`, instantané complet |
| `--cell=INDEX` | inspection d'une cellule |
| `--out=FICHIER` | écriture du rapport |
| `--export=FICHIER` | export de tous les champs cellulaires |

L'export cellulaire contient : surface, toit de roche mère, épaisseur alluviale,
or fin/grossier, teneur, masque de réseau, bassins, masque de paléochenaux et
masque de terrasses. `inspectV2Cell()` ajoute les unités stratigraphiques de la
cellule inspectée.

### 5.2 Résumé

`summarizeV2Simulation()` expose notamment :

- relief, volume et nombre de cellules alluvionnaires ;
- nombre de strates, strates maximales par cellule et événements ;
- réseau, exutoires et débit maximal ;
- or initial, stocké, en transit, exporté, en attente et restant en source ;
- teneurs moyenne, maximale et percentiles ;
- paléochenaux, terrasses, statuts et types ;
- périodes détaillées dans `periodRecords` ;
- temps par phase et empreinte finale.

Les avertissements couvrent : absence de source, de libération, d'or stocké, de
réseau, d'alluvions, de paléochenal, de terrasse, export excessif, or en attente
et absence de remplissage initial.

### 5.3 Consolidation M7B

M7B clarifie les diagnostics sans modifier les mécanismes physiques :

- `removedBulkVolumePeriod` et `removedBulkVolumeCumulative` distinguent le flux
  d'érosion et son cumul ; `removedBulkVolume` reste le flux périodique.
- `depositedBulkVolumePeriod` et `exportedBulkVolumePeriod` exposent les flux
  M4 ; `depositedBulkVolume` et `exportedBulkVolume` restent les cumuls, avec
  les alias explicites `depositedBulkVolumeCumulative` et
  `exportedBulkVolumeCumulative`.
- `summary.conservation` et `validation.checks.conservation` vérifient
  l'invariant global : matière initiale + roche mère érodée = stock final +
  transit + exports, et or initial = stock + transit + exports + source
  restante + attente. Les registres internes M3/M4/M6 ne sont pas additionnés
  une seconde fois.
- `summary.geomorphology` distingue désormais les événements d'abandon, les
  segments, les groupes spatiaux, les structures préservées/détruites, les
  terrasses individuelles et les ensembles de terrasses. Les tableaux
  historiques restent conservés.
- `summary.stratigraphy` expose le nombre de strates, de dépôts, de
  discordances, d'épaisseurs nulles et d'unités dérivées. `StrataStore` reste
  la source de vérité ; les unités regroupent uniquement des dépôts consécutifs
  de même période, processus et lithologie, sans traverser une discordance ou
  une érosion, et sans plafond arbitraire. `buildStratigraphicUnits()` conserve
  les `eventIds` et les provenances disponibles.
- `--details` affiche maintenant les sections conservation, géomorphologie,
  stratigraphie et validation en mode texte. `--json` et `--out` produisent
  l'instantané complet.

Limite de la vue stratigraphique : le regroupement est volontairement
conservateur. Il ne fusionne pas des dépôts de lithologies, processus ou
périodes différents, même si leur juxtaposition pourrait être compatible ; le
registre complet reste disponible pour toute analyse plus fine.

---

## 6. Calibration multi-graines

Campagne locale sur 3 graines, grille 64×64, 4 m/cellule, 6 périodes, validation
par période désactivée (validation finale conservée) :

| Graine | Temps | Strates | Max/cellule | Événements | Paléochenaux | Terrasses | Or stocké | Teneur moyenne |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `yukon-1901` | 3 792 ms | 32 989 | 126 | 75 623 | 165 | 828 | 1 484 g | 0,0164 g/m³ |
| `bonanza-creek-42` | 3 231 ms | 32 298 | 158 | 70 803 | 185 | 863 | 2 274 g | 0,0270 g/m³ |
| `klondike-7` | 2 553 ms | 34 623 | 166 | 78 164 | 168 | 844 | 2 171 g | 0,0235 g/m³ |

Toutes les simulations sont valides, sans avertissement bloquant. Les résultats
ne sont pas forcés : le modèle ne garantit pas la présence de paléochenaux, de
terrasses ou d'or dans toutes les configurations, et les cas pauvres restent
acceptables.

La teneur moyenne reste faible à l'échelle du domaine, ce qui est attendu : l'or
est concentré dans un petit nombre de cellules et la moyenne inclut toutes les
alluvions. Les percentiles et la teneur maximale sont plus informatifs pour la
calibration.

---

## 7. Performances mesurées

Environnement de mesure :

- Node.js `v24.22.1` ;
- plateforme rapportée par Node : `android/arm64` ;
- 8 CPU, mémoire totale ~10,9 Gio ;
- mesures locales, sans interface, sans navigateur et sans application Android
  native.

Mesures avec validation par période désactivée, 4 périodes :

| Taille | Temps moyen | ms/période | Strates | Max/cellule | Événements | Paléochenaux | Terrasses |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 32×32 | 662 ms | 166 | 5 993 | 88 | 12 208 | 26 | 102 |
| 64×64 | 2 067 ms | 517 | 26 568 | 128 | 53 785 | 125 | 597 |
| 128×128 | 6 304 ms | 1 576 | 80 574 | 325 | 160 582 | 441 | 2 096 |
| 256×256 | 9 586 ms | 2 397 | 131 874 | 235 | 242 438 | 837 | 3 571 |

Mesures 64×64, 6 périodes :

| Validation par période | Temps total | ms/période |
|---|---:|---:|
| désactivée | 3 731 ms | 622 |
| activée | 6 843 ms | 1 141 |

Mesures 256×256, 6 périodes, validation par période désactivée :

| Taille | Temps | RSS après exécution | Heap utilisé | Strates | Événements |
|---:|---:|---:|---:|---:|---:|
| 64×64 | 3 814 ms | 278 Mo | 167 Mo | 32 989 | 75 623 |
| 128×128 | 12 271 ms | 596 Mo | 445 Mo | 102 696 | 231 850 |
| 256×256 | 20 196 ms | 732 Mo | 530 Mo | 171 401 | 362 943 |

La validation par période représente une part importante du temps sur les
petites grilles. Elle est activée par défaut pour la sûreté ; le benchmark et
certaines campagnes de calibration la désactivent, tout en conservant la
validation finale.

La mémoire est mesurée après l'exécution, dans un processus Node.js distinct par
taille, sans forcer le ramasse-miettes. Elle n'est donc pas un pic exact, mais
elle montre un dépassement net de la cible Android de 100–150 Mo.

### Limites de performance

- Aucune mesure dans l'application Android native ni dans le navigateur mobile.
- Les temps varient selon la graine, le réseau, le nombre de dépôts et le nombre
  de strates.
- La croissance des strates reste le principal risque mémoire : jusqu'à 235
  strates pour une cellule à 256×256 et 171 401 strates au total.
- La mémoire observée à 256×256×6 périodes (~732 Mo RSS) dépasse largement la
  cible Android de 100–150 Mo. Une compaction des strates, la libération des
  historiques intermédiaires ou une réduction de la grille devront être
  étudiées avant tout branchement.
- Le benchmark n'impose pas de plafond arbitraire de strates ; une compaction
  ou un regroupement des dépôts très fins est une piste prioritaire.
- La cible indicative de 5–20 s pour 256×256 et 6 périodes est atteinte à la
  limite haute : ~20,2 s sans validation par période. Avec validation par
  période, le temps serait supérieur.

---

## 8. Tests

10 tests d'intégration ajoutés :

1. relief initial déterministe, remplissage, sources sur le réseau ;
2. simulation complète déterministe, validation et conservation fine/grossière ;
3. calendrier, chronologie M6 et validation par période optionnelle ;
4. calibration multi-graines sans forcer les résultats ;
5. inspection de cellule, export cellulaire et instantané ;
6. options, erreurs et isolation du pipeline legacy ;
7. flux et cumuls explicites des volumes M3/M4 ;
8. compteurs géomorphologiques et unités stratigraphiques ;
9. invariant global de conservation ;
10. sortie texte de `--details`.

Résultat : **86/86 tests réussis**. Les 76 tests M1–M6 restent verts. Le
générateur V2 reste indisponible via `generateWorld({ engine: "v2" })`.

---

## 9. Limites et suites

- V2 n'est pas branché sur `src/pipeline.js` ; l'interface continue d'utiliser
  le legacy.
- L'orchestrateur est expérimental et n'est pas une simulation scientifique
  validée.
- Les paramètres de relief, d'érosion, de sédimentation et de concentration
  restent des hypothèses de calibration.
- Le nombre de strates peut croître fortement ; la mémoire sur un appareil
  Android réel reste à mesurer. La vue en unités réduit le nombre de strates
  affichées (21 179 unités pour 32 989 strates sur la référence 64×64×6), mais
  ne compacte pas le stockage sous-jacent.
- L'adaptateur legacy → strates et le rendu des strates datées restent à faire.
- Une comparaison A/B legacy/V2 sur des métriques géologiques reste à conduire
  avant tout branchement.
- Aucun commit n'est effectué par cette mission.
