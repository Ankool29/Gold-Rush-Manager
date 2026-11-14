import assert from "node:assert/strict";
import { registerF2Tests } from './regression-f2.js';
import {
  EROSION_MECHANISM, EVENT_TYPE, GRAIN_CLASS, GeologyState, GoldCycleState,
  LITHO, MATERIAL, MATERIAL_PROPERTIES, PROCESS, SedimentLedger,
  SedimentationState, StrataStore, ErosionState, GoldSourceLedger,
  concentrateGoldInTraps, computeConservationBalance, HydrologyState, GeomorphologyState,
  SedimentTransportLedger, computeHydrology, validateHydrology, computeTransportCapacity,
} from "../src/v2/index.js";
import { ProspectionService } from "../src/prospection/index.js";

import { createCheckpointContext, advanceCheckpoint, captureCheckpoint,
  serializeCheckpoint, restoreCheckpoint, restoreCheckpointInto } from "../src/v2/m4Checkpoint.js";

// Strict by default: an invariant violation always returns a nonzero status.
// Reproduction mode accepts only the named, measured failures below. Ordinary
// assertions and unexpected exceptions are never classified as known failures.
const args = process.argv.slice(2);
const reproduce = args.includes("--expect-known-failures");
const filterArg = args.find((arg) => arg.startsWith("--filter="));
const filter = filterArg?.slice("--filter=".length).toLowerCase();
if (args.some((arg) => arg !== "--expect-known-failures" && !arg.startsWith("--filter="))) {
  throw new Error("option inconnue (options : --expect-known-failures, --filter=<texte>)");
}
// C1/C2/C3/C4/C5 must pass, including the exact binary C3 regressions. C6 only
// passes its historical fixture after Float64; that anomaly remains open.
const expectedConformant = new Set(["C1-érosion", "C1-prélèvement", "C2", "C3", "C4", "C5", "C6"]);
const METRICS = ["bulkVolume", "solidVolume", "mass", "goldFine", "goldCoarse"];
const cases = [];
class ConservationFailure extends Error {
  constructor(failures) {
    super(failures.map(({ label, actual, expected }) =>
      `${label}: attendu ${expected}, obtenu ${actual}, écart ${actual - expected}`
    ).join("\n"));
    this.failures = failures;
  }
}
function test(name, expectedFailures, run) {
  cases.push({ name, expectedFailures, run });
}
function check(label, actual, expected, tolerance = 1e-9) {
  // Test precision only; no production tolerance is imported or modified.
  assert.ok(Number.isFinite(actual), `${label}: valeur obtenue non finie`);
  assert.ok(Number.isFinite(expected), `${label}: référence non finie`);
  return { label, actual, expected, tolerance };
}
function verify(checks) {
  const failures = checks.filter(({ actual, expected, tolerance }) =>
    Math.abs(actual - expected) > tolerance
  );
  if (failures.length) throw new ConservationFailure(failures);
}
function zero() {
  return Object.fromEntries(METRICS.map((metric) => [metric, 0]));
}
function add(target, source) {
  for (const metric of METRICS) target[metric] += source[metric];
}
function world() {
  return new GeologyState({ size: 1, cellMeters: 4, bedrockTop: [1000] });
}
function deposit(g, thickness, goldFine, goldCoarse) {
  return g.addDeposit(0, {
    period: 0, process: PROCESS.CHANNEL, litho: LITHO.GRAVEL,
    thickness, porosity: 0.3, goldFine, goldCoarse,
  });
}
function stock(g) {
  // Recompute from actual strata, not GeologyState.totals() or budgets.
  const result = zero();
  for (const s of g.strata.column(0)) {
    const bulkVolume = s.thickness * g.cellArea;
    const solidVolume = bulkVolume * (1 - s.porosity);
    add(result, {
      bulkVolume, solidVolume,
      mass: solidVolume * MATERIAL_PROPERTIES[s.litho].grainDensity,
      goldFine: s.goldFine, goldCoarse: s.goldCoarse,
    });
  }
  for (const metric of METRICS) {
    assert.ok(Number.isFinite(result[metric]), `stock ${metric} non fini`);
  }
  return result;
}
function erosionOutput(g, result) {
  const output = zero();
  for (const s of result.removedStrata) {
    const bulkVolume = s.thickness * g.cellArea;
    const solidVolume = bulkVolume * (1 - s.porosity);
    add(output, {
      bulkVolume, solidVolume,
      mass: solidVolume * MATERIAL_PROPERTIES[s.litho].grainDensity,
      goldFine: s.goldFine, goldCoarse: s.goldCoarse,
    });
  }
  assert.ok(Math.abs(output.bulkVolume - result.removedBulkVolume) < 1e-12);
  assert.ok(Math.abs(output.solidVolume - result.removedSolidVolume) < 1e-12);
  assert.ok(Math.abs(output.goldFine - result.removedGoldFine) < 1e-12);
  assert.ok(Math.abs(output.goldCoarse - result.removedGoldCoarse) < 1e-12);
  return output;
}
function balanceChecks(prefix, before, after, output) {
  return METRICS.map((metric) => check(
    `${prefix}/${metric}`, after[metric] + output[metric] - before[metric], 0,
    metric === "mass" ? 1e-6 : 1e-9
  ));
}
function sedimentRecord(eventId, values = {}) {
  return {
    eventId, period: 0, cell: 0, origin: MATERIAL.BEDROCK,
    process: PROCESS.ROCK, litho: LITHO.BEDROCK,
    grainClass: GRAIN_CLASS.ROCK, mechanism: EROSION_MECHANISM.VERTICAL,
    bulkVolume: 1, solidVolume: 1, mass: 2700,
    goldFine: 0, goldCoarse: 0, ...values,
  };
}

test("C1-érosion — retrait effectif des strates", [
  ...METRICS.map((metric) => `64m/${metric}`),
  ...METRICS.map((metric) => `32m/${metric}`),
], () => {
  const checks = [];
  for (const thickness of [64, 32]) {
    const g = world();
    deposit(g, thickness, thickness, thickness * 2);
    const before = stock(g);
    const output = zero();
    for (let i = 0; i < 1000; i++) {
      const r = g.erode(0, 1.1e-6, { recordUnconformity: false });
      add(output, erosionOutput(g, r));
    }
    for (const metric of METRICS) assert.ok(output[metric] > 0);
    checks.push(...balanceChecks(`${thickness}m`, before, stock(g), output));
  }
  verify(checks);
});

test("C1-prélèvement — retrait effectif des strates", METRICS, () => {
  const g = world();
  deposit(g, 1, 1000, 2000);
  const before = stock(g);
  const output = zero();
  for (let i = 0; i < 1000; i++) {
    const r = g.extractMaterial(0, { volume: 4e-7, sampleArea: 0.01 });
    add(output, {
      bulkVolume: r.removedBulkVolume, solidVolume: r.removedSolidVolume,
      mass: r.removedMass, goldFine: r.removedGoldFine,
      goldCoarse: r.removedGoldCoarse,
    });
  }
  for (const metric of METRICS) assert.ok(output[metric] > 0);
  verify(balanceChecks("sample", before, stock(g), output).map((c) => ({
    ...c, label: c.label.slice("sample/".length),
  })));
});

test("C2 — excavation unique et fractionnée", [
  "volumeSupport", "orFinLibéré", "orGrossierLibéré",
  "orFinRestant", "orGrossierRestant",
], () => {
  function excavate(pieces) {
    const g = world();
    const sediment = new SedimentLedger();
    const gold = new GoldCycleState({ geology: g, sediment,
      sources: [{ cell: 0, thickness: 0.1, goldFine: 1, goldCoarse: 2 }],
    });
    const before = g.bedrockTop[0];
    let removedVolume = 0, removedMass = 0;
    for (let i = 0; i < pieces; i++) {
      const r = g.erodeBedrock(0, 0.1 / pieces);
      assert.ok(r.removedBulkVolume > 0);
      removedVolume += r.removedBulkVolume;
      removedMass += r.removedMass;
      sediment.push(sedimentRecord(r.erosionEventId, {
        bulkVolume: r.removedBulkVolume, solidVolume: r.removedSolidVolume,
        mass: r.removedMass,
      }));
    }
    gold.releaseSources();
    const geometry = (before - g.bedrockTop[0]) * g.cellArea;
    const totals = sediment.totals();
    // Fixture guards: neither a missing excavation nor a mineral budget error
    // may be mistaken for the known gold release anomaly.
    assert.ok(Math.abs(geometry - 1.6) < 1e-8);
    assert.ok(Math.abs(removedVolume - geometry) < 1e-10);
    assert.ok(Math.abs(totals.solidVolume - geometry) < 1e-10);
    assert.ok(Math.abs(removedMass - geometry * 2700) < 1e-6);
    assert.ok(Math.abs(totals.mass - removedMass) < 1e-6);
    const source = gold.getSources().get(0);
    assert.ok(Math.abs(source.remainingFine + totals.goldFine - 1) < 1e-9);
    assert.ok(Math.abs(source.remainingCoarse + totals.goldCoarse - 2) < 1e-9);
    return { geometry, source, totals };
  }
  const single = excavate(1);
  const split = excavate(10000);
  assert.ok(single.totals.goldFine > 0.99);
  assert.ok(single.totals.goldCoarse > 1.99);
  verify([
    check("volumeSupport", split.source.erodedVolume, split.geometry, 1e-8),
    check("orFinLibéré", split.totals.goldFine, single.totals.goldFine, 1e-8),
    check("orGrossierLibéré", split.totals.goldCoarse, single.totals.goldCoarse, 1e-8),
    check("orFinRestant", split.source.remainingFine, single.source.remainingFine, 1e-8),
    check("orGrossierRestant", split.source.remainingCoarse, single.source.remainingCoarse, 1e-8),
  ]);
});

test("C3 — concentration conservative entre strates", ["goldFine", "goldCoarse"], () => {
  const g = world();
  deposit(g, 1, 1000, 2000);
  for (let i = 0; i < 100; i++) deposit(g, 0.01, 0.01, 0.02);
  const before = stock(g);
  const result = concentrateGoldInTraps({
    geology: g, traps: [{ cell: 0, weight: 1 }], period: 0,
  });
  assert.ok(result.movedFine > 0 && result.movedCoarse > 0);
  verify(balanceChecks("trap", before, stock(g), zero()).map((c) => ({
    ...c, label: c.label.slice("trap/".length),
  })));
});

test("C4 — petits sédiments encore accessibles à M4", [
  ...METRICS.map((metric) => `appel1/${metric}`),
  ...METRICS.map((metric) => `appel2/${metric}`),
], () => {
  const g = world();
  const sediment = new SedimentLedger();
  const initial = zero();
  for (let i = 0; i < 100; i++) {
    const r = sedimentRecord(i, {
      origin: MATERIAL.SEDIMENT, process: PROCESS.CHANNEL,
      litho: LITHO.GRAVEL, grainClass: GRAIN_CLASS.GRAVEL,
      bulkVolume: 1e-10, solidVolume: 1e-10, mass: 2.65e-7,
      goldFine: 5e-5, goldCoarse: 5e-5,
    });
    sediment.push(r);
    add(initial, r);
  }
  const state = new SedimentationState({ geology: g, sediment,
    hydrologyOptions: { boundary: "closed" },
  });
  const checks = [];
  for (let call = 1; call <= 2; call++) {
    state.depositPeriod();
    // A record must either have entered transport or still be reachable by
    // the next ingestion. Historical totals alone are not an available stock.
    const accessible = zero();
    for (let i = state.processedCount; i < sediment.length; i++) {
      add(accessible, sediment.record(i));
    }
    const ingested = state.getTransport().totals().initial;
    for (const metric of METRICS) checks.push(check(
      `appel${call}/${metric}`, ingested[metric] + accessible[metric],
      initial[metric], 1e-12
    ));
  }
  verify(checks);
});

