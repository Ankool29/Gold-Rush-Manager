import assert from "node:assert/strict";
import {
  ExtractionSession,
  GameError,
  GameLedger,
  GameLotLedger,
  GameSession,
  MATERIAL_METRICS,
  METRIC_UNITS,
  STOCK,
  STOCK_LOCATIONS,
  FUTURE_COMMANDS,
  WASH_RECIPES,
  splitExact,
  START_TREASURY,
  START_DAY,
  PROSPECTION_METHODS,
  estimateFromCounts,
  poissonDraw,
  prospectionRng,
} from "../src/game/index.js";
import {
  LOW_INFORMATION_VOLUME_RATIO,
  formatDepth,
  formatDepthRange,
  formatGradeShort,
  isLowInformation,
  nominalVolume,
  renderEconomy,
  renderInterval,
  renderProspectButtons,
  renderProspectReports,
} from "../src/ui/prospectViews.js";
import {
  PENDING_PAGE_SIZE,
  pendingWashLots,
  recentLots,
  renderPendingLots,
  renderRecentLots,
  renderTailingsLots,
} from "../src/ui/lotViews.js";
import { GeologyState, HydrologyState, ErosionState, SedimentationState, GoldCycleState,
  PROCESS, LITHO, createCheckpointContext } from "../src/v2/index.js";
import { publicCellView } from "../src/ui/v2Layers.js";
import { MapView, fitWidthScale } from "../src/ui/mapView.js";
import { GAME_WORLD, GAME_WORLD_VERSIONS, generateGameWorld, regenerateGameWorld } from "../src/game/world.js";
import { describeLandscape, hasLandscape } from "../src/game/landscape.js";
import { renderTerrainPixels, cellStateColor, waterDepths, visibleWater, WATER_MIN_DEPTH } from "../src/ui/terrainRender.js";
import { DUMP } from "../src/game/constants.js";

const cases = [];
const test = (name, run) => cases.push({ name, run });
const view = new DataView(new ArrayBuffer(8));

function metrics(values = {}) {
  return { ...Object.fromEntries(MATERIAL_METRICS.map((key) => [key, 0])), ...values };
}

function units(value) {
  assert.ok(Number.isFinite(value) && value >= 0);
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0);
  const exponent = Number((bits >> 52n) & 2047n);
  return ((bits & ((1n << 52n) - 1n)) | (exponent ? 1n << 52n : 0n)) <<
    BigInt(exponent ? exponent - 1 : 0);
}

function stockUnits(stocks) {
  const totals = Object.fromEntries(MATERIAL_METRICS.map((key) => [key, 0n]));
  for (const location of STOCK_LOCATIONS) {
    for (const metric of MATERIAL_METRICS) totals[metric] += units(stocks[location][metric]);
  }
  return totals;
}

function ledgerWithGravel() {
  return new GameLedger({
    initialStocks: {
      [STOCK.GRAVEL]: metrics({
        bulkVolume: 2,
        solidVolume: 1.5,
        mass: 3000,
        goldFine: 10,
        goldCoarse: 20,
      }),
    },
  });
}


function makeLot(id, { location = STOCK.GRAVEL, values = {}, provenance = { cell: 0, stratum: 0 } } = {}) {
  return { id, location, metrics: metrics(values), provenance };
}

function metricUnits(values) {
  return Object.fromEntries(MATERIAL_METRICS.map((metric) => [metric, units(values[metric])]));
}

function lotTotalsUnits(ledger) {
  const totals = Object.fromEntries(MATERIAL_METRICS.map((metric) => [metric, 0n]));
  for (const lot of ledger.snapshot().lots) {
    for (const metric of MATERIAL_METRICS) totals[metric] += units(lot.metrics[metric]);
  }
  return totals;
}

function assertNoPublicGold(value) {
  if (Array.isArray(value)) {
    for (const entry of value) assertNoPublicGold(entry);
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, entry] of Object.entries(value)) {
    assert.notEqual(key, "goldFine");
    assert.notEqual(key, "goldCoarse");
    assertNoPublicGold(entry);
  }
}


function extractionContext() {
  const geology = new GeologyState({ size: 2, cellMeters: 4, bedrockTop: [1000, 990, 980, 970] });
  geology.addDeposit(0, { period: 0, process: PROCESS.CHANNEL, litho: LITHO.GRAVEL,
    thickness: 1, porosity: 0.3, goldFine: 2, goldCoarse: 0 });
  geology.addDeposit(1, { period: 0, process: PROCESS.CHANNEL, litho: LITHO.SAND,
    thickness: 1, porosity: 0.25, goldFine: 0, goldCoarse: 3 });
  const hydrology = new HydrologyState({ geology, boundary: "closed", channelThreshold: 1 });
  const erosion = new ErosionState({ geology, hydrologyState: hydrology });
  const sediment = erosion.sediment;
  const sedimentation = new SedimentationState({ erosionState: erosion });
  const gold = new GoldCycleState({ geology, erosionState: erosion, sedimentationState: sedimentation });
  erosion.erodePeriod({ period: 0, baseDepth: 0 });
  return createCheckpointContext({ geology, hydrology, erosion, sediment, sedimentation, gold },
    { phase: "afterM3", period: 0 });
}

function expectError(code, run) {
  assert.throws(run, (error) => error instanceof GameError && error.code === code);
}

test("GameLedger — stocks extracted et snapshot JSON", () => {
  const ledger = ledgerWithGravel();
  assert.deepEqual(Object.keys(ledger.stocks), STOCK_LOCATIONS);
  assert.equal(Object.hasOwn(ledger.stocks, "ground"), false);
  assert.deepEqual(ledger.totals(), metrics({
    bulkVolume: 2, solidVolume: 1.5, mass: 3000, goldFine: 10, goldCoarse: 20,
  }));
  const snapshot = JSON.parse(JSON.stringify(ledger.snapshot()));
  const restored = GameLedger.fromSnapshot(snapshot);
  assert.deepEqual(restored.snapshot(), snapshot);
  assert.deepEqual(restored.totals(), ledger.totals());
});

test("GameLedger — transferts exacts et conservation binaire", () => {
  const ledger = ledgerWithGravel();
  const before = stockUnits(ledger.stocks);
  ledger.transfer({
    from: STOCK.GRAVEL,
    to: STOCK.TRANSIT,
    metrics: metrics({
      bulkVolume: 0.5, solidVolume: 0.375, mass: 750, goldFine: 2.5, goldCoarse: 5,
    }),
  });
  ledger.transfer({
    from: STOCK.TRANSIT,
    to: STOCK.PLANT_FEED,
    metrics: metrics({
      bulkVolume: 0.25, solidVolume: 0.1875, mass: 375, goldFine: 1.25, goldCoarse: 2.5,
    }),
  });
  assert.deepEqual(stockUnits(ledger.stocks), before);
  assert.deepEqual(ledger.stocks[STOCK.GRAVEL], metrics({
    bulkVolume: 1.5, solidVolume: 1.125, mass: 2250, goldFine: 7.5, goldCoarse: 15,
  }));
  assert.deepEqual(ledger.stocks[STOCK.TRANSIT], metrics({
    bulkVolume: 0.25, solidVolume: 0.1875, mass: 375, goldFine: 1.25, goldCoarse: 2.5,
  }));
  assert.deepEqual(ledger.stocks[STOCK.PLANT_FEED], metrics({
    bulkVolume: 0.25, solidVolume: 0.1875, mass: 375, goldFine: 1.25, goldCoarse: 2.5,
  }));
});

test("GameLedger — transactions invalides refusées sans mutation", () => {
  const ledger = ledgerWithGravel();
  const before = ledger.snapshot();
  const invalid = [
    ["UNKNOWN_STOCK", () => ledger.transfer({ from: "ground", to: STOCK.TRANSIT, metrics: metrics({ bulkVolume: 1 }) })],
    ["UNKNOWN_STOCK", () => ledger.transfer({ from: STOCK.GRAVEL, to: "plant", metrics: metrics({ bulkVolume: 1 }) })],
    ["SAME_STOCK", () => ledger.transfer({ from: STOCK.GRAVEL, to: STOCK.GRAVEL, metrics: metrics({ bulkVolume: 1 }) })],
    ["FORBIDDEN_ROUTE", () => ledger.transfer({ from: STOCK.PLANT_FEED, to: STOCK.GRAVEL, metrics: metrics({ bulkVolume: 1 }) })],
    ["INSUFFICIENT_STOCK", () => ledger.transfer({ from: STOCK.GRAVEL, to: STOCK.TRANSIT, metrics: metrics({ bulkVolume: 3 }) })],
    ["INVALID_METRICS", () => ledger.transfer({ from: STOCK.GRAVEL, to: STOCK.TRANSIT, metrics: { silver: 1 } })],
    ["INVALID_METRICS", () => ledger.transfer({ from: STOCK.GRAVEL, to: STOCK.TRANSIT, metrics: metrics({ bulkVolume: -1 }) })],
    ["EMPTY_TRANSFER", () => ledger.transfer({ from: STOCK.GRAVEL, to: STOCK.TRANSIT, metrics: metrics() })],
    ["INVALID_COMPOSITION", () => ledger.transfer({
      from: STOCK.GRAVEL, to: STOCK.TRANSIT,
      metrics: metrics({ bulkVolume: 0.5, solidVolume: 0.6 }),
    })],
  ];
  for (const [code, run] of invalid) {
    expectError(code, run);
    assert.deepEqual(ledger.snapshot(), before);
  }
});

test("GameLedger — transfert non exact refusé", () => {
  const ledger = new GameLedger({
    initialStocks: {
      [STOCK.GRAVEL]: metrics({ bulkVolume: 1e20, solidVolume: 1e20, mass: 1e20 }),
    },
  });
  const before = ledger.snapshot();
  expectError("NON_EXACT_TRANSFER", () => ledger.transfer({
    from: STOCK.GRAVEL, to: STOCK.TRANSIT,
    metrics: metrics({ bulkVolume: 1e4, solidVolume: 1e4, mass: 1e4 }),
  }));
  assert.deepEqual(ledger.snapshot(), before);
});

test("GameLedger — stock de sol interdit et stocks industriels conservés", () => {
  expectError("UNKNOWN_STOCK", () => new GameLedger({ initialStocks: { ground: metrics({ bulkVolume: 1 }) } }));
  const ledger = new GameLedger({
    initialStocks: {
      [STOCK.GRAVEL]: metrics({ bulkVolume: 1, solidVolume: 1, mass: 2650 }),
      [STOCK.RECOVERED_GOLD]: metrics({ goldFine: 1, goldCoarse: 2 }),
    },
  });
  const before = stockUnits(ledger.stocks);
  assert.deepEqual(ledger.totals().goldFine, 1);
  assert.deepEqual(ledger.totals().goldCoarse, 2);
  assert.deepEqual(stockUnits(ledger.stocks), before);
});

test("GameSession — ticks et commandes déterministes", () => {
  const make = () => new GameSession({ seed: "game-01", ledger: ledgerWithGravel() });
  const a = make(), b = make();
  a.advanceTicks(3);
  b.advanceTicks(3);
  const command = { type: "transfer", from: STOCK.GRAVEL, to: STOCK.TRANSIT,
    metrics: metrics({ bulkVolume: 0.5, solidVolume: 0.375, mass: 750, goldFine: 2.5, goldCoarse: 5 }) };
  a.command(command);
  b.command(command);
  a.command({ type: "advance", ticks: 2 });
  b.command({ type: "advance", ticks: 2 });
  assert.equal(a.tick, 5);
  assert.deepEqual(a.snapshot(), b.snapshot());
});

test("GameSession — snapshot/restauration et continuation", () => {
  const a = new GameSession({ seed: "game-02", ledger: ledgerWithGravel() });
  a.advanceTicks(4);
  a.command({ type: "transfer", from: STOCK.GRAVEL, to: STOCK.TRANSIT,
    metrics: metrics({ bulkVolume: 0.5, solidVolume: 0.375, mass: 750, goldFine: 2.5, goldCoarse: 5 }) });
  const snapshot = JSON.parse(JSON.stringify(a.snapshot()));
  const b = GameSession.fromSnapshot(snapshot);
  assert.deepEqual(b.snapshot(), snapshot);
  b.advanceTicks(1);
  b.command({ type: "transfer", from: STOCK.TRANSIT, to: STOCK.PLANT_FEED,
    metrics: metrics({ bulkVolume: 0.25, solidVolume: 0.1875, mass: 375, goldFine: 1.25, goldCoarse: 2.5 }) });
  a.restore(snapshot);
  a.advanceTicks(1);
  a.command({ type: "transfer", from: STOCK.TRANSIT, to: STOCK.PLANT_FEED,
    metrics: metrics({ bulkVolume: 0.25, solidVolume: 0.1875, mass: 375, goldFine: 1.25, goldCoarse: 2.5 }) });
  assert.deepEqual(a.snapshot(), b.snapshot());
});

test("GameSession — restauration invalide atomique", () => {
  const session = new GameSession({ seed: "game-03", ledger: ledgerWithGravel() });
  session.advanceTicks(2);
  const before = session.snapshot();
  const invalid = JSON.parse(JSON.stringify(before));
  invalid.ledger.stocks[STOCK.GRAVEL].bulkVolume = -1;
  expectError("INVALID_METRICS", () => session.restore(invalid));
  assert.deepEqual(session.snapshot(), before);
  invalid.ledger.stocks[STOCK.GRAVEL].bulkVolume = 2;
  invalid.format = "autre";
  expectError("INVALID_SNAPSHOT", () => session.restore(invalid));
  assert.deepEqual(session.snapshot(), before);
  invalid.format = "grm-game-session";
  invalid.seed = "";
  expectError("INVALID_SEED", () => session.restore(invalid));
  assert.deepEqual(session.snapshot(), before);
});

test("GameSession — commandes futures refusées explicitement", () => {
  const session = new GameSession({ seed: "game-04", ledger: ledgerWithGravel() });
  const before = session.snapshot();
  for (const type of FUTURE_COMMANDS) {
    expectError("NOT_IMPLEMENTED", () => session.command({ type }));
    assert.deepEqual(session.snapshot(), before);
  }
  expectError("UNKNOWN_COMMAND", () => session.command({ type: "fly" }));
  expectError("INVALID_COMMAND", () => session.command(null));
  expectError("INVALID_TICKS", () => session.advanceTicks(-1));
  expectError("INVALID_TICKS", () => session.advanceTicks(1.5));
  assert.deepEqual(session.snapshot(), before);
});

test("GameSession — conservation après restauration et reprise", () => {
  const a = new GameSession({ seed: "game-05", ledger: ledgerWithGravel() });
  const b = new GameSession({ seed: "game-05", ledger: ledgerWithGravel() });
  const before = stockUnits(a.ledger.stocks);
  for (const session of [a, b]) {
    session.advanceTicks(1);
    session.command({ type: "transfer", from: STOCK.GRAVEL, to: STOCK.TRANSIT,
      metrics: metrics({ bulkVolume: 0.5, solidVolume: 0.375, mass: 750, goldFine: 2.5, goldCoarse: 5 }) });
  }
  const restored = GameSession.fromSnapshot(JSON.parse(JSON.stringify(a.snapshot())));
  for (const session of [a, b, restored]) {
    session.advanceTicks(1);
    session.command({ type: "transfer", from: STOCK.TRANSIT, to: STOCK.PLANT_FEED,
      metrics: metrics({ bulkVolume: 0.25, solidVolume: 0.1875, mass: 375, goldFine: 1.25, goldCoarse: 2.5 }) });
    assert.deepEqual(stockUnits(session.ledger.stocks), before);
  }
  assert.deepEqual(a.snapshot(), b.snapshot());
  assert.deepEqual(restored.snapshot(), a.snapshot());
});


test("GameLedger — composition de transport protégée", () => {
  const ledger = ledgerWithGravel();
  const before = ledger.snapshot();
  expectError("INVALID_COMPOSITION", () => ledger.transfer({
    from: STOCK.GRAVEL, to: STOCK.TRANSIT,
    metrics: metrics({ goldFine: 2.5, goldCoarse: 5 }),
  }));
  expectError("INVALID_COMPOSITION", () => ledger.transfer({
    from: STOCK.GRAVEL, to: STOCK.TRANSIT,
    metrics: metrics({ bulkVolume: 0.5, solidVolume: 0.375, mass: 750 }),
  }));
  expectError("INVALID_COMPOSITION", () => ledger.transfer({
    from: STOCK.GRAVEL, to: STOCK.TRANSIT,
    metrics: metrics({ bulkVolume: 0.5, solidVolume: 0.375, mass: 800, goldFine: 2.5, goldCoarse: 5 }),
  }));
  assert.deepEqual(ledger.snapshot(), before);
});

test("GameLedger — stocks physiquement incohérents refusés", () => {
  expectError("INVALID_LEDGER", () => new GameLedger({
    initialStocks: { [STOCK.GRAVEL]: metrics({ bulkVolume: 1, solidVolume: 0, mass: 0 }) },
  }));
  expectError("INVALID_LEDGER", () => new GameLedger({
    initialStocks: { [STOCK.GRAVEL]: metrics({ bulkVolume: 1, solidVolume: 1, mass: 0.001, goldFine: 2 }) },
  }));
  expectError("INVALID_LEDGER", () => new GameLedger({
    initialStocks: { [STOCK.GRAVEL]: metrics({ bulkVolume: 0, solidVolume: 0, mass: 1 }) },
  }));
  expectError("INVALID_LEDGER", () => new GameLedger({
    initialStocks: { [STOCK.RECOVERED_GOLD]: metrics({ bulkVolume: 1, goldFine: 1 }) },
  }));
});

