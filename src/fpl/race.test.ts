import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { parseRaceEdition, raceKey } from "./race-edition.js";
import { planChampionship, type RaceInput, type RaceCalibrationRow } from "./race-planner.js";
import { freshChipInventory } from "./rules.js";
import type { FplPlayer, FplPosition, FplDataSnapshot } from "./types.js";

const NOW=new Date("2026-12-19T22:30:00Z"), MODEL="synthetic-canonical-test-only";
const deadline=(gw:number)=>new Date(Date.parse("2026-12-26T11:00:00Z")+(gw-17)*7*86400000).toISOString();
const sha=(raw:Buffer)=>createHash("sha256").update(raw).digest("hex");
function player(id:number,position:FplPosition):FplPlayer{
  return {id,webName:"P"+id,position,teamId:((id-1)%6)+1,price:5,totalPoints:20,minutes:500,starts:5,form:4,pointsPerGame:4,selectedByPercent:10,chanceOfPlayingNextRound:100,status:"a",transfersInEvent:0,transfersOutEvent:0,expectedGoals:1,expectedAssists:1,expectedGoalInvolvements:2,expectedGoalsConceded:2,cleanSheets:1,saves:0,bonus:1,defensiveContribution:1,epNext:4,news:""};
}
function fixture() {
  const positions:FplPosition[]=[1,1,2,2,2,2,2,3,3,3,3,3,4,4,4,2,3,4,1];
  const players=positions.map((p,i)=>player(i+1,p));
  const gameweeks=Array.from({length:38},(_,i)=>({id:i+1,name:"GW"+(i+1),deadlineTime:deadline(i+1),isCurrent:i===15,isNext:i===16,finished:i<15}));
  const fixtures=[17,18].flatMap(gw=>[[1,2],[3,4],[5,6]].map(([home,away],i)=>({id:gw*10+i,event:gw,teamHome:home!,teamAway:away!,difficultyHome:3,difficultyAway:3,kickoffTime:null,started:false,finished:false})));
  const snapshot:FplDataSnapshot={fetchedAt:NOW.toISOString(),players,fixtures,gameweeks,teams:Array.from({length:6},(_,i)=>({id:i+1,name:"T"+i,shortName:"T"+i,strength:3}))};
  const metadata={scope:"fresh_draft_forecast_no_model_promotion",season:"2026-27",start_gameweek:17,through_gameweek:38,calculated_at:NOW.toISOString(),target_deadline:deadline(17),provider_commit:"a".repeat(40),selected_math:{player_forecast:MODEL},official_source_sha256:{"bootstrap-static/":"b".repeat(64)}};
  const roster=players.map(p=>({player_id:p.id,team_id:p.teamId}));
  const player_fixture=players.flatMap(p=>fixtures.filter(f=>[f.teamHome,f.teamAway].includes(p.teamId)).map(f=>{const points=p.id===17?12:p.id===15?1:4;return {player_id:p.id,fixture_id:f.id,gameweek:f.event,expected_minutes:80,fixture_expected_points:points,analytical_xpts:points}}));
  const player_gameweek=player_fixture.map(r=>({player_id:r.player_id,gameweek:r.gameweek,coverage:"complete",fixture_count:1,expected_minutes:r.expected_minutes,analytical_xpts:r.analytical_xpts,gameweek_expected_points:r.analytical_xpts}));
  const doc={metadata,roster,tables:{player_fixture,player_gameweek,team_fixture:fixtures.map(f=>({fixture_id:f.id,gameweek:f.event,home_team_id:f.teamHome,away_team_id:f.teamAway})),player_horizon:roster}};
  const encode=()=>{const raw=Buffer.from(JSON.stringify(doc));const receipt={...metadata,scope:"verified_live_draft_no_consumer_activation",schema_version:1,source_sha256:metadata.official_source_sha256,engine_commit:"c".repeat(40),run_id:"1",run_attempt:"1",forecast_sha256:sha(raw),rows:Object.fromEntries(Object.entries(doc.tables).map(([k,v])=>[k,v.length]))};return {raw,receipt}};
  const input:RaceInput={squad:{playerIds:players.slice(0,15).map(p=>p.id),bank:1,freeTransfers:1,sellingPrices:Object.fromEntries(players.slice(0,15).map(p=>[p.id,p.price])),chips:freshChipInventory()},entryId:999,totalPoints:1000,pointsThroughGameweek:16,scoreBasis:"live_provisional",scoresAsOf:NOW.toISOString(),rivals:[],maxTransfers:1};
  const edition=(horizon=2)=>{const {raw,receipt}=encode();return parseRaceEdition(raw,receipt,snapshot,MODEL,horizon,NOW)};
  return {snapshot,doc,input,encode,edition};
}
test("canonical-reader enforces explicit model, freshness, digest, official joins and weekly totals",()=>{
  const f=fixture(); const {raw,receipt}=f.encode();
  assert.equal(f.edition().weeks.get(raceKey(17,17))?.points,12);
  assert.throws(()=>parseRaceEdition(raw,receipt,f.snapshot,"V6-NOT-THIS-MODEL",2,NOW),/model identity/);
  assert.throws(()=>parseRaceEdition(Buffer.concat([raw,Buffer.from(" ")]),receipt,f.snapshot,MODEL,2,NOW),/checksum/);
  f.doc.metadata.calculated_at="2026-12-18T21:00:00Z"; const stale=f.encode();
  assert.throws(()=>parseRaceEdition(stale.raw,stale.receipt,f.snapshot,MODEL,2,NOW),/stale/);
  f.doc.metadata.calculated_at=NOW.toISOString();
  f.doc.tables.player_gameweek[0]!.analytical_xpts=9;
  assert.throws(()=>f.edition(),/weekly totals/);
});
test("pending coverage is not zero; missing owned forecast prevents a plan",()=>{
  const f=fixture();f.doc.tables.player_gameweek[0]!.coverage="pending";
  const e=f.edition();assert.equal(e.weeks.has(raceKey(1,17)),false);
  assert.throws(()=>planChampionship(f.snapshot,e,f.input,undefined,NOW),/missing forecasts/);
});
test("canonical draft expected points optimize legal XIs and transfer gains after hits",()=>{
  const f=fixture();const result=planChampionship(f.snapshot,f.edition(),f.input,undefined,NOW);
  assert.equal(result.decisionBasis,"expected_points");
  assert.equal(result.recommended.moves.length,1);
  assert.equal(result.recommended.moves[0]!.inPlayerId,17);
  assert.ok(result.recommended.expectedGainVsHold>0);
  assert.equal(result.recommended.beatListedRivalsProbability,null);
  assert.equal(result.recommended.exceedTop10kBenchmarkProbability,null);
  for(const l of result.recommended.lineups){
    assert.equal(l.starters.length,11);assert.equal(l.bench.length,4);
    assert.equal(new Set([...l.starters,...l.bench]).size,15);
    assert.ok(l.starters.includes(l.captainId));
    assert.equal(l.captainId,17);
    assert.equal(l.starters.filter(id=>f.snapshot.players.find(p=>p.id===id)?.position===1).length,1);
  }
  assert.ok(result.warnings.some(w=>w.includes("live/provisional")));
});
test("missing sale prices and no-hit zero FT both hold; never approximate costs",()=>{
  const f=fixture();delete f.input.squad.sellingPrices;
  assert.deepEqual(planChampionship(f.snapshot,f.edition(),f.input,undefined,NOW).recommended.moves,[]);
  const g=fixture();g.input.squad.freeTransfers=0;
  assert.deepEqual(planChampionship(g.snapshot,g.edition(),g.input,undefined,NOW).recommended.moves,[]);
});
function history():RaceCalibrationRow[]{
  return [1,2,3,4].flatMap(position=>[8,9,10,11,12].flatMap(gw=>Array.from({length:6},(_,i)=>({
    season:"2026-27",playerModel:MODEL,playerId:position*100+i+1,position,originGameweek:gw,targetGameweek:gw,
    forecastAt:new Date(Date.parse(deadline(gw))-3600000).toISOString(),settledAt:new Date(Date.parse(deadline(gw))+3*86400000).toISOString(),
    forecastSha256:"d".repeat(64),outcomeSha256:"e".repeat(64),projected:4,actual:i+1,
  }))));
}
test("shared simulated players cancel exactly and deterministic seed repeats",()=>{
  const f=fixture();f.input.maxTransfers=0;f.input.maxExpectedSacrifice=0;f.input.calibration=history();f.input.iterations=100;
  f.input.leagueSize=2;f.input.rivals=[{entryId:123,totalPoints:999,playerIds:[...f.input.squad.playerIds]}];
  const e=f.edition(1), a=planChampionship(f.snapshot,e,f.input,undefined,NOW), b=planChampionship(f.snapshot,e,f.input,undefined,NOW);
  assert.deepEqual(a,b);assert.equal(a.calibration.status,"conditional_bootstrap");assert.equal(a.hold.beatListedRivalsProbability,1);
  f.input.rivals[0]!.totalPoints=1000;
  assert.equal(planChampionship(f.snapshot,e,f.input,undefined,NOW).hold.beatListedRivalsProbability,0);
});
test("calibration leakage and duplicate observations are rejected; scarce history withholds odds",()=>{
  const f=fixture();f.input.maxTransfers=0;f.input.rivals=[{entryId:1,totalPoints:990,playerIds:[...f.input.squad.playerIds]}];f.input.calibration=history().slice(0,10);
  assert.equal(planChampionship(f.snapshot,f.edition(1),f.input,undefined,NOW).hold.beatListedRivalsProbability,null);
  f.input.calibration.push({...f.input.calibration[0]!});
  assert.throws(()=>planChampionship(f.snapshot,f.edition(1),f.input,undefined,NOW),/duplicate calibration/);
  f.input.calibration=history();f.input.calibration[0]!.forecastAt=deadline(8);
  assert.throws(()=>planChampionship(f.snapshot,f.edition(1),f.input,undefined,NOW),/lookahead/);
});
test("stale benchmark and false settled baseline fail closed",()=>{
  const f=fixture();f.input.top10kBenchmark={points:1100,endGameweek:18,source:"synthetic benchmark",asOf:"2026-12-18T00:00:00Z"};
  assert.throws(()=>planChampionship(f.snapshot,f.edition(),f.input,undefined,NOW),/benchmark/);
  delete f.input.top10kBenchmark;f.input.scoreBasis="settled";
  assert.throws(()=>planChampionship(f.snapshot,f.edition(),f.input,undefined,NOW),/unfinished/);
});

