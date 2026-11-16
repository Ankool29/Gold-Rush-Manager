// GRM-UI-04 (D-33) — rendu « vue aérienne » d'un district du générateur 4.
//
// - `renderTerrainPixels` : fonction pure (testable sans navigateur) ; relief
//   ombré, courbes de niveau, forêt boréale, fonds de vallée (mousse,
//   saules), terrasses (trembles), affleurements de quartz ;
// - `drawTerrainOverlays` : ruisseaux et anciens travaux, en vectoriel ;
// - `paintCellState` : état d'une cellule creusée par le joueur.
// N'affiche que ce qu'un prospecteur verrait : aucune teneur.

import { computeHydrology } from "../v2/index.js";

const ZONE = Object.freeze({ UPLAND: 0, FLOOR: 1, TRIBUTARY: 2, TERRACE: 3 });
const FILL = 8; // PROCESS.FILL (GRM-GEO-05)
export const WATER_MIN_DEPTH = 0.2;
export const TERRAIN_PIXELS_PER_CELL = 4;

function hash(x, y) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), tx = x - xi, ty = y - yi;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export function renderTerrainPixels(terrain, { pxPerCell = TERRAIN_PIXELS_PER_CELL } = {}) {
  const n = terrain.size, P = pxPerCell, W = n * P, H = n * P;
  const surface = terrain.surface, zone = terrain.zone, quartz = terrain.features.quartz;
  const cells = n * n;
  // Champs par cellule, interpolés ensuite au pixel.
  const floorW = new Float32Array(cells), terraceW = new Float32Array(cells);
  const quartzW = new Float32Array(cells), shadeW = new Float32Array(cells);
  const S = (x, y) => surface[Math.min(n - 1, Math.max(0, y)) * n + Math.min(n - 1, Math.max(0, x))];
  for (let c = 0; c < cells; c++) {
    const x = c % n, y = (c - x) / n;
    floorW[c] = zone[c] === ZONE.FLOOR || zone[c] === ZONE.TRIBUTARY ? 1 : 0;
    terraceW[c] = zone[c] === ZONE.TERRACE ? 1 : 0;
    quartzW[c] = quartz[c] ? 1 : 0;
    const gx = (S(x + 1, y) - S(x - 1, y)) / (2 * terrain.cellMeters);
    const gy = (S(x, y + 1) - S(x, y - 1)) / (2 * terrain.cellMeters);
    shadeW[c] = 1 + (-gx - gy) * 1.4;
  }
  const lerp = (field, px, py) => {
    const fx = Math.min(n - 1.001, Math.max(0, px / P - 0.5)), fy = Math.min(n - 1.001, Math.max(0, py / P - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0, i = y0 * n + x0;
    return field[i] * (1 - tx) * (1 - ty) + field[i + 1] * tx * (1 - ty) +
      field[i + n] * (1 - tx) * ty + field[i + n + 1] * tx * ty;
  };
  // Altitude au pixel (courbes de niveau tous les 5 m).
  const z = new Float32Array(W * H);
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) z[py * W + px] = lerp(surface, px, py);

  const data = new Uint8ClampedArray(W * H * 4);
  const m = P / terrain.cellMeters; // pixels par mètre
  const tree = Math.max(3, Math.round(5 * m)), crown = 1.8 * m;
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      const i = py * W + px;
      const tone = valueNoise(px / (14 * m) + 50, py / (14 * m));
      const r = hash(px, py);
      const fw = lerp(floorW, px, py) + (valueNoise(px / (6 * m), py / (6 * m)) - 0.5) * 0.5;
      const tw = lerp(terraceW, px, py) + (valueNoise(px / (6 * m) + 40, py / (6 * m)) - 0.5) * 0.5;
      let col;
      if (fw > 0.5) {
        // Fond de vallée : mousse, herbes, touffes de saules.
        col = mix([136, 140, 82], [104, 118, 66], tone);
        if (valueNoise(px / (4 * m) + 9, py / (4 * m)) > 0.78) col = [86, 110, 62];
      } else {
        const terrace = tw > 0.5;
        col = terrace ? mix([112, 124, 66], [124, 134, 72], tone) : mix([70, 86, 52], [84, 98, 58], tone);
        // Couronnes d'arbres sur une grille irrégulière.
        const gx = Math.floor(px / tree), gy = Math.floor(py / tree);
        const cx = gx * tree + tree / 2 + (hash(gx, gy + 7) - 0.5) * tree * 0.4;
        const cy = gy * tree + tree / 2 + (hash(gx + 3, gy) - 0.5) * tree * 0.4;
        const rr = crown * (1 + hash(gx, gy) * 0.5), d2 = (px - cx) ** 2 + (py - cy) ** 2;
        if (hash(gx + 11, gy + 5) > (terrace ? 0.55 : 0.05) && d2 < rr * rr) {
          col = terrace ? mix([70, 100, 44], [96, 124, 58], d2 / (rr * rr)) :
            mix([26, 52, 32], [52, 84, 50], Math.min(1, d2 / (rr * rr) + ((px - cx) + (py - cy)) / (4 * rr)));
        }
        // Affleurements de quartz : roche claire mouchetée.
        // Affleurements de quartz : blocs de roche claire épars entre les arbres.
        const q = lerp(quartzW, px, py);
        if (q > 0.3 && valueNoise(px / (2.5 * m) + 7, py / (2.5 * m)) * q > 0.52) {
          col = mix([170, 166, 154], [208, 204, 194], hash(px + 3, py));
        }
      }
      const shade = Math.max(0.45, Math.min(1.3, lerp(shadeW, px, py)));
      let k = shade;
      const zi = z[i];
      if ((px + 1 < W && Math.floor(zi / 5) !== Math.floor(z[i + 1] / 5)) ||
          (py + 1 < H && Math.floor(zi / 5) !== Math.floor(z[i + W] / 5))) k *= 0.8;
      const o = i * 4;
      data[o] = col[0] * k + (r - 0.5) * 6;
      data[o + 1] = col[1] * k + (r - 0.5) * 6;
      data[o + 2] = col[2] * k + (r - 0.5) * 6;
      data[o + 3] = 255;
    }
  }
  return { width: W, height: H, data, pxPerCell: P };
}

