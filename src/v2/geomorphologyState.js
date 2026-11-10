import {
  EVENT_TYPE,
  GEOMORPHIC_STATUS,
  GEOMORPHOLOGY_DEFAULTS,
} from "./constants.js";
import {
  analyzePaleochannelPreservation,
  analyzeTerracePreservation,
  describePaleochannelCells,
  detectAbandonedReaches,
  detectTerraceCandidates,
  isActive,
} from "./geomorphology.js";

const PRESERVED = "preserved";
const PARTIAL = "partial";
const DESTROYED = "destroyed";

export class GeomorphologyState {
  constructor({ geology, hydrology, options = {} } = {}) {
    validateGeology(geology);
    validateHydrologyState(hydrology);
    this.geology = geology;
    this.hydrology = hydrology;
    this.options = { ...GEOMORPHOLOGY_DEFAULTS, ...options };
    this.currentPeriod = null;
    this.paleochannels = [];
    this.terraces = [];
    this.nextPaleochannelId = 1;
    this.nextTerraceId = 1;
    this._lastInputKey = null;
    this._lastResult = null;
  }

  analyzePeriod({ period, previous = null, next = null, reason = "analyze" } = {}) {
    validatePeriod(period);
    if (this.currentPeriod != null && period < this.currentPeriod) {
      throw new RangeError(
        `la période ${period} est antérieure à la période géomorphologique courante ${this.currentPeriod}`
      );
    }

    const target = next
      ? normalizeHydrologyView(next, this.geology)
      : this._findView(period);
    if (target.period !== period) {
      throw new RangeError(
        `l'hydrologie cible est datée de ${target.period}, pas de ${period}`
      );
    }

    const records = this._finalRecords();
    const previousView = previous
      ? normalizeHydrologyView(previous, this.geology)
      : this._previousView(records, period);
    const inputKey = `${previousView?.period ?? "none"}:${previousView?.fingerprint ?? "none"}:${target.period}:${target.fingerprint}`;

    if (this.currentPeriod === period && this._lastInputKey === inputKey) {
      return {
        ...clone(this._lastResult),
        recomputed: false,
      };
    }

    if (this.currentPeriod === period && this._lastInputKey != null) {
      const updated = this._refreshStructures({ period, target, reason });
      this._lastInputKey = inputKey;
      this._lastResult = {
        paleochannels: this.getPaleochannels(),
        terraces: this.getTerraces(),
        createdPaleochannels: 0,
        createdTerraces: 0,
        updatedPaleochannels: updated.paleochannels,
        updatedTerraces: updated.terraces,
      };
      return { ...clone(this._lastResult), recomputed: true };
    }

    const previousIndex = previousView
      ? records.findIndex((record) => record.period === previousView.period)
      : -1;

    let updatedPaleochannels = 0;
    let updatedTerraces = 0;
    for (const paleochannel of this.paleochannels) {
      const result = analyzePaleochannelPreservation({
        geology: this.geology,
        hydrology: target,
        structure: paleochannel,
        period,
        options: this.options,
      });
      this._applyPaleochannel(paleochannel, result, {
        period,
        reason,
        reactivated: false,
        emitDestruction: true,
      });
      updatedPaleochannels++;
    }
    for (const terrace of this.terraces) {
      const result = analyzeTerracePreservation({
        geology: this.geology,
        hydrology: target,
        terrace,
        period,
        options: this.options,
      });
      this._applyTerrace(terrace, result, {
        period,
        reason,
        emitDestruction: true,
      });
      updatedTerraces++;
    }

    let createdPaleochannels = 0;
    let createdTerraces = 0;
    if (previousView) {
      const { reaches } = detectAbandonedReaches({
        previous: previousView,
        next: target,
        options: this.options,
      });
      for (const reach of reaches) {
        const existing = findPaleochannelForReach(
          this.paleochannels,
          reach.cells,
          this.options.reactivationFraction
        );
        if (existing) {
          const activeFrom =
            previousIndex >= 0
              ? findActiveFrom(
                  records,
                  previousIndex,
                  reach.cells,
                  this.geology,
                  this.options.minActiveFraction
                )
              : previousView.period;
          this._reactivatePaleochannel(existing, {
            reach,
            period,
            reason,
            previousPeriod: previousView.period,
            activeFrom,
            target,
          });
          updatedPaleochannels++;
          continue;
        }

        const activeFrom =
          previousIndex >= 0
            ? findActiveFrom(
                records,
                previousIndex,
                reach.cells,
                this.geology,
                this.options.minActiveFraction
              )
            : previousView.period;
        const paleochannel = this._createPaleochannel({
          reach,
          period,
          reason,
          previousPeriod: previousView.period,
          activeFrom,
          target,
        });
        this.paleochannels.push(paleochannel);
        createdPaleochannels++;
      }
    }

    for (const paleochannel of this.paleochannels) {
      const candidates = detectTerraceCandidates({
        geology: this.geology,
        hydrology: target,
        paleochannel,
        options: this.options,
      });
      for (const candidate of candidates) {
        const existing = findTerraceForCandidate(
          this.terraces,
          paleochannel.id,
          candidate.cells,
          this.options.mergeOverlapFraction
        );
        if (existing) {
          existing.cells = candidate.cells.slice();
          existing.cellSurfaceAltitudes = candidate.cellSurfaceAltitudes.slice();
          existing.cellSurfaceEventIds = candidate.cellSurfaceEventIds.slice();
          existing.surfaceAltitude = candidate.surfaceAltitude;
          existing.relativeHeight = candidate.relativeHeight;
          existing.alluvialThickness = candidate.alluvialThickness;
          existing.bedrockContactCells = candidate.bedrockContactCells.slice();
          existing.type = candidate.type;
          const result = analyzeTerracePreservation({
            geology: this.geology,
            hydrology: target,
            terrace: existing,
            period,
            options: this.options,
          });
          this._applyTerrace(existing, result, {
            period,
            reason,
            emitDestruction: true,
          });
          updatedTerraces++;
          continue;
        }

        const terrace = this._createTerrace({
          candidate,
          period,
          reason,
          paleochannel,
          target,
        });
        this.terraces.push(terrace);
        createdTerraces++;
      }
    }

    this.paleochannels.sort((a, b) => a.id - b.id);
    this.terraces.sort((a, b) => a.id - b.id);
    this.currentPeriod = period;
    this._lastInputKey = inputKey;
    this._lastResult = {
      paleochannels: this.getPaleochannels(),
      terraces: this.getTerraces(),
      createdPaleochannels,
      createdTerraces,
      updatedPaleochannels,
      updatedTerraces,
    };
    return { ...clone(this._lastResult), recomputed: true };
  }

