# Étape 6 — L'eau
Statut : En cours (cahier validé le 26/12/2026) ; livrée, à tester sur le téléphone ; perte de 25 % gardée, curage par le joueur

**Objectif** : l'or est au fond, et le fond est sous l'eau. Pomper la fosse, alimenter l'usine, décanter l'eau sale.

**Nappe** : niveau fixe, environ 2 m sous le terrain d'origine. Le décapage reste au sec, le bas des graviers (le plus riche) est noyé. L'eau suinte par les parois et le fond : une fosse de 12 × 12 m se remplit en une dizaine de minutes sans pompe.

**Écoulement** : grille de 1 m, l'eau suit le vrai relief. Un fossé de 2 m de large (un godet) la fait couler toute seule vers plus bas. Volume d'eau suivi : entrées (nappe) moins sorties (bord de la carte, retour à la nappe).

**Dans l'eau**
- Les engins refusent plus de 0,8 m d'eau ; les conducteurs s'arrêtent : « Trop d'eau : pompe la fosse ».
- La pelle peut creuser sous l'eau, mais 30 % de l'or du godet retombe au fond (il y reste).

**Deux pompes**, posées au doigt : où aspirer, puis où rejeter. 20 m³/min chacune.
- Pompe d'usine : fournie. Aspire dans le bassin.
- Pompe de fosse : location 300 $ par semaine, carburant 40 $/min quand elle tourne.

**Usine**
- 2 m³ d'eau par m³ de graviers (réel : environ 5,4 ; réduit pour que les bassins tiennent sur la carte).
- Sans bassin, une arrivée de secours permet 4 m³/min, la moitié du débit conseillé : jamais de blocage.
- L'eau ressort boueuse, avec 1/6 du volume lavé en boue fine. Elle se dépose dans le bassin et le comble : à curer à la pelle (mesuré : 23 m³ de boue pour 20 min de marche continue, soit plutôt toutes les 2 ou 3 semaines).
- Eau repompée trop sale (bassin trop petit ou comblé) : jusqu'à 25 % d'or perdu. Un bassin de 10 × 10 × 1,5 m suffit au débit conseillé.

**Mesuré en codant** : 12 × 12 m creusés à la roche = 43 m³ d'eau en 5 min, 145 m³ en 25 min ; la pompe assèche en 9 min. Circuit fermé : l'usine lave 137 m³ en 20 min contre 81 au secours seul. Bassin de 5 × 4 m : 25 % de perte. Tant que le bassin se remplit, le secours fournit d'abord. Au plus 14 m³/min de graviers (20 de pompe + 8 de secours).

**Commandes** : onglet « Eau » dans le panneau (pompes, niveau et propreté du bassin) ; icône goutte ; tuyaux visibles au sol. Eau claire ou brune selon la boue.

**Partie en cours** : elle se charge ; une fosse déjà creusée sous la nappe se remplit peu à peu.

**Hors étape** : ruisseau, pluie, crue, pistes boueuses, gel, érosion, canon à eau, conducteur qui cure le bassin.

**Technique** : essai jetable en GDScript, 101 × 101 cases : 2,3 ms par pas ici, 5 à 10 pas par seconde, soit 0,2 à 0,4 ms par image ; volume conservé exactement. À étaler sur plusieurs images. Mesurer sur téléphone à ×4 en premier.

**Réussite, sur le téléphone**
- [ ] La fosse se remplit, la pompe la vide, on voit le niveau bouger.
- [ ] Un fossé creusé à la pelle fait couler l'eau.
- [ ] L'usine tourne en circuit fermé avec un bassin creusé par le joueur.
- [ ] On comprend quand le bassin est à curer.
- [ ] La partie en cours se charge sans perte.
- [ ] 55 à 60 ips à ×4 avec trois conducteurs et l'eau.

**Sources** : guide des bassins de décantation du Yukon (15 gallons impériaux/min par yd³/h, 1/6 du volume en dépôt, curage à 60 %) ; EPA, visites de mines d'Alaska (Polar Mining : eau recyclée à 100 %, appoint par la nappe) ; méthode des « tuyaux virtuels » (Kellomäki 2013, VRIPHYS 2018).
