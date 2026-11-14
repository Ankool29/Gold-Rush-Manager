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
| C1 | P1 | Retraits calculés avant arrondi Float32 du stock. Érosion : 1 000 retraits de 1,1e-6 m d'une strate de 64 m créent ~0,0176 m³ apparent, ~0,01232 m³ solide, ~32,65 kg, 0,0011 g fin et 0,0022 g grossier ; à 32 m, l'arrondi cause une perte. Prélèvement : 1 000 extractions de 4e-7 m³ sur 0,01 m² laissent inchangée une strate de 1 m contenant 1 000/2 000 g, mais déclarent 0,0004 m³ et 0,025/0,05 g retirés. | `src/v2/strataStore.js` (`erode`, `extract`), `src/v2/geologyState.js` | Corrigé M11B-2 — validé par l'utilisateur le 2026-11-11 | M11B-2 | `tests/regression-m11a.js` — C1-érosion et C1-prélèvement ; apparent, solide, masse, or fin/grossier |
| C2 | P1 | Source de 1/2 g sur 1,6 m³ : une excavation unique libère 3 g ; 10 000 excavations du même support en petits volumes n'en libèrent aucun. Le substratum est réellement abaissé, mais les seuils de `release` empêchent le débit de la source. | `src/v2/goldCycle.js` (`GoldSourceLedger.release`), `src/v2/goldCycleState.js` | Corrigé M11C-2 — validé par l'utilisateur le 2026-11-11 | M11C-2 | `tests/regression-m11a.js` — C2 ; géométrie/solide/masse contrôlés, comparaison des deux classes d'or |
| C3 | P1 | Concentration entre stocks Float32 : strate basale de 1 m avec 1 000/2 000 g, 100 strates supérieures de 1 cm avec 0,01/0,02 g chacune, piège de poids 1. Création ~0,000244146 g fin et perte ~0,003710948 g grossier. | `src/v2/goldCycle.js` (`concentrateGoldInTraps`), `src/v2/strataStore.js` (`adjustGold`) | Corrigé M11D-2 — validé par l’utilisateur le 2026-11-11 | M11D-2 | `tests/regression-m11a.js` — C3 historique et huit scénarios C3 stricts, oracle binaire exact |
| C4 | P2 | 100 petits enregistrements de 1e-10 m³, 2,65e-7 kg et 5e-5 g de chaque classe sont sautés par M4, alors que `processedCount` avance. Après deux appels, aucun paquet ni stock accessible au prochain appel ; les valeurs subsistent seulement dans l'historique. | `src/v2/sedimentationState.js` (`_ingestSediment`, `hasMaterial`) | Correction M11E-5 validée — contrôles de publication | M11E-5 | `tests/regression-m11a.js` — C4 et `tests/regression-c4.js` — 15 scénarios, oracle exact des cinq métriques |
| C5 | P2 | 16 libérations positives successives d'une source de 0,001 g fin et 0,0008 g grossier sont créditées au sédiment et aux budgets, mais ne produisent aucun `GOLD_RELEASE`. | `src/v2/goldCycleState.js` (`releaseSources`) | Correction M11F-2 — validée par l’utilisateur pour publication | M11F-2 | `tests/regression-m11a.js` — C5 strict ; contributions, oracle binaire, erreurs et checkpoints |
| C6 | P2 | Une masse d'or finie de 1e40 g devient infinie au stockage Float32 ; `GeologyState.validate()` accepte l'état. Les deux classes d'or sont testées séparément dans le scénario. | `src/v2/strataStore.js` (`push`), `src/v2/geologyState.js` (`validate`) | Ouvert — scénario historique conforme après Float64 ; validation N1/N2 renforcée par M11G-2, validée par l’utilisateur | À définir après validation de M11A | `tests/regression-m11a.js` — C6 ; rejet explicite ou signalement des stocks non finis |

### Exécution et interprétation M11A

