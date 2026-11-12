# Cycle de l'or couplé V2 — GÉO-02I / M6

**Statut** : M6 terminée et validée. **76/76 tests** à la clôture ; les 61 tests
M1–M5 restent verts ; empreintes legacy inchangées ; générateur V2 toujours
indisponible. M7 fournit désormais l'orchestrateur expérimental
(`docs/V2-INTEGRATION-M7.md`).

Le moteur `legacy` reste le moteur par défaut et la référence. M6 n'est pas
branché sur `src/pipeline.js` et ne modifie ni le gameplay ni l'interface
tactile.

---

## 1. Portée

M6 ajoute un cycle de l'or cohérent au-dessus des états M1–M5 :

- inventaire initial distinguant l'or déjà stocké dans les strates et l'or
  restant dans la roche mère ;
- sources aurifères finies dans la roche mère, avec déplétion ;
- libération proportionnelle au volume de roche réellement érodé ;
- transport de l'or fin et grossier avec les paquets sédimentaires M4 ;
- classification de pièges naturels à partir des paléochenaux, terrasses,
  graviers, contacts de roche mère et creux du toit rocheux ;
- concentration locale par redistribution verticale, sans création de masse ;
- remaniement de placers anciens lors de l'érosion de strates aurifères ;
- conservation fine/grossière et inventaire global vérifiable ;
- déterminisme multi-périodes.

M6 ne réalise pas :

- la génération V2 jouable ni le branchement dans `pipeline.js` (M7) ;
- la calibration finale des teneurs, pay streaks et distributions (M7) ;
- l'adaptateur legacy → strates ni l'interface tactile ;
- une simulation scientifique validée.

---

## 2. Fichiers et exports

| Fichier | Rôle |
|---|---|
| `src/v2/goldCycle.js` | `GoldSourceLedger`, classification des pièges, concentration locale |
| `src/v2/goldCycleState.js` | `GoldCycleState`, orchestration, inventaire, historique et validation |
| `src/v2/geologyState.js` | budgets `sourceReleasedFine/Coarse`, redistribution d'or entre strates |
| `src/v2/strataStore.js` | `adjustGold` pour déplacer l'or sans changer la matière |
| `src/v2/sedimentLedger.js` | ajout d'or aux sédiments et autorisation de l'or de roche mère |
| `src/v2/transportLedger.js` | autorisation de l'or de roche mère dans les paquets |
| `src/v2/erosionState.js` | validation de l'or libéré par les sources |
| `src/v2/constants.js` | événements, défauts et constantes M6 |
| `src/v2/index.js` | exports publics M6 |

Exports publics :

```js
import {
  GoldSourceLedger,
  GoldCycleState,
  classifyGoldTraps,
  concentrateGoldInTraps,
  GOLD_CYCLE_DEFAULTS,
  EVENT_TYPE,
  MATERIAL,
} from "./src/v2/index.js";
```

Événements ajoutés : `EVENT_TYPE.GOLD_RELEASE`,
`EVENT_TYPE.GOLD_REWORKING`, `EVENT_TYPE.GOLD_CONCENTRATION`.

---

## 3. Séquence d'utilisation

L'ordre est important : la libération doit précéder l'ingestion M4, et la
concentration intervient après le dépôt M4 et l'analyse géomorphologique M5.

```js
const erosion = new ErosionState({ geology });
const sedimentation = new SedimentationState({ erosionState: erosion });
const gold = new GoldCycleState({
  geology,
  erosionState: erosion,
  sedimentationState: sedimentation,
  geomorphology: null,
});

gold.addSources([
  { cell: 42, concentrationFine: 0.8, concentrationCoarse: 0.4, thickness: 2 },
]);

// 1. Érosion M3.
erosion.erodePeriod({ period: 1 });

// 2. Libération de l'or de roche mère avant le transport M4.
gold.releaseSources({ period: 1 });

// 3. Transport et dépôt M4.
sedimentation.depositPeriod({ period: 1 });

// 4. Analyse des paléochenaux et terrasses M5.
const geomorphology = new GeomorphologyState({
  geology,
  hydrology: sedimentation.getHydrology(),
});
geomorphology.analyzePeriod({ period: 1 });

// 5. Concentration dans les pièges identifiés par M5.
gold.applyTrapConcentration({
  period: 1,
  geomorphology,
  hydrology: sedimentation.getHydrology(),
});
```

