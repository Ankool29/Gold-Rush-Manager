import { hashArray } from "../audit/ledger.js";
import {
  EROSION_DEFAULTS,
  GOLD_CYCLE_DEFAULTS,
  M7_DEFAULTS,
  SEDIMENTATION_DEFAULTS,
  TOLERANCE,
} from "./constants.js";
import { computeConservationBalance } from "./conservation.js";
import { ErosionState } from "./erosionState.js";
import { GeomorphologyState } from "./geomorphologyState.js";
import { GeologyState } from "./geologyState.js";
import { GoldCycleState } from "./goldCycleState.js";
import { HydrologyState } from "./hydrologyState.js";
import {
  buildInitialGeology,
  buildInitialTerrain,
  placeGoldSources,
} from "./initialState.js";
import { SedimentationState } from "./sedimentationState.js";
import {
  buildStratigraphicUnits,
  createStratigraphySummary,
} from "./stratigraphy.js";

export const M7_EROSION_DEFAULTS = Object.freeze({
  ...EROSION_DEFAULTS,
  baseDepth: 1,
  maxDepthPerPeriod: 3,
  maxBedrockDepthPerPeriod: 0.6,
  lateralFraction: 0.15,
  lateralMinBankHeight: 0.15,
  maxLateralDepthPerPeriod: 0.5,
  maxLateralBedrockDepthPerPeriod: 0.1,
});

export const M7_SEDIMENTATION_DEFAULTS = Object.freeze({
  ...SEDIMENTATION_DEFAULTS,
  referenceSlope: 0.02,
  referenceThickness: 0.75,
});

export class SimulationV2Error extends Error {
  constructor(message, { period = null, issues = [] } = {}) {
    super(message);
    this.name = "SimulationV2Error";
    this.period = period;
    this.issues = issues;
  }
}

