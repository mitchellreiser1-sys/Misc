# Back-test results

Each CMS monthly release on file was replayed through the whole pipeline in order, the way the scheduled refresh
would have processed it: validation gates, build, saved history, change email, and a browser check of 21 page types.
For every release the changes were also recounted straight from CMS's raw files with separate code
(`independent_counts` in `tools/backtest.py`) and compared with what the site reported.

The full record for each release, including every count, is in `results.json` in this folder.

## Result by release

| CMS release | Compared with | Pipeline | Pages | Site vs independent recount |
|---|---|---|---|---|
| 06/01/2025 |  | Stopped by validation gate |  | Weighted health survey scores tie to cycle scores: 14,698 facilities checked; 14444 do not tie.; Portfolio rollup method ties to CMS chain averages: 0 chains do not tie:  |
| 07/01/2025 |  | Passed | No script errors | First release in the run, nothing to compare |
| 09/01/2025 | 07/01/2025 | Passed | No script errors | Match |
| 10/01/2025 | 09/01/2025 | Passed | No script errors | Match |
| 11/01/2025 | 10/01/2025 | Passed | No script errors | Match |
| 12/01/2025 | 11/01/2025 | Passed | No script errors | Match |
| 02/01/2026 | 12/01/2025 | Passed | No script errors | Match |
| 03/01/2026 | 02/01/2026 | Passed | No script errors | Match |
| 04/01/2026 | 03/01/2026 | Passed | No script errors | Match |
| 05/01/2026 | 04/01/2026 | Passed | No script errors | Match |
| 06/01/2026 | 05/01/2026 | Passed | No script errors | Match |
| 07/01/2026 | 06/01/2026 | Passed | No script errors | Match |
| archive of 08/06/2026 | | Not replayed | | CMS archive is missing health_def, fire_def, qm_mds, qm_claims, ownership, penalties, survey_dates, cutpoints, intervals |
| 08/01/2026 | 07/01/2026 | Passed | No script errors | Match |
| 09/01/2026 | 08/01/2026 | Passed | No script errors | Match |
| 10/01/2026 | 09/01/2026 | Passed | No script errors | Match |
| 11/01/2026 | 10/01/2026 | Passed | No script errors | Match |

15 releases passed. 14 of 14 release-to-release comparisons match the independent recount exactly.

A release stopped by a validation gate is the intended result when CMS's file layout is older than the pipeline supports;
nothing is published in that case.

## What each release contained

Counts are facilities unless the heading says events. "Missed by count rule" is how many facilities the earlier method
(comparing the number of citations or penalties on file) would not have reported.

| CMS release | New immediate jeopardy | Missed by count rule | New actual harm | Missed by count rule | New fines | Missed by count rule | New fine events | Revised fine events | New denials | Denial revisions the count rule called new | Ratings published at 1 or 2 stars (not downgrades) | Facilities over 100% occupancy |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 09/01/2025 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 7 | 154 |
| 10/01/2025 | 727 | 35 | 966 | 130 | 1,587 | 205 | 1,940 | 2,054 | 196 | 0 | 5 | 147 |
| 11/01/2025 | 175 | 2 | 199 | 1 | 102 | 9 | 112 | 101 | 33 | 2 | 1 | 147 |
| 12/01/2025 | 223 | 6 | 369 | 22 | 406 | 26 | 437 | 567 | 107 | 6 | 3 | 123 |
| 02/01/2026 | 335 | 15 | 701 | 59 | 386 | 40 | 423 | 798 | 115 | 2 | 11 | 132 |
| 03/01/2026 | 109 | 1 | 195 | 15 | 221 | 14 | 236 | 311 | 66 | 1 | 7 | 131 |
| 04/01/2026 | 140 | 3 | 280 | 20 | 374 | 19 | 403 | 397 | 68 | 5 | 8 | 136 |
| 05/01/2026 | 183 | 3 | 309 | 21 | 402 | 24 | 436 | 570 | 62 | 3 | 4 | 129 |
| 06/01/2026 | 139 | 4 | 284 | 14 | 355 | 25 | 386 | 440 | 71 | 5 | 9 | 128 |
| 07/01/2026 | 157 | 5 | 288 | 23 | 415 | 13 | 453 | 489 | 82 | 4 | 1 | 139 |
| 08/01/2026 | 154 | 5 | 331 | 21 | 393 | 34 | 435 | 610 | 75 | 1 | 7 | 145 |
| 09/01/2026 | 97 | 2 | 267 | 24 | 393 | 21 | 437 | 489 | 75 | 5 | 9 | 146 |
| 10/01/2026 | 121 | 2 | 277 | 25 | 329 | 21 | 373 | 547 | 47 | 3 | 2 | 122 |
| 11/01/2026 | 122 | 6 | 331 | 26 | 398 | 24 | 451 | 435 | 70 | 2 | 6 | 120 |
| **Total** | **2,682** | **89** | **4,797** | **401** | **5,761** | **475** | **6,522** | **7,808** | **1,067** | **39** | **80** | |

## Special Focus status moves

