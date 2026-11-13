import { requireMaterial, checkNumericTotals, requireStock } from "./numericValidation.js";
import {
  EROSION_MECHANISM,
  GRAIN_CLASS,
  MATERIAL,
  TOLERANCE,
} from "./constants.js";

const DEFAULT_INITIAL_CAPACITY = 1024;
const UINT32_MAX = 0xffffffff;
const UINT8_MAX = 0xff;

export class SedimentLedger {
  constructor({ initialCapacity = DEFAULT_INITIAL_CAPACITY, allowBedrockGold = false } = {}) {
    if (!Number.isInteger(initialCapacity) || initialCapacity < 1) {
      throw new RangeError("initialCapacity doit être un entier >= 1");
    }

    this.count = 0;
    this.capacity = 0;
    this.allowBedrockGold = allowBedrockGold === true;
    this.eventId = new Uint32Array(0);
    this.period = new Uint32Array(0);
    this.cell = new Uint32Array(0);
    this.origin = new Uint8Array(0);
    this.process = new Uint8Array(0);
    this.litho = new Uint8Array(0);
    this.grainClass = new Uint8Array(0);
    this.mechanism = new Uint8Array(0);
    this.partial = new Uint8Array(0);
    this.bulkVolume = new Float64Array(0);
    this.solidVolume = new Float64Array(0);
    this.mass = new Float64Array(0);
    this.goldFine = new Float64Array(0);
    this.goldCoarse = new Float64Array(0);

    this._grow(initialCapacity);
  }

  get length() {
    return this.count;
  }

  push(record) {
    validateRecord(record);
    if (this.count >= this.capacity) this._grow(this.count + 1);

    const index = this.count++;
    this.eventId[index] = record.eventId;
    this.period[index] = record.period;
    this.cell[index] = record.cell;
    this.origin[index] = record.origin;
    this.process[index] = record.process;
    this.litho[index] = record.litho;
    this.grainClass[index] = record.grainClass;
    this.mechanism[index] = record.mechanism;
    this.partial[index] = record.partial ? 1 : 0;
    this.bulkVolume[index] = record.bulkVolume;
    this.solidVolume[index] = record.solidVolume;
    this.mass[index] = record.mass;
    this.goldFine[index] = record.goldFine;
    this.goldCoarse[index] = record.goldCoarse;

    return this.record(index);
  }

  addGold(index, { goldFine = 0, goldCoarse = 0 } = {}) {
    if (!Number.isInteger(index) || index < 0 || index >= this.count) {
      throw new RangeError(`index de sédiment invalide: ${index}`);
    }
    validateFinite(goldFine, "goldFine", 0, Infinity);
    validateFinite(goldCoarse, "goldCoarse", 0, Infinity);
    const fine = requireStock(this.goldFine[index] + goldFine, "or fin résultant");
    const coarse = requireStock(this.goldCoarse[index] + goldCoarse, "or grossier résultant");
    this.goldFine[index] = fine;
    this.goldCoarse[index] = coarse;
    return this.record(index);
  }

