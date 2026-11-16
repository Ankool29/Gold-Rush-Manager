import {
  MATERIAL_METRICS,
  PHYSICAL_STOCK_LOCATIONS,
  LOT_LOCATIONS,
  STOCK,
  STOCK_LOCATIONS,
  TRANSFER_ROUTES,
  WASH_RECIPES,
  GAME_LOT_SNAPSHOT_FORMAT,
  GAME_LOT_SNAPSHOT_VERSION,
  GAME_LOT_SNAPSHOT_READABLE_VERSIONS,
} from "./constants.js";
import { GameError } from "./errors.js";
import {
  GameLedger,
  materialUnits,
  isProportionalPart,
  isExactPart,
  normalizeMaterial,
  normalizeGoldProduct,
  splitExact,
} from "./ledger.js";

const PHYSICAL_SET = new Set(PHYSICAL_STOCK_LOCATIONS);
const LOT_SET = new Set(LOT_LOCATIONS);
const WASH_OUTPUTS = new Set(Object.values(WASH_RECIPES).map((recipe) => recipe.output));

// GRM-GEO-05 (D-34) : un lot déversé garde la trace de son stock d'origine
// (gravier ou résidus) ; les contrôles de lavage portent sur ce stock.
export function originLocation(lot) {
  return lot.location === STOCK.PLACED ? lot.provenance?.placedFrom ?? null : lot.location;
}
const FORBIDDEN_PROVENANCE_KEYS = new Set(["goldFine", "goldCoarse", "metrics"]);

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function emptyMetrics() {
  return Object.fromEntries(MATERIAL_METRICS.map((metric) => [metric, 0]));
}

function emptyUnits() {
  return Object.fromEntries(MATERIAL_METRICS.map((metric) => [metric, 0n]));
}

function addUnits(target, metrics) {
  const units = materialUnits(metrics);
  for (const metric of MATERIAL_METRICS) target[metric] += units[metric];
}

function lotUnits(lots) {
  const byLocation = Object.fromEntries(
    LOT_LOCATIONS.map((location) => [location, emptyUnits()])
  );
  const total = emptyUnits();
  for (const lot of lots.values()) {
    const units = materialUnits(lot.metrics);
    for (const metric of MATERIAL_METRICS) {
      byLocation[lot.location][metric] += units[metric];
      total[metric] += units[metric];
    }
  }
  return { byLocation, total };
}

function aggregateView(lots) {
  const stocks = Object.fromEntries(
    STOCK_LOCATIONS.map((location) => [location, emptyMetrics()])
  );
  for (const lot of lots.values()) {
    const target = stocks[lot.location];
    for (const metric of MATERIAL_METRICS) target[metric] += lot.metrics[metric];
  }
  for (const location of STOCK_LOCATIONS) {
    for (const metric of MATERIAL_METRICS) {
      if (!Number.isFinite(stocks[location][metric])) {
        throw new GameError("NON_FINITE_VIEW", `vue non finie: ${location}/${metric}`);
      }
    }
  }
  return stocks;
}

function buildView(lots) {
  const stocks = aggregateView(lots);
  try {
    return new GameLedger({ initialStocks: stocks });
  } catch (error) {
    throw new GameError("INVALID_LOT_VIEW", "vue agrégée invalide", {
      code: error.code,
      issues: error.details,
    });
  }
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

function recipeFor(recipeId) {
  if (typeof recipeId !== "string" || !Object.hasOwn(WASH_RECIPES, recipeId)) {
    throw new GameError("UNKNOWN_RECIPE", `recette inconnue: ${recipeId}`);
  }
  return WASH_RECIPES[recipeId];
}

function normalizeLotMetrics(location, metrics) {
  if (PHYSICAL_SET.has(location)) return normalizeMaterial(location, metrics);
  if (location === STOCK.RECOVERED_GOLD) return normalizeGoldProduct(location, metrics);
  throw new GameError("UNKNOWN_STOCK", `stock de lot invalide: ${location}`);
}

function normalizeLot(input, { allowMissingId = false } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new GameError("INVALID_LOT", "lot invalide");
  }
  let id = null;
  if (input.id != null) id = validateId(input.id);
  else if (!allowMissingId) throw new GameError("INVALID_LOT_ID", "identifiant requis");
  if (!LOT_SET.has(input.location)) {
    throw new GameError("UNKNOWN_STOCK", `stock de lot invalide: ${input.location}`);
  }
  const metrics = normalizeLotMetrics(input.location, input.metrics);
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

function parseInitialUnits(value) {
  if (value == null) return null;
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new GameError("INVALID_SNAPSHOT", "totaux exacts invalides");
  }
  const result = emptyUnits();
  for (const metric of MATERIAL_METRICS) {
    const raw = value[metric];
    if (typeof raw !== "string" || !/^(0|[1-9][0-9]*)$/.test(raw)) {
      throw new GameError("INVALID_SNAPSHOT", `total exact invalide: ${metric}`);
    }
    result[metric] = BigInt(raw);
  }
  return result;
}