  analyzeAll({ reason = "analyzeAll" } = {}) {
    const records = this._finalRecords();
    for (const record of records) {
      if (this.currentPeriod != null && record.period <= this.currentPeriod) {
        continue;
      }
      this.analyzePeriod({ period: record.period, reason });
    }
    return {
      paleochannels: this.getPaleochannels(),
      terraces: this.getTerraces(),
    };
  }

  refresh({ period = this.currentPeriod, hydrology = null, reason = "refresh" } = {}) {
    if (period == null) {
      throw new RangeError("aucune période géomorphologique à rafraîchir");
    }
    validatePeriod(period);
    if (this.currentPeriod != null && period < this.currentPeriod) {
      throw new RangeError(
        `la période ${period} est antérieure à la période géomorphologique courante ${this.currentPeriod}`
      );
    }
    const target = hydrology
      ? normalizeHydrologyView(hydrology, this.geology)
      : this._findView(period);
    const updated = this._refreshStructures({ period, target, reason });
    this.currentPeriod = period;
    this._lastInputKey = `refresh:${period}:${target.fingerprint ?? "none"}`;
    this._lastResult = {
      paleochannels: this.getPaleochannels(),
      terraces: this.getTerraces(),
      createdPaleochannels: 0,
      createdTerraces: 0,
      updatedPaleochannels: updated.paleochannels,
      updatedTerraces: updated.terraces,
    };
    return clone(this._lastResult);
  }

  getPaleochannels() {
    return clone(this.paleochannels);
  }

  getPaleochannel(id) {
    const paleochannel = this.paleochannels.find((entry) => entry.id === id);
    return paleochannel ? clone(paleochannel) : null;
  }

  getTerraces() {
    return clone(this.terraces);
  }

  getTerrace(id) {
    const terrace = this.terraces.find((entry) => entry.id === id);
    return terrace ? clone(terrace) : null;
  }

