<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="Self-Editing Context for Claude Code. Example session before and after an edit: two blocks of tool output are cut, the messages stay, and the context falls from 175k to 60k tokens.">
</p>

# Self-Editing Context for Claude Code

A Claude Code mod that lets Claude trim its own context while it works. Claude calls the tool `trim_context`, a fork of the session edits the conversation like a file, and the work goes on in the same turn with a smaller context.

`/compact` replaces the whole conversation by one summary. An edit goes message by message: old tool output and finished steps are cut or shortened, while your messages, Claude's answers, decisions and open work stay in place.

<p align="center">
  <img src="./assets/readme/demo.gif" width="100%" alt="Demo: Claude reads five log files and the context grows to 103k tokens. Claude calls trim_context, a dim row says that the log output was cut, and Claude writes the result file in the same turn. The context is then at 42k tokens.">
  <br><sub>Real session, Claude Code 2.1.358 with Opus 5.6, played at double speed.</sub>
</p>

## Install

In a terminal session of Claude Code:

```
/plugin install self-editing-context --marketplace SSS135/self-editing-context
```

Or from a shell:

```
claude plugin install self-editing-context --marketplace SSS135/self-editing-context
```

Needs a Claude Code version with mods, in the terminal 2.1.287 or later. Written for and tested with 2.1.358 on Windows and Linux. On macOS only the unit tests run. The mod relies on Claude Code behaviour that is not documented, so an update can break it.

To turn it off: `claude plugin disable self-editing-context`.

## What you see

- **Claude decides when to trim.** After every 16k tokens of growth it gets one line: "Context: 175k tokens; at 367k it is cut automatically." 32k tokens before Claude Code compacts, it is told to call the tool now. You don't see these lines.
- **A full context is edited too**, in place of Claude Code's summary. Claude Code summarizes instead if the edit fails, if it would leave 75% or more, right after another edit or summary, and in plan mode. `/compact` always stays Claude Code's own.
- **`/edit-context`** (terminal only) starts an edit by hand.
- **The spinner reads "Editing context"** during an edit. Afterwards a dim row marked ✂ says how large the context was, how much was cut and what. If an edit fails or changes nothing, the row gives the reason.
- **Esc cancels the edit** and the turn. The context stays as it was.
- **Subagents** are edited in the same way, without a message to you. The mod stays out of a workflow's agents: Claude Code starts no fork there, so a full context gets its own summary.
- **It is off where it cannot work:** in sessions without the Agent tool or without a tool to edit files, such as `claude -p --tools Read`, and in subagents that can only read. Claude Code then summarizes as usual. Denying Claude the Agent tool with `--disallowedTools` or a permission rule does not turn it off.

## Benchmarks

### Long coding sessions

We asked Claude to implement a release of Dask, DVC or Conan, one changelog item at a time. We ran seven comparisons across Opus 5.6, Sonnet 5.6 and Haiku 5.5. Each paired default Claude Code with Self-Editing Context 1.0.0 on the same prompts.

Across the 11 edits in those comparisons, the median drop in context size was **85%**. The median edit took **45 seconds**.

Totals for the six comparisons where both patches installed:

| | Default | Self-Editing Context |
|---|---:|---:|
| API cost at list prices, including summaries and edits | $80.85 | $74.86 |
| Time spent on prompts, summed across sessions | 1,013 min | 709 min |
| New tests passed | 266 of 653 | 271 of 653 |
| Existing tests passed | 12,198 of 12,204 | 12,198 of 12,204 |

The mod cost **7.4% less** in total, though it cost more in two comparisons. The sessions took **30% less time** in total, but two default requests timed out. These single runs can’t tell us whether the savings or test differences would hold up on repeat runs.

