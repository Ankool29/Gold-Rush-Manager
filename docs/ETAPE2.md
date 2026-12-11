# Étape 2 — Creuser

But : donner un ordre « creuser cette zone, déposer là » et voir une pelle et un tombereau l'exécuter seuls,
le terrain changeant au fur et à mesure.

## Contenu
- Temps de jeu (`scripts/sim/`) : 1 tick = 1 heure ; vitesses pause, ×1, ×10, ×60 ; date affichée.
- Une pelle hydraulique et un tombereau articulé, placés près du ruisseau au départ. Débit de la pelle, capacité
  et vitesse du tombereau dans `data/engins.json`.
- Ordre de creusage : bouton « Creuser », puis toucher deux coins pour choisir une zone rectangulaire ;
  bouton « Déposer », puis toucher la case du tas.
- La pelle creuse la zone couche par couche (mousse, stérile, puis permafrost, puis graviers) ; elle remplit le tombereau.
- Le tombereau fait les allers-retours en suivant un chemin qui évite les pentes trop raides.
- Le stérile monte en tas à l'endroit choisi ; les graviers vont sur un tas séparé, à côté de la zone, pour l'usine de l'étape 3.
- La zone creusée descend et montre la couche mise à nu (couleur par couche, flancs aux couleurs des couches).
- Engins provisoires dessinés par code (PixelLab à l'étape graphique), orientés dans leur direction de déplacement.
- Panneau d'un engin en le touchant : ce qu'il fait, volume déplacé.

## Hors étape
Carburant, pannes, conducteurs, argent, dégel du permafrost (creusé comme les autres couches pour l'instant), usine, sauvegarde.

## Critères de réussite
- Un ordre donné, les engins travaillent sans autre intervention jusqu'à ce que la zone atteigne la roche de fond.
- On voit les couches apparaître dans la fosse et le tas grossir.
- Plus le tas est loin, plus le chantier avance lentement.
- Toujours fluide sur le téléphone en ×60.
