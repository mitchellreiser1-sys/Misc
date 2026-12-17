# SNF Analytics (proof of concept)

An in-house view of CMS nursing home data: facility search, a single-facility
report covering Five-Star ratings, health and fire safety surveys, staffing,
quality measures, penalties, and ownership, and a portfolio view for any list
of CCNs or any CMS chain. Public CMS data only.

Saved portfolios are kept in the browser's local storage only. Portfolio names
and lists are never uploaded; the shareable link carries CCNs only.

## How it stays accurate

- **Published values are shown as published.** Nothing CMS publishes is re-derived for display. The one derived figure (occupancy) is labeled.
- **Every refresh must pass reconciliation gates** (`pipeline/validate.py`) before anything publishes:
  file layouts, single CMS release across files, facility count, detail files tie to the facility list,
  state and national averages tie to CMS, overall star ratings rebuild to the published value,
  weighted survey scores tie to cycle scores, penalty detail ties to facility totals, and the
  portfolio rollup method ties to CMS's published averages for every chain.
- **Portfolio figures are derived and labeled as such.** The rollup logic is in `site/rollup.js`, tested in `tests/rollup.test.js`.
- **A failed gate publishes nothing.** The site keeps the last release that passed, the workflow run fails, and an issue is opened.
- **Raw CMS files are archived unmodified** as a GitHub Release per CMS release, with SHA-256 hashes.
- **Blank means "Not available,"** never zero. CMS footnotes are shown verbatim.
- The Data status page on the site shows the checks and source files for the release on display.

## What else it includes

- **Release history** (`pipeline/history.py`, `seed/history.json.gz`): published ratings and flags from each CMS release back to October 2023, seeded from CMS's own archives with `tools/backfill_history.py`. A gate confirms the archive copy of the current release matches the live files. Each refresh appends to the history and saves it to the `snf-state` GitHub release.
- **Portfolio rating history** (`site/monthly.js` `ratingHistory`): every portfolio, chain and owner view lists each facility's published Overall, Health inspection, Staffing and Quality measure star ratings at every CMS release on hand (October 2023 on), on the page (up to 500 facilities) and in the Rating history tab of the Excel download. It reads the same release history as Monthly Changes and matches each facility page's rating history. A rating CMS did not publish, or a release the facility was not in, is blank, never zero. The portfolio average is the simple average of rated facilities, using today's list for every release.
- **Monthly Changes** (`pipeline/changes.py`, `pipeline/ledger.py`, `site/monthly.js`): what changed at every facility between any two CMS releases on hand, from the previous release to all available history (October 2023 on). Net changes between the two releases are kept apart from moves in between (a downgrade during the period stays under Adverse changes only even when the rating ends higher), a facility added to or removed from CMS's list during the period is compared over the part it was listed, and every citation, fine, payment denial and ownership transaction is counted once, in the release where CMS first published it, with its event date, the CMS processing date and the publication date. Materiality thresholds (fine revision $5,000, occupancy 5 points, nurse staffing 10%, certified beds 5) are internal screening assumptions, adjustable on the page; a movement exactly at a threshold qualifies, and every actual movement is listed under All changes. Chain affiliation changes are reported as such, not as changes of operator, and Fine IDs are shown as CMS had published them by the end release. The event ledger (`seed/ledger.json.gz`) was built once from CMS's monthly archives and every quarterly version of the change of ownership file (`tools/build_ledger.py`) and is extended each month from the files the refresh already downloads; the page loads it (`data/timeline.json`) only when opened. A citation, fine or denial that CMS drops and later publishes again is kept as separate appearances and counted once within a period. A fine or payment denial first published during the period and revised later in the same period is counted once as new, and each revision is also listed (original amount or length, every revision, the difference and its CMS publication date), so an extension is identified whether the penalty was first published before or during the period. The latest release comparison reconciles item for item with `data/changes.json`, and the back-test (`tools/check_monthly.js`) checks each replayed release for this, for no later release being visible, and for the ledger rebuilding identically.
- **Email on new data** (`pipeline/notify.py`): sent when a new CMS release publishes. See "Email setup" below.
- **Owner lookup**: every owner, officer, and managing entity across all facilities, matched on the name exactly as CMS publishes it.
- **Repeat citations, cut point bands, rating history, daily staffing detail, and SNF VBP** (`pipeline/extras.py`).
- **Regulatory screening score** (`pipeline/risk.py`): an internal screening aid whose components add to 100, with review tiers. Not a CMS figure and not a credit risk measure. Weights live in one file. `tools/validate_risk.py` tests the score against three years of dated outcomes and writes `seed/risk_validation.json`, which the Risk score page displays. Rerun it whenever the scoring rules change; the page shows the study only when its version matches the live score.
- **Exports**: formatted Excel workbooks and a print layout for PDF, for facility, portfolio, owner, and change reports.
- **Lender narrative draft**: the Subject's State Surveys section, filled from CMS figures only, with `[TBD]` markers for anything CMS does not publish.

