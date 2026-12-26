# À corriger
- StandardMaterial3D sortait sans soleil en rendu Mobile (vu en 4.8 sur rendu logiciel) : utiliser `shaders/uni.gdshader`.
- Les trois textures du sol sont renvoyées en entier à chaque changement : à découper si on passe à 200 × 200 m.
- Pelle sur une pente : la tourelle et le bras restent droits alors que les chenilles s'inclinent.
- Le bras de la pelle peut traverser les autres engins (seuls les châssis se bloquent) ; le godet passe au-dessus de la benne.
- Les engins ne s'enlisent pas et ne sont pas freinés par la nature du sol.
- Clé de signature : secret `CLE_BASE64` enregistré par le joueur le 26/12. Ne jamais la changer : une autre clé obligerait à désinstaller et ferait perdre la partie.
- Conducteurs : après 40 à 50 minutes sur une même fosse, le camion finit souvent par demander une rampe ; il ne sait pas la faire lui-même.
- Conducteurs : personne ne dégage le tas de résidus de l'usine, qui se bouche après une dizaine de bennes. C'est au joueur (prévu au cahier).
- Vitesse ×4 non mesurée sur le téléphone ; ici un pas coûte 0,5 à 0,7 ms, avec de rares pointes à 20-50 ms quand la pelle change de poste.
