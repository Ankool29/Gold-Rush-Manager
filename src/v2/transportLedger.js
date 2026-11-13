import { requireMaterial, checkNumericTotals } from "./numericValidation.js";
import {
  GRAIN_CLASS,
  MATERIAL,
  TOLERANCE,
  TRANSPORT_MODE,
  TRANSPORT_PROPERTIES,
  TRANSPORT_STATUS,
} from "./constants.js";

const UINT32_MAX = 0xffffffff;
const UINT8_MAX = 0xff;
const METRICS = ["bulkVolume", "solidVolume", "mass", "goldFine", "goldCoarse"];

export class SedimentTransportLedger {
  constructor({ allowBedrockGold = false } = {}) {
    this.packets = [];
    this.allowBedrockGold = allowBedrockGold === true;
  }

  get length() {
    return this.packets.length;
  }

  push(packet) {
    const record = normalizePacket(packet);
    validatePacket(record);
    this.packets.push(record);
    return record;
  }

  get(index) {
    this._validateIndex(index);
    return this.packets[index];
  }

  record(index) {
    this._validateIndex(index);
    return clonePacket(this.packets[index]);
  }

  forEach(callback) {
    if (typeof callback !== "function") {
      throw new TypeError("callback doit être une fonction");
    }
    for (let index = 0; index < this.packets.length; index++) {
      callback(clonePacket(this.packets[index]), index);
    }
  }

  forEachMutable(callback) {
    if (typeof callback !== "function") {
      throw new TypeError("callback doit être une fonction");
    }
    for (let index = 0; index < this.packets.length; index++) {
      callback(this.packets[index], index);
    }
  }

  getInTransit() {
    const records = [];
    for (let index = 0; index < this.packets.length; index++) {
      if (this.packets[index].status === TRANSPORT_STATUS.IN_TRANSIT) {
        records.push(clonePacket(this.packets[index]));
      }
    }
    return records;
  }

  totals() {
    const result = {
      count: this.packets.length,
      inTransitCount: 0,
      depositedCount: 0,
      exportedCount: 0,
      initial: zeroMetrics(),
      remaining: zeroMetrics(),
      deposited: zeroMetrics(),
      exported: zeroMetrics(),
      byGrainClass: [],
      byOrigin: [],
    };
    const grains = new Map();
    const origins = new Map();

    for (const packet of this.packets) {
      if (packet.status === TRANSPORT_STATUS.IN_TRANSIT) result.inTransitCount++;
      else if (packet.status === TRANSPORT_STATUS.DEPOSITED) result.depositedCount++;
      else if (packet.status === TRANSPORT_STATUS.EXPORTED) result.exportedCount++;

      addMetrics(result.initial, packet.initial);
      addMetrics(result.remaining, packet.remaining);
      addMetrics(result.deposited, packet.deposited);
      addMetrics(result.exported, packet.exported);

      const grain = grains.get(packet.grainClass) ?? bucket(packet.grainClass);
      addMetrics(grain.initial, packet.initial);
      addMetrics(grain.remaining, packet.remaining);
      addMetrics(grain.deposited, packet.deposited);
      addMetrics(grain.exported, packet.exported);
      grain.count++;
      grains.set(packet.grainClass, grain);

      const origin = origins.get(packet.origin) ?? bucket(packet.origin);
      addMetrics(origin.initial, packet.initial);
      addMetrics(origin.remaining, packet.remaining);
      addMetrics(origin.deposited, packet.deposited);
      addMetrics(origin.exported, packet.exported);
      origin.count++;
      origins.set(packet.origin, origin);
    }

    result.byGrainClass = Array.from(grains.values()).sort((a, b) => a.key - b.key);
    result.byOrigin = Array.from(origins.values()).sort((a, b) => a.key - b.key);
    return result;
  }

