import { LITHO } from "../geo/columns.js";

export const LAYERS = [
  { id: "relief", label: "Relief" },
  { id: "hydro", label: "Réseau hydro" },
  { id: "channels", label: "Anciens chenaux" },
  { id: "bedrock", label: "Roche mère" },
  { id: "geology", label: "Couches" },
  { id: "gold", label: "Or réel" },
  { id: "sources", label: "Sources & dépôts" },
];

export const LEGENDS = {
  relief: "altitude (m) + ombrage, cellule = 4 m",
  hydro: "bleu = accumulation de flux, seuil rivière > 64",
  channels: "magenta = P1 (abandonné), orange = P2, violet pâle = terrasses",
  bedrock: "profondeur du toit de la roche mère sous la surface (m)",
  geology: "épaisseur du paquet aurifère (gravier de base + barres) en m",
  gold: "teneur du paquet aurifère L2+L3 (g/m³, échelle log) ; hors vallée normalisée sur 1,0 m",
  sources: "rouge = veines sources, chaleur = masse d'or déposée",
};

const RAMP_HYPSO = [
  [88, 129, 78], [133, 155, 96], [181, 165, 110],
  [158, 128, 92], [128, 104, 82], [168, 160, 150], [225, 225, 225],
];

function ramp(stops, t) {
  t = Math.min(1, Math.max(0, t));
  const n = stops.length - 1;
  const f = t * n;
  const i = Math.min(n - 1, Math.floor(f));
  const u = f - i;
  const a = stops[i], b = stops[i + 1];
  return [
    a[0] + (b[0] - a[0]) * u,
    a[1] + (b[1] - a[1]) * u,
    a[2] + (b[2] - a[2]) * u,
  ];
}

function lerp(a, b, u) {
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
}

export function buildLayerCanvases(world) {
  const N = world.size;
  const c = world.columns;
  const h = world.hydroSurface;
  const yMain = world.relief.yMain;

  let zMin = Infinity, zMax = -Infinity;
  for (let i = 0; i < c.surface.length; i++) {
    if (c.surface[i] < zMin) zMin = c.surface[i];
    if (c.surface[i] > zMax) zMax = c.surface[i];
  }
  let dMax = 0;
  for (let i = 0; i < c.surface.length; i++) {
    const d = c.surface[i] - c.bedrockTop[i];
    if (d > dMax) dMax = d;
  }
  let tMax = 0.01;
  for (let i = 0; i < c.payThickness.length; i++) {
    if (c.payThickness[i] > tMax) tMax = c.payThickness[i];
  }
  const masses = Array.from(c.payMass).sort((a, b) => a - b);
  const m98 = masses[Math.floor(masses.length * 0.98)] || 1;

  const canvases = {};
  for (const L of LAYERS) {
    const cv = document.createElement("canvas");
    cv.width = N; cv.height = N;
    const ctx = cv.getContext("2d");
    const img = ctx.createImageData(N, N);
    const px = img.data;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const i = y * N + x;
        const o = i * 4;
        const zn = (c.surface[i] - zMin) / (zMax - zMin);
        const shade = hillshade(c.surface, N, x, y);
        let col;
        switch (L.id) {
          case "relief":
            col = ramp(RAMP_HYPSO, zn).map((v) => v * shade);
            break;
          case "hydro": {
            const g = 60 + 120 * zn;
            col = [g * 0.92 * shade, g * 0.95 * shade, g * shade];
            const a = h.accum[i] > 64
              ? Math.min(1, (Math.log2(h.accum[i]) - 6) / 5) * 0.9
              : 0;
            col = lerp(col, [40, 90, 200], a);
            break;
          }
          case "channels": {
            const g = 70 + 130 * zn;
            col = [g * shade, g * shade, g * shade];
            if (world.pathMasks[0][i]) col = [220, 40, 220];
            else if (world.pathMasks[1][i]) col = [255, 140, 0];
            else if (world.terraceMask[i]) col = [180, 150, 220];
            break;
          }
          case "bedrock": {
            const d = Math.min(1, (c.surface[i] - c.bedrockTop[i]) / Math.max(1, dMax));
            col = ramp([[20, 60, 130], [60, 150, 180], [230, 220, 120], [250, 250, 250]], d);
            break;
          }
          case "geology": {
            if (c.inValley[i]) {
              const t = Math.min(1, c.payThickness[i] / Math.max(0.1, tMax));
              col = ramp([[235, 230, 220], [190, 140, 70], [110, 70, 35]], t);
            } else {
              col = [150 * shade, 165 * shade, 120 * shade];
            }
            break;
          }
          case "gold": {
            const g = c.payGrade[i];
            const v = Math.min(1, Math.max(0, (Math.log10(g + 1e-4) + 4) / 4.2));
            col = ramp([[60, 60, 60], [120, 110, 40], [230, 200, 40], [255, 120, 20], [255, 30, 30]], v);
            break;
          }
          case "sources": {
            const g = 55 + 90 * zn;
            col = [g * shade, g * shade, g * shade];
            const heat = Math.min(1, c.payMass[i] / Math.max(1e-3, m98));
            if (heat > 0.02) col = lerp(col, [255, 90, 40], heat * 0.85);
            for (const s of world.sources) {
              const ddx = x - s.x, ddy = y - s.y;
              if (ddx * ddx + ddy * ddy <= 9) col = [255, 30, 30];
            }
            break;
          }
        }
        px[o] = col[0]; px[o + 1] = col[1]; px[o + 2] = col[2]; px[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    canvases[L.id] = cv;
  }
  return canvases;
}

function hillshade(z, N, x, y) {
  const xl = z[y * N + Math.max(0, x - 1)];
  const xr = z[y * N + Math.min(N - 1, x + 1)];
  const yu = z[Math.max(0, y - 1) * N + x];
  const yd = z[Math.min(N - 1, y + 1) * N + x];
  const dzx = (xr - xl) / 2;
  const dzy = (yd - yu) / 2;
  const s = 0.75 + 0.25 * (dzx + dzy) / 2;
  return Math.min(1.25, Math.max(0.45, s));
}

export const LITHO_COLORS = {
  0: "#5a5a5a",
  1: "#c2a36b",
  2: "#8a5a2b",
  3: "#a98d5f",
  4: "#c98f4e",
  5: "#b9a77c",
  6: "#7d8f5a",
};

export { LITHO };
