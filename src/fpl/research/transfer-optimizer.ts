import type { DecisionSnapshot, DecisionPlayer, FplSeasonRules, DecisionProjection, SquadState, TransferMove, TransferPlan } from "./types.js";
import { FPL_RULES_2026_27 } from "../rules.js";
import { LineupOptimizer } from "./lineup-optimizer.js";

export interface TransferOptimizerOptions { candidatePool?: number; maxPlans?: number; horizonDecay?: number; maxCombinedEvaluations?: number; /** Deprecated: no unsupported risk penalty is subtracted. */ riskWeight?: number; }
export interface TransferSearchReceipt { legalSingles: number; evaluatedCombinations: number; combinationSearchLimited: boolean; unverifiedSaleIds: number[]; method: "starting_xi_plus_captain"; }

function validSquad(players: readonly DecisionPlayer[], rules: FplSeasonRules): boolean {
  if (players.length !== rules.squadSize || new Set(players.map(p=>p.id)).size !== players.length) return false;
  const clubs = new Map<number, number>(); const positions = new Map<number, number>();
  for (const player of players) { clubs.set(player.teamId, (clubs.get(player.teamId) ?? 0) + 1); positions.set(player.position, (positions.get(player.position) ?? 0) + 1); }
  return [...clubs.values()].every(count=>count<=rules.maxPlayersPerClub) && positions.get(1)===2 && positions.get(2)===5 && positions.get(3)===5 && positions.get(4)===3;
}
function priceTenths(x: number | undefined): number | undefined {
  if (x===undefined || !Number.isFinite(x) || x<0 || Math.abs(x*10-Math.round(x*10))>1e-7) return undefined;
  return Math.round(x*10);
}
interface Candidate { move: TransferMove; cost: number; gain: number; club: number; }

/** Standalone immediate-action challenger. All singles examined; combined moves bounded.
 * No FT shadow price or risk probability is invented. A future-state planner consumes these actions. */
