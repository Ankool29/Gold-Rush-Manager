import { TOLERANCE } from "./constants.js";
import { hashArray } from "../audit/ledger.js";

const DIR_DX = [-1, 0, 1, -1, 1, -1, 0, 1];
const DIR_DY = [-1, -1, -1, 0, 0, 1, 1, 1];
const SQRT2 = Math.SQRT2;
const DEFAULT_EPSILON = 1e-4;
const DEPRESSION_TOLERANCE = 1e-6;
const FLOW_SUM_TOLERANCE = 1e-4;

export function computeHydrology({
  surface,
  size,
  cellMeters = 1,
  boundary = "open",
  outlets = null,
  epsilon = DEFAULT_EPSILON,
  channelThreshold = null,
  artifactVolume = 1e-3,
  flowExponent = 1.1,
  minSlope = 1e-9,
  runoff = 1,
} = {}) {
  validateInputs({ surface, size, cellMeters, boundary, epsilon, channelThreshold, artifactVolume, flowExponent, minSlope, runoff });

  const cellCount = size * size;
  const cellArea = cellMeters * cellMeters;
  if (!Number.isFinite(cellArea) || !(cellArea > 0)) {
    throw new RangeError("surface de cellule hydrologique non représentable");
  }
  // Limite de précision conservée : l'hydrologie travaille sur une copie
  // Float32 de la surface, même lorsque GeologyState.surface est en Float64.
  // Les variations d'altitude inférieures à l'ULP Float32 ne sont donc pas
  // visibles par l'hydrologie avant de s'accumuler.
  const surfaceCopy = Float32Array.from(surface);
  if (!surfaceCopy.every(Number.isFinite)) {
    throw new RangeError("conversion de surface Float32 non finie");
  }
  const { list: outletList, mask: outletMask } = normalizeOutlets({ outlets, boundary, size, cellCount });

  const filled = new Float64Array(cellCount);
  if (outletList.length > 0) {
    priorityFlood({ surface: surfaceCopy, size, filled, seeds: outletList, epsilon });
  } else {
    filled.set(surfaceCopy);
  }

  if (!filled.every(Number.isFinite)) {
    throw new RangeError("altitude hydrologique remplie non finie");
  }
  const { down, flowWeights, flowDirs, sinkMask } = computeFlow({
    surface: surfaceCopy,
    filled,
    size,
    cellMeters,
    outletMask,
    flowExponent,
    minSlope,
  });

  const { accum, orderDescending } = accumulateFlow({ size, filled, down, flowWeights });
  const discharge = new Float64Array(cellCount);
  for (let i = 0; i < cellCount; i++) discharge[i] = accum[i] * cellArea * runoff;

  const {
    basinId,
    basins,
    outletCells,
    sinkCells,
    mainOutlet,
    mainSink,
  } = computeBasins({
    size,
    cellCount,
    cellArea,
    runoff,
    filled,
    down,
    accum,
    outletMask,
    orderDescending,
  });

  const {
    depressionId,
    depressionMask,
    depressions,
  } = computeDepressions({
    surface: surfaceCopy,
    filled,
    size,
    cellCount,
    cellArea,
    down,
    basinId,
    outletMask,
    seeded: outletList.length > 0,
    epsilon,
    artifactVolume,
  });

  const network = computeNetwork({
    size,
    cellCount,
    cellArea,
    runoff,
    down,
    accum,
    channelThreshold,
  });

  const balance = computeWaterBalance({
    cellCount,
    cellArea,
    runoff,
    accum,
    outletCells,
    sinkCells,
  });

  const metrics = computeMetrics({
    size,
    cellCount,
    cellMeters,
    cellArea,
    boundary,
    runoff,
    surface: surfaceCopy,
    accum,
    outletCells,
    sinkCells,
    basins,
    depressions,
    network,
    channelThreshold: network.channelThreshold,
    mainOutlet,
    mainSink,
    balance,
  });

  const fingerprint = {
    surface: hashArray(surfaceCopy),
    filled: hashArray(filled, 1e4),
    down: hashArray(down),
    accum: hashArray(accum, 1e4),
    basinId: hashArray(basinId),
    depressionId: hashArray(depressionId),
    networkMask: hashArray(network.mask),
  };

  const flow = { weights: flowWeights, dirs: flowDirs, down };
  const lakes = { mask: depressionMask, level: filled, depressions };

  const result = {
    size,
    cellCount,
    cellMeters,
    cellArea,
    boundary,
    runoff,
    surface: surfaceCopy,
    filled,
    flow,
    down,
    flowWeights,
    flowDirs,
    accum,
    discharge,
    basinId,
    basins,
    depressionId,
    depressionMask,
    depressions,
    lakes,
    network,
    outlets: outletCells,
    sinks: sinkCells,
    mainOutlet,
    mainSink,
    balance,
    metrics,
    fingerprint,
    sinkMask,
  };
  const validation = validateHydrology(result);
  if (!validation.ok) throw new RangeError(`état hydrologique invalide : ${validation.issues[0].type}`);
  return result;
}

