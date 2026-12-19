import { raceKey, type RaceEdition } from "./race-edition.js";
import { FPL_RULES_2026_27, chipRemaining } from "./rules.js";
import type { FplDataSnapshot, FplPlayer, FplSeasonRules, SquadState, TransferMove } from "./types.js";

export interface RaceRival { entryId: number; totalPoints: number; playerIds: number[]; }
export interface RaceCalibrationRow {
  season: string; playerModel: string; playerId: number; position: number;
  originGameweek: number; targetGameweek: number; forecastAt: string; settledAt: string;
  forecastSha256: string; outcomeSha256: string; projected: number; actual: number;
}
export interface RaceInput {
  squad: SquadState; entryId: number; totalPoints: number; pointsThroughGameweek: number;
  scoreBasis: "settled" | "live_provisional"; scoresAsOf: string;
  rivals: RaceRival[]; leagueSize?: number;
  /** Optional externally verified target score AT THE END of this exact horizon.
   * Not the current 10k score, nor a forecast of a dynamically changing rank. */
  top10kBenchmark?: { points: number; endGameweek: number; source: string; asOf: string };
  calibration?: RaceCalibrationRow[];
  maxTransfers?: number; allowHits?: boolean; maxExpectedSacrifice?: number; minimumTransferGain?: number;
  iterations?: number; seed?: number;
}
export interface RaceLineup { gameweek: number; starters: number[]; bench: number[]; captainId: number; viceCaptainId: number; expectedPoints: number; }
export interface RaceCandidate {
  moves: TransferMove[]; resultingBank: number; pointsHit: number; lineups: RaceLineup[];
  expectedNetPoints: number; expectedGainVsHold: number;
  beatListedRivalsProbability: number | null; exceedTop10kBenchmarkProbability: number | null;
  jointConditionalProbability: number | null;
}
export interface RaceReport {
  source: Omit<RaceEdition,"weeks">; status:"private_research_only";
  decisionBasis: "expected_points" | "conditional_joint" | "conditional_rivals" | "conditional_benchmark";
  recommended: RaceCandidate; hold: RaceCandidate; candidates: RaceCandidate[];
  rivalExposures: {playerId:number; meanProjectedMultiplier:number}[];
  calibration: { status: "not_supplied" | "insufficient" | "conditional_bootstrap"; observations: number; iterations: number };
  chipOpportunities: {gameweek:number;chip:"triple_captain"|"bench_boost";incrementalExpectedPoints:number}[];
  warnings: string[];
}
function require(ok: unknown, message: string): asserts ok { if (!ok) throw new Error(`Race planner: ${message}`); }
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const validId = (n: unknown): n is number => finite(n) && Number.isSafeInteger(n) && n > 0;
const validScore = (n: unknown): n is number => finite(n) && Number.isSafeInteger(n);
const validMoney = (n: unknown): n is number => finite(n) && n >= 0 && Math.abs(n * 10 - Math.round(n * 10)) < 1e-7;
const seedRand = (seed:number) => { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15),s | 1); t ^= t + Math.imul(t ^ (t >>> 7),t | 61); return ((t ^ (t >>> 14)) >>> 0)/4294967296; }; };
function stamp(value: unknown): number { require(typeof value === "string" && /(?:Z|[+-]\d{2}:\d{2})$/u.test(value) && Number.isFinite(Date.parse(value)),"invalid timestamp"); return Date.parse(value); }
function legal(ids: readonly number[], players: Map<number,FplPlayer>, rules: FplSeasonRules): boolean {
  if (ids.length !== 15 || new Set(ids).size !== 15 || ids.some(id => !validId(id) || !players.has(id))) return false;
  const clubs = new Map<number,number>(), positions = [0,0,0,0,0];
  for (const id of ids) { const p = players.get(id)!; clubs.set(p.teamId,(clubs.get(p.teamId) ?? 0)+1); positions[p.position] = (positions[p.position] ?? 0)+1; }
  return positions[1]===2 && positions[2]===5 && positions[3]===5 && positions[4]===3 && [...clubs.values()].every(n=>n<=rules.maxPlayersPerClub);
}

