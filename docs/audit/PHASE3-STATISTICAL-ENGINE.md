# Phase 3 — canonical statistical metrics and probability integrity (24 December 2026)

Phase 1 and 2 main merge `5eb5778eb82f2d9b589fd598cbde85a147509ae5` consolidated the isolated challenger. Combined-tree CI and post-main CI succeeded (61/61); no incumbent runtime/configuration was switched. This Phase 3 branch adds only research modules, tests, additive exports and audit evidence. No publishing, schedule, credential, user-account or production forecast changes. No unapproved V6 release. No third-party projections or new dependencies.

## Canonical metric contract

`export_v6_metric_contract.py` reads the actual pinned MY-FPL-DATA V6 candidate `441af34f959830d9317bbeaf5141b14411fed2eb` via `metrics.open_bank` with original SHA-256 source and historical clock. `readCanonicalResearchMetrics` accepts the immutable export, checks exact player-team-fixture-gameweek joins, two matching team sides and WDL probabilities, FDR range and decomposition, all player-week completeness, true blank/double fixture coverage and xPts/xMins/xG/xA aggregation. It exposes existing fixture xPts, minutes, goals, assists, xGI, CS probability, appearance/60+, expected bonus, DEFCON/discipline (separately labeled), xPts/90 or null if no minutes, and canonical team goal/FDR/CS/WDL metrics. It copies xPts rather than adding components, respecting the original adjustment semantics. It neither infers missing metrics nor treats historical exports as live. No unsupported nonpenalty xG, fixture-specific starting probability, calibrated DEFCON probability, full BPS/odds or rank exposure is fabricated.

Real archived GW16–20 export SHA256 `0a3ebe8b6aa39b39a08c3db17754ae514af6c112167cec5688d55e1a4aee12b8`: **683 players, 3,415 player-gameweeks/fixture rows, 100 team-fixture sides**, all verified aggregation/identities. However 250 fixture rows across the horizon violate minute/event probability bounds; risk fields are flagged and joint risk is explicitly unavailable. The verified xPts is not discarded, distorted or multiplied by availability. See `phase3-metric-contract-report.json`.

## Independent probability review

Pinned historical review `7d3a8082...`, GW10–15 (2,766 matched player-weeks), reran upstream V6 start and points/covariance candidate programs. Start Brier .16741 → .13850 vs previous empirical start; score PMF CRPS 1.15859 → 1.15746; paired covariance residual-product MSE 77.22608 → 75.36530 (855 disjoint earlier-fixture proxy pairs, not actual prospective joint squad covariance). Exact fold details in `phase3-start-review.json` and `phase3-points-review.json`.

`phase3_v6_risk_holdout.py` independently replays fixed risk candidates against the original predeadline V6 GW16 xPts/minutes and settled official archive. All 683 archive rows matched; prior-appeared cohort 467, cold-start coverage excluded explicitly. V6 points forecasts were issued before GW16; candidate risk code was evaluated retrospectively, not a prospectively issued risk forecast. Start-only Brier .16046 → .12938 (previous empirical vs separate V6 candidate). Conditioned PMF reconciled each of 467 canonical xPts; CRPS 1.14157 → 1.11006, but log loss 1.77356 → 1.81924 (worse); coverage 91.65% → 88.22%. Appearance and 60+ actual Brier etc and reliability bins are in `phase3-risk-holdout.json`. **144/467 independent start chances exceed archived appearance, and 50/683 archive minute-event marginal triplets violate feasible expectations.** Cannot combine these blindly. Previous-GW top-50 sample EO is not the user's target 10k joint field; rank calibration withheld.

## Coherent minutes candidate centralized in MY-FPL-DATA

[Hub PR #48](https://github.com/mukundacity-glitch/MY-FPL-DATA/pull/48), exact head `11dff8850e8668fc512d2f265e7b67d570bb30bd`. Candidate opt-in, no production bank changes, prior-only empirical (minute, start) states tilted to reconcile exact existing unconditional xMins. After conditioning both event ordering and expectation bounds hold. Hub 52 research tests passed locally and [actual CI](https://github.com/mukundacity-glitch/MY-FPL-DATA/actions/runs/51649082623). See central [report](https://github.com/mukundacity-glitch/MY-FPL-DATA/blob/11dff8850e8668fc512d2f265e7b67d570bb30bd/research/v6/JOINT_MINUTES.md).

| Brier (lower better) | Historical GW10–15 reference | Joint | GW16 reference | Joint |
|---|---:|---:|---:|---:|
| Start | .13850 | .15413 | .12938 | .12067 |
| Any playing minutes | .17066 | .13832 | .14297 | .11926 |
| 60+ minutes | .18193 | .15944 | .14848 | .13331 |

Zero joint coherence violations; appearance and 60+ improved, start Brier mixed and start log loss worsened. **No model promotion**. Exact xMins at 0/90 can force overconfident distributions; further joint minutes calibration on timestamped forward origins and actual availability is required. Single-fixture only until the hub provides valid attributed multi-fixture outcomes. No V1–5 production fallback.

## Paired action risk integration (research only)

`evaluatePairedRisk` scores the SAME declared scenario outcomes for a fixed move plan and roll baseline. Uses legal autosubs/vice/chip payoff, subtracts each hit once, validates probabilities, matching gameweek/player IDs and exact marginal xPts mean. Reports expected net/discounted gain, empirical weighted 80% range, P(beats/ties/loses vs roll). No assumption of normality or independent resampling. P(exceeding cohort next GW) and P(reaching target by horizon) are available only for supplied timestamped identified matching cohort and cutline-growth scenarios; unrelated or missing field outcomes return null. These are scenario-conditioned research probabilities, **not calibrated live estimates**. No arbitrary low-ownership bonus or guaranteed green arrows. Real target cohort and prospective joint minutes/returns/covariance require verified separate evidence.

Agent 68/68 tests passed locally (61 merged + 7 new tests), including actual metric joining/blanks/doubles and probability mismatch, complete paired scenarios, rank target cohort guard, hit and negative outcomes, and production-path isolation. Main unchanged by this branch until subsequent review. No workflow changes.

## Remaining before production promotion / Phase 4

Calibrated prospective joint availability + points, current V6 release contract and maximum 8-hour freshness remain blockers. Current hub contract is draft-only; do not substitute new experimental fields or stale forecasts. Next optimizer work should compare bounded transfer/search against an exact restricted oracle, widen 5–10-GW scenario search safely, generate WC/FH candidate squads jointly with normal transfers and valid state, review transfer regret on actual immutable manager states (not simulated prices), and integrate only verified cohort rank exposure. Phase 3 delivers testable statistical contracts and research evidence, not a verified live prediction or full rank model.