export function validateHydrology(hydrology) {
  const issues = [];
  if (!hydrology || typeof hydrology !== "object") {
    return { ok: false, issues: [{ type: "missingHydrology" }] };
  }

  const {
    size,
    cellCount,
    filled,
    down,
    flowWeights,
    accum,
    basinId,
    depressionId,
    depressionMask,
    network,
    balance,
    outlets,
    sinks,
  } = hydrology;

  if (!Number.isInteger(size) || size <= 0 || cellCount !== size * size) {
    issues.push({ type: "size", size, cellCount });
    return { ok: false, issues };
  }
  // Exact storage types and complete lengths before accessing any field.
  const arrays = {
    surface: [Float32Array, cellCount], filled: [Float64Array, cellCount],
    down: [Int32Array, cellCount], flowWeights: [Float64Array, cellCount * 8],
    accum: [Float64Array, cellCount], discharge: [Float64Array, cellCount],
    basinId: [Int32Array, cellCount], depressionId: [Int32Array, cellCount],
    depressionMask: [Uint8Array, cellCount], flowDirs: [Uint8Array, cellCount],
    sinkMask: [Uint8Array, cellCount],
  };
  for (const [key, [Type, length]] of Object.entries(arrays)) {
    if (!(hydrology[key] instanceof Type) || hydrology[key].length !== length) {
      issues.push({ type: "arrayLayout", key });
    }
  }
  for (const key of ["mask", "order", "streamClass", "mainStemMask", "secondaryMask", "minorMask"]) {
    if (!(network?.[key] instanceof Uint8Array) || network[key].length !== cellCount) {
      issues.push({ type: "networkLayout", key });
    }
  }
  for (const key of ["outlets", "sinks"]) {
    if (!(hydrology[key] instanceof Int32Array)) issues.push({ type: "terminalLayout", key });
  }
  if (issues.length) return { ok: false, issues };
  for (const key of ["cellMeters", "cellArea"]) {
    if (!Number.isFinite(hydrology[key]) || !(hydrology[key] > 0)) issues.push({ type: "gridNumeric", key });
  }
  if (!Number.isFinite(hydrology.runoff) || hydrology.runoff < 0) issues.push({ type: "runoff" });
  if (hydrology.cellArea !== hydrology.cellMeters ** 2) issues.push({ type: "cellArea" });
  for (const key of ["surface", "filled", "accum", "discharge", "flowWeights"]) {
    const signed = key === "surface" || key === "filled";
    const array = hydrology[key];
    for (let i = 0; i < array.length; i++) {
      const value = array[i];
      if (!Number.isFinite(value) || (!signed && value < 0) || (key === "flowWeights" && value > 1)) {
        issues.push({ type: "fieldNumeric", key, cell: i, value });
      }
    }
  }
  // Summaries can overflow even with finite cells. Signed altitudes and residuals
  // are legitimate; this pass checks finitude, never clamps or rewrites values.
  function finiteSummary(value, path) {
    if (typeof value === "number" && !Number.isFinite(value)) issues.push({ type: "summaryNumeric", path, value });
    else if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) finiteSummary(child, `${path}.${key}`);
    }
  }
  for (const key of ["balance", "metrics", "basins", "depressions"]) {
    if (!hydrology[key] || typeof hydrology[key] !== "object") issues.push({ type: "missingSummary", key });
    else finiteSummary(hydrology[key], key);
  }
  for (const [key, value] of Object.entries(network)) {
    if (!ArrayBuffer.isView(value)) finiteSummary(value, `network.${key}`);
  }
  for (const key of ["inputCells", "outletAccum", "sinkAccum", "terminalAccum", "residual", "relativeResidual",
    "inputDischarge", "outletDischarge", "sinkDischarge", "residualDischarge"]) {
    if (!Number.isFinite(balance?.[key])) issues.push({ type: "balanceNumeric", key });
  }
  if (issues.length) return { ok: false, issues };

  for (let i = 0; i < cellCount; i++) {
    const receiver = down[i];
    if (receiver < -1 || receiver >= cellCount) {
      issues.push({ type: "downRange", cell: i, value: receiver });
      continue;
    }

    let weightSum = 0;
    for (let d = 0; d < 8; d++) weightSum += flowWeights[i * 8 + d];

    if (receiver < 0) {
      if (weightSum > FLOW_SUM_TOLERANCE) {
        issues.push({ type: "terminalWithFlow", cell: i, weightSum });
      }
    } else {
      if (filled[receiver] >= filled[i] - 1e-12) {
        issues.push({ type: "notDownhill", cell: i, receiver });
      }
      if (basinId[i] !== basinId[receiver]) {
        issues.push({ type: "basinMismatch", cell: i, receiver });
      }
      if (Math.abs(weightSum - 1) > FLOW_SUM_TOLERANCE) {
        issues.push({ type: "flowWeights", cell: i, weightSum });
      }
    }

    if (!Number.isFinite(accum[i]) || accum[i] < 0) {
      issues.push({ type: "accum", cell: i, value: accum[i] });
    }
    if (!Number.isInteger(basinId[i]) || basinId[i] < 0) {
      issues.push({ type: "basin", cell: i, value: basinId[i] });
    }
    if (depressionMask[i] && depressionId[i] < 0) {
      issues.push({ type: "depressionMask", cell: i });
    }
    if (!depressionMask[i] && depressionId[i] >= 0) {
      issues.push({ type: "depressionId", cell: i });
    }
  }

  const cycle = issues.some(issue => issue.type === "downRange") ? null : findCycle(down);
  if (cycle != null) issues.push({ type: "cycle", cell: cycle });

  if (balance) {
    const tolerance = Math.max(TOLERANCE.water, cellCount * 1e-9);
    if (Math.abs(balance.residual) > tolerance) {
      issues.push({ type: "waterBalance", residual: balance.residual });
    }
  }

  if (network) {
    if (network.mask?.length !== cellCount || network.order?.length !== cellCount) {
      issues.push({ type: "networkLength" });
    }
    if (!Number.isInteger(network.channelThreshold) || network.channelThreshold < 1) {
      issues.push({ type: "channelThreshold", value: network.channelThreshold });
    }
  }

  if (outlets && !(outlets instanceof Int32Array)) {
    issues.push({ type: "outletsType" });
  }
  if (sinks && !(sinks instanceof Int32Array)) {
    issues.push({ type: "sinksType" });
  }

  return { ok: issues.length === 0, issues };
}

