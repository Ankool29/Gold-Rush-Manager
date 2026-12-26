# Gold Rush 3D — conception
Version commentable : « Gold Rush 3D — cahier des charges » dans Claude. Ici, l'essentiel pour coder.

- Le joueur conduit d'abord lui-même, puis embauche des conducteurs. On ne conduit qu'à vitesse normale ; en accéléré, les conducteurs creusent par calcul simplifié.
- L'or se déduit du relief, puis des essais. Il se concentre au contact de la roche de fond ; mélanger stérile et graviers appauvrit.
- Une concession à la fois : 100 × 100 m, puis 200 × 200 m si le téléphone suit. Pas de tunnels ni de surplombs.
- Une saison dure plus de 2 heures, avec une pesée par semaine.

## Géologie (sources dans le cahier)
Mousse isolante, limon noir souvent gelé (1 à 10 m), graviers (1 à 5 m, bas le plus riche), roche dont on lave aussi le dessus. La terre creusée foisonne d'environ 25 %.

## Feuille de route
1. Décaper. 2. Creuser et transporter (pelle, tombereau). 3. Laver. 4. Gagner sa vie (pesée, vente, sauvegarde).
5. Déléguer. 6. Eau. 7. Saison, gel et dégel. 8. Prospecter (vallée, sondages). 9. Pannes, événements, plusieurs concessions.

## Outils
Tout est natif Godot (shader, textures, FastNoiseLite) ; aucun addon.

## Plus tard
Arbres à abattre, sons.
Eau, après l'étape 6 : ruisseau, pluie et crues ; boue et dégel avec la saison ; canon à eau (érosion) à tester à part. Équipe : engin pour les résidus et le curage, rampes creusées par le bulldozer.
