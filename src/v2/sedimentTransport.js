import {
  GRAIN_CLASS,
  LITHO,
  MATERIAL,
  PROCESS,
  SEDIMENTATION_DEFAULTS,
  TOLERANCE,
  TRANSPORT_MODE,
  TRANSPORT_PROPERTIES,
  TRANSPORT_STATUS,
} from "./constants.js";

const SQRT2 = Math.SQRT2;
const GRAIN_COUNT = GRAIN_CLASS.MIXED + 1;
const UINT32_MAX = 0xffffffff;
const METRICS = ["bulkVolume", "solidVolume", "mass", "goldFine", "goldCoarse"];

export function computeTransportCapacity({
  hydrology,
  cell,
  grainClass,
  options = {},
} = {}) {
  validateHydrology(hydrology);
  validateCell(cell, hydrology.cellCount);
  validateGrainClass(grainClass);
  const config = normalizeOptions(options, hydrology);
  return capacityAtCell({ hydrology, cell, grainClass, config });
}

export function routeSediment({
  geology,
  hydrology,
  transport,
  period,
  options = {},
} = {}) {
  validateStatePair(geology, hydrology);
  if (!transport || typeof transport.length !== "number" || typeof transport.get !== "function") {
    throw new TypeError("transport doit exposer length et get()");
  }
  validateUint32(period, "period");
  const config = normalizeOptions(options, hydrology);
  const cellCount = hydrology.cellCount;
  const outletMask = buildMask(hydrology.outlets, cellCount);
  const capacityCache = new Array(cellCount * GRAIN_COUNT);
  const usedCapacity = new Float64Array(cellCount * GRAIN_COUNT);
  const deposits = [];
  const exports = [];
  let packetsRouted = 0;
  let maxStepsReached = 0;
  let travelSteps = 0;

  const capacityFor = (cell, grainClass) => {
    const key = cell * GRAIN_COUNT + grainClass;
    if (capacityCache[key] === undefined) {
      capacityCache[key] = capacityAtCell({
        hydrology,
        cell,
        grainClass,
        config,
      });
    }
    return capacityCache[key];
  };

  const depositFraction = (packet, packetIndex, cell, fraction, info) => {
    const clamped = Math.max(0, Math.min(1, fraction));
    if (!(clamped > 0)) return;

    const actual = clamped >= 1 - TOLERANCE.relative ? 1 : clamped;
    const deposited = scaleMetrics(packet.remaining, actual);
    const bulkBefore = packet.remaining.bulkVolume;
    subtractMetrics(packet.remaining, deposited);
    addMetrics(packet.deposited, deposited);
    packet.depositCell = cell;

    const bulkVolume = deposited.bulkVolume;
    const solidVolume = deposited.solidVolume;
    const porosity =
      bulkVolume > TOLERANCE.volume
        ? clamp01(1 - solidVolume / bulkVolume)
        : 0;
    const thickness = bulkVolume / geology.cellArea;
    const environment = depositionEnvironment({
      hydrology,
      cell,
      grainClass: packet.grainClass,
      mode: packet.transportMode,
      energy: info?.energy ?? 0,
      config,
    });

    if (hasMetrics(deposited) || thickness > TOLERANCE.thickness) {
      deposits.push({
        packetIndex,
        cell,
        period,
        process: environment.process,
        litho: depositLitho(packet),
        thickness,
        porosity,
        bulkVolume,
        solidVolume,
        mass: deposited.mass,
        goldFine: deposited.goldFine,
        goldCoarse: deposited.goldCoarse,
        sourceEventId: packet.sourceEventId,
        sourcePeriod: packet.sourcePeriod,
        sourceCell: packet.sourceCell,
        sourceMaterial: packet.origin,
        sourceProcess: packet.process,
        sourceLitho: packet.litho,
        grainClass: packet.grainClass,
        transportMode: packet.transportMode,
        environment: environment.environment,
        depositionFraction: actual,
        capacity: info?.capacity ?? 0,
        energy: info?.energy ?? 0,
        slope: info?.slope ?? 0,
        discharge: info?.discharge ?? 0,
        bulkBefore,
      });
    }

    if (isPacketEmpty(packet)) {
      packet.status =
        packet.exported.bulkVolume > TOLERANCE.volume
          ? TRANSPORT_STATUS.EXPORTED
          : TRANSPORT_STATUS.DEPOSITED;
    }
  };

  const exportRemaining = (packet, packetIndex, cell) => {
    const exported = scaleMetrics(packet.remaining, 1);
    subtractMetrics(packet.remaining, exported);
    addMetrics(packet.exported, exported);
    packet.currentCell = cell;
    packet.outletCell = cell;
    packet.status = TRANSPORT_STATUS.EXPORTED;
    exports.push({
      packetIndex,
      cell,
      period,
      basinId: hydrology.basinId?.[cell] ?? -1,
      bulkVolume: exported.bulkVolume,
      solidVolume: exported.solidVolume,
      mass: exported.mass,
      goldFine: exported.goldFine,
      goldCoarse: exported.goldCoarse,
      sourceEventId: packet.sourceEventId,
      sourcePeriod: packet.sourcePeriod,
      sourceCell: packet.sourceCell,
      sourceMaterial: packet.origin,
      sourceProcess: packet.process,
      sourceLitho: packet.litho,
      grainClass: packet.grainClass,
      transportMode: packet.transportMode,
      environment: "outlet",
    });
  };

  for (let packetIndex = 0; packetIndex < transport.length; packetIndex++) {
    const packet = transport.get(packetIndex);
    if (packet.status !== TRANSPORT_STATUS.IN_TRANSIT) continue;
    if (!hasMetrics(packet.remaining)) {
      packet.status =
        packet.exported.bulkVolume > TOLERANCE.volume
          ? TRANSPORT_STATUS.EXPORTED
          : TRANSPORT_STATUS.DEPOSITED;
      continue;
    }

    packetsRouted++;
    let steps = 0;
    while (packet.status === TRANSPORT_STATUS.IN_TRANSIT) {
      if (!hasMetrics(packet.remaining)) {
        packet.status =
          packet.exported.bulkVolume > TOLERANCE.volume
            ? TRANSPORT_STATUS.EXPORTED
            : TRANSPORT_STATUS.DEPOSITED;
        break;
      }
      if (steps >= config.maxTravelSteps) {
        maxStepsReached++;
        break;
      }
      steps++;
      travelSteps++;

      const cell = packet.currentCell;
      validateCell(cell, cellCount);
      const receiver = hydrology.down[cell];

      if (receiver < 0) {
        if (outletMask[cell]) {
          exportRemaining(packet, packetIndex, cell);
        } else {
          depositFraction(packet, packetIndex, cell, 1, null);
        }
        break;
      }

      const slope = slopeToReceiver(cell, receiver, hydrology);
      if (!(slope > 0)) {
        depositFraction(packet, packetIndex, cell, 1, null);
        break;
      }

      const info = capacityFor(cell, packet.grainClass);
      const key = cell * GRAIN_COUNT + packet.grainClass;
      const available = Math.max(0, info.capacity - usedCapacity[key]);
      const load = packet.remaining.solidVolume;

      if (!(load > TOLERANCE.volume)) {
        depositFraction(packet, packetIndex, cell, 1, info);
        break;
      }

      if (available >= load - TOLERANCE.volume) {
        usedCapacity[key] += load;
        packet.currentCell = receiver;
        continue;
      }

      const carry = Math.max(0, Math.min(load, available));
      const depositSolid = load - carry;
      let fraction = depositSolid > 0 ? depositSolid / load : 0;
      const potentialBulk = packet.remaining.bulkVolume * fraction;
      if (potentialBulk <= TOLERANCE.volume && hasNonBulkMaterial(packet)) {
        fraction = 1;
      }

      if (fraction > 0) {
        depositFraction(packet, packetIndex, cell, fraction, info);
        usedCapacity[key] += carry;
      }

      if (packet.status === TRANSPORT_STATUS.IN_TRANSIT) {
        packet.currentCell = receiver;
      }
    }
  }

  const totals = transport.totals();
  return {
    config,
    deposits,
    exports,
    stats: {
      packetsRouted,
      depositsCount: deposits.length,
      exportsCount: exports.length,
      maxStepsReached,
      travelSteps,
      deposited: { ...totals.deposited },
      exported: { ...totals.exported },
      inTransit: { ...totals.remaining },
      surfaceChanged: deposits.some(
        (deposit) => deposit.thickness > TOLERANCE.thickness
      ),
    },
    surfaceChanged: deposits.some(
      (deposit) => deposit.thickness > TOLERANCE.thickness
    ),
  };
}

