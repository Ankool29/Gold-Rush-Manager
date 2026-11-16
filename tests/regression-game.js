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
} from "../src/game/index.js";
import {
  PENDING_PAGE_SIZE,
  pendingWashLots,
  recentLots,
  renderPendingLots,
  renderRecentLots,
} from "../src/ui/lotViews.js";
import { GeologyState, HydrologyState, ErosionState, SedimentationState, GoldCycleState,
  PROCESS, LITHO, createCheckpointContext } from "../src/v2/index.js";
import { publicCellView } from "../src/ui/v2Layers.js";
import { MapView, fitWidthScale } from "../src/ui/mapView.js";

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
  assert.equal(snapshot.version, 2);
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
  for (const record of v1.commands) delete record.type;
  const restored = await ExtractionSession.fromSnapshot(v1);
  assert.ok(restored.validate().ok, JSON.stringify(restored.validate().issues));
  assert.deepEqual(await restored.extract({ commandId: "e-fine", cell: 0, volume: 0.01, sampleArea: 0.1 }),
    session.getCommandResult("e-fine"));
  const washed = await restored.wash({ commandId: "w1", lotId: fine.lotId });
  assert.equal(washed.status, "washed");
  const after = await restored.snapshot();
  assert.equal(after.version, 2);
  assert.equal(after.lots.version, 2);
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


let failures = 0;
for (const { name, run } of cases) {
  try {
    // Les tests asynchrones doivent être attendus : sans await, un rejet
    // était affiché PASS et compté conforme.
    await run();
    console.log(`PASS jeu ${name}`);
  } catch (error) {
    failures++;
    console.error(`FAIL jeu ${name}`, error.stack);
  }
}
console.log(`${cases.length - failures}/${cases.length} tests gameplay conformes`);
process.exitCode = failures ? 1 : 0;