```sh
npm run test:regression:m11a -- --filter=C1  # strict C1 : 8 scénarios conformes
npm run test:regression:m11a -- --filter=C2  # strict C2 : 7 scénarios conformes
npm run test:regression:m11a                # strict global : C4/C5 échouent encore
npm run test:reproduce:m11a                 # référence M11C-2 : 17 conformes + 2 XFAIL
```

La suite M11A initiale contient **7 scénarios pour 6 anomalies**. M11B-2 ajoute
6 scénarios C1, puis M11C-2 ajoute 6 scénarios C2 : 19 scénarios au total,
dont 8 pour C1 et 7 pour C2. Elle est indépendante de la
suite historique (93 tests) et de M10A (4 tests), et n'est pas ajoutée à
`npm run check`. Les tolérances de comparaison du test sont locales ; aucune
tolérance physique n'est importée ou modifiée pour faire passer un scénario.

- `XFAIL` : violation de l'invariant avec la liste exacte de métriques connues.
- `ERROR` : exception inattendue, précondition invalide ou signature différente ;
  code 1 dans les deux modes. Une erreur d'exécution ne reproduit pas une anomalie.
- `PASS` : invariant respecté en mode strict.
- `XPASS` : invariant désormais respecté en mode reproduction ; code 1, pour
  imposer la relecture de la référence d'échecs attendus.

Une reproduction n'est ni une correction ni une validation scientifique. C1 a
été corrigée puis validée par l'utilisateur le 2026-11-11 après non-régression.
C2 a été corrigée puis validée par l'utilisateur le 2026-11-11. Les anomalies
C3–C6 restent ouvertes ; les PASS historiques C3/C6 ne les ferment pas.

## Évolution M11B-2 — correction C1, sans clôture de C2–C6

- C1 : migration `thickness`/`goldFine`/`goldCoarse` en Float64 dans le constructeur
  et la croissance ; débits réels réconciliés pour érosion et prélèvement.
  Volumes, masse, événements, budgets et registres reçoivent ces quantités.
  Les deux scénarios initiaux restent inchangés et passent en mode strict.
- Six scénarios complémentaires vérifient croissance/réutilisation, bilans locaux
  et cumulés, retraits complets/partiels/multistrates et demandes non satisfaites,
  retraits nuls sans débit d'or ni échantillon invalide, chaîne M3/M4 et battée,
  ainsi que leur déterminisme. Aucune assertion ni tolérance existante relâchée.
- C2, C4 et C5 : mêmes signatures d'échec attendues ; anomalies toujours ouvertes.
- C3 : scénario initial désormais conforme par effet du stockage partagé Float64.
  `concentrateGoldInTraps()` et `adjustGold()` ne sont pas corrigés ; anomalie ouverte.
- C6 : 1e40 g reste fini en Float64 ; le scénario initial devient conforme sans
  modification de `validate()`. Cela ne prouve pas une validation générale des
  valeurs non finies ; anomalie ouverte.
- Le mode reproduction exige les scénarios C1/C3/C6 conformes et les signatures
  C2/C4/C5 encore présentes. Toute réapparition de C1, exception, signature différente
  ou disparition non documentée d'un échec attendu provoque le code 1. Un PASS
  historique C3/C6 n'est pas une clôture de ces anomalies.

## Évolution M11C-2 — libération conservative de C2

- Suppression des deux filtres volumétriques dans `GoldSourceLedger.release()` ;
  prise en compte de tout apport positif fini et tout support initial positif fini.
- Cumul compensé haute/basse avec état signé explicite, plafonnement au support,
  cibles cumulées et débits réconciliés depuis les stocks réellement diminués.
  L'épuisement vide les reliquats d'or ; zéro et appels ultérieurs sont sans effet.
- Sept scénarios C2 stricts conformes : reproduction initiale inchangée, seuils
  0,001 m³/petits supports, 1/1 000/1 600/10 000 opérations et partitions
  irrégulières, épuisement, précision/instantanés, entrées invalides et périodes.
  Aucune assertion ou tolérance existante n'est affaiblie.
