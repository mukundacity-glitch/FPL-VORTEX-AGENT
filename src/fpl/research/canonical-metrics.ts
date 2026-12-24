import { createHash } from "node:crypto";
import type { DecisionProjection } from "./types.js";

const object=(x:unknown):Record<string,unknown>=>{if(!x||typeof x!=="object"||Array.isArray(x))throw Error("Invalid research metric row");return x as Record<string,unknown>;};
const arr=(x:unknown):unknown[]=>{if(!Array.isArray(x))throw Error("Missing metric row array");return x;};
const num=(x:unknown,lo:number,hi:number):number=>{if(typeof x!=="number"||!Number.isFinite(x)||x<lo||x>hi)throw Error("Invalid metric value");return x;};
const int=(x:unknown,lo:number,hi:number):number=>{const v=num(x,lo,hi);if(!Number.isInteger(v))throw Error("Noninteger identity");return v;};
const close=(a:number,b:number,eps=1e-7)=>Math.abs(a-b)<=eps;
const sha=(s:unknown)=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
/** A moment feasibility diagnostic, not a recalculation of upstream probabilities. */
export function minuteProbabilityCoherent(xmins:number,appearance:number,sixty:number,start?:number):boolean {
  if(!Number.isFinite(xmins)||xmins<0||xmins>90||!Number.isFinite(appearance)||appearance<0||appearance>1||!Number.isFinite(sixty)||sixty<0||sixty>appearance+1e-8)return false;
  if(start!==undefined&&(!Number.isFinite(start)||start<0||start>appearance+1e-8))return false;
  return xmins+1e-8>=appearance+59*sixty&&xmins<=59*appearance+31*sixty+1e-8;
}
export interface CanonicalFixtureMetrics { fixtureId:number; xpts:number; xmins:number; xg:number; xa:number; xgi:number; appearanceProbability:number; sixtyProbability:number; cleanSheetProbability:number; projectedBonusPoints:number; projectedDefconPoints:number; disciplinePoints:number; adjustmentsIncludedInXPts:boolean; minuteRiskUsable:boolean; }
export interface CanonicalWeeklyMetrics { playerId:number; teamId:number; gameweek:number; coverage:"complete"|"blank"; xpts:number; xmins:number; xg:number; xa:number; xgi:number; xptsPer90:number|null; fixtures:CanonicalFixtureMetrics[]; }
export interface CanonicalTeamFixtureMetrics { teamId:number; fixtureId:number; gameweek:number; home:boolean; projectedGoals:number; attackFdr:number; defenceFdr:number; overallFdr:number; cleanSheetProbability:number; homeWin:number; draw:number; awayWin:number; }
export interface CanonicalMetricEdition { scope:"historical_v6_research_metrics"; editionSha256:string; engineCommit:string; playerWeeks:CanonicalWeeklyMetrics[]; teamFixtures:CanonicalTeamFixtureMetrics[]; projections:DecisionProjection[]; probabilityDiagnostics:{fixtureRows:number;incoherentMinuteRows:number;flaggedFixtureKeys:string[];jointRiskAvailable:false}; }
/** Read exact V6 fixture/team metrics, validate joins and additive weekly coverage.
 * xPts is copied, never rebuilt by adding DEFCON or discipline a second time.
 * Incoherent probability triplets are flagged independently so xPts is not discarded. */