function capacityAtCell({ hydrology, cell, grainClass, config }) {
  const properties =
    TRANSPORT_PROPERTIES[grainClass] ?? TRANSPORT_PROPERTIES[GRAIN_CLASS.MIXED];
  const receiver = hydrology.down[cell];
  const discharge = hydrology.discharge[cell] ?? 0;
  if (receiver < 0 || !(discharge > 0)) {
    return {
      cell,
      grainClass,
      capacity: 0,
      energy: 0,
      slope: 0,
      discharge,
      mode: properties.mode,
      mobility: properties.mobility,
    };
  }

  const slope = slopeToReceiver(cell, receiver, hydrology);
  if (!(slope > 0)) {
    return {
      cell,
      grainClass,
      capacity: 0,
      energy: 0,
      slope: 0,
      discharge,
      mode: properties.mode,
      mobility: properties.mobility,
    };
  }

  const dischargeRatio = discharge / config.referenceDischarge;
  const slopeRatio = slope / config.referenceSlope;
  const energy =
    Math.pow(dischargeRatio, config.dischargeExponent) *
    Math.pow(slopeRatio, config.slopeExponent);
  const capacity = Number.isFinite(energy) && energy > 0
    ? properties.capacityScale *
      config.referenceThickness *
      hydrology.cellArea *
      energy
    : 0;

  return {
    cell,
    grainClass,
    capacity,
    energy,
    slope,
    discharge,
    mode: properties.mode,
    mobility: properties.mobility,
  };
}