function validateInputs({
  surface,
  size,
  cellMeters,
  boundary,
  epsilon,
  channelThreshold,
  artifactVolume,
  flowExponent,
  minSlope,
  runoff,
}) {
  if (!Number.isInteger(size) || size <= 0) {
    throw new RangeError("size doit être un entier positif");
  }
  if (!surface || surface.length !== size * size) {
    throw new RangeError("surface doit avoir size * size éléments");
  }
  for (let i = 0; i < surface.length; i++) {
    if (!Number.isFinite(surface[i])) {
      throw new RangeError(`surface non finie à l'index ${i}`);
    }
  }
  if (!Number.isFinite(cellMeters) || cellMeters <= 0) {
    throw new RangeError("cellMeters doit être un nombre fini > 0");
  }
  if (boundary !== "open" && boundary !== "closed") {
    throw new RangeError('boundary doit valoir "open" ou "closed"');
  }
  if (!Number.isFinite(epsilon) || epsilon <= 0) {
    throw new RangeError("epsilon doit être un nombre fini > 0");
  }
  if (channelThreshold != null && (!Number.isInteger(channelThreshold) || channelThreshold < 1)) {
    throw new RangeError("channelThreshold doit être un entier >= 1");
  }
  if (!Number.isFinite(artifactVolume) || artifactVolume < 0) {
    throw new RangeError("artifactVolume doit être un nombre fini >= 0");
  }
  if (!Number.isFinite(flowExponent) || flowExponent <= 0) {
    throw new RangeError("flowExponent doit être un nombre fini > 0");
  }
  if (!Number.isFinite(minSlope) || minSlope < 0) {
    throw new RangeError("minSlope doit être un nombre fini >= 0");
  }
  if (!Number.isFinite(runoff) || runoff < 0) {
    throw new RangeError("runoff doit être un nombre fini >= 0");
  }
}