export function runV2Simulation(options = {}) {
  const params = { ...M7_DEFAULTS, ...options };
  validateSimulationOptions(params);
  const timings = {
    terrainMs: 0,
    initialGeologyMs: 0,
    hydrologyInitMs: 0,
    sourcesMs: 0,
    setupMs: 0,
    erosionMs: 0,
    releaseMs: 0,
    sedimentationMs: 0,
    geomorphologyMs: 0,
    concentrationMs: 0,
    refreshMs: 0,
    validationMs: 0,
    totalMs: 0,
  };
  const totalStart = nowMs();

  let start = nowMs();
  const terrain = buildInitialTerrain({
    seed: params.seed,
    size: params.size,
    cellMeters: params.cellMeters,
    options: params.terrain,
  });
  timings.terrainMs = nowMs() - start;

  start = nowMs();
  const initial = buildInitialGeology({
    terrain,
    options: params.initialFill,
  });
  const geology = initial.geology;
  timings.initialGeologyMs = nowMs() - start;

  start = nowMs();
  const channelThreshold =
    params.channelThreshold ?? defaultChannelThreshold(params.size);
  const hydrology = new HydrologyState({
    geology,
    ...params.hydrology,
    channelThreshold,
    runoff: params.hydrology?.runoff ?? params.runoff,
    retainHistoryFields: true,
  });
  hydrology.recompute({ period: 0, reason: "initiale", force: true });
  timings.hydrologyInitMs = nowMs() - start;

  start = nowMs();
  const sources = Array.isArray(params.sources)
    ? params.sources
    : placeGoldSources({
        seed: params.seed,
        size: params.size,
        hydrology,
        options: params.sourceOptions ?? params.terrain,
      });
  timings.sourcesMs = nowMs() - start;

  start = nowMs();
  const erosionOptions = { ...M7_EROSION_DEFAULTS, ...params.erosion };
  const transportOptions = {
    ...M7_SEDIMENTATION_DEFAULTS,
    ...params.sedimentation,
  };
  const erosion = new ErosionState({
    geology,
    hydrologyState: hydrology,
    erosionOptions,
  });
  const sedimentation = new SedimentationState({
    erosionState: erosion,
    transportOptions,
  });
  const gold = new GoldCycleState({
    geology,
    erosionState: erosion,
    sedimentationState: sedimentation,
    options: { ...GOLD_CYCLE_DEFAULTS, ...params.gold },
  });
  gold.addSources(sources);
  const geomorphology = new GeomorphologyState({
    geology,
    hydrology,
    options: params.geomorphology,
  });
  timings.setupMs = nowMs() - start;

  const initialTotals = geology.totals();
  const initialSourceTotals = gold.getSources().totals();
  const schedule = normalizeSchedule(
    params.schedule,
    params.periods,
    params.startPeriod
  );
  const periodRecords = [];
  const state = {
    geology,
    hydrology,
    erosion,
    sedimentation,
    geomorphology,
    gold,
    periodRecords,
    initialTotals,
    initialSourceTotals,
  };

  for (let index = 0; index < params.periods; index++) {
    const period = params.startPeriod + index;
    const entry = schedule[index];
    const record = { period, timings: {} };
    const periodStart = nowMs();
    const hydroOverride = hydrologyOverrides(entry);

    if (Object.keys(hydroOverride).length > 0) {
      start = nowMs();
      hydrology.recompute({
        period,
        reason: entry.reason ?? "climat",
        ...hydroOverride,
      });
      record.timings.hydrologyMs = nowMs() - start;
    }

    start = nowMs();
    const erosionResult = erosion.erodePeriod({
      period,
      reason: entry.reason ?? "érosion",
      ...(entry.erosion ?? {}),
    });
    record.timings.erosionMs = nowMs() - start;

    start = nowMs();
    const releaseResult = gold.releaseSources({
      period,
      reason: entry.reason ?? "libération de l'or",
    });
    record.timings.releaseMs = nowMs() - start;

    start = nowMs();
    const sedimentationResult = sedimentation.depositPeriod({
      period,
      reason: entry.reason ?? "sédimentation",
      ...(entry.sedimentation ?? entry.transport ?? {}),
    });
    record.timings.sedimentationMs = nowMs() - start;

    start = nowMs();
    const geomorphologyResult = geomorphology.analyzePeriod({
      period,
      reason: entry.reason ?? "analyse géomorphologique",
    });
    record.timings.geomorphologyMs = nowMs() - start;

    start = nowMs();
    const concentrationResult = gold.applyTrapConcentration({
      period,
      geomorphology,
      hydrology: sedimentation.getHydrology(),
      options: entry.gold,
    });
    record.timings.concentrationMs = nowMs() - start;

    let refreshResult = null;
    if (params.refreshAfterConcentration) {
      start = nowMs();
      refreshResult = geomorphology.refresh({
        period,
        reason: "post-concentration",
      });
      record.timings.refreshMs = nowMs() - start;
    }

    start = nowMs();
    const validation = params.validateEachPeriod
      ? validateSimulationStates(state, { period })
      : { ok: true, issues: [], checks: {}, period, skipped: true };
    record.timings.validationMs = nowMs() - start;
    record.erosion = summarizeErosion(erosionResult);
    record.sedimentation = summarizeSedimentation(sedimentationResult);
    record.goldRelease = summarizeRelease(releaseResult);
    record.concentration = summarizeConcentration(concentrationResult);
    record.geomorphology = summarizeGeomorphologyResult(
      geomorphologyResult,
      refreshResult
    );
    record.validation = {
      ok: validation.ok,
      issueCount: validation.issues.length,
      skipped: Boolean(validation.skipped),
    };
    record.timings.totalMs = nowMs() - periodStart;
    periodRecords.push(record);
    timings.erosionMs += record.timings.erosionMs;
    timings.releaseMs += record.timings.releaseMs;
    timings.sedimentationMs += record.timings.sedimentationMs;
    timings.geomorphologyMs += record.timings.geomorphologyMs;
    timings.concentrationMs += record.timings.concentrationMs;
    timings.refreshMs += record.timings.refreshMs ?? 0;
    timings.validationMs += record.timings.validationMs;

    if (!validation.ok && params.strict) {
      throw new SimulationV2Error(
        `simulation V2 invalide à la période ${period}`,
        { period, issues: validation.issues }
      );
    }
  }

  const finalValidation = validateSimulationStates(state, {
    period: periodRecords.at(-1)?.period ?? null,
  });
  if (!finalValidation.ok && params.strict) {
    throw new SimulationV2Error("simulation V2 invalide à la fin", {
      period: periodRecords.at(-1)?.period ?? null,
      issues: finalValidation.issues,
    });
  }

  const result = {
    engine: "v2-experimental",
    seed: String(params.seed),
    size: params.size,
    cellMeters: params.cellMeters,
    periods: params.periods,
    startPeriod: params.startPeriod,
    params,
    terrain,
    initial,
    sources,
    geology,
    hydrology,
    erosion,
    sedimentation,
    gold,
    geomorphology,
    periodRecords,
    initialTotals,
    initialSourceTotals,
    conservation: finalValidation.conservation,
    timings,
    validation: finalValidation,
  };
  result.summary = summarizeV2Simulation(result);
  result.warnings = result.summary.warnings;
  timings.totalMs = nowMs() - totalStart;
  result.summary.timings = { ...timings };
  return result;
}

