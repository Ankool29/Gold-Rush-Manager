# Transport, tri et dépôt chronologique des sédiments V2 — GÉO-02G / M4

**Statut** : implémentation M4 terminée, validée. Le générateur V2 n'est
**toujours pas disponible** ; `legacy` reste le moteur par défaut et la
référence. M4 n'est pas branché sur `src/pipeline.js` et ne modifie ni le
gameplay ni l'interface tactile.

---

## 1. Portée

M4 consomme le registre sédimentaire produit par M3 et ajoute une passe de
transport/dépôt déterministe au-dessus de `GeologyState` et de l'hydrologie M2 :

- ingestion des nouveaux enregistrements du `SedimentLedger` ;
- transport le long du réseau hydrologique réel, cellule par cellule ;
- capacité de transport dépendante du débit, de la pente et de la classe
  granulométrique ;
- distinction suspension / charriage ;
- tri naturel : le gravier et les roches se déposent avant le sable, qui se
  dépose avant le limon et l'argile ;
- dépôt dans les zones calmes : chenal, barre, plaine d'inondation, lac,
  bassin fermé ;
- export explicite aux exutoires ouverts ;
- stocks en transit persistants entre périodes ;
- création de vraies strates datées, avec événement de dépôt et référence à
  l'événement d'érosion source ;
- modification de la surface, puis recalcul de l'hydrologie ;
- bilans de matière et d'or vérifiables.

M4 ne réalise pas :

- les terrasses, les paléochenaux et la migration de chenaux (M5) ;
- la concentration préférentielle de l'or, les pièges et la remobilisation
  avancée (M6) ;
- la déplétion des sources géologiques et les veines aurifères (M6) ;
- la génération V2 jouable ni le branchement dans `pipeline.js` (M7) ;
- l'interface tactile ou l'adaptateur legacy → strates.

---

## 2. Fichiers et exports

| Fichier | Rôle |
|---|---|
| `src/v2/sedimentTransport.js` | capacité de transport, routage D8, tri, dépôt, export |
| `src/v2/transportLedger.js` | registre des paquets de sédiment, stocks en transit, dépôts et exports |
| `src/v2/sedimentationState.js` | séquence hydrologie → transport → dépôt → surface → hydrologie |
| `src/v2/geologyState.js` | `addDeposit` accepte des métadonnées d'événement (`eventData`) |
| `src/v2/constants.js` | modes de transport, propriétés granulométriques, défauts M4, `LITHO.ROCK` |
| `src/v2/index.js` | exports publics M4 |

Exports publics :

```js
import {
  SedimentationState,
  SedimentTransportLedger,
  computeTransportCapacity,
  routeSediment,
  SEDIMENTATION_DEFAULTS,
  TRANSPORT_MODE,
  TRANSPORT_MODE_NAMES,
  TRANSPORT_PROPERTIES,
  TRANSPORT_STATUS,
  TRANSPORT_STATUS_NAMES,
} from "./src/v2/index.js";
```

---

## 3. Séquence M4

La séquence complète d'une période est :

1. hydrologie avant érosion ;
2. érosion M3 et production des sédiments ;
3. hydrologie après érosion ;
4. ingestion des nouveaux enregistrements du registre M3 ;
5. routage sur l'hydrologie **avant dépôt**, avec transactions de dépôt et
   d'export exécutées et validées dans `routeSediment()` ;
6. collecte des reçus et identifiants déjà créés, sans nouvelle application ;
7. recalcul de l'hydrologie après les crédits de surface, si nécessaire ;
8. enregistrement du résumé de transport et des bilans.

`ErosionState` et `SedimentationState` peuvent partager la même instance de
géologie, d'hydrologie et de registre sédimentaire :

```js
const erosion = new ErosionState({ geology, hydrologyOptions: { ... } });
const sedimentation = new SedimentationState({ erosionState: erosion });

erosion.erodePeriod({ period: 3 });
sedimentation.depositPeriod({ period: 3 });
```

Le routage utilise une vue hydrologique figée avant les dépôts. Les strates et
la surface sont créditées pendant les transactions, mais leurs nouvelles altitudes
ne modifient pas les directions ou capacités calculées pour les autres paquets de
cette période. L'ordre des paquets reste déterministe ; le partage des capacités
et les limites numériques peuvent dépendre de cet ordre.

