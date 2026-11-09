export function simulateGold(world, ledger) {
  const N = world.params.size;
  const C = world.params.cellMeters;
  const { bedrockTop, paths, sources, hydroBed } = world;
  const distMain = world.relief.distMain;
  const g = world.params.gold;
  const phaseGold = paths.map(() => new Float32Array(N * N));
  const trapGrid = buildTrapGrid(bedrockTop, N);

  let released = 0;
  let reworked = 0;
  let inTransit = 0;

  for (let k = 0; k < paths.length; k++) {
    const path = paths[k];

    if (k > 0) {
      const r = Math.ceil(path.width);
      for (let x = 0; x < N; x++) {
        const yc = Math.round(path.y[x]);
        for (let y = yc - r; y <= yc + r; y++) {
          if (y < 0 || y >= N) continue;
          const i = y * N + x;
          const m = phaseGold[k - 1][i] * g.reworkFraction;
          if (m > 0) {
            phaseGold[k - 1][i] -= m;
            reworked += m;
            inTransit += walkPath(phaseGold[k], path, x, m, trapGrid, g, C, 0);
          }
        }
      }
    }

    for (const src of sources) {
      if (src.phase !== k) continue;
      let m = src.releasedMass;
      released += m;
      let cur = src.idx;
      let entryX = -1;
      for (let step = 0; step < 4000; step++) {
        if (distMain[cur] <= world.params.valleyWidth + 1) {
          entryX = cur % N;
          break;
        }
        const leak = m * g.colluvialLeak;
        phaseGold[k][cur] += leak;
        m -= leak;
        const d = hydroBed.down[cur];
        if (d < 0) break;
        cur = d;
      }
      if (entryX < 0) {
        inTransit += m;
        continue;
      }
      inTransit += walkPath(phaseGold[k], path, entryX, m, trapGrid, g, C, 0);
    }
  }

  let deposited = 0;
  const byPhase = [];
  for (let k = 0; k < phaseGold.length; k++) {
    let s = 0;
    for (let i = 0; i < phaseGold[k].length; i++) s += phaseGold[k][i];
    byPhase.push(s);
    deposited += s;
  }

  const ledgerGold = {
    released,
    reworked,
    deposited,
    inTransit,
    byPhase,
  };
  ledger.gold = ledgerGold;
  world.phaseGold = phaseGold;
  return ledgerGold;
}

function walkPath(target, path, entryX, m, trapGrid, g, C, sink) {
  const N = Math.sqrt(target.length) | 0;
  for (let x = entryX; x < N; x++) {
    const yc = Math.round(path.y[x]);
    if (yc < 0 || yc >= N) {
      sink += m;
      return sink;
    }
    const S = Math.abs(
      (path.level(Math.min(N - 1, x + 1)) - path.level(Math.max(0, x - 1))) /
        (2 * C)
    );
    const v = Math.sqrt(S + 1e-4);
    const ycPrev = Math.round(path.y[Math.max(0, x - 1)]);
    const ycNext = Math.round(path.y[Math.min(N - 1, x + 1)]);
    const curvature = Math.abs(ycPrev + ycNext - 2 * yc) / 2;
    const iMain = yc * N + x;
    const trap = trapGrid[iMain];
    let f =
      trap *
      (g.depBase + g.depAmp / (1 + (v / g.velocityRef) * (v / g.velocityRef)));
    f += 0.05 * Math.min(1, curvature);
    f = Math.min(g.depMax, Math.max(g.depMin, f));
    const mMain = m * f * 0.6;
    const mSide = m * f * 0.2;
    let mSideTotal = 0;
    target[iMain] += mMain;
    if (yc - 1 >= 0) {
      target[iMain - N] += mSide;
      mSideTotal += mSide;
    }
    if (yc + 1 < N) {
      target[iMain + N] += mSide;
      mSideTotal += mSide;
    }
    m -= mMain + mSideTotal;
    if (m < 1e-9) return sink;
  }
  return m;
}

function buildTrapGrid(bedrockTop, N) {
  const trap = new Float32Array(N * N);
  for (let y = 1; y < N - 1; y++) {
    for (let x = 1; x < N - 1; x++) {
      const i = y * N + x;
      const lap =
        bedrockTop[i - 1] + bedrockTop[i + 1] +
        bedrockTop[i - N] + bedrockTop[i + N] - 4 * bedrockTop[i];
      trap[i] = Math.min(1.9, Math.max(0.8, 0.8 + Math.abs(lap) * 1.2));
    }
  }
  return trap;
}