Après une concentration, `geomorphology.refresh({ period })` peut être appelé
pour recalculer les champs d'or des corps et terrasses.

---

## 4. Sources et inventaire

### 4.1 Source finie

`GoldSourceLedger` stocke, par cellule de roche mère :

- `initialFine`, `initialCoarse` : masse initiale en grammes ;
- `remainingFine`, `remainingCoarse` : masse restante ;
- `releasedFine`, `releasedCoarse` : masse libérée ;
- `initialVolume` : volume rocheux support de référence ;
- `erodedVolume`, `erodedVolumeCompensation` : partie haute du cumul consommé
  et correction signée (somme compensée), en m³. Le volume consommé est leur somme.

Une source peut être décrite par une masse totale ou par une concentration :

```js
ledger.addSource({
  cell: 42,
  concentrationFine: 0.8,   // g/m³
  concentrationCoarse: 0.4, // g/m³
  thickness: 2,             // m de roche minéralisée
});
```

Depuis M11C-2, tout volume effectif fini strictement positif est pris en compte,
même sous 0,001 m³ ; un support initial fini strictement positif est admissible,
même sous ce seuil. Le filtre d'initialisation des sources pauvres et les seuils
d'érosion amont ne changent pas. La loi cumulée reste :

```text
volume_consommé = erodedVolume + erodedVolumeCompensation
fraction_érodée = min(1, volume_consommé / initialVolume)
cible_cumulée_or_libéré = or_initial × fraction_érodée
transfert_effectif = stock_restant_avant - stock_restant_après
```

Une source peu érodée libère donc peu d'or ; une source épuisée ne libère plus
rien. Aucun or ne peut être libéré au-delà de la masse initiale.

La somme utilise une addition de Neumaier, puis une normalisation de la paire
haute/basse. La compensation peut être négative : ce n'est pas un volume physique
négatif ni un réservoir supplémentaire. Le disponible est calculé comme
`(initialVolume - erodedVolume) - erodedVolumeCompensation` et chaque consommation
est plafonnée à ce disponible. À épuisement, la paire devient `(initialVolume, 0)`
et les deux reliquats d'or sont entièrement libérés. Un volume nul ou un support
épuisé ne change pas l'état et ne produit aucun transfert.

Les cibles restantes sont calculées depuis les masses et le volume initiaux,
en évitant la soustraction de nombres proches au voisinage de l'épuisement.
Les stocks restants sont bornés à `[0, stock_avant]`. Le transfert retourné est
leur différence effectivement représentable, séparément pour fin et grossier ;
le cumul libéré est réconcilié comme `initial - restant`. Les volumes, stocks et
compensations incohérents ou non finis sont rejetés avant mutation lors d'une
libération positive. L'absence de gisement reste un transfert nul.

`GoldCycleState.releaseSources()` crédite ces transferts réels aux sédiments,
budgets et totaux avant l'ingestion M4, avec le curseur de traitement existant.
Lors de M11C-2, le seuil événementiel C5 restait inchangé ; il est supprimé
par M11F-2, selon le contrat de traçabilité ci-dessous.

### Précision, instantanés et coût

L'invariance entre partitions porte sur un même volume effectif et un gisement
initial fixe, dans les limites numériques ; l'égalité bit à bit n'est pas promise.
Une fraction d'or sous la résolution du stock reste dans ce stock jusqu'à ce
qu'un débit soit représentable ou que le support soit épuisé. Aucun crédit fictif
n'est produit. Les cumuls de budgets et les diagnostics restent des doubles.

Les tests M11C-2 utilisent une somme binaire exacte indépendante (BigInt, seulement
dans les tests). Résidus maximaux observés : volume compensé `6,462e-14 m³`,
bilan d'or crédité + restant `1,102e-13 g`, cible d'or `2e-15 g`, différence d'or
entre partitions nominalement équivalentes `6,939e-17 g`. La campagne inclut des
volumes extrêmes ; ces bornes observées ne sont pas des garanties universelles.

