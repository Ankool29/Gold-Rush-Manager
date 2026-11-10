import { createRng } from "../core/rng.js";
import { TOLERANCE } from "../v2/constants.js";
import {
  PROSPECTION_DEFAULT_CONDITIONS,
  PROSPECTION_DEFAULTS,
} from "./constants.js";

export function normalizeConditions(conditions = {}) {
  if (conditions == null || typeof conditions !== "object") {
    throw new TypeError("conditions doit être un objet");
  }
  const normalized = {
    ...PROSPECTION_DEFAULT_CONDITIONS,
    ...conditions,
  };
  normalized.frozen = Boolean(normalized.frozen);
  normalized.wet = Boolean(normalized.wet);
  normalized.waterAvailable = normalized.waterAvailable !== false;
  if (
    !Number.isFinite(normalized.turbidity) ||
    normalized.turbidity < 0 ||
    normalized.turbidity > 1
  ) {
    throw new RangeError("turbidity doit être dans [0, 1]");
  }
  if (typeof normalized.season !== "string" || normalized.season.length === 0) {
    throw new RangeError("season doit être une chaîne non vide");
  }
  return normalized;
}

export function computeExtractionPlan({
  volume,
  sampleArea,
  cellArea,
  tool,
  conditions = {},
  options = {},
  durationSeconds = null,
  waterLiters = null,
} = {}) {
  validateTool(tool, "extract");
  const config = { ...PROSPECTION_DEFAULTS, ...options };
  const normalized = normalizeConditions(conditions);
  validateGeometry({ volume, sampleArea, cellArea });
  if (volume > tool.maxVolume + TOLERANCE.volume) {
    throw new RangeError(
      `volume ${volume} supérieur à la capacité de l'outil ${tool.maxVolume}`
    );
  }
  const depth = volume / sampleArea;
  if (depth > tool.maxDepth + TOLERANCE.thickness) {
    throw new RangeError(
      `profondeur ${depth} supérieure à la limite de l'outil ${tool.maxDepth}`
    );
  }
  const requiredDuration =
    volume *
    tool.secondsPerCubicMeter *
    durationMultiplier(normalized, config);
  const requiredWater =
    tool.waterLitersPerCubicMeter * volume;
  const duration = durationSeconds ?? requiredDuration;
  const water = waterLiters ?? requiredWater;
  if (!Number.isFinite(duration) || duration < 0) {
    throw new RangeError("durationSeconds doit être un nombre fini >= 0");
  }
  if (!Number.isFinite(water) || water < 0) {
    throw new RangeError("waterLiters doit être un nombre fini >= 0");
  }
  if (duration + TOLERANCE.relative < requiredDuration) {
    throw new RangeError(
      `durée insuffisante: ${duration} s < ${requiredDuration} s`
    );
  }
  if (tool.requiresWater) {
    if (!normalized.waterAvailable && water + TOLERANCE.water < requiredWater) {
      throw new RangeError("eau disponible insuffisante pour ce prélèvement");
    }
    if (water + TOLERANCE.water < requiredWater) {
      throw new RangeError(
        `eau insuffisante: ${water} L < ${requiredWater} L`
      );
    }
  }

  return {
    volume,
    sampleArea,
    depth,
    sampleFraction: Math.min(1, sampleArea / cellArea),
    durationSeconds: duration,
    requiredDuration,
    waterLiters: water,
    requiredWater,
    conditions: normalized,
    tool: tool.id,
  };
}

export function computePanPlan({
  volume,
  tool,
  conditions = {},
  options = {},
  durationSeconds = null,
  waterLiters = null,
} = {}) {
  validateTool(tool, "pan");
  if (!Number.isFinite(volume) || volume <= 0) {
    throw new RangeError("volume doit être un nombre fini > 0");
  }
  const config = { ...PROSPECTION_DEFAULTS, ...options };
  const normalized = normalizeConditions(conditions);
  const requiredWater = tool.waterLitersPerCubicMeter * volume;
  const requiredDuration =
    volume *
    tool.secondsPerCubicMeter *
    durationMultiplier(normalized, config);
  const water = waterLiters ?? requiredWater;
  const duration = durationSeconds ?? requiredDuration;
  if (!Number.isFinite(water) || water < 0) {
    throw new RangeError("waterLiters doit être un nombre fini >= 0");
  }
  if (!Number.isFinite(duration) || duration < 0) {
    throw new RangeError("durationSeconds doit être un nombre fini >= 0");
  }
  if (tool.requiresWater && !normalized.waterAvailable) {
    throw new RangeError("eau disponible insuffisante pour la battée");
  }
  if (tool.requiresWater && water + TOLERANCE.water < requiredWater) {
    throw new RangeError(`eau insuffisante: ${water} L < ${requiredWater} L`);
  }
  if (duration + TOLERANCE.relative < requiredDuration) {
    throw new RangeError(
      `durée insuffisante: ${duration} s < ${requiredDuration} s`
    );
  }
  return {
    volume,
    waterLiters: water,
    requiredWater,
    durationSeconds: duration,
    requiredDuration,
    conditions: normalized,
    tool: tool.id,
  };
}

