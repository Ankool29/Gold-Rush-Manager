import { checkNumericTotals } from "./numericValidation.js";
import { validateGoldReleaseTrace } from "./goldReleaseValidation.js";
import {
  EVENT_TYPE,
  GOLD_CYCLE_DEFAULTS,
  MATERIAL,
  TOLERANCE,
} from "./constants.js";
import {
  GoldSourceLedger,
  classifyGoldTraps,
  concentrateGoldInTraps,
} from "./goldCycle.js";

const UINT32_MAX = 0xffffffff;

export class GoldCycleState {
  constructor({
    geology,
    erosionState = null,
    sedimentationState = null,
    geomorphology = null,
    sediment = null,
    transport = null,
    sources = null,
    options = {},
  } = {}) {
    if (erosionState) {
      geology = erosionState.geology;
      sediment = sediment ?? erosionState.getSediment();
    }
    if (sedimentationState) {
      geology = geology ?? sedimentationState.geology;
      sediment = sediment ?? sedimentationState.getSediment();
      transport = transport ?? sedimentationState.getTransport();
    }
    if (!geology || !geology.surface || !Number.isInteger(geology.cellCount)) {
      throw new TypeError("geology doit exposer surface et cellCount");
    }

    this.geology = geology;
    this.sediment = sediment;
    this.transport = transport;
    this.geomorphology = geomorphology;
    this.sedimentationState = sedimentationState;
    this.options = { ...GOLD_CYCLE_DEFAULTS, ...options };
    this.sources = new GoldSourceLedger({ cellArea: geology.cellArea });
    if (sediment) sediment.allowBedrockGold = true;
    if (transport) transport.allowBedrockGold = true;

    this.initialAlluvial = {
      fine: geology.totals().goldFine,
      coarse: geology.totals().goldCoarse,
    };
    this.processedSedimentCount = 0;
    this.primary = { fine: 0, coarse: 0 };
    this.reworked = { fine: 0, coarse: 0 };
    this.concentrated = { fine: 0, coarse: 0 };
    this.currentPeriod = null;
    this.current = null;
    this.history = [];
    this.concentrationHistory = [];

    if (sources) this.addSources(sources);
  }

  addSource(source) {
    if (!source || !Number.isInteger(source.cell) || source.cell < 0 || source.cell >= this.geology.cellCount) {
      throw new RangeError("cellule de source hors grille");
    }
    const added = this.sources.addSource(source);
    return added;
  }

  addSources(sources) {
    if (!Array.isArray(sources)) {
      throw new TypeError("sources doit être un tableau");
    }
    return sources.map((source) => this.addSource(source)).filter(Boolean);
  }

  // Local undo log: only sources/credits touched by this call, no history copy.
  // EventLog.add may throw before or after appending; retry must be exact-once.
  releaseSources(options = {}) {
    const from = options.fromIndex ?? this.processedSedimentCount;
    const credits = [];
    const sources = new Map();
    if (this.sediment && Number.isInteger(from) && from >= 0) {
      for (let i = from; i < this.sediment.length; i++) {
        if (this.sediment.origin[i] !== MATERIAL.BEDROCK) continue;
        credits.push([i, this.sediment.goldFine[i], this.sediment.goldCoarse[i]]);
        const cell = this.sediment.cell[i];
        const source = this.sources.sources.get(cell);
        if (source && !sources.has(cell)) sources.set(cell, { ...source });
      }
    }
    const log = this.geology.events;
    const eventLength = log.length, nextId = log.nextId;
    const budget = { ...this.geology.budgets.gold };
    const primary = { ...this.primary }, reworked = { ...this.reworked };
    const cursor = this.processedSedimentCount, historyLength = this.history.length;
    const current = this.current, currentPeriod = this.currentPeriod;
    try {
      return this._releaseSources(options);
    } catch (error) {
      for (const [cell, before] of sources) Object.assign(this.sources.sources.get(cell), before);
      for (const [i, fine, coarse] of credits) {
        this.sediment.goldFine[i] = fine;
        this.sediment.goldCoarse[i] = coarse;
      }
      for (let i = eventLength; i < log.events.length; i++) log.byId.delete(log.events[i].id);
      log.events.length = eventLength;
      log.nextId = nextId;
      Object.assign(this.geology.budgets.gold, budget);
      Object.assign(this.primary, primary);
      Object.assign(this.reworked, reworked);
      this.processedSedimentCount = cursor;
      this.history.length = historyLength;
      this.current = current;
      this.currentPeriod = currentPeriod;
      throw error;
    }
  }

