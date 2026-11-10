# Registre des anomalies — audit indépendant Codex

**Source** : audit indépendant Codex couvrant M1 à M8B, référence Git
`683b7e8`. Le rapport détaillé n'est pas présent dans ce dépôt au moment de
M9 ; les champs non documentés restent donc à compléter.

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
| P1-01 | P1 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
| P1-02 | P1 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
| P1-03 | P1 | À compléter depuis le rapport Codex | À compléter | Ouvert — à qualifier | À affecter après réception du rapport | À définir |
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

## Mise à jour d'une fiche

Lorsque le rapport source est disponible, remplacer les champs « À compléter »
et « À définir » par les informations vérifiables du rapport. Ajouter ensuite :

- la mission de correction autorisée ;
- le test de non-régression, exécuté avant fermeture ;
- la date et l'auteur de la validation humaine.

Une anomalie P1 non qualifiée ne doit pas être corrigée « au passage » dans une
mission sans périmètre explicite.
