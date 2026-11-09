export function placeSources(rng, params, relief, hydroBed) {
  const N = params.size;
  const { distMain } = relief;
  const wMain = params.valleyWidth;
  const sources = [];
  let guard = 0;
  while (sources.length < params.gold.sourceCount && guard++ < 2000) {
    const x = Math.floor(N * (0.05 + 0.6 * rng.next()));
    const y = Math.floor(N * (0.05 + 0.9 * rng.next()));
    const idx = y * N + x;
    if (distMain[idx] < wMain + 18) continue;
    let ok = true;
    for (const s of sources) {
      const dx = s.x - x, dy = s.y - y;
      if (dx * dx + dy * dy < 30 * 30) ok = false;
    }
    if (!ok) continue;
    if (!reachesValley(idx, hydroBed.down, distMain, wMain)) continue;
    const radius = 6 + 6 * rng.next();
    const mass = params.gold.minSourceMass +
      (params.gold.maxSourceMass - params.gold.minSourceMass) * rng.next();
    const phase = sources.length % params.phases.length;
    sources.push({
      x, y, idx, radius,
      mass,
      releasedMass: mass * params.gold.releaseFactor,
      phase,
    });
  }
  return sources;
}

function reachesValley(start, down, distMain, wMain) {
  let cur = start;
  for (let step = 0; step < 4000; step++) {
    if (distMain[cur] <= wMain + 1) return true;
    const d = down[cur];
    if (d < 0) return false;
    cur = d;
  }
  return false;
}