test("race agents cannot inject rival scores, forecasts or calibration evidence",async()=>{
  const {createFplRaceTool}=await import("./race-tool.js");
  let loaded=false;
  const tool=createFplRaceTool(async()=>{loaded=true;throw new Error("not reached");});
  assert.throws(()=>tool.validate?.({calibration:history()}),/Only race preferences/);
  const result=await tool.execute({top10kBenchmark:{points:1}} as never,{taskId:"test",agentId:"test"});
  assert.equal(result.ok,false);assert.equal(loaded,false);
});
test("own entry is not a rival; expected-point threshold prevents marginal transfer churn",()=>{
  const f=fixture(); f.input.rivals=[{entryId:f.input.entryId,totalPoints:1000,playerIds:[...f.input.squad.playerIds]}];
  assert.throws(()=>planChampionship(f.snapshot,f.edition(),f.input,undefined,NOW),/invalid or incomplete rival/);
  f.input.rivals=[];
  for(const row of f.doc.tables.player_fixture)if(row.player_id===17){row.fixture_expected_points=4.1;row.analytical_xpts=4.1;}
  for(const row of f.doc.tables.player_gameweek)if(row.player_id===17){row.gameweek_expected_points=4.1;row.analytical_xpts=4.1;}
  const result=planChampionship(f.snapshot,f.edition(1),f.input,undefined,NOW);
  assert.equal(result.recommended.moves.length,0);
});

test("genuine blanks remain zero and double fixtures sum minutes and points",()=>{
  const f=fixture();
  // Move team 1/2's GW17 fixture to GW18 and rebuild canonical rows, as if rescheduled.
  const moved=f.snapshot.fixtures.find(row=>row.id===170)!;moved.event=18;
  f.doc.tables.team_fixture.find(row=>row.fixture_id===170)!.gameweek=18;
  for(const row of f.doc.tables.player_fixture)if(row.fixture_id===170)row.gameweek=18;
  for(const row of f.doc.tables.player_gameweek){
    const p=f.snapshot.players.find(p=>p.id===row.player_id)!;
    if(p.teamId>2)continue;
    if(row.gameweek===17){row.coverage="blank";row.fixture_count=0;row.expected_minutes=0;row.analytical_xpts=0;row.gameweek_expected_points=0;}
    else{row.fixture_count=2;row.expected_minutes*=2;row.analytical_xpts*=2;row.gameweek_expected_points*=2;}
  }
  const edition=f.edition();assert.equal(edition.weeks.get(raceKey(1,17))?.points,0);
  assert.equal(edition.weeks.get(raceKey(1,18))?.minutes,160);
  assert.equal(edition.weeks.get(raceKey(1,18))?.points,8);
});
