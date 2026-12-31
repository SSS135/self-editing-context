# Design

The mod was called context-fork before 1.0.0; measurements and reports from that time use the old name.

## Flow

1. `turn.step` reads the size of each conversation from the request's usage and appends a line about it that only the model reads.
2. `trim_context` (or `/edit-context`) asks for an edit. A mod can only replace the conversation in a compaction, so `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` goes to 1 and `CLAUDE_CODE_AUTO_COMPACT_WINDOW` to 100000 until Claude Code has come, then both go back. They are one for the whole process: another conversation that comes meanwhile answers `{ skip }`, unless it is nearly full. `session.compact` writes the transcript without system prompt, tools and skills, then spawns a `fork` agent. The fork has the same model, context and tool list, so its first request reads the parent's context from cache.
3. The fork edits the file with file tools and the shell. `classic.SubagentStop` checks it and sends problems back to the same fork.
4. The hook returns the rows. Untouched rows go back with their `handle`, changed rows are rebuilt.

## Decisions

| Decision | Reason |
|---|---|
| The fork's tools are refused at call time, not removed | Another tool list would miss the cache |
| Edit and Write only on the working file. The shell is not restricted beyond the session's permission rules | A script is by far the fastest way to edit the file |
| Messages are protected by the prompt only | Owner decision |
| The fork rates everything by usefulness and size, 1 to 10, in its head: useless goes, small stays, medium of little use and large are rewritten | Owner's rule, 2026-12-30. Of 84 messages the person typed, 82 stayed whole against 49 with the instructions of 0.2. See "Instructions" |
| The check covers structure: JSON, known ids, order, roles, call and result pairs, no empty text, smaller than before | Whether a cut was right cannot be checked by a rule |
| No size target; the fork may replace everything up to the current work by one short account | Told to leave messages alone and to write a note per removed stretch, it left about 79% of what earlier edits had kept, and notes piled up. See "Instructions" |
| The wait is split into short calls of a hidden tool | A hook has a few seconds of its own time; a call in flight does not count, a sleep does |
| A response with several calls goes back as one row once any row of it was changed | A changed row no longer belongs to its old response; Claude Code then replaced the result of the call by "Tool result missing due to internal error" |
| Below a full context Claude decides when, there is no edit by growth | Owner decision, 2026-12-29. The automatic edit at every 100k (version 0.1) cost 25% more than plain Claude Code in the first benchmark chain and cut in the middle of work |
| The size after every 16k of growth, without advice; one clear warning 32k before Claude Code's own cut | Owner decisions, 2026-12-30: the model decides, and never less than 32k left. FreeHand states the size after every step and its model edits in the middle of work; here 0 of 13 reminders inside an issue were followed, the 60% reminder of 0.4 only with the next message. A line is about 35 tokens; a step adds 2.4k on average (median 1.2k, 37,573 steps in the owner's sessions) |
| Sizes count against the threshold Claude Code states, else 33k below the limit | Up to 0.3.0 the mod took 20k. Real summaries came at 93k to 101k with a 128k limit, 367k with 400k: the second reminder was too late |
| A call of the tool right after a summary or an edit is refused | With a reminder and Claude Code's summary in the same step, the reminder survived the summary; in a benchmark run Claude followed it three times and edited contexts of 44k to 48k tokens that had just been summarized |
| After the warning every message of the person's that starts a turn brings it again, until an edit | A job ends with Claude's answer, so there is no step left for the call; in chain 2 none of 5 reminders inside a job was followed. With the message 4 of 4 new jobs began with an edit, 0 of 3 follow-ups (Opus 5.6, 50k). Sent once, a short follow-up would use it up |
| A full context is edited in place of Claude Code's summary | Owner decision, 2026-12-30 (before: the summary). Falls back to the summary when the edit fails or would leave 75% or more, so that one edit does not follow the other |
| What an edit leaves is estimated: fixed part (size minus messages at the last request, a subagent's first request, else 40k) plus 10k for lists sent again, plus the rest times the share of characters kept | The real size is known only after the next request. With 50k for the fixed part the formula fits 89 logged edits at the median, 10% to 24% off at the edges |
| A summary computed ahead (`precompute`) is refused outside plan mode | The edit would replace it, so it would be paid for nothing |
| The fork may grow past the limit | Its own compaction is refused. Largest seen: 453k with a limit of 400k. The model's window is the only bound; if it is hit, the summary follows |
| The size after an edit is taken from the second request | Claude Code sends its tool, agent and skill lists again with that one (17k to 27k tokens) |
| Two variables lower the threshold | Seen 2026-12-29 in a session whose window came from a Claude Code experiment (`autocompactSource: experiment`): the percent was ignored, 30 set against a threshold of 367k. The window variable alone starts an edit in a normal session; in such an experiment it is untested |
| The tool is called `trim_context`, not `edit_context` | Version 0.1 hid a helper under that name. Claude Code keeps a withheld name for the session, also after an edit or a restart, so the tool never reached sessions that had run 0.1 |
| At load the threshold is reset to what the settings' `env` holds | The process's value outlives a reload in the middle of an edit, and version 0.1 left its own behind: after an upgrade by `/reload-plugins` Claude Code then summarized at 6% (twice in 3 reads; none with the reset) |
| Claude's answers stay in the chat as its own messages, newer ones fuller | Owner's wish, 2026-12-30: notes are hidden in the chat, so an answer moved into a note left a gap. Answers were 1.7% of what 30 real edits cut (tool output 78%, calls 19%), about 6k of 354k tokens in the edit that prompted this |
| The lines Claude Code shows as `· summary` are in the file, marked `summary` | Text Claude writes between two tool calls is stored only as a thinking block with that line; the fork did not see it and deleted answers unknowingly. Told apart by the word "narration" in the block's signature, which is not documented: without it they stay hidden like all thinking. The API drops thinking behind the first change, so from there on they go back as text |
| A question round goes back with its text beside the call, drawn by the mod like Claude Code's block | Owner's wish, 2026-12-30: questions stay questions. In the live chat Claude Code draws no call id a second time, so every call from before an edit is missing; a new id does not help, a rebuilt row loses the record the block is drawn from. Written from that record by the mod, not by the fork. The result row is rebuilt too, or a resumed session would show the round twice. Rounds edited before 0.5.0 have lost their record |
| No direct edits of the file by Claude itself, as in FreeHand | Owner decision, 2026-12-30. The steps and the text to write are the same as in the fork, so nothing is saved, and the edit's steps would land in the context |
| Idle compaction needs nothing of its own | It arrives as `auto`. Tested 2026-12-30: a session of 145k tokens was edited after about 54 idle minutes; one closed and resumed after 66 minutes was not compacted at all |
| A blocked edit starts again with the person's next message | After Esc Claude Code refuses `agent.spawn` ("nobody has sent input since"), also in the turn of a message that was waiting at the Esc. Not documented; the mod goes by the text of the refusal. If that changes, the edit only fails with a row |
| The row for the person waits for the next request, 3 s at most | Written 300 ms after an edit it landed between the rows Claude Code was still storing |
| Working copies go when their edit ends; after a cancel, once the fork has stopped | The fork may still be writing. A copy left by a crash goes after a day, longer than any edit may take |
| Originals go with the age of the transcript (`cleanupPeriodDays`), not their own | A resumed session still points Claude to them. Folders named `context-fork`, from before 1.0.0, are left alone |
| Off where no fork can edit: no tool, no lines about the size, Claude Code's summary (`src/ability.ts`, `whyNot`) | `--tools` without Agent makes `$.agent.spawn` throw; a fork has the tools of its parent, so without Edit, Write or a shell it changes nothing. `$.tool.list` misses Agent also when only the model is denied it, where a spawn works: a spawn under an unknown parent tells the two apart and starts nothing. `$.model.fork` is no way out: it has nothing to fork before a turn has ended, and `claude -p` is one turn |
| A cancelled fork is stopped from a timer | A hook the user interrupted can make no more calls |

## What an edit loses

- **Thinking after the first changed message.** It is bound to the exact text before it, and the API drops it without an error. The fork writes notes with the decisions and results of the stretches it removes, not its reasoning. Nothing in the prompt names results that were only thought. Adding such an instruction was tried on 2026-12-29: Claude's safeguards stopped the fork in both runs (and in one of two without it, on the same task: a result asked to be held back), so it was left out. In the other run without it the fork wrote the held-back result into a note by itself.
- **Pictures in a changed message**, from a tool or pasted. They are saved as files and the path is left in the text. Untouched rows keep their pictures.
- **Text Claude Code attached to a changed row** (typed messages, task reports, skill bodies). The file shows it as `attached`, so the fork can keep what matters.
- **Tools loaded through ToolSearch** have to be searched again.
- **The prompt cache after the first change** is written again.

## Measured, 2026-12-29

Three paired runs on Opus 5.6: a log-reading session of about 107k tokens (about 38k of it fixed header), 15 planted rules and facts, one quiz per arm. Cost is list price on top of the shared session.

| | Right answers | Context at the quiz | Cost | Pause |
|---|---|---|---|---|
| No edit | 45 of 45 | 107k to 109k | $0.09 to 0.10 | none |
| `/compact` | 44 of 45 | 41k to 43k | $0.32 to 0.34 | 14 to 15 s |
| context-fork | 45 of 45 | 43k to 45k | $0.39 to 0.41 | 10 to 31 s |
| Only thinking removed | 45 of 45 | 106k to 108k | $0.08 to 0.09 | none |

The quiz is too easy to rank the arms. It asks for facts, not for the quality of further work, and these sessions held very little thinking.

With version 0.1 an edit at 100k had to free about 36% to pay for its cache write within the next 100k of growth, about 22% within two (979 past stretches, without the fork's own cost). `log.jsonl` holds what is needed to check real edits: `tokensBefore` and the `size after` line.

Subagents: a background Opus subagent at the normal 100k setting went from 118k to 36k tokens in the middle of its work, and its list of findings was complete.

Lost thinking: four register puzzles, first half solved step by step, then the last part. With no edit, with a context edit (about 121k to 55k tokens) and with only the thinking removed, all 12 final answers were right. Claude had written its result of the first half in a visible message, so this shows that an edit keeps such results, not what happens to one that exists only in thinking. The final reply took 440 to 570 thinking tokens after an edit against 120 to 140 without one, so part of the work was done again. An earlier version that forbade writing them was stopped by Claude's safeguards; there the copies without thinking worked everything out again and were right.

## Instructions

2026-12-29, four saved contexts of two real sessions, Opus 5.6, one run each. Characters left by the old instructions and by the shorter ones ("remove, shorten, merge or reorganize anything"):

| Context | Old | Shorter |
|---|---|---|
| A, 276k characters | 44% | 15% |
| B, 347k | 40% | 26% |
| C, 441k | 28% | 7% |
| D, 343k | 57% | 17% |

All eight files were valid. The user's messages stayed in their own words, in place or quoted in the account. Of the names and numbers the sessions used later, 17, 16, 38 and 29 were gone with the old instructions and 23, 28, 56 and 55 with the shorter ones, out of 805 to 1,660; most are code words, some are paths Claude would have to look up again. One run per context: no measure of spread.

Correction, 2026-12-30: "the user's messages stayed in their own words" does not hold for the shorter instructions. Counted by script (a message is whole if every sentence of it is somewhere in the edited file), with the rules tried after it on the same contexts, one run each:

| | Text left A, B, C, D | Typed messages whole, of 84 | Gone |
|---|---|---|---|
| Shorter (0.2) | 15, 26, 7, 17% | 49 | 25 |
| Relevance, then a ranked list | 12, 16, 8, 17% | 60 | 15 |
| Useful or not, small or large | 27, 24, 11, 17% | 69 | 7 |
| Rated 1 to 10 by both (0.3) | 25, 27, 23, 23% | 82 | 1, a program's line |

The count overstates losses: the nine messages the ranked list dropped in A were answered questions, and their outcome was noted. With one line reworded, the same context kept 11 of 12: runs differ. Cost ($1.7 to 2.1 each) and time (77 to 131 s) did not change, no ratings were written out, all files were valid.

Answers in the chat (0.4.1), same contexts, one run each. Kept as Claude's own messages, of all replies, and text left:

| | A | B | C | D |
|---|---|---|---|---|
| Rated by both (0.3) | 6 of 30, 25% | 5 of 45, 27% | 17 of 21, 22% | 15 of 31, 23% |
| Chat first, newer more useful | 26 of 30, 34% | 32 of 45, 26% | 13 of 21, 11% | 17 of 31, 23% |
| The same, also answers given in the middle of work (0.4.1) | not run | not run | 19 of 21, 16% | 22 of 31, 28% |

Of the replies the last version dropped, all but one in D are announcements of a next step. Typed messages: all 57 in C and D whole. Cost $1.8 to 2.5, time 121 to 183 s: a little slower than before.

## Version 0.1

Automatic edits at every 100k of growth. The numbers above "Instructions" and those below are from it.

### Real edits

2026-12-29, 18 edits in three sessions (9 main, 9 subagents), all valid on the first attempt: 116k to 371k tokens before; pause 42 to 148 s, median 64; freed 21 to 77%, median 51 (17 measured), 4 below 36%, 1 below 22%. Three forks wrote most of the context to the cache again instead of reading it.

Comparison with other projects: `docs/research/`.

## Benchmark pilot

2026-12-29, Opus 5.6, one cut at about 122k tokens, then five requests of follow-up work: no cut, `/compact` and context-fork all kept 12 of 12 planted rules and facts, also with the rules buried in long pasted texts; a fresh session kept at most 1. One edit cost $0.58 (fork $0.22, writing the edited conversation to the 1-hour cache $0.36), `/compact` $0.33. After `/compact` Claude printed 22 to 32 known files again, after the edit none. Not covered: sessions with several cuts, 300k contexts, rules nobody states as rules. Details: `docs/research/2026-12-29-benchmark-pilot.md`, scripts in `docs/research/pilot/`.

## SWE-Bench Pro chains

- Chain 1, version 0.1: `docs/research/2026-12-29-benchmark-chain1.md`.
- Chain 2, commit 232ae09, 12 vuls issues in one session: 5 reminders, no call of `trim_context`, no edit; 12 of 12 solved and 0.98 of the default's cost, so nothing about editing. All reminders came inside an issue; at its end Claude answers and stops, and the next prompt brought none. `docs/research/2026-12-29-benchmark-chain2.md`.

## Screen after an edit

Recorded frame by frame in the fullscreen terminal. Claude Code swaps in the edited conversation and shows it at several scroll positions within about 0.1 s; the ✂ row follows with the next request and moves the text up once more; the fork's line under the prompt goes after about 1.5 s. Hiding the notes adds nothing: the jumps are the same without it.

The ✂ row is a named notice (`$.session.append`, name `self-editing-context.edited`) drawn by the mod. `$.ui.log` is gone after 5 seconds. It is written with the next request, 3 s after the swap at most: at once it lands ahead of the compaction boundary and is lost, after 300 ms among the rows still being stored. It needs its own `marginTop`, Claude Code adds no blank line, and a column of three cells for the ✂, which many terminals draw two cells wide.
