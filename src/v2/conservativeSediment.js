import { MATERIAL_PROPERTIES } from './constants.js';

export const SEDIMENT_METRICS = ['bulkVolume','solidVolume','mass','goldFine','goldCoarse'];
// Error-free subtraction: no production tolerance is used to accept a debit.
function exactDifference(a,b,amount) {
  const hi=a-b, virtual=hi-a;
  return hi===amount && (a-(hi-virtual))+(-b-virtual)===0;
}
export function planSedimentTransfer(remaining, target, receivers) {
  const nextRemaining={},nextReceivers=receivers.map(()=>({}));
  for(const k of SEDIMENT_METRICS){
    const amount=target[k],left=remaining[k]-amount;
    if(!Number.isFinite(amount)||amount<0||amount>remaining[k]||left<0||
       !exactDifference(remaining[k],left,amount))return null;
    nextRemaining[k]=left;
    for(let i=0;i<receivers.length;i++){
      const next=receivers[i][k]+amount;
      if(!Number.isFinite(next)||!exactDifference(next,receivers[i][k],amount))return null;
      nextReceivers[i][k]=next;
    }
  }
  // Preserve the transport contract also for a partial physical withdrawal.
  if(nextRemaining.solidVolume>nextRemaining.bulkVolume ||
     nextReceivers.some(r=>r.solidVolume>r.bulkVolume))return null;
  return {nextRemaining,nextReceivers};
}
function commonAmount(stock,requested,receivers){
  const limit=Math.min(stock,requested);
  if(!(limit>0))return 0;
  if(exactDifference(stock,stock-limit,limit) && receivers.every(x=>
    Number.isFinite(x+limit)&&exactDifference(x+limit,x,limit)))return limit;
  // Binade crossings can make a large credit impossible while a smaller one
  // is exact. Try successively smaller requests; never drop the unused stock.
  for(let attempt=0,candidate=limit;attempt<54 && candidate>0;attempt++,candidate/=2){
    const upper=Math.max(stock,...receivers.map(x=>x+candidate));
    if(!Number.isFinite(upper))continue;
    const quantum=2**Math.max(-1074,Math.floor(Math.log2(upper))-52);
    const amount=Math.floor(candidate/quantum)*quantum;
    if(!(amount>0)||amount>limit)continue;
    if(exactDifference(stock,stock-amount,amount) && receivers.every(x=>
      Number.isFinite(x+amount)&&exactDifference(x+amount,x,amount)))return amount;
  }
  return 0;
}
export function planSedimentExport(packet){
  const target={};
  for(const k of SEDIMENT_METRICS)target[k]=commonAmount(packet.remaining[k],packet.remaining[k],[packet.exported[k]]);
  if(!SEDIMENT_METRICS.some(k=>target[k]>0))return null;
  const transfer=planSedimentTransfer(packet.remaining,target,[packet.exported]);
  return transfer?{...transfer,target}:null;
}
const view=new DataView(new ArrayBuffer(8));
function nextDown(x){
  if(!(x>0))return 0;
  view.setFloat64(0,x);
  const low=view.getUint32(4);
  if(low===0){view.setUint32(0,view.getUint32(0)-1);view.setUint32(4,0xffffffff);}
  else view.setUint32(4,low-1);
  return view.getFloat64(0);
}
function* thicknessCandidates(maximum){
  yield maximum;
  let adjacent=maximum;
  for(let i=0;i<8;i++){adjacent=nextDown(adjacent);yield adjacent;}
  const exponent=Math.floor(Math.log2(maximum));
  for(let bits=51;bits>=0;bits--){const quantum=2**Math.max(-1074,exponent-bits);
    yield Math.floor(maximum/quantum)*quantum;}
}
export function planSedimentDeposit(geology,packet,fraction,litho){
  const remaining=packet.remaining,area=geology.cellArea;
  const bulkTarget=remaining.bulkVolume*fraction;
  if(!(bulkTarget>0))return null;
  const solidTarget=remaining.solidVolume*fraction,massTarget=remaining.mass*fraction;
  const porosity=Math.fround(Math.max(0,Math.min(1,1-solidTarget/bulkTarget)));
  const solidFraction=1-porosity,rho=MATERIAL_PROPERTIES[litho]?.grainDensity;
  if(!(rho>0))throw new RangeError('lithologie sans densité pour le dépôt');
  let maximum=bulkTarget/area;
  if(solidFraction>0)maximum=Math.min(maximum,solidTarget/solidFraction/area,massTarget/rho/solidFraction/area);
  if(porosity>0)maximum=Math.min(maximum,(remaining.bulkVolume-remaining.solidVolume)/porosity/area);
  if(!(maximum>0)||!Number.isFinite(maximum))return null;
  const budgets={bulkVolume:geology.budgets.sediment.depositedBulkVolume,
    solidVolume:geology.budgets.sediment.depositedSolidVolume,
    goldFine:geology.budgets.gold.depositedFine,goldCoarse:geology.budgets.gold.depositedCoarse};
  // Search a bounded deterministic set, not an arbitrary deletion threshold:
  // adjacent values first, then progressively coarser binary thickness grids.
  // No candidate means all material stays in remaining; maximality isn't promised.
  for(const thickness of thicknessCandidates(maximum)){
    if(!(thickness>0)||thickness>maximum)continue;
    const bulkVolume=thickness*area,solidVolume=bulkVolume*solidFraction,mass=solidVolume*rho;
    if(!(bulkVolume>0)||bulkVolume>bulkTarget||solidVolume>solidTarget||mass>massTarget)continue;
    const ratio=bulkVolume/remaining.bulkVolume;
    const target={bulkVolume,solidVolume,mass};
    for(const k of ['goldFine','goldCoarse']) {
      target[k]=commonAmount(remaining[k],remaining[k]*ratio,[packet.deposited[k]]);
      // Counters are Number summaries, not a second physical reservoir. Keep
      // gold in remaining if even a positive counter increment is impossible.
      if(target[k]>0 && (!Number.isFinite(budgets[k]+target[k]) || budgets[k]+target[k]===budgets[k]))target[k]=0;
    }
    const transfer=planSedimentTransfer(remaining,target,[packet.deposited]);
    if(!transfer)continue;
    if(!Object.keys(budgets).every(k=>Number.isFinite(budgets[k]+target[k])&&
      (target[k]===0 || budgets[k]+target[k]>budgets[k])))continue;
    return {thickness,porosity,target,...transfer};
  }
  return null;
}

