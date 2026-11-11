# Fondations du sous-sol chronologique V2 — GÉO-02D / M1

**Statut** : fondations M1 implémentées et testées. Le générateur V2 n'est
**toujours pas disponible** ; `legacy` reste le moteur par défaut et la
référence. L'hydrologie M2 est traitée séparément dans `docs/V2-HYDRO-M2.md` ;
M1 ne contient toujours ni sédimentation automatique ni transport d'or V2.

---

## 1. Portée

M1 fournit les structures de données et les opérations de base permettant de
représenter une succession de dépôts datés :

- `StrataStore` : stockage compact des strates par cellule ;
- `GeologyState` : état géologique global et budgets ;
- `EventLog` : journal déterministe des dépôts, érosions et discordances ;
- opérations d'ajout, d'érosion, de discordance et de lecture de colonne.

Le moteur V2 n'est pas branché sur `src/pipeline.js`. `generateWorld({ engine:
"v2" })` lève toujours une erreur explicite.

---

## 2. StrataStore

### 2.1 Représentation

Tableaux de structures (SoA), avec un pool global et un index de sommet par
cellule. Aucun objet JavaScript par strate.

| Champ | Type | Unité / rôle |
|---|---|---|
| `eventId` | `Uint32Array` | identifiant d'événement |
| `period` | `Uint32Array` | période géologique relative |
| `process` | `Uint8Array` | roche, chenal, barre, débordement, colluvion, lac, sol, discordance |
| `litho` | `Uint8Array` | gravier, sable, limon, argile, matière organique, socle |
| `thickness` | `Float64Array` | épaisseur, mètres |
| `porosity` | `Float32Array` | fraction 0–1 |
| `goldFine` | `Float64Array` | masse d'or fin, grammes |
| `goldCoarse` | `Float64Array` | masse d'or grossier, grammes |
| `next` | `Int32Array` | strate inférieure dans la pile |
| `top` | `Int32Array` | sommet de pile par cellule |

Ordre de grandeur : **42 octets par emplacement alloué** (hors en-têtes de tableaux), plus
`top` (4 octets par cellule). À 8 strates par cellule sur 65 536 cellules, les
strates occupent environ **21 Mio**, hors surcapacité et objets d'historique.

### 2.2 Capacité dynamique

Le pool démarre avec `initialCapacity` et **double** dès qu'il est plein. Une
liste libre réutilise les emplacements libérés. Il n'y a **aucune limite
arbitraire du nombre de strates par cellule** ; la seule limite pratique est la
mémoire disponible.

Les périodes et identifiants d'événements sont des entiers **uint32** : aucune
limite de type 8 ou 16 bits n'est imposée au nombre de périodes.

### 2.3 Position dans la succession

La position n'est pas stockée : elle est déduite de la pile chaînée.
`column(cell)` renvoie les strates du bas vers le haut avec :

- `position` : 0 = plus ancienne ;
- `bottomOffset` / `topOffset` : hauteur cumulée au-dessus de la roche mère ;
- les champs de la strate.

L'ajout vérifie que la période n'est pas antérieure à celle de la strate
sommitale. Les périodes égales sont autorisées pour représenter plusieurs
sous-événements d'une même période.

---

## 3. GeologyState

`GeologyState` contient :

| Champ | Rôle |
|---|---|
| `size`, `cellMeters`, `cellArea` | géométrie de la grille |
| `bedrockTop` | altitude du toit de roche mère, `Float64Array` |
| `strata` | `StrataStore` |
| `events` | `EventLog` |
| `surface` | altitude de surface recalculée, `Float64Array` |
| `currentPeriod` | période courante |
| `budgets` | cumuls sédiments et or pour les futurs bilans |

`surface[cell]` est recalculée après chaque opération :
`bedrockTop[cell] + Σ épaisseurs`.

### 3.1 Événements

`EventLog` attribue des identifiants séquentiels déterministes. Types utilisés :

- `deposit` : ajout d'une strate ;
- `erosion` : érosion avec quantités retirées ;
- `unconformity` : discordance.

Les strates référencent leur événement via `eventId`. Un `eventId` fourni
explicitement est enregistré s'il n'existe pas encore, afin d'éviter les
collisions futures.

### 3.2 Budgets

`budgets.sediment` cumule :

- `depositedBulkVolume`, `depositedSolidVolume` ;
- `erodedBulkVolume`, `erodedSolidVolume`.

`budgets.gold` cumule :

- `depositedFine`, `depositedCoarse` ;
- `erodedFine`, `erodedCoarse`.

Les volumes stockés sont obtenus via `state.totals()`. La conservation attendue
est `déposé − érodé = stocké`.

---

## 4. Unités et tolérances

| Grandeur | Unité |
|---|---|
| épaisseur, altitude | mètre (m) |
| surface de cellule | mètre carré (m²) |
| volume | mètre cube (m³) |
| or | gramme (g) |
| porosité | fraction sans dimension, 0–1 |
| période | entier relatif, sans unité de temps absolue |

Tolérances numériques (`TOLERANCE` dans `src/v2/constants.js`) :

| Constante | Valeur | Usage |
|---|---|---|
| `thickness` | `1e-6 m` | strate considérée vide / comparaison fine |
| `altitude` | `1e-4 m` | surface vs somme des épaisseurs |
| `gold` | `1e-4 g` | conservation de l'or |
| `volume` | `1e-3 m³` | conservation des volumes |
| `porosity` | `1e-6` | bornes 0–1 |
| `relative` | `1e-6` | comparaisons relatives futures |

Depuis M11B-2, les épaisseurs et les deux masses d'or sont en `Float64Array` ;
la porosité reste en `Float32Array`. Les retraits partiels sont réconciliés
depuis les différences avant/après écriture : volumes et masse proviennent du
retrait géométrique effectif, les deux débits d'or de leurs stocks respectifs.
Un retrait géométrique nul ne débite pas d'or. Les altitudes
`bedrockTop` et `surface` sont en `Float64Array` pour éviter la perte des
petites érosions cumulées. Les cumuls de budget sont en nombres JavaScript
(double précision).

Les reliquats `unmetThickness` et `unmetVolume` exposent la demande non satisfaite,
y compris sous les seuils existants ; aucun résidu physique caché n'est ajouté.
Une strate n'est supprimée complètement par érosion que si la demande atteint
son épaisseur ; une proximité sous `TOLERANCE.thickness` ne justifie plus un
retrait supplémentaire. Les discordances nulles sans or sont toujours nettoyées,
mais une strate nulle portant de l'or n'est pas débitée sans matière.

Pour un prélèvement, `sampleDepth` et les détails des strates décrivent le retrait
effectif ; `cellThicknessRemoved * cellArea` fournit son volume apparent.
Une extraction nulle retourne `sampleEventId: null`, sans événement ni budget
de prélèvement. `ProspectionService.extractSample()` la refuse explicitement
avant `SampleLedger`, dont le contrat exige un volume positif.

La migration ajoute 12 octets par emplacement (3 Mio pour une capacité de
262 144), et augmente le pic de croissance. Aucune mesure Android comparative
n'est disponible. Un futur format binaire devra distinguer Float32/Float64 ;
les instantanés actuels ne constituent pas une sauvegarde complète restaurable.

---

## 5. Opérations

### 5.1 Ajout d'une strate datée

```js
state.addDeposit(cell, {
  period: 3,
  process: PROCESS.CHANNEL,
  litho: LITHO.GRAVEL,
  thickness: 1.2,
  porosity: 0.25,
  goldFine: 0.4,
  goldCoarse: 1.1,
});
```

Un événement `deposit` est créé si aucun `eventId` n'est fourni. La surface et
les budgets sont mis à jour.

### 5.2 Érosion partielle ou complète

```js
const removed = state.erode(cell, 2.5, { period: 4 });
```

Retour :

| Champ | Rôle |
|---|---|
| `requestedThickness` | épaisseur demandée |
| `removedThickness` | épaisseur réellement retirée |
| `removedGoldFine`, `removedGoldCoarse` | or retiré (g) |
| `removedBulkVolume`, `removedSolidVolume` | volumes retirés (m³) |
| `removedStrata` | détail par strate touchée |
| `removedStratumCount` | nombre de strates touchées |
| `fullyRemovedCount` | nombre de strates entièrement supprimées |
| `unmetThickness` | épaisseur demandée non satisfaite |
| `erosionEventId` | événement d'érosion |
| `unconformityEventId` | événement de discordance, si créé |

Une érosion partielle réduit l'épaisseur et l'or proportionnellement. Une
érosion complète retire la strate et passe à la suivante. Si au moins une strate
matérielle est entièrement retirée, une discordance est enregistrée par défaut.
`recordUnconformity: false` désactive ce comportement.

### 5.3 Enregistrement manuel d'une discordance

```js
state.recordUnconformity(cell, { period: 5 });
```

Insère un marqueur de processus `UNCONFORMITY`, d'épaisseur nulle, de lithologie
`NONE`, sans or. Le marqueur conserve la période et l'événement de discordance.

### 5.4 Lecture d'une colonne complète

```js
const column = state.getColumn(cell);
```

Retourne `bedrockTop`, `surface`, `totalThickness` et `strata`, chaque strate
contenant sa position, ses offsets, ses altitudes `bottomAltitude` /
`topAltitude`, sa période, son processus, sa lithologie, son épaisseur, sa
porosité et son or.

### 5.5 Calcul de surface

```js
const z = state.computeSurface(cell);
```

Calcule `bedrockTop[cell] + Σ épaisseurs`. `recomputeAllSurfaces()` recalcule
toutes les cellules.

---

## 6. Invariants

- Aucune épaisseur négative.
- Aucune masse d'or négative.
- Ordre des périodes non décroissant du bas vers le haut.
- `bedrockTop + Σ épaisseurs = surface` à la tolérance près.
- Conservation : `déposé − érodé = stocké` pour les volumes et l'or.
- Les quantités retournées par l'érosion sont exactement celles retirées des
  strates, aux arrondis `Float32` près.
- Aucun aléa : les opérations sont déterministes et ne dépendent que de leur
  ordre d'appel.

`state.validate()` retourne `{ ok, issues, totals }` et vérifie ces invariants.
C'est un outil de diagnostic, pas une opération de production.

---

## 7. Tests

`npm test` exécute **28 tests**, dont 6 nouveaux tests V2 :

- empilement de 4 096 strates avec capacité initiale de 2, périodes > 65 535 ;
- ajout, empilement, surface et colonne complète ;
- érosion partielle avec quantités et conservation ;
- érosion complète de plusieurs strates, discordance et reliquat ;
- rejet des périodes antérieures, épaisseurs et or négatifs ;
- conservation des budgets et déterminisme de deux états identiques.

Les tests legacy existants restent inchangés. Les cinq graines de référence
conservent exactement leurs empreintes. `audit/legacy-reference.json` n'est pas
régénéré.

---

## 8. Limites et décisions techniques

- Le générateur V2 reste volontairement indisponible : M1 ne construit pas de
  monde complet.
- L'adaptateur legacy → strates synthétiques pour l'interface n'est pas inclus
  dans M1 ; il reste à définir avant toute exposition des strates dans l'UI.
- L'érosion ne touche pas la roche mère ; `unmetThickness` signale le reliquat
  qui devra être traité par un futur module d'érosion de socle.
- Les marqueurs de discordance ont une épaisseur nulle. Une érosion qui atteint
  un marqueur le retire ; une nouvelle discordance est enregistrée si des
  strates matérielles sont entièrement retirées.
- Les budgets sont initialisés à partir des strates déjà présentes lors de la
  construction de `GeologyState`.
- `validate()` parcourt toutes les cellules et toutes les strates : outil de
  test, pas de boucle de rendu.
- Les performances Android ne sont pas encore mesurées ; la structure est
  dimensionnée pour rester dans l'ordre de grandeur de la conception GÉO-02B.
- Aucun changement d'interface tactile, de gameplay, d'hydrologie, de
  sédimentation automatique ou de transport d'or.

---

## 9. Préparation pour M2

M2 devra ajouter l'hydrologie évolutive et la boucle de périodes. Les fondations
M1 fournissent déjà :

- des piles de strates datées et modifiables ;
- un état global avec surface, roche mère et période courante ;
- un journal d'événements ;
- des budgets de matière ;
- des opérations d'érosion retournant les volumes et l'or à transporter.

M2 a depuis défini les champs hydrologiques par période, l'ordre des opérations
et les empreintes de période, sans modifier le générateur legacy. Voir
`docs/V2-HYDRO-M2.md`.

M3 a depuis ajouté l'érosion verticale/latérale, l'érosion de roche mère et le
registre sédimentaire au-dessus de ces fondations, sans modifier le générateur
legacy. Voir `docs/V2-EROSION-M3.md`.
