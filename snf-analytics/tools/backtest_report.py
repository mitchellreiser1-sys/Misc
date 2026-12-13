"""Write backtest/RESULTS.md, the readable summary of backtest/results.json.

  python3 tools/backtest_report.py backtest/results.json backtest/RESULTS.md
"""
import json
import sys

src, dst = sys.argv[1], sys.argv[2]
R = json.load(open(src))["releases"]


def md_date(d):
    return "%s/%s/%s" % (d[5:7], d[8:10], d[:4]) if d else ""


out = ["# Back-test results", "",
       "Each CMS monthly release on file was replayed through the whole pipeline in order, the way the scheduled refresh",
       "would have processed it: validation gates, build, saved history, change email, and a browser check of 21 page types.",
       "For every release the changes were also recounted straight from CMS's raw files with separate code",
       "(`independent_counts` in `tools/backtest.py`) and compared with what the site reported.", "",
       "The full record for each release, including every count, is in `results.json` in this folder.", "",
       "## Result by release", "",
       "| CMS release | Compared with | Pipeline | Pages | Site vs independent recount |", "|---|---|---|---|---|"]
ok = matched = compared = 0
for r in R:
    date = md_date(r.get("cms_processing_date"))
    if r["status"] == "NOT REPLAYED":
        out.append("| archive of %s | | Not replayed | | %s |" % (md_date(r["archive"][:10]), r["reason"])); continue
    notes = r.get("notes", "")
    pages = "No script errors" if "no script errors" in notes else "PROBLEMS" if "PAGE PROBLEMS" in notes else ""
    if r["status"] == "OK":
        ok += 1
    if "site_matches_independent_count" in r:
        compared += 1; matched += r["site_matches_independent_count"]
        cmp_ = "Match" if r["site_matches_independent_count"] else "DIFFERENT: " + json.dumps(r["differences_site_vs_independent"])
    else:
        cmp_ = "First release in the run, nothing to compare" if r["status"] == "OK" else "; ".join(x[7:140] for x in r.get("validation_failures", []))
    status = {"OK": "Passed", "BLOCKED": "Stopped by validation gate"}.get(r["status"], r["status"])
    out.append("| %s | %s | %s | %s | %s |" % (date, md_date(r.get("compared_with")), status, pages, cmp_))
out += ["", "%d releases passed. %d of %d release-to-release comparisons match the independent recount exactly." % (ok, matched, compared), "",
        "A release stopped by a validation gate is the intended result when CMS's file layout is older than the pipeline supports;",
        "nothing is published in that case.", "",
        "## What each release contained", "",
        "Counts are facilities unless the heading says events. \"Missed by count rule\" is how many facilities the earlier method",
        "(comparing the number of citations or penalties on file) would not have reported.", "",
        "| CMS release | New immediate jeopardy | Missed by count rule | New actual harm | Missed by count rule | New fines | Missed by count rule | New fine events | Revised fine events | New denials | Denial revisions the count rule called new | Ratings published at 1 or 2 stars (not downgrades) | Facilities over 100% occupancy |",
        "|---|---|---|---|---|---|---|---|---|---|---|---|---|"]
tot = {}
keys = ["ij", "ij_missed_by_count_rule", "harm", "harm_missed_by_count_rule", "fines", "fines_missed_by_count_rule", "new_fine_events", "revised_fine_events",
        "denials", "denial_revisions_count_rule_called_new", "rating_published_at_1_or_2_not_a_downgrade", "over_100_occupancy"]
for r in R:
    i = r.get("independent_counts_from_raw_cms_files")
    if not i:
        continue
    out.append("| %s | %s |" % (md_date(r["cms_processing_date"]), " | ".join("{:,}".format(i[k]) for k in keys)))
    for k in keys[:-1]:
        tot[k] = tot.get(k, 0) + i[k]
if tot:
    out.append("| **Total** | %s | |" % " | ".join("**{:,}**".format(tot[k]) for k in keys[:-1]))
out += ["", "## Special Focus status moves", "", "| CMS release | Moves (prior status -> new status: facilities) |", "|---|---|"]
for r in R:
    i = r.get("independent_counts_from_raw_cms_files")
    if i:
        out.append("| %s | %s |" % (md_date(r["cms_processing_date"]), "; ".join("%s: %d" % kv for kv in sorted(i["sff_moves"].items())) or "None"))
out += ["", "## Change of ownership matching", "",
        "Every row of CMS's change of ownership file must be accounted for exactly once. The same CMS file (September 2026) and the same",
        "Enrollments file (November 2026) are used for every release, so the counts differ only because the facility list differs.",
        "In one release the Enrollments file is withheld on purpose, to test that supported matches are kept from the saved copy.", "",
        "| CMS release | Exact CCN | Supported | Kept from saved copy | Possible | Unmatched | Rows in CMS file | Ties to file | Enrollments file |", "|---|---|---|---|---|---|---|---|---|"]
for r in R:
    o = r.get("ownership_matching")
    if o:
        c = o["site_reconciliation"]
        out.append("| %s | %s | %s | %s | %s | %s | %s | %s | %s |" % (md_date(r["cms_processing_date"]), "{:,}".format(c.get("exact", 0)), c.get("supported"), c.get("kept_from_cache"), c.get("possible"),
                                                                 c.get("unmatched"), "{:,}".format(o["rows_in_cms_file"]), "Yes" if o["ok"] else "NO", o["enrollments_file"] + (" (saved copy used)" if c.get("enroll_cached") else "")))
out += ["", "## Notes", "",
        "- Ownership matching in older releases: a supported match is \"kept from the saved copy\" where that release's legal name differs from the buyer's",
        "  (for example before a later name change) while the enrollment address still agrees. The saved matches were validated on the November 2026 release.",
        "- CMS added the Fine ID to its penalty file in June 2026. For earlier releases, and for the June 2026 release itself, fines are matched by penalty date:",
        "  the same date with a different amount is a revision. From July 2026 on, fines are matched by Fine ID.",
        "- Where two archives are more than a month apart, the comparison spans the gap, so counts are larger.",
        "- A facility new to CMS's list is not compared, because it has no prior release. A facility given a new CCN brings its older penalties with it; those are not counted as new.",
        ""]
open(dst, "w").write("\n".join(out))
print("written", dst)
