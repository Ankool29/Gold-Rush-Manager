# Modèle de mission

Copier ce bloc en tête du rapport de mission et le compléter avant toute
modification.

```md
## Mission
- ID :
- Agent :
- Commit de base :
- Date :
- Anomalies liées : P?-?? ou aucune

## Objectif
Une phrase vérifiable.

## Périmètre autorisé
- Fichiers/modules que la mission peut modifier :
- Fichiers explicitement hors périmètre :

## Fichiers protégés
- `src/legacy/` et `audit/legacy-reference.json` : sauf autorisation explicite
- `src/pipeline.js` : sauf mission explicite de branchement
- tolérances physiques : aucune augmentation pour masquer un défaut
- `audit/audit-report.json` : régénéré par les tests, à restaurer si non demandé

## Critères d'acceptation
- [ ] comportement attendu décrit et testé ;
- [ ] conservation, déterminisme, provenance et chronologie préservés ;
- [ ] aucun changement de donnée physique silencieux ;
- [ ] tests ciblés puis suite pertinente exécutés ;
- [ ] rapport final court et reproductible.

## Commandes de test
- ciblé : `node tests/run_tests.js --filter=<domaine>`
- complet : `npm test`
- validation : `npm run check`
- diagnostic : `npm run diagnose:v2 -- --seed=yukon-1901 --size=32 --periods=2 --validate`
- git : `git status --short && git diff --check`

## Livrables
- diff limité au périmètre ;
- tests ajoutés ou mis à jour ;
- rapport final ;
- état Git vérifié.

## Conditions d'arrêt
Arrêter et demander une validation humaine si :
- le périmètre doit être élargi ;
- une tolérance physique devrait être modifiée ;
- une donnée physique change sans explication ;
- un test de non-régression est absent ;
- un conflit Git ou un doute sur la référence legacy apparaît.

## Rapport final
- Résultat :
- Fichiers modifiés :
- Tests exécutés et résultats :
- Limites/risques :
- `git status --short` :
- Commit : aucun sans autorisation explicite.
```

## Étapes

**Inspection → Plan → Modification → Tests → Rapport → Validation humaine → Commit.**

1. Inspecter le dépôt et l'état Git.
2. Écrire le plan ci-dessus.
3. Modifier uniquement le périmètre autorisé.
4. Exécuter les tests ciblés puis la suite pertinente.
5. Rédiger le rapport final.
6. Attendre la validation humaine.
7. Ne committer que sur autorisation explicite, après vérification Git.

Les commits ne sont jamais automatisés.