test("C5 — événements couvrant les libérations positives", [
  "événements/orFin", "événements/orGrossier",
], () => {
  const g = world();
  const sediment = new SedimentLedger();
  const gold = new GoldCycleState({ geology: g, sediment,
    sources: [{ cell: 0, thickness: 1, goldFine: 0.001, goldCoarse: 0.0008 }],
  });
  let fine = 0, coarse = 0;
  for (let i = 0; i < 16; i++) {
    const eroded = g.erodeBedrock(0, 1 / 16);
    sediment.push(sedimentRecord(eroded.erosionEventId));
    const r = gold.releaseSources();
    assert.ok(r.primaryFine > 0 && r.primaryCoarse > 0);
    fine += r.primaryFine;
    coarse += r.primaryCoarse;
  }
  assert.ok(Math.abs(fine - 0.001) < 1e-12);
  assert.ok(Math.abs(coarse - 0.0008) < 1e-12);
  assert.ok(Math.abs(sediment.totals().goldFine - fine) < 1e-12);
  assert.ok(Math.abs(sediment.totals().goldCoarse - coarse) < 1e-12);
  assert.ok(Math.abs(g.budgets.gold.sourceReleasedFine - fine) < 1e-12);
  assert.ok(Math.abs(g.budgets.gold.sourceReleasedCoarse - coarse) < 1e-12);
  const events = g.events.all().filter((e) => e.type === EVENT_TYPE.GOLD_RELEASE);
  verify([
    check("événements/orFin", events.reduce((sum, e) => sum + e.releasedFine, 0), fine),
    check("événements/orGrossier", events.reduce((sum, e) => sum + e.releasedCoarse, 0), coarse),
  ]);
});

test("C6 — rejet ou signalement des stocks non finis", ["goldFine", "goldCoarse"], () => {
  const checks = [];
  for (const metric of ["goldFine", "goldCoarse"]) {
    const g = world();
    try {
      g.addDeposit(0, {
        period: 0, process: PROCESS.CHANNEL, litho: LITHO.GRAVEL,
        thickness: 1, porosity: 0.3, [metric]: 1e40,
      });
    } catch (error) {
      // Only an explicit invalid-input rejection is an acceptable outcome.
      if (!(error instanceof RangeError || error instanceof TypeError)) throw error;
      continue;
    }
    const column = g.strata.column(0);
    const finite = column.every((s) => [
      s.thickness, s.porosity, s.goldFine, s.goldCoarse,
    ].every(Number.isFinite));
    const validation = g.validate();
    assert.equal(typeof validation.ok, "boolean");
    assert.ok(Array.isArray(validation.issues));
    const safe = finite || (!validation.ok && validation.issues.length > 0);
    checks.push(check(metric, Number(safe), 1, 0));
  }
  verify(checks);
});

test("C1-stockage — croissance et réutilisation Float64", [], () => {
  const s = new StrataStore({ size: 1, cellMeters: 4, initialCapacity: 1 });
  const original = {
    eventId: 1, period: 0, process: PROCESS.CHANNEL, litho: LITHO.GRAVEL,
    thickness: 64 + 2 ** -40, porosity: 0.3,
    goldFine: 1000 + 2 ** -35, goldCoarse: 2000 + 2 ** -34,
  };
  s.push(0, original);
  for (let i = 2; i <= 5; i++) s.push(0, { ...original, eventId: i });
  assert.ok(s.capacity >= 5);
  for (const key of ["thickness", "goldFine", "goldCoarse"]) {
    assert.ok(s[key] instanceof Float64Array);
    assert.equal(s.column(0)[0][key], original[key]);
  }
  assert.ok(s.porosity instanceof Float32Array);
  assert.ok(s.eventId instanceof Uint32Array && s.next instanceof Int32Array);
  const index = s.top[0], count = s.count, capacity = s.capacity;
  s.pop(0);
  s.push(0, { ...original, eventId: 6, thickness: 0.5, goldFine: 3, goldCoarse: 4 });
  assert.equal(s.top[0], index);
  assert.equal(s.count, count);
  assert.equal(s.capacity, capacity);
  assert.equal(s.peek(0).thickness, 0.5);
  assert.deepEqual(s.totalGold(0), {
    fine: 4 * original.goldFine + 3, coarse: 4 * original.goldCoarse + 4,
  });
});

function sampleOutput(r) {
  return {
    bulkVolume: r.removedBulkVolume, solidVolume: r.removedSolidVolume,
    mass: r.removedMass, goldFine: r.removedGoldFine, goldCoarse: r.removedGoldCoarse,
  };
}
test("C1-local — bilans à chaque opération et cumulés", [], () => {
  const g = world();
  deposit(g, 2, 3, 5);
  const initial = stock(g), total = zero();
  for (let i = 0; i < 200; i++) {
    const before = stock(g);
    const r = i % 2 === 0
      ? g.erode(0, 1.1e-6, { recordUnconformity: false })
      : g.extractMaterial(0, { volume: 4e-7, sampleArea: 0.01 });
    const out = i % 2 === 0 ? erosionOutput(g, r) : sampleOutput(r);
    const requested = i % 2 === 0 ? 1.1e-6 * g.cellArea : 4e-7;
    assert.ok(out.bulkVolume > 0 && out.bulkVolume <= requested + 1e-13);
    verify(balanceChecks(`op${i}`, before, stock(g), out));
    add(total, out);
    if (i % 2 !== 0) {
      const event = g.events.get(r.sampleEventId);
      assert.equal(event.removedVolume, r.removedBulkVolume);
      assert.equal(event.removedMass, r.removedMass);
      assert.equal(event.removedGoldFine, r.removedGoldFine);
      assert.equal(event.removedGoldCoarse, r.removedGoldCoarse);
      const bulk = r.removedStrata.reduce((sum, s) => sum + s.cellThicknessRemoved * 16, 0);
      assert.equal(bulk, r.removedBulkVolume);
    }
  }
  verify(balanceChecks("cumul", initial, stock(g), total));
  assert.ok(g.validate().ok, JSON.stringify(g.validate().issues));
});

test("C1-multistrates — retraits complets, partiels et reliquats", [], () => {
  const g = world();
  deposit(g, 1, 1, 2);
  deposit(g, 0.2, 0.4, 0.8);
  let before = stock(g);
  const erosion = g.erode(0, 0.7);
  assert.equal(erosion.fullyRemovedCount, 1);
  assert.equal(erosion.removedStrata.length, 2);
  assert.ok(erosion.unconformityEventId != null);
  verify(balanceChecks("érosion", before, stock(g), erosionOutput(g, erosion)));
  before = stock(g);
  const sample = g.extractMaterial(0, { volume: 4, sampleArea: 16 });
  verify(balanceChecks("prélèvement", before, stock(g), sampleOutput(sample)));
  before = stock(g);
  const end = g.erode(0, 1);
  verify(balanceChecks("fin", before, stock(g), erosionOutput(g, end)));
  assert.ok(Math.abs(end.unmetThickness - 0.75) < 1e-12);
  assert.equal(stock(g).bulkVolume, 0);

  const partial = world();
  deposit(partial, 2e-6, 1, 2);
  const r = partial.erode(0, 1.1e-6);
  assert.ok(r.removedThickness <= 1.1e-6 + 1e-20);
  assert.equal(r.fullyRemovedCount, 0);
  assert.ok(partial.strata.totalThickness(0) > 0);

  const multi = world();
  deposit(multi, 1, 1, 2); deposit(multi, 0.2, 0.4, 0.8);
  const original = stock(multi);
  const extracted = multi.extractMaterial(0, { volume: 0.7 * 16, sampleArea: 16 });
  assert.equal(extracted.removedStrata.length, 2);
  verify(balanceChecks("sampleMulti", original, stock(multi), sampleOutput(extracted)));
  const available = world(); deposit(available, 1, 1, 2);
  const limited = available.extractMaterial(0, { volume: 16.0005, sampleArea: 16 });
  assert.equal(limited.removedVolume, 16);
  assert.ok(Math.abs(limited.unmetVolume - 0.0005) < 1e-12);
});

test("C1-nul — aucun débit ni échantillon sans retrait représentable", [], () => {
  const g = world();
  deposit(g, 1e12, 1000, 2000);
  const before = stock(g), events = g.events.length;
  const r = g.erode(0, 1.1e-6, { recordUnconformity: false });
  assert.equal(r.removedThickness, 0);
  assert.equal(r.unmetThickness, 1.1e-6);
  assert.equal(r.erosionEventId, null);
  assert.deepEqual(stock(g), before);
  const sample = g.extractMaterial(0, { volume: 2e-5, sampleArea: 1 });
  assert.deepEqual(sampleOutput(sample), zero());
  assert.equal(sample.unmetVolume, 2e-5);
  assert.equal(sample.sampleDepth, 0);
  assert.equal(sample.sampleEventId, null);
  assert.equal(g.events.length, events);
  assert.equal(g.budgets.sample.count, 0);
  const service = new ProspectionService({ geology: g });
  assert.throws(() => service.extractSample({ cell: 0, volume: 2e-5, sampleArea: 1 }),
    /aucun volume effectivement prélevé/);
  assert.equal(service.samples.length, 0);
  assert.deepEqual(stock(g), before);
  assert.equal(g.events.length, events);
  // Stopping at the existing physical threshold must expose the unmet request.
  assert.equal(g.erode(0, 5e-7).unmetThickness, 5e-7);
  assert.equal(g.extractMaterial(0, { volume: 5e-7, sampleArea: 1 }).unmetVolume, 5e-7);
  const historical = world(); deposit(historical, 1, 1, 2);
  // Historical corrupt state is injected explicitly; new deposits reject it.
  historical.strata.thickness[historical.strata.top[0]]=0;
  const historicalBefore = stock(historical);
  const noMaterial = historical.erode(0, 1);
  assert.equal(noMaterial.removedGoldFine, 0);
  assert.equal(noMaterial.removedGoldCoarse, 0);
  assert.deepEqual(stock(historical), historicalBefore);
});

test("C1-chaîne — érosion, sédiments, dépôt et déterminisme", [], () => {
  function run() {
    const g = new GeologyState({ size: 3, cellMeters: 4,
      bedrockTop: [108, 107, 106, 105, 104, 103, 102, 101, 100] });
    for (let cell = 0; cell < 9; cell++) g.addDeposit(cell, {
      period: 0, process: PROCESS.CHANNEL, litho: LITHO.GRAVEL,
      thickness: 1, porosity: 0.3, goldFine: 1, goldCoarse: 2,
    });
    function allStock() {
      const result = zero();
      for (let cell = 0; cell < 9; cell++) {
        for (const s of g.strata.column(cell)) {
          const bulkVolume = s.thickness * 16, solidVolume = bulkVolume * (1 - s.porosity);
          add(result, { bulkVolume, solidVolume, mass: solidVolume * 2650,
            goldFine: s.goldFine, goldCoarse: s.goldCoarse });
        }
      }
      return result;
    }
    const before = allStock();
    const erosion = new ErosionState({ geology: g,
      hydrologyOptions: { channelThreshold: 1 },
      erosionOptions: { baseDepth: 0.1, lateralFraction: 0, maxBedrockDepthPerPeriod: 0 },
    });
    erosion.erodePeriod({ period: 1 });
    const sediment = erosion.getSediment().totals();
    assert.ok(sediment.bulkVolume > 0);
    verify(balanceChecks("M3", before, allStock(), sediment));
    const eventVolume = g.events.all().filter((e) => e.type === EVENT_TYPE.EROSION)
      .reduce((sum, e) => sum + e.removedBulkVolume, 0);
    assert.ok(Math.abs(eventVolume - sediment.bulkVolume) < 1e-12);
    const state = new SedimentationState({ erosionState: erosion });
    state.depositPeriod({ period: 1 });
    const t = state.getTransport().totals(), outside = zero();
    add(outside, t.remaining); add(outside, t.exported);
    verify(balanceChecks("M4", before, allStock(), outside));
    assert.ok(state.validate().ok, JSON.stringify(state.validate().issues));
    return { stored: allStock(), sediment, transport: t, events: g.events.all() };
  }
  assert.deepEqual(run(), run());
});

