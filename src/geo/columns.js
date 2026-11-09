export const LITHO = {
  0: {
    id: 0, name: "Roche mère", fr: "Roche mère",
    clast: "n/a", sorting: "n/a", porosity: 0.01, density: 2650,
    composition: "socle cristallin/sédimentaire induré",
  },
  1: {
    id: 1, name: "Saprolite", fr: "Arène saprolitique",
    clast: "sable grossier à blocs altérés", sorting: "mauvaise", porosity: 0.35, density: 1800,
    composition: "60% grains altérés, 30% sable, 10% limon; mica et oxydes",
  },
  2: {
    id: 2, name: "Gravier de base", fr: "Gravier de chenal (concentré / pay streak)",
    clast: "galets 2-8 cm, graveleux", sorting: "triée", porosity: 0.25, density: 2100,
    composition: "85% clastiques, 12% sable, 3% limon; minéraux lourds concentrés à la base",
  },
  3: {
    id: 3, name: "Colluvion", fr: "Colluvion de pente",
    clast: "angles à sub-angles, hétérométrique", sorting: "non triée", porosity: 0.28, density: 1900,
    composition: "70% clastiques locaux, 25% sable, 5% limon; immatures",
  },
  4: {
    id: 4, name: "Graviers de barre", fr: "Graviers et sables de barre / plaine d'épandage",
    clast: "galets 1-5 cm et sable", sorting: "moyenne", porosity: 0.3, density: 2000,
    composition: "60% graviers, 30% sable, 10% limon; stratifications obliques",
  },
  5: {
    id: 5, name: "Ruissellement de versant", fr: "Dépôt de ruissellement de versant",
    clast: "sableux à graveleux fin", sorting: "modérée", porosity: 0.3, density: 1950,
    composition: "50% sable, 35% limon, 15% clastiques fins",
  },
  6: {
    id: 6, name: "Limon / sol", fr: "Limon de débordement et sol",
    clast: "fin (< 2 mm)", sorting: "bonne", porosity: 0.4, density: 1600,
    composition: "65% limon, 25% argile, 10% sable; matière organique en surface",
  },
};

