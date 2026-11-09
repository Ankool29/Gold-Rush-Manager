export const PROCESS = Object.freeze({
  ROCK: 0,
  CHANNEL: 1,
  BAR: 2,
  OVERBANK: 3,
  COLLUVIUM: 4,
  LAKE: 5,
  SOIL: 6,
  UNCONFORMITY: 7,
});

export const LITHO = Object.freeze({
  BEDROCK: 0,
  GRAVEL: 1,
  SAND: 2,
  SILT: 3,
  CLAY: 4,
  ORGANIC: 5,
  NONE: 255,
});

export const PROCESS_NAMES = Object.freeze({
  [PROCESS.ROCK]: "roche",
  [PROCESS.CHANNEL]: "chenal",
  [PROCESS.BAR]: "barre",
  [PROCESS.OVERBANK]: "débordement",
  [PROCESS.COLLUVIUM]: "colluvion",
  [PROCESS.LAKE]: "lac",
  [PROCESS.SOIL]: "sol",
  [PROCESS.UNCONFORMITY]: "discordance",
});

export const LITHO_NAMES = Object.freeze({
  [LITHO.BEDROCK]: "roche mère",
  [LITHO.GRAVEL]: "gravier",
  [LITHO.SAND]: "sable",
  [LITHO.SILT]: "limon",
  [LITHO.CLAY]: "argile",
  [LITHO.ORGANIC]: "matière organique",
  [LITHO.NONE]: "aucune",
});

export const EVENT_TYPE = Object.freeze({
  DEPOSIT: "deposit",
  EROSION: "erosion",
  UNCONFORMITY: "unconformity",
  HYDROLOGY: "hydrology",
});

export const TOLERANCE = Object.freeze({
  thickness: 1e-6,
  altitude: 1e-4,
  gold: 1e-4,
  volume: 1e-3,
  porosity: 1e-6,
  water: 1e-6,
  relative: 1e-6,
});
