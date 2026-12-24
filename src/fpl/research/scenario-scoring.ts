import type { ChipName, FplPosition, LineupPlan } from "./types.js";

export interface PlayerOutcome { appeared: boolean; playedMinutes: boolean; points: number; }
/** Joint outcomes supplied by a validated model or explicit research scenario, not inferred from xMins. */
export interface ScoreScenario { probability: number; players: Readonly<Record<number,PlayerOutcome>>; }
export interface ScenarioScore { total:number; base:number; autosubs:number; captainExtra:number; countedIds:number[]; captainId:number|null; }
const legalFormation=(p:readonly FplPosition[])=>{const count=(n:number)=>p.filter(x=>x===n).length;return p.length===11&&count(1)===1&&count(2)>=3&&count(2)<=5&&count(3)>=2&&count(3)<=5&&count(4)>=1&&count(4)<=3;};

/** Settle a fixed, pre-deadline lineup against one joint gameweek outcome. */
export function scoreScenario(lineup:LineupPlan,positions:Readonly<Record<number,FplPosition>>,outcome:Readonly<Record<number,PlayerOutcome>>,chip:ChipName|null=null):ScenarioScore {
  const ids=[...lineup.starters,...lineup.bench]; const pos=(id:number)=>positions[id]!;
  if(ids.length!==15||new Set(ids).size!==15||lineup.starters.length!==11||lineup.bench.length!==4||lineup.captainId===lineup.viceCaptainId||!lineup.starters.includes(lineup.captainId)||!lineup.starters.includes(lineup.viceCaptainId)||ids.some(id=>![1,2,3,4].includes(pos(id)))||!legalFormation(lineup.starters.map(pos))||pos(lineup.bench[0]!)!==1||lineup.bench.slice(1).some(id=>pos(id)===1))throw new Error("Illegal lineup or bench order");
  const q=[1,2,3,4].map(p=>ids.filter(id=>pos(id)===p).length);if(q.join(",")!=="2,5,5,3")throw new Error("Illegal squad quota");
  for(const id of ids){const row=outcome[id];if(!row||typeof row.appeared!=="boolean"||typeof row.playedMinutes!=="boolean"||(row.playedMinutes&&!row.appeared)||!Number.isFinite(row.points)||(!row.appeared&&row.points!==0))throw new Error(`Invalid outcome for player ${id}`);}
  const played=(id:number)=>outcome[id]!.appeared, pts=(id:number)=>outcome[id]!.points;
  const counted=lineup.starters.filter(played); let autosubs=0;
  if(chip==="bench_boost"){for(const id of lineup.bench)if(played(id)){counted.push(id);autosubs+=pts(id);}}
  else {
    const startingGk=lineup.starters.find(id=>pos(id)===1)!;const reserve=lineup.bench[0]!;
    if(!played(startingGk)&&played(reserve)){counted.push(reserve);autosubs+=pts(reserve);}
    const missing=lineup.starters.map((id,i)=>({id,i})).filter(x=>pos(x.id)!==1&&!played(x.id)).map(x=>x.i);
    const bench=lineup.bench.slice(1).filter(played);
    // Priority order with legal nominal formation: search the <=3 available outfield subs and
    // distinct missing slots. Maximize number used, then prefer earlier bench positions.
    let best:{chosen:number[];priority:number}={chosen:[],priority:0};
    const walk=(b:number,nominal:number[],remaining:number[],chosen:number[],priority:number)=>{
      if(b===bench.length){if(!legalFormation(nominal.map(pos)))return;if(chosen.length>best.chosen.length||(chosen.length===best.chosen.length&&priority>best.priority))best={chosen:[...chosen],priority};return;}
      walk(b+1,nominal,remaining,chosen,priority);
      for(const slot of remaining){const next=[...nominal];next[slot]=bench[b]!;walk(b+1,next,remaining.filter(x=>x!==slot),[...chosen,bench[b]!],priority+2**(bench.length-b));}
    };
    walk(0,[...lineup.starters],missing,[],0);
    for(const id of best.chosen){counted.push(id);autosubs+=pts(id);}
  }
  const base=lineup.starters.reduce((sum,id)=>sum+pts(id),0);
  const captain=outcome[lineup.captainId]!.playedMinutes?lineup.captainId:outcome[lineup.viceCaptainId]!.playedMinutes?lineup.viceCaptainId:null;
  const captainExtra=captain===null?0:pts(captain)*(chip==="triple_captain"?2:1);
  return {total:base+autosubs+captainExtra,base,autosubs,captainExtra,countedIds:counted,captainId:captain};
}