  statistics() {
    const eventCounts = countEventTypes(this.geology.events.all());
    const paleochannels = this.paleochannels;
    const terraces = this.terraces;
    const terraceSetsByPaleochannel = new Set(
      terraces.map((terrace) => terrace.paleochannelId)
    ).size;
    return {
      abandonmentEvents: eventCounts[EVENT_TYPE.PALEOCHANNEL] ?? 0,
      reactivationEvents:
        eventCounts[EVENT_TYPE.PALEOCHANNEL_REACTIVATION] ?? 0,
      paleochannelDestructionEvents:
        eventCounts[EVENT_TYPE.PALEOCHANNEL_DESTRUCTION] ?? 0,
      terraceDestructionEvents:
        eventCounts[EVENT_TYPE.TERRACE_DESTRUCTION] ?? 0,
      paleochannelSegments: paleochannels.length,
      paleochannelSpatialGroups: countSpatialGroups(
        paleochannels,
        this.geology.size
      ),
      preservedPaleochannels: paleochannels.filter(
        (entry) => entry.status !== GEOMORPHIC_STATUS.DESTROYED
      ).length,
      destroyedPaleochannels: paleochannels.filter(
        (entry) => entry.status === GEOMORPHIC_STATUS.DESTROYED
      ).length,
      terraceIndividuals: terraces.length,
      terraceSets: countTerraceSets(terraces, this.geology.size),
      terraceSetsByPaleochannel,
      preservedTerraces: terraces.filter(
        (entry) => entry.status !== GEOMORPHIC_STATUS.DESTROYED
      ).length,
      destroyedTerraces: terraces.filter(
        (entry) => entry.status === GEOMORPHIC_STATUS.DESTROYED
      ).length,
    };
  }

  snapshot() {
    return {
      currentPeriod: this.currentPeriod,
      paleochannels: this.paleochannels.map((paleochannel) => ({
        id: paleochannel.id,
        eventId: paleochannel.eventId,
        period: paleochannel.abandonedPeriod,
        activeFrom: paleochannel.activeFrom,
        activeTo: paleochannel.activeTo,
        age: paleochannel.age,
        status: paleochannel.status,
        preservation: paleochannel.preservation,
        cells: paleochannel.cells.slice(),
        path: paleochannel.path.slice(),
        area: paleochannel.area,
        length: paleochannel.length,
        width: paleochannel.width,
        centroid: { ...paleochannel.centroid },
        cause: paleochannel.cause,
        burialDepth: paleochannel.burialDepth,
        preservedFraction: paleochannel.preservedFraction,
        reactivationCount: paleochannel.reactivationCount,
        bodyEventIds: paleochannel.bodyEventIds.slice(),
      })),
      terraces: this.terraces.map((terrace) => ({
        id: terrace.id,
        eventId: terrace.eventId,
        period: terrace.mappedPeriod,
        age: terrace.age,
        type: terrace.type,
        status: terrace.status,
        preservation: terrace.preservation,
        cells: terrace.cells.slice(),
        surfaceAltitude: terrace.surfaceAltitude,
        relativeHeight: terrace.relativeHeight,
        alluvialThickness: terrace.alluvialThickness,
        paleochannelId: terrace.paleochannelId,
        burialDepth: terrace.burialDepth,
        preservedFraction: terrace.preservedFraction,
      })),
    };
  }

