import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { FplDataSnapshot } from "./types.js";

export interface RaceWeek { playerId: number; gameweek: number; points: number; minutes: number; fixtureCount: number; }
export interface RaceEdition {
  source: "MY-FPL-DATA";
  scope: "private_research_only";
  season: string; startGameweek: number; deadline: string; calculatedAt: string;
  playerModel: string; engineCommit: string; providerCommit: string; forecastSha256: string; runId: string; runAttempt: string;
  gameweeks: number[];
  weeks: ReadonlyMap<string, RaceWeek>;
}
export const raceKey = (player: number, gw: number): string => `${player}:${gw}`;
const MAX_AGE = 12 * 60 * 60 * 1000;
const MAX_BYTES = 256 * 1024 * 1024;
const DIGEST = /^[a-f0-9]{64}$/u;
const COMMIT = /^[a-f0-9]{40}$/u;
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(`Race edition: ${message}`);
}
function obj(v: unknown): Record<string, unknown> {
  check(v !== null && typeof v === "object" && !Array.isArray(v), "expected object"); return v as Record<string, unknown>;
}
function rows(v: unknown): Record<string, unknown>[] {
  check(Array.isArray(v), "expected table"); return v.map(obj);
}
function integer(v: unknown): number { check(typeof v === "number" && Number.isSafeInteger(v) && v > 0, "invalid identity"); return v; }
function numeric(v: unknown, low: number, high: number): number {
  check(typeof v === "number" && Number.isFinite(v) && v >= low && v <= high, "invalid metric"); return v;
}
function time(v: unknown): number {
  check(typeof v === "string" && /(?:Z|[+-]\d{2}:\d{2})$/u.test(v) && Number.isFinite(Date.parse(v)), "invalid timestamp"); return Date.parse(v);
}
function stable(v: unknown): string {
  if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
  if (v !== null && typeof v === "object") return "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + stable(obj(v)[k])).join(",") + "}";
  return JSON.stringify(v) ?? "undefined";
}
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-7 + 1e-9 * Math.max(Math.abs(a), Math.abs(b));

/** Consumer-side checks for the metrics this research path uses. The upstream
 * pinned consumer/current.py must first download and verify the entire edition.
 * No production activation, model computation, or silent legacy fallback. */
