import type { ChipName, DecisionProjection, FplPosition, LineupPlan } from "./types.js";
import { scoreScenario, type PlayerOutcome } from "./scenario-scoring.js";

/** Risk estimates are research-only until a joint distribution and cohort have a reviewed release receipt. */
export interface EvaluatedPlanWeek { lineup:LineupPlan; chip:ChipName|null; pointsHit:number; }
export interface PairedOutcomeWeek { gameweek:number; players:Readonly<Record<number,PlayerOutcome>>; cohortMeanNetPoints?:number; targetCutlineGrowth?:number; }
export interface PairedOutcomePath { probability:number; weeks:readonly PairedOutcomeWeek[]; }
export interface RankCohortEvidence { source:string; season:string; firstGameweek:number; lastGameweek:number; rankRange:readonly [number,number]; sampleSize:number; observedBeforeDeadline:string; targetRank?:number; pointsGapToTarget?:number; }
export interface PairedRiskResult {
  scope:"research_only"; calibrated:false; scenarioCount:number;
  expectedNetGain:number; expectedDiscountedGain:number; interval80:readonly [number,number];
  probabilityBeatsRoll:number; probabilityTiesRoll:number; probabilityLosesToRoll:number;
  rank: null | {cohort:RankCohortEvidence; probabilityExceedsCohortNextGW:number|null; probabilityReachesTargetByHorizon:number|null};
  rankUnavailableReason:string|null;
}
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
function quantile(rows:readonly {value:number;probability:number}[],q:number):number {let acc=0;for(const r of [...rows].sort((a,b)=>a.value-b.value)){acc+=r.probability;if(acc>=q-1e-12)return r.value;}return Math.max(...rows.map(r=>r.value));}

/** Compare two locked plans using EXACTLY the same complete, joint outcome paths.
 * Hits, captaincy and legal substitutions are evaluated once in each plan. No Gaussian
 * assumption, ownership weighting, independent resampling or invented rank cohort. */
