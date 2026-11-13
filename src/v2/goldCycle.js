import { checkNumericTotals, requireStock } from "./numericValidation.js";
import {
  EVENT_TYPE,
  GEOMORPHIC_STATUS,
  GOLD_CYCLE_DEFAULTS,
  LITHO,
  PROCESS,
  TERRACE_TYPE,
  TOLERANCE,
} from "./constants.js";

const UINT32_MAX = 0xffffffff;

export class GoldSourceLedger {
  constructor({ cellArea = 1 } = {}) {
    if (!Number.isFinite(cellArea) || cellArea <= 0) {
      throw new RangeError("cellArea doit être un nombre fini > 0");
    }
    this.cellArea = cellArea;
    this.sources = new Map();
  }

  get size() {
    return this.sources.size;
  }

  addSource({
    cell,
    goldFine = 0,
    goldCoarse = 0,
    thickness = GOLD_CYCLE_DEFAULTS.sourceThickness,
    concentrationFine = null,
    concentrationCoarse = null,
  } = {}) {
    validateCell(cell);
    validateNonNegative(goldFine, "goldFine");
    validateNonNegative(goldCoarse, "goldCoarse");
    validateNonNegative(thickness, "thickness");
    if (!(thickness > 0)) {
      throw new RangeError("thickness doit être > 0");
    }
    if (concentrationFine != null) {
      validateNonNegative(concentrationFine, "concentrationFine");
      goldFine += concentrationFine * this.cellArea * thickness;
    }
    if (concentrationCoarse != null) {
      validateNonNegative(concentrationCoarse, "concentrationCoarse");
      goldCoarse += concentrationCoarse * this.cellArea * thickness;
    }
    requireStock(goldFine, "or fin calculé");
    requireStock(goldCoarse, "or grossier calculé");
    const support = requireStock(this.cellArea * thickness, "volume support");
    if (!(support > 0)) throw new RangeError("volume support non représentable");
    if (goldFine <= TOLERANCE.gold && goldCoarse <= TOLERANCE.gold) {
      return null;
    }

    const volume = this.cellArea * thickness;
    let source = this.sources.get(cell);
    if (!source) {
      source = {
        cell,
        initialFine: 0,
        initialCoarse: 0,
        remainingFine: 0,
        remainingCoarse: 0,
        releasedFine: 0,
        releasedCoarse: 0,
        initialVolume: 0,
        erodedVolume: 0,
        erodedVolumeCompensation: 0,
      };

    }
    const next = {
      initialFine: requireStock(source.initialFine + goldFine, "initialFine"),
      initialCoarse: requireStock(source.initialCoarse + goldCoarse, "initialCoarse"),
      remainingFine: requireStock(source.remainingFine + goldFine, "remainingFine"),
      remainingCoarse: requireStock(source.remainingCoarse + goldCoarse, "remainingCoarse"),
      initialVolume: requireStock(source.initialVolume + volume, "initialVolume"),
    };
    Object.assign(source, next);
    this.sources.set(cell, source);
    return cloneSource(source);
  }

  release(cell, bulkVolume) {
    validateCell(cell);
    validateNonNegative(bulkVolume, "bulkVolume");
    const source = this.sources.get(cell);
    if (!source || bulkVolume === 0) {
      return { goldFine: 0, goldCoarse: 0 };
    }

    // Old snapshots have no compensation. This is numerical state, not an
    // additional material reservoir: consumed volume is high + compensation.
    const compensation = source.erodedVolumeCompensation ?? 0;
    validateReleaseSource(source, compensation);
    const availableVolume = Math.max(
      0,
      (source.initialVolume - source.erodedVolume) - compensation
    );
    if (availableVolume === 0) return { goldFine: 0, goldCoarse: 0 };

    const eroded = Math.min(bulkVolume, availableVolume);
    let nextVolume, nextCompensation;
    if (eroded === availableVolume) {
      nextVolume = source.initialVolume;
      nextCompensation = 0;
    } else {
      // Neumaier addition followed by normalization of the high/low pair.
      const high = source.erodedVolume;
      const sum = high + eroded;
      const error = high >= eroded ? (high - sum) + eroded : (eroded - sum) + high;
      const low = compensation + error;
      nextVolume = sum + low;
      nextCompensation = low - (nextVolume - sum);
    }
    let remainingVolume = (source.initialVolume - nextVolume) - nextCompensation;
    if (remainingVolume <= 0) {
      nextVolume = source.initialVolume;
      nextCompensation = 0;
      remainingVolume = 0;
    }
    const fraction = Math.max(0, Math.min(1,
      nextVolume / source.initialVolume + nextCompensation / source.initialVolume
    ));
    const remainingFraction = remainingVolume / source.initialVolume;
    const targetRemaining = (initial) => remainingVolume === 0 ? 0
      // Avoid cancellation both near the beginning and near exhaustion.
      : fraction < 0.5 ? initial - initial * fraction : initial * remainingFraction;
    const fineBefore = source.remainingFine;
    const coarseBefore = source.remainingCoarse;
    const fineAfter = Math.min(fineBefore, Math.max(0, targetRemaining(source.initialFine)));
    const coarseAfter = Math.min(coarseBefore, Math.max(0, targetRemaining(source.initialCoarse)));
    const goldFine = fineBefore - fineAfter;
    const goldCoarse = coarseBefore - coarseAfter;

    source.erodedVolume = nextVolume;
    source.erodedVolumeCompensation = nextCompensation;
    source.remainingFine = fineAfter;
    source.remainingCoarse = coarseAfter;
    source.releasedFine = source.initialFine - fineAfter;
    source.releasedCoarse = source.initialCoarse - coarseAfter;
    return { goldFine, goldCoarse };
  }

