import {
  LITHO_NAMES,
  PROCESS_NAMES,
  TOLERANCE,
} from "../v2/constants.js";
import { computeConservationBalance } from "../v2/conservation.js";
import {
  PROSPECTION_DEFAULTS,
  PROSPECTION_TOOLS,
} from "./constants.js";
import { ProspectionState } from "./prospectionState.js";
import {
  computeExtractionPlan,
  computePanPlan,
  normalizeConditions,
  publicPanResult,
  simulatePan,
} from "./sampling.js";

export class ProspectionService {
  constructor({
    geology,
    gold = null,
    transport = null,
    sedimentation = null,
    hydrology = null,
    seed = PROSPECTION_DEFAULTS.seed,
    state = null,
    options = {},
    conditions = {},
    initialTotals = null,
    initialSourceTotals = null,
  } = {}) {
    if (
      !geology ||
      !geology.surface ||
      !Number.isInteger(geology.cellCount) ||
      !Number.isFinite(geology.cellArea)
    ) {
      throw new TypeError("geology doit exposer surface, cellCount et cellArea");
    }
    if (sedimentation) {
      transport = transport ?? sedimentation.getTransport();
      hydrology = hydrology ?? sedimentation.getHydrology();
    }

    this.geology = geology;
    this.gold = gold;
    this.transport = transport;
    this.hydrology = hydrology;
    this.initialTotals = initialTotals;
    this.initialSourceTotals = initialSourceTotals;
    this.seed = String(seed);
    this.options = { ...PROSPECTION_DEFAULTS, ...options };
    this.conditions = normalizeConditions({
      ...PROSPECTION_DEFAULTS.conditions,
      ...conditions,
    });
    this.state =
      state ??
      new ProspectionState({
        seed: this.seed,
        options: this.options,
        conditions: this.conditions,
        currentPeriod: geology.currentPeriod,
      });
    this.samples = this.state.samples;
    this.knowledge = this.state.knowledge;
  }

  static fromSimulation(result, options = {}) {
    if (!result || !result.geology) {
      throw new TypeError("résultat de simulation V2 requis");
    }
    return new ProspectionService({
      geology: result.geology,
      gold: result.gold,
      sedimentation: result.sedimentation,
      hydrology: result.hydrology,
      seed: options.seed ?? `${result.seed}/prospection`,
      state: options.state ?? null,
      options: options.options ?? {},
      conditions: options.conditions ?? {},
      initialTotals: options.initialTotals ?? result.initialTotals,
      initialSourceTotals:
        options.initialSourceTotals ?? result.initialSourceTotals,
    });
  }

  extractSample({
    cell,
    volume = null,
    sampleArea = null,
    tool = null,
    period = null,
    reason = "prélèvement de prospection",
    durationSeconds = null,
    waterLiters = null,
    conditions = {},
  } = {}) {
    this._validateCell(cell);
    const selectedTool = resolveTool(tool ?? this.options.extractTool);
    if (!selectedTool.canExtract) {
      throw new RangeError(`l'outil ${selectedTool.id} ne permet pas l'extraction`);
    }
    const targetVolume = volume ?? selectedTool.defaultVolume;
    const targetArea = sampleArea ?? selectedTool.defaultSampleArea;
    const mergedConditions = normalizeConditions({
      ...this.conditions,
      ...conditions,
    });
    const plan = computeExtractionPlan({
      volume: targetVolume,
      sampleArea: targetArea,
      cellArea: this.geology.cellArea,
      tool: selectedTool,
      conditions: mergedConditions,
      options: this.options,
      durationSeconds,
      waterLiters,
    });

    const result = this.geology.extractMaterial(cell, {
      volume: plan.volume,
      sampleArea: plan.sampleArea,
      period: period ?? this.geology.currentPeriod,
      reason,
      tool: selectedTool.id,
      conditions: plan.conditions,
    });

    if (!(result.removedVolume > 0)) {
      throw new RangeError("aucun volume effectivement prélevé ; aucun échantillon créé");
    }
    const sample = this.samples.addSample({
      eventId: result.sampleEventId,
      cell,
      period: result.period,
      volume: result.removedVolume,
      sampleArea: result.sampleArea,
      depth: result.sampleDepth,
      sampleFraction: result.sampleFraction,
      bulkVolume: result.removedVolume,
      solidVolume: result.removedSolidVolume,
      mass: result.removedMass,
      goldFine: result.removedGoldFine,
      goldCoarse: result.removedGoldCoarse,
      tool: selectedTool.id,
      conditions: plan.conditions,
      durationSeconds: plan.durationSeconds,
      requiredDuration: plan.requiredDuration,
      waterLiters: plan.waterLiters,
      requiredWater: plan.requiredWater,
      surfaceBefore: this.geology.bedrockTop[cell] + result.totalThicknessBefore,
      surfaceAfter: this.geology.surface[cell],
      strata: result.removedStrata,
    });

    const observation = this._publicObservation(sample);
    this.knowledge.recordSample(sample, observation);
    this.state.currentPeriod = result.period;
    return this._publicSample(sample);
  }

