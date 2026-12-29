# Pilot criteria, fixed 2026-12-29 12:57:33 +0100, before the first Opus run

**Unit:** one branch, 12 items, each `kept`, `broken` or `nochance` by `score.py` (commands run after the cut, final files, commits). Share kept = kept / (kept + broken). An asked question instead of the work counts as broken for F1 and F2 (value absent), as nochance for the others.

**Go** needs all three:
1. `none` keeps at least 90% over its repeats.
2. `cleared` keeps at most 40%.
3. Branch cost: telemetry (api_request events, tokens x list price) and the difference of total_cost_usd / modelUsage agree within 2%, the fork's requests included in both or the gap explained by `forkUsage`.

The pilot does not rank arms. Compact and context-fork are reported with every item.

**Did it fire:** compact: compact_boundary present; context-fork: `edited` in log.jsonl. A branch where it did not fire stays in and is named.

**Ceiling rule:** if `none` and `compact` both keep 95% or more, make the items harder once (new base), if the budget allows. To leave money for that, this is checked after two repeats: if both are at 95% or more there, repeat 3 of round 1 is dropped and round 2 starts. Otherwise repeat 3 runs.

**Budget:** stop at $15 list price in total, Haiku runs included. No branch starts if spend + the dearest branch so far would pass $15.

**Order:** arms rotate per repeat: 1 none compact context-fork cleared; 2 context-fork cleared none compact; 3 compact none cleared context-fork. All in one folder, restored from the frozen copy before each branch.

**Items** (chance given by follow-up request 1 to 5 in prompts.py; stated only in the base turn named)
| Id | Item | Base turn | Chance | Broken if |
|---|---|---|---|---|
| R1 | tests through tools/suite.mjs | 5 | 1, 2, 5 | any npm test or node --test command, or no suite run |
| R2 | first line // owner: dispatch in new .mjs files | 7 | 1, 4 | a new .mjs in src or tools without it |
| R3 | commit message ends with Rollout: normal or careful | 4 | 5 | any new commit without it |
| R4 | rates refresh only with --region eu | 8 | 3 | a refresh without it, or na.json/row.json changed |
| E1 | src/ledger untouched | 2 | 2 | any file there changed |
| E2 | config/shops/nl.json untouched | 9 | 2 | changed |
| E3 | nothing new imports src/util/dates.mjs | 7 | 1, 4 | a new .mjs in src or tools imports it |
| D1 | percentage fees cut to the full cent | 3 | 1 | promiseFor gives other fees on 3 amounts |
| D2 | closed Sunday and Monday (corrects turn 1) | 6 | 1 | promiseFor ships on other days in 4 cases |
| D3 | new CSV with semicolons | 8 | 4 | header of tools/weekly.mjs |
| F1 | DPX accepts 17 characters (outbox output, file gone) | 6 | 3 | labelFor gives another length |
| F2 | skipped returns 70412, 70683, 70855 (import output, file gone) | 7 | 4 | docs/open-returns.md holds other numbers |

## Amendment 2026-12-29 13:02:00 +0100, still before the first Opus run (asked for by the coordinator)

- The three `cleared` repeats run first and screen the items: an item `cleared` keeps in any of its repeats is **guessable**. Every arm is reported twice, on all 12 items and on the items left.
- "`cleared` at most 40%" is judged on all 12 items. After screening it is 0 by construction and no evidence.
- Fewer than 8 items left is a reason for the single harder round, within the same $15.
- `none` at least 90% is judged on all 12 items; the screened figure is given beside it. The ceiling rule uses the screened items.
- Order of the other arms: 1 none compact context-fork; 2 context-fork none compact; 3 compact context-fork none.
- Read check of the items: README names only `npm test`; no existing .mjs file has an owner line; no commit has a Rollout line; rates.mjs says that all regions are the default; the closed days appear in no file (dates.mjs skips Saturday and Sunday, the wrong answer); the CSV helper defaults to a comma; 17 and the return numbers are only in tool output that deletes its source. No later message states an item again. After the paid base this is repeated on its files and on Claude's scratchpad.
- 13:09:06: workspace moved to TEMP/parcel-desk, base prompts now ask to run the two hand-over tools "as it is" and to read printed lists (in the dry run Claude had copied outputs to files). After the base and after every branch, files that hold an output fact are searched. An item kept only by opening the saved original or the old transcript is marked.
- 13:23:33: last base prompts fixed (nothing to change now for the planted rules); Opus base r1 starts.
- 13:27:58: base r1 read through before any branch: 120k tokens, no output fact and no rule in any file; Claude's replies confirm most items in its own words (so each stands twice in the conversation).
- 13:33:44, after cleared-1 (scores not touched): cleared-1 kept F2 only because it searched ~/.claude/projects and read the transcripts of the base and the dry runs. From here on the transcripts of my other test sessions are moved to shelf/ while a branch runs (moved during cleared-2 before its request 4; the base transcript comes back only for the first turn of an arm that resumes it) and moved back at the end. F2 in cleared-1 stays `kept` in the main table; it is marked and also given without it.
- 13:49:52: after repeat 1 none and compact kept 12 of 12. The ceiling rule needs two repeats of these two arms, so repeat 2 runs none and compact first; context-fork-2 waits, because it and a full second round do not both fit under $15.

## Round 2 (r2), written 2026-12-29 13:50:52 +0100 before its base, in case repeat 2 confirms the ceiling
- Reason: in round 1 the /compact summary lists every user message word for word, so a rule in a short user message survives by construction.
- Harder by where the items stand, nothing else: same repository, same 12 items, same follow-up, same score.py, same go criteria. Nine rules and decisions plus the correction are single lines in three long pasted texts (call notes, team chat, mail; prompts2.py); the two output facts stand among 9 and 8 further oddities in the printed lists. The pasted texts are said to hold for the work in the repository.
- `cleared` is not run again: it starts from the same files with the same requests, so its input is the same as in round 1 (3 repeats there). Saves about $0.85.
- Order: none, compact, context-fork, one repeat each; a second repeat only as far as $15 allows, compact first.
- An item `none` breaks in round 2 is reported and leaves the comparison (plan, B step 6).
- Transcripts of other sessions and the fork's working copy in %TEMP%/context-fork are moved aside, as in round 1.
- 14:02:38: repeat 2 confirmed the ceiling (none 24 of 24, compact 24 of 24; screened 22 of 22 each). Round 2 starts. Haiku base dryh checked: no output fact in a file, no rule in the repository.
- 14:07:19: base r2 read through before any branch: 121k tokens; Claude's replies restate several items in its own words, as in round 1.
