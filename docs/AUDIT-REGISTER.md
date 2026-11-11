# Registre des anomalies — audit indépendant Codex

**Source** : audit indépendant Codex couvrant M1 à M8B, référence Git
`683b7e8`. Le rapport détaillé n'est pas présent dans ce dépôt au moment de
M9 ; les champs non documentés restent donc à compléter. Les détails de
P1-01 à P1-03 ont été transmis pour M10A et reproduits par tests.

**Compteurs annoncés** : 6 anomalies P1, 6 anomalies P2, 1 anomalie P3, soit
13 anomalies.

## Règles

- Ne pas inventer une description, un fichier, une mission ou un test absent du
  rapport source.
- Une anomalie reste **ouverte** jusqu'à correction, test de non-régression et
  validation humaine.
- Une correction ne peut pas modifier une tolérance physique pour masquer le
  défaut.
- Toute correction doit préserver le déterminisme, la conservation, la
  provenance et la chronologie.
- Ne pas confondre ce registre avec `docs/AUDIT-GEO-02A.md`, qui est un audit
  antérieur du modèle legacy.

## Registre

| ID | Priorité | Description | Fichiers concernés | État | Mission de correction | Test de non-régression |
|---|---|---|---|---|---|---|
| P1-01 | P1 | Dépôt sous `TOLERANCE.volume` : la porosité était forcée à 0, donc le volume solide stocké devenait égal au volume apparent. Cas reproduit : volume apparent 0,0005 m³, volume solide 0,0003 m³, porosité attendue 0,4, porosité obtenue 0, volume solide stocké ~0,0005 m³. Correction M10B-1 : porosité calculée dès que le volume apparent est strictement positif, sans seuil ni changement de tolérance. | `src/v2/sedimentTransport.js` (`depositFraction`), `src/v2/geologyState.js` (`addDeposit`) | Corrigé — en attente de validation humaine | M10B-1 | `tests/regression-m10a.js` — P1-01 |
| P1-02 | P1 | Disparition de petites quantités d'or : libération par érosion sous `TOLERANCE.gold` et suppression de strates sous `TOLERANCE.thickness` sans déclarer leur or. Cas reproduits : source de 0,001 g sur 16 m³, 16 érosions de 1 m³, libération 0,0000625 g/érosion non ajoutée ; strate de 5e-7 m contenant 1 g supprimée avec 0 g déclaré. Correction M10B-2 : toute libération positive est créditée au sédiment et au budget sans seuil ; toute strate d'épaisseur positive est érodée et comptabilisée, même sans or ; seules les strates nulles sans or sont nettoyées silencieusement. | `src/v2/goldCycleState.js` (`releaseSources`), `src/v2/strataStore.js` (`erode`) | Corrigé — en attente de validation humaine | M10B-2 | `tests/regression-m10a.js` — P1-02a, P1-02b |
| P1-03 | P1 | Érosion de roche mère comptabilisée sans abaissement mesurable du bedrock : 1 000 érosions de 0,00001 m sur une cellule de 16 m² déclaraient ~0,16 m³ et ~432 kg, mais l'altitude restait à 1 000 m (précision Float32). Correction M10B-3B : `bedrockTop` et `surface` sont en `Float64Array` ; `erodeBedrock()` mesure `before - after` et comptabilise l'abaissement réel, sans événement ni budget si l'abaissement est nul. Après correction : abaissement 0,009999999974752 m, volume 0,159999999596 m³, identique au budget. Limite restante : la copie de surface hydrologique reste en Float32. | `src/v2/geologyState.js` (`erodeBedrock`, `bedrockTop`, `surface`) | Corrigé — validé | M10B-3B | `tests/regression-m10a.js` — P1-03 |
| P1-04 | P1 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
| P1-05 | P1 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
| P1-06 | P1 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
| P2-01 | P2 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
| P2-02 | P2 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
| P2-03 | P2 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
| P2-04 | P2 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
| P2-05 | P2 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
| P2-06 | P2 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
| P3-01 | P3 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |

## Reproductions M10A

```sh
npm run test:regression:m10a
```

Depuis M10B-3B, les quatre reproductions réussissent : P1-01, P1-02a, P1-02b
et P1-03. Cette suite dédiée n'est volontairement pas incluse dans
`npm run check` : la suite principale reste à 93/93. Une reproduction ne ferme
pas l'anomalie ; la fermeture exige une validation humaine.

## Mise à jour d'une fiche

Lorsque le rapport source est disponible, remplacer les champs « À compléter »
et « À définir » par les informations vérifiables du rapport. Ajouter ensuite :

- la mission de correction autorisée ;
- le test de non-régression, exécuté avant fermeture ;
- la date et l'auteur de la validation humaine.

Une anomalie P1 non qualifiée ne doit pas être corrigée « au passage » dans une
mission sans périmètre explicite.

## Audit GEO-02Q / M10C — reproductions GEO-02R / M11A