- Maximum mesuré : erreur de volume compensé 6,462e-14 m³ (oracle binaire exact),
  bilan d'or crédité + restant 1,102e-13 g, cible 2e-15 g, écart entre partitions
  nominalement équivalentes 6,939e-17 g. Pas de garantie d'identité bit à bit.
- M11A exige désormais C1 et C2 conformes, garde C3/C6 conformes seulement sur
  leurs scénarios historiques, et C4/C5 en XFAIL attendus. C3–C6 restent ouvertes.
- Le filtre d'initialisation des sources pauvres, les seuils amont, M10B, C1,
  les références legacy et les algorithmes C3–C6 ne sont pas modifiés.
- L'état numérique est ajouté aux instantanés (champ optionnel ancien = zéro),
  car nécessaire à une continuation déterministe ; aucun format de sauvegarde
  complet ou binaire n'est modifié. Voir le contrat M6.

## Évolution M11D-2 — concentration conservative de C3

M11D-1 retrouve C3 en Float64 : avec un receveur de 2^44 g et un donneur de
1/1024 g par classe, le débit de 0,000244140625 g fin et 0,0005859375 g grossier
n'entraîne aucun crédit. Le scénario historique seul ne permettait pas de fermer
l'anomalie. Les nombreuses contributions et répétitions peuvent aussi créer de
l'or ; les validations fondées sur de grandes sommes peuvent masquer ces écarts.

M11D-2 prépare un montant sur grille binaire commune, puis exige l'égalité exacte
des deux différences réelles avant écriture. Sinon l'or reste chez le donneur.
Aucun reliquat n'est créé. Les événements de concentration et cumuls utilisent
les mouvements acceptés. Le contrat et ses refus conservatifs sont décrits dans
`docs/V2-GOLD-CYCLE-M6.md`. Aucun seuil général n'est modifié.

C3 est corrigée dans le domaine couvert, **validée par l’utilisateur le 2026-11-11**.
C4 et C5 restent ouvertes et reproduites ; C6 reste explicitement ouverte malgré
son scénario historique conforme. Les assertions historiques ne sont pas affaiblies.

Validation M11D-2 : C3 9/9 strict, C1 8/8, C2 7/7, historiques 93/93,
M10A 4/4. M11A adaptée : 25 conformes + 2 XFAIL C4/C5, aucune erreur inattendue
ni XPASS. Résidus locaux/globaux C3 exactement nuls avec l'oracle binaire ;
écart maximal des résumés mesuré dans ces scénarios : 0 g. Ces observations
ne suppriment pas les limites générales des cumuls Number ni la nécessité de
validation humaine. Aucun algorithme C4–C6 ni tolérance générale modifié.

Finalisation M11D-2 : validation humaine reçue le 2026-11-11 ; commit et
publication autorisés après relance conforme des contrôles. C4–C6 restent ouvertes.

## M11E-4 — checkpoint M4 V1, sans correction C4

Ajout d'un format binaire séparé des rapports, préservant provenance, stocks,
curseurs, historiques, événements et état numérique C2 ; publication par candidat
validé puis remplacement atomique de la tête via un adaptateur abstrait.
Le registre sédimentaire est sauvegardé une seule fois par identité partagée.
Un état où C4 a déjà sauté un fragment ou créé un faux dépôt est refusé : la
restauration ne répare pas les stocks. C4 et C5 restent les deux XFAIL attendus,
C6 reste explicitement ouverte. Aucun algorithme C1–C6 ni tolérance modifié.
Contrat : `docs/V2-M4-CHECKPOINT-V1.md`. Tests dédiés : 17/17 ; validation humaine
requise avant publication. Aucun commit ni push autorisé dans cette mission.

## M11E-5 — conservation des petits sédiments C4

Présence par zéro exact, ingestion atomique et curseur par enregistrement,
dépôts physiques avant déclaration, réconciliation des cinq débits/crédits,
exports réconciliés et reliquats actifs. Aucun volume support artificiel.
Rollback local en cas d'erreur après crédit/événement. Tolérances et algorithmes
C1–C3/C5/C6 inchangés ; C5 et C6 restent explicitement ouvertes.

