# Historique des missions

Statuts possibles : **terminé**, **en cours**, **à faire**, **diagnostic livré**
(corrections en attente). Une mission terminée indique les tests exécutés et les
limites connues.

## Vue d'ensemble

| Mission | Objet | Statut |
|---|---|---|
| GÉO-01 | Générateur géologique de placers + interface diagnostic | Terminé |
| GÉO-01A | Audit des masses, volumes et teneurs aurifères | Terminé (diagnostic complet) |
| GÉO-01B | Corrections d'affichage, sécurisation et tests ciblés | Terminé |
| GÉO-02A | Audit de réalisme géologique | Terminé (diagnostic, lecture seule) |
| GÉO-02B | Conception d'un générateur géologique chronologique | Terminé (conception validée par M0) |
| GÉO-02C / M0 | Référence legacy, sélection legacy/v2 et outils de comparaison | Terminé |
| GÉO-02D / M1 | Fondations du sous-sol chronologique V2 (strates, état, érosion datée) | Terminé |
| GÉO-02E / M2 | Hydrologie évolutive V2 (MFD, dépressions, bassins, réseau, historique) | Terminé (32/32) |
| GÉO-02F / M3 | Érosion géologique et production de sédiments V2 | Terminé (implémentation testée, validation à faire) |
| GÉO-02G / M4 | Transport, tri et dépôt chronologique des sédiments V2 | Terminé (validé) |
| GÉO-02H / M5 | Paléochenaux et terrasses alluviales V2 | Terminé (validé) |
| GÉO-02I / M6 | Cycle de l'or couplé V2 | Terminé (validé) |
| GÉO-02J / M7 | Orchestrateur V2, diagnostic, calibration et performances | Terminé (implémentation testée, validation à faire) |
| GÉO-02J / M7B | Consolidation des diagnostics, stratigraphie et conservation globale | Terminé (implémentation testée, validation à faire) |
| GÉO-02K / M8B | Prospection physique, battée statistique et connaissance joueur V2 | Terminé (implémentation testée, validation à faire) |
| GÉO-02L / M9 | Harnais de développement léger, registre d'audit et validation | Terminé |
| GÉO-02M / M10A | Reproduction des anomalies P1-01 à P1-03 | Terminé (reproductions livrées) |
| GÉO-02N / M10B-1 | Correction P1-01 (petits dépôts) | Corrigé — validation humaine en attente |
| GÉO-02O / M10B-2 | Correction P1-02 (petites quantités d'or) | Corrigé — validation humaine en attente |
| GÉO-02P / M10B-3B | Correction P1-03 (précision Float64 des altitudes) | Terminé (validé) |
| H-01 | Harnais de développement (règles, décisions, historique, commandes) | Terminé |

## GÉO-01 — Générateur géologique de placers

**Statut** : terminé, testé sur Android.

- Concession 1 024 × 1 024 m, cellules de 4 m (256 × 256), graine texte.
- Relief (vallée principale + 4 affluents), réseau hydrographique D8, érosion
  stream-power + diffusion, 3 phases de chenaux (terrasses et chenaux
  abandonnés conservés), 5 sources aurifères, transport/dépôt avec bilan de
  matière, colonnes géologiques compactes à 5 couches.
- Interface tactile : pan/zoom, 7 couches diagnostiques, inspecteur de colonne.
- Audit : graine, paramètres, règles, empreintes et bilan d'or exportables.
- Tests : 13/13 à la clôture de GÉO-01 (18/18 depuis GÉO-01B). Couverture : reproductibilité, continuité du
  drainage, cohérence des couches, bilan aurifère, valeurs valides, hotspots.
- Limites : modèle simplifié non validé scientifiquement (`docs/RAPPORT.md`).

## GÉO-01A — Audit masses, volumes et teneurs

**Statut** : terminé (diagnostic complet, lecture seule), corrections non
appliquées.

- Vérification exhaustive des formules masse / volume / teneur sur toutes les
  cellules et couches, des conversions mg/g/kg, du bilan incluant l'or recyclé
  entre phases, et de la cohérence inspecteur / carte.
- Résultat : **aucune erreur de calcul**. L'écart signalé (20,132 g/m³ ;
  0,15 m ; « 483,17 g ») est une confusion d'unité : la cellule (175 ; 112)
  affiche `0.15 m · 20.132 g/m³ · 48317 mg`, soit 48,317 g (et non 483,17 g).
  Aucune cellule n'affiche 483,17 g ; le facteur est exactement 10.
- Défauts d'affichage confirmés : masses en mg sans séparateur de milliers,
  deux sémantiques de teneur non distinguées (couche seule vs paquet L2+L3,
  jusqu'à 26,5× d'écart), normalisation hors vallée sur 1,0 m (+348,7 % max).
- Notes techniques : stockage Float32 (précision < 1 mg), `goldMass[0]`
  contient une teneur (halo) et non une masse, dépôt latéral de `walkPath`
  non conservé si les bornes de chenal changeaient (couvert indirectement par
  le test de bilan).
- Recommandations en attente : formateur d'unités unique, étiquetage explicite
  des teneurs, volume de couche affiché, tests d'identité d'affichage.
- Aucun fichier source, paramètre ni interface modifié pendant l'audit.

## GÉO-01B — Corrections d'affichage et tests ciblés

**Statut** : terminé. 18/18 tests ; empreintes et bilan de `yukon-1901`
strictement identiques à l'état d'avant mission.

- `src/ui/format.js` : formateur pur (masse, teneur, volume, épaisseur), virgule
  décimale, espace fine insécable, unités mg/g/kg/t, précision de teneur
  adaptative (3 à 6 décimales).
- Inspecteur : volume par couche, distinction explicite « teneur couche » /
  « teneur paquet L2+L3 », mention « normalisée sur 1,0 m » hors vallée, teneur
  du halo de roche mère signalée comme informationnelle.
- Barre d'état et statistiques d'audit alignées sur les nouveaux libellés ;
  légende de la couche « Or réel » précisée.
- `walkPath` : la masse latérale n'est soustraite que si elle est réellement
  déposée ; arithmétique inchangée quand les deux voisins existent.
- 5 tests ajoutés : formatage FR et cas limites, cohérence masse/volume/teneur
  affichée sur toutes les cellules, somme des couches = or déposé, recyclage
  sans création d'or, empreintes codées en dur.
- Limites : la précision d'affichage masque l'incertitude Float32 (< 1 mg) ;
  l'interface n'a pas été revalidée sur un appareil Android pendant cette
  mission.

## GÉO-02A — Audit de réalisme géologique

**Statut** : terminé (diagnostic complet, lecture seule). Rapport :
`docs/AUDIT-GEO-02A.md`.

- Méthode : lecture des modules `src/gen`, `src/sim`, `src/gold`, `src/geo` et
  campagne de mesures sur 12 graines. Aucun fichier de code, test ou interface
  modifié ; `audit/audit-report.json` non régénéré.
