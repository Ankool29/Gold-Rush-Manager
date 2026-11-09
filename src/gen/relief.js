function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

export function generateRelief(rng, params, noise) {
  const N = params.size;
  const elev = new Float32Array(N * N);

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const h = noise.fbm(x * 0.045, y * 0.045, 4);
      const ridg = noise.fbm(x * 0.012 + 37.2, y * 0.012 - 11.7, 2);
      elev[y * N + x] =
        params.uplandBase + params.uplandAmp * (1.4 * h - 0.7 + 0.9 * (ridg - 0.5));
    }
  }

  const wMain = params.valleyWidth;
  const yMain = new Float32Array(N);
  const zMain = new Float32Array(N);
  const ph1 = rng.next() * Math.PI * 2;
  const ph2 = rng.next() * Math.PI * 2;
  const a1 = params.mainCurveAmp * (0.7 + 0.6 * rng.next());
  const f1 = (1.1 + 1.5 * rng.next()) * Math.PI * 2 / N;
  const a2 = params.mainCurveAmp * 0.45;
  const f2 = (3 + 3 * rng.next()) * Math.PI * 2 / N;
  const zIn = params.uplandBase + params.uplandAmp * 0.55;
  const zOut = params.uplandBase - params.uplandAmp * 0.9;

  for (let x = 0; x < N; x++) {
    const t = x / (N - 1);
    let ym = N * 0.5 + a1 * Math.sin(f1 * x + ph1) + a2 * Math.sin(f2 * x + ph2);
    ym = clamp(ym, wMain + 5, N - 1 - wMain - 5);
    yMain[x] = ym;
    zMain[x] = zOut + (zIn - zOut) * Math.pow(1 - t, 1.45);
  }

  carveMainValley(elev, yMain, zMain, params, noise, ph2, f1);

  const tributaries = [];
  for (let t = 0; t < params.tributaries; t++) {
    const side = t % 2 === 0 ? 2 : N - 3;
    const xj = Math.floor(N * (0.22 + 0.62 * rng.next()));
    const span = Math.floor(N * (0.3 + 0.25 * rng.next()));
    const xStart = Math.max(2, xj - span);
    const depth = 10 + 4 * rng.next();
    const width = 5.5 + 3 * rng.next();
    const wig = 6 + 8 * rng.next();
    const fw = (1.5 + 2 * rng.next()) * Math.PI * 2 / Math.max(1, xj - xStart);
    const pw = rng.next() * Math.PI * 2;
    const yT = new Float32Array(N);
    for (let x = 0; x < N; x++) yT[x] = NaN;
    for (let x = xStart; x <= xj; x++) {
      const u = (x - xStart) / Math.max(1, xj - xStart);
      const env = Math.sin(Math.PI * u);
      let y = side + (yMain[xj] - side) * u + wig * env * Math.sin(fw * x + pw);
      yT[x] = clamp(y, 1, N - 2);
    }
    const zT = new Float32Array(N);
    for (let x = 0; x < N; x++) {
      zT[x] = NaN;
      if (!Number.isNaN(yT[x])) {
        const u = (xj - x) / Math.max(1, xj - xStart);
        zT[x] = zMain[x] + depth * Math.pow(clamp(u, 0, 1), 1.2);
      }
    }
    carveTributary(elev, yT, zT, width, N);
    tributaries.push({ side, xStart, xj, yT, zT, width, depth });
  }

  smoothField(elev, N, 2, 0.3);

  const distMain = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      distMain[y * N + x] = Math.abs(y - yMain[x]);
    }
  }

  return { elev, yMain, zMain, tributaries, distMain, zIn, zOut };
}

function carveMainValley(elev, yMain, zMain, params, noise, ph2, f1) {
  const N = params.size;
  const w0 = params.valleyWidth;
  for (let x = 0; x < N; x++) {
    const w = w0 * (1 + 0.22 * Math.sin(f1 * x * 1.7 + ph2));
    const depth = params.valleyDepth * (0.9 + 0.2 * noise.fbm(x * 0.05, 3.7, 2));
    for (let y = 0; y < N; y++) {
      const d = Math.abs(y - yMain[x]);
      if (d > w * 2.2) continue;
      const g = Math.min(1, (d / w) * (d / w));
      const i = y * N + x;
      const floorNoise = 0.7 * noise.fbm(x * 0.09, y * 0.09, 3) * Math.max(0, 1 - d / w);
      const target = zMain[x] + depth * g + floorNoise;
      if (target < elev[i]) elev[i] = target;
    }
  }
}

function carveTributary(elev, yT, zT, width, N) {
  for (let x = 0; x < N; x++) {
    if (Number.isNaN(yT[x])) continue;
    for (let y = 0; y < N; y++) {
      const d = Math.abs(y - yT[x]);
      if (d > width * 2.2) continue;
      const g = Math.min(1, (d / width) * (d / width));
      const i = y * N + x;
      if (zT[x] + 1.5 * g < elev[i]) elev[i] = zT[x] + 1.5 * g;
    }
  }
}

function smoothField(field, N, passes, mix) {
  const tmp = new Float32Array(N * N);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const i = y * N + x;
        let sum = 0, cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
            sum += field[ny * N + nx];
            cnt++;
          }
        }
        tmp[i] = field[i] * (1 - mix) + (sum / cnt) * mix;
      }
    }
    field.set(tmp);
  }
}