  validate() {
    const issues = [];
    const paleochannelIds = new Set();
    const terraceIds = new Set();
    for (const paleochannel of this.paleochannels) {
      if (!Number.isInteger(paleochannel.id) || paleochannel.id <= 0) {
        issues.push({ type: "invalidPaleochannelId", id: paleochannel.id });
      } else if (paleochannelIds.has(paleochannel.id)) {
        issues.push({ type: "duplicatePaleochannelId", id: paleochannel.id });
      } else {
        paleochannelIds.add(paleochannel.id);
      }
      const event = this.geology.events.get(paleochannel.eventId);
      if (!event || event.type !== EVENT_TYPE.PALEOCHANNEL) {
        issues.push({
          type: "missingPaleochannelEvent",
          id: paleochannel.id,
          eventId: paleochannel.eventId,
        });
      }
      if (
        !Number.isInteger(paleochannel.activeFrom) ||
        !Number.isInteger(paleochannel.activeTo) ||
        !Number.isInteger(paleochannel.abandonedPeriod) ||
        paleochannel.activeFrom > paleochannel.activeTo ||
        paleochannel.activeTo > paleochannel.abandonedPeriod
      ) {
        issues.push({ type: "invalidPaleochannelChronology", id: paleochannel.id });
      }
      if (!isStatus(paleochannel.status)) {
        issues.push({
          type: "invalidPaleochannelStatus",
          id: paleochannel.id,
          status: paleochannel.status,
        });
      }
      if (!isPreservation(paleochannel.preservation)) {
        issues.push({
          type: "invalidPaleochannelPreservation",
          id: paleochannel.id,
          preservation: paleochannel.preservation,
        });
      }
      if (!validCells(paleochannel.cells, this.geology.cellCount)) {
        issues.push({ type: "invalidPaleochannelCells", id: paleochannel.id });
      }
      if (hasDuplicates(paleochannel.cells)) {
        issues.push({ type: "duplicatePaleochannelCells", id: paleochannel.id });
      }
    }

    for (const terrace of this.terraces) {
      if (!Number.isInteger(terrace.id) || terrace.id <= 0) {
        issues.push({ type: "invalidTerraceId", id: terrace.id });
      } else if (terraceIds.has(terrace.id)) {
        issues.push({ type: "duplicateTerraceId", id: terrace.id });
      } else {
        terraceIds.add(terrace.id);
      }
      const event = this.geology.events.get(terrace.eventId);
      if (!event || event.type !== EVENT_TYPE.TERRACE) {
        issues.push({
          type: "missingTerraceEvent",
          id: terrace.id,
          eventId: terrace.eventId,
        });
      }
      if (!paleochannelIds.has(terrace.paleochannelId)) {
        issues.push({
          type: "orphanTerrace",
          id: terrace.id,
          paleochannelId: terrace.paleochannelId,
        });
      }
      if (
        !Number.isInteger(terrace.age) ||
        !Number.isInteger(terrace.mappedPeriod) ||
        terrace.age > terrace.mappedPeriod
      ) {
        issues.push({ type: "invalidTerraceChronology", id: terrace.id });
      }
      if (!isStatus(terrace.status)) {
        issues.push({
          type: "invalidTerraceStatus",
          id: terrace.id,
          status: terrace.status,
        });
      }
      if (!isPreservation(terrace.preservation)) {
        issues.push({
          type: "invalidTerracePreservation",
          id: terrace.id,
          preservation: terrace.preservation,
        });
      }
      if (!validCells(terrace.cells, this.geology.cellCount)) {
        issues.push({ type: "invalidTerraceCells", id: terrace.id });
      }
      if (hasDuplicates(terrace.cells)) {
        issues.push({ type: "duplicateTerraceCells", id: terrace.id });
      }
    }

    return { ok: issues.length === 0, issues };
  }

  _createPaleochannel({ reach, period, reason, previousPeriod, activeFrom, target }) {
    const body = describePaleochannelCells({
      geology: this.geology,
      cells: reach.cells,
      activeFrom,
      activeTo: previousPeriod,
      options: this.options,
    });
    const event = this._addEvent({
      type: EVENT_TYPE.PALEOCHANNEL,
      period,
      reason,
      cells: reach.cells,
      path: reach.path,
      area: reach.area,
      length: reach.length,
      width: reach.width,
      centroid: reach.centroid,
      activeFrom,
      activeTo: previousPeriod,
      abandonedPeriod: period,
      cause: reach.cause,
      meanDischarge: reach.meanDischarge,
      maxDischarge: reach.maxDischarge,
      meanAccum: reach.meanAccum,
      maxAccum: reach.maxAccum,
      basinIds: reach.basinIds,
      flowChangedCells: reach.flowChangedCells,
      basinChangedCells: reach.basinChangedCells,
      bodyEventIds: body.bodyEventIds,
      fillStrata: body.fillStrata,
      gravelCells: body.gravelCells,
      bedrockContactCells: body.bedrockContactCells,
      goldFine: body.goldFine,
      goldCoarse: body.goldCoarse,
      surfaceTraceCells: body.cellSurfaceTrace
        .map((trace, index) => (trace ? reach.cells[index] : null))
        .filter((cell) => cell != null),
    });
    const paleochannel = {
      id: event.id,
      eventId: event.id,
      eventIds: [event.id],
      cells: reach.cells.slice(),
      path: reach.path.slice(),
      area: reach.area,
      length: reach.length,
      width: reach.width,
      centroid: { ...reach.centroid },
      activeFrom,
      activeTo: previousPeriod,
      abandonedPeriod: period,
      age: period - activeFrom,
      cause: reach.cause,
      meanDischarge: reach.meanDischarge,
      maxDischarge: reach.maxDischarge,
      meanAccum: reach.meanAccum,
      maxAccum: reach.maxAccum,
      basinIds: reach.basinIds.slice(),
      flowChangedCells: reach.flowChangedCells.slice(),
      basinChangedCells: reach.basinChangedCells.slice(),
      cellTopAltitudes: body.cellTopAltitudes,
      cellSurfaceTrace: body.cellSurfaceTrace,
      bodyEventIds: body.bodyEventIds.slice(),
      fillStrata: body.fillStrata,
      coverStrata: [],
      gravelCells: body.gravelCells.slice(),
      bedrockContactCells: body.bedrockContactCells.slice(),
      goldFine: body.goldFine,
      goldCoarse: body.goldCoarse,
      bodyTopAltitude: null,
      bodyBottomAltitude: null,
      bodyThickness: 0,
      burialDepth: 0,
      maxBurialDepth: 0,
      preservedFraction: 0,
      preservation: DESTROYED,
      status: GEOMORPHIC_STATUS.DESTROYED,
      reactivationCount: 0,
      lastReactivationPeriod: null,
    };
    const result = analyzePaleochannelPreservation({
      geology: this.geology,
      hydrology: target,
      structure: paleochannel,
      period,
      options: this.options,
    });
    this._applyPaleochannel(paleochannel, result, {
      period,
      reason,
      reactivated: false,
      emitDestruction: false,
    });
    return paleochannel;
  }

