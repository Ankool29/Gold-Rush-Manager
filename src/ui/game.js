import { runV2Simulation, createCheckpointContext } from "../v2/index.js";
import { ExtractionSession } from "../game/index.js";
import { MapView } from "./mapView.js";
import { buildTerrainCanvas, publicCellView } from "./v2Layers.js";
import { formatMass, formatThickness, formatVolume } from "./format.js";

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
const view = new MapView(canvas, { onSelect: selectCell });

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

function buildVolumeButtons() {
  volumesEl.innerHTML = "";
  for (const volume of VOLUMES) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "volume" + (volume === state.volume ? " active" : "");
    button.textContent = formatVolume(volume);
    button.addEventListener("click", () => {
      state.volume = volume;
      for (const child of volumesEl.children) child.classList.toggle("active", child === button);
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
  cellInfo.innerHTML =
    `<b>Cellule (${info.x} ; ${info.y})</b><br>` +
    `Altitude : ${formatThickness(info.surface)} · roche mère : ${formatThickness(info.bedrockTop)}<br>` +
    `Alluvions : ${formatThickness(info.alluvialThickness)} · ${info.hasMaterial ? "matériau disponible" : "roche mère affleurante"}`;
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
    `<div class="lot"><b>${lot.id}</b><span>Cellule ${lot.provenance.cell} · ${formatVolume(lot.bulkVolume)}</span></div>`
  ).join("");
}

function rebuildMap({ recenter = false } = {}) {
  if (!state.session) return;
  const geology = state.session.context.state.geology;
  const layer = buildTerrainCanvas(geology, { extractedCells: state.extractedCells });
  view.N = geology.size;
  view.setLayer(layer);
  if (recenter) view.centerOn(geology.size / 2, geology.size / 2, 1);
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
    setStatus(`Lot ${result.lotId} créé — ${formatVolume(result.volume)} extraits.`);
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
    URL.revokeObjectURL(link.href);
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
if (!globalThis.crypto?.subtle) {
  setStatus("WebCrypto indisponible : ouvrez cette page via localhost ou HTTPS.", true);
}
generate(seedInput.value.trim() || "yukon-1901");
