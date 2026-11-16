import { ExtractionSession, PROSPECTION_METHODS, generateGameWorld, hasLandscape } from "../game/index.js";
import { MapView } from "./mapView.js?v=02f3";
import { buildTerrainCanvas, publicCellView } from "./v2Layers.js?v=02f3";
import { buildRealisticCanvas } from "./terrainRender.js?v=geo05a";
import { formatMass, formatThickness, formatVolume, frNumber } from "./format.js";
import {
  PENDING_PAGE_SIZE,
  displayVolume,
  renderPendingLots,
  renderRecentLots,
  renderTailingsLots,
} from "./lotViews.js?v=geo05a";
import {
  formatDollars,
  renderEconomy,
  renderProspectButtons,
  renderProspectReports,
} from "./prospectViews.js?v=ui04a";

const VOLUMES = [0.1, 0.5, 1.0];

const state = {
  session: null,
  selected: null,
  volume: 0.5,
  busy: false,
  extractedCells: new Set(),
  pendingLimit: PENDING_PAGE_SIZE,
  diagnostics: { generationMs: null, extractionMs: null, snapshotMs: null, snapshotBytes: null },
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
const pendingEl = document.getElementById("pending-lots");
const tailingsEl = document.getElementById("tailings-lots");
const tailingsCountEl = document.getElementById("tailings-count");
const pendingCountEl = document.getElementById("pending-count");
const economyEl = document.getElementById("economy");
const prospectButtonsEl = document.getElementById("prospect-buttons");
const prospectReportsEl = document.getElementById("prospect-reports");
const diagnosticsEl = document.getElementById("diagnostics");
const memoryEl = document.getElementById("memory");
const memoryButton = document.getElementById("memory-button");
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

function logDiagnostic(event, data = {}) {
  if (globalThis.GoldRushAndroid?.logDiagnostic) {
    GoldRushAndroid.logDiagnostic(JSON.stringify({ event, ...data }));
  }
}

function updateDiagnostics() {
  const parts = [];
  const d = state.diagnostics;
  if (d.generationMs != null) parts.push(`génération ${Math.round(d.generationMs)} ms`);
  if (d.extractionMs != null) parts.push(`extraction ${Math.round(d.extractionMs)} ms`);
  if (d.snapshotMs != null) parts.push(`sauvegarde ${Math.round(d.snapshotMs)} ms`);
  if (d.snapshotBytes != null) parts.push(`${Math.round(d.snapshotBytes / 1024)} Kio snapshot`);
  if (globalThis.performance?.memory) {
    parts.push(`JS ${Math.round(performance.memory.usedJSHeapSize / 1048576)} Mo`);
  }
  if (state.session) parts.push(`${state.session.getPublicLots().length} lots`);
  diagnosticsEl.textContent = parts.length ? parts.join(" · ") : "Aucune mesure.";
}

function setBusy(busy) {
  state.busy = busy;
  generateButton.disabled = busy;
  saveButton.disabled = busy || !state.session;
  loadButton.disabled = busy;
  extractButton.disabled = busy || !state.selected;
  for (const button of pendingEl.querySelectorAll("button")) button.disabled = busy;
  updateProspection();
}

function commandId() {
  commandCounter++;
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid ?? `cmd-${Date.now().toString(36)}-${commandCounter}`;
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
  updateProspection();
  updateInventory(); // boutons « Déverser ici » (GRM-GEO-05)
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

// Trésorerie, calendrier, boutons et rapports de la cellule sélectionnée :
// uniquement des données publiques.
function updateProspection() {
  if (!state.session) {
    economyEl.textContent = "—";
    prospectButtonsEl.innerHTML = "";
    prospectReportsEl.textContent = "";
    return;
  }
  const economy = state.session.getPublicEconomy();
  economyEl.innerHTML = renderEconomy(economy);
  prospectButtonsEl.innerHTML = renderProspectButtons(PROSPECTION_METHODS, {
    economy,
    hasCell: Boolean(state.selected),
    busy: state.busy,
  });
  prospectReportsEl.innerHTML = state.selected
    ? renderProspectReports(state.session.getPublicProspectReports(state.selected.cell))
    : "Touchez une cellule pour prospecter.";
}

async function runProspect(method) {
  if (state.busy || !state.session || !state.selected) return;
  const spec = PROSPECTION_METHODS[method];
  if (!spec) return;
  setBusy(true);
  setStatus(`${spec.label} en cours…`);
  try {
    const result = await state.session.prospect({ commandId: commandId(), cell: state.selected.cell, method });
    renderCellInfo();
    updateInventory();
    updateDiagnostics();
    logDiagnostic("prospect", { method, cell: result.cell });
    setStatus(`${result.label} terminé — jour ${result.dayEnd}, trésorerie ${formatDollars(result.treasury)}.`);
  } catch (error) {
    setStatus(`Prospection refusée : ${error.message}`, true);
  } finally {
    setBusy(false);
  }
}

function updateInventory() {
  updateProspection();
  if (!state.session) {
    inventoryEl.textContent = "Aucune session.";
    pendingEl.textContent = "";
    pendingCountEl.textContent = "";
    lotsEl.textContent = "";
    return;
  }
  const totals = state.session.getPublicInventory();
  const stocks = state.session.getPublicStocks();
  inventoryEl.innerHTML =
    `<div><span>Gravier à laver</span><b>${formatVolume(stocks.physical.gravel.bulkVolume)}</b></div>` +
    `<div><span>Résidus de lavage</span><b>${formatVolume(stocks.physical.tailings.bulkVolume)}</b></div>` +
    `<div><span>Masse matérielle totale</span><b>${formatMass(totals.mass * 1000)}</b></div>` +
    `<div><span>Or récupéré</span><b>${formatMass(stocks.recoveredGoldGrams)}</b></div>`;
  // Vues publiques uniquement : aucune quantité d'or n'y figure.
  const lots = state.session.getPublicLots();
  // Déversement possible en mode « monde » quand une parcelle est choisie.
  const canDump = state.session.world ? Boolean(state.selected) : undefined;
  const pending = renderPendingLots(lots, { limit: state.pendingLimit, busy: state.busy, canDump });
  pendingCountEl.textContent = pending.count ? `(${pending.count})` : "";
  pendingEl.innerHTML = pending.html;
  const tailings = renderTailingsLots(lots, { busy: state.busy, canDump: Boolean(canDump) });
  tailingsCountEl.textContent = tailings.count ? `(${tailings.count})` : "";
  tailingsEl.innerHTML = tailings.html;
  lotsEl.innerHTML = renderRecentLots(lots);
}

async function washLot(lotId) {
  if (state.busy || !state.session || !lotId) return;
  setBusy(true);
  setStatus(`Lavage du lot ${lotId}…`);
  try {
    const result = await state.session.wash({ commandId: commandId(), lotId });
    updateInventory();
    updateDiagnostics();
    logDiagnostic("wash", { lotId: result.lotId });
    setStatus(`Lot ${result.lotId} lavé — ${formatMass(result.recoveredGrams)} d'or récupéré.`);
  } catch (error) {
    setStatus(`Lavage refusé : ${error.message}`, true);
  } finally {
    setBusy(false);
  }
}

// GRM-GEO-05 : déverse un lot en tas autour de la parcelle sélectionnée.
async function dumpLot(lotId) {
  if (state.busy || !state.session || !lotId || !state.selected) return;
  setBusy(true);
  setStatus(`Déversement du lot ${lotId}…`);
  try {
    const result = await state.session.dump({ commandId: commandId(), lotId, cell: state.selected.cell });
    for (const cell of result.cells) state.extractedCells.add(cell);
    rebuildMap();
    renderCellInfo();
    updateInventory();
    updateDiagnostics();
    logDiagnostic("dump", { lotId: result.lotId, cells: result.cells.length });
    setStatus(`Lot ${result.lotId} déversé sur ${result.cells.length} parcelle${result.cells.length > 1 ? "s" : ""} ` +
      `(tas de ${formatThickness(result.maxThickness)} au plus).`);
  } catch (error) {
    setStatus(`Déversement refusé : ${error.message}`, true);
  } finally {
    setBusy(false);
  }
}

function rebuildMap({ recenter = false } = {}) {
  if (!state.session) return;
  const geology = state.session.context.state.geology;
  // GRM-UI-04 : vue aérienne pour les districts du générateur 4 ; dégradé
  // d'altitude pour les mondes plus anciens (sauvegardes).
  const terrain = state.session.terrain;
  const layer = hasLandscape(terrain) ?
    buildRealisticCanvas(terrain, geology, state.extractedCells) :
    buildTerrainCanvas(geology, { extractedCells: state.extractedCells });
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
  setStatus("Génération du district (1 km × 1 km) — quelques secondes…");
  await new Promise((resolve) => setTimeout(resolve, 20));
  const genStart = performance.now();
  try {
    const { result, context, world } = generateGameWorld(seed);
    state.session = new ExtractionSession({ context, seed, world, terrain: result.terrain });
    state.pendingLimit = PENDING_PAGE_SIZE;
    state.diagnostics.generationMs = performance.now() - genStart;
    state.selected = null;
    state.extractedCells = new Set();
    view.setSelection(null);
    rebuildMap({ recenter: true });
    renderCellInfo();
    updateInventory();
    updateDiagnostics();
    logDiagnostic("generation", { ms: Math.round(state.diagnostics.generationMs) });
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
  const extractStart = performance.now();
  try {
    const result = await state.session.extract({
      commandId: id,
      cell,
      volume,
      sampleArea: geology.cellArea,
    });
    state.diagnostics.extractionMs = performance.now() - extractStart;
    state.extractedCells.add(cell);
    rebuildMap();
    renderCellInfo();
    updateInventory();
    updateDiagnostics();
    logDiagnostic("extraction", { ms: Math.round(state.diagnostics.extractionMs), lotId: result.lotId });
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
  const saveStart = performance.now();
  try {
    const snapshot = await state.session.snapshot();
    const text = JSON.stringify(snapshot);
    state.diagnostics.snapshotMs = performance.now() - saveStart;
    state.diagnostics.snapshotBytes = new Blob([text]).size;
    updateDiagnostics();
    logDiagnostic("save", {
      ms: Math.round(state.diagnostics.snapshotMs),
      bytes: state.diagnostics.snapshotBytes,
    });
    const filename = `grm-extraction-${state.session.seed}.json`;
    if (globalThis.GoldRushAndroid?.saveSnapshot) {
      GoldRushAndroid.saveSnapshot(text, filename);
      setStatus("Sauvegarde envoyée à Android. Choisissez un fichier.");
      return;
    }
    const blob = new Blob([text], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    setStatus("Sauvegarde exportée. Conservez ce fichier pour reprendre.");
  } catch (error) {
    setStatus(`Sauvegarde impossible : ${error.message}`, true);
  } finally {
    setBusy(false);
  }
}

async function applySnapshotText(text) {
  const snapshot = JSON.parse(text);
  const restored = await ExtractionSession.fromSnapshot(snapshot);
  state.session = restored;
  state.pendingLimit = PENDING_PAGE_SIZE;
  state.selected = null;
  // Cellules creusées et cellules de remblai (GRM-GEO-05).
  state.extractedCells = new Set(
    restored.getPublicLots().flatMap((lot) => [lot.provenance.cell, ...(lot.provenance.placedCells ?? [])])
  );
  view.setSelection(null);
  rebuildMap({ recenter: true });
  renderCellInfo();
  updateInventory();
  updateDiagnostics();
  logDiagnostic("restore", { lots: restored.getPublicLots().length });
}

async function loadGame(file) {
  if (!file || state.busy) return;
  setBusy(true);
  setStatus("Restauration de la sauvegarde…");
  try {
    await applySnapshotText(await file.text());
    setStatus("Partie restaurée.");
  } catch (error) {
    setStatus(`Restauration impossible : ${error.message}`, true);
  } finally {
    loadFile.value = "";
    setBusy(false);
  }
}

window.goldRushAndroidLoad = async (text) => {
  setBusy(true);
  setStatus("Restauration de la sauvegarde…");
  try {
    await applySnapshotText(text);
    setStatus("Partie restaurée.");
  } catch (error) {
    setStatus(`Restauration impossible : ${error.message}`, true);
  } finally {
    setBusy(false);
  }
};
window.goldRushAndroidLoadCancelled = () => setStatus("Chargement annulé.");
window.goldRushAndroidLoadError = (message) =>
  setStatus(`Restauration impossible : ${message}`, true);
window.goldRushAndroidSaveResult = (ok) =>
  setStatus(ok ? "Sauvegarde exportée." : "Sauvegarde annulée.", !ok);

generateButton.addEventListener("click", () => generate(seedInput.value.trim() || "yukon-1901"));
seedInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") generateButton.click();
});
extractButton.addEventListener("click", extract);
prospectButtonsEl.addEventListener("click", (event) => {
  const button = event.target.closest?.("button[data-prospect]");
  if (button && !button.disabled) runProspect(button.dataset.prospect);
});
pendingEl.addEventListener("click", (event) => {
  const washButton = event.target.closest?.("button[data-wash]");
  if (washButton) {
    washLot(washButton.dataset.wash);
    return;
  }
  const dumpButton = event.target.closest?.("button[data-dump]");
  if (dumpButton) {
    dumpLot(dumpButton.dataset.dump);
    return;
  }
  if (event.target.closest?.("button[data-more-pending]") && !state.busy) {
    state.pendingLimit += PENDING_PAGE_SIZE;
    updateInventory();
  }
});
tailingsEl.addEventListener("click", (event) => {
  const dumpButton = event.target.closest?.("button[data-dump]");
  if (dumpButton) dumpLot(dumpButton.dataset.dump);
});
saveButton.addEventListener("click", saveGame);
loadButton.addEventListener("click", () => {
  if (globalThis.GoldRushAndroid?.loadSnapshot) {
    GoldRushAndroid.loadSnapshot();
    return;
  }
  loadFile.click();
});
loadFile.addEventListener("change", () => loadGame(loadFile.files?.[0]));
memoryButton.addEventListener("click", () => {
  if (!globalThis.GoldRushAndroid?.processMemory) {
    memoryEl.textContent = "Mesure processus disponible dans l’APK Android.";
    return;
  }
  try {
    const info = JSON.parse(GoldRushAndroid.processMemory());
    memoryEl.textContent =
      `PSS ${Math.round(info.totalPssKb)} Ko · privé ${Math.round(info.totalPrivateDirtyKb)} Ko` +
      ` · Dalvik ${info.dalvikPssKb} Ko · natif ${info.nativePssKb} Ko`;
  } catch (error) {
    memoryEl.textContent = `Mesure mémoire indisponible : ${error.message}`;
  }
});

buildVolumeButtons();
updateDiagnostics();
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
