# Gold Rush — conception

Version complète et commentable : le cahier des charges dans Claude (« Gold Rush — cahier des charges »).
Ce fichier en garde l'essentiel pour le développement.

## Vision
- Gestion d'une exploitation d'or alluvionnaire en Alaska. Le joueur achète, embauche, planifie ; les engins exécutent seuls.
- L'or se déduit en lisant la carte (anciens lits de rivière, méandres, roche de fond) puis par sondages.
- Une saison (avril à octobre, découpée en semaines) dure plus de 2 heures de jeu réel. Pesée de l'or chaque semaine.
- Carte la plus grande possible : une vallée entière générée aléatoirement, découpée en concessions.

## Sol, du haut vers le bas
Forêt / mousse → stérile → permafrost (doit fondre) → graviers aurifères (teneur en g/m³) → roche de fond (l'or s'accumule juste au-dessus).

## Étapes d'exploitation
Concession (achat, location, pourcentage) → permis (eau) → déboisement → décapage du stérile → dégel →
creusage et transport → lavage (débit contre pertes d'or fin) → eau et bassins de décantation →
nettoyage de la table de lavage et pesée → remise en état du terrain.

## Prospection
Lecture de la carte (gratuit) → batée → puits d'essai → foreuse (grille de carottages). Résultats gardés sur la carte.

## Engins et équipe
Bulldozer, pelle, tombereau, chargeuse, usine de lavage (trommel ou table), pompe, foreuse.
Chaque engin : prix neuf/occasion, débit, consommation, usure, risque de panne, revente.
Équipe : conducteurs, mécanicien, chef de chantier (salaire, compétence, fatigue). Carburant, pièces avec délai, camp.

## Économie
Revenus : vente au cours variable, revente/location d'engins. Dépenses : concession, salaires, carburant, pièces, sondages.
Prêt ou investisseur. Garder son or pour attendre un meilleur cours, au risque de manquer de liquidités.

## Événements
Pannes, couche riche qui disparaît, inondation, bassin plein, contrôle environnemental, démission, gel précoce, pépite.
Chacun propose au moins deux réponses avec un coût clair. Objectif d'onces par saison.

## Graphisme
Isométrique 2:1, tuiles 64 × 32 px avec niveaux de hauteur (fosses, tas). Creuser révèle la couche du dessous.
Engins en 8 directions (PixelLab). Saisons visibles. Palette terreuse, accents jaunes. Interface au pouce.

## Feuille de route
1. Terrain isométrique avec couches du sol, caméra au doigt.
2. Une pelle et un tombereau qui exécutent un ordre « creuser là, déposer là ».
3. Usine de lavage : gravier → or selon teneur et réglage.
4. Semaine et pesée : temps, carburant, salaires.
5. Prospection : anciens lits de rivière, puits d'essai.
6. Saison complète : dégel, objectif, gel, bilan, sauvegarde.
7. Profondeur : équipe, pannes, événements, occasion, concessions multiples.