function normalizeOutlets({ outlets, boundary, size, cellCount }) {
  const mask = new Uint8Array(cellCount);
  const list = [];
  const add = (cell) => {
    if (!Number.isInteger(cell) || cell < 0 || cell >= cellCount) {
      throw new RangeError(`exutoire invalide: ${cell}`);
    }
    if (!mask[cell]) {
      mask[cell] = 1;
      list.push(cell);
    }
  };

  if (boundary === "open") {
    for (let x = 0; x < size; x++) {
      add(x);
      add((size - 1) * size + x);
    }
    for (let y = 1; y < size - 1; y++) {
      add(y * size);
      add(y * size + size - 1);
    }
  }

  if (outlets != null) {
    if (!Array.isArray(outlets) && !ArrayBuffer.isView(outlets)) {
      throw new TypeError("outlets doit être un tableau d'indices de cellules");
    }
    for (const cell of outlets) add(cell);
  }

  return { list: Int32Array.from(list), mask };
}

function priorityFlood({ surface, size, filled, seeds, epsilon }) {
  const cellCount = size * size;
  const visited = new Uint8Array(cellCount);
  const heap = new MinHeap(cellCount + 1);

  for (const seed of seeds) {
    if (visited[seed]) continue;
    visited[seed] = 1;
    filled[seed] = surface[seed];
    heap.push(seed, filled[seed]);
  }

  while (heap.size > 0) {
    const { idx, key } = heap.pop();
    const x = idx % size;
    const y = (idx - x) / size;
    for (let d = 0; d < 8; d++) {
      const nx = x + DIR_DX[d];
      const ny = y + DIR_DY[d];
      if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
      const ni = ny * size + nx;
      if (visited[ni]) continue;
      filled[ni] = Math.max(surface[ni], key + epsilon);
      visited[ni] = 1;
      heap.push(ni, filled[ni]);
    }
  }
}

function computeFlow({ surface, filled, size, cellMeters, outletMask, flowExponent, minSlope }) {
  const cellCount = size * size;
  const down = new Int32Array(cellCount).fill(-1);
  const flowWeights = new Float64Array(cellCount * 8);
  const flowDirs = new Uint8Array(cellCount);
  const sinkMask = new Uint8Array(cellCount);

  for (let i = 0; i < cellCount; i++) {
    if (outletMask[i]) continue;
    const x = i % size;
    const y = (i - x) / size;
    let sum = 0;
    const base = i * 8;

    for (let d = 0; d < 8; d++) {
      const nx = x + DIR_DX[d];
      const ny = y + DIR_DY[d];
      if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
      const ni = ny * size + nx;
      const drop = filled[i] - filled[ni];
      if (drop <= minSlope) continue;
      const distance = DIR_DX[d] !== 0 && DIR_DY[d] !== 0 ? cellMeters * SQRT2 : cellMeters;
      const weight = Math.pow(drop / distance, flowExponent);
      if (!Number.isFinite(weight)) throw new RangeError("poids hydrologique non fini");
      if (!(weight > 0)) continue;
      flowWeights[base + d] = weight;
      flowDirs[i] |= 1 << d;
      sum += weight;
      if (!Number.isFinite(sum)) throw new RangeError("somme des poids hydrologiques non finie");
    }

    if (sum > 0) {
      let bestD = -1;
      let bestWeight = -1;
      for (let d = 0; d < 8; d++) {
        const weight = flowWeights[base + d];
        if (weight <= 0) continue;
        flowWeights[base + d] = weight / sum;
        if (weight > bestWeight) {
          bestWeight = weight;
          bestD = d;
        }
      }
      down[i] = neighborIndex(i, bestD, size);
    } else {
      down[i] = -1;
      sinkMask[i] = 1;
    }
  }

  return { down, flowWeights, flowDirs, sinkMask };
}

