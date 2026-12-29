# Design

## Flow

1. `turn.step` reads the size of each conversation from the request's usage. `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` is one value for the whole process, so it is put at the lowest line any conversation waits for; a conversation below its own line answers `{ skip }`. While another one holds the threshold down, a conversation goes by its last known size, so its edit can come one tool result late.
2. `session.compact` (`auto`) writes the transcript without system prompt, tools and skills, then spawns a `fork` agent. The fork has the same model, context and tool list, so its first request reads the parent's context from cache.
3. The fork edits the file with file tools and the shell. `classic.SubagentStop` checks it and sends problems back to the same fork.
4. The hook returns the rows. Untouched rows go back with their `handle`, changed rows are rebuilt.

## Decisions

| Decision | Reason |
|---|---|
| The fork's tools are refused at call time, not removed | Another tool list would miss the cache |
| Edit and Write only on the working file. The shell is not restricted beyond the session's permission rules | A script is by far the fastest way to edit the file |
| Messages are protected by the prompt only | Owner decision |
| The check covers structure: JSON, known ids, order, roles, call and result pairs, no empty text, smaller than before | Whether a cut was right cannot be checked by a rule |
| No size target | Owner decision: trim what is useless, mostly tool calls and outputs |
| The wait is split into short calls of a hidden tool | A hook has a few seconds of its own time; a call in flight does not count, a sleep does |
| A response with several calls goes back as one row once any row of it was changed | A changed row no longer belongs to its old response; Claude Code then replaced the result of the call by "Tool result missing due to internal error" |
| The next line is raised by the size of the lists sent again | After an edit Claude Code sends its tool, agent and skill lists again, often only with the second request (17k to 27k tokens). Estimated at 2.5 characters per token, measured on one run |
| A cancelled fork is stopped from a timer | A hook the user interrupted can make no more calls |
| After a failure: context unchanged, next try after another `every` tokens | A failing edit would otherwise repeat on every step |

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

An edit at 100k has to free about 36% to pay for its cache write within the next 100k of growth, about 22% within two (979 past stretches, without the fork's own cost). `log.jsonl` holds what is needed to check real edits: `tokensBefore` and the `size after` line.

Subagents: a background Opus subagent at the normal 100k setting went from 118k to 36k tokens in the middle of its work, and its list of findings was complete.

Lost thinking: four register puzzles, first half solved step by step, then the last part. With no edit, with a context edit (about 121k to 55k tokens) and with only the thinking removed, all 12 final answers were right. Claude had written its result of the first half in a visible message, so this shows that an edit keeps such results, not what happens to one that exists only in thinking. The final reply took 440 to 570 thinking tokens after an edit against 120 to 140 without one, so part of the work was done again. An earlier version that forbade writing them was stopped by Claude's safeguards; there the copies without thinking worked everything out again and were right.

## Open: an edit that did not start

2026-12-29, one session (Opus 5.6, 400k window): due at 217k, edited only at 367k, which is Claude Code's threshold without `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`, although the variable held the right value (58). Not reproduced with: the mod loaded after the start, a native `/compact` before that, `/edit-context` before the growth, a fixed 400k window. The log line `edit did not start` is there to catch the next case.

## Real edits so far

2026-12-29, 18 edits in three sessions (9 main, 9 subagents), all valid on the first attempt: 116k to 371k tokens before; pause 42 to 148 s, median 64; freed 21 to 77%, median 51 (17 measured), 4 below 36%, 1 below 22%. Three forks wrote most of the context to the cache again instead of reading it.

Comparison with other projects: `docs/research/`.

## Benchmark pilot

2026-12-29, Opus 5.6, one cut at about 122k tokens, then five requests of follow-up work: no cut, `/compact` and context-fork all kept 12 of 12 planted rules and facts, also with the rules buried in long pasted texts; a fresh session kept at most 1. One edit cost $0.58 (fork $0.22, writing the edited conversation to the 1-hour cache $0.36), `/compact` $0.33. After `/compact` Claude printed 22 to 32 known files again, after the edit none. Not covered: sessions with several cuts, 300k contexts, rules nobody states as rules. Details: `docs/research/2026-12-29-benchmark-pilot.md`, scripts in `docs/research/pilot/`.

## Screen after an edit

Recorded frame by frame in the fullscreen terminal. Claude Code swaps in the edited conversation and shows it at several scroll positions within about 0.1 s; the ✂ row follows 0.2 s later and moves the text up once more; the fork's line under the prompt goes after about 1.5 s. Hiding the notes adds nothing: the jumps are the same without it.

The ✂ row is a named notice (`$.session.append`, name `context-fork.edited`) drawn by the mod. `$.ui.log` is gone after 5 seconds. The row must be written after the swap (300 ms): written at once it lands ahead of the compaction boundary and is lost or misplaced.
