# Long coding sessions with Self-Editing Context 1.0.0

Claude Code 2.1.358, 400,000-token setting, plugin [5405a57](https://github.com/SSS135/self-editing-context/commit/5405a572207670e5f0493231cb8e8b779e65a73c). [Session data (CSV)](2026-12-31-sessions.csv) includes unrounded costs, durations, test counts and patch hashes.

## Coding results

Each cell gives **default → mod**. Each pair started at the same commit and received the same prompts in the same order. Opus and Sonnet were version 5.6, Haiku 5.5. Low and High refer to reasoning effort, including the editing fork.

| Project | Model and effort | New tests passed | Existing tests passed | Cost at list prices | Minutes | Summaries → edits |
|---|---|---:|---:|---:|---:|---:|
| Dask | Opus Low | 89 → 93 of 105 | 3,414 → 3,415 of 3,415 | $8.82 → $9.17 | 96 → 56 | 0 → 1 |
| Dask | Sonnet High | 19 → 16 of 105 | 3,414 → 3,414 of 3,415 | $6.96 → $5.85 | 208 → 118 | 1 → 1 |
| Dask | Haiku High | 12 → 12 of 105 | 3,414 → 3,414 of 3,415 | $3.24 → $3.58 | 58 → 93 | 1 → 1 |
| DVC | Opus Low | 49 → 49 of 133 | 662 → 662 of 662 | $13.44 → $12.73 | 102 → 88 | 1 → 1 |
| DVC | Sonnet High | 47 → 49 of 133 | 662 → 662 of 662 | $11.58 → $10.75 | 192 → 100 | 2 → 2 |
| DVC | Haiku High | 29 of 133 → install failed | 662 of 662 → install failed | $4.41 → $2.61 | 55 → 34 | 1 → 1 |
| Conan | Opus High | 50 → 52 of 72 | 632 → 631 of 635 | $36.80 → $32.77 | 357 → 254 | 4 → 4 |

**Haiku High on DVC.** The modded patch required `fsspec>=2021.10.1` but kept `gcsfs==2021.10.0`, which requires `fsspec==2021.10.0`. Installation failed three times in each of two fresh containers. This is a failed submission, not a zero test score or a saving for equivalent work.

**Conan** had the most context reductions. Opus High passed two more new tests and one fewer existing test with the mod. On **Dask**, the four extra Opus Low passes came from one indexing behavior implemented before the first edit. Default Opus Low never compacted. The Sonnet locking difference also appeared before compaction. These differences tell us little about what the editor remembered.

## Haiku High on DVC: retry

We reran only the mod in a fresh conversation and workspace, with the same starting commit and 30 prompts. Haiku got no information about the failed install. This time it updated both `gcsfs` and `s3fs` alongside `fsspec`. All three installed at `2021.10.1` in two fresh containers.

Both grades gave **28 of 133 new tests and 662 of 662 existing tests**. The only test the original default patch passed and the retry missed was `tests/func/test_ls.py::test_ls_repo_with_new_path_dir`. The retry passed no new tests that default missed.

The retry cost **$3.37** at list prices and took **34.0 minutes**, with no timeouts. Its one edit took 73 seconds and reduced the context from 340,907 to 130,665 tokens. We kept the original failure in the table and left the retry out of the paired totals and CSV because we did not rerun default.

## How much do the exclusions matter?

Each row narrows the previous one. Changes compare sums before rounding. A negative percentage means less cost or time with the mod. Counts are test outcomes across runs, so a test run on three models counts three times.

| Pairs included | Pairs | Cost change | Time change | New tests passed | Existing tests passed |
|---|---:|---:|---:|---:|---:|
| All, including the installation failure | 7 | -9.1% | -30.4% | Not comparable | Not comparable |
| Both patches installed | 6 | -7.4% | -30.0% | 266 → 271 of 653 | 12,198 → 12,198 of 12,204 |
| Both sessions reduced context | 5 | -8.8% | -28.7% | 177 → 178 of 548 | 8,784 → 8,783 of 8,789 |
| Neither session timed out | 4 | -8.0% | -24.6% | 158 → 162 of 443 | 5,370 → 5,369 of 5,374 |

Two default Dask requests reached the 40-minute timeout: Opus Low prompt 1 and Sonnet High prompt 8. Time sums the duration of each prompt, including tool calls and timeouts. Sessions ran concurrently, so this is not wall-clock time for the experiment. Machine load and tool latency varied. Costs come from API telemetry for the recorded sessions, including editing forks and native compactions, excluding grading and superseded attempts.

## Size and duration of edits

All 11 edits in the original seven comparisons, including Haiku on DVC. Sizes come from `tokensBefore` and the next `size after` in the plugin log. These are token counts, not the percentage of characters shown in chat.

| Project | Model and effort | Tokens before → after, in order | Seconds per edit |
|---|---|---|---|
| Dask | Opus Low | 349,416 → 42,273 | 33 |
| Dask | Sonnet High | 335,285 → 41,226 | 56 |
| Dask | Haiku High | 342,848 → 146,055 | 66 |
| DVC | Opus Low | 365,468 → 44,785 | 30 |
| DVC | Sonnet High | 340,657 → 43,395; 340,515 → 42,120 | 47, 53 |
| DVC | Haiku High | 344,492 → 61,760 | 76 |
| Conan | Opus High | 350,958 → 55,120; 347,526 → 50,905; 342,114 → 68,096; 362,376 → 74,697 | 28, 45, 41, 34 |

The median of the individual reductions was 85.4% (range 57.4% to 87.9%). The median edit took 45 seconds. A smaller context does not tell us whether the missing information mattered.

## How the runs were scored

This is a local adaptation of CompactionBench using three SWE-EVO releases, not a reproduction of the published scores. Each session got one changelog item per prompt, sorted by pull request number, in a single working directory. We checked the model, plugin version and presence or absence of `trim_context` at startup and on resume.

| Project | Release | Starting commit | Prompts per session |
|---|---|---|---:|
| Dask | 2023.6.0 to 2023.6.1 | `c456e24` | 21 |
| DVC | 2.8.1 to 2.8.2 | `f8bf4a4` | 30 |
| Conan | 2.0.14 to 2.0.15 | `2fb4dc9` | 43 |

The grader dropped changes to test directories and files touched by the test patch, applied the SWE-EVO tests and reinstalled the project. Tests ran offline. New tests had to fail on the starting code and pass on the reference fix. Existing tests had to pass on the reference. All scored patches gave the same eligible test outcomes in two fresh containers. **For the paired comparison we generated one patch per setting and graded it twice.** That checks the grader, not how much Claude varies between runs.

The development containers had no network. The host shell could still reach the network. A review of tool calls found package downloads and version checks, but no evidence of fetching the target solutions.

## Earlier retention tests

These used **0.5.0**, then called context-fork, with Opus 5.6 High. Each side resumed the same saved history and reduced it once. A third comparison kept the first message and filled the remaining space with the newest text, matching the edited text's length approximately. These tests measured what remained in the conversation, not whether Claude used it later.

| Measure | Default | Mod | First message + recent text |
|---|---:|---:|---:|
| ConPact: first-message rule retained | 21 of 25 | 25 of 25 | 25 of 25 |
| Compact-Bench: mean share of details retained verbatim | 20.7% | 24.4% | 21.7% |

- **ConPact SWE-Natural:** 25 of 126 sessions sampled. A blind Opus 5.6 judge answered three times per result, with majority vote. All rules were in the first message. Four pairs differed (two-sided exact McNemar p = 0.125). We did not run the compliance probe.
- **Compact-Bench:** 21 of 25 sampled pairs yielded results. The API blocked both sides of the other four. We counted exact matches for details such as paths and error strings, averaged per session. A paraphrase counts as a miss. The mod kept about 1.9 times as much text on average as the default. Its advantage was 3.7 percentage points over default (paired bootstrap 95% interval +0.3 to +7.3), but 2.7 points over the length-matched control (−2.2 to +7.0).

Both samples used seed `20261230`. The control results leave open how much of the difference came from keeping more text rather than choosing better text.

## Earlier coding runs

Opus 5.6 High, 400k window. These runs used older versions and are separate from the 1.0.0 totals. The Dask and DVC scores count new tests. Flipt counts SWE-Bench Pro issues solved in one session.

| Task | Default | Mod 0.5.0 | Default cost | Mod cost |
|---|---:|---:|---:|---:|
| Dask | 88 of 105 | 89 of 105 | $13.04 | $14.76 |
| DVC | 49 of 133 | 49 of 133 | $16.02 | $17.22 |
| Flipt | 12 of 12 | 12 of 12 | $12.29 | $12.80 |

Both sides passed all eligible existing tests on Dask and DVC. Flipt also scored 12 of 12 with 0.4.1 ($13.84). For other early experiments see the [follow-up work pilot](2026-12-29-benchmark-pilot.md), [Open Library](2026-12-29-benchmark-chain1.md) and [vuls](2026-12-29-benchmark-chain2.md).
