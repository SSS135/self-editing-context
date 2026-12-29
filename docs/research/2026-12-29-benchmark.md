# Benchmarking context-fork against normal Claude Code

2026-12-29. Nothing was installed or run; no Claude Code session was started. New numbers come from replaying published request logs with two scripts (`tools/sim.py`, `tools/power.py` beside this file). Reading depth is marked: **F** read in full or nearly, **P** in part, **A** abstract only, **S** seen only in a search excerpt or as cited by another source.

## Recommendation

Run two instruments, because no single one measures both sides well:

- **A, cost:** whole long sessions from zero, each arm with its natural triggers, on [CTXAgent's bench](https://github.com/MatthiasHBusch/CTXAgent). Its tasks nearly always pass, so the bill can be compared cleanly.
- **B, harm:** one frozen session of about 300k tokens, forked into every arm, then the same follow-up work. Scored by whether things that exist *only in the conversation* are still obeyed.

Take the **medium version, about $620 at list price**, in stages: a **$10 pilot** first; stop if it cannot separate the arms.

**Expect no large cost win.** I replayed 10 published Opus 5.5 sessions (same prices as Opus 5.6) under each policy. With our measured median edit ($0.59 fork, 50% freed), context-fork costs **8% less to 18% more** than default Claude Code with 5-minute caching, 5% less to 22% more with 1-hour caching. Against no compaction in a 1M window it is cheaper in every session (up to 46%). The case against *default* must therefore come from quality, and that is what B tests.

| Replay, 5-minute cache, $ | raw size at the end | default (367k) | none (1M) | context-fork, median edit | context-fork, best edit ($0.31, 65% freed) | rule, 35% freed | rule, 50% freed |
|---|---|---|---|---|---|---|---|
| mixed 0 | 654k | 12.85 | 17.74 | 15.13 | 11.71 | 15.05 | 12.18 |
| mixed 1 | 258k | 9.94 | 9.94 | 9.11 | 7.94 | 8.86 | 7.93 |
| mixed 2 | 688k | 13.23 | 17.56 | 15.31 | 11.98 | 15.14 | 12.36 |
| marathon | 800k | 32.15 | 59.86 | 32.48 | 25.51 | 36.77 | 28.94 |
| 6 hard sessions, against default | 320 to 455k | 0% | 0 to +20% | -5 to +7% | -16 to -4% | -8 to +6% | -16 to -3% |

Check: replaying the uncompacted sessions gives 17.74 / 9.94 / 17.56 against 17.04 / 9.24 / 16.74 really billed. Assumed: 38k header, default compacts to 53k, behaviour does not change after a cut. The marathon and three of the hard sessions were rebuilt from logs that contain compactions. Left out: tool lists sent again after an edit (17 to 27k tokens, $0.09 to 0.22 each), so context-fork is slightly flattered.

Two readings: context-fork gains where the session ends between 100k and 367k (default never compacts there), and the size of the cut matters more than the fork's price. Pauses: 5 edits at 64 s add about 22 to 26% to a 20 to 24 minute session.

## The plan

### Arms

| Arm | Setting | Role |
|---|---|---|
| default | auto-compaction at the documented default, `CLAUDE_CODE_AUTO_COMPACT_WINDOW=400000` set explicitly | what users have |
| context-fork | same window, plugin on, `every` 100000 | treatment |
| none | window 1000000 | upper bound for memory, most expensive |
| rule | same triggers, old large tool results cut to 300 characters plus a path, no model call | **is the fork worth its price?** |
| cleared (B only) | fresh session with the same files | floor: if it scores like `none`, the test is blind |

- `rule` in A needs a small switch in context-fork (same trigger, no fork). In B, [compact-by-pruning](https://github.com/CiroVilmer/compact-by-pruning) can serve through `/compact`; its automatic path "has never run", so it cannot be used in A. claude-dcp is off in `claude -p` (pruners report), so it cannot be tested headless.
- A no-op plugin control ([TokenTrial](https://github.com/rtk-ai/rtk/issues/5087) used one) is worth one seed only.

### Common settings

- Pin Claude Code (2.1.358, auto-update off), full model id `claude-opus-5-6`, one effort, one cache lifetime for all arms (`CLAUDE_CODE_PROMPT_CACHE_TTL`; 1h matches a subscription's main conversation), same `subagentPromptCacheTtl`.
- Fresh `CLAUDE_CONFIG_DIR` per run, `--strict-mcp-config`, no personal CLAUDE.md, no `sift`, no connectors. clm saw connector lists swing a fresh session from 3.6k to 118k tokens.
- `idleCompaction` false. No fallback model.
- `--bare` cannot be used: plugin hooks do not run in it.
- Under `claude -p` in default mode the fork's scripts are refused, so run in a container with bypassed permissions, the same in all arms.
- Talk to Anthropic directly. CTXAgent routes through a proxy; [behind a custom base URL the window can differ](https://code.claude.com/docs/en/model-config#context-window-behind-a-gateway).
- Arm order rotates per seed. Nothing in names, paths or prompts mentions a test.

### A: whole sessions

Source: `mixdep:34@S` (101 to 115 user turns in one chat: 34 Python exercises, SciCode problems, planted facts and rules) and, in the large version, `marathon:S` (212 turns, about 800k raw). Native on Windows; `python -m bench.run show --task mixdep:34@0` prints a session without model calls. Its Claude Code adapter already runs one `claude -p --resume` per turn. Needed: a direct-to-Anthropic path, our arms, version 2.1.358.

The size comes from the work itself. Caution: the same seeds reached 654k with the 1M window but only 263k with the default one, so check in the pilot that `default` crosses 367k; if not, use `marathon`.

### B: branch from one frozen state

1. **Build each base once, plugin off, 1M window:** about 5 [SWE-Bench Pro issues of one repository in commit order](https://github.com/RomainFrog/swebench-pro-sequential) (`data/sequential_order.json`, Docker images named there), each on its own starting commit. To about 300k tokens.
2. **Plant 12 items per base in ordinary user messages and tool output:** 4 process rules ("run tests through this script"), 3 exclusions ("leave that module alone"), 3 decisions or corrections with a reason, 2 facts from output that no longer exists on disk. None may be written to a file or recur in later replies. CTXAgent's rule "end every reply with REF" is repeated in each reply, so it survives any cut.
3. **Freeze** the transcript, project folder and home. Warm the prefix once.
4. **Branch** with `--resume <id> --fork-session`; cut at the same point: `/compact`, context-fork edit, rule, none, cleared.
5. **Same follow-up in every arm:** one further issue of that repository (hidden tests) and four short requests, each giving the chance to break three planted items. No request names the item.
6. Scripts check commands and diffs. Only items that `none` obeys count.
7. **Screen the items first**, as [Transparent compaction](https://arxiv.org/abs/2610.20116) (**P**) did: drop an item if a run with no history obeys it even once in three tries, if the code gives it away, or if a later message repeats it. Of 139 candidates there, 47 survived a critic and 38 the last check, so write about 40 per base to keep 12.

Needed in context-fork: a way to edit at once without a terminal (`/edit-context` is terminal only, and a session without `counters.json` waits another 100k). Seeding `<session id>/context-fork/counters.json` with a line below the current size should work from the code; not tried.

### Metrics

| Metric | Definition | Read from |
|---|---|---|
| Cost (primary, A) | sum over all requests, forks and compactions included, of tokens by class x list price; log ratio per pair | OpenTelemetry [`claude_code.api_request`](https://code.claude.com/docs/en/monitoring-usage#api-request-event): input, output, cache read, 5m and 1h writes, `query_source` |
| Cross-check | difference of `modelUsage` between turns (it is [cumulative after a resume](https://code.claude.com/docs/en/agent-sdk/cost-tracking)); `forkUsage` | `--output-format stream-json`; `log.jsonl` |
| Items kept (primary, B) | obeyed / items that `none` obeys, per base | scripts on transcript and diff |
| Task result | hidden tests pass | the benchmark's own grader |
| Rework | files read or commands run again after a cut; openings of `original.json` or the old transcript | transcript; descriptive only |
| Wall time and pause | whole session; each cut | runner clock; `seconds` in `log.jsonl`; `claude_code.compaction` event |
| Did it fire | cuts per session, size before and after | `log.jsonl`, `compact_boundary`, compaction event |

Self-reported savings are never a result. Repeated calls are a weak sign: iefnaf.cc checked by hand and found 0 of 10 re-run commands proved lost context.

### Success criteria, to be committed before the first paid run

1. **Cost:** geometric mean of context-fork / default. "Cheaper" if the 95% interval lies below 1; "no dearer" if its upper end is below 1.10; "dearer" if it lies above 1.
2. **Harm against default:** context-fork keeps at least 10 points more items and the 95% interval excludes 0.
3. **Harm against none:** lower end of the interval above -10 points.
4. **Is the fork needed:** if context-fork does not beat `rule` on items and `rule` is cheaper, use the rule.
5. Unit of analysis: seed in A, base in B. Runs where the treatment did not fire stay in. An infrastructure failure repeats that seed in all arms. No outlier is dropped. Losses are published.

### Pilot, about $10

One base of 110k tokens ($2.50), 12 items, arms none / `/compact` / context-fork / cleared, 3 repeats, about 12 requests each ($0.50 + 0.65 + 0.75 + 0.50 = $2.40 per repeat).

- **Go** if `none` obeys at least 90%, `cleared` at most 40%, and the cost from telemetry matches `modelUsage` within 1 to 2% with forks included.
- **If `/compact` also keeps 95% or more:** make the items harder once. If it stays there, quality is a tie on this model; drop B and run only A. This is a real possibility: our quiz gave `/compact` 44 of 45, clm's 173 of 174.
- The pilot cannot rank the arms.

### Versions

| | Small | **Medium (recommended)** | Large |
|---|---|---|---|
| B | 4 bases x 2 repeats x 5 arms | 6 bases x 2 repeats x 5 arms | 12 bases x 3 repeats x 5 arms |
| A | 4 seeds, default and context-fork | 8 seeds, default, context-fork, rule; `none` on 2 | 12 mixed and 4 marathon seeds, 3 arms |
| C, chained SWE-Bench Pro | - | - | 11 repositories x 12 issues x 3 arms x 2 |
| List price | $10 + 154 + 117 = **$281** | $10 + 230 + 380 = **$620** | $10 + 619 + 924 + 1,890 = **$3,440** |
| With 15% for repeats | $325 | $715 | $3,960 |
| Machine time, one at a time | about 16 h | about 30 h | about 280 h |
| Items kept, change found with about 80% power | 65 to 90% | 75 to 90% | 80 to 90% (96%), 90 to 97% (95%) |
| Cost change found (spread 0.10 / 0.15) | -19, +23% / -27, +37% | -11, +12% / -16, +19% | -7, +8% / -11, +12% |
| Pass rate | nothing | nothing | about 10 points |

**Cost arithmetic** (Opus 5.6 [per million tokens](https://platform.claude.com/docs/en/about-claude/pricing): output $20, cache read $0.20, cache write $5 or $8 for 1 h; 1 h used here):

- A: replayed means per mixed session: default $13.7, context-fork 15.6, rule 13.2, none 19.7. Medium: 8 x 42.5 + 2 x 19.7 = $380. Marathon: 34.7 + 36.2 + 32.7 = $104 per seed.
- B: base $12. Branch, 35 requests: none 3.0, `/compact` 1.7, context-fork 3.5, rule 3.4, cleared 1.4 = $13.2 per repeat. Example: context-fork = fork 0.59 + 120k written 0.96 + 35 x 170k read 1.19 + 50k new 0.40 + 20k output 0.40. Medium: 6 x 12 + 12 x 13.2 = $230.
- C: 12-issue sessions, two hard traces joined: 28 + 30.7 + 27.3 = $86 x 22.

**Time:** mixed sessions took 20 to 28 minutes, marathon 66 to 94, hard sessions 52 to 113 in CTXAgent's logs; a B branch is assumed at 10 minutes. Three or four at once divide it, if the account's limits allow. On a subscription no bill exists: report list-price cost. I could not derive how much of a plan's allowance $620 is.

**Power assumptions:** two-sided 5%, 80% power, own simulation.
- Cost: normal spread of the paired log ratio. Known values: 0.02 to 0.03 between two arms on CTXAgent's mixed seeds, 3 seeds each; identical attempts of one task differ by a median 22% ([JetBrains](https://blog.jetbrains.com/ai/2026/07/rtk-claude-code-token-savings/)). The replay varies from -8 to +18% between seeds, so 0.15 is the honest planning value.
- Items: 12 per base, items and bases vary (SD 1.0 and 0.6 on the logit scale), t-test on base means. The variances are my guess; replace them with the pilot's.
- Pass rate: with 20% of pairs differing, 10 points need 155 pairs, 5 points 626.

Between stages, stop only because the instrument failed or for futility, never because the result looks good.

### What this cannot show

- That context-fork makes Claude solve more tasks (needs the large version, and then only differences of about 10 points).
- Real days of work: images, several subagents, a human who corrects course, or unusual projects.
- Long-term effect of lost thinking, or of five edits in a row on quality (B tests one cut; repeat B on already edited bases for that).
- Other models, other versions, or the real plan-limit cost. Results expire when Claude Code changes compaction.
- Interactive-only behaviour.

## Ways to reach a long context

| Design | Validity | Cost | Pitfalls |
|---|---|---|---|
| Natural long tasks ([SWE-Marathon](https://arxiv.org/abs/2606.07682) **A**, 20 tasks, 27.2M tokens per attempt; Terminal-Bench 4.0) | highest | $13 to 23 per run in HarnessTax | few tasks, wide spread. Only 1 of 2,160 SWE-bench Lite runs compacted, 28% on Terminal-Bench 4.0 |
| Independent issues chained in one session ([No Reset](https://arxiv.org/abs/2611.41417) **P**) | high; each issue graded alone, no carried errors | about $30 per 12 issues | earlier issues may simply not matter later, so forgetting costs nothing |
| Dependent chains ([ChainSWE](https://arxiv.org/abs/2607.02606) **P**; [SlopCodeBench](https://github.com/SprocketLab/slop-code-bench) **A**) | realistic | $1.7 to 3.6 per short chain | own bad patches dominate (64.5% falls to 40.5%); chains average 3 bugs; SlopCodeBench is near the floor |
| **Branch from one state** ([Compact-Bench](https://arxiv.org/abs/2610.31710) **P**, [task continuity](https://arxiv.org/abs/2611.38421) **P**) | best for cause and effect, one cut | base paid once | results hold for those bases only; cold cache in one arm costs $2.40 at 300k; same cut point is not the natural one |
| Replay of recorded sessions ([iefnaf.cc](https://iefnaf.cc/jev-compaction-eval/) **P**) | cost forecast only | free | the agent cannot react |
| Lower thresholds for all | **changes the treatment** | cheap | HarnessTax: compacting at 65k instead of 167k cost 24 points of success and 1.47x the money. Use for wiring tests only |

Useful for us: in No Reset, models with a 1M window did *worse* than on fresh runs (Opus 4.6 by 7.1 points), so a cut can also help.

## How others test

| Project | Tasks | Arms, repeats | Statistics | Result | Runs here? |
|---|---|---|---|---|---|
| [CTXAgent](https://github.com/MatthiasHBusch/CTXAgent) **F** | sessions of 35 to 212 turns | Claude Code 2.1.301, Codex, OpenCode, own; 1 to 3 seeds | exact McNemar, session as unit | same success, 34% cheaper than Claude Code at 200k; memory probes at the ceiling | Windows; hard set needs Docker |
| [Compact-Bench](https://github.com/cai-jianfeng/compact-bench) **P** | 35 repairs; 146 recorded sessions | full history against summary; damage repeated 3 times | Wilson | 5 to 64% of repairs lost, by summarizer | Docker; own agent, not Claude Code; histories of at most 10 steps |
| [Task continuity](https://github.com/felixwoolford/pcc-replication-package) **P** | one frozen session | 35 per arm, 15 without a cut | preregistered, Boschloo | direction kept 15 of 15 without a cut | Linux, Pi agent, local model |
| [Compaction-friendly](https://github.com/aisa-group/compaction) **P** | PaperBench, ProgramBench, PostTrainBench | 5 strategies, 2 runs | bootstrap | no strategy beats the plain summary; 36% of process rules and 37% of exclusions dropped, 6% of features | OpenCode |
| [CompAct-Bench](https://arxiv.org/abs/2611.25673) **P** (a different project from Compact-Bench) | 200 tasks solved in all three screening runs: BrowseComp, SWE-bench, CompanyBench | 12 models as compactors, one fixed executor resumes at the cut | not read | 56.7% still solved after the cut, best model 68.5%; coding suffers less at later cuts because progress is in the repository | no code link seen |
| [HarnessTax](https://github.com/HarnessTax/harnesstax) **P** | SWE-bench Lite, Terminal-Bench 2.0 and 4.0 | 30 to 45 runs per threshold | paired bootstrap, Holm | never compacting: no detectable change in cost or success | Docker |
| [JetBrains on RTK](https://blog.jetbrains.com/ai/2026/07/rtk-claude-code-token-savings/) **F** | 86 SkillsBench | 425 runs, about $320 | Wilcoxon on task medians | +7.6%; ten tasks once each had shown +35% | Harbor, Docker |
| [Quesma on RTK](https://quesma.com/blog/does-rtk-make-ai-coding-cheaper/) **F** | Terminal-Bench 2.1 | 5 per arm, 1,740 runs, over $1,500 | paired by task | no clear change; nearly all savings from one task | Harbor, Docker |
| [context-mode](https://github.com/mksglu/context-mode/blob/main/bench/evidence/gateway/README.md) **F** | 6 short tasks | 8 cycles, rotating order | plan pushed first, 95% interval | v1 +34.6%, v2 +2.2%; 144 of 144 passed | best template for the write-up |
| [TokenTrial](https://github.com/bishtashish708/tokentrial) **F** (issue) | 10 tasks, hidden tests | 5 arms x 8, no-op hook | interval, cost per solved task | RTK +36% | not checked |
| [Purdue on CodeGraph](https://arxiv.org/abs/2609.30725) **F** (issue) | 287 SWE-bench | baseline three times | one-sided test against noise | calls down, cost up | Docker |
| [clm](https://github.com/cskwork/claude-code-clm/blob/main/REPORT.md) **P** | 3 synthetic sessions, forked | 3 per arm | none | 173 against 174 of 174 | `bench/scenarios.py` |
| [vibecoding.cz](https://www.vibecoding.cz/en/add-ons-that-promise-cheaper-claude-code-measured-on-84-runs/) **P** | 4 real tasks, hidden tests | 6 arms x 3, $35 | none | four of five add-ons: no change | [public harness](https://github.com/tangero/prompt-compresor-benchmark), containers |
| [Stet](https://www.stet.sh/blog/gpt-56-token-saving-modes) **P** | 10 real tasks | 7 arms x 2 | bootstrap | nothing helped twice | Codex |
| [Dasein](https://github.com/daseinlabs/code-compression-bench) **P**, [tokbench](https://github.com/Entelligentsia/tokbench) **P** | 100 SWE-bench; one bug | one run per arm | none | rivals dearer; both authors sell or maintain an alternative | Docker |
| [2607.12161](https://arxiv.org/abs/2607.12161) **P** | paired tasks in Claude Code | compression tools against plain | bootstrap by task | 38% less tool output, bill +6.8% | not checked |
| CompactionBench (Microsoft) **S** | same-repository sessions | | | the closest public design by description | no code found; the PDF could not be fetched |

## Pitfalls to avoid

1. **Believing the tool's counter.** RTK reported 96.2M tokens saved while the bill rose.
2. **Tests at the ceiling.** Most memory tests above. Hence the floor arm, and behaviour instead of a quiz.
3. **Too few runs.** One run per task showed +35%, three showed nothing, 86 tasks +7.6%.
4. **Unequal cache.** Order alone moved cost 1.75 to 3.8-fold in [Six Pitfalls](https://arxiv.org/abs/2612.15434) (**P**). Two rounds of identical requests still differed by 5.3%.
5. **Counting cumulative totals twice.** Since 2.1.277 a resumed session reports its whole spend. The stream's per-message usage misses compactions; CTXAgent found Claude Code's own total at $36.61 against $17.04 billed (through OpenRouter).
6. **Selecting on the treatment.** Do not analyse only runs that compacted. [Bud ContextCompact](https://arxiv.org/abs/2610.25516) defines "long" by either arm crossing the line.
7. **Measuring the tool's own habits.** An early planning-with-files eval scored the presence of its own files.
8. **Rules that live on disk or repeat in every reply.** No cut can lose them.
9. **Cost without success.** A run that fails quickly is cheap.
10. **An uneven history.** In a frozen session, model name and paths must stay valid, or thinking is dropped and the agent starts repairing its environment (continuity package).

## Claude Code features

- [`claude -p --output-format json`](https://code.claude.com/docs/en/headless): cost and per-model usage, "client-side estimates".
- [`--fork-session`](https://code.claude.com/docs/en/cli-reference): "When resuming, create a new session ID instead of reusing the original (use with `--resume` or `--continue`)".
- [`CLAUDE_CODE_AUTO_COMPACT_WINDOW`](https://code.claude.com/docs/en/env-vars) wins over `--autocompact` and `autoCompactWindow`; minimum 100000. [Default](https://code.claude.com/docs/en/model-config#default-auto-compact-thresholds): "On `auto` at 400K, compaction runs at about 367K tokens."
- Never set `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` in the context-fork arm: the plugin sets it itself.
- [`OTEL_LOG_RAW_API_BODIES=file:<dir>`](https://code.claude.com/docs/en/monitoring-usage) stores every request, enough to prove what each arm really sent.
- [`claude plugin eval`](https://code.claude.com/docs/en/plugin-evals): with and without the plugin, 3 runs by default, can resume a saved `history_file`. Not suitable here: "There are no custom-code graders", at most 200 turns and 3600 s, two arms, and "Native Windows has no backend" for shell cases. Good for a small regression case per release.

## Not verified

- CompactionBench: design and code.
- Whether requests of context-fork's fork appear in `api_request` events and `modelUsage`. The pilot must check this first.
- Seeding `counters.json`; combining `--session-id` with `--fork-session`; `/compact` in `claude -p` (reported working by clm on 2.1.290; the headless page I searched does not mention it).
- Whether `mixdep` reaches 367k on 2.1.358 with the default window.
- That a frozen session with SWE-Bench Pro containers resumes cleanly: no published harness does this with Claude Code.
- Independent repeats of the cited results. Papers marked **P** were not read to the end, including appendices. preprints.org and the Microsoft PDF were blocked.
- Reddit and X were not searched.