  _reactivatePaleochannel(paleochannel, {
    reach,
    period,
    reason,
    previousPeriod,
    activeFrom,
    target,
  }) {
    const event = this._addEvent({
      type: EVENT_TYPE.PALEOCHANNEL_REACTIVATION,
      period,
      reason,
      paleochannelId: paleochannel.id,
      cells: reach.cells,
      path: reach.path,
      activeFrom,
      activeTo: previousPeriod,
      abandonedPeriod: period,
      cause: reach.cause,
      meanDischarge: reach.meanDischarge,
      maxDischarge: reach.maxDischarge,
      meanAccum: reach.meanAccum,
      maxAccum: reach.maxAccum,
      basinIds: reach.basinIds,
      flowChangedCells: reach.flowChangedCells,
      basinChangedCells: reach.basinChangedCells,
    });
    paleochannel.eventIds.push(event.id);
    paleochannel.cells = mergeCells(paleochannel.cells, reach.cells);
    paleochannel.path = reach.path.slice();
    paleochannel.area = reach.area;
    paleochannel.length = reach.length;
    paleochannel.width = reach.width;
    paleochannel.centroid = { ...reach.centroid };
    paleochannel.activeFrom = Math.min(paleochannel.activeFrom, activeFrom);
    paleochannel.activeTo = previousPeriod;
    paleochannel.abandonedPeriod = period;
    paleochannel.age = period - paleochannel.activeFrom;
    paleochannel.cause = reach.cause;
    paleochannel.meanDischarge = reach.meanDischarge;
    paleochannel.maxDischarge = reach.maxDischarge;
    paleochannel.meanAccum = reach.meanAccum;
    paleochannel.maxAccum = reach.maxAccum;
    paleochannel.basinIds = reach.basinIds.slice();
    paleochannel.flowChangedCells = reach.flowChangedCells.slice();
    paleochannel.basinChangedCells = reach.basinChangedCells.slice();
    paleochannel.reactivationCount += 1;
    paleochannel.lastReactivationPeriod = period;

    const body = describePaleochannelCells({
      geology: this.geology,
      cells: paleochannel.cells,
      activeFrom: paleochannel.activeFrom,
      activeTo: previousPeriod,
      options: this.options,
    });
    paleochannel.cellTopAltitudes = body.cellTopAltitudes;
    paleochannel.cellSurfaceTrace = body.cellSurfaceTrace;
    paleochannel.bodyEventIds = mergeUnique(
      paleochannel.bodyEventIds,
      body.bodyEventIds
    );
    paleochannel.gravelCells = mergeUnique(
      paleochannel.gravelCells,
      body.gravelCells
    );
    paleochannel.bedrockContactCells = mergeUnique(
      paleochannel.bedrockContactCells,
      body.bedrockContactCells
    );
    paleochannel.fillStrata = body.fillStrata;
    paleochannel.goldFine = body.goldFine;
    paleochannel.goldCoarse = body.goldCoarse;

    const result = analyzePaleochannelPreservation({
      geology: this.geology,
      hydrology: target,
      structure: paleochannel,
      period,
      options: this.options,
    });
    this._applyPaleochannel(paleochannel, result, {
      period,
      reason,
      reactivated: true,
      emitDestruction: true,
    });
  }