---

## 4. Modèle de transport

### 4.1 Capacité de transport

Pour une cellule et une classe granulométrique :

```text
E = (Q / Qref)^a × (S / Sref)^b
capacité = capacityScale × referenceThickness × cellArea × E
```

- `Q` : débit relatif M2 (`hydrology.discharge`) ;
- `S` : pente vers le récepteur D8, calculée sur `hydrology.filled` ;
- `Qref` : `cellArea × max(1, channelThreshold)` par défaut ;
- `Sref` : `referenceSlope`, `0,02 m/m` par défaut ;
- `a` : `dischargeExponent`, `0,5` par défaut ;
- `b` : `slopeExponent`, `1` par défaut ;
- `capacityScale` : propriété de la classe granulométrique ;
- `referenceThickness` : épaisseur de calibration, `1 m` par défaut.

La capacité est un **volume solide transportable par cellule, par classe et par
période**. Elle augmente avec le débit et la pente. Une cellule sans récepteur,
sans pente positive ou sans débit a une capacité nulle.

### 4.2 Routage

Chaque enregistrement M3 devient un **paquet** dans
`SedimentTransportLedger`. Le paquet conserve :

- l'événement et la période d'érosion source ;
- la cellule source ;
- la cellule courante ;
- l'origine, la lithologie, la classe, le mécanisme et le caractère partiel ;
- le mode de transport ;
- les volumes en place et solide, la masse et l'or fin/grossier initiaux ;
- les quantités restantes, déposées et exportées ;
- les événements de dépôt et d'export.

Le routage suit `hydrology.down` (D8), du haut vers le bas. À chaque cellule :

- si la cellule est un exutoire ouvert, le reliquat est exporté ;
- si la cellule est un puits fermé ou une dépression fermée, le reliquat est
  déposé localement ;
- sinon, la capacité disponible est consommée. Si la charge dépasse la
  capacité, un dépôt conservatif est tenté pour l'excédent. Le reliquat continue
  vers l'aval si la capacité existante le permet ; sinon il reste actif sur place.

La capacité est partagée entre les paquets d'une même cellule et d'une même
classe pour une période. L'ordre de traitement est l'ordre déterministe de
création des paquets. Cette approximation évite de transporter plusieurs fois
la même capacité.

### 4.3 Tri granulométrique

Les propriétés sont des **hypothèses de calibration**, pas des mesures de
terrain :

| Classe | Mode | Mobilité | `capacityScale` | Vitesse de chute relative |
|---|---|---:|---:|---:|
| Gravier | charriage | 0,15 | 0,18 | 0,50 |
| Sable | charriage | 0,50 | 0,80 | 0,05 |
| Limon | suspension | 1,00 | 1,50 | 0,002 |
| Argile | suspension | 1,25 | 2,00 | 0,0005 |
| Matière organique | suspension | 1,40 | 1,80 | 0,001 |
| Roche remaniée | charriage | 0,08 | 0,10 | 0,80 |
| Mixte | charriage | 0,50 | 0,80 | 0,05 |

À conditions égales, une classe fine a une capacité plus grande et se dépose
donc plus loin qu'une classe grossière. Le tri est émergent : il n'y a pas de
règle qui force artificiellement le gravier à rester près de la source.

### 4.4 Dépôt et environnements

Le processus de dépôt dépend de la cellule et du mode de transport :

| Contexte | Processus de strate | Environnement |
|---|---|---|
| Exutoire ouvert | aucun dépôt | `outlet` |
| Dépression / lac | `LAKE` | `lake` |
| Puits fermé | `COLLUVIUM` | `closedSink` |
| Hors réseau | `OVERBANK` | `floodplain` |
| Suspension en faible énergie | `OVERBANK` | `overbank` |
| Gravier ou roche dans le réseau | `BAR` | `bar` |
| Autres dépôts dans le réseau | `CHANNEL` | `channel` |

Le seuil de faible énergie est `lowEnergyThreshold`, `0,5` par défaut.

### 4.5 Export et bassins fermés

- En mode `open`, les cellules de bord sont des exutoires : les quantités
  effectivement transférables sont créditées à `exported`, avec un événement
  `SEDIMENT_EXPORT` déjà créé dans le reçu. Un reliquat reste actif.
