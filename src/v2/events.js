import { EVENT_TYPE, PROCESS, LITHO } from './constants.js';
const uint = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
const cellBounds = new WeakMap(); // Derived owner metadata, not checkpoint state.
const types = new Set(Object.values(EVENT_TYPE));
const nonnegativePattern = /^(.*GoldFine|.*GoldCoarse|goldFine|goldCoarse|releasedFine|releasedCoarse|reworkedFine|reworkedCoarse|movedFine|movedCoarse|.*Volume|.*Mass|mass|.*Thickness|thickness|porosity|sampleArea|sampleDepth|sampleFraction|area|length|width|age|burialDepth|maxBurialDepth|meanDischarge|maxDischarge|meanAccum|maxAccum|preservedFraction)$/;
const indexPattern = /^(period|sourcePeriod|activeFrom|activeTo|abandonedPeriod|.*Count)$/;
// GRM-GEO-04B3 : classement mémorisé par nom de champ. Les deux expressions
// étaient évaluées pour chaque nombre de chaque événement (≈ 1 s pour une
// carte de 1 km) ; les noms de champs sont peu nombreux. Règles inchangées.
const keyRules = new Map();
function keyRule(key) {
  let rule = keyRules.get(key);
  if (rule === undefined) {
    rule = (indexPattern.test(key) ? 1 : 0) | (nonnegativePattern.test(key) ? 2 : 0);
    keyRules.set(key, rule);
  }
  return rule;
}
const processValues = new Set(Object.values(PROCESS));
const lithoValues = new Set(Object.values(LITHO));

// Context-free payload checks plus map bounds/references when supplied by owner.
// Signed altitudes, differences, corrections and residuals are deliberately not
// subject to a universal positivity rule.
export function validateEvent(event, {cellCount = 0x100000000, log = null, legacy = false} = {}) {
  if (!event || !types.has(event.type) || !uint(event.period)) throw new RangeError('type/période événement invalide');
  const cell = value => { if(!uint(value) || value >= cellCount) throw new RangeError('cellule événement invalide'); };
  const reference = value => { if(!uint(value) || (log && (!log.get(value) || log.get(value).period>event.period))) throw new RangeError('référence événement invalide'); };
  const walk = (value,key='') => {
    if(typeof value==='number') {
      const rule = keyRule(key);
      if ((rule & 1) && !uint(value)) throw new RangeError(`indice événement invalide: ${key}`);
      if(!Number.isFinite(value) || ((rule & 2) && value<0)) throw new RangeError(`quantité événement invalide: ${key}`);
    } else if(value && typeof value==='object') {
      // Même parcours qu'`Object.entries` (propriétés propres énumérables, dans
      // le même ordre), sans allouer de tableaux intermédiaires.
      if(Array.isArray(value)) { for(let i=0;i<value.length;i++) walk(value[i],key); }
      else for(const k in value) if(Object.prototype.hasOwnProperty.call(value,k)) walk(value[k],k);
    }
  };
  walk(event);
  const required={
    [EVENT_TYPE.DEPOSIT]:['cell','process','litho','thickness','porosity','goldFine','goldCoarse'],
    [EVENT_TYPE.EROSION]:['cell','removedThickness','removedBulkVolume','removedSolidVolume','removedGoldFine','removedGoldCoarse'],
    [EVENT_TYPE.BEDROCK_EROSION]:['cell','removedThickness','removedBulkVolume','removedSolidVolume','removedMass'],
    [EVENT_TYPE.GOLD_CONCENTRATION]:['movedFine','movedCoarse','trapCount'],
    [EVENT_TYPE.GOLD_REWORKING]:['reworkedFine','reworkedCoarse'],
    [EVENT_TYPE.SEDIMENT_EXPORT]:['cell','bulkVolume','solidVolume','mass','goldFine','goldCoarse','sourceEventId'],
    [EVENT_TYPE.SAMPLE]:['cell','removedVolume','removedSolidVolume','removedMass','removedGoldFine','removedGoldCoarse'],
  }[event.type]??[];
  for(const key of required) if(!Number.isFinite(event[key])) throw new RangeError(`champ événement absent/invalide: ${key}`);
  for(const key of ['sourcePeriod','packetIndex','trapCount','historyIndex']) if(event[key]!=null && !uint(event[key])) throw new RangeError(`indice événement invalide: ${key}`);
  for(const key of ['cell','sourceCell']) if(event[key]!=null) cell(event[key]);
  for(const key of ['cells','path','gravelCells','bedrockContactCells']) if(event[key]!=null) {
    if(!Array.isArray(event[key])) throw new RangeError(`liste ${key} invalide`);
    event[key].forEach(cell);
  }
  for(const key of ['sourceEventId','hydrologyBeforeEventId','hydrologyAfterEventId','paleochannelId','terraceId'])
    if(event[key]!=null) reference(event[key]);
  for(const key of ['depositEventIds','exportEventIds','bodyEventIds']) if(event[key]!=null) event[key].forEach(reference);
  if(event.process!=null && !processValues.has(event.process)) throw new RangeError('processus événement invalide');
  if(event.litho!=null && !lithoValues.has(event.litho)) throw new RangeError('lithologie événement invalide');
  if(event.porosity!=null && event.porosity>1) throw new RangeError('porosité événement invalide');
  if(event.type===EVENT_TYPE.GOLD_RELEASE) {
    if(!Number.isFinite(event.releasedFine) || !Number.isFinite(event.releasedCoarse) ||
       !(event.releasedFine>0 || event.releasedCoarse>0) || !Array.isArray(event.cells)) throw new RangeError('libération invalide');
    if(!(legacy && event.contributions===undefined)) {
      if(!Array.isArray(event.contributions) || !event.contributions.length) throw new RangeError('contributions absentes');
      let fine=0,coarse=0,last=-1;const cells=new Set();
      for(const c of event.contributions) {
        if(!c || !uint(c.sedimentIndex) || c.sedimentIndex<=last || !uint(c.period) || c.period>event.period ||
          !Number.isFinite(c.goldFine) || !Number.isFinite(c.goldCoarse) || c.goldFine<0 || c.goldCoarse<0 ||
          !(c.goldFine>0 || c.goldCoarse>0)) throw new RangeError('contribution invalide');
        cell(c.cell);reference(c.eventId);last=c.sedimentIndex;cells.add(c.cell);
        const source=log?.get(c.eventId);
        if(source && (source.cell!==c.cell || source.period!==c.period)) throw new RangeError('provenance contribution incohérente');
        fine+=c.goldFine;coarse+=c.goldCoarse;
      }
      if(fine!==event.releasedFine || coarse!==event.releasedCoarse ||
        JSON.stringify([...cells].sort((a,b)=>a-b))!==JSON.stringify(event.cells)) throw new RangeError('résumé contributions incohérent');
    }
  }
  return true;
}

