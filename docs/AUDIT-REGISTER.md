# Registre des anomalies — audit indépendant Codex

**Source** : audit indépendant Codex couvrant M1 à M8B, référence Git
`683b7e8`. Le rapport détaillé n'est pas présent dans ce dépôt au moment de
M9 ; les champs non documentés restent donc à compléter. Les détails de
P1-01 à P1-03 ont été transmis pour M10A et reproduits par tests.

**Compteurs annoncés** : 6 anomalies P1, 6 anomalies P2, 1 anomalie P3, soit
13 anomalies.

## Règles

- Ne pas inventer une description, un fichier, une mission ou un test absent du
  rapport source.
- Une anomalie reste **ouverte** jusqu'à correction, test de non-régression et
  validation humaine.
- Une correction ne peut pas modifier une tolérance physique pour masquer le
  défaut.
- Toute correction doit préserver le déterminisme, la conservation, la
  provenance et la chronologie.
- Ne pas confondre ce registre avec `docs/AUDIT-GEO-02A.md`, qui est un audit
  antérieur du modèle legacy.

## Registre

| ID | Priorité | Description | Fichiers concernés | État | Mission de correction | Test de non-régression |
|---|---|---|---|---|---|---|
| P1-01 | P1 | Dépôt sous `TOLERANCE.volume` : la porosité était forcée à 0, donc le volume solide stocké devenait égal au volume apparent. Cas reproduit : volume apparent 0,0005 m³, volume solide 0,0003 m³, porosité attendue 0,4, porosité obtenue 0, volume solide stocké ~0,0005 m³. Correction M10B-1 : porosité calculée dès que le volume apparent est strictement positif, sans seuil ni changement de tolérance. | `src/v2/sedimentTransport.js` (`depositFraction`), `src/v2/geologyState.js` (`addDeposit`) | Corrigé — en attente de validation humaine | M10B-1 | `tests/regression-m10a.js` — P1-01 |
| P1-02 | P1 | Disparition de petites quantités d'or : libération par érosion sous `TOLERANCE.gold` et suppression de strates sous `TOLERANCE.thickness` sans déclarer leur or. Cas reproduits : source de 0,001 g sur 16 m³, 16 érosions de 1 m³, libération 0,0000625 g/érosion non ajoutée ; strate de 5e-7 m contenant 1 g supprimée avec 0 g déclaré. Correction M10B-2 : toute libération positive est créditée au sédiment et au budget sans seuil ; toute strate d'épaisseur positive est érodée et comptabilisée, même sans or ; seules les strates nulles sans or sont nettoyées silencieusement. | `src/v2/goldCycleState.js` (`releaseSources`), `src/v2/strataStore.js` (`erode`) | Corrigé — en attente de validation humaine | M10B-2 | `tests/regression-m10a.js` — P1-02a, P1-02b |
| P1-03 | P1 | Érosion de roche mère comptabilisée sans abaissement mesurable du bedrock : 1 000 érosions de 0,00001 m sur une cellule de 16 m² déclaraient ~0,16 m³ et ~432 kg, mais l'altitude restait à 1 000 m (précision Float32). Correction M10B-3B : `bedrockTop` et `surface` sont en `Float64Array` ; `erodeBedrock()` mesure `before - after` et comptabilise l'abaissement réel, sans événement ni budget si l'abaissement est nul. Après correction : abaissement 0,009999999974752 m, volume 0,159999999596 m³, identique au budget. Limite restante : la copie de surface hydrologique reste en Float32. | `src/v2/geologyState.js` (`erodeBedrock`, `bedrockTop`, `surface`) | Corrigé — validé | M10B-3B | `tests/regression-m10a.js` — P1-03 |
| P1-04 | P1 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
| P1-05 | P1 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
| P1-06 | P1 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
| P2-01 | P2 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
| P2-02 | P2 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
| P2-03 | P2 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
| P2-04 | P2 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
| P2-05 | P2 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
| P2-06 | P2 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
| P3-01 | P3 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |

## Reproductions M10A

```sh
npm run test:regression:m10a
```

Depuis M10B-3B, les quatre reproductions réussissent : P1-01, P1-02a, P1-02b
et P1-03. Cette suite dédiée n'est volontairement pas incluse dans
`npm run check` : la suite principale reste à 93/93. Une reproduction ne ferme
pas l'anomalie ; la fermeture exige une validation humaine.

## Mise à jour d'une fiche

Lorsque le rapport source est disponible, remplacer les champs « À compléter »
et « À définir » par les informations vérifiables du rapport. Ajouter ensuite :

- la mission de correction autorisée ;
- le test de non-régression, exécuté avant fermeture ;
- la date et l'auteur de la validation humaine.

Une anomalie P1 non qualifiée ne doit pas être corrigée « au passage » dans une
mission sans périmètre explicite.
