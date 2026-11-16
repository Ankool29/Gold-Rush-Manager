import { generateWorld, DEFAULT_ENGINE, listEngines, resolveEngine } from "../src/pipeline.js";
import { generateWorldLegacy } from "../src/legacy/generator.js";
import { fingerprintWorld, compareFingerprints } from "../src/audit/fingerprint.js";
import { LEGACY_REFERENCE_SEEDS } from "../src/audit/reference.js";
import {
  StrataStore,
  GeologyState,
  HydrologyState,
  computeHydrology,
  validateHydrology,
  computeErosionPlan,
  applyErosionPlan,
  erodeTerrain,
  ErosionState,
  SedimentLedger,
  SedimentTransportLedger,
  SedimentationState,
  GeomorphologyState,
  GoldSourceLedger,
  GoldCycleState,
  buildInitialGeology,
  buildInitialTerrain,
  placeGoldSources,
  runV2Simulation,
  validateV2Simulation,
  summarizeV2Simulation,
  snapshotV2Simulation,
  inspectV2Cell,
  exportV2CellData,
  buildStratigraphicUnits,
  summarizeStratigraphy,
  computeConservationBalance,
  SimulationV2Error,
  classifyGoldTraps,
  concentrateGoldInTraps,
  computeTransportCapacity,
  routeSediment,
  EROSION_DEFAULTS,
  EROSION_MECHANISM,
  GEOMORPHIC_STATUS,
  GOLD_CYCLE_DEFAULTS,
  INITIAL_STATE_DEFAULTS,
  M7_DEFAULTS,
  M7_EROSION_DEFAULTS,
  M7_SEDIMENTATION_DEFAULTS,
  GRAIN_CLASS,
  MATERIAL,
  PROCESS,
  LITHO,
  SEDIMENTATION_DEFAULTS,
  TERRACE_TYPE,
  TOLERANCE,
  TRANSPORT_MODE,
  TRANSPORT_STATUS,
  EVENT_TYPE,
  VALLEY_TERRAIN_DEFAULTS,
  REGION_TERRAIN_DEFAULTS,
  HISTORY_TERRAIN_DEFAULTS,
  PROCESS_NAMES,
  createCheckpointContext,
  validateCheckpoint,
} from "../src/v2/index.js";
import {
  PlayerKnowledge,
  PROSPECTION_TOOLS,
  ProspectionService,
  SampleLedger,
  simulatePan,
} from "../src/prospection/index.js";
import { getColumn } from "../src/geo/columns.js";
import { meanOffset } from "../src/sim/channels.js";
import { hashArray } from "../src/audit/ledger.js";
import { formatMass, formatGrade, formatVolume, formatThickness, frNumber, NBSP } from "../src/ui/format.js";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const filterArg = process.argv.find((arg) => arg.startsWith("--filter="));
const filter = filterArg
  ? filterArg.slice("--filter=".length).trim().toLowerCase()
  : null;
let skipped = 0;
const results = [];
function test(name, fn) {
  if (filter && !name.toLowerCase().includes(filter)) {
    skipped++;
    return;
  }
  try {
    fn();
    results.push({ name, ok: true });
    console.log("PASS", name);
  } catch (e) {
    results.push({ name, ok: false, error: String(e) });
    console.error("FAIL", name, "\n ", String(e).split("\n")[0]);
  }
}

const worldA = generateWorld({ seed: "yukon-1901" });
const worldB = generateWorld({ seed: "yukon-1901" });
const worldC = generateWorld({ seed: "bonanza-creek-42" });

test("Reproductibilité: graine identique -> résultats identiques", () => {
  assert.equal(worldA.ledger.stages.length, worldB.ledger.stages.length);
  for (let s = 0; s < worldA.ledger.stages.length; s++) {
    assert.deepEqual(
      worldA.ledger.stages[s].hashes,
      worldB.ledger.stages[s].hashes,
      "étape " + worldA.ledger.stages[s].name
    );
  }
  assert.equal(worldA.ledger.gold.released, worldB.ledger.gold.released);
  assert.equal(worldA.ledger.gold.deposited, worldB.ledger.gold.deposited);
});

test("Graines différentes -> résultats différents", () => {
  const ha = worldA.ledger.stages.find((s) => s.name === "relief").hashes.elev;
  const hc = worldC.ledger.stages.find((s) => s.name === "relief").hashes.elev;
  assert.notEqual(ha, hc);
});

test("Continuité: le chenal principal draine jusqu'à l'exutoire", () => {
  const N = worldA.size;
  const { surface, inValley } = worldA.columns;
  const yMain = worldA.relief.yMain;
  let cur = Math.round(yMain[4]) * N + 4;
  let steps = 0;
  while (steps < N * 4) {
    const d = worldA.hydroSurface.down[cur];
    if (d < 0) break;
    cur = d;
    steps++;
  }
  const x = cur % N;
  assert.ok(x >= N - 6, "exutoire atteint, x=" + x);
  assert.ok(steps >= N, "trajet trop court: " + steps);
});

test("Continuité: réseau hydrographique présent et connecté", () => {
  const accum = worldA.hydroSurface.accum;
  let rivers = 0;
  for (let i = 0; i < accum.length; i++) if (accum[i] > 64) rivers++;
  assert.ok(rivers > 200, "cellules de rivière: " + rivers);
});

test("Chenaux anciens: tracés distincts entre les phases", () => {
  const { paths, size } = worldA;
  assert.ok(paths.length >= 2, "au moins 2 tracés requis");
  for (let k = 1; k < paths.length; k++) {
    const off = meanOffset(paths[k - 1], paths[k], size);
    assert.ok(off > 2, "offset P" + k + " -> P" + (k + 1) + " = " + off.toFixed(2));
  }
});

test("Cohérence des couches: épaisseurs positives et sommation correcte", () => {
  const N = worldA.size;
  const c = worldA.columns;
  for (let i = 0; i < N * N; i++) {
    let sum = 0;
    for (let l = 1; l < 5; l++) {
      assert.ok(c.thickness[l][i] >= -1e-6, "épaisseur négative cell " + i + " L" + l);
      sum += c.thickness[l][i];
    }
    assert.ok(c.thickness[4][i] > 0.01, "couche de surface absente cell " + i);
    assert.ok(Math.abs(sum - (c.surface[i] - c.bedrockTop[i])) < 1e-3, "somme épaisseurs != surface-bedrock cell " + i);
    assert.ok(c.bedrockTop[i] <= c.surface[i] + 1e-6, "roche mère au-dessus du sol cell " + i);
  }
});

test("Cohérence des couches: alluvions continues dans la vallée", () => {
  const c = worldA.columns;
  let valleyCells = 0, withAlluvium = 0;
  for (let i = 0; i < c.inValley.length; i++) {
    if (!c.inValley[i]) continue;
    valleyCells++;
    if (c.payThickness[i] > 0.2) withAlluvium++;
  }
  const ratio = withAlluvium / valleyCells;
  assert.ok(ratio > 0.95, "alluvions dans " + (ratio * 100).toFixed(1) + "% de la vallée");
});

test("Bilan de matière aurifère: or libéré = or déposé + or en transit", () => {
  const g = worldA.ledger.gold;
  assert.ok(g.released > 0, "aucun or libéré");
  assert.ok(g.deposited > 0, "aucun or déposé");
  assert.ok(g.inTransit >= 0);
  const balance = Math.abs(g.released - (g.deposited + g.inTransit));
  assert.ok(balance < g.released * 1e-6, "écart de bilan: " + balance + " g");
  const byPhaseSum = g.byPhase.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(byPhaseSum - g.deposited) < 1e-6, "somme par phase != déposé");
});

test("Bilan de matière aurifère: or finie par source (pas de création)", () => {
  const expected = worldA.sources.reduce((a, s) => a + s.releasedMass, 0);
  const g = worldA.ledger.gold;
  assert.ok(Math.abs(expected - g.released) < 1e-6);
});

test("Valeurs valides: aucun NaN, teneurs bornées", () => {
  const N = worldA.size;
  const c = worldA.columns;
  const checkFinite = (arr, name) => {
    for (let i = 0; i < arr.length; i++) {
      if (!Number.isFinite(arr[i])) {
        throw new Error(name + " non fini à l'index " + i);
      }
    }
  };
  checkFinite(c.surface, "surface");
  checkFinite(c.bedrockTop, "bedrockTop");
  checkFinite(c.payGrade, "payGrade");
  for (let l = 0; l < 5; l++) {
    checkFinite(c.thickness[l], "thickness" + l);
    checkFinite(c.goldMass[l], "goldMass" + l);
  }
  let maxGrade = 0;
  for (let i = 0; i < N * N; i++) {
    assert.ok(c.payGrade[i] >= 0, "teneur négative cell " + i);
    if (c.payGrade[i] > maxGrade) maxGrade = c.payGrade[i];
  }
  assert.ok(maxGrade < 60, "teneur maximale irréaliste: " + maxGrade.toFixed(2) + " g/m3");
});

test("Concentrations: hotspots dans la vallée et signaux exploitables", () => {
  const c = worldA.columns;
  let hotspots = 0, inValleyHot = 0;
  for (let i = 0; i < c.payGrade.length; i++) {
    if (c.payGrade[i] >= 0.5) {
      hotspots++;
      if (c.inValley[i]) inValleyHot++;
    }
  }
  assert.ok(hotspots >= 50, "trop peu de hotspots: " + hotspots);
  assert.ok(inValleyHot / hotspots > 0.6, "hotspots hors vallée: " + (100 * inValleyHot / hotspots).toFixed(0) + "%");
  const maxGrade = Math.max(...c.payGrade);
  assert.ok(maxGrade >= 0.5, "teneur max trop faible: " + maxGrade.toFixed(3));
});

test("Inspection de colonne: colonne lisible par cellule", () => {
  const c = worldA.columns;
  const i = 128 * worldA.size + 128;
  const col = getColumn(c, i);
  assert.equal(col.length, 5);
  for (const layer of col) {
    assert.ok(layer.litho && layer.litho.name);
    assert.ok(Number.isFinite(layer.grade));
  }
});

test("Empreintes GÉO-01 préservées pour yukon-1901", () => {
  const c = worldA.columns;
  const fp = {
    relief: hashArray(worldA.relief.elev),
    bedrockTop: hashArray(worldA.bedrockTop),
    surface: hashArray(c.surface),
    payGrade: hashArray(c.payGrade, 1e3),
    payThickness: hashArray(c.payThickness),
    goldMass2: hashArray(c.goldMass[2], 1e3),
    goldMass3: hashArray(c.goldMass[3], 1e3),
    accumSurface: hashArray(Float32Array.from(worldA.hydroSurface.accum)),
  };
  assert.deepEqual(fp, {
    relief: "8fb3e26f",
    bedrockTop: "d65b74ca",
    surface: "46d1af69",
    payGrade: "ee2c38e4",
    payThickness: "ace4f8ee",
    goldMass2: "a07dc4ac",
    goldMass3: "602100db",
    accumSurface: "79cbb819",
  });
  const g = worldA.ledger.gold;
  assert.ok(Math.abs(g.released - 8041.012775694253) < 1e-6, "libéré modifié");
  assert.ok(Math.abs(g.deposited - 8029.462050204165) < 1e-6, "déposé modifié");
  assert.ok(Math.abs(g.inTransit - 11.550725038495411) < 1e-6, "transit modifié");
  assert.ok(Math.abs(g.reworked - 1457.335376036341) < 1e-6, "recyclé modifié");
});

test("Moteurs: legacy par défaut, sélection explicite et erreurs", () => {
  assert.equal(DEFAULT_ENGINE, "legacy");
  assert.deepEqual(listEngines(), ["legacy", "v2"]);
  assert.equal(resolveEngine().name, "legacy");
  assert.equal(worldA.engine, "legacy");
  assert.equal(worldA.params.engine, undefined, "engine ne doit pas fuir dans params");
  const explicit = generateWorld({ seed: "yukon-1901", engine: "legacy" });
  assert.equal(explicit.engine, "legacy");
  assert.ok(
    compareFingerprints(fingerprintWorld(worldA), fingerprintWorld(explicit)).equal,
    "legacy explicite différent du legacy par défaut"
  );
  const direct = generateWorldLegacy({ seed: "yukon-1901" });
  assert.ok(
    compareFingerprints(fingerprintWorld(worldA), fingerprintWorld(direct)).equal,
    "import direct legacy différent du sélecteur"
  );
  assert.throws(() => resolveEngine("inconnu"), /Moteur inconnu/);
  assert.throws(() => generateWorld({ seed: "yukon-1901", engine: "inconnu" }), /Moteur inconnu/);
});

test("Moteurs: V2 volontairement non implémenté", () => {
  assert.throws(
    () => generateWorld({ seed: "yukon-1901", engine: "v2" }),
    /Moteur V2 non implémenté/
  );
});

test("Référence legacy: empreintes et bilans identiques sur 5 graines", () => {
  const reference = JSON.parse(
    readFileSync(new URL("../audit/legacy-reference.json", import.meta.url), "utf8")
  );
  assert.equal(reference.engine, "legacy");
  assert.deepEqual(Object.keys(reference.seeds), [...LEGACY_REFERENCE_SEEDS]);
  for (const seed of LEGACY_REFERENCE_SEEDS) {
    const actual = fingerprintWorld(generateWorld({ seed }));
    const cmp = compareFingerprints(reference.seeds[seed], actual);
    assert.ok(
      cmp.equal,
      `divergence legacy ${seed}: ${JSON.stringify(cmp.differences.slice(0, 3))}`
    );
    const g = actual.gold;
    assert.ok(g.released > 0, "aucun or libéré pour " + seed);
    assert.ok(g.deposited > 0, "aucun or déposé pour " + seed);
    assert.ok(
      Math.abs(g.released - (g.deposited + g.inTransit)) < g.released * 1e-6,
      "bilan aurifère incohérent pour " + seed
    );
  }
});

test("Comparateur: identités et divergences d'empreintes", () => {
  const a = fingerprintWorld(worldA);
  const b = fingerprintWorld(worldB);
  assert.ok(compareFingerprints(a, b).equal, "deux générations identiques divergent");
  const c = fingerprintWorld(worldC);
  const different = compareFingerprints(a, c);
  assert.equal(different.equal, false);
  assert.ok(different.differences.length > 0, "aucune différence détectée entre graines");
});

test("V2 StrataStore: empilement, lecture et croissance sans limite arbitraire", () => {
  const store = new StrataStore({ size: 2, cellMeters: 4, initialCapacity: 2 });
  const cell = 1;
  const count = 4096;
  const basePeriod = 100000;

  for (let i = 0; i < count; i++) {
    store.push(cell, {
      eventId: basePeriod + i,
      period: basePeriod + i,
      process: PROCESS.CHANNEL,
      litho: LITHO.GRAVEL,
      thickness: 0.01,
      porosity: 0.3,
      goldFine: 0.001,
      goldCoarse: 0.002,
    });
  }

  assert.equal(store.stratumCount(cell), count);
  assert.ok(store.capacity >= count, "capacité non étendue");
  const column = store.column(cell);
  assert.equal(column.length, count);
  assert.equal(column[0].position, 0);
  assert.equal(column[0].period, basePeriod);
  assert.equal(column[count - 1].position, count - 1);
  assert.equal(column[count - 1].period, basePeriod + count - 1);

  for (let i = 1; i < column.length; i++) {
    assert.ok(column[i].period >= column[i - 1].period, "ordre chronologique rompu");
    assert.ok(column[i].bottomOffset >= column[i - 1].bottomOffset, "empilement incohérent");
  }

  assert.ok(
    Math.abs(column[count - 1].topOffset - store.totalThickness(cell)) <= TOLERANCE.altitude
  );
  assert.ok(Math.abs(store.totalThickness(cell) - count * 0.01) < 0.01);
});

test("V2 GeologyState: ajout, empilement, surface et colonne complète", () => {
  const state = makeGeologyState(3);
  const cell = 4;
  addThreeStrata(state, cell);

  const column = state.getColumn(cell);
  assert.equal(column.strata.length, 3);
  assert.equal(column.bedrockTop, 100);
  assert.ok(Math.abs(column.surface - 106) <= TOLERANCE.altitude);
  assert.ok(Math.abs(state.computeSurface(cell) - 106) <= TOLERANCE.altitude);
  assert.equal(state.currentPeriod, 3);
  assert.deepEqual(column.strata.map((s) => s.period), [1, 2, 3]);
  assert.deepEqual(column.strata.map((s) => s.position), [0, 1, 2]);
  assert.ok(Math.abs(column.strata[0].bottomAltitude - 100) <= TOLERANCE.altitude);
  assert.ok(Math.abs(column.strata[0].topAltitude - 101) <= TOLERANCE.altitude);
  assert.ok(Math.abs(column.strata[2].topAltitude - 106) <= TOLERANCE.altitude);

  const validation = state.validate();
  assert.ok(validation.ok, JSON.stringify(validation.issues));
  assert.ok(
    Math.abs(state.budgets.sediment.depositedBulkVolume - 96) <= TOLERANCE.volume
  );

  const preloaded = new StrataStore({ size: 1, cellMeters: 4 });
  preloaded.push(0, {
    eventId: 42,
    period: 7,
    process: PROCESS.CHANNEL,
    litho: LITHO.GRAVEL,
    thickness: 1,
    porosity: 0.25,
    goldFine: 0.2,
    goldCoarse: 0.1,
  });
  const restored = new GeologyState({ size: 1, cellMeters: 4, strata: preloaded });
  assert.equal(restored.currentPeriod, 7);
  assert.equal(restored.events.nextId, 43);
  assert.ok(
    Math.abs(restored.budgets.gold.depositedFine - 0.2) <= TOLERANCE.gold
  );
});

test("V2 érosion partielle: quantités retirées et conservation", () => {
  const state = makeGeologyState(2);
  const cell = 0;
  state.addDeposit(cell, {
    period: 1,
    process: PROCESS.CHANNEL,
    litho: LITHO.GRAVEL,
    thickness: 2,
    porosity: 0.25,
    goldFine: 4,
    goldCoarse: 2,
  });

  const result = state.erode(cell, 0.5, { period: 2 });
  assert.ok(Math.abs(result.removedThickness - 0.5) <= TOLERANCE.thickness);
  assert.ok(Math.abs(result.removedGoldFine - 1) <= TOLERANCE.gold);
  assert.ok(Math.abs(result.removedGoldCoarse - 0.5) <= TOLERANCE.gold);
  assert.ok(Math.abs(result.removedBulkVolume - 8) <= TOLERANCE.volume);
  assert.ok(Math.abs(result.removedSolidVolume - 6) <= TOLERANCE.volume);
  assert.equal(result.fullyRemovedCount, 0);
  assert.equal(result.unconformityEventId, null);
  assert.equal(result.removedStrata.length, 1);
  assert.equal(result.removedStrata[0].partial, true);

  const column = state.getColumn(cell);
  assert.ok(Math.abs(column.strata[0].thickness - 1.5) <= TOLERANCE.thickness);
  assert.ok(Math.abs(column.strata[0].goldFine - 3) <= TOLERANCE.gold);
  assert.ok(Math.abs(column.strata[0].goldCoarse - 1.5) <= TOLERANCE.gold);
  assert.ok(Math.abs(column.surface - 101.5) <= TOLERANCE.altitude);

  const validation = state.validate();
  assert.ok(validation.ok, JSON.stringify(validation.issues));
});

test("V2 érosion complète de plusieurs strates, discordance et reliquat", () => {
  const state = makeGeologyState(2);
  const cell = 1;
  addThreeStrata(state, cell);

  const result = state.erode(cell, 5, { period: 4 });
  assert.ok(Math.abs(result.removedThickness - 5) <= TOLERANCE.thickness);
  assert.equal(result.fullyRemovedCount, 2);
  assert.equal(result.removedStrata.length, 2);
  assert.ok(result.removedStrata.every((stratum) => !stratum.partial));
  assert.ok(result.unconformityEventId !== null);
  assert.equal(
    state.events.get(result.unconformityEventId).type,
    EVENT_TYPE.UNCONFORMITY
  );

  let column = state.getColumn(cell);
  assert.equal(column.strata.length, 2);
  assert.ok(Math.abs(column.strata[0].thickness - 1) <= TOLERANCE.thickness);
  assert.equal(column.strata[1].process, PROCESS.UNCONFORMITY);
  assert.equal(column.strata[1].thickness, 0);
  assert.equal(column.strata[1].period, 4);
  assert.ok(Math.abs(column.surface - 101) <= TOLERANCE.altitude);

  const second = state.erode(cell, 2, { period: 5 });
  assert.ok(Math.abs(second.removedThickness - 1) <= TOLERANCE.thickness);
  assert.ok(Math.abs(second.unmetThickness - 1) <= TOLERANCE.thickness);
  assert.equal(second.fullyRemovedCount, 1);
  column = state.getColumn(cell);
  assert.equal(column.strata.length, 1);
  assert.equal(column.strata[0].process, PROCESS.UNCONFORMITY);
  assert.equal(column.strata[0].period, 5);
  assert.ok(Math.abs(column.surface - 100) <= TOLERANCE.altitude);

  const manual = state.recordUnconformity(cell, { period: 6 });
  assert.equal(manual.process, PROCESS.UNCONFORMITY);
  column = state.getColumn(cell);
  assert.equal(column.strata.length, 2);
  assert.equal(column.strata[1].period, 6);

  const validation = state.validate();
  assert.ok(validation.ok, JSON.stringify(validation.issues));
});

test("V2 chronologie et validations d'entrée", () => {
  const state = makeGeologyState(2);
  const cell = 0;
  state.addDeposit(cell, {
    period: 2,
    process: PROCESS.CHANNEL,
    litho: LITHO.GRAVEL,
    thickness: 1,
    porosity: 0.3,
    goldFine: 0,
    goldCoarse: 0,
  });

  assert.throws(
    () => state.addDeposit(cell, {
      period: 1,
      process: PROCESS.CHANNEL,
      litho: LITHO.GRAVEL,
      thickness: 1,
      porosity: 0.3,
      goldFine: 0,
      goldCoarse: 0,
    }),
    /antérieure/
  );
  assert.throws(
    () => state.addDeposit(cell, {
      period: 3,
      process: PROCESS.CHANNEL,
      litho: LITHO.GRAVEL,
      thickness: -1,
      porosity: 0.3,
      goldFine: 0,
      goldCoarse: 0,
    }),
    /thickness/
  );
  assert.throws(
    () => state.addDeposit(cell, {
      period: 3,
      process: PROCESS.CHANNEL,
      litho: LITHO.GRAVEL,
      thickness: 1,
      porosity: 0.3,
      goldFine: -1,
      goldCoarse: 0,
    }),
    /goldFine/
  );
  assert.throws(() => state.erode(cell, 0.1, { period: 1 }), /antérieure/);
  assert.throws(() => state.recordUnconformity(cell, { period: 1 }), /antérieure/);
  assert.throws(() => state.advanceTo(1), /antérieure/);
  assert.throws(() => new StrataStore({ size: 0 }), /size/);
});

