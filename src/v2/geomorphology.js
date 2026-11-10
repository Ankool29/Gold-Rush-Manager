import {
  GEOMORPHOLOGY_DEFAULTS,
  LITHO,
  PROCESS,
  TERRACE_TYPE,
  TOLERANCE,
} from "./constants.js";

const DIR_DX = [-1, 0, 1, -1, 1, -1, 0, 1];
const DIR_DY = [-1, -1, -1, 0, 0, 1, 1, 1];
const SQRT2 = Math.SQRT2;
const CHANNEL_PROCESSES = new Set([PROCESS.CHANNEL, PROCESS.BAR]);
const ALLUVIAL_PROCESSES = new Set([
  PROCESS.CHANNEL,
  PROCESS.BAR,
  PROCESS.OVERBANK,
]);

export function detectAbandonedReaches({
  previous,
  next,
  options = {},
} = {}) {
  validateHydrologyView(previous, "previous");
  validateHydrologyView(next, "next");
  if (previous.cellCount !== next.cellCount) {
    throw new RangeError("les hydrologies précédente et suivante n'ont pas la même taille");
  }

  const config = { ...GEOMORPHOLOGY_DEFAULTS, ...options };
  const cellCount = next.cellCount;
  const candidate = new Uint8Array(cellCount);
  const incoming = buildIncoming(previous.down, cellCount);

  for (let cell = 0; cell < cellCount; cell++) {
    if (!isActive(previous, cell) || isActive(next, cell)) continue;
    const residualLimit =
      previous.discharge[cell] * config.maxResidualDischargeFraction;
    if (next.discharge[cell] > residualLimit) continue;
    candidate[cell] = 1;
  }

  const visited = new Uint8Array(cellCount);
  const reaches = [];
  for (let start = 0; start < cellCount; start++) {
    if (!candidate[start] || visited[start]) continue;
    const cells = collectComponent(start, candidate, visited, next.size);
    if (cells.length < config.minAbandonedReachLength) continue;

    const change = analyzeFlowChange(cells, previous, next, incoming);
    if (config.requireFlowChange && !change.flowChanged) continue;

    const path = orderReachPath(cells, previous);
    const geometry = summarizeGeometry({
      cells,
      path,
      previous,
      next,
      cellMeters: next.cellMeters,
    });
    reaches.push({
      ...geometry,
      cause: change.basinChanged ? "capture" : "avulsion",
      flowChangedCells: change.flowChangedCells,
      basinChangedCells: change.basinChangedCells,
      basinIds: uniqueSorted(cells.map((cell) => previous.basinId[cell])),
    });
  }

  reaches.sort((a, b) => a.cells[0] - b.cells[0] || b.cells.length - a.cells.length);
  return { reaches, config };
}

export function describePaleochannelCells({
  geology,
  cells,
  activeFrom,
  activeTo,
  options = {},
} = {}) {
  validateGeology(geology);
  validateCells(cells, geology.cellCount);
  const config = { ...GEOMORPHOLOGY_DEFAULTS, ...options };
  const cellTopAltitudes = [];
  const cellSurfaceTrace = [];
  const bodyEventIds = new Set();
  const fillStrata = [];
  const gravelCells = [];
  const bedrockContactCells = [];
  let goldFine = 0;
  let goldCoarse = 0;

  for (const cell of cells) {
    const column = geology.getColumn(cell);
    const body = collectChannelBody(column, {
      activeFrom,
      activeTo,
      options: config,
    });
    const top = body.found ? body.topAltitude : column.surface;
    cellTopAltitudes.push(top);
    cellSurfaceTrace.push(!body.found);
    if (body.found) {
      for (const eventId of body.bodyEventIds) bodyEventIds.add(eventId);
      fillStrata.push(...body.fillStrata);
      if (body.gravel) gravelCells.push(cell);
      if (body.bedrockContact) bedrockContactCells.push(cell);
      goldFine += body.goldFine;
      goldCoarse += body.goldCoarse;
    }
  }

  return {
    cellTopAltitudes,
    cellSurfaceTrace,
    bodyEventIds: Array.from(bodyEventIds).sort((a, b) => a - b),
    fillStrata: mergeStrataSummaries(fillStrata),
    gravelCells,
    bedrockContactCells,
    goldFine,
    goldCoarse,
  };
}

