# Étape 4 — Gagner sa vie
Statut : À valider (cahier du 26/12/2026)

**Objectif** : vendre l'or, payer les frais chaque semaine, acheter ses engins, retrouver sa partie.

**Semaine** : 10 min de jeu, puis bilan (or, ventes, frais, reste). Le temps s'arrête hors du jeu.

**Départ** : bulldozer, usine et 6 000 $ ; pelle et tombereau loués (à rendre, relouer ou acheter).

**Montants** (dans `data/economie.json`, à régler en jouant) : or 3 650 $/oz puis cours variable chaque semaine ; carburant 80 $/min de conduite, rien à l'arrêt ; location pelle 500 $, tombereau 400 $ ; camp et usine 300 $ ; achat pelle 9 000 $, tombereau 7 000 $. Cible : 1 oz par semaine laisse environ 1 600 $.

**Argent** : découvert permis jusqu'à -2 000 $ ; au-delà les engins loués repartent. Le bulldozer reste toujours : jamais de partie perdue.

**Commandes** : panneau du coffre à trois onglets (Usine, Or, Engins) ; argent et semaine en haut ; flèche ronde = « Nouvelle partie » avec confirmation.

**Sauvegarde** : chaque minute, en fin de semaine et en quittant. Terrain (surface, sol en place, mélange, or), engins, usine, or, argent, numéro de version. Clé de signature permanente à enregistrer d'abord (secret `CLE_BASE64`).

**Correction** : phrase du panneau de l'usine sous le bouton « Nettoyer ».

**Hors étape** : conducteurs, temps accéléré, pannes, améliorations, prêt, impôts, hiver, sons.

**Réussite, sur le téléphone**
- [ ] Bilan de semaine compris d'un coup d'œil.
- [ ] Premier engin acheté en moins d'une heure en jouant correctement.
- [ ] Une mauvaise semaine se rattrape.
- [ ] Quitter, revenir : tout est à sa place.
- [ ] Pas d'à-coup visible pendant la sauvegarde.