Supplementary sources (daily staffing, VBP) never block a refresh. If one is missing or fails its check, that section is left out and the Data status page says why.

## Portfolios (published with the site)

`portfolios.json` holds the shared portfolio list that everyone sees, and those facilities are tracked automatically in the change email. The site has no server, so creating, changing, or deleting a portfolio opens a pre-filled GitHub issue. When the repository owner submits it, `.github/workflows/portfolio-update.yml` runs `tools/apply_portfolio_request.py`, commits the change to this file, and rebuilds the site. Issues from anyone else are ignored, and the request text is handled as data only. When the tool moves behind a login, portfolios are to be saved for all users directly, with no request step.

Decisions already made for that version (Phase II):

- Every portfolio is visible to every logged-in user the moment it is created. There are no private, personal, or draft portfolios.
- Any user can create a portfolio and edit any portfolio.
- Only the portfolio's creator and admins can delete it.
- Changes are recorded with who made them and when.
- Roles: a Bravo employee can view everything and create and edit portfolios; an admin can also delete any portfolio; a super admin can do everything an admin can and also invite users, change roles (including making another super admin), and deactivate accounts.
- The change email is opt-in. Each user can turn it on or off.
- Web address: start on Render's default address. Moving to snf.bravocapital.com is a later step with whoever manages the Bravo domain.
- Hosting: the same Render workspace as the client deal portal.
- Code: a new private repository under the Bravo organization.
- First users: the owner is the only super admin at setup and adds others from inside the tool afterward.
- The public GitHub Pages site is taken down once the private site is confirmed.
- Phase II has not been approved to start. The owner is collecting feedback on Phase I first. **The site is public, so every name and CCN in that file is visible to anyone.** A malformed entry stops the refresh. Move this to a private store when the site moves behind a login.

## Email setup

Add these as repository secrets (Settings, Secrets and variables, Actions). Without them the email step does nothing.

| Secret | Value |
|---|---|
| `ALERT_TO` | Recipient address, or several separated by commas |
| `MAIL_FROM` | Sender, for example `Bravo Capital <no-reply@bravocapital.com>` |
| `RESEND_API_KEY` | API key for the Resend account that sends for bravocapital.com (or use `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`) |
| `WATCHLIST_CCNS` | Optional. CCNs to report on, separated by commas. Copy them from the Portfolios page |

The tracked list and recipients are never written to the run log. To test, run the workflow manually with "force" and "send_email" checked.

## How it stays live

`.github/workflows/snf-refresh.yml` runs daily, asks CMS whether new files exist, and rebuilds only when they do.
No one downloads anything. GitHub runs schedules only from the default branch.

One-time setup: repository Settings, Pages, Source: **GitHub Actions**.

## Run locally

```bash
cd snf-analytics
python -m unittest discover -s tests
node --test tests/rollup.test.js
python -m pipeline.run --force --state-out work/state_out/history.json.gz
python -m http.server 8000 -d dist
```

## How changes between releases are found

