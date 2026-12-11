# Gold Rush — notes pour Claude

Jeu de gestion d'une exploitation d'or alluvionnaire en Alaska, inspiré de l'émission Gold Rush.
Le joueur ne conduit pas les engins : il achète, embauche, planifie. Toutes les étapes sont jouables :
concession, prospection, décapage, creusage, lavage, nettoyage, vente, hiver.
Godot 4.5, GDScript, isométrique pixel art, cible Android (Galaxy S25 Ultra). Le joueur n'a que son téléphone.
Le joueur parle français : réponses, commentaires et docs en français.

## Façon de travailler
- Applique la skill `ponytail` sur toute tâche de code : plus petit changement qui règle le problème.
- Aucun code sans cahier d'étape validé par le joueur (`docs/ETAPEx.md`).
- Ne lis que les fichiers utiles à la tâche. Commence par ce plan, pas par une exploration du dépôt.
- Réponses courtes : ce qui a changé et comment le tester, sans récapituler chaque étape.
- Mets à jour `docs/A_CORRIGER.md` quand un défaut connu est corrigé ou découvert.
- Mets à jour le plan du code ci-dessous quand un fichier est ajouté ou change de rôle.

## Règles d'architecture (raison de la refonte : l'ancien code était devenu ingérable)
- La simulation (`scripts/sim/`) est du GDScript pur : `RefCounted`, aucun nœud, aucune référence à l'affichage.
- L'affichage (`scripts/vue/`) lit l'état de la simulation, reçoit ses signaux et lui transmet les ordres du joueur.
- Aucune valeur de jeu en dur : prix, débits, teneurs dans `data/*.json`.
- Simulation par ticks (1 tick = 1 heure de jeu), indépendante des images par seconde. Même graine = même résultat.
- Carte la plus grande possible : découpée en morceaux (chunks), seuls ceux proches de la caméra sont dessinés.
- Sauvegarde = graine + modifications + numéro de version du format.

## Plan du code
- `scripts/sim/donnees.gd` (`Donnees`) : lecture de `data/<nom>.json`.
- `scripts/sim/carte.gd` (`Carte`) : carte en colonnes de sol (roche de fond + mousse, stérile, permafrost, graviers), teneur en or, surface, niveaux. Génération par graine : vallée, ruisseau, ancien lit enterré riche. Valeurs : `data/terrain.json`.
- `scripts/vue/iso.gd` (`Iso`) : projection isométrique, case sous un point.
- `scripts/vue/morceau.gd` (`Morceau`) : maillage d'un morceau (dessus, flancs, sapins, ombrage du relief). Tuiles provisoires.
- `scripts/vue/terrain_vue.gd` (`TerrainVue`) : construit/libère les morceaux selon la caméra.
- `scripts/main.gd` (scène `scenes/main.tscn`) : caméra au doigt, appui long = sondage de test, bouton nouvelle vallée.
- `tools/verif.gd` : compile tout + test de la carte (même graine = même carte).

## Ailleurs
- `docs/CONCEPTION.md` : décisions de conception. Lis seulement la partie utile.
- `docs/ETAPEx.md` : cahiers d'étape. Lis seulement celui de l'étape en cours.

## Vérification avant d'envoyer
Godot 4.5 tourne dans l'environnement de Claude (télécharger depuis les releases GitHub de Godot si absent) :
`godot --headless --import --path .` puis `godot --headless --path . -s res://tools/verif.gd`.
Aucune erreur de script ne doit sortir.
Capture d'écran possible : `xvfb-run -a godot --rendering-driver opengl3 --path . -s <script>` qui enregistre `root.get_texture().get_image()`. Le joueur teste ensuite sur téléphone : `git pull` puis éditeur Godot Android.
