"""Write the evidence behind every change of ownership transaction that is not an exact CCN match.

  python3 tools/ownership_report.py <CHOW csv> <Enrollments csv> <Provider Information csv> <Ownership csv> <release date> <out.json> <out.md>

For each transaction CMS files under a longer enrollment identifier it records the facility it was
matched to, the legal names, both addresses, the ownership association date and the tier. It also
runs two checks on the rule itself: deliberately wrong pairings, and double counting.
"""
import json
import sys

sys.path.insert(0, ".")
from pipeline import extras, run  # noqa: E402
from pipeline.sources import CCN  # noqa: E402

chow_path, enroll_path, prov_path, own_path, release, out_json, out_md = sys.argv[1:8]
_, crows = run.load(chow_path, lenient=True)
_, erows = run.load(enroll_path, lenient=True)
_, prov = run.load(prov_path)
_, own = run.load(own_path)
P = {p[CCN]: p for p in prov}
official = extras.read_chow(crows)
enroll = extras.read_enrollments(erows)
linked, links, counts = extras.link_chow(official, prov, own, enroll, None, release)
assoc = {}
for r in own:
    d = extras._iso_date(r.get("Association Date", ""))
    if d:
        assoc.setdefault(r[CCN], set()).add(d)


def us(d):
    return "%s/%s/%s" % (d[5:7], d[8:10], d[:4])


records = []
for ccn, deals in linked.items():
    for t in deals:
        if len(t) > 9 and t[9]:
            p = P[ccn]
            e = enroll["by_id"].get(t[6]) or enroll["by_ccn"].get(t[8])
            records.append({"identifier_in_cms_file": t[8], "matched_ccn": ccn, "facility": p["Provider Name"], "effective_date": t[0], "tier": "supported",
                            "buyer": t[1], "seller": t[2], "facility_legal_name": p["Legal Business Name"],
                            "enrollment_found_by": "enrollment ID" if t[6] in enroll["by_id"] else "identifier (the transaction's own enrollment is no longer in the file)",
                            "enrollment_address": "%s, %s, %s %s" % (e[1], e[2], e[3], e[4][:5]) if e else None,
                            "facility_address": "%s, %s, %s %s" % (p["Provider Address"], p["City/Town"], p["State"], p["ZIP Code"][:5]),
                            "ownership_association_on_effective_date": t[0] in assoc.get(ccn, set()), "evidence": t[9]})
        elif len(t) > 10:
            records.append({"identifier_in_cms_file": ccn, "candidate_ccn": t[8], "effective_date": t[0], "tier": "possible", "buyer": t[1], "seller": t[2], "evidence": t[10]})
        elif ccn not in P:
            records.append({"identifier_in_cms_file": ccn, "effective_date": t[0], "tier": "unmatched", "buyer": t[1], "seller": t[2],
                            "doing_business_as": t[4], "buyer_enrollment_state": t[7]})
records.sort(key=lambda r: (r["tier"] != "supported", r["identifier_in_cms_file"], r["effective_date"]))

# Check 1: wrong pairings. Each suffixed enrollment's address against three other facilities that have one.
recs = list(enroll["by_ccn"].values())
wrong = agreed = 0
for i, e in enumerate(recs):
    for j in (1, 2, 3):
        other = recs[(i + j * 7) % len(recs)][0][:6]
        if other == e[0][:6] or other not in P:
            continue
        p = P[other]
        wrong += 1
        agreed += extras.compare_addresses(extras.address_parts(e[1], e[2], e[3], e[4]),
                                           extras.address_parts(p["Provider Address"], p["City/Town"], p["State"], p["ZIP Code"]))[0] in ("full", "minor")
# Check 2: legal name and ownership date only, against the neighbouring CCN (the rule that is NOT used to link)
ccns = sorted(P)
nxt = {c: ccns[(i + 1) % len(ccns)] for i, c in enumerate(ccns)}
tested = name_date = 0
for c, deals in official.items():
    if c in P and deals:
        t, q = deals[0], P[nxt[c]]
        tested += 1
        name_date += extras._name_key(t[1]) == extras._name_key(q["Legal Business Name"]) and t[0] in assoc.get(nxt[c], set())
# Check 3: double counting
keys = [(k if not (len(t) > 9 and t[9]) else t[8], t[0], t[1], t[2]) for k, v in linked.items() for t in v]
supported_bases = [r["matched_ccn"] for r in records if r["tier"] == "supported"]
res = {"cms_release": release, "rows_in_cms_change_of_ownership_file": len(crows), "counts": counts,
       "ties_to_file": counts["exact"] + counts["supported"] + counts["possible"] + counts["unmatched"] == len(crows),
       "checks": {"wrong_pairings_tested_with_the_address_rule": wrong, "wrong_pairings_where_the_address_agreed": agreed,
                  "wrong_pairings_tested_with_legal_name_and_date_only": tested, "wrong_pairings_where_name_and_date_agreed": name_date,
                  "transactions_after_linking": len(keys), "distinct_transactions_after_linking": len(set(keys)),
                  "supported_facilities_that_also_have_an_exact_ccn_transaction": sum(1 for c in set(supported_bases) if c in official),
                  "facilities_with_more_than_one_supported_transaction": len(supported_bases) - len(set(supported_bases))},
       "transactions": records}
json.dump(res, open(out_json, "w"), indent=1)