test("C1-battée — prélèvement réel, conservation et déterminisme", [], () => {
  function run() {
    const g = world(); deposit(g, 1, 1, 2);
    const before = stock(g);
    const service = new ProspectionService({ geology: g, seed: "m11b2" });
    const sample = service.extractSample({ cell: 0, volume: 0.02, sampleArea: 0.05 });
    const internal = service.samples.get(sample.id);
    verify(balanceChecks("sample", before, stock(g), internal));
    const stateBeforePan = stock(g);
    const pan = service.panSample(sample.id);
    assert.deepEqual(stock(g), stateBeforePan);
    const t = service.samples.totals();
    verify([
      check("panFine", t.recoveredGoldFine + t.lostGoldFine, internal.goldFine),
      check("panCoarse", t.recoveredGoldCoarse + t.lostGoldCoarse, internal.goldCoarse),
    ]);
    assert.ok(service.validate().ok, JSON.stringify(service.validate().issues));
    return { sample, pan, totals: t };
  }
  assert.deepEqual(run(), run());
});

// Independent binary oracle: sum the actual Float64 inputs as exact BigInts
// in units of 2^-1074, without reusing the production summation algorithm.
const bitsView = new DataView(new ArrayBuffer(8));
function binaryUnits(value) {
  bitsView.setFloat64(0, value);
  const bits = bitsView.getBigUint64(0);
  const exponent = Number((bits >> 52n) & 2047n);
  assert.notEqual(exponent, 2047);
  const mantissa = (bits & ((1n << 52n) - 1n)) | (exponent ? 1n << 52n : 0n);
  const units = mantissa << BigInt(exponent ? exponent - 1 : 0);
  return bits >> 63n ? -units : units;
}
function unitsNumber(units) {
  const sign = units < 0n ? -1 : 1;
  if (units < 0n) units = -units;
  if (!units) return 0;
  const shift = Math.max(0, units.toString(2).length - 53);
  let high = units >> BigInt(shift);
  if (shift) {
    const remainder = units - (high << BigInt(shift));
    const half = 1n << BigInt(shift - 1);
    if (remainder > half || (remainder === half && (high & 1n))) high++;
  }
  return sign * Number(high) * 2 ** (shift - 1074);
}
const c2Residuals = { volume: 0, sourceGold: 0, targetGold: 0, partitionGold: 0 };
function sourceLedger(volume = 1.6, fine = 1, coarse = 2) {
  const ledger = new GoldSourceLedger({ cellArea: 1 });
  ledger.addSource({ cell: 0, thickness: volume, goldFine: fine, goldCoarse: coarse });
  return ledger;
}
function exerciseSource(volumes, volume = 1.6, fine = 1, coarse = 2) {
  const ledger = sourceLedger(volume, fine, coarse);
  let consumed = 0n, creditedFine = 0, creditedCoarse = 0;
  const support = binaryUnits(volume);
  for (const input of volumes) {
    const before = ledger.get(0);
    const result = ledger.release(0, input);
    const after = ledger.get(0);
    consumed += binaryUnits(input);
    if (consumed > support) consumed = support;
    const actualUnits = binaryUnits(after.erodedVolume) + binaryUnits(after.erodedVolumeCompensation);
    const volumeError = Math.abs(unitsNumber(actualUnits - consumed));
    c2Residuals.volume = Math.max(c2Residuals.volume, volumeError);
    assert.ok(volumeError <= Math.max(1e-12, volume * Number.EPSILON * 4));
    assert.ok(actualUnits >= 0n && actualUnits <= support);
    for (const [remaining, released, output, initial] of [
      ["remainingFine", "releasedFine", "goldFine", fine],
      ["remainingCoarse", "releasedCoarse", "goldCoarse", coarse],
    ]) {
      assert.ok(Number.isFinite(after[remaining]) && after[remaining] >= 0);
      assert.ok(result[output] >= 0 && result[output] <= before[remaining]);
      assert.equal(result[output], before[remaining] - after[remaining]);
      assert.equal(after[released], initial - after[remaining]);
      const target = initial * Math.min(1, unitsNumber(consumed) / volume);
      const error = Math.abs(after[released] - target);
      c2Residuals.targetGold = Math.max(c2Residuals.targetGold, error);
      assert.ok(error <= 1e-9);
    }
    creditedFine += result.goldFine; creditedCoarse += result.goldCoarse;
    for (const [credit, remaining, initial] of [
      [creditedFine, after.remainingFine, fine], [creditedCoarse, after.remainingCoarse, coarse],
    ]) {
      const error = Math.abs(credit + remaining - initial);
      c2Residuals.sourceGold = Math.max(c2Residuals.sourceGold, error);
      assert.ok(error <= 1e-9);
    }
    assert.ok(ledger.validate().ok, JSON.stringify(ledger.validate().issues));
  }
  return ledger;
}

test("C2-seuils — tout volume positif et petits supports", [], () => {
  for (const volume of [1e-9, 0.0005, 0.001, 0.0011]) exerciseSource([volume]);
  for (const support of [0.00016, 0.001]) {
    const ledger = exerciseSource([support / 2, support / 2], support);
    assert.equal(ledger.get(0).remainingFine, 0);
    assert.equal(ledger.get(0).remainingCoarse, 0);
  }
  // Poor-source initialization remains unchanged; one small class can still
  // coexist with an admitted coarse source and must be conserved separately.
  assert.equal(sourceLedger(1, 5e-5, 5e-5).size, 0);
  exerciseSource([0.001, 0.01, 0.2], 1, 5e-5, 1);
});

test("C2-partitions — 1, 1000, 1600, 10000 et irrégulières", [], () => {
  for (const total of [0.8, 1.6]) {
    const single = exerciseSource([total]).get(0);
    for (const count of [1000, 1600, 10000]) {
      const partition = exerciseSource(Array(count).fill(total / count)).get(0);
      for (const key of ["remainingFine", "remainingCoarse", "releasedFine", "releasedCoarse"]) {
        const error = Math.abs(partition[key] - single[key]);
        c2Residuals.partitionGold = Math.max(c2Residuals.partitionGold, error);
        assert.ok(error < 1e-9);
      }
    }
    const weights = Array.from({ length: 500 }, (_, i) => 1 + (i * 73 % 257));
    const sum = weights.reduce((a, b) => a + b, 0);
    for (const values of [weights, weights.slice().reverse()]) {
      const partition = exerciseSource(values.map((w) => total * w / sum)).get(0);
      for (const key of ["releasedFine", "releasedCoarse"]) {
        const error = Math.abs(partition[key] - single[key]);
        c2Residuals.partitionGold = Math.max(c2Residuals.partitionGold, error);
        assert.ok(error < 1e-9);
      }
    }
  }
});

test("C2-épuisement — zéro, saturation et reliquat", [], () => {
  const ledger = sourceLedger(0.0005);
  const initial = ledger.snapshot();
  assert.deepEqual(ledger.release(0, 0), { goldFine: 0, goldCoarse: 0 });
  assert.deepEqual(ledger.snapshot(), initial);
  assert.deepEqual(ledger.release(99, 1), { goldFine: 0, goldCoarse: 0 });
  ledger.release(0, 0.0001);
  const before = ledger.get(0);
  const last = ledger.release(0, 100);
  assert.equal(last.goldFine, before.remainingFine);
  assert.equal(last.goldCoarse, before.remainingCoarse);
  const exhausted = ledger.snapshot();
  assert.equal(ledger.get(0).erodedVolume, 0.0005);
  assert.equal(ledger.get(0).erodedVolumeCompensation, 0);
  for (const v of [0, 1e-30, 100]) {
    assert.deepEqual(ledger.release(0, v), { goldFine: 0, goldCoarse: 0 });
    assert.deepEqual(ledger.snapshot(), exhausted);
  }
  const exact = exerciseSource([0.125, 0.375, 0.5], 1);
  assert.equal(exact.get(0).remainingFine, 0);
  assert.equal(exact.get(0).remainingCoarse, 0);
  const near = exerciseSource([1 - Number.EPSILON / 2], 1);
  assert.ok(near.get(0).remainingFine > 0, "ne pas épuiser le support prématurément");
});

test("C2-précision — compensation signée et instantanés", [], () => {
  const tinyDebit = exerciseSource([0.002], 1e15, 1000, 500);
  assert.equal(tinyDebit.get(0).remainingFine, 1000);
  assert.equal(tinyDebit.get(0).releasedFine, 0);
  exerciseSource([Number.MIN_VALUE, 1e-12], 1);
  const smallest = exerciseSource([Number.MIN_VALUE], Number.MIN_VALUE);
  assert.equal(smallest.get(0).remainingFine, 0);
  const largest = exerciseSource([Number.MAX_VALUE / 2, Number.MAX_VALUE / 2], Number.MAX_VALUE);
  assert.equal(largest.get(0).remainingCoarse, 0);

  const large = sourceLedger(2e16, 1000, 500);
  large.release(0, 1e16);
  const initialHigh = large.get(0).erodedVolume;
  for (let i = 0; i < 10000; i++) large.release(0, 0.01);
  const source = large.get(0);
  assert.equal(source.erodedVolume - initialHigh, 100);
  const error = unitsNumber(binaryUnits(source.erodedVolume) + binaryUnits(source.erodedVolumeCompensation)
    - binaryUnits(1e16) - binaryUnits(0.01) * 10000n);
  c2Residuals.volume = Math.max(c2Residuals.volume, Math.abs(error));
  assert.ok(Math.abs(error) < 1e-12);
  const signed = sourceLedger(2e16, 1000, 500);
  signed.release(0, 1e16); signed.release(0, 1.5);
  assert.ok(signed.get(0).erodedVolumeCompensation < 0);
  assert.ok(signed.validate().ok);
  const snapshot = JSON.parse(JSON.stringify(signed.snapshot()));
  const restored = new GoldSourceLedger({ cellArea: snapshot.cellArea });
  restored.sources.set(0, snapshot.sources[0]);
  for (const v of [0, 0.01, 0.25, 1]) {
    assert.deepEqual(signed.release(0, v), restored.release(0, v));
    assert.deepEqual(signed.snapshot(), restored.snapshot());
  }
  const old = sourceLedger();
  delete old.sources.get(0).erodedVolumeCompensation;
  assert.deepEqual(old.release(0, 0.8), sourceLedger().release(0, 0.8));
});

