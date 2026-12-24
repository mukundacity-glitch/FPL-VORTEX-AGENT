import { chipRemaining, FPL_RULES_2026_27 } from "../rules.js";
import type { ChipCandidate, ChipName, ChipPlan, FplSeasonRules, HorizonProjection, LineupPlan, SquadState } from "./types.js";

export interface ChipPlannerInput {
  squad: SquadState;
  gameweeks: readonly number[];
  lineups: readonly LineupPlan[];
  projections: readonly HorizonProjection[];
  wildcardGainByGameweek?: Readonly<Record<number, number>>;
  freeHitGainByGameweek?: Readonly<Record<number, number>>;
}

export class ChipPlanner {
  public constructor(private readonly rules: FplSeasonRules = FPL_RULES_2026_27) {}

  /** Exact assignment of supplied incremental gains, not a joint squad/transfer search. */
  private schedule(candidates: readonly ChipCandidate[], squad: SquadState): ChipCandidate[] {
    const weeks=[...new Set(candidates.map(c=>c.gameweek))].sort((a,b)=>a-b);
    const types:ChipName[]=["wildcard","free_hit","triple_captain","bench_boost"];
    const caps=[...types.map(c=>squad.chips.firstHalf[c]),...types.map(c=>squad.chips.secondHalf[c])];
    if(caps.some((n,i)=>!Number.isInteger(n)||n<0||n>this.rules.chipsPerHalf[types[i%4]!]))throw new Error("Invalid chip inventory");
    const memo=new Map<string,{value:number;items:ChipCandidate[]}>();
    const solve=(i:number,used:number[],fhBeforeReset:boolean):{value:number;items:ChipCandidate[]}=>{
      if(i===weeks.length)return {value:0,items:[]};
      const key=`${i}:${used.join(",")}:${fhBeforeReset}`;const cached=memo.get(key);if(cached)return cached;
      const w=weeks[i]!;let best=solve(i+1,used,fhBeforeReset);
      for(const c of candidates.filter(x=>x.gameweek===w&&Number.isFinite(x.expectedGain)&&x.expectedGain>0)){
        const index=types.indexOf(c.chip)+(w<=this.rules.firstHalfLastGameweek?0:4);if(used[index]!>=caps[index]!)continue;
        if(this.rules.freeHitGw19Gw20Restriction&&c.chip==="free_hit"&&w===this.rules.firstHalfLastGameweek+1&&fhBeforeReset)continue;
        const next=[...used];next[index]=next[index]!+1;
        const tail=solve(i+1,next,fhBeforeReset||(c.chip==="free_hit"&&w===this.rules.firstHalfLastGameweek));
        const value=c.expectedGain+tail.value;
        if(value>best.value+1e-9)best={value,items:[c,...tail.items]};
      }
      memo.set(key,best);return best;
    };
    const priorFhConflict=squad.lastFreeHitGameweek===this.rules.firstHalfLastGameweek||(squad.lastFreeHitGameweek===undefined&&squad.chips.firstHalf.free_hit===0);
    return solve(0,Array(8).fill(0),priorFhConflict).items;
  }

  public plan(input: ChipPlannerInput): ChipPlan {
    const projectionMap = new Map(input.projections.map((p) => [p.playerId, p]));
    const candidates: ChipCandidate[] = [];
    for (const gw of input.gameweeks) {
      const lineup = input.lineups.find((line) => line.gameweek === gw); if (!lineup) continue;
      const projection = (id: number) => projectionMap.get(id)?.gameweeks.find((p) => p.gameweek === gw)?.expectedPoints ?? 0;
      if (chipRemaining(input.squad.chips, "triple_captain", gw, this.rules) > 0) {
        const gain = projection(lineup.captainId);
        candidates.push({ chip: "triple_captain", gameweek: gw, expectedGain: gain, rationale: `Adds one extra captain score (${gain.toFixed(1)} xP) beyond normal captaincy.` });
      }
      if (chipRemaining(input.squad.chips, "bench_boost", gw, this.rules) > 0) {
        const gain = lineup.bench.reduce((sum, id) => sum + projection(id), 0);
        candidates.push({ chip: "bench_boost", gameweek: gw, expectedGain: gain, rationale: `Activates ${gain.toFixed(1)} projected bench points.` });
      }
      const fh = input.freeHitGainByGameweek?.[gw];
      if (fh !== undefined && !(this.rules.freeHitGw19Gw20Restriction&&gw===this.rules.firstHalfLastGameweek+1&&(input.squad.lastFreeHitGameweek===this.rules.firstHalfLastGameweek||(input.squad.lastFreeHitGameweek===undefined&&input.squad.chips.firstHalf.free_hit===0))) && chipRemaining(input.squad.chips, "free_hit", gw, this.rules) > 0 && !(this.rules.freeHitUnavailableGameweek1 && gw === 1)) {
        candidates.push({ chip: "free_hit", gameweek: gw, expectedGain: fh, rationale: "Single-Gameweek optimized squad gain versus the current squad." });
      }
      const wc = input.wildcardGainByGameweek?.[gw];
      if (wc !== undefined && gw!==1 && chipRemaining(input.squad.chips, "wildcard", gw, this.rules) > 0) {
        candidates.push({ chip: "wildcard", gameweek: gw, expectedGain: wc, rationale: "Permanent multi-Gameweek squad optimization gain." });
      }
    }
    candidates.sort((a, b) => b.expectedGain - a.expectedGain);
    const schedule = this.schedule(candidates, input.squad);
    const recommended = schedule[0] ?? null;
    return { recommended, schedule, candidates };
  }
}
