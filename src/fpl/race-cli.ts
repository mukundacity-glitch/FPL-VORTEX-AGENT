import { readFile, stat } from "node:fs/promises";
import { FplApiClient } from "./fpl-api-client.js";
import { readRaceEdition } from "./race-edition.js";
import { planChampionship, type RaceInput } from "./race-planner.js";

async function main():Promise<void>{
  const [directory,inputPath,model,horizonText]=process.argv.slice(2);
  if(!directory||!inputPath||!model)throw new Error("Usage: npm run fpl:race -- <verified-edition-dir> <private-input.json> <expected-player-model-id> [horizon=8]");
  if((await stat(inputPath)).size>64*1024*1024)throw new Error("Race input exceeds size limit.");
  const input=JSON.parse(await readFile(inputPath,"utf8")) as RaceInput;
  const snapshot=await new FplApiClient().snapshot();
  const edition=await readRaceEdition(directory,snapshot,model,horizonText===undefined?8:Number(horizonText));
  const result=planChampionship(snapshot,edition,input);
  process.stdout.write(JSON.stringify(result,null,2)+"\n");
}
main().catch((e:unknown)=>{process.stderr.write((e instanceof Error?e.message:"Race analysis failed.")+"\n");process.exitCode=1;});
