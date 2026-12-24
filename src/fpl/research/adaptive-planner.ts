import type { ChipInventory, ChipName, DecisionProjection, DecisionSnapshot, FplSeasonRules, LineupPlan, SquadState, TransferMove } from "./types.js";
import { FPL_RULES_2026_27, chipRemaining } from "../rules.js";
import { TransferOptimizer } from "./transfer-optimizer.js";
import { LineupOptimizer } from "./lineup-optimizer.js";
import { optimizeScenarioLineup, type ScoreScenario } from "./scenario-scoring.js";

export interface PlannerState extends SquadState { purchasePrices?:Readonly<Record<number,number>>; lastFreeHitGameweek?:number|null; }
export interface ForecastNode { gameweek:number; snapshot:DecisionSnapshot; projections:readonly DecisionProjection[]; scenarios?:readonly ScoreScenario[];
  /** Explicit candidate complete squads for each unlimited-transfer chip. Never guessed when absent. */
  wildcardSquads?:readonly (readonly number[])[]; freeHitSquads?:readonly (readonly number[])[];
  children?:readonly {probability:number;node:ForecastNode}[]; }
export interface AdaptiveOptions { maxTransfers?:number; candidatePlans?:number; discount?:number; transferDepth?:number; maxStates?:number; scenarioLineups?:number; }
export interface DecisionAction { kind:"roll"|"transfer"|"wildcard"|"free_hit"|"bench_boost"|"triple_captain"; chip:ChipName|null; moves:TransferMove[]; lineup:LineupPlan; pointsHit:number; weekNet:number; resultingBank:number; nextFreeTransfers:number; }
export interface DecisionBranch { probability:number; decision:DecisionEvaluation; }
export interface DecisionEvaluation { action:DecisionAction; value:number; futureValue:number; children:DecisionBranch[]; }
export interface AdaptiveResult { scope:"research_only"; recommendationVerified:false; best:DecisionEvaluation; roll:DecisionEvaluation; alternatives:DecisionEvaluation[]; netAdvantageVsRoll:number; nextFreeTransferOptionValue:number|null; statesEvaluated:number; boundedSearch:true; missingScenarioGameweeks:number[]; withheld:string[]; }
export function nextFreeTransfers(current:number,moves:number,chip:ChipName|null,rules=FPL_RULES_2026_27):number {if(!Number.isInteger(current)||current<0||current>rules.maxRolledFreeTransfers||!Number.isInteger(moves)||moves<0)throw new Error("Invalid transfer count");return chip==="wildcard"||chip==="free_hit"?current:Math.min(rules.maxRolledFreeTransfers,Math.max(0,current-moves)+1);}
function exactTenths(x:number|undefined):number|undefined {return x!==undefined&&Number.isFinite(x)&&x>=0&&Math.abs(x*10-Math.round(x*10))<1e-7?Math.round(x*10):undefined;}
export function sellingPrice(purchase:number,current:number):number {const a=exactTenths(purchase),b=exactTenths(current);if(a===undefined||b===undefined)throw new Error("Invalid purchase/current price");return (b<=a?b:a+Math.floor((b-a)/2))/10;}
function consume(chips:ChipInventory,chip:ChipName|null,w:number,rules:FplSeasonRules):ChipInventory {if(chip===null)return chips;const half=w<=rules.firstHalfLastGameweek?"firstHalf":"secondHalf";const n=chips[half][chip];if(!Number.isInteger(n)||n<=0||n>rules.chipsPerHalf[chip])throw new Error("Unavailable chip");return {...chips,[half]:{...chips[half],[chip]:n-1}};}

/** Branch-and-search research engine: decisions made before outcome; future observable branches
 * adapt after revelation. FT value emerges from legal state transitions, never a fixed deduction.
 * Candidate search is bounded, not a proof of global MILP optimality. Does not generate probabilities.
 */
