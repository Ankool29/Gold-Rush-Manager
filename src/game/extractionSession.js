import {
  MATERIAL_METRICS,
  STOCK,
  GAME_EXTRACTION_SNAPSHOT_FORMAT,
  GAME_EXTRACTION_SNAPSHOT_VERSION,
} from "./constants.js";
import { GameError } from "./errors.js";
import { GameLotLedger } from "./lots.js";
import { materialUnits, normalizeMaterial } from "./ledger.js";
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

function requestKey(request) {
  return JSON.stringify(request);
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

export class ExtractionSession {
  constructor({ context, seed = "extraction" } = {}) {
    this.seed = validateSeed(seed);
    this.context = context;
    this._validateContext();
    const sample = this.context.state.geology.budgets.sample;
    if (sample.count !== 0 || sample.removedBulkVolume !== 0 ||
        sample.removedSolidVolume !== 0 || sample.removedMass !== 0 ||
        sample.removedGoldFine !== 0 || sample.removedGoldCoarse !== 0) {
      throw new GameError("INVALID_SESSION", "session initiale avec prélèvements existants");
    }
    this.lotLedger = new GameLotLedger();
    this.commands = new Map();
    this.assertValid();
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
      if (requestKey(existing.request) !== requestKey(request)) {
        throw new GameError("IDEMPOTENCY_CONFLICT", "identifiant de commande réutilisé");
      }
      return clone(existing.result);
    }

    const checkpointBytes = await serializeCheckpoint(captureCheckpoint(this.context));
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
        request: clone(request),
        metrics: clone(metrics),
        result: clone(result),
      });
      const validation = this._validate(commands);
      if (!validation.ok) {
        throw new GameError("INVALID_SESSION", "état global incohérent", validation.issues);
      }
      this.commands = commands;
      return clone(result);
    } catch (error) {
      try {
        this.context = await restoreCheckpoint(checkpointBytes);
        this.lotLedger = GameLotLedger.fromSnapshot(lotsBefore);
      } catch (rollbackError) {
        throw new GameError("ROLLBACK_FAILED", "rollback global impossible", {
          cause: rollbackError.message,
        });
      }
      throw error;
    }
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
    const checkpoint = await serializeCheckpoint(captureCheckpoint(this.context));
    return {
      format: GAME_EXTRACTION_SNAPSHOT_FORMAT,
      version: GAME_EXTRACTION_SNAPSHOT_VERSION,
      seed: this.seed,
      checkpoint: bytesToBase64(checkpoint),
      lots: this.lotLedger.snapshot(),
      commands: Array.from(this.commands, ([commandId, record]) => ({
        commandId,
        request: clone(record.request),
        metrics: clone(record.metrics),
        result: clone(record.result),
      })),
    };
  }

  static async fromSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== "object" ||
        snapshot.format !== GAME_EXTRACTION_SNAPSHOT_FORMAT ||
        snapshot.version !== GAME_EXTRACTION_SNAPSHOT_VERSION ||
        !Array.isArray(snapshot.commands)) {
      throw new GameError("INVALID_SNAPSHOT", "snapshot de session invalide");
    }
    const seed = validateSeed(snapshot.seed);
    const bytes = base64ToBytes(snapshot.checkpoint);
    let context;
    try {
      context = await restoreCheckpoint(bytes);
    } catch (error) {
      throw new GameError("INVALID_SNAPSHOT", "checkpoint V2 invalide", {
        code: error.code,
        message: error.message,
      });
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
      const request = normalizeRequest(record.request, context);
      const metrics = normalizeMaterial(STOCK.GRAVEL, record.metrics);
      assertNoPublicGold(record.result);
      if (!record.result || typeof record.result !== "object" ||
          typeof record.result.lotId !== "string" || !lotLedger.getPublicLot(record.result.lotId)) {
        throw new GameError("INVALID_SNAPSHOT", "résultat enregistré incohérent");
      }
      commands.set(commandId, {
        request,
        metrics,
        result: clone(record.result),
      });
    }
    const session = Object.create(ExtractionSession.prototype);
    session.seed = seed;
    session.context = context;
    session.lotLedger = lotLedger;
    session.commands = commands;
    session.assertValid();
    return session;
  }

  restore(snapshot) {
    return this._enqueue(async () => {
      const candidate = await ExtractionSession.fromSnapshot(snapshot);
      this.seed = candidate.seed;
      this.context = candidate.context;
      this.lotLedger = candidate.lotLedger;
      this.commands = candidate.commands;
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

  _validate(commands) {
    const issues = [];
    try {
      validateCheckpoint(this.context);
    } catch (error) {
      issues.push({ type: "checkpoint", code: error.code, message: error.message });
    }
    try {
      const lotValidation = this.lotLedger.validate();
      if (!lotValidation.ok) issues.push({ type: "lots", issues: lotValidation.issues });
    } catch (error) {
      issues.push({ type: "lots", code: error.code, message: error.message });
    }
    const sample = this.context.state.geology.budgets.sample;
    if (sample.count !== commands.size) {
      issues.push({ type: "commandCount", value: sample.count, expected: commands.size });
    }
    const commandUnits = emptyUnits();
    for (const [commandId, record] of commands) {
      if (typeof commandId !== "string" || commandId.trim().length === 0) {
        issues.push({ type: "commandId" });
      }
      try {
        const request = normalizeRequest(record.request, this.context);
        if (requestKey(request) !== requestKey(record.request)) issues.push({ type: "request", commandId });
        const metrics = normalizeMaterial(STOCK.GRAVEL, record.metrics);
        const units = materialUnits(metrics);
        for (const metric of MATERIAL_METRICS) commandUnits[metric] += units[metric];
        assertNoPublicGold(record.result);
        if (!record.result || typeof record.result !== "object" ||
            typeof record.result.lotId !== "string" ||
            !this.lotLedger.getPublicLot(record.result.lotId)) {
          issues.push({ type: "commandResult", commandId });
        }
      } catch (error) {
        issues.push({ type: "command", commandId, code: error.code, message: error.message });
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
