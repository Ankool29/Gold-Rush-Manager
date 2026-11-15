# Checkpoint M4 V1 — M11E-4

Statut : checkpoint V1 publié en M11E-4. La correction C4 M11E-5 utilise ce
format sans le modifier ; C5 et C6 restent ouvertes. Les rapports `snapshot()`
existants restent distincts des checkpoints restaurables.

## Portée et dépendances

Le profil est la continuation M3 → M6 → M4, pas un nouveau moteur ni une reprise
automatique de `runV2Simulation`. Le bundle embarque géologie, EventLog, StrataStore,
hydrologie, M3, registre sédimentaire, M4/transport et M6/sources. La géomorphologie
peut être embarquée ; ses références géologie/hydrologie sont alors vérifiées.
Tout autre contexte de continuation doit être un graphe sérialisable embarqué.
Le calendrier et les phases M5/prospection ne sont pas exécutés automatiquement.
Une reprise de l'orchestrateur complet reste à intégrer explicitement.

Les données sont sérialisées depuis les objets vivants, jamais depuis leurs
rapports agrégés. Le registre partagé, les événements et les tableaux historiques
référencés plusieurs fois ne sont encodés qu'une fois par identité d'objet. Les
budgets restent propriété de la géologie ; les métriques `initial` des paquets
et les enregistrements historiques ne sont pas des réservoirs supplémentaires.
Tous les emplacements alloués, le chaînage et la liste libre des strates sont
préservés, ainsi que les historiques complets, options, baselines, identifiants,
`nextId`, périodes et compensation numérique C2. Rien n'est compacté.

## API et frontières

Exports de `src/v2/index.js` :

```js
const context = createCheckpointContext({
  geology, hydrology, erosion, sediment, sedimentation, gold,
  // geomorphology facultative, mais embarquée si nécessaire à la continuation
}, { phase: 'afterM3', period: 0, continuation: { schedule } });
const captured = captureCheckpoint(context); // synchrone, détaché
const bytes = await serializeCheckpoint(captured);
const candidate = await deserializeCheckpoint(bytes); // structure seulement
validateCheckpoint(candidate);                         // invariants obligatoires
const restored = await restoreCheckpoint(bytes);       // les deux étapes
await restoreCheckpointInto(holder, bytes);            // holder.current remplacé en dernier
```

`advanceCheckpoint(context, options)` applique une seule transition :

| Frontière | Opération suivante | Nouvelle frontière |
|---|---|---|
| `afterM3` | `gold.releaseSources()` | `afterM6` |
| `afterM6` | `sedimentation.preparePeriod()` | `afterIngestion` |
| `afterIngestion` | `sedimentation.depositPeriod()` | `afterM4` |
| `afterM4` | `erosion.erodePeriod()` à période + 1 | `afterM3` |

Les options de l'ingestion/préparation sont figées dans le contexte préparé,
notamment l'hydrologie pré-transport et les nouveaux paquets. La reprise de
`depositPeriod()` se fait sans nouvelles options. L'appel habituel à
`depositPeriod(options)` prépare puis exécute comme auparavant. L'extraction
`preparePeriod()` ne change aucun seuil, calcul ou curseur d'ingestion.

Le coordinateur marque `dirty=true` avant une opération. Une exception, ou une
validation échouant après l'opération, laisse le contexte sale et non publiable.
La reprise se fait depuis le dernier checkpoint valide, sans rejouer son passé.
Une capture manuelle initiale atteste une frontière cohérente ; ensuite utiliser
le coordinateur et garder l'accès exclusif à ce graphe. Les mutations externes
concurrentes et les méthodes exécutées hors de ce protocole ne sont pas suivies.
`restoreCheckpointInto` vérifie que le holder, sa révision et son état dirty
n'ont pas changé pendant la lecture ; il peut remplacer un contexte en erreur.
Les autres composants doivent se reconnecter au nouveau bundle, sans conserver
les anciennes instances du graphe remplacé.

## Format binaire

