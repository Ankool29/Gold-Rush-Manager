# Décisions de conception — Gold Rush Manager

Journal vivant des principes qui guident les missions. Chaque décision a un
identifiant stable ; toute mission doit rester compatible avec elles, ou
proposer explicitement une révision.

| ID | Décision | Statut |
|---|---|---|
| D-01 | Simulation géologique crédible, pas scientifiquement validée | Acquis (prototype) |
| D-02 | Or et sous-sol persistants | Acquis (prototype) |
| D-03 | Prospection incertaine | Partiel (M8B) |
| D-04 | Le terrain influence l'exploitation | Partiel |
| D-05 | Saisons | À venir |
| D-06 | Machines autonomes | À venir |
| D-07 | Eau et économie | À venir |
| D-08 | Déterminisme et auditabilité | Acquis |
| D-09 | Séparation génération / simulation / stockage / visualisation / connaissance | Acquis |
| D-10 | Prototype d'abord : pas d'économie, machines, sondages, saisons, eau industrielle dans le périmètre actuel ; extraction de prospection limitée autorisée depuis M8B | Révisé (M8B) |
| D-11 | Crédibilité géologique prioritaire ; performance et nombre de périodes non figés | Acquis pour la V2 |
| D-12 | Orchestrateur V2 expérimental séparé du pipeline tant que la validation A/B n'est pas faite | Acquis (M7) |
| D-13 | Registre stratigraphique complet + unités dérivées, et diagnostics distinguant flux, cumuls, fragments et systèmes | Acquis (M7B) |
| D-14 | Prospection destructive locale et connaissance joueur séparée de la vérité exacte | Acquis (M8B) |

## D-01 — Simulation géologique crédible, pas scientifiquement validée

Le modèle doit produire des structures cohérentes (relief, réseau hydrographique,
chenaux, terrasses, couches, concentrations d'or) et rester **observable et
testable**. La crédibilité prime sur le réalisme physique. Le prototype ne doit
jamais être présenté comme une simulation validée : voir `docs/RAPPORT.md`.

## D-02 — Or et sous-sol persistants

Le monde est généré une fois par graine. Les colonnes géologiques compactes
(`src/geo/columns.js`) sont la **source de vérité** du sous-sol. Une future
exploitation modifiera ces colonnes ; elle ne régénérera jamais le monde.

## D-03 — Prospection incertaine

Le joueur ne voit pas les teneurs réelles. Sa connaissance est partielle
(indices de surface, prélèvements, battées). M8B fournit une première couche de
prospection destructive : `ProspectionService` expose une observation filtrée
(présence détectée, teneur estimée, confiance, interprétation) tandis que
l'or exact prélevé/récupéré/perdu reste dans le ledger interne. Un résultat
négatif est explicitement non concluant. L'interface diagnostic actuelle reste
un outil de **développement**, pas une vue de jeu : le futur système de
connaissance du joueur se branchera au-dessus de `pipeline.js` via
`getColumn()`, sans exposer `GeologyState` ni `GoldCycleState`.

## D-04 — Le terrain influence l'exploitation

Pente, profondeur de la roche mère, épaisseur des alluvions, présence d'eau et
accès conditionnent la faisabilité et le coût des opérations. Le relief n'est
pas décoratif : il doit contraindre le gameplay.

## D-05 — Saisons

Le jeu devra comporter des cycles saisonniers (gel/dégel, débit des cours d'eau,
accès au terrain) modulant les opérations. Non implémenté.

## D-06 — Machines autonomes

Les équipements auront capacités, consommation et maintenance, avec une
automatisation progressive des tâches. Non implémenté.

## D-07 — Eau et économie

Gestion de l'eau (pompage, rejets, contraintes) et économie (coûts, revenus,
risque) seront des systèmes de jeu à part entière. Non implémentés.

## D-08 — Déterminisme et auditabilité

Toute génération est reproductible à partir de la graine. Aucun aléa hors du
PRNG seedé. Graine, paramètres, règles et empreintes d'étapes sont conservés
pour audit ultérieur (`src/audit/ledger.js`).

## D-09 — Séparation des responsabilités

Génération du relief, évolution des chenaux, érosion/sédimentation, transport et
dépôt de l'or, stockage des colonnes, visualisation et futur système de
connaissance restent des modules distincts (`src/gen`, `src/sim`, `src/gold`,
`src/geo`, `src/ui`).

## D-10 — Prototype d'abord

Hors périmètre tant que les fondations ne sont pas stables : économie, machines,
sondages, saisons, gestion de l'eau industrielle. M8B autorise une **extraction
de prospection limitée** (prélèvements et battée), sans exploitation minière,
sans économie et sans machines. Toute mission qui introduit un autre volet doit
d'abord mettre à jour ce journal et `docs/MISSIONS.md`.

## D-11 — Crédibilité géologique prioritaire, performance non plafonnée

Pour le générateur chronologique V2 :

- la crédibilité géologique prime sur la vitesse de génération ;
- aucune limite stricte de 30 secondes n'est imposée ; les durées restent des
  objectifs indicatifs ;
- le nombre de périodes doit pouvoir varier selon les besoins géologiques ;
- les critères de forme (largeur de pay streak, terrasses, sinuosité) sont des
  **hypothèses de calibration**, pas des résultats à imposer artificiellement ;
- la conservation de la matière et le déterminisme restent non négociables ;
- la consommation mémoire doit rester raisonnable pour Android.


## D-12 — Orchestrateur V2 expérimental séparé du pipeline

M7 fournit `runV2Simulation`, le diagnostic, l'export et le benchmark pour
valider la chaîne M1–M6 sans activer le moteur V2 dans le jeu. Le générateur V2
reste indisponible via `generateWorld({ engine: "v2" })` et `src/pipeline.js`
n'est pas modifié.

