import { EROSION_DEFAULTS, MATERIAL, TOLERANCE } from "./constants.js";
import { erodeTerrain, normalizeOptions } from "./erosion.js";
import { HydrologyState } from "./hydrologyState.js";
import { SedimentLedger } from "./sedimentLedger.js";

const UINT32_MAX = 0xffffffff;

export class ErosionState {
  constructor({
    geology,
    hydrologyState = null,
    sediment = null,
    erosionOptions = {},
    hydrologyOptions = {},
  } = {}) {
    if (!geology || !geology.surface || !Number.isInteger(geology.size) || geology.size <= 0) {
      throw new TypeError("geology doit exposer surface et size");
    }

    this.geology = geology;
    this.hydrology =
      hydrologyState ??
      new HydrologyState({ geology, ...hydrologyOptions });
    if (this.hydrology.geology !== geology) {
      throw new RangeError("hydrologyState doit utiliser la même instance de geology");
    }

    this.sediment = sediment ?? new SedimentLedger();
    this.options = { ...EROSION_DEFAULTS, ...erosionOptions };
    this.currentPeriod = null;
    this.current = null;
    this.history = [];
  }

  erodePeriod({
    period = null,
    reason = "erosion",
    hydrologyReason = "pré-érosion",
    ...overrides
  } = {}) {
    const targetPeriod = period ?? this.geology.currentPeriod;
    validateUint32(targetPeriod, "period");
    if (
      this.currentPeriod != null &&
      targetPeriod < this.currentPeriod
    ) {
      throw new RangeError(
        `la période ${targetPeriod} est antérieure à la période d'érosion courante ${this.currentPeriod}`
      );
    }
    if (targetPeriod < this.geology.currentPeriod) {
      throw new RangeError(
        `la période ${targetPeriod} est antérieure à la période géologique courante ${this.geology.currentPeriod}`
      );
    }

    const options = { ...this.options, ...overrides };
    normalizeOptions(options); // User options must fail before hydrology/event mutation.
    const undo = captureErosionPeriod(this);
    try {
    const before = this.hydrology.recompute({
      period: targetPeriod,
      reason: hydrologyReason,
    });
    const result = erodeTerrain({
      geology: this.geology,
      hydrology: before.hydrology,
      period: targetPeriod,
      options,
    });

    for (const material of result.materials) {
      this.sediment.push(material);
    }

    const after = result.surfaceChanged
      ? this.hydrology.recompute({
          period: targetPeriod,
          reason: "post-érosion",
        })
      : before;

    const eventIds = Array.from(
      new Set(result.materials.map((material) => material.eventId))
    );
    const previous = this.history.at(-1);
    const removedBulkVolumeCumulative =
      (previous?.removedBulkVolumeCumulative ?? 0) + result.stats.bulkVolume;
    const record = {
      period: targetPeriod,
      reason,
      hydrologyBeforeEventId: before.record.eventId,
      hydrologyAfterEventId: after.record.eventId,
      hydrologyRecomputed: after.recomputed,
      beforeSurfaceHash: before.record.surfaceHash,
      afterSurfaceHash: after.record.surfaceHash,
      eventIds,
      cellsEroded: result.results.length,
      lateralCellsEroded: result.lateralResults.length,
      sedimentRecords: result.materials.length,
      removedBulkVolume: result.stats.bulkVolume,
      removedBulkVolumePeriod: result.stats.bulkVolume,
      removedBulkVolumeCumulative,
      removedSolidVolume: result.stats.solidVolume,
      removedMass: result.stats.mass,
      removedGoldFine: result.stats.goldFine,
      removedGoldCoarse: result.stats.goldCoarse,
      beforeMetrics: before.hydrology.metrics,
      afterMetrics: after.hydrology.metrics,
    };

    this.history.push(record);
    this.currentPeriod = targetPeriod;
    this.current = {
      result,
      record,
      hydrologyBefore: before,
      hydrologyAfter: after,
    };

    return {
      result,
      record,
      hydrologyBefore: before,
      hydrologyAfter: after,
      recomputed: true,
    };
    } catch (error) { undo(); throw error; }
  }

  getHistory() {
    return this.history.slice();
  }

  getCurrent() {
    return this.current;
  }

  getHydrology() {
    return this.hydrology;
  }

  getSediment() {
    return this.sediment;
  }

  snapshot() {
    return {
      currentPeriod: this.currentPeriod,
      history: this.history.map((record) => ({ ...record })),
      sediment: this.sediment.snapshot(),
      geologyTotals: this.geology.totals(),
      budgets: this.geology.budgets,
    };
  }

