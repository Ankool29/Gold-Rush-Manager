import {
  MATERIAL_METRICS,
  PHYSICAL_STOCK_LOCATIONS,
  STOCK_LOCATIONS,
  TRANSFER_ROUTES,
  GAME_LOT_SNAPSHOT_FORMAT,
  GAME_LOT_SNAPSHOT_VERSION,
} from "./constants.js";
import { GameError } from "./errors.js";
import {
  GameLedger,
  materialUnits,
  isProportionalPart,
  isExactPart,
  normalizeMaterial,
} from "./ledger.js";

const PHYSICAL_SET = new Set(PHYSICAL_STOCK_LOCATIONS);
const FORBIDDEN_PROVENANCE_KEYS = new Set(["goldFine", "goldCoarse", "metrics"]);

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function emptyUnits() {
  return Object.fromEntries(MATERIAL_METRICS.map((metric) => [metric, 0n]));
}

function addUnits(target, metrics) {
  const units = materialUnits(metrics);
  for (const metric of MATERIAL_METRICS) target[metric] += units[metric];
}

function validateId(id) {
  if (typeof id !== "string" || id.trim().length === 0) {
    throw new GameError("INVALID_LOT_ID", "identifiant de lot invalide");
  }
  return id;
}

function hasForbiddenProvenanceKey(value) {
  if (Array.isArray(value)) return value.some(hasForbiddenProvenanceKey);
  if (!value || typeof value !== "object") return false;
  for (const [key, entry] of Object.entries(value)) {
    if (FORBIDDEN_PROVENANCE_KEYS.has(key) || hasForbiddenProvenanceKey(entry)) return true;
  }
  return false;
}

function normalizeProvenance(provenance) {
  if (!provenance || typeof provenance !== "object" || Array.isArray(provenance)) {
    throw new GameError("INVALID_PROVENANCE", "provenance de lot invalide");
  }
  if (!Number.isInteger(provenance.cell) || provenance.cell < 0 ||
      !Number.isInteger(provenance.stratum) || provenance.stratum < 0) {
    throw new GameError("INVALID_PROVENANCE", "cellule/strate de provenance invalide");
  }
  for (const key of ["eventId", "period"]) {
    if (provenance[key] != null &&
        (!Number.isInteger(provenance[key]) || provenance[key] < 0)) {
      throw new GameError("INVALID_PROVENANCE", `provenance ${key} invalide`);
    }
  }
  if (hasForbiddenProvenanceKey(provenance)) {
    throw new GameError("INVALID_PROVENANCE", "provenance aurifère interdite");
  }
  try {
    return JSON.parse(JSON.stringify(provenance));
  } catch {
    throw new GameError("INVALID_PROVENANCE", "provenance non sérialisable");
  }
}

function normalizeLot(input, { allowMissingId = false } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new GameError("INVALID_LOT", "lot invalide");
  }
  let id = null;
  if (input.id != null) id = validateId(input.id);
  else if (!allowMissingId) throw new GameError("INVALID_LOT_ID", "identifiant requis");
  if (!PHYSICAL_SET.has(input.location)) {
    throw new GameError("UNKNOWN_STOCK", `stock de lot invalide: ${input.location}`);
  }
  const metrics = normalizeMaterial(input.location, input.metrics);
  const provenance = normalizeProvenance(input.provenance);
  return { id, location: input.location, metrics, provenance };
}

function publicLot(lot) {
  return {
    id: lot.id,
    location: lot.location,
    bulkVolume: lot.metrics.bulkVolume,
    solidVolume: lot.metrics.solidVolume,
    mass: lot.metrics.mass,
    provenance: clone(lot.provenance),
  };
}

export class GameLotLedger {
  constructor({ lots = [] } = {}) {
    this.ledger = new GameLedger();
    this.lots = new Map();
    this.nextLotId = 1;
    for (const lot of lots) this.registerLot(lot);
    this.assertValid();
  }

