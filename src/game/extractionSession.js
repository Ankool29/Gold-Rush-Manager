import {
  MATERIAL_METRICS,
  STOCK,
  WASH_RECIPES,
  DEFAULT_WASH_RECIPE,
  START_TREASURY,
  START_DAY,
  PROSPECTION_MEASUREMENT,
  GAME_EXTRACTION_SNAPSHOT_FORMAT,
  GAME_EXTRACTION_SNAPSHOT_VERSION,
  GAME_EXTRACTION_SNAPSHOT_CHECKPOINT_VERSION,
  GAME_EXTRACTION_SNAPSHOT_READABLE_VERSIONS,
  DUMP,
} from "./constants.js";
import { normalizeGameWorld, regenerateGameWorld, regenerateGameWorldWithTerrain } from "./world.js";
import { GameError } from "./errors.js";
import { GameLotLedger, originLocation } from "./lots.js";
import { PROCESS, LITHO } from "../v2/constants.js";
import { materialUnits, normalizeMaterial } from "./ledger.js";
import {
  binRemovedStrata,
  interpretIntervals,
  measureBins,
  observeSurface,
  prospectionMethod,
  prospectionRng,
  samplingPlan,
} from "./prospecting.js";
import {
  captureCheckpoint,
  restoreCheckpoint,
  serializeCheckpoint,
  validateCheckpoint,
} from "../v2/m4Checkpoint.js";

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function validateSeed(seed) {
  if (typeof seed !== "string" || seed.trim().length === 0) {
    throw new GameError("INVALID_SEED", "graine de session invalide");
  }
  return seed;
}

function emptyUnits() {
  return Object.fromEntries(MATERIAL_METRICS.map((metric) => [metric, 0n]));
}

function assertNoPublicGold(value, path = "") {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertNoPublicGold(entry, `${path}[${index}]`));
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, entry] of Object.entries(value)) {
    if (key === "goldFine" || key === "goldCoarse") {
      throw new GameError("PUBLIC_GOLD_LEAK", `or public interdit: ${path}.${key}`);
    }
    assertNoPublicGold(entry, `${path}.${key}`);
  }
}

function bytesToBase64(bytes) {
  if (typeof btoa !== "function") {
    throw new GameError("SNAPSHOT_UNAVAILABLE", "encodage base64 indisponible");
  }
  let binary = "";
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(value) {
  if (typeof value !== "string" || typeof atob !== "function") {
    throw new GameError("INVALID_SNAPSHOT", "checkpoint encodé invalide");
  }
  let binary;
  try {
    binary = atob(value);
  } catch {
    throw new GameError("INVALID_SNAPSHOT", "checkpoint base64 invalide");
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function normalizeRequest(input, context) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new GameError("INVALID_EXTRACTION", "paramètres d'extraction invalides");
  }
  const geology = context.state.geology;
  if (!Number.isInteger(input.cell) || input.cell < 0 || input.cell >= geology.cellCount) {
    throw new GameError("INVALID_EXTRACTION", "cellule d'extraction invalide");
  }
  if (!Number.isFinite(input.volume) || input.volume <= 0 ||
      !Number.isFinite(input.sampleArea) || input.sampleArea <= 0) {
    throw new GameError("INVALID_EXTRACTION", "volume/surface d'extraction invalide");
  }
  return { cell: input.cell, volume: input.volume, sampleArea: input.sampleArea };
}

const COMMAND_TYPES = new Set(["extract", "wash", "prospect", "dump"]);
const LITHO_VALUES = new Set(Object.values(LITHO));
const SAMPLE_BUDGET_FIELDS = Object.freeze({
  bulkVolume: "removedBulkVolume",
  solidVolume: "removedSolidVolume",
  mass: "removedMass",
  goldFine: "removedGoldFine",
  goldCoarse: "removedGoldCoarse",
});

function normalizeProspectRequest(input, context) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new GameError("INVALID_PROSPECTION", "paramètres de prospection invalides");
  }
  const geology = context.state.geology;
  if (!Number.isInteger(input.cell) || input.cell < 0 || input.cell >= geology.cellCount) {
    throw new GameError("INVALID_PROSPECTION", "cellule de prospection invalide");
  }
  prospectionMethod(input.method);
  return { cell: input.cell, method: input.method };
}

function normalizeEconomy(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      !Number.isSafeInteger(value.treasury) || value.treasury < 0 ||
      !Number.isSafeInteger(value.day) || value.day < START_DAY) {
    throw new GameError("INVALID_SNAPSHOT", "trésorerie ou calendrier invalide");
  }
  return { treasury: value.treasury, day: value.day };
}

// GRM-GEO-05 (D-34) — déversement d'un lot en remblai.
function normalizeDumpRequest(input, context) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new GameError("INVALID_DUMP", "paramètres de déversement invalides");
  }
  if (typeof input.lotId !== "string" || input.lotId.trim().length === 0) {
    throw new GameError("INVALID_DUMP", "lot à déverser invalide");
  }
  const geology = context.state.geology;
  if (!Number.isInteger(input.cell) || input.cell < 0 || input.cell >= geology.cellCount) {
    throw new GameError("INVALID_DUMP", "cellule de déversement invalide");
  }
  return { lotId: input.lotId, cell: input.cell };
}

// Lithologie dominante (en épaisseur) des strates d'origine du lot.
function dominantLitho(lot) {
  const totals = new Map();
  for (const stratum of lot.provenance?.strata ?? []) {
    totals.set(stratum.litho, (totals.get(stratum.litho) ?? 0) + (stratum.thickness ?? 0));
  }
  let best = LITHO.GRAVEL, bestThickness = -1;
  for (const [litho, thickness] of totals) {
    if (LITHO_VALUES.has(litho) && litho !== LITHO.NONE && litho !== LITHO.BEDROCK && thickness > bestThickness) {
      best = litho;
      bestThickness = thickness;
    }
  }
  return best;
}

