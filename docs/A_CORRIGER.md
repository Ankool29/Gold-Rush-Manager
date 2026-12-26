# À corriger
- Pas de sauvegarde : quitter le jeu remet le terrain à neuf (étape 4).
- StandardMaterial3D sortait sans soleil en rendu Mobile (vu en 4.8 sur rendu logiciel) : utiliser `shaders/uni.gdshader`.
- Les trois textures du sol sont renvoyées en entier à chaque changement : à découper si on passe à 200 × 200 m.
- Fluidité : 35 à 42 ips relevées sur le téléphone le 26/12 en poussant. Allégé (3D rendue à 70 %, maillage dense limité à 32 m, textures une image sur deux) ; à remesurer.