test("V2 conservation, budgets et déterminisme", () => {
  const build = () => {
    const state = makeGeologyState(3);
    addThreeStrata(state, 0);
    addThreeStrata(state, 1);
    state.erode(0, 1.5, { period: 4 });
    state.erode(1, 5, { period: 4 });
    state.erode(1, 2, { period: 5 });
    return state;
  };

  const a = build();
  const b = build();
  const va = a.validate();
  const vb = b.validate();
  assert.ok(va.ok, JSON.stringify(va.issues));
  assert.ok(vb.ok, JSON.stringify(vb.issues));
  assert.deepEqual(a.getColumn(0).strata, b.getColumn(0).strata);
  assert.deepEqual(a.getColumn(1).strata, b.getColumn(1).strata);
  assert.deepEqual(a.totals(), b.totals());
  assert.deepEqual(a.budgets, b.budgets);

  const totals = a.totals();
  const sediment = a.budgets.sediment;
  assert.ok(
    Math.abs(
      sediment.depositedBulkVolume - sediment.erodedBulkVolume - totals.bulkVolume
    ) <= TOLERANCE.volume
  );
  const gold = a.budgets.gold;
  assert.ok(
    Math.abs(gold.depositedFine - gold.erodedFine - totals.goldFine) <= TOLERANCE.gold
  );
  assert.ok(
    Math.abs(gold.depositedCoarse - gold.erodedCoarse - totals.goldCoarse) <= TOLERANCE.gold
  );

  for (const cell of [0, 1]) {
    const column = a.getColumn(cell);
    for (const stratum of column.strata) {
      assert.ok(stratum.thickness >= -TOLERANCE.thickness);
      assert.ok(stratum.goldFine >= -TOLERANCE.gold);
      assert.ok(stratum.goldCoarse >= -TOLERANCE.gold);
    }
  }
});

test("V2 hydrologie: déterminisme, directions et réseau cohérents", () => {
  const size = 9;
  const surface = makeSurface(size, (x, y) => 10 - x * 0.3 + ((x * 7 + y * 13) % 5) * 0.05);
  const geology = makeGeologyFromSurface(surface, size);
  const a = computeHydrology({ surface: geology.surface, size, cellMeters: 1 });
  const b = computeHydrology({ surface: geology.surface, size, cellMeters: 1 });

  assert.deepEqual(a.fingerprint, b.fingerprint);
  assert.deepEqual(Array.from(a.down), Array.from(b.down));
  assert.deepEqual(Array.from(a.basinId), Array.from(b.basinId));
  assert.deepEqual(a.balance, b.balance);
  assert.deepEqual(a.network, b.network);

  const validation = validateHydrology(a);
  assert.ok(validation.ok, JSON.stringify(validation.issues));
  assert.ok(a.network.mainStemCellCount > 0);
  assert.ok(a.network.maxOrder >= 1);
  assert.ok(a.network.channelThreshold >= 1);
  assert.ok(a.network.mainTerminal >= 0);

  for (let cell = 0; cell < a.cellCount; cell++) {
    const downstream = a.down[cell];
    if (downstream < 0) continue;
    assert.ok(
      a.filled[downstream] < a.filled[cell],
      `écoulement non descendant depuis ${cell}`
    );
    let weightSum = 0;
    for (let d = 0; d < 8; d++) weightSum += a.flowWeights[cell * 8 + d];
    assert.ok(Math.abs(weightSum - 1) <= 1e-6, `poids MFD invalides en ${cell}`);
  }

  assert.throws(
    () => computeHydrology({ surface: new Float32Array(4), size: 3 }),
    /surface/
  );
  assert.throws(
    () => computeHydrology({ surface: new Float32Array(9), size: 3, boundary: "invalid" }),
    /boundary/
  );
  assert.throws(
    () => computeHydrology({ surface: new Float32Array(9), size: 3, boundary: "closed", outlets: [99] }),
    /exutoire/
  );
});

test("V2 hydrologie: cycles, bassins et conservation sur plusieurs topographies", () => {
  const size = 9;
  const surfaces = [
    makeSurface(size, () => 10),
    makeSurface(size, (x) => 10 - x * 0.5),
    makeSurface(size, (x, y) => 10 - x * 0.2 + Math.abs(y - 4) * 0.3),
    makeSurface(size, (x, y) => 10 - Math.abs(y - 4) * 0.4 - x * 0.1),
  ];

  for (const surface of surfaces) {
    const hydrology = computeHydrology({ surface, size, cellMeters: 1 });
    const validation = validateHydrology(hydrology);
    assert.ok(validation.ok, JSON.stringify(validation.issues));
    assert.ok(hydrology.outlets.length > 0);
    assert.ok(hydrology.basins.length > 0);
    assert.ok(
      Math.abs(hydrology.balance.residual) <= Math.max(TOLERANCE.water, hydrology.cellCount * 1e-9),
      `bilan hydrologique ${hydrology.balance.residual}`
    );
    assert.ok(
      Math.abs(hydrology.balance.outletAccum + hydrology.balance.sinkAccum - hydrology.cellCount) <= 1e-6
    );

    for (let start = 0; start < hydrology.cellCount; start++) {
      const seen = new Set();
      let current = start;
      while (current >= 0) {
        assert.ok(!seen.has(current), `cycle détecté depuis ${start}`);
        seen.add(current);
        current = hydrology.down[current];
      }
    }
  }
});

test("V2 hydrologie: dépressions ouvertes, fermées et artefacts", () => {
  const size = 9;
  const openSurface = makeSurface(size, (x) => 10 - x * 0.3);
  for (const [x, y] of [[3, 3], [3, 4], [4, 3], [4, 4]]) {
    openSurface[y * size + x] -= 2;
  }

  const open = computeHydrology({ surface: openSurface, size, cellMeters: 1 });
  const openValidation = validateHydrology(open);
  assert.ok(openValidation.ok, JSON.stringify(openValidation.issues));
  const overflow = open.depressions.find((depression) => depression.type === "overflow");
  assert.ok(overflow, "dépression avec débordement absente");
  assert.ok(overflow.volume > 0);
  assert.ok(overflow.spillElevation > open.surface[overflow.cells[0]]);
  assert.ok(overflow.outletCell != null);
  assert.equal(open.depressionMask[overflow.cells[0]], 1);
  assert.equal(open.balance.sinkAccum, 0);

  const closed = computeHydrology({
    surface: openSurface,
    size,
    cellMeters: 1,
    boundary: "closed",
  });
  const closedValidation = validateHydrology(closed);
  assert.ok(closedValidation.ok, JSON.stringify(closedValidation.issues));
  const closedDepression = closed.depressions.find((depression) => depression.type === "closed");
  assert.ok(closedDepression, "dépression fermée absente");
  assert.equal(closedDepression.outletCell, null);
  assert.equal(closedDepression.volumeKnown, false);
  assert.ok(closed.balance.sinkAccum > 0);
  assert.equal(closed.outlets.length, 0);
  assert.equal(closed.depressionMask[closedDepression.cells[0]], 1);

  const artifactSurface = makeSurface(size, (x) => 10 - x * 0.3);
  const centerX = 4;
  const centerY = 4;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      artifactSurface[(centerY + dy) * size + centerX + dx] += 1;
    }
  }
  const artifact = computeHydrology({ surface: artifactSurface, size, cellMeters: 1 });
  assert.ok(artifact.metrics.artifactDepressionCount > 0, "artefact non détecté");
  assert.ok(
    artifact.depressions.some(
      (depression) => depression.type === "artifact" && depression.retainsWater === false
    )
  );
});

test("V2 hydrologie: capture et conservation de l'historique après érosion", () => {
  const size = 9;
  const bedrock = makeCaptureBedrock(size);
  const geology = makeGeologyFromSurface(bedrock, size);
  const saddle = 3 * size + 3;
  geology.addDeposit(saddle, {
    period: 1,
    process: PROCESS.OVERBANK,
    litho: LITHO.SILT,
    thickness: 0.5,
    porosity: 0.3,
    goldFine: 0,
    goldCoarse: 0,
  });

  const hydrology = new HydrologyState({
    geology,
    cellMeters: 1,
    boundary: "closed",
    outlets: makeEdgeOutlets(size),
  });
  const first = hydrology.recompute({ period: 1, reason: "initiale" });
  assert.equal(first.recomputed, true);
  assert.equal(first.record.changes.first, true);
  assert.equal(hydrology.getHistory().length, 1);
  assert.ok(Math.abs(first.record.fields.surface[saddle] - 10.2) <= 1e-5);

  const skipped = hydrology.recompute({ period: 1, reason: "répétition" });
  assert.equal(skipped.recomputed, false);
  assert.equal(hydrology.getHistory().length, 1);

  geology.erode(saddle, 0.5, { period: 2, reason: "abaissement du col" });
  const second = hydrology.recompute({ period: 2, reason: "après érosion" });
  assert.equal(second.recomputed, true);
  assert.equal(second.record.changes.first, false);
  assert.equal(hydrology.getHistory().length, 2);
  assert.ok(second.record.eventId > first.record.eventId);
  assert.ok(Math.abs(second.record.fields.surface[saddle] - 9.7) <= 1e-5);
  assert.ok(second.record.changes.changedFlowCellCount > 0);
  assert.ok(second.record.changes.watershedChangedCellCount > 0);
  assert.ok(second.record.changes.captureCells.length > 0);
  assert.notDeepEqual(
    Array.from(first.record.fields.down),
    Array.from(second.record.fields.down)
  );
  assert.equal(geology.events.get(second.record.eventId).type, EVENT_TYPE.HYDROLOGY);
  assert.equal(hydrology.getNetwork(1), first.record);
  assert.equal(hydrology.getNetwork(2), second.record);
  const validation = hydrology.validate();
  assert.ok(validation.ok, JSON.stringify(validation.issues));

  const alternative = new HydrologyState({
    geology,
    cellMeters: 1,
    boundary: "closed",
    outlets: makeEdgeOutlets(size),
  });
  alternative.recompute({ period: 1 });
  const changedOptions = alternative.recompute({ period: 1, boundary: "open" });
  assert.equal(changedOptions.recomputed, true);
});

test("V2 érosion M3: le plan suit l'hydrologie, la pente et le débit", () => {
  const size = 7;
  const geology = makeGeologyFromSurface(
    makeSurface(size, (x, y) => 20 - x * 1.5 - y * 0.2),
    size,
    4
  );
  const hydrology = computeHydrology({
    surface: geology.surface,
    size,
    cellMeters: 4,
    channelThreshold: 1,
  });
  const planA = computeErosionPlan({ geology, hydrology });
  const planB = computeErosionPlan({ geology, hydrology });

  assert.ok(planA.cells.length > 0, "aucune cellule érosive planifiée");
  assert.deepEqual(planA.cells, planB.cells);
  for (const entry of planA.cells) {
    assert.ok(hydrology.network.mask[entry.cell], "cellule hors réseau");
    assert.equal(entry.receiver, hydrology.down[entry.cell]);
    assert.ok(entry.slope > 0, "pente non positive");
    assert.ok(entry.discharge > 0, "débit non positif");
    assert.ok(entry.power > 0, "puissance non positive");
  }
});

test("V2 érosion M3: meubles et roche mère répondent différemment", () => {
  const size = 5;
  const bedrock = makeSurface(size, (x, y) => 20 - x * 2 - y * 0.2);
  const soft = makeGeologyFromSurface(bedrock, size, 4);
  const hard = makeGeologyFromSurface(bedrock, size, 4);
  for (let cell = 0; cell < size * size; cell++) {
    soft.addDeposit(cell, {
      period: 1,
      process: PROCESS.CHANNEL,
      litho: LITHO.SAND,
      thickness: 10,
      porosity: 0.3,
      goldFine: 1,
      goldCoarse: 0.5,
    });
  }

  const hydrologySoft = computeHydrology({
    surface: soft.surface,
    size,
    cellMeters: 4,
    channelThreshold: 1,
  });
  const hydrologyHard = computeHydrology({
    surface: hard.surface,
    size,
    cellMeters: 4,
    channelThreshold: 1,
  });
  const options = {
    baseDepth: 1,
    maxDepthPerPeriod: 1,
    maxBedrockDepthPerPeriod: 0.2,
  };
  const softResult = erodeTerrain({
    geology: soft,
    hydrology: hydrologySoft,
    period: 1,
    options,
  });
  const hardResult = erodeTerrain({
    geology: hard,
    hydrology: hydrologyHard,
    period: 1,
    options,
  });

  assert.ok(softResult.materials.length > 0);
  assert.ok(hardResult.materials.length > 0);
  assert.ok(
    softResult.materials.every(
      (material) =>
        material.origin === MATERIAL.SEDIMENT &&
        material.grainClass === GRAIN_CLASS.SAND
    )
  );
  assert.ok(
    hardResult.materials.every(
      (material) =>
        material.origin === MATERIAL.BEDROCK &&
        material.grainClass === GRAIN_CLASS.ROCK &&
        material.goldFine === 0 &&
        material.goldCoarse === 0
    )
  );
  assert.ok(
    softResult.stats.bulkVolume > hardResult.stats.bulkVolume,
    "les meubles devraient produire plus de volume que la roche mère"
  );
});

test("V2 érosion M3: partiel, complet et multi-strates du haut vers le bas", () => {
  const size = 3;
  const geology = makeGeologyState(size);
  const cell = 4;
  addThreeStrata(geology, cell);
  const hydrology = computeHydrology({
    surface: geology.surface,
    size,
    cellMeters: 4,
    channelThreshold: 1,
  });
  const config = makeErosionConfig({ maxBedrockDepthPerPeriod: 0 });
  const plan = (power) => ({
    cells: [{ cell, power, receiver: -1, slope: 1, discharge: 1 }],
    config,
  });

  const first = applyErosionPlan({
    geology,
    hydrology,
    plan: plan(0.5),
    period: 3,
  });
  assert.equal(first.results.length, 1);
  assert.ok(Math.abs(first.results[0].strataDepth - 0.5) <= TOLERANCE.thickness);
  assert.equal(first.materials.length, 1);
  assert.equal(first.materials[0].litho, LITHO.SAND);
  assert.equal(first.materials[0].partial, true);
  assert.equal(first.materials[0].mechanism, EROSION_MECHANISM.VERTICAL);

  const second = applyErosionPlan({
    geology,
    hydrology,
    plan: plan(1.5),
    period: 3,
  });
  assert.equal(second.materials.length, 1);
  assert.equal(second.materials[0].litho, LITHO.SAND);
  assert.equal(second.materials[0].partial, true);
  assert.ok(
    Math.abs(second.results[0].strataDepth - 1.5) <= TOLERANCE.thickness
  );

  const third = applyErosionPlan({
    geology,
    hydrology,
    plan: plan(5),
    period: 3,
  });
  assert.equal(third.results.length, 1);
  assert.ok(third.results[0].strataDepth > 3);
  assert.equal(third.materials.length, 3);
  assert.deepEqual(
    third.materials.map((material) => material.litho),
    [LITHO.SAND, LITHO.SILT, LITHO.GRAVEL]
  );
  assert.deepEqual(
    third.materials.map((material) => material.partial),
    [false, false, true]
  );
  assert.ok(
    geology.strata.totalThickness(cell) > 0 &&
      geology.strata.totalThickness(cell) < 1
  );
  assert.ok(third.results[0].surfaceAfter < third.results[0].surfaceBefore);
});

test("V2 érosion M3: relief, surface et réseau restent cohérents", () => {
  const size = 7;
  const geology = makeGeologyFromSurface(
    makeSurface(size, (x, y) => 20 - x * 1.2 - y * 0.15),
    size,
    4
  );
  for (let cell = 0; cell < size * size; cell++) {
    geology.addDeposit(cell, {
      period: 1,
      process: PROCESS.CHANNEL,
      litho: LITHO.SAND,
      thickness: 1,
      porosity: 0.3,
      goldFine: 0.5,
      goldCoarse: 0.25,
    });
  }
  const state = new ErosionState({
    geology,
    hydrologyOptions: {
      cellMeters: 4,
      boundary: "open",
      channelThreshold: 1,
    },
  });
  const out = state.erodePeriod({ period: 1, reason: "test relief" });

  assert.ok(out.result.results.length > 0);
  assert.equal(out.record.hydrologyRecomputed, true);
  for (const result of out.result.results) {
    assert.ok(result.surfaceAfter < result.surfaceBefore);
    assert.ok(
      Math.abs(geology.surface[result.cell] - geology.computeSurface(result.cell)) <=
        TOLERANCE.altitude
    );
  }
  assert.ok(geology.validate().ok, JSON.stringify(geology.validate().issues));
  assert.ok(state.hydrology.validate().ok);
  assert.ok(state.validate().ok, JSON.stringify(state.validate().issues));
  assert.equal(state.hydrology.currentPeriod, 1);
});

test("V2 érosion M3: conservation volumes, masses, or et traçabilité", () => {
  const size = 7;
  const geology = makeGeologyFromSurface(
    makeSurface(size, (x, y) => 20 - x * 1.5 - y * 0.2),
    size,
    4
  );
  for (let cell = 0; cell < size * size; cell++) {
    geology.addDeposit(cell, {
      period: 1,
      process: PROCESS.CHANNEL,
      litho: LITHO.SAND,
      thickness: 1.5,
      porosity: 0.3,
      goldFine: 1,
      goldCoarse: 0.5,
    });
  }
  const state = new ErosionState({
    geology,
    hydrologyOptions: {
      cellMeters: 4,
      boundary: "open",
      channelThreshold: 1,
    },
  });
  const out = state.erodePeriod({ period: 1, reason: "test conservation" });
  const ledger = state.getSediment();
  const totals = ledger.totals();

  assert.ok(ledger.length > 0);
  assert.ok(
    Math.abs(totals.bulkVolume - out.result.stats.bulkVolume) <=
      TOLERANCE.volume
  );
  assert.ok(Math.abs(totals.mass - out.result.stats.mass) <= TOLERANCE.mass);
  assert.ok(
    Math.abs(totals.goldFine - out.result.stats.goldFine) <= TOLERANCE.gold
  );
  assert.ok(
    Math.abs(totals.goldCoarse - out.result.stats.goldCoarse) <= TOLERANCE.gold
  );
  assert.ok(
    Math.abs(
      totals.bulkVolume -
        (geology.budgets.sediment.erodedBulkVolume +
          geology.budgets.bedrock.erodedBulkVolume)
    ) <= TOLERANCE.volume
  );
  assert.ok(
    Math.abs(totals.goldFine - geology.budgets.gold.erodedFine) <=
      TOLERANCE.gold
  );
  assert.ok(
    Math.abs(totals.goldCoarse - geology.budgets.gold.erodedCoarse) <=
      TOLERANCE.gold
  );

  const bedrockTotals = totals.byOrigin.find(
    (entry) => entry.key === MATERIAL.BEDROCK
  );
  assert.ok(bedrockTotals);
  assert.ok(
    Math.abs(bedrockTotals.mass - geology.budgets.bedrock.erodedMass) <=
      TOLERANCE.mass
  );

  ledger.forEach((record) => {
    assert.ok(record.eventId >= 0);
    assert.ok(geology.events.get(record.eventId), "événement absent");
    assert.equal(record.period, 1);
    assert.ok(record.cell >= 0 && record.cell < size * size);
    assert.ok(record.origin === MATERIAL.SEDIMENT || record.origin === MATERIAL.BEDROCK);
    assert.ok(record.grainClass >= 0 && record.grainClass <= GRAIN_CLASS.MIXED);
    assert.ok(
      record.mechanism === EROSION_MECHANISM.VERTICAL ||
        record.mechanism === EROSION_MECHANISM.LATERAL
    );
    assert.ok(Number.isFinite(record.bulkVolume) && record.bulkVolume >= 0);
    assert.ok(Number.isFinite(record.solidVolume) && record.solidVolume >= 0);
    assert.ok(
      record.solidVolume <= record.bulkVolume + TOLERANCE.volume,
      "volume solide supérieur au volume en place"
    );
    assert.ok(Number.isFinite(record.mass) && record.mass >= 0);
    assert.ok(Number.isFinite(record.goldFine) && record.goldFine >= 0);
    assert.ok(Number.isFinite(record.goldCoarse) && record.goldCoarse >= 0);
    if (record.origin === MATERIAL.BEDROCK) {
      assert.equal(record.goldFine, 0);
      assert.equal(record.goldCoarse, 0);
    }
  });

  const validation = state.validate();
  assert.ok(validation.ok, JSON.stringify(validation.issues));
  assert.ok(validation.totals.count > 0);
});

test("V2 érosion M3: déterminisme et stabilité sur plusieurs événements", () => {
  const size = 7;
  const build = () => {
    const geology = makeGeologyFromSurface(
      makeSurface(size, (x, y) => 20 - x * 1.2 - y * 0.15),
      size,
      4
    );
    for (let cell = 0; cell < size * size; cell++) {
      geology.addDeposit(cell, {
        period: 1,
        process: PROCESS.CHANNEL,
        litho: LITHO.SAND,
        thickness: 1,
        porosity: 0.3,
        goldFine: 1,
        goldCoarse: 0.5,
      });
    }
    return {
      geology,
      state: new ErosionState({
        geology,
        hydrologyOptions: {
          cellMeters: 4,
          boundary: "open",
          channelThreshold: 1,
        },
      }),
    };
  };

  const a = build();
  const b = build();
  const target = 4 * size + 4;
  for (const period of [1, 2, 3]) {
    a.state.erodePeriod({ period, reason: `période ${period}` });
    b.state.erodePeriod({ period, reason: `période ${period}` });
    if (period < 3) {
      for (const scenario of [a, b]) {
        scenario.geology.addDeposit(target, {
          period: period + 1,
          process: PROCESS.OVERBANK,
          litho: LITHO.SILT,
          thickness: 0.5,
          porosity: 0.4,
          goldFine: 0.2,
          goldCoarse: 0.1,
        });
      }
    }
  }

  assert.deepEqual(a.state.snapshot(), b.state.snapshot());
  assert.equal(a.state.getHistory().length, 3);
  assert.ok(a.state.validate().ok, JSON.stringify(a.state.validate().issues));
  assert.ok(b.state.validate().ok, JSON.stringify(b.state.validate().issues));
  for (const value of a.geology.surface) assert.ok(Number.isFinite(value));
});

test("V2 érosion M3: érosion latérale sous conditions, hors réseau", () => {
  const size = 3;
  const bedrock = new Float32Array(size * size).fill(10);
  bedrock[3] = 12;
  const geology = new GeologyState({ size, cellMeters: 1, bedrockTop: bedrock });
  geology.addDeposit(4, {
    period: 1,
    process: PROCESS.CHANNEL,
    litho: LITHO.SAND,
    thickness: 2,
    porosity: 0.2,
    goldFine: 1,
    goldCoarse: 0,
  });
  geology.addDeposit(3, {
    period: 1,
    process: PROCESS.CHANNEL,
    litho: LITHO.SAND,
    thickness: 2,
    porosity: 0.2,
    goldFine: 2,
    goldCoarse: 0,
  });

  const mask = new Uint8Array(size * size);
  mask[4] = 1;
  const hydrology = {
    size,
    cellCount: size * size,
    cellMeters: 1,
    cellArea: 1,
    filled: geology.surface,
    down: new Int32Array(size * size).fill(-1),
    discharge: new Float64Array(size * size).fill(1),
    network: { mask },
  };
  const config = makeErosionConfig({
    maxDepthPerPeriod: 2,
    maxBedrockDepthPerPeriod: 2,
    minStreamPower: 0.01,
    lateralFraction: 0.1,
    lateralMinBankHeight: 0.25,
    maxLateralDepthPerPeriod: 0.5,
    maxLateralBedrockDepthPerPeriod: 0.05,
  });
  const bankBefore = geology.surface[3];
  const applied = applyErosionPlan({
    geology,
    hydrology,
    plan: {
      cells: [{ cell: 4, power: 1, receiver: -1, slope: 1, discharge: 1 }],
      config,
    },
    period: 1,
  });

  assert.equal(applied.results.length, 1);
  assert.ok(applied.results[0].removedDepth > 0);
  assert.equal(applied.lateralResults.length, 1);
  const lateral = applied.lateralResults[0];
  assert.equal(lateral.cell, 3);
  assert.ok(lateral.removedDepth > 0);
  assert.ok(lateral.removedDepth <= 0.5 + TOLERANCE.thickness);
  assert.ok(
    lateral.materials.length > 0 &&
      lateral.materials.every(
        (material) =>
          material.cell === 3 &&
          material.mechanism === EROSION_MECHANISM.LATERAL
      )
  );
  assert.ok(geology.surface[3] < bankBefore);
  assert.equal(mask[3], 0);
});

