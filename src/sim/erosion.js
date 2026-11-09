export function erodeBedrock(elev, hydro, params) {
  const N = params.size;
  const C = params.cellMeters;
  const cfg = params.erosion;
  const z = Float32Array.from(elev);
  const dz = new Float32Array(N * N);
  for (let it = 0; it < cfg.iterations; it++) {
    dz.fill(0);
    for (let y = 1; y < N - 1; y++) {
      for (let x = 1; x < N - 1; x++) {
        const i = y * N + x;
        const d = hydro.down[i];
        if (d >= 0 && hydro.accum[i] >= cfg.minAccum) {
          const S = (z[i] - z[d]) / C;
          if (S > 0) {
            dz[i] -= cfg.incision * Math.sqrt(hydro.accum[i]) * S;
            dz[d] += cfg.incision * Math.sqrt(hydro.accum[i]) * S * 0.25;
          }
        }
        const lap =
          z[i - 1] + z[i + 1] + z[i - N] + z[i + N] - 4 * z[i];
        dz[i] -= cfg.diffusion * lap;
      }
    }
    let minZ = Infinity;
    for (let i = 0; i < z.length; i++) if (z[i] < minZ) minZ = z[i];
    for (let i = 0; i < z.length; i++) {
      z[i] = Math.max(minZ - 2, z[i] + dz[i]);
    }
  }
  return z;
}