Le branchement dans le pipeline, l'interface des strates datées et le gameplay
devront faire l'objet d'une mission explicite après :

- validation utilisateur de M7 ;
- comparaison A/B legacy/V2 sur plusieurs graines ;
- mesure de la mémoire et du temps sur un appareil Android réel ;
- décision sur la compaction des strates très fines.


## D-13 — Registre complet et unités stratigraphiques dérivées

Les strates et les événements de dépôt restent la **source de vérité** et ne
sont ni plafonnés ni fusionnés. Une vue dérivée peut regrouper uniquement des
dépôts consécutifs de même période, processus et lithologie, sans traverser une
discordance ou une phase d'érosion. Les unités conservent les `eventIds`, les
volumes, les masses, l'or, les âges et les provenances disponibles.

Les diagnostics distinguent explicitement :

- flux périodiques et cumuls de volumes ;
- événements historiques, segments de paléochenaux et groupes spatiaux ;
- paléochenaux préservés/détruits, terrasses individuelles et ensembles ;
- registre complet des strates et unités dérivées.

La conservation globale est vérifiée sans additionner une seconde fois les
budgets internes M3/M4/M6. Si un regroupement sûr n'est pas possible, la vue
dérivée reste conservatrice et les limites sont documentées.

## D-14 — Prospection destructive locale et connaissance séparée

M8B introduit une prospection physique sur la V2 :

- le prélèvement est **local et destructif** : il retire une fraction d'une
  cellule et met à jour les budgets géologiques ; le monde n'est jamais
  régénéré ;
- les budgets `sample` et le ledger de prospection conservent la vérité exacte
  (volume, masse, or prélevé/récupéré/perdu) pour l'audit et la conservation ;
- le joueur ne reçoit qu'une connaissance filtrée : présence détectée ou non,
  teneur estimée, confiance et interprétation ;
- un résultat négatif ne prouve jamais l'absence de gisement ;
- la battée est un modèle statistique déterministe par particules, pas une
  lecture de la teneur exacte ;
- l'extraction ne passe pas par `geology.erode()` et ne modifie ni le legacy ni
  le pipeline de génération ;
- V2 et la prospection restent expérimentaux tant que la validation A/B et la
  validation utilisateur ne sont pas faites.

## D-15 — Frontière entre géologie et stocks industriels

- `GeologyState`/V2 reste seul propriétaire des matériaux encore dans le sol.
- `GameLedger` ne possède que les stocks déjà extraits : gravier, transit,
  alimentation d'usine, concentrés, résidus, or récupéré et or vendu.
- Aucun second registre géologique n'est autorisé dans le gameplay.
- Toute extraction future devra effectuer un transfert contrôlé et traçable
  depuis V2, avec conservation des cinq métriques.
- Les stocks initiaux du ledger sont des apports externes déjà extraits, pas une
  représentation du sous-sol.
- Les commandes non implémentées sont refusées explicitement ; aucune machine,
  économie ou interface n'est simulée par anticipation.

### D-15.1 — Règles physiques des stocks et transports

- Unités du contrat gameplay : `bulkVolume` et `solidVolume` en m³, `mass` en
  kg, `goldFine` et `goldCoarse` en g, conformément au contrat V2.
- Les stocks physiques — gravier, transit, alimentation d'usine, concentrés,
  résidus — ne peuvent être non vides que si volume apparent, volume solide et
  masse sont strictement positifs, avec `solidVolume <= bulkVolume`.
- L'or fin et grossier total d'un stock physique, exprimé en grammes, ne peut
  dépasser la masse du matériau convertie en grammes. La comparaison
  `goldFine + goldCoarse <= mass × 1000` est effectuée en unités binaires
  exactes, sans conversion flottante intermédiaire, sans tolérance et sans
  perte des subnormaux.
  Le lien masse/volume solide n'est pas fixé dans le ledger : aucune densité
  lithologique n'y est inventée.
- Les bornes décimales non exactement représentables en binaire peuvent être
  refusées à l'égalité ; c'est une conséquence assumée de l'exactitude, pas une
  tolérance cachée.
- Les stocks `recoveredGold` et `soldGold` sont des exceptions légitimes :
  ils portent uniquement de l'or fin/grossier, sans volume apparent, volume
  solide ni masse physique.
- Les transferts de transport sont conservatifs et sans séparation : le
  matériau déplacé doit être exactement proportionnel au stock source pour les
  cinq métriques, contrôlé en unités binaires. Aucun enrichissement ni appauvrissement
  aurifère n'est autorisé pendant le transport.
- Les routes actuelles sont uniquement des routes de transport physique. Le
  lavage, la concentration et la vente restent des opérations futures distinctes.
- Un ledger est invalide si `totals()` ou `initialTotals()` produisent `NaN` ou
  `Infinity`, même lorsque chaque stock individuel est fini.
- **Amendement GRM-GAME-03A (validé le 2026-11-16).** L'or est comptabilisé
  séparément de la masse du matériau : `mass` est la masse de la matrice
  minérale, l'or n'est porté que par `goldFine` et `goldCoarse`. C'est déjà la
  convention du moteur V2 (`mass = volume solide × densité des grains`, or
  suivi à part) ; aucune donnée physique historique n'est modifiée. La borne
  `goldFine + goldCoarse <= mass × 1000` reste un contrôle de plausibilité,
  pas une équation de conservation. Un traitement qui retire de l'or d'un lot
  ne modifie donc ni ses volumes ni sa masse.

## D-16 — Lots extraits, provenance et conservation

- Un lot extrait est l'unité de matière industrielle : identifiant stable,
  emplacement, cinq métriques, provenance géologique (`cell`, `stratum` et
  champs disponibles).
- Plusieurs lots de compositions différentes peuvent partager un emplacement
  sans être fusionnés.
