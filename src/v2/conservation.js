import { TOLERANCE } from "./constants.js";

export function computeConservationBalance({
  geology,
  transport,
  gold,
  initialTotals,
  initialSourceTotals,
  samples = null,
} = {}) {
  validateInputs({
    geology,
    transport,
    gold,
    initialTotals,
    initialSourceTotals,
    samples,
  });

  const stored = geology.totals();
  const transportTotals = transport.totals();
  const sourceTotals = gold.getSources().totals();
  const inventory = gold.inventory();
  const bedrock = geology.budgets.bedrock;
  const sampleTotals = samples ? samples.totals() : emptySampleTotals();

  const initial = {
    bulkVolume: initialTotals.bulkVolume ?? 0,
    solidVolume: initialTotals.solidVolume ?? 0,
    goldFine:
      (initialTotals.goldFine ?? 0) + (initialSourceTotals.initialFine ?? 0),
    goldCoarse:
      (initialTotals.goldCoarse ?? 0) +
      (initialSourceTotals.initialCoarse ?? 0),
  };
  const bedrockEroded = {
    bulkVolume: bedrock.erodedBulkVolume ?? 0,
    solidVolume: bedrock.erodedSolidVolume ?? 0,
  };
  const final = {
    storedBulkVolume: stored.bulkVolume,
    storedSolidVolume: stored.solidVolume,
    storedGoldFine: stored.goldFine,
    storedGoldCoarse: stored.goldCoarse,
    transitBulkVolume: transportTotals.remaining.bulkVolume,
    transitSolidVolume: transportTotals.remaining.solidVolume,
    transitGoldFine: transportTotals.remaining.goldFine,
    transitGoldCoarse: transportTotals.remaining.goldCoarse,
    exportedBulkVolume: transportTotals.exported.bulkVolume,
    exportedSolidVolume: transportTotals.exported.solidVolume,
    exportedGoldFine: transportTotals.exported.goldFine,
    exportedGoldCoarse: transportTotals.exported.goldCoarse,
    sourceRemainingGoldFine: sourceTotals.remainingFine,
    sourceRemainingGoldCoarse: sourceTotals.remainingCoarse,
    pendingGoldFine: inventory.pendingFine,
    pendingGoldCoarse: inventory.pendingCoarse,
    sampledBulkVolume: sampleTotals.extractedBulkVolume,
    sampledSolidVolume: sampleTotals.extractedSolidVolume,
    sampledMass: sampleTotals.extractedMass,
    sampledGoldFine: sampleTotals.extractedGoldFine,
    sampledGoldCoarse: sampleTotals.extractedGoldCoarse,
    sampleProcessedBulkVolume: sampleTotals.processedBulkVolume,
    sampleProcessedSolidVolume: sampleTotals.processedSolidVolume,
    sampleProcessedMass: sampleTotals.processedMass,
    sampleResidueBulkVolume: sampleTotals.residueBulkVolume,
    sampleResidueSolidVolume: sampleTotals.residueSolidVolume,
    sampleResidueMass: sampleTotals.residueMass,
    sampleRecoveredGoldFine: sampleTotals.recoveredGoldFine,
    sampleRecoveredGoldCoarse: sampleTotals.recoveredGoldCoarse,
    sampleLostGoldFine: sampleTotals.lostGoldFine,
    sampleLostGoldCoarse: sampleTotals.lostGoldCoarse,
    sampleUnprocessedGoldFine: sampleTotals.unprocessedGoldFine,
    sampleUnprocessedGoldCoarse: sampleTotals.unprocessedGoldCoarse,
  };

  const balances = {
    bulkVolume: makeBalance(
      initial.bulkVolume + bedrockEroded.bulkVolume,
      final.storedBulkVolume +
        final.transitBulkVolume +
        final.exportedBulkVolume +
        final.sampledBulkVolume,
      "volume apparent",
      "volume"
    ),
    solidVolume: makeBalance(
      initial.solidVolume + bedrockEroded.solidVolume,
      final.storedSolidVolume +
        final.transitSolidVolume +
        final.exportedSolidVolume +
        final.sampledSolidVolume,
      "volume solide",
      "volume"
    ),
    goldFine: makeBalance(
      initial.goldFine,
      final.storedGoldFine +
        final.transitGoldFine +
        final.exportedGoldFine +
        final.sourceRemainingGoldFine +
        final.pendingGoldFine +
        final.sampledGoldFine,
      "or fin",
      "gold"
    ),
    goldCoarse: makeBalance(
      initial.goldCoarse,
      final.storedGoldCoarse +
        final.transitGoldCoarse +
        final.exportedGoldCoarse +
        final.sourceRemainingGoldCoarse +
        final.pendingGoldCoarse +
        final.sampledGoldCoarse,
      "or grossier",
      "gold"
    ),
  };

  const issues = [];
  for (const [metric, balance] of Object.entries(balances)) {
    if (Math.abs(balance.residual) > balance.tolerance) {
      issues.push({
        type: "globalConservation",
        metric,
        label: balance.label,
        residual: balance.residual,
        tolerance: balance.tolerance,
        left: balance.left,
        right: balance.right,
      });
    }
  }

  if (samples) {
    issues.push(...checkSampleBudget(geology.budgets.sample, sampleTotals));
  }

  return {
    ok: issues.length === 0,
    issues,
    initial,
    bedrockEroded,
    final,
    balances,
    samples: sampleTotals,
  };
}

