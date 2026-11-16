import {
  MATERIAL_METRICS,
  STOCK_LOCATIONS,
  PHYSICAL_STOCK_LOCATIONS,
  GOLD_STOCK_LOCATIONS,
  TRANSFER_ROUTES,
  GAME_LEDGER_SNAPSHOT_VERSION,
} from "./constants.js";
import { GameError } from "./errors.js";

const METRIC_SET = new Set(MATERIAL_METRICS);
const LOCATION_SET = new Set(STOCK_LOCATIONS);
const PHYSICAL_SET = new Set(PHYSICAL_STOCK_LOCATIONS);
const GOLD_SET = new Set(GOLD_STOCK_LOCATIONS);
const unitsView = new DataView(new ArrayBuffer(8));

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function emptyMetrics() {
  return Object.fromEntries(MATERIAL_METRICS.map((metric) => [metric, 0]));
}

function binary(value) {
  unitsView.setFloat64(0, value);
  const bits = unitsView.getBigUint64(0);
  const exponent = Number((bits >> 52n) & 2047n);
  const shift = BigInt(exponent ? exponent - 1 : 0);
  return ((bits & ((1n << 52n) - 1n)) | (exponent ? 1n << 52n : 0n)) << shift;
}

function stockUnits(stock) {
  return Object.fromEntries(
    MATERIAL_METRICS.map((metric) => [metric, binary(stock[metric])])
  );
}

function totalUnits(stocks) {
  const totals = Object.fromEntries(MATERIAL_METRICS.map((metric) => [metric, 0n]));
  for (const location of STOCK_LOCATIONS) {
    for (const metric of MATERIAL_METRICS) totals[metric] += binary(stocks[location][metric]);
  }
  return totals;
}

function totalNumbers(stocks) {
  const totals = emptyMetrics();
  for (const location of STOCK_LOCATIONS) {
    for (const metric of MATERIAL_METRICS) totals[metric] += stocks[location][metric];
  }
  return totals;
}

function exactDifference(minuend, subtrahend, amount) {
  const high = minuend - subtrahend;
  const virtual = high - minuend;
  return high === amount &&
    (minuend - (high - virtual)) + (-subtrahend - virtual) === 0;
}

function normalizeMetrics(metrics, context) {
  if (!metrics || typeof metrics !== "object" || Array.isArray(metrics)) {
    throw new GameError("INVALID_METRICS", `${context}: métriques invalides`);
  }
  const normalized = emptyMetrics();
  for (const [key, value] of Object.entries(metrics)) {
    if (!METRIC_SET.has(key)) {
      throw new GameError("INVALID_METRICS", `${context}: métrique inconnue ${key}`);
    }
    if (!Number.isFinite(value) || value < 0) {
      throw new GameError("INVALID_METRICS", `${context}: valeur invalide pour ${key}`);
    }
    normalized[key] = value === 0 ? 0 : value;
  }
  return normalized;
}

function normalizeStocks(stocks, context) {
  if (!stocks || typeof stocks !== "object" || Array.isArray(stocks)) {
    throw new GameError("INVALID_LEDGER", `${context}: stocks invalides`);
  }
  const normalized = Object.fromEntries(
    STOCK_LOCATIONS.map((location) => [location, emptyMetrics()])
  );
  for (const [location, metrics] of Object.entries(stocks)) {
    if (!LOCATION_SET.has(location)) {
      throw new GameError("UNKNOWN_STOCK", `${context}: stock inconnu ${location}`);
    }
    normalized[location] = normalizeMetrics(metrics, `${context}/${location}`);
  }
  return normalized;
}

function aggregateIssues(totals, scope) {
  const issues = [];
  for (const metric of MATERIAL_METRICS) {
    if (!Number.isFinite(totals[metric]) || totals[metric] < 0) {
      issues.push({ type: "nonFiniteTotals", scope, metric, value: totals[metric] });
    }
  }
  return issues;
}

