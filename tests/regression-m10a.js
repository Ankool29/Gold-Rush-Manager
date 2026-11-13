import assert from "node:assert/strict";
import {
  EROSION_MECHANISM,
  EVENT_TYPE,
  GRAIN_CLASS,
  GeologyState,
  GoldCycleState,
  LITHO,
  MATERIAL,
  PROCESS,
  SedimentLedger,
  SedimentTransportLedger,
  StrataStore,
  TRANSPORT_MODE,
  routeSediment,
} from "../src/v2/index.js";

const EXACT = 1e-9;
const results = [];

function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (error) {
    results.push({ name, ok: false, error });
  }
}

function expectReproduced(label, checks) {
  const failures = checks.filter(
    ({ actual, expected, tolerance = EXACT }) =>
      Math.abs(actual - expected) > tolerance
  );
  if (failures.length > 0) {
    const details = failures
      .map(
        ({ label: checkLabel, actual, expected, tolerance = EXACT }) =>
          `  - ${checkLabel}: attendu ${expected}, obtenu ${actual}, écart ${Math.abs(
            actual - expected
          )} (tolérance ${tolerance})`
      )
      .join("\n");
    assert.fail(`${label} non conforme:\n${details}`);
  }
}

test("P1-01 — les petits dépôts conservent solide, masse et or", () => {
  const cases = [
    { bulkVolume: 0.0005, solidVolume: 0.0003 },
    { bulkVolume: 0.001, solidVolume: 0.0006 },
    { bulkVolume: 0.000001, solidVolume: 0.0000006 },
  ];
  const checks = [];

  for (const { bulkVolume, solidVolume } of cases) {
    const geology = new GeologyState({
      size: 1,
      cellMeters: 4,
      bedrockTop: Float32Array.of(100),
    });
    const hydrology = {
      size: 1,
      cellCount: 1,
      cellMeters: 4,
      cellArea: 16,
      down: Int32Array.of(-1),
      filled: Float32Array.of(100),
      discharge: Float32Array.of(0),
      outlets: [],
    };
    geology.events.add({type:EVENT_TYPE.UNCONFORMITY,period:1,cell:0},1);
    const transport = new SedimentTransportLedger();
    const mass = solidVolume * 2650;
    const goldFine = 0.01;
    const goldCoarse = 0.005;
    transport.push({
      sourceEventId: 1,
      sourcePeriod: 1,
      sourceCell: 0,
      currentCell: 0,
      origin: MATERIAL.SEDIMENT,
      process: PROCESS.CHANNEL,
      litho: LITHO.SILT,
      grainClass: GRAIN_CLASS.SILT,
      mechanism: EROSION_MECHANISM.VERTICAL,
      transportMode: TRANSPORT_MODE.SUSPENSION,
      initial: {
        bulkVolume,
        solidVolume,
        mass,
        goldFine,
        goldCoarse,
      },
    });

    const routing = routeSediment({
      geology,
      hydrology,
      transport,
      period: 1,
    });
    assert.equal(
      routing.deposits.length,
      1,
      `le paquet de ${bulkVolume} m³ doit être déposé`
    );
    const deposit = routing.deposits[0];
    // M11E-5: routing commits its physical transaction. Re-applying its
    // receipt would duplicate the deposit. Non-representable parts stay active.
    const stored = geology.totals();
    const pending = transport.totals().remaining;
    const expectedPorosity = Math.fround(1 - solidVolume / bulkVolume);
    assert.ok(deposit.eventId != null && geology.events.get(deposit.eventId));
    assert.ok(deposit.thickness > 0 && deposit.bulkVolume > 0);
    assert.ok(deposit.bulkVolume <= bulkVolume && deposit.mass <= mass);
    assert.ok(transport.totals().deposited.mass <= mass);
    checks.push(
      { label: `bilan solide complet (apparent ${bulkVolume} m³)`,
        actual: stored.solidVolume + pending.solidVolume, expected: solidVolume },
      { label: `bilan masse physique (apparent ${bulkVolume} m³)`,
        actual: stored.solidVolume * 2650 + pending.mass, expected: mass },
      {
        label: `porosité (apparent ${bulkVolume} m³)`,
        actual: deposit.porosity,
        expected: expectedPorosity,
      },
      {
        label: `volume apparent géologique + restant (apparent ${bulkVolume} m³)`,
        actual: stored.bulkVolume + pending.bulkVolume,
        expected: bulkVolume,
      },
      {
        label: `volume solide stocké (apparent ${bulkVolume} m³)`,
        actual: stored.solidVolume,
        expected: deposit.solidVolume,
      },
      {
        label: `volume solide créé (apparent ${bulkVolume} m³)`,
        actual: stored.solidVolume - deposit.solidVolume,
        expected: 0,
      },
      {
        label: `masse créditée + restante (apparent ${bulkVolume} m³)`,
        actual: deposit.mass + pending.mass,
        expected: mass,
      },
      {
        label: `masse enregistrée (apparent ${bulkVolume} m³)`,
        actual: transport.totals().deposited.mass + pending.mass,
        expected: mass,
      },
      {
        label: `or fin géologique + restant (apparent ${bulkVolume} m³)`,
        actual: stored.goldFine + pending.goldFine,
        expected: goldFine,
      },
      {
        label: `or grossier géologique + restant (apparent ${bulkVolume} m³)`,
        actual: stored.goldCoarse + pending.goldCoarse,
        expected: goldCoarse,
      }
    );
  }

  expectReproduced("P1-01 conservation des petits dépôts", checks);
});

