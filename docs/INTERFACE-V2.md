# Interface du moteur géologique V2 — GÉO-02C / M0 et fondations M1

**Statut** : contrat préparé en M0, complété par les fondations M1
(`StrataStore`, `GeologyState`, événements, érosion datée). Le **générateur V2
n'est toujours pas implémenté**. Le moteur `legacy` reste le moteur par défaut et
la référence de comparaison. Détails M1 : `docs/V2-STRATES-M1.md`.

Ce document définit ce qu'un futur moteur V2 devra respecter pour être
utilisable sans modifier l'interface tactile, les tests de non-régression ni le
système d'audit.

---

## 1. Sélection du moteur

Point d'entrée unique : `src/pipeline.js`.

```js
import {
  generateWorld,
  DEFAULT_ENGINE,
  listEngines,
  resolveEngine,
} from "./src/pipeline.js";

generateWorld({ seed: "yukon-1901" });                 // legacy (défaut)
generateWorld({ seed: "yukon-1901", engine: "legacy" }); // explicite
generateWorld({ seed: "yukon-1901", engine: "v2" });     // lève une erreur (M0/M1)
```

- `DEFAULT_ENGINE` vaut `"legacy"`.
- `listEngines()` renvoie `["legacy", "v2"]`.
- `resolveEngine(nom)` renvoie `{ name, generate }` ou lève une erreur explicite
  pour un moteur inconnu.
- L'option `engine` est consommée par le sélecteur et **n'est jamais transmise
  aux paramètres géologiques**. Les paramètres legacy restent identiques.
- Le monde retourné porte `world.engine = "legacy" | "v2"`.

En M0 et M1, `engine: "v2"` lève une erreur `Moteur V2 non implémenté` : c'est
volontaire. M1 fournit les fondations de stockage et d'érosion, mais aucune
génération complète. Le générateur V2 sera branché dans une mission ultérieure,
après validation des fondations.

---

## 2. Entrée attendue

Le générateur reçoit un objet d'options :

| Champ | Type | Rôle |
|---|---|---|
| `seed` | string | Graine texte ; tout aléa passe par le PRNG seedé |
| `engine` | `"legacy"` ou `"v2"` | Sélection du moteur, consommée par le sélecteur |
| autres champs | selon moteur | Surcharges de paramètres ; le legacy conserve `DEFAULT_PARAMS` |

Contraintes :

- aucun `Math.random()` ;
- même graine + même moteur ⇒ mêmes empreintes ;
- ordre d'itération stable et tie-breaks déterministes ;
- les paramètres legacy existants doivent rester interprétés de la même façon
  tant que le legacy est la référence.

---

## 3. Sortie attendue

Le monde retourné doit exposer au minimum les champs utilisés aujourd'hui par
l'interface, les tests et l'audit. Des champs supplémentaires sont autorisés
(strates datées, événements, bilans par période), mais ils ne doivent pas
casser ce contrat.

### 3.1 Métadonnées

| Champ | Type | Rôle |
|---|---|---|
| `engine` | string | Moteur effectif |
| `seed` | string | Graine normalisée |
| `params` | object | Paramètres effectifs, sérialisables |
| `size` | number | Côté de la grille (256) |
| `cellMeters` | number | Taille d'une cellule (4 m) |

### 3.2 Relief et hydrologie

| Champ | Type | Rôle |
|---|---|---|
| `relief.elev` | Float32Array | Relief initial |
| `relief.yMain` | Float32Array | Axe de la vallée principale |
| `relief.zMain` | Float32Array | Profil longitudinal |
| `relief.distMain` | Float32Array | Distance à l'axe de la vallée |
| `relief.tributaries` | array | Affluents (métadonnées) |
| `hydroBed` | object | Hydrologie sur la roche mère |
| `hydroBed.filled` | Float32Array | Surface après remplissage des dépressions |
| `hydroBed.down` | Int32Array | Direction d'écoulement aval |
| `hydroBed.accum` | Float64Array | Accumulation de flux |
| `hydroSurface` | object | Même structure, appliquée à la surface finale |

### 3.3 Roche mère, chenaux et sources

| Champ | Type | Rôle |
|---|---|---|
| `bedrockTop` | Float32Array | Toit de la roche mère |
| `paths` | array | Chenaux `{ name, base, width, y, level(x) }` |
| `pathMasks` | Uint8Array[] | Empreintes des chenaux |
| `sources` | array | `{ x, y, idx, radius, mass, releasedMass, phase }` |
| `phaseGold` | Float32Array[] | Or déposé par phase |
| `terraceMask` | Uint8Array | Terrasses observables |

### 3.4 Colonnes et or

`world.columns` doit rester compatible avec `getColumn()` et l'inspecteur :

| Champ | Type | Rôle |
|---|---|---|
| `surface` | Float32Array | Topographie finale |
| `bedrockTop` | Float32Array | Roche mère finale sous la surface |
| `thickness` | Float32Array[5] | Épaisseurs des 5 couches visibles |
| `litho` | Uint8Array[5] | Identifiants de lithofaciès |
| `goldMass` | Float32Array[5] | Masse d'or par couche |
| `basement` | Uint8Array | Type de socle |
| `inValley` | Uint8Array | Masque de vallée |
| `payThickness` | Float32Array | Épaisseur du paquet L2+L3 |
| `payMass` | Float32Array | Masse du paquet L2+L3 |
| `payGrade` | Float32Array | Teneur du paquet L2+L3 |
| `cellArea` | number | Surface d'une cellule (16 m²) |

