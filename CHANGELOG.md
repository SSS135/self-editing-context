# Changelog

## 1.0.2

- Off where no fork can edit the context: sessions without the Agent tool or without a tool to edit files (`claude -p --tools Read`), and subagents that can only read. Before, Claude was offered a tool that failed there, and a session with Agent but no editing tools paid for a fork that could change nothing.
- An edit whose fork Claude Code refuses to start is logged.

## 1.0.1

- No more notifications about the edits of subagents.
- The mod stays out of a workflow's agents, where Claude Code starts no fork: no tool, no notes about the size, no failed edits. A full context there gets Claude Code's summary.

## 1.0.0

First public release. Before it the mod was called context-fork.

- Working copies are deleted when their edit ends.
- Saved originals are deleted once the session's transcript is older than `cleanupPeriodDays`.
