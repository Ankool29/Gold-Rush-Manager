# À corriger
- Pas de sauvegarde : quitter le jeu remet le terrain à neuf (étape 4).
- StandardMaterial3D sortait sans soleil en rendu Mobile (vu en 4.8 sur rendu logiciel) : utiliser `shaders/uni.gdshader`.
- Les trois textures du sol sont renvoyées en entier à chaque changement : à découper si on passe à 200 × 200 m.
- Fluidité : 40 à 48 ips relevées le 26/12 en poussant une grosse charge. Simulation passée dans un autre fil et déversement allégé ; à remesurer sur le téléphone.
