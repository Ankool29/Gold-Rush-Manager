import { GeologyState } from './geologyState.js';
import { StrataStore } from './strataStore.js';
import { EventLog, validateEvent } from './events.js';
import { HydrologyState } from './hydrologyState.js';
import { ErosionState } from './erosionState.js';
import { SedimentLedger } from './sedimentLedger.js';
import { SedimentTransportLedger } from './transportLedger.js';
import { SedimentationState } from './sedimentationState.js';
import { GoldCycleState } from './goldCycleState.js';
import { GoldSourceLedger } from './goldCycle.js';
import { GeomorphologyState } from './geomorphologyState.js';
import { TRANSPORT_STATUS } from './constants.js';

export const M4_CHECKPOINT_MODEL = 'm4-v1-c1-c2-c3-ea686f7';
export const M4_CHECKPOINT_PHASES = Object.freeze(['afterM3', 'afterM6', 'afterIngestion', 'afterM4']);
const CLASSES = { GeologyState, StrataStore, EventLog, HydrologyState, ErosionState,
  SedimentLedger, SedimentTransportLedger, SedimentationState, GoldCycleState,
  GoldSourceLedger, GeomorphologyState };
const TYPES = { Uint8Array, Int32Array, Uint32Array, Float32Array, Float64Array };
const METHODS = { Uint8Array: 'Uint8', Int32Array: 'Int32', Uint32Array: 'Uint32',
  Float32Array: 'Float32', Float64Array: 'Float64' };
const METRICS = ['bulkVolume', 'solidVolume', 'mass', 'goldFine', 'goldCoarse'];
const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8', { fatal: true });
export class CheckpointError extends Error {
  constructor(code, message) { super(`${code}: ${message}`); this.code = code; }
}
function requireState(condition, code, message) {
  if (!condition) throw new CheckpointError(code, message);
}
const uint = (n) => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
const finiteStock = (n) => Number.isFinite(n) && n >= 0;
const present = (r) => METRICS.some((k) => r[k] > 0);

// The coordinator is the barrier: only completed phases can be captured. A
// failed operation dirties this context permanently; resume a previous checkpoint.
export function createCheckpointContext(state, { phase, period, continuation = {} } = {}) {
  const context = { kind: 'grm-m4-checkpoint', version: [1, 0], model: M4_CHECKPOINT_MODEL,
    phase, period, revision: 0, dirty: false, state, continuation };
  validateCheckpoint(context);
  return context;
}
export function advanceCheckpoint(context, options = {}) {
  validateCheckpoint(context);
  context.dirty = true;
  const { erosion, gold, sedimentation } = context.state;
  switch (context.phase) {
    case 'afterM3': gold.releaseSources({ ...options, period: context.period });
      context.phase = 'afterM6'; break;
    case 'afterM6': sedimentation.preparePeriod({ ...options, period: context.period });
      context.phase = 'afterIngestion'; break;
    case 'afterIngestion':
      requireState(Object.keys(options).length === 0, 'InvalidPhase', 'options déjà figées');
      sedimentation.depositPeriod(); context.phase = 'afterM4'; break;
    case 'afterM4': erosion.erodePeriod({ ...options, period: context.period + 1 });
      context.period++; context.phase = 'afterM3'; break;
  }
  context.revision++;
  context.dirty = false;
  try { validateCheckpoint(context); } catch (error) { context.dirty = true; throw error; }
  return context;
}

