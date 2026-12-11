# Étape 3 — Laver

But : transformer le tas de graviers en or. L'usine récupère plus ou moins d'or selon le débit choisi :
le joueur arbitre entre volume traité et or fin perdu dans les résidus.

## Contenu
- Bouton « Usine » puis toucher une case : l'usine de lavage s'y installe. Elle doit être à moins de 15 cases
  du ruisseau (pompe et tuyau, sans gestion de l'eau pour l'instant), sinon un message explique pourquoi.
- Le tas de graviers du chantier se forme désormais à côté de l'usine (le tombereau y apporte les graviers).
- Une chargeuse prend les graviers sur ce tas et remplit la trémie de l'usine. Elle travaille seule.
- Réglage du débit de l'usine (curseur, en m³/h) : plus il est haut, plus on traite vite,
  mais une part croissante de l'or fin part dans les résidus. Courbe dans `data/usine.json`.
- L'or récupéré s'accumule dans les tapis de l'usine (pas encore pesé ni vendu).
- Les résidus lavés sortent derrière l'usine et forment un tas qui modifie le terrain.
- Panneau de l'usine en la touchant : débit, graviers traités, or dans les tapis (en onces et en grammes),
  taux de récupération actuel, or perdu dans les résidus.
- Usine et chargeuse provisoires dessinées par code.

## Hors étape
Nettoyage des tapis et pesée, vente, argent, carburant, bassins de décantation, eau boueuse, pannes.

## Critères de réussite
- Un chantier lancé, l'or monte dans les tapis sans intervention.
- Graviers riches (ancien lit) = nettement plus d'or que graviers pauvres pour le même volume.
- Débit au maximum : plus de graviers traités par heure mais moins d'or par m³ ; l'écart se lit dans le panneau.
- On voit le tas de résidus grossir derrière l'usine.
- Toujours fluide en ×60.