export function planChampionship(snapshot: FplDataSnapshot, edition: RaceEdition, input: RaceInput,
  rules: FplSeasonRules = FPL_RULES_2026_27, now = new Date()): RaceReport {
  const at = now.getTime();
  require(edition.scope === "private_research_only" && edition.source === "MY-FPL-DATA" && rules.season.replace("/", "-") === edition.season, "wrong edition or rules");
  require(stamp(edition.calculatedAt) <= at && at - stamp(edition.calculatedAt) <= 12*3600000 && stamp(edition.deadline) > at, "expired forecast");
  require(edition.gameweeks.length >= 1 && edition.gameweeks.length <= 12 && edition.gameweeks.every((gw,i)=>gw===edition.startGameweek+i), "invalid planning horizon");
  const players = new Map(snapshot.players.map(p=>[p.id,p]));
  const allWeeks = edition.gameweeks;
  const complete = (id:number) => allWeeks.every(gw=>edition.weeks.has(raceKey(id,gw)));
  const xp = (id: number,gw:number) => { const p=edition.weeks.get(raceKey(id,gw)); require(p && finite(p.points),"missing forecast for player "+id+" GW"+gw); return p.points; };
  require(input && input.squad && Array.isArray(input.squad.playerIds) && legal(input.squad.playerIds,players,rules),"illegal squad");
  require(input.squad.playerIds.every(complete),"own squad has pending or missing forecasts");
  require(validMoney(input.squad.bank) && Number.isInteger(input.squad.freeTransfers) && input.squad.freeTransfers >= 0 && input.squad.freeTransfers <= rules.maxRolledFreeTransfers,"invalid bank or free transfers");
  require(validId(input.entryId) && validScore(input.totalPoints) && input.pointsThroughGameweek === edition.startGameweek-1,"points must be through the round before the forecast");
  require(input.scoreBasis==="settled" || input.scoreBasis==="live_provisional","invalid score basis");
  if (input.scoreBasis==="settled" && input.pointsThroughGameweek>0) require(snapshot.gameweeks.some(g=>g.id===input.pointsThroughGameweek && g.finished),"settled baseline still unfinished");
  const scoresAt=stamp(input.scoresAsOf);
  require(scoresAt<=at && at-scoresAt<=3600000,"stale or future score snapshot");
  require(Array.isArray(input.rivals) && input.rivals.length<=100 && new Set(input.rivals.map(r=>r.entryId)).size===input.rivals.length,"invalid rival list");
  for (const rival of input.rivals) {
    require(validId(rival.entryId) && rival.entryId!==input.entryId && validScore(rival.totalPoints) && Array.isArray(rival.playerIds) && legal(rival.playerIds,players,rules) && rival.playerIds.every(complete),"invalid or incomplete rival "+rival.entryId);
  }
  if(input.leagueSize!==undefined) require(Number.isSafeInteger(input.leagueSize)&&input.leagueSize>=input.rivals.length+1,"invalid league size");
  const warnings = [
    "Private research only: canonical forecast draft, not an approved production release.",
    "All plans hold their resulting squads over the selected horizon; future rival transfers, chips, auto-subs and rotations are not simulated.",
    "Projected rival multipliers are from hypothetical optimal XIs, not observed future effective ownership.",
    "No claim of calibrated real-world title or overall-rank probability; benchmark probabilities are conditional on supplied score and scenario assumptions."
  ];
  if(input.scoreBasis==="live_provisional") warnings.push("The score baseline is live/provisional; unresolved current-gameweek matches are not simulated. Re-run after settlement.");
  if(input.leagueSize!==input.rivals.length+1) warnings.push("Rival coverage is partial or unknown; beating listed rivals is not a league title probability.");
  const maxTransfers=input.maxTransfers??2, sacrifice=input.maxExpectedSacrifice??1, minimumTransferGain=input.minimumTransferGain??1;
  const iterations=input.iterations??1000, seed=input.seed??202627;
  require(Number.isInteger(maxTransfers)&&maxTransfers>=0&&maxTransfers<=2,"maxTransfers must be 0–2");
  require(input.allowHits===undefined || typeof input.allowHits==="boolean","invalid allowHits");
  require(finite(sacrifice)&&sacrifice>=0&&sacrifice<=3,"maxExpectedSacrifice must be 0–3 points");
  require(finite(minimumTransferGain)&&minimumTransferGain>=0&&minimumTransferGain<=5,"minimumTransferGain must be 0–5 points per transfer");
  require(Number.isInteger(iterations)&&iterations>=100&&iterations<=5000&&Number.isSafeInteger(seed),"invalid simulation controls");
  const benchmark=input.top10kBenchmark;
  if(benchmark) {
    require(finite(benchmark.points)&&benchmark.endGameweek===allWeeks.at(-1)&&typeof benchmark.source==="string"&&benchmark.source.trim().length>0&&stamp(benchmark.asOf)<=at&&at-stamp(benchmark.asOf)<=3600000,"invalid or stale horizon benchmark");
    warnings.push("Top-10K comparison uses the supplied projected end-of-horizon points threshold, not a simulated field rank.");
  } else warnings.push("No verified end-of-horizon top-10K benchmark supplied; top-10K probability withheld.");
  const score = (ids:readonly number[],gw:number):RaceLineup => {
    const sorted = (pos:number) => ids.filter(id=>players.get(id)!.position===pos).sort((a,b)=>xp(b,gw)-xp(a,gw)||a-b);
    const gk=sorted(1), def=sorted(2), mid=sorted(3), fwd=sorted(4);
    const starters=[gk[0]!,...def.slice(0,3),...mid.slice(0,2),fwd[0]!];
    const extra=[...def.slice(3),...mid.slice(2),...fwd.slice(1)].sort((a,b)=>xp(b,gw)-xp(a,gw)||a-b);
    starters.push(...extra.slice(0,4));
    const captainOrder=[...starters].sort((a,b)=>xp(b,gw)-xp(a,gw)||a-b);
    return {gameweek:gw,starters,bench:[gk[1]!,...extra.slice(4)],captainId:captainOrder[0]!,viceCaptainId:captainOrder[1]!,expectedPoints:starters.reduce((s,id)=>s+xp(id,gw),0)+xp(captainOrder[0]!,gw)};
  };
  const baseIds=[...input.squad.playerIds];
  const baseline=allWeeks.map(gw=>score(baseIds,gw));
  const basePoints=baseline.reduce((s,l)=>s+l.expectedPoints,0);
  const exactSales=input.squad.sellingPrices;
  const canTransfer=exactSales!==undefined&&baseIds.every(id=>validMoney(exactSales[id]))&&snapshot.players.every(p=>validMoney(p.price));
  if(!canTransfer&&maxTransfers>0) warnings.push("Exact selling prices or market prices missing/invalid; evaluate hold only, no approximated transfers.");
  const hold:RaceCandidate={moves:[],resultingBank:input.squad.bank,pointsHit:0,lineups:baseline,expectedNetPoints:basePoints,expectedGainVsHold:0,beatListedRivalsProbability:null,exceedTop10kBenchmarkProbability:null,jointConditionalProbability:null};
  const shortlist:RaceCandidate[]=[hold]; const seenSquads=new Set<string>();
  const capPerMoveCount=12;
  const push=(candidate:RaceCandidate)=>{
    shortlist.push(candidate);
    shortlist.sort((a,b)=>b.expectedNetPoints-a.expectedNetPoints||a.moves.length-b.moves.length);
    const same=shortlist.filter(c=>c.moves.length===candidate.moves.length);
    if(same.length>capPerMoveCount) shortlist.splice(shortlist.indexOf(same.at(-1)!),1);
  };
  if(canTransfer && maxTransfers>0) {
    const outSet=new Set(baseIds);
    const horizonPoints=(id:number)=>allWeeks.reduce((s,gw)=>s+xp(id,gw),0);
    const options=new Map<number,FplPlayer[]>();
    for(const pos of [1,2,3,4]) {
      const pool=snapshot.players.filter(p=>p.position===pos&&!outSet.has(p.id)&&complete(p.id));
      const top=[...pool].sort((a,b)=>horizonPoints(b.id)-horizonPoints(a.id)||a.id-b.id).slice(0,8);
      const cheap=[...pool].sort((a,b)=>a.price-b.price||horizonPoints(b.id)-horizonPoints(a.id)||a.id-b.id).slice(0,3);
      options.set(pos,[...new Map([...top,...cheap].map(p=>[p.id,p])).values()]);
    }
    const evaluate=(moves:TransferMove[])=>{
      const outs=new Set(moves.map(m=>m.outPlayerId)), ins=new Set(moves.map(m=>m.inPlayerId));
      if(outs.size!==moves.length||ins.size!==moves.length)return;
      const ids=baseIds.filter(id=>!outs.has(id)).concat([...ins]);
      if(!legal(ids,players,rules))return;
      const bankTenths=Math.round(input.squad.bank*10)+moves.reduce((s,m)=>s+Math.round(exactSales![m.outPlayerId]!*10)-Math.round(players.get(m.inPlayerId)!.price*10),0);
      if(bankTenths<0)return;
      const hits=Math.max(0,moves.length-input.squad.freeTransfers)*4;
      if(hits>0&&!input.allowHits)return;
      const key=[...ids].sort((a,b)=>a-b).join(","); if(seenSquads.has(key))return; seenSquads.add(key);
      const lineups=allWeeks.map(gw=>score(ids,gw)); const points=lineups.reduce((s,l)=>s+l.expectedPoints,0)-hits;
      push({moves,resultingBank:bankTenths/10,pointsHit:hits,lineups,expectedNetPoints:points,expectedGainVsHold:points-basePoints,beatListedRivalsProbability:null,exceedTop10kBenchmarkProbability:null,jointConditionalProbability:null});
    };
    for(let i=0;i<baseIds.length;i++) {
      const a=baseIds[i]!;
      for(const x of options.get(players.get(a)!.position)??[]) {
        evaluate([{outPlayerId:a,inPlayerId:x.id}]);
        if(maxTransfers===2)for(let j=i+1;j<baseIds.length;j++) {
          const b=baseIds[j]!;
          for(const y of options.get(players.get(b)!.position)??[])if(y.id!==x.id) evaluate([{outPlayerId:a,inPlayerId:x.id},{outPlayerId:b,inPlayerId:y.id}]);
        }
      }
    }
  }
  if(!shortlist.includes(hold))shortlist.push(hold);
  const bestPoints=Math.max(...shortlist.map(c=>c.expectedNetPoints));
  // Only use the available expected-points sacrifice for a genuine conditional
  // objective. No reward simply for low ownership.
  let candidates=[...shortlist];
  const rivalLines=input.rivals.map(r=>({points:r.totalPoints,lines:allWeeks.map(gw=>score(r.playerIds,gw))}));
  const exposure=new Map<number,number>();
  for(const r of rivalLines)for(const l of r.lines)for(const id of l.starters) exposure.set(id,(exposure.get(id)??0)+(id===l.captainId?2:1));
  const rivalExposures=[...exposure.entries()].map(([playerId,count])=>({playerId,meanProjectedMultiplier:count/(rivalLines.length*allWeeks.length)})).sort((a,b)=>b.meanProjectedMultiplier-a.meanProjectedMultiplier||a.playerId-b.playerId);
  // Consider alternative captains only in the next GW, preserving the XI.
  for(const c of [...candidates]) {
    const first=c.lineups[0]!;
    for(const id of first.starters) {
      const delta=xp(id,first.gameweek)-xp(first.captainId,first.gameweek);
      if(id===first.captainId||c.expectedNetPoints+delta<bestPoints-sacrifice-1e-9)continue;
      candidates.push({...c,lineups:[{...first,captainId:id,viceCaptainId:first.captainId,expectedPoints:first.expectedPoints+delta},...c.lineups.slice(1)],expectedNetPoints:c.expectedNetPoints+delta,expectedGainVsHold:c.expectedGainVsHold+delta});
    }
  }
  const calibrationRows=input.calibration??[];
  require(Array.isArray(calibrationRows)&&calibrationRows.length<=200000,"invalid calibration input");
  const pools=new Map<string,{errors:number[];origins:Set<number>;mean:number}>(), historicalIds=new Set<string>(), forecastByOrigin=new Map<number,string>(), outcomeByTarget=new Map<number,string>();
  for(const row of calibrationRows) {
    require(row.season===edition.season&&row.playerModel===edition.playerModel,"calibration model/season mismatch");
    const origin=snapshot.gameweeks.find(g=>g.id===row.originGameweek), target=snapshot.gameweeks.find(g=>g.id===row.targetGameweek);
    require(origin&&target&&target.finished&&row.originGameweek<=row.targetGameweek&&row.targetGameweek<edition.startGameweek,"calibration is not settled historical evidence");
    require(stamp(row.forecastAt)<stamp(origin.deadlineTime)&&stamp(row.settledAt)>stamp(target.deadlineTime)&&stamp(row.settledAt)<=at,"calibration has lookahead or unsettled outcomes");
    require(/^[a-f0-9]{64}$/u.test(row.forecastSha256)&&/^[a-f0-9]{64}$/u.test(row.outcomeSha256)&&validId(row.playerId)&&[1,2,3,4].includes(row.position)&&finite(row.projected)&&validScore(row.actual),"invalid calibration observation");
    require(!forecastByOrigin.has(row.originGameweek)||forecastByOrigin.get(row.originGameweek)===row.forecastSha256,"conflicting origin forecast archive");
    require(!outcomeByTarget.has(row.targetGameweek)||outcomeByTarget.get(row.targetGameweek)===row.outcomeSha256,"conflicting target settlement archive");
    forecastByOrigin.set(row.originGameweek,row.forecastSha256);outcomeByTarget.set(row.targetGameweek,row.outcomeSha256);
    const unique=`${row.originGameweek}:${row.targetGameweek}:${row.playerId}`; require(!historicalIds.has(unique),"duplicate calibration observation"); historicalIds.add(unique);
    const key=`${row.targetGameweek-row.originGameweek}:${row.position}`;
    const pool=pools.get(key)??{errors:[],origins:new Set<number>(),mean:0};
    pool.errors.push(row.actual-row.projected); pool.origins.add(row.originGameweek); pools.set(key,pool);
  }
  for(const p of pools.values())p.mean=p.errors.reduce((s,x)=>s+x,0)/p.errors.length;
  const sufficient=allWeeks.every((_,lead)=>[1,2,3,4].every(pos=>{const pool=pools.get(`${lead}:${pos}`);return !!pool&&pool.origins.size>=5&&pool.errors.length>=30;}));
  const simulate=sufficient&&(rivalLines.length>0||benchmark!==undefined);
  let basis:RaceReport["decisionBasis"]="expected_points";
  if(simulate) {
    candidates=candidates.filter(c=>c.expectedNetPoints>=bestPoints-sacrifice-1e-9||c===hold);
    basis=benchmark&&rivalLines.length>0?"conditional_joint":rivalLines.length>0?"conditional_rivals":"conditional_benchmark";
    const wins=candidates.map(()=>({rivals:0,benchmark:0,both:0}));
    const next=seedRand(seed);
    for(let trial=0;trial<iterations;trial++) {
      // One outcome per identity per simulation, reused for every manager and
      // every candidate. Shared players/captains must cancel exactly.
      const draws=new Map<string,number>();
      const draw=(id:number,gw:number)=>{
        const key=raceKey(id,gw), cached=draws.get(key); if(cached!==undefined)return cached;
        const week=edition.weeks.get(key)!; if(week.fixtureCount===0){draws.set(key,0);return 0;}
        const pool=pools.get(`${gw-edition.startGameweek}:${players.get(id)!.position}`)!;
        // Centered empirical residuals preserve canonical means; unmodeled
        // intra-fixture dependence and auto-subs are explicitly disclosed.
        const value=week.points+pool.errors[Math.floor(next()*pool.errors.length)]!-pool.mean;
        draws.set(key,value);return value;
      };
      const total=(lines:RaceLineup[])=>lines.reduce((sum,l)=>sum+l.starters.reduce((s,id)=>s+draw(id,l.gameweek),0)+draw(l.captainId,l.gameweek),0);
      const rivalMax=Math.max(-Infinity,...rivalLines.map(r=>r.points+total(r.lines)));
      candidates.forEach((c,i)=>{const value=input.totalPoints+total(c.lineups)-c.pointsHit;const win=value>rivalMax, rank=benchmark!==undefined&&value>=benchmark.points;const count=wins[i]!;if(win)count.rivals++;if(rank)count.benchmark++;if(win&&rank)count.both++;});
    }
    candidates.forEach((c,i)=>{const count=wins[i]!;c.beatListedRivalsProbability=rivalLines.length?count.rivals/iterations:null;c.exceedTop10kBenchmarkProbability=benchmark?count.benchmark/iterations:null;c.jointConditionalProbability=benchmark&&rivalLines.length?count.both/iterations:null;});
    warnings.push("Conditional residual bootstrap: five settled origins and 30 observations per lead/position minimum (a research threshold, not proof of calibration); common player draws, no between-player/fixture dependency or real field-rank simulation.");
  } else warnings.push("No sufficient model-matched settled residual history or comparison target; all probabilities withheld. Rank by lineup expected points after hits.");
  if(basis==="expected_points") {
    warnings.push("Expected-points mode reserves the free transfer when a move does not clear the configured minimum net gain per transfer.");
    candidates=candidates.filter(c=>c===hold||c.moves.length===0||c.expectedGainVsHold>=c.moves.length*minimumTransferGain-1e-9);
  }
  const conditional=(c:RaceCandidate)=>basis==="conditional_joint"?c.jointConditionalProbability??0:basis==="conditional_rivals"?c.beatListedRivalsProbability??0:basis==="conditional_benchmark"?c.exceedTop10kBenchmarkProbability??0:0;
  // Hold is shown even when outside the allowable sacrifice, but cannot win
  // the scenario objective by sacrificing more than the explicit budget.
  candidates=candidates.sort((a,b)=> (basis==="expected_points"?0:Number(b.expectedNetPoints>=bestPoints-sacrifice-1e-9)-Number(a.expectedNetPoints>=bestPoints-sacrifice-1e-9)||conditional(b)-conditional(a))||b.expectedNetPoints-a.expectedNetPoints||a.moves.length-b.moves.length);
  const recommended=candidates[0]!;
  const chips=input.squad.chips;
  require(chips&&chips.firstHalf&&chips.secondHalf&&[chips.firstHalf,chips.secondHalf].every(h=>["wildcard","free_hit","bench_boost","triple_captain"].every(k=>{const v=h[k as keyof typeof h];return Number.isInteger(v)&&v>=0&&v<=1;})),"invalid chip inventory");
  const chipOpportunities:RaceReport["chipOpportunities"]=[];
  for(const l of recommended.lineups) {
    if(chipRemaining(chips,"triple_captain",l.gameweek,rules)>0)chipOpportunities.push({gameweek:l.gameweek,chip:"triple_captain",incrementalExpectedPoints:xp(l.captainId,l.gameweek)});
    if(chipRemaining(chips,"bench_boost",l.gameweek,rules)>0)chipOpportunities.push({gameweek:l.gameweek,chip:"bench_boost",incrementalExpectedPoints:l.bench.reduce((s,id)=>s+xp(id,l.gameweek),0)});
  }
  warnings.push("Chip opportunities are marginal expected-point comparisons only; wildcard/free hit and optimal season-long chip/transfer timing are not solved by this fixed-horizon search.");
  const {weeks: _weeks, ...source}=edition;
  return {source,status:"private_research_only",decisionBasis:basis,recommended,hold,candidates:candidates.slice(0,24),rivalExposures,calibration:{status:simulate?"conditional_bootstrap":calibrationRows.length?"insufficient":"not_supplied",observations:calibrationRows.length,iterations:simulate?iterations:0},chipOpportunities,warnings};
}