  _createTerrace({ candidate, period, reason, paleochannel, target }) {
    const event = this._addEvent({
      type: EVENT_TYPE.TERRACE,
      period,
      reason,
      paleochannelId: paleochannel.id,
      cells: candidate.cells,
      cellSurfaceAltitudes: candidate.cellSurfaceAltitudes,
      cellSurfaceEventIds: candidate.cellSurfaceEventIds,
      surfaceAltitude: candidate.surfaceAltitude,
      relativeHeight: candidate.relativeHeight,
      alluvialThickness: candidate.alluvialThickness,
      bedrockContactCells: candidate.bedrockContactCells,
      terraceType: candidate.type,
      age: candidate.age,
    });
    const terrace = {
      id: event.id,
      eventId: event.id,
      eventIds: [event.id],
      paleochannelId: paleochannel.id,
      cells: candidate.cells.slice(),
      cellSurfaceAltitudes: candidate.cellSurfaceAltitudes.slice(),
      cellSurfaceEventIds: candidate.cellSurfaceEventIds.slice(),
      surfaceAltitude: candidate.surfaceAltitude,
      relativeHeight: candidate.relativeHeight,
      alluvialThickness: candidate.alluvialThickness,
      bedrockContactCells: candidate.bedrockContactCells.slice(),
      type: candidate.type,
      age: candidate.age,
      mappedPeriod: period,
      burialDepth: 0,
      maxBurialDepth: 0,
      preservedFraction: 0,
      preservation: DESTROYED,
      status: GEOMORPHIC_STATUS.DESTROYED,
    };
    const result = analyzeTerracePreservation({
      geology: this.geology,
      hydrology: target,
      terrace,
      period,
      options: this.options,
    });
    this._applyTerrace(terrace, result, {
      period,
      reason,
      emitDestruction: false,
    });
    return terrace;
  }

  _applyPaleochannel(paleochannel, result, {
    period,
    reason,
    reactivated,
    emitDestruction,
  }) {
    const previousStatus = paleochannel.status;
    paleochannel.preservedFraction = result.preservedFraction;
    paleochannel.preservation = preservationFrom(result.preservedFraction);
    paleochannel.burialDepth = result.burialDepth;
    paleochannel.maxBurialDepth = result.maxBurialDepth;
    paleochannel.bodyEventIds = mergeUnique(
      paleochannel.bodyEventIds,
      result.bodyEventIds
    );
    paleochannel.fillStrata = result.fillStrata;
    paleochannel.coverStrata = result.coverStrata;
    paleochannel.gravelCells = result.gravelCells;
    paleochannel.bedrockContactCells = result.bedrockContactCells;
    paleochannel.goldFine = result.goldFine;
    paleochannel.goldCoarse = result.goldCoarse;
    paleochannel.bodyTopAltitude = result.bodyTopAltitude;
    paleochannel.bodyBottomAltitude = result.bodyBottomAltitude;
    paleochannel.bodyThickness = result.bodyThickness;
    paleochannel.status = paleochannelStatus(result, { reactivated });
    if (
      emitDestruction &&
      previousStatus != null &&
      previousStatus !== GEOMORPHIC_STATUS.DESTROYED &&
      paleochannel.status === GEOMORPHIC_STATUS.DESTROYED
    ) {
      const event = this._addEvent({
        type: EVENT_TYPE.PALEOCHANNEL_DESTRUCTION,
        period,
        reason,
        paleochannelId: paleochannel.id,
        preservedFraction: result.preservedFraction,
        erodedCells: result.erodedCells,
        abandonedPeriod: paleochannel.abandonedPeriod,
      });
      paleochannel.eventIds.push(event.id);
    }
  }

  _applyTerrace(terrace, result, { period, reason, emitDestruction }) {
    const previousStatus = terrace.status;
    terrace.preservedFraction = result.preservedFraction;
    terrace.preservation = preservationFrom(result.preservedFraction);
    terrace.burialDepth = result.burialDepth;
    terrace.maxBurialDepth = result.maxBurialDepth;
    terrace.status = terraceStatus(result);
    if (
      emitDestruction &&
      previousStatus != null &&
      previousStatus !== GEOMORPHIC_STATUS.DESTROYED &&
      terrace.status === GEOMORPHIC_STATUS.DESTROYED
    ) {
      const event = this._addEvent({
        type: EVENT_TYPE.TERRACE_DESTRUCTION,
        period,
        reason,
        terraceId: terrace.id,
        paleochannelId: terrace.paleochannelId,
        preservedFraction: result.preservedFraction,
        erodedCells: result.erodedCells,
        age: terrace.age,
      });
      terrace.eventIds.push(event.id);
    }
  }