- `GameLedger` reste le registre agrégé de conservation ; une entrée contrôlée
  (`creditExtracted`) augmente explicitement le stock courant et la référence
  initiale. Aucun lot n'est créé hors de cette entrée.
- Un transfert complet conserve l'identité du lot. Un transfert partiel exige
  une fraction exacte et proportionnelle au lot ; il crée un nouveau lot avec
  un identifiant distinct et une provenance `parentLotId`, tandis que le lot
  source conserve son identifiant et son reliquat.
- Les résultats publics des opérations de lots n'exposent jamais `goldFine` ni
  `goldCoarse`. Les snapshots de lots restent des données internes de sauvegarde.
- Les lots sont limités aux stocks physiques ; les stocks d'or récupéré/vendu
  conservent leurs exceptions et ne sont pas des lots de gravier.
- **Amendement GRM-GAME-03A (validé le 2026-11-16).**
  - Le lavage traite un lot entier uniquement. Le lot de gravier conserve son
    identifiant et devient un lot de résidus (`tailings`), avec volumes et masse
    inchangés, l'or non récupéré et la provenance `treatment: <recette>`.
  - L'or récupéré forme un lot distinct dans `recoveredGold`, sans volume ni
    masse de matériau, avec la provenance du lot lavé, `parentLotId` et
    `treatment`. Il n'est créé que si l'or récupéré est strictement positif.
  - Ces lots d'or sont la seule exception à la règle « aucun lot n'est créé
    hors de l'entrée contrôlée » : ils ne sont créés que par un lavage, jamais
    par `registerLot`, et ne peuvent pas être transportés.
  - Aucun relavage des résidus en 03A.

## D-17 — Agrégats dérivés des lots

- Les lots individuels sont la source de vérité des métriques extraites.
- Les sommes comptables par emplacement sont calculées en unités binaires
  exactes (`BigInt`) à partir des lots.
- Les stocks de `GameLedger` utilisés par `GameLotLedger` sont des vues Number
  dérivées, reconstruites depuis les lots ; ils ne servent plus de chemin
  d'entrée exact pour les lots.
- `totalsExact()` et `initialTotalsExact()` exposent les références exactes ;
  `totals()` et `initialTotals()` restent des vues d'affichage et de
  compatibilité.
- Les entrées et transferts de lots ne sont plus refusés parce qu'une addition
  Number n'est pas exactement représentable. Une vue Number non finie est
  refusée explicitement (`NON_FINITE_VIEW`) ; une représentation de vue étendue
  reste un travail futur documenté.
- Les snapshots conservent les lots, les totaux exacts d'entrée et la vue
  agrégée Number ; la restauration vérifie les trois avant remplacement.

## D-18 — ExtractionSession et transaction globale

- `ExtractionSession` possède un contexte V2 validé (`afterM3`), un unique
  `GameLotLedger` et un registre de commandes idempotentes.
- Une commande d'extraction valide sa clé et ses paramètres, capture un
  checkpoint V2, exécute `extractMaterial()`, crée un lot avec les cinq
  métriques réellement retournées et vérifie l'ensemble avant de publier.
- Toute erreur restaure le contexte V2, les lots, les agrégats et laisse le
  registre d'idempotence inchangé. Le contexte et le lot ledger appartiennent à
  la session ; leur remplacement après rollback est donc cohérent.
- Le résultat public ne contient ni `goldFine`, ni `goldCoarse`, ni teneur
  exacte. Les snapshots internes conservent les métriques et les résultats
  nécessaires à la simulation, mais ne sont pas une interface joueur.
- L'idempotence est stricte : même clé + mêmes paramètres retourne le résultat
  enregistré ; même clé + paramètres différents est refusée.
- **Amendement GRM-GAME-03A (validé le 2026-11-16).** Seul le total d'or
  effectivement récupéré devient public : par lavage (`recoveredGrams`) et
  cumulé (`getPublicStocks().recoveredGoldGrams`), sans séparation fin/grossier.
  L'or des lots de gravier, l'or résiduel des résidus et la répartition
  fin/grossier restent internes.

## D-19 — Première interface tactile d'extraction

- Le mode jeu V2 est une page séparée (`game.html`) qui ne remplace pas le
  prototype legacy.
- La carte tactile réutilise `MapView`; les informations publiques de cellule
  sont limitées au relief, aux alluvions et à la disponibilité du matériau.
- Chaque extraction appelle réellement `ExtractionSession.extract()` ; les
  stocks et lots affichés proviennent du registre industriel, jamais d'une
  simulation locale de l'interface.
- Les commandes utilisent un identifiant unique et un verrou d'interface pour
  empêcher les doubles extractions.
- La sauvegarde est un export/import explicite du snapshot interne JSON, et non
  une persistance navigateur implicite.
- Aucune quantité d'or ni teneur exacte n'est exposée au joueur.

## D-20 — Ergonomie tactile de la carte d'extraction

- La carte V2 est cadrée sur la largeur disponible (`fitWidth`) avec un zoom
  maximal adapté à l'écran ; le déplacement et le pinch restent assurés par
  `MapView`.
- Le recadrage est réappliqué au changement d'orientation, sans modifier les
  cellules ni la génération.
- Le volume disponible est une information publique calculée depuis l'épaisseur
  alluvionnaire et la surface de cellule. Un bouton « Max » propose exactement
  ce volume ; les quantités internes ne sont pas arrondies.
- Une extraction demandée au-delà du disponible est refusée côté interface avec
  un message clair, avant l'appel au moteur ; le moteur conserve ses propres
  validations.
- Les cellules déjà extraites sont marquées sur la carte à partir des
  provenances publiques des lots. Aucune teneur en or n'est affichée.

## D-21 — APK Android de diagnostic hors ligne

