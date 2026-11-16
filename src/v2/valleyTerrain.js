// GRM-GEO-02B (D-26) — générateur initial n° 2 : vallée de placer en mètres.
//
// Toutes les longueurs sont en mètres et le bruit est évalué à la position
// réelle (x, y en mètres), pas à l'indice de cellule (orientation D-25.1).
// Seule exception documentée : l'axe de la vallée est centré sur la carte.
//
// Colonne type d'un fond de vallée, de haut en bas : couverture stérile
// (« muck » : silt puis matière organique en tête), gravier de fond de vallée
// épaissi le long d'un chenal enfoui, roche altérée, roche saine. Sur les
// versants et le plateau : colluvions minces sur roche altérée.
//
// GRM-GEO-02C (D-27) : l'or des placers, accumulé sur une durée bien plus
// longue que la période simulée, est placé à la génération. Il se concentre
// dans la « bande riche » qui suit le chenal enfoui : gravier de base et haut
// de la roche altérée, avec des tronçons riches et pauvres le long de la
// vallée. La couverture stérile et les versants n'en contiennent pas.
import { createNoise } from "../core/noise.js";
import { createRng } from "../core/rng.js";
import { LITHO, PROCESS, TOLERANCE, VALLEY_TERRAIN_DEFAULTS } from "./constants.js";

const TAU = Math.PI * 2;

export const VALLEY_LAYERS = Object.freeze([
  // Ordre de dépôt : du bas vers le haut.
  Object.freeze({ key: "weathered", process: PROCESS.ROCK, litho: LITHO.ROCK, porosity: 0.2 }),
  Object.freeze({ key: "basalGravel", process: PROCESS.CHANNEL, litho: LITHO.GRAVEL, porosity: 0.25 }),
  Object.freeze({ key: "gravel", process: PROCESS.CHANNEL, litho: LITHO.GRAVEL, porosity: 0.25 }),
  Object.freeze({ key: "colluvium", process: PROCESS.COLLUVIUM, litho: LITHO.SILT, porosity: 0.35 }),
  Object.freeze({ key: "muck", process: PROCESS.OVERBANK, litho: LITHO.SILT, porosity: 0.45 }),
  Object.freeze({ key: "organic", process: PROCESS.SOIL, litho: LITHO.ORGANIC, porosity: 0.6 }),
]);