test("V2 érosion M3: plusieurs topographies et cas limites", () => {
  const size = 7;
  const surfaces = [
    ["plate", makeSurface(size, () => 10)],
    ["pente", makeSurface(size, (x, y) => 10 - x * 1.5 - y * 0.1)],
    [
      "cuvette",
      makeSurface(size, (x, y) => 10 + Math.max(0, 2 - Math.abs(x - 3) - Math.abs(y - 3))),
    ],
    [
      "crête",
      makeSurface(size, (x, y) => 10 - Math.abs(x - 3) - Math.abs(y - 3)),
    ],
  ];

  for (const [name, surface] of surfaces) {
    const geology = makeGeologyFromSurface(surface, size, 1);
    for (let cell = 0; cell < size * size; cell++) {
      geology.addDeposit(cell, {
        period: 1,
        process: PROCESS.CHANNEL,
        litho: LITHO.SAND,
        thickness: 1,
        porosity: 0.3,
        goldFine: 0.5,
        goldCoarse: 0.25,
      });
    }
    const state = new ErosionState({
      geology,
      hydrologyOptions: {
        boundary: "closed",
        outlets: makeEdgeOutlets(size),
        channelThreshold: 1,
      },
    });
    state.erodePeriod({ period: 1, reason: name });
    const validation = state.validate();
    assert.ok(validation.ok, `${name}: ${JSON.stringify(validation.issues)}`);
    for (const value of geology.surface) {
      assert.ok(Number.isFinite(value), `${name}: surface non finie`);
    }
  }

  const geology = makeGeologyFromSurface(
    makeSurface(size, (x, y) => 10 - x * 1.5 - y * 0.1),
    size,
    1
  );
  const options = { hydrologyOptions: { boundary: "open", channelThreshold: 1 } };
  assert.throws(
    () =>
      new ErosionState({
        geology,
        ...options,
        erosionOptions: { maxDepthPerPeriod: -1 },
      }).erodePeriod({ period: 1 }),
    /maxDepthPerPeriod/
  );
  assert.throws(
    () =>
      new ErosionState({
        geology,
        ...options,
        erosionOptions: { lateralFraction: 2 },
      }).erodePeriod({ period: 1 }),
    /lateralFraction/
  );
  assert.throws(
    () =>
      new ErosionState({
        geology,
        ...options,
        erosionOptions: { referenceSlope: 0 },
      }).erodePeriod({ period: 1 }),
    /referenceSlope/
  );
});

test("V2 érosion M3: registre sédimentaire exploitable par M4", () => {
  const size = 5;
  const geology = makeGeologyFromSurface(
    makeSurface(size, (x, y) => 20 - x * 1.5 - y * 0.2),
    size,
    4
  );
  for (let cell = 0; cell < size * size; cell++) {
    geology.addDeposit(cell, {
      period: 1,
      process: PROCESS.CHANNEL,
      litho: LITHO.SAND,
      thickness: 1,
      porosity: 0.3,
      goldFine: 1,
      goldCoarse: 0.5,
    });
  }
  const state = new ErosionState({
    geology,
    hydrologyOptions: {
      cellMeters: 4,
      boundary: "open",
      channelThreshold: 1,
    },
  });
  state.erodePeriod({ period: 1, reason: "M4" });
  const ledger = state.getSediment();
  const snapshot = ledger.snapshot();
  const totals = ledger.totals();

  assert.ok(snapshot.byEvent.length > 0);
  assert.ok(totals.byOrigin.length > 0);
  assert.ok(totals.byGrainClass.length > 0);
  for (const entry of snapshot.byEvent) {
    assert.ok(geology.events.get(entry.eventId));
    assert.ok(entry.count > 0);
    assert.ok(entry.bulkVolume >= 0);
    assert.ok(Number.isFinite(entry.mass));
  }
  const first = ledger.record(0);
  const byCell = ledger.byCell(first.cell);
  const byEvent = ledger.byEvent(first.eventId);
  assert.ok(byCell.length > 0);
  assert.ok(byEvent.length > 0);
  assert.ok(byCell.every((record) => record.cell === first.cell));
  assert.ok(byEvent.every((record) => record.eventId === first.eventId));

  const empty = new SedimentLedger();
  assert.equal(empty.length, 0);
  assert.ok(empty.validate().ok);
  assert.equal(empty.totals().count, 0);
});


test("V2 sédimentation M4: capacité dépend du débit, de la pente et de la granulométrie", () => {
  const size = 7;
  const gentle = computeHydrology({
    surface: makePlanarSurface(size, 0.01),
    size,
    cellMeters: 1,
    boundary: "open",
    channelThreshold: 1,
  });
  const steep = computeHydrology({
    surface: makePlanarSurface(size, 0.1),
    size,
    cellMeters: 1,
    boundary: "open",
    channelThreshold: 1,
  });
  const options = { referenceDischarge: 1, referenceSlope: 0.02 };
  const upstream = computeTransportCapacity({
    hydrology: gentle,
    cell: 24,
    grainClass: GRAIN_CLASS.SAND,
    options,
  });
  const downstream = computeTransportCapacity({
    hydrology: gentle,
    cell: 26,
    grainClass: GRAIN_CLASS.SAND,
    options,
  });
  const steepUpstream = computeTransportCapacity({
    hydrology: steep,
    cell: 24,
    grainClass: GRAIN_CLASS.SAND,
    options,
  });

  assert.ok(upstream.capacity > 0);
  assert.ok(
    downstream.capacity > upstream.capacity,
    "la capacité doit augmenter avec le débit aval"
  );
  assert.ok(
    steepUpstream.capacity > upstream.capacity,
    "la capacité doit augmenter avec la pente"
  );

  const capacities = [
    GRAIN_CLASS.GRAVEL,
    GRAIN_CLASS.SAND,
    GRAIN_CLASS.SILT,
    GRAIN_CLASS.CLAY,
  ].map(
    (grainClass) =>
      computeTransportCapacity({
        hydrology: gentle,
        cell: 24,
        grainClass,
        options,
      }).capacity
  );
  assert.ok(capacities[0] < capacities[1]);
  assert.ok(capacities[1] < capacities[2]);
  assert.ok(capacities[2] < capacities[3]);

  const gravel = computeTransportCapacity({
    hydrology: gentle,
    cell: 24,
    grainClass: GRAIN_CLASS.GRAVEL,
    options,
  });
  const silt = computeTransportCapacity({
    hydrology: gentle,
    cell: 24,
    grainClass: GRAIN_CLASS.SILT,
    options,
  });
  assert.equal(gravel.mode, TRANSPORT_MODE.BEDLOAD);
  assert.equal(silt.mode, TRANSPORT_MODE.SUSPENSION);
  assert.equal(SEDIMENTATION_DEFAULTS.referenceSlope, 0.02);

  const doubled = computeTransportCapacity({
    hydrology: gentle,
    cell: 24,
    grainClass: GRAIN_CLASS.SAND,
    options: { ...options, referenceThickness: 2 },
  });
  assert.ok(
    Math.abs(doubled.capacity - upstream.capacity * 2) <= TOLERANCE.relative * 10
  );
});

test("V2 sédimentation M4: le transport suit le réseau et trie fin/grossier", () => {
  const size = 7;
  const geology = makeGeologyFromSurface(makePlanarSurface(size, 0.05), size, 1);
  const hydrology = new HydrologyState({
    geology,
    boundary: "open",
    channelThreshold: 1,
  });
  hydrology.recompute({ period: 1 });

  const sediment = new SedimentLedger();
  pushSedimentRecord(sediment, {
    eventId: 0,
    period: 1,
    cell: 24,
    litho: LITHO.GRAVEL,
    grainClass: GRAIN_CLASS.GRAVEL,
  });
  pushSedimentRecord(sediment, {
    eventId: 1,
    period: 1,
    cell: 24,
    litho: LITHO.SILT,
    grainClass: GRAIN_CLASS.SILT,
  });

  const state = new SedimentationState({
    geology,
    hydrologyState: hydrology,
    sediment,
    transportOptions: { referenceDischarge: 1, referenceSlope: 0.05 },
  });
  const beforeSurface = geology.surface[24];
  const out = state.depositPeriod({ period: 1, maxTravelSteps: 1 });
  const packets = state.getTransport().snapshot().packets;
  const gravel = packets.find(
    (packet) => packet.grainClass === GRAIN_CLASS.GRAVEL
  );
  const silt = packets.find((packet) => packet.grainClass === GRAIN_CLASS.SILT);

  assert.ok(gravel && silt);
  assert.equal(gravel.transportMode, TRANSPORT_MODE.BEDLOAD);
  assert.equal(silt.transportMode, TRANSPORT_MODE.SUSPENSION);
  assert.ok(
    gravel.deposited.solidVolume > silt.deposited.solidVolume,
    "le gravier doit se déposer avant le limon"
  );
  assert.ok(
    silt.remaining.solidVolume > gravel.remaining.solidVolume,
    "le limon doit rester plus mobile"
  );
  assert.equal(gravel.depositCell, 24);
  assert.equal(silt.depositCell, null);
  assert.equal(gravel.currentCell, 25);
  assert.equal(silt.currentCell, 25);
  assert.ok(
    isOnDownstreamPath(out.hydrologyBefore.hydrology, 24, gravel.depositCell)
  );
  assert.ok(
    isOnDownstreamPath(out.hydrologyBefore.hydrology, 24, gravel.currentCell)
  );
  assert.ok(geology.surface[24] > beforeSurface + TOLERANCE.thickness);
  assert.ok(out.record.depositsCount >= 1);
  assert.equal(out.record.hydrologyRecomputed, true);
  assert.ok(state.validate().ok, JSON.stringify(state.validate().issues));
});

test("V2 sédimentation M4: dépôts de faible énergie, lacs et bassins fermés", () => {
  const size = 5;
  const geology = makeGeologyFromSurface(makeBowlSurface(size), size, 1);
  const hydrology = new HydrologyState({
    geology,
    boundary: "closed",
    channelThreshold: 1,
  });
  hydrology.recompute({ period: 1 });

  const sediment = new SedimentLedger();
  pushSedimentRecord(sediment, {
    eventId: 0,
    period: 1,
    cell: 0,
    litho: LITHO.SAND,
    grainClass: GRAIN_CLASS.SAND,
  });
  pushSedimentRecord(sediment, {
    eventId: 1,
    period: 1,
    cell: 0,
    litho: LITHO.SILT,
    grainClass: GRAIN_CLASS.SILT,
  });

  const state = new SedimentationState({
    geology,
    hydrologyState: hydrology,
    sediment,
    transportOptions: { referenceDischarge: 1, referenceSlope: 0.1 },
  });
  const beforeSurface = geology.surface[12];
  const out = state.depositPeriod({ period: 1, maxTravelSteps: 20 });

  assert.equal(out.record.exportsCount, 0);
  assert.ok(out.record.inTransitBulkVolume <= TOLERANCE.volume);
  assert.equal(out.record.depositsCount, 2);
  for (const deposit of out.deposits) {
    assert.equal(deposit.cell, 12);
    assert.equal(deposit.process, PROCESS.LAKE);
    assert.equal(deposit.environment, "lake");
  }
  assert.ok(geology.surface[12] > beforeSurface + TOLERANCE.thickness);
  assert.equal(out.record.hydrologyRecomputed, true);
  assert.ok(state.validate().ok, JSON.stringify(state.validate().issues));

  const flatSize = 7;
  const flatGeology = makeGeologyFromSurface(
    makePlanarSurface(flatSize, 0.01),
    flatSize,
    1
  );
  const flatSediment = new SedimentLedger();
  pushSedimentRecord(flatSediment, {
    eventId: 0,
    period: 1,
    cell: 24,
    litho: LITHO.SILT,
    grainClass: GRAIN_CLASS.SILT,
  });
  const flatState = new SedimentationState({
    geology: flatGeology,
    hydrologyOptions: { boundary: "open", channelThreshold: 1 },
    sediment: flatSediment,
    transportOptions: {
      referenceDischarge: 1,
      referenceSlope: 0.02,
      referenceThickness: 0.01,
      lowEnergyThreshold: 10,
    },
  });
  const flatOut = flatState.depositPeriod({ period: 1, maxTravelSteps: 20 });
  assert.ok(flatOut.deposits.length > 0);
  assert.ok(
    flatOut.deposits.every(
      (deposit) =>
        deposit.process === PROCESS.OVERBANK &&
        deposit.environment === "overbank"
    )
  );
  assert.ok(flatState.validate().ok, JSON.stringify(flatState.validate().issues));
});

test("V2 sédimentation M4: strates datées, volume, porosité et épaisseur", () => {
  const size = 7;
  const geology = makeGeologyFromSurface(makePlanarSurface(size, 0.08), size, 1);
  for (let cell = 0; cell < size * size; cell++) {
    geology.addDeposit(cell, {
      period: 1,
      process: PROCESS.CHANNEL,
      litho: LITHO.SAND,
      thickness: 1,
      porosity: 0.3,
      goldFine: 1,
      goldCoarse: 0.5,
    });
  }
  const erosion = new ErosionState({
    geology,
    hydrologyOptions: {
      cellMeters: 1,
      boundary: "open",
      channelThreshold: 1,
    },
  });
  const state = new SedimentationState({
    erosionState: erosion,
    transportOptions: { referenceDischarge: 1, referenceSlope: 0.08 },
  });

  erosion.erodePeriod({ period: 1 });
  const out = state.depositPeriod({ period: 1 });
  assert.ok(out.deposits.length > 0);

  for (const deposit of out.deposits) {
    const event = geology.events.get(deposit.eventId);
    assert.ok(event, "événement de dépôt absent");
    assert.equal(event.type, EVENT_TYPE.DEPOSIT);
    assert.equal(event.period, 1);
    assert.ok(event.sourceEventId >= 0);
    assert.equal(event.grainClass, deposit.grainClass);
    assert.ok(event.environment);

    const column = geology.getColumn(deposit.cell);
    const stratum = column.strata.find(
      (entry) => entry.eventId === deposit.eventId
    );
    assert.ok(stratum, "strate déposée absente");
    assert.equal(stratum.period, 1);
    assert.ok(
      Math.abs(stratum.thickness * geology.cellArea - deposit.bulkVolume) <=
        TOLERANCE.volume
    );
    if (deposit.bulkVolume > TOLERANCE.volume) {
      const expectedPorosity = 1 - deposit.solidVolume / deposit.bulkVolume;
      assert.ok(
        Math.abs(stratum.porosity - expectedPorosity) <= TOLERANCE.porosity
      );
    }
    assert.ok(Math.abs(stratum.goldFine - deposit.goldFine) <= TOLERANCE.gold);
    assert.ok(
      Math.abs(stratum.goldCoarse - deposit.goldCoarse) <= TOLERANCE.gold
    );
  }

  for (let cell = 0; cell < geology.cellCount; cell++) {
    const column = geology.getColumn(cell);
    for (let i = 1; i < column.strata.length; i++) {
      assert.ok(column.strata[i].period >= column.strata[i - 1].period);
    }
  }
  assert.ok(state.validate().ok, JSON.stringify(state.validate().issues));
});

test("V2 sédimentation M4: relief modifié et hydrologie recalculée", () => {
  const size = 7;
  const geology = makeGeologyFromSurface(makePlanarSurface(size, 0.08), size, 1);
  for (let cell = 0; cell < size * size; cell++) {
    geology.addDeposit(cell, {
      period: 1,
      process: PROCESS.CHANNEL,
      litho: LITHO.SAND,
      thickness: 1,
      porosity: 0.3,
      goldFine: 1,
      goldCoarse: 0.5,
    });
  }
  const erosion = new ErosionState({
    geology,
    hydrologyOptions: {
      cellMeters: 1,
      boundary: "open",
      channelThreshold: 1,
    },
  });
  const state = new SedimentationState({
    erosionState: erosion,
    transportOptions: { referenceDischarge: 1, referenceSlope: 0.08 },
  });

  erosion.erodePeriod({ period: 1 });
  const beforeSurface = Float32Array.from(geology.surface);
  const beforeHistory = state.getHydrology().getHistory().length;
  const out = state.depositPeriod({ period: 1 });

  assert.equal(out.record.surfaceChanged, true);
  assert.equal(out.record.hydrologyRecomputed, true);
  assert.notEqual(out.record.beforeSurfaceHash, out.record.afterSurfaceHash);
  assert.ok(state.getHydrology().getHistory().length > beforeHistory);
  for (const deposit of out.deposits) {
    if (deposit.thickness <= TOLERANCE.thickness) continue;
    assert.ok(
      geology.surface[deposit.cell] >
        beforeSurface[deposit.cell] + TOLERANCE.thickness
    );
    assert.ok(
      Math.abs(geology.surface[deposit.cell] - geology.computeSurface(deposit.cell)) <=
        TOLERANCE.altitude
    );
  }
  assert.ok(geology.validate().ok, JSON.stringify(geology.validate().issues));
  assert.ok(state.validate().ok, JSON.stringify(state.validate().issues));
});

test("V2 sédimentation M4: conservation matière/or, exports et stocks en transit", () => {
  const size = 7;
  const geology = makeGeologyFromSurface(makePlanarSurface(size, 0.06), size, 1);
  for (let cell = 0; cell < size * size; cell++) {
    geology.addDeposit(cell, {
      period: 1,
      process: PROCESS.CHANNEL,
      litho: LITHO.SAND,
      thickness: 1,
      porosity: 0.3,
      goldFine: 1,
      goldCoarse: 0.5,
    });
  }
  const erosion = new ErosionState({
    geology,
    hydrologyOptions: {
      cellMeters: 1,
      boundary: "open",
      channelThreshold: 1,
    },
  });
  const state = new SedimentationState({
    erosionState: erosion,
    transportOptions: { referenceDischarge: 1, referenceSlope: 0.06 },
  });

  for (const period of [1, 2, 3]) {
    erosion.erodePeriod({ period });
    state.depositPeriod({ period });
    assert.ok(state.validate().ok, JSON.stringify(state.validate().issues));
  }
  const totals = state.getTransport().totals();
  assertTransportConservation(totals, "open");
  assert.ok(totals.deposited.bulkVolume > 0);
  assert.ok(totals.exported.bulkVolume > 0);
  assert.ok(totals.remaining.bulkVolume <= TOLERANCE.volume);
  assert.ok(
    Math.abs(
      state.getSediment().totals().bulkVolume - totals.initial.bulkVolume
    ) <= TOLERANCE.volume
  );

  const bowlGeology = makeGeologyFromSurface(makeBowlSurface(5), 5, 1);
  const bowlSediment = new SedimentLedger();
  pushSedimentRecord(bowlSediment, {
    eventId: 0,
    period: 1,
    cell: 0,
    litho: LITHO.SAND,
    grainClass: GRAIN_CLASS.SAND,
  });
  pushSedimentRecord(bowlSediment, {
    eventId: 1,
    period: 1,
    cell: 0,
    litho: LITHO.SILT,
    grainClass: GRAIN_CLASS.SILT,
  });
  const bowlState = new SedimentationState({
    geology: bowlGeology,
    hydrologyOptions: { boundary: "closed", channelThreshold: 1 },
    sediment: bowlSediment,
    transportOptions: { referenceDischarge: 1, referenceSlope: 0.1 },
  });
  const bowlOut = bowlState.depositPeriod({ period: 1, maxTravelSteps: 20 });
  const bowlTotals = bowlState.getTransport().totals();
  assert.equal(bowlOut.record.exportsCount, 0);
  assert.equal(bowlTotals.exported.bulkVolume, 0);
  assert.ok(bowlTotals.remaining.bulkVolume <= TOLERANCE.volume);
  assertTransportConservation(bowlTotals, "closed");
  assert.ok(bowlState.validate().ok, JSON.stringify(bowlState.validate().issues));

  const transitGeology = makeGeologyFromSurface(
    makePlanarSurface(7, 0.05),
    7,
    1
  );
  const transitSediment = new SedimentLedger();
  pushSedimentRecord(transitSediment, {
    eventId: 0,
    period: 1,
    cell: 24,
    litho: LITHO.SILT,
    grainClass: GRAIN_CLASS.SILT,
  });
  const transitState = new SedimentationState({
    geology: transitGeology,
    hydrologyOptions: { boundary: "open", channelThreshold: 1 },
    sediment: transitSediment,
    transportOptions: { referenceDischarge: 1, referenceSlope: 0.05 },
  });
  const first = transitState.depositPeriod({ period: 1, maxTravelSteps: 1 });
  assert.ok(first.record.inTransitBulkVolume > 0);
  transitState.depositPeriod({ period: 2, maxTravelSteps: 20 });
  const transitTotals = transitState.getTransport().totals();
  assertTransportConservation(transitTotals, "transit");
  assert.ok(transitState.validate().ok, JSON.stringify(transitState.validate().issues));
});

test("V2 sédimentation M4: déterminisme multi-événements et plusieurs topographies", () => {
  const build = (surface) => {
    const size = 7;
    const geology = makeGeologyFromSurface(surface, size, 1);
    for (let cell = 0; cell < size * size; cell++) {
      geology.addDeposit(cell, {
        period: 1,
        process: PROCESS.CHANNEL,
        litho: LITHO.SAND,
        thickness: 1,
        porosity: 0.3,
        goldFine: 1,
        goldCoarse: 0.5,
      });
    }
    const erosion = new ErosionState({
      geology,
      hydrologyOptions: {
        cellMeters: 1,
        boundary: "open",
        channelThreshold: 1,
      },
    });
    const state = new SedimentationState({
      erosionState: erosion,
      transportOptions: { referenceDischarge: 1, referenceSlope: 0.05 },
    });
    for (const period of [1, 2, 3]) {
      erosion.erodePeriod({ period });
      state.depositPeriod({ period });
    }
    return { geology, state };
  };

  const first = build(makePlanarSurface(7, 0.05));
  const second = build(makePlanarSurface(7, 0.05));
  const other = build(makePlanarSurface(7, 0.09));

  assert.deepEqual(first.state.snapshot(), second.state.snapshot());
  assert.notDeepEqual(first.state.snapshot(), other.state.snapshot());
  for (const scenario of [first, other]) {
    assert.equal(scenario.state.getHistory().length, 3);
    assert.ok(
      scenario.state.validate().ok,
      JSON.stringify(scenario.state.validate().issues)
    );
    for (const value of scenario.geology.surface) {
      assert.ok(Number.isFinite(value));
    }
    for (let cell = 0; cell < scenario.geology.cellCount; cell++) {
      const column = scenario.geology.getColumn(cell);
      for (let i = 1; i < column.strata.length; i++) {
        assert.ok(column.strata[i].period >= column.strata[i - 1].period);
      }
    }
  }
});

