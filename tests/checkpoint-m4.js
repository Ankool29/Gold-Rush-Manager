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
function creditM3(c, material) {
  const erosion=c.state.erosion;
  const history={period:material.period,removedMass:material.mass};
  erosion.history.push(history);
  erosion.current={...(erosion.current??{}),record:history};
}
function record(c,values={}, {fromSource=false}={}) {
  const geology=c.state.geology,cell=values.cell??0,area=geology.cellArea;
  const base={period:c.period,cell,origin:MATERIAL.SEDIMENT,process:PROCESS.CHANNEL,
    litho:LITHO.GRAVEL,grainClass:GRAIN_CLASS.GRAVEL,mechanism:EROSION_MECHANISM.VERTICAL,
    partial:false,bulkVolume:1,solidVolume:1,mass:2650,goldFine:0.01,goldCoarse:0.02,...values};
  const thickness=base.bulkVolume/area;
  // A representable stratum is deposited then fully eroded: budgets, stored
  // matter and ledger stay consistent without replaying the erosion planner.
  if (base.bulkVolume>TOLERANCE.volume && base.solidVolume>TOLERANCE.volume &&
      base.solidVolume<=base.bulkVolume && thickness>TOLERANCE.thickness) {
    const porosity=1-base.solidVolume/base.bulkVolume;
    if (porosity>=0 && porosity<=1) {
      geology.addDeposit(cell,{period:c.period,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,
        thickness,porosity,goldFine:base.goldFine,goldCoarse:base.goldCoarse});
      const baseline=c.state.sedimentation.baseline;
      baseline.sediment.depositedBulkVolume=geology.budgets.sediment.depositedBulkVolume;
      baseline.sediment.depositedSolidVolume=geology.budgets.sediment.depositedSolidVolume;
      baseline.gold.depositedFine=geology.budgets.gold.depositedFine;
      baseline.gold.depositedCoarse=geology.budgets.gold.depositedCoarse;
      const eroded=geology.erode(cell,thickness,{period:c.period,recordUnconformity:true});
      const removed=eroded.removedStrata[0];
      if (removed && eroded.removedStrata.length===1) {
        const properties=MATERIAL_PROPERTIES[removed.litho];
        const bulkVolume=removed.thickness*area;
        const solidVolume=bulkVolume*(1-removed.porosity);
        const material={eventId:eroded.erosionEventId,period:c.period,cell,
          origin:MATERIAL.SEDIMENT,process:removed.process,litho:removed.litho,
          grainClass:properties.grainClass,mechanism:EROSION_MECHANISM.VERTICAL,
          partial:removed.partial,bulkVolume,solidVolume,
          mass:solidVolume*properties.grainDensity,goldFine:removed.goldFine,
          goldCoarse:removed.goldCoarse};
        if (!fromSource) {
          c.state.gold.initialAlluvial.fine += material.goldFine;
          c.state.gold.initialAlluvial.coarse += material.goldCoarse;
        }
        creditM3(c,material);
        return material;
      }
    }
  }
  // Non-representable (subnormal) input: keep the exact metrics but credit the
  // gold to the source-release ledger and the mass to the erosion history.
  const e=geology.events.add({type:EVENT_TYPE.UNCONFORMITY,period:c.period,cell});
  if (!fromSource) {
    c.state.gold.initialAlluvial.fine += base.goldFine;
    c.state.gold.initialAlluvial.coarse += base.goldCoarse;
  }
  geology.budgets.gold.sourceReleasedFine += base.goldFine;
  geology.budgets.gold.sourceReleasedCoarse += base.goldCoarse;
  const result={...base,eventId:e.id};
  creditM3(c,result);
  return result;
}
function memoryStore() {
  const objects=new Map();let head=null,id=0;
  return {objects,readHead:async()=>head,writeCandidate:async(bytes)=>{
    const key=String(++id);objects.set(key,bytes.slice());return key;},
    readCandidate:async(key)=>objects.get(key)?.slice(),
    compareAndSwapHead:async(expected,next)=>{if(head!==expected)return false;head=next;return true;}};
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
  const a=fixture(),b=fixture();
  a.state.sediment.push(record(a,{cell:0}));b.state.sediment.push(record(b,{cell:1}));
  assert.notDeepEqual(await bytes(a),await bytes(b));
  for(const c of [a,b]){const r=await restoreCheckpoint(await bytes(c));
    assert.deepEqual(c.state.sediment.record(c.state.sediment.length-1),
      r.state.sediment.record(r.state.sediment.length-1));
    advanceCheckpoint(c);advanceCheckpoint(r);equivalent(c,r);}
});
test('minuscules et subnormaux accessibles après ingestion C4',async()=>{
  const c=fixture();
  c.state.sediment.push(record(c,{bulkVolume:Number.MIN_VALUE,solidVolume:Number.MIN_VALUE,
    mass:Number.MIN_VALUE,goldFine:Number.MIN_VALUE,goldCoarse:2*Number.MIN_VALUE}));
  const r=await restoreCheckpoint(await bytes(c));equivalent(c,r);
  for(const s of [c,r]){advanceCheckpoint(s);advanceCheckpoint(s);
    const copy=await restoreCheckpoint(await bytes(s));equivalent(s,copy);}
  equivalent(c,r);
});
test('compensation C2 et continuation des sources',async()=>{
  const c=fixture();const source=c.state.gold.sources.get(0);
  const internal=c.state.gold.sources.sources.get(0);
  internal.initialVolume=2e16;c.state.gold.sources.release(0,1e16);
  c.state.gold.sources.release(0,1.5);
  assert.ok(internal.erodedVolumeCompensation<0);
  // Keep the physical geology budget consistent with this explicit fixture release.
  const releasedFine=source.remainingFine-internal.remainingFine;
  const releasedCoarse=source.remainingCoarse-internal.remainingCoarse;
  c.state.sediment.push(record(c,{goldFine:releasedFine,goldCoarse:releasedCoarse},{fromSource:true}));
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
  const c=fixture({boundary:'closed'});c.state.sediment.push(record(c));advanceCheckpoint(c);advanceCheckpoint(c);const saved=await bytes(c);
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
  const c=fixture();c.state.sediment.push(record(c,{bulkVolume:0,solidVolume:0,mass:0,goldFine:0,goldCoarse:0}));
  advanceCheckpoint(c);advanceCheckpoint(c);const restored=await restoreCheckpoint(await bytes(c));equivalent(c,restored);
  const bad=fixture();bad.state.sediment.push(record(bad,{bulkVolume:1,solidVolume:0,mass:0,goldFine:0.00005,goldCoarse:0}));
  bad.state.sediment.bulkVolume[bad.state.sediment.length-1]=0; // injected historical corruption
  assert.throws(()=>captureCheckpoint(bad),e=>e.code==='InvalidNumericState');
});
test('dépôt impossible : remaining actif et checkpoint valide',async()=>{
  const c=fixture({boundary:'closed'});c.state.sediment.push(record(c,{bulkVolume:Number.MIN_VALUE,
    solidVolume:Number.MIN_VALUE,mass:0.001,goldFine:0.01,goldCoarse:0.02}));
  advanceCheckpoint(c);advanceCheckpoint(c);const saved=await bytes(c);
  advanceCheckpoint(c);
  const r=await restoreCheckpoint(await bytes(c));equivalent(c,r);
  const previous=await restoreCheckpoint(saved);advanceCheckpoint(previous);equivalent(c,previous);
  assert.ok(r.state.sedimentation.transport.packets.some(p=>p.remaining.bulkVolume===Number.MIN_VALUE &&
    p.status===TRANSPORT_STATUS.IN_TRANSIT && p.deposited.bulkVolume===0));
});

let failures=0;
for(const {name,run} of cases){try{await run();console.log(`PASS checkpoint ${name}`);}catch(e){failures++;console.error(`FAIL ${name}`,e.stack);}}
console.log(`${cases.length-failures}/${cases.length} checkpoints conformes`);
process.exitCode=failures?1:0;