- Constats majeurs : ~30 % du domaine en cuvettes comblées par priorité-flood ;
  tronc D8 à 12–39 cellules de l'axe de la vallée ; chenaux bridés (P1 aux
  bornes pour 78–94 % des x) ; terrasses sur 64–81 % de la « vallée » dont
  50–61 % de versants rocheux, marches jusqu'à ~39 m par cellule ; or confiné à
  un ruban de 1–3 cellules (zéro au-delà de 8 m hors colluvion) ; 9–13 % de
  cellules de vallée aurifères ; aucun bilan sédimentaire (remplissage local
  12–34× l'érosion) ; `basement` inutilisé ; archétype structurel figé.
- Points solides : déterminisme, bilan d'or exact, profil longitudinal,
  ordres de grandeur des teneurs, performances (~0,27–0,49 s/monde).
- Cinq améliorations classées : (1) pay streak + halo, (2) terrasses/risers,
  (3) chenaux libres et migration, (4) hydrologie conditionnée, (5) contrôle
  géologique et pièges.
- Limites : proxys géomorphologiques, 12 graines, pas de validation de terrain ;
  temps mesurés localement (Node.js), à revérifier sur Android.

## GÉO-02B — Conception d'un générateur géologique chronologique

**Statut** : terminé (conception validée par le lancement de M0). Document :
`docs/CONCEPTION-GEO-02B.md`.

- Diagnostic : l'existant est un assemblage en une passe ; seuls les flux d'or
  sont partiellement chronologiques ; le terrain, les sédiments et les chenaux
  n'héritent pas des périodes précédentes.
- Options comparées : legacy cosmétique (A), 2,5D + strates par cellule (B),
  voxels 3D (C), objets vectoriels (D), hybride B + D (E). Recommandation :
  **hybride 2,5D événementiel** (B + E).
- Architecture : grille de surface 256 × 256, `StrataStore` en tableaux de
  structures (~26–30 octets/strate, 6–12 strates/cellule), discordances,
  chenaux événementiels, terrasses et paléochenaux, 6–12 périodes
  représentatives (8 par défaut), bilans de matière par période, séparation
  réalité géologique / surface observable / exploration future.
- Coûts estimés : 30–60 Mo de pic mémoire (cible < 100 Mo) ; 4–12 s typiques,
  20–30 s au pire pour 8–12 périodes ; à valider sur Android.
- Migration proposée en 7 étapes M0–M7, avec générateur legacy figé et
  comparaison A/B ; aucune implémentation ne doit commencer avant validation de
  la conception.
- Aucun fichier du générateur, des tests, des paramètres ou de l'interface n'a
  été modifié ; `audit/audit-report.json` non régénéré.

## GÉO-02C / M0 — Référence legacy et sélection de moteur

**Statut** : terminé. 22/22 tests ; empreintes legacy strictement identiques
au baseline sur 5 graines. Aucun moteur V2 implémenté.

- Générateur actuel figé dans `src/legacy/generator.js` (`generateWorldLegacy`),
  avec le même algorithme, les mêmes paramètres et la même distribution d'or.
- Sélecteur dans `src/pipeline.js` et `src/engines.js` : `legacy` par défaut,
  `v2` sélectionnable mais volontairement indisponible, moteur inconnu rejeté.
  L'option `engine` n'est pas transmise aux paramètres géologiques.
- Stub explicite `src/v2/generator.js` ; aucun algorithme V2, aucune étape M1–M7.
- Référence multi-graines `audit/legacy-reference.json` (5 graines) avec
  empreintes, étapes d'audit et bilans aurifères.
- Outils `tools/generate-reference.js` et `tools/compare-engines.js`
  (options `--seeds`, `--engines`, `--json`, `--strict`).
- Contrat V2 documenté dans `docs/INTERFACE-V2.md` : entrées, sortie attendue,
  invariants de matière et de déterminisme, compatibilité legacy.
- Décision D-11 ajoutée : crédibilité géologique prioritaire, performance et
  nombre de périodes non figés, critères de forme traités comme hypothèses de
  calibration.
- 4 tests ajoutés : sélection/erreurs de moteur, V2 non implémenté, référence
  legacy sur 5 graines, comparateur d'empreintes.
- Limites : V2 absent par conception ; `audit/legacy-reference.json` ne doit
  être régénéré qu'après décision explicite de changement de référence ;
  `--strict` échoue tant que V2 n'existe pas ; interface tactile non modifiée
  et non revalidée sur Android (aucun changement visuel).

## GÉO-02D / M1 — Fondations du sous-sol chronologique V2

**Statut** : terminé. 28/28 tests ; empreintes legacy strictement identiques
sur les 5 graines ; générateur V2 toujours indisponible.

- `src/v2/strataStore.js` : stockage SoA compact et dynamique
  (`eventId`, `period`, `process`, `litho`, `thickness`, `porosity`,
  `goldFine`, `goldCoarse`, `next`, `top`), pool extensible et liste libre,
  sans limite arbitraire de strates par cellule. Périodes et événements en
  uint32.
- `src/v2/geologyState.js` : roche mère, surface, strates, événements,
  période courante, budgets sédiments/or ; `advanceTo`, `addDeposit`, `erode`,
  `recordUnconformity`, `getColumn`, `computeSurface`,
  `recomputeAllSurfaces`, `totals`, `validate`.
- `src/v2/events.js` : `EventLog` déterministe (`deposit`, `erosion`,
  `unconformity`), identifiants séquentiels et enregistrement des identifiants
  explicites pour éviter les collisions.
- `src/v2/constants.js` : `PROCESS`, `LITHO`, `EVENT_TYPE`, `TOLERANCE`.
- Érosion partielle : épaisseur et or réduits proportionnellement, sans
  discordance. Érosion complète : suppression des strates, marqueur de
  discordance d'épaisseur nulle, reliquat non satisfait retourné dans
  `unmetThickness`. La roche mère n'est pas érodée.
- 6 tests V2 ajoutés : croissance jusqu'à 4 096 strates avec périodes
  > 65 535 ; colonne et surface ; érosion partielle ; érosion complète
  multiple + discordance + reliquat ; chronologie et entrées invalides ;
  conservation des budgets et déterminisme.
- Documentation : `docs/V2-STRATES-M1.md` ; contrat `docs/INTERFACE-V2.md`
  actualisé.
- Limites : pas de générateur V2, pas d'hydrologie/sédimentation/transport
  d'or V2, pas d'adaptateur legacy → strates pour l'interface, pas de mesure
  Android. Les marqueurs de discordance à épaisseur nulle rencontrés par une
  érosion sont retirés. `audit/legacy-reference.json` n'a pas été régénéré
  (SHA-256 inchangé).

## GÉO-02E / M2 — Hydrologie évolutive V2

**Statut** : terminé. 32/32 tests ; empreintes legacy strictement identiques
sur les 5 graines ; générateur V2 toujours indisponible.

- `src/v2/hydrology.js` : `computeHydrology` et `validateHydrology` ;
  priorité-flood, MFD avec récepteur D8 dominant, accumulation, bassins,
  dépressions, réseau de Strahler, bilan d'eau, métriques et empreintes.
- `src/v2/hydrologyState.js` : `HydrologyState` et `diffHydrology` ; recalcul
  par période, événements `HYDROLOGY`, historique des champs hydrologiques et
  différences de réseau (chenaux abandonnés, nouveaux, captures).
- `src/v2/constants.js` : `EVENT_TYPE.HYDROLOGY` et `TOLERANCE.water`.
- `src/v2/index.js` : exports publics de l'hydrologie M2.
- Modes de bord : `open` par défaut (toutes les cellules de bord sont des
  exutoires) ou `closed` avec exutoires explicites ; les puits de bord du mode
  fermé sont du stockage de bord, pas des dépressions.
- Dépressions classées `overflow`, `closed` ou `artifact` ; volume calculé
  pour les dépressions ouvertes, inconnu pour les fermées sans exutoire.
- Réseau : seuil par défaut `max(4, floor(cellCount / 1024))`, ordre de
  Strahler, classes tronc/secondaire/mineur.
- 4 tests V2 ajoutés : déterminisme et directions ; cycles, bassins et
  conservation sur plusieurs topographies ; dépressions ouvertes/fermées/
  artefacts ; capture et historique après dépôt puis érosion.
- Documentation : `docs/V2-HYDRO-M2.md` ; contrat `docs/INTERFACE-V2.md`
  actualisé.
- Limites : pas de transport sédimentaire, pas de dépôt automatique, pas d'or,
  pas de terrasses/prospection, pas de boucle complète ni de branchement V2.
  Performances mesurées localement sur 256 × 256 (~195 ms de calcul), à
  revérifier sur Android. `audit/legacy-reference.json` non régénéré.

## GÉO-02F / M3 — Érosion géologique et production de sédiments V2

**Statut** : implémentation terminée et testée localement, en attente de
validation utilisateur. 41/41 tests ; empreintes legacy strictement identiques
sur les 5 graines ; générateur V2 toujours indisponible.

- `src/v2/erosion.js` : `computeErosionPlan`, `applyErosionPlan` et
  `erodeTerrain` ; stream power à partir du débit et de la pente M2, incision
  verticale, érosion latérale conditionnelle, résistance des lithologies,
  retrait du haut vers le bas et érosion de roche mère.
- `src/v2/erosionState.js` : `ErosionState` ; séquence hydrologie → plan →
  application → surface → recalcul hydrologie, historique par période,
  validation des budgets et conservation.
- `src/v2/sedimentLedger.js` : `SedimentLedger` ; registre SoA des sédiments
  produits avec volume en place, volume solide, masse, or fin/grossier,
  origine, lithologie, classe, mécanisme, événement et période.
- `src/v2/constants.js` : `MATERIAL`, `GRAIN_CLASS`, `EROSION_MECHANISM`,
  `MATERIAL_PROPERTIES`, `EROSION_DEFAULTS`, `EVENT_TYPE.BEDROCK_EROSION`,
  `TOLERANCE.mass`.
- `src/v2/geologyState.js` : `erodeBedrock`, budget de roche mère et
  validation associée.
- `src/v2/index.js` : exports publics M3.
- Modèle : `P = (Q/Qref)^a × (S/Sref)^b`, profondeur potentielle
  `D = baseDepth × P`, capacité par couche `D × érodabilité`, plafonds
  sédimentaires et roche mère. L'érosion latérale reste limitée aux berges
  hors réseau et ne transporte rien.
- 9 tests V2 ajoutés : plan d'érosion, meubles/roche mère, partiel/complet/
  multi-strates, relief et réseau, conservation volumes/masses/or, déterminisme
  multi-événements, érosion latérale, plusieurs topographies et cas limites,
  registre sédimentaire M4.
- Documentation : `docs/V2-EROSION-M3.md` ; contrat `docs/INTERFACE-V2.md`
  actualisé.
- Limites : pas de transport, dépôt, export, tri granulométrique, concentration
  aurifère, déplétion de sources, terrasses ou paléochenaux ; roche mère
  stérile ; masse sédimentaire portée par le registre, pas par un budget de
  masse M1 ; performances Android non mesurées. `audit/legacy-reference.json`
  non régénéré.

## GÉO-02G / M4 — Transport, tri et dépôt chronologique des sédiments V2

**Statut** : implémentation terminée, validée. 49/49 tests à la clôture ;
empreintes legacy strictement identiques sur les 5 graines ; générateur V2
toujours indisponible.

- `src/v2/sedimentTransport.js` : `computeTransportCapacity` et
  `routeSediment` ; capacité dépendante du débit, de la pente et de la classe
  granulométrique, routage D8, tri suspension/charriage, dépôt chenal/barre/
  plaine/lac/bassin fermé, export aux exutoires et stocks en transit.
- `src/v2/transportLedger.js` : `SedimentTransportLedger` ; paquets de sédiment
  avec quantités initiales, restantes, déposées et exportées, événements de
  dépôt/export, cellule courante et mode de transport.
- `src/v2/sedimentationState.js` : `SedimentationState` ; ingestion du registre
  M3, transport, dépôt, strates, surface, recalcul hydrologique, historique et
  validation des bilans.
- `src/v2/geologyState.js` : `addDeposit` accepte des métadonnées
  d'événement (`eventData`) pour conserver la source, la classe, le mode de
  transport et l'environnement de dépôt.
- `src/v2/constants.js` : `TRANSPORT_MODE`, `TRANSPORT_STATUS`,
  `TRANSPORT_PROPERTIES`, `SEDIMENTATION_DEFAULTS`, `LITHO.ROCK`,
  `EVENT_TYPE.SEDIMENT_TRANSPORT` et `EVENT_TYPE.SEDIMENT_EXPORT`.
- Modèle : `E = (Q/Qref)^a × (S/Sref)^b`, capacité
  `capacityScale × referenceThickness × cellArea × E`, dépôt de l'excédent,
  transport du reste, capacité partagée par cellule/classe/période.
- Conventions : volume en place, volume solide, porosité, épaisseur et masse
  explicites ; l'or suit la fraction de sédiment hôte ; la roche mère stérile
  est déposée en `LITHO.ROCK`.
- 8 tests V2 ajoutés : capacité débit/pente/granulométrie, réseau et tri
  fin/grossier, faibles énergies/lacs/bassins fermés, strates datées et
  volumes, relief et hydrologie recalculée, conservation matière/or/exports/
  transit, déterminisme multi-événements/topographies, historique et interface
  M5.
- Documentation : `docs/V2-SEDIMENTATION-M4.md` ; contrat
  `docs/INTERFACE-V2.md` actualisé.
- Limites : routage D8 sans répartition MFD, pas de remobilisation des dépôts,
  pas de tri préférentiel de l'or, capacités de calibration, croissance du
  nombre de strates, reprise nécessitant `processedCount`, performances Android
  non mesurées. `audit/legacy-reference.json` non régénéré.

## GÉO-02H / M5 — Paléochenaux et terrasses alluviales V2

**Statut** : terminé et validé. 61/61 tests à la clôture de M5 ; empreintes
legacy strictement identiques sur les 5 graines ; générateur V2 toujours
indisponible.

- `src/v2/geomorphology.js` : `detectAbandonedReaches`,
  `describePaleochannelCells`, `analyzePaleochannelPreservation`,
  `detectTerraceCandidates`, `analyzeTerracePreservation`,
  `collectChannelBody`, `collectTerraceSurface`, `isActive` et
  `summarizeStrata`.
- `src/v2/geomorphologyState.js` : `GeomorphologyState` ; analyse par période,
  analyse complète, rafraîchissement, requêtes de paléochenaux/terrasses,
  instantané et validation.
- `src/v2/hydrologyState.js` : `discharge` conservé dans les champs
  d'historique pour comparer les périodes.
- `src/v2/constants.js` : événements de paléochenal/terrasse, statuts
  géomorphologiques, types de terrasse, défauts et tolérances M5.
- Modèle : abandon détecté entre deux périodes finales de l'hydrologie réelle ;
  seuil de débit résiduel, longueur minimale de 3 cellules et changement de
  flux obligatoire ; distinction capture/avulsion.
- Conservation : corps `CHANNEL`/`BAR`, axes, géométrie, périodes d'activité et
  d'abandon, enfouissement calculé depuis les colonnes, érosion partielle ou
  complète, réactivation et recoupement.
- Terrasses : anciennes surfaces `CHANNEL`/`BAR`/`OVERBANK`, hauteur relative
  par rapport au chenal actif, types érosion/accumulation/mixte, altitude, âge
  et relation avec les strates.
- Préparation M6 : cellules de gravier, contact roche mère, épaisseur du corps,
  or fin/grossier, strates de remplissage et de couverture.
- 12 tests V2 ajoutés : historique synthétique, historique hydrologique réel,
  chenal resté actif, seuils, enfouissement, érosion/destruction, réactivation/
  chronologie, terrasses, champs M6 et conservation, déterminisme/idempotence,
  rafraîchissement, validation/erreurs/historique vide.
- Documentation : `docs/V2-PALEO-M5.md` ; contrat `docs/INTERFACE-V2.md`
  actualisé.
- Limites : composantes 8-connexes, pas de migration latérale explicite, fusion
  possible de terrasses à altitude identique, pas de branchement V2 ni
  d'interface. La remobilisation et la concentration préférentielle de l'or
  sont désormais traitées par M6. `audit/legacy-reference.json` non régénéré.

## GÉO-02I / M6 — Cycle de l'or couplé V2

**Statut** : terminé et validé. 76/76 tests à la clôture ; les 61 tests M1–M5
restent verts ; empreintes legacy inchangées ; générateur V2 toujours
indisponible.

- `src/v2/goldCycle.js` : `GoldSourceLedger`, `classifyGoldTraps` et
  `concentrateGoldInTraps` ; sources finies, libération proportionnelle,
  classification des pièges M5 et redistribution verticale de l'or.
- `src/v2/goldCycleState.js` : `GoldCycleState` ; inventaire initial, libération
  avant M4, remaniement, concentration, historique, instantané et validation.
- `src/v2/geologyState.js` : budgets `sourceReleasedFine/Coarse` et
  redistribution d'or entre strates sans modifier la matière.
- `src/v2/strataStore.js` : `adjustGold` pour déplacer l'or entre strates.
- `src/v2/sedimentLedger.js` / `src/v2/transportLedger.js` : ajout d'or aux
  sédiments et autorisation explicite de l'or de roche mère.
- `src/v2/erosionState.js` : validation de l'or libéré par les sources en plus
  de l'or érodé des strates.
- Modèle : or initial = or des strates + or des sources de roche mère ;
  libération proportionnelle au volume rocheux érodé ; transport fin/grossier
  par M4 ; pièges issus des paléochenaux, terrasses, graviers, contacts de
  roche mère et creux du toit ; concentration locale par transfert vertical,
  sans multiplicateur de masse ; remaniement des placers anciens sans double
  comptage.
- Conservation : or initial = or stocké + transit + exporté + en attente +
  restant en source, séparément pour l'or fin et grossier.
- 15 tests V2 ajoutés : sources, libération, budgets M3/M4, transport,
  classification M5, concentration, pièges stériles, gravier basal, remaniement,
  or enfoui/réactivé, conservation avec exports/transit, compatibilité M5,
  déterminisme multi-cycles, erreurs et API/événements.
- Documentation : `docs/V2-GOLD-CYCLE-M6.md` ; contrat `docs/INTERFACE-V2.md`
  actualisé.
- Limites : placement des sources fourni par l'appelant, concentration
  post-dépôt simplifiée, pas de remise en suspension sélective sans érosion,
  poids de pièges non calibrés, pas de branchement V2 ni d'interface.
  `audit/legacy-reference.json` non régénéré.

## GÉO-02J / M7 — Orchestrateur V2, diagnostic, calibration et performances

**Statut** : implémentation terminée et testée localement, en attente de
validation utilisateur. 86/86 tests après M7B ; les 76 tests M1–M6 restent
verts ;
empreintes legacy inchangées sur les 5 graines ; générateur V2 toujours
indisponible dans `pipeline.js`.

- `src/v2/initialState.js` : `buildInitialTerrain`, `buildInitialGeology` et
  `placeGoldSources` ; relief déterministe, vallée et affluents, remplissage
  alluvial P0 en trois couches (gravier/sable/silt, sans or) et sources finies
  réparties sur le réseau.
- `src/v2/simulation.js` : `runV2Simulation`, `validateV2Simulation`,
  `summarizeV2Simulation`, `snapshotV2Simulation`, `inspectV2Cell`,
  `exportV2CellData`, `SimulationV2Error`, `M7_EROSION_DEFAULTS` et
  `M7_SEDIMENTATION_DEFAULTS`.
- `src/v2/constants.js` : `INITIAL_STATE_DEFAULTS` et `M7_DEFAULTS`.
- Séquence par période : hydrologie optionnelle, érosion M3, libération M6,
  transport/dépôt M4, analyse M5, concentration M6, rafraîchissement M5
  facultatif, validation et enregistrement.
- Calendrier configurable (`schedule`) pour le ruissellement, le seuil de
  réseau, l'érosion, la sédimentation et la concentration.
- Validation par période activée par défaut (`validateEachPeriod: true`) et
  validation finale systématique ; mode `strict` pour lever une erreur.
- Résumé complet : relief, strates, réseau, or, sources, paléochenaux,
  terrasses, budgets, périodes (`periodRecords`), temps et empreinte.
- Outils : `tools/diagnose-v2.js` (texte/JSON, détails, cellule, export) et
  `tools/benchmark-v2.js` (tailles, graines, répétitions, validation).
- 6 tests d'intégration M7 ajoutés (10 avec M7B) : état initial, simulation complète,
  calendrier/chronologie, calibration multi-graines, inspection/export et
  options/erreurs/isolation du pipeline.
- Calibration 64×64, 6 périodes, 3 graines : validation OK, 1 484–2 274 g
  d'or stocké, 165–185 paléochenaux, 828–863 terrasses ; aucune présence
  forcée.
- Performances mesurées sous Node.js `v24.22.1`, plateforme `android/arm64`,
  8 CPU : 64×64×4 périodes ~2,1 s sans validation par période ; 64×64×6
  ~3,7 s sans validation par période et ~6,8 s avec ; 256×256×4 ~9,6 s ;
  256×256×6 ~20,2 s. Mémoire après exécution à 256×256×6 : ~732 Mo RSS
  (~530 Mo de heap), au-dessus de la cible Android de 100–150 Mo. Aucune mesure
  dans l'application Android native ni le navigateur mobile.
- Documentation : `docs/V2-INTEGRATION-M7.md` ; contrat
  `docs/INTERFACE-V2.md` actualisé.
- Limites : V2 non branché, pas d'interface ni de gameplay, pas de validation
  scientifique, croissance des strates (jusqu'à 235 par cellule et 171 401
  strates à 256×256), mémoire excessive à 256×256, calibration non définitive,
  comparaison A/B legacy/V2 encore à conduire. `audit/legacy-reference.json`
  non régénéré.

## GÉO-02J / M7B — Consolidation des diagnostics, stratigraphie et conservation globale

**Statut** : implémentation terminée et testée localement, en attente de
validation utilisateur. 86/86 tests ; les 76 tests M1–M6 restent verts ;
empreintes legacy inchangées sur les 5 graines ; générateur V2 toujours
indisponible dans `pipeline.js`.

- `src/v2/erosionState.js` et `src/v2/sedimentationState.js` : distinction
  explicite entre flux périodiques et cumuls de volumes. Les champs existants
  restent compatibles ; `removedBulkVolume` demeure le flux M3,
  `depositedBulkVolume`/`exportedBulkVolume` demeurent les cumuls M4.
- `src/v2/conservation.js` : invariant global volume apparent, volume solide,
  or fin et or grossier. Il inclut matière initiale, roche mère érodée, stock
  final, transit, exports, source restante et attente, sans double comptage des
  registres M3/M4/M6.
- `src/v2/geomorphologyState.js` : `statistics()` distingue événements
  d'abandon, segments, groupes spatiaux, structures préservées/détruites,
  terrasses individuelles et ensembles de terrasses. Les historiques restent
  intacts.
- `src/v2/stratigraphy.js` : vue dérivée à deux niveaux. `StrataStore` et le
  journal d'événements restent complets et sans plafond ; les unités regroupent
  uniquement des dépôts consécutifs de même période, processus et lithologie,
  sans traverser une discordance ou une érosion. Les `eventIds` et provenances
  sont conservés.
- `src/v2/simulation.js` : expose `initialTotals`, `initialSourceTotals`,
  `conservation`, `summary.stratigraphy`, les compteurs géomorphologiques et
  `inspectV2Cell().stratigraphicUnits` ; la validation finale inclut
  `checks.conservation`.
- `tools/diagnose-v2.js` : `--details` produit désormais les sections
  conservation, géomorphologie, stratigraphie et validation en texte ;
  `--json`/`--out` produisent l'instantané complet. Les périodes affichent flux
  et cumuls.
- 4 tests M7B ajoutés : flux/cumuls, compteurs géomorphologiques et unités
  stratigraphiques, invariant global, sortie texte de `--details`.
- Référence 64×64×6 (`yukon-1901`) : 32 989 strates actives, 28 798 dépôts,
  4 181 discordances, 4 191 épaisseurs nulles, 21 179 unités dérivées, 118
  unités max/cellule. Géomorphologie : 165 abandons, 165 segments, 32 groupes
  spatiaux, 161 paléochenaux préservés, 4 détruits, 828 terrasses
  individuelles, 170 ensembles, 165 paléochenaux porteurs.
- Conservation globale sur la référence : écart volume apparent `-3,4e-4 m³`,
  volume solide `-4,3e-2 m³`, or fin `8,1e-6 g`, or grossier `-1,5e-5 g` ;
  validation OK.
- Limites : le regroupement stratigraphique est volontairement conservateur et
  ne compacte pas le stockage ; la mémoire Android et la comparaison A/B
  legacy/V2 restent à mesurer. Aucun commit effectué.

## GÉO-02K / M8B — Prospection physique, battée statistique et connaissance joueur

**Statut** : implémentation terminée et testée localement, en attente de
validation utilisateur. **93/93 tests** (86 existants + 7 M8B) ; les tests
M1–M7B restent verts ; empreintes legacy inchangées ; V2 toujours indisponible
dans `pipeline.js`. Aucun commit effectué.

- `src/v2/strataStore.js` : extraction locale depuis le haut de la colonne,
  réduction d'épaisseur moyenne, retrait proportionnel de l'or, conservation des
  strates à épaisseur nulle et provenance complète.
- `src/v2/geologyState.js` : `extractMaterial()` valide volume, surface,
  profondeur et chronologie ; met à jour `budgets.sample` ; ajoute un événement
  `EVENT_TYPE.SAMPLE` ; rafraîchit la surface.
- `src/v2/conservation.js` : invariant global étendu aux volumes et à l'or
  prélevés, contrôle du budget `sample` et de son ledger.
- `src/v2/simulation.js` et `src/v2/goldCycleState.js` : validation de
  simulation avec `samples` ; l'inventaire d'or soustrait l'or prélevé.
- `src/prospection/` : constantes d'outils/conditions, géométrie et plans,
  battée particulaire binomiale déterministe, ledger exact, connaissance joueur
  filtrée, état et service de prospection.
- `ProspectionService` sépare `snapshot()`/`getKnowledge()` (public, sans teneur
  exacte) de `getInternalAudit()` (diagnostic hors vue joueur). Un garde-fou
  interdit les clés d'or exactes dans `PlayerKnowledge`.
- La battée ne lit pas la teneur exacte : elle divise l'or extrait en particules
  fines/grossières et tire un nombre binomial de particules récupérées. Un
  résultat négatif est affiché comme non concluant, jamais comme preuve
  d'absence.
- `tools/prospect-v2.js` : démonstration CLI reproductible avec observation,
  prélèvement, battée, connaissance joueur et audit interne séparé ; options
  `--json`, `--cell`, `--volume`, `--area`, `--extract-tool`, `--pan-tool`,
  `--water`, `--duration`, `--frozen`, `--season`, `--skip-pan`.
- 7 tests M8B ajoutés : extraction/provenance/budget, colonne complète et
  strates historiques, refus des géométries impossibles, prélèvements répétés,
  battée statistique, service/conservation globale avec or prélevé, conditions
  et résultat négatif non concluant.
- Documentation : `docs/V2-PROSPECTION-M8B.md` ; contrat
  `docs/INTERFACE-V2.md` actualisé.
- Limites : échantillonnage de la colonne moyenne et non d'un trou 3D, pas de
  nappe/pompage/rejets, conditions saisonnières simplifiées, paramètres de
  battée non validés scientifiquement, pas d'économie/machines/sauvegarde/UI.
  `audit/legacy-reference.json` non modifié.

## GÉO-02L / M9 — Harnais de développement léger

**Statut** : terminé. Aucun algorithme géologique, hydrologique, aurifère ou de
prospection modifié ; aucune tolérance physique changée ; références legacy
intactes. Aucun commit effectué.

- `AGENTS.md` : règles communes, protocole de mission, validation, protocole
  Git et rôles DeepSeek/Codex.
- `docs/AUDIT-REGISTER.md` : registre compact P1-01 à P1-06, P2-01 à P2-06 et
  P3-01. Les détails non fournis par le rapport Codex restent explicitement à
  compléter.
- `docs/MISSION-TEMPLATE.md` : modèle court de mission, critères d'acceptation,
  conditions d'arrêt et rapport final.
- `tests/run_tests.js` : option `--filter=<texte>` pour les tests ciblés, sans
  dépendance ni nouveau framework.
- `package.json` : commande `npm run check` (suite complète + `git diff --check`).
- `README.md` : commandes de validation et nombre de tests actualisés.
- Validation : 93/93 tests, filtrage ciblé vérifié, `git diff --check` propre.
- Limites : le rapport d'audit Codex n'étant pas présent dans le dépôt, le
  registre ne qualifie pas encore les 13 anomalies ; aucune correction d'audit
  n'est incluse dans M9.

## GÉO-02M / M10A — Reproduction des anomalies P1-01 à P1-03

**Statut** : reproductions terminées, anomalies ouvertes. Aucun algorithme ni
tolérance physique modifié ; références legacy intactes. Aucun commit effectué.

- `docs/AUDIT-REGISTER.md` : P1-01, P1-02 et P1-03 qualifiées avec fichiers,
  cas numériques, état « Reproduit — ouvert », mission M10B et tests associés.
- `tests/regression-m10a.js` : quatre reproductions dédiées (P1-01, P1-02a,
  P1-02b, P1-03) qui échouent tant que les anomalies existent.
- `package.json` : commande `npm run test:regression:m10a` ; la suite dédiée
  reste exclue de `npm run check` pour préserver la suite principale à 93/93.
- Validation : 0/4 reproductions conformes (échecs attendus), 93/93 tests
  principaux, `git diff --check` propre, `audit/audit-report.json` restauré.
- Limites : aucune correction incluse ; M10B devra traiter les anomalies et
  faire passer les reproductions avant validation humaine.

## GÉO-02N / M10B-1 — Correction P1-01

**Statut** : correction appliquée et testée localement, en attente de validation
humaine. Aucune tolérance physique modifiée ; références legacy intactes. Aucun
commit effectué.

- Cause : `depositFraction()` forçait la porosité à 0 dès que le volume apparent
  était inférieur ou égal à `TOLERANCE.volume` ; `GeologyState.addDeposit()`
  reconstruisait alors le volume solide comme le volume apparent.
- Correction : la porosité est calculée dès que `bulkVolume > 0`, sans seuil ni
  changement de tolérance. Le volume solide, la masse et l'or du paquet restent
  inchangés.
- `tests/regression-m10a.js` : P1-01 couvre désormais 0,0005 m³, 0,001 m³ et
  0,000001 m³, avec vérification de la porosité, du volume apparent, du volume
  solide, de la masse et de l'or fin/grossier. P1-02a, P1-02b et P1-03 restent
  présents et échouent comme attendu.
- Avant : porosité 0, solide stocké 0,0005000000237 m³, excès
  0,0002000000237 m³. Après : porosité 0,4, solide stocké 0,0003000000113 m³,
  excès résiduel 1,13e-11 m³ dû au stockage Float32.
- Validation : `npm run check` 93/93 ; ciblés M4 8/8, M6 15/15, déterminisme
  1/1 ; `git diff --check` propre ; `audit/audit-report.json` restauré.
- Limites : P1-01 reste ouvert jusqu'à validation humaine ; P1-02a, P1-02b et
  P1-03 restaient à corriger à la clôture de cette mission (traités ensuite par
  M10B-2 et M10B-3B).

## GÉO-02O / M10B-2 — Conservation des petites quantités d'or

**Statut** : corrections appliquées et testées localement, en attente de
validation humaine. Aucune tolérance physique modifiée ; moteur legacy intact.
Aucun commit effectué.

- P1-02a, cause : `releaseSources()` ne créditait le sédiment et les budgets que
  si la libération dépassait `TOLERANCE.gold`. La source était débitée, mais les
  fractions positives plus petites disparaissaient.
- P1-02a, correction : toute libération strictement positive est maintenant
  ajoutée au sédiment, aux budgets et aux totaux, sans seuil.
- P1-02b, cause : `StrataStore.erode()` supprimait silencieusement toute strate
  d'épaisseur inférieure ou égale à `TOLERANCE.thickness`, y compris son or.
- P1-02b, correction : toute strate d'épaisseur positive est érodée et
  comptabilisée, avec ou sans or ; seules les strates d'épaisseur nulle et sans
  or sont encore nettoyées silencieusement.
- Avant P1-02a : 0,001 g libéré de la source, 0 g dans le sédiment, 0 g au
  budget. Après : 0,0009999999999999996 g dans le sédiment, au budget et dans
  les totaux, source restante 0.
- Avant P1-02b : épaisseur retirée 0, volume 0, or retiré 0, strate supprimée.
  Après : épaisseur 4,999999987e-7 m, volume apparent 7,99999998e-6 m³, volume
  solide 5,59999989e-6 m³, or fin 1 g, budgets et colonne cohérents.
- `tests/regression-m10a.js` : P1-02a vérifie les 16 crédits individuels, la
  source, le budget et `gold.validate()` ; P1-02b vérifie les volumes, l'or, les
  budgets et le cas d'une strate fine sans or.
- Validation : P1-01, P1-02a et P1-02b réussissent ; P1-03 reste en échec
  attendu ; `npm run check` 93/93 ; `git diff --check` propre ;
  `audit/audit-report.json` restauré.
- Limites : P1-02 reste ouvert jusqu'à validation humaine ; P1-03 restait à
  corriger à la clôture de cette mission (traité par M10B-3B).

## GÉO-02P / M10B-3B — Correction P1-03

**Statut** : correction validée pour publication. Aucune tolérance physique
modifiée ; `StrataStore` reste en Float32 ; moteur legacy intact ; commit
`GEO-02P M10B-3B - Precision et conservation erosion bedrock`.

- Cause : `bedrockTop` et `surface` étaient stockés en `Float32Array`. À 1 000 m,
  l'ULP Float32 est d'environ `6,10e-5 m` ; une érosion de `1e-5 m` était donc
  arrondie sans abaissement, alors que le volume et la masse étaient déclarés.
- Correction : `bedrockTop` et `surface` passent en `Float64Array`, y compris la
  construction et la copie initiales. `erodeBedrock()` mesure désormais
  `before - after`, utilise l'abaissement réel pour l'épaisseur, les volumes, la
  masse, les budgets et l'événement, et ne crée rien si l'abaissement est nul.
- P1-03 avant : abaissement `0 m`, surface inchangée, volume déclaré
  `0,15999999999999617 m³`. Après : abaissement `0,009999999974752 m`, volume
  `0,15999999959603883 m³`, budget et géométrie identiques.
- Conservation multi-graines, budget bedrock moins géométrie :
  - avant : `+0,00242` à `+0,00344 m³` sur les 32² et `+0,02696 m³` sur
    `yukon-1901` 64²/6 périodes ;
  - après : `-1,82e-12` à `+3,64e-12 m³` sur les 32² et `-4,80e-10 m³` sur
    64²/6.
  - `erodedMass` suit désormais exactement le volume réellement abaissé.
- Empreintes : les composantes surface et bedrock changent sur tous les cas,
  ce qui est attendu. Les composantes or restent identiques sur 4/5 graines
  32² et sur `yukon-1901` 64²/6 ; des écarts par cellule sous le seuil
  d'empreinte existent néanmoins sur `klondike-1898` et `eldorado-7`.
  `fortymile-3` change d'or fin/grossier (`0,00910 g` fin et `0,00607 g`
  grossier dans une cellule) par redistribution source → sédiment/transport,
  avec conservation globale toujours valide.
- Hydrologie : les empreintes changent via la surface. Les directions `down`,
  bassins et dépressions restent identiques ; sur `yukon-1901` 64²/6, une seule
  cellule de réseau change (`accum` `4,03896` → `3,99302`, seuil 4), sans
  changement de topologie.
- Divergence non linéaire : sur `yukon-1901` 64²/6, les écarts finaux atteignent
  `0,00377 m` sur le bedrock et `0,06268 m` sur la surface, avec 4 strates et
  6 événements de moins. Les seuils d'érosion/dépôt amplifient les corrections
  infimes ; validation et conservation restent `ok`. Ce point a été accepté
  pour publication et reste à surveiller.
- Limite documentée : `computeHydrology()` conserve une copie
  `surfaceCopy = Float32Array.from(surface)`. Les variations inférieures à
  l'ULP Float32 ne sont donc pas visibles par l'hydrologie avant accumulation.
  Cette limite est commentée dans `src/v2/hydrology.js` et documentée dans
  `docs/V2-HYDRO-M2.md` ; aucun algorithme hydrologique n'est modifié.
- Coût mémoire : `+8 o/cellule` pour les deux tableaux, soit `+32 Kio` en 64²
  et `+512 Kio` en 256². Les strates et l'hydrologie restent inchangées.
- Validation : `npm run test:regression:m10a` 4/4 ; `npm run check` 93/93 ;
  ciblés GeologyState 1/1, érosion 11/11, hydrologie 4/4, déterminisme 1/1 et
  intégration M7 déterministe 1/1 ; diagnostics V2 sur les 5 graines legacy
  en 32²/2 périodes, validation `ok` ; cas d'abaissement nul vérifié sans
  événement ni budget ; `git diff --check` propre ; `audit/audit-report.json`
  restauré.
- Limites : P1-03 est validé. La sensibilité non linéaire des empreintes reste
  à surveiller et les performances Android ne sont pas encore mesurées.

## GEO-02R / M11A — Régressions des anomalies de conservation M10C

**Statut** : création des sept scénarios validée par l'utilisateur ; publication
autorisée après les contrôles finaux ci-dessous. Les anomalies C1–C6 restent ouvertes.

### Mission et plan

- Agent : Codex ; date : 2026-11-11.
- Référence : `master`, `4ab4816bcb5948963f21b8656e5601234d42f545`.
- Objectif : rendre reproductibles C1–C6 sans corriger le moteur.
- Périmètre : `tests/regression-m11a.js`, commandes npm dans `package.json`,
  `docs/AUDIT-REGISTER.md` et ce suivi des missions.
- Fichiers protégés : tous les algorithmes de `src/`, les tolérances, le moteur
  legacy, ses références et les suites historiques/M10A.
- Acceptation : 7 scénarios pour 6 anomalies ; C1 érosion/prélèvement séparés ;
  stocks, volume solide, masse et classes d'or contrôlés ; erreurs attendues
  distinctes des erreurs inattendues ; validations existantes préservées.