function depositionEnvironment({
  hydrology,
  cell,
  grainClass,
  mode,
  energy,
  config,
}) {
  if (hydrology.depressionMask?.[cell]) {
    return { process: PROCESS.LAKE, environment: "lake" };
  }
  if (hydrology.down[cell] < 0) {
    return { process: PROCESS.COLLUVIUM, environment: "closedSink" };
  }
  if (!hydrology.network?.mask?.[cell]) {
    return { process: PROCESS.OVERBANK, environment: "floodplain" };
  }
  if (
    mode === TRANSPORT_MODE.SUSPENSION &&
    energy < config.lowEnergyThreshold
  ) {
    return { process: PROCESS.OVERBANK, environment: "overbank" };
  }
  if (
    grainClass === GRAIN_CLASS.GRAVEL ||
    grainClass === GRAIN_CLASS.ROCK
  ) {
    return { process: PROCESS.BAR, environment: "bar" };
  }
  return { process: PROCESS.CHANNEL, environment: "channel" };
}

function depositLitho(packet) {
  if (packet.origin === MATERIAL.BEDROCK) return LITHO.ROCK;
  if (packet.litho === LITHO.NONE) return LITHO.SILT;
  return packet.litho;
}

function normalizeOptions(options, hydrology) {
  const config = { ...SEDIMENTATION_DEFAULTS, ...options };
  const referenceDischarge =
    config.referenceDischarge ??
    hydrology.cellArea * Math.max(1, hydrology.network?.channelThreshold ?? 1);
  const maxTravelSteps = config.maxTravelSteps ?? hydrology.cellCount;

  validateFinite(config.referenceDischarge ?? referenceDischarge, "referenceDischarge", Number.MIN_VALUE, Infinity);
  validateFinite(config.referenceSlope, "referenceSlope", Number.MIN_VALUE, Infinity);
  validateFinite(config.referenceThickness, "referenceThickness", Number.MIN_VALUE, Infinity);
  validateFinite(config.dischargeExponent, "dischargeExponent", Number.MIN_VALUE, Infinity);
  validateFinite(config.slopeExponent, "slopeExponent", Number.MIN_VALUE, Infinity);
  validateFinite(config.lowEnergyThreshold, "lowEnergyThreshold", 0, Infinity);
  if (!Number.isInteger(maxTravelSteps) || maxTravelSteps < 1) {
    throw new RangeError("maxTravelSteps doit être un entier >= 1");
  }

  return { ...config, referenceDischarge, maxTravelSteps };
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

function buildMask(cells, cellCount) {
  const mask = new Uint8Array(cellCount);
  if (!cells) return mask;
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    if (Number.isInteger(cell) && cell >= 0 && cell < cellCount) {
      mask[cell] = 1;
    }
  }
  return mask;
}