test("C2-entrées — rejets atomiques et valeurs finies", [], () => {
  const ledger = sourceLedger();
  const before = ledger.snapshot();
  for (const v of [-1, NaN, Infinity, -Infinity]) {
    assert.throws(() => ledger.release(0, v), RangeError);
    assert.deepEqual(ledger.snapshot(), before);
  }
  // Initialization now rejects underflow (N4). Still exercise release against
  // a deliberately corrupted historical source, without weakening its guard.
  const invalid = new GoldSourceLedger({ cellArea: 0.5 });
  invalid.addSource({ cell: 0, thickness: 1, goldFine: 1 });
  invalid.sources.get(0).initialVolume=0;
  const invalidBefore = invalid.snapshot();
  assert.throws(() => invalid.release(0, 1), RangeError);
  assert.deepEqual(invalid.snapshot(), invalidBefore);
});

test("C2-périodes — roche, sédiments, budgets et bilan global", [], () => {
  function run() {
    const g = world(), sediment = new SedimentLedger();
    const state = new SedimentationState({ geology: g, sediment,
      hydrologyOptions: { boundary: "closed" } });
    const gold = new GoldCycleState({ geology: g, sediment, sedimentationState: state,
      sources: [{ cell: 0, thickness: 0.01 / 16, goldFine: 1, goldCoarse: 2 }] });
    const initialTotals = g.totals(), initialSourceTotals = gold.sources.totals();
    let fine = 0, coarse = 0;
    for (const [i, v] of [0.0004, 0.0006, 0.0012, 0.0028].entries()) {
      const period = i + 1, before = gold.sources.get(0);
      const e = g.erodeBedrock(0, v / 16, { period });
      sediment.push(sedimentRecord(e.erosionEventId, { period,
        bulkVolume: e.removedBulkVolume, solidVolume: e.removedSolidVolume, mass: e.removedMass }));
      const released = gold.releaseSources({ period });
      const after = gold.sources.get(0);
      assert.equal(released.primaryFine, before.remainingFine - after.remainingFine);
      assert.equal(released.primaryCoarse, before.remainingCoarse - after.remainingCoarse);
      fine += released.primaryFine; coarse += released.primaryCoarse;
      const snapshot = gold.sources.snapshot();
      const again = gold.releaseSources({ period });
      assert.equal(again.primaryFine, 0); assert.equal(again.primaryCoarse, 0);
      assert.deepEqual(gold.sources.snapshot(), snapshot);
      assert.equal(sediment.totals().goldFine, fine);
      assert.equal(sediment.totals().goldCoarse, coarse);
      assert.equal(g.budgets.gold.sourceReleasedFine, fine);
      assert.equal(g.budgets.gold.sourceReleasedCoarse, coarse);
      state.depositPeriod({ period });
      const balance = computeConservationBalance({ geology: g, gold, transport: state.transport,
        initialTotals, initialSourceTotals });
      assert.ok(balance.ok, JSON.stringify(balance.issues));
      assert.ok(Math.abs(balance.balances.goldFine.residual) < 1e-9);
      assert.ok(Math.abs(balance.balances.goldCoarse.residual) < 1e-9);
      assert.ok(gold.validate().ok, JSON.stringify(gold.validate().issues));
    }
    assert.ok(Math.abs(gold.sources.get(0).releasedFine - 0.5) < 1e-9);
    return { source: gold.sources.snapshot(), stored: stock(g), packets: state.transport.snapshot() };
  }
  assert.deepEqual(run(), run());
});

// M11D-2: exact binary oracle, independent of the production grid/TwoSum.
const c3Residuals = { stock: 0, reported: 0 };
function concentrationCase({ baseFine = 1, baseCoarse = 1, fine = 0.01,
  coarse = 0.02, donors = 1, repeats = 1, weight = 1, options = {} } = {}) {
  const g = world();
  deposit(g, 1, baseFine, baseCoarse);
  for (let i = 0; i < donors; i++) deposit(g, 0.01, fine, coarse);
  const gold = new GoldCycleState({ geology: g });
  const initial = g.strata.column(0);
  const sum = (rows, key) => rows.reduce((a, r) => a + binaryUnits(r[key]), 0n);
  const geometry = (rows) => rows.map(({ thickness, porosity, litho }) =>
    ({ thickness, porosity, litho }));
  let pending = null, transfer = { goldFine: 0n, goldCoarse: 0n };
  const adjust = g.adjustGold.bind(g);
  g.adjustGold = (cell, eventId, df, dc) => {
    const before = g.strata.column(cell).find((r) => r.eventId === eventId);
    const after = adjust(cell, eventId, df, dc);
    if (df < 0 || dc < 0) {
      assert.equal(pending, null);
      pending = { goldFine: binaryUnits(before.goldFine) - binaryUnits(after.goldFine),
        goldCoarse: binaryUnits(before.goldCoarse) - binaryUnits(after.goldCoarse) };
      assert.equal(pending.goldFine, binaryUnits(-df));
      assert.equal(pending.goldCoarse, binaryUnits(-dc));
      for (const [key, fraction] of [["goldFine", options.fineTransferFraction ?? 0.25],
        ["goldCoarse", options.coarseTransferFraction ?? 0.6]]) {
        const demand = Math.min(before[key], before[key] * fraction * weight);
        assert.ok(pending[key] >= 0n && pending[key] <= binaryUnits(demand));
      }
    } else {
      assert.ok(pending);
      for (const key of ["goldFine", "goldCoarse"]) {
        assert.equal(binaryUnits(after[key]) - binaryUnits(before[key]), pending[key]);
        transfer[key] += pending[key];
      }
      pending = null;
    }
    assert.ok(after.goldFine >= 0 && Number.isFinite(after.goldFine));
    assert.ok(after.goldCoarse >= 0 && Number.isFinite(after.goldCoarse));
    return after;
  };
  let totalFine = 0, totalCoarse = 0;
  const outputs = [];
  for (let period = 0; period < repeats; period++) {
    const before = g.strata.column(0);
    transfer = { goldFine: 0n, goldCoarse: 0n };
    const r = gold.applyTrapConcentration({ period, traps: [{ cell: 0, weight }], options });
    const after = g.strata.column(0);
    assert.equal(pending, null);
    assert.deepEqual(geometry(after), geometry(before));
    for (const [key, field] of [["goldFine", "movedFine"], ["goldCoarse", "movedCoarse"]]) {
      const residual = sum(after, key) - sum(before, key);
      c3Residuals.stock = Math.max(c3Residuals.stock, Math.abs(unitsNumber(residual)));
      assert.equal(residual, 0n, `bilan exact local ${key}`);
      assert.equal(sum(after, key), sum(initial, key), `bilan exact cumulé ${key}`);
      const error = Math.abs(unitsNumber(binaryUnits(r[field]) - transfer[key]));
      c3Residuals.reported = Math.max(c3Residuals.reported, error);
      // Summaries remain Number sums, bounded here by their rounding scale.
      assert.ok(error <= Number.EPSILON * Math.max(1, r[field]) * donors);
    }
    if (r.movedFine > 0 || r.movedCoarse > 0) {
      const event = g.events.get(r.eventId);
      assert.equal(event.movedFine, r.movedFine);
      assert.equal(event.movedCoarse, r.movedCoarse);
      assert.deepEqual(event.cells, [0]);
    } else { assert.equal(r.eventId, null); assert.deepEqual(r.cells, []); }
    totalFine += r.movedFine; totalCoarse += r.movedCoarse;
    assert.equal(gold.concentrated.fine, totalFine);
    assert.equal(gold.concentrated.coarse, totalCoarse);
    outputs.push(r);
  }
  return { rows: g.strata.column(0), outputs, initial };
}

test("C3-minimal — petits crédits impossibles", [], () => {
  const r = concentrationCase({ baseFine: 2 ** 44, baseCoarse: 2 ** 44,
    fine: 1 / 1024, coarse: 1 / 1024 });
  assert.deepEqual(r.rows, r.initial);
  assert.equal(r.outputs[0].movedFine, 0);
  assert.equal(r.outputs[0].movedCoarse, 0);
});
test("C3-inverse — petit receveur et grands donneurs", [], () => {
  const r = concentrationCase({ fine: 2 ** 44, coarse: 2 ** 44, weight: 0.05 });
  assert.ok(r.outputs[0].movedFine > 0 && r.outputs[0].movedCoarse > 0);
});
test("C3-classes — fin et grossier indépendants", [], () => {
  for (const values of [{ fine: 1, coarse: 0 }, { fine: 0, coarse: 1 }]) {
    const r = concentrationCase({ baseFine: 0, baseCoarse: 0, ...values });
    assert.ok(values.fine ? r.outputs[0].movedFine > 0 : r.outputs[0].movedCoarse > 0);
  }
  const r = concentrationCase({ baseFine: 2 ** 44, baseCoarse: 0,
    fine: 1 / 1024, coarse: 1 });
  assert.equal(r.outputs[0].movedFine, 0);
  assert.ok(r.outputs[0].movedCoarse > 0);
});
test("C3-nombreux — dix mille petites strates", [], () => {
  concentrationCase({ baseFine: 1e9, baseCoarse: 1e9, donors: 10000 });
});
test("C3-répétitions — bilans locaux et cumulés", [], () => {
  concentrationCase({ baseFine: 1e9, baseCoarse: 1e9, donors: 1000, repeats: 25 });
});
test("C3-précision — binades, extrêmes et mouvement sous seuil", [], () => {
  for (const base of [0, Number.MIN_VALUE, 1, 2 ** 44, 1e100, Number.MAX_VALUE]) {
    for (const fine of [0.00044, 0.01, 1, 2 ** 44, 1e100]) {
      concentrationCase({ baseFine: base, baseCoarse: base, fine, coarse: fine });
    }
  }
  // Seeded arithmetic sweep over widely separated binades, with no production PRNG.
  let seed = 314159;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32; };
  for (let i = 0; i < 100; i++) {
    const value = () => (1 + random()) * 2 ** Math.floor(random() * 800 - 400);
    concentrationCase({ baseFine: value(), baseCoarse: value(),
      fine: value(), coarse: value(), weight: 0.05 + random() * 0.95 });
  }
  // The requested amount exceeds the existing selection threshold; its
  // conservative quantization falls below it and must still have an event.
  const r = concentrationCase({ baseFine: 2 ** 38, fine: 0.00044, coarse: 0 });
  assert.ok(r.outputs[0].movedFine > 0 && r.outputs[0].movedFine < 0.0001);
  const edge = concentrationCase({ baseFine: 2 - 2 ** -52, fine: 1, coarse: 0 });
  assert.equal(edge.outputs[0].movedFine, 0, "binade incompatible: ne rien écrire");
});
test("C3-global — plusieurs cellules et témoins", [], () => {
  const g = new GeologyState({ size: 2, cellMeters: 4, bedrockTop: [1000,1000,1000,1000] });
  for (let cell = 0; cell < 4; cell++) {
    for (const [thickness, f] of [[1, cell === 0 ? 2 ** 44 : 1],
      [0.01, cell === 0 ? 1 / 1024 : 2 ** 44]]) {
      g.addDeposit(cell, { period: 0, process: PROCESS.CHANNEL, litho: LITHO.GRAVEL,
        thickness, porosity: 0.3, goldFine: f, goldCoarse: f });
    }
  }
  const read = () => Array.from({ length: 4 }, (_, c) => g.strata.column(c));
  const sum = (columns, key) => columns.flat().reduce((s, r) => s + binaryUnits(r[key]), 0n);
  const before = read();
  concentrateGoldInTraps({ geology: g, traps: [{cell: 0, weight: 1}, {cell: 1, weight: 0.05}], period: 0 });
  const after = read();
  for (const key of ["goldFine", "goldCoarse"]) assert.equal(sum(after,key), sum(before,key));
  assert.deepEqual(after.slice(2), before.slice(2));
});
test("C3-déterminisme — transactions répétables", [], () => {
  const config = { baseFine: 1e9, baseCoarse: 2e9, donors: 100, repeats: 10 };
  assert.deepEqual(concentrationCase(config), concentrationCase(config));
});

