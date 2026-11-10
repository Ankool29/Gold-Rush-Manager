import { EVENT_TYPE } from "./constants.js";
import { computeHydrology, validateHydrology } from "./hydrology.js";
import { hashArray } from "../audit/ledger.js";

const UINT32_MAX = 0xffffffff;

export class HydrologyState {
  constructor({
    geology,
    seed = null,
    boundary = "open",
    outlets = null,
    epsilon = 1e-4,
    channelThreshold = null,
    artifactVolume = 1e-3,
    flowExponent = 1.1,
    minSlope = 1e-9,
    runoff = 1,
    retainHistoryFields = true,
  } = {}) {
    if (!geology || !geology.surface || !Number.isInteger(geology.size) || geology.size <= 0) {
      throw new TypeError("geology doit exposer surface et size");
    }
    if (geology.surface.length !== geology.size * geology.size) {
      throw new RangeError("geology.surface ne correspond pas à size");
    }
    if (!geology.events || typeof geology.events.add !== "function") {
      throw new TypeError("geology.events doit exposer add()");
    }

    this.geology = geology;
    this.seed = seed;
    this.options = {
      boundary,
      outlets,
      epsilon,
      channelThreshold,
      artifactVolume,
      flowExponent,
      minSlope,
      runoff,
    };
    this.retainHistoryFields = retainHistoryFields;
    this.current = null;
    this.currentPeriod = null;
    this.lastRecord = null;
    this.history = [];
  }

  recompute(options = {}) {
    const period = options.period ?? this.geology.currentPeriod;
    validateUint32(period, "period");
    if (this.currentPeriod != null && period < this.currentPeriod) {
      throw new RangeError(
        `la période ${period} est antérieure à la période hydrologique courante ${this.currentPeriod}`
      );
    }

    const surfaceHash = hashArray(this.geology.surface, 1e4);
    const hasOptionOverride = [
      "boundary",
      "outlets",
      "epsilon",
      "channelThreshold",
      "artifactVolume",
      "flowExponent",
      "minSlope",
      "runoff",
    ].some((key) => options[key] !== undefined);
    if (
      this.current &&
      options.force !== true &&
      !hasOptionOverride &&
      period === this.currentPeriod &&
      surfaceHash === this.current.surfaceHash
    ) {
      return {
        hydrology: this.current,
        record: this.lastRecord,
        recomputed: false,
      };
    }

    const pick = (key) =>
      options[key] !== undefined ? options[key] : this.options[key];
    const config = {
      boundary: pick("boundary"),
      outlets: pick("outlets"),
      epsilon: pick("epsilon"),
      channelThreshold: pick("channelThreshold"),
      artifactVolume: pick("artifactVolume"),
      flowExponent: pick("flowExponent"),
      minSlope: pick("minSlope"),
      runoff: pick("runoff"),
    };

    const hydrology = computeHydrology({
      surface: this.geology.surface,
      size: this.geology.size,
      cellMeters: this.geology.cellMeters,
      ...config,
    });

    const changes = diffHydrology(this.current, hydrology);
    const historyIndex = this.history.length;
    const event = this.geology.events.add({
      type: EVENT_TYPE.HYDROLOGY,
      period,
      reason: options.reason ?? "recompute",
      surfaceHash,
      metrics: hydrology.metrics,
      changes: summarizeChanges(changes),
      historyIndex,
    });

    const record = {
      period,
      eventId: event.id,
      reason: options.reason ?? "recompute",
      surfaceHash,
      metrics: hydrology.metrics,
      fingerprint: hydrology.fingerprint,
      changes,
      fields: this.retainHistoryFields
        ? {
            surface: hydrology.surface,
            filled: hydrology.filled,
            down: hydrology.down,
            accum: hydrology.accum,
            discharge: hydrology.discharge,
            basinId: hydrology.basinId,
            depressionId: hydrology.depressionId,
            networkMask: hydrology.network.mask,
          }
        : null,
      historyIndex,
    };

    hydrology.period = period;
    hydrology.eventId = event.id;
    hydrology.surfaceHash = surfaceHash;
    hydrology.historyIndex = historyIndex;

    this.history.push(record);
    this.current = hydrology;
    this.currentPeriod = period;
    this.lastRecord = record;

    return { hydrology, record, recomputed: true };
  }

  getNetwork(period) {
    for (let i = this.history.length - 1; i >= 0; i--) {
      if (this.history[i].period === period) return this.history[i];
    }
    return null;
  }