  _refreshStructures({ period, target, reason }) {
    let paleochannels = 0;
    let terraces = 0;
    for (const paleochannel of this.paleochannels) {
      const result = analyzePaleochannelPreservation({
        geology: this.geology,
        hydrology: target,
        structure: paleochannel,
        period,
        options: this.options,
      });
      this._applyPaleochannel(paleochannel, result, {
        period,
        reason,
        reactivated: false,
        emitDestruction: true,
      });
      paleochannels++;
    }
    for (const terrace of this.terraces) {
      const result = analyzeTerracePreservation({
        geology: this.geology,
        hydrology: target,
        terrace,
        period,
        options: this.options,
      });
      this._applyTerrace(terrace, result, {
        period,
        reason,
        emitDestruction: true,
      });
      terraces++;
    }
    return { paleochannels, terraces };
  }

  _addEvent(data) {
    return this.geology.events.add(data);
  }

  _findView(period) {
    const records = this.hydrology.history.filter(
      (record) => record.period === period
    );
    if (records.length > 0) {
      return recordToView(records[records.length - 1], this.geology);
    }
    if (this.hydrology.currentPeriod === period && this.hydrology.current) {
      return currentToView(this.hydrology.current, this.geology);
    }
    throw new RangeError(`aucune hydrologie pour la période ${period}`);
  }

  _previousView(records, period) {
    let previous = null;
    for (const record of records) {
      if (record.period >= period) break;
      previous = record;
    }
    return previous ? recordToView(previous, this.geology) : null;
  }

  _finalRecords() {
    const byPeriod = new Map();
    for (const record of this.hydrology.history) {
      byPeriod.set(record.period, record);
    }
    return Array.from(byPeriod.values()).sort((a, b) => a.period - b.period);
  }
}

function recordToView(record, geology) {
  if (!record || !record.fields) {
    throw new TypeError(
      "l'historique hydrologique doit conserver les champs (retainHistoryFields=true)"
    );
  }
  const fields = record.fields;
  return {
    period: record.period,
    fingerprint: record.fingerprint,
    size: geology.size,
    cellCount: geology.cellCount,
    cellMeters: geology.cellMeters,
    cellArea: geology.cellArea,
    surface: fields.surface,
    filled: fields.filled,
    down: fields.down,
    accum: fields.accum,
    discharge: fields.discharge,
    basinId: fields.basinId,
    network: { mask: fields.networkMask },
  };
}

function currentToView(hydrology, geology) {
  return {
    period: hydrology.period,
    fingerprint: hydrology.fingerprint,
    size: hydrology.size,
    cellCount: hydrology.cellCount,
    cellMeters: geology.cellMeters,
    cellArea: geology.cellArea,
    surface: hydrology.surface,
    filled: hydrology.filled,
    down: hydrology.down,
    accum: hydrology.accum,
    discharge: hydrology.discharge,
    basinId: hydrology.basinId,
    network: hydrology.network,
  };
}

function normalizeHydrologyView(value, geology) {
  if (value && value.fields) return recordToView(value, geology);
  if (value && value.network?.mask && value.discharge) return value;
  if (value && value.hydrology) return currentToView(value.hydrology, geology);
  throw new TypeError("hydrologie invalide");
}

function findActiveFrom(records, endIndex, cells, geology, minActiveFraction) {
  let activeFrom = records[endIndex].period;
  const required = Math.max(1, Math.ceil(cells.length * minActiveFraction));
  for (let index = endIndex; index >= 0; index--) {
    const view = recordToView(records[index], geology);
    const activeCount = cells.filter((cell) => isActive(view, cell)).length;
    if (activeCount < required) break;
    activeFrom = records[index].period;
  }
  return activeFrom;
}

function findPaleochannelForReach(paleochannels, cells, overlapFraction) {
  const set = new Set(cells);
  let best = null;
  let bestOverlap = 0;
  for (const paleochannel of paleochannels) {
    const overlap = paleochannel.cells.filter((cell) => set.has(cell)).length;
    const ratio =
      overlap / Math.max(1, Math.min(paleochannel.cells.length, cells.length));
    if (ratio >= overlapFraction && ratio > bestOverlap) {
      best = paleochannel;
      bestOverlap = ratio;
    }
  }
  return best;
}

function findTerraceForCandidate(terraces, paleochannelId, cells, overlapFraction) {
  const set = new Set(cells);
  let best = null;
  let bestOverlap = 0;
  for (const terrace of terraces) {
    if (terrace.paleochannelId !== paleochannelId) continue;
    const overlap = terrace.cells.filter((cell) => set.has(cell)).length;
    const ratio =
      overlap / Math.max(1, Math.min(terrace.cells.length, cells.length));
    if (ratio >= overlapFraction && ratio > bestOverlap) {
      best = terrace;
      bestOverlap = ratio;
    }
  }
  return best;
}