test("V2 sédimentation M4: historique et interface M5", () => {
  const size = 7;
  const geology = makeGeologyFromSurface(makePlanarSurface(size, 0.07), size, 1);
  for (let cell = 0; cell < size * size; cell++) {
    geology.addDeposit(cell, {
      period: 1,
      process: PROCESS.CHANNEL,
      litho: LITHO.SAND,
      thickness: 1,
      porosity: 0.3,
      goldFine: 1,
      goldCoarse: 0.5,
    });
  }
  const erosion = new ErosionState({
    geology,
    hydrologyOptions: {
      cellMeters: 1,
      boundary: "open",
      channelThreshold: 1,
    },
  });
  const state = new SedimentationState({
    erosionState: erosion,
    transportOptions: { referenceDischarge: 1, referenceSlope: 0.07 },
  });

  for (const period of [1, 2]) {
    erosion.erodePeriod({ period });
    state.depositPeriod({ period });
  }

  const history = state.getHistory();
  assert.equal(history.length, 2);
  for (const record of history) {
    const event = geology.events.get(record.eventId);
    assert.ok(event);
    assert.equal(event.type, EVENT_TYPE.SEDIMENT_TRANSPORT);
    assert.equal(event.period, record.period);
    assert.ok(Array.isArray(record.depositEventIds));
    for (const eventId of record.depositEventIds) {
      const depositEvent = geology.events.get(eventId);
      assert.ok(depositEvent);
      assert.equal(depositEvent.type, EVENT_TYPE.DEPOSIT);
      assert.ok(depositEvent.sourceEventId >= 0);
      assert.ok(depositEvent.grainClass >= 0);
      assert.ok(depositEvent.environment);
    }
    for (const eventId of record.exportEventIds) {
      const exportEvent = geology.events.get(eventId);
      assert.ok(exportEvent);
      assert.equal(exportEvent.type, EVENT_TYPE.SEDIMENT_EXPORT);
    }
  }

  const snapshot = state.snapshot();
  assert.ok(snapshot.transport);
  assert.ok(snapshot.sediment);
  assert.ok(snapshot.hydrology);
  assert.ok(snapshot.geologyTotals);
  assert.ok(snapshot.budgets);
  assert.equal(state.getSediment(), erosion.getSediment());
  assert.equal(state.getHydrology(), erosion.getHydrology());
  assert.ok(state.getCurrent().routing);
  assert.ok(Array.isArray(state.getCurrent().deposits));
  assert.equal(state.getCurrent().deposits.length, history.at(-1).depositsCount);
  assert.ok(state.getCurrent().exports.length >= 0);

  const totals = state.getTransport().totals();
  assert.ok(totals.byGrainClass.length > 0);
  assert.ok(totals.byOrigin.some((entry) => entry.key === MATERIAL.SEDIMENT));

  // GRM-GEO-02A (D-25): the period-1 basin now fills to its spill level and
  // becomes flat, so period 2 may legitimately be inactive. Check the dated
  // deposit → stratum link on the latest period that deposited material.
  const record = history.findLast((entry) => entry.depositEventIds.length > 0);
  assert.ok(record);
  const deposit = geology.events.get(record.depositEventIds[0]);
  const column = geology.getColumn(deposit.cell);
  const stratum = column.strata.find(
    (entry) => entry.eventId === deposit.id
  );
  assert.ok(stratum);
  assert.equal(stratum.period, record.period);
});

test("V2 géomorphologie M5: détecte un paléochenal abandonné depuis l'historique hydrologique", () => {
  const { state, geology, cells } = makeM5Scenario();
  const result = state.analyzePeriod({ period: 2 });

  assert.equal(result.createdPaleochannels, 1);
  assert.equal(result.createdTerraces, 1);
  const paleochannels = state.getPaleochannels();
  assert.equal(paleochannels.length, 1);
  const paleochannel = paleochannels[0];
  assert.deepEqual(paleochannel.cells, cells);
  assert.deepEqual(paleochannel.path, cells);
  assert.equal(paleochannel.area, 3);
  assert.equal(paleochannel.length, 2);
  assert.equal(paleochannel.width, 1.5);
  assert.deepEqual(paleochannel.centroid, { x: 1, y: 2 });
  assert.equal(paleochannel.activeFrom, 1);
  assert.equal(paleochannel.activeTo, 1);
  assert.equal(paleochannel.abandonedPeriod, 2);
  assert.equal(paleochannel.age, 1);
  assert.equal(paleochannel.cause, "capture");
  assert.equal(paleochannel.status, GEOMORPHIC_STATUS.VISIBLE);
  assert.equal(paleochannel.preservation, "preserved");
  assert.equal(paleochannel.preservedFraction, 1);
  assert.equal(paleochannel.bodyEventIds.length, 3);
  assert.deepEqual(paleochannel.gravelCells, cells);
  assert.deepEqual(paleochannel.bedrockContactCells, cells);
  assert.equal(paleochannel.bodyTopAltitude, 2);
  assert.equal(paleochannel.bodyBottomAltitude, 0);
  assert.equal(paleochannel.bodyThickness, 2);
  assert.equal(paleochannel.goldFine, 3);
  assert.equal(paleochannel.goldCoarse, 1.5);

  const event = geology.events.get(paleochannel.eventId);
  assert.ok(event);
  assert.equal(event.type, EVENT_TYPE.PALEOCHANNEL);
  assert.equal(event.period, 2);
  assert.equal(event.cause, "capture");
  assert.deepEqual(event.cells, cells);
  assert.ok(event.flowChangedCells.includes(10));
  assert.ok(event.basinChangedCells.includes(10));
  assert.ok(state.validate().ok, JSON.stringify(state.validate().issues));
});

test("V2 géomorphologie M5: s'intègre à l'historique hydrologique réel", () => {
  const size = 7;
  const geology = makeGeologyFromSurface(makePlanarSurface(size, 0.2), size, 1);
  const hydrology = new HydrologyState({ geology, channelThreshold: 5 });
  hydrology.recompute({ period: 1, reason: "initiale" });
  const activeBefore = Array.from(hydrology.current.network.mask)
    .map((value, cell) => (value ? cell : -1))
    .filter((cell) => cell >= 0);
  assert.equal(activeBefore.length, 3);
  for (const cell of activeBefore) {
    geology.addDeposit(cell, {
      period: 1,
      process: PROCESS.CHANNEL,
      litho: LITHO.GRAVEL,
      thickness: 1,
      porosity: 0.2,
      goldFine: 1,
      goldCoarse: 0.5,
    });
  }
  for (let y = 0; y < size; y++) {
    geology.addDeposit(y * size + 3, {
      period: 2,
      process: PROCESS.OVERBANK,
      litho: LITHO.SILT,
      thickness: 5,
      porosity: 0.3,
    });
  }
  hydrology.recompute({ period: 2, reason: "avulsion" });

  const state = new GeomorphologyState({ geology, hydrology });
  const result = state.analyzePeriod({ period: 2 });
  assert.equal(result.createdPaleochannels, 1);
  const paleochannel = state.getPaleochannels()[0];
  assert.deepEqual(paleochannel.cells, activeBefore);
  assert.equal(paleochannel.activeFrom, 1);
  assert.equal(paleochannel.abandonedPeriod, 2);
  assert.equal(paleochannel.cause, "avulsion");
  assert.equal(paleochannel.status, GEOMORPHIC_STATUS.VISIBLE);
  assert.equal(paleochannel.bodyEventIds.length, 3);
  assert.equal(paleochannel.goldFine, 3);
  assert.equal(paleochannel.goldCoarse, 1.5);
  assert.ok(paleochannel.flowChangedCells.length > 0);
  assert.ok(state.validate().ok, JSON.stringify(state.validate().issues));
});

test("V2 géomorphologie M5: ne classe pas un cours d'eau resté actif", () => {
  const { state, geology, cells } = makeM5Scenario({
    p2Active: [10, 11, 12],
    p2DischargeValue: 8,
    p2DownOverrides: { 10: 11, 11: 12, 12: -1 },
    p2BasinOverrides: {},
  });
  const result = state.analyzePeriod({ period: 2 });

  assert.equal(result.createdPaleochannels, 0);
  assert.equal(state.getPaleochannels().length, 0);
  assert.equal(state.getTerraces().length, 0);
  assert.equal(
    geology.events.all().filter((event) => event.type === EVENT_TYPE.PALEOCHANNEL)
      .length,
    0
  );
  assert.ok(state.validate().ok);
});

test("V2 géomorphologie M5: respecte les seuils de débit, longueur et changement de flux", () => {
  const residual = makeM5Scenario({
    p2Active: [],
    p2DischargeOverrides: { 10: 10, 11: 10, 12: 10 },
  });
  residual.state.analyzePeriod({ period: 2 });
  assert.equal(residual.state.getPaleochannels().length, 0);

  const shortReach = makeM5Scenario({ cells: [10, 11] });
  shortReach.state.analyzePeriod({ period: 2 });
  assert.equal(shortReach.state.getPaleochannels().length, 0);

  const noFlowChange = makeM5Scenario({
    p2DownOverrides: { 10: 11, 11: 12, 12: -1 },
    p2BasinOverrides: {},
  });
  noFlowChange.state.analyzePeriod({ period: 2 });
  assert.equal(noFlowChange.state.getPaleochannels().length, 0);
});

test("V2 géomorphologie M5: calcule l'enfouissement depuis les strates", () => {
  const { state } = makeM5Scenario({ coverThickness: 1 });
  state.analyzePeriod({ period: 2 });

  const paleochannel = state.getPaleochannels()[0];
  assert.equal(paleochannel.status, GEOMORPHIC_STATUS.BURIED);
  assert.equal(paleochannel.preservation, "preserved");
  assert.ok(Math.abs(paleochannel.burialDepth - 1) <= TOLERANCE.altitude);
  assert.ok(Math.abs(paleochannel.maxBurialDepth - 1) <= TOLERANCE.altitude);
  assert.equal(paleochannel.coverStrata.length, 3);
  assert.ok(
    paleochannel.coverStrata.every((entry) => entry.process === PROCESS.OVERBANK)
  );
});

test("V2 géomorphologie M5: érosion partielle, destruction et événements", () => {
  const partial = makeM5Scenario();
  partial.state.analyzePeriod({ period: 2 });
  partial.geology.erode(10, 3, { period: 3 });
  const partialRecord = makeM5Record({
    geology: partial.geology,
    size: partial.size,
    period: 3,
    activeCells: [6],
    dischargeValue: 5,
    downOverrides: { 10: 6, 11: 7, 12: 8 },
    basinOverrides: { 10: 1 },
  });
  partial.hydrology.history.push(partialRecord);
  partial.hydrology.currentPeriod = 3;
  partial.state.analyzePeriod({ period: 3 });

  const partialPaleochannel = partial.state.getPaleochannels()[0];
  assert.equal(partialPaleochannel.status, GEOMORPHIC_STATUS.PARTIAL);
  assert.equal(partialPaleochannel.preservation, "partial");
  assert.ok(
    partialPaleochannel.preservedFraction > 0 &&
      partialPaleochannel.preservedFraction < 1
  );

  const destroyed = makeM5Scenario();
  destroyed.state.analyzePeriod({ period: 2 });
  for (const cell of destroyed.cells) {
    destroyed.geology.erode(cell, 3, { period: 3 });
  }
  const destroyedRecord = makeM5Record({
    geology: destroyed.geology,
    size: destroyed.size,
    period: 3,
    activeCells: [6],
    dischargeValue: 5,
    downOverrides: { 10: 6, 11: 7, 12: 8 },
    basinOverrides: { 10: 1 },
  });
  destroyed.hydrology.history.push(destroyedRecord);
  destroyed.hydrology.currentPeriod = 3;
  destroyed.state.analyzePeriod({ period: 3 });

  const destroyedPaleochannel = destroyed.state.getPaleochannels()[0];
  assert.equal(destroyedPaleochannel.status, GEOMORPHIC_STATUS.DESTROYED);
  assert.equal(destroyedPaleochannel.preservation, "destroyed");
  assert.equal(destroyedPaleochannel.preservedFraction, 0);
  assert.ok(
    destroyedPaleochannel.eventIds.some(
      (eventId) =>
        destroyed.geology.events.get(eventId)?.type ===
        EVENT_TYPE.PALEOCHANNEL_DESTRUCTION
    )
  );
  const destroyedTerrace = destroyed.state.getTerraces()[0];
  assert.equal(destroyedTerrace.status, GEOMORPHIC_STATUS.DESTROYED);
  assert.ok(
    destroyedTerrace.eventIds.some(
      (eventId) =>
        destroyed.geology.events.get(eventId)?.type ===
        EVENT_TYPE.TERRACE_DESTRUCTION
    )
  );
});

test("V2 géomorphologie M5: réactivation, chronologie et identité", () => {
  const scenario = makeM5Scenario();
  const p3 = makeM5Record({
    geology: scenario.geology,
    size: scenario.size,
    period: 3,
    activeCells: scenario.cells,
    dischargeValue: 10,
    downOverrides: { 10: 11, 11: 12, 12: -1 },
  });
  const p4 = makeM5Record({
    geology: scenario.geology,
    size: scenario.size,
    period: 4,
    activeCells: [6],
    dischargeValue: 5,
    downOverrides: { 10: 6, 11: 7, 12: 8 },
    basinOverrides: { 10: 1 },
  });
  scenario.hydrology.history.push(p3, p4);
  scenario.hydrology.currentPeriod = 4;

  scenario.state.analyzePeriod({ period: 2 });
  scenario.state.analyzePeriod({ period: 3 });
  assert.equal(
    scenario.state.getPaleochannels()[0].status,
    GEOMORPHIC_STATUS.RECUT
  );

  scenario.state.analyzePeriod({ period: 4 });
  const paleochannel = scenario.state.getPaleochannels()[0];
  assert.equal(paleochannel.reactivationCount, 1);
  assert.equal(paleochannel.lastReactivationPeriod, 4);
  assert.equal(paleochannel.status, GEOMORPHIC_STATUS.REACTIVATED);
  assert.equal(paleochannel.activeTo, 3);
  assert.equal(paleochannel.abandonedPeriod, 4);
  assert.equal(paleochannel.age, 3);
  assert.ok(
    paleochannel.eventIds.some(
      (eventId) =>
        scenario.geology.events.get(eventId)?.type ===
        EVENT_TYPE.PALEOCHANNEL_REACTIVATION
    )
  );
  assert.throws(
    () => scenario.state.analyzePeriod({ period: 1 }),
    /antérieure/
  );
  assert.ok(scenario.state.validate().ok);
});

test("V2 géomorphologie M5: distingue terrasses d'accumulation et d'érosion", () => {
  const accumulation = makeM5Scenario({ bodyThickness: 2 });
  accumulation.state.analyzePeriod({ period: 2 });
  const accumulationTerrace = accumulation.state.getTerraces()[0];
  assert.equal(accumulationTerrace.type, TERRACE_TYPE.ACCUMULATION);
  assert.equal(accumulationTerrace.surfaceAltitude, 2);
  assert.equal(accumulationTerrace.relativeHeight, 2);
  assert.equal(accumulationTerrace.alluvialThickness, 2);
  assert.equal(accumulationTerrace.age, 2);
  assert.equal(accumulationTerrace.status, GEOMORPHIC_STATUS.VISIBLE);
  assert.equal(
    accumulationTerrace.paleochannelId,
    accumulation.state.getPaleochannels()[0].id
  );
  const accumulationEvent = accumulation.geology.events.get(
    accumulationTerrace.eventId
  );
  assert.equal(accumulationEvent.type, EVENT_TYPE.TERRACE);
  assert.equal(accumulationEvent.terraceType, TERRACE_TYPE.ACCUMULATION);
  assert.equal(accumulationEvent.age, 2);

  const erosion = makeM5Scenario({ bodyThickness: 0, bedrockAltitude: 2 });
  erosion.state.analyzePeriod({ period: 2 });
  const erosionTerrace = erosion.state.getTerraces()[0];
  assert.equal(erosionTerrace.type, TERRACE_TYPE.EROSION);
  assert.equal(erosionTerrace.surfaceAltitude, 2);
  assert.equal(erosionTerrace.relativeHeight, 2);
  assert.equal(erosionTerrace.alluvialThickness, 0);
  assert.equal(erosionTerrace.status, GEOMORPHIC_STATUS.VISIBLE);
  const erosionPaleochannel = erosion.state.getPaleochannels()[0];
  assert.equal(erosionPaleochannel.status, GEOMORPHIC_STATUS.VISIBLE);
  assert.equal(erosionPaleochannel.bodyEventIds.length, 0);
});

test("V2 géomorphologie M5: prépare M6 et conserve matière et or", () => {
  const scenario = makeM5Scenario();
  const totalsBefore = scenario.geology.totals();
  const strataBefore = scenario.geology.strata.count;
  scenario.state.analyzePeriod({ period: 2 });

  assert.deepEqual(scenario.geology.totals(), totalsBefore);
  assert.equal(scenario.geology.strata.count, strataBefore);
  const paleochannel = scenario.state.getPaleochannels()[0];
  assert.ok(Array.isArray(paleochannel.bodyEventIds));
  assert.ok(paleochannel.bodyEventIds.length > 0);
  assert.ok(
    paleochannel.bodyEventIds.every(
      (eventId) =>
        scenario.geology.events.get(eventId)?.type === EVENT_TYPE.DEPOSIT
    )
  );
  assert.deepEqual(paleochannel.gravelCells, scenario.cells);
  assert.deepEqual(paleochannel.bedrockContactCells, scenario.cells);
  assert.ok(paleochannel.fillStrata.length > 0);
  assert.equal(paleochannel.coverStrata.length, 0);
  assert.equal(paleochannel.bodyThickness, 2);
  assert.equal(paleochannel.bodyTopAltitude, 2);
  assert.equal(paleochannel.bodyBottomAltitude, 0);
  assert.equal(paleochannel.goldFine, 3);
  assert.equal(paleochannel.goldCoarse, 1.5);
  assert.ok(paleochannel.fillStrata.every((entry) => entry.thickness > 0));
});

test("V2 géomorphologie M5: déterminisme, analyse complète et idempotence", () => {
  const first = makeM5Scenario();
  const second = makeM5Scenario();
  const different = makeM5Scenario({ coverThickness: 1 });

  const firstResult = first.state.analyzeAll();
  const secondResult = second.state.analyzeAll();
  different.state.analyzeAll();

  assert.equal(firstResult.paleochannels.length, 1);
  assert.equal(firstResult.terraces.length, 1);
  assert.equal(first.state.currentPeriod, 2);
  assert.deepEqual(first.state.snapshot(), second.state.snapshot());
  assert.notDeepEqual(first.state.snapshot(), different.state.snapshot());

  const eventCount = first.geology.events.length;
  const again = first.state.analyzePeriod({ period: 2 });
  assert.equal(again.recomputed, false);
  assert.equal(first.geology.events.length, eventCount);
  assert.ok(first.state.validate().ok);
});

test("V2 géomorphologie M5: rafraîchissement sans recréation d'événements", () => {
  const scenario = makeM5Scenario();
  scenario.state.analyzePeriod({ period: 2 });
  scenario.geology.addDeposit(10, {
    period: 2,
    process: PROCESS.OVERBANK,
    litho: LITHO.SILT,
    thickness: 1,
    porosity: 0.4,
  });
  const eventCount = scenario.geology.events.length;

  const result = scenario.state.refresh({ period: 2 });
  assert.equal(result.updatedPaleochannels, 1);
  assert.equal(scenario.geology.events.length, eventCount);
  const paleochannel = scenario.state.getPaleochannels()[0];
  assert.equal(paleochannel.status, GEOMORPHIC_STATUS.BURIED);
  assert.ok(paleochannel.burialDepth > 0 && paleochannel.burialDepth < 1);
});

test("V2 géomorphologie M5: validation, erreurs et historique vide", () => {
  const scenario = makeM5Scenario();
  assert.throws(
    () => scenario.state.analyzePeriod({ period: 99 }),
    /aucune hydrologie/
  );
  scenario.state.analyzePeriod({ period: 2 });
  assert.throws(
    () => scenario.state.analyzePeriod({ period: 1 }),
    /antérieure/
  );
  assert.equal(scenario.state.getPaleochannel(999), null);
  assert.equal(scenario.state.getTerrace(999), null);
  assert.throws(
    () => new GeomorphologyState({ geology: scenario.geology }),
    /historique/
  );
  assert.throws(
    () => scenario.state.analyzePeriod({ period: 2, next: {} }),
    /hydrologie invalide/
  );

  scenario.state.paleochannels[0].status = 999;
  const validation = scenario.state.validate();
  assert.equal(validation.ok, false);
  assert.ok(
    validation.issues.some((issue) => issue.type === "invalidPaleochannelStatus")
  );

  const size = 5;
  const geology = makeM5Geology({ size, bodyThickness: 0 });
  const record = makeM5Record({
    geology,
    size,
    period: 1,
    activeCells: [10, 11, 12],
    downOverrides: { 10: 11, 11: 12 },
  });
  const empty = new GeomorphologyState({
    geology,
    hydrology: makeM5Hydrology([record]),
  });
  const emptyResult = empty.analyzeAll();
  assert.equal(emptyResult.paleochannels.length, 0);
  assert.equal(emptyResult.terraces.length, 0);
  assert.equal(empty.currentPeriod, 1);
  assert.ok(empty.validate().ok);
});


test("V2 or M6: source finie et libération proportionnelle à la roche érodée", () => {
  const ledger = new GoldSourceLedger({ cellArea: 1 });
  ledger.addSource({
    cell: 3,
    goldFine: 100,
    goldCoarse: 40,
    thickness: 2,
  });
  const first = ledger.release(3, 0.5);
  assert.ok(Math.abs(first.goldFine - 25) <= TOLERANCE.gold);
  assert.ok(Math.abs(first.goldCoarse - 10) <= TOLERANCE.gold);
  const second = ledger.release(3, 0.5);
  assert.ok(Math.abs(second.goldFine - 25) <= TOLERANCE.gold);
  assert.ok(Math.abs(second.goldCoarse - 10) <= TOLERANCE.gold);
  const last = ledger.release(3, 10);
  assert.ok(Math.abs(last.goldFine - 50) <= TOLERANCE.gold);
  assert.ok(Math.abs(last.goldCoarse - 20) <= TOLERANCE.gold);
  assert.equal(ledger.release(3, 1).goldFine, 0);

  const totals = ledger.totals();
  assert.ok(Math.abs(totals.releasedFine - 100) <= TOLERANCE.gold);
  assert.ok(Math.abs(totals.remainingFine) <= TOLERANCE.gold);
  assert.ok(ledger.validate().ok, JSON.stringify(ledger.validate().issues));

  const other = new GoldSourceLedger({ cellArea: 1 });
  other.addSource({ cell: 3, goldFine: 100, goldCoarse: 40, thickness: 2 });
  other.release(3, 0.5);
  other.release(3, 0.5);
  other.release(3, 10);
  assert.deepEqual(ledger.snapshot(), other.snapshot());
});