- Validation prévue : modes strict/reproduction M11A, `npm run check`,
  `npm run test:regression:m10a`, `git diff --check`, restauration du rapport
  généré. Aucun commit ni push autorisé.

### Réalisation

- Suite dédiée sans dépendance : bilan recalculé depuis les strates réellement
  stockées ; masse issue du volume solide et de la densité lithologique ;
  géométrie d'excavation indépendante des budgets pour C2.
- C1 : 1 000 érosions à 64 m et 32 m dans un scénario ; 1 000 prélèvements
  dans un autre. Apparent, solide, masse et deux classes d'or comparés.
- C2 : excavation unique et 10 000 excavations fractionnées du même support,
  contrôle géométrie/solide/masse puis comparaison des libérations et restes.
- C3 : bilan matière/or avant et après concentration sur 100 donneurs.
- C4 : vérification sur deux appels que chaque stock est ingéré ou encore
  accessible depuis le curseur d'ingestion ; pas de recours au seul cumul
  historique comme preuve de disponibilité.
- C5 : libérations réellement créditées aux sédiments et budgets comparées
  aux sommes d'événements `GOLD_RELEASE`, séparément pour fin et grossier.
- C6 : entrée finie débordant Float32, pour chaque classe d'or ; rejet explicite
  ou validation négative avec problème signalé exigé si le stock devient non fini.
- Mode strict (`test:regression:m11a`) : les violations d'invariant font échouer
  la commande. Mode reproduction (`test:reproduce:m11a`) : seules les signatures
  connues sont admises ; erreur inattendue ou disparition du défaut = code 1.
- Registre C1–C6 ajouté à part, sans écraser ni requalifier les entrées M1–M8B.

### Référence locale

Le répertoire initial était une copie sans `.git`, avec une fin de ligne
supplémentaire par fichier. Les 80 blobs et l'arbre ont été vérifiés contre
GitHub ; les métadonnées du commit **existant** et les fichiers exacts ont été
rétablis avant modification. HEAD correspond à la référence et l'état de départ
est propre. Aucun nouveau commit n'a été créé ; seul ce commit est disponible
localement (historique superficiel).

### Validation

- `npm run test:regression:m11a` : 7/7 scénarios reproduits, 0 erreur
  inattendue ; code 1 attendu (invariants encore violés).
- `npm run test:reproduce:m11a` : 7/7 signatures connues, 0 erreur inattendue,
  0 XPASS ; code 0. C1 compte deux scénarios, les six anomalies sont reproduites.
- `npm run check` : code 0, 93/93 tests historiques ; commande inchangée.
- `npm run test:regression:m10a` : code 0, 4/4 régressions conformes.
- `git diff --check` : propre ; nouveau fichier contrôlé séparément avec
  `git diff --no-index --check` (aucun diagnostic de whitespace).
- Rapport `audit/audit-report.json` restauré à l'octet après les tests.
- Contrôles en mémoire du classement : exception inattendue, signature différente
  et XPASS doivent chacun provoquer le code 1 en mode reproduction.
- État Git attendu : trois fichiers modifiés (`package.json`, registre, missions)
  et un nouveau fichier non suivi (`tests/regression-m11a.js`). Aucun fichier
  source ni test historique modifié, aucun commit ni push.

Les anomalies restent ouvertes ; aucune correction géologique n'appartient à
cette mission. Arrêt après rapport pour validation humaine.

### Validation humaine et publication M11A

L'utilisateur a validé les sept scénarios couvrant C1–C6 et autorisé un commit
`GEO-02R M11A - Tests de regression conservation C1-C6`, puis sa publication sur
`origin master`, sous réserve des contrôles finaux : exactement les quatre
fichiers prévus, sources/tolérances/legacy inchangés, `npm run check` 93/93,
M10A 4/4, reproduction M11A 7/7, `git diff --check` propre et rapports restaurés.
Cette validation porte sur les tests, sans fermer les anomalies. Toute erreur
inattendue impose l'arrêt avant commit. Après publication, vérifier l'identité
des commits local/distant et la propreté du worktree ; aucune autre mission
n'est autorisée dans cette étape.

## GEO-02R / M11B-2 — Correction conservative de C1

**Statut** : correction C1 validée par l'utilisateur le 2026-11-11 ; publication
autorisée après les vérifications finales. C3 et C6 restent explicitement ouvertes.

### Mission et plan

- Date : 2026-11-11 ; agent : Codex ; référence `df6bf767677d667363858c7a0b29946434a03681`.
- Objectif : faire correspondre les retraits déclarés aux diminutions des stocks.
- Périmètre : `src/v2/strataStore.js`, adaptation des extractions nulles dans
  `src/v2/geologyState.js` et `src/prospection/prospectionService.js`, suite
  `tests/regression-m11a.js`, registre, présent suivi et contrat des strates M1.
- Protégés : algorithmes C2–C6, tolérances, legacy et références, pipeline,
  tests historiques/M10A ; aucun changement de campagne ou de gameplay.
- Acceptation : Float64 ciblé, retraits réels pour volumes/solide/masse/or,
  zéro matière implique zéro or, opérations complètes/multistrates conservées,
  pas de dépassement de demande hors arrondi machine, pas de réservoir caché.
- Validation prévue : C1 strict, suites historique/M10A, scénarios C2–C6 séparés,
  contrôles locaux/cumulés et chaînes M3/M4/prospection/battée, déterminisme,
  `git diff --check`, restauration des rapports générés.

### Réalisation

- Trois tableaux Float64, y compris après croissance ; porosité/identifiants/
  chaînage inchangés. Allocation et liste libre conservent leur fonctionnement.
- Une routine de retrait partiel relit les valeurs écrites : épaisseur réelle,
  fraction cible sur cette épaisseur, puis différences des deux stocks d'or.
- Suppression complète seulement si la demande atteint réellement l'épaisseur ;
  pas d'extension silencieuse au titre du seuil d'épaisseur. Les discordances et
  les suppressions complètes restent comptabilisées. Les reliquats sont exposés.
- Prélèvements : volume depuis la baisse d'épaisseur moyenne de cellule, solide
  et masse depuis ce volume ; profondeur et détails renvoient le retrait effectif.
- Retrait nul : pas de débit d'or, d'événement SAMPLE ou de budget de prélèvement ;
  le service refuse explicitement la création d'un échantillon de volume nul.
- Six scénarios C1 supplémentaires dans la suite existante, sans modifier le
  nombre des 93 tests historiques. Filtrage `--filter=<texte>` ajouté à M11A.
- Attentes M11A séparées : C1 requis conforme ; C3/C6 conformes sur leurs scénarios
  initiaux par effet Float64, sans clôture ; C2/C4/C5 toujours XFAIL attendus.

### Validation et limites

- C1 strict : les deux scénarios initiaux passent séparément, puis 8/8 C1
  (6 nouveaux), sans erreur inattendue. Bilans par opération et cumulés sur les
  cinq métriques ; chaînes M3/M4 et prélèvement/battée déterministes.
- M11A reproduction adaptée : 13 scénarios, 10 conformes et 3 XFAIL (C2/C4/C5),
  0 erreur inattendue et 0 XPASS ; code 0. Le mode strict global garde le code 1
  à cause des trois anomalies encore reproduites, sans masquer leurs assertions.
- `npm run check` : code 0, 93/93 ; M10A : code 0, 4/4 ; rapport généré restauré.
- Diagnostics avec validation : cinq graines (`yukon-1901`, `bonanza-creek-42`,
  `klondike-1898`, `eldorado-7`, `fortymile-3`) en 32²/2, et Yukon 64²/6 : tous
  valides. Yukon 64²/6 : résidus global apparent -1,834e-9 m³, solide 1,164e-10 m³,
  or fin 0 g, grossier 4,547e-13 g. Ces diagnostics ne valent pas validation de terrain.
- `git diff --check` propre ; sources C2–C6, tolérances, legacy, références,
  tests historiques/M10A inchangés. Seuls les types partagés influencent C3/C6.

Surcoût brut : 12 octets par
emplacement alloué, soit 3 Mio pour 262 144 emplacements, plus pic de croissance.
La mémoire des historiques n'est pas réduite. Performances Android non mesurées ;
précision Float64 finie, copie hydrologique Float32 et seuils physiques inchangés.
Les formats de sauvegarde futurs devront préserver les nouveaux types ; aucune
sauvegarde complète restaurable n'est introduite. Aucun commit ni push.

### Finalisation et validation humaine M11B-2

L'utilisateur a validé C1 et autorisé le commit
`GEO-02R M11B-2 - Conservation des retraits C1`, puis sa publication sur
`origin master`, après vérification de HEAD `df6bf767677d667363858c7a0b29946434a03681`,
du périmètre de sept fichiers et des validations : C1 strict 8/8, historique
93/93, M10A 4/4, reproduction adaptée avec seuls C2/C4/C5 en XFAIL attendu,
`git diff --check` propre et rapports générés restaurés. Aucun fichier temporaire
ne doit être inclus. C3/C6 restent ouvertes malgré leurs scénarios conformes.
Après publication : vérifier l'identité des SHA local/distant et le worktree
propre. Toute anomalie inattendue impose l'arrêt sans publication.

## GEO-02R / M11C-2 — Correction conservative de C2

**Statut** : correction C2 validée par l'utilisateur le 2026-11-11 ; publication
autorisée après les contrôles finaux. Les anomalies C3–C6 restent ouvertes.

### Mission et plan

- Date : 2026-11-11 ; agent : Codex ; référence `ffbd634878850c68c087f6f732b0d1dcce17a5e5`.
- Objectif : libération selon le volume support réellement consommé, indépendamment
  du découpage dans les limites numériques, sans transfert fictif d'or.
- Périmètre : `src/v2/goldCycle.js` (ledger de sources), suite M11A existante,
  registre d'audit, présent suivi et documentation M6.
- Protégés : C1, algorithmes C3–C6, seuils/tolérances, initialisation des sources
  pauvres, références legacy, pipeline et suites historiques/M10A.
- Acceptation : volume borné/compensé, stocks finis non négatifs, crédit sédiment
  égal au débit réel, conservation des deux classes, saturation/idempotence sans
  double comptage ni réservoir caché. État numérique d'instantané justifié.
- Validation prévue : C2/C1 stricts, historique 93/93, M10A 4/4, M11A adaptée,
  diagnostics multi-graines, résidus indépendants et `git diff --check`.

### Réalisation

- Les deux filtres de volume de `release()` sont supprimés ; les entrées et l'état
  des sources sont validés avant mutation pour une libération positive.
- Addition Neumaier et normalisation haute/basse ; champ signé
  `erodedVolumeCompensation`, zéro par défaut pour les anciens états.
- Cibles calculées depuis l'état initial, forme stable près de l'épuisement ;
  stocks restants bornés, crédit = différence avant/après, libéré = initial-restant.
- Support plafonné, reliquats entièrement libérés à épuisement ; aucune mutation
  pour volume nul, source absente ou support déjà épuisé. Propagation M6 existante
  inchangée, sédiments/budgets vérifiés sur plusieurs périodes et après M4.
- Six scénarios C2 ajoutés (7 au total), avec oracle binaire exact indépendant
  dans les tests et comparaison de partitions, limites, reprises et déterminisme.
- Aucun changement des assertions initiales ; C2 requis conforme dans M11A.
- C3/C6 restent conformes sur leurs seuls scénarios historiques ; C4/C5 restent
  reproduites. Ces quatre anomalies ne sont pas corrigées ou closes ici.

### Validation et limites

- C2 strict : 7/7 scénarios conformes, dont la reproduction initiale inchangée.
- C1 strict : 8/8 ; `npm run check` : 93/93 ; M10A : 4/4. Rapports générés restaurés.
- M11A adaptée : 19 scénarios, 17 conformes, seulement C4/C5 en XFAIL attendus,
  aucune erreur inattendue ni XPASS ; code 0 en reproduction, code 1 attendu
  en strict global. C3/C6 restent ouvertes malgré leurs scénarios conformes.
- Oracle indépendant par somme binaire exacte des entrées : maximum volume
  6,462e-14 m³, bilan d'or crédité + restant 1,102e-13 g, cible d'or 2e-15 g,
  différence entre partitions nominalement équivalentes 6,939e-17 g. Chaque
  transfert est exactement égal à la différence des stocks du donneur dans les tests.
- Diagnostics validés : cinq graines (`yukon-1901`, `bonanza-creek-42`,
  `klondike-1898`, `eldorado-7`, `fortymile-3`) en 32²/2, et Yukon 64²/6.
  Résidus d'or fin/grossier : zéro sur les cinq 32², puis 0/4,547e-13 g sur 64²/6.
- Déterminisme vérifié sur la chaîne multi-périodes et la continuation d'état
  numérique après copie JSON ; pas de double crédit sans nouveaux sédiments.
- `git diff --check` propre ; assertions et tolérances existantes non relâchées.

L'état d'instantané ajoute un champ numérique
indispensable à la compensation ; aucune sauvegarde complète/binaire n'est
introduite. Les anciens états sans ce champ utilisent zéro mais ne récupèrent pas
les apports antérieurement perdus. Coût O(1) par appel, un Number par source
plus coût d'objet/instantanés ; performances Android non mesurées. Aucune égalité
bit à bit universelle n'est revendiquée. Aucun commit ni push avant validation.

### Finalisation et validation humaine M11C-2

L'utilisateur a validé C2 et autorisé le commit
`GEO-02R M11C-2 - Conservation liberation or C2`, puis sa publication sur
`origin master`, après vérification de HEAD `ffbd634878850c68c087f6f732b0d1dcce17a5e5`,
du périmètre de cinq fichiers, de C2 strict 7/7, C1 strict 8/8, historique 93/93,
M10A 4/4, M11A adaptée 17 conformes et seulement C4/C5 en XFAIL attendus,
de `git diff --check` propre et des rapports restaurés. Aucun rapport généré
ou temporaire ne doit être inclus ; C3–C6 restent explicitement ouvertes.
Après publication, vérifier les SHA local/distant identiques et le worktree
propre. Toute anomalie inattendue impose l'arrêt sans publication.

## H-01 — Harnais de développement

**Statut** : terminé.

- Création de `AGENTS.md` (règles permanentes), `docs/DECISIONS.md` (principes
  de conception), `docs/MISSIONS.md` (ce fichier).
- Commandes existantes documentées (`npm test`, serveur statique) ; aucun
  nouveau système de tests, aucune dépendance ajoutée.
- Aucun algorithme, fichier de gameplay ou d'interface modifié.

## Prochaines étapes suggérées

1. Qualifier les anomalies P1/P2/P3 dans `docs/AUDIT-REGISTER.md` à partir du
   rapport Codex, puis ouvrir une mission de correction par anomalie ou groupe
   cohérent.
2. Valider M7/M7B : orchestrateur, état initial, diagnostic consolidé,
   stratigraphie, conservation globale, calibration et performances
   (`docs/V2-INTEGRATION-M7.md`), avec les 5 graines legacy.
3. Valider M8B : extraction, battée, connaissance joueur filtrée, conservation
   avec prélèvements et CLI (`docs/V2-PROSPECTION-M8B.md`), avec les 93 tests.
4. Conduire la comparaison A/B legacy/V2 sur ≥ 10 graines avec des métriques
   géologiques (pay streaks, terrasses, paléochenaux, teneurs) avant tout
   branchement.
5. Mesurer la mémoire et le temps dans un navigateur Android réel et décider
   d'une éventuelle compaction des strates très fines.
6. Définir l'adaptateur legacy → strates synthétiques avant toute exposition
   des strates dans l'interface.
7. Ne brancher V2 sur `pipeline.js` qu'après validation explicite ; préparer
   ensuite le système de connaissance du joueur (lecture seule via
   `getColumn()`).

## GEO-02R / M11D-2 — Correction conservative de C3

Statut : correction validée par l’utilisateur le 2026-11-11 ; publication
autorisée après vérifications finales.
Base : `aede55716aa81bc77daf930eeb8df6b2bea62c45`, branche master.

### Plan et périmètre

- Objectif : débits réels = crédits réels pour chaque transfert et classe d'or.
- Fichiers : `src/v2/goldCycle.js`, `tests/regression-m11a.js`, registre d'audit,
  présent suivi et contrat `docs/V2-GOLD-CYCLE-M6.md`.
- Protégés : legacy/références, pipeline, tolérances, C1/C2 et algorithmes C4–C6.
- Acceptation : oracle binaire exact local/global, événements et cumuls cohérents,
  stocks finis non négatifs, déterminisme ; C1 8/8, C2 7/7, historiques 93/93,
  M10A 4/4, reproduction avec seulement C4/C5 en échec attendu ; rapports restaurés.

### Faisabilité et solution

Une réconciliation après écriture ne garantit pas la conservation. La solution
retenue prépare un montant arrondi vers le bas sur une grille commune, puis
contrôle les deux différences par transformation sans erreur avant écriture.
Les classes sont indépendantes ; les crédits utilisent le receveur mis à jour.
Les demandes impossibles restent dans le donneur. Un reliquat explicite aurait
nécessité inventaire et sauvegarde supplémentaires sans nécessité pour les
invariants ; il n'est pas introduit. Aucun transfert maximal n'est garanti.

### Tests et limites

Huit nouveaux scénarios C3, en plus de l'historique : minimal M11D-1, sens inverse,
classes indépendantes, 10 000 donneurs, 25 répétitions sur 1 000 donneurs,
binades/extrêmes, bilan global quatre cellules, déterminisme. L'oracle BigInt
indépendant vérifie chaque paire d'écritures et les stocks globaux exactement.
Les événements et cumuls sont comparés aux transferts acceptés ; les résumés
Number conservent leurs limites usuelles de sommation. C4/C5 restent des XFAIL
attendus et C6 reste ouverte. Aucun changement de format de sauvegarde.

Coût supplémentaire constant par transfert, aucun état persistant ajouté ;
Android non mesuré. Aux limites numériques, certaines concentrations sont
réduites ou refusées, l'or restant disponible dans sa strate donneuse.
Aucun commit/push avant validation humaine.

### Résultats de validation M11D-2

- C3 strict : 9/9 (historique + huit nouveaux scénarios), incluant 100 paires
  pseudo-aléatoires déterministes supplémentaires dans le scénario de précision.
- C1 strict : 8/8 ; C2 strict : 7/7 ; M10A : 4/4.
- `npm run check` : 93/93. Premier lancement limité à 92/93 par EPERM sur le
  sous-processus du diagnostic ; relance autorisée réussie, sans changement de code.
- Reproduction M11A : 25 conformes, 2 XFAIL attendus (C4/C5), zéro erreur ou XPASS.
- Bilans physiques C3 : résidus exactement nuls en unités binaires pour les deux
  classes ; écart maximal des résumés par rapport à l'oracle : 0 g dans ces cas.
- Géométrie et témoins inchangés ; événements/cumuls cohérents et déterminisme testé.
- Rapport `audit/audit-report.json` restauré ; `git diff --check` propre.
- C3 validée par l’utilisateur le 2026-11-11 ; C4–C6 restent ouvertes.
  Publication autorisée après vérifications finales.

### Finalisation M11D-2

Validation humaine reçue le 2026-11-11. Commit autorisé :
`GEO-02R M11D-2 - Conservation transferts or C3`, puis publication sur
`origin master` après vérification des cinq fichiers, des tests et de la
restauration des rapports. C4, C5 et C6 restent ouvertes.

## GEO-02R / M11E-4 — Checkpoint M4 V1

Statut : implémentation locale terminée ; validation humaine requise avant commit/push.
Base : `ea686f7eede80d7364a0815cee2c7208b105d61c`, 2026-11-11.

### Plan

- Capture synchrone à quatre frontières, format binaire typé, intégrité SHA-256,
  hydratation sans rejouer les opérations, validation avant publication/restauration.
- Registre partagé et identités préservés ; dépendances embarquées, historiques complets.
- Adaptateur de stockage avec candidat durable et remplacement atomique du pointeur.
- Extraction de la préparation M4 pour exposer la frontière après ingestion.
- Protégés : algorithmes C1–C6, tolérances, legacy, pipeline, rapports générés.
- Tests : continuation aux quatre frontières, provenance, subnormaux, compensation C2,
  budgets/événements, corruption, versions, erreur/atomicité et mesures de coût.
- Un état rendu incohérent par C4 est refusé, sans réparation implicite.

### Résultat M11E-4

- Format binaire V1 avec graphe dédupliqué, Float32/Float64 LE, SHA-256 et modèle
  numérique explicite ; capture détachée et restauration isolée sans replay.
- Quatre frontières via coordinateur ; extraction `preparePeriod()` sans changement
  d'algorithme M4. Une erreur marque le contexte dirty ; reprise du checkpoint précédent.
- Publication indépendante du filesystem : candidat durable, relecture exacte, CAS.
- 17/17 tests dédiés ; C1 8/8, C2 7/7, C3 9/9, M10A 4/4, historiques 93/93 ;
  M11A : 25 conformes et seulement C4/C5 XFAIL attendus. C6 reste ouverte.
- Oracle binaire indépendant : écart des cinq stocks restaurés exactement nul.
- C4 non corrigée : états sautés/faux dépôts refusés, test du retour au dernier
  checkpoint valide. Anciennes API d'audit inchangées ; orchestrateur non refondu.
- Mesures jusqu'à 10 000 fragments/paquets : checkpoint ~19,09 Mo, capture ~1,34 s,
  sérialisation ~0,41 s, restauration ~1,58 s ; pic RSS du processus ~439,4 Mo.
  Android non mesuré ; historique complet sans borne indépendante des périodes.
- Détails, limites et adaptateur : `docs/V2-M4-CHECKPOINT-V1.md`.
- Harnais dédié conforme aux suites de régression séparées existantes, sans nouveau
  framework ; les 93 tests historiques restent inchangés.
- Rapports générés restaurés ; aucun commit ni push avant validation humaine.

## GEO-02R / M11E-5 — Correction conservative C4

Statut : correction validée sur le principe ; publication autorisée après harmonisation et vérifications finales.
Base : `3f84775692995d20fc27c6fdbe5c748418b62289`.

Plan : présence par zéro exact, curseur incrémenté par ingestion réussie,
transactions de dépôt préparées selon les crédits géologiques représentables,
reliquats actifs et exports réconciliés. Garder le schéma checkpoint V1 et ses
réservoirs existants, sans état physique supplémentaire. Vérifier les checkpoints
anciens et nouveaux, les cinq métriques avec oracle indépendant et les suites
historiques. Protégés : C1/C2/C3/C5/C6, legacy, gameplay, interface, tolérances.

### Résultats M11E-5

- C4 strict : 15/15 ; bilans indépendants BigInt des cinq métriques, écart exact
  nul sur les cas exécutés (y compris phases de reprise et périodes suivantes).
