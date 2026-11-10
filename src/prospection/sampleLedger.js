import { TOLERANCE } from "../v2/constants.js";

const UINT32_MAX = 0xffffffff;

export class SampleLedger {
  constructor() {
    this.records = [];
    this.byId = new Map();
    this.nextId = 0;
  }

  get length() {
    return this.records.length;
  }

  addSample(sample) {
    if (!sample || typeof sample !== "object") {
      throw new TypeError("prélèvement invalide");
    }
    const id = sample.id ?? this.nextId;
    validateUint32(id, "id");
    if (this.byId.has(id)) {
      throw new RangeError(`prélèvement déjà enregistré: ${id}`);
    }
    const record = cloneSample({ ...sample, id, pan: null });
    validateSample(record);
    this.records.push(record);
    this.byId.set(id, record);
    if (id >= this.nextId) this.nextId = id + 1;
    return cloneSample(record);
  }

  recordPan(sampleId, pan) {
    validateUint32(sampleId, "sampleId");
    const record = this.byId.get(sampleId);
    if (!record) {
      throw new RangeError(`prélèvement introuvable: ${sampleId}`);
    }
    if (record.pan) {
      throw new RangeError(`prélèvement déjà batté: ${sampleId}`);
    }
    const panRecord = clonePan(pan);
    validatePan(panRecord, record);
    record.pan = panRecord;
    return cloneSample(record);
  }

  get(sampleId) {
    validateUint32(sampleId, "sampleId");
    const record = this.byId.get(sampleId);
    return record ? cloneSample(record) : null;
  }

  byCell(cell) {
    validateUint32(cell, "cell");
    return this.records
      .filter((record) => record.cell === cell)
      .map(cloneSample);
  }

  forEach(callback) {
    if (typeof callback !== "function") {
      throw new TypeError("callback doit être une fonction");
    }
    for (const record of this.records) {
      callback(cloneSample(record), record.id);
    }
  }

  totals() {
    const totals = {
      count: this.records.length,
      processedCount: 0,
      extractedBulkVolume: 0,
      extractedSolidVolume: 0,
      extractedMass: 0,
      extractedGoldFine: 0,
      extractedGoldCoarse: 0,
      processedBulkVolume: 0,
      processedSolidVolume: 0,
      processedMass: 0,
      residueBulkVolume: 0,
      residueSolidVolume: 0,
      residueMass: 0,
      recoveredGoldFine: 0,
      recoveredGoldCoarse: 0,
      lostGoldFine: 0,
      lostGoldCoarse: 0,
      unprocessedGoldFine: 0,
      unprocessedGoldCoarse: 0,
    };

    for (const record of this.records) {
      totals.extractedBulkVolume += record.bulkVolume;
      totals.extractedSolidVolume += record.solidVolume;
      totals.extractedMass += record.mass;
      totals.extractedGoldFine += record.goldFine;
      totals.extractedGoldCoarse += record.goldCoarse;
      if (record.pan) {
        totals.processedCount++;
        totals.processedBulkVolume += record.bulkVolume;
        totals.processedSolidVolume += record.solidVolume;
        totals.processedMass += record.mass;
        totals.residueBulkVolume += record.bulkVolume;
        totals.residueSolidVolume += record.solidVolume;
        totals.residueMass += record.mass;
        totals.recoveredGoldFine += record.pan.recoveredFine;
        totals.recoveredGoldCoarse += record.pan.recoveredCoarse;
        totals.lostGoldFine += record.pan.lostFine;
        totals.lostGoldCoarse += record.pan.lostCoarse;
      } else {
        totals.unprocessedGoldFine += record.goldFine;
        totals.unprocessedGoldCoarse += record.goldCoarse;
      }
    }

    return totals;
  }

  snapshot() {
    return {
      count: this.records.length,
      totals: this.totals(),
      samples: this.records.map(cloneSample),
    };
  }

  validate() {
    const issues = [];
    for (const record of this.records) {
      try {
        validateSample(record);
      } catch (error) {
        issues.push({
          id: record.id,
          type: "sample",
          error: String(error?.message ?? error),
        });
      }
      if (record.pan) {
        try {
          validatePan(record.pan, record);
        } catch (error) {
          issues.push({
            id: record.id,
            type: "pan",
            error: String(error?.message ?? error),
          });
        }
      }
      if (
        record.solidVolume >
        record.bulkVolume + TOLERANCE.volume
      ) {
        issues.push({
          id: record.id,
          type: "solidAboveBulk",
          solidVolume: record.solidVolume,
          bulkVolume: record.bulkVolume,
        });
      }
    }
    const totals = this.totals();
    if (totals.unprocessedGoldFine < -TOLERANCE.gold) {
      issues.push({ type: "unprocessedGoldFine", value: totals.unprocessedGoldFine });
    }
    if (totals.unprocessedGoldCoarse < -TOLERANCE.gold) {
      issues.push({
        type: "unprocessedGoldCoarse",
        value: totals.unprocessedGoldCoarse,
      });
    }
    return { ok: issues.length === 0, issues, totals };
  }
}

