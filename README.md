# context-fork

Claude Code mod. Each time a conversation has grown by 100k tokens, a fork of the session edits the transcript as a file, and the checked file becomes the conversation. Works in the middle of a turn, for the main conversation and for Claude subagents, each with its own counter.

```
claude plugin marketplace add X:\src\plugins\context-fork
claude plugin install context-fork@context-fork
```

New sessions then read it from this folder. `claude plugin disable context-fork@context-fork` turns it off.

Written for Claude Code 2.1.358. An update can change the hook behaviour it relies on; re-run the checks below after one.

## In a session

- The spinner of the conversation being edited, main or subagent, reads "Editing context", with the attempt number from the second one on. After an edit a dim row marked ✂ stays in the conversation: tokens before, share of the text cut, and what the fork cut in its own words; the model never reads it. For a subagent, and for an edit that failed or changed nothing, it is a toast.
- Esc cancels the edit and the turn. The context stays as it was, and the next edit waits for another 100k.
- `/edit-context` (terminal only) starts an edit at once. The transcript shows it as `/compact by editing (context-fork)`.
- `/compact` is Claude Code's own. So is the automatic compaction at 90% of the window.
- Nothing is edited in plan mode.
- The fork's notes are hidden in the conversation view; ctrl+o shows them.
- An older session without a counter counts from its size at the resume.
- In default mode the fork's scripts ask for permission like any other command, marked "from the context-fork plugin". Auto mode decides without a question; without a terminal (`claude -p`) in default mode they are refused.
- After an edit the screen can keep showing "Waiting for 1 background agent to finish" and "1 agent". The fork has ended; new prompts work.
- The footer may say "auto-compact next": the mod lowers that threshold to get called.

## Options

`every` (100000): growth in tokens between edits. `attempts` (10): how often the fork may hand in the file before the edit is reported as failed.

## Files

Beside the session's transcript, in `<session id>/context-fork/`:

- `<edit>/original.json`, `edited.json`, `image-N.png`: before, after, and pictures from tool results and pasted ones. A line in the edited conversation gives Claude the path of the original.
- `log.jsonl`: one line per edit (size, attempts, seconds, fork usage) one with the size after it, and one with the size of the lists Claude Code sent again. `edit did not start` marks a conversation past its line that Claude Code did not offer for compaction, with the threshold Claude Code went by.
- `counters.json`: where the next edit is due, so a resumed session goes on counting.

The working copy is in `%TEMP%\context-fork\`. Nothing is cleaned up.

## Checks

```
claude plugin validate X:\src\plugins\context-fork
claude plugin test X:\src\plugins\context-fork
```

Reasons and known limits: [docs/design.md](docs/design.md).
