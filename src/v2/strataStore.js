import { checkNumericTotals, requireStock, requireGrid } from "./numericValidation.js";
import { MATERIAL_PROPERTIES, TOLERANCE, PROCESS, LITHO } from "./constants.js";

const DEFAULT_INITIAL_CAPACITY = 1024;
const UINT32_MAX = 0xffffffff;
const UINT8_MAX = 0xff;

export class StrataStore {
  constructor({ size, cellMeters = 1, initialCapacity = DEFAULT_INITIAL_CAPACITY } = {}) {
    requireGrid(size, cellMeters);
    if (!Number.isInteger(size) || size <= 0) {
      throw new RangeError("size doit être un entier positif");
    }
    if (!Number.isFinite(cellMeters) || cellMeters <= 0) {
      throw new RangeError("cellMeters doit être un nombre fini > 0");
    }
    if (!Number.isInteger(initialCapacity) || initialCapacity < 1) {
      throw new RangeError("initialCapacity doit être un entier >= 1");
    }

    this.size = size;
    this.cellCount = size * size;
    this.cellMeters = cellMeters;
    this.cellArea = cellMeters * cellMeters;
    this.capacity = 0;
    this.count = 0;
    this.freeTop = -1;
    this.top = new Int32Array(this.cellCount).fill(-1);

    this.eventId = new Uint32Array(0);
    this.period = new Uint32Array(0);
    this.process = new Uint8Array(0);
    this.litho = new Uint8Array(0);
    this.thickness = new Float64Array(0);
    this.porosity = new Float32Array(0);
    this.goldFine = new Float64Array(0);
    this.goldCoarse = new Float64Array(0);
    this.next = new Int32Array(0);

    this._grow(initialCapacity);
  }

  push(cell, stratum) {
    this._validateCell(cell);
    this._validateStratum(stratum);

    const top = this.top[cell];
    if (top >= 0 && stratum.period < this.period[top]) {
      throw new RangeError(
        `période ${stratum.period} antérieure à la période ${this.period[top]} de la strate sommitale`
      );
    }

    const index = this._alloc();
    this.eventId[index] = stratum.eventId;
    this.period[index] = stratum.period;
    this.process[index] = stratum.process;
    this.litho[index] = stratum.litho;
    this.thickness[index] = stratum.thickness;
    this.porosity[index] = stratum.porosity;
    this.goldFine[index] = stratum.goldFine;
    this.goldCoarse[index] = stratum.goldCoarse;
    this.next[index] = top;
    this.top[cell] = index;

    return this._record(index);
  }

  peek(cell) {
    this._validateCell(cell);
    const index = this.top[cell];
    return index >= 0 ? this._record(index) : null;
  }

  pop(cell) {
    this._validateCell(cell);
    const index = this.top[cell];
    if (index < 0) return null;
    const record = this._record(index);
    this.top[cell] = this.next[index];
    this._free(index);
    return record;
  }

  column(cell) {
    this._validateCell(cell);
    const indices = [];
    for (let index = this.top[cell]; index >= 0; index = this.next[index]) {
      indices.push(index);
    }
    indices.reverse();

    const strata = [];
    let offset = 0;
    for (let position = 0; position < indices.length; position++) {
      const index = indices[position];
      const thickness = this.thickness[index];
      strata.push({
        ...this._record(index),
        position,
        bottomOffset: offset,
        topOffset: offset + thickness,
      });
      offset += thickness;
    }
    return strata;
  }

  totalThickness(cell) {
    this._validateCell(cell);
    let total = 0;
    for (let index = this.top[cell]; index >= 0; index = this.next[index]) {
      total += this.thickness[index];
    }
    return total;
  }

  totalGold(cell) {
    this._validateCell(cell);
    let fine = 0;
    let coarse = 0;
    for (let index = this.top[cell]; index >= 0; index = this.next[index]) {
      fine += this.goldFine[index];
      coarse += this.goldCoarse[index];
    }
    return { fine, coarse };
  }

