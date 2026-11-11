# Conception d'un générateur géologique chronologique — GÉO-02B

**Projet** : Gold Rush Manager — générateur de placers aurifères
**Version de référence** : prototype GÉO-01 / 0.1.0, après audits GÉO-01A,
GÉO-01B et GÉO-02A.
**Statut** : conception validée par GÉO-02C/M0. Les fondations M1
(GÉO-02D/M1), l'hydrologie M2 (GÉO-02E/M2), l'érosion M3 (GÉO-02F/M3), la
sédimentation M4 (GÉO-02G/M4), la géomorphologie M5 (GÉO-02H/M5), le cycle de
l'or M6 (GÉO-02I/M6) et l'orchestrateur expérimental M7 (GÉO-02J/M7) sont
réalisés et testés localement ; le générateur V2 jouable n'est pas branché et
le générateur legacy reste la référence.
**Objectif** : remplacer progressivement l'assemblage actuel de chenaux
indépendants par une **succession de périodes géologiques héritées**, avec
conservation de l'histoire dans le sous-sol, bilans de matière et gisements
aurifères issus des processus.

---

## 1. Diagnostic architectural de l'existant

L'audit GÉO-02A a établi que le générateur actuel est **un assemblage en une
passe**, et non une simulation chronologique :

- `generateRelief` (`src/gen/relief.js`) crée un relief initial, une vallée
  principale et quatre affluents.
- `analyzeHydro` (`src/gen/hydro.js`) et `erodeBedrock` (`src/sim/erosion.js`)
  sont exécutés **une seule fois**, avant les phases.
- `generateChannelPaths` (`src/sim/channels.js:3-25`) génère les trois tracés
  P1/P2/P3 **simultanément et indépendamment**, à partir des mêmes `yMain` et
  `zMain`.
- Seul `simulateGold` (`src/sim/goldTransport.js:14-57`) suit un ordre
  chronologique : P2 remanie 60 % de l'or de P1 dans son emprise, P3 remanie
  60 % de P2. Le terrain et les sédiments, eux, n'héritent de rien.
- `buildColumns` (`src/geo/columns.js:81-126`) combine les trois tracés en une
  seule passe : `t2` et `t3` sont déduits du minimum et du maximum des niveaux
  candidats. Les trois phases partagent les mêmes lithologies L2/L3 et l'or est
  ensuite sommé puis réparti 88 %/12 %. **Aucune strate n'est datée.**
- Les « anciens chenaux » sont des masques de trajectoire
  (`src/sim/channels.js:27-41`), pas des corps sédimentaires identifiables.
  Les terrasses sont un seuil d'élévation (`src/pipeline.js:79-93`), pas des
  lambeaux d'érosion.

**Conséquences** : le terrain n'évolue pas, les sédiments n'ont pas de bilan,
les paléochenaux ne peuvent pas être enfouis ni recoupés, et l'or n'est
chronologique que par un livre de comptes partiel. Les points solides à
conserver sont le déterminisme (`src/core/rng.js`), le registre d'audit
(`src/audit/ledger.js`), l'idée de stream-power, la priorité-flood, le
transport d'or par marche aval et les tests actuels.

---

## 2. Options architecturales comparées

| Option | Principe | Chronologie | Histoire du sous-sol | Mémoire | Temps | Complexité | Verdict |
|---|---|---|---|---|---|---|---|
| **A. Legacy + cosmétique** | Garder les 5 couches et ajouter des masques d'âge | Faible | Non : pas de strates datées | Faible | Faible | Faible | Rejetée comme cible ; utile comme étape de migration |
| **B. Surface 2,5D + strates par cellule** | Grille 2D de surface, empilement d'événements par cellule | Réelle | Oui : strates, discordances, paléochenaux | Moyenne (30–80 Mo) | 5–20 s | Moyenne-élevée | **Recommandée** |
| **C. Voxels 3D complets** | Grille N×N×K à résolution verticale fixe | Réelle | Oui, mais volumineuse | Élevée (>100 Mo) | >60 s | Élevée | Rejetée pour Android et inutile ici |
| **D. Objets sédimentaires vectoriels** | Corps de dépôts (chenaux, terrasses) avec empreintes et épaisseurs | Réelle pour les corps | Oui, mais intersections complexes | Faible-moyenne | Faible-moyenne | Élevée (géométrie, troncatures) | Intéressante en complément, pas seule |
| **E. Hybride B + métadonnées vectorielles** | Grille 2,5D pour l'évolution + objets/événements pour les chenaux et terrasses | Réelle | Oui, lisible et interrogeable | Moyenne | 5–20 s | Moyenne-élevée | **Recommandée** |

