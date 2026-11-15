import assert from 'node:assert/strict';
import { GeologyState, ErosionState, SedimentationState, GoldCycleState, HydrologyState,
  GeomorphologyState, PROCESS, LITHO, MATERIAL, GRAIN_CLASS, EROSION_MECHANISM,
  TRANSPORT_STATUS, MATERIAL_PROPERTIES, EVENT_TYPE, TOLERANCE } from '../src/v2/index.js';
import { createCheckpointContext, advanceCheckpoint, captureCheckpoint, serializeCheckpoint,
  deserializeCheckpoint, restoreCheckpoint, restoreCheckpointInto, publishCheckpoint,
  restorePublishedCheckpoint } from '../src/v2/m4Checkpoint.js';

const cases = [];
const test = (name, run) => cases.push({name,run});
function fixture({ size = 2, boundary = 'open' } = {}) {
  const geology = new GeologyState({size,cellMeters:4,
    bedrockTop:Array.from({length:size*size},(_,i)=>100-i)});
  geology.addDeposit(0,{period:0,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,
    thickness:0.1,porosity:0.3,goldFine:1,goldCoarse:2});
  const hydrology = new HydrologyState({geology,boundary});
  const erosion = new ErosionState({geology,hydrologyState:hydrology});
  const sediment = erosion.sediment;
  const sedimentation = new SedimentationState({erosionState:erosion});
  const gold = new GoldCycleState({geology,erosionState:erosion,sedimentationState:sedimentation,
    sources:[{cell:0,thickness:1,goldFine:3,goldCoarse:4}]});
  const geomorphology = new GeomorphologyState({geology,hydrology});
  erosion.erodePeriod({period:0});
  return createCheckpointContext({geology,hydrology,erosion,sediment,sedimentation,gold,geomorphology},
    {phase:'afterM3',period:0,continuation:{schedule:[{period:1}]}});
}
const bytes = async(c) => serializeCheckpoint(captureCheckpoint(c));
const oracleView = new DataView(new ArrayBuffer(8));
function units(n) {
  assert.ok(Number.isFinite(n) && n >= 0);
  oracleView.setFloat64(0,n);const bits=oracleView.getBigUint64(0);
  const exponent=Number((bits>>52n)&2047n);
  return ((bits&((1n<<52n)-1n))|(exponent?1n<<52n:0n)) << BigInt(exponent?exponent-1:0);
}
function physical(c) {
  const result=Object.fromEntries(['bulkVolume','solidVolume','mass','goldFine','goldCoarse'].map(k=>[k,0n]));
  const add=(r)=>{for(const k of Object.keys(result))result[k]+=units(r[k]);};
  const s=c.state;
  for(let cell=0;cell<s.geology.cellCount;cell++)for(const r of s.geology.strata.column(cell)){
    const bulkVolume=r.thickness*s.geology.cellArea,solidVolume=bulkVolume*(1-r.porosity);
    add({bulkVolume,solidVolume,mass:solidVolume*MATERIAL_PROPERTIES[r.litho].grainDensity,
      goldFine:r.goldFine,goldCoarse:r.goldCoarse});
  }
  for(const p of s.sedimentation.transport.packets){add(p.remaining);add(p.exported);}
  for(let i=s.sedimentation.processedCount;i<s.sediment.length;i++)add(s.sediment.record(i));
  for(const source of s.gold.sources.sources.values()){
    result.goldFine+=units(source.remainingFine);result.goldCoarse+=units(source.remainingCoarse);
  }
  return result;
}
function equivalent(a,b) {
  assert.deepEqual(physical(a),physical(b), 'oracle indépendant des cinq stocks');
  assert.deepEqual(captureCheckpoint(a),captureCheckpoint(b));
  for (const c of [a,b]) {
    const s=c.state;
    assert.equal(s.sedimentation.sediment,s.sediment);
    assert.equal(s.gold.sediment,s.sediment);
    assert.equal(s.gold.sources.sources instanceof Map,true);
    assert.equal(s.geology.strata.porosity instanceof Float32Array,true);
    assert.equal(s.geology.strata.goldFine instanceof Float64Array,true);
    assert.equal(s.hydrology.lastRecord,s.hydrology.history.at(-1));
  }
}
function cycle(c, count=8) { for(let i=0;i<count;i++) advanceCheckpoint(c); return c; }
function m3Context({size=2,cellMeters=4,boundary='closed',bedrockTop=null,deposits=[],
  sources=[],erosionOptions={},period=0}={}) {
  const geology=new GeologyState({size,cellMeters,
    bedrockTop:bedrockTop??Array.from({length:size*size},(_,i)=>100-i)});
  for(const d of deposits) geology.addDeposit(d.cell,{period,
    process:d.process??PROCESS.CHANNEL,litho:d.litho??LITHO.GRAVEL,
    thickness:d.thickness,porosity:d.porosity??0,
    goldFine:d.goldFine??0,goldCoarse:d.goldCoarse??0});
  const hydrology=new HydrologyState({geology,boundary,channelThreshold:1});
  const erosion=new ErosionState({geology,hydrologyState:hydrology,
    erosionOptions:{baseDepth:1,maxBedrockDepthPerPeriod:0,lateralFraction:0,
      referenceDischarge:16,...erosionOptions}});
  const sediment=erosion.sediment;
  const sedimentation=new SedimentationState({erosionState:erosion});
  const gold=new GoldCycleState({geology,erosionState:erosion,
    sedimentationState:sedimentation,sources});
  const geomorphology=new GeomorphologyState({geology,hydrology});
  erosion.erodePeriod({period});
  return createCheckpointContext({geology,hydrology,erosion,sediment,sedimentation,
    gold,geomorphology},{phase:'afterM3',period});
}
// Physical M3: one GRAVEL stratum is deposited then eroded through the normal
// M3 path. Its record, budget and erosion history all come from that operation.
function materialFixture({cell=0,boundary='closed',bulk=1,solid=1,
  goldFine=0.01,goldCoarse=0.02}={}) {
  const thickness=bulk/16,porosity=1-solid/bulk;
  assert.ok(thickness>TOLERANCE.thickness,'strate M3 représentable requise');
  return m3Context({boundary,deposits:[{cell,thickness,porosity,goldFine,goldCoarse}],
    erosionOptions:{maxDepthPerPeriod:thickness}});
}
// Subnormal target produced physically: a thin stratum is buried between two
// erodible donor strata and removed by the same real M3 erosion.
function thinMaterialFixture({boundary='closed',cell=0,thin=Number.MIN_VALUE}={}) {
  const cover=0.1,goldFine=Number.MIN_VALUE,goldCoarse=2*Number.MIN_VALUE;
  const context=m3Context({boundary,deposits:[
    {cell,thickness:cover,porosity:0},
    {cell,thickness:thin,porosity:0,goldFine,goldCoarse},
    {cell,thickness:cover,porosity:0}],
    erosionOptions:{maxDepthPerPeriod:2*cover}});
  const records=Array.from({length:context.state.sediment.length},
    (_,i)=>context.state.sediment.record(i));
  const target=records.find(r=>r.bulkVolume>0&&r.bulkVolume<1e-9);
  assert.ok(target,'enregistrement subnormal M3 produit');
  return {context,target};
}
// Explicitly synthetic edge/corruption input. It is never credited to M3
// budgets or history; negative tests must be refused by integration validation.
function injectRecord(c,values={}) {
  const event=c.state.geology.events.add({type:EVENT_TYPE.UNCONFORMITY,
    period:c.period,cell:values.cell??0});
  const r={eventId:event.id,period:c.period,cell:0,origin:MATERIAL.SEDIMENT,
    process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,grainClass:GRAIN_CLASS.GRAVEL,
    mechanism:EROSION_MECHANISM.VERTICAL,partial:false,bulkVolume:1,solidVolume:1,
    mass:2650,goldFine:0.01,goldCoarse:0.02,...values};
  c.state.sediment.push(r);
  return r;
}
function c2Fixture() {
  const area=1e4,firstVolume=1e12,secondVolume=1.53,firstDepth=firstVolume/area;
  const geology=new GeologyState({size:2,cellMeters:Math.sqrt(area),
    bedrockTop:[1e8,-1e8,-1e8,-1e8]});
  const hydrology=new HydrologyState({geology,boundary:'closed',channelThreshold:1});
  const erosion=new ErosionState({geology,hydrologyState:hydrology,
    erosionOptions:{baseDepth:1,maxDepthPerPeriod:firstDepth,
      maxBedrockDepthPerPeriod:firstDepth,lateralFraction:0,referenceDischarge:16}});
  const sediment=erosion.sediment;
  const sedimentation=new SedimentationState({erosionState:erosion});
  const gold=new GoldCycleState({geology,erosionState:erosion,
    sedimentationState:sedimentation,
    sources:[{cell:0,thickness:2*firstDepth,goldFine:3,goldCoarse:4}]});
  const geomorphology=new GeomorphologyState({geology,hydrology});
  erosion.erodePeriod({period:1});
  gold.releaseSources({period:1});
  erosion.erodePeriod({period:2,maxDepthPerPeriod:secondVolume/area,
    maxBedrockDepthPerPeriod:secondVolume/area});
  gold.releaseSources({period:2});
  return createCheckpointContext({geology,hydrology,erosion,sediment,sedimentation,
    gold,geomorphology},{phase:'afterM3',period:2});
}
function memoryStore() {
  const objects=new Map();let head=null,id=0;
  return {objects,readHead:async()=>head,writeCandidate:async(bytes)=>{
    const key=String(++id);objects.set(key,bytes.slice());return key;},
    readCandidate:async(key)=>objects.get(key)?.slice(),
    compareAndSwapHead:async(expected,next)=>{if(head!==expected)return false;head=next;return true;}};
}
function extractionFixture({goldFine=0,goldCoarse=0}={}) {
  const geology=new GeologyState({size:2,cellMeters:4,bedrockTop:[1000,990,980,970]});
  geology.addDeposit(0,{period:0,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,
    thickness:1,porosity:0.3,goldFine,goldCoarse});
  const hydrology=new HydrologyState({geology,boundary:'closed',channelThreshold:1});
  const erosion=new ErosionState({geology,hydrologyState:hydrology});
  const sediment=erosion.sediment;
  const sedimentation=new SedimentationState({erosionState:erosion});
  const gold=new GoldCycleState({geology,erosionState:erosion,
    sedimentationState:sedimentation});
  erosion.erodePeriod({period:0,baseDepth:0});
  return createCheckpointContext({geology,hydrology,erosion,sediment,sedimentation,gold},
    {phase:'afterM3',period:0});
}
function f1Fixture(strata=false) {
  const geology=new GeologyState({size:2,cellMeters:4,bedrockTop:[1000,990,980,970]});
  if(strata)geology.addDeposit(0,{period:0,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,
    thickness:1,porosity:.25,goldFine:1,goldCoarse:2});
  const hydrology=new HydrologyState({geology,boundary:'closed',channelThreshold:1});
  const erosion=new ErosionState({geology,hydrologyState:hydrology,erosionOptions:{baseDepth:1,
    maxDepthPerPeriod:1/16,maxBedrockDepthPerPeriod:1/16,lateralFraction:0,referenceDischarge:16}});
  const sediment=erosion.sediment,sedimentation=new SedimentationState({erosionState:erosion});
  const gold=new GoldCycleState({geology,erosionState:erosion,sedimentationState:sedimentation});
  erosion.erodePeriod({period:0});
  return createCheckpointContext({geology,hydrology,erosion,sediment,sedimentation,gold},{phase:'afterM3',period:0});
}
for(const [strata,field,expected,value] of [[false,'mass',2700,2800],[true,'mass',1987.5,2087.5],
  [true,'solidVolume',.75,.375]]) test(`F1 ${strata?'strate':'substratum'} ${field} quatre frontières`,async()=>{
  for(const phase of ['afterM3','afterM6','afterIngestion','afterM4']) {
    const c=f1Fixture(strata);while(c.phase!==phase)advanceCheckpoint(c);
    const ledger=c.state.sediment;assert.equal(ledger[field][0],expected);
    const capture=captureCheckpoint(c),before=physical(c),holder={current:c};
    ledger[field][0]=value;assert.equal(c.state.erosion.validateSedimentFlows().ok,false);
    assert.throws(()=>captureCheckpoint(c),e=>e.code==='ConservationMismatch');ledger[field][0]=expected;
    const owner=capture.metadata.nodes.find(n=>n.type==='SedimentLedger');
    const node=capture.metadata.nodes[owner.props.find(([k])=>k===field)[1].ref];
    let at=0;for(const chunk of capture.chunks){if(node.offset>=at && node.offset+8<=at+chunk.length){
      new DataView(chunk.buffer,chunk.byteOffset,chunk.byteLength).setFloat64(node.offset-at,value,true);break;}at+=chunk.length;}
    const corrupt=await serializeCheckpoint(capture);
    await assert.rejects(()=>restoreCheckpointInto(holder,corrupt),e=>e.code==='ConservationMismatch');
    assert.equal(holder.current,c);assert.deepEqual(physical(c),before);
    const restored=await restoreCheckpoint(await bytes(c));cycle(c,4);cycle(restored,4);equivalent(c,restored);
  }
});
for(const phase of ['afterM3','afterM6','afterIngestion','afterM4']) test(`continuation ${phase}`,async()=>{
  const c=fixture();while(c.phase!==phase)advanceCheckpoint(c);
  const restored=await restoreCheckpoint(await bytes(c));equivalent(c,restored);
  cycle(c);cycle(restored);equivalent(c,restored);
});
test('référence directe sans coordinateur et options préparées',async()=>{
  const a=fixture({boundary:'closed'}),b=fixture({boundary:'closed'});
  const options={maxTravelSteps:1,referenceSlope:0.03,reason:'options conservées'};
  for(let period=0;period<3;period++){
    a.state.gold.releaseSources({period});
    a.state.sedimentation.depositPeriod({period,...options});
    a.phase='afterM4';a.revision+=3;
    advanceCheckpoint(b);advanceCheckpoint(b,options);
    const r=await restoreCheckpoint(await bytes(b));advanceCheckpoint(r);
    equivalent(a,r);
    Object.assign(b,r);
    if(period<2){a.state.erosion.erodePeriod({period:period+1});
      a.period++;a.phase='afterM3';a.revision++;advanceCheckpoint(b);}
  }
});
test('provenance, registre unique et cinq métriques',async()=>{
  const a=materialFixture({cell:0}),b=materialFixture({cell:1});
  assert.notDeepEqual(await bytes(a),await bytes(b));
  for(const c of [a,b]){const r=await restoreCheckpoint(await bytes(c));
    assert.deepEqual(c.state.sediment.record(c.state.sediment.length-1),
      r.state.sediment.record(r.state.sediment.length-1));
    advanceCheckpoint(c);advanceCheckpoint(r);equivalent(c,r);}
});
test('minuscules et subnormaux accessibles après ingestion C4',async()=>{
  const {context:c,target}=thinMaterialFixture();
  const r=await restoreCheckpoint(await bytes(c));equivalent(c,r);
  for(const s of [c,r]){advanceCheckpoint(s);advanceCheckpoint(s);
    const packet=s.state.sedimentation.transport.packets.find(p=>
      p.initial.bulkVolume===target.bulkVolume);
    assert.ok(packet,'fragment subnormal M3 ingéré');
    assert.equal(packet.initial.goldFine,target.goldFine);
    const copy=await restoreCheckpoint(await bytes(s));equivalent(s,copy);}
  equivalent(c,r);
});
test('compensation C2 et continuation des sources',async()=>{
  const c=c2Fixture(),internal=c.state.gold.sources.sources.get(0);
  assert.ok(internal.erodedVolumeCompensation<0);
  const r=await restoreCheckpoint(await bytes(c));
  for(const input of [0,0.01,0.25,1]) assert.deepEqual(c.state.gold.sources.release(0,input),r.state.gold.sources.release(0,input));
  assert.deepEqual(c.state.gold.sources.snapshot(),r.state.gold.sources.snapshot());
});
test('événements, budgets, allocations et cache sans replay',async()=>{
  const c=fixture();cycle(c,3);const r=await restoreCheckpoint(await bytes(c));
  equivalent(c,r);assert.equal(r.state.geology.events.nextId,c.state.geology.events.nextId);
  assert.deepEqual(r.state.geology.budgets,c.state.geology.budgets);
  const before=r.state.geology.events.length;
  r.state.hydrology.recompute({period:r.period});assert.equal(r.state.geology.events.length,before);
});
test('intégrité, troncature et restauration transactionnelle',async()=>{
  const c=fixture(),saved=await bytes(c),holder={current:c};
  for(const broken of [saved.subarray(0,saved.length-1),saved.slice()]){
    if(broken.length===saved.length)broken[broken.length-40]^=1;
    await assert.rejects(()=>restoreCheckpointInto(holder,broken));assert.equal(holder.current,c);
  }
  await restoreCheckpointInto(holder,saved);assert.notEqual(holder.current,c);equivalent(c,holder.current);
});
test('versions, dépendances et curseurs incompatibles',async()=>{
  const c=fixture();const saved=captureCheckpoint(c);
  saved.metadata.version=[2,0];await assert.rejects(async()=>restoreCheckpoint(await serializeCheckpoint(saved)),e=>e.code==='UnsupportedVersion');
  saved.metadata.version=[1,0];saved.metadata.model='unknown';
  await assert.rejects(async()=>restoreCheckpoint(await serializeCheckpoint(saved)),e=>e.code==='IncompatibleModel');
  const r=await deserializeCheckpoint(await bytes(c));r.state.sedimentation.processedCount=1000;
  assert.throws(()=>captureCheckpoint(r),e=>e.code==='InvalidCursor');
  r.state.sedimentation.processedCount=0;r.state.gold.sediment={};
  assert.throws(()=>captureCheckpoint(r),e=>e.code==='MissingDependency');
});
test('invariants après désérialisation, même avec SHA recalculé',async()=>{
  const c=fixture(),saved=captureCheckpoint(c);
  const node=saved.metadata.nodes.find(n=>n.type==='SedimentationState');
  const at=node.props.find(([k])=>k==='processedCount')[1].number;
  let start=0;
  for(const chunk of saved.chunks){if(at>=start && at+8<=start+chunk.length){
    new DataView(chunk.buffer,chunk.byteOffset,chunk.byteLength).setFloat64(at-start,999999,true);break;}
    start+=chunk.length;
  }
  const holder={current:c};
  const rehashed=await serializeCheckpoint(saved);
  await assert.rejects(()=>restoreCheckpointInto(holder,rehashed),e=>e.code==='InvalidCursor');
  assert.equal(holder.current,c);
});
test('publication interrompue garde le dernier checkpoint valide',async()=>{
  const c=fixture(),store=memoryStore();const first=await publishCheckpoint(store,c);
  const failed={...store,writeCandidate:async(b)=>{await store.writeCandidate(b.subarray(0,30));throw Error('interruption');}};
  await assert.rejects(()=>publishCheckpoint(failed,c));assert.equal(await store.readHead(),first);
  equivalent(c,await restorePublishedCheckpoint(store));
  const corrupt={...store,readCandidate:async()=>new Uint8Array(10)};
  await assert.rejects(()=>publishCheckpoint(corrupt,c));assert.equal(await store.readHead(),first);
});
test('erreur après mutations : dernier checkpoint, aucun double traitement',async()=>{
  const c=materialFixture({boundary:'closed'});advanceCheckpoint(c);advanceCheckpoint(c);const saved=await bytes(c);
  const clean=await restoreCheckpoint(saved);advanceCheckpoint(clean);
  // Inject failure after actual stratum credit, not before the first mutation.
  const geology=c.state.geology,original=geology.addDeposit.bind(geology);
  geology.addDeposit=(...args)=>{original(...args);throw Error('interruption après crédit');};
  assert.throws(()=>advanceCheckpoint(c),/interruption/);
  assert.throws(()=>captureCheckpoint(c),e=>e.code==='UncommittedCheckpoint');
  const holder={current:c};
  const restored=await restoreCheckpointInto(holder,saved);
  assert.equal(holder.current,restored);
  advanceCheckpoint(restored);equivalent(clean,restored);
});

