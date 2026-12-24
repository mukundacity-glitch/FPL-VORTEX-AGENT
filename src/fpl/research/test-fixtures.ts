import { freshChipInventory } from "../rules.js";
import type { FplDataSnapshot, FplPlayer, FplPosition, SquadState } from "./types.js";

export function player(id: number, position: FplPosition, teamId: number, boost = 0): FplPlayer {
  return {
    id, webName: `P${id}`, teamId, position, price: position === 1 ? 4.5 : position === 2 ? 5 : position === 3 ? 6.5 : 7,
    totalPoints: 24 + boost, minutes: 450, starts: 5, form: 4.2 + boost / 20, pointsPerGame: 4.8 + boost / 25,
    selectedByPercent: 10 + id / 2, chanceOfPlayingNextRound: 100, status: "a", transfersInEvent: 1000 + boost * 50,
    transfersOutEvent: 500, expectedGoals: position >= 3 ? 1.8 + boost / 20 : 0.3, expectedAssists: 1.0 + boost / 30,
    expectedGoalInvolvements: position >= 3 ? 2.8 + boost / 15 : 0.8 + boost / 30, expectedGoalsConceded: 4.5,
    cleanSheets: 2, saves: position === 1 ? 18 : 0, bonus: 3 + boost / 10, defensiveContribution: position === 1 ? 0 : 5 + boost / 10,
    epNext: 4.5 + boost / 15, news: "",
  };
}

export function snapshot(): FplDataSnapshot {
  const players: FplPlayer[] = [];
  let id = 1;
  const add = (position: FplPosition, count: number) => { for (let i = 0; i < count; i += 1) { players.push(player(id, position, ((id - 1) % 5) + 1, id > 15 ? 18 : i)); id += 1; } };
  add(1, 3); add(2, 7); add(3, 7); add(4, 5);
  const teams = Array.from({ length: 6 }, (_, index) => ({ id: index + 1, name: `Team ${index + 1}`, shortName: `T${index + 1}`, strength: 3 }));
  const fixtures = [5, 6, 7].flatMap((gw, offset) => [
    { id: gw * 10 + 1, event: gw, teamHome: 1, teamAway: 2, difficultyHome: 2, difficultyAway: 4, kickoffTime: null, started: false, finished: false },
    { id: gw * 10 + 2, event: gw, teamHome: 3, teamAway: 4, difficultyHome: 3, difficultyAway: 3, kickoffTime: null, started: false, finished: false },
    { id: gw * 10 + 3, event: gw, teamHome: 5, teamAway: 6, difficultyHome: 4 - Math.min(offset, 1), difficultyAway: 2 + Math.min(offset, 1), kickoffTime: null, started: false, finished: false },
  ]);
  return {
    fetchedAt: "2026-10-05T20:00:00Z", players, teams, fixtures,
    gameweeks: [
      { id: 4, name: "GW4", deadlineTime: "", isCurrent: true, isNext: false, finished: true },
      { id: 5, name: "GW5", deadlineTime: "", isCurrent: false, isNext: true, finished: false },
      { id: 6, name: "GW6", deadlineTime: "", isCurrent: false, isNext: false, finished: false },
      { id: 7, name: "GW7", deadlineTime: "", isCurrent: false, isNext: false, finished: false },
    ],
  };
}

export function squadState(data: FplDataSnapshot): SquadState {
  const choose = (position: FplPosition, count: number) => data.players.filter((p) => p.position === position).slice(0, count).map((p) => p.id);
  const playerIds = [...choose(1, 2), ...choose(2, 5), ...choose(3, 5), ...choose(4, 3)];
  return { playerIds, bank: 8, freeTransfers: 1, chips: freshChipInventory(), sellingPrices: Object.fromEntries(data.players.filter(p=>playerIds.includes(p.id)).map(p=>[p.id,p.price])) };
}
