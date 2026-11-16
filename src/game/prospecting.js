// Prospection côté jeu (GRM-GAME-03C).
//
// Ce module ne modifie ni la géologie ni les gisements : il lit la colonne
// d'une cellule (observation) ou reçoit les strates qu'un prélèvement vient de
// retirer (`GeologyState.extractMaterial`) et en déduit un rapport public.
//
// Modèle d'observation « effet pépite » (nugget-poisson-v1) :
//   - l'or retiré de chaque tranche de profondeur, connu en interne, fixe un
//     nombre MOYEN de paillettes (masse / masse nominale d'une paillette) ;
//   - le nombre de paillettes effectivement contenues dans l'échantillon suit
//     une loi de Poisson, puis chacune est récupérée à la battée avec la
//     probabilité de la classe ; par la propriété d'amincissement, le nombre de
//     paillettes observées suit Poisson(moyenne × récupération) ;
//   - le rapport public est calculé UNIQUEMENT à partir des paillettes
//     comptées : estimation et intervalle de confiance de Poisson (≥ 90 %).
// Aucune quantité d'or exacte n'est renvoyée ni stockée dans le rapport.
// Le tirage dépend de la graine du monde, de la cellule, de la méthode et du
// rang de la tentative sur cette cellule, jamais de l'ordre global des actions.

import { describeLandscape } from "./landscape.js";
import { createRng } from "../core/rng.js";
import { LITHO_NAMES, PROCESS_NAMES, TOLERANCE } from "../v2/constants.js";
import { PROSPECTION_MEASUREMENT, PROSPECTION_METHODS } from "./constants.js";
import { GameError } from "./errors.js";

const DEPTH_EPSILON = 1e-9;

export function prospectionMethod(id) {
  if (typeof id !== "string" || !Object.hasOwn(PROSPECTION_METHODS, id)) {
    throw new GameError("UNKNOWN_METHOD", `méthode de prospection inconnue: ${id}`);
  }
  return PROSPECTION_METHODS[id];
}

export function prospectionRng(seed, { cell, method, attempt }) {
  return createRng(String(seed), `grm/prospect/${cell}/${method}/${attempt}`);
}

function depositName(stratum) {
  return {
    process: PROCESS_NAMES[stratum.process] ?? "inconnu",
    lithology: LITHO_NAMES[stratum.litho] ?? "inconnue",
  };
}

// --- Observation du terrain (non destructive) -------------------------------

function dischargeClass(current, cell) {
  const discharge = current?.discharge;
  if (!discharge || !Number.isFinite(discharge[cell])) return null;
  const value = discharge[cell];
  let lower = 0;
  for (let index = 0; index < discharge.length; index++) {
    if (discharge[index] < value) lower++;
  }
  const rank = lower / discharge.length;
  if (rank < 0.5) return "faible";
  if (rank < 0.9) return "moyen";
  return "fort";
}

function streamIndex(current, geology, cell) {
  const mask = current?.network?.mask;
  if (!mask) return null;
  if (mask[cell]) return "cours d'eau sur la parcelle";
  const size = geology.size;
  const x = cell % size;
  const y = Math.floor(cell / size);
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < size && ny < size && mask[ny * size + nx]) {
        return "cours d'eau à proximité";
      }
    }
  }
  return "aucun cours d'eau visible";
}

// Indices de surface uniquement : nature du dépôt affleurant, roche mère
// affleurante, cours d'eau, ruissellement. Aucune donnée aurifère.
export function observeSurface(context, cell, terrain = null) {
  const geology = context.state.geology;
  const column = geology.getColumn(cell);
  let top = null;
  for (let index = column.strata.length - 1; index >= 0; index--) {
    if (column.strata[index].thickness > TOLERANCE.thickness) {
      top = column.strata[index];
      break;
    }
  }
  const current = context.state.hydrology?.current ?? null;
  return {
    surfaceDeposit: top ? depositName(top) : null,
    bedrockOutcrop: !(column.surface - column.bedrockTop > TOLERANCE.thickness),
    stream: streamIndex(current, geology, cell),
    runoff: dischargeClass(current, cell),
    // GRM-UI-04 : indices de paysage (qualitatifs, sans teneur).
    clues: describeLandscape(terrain, cell, geology),
  };
}

// --- Prélèvement : plan et découpage ---------------------------------------

export function samplingPlan(geology, cell, method) {
  const available = geology.strata.totalThickness(cell);
  if (!(available > TOLERANCE.thickness)) {
    throw new GameError("NO_MATERIAL", "aucun matériau à prélever sur cette cellule");
  }
  const depth = Math.min(method.maxDepth, available);
  return { sampleArea: method.sampleArea, depth, volume: depth * method.sampleArea };
}