test('checkpoint extraction: avant extraction',async()=>{
  const c=extractionFixture({goldFine:1,goldCoarse:2});
  const restored=await restoreCheckpoint(await bytes(c));
  equivalent(c,restored);
});

for(const [label,goldFine,goldCoarse] of [
  ['sans or',0,0],['or fin',1,0],['or grossier',0,2],['deux classes',1,2],
]) test(`checkpoint extraction: ${label}`,async()=>{
  const c=extractionFixture({goldFine,goldCoarse});
  const before=c.state.geology.totals(),beforeMass=c.state.geology.strata.validate().totals.mass;
  const saved=await bytes(c);
  const restoredBefore=await restoreCheckpoint(saved);
  equivalent(c,restoredBefore);
  const result=c.state.geology.extractMaterial(0,{volume:0.01,sampleArea:0.1,period:0});
  assert.ok(result.removedBulkVolume>0);
  if(goldFine) assert.ok(result.removedGoldFine>0); else assert.equal(result.removedGoldFine,0);
  if(goldCoarse) assert.ok(result.removedGoldCoarse>0); else assert.equal(result.removedGoldCoarse,0);
  const after=c.state.geology.totals(),afterMass=c.state.geology.strata.validate().totals.mass;
  assert.ok(Math.abs(before.bulkVolume-after.bulkVolume-result.removedBulkVolume)<=TOLERANCE.volume);
  assert.ok(Math.abs(before.solidVolume-after.solidVolume-result.removedSolidVolume)<=TOLERANCE.volume);
  assert.ok(Math.abs(beforeMass-afterMass-result.removedMass)<=TOLERANCE.mass);
  assert.ok(Math.abs(before.goldFine-after.goldFine-result.removedGoldFine)<=TOLERANCE.gold);
  assert.ok(Math.abs(before.goldCoarse-after.goldCoarse-result.removedGoldCoarse)<=TOLERANCE.gold);
  assert.equal(c.state.geology.budgets.sample.count,1);
  assert.equal(c.state.geology.budgets.sample.removedGoldFine,result.removedGoldFine);
  assert.equal(c.state.geology.budgets.sample.removedGoldCoarse,result.removedGoldCoarse);
  const capture=captureCheckpoint(c);
  const restored=await restoreCheckpoint(await serializeCheckpoint(capture));
  equivalent(c,restored);
  assert.deepEqual(captureCheckpoint(restored),capture);
  assert.deepEqual(captureCheckpoint(c),capture);
});

