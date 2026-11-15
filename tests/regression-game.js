import assert from "node:assert/strict";
import {
  GameError,
  GameLedger,
  GameSession,
  MATERIAL_METRICS,
  METRIC_UNITS,
  STOCK,
  STOCK_LOCATIONS,
  FUTURE_COMMANDS,
} from "../src/game/index.js";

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

let failures = 0;
for (const { name, run } of cases) {
  try {
    run();
    console.log(`PASS jeu ${name}`);
  } catch (error) {
    failures++;
    console.error(`FAIL jeu ${name}`, error.stack);
  }
}
console.log(`${cases.length - failures}/${cases.length} tests gameplay conformes`);
process.exitCode = failures ? 1 : 0;