  // Cumulative production ledger, including already ingested entries. Transport
  // stocks are deliberately excluded: they represent the same material again.
  validateSedimentFlows(totals = this.sediment.totals()) {
    const issues = [], b = this.geology.budgets;
    const finite = (value, name) => {
      if (!Number.isFinite(value) || value < 0) issues.push({type:"sedimentFlowReference",name,value});
      return value;
    };
    const sum = (values, name) => finite(values.reduce((s,v)=>s+finite(v,name),0),name);
    let lastPeriod = -1;
    const masses = [];
    for (const record of this.history) {
      if (!Number.isInteger(record.period) || record.period < lastPeriod || record.period > this.currentPeriod) {
        issues.push({type:"sedimentFlowHistory",period:record.period});
      }
      lastPeriod = record.period;
      masses.push(record.removedMass);
    }
    const expected = {
      bulkVolume:sum([b.sediment.erodedBulkVolume,b.bedrock.erodedBulkVolume],"bulkVolume"),
      solidVolume:sum([b.sediment.erodedSolidVolume,b.bedrock.erodedSolidVolume],"solidVolume"),
      mass:sum(masses,"removedMass"),
      goldFine:sum([b.gold.erodedFine,b.gold.sourceReleasedFine],"goldFine"),
      goldCoarse:sum([b.gold.erodedCoarse,b.gold.sourceReleasedCoarse],"goldCoarse"),
    };
    const compare = (name,value,reference,tolerance) => {
      finite(value,name);finite(reference,name);
      if (!Number.isFinite(value-reference) || Math.abs(value-reference)>tolerance)
        issues.push({type:name,value,expected:reference});
    };
    for (const [key,name,tolerance] of [
      ["bulkVolume","sedimentLedgerBulkVolume",TOLERANCE.volume],
      ["solidVolume","sedimentLedgerSolidVolume",TOLERANCE.volume],
      ["mass","sedimentLedgerMass",TOLERANCE.mass],
      ["goldFine","sedimentLedgerGoldFine",TOLERANCE.gold],
      ["goldCoarse","sedimentLedgerGoldCoarse",TOLERANCE.gold]]) {
      compare(name,totals[key],expected[key],tolerance);
    }
    compare("sedimentLedgerBedrockMass",totals.byOrigin.find(r=>r.key===MATERIAL.BEDROCK)?.mass??0,
      b.bedrock.erodedMass,TOLERANCE.mass);
    return {ok:issues.length===0,issues,totals,expected};
  }

  validate() {
    const issues = [];
    const geologyValidation = this.geology.validate();
    if (!geologyValidation.ok) {
      issues.push(
        ...geologyValidation.issues.map((issue) => ({ source: "geology", ...issue }))
      );
    }

    const hydrologyValidation = this.hydrology.validate();
    if (!hydrologyValidation.ok) {
      issues.push(
        ...hydrologyValidation.issues.map((issue) => ({ source: "hydrology", ...issue }))
      );
    }

    const sedimentValidation = this.sediment.validate();
    if (!sedimentValidation.ok) {
      issues.push(
        ...sedimentValidation.issues.map((issue) => ({ source: "sediment", ...issue }))
      );
    }

    const flows = this.validateSedimentFlows(sedimentValidation.totals);
    issues.push(...flows.issues);
    const totals = flows.totals;

    return {
      ok: issues.length === 0,
      issues,
      geology: geologyValidation,
      hydrology: hydrologyValidation,
      sediment: sedimentValidation,
      totals,
    };
  }
}

function validateUint32(value, name) {
  if (!Number.isInteger(value) || value < 0 || value > UINT32_MAX) {
    throw new RangeError(`${name} doit être un entier uint32`);
  }
}

// Period-local undo: no replay, no persistent state and no per-cell registry scan.
// Keep original typed-array identities, including when a pool grows.
function captureErosionPeriod(e) {
  const g = e.geology, h = e.hydrology, st = g.strata, ledger = e.sediment;
  const arrays = [];
  for (const object of [g, st, ledger]) for (const [key, value] of Object.entries(object)) {
    if (ArrayBuffer.isView(value)) arrays.push([object, key, value, value.slice()]);
  }
  const scalars = [st, ledger].map(object => [object, Object.fromEntries(
    Object.entries(object).filter(([,v]) => typeof v === 'number'))]);
  const budgets = structuredClone(g.budgets), period = g.currentPeriod;
  const eventLength = g.events.length, nextId = g.events.nextId;
  const states = [h,e].map(object => [object, object.current, object.currentPeriod,
    object.lastRecord, object.history.length]);
  return () => {
    for (const [object,key,original,copy] of arrays) { original.set(copy); object[key]=original; }
    for (const [object,values] of scalars) Object.assign(object,values);
    for (const key of Object.keys(budgets)) Object.assign(g.budgets[key],budgets[key]);
    g.currentPeriod=period;
    for (const event of g.events.events.slice(eventLength)) g.events.byId.delete(event.id);
    g.events.events.length=eventLength; g.events.nextId=nextId;
    for (const [object,current,currentPeriod,lastRecord,length] of states) {
      object.current=current; object.currentPeriod=currentPeriod; object.history.length=length;
      if (object===h) object.lastRecord=lastRecord;
    }
  };
}