Un moteur V2 peut remplacer les 5 couches par des strates datées, mais doit
fournir un **adaptateur** produisant ces champs pour l'interface actuelle. Une
future mission d'interface pourra exposer directement les strates, mais ce
n'est pas dans le périmètre M0/M1.

### 3.5 Audit et bilans

`world.ledger` doit rester interrogeable :

| Champ | Rôle |
|---|---|
| `seed`, `params` | Contexte de génération |
| `stages` | Étapes `{ name, stats, hashes }` |
| `gold` | `{ released, deposited, inTransit, reworked, byPhase }` |
| `snapshot()` | Rapport d'audit sérialisable |
| `addStage(name, stats, hashes)` | Enregistrement d'étape |

Le moteur V2 peut ajouter des champs (`exported`, bilans sédimentaires,
empreintes par période, strates) et des étapes d'audit supplémentaires.

---

## 4. Invariants exigés

### Déterminisme

- Même graine + même moteur ⇒ empreintes strictement identiques.
- Aucun appel à `Math.random()`.
- Les sous-flux du PRNG doivent être nommés par période/processus.

### Conservation de la matière

- Or : `libéré + remobilisé = déposé + exporté + en transit`.
- Sédiments : `produits + hérités = déposés + exportés + en transit`.
- Roche : `érodée = sédiments produits` (aux approximations documentées près).
- Aucune masse ou épaisseur négative, aucune création arbitraire d'or.

### Colonnes

- `bedrockTop + Σ épaisseurs = surface` (tolérance numérique).
- Périodes non décroissantes du bas vers le haut pour les strates datées ; les
  sous-événements d'une même période restent ordonnés par `eventId` et par
  l'ordre d'appel déterministe.

### Compatibilité legacy

Tant que le legacy est la référence :

- ses empreintes multi-graines doivent rester strictement identiques ;
- sa distribution d'or ne doit pas changer ;
- ses paramètres et son bilan doivent rester comparables ;
- l'interface tactile ne doit pas être modifiée.

---

## 5. Référence et outils de comparaison

### Référence legacy

`audit/legacy-reference.json` contient les empreintes et bilans de référence
pour cinq graines :

- `yukon-1901`
- `bonanza-creek-42`
- `klondike-1898`
- `eldorado-7`
- `fortymile-3`

Régénération explicite :

```bash
node tools/generate-reference.js
```

Ce fichier ne doit être régénéré qu'après une décision explicite de changement
de référence. Les tests le comparent au legacy courant.

### Comparaison de moteurs

```bash
node tools/compare-engines.js --seeds=yukon-1901 --engines=legacy,v2
node tools/compare-engines.js --json
node tools/compare-engines.js --strict
```

Le rapport indique, pour chaque graine :

- les moteurs disponibles ;
- les erreurs de moteur indisponible ;
- les comparaisons d'empreintes et le nombre de divergences.

En M0/M1, `v2` est volontairement indisponible. `--strict` échoue donc tant que
le générateur V2 n'est pas implémenté ; le mode par défaut reste informatif.

### Tests

`tests/run_tests.js` vérifie :

- le moteur par défaut ;
- la sélection explicite `legacy` ;
- l'erreur explicite pour `v2` et pour un moteur inconnu ;
- l'absence de fuite de `engine` dans les paramètres ;
- l'égalité stricte du legacy courant avec `audit/legacy-reference.json` sur
  les cinq graines ;
- le comparateur d'empreintes ;
- depuis M1, le stockage dynamique des strates, l'ordre des périodes, la
  surface, l'érosion partielle/complète, les discordances, les budgets et le
  déterminisme.

---

## 6. Périmètre M0

Inclus :

- générateur legacy figé dans `src/legacy/` ;
- sélecteur `legacy` / `v2` dans `src/pipeline.js` et `src/engines.js` ;
- stub V2 explicite dans `src/v2/` ;
- empreintes et bilans de référence multi-graines ;
- outil de comparaison ;
- tests de non-régression ;
- documentation du contrat V2.

Exclus en M0 :

- tout algorithme V2 (strates, périodes, hydrologie évolutive, érosion,
  transport, or couplé) ;
- les étapes M1 à M7 ;
- toute modification du gameplay ou de l'interface tactile ;
- toute modification de la distribution d'or legacy.

---

## 7. Périmètre M1

Inclus :

- `src/v2/constants.js` : processus, lithologies, types d'événements, tolérances ;
- `src/v2/events.js` : journal déterministe des événements ;
- `src/v2/strataStore.js` : stockage SoA dynamique, érosion, colonnes ;
- `src/v2/geologyState.js` : état global, dépôts, érosion, discordances,
  surface, budgets, validation ;
- `src/v2/index.js` : exports publics des fondations ;
- 6 tests V2, soit 28/28 au total ;
- documentation `docs/V2-STRATES-M1.md`.

Exclus en M1 :

- branchement du générateur V2 dans `src/pipeline.js` ;
- hydrologie évolutive, sédimentation automatique, transport d'or V2 ;
- adaptateur legacy → strates synthétiques pour l'interface ;
- toute modification du gameplay ou de l'interface tactile ;
- toute modification de la distribution d'or legacy.
