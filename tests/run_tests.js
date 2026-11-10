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
  computeTransportCapacity,
  routeSediment,
  EROSION_DEFAULTS,
  EROSION_MECHANISM,
  GRAIN_CLASS,
  MATERIAL,
  PROCESS,
  LITHO,
  SEDIMENTATION_DEFAULTS,
  TOLERANCE,
  TRANSPORT_MODE,
  TRANSPORT_STATUS,
  EVENT_TYPE,
} from "../src/v2/index.js";
import { getColumn } from "../src/geo/columns.js";
import { meanOffset } from "../src/sim/channels.js";
import { hashArray } from "../src/audit/ledger.js";
import { formatMass, formatGrade, formatVolume, formatThickness, frNumber, NBSP } from "../src/ui/format.js";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import assert from "node:assert/strict";

const results = [];
function test(name, fn) {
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
  assert.ok(state.getCurrent().deposits.length > 0);
  assert.ok(state.getCurrent().exports.length >= 0);

  const totals = state.getTransport().totals();
  assert.ok(totals.byGrainClass.length > 0);
  assert.ok(totals.byOrigin.some((entry) => entry.key === MATERIAL.SEDIMENT));

  const deposit = state.getCurrent().deposits[0];
  const column = geology.getColumn(deposit.cell);
  const stratum = column.strata.find(
    (entry) => entry.eventId === deposit.eventId
  );
  assert.ok(stratum);
  assert.equal(stratum.period, 2);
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
console.log(`\n${results.length - fails.length}/${results.length} tests réussis`);
if (fails.length) process.exit(1);
