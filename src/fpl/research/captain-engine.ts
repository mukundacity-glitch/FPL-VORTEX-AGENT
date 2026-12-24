import type { CaptainCandidate, FplDataSnapshot, HorizonProjection } from "./types.js";

export type CaptainMode = "balanced" | "upside" | "differential";

export class CaptainEngine {
  public rank(snapshot: FplDataSnapshot, starterIds: readonly number[], projections: readonly HorizonProjection[], gameweek: number, mode: CaptainMode = "balanced"): CaptainCandidate[] {
    const playerMap = new Map(snapshot.players.map((p) => [p.id, p]));
    const projectionMap = new Map(projections.map((p) => [p.playerId, p]));
    return starterIds.map((playerId): CaptainCandidate | null => {
      const player = playerMap.get(playerId);
      const projection = projectionMap.get(playerId)?.gameweeks.find((p) => p.gameweek === gameweek);
      if (!player || !projection) return null;
      // Rank by unconditional expected points. No uncalibrated ownership reward.
      // Rank-aware modes require a verified paired cohort scenario model.
      return { playerId, expectedPoints: projection.expectedPoints, ceiling: projection.ceiling, risk: projection.risk, captainScore: projection.expectedPoints };
    }).filter((candidate): candidate is CaptainCandidate => candidate !== null)
      .sort((a, b) => b.captainScore - a.captainScore || (projectionMap.get(b.playerId)?.gameweeks.find(p=>p.gameweek===gameweek)?.expectedMinutes??0)-(projectionMap.get(a.playerId)?.gameweeks.find(p=>p.gameweek===gameweek)?.expectedMinutes??0) || a.playerId-b.playerId);
  }
}
