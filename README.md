# Gold Rush Manager — Prototype GÉO-01

Générateur géologique expérimental de placers aurifères inspiré des vallées du
Yukon. Prototype observable dans un navigateur (y compris mobile Android),
sans dépendance ni build.

> ⚠️ Ce prototype n'est **pas** une simulation géologique validée
> scientifiquement. Voir `docs/RAPPORT.md`.

## Lancement local

Aucune installation nécessaire (ES modules natifs, serveur de fichiers statiques).

```bash
cd gold-rush-manager
python3 -m http.server 8080
```

Puis ouvrir http://localhost:8080 .

- Depuis un téléphone Android sur le même réseau : utiliser l'adresse IP de la
  machine (ex. `http://192.168.1.10:8080`).
- Alternative : `npx serve .` ou tout autre serveur statique.
- Les modules ES ne se chargent pas en `file://` : un serveur est requis.

## Tests

```bash
npm test        # ou : node tests/run_tests.js
npm run check   # suite complète + vérification des espaces blancs
node tests/run_tests.js --filter=M8B   # tests ciblés
```

93 tests automatiques couvrent : reproductibilité (graine), différence entre
graines, continuité du drainage jusqu'à l'exutoire, présence du réseau,
tracés de chenaux distincts, cohérence des couches (épaisseurs, sommation,
roche mère sous la surface), continuité des alluvions en vallée, bilan de
matière aurifère (libéré = déposé + en transit, recyclage sans création d'or),
masses finies par source, absence de NaN et teneurs bornées, localisation des
hotspots, inspection de colonne, empreintes codées en dur, cohérence de
l'affichage masse/volume/teneur, formatage FR des unités, et écriture du
registre d'audit (`audit/audit-report.json`). Depuis M0, ils vérifient aussi
la sélection `legacy`/`v2`, l'absence volontaire de V2, l'égalité stricte avec
la référence multi-graines et le comparateur d'empreintes. Depuis M1, ils
couvrent en plus `StrataStore`, `GeologyState`, l'ordre des périodes, la
surface, l'érosion partielle/complète, les discordances, les budgets et le
déterminisme. Depuis M2, ils vérifient aussi l'hydrologie déterministe, les
directions et poids MFD, l'absence de cycles, les bassins, la conservation de
l'eau, les dépressions, le réseau et l'historique des captures. Depuis M3,
ils couvrent aussi le plan d'érosion, l'incision verticale et latérale, la
résistance des matériaux, l'érosion de roche mère, la conservation des volumes,
masses et de l'or, le registre sédimentaire et le déterminisme multi-événements.
Depuis M4, ils vérifient aussi la capacité débit/pente/granulométrie, le routage
sur le réseau réel, le tri fin/grossier, les dépôts de faible énergie, les lacs
et bassins fermés, les strates datées, la conservation matière/or avec exports
et stocks en transit, le recalcul hydrologique après dépôt et le déterminisme
multi-topographies. Depuis M5, ils couvrent en plus les paléochenaux, les
captures/avulsions, l'enfouissement, la préservation, les réactivations, les
terrasses d'accumulation/érosion et les champs préparatoires à M6. Depuis M6,
ils vérifient en plus les sources finies, la libération proportionnelle, le
transport fin/grossier de l'or, les pièges issus de M5, la concentration locale
sans création de masse, les pièges stériles, le gravier basal, le remaniement,
la conservation avec exports/transit et le déterminisme multi-cycles. Depuis M7,
ils vérifient en plus l'orchestrateur complet M1–M6, le relief initial, le
remplissage alluvial, les sources, le calendrier, la conservation globale,
l'inspection/export, la calibration multi-graines et l'isolation du pipeline.
Depuis M7B, ils distinguent aussi les flux et cumuls de volumes, les segments,
groupes spatiaux et ensembles géomorphologiques, les unités stratigraphiques
dérivées, l'invariant global de conservation et la sortie texte de `--details`.
Depuis M8B, ils couvrent en plus les prélèvements destructifs locaux, la battée
statistique déterministe, la conservation avec or prélevé et la séparation entre
connaissance joueur filtrée et audit interne.

## Harnais de développement

Les règles communes et le protocole de mission sont dans `AGENTS.md`. Le suivi
des anomalies de l'audit Codex est dans `docs/AUDIT-REGISTER.md` et le modèle de
mission dans `docs/MISSION-TEMPLATE.md`. Les commits restent manuels et soumis à
une validation humaine explicite.

## Moteurs legacy / V2

Le moteur `legacy` reste le moteur par défaut et la référence géologique.

```js
generateWorld({ seed: "yukon-1901" });                    // legacy
generateWorld({ seed: "yukon-1901", engine: "legacy" });  // explicite
generateWorld({ seed: "yukon-1901", engine: "v2" });      // erreur (M0 à M8B)
```

Le générateur V2 n'est pas implémenté : `src/v2/generator.js` est un stub
volontaire. Les fondations M1 (`StrataStore`, `GeologyState`, événements,
érosion datée), l'hydrologie M2 (`computeHydrology`, `HydrologyState`),
l'érosion M3 (`computeErosionPlan`, `ErosionState`, `SedimentLedger`), la
sédimentation M4 (`SedimentationState`, `SedimentTransportLedger`,
`routeSediment`), la géomorphologie M5 (`GeomorphologyState`, paléochenaux,
terrasses), le cycle de l'or M6 (`GoldCycleState`, `GoldSourceLedger`,
sources, pièges, concentration, remaniement), l'orchestrateur expérimental M7
(`runV2Simulation`, état initial, diagnostic, export) et la prospection M8B
(`ProspectionService`, prélèvements, battée, connaissance joueur) sont
disponibles dans `src/v2/` et `src/prospection/` mais ne sont pas branchés sur
la génération. Le contrat V2 est décrit dans `docs/INTERFACE-V2.md`, les détails
M1 dans `docs/V2-STRATES-M1.md`, M2 dans `docs/V2-HYDRO-M2.md`, M3 dans
`docs/V2-EROSION-M3.md`, M4 dans `docs/V2-SEDIMENTATION-M4.md`, M5 dans
`docs/V2-PALEO-M5.md`, M6 dans `docs/V2-GOLD-CYCLE-M6.md`, M7 dans
`docs/V2-INTEGRATION-M7.md` et M8B dans `docs/V2-PROSPECTION-M8B.md`.