test("V2 or M6: sources multiples, concentration initiale et cas limites", () => {
  const ledger = new GoldSourceLedger({ cellArea: 2 });
  ledger.addSource({
    cell: 1,
    concentrationFine: 2,
    concentrationCoarse: 1,
    thickness: 3,
  });
  ledger.addSource({ cell: 1, goldFine: 8, goldCoarse: 4, thickness: 1 });
  const source = ledger.get(1);
  assert.ok(Math.abs(source.initialFine - 20) <= TOLERANCE.gold);
  assert.ok(Math.abs(source.initialCoarse - 10) <= TOLERANCE.gold);
  assert.equal(ledger.get(2), null);
  assert.deepEqual(ledger.release(2, 1), { goldFine: 0, goldCoarse: 0 });

  const released = ledger.release(1, 100);
  assert.ok(Math.abs(released.goldFine - 20) <= TOLERANCE.gold);
  assert.ok(Math.abs(released.goldCoarse - 10) <= TOLERANCE.gold);
  assert.ok(Math.abs(ledger.get(1).remainingFine) <= TOLERANCE.gold);
  assert.ok(ledger.validate().ok);

  assert.throws(() => new GoldSourceLedger({ cellArea: 0 }), /cellArea/);
  assert.throws(
    () => new GoldSourceLedger().addSource({ cell: -1 }),
    /cellule/
  );
  assert.throws(
    () => new GoldSourceLedger().addSource({ cell: 0, goldFine: -1 }),
    /goldFine/
  );
  assert.throws(() => ledger.release(1, -1), /bulkVolume/);
});

test("V2 or M6: la libération précède M4 et conserve les budgets M3/M4", () => {
  const { geology, erosion, sedimentation, gold } = makeM6Cycle();
  erosion.erodePeriod({ period: 1 });
  const bedrockBefore = erosion
    .getSediment()
    .snapshot()
    .byEvent.some((entry) => entry.count > 0);
  assert.equal(bedrockBefore, true);

  const release = gold.releaseSources({ period: 1 });
  assert.ok(release.primaryFine > 0);
  assert.ok(release.primaryCoarse > 0);
  assert.ok(
    Math.abs(
      geology.budgets.gold.sourceReleasedFine - release.primaryFine
    ) <= TOLERANCE.gold
  );
  assert.ok(erosion.validate().ok, JSON.stringify(erosion.validate().issues));
  assert.ok(gold.inventory().pendingFine > 0);

  sedimentation.depositPeriod({ period: 1 });
  assert.ok(
    sedimentation.validate().ok,
    JSON.stringify(sedimentation.validate().issues)
  );
  assert.ok(gold.validate().ok, JSON.stringify(gold.validate().issues));

  const inventory = gold.inventory();
  assert.ok(
    Math.abs(
      inventory.initialFine -
        (inventory.storedFine +
          inventory.inTransitFine +
          inventory.exportedFine +
          inventory.pendingFine +
          inventory.sourceRemainingFine)
    ) <= TOLERANCE.gold
  );
});

test("V2 or M6: l'or libéré de la roche mère suit le transport fin/grossier M4", () => {
  const { erosion, sedimentation, gold } = makeM6Cycle();
  erosion.erodePeriod({ period: 1 });
  gold.releaseSources({ period: 1 });
  sedimentation.depositPeriod({ period: 1 });

  const totals = sedimentation.getTransport().totals();
  const bedrock = totals.byOrigin.find(
    (entry) => entry.key === MATERIAL.BEDROCK
  );
  assert.ok(bedrock);
  assert.ok(bedrock.initial.goldFine > 0);
  assert.ok(bedrock.initial.goldCoarse > 0);
  const packets = sedimentation
    .getTransport()
    .snapshot()
    .packets.filter((packet) => packet.origin === MATERIAL.BEDROCK);
  assert.ok(packets.length > 0);
  assert.ok(packets.some((packet) => packet.initial.goldFine > 0));
  assert.ok(
    Math.abs(
      gold.inventory().primaryFine - bedrock.initial.goldFine
    ) <= TOLERANCE.gold
  );
});

test("V2 or M6: pièges issus des paléochenaux et terrasses M5", () => {
  const geology = makeM5Geology({ size: 5, cells: [10, 11, 12] });
  const paleochannel = {
    id: 1,
    status: GEOMORPHIC_STATUS.BURIED,
    preservedFraction: 1,
    cells: [10, 11, 12],
    gravelCells: [10],
    bedrockContactCells: [12],
    burialDepth: 0.5,
    reactivationCount: 0,
  };
  const terrace = {
    id: 2,
    status: GEOMORPHIC_STATUS.VISIBLE,
    preservedFraction: 1,
    cells: [11, 12],
    type: TERRACE_TYPE.ACCUMULATION,
    bedrockContactCells: [12],
    burialDepth: 0,
  };
  const geomorphology = {
    getPaleochannels: () => [paleochannel],
    getTerraces: () => [terrace],
  };
  const traps = classifyGoldTraps({ geology, geomorphology });
  const byCell = new Map(traps.map((trap) => [trap.cell, trap]));
  assert.ok(byCell.get(10).gravel);
  assert.ok(byCell.get(10).buried);
  assert.ok(byCell.get(12).bedrockContact);
  assert.ok(byCell.get(12).types.includes("terrace"));
  assert.ok(byCell.get(12).weight >= byCell.get(10).weight);

  const destroyed = {
    ...paleochannel,
    id: 3,
    status: GEOMORPHIC_STATUS.DESTROYED,
    cells: [13],
  };
  const visible = classifyGoldTraps({
    geology,
    geomorphology: {
      getPaleochannels: () => [destroyed],
      getTerraces: () => [],
    },
  });
  assert.equal(visible.some((trap) => trap.cell === 13), false);
});

test("V2 or M6: concentration locale sans création d'or et tri grossier", () => {
  const geology = new GeologyState({
    size: 5,
    cellMeters: 1,
    bedrockTop: new Float32Array(25).fill(10),
  });
  geology.addDeposit(12, {
    period: 1,
    process: PROCESS.CHANNEL,
    litho: LITHO.GRAVEL,
    thickness: 0.5,
    porosity: 0.3,
  });
  geology.addDeposit(12, {
    period: 1,
    process: PROCESS.OVERBANK,
    litho: LITHO.SAND,
    thickness: 1,
    porosity: 0.3,
    goldFine: 10,
    goldCoarse: 5,
  });
  const gold = new GoldCycleState({ geology });
  const before = geology.totals();
  const out = gold.applyTrapConcentration({
    period: 1,
    traps: [{ cell: 12, weight: 1 }],
  });
  const after = geology.totals();
  assert.ok(out.movedFine > 0);
  assert.ok(out.movedCoarse > 0);
  assert.ok(
    Math.abs(before.goldFine - after.goldFine) <= TOLERANCE.gold
  );
  assert.ok(
    Math.abs(before.goldCoarse - after.goldCoarse) <= TOLERANCE.gold
  );

  const strata = geology.getColumn(12).strata;
  assert.ok(strata[0].goldFine > 0);
  assert.ok(strata[0].goldCoarse > strata[1].goldCoarse);
  assert.ok(strata[1].goldFine < 10);
  const event = geology.events.get(out.eventId);
  assert.equal(event.type, EVENT_TYPE.GOLD_CONCENTRATION);
  assert.ok(gold.validate().ok, JSON.stringify(gold.validate().issues));
});

test("V2 or M6: un piège favorable mais stérile reste pauvre", () => {
  const geology = new GeologyState({
    size: 5,
    cellMeters: 1,
    bedrockTop: new Float32Array(25).fill(10),
  });
  geology.addDeposit(12, {
    period: 1,
    process: PROCESS.CHANNEL,
    litho: LITHO.GRAVEL,
    thickness: 0.5,
    porosity: 0.3,
  });
  geology.addDeposit(12, {
    period: 1,
    process: PROCESS.OVERBANK,
    litho: LITHO.SAND,
    thickness: 1,
    porosity: 0.3,
  });
  const gold = new GoldCycleState({ geology });
  const eventCount = geology.events.length;
  const out = gold.applyTrapConcentration({
    period: 1,
    traps: [{ cell: 12, weight: 1 }],
  });
  assert.equal(out.movedFine, 0);
  assert.equal(out.movedCoarse, 0);
  assert.equal(out.eventId, null);
  assert.equal(geology.events.length, eventCount);
  assert.ok(gold.validate().ok);
});

test("V2 or M6: gravier basal au contact de la roche mère", () => {
  const geology = new GeologyState({
    size: 5,
    cellMeters: 1,
    bedrockTop: new Float32Array(25).fill(10),
  });
  geology.addDeposit(12, {
    period: 1,
    process: PROCESS.BAR,
    litho: LITHO.GRAVEL,
    thickness: 0.4,
    porosity: 0.25,
  });
  geology.addDeposit(12, {
    period: 1,
    process: PROCESS.CHANNEL,
    litho: LITHO.SAND,
    thickness: 0.8,
    porosity: 0.3,
    goldFine: 8,
    goldCoarse: 4,
  });
  const geomorphology = {
    getPaleochannels: () => [
      {
        id: 7,
        status: GEOMORPHIC_STATUS.VISIBLE,
        preservedFraction: 1,
        cells: [12],
        gravelCells: [12],
        bedrockContactCells: [12],
        burialDepth: 0,
        reactivationCount: 0,
      },
    ],
    getTerraces: () => [],
  };
  const traps = classifyGoldTraps({ geology, geomorphology });
  assert.ok(traps[0].bedrockContact);
  assert.ok(traps[0].gravel);
  const gold = new GoldCycleState({ geology, geomorphology });
  gold.applyTrapConcentration({ period: 1, traps });
  const column = geology.getColumn(12);
  assert.ok(column.strata[0].goldFine > 0);
  assert.ok(
    column.strata[0].bottomAltitude <= column.bedrockTop + TOLERANCE.altitude
  );
  assert.ok(gold.validate().ok);
});

test("V2 or M6: remaniement d'un placer ancien sans double comptage", () => {
  const { erosion, sedimentation, gold } = makeM6Cycle({
    addStrata: true,
    sourceGoldFine: 0,
    sourceGoldCoarse: 0,
  });
  erosion.erodePeriod({ period: 1 });
  assert.ok(erosion.getSediment().length > 0);
  const release = gold.releaseSources({ period: 1 });
  assert.ok(release.reworkedFine > 0);
  assert.ok(release.reworkedCoarse > 0);
  assert.equal(release.primaryFine, 0);
  assert.equal(release.primaryCoarse, 0);

  const inventory = gold.inventory();
  const again = gold.releaseSources({ period: 1 });
  assert.equal(again.reworkedFine, 0);
  assert.deepEqual(gold.inventory(), inventory);

  sedimentation.depositPeriod({ period: 1 });
  assert.ok(gold.validate().ok, JSON.stringify(gold.validate().issues));
  assert.ok(
    Math.abs(gold.reworked.fine - inventory.reworkedFine) <= TOLERANCE.gold
  );
});

test("V2 or M6: or enfoui et paléochenal réactivé restent des pièges", () => {
  const geology = makeM5Geology({ size: 5, cells: [10, 11, 12] });
  geology.addDeposit(10, {
    period: 2,
    process: PROCESS.OVERBANK,
    litho: LITHO.SILT,
    thickness: 0.5,
    porosity: 0.4,
    goldFine: 2,
    goldCoarse: 1,
  });
  const geomorphology = {
    getPaleochannels: () => [
      {
        id: 4,
        status: GEOMORPHIC_STATUS.REACTIVATED,
        preservedFraction: 0.5,
        cells: [10, 11, 12],
        gravelCells: [10],
        bedrockContactCells: [12],
        burialDepth: 0.5,
        reactivationCount: 1,
      },
    ],
    getTerraces: () => [],
  };
  const traps = classifyGoldTraps({ geology, geomorphology });
  const cell10 = traps.find((trap) => trap.cell === 10);
  assert.ok(cell10.buried);
  assert.ok(cell10.reactivated);
  const gold = new GoldCycleState({ geology, geomorphology });
  const out = gold.applyTrapConcentration({ period: 2, traps });
  assert.ok(out.trapCount > 0);
  assert.ok(gold.validate().ok);
});

test("V2 or M6: conservation fine/grossière avec exports et transit", () => {
  const { geology, erosion, sedimentation, gold } = makeM6Cycle({
    addStrata: true,
  });
  for (const period of [1, 2, 3]) {
    erosion.erodePeriod({ period });
    gold.releaseSources({ period });
    sedimentation.depositPeriod({
      period,
      maxTravelSteps: period === 1 ? 1 : null,
    });
    gold.applyTrapConcentration({
      period,
      traps: [{ cell: 24, weight: 0.75 }],
    });
    assert.ok(
      gold.validate().ok,
      JSON.stringify(gold.validate().issues)
    );
    assert.ok(
      sedimentation.validate().ok,
      JSON.stringify(sedimentation.validate().issues)
    );
    const inventory = gold.inventory();
    assert.ok(
      Math.abs(
        inventory.initialFine -
          (inventory.storedFine +
            inventory.inTransitFine +
            inventory.exportedFine +
            inventory.pendingFine +
            inventory.sourceRemainingFine)
      ) <= TOLERANCE.gold
    );
    assert.ok(
      Math.abs(
        inventory.initialCoarse -
          (inventory.storedCoarse +
            inventory.inTransitCoarse +
            inventory.exportedCoarse +
            inventory.pendingCoarse +
            inventory.sourceRemainingCoarse)
      ) <= TOLERANCE.gold
    );
  }
  const totals = sedimentation.getTransport().totals();
  assert.ok(totals.exported.goldFine > 0);
  assert.ok(totals.exported.goldCoarse > 0);
  assertTransportConservation(totals, "M6");
  assert.ok(geology.validate().ok, JSON.stringify(geology.validate().issues));
});

test("V2 or M6: compatibilité M5, concentration sans invalider les structures", () => {
  const scenario = makeM5Scenario({ coverThickness: 0.5 });
  scenario.state.analyzePeriod({ period: 2 });
  const gold = new GoldCycleState({
    geology: scenario.geology,
    geomorphology: scenario.state,
  });
  const traps = classifyGoldTraps({
    geology: scenario.geology,
    geomorphology: scenario.state,
  });
  assert.ok(traps.length > 0);
  const before = scenario.geology.totals();
  const out = gold.applyTrapConcentration({
    period: 2,
    geomorphology: scenario.state,
  });
  const after = scenario.geology.totals();
  assert.ok(out.trapCount > 0);
  assert.ok(
    Math.abs(before.goldFine - after.goldFine) <= TOLERANCE.gold
  );
  assert.ok(
    Math.abs(before.goldCoarse - after.goldCoarse) <= TOLERANCE.gold
  );
  assert.ok(scenario.state.validate().ok);
  assert.ok(gold.validate().ok);
});

test("V2 or M6: déterminisme multi-cycles et sensibilité aux sources", () => {
  const build = (sourceGoldFine) => {
    const scenario = makeM6Cycle({
      addStrata: true,
      sourceGoldFine,
      sourceGoldCoarse: sourceGoldFine / 2,
    });
    for (const period of [1, 2]) {
      scenario.erosion.erodePeriod({ period });
      scenario.gold.releaseSources({ period });
      scenario.sedimentation.depositPeriod({ period });
      scenario.gold.applyTrapConcentration({
        period,
        traps: [{ cell: 24, weight: 1 }],
      });
    }
    return scenario.gold.snapshot();
  };
  const first = build(10);
  const second = build(10);
  const different = build(20);
  assert.deepEqual(first, second);
  assert.notDeepEqual(first, different);
});

test("V2 or M6: erreurs, périodes antérieures et registre absent", () => {
  assert.throws(() => new GoldCycleState({}), /geology/);
  const geology = makeGeologyState(2);
  const gold = new GoldCycleState({ geology });
  assert.throws(() => gold.releaseSources({ period: 1 }), /registre/);
  assert.throws(
    () => concentrateGoldInTraps({ geology, traps: [], period: -1 }),
    /period/
  );
  assert.throws(() => classifyGoldTraps({}), /geology/);
  assert.throws(
    () => concentrateGoldInTraps({ geology, traps: "x", period: 1 }),
    /traps/
  );
  gold.currentPeriod = 2;
  assert.throws(
    () => gold.applyTrapConcentration({ period: 1, traps: [] }),
    /antérieure/
  );

  const scenario = makeM6Cycle();
  scenario.sedimentation.processedCount = 1;
  assert.throws(
    () => scenario.gold.releaseSources({ period: 1, fromIndex: 0 }),
    /ingestion/
  );
});

test("V2 or M6: API, événements et instantané complet", () => {
  const { geology, erosion, sedimentation, gold } = makeM6Cycle({
    addStrata: true,
  });
  erosion.erodePeriod({ period: 1 });
  gold.releaseSources({ period: 1 });
  sedimentation.depositPeriod({ period: 1 });
  gold.applyTrapConcentration({
    period: 1,
    traps: [{ cell: 24, weight: 1 }],
  });

  assert.ok(gold.getSources() instanceof GoldSourceLedger);
  assert.equal(gold.getHistory().length, 1);
  assert.equal(gold.getConcentrationHistory().length, 1);
  const snapshot = gold.snapshot();
  assert.ok(snapshot.sources.totals);
  assert.ok(snapshot.inventory);
  assert.ok(Array.isArray(snapshot.history));
  assert.ok(Array.isArray(snapshot.concentrationHistory));
  const types = geology.events.all().map((event) => event.type);
  assert.ok(types.includes(EVENT_TYPE.GOLD_RELEASE));
  assert.ok(types.includes(EVENT_TYPE.GOLD_REWORKING));
  assert.equal(GOLD_CYCLE_DEFAULTS.sourceThickness, 1);
});

test("V2 intégration M7: relief initial déterministe, remplissage et sources", () => {
  const options = { seed: "m7-initial", size: 24, cellMeters: 4 };
  const first = buildInitialTerrain(options);
  const second = buildInitialTerrain(options);
  assert.deepEqual(Array.from(first.bedrockTop), Array.from(second.bedrockTop));
  assert.deepEqual(Array.from(first.fillThickness), Array.from(second.fillThickness));
  assert.ok(first.fillCells > 0, "aucune cellule de remplissage initial");
  assert.ok(first.fillVolume > 0, "volume initial nul");
  assert.ok(first.tributaries.length > 0, "aucun affluent");

  const initial = buildInitialGeology({ terrain: first });
  assert.ok(initial.initialStrata > 0);
  assert.equal(initial.geology.strata.count, initial.initialStrata);
  assert.ok(initial.geology.totals().bulkVolume > 0);
  for (const cell of [0, 1, 2]) {
    for (const stratum of initial.geology.getColumn(cell).strata) {
      assert.equal(stratum.goldFine, 0);
      assert.equal(stratum.goldCoarse, 0);
    }
  }

  const hydrology = new HydrologyState({
    geology: initial.geology,
    channelThreshold: 4,
    runoff: 1,
    retainHistoryFields: true,
  });
  hydrology.recompute({ period: 0, reason: "test", force: true });
  const sources = placeGoldSources({
    seed: "m7-initial",
    size: first.size,
    hydrology,
  });
  assert.equal(sources.length, INITIAL_STATE_DEFAULTS.sourceCount);
  assert.equal(new Set(sources.map((source) => source.cell)).size, sources.length);
  for (const source of sources) {
    assert.ok(hydrology.current.network.mask[source.cell], "source hors réseau");
    assert.ok(source.goldFine > 0 && source.goldCoarse > 0);
    assert.ok(source.thickness > 0);
  }
});

test("V2 intégration M7: simulation complète, déterministe et valide", () => {
  const options = { seed: "m7-simulation", size: 24, cellMeters: 4, periods: 2 };
  const first = runV2Simulation(options);
  const second = runV2Simulation(options);
  assert.equal(first.engine, "v2-experimental");
  assert.equal(first.summary.periods, 2);
  assert.equal(first.summary.periodRecords.length, 2);
  assert.equal(first.validation.ok, true, JSON.stringify(first.validation.issues));
  assert.ok(first.summary.periodRecords.every((period) => period.validation.ok));
  assert.equal(first.summary.fingerprint, second.summary.fingerprint);
  assert.ok(first.summary.strata.count > 0);
  assert.ok(first.summary.gold.storedTotal > 0);
  assert.ok(first.summary.geomorphology.paleochannels > 0);
  assert.ok(first.summary.geomorphology.terraces > 0);
  assert.deepEqual(validateV2Simulation(first).ok, true);

  const inventory = first.gold.inventory();
  const fineBalance =
    inventory.initialFine -
    (inventory.storedFine +
      inventory.inTransitFine +
      inventory.exportedFine +
      inventory.pendingFine +
      inventory.sourceRemainingFine);
  const coarseBalance =
    inventory.initialCoarse -
    (inventory.storedCoarse +
      inventory.inTransitCoarse +
      inventory.exportedCoarse +
      inventory.pendingCoarse +
      inventory.sourceRemainingCoarse);
  assert.ok(Math.abs(fineBalance) <= TOLERANCE.gold, "bilan or fin");
  assert.ok(Math.abs(coarseBalance) <= TOLERANCE.gold, "bilan or grossier");
  assert.ok(first.timings.totalMs >= 0);
  assert.ok(first.timings.sedimentationMs >= 0);
});

test("V2 intégration M7: schedule, chronologie et validation optionnelle", () => {
  const schedule = [
    { period: 1, runoff: 2, reason: "crue" },
    { period: 2, runoff: 0.1, reason: "étiage" },
  ];
  const result = runV2Simulation({
    seed: "m7-schedule",
    size: 20,
    periods: 2,
    schedule,
    validateEachPeriod: false,
  });
  assert.equal(result.validation.ok, true);
  assert.ok(result.summary.periodRecords.every((period) => period.validation.skipped));
  assert.equal(
    result.summary.periodRecords[1].goldRelease.fromIndex,
    result.summary.periodRecords[0].goldRelease.toIndex
  );
  assert.ok(
    result.summary.periodRecords[0].goldRelease.toIndex >=
      result.summary.periodRecords[0].goldRelease.fromIndex
  );
  const wet = result.hydrology.history.find((entry) => entry.period === 1);
  const dry = result.hydrology.history.find((entry) => entry.period === 2);
  assert.ok(wet && dry);
  assert.notEqual(wet.fingerprint.networkMask, dry.fingerprint.networkMask);

  const keyed = runV2Simulation({
    seed: "m7-schedule",
    size: 20,
    periods: 1,
    startPeriod: 4,
    schedule: { 4: { runoff: 1.5 } },
  });
  assert.equal(keyed.summary.periodRecords[0].period, 4);
  assert.equal(keyed.validation.ok, true);
});

test("V2 intégration M7: calibration multi-graines sans forcer les résultats", () => {
  const seeds = ["yukon-1901", "bonanza-creek-42", "klondike-7"];
  const fingerprints = new Set();
  for (const seed of seeds) {
    const result = runV2Simulation({
      seed,
      size: 20,
      periods: 2,
      validateEachPeriod: false,
    });
    assert.equal(result.validation.ok, true, seed);
    assert.equal(result.summary.sources.count, INITIAL_STATE_DEFAULTS.sourceCount);
    assert.ok(result.summary.gold.storedTotal > 0, seed);
    assert.ok(
      !result.warnings.some((warning) => warning.code === "noSources"),
      seed
    );
    fingerprints.add(result.summary.fingerprint);
  }
  assert.equal(fingerprints.size, seeds.length);
});

