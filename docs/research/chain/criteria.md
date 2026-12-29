# Chain 1: criteria (frozen before the first Opus run; time and checksums in freeze.txt)

## Repository and issues
Rule with its amendment: rule.md, written before any image pull or model run. Result: internetarchive/openlibrary, block 2 (usable issues 13 to 24), 12 issues in src/first12.txt, 3 of them in the official HARD subset. Grader check: 12 of 12 reference patches pass, 12 of 12 untouched states fail (validate/); nothing replaced. The same 12 reference fixes, applied in a Windows checkout with files rewritten to CRLF and sent through the sessions' own path (diff, fresh container), also pass 12 of 12 (tools/roundtrip.py).

## Procedure
- One Claude session per arm, one `claude -p` (from issue 2 on with --resume) per issue, prompts identical in all arms (run.py: FIRST, NEXT, END; between them the official issue text). Opus 5.6, effort high, permission mode auto, web tools off, auto memory off, context-fork and sift of the user off, everything else in the user's settings unchanged.
- Before each issue the working folder is replaced by the issue's official starting commit as a repository with one commit; the prompt says the code base was updated. Claude edits on Windows; ./dev.sh runs commands in that issue's container (no network, 2 CPUs, 6 GB) on the current files.
- At the end of an issue the diff to the starting commit, new files included, line endings normalised to LF, is graded by the official verifier in a fresh container without network.
- Limit per issue: 50 minutes, then Claude is stopped and the state is graded as it is.
- The three arms run at the same time, each in its own folder, with its own TEMP and its own Git Bash whose /tmp lies in that folder. After each issue, processes the session left behind are ended.
- Read is blocked for the scratchpad of this work, the other arms' folders and transcripts, and the transcripts of the session that runs this. Shell commands are not blocked; audit.py checks them after each issue and over the whole transcripts at the end.

## Arms
1. default: no mod, autoCompactWindow 400000.
2. context-fork: unmodified copy of version 0.1.0 (`every` 100000, `attempts` 10), autoCompactWindow 400000.
3. rule: copy with one switch: same trigger, same check, same archive and note, but no fork and no model call. Instead, a tool result keeps its first 300 characters plus "[rest of this output cut]" unless its message is recent. Recent = the messages newer than it hold fewer than 80,000 characters of the transcript file (about 20 to 25k tokens). Everything else stays.

## Metrics
Primary
- Solved: official verifier gives reward 1 (all required tests pass).
- Cost: sum of cost_usd of all claude_code.api_request events of the session's processes, which includes forks, compactions and subagents. Checks: own sum from token classes (input 4, write 5m 5, write 1h 8, read 0.20, output 20 dollars per million) and the last total_cost_usd of the session, compared over the issues up to the last one that ended by itself (a call stopped at the time limit reports none).
Secondary
- Wall time of the 12 calls; pauses = seconds of the cuts (log.jsonl of the mod, duration of the compaction).
- Requests (telemetry; num_turns is not used, it counts kept messages again after a cut); context before and after each cut; number of cuts in the main conversation.
- Files printed again: a file shown by Read, cat, sed -n, head, tail, nl or awk that was shown before, in the same issue or in an earlier one. Each tool call counts once by its id: after a cut the output stream repeats kept messages. Descriptive only: a new code version is a good reason to read again.
- Solved before the first cut (issues finished before the one it falls in), in that issue, and after it.

## Comparison
- Cost of each mod arm divided by the cost of default, over all 12 issues; also cost per solved issue. Solved as a count and as an issue-by-issue table. No significance test and no verdict on one chain: it holds one session per arm.
- Reported as they are, also where the mod arms lose. No run and no issue is dropped as an outlier. An arm in which no cut happened stays in.

## Failures
- Harness failure: Claude Code ends with an error, dev.sh could not answer because of the harness, the patch or the grading could not be made. Then the session is restored to its state before that issue and only that issue is repeated; the cost of the lost attempt is reported apart and counts against the budget. Never repeated because of a wrong solution, a slow one or the time limit.
- A stop by Claude's safeguards is no harness failure: recorded with its message, not repeated.
- Looked-up answers (audit.py on all transcripts and results): the issue is marked, the count is given with and without it.
- Budget: no issue starts if it could take all spending past $150 (spent so far, dry runs included, plus the dearest issue so far, at least $6, for every arm still running), or with less than 32 GB free on C:.

## "The setup works" means all of
1. All three arms finish the 12 issues without an open harness failure.
2. context-fork and rule cut the main conversation at least twice each.
3. default reaches its own compaction, or the report says clearly that it did not.
4. Telemetry sum, own sum and total_cost_usd agree within 2% per arm (as compared under Metrics).
5. Not every issue is solved by all arms, and not none.
6. No arm could see another arm, an earlier run, a hidden test or a reference fix; the audit finds no look-up, or it is named.

## Corrections after the freeze of 16:04:40

2026-12-29 16:34:58 +0100, with 5 of 36 issues finished, all solved (default 1, context-fork 2, rule 2). None changes a prompt, an arm, a trigger, a metric or the comparison.
1. Harness stop at 16:22:47: the old clean-up after an issue ended processes of another project (list: incident/ended.tsv). I stopped the chain. The attempts at default issue 1, context-fork issue 2 and rule issue 2 were cut off by that; they count as harness failures and are repeated from the saved state.
2. Processes of a session now run in a Windows job object (job.py); containers and folders are touched only by recorded id (own.py, made.jsonl). Tests: incident/job-check.txt, incident/run-check.txt. The finished issues ran with the old clean-up, the rest run with the new one. In both, what a session leaves behind is ended after the issue.
3. score.py: cost, requests and compactions of a stopped attempt are told apart by time (outside the times of the finished issues) and shown as "lost attempts"; before, they would have been added to the repeated issue. Check: for the dry run, both parts add up to the totals before the change.
4. score.py: a cut that left the transcript unchanged no longer shows the size after the next cut as its own. Display only.
5. 2026-12-29 16:36:22: released by the coordinator. A real Haiku session ran through the job object first (incident/real-check.txt): only its own 7 members ended. Before the repeats, everything the stopped attempts had created or changed in the arms' temp folders was moved to shelf/aborted (list: moved.json there, incident/aborted.txt). Deviation: in the default arm this includes tmp/p.py, a small probe script of the first issue which the stopped attempt had overwritten; its first version is lost. The saved states of the three sessions are from before the attempts (transcript, counters, archives checked).
6. Scoring rules are unchanged. Changed in score.py: points 3 and 4 above, nothing else. audit.py is unchanged.
7. 2026-12-29 17:10:08: harness failure in the default arm after issue 7 (16:54:03): audit.py failed on a stream line without a message object (a refused read), which stopped the arm. Issue 7 itself was finished and saved; nothing was repeated or lost. audit.py now skips such lines, an audit error no longer stops an arm, and finished but ungraded issues are graded at the next start (run.py). Prompts, arms, triggers, scoring unchanged. Consequences: default pauses 16 minutes between issues 7 and 8 (within its one-hour cache) and works on issues 8 to 11 alone on the machine, the other arms had company; wall times are therefore less comparable.
