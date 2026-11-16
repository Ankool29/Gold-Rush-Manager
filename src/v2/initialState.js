import { createNoise } from "../core/noise.js";
import { createRng } from "../core/rng.js";
import {
  INITIAL_STATE_DEFAULTS,
  LITHO,
  PROCESS,
  TOLERANCE,
} from "./constants.js";
import { GeologyState } from "./geologyState.js";
import { buildValleyTerrain, VALLEY_LAYERS } from "./valleyTerrain.js";
import { buildRegionTerrain } from "./regionTerrain.js";
import { buildHistoryTerrain } from "./historyTerrain.js";

const TAU = Math.PI * 2;

export function buildInitialTerrain({
  seed = "yukon-1901",
  size = 64,
  cellMeters = 4,
  options = {},
} = {}) {
  validateSize(size);
  validateCellMeters(cellMeters);
  const generator = options.generator ?? 1;
  if (generator === 2) return buildValleyTerrain({ seed, size, cellMeters, options });
  if (generator === 3) return buildRegionTerrain({ seed, size, cellMeters, options });
  if (generator === 4) return buildHistoryTerrain({ seed, size, cellMeters, options });
  if (generator !== 1) throw new RangeError("generator doit valoir 1, 2, 3 ou 4");
  const params = { ...INITIAL_STATE_DEFAULTS, ...options };
  delete params.generator;
  validateTerrainOptions(params);
  const valleyWidth = Math.min(
    params.valleyWidth,
    Math.max(1, size * 0.18)
  );

  const rng = createRng(String(seed), "v2/m7/terrain");
  const noise = createNoise(rng.fork("noise"));
  const cellCount = size * size;
  const elevation = new Float32Array(cellCount);
  const yMain = new Float32Array(size);
  const zMain = new Float32Array(size);
  const mainWidth = new Float32Array(size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const macro = noise.fbm(x * 0.035, y * 0.035, 4);
      const ridge = noise.fbm(x * 0.011 + 31.7, y * 0.011 - 17.3, 2);
      elevation[y * size + x] =
        params.uplandBase +
        params.uplandAmp * (1.5 * macro - 0.75 + 0.8 * (ridge - 0.5));
    }
  }

  const phase1 = rng.next() * TAU;
  const phase2 = rng.next() * TAU;
  const amplitude = params.mainCurveAmp * (0.7 + 0.6 * rng.next());
  const frequency1 = ((1.05 + 1.4 * rng.next()) * TAU) / size;
  const frequency2 = ((3.0 + 3.0 * rng.next()) * TAU) / size;
  const upstream = params.uplandBase + params.uplandAmp * 0.5;
  const downstream = params.uplandBase - params.uplandAmp * 0.6;

  for (let x = 0; x < size; x++) {
    const t = x / Math.max(1, size - 1);
    let y = size * 0.5 +
      amplitude * Math.sin(frequency1 * x + phase1) +
      amplitude * 0.4 * Math.sin(frequency2 * x + phase2);
    const margin = Math.min(valleyWidth + 3, Math.floor(size * 0.3));
    y = clamp(y, margin, size - 1 - margin);
    yMain[x] = y;
    zMain[x] = downstream + (upstream - downstream) * Math.pow(1 - t, 1.35);
    mainWidth[x] =
      valleyWidth * (1 + 0.18 * Math.sin(frequency1 * x * 1.7 + phase2));
  }

  carveMainValley(elevation, yMain, zMain, mainWidth, params, noise, size);

  const tributaries = [];
  for (let index = 0; index < params.tributaries; index++) {
    const side = index % 2 === 0 ? 1 : size - 2;
    const junctionX = Math.floor(size * (0.22 + 0.58 * rng.next()));
    const span = Math.floor(size * (0.28 + 0.24 * rng.next()));
    const startX = Math.max(1, junctionX - span);
    const width = valleyWidth * (0.35 + 0.22 * rng.next());
    const depth = params.valleyDepth * (0.32 + 0.24 * rng.next());
    const wiggle = valleyWidth * (0.3 + 0.45 * rng.next());
    const phase = rng.next() * TAU;
    const frequency = ((1.2 + 1.8 * rng.next()) * TAU) / Math.max(1, junctionX - startX);
    const yPath = new Float32Array(size);
    const zPath = new Float32Array(size);
    yPath.fill(NaN);
    zPath.fill(NaN);
    for (let x = startX; x <= junctionX; x++) {
      const u = (x - startX) / Math.max(1, junctionX - startX);
      const envelope = Math.sin(Math.PI * u);
      yPath[x] = clamp(
        side + (yMain[junctionX] - side) * u +
          wiggle * envelope * Math.sin(frequency * x + phase),
        1,
        size - 2
      );
      zPath[x] = zMain[junctionX] + depth * Math.pow(1 - u, 1.2);
    }
    carveTributary(elevation, yPath, zPath, width, size);
    tributaries.push({
      index,
      side,
      startX,
      junctionX,
      width,
      depth,
      yPath,
      zPath,
    });
  }

  smoothField(elevation, size, 2, 0.25);

  const valleyDistance = new Float32Array(cellCount);
  valleyDistance.fill(Infinity);
  for (let x = 0; x < size; x++) {
    const width = Math.max(1, mainWidth[x]);
    const radius = Math.ceil(width * 2.5);
    for (let dy = -radius; dy <= radius; dy++) {
      const y = Math.round(yMain[x]) + dy;
      if (y < 0 || y >= size) continue;
      const cell = y * size + x;
      const distance = Math.abs(y - yMain[x]) / width;
      if (distance < valleyDistance[cell]) valleyDistance[cell] = distance;
    }
  }
  for (const tributary of tributaries) {
    const width = Math.max(1, tributary.width);
    const radius = Math.ceil(width * 2.5);
    for (let x = tributary.startX; x <= tributary.junctionX; x++) {
      const center = tributary.yPath[x];
      if (!Number.isFinite(center)) continue;
      for (let dy = -radius; dy <= radius; dy++) {
        const y = Math.round(center) + dy;
        if (y < 0 || y >= size) continue;
        const cell = y * size + x;
        const distance = Math.abs(y - center) / width;
        if (distance < valleyDistance[cell]) valleyDistance[cell] = distance;
      }
    }
  }

  const fillThickness = new Float32Array(cellCount);
  let fillCells = 0;
  let fillVolume = 0;
  const cellArea = cellMeters * cellMeters;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cell = y * size + x;
      const distance = valleyDistance[cell];
      if (!(distance < 2.5)) continue;
      const texture = 0.65 + 0.7 * noise.fbm(x * 0.13, y * 0.13, 3);
      const radial = Math.exp(-Math.pow(distance / 0.95, 2));
      const bank = 0.35 + 0.65 * Math.min(1, distance);
      const thickness = params.fillDepth * radial * bank * texture;
      if (!(thickness > TOLERANCE.thickness)) continue;
      fillThickness[cell] = thickness;
      fillCells++;
      fillVolume += thickness * cellArea;
    }
  }

  return {
    seed: String(seed),
    size,
    cellMeters,
    cellArea,
    params: { ...params, valleyWidth },
    bedrockTop: elevation,
    yMain,
    zMain,
    mainWidth,
    tributaries,
    valleyDistance,
    fillThickness,
    fillCells,
    fillVolume,
  };
}