  _releaseSources({
    period = this.geology.currentPeriod,
    fromIndex = this.processedSedimentCount,
    reason = "libération de l'or",
  } = {}) {
    validateUint32(period, "period");
    if (this.currentPeriod != null && period < this.currentPeriod) {
      throw new RangeError(
        `la période ${period} est antérieure à la période d'or courante ${this.currentPeriod}`
      );
    }
    if (!this.sediment) {
      throw new Error("aucun registre sédimentaire pour libérer l'or");
    }
    if (!Number.isInteger(fromIndex) || fromIndex < 0) {
      throw new RangeError("fromIndex doit être un entier >= 0");
    }
    if (fromIndex > this.sediment.length) {
      throw new RangeError("fromIndex dépasse le registre sédimentaire");
    }
    if (fromIndex < this.processedSedimentCount) {
      throw new RangeError(
        "fromIndex est antérieur aux sédiments déjà traités par M6"
      );
    }
    if (
      this.sedimentationState &&
      fromIndex < this.sedimentationState.processedCount
    ) {
      throw new RangeError(
        "la libération doit précéder l'ingestion M4 des sédiments concernés"
      );
    }

    let primaryFine = 0;
    let primaryCoarse = 0;
    let reworkedFine = 0;
    let reworkedCoarse = 0;
    const primaryCells = new Set();
    const reworkedCells = new Set();
    const contributions = [];

    for (let index = fromIndex; index < this.sediment.length; index++) {
      const record = this.sediment.record(index);
      if (record.origin === MATERIAL.BEDROCK) {
        const released = this.sources.release(record.cell, record.bulkVolume);
        if (released.goldFine > 0 || released.goldCoarse > 0) {
          this.sediment.addGold(index, released);
          this.geology.budgets.gold.sourceReleasedFine += released.goldFine;
          this.geology.budgets.gold.sourceReleasedCoarse += released.goldCoarse;
          primaryFine += released.goldFine;
          primaryCoarse += released.goldCoarse;
          primaryCells.add(record.cell);
          contributions.push({ sedimentIndex: index, eventId: record.eventId,
            cell: record.cell, period: record.period,
            goldFine: released.goldFine, goldCoarse: released.goldCoarse });
        }
      } else {
        reworkedFine += record.goldFine;
        reworkedCoarse += record.goldCoarse;
        if (
          record.goldFine > 0 || record.goldCoarse > 0
        ) {
          reworkedCells.add(record.cell);
        }
      }
    }

    this.processedSedimentCount = this.sediment.length;
    this.primary.fine += primaryFine;
    this.primary.coarse += primaryCoarse;
    this.reworked.fine += reworkedFine;
    this.reworked.coarse += reworkedCoarse;

    const eventIds = [];
    if (contributions.length > 0) {
      const event = this.geology.events.add({
        type: EVENT_TYPE.GOLD_RELEASE,
        period,
        reason,
        releasedFine: primaryFine,
        releasedCoarse: primaryCoarse,
        cells: Array.from(primaryCells).sort((a, b) => a - b),
        contributions,
      });
      eventIds.push(event.id);
    }
    if (reworkedFine > TOLERANCE.gold || reworkedCoarse > TOLERANCE.gold) {
      const event = this.geology.events.add({
        type: EVENT_TYPE.GOLD_REWORKING,
        period,
        reason,
        reworkedFine,
        reworkedCoarse,
        cells: Array.from(reworkedCells).sort((a, b) => a - b),
      });
      eventIds.push(event.id);
    }

    const record = {
      period,
      reason,
      fromIndex,
      toIndex: this.processedSedimentCount,
      primaryFine,
      primaryCoarse,
      reworkedFine,
      reworkedCoarse,
      sourceRemaining: this.sources.totals(),
      eventIds,
    };
    this.history.push(record);
    this.currentPeriod = period;
    this.current = record;
    return record;
  }

