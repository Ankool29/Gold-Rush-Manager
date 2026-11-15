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
export const GAME_LOT_SNAPSHOT_VERSION = 1;
export const GAME_EXTRACTION_SNAPSHOT_FORMAT = "grm-game-extraction-session";
export const GAME_EXTRACTION_SNAPSHOT_VERSION = 1;
export const GAME_SNAPSHOT_FORMAT = "grm-game-session";
export const GAME_SNAPSHOT_VERSION = 1;
