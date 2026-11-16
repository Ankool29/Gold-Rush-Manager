// GRM-GEO-04B2 (D-30) — générateur initial n° 3 : district de placer d'environ
// 1 km de côté, en mètres et à la position réelle (D-25.1).
//
// Éléments, du plus bas au plus haut :
// - vallée principale en biais à travers la carte : fond large et plat où
//   serpente le ruisseau actuel ; un chenal enfoui, au tracé propre, porte la
//   bande riche principale sous la couverture stérile ;
// - affluents : petits fonds plats raccordés à la vallée, bande riche modeste ;
// - terrasses : lambeaux d'un ancien fond de vallée perchés sur les versants,
//   graviers anciens à or diffus concentré à leur base ;
// - versants et plateaux : colluvions minces sur roche altérée, sans or.
// Couches et ordre : `VALLEY_LAYERS` (générateur 2). Les graviers de terrasse
// sont des graviers de chenal anciens (`PROCESS.CHANNEL`), repérés par
// `eventData.layer` (préfixe `terrace`).
import { createRng } from "../core/rng.js";
import { REGION_TERRAIN_DEFAULTS, TOLERANCE } from "./constants.js";
import { VALLEY_LAYERS } from "./valleyTerrain.js";

const TAU = Math.PI * 2;

// Bruit de valeurs lissé à double permutation. Le bruit de `src/core/noise.js`
// (`perm[ix] + iy` sans second passage) répète des valeurs le long de
// diagonales, ce qui dessinait des crêtes rectilignes sur les plateaux ; il
// reste inchangé pour ne pas modifier les générateurs 1 et 2.
export function createRegionNoise(rng) {
  const perm = new Uint8Array(512);
  const base = new Uint8Array(256);
  for (let i = 0; i < 256; i++) base[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    const t = base[i]; base[i] = base[j]; base[j] = t;
  }
  for (let i = 0; i < 512; i++) perm[i] = base[i & 255];
  const values = new Float64Array(256);
  for (let i = 0; i < 256; i++) values[i] = rng.next();
  const value = (ix, iy) => values[perm[perm[ix & 255] + (iy & 255)]];
  const smooth = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const noise2 = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = smooth(x - ix), fy = smooth(y - iy);
    const a = value(ix, iy), b = value(ix + 1, iy), c = value(ix, iy + 1), d = value(ix + 1, iy + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  const fbm = (x, y, octaves = 4) => {
    let amp = 1, freq = 1, sum = 0, norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * noise2(x * freq + o * 17.13, y * freq - o * 9.7);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  };
  return { noise2, fbm };
}
export const REGION_ZONE = Object.freeze({ UPLAND: 0, FLOOR: 1, TRIBUTARY: 2, TERRACE: 3 });

export function buildRegionTerrain({ seed, size, cellMeters, options = {} }) {
  const params = { ...REGION_TERRAIN_DEFAULTS, ...options, generator: 3 };
  validateRegionOptions(params);
  const rng = createRng(String(seed), "v2/geo04b/region");
  const noise = createRegionNoise(rng.fork("noise"));
  const cellCount = size * size;
  const cellArea = cellMeters * cellMeters;
  const length = size * cellMeters;
  const center = length / 2;

  // Axe de la vallée : passe près du centre, en biais.
  const angleSign = rng.next() < 0.5 ? -1 : 1;
  const angle = angleSign * (params.axisAngleMin + (params.axisAngleMax - params.axisAngleMin) * rng.next()) * Math.PI / 180;
  const cosA = Math.cos(angle), sinA = Math.sin(angle);
  const axisShift = (rng.next() * 2 - 1) * params.axisShift;
  const creekPhase = rng.next() * TAU;
  const thalwegPhase = rng.next() * TAU;
  const toLocal = (xm, ym) => {
    const dx = xm - center, dy = ym - center;
    return { u: dx * cosA + dy * sinA, v: -dx * sinA + dy * cosA - axisShift };
  };
  const toWorld = (u, v) => {
    const vv = v + axisShift;
    return [center + u * cosA - vv * sinA, center + u * sinA + vv * cosA];
  };

  const floorZ = (u) => params.baseElevation - params.valleyGradient * u;
  const halfFloor = (u) => (params.floorWidth / 2) *
    (1 + params.floorWidthVariation * (2 * noise.fbm(u * 0.003, 17.7, 2) - 1));
  const creekV = (u) => params.creekAmplitude * Math.sin((TAU * u) / params.creekWavelength + creekPhase);
  const thalwegV = (u) => params.thalwegAmplitude * Math.sin((TAU * u) / params.thalwegWavelength + thalwegPhase) +
    params.thalwegAmplitude * 0.35 * (2 * noise.fbm(u * 0.006, 91.3, 2) - 1);
  const payFactor = (s) => Math.exp(params.payVariation * (2 * noise.fbm(s * 0.006 + 113, 3.1, 3) - 1));
  const upland = (xm, ym) => params.wallHeight *
    (1 + params.uplandVariation * (2 * noise.fbm(xm * 0.004 + 41, ym * 0.004 - 9, 3) - 1));
  // Terrasse présente par tronçons, indépendamment sur chaque rive ; sa
  // largeur s'annule progressivement aux extrémités d'un tronçon (pas de
  // falaise artificielle là où elle apparaît ou disparaît).
  const terracePresence = (u, side) => {
    const value = noise.fbm(u * 0.0035 + (side > 0 ? 300 : 700), 5.5, 2);
    const t = Math.min(1, Math.max(0, (value - (1 - params.terraceCoverage)) / params.terraceTransition));
    return t * t * (3 - 2 * t);
  };
  const terraceHeight = (u, side) => params.terraceHeight *
    (1 + 0.3 * (2 * noise.fbm(u * 0.004 + (side > 0 ? 11 : 23), 8.8, 2) - 1));
  const terraceWidth = (u, side) => params.terraceWidth *
    (1 + 0.4 * (2 * noise.fbm(u * 0.005 + (side > 0 ? 51 : 77), 1.9, 2) - 1));

  // Affluents : confluence sur l'axe, remontant vers l'amont et vers l'extérieur.
  const tributaryCount = Math.max(0, Math.round(params.tributariesPerKm * length / 1000));
  const tributaries = [];
  const firstSide = rng.next() < 0.5 ? -1 : 1;
  for (let index = 0; index < tributaryCount; index++) {
    const slot = (index + 0.2 + 0.6 * rng.next()) / Math.max(1, tributaryCount);
    // Rives alternées : deux affluents voisins ne se font pas face.
    const side = index % 2 === 0 ? firstSide : -firstSide;
    const branch = (params.tributaryAngleMin + (params.tributaryAngleMax - params.tributaryAngleMin) * rng.next()) * Math.PI / 180;
    tributaries.push({
      index,
      side,
      junctionU: (slot - 0.5) * length * 0.9,
      dirU: -Math.cos(branch),
      dirV: side * Math.sin(branch),
      phase: rng.next() * TAU,
      length: params.tributaryLength * (0.75 + 0.5 * rng.next()),
    });
  }

  const fields = Object.fromEntries(VALLEY_LAYERS.map((layer) => [layer.key, new Float32Array(cellCount)]));
  const goldFine = Object.fromEntries(VALLEY_LAYERS.map((layer) => [layer.key, new Float64Array(cellCount)]));
  const goldCoarse = Object.fromEntries(VALLEY_LAYERS.map((layer) => [layer.key, new Float64Array(cellCount)]));
  const bedrockTop = new Float32Array(cellCount);
  const surface = new Float64Array(cellCount);
  const fillThickness = new Float32Array(cellCount);
  const valleyDistance = new Float32Array(cellCount);
  const zone = new Uint8Array(cellCount);
  let goldTotal = 0, fillCells = 0, fillVolume = 0;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cell = y * size + x;
      const xm = (x + 0.5) * cellMeters, ym = (y + 0.5) * cellMeters;
      const { u, v } = toLocal(xm, ym);
      const texture = noise.fbm(xm * 0.03, ym * 0.03, 3);
      const vary = (value, amount) => value * (1 + amount * (2 * texture - 1));
      const top = floorZ(u) + upland(xm, ym);
      const hw = halfFloor(u);
      const d = Math.abs(v), side = v >= 0 ? 1 : -1;
      const creek = creekV(u);

      // Profil transversal de la vallée principale.
      const edgeZ = floorZ(u) + params.crossSlope * Math.abs(side * hw - creek);
      let s, kind = REGION_ZONE.UPLAND, terrace = null;
      if (d <= hw) {
        s = floorZ(u) + params.crossSlope * Math.abs(v - creek);
        kind = REGION_ZONE.FLOOR;
      } else {
        const presence = terracePresence(u, side);
        const h = terraceHeight(u, side);
        const inner = hw + h / params.wallSlope;
        const width = terraceWidth(u, side) * presence;
        const outer = inner + width;
        // Profil continu : versant inférieur, replat de terrasse (largeur
        // éventuellement nulle), versant supérieur, plafonné par le plateau.
        let profile;
        if (d <= inner) profile = edgeZ + params.wallSlope * (d - hw);
        else if (d <= outer) profile = edgeZ + h + params.terraceSlope * (d - inner);
        else profile = edgeZ + h + params.terraceSlope * width + params.wallSlope * (d - outer);
        s = Math.min(top, profile);
        if (d > inner && d <= outer && profile < top && width >= params.terraceMinWidth) {
          kind = REGION_ZONE.TERRACE;
          terrace = { across: d - inner, width };
        }
      }

      // Affluents (union par le minimum des surfaces).
      let trib = null;
      for (const t of tributaries) {
        // Un affluent n'existe que sur sa rive : prolongé au-delà de l'axe,
        // il entaillerait le versant opposé.
        if (v * t.side < 0) continue;
        const du = u - t.junctionU, dv = v;
        const along = du * t.dirU + dv * t.dirV;
        if (along < 0) continue;
        const wiggle = params.tributaryAmplitude * Math.sin(along / 60 + t.phase);
        const across = Math.abs(du * t.dirV - dv * t.dirU - wiggle);
        const thw = params.tributaryFloorWidth / 2;
        // Profil en long concave : presque plat à la confluence, il se
        // raidit vers l'amont et rejoint le plateau à la tête du vallon.
        // Profondeur sous le plateau mesurée sur l'axe du vallon : elle
        // décroît jusqu'à zéro à la tête, où le vallon rejoint le plateau.
        const reach = Math.max(0, along - hw * 0.5) / t.length;
        if (reach >= 1) continue;
        const axisU = t.junctionU + along * t.dirU, axisV = along * t.dirV;
        const [ax, ay] = toWorld(axisU, axisV);
        const plateau = floorZ(axisU) + upland(ax, ay);
        const mouth = floorZ(t.junctionU) + params.tributaryMouthGradient * Math.max(0, along - hw * 0.5);
        const fade = 1 - Math.pow(reach, params.tributaryConcavity);
        const base = Math.min(plateau, plateau - (plateau - mouth) * fade);
        const ts = across <= thw ?
          base + params.crossSlope * across :
          Math.min(top, base + params.crossSlope * thw + params.wallSlope * (across - thw));
        if (ts < s - 1e-9) {
          s = ts;
          kind = across <= thw ? REGION_ZONE.TRIBUTARY : REGION_ZONE.UPLAND;
          trib = { along, across, thw };
          terrace = null;
        }
      }

      const values = { weathered: vary(params.weatheredSlope, 0.35), basalGravel: 0, gravel: 0, colluvium: 0, muck: 0, organic: 0 };
      const grade = { weathered: 0, basalGravel: 0, gravel: 0 };
      if (kind === REGION_ZONE.FLOOR) {
        const dt = Math.abs(v - thalwegV(u));
        let gravel = params.gravelEdge + (params.gravelThalweg - params.gravelEdge) *
          Math.exp(-Math.pow(dt / params.thalwegHalfWidth, 2));
        gravel = vary(gravel, 0.2);
        values.basalGravel = Math.min(params.payThickness, gravel * params.payMaxFraction);
        values.gravel = gravel - values.basalGravel;
        const cover = vary(params.muckAxis + (params.muckEdge - params.muckAxis) * Math.min(1, d / hw) ** 1.5, 0.25);
        values.organic = Math.min(cover, params.organicTop);
        values.muck = cover - values.organic;
        values.weathered = vary(params.weatheredFloor, 0.35);
        const pay = params.payCoreGrade * payFactor(u) * Math.exp(-Math.pow(dt / params.payHalfWidth, 2)) +
          params.payBackgroundGrade;
        grade.basalGravel = pay;
      } else if (kind === REGION_ZONE.TRIBUTARY) {
        const gravel = vary(params.tributaryGravel, 0.3);
        values.basalGravel = Math.min(params.payThickness, gravel * params.payMaxFraction);
        values.gravel = gravel - values.basalGravel;
        const cover = vary(params.tributaryMuck, 0.3);
        values.organic = Math.min(cover, params.organicTop);
        values.muck = cover - values.organic;
        values.weathered = vary(params.weatheredFloor, 0.35);
        grade.basalGravel = params.tributaryGrade * payFactor(trib.along + 5000) *
          Math.exp(-Math.pow(trib.across / Math.max(trib.thw * 0.6, 1e-9), 2)) + params.payBackgroundGrade;
      } else if (kind === REGION_ZONE.TERRACE) {
        const gravel = vary(params.terraceGravel, 0.35);
        values.basalGravel = Math.min(params.terraceBasal, gravel * params.payMaxFraction);
        values.gravel = gravel - values.basalGravel;
        values.colluvium = vary(params.terraceCover, 0.35);
        values.weathered = vary(params.weatheredFloor, 0.35);
        // Or diffus, plus riche vers l'ancien axe (bord intérieur) de la terrasse.
        const inward = 1 - Math.min(1, terrace.across / Math.max(terrace.width, 1e-9));
        grade.basalGravel = params.terraceGrade * payFactor(u + side * 9000) * (0.4 + 0.6 * inward) +
          params.payBackgroundGrade;
      } else {
        values.colluvium = vary(params.colluviumMin + (params.colluviumMax - params.colluviumMin) * texture, 0.15);
      }
      grade.gravel = grade.basalGravel * params.payUpperFraction;
      grade.weathered = grade.basalGravel * params.payBedrockFraction;

      let total = 0;
      for (const layer of VALLEY_LAYERS) {
        const value = values[layer.key] > TOLERANCE.thickness ? values[layer.key] : 0;
        fields[layer.key][cell] = value;
        total += fields[layer.key][cell];
        const mass = (grade[layer.key] ?? 0) * fields[layer.key][cell] * cellArea;
        if (mass > 0) {
          const coarse = mass * (params.coarseFraction[layer.key] ?? 0.5);
          goldCoarse[layer.key][cell] = coarse;
          goldFine[layer.key][cell] = mass - coarse;
          goldTotal += mass;
        }
      }
      bedrockTop[cell] = s - total;
      surface[cell] = s;
      fillThickness[cell] = total;
      valleyDistance[cell] = d / Math.max(hw, 1e-9);
      zone[cell] = kind;
      if (fields.basalGravel[cell] + fields.gravel[cell] > 0) {
        fillCells++;
        fillVolume += total * cellArea;
      }
    }
  }

  // Tracés en mètres pour l'affichage : ruisseau actuel et affluents.
  const channels = [];
  const main = [];
  for (let u = -length; u <= length; u += 8) {
    const [xm, ym] = toWorld(u, creekV(u));
    if (xm >= -8 && ym >= -8 && xm <= length + 8 && ym <= length + 8) main.push([xm, ym]);
  }
  channels.push({ kind: "main", points: main });
  for (const t of tributaries) {
    const points = [];
    for (let along = halfFloor(t.junctionU) * 0.5; along <= halfFloor(t.junctionU) * 0.5 + t.length * 0.92; along += 8) {
      const wiggle = params.tributaryAmplitude * Math.sin(along / 60 + t.phase);
      const u = t.junctionU + along * t.dirU + wiggle * t.dirV;
      const v = along * t.dirV - wiggle * t.dirU;
      const [xm, ym] = toWorld(u, v);
      if (xm < -8 || ym < -8 || xm > length + 8 || ym > length + 8) break;
      points.push([xm, ym]);
    }
    channels.push({ kind: "tributary", index: t.index, points });
  }

  return {
    seed: String(seed), size, cellMeters, cellArea, generator: 3, params,
    bedrockTop, surface, layers: fields,
    gold: { fine: goldFine, coarse: goldCoarse, total: goldTotal },
    zone, tributaries, channels, valleyDistance, fillThickness, fillCells, fillVolume,
    axis: { angle, shift: axisShift },
  };
}

function validateRegionOptions(params) {
  for (const [key, value] of Object.entries(REGION_TERRAIN_DEFAULTS)) {
    if (typeof value !== "number") continue;
    if (!Number.isFinite(params[key])) throw new RangeError(`${key} doit être un nombre fini`);
  }
  for (const key of ["floorWidth", "creekWavelength", "thalwegWavelength", "thalwegHalfWidth",
    "payHalfWidth", "tributaryFloorWidth", "wallSlope", "wallHeight", "terraceHeight", "terraceWidth"]) {
    if (!(params[key] > 0)) throw new RangeError(`${key} doit être > 0`);
  }
  for (const key of ["floorWidthVariation", "uplandVariation", "terraceCoverage", "payUpperFraction",
    "payBedrockFraction", "payMaxFraction"]) {
    if (!(params[key] >= 0 && params[key] <= 1)) throw new RangeError(`${key} doit être dans [0, 1]`);
  }
  if (!params.coarseFraction || typeof params.coarseFraction !== "object") {
    throw new RangeError("coarseFraction doit être un objet");
  }
}