On DVC, the original Haiku High patch with the mod failed to install in two fresh containers. A [fresh run with the mod](docs/research/2026-12-31-benchmark.md#haiku-high-on-dvc-retry) installed and passed 28 of 133 new tests, versus 29 for default. Both passed all 662 existing tests. The totals above exclude this pair and the retry.

[Results by model, including timeouts and the failed install](docs/research/2026-12-31-benchmark.md) · [Session data (CSV)](docs/research/2026-12-31-sessions.csv)

### What survives an edit?

In [earlier tests with version 0.5.0](docs/research/2026-12-31-benchmark.md#earlier-retention-tests), the mod kept the first-message rule in 25 of 25 ConPact sessions, versus 21 for default compaction. Simply keeping the first message and the most recent text also scored 25. On 21 Compact-Bench sessions the mod kept 24.4% of technical details verbatim, versus 20.7% for default compaction, but left nearly twice as much text.

## Cost

The fork reads your context from the cache and writes the edit. Claude Code then writes the cache again from the first change. In an [early recall test](docs/design.md#measured-2026-12-29) on Opus 5.6, both methods got almost every answer right:

| | Context edit | `/compact` |
|---|---|---|
| Session of about 107k tokens, Opus 5.6, list price | $0.39 to 0.41 | $0.32 to 0.34 |
| Facts recalled afterwards | 45 of 45 | 44 of 45 |
| Pause | 10 to 31 s | 14 to 15 s |

Editing four larger saved contexts cost $1.70 to $2.50 each and took one to three minutes. A [cost simulation](docs/research/2026-12-29-benchmark.md) on published sessions estimated anything from 8% less to 18% more than the default.

An edit also loses things: Claude's thinking after the first changed message, pictures in changed messages (saved as files, with the path left in the text), and tools loaded through ToolSearch, which have to be searched again.

## What it does on your machine

- **Copies of your conversation.** Each edit saves the conversation before and after it, with its pictures, beside the session's transcript in `<session id>/self-editing-context/`, so Claude can look up what was cut. They are deleted once the transcript is older than `cleanupPeriodDays` (Claude Code's setting, 30 days by default) or gone.
- **A working copy** in the temp folder, deleted when the edit ends. If Claude Code is closed in the middle of an edit, a later session deletes it after a day.
- **File access.** The fork may use only file tools and the shell. The mod approves Read, Edit, Write and Grep on the working copy without asking, and Read and Grep on the saved copies of the session, for Claude too. The fork's Edit and Write on any other file are refused. Shell commands follow your permission rules, marked "from the self-editing-context plugin"; without a terminal (`claude -p`) in default mode they are refused.
- **Two environment variables of the Claude Code process**, `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` and `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, are lowered for the moment that starts an edit and then put back. When the mod loads, it resets both to what `env` in your settings says, so values set only in the shell do not count.
- **No network access of its own.** The fork is an agent of your session and uses your plan or API key like any other.

## Details

- In the main conversation, each later message of yours that starts a turn repeats the warning until an edit.
- `/edit-context` shows in the transcript as `/compact by editing (self-editing-context)`.
- Your messages and Claude's answers to them stay in the chat, long answers shortened, older ones more. Tool calls, their output and announcements go first.
- Your answers to Claude's questions still show as the usual block after an edit, in full and with your notes. The lines Claude Code marks `· summary` come back as normal text where the fork keeps them.
- The fork's own notes are hidden in the conversation view; ctrl+o shows them.
- No size lines, warnings or edits in plan mode.
- Idle compaction (`idleCompaction` in the settings) is answered with an edit as well.
- A resumed session keeps its counters.
- A message that was already waiting when you press Esc does not count as new input for Claude Code: until your next one it starts no agent for a mod, so an edit asked for in between fails. It starts again by itself with that next message.
- After an edit the screen can keep showing "Waiting for 1 background agent to finish" and "1 agent". The fork has ended; new prompts work.

**Option** `attempts` (10): how often the fork may hand in the file before the edit is reported as failed.

**Files** in `<session id>/self-editing-context/`:

- `<edit>/original.json`, `edited.json`, `image-N.png`: before, after, and the pictures.
- `log.jsonl`: `told size`, `reminded` (the warning), `edited` (size, attempts, seconds, fork usage), `size after`, `left unchanged`, `freed too little`, `failed`, `repeated` (a blocked edit starts again). `edit did not start` marks a call of the tool that Claude Code did not follow with a compaction.
- `counters.json`: the size after the last edit or at the last line about it, whether the warning is due, and the current size.

## Development

```
claude plugin validate .
claude plugin test .
claude --plugin-dir .
```

How it works, the reasons and the measurements: [docs/design.md](docs/design.md). The mod was called context-fork before 1.0.0; older reports in `docs/research` use that name.

## License

[MIT](LICENSE)
