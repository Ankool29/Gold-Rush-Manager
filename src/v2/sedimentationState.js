import {
  EVENT_TYPE,
  SEDIMENTATION_DEFAULTS,
  TOLERANCE,
} from "./constants.js";
import { HydrologyState } from "./hydrologyState.js";
import { SedimentLedger } from "./sedimentLedger.js";
import { SedimentTransportLedger } from "./transportLedger.js";
import { routeSediment } from "./sedimentTransport.js";

const UINT32_MAX = 0xffffffff;
const METRICS = ["bulkVolume", "solidVolume", "mass", "goldFine", "goldCoarse"];

export class SedimentationState {
  constructor({
    geology,
    hydrologyState = null,
    sediment = null,
    transport = null,
    erosionState = null,
    transportOptions = {},
    hydrologyOptions = {},
    processedCount = 0,
  } = {}) {
    if (erosionState) {
      geology = erosionState.geology;
      hydrologyState = erosionState.hydrology;
      sediment = erosionState.sediment;
    }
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
    this.transport = transport ?? new SedimentTransportLedger();
    if (!Number.isInteger(processedCount) || processedCount < 0) {
      throw new RangeError("processedCount doit être un entier >= 0");
    }
    if (processedCount > this.sediment.length) {
      throw new RangeError("processedCount dépasse le registre sédimentaire");
    }
    this.processedCount = processedCount;
    this.options = { ...SEDIMENTATION_DEFAULTS, ...transportOptions };
    this.currentPeriod = null;
    this.current = null;
    this.history = [];
    this.baseline = {
      sediment: {
        depositedBulkVolume: geology.budgets.sediment.depositedBulkVolume,
        depositedSolidVolume: geology.budgets.sediment.depositedSolidVolume,
      },
      gold: {
        depositedFine: geology.budgets.gold.depositedFine,
        depositedCoarse: geology.budgets.gold.depositedCoarse,
      },
    };
  }

  preparePeriod({
    period = null,
    reason = "sédimentation",
    hydrologyReason = "pré-transport",
    ...overrides
  } = {}) {
    if (this.prepared) throw new RangeError("une période M4 est déjà préparée");
    const targetPeriod = period ?? this.geology.currentPeriod;
    validateUint32(targetPeriod, "period");
    if (this.currentPeriod != null && targetPeriod < this.currentPeriod) {
      throw new RangeError(
        `la période ${targetPeriod} est antérieure à la période de sédimentation courante ${this.currentPeriod}`
      );
    }
    if (targetPeriod < this.geology.currentPeriod) {
      throw new RangeError(
        `la période ${targetPeriod} est antérieure à la période géologique courante ${this.geology.currentPeriod}`
      );
    }

    const before = this.hydrology.recompute({
      period: targetPeriod,
      reason: hydrologyReason,
    });
    const options = { ...this.options, ...overrides };
    const newPackets = this._ingestSediment();

    this.prepared = { targetPeriod, reason, before, options, newPackets };
    return this.prepared;
  }