test('checkpoint extraction: nouvelle extraction après restauration',async()=>{
  const c=extractionFixture({goldFine:1,goldCoarse:2});
  c.state.geology.extractMaterial(0,{volume:0.01,sampleArea:0.1,period:0});
  const restored=await restoreCheckpoint(await bytes(c));
  const before=restored.state.geology.totals(),beforeMass=restored.state.geology.strata.validate().totals.mass;
  const result=restored.state.geology.extractMaterial(0,{volume:0.02,sampleArea:0.2,period:0});
  const after=restored.state.geology.totals(),afterMass=restored.state.geology.strata.validate().totals.mass;
  assert.equal(restored.state.geology.budgets.sample.count,2);
  assert.ok(Math.abs(before.bulkVolume-after.bulkVolume-result.removedBulkVolume)<=TOLERANCE.volume);
  assert.ok(Math.abs(before.solidVolume-after.solidVolume-result.removedSolidVolume)<=TOLERANCE.volume);
  assert.ok(Math.abs(beforeMass-afterMass-result.removedMass)<=TOLERANCE.mass);
  assert.ok(Math.abs(before.goldFine-after.goldFine-result.removedGoldFine)<=TOLERANCE.gold);
  assert.ok(Math.abs(before.goldCoarse-after.goldCoarse-result.removedGoldCoarse)<=TOLERANCE.gold);
  const capture=captureCheckpoint(restored);
  const again=await restoreCheckpoint(await serializeCheckpoint(capture));
  equivalent(restored,again);
  assert.deepEqual(captureCheckpoint(again),capture);
});