  get(cell) {
    validateCell(cell);
    const source = this.sources.get(cell);
    return source ? cloneSource(source) : null;
  }

  forEach(callback) {
    if (typeof callback !== "function") {
      throw new TypeError("callback doit être une fonction");
    }
    for (const cell of Array.from(this.sources.keys()).sort((a, b) => a - b)) {
      callback(cloneSource(this.sources.get(cell)), cell);
    }
  }

  totals() {
    const totals = {
      count: this.sources.size,
      initialFine: 0,
      initialCoarse: 0,
      remainingFine: 0,
      remainingCoarse: 0,
      releasedFine: 0,
      releasedCoarse: 0,
      initialVolume: 0,
      erodedVolume: 0,
      erodedVolumeCompensation: 0,
    };
    for (const source of this.sources.values()) {
      totals.initialFine += source.initialFine;
      totals.initialCoarse += source.initialCoarse;
      totals.remainingFine += source.remainingFine;
      totals.remainingCoarse += source.remainingCoarse;
      totals.releasedFine += source.releasedFine;
      totals.releasedCoarse += source.releasedCoarse;
      totals.initialVolume += source.initialVolume;
      totals.erodedVolume += source.erodedVolume;
      totals.erodedVolumeCompensation += source.erodedVolumeCompensation ?? 0;
    }
    return totals;
  }

  snapshot() {
    return {
      cellArea: this.cellArea,
      totals: this.totals(),
      sources: Array.from(this.sources.values())
        .sort((a, b) => a.cell - b.cell)
        .map(cloneSource),
    };
  }

  validate() {
    const issues = [];
    for (const source of this.sources.values()) {
      try {
        validateReleaseSource(source, source.erodedVolumeCompensation ?? 0);
      } catch (error) {
        issues.push({ cell: source.cell, type: "releaseState", message: error.message });
      }
      for (const key of [
        "initialFine",
        "initialCoarse",
        "remainingFine",
        "remainingCoarse",
        "releasedFine",
        "releasedCoarse",
        "initialVolume",
        "erodedVolume",
      ]) {
        if (!Number.isFinite(source[key]) || source[key] < 0) {
          issues.push({ cell: source.cell, type: key, value: source[key] });
        }
      }
      if (
        Math.abs(
          source.initialFine - (source.remainingFine + source.releasedFine)
        ) > TOLERANCE.gold
      ) {
        issues.push({ cell: source.cell, type: "fineConservation" });
      }
      if (
        Math.abs(
          source.initialCoarse - (source.remainingCoarse + source.releasedCoarse)
        ) > TOLERANCE.gold
      ) {
        issues.push({ cell: source.cell, type: "coarseConservation" });
      }
      if (source.erodedVolume > source.initialVolume + TOLERANCE.volume) {
        issues.push({ cell: source.cell, type: "volume" });
      }
    }
    const totals = this.totals();
    checkNumericTotals(totals, issues, "totals", ["erodedVolumeCompensation"]);
    return { ok: issues.length === 0, issues, totals };
  }
}