  getHistory() {
    return this.history.slice();
  }

  getCurrent() {
    return this.current;
  }

  validate() {
    if (!this.current) {
      return { ok: false, issues: [{ type: "noHydrology" }] };
    }
    return validateHydrology(this.current);
  }

  snapshot() {
    return {
      currentPeriod: this.currentPeriod,
      history: this.history.map((record) => ({
        period: record.period,
        eventId: record.eventId,
        reason: record.reason,
        surfaceHash: record.surfaceHash,
        metrics: record.metrics,
        fingerprint: record.fingerprint,
        changes: summarizeChanges(record.changes),
      })),
    };
  }
}

export function diffHydrology(previous, next) {
  if (!previous) {
    return {
      first: true,
      changedFlowCellCount: 0,
      watershedChangedCellCount: 0,
      abandonedReachCells: new Uint32Array(0),
      newReachCells: new Uint32Array(0),
      captureCells: new Uint32Array(0),
      captureOldBasins: new Uint32Array(0),
      captureNewBasins: new Uint32Array(0),
      outletChanges: {
        oldMainOutlet: null,
        newMainOutlet: next.mainOutlet >= 0 ? next.mainOutlet : null,
        oldMainTerminal: null,
        newMainTerminal: next.network.mainTerminal >= 0 ? next.network.mainTerminal : null,
        oldOutletCount: 0,
        newOutletCount: next.outlets.length,
        oldSinkCount: 0,
        newSinkCount: next.sinks.length,
        mainChanged: true,
      },
      mainStemChanged: true,
    };
  }

  const abandoned = [];
  const created = [];
  const captures = [];
  const captureOld = [];
  const captureNew = [];
  let changedFlowCellCount = 0;
  let watershedChangedCellCount = 0;

  for (let i = 0; i < next.cellCount; i++) {
    const downChanged = previous.down[i] !== next.down[i];
    const basinChanged = previous.basinId[i] !== next.basinId[i];
    const wasReach = previous.network.mask[i] !== 0;
    const isReach = next.network.mask[i] !== 0;

    if (downChanged) changedFlowCellCount++;
    if (basinChanged) {
      watershedChangedCellCount++;
      if (wasReach || isReach) {
        captures.push(i);
        captureOld.push(previous.basinId[i]);
        captureNew.push(next.basinId[i]);
      }
    }
    if (wasReach && (!isReach || downChanged)) abandoned.push(i);
    if (isReach && (!wasReach || downChanged)) created.push(i);
  }

  const oldMainOutlet = previous.mainOutlet >= 0 ? previous.mainOutlet : null;
  const newMainOutlet = next.mainOutlet >= 0 ? next.mainOutlet : null;
  const oldMainTerminal = previous.network.mainTerminal >= 0 ? previous.network.mainTerminal : null;
  const newMainTerminal = next.network.mainTerminal >= 0 ? next.network.mainTerminal : null;

  return {
    first: false,
    changedFlowCellCount,
    watershedChangedCellCount,
    abandonedReachCells: Uint32Array.from(abandoned),
    newReachCells: Uint32Array.from(created),
    captureCells: Uint32Array.from(captures),
    captureOldBasins: Uint32Array.from(captureOld),
    captureNewBasins: Uint32Array.from(captureNew),
    outletChanges: {
      oldMainOutlet,
      newMainOutlet,
      oldMainTerminal,
      newMainTerminal,
      oldOutletCount: previous.outlets.length,
      newOutletCount: next.outlets.length,
      oldSinkCount: previous.sinks.length,
      newSinkCount: next.sinks.length,
      mainChanged: oldMainOutlet !== newMainOutlet || oldMainTerminal !== newMainTerminal,
    },
    mainStemChanged:
      oldMainTerminal !== newMainTerminal ||
      previous.network.maxOrder !== next.network.maxOrder,
  };
}

function summarizeChanges(changes) {
  return {
    first: changes.first,
    changedFlowCellCount: changes.changedFlowCellCount,
    watershedChangedCellCount: changes.watershedChangedCellCount,
    abandonedReachCount: changes.abandonedReachCells.length,
    newReachCount: changes.newReachCells.length,
    captureCount: changes.captureCells.length,
    outletChanges: changes.outletChanges,
    mainStemChanged: changes.mainStemChanged,
  };
}

function validateUint32(value, name) {
  if (!Number.isInteger(value) || value < 0 || value > UINT32_MAX) {
    throw new RangeError(`${name} doit être un entier uint32`);
  }
}