function accumulateFlow({ size, filled, down, flowWeights }) {
  const cellCount = size * size;
  const orderDescending = new Uint32Array(cellCount);
  for (let i = 0; i < cellCount; i++) orderDescending[i] = i;
  const sorted = Array.from(orderDescending).sort(
    (a, b) => filled[b] - filled[a] || a - b
  );

  const accum = new Float64Array(cellCount).fill(1);
  for (const i of sorted) {
    const receiver = down[i];
    if (receiver < 0) continue;
    const amount = accum[i];
    const base = i * 8;
    for (let d = 0; d < 8; d++) {
      const weight = flowWeights[base + d];
      if (weight <= 0) continue;
      const ni = neighborIndex(i, d, size);
      if (ni >= 0) accum[ni] += amount * weight;
    }
  }

  for (let i = 0; i < cellCount; i++) orderDescending[i] = sorted[i];
  return { accum, orderDescending };
}

function computeBasins({
  size,
  cellCount,
  cellArea,
  runoff,
  down,
  accum,
  outletMask,
  orderDescending,
}) {
  const basinId = new Int32Array(cellCount).fill(-1);
  const terminal = [];
  for (let i = 0; i < cellCount; i++) {
    if (down[i] < 0) terminal.push(i);
  }

  const basinOutlet = [];
  const basinType = [];
  for (const cell of terminal) {
    basinId[cell] = basinOutlet.length;
    basinOutlet.push(cell);
    basinType.push(outletMask[cell] ? "outlet" : "sink");
  }

  for (let k = orderDescending.length - 1; k >= 0; k--) {
    const cell = orderDescending[k];
    if (down[cell] >= 0 && basinId[cell] < 0) {
      basinId[cell] = basinId[down[cell]];
    }
  }

  for (let i = 0; i < cellCount; i++) {
    if (basinId[i] < 0) {
      throw new Error(`bassin non résolu pour la cellule ${i}`);
    }
  }

  const basinCellCount = new Int32Array(basinOutlet.length);
  for (let i = 0; i < cellCount; i++) basinCellCount[basinId[i]]++;

  let mainOutlet = -1;
  let mainOutletAccum = -1;
  let mainSink = -1;
  let mainSinkAccum = -1;
  for (let b = 0; b < basinOutlet.length; b++) {
    const cell = basinOutlet[b];
    if (basinType[b] === "outlet" && accum[cell] > mainOutletAccum) {
      mainOutletAccum = accum[cell];
      mainOutlet = cell;
    }
    if (basinType[b] === "sink" && accum[cell] > mainSinkAccum) {
      mainSinkAccum = accum[cell];
      mainSink = cell;
    }
  }

  const outletList = [];
  const sinkList = [];
  for (let b = 0; b < basinOutlet.length; b++) {
    if (basinType[b] === "outlet") outletList.push(basinOutlet[b]);
    else sinkList.push(basinOutlet[b]);
  }

  const basins = basinOutlet.map((outlet, id) => {
    const cellCountBasin = basinCellCount[id];
    const accumAtOutlet = accum[outlet];
    return {
      id,
      outlet,
      type: basinType[id],
      cellCount: cellCountBasin,
      area: cellCountBasin * cellArea,
      accum: accumAtOutlet,
      discharge: accumAtOutlet * cellArea * runoff,
      main: outlet === mainOutlet,
    };
  });

  return {
    basinId,
    basins,
    outletCells: Int32Array.from(outletList),
    sinkCells: Int32Array.from(sinkList),
    mainOutlet,
    mainSink,
  };
}

function computeDepressions({
  surface,
  filled,
  size,
  cellCount,
  cellArea,
  down,
  basinId,
  outletMask,
  seeded,
  epsilon,
  artifactVolume,
}) {
  const depressionMask = new Uint8Array(cellCount);
  if (seeded) {
    for (let i = 0; i < cellCount; i++) {
      if (filled[i] - surface[i] > DEPRESSION_TOLERANCE) depressionMask[i] = 1;
    }
  } else {
    for (let i = 0; i < cellCount; i++) {
      if (down[i] < 0 && !outletMask[i] && !isBoundaryCell(i, size)) {
        depressionMask[i] = 1;
      }
    }
  }

  const depressionId = new Int32Array(cellCount).fill(-1);
  const depressions = [];
  const stack = new Int32Array(cellCount);

  for (let start = 0; start < cellCount; start++) {
    if (!depressionMask[start] || depressionId[start] >= 0) continue;
    const id = depressions.length;
    let top = 0;
    stack[top++] = start;
    depressionId[start] = id;
    const cells = [];

    while (top > 0) {
      const cell = stack[--top];
      cells.push(cell);
      const x = cell % size;
      const y = (cell - x) / size;
      for (let d = 0; d < 8; d++) {
        const nx = x + DIR_DX[d];
        const ny = y + DIR_DY[d];
        if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
        const ni = ny * size + nx;
        if (!depressionMask[ni] || depressionId[ni] >= 0) continue;
        depressionId[ni] = id;
        stack[top++] = ni;
      }
    }

    if (seeded) {
      depressions.push(describeOpenDepression({
        id,
        cells,
        surface,
        filled,
        size,
        cellArea,
        basinId,
        depressionId,
        epsilon,
        artifactVolume,
      }));
    } else {
      depressions.push(describeClosedDepression({ id, cells, surface, cellArea, basinId }));
    }
  }

  return { depressionId, depressionMask, depressions };
}