export class TransferOptimizer {
  private readonly candidatePool: number; private readonly maxPlans: number; private readonly decay: number; private readonly limit: number;
  public lastSearch: TransferSearchReceipt | null = null;
  public constructor(private readonly rules: FplSeasonRules = FPL_RULES_2026_27, options: TransferOptimizerOptions = {}) {
    this.candidatePool=options.candidatePool??12; this.maxPlans=options.maxPlans??10; this.decay=options.horizonDecay??0.9; this.limit=options.maxCombinedEvaluations??30_000;
    if(!Number.isInteger(this.candidatePool)||this.candidatePool<1||!Number.isInteger(this.maxPlans)||this.maxPlans<1||!Number.isInteger(this.limit)||this.limit<1||!Number.isFinite(this.decay)||this.decay<=0||this.decay>1) throw new Error("Invalid optimizer settings");
  }
  public optimize(snapshot: DecisionSnapshot, squad: SquadState, projections: readonly DecisionProjection[], maxTransfers = 2): TransferPlan[] {
    if(!Number.isInteger(maxTransfers)||maxTransfers<0||maxTransfers>3) throw new Error("Supported immediate transfer count: 0–3");
    const playerMap=new Map(snapshot.players.map(p=>[p.id,p])); const projMap=new Map(projections.map(p=>[p.playerId,p]));
    const original=squad.playerIds.map(id=>playerMap.get(id)).filter((p):p is DecisionPlayer=>p!==undefined);
    if(!validSquad(original,this.rules)||playerMap.size!==snapshot.players.length||projMap.size!==projections.length) throw new Error("Invalid or duplicate squad/projection identity");
    const bank=priceTenths(squad.bank); if(bank===undefined||!Number.isInteger(squad.freeTransfers)||squad.freeTransfers<0||squad.freeTransfers>this.rules.maxRolledFreeTransfers) throw new Error("Invalid bank or free transfers");
    const owned=new Set(squad.playerIds);const sale=new Map(original.map(p=>{
      const value=squad.sellingPrices?.[p.id],tenths=priceTenths(value),market=priceTenths(p.price);
      if(value!==undefined&&(tenths===undefined||tenths<=0||market===undefined||tenths>market))throw new Error(`Invalid selling price for player ${p.id}`);
      return [p.id,tenths] as const;
    }));
    const weeks=(projections[0]?.gameweeks??[]).map(p=>p.gameweek).sort((a,b)=>a-b);
    if(!weeks.length||new Set(weeks).size!==weeks.length) throw new Error("Missing or duplicate forecast gameweeks");
    const usable=(id:number)=>{const p=projMap.get(id); return p!==undefined&&p.gameweeks.length===weeks.length&&new Set(p.gameweeks.map(g=>g.gameweek)).size===weeks.length&&weeks.every(w=>p.gameweeks.some(g=>g.gameweek===w&&Number.isFinite(g.expectedPoints)));};
    if(!original.every(p=>usable(p.id))) throw new Error("Incomplete owned-player forecasts");
    const lineup=new LineupOptimizer(); const evaluators=weeks.map(w=>lineup.prepare(snapshot,projections,w));
    const squadValue=(ids:readonly number[])=>evaluators.reduce((sum,e,i)=>sum+e(ids).expectedPoints*this.decay**i,0);
    const baseline=squadValue(squad.playerIds);
    const roll:TransferPlan={moves:[],cost:0,pointsHit:0,expectedGain:0,riskAdjustedGain:0,resultingBank:squad.bank,resultingPlayerIds:[...squad.playerIds]};
    const receipt:TransferSearchReceipt={method:"starting_xi_plus_captain",legalSingles:0,evaluatedCombinations:0,combinationSearchLimited:false,unverifiedSaleIds:original.filter(p=>sale.get(p.id)===undefined).map(p=>p.id)};this.lastSearch=receipt;
    if(maxTransfers===0) return [roll];
    const rawScore=(id:number)=>weeks.reduce((sum,w,i)=>sum+projMap.get(id)!.gameweeks.find(p=>p.gameweek===w)!.expectedPoints*this.decay**i,0);
    const plans:TransferPlan[]=[]; const seen=new Set<string>();
    const consider=(candidates:readonly Candidate[])=>{
      const outs=new Set(candidates.map(c=>c.move.outPlayerId)), ins=new Set(candidates.map(c=>c.move.inPlayerId));
      if(outs.size!==candidates.length||ins.size!==candidates.length) return;
      const cost=candidates.reduce((sum,c)=>sum+c.cost,0); if(cost>bank) return;
      const ids=squad.playerIds.filter(id=>!outs.has(id)).concat([...ins]); const key=ids.slice().sort((a,b)=>a-b).join(","); if(seen.has(key)) return;
      const next=ids.map(id=>playerMap.get(id)!); if(!validSquad(next,this.rules)) return; seen.add(key);
      const hits=4*Math.max(0,candidates.length-squad.freeTransfers); const gain=squadValue(ids)-baseline-hits;
      plans.push({moves:candidates.map(c=>c.move),cost:cost/10,pointsHit:hits,expectedGain:gain,riskAdjustedGain:gain,resultingBank:(bank-cost)/10,resultingPlayerIds:ids});
      if(candidates.length===1) receipt.legalSingles++;
    };
    const groups:Candidate[][]=[];
    for(const out of original){const sp=sale.get(out.id);if(sp===undefined)continue;
      const all=snapshot.players.filter(p=>p.position===out.position&&!owned.has(p.id)&&usable(p.id)&&priceTenths(p.price)!==undefined&&p.price>0)
        .map(p=>({move:{outPlayerId:out.id,inPlayerId:p.id},cost:priceTenths(p.price)!-sp,gain:rawScore(p.id)-rawScore(out.id),club:p.teamId}));
      all.forEach(c=>consider([c]));
      if(maxTransfers>1){
        // Preserve strength AND budget enablers, by club. Exact small searches retain every candidate.
        const byGain=[...all].sort((a,b)=>b.gain-a.gain||a.cost-b.cost||a.move.inPlayerId-b.move.inPlayerId);
        const byCost=[...all].sort((a,b)=>a.cost-b.cost||b.gain-a.gain||a.move.inPlayerId-b.move.inPlayerId);
        const bestByClub=new Map<number,Candidate>();for(const c of byCost)if(!bestByClub.has(c.club))bestByClub.set(c.club,c);
        const shortlist=[...new Map([...byGain.slice(0,this.candidatePool),...byCost.slice(0,this.candidatePool),...bestByClub.values()].map(c=>[c.move.inPlayerId,c])).values()];
        if(shortlist.length<all.length)receipt.combinationSearchLimited=true;
        groups.push(shortlist.sort((a,b)=>b.gain-a.gain||a.cost-b.cost||a.move.inPlayerId-b.move.inPlayerId));
      }
    }
    // Final-state legality, not intermediate legality: a downgrade can finance an upgrade.
    // Share the bounded budget across outgoing-player combinations rather than exhausting it
    // on the first outgoing players. Interleave gain- and budget-ordered diagonals.
    for(let count=2;count<=maxTransfers;count++){
      const partitions:Candidate[][][]=[];
      const choose=(i:number,g:Candidate[][])=>{if(g.length===count){partitions.push(g);return;}for(let j=i;j<=groups.length-(count-g.length);j++)if(groups[j]!.length)choose(j+1,[...g,groups[j]!]);};choose(0,[]);
      const quota=Math.floor(this.limit/Math.max(1,maxTransfers-1));
      for(let pi=0;pi<partitions.length;pi++){
        const lists=partitions[pi]!;const allocation=Math.floor(quota/partitions.length)+(pi<quota%partitions.length?1:0);
        const costLists=lists.map(list=>[...list].sort((a,b)=>a.cost-b.cost||b.gain-a.gain||a.move.inPlayerId-b.move.inPlayerId));
        const maximum=lists.reduce((p,l)=>p*l.length,1);if(maximum>allocation)receipt.combinationSearchLimited=true;
        const keys=new Set<string>();const maxDiagonal=lists.reduce((sum,l)=>sum+l.length-1,0);
        const diagonal=(ls:Candidate[][],i:number,remaining:number,prefix:Candidate[])=>{if(keys.size>=allocation)return;if(i===ls.length){if(remaining!==0)return;const key=prefix.map(c=>c.move.inPlayerId).join(",");if(keys.has(key))return;keys.add(key);receipt.evaluatedCombinations++;consider(prefix);return;}
          const list=ls[i]!;for(let r=0;r<list.length&&r<=remaining;r++){diagonal(ls,i+1,remaining-r,[...prefix,list[r]!]);if(keys.size>=allocation)return;}};
        for(let d=0;d<=maxDiagonal&&keys.size<Math.min(maximum,allocation);d++){diagonal(lists,0,d,[]);diagonal(costLists,0,d,[]);}
      }
    }
    const order=(a:TransferPlan,b:TransferPlan)=>b.riskAdjustedGain-a.riskAdjustedGain||a.moves.length-b.moves.length||b.resultingBank-a.resultingBank||a.resultingPlayerIds.join(",").localeCompare(b.resultingPlayerIds.join(","));
    const ranked=plans.sort(order);const retained=new Map<string,TransferPlan>();
    const keep=(p:TransferPlan|undefined)=>{if(p)retained.set(p.resultingPlayerIds.slice().sort((a,b)=>a-b).join(","),p);};
    ranked.slice(0,this.maxPlans).forEach(keep);
    // Always preserve the best alternative for each transfer count and single-transfer position.
    // A pure top-N across action classes can hide a strategically distinct option.
    for(let k=1;k<=maxTransfers;k++)keep(ranked.find(p=>p.moves.length===k));
    for(const pos of [1,2,3,4])keep(ranked.find(p=>p.moves.length===1&&playerMap.get(p.moves[0]!.outPlayerId)?.position===pos));
    keep(roll);return [...retained.values()].sort(order);
  }
}