function stockIssues(stocks, initialStocks, initialUnits) {
  const issues = [];
  for (const location of STOCK_LOCATIONS) {
    const stock = stocks[location];
    for (const metric of MATERIAL_METRICS) {
      const value = stock[metric];
      if (!Number.isFinite(value) || value < 0) {
        issues.push({ location, metric, value });
      }
    }
    const goldUnits = binary(stock.goldFine) + binary(stock.goldCoarse);
    const massGramsUnits = binary(stock.mass) * 1000n;
    if (stock.solidVolume > stock.bulkVolume) {
      issues.push({
        location,
        type: "solidAboveBulk",
        solidVolume: stock.solidVolume,
        bulkVolume: stock.bulkVolume,
      });
    }
    if (PHYSICAL_SET.has(location)) {
      const positive = stock.bulkVolume > 0 || stock.solidVolume > 0 ||
        stock.mass > 0 || goldUnits > 0n;
      if (positive) {
        if (!(stock.bulkVolume > 0)) issues.push({ location, type: "physicalBulk" });
        if (!(stock.solidVolume > 0)) issues.push({ location, type: "physicalSolid" });
        if (!(stock.mass > 0)) issues.push({ location, type: "physicalMass" });
        if (goldUnits > massGramsUnits) {
          issues.push({ location, type: "goldAboveMass", goldFine: stock.goldFine,
            goldCoarse: stock.goldCoarse, mass: stock.mass });
        }
      }
    } else if (GOLD_SET.has(location)) {
      if (stock.bulkVolume !== 0 || stock.solidVolume !== 0 || stock.mass !== 0) {
        issues.push({ location, type: "goldStockCarriesPhysicalMaterial" });
      }
    }
  }
  const totals = totalUnits(stocks);
  for (const metric of MATERIAL_METRICS) {
    if (totals[metric] !== initialUnits[metric]) {
      issues.push({
        type: "conservation",
        metric,
        value: totals[metric],
        expected: initialUnits[metric],
      });
    }
  }
  issues.push(...aggregateIssues(totalNumbers(stocks), "totals"));
  issues.push(...aggregateIssues(totalNumbers(initialStocks), "initialTotals"));
  return issues;
}

function routeAllowed(from, to) {
  return TRANSFER_ROUTES.some(([source, destination]) => source === from && destination === to);
}

export function materialUnits(metrics) {
  return stockUnits(metrics);
}

export function isProportionalPart(part, whole) {
  const partUnits = stockUnits(part);
  const wholeUnits = stockUnits(whole);
  if (!(partUnits.bulkVolume > 0n) || !(wholeUnits.bulkVolume > 0n)) return false;
  return MATERIAL_METRICS.every((metric) =>
    partUnits[metric] * wholeUnits.bulkVolume === wholeUnits[metric] * partUnits.bulkVolume
  );
}

export function isExactPart(whole, part) {
  return MATERIAL_METRICS.every((metric) => {
    const amount = part[metric];
    if (amount === 0) return true;
    if (!(amount > 0) || amount > whole[metric]) return false;
    return exactDifference(whole[metric], whole[metric] - amount, amount);
  });
}

// Partage exact d'une quantité `whole` selon un taux de récupération `rate`.
// Trois soustractions : par le lemme de Sterbenz, `recovered + residue` est
// exactement égal à `whole` en binaire, sans perte ni création, et les deux
// parts sont positives ou nulles. Le taux effectif s'écarte de `rate` d'au
// plus un arrondi. Le résultat est vérifié en unités binaires exactes.
export function splitExact(whole, rate) {
  if (!Number.isFinite(whole) || whole < 0) {
    throw new GameError("INVALID_SPLIT", "quantité à partager invalide");
  }
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
    throw new GameError("INVALID_SPLIT", "taux de partage invalide");
  }
  if (whole === 0) return { recovered: 0, residue: 0 };
  const kept = whole - whole * rate;
  const recovered = whole - kept;
  const residue = whole - recovered;
  if (!(recovered >= 0) || !(residue >= 0) ||
      binary(recovered) + binary(residue) !== binary(whole)) {
    throw new GameError("NON_EXACT_SPLIT", "partage non exact");
  }
  return { recovered: recovered === 0 ? 0 : recovered, residue: residue === 0 ? 0 : residue };
}

