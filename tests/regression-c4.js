import assert from 'node:assert/strict';
import { GeologyState,HydrologyState,ErosionState,SedimentationState,GoldCycleState,
  SedimentTransportLedger,PROCESS,LITHO,MATERIAL,GRAIN_CLASS,EROSION_MECHANISM,
  MATERIAL_PROPERTIES,TRANSPORT_STATUS,TOLERANCE,EVENT_TYPE,createCheckpointContext,
  advanceCheckpoint,captureCheckpoint,serializeCheckpoint,restoreCheckpoint,
  restoreCheckpointInto,routeSediment,computeTransportCapacity } from '../src/v2/index.js';
const METRICS=['bulkVolume','solidVolume','mass','goldFine','goldCoarse'];
const cases=[];const test=(name,run)=>cases.push({name,run});
const bits=new DataView(new ArrayBuffer(8));
function units(x){assert.ok(Number.isFinite(x)&&x>=0);bits.setFloat64(0,x);
 const b=bits.getBigUint64(0),e=Number((b>>52n)&2047n);
 return ((b&((1n<<52n)-1n))|(e?1n<<52n:0n))<<BigInt(e?e-1:0);}
function fixture({boundary='closed',size=1,area=16}={}){
 const geology=new GeologyState({size,cellMeters:Math.sqrt(area),bedrockTop:Array.from({length:size*size},(_,i)=>1000-i)});
 const hydrology=new HydrologyState({geology,boundary});
 const erosion=new ErosionState({geology,hydrologyState:hydrology});
 const sediment=erosion.sediment,sedimentation=new SedimentationState({erosionState:erosion});
 const gold=new GoldCycleState({geology,erosionState:erosion,sedimentationState:sedimentation});
 erosion.erodePeriod({period:0,baseDepth:0});
 return createCheckpointContext({geology,hydrology,erosion,sediment,sedimentation,gold},{phase:'afterM3',period:0});
}
function creditM3(c,r){
 const erosion=c.state.erosion,history={period:r.period,removedMass:r.mass};
 erosion.history.push(history);erosion.current={...(erosion.current??{}),record:history};
}
function pushProduced(c,r){
 c.state.sediment.push(r);c.state.gold.initialAlluvial.fine+=r.goldFine;
 c.state.gold.initialAlluvial.coarse+=r.goldCoarse;creditM3(c,r);return r;
}
function add(c,values={}){
 const s=c.state,cell=values.cell??0,area=s.geology.cellArea;
 const base={eventId:null,period:c.period,cell,origin:MATERIAL.SEDIMENT,process:PROCESS.CHANNEL,
  litho:LITHO.GRAVEL,grainClass:GRAIN_CLASS.GRAVEL,mechanism:EROSION_MECHANISM.VERTICAL,partial:false,
  bulkVolume:1e-10,solidVolume:1e-10,mass:2.65e-7,goldFine:5e-5,goldCoarse:5e-5,...values};
 const thickness=base.bulkVolume/area;
 const representable=base.bulkVolume>TOLERANCE.volume && thickness>TOLERANCE.thickness;
 // Equal solid/bulk (or no solid) is produced from bedrock: this leaves the
 // sediment deposit budget untouched for the M4 single-credit assertion.
 if (representable && (base.solidVolume===base.bulkVolume || base.solidVolume===0)) {
  const eroded=s.geology.erodeBedrock(cell,thickness,{period:c.period});
  s.geology.budgets.gold.sourceReleasedFine+=base.goldFine;
  s.geology.budgets.gold.sourceReleasedCoarse+=base.goldCoarse;
  return pushProduced(c,{eventId:eroded.erosionEventId,period:c.period,cell,origin:MATERIAL.BEDROCK,
   process:PROCESS.ROCK,litho:LITHO.BEDROCK,grainClass:GRAIN_CLASS.ROCK,
   mechanism:EROSION_MECHANISM.VERTICAL,partial:true,bulkVolume:eroded.removedBulkVolume,
   solidVolume:eroded.removedSolidVolume,mass:eroded.removedMass,
   goldFine:base.goldFine,goldCoarse:base.goldCoarse});
 }
 // A porous deposited stratum keeps the requested bulk/solid relation.
 if (representable && base.solidVolume>0 && base.solidVolume<base.bulkVolume) {
  const porosity=1-base.solidVolume/base.bulkVolume;
  s.geology.addDeposit(cell,{period:c.period,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,
   thickness,porosity,goldFine:base.goldFine,goldCoarse:base.goldCoarse});
  const baseline=s.sedimentation.baseline;
  baseline.sediment.depositedBulkVolume=s.geology.budgets.sediment.depositedBulkVolume;
  baseline.sediment.depositedSolidVolume=s.geology.budgets.sediment.depositedSolidVolume;
  baseline.gold.depositedFine=s.geology.budgets.gold.depositedFine;
  baseline.gold.depositedCoarse=s.geology.budgets.gold.depositedCoarse;
  const eroded=s.geology.erode(cell,thickness,{period:c.period,recordUnconformity:true});
  const removed=eroded.removedStrata[0];
  if(removed&&eroded.removedStrata.length===1){
   const properties=MATERIAL_PROPERTIES[removed.litho],bulkVolume=removed.thickness*area;
   const solidVolume=bulkVolume*(1-removed.porosity);
   return pushProduced(c,{eventId:eroded.erosionEventId,period:c.period,cell,origin:MATERIAL.SEDIMENT,
    process:removed.process,litho:removed.litho,grainClass:properties.grainClass,
    mechanism:EROSION_MECHANISM.VERTICAL,partial:removed.partial,bulkVolume,solidVolume,
    mass:solidVolume*properties.grainDensity,goldFine:removed.goldFine,goldCoarse:removed.goldCoarse});
  }
 }
 // Subnormal or deliberately inconsistent input keeps its exact metrics; only
 // its gold is credited to the source-release ledger (no fake volume budget).
 const event=s.geology.events.add({type:EVENT_TYPE.UNCONFORMITY,period:c.period,cell});
 s.geology.budgets.gold.sourceReleasedFine+=base.goldFine;
 s.geology.budgets.gold.sourceReleasedCoarse+=base.goldCoarse;
 return pushProduced(c,{...base,eventId:event.id});
}
function inventory(c){const s=c.state,out=Object.fromEntries(METRICS.map(k=>[k,0n]));
 const append=r=>{for(const k of METRICS)out[k]+=units(r[k]);};
 for(let cell=0;cell<s.geology.cellCount;cell++)for(const r of s.geology.strata.column(cell)){
  const bulkVolume=r.thickness*s.geology.cellArea,solidVolume=bulkVolume*(1-r.porosity);
  append({bulkVolume,solidVolume,mass:solidVolume*MATERIAL_PROPERTIES[r.litho].grainDensity,goldFine:r.goldFine,goldCoarse:r.goldCoarse});}
 for(const p of s.sedimentation.transport.packets){append(p.remaining);append(p.exported);}
 for(let i=s.sedimentation.processedCount;i<s.sediment.length;i++)append(s.sediment.record(i));
 for(const src of s.gold.sources.sources.values()){out.goldFine+=units(src.remainingFine);out.goldCoarse+=units(src.remainingCoarse);}
 return out;
}
function assertInventory(c,expected){assert.deepEqual(inventory(c),expected,'cinq stocks binaires exacts');
 const s=c.state;
 for(const p of s.sedimentation.transport.packets){for(const k of METRICS){
  assert.equal(units(p.initial[k]),units(p.remaining[k])+units(p.deposited[k])+units(p.exported[k]),`paquet/${k}`);}
  if(METRICS.some(k=>p.remaining[k]>0))assert.equal(p.status,TRANSPORT_STATUS.IN_TRANSIT);
  for(const id of p.depositEventIds){const event=s.geology.events.get(id);assert.ok(event.thickness>0);
   assert.equal(event.sourceEventId,p.sourceEventId);}
 }
}
async function roundtrip(c){return restoreCheckpoint(await serializeCheckpoint(captureCheckpoint(c)));}
function finish(c){advanceCheckpoint(c);advanceCheckpoint(c);advanceCheckpoint(c);}

