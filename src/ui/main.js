import { generateWorld } from "../pipeline.js";
import { buildLayerCanvases, LAYERS, LEGENDS } from "./layers.js";
import { MapView } from "./mapView.js";
import { renderColumn } from "./columnView.js";
import { formatMass, formatGrade, formatThickness } from "./format.js";

const state = { world: null, canvases: null, layer: "relief", sel: null };
const canvas = document.getElementById("map");
const chipsEl = document.getElementById("chips");
const statusEl = document.getElementById("status");
const inspector = document.getElementById("inspector");
const colContent = document.getElementById("col-content");
const view = new MapView(canvas, { onSelect: onSelectCell });

function onSelectCell(x, y) {
  state.sel = { x, y };
  view.setSelection(x, y);
  inspector.hidden = false;
  colContent.innerHTML = "";
  renderColumn(colContent, state.world, x, y);
  updateStatus();
}

function updateStatus() {
  const L = LAYERS.find((l) => l.id === state.layer);
  let txt = `${L.label} — ${LEGENDS[state.layer]}`;
  if (state.sel) {
    const { x, y } = state.sel;
    const c = state.world.columns;
    const i = y * state.world.size + x;
    txt += `  ||  Cellule (${x} ; ${y}) : alt ${formatThickness(c.surface[i])} · roche mère ${formatThickness(c.surface[i] - c.bedrockTop[i])} · or paquet L2+L3 ${formatGrade(c.payGrade[i])}`;
  }
  statusEl.textContent = txt;
}

function buildChips() {
  chipsEl.innerHTML = "";
  for (const L of LAYERS) {
    const b = document.createElement("button");
    b.textContent = L.label;
    b.className = "chip" + (L.id === state.layer ? " active" : "");
    b.onclick = () => {
      state.layer = L.id;
      view.setLayer(state.canvases[L.id]);
      for (const c of chipsEl.children) c.classList.toggle("active", c === b);
      updateStatus();
      view.requestDraw();
    };
    chipsEl.appendChild(b);
  }
}

function regenerate() {
  const seed = document.getElementById("seed").value.trim() || "yukon-1901";
  const t0 = performance.now();
  state.world = generateWorld({ seed });
  const dt = (performance.now() - t0).toFixed(0);
  state.canvases = buildLayerCanvases(state.world);
  view.N = state.world.size;
  view.setLayer(state.canvases[state.layer]);
  state.sel = null;
  view.setSelection(null);
  inspector.hidden = true;
  buildChips();
  updateStatus();
  updateAuditStats(dt);
}

function updateAuditStats(genMs) {
  const g = state.world.ledger.gold;
  document.getElementById("audit-stats").textContent =
    `Génération ${genMs} ms · or libéré ${formatMass(g.released)} · déposé ${formatMass(g.deposited)} · en transit ${formatMass(g.inTransit)} · recyclé (transferts internes) ${formatMass(g.reworked)}`;
}

document.getElementById("regen").onclick = regenerate;
document.getElementById("audit").onclick = () => {
  const snap = state.world.ledger.snapshot();
  snap.goldSummary = state.world.ledger.gold;
  const blob = new Blob([JSON.stringify(snap, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `grm-audit-${state.world.seed}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
};
document.getElementById("close-inspector").onclick = () => {
  inspector.hidden = true;
  state.sel = null;
  view.setSelection(null);
  updateStatus();
};
document.getElementById("seed").addEventListener("keydown", (e) => {
  if (e.key === "Enter") regenerate();
});

buildChips();
regenerate();