**Pourquoi rejeter les voxels 3D complets ?** Ce n'est pas seulement une
question de vitesse : une résolution verticale fixe est un mauvais compromis
géologique. Les événements utiles (un chenal de 0,8 m, une discordance, un
limon de 0,2 m) imposeraient une couche verticale très fine sur 20–30 m
d'épaisseur, soit des dizaines de millions de cellules et plus de 100 Mo. La
représentation **par événements empilés** est à la fois plus fidèle et plus
compacte : on ne stocke que ce qui existe.

---

## 3. Architecture recommandée

### 3.1 Vue d'ensemble

Le modèle recommandé est un **2,5D événementiel** :

1. Une **grille de surface** 256 × 256 (maille 4 m) porte le relief actuel, le
   toit de roche mère, l'épaisseur de sédiments et les champs hydrologiques.
2. Chaque cellule possède une **pile de strates** (dépôts datés) et des
   **marqueurs de discordance**. C'est la source de vérité du sous-sol.
3. Les **chenaux** sont des événements datés : trajectoire, largeur, épaisseur,
   empreinte, lithofaciès, or. Un chenal abandonné devient une terrasse ; un
   chenal recouvert par une plaine d'inondation devient un paléochenal enfoui.
4. Chaque **période géologique** hérite de l'état précédent, le transforme, puis
   transmet l'état suivant. Les périodes sont représentatives (pas annuelles).
5. Les **bilans de matière** (roche, sédiments, or) sont vérifiés à chaque
   période et globalement.
6. La **réalité géologique complète** est interne ; la surface observable et
   les futurs sondages sont des vues filtrées.

### 3.2 Modules conservés, refondus, nouveaux

| Module actuel | Verdict | Rôle cible |
|---|---|---|
| `src/core/rng.js`, `noise.js` | **Conservés** | PRNG seedé, bruit fractal ; ajout de sous-flux par période |
| `src/core/config.js` | **Étendu** | Paramètres de périodes, processus, tolérances ; paramètres legacy préservés |
| `src/audit/ledger.js` | **Étendu** | Empreintes et bilans par période, rapport comparatif |
| `src/gen/relief.js` | **Refondu** | Relief initial et roche mère de base ; la vallée n'est plus un gabarit figé |
| `src/gen/hydro.js` | **Refondu** | Priorité-flood conservée ; D8 remplacé par D∞/MFD, lacs et réseau extrait |
| `src/sim/erosion.js` | **Refondu** | Érosion de roche mère et de sédiments par période, avec production sédimentaire |
| `src/sim/channels.js` | **Refondu** | Réseau, migration, avulsion, abandon, terrasses, paléochenaux |
| `src/gold/sources.js` | **Refondu** | Zones minéralisées liées à la lithologie et aux structures, masse finie, déplétion |
| `src/sim/goldTransport.js` | **Refondu** | Or couplé aux sédiments, classes granulométriques, pièges, remobilisation |
| `src/geo/columns.js` | **Remplacé** | Piles de strates dynamiques ; `getColumn()` conservé comme adaptateur |
| `src/pipeline.js` | **Refondu** | Orchestrateur de périodes, état, bilans, empreintes |
| `src/ui/mapView.js`, `format.js` | **Conservés** | Navigation et formatage |
| `src/ui/layers.js`, `columnView.js` | **Adaptés** | Rendu des strates datées, des paléochenaux et des terrasses |
| `tests/run_tests.js` | **Étendu** | Même harnais, tests de processus, bilans, multi-graines, A/B legacy |
| `src/legacy/` (nouveau) | **Ajouté** | Ancien générateur figé, référence de comparaison |

### 3.3 État géologique et historique

```text
GeologyState {
  seed, params, N, cellMeters, periodIndex, relativeTime,
  surface: Float64Array,          // topographie actuelle
  bedrockTop: Float64Array,       // toit de roche mère
  sedimentThickness: Float32Array,// dérivé, contrôlé par les strates
  strata: StrataStore,            // piles de strates par cellule
  hydro: { filled, flow, accum, discharge, lakes, network },
  channels: { active, belts, history },
  sources: GoldSource[],          // zones minéralisées et masse restante
  budgets: { sediment, gold },
  events: EventLog,               // périodes, chenaux, érosions, dépôts
  masks: { valley, terraces, paleochannels },
  fingerprints: { perPeriod: [] }
}
```

**Données historiques conservées** : strates (âge, processus, lithofaciès,
épaisseur, porosité, or fin/grossier), marqueurs de discordance, métadonnées
des chenaux (trajectoire, largeur, empreinte, âge, dépôt), zones sources et
leur déplétion, bilans et empreintes par période.

**Données intermédiaires supprimables après génération** : directions
d'écoulement et accumulation de chaque période (garder seulement les métriques),
charges sédimentaires transitoires, niveaux de lacs, tampons d'érosion/dépôt,
masques de travail. Les trajectoires des chenaux anciens sont conservées sous
forme compacte (polyligne + largeur + empreinte en bitset), pas comme champs
complets.