sup = [r for r in records if r["tier"] == "supported"]
md = ["# Change of ownership matching: evidence for each transaction", "",
      "CMS release %s. CMS's Skilled Nursing Facility Change of Ownership file has %s rows." % (us(release), format(len(crows), ",")), "",
      "| Tier | Transactions |", "|---|---|",
      "| Exact CCN match | %s |" % format(counts["exact"], ","), "| Supported match | %d |" % counts["supported"],
      "| Possible match, not confirmed | %d |" % counts["possible"], "| Unmatched to a current CCN | %d |" % counts["unmatched"],
      "| **Total** | **%s** (%s) |" % (format(sum(counts[k] for k in ("exact", "supported", "possible", "unmatched")), ","), "ties to the file" if res["ties_to_file"] else "DOES NOT TIE"), "",
      "## Why some transactions are not an exact match", "",
      "For about 1% of rows the buyer CCN in CMS's file is the facility's six-character CCN followed by a letter (475020B) or by 001 (335528001).",
      "CMS's data dictionary and data guidance define the CCN as a six-digit number and do not explain the suffix, and CMS publishes no crosswalk.",
      "The same identifiers appear in CMS's Skilled Nursing Facility Enrollments file, which carries an address for each enrollment.",
      "A suffix is never simply removed. A transaction is matched to a facility only when:", "",
      "1. the first six characters are a CCN in the current release;",
      "2. the buyer's legal name is exactly the facility's Legal Business Name in Provider Information; and",
      "3. the address on the buyer's Medicare enrollment is the facility's address: house number, street, city, state and ZIP.",
      "   Where the house number, street name and state agree and exactly one of street type, city or ZIP differs, the facility's ownership file",
      "   must also show an association dated the transaction's effective date.", "",
      "Legal name and ownership date without an enrollment address is a possible match only, and is not added to a facility's history.", "",
      "## Checks on the rule", "",
      "| Check | Result |", "|---|---|",
      "| Wrong pairings tested with the address rule (an enrollment's address against a different facility) | %d tested, %d agreed |" % (wrong, agreed),
      "| Wrong pairings tested with legal name and ownership date only (not used to link) | %s tested, %d agreed |" % (format(tested, ","), name_date),
      "| Transactions after linking, and distinct transactions | %s and %s |" % (format(len(keys), ","), format(len(set(keys)), ",")),
      "| Supported facilities that also have an exact-CCN transaction | %d |" % res["checks"]["supported_facilities_that_also_have_an_exact_ccn_transaction"],
      "| Facilities with more than one supported transaction | %d |" % res["checks"]["facilities_with_more_than_one_supported_transaction"], "",
      "## Supported matches that needed the ownership date", "",
      "| Identifier in CMS file | Facility | Enrollment address | Facility address | What differs |", "|---|---|---|---|---|"]
for r in sup:
    if "differs" in r["evidence"]:
        md.append("| %s | %s (%s) | %s | %s | %s |" % (r["identifier_in_cms_file"], r["facility"], r["matched_ccn"], r["enrollment_address"], r["facility_address"],
                                                    r["evidence"].split("the ", 1)[1].rstrip(")").replace(" on the enrollment differs", "")))
md += ["", "In each of these the buyer is exactly the facility's legal name and the ownership file has an association dated the effective date.", "",
       "Enrollment found by identifier instead of enrollment ID: " + (", ".join("%s (%s)" % (r["identifier_in_cms_file"], r["facility"]) for r in sup if not r["enrollment_found_by"].startswith("enrollment ID")) or "none") + ".",
       "For these the enrollment named on the transaction has since left CMS's Enrollments file; the facility's current enrollment under the same identifier supplies the address.", "",
       "## All supported matches", "",
       "| Identifier in CMS file | Matched CCN | Facility | Effective date | Buyer = legal name | Ownership date | Evidence |", "|---|---|---|---|---|---|---|"]
md += ["| %s | %s | %s | %s | %s | %s | %s |" % (r["identifier_in_cms_file"], r["matched_ccn"], r["facility"], us(r["effective_date"]), r["buyer"],
                                              "Yes" if r["ownership_association_on_effective_date"] else "No", r["evidence"]) for r in sup]
md += ["", "## Possible matches, not confirmed", ""]
poss = [r for r in records if r["tier"] == "possible"]
md += (["| Identifier | Candidate CCN | Effective date | Buyer | Evidence |", "|---|---|---|---|---|"] +
       ["| %s | %s | %s | %s | %s |" % (r["identifier_in_cms_file"], r["candidate_ccn"], us(r["effective_date"]), r["buyer"], r["evidence"]) for r in poss]) if poss else ["None in this release."]
md += ["", "## Unmatched to a current CCN", "",
       "The identifier is not a CCN in this release. That alone does not show the facility closed.", "",
       "| Identifier | Effective date | Buyer | Doing business as | Buyer's enrollment state |", "|---|---|---|---|---|"]
md += ["| %s | %s | %s | %s | %s |" % (r["identifier_in_cms_file"], us(r["effective_date"]), r["buyer"], r["doing_business_as"], r["buyer_enrollment_state"]) for r in records if r["tier"] == "unmatched"]
md.append("")
open(out_md, "w").write("\n".join(md))
print(json.dumps({"counts": counts, "checks": res["checks"], "ties": res["ties_to_file"]}, indent=1))
