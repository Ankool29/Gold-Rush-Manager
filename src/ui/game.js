import { runV2Simulation, createCheckpointContext } from "../v2/index.js";
import { ExtractionSession } from "../game/index.js";
import { MapView } from "./mapView.js?v=02f3";
import { buildTerrainCanvas, publicCellView } from "./v2Layers.js?v=02f3";
import { formatMass, formatThickness, formatVolume, frNumber } from "./format.js";

const WORLD_SIZE = 20;
const CELL_METERS = 4;
const VOLUMES = [0.1, 0.5, 1.0];

const state = {
  session: null,
  selected: null,
  volume: 0.5,
  busy: false,
  extractedCells: new Set(),
};
let commandCounter = 0;

const canvas = document.getElementById("game-map");
const seedInput = document.getElementById("seed");
const generateButton = document.getElementById("generate");
const saveButton = document.getElementById("save");
const loadButton = document.getElementById("load");
const loadFile = document.getElementById("load-file");
const extractButton = document.getElementById("extract");
const statusEl = document.getElementById("status");
const cellInfo = document.getElementById("cell-info");
const volumesEl = document.getElementById("volumes");
const inventoryEl = document.getElementById("inventory");
const lotsEl = document.getElementById("lots");
const view = new MapView(canvas, { onSelect: selectCell, maxScale: 256 });
const mapShell = document.querySelector(".map-shell");
let observedWidth = 0, observedHeight = 0;
if ("ResizeObserver" in window) {
  const observer = new ResizeObserver((entries) => {
    const rect = entries[0].contentRect;
    if (Math.abs(rect.width - observedWidth) < 1 && Math.abs(rect.height - observedHeight) < 1) return;
    observedWidth = rect.width;
    observedHeight = rect.height;
    if (state.session && !state.busy) view.fitWidth();
  });
  observer.observe(mapShell);
}

function setStatus(message, error = false) {
  statusEl.textContent = message;
  statusEl.classList.toggle("error", error);
}

function setBusy(busy) {
  state.busy = busy;
  generateButton.disabled = busy;
  saveButton.disabled = busy || !state.session;
  loadButton.disabled = busy;
  extractButton.disabled = busy || !state.selected;
}

function commandId() {
  commandCounter++;
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid ?? `cmd-${Date.now().toString(36)}-${commandCounter}`;
}

function displayVolume(value) {
  if (!Number.isFinite(value)) return "—";
  if (value > 0 && value < 0.01) return frNumber(value, 4) + " m³";
  return formatVolume(value);
}

function buildVolumeButtons(info = null) {
  volumesEl.innerHTML = "";
  const entries = VOLUMES.map((volume) => ({ volume, label: formatVolume(volume), max: false }));
  if (info && info.availableVolume > 0 &&
      !VOLUMES.some((volume) => volume === info.availableVolume)) {
    entries.push({ volume: info.availableVolume, label: `Max ${displayVolume(info.availableVolume)}`, max: true });
  }
  for (const entry of entries) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "volume" +
      (entry.volume === state.volume ? " active" : "") +
      (entry.max ? " max" : "");
    button.textContent = entry.label;
    button.addEventListener("click", () => {
      state.volume = entry.volume;
      for (const child of volumesEl.children) child.classList.toggle("active", child === button);
      renderCellInfo();
    });
    volumesEl.appendChild(button);
  }
}

function selectCell(x, y) {
  if (!state.session) return;
  const size = state.session.context.state.geology.size;
  if (x < 0 || y < 0 || x >= size || y >= size) return;
  state.selected = { x, y, cell: y * size + x };
  view.setSelection(x, y);
  renderCellInfo();
  extractButton.disabled = state.busy;
}

function renderCellInfo() {
  if (!state.selected || !state.session) {
    cellInfo.textContent = "Touchez une cellule pour inspecter le terrain.";
    return;
  }
  const info = publicCellView(state.session, state.selected.cell);
  let detail =
    `<b>Cellule (${info.x} ; ${info.y})</b><br>` +
    `Altitude : ${formatThickness(info.surface)} · roche mère : ${formatThickness(info.bedrockTop)}<br>` +
    `Alluvions : ${formatThickness(info.alluvialThickness)} · ` +
    `volume disponible : ${displayVolume(info.availableVolume)}`;
  if (!info.hasMaterial) {
    detail += `<br><span class="warning">Terrain épuisé : roche mère affleurante.</span>`;
  } else if (state.volume > info.availableVolume) {
    detail += `<br><span class="warning">Volume demandé supérieur au disponible. Utilisez « Max ».</span>`;
  }
  cellInfo.innerHTML = detail;
  buildVolumeButtons(info);
}

function updateInventory() {
  if (!state.session) {
    inventoryEl.textContent = "Aucune session.";
    lotsEl.textContent = "";
    return;
  }
  const totals = state.session.getPublicInventory();
  inventoryEl.innerHTML =
    `<div><span>Gravier extrait</span><b>${formatVolume(totals.bulkVolume)}</b></div>` +
    `<div><span>Volume solide</span><b>${formatVolume(totals.solidVolume)}</b></div>` +
    `<div><span>Masse matérielle</span><b>${formatMass(totals.mass * 1000)}</b></div>`;
  const lots = state.session.getPublicLots();
  if (!lots.length) {
    lotsEl.textContent = "Aucun lot extrait.";
    return;
  }
  const last = lots.slice(-5).reverse();
  lotsEl.innerHTML = last.map((lot) =>
    `<div class="lot"><b>${lot.id}</b><span>Cellule ${lot.provenance.cell} · ${displayVolume(lot.bulkVolume)}</span></div>`
  ).join("");
}

