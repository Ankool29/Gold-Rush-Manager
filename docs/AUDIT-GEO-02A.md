# Audit de réalisme géologique — GÉO-02A

**Projet** : Gold Rush Manager — générateur de placers aurifères
**Version auditée** : prototype GÉO-01 / 0.1.0
**Statut** : diagnostic en lecture seule. Aucun fichier du générateur, de la
simulation ou de l'interface n'a été modifié.
**Méthode** : lecture du code (`src/gen`, `src/sim`, `src/gold`, `src/geo`),
campagne de mesures sur **12 graines** (`yukon-1901`, `klondike-1898`,
`eldorado-1900`, `dawson-1902`, `thistle-creek-7`, `sixty-mile-11`,
`carmack-1903`, `indian-river-5`, `sulphur-creek-9`, `stewart-river-3`,
`white-channel-1`, `bonanza-creek-42`), sans validation de terrain.
**Référence de cadrage** : D-01 (crédible, pas validé scientifiquement),
D-08 (déterminisme), D-09 (séparation des modules).

Ce rapport ne propose pas une physique lourde : toutes les pistes restent
procédurales, déterministes, en JavaScript pur sur tableaux typés 256 × 256,
compatibles Android/Termux et sans dépendance nouvelle.

---

## 1. Synthèse exécutive

Le simulateur est **cohérent, déterministe et rapide** (~0,27–0,49 s par monde,
moyenne ~0,36 s). Il produit des paysages crédibles à l'échelle du prototype :
vallée principale ouest→est à profil concave, affluents, trois phases de
chenaux, colonnes à cinq couches, bilan d'or exact et teneurs dans un ordre de
grandeur plausible.

Les écarts de réalisme les plus visibles ne sont pas des erreurs de calcul mais
des **choix de représentation** :

| Mécanisme | Verdict | Constat principal |
|---|---|---|
| 1. Cours d'eau | Partiel | Réseau D8 sur relief comblé : ~30 % du domaine en dépressions remplies, tronc souvent hors de la vallée creusée |
| 2. Chenaux / terrasses | Faible | Chenaux bridés aux bords de vallée (jusqu'à 94 % des x), terrasses sur 64–81 % de la « vallée », marches verticales jusqu'à ~39 m |
| 3. Or (érosion/transport/dépôt) | Partiel | Or confiné à un ruban de 1–3 cellules (4–12 m), **zéro** au-delà de 8 m hors colluvion marginale |
| 4. Roche mère / pièges | Faible | Lithologie décorative (`basement` inutilisé), sources sans contrôle structural, pièges = simple laplacien |
| 5. Couches de sédiments | Faible | Recettes analytiques sans bilan sédimentaire ; remplissage local 12–34× l'érosion locale |
| 6. Cohérence / diversité | Correct | Bonne variabilité spatiale entre graines (r ≈ 0,03), mais archétype structural figé |

### Les cinq améliorations prioritaires (détail § 8)

1. **Élargir et disperser les dépôts d'or** (ruban → pay streak + halo de fin) —
   coût faible, impact maximal.
2. **Corriger les terrasses et les versants** (masque, surfaces, risers) —
   coût faible à moyen, impact fort.
3. **Libérer les chenaux** (planforme, migration, érosion latérale, courbure
   signée) — coût moyen.
4. **Conditionner l'hydrologie** (dépressions, accumulation, cohérence avec la
   vallée) — coût moyen, le plus structurant.
5. **Introduire un contrôle géologique** (lithologie, structures, pièges
   discrets, halo conservatif) — coût moyen.

---

## 2. Ce qui fonctionne déjà bien

- **Déterminisme et auditabilité** : PRNG seedé, aucun `Math.random()`,
  empreintes par étape (`src/audit/ledger.js`).
- **Bilan d'or exact** : or libéré = or déposé + or en transit, recyclage
  interne sans création ; les tests le vérifient.
- **Profil longitudinal** : la vallée principale descend d'environ 31,9 m sur
  1 020 m (pente ~3,1 %), valeur plausible pour un cours d'eau de montagne.
- **Ordres de grandeur des teneurs** : sur les cellules aurifères de la vallée
  (12 graines), p50 ≈ 0,012–0,073 g/m³, p90 ≈ 0,32–1,45, p99 ≈ 1,35–8,44,
  max ≈ 4,5–24,3 g/m³ ; cohérent avec des placers riches.
- **Concept des trois phases** : niveaux de base décroissants, chenaux anciens
  conservés, terrasses — bonne base pédagogique.
- **Colonnes compactes** : cinq couches, lithologie, granulométrie, tri,
  porosité, teneur calculée couche par couche.
- **Performance** : relief ~19 ms, hydrologie ~53 ms par passe, érosion ~37 ms,
  colonnes ~24 ms, transport d'or ~3 ms ; trois analyses hydro + génération
  complète ≈ 0,27–0,49 s (mesures locales, Node.js).