function emptySampleTotals() {
  return {
    extractedBulkVolume: 0,
    extractedSolidVolume: 0,
    extractedMass: 0,
    extractedGoldFine: 0,
    extractedGoldCoarse: 0,
    processedBulkVolume: 0,
    processedSolidVolume: 0,
    processedMass: 0,
    residueBulkVolume: 0,
    residueSolidVolume: 0,
    residueMass: 0,
    recoveredGoldFine: 0,
    recoveredGoldCoarse: 0,
    lostGoldFine: 0,
    lostGoldCoarse: 0,
    unprocessedGoldFine: 0,
    unprocessedGoldCoarse: 0,
  };
}

function checkSampleBudget(budget, totals) {
  if (!budget) {
    return [{ type: "sampleBudget", key: "absent" }];
  }
  const checks = [
    ["removedBulkVolume", totals.extractedBulkVolume, "volume"],
    ["removedSolidVolume", totals.extractedSolidVolume, "volume"],
    ["removedGoldFine", totals.extractedGoldFine, "gold"],
    ["removedGoldCoarse", totals.extractedGoldCoarse, "gold"],
  ];
  const issues = [];
  for (const [key, expected, kind] of checks) {
    const value = budget[key] ?? 0;
    const scale = Math.max(Math.abs(value), Math.abs(expected), 1);
    const tolerance =
      kind === "gold"
        ? Math.max(TOLERANCE.gold, scale * 1e-7)
        : Math.max(TOLERANCE.volume, scale * 1e-6);
    if (Math.abs(value - expected) > tolerance) {
      issues.push({
        type: "sampleBudget",
        key,
        value,
        expected,
        tolerance,
      });
    }
  }
  return issues;
}

function makeBalance(left, right, label, kind) {
  const scale = Math.max(Math.abs(left), Math.abs(right), 1);
  const tolerance =
    kind === "gold"
      ? Math.max(TOLERANCE.gold, scale * 1e-7)
      : Math.max(TOLERANCE.volume, scale * 1e-6);
  return {
    label,
    left,
    right,
    residual: left - right,
    tolerance,
  };
}

function validateInputs({
  geology,
  transport,
  gold,
  initialTotals,
  initialSourceTotals,
  samples,
}) {
  if (!geology || typeof geology.totals !== "function") {
    throw new TypeError("geology doit exposer totals()");
  }
  if (!transport || typeof transport.totals !== "function") {
    throw new TypeError("transport doit exposer totals()");
  }
  if (
    !gold ||
    typeof gold.inventory !== "function" ||
    typeof gold.getSources !== "function"
  ) {
    throw new TypeError("gold doit exposer inventory() et getSources()");
  }
  if (!initialTotals || typeof initialTotals !== "object") {
    throw new TypeError("initialTotals requis");
  }
  if (!initialSourceTotals || typeof initialSourceTotals !== "object") {
    throw new TypeError("initialSourceTotals requis");
  }
  if (
    samples != null &&
    (typeof samples !== "object" || typeof samples.totals !== "function")
  ) {
    throw new TypeError("samples doit exposer totals()");
  }
}