function rebuildMap({ recenter = false } = {}) {
  if (!state.session) return;
  const geology = state.session.context.state.geology;
  const layer = buildTerrainCanvas(geology, { extractedCells: state.extractedCells });
  view.N = geology.size;
  view.setLayer(layer);
  if (recenter) {
    view.fitWidth();
    requestAnimationFrame(() => {
      if (state.session) view.fitWidth();
    });
  }
  if (state.selected) view.setSelection(state.selected.x, state.selected.y);
}

async function generate(seed) {
  if (state.busy) return;
  setBusy(true);
  setStatus("Génération du monde V2…");
  await new Promise((resolve) => setTimeout(resolve, 20));
  try {
    const result = runV2Simulation({
      seed,
      size: WORLD_SIZE,
      cellMeters: CELL_METERS,
      periods: 1,
      validateEachPeriod: false,
    });
    const context = createCheckpointContext(
      { ...result, sediment: result.erosion.sediment },
      { phase: "afterM3", period: result.geology.currentPeriod }
    );
    state.session = new ExtractionSession({ context, seed });
    state.selected = null;
    state.extractedCells = new Set();
    view.setSelection(null);
    rebuildMap({ recenter: true });
    renderCellInfo();
    updateInventory();
    setStatus(`Monde V2 prêt — ${result.size} × ${result.size} cellules.`);
  } catch (error) {
    setStatus(`Erreur de génération : ${error.message}`, true);
  } finally {
    setBusy(false);
  }
}

async function extract() {
  if (state.busy || !state.selected || !state.session) return;
  const geology = state.session.context.state.geology;
  const cell = state.selected.cell;
  const info = publicCellView(state.session, cell);
  if (!info.hasMaterial || info.availableVolume <= 0) {
    setStatus("Terrain épuisé : aucun matériau extractible dans cette cellule.", true);
    return;
  }
  if (state.volume > info.availableVolume) {
    setStatus(`Volume demandé supérieur au disponible (${displayVolume(info.availableVolume)}).`, true);
    renderCellInfo();
    return;
  }
  const volume = state.volume;
  const id = commandId();
  setBusy(true);
  setStatus("Extraction en cours…");
  try {
    const result = await state.session.extract({
      commandId: id,
      cell,
      volume,
      sampleArea: geology.cellArea,
    });
    state.extractedCells.add(cell);
    rebuildMap();
    renderCellInfo();
    updateInventory();
    setStatus(`Lot ${result.lotId} créé — ${displayVolume(result.volume)} extraits.`);
  } catch (error) {
    setStatus(`Extraction refusée : ${error.message}`, true);
  } finally {
    setBusy(false);
  }
}

async function saveGame() {
  if (state.busy || !state.session) return;
  setBusy(true);
  setStatus("Préparation de la sauvegarde interne…");
  try {
    const snapshot = await state.session.snapshot();
    const blob = new Blob([JSON.stringify(snapshot)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `grm-extraction-${state.session.seed}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    setStatus("Sauvegarde exportée. Conservez ce fichier pour reprendre.");
  } catch (error) {
    setStatus(`Sauvegarde impossible : ${error.message}`, true);
  } finally {
    setBusy(false);
  }
}

async function loadGame(file) {
  if (!file || state.busy) return;
  setBusy(true);
  setStatus("Restauration de la sauvegarde…");
  try {
    const snapshot = JSON.parse(await file.text());
    const restored = await ExtractionSession.fromSnapshot(snapshot);
    state.session = restored;
    state.selected = null;
    state.extractedCells = new Set(
      restored.getPublicLots().map((lot) => lot.provenance.cell)
    );
    view.setSelection(null);
    rebuildMap({ recenter: true });
    renderCellInfo();
    updateInventory();
    setStatus("Partie restaurée.");
  } catch (error) {
    setStatus(`Restauration impossible : ${error.message}`, true);
  } finally {
    loadFile.value = "";
    setBusy(false);
  }
}

generateButton.addEventListener("click", () => generate(seedInput.value.trim() || "yukon-1901"));
seedInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") generateButton.click();
});
extractButton.addEventListener("click", extract);
saveButton.addEventListener("click", saveGame);
loadButton.addEventListener("click", () => loadFile.click());
loadFile.addEventListener("change", () => loadGame(loadFile.files?.[0]));

buildVolumeButtons();
setBusy(false);
let lastPortrait = window.matchMedia("(orientation: portrait)").matches;
window.addEventListener("resize", () => {
  const portrait = window.matchMedia("(orientation: portrait)").matches;
  if (portrait === lastPortrait) return;
  lastPortrait = portrait;
  setTimeout(() => {
    if (state.session) view.fitWidth();
  }, 120);
});
if (!globalThis.crypto?.subtle) {
  setStatus("WebCrypto indisponible : ouvrez cette page via localhost ou HTTPS.", true);
}
generate(seedInput.value.trim() || "yukon-1901");