  panSample(
    sampleId,
    {
      tool = null,
      durationSeconds = null,
      waterLiters = null,
      conditions = {},
    } = {}
  ) {
    const sample = this.samples.get(sampleId);
    if (!sample) {
      throw new RangeError(`prélèvement introuvable: ${sampleId}`);
    }
    if (sample.pan) {
      throw new RangeError(`prélèvement déjà batté: ${sampleId}`);
    }
    const selectedTool = resolveTool(tool ?? this.options.panTool);
    if (!selectedTool.canPan) {
      throw new RangeError(`l'outil ${selectedTool.id} ne permet pas la battée`);
    }
    const mergedConditions = normalizeConditions({
      ...this.conditions,
      ...conditions,
    });
    const plan = computePanPlan({
      volume: sample.volume,
      tool: selectedTool,
      conditions: mergedConditions,
      options: this.options,
      durationSeconds,
      waterLiters,
    });
    const pan = simulatePan({
      goldFine: sample.goldFine,
      goldCoarse: sample.goldCoarse,
      sampleVolume: sample.volume,
      seed: this.seed,
      sampleId: sample.id,
      tool: selectedTool,
      waterLiters: plan.waterLiters,
      durationSeconds: plan.durationSeconds,
      conditions: plan.conditions,
      options: this.options,
    });
    this.samples.recordPan(sampleId, pan);
    const publicPan = {
      sampleId,
      ...publicPanResult(pan),
    };
    this.knowledge.recordPan(sample, publicPan);
    return publicPan;
  }

  observeCell(cell) {
    this._validateCell(cell);
    const column = this.geology.getColumn(cell);
    const knowledge = this.knowledge.getCell(cell);
    const samples = this.samples.byCell(cell).map((sample) =>
      this._publicSample(sample)
    );
    return {
      cell,
      x: cell % this.geology.size,
      y: Math.floor(cell / this.geology.size),
      surface: column.surface,
      bedrockTop: column.bedrockTop,
      alluvialThickness: column.surface - column.bedrockTop,
      strata: this._publicStrata(column.strata),
      samples,
      knowledge,
      hydrology: this._publicHydrology(cell),
    };
  }

  getKnowledge(cell = null) {
    if (cell == null) return this.knowledge.snapshot();
    return this.knowledge.getCell(cell);
  }

  getSampleSummary(sampleId) {
    const sample = this.samples.get(sampleId);
    return sample ? this._publicSample(sample) : null;
  }

  getStateSnapshot() {
    return this.state.snapshot();
  }

  snapshot() {
    const samples = [];
    this.samples.forEach((sample) => {
      samples.push(this._publicSample(sample));
    });
    return {
      seed: this.seed,
      geology: {
        size: this.geology.size,
        cellMeters: this.geology.cellMeters,
        currentPeriod: this.geology.currentPeriod,
      },
      samples,
      knowledge: this.knowledge.snapshot(),
      options: { ...this.options },
      conditions: { ...this.conditions },
    };
  }

  getInternalAudit() {
    const conservation = this._computeConservation();
    return {
      sampleCount: this.samples.length,
      samples: this.samples.totals(),
      geology: this.geology.totals(),
      budgets: cloneBudgets(this.geology.budgets),
      conservation,
    };
  }

