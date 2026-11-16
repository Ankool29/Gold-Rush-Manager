// GRM-GEO-04C (D-32) — générateur initial n° 4 : histoire géologique par
// étapes d'un district de placer (environ 1 km).
//
// La géométrie de chaque étape est construite par règles ; le transport de
// l'or est simulé le long des cours d'eau (bilan de masse conservé : apports
// des filons = dépôts + sorties de carte). Étapes :
//  0. socle et ceintures de filons de quartz aurifère (affleurements visibles) ;
//  1. ancienne vallée, plus haute : reçoit l'or des filons qu'elle traverse,
//     le dépose selon sa pente et ses courbes ;
//  2. creusement : la vallée s'enfonce en se déplaçant ; les restes de
//     l'ancienne vallée deviennent des terrasses, l'or ancien repris par
//     l'incision est reconcentré dans la nouvelle vallée ; gorges (étroites,
//     raides) et plaines (larges, pente faible) alternent ;
//  3. affluents (apports aux confluences), ruisseau actuel sinueux dans le
//     fond, couverture stérile ;
//  4. anciens travaux de pionniers sur des points riches et peu profonds.
// Toutes longueurs en mètres ; bruit à la position réelle (D-25.1). Les
// couches portent l'étape dans `eventData.stage` ; leur période reste 0 (la
// chronologie des périodes du moteur commence après la génération).
import { createRng } from "../core/rng.js";
import { HISTORY_TERRAIN_DEFAULTS, TOLERANCE } from "./constants.js";
import { VALLEY_LAYERS } from "./valleyTerrain.js";
import { createRegionNoise } from "./regionTerrain.js";

const TAU = Math.PI * 2;
export const HISTORY_ZONE = Object.freeze({ UPLAND: 0, FLOOR: 1, TRIBUTARY: 2, TERRACE: 3 });
export const HISTORY_STAGE = Object.freeze({ BEDROCK: 0, OLD_VALLEY: 1, INCISION: 2, PRESENT: 3, PIONEERS: 4 });
const LAYER_STAGE = Object.freeze({
  weathered: HISTORY_STAGE.BEDROCK, basalGravel: HISTORY_STAGE.INCISION, gravel: HISTORY_STAGE.INCISION,
  colluvium: HISTORY_STAGE.PRESENT, muck: HISTORY_STAGE.PRESENT, organic: HISTORY_STAGE.PRESENT,
});

const smoothstep = (t) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };
const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// Cours sinueux : marche à courbure lissée (méandres) rappelée vers un cap.
function meanderPath({ start, heading, target, step, maxLength, curvature, wavelength, pull, noise, offset, bounds }) {
  const points = [];
  let [x, y] = start, theta = heading, s = 0, inside = false;
  while (s <= maxLength) {
    const kappa = curvature * (2 * noise.fbm(s / wavelength + offset, offset * 0.37, 3) - 1) +
      pull * angleDiff(target, theta) / wavelength;
    points.push({ x, y, s, heading: theta, kappa });
    const isInside = x >= bounds[0] && y >= bounds[0] && x <= bounds[1] && y <= bounds[1];
    if (isInside) inside = true; else if (inside) break;
    theta += kappa * step;
    x += Math.cos(theta) * step;
    y += Math.sin(theta) * step;
    s += step;
  }
  return points;
}

// Profil le plus bas d'une vallée en un point : minimum, sur tous les nœuds
// du tracé, de `profile(nœud, distance, distance signée)`. Le minimum de
// fonctions continues est continu : pas de marche quand le nœud le plus
// proche bascule d'un bras de méandre à l'autre.
// Élagage exact : un nœud ne peut pas donner moins que `zLow` (fond le plus
// bas qu'il porte) + `wallSlope` × (distance − demi-largeur) ; il est ignoré
// si cette borne atteint déjà `cap` ou le meilleur profil trouvé.
function lowestOnPath(path, xm, ym, profile, maxDistance = Infinity, cap = Infinity, wallSlope = 0) {
  let best = cap, bestIndex = -1, bestDistance = 0, bestSigned = 0;
  for (let i = 0; i < path.length; i++) {
    const p = path[i];
    const dx = xm - p.x, dy = ym - p.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > maxDistance) continue;
    if (p.zLow + wallSlope * Math.max(0, d - p.halfWidth) >= best) continue;
    const signed = (p.cos ?? Math.cos(p.heading)) * dy - (p.sin ?? Math.sin(p.heading)) * dx >= 0 ? d : -d;
    const value = profile(p, d, signed, i);
    if (value < best) { best = value; bestIndex = i; bestDistance = d; bestSigned = signed; }
  }
  return bestIndex < 0 ? null : { value: best, index: bestIndex, distance: bestDistance, signed: bestSigned };
}