Diagnostic et performances de l'orchestrateur expérimental :

```bash
npm run diagnose:v2 -- --seed=yukon-1901 --size=64 --periods=6
npm run diagnose:v2 -- --json --out=/tmp/v2-report.json
npm run benchmark:v2 -- --sizes=32,64,128 --periods=4
npm run benchmark:v2 -- --sizes=64 --periods=6 --validate
```

Démonstration de prospection (expérimentale, hors gameplay) :

```bash
npm run prospect:v2 -- --seed=m8b-demo --size=20 --periods=1
npm run --silent prospect:v2 -- --seed=m8b-demo --json
```

Référence et comparaison :

```bash
node tools/compare-engines.js --seeds=yukon-1901 --engines=legacy,v2
node tools/compare-engines.js --json
node tools/generate-reference.js   # régénération explicite uniquement
```

`audit/legacy-reference.json` contient les empreintes et bilans de référence de
cinq graines. Il ne doit être régénéré qu'après une décision explicite de
changement de référence.

## Mode jeu V2 — extraction

Le mode extraction expérimental est accessible séparément du prototype legacy :

```bash
python3 -m http.server 8080
```

Puis ouvrir `http://localhost:8080/game.html` sur le téléphone ou le poste local.
Le mode legacy reste disponible sur `index.html`.

- toucher une cellule sur la carte ;
- choisir un volume et appuyer sur « Extraire » ;
- consulter les lots et les volumes de gravier extraits ;
- sauvegarder/restaurer la partie via un fichier JSON interne.

Le mode V2 utilise `runV2Simulation` et `ExtractionSession`. La teneur en or
n'est jamais affichée. Le checkpoint interne utilise WebCrypto : utiliser
`localhost` ou HTTPS, un accès LAN en HTTP simple peut désactiver l'extraction
avec un message explicite.

## APK Android de diagnostic

L'APK hors ligne est construit sans Gradle dans `android/` :

```bash
./android/build-apk.sh
```

Sortie : `android/build/gold-rush-manager-v2-debug.apk`
(package `com.ankool.goldrushmanager`, minSdk 24, targetSdk 35, signé en debug
v2/v3, sans permission réseau). La Release expérimentale est publiée ici :
https://github.com/Ankool29/Gold-Rush-Manager/releases/tag/v0.1.0-android-diag
(le dépôt étant privé, une session GitHub autorisée est nécessaire). Les assets web sont copiés automatiquement
dans l'APK ; `android/build/`, les assets générés et la clé de debug sont
ignorés par Git.

Installation sur un téléphone avec ADB ARM64 :

```bash
adb install -r android/build/gold-rush-manager-v2-debug.apk
```

