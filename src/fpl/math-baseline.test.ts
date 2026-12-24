import assert from "node:assert/strict";
import test from "node:test";
import { ChipPlanner } from "./chip-planner.js";
import { FplProjectionEngine } from "./projection-engine.js";
import { LineupOptimizer } from "./lineup-optimizer.js";
import { FplMonteCarloSimulator } from "./simulator.js";
import { TransferOptimizer } from "./transfer-optimizer.js";
import type { HorizonProjection, LineupPlan } from "./types.js";
import { snapshot, squadState } from "./test-fixtures.js";

/* Phase 1 characterization: intentionally failing TODOs document known defects.
 * Remove TODO only when the corresponding algorithm is repaired. */
test("audit: zero transfer limit must not generate paid or free moves", { todo: "baseline defect: maxTransfers=0 ignored" }, () => {
  const data = snapshot(); const squad = squadState(data);
  const projections = new FplProjectionEngine().projectHorizon(data, [5, 6, 7]);
  const plans = new TransferOptimizer().optimize(data, squad, projections, 0);
  assert.ok(plans.every(plan => plan.moves.length === 0));
});
test("audit: roll must remain an explicit candidate", { todo: "baseline defect: no roll candidate" }, () => {
  const data = snapshot(); const squad = squadState(data);
  const projections = new FplProjectionEngine().projectHorizon(data, [5, 6, 7]);
  const plans = new TransferOptimizer().optimize(data, squad, projections, 2);
  assert.ok(plans.some(plan => plan.moves.length === 0));
});
test("audit: unconditional xPts must be preserved in simulation mean", { todo: "baseline defect: availability applied twice" }, () => {
  const data = snapshot();
  const base = new FplProjectionEngine().projectPlayer(data, data.players[0]!, 5);
  const projection = { ...base, expectedMinutes: 45, expectedPoints: 4, standardDeviation: 0 };
  const result = new FplMonteCarloSimulator().simulate(projection, 20000, 42);
  assert.ok(Math.abs(result.mean - 4) < 0.1, "mean=" + result.mean);
});

function controlledProjections(points: Readonly<Record<number, number>>, gameweeks = [5]): HorizonProjection[] {
  const data = snapshot();
  return new FplProjectionEngine().projectHorizon(data, gameweeks).map(p => {
    const value = points[p.playerId] ?? 8;
    return { ...p, weightedPoints: value * gameweeks.length, riskAdjustedPoints: value * gameweeks.length,
      gameweeks: p.gameweeks.map(g => ({ ...g, expectedPoints: value, risk: 0, ceiling: value, standardDeviation: 0 })) };
  });
}

test("audit: bench-only upgrade must not be credited as starting XI points", {todo: "baseline defect: entire squad player value counted"}, () => {
  const data = snapshot(); const squad = squadState(data);
  data.players[2]!.teamId = 6;
  const projections = controlledProjections({1: 10, 2: 0, 3: 2});
  const plan = new TransferOptimizer(undefined, {maxPlans: 1000}).optimize(data, squad, projections, 1)
    .find(p => p.moves[0]?.outPlayerId === 2 && p.moves[0]?.inPlayerId === 3);
  assert.ok(plan, "legal reserve goalkeeper substitution must be considered");
  const optimizer = new LineupOptimizer();
  const baseline = optimizer.optimize(data, squad.playerIds, projections, 5).expectedPoints;
  const after = optimizer.optimize(data, plan.resultingPlayerIds, projections, 5).expectedPoints;
  assert.equal(after, baseline);
  assert.equal(plan.expectedGain, after - baseline - plan.pointsHit);
});

test("audit: unverified selling price cannot fund a claimed feasible transfer", {todo: "baseline defect: market price substituted"}, () => {
  const data = snapshot(); const initial = squadState(data);
  const squad = {...initial, bank: 0, sellingPrices: {}};
  const projections = controlledProjections({1: 2, 2: 0, 3: 12});
  const plans = new TransferOptimizer(undefined, {maxPlans: 1000}).optimize(data, squad, projections, 1);
  assert.ok(plans.every(p => p.moves.length === 0), "no exact selling prices are available");
});

test("audit: cheaper incoming player must remain eligible when top-scoring candidates exceed budget", {todo: "baseline defect: score-only pool cutoff"}, () => {
  const data = snapshot(); const s = squadState(data);
  // The 13 available defenders consist of 12 expensive players and one feasible upgrade.
  const extra = Array.from({length: 12}, (_, i) => ({...data.players[3]!, id: 100+i, teamId: 6, price: 12}));
  const cheap = {...data.players[3]!, id: 112, teamId: 6, price: 5};
  data.players.push(...extra,cheap);
  const projections = controlledProjections({4: 0});
  const template = projections.find(p=>p.playerId===4)!;
  for (const p of [...extra, cheap]) {
    const v = p.id === 112 ? 12 : 15;
    projections.push({...template,playerId:p.id,weightedPoints:v,riskAdjustedPoints:v,
      gameweeks:template.gameweeks.map(g=>({...g,playerId:p.id,expectedPoints:v,ceiling:v}))});
  }
  const squad = {...s, bank: 0, sellingPrices:Object.fromEntries(s.playerIds.map(id=>[id,data.players.find(p=>p.id===id)!.price]))};
  const plans = new TransferOptimizer(undefined, {maxPlans:1000}).optimize(data,squad,projections,1);
  assert.ok(plans.some(p=>p.moves.some(m=>m.outPlayerId===4 && m.inPlayerId===112)));
});

test("audit: chip schedule maximizes joint known gains rather than greedy first pick", {todo: "baseline defect: greedy assignment"}, () => {
  const data = snapshot(); const s = squadState(data);
  const squad = {...s, chips:{firstHalf:{wildcard:1,free_hit:1,triple_captain:0,bench_boost:0},secondHalf:s.chips.secondHalf}};
  const lineups: LineupPlan[] = [5,6].map(gameweek=>({gameweek,starters:[],bench:[],captainId:1,viceCaptainId:2,expectedPoints:0}));
  const plan = new ChipPlanner().plan({squad, gameweeks:[5,6],lineups,projections:[],
    wildcardGainByGameweek:{5:10,6:9},freeHitGainByGameweek:{5:8,6:1}});
  assert.equal(plan.schedule.reduce((sum,p)=>sum+p.expectedGain,0),17);
});

test("audit: transfer plan gain must include a new captain's additional points", {todo: "baseline defect: captain change omitted"}, () => {
  const data = snapshot(); const squad = squadState(data);
  data.players[2]!.teamId=6;
  const projections = controlledProjections({1:8,2:1,3:12});
  const result = new TransferOptimizer(undefined,{maxPlans:1000}).optimize(data,squad,projections,1);
  const plan=result.find(p=>p.moves[0]?.outPlayerId===2 && p.moves[0]?.inPlayerId===3);
  assert.ok(plan);
  const lineup=new LineupOptimizer();
  const before=lineup.optimize(data,squad.playerIds,projections,5);
  const after=lineup.optimize(data,plan.resultingPlayerIds,projections,5);
  assert.equal(after.captainId,3);
  assert.equal(plan.expectedGain,after.expectedPoints-before.expectedPoints-plan.pointsHit);
});