export function analyzePaleochannelPreservation({
  geology,
  hydrology,
  structure,
  period,
  options = {},
} = {}) {
  validateGeology(geology);
  validateHydrologyView(hydrology, "hydrology");
  if (!structure || !Array.isArray(structure.cells)) {
    throw new TypeError("structure de paléochenal invalide");
  }
  const config = { ...GEOMORPHOLOGY_DEFAULTS, ...options };
  const preservedCells = [];
  const erodedCells = [];
  const buriedCells = [];
  const visibleCells = [];
  const activeCells = [];
  const recutCells = [];
  const bodyEventIds = new Set(structure.bodyEventIds ?? []);
  const fillStrata = [];
  const coverStrata = [];
  const gravelCells = [];
  const bedrockContactCells = [];
  let goldFine = 0;
  let goldCoarse = 0;
  let bodyTopSum = 0;
  let bodyBottomSum = 0;
  let bodyThicknessSum = 0;
  let bodyCount = 0;
  let coverSum = 0;
  let maxBurialDepth = 0;

  for (let index = 0; index < structure.cells.length; index++) {
    const cell = structure.cells[index];
    const column = geology.getColumn(cell);
    const initialTop = structure.cellTopAltitudes?.[index] ?? column.surface;
    const surfaceTrace = structure.cellSurfaceTrace?.[index] === true;
    const body = collectChannelBody(column, {
      activeFrom: structure.activeFrom,
      activeTo: structure.activeTo,
      bodyEventIds: structure.bodyEventIds,
      options: config,
    });

    let preserved = false;
    let topAltitude = initialTop;
    let bottomAltitude = initialTop;
    let bodyThickness = 0;
    let coverThickness = 0;

    if (body.found) {
      preserved = body.thickness > config.minBodyThickness;
      topAltitude = body.topAltitude;
      bottomAltitude = body.bottomAltitude;
      bodyThickness = body.thickness;
      coverThickness = Math.max(0, column.surface - topAltitude);
      if (preserved) {
        for (const eventId of body.bodyEventIds) bodyEventIds.add(eventId);
        fillStrata.push(...body.fillStrata);
        coverStrata.push(...body.coverStrata);
        if (body.gravel) gravelCells.push(cell);
        if (body.bedrockContact) bedrockContactCells.push(cell);
        goldFine += body.goldFine;
        goldCoarse += body.goldCoarse;
        bodyTopSum += topAltitude;
        bodyBottomSum += bottomAltitude;
        bodyThicknessSum += bodyThickness;
        bodyCount++;
      }
    } else if (surfaceTrace) {
      const delta = column.surface - initialTop;
      preserved =
        delta <= config.surfacePreservationTolerance &&
        delta >= -config.maxSurfaceErosion;
      coverThickness = Math.max(0, delta);
    }

    if (preserved) {
      preservedCells.push(cell);
      coverSum += coverThickness;
      if (coverThickness > config.coverVisibilityTolerance) {
        buriedCells.push(cell);
      } else {
        visibleCells.push(cell);
      }
      if (coverThickness > maxBurialDepth) maxBurialDepth = coverThickness;
    } else {
      erodedCells.push(cell);
    }

    if (isActive(hydrology, cell)) {
      activeCells.push(cell);
      if (period > structure.abandonedPeriod) recutCells.push(cell);
    }
  }

  const preservedFraction =
    structure.cells.length > 0
      ? preservedCells.length / structure.cells.length
      : 0;
  return {
    preservedCells,
    erodedCells,
    buriedCells,
    visibleCells,
    activeCells,
    recutCells,
    burialDepth:
      preservedCells.length > 0 ? coverSum / preservedCells.length : 0,
    maxBurialDepth,
    preservedFraction,
    bodyEventIds: Array.from(bodyEventIds).sort((a, b) => a - b),
    fillStrata: mergeStrataSummaries(fillStrata),
    coverStrata: mergeStrataSummaries(coverStrata),
    gravelCells: uniqueSorted(gravelCells),
    bedrockContactCells: uniqueSorted(bedrockContactCells),
    goldFine,
    goldCoarse,
    bodyTopAltitude: bodyCount > 0 ? bodyTopSum / bodyCount : null,
    bodyBottomAltitude: bodyCount > 0 ? bodyBottomSum / bodyCount : null,
    bodyThickness: bodyCount > 0 ? bodyThicknessSum / bodyCount : 0,
  };
}