Le champ `erodedVolumeCompensation` est ajouté aux sources et aux totaux des
instantanés pour ne pas perdre cet état numérique lors d'une continuation.
Justification : sans ce champ, les petites contributions accumulées disparaîtraient
à la reprise. L'extension est additive ; un ancien état sans champ utilise zéro.
Les fichiers de sauvegarde et un mécanisme complet de restauration ne sont pas
introduits ou modifiés. Le test de continuation recharge une copie JSON de la
source dans un ledger neuf. Les contributions déjà perdues dans un ancien état
ne sont pas reconstituées automatiquement.

Coût : O(1) par enregistrement, un Number supplémentaire par source (plus le coût
de propriété JavaScript et sa copie dans les instantanés), aucun tampon de matière
ou nouvelle dépendance. Les performances et la mémoire Android comparatives
ne sont pas mesurées ; les historiques existants ne sont pas compactés.

### 4.2 Inventaire global

`GoldCycleState.inventory()` expose :

- `initialFine/Coarse` : or alluvial initial + or initial de roche mère ;
- `storedFine/Coarse` : or actuellement dans les strates ;
- `inTransitFine/Coarse` : or dans les paquets M4 ;
- `exportedFine/Coarse` : or sorti à l'exutoire ;
- `pendingFine/Coarse` : or produit mais pas encore ingéré par M4 ;
- `sourceRemainingFine/Coarse` : or encore dans la roche mère ;
- `primaryFine/Coarse` : or libéré par les sources M6 ;
- `reworkedFine/Coarse` : or remanié depuis d'anciennes strates ;
- `concentratedFine/Coarse` : or déplacé par concentration (pas de masse
  nouvelle).

La validation M6 vérifie :

```text
or initial total =
  or stocké + or en transit + or exporté + or en attente + or restant en source
```

pour l'or fin et l'or grossier, séparément.

---

## 5. Libération et budgets M3/M4

`GoldCycleState.releaseSources()` parcourt uniquement les nouveaux
enregistrements du `SedimentLedger` :

- un enregistrement de roche mère libère l'or de sa source et l'ajoute au
  sédiment ;
- un enregistrement de sédiment compte l'or remanié, sans le recréer ;
- `processedSedimentCount` évite tout double comptage entre périodes.

L'or de roche mère est ajouté aux budgets
`geology.budgets.gold.sourceReleasedFine/Coarse`. La validation M3 compare donc
le registre sédimentaire à :

```text
or érodé des strates + or libéré des sources
```

Cela permet de conserver les validations M3/M4 existantes sans modifier les
budgets de dépôt/érosion des strates. Les registres sédimentaire et de transport
autorisent explicitement l'or d'origine roche mère lorsqu'ils sont utilisés par
M6.

La libération doit être appelée avant `SedimentationState.depositPeriod()` pour
les sédiments concernés ; sinon M6 lève une erreur explicite.

---

## 6. Pièges naturels

`classifyGoldTraps()` construit un poids de piège par cellule à partir de M5 et
de l'hydrologie :

| Source | Contribution indicative |
|---|---|
| paléochenal préservé | 0,35 × fraction préservée |
| cellule de gravier | +0,25 |
| contact de roche mère | +0,30 |
| paléochenal enfoui | +0,10 |
| paléochenal réactivé | +0,10 |
| terrasse d'accumulation/mixte | 0,40 × fraction préservée |
| terrasse d'érosion | 0,30 × fraction préservée |
| terrasse au contact de la roche mère | +0,20 |
| gravier ou barre dans le chenal actif | +0,15 |
| roche mère affleurante dans le chenal | +0,20 |
| creux local du toit rocheux | +0,10 |

Le poids est plafonné par `GOLD_CYCLE_DEFAULTS.maxTrapWeight` (1 par défaut).
Un piège n'est **jamais** approvisionné artificiellement : sans or disponible
dans la colonne, il reste stérile.

---

## 7. Concentration locale

`concentrateGoldInTraps()` redistribue l'or à l'intérieur d'une colonne :

- la strate piège est la strate basale préférée (gravier, chenal ou barre) ;
- les strates situées au-dessus fournissent l'or ;
- une fraction plus forte de l'or grossier que de l'or fin est déplacée
  (`coarseTransferFraction` > `fineTransferFraction`) ;
- la matière, l'épaisseur et la masse totale d'or sont inchangées ;
- aucun multiplicateur de masse n'est appliqué.