// Lot d'or récupéré : uniquement de l'or fin/grossier, sans volume ni masse
// de matériau (D-15.1, D-16 amendée).
export function normalizeGoldProduct(location, metrics) {
  if (!GOLD_SET.has(location)) {
    throw new GameError("UNKNOWN_STOCK", `stock d'or requis: ${location}`);
  }
  const normalized = normalizeMetrics(metrics, "lot d'or");
  if (normalized.bulkVolume !== 0 || normalized.solidVolume !== 0 || normalized.mass !== 0) {
    throw new GameError("INVALID_GOLD_LOT", "un lot d'or ne porte ni volume ni masse");
  }
  if (!(binary(normalized.goldFine) + binary(normalized.goldCoarse) > 0n)) {
    throw new GameError("EMPTY_LOT", "lot d'or vide");
  }
  return normalized;
}

export function normalizeMaterial(location, metrics) {
  if (!PHYSICAL_SET.has(location)) {
    throw new GameError("UNKNOWN_STOCK", `stock physique requis: ${location}`);
  }
  const normalized = normalizeMetrics(metrics, "lot");
  if (!MATERIAL_METRICS.some((metric) => normalized[metric] > 0)) {
    throw new GameError("EMPTY_LOT", "lot sans matière");
  }
  const stocks = Object.fromEntries(
    STOCK_LOCATIONS.map((stock) => [stock, emptyMetrics()])
  );
  stocks[location] = normalized;
  const issues = stockIssues(stocks, stocks, totalUnits(stocks));
  if (issues.length) {
    throw new GameError("INVALID_LEDGER", "lot invalide", issues);
  }
  return normalized;
}

export class GameLedger {
  constructor({ initialStocks = {} } = {}) {
    this.initialStocks = normalizeStocks(initialStocks, "initialStocks");
    this.stocks = clone(this.initialStocks);
    this.initialUnits = totalUnits(this.initialStocks);
    this.assertValid();
  }