// M11F-2: journal oracle sums represented inputs exactly, independently of Number totals.
function c5Fixture(sources = [{cell:0, thickness:1, goldFine:0.001, goldCoarse:0.0008}]) {
  const g = new GeologyState({size:2, cellMeters:4, bedrockTop:[1000,990,980,970]});
  const sediment = new SedimentLedger();
  const gold = new GoldCycleState({geology:g, sediment, sources});
  function push(cell=0, volume=1, extra={}) {
    const event = g.events.add({type:EVENT_TYPE.UNCONFORMITY, period:0, cell});
    sediment.push(sedimentRecord(event.id, {cell, bulkVolume:volume,
      solidVolume:volume, mass:volume*2700, ...extra}));
  }
  return {g,sediment,gold,push};
}
function c5Release(f, options={}) {
  const {g,sediment,gold}=f, start=gold.processedSedimentCount;
  const before=new Map([...gold.sources.sources].map(([c,s])=>[c,{...s}]));
  const credits=Array.from({length:sediment.length},(_,i)=>sediment.record(i));
  const eventStart=g.events.length;
  const result=gold.releaseSources(options);
  const events=g.events.all().slice(eventStart).filter(e=>e.type===EVENT_TYPE.GOLD_RELEASE);
  const expected=[];
  for(let i=start;i<sediment.length;i++) {
    const r=sediment.record(i);
    if(r.origin!==MATERIAL.BEDROCK)continue;
    const fine=binaryUnits(r.goldFine)-binaryUnits(credits[i].goldFine);
    const coarse=binaryUnits(r.goldCoarse)-binaryUnits(credits[i].goldCoarse);
    if(fine>0n||coarse>0n)expected.push({i,r,fine,coarse});
  }
  assert.equal(events.length,expected.length?1:0);
  const details=events.flatMap(e=>e.contributions);
  assert.equal(details.length,expected.length);
  for(let j=0;j<details.length;j++) {
    const d=details[j], e=expected[j];
    assert.deepEqual([d.sedimentIndex,d.eventId,d.cell,d.period],
      [e.i,e.r.eventId,e.r.cell,e.r.period]);
    assert.equal(binaryUnits(d.goldFine),e.fine);
    assert.equal(binaryUnits(d.goldCoarse),e.coarse);
  }
  for(const [cell,b] of before)for(const [stock,field] of
    [['remainingFine','goldFine'],['remainingCoarse','goldCoarse']]) {
    const debit=binaryUnits(b[stock])-binaryUnits(gold.sources.get(cell)[stock]);
    const credited=expected.filter(e=>e.r.cell===cell)
      .reduce((sum,e)=>sum+(field==='goldFine'?e.fine:e.coarse),0n);
    assert.equal(debit,credited,'débit source = crédit = contributions exactes');
  }
  return {result,events};
}
test('C5-zéro — ni transfert ni événement',[],()=>{
  const f=c5Fixture();f.push(0,0);c5Release(f);c5Release(f);
});
test('C5-frontières — sous, égal et au-dessus du seuil',[],()=>{
  for(const amount of [0.00005,0.0001,0.0002]) {
    const f=c5Fixture([{cell:0,thickness:1,goldFine:amount*2,goldCoarse:0.001}]);
    f.push(0,8);const {events}=c5Release(f);assert.equal(events[0].releasedFine,amount);
  }
});
test('C5-classes — fin et grossier indépendants',[],()=>{
  for(const field of ['goldFine','goldCoarse']) {
    const f=c5Fixture([{cell:0,thickness:1,goldFine:0,goldCoarse:0,[field]:0.001}]);
    f.push();const {events}=c5Release(f);
    assert.ok(events[0].contributions[0][field]>0);
    assert.equal(events[0].contributions[0][field==='goldFine'?'goldCoarse':'goldFine'],0);
  }
});
test('C5-subnormal — contribution minimale conservée',[],()=>{
  const f=c5Fixture([{cell:0,thickness:1,goldFine:Number.MIN_VALUE,goldCoarse:0.001}]);
  for(let i=0;i<16;i++){f.push();c5Release(f);}
  const details=f.g.events.all().filter(e=>e.type===EVENT_TYPE.GOLD_RELEASE).flatMap(e=>e.contributions);
  assert.equal(details.reduce((n,d)=>n+binaryUnits(d.goldFine),0n),binaryUnits(Number.MIN_VALUE));
});
test('C5-magnitudes — petite contribution visible malgré total arrondi',[],()=>{
  const f=c5Fixture([{cell:0,thickness:1,goldFine:1e20,goldCoarse:0},
    {cell:1,thickness:1,goldFine:0.001,goldCoarse:0}]);
  f.push(0,16);f.push(1,1);const {events}=c5Release(f);
  assert.equal(events[0].releasedFine,1e20);
  assert.ok(events[0].contributions[1].goldFine>0);
  assert.deepEqual(events[0].cells,[0,1]);
});
test('C5-fractionnement — appels et périodes sans doublon',[],()=>{
  for(const count of [16,1000]) {
    const f=c5Fixture();
    for(let i=0;i<count;i++){f.push(0,16/count);c5Release(f,{period:i});}
    const n=f.g.events.length;c5Release(f,{period:count});assert.equal(f.g.events.length,n);
    assert.equal(f.gold.processedSedimentCount,count);
    assert.equal(f.gold.sources.get(0).remainingFine,0);
  }
});
test('C5-regroupement — contributions nombreuses dans un appel',[],()=>{
  const f=c5Fixture();for(let i=0;i<100;i++)f.push(0,0.125);
  const {events}=c5Release(f);assert.equal(events.length,1);
  assert.equal(events[0].contributions.length,100);
  assert.deepEqual(events[0].contributions.map(d=>d.sedimentIndex),Array.from({length:100},(_,i)=>i));
});
test('C5-provenances — primaire et remanié séparés',[],()=>{
  const f=c5Fixture();f.push(0,1);
  f.push(1,1,{origin:MATERIAL.SEDIMENT,goldFine:0.1,goldCoarse:0.2});
  const {events}=c5Release(f);assert.deepEqual(events[0].cells,[0]);
  const rework=f.g.events.all().find(e=>e.type===EVENT_TYPE.GOLD_REWORKING);
  assert.deepEqual(rework.cells,[1]);
});
test('C5-compensation — volume accumulé sans or débité',[],()=>{
  const f=c5Fixture([{cell:0,thickness:2e16/16,goldFine:1000,goldCoarse:500}]);
  f.push(0,1e16);c5Release(f);f.push(0,0.01);
  const {events}=c5Release(f);assert.equal(events.length,0);
  assert.equal(f.gold.sources.get(0).erodedVolumeCompensation,0.01);
});
test('C5-erreurs — rollback avant/après append et second événement',[],()=>{
  for(const after of [false,true])for(const type of [EVENT_TYPE.GOLD_RELEASE,EVENT_TYPE.GOLD_REWORKING]) {
    const f=c5Fixture();f.push();f.push(1,1,{origin:MATERIAL.SEDIMENT,goldFine:0.1});
    const snapshot=()=>({sources:f.gold.sources.snapshot(),sediment:f.sediment.snapshot(),
      gold:f.gold.snapshot(),budget:structuredClone(f.g.budgets),events:f.g.events.all(),next:f.g.events.nextId});
    const before=snapshot(),add=f.g.events.add;
    f.g.events.add=function(e){if(e.type===type){if(after)add.call(this,e);throw new Error('injected');}
      return add.call(this,e);};
    assert.throws(()=>f.gold.releaseSources(),/injected/);
    f.g.events.add=add;assert.deepEqual(snapshot(),before);
    c5Release(f);const n=f.g.events.length;c5Release(f);assert.equal(f.g.events.length,n);
  }
});
function c5Context(subnormal=false) {
  const geology=new GeologyState({size:2,cellMeters:4,bedrockTop:[1000,990,980,970]});
  const hydrology=new HydrologyState({geology,boundary:'closed',channelThreshold:1});
  const erosion=new ErosionState({geology,hydrologyState:hydrology,
    erosionOptions:{baseDepth:1,maxDepthPerPeriod:1/16,maxBedrockDepthPerPeriod:1/16,
      lateralFraction:0,referenceDischarge:16}});
  const sediment=erosion.sediment,sedimentation=new SedimentationState({erosionState:erosion});
  const gold=new GoldCycleState({geology,erosionState:erosion,sedimentationState:sedimentation,
    sources:[{cell:0,thickness:1,goldFine:subnormal?Number.MIN_VALUE:0.001,goldCoarse:0.0008}]});
  const geomorphology=new GeomorphologyState({geology,hydrology});
  erosion.erodePeriod({period:0});
  return createCheckpointContext({geology,hydrology,erosion,sediment,sedimentation,gold,geomorphology},
    {phase:'afterM3',period:0});
}
test('C5-checkpoints — détails, continuation et erreur',[],async()=>{
  for(const subnormal of [false,true])for(const phase of ['afterM3','afterM6','afterIngestion','afterM4']) {
    const c=c5Context(subnormal);while(c.phase!==phase)advanceCheckpoint(c);
    const restored=await restoreCheckpoint(await serializeCheckpoint(captureCheckpoint(c)));
    assert.deepEqual(captureCheckpoint(c),captureCheckpoint(restored));
    for(let i=0;i<33;i++){advanceCheckpoint(c);advanceCheckpoint(restored);}
    assert.deepEqual(captureCheckpoint(c),captureCheckpoint(restored));
    const releases=restored.state.geology.events.all().filter(e=>e.type===EVENT_TYPE.GOLD_RELEASE);
    assert.ok(releases.length>0);assert.ok(releases.every(e=>e.contributions.length>0));
    for(const [field,stock] of [['goldFine','remainingFine'],['goldCoarse','remainingCoarse']]) {
      const initial=field==='goldFine'?(subnormal?Number.MIN_VALUE:0.001):0.0008;
      const represented=releases.flatMap(e=>e.contributions).reduce((sum,d)=>sum+binaryUnits(d[field]),0n);
      assert.equal(represented,binaryUnits(initial)-binaryUnits(restored.state.gold.sources.get(0)[stock]));
      const sedimentGold=Array.from({length:restored.state.sediment.length},(_,i)=>restored.state.sediment.record(i)[field])
        .reduce((sum,n)=>sum+binaryUnits(n),0n);
      assert.equal(represented,sedimentGold);
    }
  }
  // Additive compatibility: historical events without details remain readable;
  // continuing must not replay them or invent their missing provenance.
  const legacy=c5Context();advanceCheckpoint(legacy);
  for(const e of legacy.state.geology.events.events)
    if(e.type===EVENT_TYPE.GOLD_RELEASE)delete e.contributions;
  const old=captureCheckpoint(legacy);
  const compatible=await restoreCheckpoint(await serializeCheckpoint(old));
  const oldIds=compatible.state.geology.events.all().filter(e=>e.type===EVENT_TYPE.GOLD_RELEASE).map(e=>e.id);
  for(let i=0;i<4;i++)advanceCheckpoint(compatible);
  for(const id of oldIds)assert.equal(compatible.state.geology.events.get(id).contributions,undefined);
  assert.equal(compatible.state.geology.events.all().filter(e=>oldIds.includes(e.id)).length,oldIds.length);
  const c=c5Context(),saved=await serializeCheckpoint(captureCheckpoint(c));
  c.state.geology.events.add=()=>{throw new Error('injected');};
  assert.throws(()=>advanceCheckpoint(c),/injected/);assert.throws(()=>captureCheckpoint(c));
  const restored=await restoreCheckpoint(saved);advanceCheckpoint(restored);
  assert.equal(restored.state.geology.events.all().filter(e=>e.type===EVENT_TYPE.GOLD_RELEASE).length,1);
});
test('C5-déterminisme — événements, identifiants et contributions',[],()=>{
  function run(){const f=c5Fixture();for(let i=0;i<16;i++){f.push();c5Release(f);}
    return {events:f.g.events.all(),gold:f.gold.snapshot()};}
  assert.deepEqual(run(),run());
});