export class AdaptivePlanner {
  public constructor(private readonly rules:FplSeasonRules=FPL_RULES_2026_27){}
  public solve(root:ForecastNode,initial:PlannerState,opts:AdaptiveOptions={}):AdaptiveResult {
    const max=opts.maxTransfers??2,limit=opts.candidatePlans??5,discount=opts.discount??0.9,depth=opts.transferDepth??5,maxStates=opts.maxStates??1000;
    if(!Number.isInteger(max)||max<0||max>3||!Number.isInteger(limit)||limit<1||!Number.isFinite(discount)||discount<=0||discount>1||!Number.isInteger(depth)||depth<0||!Number.isInteger(maxStates)||maxStates<1)throw new Error("Invalid adaptive settings");
    const nodeIds=new Map<ForecastNode,number>(); const missing=new Set<number>(), withheld=new Set<string>();
    const visit=(n:ForecastNode,ancestors:Set<ForecastNode>)=>{if(ancestors.has(n))throw new Error("Cyclic forecast tree");if(!Number.isInteger(n.gameweek)||n.gameweek<2||n.gameweek>38)throw new Error("Unsupported gameweek");if(nodeIds.has(n))return;nodeIds.set(n,nodeIds.size);if(!n.scenarios)missing.add(n.gameweek);const c=n.children??[];if(c.length&&(c.some(x=>x.node.gameweek!==n.gameweek+1||!Number.isFinite(x.probability)||x.probability<0||x.probability>1)||Math.abs(c.reduce((sum,x)=>sum+x.probability,0)-1)>1e-8))throw new Error("Invalid branch probabilities or gameweek sequence");const next=new Set(ancestors).add(n);for(const x of c)visit(x.node,next);};visit(root,new Set());
    const memo=new Map<string,DecisionEvaluation[]>();let states=0;
    const key=(n:ForecastNode,s:PlannerState,left:number)=>JSON.stringify([nodeIds.get(n),left,[...s.playerIds].sort((a,b)=>a-b),s.bank,s.freeTransfers,s.chips,s.lastFreeHitGameweek??"unknown",Object.entries(s.sellingPrices??{}).sort(),Object.entries(s.purchasePrices??{}).sort()]);
    const reprice=(s:PlannerState,old:ForecastNode,next:ForecastNode):PlannerState=>{const prices:Record<number,number>={};for(const id of s.playerIds){const a=old.snapshot.players.find(p=>p.id===id),b=next.snapshot.players.find(p=>p.id===id);if(!a||!b)throw new Error("Owned player missing in future node");const buy=s.purchasePrices?.[id],sale=s.sellingPrices?.[id];if(buy!==undefined)prices[id]=sellingPrice(buy,b.price);else if(a.price===b.price&&sale!==undefined)prices[id]=sale;}return {...s,sellingPrices:prices};};
    const compute=(node:ForecastNode,state:PlannerState,left:number):DecisionEvaluation[]=>{
      const mk=key(node,state,left), cached=memo.get(mk);if(cached)return cached;if(++states>maxStates)throw new Error("Adaptive state limit exceeded; reduce horizon/branching or widen budget explicitly");
      for(const half of [state.chips.firstHalf,state.chips.secondHalf])for(const name of ["wildcard","free_hit","bench_boost","triple_captain"] as const)if(!Number.isInteger(half[name])||half[name]<0||half[name]>this.rules.chipsPerHalf[name])throw new Error("Invalid chip inventory");
      const map=new Map(node.snapshot.players.map(p=>[p.id,p]));const owned=new Set(state.playerIds);const positions=Object.fromEntries(node.snapshot.players.map(p=>[p.id,p.position]));
      const opt=new TransferOptimizer(this.rules,{maxPlans:limit,horizonDecay:discount});const candidates=opt.optimize(node.snapshot,state,node.projections,left>0?max:0);
      if(opt.lastSearch?.unverifiedSaleIds.length)withheld.add("Exact selling prices missing for some players");
      const deterministic=new LineupOptimizer().prepare(node.snapshot,node.projections,node.gameweek);
      if(node.scenarios){
        const means=new Map(node.projections.map(p=>[p.playerId,p.gameweeks.find(g=>g.gameweek===node.gameweek)?.expectedPoints]));
        if(!node.scenarios.length||node.scenarios.some(s=>!Number.isFinite(s.probability)||s.probability<0||s.probability>1)||Math.abs(node.scenarios.reduce((sum,s)=>sum+s.probability,0)-1)>1e-8)throw new Error("Invalid outcome probabilities");
        for(const p of node.snapshot.players){const declared=means.get(p.id);if(declared===undefined)continue;const modeled=node.scenarios.reduce((sum,s)=>{const x=s.players[p.id];if(!x||!Number.isFinite(x.points))throw new Error("Incomplete joint forecast outcome");return sum+s.probability*x.points;},0);if(Math.abs(modeled-declared)>1e-6)throw new Error(`Joint scenario mean differs from canonical xPts for ${p.id}`);}
      }
      const scoring=(ids:readonly number[],chip:ChipName|null)=>{
        if(node.scenarios)return optimizeScenarioLineup(ids,positions,node.gameweek,node.scenarios,chip,opts.scenarioLineups??8).lineup;
        const line=deterministic(ids);if(chip==="bench_boost"||chip==="triple_captain"){
          // Without joint appearance evidence, a chip EV is not a gameweek scoring guarantee.
          const value=(id:number)=>node.projections.find(p=>p.playerId===id)?.gameweeks.find(g=>g.gameweek===node.gameweek)?.expectedPoints;
          const extras=(chip==="bench_boost"?line.bench:[line.captainId]).map(value);if(extras.some(x=>x===undefined||!Number.isFinite(x)))throw new Error("Incomplete chip projection");return {...line,expectedPoints:line.expectedPoints+extras.reduce<number>((sum,x)=>sum+x!,0)};
        }return line;
      };
      type Candidate={ids:number[];bank:number;moves:TransferMove[];hit:number;chip:ChipName|null};const actions:Candidate[]=[];
      const available=(name:ChipName)=>chipRemaining(state.chips,name,node.gameweek,this.rules)>0;
      for(const p of candidates){const base={ids:p.resultingPlayerIds,bank:p.resultingBank,moves:p.moves,hit:p.pointsHit};actions.push({...base,chip:null});for(const name of ["bench_boost","triple_captain"] as const)if(available(name))actions.push({...base,chip:name});}
      const addUnlimited=(name:"wildcard"|"free_hit",sets:readonly (readonly number[])[]|undefined)=>{
        if(!available(name)||left<=0)return;
        if(name==="free_hit"&&node.gameweek===this.rules.firstHalfLastGameweek+1&&this.rules.freeHitGw19Gw20Restriction&&(state.lastFreeHitGameweek===this.rules.firstHalfLastGameweek||(state.lastFreeHitGameweek===undefined&&state.chips.firstHalf.free_hit===0))){withheld.add("GW20 Free Hit unavailable or previous Free Hit gameweek unverified");return;}
        if(!sets?.length){withheld.add(`${name} replacement squad candidates not supplied`);return;}
        for(const ids of sets){if(ids.length!==15||new Set(ids).size!==15||ids.some(id=>!map.has(id)))continue;const counts=new Map<number,number>();for(const id of ids){const club=map.get(id)!.teamId;counts.set(club,(counts.get(club)??0)+1);}if([...counts.values()].some(c=>c>this.rules.maxPlayersPerClub)||[1,2,3,4].map(pos=>ids.filter(id=>positions[id]===pos).length).join(",")!=="2,5,5,3")continue;
          const set=new Set(ids),outs=state.playerIds.filter(id=>!set.has(id)),ins=ids.filter(id=>!owned.has(id));const sales=outs.map(id=>exactTenths(state.sellingPrices?.[id])),buys=ins.map(id=>exactTenths(map.get(id)!.price));if(sales.some(x=>x===undefined)||buys.some(x=>x===undefined))continue;const bank=exactTenths(state.bank)!+sales.reduce<number>((s,x)=>s+x!,0)-buys.reduce<number>((s,x)=>s+x!,0);if(bank<0)continue;
          const moves:TransferMove[]=[];for(const pos of [1,2,3,4]){const a=outs.filter(id=>positions[id]===pos),b=ins.filter(id=>positions[id]===pos);a.forEach((id,i)=>moves.push({outPlayerId:id,inPlayerId:b[i]!}));}actions.push({ids:[...ids],bank:bank/10,moves,hit:0,chip:name});
        }
      };
      addUnlimited("wildcard",node.wildcardSquads);addUnlimited("free_hit",node.freeHitSquads);
      const result:DecisionEvaluation[]=[];
      for(const a of actions){const line=scoring(a.ids,a.chip);const nextFT=nextFreeTransfers(state.freeTransfers,a.moves.length,a.chip,this.rules);const weekNet=line.expectedPoints-a.hit;const kind=a.chip??(a.moves.length?"transfer":"roll");
        const action:DecisionAction={kind,chip:a.chip,moves:a.moves,lineup:line,pointsHit:a.hit,weekNet,resultingBank:a.bank,nextFreeTransfers:nextFT};
        const permanent=a.chip!=="free_hit";const nextIds=permanent?a.ids:state.playerIds;const sale:Record<number,number>={},buy:Record<number,number>={};for(const id of nextIds){if(permanent&&!owned.has(id)){sale[id]=map.get(id)!.price;buy[id]=map.get(id)!.price;}else{const s=state.sellingPrices?.[id],p=state.purchasePrices?.[id];if(s!==undefined)sale[id]=s;if(p!==undefined)buy[id]=p;}}
        const next:PlannerState={playerIds:nextIds,bank:permanent?a.bank:state.bank,freeTransfers:nextFT,chips:consume(state.chips,a.chip,node.gameweek,this.rules),sellingPrices:sale,purchasePrices:buy,...(a.chip==="free_hit"?{lastFreeHitGameweek:node.gameweek}:state.lastFreeHitGameweek!==undefined?{lastFreeHitGameweek:state.lastFreeHitGameweek}:{})};
        const children=(node.children??[]).filter(c=>c.probability>0).map(c=>({probability:c.probability,decision:compute(c.node,reprice(next,node,c.node),Math.max(0,left-1))[0]!}));const futureValue=children.reduce((s,c)=>s+c.probability*c.decision.value,0);result.push({action,value:weekNet+discount*futureValue,futureValue,children});
      }
      result.sort((a,b)=>b.value-a.value||a.action.moves.length-b.action.moves.length||Number(a.action.chip!==null)-Number(b.action.chip!==null));memo.set(mk,result);return result;
    };
    const alternatives=compute(root,initial,depth);const best=alternatives[0]!,roll=alternatives.find(x=>x.action.kind==="roll")!;if(!roll)throw new Error("Missing roll comparator");
    // Same state and forecast, one more FT; the continuation search accounts for its value once.
    const estimate=initial.freeTransfers<this.rules.maxRolledFreeTransfers?compute(root,{...initial,freeTransfers:initial.freeTransfers+1},depth)[0]!.value-best.value:0;
    if(estimate< -1e-8)withheld.add("FT option value not reliable: bounded search violated monotonicity");
    const value=estimate< -1e-8?null:Math.max(0,estimate);
    return {scope:"research_only",recommendationVerified:false,best,roll,alternatives,netAdvantageVsRoll:best.value-roll.value,nextFreeTransferOptionValue:value,statesEvaluated:states,boundedSearch:true,missingScenarioGameweeks:[...missing].sort((a,b)=>a-b),withheld:[...withheld]};
  }
}
