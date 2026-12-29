# Chains 2 and 3: criteria

Frozen per chain before its first Opus run (freeze-chain2.txt, freeze-chain3.txt; warm.json gains the images of chain 3 in between). Check inside the first four issues of the context-fork arm: a log line `edit did not start` stops that arm.

Everything in criteria.md holds (prompts apart from project name and example command, model, effort, settings, metrics, comparison, failures), with these differences.

## Arms
1. default: as in chain 1.
2. context-fork: new version of the mod, commit 232ae09, unmodified copy without docs/ and tests/ (checksums in the freeze files equal the blobs of the commit). It edits nothing by itself: Claude is reminded at every 100k tokens of growth and once at 85% of the compaction size, and may call the tool trim_context. The prompts say nothing about the tool. Zero edits is a valid result; nothing is repeated or tuned for it.
3. rule: unchanged copy from chain 1 (automatic cut at every 100k tokens of growth, no model call).
autoCompactWindow 400000 in all arms. Variables beginning with CLAUDE are removed from the environment of every session, CLAUDE_AUTOCOMPACT_PCT_OVERRIDE among them; the user's settings do not set it.
Chain 1's context-fork arm was version 0.1 and is reported apart, never pooled. default and rule may be pooled over the three chains.

## Issues
- chain2: future-architect/vuls, block 4 with one replacement (src/ids2.txt). chain3: flipt-io/flipt, block 3 (src/ids3.txt). Choice and replacement: rule.md, "Chains 2 and 3".

## Images and grading
- Go compiles everything anew in a fresh container (6 minutes and more under load). Therefore every issue has an own image: the official one plus a Go build cache filled on the untouched starting state (tools/warm.py; build and test binaries only, no test run, source tree checked as unchanged). All arms and the grading during the run use it.
- Grader check (reference passes, untouched state fails) and the CRLF round trip in these images before the freeze: incident/validate-warm-chain<n>.txt, incident/roundtrip-chain<n>.txt.
- After the runs every patch is graded again in a fresh container of the official image, and the reference and untouched state there too. If the two gradings differ, the official image counts and the difference is reported.
- Files ignored by the project's .gitignore reach neither the container nor the patch; dev.sh says so.

## Procedure
- Two runners (run.py chain2, run.py chain3), up to 6 sessions and 6 containers at once. Containers: 1.33 CPUs, 4300 MB, GOMAXPROCS=2 (chain 1: 2 CPUs, 6 GB). Wall times are times under load, not comparable with chain 1.
- At most two gradings at once over both runners, each in one of the six container slots: an arm can wait for a slot between two issues; that is not in its wall time.
- Slots, grading, budget and the lists made.jsonl, ended.log, sessions.txt, spend.md are guarded by file locks over both runners (locks.py; tests incident/locks-check.txt, incident/run-check2-first.txt, incident/run-check2.txt).
- An issue starts only if spent + set aside for running issues + the dearest issue so far in chains 2 and 3 (at least $6) stays below $280 for everything and $220 for chains 2 and 3.
- Load: free memory and CPU of the whole machine every 10 s (load-<set>.jsonl). Below 10 GB free, or above 80% CPU over 3 minutes, a new issue waits while 3 or more of our containers run, at most 40 minutes. A running issue is not stopped. After each container its image's page cache is given back (evict.py).
- No Read blocks in the settings any more, because Claude Code shows them to the session with the paths in them. The audit covers all arms of all sets, over every tool call. Earlier runs are hidden (shelf.py).

## Measures of the context-fork arm (score.py, compare.py)
- Reminders given (context size, growth); reminders followed by a completed edit before the next reminder or the end of the chain, as a share.
- Each call of trim_context: start of an issue (no other tool call of the main conversation before it), end of an issue (none after it), else middle, with the number of calls before and after.
- Per edit: tokens before and after, seconds, attempts; fork cost; cache rewrite. Edits left unchanged, failed, not started; stopped forks with their message.
- Compactions of Claude Code itself that are left, known by their own request (query_source compact), in every mod arm.

## Scoring over the chains (compare.py)
- Cost ratio to default per chain; per issue the ratio of the same issue, with geometric mean, median, quartiles, range. Issues are not independent inside a session: no significance claim.
- Cache rewrite of a cut: what the first main request after a completed cut writes to the cache, times the list price. Same rule for edits and compactions; it includes what is new in that request. For chain 1 the report had counted only writes above 40k tokens; with the new rule the mod arms keep their numbers and default gets $0.46 instead of none.
- Requests per cut: main requests after the first cut divided by the number of completed cuts.
- score.py: file names for "printed again" follow the project (Go and web files for vuls and flipt). Chain 1 rescored: identical results.
- Solved per arm; for every issue on which the arms differ, the failed tests and the reason.
