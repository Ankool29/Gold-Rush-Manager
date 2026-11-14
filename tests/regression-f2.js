import assert from 'node:assert/strict';
import { GeologyState, HydrologyState, ErosionState, SedimentationState, GoldCycleState,
  EVENT_TYPE, MATERIAL, PROCESS, LITHO, MATERIAL_PROPERTIES } from '../src/v2/index.js';
import { createCheckpointContext, advanceCheckpoint, captureCheckpoint,
  serializeCheckpoint, deserializeCheckpoint, restoreCheckpoint, restoreCheckpointInto } from '../src/v2/m4Checkpoint.js';

// Registered in the existing M11A harness. Every positive fixture produces its
// ledger through M3, and its primary gold through M6. Only negative tests edit it.
function fixture({ sources = [{cell:0,thickness:1,goldFine:16,goldCoarse:32}],
  area = 16, top = [1000,990,980,970], depth = 1/16, alluvial = false } = {}) {
  const geology = new GeologyState({size:2,cellMeters:Math.sqrt(area),bedrockTop:top});
  if (alluvial) geology.addDeposit(1, {period:0,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,
    thickness:.001,porosity:0,goldFine:1,goldCoarse:2});
  const hydrology = new HydrologyState({geology,boundary:'closed',channelThreshold:1});
  const erosion = new ErosionState({geology,hydrologyState:hydrology,
    erosionOptions:{baseDepth:1,maxDepthPerPeriod:depth,maxBedrockDepthPerPeriod:depth,
      lateralFraction:0,referenceDischarge:16}});
  const sediment = erosion.sediment, sedimentation = new SedimentationState({erosionState:erosion});
  const gold = new GoldCycleState({geology,erosionState:erosion,sedimentationState:sedimentation,sources});
  erosion.erodePeriod({period:0});
  return createCheckpointContext({geology,hydrology,erosion,sediment,sedimentation,gold},
    {phase:'afterM3',period:0});
}
const releases = c => c.state.geology.events.all().filter(e => e.type === EVENT_TYPE.GOLD_RELEASE);
const saved = c => serializeCheckpoint(captureCheckpoint(c));
const units = value => {
  assert.ok(Number.isFinite(value) && value >= 0);
  const v = new DataView(new ArrayBuffer(8)); v.setFloat64(0,value);
  const b = v.getBigUint64(0), e = Number((b >> 52n) & 2047n);
  return ((b & ((1n << 52n)-1n)) | (e ? 1n << 52n : 0n)) << BigInt(e ? e-1 : 0);
};
function physical(c) {
  const keys = ['bulkVolume','solidVolume','mass','goldFine','goldCoarse'];
  const out = Object.fromEntries(keys.map(k => [k,0n])), s = c.state;
  const add = r => keys.forEach(k => out[k] += units(r[k]));
  for (let cell=0;cell<s.geology.cellCount;cell++) for (const r of s.geology.strata.column(cell)) {
    const bulkVolume=r.thickness*s.geology.cellArea,solidVolume=bulkVolume*(1-r.porosity);
    add({bulkVolume,solidVolume,mass:solidVolume*MATERIAL_PROPERTIES[r.litho].grainDensity,
      goldFine:r.goldFine,goldCoarse:r.goldCoarse});
  }
  for (const p of s.sedimentation.transport.packets) { add(p.remaining);add(p.exported); }
  for (let i=s.sedimentation.processedCount;i<s.sediment.length;i++) add(s.sediment.record(i));
  for (const source of s.gold.sources.sources.values()) {
    out.goldFine+=units(source.remainingFine);out.goldCoarse+=units(source.remainingCoarse);
  }
  return out;
}
function oracle(c) {
  const {gold,sediment}=c.state, events=releases(c);
  for (const cls of ['Fine','Coarse']) {
    const key=`gold${cls}`, details=events.flatMap(e=>e.contributions);
    const credited=Array.from({length:gold.processedSedimentCount},(_,i)=>sediment.record(i))
      .filter(r=>r.origin===MATERIAL.BEDROCK);
    assert.equal(details.reduce((s,d)=>s+units(d[key]),0n),credited.reduce((s,r)=>s+units(r[key]),0n));
    for (const [cell,source] of gold.sources.sources) {
      const amount=details.filter(d=>d.cell===cell).reduce((s,d)=>s+units(d[key]),0n);
      assert.equal(amount,units(source[`initial${cls}`])-units(source[`remaining${cls}`]));
    }
  }
  assert.equal(new Set(events.flatMap(e=>e.contributions.map(d=>d.sedimentIndex))).size,
    events.reduce((n,e)=>n+e.contributions.length,0));
  const result=gold.validateReleaseTrace();assert.ok(result.ok,JSON.stringify(result.issues));
  assert.equal(result.complete,true);
}