export function validateV2Simulation(result, { samples = null } = {}) {
  if (!result || typeof result !== "object") {
    throw new TypeError("résultat de simulation requis");
  }
  return validateSimulationStates(result, {
    period: result.periodRecords?.at(-1)?.period ?? null,
    samples,
  });
}

export function summarizeV2Simulation(result) {
  const {
    geology,
    hydrology,
    geomorphology,
    gold,
    sedimentation,
    periodRecords,
    terrain,
    initial,
    sources,
    timings,
  } = result;
  const cellCount = geology.cellCount;
  const cellArea = geology.cellArea;
  const cellGoldFine = new Float32Array(cellCount);
  const cellGoldCoarse = new Float32Array(cellCount);
  const grade = new Float32Array(cellCount);
  let surfaceMin = Infinity;
  let surfaceMax = -Infinity;
  let surfaceSum = 0;
  let bedrockMin = Infinity;
  let bedrockMax = -Infinity;
  let alluvialMax = 0;
  let alluvialSum = 0;
  let alluvialVolume = 0;
  let cellsWithAlluvium = 0;
  let cellsWithGold = 0;
  let maxStrata = 0;
  let maxStrataThickness = 0;
  const stratigraphySummary = createStratigraphySummary();

  for (let cell = 0; cell < cellCount; cell++) {
    const surface = geology.surface[cell];
    const bedrock = geology.bedrockTop[cell];
    const thickness = surface - bedrock;
    const column = geology.getColumn(cell);
    stratigraphySummary.addColumn(column);
    const strataCount = column.strata.length;
    let fine = 0;
    let coarse = 0;
    for (const stratum of column.strata) {
      fine += stratum.goldFine;
      coarse += stratum.goldCoarse;
      if (stratum.thickness > maxStrataThickness) {
        maxStrataThickness = stratum.thickness;
      }
    }
    cellGoldFine[cell] = fine;
    cellGoldCoarse[cell] = coarse;
    surfaceMin = Math.min(surfaceMin, surface);
    surfaceMax = Math.max(surfaceMax, surface);
    surfaceSum += surface;
    bedrockMin = Math.min(bedrockMin, bedrock);
    bedrockMax = Math.max(bedrockMax, bedrock);
    maxStrata = Math.max(maxStrata, strataCount);
    if (thickness > TOLERANCE.thickness) {
      cellsWithAlluvium++;
      alluvialSum += thickness;
      alluvialMax = Math.max(alluvialMax, thickness);
      alluvialVolume += thickness * cellArea;
      const cellGrade = (fine + coarse) / (thickness * cellArea);
      grade[cell] = cellGrade;
    }
    if (fine + coarse > TOLERANCE.gold) cellsWithGold++;
  }

  const stored = geology.totals();
  const inventory = gold.inventory();
  const transportTotals = sedimentation.getTransport().totals();
  const paleochannels = geomorphology.getPaleochannels();
  const terraces = geomorphology.getTerraces();
  const currentHydrology = hydrology.current;
  const networkCells = countMask(currentHydrology?.network?.mask);
  const eventCounts = countEvents(geology.events.all());
  const goldPercentiles = percentiles(
    Array.from(cellGoldFine, (value, cell) => value + cellGoldCoarse[cell])
  );
  const gradePercentiles = percentiles(
    Array.from(grade).filter((value) => value > 0)
  );
  const totalGold = stored.goldFine + stored.goldCoarse;
  const exportedGold =
    transportTotals.exported.goldFine + transportTotals.exported.goldCoarse;
  const pendingGold = inventory.pendingFine + inventory.pendingCoarse;

  const summary = {
    engine: "v2-experimental",
    seed: result.seed,
    size: result.size,
    cellMeters: result.cellMeters,
    cellCount,
    areaMeters2: cellCount * cellArea,
    periods: result.periods,
    startPeriod: result.startPeriod,
    relief: {
      surfaceMin,
      surfaceMax,
      surfaceMean: surfaceSum / cellCount,
      bedrockMin,
      bedrockMax,
      alluvialThicknessMax: alluvialMax,
      alluvialThicknessMean:
        cellsWithAlluvium > 0 ? alluvialSum / cellsWithAlluvium : 0,
      cellsWithAlluvium,
      maxStrataPerCell: maxStrata,
      maxStrataThickness,
      initialFillCells: initial.initialFillCells,
      initialFillVolume: initial.initialFillVolume,
      initialStrata: initial.initialStrata,
    },
    hydrology: {
      currentPeriod: hydrology.currentPeriod,
      historyCount: hydrology.history.length,
      networkCells,
      outletCount: currentHydrology?.outlets?.length ?? 0,
      mainOutlet: currentHydrology?.mainOutlet ?? null,
      maxDischarge: maxOf(currentHydrology?.discharge),
      maxAccum: maxOf(currentHydrology?.accum),
      fingerprint: currentHydrology?.fingerprint ?? null,
    },
    strata: {
      count: geology.strata.count,
      bulkVolume: stored.bulkVolume,
      solidVolume: stored.solidVolume,
      maxThickness: maxStrataThickness,
    },
    stratigraphy: stratigraphySummary.result(),
    geology: {
      budgets: cloneBudgets(geology.budgets),
      eventCount: geology.events.length,
      eventsByType: eventCounts,
      currentPeriod: geology.currentPeriod,
    },
    sources: {
      count: sources.length,
      sourceInitialFine: gold.getSources().totals().initialFine,
      sourceInitialCoarse: gold.getSources().totals().initialCoarse,
      sourceRemainingFine: inventory.sourceRemainingFine,
      sourceRemainingCoarse: inventory.sourceRemainingCoarse,
      sourceReleasedFine: inventory.sourceReleasedFine,
      sourceReleasedCoarse: inventory.sourceReleasedCoarse,
      cells: sources.map((source) => source.cell),
    },
    gold: {
      ...inventory,
      storedTotal: totalGold,
      meanGrade: alluvialVolume > 0 ? totalGold / alluvialVolume : 0,
      maxCellGold: goldPercentiles.max,
      maxCellGrade: gradePercentiles.max,
      cellsWithGold,
      cellsWithGoldFraction: cellsWithGold / cellCount,
      percentiles: goldPercentiles,
      gradePercentiles,
      exportedGold,
      pendingGold,
    },
    transport: {
      initial: transportTotals.initial,
      remaining: transportTotals.remaining,
      deposited: transportTotals.deposited,
      exported: transportTotals.exported,
      inTransitCount: transportTotals.inTransitCount,
      exportedCount: transportTotals.exportedCount,
    },
    conservation: result.conservation ?? null,
    geomorphology: {
      ...geomorphology.statistics(),
      paleochannels: paleochannels.length,
      terraces: terraces.length,
      paleochannelsByStatus: countBy(paleochannels, "status"),
      terracesByStatus: countBy(terraces, "status"),
      terracesByType: countBy(terraces, "type"),
      meanPreservedFraction:
        paleochannels.length > 0
          ? paleochannels.reduce(
              (sum, entry) => sum + (entry.preservedFraction ?? 0),
              0
            ) / paleochannels.length
          : 0,
    },
    periodRecords: periodRecords.map((record) => ({
      period: record.period,
      erosion: record.erosion,
      sedimentation: record.sedimentation,
      goldRelease: record.goldRelease,
      concentration: record.concentration,
      geomorphology: record.geomorphology,
      validation: record.validation,
      timings: record.timings,
    })),
    timings: { ...timings },
    fingerprint: [
      hashArray(geology.surface),
      hashArray(geology.bedrockTop),
      hashArray(cellGoldFine, 1e3),
      hashArray(cellGoldCoarse, 1e3),
    ].join("-"),
  };

  summary.warnings = buildWarnings(summary, result);
  return summary;
}

