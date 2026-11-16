// GRM-UI-04 (D-33) — ce qu'un prospecteur voit sur une parcelle : relief,
// position dans la vallée, indices de surface. Ne donne aucune teneur : ce
// sont des observations qualitatives, calculées à partir du terrain généré
// (générateur 4, `terrain.features`). Sans terrain détaillé : aucune ligne.

const ZONE = Object.freeze({ UPLAND: 0, FLOOR: 1, TRIBUTARY: 2, TERRACE: 3 });
const FILL = 8; // PROCESS.FILL (GRM-GEO-05)
const QUARTZ_RADIUS = 160;
const WORKINGS_RADIUS = 40;
const CONFLUENCE_RADIUS = 120;
const GORGE_EXIT = 220;
const BEND_CURVATURE = 1 / 180;

function roundTo(value, step) {
  return Math.max(step, Math.round(value / step) * step);
}

export function hasLandscape(terrain) {
  return Boolean(terrain?.features?.valleyKappa && terrain.zone && terrain.valleyNode);
}

// GRM-GEO-05 : traces de l'exploitation sur la parcelle (relief courant).
function workedGround(terrain, cell, geology) {
  if (!geology) return [];
  const lines = [];
  const column = geology.getColumn(cell);
  let top = null;
  for (let index = column.strata.length - 1; index >= 0; index--) {
    if (column.strata[index].thickness > 1e-9) { top = column.strata[index]; break; }
  }
  if (top?.process === FILL) lines.push("Remblai : déblais d'exploitation déversés ici.");
  const pit = terrain.surface[cell] - geology.surface[cell];
  if (pit > 0.5) {
    const depth = String(Math.round(pit * 10) / 10).replace(".", ",");
    lines.push(`Fosse d'exploitation : ${depth} m sous le terrain naturel.`);
  }
  return lines;
}

export function describeLandscape(terrain, cell, geology = null) {
  if (!hasLandscape(terrain)) return terrain?.surface ? workedGround(terrain, cell, geology) : [];
  const { size, cellMeters, zone, features } = terrain;
  const x = cell % size, y = (cell - x) / size;
  const lines = [];
  const node = terrain.valleyNode[cell];
  const s = node * features.step;

  if (zone[cell] === ZONE.FLOOR) {
    lines.push("Fond plat de la vallée principale.");
    const half = features.gorgeLength / 2;
    const inGorge = features.valleyGorge[node] > 0.5;
    const exit = features.gorges.some((center) => s > center + half * 0.5 && s - (center + half) < GORGE_EXIT);
    if (inGorge) lines.push("Gorge : la vallée se resserre, le courant y est fort.");
    else if (exit) lines.push("Sortie de gorge : la vallée s'élargit et la pente diminue.");
    const kappa = features.valleyKappa[node];
    const side = terrain.valleySigned[cell];
    if (Math.abs(kappa) > BEND_CURVATURE) {
      lines.push(Math.sign(kappa) === Math.sign(side) ?
        "Intérieur d'une courbe de la vallée." : "Extérieur d'une courbe de la vallée.");
    }
    let nearest = Infinity;
    for (const junction of features.junctions) {
      const distance = Math.abs(junction - node) * features.step;
      if (distance < nearest) nearest = distance;
    }
    if (nearest <= CONFLUENCE_RADIUS) {
      lines.push(`Confluence d'un affluent à environ ${roundTo(nearest, 10)} m.`);
    }
  } else if (zone[cell] === ZONE.TERRACE) {
    lines.push("Replat perché au-dessus de la vallée : ancienne terrasse.");
  } else if (zone[cell] === ZONE.TRIBUTARY) {
    lines.push("Fond d'un vallon latéral.");
  } else {
    lines.push("Versant ou plateau boisé.");
  }

  // Quartz : sur la parcelle ou fragments visibles dans les environs.
  if (features.quartz[cell]) {
    lines.push("Affleurement de quartz sur la parcelle.");
  } else {
    const radius = Math.ceil(QUARTZ_RADIUS / cellMeters);
    let best = Infinity;
    for (let dy = -radius; dy <= radius; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= size) continue;
      for (let dx = -radius; dx <= radius; dx++) {
        const xx = x + dx;
        if (xx < 0 || xx >= size || !features.quartz[yy * size + xx]) continue;
        const d = Math.hypot(dx, dy) * cellMeters;
        if (d < best) best = d;
      }
    }
    if (best <= QUARTZ_RADIUS) lines.push(`Fragments de quartz dans les environs (≈ ${roundTo(best, 10)} m).`);
  }

  // Anciens travaux.
  let working = Infinity, onCell = false;
  for (const w of features.workings) {
    if (w.cell === cell) onCell = true;
    const d = Math.hypot(w.x - x, w.y - y) * cellMeters;
    if (d < working) working = d;
  }
  if (onCell) lines.push("Ancien puits sur la parcelle : terrain déjà fouillé par des pionniers.");
  else if (working <= WORKINGS_RADIUS) lines.push(`Déblais d'anciens travaux à environ ${roundTo(working, 5)} m.`);
  return [...workedGround(terrain, cell, geology), ...lines];
}