function describeOpenDepression({
  id,
  cells,
  surface,
  filled,
  size,
  cellArea,
  basinId,
  depressionId,
  epsilon,
  artifactVolume,
}) {
  let volume = 0;
  let maxDepth = 0;
  let spillElevation = -Infinity;
  for (const cell of cells) {
    const depth = filled[cell] - surface[cell];
    volume += depth * cellArea;
    if (depth > maxDepth) maxDepth = depth;
    if (filled[cell] > spillElevation) spillElevation = filled[cell];
  }

  let outletCell = -1;
  let spillCell = -1;
  let outletSurface = Infinity;
  for (const cell of cells) {
    const x = cell % size;
    const y = (cell - x) / size;
    for (let d = 0; d < 8; d++) {
      const nx = x + DIR_DX[d];
      const ny = y + DIR_DY[d];
      if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
      const ni = ny * size + nx;
      if (depressionId[ni] === id) continue;
      if (surface[ni] < outletSurface || (surface[ni] === outletSurface && (outletCell < 0 || ni < outletCell))) {
        outletSurface = surface[ni];
        outletCell = ni;
        spillCell = cell;
      }
    }
  }

  if (outletCell >= 0 && outletSurface > spillElevation + Math.max(epsilon * 2, DEPRESSION_TOLERANCE)) {
    outletCell = -1;
    spillCell = -1;
  }

  const area = cells.length * cellArea;
  const meanDepth = area > 0 ? volume / area : 0;
  let type;
  if (cells.length <= 1 || volume <= artifactVolume) type = "artifact";
  else if (outletCell < 0) type = "closed";
  else type = "overflow";

  return {
    id,
    type,
    cellCount: cells.length,
    cells,
    area,
    volume,
    volumeKnown: true,
    meanDepth,
    maxDepth,
    spillElevation,
    spillCell: spillCell >= 0 ? spillCell : null,
    outletCell: outletCell >= 0 ? outletCell : null,
    basinId: outletCell >= 0 ? basinId[outletCell] : -1,
    retainsWater: type !== "artifact",
  };
}

function describeClosedDepression({ id, cells, surface, cellArea, basinId }) {
  let spillElevation = -Infinity;
  for (const cell of cells) {
    if (surface[cell] > spillElevation) spillElevation = surface[cell];
  }
  return {
    id,
    type: "closed",
    cellCount: cells.length,
    cells,
    area: cells.length * cellArea,
    volume: 0,
    volumeKnown: false,
    meanDepth: 0,
    maxDepth: 0,
    spillElevation,
    spillCell: null,
    outletCell: null,
    basinId: basinId[cells[0]],
    retainsWater: true,
  };
}