export class EventLog {
  constructor() { this.events=[];this.byId=new Map();this.nextId=0; }
  add(event = {}, id = null) {
    const eventId=id==null?this.nextId:id;
    if(!uint(eventId) || this.byId.has(eventId)) throw new RangeError("id d'événement invalide ou déjà enregistré");
    validateEvent(event,{cellCount:cellBounds.get(this),log:this});
    const record={...event,id:eventId};
    const length=this.events.length,nextId=this.nextId;
    try {
      this.events.push(record);this.byId.set(eventId,record);
      if(eventId>=this.nextId)this.nextId=eventId+1;
    } catch(error) {
      this.events.length=length;this.byId.delete(eventId);this.nextId=nextId;
      throw error;
    }
    return record;
  }
  bindCellCount(cellCount) {
    if(!Number.isSafeInteger(cellCount) || cellCount<1 || cellCount>0x100000000) throw new RangeError('borne des cellules invalide');
    cellBounds.set(this,cellCount);
  }
  validate(cellCount = cellBounds.get(this)) {
    const issues=[];
    if(!Number.isSafeInteger(this.nextId) || this.nextId<0 || this.nextId>0x100000000 || this.byId.size!==this.events.length)
      issues.push({type:'eventIndex'});
    const seen=new Set();
    for(const event of this.events) {
      try {
        if(!uint(event.id) || event.id>=this.nextId || seen.has(event.id) || this.get(event.id)!==event) throw new RangeError('identifiant journal incohérent');
        seen.add(event.id);validateEvent(event,{cellCount,log:this,legacy:true});
      } catch(error) {issues.push({type:'eventPayload',id:event.id,message:error.message});}
    }
    return {ok:issues.length===0,issues};
  }
  get(id) { return this.byId.get(id)??null; }
  all() { return this.events.slice(); }
  get length() { return this.events.length; }
  toJSON() { return this.events.slice(); }
}