Le format et le décodeur checkpoint V1 restent inchangés. Les deux scénarios
checkpoint auparavant dédiés au refus de C4 vérifient maintenant la conservation
et la reprise réussie. Le scénario P1-01 M10A est adapté au reçu déjà exécuté et
aux reliquats, avec contrôles supplémentaires de solide/masse ; seuils inchangés.
M11A passe à 26 conformes et seulement C5 XFAIL attendu. La suite C4 stricte
comporte 15 scénarios ; bilans binaires indépendants des cinq métriques : zéro
écart observé. Correction C4 validée par l’utilisateur pour publication après harmonisation, pas de clôture
scientifique générale. Contrat : `docs/V2-SEDIMENTATION-M4.md`.


## M11F-2 — Traçabilité des libérations positives C5

Un GOLD_RELEASE par appel positif, sans seuil ; contributions par enregistrement
avec index, événement source, cellule, période et deux classes d'or. Les totaux
Number restent des résumés. Provenances primaires/remaniées séparées. Transaction
locale avec rollback des transferts et du journal avant/après append, y compris
si l'événement de remaniement échoue. Checkpoint V1 inchangé ; ancien checkpoint
et anciens événements lisibles, sans reconstitution des omissions historiques.

C5 devient une obligation stricte M11A, sans affaiblissement des assertions.
C6 reste explicitement ouverte : son scénario historique conforme depuis Float64
ne démontre pas une correction générale. Les limites d'arrondi des budgets et
des débits sources mises en évidence à l'audit M11F-1 restent distinctes de C5 ;
aucun transfert physique ni tolérance n'est modifié par M11F-2.


Validation M11F-2 : C5 strict 13/13 ; C1 8/8, C2 7/7, C3 9/9, C4 15/15,
checkpoints 17/17, M10A 4/4, historiques 93/93. M11A : 39 conformes sans XFAIL,
C6 toujours ouverte. Égalité binaire des débits/crédits/contributions sur les cas
C5 exécutés, sans généralisation aux résidus physiques Float64 hors périmètre.
Correction C5 validée par l’utilisateur ; publication autorisée après vérifications finales.


## M11G-2 — Validation numérique N1/N2 de C6

| Référence | Gravité audit | Résultat de correction | Tests |
|---|---|---|---|
| N1 | P1 | Contrôle explicite des stocks, budgets, volumes/masses dérivés et agrégats ; débordements détectés même si les éléments sont finis. Correction validée par l’utilisateur pour publication. | M11A `N1-` : 6 scénarios stricts, oracle binaire des cinq métriques |
| N2 | P1 | Refus des conversions Float32 et résultats hydrologiques non finis ; contrôle des types/longueurs, débits, altitudes, poids, bilans et résumés actifs. Correction validée par l’utilisateur pour publication. | M11A `N2-` : 5 scénarios stricts, capture et restauration corrompues |

C6 n'est pas clôturée globalement. N3, N4, N5, N6 et N7 restent hors périmètre :
aucune transaction ni écriture physique n'est corrigée par cette mission. Les
charges d'événements et options hors hydrologie ne deviennent pas implicitement
validées. Tolérances générales, C1–C5, legacy et format checkpoint V1 préservés.
Les anciens checkpoints numériquement invalides peuvent désormais être refusés,
sans réparation. Voir `V2-M4-CHECKPOINT-V1.md`.

## M11G-3 — Sécurisation locale N4/N6

