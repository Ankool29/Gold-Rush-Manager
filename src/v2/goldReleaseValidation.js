import { EVENT_TYPE, MATERIAL, TOLERANCE } from './constants.js';
import { validateEvent } from './events.js';

const uint = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
const stock = n => Number.isFinite(n) && n >= 0;
const classes = ['Fine', 'Coarse'];

// Exact binary units are used only at validation boundaries, never in transfers.
// A rounded subtraction may differ from its exact result by at most one ULP
// (a conservative bound, including subnormals). Do not confuse this envelope
// with permission to omit/duplicate a contribution: those checks are exact.
function binary(value, view) {
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0), exponent = Number((bits >> 52n) & 2047n);
  const shift = BigInt(exponent ? exponent - 1 : 0);
  return { units: ((bits & ((1n << 52n) - 1n)) | (exponent ? 1n << 52n : 0n)) << shift,
    ulp: 1n << shift };
}

// V1 retains the production ledger and every M6 call. This cross-check detects
// corruption of one reference, not coordinated falsification of all references.
// A GOLD_RELEASE without contributions is refused: V1 cannot distinguish a
// genuine pre-C5 event from a modern event whose provenance was removed, so no
// implicit legacy mode is available on the normal validation/checkpoint path.
export function validateGoldReleaseTrace(gold) {
  const issues = [], reducedEventIds = [];
  const fail = (reason, detail = {}) => issues.push({ type: 'goldReleaseTrace', reason, ...detail });
  const finish = () => ({ ok: issues.length === 0,
    complete: issues.length === 0 && reducedEventIds.length === 0, reducedEventIds, issues });
  const log = gold.geology?.events, ledger = gold.sediment;
  const length = ledger?.length ?? 0, cursor = gold.processedSedimentCount;
  if (!log || !Array.isArray(gold.history) || !uint(cursor) || cursor > length ||
      !(gold.sources?.sources instanceof Map) ||
      ((gold.currentPeriod !== null || gold.history.length > 0) && !uint(gold.currentPeriod))) {
    fail('structure'); return finish();
  }
  const events = log.all(), releases = new Map();
  for (const event of events) if (event.type === EVENT_TYPE.GOLD_RELEASE) {
    if (releases.has(event.id) || log.get(event.id) !== event) fail('eventIdentity', { id: event.id });
    releases.set(event.id, event);
  }
  const owned = new Set(), contributed = new Set(), credited = new Set();
  const budget = [0, 0], primary = [0, 0], perSource = new Map();
  const view = new DataView(new ArrayBuffer(8));
  const tolerance = binary(TOLERANCE.gold, view).units;
  const equal = (actual, expected, reason, detail = {}) => {
    if (!stock(actual) || !stock(expected) || actual !== expected)
      fail(reason, { ...detail, actual, expected });
  };
  let end = 0, period = -1, lastReleasePosition = -1;
  const positions = new Map(events.map((event, index) => [event.id, index]));
  for (let h = 0; h < gold.history.length; h++) {
    const record = gold.history[h];
    if (!record || !uint(record.period) || record.period < period ||
        record.period > gold.currentPeriod || !uint(record.fromIndex) ||
        !uint(record.toIndex) || record.fromIndex < end || record.toIndex < record.fromIndex ||
        record.toIndex > cursor || !Array.isArray(record.eventIds) ||
        !stock(record.primaryFine) || !stock(record.primaryCoarse)) {
      fail('history', { historyIndex: h }); continue;
    }
    end = record.toIndex; period = record.period;
    const callEvents = [], ids = new Set();
    for (const id of record.eventIds) {
      const event = log.get(id);
      if (!uint(id) || ids.has(id) || !event || event.period !== record.period ||
          ![EVENT_TYPE.GOLD_RELEASE, EVENT_TYPE.GOLD_REWORKING].includes(event.type)) {
        fail('historyEvent', { historyIndex: h, id }); continue;
      }
      ids.add(id);
      if (event.type !== EVENT_TYPE.GOLD_RELEASE) continue;
      if (owned.has(id)) fail('multipleOwners', { id });
      owned.add(id); callEvents.push(event);
      const position = positions.get(id);
      if (position === undefined || position <= lastReleasePosition) fail('eventOrder', { id });
      lastReleasePosition = position;
    }
    const positive = record.primaryFine > 0 || record.primaryCoarse > 0;
    if (callEvents.length !== (positive ? 1 : 0)) fail('eventCount', { historyIndex: h });
    const event = callEvents.length === 1 ? callEvents[0] : null;
    const details = new Map();
    let reduced = false;
    if (event) {
      try { validateEvent(event, { log, cellCount: gold.geology.cellCount, legacy: true }); }
      catch (error) { fail('payload', { id: event.id, message: error.message }); }
      reduced = event.contributions === undefined;
      if (reduced) {
        reducedEventIds.push(event.id);
        fail('missingContributions', { id: event.id });
      } else if (Array.isArray(event.contributions)) for (const d of event.contributions) {
        if (!d || !uint(d.sedimentIndex) || d.sedimentIndex < record.fromIndex ||
            d.sedimentIndex >= record.toIndex) {
          fail('contributionRange', { id: event.id }); continue;
        }
        if (contributed.has(d.sedimentIndex)) fail('duplicateContribution', { sedimentIndex: d.sedimentIndex });
        contributed.add(d.sedimentIndex); details.set(d.sedimentIndex, d);
      }
      equal(event.releasedFine, record.primaryFine, 'historySummary', { id: event.id });
      equal(event.releasedCoarse, record.primaryCoarse, 'historySummary', { id: event.id });
    }
    const sum = [0, 0], cells = new Set();
    for (let i = record.fromIndex; i < record.toIndex; i++) {
      const r = ledger.record(i), d = details.get(i);
      if (r.origin !== MATERIAL.BEDROCK) {
        if (d) fail('nonPrimaryContribution', { sedimentIndex: i });
        continue;
      }
      if (!stock(r.goldFine) || !stock(r.goldCoarse)) { fail('credit', { sedimentIndex: i }); continue; }
      const present = r.goldFine > 0 || r.goldCoarse > 0;
      if (present) {
        credited.add(i); cells.add(r.cell);
        const sourceEvent = log.get(r.eventId);
        if (!gold.sources.sources.has(r.cell) || !sourceEvent || sourceEvent.cell !== r.cell ||
            sourceEvent.period !== r.period || r.period > record.period)
          fail('physicalProvenance', { sedimentIndex: i });
      }
      if (!reduced && Boolean(d) !== present) fail('contributionCoverage', { sedimentIndex: i });
      if (d) {
        if (d.eventId !== r.eventId || d.cell !== r.cell || d.period !== r.period)
          fail('contributionProvenance', { sedimentIndex: i });
        equal(d.goldFine, r.goldFine, 'fineCredit', { sedimentIndex: i });
        equal(d.goldCoarse, r.goldCoarse, 'coarseCredit', { sedimentIndex: i });
      }
      let source = perSource.get(r.cell);
      if (!source) { source = [{ units: 0n, ulp: 0n }, { units: 0n, ulp: 0n }]; perSource.set(r.cell, source); }
      for (let k = 0; k < 2; k++) {
        const value = r[`gold${classes[k]}`], b = binary(value, view);
        sum[k] += value; budget[k] += value;
        source[k].units += b.units;
        if (value > 0) source[k].ulp += b.ulp;
      }
    }
    for (let k = 0; k < 2; k++) {
      equal(record[`primary${classes[k]}`], sum[k], 'physicalCallSummary', { historyIndex: h });
      primary[k] += sum[k];
    }
    if (event && JSON.stringify([...cells].sort((a,b) => a-b)) !== JSON.stringify(event.cells))
      fail('physicalCells', { id: event.id });
  }
  for (const [id] of releases) if (!owned.has(id)) fail('orphanEvent', { id });
  for (let i = 0; i < cursor; i++) if (ledger.origin[i] === MATERIAL.BEDROCK &&
      (ledger.goldFine[i] > 0 || ledger.goldCoarse[i] > 0) && !credited.has(i))
    fail('creditWithoutCall', { sedimentIndex: i });
  // Concentration also advances currentPeriod, but does not change current
  // (the last release call). It must not make a valid trace appear stale.
  if (end !== cursor || (gold.history.length
    ? gold.current !== gold.history.at(-1)
    : gold.current !== null)) fail('historyCursor');
  for (let k = 0; k < 2; k++) {
    // Same order as production: budgets per contribution, primary per call.
    // Never compare these two rounded sums with one another as exact numbers.
    equal(gold.geology.budgets.gold[`sourceReleased${classes[k]}`], budget[k], 'budget');
    equal(gold.primary[classes[k].toLowerCase()], primary[k], 'primary');
  }
  for (const [cell, source] of gold.sources.sources) for (let k = 0; k < 2; k++) {
    const values = ['initial', 'remaining', 'released'].map(prefix => source[`${prefix}${classes[k]}`]);
    if (!values.every(stock)) { fail('sourceStock', { cell }); continue; }
    const [initial, remaining, released] = values.map(value => binary(value, view));
    const credit = perSource.get(cell)?.[k] ?? { units: 0n, ulp: 0n };
    if ((credit.units > 0n) !== (released.units > 0n))
      fail('sourceDebitPresence', { cell, goldClass: classes[k] });
    const allowance = tolerance + credit.ulp + initial.ulp + remaining.ulp + released.ulp;
    const abs = n => n < 0n ? -n : n;
    if (abs(credit.units - released.units) > allowance ||
        abs(credit.units - (initial.units - remaining.units)) > allowance)
      fail('sourceDebit', { cell, goldClass: classes[k] });
  }
  return finish();
}