// M11G-2: validation-only regressions. Existing mutation behavior is deliberately
// left unchanged: invalid states must be reported, never normalized by validation.
const invalidNumbers = [NaN, Infinity, -Infinity, -Number.MIN_VALUE];
function numericRecord(extra={}) {
  return sedimentRecord(0,{origin:MATERIAL.SEDIMENT,...extra});
}
function packetRecord(extra={}) {
  return {...numericRecord(),sourceEventId:0,sourceCell:0,sourcePeriod:0,...extra};
}
function fiveUnits(record) {
  return Object.fromEntries(METRICS.map(k=>[k,binaryUnits(record[k])]));
}
function physicalUnits(c) {
  const s=c.state, total=Object.fromEntries(METRICS.map(k=>[k,0n]));
  const add=r=>{for(const k of METRICS)total[k]+=binaryUnits(r[k]);};
  for(let cell=0;cell<s.geology.cellCount;cell++)for(const r of s.geology.strata.column(cell)) {
    const bulkVolume=r.thickness*s.geology.cellArea,solidVolume=bulkVolume*(1-r.porosity);
    add({bulkVolume,solidVolume,mass:solidVolume*(MATERIAL_PROPERTIES[r.litho]?.grainDensity??0),
      goldFine:r.goldFine,goldCoarse:r.goldCoarse});
  }
  for(const p of s.sedimentation.transport.packets){add(p.remaining);add(p.exported);}
  for(let i=s.sedimentation.processedCount;i<s.sediment.length;i++)add(s.sediment.record(i));
  for(const r of s.gold.sources.sources.values()) {
    total.goldFine+=binaryUnits(r.remainingFine);total.goldCoarse+=binaryUnits(r.remainingCoarse);
  }
  return total;
}
test('N1-stocks — non-finis et négatifs strictement signalés',[],()=>{
  for(const value of invalidNumbers)for(const field of ['thickness','porosity','goldFine','goldCoarse']) {
    const g=world();deposit(g,1,1,2);
    const storedValue=field==='porosity' && value===-Number.MIN_VALUE ? -Math.fround(1e-6) : value;
    g.strata[field][g.strata.top[0]]=storedValue;
    assert.equal(g.strata.validate().ok,false,field);
    assert.equal(g.validate().ok,false,field);
    assert.ok(Object.is(g.strata[field][g.strata.top[0]],storedValue),'validation sans réparation');
  }
  for(const value of invalidNumbers)for(const field of METRICS) {
    const sediment=new SedimentLedger();sediment.push(numericRecord());sediment[field][0]=value;
    assert.equal(sediment.validate().ok,false,field);
    const transport=new SedimentTransportLedger();transport.push(packetRecord());
    transport.get(0).remaining[field]=value;assert.equal(transport.validate().ok,false,field);
  }
  for(const value of invalidNumbers) {
    const g=world();g.surface[0]=value;
    // Negative altitude is valid; NaN and infinities are not.
    if(!Number.isFinite(value))assert.equal(g.validate().ok,false);
    const sources=new GoldSourceLedger();sources.addSource({cell:0,goldFine:1});
    sources.sources.get(0).remainingFine=value;assert.equal(sources.validate().ok,false);
  }
});
test('N1-agrégats — éléments finis et sommes infinies',[],()=>{
  for(const field of ['goldFine','goldCoarse']) {
    const g=world();for(let i=0;i<2;i++) {
      const r=g.addDeposit(0,{period:0,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,thickness:1,porosity:0});
      // Deliberately corrupt storage: public mutation now rejects this overflow.
      g.strata[field][g.strata.top[0]]=Number.MAX_VALUE;
    }
    assert.equal(g.strata.column(0).every(r=>Number.isFinite(r[field])),true);
    assert.equal(g.strata.validate().ok,false);assert.equal(g.validate().ok,false);
  }
  const g=world();deposit(g,1,0,0);g.strata.thickness[g.strata.top[0]]=Number.MAX_VALUE;assert.equal(g.validate().ok,false);
  const massOverflow=world(),density=MATERIAL_PROPERTIES[LITHO.GRAVEL].grainDensity;
  for(let i=0;i<2;i++)massOverflow.addDeposit(0,{period:0,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,
    thickness:Number.MAX_VALUE/(16*density)*0.75,porosity:0});
  assert.ok(Number.isFinite(massOverflow.totals().solidVolume));
  assert.equal(massOverflow.strata.validate().totals.mass,Infinity);
  assert.equal(massOverflow.validate().ok,false);
  // Exercise each of the five metrics, not only gold.
  for(const field of METRICS) {
    const metrics={...numericRecord(),[field]:Number.MAX_VALUE};
    if(field==='solidVolume')metrics.bulkVolume=Number.MAX_VALUE;
    const sediment=new SedimentLedger(),transport=new SedimentTransportLedger();
    for(let i=0;i<2;i++) {sediment.push(metrics);transport.push(packetRecord(metrics));}
    assert.equal(sediment.validate().ok,false,field);assert.equal(transport.validate().ok,false,field);
    const expected=2n*binaryUnits(Number.MAX_VALUE);
    assert.ok(expected>binaryUnits(Number.MAX_VALUE),'oracle exact : somme hors domaine Number');
  }
  const sources=new GoldSourceLedger({cellArea:1});
  for(let cell=0;cell<2;cell++)sources.addSource({cell,thickness:1,goldFine:Number.MAX_VALUE});
  assert.equal(sources.validate().ok,false);
  const f=c5Fixture([{cell:0,thickness:1,goldFine:Number.MAX_VALUE},
    {cell:1,thickness:1,goldFine:Number.MAX_VALUE}]);
  assert.equal(f.gold.validate().ok,false);
});
test('N1-budgets — tous les groupes et cumuls M6',[],()=>{
  const example=world();
  for(const [group,fields]of Object.entries(example.budgets))for(const key of Object.keys(fields)) {
    for(const value of invalidNumbers) {
      const g=world();g.budgets[group][key]=value;assert.equal(g.validate().ok,false,`${group}.${key}`);
    }
  }
  for(const key of ['initialAlluvial','primary','reworked','concentrated'])for(const value of invalidNumbers) {
    const f=c5Fixture();f.gold[key].fine=value;assert.equal(f.gold.validate().ok,false,key);
  }
});
test('N1-valides — sous-normaux, zéro signé et compensation C2',[],()=>{
  const values=Object.fromEntries(METRICS.map(k=>[k,Number.MIN_VALUE]));
  const sediment=new SedimentLedger();sediment.push(numericRecord(values));
  const transport=new SedimentTransportLedger();transport.push(packetRecord(values));
  const before=fiveUnits(sediment.record(0));
  assert.equal(sediment.validate().ok,true);assert.equal(transport.validate().ok,true);
  assert.deepEqual(fiveUnits(sediment.record(0)),before);
  assert.deepEqual(fiveUnits(transport.get(0).remaining),before);
  const g=world();g.addDeposit(0,{period:0,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,
    thickness:Number.MIN_VALUE,porosity:0,goldFine:Number.MIN_VALUE,goldCoarse:Number.MIN_VALUE});
  const snapshot=structuredClone(g);assert.equal(g.validate().ok,true);assert.deepEqual(structuredClone(g),snapshot);
  const sources=new GoldSourceLedger({cellArea:16});sources.addSource({cell:0,thickness:2e16/16,goldFine:1000,goldCoarse:500});
  sources.release(0,1e16);sources.release(0,0.01);sources.release(0,1.5);
  assert.ok(sources.get(0).erodedVolumeCompensation<0);assert.equal(sources.validate().ok,true);
  const zero=world();zero.budgets.gold.depositedFine=-0;assert.equal(zero.validate().ok,true);
});
test('N2-champs — non-finis et débits/poids négatifs',[],()=>{
  for(const field of ['surface','filled','discharge','flowWeights','accum'])for(const value of invalidNumbers) {
    const h=computeHydrology({size:2,surface:[4,3,2,1]});h[field][0]=value;
    if(value<0 && Number.isFinite(value) && ['surface','filled'].includes(field))continue;
    assert.equal(validateHydrology(h).ok,false,field);
    assert.ok(Object.is(h[field][0],value));
  }
});
test('N2-tableaux — types et longueurs incohérents',[],()=>{
  const fields=['surface','filled','down','flowWeights','accum','discharge','basinId',
    'depressionId','depressionMask','flowDirs','sinkMask','outlets','sinks'];
  for(const field of fields)for(const wrongType of [false,true]) {
    const h=computeHydrology({size:2,surface:[4,3,2,1]});
    h[field]=wrongType?Array.from(h[field]):new h[field].constructor(0);
    // Empty terminal lists can be valid, but their storage type must be correct.
    if(!wrongType && ['outlets','sinks'].includes(field))continue;
    assert.equal(validateHydrology(h).ok,false,field);
  }
  const h=computeHydrology({size:2,surface:[4,3,2,1]});h.network.mask=new Uint8Array(1);
  assert.equal(validateHydrology(h).ok,false);
});
test('N2-calcul — conversions et résultats dérivés non finis',[],()=>{
  for(const value of [NaN,Infinity,-Infinity,1e40,-1e40]) {
    assert.throws(()=>computeHydrology({size:1,surface:[value]}),RangeError);
  }
  assert.throws(()=>computeHydrology({size:1,surface:[0],cellMeters:4,runoff:Number.MAX_VALUE}),RangeError);
  assert.throws(()=>computeHydrology({size:1,surface:[0],cellMeters:1e200}),RangeError);
  assert.throws(()=>computeHydrology({size:1,surface:[0],cellMeters:Number.MIN_VALUE}),RangeError);
  assert.throws(()=>computeHydrology({size:5,surface:new Float64Array(25),epsilon:Number.MAX_VALUE}),RangeError);
  assert.throws(()=>computeHydrology({size:2,surface:[4,3,2,1],boundary:'closed',flowExponent:Number.MAX_VALUE}),/poids hydrologique/);
  const high=new Float64Array(9);high[4]=4;
  assert.throws(()=>computeHydrology({size:3,surface:high,flowExponent:511.75}),/somme des poids/);
  for(const value of [0,-0,Number.MIN_VALUE]) {
    const h=computeHydrology({size:1,surface:[-1],runoff:value});assert.equal(validateHydrology(h).ok,true);
    assert.equal(h.runoff,value);assert.equal(h.discharge[0],value);
  }
});
test('N2-résumés — bilans et métriques non finis',[],()=>{
  for(const group of ['balance','metrics','network'])for(const value of [NaN,Infinity,-Infinity]) {
    const h=computeHydrology({size:2,surface:[4,3,2,1]});
    h[group][group==='balance'?'residual':group==='metrics'?'meanElevation':'discharge']=value;
    assert.equal(validateHydrology(h).ok,false,group);
  }
});
// Corrupt a detached capture, then recompute the checksum: restoration must
// reject semantic corruption, independently of the binary integrity mechanism.
function patchNumber(capture,at,value) {
  let offset=0;
  for(const chunk of capture.chunks) {
    if(at>=offset && at+8<=offset+chunk.length) {
      new DataView(chunk.buffer,chunk.byteOffset,chunk.byteLength).setFloat64(at-offset,value,true);return;
    }
    offset+=chunk.length;
  }
  throw Error('adresse absente');
}
function capturedArray(capture,ownerType,key) {
  const owner=capture.metadata.nodes.find(n=>n.type===ownerType);
  return capture.metadata.nodes[owner.props.find(([k])=>k===key)[1].ref];
}
test('N1-checkpoint — capture refusée et restauration transactionnelle',[],async()=>{
  for(const field of ['thickness','goldFine','goldCoarse'])for(const value of invalidNumbers) {
    const c=c5Context();
    c.state.geology.addDeposit(0,{period:0,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,
      thickness:1,porosity:0,goldFine:0,goldCoarse:0});
    const valid=captureCheckpoint(c),before=physicalUnits(c),live={current:c};
    const node=capturedArray(valid,'StrataStore',field);
    patchNumber(valid,node.offset+c.state.geology.strata.top[0]*8,value);
    const bytes=await serializeCheckpoint(valid);
    await assert.rejects(()=>restoreCheckpointInto(live,bytes),e=>e.code==='InvalidNumericState');
    assert.equal(live.current,c);assert.deepEqual(physicalUnits(c),before);
    c.state.geology.strata[field][c.state.geology.strata.top[0]]=value;
    assert.throws(()=>captureCheckpoint(c));
  }
  for(const value of invalidNumbers) {
    const c=c5Context(),saved=captureCheckpoint(c),holder={current:c},before=physicalUnits(c);
    const budgets=capturedArray(saved,'GeologyState','budgets');
    const gold=saved.metadata.nodes[budgets.props.find(([k])=>k==='gold')[1].ref];
    patchNumber(saved,gold.props.find(([k])=>k==='depositedFine')[1].number,value);
    const bytes=await serializeCheckpoint(saved);
    await assert.rejects(()=>restoreCheckpointInto(holder,bytes),e=>e.code==='InvalidNumericState');
    assert.equal(holder.current,c);assert.deepEqual(physicalUnits(c),before);
    c.state.geology.budgets.gold.depositedFine=value;assert.throws(()=>captureCheckpoint(c));
  }
  const c=c5Context();c.state.gold.addSource({cell:1,thickness:1,goldFine:0.001});
  const saved=captureCheckpoint(c),map=capturedArray(saved,'GoldSourceLedger','sources');
  for(const [,ref] of map.entries) {
    const source=saved.metadata.nodes[ref.ref];
    for(const key of ['initialFine','remainingFine'])patchNumber(saved,source.props.find(([k])=>k===key)[1].number,Number.MAX_VALUE);
  }
  const holder={current:c},before=physicalUnits(c),bytes=await serializeCheckpoint(saved);
  await assert.rejects(()=>restoreCheckpointInto(holder,bytes),e=>e.code==='ConservationMismatch');
  assert.equal(holder.current,c);assert.deepEqual(physicalUnits(c),before);
});
test('N2-checkpoint — NaN/Infinity hydrologiques refusés sans mutation',[],async()=>{
  for(const field of ['filled','discharge','flowWeights'])for(const value of [NaN,Infinity,-Infinity]) {
    const c=c5Context(),before=physicalUnits(c),capture=captureCheckpoint(c);
    const hydro=capture.metadata.nodes.find(n=>n.type==='HydrologyState');
    const current=capture.metadata.nodes[hydro.props.find(([k])=>k==='current')[1].ref];
    const node=capture.metadata.nodes[current.props.find(([k])=>k===field)[1].ref];
    patchNumber(capture,node.offset,value);
    const holder={current:c},bytes=await serializeCheckpoint(capture);await assert.rejects(()=>restoreCheckpointInto(holder,bytes),e=>e.code==='MissingDependency');
    assert.equal(holder.current,c);assert.deepEqual(physicalUnits(c),before);
    c.state.hydrology.current[field][0]=value;assert.throws(()=>captureCheckpoint(c));
  }
  // Aggregate overflow with finite individual sources must also be refused.
  const c=c5Context();for(let cell=0;cell<2;cell++)c.state.gold.addSource({cell,thickness:1,goldFine:Number.MAX_VALUE});
  assert.throws(()=>captureCheckpoint(c));
});
test('N1-reprise — cinq métriques subnormales inchangées',[],async()=>{
  const c=c5Context(true),values=Object.fromEntries(METRICS.map(k=>[k,Number.MIN_VALUE]));
  const event=c.state.geology.events.add({type:EVENT_TYPE.UNCONFORMITY,period:0,cell:0});
  const tinyIndex=c.state.sediment.length;
  c.state.sediment.push(numericRecord({...values,eventId:event.id}));
  // Explicit external input for this fixture, as in the checkpoint suite.
  c.state.gold.initialAlluvial.fine+=Number.MIN_VALUE;
  c.state.gold.initialAlluvial.coarse+=Number.MIN_VALUE;
  const before=physicalUnits(c);
  const restored=await restoreCheckpoint(await serializeCheckpoint(captureCheckpoint(c)));
  assert.deepEqual(physicalUnits(restored),before);
  assert.deepEqual(fiveUnits(restored.state.sediment.record(tinyIndex)),fiveUnits(values));
  for(let i=0;i<4;i++){advanceCheckpoint(c);advanceCheckpoint(restored);}
  assert.deepEqual(physicalUnits(restored),physicalUnits(c));
  assert.deepEqual(captureCheckpoint(restored),captureCheckpoint(c));
});

