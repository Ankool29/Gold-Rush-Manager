export const PROSPECTION_TOOLS = Object.freeze({
  shovel: Object.freeze({
    id: "shovel",
    label: "pelle",
    defaultVolume: 0.05,
    maxVolume: 0.2,
    defaultSampleArea: 0.1,
    maxDepth: 1.2,
    secondsPerCubicMeter: 12000,
    requiresWater: false,
    waterLitersPerCubicMeter: 0,
    recoveryFine: 0,
    recoveryCoarse: 0,
    canExtract: true,
    canPan: false,
  }),
  auger: Object.freeze({
    id: "auger",
    label: "tarrière",
    defaultVolume: 0.03,
    maxVolume: 0.08,
    defaultSampleArea: 0.03,
    maxDepth: 2,
    secondsPerCubicMeter: 30000,
    requiresWater: false,
    waterLitersPerCubicMeter: 0,
    recoveryFine: 0,
    recoveryCoarse: 0,
    canExtract: true,
    canPan: false,
  }),
  pan: Object.freeze({
    id: "pan",
    label: "battée",
    defaultVolume: 0.02,
    maxVolume: 0.04,
    defaultSampleArea: 0.05,
    maxDepth: 0.5,
    secondsPerCubicMeter: 30000,
    requiresWater: true,
    waterLitersPerCubicMeter: 1000,
    recoveryFine: 0.78,
    recoveryCoarse: 0.94,
    canExtract: true,
    canPan: true,
  }),
});

export const PROSPECTION_TOOL_NAMES = Object.freeze(
  Object.fromEntries(
    Object.entries(PROSPECTION_TOOLS).map(([id, tool]) => [id, tool.label])
  )
);

export const PROSPECTION_DEFAULTS = Object.freeze({
  seed: "prospection",
  extractTool: "shovel",
  panTool: "pan",
  frozenDurationMultiplier: 2.5,
  frozenRecoveryMultiplier: 0.85,
  wetDurationMultiplier: 1.15,
  wetRecoveryMultiplier: 0.95,
  turbidityRecoveryPenalty: 0.25,
  maxWaterFactor: 1.1,
  maxTimeFactor: 1.1,
  fineParticleMass: 0.0002,
  coarseParticleMass: 0.005,
  maxParticles: 50000,
  detectionLimitFine: 0.0001,
  detectionLimitCoarse: 0.0002,
  conditions: Object.freeze({
    frozen: false,
    wet: false,
    turbidity: 0.2,
    waterAvailable: true,
    season: "été",
  }),
});

export const PROSPECTION_DEFAULT_CONDITIONS = PROSPECTION_DEFAULTS.conditions;
