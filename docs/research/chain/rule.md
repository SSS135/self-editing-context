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
