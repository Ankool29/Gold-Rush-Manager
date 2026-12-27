# Gold Rush 3D — conception
Version commentable : « Gold Rush 3D — cahier des charges » dans Claude. Ici, l'essentiel pour coder.

- Le joueur conduit d'abord lui-même, puis embauche des conducteurs. On ne conduit qu'à vitesse normale ; en accéléré, les conducteurs creusent par calcul simplifié.
- L'or se déduit du relief, puis des essais. Il se concentre au contact de la roche de fond ; mélanger stérile et graviers appauvrit.
- Une concession creusable : 100 × 100 m, puis 200 × 200 m si le téléphone suit. Pas de tunnels ni de surplombs.
- Une saison dure plus de 2 heures, avec une pesée par semaine.

## Géologie (sources dans le cahier)
Mousse isolante, limon noir souvent gelé (1 à 10 m), graviers (1 à 5 m, bas le plus riche), roche dont on lave aussi le dessus. La terre creusée foisonne d'environ 25 %.

## Direction (27/12/2026, demandée par le joueur ; détail à valider avec l'étape 7)
Vraie progression et monde ouvert. Départ à pied, pelle à main, vue première personne, une seule vallée (1 km). Paliers : prospecteur (aucun frais) ; première concession (mini-pelle, petite station) ; mine artisanale ; grosse exploitation. Sol au pas de 25 cm sur les concessions seulement, petits trous ailleurs. L'équilibrage se fait au fil des étapes.

## Feuille de route
Faites : 1. Décaper. 2. Creuser et transporter. 3. Laver. 4. Gagner sa vie. 5. Déléguer. En pause : 6. L'eau.
7. La vallée à pied (batée). 8. Vivre de ses mains (pelle à main, rampe, sac, vente). 9. La concession (carte, achat, sol creusable). 10. Premières machines (mini-pelle, petite station, pompe en rivière). 11. La mine (engins, usine et équipe existants, débloqués un par un). 12. Saisons (gel, crues, boue). 13. Plusieurs concessions, pannes, événements.

## Outils
Tout est natif Godot (shader, textures, FastNoiseLite) ; aucun addon.

## Plus tard
Arbres à abattre, sons.
Eau, après l'étape 6 : ruisseau, pluie et crues ; boue et dégel avec la saison ; canon à eau (érosion) à tester à part. Équipe : engin pour les résidus et le curage, rampes creusées par le bulldozer.
