// Node observation, not an Android benchmark. Run each sample in a fresh process.
import {performance} from 'node:perf_hooks';
import {GeologyState,ErosionState,SedimentationState,GoldCycleState,MATERIAL,PROCESS,LITHO,
 GRAIN_CLASS,EROSION_MECHANISM,createCheckpointContext,advanceCheckpoint} from '../src/v2/index.js';
const n=Number(process.argv[2]??1000);if(!Number.isInteger(n)||n<0)throw Error('nombre invalide');
const geology=new GeologyState({size:1,cellMeters:4,bedrockTop:[1000]});
const erosion=new ErosionState({geology,hydrologyOptions:{boundary:'closed'}});
const sedimentation=new SedimentationState({erosionState:erosion});
const gold=new GoldCycleState({geology,erosionState:erosion,sedimentationState:sedimentation});
erosion.erodePeriod({period:0,baseDepth:0});
for(let i=0;i<n;i++){
 const event=geology.events.add({type:'benchmark-input',period:0});
 erosion.sediment.push({eventId:event.id,period:0,cell:0,origin:MATERIAL.SEDIMENT,process:PROCESS.CHANNEL,
 litho:LITHO.GRAVEL,grainClass:GRAIN_CLASS.GRAVEL,mechanism:EROSION_MECHANISM.VERTICAL,
 bulkVolume:1e-10,solidVolume:1e-10,mass:2.65e-7,goldFine:5e-5,goldCoarse:5e-5});
 gold.initialAlluvial.fine+=5e-5;gold.initialAlluvial.coarse+=5e-5;
}
const c=createCheckpointContext({geology,erosion,hydrology:erosion.hydrology,
 sediment:erosion.sediment,sedimentation,gold},{phase:'afterM3',period:0});
advanceCheckpoint(c);global.gc?.();const before=process.memoryUsage();
let start=performance.now();advanceCheckpoint(c);const ingestionMs=performance.now()-start;
start=performance.now();advanceCheckpoint(c);const depositMs=performance.now()-start;
global.gc?.();const after=process.memoryUsage();
console.log(JSON.stringify({fragments:n,packets:sedimentation.transport.length,
 active:sedimentation.transport.getInTransit().length,strata:geology.totals().strataCount,
 ingestionMs,depositMs,heapGrowth:after.heapUsed-before.heapUsed,rssGrowth:after.rss-before.rss,
 peakRss:process.resourceUsage().maxRSS*1024}));