export function validateCheckpoint(c) {
  try { return assertCheckpoint(c); }
  catch (error) {
    if (error instanceof CheckpointError) throw error;
    throw new CheckpointError('InvalidNumericState', `structure invalide : ${error.message}`);
  }
}
function assertCheckpoint(c) {
  requireState(c?.kind === 'grm-m4-checkpoint', 'UnsupportedVersion', 'rapport non restaurable');
  requireState(c.version?.[0] === 1 && c.version?.[1] === 0, 'UnsupportedVersion', 'version inconnue');
  requireState(c.model === M4_CHECKPOINT_MODEL, 'IncompatibleModel', 'révision numérique différente');
  requireState(Number.isSafeInteger(c.revision) && c.revision >= 0, 'InvalidPhase', 'révision invalide');
  requireState(c.dirty === false, 'UncommittedCheckpoint', 'phase interrompue');
  requireState(M4_CHECKPOINT_PHASES.includes(c.phase) && uint(c.period), 'InvalidPhase', 'frontière invalide');
  const s = c.state ?? {}, { geology: g, hydrology: h, sediment: ledger,
    erosion: e, sedimentation: m, gold } = s;
  requireState(g instanceof GeologyState && h instanceof HydrologyState &&
    ledger instanceof SedimentLedger && e instanceof ErosionState &&
    m instanceof SedimentationState && gold instanceof GoldCycleState,
  'MissingDependency', 'M3/M4/M6, géologie, hydrologie et registre requis');
  requireState(e.geology === g && m.geology === g && gold.geology === g && h.geology === g &&
    e.hydrology === h && m.hydrology === h && e.sediment === ledger && m.sediment === ledger &&
    gold.sediment === ledger && gold.transport === m.transport && gold.sedimentationState === m,
  'MissingDependency', 'les instances partagées divergent');
  if (s.geomorphology) requireState(s.geomorphology instanceof GeomorphologyState &&
    s.geomorphology.geology === g && s.geomorphology.hydrology === h,
    'MissingDependency', 'géomorphologie non partagée');
  requireState(g.strata instanceof StrataStore && g.events instanceof EventLog &&
    m.transport instanceof SedimentTransportLedger && gold.sources instanceof GoldSourceLedger,
  'MissingDependency', 'stockage absent');
  requireState(uint(g.size) && g.size > 0 && g.cellCount === g.size ** 2 &&
    Number.isFinite(g.cellMeters) && g.cellMeters > 0 &&
    g.cellArea === g.cellMeters ** 2 && g.strata.cellArea === g.cellArea &&
    g.strata.cellCount === g.cellCount, 'InvalidNumericState', 'grille incompatible');
  for (const a of [g.bedrockTop, g.surface]) requireState(a instanceof Float64Array &&
    a.length === g.cellCount && a.every(Number.isFinite), 'InvalidNumericState', 'champ géologique invalide');
  const st = g.strata, fields = ['eventId','period','process','litho','thickness','porosity','goldFine','goldCoarse','next'];
  requireState(uint(st.capacity) && uint(st.count) && st.count <= st.capacity &&
    st.top instanceof Int32Array && st.top.length === g.cellCount &&
    fields.every((k) => ArrayBuffer.isView(st[k]) && st[k].length === st.capacity) &&
    st.next instanceof Int32Array && st.eventId instanceof Uint32Array && st.period instanceof Uint32Array &&
    st.process instanceof Uint8Array && st.litho instanceof Uint8Array,
  'InvalidNumericState', 'allocation stratigraphique invalide');
  requireState(st.thickness instanceof Float64Array && st.goldFine instanceof Float64Array &&
    st.goldCoarse instanceof Float64Array && st.porosity instanceof Float32Array,
  'InvalidNumericState', 'précisions stratigraphiques incompatibles');
  const visited = new Set();
  for (let cell = 0; cell < g.cellCount; cell++) {
    let index = st.top[cell], lastPeriod = Infinity;
    while (index !== -1) {
      requireState(uint(index) && index < st.count && !visited.has(index), 'InvalidNumericState', 'chaînage/cycle strate');
      visited.add(index);
      requireState(finiteStock(st.thickness[index]) && finiteStock(st.goldFine[index]) &&
        finiteStock(st.goldCoarse[index]) && finiteStock(st.porosity[index]) && st.porosity[index] <= 1 &&
        st.period[index] <= lastPeriod, 'InvalidNumericState', 'stock/chronologie strate invalide');
      lastPeriod = st.period[index]; index = st.next[index];
    }
  }
  let free = st.freeTop;
  while (free !== -1) {
    requireState(uint(free) && free < st.count && !visited.has(free), 'InvalidNumericState', 'liste libre invalide');
    visited.add(free); free = st.next[free];
  }
  requireState(visited.size === st.count, 'InvalidNumericState', 'emplacement orphelin');
  const events = g.events.all(), ids = new Set(events.map((r) => r.id));
  requireState(ids.size === events.length && g.events.byId.size === events.length && Number.isSafeInteger(g.events.nextId) &&
    events.every((r) => uint(r.id) && r.id < g.events.nextId && g.events.get(r.id) === r && uint(r.period)),
  'BrokenProvenance', 'journal incohérent');
  for (const event of events) validateEvent(event, {cellCount:g.cellCount,log:g.events,legacy:true});
  for (const i of visited) if (st.thickness[i] > 0) requireState(ids.has(st.eventId[i]), 'BrokenProvenance', 'événement de strate absent');
  requireState(uint(ledger.capacity) && ledger.capacity > 0 &&
    ['bulkVolume','solidVolume','mass','goldFine','goldCoarse'].every(k=>
      ledger[k] instanceof Float64Array && ledger[k].length === ledger.capacity) &&
    ['eventId','period','cell'].every(k=>ledger[k] instanceof Uint32Array && ledger[k].length === ledger.capacity) &&
    ['origin','process','litho','grainClass','mechanism','partial'].every(k=>
      ledger[k] instanceof Uint8Array && ledger[k].length === ledger.capacity),
    'InvalidNumericState', 'allocation du registre sédimentaire invalide');
  const n = ledger.length;
  requireState(uint(n) && n <= ledger.capacity && uint(m.processedCount) &&
    uint(gold.processedSedimentCount) && m.processedCount <= gold.processedSedimentCount &&
    gold.processedSedimentCount <= n, 'InvalidCursor', 'curseurs M6/M4 incohérents');
  for (const event of events) for (const d of event.type === 'goldRelease' ? event.contributions ?? [] : []) {
    requireState(d.sedimentIndex < gold.processedSedimentCount && ledger.eventId[d.sedimentIndex] === d.eventId &&
      ledger.cell[d.sedimentIndex] === d.cell && ledger.period[d.sedimentIndex] === d.period &&
      ledger.origin[d.sedimentIndex] === 1, 'BrokenProvenance', 'contribution M6 sans sédiment primaire correspondant');
  }
  const sedimentValidation = ledger.validate();
  requireState(sedimentValidation.ok, 'InvalidNumericState', 'registre sédimentaire invalide');
  requireState(e.validateSedimentFlows(sedimentValidation.totals).ok, 'ConservationMismatch', 'flux M3 incohérents');
  let packetIndex = 0;
  for (let i = 0; i < n; i++) {
    const r = ledger.record(i);
    requireState(r.cell < g.cellCount && ids.has(r.eventId), 'BrokenProvenance', 'source absente');
    requireState(r.bulkVolume > 0 || !present(r), 'InvalidNumericState', 'volume nul avec matière');
    if (i >= m.processedCount || !present(r)) continue;
    const p = m.transport.packets[packetIndex++];
    requireState(p && p.sourceEventId === r.eventId && p.sourcePeriod === r.period && p.sourceCell === r.cell &&
      ['origin','process','litho','grainClass','mechanism','partial'].every((k) => p[k] === r[k]) &&
      METRICS.every((k) => Object.is(p.initial[k], r[k])),
    'BrokenProvenance', 'fragment consommé absent/dupliqué ou initial divergent (C4 possible)');
  }
  requireState(packetIndex === m.transport.length, 'DuplicateConsumption', 'paquets sans source consommée');
  requireState(m.transport.validate().ok, 'ConservationMismatch', 'registre de transport invalide');
  for (const p of m.transport.packets) {
    for (const k of METRICS) requireState(p.initial[k] > 0
      ? [p.remaining,p.deposited,p.exported].some(r=>r[k] > 0)
      : [p.remaining,p.deposited,p.exported].every(r=>r[k] === 0),
      'ConservationMismatch', 'classe de stock disparue/créée');
    requireState(!present(p.deposited) || p.depositEventIds.length > 0,
      'BrokenProvenance', 'dépôt compté sans événement');
    requireState(!present(p.exported) || p.exportEventId != null,
      'BrokenProvenance', 'export compté sans événement');
    requireState(p.currentCell < g.cellCount &&
      (present(p.remaining) ? p.status === TRANSPORT_STATUS.IN_TRANSIT : p.status !== TRANSPORT_STATUS.IN_TRANSIT),
    'InvalidPhase', 'statut incompatible avec le stock restant (C4 possible)');
    for (const id of [...p.depositEventIds, p.exportEventId].filter((x) => x != null)) {
      requireState(ids.has(id), 'BrokenProvenance', 'événement de transfert absent');
    }
    for (const id of p.depositEventIds) requireState(g.events.get(id).thickness > 0,
      'ConservationMismatch', 'dépôt sans épaisseur effectivement créditée (C4 possible)');
  }
  const budgetFields = {
    sediment: ['depositedBulkVolume','depositedSolidVolume','erodedBulkVolume','erodedSolidVolume'],
    gold: ['depositedFine','depositedCoarse','erodedFine','erodedCoarse','sourceReleasedFine','sourceReleasedCoarse'],
    bedrock: ['erodedBulkVolume','erodedSolidVolume','erodedMass'],
    sample: ['count','removedBulkVolume','removedSolidVolume','removedMass','removedGoldFine','removedGoldCoarse'],
  };
  requireState(Object.entries(budgetFields).every(([group,keys])=>
    keys.every(k=>finiteStock(g.budgets?.[group]?.[k]))), 'InvalidNumericState', 'budget incomplet');
  requireState(['depositedBulkVolume','depositedSolidVolume'].every(k=>finiteStock(m.baseline?.sediment?.[k])) &&
    ['depositedFine','depositedCoarse'].every(k=>finiteStock(m.baseline?.gold?.[k])),
    'InvalidNumericState', 'baseline M4 incomplète');
  requireState(['initialAlluvial','primary','reworked','concentrated'].every(k=>
    finiteStock(gold[k]?.fine) && finiteStock(gold[k]?.coarse)), 'InvalidNumericState', 'cumul M6 invalide');
  requireState([e.history,m.history,gold.history,gold.concentrationHistory,h.history].every(Array.isArray) &&
    e.current?.record === e.history.at(-1), 'MissingDependency', 'historique/état M3 absent');
  if (m.currentPeriod != null) requireState(m.current?.record === m.history.at(-1),
    'MissingDependency', 'historique/état M4 absent');
  for (const group of Object.values(g.budgets)) for (const value of Object.values(group)) {
    requireState(finiteStock(value), 'InvalidNumericState', 'budget invalide');
  }
  // Or hors du terrain : prélevé moins restitué en remblai (GRM-GEO-05).
  const sampleTotals = {
    totals: () => ({
      extractedGoldFine: g.budgets.sample.removedGoldFine - (g.budgets.returned?.goldFine ?? 0),
      extractedGoldCoarse: g.budgets.sample.removedGoldCoarse - (g.budgets.returned?.goldCoarse ?? 0),
    }),
  };
  requireState(g.validate().ok && gold.validate({ samples: sampleTotals }).ok,
    'ConservationMismatch', 'géologie/source invalide');
  for (const [cell, source] of gold.sources.sources) requireState(cell < g.cellCount && source.cell === cell &&
    Object.entries(source).every(([k,v]) => Number.isFinite(v) &&
      (k === 'erodedVolumeCompensation' || v >= 0)), 'InvalidNumericState', 'source invalide');
  for (const obj of [e, m, gold, h]) requireState(obj.currentPeriod == null ||
    (uint(obj.currentPeriod) && obj.currentPeriod <= c.period), 'InvalidPhase', 'période future');
  requireState(uint(g.currentPeriod) && g.currentPeriod <= c.period && e.currentPeriod === c.period, 'InvalidPhase', 'période M3');
  if (c.phase !== 'afterM3') requireState(gold.currentPeriod === c.period &&
    gold.processedSedimentCount === n, 'InvalidPhase', 'libération M6 manquante');
  requireState(Boolean(m.prepared) === (c.phase === 'afterIngestion'), 'InvalidPhase', 'préparation M4 incohérente');
  if (m.prepared) requireState(m.prepared.targetPeriod === c.period && m.prepared.before.hydrology === h.current &&
    m.processedCount === n, 'InvalidPhase', 'hydrologie préparée invalide');
  if (c.phase === 'afterM4') requireState(m.currentPeriod === c.period && m.processedCount === n,
    'InvalidPhase', 'M4 non terminée');
  if (h.current) requireState(h.current.size === g.size && h.current.cellCount === g.cellCount &&
    h.current.cellMeters === g.cellMeters && h.current.eventId === h.lastRecord?.eventId && ids.has(h.current.eventId) &&
    h.history.includes(h.lastRecord) && h.validate().ok, 'MissingDependency', 'cache hydrologique invalide');
  // Budgets use their existing numerical tolerances; never a deletion criterion.
  if (c.phase === 'afterIngestion' || c.phase === 'afterM4') requireState(m.validate().ok,
    'ConservationMismatch', 'budgets M4 incohérents');
  return c;
}