// Tas monté en anneaux autour de la cellule visée (distance de Tchebychev),
// au plus `DUMP.maxHeight` par cellule. Or réparti au prorata du volume ; la
// dernière part reçoit le reste (somme exacte dans l'ordre d'application).
function dumpPlan(geology, lot, target) {
  const n = geology.size, area = geology.cellArea;
  const bulk = lot.metrics.bulkVolume * DUMP.bulking;
  if (!(bulk > 0)) throw new GameError("INVALID_DUMP", "lot sans volume");
  const porosity = Math.fround(Math.min(0.95, Math.max(0, 1 - lot.metrics.solidVolume / bulk)));
  const litho = dominantLitho(lot);
  const tx = target % n, ty = (target - tx) / n;
  const entries = [];
  let remaining = bulk;
  for (let r = 0; r <= DUMP.maxRadius && remaining > 1e-9; r++) {
    for (let y = ty - r; y <= ty + r && remaining > 1e-9; y++) {
      for (let x = tx - r; x <= tx + r && remaining > 1e-9; x++) {
        if (Math.max(Math.abs(x - tx), Math.abs(y - ty)) !== r || x < 0 || y < 0 || x >= n || y >= n) continue;
        const volume = Math.min(remaining, DUMP.maxHeight * area);
        entries.push({ cell: y * n + x, thickness: volume / area, volume });
        remaining -= volume;
      }
    }
  }
  if (remaining > 1e-9) {
    throw new GameError("DUMP_NO_ROOM", "pas assez de place autour de la cellule pour ce lot");
  }
  let fine = 0, coarse = 0;
  return entries.map((entry, index) => {
    const last = index === entries.length - 1;
    const share = entry.volume / bulk;
    const goldFine = last ? lot.metrics.goldFine - fine : lot.metrics.goldFine * share;
    const goldCoarse = last ? lot.metrics.goldCoarse - coarse : lot.metrics.goldCoarse * share;
    fine += goldFine;
    coarse += goldCoarse;
    return { cell: entry.cell, thickness: entry.thickness, porosity, litho,
      goldFine: Math.max(0, goldFine), goldCoarse: Math.max(0, goldCoarse) };
  });
}

function applyDump(context, placement, lotId) {
  const geology = context.state.geology;
  for (const p of placement) {
    geology.returnMaterial(p.cell, {
      period: context.period, process: PROCESS.FILL, litho: p.litho,
      thickness: p.thickness, porosity: p.porosity, goldFine: p.goldFine, goldCoarse: p.goldCoarse,
      eventData: { reason: "remblai", lotId },
    });
  }
}

function normalizePlacement(input, context) {
  const geology = context.state.geology;
  if (!Array.isArray(input) || input.length === 0) {
    throw new GameError("INVALID_SNAPSHOT", "déversement enregistré invalide");
  }
  return input.map((p) => {
    if (!p || !Number.isInteger(p.cell) || p.cell < 0 || p.cell >= geology.cellCount ||
        !(p.thickness > 0) || !Number.isFinite(p.thickness) ||
        !(p.porosity >= 0 && p.porosity < 1) || !LITHO_VALUES.has(p.litho) ||
        !(p.goldFine >= 0) || !(p.goldCoarse >= 0) ||
        !Number.isFinite(p.goldFine) || !Number.isFinite(p.goldCoarse)) {
      throw new GameError("INVALID_SNAPSHOT", "élément de déversement invalide");
    }
    return { cell: p.cell, thickness: p.thickness, porosity: p.porosity, litho: p.litho,
      goldFine: p.goldFine, goldCoarse: p.goldCoarse };
  });
}

function normalizeWashRequest(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new GameError("INVALID_WASH", "paramètres de lavage invalides");
  }
  if (typeof input.lotId !== "string" || input.lotId.trim().length === 0) {
    throw new GameError("INVALID_WASH", "lot à laver invalide");
  }
  if (typeof input.recipeId !== "string" || !Object.hasOwn(WASH_RECIPES, input.recipeId)) {
    throw new GameError("UNKNOWN_RECIPE", `recette inconnue: ${input.recipeId}`);
  }
  return { lotId: input.lotId, recipeId: input.recipeId };
}

function normalizeRecovered(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some((key) => key !== "goldFine" && key !== "goldCoarse")) {
    throw new GameError("INVALID_SNAPSHOT", "or récupéré enregistré invalide");
  }
  for (const key of ["goldFine", "goldCoarse"]) {
    if (!Number.isFinite(value[key]) || value[key] < 0) {
      throw new GameError("INVALID_SNAPSHOT", `or récupéré enregistré invalide: ${key}`);
    }
  }
  return { goldFine: value.goldFine, goldCoarse: value.goldCoarse };
}

// La clé d'idempotence inclut le type : une même clé ne peut pas désigner
// une extraction puis un lavage.
function requestKey(type, request) {
  return JSON.stringify([type, request]);
}

function recordSnapshot(commandId, record) {
  const base = { commandId, type: record.type, request: clone(record.request) };
  if (record.type === "prospect") {
    return { ...base, attempt: record.attempt, sample: clone(record.sample), result: clone(record.result) };
  }
  if (record.type === "wash") {
    return { ...base, recovered: clone(record.recovered), goldLotId: record.goldLotId,
      result: clone(record.result) };
  }
  if (record.type === "dump") {
    return { ...base, placement: clone(record.placement), result: clone(record.result) };
  }
  return { ...base, metrics: clone(record.metrics), result: clone(record.result) };
}

function extractionProvenance(cell, extraction) {
  if (!(extraction.removedBulkVolume > 0) ||
      !Array.isArray(extraction.removedStrata) || extraction.removedStrata.length === 0) {
    throw new GameError("INVALID_EXTRACTION", "extraction sans matériau ou provenance");
  }
  const strata = extraction.removedStrata.map((stratum) => ({
    eventId: stratum.eventId,
    period: stratum.period,
    process: stratum.process,
    litho: stratum.litho,
    thickness: stratum.thickness,
    partial: stratum.partial,
  }));
  const stratum = strata[0].eventId;
  if (!Number.isInteger(stratum) || stratum < 0) {
    throw new GameError("INVALID_EXTRACTION", "strate de provenance invalide");
  }
  return {
    cell,
    stratum,
    strata,
    eventId: extraction.sampleEventId,
    period: extraction.period,
  };
}