export function snapshotV2Simulation(result, { includeDetails = true } = {}) {
  if (!result || !result.summary) {
    throw new TypeError("résultat de simulation requis");
  }
  const snapshot = {
    meta: {
      engine: result.engine,
      seed: result.seed,
      size: result.size,
      cellMeters: result.cellMeters,
      periods: result.periods,
      startPeriod: result.startPeriod,
    },
    parameters: {
      terrain: result.terrain.params,
      erosion: result.erosion.options,
      sedimentation: result.sedimentation.options,
      gold: result.gold.options,
      geomorphology: result.geomorphology.options,
      hydrology: result.hydrology.options,
    },
    summary: result.summary,
    validation: result.validation,
    conservation: result.conservation ?? null,
    warnings: result.warnings,
  };
  if (includeDetails) {
    snapshot.sources = result.gold.getSources().snapshot();
    snapshot.geomorphology = result.geomorphology.snapshot();
    snapshot.gold = result.gold.snapshot();
    snapshot.hydrology = result.hydrology.snapshot();
    snapshot.geology = {
      totals: result.geology.totals(),
      budgets: cloneBudgets(result.geology.budgets),
      eventCount: result.geology.events.length,
      eventsByType: countEvents(result.geology.events.all()),
      stratigraphy: result.summary.stratigraphy,
    };
  }
  return snapshot;
}

