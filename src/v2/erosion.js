import {
  EROSION_DEFAULTS,
  EROSION_MECHANISM,
  LITHO,
  MATERIAL,
  MATERIAL_PROPERTIES,
  PROCESS,
  TOLERANCE,
} from "./constants.js";

const SQRT2 = Math.SQRT2;
const DIR_DX = [-1, 0, 1, -1, 1, -1, 0, 1];
const DIR_DY = [-1, -1, -1, 0, 0, 1, 1, 1];

export function computeErosionPlan({ geology, hydrology, options = {} } = {}) {
  validateStatePair(geology, hydrology);
  const config = normalizeOptions(options, hydrology);
  const cells = [];

  for (let cell = 0; cell < hydrology.cellCount; cell++) {
    if (!hydrology.network.mask[cell]) continue;
    const receiver = hydrology.down[cell];
    if (receiver < 0) continue;

    const slope = slopeToReceiver(cell, receiver, hydrology);
    if (!(slope > 0)) continue;

    const discharge = hydrology.discharge[cell];
    const power = streamPower(discharge, slope, config);
    if (!Number.isFinite(power) || !(power >= config.minStreamPower)) continue;

    cells.push({
      cell,
      receiver,
      slope,
      discharge,
      power,
    });
  }

  return {
    cells,
    config,
    referenceDischarge: config.referenceDischarge,
    referenceSlope: config.referenceSlope,
  };
}

export function applyErosionPlan({ geology, hydrology, plan, period } = {}) {
  validateStatePair(geology, hydrology);
  if (!plan || !Array.isArray(plan.cells) || !plan.config) {
    throw new TypeError("plan d'érosion invalide");
  }
  validateUint32(period, "period");

  const results = [];
  const materials = [];
  const verticalRemoved = new Float64Array(geology.cellCount);
  let surfaceChanged = false;

  for (const entry of plan.cells) {
    const result = applyMaterialPower({
      geology,
      cell: entry.cell,
      power: entry.power,
      period,
      config: plan.config,
      mechanism: EROSION_MECHANISM.VERTICAL,
    });
    if (result.removedDepth > TOLERANCE.thickness) {
      surfaceChanged = true;
      verticalRemoved[entry.cell] = result.removedDepth;
    }
    if (result.materials.length > 0) materials.push(...result.materials);
    if (result.removedDepth > 0 || result.materials.length > 0) {
      results.push({ ...entry, ...result });
    }
  }

  const lateralResults = [];
  if (
    plan.config.lateralFraction > 0 &&
    plan.config.baseDepth > 0 &&
    plan.config.maxLateralDepthPerPeriod > 0
  ) {
    const lateralPower = new Float64Array(geology.cellCount);
    for (const entry of results) {
      const verticalDepth = verticalRemoved[entry.cell];
      if (!(verticalDepth > TOLERANCE.thickness)) continue;

      const channelSurface = geology.surface[entry.cell];
      const x = entry.cell % geology.size;
      const y = (entry.cell - x) / geology.size;
      for (let d = 0; d < 8; d++) {
        const nx = x + DIR_DX[d];
        const ny = y + DIR_DY[d];
        if (nx < 0 || nx >= geology.size || ny < 0 || ny >= geology.size) continue;
        const bank = ny * geology.size + nx;
        if (hydrology.network.mask[bank]) continue;

        const bankHeight = geology.surface[bank] - channelSurface;
        if (!(bankHeight >= plan.config.lateralMinBankHeight)) continue;

        const distance =
          DIR_DX[d] !== 0 && DIR_DY[d] !== 0
            ? geology.cellMeters * SQRT2
            : geology.cellMeters;
        const bankSlope = bankHeight / distance;
        const factor = Math.min(1, bankSlope / plan.config.referenceSlope);
        const power =
          (verticalDepth / plan.config.baseDepth) *
          plan.config.lateralFraction *
          factor;
        if (power > lateralPower[bank]) lateralPower[bank] = power;
      }
    }

    const lateralConfig = {
      ...plan.config,
      maxDepthPerPeriod: plan.config.maxLateralDepthPerPeriod,
      maxBedrockDepthPerPeriod: plan.config.maxLateralBedrockDepthPerPeriod,
    };
    for (let cell = 0; cell < lateralPower.length; cell++) {
      if (!(lateralPower[cell] >= plan.config.minStreamPower)) continue;
      const result = applyMaterialPower({
        geology,
        cell,
        power: lateralPower[cell],
        period,
        config: lateralConfig,
        mechanism: EROSION_MECHANISM.LATERAL,
      });
      if (result.removedDepth > TOLERANCE.thickness) surfaceChanged = true;
      if (result.materials.length > 0) materials.push(...result.materials);
      if (result.removedDepth > 0 || result.materials.length > 0) {
        lateralResults.push({
          cell,
          power: lateralPower[cell],
          ...result,
        });
      }
    }
  }

  return {
    results,
    lateralResults,
    materials,
    surfaceChanged,
    verticalRemoved,
    stats: summarizeMaterials(materials),
  };
}