  record(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.count) {
      throw new RangeError(`index de sédiment invalide: ${index}`);
    }
    return {
      eventId: this.eventId[index],
      period: this.period[index],
      cell: this.cell[index],
      origin: this.origin[index],
      process: this.process[index],
      litho: this.litho[index],
      grainClass: this.grainClass[index],
      mechanism: this.mechanism[index],
      partial: this.partial[index] !== 0,
      bulkVolume: this.bulkVolume[index],
      solidVolume: this.solidVolume[index],
      mass: this.mass[index],
      goldFine: this.goldFine[index],
      goldCoarse: this.goldCoarse[index],
    };
  }

  forEach(callback) {
    if (typeof callback !== "function") {
      throw new TypeError("callback doit être une fonction");
    }
    for (let index = 0; index < this.count; index++) {
      callback(this.record(index), index);
    }
  }

  byEvent(eventId) {
    validateUint32(eventId, "eventId");
    const records = [];
    for (let index = 0; index < this.count; index++) {
      if (this.eventId[index] === eventId) records.push(this.record(index));
    }
    return records;
  }

  byCell(cell) {
    validateUint32(cell, "cell");
    const records = [];
    for (let index = 0; index < this.count; index++) {
      if (this.cell[index] === cell) records.push(this.record(index));
    }
    return records;
  }

  totals() {
    const byOrigin = new Map();
    const byGrainClass = new Map();
    let bulkVolume = 0;
    let solidVolume = 0;
    let mass = 0;
    let goldFine = 0;
    let goldCoarse = 0;

    for (let index = 0; index < this.count; index++) {
      const bulk = this.bulkVolume[index];
      const solid = this.solidVolume[index];
      const recordMass = this.mass[index];
      bulkVolume += bulk;
      solidVolume += solid;
      mass += recordMass;
      goldFine += this.goldFine[index];
      goldCoarse += this.goldCoarse[index];

      const origin = this.origin[index];
      const originEntry = byOrigin.get(origin) ?? emptyTotals(origin);
      addTotals(originEntry, bulk, solid, recordMass, this.goldFine[index], this.goldCoarse[index]);
      byOrigin.set(origin, originEntry);

      const grain = this.grainClass[index];
      const grainEntry = byGrainClass.get(grain) ?? emptyTotals(grain);
      addTotals(grainEntry, bulk, solid, recordMass, this.goldFine[index], this.goldCoarse[index]);
      byGrainClass.set(grain, grainEntry);
    }

    return {
      count: this.count,
      bulkVolume,
      solidVolume,
      mass,
      goldFine,
      goldCoarse,
      byOrigin: Array.from(byOrigin.values()),
      byGrainClass: Array.from(byGrainClass.values()),
    };
  }

  snapshot() {
    const byEvent = new Map();
    for (let index = 0; index < this.count; index++) {
      const id = this.eventId[index];
      const entry = byEvent.get(id) ?? {
        eventId: id,
        period: this.period[index],
        count: 0,
        bulkVolume: 0,
        solidVolume: 0,
        mass: 0,
        goldFine: 0,
        goldCoarse: 0,
      };
      entry.count++;
      entry.bulkVolume += this.bulkVolume[index];
      entry.solidVolume += this.solidVolume[index];
      entry.mass += this.mass[index];
      entry.goldFine += this.goldFine[index];
      entry.goldCoarse += this.goldCoarse[index];
      byEvent.set(id, entry);
    }

    return {
      count: this.count,
      totals: this.totals(),
      byEvent: Array.from(byEvent.values()),
    };
  }

  validate() {
    const issues = [];
    for (let index = 0; index < this.count; index++) {
      const record = this.record(index);
      if (!Number.isFinite(record.bulkVolume) || record.bulkVolume < 0) {
        issues.push({ index, type: "bulkVolume", value: record.bulkVolume });
      }
      if (!Number.isFinite(record.solidVolume) || record.solidVolume < 0) {
        issues.push({ index, type: "solidVolume", value: record.solidVolume });
      }
      if (
        Number.isFinite(record.bulkVolume) &&
        Number.isFinite(record.solidVolume) &&
        record.solidVolume > record.bulkVolume + TOLERANCE.volume
      ) {
        issues.push({
          index,
          type: "solidAboveBulk",
          solidVolume: record.solidVolume,
          bulkVolume: record.bulkVolume,
        });
      }
      if (!Number.isFinite(record.mass) || record.mass < 0) {
        issues.push({ index, type: "mass", value: record.mass });
      }
      if (!Number.isFinite(record.goldFine) || record.goldFine < 0) {
        issues.push({ index, type: "goldFine", value: record.goldFine });
      }
      if (!Number.isFinite(record.goldCoarse) || record.goldCoarse < 0) {
        issues.push({ index, type: "goldCoarse", value: record.goldCoarse });
      }
      if (
        !this.allowBedrockGold &&
        record.origin === MATERIAL.BEDROCK &&
        (record.goldFine > TOLERANCE.gold || record.goldCoarse > TOLERANCE.gold)
      ) {
        issues.push({ index, type: "bedrockGold", cell: record.cell });
      }
    }
    const totals = this.totals();
    checkNumericTotals(totals, issues, "totals");
    return { ok: issues.length === 0, issues, totals };
  }

  _grow(required) {
    let newCapacity = this.capacity || 1;
    while (newCapacity < required) newCapacity *= 2;
    if (newCapacity === this.capacity) return;

    this.eventId = growArray(this.eventId, Uint32Array, newCapacity);
    this.period = growArray(this.period, Uint32Array, newCapacity);
    this.cell = growArray(this.cell, Uint32Array, newCapacity);
    this.origin = growArray(this.origin, Uint8Array, newCapacity);
    this.process = growArray(this.process, Uint8Array, newCapacity);
    this.litho = growArray(this.litho, Uint8Array, newCapacity);
    this.grainClass = growArray(this.grainClass, Uint8Array, newCapacity);
    this.mechanism = growArray(this.mechanism, Uint8Array, newCapacity);
    this.partial = growArray(this.partial, Uint8Array, newCapacity);
    this.bulkVolume = growArray(this.bulkVolume, Float64Array, newCapacity);
    this.solidVolume = growArray(this.solidVolume, Float64Array, newCapacity);
    this.mass = growArray(this.mass, Float64Array, newCapacity);
    this.goldFine = growArray(this.goldFine, Float64Array, newCapacity);
    this.goldCoarse = growArray(this.goldCoarse, Float64Array, newCapacity);
    this.capacity = newCapacity;
  }
}

