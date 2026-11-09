import { generateWorld } from "../src/pipeline.js";
import { compareFingerprints, fingerprintWorld } from "../src/audit/fingerprint.js";
import { LEGACY_REFERENCE_SEEDS } from "../src/audit/reference.js";

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  printUsage();
  process.exit(0);
}

const seeds = args.seeds ? splitList(args.seeds) : [...LEGACY_REFERENCE_SEEDS];
const engines = args.engines ? splitList(args.engines) : ["legacy", "v2"];
const strict = Boolean(args.strict);
const json = Boolean(args.json);

const report = {
  seeds: {},
  summary: {
    seedCount: seeds.length,
    engines,
    runs: 0,
    missing: 0,
    comparisons: 0,
    differences: 0,
  },
};

for (const seed of seeds) {
  const entry = { engines: {}, comparisons: {} };
  const fingerprints = {};

  for (const engine of engines) {
    try {
      const world = generateWorld({ seed, engine });
      fingerprints[engine] = fingerprintWorld(world);
      entry.engines[engine] = { ok: true };
      report.summary.runs++;
    } catch (error) {
      entry.engines[engine] = {
        ok: false,
        error: String(error && error.message ? error.message : error),
      };
      report.summary.missing++;
    }
  }

  const available = engines.filter((engine) => fingerprints[engine]);
  if (available.length >= 2) {
    const referenceEngine = available[0];
    for (let i = 1; i < available.length; i++) {
      const engine = available[i];
      const comparison = compareFingerprints(
        fingerprints[referenceEngine],
        fingerprints[engine]
      );
      entry.comparisons[`${referenceEngine}_vs_${engine}`] = {
        equal: comparison.equal,
        differenceCount: comparison.differences.length,
        differences: comparison.differences.slice(0, 20),
      };
      report.summary.comparisons++;
      if (!comparison.equal) report.summary.differences++;
    }
  }

  report.seeds[seed] = entry;
}

if (json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  printReport(report);
}

if (strict && (report.summary.missing > 0 || report.summary.differences > 0)) {
  process.exit(1);
}

function parseArgs(argv) {
  const parsed = {};
  for (const arg of argv) {
    if (arg === "--help" || arg === "-h") parsed.help = true;
    else if (arg === "--strict") parsed.strict = true;
    else if (arg === "--json") parsed.json = true;
    else if (arg.startsWith("--seeds=")) parsed.seeds = arg.slice("--seeds=".length);
    else if (arg.startsWith("--engines=")) parsed.engines = arg.slice("--engines=".length);
    else throw new Error(`Argument inconnu: ${arg}`);
  }
  return parsed;
}

function splitList(value) {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function printReport(result) {
  for (const [seed, entry] of Object.entries(result.seeds)) {
    console.log(seed);
    for (const [engine, status] of Object.entries(entry.engines)) {
      console.log(status.ok ? `  ${engine}: ok` : `  ${engine}: erreur — ${status.error}`);
    }
    for (const [name, comparison] of Object.entries(entry.comparisons)) {
      console.log(
        comparison.equal
          ? `  ${name}: empreintes identiques`
          : `  ${name}: ${comparison.differenceCount} différence(s)`
      );
    }
  }
  const s = result.summary;
  console.log(
    `\n${s.seedCount} graine(s), ${s.runs} exécution(s), ` +
    `${s.missing} moteur(s) indisponible(s), ` +
    `${s.comparisons} comparaison(s), ${s.differences} divergence(s).`
  );
}

function printUsage() {
  console.log(
    "Usage: node tools/compare-engines.js [options]\n\n" +
    "  --seeds=a,b,c       graines à comparer (défaut: référence legacy)\n" +
    "  --engines=legacy,v2 moteurs à comparer (défaut: legacy,v2)\n" +
    "  --json              sortie JSON\n" +
    "  --strict            code de sortie 1 si moteur indisponible ou divergence\n" +
    "  -h, --help          cette aide"
  );
}
