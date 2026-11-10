#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import {
  exportV2CellData,
  inspectV2Cell,
  runV2Simulation,
  snapshotV2Simulation,
} from "../src/v2/index.js";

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

function formatPercent(value) {
  return `${formatNumber(value * 100, 2)} %`;
}

function printSummary(result) {
  const s = result.summary;
  console.log(`Simulation V2 expérimentale — ${s.seed}`);
  console.log(
    `Domaine ${s.size}×${s.size}, ${formatNumber(s.cellMeters, 2)} m/cellule, ` +
      `${s.periods} période(s) dès P${s.startPeriod}`
  );
  console.log(
    `Relief: surface ${formatNumber(s.relief.surfaceMin)}–${formatNumber(
      s.relief.surfaceMax
    )} m, alluvions max ${formatNumber(
      s.relief.alluvialThicknessMax
    )} m, ${s.relief.cellsWithAlluvium} cellule(s) alluvionnaire(s)`
  );
  console.log(
    `Strates: ${s.strata.count} couche(s), ${s.relief.maxStrataPerCell} max/cellule, ` +
      `${s.geology.eventCount} événement(s)`
  );
  console.log(
    `Hydrologie: ${s.hydrology.networkCells} cellule(s) de réseau, ` +
      `${s.hydrology.outletCount} exutoire(s), débit max ${formatNumber(
        s.hydrology.maxDischarge
      )}`
  );
  console.log(
    `Or: ${formatNumber(s.gold.storedTotal, 3)} g stocké, teneur moyenne ` +
      `${formatNumber(s.gold.meanGrade, 4)} g/m³, max ${formatNumber(
        s.gold.maxCellGrade,
        3
      )} g/m³, ${s.gold.cellsWithGold} cellule(s)`
  );
  console.log(
    `Sources: ${s.sources.count}, libéré ${formatNumber(
      s.gold.sourceReleasedFine + s.gold.sourceReleasedCoarse,
      3
    )} g, restant ${formatNumber(
      s.gold.sourceRemainingFine + s.gold.sourceRemainingCoarse,
      3
    )} g`
  );
  console.log(
    `Géomorphologie: ${s.geomorphology.paleochannels} paléochenal(aux), ` +
      `${s.geomorphology.terraces} terrasse(s)`
  );
  console.log(
    `Validation: ${result.validation.ok ? "OK" : "ÉCHEC"} ` +
      `(${result.validation.issues.length} problème(s))`
  );
  console.log(`Empreinte: ${s.fingerprint}`);
  console.log("Périodes:");
  for (const period of s.periodRecords) {
    const erosion = period.erosion;
    const sedimentation = period.sedimentation;
    console.log(
      `  P${period.period}: érodé ${formatNumber(
        erosion.removedBulkVolumePeriod ?? erosion.removedBulkVolume,
        1
      )} m³ (cumul ${formatNumber(
        erosion.removedBulkVolumeCumulative ?? erosion.removedBulkVolume,
        1
      )}), déposé ${formatNumber(
        sedimentation.depositedBulkVolumePeriod ??
          sedimentation.depositedBulkVolume,
        1
      )} m³ (cumul ${formatNumber(
        sedimentation.depositedBulkVolumeCumulative ??
          sedimentation.depositedBulkVolume,
        1
      )}), exporté ${formatNumber(
        sedimentation.exportedBulkVolumePeriod ??
          sedimentation.exportedBulkVolume ??
          0,
        1
      )} m³ (cumul ${formatNumber(
        sedimentation.exportedBulkVolumeCumulative ??
          sedimentation.exportedBulkVolume ??
          0,
        1
      )}), or libéré ${formatNumber(
        period.goldRelease.primaryFine + period.goldRelease.primaryCoarse,
        3
      )} g, ${period.validation.ok ? "valide" : "invalide"}`
    );
  }
  if (result.warnings.length > 0) {
    console.log("Avertissements:");
    for (const warning of result.warnings) {
      console.log(`  ${warning.code}: ${warning.message}`);
    }
  }
  console.log("Temps:");
  for (const [key, value] of Object.entries(result.timings)) {
    console.log(`  ${key}: ${formatNumber(value, 1)} ms`);
  }
}

