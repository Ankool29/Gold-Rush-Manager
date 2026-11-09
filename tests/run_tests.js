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
  PROCESS,
  LITHO,
  TOLERANCE,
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