test("V2 intégration M7: inspection, export et instantané", () => {
  const result = runV2Simulation({
    seed: "m7-export",
    size: 20,
    periods: 1,
  });
  const sourceCell = result.sources[0].cell;
  const inspected = inspectV2Cell(result, sourceCell);
  assert.equal(inspected.cell, sourceCell);
  assert.equal(inspected.x, sourceCell % 20);
  assert.ok(Array.isArray(inspected.strata));
  assert.ok(Number.isFinite(inspected.grade));
  assert.equal(inspected.source.cell, sourceCell);

  const exported = exportV2CellData(result);
  assert.equal(exported.size, 20);
  assert.equal(exported.fields.surface.length, 400);
  assert.equal(exported.fields.goldFine.length, 400);
  assert.equal(exported.fields.networkMask.length, 400);
  assert.ok(exported.fields.paleochannelMask.some((value) => value === 1));

  const snapshot = snapshotV2Simulation(result);
  assert.ok(snapshot.meta);
  assert.ok(snapshot.parameters);
  assert.ok(snapshot.summary);
  assert.ok(snapshot.sources);
  assert.ok(snapshot.geology);
  assert.equal(snapshot.validation.ok, true);
  assert.equal(summarizeV2Simulation(result).fingerprint, result.summary.fingerprint);
});

test("V2 intégration GEO-02A: lacs au niveau, aggradation bornée, pas de pilier", () => {
  // Configuration du jeu (src/ui/game.js) : 20×20, cellules de 4 m, 1 période.
  for (const seed of ["yukon-1901", "fortymile", "eldorado", "bonanza-1896", "klondike-x"]) {
    const result = runV2Simulation({ seed, size: 20, cellMeters: 4, periods: 1 });
    assert.equal(result.validation.ok, true, seed);
    const g = result.geology, n = g.size, period = result.summary.lastPeriod ?? null;
    const deposits = g.events.events.filter(
      (e) => e.type === EVENT_TYPE.DEPOSIT && e.environment !== undefined &&
        (period == null || e.period === period)
    );
    const lake = new Float64Array(g.cellCount), river = new Float64Array(g.cellCount);
    for (const e of deposits) (e.environment === "lake" ? lake : river)[e.cell] += e.thickness;
    // Hydrologie avant transport : surface finale moins les dépôts de la période.
    const pre = Float64Array.from(g.surface, (s, i) => s - lake[i] - river[i]);
    const h = computeHydrology({ surface: pre, size: n, cellMeters: 4 });
    for (let c = 0; c < g.cellCount; c++) {
      assert.ok(river[c] <= M7_SEDIMENTATION_DEFAULTS.maxDepositPerPeriod + 1e-9,
        `${seed} cellule ${c} : aggradation ${river[c]} m`);
      assert.ok(lake[c] <= Math.max(0, h.filled[c] - pre[c]) + 1e-6,
        `${seed} cellule ${c} : dépôt lacustre au-dessus du niveau du lac`);
      const x = c % n, y = (c - x) / n;
      let minAbove = Infinity;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if ((dx || dy) && nx >= 0 && ny >= 0 && nx < n && ny < n) {
          minAbove = Math.min(minAbove, g.surface[c] - g.surface[ny * n + nx]);
        }
      }
      // Pilier : colonne d'alluvions dominant ses 8 voisines de plus de 3 m.
      assert.ok(!(minAbove > 3 && g.surface[c] - g.bedrockTop[c] > 3),
        `${seed} cellule ${c} : pilier de ${minAbove.toFixed(2)} m`);
    }
  }
});

function valleyStats(result) {
  const g = result.geology, n = g.size, zone = result.terrain.zone;
  const floor = [], walls = [];
  let maxSlope = 0, gold = 0;
  for (let c = 0; c < g.cellCount; c++) {
    const strata = g.getColumn(c).strata;
    for (const s of strata) gold += s.goldFine + s.goldCoarse;
    const depth = g.surface[c] - g.bedrockTop[c];
    (zone[c] === 1 ? floor : walls).push({ c, depth, strata });
    const x = c % n, y = (c - x) / n;
    if (x + 1 < n) maxSlope = Math.max(maxSlope, Math.abs(g.surface[c + 1] - g.surface[c]) / g.cellMeters);
    if (y + 1 < n) maxSlope = Math.max(maxSlope, Math.abs(g.surface[c + n] - g.surface[c]) / g.cellMeters);
  }
  const median = (a) => { const s = a.slice().sort((p, q) => p - q); return s[s.length >> 1]; };
  return { floor, walls, maxSlope, gold, floorMedian: median(floor.map((e) => e.depth)), floorShare: floor.length / g.cellCount };
}

test("V2 générateur GEO-02B: vallée en mètres, couverture stérile sur gravier", () => {
  const order = [PROCESS.ROCK, PROCESS.CHANNEL, PROCESS.CHANNEL, PROCESS.OVERBANK, PROCESS.SOIL];
  for (const seed of ["yukon-1901", "fortymile", "eldorado", "bonanza-1896", "klondike-x"]) {
    const result = runV2Simulation({
      seed, size: 20, cellMeters: 4, periods: 1, terrain: { generator: 2 },
      erosion: { baseDepth: 0, lateralFraction: 0 },
    });
    assert.equal(result.validation.ok, true, seed);
    assert.equal(result.terrain.generator, 2);
    const stats = valleyStats(result);
    assert.ok(stats.gold > 1000 && stats.gold < 8000, `${seed} : or ${stats.gold} g`);
    assert.ok(stats.floorShare > 0.25 && stats.floorShare < 0.5, `${seed} : part du fond ${stats.floorShare}`);
    assert.ok(stats.floorMedian > 2.5 && stats.floorMedian < 5, `${seed} : roche à ${stats.floorMedian} m`);
    // Versant le plus raide, plus les pentes longitudinale et transversale.
    const slopeBound = VALLEY_TERRAIN_DEFAULTS.wallSlope + VALLEY_TERRAIN_DEFAULTS.valleyGradient +
      VALLEY_TERRAIN_DEFAULTS.crossSlope;
    assert.ok(stats.maxSlope <= slopeBound, `${seed} : pente ${stats.maxSlope}`);
    for (const { c, depth, strata } of stats.floor) {
      // Colonne de fond de vallée, du bas vers le haut : roche altérée,
      // gravier de base, gravier, couverture stérile (silt), matière organique.
      assert.deepEqual(strata.map((s) => s.process), order, `${seed} cellule ${c}`);
      const [weathered, basal, upper, muck, organic] = strata.map((s) => s.thickness);
      const gravel = basal + upper;
      assert.ok(weathered > 0.25 && weathered < 0.65, `${seed} ${c} roche altérée ${weathered}`);
      assert.ok(gravel > 0.6 && gravel < 3.2, `${seed} ${c} gravier ${gravel}`);
      assert.ok(basal > 0 && basal <= VALLEY_TERRAIN_DEFAULTS.payThickness + 1e-6, `${seed} ${c} gravier de base ${basal}`);
      // L'or est dans le gravier et la roche altérée, jamais dans la couverture.
      const grades = strata.map((s) => (s.goldFine + s.goldCoarse) / (s.thickness * result.geology.cellArea));
      assert.equal(grades[3] + grades[4], 0, `${seed} ${c} couverture aurifère`);
      assert.ok(grades[1] > 0 && grades[1] > grades[2] && grades[1] > grades[0], `${seed} ${c} teneurs ${grades}`);
      assert.ok(muck + organic > 0.7 && muck + organic < 4.4, `${seed} ${c} couverture ${muck + organic}`);
      assert.ok(depth > 1.5 && depth < 8, `${seed} ${c} profondeur ${depth}`);
    }
    for (const { c, depth, strata } of stats.walls) {
      assert.ok(depth < 3, `${seed} versant ${c} : ${depth} m`);
      if (result.terrain.zone[c] === 0) {
        assert.equal(strata.reduce((t, s) => t + s.goldFine + s.goldCoarse, 0), 0, `${seed} versant ${c} aurifère`);
      }
      assert.ok(strata.length >= 2 && strata[0].process === PROCESS.ROCK, `${seed} versant ${c}`);
    }
  }
});

test("V2 générateur GEO-02B: déterminisme, unités métriques et version", () => {
  const run = (seed, size, cellMeters) => runV2Simulation({
    seed, size, cellMeters, periods: 1, validateEachPeriod: false,
    terrain: { generator: 2 }, erosion: { baseDepth: 0, lateralFraction: 0 },
  });
  const a = run("yukon-1901", 20, 4), b = run("yukon-1901", 20, 4), c = run("eldorado", 20, 4);
  assert.deepEqual(a.geology.bedrockTop, b.geology.bedrockTop);
  assert.deepEqual(a.terrain.layers.gravel, b.terrain.layers.gravel);
  assert.notDeepEqual(a.geology.bedrockTop, c.geology.bedrockTop);
  // Même carte de 80 m en cellules de 2 m : la géométrie ne dépend pas de la
  // taille des cellules (paramètres en mètres, D-25.1).
  const fine = valleyStats(run("yukon-1901", 40, 2)), coarse = valleyStats(a);
  assert.ok(Math.abs(fine.floorShare - coarse.floorShare) < 0.05, `${fine.floorShare} / ${coarse.floorShare}`);
  assert.ok(Math.abs(fine.floorMedian - coarse.floorMedian) < 0.4, `${fine.floorMedian} / ${coarse.floorMedian}`);
  // Une période sans érosion laisse l'état initial intact.
  const initial = runV2Simulation({ seed: "yukon-1901", size: 20, cellMeters: 4, periods: 0, terrain: { generator: 2 } });
  assert.deepEqual(Array.from(a.geology.surface), Array.from(initial.geology.surface));
  // Générateur 1 inchangé par défaut ; version inconnue refusée.
  assert.equal(runV2Simulation({ seed: "yukon-1901", size: 16, periods: 0 }).terrain.generator, undefined);
  // Version inconnue (les 3 et 4 existent depuis GEO-04B2 et GEO-04C).
  assert.throws(() => runV2Simulation({ size: 16, periods: 0, terrain: { generator: 5 } }), /generator/);
  assert.throws(() => runV2Simulation({ size: 16, periods: 0, terrain: { generator: 2, floorWidth: 0 } }), /floorWidth/);
});

test("V2 gisements GEO-02C: bande riche continue le long du chenal enfoui", () => {
  for (const seed of ["yukon-1901", "fortymile", "eldorado", "bonanza-1896", "klondike-x"]) {
    const result = runV2Simulation({
      seed, size: 20, cellMeters: 4, periods: 1, validateEachPeriod: false,
      terrain: { generator: 2 }, erosion: { baseDepth: 0, lateralFraction: 0 },
    });
    const g = result.geology, n = g.size, threshold = 1.7; // limite de détection d'une tranche de sondage
    const pay = new Uint8Array(g.cellCount);
    let maxGrade = 0;
    for (let c = 0; c < g.cellCount; c++) {
      const basal = g.getColumn(c).strata[1];
      if (!basal || result.terrain.zone[c] !== 1) continue;
      const grade = (basal.goldFine + basal.goldCoarse) / (basal.thickness * g.cellArea);
      maxGrade = Math.max(maxGrade, grade);
      if (grade > threshold) pay[c] = 1;
    }
    const cells = [...pay.keys()].filter((c) => pay[c]);
    assert.ok(cells.length > 0.06 * g.cellCount && cells.length < 0.2 * g.cellCount, `${seed} : ${cells.length} cellules payantes`);
    assert.ok(maxGrade > 4 && maxGrade < 15, `${seed} : teneur max ${maxGrade}`);
    // Un seul amas (8-connexité), présent sur toute la longueur de la vallée.
    const seen = new Uint8Array(g.cellCount), stack = [cells[0]];
    seen[cells[0]] = 1;
    let reached = 0;
    while (stack.length) {
      const u = stack.pop(); reached++;
      const x = u % n, y = (u - x) / n;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const v = (y + dy) * n + x + dx;
        if (x + dx >= 0 && x + dx < n && y + dy >= 0 && y + dy < n && pay[v] && !seen[v]) { seen[v] = 1; stack.push(v); }
      }
    }
    assert.equal(reached, cells.length, `${seed} : bande fragmentée`);
    assert.equal(new Set(cells.map((c) => c % n)).size, n, `${seed} : bande interrompue`);
    // Conservation : l'or initial est comptabilisé comme or alluvial initial.
    assert.equal(result.validation.ok, true);
    const initial = result.gold.initialAlluvial;
    assert.ok(Math.abs(initial.fine + initial.coarse - result.terrain.gold.total) <= 1e-9 * result.terrain.gold.total);
  }
});

// GRM-GEO-04B2 (D-30) — district de 1 km × 1 km (générateur 3).
test("V2 générateur GEO-04B2: district 1 km, vallée, affluents, terrasses", () => {
  const ZONE = { UPLAND: 0, FLOOR: 1, TRIBUTARY: 2, TERRACE: 3 };
  const quantile = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
  for (const seed of ["yukon-1901", "eldorado"]) {
    const result = runV2Simulation({
      seed, size: 250, cellMeters: 4, periods: 1, validateEachPeriod: false,
      terrain: { generator: 3 }, erosion: { baseDepth: 0, lateralFraction: 0 },
    });
    assert.equal(result.validation.ok, true, seed);
    assert.equal(result.terrain.generator, 3);
    const g = result.geology, n = g.size, zone = result.terrain.zone;
    const depth = [[], [], [], []];
    let maxSlope = 0, pay = 0;
    for (let c = 0; c < g.cellCount; c++) {
      const strata = g.getColumn(c).strata;
      depth[zone[c]].push(g.surface[c] - g.bedrockTop[c]);
      for (const s of strata) {
        const gold = s.goldFine + s.goldCoarse;
        // L'or est dans le gravier et la roche altérée des fonds et terrasses.
        if (gold > 0) {
          assert.ok(zone[c] !== ZONE.UPLAND, `${seed} ${c} : or sur un plateau`);
          assert.ok(s.process === PROCESS.CHANNEL || s.process === PROCESS.ROCK, `${seed} ${c} : or hors gravier`);
        }
      }
      const basal = strata[1];
      if (zone[c] !== ZONE.UPLAND && basal?.process === PROCESS.CHANNEL &&
          (basal.goldFine + basal.goldCoarse) / (basal.thickness * g.cellArea) > 1.7) pay++;
      const x = c % n, y = (c - x) / n;
      if (x + 1 < n) maxSlope = Math.max(maxSlope, Math.abs(g.surface[c + 1] - g.surface[c]) / g.cellMeters);
      if (y + 1 < n) maxSlope = Math.max(maxSlope, Math.abs(g.surface[c + n] - g.surface[c]) / g.cellMeters);
    }
    const share = (k) => depth[k].length / g.cellCount;
    assert.ok(share(ZONE.FLOOR) > 0.08 && share(ZONE.FLOOR) < 0.18, `${seed} fond ${share(ZONE.FLOOR)}`);
    assert.ok(share(ZONE.TRIBUTARY) > 0.01 && share(ZONE.TERRACE) > 0.01, `${seed} affluents/terrasses`);
    assert.ok(share(ZONE.UPLAND) > 0.7 && share(ZONE.UPLAND) < 0.9, `${seed} plateaux`);
    // Fond : roche à 4–8 m en général, à portée du sondage (12 m).
    assert.ok(quantile(depth[ZONE.FLOOR], 0.5) > 5 && quantile(depth[ZONE.FLOOR], 0.5) < 7.5, seed);
    assert.ok(quantile(depth[ZONE.FLOOR], 0.9) < 10, seed);
    assert.ok(quantile(depth[ZONE.TERRACE], 0.5) > 4 && quantile(depth[ZONE.TERRACE], 0.5) < 8, seed);
    assert.ok(quantile(depth[ZONE.UPLAND], 0.9) < 2, seed);
    // Pas de falaise artificielle (versants à 32 %, têtes de vallons < 60 %).
    assert.ok(maxSlope < 0.6, `${seed} pente ${maxSlope}`);
    assert.ok(pay > 0.01 * g.cellCount && pay < 0.08 * g.cellCount, `${seed} cellules payantes ${pay}`);
    // Affluents sur des rives alternées ; tracés dans la carte.
    const sides = result.terrain.tributaries.map((t) => t.side);
    for (let i = 1; i < sides.length; i++) assert.notEqual(sides[i], sides[i - 1]);
    const span = n * g.cellMeters;
    for (const channel of result.terrain.channels) {
      assert.ok(channel.points.length > 0);
      for (const [x, y] of channel.points) assert.ok(x >= -8 && y >= -8 && x <= span + 8 && y <= span + 8);
    }
  }
});

test("V2 générateur GEO-04B2: déterminisme, mètres et versions", () => {
  const build = (seed, size, cellMeters) =>
    buildInitialTerrain({ seed, size, cellMeters, options: { generator: 3 } });
  const a = build("yukon-1901", 250, 4), b = build("yukon-1901", 250, 4), c = build("eldorado", 250, 4);
  assert.deepEqual(a.bedrockTop, b.bedrockTop);
  assert.deepEqual(a.gold.fine.basalGravel, b.gold.fine.basalGravel);
  assert.notDeepEqual(a.bedrockTop, c.bedrockTop);
  // Même kilomètre en cellules de 8 m : géométrie identique (paramètres en mètres).
  const coarse = build("yukon-1901", 125, 8);
  const floorShare = (t) => t.zone.reduce((k, z) => k + (z === 1 ? 1 : 0), 0) / t.zone.length;
  assert.ok(Math.abs(floorShare(a) - floorShare(coarse)) < 0.02, `${floorShare(a)} / ${floorShare(coarse)}`);
  assert.equal(a.tributaries.length, coarse.tributaries.length);
  assert.throws(() => buildInitialTerrain({ seed: "x", size: 32, cellMeters: 4, options: { generator: 5 } }), /generator/);
  assert.throws(() => buildInitialTerrain({ seed: "x", size: 32, cellMeters: 4, options: { generator: 3, floorWidth: 0 } }), /floorWidth/);
  assert.throws(() => buildInitialTerrain({ seed: "x", size: 32, cellMeters: 4, options: { generator: 3, terraceCoverage: 2 } }), /terraceCoverage/);
  assert.equal(REGION_TERRAIN_DEFAULTS.generator, 3);
});

// GRM-GEO-04C (D-32) — histoire géologique par étapes, gisements déductibles.
test("V2 générateur GEO-04C: histoire, bilan de l'or et gisements déductibles", () => {
  const ZONE = { UPLAND: 0, FLOOR: 1, TRIBUTARY: 2, TERRACE: 3 };
  const styles = new Set();
  for (const seed of ["yukon-1901", "klondike-x", "demo-1", "bonanza-1896"]) {
    const t = buildInitialTerrain({ seed, size: 250, cellMeters: 4, options: { generator: 4 } });
    assert.equal(t.generator, 4);
    const f = t.features, b = t.gold.budget;
    styles.add(JSON.stringify([f.style.gorges, f.style.tributaries, f.style.lodes]));
    // Bilan : apports des filons = or sur la carte + pionniers + sorties.
    const balance = b.supplied - (t.gold.total + b.removedByPioneers + b.exported + b.outsideMap);
    assert.ok(Math.abs(balance) <= 1e-9 * b.supplied, `${seed} bilan ${balance}`);
    let maxSlope = 0, terraceGold = 0, upstreamGold = 0;
    for (let c = 0; c < t.zone.length; c++) {
      const gold = (key) => t.gold.fine[key][c] + t.gold.coarse[key][c];
      // Or seulement dans les graviers et la roche altérée des fonds et terrasses.
      assert.equal(gold("muck") + gold("organic") + gold("colluvium"), 0, `${seed} ${c}`);
      const total = gold("basalGravel") + gold("gravel") + gold("weathered");
      if (total > 0) assert.notEqual(t.zone[c], ZONE.UPLAND, `${seed} ${c} or sur plateau`);
      if (t.zone[c] === ZONE.TERRACE) terraceGold += total;
      // Déductibilité : pas d'or dans la vallée en amont du premier apport.
      if (t.zone[c] === ZONE.FLOOR && f.goldEntry >= 0 && t.valleyNode[c] < f.goldEntry) upstreamGold += total;
      const x = c % 250;
      if (x < 249) maxSlope = Math.max(maxSlope, Math.abs(t.surface[c + 1] - t.surface[c]) / 4);
      if (c + 250 < t.zone.length) maxSlope = Math.max(maxSlope, Math.abs(t.surface[c + 250] - t.surface[c]) / 4);
    }
    assert.equal(upstreamGold, 0, `${seed} or en amont du premier apport`);
    // Relief continu : rien de plus raide que les versants.
    assert.ok(maxSlope <= HISTORY_TERRAIN_DEFAULTS.wallSlope + 1e-6, `${seed} pente ${maxSlope}`);
    // Indices visibles : affleurements de quartz s'il y a des filons.
    if (f.style.lodes > 0) assert.ok(f.quartz.some((q) => q === 1), `${seed} sans affleurement`);
    assert.ok(t.zone.some((z) => z === ZONE.TERRACE), `${seed} sans terrasse`);
    // Anciens travaux sur du terrain aurifère, hors plateaux.
    assert.ok(f.workings.length <= HISTORY_TERRAIN_DEFAULTS.workingsMax);
    for (const w of f.workings) assert.notEqual(t.zone[w.cell], ZONE.UPLAND);
    // Affluents qui ne se croisent pas (hors abords des confluences).
    const tribs = t.channels.filter((ch) => ch.kind === "tributary");
    for (let i = 0; i < tribs.length; i++) for (let j = i + 1; j < tribs.length; j++) {
      for (const [ax, ay] of tribs[i].points.slice(15)) for (const [bx, by] of tribs[j].points.slice(15)) {
        assert.ok(Math.hypot(ax - bx, ay - by) > 20, `${seed} affluents ${i}/${j} croisés`);
      }
    }
  }
  assert.ok(styles.size >= 3, "districts trop semblables");
});

test("V2 générateur GEO-04C: déterminisme, mètres, district stérile et versions", () => {
  const build = (seed, size, cellMeters, options = {}) =>
    buildInitialTerrain({ seed, size, cellMeters, options: { generator: 4, ...options } });
  const a = build("klondike-x", 250, 4), b = build("klondike-x", 250, 4), c = build("eldorado", 250, 4);
  assert.deepEqual(a.surface, b.surface);
  assert.deepEqual(a.gold.coarse.basalGravel, b.gold.coarse.basalGravel);
  assert.notDeepEqual(a.surface, c.surface);
  const coarse = build("klondike-x", 125, 8);
  const floor = (t) => t.zone.reduce((k, z) => k + (z === 1 ? 1 : 0), 0) / t.zone.length;
  assert.ok(Math.abs(floor(a) - floor(coarse)) < 0.01);
  assert.ok(Math.abs(a.gold.total - coarse.gold.total) < 0.1 * a.gold.total);
  // District sans filon : aucune source, aucun or.
  const barren = build("klondike-x", 125, 8, { barrenProbability: 1 });
  assert.equal(barren.features.style.lodes, 0);
  assert.equal(barren.gold.total, 0);
  assert.equal(barren.features.quartz.some((q) => q === 1), false);
  const result = runV2Simulation({ seed: "test-42", size: 125, cellMeters: 8, periods: 1, validateEachPeriod: false,
    terrain: { generator: 4 }, erosion: { baseDepth: 0, lateralFraction: 0 } });
  assert.equal(result.validation.ok, true);
  assert.equal(result.geology.events.events.find((e) => e.layer === "basalGravel")?.stage, 2);
  assert.throws(() => build("x", 32, 4, { wallSlope: 0 }), /wallSlope/);
  assert.throws(() => build("x", 32, 4, { goldShareBasal: 0.9, goldShareBedrock: 0.2 }), /parts/);
  assert.throws(() => buildInitialTerrain({ seed: "x", size: 32, cellMeters: 4, options: { generator: 5 } }), /generator/);
});