// M11G-3: public operations reject before writing; old invalid states above
// remain explicit fault-injection fixtures for the N1/N2 validators.
function refusesUnchanged(state,operation) {
  const before=structuredClone(state);assert.throws(operation,RangeError);
  assert.deepEqual(structuredClone(state),before);
}
test('N4-additions — MAX + MAX, deux classes atomiques',[],()=>{
  for(const field of ['goldFine','goldCoarse']) {
    const g=world(),r=g.addDeposit(0,{period:0,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,
      thickness:1,porosity:0,[field]:Number.MAX_VALUE});
    refusesUnchanged(g,()=>g.adjustGold(0,r.eventId,field==='goldFine'?Number.MAX_VALUE:1,
      field==='goldCoarse'?Number.MAX_VALUE:1));
    refusesUnchanged(g,()=>g.addDeposit(0,{period:0,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,
      thickness:1,porosity:0,[field]:Number.MAX_VALUE}));
    const sediment=new SedimentLedger();sediment.push(numericRecord({[field]:Number.MAX_VALUE}));
    refusesUnchanged(sediment,()=>sediment.addGold(0,{goldFine:1,goldCoarse:1,[field]:Number.MAX_VALUE}));
  }
});
test('N4-sources — concentration, stocks et support sans mutation',[],()=>{
  const sources=new GoldSourceLedger({cellArea:16});
  refusesUnchanged(sources,()=>sources.addSource({cell:0,thickness:1,concentrationFine:Number.MAX_VALUE}));
  refusesUnchanged(sources,()=>sources.addSource({cell:0,thickness:Number.MAX_VALUE,goldFine:1}));
  sources.addSource({cell:0,thickness:1,goldFine:Number.MAX_VALUE});
  refusesUnchanged(sources,()=>sources.addSource({cell:0,thickness:1,goldFine:Number.MAX_VALUE}));
  const tiny=new GoldSourceLedger({cellArea:0.5});
  refusesUnchanged(tiny,()=>tiny.addSource({cell:0,thickness:Number.MIN_VALUE,goldFine:1}));
});
test('N4-capacité — produits débordants refusés',[],()=>{
  const h={size:2,cellCount:4,cellMeters:4,cellArea:16,down:Int32Array.from([1,-1,-1,-1]),
    filled:Float64Array.from([4,0,0,0]),discharge:Float64Array.from([16,0,0,0]),network:{channelThreshold:1}};
  refusesUnchanged(h,()=>computeTransportCapacity({hydrology:h,cell:0,grainClass:GRAIN_CLASS.GRAVEL,
    options:{referenceDischarge:16,referenceSlope:1,referenceThickness:Number.MAX_VALUE}}));
});
test('N6-grille — dimensions, surfaces et cellules invalides',[],()=>{
  for(const Type of [GeologyState,StrataStore])for(const options of [
    {size:0},{size:-1},{size:1.5},{size:NaN},{size:Infinity},{size:Number.MAX_SAFE_INTEGER},
    {size:1,cellMeters:0},{size:1,cellMeters:Number.MIN_VALUE},{size:1,cellMeters:1e200}]) {
    assert.throws(()=>new Type(options),RangeError);
  }
  const g=world(),gold=new GoldCycleState({geology:g});
  for(const cell of [-1,1,0.5,NaN,Infinity,2**32]) {
    refusesUnchanged(g,()=>g.addDeposit(cell,{}));
    refusesUnchanged(gold,()=>gold.addSource({cell,goldFine:1,thickness:1}));
  }
});
test('N6-strates — marqueurs, identifiants et sous-normaux',[],()=>{
  const g=world();
  const input={period:0,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,thickness:1,porosity:0,goldFine:0,goldCoarse:0};
  for(const extra of [{thickness:0,goldFine:1},{thickness:0,goldCoarse:Number.MIN_VALUE},
    {process:99},{litho:99},{process:PROCESS.UNCONFORMITY},{litho:LITHO.NONE},{thickness:Number.MAX_VALUE}])
    refusesUnchanged(g,()=>g.addDeposit(0,{...input,...extra}));
  g.recordUnconformity(0);assert.equal(g.strata.peek(0).thickness,0);
  refusesUnchanged(g,()=>g.adjustGold(0,g.strata.peek(0).eventId,1,0));
  g.addDeposit(0,{...input,thickness:Number.MIN_VALUE,goldFine:Number.MIN_VALUE,goldCoarse:Number.MIN_VALUE});
  const r=g.strata.peek(0);assert.equal(r.thickness,Number.MIN_VALUE);assert.equal(r.goldFine,Number.MIN_VALUE);
  const before=stock(g);assert.equal(g.validate().ok,true);assert.deepEqual(stock(g),before);
  const sediment=new SedimentLedger();
  for(const extra of [{process:99},{litho:99},{bulkVolume:0,goldFine:1},{solidVolume:2}])
    refusesUnchanged(sediment,()=>sediment.push(numericRecord(extra)));
  const transport=new SedimentTransportLedger();
  transport.push(packetRecord({initial:{bulkVolume:1,solidVolume:1,mass:1,goldFine:Number.MIN_VALUE},
    remaining:{bulkVolume:0,solidVolume:0,mass:0,goldFine:Number.MIN_VALUE},
    deposited:{bulkVolume:1,solidVolume:1,mass:1,goldFine:0}}));
  assert.equal(transport.validate().ok,true,'reliquat C4 accessible sans volume inventé');
});
test('N6-checkpoint — ancien identifiant métier inconnu refusé',[],async()=>{
  const c=c5Context();const g=c.state.geology;
  g.addDeposit(0,{period:0,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,thickness:1,porosity:0,goldFine:0});
  const saved=captureCheckpoint(c);
  // Keep geometry/budgets consistent by corrupting only an enum in the detached graph.
  const process=capturedArray(saved,'StrataStore','process');
  let offset=0;for(const chunk of saved.chunks){if(process.offset>=offset && process.offset<offset+chunk.length){chunk[process.offset-offset]=99;break;}offset+=chunk.length;}
  const holder={current:c},before=physicalUnits(c),bytes=await serializeCheckpoint(saved);
  await assert.rejects(()=>restoreCheckpointInto(holder,bytes));
  assert.equal(holder.current,c);assert.deepEqual(physicalUnits(c),before);
});
test('N4-dépôt — erreur locale et réutilisation du pool',[],()=>{
  for(const reuse of [false,true,'grow'])for(const after of [false,true]) {
    const g=new GeologyState({size:1,cellMeters:4,bedrockTop:[1000],
      strata:new StrataStore({size:1,cellMeters:4,initialCapacity:1})});
    if(reuse){deposit(g,1,0,0);if(reuse!=='grow')g.strata.pop(0);g.recomputeAllSurfaces();}
    const before=structuredClone(g),add=g.events.add;
    g.events.add=function(...args){if(after)add.apply(this,args);throw Error('injected');};
    assert.throws(()=>deposit(g,1,1,2),/injected/);delete g.events.add;
    assert.deepEqual(structuredClone(g),before);
  }
});