test("P1-02a — une libération d'or sous TOLERANCE.gold disparaît", () => {
  const geology = new GeologyState({
    size: 1,
    cellMeters: 4,
    bedrockTop: Float32Array.of(100),
  });
  const sediment = new SedimentLedger();
  for (let index = 0; index < 16; index++) {
    geology.events.add({type:EVENT_TYPE.UNCONFORMITY,period:1,cell:0},index+1);
    sediment.push({
      eventId: index + 1,
      period: 1,
      cell: 0,
      origin: MATERIAL.BEDROCK,
      process: PROCESS.ROCK,
      litho: LITHO.BEDROCK,
      grainClass: GRAIN_CLASS.ROCK,
      mechanism: EROSION_MECHANISM.VERTICAL,
      bulkVolume: 1,
      solidVolume: 1,
      mass: 2700,
      goldFine: 0,
      goldCoarse: 0,
    });
  }
  const gold = new GoldCycleState({
    geology,
    sediment,
    sources: [{ cell: 0, goldFine: 0.001, goldCoarse: 0, thickness: 1 }],
  });

  const release = gold.releaseSources({ period: 1 });
  const source = gold.getSources().get(0);
  const sedimentGold = sediment.totals().goldFine;
  const expectedPerRecord = 0.001 / 16;

  const recordGold = Array.from({ length: 16 }, (_, index) =>
    sediment.record(index).goldFine
  );

  expectReproduced("P1-02a conservation de l'or libéré", [
    {
      label: "or libéré déclaré",
      actual: release.primaryFine,
      expected: 0.001,
    },
    {
      label: "or ajouté aux sédiments",
      actual: sedimentGold,
      expected: 0.001,
    },
    {
      label: "or libéré par la source",
      actual: source.releasedFine,
      expected: 0.001,
    },
    {
      label: "or libéré au budget",
      actual: geology.budgets.gold.sourceReleasedFine,
      expected: 0.001,
    },
    {
      label: "or restant dans la source",
      actual: source.remainingFine,
      expected: 0,
    },
    {
      label: "or minimal par enregistrement",
      actual: Math.min(...recordGold),
      expected: expectedPerRecord,
    },
    {
      label: "or maximal par enregistrement",
      actual: Math.max(...recordGold),
      expected: expectedPerRecord,
    },
  ]);
  assert.ok(gold.validate().ok, JSON.stringify(gold.validate().issues));
});