// GRM-GEO-04A (D-28) — rejoue, dans l'ordre du journal, les prélèvements qui
// ont modifié la géologie (extractions et prospections destructives) et
// exige des quantités retirées identiques au bit près à celles enregistrées.
function replayWorldCommands(context, commands) {
  const geology = context.state.geology;
  for (const [commandId, record] of commands) {
    let operation, expected;
    if (record.type === "extract") {
      operation = { volume: record.request.volume, sampleArea: record.request.sampleArea, reason: "extraction" };
      expected = record.metrics;
    } else if (record.type === "dump") {
      try {
        applyDump(context, record.placement, record.request.lotId);
      } catch (error) {
        throw new GameError("INVALID_SNAPSHOT", "déversement du journal impossible à rejouer", {
          commandId, message: error.message,
        });
      }
      continue;
    } else if (record.type === "prospect" && record.sample) {
      const spec = prospectionMethod(record.request.method);
      const plan = samplingPlan(geology, record.request.cell, spec);
      operation = { volume: plan.volume, sampleArea: plan.sampleArea, reason: "prospection", tool: spec.id };
      expected = record.sample;
    } else {
      continue;
    }
    let extraction;
    try {
      extraction = geology.extractMaterial(record.request.cell, { ...operation, period: context.period });
    } catch (error) {
      throw new GameError("INVALID_SNAPSHOT", "prélèvement du journal impossible à rejouer", {
        commandId, message: error.message,
      });
    }
    const replayed = {
      bulkVolume: extraction.removedBulkVolume,
      solidVolume: extraction.removedSolidVolume,
      mass: extraction.removedMass,
      goldFine: extraction.removedGoldFine,
      goldCoarse: extraction.removedGoldCoarse,
    };
    for (const metric of MATERIAL_METRICS) {
      if (!Object.is(replayed[metric], expected[metric])) {
        throw new GameError("INVALID_SNAPSHOT", "prélèvement rejoué différent du journal", {
          commandId, metric, expected: expected[metric], replayed: replayed[metric],
        });
      }
    }
  }
}

// Contrôle local d'une colonne (GRM-GEO-04B1, D-29) : chaîne de strates
// finie et cohérente, surface égale à la roche plus les épaisseurs.
function columnIssues(context, cell) {
  const geology = context.state.geology;
  const issues = [];
  if (!Number.isInteger(cell) || cell < 0 || cell >= geology.cellCount) {
    return [{ type: "column", cell, reason: "cellule" }];
  }
  let column;
  try {
    column = geology.getColumn(cell);
  } catch (error) {
    return [{ type: "column", cell, reason: "chaîne", message: error.message }];
  }
  // Mêmes règles que le contrôle complet (`validateCheckpoint`) pour une
  // colonne : stocks finis et >= 0 (une strate vidée garde une épaisseur
  // nulle), porosité <= 1, chronologie croissante vers le haut, événement
  // présent pour toute strate non vide.
  const finiteStock = (value) => Number.isFinite(value) && value >= 0;
  let thickness = 0;
  let lastPeriod = -Infinity;
  for (const stratum of column.strata) {
    if (!finiteStock(stratum.thickness) || !finiteStock(stratum.goldFine) ||
        !finiteStock(stratum.goldCoarse) || !finiteStock(stratum.porosity) || stratum.porosity > 1 ||
        stratum.period < lastPeriod || stratum.period > geology.currentPeriod ||
        (stratum.thickness > 0 && !geology.events.get(stratum.eventId))) {
      issues.push({ type: "column", cell, reason: "strate", eventId: stratum.eventId });
    }
    lastPeriod = stratum.period;
    thickness += stratum.thickness;
  }
  const expected = geology.bedrockTop[cell] + thickness;
  if (!Number.isFinite(geology.surface[cell]) ||
      Math.abs(geology.surface[cell] - expected) > 1e-6 * Math.max(1, Math.abs(expected))) {
    issues.push({ type: "column", cell, reason: "surface" });
  }
  return issues;
}

export class ExtractionSession {
  constructor({ context, seed = "extraction", world = null, terrain = null } = {}) {
    this.seed = validateSeed(seed);
    this.context = context;
    // Avec `world`, le monde est reconstructible depuis sa graine : pas de
    // checkpoint complet par commande ni dans les sauvegardes (D-28).
    this.world = world === null ? null : normalizeGameWorld(world);
    // Terrain généré (non sauvegardé : régénéré au chargement) : indices de
    // paysage pour l'observation et le rendu (GRM-UI-04).
    this.terrain = terrain;
    this._validateContext();
    const sample = this.context.state.geology.budgets.sample;
    if (sample.count !== 0 || sample.removedBulkVolume !== 0 ||
        sample.removedSolidVolume !== 0 || sample.removedMass !== 0 ||
        sample.removedGoldFine !== 0 || sample.removedGoldCoarse !== 0) {
      throw new GameError("INVALID_SESSION", "session initiale avec prélèvements existants");
    }
    this.lotLedger = new GameLotLedger();
    this.commands = new Map();
    this.economy = { treasury: START_TREASURY, day: START_DAY };
    // `_validateContext` vient de faire le contrôle complet (GRM-GEO-04B3) :
    // ne pas le refaire, seulement les registres de la session.
    const validation = this._validate(this.commands, this.economy, null, true);
    if (!validation.ok) {
      throw new GameError("INVALID_SESSION", "session invalide", validation.issues);
    }
  }

  // Les opérations asynchrones qui lisent ou remplacent l'état de la session
  // (extraction, sauvegarde, restauration) sont exécutées une par une, dans
  // l'ordre d'appel. Sans cette file, une opération pouvait capturer l'état
  // pendant l'attente d'une autre et le restaurer ou l'enregistrer de façon
  // incohérente.
  _enqueue(operation) {
    const previous = this._queue ?? Promise.resolve();
    const result = previous.then(operation);
    this._queue = result.then(() => undefined, () => undefined);
    return result;
  }

  // Point de reprise avant une modification de la géologie. Mode « monde » :
  // rien à copier, le journal suffit ; sinon checkpoint V2 complet.
  async _beginMutation() {
    if (this.world) return null;
    return serializeCheckpoint(captureCheckpoint(this.context));
  }

  async _rollbackMutation(checkpointBytes) {
    this.context = this.world ?
      this._rebuildWorld(this.commands) :
      await restoreCheckpoint(checkpointBytes);
  }

  _rebuildWorld(commands) {
    const context = regenerateGameWorld(this.world);
    replayWorldCommands(context, commands);
    return context;
  }

  extract(command = {}) {
    return this._enqueue(() => this._extractNow(command));
  }