export function buildColumns(world, ledger) {
  const N = world.params.size;
  const C = world.params.cellMeters;
  const cellArea = C * C;
  const { bedrockTop, paths, relief, phaseGold, params } = world;
  const noise = world.noise;
  const { yMain, zMain } = relief;
  const dep = params.deposits;

  const surface = new Float32Array(N * N);
  const bedrockFinal = new Float32Array(N * N);
  const thickness = [];
  for (let l = 0; l < 5; l++) thickness.push(new Float32Array(N * N));
  const litho = [];
  for (let l = 0; l < 5; l++) litho.push(new Uint8Array(N * N));
  const goldMass = [];
  for (let l = 0; l < 5; l++) goldMass.push(new Float32Array(N * N));
  const basement = new Uint8Array(N * N);
  const inValley = new Uint8Array(N * N);
  const wMain = params.valleyWidth;

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const b = noise.fbm(x * 0.02, y * 0.02, 2);
      basement[i] = b < 0.42 ? 0 : b < 0.58 ? 1 : 2;
      inValley[i] = relief.distMain[i] <= wMain + 6 ? 1 : 0;
    }
  }

  const trapGold = new Float32Array(N * N);
  for (let k = 0; k < phaseGold.length; k++) {
    for (let i = 0; i < trapGold.length; i++) trapGold[i] += phaseGold[k][i];
  }

  for (let x = 0; x < N; x++) {
    for (let y = 0; y < N; y++) {
      const i = y * N + x;
      const bt = bedrockTop[i];
      const n1 = noise.fbm(x * 0.11, y * 0.11, 3);
      const n2 = noise.fbm(x * 0.07 + 53, y * 0.07 - 27, 3);

      if (inValley[i]) {
        const cands = [];
        for (let k = 0; k < paths.length; k++) {
          const p = paths[k];
          const d = Math.abs(y - p.y[x]);
          const w = p.width + 2.5;
          if (d > w) continue;
          const taper = Math.max(0, 1 - Math.max(0, d - p.width) / 2.5);
          const facies = 0.3 * (1 - d / w) + 0.5 * (n1 - 0.5);
          const S = p.level(x) + facies;
          cands.push({ k, S: bt + Math.max(0.12, (S - bt) * taper) });
        }
        if (cands.length === 0) {
          const S = zMain[x] + paths[paths.length - 1].base + 0.15 + 0.3 * (n1 - 0.5);
          cands.push({ k: paths.length - 1, S: Math.max(bt + 0.12, S) });
        }
        cands.sort((a, b) => b.S - a.S);
        const Smax = cands[0].S;
        const Smin = cands[cands.length - 1].S;

        let t2 = Math.min(1.4, Math.max(0.15, Smin - bt));
        let t3 = Math.max(0.1, Smax - (bt + t2));
        let t4 = dep.overbankValley[0] +
          (dep.overbankValley[1] - dep.overbankValley[0]) * n2;
        const modernLevel = zMain[x] + paths[paths.length - 1].base;
        if (Smax > modernLevel + 1.5) t4 *= 0.5;

        const t1 = 0;
        thickness[1][i] = t1;
        thickness[2][i] = t2;
        thickness[3][i] = t3;
        thickness[4][i] = t4;
        litho[1][i] = 1;
        litho[2][i] = 2;
        litho[3][i] = 4;
        litho[4][i] = 6;
        bedrockFinal[i] = bt;
        surface[i] = bt + t1 + t2 + t3 + t4;

        const gold = trapGold[i];
        if (t2 > 0.05) {
          goldMass[2][i] = gold * 0.88;
          goldMass[3][i] = gold * 0.12;
        } else {
          goldMass[3][i] = gold;
        }
      } else {
        const slope = Math.abs(bedrockTop[Math.min(N - 1, x + 1) + y * N] -
          bedrockTop[Math.max(0, x - 1) + y * N]) / (2 * C) +
          Math.abs(bedrockTop[x + Math.min(N - 1, y + 1) * N] -
            bedrockTop[x + Math.max(0, y - 1) * N]) / (2 * C);
        const t1 = Math.max(0, dep.saprolite[1] * (1 - 6 * slope) * (0.4 + n1));
        const t2 = 0.05 + 0.2 * n2 * (slope > 0.25 ? 1 : 0.4);
        const t3 = 0.08 + 0.3 * n1;
        const t4 = dep.soil[0] + (dep.soil[1] - dep.soil[0]) * n2;
        thickness[1][i] = t1;
        thickness[2][i] = t2;
        thickness[3][i] = t3;
        thickness[4][i] = t4;
        litho[1][i] = 1;
        litho[2][i] = 3;
        litho[3][i] = 5;
        litho[4][i] = 6;
        const total = t1 + t2 + t3 + t4;
        bedrockFinal[i] = bt - total;
        surface[i] = bt;

        const gold = trapGold[i];
        goldMass[2][i] = gold * 0.9;
        goldMass[3][i] = gold * 0.1;
      }

      litho[0][i] = 0;
      goldMass[0][i] = veinGoldInBedrock(bedrockTop[i], world, x, y);
      goldMass[1][i] = 0;
      thickness[0][i] = 999;
    }
  }

  const payThickness = new Float32Array(N * N);
  const payMass = new Float32Array(N * N);
  const payGrade = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) {
    payThickness[i] = thickness[2][i] + thickness[3][i];
    payMass[i] = goldMass[2][i] + goldMass[3][i];
    const refThickness = inValley[i]
      ? Math.max(0.05, payThickness[i])
      : Math.max(1.0, payThickness[i]);
    payGrade[i] = payMass[i] / (refThickness * cellArea);
  }

  return {
    surface, bedrockTop: bedrockFinal, thickness, litho, goldMass,
    basement, inValley, payThickness, payMass, payGrade, cellArea,
  };
}

export function getColumn(columns, i) {
  const rows = [];
  for (let l = 0; l < 5; l++) {
    const t = columns.thickness[l][i];
    const lit = LITHO[columns.litho[l][i]];
    const mass = columns.goldMass[l][i];
    const grade = l === 0
      ? mass
      : t > 1e-4 ? mass / (t * columns.cellArea) : 0;
    rows.push({
      layer: l,
      litho: lit,
      thickness: l === 0 ? null : t,
      goldMass: l === 0 ? null : mass,
      grade,
      porosity: lit.porosity,
      clast: lit.clast,
      sorting: lit.sorting,
      composition: lit.composition,
    });
  }
  return rows;
}

function veinGoldInBedrock(bedElev, world, x, y) {
  let g = 0;
  for (const s of world.sources) {
    const dx = s.x - x, dy = s.y - y;
    const d2 = dx * dx + dy * dy;
    const r2 = s.radius * s.radius;
    if (d2 < r2) {
      g = Math.max(g, (1 - d2 / r2) * 3.5);
    }
  }
  return g;
}