test("GameLedger — exceptions légitimes des stocks d'or", () => {
  const ledger = new GameLedger({
    initialStocks: {
      [STOCK.RECOVERED_GOLD]: metrics({ goldFine: 1, goldCoarse: 2 }),
      [STOCK.SOLD_GOLD]: metrics({ goldFine: 0.5 }),
    },
  });
  assert.deepEqual(ledger.totals().goldFine, 1.5);
  assert.deepEqual(ledger.totals().goldCoarse, 2);
  const snapshot = JSON.parse(JSON.stringify(ledger.snapshot()));
  const restored = GameLedger.fromSnapshot(snapshot);
  assert.deepEqual(restored.snapshot(), snapshot);
});

test("GameLedger — agrégats non finis refusés", () => {
  const huge = metrics({ bulkVolume: Number.MAX_VALUE, solidVolume: Number.MAX_VALUE, mass: Number.MAX_VALUE });
  let error = null;
  try {
    new GameLedger({ initialStocks: { [STOCK.GRAVEL]: huge, [STOCK.TRANSIT]: huge } });
  } catch (caught) { error = caught; }
  assert.ok(error instanceof GameError);
  assert.equal(error.code, "INVALID_LEDGER");
  assert.ok(error.details.some((issue) => issue.type === "nonFiniteTotals"));
  const snapshot = ledgerWithGravel().snapshot();
  snapshot.initialStocks[STOCK.GRAVEL] = huge;
  snapshot.initialStocks[STOCK.TRANSIT] = huge;
  snapshot.stocks = JSON.parse(JSON.stringify(snapshot.initialStocks));
  expectError("INVALID_LEDGER", () => GameLedger.fromSnapshot(snapshot));
});

test("GameLedger — valeurs subnormales et snapshot", () => {
  const tiny = Number.MIN_VALUE;
  const ledger = new GameLedger({
    initialStocks: {
      [STOCK.GRAVEL]: metrics({ bulkVolume: 2 * tiny, solidVolume: 2 * tiny, mass: 2 * tiny }),
      [STOCK.RECOVERED_GOLD]: metrics({ goldFine: tiny, goldCoarse: 2 * tiny }),
    },
  });
  const before = stockUnits(ledger.stocks);
  ledger.transfer({
    from: STOCK.GRAVEL, to: STOCK.TRANSIT,
    metrics: metrics({ bulkVolume: tiny, solidVolume: tiny, mass: tiny }),
  });
  assert.deepEqual(stockUnits(ledger.stocks), before);
  const snapshot = JSON.parse(JSON.stringify(ledger.snapshot()));
  assert.deepEqual(GameLedger.fromSnapshot(snapshot).snapshot(), snapshot);
});

test("GameSession — limites des ticks", () => {
  const session = new GameSession({ seed: "game-06", ledger: ledgerWithGravel() });
  session.advanceTicks(Number.MAX_SAFE_INTEGER);
  assert.equal(session.tick, Number.MAX_SAFE_INTEGER);
  const before = session.snapshot();
  expectError("INVALID_TICKS", () => session.advanceTicks(1));
  assert.deepEqual(session.snapshot(), before);
  expectError("INVALID_TICKS", () => new GameSession({
    seed: "game-06", tick: Number.MAX_SAFE_INTEGER + 1, ledger: ledgerWithGravel(),
  }));
  const invalid = JSON.parse(JSON.stringify(before));
  invalid.tick = Number.MAX_SAFE_INTEGER + 1;
  expectError("INVALID_TICKS", () => session.restore(invalid));
  assert.deepEqual(session.snapshot(), before);
});

test("GameSession — restauration invalide de composition et agrégats", () => {
  const session = new GameSession({ seed: "game-07", ledger: ledgerWithGravel() });
  const before = session.snapshot();
  const invalidComposition = JSON.parse(JSON.stringify(before));
  invalidComposition.ledger.stocks[STOCK.GRAVEL].solidVolume = 3;
  expectError("INVALID_LEDGER", () => session.restore(invalidComposition));
  assert.deepEqual(session.snapshot(), before);
  const huge = metrics({ bulkVolume: Number.MAX_VALUE, solidVolume: Number.MAX_VALUE, mass: Number.MAX_VALUE });
  const invalidTotals = JSON.parse(JSON.stringify(before));
  invalidTotals.ledger.initialStocks[STOCK.GRAVEL] = huge;
  invalidTotals.ledger.stocks[STOCK.GRAVEL] = huge;
  invalidTotals.ledger.initialStocks[STOCK.TRANSIT] = huge;
  invalidTotals.ledger.stocks[STOCK.TRANSIT] = huge;
  expectError("INVALID_LEDGER", () => session.restore(invalidTotals));
  assert.deepEqual(session.snapshot(), before);
});


test("GameLedger — unités physiques du contrat V2", () => {
  assert.deepEqual(METRIC_UNITS, {
    bulkVolume: "m³",
    solidVolume: "m³",
    mass: "kg",
    goldFine: "g",
    goldCoarse: "g",
  });
  const ledger = new GameLedger({
    initialStocks: {
      [STOCK.GRAVEL]: metrics({
        bulkVolume: 0.001,
        solidVolume: 0.001,
        mass: 2.65,
        goldFine: 5,
        goldCoarse: 0,
      }),
    },
  });
  assert.deepEqual(ledger.totals(), metrics({
    bulkVolume: 0.001,
    solidVolume: 0.001,
    mass: 2.65,
    goldFine: 5,
    goldCoarse: 0,
  }));
  const snapshot = JSON.parse(JSON.stringify(ledger.snapshot()));
  assert.deepEqual(GameLedger.fromSnapshot(snapshot).snapshot(), snapshot);
});

test("GameLedger — or fin et grossier comparés en grammes", () => {
  const exact = new GameLedger({
    initialStocks: {
      [STOCK.GRAVEL]: metrics({
        bulkVolume: 1, solidVolume: 1, mass: 3,
        goldFine: 2000, goldCoarse: 1000,
      }),
    },
  });
  assert.equal(exact.totals().goldFine, 2000);
  expectError("INVALID_LEDGER", () => new GameLedger({
    initialStocks: {
      [STOCK.GRAVEL]: metrics({
        bulkVolume: 1, solidVolume: 1, mass: 3,
        goldFine: 2000, goldCoarse: 1001,
      }),
    },
  }));
  expectError("INVALID_LEDGER", () => new GameLedger({
    initialStocks: {
      [STOCK.GRAVEL]: metrics({
        bulkVolume: 0.001, solidVolume: 0.001, mass: 0.00265, goldFine: 5,
      }),
    },
  }));
});

test("GameLedger — unités, subnormaux et restauration", () => {
  const tiny = Number.MIN_VALUE;
  const accepted = new GameLedger({
    initialStocks: {
      [STOCK.GRAVEL]: metrics({
        bulkVolume: tiny, solidVolume: tiny, mass: tiny,
        goldFine: 1000 * tiny, goldCoarse: 0,
      }),
    },
  });
  const snapshot = JSON.parse(JSON.stringify(accepted.snapshot()));
  assert.deepEqual(GameLedger.fromSnapshot(snapshot).snapshot(), snapshot);
  expectError("INVALID_LEDGER", () => new GameLedger({
    initialStocks: {
      [STOCK.GRAVEL]: metrics({
        bulkVolume: tiny, solidVolume: tiny, mass: tiny,
        goldFine: 2000 * tiny, goldCoarse: 0,
      }),
    },
  }));
});

test("GameLedger — transport proportionnel du fragment V2", () => {
  const ledger = new GameLedger({
    initialStocks: {
      [STOCK.GRAVEL]: metrics({
        bulkVolume: 0.001,
        solidVolume: 0.001,
        mass: 2.65,
        goldFine: 5,
        goldCoarse: 0,
      }),
    },
  });
  const before = stockUnits(ledger.stocks);
  ledger.transfer({
    from: STOCK.GRAVEL,
    to: STOCK.TRANSIT,
    metrics: metrics({
      bulkVolume: 0.0005,
      solidVolume: 0.0005,
      mass: 1.325,
      goldFine: 2.5,
      goldCoarse: 0,
    }),
  });
  assert.deepEqual(stockUnits(ledger.stocks), before);
  assert.deepEqual(ledger.stocks[STOCK.GRAVEL], metrics({
    bulkVolume: 0.0005,
    solidVolume: 0.0005,
    mass: 1.325,
    goldFine: 2.5,
    goldCoarse: 0,
  }));
  assert.deepEqual(ledger.stocks[STOCK.TRANSIT], metrics({
    bulkVolume: 0.0005,
    solidVolume: 0.0005,
    mass: 1.325,
    goldFine: 2.5,
    goldCoarse: 0,
  }));
});


test("GameLotLedger — deux lots hétérogènes au même emplacement", () => {
  const ledger = new GameLotLedger();
  const a = ledger.registerLot(makeLot("A", {
    values: { bulkVolume: 2, solidVolume: 2, mass: 5300, goldFine: 10, goldCoarse: 2 },
    provenance: { cell: 0, stratum: 0, eventId: 3, period: 0 },
  }));
  const b = ledger.registerLot(makeLot("B", {
    values: { bulkVolume: 0.5, solidVolume: 0.5, mass: 1325, goldFine: 0, goldCoarse: 2 },
    provenance: { cell: 1, stratum: 2, eventId: 4, period: 1 },
  }));
  assert.equal(ledger.snapshot().lots.length, 2);
  assert.equal(ledger.snapshot().lots[0].location, STOCK.GRAVEL);
  assert.equal(ledger.snapshot().lots[1].location, STOCK.GRAVEL);
  assert.equal(ledger.snapshot().lots[0].id, "A");
  assert.equal(ledger.snapshot().lots[1].id, "B");
  assertNoPublicGold(a);
  assertNoPublicGold(b);
  assert.deepEqual(lotTotalsUnits(ledger), metricUnits(ledger.totals()));
  assert.deepEqual(metricUnits(ledger.initialTotals()), metricUnits(ledger.totals()));
  assert.ok(ledger.validate().ok, JSON.stringify(ledger.validate().issues));
});

test("GameLotLedger — entrées contrôlées et identifiants uniques", () => {
  const ledger = new GameLotLedger();
  assert.deepEqual(ledger.totals(), metrics());
  assert.deepEqual(ledger.initialTotals(), metrics());
  ledger.registerLot(makeLot("A", {
    values: { bulkVolume: 1, solidVolume: 1, mass: 2650, goldFine: 5, goldCoarse: 0 },
  }));
  const before = ledger.snapshot();
  expectError("DUPLICATE_LOT_ID", () => ledger.registerLot(makeLot("A", {
    values: { bulkVolume: 0.5, solidVolume: 0.5, mass: 1325, goldFine: 2, goldCoarse: 0 },
  })));
  assert.deepEqual(ledger.snapshot(), before);
  expectError("INVALID_PROVENANCE", () => ledger.registerLot(makeLot("C", {
    values: { bulkVolume: 0.5, solidVolume: 0.5, mass: 1325, goldFine: 2, goldCoarse: 0 },
    provenance: { cell: 0 },
  })));
  expectError("INVALID_PROVENANCE", () => ledger.registerLot(makeLot("C", {
    values: { bulkVolume: 0.5, solidVolume: 0.5, mass: 1325, goldFine: 2, goldCoarse: 0 },
    provenance: { cell: 0, stratum: 0, details: { goldFine: 2 } },
  })));
  expectError("EMPTY_LOT", () => ledger.registerLot(makeLot("D")));
  assert.deepEqual(ledger.snapshot(), before);
  const auto = ledger.registerLot({
    location: STOCK.GRAVEL,
    metrics: metrics({ bulkVolume: 0.5, solidVolume: 0.5, mass: 1325, goldFine: 2, goldCoarse: 0 }),
    provenance: { cell: 2, stratum: 1 },
  });
  assert.equal(ledger.snapshot().lots.some((lot) => lot.id === auto.id), true);
  assert.notEqual(auto.id, "A");
});

test("GameLotLedger — transfert complet préserve identité et provenance", () => {
  const ledger = new GameLotLedger();
  const provenance = { cell: 3, stratum: 1, eventId: 9, period: 2 };
  ledger.registerLot(makeLot("A", {
    values: { bulkVolume: 1, solidVolume: 1, mass: 2650, goldFine: 5, goldCoarse: 1 },
    provenance,
  }));
  const result = ledger.transferLot({ id: "A", to: STOCK.TRANSIT });
  assert.equal(result.split, false);
  assert.equal(result.from, STOCK.GRAVEL);
  assert.equal(result.to, STOCK.TRANSIT);
  assert.equal(result.lot.id, "A");
  assert.deepEqual(result.lot.provenance, provenance);
  assertNoPublicGold(result);
  assert.equal(ledger.snapshot().lots[0].location, STOCK.TRANSIT);
  assert.deepEqual(metricUnits(ledger.initialTotals()), metricUnits(ledger.totals()));
  assert.ok(ledger.validate().ok, JSON.stringify(ledger.validate().issues));
  const restored = GameLotLedger.fromSnapshot(JSON.parse(JSON.stringify(ledger.snapshot())));
  assert.deepEqual(restored.snapshot(), ledger.snapshot());
});

test("GameLotLedger — transfert partiel exact et conservation", () => {
  const ledger = new GameLotLedger();
  ledger.registerLot(makeLot("A", {
    values: { bulkVolume: 2, solidVolume: 2, mass: 5300, goldFine: 10, goldCoarse: 2 },
    provenance: { cell: 0, stratum: 0 },
  }));
  const before = metricUnits(ledger.totals());
  const result = ledger.transferLot({
    id: "A",
    to: STOCK.TRANSIT,
    metrics: metrics({ bulkVolume: 1, solidVolume: 1, mass: 2650, goldFine: 5, goldCoarse: 1 }),
  });
  assert.equal(result.split, true);
  assert.equal(result.parentLotId, "A");
  assert.notEqual(result.lot.id, "A");
  assert.equal(result.lot.provenance.parentLotId, "A");
  assertNoPublicGold(result);
  assert.deepEqual(metricUnits(ledger.totals()), before);
  assert.deepEqual(metricUnits(ledger.initialTotals()), before);
  const lots = ledger.snapshot().lots;
  assert.equal(lots.length, 2);
  assert.equal(lots.find((lot) => lot.id === "A").location, STOCK.GRAVEL);
  assert.equal(lots.find((lot) => lot.id === result.lot.id).location, STOCK.TRANSIT);
  assert.deepEqual(lots.find((lot) => lot.id === "A").metrics, metrics({
    bulkVolume: 1, solidVolume: 1, mass: 2650, goldFine: 5, goldCoarse: 1,
  }));
  assert.ok(ledger.validate().ok, JSON.stringify(ledger.validate().issues));
  const restored = GameLotLedger.fromSnapshot(JSON.parse(JSON.stringify(ledger.snapshot())));
  assert.deepEqual(restored.snapshot(), ledger.snapshot());
});

test("GameLotLedger — transferts invalides atomiques", () => {
  const ledger = new GameLotLedger();
  ledger.registerLot(makeLot("A", {
    values: { bulkVolume: 2, solidVolume: 2, mass: 5300, goldFine: 10, goldCoarse: 2 },
  }));
  ledger.registerLot(makeLot("B", {
    location: STOCK.PLANT_FEED,
    values: { bulkVolume: 0.5, solidVolume: 0.5, mass: 1325, goldFine: 2, goldCoarse: 0 },
  }));
  const before = JSON.parse(JSON.stringify(ledger.snapshot()));
  expectError("INVALID_COMPOSITION", () => ledger.transferLot({
    id: "A", to: STOCK.TRANSIT,
    metrics: metrics({ bulkVolume: 1, solidVolume: 1, mass: 2650, goldFine: 0, goldCoarse: 0 }),
  }));
  assert.deepEqual(ledger.snapshot(), before);
  expectError("NON_EXACT_TRANSFER", () => ledger.transferLot({
    id: "A", to: STOCK.TRANSIT,
    metrics: metrics({ bulkVolume: 3, solidVolume: 3, mass: 7950, goldFine: 15, goldCoarse: 3 }),
  }));
  assert.deepEqual(ledger.snapshot(), before);
  expectError("FORBIDDEN_ROUTE", () => ledger.transferLot({ id: "B", to: STOCK.GRAVEL }));
  assert.deepEqual(ledger.snapshot(), before);
  expectError("DUPLICATE_LOT_ID", () => ledger.transferLot({
    id: "A", to: STOCK.TRANSIT, newLotId: "B",
    metrics: metrics({ bulkVolume: 1, solidVolume: 1, mass: 2650, goldFine: 5, goldCoarse: 1 }),
  }));
  assert.deepEqual(ledger.snapshot(), before);
  expectError("UNKNOWN_LOT", () => ledger.transferLot({ id: "missing", to: STOCK.TRANSIT }));
  assert.deepEqual(ledger.snapshot(), before);
});

