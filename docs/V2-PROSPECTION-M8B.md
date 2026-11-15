# V2 — Prospection, prélèvements et battée (M8B)

**Statut** : implémentation terminée et testée localement, en attente de
validation utilisateur. **93/93 tests** (86 existants + 7 M8B). Le moteur V2
reste indisponible dans le gameplay via `generateWorld({ engine: "v2" })`.
Aucun commit n'a été effectué.

## 1. Portée et architecture

M8B ajoute une couche de prospection **au-dessus** de la simulation V2, sans
modifier le pipeline de génération ni le legacy. La prospection est destructive :
elle prélève une petite fraction d'une cellule, met à jour les budgets
géologiques et enregistre la vérité exacte dans un ledger interne. Le joueur ne
reçoit qu'une connaissance filtrée.

Modules :

- `src/v2/strataStore.js` : `extract(cell, { volume, sampleArea })` ;
- `src/v2/geologyState.js` : `extractMaterial(cell, options)`, budget `sample`,
  événement `SAMPLE` ;
- `src/v2/conservation.js` : conservation globale étendue aux prélèvements ;
- `src/v2/simulation.js` : `validateV2Simulation(result, { samples })` ;
- `src/prospection/constants.js` : outils, conditions et valeurs par défaut ;
- `src/prospection/sampling.js` : géométrie, plans eau/durée, battée
  particulaire déterministe ;
- `src/prospection/sampleLedger.js` : ledger exact des prélèvements et battées ;
- `src/prospection/playerKnowledge.js` : connaissance joueur filtrée ;
- `src/prospection/prospectionState.js` : état de prospection ;
- `src/prospection/prospectionService.js` : service public et audit interne ;
- `src/prospection/index.js` : exports ;
- `tools/prospect-v2.js` : démonstration CLI reproductible.

Séparation stricte :

- `ProspectionService.snapshot()` et `getKnowledge()` ne contiennent jamais
  `goldFine`, `goldCoarse`, ni l'or récupéré/perdu exact ;
- `getInternalAudit()` est un outil de diagnostic hors vue joueur ;
- `PlayerKnowledge` refuse les clés interdites ;
- `GeologyState`, `GoldCycleState` et `inspectV2Cell()` ne sont pas exposés au
  joueur.

## 2. Extraction physique

Un prélèvement est défini par un volume `Q`, une surface `A_s` et une cellule
d'aire `A_c`. La profondeur prélevée est `D = Q / A_s` et la fraction de cellule
échantillonnée est `f = A_s / A_c`.

L'extraction part du haut de la colonne et retire, pour chaque strate `i` de
surface `S_i`, d'épaisseur `t_i`, de porosité `φ_i`, de densité `ρ_i` et d'or
`G_i` (fin et grossier séparés) :

```text
x_i = min(D - profondeur_cumulée, t_i)
Q_i = A_s · x_i
Δh_i = f · x_i
ΔG_i = G_i · f · x_i / t_i
V_solide_i = Q_i · (1 - φ_i)
M_i = V_solide_i · ρ_i
```

La cellule est mise à jour en épaisseur moyenne : `t_i ← t_i - Δh_i`. Une strate
peut atteindre une épaisseur nulle ; elle est conservée comme marqueur
historique, sans suppression ni fusion. Le prélèvement ne dépasse jamais le
matériau disponible, la surface de la cellule, la profondeur maximale de l'outil
ou la période autorisée.

Le budget `geology.budgets.sample` cumule le nombre de prélèvements, le volume
apparent, le volume solide, la masse, l'or fin et l'or grossier retirés. Chaque
prélèvement produit un événement `EVENT_TYPE.SAMPLE` avec l'outil, les
conditions, la période, la provenance et les strates traversées.

**Limite assumée** : des prélèvements répétés sur la même cellule consomment la
colonne moyenne restante, pas un trou tridimensionnel de géométrie exacte. Le
modèle ne représente pas encore les parois, l'effondrement, la nappe phréatique
ni un pit 2D/3D.

## 3. Battée statistique

La battée ne lit pas directement la teneur exacte. L'or extrait est divisé en
particules par classe granulométrique :

```text
n = max(1, min(N_max, round(M / m_particule)))
m = M / n
```

Valeurs de calibration : particule fine nominale `0,0002 g`, particule
grossière `0,005 g`, `N_max = 50 000`. La probabilité de récupération d'une
particule est :

```text
p = clamp(p_outil · f_eau · f_durée · f_conditions, 0,01, 0,995)
```

`p_outil` vaut `0,78` pour l'or fin et `0,94` pour l'or grossier à la battée.
L'eau, la durée, le gel, l'humidité et la turbidité modulent cette probabilité.
Le nombre de particules récupérées suit une loi binomiale déterministe
(`createRng(seed, label)`), calculée exactement jusqu'à `n = 512`, puis par
approximation normale au-delà.

L'or récupéré est `K · m` ; l'or perdu est `M - récupéré`. Un résultat n'est
détecté que si la masse récupérée dépasse le seuil de détection (`0,0001 g`
pour le fin, `0,0002 g` pour le grossier). Un résultat négatif est affiché comme
**non détecté**, avec la mention explicite qu'il ne prouve pas l'absence de
gisement.

Le résultat public contient l'or observé, la teneur estimée, la confiance et une
interprétation. L'or récupéré, perdu et non traité exact reste dans
`SampleLedger`.

## 4. Équations et hypothèses de calibration

Hypothèses de travail, non validées scientifiquement :

- les strates sont des volumes moyens par cellule ; l'extraction est un
  échantillonnage latéral moyen, pas une excavation localisée ;