export function detectTerraceCandidates({
  geology,
  hydrology,
  paleochannel,
  options = {},
} = {}) {
  validateGeology(geology);
  validateHydrologyView(hydrology, "hydrology");
  if (!paleochannel || !Array.isArray(paleochannel.cells)) {
    throw new TypeError("paléochenal invalide");
  }
  const config = { ...GEOMORPHOLOGY_DEFAULTS, ...options };
  const referenceAltitude = findActiveReference({
    geology,
    hydrology,
    cells: paleochannel.cells,
    config,
  });
  if (referenceAltitude == null) return [];

  const candidates = [];
  for (const cell of paleochannel.cells) {
    const column = geology.getColumn(cell);
    const surface = collectTerraceSurface(column, {
      activeFrom: paleochannel.activeFrom,
      abandonedPeriod: paleochannel.abandonedPeriod,
      options: config,
    });
    if (!Number.isFinite(surface.surfaceAltitude)) continue;
    const relativeHeight = surface.surfaceAltitude - referenceAltitude;
    if (relativeHeight < config.terraceMinRiserHeight) continue;
    candidates.push({
      cell,
      surfaceAltitude: surface.surfaceAltitude,
      surfaceEventId: surface.surfaceEventId,
      alluvialThickness: surface.alluvialThickness,
      bedrockContact: surface.bedrockContact,
      relativeHeight,
    });
  }

  candidates.sort(
    (a, b) => a.surfaceAltitude - b.surfaceAltitude || a.cell - b.cell
  );
  const groups = [];
  for (const candidate of candidates) {
    let group = groups[groups.length - 1];
    if (
      !group ||
      Math.abs(candidate.surfaceAltitude - group.referenceAltitude) >
        config.terraceSurfaceTolerance
    ) {
      group = { referenceAltitude: candidate.surfaceAltitude, entries: [] };
      groups.push(group);
    }
    group.entries.push(candidate);
  }

  const terraces = [];
  for (const group of groups) {
    if (group.entries.length < config.terraceMinCells) continue;
    const entries = group.entries.slice().sort((a, b) => a.cell - b.cell);
    const accumulationCount = entries.filter(
      (entry) => entry.alluvialThickness > config.terraceMinAlluvialThickness
    ).length;
    const type =
      accumulationCount === entries.length
        ? TERRACE_TYPE.ACCUMULATION
        : accumulationCount === 0
          ? TERRACE_TYPE.EROSION
          : TERRACE_TYPE.MIXED;
    terraces.push({
      cells: entries.map((entry) => entry.cell),
      cellSurfaceAltitudes: entries.map((entry) => entry.surfaceAltitude),
      cellSurfaceEventIds: entries.map((entry) => entry.surfaceEventId),
      cellAlluvialThicknesses: entries.map((entry) => entry.alluvialThickness),
      surfaceAltitude: mean(entries.map((entry) => entry.surfaceAltitude)),
      relativeHeight: mean(entries.map((entry) => entry.relativeHeight)),
      alluvialThickness: mean(entries.map((entry) => entry.alluvialThickness)),
      bedrockContactCells: entries
        .filter((entry) => entry.bedrockContact)
        .map((entry) => entry.cell),
      type,
      age: paleochannel.abandonedPeriod,
      paleochannelId: paleochannel.id,
    });
  }
  return terraces;
}

