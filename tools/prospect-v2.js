#!/usr/bin/env node
import { runV2Simulation } from "../src/v2/index.js";
import { ProspectionService } from "../src/prospection/index.js";

function parseArgs(argv) {
  const options = {};
  for (const arg of argv) {
    if (!arg.startsWith("--")) {
      throw new Error(`argument inconnu: ${arg}`);
    }
    const [rawKey, rawValue] = arg.slice(2).split("=");
    const key = rawKey.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    if (rawValue === undefined) {
      options[key] = true;
    } else if (rawValue === "true" || rawValue === "false") {
      options[key] = rawValue === "true";
    } else if (rawValue.trim() !== "" && Number.isFinite(Number(rawValue))) {
      options[key] = Number(rawValue);
    } else {
      options[key] = rawValue;
    }
  }
  return options;
}

function numberOption(options, key, fallback) {
  const value = options[key] ?? fallback;
  if (!Number.isFinite(value)) {
    throw new RangeError(`${key} doit être un nombre`);
  }
  return value;
}

function formatNumber(value, digits = 2) {
  return new Intl.NumberFormat("fr-FR", {
    maximumFractionDigits: digits,
  }).format(value);
}

function formatMass(value) {
  if (!Number.isFinite(value)) return "—";
  if (value > 0 && value < 0.001) {
    return `${formatNumber(value * 1e6, 2)} µg`;
  }
  if (value < 1) return `${formatNumber(value * 1e3, 3)} mg`;
  if (value < 1000) return `${formatNumber(value, 3)} g`;
  return `${formatNumber(value / 1000, 3)} kg`;
}

function formatGrade(value) {
  if (!Number.isFinite(value)) return "—";
  if (value > 0 && value < 0.0001) return "< 0,0001 g/m³";
  return `${formatNumber(value, 6)} g/m³`;
}

function findDemoCell(geology) {
  let thickest = { cell: -1, thickness: 0 };
  let shallowestGold = null;
  for (let index = 0; index < geology.cellCount; index++) {
    const column = geology.getColumn(index);
    const current = column.surface - column.bedrockTop;
    if (current > thickest.thickness) {
      thickest = { cell: index, thickness: current };
    }
    let depth = 0;
    for (let position = column.strata.length - 1; position >= 0; position--) {
      const stratum = column.strata[position];
      if (
        stratum.goldFine + stratum.goldCoarse > 0 &&
        (shallowestGold == null || depth < shallowestGold.depth)
      ) {
        shallowestGold = { cell: index, depth, thickness: current };
      }
      depth += stratum.thickness;
    }
  }
  if (shallowestGold) return shallowestGold;
  if (thickest.cell < 0 || thickest.thickness <= 0) {
    throw new Error("aucune cellule alluvionnaire disponible");
  }
  return thickest;
}

function printObservation(observation) {
  console.log(
    `Cellule #${observation.cell} (${observation.x}; ${observation.y})`
  );
  console.log(
    `  Surface ${formatNumber(observation.surface, 2)} m, roche mère ` +
      `${formatNumber(observation.bedrockTop, 2)} m, alluvions ` +
      `${formatNumber(observation.alluvialThickness, 2)} m`
  );
  console.log(`  ${observation.strata.length} strate(s) visible(s):`);
  const visible = observation.strata.slice(-12);
  for (const stratum of visible) {
    console.log(
      `    P${stratum.period} · ${stratum.lithoName} · ${stratum.processName} · ` +
        `${formatNumber(stratum.thickness, 3)} m`
    );
  }
  if (observation.strata.length > visible.length) {
    console.log(
      `    … ${observation.strata.length - visible.length} autre(s) strate(s)`
    );
  }
  if (observation.hydrology) {
    console.log(
      `  Hydrologie: réseau ${observation.hydrology.network ? "oui" : "non"}, ` +
        `débit ${formatNumber(observation.hydrology.discharge ?? 0, 2)}`
    );
  }
}

function printSample(sample) {
  console.log(`Prélèvement #${sample.id}:`);
  console.log(
    `  Volume ${formatNumber(sample.volume, 4)} m³, surface ` +
      `${formatNumber(sample.sampleArea, 3)} m², profondeur ` +
      `${formatNumber(sample.depth, 3)} m, outil ${sample.tool}`
  );
  console.log(
    `  Conditions: ${sample.conditions?.season ?? "—"}, ` +
      `gel ${sample.conditions?.frozen ? "oui" : "non"}, ` +
      `eau ${formatNumber(sample.waterLiters, 1)} L, ` +
      `temps ${formatNumber(sample.durationSeconds, 0)} s`
  );
  console.log("  Couches traversées:");
  for (const stratum of sample.strata) {
    console.log(
      `    ${formatNumber(stratum.bottomDepth, 3)}–` +
        `${formatNumber(stratum.topDepth, 3)} m · P${stratum.period} · ` +
        `${stratum.lithoName} · ${formatNumber(stratum.thickness, 3)} m`
    );
  }
}

function printPan(pan) {
  console.log("Battée:");
  console.log(`  Détection: ${pan.detected ? "or observé" : "non détecté"}`);
  console.log(
    `  Or observé: fin ${formatMass(pan.observedFine)}, ` +
      `grossier ${formatMass(pan.observedCoarse)}, ` +
      `total ${formatMass(pan.observedTotal)}`
  );
  console.log(
    `  Teneur estimée: ${formatGrade(pan.estimatedGradeTotal)} ` +
      `(limite ${formatGrade(pan.detectionLimitGradeFine)} pour le fin)`
  );
  console.log(`  Confiance: ${formatNumber(pan.confidence * 100, 1)} %`);
  console.log(`  Interprétation: ${pan.interpretation}`);
}

