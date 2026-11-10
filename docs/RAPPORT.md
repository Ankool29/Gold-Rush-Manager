# Rapport du modèle — Prototype GÉO-01

**Gold Rush Manager — générateur géologique de placers aurifères**
Version 0.1.0 · prototype expérimental à finalité de jeu.

## 1. Ce que fait le modèle

À partir d'une graine texte, le générateur produit en moins d'une seconde un
bloc 3D de 1 024 × 1 024 m (cellules de 4 m) :

1. **Relief ancien** : hauts plateaux par bruit fractal, vallée principale
   ouest→est à profil longitudinal concave, quatre affluents confluants,
   versants lissés.
2. **Réseau hydrographique** : remplissage des dépressions (priorité-flood,
   exutoire unique à l'est), directions D8, accumulation de flux. Le réseau
   s'installe dans les vallées creusées : il est compatible avec les pentes.
3. **Phases géologiques** : incision de la roche mère (stream-power +
   diffusion de versant), puis trois phases de chenaux (P1, P2, P3) à niveaux
   de base décroissants. Chaque phase dépose un paquet alluvial ; les phases
   suivantes incisent les précédentes, laissant **terrasses** et **chenaux
   abandonnés** (P1 et P2 restent cartographiés comme traces).
4. **Or** : cinq systèmes de veines dans le bassin versant, masse finie par
   source. L'or libéré est transporté (marche D8 sur la roche mère, puis
   marche le long du chenal de la phase active) et déposé selon un taux de
   captation dépendant de la pente (proxy de vitesse), de la géométrie de la
   roche mère (poches et seuils via laplacien) et de la courbure des berges
   (point intérieur des méandres). Une fuite colluviale disperse un peu d'or
   sur les versants. Les dépôts de la phase précédente sont recyclés à 60 %
   par la phase suivante.
5. **Colonnes géologiques** : 5 couches par cellule en tableaux typés
   (roche mère, saprolite, gravier de base « pay streak », graviers/sables de
   barre, limon/sol), épaisseurs variables et continues, lithologies,
   granulométrie, tri, porosité, et **teneur réelle** g/m³ = masse d'or /
   volume de couche.

Teneurs obtenues (graine `yukon-1901`) : fond de vallée ~0,07 g/m³, p90
~0,9 g/m³, p99 ~6 g/m³, poches max ~23 g/m³ — ordre de grandeur des placers
riches du Yukon, avec concentration préférentielle dans les chenaux.

## 2. Simplifications assumées

- **Pas de transport réel de sédiments** : les paquets alluviaux sont posés
  par recettes analytiques (niveau de base + bruit faciès), pas par bilan de
  sédiments cellule à cellule. Seul l'**or** suit un bilan de matière exact.
- **Hydraulique_PROXY** : la vitesse est un proxy `√pente × largeur`, sans
  Manning, sans rugosité, sans régime variable ; les crues n'existent pas.
- **Chenaux mono-dimensionnels** : chaque phase est une ligne simple
  (ouest→est) avec largeur constante ; pas d'avulsion libre, pas de bras
  morts, pas de tresses.
- **Érosion simplifiée** : stream-power sans uplift, sans lithologie
  différentielle, sans production de sédiments ; la diffusion est uniforme.
- **Sources ponctuelles** : la minéralisation est représentée par 5 halos ;
  pas de filons 3D, pas de zone de cisaillement, pas d'or « invisible ».
- **Recyclage grossier** : la phase suivante reprend 60 % de l'or de la
  précédente dans son emprise, sans tri granulométrique de l'or déplacé.
- **Colonnes à 5 couches** : pas de faciès latéraux fins (chenal/barre/crevasse),
  pas de compaction, pas de diagénèse.
- **Bilan de l'or exact, mais échelles calibrées** : les masses (0,7–2,2 kg par
  source) et les constantes de dépôt sont choisies pour produire des teneurs
  plausibles, pas mesurées sur le terrain.

## 3. Limites scientifiques

- Aucune validation contre des données de terrain réelles.
- La géométrie des terrasses résulte d'un empilement à niveaux imposés, non
  d'une histoire hydrologique simulée.