  static fromSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== "object" ||
        snapshot.version !== GAME_LEDGER_SNAPSHOT_VERSION) {
      throw new GameError("INVALID_SNAPSHOT", "snapshot de ledger invalide");
    }
    const ledger = new GameLedger({ initialStocks: snapshot.initialStocks });
    ledger.stocks = normalizeStocks(snapshot.stocks, "snapshot.stocks");
    ledger.assertValid();
    return ledger;
  }

  snapshot() {
    return {
      version: GAME_LEDGER_SNAPSHOT_VERSION,
      initialStocks: clone(this.initialStocks),
      stocks: clone(this.stocks),
    };
  }

  totals() {
    return totalNumbers(this.stocks);
  }

  initialTotals() {
    return totalNumbers(this.initialStocks);
  }

  validate() {
    const issues = stockIssues(this.stocks, this.initialStocks, this.initialUnits);
    return { ok: issues.length === 0, issues };
  }

  assertValid() {
    const result = this.validate();
    if (!result.ok) {
      throw new GameError("INVALID_LEDGER", "ledger invalide", result.issues);
    }
  }

  creditExtracted({ location, metrics } = {}) {
    const added = normalizeMaterial(location, metrics);
    const candidateInitial = clone(this.initialStocks);
    const candidateStocks = clone(this.stocks);
    for (const metric of MATERIAL_METRICS) {
      const amount = added[metric];
      if (amount === 0) continue;
      const initialBefore = candidateInitial[location][metric];
      const currentBefore = candidateStocks[location][metric];
      const nextInitial = initialBefore + amount;
      const nextCurrent = currentBefore + amount;
      if (!exactDifference(nextInitial, initialBefore, amount) ||
          !exactDifference(nextCurrent, currentBefore, amount)) {
        throw new GameError("NON_EXACT_ENTRY", `entrée non exacte: ${metric}`);
      }
      candidateInitial[location][metric] = nextInitial;
      candidateStocks[location][metric] = nextCurrent;
    }
    const units = totalUnits(candidateInitial);
    const issues = stockIssues(candidateStocks, candidateInitial, units);
    if (issues.length) {
      throw new GameError("INVALID_LEDGER", "entrée produirait un ledger invalide", issues);
    }
    this.initialStocks = candidateInitial;
    this.stocks = candidateStocks;
    this.initialUnits = units;
    return clone(added);
  }

  _move({ from, to, metrics, requireComposition }) {
    if (!LOCATION_SET.has(from)) {
      throw new GameError("UNKNOWN_STOCK", `stock source inconnu: ${from}`);
    }
    if (!LOCATION_SET.has(to)) {
      throw new GameError("UNKNOWN_STOCK", `stock destination inconnu: ${to}`);
    }
    if (from === to) {
      throw new GameError("SAME_STOCK", "source et destination identiques");
    }
    if (!routeAllowed(from, to)) {
      throw new GameError("FORBIDDEN_ROUTE", `transfert interdit: ${from} -> ${to}`);
    }
    if (!PHYSICAL_SET.has(from) || !PHYSICAL_SET.has(to)) {
      throw new GameError("UNSUPPORTED_TRANSFER", "transport physique uniquement");
    }
    const moved = normalizeMetrics(metrics, "transfert");
    const positive = MATERIAL_METRICS.some((metric) => moved[metric] > 0);
    if (!positive) {
      throw new GameError("EMPTY_TRANSFER", "transfert sans matière");
    }
    const source = this.stocks[from];
    for (const metric of MATERIAL_METRICS) {
      if (moved[metric] > source[metric]) {
        throw new GameError("INSUFFICIENT_STOCK", `stock insuffisant: ${from}/${metric}`);
      }
    }
    const sourceUnits = stockUnits(source);
    const movedUnits = stockUnits(moved);
    if (requireComposition) {
      if (!(sourceUnits.bulkVolume > 0n) || !(movedUnits.bulkVolume > 0n)) {
        throw new GameError("INVALID_COMPOSITION", "transport physique sans volume apparent");
      }
      for (const metric of MATERIAL_METRICS) {
        if (movedUnits[metric] * sourceUnits.bulkVolume !==
            sourceUnits[metric] * movedUnits.bulkVolume) {
          throw new GameError("INVALID_COMPOSITION", `composition modifiée: ${metric}`);
        }
      }
    }
    const candidate = clone(this.stocks);
    const candidateSource = candidate[from];
    const candidateDestination = candidate[to];
    for (const metric of MATERIAL_METRICS) {
      const amount = moved[metric];
      if (amount === 0) continue;
      const nextSource = candidateSource[metric] - amount;
      const nextDestination = candidateDestination[metric] + amount;
      if (!exactDifference(candidateSource[metric], nextSource, amount) ||
          !exactDifference(nextDestination, candidateDestination[metric], amount)) {
        throw new GameError("NON_EXACT_TRANSFER", `transfert non exact: ${metric}`);
      }
      candidateSource[metric] = nextSource;
      candidateDestination[metric] = nextDestination;
    }
    const issues = stockIssues(candidate, this.initialStocks, this.initialUnits);
    if (issues.length) {
      throw new GameError("INVALID_LEDGER", "transfert produirait un ledger invalide", issues);
    }
    this.stocks = candidate;
    return clone(moved);
  }

  transfer(args = {}) {
    return this._move({ ...args, requireComposition: true });
  }

  applyLotMovement(args = {}) {
    return this._move({ ...args, requireComposition: false });
  }
}