export function buildInitialGeology({
  terrain,
  options = {},
} = {}) {
  if (!terrain || !terrain.bedrockTop) {
    throw new TypeError("terrain initial requis");
  }
  const params = { ...INITIAL_STATE_DEFAULTS, ...terrain.params, ...options };
  const geology = new GeologyState({
    size: terrain.size,
    cellMeters: terrain.cellMeters,
    bedrockTop: terrain.bedrockTop,
  });
  let fillCells = 0;
  let fillVolume = 0;
  let strataAdded = 0;

  if (terrain.generator === 2 || terrain.generator === 3 || terrain.generator === 4) {
    // GRM-GEO-02B (D-26) : colonnes construites couche par couche.
    for (let cell = 0; cell < geology.cellCount; cell++) {
      if (terrain.layers.gravel[cell] + terrain.layers.basalGravel[cell] > 0) {
        fillCells++;
        fillVolume += terrain.fillThickness[cell] * geology.cellArea;
      }
      for (const layer of VALLEY_LAYERS) {
        const thickness = terrain.layers[layer.key][cell];
        if (!(thickness > TOLERANCE.thickness)) continue;
        geology.addDeposit(cell, {
          period: 0,
          process: layer.process,
          litho: layer.litho,
          thickness,
          porosity: layer.porosity,
          goldFine: terrain.gold.fine[layer.key][cell],
          goldCoarse: terrain.gold.coarse[layer.key][cell],
          eventData: terrain.layerStage ?
            { initial: true, layer: layer.key, stage: terrain.layerStage[layer.key] } :
            { initial: true, layer: layer.key },
        });
        strataAdded++;
      }
    }
    return { geology, initialFillCells: fillCells, initialFillVolume: fillVolume, initialStrata: strataAdded, params };
  }

  for (let cell = 0; cell < geology.cellCount; cell++) {
    const total = terrain.fillThickness[cell] ?? 0;
    if (!(total > TOLERANCE.thickness)) continue;
    fillCells++;
    fillVolume += total * geology.cellArea;
    const layers = [
      {
        process: PROCESS.CHANNEL,
        litho: LITHO.GRAVEL,
        fraction: 0.35,
        porosity: 0.25,
      },
      {
        process: PROCESS.BAR,
        litho: LITHO.SAND,
        fraction: 0.45,
        porosity: 0.35,
      },
      {
        process: PROCESS.OVERBANK,
        litho: LITHO.SILT,
        fraction: 0.2,
        porosity: 0.45,
      },
    ];
    for (const layer of layers) {
      const thickness = total * layer.fraction;
      if (!(thickness > TOLERANCE.thickness)) continue;
      geology.addDeposit(cell, {
        period: 0,
        process: layer.process,
        litho: layer.litho,
        thickness,
        porosity: layer.porosity,
        goldFine: 0,
        goldCoarse: 0,
        eventData: {
          initial: true,
          fillFraction: layer.fraction,
        },
      });
      strataAdded++;
    }
  }

  return {
    geology,
    initialFillCells: fillCells,
    initialFillVolume: fillVolume,
    initialStrata: strataAdded,
    params,
  };
}