// Répartit l'or retiré (interne) dans des tranches de profondeur, au prorata de
// l'épaisseur de chaque strate traversée dans le trou. Résultat INTERNE.
export function binRemovedStrata(removedStrata, binDepth) {
  let totalDepth = 0;
  for (const stratum of removedStrata) totalDepth += stratum.thickness;
  const edges = [0];
  if (binDepth == null) {
    edges.push(totalDepth);
  } else {
    const count = Math.max(1, Math.ceil((totalDepth - DEPTH_EPSILON) / binDepth));
    for (let index = 1; index < count; index++) edges.push(index * binDepth);
    edges.push(totalDepth);
  }
  const bins = [];
  for (let index = 0; index + 1 < edges.length; index++) {
    if (edges[index + 1] - edges[index] <= DEPTH_EPSILON) continue;
    bins.push({ from: edges[index], to: edges[index + 1], fine: 0, coarse: 0, deposits: new Map() });
  }
  let depth = 0;
  for (const stratum of removedStrata) {
    const top = depth;
    const bottom = depth + stratum.thickness;
    depth = bottom;
    if (!(stratum.thickness > 0)) continue;
    for (const bin of bins) {
      const overlap = Math.min(bottom, bin.to) - Math.max(top, bin.from);
      if (!(overlap > 0)) continue;
      const share = overlap / stratum.thickness;
      bin.fine += stratum.goldFine * share;
      bin.coarse += stratum.goldCoarse * share;
      const key = `${stratum.process}/${stratum.litho}`;
      const entry = bin.deposits.get(key) ?? { stratum, span: 0 };
      entry.span += overlap;
      bin.deposits.set(key, entry);
    }
  }
  return { totalDepth, bins };
}

// --- Mesure (effet pépite) --------------------------------------------------

function normal(rng) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng.next();
  while (v === 0) v = rng.next();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function poissonDraw(mean, rng) {
  if (!(mean > 0)) return 0;
  if (mean < 30) {
    const limit = Math.exp(-mean);
    let count = 0;
    let product = rng.next();
    while (product > limit) {
      count++;
      product *= rng.next();
    }
    return count;
  }
  return Math.max(0, Math.round(mean + Math.sqrt(mean) * normal(rng)));
}

// Bornes de confiance bilatérales (approximation de Byar) de la moyenne d'une
// loi de Poisson ayant produit `count` événements.
export function poissonBounds(count, z = PROSPECTION_MEASUREMENT.z) {
  const lower = count === 0 ? 0 :
    count * (1 - 1 / (9 * count) - z / (3 * Math.sqrt(count))) ** 3;
  const next = count + 1;
  const upper = next * (1 - 1 / (9 * next) + z / (3 * Math.sqrt(next))) ** 3;
  return { lower: Math.max(0, lower), upper };
}

// Estimation publique à partir des paillettes comptées seulement.
export function estimateFromCounts({ fineCount, coarseCount, volume }) {
  const m = PROSPECTION_MEASUREMENT;
  const fineGrams = m.fineParticleMass / m.recoveryFine;
  const coarseGrams = m.coarseParticleMass / m.recoveryCoarse;
  const fine = poissonBounds(fineCount);
  const coarse = poissonBounds(coarseCount);
  const grams = fineCount * fineGrams + coarseCount * coarseGrams;
  const low = fine.lower * fineGrams + coarse.lower * coarseGrams;
  const high = fine.upper * fineGrams + coarse.upper * coarseGrams;
  return {
    particles: fineCount + coarseCount,
    detected: fineCount + coarseCount > 0,
    estimatedGrade: grams / volume,
    gradeLow: low / volume,
    gradeHigh: high / volume,
  };
}

export function measureBins(bins, { sampleArea, rng }) {
  const m = PROSPECTION_MEASUREMENT;
  return bins.map((bin, index) => {
    const binRng = rng.fork(`bin-${index}`);
    const fineCount = poissonDraw(bin.fine / m.fineParticleMass * m.recoveryFine, binRng.fork("fine"));
    const coarseCount = poissonDraw(bin.coarse / m.coarseParticleMass * m.recoveryCoarse, binRng.fork("coarse"));
    const volume = (bin.to - bin.from) * sampleArea;
    let dominant = null;
    for (const entry of bin.deposits.values()) {
      if (!dominant || entry.span > dominant.span) dominant = entry;
    }
    return {
      fromDepth: bin.from,
      toDepth: bin.to,
      volume,
      deposit: dominant ? depositName(dominant.stratum) : null,
      ...estimateFromCounts({ fineCount, coarseCount, volume }),
    };
  });
}

export function interpretIntervals(intervals) {
  const detected = intervals.filter((interval) => interval.detected);
  if (!detected.length) {
    return "Aucune paillette observée — un résultat négatif ne prouve pas l'absence d'or.";
  }
  const from = Math.min(...detected.map((interval) => interval.fromDepth));
  const to = Math.max(...detected.map((interval) => interval.toDepth));
  return `Paillettes observées entre ${from.toFixed(1).replace(".", ",")} m et ${to.toFixed(1).replace(".", ",")} m de profondeur.`;
}