function printKnowledge(knowledge) {
  if (!knowledge) {
    console.log("Connaissance joueur: aucune observation");
    return;
  }
  console.log("Connaissance joueur:");
  console.log(
    `  Prélèvements ${knowledge.sampleCount}, battées ${knowledge.panCount}, ` +
      `positifs ${knowledge.detectedCount}, négatifs ${knowledge.negativeCount}`
  );
  console.log(
    `  Teneur observée estimée: ${formatGrade(
      knowledge.estimatedGradeTotal
    )}, confiance ${formatNumber(knowledge.confidence * 100, 1)} %`
  );
  console.log(`  Interprétation: ${knowledge.interpretation}`);
}

function printInternalAudit(audit, validation) {
  console.log("Audit interne (hors vue joueur):");
  console.log(
    `  Prélèvements: ${audit.samples.count}, volume ` +
      `${formatNumber(audit.samples.extractedBulkVolume, 4)} m³, ` +
      `solide ${formatNumber(audit.samples.extractedSolidVolume, 4)} m³`
  );
  console.log(
    `  Or prélevé: fin ${formatMass(audit.samples.extractedGoldFine)}, ` +
      `grossier ${formatMass(audit.samples.extractedGoldCoarse)}`
  );
  console.log(
    `  Or récupéré: fin ${formatMass(audit.samples.recoveredGoldFine)}, ` +
      `grossier ${formatMass(audit.samples.recoveredGoldCoarse)}`
  );
  console.log(
    `  Or perdu: fin ${formatMass(audit.samples.lostGoldFine)}, ` +
      `grossier ${formatMass(audit.samples.lostGoldCoarse)}`
  );
  console.log(
    `  Budget sample géologique: volume ` +
      `${formatNumber(audit.budgets.sample.removedBulkVolume, 4)} m³, ` +
      `or fin ${formatMass(audit.budgets.sample.removedGoldFine)}`
  );
  console.log(`  Validation: ${validation.ok ? "OK" : "ÉCHEC"}`);
  if (validation.conservation) {
    for (const [metric, balance] of Object.entries(
      validation.conservation.balances
    )) {
      const unit = metric.startsWith("gold") ? "g" : "m³";
      console.log(
        `    ${balance.label}: écart ${formatNumber(
          balance.residual,
          6
        )} ${unit} (tolérance ${formatNumber(balance.tolerance, 6)} ${unit})`
      );
    }
  }
  if (!validation.ok) {
    for (const issue of validation.issues) {
      console.log(`    Problème: ${JSON.stringify(issue)}`);
    }
  }
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const seed = String(options.seed ?? "yukon-1901");
  const size = numberOption(options, "size", 24);
  const periods = numberOption(options, "periods", 2);
  const result = runV2Simulation({
    seed,
    size,
    periods,
    cellMeters: 4,
  });
  const demo = findDemoCell(result.geology);
  const cell = options.cell ?? demo.cell;
  if (!Number.isInteger(cell) || cell < 0 || cell >= result.geology.cellCount) {
    throw new RangeError(`cellule invalide: ${cell}`);
  }
  const service = ProspectionService.fromSimulation(result, {
    seed: `${seed}/prospection`,
    conditions: {
      frozen: Boolean(options.frozen),
      season: options.season ?? (options.frozen ? "hiver" : "été"),
    },
  });

  const observation = service.observeCell(cell);
  const sample = service.extractSample({
    cell,
    volume: options.volume ?? 0.02,
    sampleArea: options.area ?? 0.05,
    tool: options.extractTool ?? "shovel",
    waterLiters: options.water ?? null,
    durationSeconds: options.duration ?? null,
    conditions: {
      frozen: Boolean(options.frozen),
      season: options.season ?? (options.frozen ? "hiver" : "été"),
    },
  });
  let pan = null;
  if (!options.skipPan) {
    pan = service.panSample(sample.id, {
      tool: options.panTool ?? "pan",
      waterLiters: options.panWater ?? null,
      durationSeconds: options.panDuration ?? null,
      conditions: {
        frozen: Boolean(options.frozen),
        season: options.season ?? (options.frozen ? "hiver" : "été"),
      },
    });
  }
  const knowledge = service.getKnowledge(cell);
  const validation = service.validate();
  const audit = service.getInternalAudit();

  if (options.json) {
    console.log(
      JSON.stringify(
        {
          public: {
            observation,
            sample,
            pan,
            knowledge,
          },
          internalAudit: audit,
          validation: {
            ok: validation.ok,
            issues: validation.issues,
          },
        },
        null,
        2
      )
    );
  } else {
    console.log(`Prospection V2 expérimentale — ${seed}`);
    console.log(
      `Domaine ${result.geology.size}×${result.geology.size}, ` +
        `${periods} période(s), cellule ${cell}`
    );
    console.log("Observation de surface:");
    printObservation(observation);
    printSample(sample);
    if (pan) printPan(pan);
    printKnowledge(knowledge);
    printInternalAudit(audit, validation);
  }

  if (!validation.ok) process.exit(1);
}

try {
  main();
} catch (error) {
  console.error(`Erreur: ${error?.message ?? error}`);
  process.exit(1);
}