- la porosité et la densité viennent de `MATERIAL_PROPERTIES` et servent à
  convertir volume apparent, volume solide et masse ;
- l'or est réparti uniformément dans chaque strate échantillonnée ;
- les particules d'or fin et grossier sont indépendantes et de masse nominale
  fixe ;
- la récupération dépend de l'outil, de l'eau, du temps et de conditions
  simples (gel, humidité, turbidité) ;
- les seuils de détection et les probabilités de récupération sont des
  **paramètres de calibration**, pas des valeurs historiques démontrées ;
- aucun `Math.random()` n'est utilisé ; le déterminisme repose sur la graine et
  les labels de flux.

Outils :

| Outil | Volume défaut | Volume max | Surface max | Profondeur max | Eau |
|---|---:|---:|---:|---:|---|
| `shovel` | 0,05 m³ | 0,20 m³ | 0,10 m² | 1,20 m | non |
| `auger` | 0,03 m³ | 0,08 m³ | 0,03 m² | 2,00 m | non |
| `pan` | 0,02 m³ | 0,04 m³ | 0,05 m² | 0,50 m | oui |

La battée exige `1000 L/m³` et un temps minimal ; la durée augmente avec le
volume, le gel et les conditions dégradées.

## 5. Conservation avant/après

Invariant global volume apparent :

```text
volume initial + roche mère érodée
  = stock géologique final + transit + exports + prélèvements
```

Invariant global or :

```text
or initial (alluvions + sources)
  = or stocké + transit + exports + source restante + attente + or prélevé
```

Le ledger de prospection détaille en plus :

```text
or prélevé = or récupéré + or perdu + or non traité
```

`computeConservationBalance({ ..., samples })` et
`validateV2Simulation(result, { samples })` vérifient ces égalités. Le contrôle
d'inventaire de `GoldCycleState.validate({ samples })` soustrait l'or prélevé.
`GeologyState.validate()` vérifie que le budget `sample` reste non négatif, que
le nombre de prélèvements est entier et que les bilans matière/or sont
compatibles avec les budgets M3/M4/M6.

## 6. Tests et résultats

`npm test` : **96/96 tests réussis** depuis GRM-GAME-02B (93 historiques
avant cette mission, dont les 86 tests M1–M7B). Les trois ajouts couvrent le
rollback atomique d'`extractMaterial()`.

Les 7 tests M8B couvrent :

1. extraction locale, provenance, volume solide, masse et budget `sample` ;
2. prélèvement de toute la colonne et conservation des strates historiques ;
3. refus des volumes, surfaces et profondeurs impossibles ;
4. prélèvements répétés et conservation cumulée ;
5. battée statistique déterministe, récupération/perte et résultat public ;
6. service complet, connaissance joueur filtrée, conservation globale et
   validation de simulation avec prélèvement aurifère ;
7. conditions, outils et résultat négatif explicitement non concluant.

Le test d'audit legacy et les empreintes des 5 graines restent inchangés.
`audit/audit-report.json` est restauré après les exécutions de test.

## 7. Exemple reproductible

```bash
npm run prospect:v2 -- --seed=m8b-demo --size=20 --periods=1
```

La cellule de démonstration est choisie par diagnostic interne (or le plus
superficiel, sinon alluvions les plus épaisses). Exemple observé :

```text
Cellule #138 (18; 6)
Surface 88,73 m, roche mère 86,36 m, alluvions 2,37 m
Prélèvement #0 : 0,02 m³, surface 0,05 m², profondeur 0,4 m, outil shovel
Battée : or observé, fin 314,863 mg, grossier 276,149 mg, total 591,012 mg
Teneur estimée : 29,550612 g/m³, confiance 95 %
Interprétation : or observé dans le prélèvement
Audit interne : or prélevé fin 429,286 mg, grossier 286,191 mg
Validation : OK
```

Variantes :

```bash
npm run --silent prospect:v2 -- --seed=m8b-demo --json
npm run prospect:v2 -- --seed=m8b-demo --frozen --pan-duration=1800
npm run prospect:v2 -- --seed=m8b-demo --cell=138 --volume=0.02 --area=0.05
npm run prospect:v2 -- --seed=m8b-demo --skip-pan
```

La sortie `--json` sépare `public` (connaissance joueur) et `internalAudit`
(diagnostic). Le contrôle de non-fuite vérifie que `public` ne contient pas
`goldFine`/`goldCoarse`.

## 8. Limites restantes

- pas de géométrie de trou, de parois, d'effondrement ni de pit 2D/3D ;
- prélèvements répétés sur la colonne moyenne, pas sur un volume local exact ;
- pas de nappe phréatique, de pompage, de traitement de l'eau ni de rejets ;
- conditions saisonnières simplifiées ; pas de cycle de saisons complet ;
- paramètres de battée et seuils de détection non validés scientifiquement ;
- pas de compétence joueur, d'usure d'outil, de stockage ou de transport
  d'échantillons ;
- pas d'économie, de vente d'or, de machines ni de sondages ;
- pas de sauvegarde/restauration de l'état de prospection ;
- `GeologyState.extractMaterial()` est désormais atomique, mais
  `ProspectionService.extractSample()` conserve une seconde transaction :
  l'extraction géologique est validée avant l'ajout au `SampleLedger`. Si cet
  ajout échoue, la géologie reste extraite sans échantillon correspondant.
  Ce risque résiduel n'est pas corrigé par GRM-GAME-02B et nécessiterait une
  transaction conjointe géologie + `SampleLedger` ;
- pas d'interface Android, pas de rendu des strates ni de branchement dans
  `pipeline.js` ;
- V2 reste expérimental et ne doit pas être présenté comme validé.