- En mode `closed`, les puits de bord et dépressions fermées déclenchent une
  tentative de dépôt local. Les quantités non déposables restent dans `remaining` ;
  aucun export n'est créé.
- Un paquet reste **en transit** tant qu'une de ses cinq quantités restantes est
  positive, même sous les tolérances. Il peut rester actif à cause de
  `maxTravelSteps`, d'un dépôt impossible/partiel ou d'une limite de représentation.
  Les périodes suivantes le retrouvent sans réingérer son enregistrement source.

---

## 5. Volumes, porosité, densité et or

### 5.1 Conventions

- `bulkVolume` : volume en place, pores inclus ;
- `solidVolume` : volume des grains ;
- `porosity = 1 − solidVolume / bulkVolume` ;
- `thickness = bulkVolume / cellArea` ;
- `mass = solidVolume × grainDensity` pour les matériaux M3 ;
- l'or est transporté avec le sédiment hôte, sans enrichissement préférentiel
  en M4.

### 5.2 Fractionnement

La fraction `f` définit la demande de dépôt : `cible = remaining × f`.
La transaction recherche ensuite des crédits effectivement représentables dans
les strates et les cumuls du paquet. La porosité stockée est Float32 et l'épaisseur
Float64 ; le solide et la masse crédités sont calculés à partir de cette géométrie.
Les cinq débits effectifs doivent égaler les crédits physiques correspondants.

```text
remaining après = remaining avant − crédit effectif
initial = remaining + deposited + exported
```

Les fractions effectives peuvent donc différer de `f`, séparément pour l'or fin
et grossier. Aucun reliquat n'est supprimé. Le reçu décrit le crédit réalisé,
pas la demande initiale. La section « Transactions conservatives C4 » détaille
la recherche numérique et ses limites.

### 5.3 Roche mère remaniée

À la sortie de M3, les enregistrements de roche mère ne portent pas d'or ; M6
peut y ajouter l'or libéré des sources avant l'ingestion M4. Pour éviter de créer une strate
de « roche mère » au-dessus de la roche mère, M4 la dépose sous la lithologie
`LITHO.ROCK` (« roche remaniée »), de classe `ROCK`. L'origine
`MATERIAL.BEDROCK` reste conservée dans les métadonnées de l'événement de
dépôt et dans le registre de transport.

### 5.4 Budgets et tolérances

`SedimentationState.validate()` vérifie :

- la conservation de chaque paquet :
  `initial = restant + déposé + exporté` ;
- l'égalité entre le total initial des paquets et les enregistrements M3
  traités ;
- l'égalité entre les dépôts M4 et l'incrément des budgets de `GeologyState` ;
- l'absence de valeurs invalides ou négatives ;
- la validité de la géologie et de l'hydrologie.

Les crédits physiques de chaque transaction utilisent la porosité réellement
stockée ; les différences non transférables restent dans le paquet. Les budgets
globaux restent des sommes Number arrondies, contrôlées avec les tolérances
absolues/relatives existantes. Ces tolérances ne définissent pas si un stock existe
et ne permettent jamais d'effacer un reliquat. Les tests indépendants vérifient
les cinq stocks, sans utiliser les budgets comme oracle.

---

## 6. Paramètres et unités

| Paramètre | Défaut | Unité | Rôle |
|---|---:|---|---|
| `referenceDischarge` | `null` | m³ / temps relatif | débit de référence ; dérivé si nul |
| `referenceSlope` | 0,02 | m/m | pente de référence |
| `referenceThickness` | 1 | m | épaisseur de calibration de la capacité |
| `dischargeExponent` | 0,5 | — | exposant du débit |
| `slopeExponent` | 1 | — | exposant de la pente |
| `maxTravelSteps` | `null` | cellules | étapes maximales par paquet et par période ; `cellCount` si nul |
| `lowEnergyThreshold` | 0,5 | — | seuil de dépôt de la suspension en plaine |

La période est un entier relatif sans durée absolue. Le débit reste un débit
**relatif** M2 : M4 ne définit pas encore d'échelle hydraulique absolue.

---

## 7. API

### 7.1 `computeTransportCapacity`

```js
const info = computeTransportCapacity({
  hydrology,
  cell: 24,
  grainClass: GRAIN_CLASS.SILT,
  options: { referenceDischarge: 1, referenceSlope: 0.02 },
});
```