test('reçus exécutés : un seul crédit direct ou via SedimentationState',()=>{
 for(const direct of [true,false]){
  const c=fixture(),s=c.state;add(c,{bulkVolume:1,solidVolume:1,mass:2650,goldFine:1,goldCoarse:2});
  const before=inventory(c),original=s.geology.addDeposit.bind(s.geology);let calls=0;
  s.geology.addDeposit=(...args)=>{calls++;return original(...args);};
  let receipts;
  if(direct){advanceCheckpoint(c);advanceCheckpoint(c);
   receipts=routeSediment({geology:s.geology,hydrology:s.sedimentation.prepared.before.hydrology,
    transport:s.sedimentation.transport,period:0}).deposits;
  }else{finish(c);receipts=s.sedimentation.current.deposits;}
  assert.equal(calls,1,'aucune seconde application par le consommateur');
  assert.equal(receipts.length,1);assert.equal(s.geology.totals().strataCount,1);
  assert.equal(s.geology.budgets.sediment.depositedBulkVolume,1);
  assert.equal(s.geology.totals().goldFine,1);assert.equal(s.geology.totals().goldCoarse,2);
  const record=s.geology.strata.column(0)[0],receipt=receipts[0];
  assert.equal(receipt.eventId,record.eventId,'reçu lié à la strate déjà créditée');
  assert.equal(s.geology.events.get(receipt.eventId).type,EVENT_TYPE.DEPOSIT);
  assert.equal(s.geology.events.all().filter(e=>e.type===EVENT_TYPE.DEPOSIT).length,1);
  assert.equal(s.sedimentation.transport.get(0).depositEventIds.length,1);
  assertInventory(c,before);
 }
});
test('zéro exact, sans paquet ni faux dépôt',()=>{const c=fixture();add(c,Object.fromEntries(METRICS.map(k=>[k,0])));
 const before=inventory(c);finish(c);assertInventory(c,before);assert.equal(c.state.sedimentation.processedCount,1);
 assert.equal(c.state.sedimentation.transport.length,0);assert.equal(c.state.sedimentation.current.deposits.length,0);});