---

## 3. Mécanisme 1 — Formation et évolution des cours d'eau

### 3.1 Ce que le simulateur représente réellement

- Relief de hauts plateaux par bruit fractal (`src/gen/relief.js:9-16`), vallée
  principale ouest→est au tracé sinusoïdal, profil longitudinal concave en
  `(1-t)^1.45` (`relief.js:30-36`), quatre affluents latéraux confluant vers le
  thalweg (`relief.js:40-69`), lissage final.
- Remplissage des dépressions par priorité-flood, directions D8, accumulation
  de flux (`src/gen/hydro.js`).
- Érosion de la roche mère par stream-power `k·√accumulation·pente` plus
  diffusion laplacienne, 30 itérations (`src/sim/erosion.js`).
- Trois phases de chenaux à niveaux de base décroissants
  (`src/sim/channels.js`).

### 3.2 Ce qui est simplifié

- **D8 strict** : une seule direction de descente par cellule ; 60,3 % des
  directions sont diagonales. L'accumulation compte des cellules, pas des
  aires, et la pente d'érosion est divisée par la maille `C` même pour un pas
  diagonal (`C√2`), ce qui surestime d'environ 41 % l'incision sur les trajets
  diagonaux.
- **Pas d'hydraulique réelle** : la « vitesse » est un proxy `√pente`
  (`src/sim/goldTransport.js:89-93`), sans Manning, rugosité, débit, crue ni
  régime variable.
- **Pas de sédiments** : l'érosion ne produit pas de volume sédimentaire et ne
  suit pas la lithologie ; la diffusion est uniforme.
- **Phases = états, pas de temps** : aucune durée, aucun cycle d'aggradation /
  incision, aucun changement de niveau de base externe.

### 3.3 Ce qui est absent ou géologiquement peu crédible

1. **Environ 30 % du domaine est en dépressions fermées comblées** par
   priorité-flood (27–33 % selon la graine ; ~23 % après érosion). Profondeur
   médiane 1,9–2,5 m, p90 6,4–7,3 m, max 11–15 m. Seules 4–10 % de ces cellules
   sont dans la vallée : ce sont surtout des **cuvettes de plateau**.
   Conséquence : les directions D8 y sont des artefacts de l'ordre de
   remplissage, et l'érosion y est quasi nulle (pente nulle sur les surfaces
   comblées).
2. **Le tronc D8 n'est pas ajusté à la vallée creusée.** En traçant le tronc
   (plus forte accumulation) depuis l'exutoire principal, il s'écarte de l'axe
   de la vallée de **12,5 à 38,9 cellules en moyenne** (50–156 m) ; seules
   25–68 % des coupes transversales ont le tronc à ≤ 3 cellules de l'axe. Autrement
   dit, le « réseau hydro » et la « vallée » racontent souvent deux rivières
   différentes. Le rapport GÉO-01 affirmait que le réseau s'installe dans les
   vallées creusées : c'est vrai localement, pas sur l'ensemble du tracé.
3. **Pas d'exutoire unique.** Toutes les cellules du bord est sont des graines
   de priorité-flood (`hydro.js:12-17`). L'exutoire principal capte 76,5–93,4 %
   du domaine, le reste sort par d'autres cellules du bord est, à des altitudes
   différentes. Le domaine est donc un ensemble de bassins juxtaposés, pas un
   bassin versant unique.
4. **Affluents décoratifs** : quatre affluents, alternance nord/sud, tracés
   sinusoïdaux, sans hiérarchie (pas d'affluent d'affluent). Les angles de
   confluence mesurés vont de 2° à 90°, souvent proches de 0° ou 90°, rarement
   dans la plage naturelle 30–60°.
5. **Aucun lac, aucune zone d'inondation** : les cuvettes comblées ne sont pas
   représentées comme des plans d'eau ; le débit et la largeur ne dépendent pas
   de l'accumulation.