  async _extractNow({ commandId, cell, volume, sampleArea } = {}) {
    if (typeof commandId !== "string" || commandId.trim().length === 0) {
      throw new GameError("INVALID_COMMAND_ID", "identifiant de commande invalide");
    }
    const request = normalizeRequest({ cell, volume, sampleArea }, this.context);
    const existing = this.commands.get(commandId);
    if (existing) {
      if (requestKey(existing.type, existing.request) !== requestKey("extract", request)) {
        throw new GameError("IDEMPOTENCY_CONFLICT", "identifiant de commande réutilisé");
      }
      return clone(existing.result);
    }

    const checkpointBytes = await this._beginMutation();
    const lotsBefore = this.lotLedger.snapshot();
    try {
      const extraction = this.context.state.geology.extractMaterial(request.cell, {
        volume: request.volume,
        sampleArea: request.sampleArea,
        period: this.context.period,
        reason: "extraction",
      });
      const metrics = {
        bulkVolume: extraction.removedBulkVolume,
        solidVolume: extraction.removedSolidVolume,
        mass: extraction.removedMass,
        goldFine: extraction.removedGoldFine,
        goldCoarse: extraction.removedGoldCoarse,
      };
      const provenance = extractionProvenance(request.cell, extraction);
      const publicLot = this.lotLedger.registerLot({
        location: STOCK.GRAVEL,
        metrics,
        provenance,
      });
      const result = {
        status: "extracted",
        commandId,
        cell: request.cell,
        volume: extraction.removedBulkVolume,
        lotId: publicLot.id,
        provenance: publicLot.provenance,
      };
      assertNoPublicGold(result);
      const commands = new Map(this.commands);
      commands.set(commandId, {
        type: "extract",
        request: clone(request),
        metrics: clone(metrics),
        result: clone(result),
      });
      const validation = this._validate(commands, this.economy, [request.cell]);
      if (!validation.ok) {
        throw new GameError("INVALID_SESSION", "état global incohérent", validation.issues);
      }
      this.commands = commands;
      return clone(result);
    } catch (error) {
      try {
        await this._rollbackMutation(checkpointBytes);
        this.lotLedger = GameLotLedger.fromSnapshot(lotsBefore);
      } catch (rollbackError) {
        throw new GameError("ROLLBACK_FAILED", "rollback global impossible", {
          cause: rollbackError.message,
        });
      }
      throw error;
    }
  }

  // Lavage d'un lot de gravier entier (GRM-GAME-03A). Ne touche pas la
  // géologie : aucun checkpoint V2, seul le registre de lots est restauré en
  // cas d'échec. Sérialisé avec les autres opérations de la session.
  wash(command = {}) {
    return this._enqueue(() => this._washNow(command));
  }

  async _washNow({ commandId, lotId } = {}) {
    if (typeof commandId !== "string" || commandId.trim().length === 0) {
      throw new GameError("INVALID_COMMAND_ID", "identifiant de commande invalide");
    }
    const request = normalizeWashRequest({ lotId, recipeId: DEFAULT_WASH_RECIPE });
    const existing = this.commands.get(commandId);
    if (existing) {
      if (requestKey(existing.type, existing.request) !== requestKey("wash", request)) {
        throw new GameError("IDEMPOTENCY_CONFLICT", "identifiant de commande réutilisé");
      }
      return clone(existing.result);
    }
    const lotsBefore = this.lotLedger.snapshot();
    try {
      const washed = this.lotLedger.washLot({ id: request.lotId, recipeId: request.recipeId });
      const result = {
        status: "washed",
        commandId,
        lotId: washed.lotId,
        recipeId: washed.recipeId,
        recoveredGrams: washed.recovered.goldFine + washed.recovered.goldCoarse,
      };
      assertNoPublicGold(result);
      const commands = new Map(this.commands);
      commands.set(commandId, {
        type: "wash",
        request: clone(request),
        recovered: clone(washed.recovered),
        goldLotId: washed.goldLotId,
        result: clone(result),
      });
      const validation = this._validate(commands, this.economy, []);
      if (!validation.ok) {
        throw new GameError("INVALID_SESSION", "état global incohérent", validation.issues);
      }
      this.commands = commands;
      return clone(result);
    } catch (error) {
      try {
        this.lotLedger = GameLotLedger.fromSnapshot(lotsBefore);
      } catch (rollbackError) {
        throw new GameError("ROLLBACK_FAILED", "rollback du lavage impossible", {
          cause: rollbackError.message,
        });
      }
      throw error;
    }
  }

  // Prospection (GRM-GAME-03C) : facture la méthode et avance le calendrier.
  // L'observation est non destructive ; l'échantillonnage et le sondage
  // prélèvent un trou étroit dans la colonne (géologie modifiée, rollback par
  // checkpoint V2). Le prélèvement est détruit par l'analyse : sa matière et
  // son or exacts sont enregistrés en interne, aucun lot n'est créé.
  prospect(command = {}) {
    return this._enqueue(() => this._prospectNow(command));
  }

  // GRM-GEO-05 (D-34) : déverse un lot entier (stérile ou résidus) en tas
  // autour d'une cellule. Le matériau retourne dans la géologie (remblai).
  dump(command = {}) {
    return this._enqueue(() => this._dumpNow(command));
  }

  async _dumpNow({ commandId, lotId, cell } = {}) {
    if (typeof commandId !== "string" || commandId.trim().length === 0) {
      throw new GameError("INVALID_COMMAND_ID", "identifiant de commande invalide");
    }
    if (!this.world) {
      throw new GameError("DUMP_REQUIRES_WORLD", "déversement réservé aux mondes décrits (D-28)");
    }
    const request = normalizeDumpRequest({ lotId, cell }, this.context);
    const existing = this.commands.get(commandId);
    if (existing) {
      if (requestKey(existing.type, existing.request) !== requestKey("dump", request)) {
        throw new GameError("IDEMPOTENCY_CONFLICT", "identifiant de commande réutilisé");
      }
      return clone(existing.result);
    }
    const lot = this.lotLedger._internalLot(request.lotId);
    if (!lot) throw new GameError("UNKNOWN_LOT", `lot inconnu: ${request.lotId}`);
    if (!DUMP.sources.includes(lot.location)) {
      throw new GameError("INVALID_DUMP_SOURCE", `déversement impossible depuis ${lot.location}`);
    }
    const placement = dumpPlan(this.context.state.geology, lot, request.cell);
    const checkpointBytes = await this._beginMutation();
    const lotsBefore = this.lotLedger.snapshot();
    try {
      applyDump(this.context, placement, request.lotId);
      this.lotLedger.placeLot({ id: request.lotId, sources: DUMP.sources, cells: placement.map((p) => p.cell) });
      const result = {
        status: "dumped",
        commandId,
        lotId: request.lotId,
        cell: request.cell,
        cells: placement.map((p) => p.cell),
        volume: lot.metrics.bulkVolume * DUMP.bulking,
        maxThickness: Math.max(...placement.map((p) => p.thickness)),
      };
      assertNoPublicGold(result);
      const commands = new Map(this.commands);
      commands.set(commandId, { type: "dump", request: clone(request), placement: clone(placement), result: clone(result) });
      const validation = this._validate(commands, this.economy, placement.map((p) => p.cell));
      if (!validation.ok) {
        throw new GameError("INVALID_SESSION", "état global incohérent", validation.issues);
      }
      this.commands = commands;
      return clone(result);
    } catch (error) {
      try {
        await this._rollbackMutation(checkpointBytes);
        this.lotLedger = GameLotLedger.fromSnapshot(lotsBefore);
      } catch (rollbackError) {
        throw new GameError("ROLLBACK_FAILED", "rollback du déversement impossible", {
          cause: rollbackError.message,
        });
      }
      throw error;
    }
  }

