const FORBIDDEN_KEYS = new Set([
  "goldFine",
  "goldCoarse",
  "goldInSample",
  "recoveredFine",
  "recoveredCoarse",
  "lostFine",
  "lostCoarse",
]);

export class PlayerKnowledge {
  constructor() {
    this.cells = new Map();
  }

  get size() {
    return this.cells.size;
  }

  recordSample(sample, observation) {
    if (!sample || !Number.isInteger(sample.cell) || sample.cell < 0) {
      throw new RangeError("cellule de prélèvement invalide");
    }
    if (!observation || typeof observation !== "object") {
      throw new TypeError("observation de prélèvement requise");
    }
    const state = this._ensureCell(sample.cell);
    state.sampleCount++;
    state.lastSampleId = sample.id;
    state.lastPeriod = sample.period;
    state.maxObservedDepth = Math.max(
      state.maxObservedDepth,
      observation.depth ?? 0
    );
    state.lastObservation = cloneObservation(observation);

    for (const stratum of observation.strata ?? []) {
      const existing = state.knownLithologies.find(
        (entry) => entry.litho === stratum.litho
      );
      if (existing) {
        existing.minDepth = Math.min(existing.minDepth, stratum.bottomDepth ?? 0);
        existing.maxDepth = Math.max(existing.maxDepth, stratum.topDepth ?? 0);
        existing.thickness += stratum.thickness ?? 0;
        continue;
      }
      state.knownLithologies.push({
        litho: stratum.litho,
        lithoName: stratum.lithoName,
        process: stratum.process,
        processName: stratum.processName,
        minDepth: stratum.bottomDepth ?? 0,
        maxDepth: stratum.topDepth ?? 0,
        thickness: stratum.thickness ?? 0,
      });
    }

    state.observations.push(cloneObservation(observation));
    this._refresh(state);
    return this.getCell(sample.cell);
  }

  recordPan(sample, pan) {
    if (!sample || !Number.isInteger(sample.cell) || sample.cell < 0) {
      throw new RangeError("cellule de battée invalide");
    }
    if (!pan || typeof pan !== "object") {
      throw new TypeError("résultat de battée requis");
    }
    const state = this._ensureCell(sample.cell);
    state.panCount++;
    state.processedVolume += pan.sampleVolume ?? sample.volume ?? 0;
    state.observedFine += pan.observedFine ?? 0;
    state.observedCoarse += pan.observedCoarse ?? 0;
    if (pan.detected) {
      state.detectedCount++;
      state.detected = true;
    } else {
      state.negativeCount++;
    }
    const observation = {
      type: "pan",
      sampleId: sample.id,
      period: sample.period,
      detected: Boolean(pan.detected),
      observedFine: pan.observedFine ?? 0,
      observedCoarse: pan.observedCoarse ?? 0,
      observedTotal: pan.observedTotal ?? 0,
      estimatedGradeFine: pan.estimatedGradeFine ?? 0,
      estimatedGradeCoarse: pan.estimatedGradeCoarse ?? 0,
      estimatedGradeTotal: pan.estimatedGradeTotal ?? 0,
      detectionLimitGradeFine: pan.detectionLimitGradeFine ?? 0,
      detectionLimitGradeCoarse: pan.detectionLimitGradeCoarse ?? 0,
      confidence: pan.confidence ?? 0,
      interpretation: pan.interpretation ?? "",
    };
    state.lastPan = observation;
    state.observations.push(observation);
    this._refresh(state);
    return this.getCell(sample.cell);
  }

  getCell(cell) {
    if (!Number.isInteger(cell) || cell < 0) {
      throw new RangeError("cellule invalide");
    }
    const state = this.cells.get(cell);
    return state ? cloneState(state) : null;
  }