### 3.4 Représentation du sous-sol

#### Piles de strates

Chaque cellule possède une pile ordonnée du bas (roche mère) vers le haut
(dépôts récents). Une strate est un enregistrement compact :

| Champ | Type | Rôle |
|---|---|---|
| `eventId` | Uint16 | Identifiant de l'événement (période, chenal, crue) |
| `age` | Uint16 | Période géologique relative |
| `process` | Uint8 | Roche, chenal, barre, débordement, colluvion, lac, sol, discordance |
| `litho` | Uint8 | Gravier, sable, limon, argile, matière organique, socle |
| `thickness` | Float32 | Épaisseur (m) |
| `porosity` | Float32 | Porosité (pour la compaction et les volumes) |
| `goldFine` | Float32 | Masse d'or fin (g) |
| `goldCoarse` | Float32 | Masse d'or grossier (g) |
| `next` | Int32 | Chaînage de la pile (ou index dans un pool) |

Stockage en **tableaux de structures (SoA)** avec un pool global et un index de
sommet par cellule (`top: Int32Array`). On évite les objets JavaScript par
cellule. Ordre de grandeur : 26–30 octets par strate ; avec 6 à 12 strates par
cellule en moyenne, 10–25 Mo pour 65 536 cellules.

#### Discordances et troncatures

L'érosion retire des strates du sommet. Deux cas :

- **Érosion partielle** : l'épaisseur de la strate supérieure est réduite.
- **Érosion totale** : la ou les strates sont supprimées et un **marqueur de
  discordance** est inséré (processus `UNCONFORMITY`, âge de l'érosion, volume
  retiré). Les strates plus anciennes restent dessous.

Ainsi, une même colonne peut contenir plusieurs dépôts d'âges différents, des
lacunes et des surfaces d'érosion. L'ordre des âges est strictement croissant
du bas vers le haut ; toute violation est une erreur de test.

#### Exemple de colonne

```text
Roche mère (âge 0)
  └─ gravier de chenal P2 (âge 2, 0,8 m, or grossier)
       └─ DISCORDANCE (âge 3, 0,4 m érodés)
            └─ limon de débordement P3 (âge 3, 0,3 m, or fin)
                 └─ gravier de chenal P5 (âge 5, 1,1 m, or grossier)
                      └─ sol P7 (âge 7, 0,25 m)
```

#### Chenaux, terrasses et paléochenaux

Un **événement de chenal** conserve : `id`, période, trajectoire
(`Float32Array` de y par x), largeur, épaisseur, lithofaciès, empreinte
(bitset 256 × 256), or déposé, âge de début et de fin. Les strates de chenal
référencent `eventId`.

- **Terrasse** : chenal ou plaine abandonné, puis isolé par l'incision. Elle est
  identifiée par l'âge, l'élévation relative et l'empreinte de l'événement, pas
  par un simple seuil de surface.
- **Paléochenal enfoui** : chenal recouvert par des dépôts de débordement ou de
  lac. On le retrouve par `eventId` dans les strates et par son empreinte.
- **Enfouissement** : les dépôts jeunes recouvrent les anciens ; l'épaisseur
  au-dessus d'un chenal est la somme des strates postérieures.
- **Recoupement** : un chenal jeune peut éroder les strates anciennes dans son
  empreinte ; la troncature est enregistrée comme discordance.

### 3.5 Modèle de périodes

Les périodes ne sont **pas des années**. On utilise **6 à 12 périodes
représentatives** (8 par défaut), chacune avec une durée relative et un régime
climatique/tectonique. La séquence exacte est seedée, mais un schéma type est :

| Période type | Processus dominant | Effet attendu |
|---|---|---|
| P0 | Mise en place du socle et du relief initial | Roche mère, réseau naissant |
| P1 | Incision initiale | Vallée, premiers chenaux, libération d'or |
| P2 | Aggradation | Premiers dépôts de fond, débordements |
| P3 | Migration/avulsion | Chenaux abandonnés, premiers paléochenaux |
| P4 | Incision renouvelée | Terrasses, recoupement de dépôts |
| P5 | Aggradation fine | Enfouissement de chenaux, sols |
| P6 | Stabilisation | Sol, altération, conservation |
| P7 | Chenal moderne | Surface finale, lits actuels |

Chaque période peut contenir **2 à 4 sous-événements** (crues, avulsions)
pour la migration et le dépôt, sans simuler chaque année. Les paramètres de
période sont : `duration`, `baseLevelDrop`, `uplift`, `dischargeFactor`,
`sedimentSupplyFactor`, `avulsionRate`, `migrationRate`, `weatheringRate`.