  async _prospectNow({ commandId, cell, method } = {}) {
    if (typeof commandId !== "string" || commandId.trim().length === 0) {
      throw new GameError("INVALID_COMMAND_ID", "identifiant de commande invalide");
    }
    const request = normalizeProspectRequest({ cell, method }, this.context);
    const existing = this.commands.get(commandId);
    if (existing) {
      if (requestKey(existing.type, existing.request) !== requestKey("prospect", request)) {
        throw new GameError("IDEMPOTENCY_CONFLICT", "identifiant de commande réutilisé");
      }
      return clone(existing.result);
    }
    const spec = prospectionMethod(request.method);
    if (this.economy.treasury < spec.cost) {
      throw new GameError("INSUFFICIENT_FUNDS",
        `fonds insuffisants : ${spec.cost} $ requis, ${this.economy.treasury} $ disponibles`);
    }
    let attempt = 1;
    for (const record of this.commands.values()) {
      if (record.type === "prospect" && record.request.cell === request.cell &&
          record.request.method === request.method) attempt++;
    }
    const economy = {
      treasury: this.economy.treasury - spec.cost,
      day: this.economy.day + spec.days,
    };
    const base = {
      status: "prospected",
      commandId,
      cell: request.cell,
      method: spec.id,
      label: spec.label,
      cost: spec.cost,
      days: spec.days,
      dayStart: this.economy.day,
      dayEnd: economy.day,
      treasury: economy.treasury,
    };
    const commit = (sample, report) => {
      const result = { ...base, report };
      assertNoPublicGold(result);
      const commands = new Map(this.commands);
      commands.set(commandId, {
        type: "prospect",
        request: clone(request),
        attempt,
        sample: sample ? clone(sample) : null,
        result: clone(result),
      });
      const validation = this._validate(commands, economy, [request.cell]);
      if (!validation.ok) {
        throw new GameError("INVALID_SESSION", "état global incohérent", validation.issues);
      }
      this.commands = commands;
      this.economy = economy;
      return clone(result);
    };

    if (!spec.destructive) {
      return commit(null, { attempt, observation: observeSurface(this.context, request.cell, this.terrain) });
    }

    const plan = samplingPlan(this.context.state.geology, request.cell, spec);
    const rng = prospectionRng(this.seed, { cell: request.cell, method: spec.id, attempt });
    const checkpointBytes = await this._beginMutation();
    try {
      const extraction = this.context.state.geology.extractMaterial(request.cell, {
        volume: plan.volume,
        sampleArea: plan.sampleArea,
        period: this.context.period,
        reason: "prospection",
        tool: spec.id,
      });
      if (!(extraction.removedBulkVolume > 0)) {
        throw new GameError("NO_MATERIAL", "aucun matériau effectivement prélevé");
      }
      const sample = {
        bulkVolume: extraction.removedBulkVolume,
        solidVolume: extraction.removedSolidVolume,
        mass: extraction.removedMass,
        goldFine: extraction.removedGoldFine,
        goldCoarse: extraction.removedGoldCoarse,
      };
      const { totalDepth, bins } = binRemovedStrata(extraction.removedStrata, spec.binDepth);
      const intervals = measureBins(bins, { sampleArea: plan.sampleArea, rng });
      return commit(sample, {
        attempt,
        model: PROSPECTION_MEASUREMENT.model,
        confidence: PROSPECTION_MEASUREMENT.confidence,
        depthReached: totalDepth,
        sampleVolume: extraction.removedBulkVolume,
        intervals,
        interpretation: interpretIntervals(intervals),
      });
    } catch (error) {
      try {
        await this._rollbackMutation(checkpointBytes);
      } catch (rollbackError) {
        throw new GameError("ROLLBACK_FAILED", "rollback de la prospection impossible", {
          cause: rollbackError.message,
        });
      }
      throw error;
    }
  }

  getPublicEconomy() {
    return { ...this.economy };
  }

  // Rapports de prospection publics, du plus ancien au plus récent.
  getPublicProspectReports(cell = null) {
    const reports = [];
    for (const record of this.commands.values()) {
      if (record.type !== "prospect") continue;
      if (cell != null && record.request.cell !== cell) continue;
      reports.push(clone(record.result));
    }
    return reports;
  }

  // Matière et or exacts retirés par les prélèvements de prospection (interne).
  prospectionSampleTotalsExact() {
    const totals = emptyUnits();
    for (const record of this.commands.values()) {
      if (record.type !== "prospect" || !record.sample) continue;
      const units = materialUnits(record.sample);
      for (const metric of MATERIAL_METRICS) totals[metric] += units[metric];
    }
    return totals;
  }

  getCommandResult(commandId) {
    const record = this.commands.get(commandId);
    return record ? clone(record.result) : null;
  }

  getPublicLot(lotId) {
    return this.lotLedger.getPublicLot(lotId);
  }

  getPublicLots() {
    return this.lotLedger.getPublicLots();
  }

  getPublicStocks() {
    return this.lotLedger.getPublicStocks();
  }