function emptyTotals(key) {
  return {
    key,
    count: 0,
    bulkVolume: 0,
    solidVolume: 0,
    mass: 0,
    goldFine: 0,
    goldCoarse: 0,
  };
}

function addTotals(target, bulk, solid, mass, goldFine, goldCoarse) {
  target.count++;
  target.bulkVolume += bulk;
  target.solidVolume += solid;
  target.mass += mass;
  target.goldFine += goldFine;
  target.goldCoarse += goldCoarse;
}

function validateRecord(record) {
  if (!record || typeof record !== "object") {
    throw new TypeError("sédiment invalide");
  }
  validateUint32(record.eventId, "eventId");
  validateUint32(record.period, "period");
  validateUint32(record.cell, "cell");
  validateUint8(record.origin, "origin");
  validateUint8(record.process, "process");
  validateUint8(record.litho, "litho");
  requireMaterial(record.process, record.litho);
  validateUint8(record.grainClass, "grainClass");
  validateUint8(record.mechanism, "mechanism");
  validateFinite(record.bulkVolume, "bulkVolume", 0, Infinity);
  validateFinite(record.solidVolume, "solidVolume", 0, Infinity);
  validateFinite(record.mass, "mass", 0, Infinity);
  validateFinite(record.goldFine, "goldFine", 0, Infinity);
  validateFinite(record.goldCoarse, "goldCoarse", 0, Infinity);
  if (record.solidVolume > record.bulkVolume || (record.bulkVolume === 0 &&
      [record.solidVolume,record.mass,record.goldFine,record.goldCoarse].some(v=>v>0))) {
    throw new RangeError("sédiment source sans support ou solide excessif");
  }
  if (record.origin !== MATERIAL.SEDIMENT && record.origin !== MATERIAL.BEDROCK) {
    throw new RangeError("origin doit être sédiment ou roche mère");
  }
  if (record.grainClass > GRAIN_CLASS.MIXED) {
    throw new RangeError("grainClass invalide");
  }
  if (record.mechanism !== EROSION_MECHANISM.VERTICAL && record.mechanism !== EROSION_MECHANISM.LATERAL) {
    throw new RangeError("mechanism invalide");
  }
}

function growArray(oldArray, Constructor, capacity) {
  const next = new Constructor(capacity);
  next.set(oldArray);
  return next;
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

function validateFinite(value, name, min, max) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`${name} doit être un nombre fini dans [${min}, ${max}]`);
  }
}