export function classifyGoldTraps({
  geology,
  hydrology = null,
  geomorphology = null,
  paleochannels = null,
  terraces = null,
  options = {},
} = {}) {
  validateGeology(geology);
  const config = validateTrapOptions(options);
  const entries = new Map();

  const entryFor = (cell) => {
    let entry = entries.get(cell);
    if (!entry) {
      entry = {
        cell,
        weight: 0,
        types: new Set(),
        paleochannelIds: [],
        terraceIds: [],
        gravel: false,
        bedrockContact: false,
        buried: false,
        reactivated: false,
      };
      entries.set(cell, entry);
    }
    return entry;
  };

  const addWeight = (cell, weight) => {
    if (!(weight > 0)) return;
    const entry = entryFor(cell);
    entry.weight += weight;
  };

  const channels =
    paleochannels ??
    (geomorphology ? geomorphology.getPaleochannels() : []);
  for (const paleochannel of channels) {
    if (paleochannel.status === GEOMORPHIC_STATUS.DESTROYED) continue;
    const preserved = Math.max(
      0.25,
      Number.isFinite(paleochannel.preservedFraction)
        ? paleochannel.preservedFraction
        : 1
    );
    const base = 0.35 * preserved;
    for (const cell of paleochannel.cells ?? []) {
      addWeight(cell, base);
      const entry = entryFor(cell);
      entry.types.add("paleochannel");
      if (!entry.paleochannelIds.includes(paleochannel.id)) {
        entry.paleochannelIds.push(paleochannel.id);
      }
    }
    for (const cell of paleochannel.gravelCells ?? []) {
      addWeight(cell, 0.25);
      entryFor(cell).gravel = true;
    }
    for (const cell of paleochannel.bedrockContactCells ?? []) {
      addWeight(cell, 0.3);
      entryFor(cell).bedrockContact = true;
    }
    if (
      paleochannel.status === GEOMORPHIC_STATUS.BURIED ||
      (paleochannel.burialDepth ?? 0) > 0
    ) {
      for (const cell of paleochannel.cells ?? []) {
        addWeight(cell, 0.1);
        entryFor(cell).buried = true;
      }
    }
    if (
      paleochannel.status === GEOMORPHIC_STATUS.REACTIVATED ||
      (paleochannel.reactivationCount ?? 0) > 0
    ) {
      for (const cell of paleochannel.cells ?? []) {
        addWeight(cell, 0.1);
        entryFor(cell).reactivated = true;
      }
    }
  }

  const terraceList =
    terraces ?? (geomorphology ? geomorphology.getTerraces() : []);
  for (const terrace of terraceList) {
    if (terrace.status === GEOMORPHIC_STATUS.DESTROYED) continue;
    const preserved = Math.max(
      0.25,
      Number.isFinite(terrace.preservedFraction)
        ? terrace.preservedFraction
        : 1
    );
    const base =
      (terrace.type === TERRACE_TYPE.ACCUMULATION ||
      terrace.type === TERRACE_TYPE.MIXED
        ? 0.4
        : 0.3) * preserved;
    for (const cell of terrace.cells ?? []) {
      addWeight(cell, base);
      const entry = entryFor(cell);
      entry.types.add("terrace");
      if (!entry.terraceIds.includes(terrace.id)) {
        entry.terraceIds.push(terrace.id);
      }
    }
    for (const cell of terrace.bedrockContactCells ?? []) {
      addWeight(cell, 0.2);
      entryFor(cell).bedrockContact = true;
    }
    if ((terrace.burialDepth ?? 0) > 0) {
      for (const cell of terrace.cells ?? []) {
        addWeight(cell, 0.05);
        entryFor(cell).buried = true;
      }
    }
  }

  if (hydrology) {
    for (let cell = 0; cell < hydrology.cellCount; cell++) {
      if (!hydrology.network?.mask?.[cell]) continue;
      if (!((hydrology.discharge?.[cell] ?? 0) > TOLERANCE.water)) continue;
      const column = geology.getColumn(cell);
      const top = column.strata[column.strata.length - 1];
      if (
        top &&
        (top.litho === LITHO.GRAVEL || top.process === PROCESS.BAR)
      ) {
        addWeight(cell, 0.15);
        entryFor(cell).gravel = true;
      }
      if (column.surface <= column.bedrockTop + TOLERANCE.altitude) {
        addWeight(cell, 0.2);
        entryFor(cell).bedrockContact = true;
      }
      if (isBedrockHollow(geology, cell)) {
        addWeight(cell, 0.1);
        entryFor(cell).types.add("bedrockTrap");
      }
    }
  }

  const traps = [];
  for (const entry of entries.values()) {
    const weight = Math.min(config.maxTrapWeight, entry.weight);
    if (!(weight >= config.minTrapWeight)) continue;
    traps.push({
      cell: entry.cell,
      weight,
      types: Array.from(entry.types).sort(),
      paleochannelIds: entry.paleochannelIds.slice().sort((a, b) => a - b),
      terraceIds: entry.terraceIds.slice().sort((a, b) => a - b),
      gravel: entry.gravel,
      bedrockContact: entry.bedrockContact,
      buried: entry.buried,
      reactivated: entry.reactivated,
    });
  }
  traps.sort((a, b) => a.cell - b.cell);
  return traps;
}