  getPublicInventory() {
    const totals = this.lotLedger.totals();
    return {
      bulkVolume: totals.bulkVolume,
      solidVolume: totals.solidVolume,
      mass: totals.mass,
    };
  }

  snapshot() {
    return this._enqueue(() => this._snapshotNow());
  }

  async _snapshotNow() {
    const common = {
      format: GAME_EXTRACTION_SNAPSHOT_FORMAT,
      seed: this.seed,
      economy: { ...this.economy },
      lots: this.lotLedger.snapshot(),
      commands: Array.from(this.commands, ([commandId, record]) => recordSnapshot(commandId, record)),
    };
    if (this.world) {
      return { ...common, version: GAME_EXTRACTION_SNAPSHOT_VERSION, world: { ...this.world } };
    }
    const checkpoint = await serializeCheckpoint(captureCheckpoint(this.context));
    return {
      format: GAME_EXTRACTION_SNAPSHOT_FORMAT,
      version: GAME_EXTRACTION_SNAPSHOT_CHECKPOINT_VERSION,
      seed: this.seed,
      checkpoint: bytesToBase64(checkpoint),
      economy: { ...this.economy },
      lots: this.lotLedger.snapshot(),
      commands: Array.from(this.commands, ([commandId, record]) => recordSnapshot(commandId, record)),
    };
  }

