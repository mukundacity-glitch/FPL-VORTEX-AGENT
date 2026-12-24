// Offline demonstration on real historical canonical V6 projections. Not the user's real squad.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { gunzipSync } from 'node:zlib';
import { scoreScenario } from '../../dist/fpl/scenario-scoring.js';
import { readResearchEdition, requireCanonicalProductionPolicy } from '../../dist/fpl/canonical-admission.js';
import { TransferOptimizer } from '../../dist/fpl/transfer-optimizer.js';
import { LineupOptimizer } from '../../dist/fpl/lineup-optimizer.js';
const raw=readFileSync(process.argv[2]);const digest=process.argv[3];const edition=readResearchEdition(raw,digest,'441af34f959830d9317bbeaf5141b14411fed2eb');
const policy=JSON.parse(readFileSync(process.argv[4],'utf8'));let productionBlocked=false;try{requireCanonicalProductionPolicy(policy);}catch{productionBlocked=true;}if(!productionBlocked)throw Error('Expected research-only hub policy');
const {snapshot,projections}=edition;const scores=new Map(projections.map(p=>[p.playerId,p.gameweeks.reduce((s,g)=>s+g.expectedPoints,0)]));
const clubs=new Map();const selected=[];let cost=0;const quota=[[1,2],[2,5],[3,5],[4,3]];
// Test state only. Simulated purchase/sale prices equal archived market price, not private manager data.
for(const [pos,n] of quota){const pool=snapshot.players.filter(p=>p.position===pos).sort((a,b)=>(scores.get(b.id)/b.price)-(scores.get(a.id)/a.price)||a.id-b.id);for(const p of pool){if(selected.filter(x=>x.position===pos).length===n)break;if((clubs.get(p.teamId)??0)>=3||p.price>8||cost+p.price>100)continue;selected.push(p);clubs.set(p.teamId,(clubs.get(p.teamId)??0)+1);cost+=p.price;}}
if(selected.length!==15||cost>100)throw Error('No legal benchmark squad');
const empty={wildcard:0,free_hit:0,triple_captain:0,bench_boost:0};const squad={playerIds:selected.map(p=>p.id),bank:Math.round((100-cost)*10)/10,freeTransfers:1,chips:{firstHalf:empty,secondHalf:empty},sellingPrices:Object.fromEntries(selected.map(p=>[p.id,p.price]))};
const solver=new TransferOptimizer(undefined,{maxPlans:5,candidatePool:8,maxCombinedEvaluations:4000});const t=performance.now();const plans=solver.optimize(snapshot,squad,projections,2);const elapsedMs=performance.now()-t;
const lineup=new LineupOptimizer();const weights=Array.from({length:5},(_,i)=>.9**i);const value=ids=>weights.reduce((s,w,i)=>s+w*lineup.optimize(snapshot,ids,projections,16+i).expectedPoints,0);
const baseline=value(squad.playerIds);if(!plans.every(p=>Math.abs(p.expectedGain-(value(p.resultingPlayerIds)-baseline-p.pointsHit))<1e-8&&p.resultingBank>=0))throw Error('Gain or bank mismatch');
const actualRaw=readFileSync(process.argv[5]);const actualHash=createHash('sha256').update(actualRaw).digest('hex');if(actualHash!=='174ba6017de5b4ced9302c0cbc97baaf8b9538d7199bd2767ef3ee33a971c2bc')throw Error('Wrong settled holdout archive');const actual=JSON.parse(gunzipSync(actualRaw));if(!actual.bootstrap.events.find(e=>e.id===16)?.data_checked)throw Error('Unsettled');const positions=Object.fromEntries(snapshot.players.map(p=>[p.id,p.position]));const outcomes=Object.fromEntries(actual.live['16'].elements.map(p=>[p.id,{appeared:p.stats.minutes>0||p.explain.some(e=>e.stats.some(s=>['yellow_cards','red_cards'].includes(s.identifier)&&s.value>0)),playedMinutes:p.stats.minutes>0,points:p.stats.total_points}]));const realized=p=>scoreScenario(lineup.optimize(snapshot,p.resultingPlayerIds,projections,16),positions,outcomes).total-p.pointsHit;const roll=plans.find(p=>!p.moves.length);const actualHoldout={gameweek:16,rollPoints:realized(roll),challengerPoints:realized(plans[0]),sourceSha256:actualHash,scope:'one constructed-squad settled week; not historical manager backtest'};
console.log(JSON.stringify({actualHoldout,scope:'historical research, constructed test squad, not live recommendation',edition_sha256:digest,engineCommit:edition.engineCommit,players:snapshot.players.length,gameweeks:[16,17,18,19,20],marketPriceAssumption:'all owned tested selling prices equal archived market, NOT actual historical manager prices',startingSquad:squad.playerIds,startingBank:squad.bank,baselineDiscountedXIPlusCaptain:baseline,best:plans[0],roll:plans.find(p=>!p.moves.length),verifiedPlans:plans.length,search:solver.lastSearch,runtimeMs:elapsedMs,productionBlocked},null,2));
