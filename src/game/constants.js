import { PROSPECTION_DEFAULTS, PROSPECTION_TOOLS } from "../prospection/constants.js";

export const MATERIAL_METRICS = Object.freeze([
  "bulkVolume",
  "solidVolume",
  "mass",
  "goldFine",
  "goldCoarse",
]);

export const METRIC_UNITS = Object.freeze({
  bulkVolume: "m³",
  solidVolume: "m³",
  mass: "kg",
  goldFine: "g",
  goldCoarse: "g",
});

export const STOCK = Object.freeze({
  GRAVEL: "gravel",
  TRANSIT: "transit",
  PLANT_FEED: "plantFeed",
  CONCENTRATE: "concentrate",
  TAILINGS: "tailings",
  RECOVERED_GOLD: "recoveredGold",
  SOLD_GOLD: "soldGold",
  // GRM-GEO-05 (D-34) : lot remis en place sur la carte (remblai).
  PLACED: "placed",
});

export const STOCK_LOCATIONS = Object.freeze(Object.values(STOCK));

export const PHYSICAL_STOCK_LOCATIONS = Object.freeze([
  STOCK.GRAVEL,
  STOCK.TRANSIT,
  STOCK.PLANT_FEED,
  STOCK.CONCENTRATE,
  STOCK.TAILINGS,
  STOCK.PLACED,
]);

export const GOLD_STOCK_LOCATIONS = Object.freeze([
  STOCK.RECOVERED_GOLD,
  STOCK.SOLD_GOLD,
]);

export const TRANSFER_ROUTES = Object.freeze([
  Object.freeze([STOCK.GRAVEL, STOCK.TRANSIT]),
  Object.freeze([STOCK.TRANSIT, STOCK.GRAVEL]),
  Object.freeze([STOCK.TRANSIT, STOCK.PLANT_FEED]),
]);

// Emplacements pouvant porter des lots : stocks physiques et or récupéré.
// L'or récupéré n'est créé que par un traitement (D-16 amendée).
export const LOT_LOCATIONS = Object.freeze([
  ...PHYSICAL_STOCK_LOCATIONS,
  STOCK.RECOVERED_GOLD,
]);

// Recettes de lavage versionnées. Les taux sont provisoires (gameplay) ; une
// partie enregistre l'identifiant de recette utilisé, jamais les taux recalculés.
export const WASH_RECIPES = Object.freeze({
  "wash-v1": Object.freeze({
    id: "wash-v1",
    input: STOCK.GRAVEL,
    output: STOCK.TAILINGS,
    recovery: Object.freeze({ goldFine: 0.45, goldCoarse: 0.85 }),
  }),
});
export const DEFAULT_WASH_RECIPE = "wash-v1";

// Trésorerie et calendrier (GRM-GAME-03C). Montants en dollars entiers, jours
// entiers. Seule la prospection est facturée ; le temps n'avance que par elle.
export const START_TREASURY = 25000;
export const START_DAY = 1;

// Méthodes de prospection (GRM-GAME-03C). Tarifs et durées : paramètres de
// gameplay provisoires. `sampleArea` (m²) et `maxDepth` (m) définissent le trou
// prélevé dans la colonne de la cellule ; `binDepth` (m) le découpage de
// l'analyse (null : une seule tranche). Les prélèvements sont détruits par
// l'analyse et ne produisent aucun or commercialisable.
export const PROSPECTION_METHODS = Object.freeze({
  observe: Object.freeze({
    id: "observe", label: "Observation du terrain", cost: 100, days: 1,
    destructive: false,
  }),
  sample: Object.freeze({
    id: "sample", label: "Échantillonnage", cost: 600, days: 2,
    destructive: true, sampleArea: 0.1, maxDepth: 1.2, binDepth: null,
  }),
  drill: Object.freeze({
    id: "drill", label: "Sondage", cost: 2500, days: 5,
    destructive: true, sampleArea: 0.01, maxDepth: 12, binDepth: 1,
  }),
});

// Modèle d'observation (effet pépite) : nombre de paillettes de l'échantillon
// tiré selon une loi de Poisson, puis récupération à la battée. Masses et taux
// repris du moteur M8B (src/prospection/constants.js).
export const PROSPECTION_MEASUREMENT = Object.freeze({
  model: "nugget-poisson-v1",
  fineParticleMass: PROSPECTION_DEFAULTS.fineParticleMass,
  coarseParticleMass: PROSPECTION_DEFAULTS.coarseParticleMass,
  recoveryFine: PROSPECTION_TOOLS.pan.recoveryFine,
  recoveryCoarse: PROSPECTION_TOOLS.pan.recoveryCoarse,
  confidence: 0.9,
  z: 1.6448536269514722,
});

// Commandes non implémentées par GameSession (01A). Le lavage est implémenté
// uniquement par ExtractionSession (GRM-GAME-03A).
export const FUTURE_COMMANDS = Object.freeze([
  "extract",
  "haul",
  "wash",
  "sell",
  "dispatch",
  "process",
]);

export const GAME_LEDGER_SNAPSHOT_VERSION = 1;
export const GAME_LOT_SNAPSHOT_FORMAT = "grm-game-lot-ledger";
export const GAME_LOT_SNAPSHOT_VERSION = 2;
export const GAME_LOT_SNAPSHOT_READABLE_VERSIONS = Object.freeze([1, 2]);
export const GAME_EXTRACTION_SNAPSHOT_FORMAT = "grm-game-extraction-session";
// Version 4 (GRM-GEO-04A, D-28) : monde décrit (graine, générateur, empreinte)
// et journal rejoué, sans checkpoint complet.
export const GAME_EXTRACTION_SNAPSHOT_VERSION = 5;
export const GAME_EXTRACTION_SNAPSHOT_CHECKPOINT_VERSION = 3;
export const GAME_EXTRACTION_SNAPSHOT_READABLE_VERSIONS = Object.freeze([1, 2, 3, 4, 5]);

// GRM-GEO-05 (D-34) — déversement d'un lot en remblai. Foisonnement : un
// matériau excavé occupe plus de volume qu'en place. Le tas est monté
// cellule par cellule, en anneaux autour de la cellule visée, sans dépasser
// `maxHeight` par cellule. Seuls les lots de gravier non lavé (stérile ou
// gravier) et les résidus de lavage se déversent.
export const DUMP = Object.freeze({
  bulking: 1.25,
  maxHeight: 3,
  maxRadius: 10,
  sources: Object.freeze(["gravel", "tailings"]),
});
export const GAME_SNAPSHOT_FORMAT = "grm-game-session";
export const GAME_SNAPSHOT_VERSION = 1;