// A transfer is committed only if BOTH exact real differences equal amount.
// TwoSum recovers the rounding residual of a subtraction (no tolerance).
function exactDifferenceEquals(a, b, amount) {
  const high = a - b;
  const virtual = high - a;
  const low = (a - (high - virtual)) + (-b - virtual);
  return high === amount && low === 0;
}

function conservativeTrapTransfer(donor, receiver, requested) {
  if (![donor, receiver, requested].every(Number.isFinite) ||
      donor < 0 || receiver < 0 || requested < 0) {
    throw new RangeError("stocks et demande de concentration doivent être finis >= 0");
  }
  const limit = Math.min(donor, requested);
  if (!(limit > 0)) return 0;
  const upper = receiver + limit;
  if (!Number.isFinite(upper)) return 0;
  // A power-of-two grid at least as coarse as either stock's spacing.
  // log2 can round up at a binade boundary: this is conservative, and the
  // exact checks below remain authoritative. Subnormal spacing is 2^-1074.
  const quantum = 2 ** Math.max(-1074, Math.floor(Math.log2(Math.max(donor, upper))) - 52);
  const amount = Math.floor(limit / quantum) * quantum;
  if (!(amount > 0) || amount > limit) return 0;
  const nextDonor = donor - amount;
  const nextReceiver = receiver + amount;
  if (nextDonor < 0 || !Number.isFinite(nextReceiver) ||
      !exactDifferenceEquals(donor, nextDonor, amount) ||
      !exactDifferenceEquals(nextReceiver, receiver, amount)) return 0;
  return amount;
}

export function concentrateGoldInTraps({
  geology,
  traps,
  period,
  options = {},
} = {}) {
  validateGeology(geology);
  if (!Array.isArray(traps)) {
    throw new TypeError("traps doit être un tableau");
  }
  validateUint32(period, "period");
  const config = validateTrapOptions(options);
  for (const trap of traps) {
    if(!trap || !Number.isInteger(trap.cell) || trap.cell<0 || trap.cell>=geology.cellCount ||
       !Number.isFinite(trap.weight) || trap.weight<0 || trap.weight>1) throw new RangeError('piège invalide');
  }
  const undo = new Map(), st=geology.strata;
  const eventLength=geology.events.length, nextId=geology.events.nextId;
  try {
  const movedCells = new Set();
  let movedFine = 0;
  let movedCoarse = 0;

  const ordered = traps
    .slice()
    .sort((a, b) => a.cell - b.cell || b.weight - a.weight);
  for (const trap of ordered) {
    validateCell(trap.cell);
    const weight = clamp01(trap.weight ?? 0);
    if (!(weight >= config.minTrapWeight)) continue;

    const column = geology.getColumn(trap.cell);
    let trapStratum = selectTrapStratum(column, config);
    if (!trapStratum) continue;

    const donors = column.strata.filter(
      (stratum) =>
        stratum.eventId !== trapStratum.eventId &&
        stratum.thickness > config.minTrapThickness &&
        stratum.topAltitude > trapStratum.topAltitude + TOLERANCE.altitude &&
        (stratum.goldFine > TOLERANCE.gold ||
          stratum.goldCoarse > TOLERANCE.gold)
    );
    for (const donor of donors) {
      const fine = Math.min(
        donor.goldFine,
        donor.goldFine * config.fineTransferFraction * weight
      );
      const coarse = Math.min(
        donor.goldCoarse,
        donor.goldCoarse * config.coarseTransferFraction * weight
      );
      if (fine <= TOLERANCE.gold && coarse <= TOLERANCE.gold) continue;
      // Plan both classes before either stock is written. No hidden remainder:
      // unrepresentable gold stays in its donor, available on later calls.
      const actualFine = conservativeTrapTransfer(donor.goldFine, trapStratum.goldFine, fine);
      const actualCoarse = conservativeTrapTransfer(donor.goldCoarse, trapStratum.goldCoarse, coarse);
      if (!(actualFine > 0 || actualCoarse > 0)) continue;
      // Record each touched row once; no full-store copy or inverse arithmetic.
      for(let i=st.top[trap.cell];i!==-1;i=st.next[i]) {
        if((st.eventId[i]===donor.eventId || st.eventId[i]===trapStratum.eventId) && !undo.has(i))
          undo.set(i,[st.goldFine[i],st.goldCoarse[i]]);
      }
      geology.adjustGold(trap.cell, donor.eventId, -actualFine, -actualCoarse);
      trapStratum = geology.adjustGold(trap.cell, trapStratum.eventId, actualFine, actualCoarse);
      movedFine += actualFine;
      movedCoarse += actualCoarse;
      movedCells.add(trap.cell);
    }
  }

  let eventId = null;
  if (movedFine > 0 || movedCoarse > 0) {
    const event = geology.events.add({
      type: EVENT_TYPE.GOLD_CONCENTRATION,
      period,
      cells: Array.from(movedCells).sort((a, b) => a - b),
      movedFine,
      movedCoarse,
      trapCount: traps.length,
    });
    eventId = event.id;
  }

  return {
    period,
    trapCount: traps.length,
    cells: Array.from(movedCells).sort((a, b) => a - b),
    movedFine,
    movedCoarse,
    eventId,
  };
  } catch(error) {
    for(const [i,[fine,coarse]] of undo) {st.goldFine[i]=fine;st.goldCoarse[i]=coarse;}
    for(const e of geology.events.events.slice(eventLength))geology.events.byId.delete(e.id);
    geology.events.events.length=eventLength;geology.events.nextId=nextId;
    throw error;
  }
}