- L'APK est un conteneur WebView local, pas un portage natif du moteur : le
  code V2 et l'interface web restent la source unique de vérité.
- Les assets sont servis depuis `https://appassets.androidplatform.net/` par
  interception, afin de conserver une origine sécurisée compatible avec
  WebCrypto sans serveur Python ni permission réseau.
- La sauvegarde/restauration utilise le Storage Access Framework, ce qui évite
  les permissions de stockage et laisse le joueur choisir explicitement le
  fichier JSON.
- Les diagnostics sont des mesures d'observation : durées de génération,
  d'extraction et de snapshot, taille du JSON, tas JS et mémoire du processus.
  Ils ne modifient ni la simulation ni les registres.
- La construction manuelle avec les outils SDK évite Gradle et les
  dépendances lourdes dans l'environnement Termux/PRoot.

## D-22 — Premier lavage (GRM-GAME-03A)

- Recette versionnée `wash-v1` : 85 % de l'or grossier, 45 % de l'or fin.
  Taux provisoires de gameplay, sans prétention de réalisme. Chaque commande
  et chaque produit enregistrent l'identifiant de recette.
- Les taux sont appliqués par un partage exact en trois soustractions
  (`splitExact`, lemme de Sterbenz) : `récupéré + résidu = entrée` au bit
  près, parts positives, résultat vérifié en unités binaires. Aucun arrondi
  ne perd ni ne crée d'or, même après des lavages répétés.
- `GameLotLedger.washLot()` prépare le résidu et le lot d'or, vérifie
  `Σ sorties = entrée` pour les cinq métriques, puis installe le tout ou rien.
  Les entrées (`initialUnits`) sont inchangées.
- `ExtractionSession.wash()` est une commande idempotente typée, sérialisée
  avec les extractions et les sauvegardes. Elle ne touche pas la géologie :
  pas de checkpoint V2 ; en cas d'échec, seul le registre de lots est
  restauré.
- La session vérifie que chaque lot de résidus provient d'un lavage
  enregistré, et que chaque lot d'or est référencé par exactement une
  commande, avec les mêmes quantités.
- Sauvegardes : écriture en version 2 (commandes typées) ; lecture des
  versions 1 et 2. Une commande v1 sans type est une extraction.
- `GameSession` (01A) n'est pas concernée et continue de refuser `wash`.

## D-23 — Prospection en jeu, trésorerie et calendrier (GRM-GAME-03C)

Décisions validées par l'utilisateur le 2026-11-16 (options A, B2, C2, D).

- **Architecture (A).** La prospection est une commande `prospect` de
  `ExtractionSession`, typée, idempotente, sérialisée avec les extractions,
  lavages et sauvegardes. `ProspectionService` (M8B) n'est pas utilisé en jeu ;
  `src/prospection/` et `src/v2/` ne sont pas modifiés.
- **Méthodes (paramètres de gameplay).**
  - Observation du terrain : 100 $, 1 jour, non destructive ; indices de
    surface uniquement (dépôt affleurant, roche mère affleurante, cours d'eau,
    ruissellement).
  - Échantillonnage : 600 $, 2 jours ; trou de 0,1 m² jusqu'à 1,2 m ; une
    tranche d'analyse.
  - Sondage (C2) : 2 500 $, 5 jours ; trou de 0,01 m² jusqu'à 12 m ou la roche
    mère ; analyse par tranches de 1 m.
- **Prélèvements.** Ils passent par `GeologyState.extractMaterial` (rollback
  par checkpoint V2), sont détruits par l'analyse et ne produisent aucun lot ni
  or commercialisable. Leur matière et leur or exacts sont enregistrés en
  interne ; la session vérifie que le budget géologique `sample` correspond aux
  extractions et prélèvements enregistrés (corrige P2-6 et P2-8).
- **Modèle de mesure (B2, `nugget-poisson-v1`).** Le nombre de paillettes
  observées suit Poisson(or de la tranche / masse d'une paillette × taux de
  récupération), par classe (masses et taux de M8B). Estimation et intervalle
  de confiance (≥ 90 %, bornes de Byar, somme des classes) sont calculés
  uniquement à partir des paillettes comptées. Un résultat négatif donne une
  limite de détection et reste non concluant. Le rapport ne contient ni or
  exact ni séparation fin/grossier.
- **Déterminisme.** Le tirage dépend de la graine du monde, de la cellule, de la
  méthode et du rang de la tentative sur cette cellule, jamais de l'ordre global
  des actions : recharger une sauvegarde et refaire la même action redonne le
  même rapport.
- **Trésorerie et calendrier.** 25 000 $ et jour 1 au départ, entiers ; seule la
  prospection est facturée et avance le temps ; refus sans frais si les fonds
  sont insuffisants. L'extraction et le lavage restent gratuits et
  instantanés. Les sauvegardes v1 et v2 sont relues avec 25 000 $ et le jour 1.
- **Sauvegarde v3** : ajoute `economy` et les commandes `prospect` ; la
  trésorerie et le jour enregistrés doivent égaler ceux dérivés des
  prospections.

## D-24 — Présentation des tranches de prospection (GRM-GAME-03D)

Règles d'affichage uniquement ; le moteur, le modèle de mesure, les rapports
enregistrés et les sauvegardes ne changent pas.

- La précision des profondeurs suit l'épaisseur réelle de la tranche : une
  décimale à partir de 10 cm, deux à partir de 1 cm, trois en dessous, et plus
  si les deux bornes restent identiques. Une tranche de moins de 10 cm indique
  son épaisseur en millimètres ; une tranche d'épaisseur positive n'est jamais
  affichée comme nulle.
