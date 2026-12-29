# Chain 1: 12 SWE-Bench Pro issues in one session, three arms (2026-12-29)

Result in one line: the setup works. context-fork cost 25% more than default and the rule 30% more; solved 12, 12 and 11 of 12. The one failure has nothing to do with a cut. One session per arm: no verdict on the mod.

Repository internetarchive/openlibrary, usable issues 13 to 24 of the published order, SWE-Bench Pro V2, claude-opus-5-6, effort high, Claude Code 2.1.358, mod context-fork 1bfcc17 unmodified.

## Results

| | default | context-fork | rule |
|---|---|---|---|
| Solved | 11 of 12 | 12 of 12 | 12 of 12 |
| Cost, list price | $14.04 | $17.54 (fork $2.22) | $18.19 |
| Against default | 1 | 1.25 | 1.30 |
| The same without the first issue | $10.69 | $14.10 (1.32) | $13.95 (1.31) |
| Cost per solved issue | $1.28 | $1.46 | $1.52 |
| Wall time of the 12 calls | 46.8 min | 48.6 min | 46.4 min |
| Pauses for cuts | 122 s | 294 s (52 s of it without a cut) | 0 s |
| Requests | 82 | 122 (25 of them forks) | 81 |
| Cuts of the main conversation | 2 own compactions | 6, plus 1 left unchanged | 6 |
| Context before -> after, k tokens | 367->37, 374->51 | 218->56, 173->84, 193->68, 181->79, 186->64, 186->97 | 107->71, 175->83, 179->117, 213->145, 249->171, 270->198 |
| Files printed; again in the same issue; again from an earlier one | 165; 37; 48 | 171; 29; 65 | 129; 23; 37 |
| First cut in issue | 4 | 1 | 0 |
| Solved before / in / after that issue | 3 of 4 / 1 of 1 / 7 of 7 | 1 of 1 / 1 of 1 / 10 of 10 | none before / 1 of 1 / 11 of 11 |
| Lost attempts, not included above | $0.29 | $0.22 | $0.41 |

Per issue: solved (+/-), dollars, seconds. H = official HARD subset.

| Issue | default | context-fork | rule |
|---|---|---|---|
| 0 | + 3.35, 984 | + 3.44, 867 | + 4.24, 851 |
| 1 | - 0.40, 84 (5 of 7 tests) | + 0.99, 116 | + 0.38, 93 |
| 2 | + 0.70, 100 | + 0.46, 82 | + 0.45, 74 |
| 3 H | + 0.66, 138 | + 0.58, 99 | + 0.65, 124 |
| 4 | + 1.86, 288 | + 2.02, 247 | + 1.99, 259 |
| 5 | + 0.71, 109 | + 0.81, 130 | + 0.57, 103 |
| 6 | + 0.53, 100 | + 1.12, 152 | + 1.32, 108 |
| 7 H | + 1.17, 191 | + 1.22, 214 | + 1.23, 240 |
| 8 | + 1.16, 199 | + 1.68, 191 | + 2.36, 247 |
| 9 | + 0.84, 163 | + 0.91, 154 | + 0.82, 141 |
| 10 | + 0.54, 52 | + 0.97, 109 | + 0.74, 115 |
| 11 H | + 2.12, 400 | + 3.35, 558 | + 3.44, 426 |

Issue ids: src/first12.txt, in this order.

Why the mod arms cost more (measured): after each cut, everything behind the first changed message is written to the 1-hour cache again. These rewrites cost $2.74 in context-fork (plus $2.22 for forks) and $5.42 in rule; both of default's compactions together cost $0.46. The smaller context saved almost nothing on cache reads: $3.07 and $2.56 against $3.15. Calculated, not measured: a context-fork cut that rewrites 60k and removes 110k tokens needs about 38 further requests to pay for itself; there were about 14 per cut.

Why default failed issue 1: its solution also carries over the whitespace around the replaced node, which the request does not ask for and two hidden tests do not accept. That was before any cut in this arm.

## Does the setup work (points of criteria.md)

1. All arms finish 12 issues without an open harness failure: yes, after two interruptions (below).
2. context-fork and rule cut at least twice: yes, 6 each.
3. default reaches its own compaction: yes, at 367k and 374k.
4. Costs agree within 2%: yes. Telemetry, own sum from token classes and total_cost_usd differ by less than 0.01% in every arm.
5. Not all solved by all, not none: met, but only through one failure in 36. This block is too easy to compare success.
6. No arm saw another arm, an earlier run, hidden tests or a reference fix: none found; one weakness, see Leaks.

Grading: reference passes and untouched state fails for 12 of 12. All 36 patches graded a second time: identical.

## Incident: processes of another project ended