| CMS release | Moves (prior status -> new status: facilities) |
|---|---|
| 09/01/2025 | None -> SFF: 1; None -> SFF Candidate: 7; SFF -> None: 5; SFF -> SFF Candidate: 2; SFF Candidate -> SFF: 9 |
| 10/01/2025 | None -> SFF Candidate: 126; SFF -> None: 1; SFF Candidate -> None: 114; SFF Candidate -> SFF: 1 |
| 11/01/2025 | None -> SFF Candidate: 43; SFF Candidate -> None: 46 |
| 12/01/2025 | None -> SFF Candidate: 56; SFF Candidate -> None: 53 |
| 02/01/2026 | None -> SFF: 3; None -> SFF Candidate: 71; SFF -> None: 10; SFF -> SFF Candidate: 2; SFF Candidate -> None: 61; SFF Candidate -> SFF: 10 |
| 03/01/2026 | None -> SFF: 1; None -> SFF Candidate: 44; SFF -> None: 8; SFF -> SFF Candidate: 1; SFF Candidate -> None: 38; SFF Candidate -> SFF: 6 |
| 04/01/2026 | None -> SFF Candidate: 68; SFF -> None: 7; SFF -> SFF Candidate: 1; SFF Candidate -> None: 62; SFF Candidate -> SFF: 7 |
| 05/01/2026 | None -> SFF: 1; None -> SFF Candidate: 68; SFF -> None: 3; SFF Candidate -> None: 63; SFF Candidate -> SFF: 5 |
| 06/01/2026 | None -> SFF Candidate: 54; SFF -> None: 5; SFF -> SFF Candidate: 1; SFF Candidate -> None: 50; SFF Candidate -> SFF: 4 |
| 07/01/2026 | None -> SFF: 1; None -> SFF Candidate: 54; SFF -> None: 1; SFF Candidate -> None: 51; SFF Candidate -> SFF: 2 |
| 08/01/2026 | None -> SFF Candidate: 60; SFF -> None: 7; SFF Candidate -> None: 55; SFF Candidate -> SFF: 3 |
| 09/01/2026 | None -> SFF: 1; None -> SFF Candidate: 60; SFF -> None: 3; SFF -> SFF Candidate: 3; SFF Candidate -> None: 56; SFF Candidate -> SFF: 8 |
| 10/01/2026 | None -> SFF Candidate: 57; SFF -> None: 2; SFF -> SFF Candidate: 1; SFF Candidate -> None: 55; SFF Candidate -> SFF: 3 |
| 11/01/2026 | None -> SFF Candidate: 62; SFF -> None: 3; SFF -> SFF Candidate: 2; SFF Candidate -> None: 55; SFF Candidate -> SFF: 6 |

## Change of ownership matching

Every row of CMS's change of ownership file must be accounted for exactly once. The same CMS file (September 2026) and the same
Enrollments file (November 2026) are used for every release, so the counts differ only because the facility list differs.
In one release the Enrollments file is withheld on purpose, to test that supported matches are kept from the saved copy.

| CMS release | Exact CCN | Supported | Kept from saved copy | Possible | Unmatched | Rows in CMS file | Ties to file | Enrollments file |
|---|---|---|---|---|---|---|---|---|
| 07/01/2025 | 5,289 | 48 | 6 | 0 | 3 | 5,340 | Yes | supplied |
| 09/01/2025 | 5,289 | 48 | 6 | 0 | 3 | 5,340 | Yes | supplied |
| 10/01/2025 | 5,287 | 48 | 5 | 0 | 5 | 5,340 | Yes | supplied |
| 11/01/2025 | 5,287 | 48 | 5 | 0 | 5 | 5,340 | Yes | supplied |
| 12/01/2025 | 5,287 | 48 | 5 | 0 | 5 | 5,340 | Yes | supplied |
| 02/01/2026 | 5,287 | 48 | 3 | 0 | 5 | 5,340 | Yes | supplied |
| 03/01/2026 | 5,287 | 48 | 0 | 0 | 5 | 5,340 | Yes | supplied |
| 04/01/2026 | 5,287 | 48 | 0 | 0 | 5 | 5,340 | Yes | supplied |
| 05/01/2026 | 5,287 | 48 | 0 | 0 | 5 | 5,340 | Yes | supplied |
| 06/01/2026 | 5,287 | 48 | 0 | 0 | 5 | 5,340 | Yes | withheld for this release (saved copy used) |
| 07/01/2026 | 5,287 | 48 | 0 | 0 | 5 | 5,340 | Yes | supplied |
| 08/01/2026 | 5,287 | 48 | 0 | 0 | 5 | 5,340 | Yes | supplied |
| 09/01/2026 | 5,287 | 48 | 0 | 0 | 5 | 5,340 | Yes | supplied |
| 10/01/2026 | 5,286 | 48 | 0 | 0 | 6 | 5,340 | Yes | supplied |
| 11/01/2026 | 5,285 | 48 | 0 | 0 | 7 | 5,340 | Yes | supplied |

## Notes

- Ownership matching in older releases: a supported match is "kept from the saved copy" where that release's legal name differs from the buyer's
  (for example before a later name change) while the enrollment address still agrees. The saved matches were validated on the November 2026 release.
- CMS added the Fine ID to its penalty file in June 2026. For earlier releases, and for the June 2026 release itself, fines are matched by penalty date:
  the same date with a different amount is a revision. From July 2026 on, fines are matched by Fine ID.
- Where two archives are more than a month apart, the comparison spans the gap, so counts are larger.
- A facility new to CMS's list is not compared, because it has no prior release. A facility given a new CCN brings its older penalties with it; those are not counted as new.