test("P1-02b — une strate fine érodée perd son or sans le déclarer", () => {
  const store = new StrataStore({ size: 1, cellMeters: 4 });
  store.push(0, {
    eventId: 1,
    period: 1,
    process: PROCESS.CHANNEL,
    litho: LITHO.SAND,
    thickness: 5e-7,
    porosity: 0.3,
    goldFine: 1,
    goldCoarse: 0,
  });
  const goldBefore = store.totalGold(0);
  const result = store.erode(0, 1);

  expectReproduced("P1-02b conservation d'une strate fine", [
    {
      label: "or avant érosion",
      actual: goldBefore,
      expected: 1,
    },
    {
      label: "or retiré déclaré",
      actual: result.removedGoldFine,
      expected: 1,
    },
    {
      label: "épaisseur retirée déclarée",
      actual: result.removedThickness,
      expected: 5e-7,
    },
    {
      label: "volume apparent retiré",
      actual: result.removedBulkVolume,
      expected: 5e-7 * 16,
    },
    {
      label: "volume solide retiré",
      actual: result.removedSolidVolume,
      expected: 5e-7 * 16 * (1 - 0.3),
    },
    {
      label: "strate retirée déclarée",
      actual: result.removedStrata.length,
      expected: 1,
    },
    {
      label: "or de la strate retirée",
      actual: result.removedStrata[0]?.goldFine,
      expected: 1,
    },
    {
      label: "strate restante",
      actual: store.stratumCount(0),
      expected: 0,
    },
    {
      label: "or restant après érosion",
      actual: store.totalGold(0),
      expected: 0,
    },
  ]);

  const noGoldStore = new StrataStore({ size: 1, cellMeters: 4 });
  noGoldStore.push(0, {
    eventId: 1,
    period: 1,
    process: PROCESS.CHANNEL,
    litho: LITHO.SAND,
    thickness: 5e-7,
    porosity: 0.3,
    goldFine: 0,
    goldCoarse: 0,
  });
  const noGoldResult = noGoldStore.erode(0, 1);

  expectReproduced("P1-02b volume d'une strate fine sans or", [
    {
      label: "épaisseur retirée sans or",
      actual: noGoldResult.removedThickness,
      expected: 5e-7,
    },
    {
      label: "volume apparent retiré sans or",
      actual: noGoldResult.removedBulkVolume,
      expected: 5e-7 * 16,
    },
    {
      label: "volume solide retiré sans or",
      actual: noGoldResult.removedSolidVolume,
      expected: 5e-7 * 16 * (1 - 0.3),
    },
    {
      label: "strate retirée sans or",
      actual: noGoldResult.removedStrata.length,
      expected: 1,
    },
    {
      label: "strate restante sans or",
      actual: noGoldStore.stratumCount(0),
      expected: 0,
    },
  ]);

  const geology = new GeologyState({
    size: 1,
    cellMeters: 4,
    bedrockTop: Float32Array.of(100),
  });
  geology.addDeposit(0, {
    period: 1,
    process: PROCESS.CHANNEL,
    litho: LITHO.SAND,
    thickness: 5e-7,
    porosity: 0.3,
    goldFine: 1,
    goldCoarse: 0,
  });
  const geologyResult = geology.erode(0, 1, { period: 2 });

  expectReproduced("P1-02b budgets de la strate fine", [
    {
      label: "or retiré par la géologie",
      actual: geologyResult.removedGoldFine,
      expected: 1,
    },
    {
      label: "or érodé au budget",
      actual: geology.budgets.gold.erodedFine,
      expected: 1,
    },
    {
      label: "volume apparent érodé au budget",
      actual: geology.budgets.sediment.erodedBulkVolume,
      expected: 5e-7 * 16,
    },
    {
      label: "volume solide érodé au budget",
      actual: geology.budgets.sediment.erodedSolidVolume,
      expected: 5e-7 * 16 * (1 - 0.3),
    },
    {
      label: "or restant dans la colonne",
      actual: geology.totals().goldFine,
      expected: 0,
    },
  ]);
  assert.ok(geology.validate().ok, JSON.stringify(geology.validate().issues));
});

test("P1-03 — l'érosion de roche mère est comptée sans abaissement du bedrock", () => {
  const geology = new GeologyState({
    size: 1,
    cellMeters: 4,
    bedrockTop: Float32Array.of(1000),
  });
  const beforeTop = geology.bedrockTop[0];
  const beforeSurface = geology.surface[0];
  const requestedThickness = 0.00001;
  const steps = 1000;

  for (let index = 0; index < steps; index++) {
    geology.erodeBedrock(0, requestedThickness, { period: 1 });
  }

  const expectedLowering = requestedThickness * steps;
  const expectedVolume = expectedLowering * geology.cellArea;
  const actualLowering = beforeTop - geology.bedrockTop[0];
  const actualSurfaceLowering = beforeSurface - geology.surface[0];
  const declaredVolume = geology.budgets.bedrock.erodedBulkVolume;

  expectReproduced("P1-03 érosion sans abaissement", [
    {
      label: "abaissement du bedrock",
      actual: actualLowering,
      expected: expectedLowering,
    },
    {
      label: "abaissement de la surface",
      actual: actualSurfaceLowering,
      expected: expectedLowering,
    },
    {
      label: "volume géométrique érodé",
      actual: actualLowering * geology.cellArea,
      expected: expectedVolume,
    },
    {
      label: "volume déclaré",
      actual: declaredVolume,
      expected: expectedVolume,
    },
    {
      label: "volume déclaré sans abaissement",
      actual: declaredVolume - actualLowering * geology.cellArea,
      expected: 0,
    },
  ]);
});

for (const result of results) {
  if (result.ok) {
    console.log(`OK   ${result.name}`);
  } else {
    console.log(`FAIL ${result.name}`);
    console.log(result.error.message);
  }
}

const failures = results.filter((result) => !result.ok).length;
console.log(
  `\n${results.length - failures}/${results.length} reproductions conformes`
);
if (failures > 0) {
  process.exitCode = 1;
}