test("GameLotLedger — lot non exact et agrégat non fini refusés", () => {
  const ledger = new GameLotLedger();
  ledger.registerLot(makeLot("huge", {
    values: { bulkVolume: 1e20, solidVolume: 1e20, mass: 1e20, goldFine: 0, goldCoarse: 0 },
  }));
  const before = ledger.snapshot();
  expectError("NON_EXACT_TRANSFER", () => ledger.transferLot({
    id: "huge", to: STOCK.TRANSIT,
    metrics: metrics({ bulkVolume: 1e4, solidVolume: 1e4, mass: 1e4, goldFine: 0, goldCoarse: 0 }),
  }));
  assert.deepEqual(ledger.snapshot(), before);
  const huge = metrics({ bulkVolume: Number.MAX_VALUE, solidVolume: Number.MAX_VALUE, mass: Number.MAX_VALUE });
  const snapshot = ledger.snapshot();
  snapshot.lots.push({ id: "overflow", location: STOCK.TRANSIT, metrics: huge,
    provenance: { cell: 1, stratum: 1 } });
  expectError("INVALID_LOT_LEDGER", () => GameLotLedger.fromSnapshot(snapshot));
});

test("GameLotLedger — résultats publics sans or", () => {
  const ledger = new GameLotLedger();
  const registered = ledger.registerLot(makeLot("A", {
    values: { bulkVolume: 1, solidVolume: 1, mass: 2650, goldFine: 5, goldCoarse: 2 },
    provenance: { cell: 0, stratum: 0 },
  }));
  assertNoPublicGold(registered);
  assertNoPublicGold(ledger.getPublicLot("A"));
  const transferred = ledger.transferLot({ id: "A", to: STOCK.TRANSIT });
  assertNoPublicGold(transferred);
  assert.equal(ledger.snapshot().lots[0].metrics.goldFine, 5);
  assert.equal(ledger.snapshot().lots[0].metrics.goldCoarse, 2);
});



test("GameLotLedger — deux extractions V2 réelles non exactement additionnables", () => {
  const geology = new GeologyState({ size: 2, cellMeters: 4, bedrockTop: [1000, 990, 980, 970] });
  geology.addDeposit(0, { period: 0, process: PROCESS.CHANNEL, litho: LITHO.GRAVEL,
    thickness: 1, porosity: 0.3, goldFine: 2, goldCoarse: 0 });
  geology.addDeposit(1, { period: 0, process: PROCESS.CHANNEL, litho: LITHO.SAND,
    thickness: 1, porosity: 0.25, goldFine: 0, goldCoarse: 3 });
  const hydrology = new HydrologyState({ geology, boundary: "closed", channelThreshold: 1 });
  const erosion = new ErosionState({ geology, hydrologyState: hydrology });
  const sedimentation = new SedimentationState({ erosionState: erosion });
  const gold = new GoldCycleState({ geology, erosionState: erosion, sedimentationState: sedimentation });
  erosion.erodePeriod({ period: 0, baseDepth: 0 });
  const ledger = new GameLotLedger();
  const results = [];
  const extracted = [];
  for (const [cell, volume, sampleArea] of [[0, 0.01, 0.1], [1, 0.02, 0.2]]) {
    const result = geology.extractMaterial(cell, { volume, sampleArea, period: 0 });
    extracted.push(metricUnits({
      bulkVolume: result.removedBulkVolume,
      solidVolume: result.removedSolidVolume,
      mass: result.removedMass,
      goldFine: result.removedGoldFine,
      goldCoarse: result.removedGoldCoarse,
    }));
    const strata = result.removedStrata.map((s) => ({
      eventId: s.eventId, period: s.period, process: s.process, litho: s.litho,
      thickness: s.thickness, partial: s.partial,
    }));
    const publicLot = ledger.registerLot({
      location: STOCK.GRAVEL,
      metrics: metrics({
        bulkVolume: result.removedBulkVolume,
        solidVolume: result.removedSolidVolume,
        mass: result.removedMass,
        goldFine: result.removedGoldFine,
        goldCoarse: result.removedGoldCoarse,
      }),
      provenance: { cell, stratum: strata[0].eventId, strata,
        eventId: result.sampleEventId, period: result.period },
    });
    assertNoPublicGold(publicLot);
    results.push(publicLot);
  }
  assert.equal(results.length, 2);
  assert.equal(ledger.snapshot().lots.length, 2);
  assert.equal(new Set(results.map((lot) => lot.id)).size, 2);
  const expected = Object.fromEntries(MATERIAL_METRICS.map((metric) => [
    metric, extracted.reduce((sum, unitsValue) => sum + unitsValue[metric], 0n),
  ]));
  assert.deepEqual(ledger.totalsExact().total, expected);
  assert.deepEqual(ledger.initialTotalsExact(), expected);
  assert.ok(geology.validate().ok, JSON.stringify(geology.validate().issues));
  assert.ok(ledger.validate().ok, JSON.stringify(ledger.validate().issues));
});

test("GameLotLedger — agrégats exacts après transferts et snapshots", () => {
  const ledger = new GameLotLedger();
  ledger.registerLot(makeLot("A", {
    values: { bulkVolume: 2, solidVolume: 2, mass: 5300, goldFine: 10, goldCoarse: 2 },
  }));
  ledger.registerLot(makeLot("B", {
    values: { bulkVolume: 0.5, solidVolume: 0.5, mass: 1325, goldFine: 0, goldCoarse: 2 },
    provenance: { cell: 1, stratum: 2 },
  }));
  const exact = ledger.totalsExact().total;
  ledger.transferLot({ id: "A", to: STOCK.TRANSIT,
    metrics: metrics({ bulkVolume: 1, solidVolume: 1, mass: 2650, goldFine: 5, goldCoarse: 1 }) });
  ledger.transferLot({ id: "B", to: STOCK.TRANSIT });
  assert.deepEqual(ledger.totalsExact().total, exact);
  assert.deepEqual(ledger.initialTotalsExact(), exact);
  assert.deepEqual(ledger.totalsExact().byLocation[STOCK.GRAVEL], metricUnits({
    bulkVolume: 1, solidVolume: 1, mass: 2650, goldFine: 5, goldCoarse: 1,
  }));
  assert.deepEqual(ledger.totalsExact().byLocation[STOCK.TRANSIT], metricUnits({
    bulkVolume: 1.5, solidVolume: 1.5, mass: 3975, goldFine: 5, goldCoarse: 3,
  }));
  assert.ok(ledger.validate().ok, JSON.stringify(ledger.validate().issues));
  const snapshot = JSON.parse(JSON.stringify(ledger.snapshot()));
  const restored = GameLotLedger.fromSnapshot(snapshot);
  assert.deepEqual(restored.snapshot(), snapshot);
  assert.deepEqual(restored.totalsExact(), ledger.totalsExact());
});

test("GameLotLedger — vue Number non finie refusée sans mutation", () => {
  const ledger = new GameLotLedger();
  const huge = metrics({ bulkVolume: Number.MAX_VALUE, solidVolume: Number.MAX_VALUE, mass: Number.MAX_VALUE });
  ledger.registerLot({ id: "H1", location: STOCK.GRAVEL, metrics: huge,
    provenance: { cell: 0, stratum: 0 } });
  const before = ledger.snapshot();
  expectError("NON_FINITE_VIEW", () => ledger.registerLot({ id: "H2", location: STOCK.GRAVEL,
    metrics: huge, provenance: { cell: 1, stratum: 0 } }));
  assert.deepEqual(ledger.snapshot(), before);
  assert.deepEqual(ledger.totalsExact().total, metricUnits(huge));
});



test("ExtractionSession — extraction réelle et crédit lot", async () => {
  const session = new ExtractionSession({ context: extractionContext(), seed: "extract-01" });
  const result = await session.extract({ commandId: "c1", cell: 0, volume: 0.01, sampleArea: 0.1 });
  assert.equal(result.status, "extracted");
  assert.equal(result.cell, 0);
  assert.ok(result.volume > 0);
  assert.equal(typeof result.lotId, "string");
  assertNoPublicGold(result);
  assert.deepEqual(session.getCommandResult("c1"), result);
  assertNoPublicGold(session.getCommandResult("c1"));
  assert.equal(session.commands.size, 1);
  assert.equal(session.context.state.geology.budgets.sample.count, 1);
  const lots = session.lotLedger.snapshot().lots;
  assert.equal(lots.length, 1);
  assert.deepEqual(lots[0].metrics, session.commands.get("c1").metrics);
  assert.ok(lots[0].metrics.goldFine > 0);
  assert.equal(session.context.state.geology.budgets.sample.removedGoldFine > 0, true);
  assert.ok(session.validate().ok, JSON.stringify(session.validate().issues));
});

test("ExtractionSession — plusieurs extractions et compositions différentes", async () => {
  const session = new ExtractionSession({ context: extractionContext(), seed: "extract-02" });
  await session.extract({ commandId: "c1", cell: 0, volume: 0.01, sampleArea: 0.1 });
  await session.extract({ commandId: "c2", cell: 0, volume: 0.02, sampleArea: 0.2 });
  await session.extract({ commandId: "c3", cell: 1, volume: 0.02, sampleArea: 0.2 });
  assert.equal(session.commands.size, 3);
  assert.equal(session.context.state.geology.budgets.sample.count, 3);
  assert.equal(session.lotLedger.snapshot().lots.length, 3);
  const exact = lotTotalsUnits(session.lotLedger);
  assert.deepEqual(exact, session.lotLedger.totalsExact().total);
  assert.deepEqual(session.lotLedger.initialTotalsExact(), exact);
  const lots = session.lotLedger.snapshot().lots;
  assert.equal(lots.find((lot) => lot.provenance.cell === 0).metrics.goldCoarse, 0);
  assert.ok(lots.find((lot) => lot.provenance.cell === 1).metrics.goldCoarse > 0);
  assert.ok(session.validate().ok, JSON.stringify(session.validate().issues));
});

test("ExtractionSession — idempotence et conflit de clé", async () => {
  const session = new ExtractionSession({ context: extractionContext(), seed: "extract-03" });
  const first = await session.extract({ commandId: "same", cell: 0, volume: 0.01, sampleArea: 0.1 });
  const before = await session.snapshot();
  const replay = await session.extract({ commandId: "same", cell: 0, volume: 0.01, sampleArea: 0.1 });
  assert.deepEqual(replay, first);
  assert.deepEqual(await session.snapshot(), before);
  await assert.rejects(
    () => session.extract({ commandId: "same", cell: 1, volume: 0.01, sampleArea: 0.1 }),
    (error) => error instanceof GameError && error.code === "IDEMPOTENCY_CONFLICT"
  );
  assert.deepEqual(await session.snapshot(), before);
});

test("ExtractionSession — extraction partielle et terrain épuisé", async () => {
  const session = new ExtractionSession({ context: extractionContext(), seed: "extract-04" });
  const partial = await session.extract({ commandId: "partial", cell: 0, volume: 0.01, sampleArea: 0.1 });
  assert.ok(partial.volume > 0);
  const before = await session.snapshot();
  await assert.rejects(
    () => session.extract({ commandId: "empty", cell: 2, volume: 0.01, sampleArea: 0.1 }),
    /disponible/
  );
  assert.deepEqual(await session.snapshot(), before);
  assert.equal(session.commands.size, 1);
  assert.equal(session.context.state.geology.budgets.sample.count, 1);
});

test("ExtractionSession — rollback après débit V2", async () => {
  const session = new ExtractionSession({ context: extractionContext(), seed: "extract-05" });
  const before = await session.snapshot();
  session.lotLedger.registerLot = () => { throw new Error("lot registration injected"); };
  await assert.rejects(
    () => session.extract({ commandId: "fail", cell: 0, volume: 0.01, sampleArea: 0.1 }),
    /lot registration injected/
  );
  assert.deepEqual(await session.snapshot(), before);
  assert.equal(session.commands.size, 0);
  assert.equal(session.context.state.geology.budgets.sample.count, 0);
  const retry = await session.extract({ commandId: "fail", cell: 0, volume: 0.01, sampleArea: 0.1 });
  assert.equal(retry.status, "extracted");
  assert.ok(session.validate().ok, JSON.stringify(session.validate().issues));
});

test("ExtractionSession — rollback pendant le crédit du lot", async () => {
  const session = new ExtractionSession({ context: extractionContext(), seed: "extract-06" });
  const before = await session.snapshot();
  const original = session.lotLedger.registerLot.bind(session.lotLedger);
  session.lotLedger.registerLot = (input) => {
    original(input);
    throw new Error("lot credit injected");
  };
  await assert.rejects(
    () => session.extract({ commandId: "fail", cell: 1, volume: 0.02, sampleArea: 0.2 }),
    /lot credit injected/
  );
  assert.deepEqual(await session.snapshot(), before);
  assert.equal(session.commands.size, 0);
  assert.equal(session.lotLedger.snapshot().lots.length, 0);
  const retry = await session.extract({ commandId: "fail", cell: 1, volume: 0.02, sampleArea: 0.2 });
  assert.equal(retry.status, "extracted");
  assert.ok(session.validate().ok, JSON.stringify(session.validate().issues));
});

test("ExtractionSession — snapshot/restauration déterministe", async () => {
  const session = new ExtractionSession({ context: extractionContext(), seed: "extract-07" });
  const first = await session.extract({ commandId: "c1", cell: 0, volume: 0.01, sampleArea: 0.1 });
  const snapshot = JSON.parse(JSON.stringify(await session.snapshot()));
  const restored = await ExtractionSession.fromSnapshot(snapshot);
  assert.deepEqual(await restored.snapshot(), snapshot);
  const replay = await restored.extract({ commandId: "c1", cell: 0, volume: 0.01, sampleArea: 0.1 });
  assert.deepEqual(replay, first);
  assert.deepEqual(await restored.snapshot(), snapshot);
  const second = await restored.extract({ commandId: "c2", cell: 1, volume: 0.02, sampleArea: 0.2 });
  assert.equal(second.status, "extracted");
  assert.ok(restored.validate().ok, JSON.stringify(restored.validate().issues));
  const invalid = JSON.parse(JSON.stringify(await restored.snapshot()));
  invalid.checkpoint = "invalid";
  await assert.rejects(() => session.restore(invalid), (error) =>
    error instanceof GameError && error.code === "INVALID_SNAPSHOT");
  assert.ok(session.validate().ok);
});

test("ExtractionSession — non-divulgation publique", async () => {
  const session = new ExtractionSession({ context: extractionContext(), seed: "extract-08" });
  const result = await session.extract({ commandId: "c1", cell: 0, volume: 0.01, sampleArea: 0.1 });
  assertNoPublicGold(result);
  assertNoPublicGold(session.getCommandResult("c1"));
  assertNoPublicGold(session.getPublicLot(result.lotId));
  assertNoPublicGold(session.getPublicLots());
  assertNoPublicGold(session.getPublicInventory());
  assert.equal(Object.hasOwn(result, "goldFine"), false);
  assert.equal(Object.hasOwn(result, "goldCoarse"), false);
});

function availableVolume(session, cell) {
  const geology = session.context.state.geology;
  return geology.strata.totalThickness(cell) * geology.cellArea;
}

test("ExtractionSession — extractions concurrentes sur le même matériau", async () => {
  const session = new ExtractionSession({ context: extractionContext(), seed: "concurrent-01" });
  const geology = session.context.state.geology;
  const volume = availableVolume(session, 0);
  assert.ok(volume > 0);
  const first = session.extract({ commandId: "a", cell: 0, volume, sampleArea: geology.cellArea });
  const second = session.extract({ commandId: "b", cell: 0, volume, sampleArea: geology.cellArea });
  const [a, b] = await Promise.allSettled([first, second]);
  assert.equal(a.status, "fulfilled");
  assert.equal(b.status, "rejected");
  assert.match(b.reason.message, /disponible/);
  assert.equal(session.commands.size, 1);
  assert.equal(session.context.state.geology.budgets.sample.count, 1);
  assert.equal(session.lotLedger.snapshot().lots.length, 1);
  assert.ok(availableVolume(session, 0) < volume);
  assert.ok(session.validate().ok, JSON.stringify(session.validate().issues));
  const next = await session.extract({ commandId: "c", cell: 1, volume: 0.02, sampleArea: 0.2 });
  assert.equal(next.status, "extracted");
  assert.ok(session.validate().ok, JSON.stringify(session.validate().issues));
});

test("ExtractionSession — commandes concurrentes exécutées dans l'ordre d'appel", async () => {
  const session = new ExtractionSession({ context: extractionContext(), seed: "concurrent-02" });
  const results = await Promise.all([
    session.extract({ commandId: "c1", cell: 0, volume: 0.01, sampleArea: 0.1 }),
    session.extract({ commandId: "c2", cell: 1, volume: 0.02, sampleArea: 0.2 }),
    session.extract({ commandId: "c1", cell: 0, volume: 0.01, sampleArea: 0.1 }),
  ]);
  assert.deepEqual(results.map((result) => result.lotId), ["lot-1", "lot-2", "lot-1"]);
  assert.deepEqual(results[2], results[0]);
  assert.equal(session.commands.size, 2);
  assert.equal(session.context.state.geology.budgets.sample.count, 2);
  assert.ok(session.validate().ok, JSON.stringify(session.validate().issues));
});