Retourne `{ cell, grainClass, capacity, energy, slope, discharge, mode,
mobility }`. La fonction ne modifie aucun état.

### 7.2 `routeSediment`

```js
const routing = routeSediment({
  geology,
  hydrology,
  transport,
  period: 3,
  options: { maxTravelSteps: 8 },
});
```

Retourne `{ config, deposits, exports, stats, surfaceChanged }`. Les paquets,
les crédits géologiques et les événements de dépôt/export sont déjà mis à jour.
`deposits` et `exports` sont des **reçus de transactions exécutées et validées**,
avec `eventId` ; ils ne doivent jamais être appliqués une seconde fois, ni par
`SedimentationState`, ni par un autre consommateur.

Un dépôt ou export partiel décrit uniquement le crédit effectif. Le reste demeure
accessible dans `remaining`, avec un statut actif. Un transfert impossible ou nul
n'émet aucun reçu et ne déclare aucun dépôt. En cas d'erreur, la transaction en
cours est annulée ; les précédentes transactions de l'appel peuvent déjà avoir
réussi. L'appel entier n'est pas un rollback global : avec le coordinateur, le
contexte devient dirty et doit être repris depuis le dernier checkpoint valide,
sans rejouer des reçus sur l'état partiellement modifié.

### 7.3 `SedimentationState`

```js
const state = new SedimentationState({
  geology,
  hydrologyState,
  sediment,
  transportOptions: { referenceSlope: 0.02 },
});

const out = state.depositPeriod({ period: 3, reason: "crue" });
```

Retourne `{ routing, deposits, exports, record, hydrologyBefore,
hydrologyAfter, recomputed }`. `routeSediment()` a déjà effectué les dépôts,
les exports et leurs événements. `SedimentationState` collecte ces reçus et leurs
identifiants, actualise l'hydrologie si nécessaire et ajoute uniquement le résumé
`SEDIMENT_TRANSPORT`. Il ne réapplique aucun dépôt et ne recrée aucun événement
d'export.

Méthodes disponibles :

- `getHistory()` : historique par période ;
- `getCurrent()` : dernier résultat complet ;
- `getHydrology()` : état hydrologique partagé ;
- `getSediment()` : registre M3 ;
- `getTransport()` : registre M4 des paquets ;
- `snapshot()` : instantané sérialisable pour les tests et l'audit ;
- `validate()` : validation géologie + hydrologie + sédiments + transport +
  bilans.

### 7.4 Reprise et `processedCount`

`SedimentationState` traite les enregistrements du `SedimentLedger` à partir de
`processedCount`. Par défaut, un état neuf traite tout le registre existant.
Pour reprendre un état sauvegardé, il faut fournir `processedCount` et le
registre de transport déjà rempli. Sans cette précaution, les anciens
enregistrements seraient ingérés une seconde fois.

---

## 8. Événements et traçabilité

M4 ajoute ou enrichit les événements suivants :

| Événement | Contenu |
|---|---|
| `DEPOSIT` | strate déposée, période, cellule, processus, lithologie, épaisseur, porosité, or, `sourceEventId`, `sourcePeriod`, `sourceCell`, `sourceMaterial`, `grainClass`, `transportMode`, `environment`, fraction déposée, capacité et énergie |
| `SEDIMENT_EXPORT` | cellule d'exutoire, bassin, volumes, masse, or, source et classe |
| `SEDIMENT_TRANSPORT` | résumé de la période : nombre de paquets, dépôts, exports, stocks en transit, événements de dépôt/export, hydrologie avant/après |

Chaque strate déposée conserve son `eventId` de dépôt et sa période. L'événement
de dépôt référence l'événement d'érosion source, ce qui permet à M5 de
retrouver l'origine d'un matériau sans fusionner les couches d'époques
distinctes.

---

## 9. Tests M4

Huit tests ont été ajoutés dans `tests/run_tests.js` :

1. capacité dépendante du débit, de la pente et de la granulométrie ;
2. transport le long du réseau réel et tri fin/grossier ;
3. dépôts de faible énergie, lacs et bassins fermés ;
4. strates datées, volume, porosité et épaisseur ;
5. relief modifié et hydrologie recalculée ;
6. conservation matière/or, exports et stocks en transit ;
7. déterminisme multi-événements et plusieurs topographies ;
8. historique, événements et interface M5.