// GRM-GEO-05 (D-34) — matériau remis en place (remblai) et bilan de l'or.
test("V2 GEO-05: remblai restitué, budgets et bilan de l'or", () => {
  const result = runV2Simulation({ seed: "yukon-1901", size: 20, cellMeters: 4, periods: 1,
    terrain: { generator: 2 }, erosion: { baseDepth: 0, lateralFraction: 0 } });
  const context = createCheckpointContext({ ...result, sediment: result.erosion.sediment },
    { phase: "afterM3", period: result.erosion.currentPeriod });
  const g = context.state.geology;
  let rich = 0;
  const goldIn = (c) => g.getColumn(c).strata.reduce((t, s) => t + s.goldFine + s.goldCoarse, 0);
  for (let c = 1; c < g.cellCount; c++) if (goldIn(c) > goldIn(rich)) rich = c;
  const removed = g.extractMaterial(rich, { volume: 40, sampleArea: 16, period: context.period, reason: "test" });
  assert.ok(removed.removedGoldFine + removed.removedGoldCoarse > 1);
  // Restitution de la moitié de l'or, sur une autre cellule.
  const fill = { period: context.period, process: PROCESS.FILL, litho: LITHO.GRAVEL, thickness: 1.2, porosity: 0.3,
    goldFine: removed.removedGoldFine / 2, goldCoarse: removed.removedGoldCoarse / 2 };
  const surface = g.surface[0];
  g.returnMaterial(0, fill);
  assert.ok(Math.abs(g.surface[0] - surface - 1.2) < 1e-6);
  assert.equal(g.budgets.returned.count, 1);
  assert.ok(Math.abs(g.budgets.returned.goldFine - fill.goldFine) < 1e-12);
  assert.ok(Math.abs(g.budgets.returned.bulkVolume - 1.2 * 16) < 1e-9);
  validateCheckpoint(context); // bilan : or initial = couches + prélevé − restitué
  // Un remblai porte FILL ; un dépôt naturel n'est pas une restitution.
  assert.throws(() => g.returnMaterial(0, { ...fill, process: PROCESS.CHANNEL }), /FILL/);
  assert.equal(g.budgets.returned.count, 1);
  // Restitution d'or jamais prélevé : le bilan casse.
  g.budgets.returned.goldFine += 1;
  assert.throws(() => validateCheckpoint(context), /géologie|source|Conservation/);
  g.budgets.returned.goldFine -= 1;
  validateCheckpoint(context);
  // État antérieur à GEO-05 (sans budget restitué) : accepté par la
  // géologie, dont le bilan interne compte le remblai comme un dépôt.
  const saved = g.budgets.returned;
  delete g.budgets.returned;
  assert.equal(g.validate().ok, true);
  g.budgets.returned = saved;
  validateCheckpoint(context);
  assert.equal(PROCESS_NAMES[PROCESS.FILL], "remblai");
});

test("V2 intégration M7: options, erreurs et isolation du pipeline", () => {
  assert.equal(M7_DEFAULTS.size, 64);
  assert.equal(M7_EROSION_DEFAULTS.baseDepth, 1);
  assert.equal(M7_SEDIMENTATION_DEFAULTS.referenceThickness, 0.75);
  assert.throws(() => runV2Simulation({ size: 3 }), /size/);
  assert.throws(() => runV2Simulation({ periods: -1 }), /periods/);
  assert.throws(() => runV2Simulation({ startPeriod: 0 }), /startPeriod/);
  assert.throws(() => runV2Simulation({ runoff: -1 }), /runoff/);
  assert.throws(
    () => runV2Simulation({ size: 16, periods: 1, terrain: { valleyDepth: -1 } }),
    /valleyDepth/
  );
  const result = runV2Simulation({ size: 16, periods: 0 });
  assert.equal(result.summary.periods, 0);
  assert.equal(result.validation.ok, true);
  assert.throws(() => inspectV2Cell(result, -1), /cellule/);
  assert.throws(() => inspectV2Cell(result, result.geology.cellCount), /cellule/);
  assert.throws(() => runV2Simulation({ schedule: 42 }), /schedule/);
  assert.equal(DEFAULT_ENGINE, "legacy");
  assert.throws(() => generateWorld({ seed: "yukon-1901", engine: "v2" }), /non implémenté/);
});

test("V2 intégration M7B: flux et cumuls de volumes explicites", () => {
  const result = runV2Simulation({
    seed: "m7b-volumes",
    size: 24,
    cellMeters: 4,
    periods: 3,
    validateEachPeriod: false,
  });
  const erosionHistory = result.erosion.getHistory();
  const sedimentationHistory = result.sedimentation.getHistory();
  assert.equal(erosionHistory.length, 3);
  assert.equal(sedimentationHistory.length, 3);

  let erosionCumulative = 0;
  let depositCumulative = 0;
  let exportCumulative = 0;
  for (let index = 0; index < 3; index++) {
    const erosion = erosionHistory[index];
    const sedimentation = sedimentationHistory[index];
    const period = result.summary.periodRecords[index];

    assert.ok(
      Math.abs(erosion.removedBulkVolumePeriod - erosion.removedBulkVolume) <=
        TOLERANCE.volume
    );
    erosionCumulative += erosion.removedBulkVolumePeriod;
    assert.ok(
      Math.abs(erosion.removedBulkVolumeCumulative - erosionCumulative) <=
        TOLERANCE.volume
    );
    assert.ok(
      Math.abs(
        period.erosion.removedBulkVolumeCumulative -
          erosion.removedBulkVolumeCumulative
      ) <= TOLERANCE.volume
    );

    if (index === 0) {
      assert.ok(
        Math.abs(
          sedimentation.depositedBulkVolumePeriod -
            sedimentation.depositedBulkVolume
        ) <= TOLERANCE.volume
      );
      assert.ok(
        Math.abs(
          sedimentation.exportedBulkVolumePeriod -
            sedimentation.exportedBulkVolume
        ) <= TOLERANCE.volume
      );
    } else {
      const previous = sedimentationHistory[index - 1];
      assert.ok(
        Math.abs(
          sedimentation.depositedBulkVolumePeriod -
            (sedimentation.depositedBulkVolume -
              previous.depositedBulkVolume)
        ) <= TOLERANCE.volume
      );
      assert.ok(
        Math.abs(
          sedimentation.exportedBulkVolumePeriod -
            (sedimentation.exportedBulkVolume - previous.exportedBulkVolume)
        ) <= TOLERANCE.volume
      );
    }

    assert.ok(
      Math.abs(
        sedimentation.depositedBulkVolume -
          sedimentation.depositedBulkVolumeCumulative
      ) <= TOLERANCE.volume
    );
    assert.ok(
      Math.abs(
        sedimentation.exportedBulkVolume -
          sedimentation.exportedBulkVolumeCumulative
      ) <= TOLERANCE.volume
    );
    depositCumulative += sedimentation.depositedBulkVolumePeriod;
    exportCumulative += sedimentation.exportedBulkVolumePeriod;
  }

  const lastSedimentation = sedimentationHistory.at(-1);
  assert.ok(depositCumulative > 0);
  assert.ok(exportCumulative > 0);
  assert.ok(
    Math.abs(depositCumulative - lastSedimentation.depositedBulkVolume) <=
      TOLERANCE.volume
  );
  assert.ok(
    Math.abs(exportCumulative - lastSedimentation.exportedBulkVolume) <=
      TOLERANCE.volume
  );
  assert.ok(
    lastSedimentation.depositedBulkVolumePeriod <
      lastSedimentation.depositedBulkVolume
  );
});

test("V2 intégration M7B: compteurs géomorphologiques et unités stratigraphiques", () => {
  const result = runV2Simulation({
    seed: "m7b-structures",
    size: 24,
    cellMeters: 4,
    periods: 2,
    validateEachPeriod: false,
  });
  const geomorphology = result.summary.geomorphology;
  assert.equal(geomorphology.abandonmentEvents, geomorphology.paleochannelSegments);
  assert.equal(geomorphology.paleochannelSegments, geomorphology.paleochannels);
  assert.ok(geomorphology.paleochannelSpatialGroups > 0);
  assert.ok(
    geomorphology.paleochannelSpatialGroups <=
      geomorphology.paleochannelSegments
  );
  assert.equal(
    geomorphology.preservedPaleochannels +
      geomorphology.destroyedPaleochannels,
    geomorphology.paleochannelSegments
  );
  assert.equal(geomorphology.terraceIndividuals, geomorphology.terraces);
  assert.ok(geomorphology.terraceSets > 0);
  assert.ok(geomorphology.terraceSets <= geomorphology.terraceIndividuals);
  assert.ok(
    geomorphology.terraceSetsByPaleochannel <= geomorphology.terraceSets
  );
  assert.equal(
    geomorphology.preservedTerraces + geomorphology.destroyedTerraces,
    geomorphology.terraceIndividuals
  );

  const stratigraphy = result.summary.stratigraphy;
  assert.ok(stratigraphy.strataCount > 0);
  assert.ok(stratigraphy.depositStrataCount > 0);
  assert.ok(stratigraphy.unconformityCount > 0);
  assert.ok(stratigraphy.zeroThicknessCount >= stratigraphy.unconformityCount);
  assert.ok(stratigraphy.unitCount > 0);
  assert.ok(stratigraphy.unitCount <= stratigraphy.depositStrataCount);
  assert.ok(stratigraphy.maxUnitsPerCell <= stratigraphy.maxStrataPerCell);
  assert.ok(stratigraphy.meanStrataPerUnit >= 1);
  assert.deepEqual(summarizeStratigraphy(result.geology), stratigraphy);

  let maxCell = 0;
  let maxStrata = 0;
  for (let cell = 0; cell < result.geology.cellCount; cell++) {
    const count = result.geology.getColumn(cell).strata.length;
    if (count > maxStrata) {
      maxStrata = count;
      maxCell = cell;
    }
  }
  const units = buildStratigraphicUnits(result.geology, { cell: maxCell });
  assert.ok(units.length > 0);
  assert.ok(units.length <= maxStrata);
  for (const unit of units) {
    assert.equal(unit.eventIds.length, unit.depositCount);
    assert.ok(unit.thickness > 0);
    assert.ok(unit.bulkVolume > 0);
    assert.notEqual(unit.process, PROCESS.UNCONFORMITY);
    assert.equal(unit.periodStart, unit.period);
    assert.equal(unit.periodEnd, unit.period);
    assert.ok(unit.topOffset >= unit.bottomOffset);
    assert.ok(unit.topAltitude >= unit.bottomAltitude);
  }
  const inspected = inspectV2Cell(result, maxCell);
  assert.deepEqual(inspected.stratigraphicUnits, units);
});

test("V2 intégration M7B: invariant global de conservation", () => {
  const result = runV2Simulation({
    seed: "m7b-conservation",
    size: 24,
    cellMeters: 4,
    periods: 2,
  });
  assert.ok(result.conservation);
  assert.equal(result.conservation.ok, true);
  for (const balance of Object.values(result.conservation.balances)) {
    assert.ok(
      Math.abs(balance.residual) <= balance.tolerance,
      `${balance.label}: ${balance.residual} > ${balance.tolerance}`
    );
  }
  assert.equal(result.validation.checks.conservation.ok, true);

  const recomputed = computeConservationBalance({
    geology: result.geology,
    transport: result.sedimentation.getTransport(),
    gold: result.gold,
    initialTotals: result.initialTotals,
    initialSourceTotals: result.initialSourceTotals,
  });
  assert.equal(recomputed.ok, true);
  assert.ok(
    Math.abs(
      recomputed.balances.bulkVolume.residual -
        result.conservation.balances.bulkVolume.residual
    ) <= TOLERANCE.volume
  );
  const validation = validateV2Simulation(result);
  assert.equal(validation.ok, true);
  assert.ok(validation.conservation);
});

test("V2 prospection M8B: extraction locale, provenance et budget sample", () => {
  const state = makeGeologyState(2);
  const cell = 1;
  addThreeStrata(state, cell);
  const before = state.totals();

  const result = state.extractMaterial(cell, {
    volume: 0.4,
    sampleArea: 0.2,
    period: 4,
    reason: "test M8B",
  });

  assert.ok(Math.abs(result.removedVolume - 0.4) <= TOLERANCE.volume);
  assert.ok(Math.abs(result.removedBulkVolume - 0.4) <= TOLERANCE.volume);
  assert.ok(Math.abs(result.sampleDepth - 2) <= TOLERANCE.thickness);
  assert.ok(Math.abs(result.sampleFraction - 0.0125) <= 1e-12);
  assert.equal(result.removedStrata.length, 1);
  assert.equal(result.removedStrata[0].period, 3);
  assert.equal(result.removedStrata[0].partial, true);
  assert.ok(
    Math.abs(result.removedGoldFine - 0.1 * 0.0125 * (2 / 3)) <=
      TOLERANCE.gold
  );
  assert.ok(
    Math.abs(result.removedGoldCoarse - 0.4 * 0.0125 * (2 / 3)) <=
      TOLERANCE.gold
  );
  assert.ok(
    Math.abs(result.removedSolidVolume - 2 * 0.2 * 0.7) <=
      TOLERANCE.volume
  );

  const column = state.getColumn(cell);
  const top = column.strata.at(-1);
  assert.ok(Math.abs(top.thickness - (3 - 2 * 0.0125)) <= 1e-5);
  assert.equal(state.events.get(result.sampleEventId).type, EVENT_TYPE.SAMPLE);
  assert.equal(state.budgets.sample.count, 1);
  assert.ok(
    Math.abs(
      state.budgets.sample.removedBulkVolume - result.removedVolume
    ) <= TOLERANCE.volume
  );

  const after = state.totals();
  assert.ok(
    Math.abs(before.bulkVolume - after.bulkVolume - result.removedVolume) <=
      TOLERANCE.volume
  );
  assert.ok(
    Math.abs(before.goldFine - after.goldFine - result.removedGoldFine) <=
      TOLERANCE.gold
  );
  assert.ok(
    Math.abs(
      before.goldCoarse - after.goldCoarse - result.removedGoldCoarse
    ) <= TOLERANCE.gold
  );
  const validation = state.validate();
  assert.ok(validation.ok, JSON.stringify(validation.issues));
});

test("V2 prospection M8B: prélèvement pleine cellule et strates historiques conservées", () => {
  const state = makeGeologyState(1);
  const cell = 0;
  addThreeStrata(state, cell);

  const result = state.extractMaterial(cell, {
    volume: 4 * state.cellArea,
    sampleArea: state.cellArea,
    period: 4,
  });

  assert.ok(Math.abs(result.sampleDepth - 4) <= TOLERANCE.thickness);
  assert.equal(result.removedStrata.length, 2);
  assert.equal(result.removedStrata[0].period, 3);
  assert.equal(result.removedStrata[1].period, 2);

  const column = state.getColumn(cell);
  assert.equal(column.strata.length, 3);
  assert.deepEqual(column.strata.map((stratum) => stratum.period), [1, 2, 3]);
  assert.ok(Math.abs(column.strata[0].thickness - 1) <= TOLERANCE.thickness);
  assert.ok(Math.abs(column.strata[1].thickness - 1) <= TOLERANCE.thickness);
  assert.equal(column.strata[2].thickness, 0);
  assert.equal(column.strata[2].goldFine, 0);
  assert.equal(column.strata[2].goldCoarse, 0);
  assert.ok(Math.abs(column.surface - 102) <= TOLERANCE.altitude);
  const validation = state.validate();
  assert.ok(validation.ok, JSON.stringify(validation.issues));
});

test("V2 prospection M8B: volumes et géométries impossibles refusés", () => {
  const empty = makeGeologyState(1);
  assert.throws(
    () => empty.extractMaterial(0, { volume: 1, sampleArea: 1 }),
    /disponible/
  );

  const state = makeGeologyState(1);
  addThreeStrata(state, 0);
  assert.throws(
    () => state.extractMaterial(0, { volume: 0, sampleArea: 1 }),
    /volume/
  );
  assert.throws(
    () => state.extractMaterial(0, { volume: 1, sampleArea: 0 }),
    /sampleArea/
  );
  assert.throws(
    () => state.extractMaterial(0, { volume: 1, sampleArea: 17 }),
    /surface/
  );
  assert.throws(
    () => state.extractMaterial(0, { volume: 1, sampleArea: 1, period: 2 }),
    /antérieure/
  );
  assert.throws(
    () => state.extractMaterial(0, { volume: 100, sampleArea: 1 }),
    /disponible/
  );
});

test("V2 prospection M8B: prélèvements répétés et conservation cumulée", () => {
  const state = makeGeologyState(1);
  addThreeStrata(state, 0);
  const before = state.totals();
  const first = state.extractMaterial(0, { volume: 0.1, sampleArea: 0.1 });
  const second = state.extractMaterial(0, { volume: 0.1, sampleArea: 0.1 });

  assert.equal(state.budgets.sample.count, 2);
  assert.ok(
    Math.abs(
      state.budgets.sample.removedBulkVolume - 0.2
    ) <= TOLERANCE.volume
  );
  assert.ok(
    Math.abs(
      state.budgets.sample.removedGoldFine -
        (first.removedGoldFine + second.removedGoldFine)
    ) <= TOLERANCE.gold
  );
  assert.equal(state.getColumn(0).strata.length, 3);
  const after = state.totals();
  assert.ok(
    Math.abs(before.bulkVolume - after.bulkVolume - 0.2) <= TOLERANCE.volume
  );
  const validation = state.validate();
  assert.ok(validation.ok, JSON.stringify(validation.issues));
});

test("V2 extraction atomique: rollback avant/après événement", () => {
  for (const after of [false, true]) {
    const state = makeGeologyState(1);
    addThreeStrata(state, 0);
    const before = captureGeologySnapshot(state);
    const log = state.events;
    const original = log.add;
    log.add = function (event) {
      if (event.type === EVENT_TYPE.SAMPLE) {
        if (after) original.call(this, event);
        throw new Error("injected sample event");
      }
      return original.call(this, event);
    };
    try {
      assert.throws(
        () => state.extractMaterial(0, { volume: 0.4, sampleArea: 0.2, period: 4 }),
        /injected sample event/
      );
    } finally {
      log.add = original;
      delete log.add;
    }
    assert.deepEqual(captureGeologySnapshot(state), before);
    assert.ok(state.validate().ok, JSON.stringify(state.validate().issues));
  }
});

test("V2 extraction atomique: rollback surface et budgets", () => {
  {
    const state = makeGeologyState(1);
    addThreeStrata(state, 0);
    const before = captureGeologySnapshot(state);
    const original = state._refreshSurface;
    state._refreshSurface = function (cell) {
      original.call(this, cell);
      throw new Error("injected surface update");
    };
    try {
      assert.throws(
        () => state.extractMaterial(0, { volume: 0.4, sampleArea: 0.2, period: 4 }),
        /injected surface update/
      );
    } finally {
      state._refreshSurface = original;
      delete state._refreshSurface;
    }
    assert.deepEqual(captureGeologySnapshot(state), before);
  }
  {
    const state = makeGeologyState(1);
    addThreeStrata(state, 0);
    const before = captureGeologySnapshot(state);
    const sample = state.budgets.sample;
    const savedBulk = sample.removedBulkVolume;
    let armed = true;
    let bulk = savedBulk;
    Object.defineProperty(sample, "removedBulkVolume", {
      configurable: true,
      enumerable: true,
      get() { return bulk; },
      set(value) {
        if (armed) {
          armed = false;
          throw new Error("injected budget update");
        }
        bulk = value;
      },
    });
    assert.throws(
      () => state.extractMaterial(0, { volume: 0.4, sampleArea: 0.2, period: 4 }),
      /injected budget update/
    );
    Object.defineProperty(sample, "removedBulkVolume", {
      value: savedBulk,
      writable: true,
      enumerable: true,
      configurable: true,
    });
    assert.deepEqual(captureGeologySnapshot(state), before);
  }
});

test("V2 extraction atomique: reprise après rollback et conservation", () => {
  const failed = makeGeologyState(1);
  const reference = makeGeologyState(1);
  const fresh = makeGeologyState(1);
  for (const state of [failed, reference, fresh]) addThreeStrata(state, 0);

  const log = failed.events;
  const original = log.add;
  log.add = function (event) {
    if (event.type === EVENT_TYPE.SAMPLE) throw new Error("injected sample event");
    return original.call(this, event);
  };
  try {
    assert.throws(
      () => failed.extractMaterial(0, { volume: 0.4, sampleArea: 0.2, period: 4 }),
      /injected sample event/
    );
  } finally {
    log.add = original;
    delete log.add;
  }
  assert.deepEqual(captureGeologySnapshot(failed), captureGeologySnapshot(fresh));

  const result = failed.extractMaterial(0, { volume: 0.4, sampleArea: 0.2, period: 4 });
  const expected = reference.extractMaterial(0, { volume: 0.4, sampleArea: 0.2, period: 4 });
  assert.deepEqual(result, expected);
  assert.deepEqual(captureGeologySnapshot(failed), captureGeologySnapshot(reference));
  assert.ok(failed.validate().ok, JSON.stringify(failed.validate().issues));

  const before = fresh.totals();
  const after = failed.totals();
  assert.ok(Math.abs(before.bulkVolume - after.bulkVolume - result.removedBulkVolume) <= TOLERANCE.volume);
  assert.ok(Math.abs(before.solidVolume - after.solidVolume - result.removedSolidVolume) <= TOLERANCE.volume);
  assert.ok(Math.abs(before.goldFine - after.goldFine - result.removedGoldFine) <= TOLERANCE.gold);
  assert.ok(Math.abs(before.goldCoarse - after.goldCoarse - result.removedGoldCoarse) <= TOLERANCE.gold);
});

test("V2 prospection M8B: battée statistique déterministe et conservation", () => {
  const options = {
    goldFine: 1,
    goldCoarse: 0.5,
    sampleVolume: 0.02,
    seed: "m8b-pan",
    sampleId: 7,
    tool: PROSPECTION_TOOLS.pan,
    waterLiters: 20,
    durationSeconds: 600,
  };
  const a = simulatePan(options);
  const b = simulatePan(options);
  assert.deepEqual(a, b);
  assert.equal(a.detected, true);
  assert.ok(a.fine.particleCount > 1);
  assert.ok(a.coarse.particleCount > 1);
  assert.ok(a.fine.recoveryProbability > 0 && a.fine.recoveryProbability < 1);
  assert.ok(
    Math.abs(a.recoveredFine + a.lostFine - options.goldFine) <=
      TOLERANCE.gold
  );
  assert.ok(
    Math.abs(a.recoveredCoarse + a.lostCoarse - options.goldCoarse) <=
      TOLERANCE.gold
  );
  assert.ok(a.observedFine <= a.recoveredFine + TOLERANCE.gold);
  assert.ok(a.observedCoarse <= a.recoveredCoarse + TOLERANCE.gold);

  const other = simulatePan({ ...options, sampleId: 8 });
  assert.notEqual(other.rngLabel, a.rngLabel);

  const sterile = simulatePan({
    ...options,
    goldFine: 1e-9,
    goldCoarse: 0,
  });
  assert.equal(sterile.detected, false);
  assert.equal(sterile.observedFine, 0);
  assert.ok(
    Math.abs(sterile.recoveredFine + sterile.lostFine - 1e-9) <= 1e-12
  );
});