test("ExtractionSession — sauvegarde cohérente pendant une extraction", async () => {
  const session = new ExtractionSession({ context: extractionContext(), seed: "concurrent-03" });
  const pending = session.extract({ commandId: "c1", cell: 0, volume: 0.01, sampleArea: 0.1 });
  const snapshot = JSON.parse(JSON.stringify(await session.snapshot()));
  await pending;
  const restored = await ExtractionSession.fromSnapshot(snapshot);
  assert.equal(restored.commands.size, 1);
  assert.equal(restored.context.state.geology.budgets.sample.count, 1);
  assert.equal(restored.lotLedger.snapshot().lots.length, 1);
  assert.ok(restored.validate().ok, JSON.stringify(restored.validate().issues));
});

test("ExtractionSession — une erreur n'interrompt pas la file", async () => {
  const session = new ExtractionSession({ context: extractionContext(), seed: "concurrent-04" });
  const failed = session.extract({ commandId: "", cell: 0, volume: 0.01, sampleArea: 0.1 });
  const ok = session.extract({ commandId: "ok", cell: 0, volume: 0.01, sampleArea: 0.1 });
  await assert.rejects(failed, (error) => error instanceof GameError && error.code === "INVALID_COMMAND_ID");
  assert.equal((await ok).status, "extracted");
  assert.ok(session.validate().ok, JSON.stringify(session.validate().issues));
});



// ---------------------------------------------------------------------------
// GRM-GAME-03A — lavage
// ---------------------------------------------------------------------------

function sumUnits(lots) {
  const totals = Object.fromEntries(MATERIAL_METRICS.map((metric) => [metric, 0n]));
  for (const lot of lots) {
    for (const metric of MATERIAL_METRICS) totals[metric] += units(lot.metrics[metric]);
  }
  return totals;
}

function publicSurface(session) {
  return JSON.stringify([
    session.getPublicLots(),
    session.getPublicStocks(),
    session.getPublicInventory(),
    Array.from(session.commands.keys(), (id) => session.getCommandResult(id)),
  ]);
}

async function washedSession(seed) {
  const session = new ExtractionSession({ context: extractionContext(), seed });
  const fine = await session.extract({ commandId: "e-fine", cell: 0, volume: 0.01, sampleArea: 0.1 });
  const coarse = await session.extract({ commandId: "e-coarse", cell: 1, volume: 0.02, sampleArea: 0.2 });
  return { session, fine, coarse };
}

test("Lavage — partage exact sans perte ni création", () => {
  const values = [0, 5e-324, 1e-320, 2.2250738585072014e-308, 1e-300, 1e-12, 0.1, 1 / 3,
    2, 3, 123.456, 1e6, 1.7e308, Number.MAX_VALUE];
  const rates = [0, 1, 0.85, 0.45, 0.5, 0.999, 0.001, WASH_RECIPES["wash-v1"].recovery.goldFine,
    WASH_RECIPES["wash-v1"].recovery.goldCoarse];
  for (const whole of values) {
    for (const rate of rates) {
      const { recovered, residue } = splitExact(whole, rate);
      assert.ok(recovered >= 0 && residue >= 0, `${whole} × ${rate}`);
      assert.ok(recovered <= whole, `${whole} × ${rate}`);
      assert.equal(units(recovered) + units(residue), units(whole), `${whole} × ${rate}`);
    }
  }
  let residue = 1234.5678;
  let recoveredTotal = 0n;
  for (let index = 0; index < 1000; index++) {
    const split = splitExact(residue, 0.45);
    recoveredTotal += units(split.recovered);
    residue = split.residue;
  }
  assert.equal(recoveredTotal + units(residue), units(1234.5678));
  for (const [whole, rate] of [[-1, 0.5], [Number.NaN, 0.5], [Infinity, 0.5], [1, -0.1], [1, 1.5], [1, Number.NaN]]) {
    expectError("INVALID_SPLIT", () => splitExact(whole, rate));
  }
});

test("GameLotLedger — lavage d'un lot entier conservatif", () => {
  const ledger = new GameLotLedger();
  const provenance = { cell: 4, stratum: 2, eventId: 7, period: 0 };
  ledger.registerLot(makeLot("A", {
    values: { bulkVolume: 2, solidVolume: 1.5, mass: 3975, goldFine: 10, goldCoarse: 20 },
    provenance,
  }));
  const before = ledger._internalLot("A");
  const entries = ledger.initialTotalsExact();
  const result = ledger.washLot({ id: "A", recipeId: "wash-v1" });
  assert.equal(result.lotId, "A");
  assert.equal(typeof result.goldLotId, "string");
  const tailings = ledger._internalLot("A");
  const gold = ledger._internalLot(result.goldLotId);
  assert.equal(tailings.location, STOCK.TAILINGS);
  assert.equal(gold.location, STOCK.RECOVERED_GOLD);
  for (const metric of ["bulkVolume", "solidVolume", "mass"]) {
    assert.equal(tailings.metrics[metric], before.metrics[metric]);
    assert.equal(gold.metrics[metric], 0);
  }
  for (const metric of MATERIAL_METRICS) {
    assert.equal(units(tailings.metrics[metric]) + units(gold.metrics[metric]),
      units(before.metrics[metric]), metric);
  }
  assert.deepEqual(gold.metrics.goldFine, splitExact(10, 0.45).recovered);
  assert.deepEqual(gold.metrics.goldCoarse, splitExact(20, 0.85).recovered);
  assert.deepEqual(ledger.initialTotalsExact(), entries);
  assert.deepEqual(ledger.totalsExact().total, entries);
  assert.deepEqual(gold.provenance, { ...provenance, parentLotId: "A", treatment: "wash-v1" });
  assert.deepEqual(tailings.provenance, { ...provenance, treatment: "wash-v1" });
  assert.ok(ledger.validate().ok, JSON.stringify(ledger.validate().issues));
  assert.deepEqual(ledger.getPublicLots().map((lot) => lot.id), ["A"]);
  assert.equal(ledger.getPublicLot(result.goldLotId), null);
  assertNoPublicGold(ledger.getPublicLots());
  assert.equal(ledger.getPublicStocks().recoveredGoldGrams,
    gold.metrics.goldFine + gold.metrics.goldCoarse);
  const snapshot = JSON.parse(JSON.stringify(ledger.snapshot()));
  assert.equal(snapshot.version, 2);
  assert.deepEqual(GameLotLedger.fromSnapshot(snapshot).snapshot(), snapshot);
  const frozen = ledger.snapshot();
  expectError("LOT_ALREADY_WASHED", () => ledger.washLot({ id: "A", recipeId: "wash-v1" }));
  expectError("INVALID_WASH_SOURCE", () => ledger.washLot({ id: result.goldLotId, recipeId: "wash-v1" }));
  expectError("UNKNOWN_LOT", () => ledger.washLot({ id: "Z", recipeId: "wash-v1" }));
  expectError("UNKNOWN_RECIPE", () => ledger.washLot({ id: "A", recipeId: "wash-v9" }));
  expectError("UNSUPPORTED_TRANSFER", () => ledger.transferLot({ id: result.goldLotId, to: STOCK.TRANSIT }));
  expectError("UNKNOWN_STOCK", () => ledger.registerLot({ location: STOCK.RECOVERED_GOLD,
    metrics: metrics({ goldFine: 1 }), provenance: { cell: 0, stratum: 0 } }));
  assert.deepEqual(ledger.snapshot(), frozen);
});

test("GameLotLedger — lavage d'un lot sans or", () => {
  const ledger = new GameLotLedger();
  ledger.registerLot(makeLot("B", { values: { bulkVolume: 1, solidVolume: 0.7, mass: 1855 } }));
  const result = ledger.washLot({ id: "B", recipeId: "wash-v1" });
  assert.equal(result.goldLotId, null);
  assert.deepEqual(result.recovered, { goldFine: 0, goldCoarse: 0 });
  assert.equal(ledger.snapshot().lots.length, 1);
  assert.equal(ledger._internalLot("B").location, STOCK.TAILINGS);
  assert.equal(ledger.getPublicStocks().recoveredGoldGrams, 0);
  assert.ok(ledger.validate().ok, JSON.stringify(ledger.validate().issues));
});

test("GameLotLedger — produits de lavage altérés refusés", () => {
  const ledger = new GameLotLedger();
  ledger.registerLot(makeLot("A", { values: { bulkVolume: 1, solidVolume: 0.7, mass: 1855, goldFine: 4, goldCoarse: 6 } }));
  ledger.registerLot(makeLot("B", { values: { bulkVolume: 1, solidVolume: 0.7, mass: 1855, goldFine: 1, goldCoarse: 1 } }));
  const washed = ledger.washLot({ id: "A", recipeId: "wash-v1" });
  const base = JSON.parse(JSON.stringify(ledger.snapshot()));
  const tamper = (edit) => {
    const copy = JSON.parse(JSON.stringify(base));
    edit(copy);
    return copy;
  };
  const goldIndex = base.lots.findIndex((lot) => lot.id === washed.goldLotId);
  const tailIndex = base.lots.findIndex((lot) => lot.id === "A");
  const cases = [
    tamper((copy) => { copy.lots.splice(goldIndex, 1); }),
    tamper((copy) => { copy.lots[goldIndex].provenance.parentLotId = "B"; }),
    tamper((copy) => { delete copy.lots[tailIndex].provenance.treatment; }),
    tamper((copy) => { copy.lots[goldIndex].metrics.mass = 1; }),
    tamper((copy) => { copy.lots[tailIndex].metrics.goldFine += 1; }),
  ];
  for (const snapshot of cases) {
    assert.throws(() => GameLotLedger.fromSnapshot(snapshot), (error) => error instanceof GameError);
  }
  assert.deepEqual(GameLotLedger.fromSnapshot(base).snapshot(), base);
});

test("ExtractionSession — lavage réel, conservation et résultat public", async () => {
  const { session, fine, coarse } = await washedSession("wash-01");
  const entries = session.lotLedger.initialTotalsExact();
  const washFine = await session.wash({ commandId: "w-fine", lotId: fine.lotId });
  const washCoarse = await session.wash({ commandId: "w-coarse", lotId: coarse.lotId });
  for (const result of [washFine, washCoarse]) {
    assert.deepEqual(Object.keys(result), ["status", "commandId", "lotId", "recipeId", "recoveredGrams"]);
    assert.equal(result.status, "washed");
    assert.equal(result.recipeId, "wash-v1");
    assert.ok(result.recoveredGrams > 0);
    assertNoPublicGold(result);
  }
  assert.equal(washFine.lotId, fine.lotId);
  const lots = session.lotLedger._internalLots();
  assert.deepEqual(sumUnits(lots), entries);
  assert.deepEqual(session.lotLedger.initialTotalsExact(), entries);
  assert.equal(lots.filter((lot) => lot.location === STOCK.TAILINGS).length, 2);
  assert.equal(lots.filter((lot) => lot.location === STOCK.RECOVERED_GOLD).length, 2);
  assert.equal(session.context.state.geology.budgets.sample.count, 2);
  assert.equal(session.commands.size, 4);
  const stocks = session.getPublicStocks();
  assert.equal(stocks.physical.gravel.bulkVolume, 0);
  assert.equal(stocks.physical.tailings.bulkVolume, fine.volume + coarse.volume);
  assert.equal(stocks.recoveredGoldGrams, washFine.recoveredGrams + washCoarse.recoveredGrams);
  const fineLot = session.commands.get("e-fine").metrics;
  assert.equal(washFine.recoveredGrams, splitExact(fineLot.goldFine, 0.45).recovered);
  const coarseLot = session.commands.get("e-coarse").metrics;
  assert.equal(washCoarse.recoveredGrams, splitExact(coarseLot.goldCoarse, 0.85).recovered);
  assert.ok(session.validate().ok, JSON.stringify(session.validate().issues));
  const next = await session.extract({ commandId: "e-next", cell: 0, volume: 0.01, sampleArea: 0.1 });
  assert.equal(next.status, "extracted");
  assert.equal(session.context.state.geology.budgets.sample.count, 3);
  assert.ok(session.validate().ok, JSON.stringify(session.validate().issues));
});

test("ExtractionSession — idempotence et refus du lavage", async () => {
  const { session, fine, coarse } = await washedSession("wash-02");
  const first = await session.wash({ commandId: "w1", lotId: fine.lotId });
  const before = await session.snapshot();
  assert.deepEqual(await session.wash({ commandId: "w1", lotId: fine.lotId }), first);
  assert.deepEqual(await session.snapshot(), before);
  const refusals = [
    ["IDEMPOTENCY_CONFLICT", { commandId: "w1", lotId: coarse.lotId }],
    ["IDEMPOTENCY_CONFLICT", { commandId: "e-fine", lotId: fine.lotId }],
    ["LOT_ALREADY_WASHED", { commandId: "w2", lotId: fine.lotId }],
    ["UNKNOWN_LOT", { commandId: "w3", lotId: "lot-404" }],
    ["INVALID_WASH", { commandId: "w4", lotId: "" }],
    ["INVALID_COMMAND_ID", { commandId: "", lotId: coarse.lotId }],
  ];
  for (const [code, command] of refusals) {
    await assert.rejects(() => session.wash(command),
      (error) => error instanceof GameError && error.code === code, code);
    assert.deepEqual(await session.snapshot(), before);
  }
  await assert.rejects(() => session.extract({ commandId: "w1", cell: 0, volume: 0.01, sampleArea: 0.1 }),
    (error) => error instanceof GameError && error.code === "IDEMPOTENCY_CONFLICT");
  assert.deepEqual(await session.snapshot(), before);
});

test("ExtractionSession — rollback du lavage", async () => {
  const { session, fine } = await washedSession("wash-03");
  const before = await session.snapshot();
  const original = session.lotLedger.washLot.bind(session.lotLedger);
  session.lotLedger.washLot = (args) => {
    original(args);
    throw new Error("wash injected");
  };
  await assert.rejects(() => session.wash({ commandId: "w1", lotId: fine.lotId }), /wash injected/);
  assert.deepEqual(await session.snapshot(), before);
  const validate = session._validate.bind(session);
  session._validate = () => ({ ok: false, issues: [{ type: "injected" }] });
  await assert.rejects(() => session.wash({ commandId: "w1", lotId: fine.lotId }),
    (error) => error instanceof GameError && error.code === "INVALID_SESSION");
  session._validate = validate;
  assert.deepEqual(await session.snapshot(), before);
  assert.equal(session.commands.size, 2);
  const retry = await session.wash({ commandId: "w1", lotId: fine.lotId });
  assert.equal(retry.status, "washed");
  assert.ok(session.validate().ok, JSON.stringify(session.validate().issues));
});

test("ExtractionSession — or résiduel jamais public (recherche par valeur)", async () => {
  const { session, fine, coarse } = await washedSession("wash-04");
  await session.wash({ commandId: "w1", lotId: fine.lotId });
  await session.wash({ commandId: "w2", lotId: coarse.lotId });
  const hidden = [];
  for (const record of session.commands.values()) {
    if (record.type === "extract") hidden.push(record.metrics.goldFine, record.metrics.goldCoarse);
    if (record.type === "wash") hidden.push(record.recovered.goldFine, record.recovered.goldCoarse);
  }
  for (const lot of session.lotLedger._internalLots()) hidden.push(lot.metrics.goldFine, lot.metrics.goldCoarse);
  const surface = publicSurface(session);
  assert.equal(/goldFine|goldCoarse/.test(surface), false);
  const values = [...new Set(hidden.filter((value) => value > 0))];
  assert.ok(values.length >= 4);
  for (const value of values) {
    // Un lot ne contenant qu'une classe d'or a un total public égal à cette
    // classe : seule la somme fin + grossier récupérée est publique (D-18).
    const recoveredTotals = Array.from(session.commands.values())
      .filter((record) => record.type === "wash")
      .map((record) => record.recovered.goldFine + record.recovered.goldCoarse);
    if (recoveredTotals.includes(value)) continue;
    assert.equal(surface.includes(String(value)), false, `valeur cachée exposée: ${value}`);
  }
});

test("ExtractionSession — sauvegarde v2 après lavage et continuation", async () => {
  const { session, fine, coarse } = await washedSession("wash-05");
  const washed = await session.wash({ commandId: "w1", lotId: fine.lotId });
  const snapshot = JSON.parse(JSON.stringify(await session.snapshot()));
  assert.equal(snapshot.version, 3);
  assert.equal(snapshot.lots.version, 2);
  assert.deepEqual(snapshot.commands.map((record) => record.type), ["extract", "extract", "wash"]);
  const restored = await ExtractionSession.fromSnapshot(snapshot);
  assert.deepEqual(await restored.snapshot(), snapshot);
  assert.deepEqual(await restored.wash({ commandId: "w1", lotId: fine.lotId }), washed);
  await restored.wash({ commandId: "w2", lotId: coarse.lotId });
  await session.wash({ commandId: "w2", lotId: coarse.lotId });
  assert.deepEqual(await restored.snapshot(), await session.snapshot());
  const tampered = [
    (copy) => { copy.commands.pop(); },
    (copy) => { copy.commands[2].result.recoveredGrams += 1; },
    (copy) => { copy.commands[2].recovered.goldFine += 1; },
    (copy) => { copy.commands[2].goldLotId = null; },
    (copy) => { delete copy.commands[0].type; },
    (copy) => { copy.commands[2].type = "sell"; },
  ];
  for (const edit of tampered) {
    const copy = JSON.parse(JSON.stringify(snapshot));
    edit(copy);
    await assert.rejects(() => ExtractionSession.fromSnapshot(copy),
      (error) => error instanceof GameError);
  }
});