  adjustGold(cell, eventId, deltaFine = 0, deltaCoarse = 0) {
    this._validateCell(cell);
    validateUint32(eventId, "eventId");
    validateFinite(deltaFine, "deltaFine", -Infinity, Infinity);
    validateFinite(deltaCoarse, "deltaCoarse", -Infinity, Infinity);
    for (let index = this.top[cell]; index >= 0; index = this.next[index]) {
      if (this.eventId[index] !== eventId) continue;
      const nextFine = this.goldFine[index] + deltaFine;
      const nextCoarse = this.goldCoarse[index] + deltaCoarse;
      requireStock(nextFine, "stock fin résultant");
      requireStock(nextCoarse, "stock grossier résultant");
      if (this.thickness[index] === 0 && (nextFine > 0 || nextCoarse > 0)) {
        throw new RangeError("or positif sans épaisseur");
      }
      if (nextFine < -TOLERANCE.gold || nextCoarse < -TOLERANCE.gold) {
        throw new RangeError("retrait d'or supérieur au stock de la strate");
      }
      this.goldFine[index] = Math.max(0, nextFine);
      this.goldCoarse[index] = Math.max(0, nextCoarse);
      return this._record(index);
    }
    throw new RangeError(`strate introuvable pour l'événement ${eventId}`);
  }

  stratumCount(cell) {
    this._validateCell(cell);
    let count = 0;
    for (let index = this.top[cell]; index >= 0; index = this.next[index]) count++;
    return count;
  }

  erode(cell, amount) {
    this._validateCell(cell);
    if (!Number.isFinite(amount) || amount < 0) {
      throw new RangeError("amount doit être un nombre fini >= 0");
    }

    let remaining = amount;
    let removedThickness = 0;
    let removedGoldFine = 0;
    let removedGoldCoarse = 0;
    let removedSolidVolume = 0;
    let fullyRemovedCount = 0;
    const removedStrata = [];

    let index = this.top[cell];
    while (remaining > TOLERANCE.thickness && index >= 0) {
      const next = this.next[index];
      const thickness = this.thickness[index];

      if (
        thickness <= 0 &&
        this.goldFine[index] <= 0 &&
        this.goldCoarse[index] <= 0
      ) {
        this.top[cell] = next;
        this._free(index);
        index = next;
        continue;
      }

      const porosity = this.porosity[index];
      const take = Math.min(remaining, thickness);

      // A zero-thickness historical record carrying gold is not material that
      // can be excavated. Keep it rather than silently removing its gold.
      if (!(thickness > 0)) break;

      if (take >= thickness) {
        const fine = this.goldFine[index];
        const coarse = this.goldCoarse[index];
        removedStrata.push({
          eventId: this.eventId[index],
          period: this.period[index],
          process: this.process[index],
          litho: this.litho[index],
          thickness,
          porosity,
          goldFine: fine,
          goldCoarse: coarse,
          partial: false,
        });
        removedThickness += thickness;
        removedGoldFine += fine;
        removedGoldCoarse += coarse;
        removedSolidVolume += thickness * this.cellArea * (1 - porosity);
        fullyRemovedCount++;
        this.top[cell] = next;
        this._free(index);
        remaining = Math.max(0, remaining - thickness);
        index = next;
      } else {
        const removed = this._removePartial(index, take);
        if (!(removed.thickness > 0)) break;
        const { goldFine: fine, goldCoarse: coarse } = removed;
        removedStrata.push({
          eventId: this.eventId[index],
          period: this.period[index],
          process: this.process[index],
          litho: this.litho[index],
          thickness: removed.thickness,
          porosity,
          goldFine: fine,
          goldCoarse: coarse,
          partial: true,
        });
        removedThickness += removed.thickness;
        removedGoldFine += fine;
        removedGoldCoarse += coarse;
        removedSolidVolume += removed.thickness * this.cellArea * (1 - porosity);
        remaining = Math.max(0, remaining - removed.thickness);
        break;
      }
    }

    return {
      requestedThickness: amount,
      removedThickness,
      removedGoldFine,
      removedGoldCoarse,
      removedBulkVolume: removedThickness * this.cellArea,
      removedSolidVolume,
      removedStrata,
      removedStratumCount: removedStrata.length,
      fullyRemovedCount,
      unmetThickness: remaining,
    };
  }

