# Audit de réalisme GRM-AUDIT-01 — générateur 4 et exploitation

**Branche** `work/grm-audit-01`, depuis `work/grm-geo-05` (`9275e1f`).
Audit en lecture seule : aucun fichier source modifié.

Ce rapport compare le modèle aux données publiées sur les placers du Klondike
(Yukon Geological Survey, Commission géologique du Canada). Ce ne sont pas des
statistiques complètes : ce sont des ordres de grandeur tirés de descriptions
de sites et de synthèses. Le modèle reste une simplification (voir
`docs/RAPPORT.md`).

## Méthode

- Lecture des paramètres : `HISTORY_TERRAIN_DEFAULTS` (`src/v2/constants.js`),
  `WASH_RECIPES`, `DUMP` et `PROSPECTION_*` (`src/game/constants.js`,
  `src/prospection/constants.js`).
- Mesures sur 6 cartes du générateur 4 (graines `yukon-1901`, `bonanza`,
  `eldorado`, `hunker`, `dominion`, `sulphur`) avec des scripts hors dépôt.
  Les « fonds » et « terrasses » sont les zones du générateur. La teneur est
  l'or des graviers et de la roche altérée divisé par leur volume, par cellule.

## Mesures du modèle

| Grandeur | Modèle (6 cartes) |
|---|---|
| Or total par carte de 1 km² | 3 100 à 7 700 oz (1 carte sur 6 stérile) |
| Or par mètre de vallée | environ 2 à 7 oz/m |
| Teneur des cellules de fond (médiane / 90 % / 99 %) | 0,05 / 0,8–1,4 / 2,7–3,4 g/m³ (max 6–12) |
| Profondeur jusqu'au socle en fond (médiane) | 6 m (4 à 7,4 m) |
| Silt et tourbe en fond (médiane / 90 %) | 3,2 / 5 m |
| Graviers en fond (médiane / 90 %) | 2,8 / 3,4 m |
| Rapport stérile / gravier | ≈ 1,1 |
| Terrasses : hauteur au-dessus du fond / graviers | 16 à 28 m / 5 m (2 m en bordure) |
| Part de l'or dans les terrasses | 0 à 6 % (fond 91 à 98 %) |
| Or grossier | 59 % partout |
| Répartition verticale | 70 % gravier de base, 20 % roche altérée (0,5 m), 10 % reste |
| Pente de la vallée | 0,7 % (gorges 3 %) |
| Largeur de la bande riche | 18 à 45 m |
| Lavage (fin / grossier) | 45 % / 85 % |
| Batée de prospection (fin / grossier) | 78 % / 94 % |
| Particules type (fine / grossière) | 0,2 mg ≈ 270 µm ; 5 mg ≈ 790 µm (sphère équivalente) |
| Foisonnement | 1,25 pour tout matériau |
| Pergélisol | absent |
| Titre de l'or | non modélisé (or pur) |

## Ce qui est conforme

- **Pente** : 0,7 %, contre environ 40 pieds par mille (0,76 %) dans le bas des
  vallées du Klondike [1].
- **Or sur le socle** : 90 % de l'or est dans le gravier de base et la roche
  altérée. Sur le terrain, l'or est concentré sur le socle et dans les 1 à 2 m
  au-dessus [7] ; les exploitants lavent aussi 0,3 à 2,4 m de socle [3, 4].
- **Épaisseur des graviers** : 2,8 à 3,4 m, dans le bas de la fourchette réelle
  (1,5 à 9 m sur Bonanza et les vallons) [3, 4].
- **Or d'origine locale** : pas d'or en amont du premier filon. Des filons de
  quartz aurifère existent sur la crête entre Upper Bonanza et Eldorado [8].
- **Largeur de la bande riche** : 18 à 45 m. Les cas réels vont d'environ 6 m
  dans un petit vallon [19] à 60–90 m pour une terrasse de White Channel [6].
- **Districts stériles** (10 %) : plausible, beaucoup de ruisseaux ne paient
  pas. Pour le jeu, une carte sans or est dure : à décider.

## Écarts, par gravité

### Majeurs

1. **Pas de pergélisol.** Les fonds de vallée du Klondike sont gelés. Le dégel
   est la grande difficulté historique de l'exploitation dans le Nord [10, 11].
   Il conditionne le décapage (dégel saisonnier, glace de sol) et la saison de
   travail. C'est aussi un levier de jeu important (feuille de route :
   saisons).
2. **Morts-terrains trop minces.** Modèle : 2 à 5,5 m de silt, rapport
   stérile/gravier ≈ 1,1. Terrain : 16,7 m de « black muck » sur 3 à 9 m de
   gravier sur Bonanza ; 9 à 11 m sur 1,5 m dans Chief Gulch ; jusqu'à 30 m de
   silt sur 1 à 1,5 m dans Big Skookum [3]. Les rapports réels vont de 2 à plus
   de 10. Le décapage est donc bien plus coûteux que dans le modèle.