- Une tranche dont le volume analysé est inférieur à **10 % du volume nominal
  de la méthode** (tranche complète de sondage : 0,01 m³ ; échantillon
  complet : 0,12 m³) est signalée comme peu informative. Justification : la
  limite de détection est inversement proportionnelle au volume analysé ; sous
  ce seuil, elle est au moins dix fois moins bonne que celle pour laquelle la
  méthode est conçue, et une non-détection ne permet pas une conclusion
  comparable aux autres tranches. Le seuil d'un ordre de grandeur est un choix
  de présentation, pas une norme scientifique.
- Une tranche peu informative non détectée affiche « Échantillon trop faible
  pour conclure », avec sa limite de détection ; une tranche peu informative
  où de l'or est observé garde son estimation et son intervalle, avec la
  mention « volume trop faible : teneur très imprécise ». Aucune valeur n'est
  masquée.

## D-25 — Dépôts lacustres et aggradation bornée (GRM-GEO-02A)

Correction de l'artefact de « piliers » mesuré par l'audit GRM-GEO-01 :
colonnes d'une cellule portant 9 à 29 m de sédiment, dominant leurs voisines
de plusieurs mètres. Deux causes, dans `routeSediment`
(`src/v2/sedimentTransport.js`) :

- **Lacs.** Dans une dépression, le niveau rempli (`hydrology.filled`) n'a
  qu'une pente epsilon (2,5 × 10⁻⁵) : la capacité de transport y était quasi
  nulle et tout paquet se déposait dans la première cellule du lac, sans
  limite de niveau (≈ 1 490 m³ dans des lacs de 311 m³ sur `yukon-1901`).
  Règle : une cellule de dépression reçoit au plus l'espace sous le niveau du
  lac (`filled − surface`) ; le reste suit le lac jusqu'à son seuil sans test
  de capacité (le lac n'est pas un chenal), puis le transport normal reprend.
- **Aggradation sans rétroaction.** L'hydrologie n'est recalculée qu'entre les
  périodes ; une fois la capacité d'une cellule consommée, chaque paquet
  suivant s'y déposait entièrement (jusqu'à 89 dépôts sur une cellule).
  Règle : au plus `maxDepositPerPeriod` = **2 m par cellule et par période**
  (`SEDIMENTATION_DEFAULTS`), symétrique d'`EROSION_DEFAULTS.maxDepthPerPeriod`
  ; l'excédent poursuit vers l'aval. Une règle « pas au-dessus de la cellule
  amont » a été essayée puis écartée : elle aplanissait tout un versant au
  niveau de la tête de bassin.
- Inchangés : un puits fermé sans exutoire (`receiver < 0`) reçoit encore tout
  le paquet, faute d'autre destination (compteur `closedSinkDeposits`) ;
  conservation exacte (oracle C4), déterminisme, provenance des dépôts.
- Conséquence assumée : un monde de 80 m garde moins de sédiment et d'or,
  le surplus sortant par les exutoires au lieu d'être piégé dans des piliers.
  Le transport de l'or (proportionnel au sédiment, sans tri par densité) sera
  traité par GRM-GEO-02C.
- Une même graine produit désormais un monde différent. Les sauvegardes
  existantes ne sont pas touchées : elles contiennent leur monde complet.

### D-25.1 — Orientation à long terme : grande carte à plusieurs exploitations

Objectif retenu : une carte assez grande pour contenir plusieurs
exploitations. Le format actuel (checkpoint complet par sauvegarde et par
extraction, ≈ 8–13 Ko par cellule) ne le permet pas au-delà de quelques
centaines de mètres sur téléphone. Les missions GEO-02 doivent donc :

- exprimer les paramètres du générateur en **mètres**, pas en cellules ;
- calculer bruit et gisements à partir de la **position dans le monde**, pas
  de l'indice de cellule, pour qu'une zone générée plus tard soit identique ;
- définir vallées et bandes riches à l'échelle du paysage.

Pistes à valider le moment venu : carte régionale grossière plus géologie
détaillée générée à la demande sur les claims, sauvegardes limitées aux
changements, correction de la tolérance absolue du registre sédimentaire
(`src/v2/erosionState.js`) avant tout agrandissement.

## D-26 — Générateur initial n° 2 : vallée de placer en mètres (GRM-GEO-02B)

`buildInitialTerrain` accepte `terrain: { generator: 2 }`
(`src/v2/valleyTerrain.js`, paramètres `VALLEY_TERRAIN_DEFAULTS`). Le
générateur 1 reste la valeur par défaut du moteur ; ses tests de calibration
et ses empreintes sont inchangés.

- Toutes les longueurs sont en **mètres** et le bruit est évalué à la position
  réelle (D-25.1). Seule dépendance à la carte : l'axe de la vallée est centré.
- Géométrie : fond plat de ≈ 28 m (± 25 %), pente longitudinale 1,5 %,
  transversale 1 % vers le ruisseau, versants à 35 %, plateau ≈ 14 m plus haut ;
  affluents à raison de 12 par km de vallée (un sur 80 m), fond de 6 m, pente 5 %.
- Colonne de fond de vallée, de bas en haut : roche altérée 0,3–0,6 m
  (`PROCESS.ROCK`, `LITHO.ROCK`), gravier 0,8–2,6 m épaissi le long d'un
  **chenal enfoui** décalé d'au plus 5 m du ruisseau actuel, couverture stérile
  1,0–3,5 m de silt épaissie vers les versants, coiffée de 0,3 m de matière
  organique. Versants et plateau : colluvions 0,3–0,8 m sur roche altérée.
- Ordres de grandeur d'un petit ruisseau du Yukon non glaciaire, non calibrés
  sur un site réel. Aucun or : les gisements relèvent de GRM-GEO-02C.
- Mesures (20×20, 5 graines) : fond de vallée 35–40 % de la carte, roche à
  2,8–4,9 m (p10–p90), pente maximale 35 %, versants ≤ 1,05 m de couverture.