export function evaluatePairedRisk(input:{action:readonly EvaluatedPlanWeek[];roll:readonly EvaluatedPlanWeek[];positions:Readonly<Record<number,FplPosition>>;paths:readonly PairedOutcomePath[];canonicalMeans:readonly DecisionProjection[];discount?:number;rankCohort?:RankCohortEvidence;decisionDeadline?:string}):PairedRiskResult {
  const {action,roll,positions,paths,canonicalMeans}=input;const discount=input.discount??1;
  const weeks=action.map(p=>p.lineup.gameweek);const n=weeks.length;
  if(!n||roll.length!==n||weeks.some((w,i)=>!Number.isInteger(w)||w<1||w>38||(i>0&&w!==weeks[i-1]!+1)||roll[i]!.lineup.gameweek!==w))throw new Error("Mismatched plan gameweeks");
  if(!finite(discount)||discount<=0||discount>1||!paths.length||paths.some(p=>!finite(p.probability)||p.probability<0||p.probability>1||p.weeks.length!==n||p.weeks.some((w,i)=>w.gameweek!==weeks[i]))||Math.abs(paths.reduce((s,p)=>s+p.probability,0)-1)>1e-8)throw new Error("Invalid paired scenario weights or dates");
  for(const plan of [action,roll])for(const row of plan){if(!Number.isInteger(row.pointsHit)||row.pointsHit<0||row.pointsHit%4!==0||((row.chip==="wildcard"||row.chip==="free_hit")&&row.pointsHit!==0))throw new Error("Invalid hit accounting");}
  if(roll.some(p=>p.pointsHit!==0))throw new Error("Roll baseline cannot take hits");
  const means=new Map(canonicalMeans.map(p=>[p.playerId,p]));if(means.size!==canonicalMeans.length)throw new Error("Duplicate canonical player projection");
  for(let i=0;i<n;i++){
    const ids=new Set([...action[i]!.lineup.starters,...action[i]!.lineup.bench,...roll[i]!.lineup.starters,...roll[i]!.lineup.bench]);
    for(const id of ids){const all=means.get(id)?.gameweeks.filter(w=>w.gameweek===weeks[i]);if(all?.length!==1||!finite(all[0]!.expectedPoints))throw new Error(`Missing canonical points for ${id}`);const expected=paths.reduce((sum,p)=>{const x=p.weeks[i]!.players[id];if(!x||!finite(x.points))throw new Error(`Missing paired player ${id}`);return sum+p.probability*x.points;},0);if(Math.abs(expected-all[0]!.expectedPoints)>1e-6)throw new Error(`Scenario mean differs from canonical xPts for ${id}`);}
  }
  const score=(p:EvaluatedPlanWeek,w:PairedOutcomeWeek)=>scoreScenario(p.lineup,positions,w.players,p.chip).total-p.pointsHit;
  const deltas=paths.map(path=>{const a=action.map((p,i)=>score(p,path.weeks[i]!)),b=roll.map((p,i)=>score(p,path.weeks[i]!));const delta=a.map((v,i)=>v-b[i]!);return {path,a,value:delta.reduce((s,v)=>s+v,0),discounted:delta.reduce((s,v,i)=>s+v*discount**i,0),probability:path.probability};});
  let rank:PairedRiskResult["rank"]=null;let rankUnavailableReason:string|null="No independently identified rank-cohort outcome paths; global ownership is not EO";
  if(input.rankCohort){const c=input.rankCohort;const valid=!!c.source&&/^\d{4}[-/]\d{2}$/.test(c.season)&&c.firstGameweek===weeks[0]&&c.lastGameweek===weeks[n-1]&&c.rankRange.length===2&&c.rankRange.every(x=>Number.isInteger(x)&&x>0)&&c.rankRange[0]<=c.rankRange[1]&&Number.isInteger(c.sampleSize)&&c.sampleSize>0&&finite(Date.parse(c.observedBeforeDeadline))&&input.decisionDeadline!==undefined&&finite(Date.parse(input.decisionDeadline))&&Date.parse(c.observedBeforeDeadline)<Date.parse(input.decisionDeadline);
    if(!valid)throw new Error("Invalid or post-deadline cohort identity");
    const cohortValid=paths.every(p=>finite(p.weeks[0]!.cohortMeanNetPoints));
    const targetValid=c.targetRank!==undefined&&Number.isInteger(c.targetRank)&&c.targetRank>=c.rankRange[0]&&c.targetRank<=c.rankRange[1]&&finite(c.pointsGapToTarget)&&c.pointsGapToTarget>=0&&paths.every(p=>p.weeks.every(w=>finite(w.targetCutlineGrowth)));
    rank={cohort:c,probabilityExceedsCohortNextGW:cohortValid?deltas.reduce((s,d)=>s+d.probability*Number(d.a[0]!>d.path.weeks[0]!.cohortMeanNetPoints!),0):null,
      probabilityReachesTargetByHorizon:targetValid?deltas.reduce((s,d)=>s+d.probability*Number(d.a.reduce((x,y)=>x+y,0)>=c.pointsGapToTarget!+d.path.weeks.reduce((x,y)=>x+y.targetCutlineGrowth!,0)),0):null};
    rankUnavailableReason=cohortValid&&targetValid?null:"Missing paired cohort scores, verified target cohort, or cutline growth; unsupported rank metric withheld";
  }
  return {scope:"research_only",calibrated:false,scenarioCount:paths.length,expectedNetGain:deltas.reduce((s,d)=>s+d.probability*d.value,0),expectedDiscountedGain:deltas.reduce((s,d)=>s+d.probability*d.discounted,0),interval80:[quantile(deltas,.1),quantile(deltas,.9)],probabilityBeatsRoll:deltas.reduce((s,d)=>s+d.probability*Number(d.value>1e-9),0),probabilityTiesRoll:deltas.reduce((s,d)=>s+d.probability*Number(Math.abs(d.value)<=1e-9),0),probabilityLosesToRoll:deltas.reduce((s,d)=>s+d.probability*Number(d.value< -1e-9),0),rank,rankUnavailableReason};
}