- Checkpoint V1 : 17/17 ; ses deux attentes d'échec C4 deviennent des attentes de
  conservation/reprise réussie. Aucun changement du format ou du décodeur.
- C1 8/8, C2 7/7, C3 9/9 ; M10A 4/4. P1-01 M10A utilise les reçus déjà exécutés
  et vérifie aussi solide/masse physiques + reliquats, sans relâcher de tolérance.
- `npm run check` : 93/93, fichier des tests historiques et références legacy
  inchangés ; maintien de la règle de capacité existante avec sa tolérance.
- M11A : 26 conformes, uniquement C5 XFAIL attendu ; C6 reste explicitement ouverte.
- Compatibilité : checkpoint produit avec les méthodes M4 publiées du HEAD de base,
  puis restauré et continué sous la correction ; graphes de continuation identiques.
- `routeSediment()` retourne désormais des reçus de dépôts/exports déjà crédités ;
  `SedimentationState` ne les applique pas une seconde fois. Aucun crédit nominal
  sans strate physique et aucun effacement des restes sous les tolérances.
- Entrées incohérentes refusées ; rollback de l'append, du crédit géologique ou
  de l'événement en cas d'erreur injectée ; reprise depuis le checkpoint valide.
- Mesures Node jusqu'à 10 000 fragments homogènes : 10 000 paquets et strates,
  ~401 ms ingestion + validation, ~866 ms dépôt + validation, ~22,65 Mo de tas
  supplémentaire après GC, pic RSS du processus ~150,86 Mo. Android non mesuré.
- Limites : recherche numérique bornée non maximale, reliquats pouvant rester
  bloqués, budgets Number arrondis, croissance des historiques sans borne autonome.
- Documentation : `V2-SEDIMENTATION-M4.md` et note de compatibilité dans le contrat V1.
- Rapports générés restaurés avant livraison ; aucun commit ni push.

### Harmonisation et publication M11E-5

Décision humaine : le contrat de reçus déjà exécutés fait autorité. Harmonisation
M4 sections 3, 4.2/4.5, 5.2/5.4, 7.2/7.3 et interface publique : aucun second
crédit, reliquats conservés, atomicité par transaction et reprise après erreur.
Les mécanismes physiques validés restent inchangés. Ajout d'un test ciblé de
crédit unique couvrant l'appel direct et le consommateur SedimentationState.
Publication autorisée après réussite des suites demandées, contrôle du périmètre
et du HEAD de base `3f84775692995d20fc27c6fdbe5c748418b62289`.


## GEO-02R / M11F-2 — Traçabilité GOLD_RELEASE C5

Statut : correction validée par l’utilisateur ; publication autorisée après vérifications finales.
Base : `bc97febeb9b633e652d979183a0f99b336f388e2`.

### Plan et périmètre

Objectif : un événement par appel avec transfert positif, contributions détaillées
et provenance séparée, sans changement des transferts physiques. Modifier seulement
GoldCycleState, la suite M11A et le contrat/suivi documentaire. Protéger C1–C4,
C6, tolérances générales, legacy, gameplay, interface et format checkpoint V1.
Critères : zéro exact sans événement, tout débit positif traçable, oracle binaire
indépendant, rollback après exception, continuation déterministe sans double
traitement. Tests : C5 strict, C1/C2/C3, C4, checkpoints, M10A, M11A et npm run check.

### Architecture

Contributions conservées dans chaque événement (index sédimentaire, événement
source, cellule, période, fin/grossier), résumés Number compatibles. Undo local
limité aux stocks touchés et aux ajouts de l'appel ; aucune transaction générale,
aucun réservoir physique supplémentaire. Anciennes omissions non reconstruites.


### Résultats M11F-2

- C5 strict : 13/13, dont le scénario historique et douze scénarios ajoutés.
  Oracle BigInt indépendant : égalité exacte des débits, crédits et contributions
  pour les cas exécutés, fin/grossier séparés ; petite contribution préservée
  malgré un total de 1e20 g. Sous-normaux et compensation sans débit couverts.
- Exceptions avant/après append GOLD_RELEASE, puis GOLD_REWORKING : retour exact
  aux stocks, compensations, budgets, curseurs, historiques et identifiants initiaux ;
  réessai sans doublon. Checkpoints aux quatre frontières, continuation sur plusieurs
  périodes, valeurs subnormales et événements anciens sans détails couverts.
- C1 8/8, C2 7/7, C3 9/9 ; C4 15/15 ; checkpoints 17/17 ; M10A 4/4.
- npm run check : 93/93 après relance autorisant le sous-processus Node du
  diagnostic (premier essai sandbox : 92/93, EPERM, pas un défaut fonctionnel).
- M11A : 39 conformes, aucun XFAIL attendu ; C5 devient stricte. C6 reste ouverte,
  bien que son scénario historique passe depuis Float64.
- Consommateurs inspectés : aucun transfert physique fondé sur GOLD_RELEASE ;
  résumés M7/diagnostic inchangés, champs additionnels compatibles avec le graphe V1.
- Mesure indicative Node 24 : un appel/10 000 contributions ~36,3 ms, +1,28 Mo
  de tas retenu (+2,21 Mo avant GC). 10 000 appels ~86,3 ms cumulés de releaseSources,
  +4,47 Mo retenus (+17,97 Mo avant GC), avec entrées/événements d'érosion et
  historiques supplémentaires inclus dans le second bilan mémoire. Pas un benchmark
  Android ni une mesure du maximum transitoire ; pas de comparaison CPU isolée au
  moteur précédent. Croissance linéaire persistante sans compactage.
- Aucun transfert physique ni tolérance modifié. Les limites d'arrondi Number,
  les anciennes omissions du journal et C6 ne sont pas réparées par cette mission.
- Rapports générés restaurés ; cinq fichiers de mission modifiés ; aucun commit/push.


### Validation et publication M11F-2

Correction C5 validée par l’utilisateur sur la base du rapport. Publication d’un
commit unique autorisée après relecture du périmètre (cinq fichiers), relance des
suites C5/C1–C4/checkpoints/M10A/M11A et historiques, restauration du rapport généré
et contrôle Git. Le HEAD de départ doit rester
`bc97febeb9b633e652d979183a0f99b336f388e2`. C6 reste ouverte ; tolérances, legacy,
transferts physiques C1–C4 et format checkpoint V1 inchangés.


## GEO-02R / M11G-2 — Validation stricte N1/N2

Statut : M11G-2 validée par l’utilisateur ; publication autorisée après vérifications finales.
Base : `ef5a54dc94b58332288a5cf377bedde9ea19661b`.
Agent : Codex. Anomalies : C6, N1 et N2 de M11G-1.

### Plan avant modification

Renforcer uniquement les validateurs des stocks, budgets et agrégats, puis
l'entrée/sortie numérique et les tableaux hydrologiques. Réutiliser ces validations
aux frontières checkpoint V1 sans changer son encodage. Ajouter les scénarios
stricts dans le harnais M11A existant, avec oracle binaire indépendant.
Protégés : algorithmes physiques et mutations N3–N7, C1–C5, tolérances, gameplay,
legacy, interface et schéma checkpoint V1. Refuser sans réparation les états non
finis ; préserver les sous-normaux et les compensations C2 signées.
Critères : N1/N2 désormais rejetés, capture/restauration transactionnelle refusées,
états valides inchangés. Tests : ciblés N1/N2, C1–C5, checkpoints, M10A, M11A,
npm run check, diff propre et restauration du rapport généré.


### Résultats M11G-2

- Validation numérique commune des agrégats (sans état, seuil ni mutation).
  Ajout de StrataStore.validate() : stocks individuels et volumes/masses dérivés ;
  renforcement géologie, registres sédimentaire/transport, sources et inventaire M6.
- Hydrologie : contrôles Float32 après conversion, altitudes remplies, poids et
  somme avant normalisation, validation de sortie ; tableaux actifs typés de
  longueur exacte, valeurs et résumés finis. Formules physiques inchangées.
- N1 : 6/6 ; N2 : 5/5, soit 11 scénarios ajoutés au harnais M11A existant.
  Cinq métriques vérifiées par oracle BigInt ; sous-normaux, zéro signé et
  compensation C2 négative légitime conservés. Validation sans réparation.
- Rejet à la capture et après désérialisation de stocks/budgets invalides,
  hydrologie NaN/Infinity et agrégats infinis de sources individuellement finies.
  SHA recalculé après corruption ; codes d'erreur vérifiés et état vivant inchangé.
- C1 8/8, C2 7/7, C3 9/9, C4 15/15, C5 13/13 ; checkpoints 17/17 ; M10A 4/4 ;
  M11A 50 conformes (strict/reproduction), aucun XFAIL/XPASS ; historiques 93/93.
- Le format et le décodeur checkpoint V1 restent inchangés. Certains anciens
  checkpoints invalides auparavant acceptés sont désormais refusés ; aucune
  réparation implicite. C6 reste ouverte au-delà de N1/N2, validation humaine attendue.
- Mesure indicative Node, comparaison aux méthodes du HEAD (mêmes données) :
  validation géologique de 10 000 strates ~1,79 → 8,75 ms ; hydrologie 32²
  ~1,03 → 4,88 ms. Deltas de tas avant GC après 20 validations géologiques :
  ~2,54 → 3,65 Mo ; après 100 validations hydrologiques : ~0,27 → 1,71 Mo.
  Deltas retenus après GC ~51 Ko / ~15 Ko pour les nouveaux validateurs, bruit
  runtime inclus. Pas une mesure du pic mémoire ni un profil Android. Mesures
  hydrologiques faites pendant d'autres tests ; aucune conclusion comparative
  sur le temps complet de simulation n'est avancée.
- Coût linéaire supplémentaire par validation, sans stockage persistant nouveau.
  Les listes de diagnostics peuvent croître avec le nombre de champs invalides.
- Limites préservées : N3–N7, arithmétique Float64 et sous-débordements des calculs,
  validation sémantique générale et anciennes omissions d'événements non corrigés.
- Rapport généré restauré avant livraison ; diff propre ; aucun commit ni push.


### Validation et publication M11G-2

Validation humaine acquise sur la base du rapport. Publication d’un commit unique
autorisée après contrôle des douze fichiers et relance des suites N1/N2, C1–C5,
checkpoints M4, M10A, M11A et historiques. Les validations complètes restent aux
frontières de calcul/validation/checkpoint, hors des transferts élémentaires.
Base imposée : `ef5a54dc94b58332288a5cf377bedde9ea19661b`. N3–N7 restent hors
correction, format checkpoint V1 et algorithmes physiques inchangés.

## GEO-02R / M11G-3 — Sécurisation locale N4/N6

Base : fb7bd1fc5244a8902f44052678996d52a85babac. Plan : prévalidation locale
constante des sommes et produits, géométries et identifiants métier ; aucun scan
complet par transfert, aucune transaction générale N3/N7. Préserver les marqueurs
sans matière et les reliquats C4, le format V1 et les tolérances. Tests stricts N4/N6,
N1/N2 et toutes les suites C1–C5, checkpoints, M10A, M11A et historiques.
Aucun commit/push avant validation humaine.

Résultat M11G-3 : prévalidation locale des sommes/produits et géométries, calcul
avant écriture pour les deux classes d'or, sources et compteurs du dépôt ; rollback
du pool/journal du dépôt (croissance/réutilisation incluses). Aucun nouveau champ
persistant, aucun scan complet ajouté aux transferts élémentaires. Les dépôts
conservent le parcours de colonne nécessaire à leur surface. N3/N5/N7 hors refonte.
Tests : N4 4/4, N6 3/3, N1 6/6, N2 5/5 ; C1 8/8, C2 7/7, C3 9/9, C4 15/15,
C5 13/13 ; M11A 57 scénarios, checkpoints 17/17, M10A 4/4, historiques 93/93.
Les fixtures invalides C1/C2/N1/C4/checkpoint utilisent une corruption explicite
après création valide : assertions conservées, refus précoce testé séparément.
Mesure indicative Node (100 000 appels) : adjustGold ~57,8 ms, addGold ~15,8 ms,
addSource ~71,9 ms ; tas retenu après GC ~86/23/11 Ko, bruit runtime inclus.
Pas de comparaison isolée avant/après, ni de mesure Android/pic mémoire. Coût
local constant pour les ajouts ; rollback du dépôt stocke une ligne et des
références de tableaux, pas une copie profonde des stocks/historiques.
Format V1 inchangé ; anciens états incohérents refusables, sans réparation.
Aucun commit/push ; arrêt pour validation humaine après restauration du rapport.


### Validation et publication M11G-3

Validation humaine acquise sur la base du rapport. Publication d’un commit unique
autorisée après contrôle des 14 fichiers de mission, des refus sans mutation,
des marqueurs/sous-normaux/reliquats C4, du rollback local (croissance et réutilisation)
et relance de N1/N2/N4/N6, C1–C5, checkpoints, M10A, M11A strict et historiques.
Base imposée : `fb7bd1fc5244a8902f44052678996d52a85babac`. Aucun scan complet
ajouté par transfert élémentaire ; N3/N5/N7 restent hors refonte. Tolérances,
legacy, gameplay, interface et format checkpoint V1 inchangés.

## GEO-02R / M11G-4 — Atomicité, événements et options

Base : ee7bd2210b6c2ace60200fc827500121623f04cf. Plan avant modification :
rollback de période M3 (stocks, budgets, journal, historiques hydrologiques et M3),
rollback local dépôt/substratum/concentration ; refus des options avant mutation ;
validation événementielle avant insertion et aux frontières checkpoint. Aucun
gestionnaire transactionnel général. Le coordinateur conserve son protocole dirty.
Protégés : tolérances, algorithmes physiques C1–C5, legacy, gameplay, interface,
encodage V1. Tests : injections avant/après écriture, comparaison intégrale et
oracle cinq métriques, reprise, N1–N7, C1–C5, M10A, checkpoints et historiques.
Aucun commit ni push avant validation humaine.

### Résultat M11G-4

Protections réalisées selon le plan : rollback de période M3, rollback local
dépôt/substratum/concentration, prévalidation des options, validation événementielle
et contrôle des contributions à la restauration. Aucun nouvel état physique
persistant ni changement du format V1. Anciennes fixtures synthétiques adaptées
aux références/type d'événement désormais requis (M10A, M11A, C4, checkpoints) ;
assertions et tolérances conservées.

Validation : N3 3/3, N5 4/4, N7 3/3 ; N1 6/6, N2 5/5, N4 4/4, N6 3/3 ;
C1 8/8, C2 7/7, C3 9/9, C4 15/15, C5 13/13 ; checkpoints 17/17, M10A 4/4,
M11A strict 67 scénarios, historiques 93/93. Aucun XFAIL ni XPASS. Rollbacks :
état intégral identique et résidus binaires des cinq métriques nuls dans les cas
exécutés. Résidus C2 inchangés (maximum volume ~6,46e-14 m³, stock source
~1,10e-13 g, crédit ~2e-15 g, partitions ~6,94e-17 g) ; C3 stock/rapport 0 g.

Mesures Node indicatives, sans comparaison avant/après ni profil Android :
période M3 à baseDepth=0, tailles 32²/64² : ~10,6/28,8 ms ; copies de stocks
120/180 Kio. 10 000 ajouts de marqueurs événementiels : ~44,5 ms. La mesure
arrayBuffers ponctuelle est perturbée par le GC (delta négatif possible), donc
pas de revendication de pic RSS mesuré. La formule de copie est documentée
dans le contrat V1 ; le coût croît avec les capacités cumulées, à évaluer Android.

Périmètre : 16 fichiers (9 sources, 4 tests, 3 documents). Rapport généré restauré,
aucun fichier temporaire livré. Aucun commit ni push. Arrêt pour validation humaine.

### Validation et publication M11G-4

Validation humaine acquise sur la base du rapport. Publication d’un commit unique
autorisée après vérification des 16 fichiers, des rollbacks complets, du maintien
du coordinateur dirty après exception et de la continuation déterministe après
restauration. Relance requise : N1–N7, C1–C5, checkpoints M4, M10A, M11A strict
et historiques ; contrôle du diff et restauration du rapport généré.
Base imposée : `ee7bd2210b6c2ace60200fc827500121623f04cf`. Contrat C5, tolérances,
formules physiques, legacy, interface et format checkpoint V1 préservés.

## GEO-02R / M11H-1 — Cohérence des flux M3 aux checkpoints

Base : 4c42dd1b263891c18aec40be428616a1ebca9d3f. Plan : extraire une validation
ciblée des flux cumulatifs, réutilisée par M3 et le checkpoint aux quatre frontières.
Comparer volumes, masse historique, masse du substratum et deux classes d'or ;
contrôler les références finies sans recompter les paquets M4. Tester corruption
et restauration atomique, puis toutes les régressions et mesurer le surcoût Node.
Protégés : F2/F3, physique, tolérances, legacy, interface et format V1.
Aucun commit ni push avant validation humaine.

État intermédiaire M11H-1 : validation extraite et raccordée ; 3 tests F1 ajoutés
au harnais checkpoint, chacun aux 4 frontières, capture/corruption re-signée/
restauration atomique/continuation. F1 détectée, mais adaptation des fixtures
externes non achevée : checkpoints 16/20, C4 9/15. M11A strict 67/67,
M10A 4/4, historiques 93/93. Cette version n'est pas prête pour validation
ni publication. Aucun changement de tolérance, de physique ou de format V1.

## GEO-02R / M11H-1B — Réparation des fixtures F1

Base : `5092fd0e3b11b41b74ab081260ad2940afae6a6a`. Les fixtures
`tests/checkpoint-m4.js` et `tests/regression-c4.js` ont été adaptées pour
restituer des budgets, historiques et métriques cohérents avec la validation F1.
Commit publié pour audit : `bfc92b539ed210db28f75ebf7123025e82ec0fe1`
(`GEO-02R M11H-1B - Réparation des fixtures F1`). Aucun validateur, aucune
tolérance et aucun fichier source modifié. Validation : checkpoints 20/20,
C4 15/15, F1 3/3, M11A 67/67, M10A 4/4, historiques 93/93.

Cet état a été refusé par l'audit M11H-2 : certaines fixtures fabriquaient leurs
références (masse historique issue du matériau contrôlé, incréments artificiels
de `sourceReleased`, remplacement de propriétés). Il n'a pas été fusionné.

## GEO-02R / M11H-1C — Fixtures physiques après audit H2

Base : `bfc92b539ed210db28f75ebf7123025e82ec0fe1`, branche `work/m11h-1`.
Aucun commit, push, merge ou PR. Aucun fichier de `src/`, validateur F1,
formule physique, tolérance, format checkpoint V1, gameplay ou legacy modifié.
F2/F3 restent hors périmètre.

### Inventaire et corrections

- **Intégration checkpoint** : `record()` et `creditM3()` fabriquaient
  l'historique M3 depuis `material.mass`. Ils sont supprimés. Les fixtures
  utilisent maintenant `ErosionState.erodePeriod()` sur des strates réelles :
  dépôt GRAVEL puis érosion complète, ou strate mince enterrée entre deux
  donneurs pour les subnormaux. L'historique, les budgets et le registre
  proviennent de l'opération M3.
- **Or primaire** : plus aucun incrément manuel de `sourceReleasedFine` ou
  `sourceReleasedCoarse`. Le scénario C2 crée une source réelle et effectue deux
  `GoldCycleState.releaseSources()` sur deux érosions réelles de bedrock
  (volumes `1e12` puis `1,53` m³, support source `2e12`) ; événements,
  contributions, budgets, stock restant et compensation sont cohérents.
- **Propriétés** : les productions physiques conservent origine sédiment,
  lithologie GRAVEL, granulométrie GRAVEL, volume apparent, volume solide,
  masse (volume solide × 2650) et or fin/grossier. Aucun remplacement gravier
  → roche. Aucun critère `TOLERANCE.volume` ne décide de la représentabilité.
- **H2-01** : régression négative ajoutée. Un fragment `solidVolume = 1e-10 m³`
  avec `mass = 100 kg` (masse physique attendue `2,65e-7 kg`) et sans production
  M3 est injecté. L'historique M3 reste inchangé et `captureCheckpoint()` le
  refuse avec `ConservationMismatch`.
- **Séparation unitaire/intégration** : les cas subnormaux et les frontières
  M4 qui ne peuvent pas être produits par M3 sont explicitement marqués
  « unitaire synthétique » dans `tests/regression-c4.js` et ne créent aucun
  checkpoint. Les cas d'intégration utilisent uniquement des états physiques.
- **C4** : production M3 réelle pour les fragments représentables (cellule de
  `5e-5 m²` pour que `1e-10 m³` reste une strate érodable), recalcul du baseline
  M4 après production pré-M4, dépôt multi-reçus accepté et vérifié sans second
  crédit, chaîne M3→M6→M4 reconstruite avec `initialAlluvial` et baseline
  dérivés de la géologie.

### Couverture et limites

- Checkpoints M4 : **21/21** (20 scénarios existants + régression négative H2-01).
- C4 : **16/16** (15 existants + un scénario physique de routage bloqué ;
  quatre scénarios — frontières des seuils, dépôt impossible, dépôt réel
  sous-normal et dépôt partiel — déplacés en tests unitaires explicites).
- F1 : 3/3 aux quatre frontières. M11A strict : 67/67. M10A : 4/4.
  `npm run check` : 93/93. `git diff --check` : propre.
- Limite subnormale : une production M3 physique comporte des donneurs et
  incrémente les budgets de dépôt ; l'incrément subnormal peut alors ne plus être
  représentable dans ces budgets. Les tests « dépôt impossible » et « dépôt réel
  sous-normal » restent donc unitaires et synthétiques, sans historique M3.
- Limite de seuils : les valeurs exactes `TOLERANCE.volume/mass/gold` avec
  volumes incohérents ne sont pas physiquement produisibles ; leur couverture
  reste unitaire et explicite.
- Le scénario C2 utilise une géométrie et un support source importants mais
  finis, uniquement pour provoquer une compensation négative réelle ; aucune
  donnée de validation n'est recalculée depuis le matériau contrôlé.
- Rapports générés restaurés ; aucun fichier temporaire livré. Arrêt pour
  validation humaine ; F1 n'est pas encore validée scientifiquement.

## GEO-02R / M11H-4 — Pérennisation des régressions C4

Base : `5116d72cab68a298a724ac41a2bf9ffc790cfdb6`, branche `work/m11h-1`.
Aucun commit, push, merge ou PR. Aucun fichier `src/`, validateur, formule
physique, tolérance, format checkpoint V1, gameplay ou legacy modifié.
Objectif : transformer en tests permanents les scénarios indépendants validés
pendant l'audit M11H-3.

### Tests ajoutés à `tests/regression-c4.js`