// Ruisseaux (principal plus large) et anciens travaux, dessinés par-dessus.
export function drawTerrainOverlays(ctx, terrain, pxPerCell = TERRAIN_PIXELS_PER_CELL) {
  const m = pxPerCell / terrain.cellMeters;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const channel of terrain.channels) {
    if (channel.points.length < 2) continue;
    const main = channel.kind === "main";
    for (const [width, color] of [[main ? 7 : 3.4, "rgb(168,158,128)"], [main ? 5 : 2.2, "rgb(60,108,148)"]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width * m;
      ctx.beginPath();
      channel.points.forEach(([x, y], index) => (index ? ctx.lineTo(x * m, y * m) : ctx.moveTo(x * m, y * m)));
      ctx.stroke();
    }
  }
  for (const w of terrain.features.workings) {
    const cx = (w.x + 0.5) * pxPerCell, cy = (w.y + 0.5) * pxPerCell;
    ctx.fillStyle = "rgba(160,140,110,0.9)";
    for (let k = 0; k < 14; k++) {
      const a = hash(w.cell, k) * Math.PI * 2, d = (2.5 + hash(k, w.cell) * 5) * m;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 1.2 * m, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "rgb(40,30,22)";
    ctx.beginPath();
    ctx.arc(cx, cy, 2 * m, 0, Math.PI * 2);
    ctx.fill();
  }
}

// Couleur d'une cellule creusée : matériau mis à nu, plus sombre en
// profondeur. Ne révèle rien que le joueur ne verrait au fond du trou.
export function cellStateColor(geology, terrain, cell) {
  const column = geology.getColumn(cell);
  let top = null;
  for (let index = column.strata.length - 1; index >= 0; index--) {
    if (column.strata[index].thickness > 1e-9) { top = column.strata[index]; break; }
  }
  const depth = Math.max(0, terrain.surface[cell] - geology.surface[cell]);
  const height = Math.max(0, geology.surface[cell] - terrain.surface[cell]);
  // GRM-GEO-05 : tas de remblai, clair (gravier lavé) ou brun (stérile).
  if (top && top.process === FILL) {
    const base = top.litho === 1 ? [184, 172, 146] : top.litho === 6 ? [160, 154, 142] : [138, 114, 84];
    const k = 1 + Math.min(0.2, height / 15);
    return { rgb: base.map((v) => Math.min(255, Math.round(v * k))), depth, height, fill: true };
  }
  let base;
  if (!top) base = [118, 116, 112];                 // roche saine
  else if (top.litho === 1) base = [150, 128, 96];  // gravier
  else if (top.litho === 6) base = [128, 124, 118]; // roche altérée
  else base = [112, 94, 72];                        // silt, matière organique
  const k = 1 - Math.min(0.5, depth / 12);
  return { rgb: base.map((v) => Math.round(v * k)), depth, height, fill: false };
}

export function paintCellState(ctx, geology, terrain, cell, pxPerCell = TERRAIN_PIXELS_PER_CELL) {
  const n = terrain.size, x = cell % n, y = (cell - x) / n;
  const { rgb } = cellStateColor(geology, terrain, cell);
  ctx.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
  ctx.fillRect(x * pxPerCell, y * pxPerCell, pxPerCell, pxPerCell);
  ctx.strokeStyle = "rgba(40,30,22,0.55)";
  ctx.lineWidth = 1;
  ctx.strokeRect(x * pxPerCell + 0.5, y * pxPerCell + 0.5, pxPerCell - 1, pxPerCell - 1);
}

// GRM-GEO-05 : hauteur d'eau stagnante (niveau de débordement moins
// surface) sur le relief courant : fosses inondées et cuvettes naturelles.
export function waterDepths(geology) {
  const hydrology = computeHydrology({
    surface: Float64Array.from(geology.surface), size: geology.size, cellMeters: geology.cellMeters,
  });
  const depth = new Float32Array(geology.cellCount);
  for (let cell = 0; cell < geology.cellCount; cell++) {
    depth[cell] = Math.max(0, hydrology.filled[cell] - geology.surface[cell]);
  }
  return depth;
}

// Eau affichée : fonds de vallée, et cuvettes touchant une cellule exploitée.
// Les cuvettes fermées des plateaux du générateur 4 (relief ondulé) ne sont
// pas montrées : artefact du relief, pas des lacs (limite notée en D-34).
export function visibleWater(depths, terrain, modifiedCells) {
  const n = terrain.size, visible = new Float32Array(depths.length);
  const seen = new Uint8Array(depths.length);
  for (let start = 0; start < depths.length; start++) {
    if (seen[start] || !(depths[start] > WATER_MIN_DEPTH)) continue;
    const component = [start];
    seen[start] = 1;
    let keep = false;
    for (let k = 0; k < component.length; k++) {
      const cell = component[k];
      if (terrain.zone[cell] !== ZONE.UPLAND || modifiedCells.has(cell)) keep = true;
      const x = cell % n, y = (cell - x) / n;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= n || yy >= n) continue;
        const next = yy * n + xx;
        if (!seen[next] && depths[next] > WATER_MIN_DEPTH) { seen[next] = 1; component.push(next); }
      }
    }
    if (keep) for (const cell of component) visible[cell] = depths[cell];
  }
  return visible;
}