La suite complète passe **49/49**. Les empreintes legacy et
`audit/legacy-reference.json` n'ont pas été modifiés.

---

## 10. Limites connues

- Le routage est D8, pas MFD : les paquets ne se répartissent pas entre
  plusieurs récepteurs. C'est une simplification déterministe du réseau M2.
- Aucune remobilisation des sédiments déjà déposés : M4 ne fait qu'éroder via
  M3, transporter et déposer. Le recyclage des dépôts relève de M5/M6.
- Pas d'échange vertical explicite entre suspension et charriage : le mode est
  fixé par la classe granulométrique.
- Pas de tri préférentiel de l'or : l'or suit la fraction de sédiment hôte.
  La concentration aurifère est réservée à M6.
- Les capacités et les propriétés granulométriques sont des hypothèses de
  calibration. Elles devront être comparées à des morphologies plausibles.
- Le nombre de strates peut croître rapidement : chaque dépôt partiel crée un
  événement et une strate. Aucun plafond arbitraire n'est imposé, mais la
  compaction et le budget mémoire restent à valider sur Android.
- Les dépôts de roche mère remaniée utilisent `LITHO.ROCK`, nouvelle
  lithologie M4 ; l'adaptateur d'interface devra la prendre en compte.
- `processedCount` doit être fourni explicitement lors d'une reprise ; ce n'est
  pas encore un mécanisme de sauvegarde complet.
- Les performances Android ne sont pas mesurées.
- Aucun branchement dans `pipeline.js` : `engine: "v2"` lève toujours
  `Moteur V2 non implémenté`.

---

## 11. Interface préparée pour M5

M5 (chenaux, terrasses, paléochenaux) pourra s'appuyer sur :

- `SedimentationState.getTransport()` pour les paquets, leurs cellules de
  dépôt, leurs volumes et leurs événements ;
- `SedimentationState.getHistory()` pour les périodes, les exports, les dépôts
  et les changements de surface ;
- `GeologyState.getColumn(cell)` pour les strates datées et leurs
  métadonnées d'événement ;
- `EventLog` pour retrouver les événements `DEPOSIT`, `SEDIMENT_EXPORT` et
  `SEDIMENT_TRANSPORT` ;
- `hydrology` recalculée après dépôt pour détecter les captures, les
  dépressions et les changements de réseau ;
- les champs `environment`, `process`, `grainClass`, `transportMode` et
  `sourceEventId` des dépôts pour distinguer chenal, barre, plaine, lac et
  bassin fermé.

M5 ne doit pas modifier les paquets M4 ni les strates déjà déposées ; il devra
ajouter ses propres événements et métadonnées de chenaux/terrasses.

## Checkpoint restaurable V1 — M11E-4

Les méthodes `snapshot()` ci-dessus restent des rapports d'audit. La reprise
fidèle utilise désormais le contrat séparé [Checkpoint M4 V1](V2-M4-CHECKPOINT-V1.md).
`preparePeriod(options)` expose la frontière après ingestion ; `depositPeriod()`
sans options reprend sa préparation en conservant l'hydrologie et les options.
L'appel traditionnel `depositPeriod(options)` reste disponible. Cette extraction
ne corrige ni les fragments sautés C4 ni les seuils du transport.
Les quatre frontières sont après M3, après M6, après ingestion et après M4.
Un état incohérent résultant de C4 est refusé ; reprendre le dernier checkpoint
valide. La publication durable nécessite un adaptateur atomique conforme.

## Transactions conservatives C4 — M11E-5

Les règles de présence utilisent désormais **zéro exact** pour les cinq métriques.
Les tolérances générales de validation et les seuils physiques de calibration du
transport restent inchangés. Un petit volume n'est jamais assimilé à une absence
de matière. Un paquet terminé avec `remaining` positif est explicitement refusé.

### Ingestion

