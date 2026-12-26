# Gold Rush — notes pour Claude

Exploitation d'or en Alaska, en 3D : le joueur conduit ses engins, puis embauche des conducteurs.
Godot 4.8, GDScript, rendu Mobile, portrait, Galaxy S25 Ultra. Le joueur n'a que son téléphone et parle français : réponses, commentaires et docs en français.
Ancienne version isométrique : branche `isometrique` (réserve d'idées, ne pas y travailler).

## Façon de travailler
- Skill `ponytail` ; aucun code sans cahier d'étape validé (`docs/ETAPEx.md`) ; lecture ciblée ; réponses courtes.
- Tenir `docs/A_CORRIGER.md`, le statut de l'étape et le plan ci-dessous.

## Règles d'architecture
- `scripts/sim/` : `RefCounted` purs, aucun affichage. `scripts/vue/` lit la simulation.
- Valeurs de jeu dans `data/*.json`. Même graine = même terrain. Volume en place et or toujours conservés.

## Plan du code
- `scripts/sim/sol.gd` (`Sol`) : grille 401 × 401 au pas de 25 cm. Limites fixes des couches (`z_*`), dessus du sol en place (`place`), surface (`h`), composition du meuble (`part`, `or_m`). Tout transfert passe par `_prendre` / `_poser`. `lame` (terre versée par `_ou_verser`, débordement sur les côtés), `ebouler` (blocs réveillés), `batee`, `bilan`.
- `scripts/sim/bulldozer.gd` (`Bulldozer`) : conduite, assiette, `course` et `coupe` de la lame.
- `scripts/sim/donnees.gd` : lecture des JSON.
- `scripts/vue/sol_vue.gd` + `shaders/sol.gdshader` : tuiles partagées, relief et strates lus dans les textures.
- `scripts/vue/bulldozer_vue.gd`, `scripts/vue/commandes.gd` : engin dessiné, commandes tactiles.
- `scripts/main.gd` : assemblage, caméra, décor. La simulation tourne dans un autre fil (`_simuler`) : appeler `_finir()` avant de lire ou modifier `sol` / `engin`.

## Vérifier
`godot --headless --import --path .` puis `-s res://tools/verif.gd` (attendu « OK » ; le robot mesure le temps de décapage). Captures : `tools/captures.gd` avec `xvfb-run` (images dans /tmp). Toujours `timeout` et `< /dev/null`.
APK : `.github/workflows/apk.yml` à chaque push sur `master`, lien stable dans le README.