test("ExtractionSession — sauvegarde v1 relue puis lavée", async () => {
  const { session, fine } = await washedSession("wash-06");
  // Format v1 tel qu'écrit avant 03A : versions 1, commandes sans `type`.
  const v1 = JSON.parse(JSON.stringify(await session.snapshot()));
  v1.version = 1;
  v1.lots.version = 1;
  delete v1.economy;
  for (const record of v1.commands) delete record.type;
  const restored = await ExtractionSession.fromSnapshot(v1);
  assert.ok(restored.validate().ok, JSON.stringify(restored.validate().issues));
  assert.deepEqual(await restored.extract({ commandId: "e-fine", cell: 0, volume: 0.01, sampleArea: 0.1 }),
    session.getCommandResult("e-fine"));
  const washed = await restored.wash({ commandId: "w1", lotId: fine.lotId });
  assert.equal(washed.status, "washed");
  const after = await restored.snapshot();
  assert.equal(after.version, 3);
  assert.equal(after.lots.version, 2);
  assert.deepEqual(after.economy, { treasury: 25000, day: 1 });
  const withType = JSON.parse(JSON.stringify(v1));
  withType.commands[0].type = "wash";
  await assert.rejects(() => ExtractionSession.fromSnapshot(withType),
    (error) => error instanceof GameError && error.code === "INVALID_SNAPSHOT");
});

test("ExtractionSession — lavage sérialisé avec extraction et sauvegarde", async () => {
  const { session, fine, coarse } = await washedSession("wash-07");
  const [washA, washB, extracted, snapshot] = await Promise.allSettled([
    session.wash({ commandId: "w1", lotId: fine.lotId }),
    session.wash({ commandId: "w2", lotId: fine.lotId }),
    session.extract({ commandId: "e3", cell: 1, volume: 0.01, sampleArea: 0.1 }),
    session.snapshot(),
  ]);
  assert.equal(washA.status, "fulfilled");
  assert.equal(washB.status, "rejected");
  assert.equal(washB.reason.code, "LOT_ALREADY_WASHED");
  assert.equal(extracted.status, "fulfilled");
  assert.equal(snapshot.status, "fulfilled");
  assert.deepEqual(snapshot.value.commands.map((record) => record.commandId),
    ["e-fine", "e-coarse", "w1", "e3"]);
  const restored = await ExtractionSession.fromSnapshot(JSON.parse(JSON.stringify(snapshot.value)));
  assert.ok(restored.validate().ok, JSON.stringify(restored.validate().issues));
  await session.wash({ commandId: "w4", lotId: coarse.lotId });
  assert.ok(session.validate().ok, JSON.stringify(session.validate().issues));
  // Un lavage demandé juste après l'extraction qui crée son lot attend cette
  // extraction ; une sauvegarde demandée avant le lavage ne le contient pas.
  const pendingExtract = session.extract({ commandId: "e5", cell: 0, volume: 0.01, sampleArea: 0.1 });
  const earlySnapshot = session.snapshot();
  const pendingWash = session.wash({ commandId: "w5", lotId: "lot-6" })
    .then((value) => ({ value }), (error) => ({ error }));
  assert.equal((await pendingExtract).lotId, "lot-6");
  assert.deepEqual((await earlySnapshot).commands.map((record) => record.commandId).slice(-1), ["e5"]);
  const washed = await pendingWash;
  assert.equal(washed.error, undefined, washed.error?.message);
  assert.equal(washed.value.lotId, "lot-6");
  assert.ok(session.validate().ok, JSON.stringify(session.validate().issues));
});

// ---------------------------------------------------------------------------
// GRM-GAME-03B — accès à tous les lots non lavés
// ---------------------------------------------------------------------------

async function sessionWithLots(seed, count) {
  const session = new ExtractionSession({ context: extractionContext(), seed });
  for (let index = 0; index < count; index++) {
    await session.extract({ commandId: `e${index}`, cell: index % 2, volume: 0.01, sampleArea: 0.1 });
  }
  return session;
}

function washButtons(html) {
  return Array.from(html.matchAll(/data-wash="([^"]+)"/g), (match) => match[1]);
}

test("Game UI 03B — lot ancien lavable hors des lots récents", async () => {
  const session = await sessionWithLots("ui-03b-01", 12);
  for (let index = 8; index <= 12; index++) {
    await session.wash({ commandId: `w${index}`, lotId: `lot-${index}` });
  }
  const lots = session.getPublicLots();
  assert.deepEqual(recentLots(lots).map((lot) => lot.id), ["lot-12", "lot-11", "lot-10", "lot-9", "lot-8"]);
  const recent = renderRecentLots(lots);
  assert.equal((recent.match(/Lavé/g) ?? []).length, 5);
  assert.deepEqual(washButtons(recent), []);
  const pending = renderPendingLots(lots);
  assert.equal(pending.count, 7);
  assert.deepEqual(washButtons(pending.html), ["lot-1", "lot-2", "lot-3", "lot-4", "lot-5", "lot-6", "lot-7"]);
  const washed = await session.wash({ commandId: "w1", lotId: "lot-1" });
  assert.equal(washed.status, "washed");
  assert.equal(washButtons(renderPendingLots(session.getPublicLots()).html).includes("lot-1"), false);
});

test("Game UI 03B — plusieurs dizaines de lots accessibles par pages", async () => {
  const session = await sessionWithLots("ui-03b-02", 60);
  const lots = session.getPublicLots();
  const ids = pendingWashLots(lots).map((lot) => lot.id);
  assert.equal(ids.length, 60);
  assert.equal(PENDING_PAGE_SIZE, 20);
  const page1 = renderPendingLots(lots);
  assert.equal(page1.count, 60);
  assert.deepEqual(washButtons(page1.html), ids.slice(0, 20));
  assert.match(page1.html, /data-more-pending[^>]*>Afficher 20 de plus \(40 restants\)/);
  const page2 = renderPendingLots(lots, { limit: 40 });
  assert.deepEqual(washButtons(page2.html), ids.slice(0, 40));
  assert.match(page2.html, /Afficher 20 de plus \(20 restants\)/);
  const page3 = renderPendingLots(lots, { limit: 60 });
  assert.deepEqual(washButtons(page3.html), ids);
  assert.equal(page3.html.includes("data-more-pending"), false);
  const busy = renderPendingLots(lots, { busy: true });
  assert.equal((busy.html.match(/<button[^>]* disabled>/g) ?? []).length, 21);
  for (const id of [ids[0], ids[29], ids[59]]) {
    assert.equal((await session.wash({ commandId: `w-${id}`, lotId: id })).status, "washed");
  }
  assert.equal(renderPendingLots(session.getPublicLots(), { limit: 60 }).count, 57);
});

test("Game UI 03B — stocks et sections actualisés après lavage", async () => {
  const session = await sessionWithLots("ui-03b-03", 6);
  const lot = session.getPublicLot("lot-3");
  const before = session.getPublicStocks();
  await session.wash({ commandId: "w3", lotId: "lot-3" });
  const after = session.getPublicStocks();
  assert.ok(Math.abs(after.physical.gravel.bulkVolume - (before.physical.gravel.bulkVolume - lot.bulkVolume)) < 1e-12);
  assert.ok(Math.abs(after.physical.tailings.bulkVolume - (before.physical.tailings.bulkVolume + lot.bulkVolume)) < 1e-12);
  assert.ok(after.recoveredGoldGrams > before.recoveredGoldGrams);
  const lots = session.getPublicLots();
  const pending = renderPendingLots(lots);
  assert.equal(pending.count, 5);
  assert.equal(washButtons(pending.html).includes("lot-3"), false);
  assert.match(renderRecentLots(lots), /<b>lot-3<\/b>.*?<span class="lot-state">Lavé<\/span>/);
  assert.match(renderRecentLots(lots), /<b>lot-4<\/b>.*?<span class="lot-state">À laver<\/span>/);
});

test("Game UI 03B — sauvegarde et restauration conservent les lots à laver", async () => {
  const session = await sessionWithLots("ui-03b-04", 30);
  await session.wash({ commandId: "w2", lotId: "lot-2" });
  const snapshot = JSON.parse(JSON.stringify(await session.snapshot()));
  const restored = await ExtractionSession.fromSnapshot(snapshot);
  for (const limit of [20, 40]) {
    assert.deepEqual(renderPendingLots(restored.getPublicLots(), { limit }),
      renderPendingLots(session.getPublicLots(), { limit }));
  }
  assert.deepEqual(renderRecentLots(restored.getPublicLots()), renderRecentLots(session.getPublicLots()));
  const pending = pendingWashLots(restored.getPublicLots());
  assert.equal(pending.length, 29);
  const oldest = pending[0].id;
  assert.equal(oldest, "lot-1");
  assert.equal((await restored.wash({ commandId: "w1", lotId: oldest })).status, "washed");
  assert.equal(pendingWashLots(restored.getPublicLots()).length, 28);
});

test("Game UI 03B — aucun double lavage", async () => {
  const session = await sessionWithLots("ui-03b-05", 4);
  const [first, second] = await Promise.allSettled([
    session.wash({ commandId: "wa", lotId: "lot-2" }),
    session.wash({ commandId: "wb", lotId: "lot-2" }),
  ]);
  assert.equal(first.status, "fulfilled");
  assert.equal(second.status, "rejected");
  assert.equal(second.reason.code, "LOT_ALREADY_WASHED");
  await assert.rejects(() => session.wash({ commandId: "wc", lotId: "lot-2" }),
    (error) => error instanceof GameError && error.code === "LOT_ALREADY_WASHED");
  assert.equal(washButtons(renderPendingLots(session.getPublicLots()).html).includes("lot-2"), false);
  assert.ok(session.validate().ok, JSON.stringify(session.validate().issues));
});

test("Game UI 03B — vues des lots échappées et sans or", async () => {
  const hostile = [{
    id: `<img src=x onerror="alert(1)">`,
    location: "gravel",
    bulkVolume: 1,
    solidVolume: 0.7,
    mass: 1855,
    provenance: { cell: "<b>3</b>", stratum: 0 },
  }];
  const pending = renderPendingLots(hostile).html;
  const recent = renderRecentLots(hostile);
  for (const html of [pending, recent]) {
    assert.equal(html.includes("<img"), false);
    assert.equal(html.includes("<b>3</b>"), false);
    assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  }
  const session = await sessionWithLots("ui-03b-06", 6);
  await session.wash({ commandId: "w1", lotId: "lot-1" });
  await session.wash({ commandId: "w2", lotId: "lot-2" });
  const lots = session.getPublicLots();
  const html = renderPendingLots(lots).html + renderRecentLots(lots);
  assert.equal(/gold|teneur/i.test(html), false);
  const hidden = session.lotLedger._internalLots()
    .flatMap((lot) => [lot.metrics.goldFine, lot.metrics.goldCoarse])
    .filter((value) => value > 0);
  assert.ok(hidden.length > 0);
  for (const value of hidden) assert.equal(html.includes(String(value)), false, String(value));
});

// ---------------------------------------------------------------------------
// GRM-GAME-03C — prospection, calendrier et trésorerie
// ---------------------------------------------------------------------------

// Cellule 0 : 7 m de sable stérile sur 0,6 m de gravier aurifère (50 g fin,
// 30 g grossier). Cellule 1 : très faible teneur (0,001 g). Cellule 2 :
// stérile. Cellule 3 : 1 m aurifère en surface. Cellules 4 à 8 : sans matériau.
function prospectContext() {
  const geology = new GeologyState({ size: 3, cellMeters: 4,
    bedrockTop: [1000, 999, 998, 997, 996, 995, 994, 993, 992] });
  geology.addDeposit(0, { period: 0, process: PROCESS.CHANNEL, litho: LITHO.GRAVEL,
    thickness: 0.6, porosity: 0.3, goldFine: 50, goldCoarse: 30 });
  geology.addDeposit(0, { period: 0, process: PROCESS.OVERBANK, litho: LITHO.SAND,
    thickness: 7, porosity: 0.3, goldFine: 0, goldCoarse: 0 });
  geology.addDeposit(1, { period: 0, process: PROCESS.CHANNEL, litho: LITHO.SAND,
    thickness: 1, porosity: 0.25, goldFine: 0.001, goldCoarse: 0 });
  geology.addDeposit(2, { period: 0, process: PROCESS.CHANNEL, litho: LITHO.SAND,
    thickness: 2, porosity: 0.25, goldFine: 0, goldCoarse: 0 });
  geology.addDeposit(3, { period: 0, process: PROCESS.CHANNEL, litho: LITHO.GRAVEL,
    thickness: 1, porosity: 0.3, goldFine: 20, goldCoarse: 10 });
  const hydrology = new HydrologyState({ geology, boundary: "closed", channelThreshold: 1 });
  const erosion = new ErosionState({ geology, hydrologyState: hydrology });
  const sediment = erosion.sediment;
  const sedimentation = new SedimentationState({ erosionState: erosion });
  const gold = new GoldCycleState({ geology, erosionState: erosion, sedimentationState: sedimentation });
  erosion.erodePeriod({ period: 0, baseDepth: 0 });
  return createCheckpointContext({ geology, hydrology, erosion, sediment, sedimentation, gold },
    { phase: "afterM3", period: 0 });
}

function prospectSession(seed = "prospect-01") {
  return new ExtractionSession({ context: prospectContext(), seed });
}

function geologyGoldUnits(session) {
  const strata = session.context.state.geology.strata;
  let fine = 0n;
  let coarse = 0n;
  strata.forEachStratum((index) => {
    fine += units(strata.goldFine[index]);
    coarse += units(strata.goldCoarse[index]);
  });
  return { fine, coarse };
}

test("Prospection — trésorerie et calendrier exacts", async () => {
  const session = prospectSession();
  assert.deepEqual(session.getPublicEconomy(), { treasury: START_TREASURY, day: START_DAY });
  assert.deepEqual([START_TREASURY, START_DAY], [25000, 1]);
  assert.deepEqual(Object.values(PROSPECTION_METHODS).map((method) => [method.id, method.cost, method.days]),
    [["observe", 100, 1], ["sample", 600, 2], ["drill", 2500, 5]]);
  const steps = [
    ["p1", "observe", 2, 24900, 2],
    ["p2", "sample", 3, 24300, 4],
    ["p3", "drill", 0, 21800, 9],
  ];
  for (const [commandId, method, cell, treasury, day] of steps) {
    const before = session.getPublicEconomy();
    const result = await session.prospect({ commandId, cell, method });
    assert.equal(result.status, "prospected");
    assert.equal(result.dayStart, before.day);
    assert.equal(result.dayEnd, day);
    assert.equal(result.treasury, treasury);
    assert.deepEqual(session.getPublicEconomy(), { treasury, day });
  }
  const extracted = await session.extract({ commandId: "e1", cell: 2, volume: 0.1, sampleArea: 1 });
  await session.wash({ commandId: "w1", lotId: extracted.lotId });
  assert.deepEqual(session.getPublicEconomy(), { treasury: 21800, day: 9 });
  assert.ok(session.validate().ok, JSON.stringify(session.validate().issues));
});

test("Prospection — fonds insuffisants et cellule sans matériau refusés sans frais", async () => {
  const session = prospectSession("prospect-02");
  for (let index = 0; index < 10; index++) {
    await session.prospect({ commandId: `d${index}`, cell: index % 2 === 0 ? 0 : 2, method: "drill" });
  }
  assert.deepEqual(session.getPublicEconomy(), { treasury: 0, day: 51 });
  const before = await session.snapshot();
  for (const method of ["observe", "sample", "drill"]) {
    await assert.rejects(() => session.prospect({ commandId: `x-${method}`, cell: 3, method }),
      (error) => error instanceof GameError && error.code === "INSUFFICIENT_FUNDS");
  }
  assert.deepEqual(await session.snapshot(), before);
  const fresh = prospectSession("prospect-03");
  const freshBefore = await fresh.snapshot();
  for (const method of ["sample", "drill"]) {
    await assert.rejects(() => fresh.prospect({ commandId: `n-${method}`, cell: 4, method }),
      (error) => error instanceof GameError && error.code === "NO_MATERIAL");
  }
  await assert.rejects(() => fresh.prospect({ commandId: "u", cell: 3, method: "laser" }),
    (error) => error instanceof GameError && error.code === "UNKNOWN_METHOD");
  await assert.rejects(() => fresh.prospect({ commandId: "v", cell: 99, method: "observe" }),
    (error) => error instanceof GameError && error.code === "INVALID_PROSPECTION");
  assert.deepEqual(await fresh.snapshot(), freshBefore);
  const outcrop = await fresh.prospect({ commandId: "o", cell: 4, method: "observe" });
  assert.equal(outcrop.report.observation.bedrockOutcrop, true);
});