6. **Cohérence amont/aval limitée** : les chenaux P1–P3 utilisent `zMain`
   (profil d'avant érosion) et ne sont pas dérivés du réseau D8 ; le tracé du
   chenal « moderne » P3 peut être éloigné du tronc hydrologique.

### 3.4 Améliorations possibles et coût

| Amélioration | Effet | Coût complexité | Coût perf. |
|---|---|---|---|
| Réduire les cuvettes (moins de bruit de fond de vallée, pente régionale, ou *breaching* au lieu du remplissage) | Moins de surfaces plates artificielles, érosion plus crédible | Faible (~30–60 lignes) | Négligeable |
| Remplacer D8 par D∞/MFD avec accumulation pondérée par l'aire | Directions plus naturelles, érosion moins anisotrope | Moyen (~80–150 lignes) | +30–80 ms |
| Faire dériver les chenaux du tronc D8 (ou les y rattacher) | Une seule rivière cohérente entre couches | Moyen | +quelques ms |
| Ajouter un terme de transport sédimentaire et un niveau de base externe | Vallée et terrasses explicables | Élevé (~200–400 lignes) | +10–20 % |
| Affluents hiérarchiques et angles contrôlés | Réseau plus dendritique | Faible-moyen | Négligeable |

---

## 4. Mécanisme 2 — Anciens chenaux et terrasses alluviales

### 4.1 Ce que le simulateur représente réellement

- Trois trajectoires sinusoïdales indépendantes, bornées au fond de vallée
  (`channels.js:6-25`).
- Masques P1/P2 pour la carte des anciens chenaux (`channels.js:27-41`).
- Empilement analytique des surfaces de dépôt : pour chaque cellule, les
  candidats des chenaux proches sont triés par niveau, puis `t2`/`t3` sont
  déduits de l'écart entre le toit de roche mère et les niveaux candidats
  (`columns.js:81-126`).
- Terrasses = cellules de vallée dont la surface dépasse le niveau moderne de
  plus de 1,5 m (`pipeline.js:79-93`).

### 4.2 Ce qui est simplifié

- **Une ligne par phase**, largeur constante (2,6–3,4 cellules), pas de bras
  morts, pas de tresses, pas d'avulsion libre.
- **Terrasses constructionnelles** : ce sont des surfaces empilées, pas des
  lambeaux d'érosion latérale. Les dépôts antérieurs ne sont jamais tronqués
  (sauf 60 % de l'or recyclé dans l'emprise de la phase suivante).
- **Pas de migration de méandre** : chaque phase repart d'une sinusoïde
  indépendante ; il n'y a pas de déplacement progressif du chenal.
- **Pas de riser explicite** : la marche de terrasse est un saut de surface
  entre cellules voisines.

### 4.3 Ce qui est absent ou géologiquement peu crédible

1. **Le paramètre `meanderAmp` est saturé par le clamp.** Les chenaux sont
   autorisés dans une bande de ±(9,1 − largeur) ≈ ±5,7 cellules autour de l'axe.
   Résultat mesuré : P1 est au contact des bornes pour **78–94 %** des x, P2
   pour 54–92 %, P3 pour 43–68 %. Les chenaux sont donc des lignes presque
   parallèles à l'axe, collées aux bords de la bande, et non des méandres
   libres. La sinuosité des tracés (1,23–1,46) est proche de celle de la vallée
   (1,25–1,39).
2. **Les trois phases se superposent** : écart moyen P1–P2 ≈ 6,2 cellules,
   P2–P3 ≈ 6,1, P1–P3 ≈ 5,5 ; chevauchement (|Δy| ≤ largeur) dans 37–40 % des
   x. La « migration » entre phases est faible et se fait dans la même bande,
   pas à travers la plaine.
3. **Terrasses sur 64–81 % de la « vallée »**, avec une hauteur médiane de
   4,7–5,1 m et un p90 de 13–17,5 m au-dessus du niveau moderne. C'est trop :
   la plaine d'inondation moderne devrait dominer, les terrasses être des
   lambeaux minoritaires. De plus, **50–61 % des cellules classées terrasse ont
   un toit de roche mère > 3 m au-dessus du thalweg** : le masque inclut des
   versants rocheux, pas seulement des surfaces alluviales.
4. **Marches verticales irréalistes** : entre cellules adjacentes de la vallée,
   p50 ≈ 0,35–0,44 m (correct), mais p90 ≈ 2,4–3,2 m, p99 ≈ 9,8–12,2 m et max
   ≈ 20,8–38,7 m pour une maille de 4 m. On obtient des falaises de plusieurs
   dizaines de mètres à l'intérieur de la vallée, là où un riser de terrasse
   réaliste fait plutôt 1–5 m.
5. **Pas de recoupement de méandre / oxbow** : les « anciens chenaux » sont les
   tracés théoriques des phases, pas des formes abandonnées par recoupement.
6. **Les anciens chenaux ne sont pas un faciès identifiable** dans les colonnes :
   P1/P2 partagent la même lithologie L2/L3 que P3 ; seul le masque de carte les
   distingue.

### 4.4 Améliorations possibles et coût

| Amélioration | Effet | Coût complexité | Coût perf. |
|---|---|---|---|
| Desserter le clamp et générer P(k+1) par migration de P(k) + avulsion occasionnelle | Méandres réels, chenaux abandonnés crédibles | Moyen (~100–200 lignes) | +quelques ms |
| Éroder/tronquer les dépôts antérieurs dans l'emprise du nouveau chenal | Stratigraphie cohérente (surfaces d'érosion) | Moyen | O(N²) |
| Redéfinir la terrasse : dépôt fluviatile + niveau proche d'une phase, exclure les versants | Fraction de terrasse réaliste | Faible (~40–80 lignes) | Négligeable |
| Lisser les surfaces avec limiteur de pente (Δz max ~1,5–2 m/cellule) | Risers crédibles, pas de falaises | Faible | O(N²) |
| Courbure signée (dépôt côté intérieur) et barres de méandre | Morphologie de barre | Faible-moyen | Négligeable |