  validate() {
    const issues = [];
    for (let index = 0; index < this.packets.length; index++) {
      const packet = this.packets[index];
      try {
        validatePacket(packet);
      } catch (error) {
        issues.push({ index, type: "invalidPacket", message: String(error) });
        continue;
      }

      for (const metric of METRICS) {
        const tolerance = metricTolerance(metric);
        const balance =
          packet.remaining[metric] +
          packet.deposited[metric] +
          packet.exported[metric];
        if (Math.abs(packet.initial[metric] - balance) > tolerance) {
          issues.push({
            index,
            type: "conservation",
            metric,
            initial: packet.initial[metric],
            balance,
          });
        }
      }

      if (
        !this.allowBedrockGold &&
        packet.origin === MATERIAL.BEDROCK &&
        (packet.initial.goldFine > TOLERANCE.gold ||
          packet.initial.goldCoarse > TOLERANCE.gold)
      ) {
        issues.push({ index, type: "bedrockGold" });
      }
    }

    const totals = this.totals();
    checkNumericTotals(totals, issues, "totals");
    return { ok: issues.length === 0, issues, totals };
  }

  snapshot() {
    return {
      count: this.packets.length,
      totals: this.totals(),
      packets: this.packets.map(clonePacket),
    };
  }

  _validateIndex(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.packets.length) {
      throw new RangeError(`index de paquet invalide: ${index}`);
    }
  }
}

export function createTransportPacket(record) {
  return normalizePacket(record);
}

function normalizePacket(packet) {
  if (!packet || typeof packet !== "object") {
    throw new TypeError("paquet de sédiment invalide");
  }
  const grainClass = packet.grainClass;
  const properties = TRANSPORT_PROPERTIES[grainClass];
  const initial = normalizeMetrics(packet.initial ?? packet);
  const remaining = packet.remaining == null
    ? normalizeMetrics(initial)
    : normalizeMetrics(packet.remaining);
  const deposited = normalizeMetrics(packet.deposited ?? {});
  const exported = normalizeMetrics(packet.exported ?? {});
  if (initial.solidVolume > initial.bulkVolume ||
      (!(initial.bulkVolume > 0) && hasMetrics(initial))) {
    throw new RangeError("paquet initial incohérent : volume support absent ou solide excessif");
  }
  const status = packet.status ?? deriveStatus(remaining, deposited, exported);

  return {
    sourceEventId: packet.sourceEventId,
    sourcePeriod: packet.sourcePeriod,
    sourceCell: packet.sourceCell,
    currentCell: packet.currentCell ?? packet.sourceCell,
    origin: packet.origin,
    process: packet.process,
    litho: packet.litho,
    grainClass,
    mechanism: packet.mechanism,
    partial: packet.partial === true || packet.partial === 1,
    transportMode:
      packet.transportMode ?? properties?.mode ?? TRANSPORT_MODE.NONE,
    status,
    depositEventId: packet.depositEventId ?? null,
    exportEventId: packet.exportEventId ?? null,
    depositCell: packet.depositCell ?? null,
    outletCell: packet.outletCell ?? null,
    depositEventIds: Array.isArray(packet.depositEventIds)
      ? packet.depositEventIds.slice()
      : [],
    depositCells: Array.isArray(packet.depositCells)
      ? packet.depositCells.slice()
      : [],
    initial,
    remaining,
    deposited,
    exported,
  };
}

function normalizeMetrics(source) {
  const metrics = {};
  for (const metric of METRICS) {
    const value = source[metric] ?? 0;
    metrics[metric] = Number.isFinite(value) ? value : Number.NaN;
  }
  return metrics;
}