export function analyzeTerracePreservation({
  geology,
  hydrology,
  terrace,
  period,
  options = {},
} = {}) {
  validateGeology(geology);
  validateHydrologyView(hydrology, "hydrology");
  if (!terrace || !Array.isArray(terrace.cells)) {
    throw new TypeError("terrasse invalide");
  }
  const config = { ...GEOMORPHOLOGY_DEFAULTS, ...options };
  const preservedCells = [];
  const erodedCells = [];
  const buriedCells = [];
  const visibleCells = [];
  const activeCells = [];
  const recutCells = [];
  let coverSum = 0;
  let maxBurialDepth = 0;

  for (let index = 0; index < terrace.cells.length; index++) {
    const cell = terrace.cells[index];
    const column = geology.getColumn(cell);
    const eventId = terrace.cellSurfaceEventIds?.[index] ?? null;
    const storedAltitude = terrace.cellSurfaceAltitudes?.[index] ?? column.surface;
    let preserved = false;
    let topAltitude = storedAltitude;
    let coverThickness = 0;

    if (eventId != null) {
      const stratum = findStratumByEventId(column, eventId);
      if (stratum) {
        preserved = stratum.thickness > config.minBodyThickness;
        topAltitude = stratum.topAltitude;
        coverThickness = Math.max(0, column.surface - topAltitude);
      } else if (terrace.type !== TERRACE_TYPE.ACCUMULATION) {
        const delta = column.surface - storedAltitude;
        preserved = delta >= -config.maxSurfaceErosion;
        coverThickness = Math.max(0, delta);
      }
    } else {
      const delta = column.surface - storedAltitude;
      preserved = delta >= -config.maxSurfaceErosion;
      coverThickness = Math.max(0, delta);
    }

    if (preserved) {
      preservedCells.push(cell);
      coverSum += coverThickness;
      if (coverThickness > config.coverVisibilityTolerance) {
        buriedCells.push(cell);
      } else {
        visibleCells.push(cell);
      }
      if (coverThickness > maxBurialDepth) maxBurialDepth = coverThickness;
    } else {
      erodedCells.push(cell);
    }

    if (isActive(hydrology, cell)) {
      activeCells.push(cell);
      if (period > terrace.age) recutCells.push(cell);
    }
  }

  return {
    preservedCells,
    erodedCells,
    buriedCells,
    visibleCells,
    activeCells,
    recutCells,
    burialDepth:
      preservedCells.length > 0 ? coverSum / preservedCells.length : 0,
    maxBurialDepth,
    preservedFraction:
      terrace.cells.length > 0
        ? preservedCells.length / terrace.cells.length
        : 0,
  };
}

export function collectChannelBody(column, {
  activeFrom,
  activeTo,
  bodyEventIds = null,
  options = {},
} = {}) {
  if (!column || !Array.isArray(column.strata)) {
    throw new TypeError("colonne géologique invalide");
  }
  const config = { ...GEOMORPHOLOGY_DEFAULTS, ...options };
  const eventIds =
    bodyEventIds && bodyEventIds.length > 0
      ? new Set(bodyEventIds)
      : null;
  const candidates = column.strata.filter((stratum) => {
    if (!(stratum.thickness > config.minBodyThickness)) return false;
    if (eventIds) return eventIds.has(stratum.eventId);
    return (
      stratum.period >= activeFrom &&
      stratum.period <= activeTo &&
      CHANNEL_PROCESSES.has(stratum.process)
    );
  });

  if (candidates.length === 0) {
    return {
      found: false,
      bodyEventIds: [],
      fillStrata: [],
      coverStrata: [],
      topAltitude: null,
      bottomAltitude: null,
      thickness: 0,
      coverThickness: 0,
      goldFine: 0,
      goldCoarse: 0,
      gravel: false,
      bedrockContact: false,
    };
  }

  const topAltitude = Math.max(...candidates.map((stratum) => stratum.topAltitude));
  const bottomAltitude = Math.min(
    ...candidates.map((stratum) => stratum.bottomAltitude)
  );
  const thickness = topAltitude - bottomAltitude;
  const coverStrata = column.strata.filter(
    (stratum) =>
      stratum.thickness > config.minBodyThickness &&
      stratum.topAltitude > topAltitude + TOLERANCE.altitude
  );
  const coverThickness = coverStrata.reduce(
    (sum, stratum) => sum + stratum.thickness,
    0
  );
  const goldFine = candidates.reduce(
    (sum, stratum) => sum + stratum.goldFine,
    0
  );
  const goldCoarse = candidates.reduce(
    (sum, stratum) => sum + stratum.goldCoarse,
    0
  );

  return {
    found: true,
    bodyEventIds: uniqueSorted(candidates.map((stratum) => stratum.eventId)),
    fillStrata: summarizeStrata(candidates),
    coverStrata: summarizeStrata(coverStrata),
    topAltitude,
    bottomAltitude,
    thickness,
    coverThickness,
    goldFine,
    goldCoarse,
    gravel: candidates.some((stratum) => stratum.litho === LITHO.GRAVEL),
    bedrockContact:
      bottomAltitude <= column.bedrockTop + config.contactTolerance,
  };
}