export function erodeTerrain({ geology, hydrology, period, options = {} } = {}) {
  const plan = computeErosionPlan({ geology, hydrology, options });
  const applied = applyErosionPlan({ geology, hydrology, plan, period });
  return { plan, ...applied };
}

function applyMaterialPower({ geology, cell, power, period, config, mechanism }) {
  const surfaceBefore = geology.surface[cell];
  const cellArea = geology.cellArea;
  const maxDepth = Math.max(0, config.maxDepthPerPeriod);
  const maxBedrockDepth = Math.max(0, config.maxBedrockDepthPerPeriod);

  if (
    !Number.isFinite(power) ||
    !(power > 0) ||
    !(config.baseDepth > 0) ||
    maxDepth <= 0
  ) {
    return emptyResult(cell, power, surfaceBefore);
  }

  const column = geology.getColumn(cell);
  const strata = column.strata;
  let remainingDepth = power * config.baseDepth;
  let plannedStrataDepth = 0;

  for (let i = strata.length - 1; i >= 0; i--) {
    const stratum = strata[i];
    const thickness = stratum.thickness;
    if (thickness <= TOLERANCE.thickness) continue;

    const properties = materialProperties(stratum.litho);
    if (!(properties.erodibility > 0)) break;

    const capacity = remainingDepth * properties.erodibility;
    const take = Math.min(
      capacity,
      thickness,
      maxDepth - plannedStrataDepth
    );
    if (!(take > TOLERANCE.thickness)) break;

    plannedStrataDepth += take;
    remainingDepth -= take / properties.erodibility;
    if (take < thickness - TOLERANCE.thickness) break;
  }

  let strataResult = null;
  if (plannedStrataDepth > TOLERANCE.thickness) {
    strataResult = geology.erode(cell, plannedStrataDepth, {
      period,
      recordUnconformity: true,
    });
  }

  const actualStrataDepth = strataResult?.removedThickness ?? 0;
  if (actualStrataDepth < plannedStrataDepth - TOLERANCE.thickness) {
    remainingDepth = 0;
  }

  let bedrockResult = null;
  if (remainingDepth > 0 && actualStrataDepth < maxDepth) {
    const properties = materialProperties(LITHO.BEDROCK);
    const capacity = remainingDepth * properties.erodibility;
    const take = Math.min(
      capacity,
      maxBedrockDepth,
      maxDepth - actualStrataDepth
    );
    if (take > TOLERANCE.thickness) {
      bedrockResult = geology.erodeBedrock(cell, take, { period });
    }
  }

  const materials = [];
  if (strataResult) {
    for (const removed of strataResult.removedStrata) {
      const properties = materialProperties(removed.litho);
      const bulkVolume = removed.thickness * cellArea;
      const solidVolume = bulkVolume * (1 - removed.porosity);
      const mass = solidVolume * properties.grainDensity;
      materials.push({
        eventId: strataResult.erosionEventId,
        period,
        cell,
        origin: MATERIAL.SEDIMENT,
        process: removed.process,
        litho: removed.litho,
        grainClass: properties.grainClass,
        mechanism,
        partial: removed.partial,
        bulkVolume,
        solidVolume,
        mass,
        goldFine: removed.goldFine,
        goldCoarse: removed.goldCoarse,
      });
    }
  }

  if (bedrockResult && bedrockResult.removedThickness > TOLERANCE.thickness) {
    const properties = materialProperties(LITHO.BEDROCK);
    materials.push({
      eventId: bedrockResult.erosionEventId,
      period,
      cell,
      origin: MATERIAL.BEDROCK,
      process: PROCESS.ROCK,
      litho: LITHO.BEDROCK,
      grainClass: properties.grainClass,
      mechanism,
      partial: true,
      bulkVolume: bedrockResult.removedBulkVolume,
      solidVolume: bedrockResult.removedSolidVolume,
      mass: bedrockResult.removedMass,
      goldFine: 0,
      goldCoarse: 0,
    });
  }

  return {
    cell,
    power,
    strataDepth: actualStrataDepth,
    bedrockDepth: bedrockResult?.removedThickness ?? 0,
    removedDepth: actualStrataDepth + (bedrockResult?.removedThickness ?? 0),
    surfaceBefore,
    surfaceAfter: geology.surface[cell],
    materials,
    eventIds: materials.map((material) => material.eventId),
  };
}

