# À corriger
- StandardMaterial3D sortait sans soleil en rendu Mobile (vu en 4.8 sur rendu logiciel) : utiliser `shaders/uni.gdshader`.
- Les trois textures du sol sont renvoyées en entier à chaque changement : à découper si on passe à 200 × 200 m.
- Pelle sur une pente : la tourelle et le bras restent droits alors que les chenilles s'inclinent.
- Le bras de la pelle peut traverser les autres engins (seuls les châssis se bloquent) ; le godet passe au-dessus de la benne.
- Les engins ne s'enlisent pas et ne sont pas freinés par la nature du sol.
- Clé de signature : secret `CLE_BASE64` enregistré par le joueur le 26/12. Ne jamais la changer : une autre clé obligerait à désinstaller et ferait perdre la partie.