  extract(cell, { volume, sampleArea } = {}) {
    this._validateCell(cell);
    if (!Number.isFinite(volume) || volume <= 0) {
      throw new RangeError("volume doit être un nombre fini > 0");
    }
    if (!Number.isFinite(sampleArea) || sampleArea <= 0) {
      throw new RangeError("sampleArea doit être un nombre fini > 0");
    }
    if (sampleArea > this.cellArea + TOLERANCE.volume) {
      throw new RangeError("sampleArea dépasse la surface de la cellule");
    }

    const totalThicknessBefore = this.totalThickness(cell);
    const availableVolume = totalThicknessBefore * sampleArea;
    if (volume > availableVolume + TOLERANCE.volume) {
      throw new RangeError(
        `volume prélevé supérieur au matériau disponible (${availableVolume})`
      );
    }

    const depth = volume / sampleArea;
    const sampleFraction = Math.min(1, sampleArea / this.cellArea);
    const sampleDepth = Math.min(depth, totalThicknessBefore);
    let remaining = sampleDepth;
    let removedThickness = 0;
    let removedBulkVolume = 0;
    let removedSolidVolume = 0;
    let removedMass = 0;
    let removedGoldFine = 0;
    let removedGoldCoarse = 0;
    const removedStrata = [];

    let index = this.top[cell];
    while (remaining > TOLERANCE.thickness && index >= 0) {
      const next = this.next[index];
      const thickness = this.thickness[index];
      if (thickness <= TOLERANCE.thickness) {
        index = next;
        continue;
      }

      const porosity = this.porosity[index];
      const litho = this.litho[index];
      const take = Math.min(remaining, thickness);
      const removed = this._removePartial(index, take * sampleFraction);
      const cellThicknessRemoved = removed.thickness;
      if (!(cellThicknessRemoved > 0)) break;
      const actualDepth = cellThicknessRemoved / sampleFraction;
      const sampledFraction = actualDepth / thickness;
      const { goldFine: fine, goldCoarse: coarse } = removed;
      const bulkVolume = cellThicknessRemoved * this.cellArea;
      const solidVolume =
        bulkVolume * (1 - porosity);
      const density = MATERIAL_PROPERTIES[litho]?.grainDensity ?? 0;

      removedStrata.push({
        eventId: this.eventId[index],
        period: this.period[index],
        process: this.process[index],
        litho,
        thickness: actualDepth,
        sampledFraction,
        cellThicknessRemoved,
        porosity,
        goldFine: fine,
        goldCoarse: coarse,
        partial: actualDepth < thickness,
      });

      removedThickness += actualDepth;
      removedBulkVolume += bulkVolume;
      removedSolidVolume += solidVolume;
      removedMass += solidVolume * density;
      removedGoldFine += fine;
      removedGoldCoarse += coarse;

      remaining = Math.max(0, remaining - actualDepth);
      index = next;
    }

    return {
      requestedVolume: volume,
      removedVolume: removedBulkVolume,
      removedBulkVolume,
      removedSolidVolume,
      removedMass,
      removedGoldFine,
      removedGoldCoarse,
      removedStrata,
      removedStratumCount: removedStrata.length,
      sampleArea,
      sampleDepth: removedThickness,
      sampleFraction,
      totalThicknessBefore,
      totalThicknessAfter: this.totalThickness(cell),
      unmetVolume: Math.max(0, volume - removedBulkVolume),
    };
  }

  forEachStratum(callback) {
    for (let cell = 0; cell < this.cellCount; cell++) {
      for (let index = this.top[cell]; index >= 0; index = this.next[index]) {
        callback(index, cell);
      }
    }
  }

  totals() {
    let strataCount = 0;
    let thickness = 0;
    let bulkVolume = 0;
    let solidVolume = 0;
    let goldFine = 0;
    let goldCoarse = 0;

    this.forEachStratum((index) => {
      const t = this.thickness[index];
      const porosity = this.porosity[index];
      strataCount++;
      thickness += t;
      bulkVolume += t * this.cellArea;
      solidVolume += t * this.cellArea * (1 - porosity);
      goldFine += this.goldFine[index];
      goldCoarse += this.goldCoarse[index];
    });

    return {
      strataCount,
      thickness,
      bulkVolume,
      solidVolume,
      goldFine,
      goldCoarse,
    };
  }

  validate() {
    const issues = [];
    let mass = 0;
    this.forEachStratum((index, cell) => {
      try { this._validateStratum(this._record(index)); }
      catch(error) { issues.push({type:"stratumContract",index,cell,message:error.message}); }
      for (const key of ["thickness", "porosity", "goldFine", "goldCoarse"]) {
        const value = this[key][index];
        if (!Number.isFinite(value) || value < 0 || (key === "porosity" && value > 1)) {
          issues.push({ type: "stratumNumeric", index, cell, key, value });
        }
      }
      const bulk = this.thickness[index] * this.cellArea;
      const solid = bulk * (1 - this.porosity[index]);
      const amount = solid * (MATERIAL_PROPERTIES[this.litho[index]]?.grainDensity ?? 0);
      checkNumericTotals({ bulkVolume: bulk, solidVolume: solid, mass: amount }, issues, `stratum.${index}`);
      mass += amount;
    });
    const totals = { ...this.totals(), mass };
    checkNumericTotals(totals, issues);
    return { ok: issues.length === 0, issues, totals };
  }

