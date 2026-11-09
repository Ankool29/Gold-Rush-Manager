# Gold Rush Manager — Prototype GÉO-01

Générateur géologique expérimental de placers aurifères inspiré des vallées du
Yukon. Prototype observable dans un navigateur (y compris mobile Android),
sans dépendance ni build.

> ⚠️ Ce prototype n'est **pas** une simulation géologique validée
> scientifiquement. Voir `docs/RAPPORT.md`.

## Lancement local

Aucune installation nécessaire (ES modules natifs, serveur de fichiers statiques).

```bash
cd gold-rush-manager
python3 -m http.server 8080
```

Puis ouvrir http://localhost:8080 .

- Depuis un téléphone Android sur le même réseau : utiliser l'adresse IP de la
  machine (ex. `http://192.168.1.10:8080`).
- Alternative : `npx serve .` ou tout autre serveur statique.
- Les modules ES ne se chargent pas en `file://` : un serveur est requis.

## Tests

```bash
npm test        # ou : node tests/run_tests.js
```

22 tests automatiques couvrent : reproductibilité (graine), différence entre
graines, continuité du drainage jusqu'à l'exutoire, présence du réseau,
tracés de chenaux distincts, cohérence des couches (épaisseurs, sommation,
roche mère sous la surface), continuité des alluvions en vallée, bilan de
matière aurifère (libéré = déposé + en transit, recyclage sans création d'or),
masses finies par source, absence de NaN et teneurs bornées, localisation des
hotspots, inspection de colonne, empreintes codées en dur, cohérence de
l'affichage masse/volume/teneur, formatage FR des unités, et écriture du
registre d'audit (`audit/audit-report.json`). Depuis M0, ils vérifient aussi
la sélection `legacy`/`v2`, l'absence volontaire de V2, l'égalité stricte avec
la référence multi-graines et le comparateur d'empreintes.

## Moteurs legacy / V2

Le moteur `legacy` reste le moteur par défaut et la référence géologique.

```js
generateWorld({ seed: "yukon-1901" });                    // legacy
generateWorld({ seed: "yukon-1901", engine: "legacy" });  // explicite
generateWorld({ seed: "yukon-1901", engine: "v2" });      // erreur en M0
```

Le moteur V2 n'est pas implémenté : `src/v2/generator.js` est un stub volontaire.
Le contrat qu'il devra respecter est décrit dans `docs/INTERFACE-V2.md`.

Référence et comparaison :

```bash
node tools/generate-reference.js
node tools/compare-engines.js --seeds=yukon-1901 --engines=legacy,v2
node tools/compare-engines.js --json
```

`audit/legacy-reference.json` contient les empreintes et bilans de référence de
cinq graines. Il ne doit être régénéré qu'après une décision explicite de
changement de référence.

## Utilisation

- Carte tactile : 1 doigt = déplacement, 2 doigts = zoom (molette + clic-glisser
  sur desktop). Un toucher court sélectionne une cellule.
- Chips de couches : Relief, Réseau hydro, Anciens chenaux, Roche mère,
  Couches, Or réel, Sources & dépôts.
- La sélection d'une cellule ouvre son inspecteur : colonne géologique,
  épaisseur et volume de chaque couche, compositions, propriétés, teneur de
  couche et teneur du paquet aurifère L2+L3 (g/m³, normalisée sur 1,0 m hors
  vallée), masses d'or en unités lisibles.
- « Générer » relance la génération avec la graine saisie ; « Audit JSON »
  télécharge graine, paramètres, règles, empreintes des étapes et bilan d'or.

## Architecture

```
src/
  core/    config.js (paramètres), rng.js (sfc32+cyrb128), noise.js (fbm)
  gen/     relief.js (vallée + affluents), hydro.js (priorité-flood, D8, accumulation)
  sim/     erosion.js (incision + diffusion), channels.js (phases de chenaux),
           goldTransport.js (marches, dépôt, recyclage)
  gold/    sources.js (veines dans le bassin versant)
  geo/     columns.js (colonnes compactes en tableaux typés + lithologies)
  audit/   ledger.js (registre, hachages FNV-1a), fingerprint.js, reference.js
  legacy/  generator.js (générateur actuel figé, référence)
  v2/      generator.js (stub V2, non implémenté)
  engines.js (registre legacy/v2), pipeline.js (sélecteur et point d'entrée)
  ui/      main.js, mapView.js, layers.js, columnView.js
tools/     generate-reference.js, compare-engines.js
tests/     run_tests.js
audit/     audit-report.json, legacy-reference.json (5 graines)
docs/      INTERFACE-V2.md, CONCEPTION-GEO-02B.md, AUDIT-GEO-02A.md
```

Le futur système de connaissance du joueur se branchera au-dessus de
`pipeline.js` et lira les colonnes via `getColumn()` sans toucher au générateur.

## Paramètres (modifiables dans `src/core/config.js`)

Concession 1 024 × 1 024 m ; cellule 4 m (256 × 256) ; vallée principale +
4 affluents ; 3 phases de chenaux (≥ 2 tracés distincts) ; 5 sources
aurifères ; graine texte quelconque.