// Object graph with references: shared registries, arrays and historical views
// are encoded once. Typed buffers and EVERY scalar Number are binary LE.
export function captureCheckpoint(context) {
  validateCheckpoint(context);
  const nodes = [], seen = new Map(), chunks = []; let offset = 0;
  let scalarPage = null, scalarView = null, scalarOffset = 0, scalarUsed = 0;
  const buffers = new Map();
  const block = (bytes) => { const at = offset; chunks.push(bytes); offset += bytes.length; return at; };
  function encode(value) {
    if (typeof value === 'number') {
      if (!scalarPage || scalarUsed === scalarPage.byteLength) {
        scalarPage = new Uint8Array(65536); scalarOffset = block(scalarPage); scalarUsed = 0;
        scalarView = new DataView(scalarPage.buffer);
      }
      scalarView.setFloat64(scalarUsed, value, true);
      const at = scalarOffset + scalarUsed; scalarUsed += 8;
      return { number: at };
    }
    if (value === undefined) return { undefined: true };
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    requireState(typeof value === 'object', 'InvalidNumericState', 'fonction/symbole non sérialisable');
    if (seen.has(value)) return { ref: seen.get(value) };
    const id = nodes.length; seen.set(value, id); const node = {}; nodes.push(node);
    if (ArrayBuffer.isView(value)) {
      const type = value.constructor.name, method = METHODS[type];
      requireState(method, 'UnsupportedVersion', 'type de tableau inconnu');
      requireState(!buffers.has(value.buffer), 'UnsupportedVersion', 'vues distinctes partageant un buffer');
      buffers.set(value.buffer,value);
      node.type = type; node.length = value.length;
      const bytes = new Uint8Array(value.byteLength), view = new DataView(bytes.buffer);
      for (let i = 0; i < value.length; i++) view[`set${method}`](i * value.BYTES_PER_ELEMENT, value[i], true);
      node.offset = block(bytes);
    } else if (value instanceof Map) {
      node.type = 'Map'; node.entries = Array.from(value, ([k,v]) => [encode(k), encode(v)]);
    } else {
      const proto = Object.getPrototypeOf(value);
      if (Array.isArray(value)) {
        requireState(Object.keys(value).length === value.length &&
          Object.keys(value).every((k,i) => k === String(i)), 'UnsupportedVersion', 'tableau creux/étendu');
        node.length = value.length;
      }
      node.type = Array.isArray(value) ? 'Array' : proto === Object.prototype ? 'Object' : value.constructor?.name;
      requireState(['Array','Object',...Object.keys(CLASSES)].includes(node.type), 'UnsupportedVersion', 'prototype non pris en charge');
      node.props = Object.entries(Object.getOwnPropertyDescriptors(value))
        .filter(([,d]) => d.enumerable).map(([k,d]) => {
          requireState(Object.hasOwn(d,'value'), 'InvalidNumericState', 'accesseur non sérialisable');
          return [k,encode(d.value)];
        });
    }
    return { ref: id };
  }
  const root = encode(context);
  return { metadata: { format: 'grm-m4-binary', version: [1,0], model: M4_CHECKPOINT_MODEL, root, nodes }, chunks, byteLength: offset };
}
async function digest(bytes) {
  requireState(globalThis.crypto?.subtle, 'IntegrityMismatch', 'WebCrypto SHA-256 indisponible');
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}
export async function serializeCheckpoint(capture) {
  const metadata = encoder.encode(JSON.stringify(capture.metadata));
  requireState(uint(metadata.length) && uint(capture.byteLength), 'InvalidNumericState', 'format V1 limité à 4 Gio par section');
  const bytes = new Uint8Array(16 + metadata.length + capture.byteLength + 32);
  bytes.set(encoder.encode('GRMM4V1\0'));
  const view = new DataView(bytes.buffer); view.setUint32(8, metadata.length, true); view.setUint32(12, capture.byteLength, true);
  bytes.set(metadata,16); let offset = 16 + metadata.length;
  for (const chunk of capture.chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  bytes.set(await digest(bytes.subarray(0, offset)), offset);
  return bytes;
}
export async function deserializeCheckpoint(input) {
  requireState(input instanceof Uint8Array && input.length >= 48, 'IntegrityMismatch', 'checkpoint tronqué');
  // Own the input before the first await: callers cannot swap verified bytes.
  const bytes = input.slice(), view = new DataView(bytes.buffer);
  requireState(decoder.decode(bytes.subarray(0,8)) === 'GRMM4V1\0', 'UnsupportedVersion', 'signature incorrecte');
  const mlen = view.getUint32(8,true), blen = view.getUint32(12,true), end = 16 + mlen + blen;
  requireState(end + 32 === bytes.length, 'IntegrityMismatch', 'longueur incorrecte');
  const hash = await digest(bytes.subarray(0,end));
  requireState(hash.every((b,i) => b === bytes[end+i]), 'IntegrityMismatch', 'SHA-256 différent');
  let metadata; try { metadata = JSON.parse(decoder.decode(bytes.subarray(16,16+mlen))); }
  catch { throw new CheckpointError('IntegrityMismatch', 'métadonnées invalides'); }
  requireState(metadata.format === 'grm-m4-binary' && metadata.version?.[0] === 1 && metadata.version?.[1] === 0,
    'UnsupportedVersion', 'format incompatible');
  requireState(metadata.model === M4_CHECKPOINT_MODEL, 'IncompatibleModel', 'modèle incompatible');
  requireState(Array.isArray(metadata.nodes), 'IntegrityMismatch', 'graphe absent');
  const data = new DataView(bytes.buffer,16+mlen,blen), nodes = metadata.nodes;
  const bounds = (at, length) => requireState(Number.isSafeInteger(at) && at >= 0 &&
    Number.isSafeInteger(length) && length >= 0 && at + length <= blen, 'IntegrityMismatch', 'bloc hors limites');
  const objects = nodes.map((n) => {
    if (Object.hasOwn(TYPES,n.type)) { const C = TYPES[n.type]; requireState(uint(n.length), 'IntegrityMismatch', 'longueur typée'); bounds(n.offset,n.length*C.BYTES_PER_ELEMENT);
      return new C(n.length); }
    if (n.type === 'Map') return new Map();
    if (n.type === 'Array') { requireState(uint(n.length) && n.length <= mlen && n.props?.length === n.length, 'IntegrityMismatch', 'longueur tableau'); return new Array(n.length); }
    if (n.type === 'Object') return {};
    requireState(Object.hasOwn(CLASSES,n.type), 'UnsupportedVersion', 'classe inconnue');
    return Object.create(CLASSES[n.type].prototype);
  });
  function decode(v) {
    if (v == null || typeof v !== 'object') return v;
    if (Object.hasOwn(v,'number')) { bounds(v.number,8); return data.getFloat64(v.number,true); }
    if (v.undefined === true) return undefined;
    requireState(uint(v.ref) && v.ref < objects.length, 'MissingDependency', 'référence hors graphe');
    return objects[v.ref];
  }
  nodes.forEach((n,i) => {
    const target = objects[i];
    if (Object.hasOwn(TYPES,n.type)) {
      for (let j = 0; j < n.length; j++) target[j] = data[`get${METHODS[n.type]}`](n.offset+j*target.BYTES_PER_ELEMENT,true);
    } else if (n.type === 'Map') {
      requireState(Array.isArray(n.entries),'IntegrityMismatch','Map invalide');
      for (const [k,v] of n.entries) target.set(decode(k),decode(v));
    } else {
      requireState(Array.isArray(n.props),'IntegrityMismatch','propriétés absentes');
      for (const [k,v] of n.props) {
        if (n.type === 'Array') requireState(String(Number(k)) === k && uint(Number(k)) &&
          Number(k) < n.length, 'IntegrityMismatch', 'indice de tableau invalide');
        requireState(typeof k === 'string' && !['__proto__','prototype','constructor'].includes(k) && !Object.hasOwn(target,k),
          'IntegrityMismatch','propriété interdite/dupliquée');
        requireState(!Object.hasOwn(CLASSES,n.type) || typeof CLASSES[n.type].prototype[k] !== 'function',
          'IntegrityMismatch','méthode masquée');
        Object.defineProperty(target,k,{value:decode(v),enumerable:true,writable:true,configurable:true});
      }
    }
  });
  return decode(metadata.root);
}
export async function restoreCheckpoint(bytes) {
  try {
    const candidate = await deserializeCheckpoint(bytes);
    validateCheckpoint(candidate);
    // Reattach derived map bounds only after the detached candidate is valid.
    candidate.state.geology.events.bindCellCount(candidate.state.geology.cellCount);
    return candidate;
  } catch (error) {
    if (error instanceof CheckpointError) throw error;
    throw new CheckpointError('IntegrityMismatch', `structure invalide : ${error.message}`);
  }
}
export async function restoreCheckpointInto(holder, bytes) {
  const expected = holder.current, revision = expected?.revision, dirty = expected?.dirty;
  const candidate = await restoreCheckpoint(bytes);
  requireState(holder.current === expected && expected?.revision === revision && expected?.dirty === dirty, 'UncommittedCheckpoint', 'état vivant remplacé pendant la lecture');
  holder.current = candidate;
  return candidate;
}

// Adapter contract: candidate objects immutable/durable; CAS of head atomic and
// durable. No filesystem assumption. A failed candidate write never changes head.
export async function publishCheckpoint(store, context) {
  const captured = captureCheckpoint(context);
  const expected = await store.readHead();
  const bytes = await serializeCheckpoint(captured);
  await restoreCheckpoint(bytes);
  const id = await store.writeCandidate(bytes);
  const readback = await store.readCandidate(id);
  requireState(readback instanceof Uint8Array && readback.length === bytes.length &&
    bytes.every((b,i) => b === readback[i]), 'IntegrityMismatch', 'candidat différent après écriture');
  // Byte equality to the already restored/validated candidate is sufficient;
  // avoid hydrating the complete graph a second time before publication.
  requireState(await store.compareAndSwapHead(expected,id), 'UncommittedCheckpoint', 'publication concurrente');
  return id;
}
export async function restorePublishedCheckpoint(store) {
  const id = await store.readHead();
  requireState(id != null,'MissingDependency','aucun checkpoint publié');
  return restoreCheckpoint(await store.readCandidate(id));
}
