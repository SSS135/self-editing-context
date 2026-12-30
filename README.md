# context-fork

Claude Code mod. Claude can clear its own context: when it calls the tool `trim_context`, a fork of the session edits the transcript as a file, and the checked file becomes the conversation. Works in the middle of a turn, for the main conversation and for Claude subagents. Claude is told how large its context is and warned before it is full; a full context is edited in place of Claude Code's summary.

```
claude plugin marketplace add X:\src\plugins\context-fork
claude plugin install context-fork@context-fork
```

New sessions then read it from this folder. `claude plugin disable context-fork@context-fork` turns it off.

Written for Claude Code 2.1.358. An update can change the hook behaviour it relies on; re-run the checks below after one.

## In a session

- Claude decides when to call `trim_context`. The edit runs before its next step.
- After every 16k tokens of growth Claude gets one line: "Context: 175k tokens; at 367k it is cut automatically." 32k tokens before Claude Code compacts it is told to call the tool now. Subagents too. In the main conversation each later message you send that starts a turn repeats that warning until an edit. These lines are not shown, only logged.
- `/edit-context` (terminal only) starts an edit by hand. The transcript shows it as `/compact by editing (context-fork)`.
- A full context is edited too, main or subagent. Claude Code summarizes instead if the edit fails, if it would leave 75% or more, right after another edit or summary, and in plan mode. `/compact` is always Claude Code's own.
- The spinner of the conversation being edited, main or subagent, reads "Editing context", with the attempt number from the second one on. After an edit a dim row marked ✂ stays in the conversation: tokens before, share of the text cut, and what the fork cut in its own words; the model never reads it. An edit that failed or changed nothing leaves such a row too, with the reason, and Claude is told if it had asked for it. For a subagent it is a toast.
- Esc cancels the edit and the turn. The context stays as it was.
- A message that was already waiting when you press Esc does not count as new input for Claude Code: until your next one it starts no agent for a mod, so an edit asked for in between fails. It starts again by itself with that next message.
- Your messages and Claude's answers to them stay in the chat, long answers shortened, older ones more. Tool calls, their output and announcements go first.
- After an edit your answers to Claude's questions still show as the usual block, in full and with your notes. The lines Claude Code marks `· summary` come back as normal text where the fork keeps them.
- No size lines, warnings or edits in plan mode.
- The fork's notes are hidden in the conversation view; ctrl+o shows them.
- A resumed session keeps its counters.
- Idle compaction (`idleCompaction` in Claude Code's settings) is answered with an edit as well.
- In default mode the fork's scripts ask for permission like any other command, marked "from the context-fork plugin". Auto mode decides without a question; without a terminal (`claude -p`) in default mode they are refused.
- After an edit the screen can keep showing "Waiting for 1 background agent to finish" and "1 agent". The fork has ended; new prompts work.

## Options

`attempts` (10): how often the fork may hand in the file before the edit is reported as failed.

`CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` and `CLAUDE_CODE_AUTO_COMPACT_WINDOW` count only from `env` in the settings: the mod resets the process's own values when it loads.

## Files

Beside the session's transcript, in `<session id>/context-fork/`:

- `<edit>/original.json`, `edited.json`, `image-N.png`: before, after, and pictures from tool results and pasted ones. A line in the edited conversation gives Claude the path of the original.
- `log.jsonl`: `told size`, `reminded` (the warning), `edited` (size, attempts, seconds, fork usage), `size after`, `left unchanged`, `freed too little`, `failed`, `repeated` (a blocked edit starts again). `edit did not start` marks a call of the tool that Claude Code did not follow with a compaction.
- `counters.json`: the size after the last edit or at the last line about it, whether the warning is due, and the current size.

The working copy is in `%TEMP%\context-fork\`. Nothing is cleaned up.

## Checks

```
claude plugin validate X:\src\plugins\context-fork
claude plugin test X:\src\plugins\context-fork
```

Reasons and known limits: [docs/design.md](docs/design.md).