- La corrélation spatiale des teneurs dépend du bruit choisi, pas d'un
  processus géostatistique calibré.
- Les profondeurs d'alluvions (jusqu'à ~18 m dans le thalweg incisé) sont
  possibles mais non contraintes.
- Échelle de temps non quantifiée : les « phases » sont des états, pas des
  durées.
- Le module expérimental V2 M6 (cycle de l'or : sources finies, libération,
  pièges, concentration, remaniement) n'est pas branché sur le générateur
  legacy et n'a pas été calibré contre des données de terrain. Ses poids de
  pièges et ses fractions de concentration sont des hypothèses de conception.
- L'orchestrateur expérimental V2 M7 (`runV2Simulation`) enchaîne M1–M6 avec un
  relief initial et un remplissage alluvial déterministes, mais reste séparé du
  pipeline et de l'interface. M7B ajoute des diagnostics explicites
  flux/cumuls, une vue stratigraphique à deux niveaux et un invariant global de
  conservation. Les temps mesurés sous Node.js sur plateforme `android/arm64`
  sont d'environ 3,7 s pour 64×64×6 périodes sans validation par période, 6,8 s
  avec validation, 9,6 s pour 256×256×4 et 20,2 s pour 256×256×6. La mémoire
  après exécution atteint ~732 Mo RSS à 256×256×6, au-dessus de la cible
  Android de 100–150 Mo. La croissance des strates (jusqu'à 235 par cellule et
  171 401 strates au total) est le principal risque mémoire documenté ; la vue
  en unités réduit l'affichage mais ne compacte pas le stockage. Le rendu
  navigateur Android et la comparaison A/B legacy/V2 restent à mesurer.
- La prospection expérimentale V2 M8B ajoute des prélèvements destructifs et une
  battée statistique déterministe. L'échantillonnage porte sur la colonne
  moyenne d'une cellule, pas sur un trou tridimensionnel ; il ne modélise ni
  nappe phréatique, ni pompage, ni effondrement. Les probabilités de récupération,
  seuils de détection et masses de particules sont des hypothèses de calibration,
  pas des mesures historiques. Un résultat négatif ne prouve pas l'absence de
  gisement.

**Avertissement** : ce modèle ne constitue pas une simulation géologique
scientifiquement validée. C'est un générateur procédural cohérent, observable
et testable, destiné au prototypage d'un jeu.

## 4. Conventions de calcul et d'affichage

- **Teneur d'une couche** : `masse / (épaisseur × 16 m²)`, calculée et affichée
  couche par couche dans l'inspecteur.
- **Teneur du paquet aurifère L2+L3** : `(m₂+m₃) / ((t₂+t₃) × 16 m²)`. C'est la
  valeur utilisée par la couche cartographique « Or réel » et par la barre
  d'état. Elle diffère volontairement de la teneur de la couche L2 : l'or est
  concentré à la base du paquet (88 % en L2, 12 % en L3), donc L2 peut être
  localement très riche alors que le paquet reste modéré.
- **Normalisation hors vallée** : lorsque la cellule est hors du fond de vallée,
  la teneur du paquet est divisée par une épaisseur de référence de **1,0 m**
  (au lieu de l'épaisseur réelle, souvent < 0,5 m) afin de comparer les halos
  éluviaux sans surestimer leur richesse volumique. Cette valeur ne représente
  donc **pas** une teneur volumique sur l'épaisseur réelle ; l'interface le
  signale par la mention « normalisée sur 1,0 m ».
- **`goldMass[0]`** : contrairement aux autres couches, ce tableau contient une
  **teneur de halo** en g/m³ de roche mère (et non une masse). `thickness[0]`
  vaut une sentinelle (999) et `getColumn()` renvoie `goldMass: null` pour la
  roche mère. La valeur est informationnelle et n'entre pas dans le bilan de
  l'or placer.
- **Affichage** : unités lisibles (mg < 1 g, g < 1 kg, kg < 1 t), virgule
  décimale et espace fine insécable comme séparateur de milliers
  (`src/ui/format.js`). Les teneurs faibles utilisent une précision adaptative
  (3 à 6 décimales ; « < 0,0001 g/m³ » en dessous) afin de garder une erreur
  d'arrondi inférieure à 1 %.

