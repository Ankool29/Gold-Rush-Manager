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
});

export const STOCK_LOCATIONS = Object.freeze(Object.values(STOCK));

export const PHYSICAL_STOCK_LOCATIONS = Object.freeze([
  STOCK.GRAVEL,
  STOCK.TRANSIT,
  STOCK.PLANT_FEED,
  STOCK.CONCENTRATE,
  STOCK.TAILINGS,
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
export const GAME_EXTRACTION_SNAPSHOT_VERSION = 2;
export const GAME_EXTRACTION_SNAPSHOT_READABLE_VERSIONS = Object.freeze([1, 2]);
export const GAME_SNAPSHOT_FORMAT = "grm-game-session";
export const GAME_SNAPSHOT_VERSION = 1;