function corrupt(c, variant) {
  const log=c.state.geology.events,e=releases(c)[0];
  if (variant==='duplicate') log.add(structuredClone(e));
  if (variant==='missing') { log.events.splice(log.events.indexOf(e),1);log.byId.delete(e.id); }
  if (variant==='amount') {e.releasedFine*=2;e.contributions[0].goldFine*=2;}
  if (variant==='repeat') {
    e.contributions.push(structuredClone(e.contributions[0]));
    e.releasedFine*=2;e.releasedCoarse*=2;
  }
  if (variant==='split') {
    e.releasedFine/=2;e.releasedCoarse/=2;
    for (const d of e.contributions) {d.goldFine/=2;d.goldCoarse/=2;}
    log.add(structuredClone(e));
  }
}

// Deliberately corrupt a detached, initially VALID V1 capture. This bypasses
// live capture validation and recomputes SHA via the real serializer.
function corruptCapture(c, variant) {
  const result=captureCheckpoint(c), nodes=result.metadata.nodes;
  const prop=(n,k)=>n.props.find(p=>p[0]===k)[1];
  const log=nodes.find(n=>n.type==='EventLog'), array=nodes[prop(log,'events').ref], map=nodes[prop(log,'byId').ref];
  const event=nodes.find(n=>n.type==='Object'&&n.props?.some(([k,v])=>k==='type'&&v===EVENT_TYPE.GOLD_RELEASE));
  const eventRef=nodes.indexOf(event), details=nodes[prop(event,'contributions').ref];
  const first=nodes[details.props[0][1].ref];
  const access=(offset,value)=>{
    let at=0;for(const chunk of result.chunks){if(offset>=at&&offset+8<=at+chunk.length){
      const view=new DataView(chunk.buffer,chunk.byteOffset,chunk.byteLength);
      if(value!==undefined)view.setFloat64(offset-at,value,true);
      return view.getFloat64(offset-at,true);
    }at+=chunk.length;}throw Error('missing scalar');
  };
  const scale=(n,k,factor)=>access(prop(n,k).number,access(prop(n,k).number)*factor);
  if(variant==='amount'){scale(event,'releasedFine',2);scale(first,'goldFine',2);}
  if(variant==='repeat'){
    details.props.push([String(details.length++),{...details.props[0][1]}]);
    scale(event,'releasedFine',2);scale(event,'releasedCoarse',2);
  }
  if(variant==='split'){
    for(const key of ['releasedFine','releasedCoarse'])scale(event,key,.5);
    for(const [,ref]of details.props)for(const key of ['goldFine','goldCoarse'])scale(nodes[ref.ref],key,.5);
  }
  if(variant==='duplicate'||variant==='split'){
    const id=c.state.geology.events.nextId,offset=result.byteLength,chunk=new Uint8Array(8);
    new DataView(chunk.buffer).setFloat64(0,id,true);result.chunks.push(chunk);result.byteLength+=8;
    const copy=structuredClone(event);copy.props.find(([k])=>k==='id')[1]={number:offset};
    const ref=nodes.length;nodes.push(copy);array.props.push([String(array.length++),{ref}]);
    map.entries.push([{number:offset},{ref}]);access(prop(log,'nextId').number,id+1);
  }
  if(variant==='no-contributions'){
    event.props=event.props.filter(([k])=>k!=='contributions');
  }
  if(variant==='empty-contributions'){
    const ref=nodes.length;nodes.push({type:'Array',length:0,props:[]});
    prop(event,'contributions').ref=ref;
  }
  if(variant==='missing'){
    array.props=array.props.filter(([,v])=>v.ref!==eventRef).map(([,v],i)=>[String(i),v]);array.length--;
    map.entries=map.entries.filter(([,v])=>v.ref!==eventRef);
  }
  return result;
}