N4 : résultats des ajouts d'or, ajouts de sources/concentrations et capacités
validés avant écriture ; préconditions locales des dépôts et rollback pool/journal.
N6 : géométries représentables, indices sources M6, identifiants métier connus,
marqueurs sans matière et nouvelles entrées sédimentaires cohérentes.
Correction ciblée validée par l’utilisateur pour publication : N4 strict 4 scénarios et N6
strict 3 scénarios dans M11A. Aucune tolérance modifiée, reliquats C4 préservés.
N1/N2 et C1–C5 restent couverts. C6 n'est pas clôturée globalement ; N3, N5 et N7
restent ouverts. Les contrôles ne constituent pas une sécurisation exhaustive de
toutes les opérations du moteur ni une transaction générale par période.

## M11G-4 — Atomicité N3, validation événementielle N5, options N7

Correction ciblée validée par l’utilisateur pour publication. Base :
`ee7bd2210b6c2ace60200fc827500121623f04cf`.

- N3 : `erodePeriod()` prévalide les options puis conserve une image temporaire
  des tableaux géologiques/stratigraphiques/sédimentaires, compteurs, budgets,
  journal et références d'historiques M3/hydrologie. Toute exception rétablit
  l'état antérieur, y compris identités des tableaux avant croissance.
- N5 : `EventLog.add()` valide avant insertion/consommation d'identifiant : type,
  période, nombres finis, signes des métriques physiques, bornes des cellules,
  références existantes non futures et charges requises des opérations physiques.
  GOLD_RELEASE exige des contributions positives, ordonnées par index sédimentaire,
  avec provenance cohérente et résumés Number recalculables dans le même ordre.
  Ces résumés ne remplacent pas l'oracle binaire. L'insertion/indexation possède
  son rollback local. `GeologyState.validate()` et le checkpoint contrôlent le
  journal ; la restauration vérifie aussi les références au registre primaire.
- N7 : options M3/M4 refusées avant recompute/ingestion ; fractions et poids des
  pièges M6 validés avant transfert. Dépôt, substratum et concentration restaurent
  stocks, budgets, surfaces, périodes, événements et cumuls concernés sur exception.
  Pas d'opérations physiques rejouées ni de gestionnaire général de transactions.

Les corrections signées et altitudes négatives finies restent autorisées ;
aucun seuil positif nouveau, sous-normaux et zéro signé préservés. Les contrôles
complets des journaux restent aux frontières de validation, hors transferts.
Les événements historiques GOLD_RELEASE sans contributions restent lisibles
comme historique incomplet ; tout nouvel appel positif exige ses contributions.

Tests ajoutés : N3 3 scénarios, N5 4, N7 3 ; chacun comprend plusieurs injections
ou entrées. Comparaisons intégrales des états, bilans binaires cinq métriques et
reprise après erreur ; corruptions re-signées refusées sans remplacement vivant.
C6 ne devient pas une garantie exhaustive : correction ciblée validée par
l’utilisateur, écritures mémoire externes et autres API hors frontières testées exclues.

## M11H-1 — F1, travail en cours non validé

Validation ciblée `ErosionState.validateSedimentFlows()` réutilisée par M3 et
le checkpoint : apparent, solide, masse totale historique, masse du substratum,
or fin/grossier. Références et sommes explicitement finies et non négatives.
Aucun paquet M4 ajouté aux flux M3. Le contrôle checkpoint réutilise les totaux
du validateur sédimentaire déjà exécuté.

Les trois corruptions 2700→2800 kg, 1987,5→2087,5 kg et 0,75→0,375 m³ sont
refusées aux quatre frontières, y compris après SHA recalculé ; holder vivant
et cinq stocks inchangés. La masse historique est un instantané antérieur
à l'inscription au ledger, pas une seconde dérivation physique indépendante
du calcul des matériaux M3. Une corruption conjointe des références reste hors
de cette preuve. F2/F3 ne sont pas corrigées.

Non livrable en l'état : les fixtures d'apport sédimentaire externe doivent encore
être remplacées par une production physique cohérente, sans exemption.
M11A 67/67, historiques 93/93 et M10A 4/4 ; checkpoints 16/20 (3 nouveaux cas
F1 réussis, 4 fixtures historiques refusées), C4 9/15. Pas de clôture F1.

## M11H-2 — Audit des fixtures F1 et correction M11H-1C

