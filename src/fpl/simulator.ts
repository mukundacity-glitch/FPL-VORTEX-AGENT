import type { PlayerProjection, SimulationSummary } from "./types.js";

function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => { state += 0x6d2b79f5; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function gaussian(next: () => number): number {
  const u1 = Math.max(next(), 1e-12); const u2 = next();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}
function percentile(values: readonly number[], p: number): number { const index = Math.min(values.length - 1, Math.max(0, Math.round((values.length - 1) * p))); return values[index] ?? 0; }

export class FplMonteCarloSimulator {
  public simulate(projection: PlayerProjection, iterations = 5000, seed = 202627): SimulationSummary {
    const next = rng(seed ^ projection.playerId ^ projection.gameweek);
    const values: number[] = [];
    // Research-only sensitivity distribution. xPts is already unconditional; xMins is
    // not P(appearance). Do not multiply by it again or clip negative FPL returns.
    // Antithetic draws preserve the supplied unconditional mean without sample bias.
    const n = Math.max(100, Math.floor(iterations));
    if (!Number.isFinite(n) || !Number.isFinite(projection.expectedPoints) || !Number.isFinite(projection.standardDeviation) || projection.standardDeviation < 0) throw new Error("Invalid sensitivity inputs");
    for (let i = 0; i + 1 < n; i += 2) {
      const delta = gaussian(next) * projection.standardDeviation;
      values.push(projection.expectedPoints + delta, projection.expectedPoints - delta);
    }
    if (n % 2) values.push(projection.expectedPoints);
    values.sort((a, b) => a - b);
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    return {
      playerId: projection.playerId, gameweek: projection.gameweek, mean, calibrated: false, method: "unconditional_gaussian_sensitivity",
      p10: percentile(values, 0.10), p50: percentile(values, 0.50), p90: percentile(values, 0.90),
      haulProbability: values.filter((v) => v >= 10).length / values.length,
      blankProbability: values.filter((v) => v < 2).length / values.length,
    };
  }
}