### 3.6 Ordre des opérations pour chaque période

À chaque période, dans cet ordre :

1. **Héritage** : copier/référencer l'état précédent (surface, roche mère,
   strates, chenaux, sources, budgets).
2. **Forçage** : appliquer les paramètres de période (niveau de base, uplift,
   climat, débit, apport sédimentaire).
3. **Altération et versants** : production de régolithe, diffusion/creep,
   libération potentielle de sédiments et d'or.
4. **Hydrologie** : remplissage des dépressions/lacs, directions D∞/MFD,
   accumulation, débit, extraction du réseau et des largeurs de chenaux.
5. **Érosion** : stream-power sur la roche mère et les sédiments, érosion de
   berges, entrainement de la charge ; mise à jour des strates, troncatures et
   discordances ; production de sédiments et libération d'or.
6. **Transport et dépôt des sédiments** : routage aval par classes
   granulométriques, dépôt dans le chenal, les barres, la plaine d'inondation et
   les lacs ; mise à jour de la surface et des strates ; export à l'exutoire.
7. **Évolution des chenaux** : migration latérale, avulsion, abandon,
   formation de terrasses, enfouissement.
8. **Or** : transport avec les sédiments, dépôt dans les pièges, remobilisation
   de l'or érodé, mise à jour des sources et des bilans.
9. **Compaction et sol** : ajustement de la porosité/épaisseur, formation du sol.
10. **Enregistrement** : événements, bilans, masques, empreintes de période.

Les étapes 5 et 6 peuvent être subdivisées en 2–3 sous-pas pour la stabilité
numérique. L'or peut être routé dans la même passe que les sédiments, mais avec
des tableaux et des bilans séparés.

### 3.7 Érosion, transport, dépôt et conservation de la masse

#### Érosion

- **Roche mère** : `E = K_lith · A^m · S^n`, avec `m ≈ 0,5`, `n ≈ 1`,
  `K_lith` dépendant de la lithologie (`basement`). L'érosion produit un volume
  solide de sédiments et libère l'or des zones minéralisées.
- **Sédiments** : entrainement si la capacité de transport dépasse la charge ;
  érosion de berges liée au débit et à la courbure ; troncature des strates.
- **Versants** : diffusion/creep et production de régolithe, avec un apport
  contrôlé, pas de création arbitraire.

#### Transport et dépôt

- **Classes granulométriques** : 3 classes (limon/sable fin, sable, gravier).
  Chaque classe a sa vitesse de dépôt et sa capacité.
- **Capacité de transport** : `Qs_cap = k_t · Q · S` (ou proxy de type
  Engelund-Hansen simplifié), avec `Q` le débit et `S` la pente. Si la charge
  dépasse la capacité, dépôt ; sinon, entrainement du lit/des berges.
- **Dépôt** : lit de chenal, barres, plaine d'inondation (décroissance avec la
  distance au chenal), lacs (décantation fine), pièges rocheux.
- **Export** : la charge non déposée sort à l'exutoire et est comptabilisée.

#### Bilans et invariants

- **Roche** : `V_roche_érodée = V_sédiments_produits` (avec foisonnement
  `V_bulk = V_solide / (1 − φ)`).
- **Sédiments** : `V_produits + V_hérités = V_déposés + V_exportés + V_en_transit`.
- **Or** : `M_libéré + M_remobilisé = M_déposé + M_exporté + M_en_transit` ;
  `M_source(t+1) = M_source(t) − M_libéré`. Le remobilisé est un transfert
  interne : il ne doit pas être compté deux fois.
- **Colonnes** : `bedrockTop + Σ épaisseurs = surface` (tolérance numérique) ;
  aucune épaisseur ni masse négative ; âges croissants du bas vers le haut.
- **Tolérances** : erreur relative < 1e-6 par période et < 1e-4 sur le total,
  hors erreurs explicitement documentées (compaction, foisonnement, arrondis).

#### Approximations acceptables vs violations

Sont acceptables et documentées : porosité/foisonnement, compaction simple,
paramètres de transport empiriques, discrétisation D∞/MFD, classes
granulométriques limitées. Sont des **violations** : création de sédiments sans
érosion, or déposé sans source, épaisseur négative, strate au-dessus d'une
strate plus jeune, volume exporté non compté, double comptage du remaniement.

### 3.8 Cycle de l'or

1. **Sources** : zones minéralisées dans la roche mère, avec volume, teneur et
   masse finie. Placement contrôlé par la lithologie et des linéaments, pas
   uniformément au hasard.
2. **Libération** : proportionnelle à l'érosion de la roche mère ; la source se
   déplète. Une source peu érodée libère peu d'or.
3. **Transport** : deux classes, **or grossier** (transporté près du lit,
   déposé tôt) et **or fin** (transporté plus loin, halo et débordement). La
   charge aurifère est couplée à la charge sédimentaire.