export function parseRaceEdition(raw: Buffer, receiptValue: unknown, snapshot: FplDataSnapshot,
  expectedPlayerModel: string, horizon = 8, now = new Date()): RaceEdition {
  check(raw.length <= MAX_BYTES && raw.length > 0, "invalid edition size");
  check(expectedPlayerModel.trim().length > 0, "explicit expected player model required");
  check(Number.isInteger(horizon) && horizon >= 1 && horizon <= 12, "horizon must be 1–12");
  const at = now.getTime();
  check(Number.isFinite(at), "invalid clock");
  const capturedSnapshot = time(snapshot.fetchedAt);
  check(capturedSnapshot <= at && at - capturedSnapshot <= 60 * 60 * 1000, "stale official snapshot");
  const receipt = obj(receiptValue);
  check(receipt.schema_version === 1 && receipt.scope === "verified_live_draft_no_consumer_activation", "unsupported receipt scope");
  const digest = createHash("sha256").update(raw).digest("hex");
  check(digest === receipt.forecast_sha256, "checksum mismatch");
  const doc = obj(JSON.parse(raw.toString("utf8")) as unknown);
  const meta = obj(doc.metadata); const tables = obj(doc.tables);
  check(meta.scope === "fresh_draft_forecast_no_model_promotion", "unsupported edition scope");
  for (const k of ["season", "start_gameweek", "through_gameweek", "calculated_at", "target_deadline", "provider_commit", "selected_math"])
    check(meta[k] !== undefined && stable(meta[k]) === stable(receipt[k]), `receipt mismatch: ${k}`);
  check(stable(meta.official_source_sha256) === stable(receipt.source_sha256), "official source mismatch");
  const hashes = obj(receipt.source_sha256);
  check(Object.keys(hashes).length > 0 && Object.values(hashes).every(v => typeof v === "string" && DIGEST.test(v)), "invalid source hashes");
  check(typeof receipt.engine_commit === "string" && COMMIT.test(receipt.engine_commit), "missing engine commit");
  check(typeof receipt.provider_commit === "string" && COMMIT.test(receipt.provider_commit), "missing provider commit");
  check(typeof receipt.run_id === "string" && /^[1-9]\d*$/u.test(receipt.run_id) && typeof receipt.run_attempt === "string" && /^[1-9]\d*$/u.test(receipt.run_attempt), "missing run identity");
  const selected = obj(meta.selected_math);
  check(selected.player_forecast === expectedPlayerModel, "model identity does not match the explicitly requested model");
  const calculated = time(meta.calculated_at); const deadline = time(meta.target_deadline);
  check(calculated <= at && at < deadline && at - calculated <= MAX_AGE, "stale or expired forecast");
  const upcoming = snapshot.gameweeks.filter(g => time(g.deadlineTime) > at).sort((a,b) => time(a.deadlineTime) - time(b.deadlineTime));
  const first = upcoming[0]; const gw1 = snapshot.gameweeks.find(g => g.id === 1);
  check(first && gw1, "missing official next deadline or season");
  const year = new Date(time(gw1.deadlineTime)).getUTCFullYear();
  const season = `${year}-${String((year + 1) % 100).padStart(2,"0")}`;
  check(meta.season === season && meta.start_gameweek === first.id && time(first.deadlineTime) === deadline && meta.through_gameweek === 38, "official season/gameweek/deadline mismatch");
  const gameweeks = upcoming.slice(0,horizon).map(g => g.id);
  check(gameweeks.every((gw,i) => gw === first.id + i), "noncontiguous planning horizon");
  const wanted = new Set(gameweeks);
  const officialPlayers = new Map(snapshot.players.map(p => [p.id,p]));
  const roster = new Map<number,number>();
  for (const row of rows(doc.roster)) {
    const id = integer(row.player_id); const team = integer(row.team_id);
    check(!roster.has(id), "duplicate roster player"); roster.set(id,team);
  }
  for (const key of ["player_fixture","player_gameweek","player_horizon","team_fixture"]) {
    check(rows(tables[key]).length === obj(receipt.rows)[key], `table count mismatch: ${key}`);
  }
  const fixtures = new Map(snapshot.fixtures.filter(f => f.event !== null && wanted.has(f.event)).map(f => [f.id,f]));
  const teamFixtures = new Set<number>();
  for (const row of rows(tables.team_fixture)) {
    const id = integer(row.fixture_id); const gw = integer(row.gameweek);
    if (!wanted.has(gw)) continue;
    const official = fixtures.get(id);
    check(official && official.event === gw && official.teamHome === row.home_team_id && official.teamAway === row.away_team_id && !teamFixtures.has(id), "fixture identity mismatch");
    teamFixtures.add(id);
  }
  check(teamFixtures.size === fixtures.size, "incomplete official fixture coverage");
  const fixtureKeys = new Set<string>(); const totals = new Map<string,{points:number;minutes:number;ids:Set<number>}>();
  for (const row of rows(tables.player_fixture)) {
    const id = integer(row.player_id), fid = integer(row.fixture_id), gw = integer(row.gameweek);
    if (!wanted.has(gw)) continue;
    const official = fixtures.get(fid), team = roster.get(id);
    check(official && official.event === gw && team !== undefined && (team === official.teamHome || team === official.teamAway), "player-fixture identity mismatch");
    const pair = raceKey(id,fid); check(!fixtureKeys.has(pair), "duplicate player fixture"); fixtureKeys.add(pair);
    const points = numeric(row.fixture_expected_points,-20,200);
    check(close(points,numeric(row.analytical_xpts,-20,200)), "fixture xPts disagreement");
    const minutes = numeric(row.expected_minutes,0,90);
    const key = raceKey(id,gw); const sum = totals.get(key) ?? {points:0,minutes:0,ids:new Set<number>()};
    sum.points += points; sum.minutes += minutes; sum.ids.add(fid); totals.set(key,sum);
  }
  const weeks = new Map<string,RaceWeek>(); const seen = new Set<string>();
  for (const row of rows(tables.player_gameweek)) {
    const id = integer(row.player_id), gw = integer(row.gameweek); if (!wanted.has(gw)) continue;
    const key = raceKey(id,gw); check(!seen.has(key) && roster.has(id), "duplicate or unknown player-week"); seen.add(key);
    const player = officialPlayers.get(id); const team = roster.get(id);
    // Changed/missing players are unavailable, not zeros or guessed joins.
    if (!player || player.teamId !== team) continue;
    check(["complete","blank","pending"].includes(String(row.coverage)), "invalid coverage");
    if (row.coverage === "pending") continue;
    const expectedFixtures = [...fixtures.values()].filter(f => f.event === gw && (f.teamHome === team || f.teamAway === team));
    const total = totals.get(key) ?? {points:0,minutes:0,ids:new Set<number>()};
    check(row.fixture_count === expectedFixtures.length && total.ids.size === expectedFixtures.length && expectedFixtures.every(f => total.ids.has(f.id)), "incomplete player-week fixtures");
    check((row.coverage === "blank") === (expectedFixtures.length === 0), "blank coverage mismatch");
    const points = numeric(row.analytical_xpts,-20 * expectedFixtures.length,200 * expectedFixtures.length);
    const minutes = numeric(row.expected_minutes,0,90 * expectedFixtures.length);
    check(close(points,total.points) && close(minutes,total.minutes) && close(points,numeric(row.gameweek_expected_points,-20 * expectedFixtures.length,200 * expectedFixtures.length)), "weekly totals disagree");
    weeks.set(key,{playerId:id,gameweek:gw,points,minutes,fixtureCount:expectedFixtures.length});
  }
  check(weeks.size > 0, "no usable player weeks");
  return {source:"MY-FPL-DATA",scope:"private_research_only",season,startGameweek:first.id,deadline:String(meta.target_deadline),calculatedAt:String(meta.calculated_at),playerModel:expectedPlayerModel,engineCommit:receipt.engine_commit,providerCommit:receipt.provider_commit,forecastSha256:digest,runId:receipt.run_id,runAttempt:receipt.run_attempt,gameweeks,weeks};
}

export async function readRaceEdition(directory: string, snapshot: FplDataSnapshot, expectedPlayerModel: string, horizon = 8): Promise<RaceEdition> {
  const file = join(directory,"current-predictions.json");
  const receiptFile = join(directory,"receipt.json");
  check((await stat(file)).size <= MAX_BYTES && (await stat(receiptFile)).size <= 1024 * 1024, "oversized edition files");
  const [raw,receipt] = await Promise.all([readFile(file),readFile(receiptFile,"utf8")]);
  return parseRaceEdition(raw,JSON.parse(receipt) as unknown,snapshot,expectedPlayerModel,horizon);
}