  summary() {
    let sampleCount = 0;
    let panCount = 0;
    let detectedCells = 0;
    let negativeCells = 0;
    for (const state of this.cells.values()) {
      sampleCount += state.sampleCount;
      panCount += state.panCount;
      if (state.detected) detectedCells++;
      else if (state.negativeCount > 0) negativeCells++;
    }
    return {
      cellCount: this.cells.size,
      sampleCount,
      panCount,
      detectedCells,
      negativeCells,
    };
  }

  snapshot() {
    return {
      summary: this.summary(),
      cells: Array.from(this.cells.values())
        .sort((a, b) => a.cell - b.cell)
        .map(cloneState),
    };
  }

  validate() {
    const issues = [];
    for (const state of this.cells.values()) {
      for (const key of [
        "sampleCount",
        "panCount",
        "detectedCount",
        "negativeCount",
        "processedVolume",
        "observedFine",
        "observedCoarse",
        "estimatedGradeFine",
        "estimatedGradeCoarse",
        "estimatedGradeTotal",
        "confidence",
      ]) {
        if (!Number.isFinite(state[key]) || state[key] < 0) {
          issues.push({ cell: state.cell, type: key, value: state[key] });
        }
      }
      if (containsForbiddenKey(state)) {
        issues.push({ cell: state.cell, type: "truthLeak" });
      }
    }
    return { ok: issues.length === 0, issues, summary: this.summary() };
  }

  _ensureCell(cell) {
    let state = this.cells.get(cell);
    if (!state) {
      state = {
        cell,
        sampleCount: 0,
        panCount: 0,
        detectedCount: 0,
        negativeCount: 0,
        detected: false,
        processedVolume: 0,
        observedFine: 0,
        observedCoarse: 0,
        estimatedGradeFine: 0,
        estimatedGradeCoarse: 0,
        estimatedGradeTotal: 0,
        confidence: 0,
        maxObservedDepth: 0,
        lastSampleId: null,
        lastPeriod: null,
        knownLithologies: [],
        lastObservation: null,
        lastPan: null,
        observations: [],
        interpretation: "aucune observation",
      };
      this.cells.set(cell, state);
    }
    return state;
  }

  _refresh(state) {
    state.estimatedGradeFine =
      state.processedVolume > 0
        ? state.observedFine / state.processedVolume
        : 0;
    state.estimatedGradeCoarse =
      state.processedVolume > 0
        ? state.observedCoarse / state.processedVolume
        : 0;
    state.estimatedGradeTotal =
      state.estimatedGradeFine + state.estimatedGradeCoarse;
    const lastPan = state.lastPan;
    if (lastPan) {
      state.confidence = Math.max(state.confidence, lastPan.confidence ?? 0);
    }
    if (state.detected) {
      state.interpretation =
        state.negativeCount > 0
          ? "or observé — les résultats négatifs antérieurs ne prouvent pas l'absence de gisement"
          : "or observé dans au moins un prélèvement";
    } else if (state.negativeCount > 0) {
      state.interpretation =
        "non détecté — un résultat négatif ne prouve pas l'absence de gisement";
    } else if (state.sampleCount > 0) {
      state.interpretation = "prélèvement effectué, battée non réalisée";
    }
  }
}

function cloneState(state) {
  return {
    ...state,
    knownLithologies: state.knownLithologies.map((entry) => ({ ...entry })),
    lastObservation: state.lastObservation
      ? cloneObservation(state.lastObservation)
      : null,
    lastPan: state.lastPan ? { ...state.lastPan } : null,
    observations: state.observations.map(cloneObservation),
  };
}

function cloneObservation(observation) {
  return {
    ...observation,
    strata: (observation.strata ?? []).map((stratum) => ({ ...stratum })),
    conditions: observation.conditions
      ? { ...observation.conditions }
      : undefined,
  };
}

function containsForbiddenKey(value, seen = new Set()) {
  if (!value || typeof value !== "object") return false;
  if (seen.has(value)) return false;
  seen.add(value);
  for (const [key, entry] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
    if (containsForbiddenKey(entry, seen)) return true;
  }
  return false;
}
