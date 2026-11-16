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
const DEFAULT_AREA=5e-5;
function fixture({boundary='closed',size=2,area=DEFAULT_AREA}={}){
 const geology=new GeologyState({size,cellMeters:Math.sqrt(area),
  bedrockTop:Array.from({length:size*size},(_,i)=>1000-i)});
 const hydrology=new HydrologyState({geology,boundary,channelThreshold:1});
 const erosion=new ErosionState({geology,hydrologyState:hydrology});
 const sediment=erosion.sediment,sedimentation=new SedimentationState({erosionState:erosion});
 const gold=new GoldCycleState({geology,erosionState:erosion,sedimentationState:sedimentation});
 erosion.erodePeriod({period:0,baseDepth:0});
 return createCheckpointContext({geology,hydrology,erosion,sediment,sedimentation,gold},{phase:'afterM3',period:0});
}
function syncM4Baseline(s){
 const b=s.sedimentation.baseline;
 b.sediment.depositedBulkVolume=s.geology.budgets.sediment.depositedBulkVolume;
 b.sediment.depositedSolidVolume=s.geology.budgets.sediment.depositedSolidVolume;
 b.gold.depositedFine=s.geology.budgets.gold.depositedFine;
 b.gold.depositedCoarse=s.geology.budgets.gold.depositedCoarse;
}
// Physical M3 production: a GRAVEL stratum is deposited then fully eroded by
// the normal M3 path. Origin, lithology, grain class, volumes, mass and gold
// are read back from that operation; nothing is credited manually.
function add(c,values={}){
 const s=c.state,cell=values.cell??0,area=s.geology.cellArea;
 const requested={eventId:null,period:c.period,cell,origin:MATERIAL.SEDIMENT,process:PROCESS.CHANNEL,
  litho:LITHO.GRAVEL,grainClass:GRAIN_CLASS.GRAVEL,mechanism:EROSION_MECHANISM.VERTICAL,partial:false,
  bulkVolume:1e-10,solidVolume:1e-10,mass:2.65e-7,goldFine:5e-5,goldCoarse:5e-5,...values};
 if(METRICS.every(k=>requested[k]===0)){
  const event=s.geology.events.add({type:EVENT_TYPE.UNCONFORMITY,period:c.period,cell});
  const zero={...requested,eventId:event.id};
  s.sediment.push(zero);
  return zero;
 }
 const thickness=requested.bulkVolume/area;
 if(!(thickness>TOLERANCE.thickness))
  throw new RangeError('fixture non représentable par M3 : utiliser la section unitaire explicite');
 const porosity=1-requested.solidVolume/requested.bulkVolume;
 if(!(porosity>=0&&porosity<=1)) throw new RangeError('porosité physique impossible');
 const density=MATERIAL_PROPERTIES[requested.litho].grainDensity;
 if(Math.abs(requested.solidVolume*density-requested.mass)>Math.max(1e-15,Math.abs(requested.mass)*1e-6))
  throw new RangeError('masse incompatible avec le volume solide et la lithologie');
 s.geology.addDeposit(cell,{period:c.period,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,
  thickness,porosity,goldFine:requested.goldFine,goldCoarse:requested.goldCoarse});
 s.gold.initialAlluvial.fine+=requested.goldFine;
 s.gold.initialAlluvial.coarse+=requested.goldCoarse;
 syncM4Baseline(s);
 s.erosion.erodePeriod({period:c.period,baseDepth:1,maxDepthPerPeriod:thickness,
  maxBedrockDepthPerPeriod:0,lateralFraction:0,referenceDischarge:16});
 const produced=s.sediment.record(s.sediment.length-1);
 assert.equal(produced.origin,requested.origin,'origine M3 préservée');
 assert.equal(produced.litho,requested.litho,'lithologie M3 préservée');
 assert.equal(produced.grainClass,requested.grainClass,'granulométrie M3 préservée');
 assert.equal(produced.bulkVolume,requested.bulkVolume,'volume apparent M3 préservé');
 assert.ok(Math.abs(produced.solidVolume-requested.solidVolume)<=
  Math.max(1e-30,Math.abs(requested.solidVolume)*1e-6),'volume solide M3 préservé');
 assert.ok(Math.abs(produced.mass-requested.mass)<=
  Math.max(1e-15,Math.abs(requested.mass)*1e-6),'masse M3 préservée');
 return produced;
}
// Physical subnormal target: a thin stratum is buried between two donor strata
// and removed by the same real M3 erosion. The donors are part of the scenario.
function thinFixture({boundary='closed',cell=0,thin=Number.MIN_VALUE,area=1}={}){
 const cover=0.1;
 const geology=new GeologyState({size:2,cellMeters:Math.sqrt(area),
  bedrockTop:[1000,999,998,997]});
 geology.addDeposit(cell,{period:0,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,
  thickness:cover,porosity:0,goldFine:0,goldCoarse:0});
 geology.addDeposit(cell,{period:0,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,
  thickness:thin,porosity:0,goldFine:Number.MIN_VALUE,goldCoarse:2*Number.MIN_VALUE});
 geology.addDeposit(cell,{period:0,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,
  thickness:cover,porosity:0,goldFine:0,goldCoarse:0});
 const hydrology=new HydrologyState({geology,boundary,channelThreshold:1});
 const erosion=new ErosionState({geology,hydrologyState:hydrology,erosionOptions:{baseDepth:1,
  maxDepthPerPeriod:2*cover,maxBedrockDepthPerPeriod:0,lateralFraction:0,referenceDischarge:16}});
 const sediment=erosion.sediment,sedimentation=new SedimentationState({erosionState:erosion});
 const gold=new GoldCycleState({geology,erosionState:erosion,sedimentationState:sedimentation});
 erosion.erodePeriod({period:0});
 const records=Array.from({length:sediment.length},(_,i)=>sediment.record(i));
 const target=records.find(r=>r.bulkVolume>0&&r.bulkVolume<1e-9);
 assert.ok(target,'enregistrement subnormal M3 produit');
 return {context:createCheckpointContext({geology,hydrology,erosion,sediment,
  sedimentation,gold},{phase:'afterM3',period:0}),target,records};
}
// Explicitly synthetic unit input: never credited to M3 budgets or history and
// never used to build an integration checkpoint.
function pushSynthetic(c,values={}){
 const s=c.state,event=s.geology.events.add({type:EVENT_TYPE.UNCONFORMITY,
  period:c.period,cell:values.cell??0});
 const r={eventId:event.id,period:c.period,cell:0,origin:MATERIAL.SEDIMENT,process:PROCESS.CHANNEL,
  litho:LITHO.GRAVEL,grainClass:GRAIN_CLASS.GRAVEL,mechanism:EROSION_MECHANISM.VERTICAL,partial:false,
  bulkVolume:1e-10,solidVolume:1e-10,mass:2.65e-7,goldFine:5e-5,goldCoarse:5e-5,...values};
 s.sediment.push(r);
 return r;
}
function finishUnit(c){
 const s=c.state.sedimentation;
 s.preparePeriod({period:c.period});
 s.depositPeriod();
}
function openBoundary(c){
 const h=c.state.hydrology;
 h.options.boundary='open';
 h.recompute({period:c.period,boundary:'open',force:true});
}
const M11H3_OPTIONS={referenceThickness:0.001,maxTravelSteps:1};
const M11H3_THICKNESSES=[Number.MIN_VALUE,1e-320,1e-11];
function multiThinFixture({area=16,boundary='closed'}={}){
 const cover=0.1,geology=new GeologyState({size:2,cellMeters:Math.sqrt(area),
  bedrockTop:[1000,999,998,997]});
 for(const thickness of M11H3_THICKNESSES){
  geology.addDeposit(0,{period:0,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,
   thickness:cover,porosity:0,goldFine:0,goldCoarse:0});
  geology.addDeposit(0,{period:0,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,
   thickness,porosity:0,goldFine:Number.MIN_VALUE,goldCoarse:2*Number.MIN_VALUE});
 }
 geology.addDeposit(0,{period:0,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,
  thickness:cover,porosity:0,goldFine:0,goldCoarse:0});
 const hydrology=new HydrologyState({geology,boundary,channelThreshold:1});
 const erosion=new ErosionState({geology,hydrologyState:hydrology,erosionOptions:{baseDepth:1,
  maxDepthPerPeriod:4*cover,maxBedrockDepthPerPeriod:0,lateralFraction:0,
  referenceDischarge:16}});
 const sediment=erosion.sediment,sedimentation=new SedimentationState({erosionState:erosion});
 const gold=new GoldCycleState({geology,erosionState:erosion,sedimentationState:sedimentation});
 erosion.erodePeriod({period:0});
 const records=Array.from({length:sediment.length},(_,i)=>sediment.record(i));
 const targets=M11H3_THICKNESSES.map(thickness=>{
  const target={thickness,bulkVolume:thickness*area,goldFine:Number.MIN_VALUE,
   goldCoarse:2*Number.MIN_VALUE,subnormal:thickness<=1e-320};
  assert.ok(records.some(r=>r.bulkVolume===target.bulkVolume&&
   r.goldFine===target.goldFine&&r.goldCoarse===target.goldCoarse),
   `fragment M3 issu de la strate ${thickness}`);
  return target;
 });
 return {context:createCheckpointContext({geology,hydrology,erosion,sediment,
  sedimentation,gold},{phase:'afterM3',period:0}),targets};
}
function routePeriod(c,options=M11H3_OPTIONS){
 advanceCheckpoint(c);
 advanceCheckpoint(c,options);
 advanceCheckpoint(c);
}
function continuePeriod(c,options=M11H3_OPTIONS){
 advanceCheckpoint(c,{baseDepth:0});
 routePeriod(c,options);
}
function assertTargetsAccessible(c,targets){
 const packets=c.state.sedimentation.transport.packets;
 for(const target of targets){
  const packet=packets.find(p=>p.initial.bulkVolume===target.bulkVolume);
  assert.ok(packet,`paquet ${target.bulkVolume} accessible`);
  for(const k of METRICS)assert.equal(
   units(packet.remaining[k])+units(packet.deposited[k])+units(packet.exported[k]),
   units(packet.initial[k]),`${target.bulkVolume}/${k}`);
  if(target.subnormal){
   assert.equal(packet.remaining.bulkVolume,target.bulkVolume,
    `reliquat subnormal ${target.bulkVolume} conservé`);
   assert.ok(packet.remaining.bulkVolume>0);
  }else{
   assert.ok(packet.deposited.bulkVolume>0,'fragment fin déposé');
  }
 }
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
  const c=fixture({area:16}),s=c.state;add(c,{bulkVolume:1,solidVolume:1,mass:2650,goldFine:1,goldCoarse:2});
  const before=inventory(c),depositedBefore=s.geology.budgets.sediment.depositedBulkVolume,
   eventsBefore=s.geology.events.length,original=s.geology.addDeposit.bind(s.geology);let calls=0;
  s.geology.addDeposit=(...args)=>{calls++;return original(...args);};
  let receipts;
  if(direct){advanceCheckpoint(c);advanceCheckpoint(c);
   receipts=routeSediment({geology:s.geology,hydrology:s.sedimentation.prepared.before.hydrology,
    transport:s.sedimentation.transport,period:0}).deposits;
  }else{finish(c);receipts=s.sedimentation.current.deposits;}
  assert.ok(receipts.length>0);
  assert.equal(calls,receipts.length,'un crédit géologique par reçu, aucun second passage');
  assert.equal(s.geology.budgets.sediment.depositedBulkVolume-depositedBefore,1,
   'le routage physique peut déposer en plusieurs sous-volumes, une seule fois');
  assert.equal(s.geology.totals().goldFine,1);assert.equal(s.geology.totals().goldCoarse,2);
  const strata=Array.from({length:s.geology.cellCount},(_,cell)=>s.geology.strata.column(cell))
   .flat(),receiptIds=new Set(receipts.map(r=>r.eventId));
  assert.equal(receiptIds.size,receipts.length,'reçus physiquement distincts');
  for(const receipt of receipts){
   const record=strata.find(r=>r.eventId===receipt.eventId);
   assert.ok(record,'reçu lié à la strate déjà créditée');
   assert.equal(s.geology.events.get(receipt.eventId).type,EVENT_TYPE.DEPOSIT);
  }
  assert.equal(s.geology.events.all().slice(eventsBefore)
   .filter(e=>e.type===EVENT_TYPE.DEPOSIT).length,receipts.length);
  assert.equal(s.sedimentation.transport.get(0).depositEventIds.length,receipts.length);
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
test('frontières des cinq seuils, sans suppression (unitaire synthétique)',()=>{for(const metric of METRICS){
 const tol=metric==='mass'?TOLERANCE.mass:metric.startsWith('gold')?TOLERANCE.gold:TOLERANCE.volume;
 for(const factor of [0.5,1,1+Number.EPSILON]){const c=fixture();const values=Object.fromEntries(METRICS.map(k=>[k,0]));
 values.bulkVolume=1e-10;values[metric]=tol*factor;
 if(metric==='solidVolume')values.bulkVolume=values.solidVolume;
 pushSynthetic(c,values);const before=inventory(c);finishUnit(c);assertInventory(c,before);
 assert.equal(c.state.sedimentation.transport.length,1);}
}});
test('dépôt impossible, sous-normaux, reprise (unitaire synthétique)',()=>{
 const c=fixture({area:16});pushSynthetic(c,{bulkVolume:Number.MIN_VALUE,solidVolume:Number.MIN_VALUE,
  mass:Number.MIN_VALUE*2650,goldFine:Number.MIN_VALUE,goldCoarse:2*Number.MIN_VALUE});
 const before=inventory(c);finishUnit(c);assertInventory(c,before);
 assert.equal(c.state.sedimentation.current.deposits.length,0);
 const p=c.state.sedimentation.transport.get(0);assert.deepEqual(p.remaining,p.initial);
 assert.equal(p.status,TRANSPORT_STATUS.IN_TRANSIT);
});
test('dépôt impossible, checkpoint physique avec routage bloqué',async()=>{
 const c=fixture({area:16});add(c,{bulkVolume:1,solidVolume:1,mass:2650,goldFine:1,goldCoarse:2});
 c.state.sedimentation.options.maxTravelSteps=1;const before=inventory(c);finish(c);
 assertInventory(c,before);assert.ok(c.state.sedimentation.transport.packets.length>0);
 assert.ok(c.state.sedimentation.transport.packets.every(p=>
  p.status===TRANSPORT_STATUS.IN_TRANSIT&&p.deposited.bulkVolume===0));
 await roundtrip(c);
});
test('dépôt réel sous-normal représentable (unitaire synthétique)',()=>{
 // Physical M3 production necessarily raises deposit budgets, which masks the
 // subnormal increment; this deposit-representability case stays a unit test.
 const c=fixture({area:1});pushSynthetic(c,{bulkVolume:Number.MIN_VALUE,solidVolume:Number.MIN_VALUE,
  mass:Number.MIN_VALUE*2650,goldFine:Number.MIN_VALUE,goldCoarse:2*Number.MIN_VALUE});
 const before=inventory(c);finishUnit(c);assertInventory(c,before);
 assert.ok(c.state.sedimentation.current.deposits.length>0);
 assert.ok(Array.from({length:c.state.geology.cellCount},(_,cell)=>
  c.state.geology.strata.column(cell)).flat().some(s=>s.thickness===Number.MIN_VALUE));
});
test('dépôt partiel, porosité Float32 et crédits réels (unitaire synthétique)',()=>{
 const c=fixture({size:1,area:16});pushSynthetic(c,{bulkVolume:0.0005,solidVolume:0.0003,
  mass:0.0003*2650,goldFine:0.01,goldCoarse:0.005});
 const before=inventory(c);finishUnit(c);assertInventory(c,before);const p=c.state.sedimentation.transport.get(0);
 assert.ok(p.deposited.bulkVolume>0&&p.remaining.bulkVolume>0);
 assert.ok(p.deposited.mass>0&&p.remaining.mass>0);
});
test('exports petits et sous-normaux, événements',async()=>{
 const small=fixture();add(small);openBoundary(small);
 let before=inventory(small);finish(small);assertInventory(small,before);
 let p=small.state.sedimentation.transport.get(0);
 assert.deepEqual(p.exported,p.initial);assert.equal(p.status,TRANSPORT_STATUS.EXPORTED);
 assert.ok(small.state.geology.events.get(p.exportEventId));await roundtrip(small);
 const {context:tiny,target}=thinFixture({area:1,boundary:'closed'});
 openBoundary(tiny);
 before=inventory(tiny);finish(tiny);assertInventory(tiny,before);
 p=tiny.state.sedimentation.transport.packets.find(p=>p.initial.bulkVolume===target.bulkVolume);
 assert.ok(p,'paquet subnormal exporté');assert.deepEqual(p.exported,p.initial);
 assert.equal(p.status,TRANSPORT_STATUS.EXPORTED);
 assert.ok(tiny.state.geology.events.get(p.exportEventId));await roundtrip(tiny);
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
// GRM-GEO-02A (D-25). Cell 1 is a lake 0.5 m deep whose floor only has an
// epsilon slope; cell 3 is the outlet. Before D-25 the whole packet settled in
// cell 1, far above the lake level (single-cell "pillar").
function lakeHydrology(g,{lake=true,lakeDepth=0.5,drop=1e-4}={}){
 const f1=g.surface[1]+(lake?lakeDepth:0);
 return {size:2,cellCount:4,cellMeters:1,cellArea:1,down:Int32Array.of(1,3,-1,-1),
  filled:Float64Array.of(g.surface[0],f1,g.surface[2],f1-drop),discharge:Float64Array.of(1,1,0,0),
  outlets:[3],depressionMask:Uint8Array.of(0,lake?1:0,0,0),
  network:{mask:Uint8Array.of(1,1,0,1),channelThreshold:1},basinId:Int32Array.of(0,0,0,0)};
}
test('lac : dépôt borné au niveau du lac, reliquat au seuil (GEO-02A)',()=>{
 const c=fixture({size:2,area:1});add(c,{bulkVolume:1,solidVolume:1,mass:2650,goldFine:1,goldCoarse:2});
 advanceCheckpoint(c);advanceCheckpoint(c);const before=inventory(c),g=c.state.geology,t=c.state.sedimentation.transport;
 const hydrology=lakeHydrology(g),surface1=g.surface[1];
 const routing=routeSediment({geology:g,hydrology,transport:t,period:0,
  options:{referenceDischarge:1,referenceThickness:1,maxTravelSteps:4}});
 assertInventory(c,before);const p=t.get(0);
 assert.ok(g.surface[1]<=hydrology.filled[1],'surface du lac au plus au niveau du lac');
 assert.ok(g.surface[1]-surface1>0.49,'le lac se remplit');
 assert.ok(p.exported.bulkVolume>0.49,'le reliquat franchit le seuil et sort');
 assert.ok(routing.deposits.every(d=>d.cell!==1||d.environment==='lake'));
 // A lake already filled to its level lets everything through.
 const c2=fixture({size:2,area:1});add(c2,{bulkVolume:1,solidVolume:1,mass:2650,goldFine:1,goldCoarse:2});
 advanceCheckpoint(c2);advanceCheckpoint(c2);const b2=inventory(c2),g2=c2.state.geology,t2=c2.state.sedimentation.transport;
 const full=lakeHydrology(g2,{lakeDepth:0});full.depressionMask[1]=1;const s2=g2.surface[1];
 routeSediment({geology:g2,hydrology:full,transport:t2,period:0,options:{referenceDischarge:1,referenceThickness:1,maxTravelSteps:4}});
 assertInventory(c2,b2);assert.equal(g2.surface[1],s2);assert.deepEqual(t2.get(0).exported,t2.get(0).initial);
});
test('aggradation bornée par période hors lac, excédent vers l\'aval (GEO-02A)',()=>{
 const c=fixture({size:2,area:1});add(c,{bulkVolume:5,solidVolume:5,mass:5*2650,goldFine:1,goldCoarse:2});
 advanceCheckpoint(c);advanceCheckpoint(c);const before=inventory(c),g=c.state.geology,t=c.state.sedimentation.transport;
 const hydrology=lakeHydrology(g,{lake:false,drop:1e-3}),surface1=g.surface[1];
 const options={referenceDischarge:1,referenceThickness:1,maxTravelSteps:4};
 assert.ok(computeTransportCapacity({hydrology,cell:1,grainClass:GRAIN_CLASS.GRAVEL,options}).capacity<1);
 routeSediment({geology:g,hydrology,transport:t,period:0,options});
 assertInventory(c,before);const p=t.get(0);
 assert.ok(g.surface[1]-surface1<=2,'au plus maxDepositPerPeriod (2 m)');
 assert.ok(g.surface[1]-surface1>1.9,'la cellule saturée s\'exhausse');
 assert.ok(p.exported.bulkVolume>2.9,'l\'excédent poursuit vers l\'aval');
 assert.throws(()=>routeSediment({geology:g,hydrology,transport:t,period:1,options:{...options,maxDepositPerPeriod:0}}),/maxDepositPerPeriod/);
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
 const c=fixture();add(c);openBoundary(c);
 advanceCheckpoint(c);advanceCheckpoint(c);
 const expected=inventory(c),events=c.state.geology.events,original=events.add.bind(events),count=events.length;
 events.add=(...args)=>{original(...args);throw Error('export injecté');};
 assert.throws(()=>advanceCheckpoint(c),/export injecté/);assertInventory(c,expected);assert.equal(events.length,count);
 const p=c.state.sedimentation.transport.get(0);assert.deepEqual(p.remaining,p.initial);assert.equal(p.exportEventId,null);
});
test('chaîne réelle M3 → M6 → M4 avec fragment mince',async()=>{
 const geology=new GeologyState({size:2,cellMeters:4,bedrockTop:[1000,990,980,970]});
 for(const [thickness,goldFine,goldCoarse]of [[.01,0,0],[1e-11,5e-5,5e-5],[.01,0,0]])
  geology.addDeposit(0,{period:0,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,
   thickness,porosity:.3,goldFine,goldCoarse});
 const hydrology=new HydrologyState({geology,boundary:'closed',channelThreshold:1});
 const erosion=new ErosionState({geology,hydrologyState:hydrology,erosionOptions:{baseDepth:.1,
  maxDepthPerPeriod:.02,maxBedrockDepthPerPeriod:0,lateralFraction:0}});
 const sediment=erosion.sediment,sedimentation=new SedimentationState({erosionState:erosion});
 const gold=new GoldCycleState({geology,erosionState:erosion,sedimentationState:sedimentation});
 erosion.erodePeriod({period:0});
 const c=createCheckpointContext({geology,hydrology,erosion,sediment,sedimentation,gold},
  {phase:'afterM3',period:0});
 assert.equal(gold.initialAlluvial.fine,5e-5);
 assert.equal(sedimentation.baseline.sediment.depositedBulkVolume,
  geology.budgets.sediment.depositedBulkVolume);
 assert.ok(Array.from({length:sediment.length},(_,i)=>sediment.record(i)).some(r=>r.bulkVolume<1e-9&&r.goldFine>0));
 const before=inventory(c);finish(c);assertInventory(c,before);assert.equal(sedimentation.transport.length,sediment.length);
 const restored=await roundtrip(c);assertInventory(restored,before);
});
test('déterminisme des transactions et des reliquats',async()=>{
 const a=fixture(),b=fixture();for(let i=0;i<100;i++){add(a);add(b);}finish(a);finish(b);
 assert.deepEqual(captureCheckpoint(a),captureCheckpoint(b));
});
test('C4 fragments réels MIN/1e-320/1e-11 : routage, checkpoint et deux périodes',async()=>{
 const {context:initial,targets}=multiThinFixture({area:16});
 let c=initial;const before=inventory(c);
 assertInventory(c,before);
 routePeriod(c);
 assertInventory(c,before);assertTargetsAccessible(c,targets);
 let restored=await roundtrip(c);
 assertInventory(restored,before);
 assert.deepEqual(captureCheckpoint(restored),captureCheckpoint(c));
 assertTargetsAccessible(restored,targets);
 c=restored;
 for(let period=1;period<=2;period++){
  continuePeriod(c);
  assertInventory(c,before);assertTargetsAccessible(c,targets);
  restored=await roundtrip(c);
  assertInventory(restored,before);
  assert.deepEqual(captureCheckpoint(restored),captureCheckpoint(c));
  assertTargetsAccessible(restored,targets);
  c=restored;
 }
});
test('C4 dépôt partiel physique 0,9236324676318529 / 0,07636753236814708',async()=>{
 const c=fixture({area:16});
 add(c,{bulkVolume:1,solidVolume:1,mass:2650,goldFine:1,goldCoarse:2});
 const before=inventory(c);
 advanceCheckpoint(c);
 advanceCheckpoint(c,M11H3_OPTIONS);
 const capacity=computeTransportCapacity({hydrology:c.state.sedimentation.prepared.before.hydrology,
  cell:0,grainClass:GRAIN_CLASS.GRAVEL,options:M11H3_OPTIONS}).capacity;
 advanceCheckpoint(c);
 const packet=c.state.sedimentation.transport.get(0);
 assert.equal(packet.initial.bulkVolume,1);
 assert.equal(packet.deposited.bulkVolume,0.9236324676318529);
 assert.equal(packet.remaining.bulkVolume,0.07636753236814708);
 assert.equal(packet.deposited.bulkVolume,1-capacity,
  'fraction déposée dérivée de la capacité de la géométrie');
 assert.equal(packet.status,TRANSPORT_STATUS.IN_TRANSIT);
 assertInventory(c,before);
 let restored=await roundtrip(c);
 let restoredPacket=restored.state.sedimentation.transport.get(0);
 assert.equal(restoredPacket.deposited.bulkVolume,0.9236324676318529);
 assert.equal(restoredPacket.remaining.bulkVolume,0.07636753236814708);
 assertInventory(restored,before);
 let current=restored;
 for(let period=1;period<=2;period++){
  continuePeriod(current);
  assertInventory(current,before);
  const p=current.state.sedimentation.transport.get(0);
  assert.ok(p.remaining.bulkVolume>0,'reliquat accessible après continuation');
  restored=await roundtrip(current);
  assertInventory(restored,before);
  assert.deepEqual(captureCheckpoint(restored),captureCheckpoint(current));
  current=restored;
 }
});
let failures=0;
for(const{name,run}of cases){try{await run();console.log(`PASS C4 ${name}`);}catch(e){failures++;console.error(`FAIL C4 ${name}`,e.stack);}}
console.log(`${cases.length-failures}/${cases.length} C4 stricts ; oracle binaire exact des cinq métriques`);
process.exitCode=failures?1:0;
