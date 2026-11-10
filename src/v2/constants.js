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
  BEDROCK_EROSION: "bedrockErosion",
  UNCONFORMITY: "unconformity",
  HYDROLOGY: "hydrology",
});

export const MATERIAL = Object.freeze({
  SEDIMENT: 0,
  BEDROCK: 1,
});

export const MATERIAL_NAMES = Object.freeze({
  [MATERIAL.SEDIMENT]: "sédiment",
  [MATERIAL.BEDROCK]: "roche mère",
});

export const GRAIN_CLASS = Object.freeze({
  GRAVEL: 0,
  SAND: 1,
  SILT: 2,
  CLAY: 3,
  ORGANIC: 4,
  ROCK: 5,
  MIXED: 6,
});

export const GRAIN_CLASS_NAMES = Object.freeze({
  [GRAIN_CLASS.GRAVEL]: "gravier",
  [GRAIN_CLASS.SAND]: "sable",
  [GRAIN_CLASS.SILT]: "limon",
  [GRAIN_CLASS.CLAY]: "argile",
  [GRAIN_CLASS.ORGANIC]: "matière organique",
  [GRAIN_CLASS.ROCK]: "roche",
  [GRAIN_CLASS.MIXED]: "mixte",
});

export const EROSION_MECHANISM = Object.freeze({
  VERTICAL: 0,
  LATERAL: 1,
});

export const EROSION_MECHANISM_NAMES = Object.freeze({
  [EROSION_MECHANISM.VERTICAL]: "incision verticale",
  [EROSION_MECHANISM.LATERAL]: "érosion latérale",
});

export const MATERIAL_PROPERTIES = Object.freeze({
  [LITHO.BEDROCK]: Object.freeze({
    grainClass: GRAIN_CLASS.ROCK,
    grainDensity: 2700,
    erodibility: 0.05,
  }),
  [LITHO.GRAVEL]: Object.freeze({
    grainClass: GRAIN_CLASS.GRAVEL,
    grainDensity: 2650,
    erodibility: 0.7,
  }),
  [LITHO.SAND]: Object.freeze({
    grainClass: GRAIN_CLASS.SAND,
    grainDensity: 2650,
    erodibility: 1.0,
  }),
  [LITHO.SILT]: Object.freeze({
    grainClass: GRAIN_CLASS.SILT,
    grainDensity: 2650,
    erodibility: 0.55,
  }),
  [LITHO.CLAY]: Object.freeze({
    grainClass: GRAIN_CLASS.CLAY,
    grainDensity: 2600,
    erodibility: 0.3,
  }),
  [LITHO.ORGANIC]: Object.freeze({
    grainClass: GRAIN_CLASS.ORGANIC,
    grainDensity: 1400,
    erodibility: 1.2,
  }),
  [LITHO.NONE]: Object.freeze({
    grainClass: GRAIN_CLASS.MIXED,
    grainDensity: 0,
    erodibility: 0,
  }),
});

export const EROSION_DEFAULTS = Object.freeze({
  baseDepth: 0.5,
  maxDepthPerPeriod: 2,
  maxBedrockDepthPerPeriod: 0.2,
  dischargeExponent: 0.5,
  slopeExponent: 1,
  referenceDischarge: null,
  referenceSlope: 0.02,
  minStreamPower: 0.05,
  lateralFraction: 0.1,
  lateralMinBankHeight: 0.25,
  maxLateralDepthPerPeriod: 0.5,
  maxLateralBedrockDepthPerPeriod: 0.05,
});

export const TOLERANCE = Object.freeze({
  thickness: 1e-6,
  altitude: 1e-4,
  gold: 1e-4,
  volume: 1e-3,
  mass: 1e-6,
  porosity: 1e-6,
  water: 1e-6,
  relative: 1e-6,
});