  applyTrapConcentration({
    period = this.geology.currentPeriod,
    geomorphology = this.geomorphology,
    hydrology = null,
    traps = null,
    options = {},
  } = {}) {
    validateUint32(period, "period");
    if (this.currentPeriod != null && period < this.currentPeriod) {
      throw new RangeError(
        `la période ${period} est antérieure à la période d'or courante ${this.currentPeriod}`
      );
    }
    const config = { ...this.options, ...options };
    const trapList =
      traps ??
      classifyGoldTraps({
        geology: this.geology,
        hydrology,
        geomorphology,
        options: config,
      });
    const st=this.geology.strata, rows=new Map();
    for(const trap of trapList) {
      this.geology._validateCell(trap.cell);
      for(let i=st.top[trap.cell];i!==-1;i=st.next[i]) rows.set(i,[st.goldFine[i],st.goldCoarse[i]]);
    }
    const saved={...this.concentrated}, historyLength=this.concentrationHistory.length,
      savedPeriod=this.currentPeriod, eventLength=this.geology.events.length,nextId=this.geology.events.nextId;
    try {
    const result = concentrateGoldInTraps({
      geology: this.geology,
      traps: trapList,
      period,
      options: config,
    });
    if(!Number.isFinite(this.concentrated.fine+result.movedFine) ||
       !Number.isFinite(this.concentrated.coarse+result.movedCoarse)) throw new RangeError('cumul concentration non fini');
    this.concentrated.fine += result.movedFine;
    this.concentrated.coarse += result.movedCoarse;
    this.concentrationHistory.push({
      ...result,
      sourceTotals: this.sources.totals(),
    });
    this.currentPeriod = period;
    return result;
    } catch(error) {
      for(const [i,[fine,coarse]] of rows){st.goldFine[i]=fine;st.goldCoarse[i]=coarse;}
      Object.assign(this.concentrated,saved);this.concentrationHistory.length=historyLength;this.currentPeriod=savedPeriod;
      for(const e of this.geology.events.events.slice(eventLength))this.geology.events.byId.delete(e.id);
      this.geology.events.events.length=eventLength;this.geology.events.nextId=nextId;
      throw error;
    }
  }

  getSources() {
    return this.sources;
  }

  getHistory() {
    return this.history.map((record) => ({
      ...record,
      eventIds: record.eventIds.slice(),
      sourceRemaining: { ...record.sourceRemaining },
    }));
  }

  getConcentrationHistory() {
    return this.concentrationHistory.map((record) => ({
      ...record,
      cells: record.cells.slice(),
      sourceTotals: { ...record.sourceTotals },
    }));
  }

  getCurrent() {
    return this.current ? { ...this.current } : null;
  }

  inventory() {
    const stored = this.geology.totals();
    const transportTotals = this.transport?.totals() ?? null;
    const sedimentTotals = this.sediment?.totals() ?? null;
    const pendingFine = Math.max(
      0,
      (sedimentTotals?.goldFine ?? 0) - (transportTotals?.initial.goldFine ?? 0)
    );
    const pendingCoarse = Math.max(
      0,
      (sedimentTotals?.goldCoarse ?? 0) -
        (transportTotals?.initial.goldCoarse ?? 0)
    );
    const sourceTotals = this.sources.totals();
    return {
      initialFine: this.initialAlluvial.fine + sourceTotals.initialFine,
      initialCoarse:
        this.initialAlluvial.coarse + sourceTotals.initialCoarse,
      storedFine: stored.goldFine,
      storedCoarse: stored.goldCoarse,
      inTransitFine: transportTotals?.remaining.goldFine ?? 0,
      inTransitCoarse: transportTotals?.remaining.goldCoarse ?? 0,
      exportedFine: transportTotals?.exported.goldFine ?? 0,
      exportedCoarse: transportTotals?.exported.goldCoarse ?? 0,
      pendingFine,
      pendingCoarse,
      sourceRemainingFine: sourceTotals.remainingFine,
      sourceRemainingCoarse: sourceTotals.remainingCoarse,
      sourceReleasedFine: sourceTotals.releasedFine,
      sourceReleasedCoarse: sourceTotals.releasedCoarse,
      primaryFine: this.primary.fine,
      primaryCoarse: this.primary.coarse,
      reworkedFine: this.reworked.fine,
      reworkedCoarse: this.reworked.coarse,
      concentratedFine: this.concentrated.fine,
      concentratedCoarse: this.concentrated.coarse,
    };
  }