3. **Terrasses trop basses, trop minces et trop pauvres.** Modèle : 16 à 28 m
   au-dessus du fond, 5 m de gravier, 0 à 6 % de l'or. Terrain : le White
   Channel Gravel est à 50–100 m au-dessus des ruisseaux actuels [5], épais
   jusqu'à 46 m [6], et c'est la deuxième ressource du district (environ
   10 millions d'onces) [12]. L'or de Bonanza et Hunker vient en partie de
   l'érosion de ces terrasses [7]. Dans le modèle, les terrasses ne sont presque
   jamais une cible : c'est un manque pour un jeu de déduction.
4. **Récupération au lavage incohérente.** Une bonne table à riffles récupère
   jusqu'à 95 % de l'or jusqu'à 150 mesh (≈ 105 µm) [13]. Les particules
   « fines » du modèle (≈ 270 µm) devraient être récupérées à 85–95 %, pas à
   45 %. De plus, la batée de prospection (78 % / 94 %) récupère mieux que
   l'usine (45 % / 85 %). Dans le Klondike, l'or de moins de 125 µm est
   négligeable [14] : les pertes viennent surtout d'une usine mal réglée
   (débit, eau, argile), avec de l'or perdu parfois jusqu'à 14 mesh [13].

### Modérés

5. **Part d'or grossier constante (59 %).** Elle est fixée par couche. Sur le
   terrain, l'or est plus grossier près de la source et plus fin vers l'aval ;
   Eldorado est connu pour son or le plus grossier [15, 16]. Cette variation
   serait un indice de déduction (taille des paillettes à la batée).
6. **Richesse modeste et sans « bonanza ».** Les tronçons historiques les plus
   riches ont donné environ 200 oz par mètre de vallée (Bonanza : environ 1 000 $ de 1898 par pied de vallée [16] ;
   Eldorado : 1,3 million d'onces sur 4 milles [9]). Le modèle donne
   2 à 7 oz/m. Sa répartition des teneurs ressemble plutôt à un ruisseau moyen
   ou déjà travaillé. La règle empirique des exploitants (1 oz pour 100 yd³,
   ≈ 0,41 g/m³) [2] rend payants environ 10 à 20 % des fonds : bonne tension de
   jeu, mais sans tronçon exceptionnel à découvrir. C'est un choix de
   conception à décider.
7. **Titre non modélisé.** L'or du Klondike titre 700 à 860 millièmes [4, 7] ;
   la moyenne déclarée au Yukon en 2024 est de 73 % [17]. Cela compte dès que
   l'or sera vendu (onces brutes contre onces fines).
8. **Foisonnement unique (1,25).** Valeurs usuelles : sable et gravier ≈ 1,11 à
   1,15 ; terre ≈ 1,25 ; argile ≈ 1,4 [18]. Le silt gelé riche en glace perd du
   volume au dégel.

### Mineurs

9. **Relief local (74 à 86 m)** : les crêtes du Klondike dominent les fonds
   d'environ 1 500 pieds (≈ 460 m) [1]. La carte de 1 km ne montre que la
   vallée et le bas des versants : acceptable.
10. **Roche altérée lavée (0,5 m)** : un peu mince par rapport aux 0,3 à
    2,4 m réels [3, 4].
11. **Cuvettes fermées du plateau** (D-34) : non réalistes dans une région non
    glaciée, aujourd'hui seulement masquées à l'affichage.

## Recommandations (missions futures, à valider)

Le générateur 4 est figé (D-28) : les points 2, 3, 5, 9, 10 et 11 demandent un
**générateur 5**. Les cartes et sauvegardes existantes resteraient lisibles.

1. **GEO-06 — Générateur 5 « Klondike »** : muck de 3 à 15 m (plus épais dans
   les vallons et aux pieds de versants) ; une terrasse haute de type White
   Channel (50–80 m au-dessus du fond si la carte le permet, sinon 30–40 m),
   épaisse et riche, qui alimente en partie la vallée actuelle ; part d'or
   grossier qui décroît vers l'aval ; roche altérée de 0,5 à 2 m ; pas de
   cuvette fermée sur le plateau ; un tronçon riche rare par district.
2. **GEO-07 — Pergélisol** : fonds et bas de versants gelés ; dégel
   progressif après décapage pendant la saison ; glace de sol. À préparer avec
   la mission sur les saisons.
3. **GAME — Lavage réaliste** : récupération selon la taille des particules et
   le réglage de l'usine (débit, eau, argile), autour de 90–95 % pour le
   grossier et 70–90 % pour le fin ; batée cohérente avec l'usine.
4. **GAME — Économie** : titre de l'or (onces brutes / fines), foisonnement
   par matériau, coût du décapage à la mesure des vrais rapports stérile/gravier.

## Limites de l'audit

- Six cartes seulement ; mesures par zone approximatives.
- Sources : descriptions de sites et synthèses, pas une base statistique ; le
  Klondike est un district d'exception, d'autres districts du Yukon sont plus
  pauvres et plus proches du modèle actuel.
- Je n'ai pas vérifié ici le moteur d'érosion des périodes de jeu ni la
  prospection au-delà des taux de récupération.

## Sources

1. McConnell, R.G., 1900. *Preliminary report on the Klondike gold fields*. GSC. https://emrlibrary.gov.yk.ca/emrlibrary/gsc/separate-reports/687-Prelimary-report-on-Klondike-gold-fields-1900/preliminary-report-on-the-klondike-gold-fields.pdf — et McConnell 1901, rapport B : https://emrlibrary.gov.yk.ca/gsc/annual-reports/v14-1901/Mcconnell-report-B-Klondike-gold-fields-and-maps/Mcconnell-report-part-B.pdf
2. YGS, *Yukon Placer Mining Industry 2010–2014*. https://ygsftp.gov.yk.ca/ygsftp/publications/yplacer/YPMI_2010-14_web.pdf
3. Même source (descriptions de sites Bonanza, Lovett Gulch, Chief Gulch, Big Skookum).
4. YGS, *Yukon Placer Mining Industry 2003–2006*, Bonanza-Hunker. https://ygsftp.gov.yk.ca/ygsftp/publications/yplacer/ypmi03_06/10-bonanza-hunker.pdf
5. YGS, *Stratigraphy and alteration of the White Channel gravel at Dago Hill*. https://open.yukon.ca/information/6a44e002-174d-455f-8b45-8a3d26b568aa
6. Lowey, G.W., 2002. *White Channel Gravel alteration*, YEG 2001. https://emrlibrary.gov.yk.ca/ygs/yeg/2001/2001_p147-162.pdf — et YGS 2016, *Placer overview* (pay zone 61–91 m). https://ygsftp.gov.yk.ca/ygsftp/publications/yeg/yeg16/overview/Placer.pdf
7. BC Gold Adventures, *White Channel Gold* (synthèse). https://bcgoldadventures.com/white-channel-gold/
8. What's Up Yukon, *Ancient rivers with a gold lining*. https://www.whatsupyukon.com/?p=7137
9. Bond, J.D., 2016. *The Paradise gravel*, YEG 2015. https://emrlibrary.gov.yk.ca/emrlibrary/ygs/yeg/2015/3_Bond.pdf
10. Kotler, E., *Characteristics of permafrost and ice-rich ground surrounding placer mining operations*. https://emrlibrary.gov.yk.ca/emrlibrary/ebooks/characteristics_of_permafrost_and_ice_rich_ground.pdf
11. NPS, *Coal Creek Steam Boiler and Permafrost Thawing*. https://home.nps.gov/yuch/learn/historyculture/steam-boiler.htm
12. Lowther et al., 2014. *A four stage evolution of the White Channel gravel*, YEG 2013. https://emrlibrary.gov.yk.ca/ygs/yeg/2013/08_Lowther.pdf
13. *Gold Losses at Klondike Placer Mines — Gold Recovery Project (Phase 1)*. https://open.yukon.ca/information/gold-losses-at-klondike-placer-mines-gold-recovery-project-phase-1
14. Chapman, Bond et LeBarge, 2010. *Particle-size distribution of gold within the Sulphur and Dominion creek drainages*. https://open.yukon.ca/information/particle-size-distribution-of-gold-within-the-sulphur-and-dominion-creek-drainages-klondike-dis
15. Mining News North, 2024, *Klondike finds high-grade gold at Eldorado*. https://miningnewsnorth.com/story/2024/12/06/northern-neighbors/klondike-finds-high-grade-gold-at-eldorado/8823.html
16. YGS, 2006, *Yukon's Gold Legacy*. https://ygsftp.gov.yk.ca/ygsftp/publications/yplacer/2006_gold_legacy.pdf
17. van Loon, S., 2025. *Yukon placer mining 2024 overview*. https://ygsftp.gov.yk.ca/ygsftp/ApexUploads/Publications/96059/2_Placer_Summary.pdf
18. Tables de conversion de volumes (foisonnement). https://www.scribd.com/document/369008052/VolumeConversion-pdf
19. YGS, Placer atlas, *Alfred and Marlene Roberts, Homestake Gulch*. https://ygsftp.gov.yk.ca/ygsftp/publications/placer_atlas/alfred_and_marlene_roberts_bonanza_homestake_gulch.pdf