4. **Dépôt** : efficacité de piégeage × disponibilité. Pièges : côté intérieur
   des méandres (courbure signée), seuils rocheux (courbure positive du toit),
   confluences, riffles/pools, blocs. **Aucun piège n'est garanti riche** : sans
   approvisionnement, il reste pauvre.
5. **Concentration verticale** : le gravier basal est winnowé ; l'or grossier
   s'accumule préférentiellement au contact de la roche mère, l'or fin peut
   rester dans les sables/limons au-dessus.
6. **Remobilisation** : l'érosion d'une strate ancienne libère son or dans la
   charge ; il peut être redéposé plus loin ou exporté.
7. **Conservation** : chaque gramme d'or est dans une source, une strate, la
   charge en transit ou l'export. Les bilans sont testés par période.

Les pay streaks et leurs halos **émergent** du couplage chenal/pièges/classes
granulométriques ; ils ne sont pas dessinés par une règle fixe.

### 3.9 Réalité, surface observable et future prospection

Trois niveaux sont séparés dès la conception :

- **`GeologyReality`** : état complet (strates, âges, or, sources, discordances).
  API interne, jamais exposée telle quelle au joueur.
- **`SurfaceObservation`** : topographie actuelle, chenal actif, sols,
  végétation, indices de surface. C'est ce que le joueur voit.
- **`ExplorationAPI`** (future, non implémentée) : sondages, prélèvements,
  analyses. Elle renverra des observations **bruitées et partielles** des
  strates et de l'or, avec incertitude. Aucun gameplay n'est développé ici.

La conception garantit que la vérité géologique existe et est interrogeable,
sans donner au joueur un accès direct aux teneurs.

### 3.10 Déterminisme et audit

- Un seul seed ; sous-flux `createRng(seed, "period:k/hydro")`,
  `.../erosion`, `.../sediment`, `.../gold` pour éviter les corrélations.
- Ordre d'itération stable (indices croissants), tie-breaks déterministes.
- Aucun `Math.random()`.
- Empreintes par période (surface, roche mère, strates, or, budgets) et
  rapport global ; conservation des empreintes legacy pour comparaison.
- Les différences entre moteurs JavaScript (fonctions trigonométriques) sont
  documentées ; les tests de reproductibilité portent sur le même environnement.

---

## 4. Compromis scientifiques explicites

| Compromis | Justification | Contrôle |
|---|---|---|
| Périodes représentatives, pas annuelles | Le temps géologique est long ; simuler chaque année n'apporte pas de réalisme utile au prototype | 6–12 périodes, durées relatives, sous-événements |
| D∞/MFD au lieu de Navier-Stokes | Un modèle 2D de fluide est hors de portée sur Android et inutile à l'échelle du jeu | Conservation de la masse, tests de connectivité |
| Capacité de transport empirique | Les formules completes demandent des paramètres inconnus | Calibration sur des ordres de grandeur, bilans |
| 3 classes granulométriques | Compromis entre réalisme et mémoire | Fractions massiques suivies |
| 2 classes d'or (fin/grossier) | Le tri granulométrique est le mécanisme clé des placers | Bilans par classe |
| Pas de diagenèse chimique, ni de permafrost/glace dans un premier temps | Complexité et paramètres non disponibles | Documenté ; extension ultérieure possible |
| Compaction simple | Les épaisseurs doivent rester cohérentes sans modèle géotechnique | Porosité = f(profondeur), masse conservée |
| Sources minéralisées simplifiées | Pas de modèle de gisement primaire complet | Volume, teneur, déplétion, contrôle structural |
| Discordances représentées par des marqueurs | Un vrai modèle d'érosion 3D serait trop lourd | Troncature + volume érodé enregistrés |

---

## 5. Coûts estimés en mémoire et en temps (Android)

Hypothèses : grille 256 × 256 (65 536 cellules), 8–12 périodes, 6–12 strates
par cellule en moyenne, tableaux typés, pas d'objets par cellule.

### Mémoire

| Poste | Estimation |
|---|---|
| Surface, roche mère, épaisseurs, champs hydro | 10–20 Mo |
| Strates (SoA, 26–30 o/strate, 6–12 strates/cellule) | 10–25 Mo |
| Piles (top/next), métadonnées d'événements | 2–5 Mo |
| Empreintes de chenaux/terrasses (bitsets) | 1–3 Mo |
| Sources, budgets, ledger, tampons de travail | 5–10 Mo |
| **Pic total estimé** | **30–60 Mo** (cible < 100 Mo) |

À titre de comparaison, des voxels 3D 256 × 256 × 64 avec 4–5 attributs
dépasseraient 100 Mo et seraient beaucoup plus lents, sans gain géologique
proportionnel.