- Octets 0–7 : signature ASCII `GRMM4V1` puis NUL.
- Octets 8–11 : longueur des métadonnées JSON UTF-8, uint32 little-endian.
- Octets 12–15 : longueur du bloc numérique, uint32 little-endian.
- Métadonnées : `format`, `version:[1,0]`, `model`, référence racine et table de nœuds.
- Bloc numérique : scalaires Number en Float64 LE et tableaux typés en LE.
- Derniers 32 octets : SHA-256 de tout le contenu précédent.

La racine contient `kind`, `version`, `model`, `phase`, `period`, `revision`,
`dirty`, `state` et `continuation`. Les nœuds sont des objets, tableaux denses,
Maps, classes explicitement autorisées et tableaux Uint8/Int32/Uint32/Float32/Float64.
Chaque lien est une référence interne ; aucune dépendance externe n'est implicite.
Les Number ne passent pas par un encodage décimal, ce qui préserve les subnormaux,
la porosité Float32, les stocks Float64 et les compensations signées.
Les scalaires utilisent des pages de 64 Kio ; les tableaux typés sont copiés une
fois à la capture. L'intégrité n'est pas une signature d'authenticité.

V1 refuse les fonctions, accesseurs, prototypes inconnus, tableaux creux et vues
distinctes partageant un ArrayBuffer (pas d'alias silencieusement cassé). Une
même instance de tableau référencée plusieurs fois est supportée. Chaque section
est limitée à uint32 octets ; les limites mémoire effectives sont bien inférieures.
WebCrypto SHA-256 est requis (Node récent ou contexte navigateur sécurisé).

Version 1.0 et modèle `m4-v1-c1-c2-c3-ea686f7` sont vérifiés séparément. Toute
évolution des classes, règles numériques ou types exige une révision du contrat
et des tests de compatibilité. Aucune migration implicite n'est effectuée.
Les anciens instantanés agrégés restent des rapports lisibles, non restaurables.

## Validation et hydratation

La restauration crée d'abord un graphe isolé avec les prototypes autorisés, sans
appeler `addDeposit`, `addSource`, `releaseSources`, les constructeurs ou le routage.
Les index et alias existants sont préservés plutôt que reconstruits par replay.

Contrôles : format/modèle, longueur et digest, références et prototypes, types
numériques/capacités, dimensions, stocks finis/non négatifs, chaînage et liste
libre sans cycles/orphelins, événements et références, curseurs M4 ≤ M6 ≤ longueur,
provenance et cinq métriques initiales de chaque paquet, périodes/frontière,
cache hydrologique et préparation M4. En V1 append-only, le paquet d'indice j
correspond au j-ième enregistrement consommé non exactement vide ; l'ordre et la
comparaison complète évitent l'ambiguïté des événements ayant plusieurs fragments.

Un volume nul avec matière positive est refusé explicitement. Un enregistrement
exactement vide peut être consommé sans paquet. Un fragment consommé sans paquet,
un paquet déclaré terminé avec `remaining` positif, un transfert sans événement
ou un dépôt d'épaisseur nulle sont refusés. Les validations de budgets existantes
sont exécutées avec leurs tolérances inchangées. Elles ne prouvent pas à elles
seules une conservation exacte : les tests comparent aussi les stocks restaurés
avec un oracle binaire indépendant, sur les cinq métriques.

## Prélèvements aurifères et validation M6

Depuis GRM-GAME-02D1, la validation du checkpoint transmet à
`GoldCycleState.validate({ samples })` les totaux d'or déjà prélevés dans
`geology.budgets.sample.removedGoldFine` et `removedGoldCoarse` (en grammes).
`GeologyState.validate()` continue de vérifier le budget `sample` contre les
stocks et les autres budgets ; les budgets de prélèvement incorrects sont donc
refusés. Le format binaire V1 et son décodeur restent inchangés, et les anciens
checkpoints sans prélèvement utilisent des totaux nuls.

Le checkpoint ne reconstruit pas un `SampleLedger` individuel : il valide les
totaux de prélèvement persistés dans les budgets géologiques. L'égalité avec un
ledger de prospection distinct reste hors de ce contrat.

Les codes incluent `UnsupportedVersion`, `IncompatibleModel`, `MissingDependency`,
`IntegrityMismatch`, `InvalidNumericState`, `InvalidCursor`, `InvalidPhase`,
`BrokenProvenance`, `DuplicateConsumption`, `ConservationMismatch` et
`UncommittedCheckpoint`. Un refus de restauration ne modifie pas le holder vivant.

Les anciens états déjà endommagés par C4 (fragment sauté, faux dépôt ou statut
terminal avec stock positif) restent refusés, sans reconstruction du passé.
Depuis M11E-5, un dépôt impossible conserve ses quantités dans un paquet actif :
cet état cohérent est sauvegardable et restaurable. Les tests de sous-normaux et
de dépôt impossible vérifient cette reprise réussie. Une erreur après crédit
reste couverte par le rollback et la reprise du dernier checkpoint valide.
C5 et C6 restent ouvertes.

## Stockage et atomicité

`publishCheckpoint(store, context)` capture immédiatement, lit la tête attendue,
sérialise et restaure/valide le candidat, l'écrit puis vérifie sa relecture exacte.
Il publie enfin l'identifiant avec un compare-and-swap atomique.
`restorePublishedCheckpoint(store)` lit et restaure la tête publiée.

L'adaptateur doit fournir :

- `readHead()` ;
- `writeCandidate(bytes)` → identifiant unique d'un objet immuable et durable ;
- `readCandidate(id)` ;
- `compareAndSwapHead(expected, id)` → booléen, remplacement atomique et durable.

Aucune hypothèse de chemin Android, Node fs ou stockage navigateur. La suite
utilise un adaptateur mémoire avec interruption/corruption/CAS simulés. La
résistance aux coupures réelles dépend du futur adaptateur : il doit rendre les
octets durables avant le pointeur, et conserver l'ancien candidat. Le protocole
ne peut pas assurer la durabilité d'un backend qui viole cette obligation.
Les candidats abandonnés peuvent être nettoyés séparément, jamais avant validation
ou au détriment d'une tête encore référencée.

## Tests et mesures

- `npm run test:checkpoint:m4` : 17 scénarios, quatre frontières, comparaison
  directe sans coordinateur, périodes multiples, bits/provenance/cinq stocks,
  compensation C2, événements/budgets/cache, corruption, versions, invariant
  invalide avec SHA recalculé, CAS, erreur après crédit et reliquat après dépôt impossible.
- `npm run benchmark:checkpoint:m4 -- 1000 packets` : mesure exploratoire.
  Sans `packets`, capture avant ingestion. Chaque mesure doit utiliser un
  nouveau processus pour isoler son high-water mark RSS.

Observations Node v24 sur l'environnement de développement, non Android :

| Fragments / paquets | Octets | Capture ms | Sérialisation ms | Restauration ms |
|---|---:|---:|---:|---:|
| 0 / 0 | 185 771 | 9,2 | 32,0 | 13,6 |
| 100 / 100 | 334 126 | 14,2 | 22,6 | 30,3 |
| 1 000 / 1 000 | 1 894 593 | 109,7 | 68,2 | 213,7 |
| 10 000 / 0 | 1 076 666 | 57,0 | 24,6 | 80,3 |
| 10 000 / 10 000 | 19 091 485 | 1 344,1 | 414,3 | 1 584,3 |

Pour 10 000 paquets : RSS avant capture ~94,3 Mo, high-water mark du processus
à fin de capture ~194,3 Mo ; croissance du tas mesurée à fin de capture ~72,8 Mo.
Pic RSS du processus complet capture/sérialisation/restauration ~439,4 Mo.
Ces mesures incluent runtime et graphe source ; le high-water mark n'est pas une
mesure isolée de chaque allocation intermédiaire. Valeurs observées pendant la
mission, non bornes ni garanties comparatives. L'oracle des cinq stocks trouve
zéro écart exact entre références et restaurations dans les tests.

La taille dépend aussi des capacités allouées, conservées pour reproduire le
stockage. Dans une même capacité de registre, ajouter des fragments en attente
ne change pas forcément la taille. Les paquets et historiques produisent une
croissance importante, proportionnelle à leur nombre ; aucun plafond indépendant
du nombre de périodes n'est garanti. Capturer simultanément métadonnées, octets,
ancien état et nouvel état impose une réserve mémoire. Une version future pourra
étudier un codec plus compact ou une sérialisation progressive, avec les mêmes
informations physiques, références et garanties d'intégrité. Aucun compactage ni
regroupement destructeur n'est introduit ici.

## Évolution C4 M11E-5 (format V1 conservé)

C4 conserve maintenant les petits fragments et les dépôts impossibles dans les
paquets actifs existants. Le décodeur, le format, le modèle identifié et les
invariants de V1 ne changent pas. Les paragraphes précédents décrivant le refus
d'un état déjà endommagé restent applicables aux anciens états incohérents.
Les scénarios de sous-normaux et de dépôt impossible attendent désormais une
sauvegarde/reprise réussie du stock actif, au lieu d'un échec causé par C4.
Un checkpoint généré avec les méthodes M4 du commit publié a été restauré et
continué sous le moteur corrigé. Le contrat physique des transactions est décrit
dans `V2-SEDIMENTATION-M4.md`. C5 et C6 restent ouvertes.


## Validation numérique M11G-2 (N1/N2, format V1 conservé)

La capture et la restauration réutilisent les validateurs numériques renforcés.
Les stocks stratigraphiques, volumes, masses dérivées, budgets et agrégats doivent
être finis et non négatifs ; une somme infinie est invalide même si chaque élément
est fini. La compensation C2 est signée et finie. Aucun seuil minimal positif
n'est introduit et aucun sous-normal n'est supprimé par validation.

L'hydrologie active doit exposer les types et longueurs produits par
`computeHydrology` : surface Float32, altitudes remplies/accumulation/débits/poids
Float64, indices Int32, masques et directions Uint8. Les champs flottants doivent
être finis ; débits, accumulations et poids sont non négatifs. Les résumés et
bilans utilisés par M3/M4 ne doivent pas contenir de non-finis. Une conversion
Float32 débordante et les résultats hydrologiques non représentables sont refusés.
Les poids intermédiaires et leur somme sont contrôlés avant normalisation, sans
changer les formules, le routage ou les tolérances.

Le schéma binaire, la version, le modèle, le décodeur et les quatre frontières sont
inchangés. Aucune donnée corrompue n'est réparée. Certains anciens checkpoints,
auparavant acceptés malgré une hydrologie ou un agrégat invalide, sont désormais
refusés. L'intégrité SHA ne constitue pas une preuve de validité physique : les
tests recalculent SHA après corruption contrôlée pour vérifier le rejet sémantique
et l'absence de modification de l'état vivant.

Périmètre limité à N1/N2 : les mutations partielles après exception (N3/N7),
les débordements écrits avant validation (N4), les charges événementielles (N5)
et les contrats sémantiques/dimensions hors hydrologie (N6) restent hors correction.
Un validateur plus strict détecte ces stocks invalides mais n'annule pas lui-même
la mutation qui les a produits. Les anciennes omissions C5 ne sont pas reconstruites.

## M11G-3 — Préconditions N4/N6 (V1 inchangé)

Les opérations locales vérifient leurs résultats avant écriture : sommes d'or,
concentrations et supports de sources, capacité/énergie de transport, volumes,
masses et compteurs d'un nouveau dépôt. NaN/Infinity sont refusés explicitement.
Un sous-débordement produisant une surface ou un support exactement nul est refusé,
sans seuil minimal positif. Les sous-normaux représentables restent admis.

Les dimensions de grille doivent produire un nombre de cellules compatible avec
l'indexation Int32 et une surface finie positive. Les cellules des sources sont
bornées par la grille au niveau M6 ; le ledger autonome ne connaît que le domaine
uint32. Les processus et lithologies doivent appartenir aux énumérations du modèle
(LITHO.NONE=255 est une valeur connue, pas une lithologie physique).
Les discordances et NONE ne portent pas d'épaisseur positive ; aucune strate
nulle ne peut recevoir de l'or positif. Une strate exactement vide sans or reste
lisible. Les combinaisons processus/lithologie ne font pas l'objet d'une nouvelle
matrice de compatibilité ; la porosité conserve son contrat [0,1].

Les nouvelles entrées sédimentaires doivent avoir un support si elles contiennent
de la matière, avec solide <= apparent. Cela ne s'applique pas automatiquement aux
reliquats internes C4, qui restent accessibles même sans support résiduel.

Le dépôt géologique prévalide ses budgets et sa surface puis dispose d'un rollback
local du pool et du journal si l'insertion échoue, sans copie de l'historique.
Les erreurs JavaScript récupérables sont couvertes, pas une interruption brutale
ou un épuisement mémoire empêchant le rollback. N3/N7 restent hors refonte.
Le format, le modèle et le décodeur V1 ne changent pas. Les validateurs rejettent
maintenant certains anciens états dont les strates ou cellules sources violent
ces préconditions ; aucune réparation/relecture des opérations n'est effectuée.
Les tests historiques invalides sont construits par injection mémoire explicite
pour continuer à vérifier leur refus sans autoriser leur création publique.

## M11G-4 — Échecs de phase et validation des événements

Le format, la version et l'encodage binaire V1 ne changent pas. Le checkpoint
valide désormais les charges événementielles, leurs références et les contributions
M6 vers les enregistrements sédimentaires primaires déjà traités. Un ancien état
aux événements invalides peut être refusé ; aucune donnée physique n'est réparée.
Les événements historiques de libération sans contributions restent acceptés en
lecture historique, sans reconstruire leurs détails. Les bornes de cellules du
journal sont des métadonnées dérivées en WeakMap : attachées à la création et
réattachées après validation du candidat restauré, sans champ persistant nouveau.
`deserializeCheckpoint()` seul n'autorise toujours pas la continuation : employer
`restoreCheckpoint()` / `restoreCheckpointInto()`.

Frontières :

| Opération | Échec | Politique |
|---|---|---|
| Options explicites M3/M4 et pièges M6 | Paramètres invalides | Refus avant effets de bord |
| M3 `erodePeriod()` | Entre géologie, sédiments, hydrologie, historique | Rollback de la période complète |
| Dépôt / érosion du substratum | Insertion événement, surface, période | Rollback local des stocks, budgets et journal |
| Concentration M6 | Débits/crédits, événement, cumul/historique | Rollback des lignes concernées et du journal |
| `EventLog.add()` | Charge invalide ou insertion/indexation interrompue | Aucun événement ni identifiant consommé |
| `advanceCheckpoint()` | Toute exception de phase | Contexte toujours dirty ; restauration du dernier checkpoint valide obligatoire |

Le rollback M3 ne nettoie **pas** le flag dirty du coordinateur. Ne pas le remettre
manuellement à false. Restaurer remplace le graphe vivant entier ; les anciennes
références externes doivent être abandonnées. Les transactions de fragment M4
restent celles de C4 ; une erreur de phase M4 impose toujours le protocole de
reprise du coordinateur, même si certains fragments ont déjà été exécutés.
Les appels directs de bas niveau ne constituent pas une transaction de simulation
complète ; passer par le coordinateur pour une reprise intermodules.

Coût : M3 copie temporairement les tableaux alloués, pas les historiques complets :
`20 * cellules + 42 * capacité_strates + 58 * capacité_sédiments` octets, plus petits
objets de budgets/compteurs et allocations normales de calcul. Les historiques
append-only sont restaurés par leurs longueurs/références. Coût linéaire par
période, potentiellement sensible avec un registre cumulatif volumineux. Aucun
compactage implicite. M6 conserve les stocks des lignes concernées ; les validations
d'événement sont proportionnelles à leur charge, sans scan du registre à l'ajout.
Les erreurs fatales de processus/mémoire et les adaptateurs qui modifient des
objets étrangers à leur contrat ne sont pas récupérables par ces rollbacks locaux.