  snapshot() {
    return {
      currentPeriod: this.currentPeriod,
      initialAlluvial: { ...this.initialAlluvial },
      processedSedimentCount: this.processedSedimentCount,
      primary: { ...this.primary },
      reworked: { ...this.reworked },
      concentrated: { ...this.concentrated },
      inventory: this.inventory(),
      sources: this.sources.snapshot(),
      history: this.getHistory(),
      concentrationHistory: this.getConcentrationHistory(),
    };
  }

  validateReleaseTrace() {
    return validateGoldReleaseTrace(this);
  }

  validate({ samples = null } = {}) {
    const issues = [];
    const geologyValidation = this.geology.validate();
    if (!geologyValidation.ok) {
      issues.push(
        ...geologyValidation.issues.map((issue) => ({
          source: "geology",
          ...issue,
        }))
      );
    }
    if (this.sediment) {
      const validation = this.sediment.validate();
      if (!validation.ok) {
        issues.push(
          ...validation.issues.map((issue) => ({
            source: "sediment",
            ...issue,
          }))
        );
      }
    }
    if (this.transport) {
      const validation = this.transport.validate();
      if (!validation.ok) {
        issues.push(
          ...validation.issues.map((issue) => ({
            source: "transport",
            ...issue,
          }))
        );
      }
    }
    for(const [cell,source] of this.sources.sources) {
      if(!Number.isInteger(cell)||cell<0||cell>=this.geology.cellCount||source.cell!==cell)
        issues.push({type:"sourceCell",cell});
    }
    const sourceValidation = this.sources.validate();
    if (!sourceValidation.ok) {
      issues.push(
        ...sourceValidation.issues.map((issue) => ({
          source: "sources",
          ...issue,
        }))
      );
    }

    const releaseTrace = this.validateReleaseTrace();
    issues.push(...releaseTrace.issues);
    const inventory = this.inventory();
    checkNumericTotals(inventory, issues, "inventory");
    for (const key of ["initialAlluvial", "primary", "reworked", "concentrated"]) {
      checkNumericTotals(this[key], issues, key);
    }
    const sampleTotals = samples?.totals?.() ?? null;
    const sampledFine = sampleTotals?.extractedGoldFine ?? 0;
    const sampledCoarse = sampleTotals?.extractedGoldCoarse ?? 0;
    for (const [name, expected, actual] of [
      [
        "goldFine",
        inventory.initialFine,
        inventory.storedFine +
          inventory.inTransitFine +
          inventory.exportedFine +
          inventory.pendingFine +
          inventory.sourceRemainingFine +
          sampledFine,
      ],
      [
        "goldCoarse",
        inventory.initialCoarse,
        inventory.storedCoarse +
          inventory.inTransitCoarse +
          inventory.exportedCoarse +
          inventory.pendingCoarse +
          inventory.sourceRemainingCoarse +
          sampledCoarse,
      ],
    ]) {
      if (Math.abs(expected - actual) > TOLERANCE.gold) {
        issues.push({
          type: "goldInventory",
          name,
          expected,
          actual,
          inventory,
        });
      }
    }

    return {
      ok: issues.length === 0,
      issues,
      geology: geologyValidation,
      sources: sourceValidation,
      releaseTrace,
      inventory,
    };
  }
}

function validateUint32(value, name) {
  if (!Number.isInteger(value) || value < 0 || value > UINT32_MAX) {
    throw new RangeError(`${name} doit être un entier uint32`);
  }
}
