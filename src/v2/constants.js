export const PROCESS = Object.freeze({
  ROCK: 0,
  CHANNEL: 1,
  BAR: 2,
  OVERBANK: 3,
  COLLUVIUM: 4,
  LAKE: 5,
  SOIL: 6,
  UNCONFORMITY: 7,
  // GRM-GEO-05 (D-34) : matériau remis en place par l'exploitation (stérile
  // décapé, résidus de lavage). Jamais produit par la simulation naturelle.
  FILL: 8,
});

export const LITHO = Object.freeze({
  BEDROCK: 0,
  GRAVEL: 1,
  SAND: 2,
  SILT: 3,
  CLAY: 4,
  ORGANIC: 5,
  ROCK: 6,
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
  [PROCESS.FILL]: "remblai",
});

export const LITHO_NAMES = Object.freeze({
  [LITHO.BEDROCK]: "roche mère",
  [LITHO.GRAVEL]: "gravier",
  [LITHO.SAND]: "sable",
  [LITHO.SILT]: "limon",
  [LITHO.CLAY]: "argile",
  [LITHO.ORGANIC]: "matière organique",
  [LITHO.ROCK]: "roche remaniée",
  [LITHO.NONE]: "aucune",
});

export const EVENT_TYPE = Object.freeze({
  DEPOSIT: "deposit",
  EROSION: "erosion",
  BEDROCK_EROSION: "bedrockErosion",
  UNCONFORMITY: "unconformity",
  HYDROLOGY: "hydrology",
  SEDIMENT_TRANSPORT: "sedimentTransport",
  SEDIMENT_EXPORT: "sedimentExport",
  PALEOCHANNEL: "paleochannel",
  PALEOCHANNEL_REACTIVATION: "paleochannelReactivation",
  PALEOCHANNEL_DESTRUCTION: "paleochannelDestruction",
  TERRACE: "terrace",
  TERRACE_DESTRUCTION: "terraceDestruction",
  GOLD_RELEASE: "goldRelease",
  GOLD_CONCENTRATION: "goldConcentration",
  GOLD_REWORKING: "goldReworking",
  SAMPLE: "sample",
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

export const TRANSPORT_MODE = Object.freeze({
  SUSPENSION: 0,
  BEDLOAD: 1,
  NONE: 2,
});

export const TRANSPORT_MODE_NAMES = Object.freeze({
  [TRANSPORT_MODE.SUSPENSION]: "suspension",
  [TRANSPORT_MODE.BEDLOAD]: "charriage",
  [TRANSPORT_MODE.NONE]: "aucun",
});

export const TRANSPORT_STATUS = Object.freeze({
  IN_TRANSIT: 0,
  DEPOSITED: 1,
  EXPORTED: 2,
});

export const TRANSPORT_STATUS_NAMES = Object.freeze({
  [TRANSPORT_STATUS.IN_TRANSIT]: "en transit",
  [TRANSPORT_STATUS.DEPOSITED]: "déposé",
  [TRANSPORT_STATUS.EXPORTED]: "exporté",
});

export const GEOMORPHIC_STATUS = Object.freeze({
  ACTIVE: 0,
  VISIBLE: 1,
  BURIED: 2,
  PARTIAL: 3,
  RECUT: 4,
  REACTIVATED: 5,
  DESTROYED: 6,
});

export const GEOMORPHIC_STATUS_NAMES = Object.freeze({
  [GEOMORPHIC_STATUS.ACTIVE]: "actif",
  [GEOMORPHIC_STATUS.VISIBLE]: "visible",
  [GEOMORPHIC_STATUS.BURIED]: "enfoui",
  [GEOMORPHIC_STATUS.PARTIAL]: "partiel",
  [GEOMORPHIC_STATUS.RECUT]: "recoupé",
  [GEOMORPHIC_STATUS.REACTIVATED]: "réactivé",
  [GEOMORPHIC_STATUS.DESTROYED]: "détruit",
});

export const TERRACE_TYPE = Object.freeze({
  EROSION: 0,
  ACCUMULATION: 1,
  MIXED: 2,
});

export const TERRACE_TYPE_NAMES = Object.freeze({
  [TERRACE_TYPE.EROSION]: "érosion",
  [TERRACE_TYPE.ACCUMULATION]: "accumulation",
  [TERRACE_TYPE.MIXED]: "mixte",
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
  [LITHO.ROCK]: Object.freeze({
    grainClass: GRAIN_CLASS.ROCK,
    grainDensity: 2700,
    erodibility: 0.35,
  }),
  [LITHO.NONE]: Object.freeze({
    grainClass: GRAIN_CLASS.MIXED,
    grainDensity: 0,
    erodibility: 0,
  }),
});

export const TRANSPORT_PROPERTIES = Object.freeze({
  [GRAIN_CLASS.GRAVEL]: Object.freeze({
    mode: TRANSPORT_MODE.BEDLOAD,
    mobility: 0.15,
    capacityScale: 0.18,
    settlingVelocity: 0.5,
  }),
  [GRAIN_CLASS.SAND]: Object.freeze({
    mode: TRANSPORT_MODE.BEDLOAD,
    mobility: 0.5,
    capacityScale: 0.8,
    settlingVelocity: 0.05,
  }),
  [GRAIN_CLASS.SILT]: Object.freeze({
    mode: TRANSPORT_MODE.SUSPENSION,
    mobility: 1.0,
    capacityScale: 1.5,
    settlingVelocity: 0.002,
  }),
  [GRAIN_CLASS.CLAY]: Object.freeze({
    mode: TRANSPORT_MODE.SUSPENSION,
    mobility: 1.25,
    capacityScale: 2.0,
    settlingVelocity: 0.0005,
  }),
  [GRAIN_CLASS.ORGANIC]: Object.freeze({
    mode: TRANSPORT_MODE.SUSPENSION,
    mobility: 1.4,
    capacityScale: 1.8,
    settlingVelocity: 0.001,
  }),
  [GRAIN_CLASS.ROCK]: Object.freeze({
    mode: TRANSPORT_MODE.BEDLOAD,
    mobility: 0.08,
    capacityScale: 0.1,
    settlingVelocity: 0.8,
  }),
  [GRAIN_CLASS.MIXED]: Object.freeze({
    mode: TRANSPORT_MODE.BEDLOAD,
    mobility: 0.5,
    capacityScale: 0.8,
    settlingVelocity: 0.05,
  }),
});

export const SEDIMENTATION_DEFAULTS = Object.freeze({
  referenceDischarge: null,
  referenceSlope: 0.02,
  referenceThickness: 1,
  dischargeExponent: 0.5,
  slopeExponent: 1,
  maxTravelSteps: null,
  lowEnergyThreshold: 0.5,
  // GRM-GEO-02A (D-25): aggradation per cell and per period (m), symmetric to
  // EROSION_DEFAULTS.maxDepthPerPeriod. The excess continues downstream.
  maxDepositPerPeriod: 2,
});

export const GOLD_CYCLE_DEFAULTS = Object.freeze({
  sourceThickness: 1,
  fineTransferFraction: 0.25,
  coarseTransferFraction: 0.6,
  minTrapWeight: 0.05,
  minTrapThickness: 1e-4,
  maxTrapWeight: 1,
});

export const INITIAL_STATE_DEFAULTS = Object.freeze({
  uplandBase: 100,
  uplandAmp: 18,
  valleyDepth: 16,
  valleyWidth: 9,
  mainCurveAmp: 14,
  tributaries: 3,
  fillDepth: 4.5,
  fillWidthFactor: 1.15,
  sourceCount: 5,
  minSourceMass: 700,
  maxSourceMass: 2200,
  sourceThickness: 2,
  sourceFineFraction: 0.6,
  sourceMinSeparation: 5,
});

// GRM-GEO-02B (D-26) — générateur initial n° 2, toutes longueurs en mètres.
// Ordres de grandeur d'un petit ruisseau aurifère du Yukon non glaciaire
// (couverture stérile de 1 à 4 m sur 1 à 3 m de gravier) ; ce ne sont pas
// des valeurs calibrées sur un site réel.
export const VALLEY_TERRAIN_DEFAULTS = Object.freeze({
  generator: 2,
  baseElevation: 100,
  valleyGradient: 0.015,
  crossSlope: 0.01,
  floorWidth: 28,
  floorWidthVariation: 0.25,
  wallSlope: 0.35,
  wallHeight: 14,
  uplandVariation: 0.4,
  meanderAmplitude: 6,
  meanderWavelength: 180,
  thalwegOffset: 5,
  thalwegWavelength: 90,
  thalwegHalfWidth: 5,
  gravelThalweg: 2.6,
  gravelEdge: 0.8,
  muckAxis: 1.0,
  muckEdge: 3.5,
  organicTop: 0.3,
  weatheredFloor: 0.45,
  weatheredSlope: 0.3,
  colluviumMin: 0.3,
  colluviumMax: 0.8,
  tributariesPerKm: 12,
  tributaryFloorWidth: 6,
  tributaryGradient: 0.05,
  tributaryGravel: 0.6,
  tributaryMuck: 0.8,
  // GRM-GEO-02C (D-27) — bande riche. Teneurs en g par m³ en place.
  payThickness: 0.6,
  payMaxFraction: 0.6,
  payCoreGrade: 5,
  payVariation: 1,
  payHalfWidth: 4,
  payBackgroundGrade: 0.05,
  payUpperFraction: 0.12,
  payBedrockFraction: 0.4,
  tributaryGrade: 1.5,
  coarseFraction: Object.freeze({ weathered: 0.7, basalGravel: 0.6, gravel: 0.3 }),
});

// GRM-GEO-04B2 (D-30) — générateur initial n° 3 (district d'environ 1 km).
// Toutes longueurs en mètres, teneurs en g par m³ en place. Ordres de
// grandeur de ruisseaux aurifères du Yukon non glaciaires ; non calibrés.
export const REGION_TERRAIN_DEFAULTS = Object.freeze({
  generator: 3,
  baseElevation: 400,
  valleyGradient: 0.008,
  axisAngleMin: 10,
  axisAngleMax: 35,
  axisShift: 120,
  floorWidth: 110,
  floorWidthVariation: 0.3,
  crossSlope: 0.004,
  creekAmplitude: 25,
  creekWavelength: 420,
  thalwegAmplitude: 30,
  thalwegWavelength: 260,
  thalwegHalfWidth: 12,
  wallSlope: 0.32,
  wallHeight: 60,
  uplandVariation: 0.35,
  terraceCoverage: 0.6,
  terraceHeight: 18,
  terraceWidth: 45,
  terraceMinWidth: 8,
  terraceTransition: 0.3,
  terraceSlope: 0.02,
  terraceGravel: 4,
  terraceBasal: 0.8,
  terraceCover: 1.5,
  terraceGrade: 2.2,
  gravelThalweg: 4,
  gravelEdge: 1.5,
  muckAxis: 2,
  muckEdge: 6,
  organicTop: 0.4,
  weatheredFloor: 0.5,
  weatheredSlope: 0.35,
  colluviumMin: 0.4,
  colluviumMax: 1.2,
  payThickness: 0.8,
  payMaxFraction: 0.5,
  payCoreGrade: 5,
  payVariation: 1,
  payHalfWidth: 10,
  payBackgroundGrade: 0.05,
  payUpperFraction: 0.1,
  payBedrockFraction: 0.4,
  tributariesPerKm: 4,
  tributaryAngleMin: 45,
  tributaryAngleMax: 80,
  tributaryFloorWidth: 16,
  tributaryMouthGradient: 0.02,
  tributaryLength: 520,
  tributaryConcavity: 2,
  tributaryAmplitude: 6,
  tributaryGravel: 1.2,
  tributaryMuck: 1.2,
  tributaryGrade: 2.5,
  coarseFraction: Object.freeze({ weathered: 0.7, basalGravel: 0.6, gravel: 0.3 }),
});

// GRM-GEO-04C (D-32) — générateur initial n° 4 (histoire géologique par
// étapes). Longueurs en mètres, or en grammes. Non calibré sur un site réel.
export const HISTORY_TERRAIN_DEFAULTS = Object.freeze({
  generator: 4,
  step: 4,
  pathMargin: 160,
  pathPull: 0.6,
  baseElevation: 420,
  meanderCurvatureMin: 0.004,
  meanderCurvatureMax: 0.012,
  meanderWavelengthMin: 140,
  meanderWavelengthMax: 320,
  floorWidthMin: 60,
  floorWidthMax: 150,
  floorWidthVariation: 0.25,
  valleyGradient: 0.007,
  gorgesMax: 2,
  gorgeLength: 160,
  gorgeWidth: 18,
  gorgeGradient: 0.03,
  incisionMin: 12,
  incisionMax: 30,
  migrationMin: 30,
  migrationMax: 100,
  migrationWavelength: 600,
  oldFloorWidth: 240,
  oldPaySpread: 0.6,
  terraceSlope: 0.02,
  crossSlope: 0.004,
  wallSlope: 0.32,
  wallHeight: 60,
  uplandVariation: 0.35,
  creekWavelength: 260,
  creekMargin: 6,
  creekDepth: 0.6,
  creekHalfWidth: 3,
  tributariesMin: 2,
  tributariesMax: 6,
  tributaryAngleMin: 45,
  tributaryAngleMax: 80,
  tributaryLengthMin: 280,
  tributaryLengthMax: 600,
  tributaryFloorWidth: 14,
  tributarySpacing: 50,
  tributaryMouthGradient: 0.02,
  tributaryConcavity: 2,
  tributaryGradientRef: 0.04,
  tributaryGravel: 1.2,
  tributaryMuck: 1.2,
  barrenProbability: 0.1,
  lodesMax: 3,
  lodeOnTributaryProbability: 0.55,
  lodeLengthMin: 120,
  lodeLengthMax: 260,
  lodeWidthMin: 70,
  lodeWidthMax: 150,
  lodeEndowmentMin: 60000,
  lodeEndowmentMax: 220000,
  oldReleaseFraction: 0.5,
  newReleaseFraction: 0.5,
  trapBase: 0.004,
  trapSlopeExponent: 1,
  trapCurvature: 1.5,
  trapMax: 0.2,
  trapRoughness: 0.9,
  roughnessWavelength: 90,
  curvatureRadius: 60,
  confluenceBoost: 1.5,
  confluenceReach: 80,
  payHalfWidthMin: 6,
  payWidthFraction: 0.3,
  payThickness: 0.8,
  goldShareBasal: 0.7,
  goldShareBedrock: 0.2,
  gravelOpen: 3.5,
  gravelGorge: 0.8,
  muckAxis: 2,
  muckEdge: 5.5,
  muckGorge: 0.4,
  organicTop: 0.4,
  weatheredFloor: 0.5,
  weatheredSlope: 0.35,
  colluviumMin: 0.4,
  colluviumMax: 1.2,
  terraceGravel: 5,
  terraceGravelEdge: 2,
  terraceCover: 1.2,
  quartzCover: 0.15,
  workingsMax: 6,
  workingsChance: 0.5,
  workingsSpacing: 60,
  workingsDepletion: 0.8,
  coarseFraction: Object.freeze({ weathered: 0.7, basalGravel: 0.6, gravel: 0.3 }),
});

export const M7_DEFAULTS = Object.freeze({
  seed: "yukon-1901",
  size: 64,
  cellMeters: 4,
  periods: 6,
  startPeriod: 1,
  runoff: 1,
  channelThreshold: null,
  validateEachPeriod: true,
  strict: true,
  refreshAfterConcentration: true,
});

export const GEOMORPHOLOGY_DEFAULTS = Object.freeze({
  minAbandonedReachLength: 3,
  maxResidualDischargeFraction: 0.5,
  requireFlowChange: true,
  minActiveFraction: 0.5,
  mergeOverlapFraction: 0.5,
  reactivationFraction: 0.5,
  terraceMinRiserHeight: 0.2,
  terraceMinAlluvialThickness: 0.1,
  terraceSurfaceTolerance: 0.15,
  terraceMinCells: 1,
  terraceSearchRadius: 2,
  surfacePreservationTolerance: 0.25,
  maxSurfaceErosion: 0.5,
  coverVisibilityTolerance: 0.05,
  minBodyThickness: 1e-4,
  contactTolerance: 0.05,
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
  geomorphology: 1e-4,
});