- **Fragments réels** : une fixture physique produit par M3 trois fragments
  issus de strates réelles d'épaisseur `Number.MIN_VALUE`, `10^-320` et
  `10^-11 m`, enterrées entre des donneurs érodés. Les volumes, masses, ors et
  propriétés sont relus depuis les enregistrements M3, sans historique fabriqué.
- **Routage, checkpoint et continuation** : les fragments sont routés par M4,
  puis capturés/restaurés. La continuation est vérifiée sur deux périodes
  supplémentaires, avec conservation binaire exacte des cinq métriques à chaque
  étape.
- **Dépôt partiel physique** : une strate GRAVEL réelle de volume `1 m³` est
  déposée puis érodée. Avec `referenceThickness=0,001` et `maxTravelSteps=1`,
  le dépôt M4 vaut exactement `0,9236324676318529 m³` et le reliquat
  `0,07636753236814708 m³`. Le test vérifie aussi que la fraction déposée est
  `1 - capacité` calculée depuis la géométrie et les options, au lieu de
  seulement forcer la constante.
- **Oracle binaire** : `inventory()`/`assertInventory()` recomptent les cinq
  métriques avec des unités binaires exactes depuis les strates, le transport,
  les sédiments non traités et les sources ; aucune référence n'est lue dans les
  budgets ou l'historique M3.
- **Reliquats subnormaux** : après restauration, les paquets issus des strates
  `Number.MIN_VALUE` et `10^-320` restent accessibles avec leur reliquat exact ;
  le fragment `10^-11 m` est déposé. La conservation par paquet est contrôlée
  métrique par métrique.
- **Deux périodes** : capture/restauration et continuation sont répétées après
  chaque période, sans rejeu ni double traitement.

### Validation

- C4 : **18/18** (16 scénarios existants + 2 nouveaux scénarios permanents).
- Checkpoints M4 : 21/21. M11A strict : 67/67. M10A : 4/4.
- `npm run check` : 93/93. `git diff --check` : propre.
- Rapport `audit/audit-report.json` restauré après génération.

### Limites

- Les valeurs exactes du dépôt partiel dépendent de la géométrie `area=16`,
  de la topologie fermée et des options M4 indiquées ; elles sont vérifiées par
  la capacité calculée, pas imposées indépendamment de la fixture.
- Les reliquats subnormaux sont vérifiés au niveau du registre de transport
  après restauration ; aucune nouvelle sémantique de dépôt subnormal n'est
  introduite.
- F1 n'est pas validée scientifiquement par cette mission ; elle pérennise
  uniquement des régressions C4. Aucun commit ni push.


## GEO-02R / M11I-1 — Traçabilité GOLD_RELEASE F2

Base : `f0b1da32fb6bea962c3406b3e399985a5f834e1f`, branche `work/m11i-1`.
Agent : Codex. Statut : implémentation et validation locale, sans commit ni push.

### Plan et périmètre

Rapprocher journal, historique des appels M6, registre primaire et stocks sources.
Extraire une validation ciblée réutilisée par `GoldCycleState.validate()` ; le
checkpoint la reçoit par son appel existant à ce validateur, sans double scan
supplémentaire ni modification de la sérialisation. Ajouter les régressions au
harnais M11A existant. Préserver les transferts physiques, les tolérances, les
compensations C2, le rollback C5, le legacy, le gameplay et le format V1.
F1 reste clôturée dans son périmètre ; F3 n'est pas traitée.

### Contrat de validation

- Chaque GOLD_RELEASE appartient à un seul appel M6, avec période et plage
  `[fromIndex,toIndex)` cohérentes. Les appels d'une même période et les plages
  vides restent légitimes ; les plages traitées ne se chevauchent pas.
- Un appel positif porte exactement un événement ; un appel sans transfert
  n'en porte aucun. Un événement orphelin, manquant ou partagé est refusé.
- Une contribution moderne correspond exactement aux deux crédits d'un
  enregistrement primaire, à son index et à sa provenance. Un index ne peut
  apparaître dans plusieurs événements. Aucun seuil d'existence ou d'unicité.
- Les résumés par appel, le cumul `primary` et les budgets sont recalculés dans
  leurs ordres respectifs d'addition Number : contributions pour les budgets,
  résumés d'appels pour `primary`. Ils ne sont pas comparés exactement entre eux
  lorsque leurs regroupements diffèrent.
- Les crédits primaires sont sommés exactement en unités binaires par source.
  Le rapprochement avec les stocks sources utilise la tolérance aurifère
  existante et une enveloppe arithmétique explicite : une ULP par débit représenté,
  plus les ULP des trois références initial/remaining/released. Cette borne
  conservative couvre les soustractions arrondies ; elle n'assouplit jamais les
  égalités individuelles, la couverture, ni l'unicité des contributions.
  L'existence d'un crédit et d'un stock `released` positif est vérifiée sans seuil.
- La concentration peut avancer `currentPeriod` sans changer le dernier appel
  de libération. Elle ne doit pas être confondue avec une libération manquante.

### Compatibilité historique et limites

`validateReleaseTrace()` et `validate().releaseTrace` exposent `ok`, `complete`,
`reducedEventIds` et `issues`. La politique M11I-1 d'acceptation réduite d'un
événement sans `contributions` est remplacée par M11I-2 : un tel événement est
désormais refusé (`missingContributions`). Un champ présent mais vide/invalide
reste refusé et n'est pas assimilé à un ancien événement.

Un appel positif sans événement est désormais refusé, y compris une éventuelle
omission pré-C5 : V1 ne permet pas de la distinguer d'une suppression récente.
V1 ne permet pas non plus de dater la suppression du champ `contributions` ;
M11I-2 refuse donc cette validation réduite sur le chemin normal. Le format
binaire et les anciens champs ne changent pas.

La cohérence est croisée entre références persistées, pas authentifiée contre
une falsification coordonnée. M3 initialise l'or primaire à zéro, M6 le crédite
une fois et M4 conserve le registre ; cette propriété fonde l'égalité individuelle.
Les débits sources avant/après chaque transfert ne sont pas tous persistés :
le rapprochement des stocks reste un bilan numérique borné, pas une reconstruction
indépendante de chaque opération passée. La compensation volumétrique C2 n'est
ni ajoutée à l'or ni soumise à une règle universelle de positivité.

### Tests prévus et suivi

Régressions F2 : cinq corruptions aux quatre frontières, capture et restauration
avec SHA recalculé, refus sans mutation, cinq métriques indépendantes, quantités
nulles/sous-seuil/subnormales, classes séparées, magnitudes, sources multiples,
appels vides/répétés, compensation signée, compatibilité historique et rollback.
Suites requises : M11A strict, checkpoints M4, C4, M10A, `npm run check`,
`git diff --check` ; rapport généré à restaurer.

Premier passage historique : 88/93, cinq faux refus des scénarios de concentration
à cause d'une hypothèse trop stricte sur `currentPeriod`. Correction du validateur
pour respecter la sémantique existante ; aucune fixture ni assertion historique
modifiée.

### Résultats finaux et coûts

- F2 : 13/13 scénarios stricts enregistrés dans M11A ; les cinq corruptions
  principales sont chacune exécutées aux quatre frontières (20 captures refusées,
  20 restaurations refusées avec SHA recalculé). Le décodage des captures corrompues
  réussit avant le refus sémantique. État vivant intégral et cinq métriques inchangés.
- M11A strict : 80/80, dont C1 8/8, C2 7/7, C3 9/9, C5 13/13 et N1–N7.
- Checkpoints M4 : 21/21 ; C4 : 18/18 ; M10A : 4/4 ; historiques : 93/93.
- Aucun test historique ni fixture existante affaibli ou réparé artificiellement.
- Cas d'ordre Number : budget fin `1e16`, cumul par appels `1e16+2`, contributions
  et crédits égaux exactement selon l'oracle binaire ; état accepté et restauré.
- `git diff --check` propre ; rapport généré restauré. Aucun commit ni push.

Mesures indicatives Node 24.22.1, carte 2×2, production réelle M3/M6, moyenne de
20 validations ciblées après échauffement : 3/300/3000 fragments et 6/600/6000
événements donnent respectivement 0,065/1,52/10,29 ms par validation. Croissance
observée du tas avant GC sur les 20 appels : environ 0,59/2,92/5,39 Mo ; ce n'est
pas une mesure du pic. Les écarts retenus après GC sont bruités (environ +43 Ko,
+116 Ko, -4 Ko). Aucun état persistant ajouté. Coût de parcours O(événements +
appels + fragments traités + sources), allocations temporaires linéaires et
calculs BigInt limités aux validations. Mesures Android et grandes cartes non
réalisées ; des checkpoints fréquents sur un historique long resteront coûteux.

Livraison : six fichiers de mission (deux sources, deux tests, deux documents).
Correction F2 soumise à validation humaine ; aucune fusion ni publication.

## GEO-02R / M11I-2 — Fermeture du contournement `complete:false`

Base : `6276ff5de3b26f5c2d1e6177443cad8b8af192d9`, branche `work/m11i-1`.
Aucun commit, push, merge ou PR. Aucun transfert physique, tolérance générale,
format checkpoint V1, gameplay ni legacy modifié. F3 reste hors périmètre.

### Politique de validation

- Tout événement `GOLD_RELEASE` présent doit porter des `contributions`
  vérifiables. Le champ absent produit désormais l'issue
  `missingContributions` : `validateReleaseTrace().ok` et
  `GoldCycleState.validate().ok` sont faux, et capture/restauration refusent.
- `complete:false` et `reducedEventIds` restent exposés comme diagnostic, mais
  ne constituent plus un mode d'acceptation. Aucun marqueur legacy n'est créé.
- Un champ `contributions` présent mais vide ou invalide reste refusé par les
  contrôles existants (`payload`/structure).
- Les appels M6 sans transfert restent légitimes : aucun événement n'est exigé.
- Les compensations C2 signées, les quantités nulles/subnormales, les classes
  d'or séparées et les appels multi-sources restent couverts sans modification.

### Régressions ajoutées

- `F2-sans-contributions` : suppression sur un événement moderne, aux quatre
  frontières, validation live et capture re-signée avec SHA recalculé ; refus
  sans mutation du holder.
- `F2-contributions-vides` : tableau vide refusé en validation et en restauration.
- `F2-réaffectation` : suppression des contributions puis redistribution de l'or
  entre deux crédits primaires de même cellule ; validation et capture refusées.
- `F2-sans-transfert` : appels M6 vides acceptés, quantités subnormales valides.
- Les cinq corruptions initiales F2 et les scénarios appels/périodes/sources/C2
  restent exécutés sans affaiblissement d'assertion.

### Compatibilité historique

V1 ne contient aucun marqueur permettant de distinguer un événement réellement
antérieur à C5 d'un événement moderne dont les contributions ont été supprimées.
La politique normale refuse donc tout `GOLD_RELEASE` sans contributions,
y compris dans un checkpoint ancien. Les fixtures qui simulaient une
compatibilité par suppression (`F2-ancien`, bloc legacy de `C5-checkpoints`)
ont été requalifiées en tests de refus ; aucun état historique réel n'est
présent dans le dépôt pour démontrer une rétrocompatibilité. Une migration
legacy explicite serait nécessaire pour lire d'éventuels checkpoints externes
antérieurs, mais elle n'est ni créée ni revendiquée ici.

### Validation

- F2 : **16/16** (13 existants + 3 nouvelles régressions ; `F2-sans-contributions`
  remplace l'ancienne attente d'acceptation réduite).
- M11A strict : **83/83**. Checkpoints M4 : **21/21**. C4 : **18/18**.
  M10A : **4/4**. `npm run check` : **93/93**.
- `git diff --check` : propre. Rapport généré restauré.

### Limites

- La suppression coordonnée de toutes les références persistées reste
  indiscernable d'un historique cohérent ; la validation croise les références,
  elle ne les authentifie pas.
- Le rapprochement des stocks source conserve sa tolérance numérique bornée.
- Les checkpoints V1 historiques sans contributions sont désormais refusés ;
  aucune rétrocompatibilité complète n'est revendiquée.
- F2 n'est pas déclarée validée définitivement sans validation humaine ; F3
  n'est pas commencée.

## GEO-02R / F3 — Réparation du benchmark checkpoint M4

Branche : `work/geo02r-f3`, base `219be538f3fc1ea93d4c625f585439811aa274c8`.
Aucun commit, push, merge ou PR. Aucune modification de la physique, des
tolérances, du format checkpoint V1, du gameplay ni du legacy.

### Cause

`tools/benchmark-checkpoint-m4.js` construisait un événement `EROSION` réduit à
`type/period/cell`, puis injectait directement les fragments dans
`SedimentLedger`. Les validateurs stricts de M11G-4 exigent désormais
`removedThickness`, `removedBulkVolume`, `removedSolidVolume`, `removedGoldFine`
et `removedGoldCoarse`. Après correction de l'événement, l'injection directe
serait également incompatible avec le contrôle F1 des flux M3 (budgets et
historique absents).

### Correction

La fixture est désormais une opération M3 réelle : `count` strates GRAVEL de
`2e-6 m` sont déposées puis érodées en une période réelle. Le registre, les
événements, les budgets et l'historique proviennent de cette opération ; aucun
événement ni enregistrement sédimentaire n'est écrit à la main. Une assertion
vérifie que le nombre de fragments produits correspond exactement à `count`.
Le benchmark conserve son rôle d'observation des coûts de capture, sérialisation
et restauration.

### Mesures locales Node/Termux

Environnement Node.js local, processus séparés avec `--expose-gc` ; ces valeurs
ne sont pas des performances Android natives et varient avec le GC et la machine.

- `100` fragments, non ingérés : 277 315 octets ; capture ~46,6 ms,
  sérialisation ~63,7 ms, restauration ~41,4 ms ; pic RSS processus ~61,6 Mo.
- `10` fragments : 194 992 octets ; capture ~17,0 ms, sérialisation ~48,0 ms,
  restauration ~43,6 ms ; pic ~53,8 Mo.
- `1000` fragments : 1 190 880 octets ; capture ~134–361 ms, sérialisation
  ~80–108 ms, restauration ~244–348 ms ; pic typique ~91 Mo, avec un pic maxRSS
  ponctuel aberrant (~978 Mo) attribué à l'environnement de mesure.
- `100` fragments ingérés (`packets`) : 426 780 octets ; capture ~101,1 ms,
  sérialisation ~60,8 ms, restauration ~140,1 ms ; 100 paquets restaurés.
- `1000` fragments ingérés : 2 975 243 octets ; capture ~487 ms, sérialisation
  ~132 ms, restauration ~814 ms ; 1000 paquets restaurés ; pic maxRSS ponctuel
  également observé à ~978 Mo.

### Validation

F2 ciblée 16/16 ; M11A strict 83/83 ; checkpoints M4 21/21 ; C4 18/18 ;
M10A 4/4 ; `npm run check` 93/93 ; `git diff --check` propre. Rapport généré
restauré.

### Limites

- Le checkpoint contient maintenant les événements DEPOSIT/EROSION cohérents de
  la fixture physique, donc les octets et temps incluent ce surcoût ; les valeurs
  absolues ne sont pas comparables aux mesures de l'ancienne fixture invalide.
- Le pic maxRSS de ~978 Mo observé par intermittence à 1000 fragments/paquets
  n'est pas reproductible de façon stable et n'est pas interprété comme un coût
  physique garanti ; Android natif non mesuré.
- Aucune modification du moteur ni des validateurs n'a été nécessaire.

## GRM-GAME-01A — Noyau GameSession et GameLedger

Branche : `work/grm-game-01a`, base `b5616f7828c2cdd001ab965fb8870da25f7516f9`.
Aucun commit, push, merge ou PR. Aucun branchement V2, aucune modification des
moteurs legacy/V2, aucune interface, aucune économie et aucune simulation de
machine.

### Périmètre réalisé

- `src/game/constants.js` : métriques, stocks industriels, routes autorisées,
  commandes futures réservées, versions de snapshot.
- `src/game/errors.js` : erreurs typées du domaine.
- `src/game/ledger.js` : `GameLedger` avec stocks extraits uniquement, transferts
  exacts, conservation binaire, validation et snapshots JSON.
- `src/game/session.js` : `GameSession` avec graine, ticks fixes, commandes
  déterministes, snapshots et restauration atomique.
- `src/game/index.js` : exports publics.
- `tests/regression-game.js` : 10 scénarios ciblés.
- `package.json` : script `test:regression:game`, non ajouté à `npm run check`.

Le sol géologique n'est jamais un stock du ledger. Les stocks initiaux sont des
apports externes déjà extraits, explicitement séparés de V2. Les routes de
transfert actuelles sont `gravel → transit`, `transit → gravel` et
`transit → plantFeed`. Les stocks concentrés/résidus/or récupéré/or vendu sont
modélisés mais aucune opération de lavage, récupération ou vente n'est simulée.

### Commandes et refus

- `transfer` : implémentée, transfert exact des cinq métriques, route et stocks
  validés, aucun crédit implicite.
- `advance` / `advanceTicks` : ticks entiers fixes.
- `extract`, `haul`, `wash`, `sell`, `dispatch`, `process` : refusées avec le
  code `NOT_IMPLEMENTED`.
- Toute commande inconnue est refusée avec `UNKNOWN_COMMAND`.
- Les transferts invalides, non exacts, hors route, avec stock insuffisant ou
  produisant `solidVolume > bulkVolume` sont refusés sans mutation.

### Validation

- `npm run test:regression:game` : **10/10**.
- `npm run check` : **93/93**.
- `git diff --check` : propre.
- Rapport d'audit généré restauré.

### Limites

- Aucune extraction V2, aucun transport machine, aucun lavage, aucune vente.
- Les stocks concentrés/résidus/or récupéré/or vendu restent des emplacements
  réservés tant que les opérations correspondantes ne sont pas validées.
- Les transferts non représentables exactement en Number sont refusés ; les
  futurs outils devront fractionner ou arrondir explicitement.
- Aucune sauvegarde de partie persistante au-delà du snapshot JSON en mémoire.

## GRM-GAME-01B — Correction après audit Codex

Branche : `work/grm-game-01a`, base `9d1a2c3f0b56ff722418007068fca073385cf82f`.
Aucun commit, push, merge ou PR. Aucune extraction V2, aucun lavage, aucune
vente, aucune machine, aucune UI, aucune économie.

### Corrections

- Les stocks physiques (`gravel`, `transit`, `plantFeed`, `concentrate`,
  `tailings`) sont validés : lorsqu'ils sont non vides, volume apparent,
  volume solide et masse doivent être positifs, `solidVolume <= bulkVolume`, et
  l'or total ne peut dépasser la masse.
- `recoveredGold` et `soldGold` restent des stocks d'or légitimes sans volume
  apparent, volume solide ni masse physique.
- Les transferts de transport sont sans séparation ni enrichissement : les cinq
  métriques déplacées doivent être exactement proportionnelles au stock source,
  vérifié en unités binaires, puis transférées exactement.
- Les routes restent `gravel → transit`, `transit → gravel` et
  `transit → plantFeed`. Les opérations de lavage/concentration/vente restent
  non implémentées.
- `GameLedger.validate()` refuse désormais les agrégats `totals()` ou
  `initialTotals()` non finis, même si chaque stock individuel est fini.
- `GameSession` refuse les ticks au-delà de `Number.MAX_SAFE_INTEGER` sans
  mutation de l'état.
- `tests/regression-game.js` est intégré à `npm run check`.

### Tests ajoutés

- Transport d'or sans gravier refusé.
- Composition de transport artificiellement modifiée refusée.
- Stocks physiques incohérents refusés.
- Exceptions légitimes `recoveredGold`/`soldGold` préservées.
- Agrégats dépassant `Number.MAX_VALUE` refusés.
- Valeurs subnormales valides et snapshots.
- Limites des ticks et restauration invalide atomique.
- Refus atomiques de composition et d'agrégats.

### Validation

- `npm run test:regression:game` : **17/17**.
- `npm run check` : **93/93 historiques + 17/17 gameplay**.
- `git diff --check` : propre.
- Rapport d'audit généré restauré.

### Limites

- Aucune densité lithologique n'est vérifiée dans le ledger ; seule la
  cohérence générique volume/masse/or est contrôlée.
- Les stocks sont supposés homogènes pour un transfert partiel : la
  composition transférée doit être exactement proportionnelle au stock source.
- Les stocks d'or récupéré/vendu ne sont pas transférables dans cette mission ;
  leurs routes de vente/lavage restent à définir avec les opérations futures.
- Aucune extraction, machine, laverie, vente ou économie n'est implémentée.

## GRM-GAME-01C — Correction des unités physiques

Branche : `work/grm-game-01a`, base `2621c3204a29b4167b25810b35c78a1f6ab3166c`.
Aucun commit, push, merge ou PR. Correction locale du ledger gameplay.

### Correction

- Unités explicites : `bulkVolume`/`solidVolume` en m³, `mass` en kg,
  `goldFine`/`goldCoarse` en g.
- Le contrôle `goldAboveMass` ne compare plus des grammes à des kilogrammes.
  Il compare, en unités binaires exactes, l'or total en grammes à
  `mass × 1000` grammes.
- Aucune conversion flottante intermédiaire, aucune tolérance, aucune perte des
  valeurs subnormales ; l'égalité exacte reste stricte.
- Les exceptions `recoveredGold`/`soldGold` sont préservées.
- La conservation et la proportionnalité exacte des transports sont inchangées.

### Tests ajoutés

- Fragment V2 valide : `0,001 m³` apparent, `0,001 m³` solide, `2,65 kg`,
  `5 g` d'or fin accepté.
- Masse d'or dépassant réellement la masse totale refusée.
- Or fin + grossier combiné, égalité exacte et dépassement.
- Valeurs subnormales acceptées/refusées à la frontière exacte.
- Snapshot/restauration.
- Transport proportionnel d'un fragment V2 conservant les cinq métriques.

### Validation

- `npm run test:regression:game` : **21/21**.
- `npm run check` : **93/93 historiques + 21/21 gameplay**.
- `git diff --check` : propre.
- Rapport d'audit généré restauré.

### Limites

- La comparaison exacte en unités binaires peut refuser une égalité décimale non
  représentable exactement, par exemple `2,65 kg` face à `2650 g` ; aucune
  tolérance n'est ajoutée pour masquer cet arrondi de représentation.
- Le lien masse/volume solide reste volontairement non contrôlé faute de
  densité lithologique dans le ledger.
- Aucune extraction, machine, laverie, vente ou économie n'est implémentée.

## GRM-GAME-02B — Atomicité de l'extraction géologique V2

