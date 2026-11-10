# AGENTS.md — Règles permanentes

Projet : **Gold Rush Manager** (prototype GÉO). Ce fichier s'applique à toute
mission, humaine ou agent (Codex, LLM local).

## Périmètre

- Travailler **exclusivement** dans ce répertoire (`gold-rush-manager/`).
- Ne **jamais** modifier un autre projet : `premier_jeu/`, `premierjeu/`,
  Mini Fortress ou tout répertoire voisin.
- En cas de doute sur l'emplacement, vérifier avec `pwd` et `ls` avant toute
  écriture.

## Sécurité des fonctionnalités

- Conserver les fonctionnalités existantes : aucune régression silencieuse.
- Ne pas modifier les algorithmes géologiques, l'interface ou le gameplay sans
  mission explicite qui le demande.
- Une mission **diagnostic** est en lecture seule : aucun fichier source modifié.
- Travailler par **petites missions**, un objectif à la fois ; relire le code
  concerné avant d'éditer.

## Tests et vérification

- Exécuter les tests pertinents après chaque changement : `npm test`
  (ou `node tests/run_tests.js`).
- Signaler les limites : ce que les tests ne couvrent pas et les écarts connus.
- Ne pas installer de dépendances inutiles. Le projet reste sans build,
  exécutable sous Termux/Android et transférable à Codex/GitHub.
- Ne pas créer de système de tests complexe tant que `tests/run_tests.js` suffit.

## Déterminisme et audit

- Aucun `Math.random()` : tout aléa passe par le PRNG seedé (`src/core/rng.js`).
- Conserver graine, paramètres, règles et empreintes d'étapes
  (`src/audit/ledger.js`, `audit/audit-report.json`).
- Ne pas prétendre à une validité scientifique : voir `docs/RAPPORT.md`.

## Git

- Ne pas committer ni pousser sans demande explicite.
- Ne jamais committer de secrets.

## Commandes existantes

| Action | Commande |
|---|---|
| Lancer le prototype | `python3 -m http.server 8080` puis http://localhost:8080 |
| Tests | `npm test` |
| Tests sans npm | `node tests/run_tests.js` |
| Démonstration prospection V2 | `npm run prospect:v2 -- --seed=m8b-demo --size=20 --periods=1` |
| Audit de génération | bouton « Audit JSON » de l'interface ; fichier `audit/audit-report.json` (régénéré par les tests) |

Détails de lancement (Android, réseau local, alternatives) : voir `README.md`.

## Documentation à tenir à jour

- `docs/MISSIONS.md` : historique et statut des missions.
- `docs/DECISIONS.md` : principes de conception.
- `docs/RAPPORT.md` : modèle, simplifications, limites scientifiques.