function emptyResult(cell, power, surfaceBefore) {
  return {
    cell,
    power,
    strataDepth: 0,
    bedrockDepth: 0,
    removedDepth: 0,
    surfaceBefore,
    surfaceAfter: surfaceBefore,
    materials: [],
    eventIds: [],
  };
}

export function normalizeOptions(options, hydrology = {cellArea: 1, network: {channelThreshold: 1}}) {
  const config = { ...EROSION_DEFAULTS, ...options };
  const referenceDischarge =
    config.referenceDischarge ??
    hydrology.cellArea * Math.max(1, hydrology.network.channelThreshold);

  validateFinite(config.baseDepth, "baseDepth", 0, Infinity);
  validateFinite(config.maxDepthPerPeriod, "maxDepthPerPeriod", 0, Infinity);
  validateFinite(
    config.maxBedrockDepthPerPeriod,
    "maxBedrockDepthPerPeriod",
    0,
    Infinity
  );
  validateFinite(
    config.dischargeExponent,
    "dischargeExponent",
    Number.MIN_VALUE,
    Infinity
  );
  validateFinite(
    config.slopeExponent,
    "slopeExponent",
    Number.MIN_VALUE,
    Infinity
  );
  validateFinite(referenceDischarge, "referenceDischarge", Number.MIN_VALUE, Infinity);
  validateFinite(config.referenceSlope, "referenceSlope", Number.MIN_VALUE, Infinity);
  validateFinite(config.minStreamPower, "minStreamPower", 0, Infinity);
  validateFinite(config.lateralFraction, "lateralFraction", 0, 1);
  validateFinite(
    config.lateralMinBankHeight,
    "lateralMinBankHeight",
    0,
    Infinity
  );
  validateFinite(
    config.maxLateralDepthPerPeriod,
    "maxLateralDepthPerPeriod",
    0,
    Infinity
  );
  validateFinite(
    config.maxLateralBedrockDepthPerPeriod,
    "maxLateralBedrockDepthPerPeriod",
    0,
    Infinity
  );

  return { ...config, referenceDischarge };
}

function streamPower(discharge, slope, config) {
  const dischargeRatio = discharge / config.referenceDischarge;
  const slopeRatio = slope / config.referenceSlope;
  if (!(dischargeRatio > 0) || !(slopeRatio > 0)) return 0;
  return (
    Math.pow(dischargeRatio, config.dischargeExponent) *
    Math.pow(slopeRatio, config.slopeExponent)
  );
}

function slopeToReceiver(cell, receiver, hydrology) {
  const size = hydrology.size;
  const x = cell % size;
  const y = (cell - x) / size;
  const rx = receiver % size;
  const ry = (receiver - rx) / size;
  const distance =
    Math.abs(x - rx) === 1 && Math.abs(y - ry) === 1
      ? hydrology.cellMeters * SQRT2
      : hydrology.cellMeters;
  return Math.max(0, hydrology.filled[cell] - hydrology.filled[receiver]) / distance;
}

function materialProperties(litho) {
  return MATERIAL_PROPERTIES[litho] ?? MATERIAL_PROPERTIES[LITHO.NONE];
}

function summarizeMaterials(materials) {
  let bulkVolume = 0;
  let solidVolume = 0;
  let mass = 0;
  let goldFine = 0;
  let goldCoarse = 0;
  for (const material of materials) {
    bulkVolume += material.bulkVolume;
    solidVolume += material.solidVolume;
    mass += material.mass;
    goldFine += material.goldFine;
    goldCoarse += material.goldCoarse;
  }
  return {
    count: materials.length,
    bulkVolume,
    solidVolume,
    mass,
    goldFine,
    goldCoarse,
  };
}

function validateStatePair(geology, hydrology) {
  if (!geology || typeof geology !== "object") {
    throw new TypeError("geology est requis");
  }
  if (!hydrology || typeof hydrology !== "object") {
    throw new TypeError("hydrology est requis");
  }
  if (geology.size !== hydrology.size || geology.cellCount !== hydrology.cellCount) {
    throw new RangeError("geology et hydrology n'ont pas la même taille");
  }
}

function validateFinite(value, name, min, max) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`${name} doit être un nombre fini dans [${min}, ${max}]`);
  }
}

function validateUint32(value, name) {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
    throw new RangeError(`${name} doit être un entier uint32`);
  }
}