export function placeGoldSources({
  seed = "yukon-1901",
  size,
  hydrology,
  options = {},
} = {}) {
  validateSize(size);
  if (!hydrology || !hydrology.current || !hydrology.current.network) {
    throw new TypeError("hydrologie initiale requise");
  }
  const params = { ...INITIAL_STATE_DEFAULTS, ...options };
  const count = Math.max(0, Math.floor(params.sourceCount));
  if (count === 0) return [];
  const current = hydrology.current;
  const candidates = [];
  for (let cell = 0; cell < size * size; cell++) {
    if (!current.network.mask[cell]) continue;
    if (!(current.down[cell] >= 0)) continue;
    if (!((current.discharge[cell] ?? 0) > 0)) continue;
    const x = cell % size;
    const y = (cell - x) / size;
    candidates.push({
      cell,
      x,
      y,
      accum: current.accum[cell] ?? 0,
      discharge: current.discharge[cell] ?? 0,
    });
  }
  if (candidates.length === 0) return [];

  const rng = createRng(String(seed), "v2/m7/sources");
  const sorted = candidates
    .slice()
    .sort((a, b) => a.x - b.x || a.y - b.y || a.cell - b.cell);
  const minSeparation = Math.max(
    1,
    Math.min(
      params.sourceMinSeparation,
      Math.floor(size / Math.max(1, count + 1))
    )
  );
  const chosen = [];
  const farEnough = (candidate) =>
    chosen.every(
      (entry) =>
        Math.hypot(candidate.x - entry.x, candidate.y - entry.y) >=
        minSeparation
    );

  for (let index = 0; index < count; index++) {
    const start = Math.floor((index * sorted.length) / count);
    const end = Math.max(start + 1, Math.floor(((index + 1) * sorted.length) / count));
    let pick = pickSource(sorted.slice(start, end), chosen, farEnough);
    if (!pick) pick = pickSource(sorted, chosen, farEnough);
    if (!pick) break;
    chosen.push(pick);
  }
  if (chosen.length < count) {
    const remaining = sorted
      .filter((candidate) => !chosen.includes(candidate))
      .sort((a, b) => b.accum - a.accum || a.cell - b.cell);
    for (const candidate of remaining) {
      chosen.push(candidate);
      if (chosen.length >= count) break;
    }
  }

  chosen.sort((a, b) => a.x - b.x || a.y - b.y || a.cell - b.cell);
  return chosen.map((candidate) => {
    const mass =
      params.minSourceMass +
      (params.maxSourceMass - params.minSourceMass) * rng.next();
    const fine = mass * params.sourceFineFraction;
    return {
      cell: candidate.cell,
      goldFine: fine,
      goldCoarse: mass - fine,
      thickness: params.sourceThickness,
    };
  });
}