export function inspectV2Cell(result, cell) {
  if (!result || !result.geology) {
    throw new TypeError("résultat de simulation requis");
  }
  if (!Number.isInteger(cell) || cell < 0 || cell >= result.geology.cellCount) {
    throw new RangeError("cellule invalide");
  }
  const column = result.geology.getColumn(cell);
  const hydrology = result.hydrology.current;
  let goldFine = 0;
  let goldCoarse = 0;
  for (const stratum of column.strata) {
    goldFine += stratum.goldFine;
    goldCoarse += stratum.goldCoarse;
  }
  const alluvialThickness = column.surface - column.bedrockTop;
  const volume = alluvialThickness * result.geology.cellArea;
  const paleochannels = result.geomorphology
    .getPaleochannels()
    .filter((entry) => entry.cells.includes(cell))
    .map((entry) => entry.id);
  const terraces = result.geomorphology
    .getTerraces()
    .filter((entry) => entry.cells.includes(cell))
    .map((entry) => entry.id);
  return {
    cell,
    x: cell % result.geology.size,
    y: Math.floor(cell / result.geology.size),
    bedrockTop: column.bedrockTop,
    surface: column.surface,
    alluvialThickness,
    strata: column.strata,
    stratigraphicUnits: buildStratigraphicUnits(result.geology, { cell }),
    goldFine,
    goldCoarse,
    grade: volume > TOLERANCE.volume ? (goldFine + goldCoarse) / volume : 0,
    hydrology: {
      down: hydrology?.down?.[cell] ?? null,
      accum: hydrology?.accum?.[cell] ?? null,
      discharge: hydrology?.discharge?.[cell] ?? null,
      basinId: hydrology?.basinId?.[cell] ?? null,
      depressionId: hydrology?.depressionId?.[cell] ?? null,
      network: Boolean(hydrology?.network?.mask?.[cell]),
    },
    source: result.gold.getSources().get(cell),
    paleochannels,
    terraces,
  };
}

export function exportV2CellData(result) {
  if (!result || !result.geology) {
    throw new TypeError("résultat de simulation requis");
  }
  const { geology, hydrology, geomorphology } = result;
  const cellCount = geology.cellCount;
  const surface = new Float64Array(cellCount);
  const bedrockTop = new Float64Array(cellCount);
  const alluvialThickness = new Float64Array(cellCount);
  const goldFine = new Float64Array(cellCount);
  const goldCoarse = new Float64Array(cellCount);
  const grade = new Float64Array(cellCount);
  const paleochannelMask = new Uint8Array(cellCount);
  const terraceMask = new Uint8Array(cellCount);
  for (let cell = 0; cell < cellCount; cell++) {
    const column = geology.getColumn(cell);
    const thickness = column.surface - column.bedrockTop;
    let fine = 0;
    let coarse = 0;
    for (const stratum of column.strata) {
      fine += stratum.goldFine;
      coarse += stratum.goldCoarse;
    }
    surface[cell] = column.surface;
    bedrockTop[cell] = column.bedrockTop;
    alluvialThickness[cell] = thickness;
    goldFine[cell] = fine;
    goldCoarse[cell] = coarse;
    grade[cell] =
      thickness * geology.cellArea > TOLERANCE.volume
        ? (fine + coarse) / (thickness * geology.cellArea)
        : 0;
  }
  for (const paleochannel of geomorphology.getPaleochannels()) {
    for (const cell of paleochannel.cells) paleochannelMask[cell] = 1;
  }
  for (const terrace of geomorphology.getTerraces()) {
    for (const cell of terrace.cells) terraceMask[cell] = 1;
  }
  return {
    size: geology.size,
    cellMeters: geology.cellMeters,
    fields: {
      surface: Array.from(surface),
      bedrockTop: Array.from(bedrockTop),
      alluvialThickness: Array.from(alluvialThickness),
      goldFine: Array.from(goldFine),
      goldCoarse: Array.from(goldCoarse),
      grade: Array.from(grade),
      networkMask: Array.from(hydrology.current?.network?.mask ?? []),
      basinId: Array.from(hydrology.current?.basinId ?? []),
      paleochannelMask: Array.from(paleochannelMask),
      terraceMask: Array.from(terraceMask),
    },
  };
}

