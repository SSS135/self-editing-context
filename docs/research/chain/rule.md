# Repository rule, written 2026-12-29 14:58:27 +0100, before any image pull or model run

Data: SWE-Bench Pro V2 (642 issues, own verifier per issue, images ghcr.io/scaleapi/swe-bench_pro-v2). Order: sequential_order.json of swebench-pro-sequential, issues missing in V2 left out ("usable").

1. Candidates: repositories with at least 12 usable issues.
2. Rank by download size of the first 12 usable issues (unique layers, registry manifests): flipt 2.74, qutebrowser 3.38, ansible 3.98, element-web 5.12, NodeBB 5.29, openlibrary 7.82, navidrome 7.86, vuls 10.07, teleport 10.86, webclients 23.84 GiB.
3. Take the first in that rank for which all hold: (a) every tracked path can be checked out on Windows (no case collisions, no forbidden names); (b) the official verifier takes at most 5 minutes per issue at 2 CPUs; (c) 12 issues pass the grader check.
4. Grader check: official verifier in a fresh container: reference patch passes, untouched state fails. An issue that breaks either is replaced by the next usable one in the order.
5. A chain = 12 consecutive issues left after 4. Further chains: next 12 of the same repository, or the next repository in the rank.

## Amendment, 2026-12-29 14:58:57 +0100, still before any image pull or model run

Reason: the first 12 flipt issues hold none of the 51 issues of the official HARD subset (failed by 2 of 5 other model families), so all arms would probably solve everything and success could not be compared. Size is no real limit: Docker's data is on E: with 844 GB free. HARD was fixed by others, with other models, and does not favour an arm.

- Unit: a block = usable issues 1-12, 13-24, ... of a repository in the given order (last incomplete block dropped).
- Point 2 becomes: blocks with at least 3 HARD issues first, by download size: openlibrary 2 (5.84 GiB, 3), vuls 4 (11.65, 3), flipt 3 (14.55, 4), flipt 5 (16.58, 3), webclients 2 (26.42, 3). Then blocks with 2, by size, and so on.
- Points 3 to 5 stay; a replaced issue comes from the usable issues right after the block.

## Chains 2 and 3, 2026-12-29 17:31:58 +0100, before any image pull of these blocks and before any run

- Wanted: blocks of 12 whose issues strong recent models solve in 30 to 70 percent.
- Published per-issue results found: Claude Opus 5.5 on all 51 HARD issues of V2, five harnesses (github.com/oneAI-company/benchmarks): 39 of 51 solved in every run, Claude Code alone 48 of 51. Kimi K3 on all 731 V1 issues: 94.9% (huggingface PCL-RSI-lab). Older models on V1 (Sonnet 4.5: 43.7%), not comparable with Opus 5.6. The issues outside HARD were failed by at most one of five model families.
- Conclusion: no block of 12 lies in that range for models of this strength. The first branch gives nothing.
- So the fallback applies: next two by the existing rule, vuls 4 and flipt 3. Both are Go; the language condition belonged to the first branch.
- In the published data flipt 3 holds two of the few issues Opus 5.5 does not always solve (3 of 5 and 4 of 5); Kimi K3 failed two in flipt 3 and two in vuls 4.
- Results of our own arms played no part.
- 2026-12-29 18:07:16 +0100, before any run: vuls-ef2be3d6 (number 42, HARD) replaced under point 4: its hidden tests need Go modules that the image lacks and the verifier would download; without network neither the reference passes nor could Claude build it. Its place goes to the next usable issue, vuls-436341a4 (number 48), at the end of the chain. chain2 then holds 2 HARD issues.