export function collectTerraceSurface(column, {
  activeFrom,
  abandonedPeriod,
  options = {},
} = {}) {
  if (!column || !Array.isArray(column.strata)) {
    throw new TypeError("colonne géologique invalide");
  }
  const config = { ...GEOMORPHOLOGY_DEFAULTS, ...options };
  let candidates = column.strata.filter(
    (stratum) =>
      stratum.thickness > config.minBodyThickness &&
      stratum.period >= activeFrom &&
      stratum.period <= abandonedPeriod &&
      ALLUVIAL_PROCESSES.has(stratum.process)
  );
  if (candidates.length === 0) {
    candidates = column.strata.filter(
      (stratum) =>
        stratum.thickness > config.minBodyThickness &&
        stratum.period <= abandonedPeriod &&
        ALLUVIAL_PROCESSES.has(stratum.process)
    );
  }
  if (candidates.length === 0) {
    return {
      hasAlluvial: false,
      surfaceAltitude: column.surface,
      surfaceEventId: null,
      alluvialThickness: 0,
      bedrockContact:
        column.surface <= column.bedrockTop + config.contactTolerance,
    };
  }
  const top = candidates.reduce((best, stratum) =>
    stratum.topAltitude > best.topAltitude ? stratum : best
  );
  return {
    hasAlluvial: true,
    surfaceAltitude: top.topAltitude,
    surfaceEventId: top.eventId,
    alluvialThickness: candidates.reduce(
      (sum, stratum) => sum + stratum.thickness,
      0
    ),
    bedrockContact:
      top.bottomAltitude <= column.bedrockTop + config.contactTolerance,
  };
}

export function isActive(hydrology, cell) {
  return Boolean(
    hydrology.network?.mask?.[cell] &&
      hydrology.discharge?.[cell] > TOLERANCE.water
  );
}

export function summarizeStrata(strata) {
  const map = new Map();
  for (const stratum of strata) {
    const key = `${stratum.eventId}:${stratum.process}:${stratum.litho}`;
    let entry = map.get(key);
    if (!entry) {
      entry = {
        eventId: stratum.eventId,
        period: stratum.period,
        process: stratum.process,
        litho: stratum.litho,
        thickness: 0,
        goldFine: 0,
        goldCoarse: 0,
        porosityWeighted: 0,
      };
      map.set(key, entry);
    }
    entry.thickness += stratum.thickness;
    entry.goldFine += stratum.goldFine;
    entry.goldCoarse += stratum.goldCoarse;
    entry.porosityWeighted += stratum.porosity * stratum.thickness;
    if (stratum.period > entry.period) entry.period = stratum.period;
  }
  return Array.from(map.values())
    .map((entry) => ({
      eventId: entry.eventId,
      period: entry.period,
      process: entry.process,
      litho: entry.litho,
      thickness: entry.thickness,
      porosity:
        entry.thickness > 0
          ? entry.porosityWeighted / entry.thickness
          : 0,
      goldFine: entry.goldFine,
      goldCoarse: entry.goldCoarse,
    }))
    .sort(
      (a, b) =>
        a.eventId - b.eventId ||
        a.process - b.process ||
        a.litho - b.litho
    );
}