- Constat : une période d'érosion M3 traite tout le fond (cellules de 16 m²)
  comme un chenal et retire ≈ 0,5 m de couverture partout ; l'or primaire,
  sous 2,5–4 m de couverture, n'est pas libéré (0 g). Une période d'érosion
  nulle (`erosion: { baseDepth: 0, lateralFraction: 0 }`) conserve l'état
  initial à l'identique ; le checkpoint pèse alors 0,88 Mio au lieu de
  3,04 Mio (générateur 1, 1 période). Le choix pour le jeu est reporté à
  GRM-GEO-02C, avec les gisements.

## D-27 — Gisements placés à la génération et monde de jeu (GRM-GEO-02C)

- L'or des placers résulte d'une concentration bien plus longue que la période
  simulée : le générateur 2 le place directement (`src/v2/valleyTerrain.js`).
  Il est comptabilisé comme or alluvial initial (`GoldCycleState.initialAlluvial`),
  sans changement du moteur de conservation.
- **Bande riche** le long du chenal enfoui (D-26), demi-largeur ≈ 4 m :
  le gravier est divisé en gravier de base (≤ 0,6 m, ≤ 60 % du gravier) et
  gravier supérieur. Teneur en place du gravier de base : cœur 5 g/m³ × facteur
  de tronçon log-normal (bruit en mètres, `payVariation` 1 : × 0,37 à × 2,7),
  décroissance gaussienne latérale, fond diffus 0,05 g/m³. Gravier supérieur :
  12 % ; roche altérée : 40 % (l'or migre dans le haut de la roche). Affluent :
  1,5 g/m³ au plus. Couverture stérile, matière organique et versants : 0.
  Fraction grossière : 60 % (base), 30 % (supérieur), 70 % (roche altérée).
- Ordres de grandeur de placers payants du Yukon, non calibrés sur un site
  réel ; le cœur est choisi au-dessus de la limite de détection d'une tranche
  de sondage (≈ 1,7 g/m³, D-24) pour que la bande se trace au sondage.
- Mesures (20×20, 8 graines) : 2,6–4,2 kg d'or ; 37–47 cellules payantes
  (> 1,7 g/m³ dans le gravier de base), en un seul amas traversant la carte ;
  teneur maximale 5,7–7,8 g/m³.
- **Monde de jeu** : `generateGameWorld` (`src/game/world.js`), partagé par
  l'interface et les tests. Générateur 2, 20×20 cellules de 4 m, une période
  M3 sans érosion (`baseDepth` 0) pour satisfaire le checkpoint sans altérer
  l'état généré ; checkpoint à la période de l'érosion. Les sources primaires
  restent dans la roche saine, inaccessibles au jeu.
- Sauvegardes : format inchangé ; une ancienne partie garde son monde. Une
  même graine donne un nouveau monde dans une nouvelle partie.
- **Nature du monde de jeu** : il est généré de façon descriptive (règles
  géologiques et bruit déterministe), sans érosion, transport ni dépôt simulés.
  Le moteur V2 sert à stocker les couches, conserver l'or et calculer
  l'hydrologie. Validé par l'utilisateur : priorité à une carte aléatoire,
  cohérente, réaliste et jouable, que l'exploitation doit transformer (voir
  GRM-GEO-03 à 05).

## D-28 — Sauvegarde « monde d'origine + journal » (GRM-GEO-04A)

Principe validé (GRM-GEO-03) : une partie se décrit par la carte générée et
les modifications du joueur, pas par une copie du monde.

- **Descripteur du monde** (`src/game/world.js`) : format `grm-world`,
  générateur, graine, dimensions et empreinte de génération
  (`summary.fingerprint`). Chaque version du générateur est **figée** une fois
  publiée ; une évolution devient une nouvelle version. Au chargement, le monde
  régénéré doit reproduire l'empreinte, sinon la sauvegarde est refusée.
- **Modifications** : la géologie n'est modifiée que par
  `GeologyState.extractMaterial` (extractions et prospections destructives),
  dont la session tient déjà le journal ordonné. Le monde est reconstruit en
  rejouant ces prélèvements ; les quantités retirées doivent être identiques
  au bit près à celles enregistrées, sinon refus. Choix préféré à la copie de
  colonnes : il ne duplique pas les invariants du moteur (événements, budgets,
  période) et détecte toute dérive. Les futures modifications (dépôts de
  stérile et de résidus, GEO-05) seront des opérations rejouées de la même façon.
