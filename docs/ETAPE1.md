# Étape 1 — Le terrain

But : voir une concession en isométrique, avec son relief et ses couches de sol, et s'y déplacer au doigt.
C'est la base sur laquelle tout le reste sera posé : elle doit déjà tenir une grande carte.

## Contenu
- Simulation (`scripts/sim/`) : une carte en colonnes de sol. Chaque case connaît l'épaisseur de chaque couche
  (mousse, stérile, permafrost, graviers aurifères, roche de fond) et sa teneur en or. Génération à partir d'une graine :
  une vallée avec un ruisseau, des pentes, un ancien lit de rivière enterré plus riche en or.
- Carte de test de 256 × 256 cases découpée en morceaux de 32 × 32 ; seuls les morceaux proches de la caméra sont dessinés.
- Affichage (`scripts/vue/`) : tuiles isométriques 64 × 32 px avec niveaux de hauteur, couleur selon la couche visible en surface,
  ruisseau, arbres simples. Tuiles provisoires dessinées par code (PixelLab à l'étape graphique).
- Caméra : glisser pour se déplacer, pincer pour zoomer.
- Appui long sur une case : panneau avec les épaisseurs des couches et la teneur (mode test, caché plus tard).
- Écran en mode paysage.

## Hors étape
Engins, creusage, or récupérable, temps, argent, sauvegarde, graphismes définitifs.

## Critères de réussite
- La vallée se lit à l'œil : fond plat avec le ruisseau, pentes, forêt.
- Deux graines différentes donnent deux vallées nettement différentes.
- Fluide sur le téléphone en se déplaçant sur toute la carte de 256 × 256.
- Le panneau de test montre plus d'or le long de l'ancien lit de rivière.