---

## 5. Mécanisme 3 — Érosion, transport et dépôt de l'or

### 5.1 Ce que le simulateur représente réellement

- Cinq sources de veines dans le bassin, masse finie, libération 85 %
  (`src/gold/sources.js`).
- Transport colluvial par marche D8 jusqu'à la vallée, avec fuite de 0,15 % par
  pas (`goldTransport.js:34-57`).
- Transport le long du chenal de la phase active, dépôt selon une fraction
  `f` dépendant de la pente (proxy de vitesse), du laplacien du toit de roche
  mère (pièges) et de la courbure (`goldTransport.js:81-120`).
- Dépôt 60 % au centre du chenal, 20 % sur chacune des deux cellules voisines.
- Répartition 88 % dans L2 (« gravier de base ») et 12 % dans L3
  (`columns.js:120-126`).
- Recyclage de 60 % de l'or de la phase précédente dans l'emprise de la phase
  suivante (`goldTransport.js:17-32`).

### 5.2 Ce qui est simplifié

- **Or monogranulométrique** : aucune classe de taille, aucun tri hydraulique,
  aucune différence de transport entre or fin et pépites.
- **Pas de seuil d'entraînement ni de remise en suspension** : une fois déposé,
  l'or reste (hors recyclage de phase).
- **Dépôt 1D** : le long de la ligne de chenal, avec deux voisins uniformes ;
  pas de noyau de dépôt latéral continu.
- **Vitesse proxy** sans Manning, sans crue, sans variation de débit.
- **Sources affectées aux phases en tourniquet** (source 0→P1, 1→P2, 2→P3,
  3→P1, 4→P2) : la chronologie des apports est arbitraire.
- **Recyclage fixe à 60 %**, sans érosion totale du dépôt antérieur.

### 5.3 Ce qui est absent ou géologiquement peu crédible

1. **Ruban d'or trop étroit et à bord net.** Le profil transversal mesuré
   (distance à la ligne de chenal) donne : d = 0 → 0,19–0,38 g/m³ ; d = 1 →
   0,07–0,13 ; **d = 2 à 7 → 0,000**. L'or est donc limité à 3 cellules
   (12 m) de large, avec une coupure brutale à 8 m. Seules les cellules de
   colluvion marginale (d ≥ 8) contiennent des traces. Un pay streak réel a une
   largeur de plusieurs mètres à dizaines de mètres et un halo de fin.
2. **La majorité de la vallée est stérile** : 9–13 % seulement des cellules de
   vallée portent > 1 mg d'or ; p50 et p90 de `payGrade` sur **toute** la
   vallée valent 0 (moyenne 0,017–0,039 g/m³). Les percentiles du rapport
   GÉO-01 (p90 ≈ 0,9 ; p99 ≈ 6 ; max ≈ 23 pour `yukon-1901`) décrivent les
   **cellules aurifères**, pas l'ensemble de la vallée : p90 = 0,887,
   p99 = 5,98, max = 22,81 sur ces cellules. La distinction de population doit
   être explicite.
3. **Pas de concentration verticale** : dans L2, l'or est réparti uniformément
   sur toute l'épaisseur (jusqu'à 1,4 m). Les placers réels concentrent l'or au
   contact de la roche mère (derniers 0,2–0,5 m) et dans les graviers de fond,
   pas uniformément.
4. **Pièges peu sélectifs** : le multiplicateur `trap` est le laplacien absolu
   du toit (`goldTransport.js:122-133`), ramené dans [0,8 ; 1,9] ; sa moyenne
   est 1,46, ce qui revient à moduler faiblement un dépôt déjà piloté par la
   pente. Il ne distingue pas seuils rocheux, marmites, confluences ou blocs.
5. **Courbure quasi inactive et symétrique** : `|ycPrev + ycNext − 2·yc|`
   (`goldTransport.js:96`) est toujours positive ; le dépôt est ajouté aux deux
   berges. La courbure moyenne (0,21–0,30 cellule) ne contribue qu'à environ
   0,01–0,015 de fraction, soit ~1 point de pourcentage, et le clamp des
   chenaux réduit encore cette contribution.