test('checkpoint extraction: budgets de prélèvement incohérents refusés',async()=>{
  const c=extractionFixture({goldFine:1,goldCoarse:2});
  c.state.geology.extractMaterial(0,{volume:0.01,sampleArea:0.1,period:0});
  const saved=captureCheckpoint(c);
  const sample=c.state.geology.budgets.sample;
  const fine=sample.removedGoldFine,coarse=sample.removedGoldCoarse,bulk=sample.removedBulkVolume;
  sample.removedGoldFine+=1;
  assert.throws(()=>captureCheckpoint(c),e=>['ConservationMismatch','InvalidNumericState'].includes(e.code));
  sample.removedGoldFine=fine;
  sample.removedGoldCoarse+=1;
  assert.throws(()=>captureCheckpoint(c),e=>['ConservationMismatch','InvalidNumericState'].includes(e.code));
  sample.removedGoldCoarse=coarse;
  sample.removedBulkVolume+=1;
  assert.throws(()=>captureCheckpoint(c),e=>['ConservationMismatch','InvalidNumericState'].includes(e.code));
  sample.removedBulkVolume=bulk;
  assert.deepEqual(captureCheckpoint(c),saved);
});
test('capture détachée, CAS et ancienne sauvegarde audit',async()=>{
  const c=fixture(),expected=await bytes(c),capture=captureCheckpoint(c);
  c.continuation.schedule[0].period=123;
  const restored=await restoreCheckpoint(await serializeCheckpoint(capture));
  assert.equal(restored.continuation.schedule[0].period,1);
  assert.deepEqual(await bytes(restored),expected);
  const store=memoryStore();await publishCheckpoint(store,c);const head=await store.readHead();
  await assert.rejects(()=>publishCheckpoint({...store,compareAndSwapHead:async()=>false},c),e=>e.code==='UncommittedCheckpoint');
  assert.equal(await store.readHead(),head);
  assert.throws(()=>captureCheckpoint(c.state.sedimentation.snapshot()),e=>e.code==='UnsupportedVersion');
});
test('fragment nul ou incohérent',async()=>{
  // Explicit zero marker: no material, no budget/history credit.
  const c=materialFixture({boundary:'closed'});
  injectRecord(c,{bulkVolume:0,solidVolume:0,mass:0,goldFine:0,goldCoarse:0});
  advanceCheckpoint(c);advanceCheckpoint(c);const restored=await restoreCheckpoint(await bytes(c));equivalent(c,restored);
  // Explicit historical corruption, never presented as M3 production.
  const bad=materialFixture({boundary:'closed'});
  injectRecord(bad,{bulkVolume:1,solidVolume:0,mass:0,goldFine:0.00005,goldCoarse:0});
  bad.state.sediment.bulkVolume[bad.state.sediment.length-1]=0;
  assert.throws(()=>captureCheckpoint(bad),e=>e.code==='InvalidNumericState');
});
test('dépôt impossible : remaining actif et checkpoint valide',async()=>{
  const c=materialFixture({boundary:'closed'});
  c.state.sedimentation.options.maxTravelSteps=1;
  advanceCheckpoint(c);advanceCheckpoint(c);const saved=await bytes(c);
  advanceCheckpoint(c);
  const r=await restoreCheckpoint(await bytes(c));equivalent(c,r);
  const previous=await restoreCheckpoint(saved);advanceCheckpoint(previous);equivalent(c,previous);
  assert.ok(r.state.sedimentation.transport.packets.length>0);
  assert.ok(r.state.sedimentation.transport.packets.every(p=>
    p.status===TRANSPORT_STATUS.IN_TRANSIT&&p.deposited.bulkVolume===0));
});

test('H2-01 masse injectée sans production M3 refusée',async()=>{
  const c=materialFixture({boundary:'closed'});
  const beforeHistory=c.state.erosion.history.map(r=>r.removedMass);
  const physicalMass=1e-10*MATERIAL_PROPERTIES[LITHO.GRAVEL].grainDensity;
  assert.ok(Math.abs(physicalMass-2.65e-7)<=1e-20,'masse physique attendue ~2,65e-7 kg');
  injectRecord(c,{bulkVolume:1e-10,solidVolume:1e-10,mass:100,goldFine:0,goldCoarse:0});
  assert.deepEqual(c.state.erosion.history.map(r=>r.removedMass),beforeHistory,
    'aucune histoire M3 ajoutée pour la masse injectée');
  assert.equal(c.state.erosion.validateSedimentFlows().ok,false);
  assert.throws(()=>captureCheckpoint(c),e=>e.code==='ConservationMismatch');
});

let failures=0;
for(const {name,run} of cases){try{await run();console.log(`PASS checkpoint ${name}`);}catch(e){failures++;console.error(`FAIL ${name}`,e.stack);}}
console.log(`${cases.length-failures}/${cases.length} checkpoints conformes`);
process.exitCode=failures?1:0;
