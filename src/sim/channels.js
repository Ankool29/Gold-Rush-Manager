import { createNoise } from "../core/noise.js";

export function generateChannelPaths(rng, params, yMain, zMain) {
  const N = params.size;
  const wIn = params.valleyWidth * 0.7;
  return params.phases.map((ph) => {
    const a = ph.meanderAmp * (0.75 + 0.5 * rng.next());
    const p1 = rng.next() * Math.PI * 2;
    const p2 = rng.next() * Math.PI * 2;
    const f1 = (0.9 + 1.2 * rng.next()) * Math.PI * 2 / N;
    const f2 = (2.5 + 2.5 * rng.next()) * Math.PI * 2 / N;
    const y = new Float32Array(N);
    for (let x = 0; x < N; x++) {
      let v =
        yMain[x] +
        a * Math.sin(f1 * x + p1) +
        0.4 * a * Math.sin(f2 * x + p2);
      const lo = yMain[x] - wIn + ph.width;
      const hi = yMain[x] + wIn - ph.width;
      y[x] = Math.min(Math.max(v, lo), hi);
    }
    const level = (x) => zMain[x] + ph.baseLevelAbove;
    return { name: ph.name, base: ph.baseLevelAbove, width: ph.width, y, level };
  });
}

export function channelMasks(paths, params, distMain) {
  const N = params.size;
  return paths.map((p) => {
    const mask = new Uint8Array(N * N);
    for (let x = 0; x < N; x++) {
      const yc = Math.round(p.y[x]);
      const r = Math.ceil(p.width);
      for (let y = yc - r; y <= yc + r; y++) {
        if (y < 0 || y >= N) continue;
        mask[y * N + x] = 1;
      }
    }
    return mask;
  });
}

export function meanOffset(a, b, N) {
  let s = 0;
  for (let x = 0; x < N; x++) s += Math.abs(a.y[x] - b.y[x]);
  return s / N;
}