function validateSimulationStates(
  {
    geology,
    hydrology,
    erosion,
    sedimentation,
    geomorphology,
    gold,
    initialTotals,
    initialSourceTotals,
  },
  { period = null, samples = null } = {}
) {
  const issues = [];
  const checks = {};
  addValidation(issues, checks, "geology", () => geology.validate());
  addValidation(issues, checks, "hydrology", () => hydrology.validate());
  addValidation(issues, checks, "erosion", () => erosion.validate());
  addValidation(issues, checks, "sedimentation", () => sedimentation.validate());
  addValidation(issues, checks, "geomorphology", () =>
    geomorphology.validate()
  );
  addValidation(issues, checks, "gold", () => gold.validate({ samples }));

  for (let cell = 0; cell < geology.cellCount; cell++) {
    if (!Number.isFinite(geology.surface[cell])) {
      issues.push({ source: "surface", type: "nonFinite", cell });
      break;
    }
    if (!Number.isFinite(geology.bedrockTop[cell])) {
      issues.push({ source: "bedrockTop", type: "nonFinite", cell });
      break;
    }
    if (geology.surface[cell] < geology.bedrockTop[cell] - TOLERANCE.altitude) {
      issues.push({
        source: "surface",
        type: "belowBedrock",
        cell,
        surface: geology.surface[cell],
        bedrockTop: geology.bedrockTop[cell],
      });
      break;
    }
  }

  const inventory = gold.inventory();
  const sampleTotals = samples?.totals?.() ?? null;
  const sampledFine = sampleTotals?.extractedGoldFine ?? 0;
  const sampledCoarse = sampleTotals?.extractedGoldCoarse ?? 0;
  const expectedFine =
    inventory.initialFine -
    (inventory.storedFine +
      inventory.inTransitFine +
      inventory.exportedFine +
      inventory.pendingFine +
      inventory.sourceRemainingFine +
      sampledFine);
  const expectedCoarse =
    inventory.initialCoarse -
    (inventory.storedCoarse +
      inventory.inTransitCoarse +
      inventory.exportedCoarse +
      inventory.pendingCoarse +
      inventory.sourceRemainingCoarse +
      sampledCoarse);
  if (Math.abs(expectedFine) > TOLERANCE.gold) {
    issues.push({
      source: "gold",
      type: "inventoryFine",
      residual: expectedFine,
      inventory,
    });
  }
  if (Math.abs(expectedCoarse) > TOLERANCE.gold) {
    issues.push({
      source: "gold",
      type: "inventoryCoarse",
      residual: expectedCoarse,
      inventory,
    });
  }

  let conservation = null;
  if (initialTotals && initialSourceTotals) {
    try {
      conservation = computeConservationBalance({
        geology,
        transport: sedimentation.getTransport(),
        gold,
        initialTotals,
        initialSourceTotals,
        samples,
      });
      checks.conservation = conservation;
      if (!conservation.ok) {
        issues.push(
          ...conservation.issues.map((issue) => ({
            source: "conservation",
            ...issue,
          }))
        );
      }
    } catch (error) {
      checks.conservation = {
        ok: false,
        error: String(error?.message ?? error),
      };
      issues.push({
        source: "conservation",
        type: "validationError",
        error: String(error?.message ?? error),
      });
    }
  } else {
    checks.conservation = {
      ok: true,
      skipped: true,
      reason: "totaux initiaux absents",
    };
  }

  return {
    ok: issues.length === 0,
    issues,
    checks,
    period,
    inventory,
    conservation,
  };
}

function addValidation(issues, checks, source, validate) {
  try {
    const result = validate();
    checks[source] = result;
    if (!result?.ok) {
      issues.push(
        ...(result.issues ?? []).map((issue) => ({ source, ...issue }))
      );
    }
  } catch (error) {
    checks[source] = { ok: false, error: String(error?.message ?? error) };
    issues.push({
      source,
      type: "validationError",
      error: String(error?.message ?? error),
    });
  }
}