6. **Recyclage effectif très variable** (1–34 % de l'or libéré selon la graine)
   parce qu'il dépend du chevauchement des tracés ; il n'y a pas d'érosion des
   sédiments, donc pas de véritable remaniement.
7. **Or colluvial élevé** : 8,7–18,2 % de la masse totale (0,70–1,06 kg) sur
   seulement 291–377 cellules, avec des valeurs par cellule très faibles. C'est
   défendable pour un placage éluvionnaire, mais ce n'est pas distingué du
   placage alluvial dans les colonnes.
8. **Halo de roche mère non conservatif** : `veinGoldInBedrock` plafonne à
   3,5 g/m³ au centre d'une source, indépendamment de la masse de la source et
   de la phase ; ce n'est pas une fraction résiduelle de la masse libérée.

### 5.4 Améliorations possibles et coût

| Amélioration | Effet | Coût complexité | Coût perf. |
|---|---|---|---|
| Noyau de dépôt latéral (kernel exponentiel/gaussien, λ lié à la largeur et à la courbure) | Pay streak large et halo, fin du ruban 1 cellule | Faible (~60–120 lignes) | +<5 ms |
| Deux classes granulométriques (grossier près du chenal, fin dispersé) | Tri et halo de fin crédibles | Faible-moyen | +quelques ms |
| Concentration verticale dans L2 (poids basal, ex. 70 % sur les 30 % inférieurs) | Teneur au contact roche mère | Faible | Négligeable |
| Courbure signée + dépôt côté intérieur uniquement | Barres de méandre | Faible | Négligeable |
| Seuil d'entraînement et remise en suspension | Transport plus physique | Moyen | +quelques ms |
| Halo de roche mère conservatif (fraction de la masse source) | Bilan et crédibilité | Faible | Négligeable |

---

## 6. Mécanisme 4 — Influence de la roche mère et pièges naturels

### 6.1 Ce que le simulateur représente réellement

- Toit de roche mère érodé (`erodeBedrock`), diffusé et incisé.
- Pièges = laplacien absolu du toit de roche mère.
- Sources placées aléatoirement dans le bassin, à distance de la vallée,
  uniquement si elles atteignent la vallée par D8 (`sources.js`).
- Halo de veine dans la roche mère (`columns.js:202-213`).
- Saprolite hors vallée, épaisseur dépendant de la pente
  (`columns.js:128-135`).

### 6.2 Ce qui est simplifié

- **Lithologie décorative** : `basement` est calculé (`columns.js:56,64`) mais
  **jamais utilisé** pour l'érodibilité, la fertilité en or ou les pièges.
  L'érosion est uniforme quel que soit le socle.
- **Pas de structures** : ni failles, ni cisaillements, ni linéaments, ni
  contacts lithologiques. Les sources sont placées sans contrôle géologique.
- **Piège = topographie** : le laplacien du toit mesure des creux et des seuils,
  mais sans orientation, sans échelle de longueur et sans lien avec la
  lithologie.
- **Pas de « faux bedrock »** (argile compacte, hardpan), pas de blocs, pas de
  bois, pas de marmites.

### 6.3 Ce qui est absent ou géologiquement peu crédible

1. **La roche mère n'influence pas la minéralisation** : n'importe quel point
   du bassin peut recevoir une source, indépendamment du socle. Les sources
   sont toujours au nombre de 5, avec des phases toujours réparties 2/2/1, dans
   la partie ouest/centrale (x ∈ [22, 166], soit les deux tiers ouest), à
   32–131 cellules (128–524 m) de la vallée, avec un rayon de 7–10 cellules.
2. **Les pièges ne sont pas discrets** : le champ de laplacien est lissé et
   borné ; il ne crée pas de sites préférentiels nets (seuil rocheux, confluence,
   rétrécissement). La courbure, seul vrai piège morphologique, est symétrique
   et faible (§ 5.3).
3. **Pas de contrôle structural de la dispersion** : aucun alignement de
   sources, aucune relation entre sources et affluents (les sources peuvent
   être dans un interfluve et rejoindre la vallée par un chemin D8 quelconque).
4. **Halo non conservatif** et non relié à la masse de la source (§ 5.3).
5. **Altération et saprolite** : la saprolite est absente de la vallée
   (`t1 = 0` dans 100 % des cellules de vallée), alors qu'un socle altéré sous
   les alluvions est fréquent ; hors vallée, l'épaisseur dépend seulement de la
   pente et du bruit.

### 6.4 Améliorations possibles et coût

| Amélioration | Effet | Coût complexité | Coût perf. |
|---|---|---|---|
| Utiliser `basement` pour l'érodibilité et la fertilité (probabilité de source) | Socle et minéralisation cohérents | Faible-moyen (~50–100 lignes) | Négligeable |
| Champ de linéaments (bruit anisotrope) contrôlant les sources | Sources alignées, crédibles | Faible | Négligeable |
| Pièges discrets : seuils (courbure positive du toit), confluences, rétrécissements | Concentration localisée réaliste | Moyen (~80–150 lignes) | +quelques ms |
| Halo conservatif et relié à la source | Bilan et lecture géologique | Faible | Négligeable |
| Saprolite sous alluvions et altération différentielle | Colonnes plus crédibles | Faible | Négligeable |

---

## 7. Mécanisme 5 — Formation des couches de sédiments

### 7.1 Ce que le simulateur représente réellement

- Cinq couches : roche mère, saprolite, gravier de base, graviers/sables de
  barre, limon/sol (`src/core/config.js:47-54`).
- En vallée : `t1 = 0`, `t2 ∈ [0,15 ; 1,4] m`, `t3 ≥ 0,1 m`,
  `t4 ∈ [0,2 ; 0,5] m` (réduit de moitié sur les terrasses).
- Hors vallée : saprolite liée à la pente, colluvion, ruissellement, sol.
- Propriétés par lithologie : granulométrie, tri, porosité, densité,
  composition textuelle.

### 7.2 Ce qui est simplifié

- **Recettes analytiques** : les épaisseurs sont posées par formules et bruit,
  sans production, transport ni dépôt sédimentaire.
- **Pas de compaction ni de diagenèse** : la porosité est constante par
  lithologie, indépendante de la profondeur.
- **Pas de faciès latéraux** : une cellule = une lithologie par couche ; pas de
  passage chenal/barre/plaine dans la même cellule, pas de litage.
- **Pas de matière organique, de permafrost, ni d'histoire glaciaire** — alors
  que le contexte « Yukon » s'y prêterait.
- **Convention de toit** : hors vallée, `bedrockFinal = toit − épaisseur de
  régolithe` (`columns.js:145`) ; la saprolite est donc soustraite du toit de
  roche mère plutôt que posée dessus.

### 7.3 Ce qui est absent ou géologiquement peu crédible

1. **Aucun bilan sédimentaire.** Volume d'alluvions de vallée : 0,29–0,69 Mm³ ;
   érosion post-carve sur tout le domaine : 0,19–0,24 Mm³. À l'échelle locale,
   l'épaisseur de remplissage (1,9–4,4 m) représente **12–34×** l'érosion
   locale (0,10–0,16 m). Le creusement analytique initial (~22 m de vallée)
   n'est pas compté non plus. Le remplissage vient « de nulle part ».
2. **Saprolite absente de la vallée** (100 % des cellules), ce qui supprime un
   horizon pourtant fréquent sous les alluvions.
3. **Hors vallée, L2 est une colluvion** (100 % des cellules) mais porte le nom
   « gravier de base » ; la sémantique des couches n'est pas homogène entre
   vallée et versants.
4. **Pas de faciès de barre / plaine d'épandage** malgré les noms : L3 est
   posée uniformément, L4 est un limon de débordement sans processus de crue.
5. **Pas de compaction** : une colonne de 5 m d'alluvions a la même porosité
   qu'une colonne de 0,5 m.
6. **Pas de permafrost / glace / thermokarst**, ni de dépôts glaciaires, dans un
   contexte de placer du Yukon.

### 7.4 Améliorations possibles et coût

| Amélioration | Effet | Coût complexité | Coût perf. |
|---|---|---|---|
| Bilan sédimentaire simple (production issue de l'érosion, transport, dépôt) | Volumes cohérents, terrasses explicables | Moyen-élevé (~150–300 lignes) | +10–20 % |
| Compaction (porosité = f(profondeur)) | Épaisseurs et densités crédibles | Faible | Négligeable |
| Faciès latéraux (chenal/barre/plaine) | Colonnes plus réalistes | Moyen | O(N²) |
| Saprolite sous alluvions, altération différentielle | Horizon manquant | Faible | Négligeable |
| Permafrost / glace / thermokarst | Contexte Yukon | Moyen | O(N²) |

---

## 8. Mécanisme 6 — Cohérence spatiale et diversité selon les graines

### 8.1 Ce que le simulateur représente réellement

- Chaque graine change le tracé de la vallée (phase/amplitude), les affluents,
  les trois chenaux, les sources et donc la distribution d'or.
- Diversité mesurée : corrélation moyenne des champs `payGrade` entre graines
  **r ≈ 0,027** (min −0,012, max 0,223) ; Jaccard moyen des hotspots
  **0,005** (max 0,049). La variabilité spatiale est donc forte et saine.
- Richesse variable : p99 de vallée 0,33–2,30 g/m³, max 4,5–24,3 g/m³,
  or libéré 4,7–8,0 kg.

### 8.2 Ce qui est simplifié

- **Archétype figé** : une seule vallée est-ouest, toujours 4 affluents, toujours
  3 phases, toujours 5 sources, toujours 2/2/1 par phase, toujours des rubans
  d'or de 1–3 cellules.
- **Diversité surtout spatiale** : les graines changent le placement, pas le
  type de gisement. Aucun monde sans affluent, à deux vallées, à 2 ou 5 phases,
  à sources groupées ou alignées.
- **Sources toujours dans les deux tiers ouest**, jamais dans le tiers est :
  la partie aval ne reçoit que de l'or transporté.

### 8.3 Ce qui est absent ou peu crédible

- Pas de **scénarios géologiques** distincts (placer de vallée large, chenal
  unique, terrasses dominantes, bassin à plusieurs affluents majeurs).
- Pas de **contrôle de la richesse** par la géologie : les écarts de richesse
  viennent surtout du placement/chevauchement des sources, pas d'un contexte
  géologique différent.
- Pas de **structure de gisement** : les hotspots sont des tronçons de ruban
  le long des chenaux (6–24 foyers, tailles max 25–61 cellules), pas des
  systèmes de barres/confluences.

### 8.4 Améliorations possibles et coût

| Amélioration | Effet | Coût complexité | Coût perf. |
|---|---|---|---|
| Paramètres structurels seedés (nombre de phases, d'affluents, orientation, nombre de sources) | Mondes vraiment différents | Faible-moyen | Négligeable |
| Scénarios géologiques (archétypes) | Diversité de gisements | Moyen | Négligeable |
| Contrôle géologique de la richesse | Diversité explicable | Moyen | Négligeable |

---

## 9. Les cinq améliorations prioritaires

Classement par **impact de réalisme / coût**. Toutes restent procédurales,
déterministes et compatibles Android ; aucune n'introduit de dépendance ni de
physique lourde.

### Priorité 1 — Élargir et disperser les dépôts d'or (pay streak + halo)

**Problème** : ruban de 1–3 cellules, zéro au-delà de 8 m, majorité de la
vallée stérile, bord net non géologique.
**Proposition** : remplacer le dépôt « centre + 2 voisins uniformes » par un
noyau latéral continu (poids exponentiel ou gaussien sur ±K cellules), avec une
largeur λ dépendant de la largeur du chenal et de la courbure ; ajouter une
fraction fine (10–25 %) plus dispersée et éventuellement remise en suspension.
Normaliser les poids pour conserver exactement la masse.
**Fichiers** : `src/sim/goldTransport.js` (fonction `walkPath`), éventuellement
`src/geo/columns.js` pour la répartition verticale.
**Coût** : ~60–120 lignes, O(N × K) avec K ≈ 4–6 ; **< 5 ms** sur le temps
actuel (~3 ms pour le transport).
**Impact** : très fort (carte « Or réel », inspecteur, crédibilité du pay
streak). **Déterminisme** : préservé ; les empreintes changeront → nouvelle
référence d'audit.

### Priorité 2 — Corriger les terrasses et les risers

**Problème** : 64–81 % de la « vallée » classée terrasse, 50–61 % de ces
cellules sont des versants rocheux, hauteurs p90 13–17,5 m, marches jusqu'à
~39 m par cellule.
**Proposition** : (a) redéfinir la terrasse comme une cellule à dépôt fluviatile
(candidat de chenal non vide) et de niveau proche d'une phase, en excluant un
toit de roche mère > 2–3 m au-dessus du thalweg ; (b) construire la surface de
terrasse à partir du niveau de phase, sans le `max(bt + 0,12, …)` qui fabrique
des terrasses sur les versants ; (c) appliquer un limiteur de pente (Δz max
~1,5–2 m par cellule) ou une diffusion locale pour des risers crédibles.
**Fichiers** : `src/pipeline.js` (masque), `src/geo/columns.js` (surfaces).
**Coût** : ~50–120 lignes, quelques passes O(N²) ; **+5–15 ms**.
**Impact** : fort (relief, couches, lecture des terrasses).
**Déterminisme** : préservé ; nouvelles empreintes de surface/terrasses.

### Priorité 3 — Libérer les chenaux et simuler une migration latérale

**Problème** : clamp saturé (78–94 % pour P1), tracés quasi parallèles,
chevauchement 37–40 %, courbure faible, aucune érosion des dépôts antérieurs.
**Proposition** : élargir ou supprimer le clamp (en gardant les chenaux dans le
fond de vallée), générer P(k+1) par migration de P(k) (marche latérale + rares
avulsions), utiliser une courbure **signée** pour déposer côté intérieur, et
tronquer les dépôts antérieurs dans l'emprise du nouveau chenal (au lieu de
tout empiler). Conserver les masques P1/P2 comme traces abandonnées.
**Fichiers** : `src/sim/channels.js`, `src/geo/columns.js`,
`src/sim/goldTransport.js` (recyclage).
**Coût** : ~100–250 lignes ; **+5–20 ms**.
**Impact** : fort (planforme, terrasses, stratigraphie, or).
**Déterminisme** : préservé ; changements d'empreintes profonds.

### Priorité 4 — Conditionner l'hydrologie et l'accumulation

**Problème** : ~30 % du domaine en cuvettes comblées, 60 % de directions
diagonales, tronc D8 à 12–39 cellules de l'axe de la vallée, pas d'exutoire
unique.
**Proposition** : réduire les cuvettes à la source (moins de bruit de fond de
vallée, légère pente régionale, ou *breaching* plutôt que remplissage) ; passer
à D∞/MFD avec accumulation pondérée par l'aire ; faire dériver les chenaux du
tronc hydrologique (ou les y rattacher). Cette étape est la plus structurante
car elle conditionne l'érosion, les sources et les dépôts.
**Fichiers** : `src/gen/hydro.js`, `src/gen/relief.js`,
`src/sim/erosion.js`, `src/sim/channels.js`.
**Coût** : ~100–200 lignes ; **+30–80 ms** (une passe hydro ~53 ms aujourd'hui).
**Impact** : moyen à fort (cohérence du réseau, érosion, localisation des
sources). **Déterminisme** : préservé ; toutes les empreintes aval changent.

### Priorité 5 — Contrôle géologique, structures et pièges discrets

**Problème** : `basement` inutilisé, sources sans contrôle structural, pièges
= laplacien lissé, halo non conservatif.
**Proposition** : utiliser la lithologie pour l'érodibilité et la fertilité
(probabilité de source) ; ajouter un champ de linéaments anisotrope contrôlant
l'alignement des sources ; introduire des pièges discrets (seuils rocheux,
confluences, rétrécissements) et une courbure signée ; rendre le halo de roche
mère conservatif (fraction de la masse source). Ajouter une saprolite sous
alluvions.
**Fichiers** : `src/gold/sources.js`, `src/sim/goldTransport.js`,
`src/geo/columns.js`, `src/sim/erosion.js`.
**Coût** : ~100–200 lignes ; **+< 10 ms**.
**Impact** : moyen à fort (crédibilité et diversité des gisements).
**Déterminisme** : préservé ; nouvelles sources → nouvelles empreintes.

### Hors top 5 (pistes secondaires)

- **Bilan sédimentaire** et compaction/permafrost : fort impact, coût
  moyen-élevé (§ 7).
- **Diversité structurelle** (nombre de phases/affluents/orientation seedés) :
  coût faible, impact moyen (§ 8).
- **Hydraulique** (Manning, crues) et **granulométrie fine** : à réserver à une
  mission ultérieure, une fois les cinq priorités stabilisées.

---

## 10. Limites de cet audit

- Mesures sur 12 graines et une implémentation Node.js locale ; les temps de
  performance sont indicatifs (~0,27–0,49 s/monde) et varieront sur Android.
- Les métriques de « réalisme » sont des proxys géomorphologiques, pas une
  validation de terrain : aucune comparaison à des placers réels n'a été faite.
- L'audit ne couvre pas la stabilité numérique détaillée (Float32, arrondis),
  déjà traitée par GÉO-01A/01B.
- Les propositions de coût sont des ordres de grandeur (lignes, millisecondes) ;
  chaque chantier devra être validé par une mission dédiée avec nouvelles
  empreintes et tests.
- Aucun fichier du générateur n'a été modifié ; `audit/audit-report.json` n'a
  pas été régénéré.

## 11. Recommandations de tests pour les futures missions

Ces tests n'existent pas encore et ne sont pas ajoutés ici (diagnostic en
lecture seule) :

1. Largeur et dispersion du pay streak (profil transversal, halo de fin).
2. Fraction de terrasses et exclusion des versants ; pente maximale des risers.
3. Fraction de cuvettes comblées et cohérence tronc D8 / axe de vallée.
4. Bilan sédimentaire (volume déposé vs volume érodé).
5. Conservation du halo de roche mère et cohérence masse source / or libéré.
6. Diversité structurelle inter-graines (phases, affluents, archétypes).

---

## 12. Conclusion

Le générateur remplit bien son contrat de **prototype crédible, déterministe et
auditable** : relief lisible, vallée et affluents, trois phases, colonnes
riches, bilan d'or exact, bonnes performances. Ses principaux écarts de
réalisme sont concentrés dans la **géométrie des dépôts** (rubans d'or,
terrasses, chenaux bridés) et dans la **cohérence hydrologique** (cuvettes
comblées, tronc hors vallée). Les cinq améliorations proposées corrigent
l'essentiel pour un coût modéré, sans physique lourde ni régression Android.
Elles changeront les empreintes : chaque chantier devra être traité comme une
nouvelle mission (GÉO-02B et suivantes), avec nouvelle référence d'audit et
tests dédiés.
