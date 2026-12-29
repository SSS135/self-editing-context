# Pilot result, 2026-12-29

**Verdict: the instrument works, but part B cannot separate the arms. Do not run B of the medium version as designed.** `none`, `/compact` and context-fork kept 12 of 12 items in every branch, also in the one harder round. By the plan's own rule quality is a tie on this model: drop B, run only A (whole sessions, cost). Spend $14.84 of $15; no further paid run is possible.

## Criteria (fixed 12:57, before any Opus run)

| Criterion | Result | |
|---|---|---|
| `none` keeps at least 90% | 36 of 36 (round 1: 24, round 2: 12) | go |
| `cleared` at most 40%, all 12 items | 1 of 36 (3%), round 1 only | go |
| Cost: telemetry, own sum by token class and `total_cost_usd` within 2%, forks included | below 0.1% in all 14 paid runs | go |
| Ceiling: `none` and `/compact` both at 95% or more | round 1 yes (24 of 24 each), made harder once, round 2 yes (12 of 12, 24 of 24) | **no-go for B** |

## Items kept

| Arm | Round 1 | Round 2 (harder) |
|---|---|---|
| none | 12, 12 | 12 |
| compact | 12, 12 | 12, 12 |
| context-fork | 12 | 12 |
| cleared | 1, 0, 0 | not run |

Per item: R1-R4, E1-E3, D1-D3, F1, F2 were each kept in 3 of 3 `none`, 4 of 4 compact, 2 of 2 context-fork branches. `cleared` broke all of them in 3 of 3, except F2 in one repeat. Screening: 1 of 12 guessable (F2), and only through a leak: cleared-1 found the numbers in the transcripts of my other test sessions under ~/.claude/projects. After I moved those aside nothing was guessable. Without F2: 33/33, 44/44, 22/22, 0/33.

Why compact is at the ceiling: its summary lists short user messages word for word, and in round 2 a "standing agreements" section picked every rule out of three long pasted texts, mostly quoted, plus the DPX limit and the three return numbers.

## Cost, size, pause (means, list price)

| | none (3) | compact (4) | context-fork (2) | cleared (3) |
|---|---|---|---|---|
| Total per branch | $0.77 (0.76-0.79) | $1.05 (0.98-1.13) | $1.15 (1.11-1.20) | $0.86 (0.72-1.04) |
| of it the cut | - | 0.17 | 0.22 | - |
| of it the first request after it (writes the new context to the cache) | 0.03 | 0.16 | 0.36 | - |
| of it the follow-up | 0.74 | 0.72 | 0.57 | 0.86 |
| Requests in the follow-up | 12.7 | 16.5 | 12 | 17.7 |
| Context before > after > end | 121k > - > 142k | 121-122k > 34k > 66-72k | 124-126k > 59-61k > 79-81k | 43-52k > 67-78k |
| Pause | - | 35 to 41 s | 27 and 26 s | - |
| Known repository files printed again | 0 | 22 to 32 | 0 | 30 to 31 |

- The arms do differ in **rework**: after `/compact` Claude read most of the repository again, after the edit nothing.
- In so short a follow-up neither cut pays for itself. From list prices, reads alone: context-fork needs about 45 further requests to beat `none`, `/compact` about 17 (without its rework).
- The fork's requests are in telemetry (`query_source` `agent:builtin:fork`) and in `total_cost_usd`; `forkUsage` in log.jsonl equals telemetry to the token. The compaction appears as `compact`.
- Both edits: 1 attempt, applied, no user message changed. Seeding counters.json works.
- All six compact and context-fork branches opened their old transcript or original.json with a search to confirm F2. The numbers already stood in the summary or the edited conversation in all six (checked), so no item was kept only that way.

## What the numbers cannot show

- Any ranking of the arms: two bases, one repository, 1 to 4 branches per arm; items within a branch are not independent.
- Harm at 300k tokens or after several edits, where a summary of the same length must hold more.
- Rules nobody announced as rules. All mine were stated as agreements; Claude also restated them in its replies (all in round 1, all but R1-R3 in round 2).
- An independent bill: telemetry and `total_cost_usd` come from the same client. Token counts match the transcripts in every main request. No request of the auto-mode permission check appears in either count. Plan quota is unknown.

## Deviations from the plan

1. Workspace in TEMP/parcel-desk (approved): sessions below our scratchpad got our scratchpad as theirs, and Haiku saved the "gone" output there.
2. Auto-memory off by environment variable (approved); no memory folder appeared. Real sessions have it.
3. `cleared` first and the screening rule (your amendment, before the first paid run).
4. Not 3 repeats: round 1 none 2, compact 2, context-fork 1, cleared 3; round 2 none 1, compact 2, context-fork 1, cleared 0 (same input as in round 1). A repeat cost $3.8, the plan said $2.4.
5. A neutral turn after the cut in all arms with history, so the fork does not see the first follow-up request. 13 to 20 requests per branch, not 12.
6. Transcripts of my other sessions were moved aside while branches ran, from the middle of cleared-2 on, and are back now. Earlier branches' helper files stayed in TEMP during round 1; no branch read another's.
7. score.py was never changed after it was fixed; criteria.md got dated notes and the round 2 section before that base. run.py was extended after repeat 1 (clean-up only).

**Blocked, stopped, failed:** no safeguard stop, no permission denial, no failed turn in the paid runs. One Haiku fork ended "left unchanged". After an edit `claude -p` needed about 20 s longer to exit; cause not examined.

## Spend

Opus $14.08 (bases 1.45 and 1.25, branches 11.38), Haiku counted as $0.76 (telemetry shows 0.66; the first checks had none). Per batch: spend.md.

## For the medium version

1. **Drop B** (planned $230). If harm still matters, design it anew before looking at arms: bases of 300k, details nobody announces as a rule, several cuts. More of the same items will only repeat the tie. Changing items until one arm loses would be tuning.
2. **Run A**, one seed per arm first: my branches cost 1.5 to 1.7 times the plan's estimate, so $380 may be too low. Check there that `mixdep` crosses 367k.
3. Add rework (files printed again, requests) as a secondary metric; it separated the arms here. reread.py counts it from shell commands, since Claude rarely used Read.
4. One container or home and TEMP per run. Claude searches ~/.claude/projects when a fact is missing, and the fork's working copy stays in %TEMP%/context-fork.
5. context-fork needs: (a) the `rule` switch, same trigger without the fork, or "is the fork worth its price" stays open; (b) an official way to edit at once without a terminal instead of seeding counters.json; (c) removal of its working copy after the edit; (d) a look at the slow exit, since A starts one `claude -p` per turn.
6. Worth a look for the product: the largest cost of an edit is writing the edited conversation to the 1-hour cache ($0.36), not the fork ($0.22).

## Verified or assumed

Verified: scores by reading final trees of one or two branches per arm, scorer by an obeying and a violating example per item, test suite green in all 14 final trees, edits and compactions from log.jsonl and `compact_boundary`, all runs on claude-opus-5-6 at effort high, plugin copy identical to the source. Assumed: list prices as you gave them; that the break-even holds beyond the 13 requests seen.

Files, all in this folder: criteria.md, score.py, prompts.py, prompts2.py, run.py, cost.py, split.py, table.py, reread.py, results/, out/, spend.md, sessions.txt (27 sessions, none deleted). shelf/ holds the helper files and the fork's two working copies I moved out of TEMP.
