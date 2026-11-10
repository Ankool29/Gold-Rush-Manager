#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import os from "node:os";
import { runV2Simulation } from "../src/v2/index.js";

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

function parseList(value, fallback) {
  if (value == null) return fallback;
  return String(value)
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function formatNumber(value, digits = 1) {
  return new Intl.NumberFormat("fr-FR", {
    maximumFractionDigits: digits,
  }).format(value);
}

function mean(values) {
  return values.length > 0
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : 0;
}

function percentile(values, ratio) {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * ratio))];
}

function summarizeRun(result) {
  const s = result.summary;
  return {
    seed: s.seed,
    size: s.size,
    periods: s.periods,
    totalMs: result.timings.totalMs,
    phaseMs: { ...result.timings },
    strata: s.strata.count,
    maxStrataPerCell: s.relief.maxStrataPerCell,
    events: s.geology.eventCount,
    networkCells: s.hydrology.networkCells,
    paleochannels: s.geomorphology.paleochannels,
    terraces: s.geomorphology.terraces,
    storedGold: s.gold.storedTotal,
    meanGrade: s.gold.meanGrade,
    validationOk: result.validation.ok,
    warningCodes: result.warnings.map((warning) => warning.code),
    fingerprint: s.fingerprint,
  };
}

function printTable(runs) {
  console.log(
    "taille  graine                 ms      ms/pér.  strates  max/cell  événements  réseau  paléo  terrasses  or(g)   RSS(Mo)"
  );
  for (const run of runs) {
    console.log(
      `${String(run.size).padEnd(6)}  ${run.seed.padEnd(20)}  ` +
        `${formatNumber(run.totalMs).padStart(8)}  ` +
        `${formatNumber(run.totalMs / Math.max(1, run.periods)).padStart(8)}  ` +
        `${String(run.strata).padStart(7)}  ` +
        `${String(run.maxStrataPerCell).padStart(8)}  ` +
        `${String(run.events).padStart(10)}  ` +
        `${String(run.networkCells).padStart(6)}  ` +
        `${String(run.paleochannels).padStart(5)}  ` +
        `${String(run.terraces).padStart(9)}  ` +
        `${formatNumber(run.storedGold, 1).padStart(6)}  ` +
        `${formatNumber(run.memory.rssBytes / 1024 ** 2, 0).padStart(7)}`
    );
  }
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(
      "Usage: node tools/benchmark-v2.js [--sizes=32,64,128] [--seeds=yukon-1901] " +
        "[--periods=4] [--cell-meters=4] [--repeat=1] [--validate] " +
        "[--json] [--out=fichier.json]"
    );
    return;
  }
  const sizes = parseList(options.sizes, ["32", "64", "128"]).map((entry) => {
    const size = Number(entry);
    if (!Number.isInteger(size) || size < 4) {
      throw new RangeError(`taille invalide: ${entry}`);
    }
    return size;
  });
  const seeds = parseList(options.seeds, ["yukon-1901"]);
  const periods = numberOption(options, "periods", 4);
  const cellMeters = numberOption(options, "cellMeters", 4);
  const repeat = Math.max(1, Math.floor(numberOption(options, "repeat", 1)));
  const validateEachPeriod = options.validate === true;
  const runs = [];
  const startedAt = Date.now();
  for (const size of sizes) {
    for (const seed of seeds) {
      for (let iteration = 0; iteration < repeat; iteration++) {
        const result = runV2Simulation({
          seed,
          size,
          cellMeters,
          periods,
          validateEachPeriod,
        });
        const memory = process.memoryUsage();
        runs.push({
          ...summarizeRun(result),
          memory: {
            rssBytes: memory.rss,
            heapUsedBytes: memory.heapUsed,
            externalBytes: memory.external,
          },
        });
        if (!result.validation.ok) {
          console.error(
            `Échec de validation: ${seed} ${size}×${size}, ` +
              result.validation.issues.length + " problème(s)"
          );
        }
      }
    }
  }
  const wallMs = Date.now() - startedAt;
  const payload = {
    environment: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      cpus: os.cpus().length,
      cpuModel: os.cpus()[0]?.model ?? null,
      totalMemoryBytes: os.totalmem(),
      note:
        "Mesures Node.js uniquement; mémoire mesurée après exécution, non isolée entre tailles; aucune mesure dans l'application Android native.",
    },
    parameters: {
      sizes,
      seeds,
      periods,
      cellMeters,
      repeat,
      validateEachPeriod,
    },
    wallMs,
    runs,
    aggregates: sizes.map((size) => {
      const subset = runs.filter((run) => run.size === size);
      const totals = subset.map((run) => run.totalMs);
      return {
        size,
        runs: subset.length,
        meanMs: mean(totals),
        minMs: totals.length ? Math.min(...totals) : 0,
        maxMs: totals.length ? Math.max(...totals) : 0,
        p50Ms: percentile(totals, 0.5),
        p90Ms: percentile(totals, 0.9),
        meanPerPeriodMs: mean(
          subset.map((run) => run.totalMs / Math.max(1, run.periods))
        ),
        maxRssBytes: subset.length
          ? Math.max(...subset.map((run) => run.memory.rssBytes))
          : 0,
      };
    }),
  };
  if (options.out) {
    writeFileSync(options.out, JSON.stringify(payload, null, 2));
  }
  if (options.json) {
    console.log(JSON.stringify(payload, null, 2));
  } else {
    console.log(
      `Benchmark V2 — Node ${process.version}, ${process.platform}/${process.arch}, ` +
        `${os.cpus().length} CPU, ${formatNumber(os.totalmem() / 1024 ** 3, 1)} Gio`
    );
    console.log(
      `Paramètres: ${sizes.join(",")} cellules, graines ${seeds.join(
        ","
      )}, ${periods} période(s), répétition ${repeat}, validation par période ` +
        `${validateEachPeriod ? "activée" : "désactivée"}`
    );
    printTable(runs);
    console.log("Agrégats:");
    for (const aggregate of payload.aggregates) {
      console.log(
        `  ${aggregate.size}×${aggregate.size}: moyenne ${formatNumber(
          aggregate.meanMs
        )} ms, p50 ${formatNumber(aggregate.p50Ms)} ms, p90 ${formatNumber(
          aggregate.p90Ms
        )} ms, ${formatNumber(aggregate.meanPerPeriodMs)} ms/période`
      );
    }
    console.log(
      `Temps mural: ${formatNumber(wallMs)} ms. ` +
        "Limite: mémoire mesurée dans Node.js, non isolée par exécution; " +
        "pas de mesure dans l'application Android native."
    );
    if (options.out) console.log(`Résultats JSON écrits: ${options.out}`);
  }
}

try {
  main();
} catch (error) {
  console.error(`Erreur benchmark V2: ${error?.message ?? error}`);
  process.exitCode = 1;
}