export function readCanonicalResearchMetrics(raw:Uint8Array,digest:string,engine:string):CanonicalMetricEdition {
  if(!sha(digest)||!/^[a-f0-9]{40}$/.test(engine)||createHash("sha256").update(raw).digest("hex")!==digest)throw Error("Metric edition checksum mismatch");
  const root=object(JSON.parse(Buffer.from(raw).toString("utf8")));if(root.scope!=="historical_v6_research_metrics"||root.engineCommit!==engine||!sha(root.archiveSha256)||!sha(root.forecastSha256)||typeof root.season!=="string"||typeof root.asOf!=="string"||!Number.isFinite(Date.parse(root.asOf)))throw Error("Wrong research metric provenance");
  const weeks=arr(root.weeks).map(w=>int(w,1,38));if(!weeks.length||weeks.some((w,i)=>i>0&&w!==weeks[i-1]!+1))throw Error("Invalid gameweek horizon");
  const players=new Map<number,number>();for(const x of arr(root.players)){const p=object(x),id=int(p.id,1,1e7),team=int(p.team,1,100);if(players.has(id))throw Error("Duplicate player");int(p.position,1,4);players.set(id,team);}
  const knownTeams=new Set(players.values());const fixtures=new Map<number,{gw:number;home:number;away:number}>();for(const x of arr(root.fixtures)){const f=object(x),id=int(f.id,1,1e9),gw=int(f.gameweek,1,38),h=int(f.home_team,1,100),a=int(f.away_team,1,100);if(fixtures.has(id)||!weeks.includes(gw)||h===a||!knownTeams.has(h)||!knownTeams.has(a))throw Error("Invalid fixture identity");fixtures.set(id,{gw,home:h,away:a});}
  const teamSeen=new Set<string>();const teamFixtures:CanonicalTeamFixtureMetrics[]=arr(root.teamFixtures).map(x=>{const r=object(x),teamId=int(r.team_id,1,100),fixtureId=int(r.fixture_id,1,1e9),gameweek=int(r.gameweek,1,38),f=fixtures.get(fixtureId),key=`${fixtureId}:${teamId}`;if(!f||f.gw!==gameweek||typeof r.home!=="boolean"||teamId!==(r.home?f.home:f.away)||teamSeen.has(key))throw Error("Team fixture join mismatch");teamSeen.add(key);const attackFdr=num(r.attack_fdr,1,5),defenceFdr=num(r.defence_fdr,1,5),overallFdr=num(r.overall_fdr,1,5);if(!close(overallFdr,(attackFdr+defenceFdr)/2))throw Error("Team FDR inconsistency");const odds=object(r.odds),homeWin=num(odds.home_win_probability,0,1),draw=num(odds.draw_probability,0,1),awayWin=num(odds.away_win_probability,0,1);if(!close(homeWin+draw+awayWin,1))throw Error("Invalid WDL probabilities");return {teamId,fixtureId,gameweek,home:r.home,projectedGoals:num(r.projected_goals,0,40),attackFdr,defenceFdr,overallFdr,cleanSheetProbability:num(r.clean_sheet_probability,0,1),homeWin,draw,awayWin};});
  if(teamSeen.size!==2*fixtures.size)throw Error("Missing team fixture side");
  for(const [id] of fixtures){const sides=teamFixtures.filter(r=>r.fixtureId===id);if(sides.length!==2||!close(sides[0]!.homeWin,sides[1]!.homeWin)||!close(sides[0]!.draw,sides[1]!.draw)||!close(sides[0]!.awayWin,sides[1]!.awayWin))throw Error("Team fixture WDL disagreement");}
  const flagged:string[]=[];let fixtureRows=0;const weeklySeen=new Set<string>();
  const playerWeeks:CanonicalWeeklyMetrics[]=arr(root.playerWeeks).map(x=>{const r=object(x),playerId=int(r.player_id,1,1e7),teamId=int(r.team_id,1,100),gameweek=int(r.gameweek,1,38),key=`${playerId}:${gameweek}`;if(players.get(playerId)!==teamId||!weeks.includes(gameweek)||weeklySeen.has(key)||(r.coverage!=="complete"&&r.coverage!=="blank"))throw Error("Pending, duplicate or invalid player-week");weeklySeen.add(key);
    const expectedFixtureIds=[...fixtures.entries()].filter(([,f])=>f.gw===gameweek&&(f.home===teamId||f.away===teamId)).map(([id])=>id).sort((a,b)=>a-b);const seen=new Set<number>();
    const rows:CanonicalFixtureMetrics[]=arr(r.fixtures).map(y=>{const q=object(y),fixtureId=int(q.fixture_id,1,1e9);if(!expectedFixtureIds.includes(fixtureId)||seen.has(fixtureId))throw Error("Player fixture identity mismatch");seen.add(fixtureId);fixtureRows++;
      const xpts=num(q.xpts,-20,200),xmins=num(q.xmins,0,90),xg=num(q.expected_goals,0,20),xa=num(q.expected_assists,0,20),app=num(q.appearance_probability,0,1),sixty=num(q.sixty_probability,0,1),cs=num(q.clean_sheet_probability,0,1);if(typeof q.adjustments_in_xpts!=="boolean")throw Error("Missing adjustment semantics");const minuteRiskUsable=minuteProbabilityCoherent(xmins,app,sixty);if(!minuteRiskUsable)flagged.push(`${playerId}:${fixtureId}`);
      return {fixtureId,xpts,xmins,xg,xa,xgi:xg+xa,appearanceProbability:app,sixtyProbability:sixty,cleanSheetProbability:cs,projectedBonusPoints:num(q.bonus_points,0,3),projectedDefconPoints:num(q.defcon_points,0,2),disciplinePoints:num(q.discipline_points,-20,0),adjustmentsIncludedInXPts:q.adjustments_in_xpts,minuteRiskUsable};});
    if(seen.size!==expectedFixtureIds.length||(r.coverage==="blank")!==(expectedFixtureIds.length===0))throw Error("Missing fixture / invalid blank coverage");
    const xpts=num(r.xpts,-100,1000),xmins=num(r.xmins,0,90*rows.length),xg=num(r.expected_goals,0,200),xa=num(r.expected_assists,0,200);if(!close(xpts,rows.reduce((s,f)=>s+f.xpts,0))||!close(xmins,rows.reduce((s,f)=>s+f.xmins,0))||!close(xg,rows.reduce((s,f)=>s+f.xg,0))||!close(xa,rows.reduce((s,f)=>s+f.xa,0)))throw Error("Weekly fixture aggregation mismatch");
    return {playerId,teamId,gameweek,coverage:r.coverage,xpts,xmins,xg,xa,xgi:xg+xa,xptsPer90:xmins>0?xpts*90/xmins:null,fixtures:rows};});
  if(weeklySeen.size!==players.size*weeks.length)throw Error("Missing player-week coverage");
  const grouped=new Map<number,DecisionProjection>();for(const row of playerWeeks){const p=grouped.get(row.playerId);const v={gameweek:row.gameweek,expectedPoints:row.xpts};grouped.set(row.playerId,{playerId:row.playerId,gameweeks:[...(p?.gameweeks??[]),v]});}
  const projections=[...grouped.values()].map(p=>({...p,gameweeks:[...p.gameweeks].sort((a,b)=>a.gameweek-b.gameweek)}));
  return {scope:"historical_v6_research_metrics",editionSha256:digest,engineCommit:engine,playerWeeks,teamFixtures,projections,probabilityDiagnostics:{fixtureRows,incoherentMinuteRows:flagged.length,flaggedFixtureKeys:flagged,jointRiskAvailable:false}};
}