function deriveStatus(remaining, deposited, exported) {
  if (hasMetrics(remaining)) return TRANSPORT_STATUS.IN_TRANSIT;
  if (hasMetrics(exported)) return TRANSPORT_STATUS.EXPORTED;
  return TRANSPORT_STATUS.DEPOSITED;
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

function validatePacket(packet) {
  validateUint32(packet.sourceEventId, "sourceEventId");
  validateUint32(packet.sourcePeriod, "sourcePeriod");
  validateUint32(packet.sourceCell, "sourceCell");
  validateUint32(packet.currentCell, "currentCell");
  validateUint8(packet.origin, "origin");
  validateUint8(packet.process, "process");
  validateUint8(packet.litho, "litho");
  requireMaterial(packet.process, packet.litho);
  validateUint8(packet.grainClass, "grainClass");
  validateUint8(packet.mechanism, "mechanism");
  validateUint8(packet.transportMode, "transportMode");
  validateUint8(packet.status, "status");
  if (packet.origin !== MATERIAL.SEDIMENT && packet.origin !== MATERIAL.BEDROCK) {
    throw new RangeError("origin doit être sédiment ou roche mère");
  }
  if (packet.grainClass > GRAIN_CLASS.MIXED) {
    throw new RangeError("grainClass invalide");
  }
  if (packet.transportMode > TRANSPORT_MODE.NONE) {
    throw new RangeError("transportMode invalide");
  }
  if (packet.status > TRANSPORT_STATUS.EXPORTED) {
    throw new RangeError("status invalide");
  }
  if (hasMetrics(packet.remaining) && packet.status !== TRANSPORT_STATUS.IN_TRANSIT) {
    throw new RangeError("statut terminal incompatible avec remaining positif");
  }
  for (const group of ["initial", "remaining", "deposited", "exported"]) {
    for (const metric of METRICS) {
      const value = packet[group][metric];
      if (!Number.isFinite(value) || value < 0) {
        throw new RangeError(`${group}.${metric} doit être un nombre fini >= 0`);
      }
    }
    if (
      packet[group].solidVolume >
      packet[group].bulkVolume + TOLERANCE.volume
    ) {
      throw new RangeError(`${group}.solidVolume dépasse bulkVolume`);
    }
  }
  for (const field of ["depositEventId", "exportEventId"]) {
    if (packet[field] != null) validateUint32(packet[field], field);
  }
  for (const field of ["depositCell", "outletCell"]) {
    if (packet[field] != null) validateUint32(packet[field], field);
  }
  for (const field of ["depositEventIds", "depositCells"]) {
    if (!Array.isArray(packet[field])) {
      throw new TypeError(`${field} doit être un tableau`);
    }
    for (const value of packet[field]) validateUint32(value, field);
  }
}

function bucket(key) {
  return {
    key,
    count: 0,
    initial: zeroMetrics(),
    remaining: zeroMetrics(),
    deposited: zeroMetrics(),
    exported: zeroMetrics(),
  };
}

function zeroMetrics() {
  return {
    bulkVolume: 0,
    solidVolume: 0,
    mass: 0,
    goldFine: 0,
    goldCoarse: 0,
  };
}

function addMetrics(target, source) {
  for (const metric of METRICS) target[metric] += source[metric];
}

function metricTolerance(metric) {
  if (metric === "mass") return TOLERANCE.mass;
  if (metric === "goldFine" || metric === "goldCoarse") return TOLERANCE.gold;
  return TOLERANCE.volume;
}

function clonePacket(packet) {
  return {
    ...packet,
    depositEventIds: packet.depositEventIds.slice(),
    depositCells: packet.depositCells.slice(),
    initial: { ...packet.initial },
    remaining: { ...packet.remaining },
    deposited: { ...packet.deposited },
    exported: { ...packet.exported },
  };
}

function validateUint32(value, name) {
  if (!Number.isInteger(value) || value < 0 || value > UINT32_MAX) {
    throw new RangeError(`${name} doit être un entier uint32`);
  }
}

function validateUint8(value, name) {
  if (!Number.isInteger(value) || value < 0 || value > UINT8_MAX) {
    throw new RangeError(`${name} doit être un entier uint8`);
  }
}
