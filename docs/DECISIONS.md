# Décisions de conception — Gold Rush Manager

Journal vivant des principes qui guident les missions. Chaque décision a un
identifiant stable ; toute mission doit rester compatible avec elles, ou
proposer explicitement une révision.

| ID | Décision | Statut |
|---|---|---|
| D-01 | Simulation géologique crédible, pas scientifiquement validée | Acquis (prototype) |
| D-02 | Or et sous-sol persistants | Acquis (prototype) |
| D-03 | Prospection incertaine | À venir |
| D-04 | Le terrain influence l'exploitation | Partiel |
| D-05 | Saisons | À venir |
| D-06 | Machines autonomes | À venir |
| D-07 | Eau et économie | À venir |
| D-08 | Déterminisme et auditabilité | Acquis |
| D-09 | Séparation génération / simulation / stockage / visualisation / connaissance | Acquis |
| D-10 | Prototype d'abord : pas d'économie, machines, extraction, sondages, saisons, eau industrielle dans le périmètre actuel | Acquis |
| D-11 | Crédibilité géologique prioritaire ; performance et nombre de périodes non figés | Acquis pour la V2 |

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
(indices de surface, futurs sondages). L'interface diagnostic actuelle est un
outil de **développement**, pas une vue de jeu : le futur système de connaissance
du joueur se branchera au-dessus de `pipeline.js` via `getColumn()`.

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
extraction, sondages, saisons, gestion de l'eau industrielle. Toute mission qui
les introduit doit d'abord mettre à jour ce journal et `docs/MISSIONS.md`.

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