function normalizeSchedule(schedule, periods, startPeriod) {
  if (schedule == null) {
    return Array.from({ length: periods }, () => ({}));
  }
  if (Array.isArray(schedule)) {
    const keyed = schedule.every(
      (entry) => entry && Number.isInteger(entry.period)
    );
    return Array.from({ length: periods }, (_, index) => {
      const period = startPeriod + index;
      const entry = keyed
        ? schedule.find((candidate) => candidate.period === period)
        : schedule[index];
      if (entry == null) return {};
      if (typeof entry !== "object" || Array.isArray(entry)) {
        throw new TypeError("chaque entrée de schedule doit être un objet");
      }
      return entry;
    });
  }
  if (typeof schedule === "object") {
    return Array.from({ length: periods }, (_, index) => {
      const period = startPeriod + index;
      const entry = schedule[period] ?? schedule[String(period)] ?? {};
      if (typeof entry !== "object" || Array.isArray(entry)) {
        throw new TypeError("chaque entrée de schedule doit être un objet");
      }
      return entry;
    });
  }
  throw new TypeError("schedule doit être un tableau ou un objet");
}

function hydrologyOverrides(entry) {
  const overrides = { ...(entry.hydrology ?? {}) };
  if (entry.runoff !== undefined) overrides.runoff = entry.runoff;
  if (entry.channelThreshold !== undefined) {
    overrides.channelThreshold = entry.channelThreshold;
  }
  return overrides;
}

function summarizeErosion(result) {
  const record = result.record;
  return {
    cellsEroded: record.cellsEroded,
    lateralCellsEroded: record.lateralCellsEroded,
    sedimentRecords: record.sedimentRecords,
    removedBulkVolume: record.removedBulkVolume,
    removedBulkVolumePeriod: record.removedBulkVolumePeriod,
    removedBulkVolumeCumulative: record.removedBulkVolumeCumulative,
    removedSolidVolume: record.removedSolidVolume,
    removedMass: record.removedMass,
    removedGoldFine: record.removedGoldFine,
    removedGoldCoarse: record.removedGoldCoarse,
    beforeSurfaceHash: record.beforeSurfaceHash,
    afterSurfaceHash: record.afterSurfaceHash,
  };
}

function summarizeSedimentation(result) {
  const record = result.record;
  return {
    newSedimentRecords: record.newSedimentRecords,
    packetsRouted: record.packetsRouted,
    depositsCount: record.depositsCount,
    exportsCount: record.exportsCount,
    maxStepsReached: record.maxStepsReached,
    surfaceChanged: record.surfaceChanged,
    depositedBulkVolume: record.depositedBulkVolume,
    depositedBulkVolumePeriod: record.depositedBulkVolumePeriod,
    depositedBulkVolumeCumulative: record.depositedBulkVolumeCumulative,
    depositedSolidVolume: record.depositedSolidVolume,
    depositedMass: record.depositedMass,
    depositedGoldFine: record.depositedGoldFine,
    depositedGoldCoarse: record.depositedGoldCoarse,
    exportedBulkVolume: record.exportedBulkVolume,
    exportedBulkVolumePeriod: record.exportedBulkVolumePeriod,
    exportedBulkVolumeCumulative: record.exportedBulkVolumeCumulative,
    exportedGoldFine: record.exportedGoldFine,
    exportedGoldCoarse: record.exportedGoldCoarse,
    inTransitGoldFine: record.inTransitGoldFine,
    inTransitGoldCoarse: record.inTransitGoldCoarse,
  };
}

function summarizeRelease(record) {
  return {
    primaryFine: record.primaryFine,
    primaryCoarse: record.primaryCoarse,
    reworkedFine: record.reworkedFine,
    reworkedCoarse: record.reworkedCoarse,
    fromIndex: record.fromIndex,
    toIndex: record.toIndex,
    eventIds: record.eventIds.slice(),
  };
}

function summarizeConcentration(result) {
  return {
    trapCount: result.trapCount,
    cells: result.cells.slice(),
    movedFine: result.movedFine,
    movedCoarse: result.movedCoarse,
    eventId: result.eventId,
  };
}

function summarizeGeomorphologyResult(result, refresh) {
  return {
    createdPaleochannels: result.createdPaleochannels,
    createdTerraces: result.createdTerraces,
    updatedPaleochannels: result.updatedPaleochannels,
    updatedTerraces: result.updatedTerraces,
    paleochannels: result.paleochannels.length,
    terraces: result.terraces.length,
    refreshed: Boolean(refresh),
  };
}