/** Probability-weighted exact EV over explicitly supplied joint scenarios. No independent-player assumption. */
export function expectedScenarioScore(lineup:LineupPlan,positions:Readonly<Record<number,FplPosition>>,scenarios:readonly ScoreScenario[],chip:ChipName|null=null):Omit<ScenarioScore,"countedIds"|"captainId"> {
  if(!scenarios.length||scenarios.some(s=>!Number.isFinite(s.probability)||s.probability<0||s.probability>1)||Math.abs(scenarios.reduce((a,s)=>a+s.probability,0)-1)>1e-8)throw new Error("Unnormalized joint scenarios");
  return scenarios.reduce((sum,s)=>{const x=scoreScenario(lineup,positions,s.players,chip);return {total:sum.total+x.total*s.probability,base:sum.base+x.base*s.probability,autosubs:sum.autosubs+x.autosubs*s.probability,captainExtra:sum.captainExtra+x.captainExtra*s.probability};},{total:0,base:0,autosubs:0,captainExtra:0});
}

export interface ScenarioLineupResult { lineup:LineupPlan; evaluatedLineups:number; candidateLineups:number; exhaustive:boolean; }
function combinations<T>(xs:readonly T[],n:number):T[][] {if(n===0)return [[]];const out:T[][]=[];for(let i=0;i<=xs.length-n;i++)for(const rest of combinations(xs.slice(i+1),n-1))out.push([xs[i]!,...rest]);return out;}
function permutations<T>(xs:readonly T[]):T[][] {if(!xs.length)return [[]];return xs.flatMap((x,i)=>permutations(xs.filter((_,j)=>i!==j)).map(r=>[x,...r]));}
/** Evaluate fixed pre-deadline lineups, not the clairvoyant best lineup in each outcome.
 * All legal XIs are generated; optional shortlist by unconditional XI+c mean is disclosed.
 * Within each shortlisted XI all six bench orders and all ordered captain/vice pairs are evaluated. */
export function optimizeScenarioLineup(ids:readonly number[],positions:Readonly<Record<number,FplPosition>>,gameweek:number,scenarios:readonly ScoreScenario[],chip:ChipName|null=null,maxLineups=12):ScenarioLineupResult {
  if(!Number.isInteger(maxLineups)||maxLineups<1||!scenarios.length||scenarios.some(s=>!Number.isFinite(s.probability)||s.probability<0||s.probability>1)||Math.abs(scenarios.reduce((a,s)=>a+s.probability,0)-1)>1e-8)throw new Error("Invalid scenario search settings");
  if(ids.length!==15||new Set(ids).size!==15)throw new Error("Invalid squad");
  const groups=[1,2,3,4].map(p=>ids.filter(id=>positions[id]===p));if(groups.map(x=>x.length).join(",")!=="2,5,5,3")throw new Error("Invalid squad quotas");
  const means=new Map(ids.map(id=>[id,scenarios.reduce((sum,s)=>{const p=s.players[id];if(!p||!Number.isFinite(p.points)||typeof p.playedMinutes!=="boolean"||typeof p.appeared!=="boolean"||(p.playedMinutes&&!p.appeared)||(!p.appeared&&p.points!==0))throw new Error("Missing/invalid scenario outcome");return sum+s.probability*p.points;},0)]));
  const xi:number[][]=[];
  for(const g of groups[0]!)for(let d=3;d<=5;d++)for(let m=2;m<=5;m++){const f=10-d-m;if(f<1||f>3)continue;for(const ds of combinations(groups[1]!,d))for(const ms of combinations(groups[2]!,m))for(const fs of combinations(groups[3]!,f))xi.push([g,...ds,...ms,...fs]);}
  const meanScore=(a:number[])=>a.reduce((sum,id)=>sum+means.get(id)!,0)+Math.max(...a.map(id=>means.get(id)!));
  xi.sort((a,b)=>meanScore(b)-meanScore(a)||a.join(",").localeCompare(b.join(",")));
  // Pairwise expected captain contribution depends on joint no-minute events, not on bench order.
  const pair=new Map<string,number>();for(const c of ids)for(const v of ids)if(c!==v)pair.set(`${c},${v}`,scenarios.reduce((sum,s)=>{const x=s.players[c]!,y=s.players[v]!;return sum+s.probability*(x.playedMinutes?x.points:y.playedMinutes?y.points:0);},0));
  let best:LineupPlan|undefined; const selected=xi.slice(0,maxLineups);
  for(const starters of selected){let cap=starters[0]!,vice=starters[1]!,extra=-Infinity;for(const c of starters)for(const v of starters)if(c!==v){const e=pair.get(`${c},${v}`)!;if(e>extra){extra=e;cap=c;vice=v;}}
    const benchIds=ids.filter(id=>!starters.includes(id));const g=benchIds.find(id=>positions[id]===1)!;
    for(const order of permutations(benchIds.filter(id=>id!==g))){const line={gameweek,starters,bench:[g,...order],captainId:cap,viceCaptainId:vice,expectedPoints:0};const ev=expectedScenarioScore(line,positions,scenarios,chip).total;if(!best||ev>best.expectedPoints+1e-9)best={...line,expectedPoints:ev};}
  }
  if(!best)throw new Error("No valid scenario lineup");return {lineup:best,evaluatedLineups:selected.length,candidateLineups:xi.length,exhaustive:selected.length===xi.length};
}