export function simulatePan({
  goldFine,
  goldCoarse,
  sampleVolume,
  seed = PROSPECTION_DEFAULTS.seed,
  sampleId,
  tool,
  waterLiters,
  durationSeconds,
  conditions = {},
  options = {},
} = {}) {
  validateTool(tool, "pan");
  validateMass(goldFine, "goldFine");
  validateMass(goldCoarse, "goldCoarse");
  if (!Number.isFinite(sampleVolume) || sampleVolume <= 0) {
    throw new RangeError("sampleVolume doit être un nombre fini > 0");
  }
  if (!Number.isInteger(sampleId) || sampleId < 0) {
    throw new RangeError("sampleId doit être un entier >= 0");
  }

  const config = { ...PROSPECTION_DEFAULTS, ...options };
  const normalized = normalizeConditions(conditions);
  const plan = computePanPlan({
    volume: sampleVolume,
    tool,
    conditions: normalized,
    options: config,
    durationSeconds,
    waterLiters,
  });
  const waterFactor =
    plan.requiredWater > TOLERANCE.water
      ? clamp(plan.waterLiters / plan.requiredWater, 0.5, config.maxWaterFactor)
      : 1;
  const timeFactor = clamp(
    plan.durationSeconds / plan.requiredDuration,
    0.5,
    config.maxTimeFactor
  );
  const conditionFactor = recoveryConditionMultiplier(normalized, config);
  const recoveryFine = clamp(
    tool.recoveryFine * waterFactor * timeFactor * conditionFactor,
    0.01,
    0.995
  );
  const recoveryCoarse = clamp(
    tool.recoveryCoarse * waterFactor * timeFactor * conditionFactor,
    0.01,
    0.995
  );

  const rng = createRng(
    String(seed),
    `prospection/pan/${sampleId}`
  );
  const fine = simulateGoldClass({
    mass: goldFine,
    recovery: recoveryFine,
    particleMass: config.fineParticleMass,
    maxParticles: config.maxParticles,
    detectionLimit: config.detectionLimitFine,
    sampleVolume,
    rng: rng.fork("fine"),
  });
  const coarse = simulateGoldClass({
    mass: goldCoarse,
    recovery: recoveryCoarse,
    particleMass: config.coarseParticleMass,
    maxParticles: config.maxParticles,
    detectionLimit: config.detectionLimitCoarse,
    sampleVolume,
    rng: rng.fork("coarse"),
  });

  return {
    sampleId,
    tool: tool.id,
    sampleVolume,
    waterLiters: plan.waterLiters,
    requiredWater: plan.requiredWater,
    durationSeconds: plan.durationSeconds,
    requiredDuration: plan.requiredDuration,
    conditions: normalized,
    waterFactor,
    timeFactor,
    conditionFactor,
    fine,
    coarse,
    detected: fine.detected || coarse.detected,
    observedFine: fine.observed,
    observedCoarse: coarse.observed,
    observedTotal: fine.observed + coarse.observed,
    recoveredFine: fine.recovered,
    recoveredCoarse: coarse.recovered,
    lostFine: fine.lost,
    lostCoarse: coarse.lost,
    rngLabel: `prospection/pan/${sampleId}`,
  };
}

export function publicPanResult(pan) {
  return {
    detected: pan.detected,
    observedFine: pan.observedFine,
    observedCoarse: pan.observedCoarse,
    observedTotal: pan.observedTotal,
    estimatedGradeFine: pan.fine.estimatedGrade,
    estimatedGradeCoarse: pan.coarse.estimatedGrade,
    estimatedGradeTotal:
      pan.sampleVolume > 0
        ? pan.observedTotal / pan.sampleVolume
        : 0,
    detectionLimitFine: pan.fine.detectionLimit,
    detectionLimitCoarse: pan.coarse.detectionLimit,
    detectionLimitGradeFine: pan.fine.detectionLimitGrade,
    detectionLimitGradeCoarse: pan.coarse.detectionLimitGrade,
    confidence: Math.min(
      0.95,
      Math.max(pan.fine.confidence, pan.coarse.confidence)
    ),
    sampleVolume: pan.sampleVolume,
    waterLiters: pan.waterLiters,
    durationSeconds: pan.durationSeconds,
    conditions: { ...pan.conditions },
    interpretation: pan.detected
      ? "or observé dans le prélèvement"
      : "non détecté — un résultat négatif ne prouve pas l'absence de gisement",
  };
}

