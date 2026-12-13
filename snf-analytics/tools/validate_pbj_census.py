"""Check the method used to rebuild the fourth quarter of 2023 census.

CMS did not publish that quarter's "Average Number of Residents per Day" in its monthly files, so the
site rebuilds it from CMS's Payroll Based Journal daily file: the facility's MDS census summed over the
quarter's days and divided by the number of days reported. This script applies the same method to a
quarter CMS did publish and compares the two, facility by facility.

  python3 tools/validate_pbj_census.py <PBJ daily csv> <Provider Information csv for the same quarter> <out.json> <out.md>
"""
import csv
import json
import sys

sys.path.insert(0, ".")
from pipeline import extras  # noqa: E402

pbj_path, prov_path, out_json, out_md = sys.argv[1:5]
agg, quarter, _ = extras.read_pbj(pbj_path)
published = {}
with open(prov_path, encoding="utf-8-sig", newline="") as f:
    for r in csv.DictReader(f):
        v = (r.get("Average Number of Residents per Day") or "").strip()
        published[r["CMS Certification Number (CCN)"]] = float(v) if v else None
        date = r["Processing Date"]

both = [c for c in published if published[c] is not None and c in agg and agg[c]["days"]]
diffs = {c: round(agg[c]["census"] / agg[c]["days"], 1) - published[c] for c in both}
exact = [c for c in both if abs(diffs[c]) < 0.05]
off = sorted((c for c in both if abs(diffs[c]) >= 0.05), key=lambda c: -abs(diffs[c]))
res = {
    "pbj_quarter": quarter, "cms_release_compared": date,
    "facilities_in_cms_release": len(published),
    "facilities_with_a_published_census": sum(1 for v in published.values() if v is not None),
    "facilities_in_pbj_file": len(agg),
    "facilities_tested_in_both": len(both),
    "matched_to_one_decimal": len(exact),
    "not_matched": len(off),
    "share_matched": round(len(exact) / len(both), 6),
    "largest_differences": [{"ccn": c, "rebuilt": round(agg[c]["census"] / agg[c]["days"], 1), "published": published[c], "difference": round(diffs[c], 1),
                             "days_reported": agg[c]["days"]} for c in off[:25]],
    "published_census_but_not_in_pbj": sum(1 for c, v in published.items() if v is not None and c not in agg),
    "in_pbj_but_no_published_census": sum(1 for c in agg if published.get(c) is None),
}
json.dump(res, open(out_json, "w"), indent=1)
md = ["# Check of the method used to rebuild the Q4 2023 census", "",
      "CMS did not publish the fourth quarter of 2023 \"Average Number of Residents per Day\" in its monthly files. The site rebuilds",
      "it from CMS's Payroll Based Journal (PBJ) daily file: MDS census summed over the quarter, divided by the days reported.",
      "To test the method, it was applied to %s, a quarter CMS did publish (release of %s), and compared facility by facility." % (quarter, date), "",
      "| Item | Count |", "|---|---|",
      "| Facilities with a published census in the CMS release | %s |" % format(res["facilities_with_a_published_census"], ","),
      "| Facilities in the PBJ daily file | %s |" % format(res["facilities_in_pbj_file"], ","),
      "| Facilities tested (in both) | %s |" % format(len(both), ","),
      "| Rebuilt figure equals the published figure to one decimal | %s (%.2f%%) |" % (format(len(exact), ","), 100 * len(exact) / len(both)),
      "| Not equal | %s |" % format(len(off), ","),
      "| Published census but not in the PBJ file (cannot be rebuilt) | %s |" % format(res["published_census_but_not_in_pbj"], ","),
      "| In the PBJ file but no published census | %s |" % format(res["in_pbj_but_no_published_census"], ","), "",
      "## Facilities that did not match", "", "| CCN | Rebuilt | Published | Difference | Days reported |", "|---|---|---|---|---|"]
md += ["| %s | %.1f | %.1f | %+.1f | %d |" % (d["ccn"], d["rebuilt"], d["published"], d["difference"], d["days_reported"]) for d in res["largest_differences"]]
md += ["", "Limit: the test is on %s, not on Q4 2023 itself, because CMS published no Q4 2023 figure to compare with. It shows the method" % quarter,
       "reproduces CMS's figure where one exists; it cannot show that CMS would have published the same Q4 2023 figure.", ""]
open(out_md, "w").write("\n".join(md))
print(json.dumps({k: v for k, v in res.items() if k != "largest_differences"}, indent=1))