- **Annulation d'une commande** : plus de checkpoint complet avant chaque
  commande ; en cas d'échec, le monde est reconstruit depuis le journal
  validé (coût seulement en cas d'échec).
- **Format** : snapshot version 4 (`world` à la place de `checkpoint`).
  Versions 1 à 3 toujours lues ; une session sans descripteur (contextes
  synthétiques des tests) garde le mode checkpoint et écrit la version 3.
- Mesures (`yukon-1901`, 20 extractions et 10 sondages) : 51 → 15 ms par
  commande ; sauvegarde 1 530 → 34 Kio ; chargement 106 → 69 ms.
- Limite pour la grande carte : la validation globale après chaque commande
  (`validateCheckpoint`) coûte 13 ms à 80 m, 237 ms à 400 m et 1,5 s à 1 km
  (PC). Elle devra devenir locale en GEO-04B, la validation complète restant
  faite au chargement et dans les tests.

## D-29 — Contrôle local après chaque commande (GRM-GEO-04B1)

- En mode « monde » (D-28), une commande ne revalide plus toute la structure
  (`validateCheckpoint`, 1,5 s à 1 km sur PC) mais seulement les colonnes
  qu'elle a modifiées (`columnIssues`, `src/game/extractionSession.js`) :
  mêmes règles que le contrôle complet pour une colonne (stocks finis et
  positifs ou nuls, porosité au plus 1, chronologie croissante vers le haut,
  événement présent pour toute strate non vide) et surface égale à la roche
  plus les épaisseurs.
- Inchangés et toujours exécutés à chaque commande : budgets de prélèvement
  contre journal, registre des lots exact, économie, complétude des lavages
  (coût proportionnel au journal, pas à la carte).
- Contrôle complet conservé : création de la session, chargement (après
  régénération et rejeu), `validate()` explicite, et toujours en mode
  checkpoint (contextes synthétiques).
- Mesure (`yukon-1901`, 80 m) : 15 → 2 ms par commande.

## D-30 — Générateur initial n° 3 : district de 1 km (GRM-GEO-04B2)

`terrain: { generator: 3 }` (`src/v2/regionTerrain.js`, paramètres
`REGION_TERRAIN_DEFAULTS`), conçu pour la carte retenue de 1 km × 1 km
(250 × 250 cellules de 4 m). Générateurs 1 et 2 inchangés. Toutes les
longueurs en mètres, bruit à la position réelle (D-25.1).

- **Vallée principale** en biais (10–35°), décalée d'au plus 120 m du centre :
  fond de ≈ 110 m (± 30 %), pente 0,8 %, ruisseau actuel sinueux (± 25 m,
  longueur d'onde 420 m), versants à 32 %, plateaux ondulés ≈ 60 m plus haut.
- **Chenal enfoui** au tracé propre (± 30 m) portant la bande riche
  principale ; colonne de fond : roche altérée, gravier de base aurifère,
  gravier (1,5–4 m), couverture stérile (2–6 m, épaissie vers les versants),
  matière organique. Roche à 4,3–7,9 m (p10–p90), sous la portée du sondage.
- **Terrasses** par tronçons sur chaque rive, ≈ 18 m au-dessus du fond,
  ≈ 45 m de large : vieux graviers de chenal (3–5 m) sous colluvions, or diffus
  plus riche vers l'ancien axe. Leur largeur naît progressivement le long de
  la vallée (pas de falaise là où elles apparaissent).
- **Affluents** : 4 par km, rives alternées, profil en long concave (presque
  plat à la confluence, s'efface au niveau du plateau à 390–650 m), fond de
  16 m et bande riche modeste ; limités à leur rive.
- **Bruit propre** à double permutation : celui de `src/core/noise.js`
  (`perm[ix] + iy`) répète des valeurs le long de diagonales et dessinait des
  crêtes rectilignes ; il reste inchangé pour les générateurs 1 et 2.
- Le terrain fournit aussi les tracés des ruisseaux en mètres
  (`terrain.channels`) pour l'affichage.
- Mesures (5 graines) : fond 11–13 % de la carte, affluents 2–3 %, terrasses
  3–4 %, plateaux 81–83 % ; relief 76–81 m ; pente maximale 37–49 % ;
  160–230 kg d'or, 1 800–2 700 cellules payantes ; 3,5–3,8 s de génération et
  ≈ 155 000 strates sur PC.

## D-31 — Le jeu sur le district de 1 km (GRM-GEO-04B3)

- Nouvelles parties : générateur 3, 250 × 250 cellules de 4 m
  (`GAME_WORLD = GAME_WORLD_VERSIONS[3]`, `src/game/world.js`). Le générateur 2
  (80 m) reste régénérable : les sauvegardes v4 qui le désignent se relisent.
- Génération : les mêmes vérifications, moins souvent répétées.
  - `src/v2/events.js` : classement des noms de champs mémorisé et parcours
    sans allocation (règles et ordre de parcours inchangés) ;
  - `ExtractionSession` : le constructeur ne refait plus le contrôle complet
    juste fait par `_validateContext` sur le même contexte inchangé.
  Génération + création de session sur PC : 7,3 → 4,1 s. Le contrôle complet
  reste fait à la fin de la simulation, à la création du contexte et au
  démarrage de la session.
- Mesures sur PC (`yukon-1901`) : mémoire ≈ 46 Mio ; 2,3 ms par commande ;
  sauvegarde 29 Kio en 1 ms ; chargement 3,9 s (régénération et rejeu).
- Interface : carte de 250 × 250, zoom jusqu'à 256 pixels physiques par
  cellule (inchangé), message de génération adapté. Rendu toujours en dégradé
  d'altitude : le rendu réaliste relève de GRM-UI-04.

## D-32 — Générateur n° 4 : histoire géologique et gisements déductibles (GRM-GEO-04C)

Constat de l'utilisateur sur l'APK du générateur 3 : les cartes se ressemblent
et rien ne permet de deviner où est l'or ; la prospection revient à sonder au
hasard. Cause : l'or y suivait une sinusoïde et un bruit indépendants du
relief visible. L'ambition d'origine (une histoire géologique dont les
gisements émergent) est reprise par étapes, sans simulation cellulaire :

0. **Socle et filons** : 0 à 3 ceintures de quartz aurifère (10 % de districts
   stériles), sur un affluent ou l'amont de la vallée, avec affleurements
   visibles sur les versants (`features.quartz`).
1. **Ancienne vallée** : cours sinueux (marche à courbure lissée), large et
   plus haut ; elle drainait les filons (ceux de la vallée et, par les anciens
   affluents, ceux des affluents).
2. **Creusement** : la vallée s'enfonce (12–30 m) en migrant latéralement
   (30–100 m) ; les restes de l'ancien fond deviennent des **terrasses**.
   L'or ancien, réparti sur toute la largeur de l'ancien fond, reste sur les
   terrasses ou est repris et reconcentré dans la nouvelle vallée. **Gorges**
   (fond de 18 m, pente 3 %) et plaines (60–150 m, pente 0,7 %) alternent.
3. **Vallée actuelle** : affluents (2–6, rives alternées, ne se croisent pas),
   apports d'or aux confluences, ruisseau actuel sinueux dans le fond,
   couverture stérile (épaisse en plaine, mince en gorge).
4. **Pionniers** : jusqu'à 6 anciens puits ou galeries sur des points riches et
   peu profonds, vidés à 80 % (`features.workings`).

- **Transport de l'or simulé** le long des cours d'eau, de l'amont vers
  l'aval : à chaque nœud, une fraction du flux se dépose, plus forte où la
  pente est faible, dans les courbes, à l'aval des confluences et selon la
  rugosité du lit. Bilan exact : apports des filons = or sur la carte + or
  des pionniers + sorties de carte (écart < 10⁻⁹ g). La bande riche est
  décalée vers l'intérieur des courbes.
- **Règles déductibles par le joueur** : pas d'or en amont du premier apport
  (filon ou confluence d'un affluent aurifère) ; plus riche sous une gorge
  et dans les courbes ; terrasses plus pauvres mais étendues ; affleurements
  de quartz près des sources ; anciens travaux sur des points riches.
- Relief continu par construction : chaque profil de vallée est le minimum
  sur tous les nœuds du tracé (pente maximale = versants, 32 %), avec un
  élagage exact. L'or et les distances se rattachent au nœud le plus proche.
- Couches : étape dans `eventData.stage` (période 0, voir en-tête du fichier).
- Variété mesurée (8 graines) : 0–2 gorges, 2–6 affluents, 1–3 filons,
  27–241 kg d'or ; teneur du gravier de base médiane 0,2–1,2 g/m³, poches de
  4–31 g/m³.
- Jeu : nouvelles parties sur le générateur 4 (`GAME_WORLD_VERSIONS[4]`) ;
  2 et 3 restent régénérables pour les sauvegardes. Génération en jeu ≈ 6 s
  sur PC.
- Le rendu de ces indices dans le jeu relève de GRM-UI-04.

## D-33 — Rendu vue aérienne et indices d'observation (GRM-UI-04)

- **Rendu** (`src/ui/terrainRender.js`) pour les districts du générateur 4 :
  relief ombré, courbes de niveau tous les 5 m, forêt boréale arbre par arbre,
  fonds de vallée (mousse, saules), terrasses (trembles), blocs de quartz,
  ruisseaux (principal et affluents) et anciens travaux en vectoriel ; 4 pixels
  par cellule (1 m par pixel). Le fond est calculé une fois par terrain (≈ 0,3 s
  sur PC) ; les cellules creusées sont repeintes selon le matériau mis à nu,
  plus sombres en profondeur. Aucune teneur affichée. Mondes des générateurs
  2 et 3 : dégradé d'altitude inchangé.
- **Terrain dans la session** : `ExtractionSession` reçoit le terrain généré
  (option `terrain`), non sauvegardé ; il est régénéré au chargement d'une
  sauvegarde v4 (`regenerateGameWorldWithTerrain`) et conservé lors d'une
  reconstruction après échec.
- **Observation (100 $)** : nouvelle liste `clues` (`src/game/landscape.js`),
  qualitative et sans teneur : fond de vallée, gorge ou sortie de gorge,
  intérieur ou extérieur de courbe, confluence proche, terrasse, vallon,
  versant ; quartz sur la parcelle ou à proximité (≤ 160 m) ; ancien puits sur
  la parcelle ou déblais à proximité (≤ 40 m). Enregistrée avec la commande
  (sauvegardes inchangées dans leur format).
- Générateur 4 : exporte en plus la courbure et le facteur de gorge des nœuds,
  les confluences et le côté de chaque cellule (`valleySigned`), sans effet sur
  la géologie ni l'empreinte.

## D-34 — Exploitation visible sur la carte : déversement et eau (GRM-GEO-05)

- **Remblai** : nouveau processus `PROCESS.FILL` (8, « remblai »). Les
  matériaux extraits (lots `gravel`) et les résidus de lavage (`tailings`)
  peuvent être déversés sur une parcelle (commande `dump`, mondes décrits
  uniquement). Le volume posé est le volume foisonné × 1,25, au plus 3 m par
  cellule ; au-delà, le tas s'étale en anneaux (rayon ≤ 10 cellules). L'or
  résiduel du lot est réparti proportionnellement, la dernière part recevant
  le reste (bilan exact).
- **Conservation** : `GeologyState.returnMaterial` ajoute la couche et tient
  `budgets.returned` ; le bilan du cycle de l'or du checkpoint compte
  l'échantillonné net (`removed − returned`). Le lot passe à l'état
  `placed` et garde son origine (`placedFrom`, `placedCells`).
- **Sauvegarde** : version 5 ; le déversement est une commande du journal,
  rejouée et vérifiée cellule par cellule (D-28/D-29) ; un déversement dans une
  sauvegarde < 5 ou en mode checkpoint est refusé.
- **Eau** : rendu seulement. La profondeur d'eau vient de `computeHydrology`
  (remplissage des cuvettes jusqu'au seuil) ; une fosse creusée sous le niveau
  de débordement apparaît en eau. Pour ne pas peindre les cuvettes fermées
  naturelles du plateau du générateur 4 (3 à 9 % des cellules, jusqu'à 7 m),
  seules sont affichées les eaux de fond de vallée et celles qui touchent une
  cellule modifiée. Limite connue : ces cuvettes du générateur 4 (figé, D-28)
  ne sont pas corrigées ; l'eau n'a aucun effet de jeu (pompage, inondation
  du travail) pour l'instant.
- **Observation** : nouveaux indices « Remblai : déblais d'exploitation
  déversés ici. » et « Fosse d'exploitation : X m sous le terrain naturel. »
  (sur tout monde décrit, même sans paysage).
