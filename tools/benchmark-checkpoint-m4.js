// Observation only; run each sample in a fresh Node process with --expose-gc.
import { performance } from 'node:perf_hooks';
import { GeologyState, HydrologyState, ErosionState, SedimentationState, GoldCycleState,
  PROCESS, LITHO, createCheckpointContext, advanceCheckpoint, captureCheckpoint,
  serializeCheckpoint, restoreCheckpoint } from '../src/v2/index.js';
const count=Number(process.argv[2]??100),ingested=process.argv[3]==='packets';
if(!Number.isInteger(count)||count<0)throw Error('nombre de fragments invalide');
// Physical M3 fixture: `count` GRAVEL strata are deposited then removed by one
// real erosion period. The ledger, budgets, events and erosion history all come
// from that operation; no event or ledger record is hand-written.
const geology=new GeologyState({size:2,cellMeters:4,bedrockTop:[1000,990,980,970]});
const thickness=2e-6,totalDepth=thickness*count;
for(let i=0;i<count;i++)geology.addDeposit(0,{period:0,process:PROCESS.CHANNEL,
  litho:LITHO.GRAVEL,thickness,porosity:0,goldFine:0,goldCoarse:0});
const hydrology=new HydrologyState({geology,boundary:'closed',channelThreshold:1});
const erosion=new ErosionState({geology,hydrologyState:hydrology,erosionOptions:{
  baseDepth:count?totalDepth*100:0,maxDepthPerPeriod:totalDepth,
  maxBedrockDepthPerPeriod:0,lateralFraction:0,referenceDischarge:16}});
const sediment=erosion.sediment;
const sedimentation=new SedimentationState({erosionState:erosion});
const gold=new GoldCycleState({geology,erosionState:erosion,sedimentationState:sedimentation});
erosion.erodePeriod({period:0});
if(sediment.length!==count)throw Error(`fixture M3: ${sediment.length} fragments produits au lieu de ${count}`);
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