export function paintWater(ctx, depths, size, pxPerCell = TERRAIN_PIXELS_PER_CELL) {
  for (let cell = 0; cell < depths.length; cell++) {
    const d = depths[cell];
    if (!(d > WATER_MIN_DEPTH)) continue;
    const x = cell % size, y = (cell - x) / size;
    const alpha = Math.min(0.92, 0.55 + d / 8);
    ctx.fillStyle = `rgba(52,92,126,${alpha.toFixed(2)})`;
    ctx.fillRect(x * pxPerCell, y * pxPerCell, pxPerCell, pxPerCell);
  }
}

// Toile complète : fond calculé une fois par terrain (mis en cache), puis
// cellules creusées repeintes.
const baseCache = new WeakMap();
export function buildRealisticCanvas(terrain, geology, extractedCells = new Set(), pxPerCell = TERRAIN_PIXELS_PER_CELL) {
  let base = baseCache.get(terrain);
  if (!base) {
    const pixels = renderTerrainPixels(terrain, { pxPerCell });
    base = document.createElement("canvas");
    base.width = pixels.width;
    base.height = pixels.height;
    const ctx = base.getContext("2d");
    const image = ctx.createImageData(pixels.width, pixels.height);
    image.data.set(pixels.data);
    ctx.putImageData(image, 0, 0);
    drawTerrainOverlays(ctx, terrain, pxPerCell);
    baseCache.set(terrain, base);
  }
  const canvas = document.createElement("canvas");
  canvas.width = base.width;
  canvas.height = base.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(base, 0, 0);
  for (const cell of extractedCells) paintCellState(ctx, geology, terrain, cell, pxPerCell);
  // L'eau ne change qu'avec le relief : recalculée seulement s'il a été modifié.
  if (extractedCells.size) {
    paintWater(ctx, visibleWater(waterDepths(geology), terrain, extractedCells), terrain.size, pxPerCell);
  }
  return canvas;
}