Branche : `work/grm-game-01a`, base `fe6187ebf536e2fe17b8ee356c491412b0b3ba23`.
Aucun commit, push, merge ou PR. Modification localisée à
`GeologyState.extractMaterial()` et aux tests.

### Correction

- Avant toute mutation, capture de la chaîne de strates de la cellule
  (`thickness`, `goldFine`, `goldCoarse`), de `top`, `count`, `freeTop`, de la
  surface, de la période courante, du budget `sample`, de la longueur du
  journal et de son prochain identifiant.
- Toute exception — dans `strata.extract`, `events.add`, le rafraîchissement de
  surface ou la mise à jour des budgets — restaure l'ensemble de ces états et
  supprime les événements éventuellement ajoutés.
- Aucun événement, budget ou identifiant partiel n'est conservé après un échec.
- Aucune physique, tolérance, unité, provenance ou règle de conservation n'est
  modifiée.

### Tests ajoutés

- Exception avant et après l'ajout de l'événement SAMPLE.
- Exception après le rafraîchissement réel de la surface.
- Exception pendant la mise à jour du budget `sample`, après incrémentation du
  compteur.
- Comparaison intégrale des strates, allocations, journal, budget, surface et
  période avant/après échec.
- Extraction réussie après rollback, identique à une exécution de référence.
- Conservation des volumes, masses et classes d'or après reprise.

### Validation

- Tests historiques : **96/96** (93 + 3 régressions atomiques).
- Tests gameplay : **21/21**.
- `npm run check` : **96/96 historiques + 21/21 gameplay**.
- M11A strict : 83/83. Checkpoints M4 : 21/21. C4 : 18/18. M10A : 4/4.
- `git diff --check` : propre. Rapport d'audit généré restauré.

### Risque résiduel

`ProspectionService.extractSample()` effectue l'extraction géologique puis
ajoute l'échantillon au `SampleLedger`. Si cette seconde étape échoue, la
géologie reste extraite sans enregistrement d'échantillon correspondant. Cette
transaction conjointe n'est pas refactorée dans cette mission ; elle reste
documentée dans `docs/V2-PROSPECTION-M8B.md`.

## GRM-GAME-02C — Lots de matériaux extraits

Branche : `work/grm-game-01a`, base `d25e46b7edfced49104fc068177745b5d83cf9da`.
Aucun commit, push, merge ou PR. Aucune extraction géologique déclenchée.

### Architecture

- `GameLotLedger` conserve des lots physiques identifiés, localisés et
  traçables. Chaque lot porte les cinq métriques et une provenance
  `cell`/`stratum` avec champs optionnels (`eventId`, `period`, etc.).
- `GameLedger` reste le registre agrégé et conserve son invariant de
  conservation. Deux entrées contrôlées ont été ajoutées :
  `creditExtracted()` pour les apports externes déjà extraits et
  `applyLotMovement()` pour les mouvements déjà validés par la couche de lots.
- `creditExtracted()` augmente simultanément le stock courant et la référence
  initiale, avec des additions exactes. `applyLotMovement()` ne contourne pas
  la conservation : il vérifie les routes, les stocks physiques, l'exactitude
  et les agrégats finis.
- Un transfert complet conserve l'identifiant, la provenance et déplace le lot.
- Un transfert partiel n'est accepté que si la fraction est exacte et
  strictement proportionnelle au lot. Le reliquat conserve l'identifiant source ;
  la partie déplacée reçoit un nouvel identifiant et `parentLotId`.
- Les snapshots incluent lots, métriques, provenances, identifiants et
  `nextLotId`. La restauration vérifie que les stocks agrégés correspondent
  exactement à la somme des lots et que les entrées restent comptabilisées.

### Tests

- Deux lots hétérogènes au même emplacement.
- Entrées contrôlées, baseline initiale et identifiants uniques.
- Transfert complet préservant identité et provenance.
- Transfert partiel exact, reliquat et nouveau lot.
- Conservation binaire des cinq métriques.
- Refus atomiques : composition modifiée, fraction non exacte, route interdite,
  identifiant dupliqué, lot inconnu, lot vide, provenance invalide.
- Snapshots/restaurations et restauration incohérente refusée.
- Résultats publics sans `goldFine`/`goldCoarse`.

### Validation

- Tests gameplay : **28/28**.
- Tests historiques : **96/96**.
- `npm run check` : **96/96 + 28/28**.
- M11A strict : 83/83. Checkpoints M4 : 21/21. C4 : 18/18. M10A : 4/4.
- `git diff --check` : propre. Rapport d'audit généré restauré.

### Limites et risques résiduels

- Les lots ne sont pas encore intégrés à `GameSession` ni à une extraction V2.
- L'intégration extraction devra utiliser une entrée contrôlée et une clé
  d'idempotence ; ces mécanismes restent à définir.
- Les ajouts à l'agrégat doivent être exactement représentables ; des valeurs
  extrêmes peuvent être refusées.
- Un transfert partiel suppose un lot homogène et une fraction exacte ; aucune
  séparation minéralurgique n'est simulée.
- Les snapshots de lots contiennent l'or exact et restent des données internes,
  pas une vue joueur.
- Aucun lavage, transport machine, vente ou économie n'est implémenté.

## GRM-GAME-02D1 — Checkpoint V2 après extraction aurifère

Branche : `work/grm-game-01a`, base `4809669779750d6eaceceda295b1029c3596751e`.
Aucun commit, push, merge ou PR. Correction locale du checkpoint M4 V1.

### Cause

Après `extractMaterial()`, l'or prélevé est retiré des strates et cumulé dans
`geology.budgets.sample.removedGoldFine/removedGoldCoarse`. Le checkpoint
appelait `GoldCycleState.validate()` sans ces totaux, donc l'inventaire M6
comptait l'or extrait comme manquant et la capture échouait en
`ConservationMismatch`.

### Correction

- Le checkpoint transmet désormais à `GoldCycleState.validate({ samples })` un
  adaptateur de totaux construit depuis `geology.budgets.sample` (or fin et
  grossier, en grammes).
- `GeologyState.validate()` reste exécuté et vérifie le budget `sample` contre
  les strates et les autres budgets.
- Le format M4 V1, son encodage, son décodage et ses autres validations sont
  inchangés.
- Aucune modification de `GameLedger`, `GameLotLedger`, `GameSession` ou du
  pipeline legacy.

### Tests ajoutés

- Checkpoint avant extraction.
- Checkpoints après extraction sans or, or fin, or grossier et les deux classes.
- Capture/restauration suivie d'une nouvelle extraction.
- Conservation des cinq métriques et égalité des budgets `sample` avec les
  retraits réels.
- Refus des budgets `sample` altérés après extraction.
- Double capture identique après restauration.

### Validation

- Checkpoints M4 : **28/28** (21 existants + 7 extraction).
- Tests historiques : **96/96**. Tests gameplay : **28/28**.
- `npm run check` : **96/96 + 28/28**.
- M11A strict : 83/83. C4 : 18/18. M10A : 4/4.
- `git diff --check` : propre. Rapport d'audit généré restauré.

### Risques résiduels

- Le checkpoint valide les totaux `sample` des budgets géologiques, pas un
  `SampleLedger` de prospection séparé ; une divergence entre ce ledger et les
  budgets reste hors de ce contrôle.
- Le checkpoint ne fournit pas encore l'idempotence, les lots industriels ni le
  snapshot global d'`ExtractionSession`.

## GRM-GAME-02D3 — Agrégats dérivés des lots

Branche : `work/grm-game-01a`, base `d91eabba913cc2494deaa369f362c409a5700d95`.
Aucun commit, push, merge ou PR.

### Correction

- `GameLotLedger` ne crédite plus les lots via l'addition Number exacte de
  `GameLedger.creditExtracted()`. Les lots restent la source des cinq métriques.
- Les agrégats exacts par emplacement sont calculés en unités binaires BigInt.
- La vue `GameLedger` interne est reconstruite depuis les lots ; elle conserve
  son propre contrôle de conservation et son comportement indépendant.
- `totalsExact()` et `initialTotalsExact()` exposent les totaux exacts ;
  `totals()` et `initialTotals()` restent des vues Number.
- Les snapshots stockent les lots, les totaux exacts d'entrée sous forme de
  chaînes décimales et la vue agrégée. La restauration vérifie la conservation
  exacte et la concordance de la vue avant remplacement.
- Les transferts complets et partiels, les provenances, les identifiants et les
  refus atomiques existants sont préservés.
- Une vue Number non finie est refusée (`NON_FINITE_VIEW`) sans mutation ; une
  représentation de vue au-delà de `Number.MAX_VALUE` reste une limite future.

### Tests ajoutés

- Deux extractions V2 réelles dont la somme n'est pas exactement représentable
  en Number ; les deux lots sont acceptés et la conservation exacte est vérifiée.
- Deux lots hétérogènes, transferts complets/partiels et agrégats exacts par
  emplacement.
- Snapshots/restaurations déterministes avec totaux exacts et vues Number.
- Vue Number non finie refusée sans mutation.
- Tests gameplay existants conservés.

### Validation

- Tests gameplay : **31/31**.
- Tests historiques : **96/96**.
- `npm run check` : **96/96 + 31/31**.
- `git diff --check` : propre.
- Rapport d'audit généré restauré.

### Limites

- Les vues Number non finies (`Infinity`/`NaN`) refusent l'opération ; les
  totaux exacts BigInt ne sont pas encore exposés par une interface étendue.
- `GameLotLedger` n'est pas encore intégré à `ExtractionSession` ni à une
  extraction V2.
- Aucun lavage, transport machine, vente ou économie n'est implémenté.

## GRM-GAME-02D4 — ExtractionSession fonctionnelle

Branche : `work/grm-game-01a`, base `006bac2f28364829ba0eb085e7396715334f10a3`.
Aucun commit, push, merge ou PR.

### Architecture

- `ExtractionSession` possède un contexte V2 à la frontière `afterM3`, un
  `GameLotLedger` unique et un registre de commandes idempotentes.
- La commande `extract({ commandId, cell, volume, sampleArea })` capture un
  checkpoint V2 avant mutation, exécute `GeologyState.extractMaterial()`, crée
  un lot avec les cinq métriques retournées, puis valide l'ensemble avant
  publication.
- Une erreur restaure le contexte V2, les lots, les agrégats et laisse les
  commandes inchangées. Les références remplacées sont celles possédées par la
  session.
- Le snapshot interne combine checkpoint V2 encodé, lots, agrégats et registre
  de commandes. La restauration construit et valide un candidat avant
  remplacement.
- Le résultat public contient statut, cellule, volume extrait, identifiant du
  lot et provenance publique ; il ne contient jamais d'or exact.

### Tests

- Extraction réelle et crédit lot, débit/crédit égal pour les cinq métriques.
- Plusieurs extractions dans un même stock et deux cellules de compositions
  différentes.
- Extraction partielle et terrain épuisé.
- Répétition de commande et conflit de clé.
- Échec injecté après extraction V2 et pendant l'enregistrement du lot.
- Rollback global et comparaison des snapshots avant/après.
- Snapshot/restauration déterministe, reprise et nouvelle extraction.
- Non-divulgation des quantités d'or.

### Validation

- Tests gameplay : **39/39**.
- Tests historiques : **96/96**.
- Checkpoints M4 : **28/28**. M11A strict : 83/83. C4 : 18/18. M10A : 4/4.
- `npm run check` : **96/96 + 39/39**. `git diff --check` : propre.
- Rapport d'audit généré restauré.

### Limites

- Le snapshot interne est lourd (checkpoint M4 binaire complet encodé) et
  grossit avec les commandes et lots ; aucune compaction n'est faite.
- L'idempotence est en mémoire/snapshot, sans purge ni politique de rétention.
- `ExtractionSession` n'est pas encore relié à l'interface tactile ni à
  `GameSession`.
- Aucun lavage, transport machine, vente ou économie n'est implémenté.

## GRM-GAME-02E — Première interface tactile jouable

Branche : `work/grm-game-01a`, base `6a979d97aa399b72c76dc9db13b25ae15c49c569`.
Aucun commit, push, merge ou PR.

### Interface

- Nouvelle page `game.html` accessible depuis `index.html`, sans remplacer le
  mode legacy.
- Carte tactile `MapView`, sélection de cellule, volume d'extraction, résultat
  public, stocks de gravier et lots récents.
- Appel réel à `ExtractionSession.extract()` ; aucun stock simulé côté UI.
- Verrou d'interface et identifiant de commande unique pour éviter les doubles
  extractions.
- Export/import explicite du snapshot interne JSON pour reprendre une partie.
- Affichage limité aux informations publiques ; aucune teneur ou quantité d'or.
- Mise en page portrait/paysage avec panneau défilant et boutons tactiles.

### Fichiers

- `game.html`, `game.css`
- `src/ui/game.js`, `src/ui/v2Layers.js`
- `index.html`, `style.css` : lien vers le mode jeu
- `src/game/lots.js`, `src/game/extractionSession.js` : getters publics sans or
- `tests/regression-game.js`
- `README.md`, `docs/DECISIONS.md`, `docs/MISSIONS.md`

### Vérifications

- `npm run check` : **96/96 historiques + 40/40 gameplay**.
- `git diff --check` : propre.
- `node --check` des modules UI : conforme.
- Serveur statique : `game.html`, `game.css`, `game.js`, `v2Layers.js`
  servis en HTTP 200.
- `publicCellView()` vérifiée sans or.
- Non-divulgation des résultats, lots publics et inventaire public vérifiée.
- Tests manuels Android restant à faire : rendu tactile réel, orientation,
  molette/pinch, téléchargement/chargement du fichier de sauvegarde.

### Limites

- Le mode V2 utilise un monde 20×20 et un checkpoint M4 complet : génération et
  extraction peuvent être sensibles au temps de calcul Android.
- La persistance est un fichier JSON explicite, pas `localStorage`.
- WebCrypto exige `localhost` ou HTTPS ; un accès LAN HTTP simple affiche une
  erreur explicite.
- Aucun lavage, transport machine, vente ou économie.

## GRM-GAME-02F — Ergonomie tactile et lisibilité du terrain

Branche : `work/grm-game-01a`, base `19deb6b4a49c2a4e9ec058c2333804ac716f6148`.
Aucun commit, push, merge ou PR.

### Améliorations

- `MapView.fitWidth()` cadre la carte sur la largeur de l'écran ; `maxScale`
  configurable permet un zoom adapté au mobile.
- Recadrage automatique au changement d'orientation ; le pan, le pinch et la
  sélection tactile existants sont conservés.
- Carte agrandie et rendu pixelisé ; cellules extraites marquées avec les
  provenances publiques des lots.
- Volume disponible public affiché dans l'inspector ; bouton « Max » utilisant
  exactement le volume disponible, sans arrondi interne.
- Refus UI explicite si le volume demandé dépasse le disponible ou si le terrain
  est épuisé, avant l'appel moteur ; les validations V2 restent en place.
- Décimales d'affichage adaptées aux petites quantités, sans arrondir
  `state.volume` ni les quantités du moteur.
- Panneau mobile en portrait (40 vh max) et paysage (panneau latéral), boutons
  tactiles et absence de défilement horizontal.
- Fonctions Générer, Sauvegarder, Charger et Legacy conservées.

### Fichiers

- `game.html`, `game.css`
- `src/ui/game.js`, `src/ui/v2Layers.js`
- `src/ui/mapView.js`
- `src/game/lots.js`, `src/game/extractionSession.js` (getters publics)
- `tests/regression-game.js`
- `README.md` si nécessaire, `docs/DECISIONS.md`, `docs/MISSIONS.md`

### Vérifications automatisées

- `npm run check` : **96/96 historiques + 40/40 gameplay**.
- `git diff --check` : propre.
- `node --check` de `game.js`, `v2Layers.js`, `mapView.js` : conforme.
- Serveur statique local : pages et modules UI servis en HTTP 200.
- `publicCellView()` : volume disponible présent, réduit après extraction,
  aucune quantité d'or exposée.
- Checkpoints M4 et suites historiques inchangés.

### Vérifications manuelles Android restant à faire

- carte réellement cadrée sur la largeur en portrait et paysage ;
- pan, pinch, sélection fiable au doigt et absence de scroll involontaire ;
- bouton « Max », extraction partielle, épuisement et messages d'erreur ;
- lisibilité des marqueurs de cellules excavées ;
- export/import du fichier de sauvegarde interne ;
- stabilité WebCrypto sur l'origine réellement utilisée.

### Limites

- Le cadrage initial privilégie la largeur et peut nécessiter un pan vertical.
- Aucun test DOM/navigateur automatisé n'est disponible dans le dépôt.
- Aucun lavage, transport machine, vente ou économie.

### Correctif cadrage après test Galaxy S25 Ultra

Le test réel a montré une carte conservant sa petite taille malgré `fitWidth()`.
Cause locale : `fitWidth()` utilisait la résolution interne du canvas sans la
rafraîchir ; si le conteneur avait été dimensionné après le constructeur (ou
après un changement de disposition), le cadrage était calculé sur une ancienne
taille. Les gestes pinch/molette conservaient en outre un plafond codé à 16,
inférieur à l'échelle de largeur sur un écran haute densité.

Corrections :

- `fitWidth()` appelle désormais `resize()` avant de calculer l'échelle.
- `fitWidthScale()` est extrait comme calcul testable ; `maxScale` est utilisé
  pour le cadrage et les gestes pinch/molette.
- Un `ResizeObserver` sur la zone carte recadre après dimensionnement réel ou
  changement d'orientation ; un second cadrage est planifié après génération
  et restauration.
- Les modules UI modifiés sont chargés avec une version de cache (`?v=02f3`)
  depuis `game.html`, le lien du mode jeu, `game.js`, `mapView.js` et
  `v2Layers.js`.

Tests automatisés supplémentaires :

- `fitWidthScale()` vérifie le calcul largeur/échelle/plafond ;
- un faux canvas vérifie que `fitWidth()` rafraîchit sa résolution et produit
  une échelle de 60 pour 1200 px de large et 20 cellules.

Validation : `npm run check` **96/96 + 42/42**, `git diff --check` propre,
`node --check` des modules UI conforme, serveur statique HTTP 200. Le rendu réel
et le cache navigateur Android restent à revérifier manuellement.

## GRM-GAME-02G — APK Android de diagnostic

Branche : `work/grm-game-01a`, base `8c1b70f8c9ac821a3e2df3ae671f870725ccebf9`.
Publication demandée sur `origin/work/grm-game-01a` avec une Release
expérimentale ; aucun merge vers `master`.

### Objectif

Fournir un APK Android léger, hors ligne, permettant de tester le mode jeu V2
sur téléphone, avec sauvegarde/chargement par fichier et mesures reproductibles
de performance et de mémoire.

### Implémentation

- Projet Android minimal sans Gradle dans `android/`, construit avec les outils
  du SDK local : `aapt2`, `javac`, `d8`, `zipalign`, `apksigner`.
- `MainActivity` héberge une WebView sur l'origine HTTPS locale
  `https://appassets.androidplatform.net/` ; `shouldInterceptRequest()` sert
  uniquement les assets de l'APK. Aucune permission réseau n'est déclarée.
- Pont JavaScript `GoldRushAndroid` :
  - `saveSnapshot(json, filename)` via `ACTION_CREATE_DOCUMENT` ;
  - `loadSnapshot()` via `ACTION_OPEN_DOCUMENT` ;
  - `processMemory()` via `Debug.MemoryInfo` ;
  - `logDiagnostic(message)` vers logcat.
- Les fonctions web de sauvegarde/chargement restent disponibles hors APK ;
  l'APK utilise le sélecteur de documents Android.
- Le panneau Diagnostic affiche durée de génération, dernière extraction,
  durée et taille du snapshot, tas JavaScript si disponible, et mémoire du
  processus à la demande. Aucune quantité d'or n'est exposée.
- `configChanges` évite la reconstruction de l'activité lors d'une rotation ;
  les insets Android 15 sont appliqués à la WebView.
- Clé de debug stable dans `android/debug.keystore` (ignorée par Git) pour
  permettre les mises à jour successives de l'APK.

### Fichiers

- `android/app/src/main/AndroidManifest.xml`
- `android/app/src/main/java/com/ankool/goldrushmanager/MainActivity.java`
- `android/build-apk.sh`, `android/.gitignore`
- `game.html`, `game.css`, `src/ui/game.js`, `index.html`
- `README.md`, `docs/MISSIONS.md`, `docs/DECISIONS.md`

### APK produit

- `android/build/gold-rush-manager-v2-debug.apk`
- Package : `com.ankool.goldrushmanager`
- Version : `0.1.0-v2diag` (code 1)
- minSdk 24, targetSdk 35
- Taille : 177 401 octets
- SHA-256 : `6eef1bc6ef216960e5cef9c880d0974cc2648962ecf6ebb4f50fc8a7d59e0b5a`
- Signature debug vérifiée v2 et v3 ; `zipalign -c 4` conforme.
- Aucune permission Android déclarée.

### Publication GitHub

- Release expérimentale : « Gold Rush Manager V2 - Android Diagnostic 0.1.0 »,
  tag `v0.1.0-android-diag`.
- Page : https://github.com/Ankool29/Gold-Rush-Manager/releases/tag/v0.1.0-android-diag
- APK : https://github.com/Ankool29/Gold-Rush-Manager/releases/download/v0.1.0-android-diag/gold-rush-manager-v2-debug.apk
- Le dépôt est privé : le téléchargement direct exige une session GitHub
  autorisée. La clé de debug et l'APK ne sont pas suivis par Git.

### Vérifications automatisées

- `npm run check` : **96/96 historiques + 42/42 gameplay**.
- `npm run test:checkpoint:m4` : **28/28**.
- `npm run test:regression:m11a` : **83/83 conformes**, 0 échec.
- `npm run test:regression:c4` : **18/18**.
- `npm run test:regression:m10a` : **4/4**.
- `git diff --check` : propre.
- Import graph des assets de l'APK : 161 imports relatifs vérifiés, aucun
  fichier manquant.
- Manifeste : minSdk 24, targetSdk 35, activité de lancement correcte, aucune
  permission.

### Limites

- Aucun ADB ARM64 ni appareil connecté dans l'environnement de construction :
  installation, rotation, WebCrypto, sélecteur SAF et rendu WebView réels
  restent à valider sur le Galaxy S25.
- `aapt2` Debian 2.19 de l'environnement ne sait pas lire la table de
  ressources d'`android-35` ; le script utilise `android-34` comme include de
  compilation tout en déclarant targetSdk 35. Aucun symbole API 35 n'est utilisé.
- APK signé en debug, non publiable en l'état.
- Le pont de sauvegarde charge le JSON en mémoire sur le thread UI ; les
  snapshots mesurés restent de l'ordre de quelques mégaoctets.

### Prochaine étape