- Serious citations (scope and severity G or higher) are matched record by record: facility, survey date and tag. A new citation is found even when an older one leaves CMS's three-cycle window in the same release.
- Fines are matched by CMS Fine ID. A changed dollar amount under the same Fine ID is a revision, shown with the prior amount, the revised amount and the difference.
- Payment denials have no ID. Each is matched by penalty date and start date; a changed length is a revision, not a new denial.
- A rating published for a facility that had none is "newly published", not a downgrade. A rating CMS stops publishing is not treated as zero stars.
- Occupancy above 100% is shown as CMS's figures produce it, flagged, and left out of rankings, market occupancy and trend tests. Each place it is left out says so and gives the count.

## How change of ownership transactions are matched to facilities

CMS's Skilled Nursing Facility Change of Ownership file comes from its enrollment system. Each row is placed in one tier, and the Data status page shows the count in each tier tied to the file's row count.

- **Exact CCN match.** The buyer CCN in the file is a CCN in the current release.
- **Supported match.** About 1% of rows carry the facility's CCN followed by a letter or by 001 (475020B, 335528001). CMS does not explain the suffix and publishes no crosswalk, so it is never simply removed. The transaction is matched only when the buyer is exactly the facility's Legal Business Name and the address on the buyer's Medicare enrollment (CMS Skilled Nursing Facility Enrollments file) is the facility's address. Where exactly one of street type, city or ZIP differs, the ownership file must also show an association dated the effective date; two or more differences make it a possible match. The original identifier and the evidence are shown wherever the transaction appears.
- **Possible match.** The identifier starts with a current CCN but the address evidence is missing or incomplete, for example legal name and ownership date only. It is listed in the register and not added to a facility's history.
- **Unmatched to a current CCN.** Everything else. This alone does not show a facility closed.

The Enrollments file is supplementary. If it cannot be downloaded or read, the last copy that was read is used, matches supported in an earlier release are kept unless something now contradicts them (a different enrollment address, two or more of street type, city and ZIP now differing, an incomplete enrollment address with no house number or street whose state differs or whose city and ZIP both differ, or CMS revising the transaction's buyer or buyer enrollment; a contradicted match is recorded as set aside and can only be restored by a fresh validation against the Enrollments file; each saved match is stored with the buyer, seller, enrollment ID and address it was validated for), and the Data status page shows the date of the saved copy. It cannot stop a refresh.

Recovery limit: the record that a match was set aside is kept in the site's saved state (the `snf-state` release), not in the repository. If that saved state were ever lost, the pipeline would restart from the repository's copy of the matches, which does not carry the set-aside record. A set-aside match could then return in a release where CMS has no enrollment address to check it against: either the Enrollments file is unavailable, or the file is available but that particular enrollment is missing from it. Any release where the enrollment is present re-checks the address and sets the match aside again. If the saved state is ever lost, rebuild it before relying on ownership matching, or review the supported matches against the current Enrollments file. `backtest/OWNERSHIP_MATCHING.md` lists the evidence for every transaction that is not an exact match.

## Back-test

`tools/backtest.py` replays CMS's archived monthly releases through the whole pipeline in order, and for each release recounts the changes straight from CMS's raw files with separate code. `backtest/results.json` keeps one record per release (pipeline result, the site's counts, the independent counts, and whether they agree); `backtest/RESULTS.md` is the readable summary.

## Known limits

- CMS changes file layouts several times a year. The schema gate stops the refresh when that happens; `pipeline/sources.py` then needs updating.
- CMS's download servers reject some non-browser HTTP clients, so downloads use `curl`.
- Staffing figures are CMS's published Payroll-Based Journal measures, not the daily PBJ files. One exception: CMS did not publish the fourth quarter of 2023 census in its monthly files, so that quarter is rebuilt from the PBJ daily file and labeled as rebuilt.
- Occupancy history uses the certified bed count from a release dated inside the census quarter where the monthly history has one. For the two earliest quarters it uses the count reported alongside the census.
- The regulatory screening score measures regulatory risk only and ranks facilities with about 69% accuracy; see the Screening score page. It has not been tested against credit outcomes.
- Owner names are not de-duplicated. The same person can appear under more than one spelling.
- Not included: Medicare cost reports, SNF QRP, market comparisons.