function paleochannelStatus(result, { reactivated }) {
  if (result.preservedFraction <= 0) return GEOMORPHIC_STATUS.DESTROYED;
  if (result.activeCells.length > 0) {
    if (result.recutCells.length > 0) return GEOMORPHIC_STATUS.RECUT;
    return GEOMORPHIC_STATUS.REACTIVATED;
  }
  if (reactivated) return GEOMORPHIC_STATUS.REACTIVATED;
  if (result.buriedCells.length > 0) return GEOMORPHIC_STATUS.BURIED;
  if (result.preservedFraction < 1 - 1e-9) return GEOMORPHIC_STATUS.PARTIAL;
  return GEOMORPHIC_STATUS.VISIBLE;
}

function terraceStatus(result) {
  if (result.preservedFraction <= 0) return GEOMORPHIC_STATUS.DESTROYED;
  if (result.activeCells.length > 0) return GEOMORPHIC_STATUS.RECUT;
  if (result.buriedCells.length > 0) return GEOMORPHIC_STATUS.BURIED;
  if (result.preservedFraction < 1 - 1e-9) return GEOMORPHIC_STATUS.PARTIAL;
  return GEOMORPHIC_STATUS.VISIBLE;
}

function preservationFrom(fraction) {
  if (fraction <= 0) return DESTROYED;
  if (fraction < 1 - 1e-9) return PARTIAL;
  return PRESERVED;
}

function countEventTypes(events) {
  const counts = {};
  for (const event of events) {
    const key = event.type ?? "unknown";
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

function countSpatialGroups(structures, size) {
  if (structures.length === 0) return 0;
  const parent = Array.from({ length: structures.length }, (_, index) => index);
  const find = (index) => {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]];
      index = parent[index];
    }
    return index;
  };
  const union = (a, b) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent[rootB] = rootA;
  };
  const owners = new Map();
  for (let index = 0; index < structures.length; index++) {
    for (const cell of structures[index].cells) {
      const list = owners.get(cell);
      if (list) list.push(index);
      else owners.set(cell, [index]);
    }
  }
  for (const [cell, ids] of owners) {
    const x = cell % size;
    const y = Math.floor(cell / size);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const neighbors = owners.get(ny * size + nx);
        if (!neighbors) continue;
        for (const id of ids) {
          for (const neighbor of neighbors) union(id, neighbor);
        }
      }
    }
  }
  let groups = 0;
  for (let index = 0; index < structures.length; index++) {
    if (find(index) === index) groups++;
  }
  return groups;
}

function countTerraceSets(terraces, size) {
  const byPaleochannel = new Map();
  for (const terrace of terraces) {
    const list = byPaleochannel.get(terrace.paleochannelId);
    if (list) list.push(terrace);
    else byPaleochannel.set(terrace.paleochannelId, [terrace]);
  }
  let sets = 0;
  for (const group of byPaleochannel.values()) {
    sets += countSpatialGroups(group, size);
  }
  return sets;
}

function isStatus(value) {
  return Object.values(GEOMORPHIC_STATUS).includes(value);
}

function isPreservation(value) {
  return value === PRESERVED || value === PARTIAL || value === DESTROYED;
}

function mergeCells(a, b) {
  return Array.from(new Set([...a, ...b])).sort((x, y) => x - y);
}

function mergeUnique(a, b) {
  return Array.from(new Set([...(a ?? []), ...(b ?? [])])).sort(
    (x, y) => x - y
  );
}

function hasDuplicates(values) {
  return new Set(values).size !== values.length;
}

function validCells(cells, cellCount) {
  return (
    Array.isArray(cells) &&
    cells.length > 0 &&
    cells.every(
      (cell) => Number.isInteger(cell) && cell >= 0 && cell < cellCount
    )
  );
}

function validatePeriod(period) {
  if (!Number.isInteger(period) || period < 0 || period > 0xffffffff) {
    throw new RangeError(`période invalide: ${period}`);
  }
}

function validateGeology(geology) {
  if (!geology || typeof geology.getColumn !== "function") {
    throw new TypeError("geology doit exposer getColumn()");
  }
  if (!Number.isInteger(geology.size) || geology.size <= 0) {
    throw new RangeError("geology.size invalide");
  }
  if (
    !geology.events ||
    typeof geology.events.add !== "function" ||
    typeof geology.events.get !== "function"
  ) {
    throw new TypeError("geology.events doit exposer add() et get()");
  }
}

function validateHydrologyState(hydrology) {
  if (!hydrology || !Array.isArray(hydrology.history)) {
    throw new TypeError("hydrology doit exposer un historique");
  }
}

function clone(value) {
  if (value == null) return value;
  if (typeof structuredClone === "function") return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}