// One addDeposit writes a new stratum, four budget counters and appended events.
// Save only those locations. No full-world clone and no hidden material reservoir.
export function commitSedimentDeposit(geology,cell,deposit,target){
  const st=geology.strata,slot=st.freeTop>=0?st.freeTop:st.count;
  const fields=['eventId','period','process','litho','thickness','porosity','goldFine','goldCoarse','next'];
  const saved=Object.fromEntries(fields.map(k=>[k,st[k][slot]]));
  const before={count:st.count,freeTop:st.freeTop,top:st.top[cell],surface:geology.surface[cell],
    period:geology.currentPeriod,events:geology.events.length,nextId:geology.events.nextId,
    budgets:Object.fromEntries(Object.entries(geology.budgets).map(([k,v])=>[k,{...v}]))};
  try{
    const record=geology.addDeposit(cell,deposit);
    const bulkVolume=record.thickness*geology.cellArea,solidVolume=bulkVolume*(1-record.porosity);
    const actual={bulkVolume,solidVolume,mass:solidVolume*MATERIAL_PROPERTIES[record.litho].grainDensity,
      goldFine:record.goldFine,goldCoarse:record.goldCoarse};
    if(!SEDIMENT_METRICS.every(k=>actual[k]===target[k]))throw new RangeError('crédit géologique différent de la transaction préparée');
    return record;
  }catch(error){
    // Roll back even if an injected error follows the actual physical credit.
    for(const event of geology.events.events.slice(before.events))geology.events.byId.delete(event.id);
    geology.events.events.length=before.events;geology.events.nextId=before.nextId;
    for(const k of fields)st[k][slot]=saved[k]??0;
    st.count=before.count;st.freeTop=before.freeTop;st.top[cell]=before.top;
    geology.surface[cell]=before.surface;geology.currentPeriod=before.period;
    for(const [k,v]of Object.entries(before.budgets))Object.assign(geology.budgets[k],v);
    throw error;
  }
}
