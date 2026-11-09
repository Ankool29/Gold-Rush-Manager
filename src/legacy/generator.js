import { createRng } from "../core/rng.js";
import { createNoise } from "../core/noise.js";
import { DEFAULT_PARAMS } from "../core/config.js";
import { generateRelief } from "../gen/relief.js";
import { analyzeHydro } from "../gen/hydro.js";
import { erodeBedrock } from "../sim/erosion.js";
import { generateChannelPaths, channelMasks, meanOffset } from "../sim/channels.js";
import { placeSources } from "../gold/sources.js";
import { simulateGold } from "../sim/goldTransport.js";
import { buildColumns } from "../geo/columns.js";
import { createLedger, hashArray, sumOf } from "../audit/ledger.js";

export function generateWorldLegacy(overrides = {}) {
  const params = { ...DEFAULT_PARAMS, ...overrides, erosion: { ...DEFAULT_PARAMS.erosion, ...(overrides.erosion || {}) }, gold: { ...DEFAULT_PARAMS.gold, ...(overrides.gold || {}) } };
  const seed = String(params.seed);
  const N = params.size;
  const ledger = createLedger(seed, params);
  const master = createRng(seed, "master");
  const noise = createNoise(master.fork("noise"));

  const relief = generateRelief(master.fork("relief"), params, noise);
  ledger.addStage("relief", {
    zMin: minOf(relief.elev), zMax: maxOf(relief.elev),
  }, { elev: hashArray(relief.elev) });

  const hydroBed = analyzeHydro(relief.elev, N);
  ledger.addStage("hydro", {
    maxAccum: maxOf(hydroBed.accum),
  }, { accum: hashArray(Float32Array.from(hydroBed.accum)) });

  const bedrockTop = erodeBedrock(relief.elev, hydroBed, params);
  const hydroBedrock = analyzeHydro(bedrockTop, N);
  ledger.addStage("erosion", {
    iterations: params.erosion.iterations,
    zMin: minOf(bedrockTop), zMax: maxOf(bedrockTop),
  }, { bedrockTop: hashArray(bedrockTop) });

  const paths = generateChannelPaths(master.fork("channels"), params, relief.yMain, relief.zMain);
  const pathMasks = channelMasks(paths, params, relief.distMain);
  ledger.addStage("channels", {
    count: paths.length,
    offsets: paths.slice(1).map((p, k) => meanOffset(paths[k], p, N)),
  }, { y0: hashArray(paths[0].y), y1: hashArray(paths[1].y), y2: hashArray(paths[2].y) });

  const sources = placeSources(master.fork("sources"), params, { distMain: relief.distMain }, hydroBedrock);
  ledger.addStage("sources", {
    count: sources.length,
    totalMass: sumOf(sources.map((s) => s.mass)),
  }, { idx: hashArray(Float32Array.from(sources.map((s) => s.idx))) });

  const world = {
    params, seed, size: N, cellMeters: params.cellMeters,
    relief, hydroBed: hydroBedrock, bedrockTop, paths, pathMasks, sources, noise,
    ledger,
  };

  const gold = simulateGold(world, ledger);
  ledger.addStage("goldTransport", {
    released: gold.released, deposited: gold.deposited, inTransit: gold.inTransit,
  }, {
    pay: hashArray(sumArray(world.phaseGold), 1e3),
  });

  const columns = buildColumns(world, ledger);
  world.columns = columns;
  ledger.addStage("columns", {
    surfaceMin: minOf(columns.surface), surfaceMax: maxOf(columns.surface),
  }, {
    surface: hashArray(columns.surface),
    payGrade: hashArray(columns.payGrade, 1e3),
  });

  const surfaceHydro = analyzeHydro(columns.surface, N);
  world.hydroSurface = surfaceHydro;
  ledger.addStage("surfaceHydro", {
    maxAccum: maxOf(surfaceHydro.accum),
  }, { accum: hashArray(Float32Array.from(surfaceHydro.accum)) });

  const terraceMask = new Uint8Array(N * N);
  const modernBase = relief.zMain;
  const pLast = paths[paths.length - 1];
  for (let x = 0; x < N; x++) {
    for (let y = 0; y < N; y++) {
      const i = y * N + x;
      if (columns.inValley[i] && columns.surface[i] > modernBase[x] + pLast.base + 1.5) {
        terraceMask[i] = 1;
      }
    }
  }
  world.terraceMask = terraceMask;
  ledger.addStage("masks", {
    terraces: sumOf(terraceMask),
  }, {});

  ledger.gold = gold;
  return world;
}

function sumArray(arrays) {
  const out = new Float32Array(arrays[0].length);
  for (const a of arrays) for (let i = 0; i < a.length; i++) out[i] += a[i];
  return out;
}

function minOf(a) { let m = Infinity; for (let i = 0; i < a.length; i++) if (a[i] < m) m = a[i]; return m; }
function maxOf(a) { let m = -Infinity; for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i]; return m; }
