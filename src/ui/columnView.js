import { getColumn } from "../geo/columns.js";
import { LITHO_COLORS } from "./layers.js";
import { formatMass, formatGrade, formatVolume, formatThickness } from "./format.js";

export function renderColumn(el, world, x, y) {
  const N = world.size;
  const i = y * N + x;
  const c = world.columns;
  const col = getColumn(c, i);
  const depthRock = c.surface[i] - c.bedrockTop[i];
  const payVolume = c.payThickness[i] * c.cellArea;
  const uplandNote = c.inValley[i] ? "" : " (normalisée sur 1,0 m)";

  const header = document.createElement("div");
  header.className = "col-header";
  header.innerHTML =
    `<b>Cellule (${x} ; ${y})</b> — ${world.params.cellMeters} m × ${world.params.cellMeters} m<br>` +
    `Altitude sol : ${formatThickness(c.surface[i])} · Roche mère à ${formatThickness(depthRock)}<br>` +
    `Paquet aurifère L2+L3 : ${formatThickness(c.payThickness[i])} · volume ${formatVolume(payVolume)} · ` +
    `teneur paquet ${formatGrade(c.payGrade[i])}${uplandNote}`;
  el.appendChild(header);

  const rows = document.createElement("div");
  rows.className = "col-rows";
  const maxT = Math.max(
    0.5,
    ...col.filter((l) => l.layer > 0).map((l) => l.thickness || 0)
  );
  for (let l = 4; l >= 0; l--) {
    const layer = col[l];
    const row = document.createElement("div");
    row.className = "col-row";
    const sw = document.createElement("div");
    sw.className = "swatch";
    sw.style.background = LITHO_COLORS[layer.litho.id] || "#888";
    row.appendChild(sw);

    const body = document.createElement("div");
    body.className = "col-body";
    const bar = document.createElement("div");
    bar.className = "bar";
    bar.style.background = LITHO_COLORS[layer.litho.id] || "#888";
    bar.style.width = layer.thickness == null
      ? "100%"
      : Math.max(4, (layer.thickness / maxT) * 100) + "%";
    body.appendChild(bar);

    let info = `<b>${layer.litho.name}</b>`;
    if (layer.thickness == null) {
      info += ` — toit à ${formatThickness(depthRock)} · teneur du halo : ${formatGrade(layer.grade)}` +
        ` (par m³ de roche, informationnelle)`;
    } else {
      const volume = layer.thickness * c.cellArea;
      info += ` — ${formatThickness(layer.thickness)} · volume ${formatVolume(volume)}`;
      if (layer.goldMass > 0) {
        info += ` · teneur couche ${formatGrade(layer.grade)} · ${formatMass(layer.goldMass)} d'or`;
      } else {
        info += ` · stérile`;
      }
      info += `<br><span class="props">Granulo : ${layer.clast} · Tri : ${layer.sorting} · Porosité : ${(layer.porosity * 100).toFixed(0)} %</span>`;
      info += `<br><span class="props">${layer.composition}</span>`;
    }
    body.insertAdjacentHTML("beforeend", info);
    row.appendChild(body);
    rows.appendChild(row);
  }
  el.appendChild(rows);

  const g = world.ledger.gold;
  const foot = document.createElement("div");
  foot.className = "col-foot";
  foot.innerHTML =
    `Or déposé : ${formatMass(g.deposited)} · en transit : ${formatMass(g.inTransit)} · ` +
    `libéré : ${formatMass(g.released)} · recyclé (transferts internes) : ${formatMass(g.reworked)}`;
  el.appendChild(foot);
}