function buildWarnings(summary, result) {
  const warnings = [];
  if (summary.sources.count === 0) {
    warnings.push({
      code: "noSources",
      message: "aucune source aurifère placée",
    });
  }
  const released =
    summary.gold.sourceReleasedFine + summary.gold.sourceReleasedCoarse;
  if (summary.sources.count > 0 && released <= TOLERANCE.gold) {
    warnings.push({
      code: "noGoldRelease",
      message: "aucune libération d'or depuis les sources",
    });
  }
  if (summary.gold.storedTotal <= TOLERANCE.gold) {
    warnings.push({
      code: "noStoredGold",
      message: "aucun or stocké dans les strates",
    });
  }
  if (summary.hydrology.networkCells === 0) {
    warnings.push({
      code: "noNetwork",
      message: "aucun réseau hydrographique détecté",
    });
  }
  if (summary.relief.cellsWithAlluvium === 0) {
    warnings.push({
      code: "noAlluvium",
      message: "aucune alluvion déposée",
    });
  }
  if (summary.periods > 1 && summary.geomorphology.paleochannels === 0) {
    warnings.push({
      code: "noPaleochannel",
      message: "aucun paléochenal formé sur l'histoire simulée",
    });
  }
  if (summary.periods > 1 && summary.geomorphology.terraces === 0) {
    warnings.push({
      code: "noTerrace",
      message: "aucune terrasse formée sur l'histoire simulée",
    });
  }
  const totalGold =
    summary.gold.sourceReleasedFine +
    summary.gold.sourceReleasedCoarse +
    summary.gold.initialFine +
    summary.gold.initialCoarse;
  if (totalGold > TOLERANCE.gold && summary.gold.exportedGold / totalGold > 0.9) {
    warnings.push({
      code: "highGoldExport",
      message: "plus de 90 % de l'or initial est exporté hors du domaine",
    });
  }
  if (summary.gold.pendingGold > TOLERANCE.gold) {
    warnings.push({
      code: "pendingGold",
      message: "de l'or reste en attente d'ingestion M4",
    });
  }
  if (result.initial.initialFillCells === 0) {
    warnings.push({
      code: "noInitialFill",
      message: "aucune couche alluviale initiale",
    });
  }
  return warnings;
}

function countMask(mask) {
  if (!mask) return 0;
  let count = 0;
  for (let index = 0; index < mask.length; index++) {
    if (mask[index]) count++;
  }
  return count;
}

function countEvents(events) {
  const counts = {};
  for (const event of events) {
    const key = event.type ?? "unknown";
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

function countBy(entries, key) {
  const counts = {};
  for (const entry of entries) {
    const value = entry[key];
    const label = String(value);
    counts[label] = (counts[label] ?? 0) + 1;
  }
  return counts;
}

function maxOf(array) {
  if (!array) return 0;
  let maximum = 0;
  for (let index = 0; index < array.length; index++) {
    if (array[index] > maximum) maximum = array[index];
  }
  return maximum;
}

function percentiles(values) {
  if (values.length === 0) {
    return { p50: 0, p90: 0, p99: 0, max: 0 };
  }
  const sorted = values.slice().sort((a, b) => a - b);
  return {
    p50: percentile(sorted, 0.5),
    p90: percentile(sorted, 0.9),
    p99: percentile(sorted, 0.99),
    max: sorted[sorted.length - 1],
  };
}

function percentile(sorted, ratio) {
  if (sorted.length === 0) return 0;
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.floor((sorted.length - 1) * ratio))
  );
  return sorted[index];
}

function cloneBudgets(budgets) {
  return {
    sediment: { ...budgets.sediment },
    gold: { ...budgets.gold },
    bedrock: { ...budgets.bedrock },
    sample: { ...budgets.sample },
  };
}

function defaultChannelThreshold(size) {
  return Math.max(4, Math.floor((size * size) / 4096));
}

function validateSimulationOptions(params) {
  if (!Number.isInteger(params.size) || params.size < 4) {
    throw new RangeError("size doit être un entier >= 4");
  }
  if (!Number.isFinite(params.cellMeters) || params.cellMeters <= 0) {
    throw new RangeError("cellMeters doit être un nombre fini > 0");
  }
  if (!Number.isInteger(params.periods) || params.periods < 0) {
    throw new RangeError("periods doit être un entier >= 0");
  }
  if (!Number.isInteger(params.startPeriod) || params.startPeriod < 1) {
    throw new RangeError("startPeriod doit être un entier >= 1");
  }
  if (!Number.isFinite(params.runoff) || params.runoff < 0) {
    throw new RangeError("runoff doit être un nombre fini >= 0");
  }
  if (
    params.channelThreshold != null &&
    (!Number.isInteger(params.channelThreshold) || params.channelThreshold < 1)
  ) {
    throw new RangeError("channelThreshold doit être un entier >= 1 ou null");
  }
}

function nowMs() {
  return globalThis.performance &&
    typeof globalThis.performance.now === "function"
    ? globalThis.performance.now()
    : Date.now();
}
