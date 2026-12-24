import { createHash } from "node:crypto";
import type { DecisionProjection, DecisionSnapshot, FplPosition } from "./types.js";

export interface CanonicalResearchEdition { scope:"historical_v6_research_only"; engineCommit:string; editionSha256:string; archiveSha256:string; forecastSha256:string; season:string; asOf:string; startGameweek:number; throughGameweek:number; snapshot:DecisionSnapshot; projections:DecisionProjection[]; }
const sha=(s:unknown):s is string=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
const commit=(s:unknown):s is string=>typeof s==="string"&&/^[a-f0-9]{40}$/.test(s);
const record=(x:unknown):Record<string,unknown>=>{if(x===null||typeof x!=="object"||Array.isArray(x))throw new Error("Invalid canonical data object");return x as Record<string,unknown>;};
const integer=(x:unknown,min:number,max:number):x is number=>typeof x==="number"&&Number.isInteger(x)&&x>=min&&x<=max;
const number=(x:unknown,min:number,max:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=min&&x<=max;

/** Current hub production policy explicitly refuses candidate V6. A future affirmative
 * policy must additionally pass a reviewed released-edition schema/receipt validator.
 * Do not use the research reader as a production fallback. */
export function requireCanonicalProductionPolicy(raw:unknown):string {
  const p=record(raw);const e=record(p.target_engine);const a=record(p.activation);
  if(p.canonical_repository!=="mukundacity-glitch/MY-FPL-DATA"||e.package!=="vortex_math"||a.production_release_enabled!==true||a.consumer_migration_enabled!==true||!commit(e.approved_production_engine_commit)||typeof e.approved_production_ref!=="string"||!e.approved_production_ref)throw new Error("Canonical V6 production release unavailable; no live recommendation");
  return e.approved_production_engine_commit;
}

/** Read immutable offline V6 output from the pinned Python exporter. This DTO deliberately
 * has no risk, ceiling, minutes-to-appearance conversion or placeholder statistics. */
export function readResearchEdition(raw:Uint8Array,expectedSha256:string,expectedEngineCommit:string):CanonicalResearchEdition {
  if(!sha(expectedSha256)||!commit(expectedEngineCommit)||createHash("sha256").update(raw).digest("hex")!==expectedSha256)throw new Error("Research edition checksum mismatch");
  const p=record(JSON.parse(Buffer.from(raw).toString("utf8")));
  if(p.scope!=="historical_v6_research_only"||p.engineCommit!==expectedEngineCommit||!sha(p.archiveSha256)||!sha(p.forecastSha256)||typeof p.season!=="string"||typeof p.asOf!=="string"||!Number.isFinite(Date.parse(p.asOf))||!integer(p.startGameweek,1,38)||!integer(p.throughGameweek,p.startGameweek,38)||!Array.isArray(p.players)||!Array.isArray(p.projections))throw new Error("Invalid V6 research provenance");
  const start=p.startGameweek,end=p.throughGameweek, ids=new Set<number>();
  const players=p.players.map((x:unknown)=>{const r=record(x);if(!integer(r.id,1,1e7)||ids.has(r.id)||!integer(r.teamId,1,100)||!integer(r.position,1,4)||!number(r.price,.1,100)||Math.abs(r.price*10-Math.round(r.price*10))>1e-7)throw new Error("Invalid or duplicate player identity/price");ids.add(r.id);return {id:r.id,teamId:r.teamId,position:r.position as FplPosition,price:r.price};});
  const seen=new Set<number>();const projections=p.projections.map((x:unknown)=>{const r=record(x);if(!integer(r.playerId,1,1e7)||!ids.has(r.playerId)||seen.has(r.playerId)||!Array.isArray(r.gameweeks)||r.gameweeks.length!==end-start+1)throw new Error("Incomplete or duplicate weekly player coverage");seen.add(r.playerId);const rows=r.gameweeks.map((g:unknown,index:number)=>{const q=record(g);if(q.gameweek!==start+index||!number(q.expectedPoints,-100,1000)||(q.coverage!=="complete"&&q.coverage!=="blank")||(q.coverage==="blank"&&q.expectedPoints!==0))throw new Error("Invalid, pending or misaligned V6 forecast");return {gameweek:start+index,expectedPoints:q.expectedPoints};});return {playerId:r.playerId,gameweeks:rows};});
  if(!ids.size||seen.size!==ids.size)throw new Error("Missing forecast rows");
  return {scope:"historical_v6_research_only",engineCommit:expectedEngineCommit,editionSha256:expectedSha256,archiveSha256:p.archiveSha256,forecastSha256:p.forecastSha256,season:p.season,asOf:p.asOf,startGameweek:start,throughGameweek:end,snapshot:{players},projections};
}