### Temps

| Étape | Coût par période (estimation) |
|---|---|
| Hydrologie D∞/MFD + lacs + réseau | 0,1–0,3 s |
| Érosion et production sédimentaire | 0,1–0,3 s |
| Transport/dépôt + strates | 0,2–0,5 s |
| Or + remobilisation | 0,05–0,2 s |
| Compaction/enregistrement | 0,05–0,1 s |
| **Total pour 8–12 périodes** | **4–12 s typique, 20–30 s au pire** |

Ces estimations s'appuient sur les mesures GÉO-02A (hydrologie actuelle
~53 ms/passe, génération complète ~0,3–0,5 s) et sur l'ajout de processus. Elles
devront être validées sur un Android réel ; la priorité est le réalisme, pas une
durée stricte.

### Navigation après génération

L'état final est compact et en lecture seule. Les couches cartographiques sont
calculées à la demande (lazy), jamais à chaque image. Les requêtes de colonne
parcoursent quelques strates. Si nécessaire, la génération peut être lancée dans
un Web Worker pour ne pas bloquer l'interface ; ce point sera évalué en M7.

---

## 6. Plan de migration progressif

Chaque mission est indépendante, testable et conserve la référence legacy.

### M0 — Référence et banc d'essai A/B

- Figer l'ancien générateur (`src/legacy/` ou fonction `generateWorldLegacy`).
- Ajouter un commutateur `GEO_ENGINE=legacy|v2` (sans changer le comportement
  par défaut).
- Établir des empreintes et des métriques multi-graines de référence.
- Tests : legacy inchangé, comparaison reproductible.

### M1 — État stratigraphique et colonnes dynamiques

- Réalisé en GÉO-02D/M1 : `StrataStore`, `GeologyState`, `getColumn()`
  dynamique, dépôts datés, érosion, discordances et budgets.
- Reporté : adaptateur legacy → strates synthétiques pour l'interface et les
  tests d'affichage.
- Tests : push/query, ordre des âges, somme des épaisseurs, croissance sans
  limite arbitraire, conservation des volumes et de l'or.
- Aucun changement géologique legacy attendu ; générateur V2 non branché.

### M2 — Hydrologie évolutive

- Réalisé en GÉO-02E/M2 : `computeHydrology`, `HydrologyState` et
  `diffHydrology` dans `src/v2/`.
- Priorité-flood, MFD avec récepteur D8 dominant, accumulation, bassins,
  dépressions classées (`overflow`, `closed`, `artifact`), réseau de Strahler
  et bilan d'eau.
- Modes de bord `open` (défaut) ou `closed` avec exutoires explicites ;
  historique des réseaux par période et différences de captures.
- Tests : déterminisme, directions, absence de cycles, bassins, conservation
  de l'eau, dépressions, réseau et historique après modification du relief.
- Limites : pas de transport sédimentaire, de dépôt automatique, d'or, de
  terrasses ni de branchement V2. Détails : `docs/V2-HYDRO-M2.md`.
- Comparaison A/B des empreintes hydro : à faire lors du branchement du
  générateur V2.

### M3 — Érosion et production sédimentaire

- Réalisé en GÉO-02F/M3 : `computeErosionPlan`, `applyErosionPlan`,
  `erodeTerrain`, `ErosionState` et `SedimentLedger` dans `src/v2/`.
- Stream power fondé sur le débit et la pente M2, profondeur potentielle
  `baseDepth × P`, résistance lithologique, plafonds par période.
- Incision verticale du haut vers le bas, partielle ou complète, multi-strates,
  puis érosion de roche mère après épuisement des sédiments.
- Érosion latérale limitée aux berges hors réseau ; aucun transport ni dépôt.
- Registre sédimentaire avec volume en place, volume solide, masse, or
  fin/grossier, origine, lithologie, classe, mécanisme, événement et période.
- Séquence en une passe : hydrologie → plan → application → surface → recalcul
  hydrologie → événements et bilans.
- Tests : plan d'érosion, meubles/roche mère, partiel/complet/multi-strates,
  relief et réseau, conservation volumes/masses/or, déterminisme
  multi-événements, érosion latérale, topographies et cas limites, interface
  M4.
- Limites : pas de transport, dépôt, export, tri granulométrique,
  concentration aurifère, déplétion de sources, terrasses ni paléochenaux ;
  roche mère stérile ; performances Android non mesurées. Détails :
  `docs/V2-EROSION-M3.md`.

### M4 — Transport, dépôt et strates

- Réalisé en GÉO-02G/M4 : `computeTransportCapacity`, `routeSediment`,
  `SedimentTransportLedger` et `SedimentationState` dans `src/v2/`.
- Capacité fondée sur le débit, la pente et la classe granulométrique ;
  distinction suspension/charriage ; tri émergent fin/grossier.