function scaleMetrics(metrics, factor) {
  return {
    bulkVolume: metrics.bulkVolume * factor,
    solidVolume: metrics.solidVolume * factor,
    mass: metrics.mass * factor,
    goldFine: metrics.goldFine * factor,
    goldCoarse: metrics.goldCoarse * factor,
  };
}

function addMetrics(target, source) {
  for (const metric of METRICS) target[metric] += source[metric];
}

function subtractMetrics(target, source) {
  for (const metric of METRICS) {
    target[metric] = Math.max(0, target[metric] - source[metric]);
  }
}

function hasMetrics(metrics) {
  return (
    metrics.bulkVolume > TOLERANCE.volume ||
    metrics.solidVolume > TOLERANCE.volume ||
    metrics.mass > TOLERANCE.mass ||
    metrics.goldFine > TOLERANCE.gold ||
    metrics.goldCoarse > TOLERANCE.gold
  );
}

function hasNonBulkMaterial(packet) {
  return (
    packet.remaining.mass > TOLERANCE.mass ||
    packet.remaining.goldFine > TOLERANCE.gold ||
    packet.remaining.goldCoarse > TOLERANCE.gold
  );
}

function isPacketEmpty(packet) {
  return !hasMetrics(packet.remaining);
}

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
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
  if (geology.cellArea !== hydrology.cellArea) {
    throw new RangeError("geology et hydrology n'ont pas la même surface de cellule");
  }
}

function validateHydrology(hydrology) {
  if (!hydrology || typeof hydrology !== "object") {
    throw new TypeError("hydrology est requis");
  }
  if (!Number.isInteger(hydrology.size) || hydrology.size <= 0) {
    throw new RangeError("hydrology.size invalide");
  }
  if (hydrology.cellCount !== hydrology.size * hydrology.size) {
    throw new RangeError("hydrology.cellCount invalide");
  }
  if (!hydrology.down || !hydrology.filled || !hydrology.discharge) {
    throw new TypeError("hydrology doit exposer down, filled et discharge");
  }
}

function validateCell(cell, cellCount) {
  if (!Number.isInteger(cell) || cell < 0 || cell >= cellCount) {
    throw new RangeError(`cellule invalide: ${cell}`);
  }
}

function validateGrainClass(grainClass) {
  if (!Number.isInteger(grainClass) || grainClass < 0 || grainClass > GRAIN_CLASS.MIXED) {
    throw new RangeError("grainClass invalide");
  }
}

function validateFinite(value, name, min, max) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`${name} doit être un nombre fini dans [${min}, ${max}]`);
  }
}

function validateUint32(value, name) {
  if (!Number.isInteger(value) || value < 0 || value > UINT32_MAX) {
    throw new RangeError(`${name} doit être un entier uint32`);
  }
}
