import assert from "node:assert/strict";
import {
  EROSION_MECHANISM, EVENT_TYPE, GRAIN_CLASS, GeologyState, GoldCycleState,
  LITHO, MATERIAL, MATERIAL_PROPERTIES, PROCESS, SedimentLedger,
  SedimentationState, StrataStore, ErosionState, concentrateGoldInTraps,
} from "../src/v2/index.js";
import { ProspectionService } from "../src/prospection/index.js";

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
// These are observed outcomes, not anomaly closures. C3/C6 no longer fail on
// their original fixtures after the shared Float64 migration in M11B-2.
const expectedConformant = new Set(["C1-érosion", "C1-prélèvement", "C3", "C6"]);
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
  const historical = world(); deposit(historical, 0, 1, 2);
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

let known = 0, passed = 0, errors = 0, unexpectedPasses = 0;
const selected = cases.filter(({ name }) => !filter || name.toLowerCase().includes(filter));
if (!selected.length) throw new Error("aucun scénario sélectionné");
for (const { name, expectedFailures, run } of selected) {
  const mustPass = name.startsWith("C1-") || expectedConformant.has(name.split(" — ")[0]);
  try {
    run();
    passed++;
    if (reproduce && !mustPass) {
      unexpectedPasses++;
      console.error(`XPASS ${name} — comportement corrigé ; référence M11A à réexaminer`);
    } else {
      const incidental = name.startsWith("C3 ") || name.startsWith("C6 ");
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
process.exitCode = errors || unexpectedPasses || (!reproduce && known) ? 1 : 0;