function mergeStrataSummaries(entries) {
  const map = new Map();
  for (const entry of entries) {
    const key = `${entry.eventId}:${entry.process}:${entry.litho}`;
    let current = map.get(key);
    if (!current) {
      current = {
        eventId: entry.eventId,
        period: entry.period,
        process: entry.process,
        litho: entry.litho,
        thickness: 0,
        goldFine: 0,
        goldCoarse: 0,
        porosityWeighted: 0,
      };
      map.set(key, current);
    }
    current.thickness += entry.thickness;
    current.goldFine += entry.goldFine;
    current.goldCoarse += entry.goldCoarse;
    current.porosityWeighted += entry.porosity * entry.thickness;
    if (entry.period > current.period) current.period = entry.period;
  }
  return Array.from(map.values())
    .map((entry) => ({
      eventId: entry.eventId,
      period: entry.period,
      process: entry.process,
      litho: entry.litho,
      thickness: entry.thickness,
      porosity:
        entry.thickness > 0
          ? entry.porosityWeighted / entry.thickness
          : 0,
      goldFine: entry.goldFine,
      goldCoarse: entry.goldCoarse,
    }))
    .sort(
      (a, b) =>
        a.eventId - b.eventId ||
        a.process - b.process ||
        a.litho - b.litho
    );
}

function findStratumByEventId(column, eventId) {
  for (let index = column.strata.length - 1; index >= 0; index--) {
    const stratum = column.strata[index];
    if (stratum.eventId === eventId && stratum.thickness > 0) {
      return stratum;
    }
  }
  return null;
}

function findActiveReference({ geology, hydrology, cells, config }) {
  const size = hydrology.size;
  let best = Infinity;
  for (const cell of cells) {
    const x = cell % size;
    const y = (cell - x) / size;
    for (let dy = -config.terraceSearchRadius; dy <= config.terraceSearchRadius; dy++) {
      for (let dx = -config.terraceSearchRadius; dx <= config.terraceSearchRadius; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const neighbor = ny * size + nx;
        if (!isActive(hydrology, neighbor)) continue;
        if (geology.surface[neighbor] < best) best = geology.surface[neighbor];
      }
    }

    let current = cell;
    for (let steps = 0; steps < hydrology.cellCount; steps++) {
      const receiver = hydrology.down[current];
      if (receiver < 0) break;
      current = receiver;
      if (isActive(hydrology, current)) {
        if (geology.surface[current] < best) best = geology.surface[current];
        break;
      }
    }
  }
  return best === Infinity ? null : best;
}

function analyzeFlowChange(cells, previous, next, incoming) {
  let flowChanged = false;
  let basinChanged = false;
  const flowChangedCells = [];
  const basinChangedCells = [];
  for (const cell of cells) {
    let changed = false;
    if (previous.down[cell] !== next.down[cell]) changed = true;
    if (previous.basinId[cell] !== next.basinId[cell]) {
      basinChanged = true;
      basinChangedCells.push(cell);
      changed = true;
    }
    for (const upstream of incoming[cell]) {
      if (next.down[upstream] !== cell) changed = true;
    }
    if (changed) {
      flowChanged = true;
      flowChangedCells.push(cell);
    }
  }
  return {
    flowChanged,
    basinChanged,
    flowChangedCells: uniqueSorted(flowChangedCells),
    basinChangedCells: uniqueSorted(basinChangedCells),
  };
}

function summarizeGeometry({ cells, path, previous, next, cellMeters }) {
  const size = next.size;
  let sumX = 0;
  let sumY = 0;
  for (const cell of cells) {
    const x = cell % size;
    sumX += x;
    sumY += (cell - x) / size;
  }
  const area = cells.length * next.cellArea;
  const length = pathLength(path, size, cellMeters);
  const width = area / Math.max(length, cellMeters);
  const discharges = cells.map((cell) => previous.discharge[cell]);
  const accums = cells.map((cell) => previous.accum[cell]);
  return {
    cells: cells.slice(),
    path: path.slice(),
    area,
    length,
    width,
    centroid: {
      x: sumX / cells.length,
      y: sumY / cells.length,
    },
    meanDischarge: mean(discharges),
    maxDischarge: Math.max(...discharges),
    meanAccum: mean(accums),
    maxAccum: Math.max(...accums),
  };
}

