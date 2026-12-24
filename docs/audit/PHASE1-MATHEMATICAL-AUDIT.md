# Phase 1 — mathematical baseline (24 December 2026)

**Scope: audit only. No production code or workflows changed; no forecast activated.**

## Immutable sources

- Agent main: `80e92e3e49ab8d459f25a61cf33e410a1e4745a9`; audit PR original head `dc2331371aa0d3f34f907e5512631e6e2fa5ff59`; [CI 51642035887](https://github.com/mukundacity-glitch/FPL-VORTEX-AGENT/actions/runs/51642035887) succeeded on the original head. Local Node 24.24 / existing package manifest: typecheck, build, test passed with 42 pass + 3 TODO; seven duplicate success tests were consolidated (35 unique passing tests). Eight characterization TODO failures now reproduce on the unchanged algorithms.
- Data main `b5d1c7f2ac6e08d7a887b93b8db164ee4880feaa`; V6 candidate `441af34f959830d9317bbeaf5141b14411fed2eb`. Production consumer and engine policy explicitly disable release/migration. No legacy fallback is authorized. The main contract permits 12 hours, and the owner's production consumer freshness cap of 8 hours is stricter; enforce the stricter cap at cutover, not via a silent fallback.
- V6 `validate.py` independently reran: 5/5 tests; 15,709 matched player-fixture values, 230 team fixtures, 683 provisional GW16 players. Recomputed players/team numeric content exactly equals the archived pre-deadline output; metadata now adds two cutoff fields, changing the digest, so never substitute the regenerated file for the original receipt.

## Reproduced defects

| Gate | Baseline evidence | Required correction |
|---|---|---|
| Zero transfer limit | Generates moves even at maxTransfers=0 | Return roll only |
| Roll baseline | No candidate with zero moves | Always include explicit roll, even outside top-N |
| Simulation mean | True unconditional 4 xPts at 45 xMins simulated as 1.9946 | Do not thin unconditional xPts by minutes a second time; use calibrated conditional/fixture distribution only |
| Bench-only transfer | +2 on reserve GK although XI/captain total unchanged | Compare actual lineup and captain contribution; bench autosubs only with validated probabilities |
| Selling price | Missing exact prices, zero bank, yet transfer claimed feasible | Do not label unsupported actions affordable; require exact sale data or verified conservative bound |
| Candidate pool | 12 expensive DEF ahead of affordable upgrade; feasible move excluded | Preserve budget-flexible candidates; quantify pruning; exhaustive small-squad oracle |
| Joint chips | Greedy 11 points, joint schedule 17 | Optimize inventory, mutual exclusion, expiry jointly; explicitly model transfer interactions |
| Captain gain | Bench-to-captain move misvalued (11 vs 8 lineup delta) | Compare whole lineups, never raw squad sum |

All eight tests are intentionally TODO on the unchanged audit branch. They must be mandatory passing tests in the repair PR, not ignored in a release decision.

## Historical replay, independently executed

`replay_v6_history.py` runs V6 calculations on GW2–15 (GW1 initialization), from pinned archive `7d3a8082...`. It neutralizes missing historical injuries, selects eligibility from prior rows only, excludes inconsistent prior team attribution, uses only earlier matches for venue goal shrinkage, uses canonical V6 FDR, and compares paired six-week means. 9,198 matched player-rounds over 14 origins; 3,530 regular (180+ previous minutes). See `v6-history-replay.json` for each fold and excluded coverage. Not identical to the original 9,267-row V3/V4.6/V6 comparison because the origin team context differs. The original test needs the private V4.6 notebook with SHA-256 `c209a76c86254c176f8bcbae1bce78c15fcc239adbbfd258ccc705771371505f` and historical provider inputs. No substitute/invented V4 data used. The fixed GW15 roster's positions and clubs are retrospective, as is the target fixture slate; no claim of a true prospective rolling test. No official historical ep_next in the supplied archive.

| Paired metric | 6-week mean | V6 component |
|---|---:|---:|
| xPts MAE (all) | 1.22731 | 1.15503 |
| xPts RMSE (all) | 2.30080 | 2.15995 |
| xMins MAE (all) | 13.39900 | 12.68613 |
| xMins RMSE (all) | 24.55257 | 24.33558 |
| Regular xPts MAE | 2.31182 | 2.22322 |
| Regular xMins RMSE | 31.67724 | 31.90454 |

Original candidate probability benchmark reran on the refreshed pinned GW15 archive: identical numerical metrics across all folds (only archive provenance digest changed), 2,766 held-out player-rounds, start Brier .24949 → .16741, 10+ Brier .03183 → .03160, 15+ Brier .00396 → .00406 (worse). This is an empirical research baseline, not production calibration of V6 distributions.

## Independent, out-of-selection GW16 holdout

`score_v6_gw16.py` scores the immutable [forecast committed 18 Dec at 20:55 UTC](https://github.com/mukundacity-glitch/MY-FPL-DATA/commit/0e082971ad93f32b4b58216a2d8ce93fb1a29bb7), pre-deadline 19 Dec 11:00 UTC, against the [24 Dec settled archive](https://github.com/mukundacity-glitch/MY-FPL-DATA/commit/b5d1c7f2ac6e08d7a887b93b8db164ee4880feaa). Source gzip hashes, roster code/IDs, all ten fixture joins, deadline and settlement checked. All 683 forecasts matched; 3 subsequently added players excluded (not predicted). Results in `v6-gw16-holdout.json`.

| Paired metric | 6-week mean | V6 pre-deadline |
|---|---:|---:|
| xPts MAE | 1.12665 | 1.04411 |
| xPts RMSE | 2.14565 | 2.13589 |
| xMins MAE | 13.38995 | 11.16252 |
| xMins RMSE | 23.58830 | 21.56308 |
| Regular xPts MAE (365) | 1.94886 | 1.79940 |

Appearance predicted 38.05%, observed 45.39%, Brier 0.10069; 60+ predicted 28.26%, observed 29.87%, Brier 0.10152. One holdout is insufficient for calibrated rank probability, distribution covariance, chip or transfer decision performance. Repeated independent archived pre-deadline origins and opponent cohorts needed. Do not select chips on archive examples or claim improvements against paid tools without comparable data.

## Remaining release blockers

- The exact original all-version replay cannot be executed without the private notebook; retrospective V6 component replay and the independent GW16 holdout are available above. No assertion that the incomplete comparison was rerun.
- Forecast release policy remains disabled; canonical predictor requires independently verified published edition, provenance, season/GW, schema, hashes, freshness, fixture/roster identity and both blank/double and missing/pending coverage. Consumer must not invent recommendations or switch to unreleased forecasts.
- V6 probability and bonus candidates are experimental; maintain no claim of calibrated rank or joint distribution until historical and prospective evidence. Start from whole-plan lineup/hit/FT accounting, then evaluate chip interactions and decision regret on actual histories.
- Preserve all existing production workflows and schedules; no user team changes. Draft audit PR is not an activation PR.
