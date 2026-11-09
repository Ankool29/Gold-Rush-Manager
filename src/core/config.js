export const DEFAULT_PARAMS = {
  seed: "yukon-1901",
  size: 256,
  cellMeters: 4,
  uplandBase: 120,
  uplandAmp: 22,
  valleyDepth: 22,
  valleyWidth: 13,
  mainCurveAmp: 18,
  tributaries: 4,
  erosion: {
    iterations: 30,
    incision: 0.02,
    diffusion: 0.01,
    minAccum: 8,
  },
  phases: [
    { name: "P1", baseLevelAbove: 5.2, meanderAmp: 24, width: 3.4 },
    { name: "P2", baseLevelAbove: 2.6, meanderAmp: 17, width: 3.0 },
    { name: "P3", baseLevelAbove: 0.8, meanderAmp: 11, width: 2.6 },
  ],
  gold: {
    sourceCount: 5,
    minSourceMass: 700,
    maxSourceMass: 2200,
    releaseFactor: 0.85,
    colluvialLeak: 0.0015,
    velocityRef: 0.15,
    depBase: 0.02,
    depAmp: 0.07,
    depMin: 0.02,
    depMax: 0.16,
    reworkFraction: 0.6,
  },
  deposits: {
    lagThickness: [0.25, 1.3],
    overbankValley: [0.2, 0.5],
    soil: [0.2, 0.45],
    saprolite: [0.0, 0.9],
  },
};

export const CONCESSION = {
  sizeMeters: () => DEFAULT_PARAMS.size * DEFAULT_PARAMS.cellMeters,
};

export const LAYER_COUNT = 5;
export const LAYER_NAMES = [
  "Roche mère",
  "Arène / saprolite",
  "Gravier de base (pay streak)",
  "Graviers et sables alluviaux",
  "Limon de débordement / sol",
];
