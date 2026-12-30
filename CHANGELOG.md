# Changelog

## 1.0.1

- No more notifications about the edits of subagents.
- The mod stays out of a workflow's agents, where Claude Code starts no fork: no tool, no notes about the size, no failed edits. A full context there gets Claude Code's summary.

## 1.0.0

First public release. Before it the mod was called context-fork.

- Working copies are deleted when their edit ends.
- Saved originals are deleted once the session's transcript is older than `cleanupPeriodDays`.