- Routage D8 sur le réseau réel, capacité partagée par cellule/classe/période,
  dépôt de l'excédent, transport du reste.
- Dépôt chenal/barre/plaine/lac/bassin fermé, export explicite aux exutoires,
  stocks en transit entre périodes.
- Création de strates datées avec événement de dépôt, source d'érosion,
  classe, mode de transport et environnement ; recalcul hydrologique après
  dépôt.
- Tests : capacité débit/pente/granulométrie, réseau et tri, faibles énergies/
  lacs/bassins fermés, strates datées et volumes, relief/hydrologie,
  conservation matière/or/exports/transit, déterminisme multi-événements/
  topographies, historique et interface M5.
- Limites : routage D8 sans MFD, pas de remobilisation des dépôts, pas de tri
  préférentiel de l'or, capacités de calibration, croissance du nombre de
  strates, reprise via `processedCount`, performances Android non mesurées.
  Détails : `docs/V2-SEDIMENTATION-M4.md`.

### M5 — Chenaux, terrasses et paléochenaux

- Réalisé en GÉO-02H/M5 : `detectAbandonedReaches`,
  `describePaleochannelCells`, `analyzePaleochannelPreservation`,
  `detectTerraceCandidates`, `analyzeTerracePreservation`,
  `collectChannelBody`, `collectTerraceSurface` et `GeomorphologyState` dans
  `src/v2/`.
- Abandon déduit de deux périodes finales de l'hydrologie réelle : débit
  résiduel, longueur minimale et changement de flux obligatoire ; distinction
  capture/avulsion.
- Corps de paléochenal fondé sur les strates `CHANNEL`/`BAR`, avec axe,
  géométrie, périodes d'activité, enfouissement calculé depuis les colonnes,
  érosion partielle ou complète, réactivation et recoupement.
- Terrasses issues des anciennes surfaces alluvionnaires `CHANNEL`/`BAR`/
  `OVERBANK`, avec hauteur relative par rapport au chenal actif et types
  érosion/accumulation/mixte.
- Préparation M6 : cellules de gravier, contact roche mère, épaisseur du corps,
  or fin/grossier, strates de remplissage/couverture et phases de remaniement.
- Tests : détection synthétique et hydrologie réelle, chenal resté actif,
  seuils, enfouissement, érosion/destruction, réactivation/chronologie,
  terrasses, conservation matière/or, déterminisme, rafraîchissement,
  validation et historique vide.
- Limites : composantes 8-connexes, pas de migration latérale explicite, fusion
  possible de terrasses à altitude identique, pas de branchement V2. La
  remobilisation et la concentration de l'or sont traitées par M6.
  Détails : `docs/V2-PALEO-M5.md`.

### M6 — Cycle de l'or couplé

- Réalisé en GÉO-02I/M6 : `GoldSourceLedger`, `classifyGoldTraps`,
  `concentrateGoldInTraps` et `GoldCycleState` dans `src/v2/`.
- Sources finies dans la roche mère avec déplétion, libération proportionnelle
  au volume rocheux réellement érodé, avant l'ingestion M4.
- Or fin/grossier transporté avec les paquets sédimentaires M4 ; remaniement des
  strates aurifères anciennes sans double comptage.
- Pièges dérivés de M5 (paléochenaux, terrasses, graviers, contacts de roche
  mère, creux du toit) ; concentration locale par redistribution verticale,
  sans multiplicateur de masse ; un piège sans approvisionnement reste pauvre.
- Conservation vérifiée : or initial = stocké + transit + exporté + en attente
  + restant en source, séparément pour l'or fin et grossier.
- Tests : sources, libération, budgets M3/M4, transport fin/grossier,
  classification M5, concentration, pièges stériles, gravier basal,
  remaniement, or enfoui/réactivé, conservation avec exports/transit,
  compatibilité M5, déterminisme multi-cycles, erreurs et API/événements.
- Limites : placement des sources fourni par l'appelant, concentration
  post-dépôt simplifiée, pas de remise en suspension sélective sans érosion,
  poids de pièges non calibrés, pas de branchement V2. Détails :
  `docs/V2-GOLD-CYCLE-M6.md`.

### M7 — Orchestrateur, calibration, Android et interface

- Réalisé en GÉO-02J/M7 : `runV2Simulation`, état initial déterministe,
  séquence complète M1–M6, diagnostic, export, benchmark et calibration
  multi-graines. V2 reste expérimental et non branché.
- Mesures Node.js sur plateforme `android/arm64` : 64×64×6 périodes ~3,7 s sans
  validation par période, ~6,8 s avec ; 256×256×4 ~9,6 s ; 256×256×6 ~20,2 s.
  Mémoire après exécution à 256×256×6 : ~732 Mo RSS, au-dessus de la cible
  Android. Aucune mesure dans l'application Android native.