export class GameLotLedger {
  constructor({ lots = [] } = {}) {
    this.lots = new Map();
    this.nextLotId = 1;
    this.initialUnits = emptyUnits();
    this.ledger = buildView(this.lots);
    for (const lot of lots) this.registerLot(lot);
    this.assertValid();
  }

  static fromSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== "object" ||
        snapshot.format !== GAME_LOT_SNAPSHOT_FORMAT ||
        !GAME_LOT_SNAPSHOT_READABLE_VERSIONS.includes(snapshot.version) ||
        !Number.isSafeInteger(snapshot.nextLotId) || snapshot.nextLotId < 1 ||
        !Array.isArray(snapshot.lots)) {
      throw new GameError("INVALID_SNAPSHOT", "snapshot de lots invalide");
    }
    const lots = new Map();
    for (const raw of snapshot.lots) {
      const lot = normalizeLot(raw);
      if (lots.has(lot.id)) throw new GameError("DUPLICATE_LOT_ID", `lot dupliqué: ${lot.id}`);
      lots.set(lot.id, lot);
    }
    const exact = lotUnits(lots);
    const storedInitial = parseInitialUnits(snapshot.initialUnits);
    const initialUnits = storedInitial ?? exact.total;
    for (const metric of MATERIAL_METRICS) {
      if (initialUnits[metric] !== exact.total[metric]) {
        throw new GameError("INVALID_LOT_LEDGER", "conservation des entrées invalide");
      }
    }
    if (!snapshot.ledger) throw new GameError("INVALID_SNAPSHOT", "ledger agrégé absent");
    const storedLedger = GameLedger.fromSnapshot(snapshot.ledger);
    let ledger;
    try {
      ledger = buildView(lots);
    } catch (error) {
      throw new GameError("INVALID_LOT_LEDGER", "vue agrégée invalide", error.details);
    }
    if (JSON.stringify(storedLedger.stocks) !== JSON.stringify(ledger.stocks)) {
      throw new GameError("INVALID_LOT_LEDGER", "vue agrégée incohérente");
    }
    const result = Object.create(GameLotLedger.prototype);
    result.lots = lots;
    result.ledger = ledger;
    result.nextLotId = snapshot.nextLotId;
    result.initialUnits = initialUnits;
    result.assertValid();
    return result;
  }

  snapshot() {
    return {
      format: GAME_LOT_SNAPSHOT_FORMAT,
      version: GAME_LOT_SNAPSHOT_VERSION,
      nextLotId: this.nextLotId,
      ledger: this.ledger.snapshot(),
      initialUnits: Object.fromEntries(
        MATERIAL_METRICS.map((metric) => [metric, this.initialUnits[metric].toString()])
      ),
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

  totalsExact() {
    return lotUnits(this.lots);
  }

  initialTotalsExact() {
    return { ...this.initialUnits };
  }

  // Vues publiques : uniquement les lots de matériau. Les lots d'or récupéré
  // ne sont exposés que par leur total (getPublicStocks), sans séparation
  // fin/grossier (D-18 amendée).
  getPublicLot(id) {
    const lot = this.lots.get(id);
    return lot && PHYSICAL_SET.has(lot.location) ? publicLot(lot) : null;
  }

  getPublicLots() {
    return Array.from(this.lots.values())
      .filter((lot) => PHYSICAL_SET.has(lot.location))
      .map(publicLot);
  }

  getPublicStocks() {
    const stocks = this.ledger.stocks;
    const physical = Object.fromEntries(PHYSICAL_STOCK_LOCATIONS.map((location) => [location, {
      bulkVolume: stocks[location].bulkVolume,
      solidVolume: stocks[location].solidVolume,
      mass: stocks[location].mass,
    }]));
    const gold = stocks[STOCK.RECOVERED_GOLD];
    return { physical, recoveredGoldGrams: gold.goldFine + gold.goldCoarse };
  }

  // Accès internes (session, sauvegarde) : contiennent l'or, jamais publics.
  _internalLot(id) {
    const lot = this.lots.get(id);
    return lot ? clone(lot) : null;
  }

  _internalLots() {
    return Array.from(this.lots.values(), clone);
  }

  registerLot(input = {}) {
    const normalized = normalizeLot(input, { allowMissingId: true });
    if (!PHYSICAL_SET.has(normalized.location)) {
      throw new GameError("UNKNOWN_STOCK", `entrée physique requise: ${normalized.location}`);
    }
    const nextLotIdBefore = this.nextLotId;
    const id = normalized.id ?? this._allocateId();
    if (this.lots.has(id)) throw new GameError("DUPLICATE_LOT_ID", `lot dupliqué: ${id}`);
    const lot = { ...normalized, id };
    const candidateLots = new Map(this.lots);
    candidateLots.set(id, lot);
    const candidateInitial = { ...this.initialUnits };
    addUnits(candidateInitial, lot.metrics);
    let ledger;
    try {
      ledger = buildView(candidateLots);
    } catch (error) {
      this.nextLotId = nextLotIdBefore;
      throw error;
    }
    this._commit(candidateLots, candidateInitial, ledger);
    return publicLot(lot);
  }

  transferLot({ id, to, metrics = null, newLotId = null } = {}) {
    validateId(id);
    const lot = this.lots.get(id);
    if (!lot) throw new GameError("UNKNOWN_LOT", `lot inconnu: ${id}`);
    if (!PHYSICAL_SET.has(lot.location)) {
      throw new GameError("UNSUPPORTED_TRANSFER", "transport physique uniquement");
    }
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
    const candidateLots = new Map(this.lots);
    candidateLots.set(lot.id, { ...lot, metrics: remainder });
    const newLot = {
      id: targetId,
      location: to,
      metrics: moved,
      provenance: { ...clone(lot.provenance), parentLotId: lot.id },
    };
    candidateLots.set(targetId, newLot);
    let ledger;
    try {
      ledger = buildView(candidateLots);
    } catch (error) {
      this.nextLotId = nextLotIdBefore;
      throw error;
    }
    this._commit(candidateLots, this.initialUnits, ledger);
    return {
      parentLotId: lot.id,
      lot: publicLot(newLot),
      from: lot.location,
      to,
      split: true,
    };
  }

  // Lavage d'un lot entier (GRM-GAME-03A). Le lot conserve son identifiant et
  // devient un lot de résidus : volumes et masse inchangés (l'or n'est pas
  // compté dans la masse, D-15.1), or non récupéré conservé dans les résidus.
  // L'or récupéré forme un lot distinct, créé seulement s'il est positif.
  // Retour interne (contient l'or) : la session construit le résultat public.
  washLot({ id, recipeId, goldLotId = null } = {}) {
    validateId(id);
    const recipe = recipeFor(recipeId);
    const lot = this.lots.get(id);
    if (!lot) throw new GameError("UNKNOWN_LOT", `lot inconnu: ${id}`);
    if (lot.location === recipe.output) {
      throw new GameError("LOT_ALREADY_WASHED", `lot déjà lavé: ${id}`);
    }
    if (lot.location !== recipe.input) {
      throw new GameError("INVALID_WASH_SOURCE", `lavage impossible depuis ${lot.location}`);
    }
    const fine = splitExact(lot.metrics.goldFine, recipe.recovery.goldFine);
    const coarse = splitExact(lot.metrics.goldCoarse, recipe.recovery.goldCoarse);
    const tailings = {
      bulkVolume: lot.metrics.bulkVolume,
      solidVolume: lot.metrics.solidVolume,
      mass: lot.metrics.mass,
      goldFine: fine.residue,
      goldCoarse: coarse.residue,
    };
    const recovered = {
      bulkVolume: 0,
      solidVolume: 0,
      mass: 0,
      goldFine: fine.recovered,
      goldCoarse: coarse.recovered,
    };
    const inputUnits = materialUnits(lot.metrics);
    const tailingsUnits = materialUnits(tailings);
    const recoveredUnits = materialUnits(recovered);
    for (const metric of MATERIAL_METRICS) {
      if (tailingsUnits[metric] + recoveredUnits[metric] !== inputUnits[metric]) {
        throw new GameError("NON_EXACT_PROCESS", `lavage non conservatif: ${metric}`);
      }
    }
    const hasGold = recoveredUnits.goldFine + recoveredUnits.goldCoarse > 0n;
    const nextLotIdBefore = this.nextLotId;
    let goldId = null;
    if (hasGold) {
      if (goldLotId == null) goldId = this._allocateId();
      else {
        goldId = validateId(goldLotId);
        if (this.lots.has(goldId)) {
          throw new GameError("DUPLICATE_LOT_ID", `lot dupliqué: ${goldId}`);
        }
      }
    }
    const candidateLots = new Map(this.lots);
    candidateLots.set(id, {
      ...lot,
      location: recipe.output,
      metrics: tailings,
      provenance: { ...clone(lot.provenance), treatment: recipe.id },
    });
    if (hasGold) {
      candidateLots.set(goldId, {
        id: goldId,
        location: STOCK.RECOVERED_GOLD,
        metrics: recovered,
        provenance: { ...clone(lot.provenance), parentLotId: id, treatment: recipe.id },
      });
    }
    let ledger;
    try {
      ledger = buildView(candidateLots);
    } catch (error) {
      this.nextLotId = nextLotIdBefore;
      throw error;
    }
    this._commit(candidateLots, this.initialUnits, ledger);
    return {
      lotId: id,
      goldLotId: goldId,
      recipeId: recipe.id,
      recovered: { goldFine: recovered.goldFine, goldCoarse: recovered.goldCoarse },
    };
  }

  // GRM-GEO-05 (D-34) : lot entier remis en place sur la carte. La
  // provenance enregistre l'origine et les cellules (jamais de quantité d'or).
  placeLot({ id, sources, cells }) {
    validateId(id);
    const lot = this.lots.get(id);
    if (!lot) throw new GameError("UNKNOWN_LOT", `lot inconnu: ${id}`);
    if (!sources.includes(lot.location)) {
      throw new GameError("INVALID_DUMP_SOURCE", `déversement impossible depuis ${lot.location}`);
    }
    if (!Array.isArray(cells) || cells.length === 0 || !cells.every((cell) => Number.isInteger(cell) && cell >= 0)) {
      throw new GameError("INVALID_DUMP", "cellules de déversement invalides");
    }
    const candidateLots = new Map(this.lots);
    candidateLots.set(id, {
      ...lot,
      location: STOCK.PLACED,
      provenance: { ...clone(lot.provenance), placedFrom: lot.location, placedCells: [...cells] },
    });
    this._commit(candidateLots, this.initialUnits, buildView(candidateLots));
    return publicLot(candidateLots.get(id));
  }

  _transferFull(lot, to) {
    const from = lot.location;
    const candidateLots = new Map(this.lots);
    candidateLots.set(lot.id, { ...lot, location: to });
    const ledger = buildView(candidateLots);
    this._commit(candidateLots, this.initialUnits, ledger);
    return { lot: publicLot(candidateLots.get(lot.id)), from, to, split: false };
  }

  _commit(lots, initialUnits, ledger) {
    const previous = {
      lots: this.lots,
      initialUnits: this.initialUnits,
      ledger: this.ledger,
      nextLotId: this.nextLotId,
    };
    this.lots = lots;
    this.initialUnits = initialUnits;
    this.ledger = ledger;
    try {
      this.assertValid();
    } catch (error) {
      this.lots = previous.lots;
      this.initialUnits = previous.initialUnits;
      this.ledger = previous.ledger;
      this.nextLotId = previous.nextLotId;
      throw error;
    }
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
    const exact = lotUnits(this.lots);
    for (const metric of MATERIAL_METRICS) {
      if (exact.total[metric] !== this.initialUnits[metric]) {
        issues.push({ type: "entryConservation", metric,
          value: exact.total[metric], expected: this.initialUnits[metric] });
      }
    }
    const seen = new Set();
    for (const lot of this.lots.values()) {
      if (seen.has(lot.id)) issues.push({ type: "duplicateLotId", id: lot.id });
      seen.add(lot.id);
      try {
        validateId(lot.id);
        normalizeLotMetrics(lot.location, lot.metrics);
        normalizeProvenance(lot.provenance);
      } catch (error) {
        issues.push({ type: "lot", id: lot.id, code: error.code, message: error.message });
      }
    }
    issues.push(...this._treatmentIssues());
    let expected;
    try {
      expected = buildView(this.lots);
    } catch (error) {
      issues.push({ type: "view", code: error.code, message: error.message });
    }
    if (expected) {
      if (JSON.stringify(expected.stocks) !== JSON.stringify(this.ledger.stocks)) {
        issues.push({ type: "viewMismatch" });
      }
      const ledgerValidation = this.ledger.validate();
      if (!ledgerValidation.ok) {
        issues.push({ type: "ledger", issues: ledgerValidation.issues });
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

  // Cohérence structurelle des produits de lavage : un lot de résidus porte
  // une recette connue ; un lot d'or désigne un lot de résidus existant, lavé
  // par la même recette, et chaque lot de résidus a au plus un lot d'or.
  _treatmentIssues() {
    const issues = [];
    const goldParents = new Set();
    for (const lot of this.lots.values()) {
      if (WASH_OUTPUTS.has(originLocation(lot)) &&
          !Object.hasOwn(WASH_RECIPES, lot.provenance?.treatment ?? "")) {
        issues.push({ type: "treatment", id: lot.id });
      }
      if (lot.location !== STOCK.RECOVERED_GOLD) continue;
      const parentId = lot.provenance?.parentLotId;
      const parent = typeof parentId === "string" ? this.lots.get(parentId) : null;
      if (!parent || !WASH_OUTPUTS.has(originLocation(parent)) ||
          parent.provenance?.treatment !== lot.provenance?.treatment) {
        issues.push({ type: "goldParent", id: lot.id });
      } else if (goldParents.has(parentId)) {
        issues.push({ type: "duplicateGoldParent", id: lot.id });
      }
      goldParents.add(parentId);
    }
    return issues;
  }
}
