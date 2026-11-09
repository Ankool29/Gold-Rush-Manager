import { hashArray } from "./ledger.js";

export function fingerprintWorld(world) {
  const c = world.columns;
  const arrays = {
    reliefElev: hashArray(world.relief.elev),
    bedrockTop: hashArray(world.bedrockTop),
    surface: hashArray(c.surface),
    payGrade: hashArray(c.payGrade, 1e3),
    payThickness: hashArray(c.payThickness),
    inValley: hashArray(c.inValley),
    terraceMask: hashArray(world.terraceMask),
    accumSurface: hashArray(Float32Array.from(world.hydroSurface.accum)),
  };
  for (let l = 0; l < 5; l++) arrays["goldMass" + l] = hashArray(c.goldMass[l], 1e3);
  for (let l = 1; l < 5; l++) arrays["thickness" + l] = hashArray(c.thickness[l]);

  return {
    seed: world.seed,
    size: world.size,
    cellMeters: world.cellMeters,
    stages: world.ledger.stages.map((s) => ({
      name: s.name,
      stats: s.stats,
      hashes: s.hashes,
    })),
    arrays,
    gold: {
      released: world.ledger.gold.released,
      deposited: world.ledger.gold.deposited,
      inTransit: world.ledger.gold.inTransit,
      reworked: world.ledger.gold.reworked,
      byPhase: world.ledger.gold.byPhase,
    },
  };
}

export function compareFingerprints(a, b) {
  const differences = [];
  walk(a, b, "", differences);
  return { equal: differences.length === 0, differences };
}

export function compareWorlds(a, b) {
  return compareFingerprints(fingerprintWorld(a), fingerprintWorld(b));
}

function walk(a, b, path, out) {
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) {
      out.push({ path, a, b });
      return;
    }
    if (a.length !== b.length) {
      out.push({ path: `${path}.length`, a: a.length, b: b.length });
    }
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) {
      walk(a[i], b[i], `${path}[${i}]`, out);
    }
    return;
  }

  if (a && b && typeof a === "object" && typeof b === "object") {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
      const next = path ? `${path}.${key}` : key;
      if (!(key in a) || !(key in b)) {
        out.push({ path: next, a: a[key], b: b[key] });
      } else {
        walk(a[key], b[key], next, out);
      }
    }
    return;
  }

  if (!Object.is(a, b)) out.push({ path, a, b });
}
