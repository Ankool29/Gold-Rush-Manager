// Observation only; run each sample in a fresh Node process with --expose-gc.
import { performance } from 'node:perf_hooks';
import { GeologyState, HydrologyState, ErosionState, SedimentationState, GoldCycleState,
  MATERIAL, PROCESS, LITHO, GRAIN_CLASS, EROSION_MECHANISM, EVENT_TYPE,
  createCheckpointContext, advanceCheckpoint, captureCheckpoint, serializeCheckpoint,
  restoreCheckpoint } from '../src/v2/index.js';
const count=Number(process.argv[2]??100),ingested=process.argv[3]==='packets';
if(!Number.isInteger(count)||count<0)throw Error('nombre de fragments invalide');
const geology=new GeologyState({size:2,cellMeters:4,bedrockTop:[100,99,98,97]});
const hydrology=new HydrologyState({geology});
const erosion=new ErosionState({geology,hydrologyState:hydrology});
const sediment=erosion.sediment;
const sedimentation=new SedimentationState({erosionState:erosion});
const gold=new GoldCycleState({geology,erosionState:erosion,sedimentationState:sedimentation});
erosion.erodePeriod({period:0,baseDepth:0});
const event=geology.events.add({type:EVENT_TYPE.EROSION,period:0,cell:0});
// Explicit input ledger for scaling this checkpoint observation; no geology
// generation benchmark or claim of a natural simulation trajectory.
for(let i=0;i<count;i++)sediment.push({eventId:event.id,period:0,cell:0,
  origin:MATERIAL.SEDIMENT,process:PROCESS.CHANNEL,litho:LITHO.GRAVEL,
  grainClass:GRAIN_CLASS.GRAVEL,mechanism:EROSION_MECHANISM.VERTICAL,
  bulkVolume:0.001,solidVolume:0.001,mass:2.65,goldFine:0,goldCoarse:0});
const c=createCheckpointContext({geology,hydrology,erosion,sediment,sedimentation,gold},
  {phase:'afterM3',period:0});
if(ingested){advanceCheckpoint(c);advanceCheckpoint(c);}
global.gc?.();const before=process.memoryUsage(),peakBefore=process.resourceUsage().maxRSS*1024;
let start=performance.now();const captured=captureCheckpoint(c);const captureMs=performance.now()-start;
const afterCapture=process.memoryUsage(),capturePeak=process.resourceUsage().maxRSS*1024;
start=performance.now();const bytes=await serializeCheckpoint(captured);const serializeMs=performance.now()-start;
start=performance.now();const restored=await restoreCheckpoint(bytes);const restoreMs=performance.now()-start;
console.log(JSON.stringify({fragments:count,packets:sedimentation.transport.length,
  checkpointBytes:bytes.byteLength,captureMs,serializeMs,restoreMs,
  rssBeforeCapture:before.rss,processPeakBeforeCapture:peakBefore,processPeakAtCaptureEnd:capturePeak,
  heapGrowthCapture:afterCapture.heapUsed-before.heapUsed,
  totalProcessPeakRss:process.resourceUsage().maxRSS*1024,
  restoredPackets:restored.state.sedimentation.transport.length}));