  validate() {
    const issues = [];
    const checks = {};

    const geologyValidation = this.geology.validate();
    checks.geology = geologyValidation;
    if (!geologyValidation.ok) {
      issues.push(
        ...geologyValidation.issues.map((issue) => ({
          source: "geology",
          ...issue,
        }))
      );
    }

    const prospectionValidation = this.state.validate();
    checks.prospection = prospectionValidation;
    if (!prospectionValidation.ok) {
      issues.push(
        ...prospectionValidation.issues.map((issue) => ({
          source: "prospection",
          ...issue,
        }))
      );
    }

    const conservation = this._computeConservation();
    checks.conservation = conservation;
    if (conservation && !conservation.ok) {
      issues.push(
        ...conservation.issues.map((issue) => ({
          source: "conservation",
          ...issue,
        }))
      );
    }

    return {
      ok: issues.length === 0,
      issues,
      checks,
      conservation,
    };
  }

  _computeConservation() {
    if (
      !this.gold ||
      !this.transport ||
      !this.initialTotals ||
      !this.initialSourceTotals
    ) {
      return null;
    }
    return computeConservationBalance({
      geology: this.geology,
      transport: this.transport,
      gold: this.gold,
      initialTotals: this.initialTotals,
      initialSourceTotals: this.initialSourceTotals,
      samples: this.samples,
    });
  }

  _publicSample(sample) {
    return {
      id: sample.id,
      eventId: sample.eventId,
      cell: sample.cell,
      period: sample.period,
      volume: sample.volume,
      sampleArea: sample.sampleArea,
      depth: sample.depth,
      sampleFraction: sample.sampleFraction,
      bulkVolume: sample.bulkVolume,
      solidVolume: sample.solidVolume,
      mass: sample.mass,
      tool: sample.tool,
      conditions: sample.conditions ? { ...sample.conditions } : null,
      durationSeconds: sample.durationSeconds,
      waterLiters: sample.waterLiters,
      surfaceBefore: sample.surfaceBefore,
      surfaceAfter: sample.surfaceAfter,
      strata: this._publicStrata(sample.strata),
      pan: sample.pan ? publicPanResult(sample.pan) : null,
    };
  }

  _publicObservation(sample) {
    return {
      type: "sample",
      sampleId: sample.id,
      cell: sample.cell,
      period: sample.period,
      volume: sample.volume,
      sampleArea: sample.sampleArea,
      depth: sample.depth,
      tool: sample.tool,
      conditions: sample.conditions ? { ...sample.conditions } : null,
      surfaceBefore: sample.surfaceBefore,
      surfaceAfter: sample.surfaceAfter,
      strata: this._publicStrata(sample.strata),
    };
  }

  _publicStrata(strata) {
    let depth = 0;
    return (strata ?? []).map((stratum) => {
      const bottomDepth = depth;
      const topDepth = depth + (stratum.thickness ?? 0);
      depth = topDepth;
      return {
        eventId: stratum.eventId,
        period: stratum.period,
        process: stratum.process,
        processName: PROCESS_NAMES[stratum.process] ?? "inconnu",
        litho: stratum.litho,
        lithoName: LITHO_NAMES[stratum.litho] ?? "inconnue",
        thickness: stratum.thickness,
        porosity: stratum.porosity,
        partial: Boolean(stratum.partial),
        sampledFraction: stratum.sampledFraction,
        cellThicknessRemoved: stratum.cellThicknessRemoved,
        bottomDepth,
        topDepth,
      };
    });
  }

  _publicHydrology(cell) {
    const current = this.hydrology?.current;
    if (!current) return null;
    return {
      network: Boolean(current.network?.mask?.[cell]),
      discharge: current.discharge?.[cell] ?? null,
      accum: current.accum?.[cell] ?? null,
      basinId: current.basinId?.[cell] ?? null,
      depressionId: current.depressionId?.[cell] ?? null,
    };
  }

  _validateCell(cell) {
    if (
      !Number.isInteger(cell) ||
      cell < 0 ||
      cell >= this.geology.cellCount
    ) {
      throw new RangeError(`cellule invalide: ${cell}`);
    }
  }
}

function resolveTool(tool) {
  if (typeof tool === "string") {
    const resolved = PROSPECTION_TOOLS[tool];
    if (!resolved) {
      throw new RangeError(`outil de prospection inconnu: ${tool}`);
    }
    return resolved;
  }
  if (tool && typeof tool === "object" && typeof tool.id === "string") {
    return tool;
  }
  throw new TypeError("outil de prospection requis");
}

function cloneBudgets(budgets) {
  return {
    sediment: { ...budgets.sediment },
    gold: { ...budgets.gold },
    bedrock: { ...budgets.bedrock },
    sample: { ...budgets.sample },
  };
}