  static fromSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== "object" ||
        snapshot.format !== GAME_LOT_SNAPSHOT_FORMAT ||
        snapshot.version !== GAME_LOT_SNAPSHOT_VERSION ||
        !Number.isSafeInteger(snapshot.nextLotId) || snapshot.nextLotId < 1 ||
        !Array.isArray(snapshot.lots)) {
      throw new GameError("INVALID_SNAPSHOT", "snapshot de lots invalide");
    }
    const ledger = GameLedger.fromSnapshot(snapshot.ledger);
    const lots = new Map();
    for (const raw of snapshot.lots) {
      const lot = normalizeLot(raw);
      if (lots.has(lot.id)) throw new GameError("DUPLICATE_LOT_ID", `lot dupliqué: ${lot.id}`);
      lots.set(lot.id, lot);
    }
    const result = Object.create(GameLotLedger.prototype);
    result.ledger = ledger;
    result.lots = lots;
    result.nextLotId = snapshot.nextLotId;
    result.assertValid();
    return result;
  }

  snapshot() {
    return {
      format: GAME_LOT_SNAPSHOT_FORMAT,
      version: GAME_LOT_SNAPSHOT_VERSION,
      nextLotId: this.nextLotId,
      ledger: this.ledger.snapshot(),
      lots: Array.from(this.lots.values(), (lot) => ({
        id: lot.id,
        location: lot.location,
        metrics: clone(lot.metrics),
        provenance: clone(lot.provenance),
      })),
    };
  }

  totals() {
    return this.ledger.totals();
  }

  initialTotals() {
    return this.ledger.initialTotals();
  }

  getPublicLot(id) {
    const lot = this.lots.get(id);
    return lot ? publicLot(lot) : null;
  }

  registerLot(input = {}) {
    const normalized = normalizeLot(input, { allowMissingId: true });
    const nextLotIdBefore = this.nextLotId;
    const id = normalized.id ?? this._allocateId();
    if (this.lots.has(id)) throw new GameError("DUPLICATE_LOT_ID", `lot dupliqué: ${id}`);
    const lot = { ...normalized, id };
    const ledgerSnapshot = this.ledger.snapshot();
    try {
      this.ledger.creditExtracted({ location: lot.location, metrics: lot.metrics });
      this.lots.set(id, lot);
      this.assertValid();
    } catch (error) {
      this.lots.delete(id);
      this.ledger = GameLedger.fromSnapshot(ledgerSnapshot);
      this.nextLotId = nextLotIdBefore;
      throw error;
    }
    return publicLot(lot);
  }

  transferLot({ id, to, metrics = null, newLotId = null } = {}) {
    validateId(id);
    const lot = this.lots.get(id);
    if (!lot) throw new GameError("UNKNOWN_LOT", `lot inconnu: ${id}`);
    if (!PHYSICAL_SET.has(to)) throw new GameError("UNKNOWN_STOCK", `stock destination invalide: ${to}`);
    if (lot.location === to) throw new GameError("SAME_STOCK", "source et destination identiques");
    if (!TRANSFER_ROUTES.some(([from, destination]) => from === lot.location && destination === to)) {
      throw new GameError("FORBIDDEN_ROUTE", `transfert interdit: ${lot.location} -> ${to}`);
    }
    if (metrics == null) return this._transferFull(lot, to);
    const moved = normalizeMaterial(lot.location, metrics);
    if (MATERIAL_METRICS.every((metric) => moved[metric] === lot.metrics[metric])) {
      return this._transferFull(lot, to);
    }
    if (!isExactPart(lot.metrics, moved)) {
      throw new GameError("NON_EXACT_TRANSFER", "fraction de lot non exacte");
    }
    if (!isProportionalPart(moved, lot.metrics)) {
      throw new GameError("INVALID_COMPOSITION", "composition du lot modifiée");
    }
    const nextLotIdBefore = this.nextLotId;
    let targetId = newLotId;
    if (targetId == null) targetId = this._allocateId();
    else {
      validateId(targetId);
      if (targetId === lot.id || this.lots.has(targetId)) {
        throw new GameError("DUPLICATE_LOT_ID", `lot dupliqué: ${targetId}`);
      }
    }
    const remainder = Object.fromEntries(
      MATERIAL_METRICS.map((metric) => [metric, lot.metrics[metric] - moved[metric]])
    );
    const newLot = {
      id: targetId,
      location: to,
      metrics: moved,
      provenance: { ...clone(lot.provenance), parentLotId: lot.id },
    };
    const ledgerSnapshot = this.ledger.snapshot();
    const oldMetrics = lot.metrics;
    try {
      this.ledger.applyLotMovement({ from: lot.location, to, metrics: moved });
      lot.metrics = remainder;
      this.lots.set(targetId, newLot);
      this.assertValid();
    } catch (error) {
      this.ledger = GameLedger.fromSnapshot(ledgerSnapshot);
      lot.metrics = oldMetrics;
      this.lots.delete(targetId);
      this.nextLotId = nextLotIdBefore;
      throw error;
    }
    return {
      parentLotId: lot.id,
      lot: publicLot(newLot),
      from: lot.location,
      to,
      split: true,
    };
  }

  _transferFull(lot, to) {
    const from = lot.location;
    const ledgerSnapshot = this.ledger.snapshot();
    try {
      this.ledger.applyLotMovement({ from, to, metrics: lot.metrics });
      lot.location = to;
      this.assertValid();
    } catch (error) {
      this.ledger = GameLedger.fromSnapshot(ledgerSnapshot);
      lot.location = from;
      throw error;
    }
    return { lot: publicLot(lot), from, to, split: false };
  }

  _allocateId() {
    let id;
    do {
      id = `lot-${this.nextLotId++}`;
    } while (this.lots.has(id));
    return id;
  }

  validate() {
    const issues = [];
    const ledgerValidation = this.ledger.validate();
    if (!ledgerValidation.ok) {
      issues.push({ type: "ledger", issues: ledgerValidation.issues });
    }
    const byLocation = Object.fromEntries(
      PHYSICAL_STOCK_LOCATIONS.map((location) => [location, emptyUnits()])
    );
    const total = emptyUnits();
    const seen = new Set();
    for (const lot of this.lots.values()) {
      if (seen.has(lot.id)) issues.push({ type: "duplicateLotId", id: lot.id });
      seen.add(lot.id);
      try {
        validateId(lot.id);
        normalizeMaterial(lot.location, lot.metrics);
        normalizeProvenance(lot.provenance);
      } catch (error) {
        issues.push({ type: "lot", id: lot.id, code: error.code, message: error.message });
        continue;
      }
      addUnits(byLocation[lot.location], lot.metrics);
      addUnits(total, lot.metrics);
    }
    for (const location of STOCK_LOCATIONS) {
      const stocks = materialUnits(this.ledger.stocks[location]);
      const expected = PHYSICAL_SET.has(location)
        ? byLocation[location]
        : emptyUnits();
      for (const metric of MATERIAL_METRICS) {
        if (stocks[metric] !== expected[metric]) {
          issues.push({ type: "stockMismatch", location, metric,
            value: stocks[metric], expected: expected[metric] });
        }
      }
    }
    const initial = emptyUnits();
    for (const location of STOCK_LOCATIONS) {
      addUnits(initial, this.ledger.initialStocks[location]);
    }
    for (const metric of MATERIAL_METRICS) {
      if (initial[metric] !== total[metric]) {
        issues.push({ type: "entryConservation", metric,
          value: initial[metric], expected: total[metric] });
      }
    }
    return { ok: issues.length === 0, issues };
  }

  assertValid() {
    const result = this.validate();
    if (!result.ok) {
      throw new GameError("INVALID_LOT_LEDGER", "lot ledger invalide", result.issues);
    }
  }
}
