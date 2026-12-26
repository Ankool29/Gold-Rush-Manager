# Étape 4 — Gagner sa vie
Statut : En cours (codée le 26/12/2026, semaine de 20 min ; à valider sur le téléphone)

**Objectif** : vendre l'or, payer les frais chaque semaine, acheter ses engins, retrouver sa partie.

**Semaine** : 20 min de jeu, puis bilan (or, ventes, frais, reste). Le temps s'arrête hors du jeu.

**Départ** : bulldozer, usine et 6 000 $ ; pelle et tombereau loués (à rendre, relouer ou acheter).

**Montants** (dans `data/economie.json`, à régler en jouant) : or 3 650 $/oz puis cours variable chaque semaine ; carburant 80 $/min de conduite, rien à l'arrêt ; location pelle 1 000 $, tombereau 800 $ ; camp et usine 600 $ ; achat pelle 9 000 $, tombereau 7 000 $. Cible : 2 oz par semaine laissent environ 3 300 $.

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