Cette opération est une simplification post-dépôt de type winnowing vertical.
Elle crée une teneur basale plus forte et un gradient vertical, mais ne modélise
pas encore le départ physique des sédiments légers ni la migration latérale de
l'or.

---

## 8. Remaniement

L'érosion d'une strate aurifère par M3 produit un sédiment porteur d'or. M6 le
compte comme `reworkedFine/Coarse`, puis M4 le transporte et le dépose à
nouveau. Si ce sédiment est réérodé plus tard, il est de nouveau compté comme
remanié : c'est un transfert interne, pas une création.

Les événements `GOLD_RELEASE` et `GOLD_REWORKING` conservent la période, les
cellules et les masses concernées. Aucun or remanié n'est compté deux fois dans
l'inventaire.

---

## 9. Tests M6

15 tests ajoutés, soit **76/76** :

1. source finie et libération proportionnelle ;
2. sources multiples, concentration initiale et cas limites ;
3. libération avant M4 et conservation des budgets M3/M4 ;
4. transport fin/grossier de l'or libéré ;
5. pièges issus des paléochenaux et terrasses M5 ;
6. concentration locale sans création d'or et tri grossier ;
7. piège favorable mais stérile ;
8. gravier basal au contact de la roche mère ;
9. remaniement d'un placer ancien sans double comptage ;
10. or enfoui et paléochenal réactivé ;
11. conservation fine/grossière avec exports et transit ;
12. compatibilité M5 sans invalider les structures ;
13. déterminisme multi-cycles et sensibilité aux sources ;
14. erreurs, périodes antérieures et registre absent ;
15. API, événements et instantané complet.

Commande :

```bash
npm test
```

`npm test` régénère `audit/audit-report.json`. Pour un état de travail propre,
restaurer ce fichier généré avant la revue ou le commit :

```bash
git checkout -- audit/audit-report.json
```

---

## 10. Limites connues

- La distribution des sources est fournie par l'appelant ; M6 ne place pas
  encore de veines ni de linéaments géologiques.
- L'épaisseur minéralisée est un paramètre simple ; aucune géométrie 3D de
  source n'est modélisée.
- La concentration est une redistribution verticale locale, pas un transport
  sélectif complet pendant le dépôt.
- Le remaniement suit les strates érodées, mais il n'y a pas de remise en
  suspension sélective de l'or déjà déposé sans érosion.
- Les poids de pièges sont des hypothèses de conception, pas des mesures.
- M6 n'est pas branché sur la génération V2 ; M7 reste à faire.
- Aucune validation scientifique ou de terrain.

## Concentration conservative — M11D-2

Le périmètre est uniquement `concentrateGoldInTraps`, après M11B-2 (stocks
Float64) et M11C-2 (sources). Les seuils de sélection et fractions physiques
restent inchangés ; C4, C5 et C6 ne sont pas corrigées par cette mission.

### Contrat numérique

Pour chaque donneur et chaque classe d'or, une transaction est préparée sans
écriture. La demande est arrondie vers le bas sur une grille puissance de deux
au moins aussi grossière que l'espacement des deux stocks. Les différences
avant/après proposées sont ensuite vérifiées par une transformation sans erreur
(TwoSum appliqué à la soustraction) : partie principale égale au montant,
résidu exactement nul. Ce contrôle est obligatoire : la grille seule ne suffit
pas lors du franchissement d'une frontière de binade.

Seuls les montants finis, positifs, inférieurs ou égaux à la demande et au stock,
avec débit réel = crédit réel **exactement**, sont appliqués. Les deux classes
sont préparées avant écriture ; elles peuvent avoir des résultats différents.
Les stocks ne deviennent ni négatifs ni infinis. Le receveur courant est repris
après chaque transaction ; les instantanés initiaux ne servent pas aux crédits
suivants. Les événements et cumuls utilisent les montants effectivement acceptés.
Tout mouvement accepté produit un événement, même si sa quantification le fait
passer sous le seuil de sélection. Un appel sans mouvement ne produit aucun
événement. Les cumuls restent des additions Number, avec leur arrondi habituel ;
ils ne constituent pas un réservoir physique ni un oracle de conservation exacte.

### Mouvements non exécutés