function nearestNode(path, xm, ym) {
  let best = -1, bestD2 = Infinity;
  for (let i = 0; i < path.length; i++) {
    const dx = xm - path[i].x, dy = ym - path[i].y, d2 = dx * dx + dy * dy;
    if (d2 < bestD2) { bestD2 = d2; best = i; }
  }
  const p = path[best], d = Math.sqrt(bestD2);
  const signed = p.cos * (ym - p.y) - p.sin * (xm - p.x) >= 0 ? d : -d;
  return { value: Infinity, index: best, distance: d, signed };
}

// Transport de l'or le long d'un tracé, de l'amont vers l'aval : à chaque
// nœud, une fraction `trap[i]` du flux se dépose. Renvoie dépôts et sortie.
function transportGold(supply, trap) {
  const deposit = new Float64Array(supply.length);
  let flux = 0;
  for (let i = 0; i < supply.length; i++) {
    flux += supply[i];
    const d = flux * trap[i];
    deposit[i] = d;
    flux -= d;
  }
  return { deposit, exit: flux };
}

export function buildHistoryTerrain({ seed, size, cellMeters, options = {} }) {
  const params = { ...HISTORY_TERRAIN_DEFAULTS, ...options, generator: 4 };
  validateHistoryOptions(params);
  const rng = createRng(String(seed), "v2/geo04c/history");
  const noise = createRegionNoise(rng.fork("noise"));
  const pick = (a, b) => a + (b - a) * rng.next();
  const cellCount = size * size;
  const cellArea = cellMeters * cellMeters;
  const length = size * cellMeters;
  const center = length / 2;
  const margin = params.pathMargin;
  const bounds = [-margin, length + margin];

  // Caractère du district : varie d'une graine à l'autre.
  const style = {
    heading: rng.next() * TAU,
    lateral: pick(-0.2, 0.2) * length,
    meander: pick(params.meanderCurvatureMin, params.meanderCurvatureMax),
    wavelength: pick(params.meanderWavelengthMin, params.meanderWavelengthMax),
    floorWidth: pick(params.floorWidthMin, params.floorWidthMax),
    incision: pick(params.incisionMin, params.incisionMax),
    migration: pick(params.migrationMin, params.migrationMax),
    gorges: Math.floor(pick(0, params.gorgesMax + 1)),
    tributaries: Math.floor(pick(params.tributariesMin, params.tributariesMax + 1)),
    lodes: rng.next() < params.barrenProbability ? 0 : 1 + Math.floor(rng.next() * params.lodesMax),
  };

  // Étape 1 — ancienne vallée : cours sinueux qui traverse la carte.
  const dirX = Math.cos(style.heading), dirY = Math.sin(style.heading);
  const start = [center - dirX * (length * 0.75) - dirY * style.lateral,
    center - dirY * (length * 0.75) + dirX * style.lateral];
  const oldPath = meanderPath({
    start, heading: style.heading, target: style.heading, step: params.step,
    maxLength: length * 3, curvature: style.meander, wavelength: style.wavelength,
    pull: params.pathPull, noise, offset: 11.3, bounds,
  });

  // Étape 2 — creusement : la nouvelle vallée suit l'ancienne, décalée
  // latéralement par une migration lente ; elle s'enfonce de `incision`.
  const valley = oldPath.map((p, i) => {
    const migration = style.migration * (2 * noise.fbm(p.s / params.migrationWavelength + 71.1, 2.2, 2) - 1);
    return { x: p.x - Math.sin(p.heading) * migration, y: p.y + Math.cos(p.heading) * migration, s: p.s, index: i };
  });
  for (let i = 0; i < valley.length; i++) {
    const a = valley[Math.max(0, i - 1)], b = valley[Math.min(valley.length - 1, i + 1)];
    valley[i].heading = Math.atan2(b.y - a.y, b.x - a.x);
  }
  for (let i = 0; i < valley.length; i++) {
    const a = valley[Math.max(0, i - 2)].heading, b = valley[Math.min(valley.length - 1, i + 2)].heading;
    valley[i].kappa = angleDiff(b, a) / (4 * params.step);
  }
  // Gorges : tronçons étroits et raides ; plaines larges à pente faible.
  const visible = valley.filter((p) => p.x >= 0 && p.y >= 0 && p.x <= length && p.y <= length);
  const sIn = visible[0]?.s ?? 0, sOut = visible.at(-1)?.s ?? length;
  const gorgeCenters = [];
  for (let k = 0; k < style.gorges; k++) {
    gorgeCenters.push(sIn + (sOut - sIn) * (0.15 + 0.7 * (k + rng.next()) / Math.max(1, style.gorges)));
  }
  const gorgeHalf = params.gorgeLength / 2;
  let z = params.baseElevation;
  for (const p of valley) {
    let g = 0;
    for (const c of gorgeCenters) g = Math.max(g, smoothstep(1 - Math.abs(p.s - c) / gorgeHalf) );
    p.gorge = g;
    const widthNoise = 1 + params.floorWidthVariation * (2 * noise.fbm(p.s * 0.004 + 5.5, 9.1, 2) - 1);
    p.halfWidth = (style.floorWidth / 2 * widthNoise) * (1 - g) + (params.gorgeWidth / 2) * g;
    p.gradient = params.valleyGradient * (1 - g) + params.gorgeGradient * g;
    p.z = z;
    z -= p.gradient * params.step;
    p.incision = style.incision * (1 + 0.25 * (2 * noise.fbm(p.s * 0.003 + 3.3, 4.4, 2) - 1));
  }
  // Ancien fond : au-dessus du nouveau, de l'incision locale.
  for (let i = 0; i < oldPath.length; i++) {
    const p = oldPath[i], v = valley[i];
    p.z = v.z + v.incision;
    p.halfWidth = params.oldFloorWidth / 2 * (1 + 0.3 * (2 * noise.fbm(p.s * 0.005 + 8.8, 1.7, 2) - 1));
    p.gradient = v.gradient;
  }
  // Ruisseau actuel : serpente dans le fond, en restant dans le fond.
  const creek = valley.map((p) => {
    const room = Math.max(0, p.halfWidth - params.creekMargin);
    const offset = room * Math.sin(p.s / params.creekWavelength * TAU + 1.7) *
      (0.6 + 0.4 * noise.fbm(p.s * 0.01 + 31.1, 2.8, 2));
    return { x: p.x - Math.sin(p.heading) * offset, y: p.y + Math.cos(p.heading) * offset, offset };
  });

  // Affluents : partent d'un nœud de la vallée, rives alternées, vers l'amont.
  const tributaries = [];
  const firstSide = rng.next() < 0.5 ? -1 : 1;
  const inMap = valley.filter((p) => p.x >= 0 && p.y >= 0 && p.x <= length && p.y <= length);
  for (let k = 0; k < style.tributaries && inMap.length > 10; k++) {
    const junction = inMap[Math.floor(inMap.length * (0.1 + 0.8 * (k + rng.next()) / style.tributaries))];
    const side = k % 2 === 0 ? firstSide : -firstSide;
    const branch = pick(params.tributaryAngleMin, params.tributaryAngleMax) * Math.PI / 180;
    // Direction vers l'amont du vallon : écartée de l'axe, tournée vers l'amont.
    const heading = junction.heading + Math.PI - side * (Math.PI - branch);
    const path = meanderPath({
      start: [junction.x, junction.y], heading, target: heading, step: params.step,
      maxLength: pick(params.tributaryLengthMin, params.tributaryLengthMax),
      curvature: style.meander * 1.5, wavelength: style.wavelength * 0.5, pull: params.pathPull,
      noise, offset: 51.7 + k * 13.1, bounds,
    });
    // Deux vallons ne se croisent pas : arrêt à l'approche d'un vallon déjà
    // tracé (hors abords de la confluence).
    let cut = path.length;
    for (let i = 0; i < path.length && cut === path.length; i++) {
      if (path[i].s < params.tributarySpacing) continue;
      for (const other of tributaries) {
        if (other.path.some((q) => Math.hypot(q.x - path[i].x, q.y - path[i].y) < params.tributarySpacing)) { cut = i; break; }
      }
    }
    path.length = Math.max(2, cut);
    // Profil : rejoint la vallée à la confluence, s'efface vers le plateau.
    const L = path.at(-1)?.s || 1;
    for (const p of path) {
      const reach = p.s / L;
      p.halfWidth = params.tributaryFloorWidth / 2;
      p.zMouth = junction.z + params.tributaryMouthGradient * p.s;
      p.reach = reach;
    }
    tributaries.push({ index: k, side, junction: junction.index, path });
  }

  // Ceintures de filons : sur un affluent ou sur l'amont de la vallée.
  const lodes = [];
  for (let k = 0; k < style.lodes; k++) {
    const onTributary = tributaries.length > 0 && rng.next() < params.lodeOnTributaryProbability;
    let host, node;
    if (onTributary) {
      host = tributaries[Math.floor(rng.next() * tributaries.length)];
      node = host.path[Math.floor(host.path.length * pick(0.35, 0.8))];
    } else {
      const entry = valley.findIndex((p) => p.x >= 0 && p.y >= 0 && p.x <= length && p.y <= length);
      node = valley[Math.min(valley.length - 1, Math.max(0, entry) + Math.floor(pick(5, 40)))];
    }
    lodes.push({
      index: k,
      host: onTributary ? `tributary:${host.index}` : "valley",
      x: node.x, y: node.y,
      angle: rng.next() * Math.PI,
      length: pick(params.lodeLengthMin, params.lodeLengthMax),
      width: pick(params.lodeWidthMin, params.lodeWidthMax),
      endowment: pick(params.lodeEndowmentMin, params.lodeEndowmentMax),
    });
  }
  const inLode = (lode, xm, ym) => {
    const dx = xm - lode.x, dy = ym - lode.y;
    const a = dx * Math.cos(lode.angle) + dy * Math.sin(lode.angle);
    const b = -dx * Math.sin(lode.angle) + dy * Math.cos(lode.angle);
    return (a / (lode.length / 2)) ** 2 + (b / (lode.width / 2)) ** 2 <= 1;
  };

  for (const path of [oldPath, valley, ...tributaries.map((t) => t.path)]) {
    for (const p of path) { p.cos = Math.cos(p.heading); p.sin = Math.sin(p.heading); }
  }

  // Plateau ondulé : pente régionale lisse dans la direction générale de la
  // vallée. Le fond descend au moins aussi vite (son tracé est plus long que
  // la distance en ligne droite) : le plateau reste au-dessus des fonds.
  const upland = (xm, ym) => {
    const along = (xm - start[0]) * dirX + (ym - start[1]) * dirY;
    return params.baseElevation - params.valleyGradient * along + params.wallHeight *
      (1 + params.uplandVariation * (2 * noise.fbm(xm * 0.004 + 41, ym * 0.004 - 9, 3) - 1));
  };
  for (const t of tributaries) for (const p of t.path) {
    p.plateau = upland(p.x, p.y);
    p.zLow = Math.min(p.plateau, p.zMouth);
  }
  for (const p of valley) p.zLow = p.z;
  for (const p of oldPath) p.zLow = p.z;

  // Surface : union (minimum) des profils de vallée nouvelle, ancienne et des
  // affluents, plafonnée par le plateau.
  const cellInfo = new Array(cellCount);
  const surface = new Float64Array(cellCount);
  const zone = new Uint8Array(cellCount);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cell = y * size + x;
      const xm = (x + 0.5) * cellMeters, ym = (y + 0.5) * cellMeters;
      const top = upland(xm, ym);
      let best = top, kind = HISTORY_ZONE.UPLAND;
      // Nouvelle vallée : fond incliné vers le ruisseau, versants.
      const newProfile = lowestOnPath(valley, xm, ym, (v, d, signed, i) => {
        const offset = creek[i].offset;
        return d <= v.halfWidth ? v.z + params.crossSlope * Math.abs(signed - offset) :
          v.z + params.crossSlope * Math.abs(Math.sign(signed) * v.halfWidth - offset) + params.wallSlope * (d - v.halfWidth);
      }, Infinity, top, params.wallSlope);
      // Rattachement de la cellule au tracé (or, ruisseau, distances) : nœud
      // le plus proche, qui varie régulièrement d'une cellule à l'autre. Le
      // nœud du profil le plus bas peut sauter et strier la bande riche.
      const nv = nearestNode(valley, xm, ym);
      if (newProfile && newProfile.value < best) {
        best = newProfile.value;
        kind = newProfile.distance <= valley[newProfile.index].halfWidth ? HISTORY_ZONE.FLOOR : HISTORY_ZONE.UPLAND;
      }
      // Ancienne vallée (terrasses là où elle reste au-dessus de la nouvelle).
      const oldProfile = lowestOnPath(oldPath, xm, ym, (o, d) => d <= o.halfWidth ? o.z + params.terraceSlope * d :
        o.z + params.terraceSlope * o.halfWidth + params.wallSlope * (d - o.halfWidth), params.oldFloorWidth * 3,
        best, params.wallSlope);
      // Emprise de l'ancien fond (nœud le plus proche à moins d'une
      // demi-largeur) : sert aux terrasses et à la répartition de l'or ancien,
      // y compris là où l'incision l'a repris.
      const near = nearestNode(oldPath, xm, ym);
      const no = near.distance <= oldPath[near.index].halfWidth ? near : null;
      if (oldProfile && oldProfile.value < best - 1e-9) {
        best = oldProfile.value;
        kind = no ? HISTORY_ZONE.TERRACE : HISTORY_ZONE.UPLAND;
      }
      // Affluents.
      let tribRef = null;
      for (const t of tributaries) {
        const nt = lowestOnPath(t.path, xm, ym, (p, d) => {
          const fade = 1 - Math.pow(p.reach, params.tributaryConcavity);
          const base = Math.min(p.plateau, p.plateau - (p.plateau - p.zMouth) * fade);
          return d <= p.halfWidth ? base + params.crossSlope * d :
            base + params.crossSlope * p.halfWidth + params.wallSlope * (d - p.halfWidth);
        }, 400, best, params.wallSlope);
        if (nt && nt.value < best - 1e-9) {
          best = nt.value;
          kind = nt.distance <= t.path[nt.index].halfWidth ? HISTORY_ZONE.TRIBUTARY : HISTORY_ZONE.UPLAND;
          // Rattachement au nœud le plus proche (comme la vallée).
          tribRef = { tributary: t, ...nearestNode(t.path, xm, ym) };
        }
      }
      // Lit du ruisseau actuel, légèrement creusé (l'écoulement le suit).
      if (kind === HISTORY_ZONE.FLOOR) {
        // Lit cohérent avec le profil retenu (même nœud que l'inclinaison du fond).
        const dc = newProfile.signed - creek[newProfile.index].offset;
        best -= params.creekDepth * Math.exp(-((dc / params.creekHalfWidth) ** 2));
      }
      surface[cell] = best;
      zone[cell] = kind;
      cellInfo[cell] = { nv, no, tribRef, xm, ym };
    }
  }

  // Transport de l'or. Piégeage par nœud : plus fort où la pente est faible,
  // dans les courbes et à l'aval des confluences.
  const trapAt = (gradient, kappa, confluence) => Math.min(params.trapMax,
    params.trapBase * (params.valleyGradient / Math.max(gradient, 1e-4)) ** params.trapSlopeExponent *
    (1 + params.trapCurvature * Math.min(1, Math.abs(kappa) * params.curvatureRadius)) * (1 + confluence));
  const supplyFor = (path, fraction) => {
    const supply = new Float64Array(path.length);
    for (const lode of lodes) {
      const crossing = [];
      for (let i = 0; i < path.length; i++) if (inLode(lode, path[i].x, path[i].y)) crossing.push(i);
      if (crossing.length === 0) continue;
      for (const i of crossing) supply[i] += lode.endowment * fraction / crossing.length;
    }
    return supply;
  };
  const budget = { supplied: 0, exported: 0, outsideMap: 0 };
  // Étape 1 — ancienne vallée. Elle drainait les mêmes filons : ceux de la
  // vallée (à portée de la migration latérale) et, par les anciens affluents,
  // ceux des affluents, livrés à la confluence.
  const oldSupply = new Float64Array(oldPath.length);
  for (const lode of lodes) {
    const amount = lode.endowment * params.oldReleaseFraction;
    if (lode.host === "valley") {
      const reach = style.migration + lode.width / 2;
      const crossing = [];
      for (let i = 0; i < oldPath.length; i++) if (Math.hypot(oldPath[i].x - lode.x, oldPath[i].y - lode.y) <= Math.max(reach, lode.length / 2)) crossing.push(i);
      if (crossing.length === 0) continue;
      for (const i of crossing) oldSupply[i] += amount / crossing.length;
    } else {
      const t = tributaries[Number(lode.host.split(":")[1])];
      oldSupply[t.junction] += amount;
    }
  }
  budget.supplied += oldSupply.reduce((a, b) => a + b, 0);
  const oldTrap = oldPath.map((p) => trapAt(p.gradient, p.kappa, 0));
  const oldGold = transportGold(oldSupply, oldTrap);
  budget.exported += oldGold.exit;
  // Étape 2 — l'incision reprend l'or ancien. L'or ancien était réparti sur
  // toute la largeur de l'ancien fond ; les terrasses gardent la part qui
  // tombe sur elles, le reste est repris par la nouvelle vallée (même nœud).
  const oldWidthOf = (p) => p.halfWidth * params.oldPaySpread;
  const oldAll = new Float64Array(oldPath.length), oldTerrace = new Float64Array(oldPath.length);
  for (let cell = 0; cell < cellCount; cell++) {
    const no = cellInfo[cell].no;
    if (!no) continue;
    const w = Math.exp(-((no.signed / oldWidthOf(oldPath[no.index])) ** 2));
    oldAll[no.index] += w;
    if (zone[cell] === HISTORY_ZONE.TERRACE) oldTerrace[no.index] += w;
  }
  const reworked = new Float64Array(valley.length);
  const keptOld = new Float64Array(oldPath.length);
  for (let i = 0; i < oldPath.length; i++) {
    const kept = oldAll[i] > 0 ? oldGold.deposit[i] * oldTerrace[i] / oldAll[i] : 0;
    keptOld[i] = kept;
    reworked[i] += oldGold.deposit[i] - kept;
  }
  // Étape 3 — affluents puis vallée, avec les apports aux confluences.
  const valleySupply = supplyFor(valley, params.newReleaseFraction);
  budget.supplied += valleySupply.reduce((a, b) => a + b, 0);
  for (let i = 0; i < valley.length; i++) valleySupply[i] += reworked[i];
  const confluence = new Float64Array(valley.length);
  const tribGold = [];
  for (const t of tributaries) {
    const supply = supplyFor(t.path, params.newReleaseFraction);
    budget.supplied += supply.reduce((a, b) => a + b, 0);
    // Le vallon va de la confluence vers l'amont : transport de l'amont (fin).
    const reversed = Array.from(supply).reverse();
    const trap = t.path.map((p, i) => trapAt(params.tributaryGradientRef * (0.5 + p.reach), 0, 0)).reverse();
    const result = transportGold(reversed, trap);
    const deposit = Array.from(result.deposit).reverse();
    tribGold.push(deposit);
    valleySupply[t.junction] += result.exit;
    for (let i = t.junction; i < valley.length && valley[i].s - valley[t.junction].s <= params.confluenceReach; i++) {
      confluence[i] = Math.max(confluence[i], params.confluenceBoost * (1 - (valley[i].s - valley[t.junction].s) / params.confluenceReach));
    }
  }
  // Rugosité du lit rocheux (seuils, fissures) : poches riches et tronçons
  // pauvres le long de la vallée.
  const roughness = (p) => Math.exp(params.trapRoughness * (2 * noise.fbm(p.s / params.roughnessWavelength + 201.3, 6.6, 2) - 1));
  const valleyTrap = valley.map((p, i) => Math.min(params.trapMax, trapAt(p.gradient, p.kappa, confluence[i]) * roughness(p)));
  const valleyGold = transportGold(valleySupply, valleyTrap);
  const goldEntry = valleySupply.findIndex((value) => value > 0);
  budget.exported += valleyGold.exit;

  // Répartition des dépôts de chaque nœud sur les cellules qui s'y rattachent
  // (bande riche décalée vers l'intérieur des courbes).
  const cellGold = new Float64Array(cellCount);
  const spread = (path, deposits, cells, halfWidthOf, shiftOf) => {
    const weights = new Float64Array(path.length);
    const cellWeight = new Float64Array(cells.length);
    cells.forEach(({ cell, ref }, k) => {
      const p = path[ref.index];
      const w = Math.exp(-(((ref.signed - shiftOf(p)) / halfWidthOf(p)) ** 2));
      cellWeight[k] = w;
      weights[ref.index] += w;
    });
    cells.forEach(({ cell, ref }, k) => {
      if (weights[ref.index] > 0) cellGold[cell] += deposits[ref.index] * cellWeight[k] / weights[ref.index];
    });
    let lost = 0;
    for (let i = 0; i < path.length; i++) if (!(weights[i] > 0)) lost += deposits[i];
    return lost;
  };
  const floorCells = [], terraceCells = [];
  const tribCells = tributaries.map(() => []);
  for (let cell = 0; cell < cellCount; cell++) {
    const info = cellInfo[cell];
    if (zone[cell] === HISTORY_ZONE.FLOOR) floorCells.push({ cell, ref: info.nv });
    else if (zone[cell] === HISTORY_ZONE.TERRACE && info.no) terraceCells.push({ cell, ref: info.no });
    else if (zone[cell] === HISTORY_ZONE.TRIBUTARY && info.tribRef) tribCells[info.tribRef.tributary.index].push({ cell, ref: info.tribRef });
  }
  const insideShift = (p) => Math.sign(p.kappa) * Math.min(p.halfWidth * 0.6, Math.abs(p.kappa) * params.curvatureRadius * p.halfWidth);
  budget.outsideMap += spread(valley, valleyGold.deposit, floorCells, (p) => Math.max(params.payHalfWidthMin, p.halfWidth * params.payWidthFraction), insideShift);
  budget.outsideMap += spread(oldPath, keptOld, terraceCells, oldWidthOf, () => 0);
  tributaries.forEach((t, k) => {
    budget.outsideMap += spread(t.path, tribGold[k], tribCells[k], (p) => p.halfWidth * 0.7, () => 0);
  });
  // Or ancien des nœuds hors terrasse déjà repris ; or des nœuds terrasse
  // sans cellule (hors carte) compté dans `outsideMap` par `spread`.

  // Étape 4 — anciens travaux : points riches et peu profonds, en partie vidés.
  const workings = [];
  const coverOf = (cell) => (zone[cell] === HISTORY_ZONE.TERRACE ? params.terraceCover : params.muckEdge);
  const candidates = [];
  for (let cell = 0; cell < cellCount; cell++) {
    if (cellGold[cell] > 0 && zone[cell] !== HISTORY_ZONE.UPLAND) candidates.push(cell);
  }
  candidates.sort((a, b) => cellGold[b] / (1 + coverOf(b)) - cellGold[a] / (1 + coverOf(a)) || a - b);
  const taken = new Set();
  let removedByPioneers = 0;
  for (const cell of candidates) {
    if (workings.length >= params.workingsMax) break;
    if (rng.next() > params.workingsChance) continue;
    const x = cell % size, y = (cell - x) / size;
    let near = false;
    for (const w of workings) if (Math.hypot(w.x - x, w.y - y) * cellMeters < params.workingsSpacing) near = true;
    if (near || taken.has(cell)) continue;
    workings.push({ cell, x, y, kind: zone[cell] === HISTORY_ZONE.TERRACE ? "galerie" : "puits" });
    taken.add(cell);
    removedByPioneers += cellGold[cell] * params.workingsDepletion;
    cellGold[cell] *= 1 - params.workingsDepletion;
  }

  // Couches : épaisseurs selon la zone et l'étape ; or du nœud réparti entre
  // gravier de base, roche altérée et gravier supérieur.
  const fields = Object.fromEntries(VALLEY_LAYERS.map((layer) => [layer.key, new Float32Array(cellCount)]));
  const goldFine = Object.fromEntries(VALLEY_LAYERS.map((layer) => [layer.key, new Float64Array(cellCount)]));
  const goldCoarse = Object.fromEntries(VALLEY_LAYERS.map((layer) => [layer.key, new Float64Array(cellCount)]));
  const bedrockTop = new Float32Array(cellCount);
  const fillThickness = new Float32Array(cellCount);
  const quartz = new Uint8Array(cellCount);
  let goldTotal = 0, fillCells = 0, fillVolume = 0;
  for (let cell = 0; cell < cellCount; cell++) {
    const { nv, no, tribRef, xm, ym } = cellInfo[cell];
    const texture = noise.fbm(xm * 0.03, ym * 0.03, 3);
    const vary = (value, amount) => value * (1 + amount * (2 * texture - 1));
    const values = { weathered: vary(params.weatheredSlope, 0.35), basalGravel: 0, gravel: 0, colluvium: 0, muck: 0, organic: 0 };
    if (zone[cell] === HISTORY_ZONE.FLOOR) {
      const v = valley[nv.index];
      const open = 1 - v.gorge;
      const edge = Math.min(1, Math.abs(nv.signed) / Math.max(v.halfWidth, 1e-9));
      const gravel = vary((params.gravelGorge + (params.gravelOpen - params.gravelGorge) * open) * (1 - 0.4 * edge), 0.2);
      values.basalGravel = Math.min(params.payThickness, gravel * 0.5);
      values.gravel = gravel - values.basalGravel;
      const cover = vary((params.muckGorge + (params.muckAxis - params.muckGorge) * open) +
        (params.muckEdge - params.muckAxis) * open * edge ** 1.5, 0.25);
      values.organic = Math.min(cover, params.organicTop);
      values.muck = cover - values.organic;
      values.weathered = vary(params.weatheredFloor, 0.35);
    } else if (zone[cell] === HISTORY_ZONE.TRIBUTARY) {
      const gravel = vary(params.tributaryGravel, 0.3);
      values.basalGravel = Math.min(params.payThickness, gravel * 0.5);
      values.gravel = gravel - values.basalGravel;
      const cover = vary(params.tributaryMuck, 0.3);
      values.organic = Math.min(cover, params.organicTop);
      values.muck = cover - values.organic;
      values.weathered = vary(params.weatheredFloor, 0.35);
    } else if (zone[cell] === HISTORY_ZONE.TERRACE) {
      const o = oldPath[no.index];
      const axis = 1 - Math.min(1, no.distance / Math.max(o.halfWidth, 1e-9));
      const gravel = vary(params.terraceGravelEdge + (params.terraceGravel - params.terraceGravelEdge) * axis, 0.3);
      values.basalGravel = Math.min(params.payThickness, gravel * 0.4);
      values.gravel = gravel - values.basalGravel;
      values.colluvium = vary(params.terraceCover, 0.4);
      values.weathered = vary(params.weatheredFloor, 0.35);
    } else {
      values.colluvium = vary(params.colluviumMin + (params.colluviumMax - params.colluviumMin) * texture, 0.15);
    }
    // Affleurements de quartz : roche des filons à nu ou presque, hors fonds.
    for (const lode of lodes) {
      if (zone[cell] === HISTORY_ZONE.UPLAND && inLode(lode, xm, ym)) {
        quartz[cell] = 1;
        values.colluvium = Math.min(values.colluvium, params.quartzCover);
      }
    }
    let total = 0;
    for (const layer of VALLEY_LAYERS) {
      const value = values[layer.key] > TOLERANCE.thickness ? values[layer.key] : 0;
      fields[layer.key][cell] = value;
      total += fields[layer.key][cell];
    }
    const mass = cellGold[cell];
    if (mass > 0) {
      const shares = fields.basalGravel[cell] > 0 ?
        { basalGravel: params.goldShareBasal, weathered: params.goldShareBedrock, gravel: 1 - params.goldShareBasal - params.goldShareBedrock } :
        { weathered: 1 };
      if (shares.gravel !== undefined && !(fields.gravel[cell] > 0)) { shares.basalGravel += shares.gravel; delete shares.gravel; }
      if (!(fields.weathered[cell] > 0)) { const w = shares.weathered; delete shares.weathered; shares.basalGravel = (shares.basalGravel ?? 0) + w; }
      for (const [key, share] of Object.entries(shares)) {
        const m = mass * share;
        const coarse = m * (params.coarseFraction[key] ?? 0.5);
        goldCoarse[key][cell] = coarse;
        goldFine[key][cell] = m - coarse;
        goldTotal += m;
      }
    }
    bedrockTop[cell] = surface[cell] - total;
    fillThickness[cell] = total;
    if (fields.basalGravel[cell] + fields.gravel[cell] > 0) {
      fillCells++;
      fillVolume += total * cellArea;
    }
  }

  const inMapPoints = (path) => path.filter((p) => p.x >= -8 && p.y >= -8 && p.x <= length + 8 && p.y <= length + 8)
    .map((p) => [p.x, p.y]);
  const channels = [
    { kind: "main", points: inMapPoints(creek) },
    ...tributaries.map((t) => ({ kind: "tributary", index: t.index, points: inMapPoints(t.path) })),
  ];

  return {
    seed: String(seed), size, cellMeters, cellArea, generator: 4, params,
    bedrockTop, surface, layers: fields, layerStage: LAYER_STAGE,
    gold: {
      fine: goldFine, coarse: goldCoarse, total: goldTotal,
      budget: { ...budget, deposited: goldTotal, removedByPioneers },
    },
    zone, tributaries: tributaries.map((t) => ({ index: t.index, side: t.side, junction: t.junction, length: t.path.at(-1).s })),
    channels, fillThickness, fillCells, fillVolume,
    valleyDistance: Float32Array.from(cellInfo, (info, cell) => Math.abs(info.nv.signed) / Math.max(valley[info.nv.index].halfWidth, 1e-9)),
    valleyNode: Int32Array.from(cellInfo, (info) => info.nv.index),
    // Côté de la cellule par rapport à l'axe (positif à gauche du sens
    // d'écoulement), pour reconnaître l'intérieur des courbes (GRM-UI-04).
    valleySigned: Float32Array.from(cellInfo, (info) => info.nv.signed),
    features: {
      style,
      lodes: lodes.map(({ index, host, x, y, length: l, width }) => ({ index, host, x, y, length: l, width })),
      quartz,
      workings,
      gorges: gorgeCenters,
      goldEntry,
      step: params.step,
      valleyKappa: Float32Array.from(valley, (p) => p.kappa),
      valleyGorge: Float32Array.from(valley, (p) => p.gorge),
      junctions: tributaries.map((t) => t.junction),
      gorgeLength: params.gorgeLength,
      oldChannel: inMapPoints(oldPath),
      valleyAxis: inMapPoints(valley),
    },
  };
}

