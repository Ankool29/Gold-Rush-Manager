# Gold Rush — notes pour Claude

Exploitation d'or en Alaska, en 3D : le joueur conduit ses engins, puis embauche des conducteurs.
Godot 4.8, GDScript, rendu Mobile, portrait et paysage (icône en haut, choix gardé dans `user://reglages.cfg`), Galaxy S25 Ultra. Le joueur n'a que son téléphone et parle français : réponses, commentaires et docs en français.
Ancienne version isométrique : branche `isometrique` (réserve d'idées, ne pas y travailler).

## Façon de travailler
- Skill `ponytail` ; aucun code sans cahier d'étape validé (`docs/ETAPEx.md`) ; lecture ciblée ; réponses courtes.
- Tenir `docs/A_CORRIGER.md`, le statut de l'étape et le plan ci-dessous.

## Règles d'architecture
- `scripts/sim/` : `RefCounted` purs, aucun affichage. `scripts/vue/` lit la simulation.
- Valeurs de jeu dans `data/*.json`. Même graine = même terrain. Volume en place et or toujours conservés.

## Plan du code
- `scripts/sim/sol.gd` (`Sol`) : grille 401 × 401 au pas de 25 cm. Limites fixes des couches (`z_*`), dessus du sol en place (`place`), surface (`h`), composition du meuble (`part`, `or_m`). Tout transfert passe par `_prendre` / `_poser`. `lame` (terre versée par `_ou_verser`, débordement sur les côtés), `ebouler` (blocs réveillés), `batee`, `bilan`, `trou` (mesure).
- `scripts/sim/engin.gd` (`Engin`) : base commune (position, `assiette` sur le terrain, `cercles` occupés, `etat` / `restaurer`).
- `scripts/sim/bulldozer.gd` : lame (`course`, `coupe`). `scripts/sim/pelle.gd` : trois articulations (`angles`) commandées à deux manches (ISO) ; `portee` / `haut` en sont déduits ; `_plancher` / `_manque` = la terre porte le godet ; `_renverser` = il garde ce que son inclinaison (`pli`) permet. `scripts/sim/tombereau.gd` : articulé (`cap`, `cap2`), pentes refusées, benne.
- `scripts/sim/charge.gd` (`Charge`) : terre transportée, composition gardée. Avec le sol : `Sol.creuser` / `Sol.verser`.
- `scripts/sim/usine.gd` (`Usine`, `data/usine.json`) : trémie qui avale la terre posée sur sa grille, `pertes` (débit, stérile, tapis), tapis, coffre, résidus versés à la `sortie`. Sol plat et intouchable dessous : `dalle` dans `data/terrain.json`, `Sol.fixe`.
- `scripts/sim/eau.gd` (`Eau`, `data/eau.json`) : grille de 1 m, un pas étalé sur 8 images (`_couler`, `_bouger`, `_pomper`, `_sonder`, `_montrer`). Nappe, boue en suspension puis déposée sur le sol, pompes `USINE` / `FOSSE`, `citerne`, `laver` (eau de l'usine), `profondeur`, `obstacles`. `entrees` - `sorties` = `volume()`. Essais sans eau : `usine.eau = null`. Affichage : `scripts/vue/eau_vue.gd` + `shaders/eau.gdshader`.
- `scripts/sim/chantier.gd` (`Chantier`) : les trois engins, celui qui est conduit, les ordres, les chocs, la batée, `amenager` (bassin offert, appelé pour une nouvelle partie ou une ancienne sauvegarde sans `amenage`).
- `scripts/sim/conducteur*.gd` (`Conducteur` et un fichier par engin) : états (`phase`) qui remplissent les mêmes commandes que le joueur, à 75 % d'allure ; `ordre` (zone, sens, point), `avis` / `alerte`. `Chantier.confie`, `au_volant`, `decapage`. `scripts/sim/chemin.gd` (`Chemin`) : trajet du tombereau (arcs, marche arrière, pentes) dans un autre fil ; `detour` pour les chenilles. Tests : `c.synchrone = true`.
- `scripts/sim/economie.gd` (`Economie`, `data/economie.json`) : argent, semaines de 20 min, cours de l'or, engins loués / achetés (`statut`), `bilan`. `Chantier.commercer` relie argent, coffre et engins ; un engin `ABSENT` n'est ni conduit, ni affiché, ni un obstacle.
- `scripts/sim/sauvegarde.gd` (`Sauvegarde`) : `user://partie.sav` + `.bak`. Tout nouvel état à retenir s'ajoute à `champs()` de l'engin ou à `CHAMPS` ; si le format change, augmenter `VERSION` et convertir les anciennes parties.
- `scripts/sim/donnees.gd` : lecture des JSON.
- `scripts/vue/sol_vue.gd` + `shaders/sol.gdshader` : tuiles partagées, relief et strates lus dans les textures, cercle de visée du godet.
- `scripts/vue/formes.gd` (`Formes`) : formes et matériaux communs. `*_vue.gd` : un fichier par engin. `scripts/vue/commandes.gd` : commandes tactiles, panneau à onglets (usine, or, engins, eau), bilan de semaine, tracé des ordres (`pose`), bulles, vitesse.
- Vallée (étape 7) : `tools/genere_vallee.py` (Python, hors du jeu) écrit `data/vallee.bin` + `.json`. `scripts/sim/vallee.gd` (`Vallee` : relief, `profondeur`, `cours`, obstacles), `scripts/sim/marcheur.gd` (`Marcheur`), `scripts/vue/vallee_vue.gd` (tuiles de 64 m, forêt, eau, herbe ; shaders `vallee`, `riviere`, `plante`, `herbe`), `scripts/vue/plantes.gd` (maillages), `scripts/vue/commandes_marche.gd`, `scripts/vallee.gd` (scène, `user://vallee.cfg`).
- Batée de la vallée : `data/batee.json`, `scripts/sim/filons.gd` (`Filons.teneur` : or déduit de la rivière), `scripts/sim/batee.gd` (`Batee` : remplir, laver, peser, piquets, `etat`), `scripts/vue/batee_vue.gd` + `shaders/batee.gdshader`, `scripts/vue/piquets_vue.gd`. `tools/cout_vallee.gd` : coût d'affichage de chaque élément.
- Travail à la main (étape 8, `data/outils.json`) : `scripts/sim/prospecteur.gd` (`Prospecteur` : `viser`, `actions`, `agir`, `conseil`, seau), `scripts/sim/fouille.gd` (`Fouille` : trous au pas de 25 cm par cases de 8 m, soustraits dans `Vallee.hauteur` ; l'or vient du volume enlevé, `Filons.cumul`), `scripts/sim/rampe.gd` (`Rampe`), `scripts/sim/comptoir.gd` (`Comptoir`, `data/comptoir.json` : cours, vente, achats qui modifient `Prospecteur.r`). Affichage : `scripts/vue/fouille_vue.gd` (shaders `fouille`, `vallee_trous`, `eau_trou`, matière commune dans `vallee.gdshaderinc`), `scripts/vue/outils_vue.gd`. Sauvé dans `user://vallee.cfg`, clé `travail`.
- `scripts/accueil.gd` : première scène, choix vallée ou chantier. `scripts/ecran.gd` (`Ecran`) : orientation commune.
- `scripts/main.gd` : scène « Chantier libre » ; assemblage, caméra, décor. La simulation tourne dans un autre fil (`_simuler`) : appeler `_finir()` avant de lire ou modifier `sol` / `chantier`.

## Vérifier
`godot --headless --import --path .` puis `-s res://tools/verif.gd` (5 min ; attendu « OK » ; les robots mesurent décapage, chargement et lavage ; `VALLEE=1` : la vallée seule, 10 s). Captures : `tools/captures.gd` et `tools/captures_equipe.gd` (ordres au doigt), `tools/captures_eau.gd`, `tools/captures_mesure.gd`, `tools/captures_vallee.gd` avec `xvfb-run` (images dans /tmp ; effacer d'abord `partie.sav` du dossier utilisateur). Toujours `timeout` et `< /dev/null`.
APK : `.github/workflows/apk.yml` à chaque push sur `master`, lien stable dans le README.