export function buildValleyTerrain({ seed, size, cellMeters, options = {} }) {
  const params = { ...VALLEY_TERRAIN_DEFAULTS, ...options, generator: 2 };
  validateValleyOptions(params);
  const rng = createRng(String(seed), "v2/geo02b/terrain");
  const noise = createNoise(rng.fork("noise"));
  const cellCount = size * size;
  const lengthMeters = size * cellMeters;
  const centerY = lengthMeters / 2;

  // Phases tirées une fois : la géométrie dépend ensuite de x en mètres.
  const meanderPhase = rng.next() * TAU;
  const thalwegPhase = rng.next() * TAU;
  const tributaryCount = Math.round(params.tributariesPerKm * lengthMeters / 1000);
  const tributaries = [];
  for (let index = 0; index < tributaryCount; index++) {
    tributaries.push({
      index,
      side: index % 2 === 0 ? -1 : 1,
      junctionX: lengthMeters * (0.25 + 0.5 * rng.next()),
      angle: (0.55 + 0.35 * rng.next()) * (Math.PI / 2),
    });
  }

  const axisY = (xm) =>
    centerY + params.meanderAmplitude * Math.sin((TAU * xm) / params.meanderWavelength + meanderPhase);
  const thalwegY = (xm) =>
    axisY(xm) + params.thalwegOffset * Math.sin((TAU * xm) / params.thalwegWavelength + thalwegPhase);
  const floorZ = (xm) => params.baseElevation - params.valleyGradient * xm;
  const halfFloor = (xm) =>
    (params.floorWidth / 2) * (1 + params.floorWidthVariation * (2 * noise.fbm(xm * 0.012, 7.3, 2) - 1));

  const fields = Object.fromEntries(VALLEY_LAYERS.map((layer) => [layer.key, new Float32Array(cellCount)]));
  const goldFine = Object.fromEntries(VALLEY_LAYERS.map((layer) => [layer.key, new Float64Array(cellCount)]));
  const goldCoarse = Object.fromEntries(VALLEY_LAYERS.map((layer) => [layer.key, new Float64Array(cellCount)]));
  // Teneur de la bande riche le long de la vallée : tronçons riches et
  // pauvres (facteur log-normal borné, bruit évalué en mètres).
  const payFactor = (xm) => Math.exp(params.payVariation * (2 * noise.fbm(xm * 0.02 + 113, 3.1, 3) - 1));
  let goldTotal = 0;
  const bedrockTop = new Float32Array(cellCount);
  const surface = new Float64Array(cellCount);
  const valleyDistance = new Float32Array(cellCount);
  const fillThickness = new Float32Array(cellCount);
  const zone = new Uint8Array(cellCount); // 0 plateau/versant, 1 fond principal, 2 affluent
  let fillCells = 0;
  let fillVolume = 0;
  const cellArea = cellMeters * cellMeters;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cell = y * size + x;
      const xm = (x + 0.5) * cellMeters;
      const ym = (y + 0.5) * cellMeters;
      const hw = halfFloor(xm);
      const d = Math.abs(ym - axisY(xm));
      const texture = noise.fbm(xm * 0.03, ym * 0.03, 3);
      const upland = params.wallHeight * (1 + params.uplandVariation * (2 * noise.fbm(xm * 0.008 + 41, ym * 0.008 - 9, 3) - 1));

      // Surface de la vallée principale : fond plat légèrement incliné vers
      // le ruisseau actuel, versants à pente constante, plateau au-delà.
      let s = floorZ(xm) + (d <= hw ? params.crossSlope * d : params.crossSlope * hw + Math.min(params.wallSlope * (d - hw), upland));
      let inFloor = d <= hw;
      let distanceRatio = d / Math.max(hw, 1e-9);
      let trib = null;

      for (const t of tributaries) {
        // Affluent : axe rectiligne oblique, de la confluence vers l'amont
        // (vers le bord de la carte du côté `side`, en remontant la vallée).
        const ux = -Math.cos(t.angle), uy = t.side * Math.sin(t.angle);
        const px = xm - t.junctionX, py = ym - axisY(t.junctionX);
        const along = px * ux + py * uy;
        if (along < 0) continue;
        const across = Math.abs(px * uy - py * ux);
        const thw = params.tributaryFloorWidth / 2;
        const ts = floorZ(t.junctionX) + params.tributaryGradient * along +
          (across <= thw ? params.crossSlope * across : params.crossSlope * thw + Math.min(params.wallSlope * (across - thw), upland));
        if (ts < s) {
          s = ts;
          inFloor = across <= thw;
          distanceRatio = across / thw;
          trib = { along, across, thw };
        }
      }

      const vary = (value, amount) => value * (1 + amount * (2 * texture - 1));
      let weathered = vary(params.weatheredFloor, 0.35);
      let gravel = 0, basalGravel = 0, muck = 0, organic = 0, colluvium = 0;
      // Teneurs en g par m³ en place, par couche ; fraction grossière.
      const grade = { weathered: 0, basalGravel: 0, gravel: 0 };
      if (inFloor && !trib) {
        const dt = Math.abs(ym - thalwegY(xm));
        gravel = params.gravelEdge + (params.gravelThalweg - params.gravelEdge) *
          Math.exp(-Math.pow(dt / params.thalwegHalfWidth, 2));
        gravel = vary(gravel, 0.2);
        basalGravel = Math.min(params.payThickness, gravel * params.payMaxFraction);
        gravel -= basalGravel;
        const pay = params.payCoreGrade * payFactor(xm) *
          Math.exp(-Math.pow(dt / params.payHalfWidth, 2)) + params.payBackgroundGrade;
        grade.basalGravel = pay;
        grade.gravel = pay * params.payUpperFraction;
        grade.weathered = pay * params.payBedrockFraction;
        const total = params.muckAxis + (params.muckEdge - params.muckAxis) * Math.min(1, distanceRatio) ** 1.5;
        const cover = vary(total, 0.25);
        organic = Math.min(cover, params.organicTop);
        muck = cover - organic;
        zone[cell] = 1;
      } else if (inFloor && trib) {
        gravel = vary(params.tributaryGravel, 0.3);
        basalGravel = Math.min(params.payThickness, gravel * params.payMaxFraction);
        gravel -= basalGravel;
        grade.basalGravel = params.tributaryGrade *
          Math.exp(-Math.pow(trib.across / Math.max(trib.thw, 1e-9), 2));
        grade.gravel = grade.basalGravel * params.payUpperFraction;
        grade.weathered = grade.basalGravel * params.payBedrockFraction;
        const cover = vary(params.tributaryMuck, 0.3);
        organic = Math.min(cover, params.organicTop);
        muck = cover - organic;
        zone[cell] = 2;
      } else {
        weathered = vary(params.weatheredSlope, 0.35);
        colluvium = vary(params.colluviumMin + (params.colluviumMax - params.colluviumMin) * texture, 0.15);
      }

      const values = { weathered, basalGravel, gravel, colluvium, muck, organic };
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
      valleyDistance[cell] = distanceRatio;
      if (basalGravel + gravel > 0) {
        fillCells++;
        fillVolume += total * cellArea;
      }
    }
  }

  return {
    seed: String(seed),
    size,
    cellMeters,
    cellArea,
    generator: 2,
    params,
    bedrockTop,
    surface,
    layers: fields,
    gold: { fine: goldFine, coarse: goldCoarse, total: goldTotal },
    zone,
    tributaries,
    valleyDistance,
    fillThickness,
    fillCells,
    fillVolume,
  };
}

function validateValleyOptions(params) {
  for (const [key, value] of Object.entries(VALLEY_TERRAIN_DEFAULTS)) {
    if (typeof value !== "number") continue;
    if (!Number.isFinite(params[key]) || params[key] < 0) {
      throw new RangeError(`${key} doit être un nombre fini >= 0`);
    }
  }
  if (!params.coarseFraction || typeof params.coarseFraction !== "object") {
    throw new RangeError("coarseFraction doit être un objet");
  }
  for (const value of Object.values(params.coarseFraction)) {
    if (!(value >= 0 && value <= 1)) throw new RangeError("coarseFraction doit être dans [0, 1]");
  }
  if (params.payUpperFraction > 1 || params.payBedrockFraction > 1 || params.payMaxFraction > 1) {
    throw new RangeError("fractions de teneur et d'épaisseur dans [0, 1]");
  }
  for (const key of ["floorWidth", "meanderWavelength", "thalwegWavelength", "thalwegHalfWidth", "tributaryFloorWidth", "payHalfWidth"]) {
    if (!(params[key] > 0)) throw new RangeError(`${key} doit être > 0`);
  }
  for (const key of ["floorWidthVariation", "uplandVariation"]) {
    if (params[key] >= 1) throw new RangeError(`${key} doit être < 1`);
  }
}