Installer l'APK, exécuter génération/extraction/sauvegarde/chargement en
portrait et paysage, puis relever :

```bash
adb shell dumpsys meminfo com.ankool.goldrushmanager
adb logcat -s GoldRushDiag GoldRushWeb GoldRushSave GoldRushLoad
```

## GRM-GAME-02H — Durcissement avant lavage

Branche : `work/grm-game-02h`, base `fd4a7192a81e1e6e1609509d0351cb7da1e4ff69`.
Origine : audit technique indépendant du 2026-11-15 (P1-1, P1-2, P2-5).
Statut : terminé — commit `4f17701` publié sur `work/grm-game-02h` sur
autorisation humaine ; mission déclarée terminée par l'utilisateur
(GRM-BASE-03, 2026-11-16).

### Objectif

Rendre `ExtractionSession` sûre face aux appels asynchrones concurrents et
fiabiliser la validation automatique avant GRM-GAME-03A.

### Anomalies corrigées

- **P1-1 — Réentrance d'`ExtractionSession`.** Deux `extract()` lancés sans
  attendre le premier pouvaient capturer le même checkpoint. Si le second
  échouait, il restaurait la géologie d'avant le premier en gardant son lot :
  matière dupliquée (cellule reconstituée, lot conservé), puis
  `commandCount` invalide et toute extraction suivante refusée. Deux
  extractions concurrentes réussies laissaient aussi la session invalide.
  `snapshot()` pouvait enfin enregistrer une géologie d'avant extraction avec
  les lots d'après.
  Correction : file interne `_enqueue()` ; `extract()`, `snapshot()` et
  `restore()` s'exécutent une par une, dans l'ordre d'appel. API inchangée
  (méthodes toujours asynchrones) ; une erreur n'interrompt pas la file.
- **P1-2 — Faux PASS du harnais gameplay.** La boucle de
  `tests/regression-game.js` n'attendait pas les tests `async` : un rejet était
  affiché PASS et compté conforme (seul le code de sortie signalait l'échec).
  Correction : `await run()`.
- **P2-5 — Validation incomplète.** `npm run check` exécute désormais aussi
  `test:checkpoint:m4`, `test:regression:c4` et `test:regression:m10a`.
  Nouvelle commande `npm run check:full` = `check` + `test:regression:m11a`.

### Fichiers modifiés

- `src/game/extractionSession.js`
- `tests/regression-game.js` (harnais + 4 tests)
- `package.json`
- `docs/MISSIONS.md`

### Tests ajoutés

- extractions concurrentes sur le même matériau : la première réussit, la
  seconde est refusée (`disponible`), session valide, extraction suivante
  acceptée ;
- commandes concurrentes exécutées dans l'ordre d'appel, rejeu idempotent
  concurrent inclus (`lot-1`, `lot-2`, `lot-1`) ;
- sauvegarde demandée pendant une extraction : snapshot cohérent et
  restaurable ;
- une commande invalide n'interrompt pas la file.

Contre-vérification : avec l'ancien `extractionSession.js`, les trois premiers
tests échouent (43/46, code 1). Un test `async` en échec injecté
temporairement est affiché FAIL et compté (46/47, code 1) ; injection retirée.

### Vérifications automatisées

- `npm run check` : **96/96 historiques + 46/46 gameplay + 28/28 checkpoints +
  18/18 C4 + 4/4 M10A**, `git diff --check` propre, 8,5 s.
- `npm run check:full` : idem + **M11A 83/83 conformes**, 38 s.
- `audit/audit-report.json` régénéré par les tests puis restauré.

### Limites

- La file sérialise les opérations d'une même session ; elle ne protège pas
  deux sessions distinctes partageant un même contexte (cas inexistant).
- Le coût d'une extraction est inchangé (checkpoint complet du monde, P2-1,
  prévu en GRM-GAME-04A).
- Aucune modification de l'interface, d'Android, de `src/v2/` ou des données
  physiques.

## GRM-ANDROID-02I — Zones système Android (barre d'état, navigation, clavier)

Branche : `work/grm-android-02i`, base `4f17701` (GRM-GAME-02H).
Origine : audit technique indépendant du 2026-11-15 (P1-3).
Statut : validé sur appareil par l'utilisateur (Samsung Galaxy S25 Ultra,
2026-11-16) — commits `b4b9043` (correction) et `716e7a7` (workflow APK).
Mesures ADB non effectuées.

### Objectif

Afficher toute l'interface dans la zone visible de l'écran : titre sous la
barre d'état, bas du panneau au-dessus de la barre de navigation, champ de
graine visible clavier ouvert, en portrait et en paysage.

### Cause

Depuis API 30, l'activité est en bord à bord (`setDecorFitsSystemWindows(false)`,
imposé de toute façon par Android 15+ avec `targetSdk 35`). Les insets étaient
appliqués en padding sur la WebView elle-même ; or la WebView ne décale pas son
contenu selon son padding et dessinait la page sous les barres système.
`adjustResize` n'ayant plus d'effet en bord à bord, le clavier pouvait aussi
couvrir le champ de graine.

### Correction

- La WebView est placée dans un `FrameLayout` racine ; les insets
  `systemBars | displayCutout | ime` sont appliqués en padding à ce conteneur,
  qui réduit réellement la zone de la WebView. Les insets sont consommés.
- Chaque application d'insets est journalisée dans `GoldRushDiag`
  (`{"event":"insets",...}`) pour vérification avec `adb logcat`.
- `onDestroy` retire la WebView du conteneur avant `destroy()`.
- Aucun changement CSS, JS, manifeste ou script de construction ; API < 30
  inchangées (le système place déjà le contenu entre les barres).

### Fichiers modifiés

- `android/app/src/main/java/com/ankool/goldrushmanager/MainActivity.java`
- `docs/MISSIONS.md`
- `.github/workflows/android-apk.yml` (commit `716e7a7`, ajouté sur
  autorisation humaine)

### APK de test GitHub Actions

Workflow `APK Android de test` : déclenché par un push sur
`work/grm-android-*` ; exécute `npm run check`, installe `platforms;android-34`
et `build-tools;35.0.0`, lance `android/build-apk.sh` et dépose l'APK comme
artefact (14 jours). Aucune Release, aucune clé privée : la clé debug est
générée pendant le run et n'est pas conservée, donc l'APK ne met pas à jour
une installation signée par une autre clé (désinstallation préalable).

Run `43808923285` sur `716e7a7` : succès en 33 s ; 96/96 + 46/46 + 28/28 +
18/18 + 4/4 ; signature v2/v3 vérifiée ; artefact
`grm-apk-test-716e7a764cd18fe5940afdd168353a310b16b577` ; SHA-256 de l'APK
`25337681764c44db157161128c4197c76c9e1566e253983f1ae4fcb72716fd96`.
Avertissements non bloquants : actions v4 sur Node.js 20 déprécié.

### Vérifications automatisées

- Compilation `javac -source 8 -target 8` contre des stubs minimaux des API
  Android utilisées (hors dépôt) : conforme ; le fichier d'origine compile
  contre les mêmes stubs. Ce contrôle vérifie la syntaxe et les types, pas le
  comportement Android : aucun SDK Android n'était disponible.
- `npm run check` : 96/96 + 46/46 + 28/28 + 18/18 + 4/4, `git diff --check`
  propre ; `audit/audit-report.json` restauré.

### Validation sur appareil

Validation humaine déclarée par l'utilisateur le 2026-11-16, sur Samsung
Galaxy S25 Ultra (Android 17). L'APK installée n'est pas précisée dans la
validation ; la seule APK de test produite pour cette branche est celle du run
`43808923285` (`716e7a7`).

Vérifications réalisées (déclarées par l'utilisateur) :

- [x] installation de l'APK ;
- [x] affichage en portrait et en paysage ;
- [x] clavier ;
- [x] rotations.

Non effectué ou non précisé dans la validation :

- [ ] `adb logcat -s GoldRushDiag` : lignes `insets` par orientation — **aucune
  mesure ADB effectuée** ;
- [ ] mesures mémoire ADB (`dumpsys meminfo`, processus WebView isolé) — non
  effectuées, prévues en GRM-DIAG-01 ;
- [ ] détail non précisé : navigation par gestes **et** par boutons, paysage
  dans les deux sens, rotation pendant une extraction, sauvegarde/chargement
  après rotation.

### Limites

- Validation visuelle sur un seul appareil ; aucun émulateur ni autre version
  d'Android testé.
- Aucun relevé chiffré des insets.
- La zone sous les barres système prend la couleur de fond du conteneur
  (#0D0F12), identique à celle de la page.

## GRM-BASE-03 — Consolidation de la branche de développement

Branche : `work/grm-android-02i`, HEAD `716e7a764cd18fe5940afdd168353a310b16b577`.
Statut : validé par l'utilisateur le 2026-11-16 (documentation uniquement).

### Constat Git

- Filiation linéaire : `fd4a719` (GRM-GAME-02G, = `work/grm-game-01a`) →
  `4f17701` (GRM-GAME-02H, = `work/grm-game-02h`) → `b4b9043` → `716e7a7`
  (GRM-ANDROID-02I). Aucune divergence : `work/grm-game-01a` et
  `work/grm-game-02h` sont des ancêtres directs du HEAD.
- `master` (`b5616f7`) reste séparée et n'est pas modifiée.

### Décision

`work/grm-android-02i` devient la branche de référence des prochaines
missions. Les branches `work/grm-game-01a` et `work/grm-game-02h` sont
conservées telles quelles.

### Vérifications

- GRM-GAME-02H présente : `_enqueue()` dans `src/game/extractionSession.js` ;
  les 4 tests de concurrence figurent dans `tests/regression-game.js` et
  passent.
- `npm run check:full` : 96/96 + 46/46 + 28/28 + 18/18 + 4/4 + M11A 83/83 ;
  `git diff --check` propre ; `audit/audit-report.json` restauré.

### Note

Les identifiants de l'audit du 2026-11-15 (`P1-1`, `P2-1`…) ne sont pas ceux
du registre Codex (`P1-01`, `P2-01`…) de `docs/AUDIT-REGISTER.md`. Ne pas les
confondre.

## GRM-GAME-03A — Premier système de lavage

Branche : `work/grm-game-03a`, base `577b0d188283c68c7d15bf48f9c49d2b57992054`.
Origine : GRM-AUDIT-03 ; décisions validées par l'utilisateur le 2026-11-16.
Statut : implémenté et testé — validation humaine en attente ; aucun commit.

### Objectif

Laver un lot de gravier entier : produire des résidus et de l'or récupéré
avec une conservation exacte des cinq métriques, sans révéler l'or caché.

### Décisions appliquées

- D-15.1 amendée : l'or est compté séparément de la masse. Convention déjà
  vraie dans V2 (`mass = volume solide × densité`) ; aucune donnée modifiée.
- D-16 amendée : lavage de lots entiers ; le lot garde son identifiant et
  devient `tailings` ; l'or récupéré forme un lot `recoveredGold` sans volume
  ni masse, créé seulement s'il est positif ; pas de relavage.
- D-18 amendée : seul le total d'or récupéré est public, sans fin/grossier.
- D-22 : recette `wash-v1` (85 % grossier, 45 % fin), partage exact.

### Réalisation

- `constants.js` : `LOT_LOCATIONS`, `WASH_RECIPES`, `DEFAULT_WASH_RECIPE` ;
  versions de sauvegarde 2, lecture 1 et 2.
- `ledger.js` : `splitExact()` (trois soustractions, vérifié en BigInt) et
  `normalizeGoldProduct()`.
- `lots.js` : lots `recoveredGold` acceptés en lecture et en totaux, refusés à
  l'entrée (`registerLot`) et au transport ; `washLot()` (candidat puis commit,
  contrôle `Σ sorties = entrée`) ; contrôles de structure des produits de
  lavage ; vues publiques limitées aux lots de matériau ; `getPublicStocks()`.
- `extractionSession.js` : commandes typées (`extract`, `wash`), type inclus
  dans la clé d'idempotence ; `wash()` sérialisé, sans checkpoint V2, rollback
  du registre de lots ; validation : prélèvements = extractions, complétude
  des résidus et des lots d'or, cohérence des quantités enregistrées ;
  sauvegarde v2 et lecture v1.
- Interface : bouton « Laver » sur les lots de gravier récents ; stocks
  « Gravier à laver », « Résidus de lavage », « Or récupéré » ; versions de
  cache `?v=03a1`.
- `GameSession`, `src/v2/`, Android : inchangés.

### Tests ajoutés (11)

Partage exact (cas extrêmes, 1 000 relavages simulés, entrées invalides) ;
lavage conservatif au niveau du registre ; lot sans or ; produits altérés
refusés ; lavage réel en session ; idempotence et refus (conflit, clé
d'extraction, relavage, lot inconnu) ; rollback (panne injectée après commit,
validation injectée) ; or résiduel absent du public par recherche de valeur ;
sauvegarde v2 et continuation, sauvegardes altérées refusées ; sauvegarde v1
relue puis lavée ; lavage sérialisé avec extraction et sauvegarde.

Contre-vérification par mutations (copie jetable) : 8 défauts injectés
(création d'or, or fin public, complétude retirée, lecture v1 coupée, lavage
hors file, relavage autorisé, rollback retiré, taux inversés) — tous détectés.

### Vérifications

- `npm run check:full` : 96/96 + **57/57 gameplay** + 28/28 + 18/18 + 4/4 +
  M11A 83/83 ; `git diff --check` propre ; `audit/audit-report.json` restauré.
- Essai sur monde réel `yukon-1901` 20×20 : une sauvegarde v1 produite par
  `577b0d1` est relue, 5 lots aurifères lavés, conservation exacte, taux
  effectifs 0,45 / 0,85, aucune des 30 valeurs d'or cachées présente dans les
  sorties publiques.
- Coût mesuré sous Node : lavage ≈ 31 ms jusqu'à 100 lots, 76 ms à 500,
  156 ms à 1 000 (validation O(n) des lots et commandes).

### Limites

- Interface non testée dans un navigateur ni sur Android (aucun navigateur
  disponible) ; seul `node --check` a été exécuté sur `game.js`.
- Le bouton « Laver » n'apparaît que sur les 5 lots les plus récents.
- Le total public d'un lot ne contenant qu'une classe d'or est égal à cette
  classe : c'est la conséquence attendue de D-18, pas une fuite.
- Les numéros de version de cache ne concernent que `game.html` ; les modules
  `src/game/*.js` importés sans paramètre peuvent rester en cache d'un
  navigateur mobile après mise à jour.
- La sauvegarde contient toujours l'or en clair (P2-2, non traité).

## GRM-GAME-03B — Accès à tous les lots non lavés

Branche : `work/grm-game-03b`, base `642bf18355d3ee75121520d602b4b48d901dce2a`.
Origine : test sur appareil de GRM-GAME-03A (le bouton « Laver » n'était
accessible que sur les 5 lots les plus récents).
Statut : implémenté et testé — validation humaine en attente ; aucun commit.

### Réalisation (interface uniquement)

- Nouveau module pur `src/ui/lotViews.js` (sans DOM) : liste des lots de
  gravier non lavés (ordre de création), lots récents, rendu HTML échappé.
- Section « Gravier à laver (N) » : tous les lots non lavés avec volume et
  bouton « Laver », affichés par pages de 20 (« Afficher 20 de plus ») plutôt
  que dans une liste défilante imbriquée dans un panneau déjà défilant.
- Section « Lots récents » : 5 derniers lots, consultation seule, état
  « Lavé » ou « À laver ».
- Après chaque lavage, stocks et deux sections sont redessinés ; tous les
  boutons de la section sont désactivés pendant un traitement. La pagination
  revient à 20 après génération ou chargement.
- Les identifiants et cellules affichés sont désormais échappés (une
  sauvegarde modifiée ne peut plus injecter de HTML dans la page).
- Versions de cache `?v=03b1`. Aucun changement de `src/game/`, `src/v2/` ni
  Android.

### Tests ajoutés (6)

Lot ancien lavable hors des lots récents ; 60 lots accessibles par pages ;
stocks et sections actualisés ; sauvegarde/restauration conservant la liste ;
aucun double lavage (y compris concurrent) ; vues échappées et sans or (recherche
par valeur). Contre-vérification par 6 mutations de `lotViews.js` : toutes
détectées.

### Vérifications

- `npm run check:full` : 96/96 + **63/63 gameplay** + 28/28 + 18/18 + 4/4 +
  M11A 83/83 ; `git diff --check` propre ; `audit/audit-report.json` restauré.
- Essai de bout en bout de la vraie page dans jsdom (installé hors dépôt) :
  sauvegarde de 45 lots chargée par le pont Android, 40 lots à laver, pages de
  20, lavage de `lot-1`, stocks actualisés, boutons désactivés pendant le
  lavage, aucune erreur JavaScript.

### Limites

- jsdom ne fait ni mise en page ni rendu : présentation portrait/paysage non
  vérifiée, à contrôler sur téléphone.
- Pas de bouton « Tout laver » (hors périmètre).

## GRM-GAME-03C — Prospection, calendrier et trésorerie

Branche : `work/grm-game-03c`, base `7edc6a7b2e2e972999e00e80d7c458285b37aac9`.
Origine : inspection 03C (blocage du sondage M8B à 2 m) ; décisions A, B2, C2
et D validées par l'utilisateur le 2026-11-16 (D-23).
Statut : implémenté et testé — validation humaine en attente ; aucun commit.

### Réalisation

- `src/game/constants.js` : `START_TREASURY`, `START_DAY`,
  `PROSPECTION_METHODS`, `PROSPECTION_MEASUREMENT` (masses et taux repris de
  M8B par import) ; sauvegarde version 3, lecture 1 à 3.
- `src/game/prospecting.js` (nouveau) : observation de surface, plan de
  prélèvement, découpage en tranches de l'or retiré, mesure à effet pépite,
  bornes de Poisson, interprétation.
- `src/game/extractionSession.js` : commande `prospect` (fonds vérifiés avant
  toute mutation, checkpoint V2 et rollback pour les méthodes destructives,
  idempotence typée) ; `getPublicEconomy`, `getPublicProspectReports`,
  `prospectionSampleTotalsExact` ; validation : prélèvements géologiques =
  extractions + prospections destructives (nombre et quantités), trésorerie
  et calendrier dérivés des prospections, rangs de tentative ; le contrôle
  `lotId` est limité aux extractions et lavages.
- Interface : section « Prospection » (trésorerie, jour, trois boutons avec
  coût et durée, rapports de la cellule sélectionnée) ; module pur
  `src/ui/prospectViews.js` (rendu échappé) ; cache `?v=03c1`.
- Non modifiés : `src/v2/`, `src/prospection/`, `GameSession`, Android.

### Tests ajoutés (13)

Trésorerie et calendrier exacts ; fonds insuffisants, cellule sans matériau,
méthode et cellule invalides refusés sans frais ; gisement profond (7,0–7,6 m)
détecté par le sondage seul, valeur vraie dans l'intervalle ; très faible
teneur et cellule stérile non concluantes ; calibration du modèle (couverture
≥ 88 % sur 400 tirages, biais < 10 %, dispersion réelle) ; indépendance de
l'ordre et absence de reroll après restauration ; idempotence sans double
facturation ; rollback (panne après prélèvement, validation injectée) ;
conservation exacte de l'or (géologie + lots + prélèvements = initial) et aucun
or commercialisable ; confidentialité par recherche de valeurs ; sauvegarde v3,
lecture v2 à 25 000 $/jour 1, 8 altérations refusées ; sérialisation avec
extraction, lavage et sauvegarde ; vues d'interface échappées.

Deux assertions de 03A attendant une sauvegarde en version 2 passent à la
version 3 (évolution de format) ; le registre de lots reste en version 2.

Contre-vérification par 10 mutations (fonds, facturation, ordre global, or
exact dans le rapport, rollback, double facturation, budget géologique, ancien
format à 0 $, effet pépite, cohérence de la trésorerie) : toutes détectées.

### Vérifications

- `npm run check:full` : 96/96 + **76/76 gameplay** + 28/28 + 18/18 + 4/4 +
  M11A 83/83 ; `git diff --check` propre ; `audit/audit-report.json` restauré.
- Monde réel `yukon-1901` 20×20 : sondage de la cellule 129 → or observé entre
  7 et 9 m (12,3 g/m³ [9,6–16,4] et 7,9 g/m³ [5,7–11,5], pour ≈ 13,9 et 8,0
  attendus) ; échantillonnage de la même cellule non concluant ; cellule 27 :
  19,3 g/m³ [18,1–20,6] pour ≈ 18,3 attendus ; conservation de l'or exacte.
- Essai de bout en bout dans jsdom (hors dépôt) : sélection d'une cellule,
  sondage, observation, 9 sondages → 2 400 $ au jour 47, bouton « Sonder »
  désactivé, aucune erreur JavaScript.
- Coût sous Node : observation ≈ 35 ms, échantillonnage et sondage ≈ 140 ms
  (checkpoint V2).

### Limites

- Mise en page portrait/paysage non vérifiée (jsdom sans rendu).
- Le modèle répartit l'or uniformément dans chaque couche d'une cellule :
  l'incertitude provient du comptage des paillettes, pas d'une variabilité
  latérale (non modélisée).
- La borne haute inclut l'or grossier non détecté (≈ 3 paillettes) : les
  intervalles sont larges pour les petits volumes, notamment les tranches de
  sondage (limite ≈ 1,7 g/m³).
- Les indices d'observation sont faibles sur `yukon-1901` (les cellules riches
  ont une surface « lac / limon ») ; question de modèle géologique, hors
  périmètre.
- L'hydrologie utilisée par l'observation est celle de la génération ; elle
  n'est pas recalculée après extraction.

## GRM-GAME-03D — Finition des rapports de prospection

Branche : `work/grm-game-03d`, base `8f214314d1f8fba4ef942e393bf722336a14e118`.
Origine : test sur appareil de 03C (tranche « 1,0–1,0 m », limite
« 303,7 g/m³ »).
Statut : implémenté et testé — validation humaine en attente ; aucun commit.

### Diagnostic

- Le sondage découpe le trou en tranches de 1 m jusqu'à la profondeur
  atteinte. Quand la colonne dépasse à peine un mètre entier, la dernière
  tranche ne fait que quelques millimètres. Le moteur et ses valeurs sont
  corrects ; l'affichage à une décimale faisait paraître la tranche nulle.
- La limite de détection d'une tranche vaut ≈ 0,01655 g / volume analysé :
  303,7 g/m³ correspond à 5,45 × 10⁻⁵ m³, soit une tranche de 5,45 mm dans le
  trou de 0,01 m².
- Sur `yukon-1901` 20×20, 12 cellules produisent naturellement une tranche
  résiduelle de moins de 5 cm (ex. cellule 101 : 0,76 mm, limite
  2 181,5 g/m³) ; une extraction ou un échantillonnage préalable peut aussi en
  créer.