Sans ADB, copier l'APK sur le téléphone, autoriser l'installation depuis le
gestionnaire de fichiers puis l'ouvrir. « Sauvegarder » et « Charger »
utilisent le sélecteur de documents Android ; la partie reste dans un fichier
JSON choisi explicitement.

Le panneau « Diagnostic » affiche la durée de génération, la dernière
extraction, la durée et la taille du snapshot, ainsi que le tas JavaScript si
disponible. Le bouton « Mémoire Android » interroge `Debug.MemoryInfo`.

Mesures complémentaires :

```bash
adb shell dumpsys meminfo com.ankool.goldrushmanager
adb logcat -s GoldRushDiag GoldRushWeb GoldRushSave GoldRushLoad
```

L'APK est signé avec une clé de debug locale et n'est pas destiné à une
publication Play Store. WebCrypto fonctionne via l'origine HTTPS locale
`appassets.androidplatform.net` ; aucune ressource n'est chargée du réseau.

## Utilisation

- Carte tactile : 1 doigt = déplacement, 2 doigts = zoom (molette + clic-glisser
  sur desktop). Un toucher court sélectionne une cellule.
- Chips de couches : Relief, Réseau hydro, Anciens chenaux, Roche mère,
  Couches, Or réel, Sources & dépôts.
- La sélection d'une cellule ouvre son inspecteur : colonne géologique,
  épaisseur et volume de chaque couche, compositions, propriétés, teneur de
  couche et teneur du paquet aurifère L2+L3 (g/m³, normalisée sur 1,0 m hors
  vallée), masses d'or en unités lisibles.
- « Générer » relance la génération avec la graine saisie ; « Audit JSON »
  télécharge graine, paramètres, règles, empreintes des étapes et bilan d'or.

## Architecture

```
src/
  core/    config.js (paramètres), rng.js (sfc32+cyrb128), noise.js (fbm)
  gen/     relief.js (vallée + affluents), hydro.js (priorité-flood, D8, accumulation)
  sim/     erosion.js (incision + diffusion), channels.js (phases de chenaux),
           goldTransport.js (marches, dépôt, recyclage)
  gold/    sources.js (veines dans le bassin versant)
  geo/     columns.js (colonnes compactes en tableaux typés + lithologies)
  audit/   ledger.js (registre, hachages FNV-1a), fingerprint.js, reference.js
  legacy/  generator.js (générateur actuel figé, référence)
  v2/      generator.js (stub V2), constants.js, events.js, strataStore.js,
           geologyState.js, hydrology.js, hydrologyState.js, erosion.js,
           erosionState.js, sedimentLedger.js, sedimentTransport.js,
           transportLedger.js, sedimentationState.js, geomorphology.js,
           geomorphologyState.js, goldCycle.js, goldCycleState.js,
           initialState.js, simulation.js, index.js
           (fondations M1, hydrologie M2, érosion M3, sédimentation M4,
           géomorphologie M5, cycle de l'or M6 et orchestrateur M7,
           non branchés)
  prospection/ constants.js, sampling.js, sampleLedger.js, playerKnowledge.js,
           prospectionState.js, prospectionService.js, index.js
           (prospection M8B, non branchée)
  engines.js (registre legacy/v2), pipeline.js (sélecteur et point d'entrée)
  ui/      main.js, mapView.js, layers.js, columnView.js
tools/     generate-reference.js, compare-engines.js, diagnose-v2.js,
           benchmark-v2.js, prospect-v2.js
tests/     run_tests.js
audit/     audit-report.json, legacy-reference.json (5 graines)
docs/      INTERFACE-V2.md, V2-STRATES-M1.md, V2-HYDRO-M2.md,
           V2-EROSION-M3.md, V2-SEDIMENTATION-M4.md, V2-PALEO-M5.md,
           V2-GOLD-CYCLE-M6.md, V2-INTEGRATION-M7.md, V2-PROSPECTION-M8B.md,
           CONCEPTION-GEO-02B.md, AUDIT-GEO-02A.md, AUDIT-REGISTER.md,
           MISSION-TEMPLATE.md
```

La prospection M8B fournit déjà une connaissance joueur filtrée au-dessus de la
simulation V2, sans toucher au générateur. Le futur branchement dans le gameplay
lira les colonnes via `getColumn()` et restera séparé de `GeologyState` et
`GoldCycleState`.

## Paramètres (modifiables dans `src/core/config.js`)

Concession 1 024 × 1 024 m ; cellule 4 m (256 × 256) ; vallée principale +
4 affluents ; 3 phases de chenaux (≥ 2 tracés distincts) ; 5 sources
aurifères ; graine texte quelconque.