test('un et cent petits fragments, origine distincte',async()=>{for(const count of [1,100]){
 const c=fixture();for(let i=0;i<count;i++)add(c);const before=inventory(c);finish(c);
 assertInventory(c,before);assert.equal(c.state.sedimentation.transport.length,count);
 const ids=c.state.sedimentation.transport.packets.map(p=>p.sourceEventId);assert.equal(new Set(ids).size,count);
 const r=await roundtrip(c);assertInventory(r,before);
 for(let i=0;i<8;i++)advanceCheckpoint(r,i%4===0?{baseDepth:0}:{});assertInventory(r,before);
}});
test('frontières des cinq seuils, sans suppression',()=>{for(const metric of METRICS){
 const tol=metric==='mass'?TOLERANCE.mass:metric.startsWith('gold')?TOLERANCE.gold:TOLERANCE.volume;
 for(const factor of [0.5,1,1+Number.EPSILON]){const c=fixture();const values=Object.fromEntries(METRICS.map(k=>[k,0]));
 values.bulkVolume=1e-10;values[metric]=tol*factor;
 if(metric==='solidVolume')values.bulkVolume=values.solidVolume;
 add(c,values);const before=inventory(c);finish(c);assertInventory(c,before);assert.equal(c.state.sedimentation.transport.length,1);}
}});
test('dépôt impossible, sous-normaux, reprise et absence de faux dépôt',async()=>{
 const c=fixture();add(c,{bulkVolume:Number.MIN_VALUE,solidVolume:Number.MIN_VALUE,mass:Number.MIN_VALUE,
 goldFine:Number.MIN_VALUE,goldCoarse:2*Number.MIN_VALUE});const before=inventory(c);
 advanceCheckpoint(c);advanceCheckpoint(c);const r=await roundtrip(c);advanceCheckpoint(c);advanceCheckpoint(r);
 assertInventory(c,before);assertInventory(r,before);assert.equal(c.state.sedimentation.current.deposits.length,0);
 const p=c.state.sedimentation.transport.get(0);assert.deepEqual(p.remaining,p.initial);
 assert.equal(p.status,TRANSPORT_STATUS.IN_TRANSIT);await roundtrip(c);
});
test('dépôt réel sous-normal représentable',async()=>{
 const c=fixture({area:1});add(c,{bulkVolume:Number.MIN_VALUE,solidVolume:Number.MIN_VALUE,
 mass:Number.MIN_VALUE*2650,goldFine:Number.MIN_VALUE,goldCoarse:2*Number.MIN_VALUE});
 const before=inventory(c);finish(c);assertInventory(c,before);
 assert.equal(c.state.sedimentation.current.deposits.length,1);assert.equal(c.state.geology.strata.column(0)[0].thickness,Number.MIN_VALUE);
 await roundtrip(c);
});
test('dépôt partiel, porosité Float32 et crédits réels',async()=>{
 const c=fixture();add(c,{bulkVolume:0.0005,solidVolume:0.0003,mass:0.0003*2650,goldFine:0.01,goldCoarse:0.005});
 const before=inventory(c);finish(c);assertInventory(c,before);const p=c.state.sedimentation.transport.get(0);
 assert.ok(p.deposited.bulkVolume>0&&p.remaining.bulkVolume>0);assert.ok(p.deposited.mass>0&&p.remaining.mass>0);
 const r=await roundtrip(c);assertInventory(r,before);for(let i=0;i<4;i++)advanceCheckpoint(r,i===0?{baseDepth:0}:{});
 assertInventory(r,before);
});
test('exports petits et sous-normaux, événements',async()=>{
 for(const tiny of [false,true]){const c=fixture({boundary:'open'});add(c,tiny?{bulkVolume:Number.MIN_VALUE,
 solidVolume:Number.MIN_VALUE,mass:Number.MIN_VALUE,goldFine:Number.MIN_VALUE,goldCoarse:Number.MIN_VALUE}:{});
 const before=inventory(c);finish(c);assertInventory(c,before);const p=c.state.sedimentation.transport.get(0);
 assert.deepEqual(p.exported,p.initial);assert.equal(p.status,TRANSPORT_STATUS.EXPORTED);
 assert.ok(c.state.geology.events.get(p.exportEventId));await roundtrip(c);}
});
test('capacité partielle : reliquat non exporté au-delà de la capacité',()=>{
 const c=fixture({size:2,area:1}),r=add(c,{bulkVolume:1,solidVolume:1,mass:2650,goldFine:1,goldCoarse:2});
 advanceCheckpoint(c);advanceCheckpoint(c);const before=inventory(c),g=c.state.geology,t=c.state.sedimentation.transport;
 const hydrology={size:2,cellCount:4,cellMeters:1,cellArea:1,down:Int32Array.of(1,-1,-1,-1),
  filled:Float64Array.of(1,0,0,0),discharge:Float64Array.of(1,0,0,0),outlets:[1],
  network:{mask:Uint8Array.of(1,1,0,0),channelThreshold:1},basinId:Int32Array.of(0,0,0,0)};
 const options={referenceDischarge:1,referenceSlope:1,referenceThickness:1,maxTravelSteps:1};
 const capacity=computeTransportCapacity({hydrology,cell:0,grainClass:r.grainClass,options}).capacity;
 assert.ok(capacity>0&&capacity<1);
 routeSediment({geology:g,hydrology,transport:t,period:0,options});assertInventory(c,before);
 const p=t.get(0);assert.ok(p.deposited.solidVolume>0&&p.remaining.solidVolume>0);
 if(p.currentCell===1)assert.ok(p.remaining.solidVolume<=capacity+TOLERANCE.volume);
 // A later high-capacity period carries the preserved remainder to the outlet.
 routeSediment({geology:g,hydrology,transport:t,period:1,options:{...options,referenceThickness:1e6,maxTravelSteps:4}});
 assertInventory(c,before);assert.ok(p.exported.bulkVolume>0);
});
test('ingestion interrompue avant/après append : curseur et absence de doublon',()=>{
 for(const afterAppend of [false,true]){
 const c=fixture();add(c);add(c);const s=c.state.sedimentation,push=s.transport.push.bind(s.transport);let calls=0;
 s.transport.push=(...args)=>{calls++;if(calls===2&&!afterAppend)throw Error('ingestion injectée');
   const result=push(...args);if(calls===2)throw Error('ingestion injectée après append');return result;};
 assert.throws(()=>s._ingestSediment(),/injectée/);assert.equal(s.processedCount,1);assert.equal(s.transport.length,1);
 s.transport.push=push;s._ingestSediment();assert.equal(s.processedCount,2);assert.equal(s.transport.length,2);
 s._ingestSediment();assert.equal(s.transport.length,2);
 }
});
test('entrées incohérentes refusées et curseur conservé',()=>{
 for(const values of [{bulkVolume:0,solidVolume:0,mass:0,goldFine:1},{bulkVolume:1e-10,solidVolume:2e-10}]){
 const c=fixture();add(c);
 // Corrupt storage explicitly: new source entries are now refused at push.
 for(const [key,value]of Object.entries(values))c.state.sediment[key][0]=value;
 assert.throws(()=>c.state.sedimentation._ingestSediment(),/incohérent/);
 assert.equal(c.state.sedimentation.processedCount,0);assert.equal(c.state.sedimentation.transport.length,0);}
 const transport=new SedimentTransportLedger();assert.throws(()=>transport.push({sourceEventId:0,sourcePeriod:0,sourceCell:0,
 origin:MATERIAL.SEDIMENT,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,grainClass:GRAIN_CLASS.GRAVEL,
 mechanism:EROSION_MECHANISM.VERTICAL,initial:{bulkVolume:0,goldFine:1}}),/incohérent/);
});
test('erreur après crédit : rollback physique et reprise sans replay',async()=>{
 const c=fixture();add(c);advanceCheckpoint(c);advanceCheckpoint(c);const saved=await roundtrip(c),before=inventory(c);
 const g=c.state.geology,original=g.addDeposit.bind(g),oldEvents=g.events.length;
 g.addDeposit=(...args)=>{original(...args);throw Error('erreur après crédit');};
 assert.throws(()=>advanceCheckpoint(c),/après crédit/);assertInventory(c,before);assert.equal(g.events.length,oldEvents);
 assert.equal(c.state.sedimentation.transport.get(0).deposited.bulkVolume,0);
 assert.throws(()=>captureCheckpoint(c),e=>e.code==='UncommittedCheckpoint');
 const holder={current:c};await restoreCheckpointInto(holder,await serializeCheckpoint(captureCheckpoint(saved)));
 advanceCheckpoint(holder.current);assertInventory(holder.current,before);
});
test('erreur après événement export : aucun faux crédit ni événement',()=>{
 const c=fixture({boundary:'open'});add(c);advanceCheckpoint(c);advanceCheckpoint(c);
 const expected=inventory(c),events=c.state.geology.events,original=events.add.bind(events),count=events.length;
 events.add=(...args)=>{original(...args);throw Error('export injecté');};
 assert.throws(()=>advanceCheckpoint(c),/export injecté/);assertInventory(c,expected);assert.equal(events.length,count);
 const p=c.state.sedimentation.transport.get(0);assert.deepEqual(p.remaining,p.initial);assert.equal(p.exportEventId,null);
});
test('chaîne réelle M3 → M6 → M4 avec fragment mince',async()=>{
 const c=fixture({size:2}),s=c.state;
 for(const [thickness,goldFine,goldCoarse]of [[.01,0,0],[1e-11,5e-5,5e-5],[.01,0,0]])
  s.geology.addDeposit(0,{period:0,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,thickness,porosity:.3,goldFine,goldCoarse});
 s.gold.initialAlluvial={fine:5e-5,coarse:5e-5};
 s.sedimentation.baseline={sediment:{depositedBulkVolume:s.geology.budgets.sediment.depositedBulkVolume,
   depositedSolidVolume:s.geology.budgets.sediment.depositedSolidVolume},
   gold:{depositedFine:5e-5,depositedCoarse:5e-5}};
 s.hydrology.options.channelThreshold=1;
 s.erosion.erodePeriod({period:1,baseDepth:0.1,maxDepthPerPeriod:0.02,maxBedrockDepthPerPeriod:0,lateralFraction:0});
 c.period=1;
 assert.ok(Array.from({length:s.sediment.length},(_,i)=>s.sediment.record(i)).some(r=>r.bulkVolume<1e-9&&r.goldFine>0));
 const before=inventory(c);finish(c);assertInventory(c,before);assert.equal(s.sedimentation.transport.length,s.sediment.length);
 const restored=await roundtrip(c);assertInventory(restored,before);
});
test('déterminisme des transactions et des reliquats',async()=>{
 const a=fixture(),b=fixture();for(let i=0;i<100;i++){add(a);add(b);}finish(a);finish(b);
 assert.deepEqual(captureCheckpoint(a),captureCheckpoint(b));
});
let failures=0;
for(const{name,run}of cases){try{await run();console.log(`PASS C4 ${name}`);}catch(e){failures++;console.error(`FAIL C4 ${name}`,e.stack);}}
console.log(`${cases.length-failures}/${cases.length} C4 stricts ; oracle binaire exact des cinq métriques`);
process.exitCode=failures?1:0;