// M11G-4: compare the complete affected graph, not only tolerant budgets.
function inject(target,key,after) {
  const original=target[key];
  target[key]=function(...args){if(after)original.apply(this,args);throw Error('M11G4 injected');};
  return ()=>{delete target[key];};
}
test('N3-érosion — rollback avant/après append et hydrologie',[],()=>{
  for(const key of ['push','recompute'])for(const after of [false,true]) {
    const c=c5Context(),{erosion,sediment,hydrology}=c.state;
    const before=structuredClone(c.state), metrics=physicalUnits(c);
    const restore=inject(key==='push'?sediment:hydrology,key,after);
    assert.throws(()=>erosion.erodePeriod({period:1}),/M11G4 injected/);restore();
    assert.deepEqual(structuredClone(c.state),before);assert.deepEqual(physicalUnits(c),metrics);
    erosion.erodePeriod({period:1});assert.ok(erosion.validate().ok);
  }
});
test('N3-frontières — écritures géologiques, journal et append partiel',[],()=>{
  for(const point of ['erode','erodeBedrock','event','secondAppend','postHydrology','history'])for(const after of [false,true]) {
    const c=c5Context(),{geology:g,erosion:e,sediment,hydrology}=c.state;
    deposit(g,0.01,1,2);
    const before=structuredClone(c.state),metrics=physicalUnits(c);
    const target=point==='event'?g.events:point==='history'?e.history:point==='secondAppend'?sediment:point==='postHydrology'?hydrology:g;
    const key=point==='event'?'add':point==='history'||point==='secondAppend'?'push':point==='postHydrology'?'recompute':point;
    const original=target[key];let calls=0;
    target[key]=function(...args){calls++;if((point==='secondAppend'||point==='postHydrology') && calls===1)return original.apply(this,args);
      if(after)original.apply(this,args);throw Error('M11G4 injected');};
    assert.throws(()=>e.erodePeriod({period:1}),/M11G4 injected/);delete target[key];
    assert.deepEqual(structuredClone(c.state),before);assert.deepEqual(physicalUnits(c),metrics);
  }
});
test('N3-reprise — dirty préservé et restauration sans replay',[],async()=>{
  const c=c5Context();while(c.phase!=='afterM4')advanceCheckpoint(c);
  const bytes=await serializeCheckpoint(captureCheckpoint(c));
  const clean=await restoreCheckpoint(bytes), before=structuredClone(c.state);
  const restore=inject(c.state.sediment,'push',true);
  assert.throws(()=>advanceCheckpoint(c),/M11G4 injected/);restore();
  assert.equal(c.dirty,true);assert.deepEqual(structuredClone(c.state),before);
  assert.throws(()=>captureCheckpoint(c));assert.throws(()=>advanceCheckpoint(c));
  const resumed=await restoreCheckpoint(bytes);advanceCheckpoint(resumed);advanceCheckpoint(clean);
  assert.deepEqual(captureCheckpoint(resumed),captureCheckpoint(clean));
});
test('N5-refus — valeurs, types, cellules et identifiants sans mutation',[],()=>{
  const g=world();deposit(g,1,1,2);
  const valid={type:EVENT_TYPE.GOLD_CONCENTRATION,period:0,cells:[0],movedFine:1,movedCoarse:0,trapCount:1};
  for(const bad of [{type:'unknown'}, {period:-1},{cells:[1]},{movedFine:NaN},
    {movedFine:Infinity},{movedCoarse:-1},{trapCount:0.5},{movedFine:undefined}]) {
    const before=structuredClone(g.events);assert.throws(()=>g.events.add({...valid,...bad}));
    assert.deepEqual(structuredClone(g.events),before);
  }
  for(const id of [-1,NaN,0,0x100000000]) {
    const before=structuredClone(g.events);assert.throws(()=>g.events.add(valid,id));assert.deepEqual(structuredClone(g.events),before);
  }
  g.events.add({...valid,movedFine:Number.MIN_VALUE,movedCoarse:-0});
  g.events.add({type:EVENT_TYPE.HYDROLOGY,period:0,correction:-1e-20,altitude:-10});
});
test('N5-insertion — append et index interrompus',[],()=>{
  for(const key of ['push','set'])for(const after of [false,true]) {
    const g=world(),before=structuredClone(g.events),target=key==='push'?g.events.events:g.events.byId;
    const restore=inject(target,key,after);
    assert.throws(()=>g.events.add({type:EVENT_TYPE.UNCONFORMITY,period:0,cell:0}),/M11G4 injected/);
    restore();assert.deepEqual(structuredClone(g.events),before);
    assert.equal(g.events.add({type:EVENT_TYPE.UNCONFORMITY,period:0,cell:0}).id,0);
  }
});
test('N5-contributions — provenance, structure et résumés',[],()=>{
  const f=c5Fixture();f.push();const {events}=c5Release(f), valid=events[0];
  for(const mutate of [e=>e.contributions=[],e=>e.contributions[0].eventId=999,
    e=>e.contributions[0].cell=1,e=>e.contributions[0].goldFine=-1,
    e=>e.contributions.push({...e.contributions[0]}),e=>e.releasedFine=0,
    e=>e.cells=[]]) {
    const bad=structuredClone(valid);mutate(bad);const before=structuredClone(f.g.events);
    assert.throws(()=>f.g.events.add(bad));assert.deepEqual(structuredClone(f.g.events),before);
  }
});
test('N5-checkpoint — charge corrompue refusée sans remplacement',[],async()=>{
  const c=c5Context();advanceCheckpoint(c);
  const event=c.state.geology.events.all().find(e=>e.type===EVENT_TYPE.GOLD_RELEASE);
  const saved=event.releasedFine;event.releasedFine=NaN;assert.throws(()=>captureCheckpoint(c));event.releasedFine=saved;
  const detached=captureCheckpoint(c);
  const node=detached.metadata.nodes.find(n=>n.props?.some(([k,v])=>k==='releasedFine'));
  patchNumber(detached,node.props.find(([k])=>k==='releasedFine')[1].number,NaN);
  const holder={current:c}, before=physicalUnits(c);
  const bytes=await serializeCheckpoint(detached);
  await assert.rejects(()=>restoreCheckpointInto(holder,bytes),e=>e.code==='InvalidNumericState');
  assert.equal(holder.current,c);assert.deepEqual(physicalUnits(c),before);
});
test('N7-options — refus avant hydrologie, ingestion et concentration',[],()=>{
  const c=c5Context();advanceCheckpoint(c);
  for(const action of [()=>c.state.erosion.erodePeriod({period:1,baseDepth:NaN}),
    ()=>c.state.sedimentation.preparePeriod({referenceSlope:NaN}),
    ()=>c.state.gold.applyTrapConcentration({traps:[{cell:0,weight:NaN}]}),
    ()=>c.state.gold.applyTrapConcentration({traps:[],options:{fineTransferFraction:Infinity}})]) {
    const before=structuredClone(c.state);assert.throws(action);assert.deepEqual(structuredClone(c.state),before);
  }
});
test('N7-géologie — rollback dépôt et substratum après journal/surface',[],()=>{
  for(const operation of ['deposit','bedrock'])for(const key of ['add','_refreshSurface','_touchPeriod'])for(const after of [false,true]) {
    const g=world(),before=structuredClone(g);const restore=inject(key==='add'?g.events:g,key,after);
    assert.throws(()=>operation==='deposit'?deposit(g,1,1,2):g.erodeBedrock(0,1),/M11G4 injected/);
    restore();assert.deepEqual(structuredClone(g),before);
  }
});
test('N7-concentration — rollback stocks/journal/cumuls/historique',[],()=>{
  for(const key of ['add','adjustGold','push'])for(const after of [false,true]) {
    const g=world();deposit(g,1,1,2);deposit(g,1,10,20);
    const gold=new GoldCycleState({geology:g});const before=structuredClone(gold);
    const fine=stock(g).goldFine,coarse=stock(g).goldCoarse;
    const target=key==='add'?g.events:key==='push'?gold.concentrationHistory:g;
    const restore=inject(target,key,after);
    assert.throws(()=>gold.applyTrapConcentration({traps:[{cell:0,weight:1}]}),/M11G4 injected/);
    restore();assert.deepEqual(structuredClone(gold),before);
    assert.equal(stock(g).goldFine,fine);assert.equal(stock(g).goldCoarse,coarse);
  }
});

registerF2Tests(test);
let known = 0, passed = 0, errors = 0, unexpectedPasses = 0;
const selected = cases.filter(({ name }) => !filter || name.toLowerCase().includes(filter));
if (!selected.length) throw new Error("aucun scénario sélectionné");
for (const { name, expectedFailures, run } of selected) {
  const mustPass = name.startsWith("F2-") || name.startsWith("C1-") || name.startsWith("C2-") || name.startsWith("C3-") || name.startsWith("C5-") || /^N[1-7]-/.test(name) || expectedConformant.has(name.split(" — ")[0]);
  try {
    await run();
    passed++;
    if (reproduce && !mustPass) {
      unexpectedPasses++;
      console.error(`XPASS ${name} — comportement corrigé ; référence M11A à réexaminer`);
    } else {
      const incidental = name.startsWith("C6 ");
      console.log(`PASS ${name}` + (incidental
        ? " — scénario conforme après Float64 ; anomalie toujours ouverte" : ""));
    }
  } catch (error) {
    const labels = error instanceof ConservationFailure
      ? error.failures.map((failure) => failure.label).sort() : [];
    const expected = [...expectedFailures].sort();
    if (!mustPass && error instanceof ConservationFailure &&
        JSON.stringify(labels) === JSON.stringify(expected)) {
      known++;
      console.log(`XFAIL ${name} — échec attendu, anomalie reproduite`);
      console.log(error.message);
    } else {
      errors++;
      console.error(`ERROR ${name} — erreur ou signature inattendue`);
      console.error(error.stack ?? error);
    }
  }
}
console.log(`\nM11A : ${known}/${selected.length} scénarios reproduits, ` +
  `${passed} conformes, ${errors} erreurs inattendues, ${unexpectedPasses} XPASS.`);
console.log(reproduce
  ? "Mode reproduction : XFAIL admis uniquement pour les signatures connues."
  : "Mode strict : tout invariant violé fait échouer la commande.");
if (selected.some(({ name }) => name.startsWith("C2"))) {
  console.log("C2 résidus maxima (m³, g) :", JSON.stringify(c2Residuals));
}
if (selected.some(({ name }) => name.startsWith("C3"))) console.log("C3 résidus maxima (g) :", JSON.stringify(c3Residuals));
process.exitCode = errors || unexpectedPasses || (!reproduce && known) ? 1 : 0;
