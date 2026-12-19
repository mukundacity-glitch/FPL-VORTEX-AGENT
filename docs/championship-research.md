# Championship research — mini-league and top 10K

**Private, opt-in research; not a model promotion or automatic consumer cutover.**
This path is separate from `fpl.analyze`, the web experience, publication and
existing workflow schedules. Do not use FPLai/fplcopilot forecasts as inputs.
Do not silently substitute another model, including a prior VORTEX version.

## Source and operation

1. Read the current MY-FPL-DATA consumer catalog and engine policy. Confirm the
   exact selected forecast model, engine commit, current run and its allowed scope.
   V6 cannot be called released solely because it exists on a candidate branch.
2. From a reviewed/pinned MY-FPL-DATA checkout, use its authorized read-only
   `consumer/current.py --output /private/current-edition` with existing read
   credentials. It verifies run provenance, receipt, artifact and metrics
   checksums before staging. No token or manager data belongs in this repository.
3. Build this package with `npm run build`. Supply private local input:
   `npm run fpl:race -- /private/current-edition /private/race.json EXPECTED_MODEL_ID 8`.
   The exact model ID must match the edition receipt; no default model or fallback.
   This command writes a report to stdout only. Do not post it publicly.
4. For programmatic use, call `readRaceEdition` then `planChampionship`, or register
   `createFplRaceTool` in an authorized tool runtime with a trusted source closure that supplies the complete private RaceInput. The agent may only set decision preferences, not evidence.
   The tool has no credentials, arbitrary-path access or transfer execution.
   Do not register it as a public API or enable scheduled production activation.

The additional reader checks the SHA-256 of the raw JSON, receipt metadata,
age, official next deadline and season, model identity, roster and fixture joins,
weekly xPts/xMins sums, genuine blank vs pending coverage. These checks supplement,
not replace, the upstream verification. The latest contract reviewed during
implementation identifies a draft only; production release and V6 cutover were
not authorized. Do not treat a model ID, receipt checksum alone or a unit test
as proof of predictive accuracy.

## Private input contract

- `squad`: existing SquadState (15 IDs, bank in £m, exact sellingPrices for all
  owned players, freeTransfers, firstHalf/secondHalf chip inventories).
- `entryId` (your own entry, excluded from rivals), `totalPoints`, `pointsThroughGameweek`, `scoreBasis` (`settled` or
  `live_provisional`), `scoresAsOf` (timezone-aware ISO time). Score through
  the round before the next deadline. All manager scores must share the same
  basis, cutoff and source. If GW is ongoing, remaining current-GW outcomes
  are not forecast by this tool; rerun after settlement.
- `rivals`: array of entryId, totalPoints, playerIds (15 confirmed squad IDs).
  Include the full league if comparing every rival; `leagueSize` includes you.
  Partial rivals are explicitly not title odds. Future rival lineups and
  captains are projected from fixed squads by expected points.
- Optional `top10kBenchmark`: source, asOf, endGameweek, points. Must be a
  **projected points threshold at this horizon's end**, independently verified,
  not today's rank cutoff. This is a fixed benchmark, not a simulated overall field.
  If unavailable, omit it; the report withholds that probability.
- Optional `calibration`: individual model-matched, same-season archive errors.
  Use only verified pre-origin-deadline forecasts and settled official target
  outcomes from the master archive/evaluation. Each record is RaceCalibrationRow:
  season, playerModel, playerId, position (1–4), originGameweek, targetGameweek,
  forecastAt, settledAt, forecastSha256, outcomeSha256, projected, actual.
  The planner checks cutoff/identity and duplicates; the operator must verify
  archived bytes against digests before constructing records. It requires at least
  five historical origins and 30 observations for every lead/position pool.
  These conservative research thresholds are not statistical validation.
- Optional `maxTransfers` 0–2 (default 2), `allowHits` default false,
  `maxExpectedSacrifice` 0–3 points (default 1 over the horizon),
  `minimumTransferGain` 0–5 net points per transfer (default 1, expected-points mode), `iterations`
  100–5000 (default 1000), integer `seed`. Missing sales prices -> hold only.

## Decision logic

Enumerate hold plus feasible single/double moves from a bounded candidate pool
(top eight canonical horizon scorers and three cheapest per position), checking
unique players, exact tenths-of-million budget, position/club limits, available
FTs and hit cost. Optimize actual weekly starting XI and captain rather than the
sum of 15 players; re-rank close first-GW captain alternatives. The search is
bounded, not a guarantee of the globally optimal multi-week transfer sequence.
Retain hold and disclose candidate gains versus hold.

When validated historical observations are supplied, draw centered residuals
by forecast lead and position using a fixed seed; the same player/GW outcome
is shared by all rivals and candidates. Blank weeks stay zero. Compare the
resulting horizon total to listed rivals and to the supplied benchmark. Among
plans within the expected-points sacrifice bound, prioritize the joint
conditional outcome (or the single available objective). Without evidence,
maximize expected points after hits and preserve FTs for marginal upgrades. Ordinary ownership is never treated as
effective ownership or awarded a novelty bonus. Projected rival exposure is
labeled as a hypothetical multiplier, not observed future EO.

Probabilities are **conditional scenario frequencies**, not validated chances
of becoming champion or reaching top 10K. Fixed squads, no automatic subs, no
correlated team/fixture outcomes, no evolving field, no future rival transfers
and chips limit realism. Triple Captain/Bench Boost marginal opportunities are
reported separately, not an optimal chip schedule. Wildcard/Free Hit and
full-season sequential action optimization require additional validated work.
Before promoting any strategy, use chronological walk-forward replay of real
archived deadline-available forecasts, compare expected-point and realized
decision utility against hold and the incumbent, and measure calibration on
held-out seasons/gameweeks. No production or predictive improvement is claimed
without those gates.