### Correction (présentation uniquement, D-24)

- `src/ui/prospectViews.js` : `formatDepthRange` (précision adaptée,
  épaisseur des tranches de moins de 10 cm), `formatDepth` (profondeur
  atteinte au millimètre si nécessaire), `isLowInformation` /
  `nominalVolume` (seuil documenté de 10 % du volume nominal), message
  « Échantillon trop faible pour conclure » avec la limite de détection ;
  `renderInterval` exporté.
- `game.css` : intervalles repliables sur deux lignes, tranches peu
  informatives en italique atténué. Cache `?v=03d1`.
- Non modifiés : moteur, modèle de mesure, coûts, durées, comptabilité,
  sauvegardes, Android.

### Tests ajoutés (3)

Tranche extrêmement mince (cas observé et propriété sur 77 combinaisons de
profondeur et d'épaisseur) ; tranches ordinaires et limites de détection
inchangées, seuil documenté ; rapport réel avec tranche résiduelle de 5,5 mm,
identique après sauvegarde/restauration (données et HTML), sans valeur d'or
cachée. Contre-vérification par 4 mutations : toutes détectées.

### Vérifications

- `npm run check:full` : 96/96 + **79/79 gameplay** + 28/28 + 18/18 + 4/4 +
  M11A 83/83 ; `git diff --check` propre ; `audit/audit-report.json` restauré.
- Essai de bout en bout jsdom (hors dépôt) : aucune erreur JavaScript.

### Limites

- Mise en page portrait/paysage non vérifiée (jsdom sans rendu).
- Le seuil de 10 % est une règle de présentation justifiée, pas une norme.

## GRM-GEO-02A — Suppression des piliers de sédiment

**Branche** `work/grm-geo-02a`, depuis `work/grm-game-03d` (`c643ae1`).
Décision : D-25 (et orientation D-25.1). Audit préalable : GRM-GEO-01.

### Correction

- `src/v2/sedimentTransport.js` (`routeSediment`) : dépôt lacustre borné au
  niveau du lac, reliquat acheminé jusqu'au seuil ; aggradation bornée à
  `maxDepositPerPeriod` par cellule et par période, excédent vers l'aval ;
  compteurs `lakeSteps`, `closedSinkDeposits`, `aggradationBypasses`.
- `src/v2/constants.js` : `SEDIMENTATION_DEFAULTS.maxDepositPerPeriod = 2`.
- Non modifiés : générateur initial, gisements, prospection, cellules (4 m),
  monde (20×20, 1 période), tolérances, interface, sauvegardes.

### Effet mesuré (20×20, 1 période, 5 graines, avant → après)

- Pics de plus de 1 m au-dessus des 8 voisines : 23 → 2 (deux reliefs de
  1,4–1,8 m déjà présents avant la correction, sous le seuil de pilier) ;
  dépôt lacustre au-dessus du niveau du lac : ≈ 74–79 m·cellule par graine
  (3 graines mesurées) → 0 sur les 5.
- Épaisseur d'alluvions : médiane 0,94–1,25 → 0,78–0,96 m ; maximum
  10,3–19,0 → 2,7–4,2 m ; part > 5 m 1–2 % → 0 %.
- Sédiment déposé 1 486–1 901 → 424–882 m³ ; exporté 21–147 → 708–1 284 m³.
- Or dans les alluvions 1 059–1 658 → 686–849 g ; exporté ≈ 0 → 210–887 g ;
  cellules aurifères 4–7 → 2–5.
- La démonstration réelle de GRM-GAME-03C (cellule 129 de `yukon-1901`, or à
  7–9 m) reposait sur un pilier lacustre et n'existe plus ; les tests
  synthétiques de gisement profond sont inchangés et passent.

### Tests

- Ajoutés : lac borné à son niveau puis traversé, lac plein transparent,
  aggradation bornée hors lac (`tests/regression-c4.js`, 2 tests) ; propriété
  sur 5 graines réelles (`tests/run_tests.js`). Les trois échouent sur le code
  d'origine.
- Adapté : « V2 sédimentation M4 : historique et interface M5 » supposait des
  dépôts en période 2 ; la cuvette du plan synthétique se remplit désormais
  jusqu'au seuil et devient plate. Le lien dépôt → strate datée est vérifié
  sur la dernière période ayant déposé.
- `npm run check:full` : 97/97 + 79/79 gameplay + 28/28 + 20/20 C4 + 4/4 +
  M11A 83/83 ; diagnostic `yukon-1901` 32×2 valide.

### Limites

- Le seuil de 2 m par période est un choix de modèle calqué sur l'érosion,
  pas une valeur calibrée.
- Échec préexistant inchangé : 64×64 à partir de 3 périodes sur `yukon-1901`
  (tolérance absolue du registre sédimentaire).

## GRM-GEO-02B — Structure de vallée (générateur n° 2)

**Branche** `work/grm-geo-02b`, depuis `work/grm-geo-02a` (`33674b4`). Décision : D-26.

### Modification

- `src/v2/valleyTerrain.js` (nouveau) : `buildValleyTerrain`, couches
  `VALLEY_LAYERS`.
- `src/v2/constants.js` : `VALLEY_TERRAIN_DEFAULTS` ; `src/v2/index.js` : export.
- `src/v2/initialState.js` : choix du générateur (`generator` 1 par défaut, 2,
  autre valeur refusée) ; `buildInitialGeology` construit les colonnes du
  générateur 2 couche par couche.
- Non modifiés : générateur 1, érosion, transport, or, prospection, jeu
  (`src/ui/game.js` utilise toujours le générateur 1), sauvegardes.

### Tests ajoutés (2)

Colonnes de fond de vallée (ordre et épaisseurs des quatre couches), versants,
absence d'or, pente maximale, part du fond et profondeur de la roche sur 5
graines ; déterminisme, indépendance à la taille des cellules (80 m en
cellules de 4 m et de 2 m), période sans érosion identique à l'état initial,
générateur 1 par défaut, versions et paramètres invalides refusés.
Contre-vérification par 2 mutations (couverture supprimée, largeur liée à la
taille des cellules) : détectées.

### Vérifications

- `npm run check:full` : 99/99 + 79/79 gameplay + 28/28 + 20/20 C4 + 4/4 +
  M11A 83/83 ; `git diff --check` propre.

### Limites

- Une période d'érosion M3 dégrade le fond de vallée (voir D-26) ; la façon
  dont le jeu utilisera le générateur 2 est à décider avec GEO-02C.
- Le checkpoint du jeu (`createCheckpointContext`, phase `afterM3`) exige une
  période M3 : une période d'érosion nulle convient, mais `src/ui/game.js`
  devra alors passer la période de l'érosion et non celle de la géologie
  (restée à 0 sans dépôt).

## GRM-GEO-02C — Bande riche et monde de jeu

**Branche** `work/grm-geo-02c`, depuis `work/grm-geo-02b` (`0231a1b`).
Décision : D-27.

### Modification

- `src/v2/valleyTerrain.js` : gravier de base, teneurs par couche, or placé
  (`terrain.gold`) ; `src/v2/constants.js` : paramètres `pay*`,
  `tributaryGrade`, `coarseFraction` ; `src/v2/initialState.js` : or des
  couches initiales.
- `src/game/world.js` (nouveau) : `GAME_WORLD`, `generateGameWorld` ; export
  dans `src/game/index.js`.
- `src/ui/game.js` : génération via `generateGameWorld` ; `game.html` : cache
  `?v=02c1`.
- Non modifiés : érosion, transport, mesure de prospection, coûts, lavage,
  format des sauvegardes.

### Effet en jeu (`yukon-1901`)

- Génération ≈ 170 ms ; sauvegarde après une prospection et une extraction
  1,3 Mio (≈ 3 Mio avec l'ancien monde).
- Sondage de la cellule la plus riche : stérile sur 0–1 m, or détecté dans le
  gravier jusqu'à 4 m ; versant : rien. Extraction de la colonne (64 m³) puis
  lavage : 69 g récupérés sur 103 g en place.

### Tests

- Ajoutés : bande riche continue, teneurs et conservation sur 5 graines
  (`tests/run_tests.js`) ; monde de jeu réel : déterminisme, sondages riche et
  stérile, extraction, lavage, sauvegarde restaurée à l'identique
  (`tests/regression-game.js`).
- Adapté : test GEO-02B (cinq couches de fond de vallée, or présent dans le
  gravier et la roche altérée, absent de la couverture et des versants).
- `npm run check:full` : 100/100 + 80/80 gameplay + 28/28 + 20/20 C4 + 4/4 +
  M11A 83/83. Essai jsdom (hors dépôt) : sélection, sondage, observation,
  9 sondages jusqu'à 2 400 $, aucune erreur JavaScript. Ancienne sauvegarde
  (monde du générateur 1) relue et valide.

### Limites

- Teneurs et géométrie non calibrées sur un site réel.
- Sur 80 m, la bande traverse toujours toute la carte ; une carte plus grande
  (D-25.1) montrera davantage de tronçons stériles.
- L'extraction d'une colonne mélange couverture stérile et gravier dans un
  seul lot : la découverture séparée relève d'une mission de jeu ultérieure.

## GRM-GEO-04A — Sauvegarde par journal et annulation locale

**Branche** `work/grm-geo-04a`, depuis `work/grm-geo-02c` (`8e54637`).
Décision : D-28. Conception : GRM-GEO-03 (carte cible 1 km × 0,5 km, sauvegarde
« carte d'origine + modifications », générateurs figés — validés).

### Modification

- `src/game/world.js` : descripteur `describeGameWorld`, `normalizeGameWorld`,
  `regenerateGameWorld` (empreinte vérifiée) ; `generateGameWorld` renvoie le
  descripteur.
- `src/game/extractionSession.js` : option `world` ; `replayWorldCommands` ;
  points de reprise `_beginMutation` / `_rollbackMutation` ; snapshot v4 ;
  lecture v1–v4.
- `src/game/constants.js` : version 4, version 3 conservée pour le mode
  checkpoint ; `src/game/index.js` : exports ; `src/ui/game.js` : session créée
  avec le descripteur ; `game.html` : cache `?v=04a1`.
- Non modifiés : moteur V2, générateur, prospection, lavage, interface.

### Tests ajoutés (3, `tests/regression-game.js`)

Aller-retour v4 (pas de checkpoint, < 32 Kio, état géologique, budgets et
événements identiques, partie poursuivie) ; falsifications refusées (masse,
or, volume, ordre du journal, empreinte, générateur, graine, descripteur
absent) ; annulation d'une extraction et d'un sondage refusés, état identique
puis commande rejouée.

### Vérifications

`npm run check:full` : 100/100 + 83/83 gameplay + 28/28 + 20/20 C4 + 4/4 +
M11A 83/83. Essai jsdom (hors dépôt) : démarrage, sondages, trésorerie, aucune
erreur JavaScript.

### Limites

- Validation globale par commande proportionnelle à la carte (voir D-28).
- Une sauvegarde v4 dépend du générateur figé et du moteur de prélèvement :
  toute évolution de l'un ou de l'autre impose une nouvelle version et un test
  de relecture des anciennes sauvegardes.

## GRM-GEO-04B1 — Contrôle local après chaque commande

**Branche** `work/grm-geo-04b`, depuis `work/grm-geo-04a` (`e0bd532`).
Décision : D-29. Carte cible retenue pour GEO-04B : **carré de 1 km × 1 km**
(250 × 250 cellules de 4 m ; le moteur ne gère que des cartes carrées).

- `src/game/extractionSession.js` : `columnIssues` ; `_validate` accepte les
  cellules touchées (extraction, prospection : la cellule ; lavage : aucune).
- Test ajouté (`tests/regression-game.js`) : colonne corrompue (surface, or
  négatif, événement absent) détectée localement ; strate vidée d'épaisseur
  nulle acceptée ; `validate()` reste complet.
- `npm run check:full` : 100/100 + 84/84 gameplay + 28/28 + 20/20 C4 + 4/4 +
  M11A 83/83.

## GRM-GEO-04B2 — Générateur n° 3 (district de 1 km)

**Branche** `work/grm-geo-04b` (suite de GEO-04B1, `6d174cb`). Décision : D-30.

### Modification

- `src/v2/regionTerrain.js` (nouveau) : `buildRegionTerrain`, zones
  `REGION_ZONE`, bruit `createRegionNoise`, tracés `channels`.
- `src/v2/constants.js` : `REGION_TERRAIN_DEFAULTS` ; `src/v2/index.js` :
  export ; `src/v2/initialState.js` : générateur 3 (colonnes construites comme
  pour le générateur 2).
- Non modifiés : générateurs 1 et 2, `src/core/noise.js`, moteur, jeu (toujours
  générateur 2 en 80 m : le passage du jeu à 1 km relève de GEO-04B3).

### Corrections faites pendant la mise au point (constatées au rendu)

Falaises aux extrémités des terrasses (pente 200–420 %) ; affluents en
tranchées rectilignes de 40–60 m jusqu'au bord de la carte ; affluents
entaillant la rive opposée ; crêtes rectilignes dues au bruit du cœur ; profil
d'affluent inversé (pente forte à la confluence).

### Tests

- Ajoutés (`tests/run_tests.js`, 2) : parts des zones, profondeurs (fond,
  terrasses, plateaux), or limité au gravier et à la roche altérée hors
  plateaux, pente maximale < 60 %, cellules payantes, rives alternées, tracés
  dans la carte ; déterminisme, indépendance à la taille des cellules (4 m et
  8 m), versions et paramètres invalides refusés.
- Adapté : le test GEO-02B vérifie le refus d'une version inconnue avec 4
  (la 3 existe désormais).
- Contre-vérification : terrasses à naissance brutale détectées ; la
  restriction des affluents à leur rive n'est pas déclenchée par les graines
  testées (protection non couverte par un test).
- `npm run check:full` : 102/102 + 84/84 gameplay + 28/28 + 20/20 C4 + 4/4 +
  M11A 83/83.

### Limites

- 3,5–3,8 s de génération sur PC (estimé 10–20 s sur téléphone) et ≈ 155 000
  strates : à traiter en GEO-04B3 (génération progressive, mémoire, rendu).
- 12–17 petites dépressions par carte, surtout sur les plateaux (cuvettes du
  relief ondulé).

## GRM-GEO-04B3 — Le jeu sur le district de 1 km

**Branche** `work/grm-geo-04b` (suite de GEO-04B2, `cb4730c`). Décision : D-31.

### Modification

- `src/game/world.js` : `GAME_WORLD_VERSIONS` (2 : 80 m, 3 : 1 km),
  `generateGameWorld(seed, generator)`, descripteur selon la version.
- `src/game/extractionSession.js` : contrôle complet non dupliqué à la
  création ; `src/v2/events.js` : validation des événements accélérée, mêmes
  règles ; `src/game/index.js` : export ; `src/ui/game.js` : message ;
  `game.html` : cache `?v=04b3`.

### Tests

- Ajouté (`tests/regression-game.js`) : partie sur le district de 1 km
  (descripteur, sondage riche et sondage de plateau stérile, extraction,
  sauvegarde < 32 Kio relue à l'identique).
- Adaptés : le test GEO-02C et la logique de sauvegarde GEO-04A utilisent
  explicitement le monde de 80 m (générateur 2, toujours pris en charge).
- `npm run check:full` : 102/102 + 85/85 gameplay + 28/28 + 20/20 C4 + 4/4 +
  M11A 83/83. Essai jsdom (hors dépôt) : génération, sélection, sondages,
  trésorerie, aucune erreur JavaScript.

### Limites

- Génération ≈ 4 s et chargement ≈ 4 s sur PC : sans doute 10–15 s sur
  téléphone, interface figée pendant ce temps. À mesurer sur l'APK.
- Sélection d'une cellule de 4 m : zoom nécessaire (≈ 4 pixels par cellule
  carte entière).

## GRM-GEO-04C — Histoire géologique et gisements déductibles

**Branche** `work/grm-geo-04c`, depuis `work/grm-geo-04b` (`d7c744c`).
Décision : D-32.

### Modification

- `src/v2/historyTerrain.js` (nouveau) : `buildHistoryTerrain`, étapes 0–4,
  transport de l'or, `features` (style, filons, quartz, anciens travaux,
  gorges, ancien chenal, axe de vallée, premier apport).
- `src/v2/constants.js` : `HISTORY_TERRAIN_DEFAULTS` ; `src/v2/index.js` :
  export ; `src/v2/initialState.js` : générateur 4, étape dans les événements
  initiaux ; `src/v2/regionTerrain.js` : `createRegionNoise` exporté (sans
  changement de comportement).
- `src/game/world.js` : version 4 pour les nouvelles parties.
- Non modifiés : générateurs 1 à 3, moteur, prospection, interface.

### Mise au point (constatée sur les rendus)

Terrasses absentes puis stériles ; filons sans affleurement ; fausses ravines
(altitude du plateau prise au nœud le plus proche) ; vallée trop riche et
uniforme ; gorges hors de la carte ; affluents qui se croisaient ; marches de
relief aux bascules de nœud ; bande riche striée (rattachement au nœud du
profil le plus bas).

### Tests

- Ajoutés (`tests/run_tests.js`, 2) : bilan de l'or exact, or limité aux
  graviers et à la roche altérée hors plateaux, aucun or en amont du premier
  apport, pente maximale = versants, affleurements, terrasses, anciens
  travaux, affluents non croisés, variété entre districts ; déterminisme,
  cellules de 4 et 8 m, district stérile, étape dans les événements,
  paramètres et versions invalides.
- Adaptés : version inconnue désormais 5 ; le test de partie sur 1 km attend
  le générateur 4 et vérifie que le 3 reste déclaré.
- Contre-vérification : affluents croisés et coupure de profil détectés.
- `npm run check:full` : 104/104 + 85/85 gameplay + 28/28 + 20/20 C4 + 4/4 +
  M11A 83/83.

### Limites

- Génération en jeu ≈ 6 s sur PC (contre ≈ 4 s avec le générateur 3).
- Les indices ne sont pas encore visibles dans le jeu (GRM-UI-04).
- Paramètres non calibrés sur un site réel.

## GRM-UI-04 — Rendu vue aérienne et indices d'observation

**Branche** `work/grm-ui-04`, depuis `work/grm-geo-04c` (`e8bff0e`).
Décision : D-33.

### Modification

- `src/ui/terrainRender.js` (nouveau) : `renderTerrainPixels` (pur),
  `drawTerrainOverlays`, `cellStateColor`, `paintCellState`,
  `buildRealisticCanvas`.
- `src/game/landscape.js` (nouveau) : `describeLandscape`, `hasLandscape`.
- `src/game/prospecting.js` : `observeSurface(context, cell, terrain)` avec
  `clues` ; `src/game/extractionSession.js` : option `terrain`, terrain
  régénéré au chargement ; `src/game/world.js` :
  `regenerateGameWorldWithTerrain` ; `src/game/index.js` : exports.
- `src/ui/game.js` : rendu réaliste si le terrain le permet ; session créée
  avec le terrain ; `src/ui/prospectViews.js` : indices affichés ;
  `game.html` : cache `?v=ui04a`.
- `src/v2/historyTerrain.js` : exports supplémentaires pour les indices.

### Tests

- Ajouté (`tests/regression-game.js`) : indices au premier apport d'or
  (confluence, quartz), sur un affleurement, une terrasse, un plateau, un
  ancien puits ; aucune teneur dans les textes ; indices de l'observation
  identiques après chargement ; terrain régénéré ; rendu déterministe, fond
  de vallée et quartz plus clairs que la forêt ; cellule creusée plus profonde
  que le terrain d'origine.
- Adapté : la liste des champs publics de l'observation inclut `clues`.
- `npm run check:full` : 104/104 + 86/86 gameplay + 28/28 + 20/20 C4 + 4/4 +
  M11A 83/83. Essai jsdom (hors dépôt) : génération, rendu, sélection,
  observation avec indices, aucune erreur JavaScript.

### Limites

- Rendu vérifié en image (aperçu hors dépôt) et dans jsdom ; à vérifier sur
  téléphone (temps de rendu, lisibilité au doigt).
- Pas de légende ni de réglage d'affichage pour l'instant.

## GRM-GEO-05 — Exploitation visible sur la carte

**Branche** `work/grm-geo-05`, depuis `work/grm-ui-04` (`c9793bc`).
Décision : D-34.

### Modification

- `src/v2/constants.js` : `PROCESS.FILL` ; `src/v2/geologyState.js` :
  `returnMaterial`, `budgets.returned`, validation ; `src/v2/m4Checkpoint.js` :
  bilan net de l'échantillonné.
- `src/game/constants.js` : `STOCK.PLACED`, `DUMP`, sauvegarde version 5 ;
  `src/game/lots.js` : `placeLot`, `originLocation` ;
  `src/game/extractionSession.js` : commande `dump` (plan, application,
  journal, relecture, annulation, validation).
- `src/game/landscape.js` / `prospecting.js` : indices remblai et fosse.
- `src/ui/terrainRender.js` : tas de remblai, eau ; `src/ui/lotViews.js`,
  `src/ui/game.js`, `game.html` : boutons « Déverser ici », section
  « Résidus à évacuer », cache `?v=geo05a`.

### Tests

- `tests/run_tests.js` : remblai restitué, budgets et bilan de l'or (moteur).
- `tests/regression-game.js` : décapage, lavage et déversement avec
  conservation de l'or et hauteur ≤ 3 m ; fosse inondée ; indices ; sauvegarde
  v5 identique ; falsifications (or, épaisseur, entrée manquante, version 4)
  refusées ; lot déjà déversé et lot d'or refusés ; annulation après échec de
  validation ; mode checkpoint refusé ; eau des cuvettes du plateau masquée.
  Adapté : version de sauvegarde 5.
- `npm run check:full` : 105/105 + 89/89 gameplay + 28/28 + 4/4 + M11A 83/83.
  Essai jsdom (hors dépôt) : extraction, déversement, état « Déversé », aucune
  erreur JavaScript.

### Limites

- Eau visuelle uniquement ; cuvettes naturelles du plateau du générateur 4
  non corrigées (générateur figé), seulement masquées.
- Pas de choix de forme du tas ni de coût de transport du déversement.
- À vérifier sur téléphone.

## GRM-AUDIT-01 — Audit de réalisme (lecture seule)

**Branche** `work/grm-audit-01`, depuis `work/grm-geo-05` (`9275e1f`).
Rapport : `docs/AUDIT-REALISME.md`. Aucun fichier source modifié.
Écarts majeurs : pergélisol absent, morts-terrains trop minces, terrasses
trop basses et pauvres, récupération au lavage incohérente.