test("V2 prospection M8B: service, connaissance joueur et conservation globale", () => {
  const result = runV2Simulation({
    seed: "m8b-service",
    size: 20,
    cellMeters: 4,
    periods: 1,
  });
  let cell = -1;
  let shallowestGold = Infinity;
  let thickness = 0;
  for (let index = 0; index < result.geology.cellCount; index++) {
    const column = result.geology.getColumn(index);
    const current = column.surface - column.bedrockTop;
    if (current > thickness) thickness = current;
    let depth = 0;
    for (let position = column.strata.length - 1; position >= 0; position--) {
      const stratum = column.strata[position];
      if (
        stratum.goldFine + stratum.goldCoarse > 0 &&
        depth < shallowestGold
      ) {
        shallowestGold = depth;
        cell = index;
      }
      depth += stratum.thickness;
    }
  }
  assert.ok(cell >= 0, "aucune cellule aurifère");
  assert.ok(thickness > 0.4);

  const service = ProspectionService.fromSimulation(result, {
    seed: "m8b-service/prospection",
  });
  const sample = service.extractSample({
    cell,
    volume: 0.02,
    sampleArea: 0.05,
  });
  assert.equal(sample.id, 0);
  assert.ok(sample.strata.length > 0);
  assert.equal(sample.pan, null);
  assert.doesNotMatch(JSON.stringify(sample), /goldFine|goldCoarse/);

  const pan = service.panSample(sample.id);
  assert.equal(pan.sampleId, sample.id);
  assert.equal(typeof pan.detected, "boolean");
  assert.match(pan.interpretation, /or observé|ne prouve pas/);

  const knowledge = service.getKnowledge(cell);
  assert.equal(knowledge.sampleCount, 1);
  assert.equal(knowledge.panCount, 1);
  assert.doesNotMatch(
    JSON.stringify(service.snapshot()),
    /goldFine|goldCoarse/
  );
  assert.doesNotMatch(
    JSON.stringify(service.observeCell(cell)),
    /goldFine|goldCoarse/
  );

  const validation = service.validate();
  assert.ok(validation.ok, JSON.stringify(validation.issues));
  assert.ok(validation.conservation);
  assert.equal(validation.conservation.ok, true);
  const audit = service.getInternalAudit();
  assert.ok(
    Math.abs(
      audit.samples.extractedBulkVolume - sample.volume
    ) <= TOLERANCE.volume
  );
  assert.ok(
    audit.samples.extractedGoldFine + audit.samples.extractedGoldCoarse > 0
  );
  assert.ok(
    Math.abs(
      audit.conservation.final.sampledGoldFine -
        audit.samples.extractedGoldFine
    ) <= TOLERANCE.gold
  );
  assert.ok(
    Math.abs(
      audit.conservation.final.sampledGoldCoarse -
        audit.samples.extractedGoldCoarse
    ) <= TOLERANCE.gold
  );

  const simulationValidation = validateV2Simulation(result, {
    samples: service.state.samples,
  });
  assert.equal(simulationValidation.ok, true);
});

test("V2 prospection M8B: conditions, outils et résultat négatif non concluant", () => {
  const state = makeGeologyState(1);
  state.addDeposit(0, {
    period: 1,
    process: PROCESS.BAR,
    litho: LITHO.SAND,
    thickness: 2,
    porosity: 0.3,
    goldFine: 0,
    goldCoarse: 0,
  });
  const service = new ProspectionService({
    geology: state,
    seed: "m8b-sterile",
  });

  assert.throws(
    () => service.extractSample({ cell: 0, tool: "pan", waterLiters: 1 }),
    /eau/
  );
  assert.throws(
    () =>
      service.extractSample({
        cell: 0,
        tool: "shovel",
        volume: 0.2,
        sampleArea: 0.05,
      }),
    /profondeur/
  );

  const sample = service.extractSample({
    cell: 0,
    tool: "pan",
    volume: 0.02,
    sampleArea: 0.05,
    conditions: { frozen: true },
  });
  assert.equal(sample.tool, "pan");
  assert.ok(sample.durationSeconds > 1000);
  assert.ok(sample.waterLiters >= 20);

  const pan = service.panSample(sample.id);
  assert.equal(pan.detected, false);
  assert.equal(pan.observedTotal, 0);
  assert.match(pan.interpretation, /ne prouve pas l'absence/);
  const knowledge = service.getKnowledge(0);
  assert.equal(knowledge.negativeCount, 1);
  assert.equal(knowledge.detected, false);
  assert.match(knowledge.interpretation, /ne prouve pas l'absence/);
  assert.doesNotMatch(JSON.stringify(knowledge), /goldFine|goldCoarse/);

  const ledger = new SampleLedger();
  const player = new PlayerKnowledge();
  assert.equal(ledger.length, 0);
  assert.equal(player.size, 0);
  const validation = service.validate();
  assert.ok(validation.ok, JSON.stringify(validation.issues));
});

test("V2 diagnostic M7B: --details produit les sections texte", () => {
  const output = execFileSync(
    process.execPath,
    ["tools/diagnose-v2.js", "--size=12", "--periods=1", "--details"],
    { cwd: process.cwd(), encoding: "utf8" }
  );
  assert.match(output, /Détails de conservation:/);
  assert.match(output, /Détails géomorphologie:/);
  assert.match(output, /Détails stratigraphie:/);
  assert.match(output, /Détails validation:/);
  assert.match(output, /cumul/);
});

function makeErosionConfig(overrides = {}) {
  return {
    ...EROSION_DEFAULTS,
    baseDepth: 1,
    maxDepthPerPeriod: 10,
    maxBedrockDepthPerPeriod: 2,
    referenceDischarge: 1,
    referenceSlope: 0.02,
    minStreamPower: 0.01,
    lateralFraction: 0,
    ...overrides,
  };
}

function makePlanarSurface(size, slope) {
  return makeSurface(size, (x, y) => 20 - x * slope - y * slope * 0.01);
}

function makeBowlSurface(size) {
  const center = (size - 1) / 2;
  return makeSurface(
    size,
    (x, y) => 10 + Math.hypot(x - center, y - center) * 2
  );
}

function pushSedimentRecord(ledger, overrides = {}) {
  return ledger.push({
    eventId: 0,
    period: 1,
    cell: 0,
    origin: MATERIAL.SEDIMENT,
    process: PROCESS.CHANNEL,
    litho: LITHO.SAND,
    grainClass: GRAIN_CLASS.SAND,
    mechanism: EROSION_MECHANISM.VERTICAL,
    partial: false,
    bulkVolume: 1.4285714285714286,
    solidVolume: 1,
    mass: 2650,
    goldFine: 1,
    goldCoarse: 0.5,
    ...overrides,
  });
}

function isOnDownstreamPath(hydrology, source, target) {
  let cell = source;
  for (let steps = 0; steps <= hydrology.cellCount; steps++) {
    if (cell === target) return true;
    const next = hydrology.down[cell];
    if (next < 0) return false;
    cell = next;
  }
  return false;
}

function assertTransportConservation(totals, label = "transport") {
  const checks = [
    ["bulkVolume", TOLERANCE.volume],
    ["solidVolume", TOLERANCE.volume],
    ["mass", TOLERANCE.mass],
    ["goldFine", TOLERANCE.gold],
    ["goldCoarse", TOLERANCE.gold],
  ];
  for (const [metric, tolerance] of checks) {
    const balance =
      totals.remaining[metric] +
      totals.deposited[metric] +
      totals.exported[metric];
    assert.ok(
      Math.abs(totals.initial[metric] - balance) <= tolerance,
      `${label}: conservation ${metric} (${totals.initial[metric]} != ${balance})`
    );
  }
}

function makeM5Geology({
  size = 5,
  cells = [10, 11, 12],
  bodyThickness = 2,
  coverThickness = 0,
  bedrockAltitude = 0,
  bodyLitho = LITHO.GRAVEL,
  goldFine = 1,
  goldCoarse = 0.5,
} = {}) {
  const bedrockTop = new Float32Array(size * size);
  if (bedrockAltitude !== 0) {
    for (const cell of cells) bedrockTop[cell] = bedrockAltitude;
  }
  const geology = new GeologyState({ size, cellMeters: 1, bedrockTop });
  if (bodyThickness > 0) {
    for (const cell of cells) {
      geology.addDeposit(cell, {
        period: 1,
        process: PROCESS.CHANNEL,
        litho: bodyLitho,
        thickness: bodyThickness,
        porosity: 0.2,
        goldFine,
        goldCoarse,
      });
    }
  }
  if (coverThickness > 0) {
    for (const cell of cells) {
      geology.addDeposit(cell, {
        period: 2,
        process: PROCESS.OVERBANK,
        litho: LITHO.SILT,
        thickness: coverThickness,
        porosity: 0.4,
      });
    }
  }
  return geology;
}

function makeM5Record({
  geology,
  size,
  period,
  activeCells = [],
  dischargeValue = 10,
  downOverrides = {},
  basinOverrides = {},
  surface = null,
} = {}) {
  const cellCount = size * size;
  const mask = new Uint8Array(cellCount);
  const discharge = new Float64Array(cellCount);
  const accum = new Float64Array(cellCount);
  const down = new Int32Array(cellCount).fill(-1);
  const basinId = new Int32Array(cellCount);
  for (const cell of activeCells) {
    mask[cell] = 1;
    discharge[cell] = dischargeValue;
    accum[cell] = dischargeValue;
  }
  for (const [cell, target] of Object.entries(downOverrides)) {
    down[Number(cell)] = target;
  }
  for (const [cell, value] of Object.entries(basinOverrides)) {
    basinId[Number(cell)] = value;
  }
  return {
    period,
    eventId: period - 1,
    fingerprint: `m5-p${period}`,
    fields: {
      surface: Float32Array.from(surface ?? geology.surface),
      filled: new Float32Array(cellCount),
      down,
      accum,
      discharge,
      basinId,
      networkMask: mask,
    },
  };
}

function makeM5Hydrology(records, currentPeriod = null) {
  return {
    history: records,
    currentPeriod:
      currentPeriod ?? records[records.length - 1].period,
    current: null,
  };
}

function m5DownPath(cells) {
  const down = {};
  for (let index = 0; index < cells.length - 1; index++) {
    down[cells[index]] = cells[index + 1];
  }
  return down;
}

function m5AlternateDown(cells, activeNeighbor, cellCount) {
  const down = {};
  for (let index = 0; index < cells.length; index++) {
    down[cells[index]] = (activeNeighbor + index) % cellCount;
  }
  return down;
}

function makeM5Scenario({
  size = 5,
  cells = [10, 11, 12],
  activeNeighbor = 6,
  bodyThickness = 2,
  coverThickness = 0,
  bedrockAltitude = 0,
  bodyLitho = LITHO.GRAVEL,
  goldFine = 1,
  goldCoarse = 0.5,
  p1Active = null,
  p1DischargeValue = 10,
  p1DownOverrides = null,
  p2Active = null,
  p2DischargeValue = 5,
  p2DownOverrides = null,
  p2BasinOverrides = null,
  p2DischargeOverrides = null,
  options = {},
} = {}) {
  const geology = makeM5Geology({
    size,
    cells,
    bodyThickness,
    coverThickness,
    bedrockAltitude,
    bodyLitho,
    goldFine,
    goldCoarse,
  });
  const p1 = makeM5Record({
    geology,
    size,
    period: 1,
    activeCells: p1Active ?? cells,
    dischargeValue: p1DischargeValue,
    downOverrides: p1DownOverrides ?? m5DownPath(cells),
  });
  const p2 = makeM5Record({
    geology,
    size,
    period: 2,
    activeCells: p2Active ?? [activeNeighbor],
    dischargeValue: p2DischargeValue,
    downOverrides:
      p2DownOverrides ??
      m5AlternateDown(cells, activeNeighbor, size * size),
    basinOverrides: p2BasinOverrides ?? { [cells[0]]: 1 },
  });
  if (p2DischargeOverrides) {
    for (const [cell, value] of Object.entries(p2DischargeOverrides)) {
      p2.fields.discharge[Number(cell)] = value;
      p2.fields.accum[Number(cell)] = value;
    }
  }
  const hydrology = makeM5Hydrology([p1, p2]);
  const state = new GeomorphologyState({ geology, hydrology, options });
  return { size, cells, geology, hydrology, p1, p2, state };
}


function makeM6Cycle({
  size = 7,
  addStrata = false,
  sourceGoldFine = 10,
  sourceGoldCoarse = 5,
  sourceThickness = 1,
  sourceCells = null,
} = {}) {
  const bedrockTop = makeSurface(size, (x, y) => 20 - x * 1.2 - y * 0.1);
  const geology = new GeologyState({
    size,
    cellMeters: 1,
    bedrockTop: Float32Array.from(bedrockTop),
  });
  if (addStrata) {
    for (let cell = 0; cell < size * size; cell++) {
      geology.addDeposit(cell, {
        period: 1,
        process: PROCESS.CHANNEL,
        litho: LITHO.GRAVEL,
        thickness: 1,
        porosity: 0.3,
        goldFine: 1,
        goldCoarse: 0.5,
      });
    }
  }
  const erosion = new ErosionState({
    geology,
    hydrologyOptions: {
      boundary: "open",
      channelThreshold: 1,
      cellMeters: 1,
    },
  });
  const sedimentation = new SedimentationState({
    erosionState: erosion,
    transportOptions: { referenceDischarge: 1, referenceSlope: 0.05 },
  });
  const gold = new GoldCycleState({
    geology,
    erosionState: erosion,
    sedimentationState: sedimentation,
  });
  const cells =
    sourceCells ??
    Array.from({ length: size * size }, (_, index) => index);
  for (const cell of cells) {
    gold.addSource({
      cell,
      goldFine: sourceGoldFine,
      goldCoarse: sourceGoldCoarse,
      thickness: sourceThickness,
    });
  }
  return { size, geology, erosion, sedimentation, gold };
}

function captureGeologySnapshot(state) {
  const st = state.strata;
  return {
    size: state.size,
    cellMeters: state.cellMeters,
    currentPeriod: state.currentPeriod,
    bedrockTop: Array.from(state.bedrockTop),
    surface: Array.from(state.surface),
    budgets: structuredClone(state.budgets),
    events: structuredClone(state.events.all()),
    eventIds: Array.from(state.events.byId.keys()),
    nextEventId: state.events.nextId,
    top: Array.from(st.top),
    count: st.count,
    capacity: st.capacity,
    freeTop: st.freeTop,
    eventId: Array.from(st.eventId),
    period: Array.from(st.period),
    process: Array.from(st.process),
    litho: Array.from(st.litho),
    thickness: Array.from(st.thickness),
    porosity: Array.from(st.porosity),
    goldFine: Array.from(st.goldFine),
    goldCoarse: Array.from(st.goldCoarse),
    next: Array.from(st.next),
  };
}

function makeGeologyState(size) {
  const bedrockTop = new Float32Array(size * size).fill(100);
  return new GeologyState({ size, cellMeters: 4, bedrockTop });
}

function makeSurface(size, fn) {
  const surface = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      surface[y * size + x] = fn(x, y);
    }
  }
  return surface;
}

function makeGeologyFromSurface(surface, size, cellMeters = 1) {
  return new GeologyState({
    size,
    cellMeters,
    bedrockTop: Float32Array.from(surface),
  });
}

function makeEdgeOutlets(size) {
  const outlets = [];
  for (let y = 0; y < size; y++) {
    outlets.push(y * size);
    outlets.push(y * size + size - 1);
  }
  return outlets;
}

function makeCaptureBedrock(size) {
  return makeSurface(size, (x, y) => {
    let z = 10 - x * 0.1;
    if (x === 3) z += 1.5;
    if (x === 3 && y === 3) z = 9.7;
    return z;
  });
}

function addThreeStrata(state, cell) {
  state.addDeposit(cell, {
    period: 1,
    process: PROCESS.CHANNEL,
    litho: LITHO.GRAVEL,
    thickness: 1,
    porosity: 0.25,
    goldFine: 1,
    goldCoarse: 0.5,
  });
  state.addDeposit(cell, {
    period: 2,
    process: PROCESS.OVERBANK,
    litho: LITHO.SILT,
    thickness: 2,
    porosity: 0.4,
    goldFine: 0.5,
    goldCoarse: 0.25,
  });
  state.addDeposit(cell, {
    period: 3,
    process: PROCESS.BAR,
    litho: LITHO.SAND,
    thickness: 3,
    porosity: 0.3,
    goldFine: 0.1,
    goldCoarse: 0.4,
  });
}

test("Affichage: cohérence masse/volume/teneur sur toutes les cellules", () => {
  const c = worldA.columns;
  const N = worldA.size;
  const A = c.cellArea;
  let checked = 0;
  for (let i = 0; i < N * N; i++) {
    const col = getColumn(c, i);
    for (let l = 1; l < 5; l++) {
      const L = col[l];
      if (!(L.goldMass > 0) || !(L.thickness > 1e-4)) continue;
      const exactGrade = L.goldMass / (L.thickness * A);
      assert.ok(
        Math.abs(exactGrade - L.grade) <= Math.abs(exactGrade) * 1e-12 + 1e-12,
        "teneur getColumn incohérente cell " + i + " L" + l
      );
      const gs = formatGrade(L.grade);
      const ms = formatMass(L.goldMass);
      const g = parseGrade(gs);
      if (g === null) continue;
      const m = parseMass(ms);
      const massUnit = ms.endsWith("mg") ? 1e-3
        : ms.endsWith("kg") ? 1e3
        : ms.endsWith(" t") ? 1e6 : 1;
      const tol =
        0.5 * Math.pow(10, -decimalsOf(ms)) * massUnit +
        0.5 * Math.pow(10, -decimalsOf(gs)) * L.thickness * A;
      const dev = Math.abs(m - g * L.thickness * A);
      assert.ok(
        dev <= tol + 1e-12,
        `cell ${i} L${l}: masse ${ms} vs teneur ${gs}, écart ${dev.toExponential(2)} g > tol ${tol.toExponential(2)} g`
      );
      checked++;
    }
  }
  assert.ok(checked > 500, "trop peu de lignes vérifiées: " + checked);
});

test("Conservation: somme des couches = or déposé, phases cohérentes", () => {
  const c = worldA.columns;
  const g = worldA.ledger.gold;
  let sum = 0;
  for (let i = 0; i < c.goldMass[2].length; i++) sum += c.goldMass[2][i] + c.goldMass[3][i];
  assert.ok(Math.abs(sum - g.deposited) < 1e-3, "écart couches/déposé: " + (sum - g.deposited));
  const byPhaseCalc = [];
  let phaseSum = 0;
  for (const arr of worldA.phaseGold) {
    let s = 0;
    let min = Infinity;
    for (let i = 0; i < arr.length; i++) {
      s += arr[i];
      if (arr[i] < min) min = arr[i];
    }
    byPhaseCalc.push(s);
    phaseSum += s;
    assert.ok(min >= 0, "masse de phase négative");
  }
  for (let k = 0; k < byPhaseCalc.length; k++) {
    assert.ok(Math.abs(byPhaseCalc[k] - g.byPhase[k]) < 1e-3, "phase " + k + " incohérente");
  }
  assert.ok(Math.abs(phaseSum - (g.released - g.inTransit)) < 1e-3);
});

test("Recyclage: transfert interne sans création d'or", () => {
  const g = worldA.ledger.gold;
  const sourceMass = worldA.sources.reduce((a, s) => a + s.releasedMass, 0);
  assert.ok(g.reworked > 0, "aucun recyclage observé");
  assert.ok(g.reworked < g.deposited, "recyclage incohérent avec le déposé");
  assert.ok(Math.abs(sourceMass - g.released) < 1e-6, "or libéré != somme des sources");
  assert.ok(Math.abs(g.released - (g.deposited + g.inTransit)) < 1e-6);
  assert.equal(worldA.phaseGold.length, worldA.paths.length);
});

test("Formatage: unités lisibles, séparateurs FR et précision adaptative", () => {
  assert.equal(frNumber(48317, 0), "48" + NBSP + "317");
  assert.equal(frNumber(1234567.891, 2), "1" + NBSP + "234" + NBSP + "567,89");
  assert.equal(formatMass(0.2104998230934143), "210 mg");
  assert.equal(formatMass(48.31703186035156), "48,317 g");
  assert.equal(formatMass(483.17), "483,17 g");
  assert.equal(formatMass(999.94), "999,94 g");
  assert.equal(formatMass(1000), "1,00 kg");
  assert.equal(formatMass(8029.462050204165), "8,03 kg");
  assert.equal(formatMass(1457.335376036341), "1,46 kg");
  assert.equal(formatMass(1e6), "1,00 t");
  assert.equal(formatMass(0), "0 mg");
  assert.equal(formatMass(-5), "0 mg");
  assert.equal(formatMass(NaN), "—");
  assert.equal(formatGrade(20.132095808502203), "20,132 g/m³");
  assert.equal(formatGrade(0.01278687917973982), "0,0128 g/m³");
  assert.equal(formatGrade(1.529598593711853), "1,530 g/m³");
  assert.equal(formatGrade(0.0001234), "0,000123 g/m³");
  assert.equal(formatGrade(0.00005), "< 0,0001 g/m³");
  assert.equal(formatGrade(0), "0 g/m³");
  assert.equal(formatVolume(2.4), "2,40 m³");
  assert.equal(formatThickness(0.15000000596046448), "0,15 m");
  assert.equal(formatThickness(1.028885841369629), "1,03 m");
  const relErr = Math.abs(parseGrade(formatGrade(0.01278687917973982)) - 0.01278687917973982) / 0.01278687917973982;
  assert.ok(relErr < 0.01, "précision teneur faible insuffisante: " + (relErr * 100).toFixed(2) + "%");
});

function parseFrNumber(str) {
  return parseFloat(str.replace(/\u202F/g, "").replace(",", "."));
}

function parseMass(str) {
  const [num, unit] = str.split(" ");
  const f = unit === "mg" ? 1e-3 : unit === "g" ? 1 : unit === "kg" ? 1e3 : 1e6;
  return parseFrNumber(num) * f;
}

function parseGrade(str) {
  if (str.startsWith("<")) return null;
  return parseFrNumber(str.replace(" g/m³", ""));
}

function decimalsOf(str) {
  const m = str.match(/,(\d+)/);
  return m ? m[1].length : 0;
}

test("Audit: registre complet conservé", () => {
  const snap = worldA.ledger.snapshot();
  assert.ok(snap.seed && snap.params && snap.rules && snap.stages.length >= 8);
  mkdirSync(new URL("../audit", import.meta.url).pathname, { recursive: true });
  writeFileSync(
    new URL("../audit/audit-report.json", import.meta.url),
    JSON.stringify(snap, null, 2)
  );
});

const fails = results.filter((r) => !r.ok);
if (results.length === 0) {
  console.error(`Aucun test ne correspond au filtre: ${filter}`);
  process.exit(1);
}
console.log(
  `\n${results.length - fails.length}/${results.length} tests réussis` +
    (filter ? ` (filtre « ${filter} », ${skipped} ignoré(s))` : "")
);
if (fails.length) process.exit(1);