L'audit indépendant M11H-2 a confirmé les contrôles F1 du moteur mais refusé les
fixtures du commit `bfc92b5` : références fabriquées depuis les données
contrôlées, provenance aurifère fictive et propriétés remplacées. La branche
`work/m11h-1` n'est pas fusionnée.

| ID | Constat | Correction M11H-1C | Tests |
|---|---|---|---|
| H2-01 | `removedMass` créé directement depuis `material.mass` pour faire accepter un fragment ; masse non issue d'une opération M3. | Suppression de `creditM3()`/`record()` synthétiques. Les états d'intégration proviennent de `ErosionState.erodePeriod()` sur des strates réelles. Régression négative : `solidVolume=1e-10 m³`, masse injectée `100 kg`, masse physique attendue `2,65e-7 kg`, aucune production M3 ; `captureCheckpoint()` refuse en `ConservationMismatch` sans modifier l'historique. | Checkpoint M4 `H2-01 masse injectée sans production M3 refusée` ; F1 3/3 |
| H2-02 | Incréments artificiels de `sourceReleasedFine/Coarse` ; provenance aurifère fictive. | Aucun incrément manuel. Le scénario C2 crée une source réelle et appelle deux fois `releaseSources()` sur deux érosions réelles de bedrock ; source, transfert, budgets, contributions et événements sont concordants. | Checkpoint M4 `compensation C2 et continuation des sources` ; C5/M11A 67/67 |
| H2-03 | Remplacement silencieux de propriétés (gravier → roche, masse recalculée) et critère `TOLERANCE.volume` de représentabilité. | Les fixtures conservent origine, lithologie, granulométrie, volumes, masse et or ; la production M3 est vérifiée propriété par propriété. Aucun critère de tolérance ne décide de la représentabilité. | Checkpoints M4 21/21 ; C4 16/16 |

Séparation retenue : les tests unitaires de transport/reliquats et les seuils
numériques non physiquement produisibles restent explicitement synthétiques et
ne construisent aucun checkpoint. Les tests d'intégration checkpoint utilisent
des états physiquement cohérents. Les anomalies C1–C6 et F1 ne sont pas closes
par cette mission ; validation humaine et audit scientifique requis.

## M11H-4 — Régressions C4 permanentes

Scénarios indépendants validés pendant l'audit M11H-3, ajoutés à
`tests/regression-c4.js` sans modification de `src/` ni des validateurs :

- fragments issus de strates réelles de `Number.MIN_VALUE`, `10^-320` et
  `10^-11 m` ;
- routage M4, capture, restauration et continuation sur deux périodes ;
- dépôt partiel physique de `0,9236324676318529 m³` avec reliquat
  `0,07636753236814708 m³` ;
- conservation binaire exacte des cinq métriques, y compris la décomposition
  de chaque paquet `remaining + deposited + exported = initial` ;
- accessibilité des reliquats subnormaux après restauration.

Les valeurs du dépôt partiel sont dérivées d'une géométrie réelle
(`area=16`, topologie fermée, `referenceThickness=0,001`,
`maxTravelSteps=1`) et contrôlées par `1 - capacité` ; elles ne sont pas
posées indépendamment de la fixture. Aucune histoire M3 ni aucun budget
aurifère n'est fabriqué. C4 strict : 18/18 ; checkpoints M4 : 21/21 ;
M11A : 67/67 ; M10A : 4/4 ; historiques : 93/93.


## M11I-1 — F2 : cohérence de la traçabilité GOLD_RELEASE

| ID | Priorité | Constat | Correction | Statut |
|---|---|---|---|---|
| F2 | P2 | Un second GOLD_RELEASE sous un nouvel identifiant, une suppression ou une altération peuvent passer capture/restauration V1 ; SHA recalculé accepté. Exemple : débit fin/grossier de 1/2 g, journal à 2/4 g, stocks inchangés. Contournement complémentaire : suppression de `contributions` acceptée en mode `complete:false`, permettant une réaffectation entre crédits primaires. | Validation croisée des propriétaires M6, plages, unicité des index, crédits primaires et classes d'or, résumés/budgets/stocks. M11I-2 exige les contributions sur le chemin normal et refuse les événements sans contributions. | Corrigé M11I-2 ; tests locaux conformes, validation humaine requise. |