  depositPeriod(input = {}) {
    // A prepared phase is resumed with its original hydrology/options; never
    // ingest or recompute a second time after a checkpoint at this boundary.
    if (this.prepared && Object.keys(input).length) {
      throw new RangeError("une période préparée se reprend sans nouvelles options");
    }
    const { targetPeriod, reason, before, options, newPackets } =
      this.prepared ?? this.preparePeriod(input);
    const routing = routeSediment({
      geology: this.geology,
      hydrology: before.hydrology,
      transport: this.transport,
      period: targetPeriod,
      options,
    });

    const deposits = [];
    const depositEventIds = [];
    for (const deposit of routing.deposits) {
      const packet = this.transport.get(deposit.packetIndex);
      const record = this.geology.addDeposit(deposit.cell, {
        period: targetPeriod,
        process: deposit.process,
        litho: deposit.litho,
        thickness: deposit.thickness,
        porosity: deposit.porosity,
        goldFine: deposit.goldFine,
        goldCoarse: deposit.goldCoarse,
        eventData: {
          sourceEventId: deposit.sourceEventId,
          sourcePeriod: deposit.sourcePeriod,
          sourceCell: deposit.sourceCell,
          sourceMaterial: deposit.sourceMaterial,
          sourceProcess: deposit.sourceProcess,
          sourceLitho: deposit.sourceLitho,
          grainClass: deposit.grainClass,
          transportMode: deposit.transportMode,
          environment: deposit.environment,
          depositionFraction: deposit.depositionFraction,
          capacity: deposit.capacity,
          energy: deposit.energy,
          slope: deposit.slope,
          discharge: deposit.discharge,
        },
      });
      packet.depositEventId = record.eventId;
      packet.depositCell = deposit.cell;
      packet.depositEventIds.push(record.eventId);
      packet.depositCells.push(deposit.cell);
      depositEventIds.push(record.eventId);
      deposits.push({ ...deposit, eventId: record.eventId });
    }

    const exports = [];
    const exportEventIds = [];
    for (const entry of routing.exports) {
      const packet = this.transport.get(entry.packetIndex);
      const event = this.geology.events.add({
        type: EVENT_TYPE.SEDIMENT_EXPORT,
        period: targetPeriod,
        cell: entry.cell,
        basinId: entry.basinId,
        sourceEventId: entry.sourceEventId,
        sourcePeriod: entry.sourcePeriod,
        sourceCell: entry.sourceCell,
        sourceMaterial: entry.sourceMaterial,
        sourceProcess: entry.sourceProcess,
        sourceLitho: entry.sourceLitho,
        grainClass: entry.grainClass,
        transportMode: entry.transportMode,
        environment: entry.environment,
        bulkVolume: entry.bulkVolume,
        solidVolume: entry.solidVolume,
        mass: entry.mass,
        goldFine: entry.goldFine,
        goldCoarse: entry.goldCoarse,
      });
      packet.exportEventId = event.id;
      packet.outletCell = entry.cell;
      exportEventIds.push(event.id);
      exports.push({ ...entry, eventId: event.id });
    }

    const after = routing.surfaceChanged
      ? this.hydrology.recompute({
          period: targetPeriod,
          reason: "post-dépôt",
        })
      : before;
    const transportTotals = this.transport.totals();
    const transportEvent = this.geology.events.add({
      type: EVENT_TYPE.SEDIMENT_TRANSPORT,
      period: targetPeriod,
      reason,
      hydrologyBeforeEventId: before.record.eventId,
      hydrologyAfterEventId: after.record.eventId,
      newSedimentRecords: newPackets.length,
      packetsRouted: routing.stats.packetsRouted,
      depositsCount: deposits.length,
      exportsCount: exports.length,
      maxStepsReached: routing.stats.maxStepsReached,
      surfaceChanged: routing.surfaceChanged,
      deposited: { ...transportTotals.deposited },
      exported: { ...transportTotals.exported },
      inTransit: { ...transportTotals.remaining },
      depositEventIds: depositEventIds.slice(),
      exportEventIds: exportEventIds.slice(),
    });

    const previous = this.history.at(-1);
    const depositedBulkVolumeCumulative = transportTotals.deposited.bulkVolume;
    const exportedBulkVolumeCumulative = transportTotals.exported.bulkVolume;
    const depositedBulkVolumePeriod =
      depositedBulkVolumeCumulative -
      (previous?.depositedBulkVolumeCumulative ??
        previous?.depositedBulkVolume ??
        0);
    const exportedBulkVolumePeriod =
      exportedBulkVolumeCumulative -
      (previous?.exportedBulkVolumeCumulative ??
        previous?.exportedBulkVolume ??
        0);
    const record = {
      period: targetPeriod,
      reason,
      eventId: transportEvent.id,
      hydrologyBeforeEventId: before.record.eventId,
      hydrologyAfterEventId: after.record.eventId,
      hydrologyRecomputed: after.recomputed,
      beforeSurfaceHash: before.record.surfaceHash,
      afterSurfaceHash: after.record.surfaceHash,
      newSedimentRecords: newPackets.length,
      packetsRouted: routing.stats.packetsRouted,
      depositsCount: deposits.length,
      exportsCount: exports.length,
      maxStepsReached: routing.stats.maxStepsReached,
      travelSteps: routing.stats.travelSteps,
      surfaceChanged: routing.surfaceChanged,
      depositedBulkVolume: depositedBulkVolumeCumulative,
      depositedBulkVolumePeriod,
      depositedBulkVolumeCumulative,
      depositedSolidVolume: transportTotals.deposited.solidVolume,
      depositedMass: transportTotals.deposited.mass,
      depositedGoldFine: transportTotals.deposited.goldFine,
      depositedGoldCoarse: transportTotals.deposited.goldCoarse,
      exportedBulkVolume: exportedBulkVolumeCumulative,
      exportedBulkVolumePeriod,
      exportedBulkVolumeCumulative,
      exportedSolidVolume: transportTotals.exported.solidVolume,
      exportedMass: transportTotals.exported.mass,
      exportedGoldFine: transportTotals.exported.goldFine,
      exportedGoldCoarse: transportTotals.exported.goldCoarse,
      inTransitBulkVolume: transportTotals.remaining.bulkVolume,
      inTransitSolidVolume: transportTotals.remaining.solidVolume,
      inTransitMass: transportTotals.remaining.mass,
      inTransitGoldFine: transportTotals.remaining.goldFine,
      inTransitGoldCoarse: transportTotals.remaining.goldCoarse,
      depositEventIds,
      exportEventIds,
      beforeMetrics: before.hydrology.metrics,
      afterMetrics: after.hydrology.metrics,
    };

    this.prepared = null;
    this.history.push(record);
    this.currentPeriod = targetPeriod;
    this.current = {
      routing,
      record,
      deposits,
      exports,
      hydrologyBefore: before,
      hydrologyAfter: after,
    };

    return {
      routing,
      deposits,
      exports,
      record,
      hydrologyBefore: before,
      hydrologyAfter: after,
      recomputed: true,
    };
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

  getTransport() {
    return this.transport;
  }

  snapshot() {
    return {
      currentPeriod: this.currentPeriod,
      processedCount: this.processedCount,
      history: this.history.map((record) => ({
        ...record,
        depositEventIds: record.depositEventIds.slice(),
        exportEventIds: record.exportEventIds.slice(),
      })),
      transport: this.transport.snapshot(),
      sediment: this.sediment.snapshot(),
      hydrology: this.hydrology.snapshot(),
      geologyTotals: this.geology.totals(),
      budgets: cloneBudgets(this.geology.budgets),
    };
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

    const transportValidation = this.transport.validate();
    if (!transportValidation.ok) {
      issues.push(
        ...transportValidation.issues.map((issue) => ({ source: "transport", ...issue }))
      );
    }

    if (this.processedCount > this.sediment.length) {
      issues.push({
        type: "processedCount",
        value: this.processedCount,
        length: this.sediment.length,
      });
    }

    const processed = this._processedSedimentTotals();
    const transportTotals = this.transport.totals();
    for (const metric of METRICS) {
      const tolerance = metricTolerance(metric);
      if (
        Math.abs(transportTotals.initial[metric] - processed[metric]) >
        tolerance
      ) {
        issues.push({
          type: "transportInitial",
          metric,
          value: transportTotals.initial[metric],
          expected: processed[metric],
        });
      }
    }

    const geologyDelta = {
      bulkVolume:
        this.geology.budgets.sediment.depositedBulkVolume -
        this.baseline.sediment.depositedBulkVolume,
      solidVolume:
        this.geology.budgets.sediment.depositedSolidVolume -
        this.baseline.sediment.depositedSolidVolume,
      goldFine:
        this.geology.budgets.gold.depositedFine -
        this.baseline.gold.depositedFine,
      goldCoarse:
        this.geology.budgets.gold.depositedCoarse -
        this.baseline.gold.depositedCoarse,
    };
    for (const metric of ["bulkVolume", "solidVolume", "goldFine", "goldCoarse"]) {
      const tolerance = geologyBudgetTolerance(metric, geologyDelta[metric]);
      if (
        Math.abs(transportTotals.deposited[metric] - geologyDelta[metric]) >
        tolerance
      ) {
        issues.push({
          type: "geologyDepositBudget",
          metric,
          value: transportTotals.deposited[metric],
          expected: geologyDelta[metric],
        });
      }
    }

    return {
      ok: issues.length === 0,
      issues,
      geology: geologyValidation,
      hydrology: hydrologyValidation,
      sediment: sedimentValidation,
      transport: transportValidation,
      totals: transportTotals,
      processedSediment: processed,
      geologyDepositDelta: geologyDelta,
    };
  }

  _ingestSediment() {
    const packets = [];
    for (let index = this.processedCount; index < this.sediment.length; index++) {
      const record = this.sediment.record(index);
      if (!hasMaterial(record)) continue;
      const initial = {
        bulkVolume: record.bulkVolume,
        solidVolume: record.solidVolume,
        mass: record.mass,
        goldFine: record.goldFine,
        goldCoarse: record.goldCoarse,
      };
      packets.push(
        this.transport.push({
          sourceEventId: record.eventId,
          sourcePeriod: record.period,
          sourceCell: record.cell,
          currentCell: record.cell,
          origin: record.origin,
          process: record.process,
          litho: record.litho,
          grainClass: record.grainClass,
          mechanism: record.mechanism,
          partial: record.partial,
          initial,
          remaining: { ...initial },
        })
      );
    }
    this.processedCount = this.sediment.length;
    return packets;
  }

  _processedSedimentTotals() {
    const totals = {
      bulkVolume: 0,
      solidVolume: 0,
      mass: 0,
      goldFine: 0,
      goldCoarse: 0,
    };
    const end = Math.min(this.processedCount, this.sediment.length);
    for (let index = 0; index < end; index++) {
      const record = this.sediment.record(index);
      for (const metric of METRICS) totals[metric] += record[metric];
    }
    return totals;
  }
}

function hasMaterial(record) {
  return (
    record.bulkVolume > TOLERANCE.volume ||
    record.solidVolume > TOLERANCE.volume ||
    record.mass > TOLERANCE.mass ||
    record.goldFine > TOLERANCE.gold ||
    record.goldCoarse > TOLERANCE.gold
  );
}

function metricTolerance(metric) {
  if (metric === "mass") return TOLERANCE.mass;
  if (metric === "goldFine" || metric === "goldCoarse") return TOLERANCE.gold;
  return TOLERANCE.volume;
}

function geologyBudgetTolerance(metric, expected) {
  if (metric === "goldFine" || metric === "goldCoarse") {
    return Math.max(TOLERANCE.gold, Math.abs(expected) * 1e-5);
  }
  return Math.max(TOLERANCE.volume, Math.abs(expected) * 1e-4);
}

function cloneBudgets(budgets) {
  return {
    sediment: { ...budgets.sediment },
    gold: { ...budgets.gold },
    bedrock: { ...budgets.bedrock },
    sample: { ...budgets.sample },
  };
}

function validateUint32(value, name) {
  if (!Number.isInteger(value) || value < 0 || value > UINT32_MAX) {
    throw new RangeError(`${name} doit être un entier uint32`);
  }
}