function pickSource(pool, chosen, farEnough) {
  const available = pool
    .filter((candidate) => !chosen.includes(candidate) && farEnough(candidate))
    .sort((a, b) => b.accum - a.accum || a.cell - b.cell);
  return available[0] ?? null;
}

function carveMainValley(
  elevation,
  yMain,
  zMain,
  mainWidth,
  params,
  noise,
  size
) {
  for (let x = 0; x < size; x++) {
    const width = Math.max(1, mainWidth[x]);
    const radius = Math.ceil(width * 2.6);
    for (let dy = -radius; dy <= radius; dy++) {
      const y = Math.round(yMain[x]) + dy;
      if (y < 0 || y >= size) continue;
      const distance = Math.abs(y - yMain[x]);
      const g = Math.min(1, Math.pow(distance / width, 2));
      const floorNoise =
        0.4 *
        noise.fbm(x * 0.11, y * 0.11, 3) *
        Math.max(0, 1 - distance / width);
      const target = zMain[x] + params.valleyDepth * g + floorNoise;
      const cell = y * size + x;
      if (target < elevation[cell]) elevation[cell] = target;
    }
  }
}

function carveTributary(elevation, yPath, zPath, width, size) {
  const radius = Math.ceil(width * 2.6);
  for (let x = 0; x < size; x++) {
    const center = yPath[x];
    if (!Number.isFinite(center)) continue;
    for (let dy = -radius; dy <= radius; dy++) {
      const y = Math.round(center) + dy;
      if (y < 0 || y >= size) continue;
      const distance = Math.abs(y - center);
      const g = Math.min(1, Math.pow(distance / Math.max(1, width), 2));
      const target = zPath[x] + 1.2 * g;
      const cell = y * size + x;
      if (target < elevation[cell]) elevation[cell] = target;
    }
  }
}

function smoothField(field, size, passes, mix) {
  const temporary = new Float32Array(field.length);
  for (let pass = 0; pass < passes; pass++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const cell = y * size + x;
        let sum = 0;
        let count = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
            sum += field[ny * size + nx];
            count++;
          }
        }
        temporary[cell] = field[cell] * (1 - mix) + (sum / count) * mix;
      }
    }
    field.set(temporary);
  }
}

function validateSize(size) {
  if (!Number.isInteger(size) || size < 4) {
    throw new RangeError("size doit être un entier >= 4");
  }
}

function validateCellMeters(cellMeters) {
  if (!Number.isFinite(cellMeters) || cellMeters <= 0) {
    throw new RangeError("cellMeters doit être un nombre fini > 0");
  }
}

function validateTerrainOptions(params) {
  for (const key of [
    "uplandBase",
    "uplandAmp",
    "valleyDepth",
    "valleyWidth",
    "mainCurveAmp",
    "tributaries",
    "fillDepth",
    "sourceCount",
    "minSourceMass",
    "maxSourceMass",
    "sourceThickness",
    "sourceFineFraction",
    "sourceMinSeparation",
  ]) {
    if (!Number.isFinite(params[key]) || params[key] < 0) {
      throw new RangeError(`${key} doit être un nombre fini >= 0`);
    }
  }
  if (params.valleyWidth < 1) {
    throw new RangeError("valleyWidth doit être >= 1");
  }
  if (!Number.isInteger(params.tributaries)) {
    throw new RangeError("tributaries doit être un entier >= 0");
  }
  if (!Number.isInteger(params.sourceCount)) {
    throw new RangeError("sourceCount doit être un entier >= 0");
  }
  if (params.sourceFineFraction > 1) {
    throw new RangeError("sourceFineFraction doit être dans [0, 1]");
  }
  if (params.maxSourceMass < params.minSourceMass) {
    throw new RangeError("maxSourceMass doit être >= minSourceMass");
  }
}

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}
