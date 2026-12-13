# Monthly Changes back-test

Each archived CMS release from June 2025 through October 2026 was replayed in order through the full
monthly refresh, starting from the shipped event ledger cut at that release, followed by the current
November 2026 files.

Counts: the replay covers 16 archives plus the November 2026 files, 17 entries in `results.json`.
- 15 builds succeeded: 14 archives (July 2025 through October 2026) and the November 2026 files.
- The June 2025 archive (2025-06-25.zip) is blocked by validation, as in every earlier back-test, and
  produces no build.
- The August 6, 2026 archive (2026-08-06.zip) is a partial CMS posting and is skipped; the complete
  August 2026 release (2026-08-26.zip) is replayed instead.
- 14 of the 15 builds are compared with `changes.json` item for item, with no differences (September
  2025 through November 2026). The July 2025 build is not compared item for item: with no saved event
  history before it, its `changes.json` compares fine and citation totals only.

For every release that built, `tools/check_monthly.js` confirmed:

- the release history the page uses ends at that release, with no later release visible;
- the comparison with the previous release reproduces `data/changes.json` item for item;
- every period preset (previous release, 3, 6, 12 and 24 months, year to date, all history) runs
  without listing any facility and change type twice;
- the ledger the refresh extended matches the shipped ledger cut at that release (publication dates
  and change of ownership versions aside, since the replay supplies them differently).

| Release | Compared with | Monthly Changes items | changes.json items | Differences | Ledger matches shipped history |
|---|---|---|---|---|---|
| 2025-07-01 | 2025-06-01 | 20,198 | 19,596 | not compared (totals only) | Yes |
| 2025-09-01 | 2025-07-01 | 461 | 461 | 0 | Yes |
| 2025-10-01 | 2025-09-01 | 23,508 | 23,508 | 0 | Yes |
| 2025-11-01 | 2025-10-01 | 1,975 | 1,975 | 0 | Yes |
| 2025-12-01 | 2025-11-01 | 3,968 | 3,968 | 0 | Yes |
| 2026-02-01 | 2025-12-01 | 17,873 | 17,873 | 0 | Yes |
| 2026-03-01 | 2026-02-01 | 3,288 | 3,288 | 0 | Yes |
| 2026-04-01 | 2026-03-01 | 15,619 | 15,619 | 0 | Yes |
| 2026-05-01 | 2026-04-01 | 4,216 | 4,216 | 0 | Yes |
| 2026-06-01 | 2026-05-01 | 3,823 | 3,823 | 0 | Yes |
| 2026-07-01 | 2026-06-01 | 15,375 | 15,375 | 0 | Yes |
| 2026-08-01 | 2026-07-01 | 4,272 | 4,272 | 0 | Yes |
| 2026-09-01 | 2026-08-01 | 3,825 | 3,825 | 0 | Yes |
| 2026-10-01 | 2026-09-01 | 15,341 | 15,341 | 0 | Yes |
| 2026-11-01 | 2026-10-01 | 4,015 | 4,015 | 0 | n/a (current files) |
The July 2025 release is the first one replayed. With no saved event history before it, `changes.json`
compares fine and citation totals only for that release, so the two are not compared item for item; the
ledger check passes. All other results in `results.json` are identical to the previous back-test.

Two ledger defects were found by this back-test and corrected before publication: a citation or payment
denial that CMS dropped and later published again kept only its latest appearance (722 citation and 19
denial appearances recovered), and cutting the ledger back to an earlier release kept each fine's later
Fine ID, which a historical replay should not see.

## December 2026 audit corrections

The back-test was rerun after the audit corrections (partial coverage for facilities added or removed
during a period, intervening moves tracked apart from net direction, qualified chain affiliation
language, Fine IDs as of the end release, inclusive thresholds, all operating movements under All
changes, payment denial revisions). Every replayed release again passed all four checks, the
release-to-release comparison still matches `changes.json` item for item, and all other results are
identical to the previous back-test. Preset totals are higher by design: below-threshold occupancy and
staffing movements are now listed under All changes, and facilities listed for part of a period are now
compared over that part (all history at November 2026: 100,073 items before, 117,065 after).

Layout before and after: `layout/` (screenshots, and the automated overflow audit of 45 views:
24 with overflow before, none after).