function validateSample(record) {
  validateUint32(record.id, "id");
  validateUint32(record.eventId, "eventId");
  validateUint32(record.cell, "cell");
  validateUint32(record.period, "period");
  for (const key of [
    "volume",
    "sampleArea",
    "depth",
    "sampleFraction",
    "bulkVolume",
    "solidVolume",
    "mass",
    "goldFine",
    "goldCoarse",
  ]) {
    validateFinite(record[key], key, 0, Infinity);
  }
  if (!(record.volume > 0)) {
    throw new RangeError("volume doit être > 0");
  }
  if (!(record.sampleArea > 0)) {
    throw new RangeError("sampleArea doit être > 0");
  }
  if (
    Math.abs(record.bulkVolume - record.volume) >
    Math.max(TOLERANCE.volume, record.volume * 1e-6)
  ) {
    throw new RangeError("bulkVolume incohérent avec volume");
  }
  if (!Array.isArray(record.strata)) {
    throw new TypeError("strata doit être un tableau");
  }
  for (const stratum of record.strata) {
    validateFinite(stratum.thickness, "stratum.thickness", 0, Infinity);
    validateFinite(stratum.goldFine, "stratum.goldFine", 0, Infinity);
    validateFinite(stratum.goldCoarse, "stratum.goldCoarse", 0, Infinity);
  }
  if (record.pan) validatePan(record.pan, record);
}

function validatePan(pan, sample) {
  if (!pan || typeof pan !== "object") {
    throw new TypeError("résultat de battée invalide");
  }
  for (const key of [
    "observedFine",
    "observedCoarse",
    "recoveredFine",
    "recoveredCoarse",
    "lostFine",
    "lostCoarse",
  ]) {
    validateFinite(pan[key], key, 0, Infinity);
  }
  if (!Number.isFinite(pan.sampleVolume) || pan.sampleVolume <= 0) {
    throw new RangeError("sampleVolume de battée invalide");
  }
  if (
    Math.abs(pan.sampleVolume - sample.volume) >
    Math.max(TOLERANCE.volume, sample.volume * 1e-6)
  ) {
    throw new RangeError("sampleVolume de battée incohérent");
  }
  if (
    Math.abs(
      pan.recoveredFine + pan.lostFine - sample.goldFine
    ) > Math.max(TOLERANCE.gold, sample.goldFine * 1e-6)
  ) {
    throw new RangeError("bilan d'or fin de battée incohérent");
  }
  if (
    Math.abs(
      pan.recoveredCoarse + pan.lostCoarse - sample.goldCoarse
    ) > Math.max(TOLERANCE.gold, sample.goldCoarse * 1e-6)
  ) {
    throw new RangeError("bilan d'or grossier de battée incohérent");
  }
  if (pan.observedFine > pan.recoveredFine + TOLERANCE.gold) {
    throw new RangeError("or fin observé supérieur à l'or récupéré");
  }
  if (pan.observedCoarse > pan.recoveredCoarse + TOLERANCE.gold) {
    throw new RangeError("or grossier observé supérieur à l'or récupéré");
  }
}

function cloneSample(sample) {
  return {
    ...sample,
    strata: (sample.strata ?? []).map((stratum) => ({ ...stratum })),
    conditions: sample.conditions ? { ...sample.conditions } : null,
    pan: sample.pan ? clonePan(sample.pan) : null,
  };
}

function clonePan(pan) {
  return {
    ...pan,
    conditions: pan.conditions ? { ...pan.conditions } : null,
    fine: pan.fine ? { ...pan.fine } : undefined,
    coarse: pan.coarse ? { ...pan.coarse } : undefined,
  };
}

function validateUint32(value, name) {
  if (!Number.isInteger(value) || value < 0 || value > UINT32_MAX) {
    throw new RangeError(`${name} doit être un entier uint32`);
  }
}

function validateFinite(value, name, min, max) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`${name} doit être un nombre fini dans [${min}, ${max}]`);
  }
}
