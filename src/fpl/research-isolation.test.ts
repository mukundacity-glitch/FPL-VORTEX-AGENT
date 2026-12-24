import assert from "node:assert/strict";
import test from "node:test";
import { TransferOptimizer, ResearchTransferOptimizer, LineupOptimizer, ResearchLineupOptimizer, FplVortexIntelligence, ResearchFplVortexIntelligence } from "../public-api.js";
import { TransferOptimizer as IncumbentTransfer } from "./transfer-optimizer.js";
import { LineupOptimizer as IncumbentLineup } from "./lineup-optimizer.js";
import { FplVortexIntelligence as IncumbentIntelligence } from "./fpl-intelligence.js";

test("research challenger stays opt-in; incumbent public exports do not switch",()=>{
  assert.equal(TransferOptimizer,IncumbentTransfer);assert.notEqual(TransferOptimizer,ResearchTransferOptimizer);
  assert.equal(LineupOptimizer,IncumbentLineup);assert.notEqual(LineupOptimizer,ResearchLineupOptimizer);
  assert.equal(FplVortexIntelligence,IncumbentIntelligence);assert.notEqual(FplVortexIntelligence,ResearchFplVortexIntelligence);
});