- Restent à faire : comparaison A/B legacy/V2 sur ≥ 10 graines avec métriques
  géologiques, réduction mémoire (compaction des strates et libération des
  historiques), mesure sur appareil réel, adaptation de l'interface aux strates
  datées et branchement explicite dans `pipeline.js`.
- Les empreintes legacy restent figées ; `audit/legacy-reference.json` n'est
  pas régénéré.

Chaque mission doit être validée avant la suivante. Aucune ne doit modifier
simultanément plusieurs systèmes.

---

## 7. Critères de validation géologique

### Invariants de matière

- Roche érodée = sédiments produits (aux approximations près).
- Sédiments : produits + hérités = déposés + exportés + en transit.
- Or : libéré + remobilisé = déposé + exporté + en transit ; source déplétée.
- Aucune épaisseur/masse négative ; aucune création d'or ou de sédiment.

### Stratigraphie

- Âges strictement croissants du bas vers le haut.
- Discordances enregistrées avec volume érodé.
- `bedrockTop + Σ épaisseurs = surface`.
- Paléochenaux retrouvables par `eventId` et profondeur.

### Hydrologie et géomorphologie

- Réseau connecté à l'exutoire, sans cycle ; fraction de dépressions comblées
  faible (< 5–10 %).
- Tronc principal à ≤ 3 cellules de l'axe de la vallée sur > 90 % des coupes.
- Terrasses : 10–30 % de la vallée (et non 64–81 %), risers < 1 m/m.
- Chenaux non bridés aux bornes ; sinuosité 1,2–2,0.
- Lit majeur moderne dominant, plaines et barres crédibles.

### Or

- Largeur de pay streak 8–30 m (et non 1–3 cellules), avec halo de fin.
- Concentration préférentielle au contact de la roche mère.
- Pièges favorables mais pauvres si l'approvisionnement est insuffisant.
- Or enfoui sous des dépôts récents, retrouvable dans les strates.
- Bilan d'or exact et remobilisation cohérente.

### Diversité et comparaison

- ≥ 10 graines : distributions de richesses, terrasses, paléochenaux,
  largeurs de pay streak ; pas seulement des empreintes.
- Comparaison A/B legacy/v2 sur les mêmes graines, avec métriques géologiques.

### Performance et déterminisme

- Génération ≤ 30 s sur Android cible (objectif 5–20 s typique).
- Mémoire < 100–150 Mo.
- Navigation fluide après génération.
- Même seed → mêmes empreintes ; aucun `Math.random()`.

---

## 8. Risques et questions ouvertes

- **Calibration** : les paramètres d'érosion/transport devront être ajustés
  pour produire des teneurs et des volumes plausibles sans créer d'artefacts.
- **Stabilité numérique** : limiter l'érosion/dépôt par sous-pas, éviter les
  épaisseurs négatives et les oscillations.
- **Croissance des strates** : plafonner/compacter les piles si nécessaire,
  sans perdre les événements majeurs.
- **Mémoire Android** : valider sur un appareil réel ; réduire la grille ou
  fusionner des strates si le budget est dépassé.
- **Temps de génération** : accepté jusqu'à plusieurs dizaines de secondes,
  mais l'interface doit rester utilisable (worker ou écran de progression).
- **Interface** : passer d'un modèle à 5 couches à des strates datées demandera
  une adaptation de `columnView` et des légendes.
- **Déterminisme inter-appareils** : documenter les différences possibles de
  fonctions mathématiques ; les empreintes de référence sont locales.
- **Périmètre** : permafrost, glaciations, diagenèse et prospection restent hors
  mission ; la conception doit les rendre possibles sans les implémenter.

---

## 9. Conclusion et décision demandée

L'architecture recommandée est un **2,5D événementiel** : grille de surface
pour l'évolution hydro-géomorphologique, piles de strates datées par cellule
pour l'histoire, métadonnées de chenaux pour les paléochenaux et terrasses, et
bilans de matière à chaque période. Elle remplace l'assemblage actuel par une
véritable succession héritée, sans imposer les cinq couches actuelles, sans
voxels 3D coûteux et sans physique inutilement lourde.

La mise en œuvre devait être **progressive** (M0–M7), avec conservation du
générateur legacy et comparaison A/B à chaque étape. La conception a été
validée par M0 ; les fondations M1, l'hydrologie M2, l'érosion M3, la
sédimentation M4, la géomorphologie M5, le cycle de l'or M6 et l'orchestrateur
expérimental M7 sont réalisés et testés localement. Le branchement jouable, la
comparaison A/B complète, la mesure mémoire sur appareil réel et l'interface
des strates datées restent des étapes ultérieures.