  static async fromSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== "object" ||
        snapshot.format !== GAME_EXTRACTION_SNAPSHOT_FORMAT ||
        !GAME_EXTRACTION_SNAPSHOT_READABLE_VERSIONS.includes(snapshot.version) ||
        !Array.isArray(snapshot.commands)) {
      throw new GameError("INVALID_SNAPSHOT", "snapshot de session invalide");
    }
    const seed = validateSeed(snapshot.seed);
    let context;
    let world = null;
    let terrain = null;
    if (snapshot.version >= 4) {
      // Monde régénéré depuis son descripteur ; journal rejoué plus bas.
      try {
        world = normalizeGameWorld(snapshot.world);
        ({ context, terrain } = regenerateGameWorldWithTerrain(world));
      } catch (error) {
        throw new GameError("INVALID_SNAPSHOT", "monde sauvegardé invalide", {
          code: error.code,
          message: error.message,
        });
      }
    } else {
      const bytes = base64ToBytes(snapshot.checkpoint);
      try {
        context = await restoreCheckpoint(bytes);
      } catch (error) {
        throw new GameError("INVALID_SNAPSHOT", "checkpoint V2 invalide", {
          code: error.code,
          message: error.message,
        });
      }
    }
    if (context.phase !== "afterM3") {
      throw new GameError("INVALID_SNAPSHOT", "frontière V2 incompatible");
    }
    const lotLedger = GameLotLedger.fromSnapshot(snapshot.lots);
    const commands = new Map();
    for (const record of snapshot.commands) {
      if (!record || typeof record !== "object") {
        throw new GameError("INVALID_SNAPSHOT", "commande enregistrée invalide");
      }
      const commandId = record.commandId;
      if (typeof commandId !== "string" || commandId.trim().length === 0 ||
          commands.has(commandId)) {
        throw new GameError("INVALID_SNAPSHOT", "identifiant enregistré invalide/dupliqué");
      }
      // Version 1 : extractions seules, sans champ `type`.
      const type = snapshot.version === 1 ? (record.type === undefined ? "extract" : null) : record.type;
      if (!COMMAND_TYPES.has(type)) {
        throw new GameError("INVALID_SNAPSHOT", "type de commande enregistré invalide");
      }
      assertNoPublicGold(record.result);
      if (!record.result || typeof record.result !== "object") {
        throw new GameError("INVALID_SNAPSHOT", "résultat enregistré incohérent");
      }
      if (type === "prospect") {
        if (snapshot.version < 3) {
          throw new GameError("INVALID_SNAPSHOT", "prospection absente des versions 1 et 2");
        }
        if (!Number.isSafeInteger(record.attempt) || record.attempt < 1) {
          throw new GameError("INVALID_SNAPSHOT", "rang de prospection invalide");
        }
        commands.set(commandId, {
          type,
          request: normalizeProspectRequest(record.request, context),
          attempt: record.attempt,
          sample: record.sample === null ? null : normalizeMaterial(STOCK.GRAVEL, record.sample),
          result: clone(record.result),
        });
        continue;
      }
      if (typeof record.result.lotId !== "string" || !lotLedger._internalLot(record.result.lotId)) {
        throw new GameError("INVALID_SNAPSHOT", "résultat enregistré incohérent");
      }
      if (type === "dump") {
        if (snapshot.version < 5 || !world) {
          throw new GameError("INVALID_SNAPSHOT", "déversement absent avant la version 5");
        }
        commands.set(commandId, {
          type,
          request: normalizeDumpRequest(record.request, context),
          placement: normalizePlacement(record.placement, context),
          result: clone(record.result),
        });
        continue;
      }
      if (type === "extract") {
        commands.set(commandId, {
          type,
          request: normalizeRequest(record.request, context),
          metrics: normalizeMaterial(STOCK.GRAVEL, record.metrics),
          result: clone(record.result),
        });
      } else {
        if (record.goldLotId !== null && typeof record.goldLotId !== "string") {
          throw new GameError("INVALID_SNAPSHOT", "lot d'or enregistré invalide");
        }
        commands.set(commandId, {
          type,
          request: normalizeWashRequest(record.request),
          recovered: normalizeRecovered(record.recovered),
          goldLotId: record.goldLotId,
          result: clone(record.result),
        });
      }
    }
    if (world) replayWorldCommands(context, commands);
    const session = Object.create(ExtractionSession.prototype);
    session.seed = seed;
    session.world = world;
    session.terrain = terrain;
    session.context = context;
    session.lotLedger = lotLedger;
    session.commands = commands;
    // Versions 1 et 2 : trésorerie et calendrier initiaux (décision 03C).
    session.economy = snapshot.version >= 3 ?
      normalizeEconomy(snapshot.economy) :
      { treasury: START_TREASURY, day: START_DAY };
    session.assertValid();
    return session;
  }

  restore(snapshot) {
    return this._enqueue(async () => {
      const candidate = await ExtractionSession.fromSnapshot(snapshot);
      this.seed = candidate.seed;
      this.world = candidate.world;
      this.terrain = candidate.terrain;
      this.context = candidate.context;
      this.lotLedger = candidate.lotLedger;
      this.commands = candidate.commands;
      this.economy = candidate.economy;
      return this;
    });
  }

  validate() {
    const result = this._validate(this.commands);
    return result;
  }

  assertValid() {
    const result = this.validate();
    if (!result.ok) {
      throw new GameError("INVALID_SESSION", "session invalide", result.issues);
    }
  }

  // `touchedCells` (GRM-GEO-04B1, D-29) : en mode « monde », une commande ne
  // revalide que les colonnes qu'elle a modifiées ; le contrôle structurel
  // complet (`validateCheckpoint`, proportionnel à la carte) reste fait à la
  // création, au chargement et sur appel de `validate()`.
  _validate(commands, economy = this.economy, touchedCells = null, checkpointChecked = false) {
    const issues = [];
    if (checkpointChecked) {
      // Contrôle structurel complet déjà fait sur ce même contexte, inchangé.
    } else if (this.world && touchedCells !== null) {
      for (const cell of touchedCells) issues.push(...columnIssues(this.context, cell));
    } else {
      try {
        validateCheckpoint(this.context);
      } catch (error) {
        issues.push({ type: "checkpoint", code: error.code, message: error.message });
      }
    }
    try {
      const lotValidation = this.lotLedger.validate();
      if (!lotValidation.ok) issues.push({ type: "lots", issues: lotValidation.issues });
    } catch (error) {
      issues.push({ type: "lots", code: error.code, message: error.message });
    }
    const sample = this.context.state.geology.budgets.sample;
    let extractionCount = 0;
    let prospectSampleCount = 0;
    const commandUnits = emptyUnits();
    const removedNumbers = Object.fromEntries(MATERIAL_METRICS.map((metric) => [metric, 0]));
    const washedLots = new Set();
    const goldLots = new Set();
    // GRM-GEO-05 : déversements (remblais) attendus dans la géologie.
    const dumpedLots = new Set();
    const returned = { count: 0, bulkVolume: 0, solidVolume: 0, goldFine: 0, goldCoarse: 0 };
    const ledger = { treasury: START_TREASURY, day: START_DAY, attempts: new Map() };
    for (const [commandId, record] of commands) {
      if (typeof commandId !== "string" || commandId.trim().length === 0) {
        issues.push({ type: "commandId" });
      }
      try {
        assertNoPublicGold(record.result);
        if (!record.result || typeof record.result !== "object") {
          issues.push({ type: "commandResult", commandId });
          continue;
        }
        if (record.type === "prospect") {
          issues.push(...this._prospectRecordIssues(commandId, record, ledger));
          if (record.sample) {
            prospectSampleCount++;
            for (const metric of MATERIAL_METRICS) removedNumbers[metric] += record.sample[metric];
          }
          continue;
        }
        if (typeof record.result.lotId !== "string") {
          issues.push({ type: "commandResult", commandId });
          continue;
        }
        if (record.type === "extract") {
          extractionCount++;
          const request = normalizeRequest(record.request, this.context);
          if (requestKey("extract", request) !== requestKey("extract", record.request)) {
            issues.push({ type: "request", commandId });
          }
          const metrics = normalizeMaterial(STOCK.GRAVEL, record.metrics);
          const units = materialUnits(metrics);
          for (const metric of MATERIAL_METRICS) {
            commandUnits[metric] += units[metric];
            removedNumbers[metric] += metrics[metric];
          }
          const lot = this.lotLedger._internalLot(record.result.lotId);
          if (!lot || lot.location === STOCK.RECOVERED_GOLD) {
            issues.push({ type: "commandResult", commandId });
          }
        } else if (record.type === "wash") {
          issues.push(...this._washRecordIssues(commandId, record, washedLots, goldLots));
        } else if (record.type === "dump") {
          issues.push(...this._dumpRecordIssues(commandId, record, dumpedLots, returned));
        } else {
          issues.push({ type: "commandType", commandId });
        }
      } catch (error) {
        issues.push({ type: "command", commandId, code: error.code, message: error.message });
      }
    }
    // Tout prélèvement géologique provient d'une extraction ou d'une
    // prospection destructive enregistrée, avec les mêmes quantités (P2-6,
    // P2-8). Le budget géologique est un cumul flottant : tolérance relative.
    if (sample.count !== extractionCount + prospectSampleCount) {
      issues.push({ type: "commandCount", value: sample.count,
        expected: extractionCount + prospectSampleCount });
    }
    for (const metric of MATERIAL_METRICS) {
      const budget = sample[SAMPLE_BUDGET_FIELDS[metric]];
      const recorded = removedNumbers[metric];
      if (!(Math.abs(budget - recorded) <= 1e-9 * Math.max(1, Math.abs(recorded)))) {
        issues.push({ type: "sampleBudget", metric });
      }
    }
    // Trésorerie et calendrier : entièrement dérivés des prospections.
    let normalizedEconomy = null;
    try {
      normalizedEconomy = normalizeEconomy(economy);
    } catch {
      issues.push({ type: "economy" });
    }
    if (normalizedEconomy && (normalizedEconomy.treasury !== ledger.treasury ||
        normalizedEconomy.day !== ledger.day)) {
      issues.push({ type: "economy" });
    }
    // Complétude : tout lot de résidus provient d'un lavage enregistré, et tout
    // lot d'or est référencé par exactement une commande de lavage.
    // Remblais : la géologie a reçu exactement les déversements enregistrés.
    const geologyReturned = this.context.state.geology.budgets.returned ??
      { count: 0, bulkVolume: 0, solidVolume: 0, goldFine: 0, goldCoarse: 0 };
    for (const key of Object.keys(returned)) {
      const expected = returned[key], actual = geologyReturned[key];
      if (!(Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)))) {
        issues.push({ type: "returnedBudget", key, value: actual, expected });
      }
    }
    for (const lot of this.lotLedger._internalLots()) {
      if (lot.location === STOCK.PLACED && !dumpedLots.has(lot.id)) {
        issues.push({ type: "unrecordedDump", lotId: lot.id });
      }
      if (originLocation(lot) === STOCK.TAILINGS && !washedLots.has(lot.id)) {
        issues.push({ type: "unrecordedWash", lotId: lot.id });
      }
      if (lot.location === STOCK.RECOVERED_GOLD && !goldLots.has(lot.id)) {
        issues.push({ type: "unrecordedGold", lotId: lot.id });
      }
    }
    const lotExact = this.lotLedger.totalsExact().total;
    const initialExact = this.lotLedger.initialTotalsExact();
    for (const metric of MATERIAL_METRICS) {
      if (commandUnits[metric] !== lotExact[metric]) {
        issues.push({ type: "commandDebit", metric, value: commandUnits[metric], expected: lotExact[metric] });
      }
      if (initialExact[metric] !== commandUnits[metric]) {
        issues.push({ type: "commandEntry", metric, value: initialExact[metric], expected: commandUnits[metric] });
      }
    }
    return { ok: issues.length === 0, issues };
  }

  _prospectRecordIssues(commandId, record, ledger) {
    const issues = [];
    const request = normalizeProspectRequest(record.request, this.context);
    if (requestKey("prospect", request) !== requestKey("prospect", record.request)) {
      issues.push({ type: "request", commandId });
    }
    const spec = prospectionMethod(request.method);
    const key = `${request.cell}/${request.method}`;
    const attempt = (ledger.attempts.get(key) ?? 0) + 1;
    ledger.attempts.set(key, attempt);
    if (record.attempt !== attempt) issues.push({ type: "prospectAttempt", commandId });
    if (spec.destructive !== (record.sample !== null)) {
      issues.push({ type: "prospectSample", commandId });
    } else if (record.sample) {
      normalizeMaterial(STOCK.GRAVEL, record.sample);
    }
    const dayStart = ledger.day;
    ledger.treasury -= spec.cost;
    ledger.day += spec.days;
    if (ledger.treasury < 0) issues.push({ type: "prospectFunds", commandId });
    const result = record.result;
    if (result.status !== "prospected" || result.commandId !== commandId ||
        result.cell !== request.cell || result.method !== spec.id ||
        result.cost !== spec.cost || result.days !== spec.days ||
        result.dayStart !== dayStart || result.dayEnd !== ledger.day ||
        result.treasury !== ledger.treasury ||
        !result.report || result.report.attempt !== attempt) {
      issues.push({ type: "commandResult", commandId });
    }
    return issues;
  }

  // GRM-GEO-05 : un déversement désigne un lot déversé une seule fois, aux
  // cellules enregistrées, avec tout son or et son volume foisonné.
  _dumpRecordIssues(commandId, record, dumpedLots, returned) {
    const issues = [];
    const request = normalizeDumpRequest(record.request, this.context);
    if (requestKey("dump", request) !== requestKey("dump", record.request)) {
      issues.push({ type: "request", commandId });
    }
    const lot = this.lotLedger._internalLot(request.lotId);
    const cells = record.placement.map((p) => p.cell);
    if (!lot || lot.location !== STOCK.PLACED || !DUMP.sources.includes(lot.provenance.placedFrom) ||
        JSON.stringify(lot.provenance.placedCells) !== JSON.stringify(cells)) {
      issues.push({ type: "dumpLot", commandId });
    }
    if (dumpedLots.has(request.lotId)) issues.push({ type: "duplicateDump", commandId });
    dumpedLots.add(request.lotId);
    let bulk = 0, fine = 0, coarse = 0;
    for (const p of record.placement) {
      const volume = p.thickness * this.context.state.geology.cellArea;
      returned.count++;
      returned.bulkVolume += volume;
      returned.solidVolume += volume * (1 - Math.fround(p.porosity));
      returned.goldFine += p.goldFine;
      returned.goldCoarse += p.goldCoarse;
      bulk += volume;
      fine += p.goldFine;
      coarse += p.goldCoarse;
    }
    if (lot) {
      const close = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
      if (!close(bulk, lot.metrics.bulkVolume * DUMP.bulking) ||
          !close(fine, lot.metrics.goldFine) || !close(coarse, lot.metrics.goldCoarse)) {
        issues.push({ type: "dumpBalance", commandId });
      }
    }
    const result = record.result;
    if (result.status !== "dumped" || result.commandId !== commandId || result.lotId !== request.lotId ||
        result.cell !== request.cell || JSON.stringify(result.cells) !== JSON.stringify(cells)) {
      issues.push({ type: "commandResult", commandId });
    }
    return issues;
  }

  _washRecordIssues(commandId, record, washedLots, goldLots) {
    const issues = [];
    const request = normalizeWashRequest(record.request);
    if (requestKey("wash", request) !== requestKey("wash", record.request)) {
      issues.push({ type: "request", commandId });
    }
    const recovered = normalizeRecovered(record.recovered);
    const recipe = WASH_RECIPES[request.recipeId];
    const lot = this.lotLedger._internalLot(request.lotId);
    if (!lot || originLocation(lot) !== recipe.output || lot.provenance.treatment !== recipe.id) {
      issues.push({ type: "washLot", commandId });
    }
    if (washedLots.has(request.lotId)) issues.push({ type: "duplicateWash", commandId });
    washedLots.add(request.lotId);
    const hasGold = recovered.goldFine > 0 || recovered.goldCoarse > 0;
    if (hasGold) {
      const gold = typeof record.goldLotId === "string" ?
        this.lotLedger._internalLot(record.goldLotId) : null;
      if (!gold || gold.location !== STOCK.RECOVERED_GOLD ||
          gold.provenance.parentLotId !== request.lotId ||
          gold.metrics.goldFine !== recovered.goldFine ||
          gold.metrics.goldCoarse !== recovered.goldCoarse) {
        issues.push({ type: "washGold", commandId });
      } else {
        if (goldLots.has(record.goldLotId)) issues.push({ type: "duplicateGold", commandId });
        goldLots.add(record.goldLotId);
      }
    } else if (record.goldLotId !== null) {
      issues.push({ type: "washGold", commandId });
    }
    const result = record.result;
    if (result.status !== "washed" || result.commandId !== commandId ||
        result.lotId !== request.lotId || result.recipeId !== request.recipeId ||
        result.recoveredGrams !== recovered.goldFine + recovered.goldCoarse) {
      issues.push({ type: "commandResult", commandId });
    }
    return issues;
  }

  _validateContext() {
    if (!this.context || this.context.phase !== "afterM3") {
      throw new GameError("INVALID_SESSION", "contexte V2 afterM3 requis");
    }
    try {
      validateCheckpoint(this.context);
    } catch (error) {
      throw new GameError("INVALID_SESSION", "contexte V2 invalide", {
        code: error.code,
        message: error.message,
      });
    }
  }
}