Si le montant commun proposé est nul, déborde ou échoue au contrôle exact,
aucun mouvement de cette classe n'est effectué. L'or reste physiquement chez le
donneur, sans reliquat caché, crédit différé ou modification de sauvegarde.
L'algorithme ne recherche pas le transfert maximal représentable : il peut
refuser un mouvement pour lequel une recherche plus complexe trouverait une
solution. Une petite contribution devant un très grand receveur peut rester
bloquée sur tous les appels suivants. C'est une limite explicite de résolution,
pas une disparition d'or. Les fractions transférées peuvent donc être légèrement
réduites, ou nulles aux limites numériques. Le scénario minimal M11D-1 devient
une absence de mouvement (stock basal 2^44 g, donneur 1/1024 g par classe).

### Choix et coût

Une représentation avec reliquat permettrait de différer les crédits mais
exigerait un nouvel état physique/numerique, ses inventaires, sa provenance et
sa sauvegarde. Elle n'est pas retenue : les invariants sont satisfaits sans cela.
Le contrôle ajoute un coût constant par classe et donneur, sans BigInt en
production, dépendance ou tableau persistant. L'ordre de traitement reste
identique et déterministe. Les recherches existantes des strates restent le
coût dominant sur les grandes colonnes. Android n'a pas été mesuré ; aucune
garantie comparative de temps ou de mémoire globale n'est avancée.

Les tests utilisent un oracle indépendant BigInt sur les valeurs Float64
stockées, avec égalité exacte des bilans locaux et globaux par classe, contrôle
des écritures appariées, événements, cumuls, géométrie et cellules témoins.


## M11F-2 — Contrat de traçabilité GOLD_RELEASE

Un appel à `releaseSources()` qui effectue au moins un transfert positif crée
exactement un événement `GOLD_RELEASE`, sans comparaison à une tolérance.
Un appel sans débit d'or effectif ne crée pas cet événement, même si la
compensation C2 a accumulé du volume. Aucun regroupement différé entre appels
ou périodes n'est effectué.

Les champs existants (`type`, `id`, `period`, `reason`, `releasedFine`,
`releasedCoarse`, `cells`) sont conservés. `cells` contient uniquement les cellules
primaires effectivement contributrices, triées. Le remaniement utilise son propre
ensemble de cellules positives ; son critère de création d'événement est inchangé.

Le champ additionnel `contributions` est toujours présent sur les nouveaux événements,
dans l'ordre des enregistrements sédimentaires :

```js
{ sedimentIndex, eventId, cell, period, goldFine, goldCoarse }
```

`eventId` référence l'événement d'érosion du registre sédimentaire partagé,
`sedimentIndex` son index durable et `cell` la clé du gisement courant. La période
de contribution est celle du sédiment ; la période de l'événement est celle de
l'appel M6. Les deux classes sont conservées séparément, zéro compris. Les totaux
Number sont des résumés arrondis : le contrôle doit sommer indépendamment les
contributions, notamment face aux grands écarts d'ordre de grandeur.

Une transaction locale sauvegarde les stocks sources touchés (compensation
comprise), les crédits sédimentaires concernés, les budgets/cumuls, le curseur,
l'historique courant et la position du journal. Toute exception de l'appel restaure
ces états, y compris lorsqu'`EventLog.add()` a déjà inséré un événement ou que
l'événement de remaniement suivant échoue. Les identifiants sont restaurés avec
`nextId`. Cela couvre les exceptions JavaScript récupérables, pas une interruption
brutale du processus ou un épuisement mémoire empêchant tout rollback.

Dans le coordinateur checkpoint, une phase en erreur reste dirty : restaurer le
dernier checkpoint valide avant continuation. Le contrat binaire V1, son modèle et
son décodeur sont inchangés ; les champs additionnels sont encodés dans le graphe
existant. Les anciens événements sans contributions restent lisibles, sans
reconstruction ni réparation de leur traçabilité historique.

Les débits/crédits physiques, les budgets Number et leurs limites d'arrondi restent
inchangés. Plus d'événements implique des identifiants/empreintes V2 ultérieurs
différents. Coût persistant O(contributions + appels positifs) ; journal d'annulation
transitoire O(enregistrements BEDROCK traités + sources touchées). Aucun historique
n'est compacté et aucune provenance n'est supprimée. Android reste à mesurer.