  _record(index) {
    return {
      eventId: this.eventId[index],
      period: this.period[index],
      process: this.process[index],
      litho: this.litho[index],
      thickness: this.thickness[index],
      porosity: this.porosity[index],
      goldFine: this.goldFine[index],
      goldCoarse: this.goldCoarse[index],
    };
  }

  _alloc() {
    let index;
    if (this.freeTop >= 0) {
      index = this.freeTop;
      this.freeTop = this.next[index];
    } else {
      if (this.count >= this.capacity) this._grow(this.count + 1);
      index = this.count++;
    }
    return index;
  }

  _removePartial(index, requestedThickness) {
    const before = this.thickness[index];
    this.thickness[index] = Math.max(0, before - requestedThickness);
    const thickness = before - this.thickness[index];
    if (!(thickness > 0)) return { thickness: 0, goldFine: 0, goldCoarse: 0 };

    const fraction = Math.min(1, thickness / before);
    const fineBefore = this.goldFine[index];
    const coarseBefore = this.goldCoarse[index];
    this.goldFine[index] = Math.max(0, fineBefore - fineBefore * fraction);
    this.goldCoarse[index] = Math.max(0, coarseBefore - coarseBefore * fraction);
    return {
      thickness,
      goldFine: fineBefore - this.goldFine[index],
      goldCoarse: coarseBefore - this.goldCoarse[index],
    };
  }

  _free(index) {
    this.thickness[index] = 0;
    this.goldFine[index] = 0;
    this.goldCoarse[index] = 0;
    this.next[index] = this.freeTop;
    this.freeTop = index;
  }

  _grow(required) {
    let newCapacity = this.capacity || 1;
    while (newCapacity < required) newCapacity *= 2;
    if (newCapacity === this.capacity) return;

    this.eventId = growArray(this.eventId, Uint32Array, newCapacity);
    this.period = growArray(this.period, Uint32Array, newCapacity);
    this.process = growArray(this.process, Uint8Array, newCapacity);
    this.litho = growArray(this.litho, Uint8Array, newCapacity);
    this.thickness = growArray(this.thickness, Float64Array, newCapacity);
    this.porosity = growArray(this.porosity, Float32Array, newCapacity);
    this.goldFine = growArray(this.goldFine, Float64Array, newCapacity);
    this.goldCoarse = growArray(this.goldCoarse, Float64Array, newCapacity);
    this.next = growArray(this.next, Int32Array, newCapacity);
    this.capacity = newCapacity;
  }

  _validateCell(cell) {
    if (!Number.isInteger(cell) || cell < 0 || cell >= this.cellCount) {
      throw new RangeError(`cellule invalide: ${cell}`);
    }
  }

  _validateStratum(stratum) {
    if (!stratum || typeof stratum !== "object") {
      throw new TypeError("strate invalide");
    }
    validateUint32(stratum.eventId, "eventId");
    validateUint32(stratum.period, "period");
    validateUint8(stratum.process, "process");
    validateUint8(stratum.litho, "litho");
    validateFinite(stratum.thickness, "thickness", 0, Infinity);
    validateFinite(stratum.porosity, "porosity", 0, 1);
    validateFinite(stratum.goldFine, "goldFine", 0, Infinity);
    validateFinite(stratum.goldCoarse, "goldCoarse", 0, Infinity);
    if (!Object.values(PROCESS).includes(stratum.process) || !Object.values(LITHO).includes(stratum.litho)) {
      throw new RangeError("processus ou lithologie inconnus");
    }
    if (stratum.thickness > 0 && (stratum.process === PROCESS.UNCONFORMITY || stratum.litho === LITHO.NONE)) {
      throw new RangeError("marqueur sans matière attendu");
    }
    if (stratum.thickness === 0 && (stratum.goldFine > 0 || stratum.goldCoarse > 0)) {
      throw new RangeError("strate sans épaisseur avec or positif");
    }
    const bulk = stratum.thickness * this.cellArea;
    if (stratum.thickness > 0 && !(bulk > 0)) throw new RangeError("volume non représentable");
    requireStock(bulk, "volume apparent");
    const solid = bulk * (1 - Math.fround(stratum.porosity));
    requireStock(solid, "volume solide");
    requireStock(solid * (MATERIAL_PROPERTIES[stratum.litho]?.grainDensity ?? 0), "masse");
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