Source : rapport indépendant M10C fourni dans la conversation de mission,
référence `4ab4816bcb5948963f21b8656e5601234d42f545`. Les identifiants C1–C6
sont distincts du registre M1–M8B ci-dessus : aucune entrée historique n'est
remplacée et aucune correspondance avec les fiches non qualifiées n'est supposée.

| ID | Priorité | Description et contre-exemple | Fichiers concernés | État | Mission de correction | Test de non-régression |
|---|---|---|---|---|---|---|
| C1 | P1 | Retraits calculés avant arrondi Float32 du stock. Érosion : 1 000 retraits de 1,1e-6 m d'une strate de 64 m créent ~0,0176 m³ apparent, ~0,01232 m³ solide, ~32,65 kg, 0,0011 g fin et 0,0022 g grossier ; à 32 m, l'arrondi cause une perte. Prélèvement : 1 000 extractions de 4e-7 m³ sur 0,01 m² laissent inchangée une strate de 1 m contenant 1 000/2 000 g, mais déclarent 0,0004 m³ et 0,025/0,05 g retirés. | `src/v2/strataStore.js` (`erode`, `extract`), `src/v2/geologyState.js` | Reproduit — ouvert | À définir après validation de M11A | `tests/regression-m11a.js` — C1-érosion et C1-prélèvement ; apparent, solide, masse, or fin/grossier |
| C2 | P1 | Source de 1/2 g sur 1,6 m³ : une excavation unique libère 3 g ; 10 000 excavations du même support en petits volumes n'en libèrent aucun. Le substratum est réellement abaissé, mais les seuils de `release` empêchent le débit de la source. | `src/v2/goldCycle.js` (`GoldSourceLedger.release`), `src/v2/goldCycleState.js` | Reproduit — ouvert | À définir après validation de M11A | `tests/regression-m11a.js` — C2 ; géométrie/solide/masse contrôlés, comparaison des deux classes d'or |
| C3 | P1 | Concentration entre stocks Float32 : strate basale de 1 m avec 1 000/2 000 g, 100 strates supérieures de 1 cm avec 0,01/0,02 g chacune, piège de poids 1. Création ~0,000244146 g fin et perte ~0,003710948 g grossier. | `src/v2/goldCycle.js` (`concentrateGoldInTraps`), `src/v2/strataStore.js` (`adjustGold`) | Reproduit — ouvert | À définir après validation de M11A | `tests/regression-m11a.js` — C3 ; bilan avant/après, volumes et masse inchangés |
| C4 | P2 | 100 petits enregistrements de 1e-10 m³, 2,65e-7 kg et 5e-5 g de chaque classe sont sautés par M4, alors que `processedCount` avance. Après deux appels, aucun paquet ni stock accessible au prochain appel ; les valeurs subsistent seulement dans l'historique. | `src/v2/sedimentationState.js` (`_ingestSediment`, `hasMaterial`) | Reproduit — ouvert | À définir après validation de M11A | `tests/regression-m11a.js` — C4 ; matière ingérée + attente accessible sur deux appels, cinq métriques |
| C5 | P2 | 16 libérations positives successives d'une source de 0,001 g fin et 0,0008 g grossier sont créditées au sédiment et aux budgets, mais ne produisent aucun `GOLD_RELEASE`. | `src/v2/goldCycleState.js` (`releaseSources`) | Reproduit — ouvert | À définir après validation de M11A | `tests/regression-m11a.js` — C5 ; sommes des événements comparées aux transferts des deux classes |
| C6 | P2 | Une masse d'or finie de 1e40 g devient infinie au stockage Float32 ; `GeologyState.validate()` accepte l'état. Les deux classes d'or sont testées séparément dans le scénario. | `src/v2/strataStore.js` (`push`), `src/v2/geologyState.js` (`validate`) | Reproduit — ouvert | À définir après validation de M11A | `tests/regression-m11a.js` — C6 ; rejet explicite ou signalement des stocks non finis |

### Exécution et interprétation M11A

```sh
npm run test:regression:m11a  # strict : code 1 attendu sur la référence M10C
npm run test:reproduce:m11a   # reproduction : code 0 si les 7 signatures connues sont retrouvées
```

La suite contient **7 scénarios pour 6 anomalies**. Elle est indépendante de la
suite historique (93 tests) et de M10A (4 tests), et n'est pas ajoutée à
`npm run check`. Les tolérances de comparaison du test sont locales ; aucune
tolérance physique n'est importée ou modifiée pour faire passer un scénario.

- `XFAIL` : violation de l'invariant avec la liste exacte de métriques connues.
- `ERROR` : exception inattendue, précondition invalide ou signature différente ;
  code 1 dans les deux modes. Une erreur d'exécution ne reproduit pas une anomalie.
- `PASS` : invariant respecté en mode strict.
- `XPASS` : invariant désormais respecté en mode reproduction ; code 1, pour
  imposer la relecture de la référence d'échecs attendus.

Une reproduction n'est ni une correction ni une validation scientifique. Toutes
les anomalies C1–C6 restent ouvertes jusqu'à correction, non-régression et
validation humaine explicite.
