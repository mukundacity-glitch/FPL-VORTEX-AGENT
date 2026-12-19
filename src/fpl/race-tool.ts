import type { ToolDefinition } from "../tools/types.js";
import type { FplDataSnapshot } from "./types.js";
import type { RaceEdition } from "./race-edition.js";
import { planChampionship, type RaceInput, type RaceReport } from "./race-planner.js";

export type RacePreferences = Pick<RaceInput,"maxTransfers"|"allowHits"|"maxExpectedSacrifice"|"minimumTransferGain"|"iterations"|"seed">;
const ALLOWED = new Set(["maxTransfers","allowHits","maxExpectedSacrifice","minimumTransferGain","iterations","seed"]);
function preferences(input:unknown):RacePreferences {
  if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).some(k=>!ALLOWED.has(k)))
    throw new Error("Only race preferences are accepted; manager observations, forecasts, benchmark and calibration must come from the trusted source.");
  return input as RacePreferences;
}
/** The operator's trusted source fixes all observations and model evidence. An
 * LLM can choose preferences only, not inject a fake input or file path. */
export function createFplRaceTool(source: () => Promise<{ snapshot:FplDataSnapshot;edition:RaceEdition;input:RaceInput }>): ToolDefinition<RacePreferences,RaceReport> {
  return {
    name:"fpl.race",
    description:"Private research only: compare legal hold/transfer/captain candidates with the configured MY-FPL-DATA edition, manager observations and optional sourced top-10K horizon benchmark. Accepts preferences only (maxTransfers, allowHits, maxExpectedSacrifice, minimumTransferGain, iterations, seed). No transfers are executed.",
    permissions:["read","network"],
    validate:preferences,
    async execute(input) {
      try {
        const opts=preferences(input);
        const {snapshot,edition,input:observations}=await source();
        return {ok:true,data:planChampionship(snapshot,edition,{...observations,...opts})};
      }
      catch(error){return {ok:false,error:error instanceof Error?error.message:"Race analysis failed."};}
    }
  };
}