function simulateGoldClass({
  mass,
  recovery,
  particleMass,
  maxParticles,
  detectionLimit,
  sampleVolume,
  rng,
}) {
  const particles = splitParticles(mass, particleMass, maxParticles);
  const recoveredCount = binomial(particles.count, recovery, rng);
  const recovered =
    particles.count > 0
      ? particles.particleMass * recoveredCount
      : 0;
  const lost = Math.max(0, mass - recovered);
  const detected = recovered >= detectionLimit - 1e-12;
  const observed = detected ? recovered : 0;
  const confidence = Math.min(
    0.95,
    (1 - Math.exp(-(particles.count + 1) / 20)) *
      (detected ? 1 : 0.45)
  );
  return {
    goldInSample: mass,
    particleCount: particles.count,
    particleMass: particles.particleMass,
    recoveryProbability: recovery,
    recoveredCount,
    recovered,
    lost,
    detected,
    observed,
    detectionLimit,
    detectionLimitGrade:
      sampleVolume > 0 ? detectionLimit / sampleVolume : 0,
    estimatedGrade: sampleVolume > 0 ? observed / sampleVolume : 0,
    confidence,
  };
}

function splitParticles(mass, nominalParticleMass, maxParticles) {
  if (!(mass > TOLERANCE.gold)) {
    return { count: 0, particleMass: 0 };
  }
  const count = Math.max(
    1,
    Math.min(maxParticles, Math.round(mass / nominalParticleMass))
  );
  return { count, particleMass: mass / count };
}

function binomial(n, p, rng) {
  if (n <= 0 || p <= 0) return 0;
  if (p >= 1) return n;
  if (n <= 512) {
    let count = 0;
    for (let index = 0; index < n; index++) {
      if (rng.next() < p) count++;
    }
    return count;
  }
  const mean = n * p;
  const deviation = Math.sqrt(n * p * (1 - p));
  if (!(deviation > 1e-12)) return Math.round(mean);
  const draw = mean + deviation * normal(rng);
  return clamp(Math.round(draw), 0, n);
}

function normal(rng) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng.next();
  while (v === 0) v = rng.next();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function durationMultiplier(conditions, config) {
  let multiplier = 1;
  if (conditions.frozen) multiplier *= config.frozenDurationMultiplier;
  if (conditions.wet) multiplier *= config.wetDurationMultiplier;
  return multiplier;
}

function recoveryConditionMultiplier(conditions, config) {
  let multiplier = 1;
  if (conditions.frozen) multiplier *= config.frozenRecoveryMultiplier;
  if (conditions.wet) multiplier *= config.wetRecoveryMultiplier;
  multiplier *= 1 - config.turbidityRecoveryPenalty * conditions.turbidity;
  return multiplier;
}

function validateTool(tool, action) {
  if (!tool || typeof tool !== "object" || typeof tool.id !== "string") {
    throw new TypeError("outil de prospection requis");
  }
  if (action === "extract" && !tool.canExtract) {
    throw new RangeError(`l'outil ${tool.id} ne permet pas l'extraction`);
  }
  if (action === "pan" && !tool.canPan) {
    throw new RangeError(`l'outil ${tool.id} ne permet pas la battée`);
  }
}

function validateGeometry({ volume, sampleArea, cellArea }) {
  if (!Number.isFinite(volume) || volume <= 0) {
    throw new RangeError("volume doit être un nombre fini > 0");
  }
  if (!Number.isFinite(sampleArea) || sampleArea <= 0) {
    throw new RangeError("sampleArea doit être un nombre fini > 0");
  }
  if (!Number.isFinite(cellArea) || cellArea <= 0) {
    throw new RangeError("cellArea doit être un nombre fini > 0");
  }
  if (sampleArea > cellArea + TOLERANCE.volume) {
    throw new RangeError("sampleArea dépasse la surface de la cellule");
  }
}

function validateMass(value, name) {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} doit être un nombre fini >= 0`);
  }
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