Chaque enregistrement est vérifié : cinq nombres finis non négatifs, cellule
existante, solide ≤ apparent, volume apparent positif si une métrique est positive.
Un enregistrement exactement nul est reconnu vide sans créer de paquet. Sinon,
les cinq valeurs et la provenance sont copiées sans arrondi supplémentaire.
`processedCount` avance après chaque insertion réussie. En cas d'exception après
l'append du paquet, cet append est annulé et le curseur reste sur l'enregistrement.
Les enregistrements précédemment ingérés ne sont pas retraités à la reprise.
Le registre peut conserver une entrée incohérente pour diagnostic ; elle n'est
jamais consommée silencieusement et l'erreur doit être traitée explicitement.

### Dépôt réel et reçu de transaction

`routeSediment()` **applique désormais les dépôts géologiques et les événements
d'export avant de retourner leurs reçus**. Il ne faut plus appeler `addDeposit()`
une seconde fois sur `routing.deposits`. `SedimentationState` enregistre les reçus
et leurs identifiants sans rejouer les crédits. L'hydrologie utilisée pour tous
les paquets reste celle préparée avant transport : les écritures de surface ne
modifient pas le routage des autres paquets de cette période.

`conservativeSediment.js` prépare une géométrie correspondant aux types stockés :
Float64 pour l'épaisseur et les deux ors, Float32 pour la porosité. Le crédit
physique prévu vaut :

```text
apparent = épaisseur × surface de cellule
solide   = apparent × (1 − porosité stockée)
masse    = solide × densité de la lithologie déposée
```

Chaque crédit est borné par la demande et le stock restant. Une transformation
sans erreur de la soustraction exige un débit réellement représentable égal au
crédit ; le cumul `packet.deposited` doit pouvoir enregistrer exactement le même
montant. Les classes d'or sont traitées séparément, avec réduction conservative
de leur montant si nécessaire. Les stocks négatifs, non finis ou un solide
restant supérieur à son volume apparent sont refusés comme candidats.

La recherche d'épaisseur est déterministe et bornée : maximum compatible avec
les stocks, huit valeurs Float64 voisines inférieures, puis grilles binaires
progressivement plus grossières. L'évaluation est paresseuse : aucun calcul des
candidats supplémentaires si le premier convient. Cette recherche ne garantit
pas le dépôt maximal ni de trouver toute solution mathématiquement possible.
L'absence de candidat conserve intégralement le stock dans `remaining`.

Le crédit géologique est contrôlé après écriture, avant tout débit du paquet.
Un reçu et le statut DEPOSITED ne sont produits que pour une vraie strate créditée,
et seulement si les cinq quantités restantes sont nulles pour le statut terminal.
Une erreur ou un crédit différent du plan annule la nouvelle strate, les compteurs,
la surface et les événements ajoutés. Le journal de rollback est local : pas de
copie du monde ni de nouveau réservoir. Une croissance d'allocation des tableaux
peut rester après une erreur ; la reprise du checkpoint retrouve l'allocation
sauvegardée. Le coordinateur marque toujours la phase interrompue dirty.

Un reliquat d'un dépôt partiel reste actif. S'il dépasse la capacité aval au-delà
de la tolérance de capacité existante, il reste
à sa cellule courante au lieu de franchir la capacité sous couvert du dépôt prévu.
La modification de surface est signalée d'après l'altitude réellement enregistrée,
y compris lorsque plusieurs petits dépôts ont des effets cumulatifs. La précision
Float32 de l'hydrologie et son cache existant ne sont pas modifiés.

### Export, résidus et limites

L'export prépare lui aussi les cinq débits et les cumuls effectivement représentables.
L'événement est créé avant le débit, avec rollback du journal s'il échoue ; seuls
les montants transférés sont crédités à `exported`. Un export partiel laisse un
paquet actif, et un transfert nul ne produit aucun événement.

Un volume subnormal peut être ingéré sans perte mais donner une épaisseur nulle
après division par la surface. Dans ce cas aucun dépôt n'est déclaré. Un volume
subnormal représentable en épaisseur peut au contraire être réellement déposé.
Les résidus, y compris une classe d'or ou une masse sans support géométrique
résiduel après arrondis, restent dans le paquet existant ; aucun volume n'est
inventé. Ils ne sont pas de nouvelles entrées autorisées dans le registre source.
Ils peuvent rester bloqués indéfiniment dans un bassin fermé. Les proportions
numériques des classes transférées peuvent différer des fractions cibles, parfois
significativement lorsqu'un montant commun n'est pas trouvé ; les stocks séparés restent conservés. Aux limites extrêmes, le refus
peut être plus important que quelques ULP.

