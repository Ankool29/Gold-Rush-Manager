import { requireStock } from "./numericValidation.js";
import {
  GRAIN_CLASS,
  EVENT_TYPE,
  LITHO,
  MATERIAL,
  PROCESS,
  SEDIMENTATION_DEFAULTS,
  TOLERANCE,
  TRANSPORT_MODE,
  TRANSPORT_PROPERTIES,
  TRANSPORT_STATUS,
} from "./constants.js";

import { planSedimentDeposit, commitSedimentDeposit, planSedimentExport } from './conservativeSediment.js';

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
  let lakeSteps = 0;
  let closedSinkDeposits = 0;
  let aggradationBypasses = 0;
  let surfaceChanged = false;

  // Thickness settled in each cell during this routing pass. Hydrology is
  // only recomputed between periods, so this bounds local aggradation.
  const periodDeposit = new Float64Array(cellCount);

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

    const plan = planSedimentDeposit(geology,packet,clamped,depositLitho(packet));
    if (!plan) return;
    const { thickness, porosity, target: deposited } = plan;
    periodDeposit[cell] += thickness;
    const { bulkVolume, solidVolume } = deposited;
    const bulkBefore = packet.remaining.bulkVolume;
    const actual = bulkVolume / bulkBefore;
    const environment = depositionEnvironment({
      hydrology,
      cell,
      grainClass: packet.grainClass,
      mode: packet.transportMode,
      energy: info?.energy ?? 0,
      config,
    });

    {
      const transfer = {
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
      };
      const altitudeBefore = geology.surface[cell];
      const record = commitSedimentDeposit(geology,cell,{
        period, process:transfer.process,litho:transfer.litho,thickness,porosity,
        goldFine:deposited.goldFine,goldCoarse:deposited.goldCoarse,
        eventData:{...transfer,packetIndex:undefined},
      },deposited);
      surfaceChanged ||= geology.surface[cell] !== altitudeBefore;
      Object.assign(packet.remaining,plan.nextRemaining);
      Object.assign(packet.deposited,plan.nextReceivers[0]);
      packet.depositCell=cell;packet.depositEventId=record.eventId;
      packet.depositEventIds.push(record.eventId);packet.depositCells.push(cell);
      deposits.push({...transfer,eventId:record.eventId});
    }

    if (isPacketEmpty(packet)) {
      packet.status =
        hasMetrics(packet.exported)
          ? TRANSPORT_STATUS.EXPORTED
          : TRANSPORT_STATUS.DEPOSITED;
    }
    return true;
  };

  const exportRemaining = (packet, packetIndex, cell) => {
    const plan = planSedimentExport(packet);
    if (!plan) return;
    const exported = plan.target;
    const transfer = {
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
    };
    const eventCount=geology.events.length,nextId=geology.events.nextId;
    let event;
    try { event=geology.events.add({type:EVENT_TYPE.SEDIMENT_EXPORT,...transfer}); }
    catch(error) {
      for(const added of geology.events.events.slice(eventCount))geology.events.byId.delete(added.id);
      geology.events.events.length=eventCount;geology.events.nextId=nextId;throw error;
    }
    Object.assign(packet.remaining,plan.nextRemaining);
    Object.assign(packet.exported,plan.nextReceivers[0]);
    packet.currentCell=cell;packet.outletCell=cell;packet.exportEventId=event.id;
    packet.status=hasMetrics(packet.remaining)?TRANSPORT_STATUS.IN_TRANSIT:TRANSPORT_STATUS.EXPORTED;
    exports.push({...transfer,eventId:event.id});
  };

  for (let packetIndex = 0; packetIndex < transport.length; packetIndex++) {
    const packet = transport.get(packetIndex);
    for (const key of METRICS) {
      for (const group of ["initial", "remaining", "deposited", "exported"]) {
        if (!Number.isFinite(packet[group][key]) || packet[group][key] < 0) {
          throw new RangeError(`stock de transport ${group}.${key} invalide`);
        }
      }
      const groups=[packet.remaining,packet.deposited,packet.exported];
      if (packet.initial[key] > 0 ? groups.every(r=>r[key]===0) : groups.some(r=>r[key]>0)) {
        throw new RangeError("classe de stock disparue ou créée dans le paquet");
      }
    }
    if (packet.remaining.solidVolume > packet.remaining.bulkVolume) {
      throw new RangeError("solide restant supérieur au volume apparent");
    }
    if (packet.status !== TRANSPORT_STATUS.IN_TRANSIT) {
      if (hasMetrics(packet.remaining)) throw new RangeError("paquet terminal avec remaining positif");
      continue;
    }
    if (!hasMetrics(packet.remaining)) {
      packet.status =
        hasMetrics(packet.exported)
          ? TRANSPORT_STATUS.EXPORTED
          : TRANSPORT_STATUS.DEPOSITED;
      continue;
    }

    packetsRouted++;
    let steps = 0;
    while (packet.status === TRANSPORT_STATUS.IN_TRANSIT) {
      if (!hasMetrics(packet.remaining)) {
        packet.status =
          hasMetrics(packet.exported)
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
          // Closed sink without spill path: no other receiver exists.
          closedSinkDeposits++;
          depositFraction(packet, packetIndex, cell, 1, null);
        }
        break;
      }

      // GRM-GEO-02A (D-25): a depression is a lake whose level is the filled
      // elevation. Its flat floor only has an epsilon slope, so its transport
      // capacity is not physical. Settle at most the room left below the lake
      // level, then pass the rest along the lake towards its spill point.
      if (hydrology.depressionMask?.[cell]) {
        lakeSteps++;
        const room = hydrology.filled[cell] - geology.surface[cell];
        const bulk = packet.remaining.bulkVolume;
        if (room > 0 && bulk > 0) {
          const fraction = Math.min(1, (room * hydrology.cellArea) / bulk);
          depositFraction(packet, packetIndex, cell, fraction, {
            capacity: 0,
            energy: 0,
            slope: slopeToReceiver(cell, receiver, hydrology),
            discharge: hydrology.discharge[cell],
          });
        }
        if (packet.status === TRANSPORT_STATUS.IN_TRANSIT) {
          packet.currentCell = receiver;
        }
        continue;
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

      if (!(load > TOLERANCE.volume) && packet.remaining.bulkVolume > 0) {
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
      // Existing transport/deposition calibration; these decisions retain all
      // stocks and never define whether material exists.
      const potentialBulk = packet.remaining.bulkVolume * fraction;
      if (potentialBulk <= TOLERANCE.volume && hasNonBulkMaterial(packet)) fraction = 1;

      // GRM-GEO-02A (D-25): the slope is frozen during a period, so an
      // over-capacity cell would keep aggrading without feedback. Like
      // erosion (maxDepthPerPeriod), aggradation is bounded per period; the
      // excess bypasses the saturated cell downstream.
      let bypass = false;
      if (fraction > 0) {
        const room = config.maxDepositPerPeriod - periodDeposit[cell];
        const bulk = packet.remaining.bulkVolume;
        const roomFraction =
          room > 0 && bulk > 0 ? Math.min(1, (room * hydrology.cellArea) / bulk) : 0;
        if (roomFraction < fraction) {
          fraction = roomFraction;
          bypass = true;
          aggradationBypasses++;
        }
      }

      if (bypass) {
        if (fraction > 0) depositFraction(packet, packetIndex, cell, fraction, info);
        usedCapacity[key] += Math.min(available, packet.remaining.solidVolume);
      } else if (fraction > 0) {
        const committed = depositFraction(packet, packetIndex, cell, fraction, info);
        // A failed/rounded partial deposit must not send an over-capacity
        // remainder downstream. Keep the packet accessible at this cell.
        if (!committed || packet.remaining.solidVolume > available + TOLERANCE.volume) break;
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
      lakeSteps,
      closedSinkDeposits,
      aggradationBypasses,
      deposited: { ...totals.deposited },
      exported: { ...totals.exported },
      inTransit: { ...totals.remaining },
      surfaceChanged,
    },
    surfaceChanged,
  };
}

function capacityAtCell({ hydrology, cell, grainClass, config }) {
  const properties =
    TRANSPORT_PROPERTIES[grainClass] ?? TRANSPORT_PROPERTIES[GRAIN_CLASS.MIXED];
  const receiver = hydrology.down[cell];
  const discharge = requireStock(hydrology.discharge[cell], "débit");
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
  requireStock(energy, "énergie de transport");
  const capacity = energy > 0
    ? properties.capacityScale *
      config.referenceThickness *
      hydrology.cellArea *
      energy
    : 0;

  requireStock(capacity, "capacité de transport");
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

export function normalizeOptions(options, hydrology = {cellArea: 1, cellCount: 1}) {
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
  validateFinite(config.maxDepositPerPeriod, "maxDepositPerPeriod", Number.MIN_VALUE, Infinity);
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

function hasMetrics(metrics) {
  return (
    metrics.bulkVolume > 0 ||
    metrics.solidVolume > 0 ||
    metrics.mass > 0 ||
    metrics.goldFine > 0 ||
    metrics.goldCoarse > 0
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