function orderReachPath(cells, hydrology) {
  const set = new Set(cells);
  const incoming = new Set();
  for (const cell of cells) {
    const receiver = hydrology.down[cell];
    if (receiver >= 0 && set.has(receiver)) incoming.add(receiver);
  }
  const heads = cells
    .filter((cell) => !incoming.has(cell))
    .sort((a, b) => a - b);
  const path = [];
  const used = new Set();
  for (const head of heads) {
    let current = head;
    while (current >= 0 && set.has(current) && !used.has(current)) {
      path.push(current);
      used.add(current);
      current = hydrology.down[current];
    }
  }
  const rest = cells
    .filter((cell) => !used.has(cell))
    .sort(
      (a, b) =>
        hydrology.accum[a] - hydrology.accum[b] || a - b
    );
  path.push(...rest);
  return path;
}

function pathLength(path, size, cellMeters) {
  if (path.length <= 1) return cellMeters;
  let length = 0;
  for (let index = 1; index < path.length; index++) {
    const previous = path[index - 1];
    const current = path[index];
    const px = previous % size;
    const py = (previous - px) / size;
    const cx = current % size;
    const cy = (current - cx) / size;
    const diagonal = Math.abs(px - cx) === 1 && Math.abs(py - cy) === 1;
    length += diagonal ? cellMeters * SQRT2 : cellMeters;
  }
  return length;
}

function collectComponent(start, candidate, visited, size) {
  const cells = [];
  const stack = [start];
  visited[start] = 1;
  while (stack.length > 0) {
    const cell = stack.pop();
    cells.push(cell);
    const x = cell % size;
    const y = (cell - x) / size;
    for (let direction = 0; direction < DIR_DX.length; direction++) {
      const nx = x + DIR_DX[direction];
      const ny = y + DIR_DY[direction];
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      const neighbor = ny * size + nx;
      if (!candidate[neighbor] || visited[neighbor]) continue;
      visited[neighbor] = 1;
      stack.push(neighbor);
    }
  }
  cells.sort((a, b) => a - b);
  return cells;
}

function buildIncoming(down, cellCount) {
  const incoming = Array.from({ length: cellCount }, () => []);
  for (let cell = 0; cell < cellCount; cell++) {
    const receiver = down[cell];
    if (receiver >= 0 && receiver < cellCount) incoming[receiver].push(cell);
  }
  return incoming;
}

function uniqueSorted(values) {
  return Array.from(new Set(values)).sort((a, b) => a - b);
}

function mean(values) {
  if (values.length === 0) return 0;
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}

function validateGeology(geology) {
  if (!geology || typeof geology.getColumn !== "function") {
    throw new TypeError("geology doit exposer getColumn()");
  }
  if (!Number.isInteger(geology.cellCount) || geology.cellCount <= 0) {
    throw new RangeError("geology.cellCount invalide");
  }
}

function validateHydrologyView(hydrology, name) {
  if (!hydrology || typeof hydrology !== "object") {
    throw new TypeError(`${name} est requis`);
  }
  if (!Number.isInteger(hydrology.size) || hydrology.size <= 0) {
    throw new RangeError(`${name}.size invalide`);
  }
  if (hydrology.cellCount !== hydrology.size * hydrology.size) {
    throw new RangeError(`${name}.cellCount invalide`);
  }
  for (const field of ["down", "filled", "accum", "discharge", "basinId"]) {
    if (!hydrology[field] || hydrology[field].length !== hydrology.cellCount) {
      throw new TypeError(`${name}.${field} invalide`);
    }
  }
  if (
    !hydrology.network ||
    !hydrology.network.mask ||
    hydrology.network.mask.length !== hydrology.cellCount
  ) {
    throw new TypeError(`${name}.network.mask invalide`);
  }
}

function validateCells(cells, cellCount) {
  if (!Array.isArray(cells)) {
    throw new TypeError("cells doit être un tableau");
  }
  for (const cell of cells) {
    if (!Number.isInteger(cell) || cell < 0 || cell >= cellCount) {
      throw new RangeError(`cellule invalide: ${cell}`);
    }
  }
}