Les budgets globaux restent des sommes Number, avec les erreurs usuelles de
sommation et les validations existantes. Un crédit impossible à enregistrer comme
incrément positif fini dans son compteur est différé ; aucune tolérance globale
n'est modifiée. Les bilans physiques exacts ne sont pas déduits de ces compteurs.

### Checkpoint V1 et validation

Le format, les champs, les statuts, le modèle identifié et le décodeur checkpoint
V1 sont inchangés. Les reliquats utilisent le champ `remaining` existant.
Un checkpoint produit avec les méthodes de transport/ingestion du HEAD publié
`3f84775692995d20fc27c6fdbe5c748418b62289` a été restauré et continué avec la
correction : graphes identiques après continuation par le moteur corrigé.
Cela n'est pas une promesse de trajectoire identique entre ancien moteur bogué
et moteur corrigé. Un ancien état déjà incohérent reste refusé, sans reconstruction
à partir des seuls agrégats d'audit.

Les 17 scénarios checkpoint restent présents. Les deux scénarios attendant le
saut C4 ou un faux dépôt vérifient maintenant l'ingestion, le maintien actif et
la restauration réussie. Le scénario P1-01 M10A utilise le reçu déjà exécuté et
vérifie stock géologique + reliquat ; il ajoute le bilan de masse physique et le
bilan solide complet. La porosité attendue est celle représentée en Float32 ;
aucune tolérance n'est relâchée. Les trois autres scénarios M10A sont inchangés.
M11A exige C4 conforme, garde C5 en XFAIL et C6 explicitement ouverte.

`npm run test:regression:c4` : 15 scénarios stricts, oracle BigInt indépendant des
cinq valeurs Float64 stockées, contrôles de chaque paquet, provenance, sous-normaux,
capacité/dépôt partiels, exports, interruptions et chaîne réelle M3 → M6 → M4.
Résidus physiques mesurés : exactement zéro pour chacune des cinq métriques
sur ces scénarios, localement et après reprise/périodes sans nouvelle érosion.
Il ne s'agit pas d'une validation scientifique complète du moteur.

`node --expose-gc tools/benchmark-c4.js 1000` mesure une entrée de fragments
homogènes de 1e-10 m³, 2,65e-7 kg et 5e-5 g par classe dans un bassin fermé.
L'ingestion et le dépôt incluent les validations du coordinateur. Le coût mémoire
comprend nouveaux paquets, strates, événements et capacités allouées. Les fragments
qui étaient sautés créent désormais chacun un paquet conservant leur provenance.
Les historiques restent append-only : croissance sans borne indépendante du nombre
de périodes. Aucun regroupement ni compactage implicite n'est introduit. Android
reste à mesurer ; les mesures Node ne sont pas des garanties de performance mobile.

### Mesures exploratoires finales (Node, non Android)

Trois processus frais, sans autre suite de validation en cours :

| Fragments | Paquets / strates créés | Ingestion + validation | Dépôt + validation | Hausse du tas après GC |
|---|---:|---:|---:|---:|
| 100 | 100 / 100 | 20,2 ms | 23,2 ms | 0,60 Mo |
| 1 000 | 1 000 / 1 000 | 76,1 ms | 109,5 ms | 2,63 Mo |
| 10 000 | 10 000 / 10 000 | 400,8 ms | 866,2 ms | 22,65 Mo |

Aucun paquet restant actif dans ce scénario homogène après dépôt. Pour 10 000
fragments, hausse RSS observée ~98,17 Mo et pic du processus ~150,86 Mo, incluant
runtime, registre source, validations, capacités et allocations temporaires.
Les valeurs varient selon JIT/GC/machine ; elles ne sont pas des bornes ni une
mesure Android. Les voisins Float64 sont calculés avec deux mots uint32 : pas de
BigInt en production dans ce mécanisme. L'oracle BigInt est réservé aux tests.

Bilan historique C4 de cent fragments : valeurs nominales d'entrée 1e-8 m³
apparent, 1e-8 m³ solide, 2,65e-5 kg, 0,005 g fin et 0,005 g grossier. L'oracle
additionne leurs valeurs binaires effectives, sans comparer des totaux arrondis :
écart avant/après exactement nul pour les cinq classes, même après restauration.