function printDetails(result) {
  const s = result.summary;
  const conservation = result.conservation;
  console.log("Détails de conservation:");
  if (!conservation) {
    console.log("  indisponible (totaux initiaux absents)");
  } else {
    console.log(`  Statut: ${conservation.ok ? "OK" : "ÉCHEC"}`);
    for (const [metric, balance] of Object.entries(conservation.balances)) {
      const unit = metric.startsWith("gold") ? "g" : "m³";
      console.log(
        `  ${balance.label}: gauche ${formatNumber(
          balance.left,
          3
        )} ${unit}, droite ${formatNumber(
          balance.right,
          3
        )} ${unit}, écart ${formatNumber(
          balance.residual,
          6
        )} ${unit} (tolérance ${formatNumber(balance.tolerance, 6)} ${unit})`
      );
    }
  }

  console.log("Détails géomorphologie:");
  const geomorphology = s.geomorphology;
  console.log(
    `  Abandons: ${geomorphology.abandonmentEvents ?? 0} événement(s), ` +
      `${geomorphology.paleochannelSegments ?? geomorphology.paleochannels} segment(s), ` +
      `${geomorphology.paleochannelSpatialGroups ?? 0} groupe(s) spatial(aux)`
  );
  console.log(
    `  Paléochenaux: ${geomorphology.preservedPaleochannels ?? 0} préservé(s), ` +
      `${geomorphology.destroyedPaleochannels ?? 0} détruit(s), ` +
      `${geomorphology.reactivationEvents ?? 0} réactivation(s)`
  );
  console.log(
    `  Terrasses: ${geomorphology.terraceIndividuals ?? geomorphology.terraces} individuelle(s), ` +
      `${geomorphology.terraceSets ?? 0} ensemble(s) spatial(aux), ` +
      `${geomorphology.terraceSetsByPaleochannel ?? 0} paléochenal(aux) porteur(s)`
  );

  console.log("Détails stratigraphie:");
  const stratigraphy = s.stratigraphy;
  console.log(
    `  Strates actives: ${stratigraphy.strataCount}, ` +
      `${stratigraphy.depositStrataCount} dépôt(s), ` +
      `${stratigraphy.unconformityCount} discordance(s), ` +
      `${stratigraphy.zeroThicknessCount} épaisseur(s) nulle(s)`
  );
  console.log(
    `  Unités: ${stratigraphy.unitCount}, ` +
      `${stratigraphy.maxUnitsPerCell} max/cellule, ` +
      `${formatNumber(stratigraphy.meanStrataPerUnit, 2)} strate(s)/unité, ` +
      `${stratigraphy.groupedDeposits} dépôt(s) regroupé(s)`
  );

  console.log("Détails validation:");
  for (const [name, check] of Object.entries(result.validation.checks ?? {})) {
    const issueCount = check.issues?.length ?? 0;
    const suffix = check.skipped ? " (ignoré)" : "";
    console.log(
      `  ${name}: ${check.ok ? "OK" : `${issueCount} problème(s)`}${suffix}`
    );
  }
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(
      "Usage: node tools/diagnose-v2.js [options]\n" +
        "\n" +
        "Options:\n" +
        "  --seed=yukon-1901       graine du terrain\n" +
        "  --size=64               taille du domaine (size × size cellules)\n" +
        "  --periods=6             nombre de périodes simulées\n" +
        "  --cell-meters=4         taille d'une cellule en mètres\n" +
        "  --start-period=1        première période\n" +
        "  --runoff=1              ruissellement imposé\n" +
        "  --channel-threshold=4   seuil de réseau hydrographique\n" +
        "  --no-validate           désactive la validation à chaque période\n" +
        "  --details               ajoute les détails en texte ; avec --json ou --out, " +
        "produit l'instantané complet\n" +
        "  --json                  écrit le payload JSON sur stdout\n" +
        "  --out=fichier.json      écrit le payload JSON dans un fichier\n" +
        "  --cell=123              inspecte une cellule (strates et unités stratigraphiques)\n" +
        "  --export=fichier.json   exporte les champs cellulaires\n" +
        "  --help                  affiche cette aide"
    );
    return;
  }
  const size = numberOption(options, "size", 64);
  const periods = numberOption(options, "periods", 6);
  const cellMeters = numberOption(options, "cellMeters", 4);
  const startPeriod = numberOption(options, "startPeriod", 1);
  const runoff = numberOption(options, "runoff", 1);
  const channelThreshold =
    options.channelThreshold == null ? null : numberOption(options, "channelThreshold");
  const seed = String(options.seed ?? "yukon-1901");
  const validateEachPeriod =
    options.validate !== false && options.noValidate !== true;
  const result = runV2Simulation({
    seed,
    size,
    periods,
    cellMeters,
    startPeriod,
    runoff,
    channelThreshold,
    validateEachPeriod,
  });

  let cell = null;
  if (options.cell != null) {
    cell = inspectV2Cell(result, numberOption(options, "cell"));
  }
  let exported = null;
  if (options.export) {
    exported = exportV2CellData(result);
    writeFileSync(options.export, JSON.stringify(exported, null, 2));
  }
  const payload = options.details
    ? snapshotV2Simulation(result)
    : {
        summary: result.summary,
        validation: result.validation,
        warnings: result.warnings,
        timings: result.timings,
        ...(cell ? { cell } : {}),
        ...(options.export ? { export: options.export } : {}),
      };
  if (options.out) {
    writeFileSync(options.out, JSON.stringify(payload, null, 2));
  }
  if (options.json) {
    console.log(JSON.stringify(payload, null, 2));
  } else {
    printSummary(result);
    if (options.details) printDetails(result);
    if (cell) {
      console.log(`Cellule ${cell.cell} (${cell.x}, ${cell.y}):`);
      console.log(JSON.stringify(cell, null, 2));
    }
    if (options.out) console.log(`Rapport écrit: ${options.out}`);
    if (options.export) console.log(`Export cellulaire écrit: ${options.export}`);
  }
  if (!result.validation.ok) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  console.error(`Erreur diagnostic V2: ${error?.message ?? error}`);
  process.exitCode = 1;
}
