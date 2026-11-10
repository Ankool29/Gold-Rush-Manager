# AGENTS.md — Règles permanentes

Projet : **Gold Rush Manager** (prototype GÉO). Ce fichier s'applique à toute
mission, humaine ou agent (OpenCode/DeepSeek, Codex, LLM local).

Référence de départ du harnais M9 : commit `683b7e8` (M8B).

## Périmètre

- Travailler **exclusivement** dans ce répertoire (`gold-rush-manager/`).
- Ne **jamais** modifier un autre projet : `premier_jeu/`, `premierjeu/`,
  Mini Fortress ou tout répertoire voisin.
- En cas de doute sur l'emplacement, vérifier avec `pwd` et `ls` avant toute
  écriture.
- Une seule mission clairement délimitée à la fois. Ne pas mélanger une
  correction d'anomalie, une évolution et une refonte documentaire.
- Une mission **diagnostic/audit** est en lecture seule : aucun fichier source
  modifié, sauf autorisation explicite.

## Règles communes

- Conserver les fonctionnalités existantes : aucune régression silencieuse.
- Préserver le moteur legacy et ses références : `src/legacy/`,
  `audit/legacy-reference.json` et les empreintes historiques.
- Ne pas modifier le modèle géologique, hydrologique, aurifère ou de
  prospection hors du périmètre explicitement autorisé par la mission.
- Exécuter les tests pertinents après chaque changement.
- Ne jamais masquer un défaut physique en augmentant une tolérance. Toute
  modification de tolérance exige une justification physique et une validation
  humaine explicite.
- Préserver le déterminisme, la conservation, la provenance et la chronologie.
  Conserver graine, paramètres, règles et empreintes d'étapes
  (`src/audit/ledger.js`, `audit/audit-report.json`).
- Ne jamais modifier silencieusement une donnée physique. Toute correction de
  donnée doit être visible dans le diff, testée et documentée.
- Ne pas installer de dépendance inutile. Le projet reste sans build,
  exécutable sous Termux/Android et transférable à Codex/GitHub.
- Ne pas prétendre à une validité scientifique : voir `docs/RAPPORT.md`.

## Protocole de mission

Ordre obligatoire :

**Inspection → Plan → Modification → Tests → Rapport → Validation humaine → Commit.**

1. **Inspection** : relire le code concerné, `AGENTS.md`, `docs/MISSIONS.md`,
   `docs/DECISIONS.md` et le registre d'anomalies. Vérifier `git status --short`
   et `git rev-parse --short HEAD`.
2. **Plan** : écrire un périmètre court, les fichiers protégés, les critères
   d'acceptation et les tests prévus. Utiliser `docs/MISSION-TEMPLATE.md`.
3. **Modification** : limiter le diff au périmètre. Ne pas corriger une anomalie
   non autorisée « au passage ».
4. **Tests** : exécuter les tests ciblés puis la suite pertinente. Rapporter les
   échecs sans les masquer.
5. **Rapport** : résultat, fichiers modifiés, commandes exécutées, résultats,
   limites et état Git. Le rapport doit être court, vérifiable et reproductible.
6. **Validation humaine** : aucune correction d'anomalie n'est considérée close
   sans relecture humaine et test de non-régression.
7. **Commit** : uniquement sur autorisation explicite. Vérifier Git avant tout
   commit. Ne jamais pousser vers GitHub sans autorisation.

## Validation

| Niveau | Commande | Usage |
|---|---|---|
| Tests ciblés | `node tests/run_tests.js --filter=M8B` | vérification rapide d'un domaine |
| Suite complète | `npm test` ou `npm run check` | avant rapport et commit |
| Diagnostics V2 | `npm run diagnose:v2 -- --seed=yukon-1901 --size=32 --periods=2 --validate` | contrôle géologique court |
| Déterminisme | `node tests/run_tests.js --filter=Reproductibilité` | contrôle ciblé du PRNG |
| Git | `git status --short`, `git diff --check`, `git log -5 --oneline` | avant rapport/commit |

- `npm test` régénère `audit/audit-report.json`. Ne pas l'inclure dans un commit
  de mission sauf demande explicite ; le restaurer avec
  `git checkout -- audit/audit-report.json` si nécessaire.
- Ne pas créer de nouveau harnais de test tant que `tests/run_tests.js` suffit.
- Les diagnostics et benchmarks sont des outils d'observation, pas des preuves
  de validation scientifique.

## Anomalies

- Le registre compact est `docs/AUDIT-REGISTER.md`.
- Il reprend les références de l'audit indépendant Codex M1–M8B : `P1-01` à
  `P1-06`, `P2-01` à `P2-06`, `P3-01`.
- Les détails absents du rapport ne doivent pas être inventés. Laisser les
  champs « à compléter » tant que la source n'est pas disponible.
- Une anomalie ne peut être fermée qu'avec un test de non-régression associé et
  une validation humaine.

## Git et collaboration DeepSeek / Codex

- **DeepSeek / OpenCode** : développement courant, corrections ciblées, tests
  locaux, rapports de mission.
- **Codex** : audits indépendants, analyse des anomalies complexes, validation
  aux jalons importants. Un audit est en lecture seule sauf mission explicite.
- Un seul agent modifie un worktree à la fois. Pour travailler en parallèle,
  utiliser des branches ou des worktrees Git distincts.
- Toujours partir du commit de référence indiqué par la mission et vérifier
  `git status --short` avant de commencer.
- Ne pas mélanger les travaux de deux missions dans un même diff ou un même
  commit.
- Ne pas réécrire l'historique, rebaser, forcer un push ou changer la référence
  legacy sans autorisation explicite.
- Ne jamais committer de secrets.
- En cas de conflit ou de doute sur une donnée physique : arrêter et demander
  une validation humaine.

## Documentation à tenir à jour

- `docs/MISSIONS.md` : historique et statut des missions.
- `docs/DECISIONS.md` : principes de conception.
- `docs/RAPPORT.md` : modèle, simplifications, limites scientifiques.
- `docs/AUDIT-REGISTER.md` : suivi des anomalies de l'audit Codex.
- `docs/MISSION-TEMPLATE.md` : modèle de mission et conditions d'arrêt.

## Commandes existantes

| Action | Commande |
|---|---|
| Lancer le prototype | `python3 -m http.server 8080` puis http://localhost:8080 |
| Tests | `npm test` |
| Tests sans npm | `node tests/run_tests.js` |
| Validation complète | `npm run check` |
| Démonstration prospection V2 | `npm run prospect:v2 -- --seed=m8b-demo --size=20 --periods=1` |
| Audit de génération | bouton « Audit JSON » de l'interface ; fichier `audit/audit-report.json` (régénéré par les tests) |

Détails de lancement (Android, réseau local, alternatives) : voir `README.md`.