export function registerF2Tests(test) {
  for (const variant of ['duplicate','missing','amount','repeat','split'])
    test(`F2-${variant} — quatre frontières, SHA recalculé et refus atomique`,[],async()=>{
      for(const phase of ['afterM6','afterIngestion','afterM4','afterM3']){
        const c=fixture();advanceCheckpoint(c);while(c.phase!==phase)advanceCheckpoint(c);
        const before=structuredClone(c),inventory=physical(c),bad=await restoreCheckpoint(await saved(c));
        corrupt(bad,variant);
        assert.equal(bad.state.gold.validate().ok,false);
        assert.throws(()=>captureCheckpoint(bad));
        const holder={current:c},bytes=await serializeCheckpoint(corruptCapture(c,variant));
        // The envelope, SHA and object graph are valid. Refusal must be semantic.
        const detached=await deserializeCheckpoint(bytes);
        assert.equal(detached.state.gold.validateReleaseTrace().ok,false);
        await assert.rejects(()=>restoreCheckpointInto(holder,bytes),e=>
          ['ConservationMismatch','InvalidNumericState'].includes(e.code));
        assert.equal(holder.current,c);assert.deepEqual(structuredClone(c),before);
        assert.deepEqual(physical(c),inventory);
        const restored=await restoreCheckpoint(await saved(c));
        for(let i=0;i<4;i++){advanceCheckpoint(c);advanceCheckpoint(restored);}
        assert.deepEqual(captureCheckpoint(c),captureCheckpoint(restored));assert.deepEqual(physical(c),physical(restored));
      }
    });
  test('F2-références — propriétaires, plages, classes et provenances',[],()=>{
    const changes=[
      c=>c.state.gold.history[0].eventIds.push(releases(c)[0].id),
      c=>c.state.gold.history[0].eventIds.splice(0,1),
      c=>c.state.gold.history[0].fromIndex++,
      c=>c.state.gold.history[0].period++,
      c=>releases(c)[0].contributions[0].cell++,
      c=>releases(c)[0].contributions[0].eventId++,
      c=>releases(c)[0].contributions[0].sedimentIndex++,
      c=>{const e=releases(c)[0];e.releasedCoarse*=2;e.contributions[0].goldCoarse*=2;},
      c=>c.state.geology.budgets.gold.sourceReleasedFine++,
      c=>c.state.gold.primary.coarse++,
      c=>{const s=c.state.gold.sources.sources.get(0);s.releasedFine++;s.remainingFine--;},
    ];
    for(const change of changes){const c=fixture();advanceCheckpoint(c);change(c);
      const before=structuredClone(c);assert.equal(c.state.gold.validateReleaseTrace().ok,false);
      assert.throws(()=>captureCheckpoint(c));assert.deepEqual(structuredClone(c),before);}
  });
  test('F2-quantités — zéro, seuils, subnormaux et classes séparées',[],async()=>{
    for(const fine of [0,Number.MIN_VALUE,5e-5,1e-4,2e-4,1])for(const swap of [false,true]){
      const amounts=swap?{goldFine:1,goldCoarse:fine}:{goldFine:fine,goldCoarse:1};
      const c=fixture({sources:[{cell:0,thickness:1/16,...amounts}]});advanceCheckpoint(c);oracle(c);
      const event=releases(c)[0];assert.equal(event.releasedFine,amounts.goldFine);assert.equal(event.releasedCoarse,amounts.goldCoarse);
      const restored=await restoreCheckpoint(await saved(c));oracle(restored);
      const count=releases(c).length;c.state.gold.releaseSources({period:0});
      assert.equal(releases(c).length,count);oracle(c);
    }
    const empty=fixture({sources:[]});advanceCheckpoint(empty);oracle(empty);assert.equal(releases(empty).length,0);
  });
  test('F2-appels — sources multiples, magnitudes, remaniement et périodes',[],async()=>{
    const c=fixture({sources:[{cell:0,thickness:1,goldFine:1e20,goldCoarse:32},
      {cell:2,thickness:1,goldFine:.001,goldCoarse:.002}],alluvial:true});
    advanceCheckpoint(c);oracle(c);assert.ok(c.state.geology.events.all().some(e=>e.type===EVENT_TYPE.GOLD_REWORKING));
    const first=releases(c)[0];assert.equal(first.contributions.length,2);
    assert.ok(first.contributions[1].goldFine>0);
    const restored=await restoreCheckpoint(await saved(c));
    for(let i=0;i<12;i++){advanceCheckpoint(c);advanceCheckpoint(restored);oracle(c);oracle(restored);}
    assert.deepEqual(captureCheckpoint(c),captureCheckpoint(restored));
  });
  test('F2-sans-contributions — refus explicite, aucun mode legacy implicite',[],async()=>{
    for(const phase of ['afterM6','afterIngestion','afterM4','afterM3']){
      const c=fixture();advanceCheckpoint(c);while(c.phase!==phase)advanceCheckpoint(c);
      const before=await saved(c);
      const live=await restoreCheckpoint(before);
      const event=releases(live)[0];delete event.contributions;
      const result=live.state.gold.validateReleaseTrace();
      assert.equal(result.ok,false);assert.equal(result.complete,false);
      assert.deepEqual(result.reducedEventIds,[event.id]);
      assert.ok(result.issues.some(i=>i.reason==='missingContributions'));
      assert.throws(()=>captureCheckpoint(live),e=>['ConservationMismatch','InvalidNumericState'].includes(e.code));
      const holder={current:c},bytes=await serializeCheckpoint(corruptCapture(c,'no-contributions'));
      const detached=await deserializeCheckpoint(bytes);
      assert.equal(detached.state.gold.validateReleaseTrace().ok,false);
      await assert.rejects(()=>restoreCheckpointInto(holder,bytes),e=>
        ['ConservationMismatch','InvalidNumericState'].includes(e.code));
      assert.equal(holder.current,c);
      assert.deepEqual(await saved(c),before);
      assert.ok(c.state.gold.validate().ok);
    }
  });
  test('F2-contributions-vides — refus explicite',[],async()=>{
    for(const phase of ['afterM6','afterM3']){
      const c=fixture();advanceCheckpoint(c);while(c.phase!==phase)advanceCheckpoint(c);
      const before=await saved(c);
      const live=await restoreCheckpoint(before);
      releases(live)[0].contributions=[];
      assert.equal(live.state.gold.validateReleaseTrace().ok,false);
      assert.throws(()=>captureCheckpoint(live),e=>['ConservationMismatch','InvalidNumericState'].includes(e.code));
      const holder={current:c},bytes=await serializeCheckpoint(corruptCapture(c,'empty-contributions'));
      const detached=await deserializeCheckpoint(bytes);
      assert.equal(detached.state.gold.validateReleaseTrace().ok,false);
      await assert.rejects(()=>restoreCheckpointInto(holder,bytes),e=>
        ['ConservationMismatch','InvalidNumericState'].includes(e.code));
      assert.equal(holder.current,c);
      assert.deepEqual(await saved(c),before);
    }
  });
  test('F2-réaffectation — contributions supprimées puis or redistribué même cellule',[],()=>{
    const c=fixture(),s=c.state;
    s.erosion.erodePeriod({period:1});
    s.gold.releaseSources({period:1});
    const context=createCheckpointContext(s,{phase:'afterM6',period:1});
    const event=releases(context)[0];
    assert.equal(event.contributions.length,2);
    const indices=[];
    for(let i=0;i<s.sediment.length;i++)if(s.sediment.origin[i]===MATERIAL.BEDROCK&&
      (s.sediment.goldFine[i]>0||s.sediment.goldCoarse[i]>0))indices.push(i);
    assert.equal(indices.length,2);
    assert.equal(new Set(indices.map(i=>s.sediment.cell[i])).size,1);
    delete event.contributions;
    const fine=indices.reduce((n,i)=>n+s.sediment.goldFine[i],0);
    const coarse=indices.reduce((n,i)=>n+s.sediment.goldCoarse[i],0);
    s.sediment.goldFine[indices[0]]=fine;s.sediment.goldCoarse[indices[0]]=coarse;
    s.sediment.goldFine[indices[1]]=0;s.sediment.goldCoarse[indices[1]]=0;
    const result=s.gold.validateReleaseTrace();
    assert.equal(result.ok,false);
    assert.ok(result.issues.some(i=>i.reason==='missingContributions'));
    assert.throws(()=>captureCheckpoint(context),e=>['ConservationMismatch','InvalidNumericState'].includes(e.code));
  });
  test('F2-sans-transfert — appels vides et quantités subnormales valides',[],()=>{
    const c=fixture();advanceCheckpoint(c);const events=releases(c).length;
    const empty=c.state.gold.releaseSources({period:0});
    assert.deepEqual([empty.primaryFine,empty.primaryCoarse],[0,0]);
    assert.equal(releases(c).length,events);assert.ok(c.state.gold.validate().ok);
    const z=fixture({sources:[{cell:0,thickness:1,goldFine:Number.MIN_VALUE,goldCoarse:1}]});
    advanceCheckpoint(z);assert.ok(z.state.gold.validate().ok);
    assert.ok(releases(z)[0].contributions.length>0);
  });
  test('F2-arrondis — budgets par crédit et cumuls par appel distincts',[],async()=>{
    const c=fixture({sources:[{cell:0,thickness:1/16,goldFine:1e16,goldCoarse:0}]});
    advanceCheckpoint(c);const s=c.state;
    // Real source additions, then a second real excavation/release at period 0.
    for(const cell of [1,2])s.gold.addSource({cell,thickness:1/16,goldFine:1,goldCoarse:2});
    s.erosion.erodePeriod({period:0});s.gold.releaseSources({period:0});
    assert.equal(s.geology.budgets.gold.sourceReleasedFine,1e16);
    assert.equal(s.gold.primary.fine,1e16+2);
    oracle(c);
    const r=await restoreCheckpoint(await saved(createCheckpointContext(s,{phase:'afterM6',period:0})));
    oracle(r);assert.deepEqual(s.gold.history,r.state.gold.history);
  });
  test('F2-compensations — production M3 réelle, signes C2 et appel sans débit',[],async()=>{
    for(const [volume,second,sign] of [[1e12,1.53,-1],[1e16,.03,1]]) {
      const area=1e4,depth=volume/area;
      const c=fixture({area,top:[depth,-depth,-depth,-depth],depth,
        sources:[{cell:0,thickness:2*depth,goldFine:3,goldCoarse:4}]});
      advanceCheckpoint(c);
      const count=releases(c).length,s=c.state;
      s.erosion.erodePeriod({period:1,maxDepthPerPeriod:second/area,maxBedrockDepthPerPeriod:second/area});
      const release=s.gold.releaseSources({period:1});
      const context=createCheckpointContext(s,{phase:'afterM6',period:1});
      assert.equal(Math.sign(s.gold.sources.get(0).erodedVolumeCompensation),sign);
      if(sign>0){assert.equal(release.primaryFine,0);assert.equal(release.primaryCoarse,0);assert.equal(releases(context).length,count);}
      oracle(context);const r=await restoreCheckpoint(await saved(context));oracle(r);
      assert.deepEqual(s.gold.sources.snapshot(),r.state.gold.sources.snapshot());
    }
  });
  test('F2-même-période — appels physiques successifs et concentration ultérieure',[],async()=>{
    const c=fixture(),s=c.state;
    for(let i=0;i<4;i++){
      if(i)s.erosion.erodePeriod({period:0});
      s.gold.releaseSources({period:0});oracle(c);
      const n=releases(c).length;s.gold.releaseSources({period:0});assert.equal(releases(c).length,n);oracle(c);
    }
    assert.equal(releases(c).length,4);assert.equal(s.gold.history.length,8);
    const r=await restoreCheckpoint(await saved(createCheckpointContext(s,{phase:'afterM6',period:0})));
    assert.deepEqual(s.gold.history,r.state.gold.history);
    s.gold.applyTrapConcentration({period:1,traps:[]});
    assert.equal(s.gold.currentPeriod,1);assert.equal(s.gold.current.period,0);oracle(c);
  });
  test('F2-rollback — appel M6 interrompu avant/après journal, puis reprise',[],async()=>{
    for(const after of [false,true]){
      const c=fixture(),bytes=await saved(c),g=c.state.geology,original=g.events.add;
      const before=structuredClone(c.state),inventory=physical(c);
      g.events.add=function(e){if(e.type===EVENT_TYPE.GOLD_RELEASE){if(after)original.call(this,e);throw Error('F2 injected');}return original.call(this,e);};
      assert.throws(()=>advanceCheckpoint(c),/F2 injected/);g.events.add=original;delete g.events.add;
      assert.equal(c.dirty,true);assert.deepEqual(structuredClone(c.state),before);assert.deepEqual(physical(c),inventory);
      const holder={current:c};await restoreCheckpointInto(holder,bytes);advanceCheckpoint(holder.current);oracle(holder.current);
      assert.equal(releases(holder.current).length,1);
    }
  });
}