function validateHistoryOptions(params) {
  for (const [key, value] of Object.entries(HISTORY_TERRAIN_DEFAULTS)) {
    if (typeof value !== "number") continue;
    if (!Number.isFinite(params[key])) throw new RangeError(`${key} doit être un nombre fini`);
  }
  for (const key of ["step", "floorWidthMin", "floorWidthMax", "oldFloorWidth", "gorgeWidth", "wallSlope",
    "wallHeight", "tributaryFloorWidth", "creekHalfWidth", "payHalfWidthMin", "curvatureRadius",
    "meanderWavelengthMin", "migrationWavelength", "gorgeLength", "confluenceReach"]) {
    if (!(params[key] > 0)) throw new RangeError(`${key} doit être > 0`);
  }
  for (const key of ["barrenProbability", "lodeOnTributaryProbability", "oldReleaseFraction",
    "newReleaseFraction", "trapMax", "workingsDepletion", "workingsChance", "goldShareBasal", "goldShareBedrock"]) {
    if (!(params[key] >= 0 && params[key] <= 1)) throw new RangeError(`${key} doit être dans [0, 1]`);
  }
  if (params.goldShareBasal + params.goldShareBedrock > 1) throw new RangeError("parts d'or > 1");
  if (!params.coarseFraction || typeof params.coarseFraction !== "object") {
    throw new RangeError("coarseFraction doit être un objet");
  }
}