function selectTrapStratum(column, config) {
  const candidates = column.strata.filter(
    (stratum) =>
      stratum.thickness > config.minTrapThickness &&
      stratum.process !== PROCESS.UNCONFORMITY
  );
  if (candidates.length === 0) return null;
  const preferred = candidates.filter(
    (stratum) =>
      stratum.litho === LITHO.GRAVEL ||
      stratum.process === PROCESS.CHANNEL ||
      stratum.process === PROCESS.BAR
  );
  const pool = preferred.length > 0 ? preferred : candidates;
  return pool.reduce((best, stratum) =>
    stratum.bottomAltitude < best.bottomAltitude ? stratum : best
  );
}

function isBedrockHollow(geology, cell) {
  const x = cell % geology.size;
  const y = (cell - x) / geology.size;
  let sum = 0;
  let count = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || nx >= geology.size || ny < 0 || ny >= geology.size) {
        continue;
      }
      sum += geology.bedrockTop[ny * geology.size + nx];
      count++;
    }
  }
  if (count === 0) return false;
  return geology.bedrockTop[cell] < sum / count - 0.05;
}

function cloneSource(source) {
  return { ...source };
}

function validateReleaseSource(source, compensation) {
  for (const key of ["initialVolume", "erodedVolume", "initialFine", "initialCoarse",
    "remainingFine", "remainingCoarse", "releasedFine", "releasedCoarse"]) {
    validateNonNegative(source[key], key);
  }
  if (!(source.initialVolume > 0) || !Number.isFinite(compensation)) {
    throw new RangeError("volume support initial fini > 0 et compensation finie requis");
  }
  const available = (source.initialVolume - source.erodedVolume) - compensation;
  if (available < 0 || source.erodedVolume + compensation < 0 ||
      source.remainingFine > source.initialFine || source.remainingCoarse > source.initialCoarse ||
      source.releasedFine > source.initialFine || source.releasedCoarse > source.initialCoarse) {
    throw new RangeError("état de libération hors des stocks disponibles");
  }
}

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function validateGeology(geology) {
  if (
    !geology ||
    !geology.surface ||
    !Number.isInteger(geology.cellCount) ||
    geology.cellCount <= 0
  ) {
    throw new TypeError("geology doit exposer surface et cellCount");
  }
}

function validateCell(cell) {
  if (!Number.isInteger(cell) || cell < 0 || cell > UINT32_MAX) {
    throw new RangeError(`cellule invalide: ${cell}`);
  }
}

function validateUint32(value, name) {
  if (!Number.isInteger(value) || value < 0 || value > UINT32_MAX) {
    throw new RangeError(`${name} doit être un entier uint32`);
  }
}

function validateNonNegative(value, name) {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} doit être un nombre fini >= 0`);
  }
}

export function validateTrapOptions(options = {}) {
  const config={...GOLD_CYCLE_DEFAULTS,...options};
  for(const key of ['fineTransferFraction','coarseTransferFraction','minTrapWeight','maxTrapWeight']) {
    if(!Number.isFinite(config[key]) || config[key]<0 || config[key]>1) throw new RangeError(`${key} invalide`);
  }
  if(config.minTrapWeight>config.maxTrapWeight || !Number.isFinite(config.minTrapThickness) || config.minTrapThickness<0)
    throw new RangeError('options de pièges invalides');
  return config;
}