test("Prospection — gisement profond détecté par le sondage seulement", async () => {
  const session = prospectSession("prospect-04");
  const drill = await session.prospect({ commandId: "d", cell: 0, method: "drill" });
  const intervals = drill.report.intervals;
  assert.ok(Math.abs(drill.report.depthReached - 7.6) < 1e-6, String(drill.report.depthReached));
  assert.deepEqual(intervals.map((interval) => interval.fromDepth), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.ok(Math.abs(intervals[7].toDepth - 7.6) < 1e-6);
  assert.deepEqual(intervals.slice(0, 7).map((interval) => interval.detected), Array(7).fill(false));
  const deep = intervals[7];
  assert.equal(deep.detected, true);
  assert.ok(deep.particles > 0);
  assert.ok(deep.gradeLow <= deep.estimatedGrade && deep.estimatedGrade <= deep.gradeHigh);
  // Teneur vraie de la couche : 80 g / (0,6 m × 16 m²) ≈ 8,33 g/m³.
  const trueGrade = 80 / (0.6 * 16);
  assert.ok(deep.gradeLow <= trueGrade && trueGrade <= deep.gradeHigh,
    `${deep.gradeLow} ≤ ${trueGrade} ≤ ${deep.gradeHigh}`);
  assert.deepEqual(deep.deposit, { process: "chenal", lithology: "gravier" });
  assert.match(drill.report.interpretation, /entre 7,0 m et 7,6 m/);
  const sample = await session.prospect({ commandId: "s", cell: 0, method: "sample" });
  assert.equal(sample.report.intervals.length, 1);
  assert.ok(Math.abs(sample.report.depthReached - 1.2) < 1e-9);
  assert.equal(sample.report.intervals[0].detected, false);
  assert.ok(sample.report.intervals[0].gradeHigh > 0);
  assert.match(sample.report.interpretation, /ne prouve pas l'absence/);
});

test("Prospection — très faible teneur et cellule stérile non concluantes", async () => {
  const session = prospectSession("prospect-05");
  const low = await session.prospect({ commandId: "low", cell: 1, method: "sample" });
  const barren = await session.prospect({ commandId: "barren", cell: 2, method: "drill" });
  for (const interval of [...low.report.intervals, ...barren.report.intervals]) {
    assert.equal(interval.detected, false);
    assert.equal(interval.particles, 0);
    assert.equal(interval.estimatedGrade, 0);
    assert.equal(interval.gradeLow, 0);
    assert.ok(interval.gradeHigh > 0);
  }
  // La limite de détection dépend du volume analysé : plus fine pour
  // l'échantillonnage (0,1 m² × 1 m) que pour une tranche de sondage (0,01 m²).
  assert.ok(low.report.intervals[0].gradeHigh < barren.report.intervals[0].gradeHigh);
});

test("Prospection — modèle d'effet pépite : incertitude réelle et intervalles calibrés", () => {
  const cases = [
    { fine: 0.02, coarse: 0, volume: 0.01 },
    { fine: 0, coarse: 0.02, volume: 0.01 },
    { fine: 0.01, coarse: 0.01, volume: 0.006 },
  ];
  for (const [caseIndex, entry] of cases.entries()) {
    const trueGrade = (entry.fine + entry.coarse) / entry.volume;
    const estimates = [];
    let covered = 0;
    const draws = 400;
    for (let draw = 0; draw < draws; draw++) {
      const rng = prospectionRng("calibration", { cell: caseIndex, method: "drill", attempt: draw + 1 });
      const fineCount = poissonDraw(entry.fine / 0.0002 * 0.78, rng.fork("fine"));
      const coarseCount = poissonDraw(entry.coarse / 0.005 * 0.94, rng.fork("coarse"));
      const estimate = estimateFromCounts({ fineCount, coarseCount, volume: entry.volume });
      estimates.push(estimate.estimatedGrade);
      if (estimate.gradeLow <= trueGrade && trueGrade <= estimate.gradeHigh) covered++;
    }
    const mean = estimates.reduce((sum, value) => sum + value, 0) / draws;
    const spread = Math.sqrt(estimates.reduce((sum, value) => sum + (value - mean) ** 2, 0) / draws);
    assert.ok(covered / draws >= 0.88, `couverture ${covered / draws}`);
    assert.ok(Math.abs(mean - trueGrade) / trueGrade < 0.1, `biais ${mean} / ${trueGrade}`);
    assert.ok(spread / trueGrade > 0.05, `dispersion ${spread / trueGrade}`);
  }
  // L'or grossier (peu de paillettes) est bien plus incertain que l'or fin.
  // La borne haute inclut toujours l'or grossier non détecté (≈ 3 paillettes).
  const fine = estimateFromCounts({ fineCount: 78, coarseCount: 0, volume: 0.01 });
  const coarse = estimateFromCounts({ fineCount: 0, coarseCount: 4, volume: 0.01 });
  assert.ok((coarse.estimatedGrade - coarse.gradeLow) / coarse.estimatedGrade >
    3 * (fine.estimatedGrade - fine.gradeLow) / fine.estimatedGrade);
  const empty = estimateFromCounts({ fineCount: 0, coarseCount: 0, volume: 0.01 });
  assert.ok(empty.gradeHigh > fine.estimatedGrade - fine.gradeLow);
});

test("Prospection — résultats indépendants de l'ordre et sans reroll", async () => {
  const first = prospectSession("prospect-06");
  const second = prospectSession("prospect-06");
  await first.prospect({ commandId: "a", cell: 0, method: "drill" });
  await first.prospect({ commandId: "b", cell: 3, method: "drill" });
  await second.prospect({ commandId: "c", cell: 3, method: "drill" });
  await second.prospect({ commandId: "d", cell: 2, method: "observe" });
  await second.prospect({ commandId: "e", cell: 0, method: "drill" });
  assert.deepEqual(first.getCommandResult("a").report, second.getCommandResult("e").report);
  assert.deepEqual(first.getCommandResult("b").report, second.getCommandResult("c").report);
  const saved = JSON.parse(JSON.stringify(await first.snapshot()));
  const original = await first.prospect({ commandId: "f", cell: 3, method: "sample" });
  for (let attempt = 0; attempt < 3; attempt++) {
    const reloaded = await ExtractionSession.fromSnapshot(saved);
    await reloaded.prospect({ commandId: `g${attempt}`, cell: 2, method: "observe" });
    const again = await reloaded.prospect({ commandId: `h${attempt}`, cell: 3, method: "sample" });
    assert.deepEqual(again.report, original.report);
  }
  const repeat = await first.prospect({ commandId: "i", cell: 3, method: "sample" });
  assert.equal(repeat.report.attempt, 2);
  assert.notDeepEqual(repeat.report.intervals, original.report.intervals);
  assert.equal(repeat.cost, 600);
});

test("Prospection — idempotence sans double facturation", async () => {
  const session = prospectSession("prospect-07");
  const first = await session.prospect({ commandId: "p1", cell: 3, method: "drill" });
  await session.extract({ commandId: "e1", cell: 2, volume: 0.1, sampleArea: 1 });
  const before = await session.snapshot();
  assert.deepEqual(await session.prospect({ commandId: "p1", cell: 3, method: "drill" }), first);
  assert.deepEqual(await session.snapshot(), before);
  assert.deepEqual(session.getPublicEconomy(), { treasury: 22500, day: 6 });
  for (const command of [
    { commandId: "p1", cell: 2, method: "drill" },
    { commandId: "p1", cell: 3, method: "sample" },
    { commandId: "e1", cell: 3, method: "observe" },
  ]) {
    await assert.rejects(() => session.prospect(command),
      (error) => error instanceof GameError && error.code === "IDEMPOTENCY_CONFLICT");
  }
  await assert.rejects(() => session.extract({ commandId: "p1", cell: 2, volume: 0.1, sampleArea: 1 }),
    (error) => error instanceof GameError && error.code === "IDEMPOTENCY_CONFLICT");
  assert.deepEqual(await session.snapshot(), before);
});

test("Prospection — rollback complet en cas d'échec", async () => {
  const session = prospectSession("prospect-08");
  await session.prospect({ commandId: "p0", cell: 3, method: "observe" });
  const before = await session.snapshot();
  const prototype = Object.getPrototypeOf(session.context.state.geology);
  const original = prototype.extractMaterial;
  prototype.extractMaterial = function injected(...args) {
    original.apply(this, args);
    throw new Error("prospect injected");
  };
  try {
    await assert.rejects(() => session.prospect({ commandId: "p1", cell: 0, method: "drill" }), /prospect injected/);
  } finally {
    prototype.extractMaterial = original;
  }
  assert.deepEqual(await session.snapshot(), before);
  const validate = session._validate.bind(session);
  session._validate = () => ({ ok: false, issues: [{ type: "injected" }] });
  for (const method of ["drill", "observe"]) {
    await assert.rejects(() => session.prospect({ commandId: "p1", cell: 0, method }),
      (error) => error instanceof GameError && error.code === "INVALID_SESSION");
  }
  session._validate = validate;
  assert.deepEqual(await session.snapshot(), before);
  assert.deepEqual(session.getPublicEconomy(), { treasury: 24900, day: 2 });
  const retry = await session.prospect({ commandId: "p1", cell: 0, method: "drill" });
  assert.equal(retry.report.attempt, 1);
  assert.ok(session.validate().ok, JSON.stringify(session.validate().issues));
});

test("Prospection — conservation exacte des prélèvements, aucun or commercialisable", async () => {
  const session = prospectSession("prospect-09");
  const initial = geologyGoldUnits(session);
  await session.prospect({ commandId: "d0", cell: 0, method: "drill" });
  await session.prospect({ commandId: "s3", cell: 3, method: "sample" });
  await session.prospect({ commandId: "d3", cell: 3, method: "drill" });
  await session.prospect({ commandId: "o1", cell: 1, method: "observe" });
  const extracted = await session.extract({ commandId: "e3", cell: 3, volume: 1, sampleArea: 16 });
  const washed = await session.wash({ commandId: "w3", lotId: extracted.lotId });
  const samples = session.prospectionSampleTotalsExact();
  const lots = session.lotLedger.totalsExact().total;
  const now = geologyGoldUnits(session);
  assert.equal(now.fine + lots.goldFine + samples.goldFine, initial.fine);
  assert.equal(now.coarse + lots.goldCoarse + samples.goldCoarse, initial.coarse);
  assert.ok(samples.goldFine > 0n && samples.goldCoarse > 0n);
  const budget = session.context.state.geology.budgets.sample;
  assert.equal(budget.count, 4);
  assert.equal(session.getPublicStocks().recoveredGoldGrams, washed.recoveredGrams);
  assert.equal(session.getPublicLots().length, 1);
  assert.ok(session.validate().ok, JSON.stringify(session.validate().issues));
});

test("Prospection — aucune donnée aurifère exacte dans le public", async () => {
  const session = prospectSession("prospect-10");
  await session.prospect({ commandId: "d0", cell: 0, method: "drill" });
  await session.prospect({ commandId: "s3", cell: 3, method: "sample" });
  await session.prospect({ commandId: "o3", cell: 3, method: "observe" });
  const surface = JSON.stringify([
    session.getPublicProspectReports(),
    session.getPublicEconomy(),
    Array.from(session.commands.keys(), (id) => session.getCommandResult(id)),
    renderProspectReports(session.getPublicProspectReports()),
  ]);
  assert.equal(/goldFine|goldCoarse/.test(surface), false);
  const hidden = [];
  for (const record of session.commands.values()) {
    if (record.sample) hidden.push(record.sample.goldFine, record.sample.goldCoarse);
  }
  const strata = session.context.state.geology.strata;
  strata.forEachStratum((index) => hidden.push(strata.goldFine[index], strata.goldCoarse[index]));
  const values = hidden.filter((value) => value > 0);
  assert.ok(values.length >= 4);
  for (const value of values) assert.equal(surface.includes(String(value)), false, String(value));
  const observation = session.getCommandResult("o3").report.observation;
  assert.deepEqual(Object.keys(observation).sort(), ["bedrockOutcrop", "clues", "runoff", "stream", "surfaceDeposit"]);
  // GRM-UI-04 : indices de paysage, texte qualitatif (vide sans terrain détaillé).
  assert.ok(Array.isArray(observation.clues) && observation.clues.every((line) => typeof line === "string"));
});

test("Prospection — sauvegarde v3, anciennes sauvegardes et altérations", async () => {
  const session = prospectSession("prospect-11");
  await session.prospect({ commandId: "d0", cell: 0, method: "drill" });
  const extracted = await session.extract({ commandId: "e2", cell: 2, volume: 0.1, sampleArea: 1 });
  await session.prospect({ commandId: "o2", cell: 2, method: "observe" });
  const snapshot = JSON.parse(JSON.stringify(await session.snapshot()));
  assert.equal(snapshot.version, 3);
  assert.deepEqual(snapshot.economy, { treasury: 22400, day: 7 });
  const restored = await ExtractionSession.fromSnapshot(snapshot);
  assert.deepEqual(await restored.snapshot(), snapshot);
  assert.deepEqual(restored.getPublicProspectReports(0), session.getPublicProspectReports(0));
  await restored.prospect({ commandId: "d3", cell: 3, method: "drill" });
  await session.prospect({ commandId: "d3", cell: 3, method: "drill" });
  assert.deepEqual(await restored.snapshot(), await session.snapshot());
  await restored.wash({ commandId: "w2", lotId: extracted.lotId });
  const tampered = [
    (copy) => { copy.economy.treasury += 2500; },
    (copy) => { copy.economy.day = 1; },
    (copy) => { delete copy.economy; },
    (copy) => { copy.commands.splice(0, 1); },
    (copy) => { copy.commands[0].result.cost = 0; },
    (copy) => { copy.commands[0].attempt = 2; },
    (copy) => { copy.commands[0].sample.goldFine += 1; },
    (copy) => { copy.commands[2].sample = { ...copy.commands[0].sample }; },
  ];
  for (const edit of tampered) {
    const copy = JSON.parse(JSON.stringify(snapshot));
    edit(copy);
    await assert.rejects(() => ExtractionSession.fromSnapshot(copy), (error) => error instanceof GameError);
  }
  // Format 03A/03B (version 2, sans trésorerie) : 25 000 $ et jour 1.
  const legacy = prospectSession("prospect-12");
  const lot = await legacy.extract({ commandId: "e", cell: 3, volume: 0.1, sampleArea: 1 });
  await legacy.wash({ commandId: "w", lotId: lot.lotId });
  const v2 = JSON.parse(JSON.stringify(await legacy.snapshot()));
  v2.version = 2;
  delete v2.economy;
  const reloaded = await ExtractionSession.fromSnapshot(v2);
  assert.deepEqual(reloaded.getPublicEconomy(), { treasury: 25000, day: 1 });
  assert.equal((await reloaded.prospect({ commandId: "p", cell: 0, method: "sample" })).treasury, 24400);
  const v2WithProspect = JSON.parse(JSON.stringify(snapshot));
  v2WithProspect.version = 2;
  delete v2WithProspect.economy;
  await assert.rejects(() => ExtractionSession.fromSnapshot(v2WithProspect),
    (error) => error instanceof GameError && error.code === "INVALID_SNAPSHOT");
});

test("Prospection — sérialisée avec extraction, lavage et sauvegarde", async () => {
  const session = prospectSession("prospect-13");
  const extracted = session.extract({ commandId: "e", cell: 3, volume: 0.1, sampleArea: 1 });
  const drilled = session.prospect({ commandId: "d", cell: 3, method: "drill" });
  const saved = session.snapshot();
  const washed = session.wash({ commandId: "w", lotId: "lot-1" });
  const [e, d, snapshot, w] = await Promise.all([extracted, drilled, saved, washed]);
  assert.equal(e.lotId, "lot-1");
  assert.equal(d.status, "prospected");
  assert.equal(w.status, "washed");
  assert.deepEqual(snapshot.commands.map((record) => record.commandId), ["e", "d"]);
  assert.deepEqual(snapshot.economy, { treasury: 22500, day: 6 });
  const restored = await ExtractionSession.fromSnapshot(JSON.parse(JSON.stringify(snapshot)));
  assert.ok(restored.validate().ok, JSON.stringify(restored.validate().issues));
  assert.ok(session.validate().ok, JSON.stringify(session.validate().issues));
});

test("Game UI 03C — vues de prospection publiques et échappées", async () => {
  assert.match(renderEconomy({ treasury: 25000, day: 1 }), /25 000 \$/);
  const buttons = renderProspectButtons(PROSPECTION_METHODS,
    { economy: { treasury: 600, day: 3 }, hasCell: true, busy: false });
  assert.match(buttons, /data-prospect="observe">/);
  assert.match(buttons, /data-prospect="sample">/);
  assert.match(buttons, /data-prospect="drill" disabled title="Fonds insuffisants">/);
  const none = renderProspectButtons(PROSPECTION_METHODS,
    { economy: { treasury: 25000, day: 1 }, hasCell: false, busy: false });
  assert.equal((none.match(/ disabled/g) ?? []).length, 3);
  const session = prospectSession("prospect-14");
  await session.prospect({ commandId: "d", cell: 0, method: "drill" });
  const html = renderProspectReports(session.getPublicProspectReports(0));
  assert.match(html, /non détecté \(&lt; /);
  assert.match(html, /7,0–7,6 m · chenal \/ gravier/);
  assert.match(html, /intervalles à 90 %/);
  const hostile = renderProspectReports([{
    label: "<script>x</script>", dayStart: 1, dayEnd: 2, cost: 100,
    report: { attempt: 1, observation: { surfaceDeposit: { process: "<b>", lithology: "x" },
      bedrockOutcrop: false, stream: "<i>", runoff: "<u>" } },
  }]);
  assert.equal(hostile.includes("<script>"), false);
  for (const escaped of ["&lt;script&gt;", "&lt;b&gt;", "&lt;i&gt;", "&lt;u&gt;"]) {
    assert.ok(hostile.includes(escaped), escaped);
  }
});

// ---------------------------------------------------------------------------
// GRM-GAME-03D — présentation des tranches de prospection
// ---------------------------------------------------------------------------

function textOf(html) {
  return html.replace(/<[^>]+>/g, " ").replace(/&lt;/g, "<").replace(/\s+/g, " ").trim();
}

function displayedRange(text) {
  const match = text.match(/^(?:à )?([\d, ]+)(?:–([\d, ]+))? m/);
  return match ? [match[1], match[2] ?? match[1]] : null;
}

test("Game UI 03D — tranche extrêmement mince jamais affichée d'épaisseur nulle", () => {
  // Cas observé sur appareil : tranche de 5,45 mm sous 1 m, limite 303,7 g/m³.
  const thin = { fromDepth: 1, toDepth: 1.00545, volume: 0.0000545, deposit: { process: "lac", lithology: "sable" },
    particles: 0, detected: false, estimatedGrade: 0, gradeLow: 0, gradeHigh: 303.7 };
  const text = textOf(renderInterval(thin, "drill"));
  assert.equal(text.includes("1,0–1,0 m"), false);
  assert.match(text, /^1,000–1,00[56] m \(épaisseur 5,[45] mm\)/);
  assert.match(text, /Échantillon trop faible pour conclure \(non détecté, limite 303,7 g\/m³\)/);
  assert.match(renderInterval(thin, "drill"), /class="interval low-info"/);
  // Propriété : quelle que soit la profondeur, une épaisseur positive
  // n'est jamais affichée comme nulle.
  const depths = [0, 0.5, 1, 1.95, 2, 7, 11.999];
  const thicknesses = [1, 0.6, 0.1, 0.0999, 0.05, 0.01, 0.0055, 0.001, 0.00076, 0.0004, 1e-6];
  for (const from of depths) {
    for (const thickness of thicknesses) {
      const shown = formatDepthRange(from, from + thickness);
      const [low, high] = displayedRange(shown);
      assert.ok(low !== high || /épaisseur/.test(shown), shown);
      if (thickness < 0.1) assert.match(shown, /\(épaisseur [\d,]+ mm\)$/, shown);
      if (low === high) assert.match(shown, /^à /, shown);
    }
  }
  assert.equal(formatDepthRange(2, 2.0004), "à 2,000 m (épaisseur 0,40 mm)");
  assert.equal(formatDepth(7.6), "7,6");
  assert.equal(formatDepth(2.0007586902274), "2,001");
});

test("Game UI 03D — tranches ordinaires et limites de détection inchangées", () => {
  const ordinary = [
    [{ fromDepth: 0, toDepth: 1, volume: 0.01, deposit: { process: "lac", lithology: "limon" },
      particles: 0, detected: false, estimatedGrade: 0, gradeLow: 0, gradeHigh: 1.6551 },
      "0,0–1,0 m · lac / limon non détecté (< 1,7 g/m³)"],
    [{ fromDepth: 7, toDepth: 7.6, volume: 0.006, deposit: { process: "chenal", lithology: "gravier" },
      particles: 125, detected: true, estimatedGrade: 5.4, gradeLow: 4.7, gradeHigh: 8.9 },
      "7,0–7,6 m · chenal / gravier 5,4 g/m³ (4,7 g/m³ à 8,9 g/m³) · 125 paillettes"],
  ];
  for (const [interval, expected] of ordinary) {
    const html = renderInterval(interval, "drill");
    assert.equal(textOf(html), expected);
    assert.equal(html.includes("low-info"), false);
  }
  // Seuil documenté : 10 % du volume nominal de la méthode.
  assert.equal(LOW_INFORMATION_VOLUME_RATIO, 0.1);
  assert.ok(Math.abs(nominalVolume("drill") - 0.01) < 1e-12);
  assert.ok(Math.abs(nominalVolume("sample") - 0.12) < 1e-12);
  assert.equal(nominalVolume("observe"), null);
  const at = (volume) => ({ volume });
  assert.equal(isLowInformation(at(0.001), "drill"), false);
  assert.equal(isLowInformation(at(0.000999), "drill"), true);
  assert.equal(isLowInformation(at(0.012), "sample"), false);
  assert.equal(isLowInformation(at(0.0119), "sample"), true);
  // Une tranche mince où de l'or est observé garde ses valeurs, avec un avertissement.
  const thinDetected = { fromDepth: 2, toDepth: 2.004, volume: 0.00004, deposit: null,
    particles: 2, detected: true, estimatedGrade: 48.7, gradeLow: 10.2, gradeHigh: 610.4 };
  const text = textOf(renderInterval(thinDetected, "drill"));
  assert.match(text, /48,7 g\/m³ \(10,2 g\/m³ à 610,4 g\/m³\) · 2 paillettes · volume trop faible : teneur très imprécise/);
  assert.equal(formatGradeShort(1.6551), "1,7 g/m³");
});

test("Game UI 03D — rapport réel avec tranche résiduelle, sauvegarde et confidentialité", async () => {
  const session = prospectSession("prospect-03d");
  // Cellule 2 : 2 m de sable ; on laisse 1,0055 m de colonne avant le sondage.
  await session.extract({ commandId: "e", cell: 2, volume: (2 - 1.0055) * 16, sampleArea: 16 });
  const drill = await session.prospect({ commandId: "d", cell: 2, method: "drill" });
  const intervals = drill.report.intervals;
  assert.equal(intervals.length, 2);
  const residual = intervals[1];
  assert.equal(residual.fromDepth, 1);
  assert.ok(residual.toDepth - residual.fromDepth > 0 && residual.toDepth - residual.fromDepth < 0.01);
  const html = renderProspectReports(session.getPublicProspectReports(2));
  const text = textOf(html);
  assert.equal(text.includes("1,0–1,0 m"), false);
  assert.match(text, /0,0–1,0 m · chenal \/ sable non détecté \(< 1,7 g\/m³\)/);
  assert.match(text, /1,000–1,00[56] m \(épaisseur 5,[45] mm\) · chenal \/ sable Échantillon trop faible pour conclure/);
  assert.match(text, new RegExp(`limite ${formatGradeShort(residual.gradeHigh).replace(/[()]/g, "")}`));
  assert.match(text, /Profondeur atteinte 1,006 m|Profondeur atteinte 1,005 m/);
  // Valeurs du moteur conservées et identiques après sauvegarde/restauration.
  const snapshot = JSON.parse(JSON.stringify(await session.snapshot()));
  const restored = await ExtractionSession.fromSnapshot(snapshot);
  assert.deepEqual(restored.getPublicProspectReports(), session.getPublicProspectReports());
  assert.equal(renderProspectReports(restored.getPublicProspectReports(2)), html);
  assert.deepEqual(restored.getCommandResult("d"), drill);
  // Aucune quantité d'or cachée affichée (avec en plus une cellule aurifère).
  await session.prospect({ commandId: "d3", cell: 3, method: "drill" });
  const all = renderProspectReports(session.getPublicProspectReports());
  assert.equal(/gold/i.test(all), false);
  const strata = session.context.state.geology.strata;
  const hidden = [];
  strata.forEachStratum((index) => hidden.push(strata.goldFine[index], strata.goldCoarse[index]));
  for (const record of session.commands.values()) {
    if (record.sample) hidden.push(record.sample.goldFine, record.sample.goldCoarse);
    if (record.metrics) hidden.push(record.metrics.goldFine, record.metrics.goldCoarse);
  }
  // Valeurs non entières seulement : un entier comme « 50 » apparaît
  // forcément ailleurs dans la page sans rien révéler.
  const values = hidden.filter((entry) => entry > 0 && !Number.isInteger(entry));
  assert.ok(values.length >= 2);
  for (const value of values) {
    assert.equal(all.includes(String(value)), false, String(value));
    assert.equal(all.includes(String(value).replace(".", ",")), false, String(value));
  }
});

test("Game UI — vue publique de cellule sans or", async () => {
  const session = new ExtractionSession({ context: extractionContext(), seed: "ui-01" });
  const view = publicCellView(session, 0);
  assert.equal(view.cell, 0);
  assert.equal(view.x, 0);
  assert.equal(view.y, 0);
  assert.ok(view.surface > view.bedrockTop);
  assert.ok(view.alluvialThickness > 0);
  assert.ok(view.availableVolume > 0);
  assert.equal(view.hasMaterial, true);
  assertNoPublicGold(view);
  const before = view.availableVolume;
  await session.extract({ commandId: "ui-extract", cell: 0, volume: 0.01, sampleArea: 0.1 });
  const after = publicCellView(session, 0);
  assert.ok(after.availableVolume < before);
  assertNoPublicGold(after);
});



test("Game UI — cadrage carte sur la largeur", () => {
  assert.equal(fitWidthScale(1200, 20, 256), 60);
  assert.equal(fitWidthScale(50, 20, 256), 2.5);
  assert.equal(fitWidthScale(1200, 20, 16), 16);
  assert.equal(fitWidthScale(0, 20, 256), 1);
});



test("Game UI — fitWidth rafraîchit le canvas et le cadrage", () => {
  const fake = {
    N: 20, maxScale: 256, scale: 1, cx: 0, cy: 0, resized: 0,
    canvas: { width: 40, height: 30 },
    resize() {
      this.resized++;
      this.canvas.width = 1200;
      this.canvas.height = 800;
    },
    clampView: MapView.prototype.clampView,
    requestDraw() {},
  };
  MapView.prototype.fitWidth.call(fake);
  assert.equal(fake.resized, 1);
  assert.equal(fake.scale, 60);
});


// GRM-GEO-02C (D-27) — monde de jeu réel : vallée du générateur 2 et bande
// riche, prospectée, extraite, lavée puis sauvegardée.
test("Monde de jeu GEO-02C — sondage, extraction, lavage et sauvegarde", async () => {
  // Monde de 80 m (générateur 2), toujours régénérable pour les sauvegardes.
  assert.deepEqual({ ...GAME_WORLD_VERSIONS[2] }, { size: 20, cellMeters: 4, generator: 2 });
  const { result, context } = generateGameWorld("yukon-1901", 2);
  const again = generateGameWorld("yukon-1901", 2);
  assert.deepEqual(again.result.summary.fingerprint, result.summary.fingerprint);
  assert.equal(result.validation.ok, true);
  const geology = context.state.geology, zone = result.terrain.zone;
  const goldIn = (cell) => geology.getColumn(cell).strata.reduce((t, s) => t + s.goldFine + s.goldCoarse, 0);
  let rich = 0;
  for (let cell = 1; cell < geology.cellCount; cell++) if (goldIn(cell) > goldIn(rich)) rich = cell;
  const slope = [...zone.keys()].find((cell) => zone[cell] === 0 && goldIn(cell) === 0);
  assert.ok(goldIn(rich) > 20 && slope != null);
  const inPlace = goldIn(rich);

  const session = new ExtractionSession({ context, seed: "geo-02c" });
  const drill = await session.prospect({ commandId: "p1", cell: rich, method: "drill" });
  const intervals = drill.report.intervals;
  // Couverture stérile en tête, or détecté plus bas dans le gravier.
  assert.equal(intervals[0].detected, false);
  assert.ok(intervals.some((entry) => entry.detected && entry.deposit.lithology === "gravier"));
  const barren = await session.prospect({ commandId: "p2", cell: slope, method: "drill" });
  assert.ok(barren.report.intervals.every((entry) => !entry.detected));

  const volume = geology.strata.totalThickness(rich) * geology.cellArea * 0.999;
  await session.extract({ commandId: "e1", cell: rich, volume, sampleArea: geology.cellArea });
  let recovered = 0;
  for (const lot of session.getPublicLots()) {
    recovered += (await session.wash({ commandId: `w-${lot.id}`, lotId: lot.id })).recoveredGrams;
  }
  assert.ok(recovered > 0.4 * inPlace && recovered < inPlace, `${recovered} / ${inPlace}`);
  assert.equal(session.validate().ok, true);

  const snapshot = JSON.stringify(await session.snapshot());
  assert.ok(snapshot.length < 2 * 1024 * 1024, `sauvegarde ${snapshot.length} octets`);
  const restored = await ExtractionSession.fromSnapshot(JSON.parse(snapshot));
  assert.equal(JSON.stringify(await restored.snapshot()), snapshot);
});

// GRM-GEO-04A (D-28) — sauvegarde « monde d'origine + journal rejoué ».
// Logique de sauvegarde vérifiée sur le monde de 80 m (rapide) ; le district
// de 1 km a son propre test de bout en bout (GEO-04B3).
async function worldSession(seed = "yukon-1901", generator = 2) {
  const { context, world } = generateGameWorld(seed, generator);
  const session = new ExtractionSession({ context, seed: "geo-04a", world });
  const geology = context.state.geology;
  const goldIn = (cell) => geology.getColumn(cell).strata.reduce((t, s) => t + s.goldFine + s.goldCoarse, 0);
  let rich = 0;
  for (let cell = 1; cell < geology.cellCount; cell++) if (goldIn(cell) > goldIn(rich)) rich = cell;
  return { session, world, rich };
}

async function playSome(session, rich) {
  await session.prospect({ commandId: "o1", cell: rich, method: "observe" });
  await session.prospect({ commandId: "d1", cell: rich, method: "drill" });
  await session.prospect({ commandId: "s1", cell: rich + 1, method: "sample" });
  await session.extract({ commandId: "e1", cell: rich, volume: 6, sampleArea: 16 });
  await session.extract({ commandId: "e2", cell: rich, volume: 20, sampleArea: 16 });
  await session.extract({ commandId: "e3", cell: rich - 1, volume: 9.5, sampleArea: 12 });
  const lot = session.getPublicLots()[0];
  await session.wash({ commandId: "w1", lotId: lot.id });
}

test("Sauvegarde GEO-04A — monde décrit, journal rejoué à l'identique", async () => {
  const { session, world, rich } = await worldSession();
  assert.equal(await session._beginMutation(), null, "aucun checkpoint complet par commande");
  await playSome(session, rich);
  const snapshot = await session.snapshot();
  assert.equal(snapshot.version, 5); // v5 depuis GRM-GEO-05 (déversements)
  assert.equal(snapshot.checkpoint, undefined);
  assert.deepEqual(snapshot.world, world);
  const text = JSON.stringify(snapshot);
  assert.ok(text.length < 32 * 1024, `sauvegarde ${text.length} octets`);
  const restored = await ExtractionSession.fromSnapshot(JSON.parse(text));
  assert.equal(JSON.stringify(await restored.snapshot()), text);
  const live = session.context.state.geology, back = restored.context.state.geology;
  assert.deepEqual(Array.from(back.surface), Array.from(live.surface));
  assert.deepEqual(back.totals(), live.totals());
  assert.deepEqual(back.budgets.sample, live.budgets.sample);
  assert.equal(back.events.length, live.events.length);
  // La partie continue normalement après rechargement.
  await restored.extract({ commandId: "e4", cell: rich, volume: 4, sampleArea: 16 });
  assert.equal(restored.validate().ok, true);
});

test("Sauvegarde GEO-04A — falsifications et monde divergent refusés", async () => {
  const { session, rich } = await worldSession();
  await playSome(session, rich);
  const base = JSON.parse(JSON.stringify(await session.snapshot()));
  const reject = async (mutate, pattern) => {
    const copy = JSON.parse(JSON.stringify(base));
    mutate(copy);
    await assert.rejects(ExtractionSession.fromSnapshot(copy), pattern);
  };
  const extract = (copy, id) => copy.commands.find((entry) => entry.commandId === id);
  await reject((c) => { extract(c, "e1").metrics.mass *= 1.000001; }, /INVALID_SNAPSHOT|journal|incohérent|invalide/);
  await reject((c) => { extract(c, "e2").metrics.goldCoarse += 1e-9; }, /INVALID_SNAPSHOT|journal|incohérent|invalide/);
  await reject((c) => { extract(c, "e2").request.volume = 19; }, /INVALID_SNAPSHOT|journal|invalide/);
  await reject((c) => {
    const a = c.commands.findIndex((entry) => entry.commandId === "e1");
    const b = c.commands.findIndex((entry) => entry.commandId === "e2");
    [c.commands[a], c.commands[b]] = [c.commands[b], c.commands[a]];
  }, /INVALID_SNAPSHOT|journal|invalide/);
  await reject((c) => { c.world.fingerprint = "00000000-0-0-0"; }, /monde sauvegardé invalide/);
  await reject((c) => { c.world.generator = 1; }, /monde sauvegardé invalide/);
  await reject((c) => { c.world.seed = "eldorado"; }, /monde sauvegardé invalide/);
  await reject((c) => { delete c.world; }, /monde sauvegardé invalide/);
  assert.throws(() => regenerateGameWorld({ ...base.world, fingerprint: "x" }), /diffère/);
});

test("Annulation GEO-04A — commande refusée, monde reconstruit depuis le journal", async () => {
  const { session, rich } = await worldSession();
  await playSome(session, rich);
  const before = JSON.stringify(await session.snapshot());
  const surface = Array.from(session.context.state.geology.surface);
  const validate = session._validate;
  let failNext = true;
  session._validate = function (...args) {
    if (failNext) { failNext = false; return { ok: false, issues: [{ type: "injected" }] }; }
    return validate.apply(this, args);
  };
  await assert.rejects(session.extract({ commandId: "x1", cell: rich, volume: 3, sampleArea: 16 }), /incohérent/);
  failNext = true;
  await assert.rejects(session.prospect({ commandId: "x2", cell: rich + 2, method: "drill" }), /incohérent/);
  session._validate = validate;
  assert.equal(JSON.stringify(await session.snapshot()), before);
  assert.deepEqual(Array.from(session.context.state.geology.surface), surface);
  assert.equal(session.validate().ok, true);
  await session.extract({ commandId: "x1", cell: rich, volume: 3, sampleArea: 16 });
  assert.equal(session.validate().ok, true);
});

// GRM-GEO-04B1 (D-29) — contrôle local de la colonne touchée.
test("Validation GEO-04B1 — contrôle local après commande, complet sur demande", async () => {
  const { session, rich } = await worldSession();
  await session.extract({ commandId: "e1", cell: rich, volume: 8, sampleArea: 16 });
  const geology = session.context.state.geology;
  const local = () => session._validate(session.commands, session.economy, [rich]);
  assert.equal(local().ok, true);
  // Une strate vidée garde une épaisseur nulle : c'est valide.
  assert.ok(geology.getColumn(rich).strata.some((s) => s.thickness === 0));
  const surface = geology.surface[rich];
  geology.surface[rich] = surface + 0.01;
  assert.ok(local().issues.some((i) => i.type === "column" && i.reason === "surface"));
  assert.equal(session.validate().ok, false, "validate() reste complet");
  geology.surface[rich] = surface;
  const top = geology.strata.top[rich];
  const gold = geology.strata.goldFine[top];
  geology.strata.goldFine[top] = -1;
  assert.ok(local().issues.some((i) => i.type === "column" && i.reason === "strate"));
  geology.strata.goldFine[top] = gold;
  const index = geology.getColumn(rich).strata.findLast((s) => s.thickness > 0).eventId;
  const event = geology.events.byId.get(index);
  geology.events.byId.delete(index);
  assert.ok(local().issues.some((i) => i.type === "column" && i.reason === "strate"));
  geology.events.byId.set(index, event);
  assert.equal(local().ok, true);
  assert.equal(session.validate().ok, true);
});

// GRM-GEO-04B3 (D-31) — partie sur le district de 1 km.
test("Monde de jeu GEO-04B3 — district de 1 km, sondage, extraction, sauvegarde", async () => {
  // Nouvelles parties : générateur 4 (GEO-04C) ; le 3 reste régénérable.
  assert.deepEqual({ ...GAME_WORLD }, { size: 250, cellMeters: 4, generator: 4 });
  assert.deepEqual({ ...GAME_WORLD_VERSIONS[3] }, { size: 250, cellMeters: 4, generator: 3 });
  const { result, context, world } = generateGameWorld("yukon-1901");
  assert.equal(result.validation.ok, true);
  assert.equal(world.generator, 4);
  assert.equal(world.size, 250);
  const geology = context.state.geology, zone = result.terrain.zone;
  // Cellule la plus riche du fond de vallée et un plateau stérile.
  let rich = -1, best = 0, upland = -1;
  for (let cell = 0; cell < geology.cellCount; cell++) {
    if (zone[cell] === 0) { if (upland < 0) upland = cell; continue; }
    const gold = geology.getColumn(cell).strata.reduce((t, s) => t + s.goldFine + s.goldCoarse, 0);
    if (gold > best) { best = gold; rich = cell; }
  }
  const session = new ExtractionSession({ context, seed: "geo-04b3", world });
  const drill = await session.prospect({ commandId: "d1", cell: rich, method: "drill" });
  assert.equal(drill.report.intervals[0].detected, false, "couverture stérile en tête");
  assert.ok(drill.report.intervals.some((i) => i.detected && i.deposit.lithology === "gravier"));
  const barren = await session.prospect({ commandId: "d2", cell: upland, method: "drill" });
  assert.ok(barren.report.intervals.every((i) => !i.detected));
  await session.extract({ commandId: "e1", cell: rich, volume: 40, sampleArea: geology.cellArea });
  const text = JSON.stringify(await session.snapshot());
  assert.ok(text.length < 32 * 1024, `sauvegarde ${text.length} octets`);
  const restored = await ExtractionSession.fromSnapshot(JSON.parse(text));
  assert.equal(JSON.stringify(await restored.snapshot()), text);
  assert.equal(restored.context.state.geology.surface[rich], geology.surface[rich]);
});

// GRM-UI-04 (D-33) — indices de paysage et rendu vue aérienne.
test("Paysage UI-04 — indices d'observation, rendu et terrain après chargement", async () => {
  const { result, context, world } = generateGameWorld("klondike-x");
  const terrain = result.terrain, f = terrain.features, n = terrain.size;
  assert.equal(hasLandscape(terrain), true);
  assert.equal(hasLandscape(null), false);
  assert.deepEqual(describeLandscape(null, 0), []);
  const floor = [...terrain.zone.keys()].filter((c) => terrain.zone[c] === 1);
  const entry = floor.find((c) => terrain.valleyNode[c] === f.goldEntry + 1);
  const quartzCell = [...f.quartz.keys()].find((c) => f.quartz[c]);
  const terraceCell = [...terrain.zone.keys()].find((c) => terrain.zone[c] === 3);
  const upland = [...terrain.zone.keys()].find((c) => terrain.zone[c] === 0 && !f.quartz[c]);
  assert.ok(describeLandscape(terrain, entry).some((l) => /Confluence/.test(l)), "confluence au premier apport");
  assert.ok(describeLandscape(terrain, entry).some((l) => /quartz/.test(l)), "quartz près du premier apport");
  assert.ok(describeLandscape(terrain, quartzCell).includes("Affleurement de quartz sur la parcelle."));
  assert.ok(describeLandscape(terrain, terraceCell)[0].includes("terrasse"));
  assert.equal(describeLandscape(terrain, upland)[0], "Versant ou plateau boisé.");
  const working = f.workings[0];
  assert.ok(describeLandscape(terrain, working.cell).some((l) => /Ancien puits sur la parcelle/.test(l)));
  // Aucun chiffre ne ressemble à une teneur : distances en mètres seulement.
  for (const cell of [entry, quartzCell, terraceCell, working.cell]) {
    for (const line of describeLandscape(terrain, cell)) assert.ok(!/g\/m|gramme|teneur|or /i.test(line), line);
  }

  // Observation de la session : indices inclus et sauvegardés.
  const session = new ExtractionSession({ context, seed: "ui-04", world, terrain });
  const observed = await session.prospect({ commandId: "o1", cell: entry, method: "observe" });
  assert.deepEqual(observed.report.observation.clues, describeLandscape(terrain, entry));
  await session.extract({ commandId: "e1", cell: entry, volume: 30, sampleArea: 16 });
  const restored = await ExtractionSession.fromSnapshot(JSON.parse(JSON.stringify(await session.snapshot())));
  assert.equal(hasLandscape(restored.terrain), true, "terrain régénéré au chargement");
  assert.deepEqual(restored.getCommandResult("o1").report.observation.clues, observed.report.observation.clues);

  // Rendu : déterministe, fond de vallée plus clair que la forêt, quartz clair.
  const a = renderTerrainPixels(terrain, { pxPerCell: 2 }), b = renderTerrainPixels(terrain, { pxPerCell: 2 });
  assert.equal(a.width, n * 2);
  assert.deepEqual(a.data, b.data);
  const brightness = (cells) => {
    let sum = 0, count = 0;
    for (const c of cells) {
      const x = c % n, y = (c - x) / n, o = ((y * 2 + 1) * a.width + x * 2 + 1) * 4;
      sum += a.data[o] + a.data[o + 1] + a.data[o + 2]; count++;
    }
    return sum / count;
  };
  const forest = [...terrain.zone.keys()].filter((c) => terrain.zone[c] === 0 && !f.quartz[c]).slice(0, 2000);
  const quartz = [...f.quartz.keys()].filter((c) => f.quartz[c]);
  assert.ok(brightness(floor.slice(0, 2000)) > brightness(forest) + 30);
  assert.ok(brightness(quartz) > brightness(forest) + 30);
  // Cellule creusée : gravier mis à nu, plus sombre en profondeur.
  const pit = cellStateColor(session.context.state.geology, terrain, entry);
  assert.ok(pit.depth > 1);
  const untouched = cellStateColor(session.context.state.geology, terrain, floor.find((c) => c !== entry));
  assert.ok(untouched.depth < 1e-3, `profondeur ${untouched.depth}`); // arrondis du recalcul de surface
});

// GRM-GEO-05 (D-34) — exploitation visible : décapage, déversement, eau.
async function dumpScenario() {
  const { context, world, result } = generateGameWorld("yukon-1901", 2);
  const session = new ExtractionSession({ context, seed: "geo-05", world, terrain: result.terrain });
  const geology = () => session.context.state.geology;
  const goldIn = (cell) => geology().getColumn(cell).strata.reduce((t, s) => t + s.goldFine + s.goldCoarse, 0);
  let rich = 0;
  for (let cell = 1; cell < geology().cellCount; cell++) if (goldIn(cell) > goldIn(rich)) rich = cell;
  const goldTotal = () => { let t = 0; for (let c = 0; c < geology().cellCount; c++) t += goldIn(c); return t; };
  const initialGold = goldTotal();
  const cover = geology().getColumn(rich).strata.filter((s) => s.process === 3 || s.process === 6)
    .reduce((t, s) => t + s.thickness, 0);
  const strip = await session.extract({ commandId: "strip", cell: rich, volume: cover * 16 * 0.999, sampleArea: 16 });
  const dumpStrip = await session.dump({ commandId: "dump-strip", lotId: strip.lotId, cell: 0 });
  const pay = await session.extract({ commandId: "pay", cell: rich,
    volume: geology().strata.totalThickness(rich) * 16 * 0.999, sampleArea: 16 });
  const wash = await session.wash({ commandId: "wash", lotId: pay.lotId });
  const dumpTailings = await session.dump({ commandId: "dump-tail", lotId: pay.lotId, cell: 399 });
  return { session, result, rich, strip, pay, wash, dumpStrip, dumpTailings, geology, goldTotal, initialGold };
}

test("Exploitation GEO-05 — décapage, lavage, déversement et conservation", async () => {
  const s = await dumpScenario();
  const geology = s.geology();
  assert.equal(s.session.validate().ok, true);
  // Lots déversés : état « placé », origine conservée.
  const strip = s.session.lotLedger._internalLot(s.strip.lotId);
  const tail = s.session.lotLedger._internalLot(s.pay.lotId);
  assert.equal(strip.location, STOCK.PLACED);
  assert.equal(strip.provenance.placedFrom, STOCK.GRAVEL);
  assert.equal(tail.provenance.placedFrom, STOCK.TAILINGS);
  // Tas : au plus 3 m par cellule, couche « remblai » au sommet, volume foisonné.
  for (const cell of [...s.dumpStrip.cells, ...s.dumpTailings.cells]) {
    const top = geology.getColumn(cell).strata.at(-1);
    assert.equal(top.process, PROCESS.FILL);
    assert.ok(top.thickness <= DUMP.maxHeight + 1e-9);
  }
  const placed = s.dumpTailings.cells.reduce((t, c) => t + geology.getColumn(c).strata.at(-1).thickness * 16, 0);
  assert.ok(Math.abs(placed - tail.metrics.bulkVolume * DUMP.bulking) < 1e-6);
  // Or : celui des résidus est revenu dans le terrain ; seul l'or récupéré en sort.
  assert.ok(Math.abs(s.goldTotal() + s.wash.recoveredGrams - s.initialGold) < 1e-6);
  assert.ok(geology.budgets.returned.goldFine + geology.budgets.returned.goldCoarse > 0);
  // Interface : boutons de déversement selon la sélection.
  const lots = s.session.getPublicLots();
  assert.ok(!renderPendingLots(lots, {}).html.includes("data-dump"), "pas de bouton sans mode monde");
  assert.equal(renderTailingsLots(lots, { canDump: true }).count, 0, "résidus évacués");
});

test("Exploitation GEO-05 — fosse inondée, indices, sauvegarde, refus et annulation", async () => {
  const s = await dumpScenario();
  const geology = s.geology();
  // La fosse se remplit d'eau jusqu'à son seuil.
  const depths = waterDepths(geology);
  assert.ok(depths[s.rich] > WATER_MIN_DEPTH, `eau ${depths[s.rich]}`);
  const shown = visibleWater(depths, s.result.terrain, new Set([s.rich]));
  assert.equal(shown[s.rich], depths[s.rich]);
  // Indices d'observation : fosse et remblai.
  const pitClues = (await s.session.prospect({ commandId: "o-pit", cell: s.rich, method: "observe" })).report.observation.clues;
  assert.ok(pitClues.some((l) => /^Fosse d'exploitation : \d+(,\d)? m sous le terrain naturel\.$/.test(l)), pitClues.join(" | "));
  const fillClues = (await s.session.prospect({ commandId: "o-fill", cell: 0, method: "observe" })).report.observation.clues;
  assert.ok(fillClues.includes("Remblai : déblais d'exploitation déversés ici."));
  // Rendu : tas clair de gravier lavé.
  assert.equal(cellStateColor(geology, s.result.terrain, s.dumpTailings.cells[0]).fill, true);
  // Sauvegarde v5 relue à l'identique.
  const text = JSON.stringify(await s.session.snapshot());
  const snapshot = JSON.parse(text);
  assert.equal(snapshot.version, 5);
  const restored = await ExtractionSession.fromSnapshot(JSON.parse(text));
  assert.equal(JSON.stringify(await restored.snapshot()), text);
  assert.deepEqual(Array.from(restored.context.state.geology.surface), Array.from(geology.surface));
  // Falsifications et versions.
  const tamper = async (mutate) => {
    const copy = JSON.parse(text); mutate(copy);
    await assert.rejects(ExtractionSession.fromSnapshot(copy), /INVALID|invalide|incohérent|absent|version/);
  };
  const dumpRecord = (copy) => copy.commands.find((c) => c.commandId === "dump-tail");
  await tamper((c) => { dumpRecord(c).placement[0].goldFine += 1; });
  await tamper((c) => { dumpRecord(c).placement[0].thickness *= 1.01; });
  await tamper((c) => { dumpRecord(c).placement.pop(); });
  await tamper((c) => { c.version = 4; });
  // Refus : lot déjà déversé, lot d'or, mode checkpoint.
  await assert.rejects(s.session.dump({ commandId: "again", lotId: s.pay.lotId, cell: 5 }), /INVALID_DUMP_SOURCE|impossible/);
  const goldLot = Array.from(s.session.lotLedger.lots.values()).find((lot) => lot.location === STOCK.RECOVERED_GOLD);
  await assert.rejects(s.session.dump({ commandId: "gold", lotId: goldLot.id, cell: 5 }), /impossible/);
  // Annulation : déversement refusé par la validation, état identique.
  const extra = await s.session.extract({ commandId: "extra", cell: 210, volume: 4, sampleArea: 16 });
  const before = JSON.stringify(await s.session.snapshot());
  const validate = s.session._validate;
  s.session._validate = () => ({ ok: false, issues: [{ type: "injected" }] });
  await assert.rejects(s.session.dump({ commandId: "x", lotId: extra.lotId, cell: 100 }), /incohérent/);
  s.session._validate = validate;
  assert.equal(JSON.stringify(await s.session.snapshot()), before);
  await s.session.dump({ commandId: "x", lotId: extra.lotId, cell: 100 });
  assert.equal(s.session.validate().ok, true);
});

test("Exploitation GEO-05 — checkpoint refusé, eau naturelle du plateau masquée", async () => {
  const session = new ExtractionSession({ context: extractionContext(), seed: "geo-05-cp" });
  const lot = await session.extract({ commandId: "e", cell: 0, volume: 2, sampleArea: 16 });
  await assert.rejects(session.dump({ commandId: "d", lotId: lot.lotId, cell: 1 }),
    (error) => error.code === "DUMP_REQUIRES_WORLD");
  // Générateur 4 : les cuvettes fermées du plateau ne sont pas peintes.
  const { context, result } = generateGameWorld("yukon-1901", 4);
  const geology = context.state.geology;
  const depths = waterDepths(geology);
  const shown = visibleWater(depths, result.terrain, new Set());
  for (let cell = 0; cell < depths.length; cell++) {
    if (shown[cell] > 0) assert.notEqual(result.terrain.zone[cell], 0, "eau visible hors plateau seulement");
  }
});

let failures = 0;
for (const { name, run } of cases) {
  try {
    // Les tests asynchrones doivent être attendus : sans await, un rejet
    // était affiché PASS et compté conforme.
    await run();
    console.log(`PASS jeu ${name}`);
  } catch (error) {
    failures++;
    console.error(`FAIL jeu ${name}`, error.message, error.stack);
  }
}
console.log(`${cases.length - failures}/${cases.length} tests gameplay conformes`);
process.exitCode = failures ? 1 : 0;