function computeNetwork({
  size,
  cellCount,
  cellArea,
  runoff,
  down,
  accum,
  channelThreshold,
}) {
  const threshold = channelThreshold ?? Math.max(4, Math.floor(cellCount / 1024));
  const mask = new Uint8Array(cellCount);
  for (let i = 0; i < cellCount; i++) {
    if (accum[i] >= threshold) mask[i] = 1;
  }

  const upstreamCount = new Int32Array(cellCount);
  for (let i = 0; i < cellCount; i++) {
    if (mask[i] && down[i] >= 0) upstreamCount[down[i]]++;
  }

  const queue = new Int32Array(cellCount);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < cellCount; i++) {
    if (mask[i] && upstreamCount[i] === 0) queue[tail++] = i;
  }

  const order = new Uint8Array(cellCount);
  const maxUpOrder = new Uint8Array(cellCount);
  const maxUpCount = new Uint8Array(cellCount);
  let processed = 0;

  while (head < tail) {
    const cell = queue[head++];
    processed++;
    const maxOrder = maxUpOrder[cell];
    let cellOrder;
    if (maxOrder === 0) cellOrder = 1;
    else if (maxUpCount[cell] >= 2) cellOrder = maxOrder + 1;
    else cellOrder = maxOrder;
    if (cellOrder > 255) cellOrder = 255;
    order[cell] = cellOrder;

    const receiver = down[cell];
    if (receiver >= 0 && mask[receiver]) {
      if (cellOrder > maxUpOrder[receiver]) {
        maxUpOrder[receiver] = cellOrder;
        maxUpCount[receiver] = 1;
      } else if (cellOrder === maxUpOrder[receiver]) {
        maxUpCount[receiver]++;
      }
      upstreamCount[receiver]--;
      if (upstreamCount[receiver] === 0) queue[tail++] = receiver;
    }
  }

  if (processed !== countMask(mask)) {
    throw new Error("réseau hydrologique cyclique ou non résolu");
  }

  let maxOrder = 0;
  let networkCellCount = 0;
  for (let i = 0; i < cellCount; i++) {
    if (!mask[i]) continue;
    networkCellCount++;
    if (order[i] > maxOrder) maxOrder = order[i];
  }

  const streamClass = new Uint8Array(cellCount);
  const mainStemMask = new Uint8Array(cellCount);
  const secondaryMask = new Uint8Array(cellCount);
  const minorMask = new Uint8Array(cellCount);
  let mainStemCellCount = 0;
  let secondaryCellCount = 0;
  let minorCellCount = 0;

  for (let i = 0; i < cellCount; i++) {
    if (!mask[i]) continue;
    const o = order[i];
    let cls;
    if (o === maxOrder) {
      cls = 3;
      mainStemMask[i] = 1;
      mainStemCellCount++;
    } else if (maxOrder >= 2 && o === maxOrder - 1) {
      cls = 2;
      secondaryMask[i] = 1;
      secondaryCellCount++;
    } else {
      cls = 1;
      minorMask[i] = 1;
      minorCellCount++;
    }
    streamClass[i] = cls;
  }

  let mainTerminal = -1;
  let mainTerminalAccum = -1;
  for (let i = 0; i < cellCount; i++) {
    if (down[i] >= 0 || !mask[i]) continue;
    if (accum[i] > mainTerminalAccum) {
      mainTerminalAccum = accum[i];
      mainTerminal = i;
    }
  }

  return {
    mask,
    order,
    streamClass,
    mainStemMask,
    secondaryMask,
    minorMask,
    mainOutlet: mainTerminal,
    mainTerminal,
    channelThreshold: threshold,
    cellCount: networkCellCount,
    mainStemCellCount,
    secondaryCellCount,
    minorCellCount,
    maxOrder,
    area: networkCellCount * cellArea,
    discharge: mainTerminal >= 0 ? accum[mainTerminal] * cellArea * runoff : 0,
  };
}

function computeWaterBalance({
  cellCount,
  cellArea,
  runoff,
  accum,
  outletCells,
  sinkCells,
}) {
  let outletAccum = 0;
  for (let i = 0; i < outletCells.length; i++) outletAccum += accum[outletCells[i]];
  let sinkAccum = 0;
  for (let i = 0; i < sinkCells.length; i++) sinkAccum += accum[sinkCells[i]];

  const terminalAccum = outletAccum + sinkAccum;
  const residual = cellCount - terminalAccum;
  return {
    inputCells: cellCount,
    outletAccum,
    sinkAccum,
    terminalAccum,
    residual,
    relativeResidual: cellCount > 0 ? residual / cellCount : 0,
    inputDischarge: cellCount * cellArea * runoff,
    outletDischarge: outletAccum * cellArea * runoff,
    sinkDischarge: sinkAccum * cellArea * runoff,
    residualDischarge: residual * cellArea * runoff,
  };
}