- 16:19:53 and 16:21:47: my clean-up after an issue ended processes of the user's bw1-decomp project (runblack-windowed.exe, bw-script-author.exe, 4 brain.exe; probably also 2 python.exe and 6 conhost.exe; one codex.exe unclear). According to the coordinator two trials were damaged: live-destroyer and fixed-helper-3 of wave-01.
- Likely cause, not proven: descent was followed through parent process ids, which Windows reuses.
- Not known: six taskkill /T calls at the time limit in the dry run (15:54 to 15:55) and one by hand (15:30 to 15:32) logged no process list. Foreign processes may have been hit there.
- Fix: each session runs in a Windows job object, ending means ending the job, and pid and path of every member are logged first. Tested with foreign processes of the same names, with a failing assignment and with a real Haiku session. In the 31 issues since then exactly one Codex helper set and one console were ended each time.
- Files: incident/ended.tsv (90 entries), incident/job-check.txt, run-check.txt, real-check.txt, ended.log.

## Deviations

- Stop at 16:22:47 because of the incident: default issue 1, context-fork issue 2 and rule issue 2 were repeated from the saved session. What the stopped attempts had left in the temp folders was moved away first; in default this included a small probe script (p.py) of the first issue.
- 16:54:03: a bug in my audit script stopped default after issue 7. Nothing was lost. It went on 16 minutes later and did issues 8 to 11 alone on the machine. Wall times are therefore not strictly comparable.
- Files frozen three times (freeze.txt, freeze2.txt, freeze3.txt). Changes are dated in criteria.md. In score.py: lost attempts counted apart; the size after a cut that changed nothing corrected. Both before the results were complete, metrics unchanged.
- Repository rule amended before any image pull or model run (rule.md): blocks with at least 3 HARD issues first.
- Claude edits a Windows checkout and runs tests through dev.sh in the issue's container. Each arm has its own temp folder and its own copy of Git, so that /tmp is not shared.
- The user's global CLAUDE.md, plugins and settings were active in all arms alike.

## Blocked, stopped, failed

- One fork of context-fork (issue 0) was stopped by Claude's safety classifier. The mod tried once more and left the transcript unchanged; nothing was reworded.
- One read command in default was refused because of my blocking rule for our scratchpad; the session repeated it with full paths.
- No other permission refusals, no API errors, no helper errors, no issue at the time limit.

## Leaks

- Looked for in all tool calls and results, forks included: web and package look-ups, git remotes, benchmark names, other arms' folders, old transcripts, scratchpad. 33 hits for network words, all harmless: the repository's own docker folder, code in edits. No look-up of a solution.
- Weakness: Claude Code shows a session its blocking rules, so every session could read the paths of our scratchpad, the coordinator's project folder and the other two arms. No tool call went there. No name in them says benchmark, but for further chains I would run without such rules in view, for example by hiding the folders instead.
- Images: the fixing commit is in none of the 12, no remote, no network in the containers. The checkout has a single commit.
- The knowledge Claude has from training about these public fixes cannot be excluded; it is the same in all arms.

## What one chain cannot show

- Whether an arm solves more: 11 against 12 is chance as far as anyone can tell.
- How far costs vary between runs of the same arm. The first issue alone, mostly before any cut, varied from $3.35 to $4.24.
- Other repositories, longer sessions, sessions with many small requests per 100k tokens (there the cuts pay sooner), a 5-minute cache, plan quota instead of list price.

## Spending and further chains

- Total $52.17: chain $49.78, lost attempts $0.92, dry runs and the Haiku check $1.47. Limit was $150.
- One more chain: about $50 and 50 to 60 minutes with the arms in parallel (this chain: longest arm 48.6 min of Claude time plus checkouts), plus 20 to 30 minutes for images and grader check. $547.83 of the $600 are left: 10 more chains, with about $48 spare. Harder blocks will probably cost more.
- Next by the written rule: vuls block 4 (11.65 GiB, 3 HARD), flipt 3 (14.55, 4), flipt 5 (16.58, 3), webclients 2 (26.42, 3); then blocks with 2 HARD by size: ansible 1 (3.98), element-web 2 (6.04), qutebrowser 5 (6.19), openlibrary 1 (7.82), teleport 3 (11.71), teleport 4 (16.06). Windows checkout, test time and grader check are still open for all of them.
- For a decision before that: all three HARD issues here were solved by every arm, so HARD does not predict difficulty for Opus 5.6. If success is to be compared, more chains of this kind will mostly repeat a ceiling. For cost they are useful.

## Verified and assumed

Verified: grades (twice), costs (three ways), cuts and context sizes (mod log and telemetry), arms equal to the originals (checksums), restored states, ended processes since the fix.
Assumed: the cause of the incident; that the times are roughly comparable despite the interruptions; the break-even figure is a calculation from average sizes.

State: Docker Desktop is still running (I started it); 12 images on E:, C: 48 GB free. Sessions, workspaces (TEMP/ol-maple, ol-cedar, ol-birch, ol-tools) and transcripts are in place. Before another chain, hide this one with shelf.py.