Validation ciblée dans `src/v2/goldReleaseValidation.js`, appelée par
`GoldCycleState.validateReleaseTrace()` et `validate()` ; les checkpoints utilisent
ce dernier appel existant. Aucun changement de physique, de tolérance générale
ou de format V1. Pas de scan ajouté aux transferts élémentaires.

Depuis M11I-2, les événements sans contributions sont refusés sur le chemin
normal de validation et de checkpoint. `complete:false` et `reducedEventIds`
restent des diagnostics, pas une acceptation. Les événements manquants pour un
appel positif restent refusés.
Les références entièrement falsifiées ensemble restent indiscernables d'un autre
historique cohérent ; les résumés Number ne constituent pas une preuve exacte
indépendante des stocks. Voir le contrat et la borne d'arrondi dans M11I-1,
`docs/MISSIONS.md`. F1 reste clôturée dans son périmètre ; F3 hors mission.

Validation M11I-1 : F2 13/13 (20 combinaisons corruption/frontière, capture et
restauration avec SHA valide), M11A strict 80/80, checkpoints 21/21, C4 18/18,
M10A 4/4, historiques 93/93. Les refus préservent l'état vivant complet. Premier
passage historique 88/93 : faux refus de concentration corrigés dans le nouveau
validateur, sans modifier les assertions. Aucune clôture automatique de F2.


## M11I-2 — Fermeture du contournement `complete:false`

Le mode réduit implicitement accordé aux événements sans `contributions` est
supprimé du chemin normal. La validation produit `missingContributions`, rend
`GoldCycleState.validate()` faux, et capture/restauration refusent l'état, y
compris avec SHA recalculé. Aucun marqueur legacy fictif n'est introduit.

Régressions ajoutées : suppression aux quatre frontières, contributions vides,
réaffectation d'or entre deux crédits primaires de même cellule, appels M6 vides
et quantités subnormales valides. Les cinq corruptions initiales restent
couvertes. La compatibilité historique V1 n'est pas démontrée : un checkpoint
sans contributions est désormais refusé, faute de pouvoir distinguer un ancien
événement d'une suppression récente.

Validation M11I-2 : F2 16/16, M11A strict 83/83, checkpoints M4 21/21, C4 18/18,
M10A 4/4, historiques 93/93. Validation humaine requise ; F3 non commencée.

## F3 — Benchmark checkpoint M4 hors schéma événementiel

| ID | Priorité | Constat | Correction | Statut |
|---|---|---|---|---|
| F3 | P3 | Le benchmark construisait un événement `EROSION` sans `removedThickness`, volumes, masse ni classes d'or, puis injectait les fragments directement dans le registre. Échec `champ événement absent/invalide: removedThickness` et incompatibilité F1 après correction de l'événement. | Fixture M3 physique : dépôt de `count` strates GRAVEL puis érosion réelle, avec assertion du nombre de fragments. Aucun événement ni crédit écrit à la main. | Corrigé F3 ; tests et benchmarks locaux conformes, validation humaine requise. |

Le benchmark reste une observation locale Node/Termux des coûts de capture,
sérialisation et restauration, pas une mesure Android native. À 100 fragments
non ingérés : 277 315 octets, capture ~46,6 ms, sérialisation ~63,7 ms,
restauration ~41,4 ms. Les séries 10/1000 et les modes `packets` sont détaillées
dans `docs/MISSIONS.md`. Le pic maxRSS ponctuel à ~978 Mo pour 1000 éléments
n'est pas stable et reste une limite de mesure. Aucune physique, tolérance,
format V1 ou gameplay modifié ; F1/F2 non rouverts.