function computeMetrics({
  size,
  cellCount,
  cellMeters,
  cellArea,
  boundary,
  runoff,
  surface,
  accum,
  outletCells,
  sinkCells,
  basins,
  depressions,
  network,
  channelThreshold,
  mainOutlet,
  mainSink,
  balance,
}) {
  let minElevation = Infinity;
  let maxElevation = -Infinity;
  let sumElevation = 0;
  let maxAccum = 0;
  for (let i = 0; i < cellCount; i++) {
    const z = surface[i];
    if (z < minElevation) minElevation = z;
    if (z > maxElevation) maxElevation = z;
    sumElevation += z;
    if (accum[i] > maxAccum) maxAccum = accum[i];
  }

  let depressionCellCount = 0;
  let depressionArea = 0;
  let depressionVolume = 0;
  let closedDepressionCount = 0;
  let overflowDepressionCount = 0;
  let artifactDepressionCount = 0;
  for (const depression of depressions) {
    depressionCellCount += depression.cellCount;
    depressionArea += depression.area;
    depressionVolume += depression.volume;
    if (depression.type === "closed") closedDepressionCount++;
    else if (depression.type === "overflow") overflowDepressionCount++;
    else artifactDepressionCount++;
  }

  return {
    size,
    cellCount,
    cellMeters,
    cellArea,
    boundary,
    runoff,
    minElevation,
    maxElevation,
    meanElevation: cellCount > 0 ? sumElevation / cellCount : 0,
    maxAccum,
    outletCount: outletCells.length,
    sinkCount: sinkCells.length,
    basinCount: basins.length,
    networkCellCount: network.cellCount,
    mainStemCellCount: network.mainStemCellCount,
    secondaryCellCount: network.secondaryCellCount,
    minorCellCount: network.minorCellCount,
    maxOrder: network.maxOrder,
    channelThreshold,
    mainOutlet,
    mainSink,
    mainTerminal: network.mainTerminal,
    mainOutletAccum: mainOutlet >= 0 ? accum[mainOutlet] : 0,
    mainSinkAccum: mainSink >= 0 ? accum[mainSink] : 0,
    mainTerminalAccum: network.mainTerminal >= 0 ? accum[network.mainTerminal] : 0,
    depressionCount: depressions.length,
    depressionCellCount,
    depressionArea,
    depressionVolume,
    closedDepressionCount,
    overflowDepressionCount,
    artifactDepressionCount,
    water: balance,
  };
}

function neighborIndex(cell, d, size) {
  const x = cell % size;
  const y = (cell - x) / size;
  const nx = x + DIR_DX[d];
  const ny = y + DIR_DY[d];
  if (nx < 0 || nx >= size || ny < 0 || ny >= size) return -1;
  return ny * size + nx;
}

function isBoundaryCell(cell, size) {
  const x = cell % size;
  const y = (cell - x) / size;
  return x === 0 || x === size - 1 || y === 0 || y === size - 1;
}

function countMask(mask) {
  let count = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) count++;
  return count;
}

function findCycle(down) {
  const status = new Uint8Array(down.length);
  for (let start = 0; start < down.length; start++) {
    if (status[start] !== 0) continue;
    const path = [];
    let cell = start;
    while (cell >= 0 && status[cell] === 0) {
      status[cell] = 1;
      path.push(cell);
      cell = down[cell];
    }
    if (cell >= 0 && status[cell] === 1) {
      for (const c of path) status[c] = 2;
      return cell;
    }
    for (const c of path) status[c] = 2;
  }
  return null;
}

class MinHeap {
  constructor(capacity) {
    this.idx = new Int32Array(capacity);
    this.key = new Float64Array(capacity);
    this.size = 0;
  }

  push(idx, key) {
    let i = ++this.size;
    this.idx[i] = idx;
    this.key[i] = key;
    while (i > 1) {
      const parent = i >> 1;
      if (this.key[parent] < this.key[i]) break;
      if (this.key[parent] === this.key[i] && this.idx[parent] < this.idx[i]) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  pop() {
    const top = { idx: this.idx[1], key: this.key[1] };
    this.idx[1] = this.idx[this.size];
    this.key[1] = this.key[this.size];
    this.size--;
    let i = 1;
    for (;;) {
      const left = i << 1;
      const right = left + 1;
      let smallest = i;
      if (left <= this.size && this.less(left, smallest)) smallest = left;
      if (right <= this.size && this.less(right, smallest)) smallest = right;
      if (smallest === i) break;
      this.swap(i, smallest);
      i = smallest;
    }
    return top;
  }

  less(a, b) {
    if (this.key[a] < this.key[b]) return true;
    if (this.key[a] > this.key[b]) return false;
    return this.idx[a] < this.idx[b];
  }

  swap(a, b) {
    let t = this.idx[a];
    this.idx[a] = this.idx[b];
    this.idx[b] = t;
    t = this.key[a];
    this.key[a] = this.key[b];
    this.key[b] = t;
  }
}
