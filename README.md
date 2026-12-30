# context-fork

Claude Code mod. Claude can clear its own context: when it calls the tool `trim_context`, a fork of the session edits the transcript as a file, and the checked file becomes the conversation. Works in the middle of a turn, for the main conversation and for Claude subagents. Claude is reminded before the context is full; a full context is edited in place of Claude Code's summary.

```
claude plugin marketplace add X:\src\plugins\context-fork
claude plugin install context-fork@context-fork
```

New sessions then read it from this folder. `claude plugin disable context-fork@context-fork` turns it off.

Written for Claude Code 2.1.358. An update can change the hook behaviour it relies on; re-run the checks below after one.

## In a session

- Claude calls `trim_context` when a piece of work is finished and the next one does not need its details. The edit runs before its next step.
- Claude is reminded twice: at 60% of the size where Claude Code compacts by itself, and 32k tokens before that size. With a limit of about 113k or less only the second one comes. After an edit the sizes above the new one count again. Subagents too. In the main conversation each later message you send that starts a turn brings the reminder again, until an edit: Claude then knows whether the new work still needs the old. It may ignore a reminder. Reminders are not shown, only logged.
- `/edit-context` (terminal only) starts an edit by hand. The transcript shows it as `/compact by editing (context-fork)`.
- A full context is edited too, main or subagent. Claude Code summarizes instead if the edit fails, if it would leave 75% or more, right after another edit or summary, and in plan mode. `/compact` is always Claude Code's own.
- The spinner of the conversation being edited, main or subagent, reads "Editing context", with the attempt number from the second one on. After an edit a dim row marked ✂ stays in the conversation: tokens before, share of the text cut, and what the fork cut in its own words; the model never reads it. An edit that failed or changed nothing leaves such a row too, with the reason, and Claude is told if it had asked for it. For a subagent it is a toast.
- Esc cancels the edit and the turn. The context stays as it was.
- A message that was already waiting when you press Esc does not count as new input for Claude Code: until your next one it starts no agent for a mod, so an edit asked for in between fails. It starts again by itself with that next message.
- Your messages and Claude's answers to them stay in the chat, long answers shortened, older ones more. Tool calls, their output and announcements go first.
- No reminders and no edits in plan mode.
- The fork's notes are hidden in the conversation view; ctrl+o shows them.
- A resumed session keeps its reminders; one that never had any is reminded as soon as it is past one of the two sizes.
- In default mode the fork's scripts ask for permission like any other command, marked "from the context-fork plugin". Auto mode decides without a question; without a terminal (`claude -p`) in default mode they are refused.
- After an edit the screen can keep showing "Waiting for 1 background agent to finish" and "1 agent". The fork has ended; new prompts work.

## Options

`first` (60): how full the context is at the first reminder, in percent. `attempts` (10): how often the fork may hand in the file before the edit is reported as failed.

`CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` and `CLAUDE_CODE_AUTO_COMPACT_WINDOW` count only from `env` in the settings: the mod resets the process's own values when it loads.

## Files

Beside the session's transcript, in `<session id>/context-fork/`:

- `<edit>/original.json`, `edited.json`, `image-N.png`: before, after, and pictures from tool results and pasted ones. A line in the edited conversation gives Claude the path of the original.
- `log.jsonl`: `reminded`, `edited` (size, attempts, seconds, fork usage), `size after`, `left unchanged`, `freed too little`, `failed`, `repeated` (a blocked edit starts again). `edit did not start` marks a call of the tool that Claude Code did not follow with a compaction.
- `counters.json`: the size after the last edit or at the last reminder, whether a reminder is due, and the current size.

The working copy is in `%TEMP%\context-fork\`. Nothing is cleaned up.

## Checks

```
claude plugin validate X:\src\plugins\context-fork
claude plugin test X:\src\plugins\context-fork
```

Reasons and known limits: [docs/design.md](docs/design.md).
