"""Reconciliation gates. A failed gate stops the refresh before anything publishes.

Levels:
  gate  the refresh fails and the previously published data stays live
  info  reported on the Data Status page but does not block publishing
"""
import statistics
from collections import Counter, defaultdict

from .metrics import num, recomputed_overall, weighted_health_score
from .sources import CCN, DATASETS

# Provider-level columns whose simple mean ties to the CMS State US Averages
# file. Columns in INFO_AVERAGES are known to differ slightly in a few states
# (CMS applies exclusions that are not published), so they are reported only.
GATE_AVERAGES = [
    "Overall Rating", "Health Inspection Rating", "QM Rating", "Staffing Rating",
    "Average Number of Residents per Day",
    "Reported Nurse Aide Staffing Hours per Resident per Day",
    "Reported LPN Staffing Hours per Resident per Day",
    "Reported RN Staffing Hours per Resident per Day",
    "Reported Licensed Staffing Hours per Resident per Day",
    "Reported Total Nurse Staffing Hours per Resident per Day",
    "Total number of nurse staff hours per resident per day on the weekend",
    "Registered Nurse hours per resident per day on the weekend",
    "Reported Physical Therapist Staffing Hours per Resident Per Day",
    "Total nursing staff turnover",
    "Number of administrators who have left the nursing home",
    "Number of Fines",
]
INFO_AVERAGES = [
    "Registered Nurse turnover", "Nursing Case-Mix Index",
    "Case-Mix RN Staffing Hours per Resident per Day",
    "Case-Mix Total Nurse Staffing Hours per Resident per Day",
    "Case-Mix Weekend Total Nurse Staffing Hours per Resident per Day",
]
# CMS recomputes state staffing averages every month but carries the national
# staffing averages forward between its quarterly staffing updates, while a few
# facility staffing records are corrected in between. The national figure can
# therefore sit a hair away from the mean of the current facility records. A
# difference inside this band is reported, not failed; anything larger still
# stops the release. The tool always shows CMS's published average.
NATIONAL_STAFFING_COLUMNS = {
    "Reported Nurse Aide Staffing Hours per Resident per Day",
    "Reported LPN Staffing Hours per Resident per Day",
    "Reported RN Staffing Hours per Resident per Day",
    "Reported Licensed Staffing Hours per Resident per Day",
    "Reported Total Nurse Staffing Hours per Resident per Day",
    "Total number of nurse staff hours per resident per day on the weekend",
}
NATIONAL_STAFFING_BAND = 0.005   # 0.5% of the published value
PROVIDER_COUNT_RANGE = (13000, 17000)
MAX_PROVIDER_COUNT_CHANGE = 0.05


def _result(cid, name, level, ok, detail):
    status = "pass" if ok else ("fail" if level == "gate" else "warn")
    return {"id": cid, "name": name, "level": level, "status": status, "detail": detail}


def check_schema(headers):
    """headers: {dataset key: list of column names}"""
    missing = {}
    for key, spec in DATASETS.items():
        have = set(headers.get(key, []))
        gone = [c for c in spec["required"] if c not in have]
        if gone:
            missing[spec["title"]] = gone
    detail = "All required columns present in all files." if not missing else \
        "Missing columns: " + "; ".join(f"{t}: {', '.join(c)}" for t, c in missing.items())
    return _result("schema", "File layouts match what the pipeline expects", "gate", not missing, detail)


def check_release_consistency(meta, data):
    mods = {m["modified"] for m in meta.values()}
    dates = set()
    for key, rows in data.items():
        # one CMS file writes the date as 20261001, the rest as 2026-10-01
        dates |= {r["Processing Date"].replace("-", "") for r in rows if r.get("Processing Date")}
    ok = len(mods) == 1 and len(dates) == 1
    detail = f"CMS release dates: {sorted(mods)}; processing dates in files: {sorted(d[:4] + "-" + d[4:6] + "-" + d[6:] for d in dates)}."
    return _result("release", "All files come from the same CMS release", "gate", ok, detail)


def check_provider_count(providers, previous_count):
    n = len(providers)
    ccns = [r[CCN] for r in providers]
    dupes = len(ccns) - len(set(ccns))
    lo, hi = PROVIDER_COUNT_RANGE
    ok = lo <= n <= hi and dupes == 0
    detail = f"{n:,} facilities, {dupes} duplicate CCNs."
    if previous_count:
        change = abs(n - previous_count) / previous_count
        ok = ok and change <= MAX_PROVIDER_COUNT_CHANGE
        detail += f" Prior refresh had {previous_count:,} ({change:.2%} change)."
    return _result("count", "Facility count is plausible and CCNs are unique", "gate", ok, detail)


def check_orphans(data):
    known = {r[CCN] for r in data["provider"]}
    bad = {}
    for key in ("health_def", "fire_def", "qm_mds", "qm_claims", "ownership", "penalties", "survey_dates"):
        orphans = {r[CCN] for r in data[key]} - known
        if orphans:
            bad[DATASETS[key]["title"]] = len(orphans)
    detail = "Every record in every file belongs to a facility in Provider Information." if not bad else \
        "Facilities missing from Provider Information: " + ", ".join(f"{t} ({n})" for t, n in bad.items())
    return _result("orphans", "Detail files tie to the facility list", "gate", not bad, detail)


def _average_misses(providers, averages, column, carried=None):
    """Areas whose published average does not tie to the facility records.
    `carried`, when given, collects (area, relative difference) for national
    staffing averages that sit inside the carried-forward band."""
    by_state = defaultdict(list)
    in_decimals = 0
    for r in providers:
        v = num(r.get(column))
        if v is not None:
            by_state[r["State"]].append(v)
            by_state["NATION"].append(v)
            text_value = str(r.get(column)).strip()
            if "." in text_value:
                in_decimals = max(in_decimals, len(text_value.split(".")[1]))
    # Facility values that CMS publishes already rounded (turnover, residents per
    # day) can each be off by half a unit in their last decimal, so an average
    # rebuilt from them can land on the other side of a rounding boundary from
    # the average CMS computed before rounding. Whole-number values (star
    # ratings) are exact and get no such allowance.
    input_allowance = 0.5 * 10 ** -in_decimals if in_decimals else 0.0
    misses, compared = [], 0
    for row in averages:
        area, published = row["State or Nation"], row.get(column, "")
        pub = num(published)
        if pub is None or not by_state.get(area):
            continue
        decimals = len(published.split(".")[1]) if "." in published else 0
        tolerance = 0.5 * 10 ** -decimals + input_allowance + 2e-5
        compared += 1
        diff = abs(statistics.fmean(by_state[area]) - pub)
        if diff > tolerance:
            if (carried is not None and area == "NATION" and column in NATIONAL_STAFFING_COLUMNS
                    and pub and diff / abs(pub) <= NATIONAL_STAFFING_BAND):
                carried.append((column, diff / abs(pub)))
            else:
                misses.append(area)
    return misses, compared


def check_averages(providers, averages):
    results = []
    failed, compared_total, carried = {}, 0, []
    for col in GATE_AVERAGES:
        misses, compared = _average_misses(providers, averages, col, carried)
        compared_total += compared
        if misses:
            failed[col] = misses
    detail = (f"{len(GATE_AVERAGES)} metrics recomputed from facility records for every state and the "
              f"nation ({compared_total:,} comparisons); all tie to CMS's published averages.") if not failed else \
        "Do not tie: " + "; ".join(f"{c} ({', '.join(m)})" for c, m in failed.items())
    if carried:
        detail += (f" {len(carried)} national staffing {'average is' if len(carried) == 1 else 'averages are'} carried forward by CMS "
                   f"from its last quarterly staffing update and {'differs' if len(carried) == 1 else 'differ'} from the current facility records by at most "
                   f"{max(d for _, d in carried):.3%}. The published figure is shown.")
    results.append(_result("averages", "State and national averages tie to CMS", "gate", not failed, detail))
    notes = []
    for col in INFO_AVERAGES:
        misses, compared = _average_misses(providers, averages, col)
        if misses:
            notes.append(f"{col}: {len(misses)} of {compared} areas differ ({', '.join(misses)})")
    detail = "All tie." if not notes else "; ".join(notes) + ". CMS's published average is shown in the tool; this is noted for transparency."
    results.append(_result("averages_info", "Case-mix and RN turnover averages (informational)", "info", not notes, detail))
    return results


def check_star_rebuild(providers):
    rated = mismatched = 0
    examples = []
    for r in providers:
        published = num(r["Overall Rating"])
        if published is None:
            continue
        rated += 1
        rebuilt = recomputed_overall(num(r["Health Inspection Rating"]), num(r["Staffing Rating"]), num(r["QM Rating"]))
        if rebuilt != published:
            mismatched += 1
            if len(examples) < 10:
                examples.append(r[CCN])
    ok = rated > 0 and mismatched == 0
    detail = f"Overall rating rebuilt from component ratings for {rated:,} rated facilities; {rated - mismatched:,} match CMS."
    if examples:
        detail += " Mismatched CCNs: " + ", ".join(examples) + "."
    return _result("stars", "Overall star ratings rebuild to the published value", "gate", ok, detail)


def check_weighted_score(providers):
    checked = bad = 0
    for r in providers:
        published = num(r["Total Weighted Health Survey Score"])
        if published is None:
            continue
        checked += 1
        calc = weighted_health_score(num(r["Rating Cycle 1 Total Health Score"]), num(r["Rating Cycle 2/3 Total Health Score"]))
        if calc is None or abs(calc - published) > 0.01:
            bad += 1
    ok = checked > 0 and bad == 0
    return _result("weighted", "Weighted health survey scores tie to cycle scores", "gate", ok,
                   f"{checked:,} facilities checked; {bad} do not tie.")


def check_penalties(providers, penalties):
    fines, amount, denials = Counter(), Counter(), Counter()
    for p in penalties:
        if p["Penalty Type"] == "Fine":
            fines[p[CCN]] += 1
            amount[p[CCN]] += num(p["Fine Amount"]) or 0
        else:
            denials[p[CCN]] += 1
    bad = 0
    for r in providers:
        c = r[CCN]
        # CMS can publish each fine in whole dollars while the facility total keeps
        # cents, so the allowed difference grows by 50 cents per fine.
        if (num(r["Number of Fines"]) or 0) != fines[c] or (num(r["Number of Payment Denials"]) or 0) != denials[c] \
                or abs((num(r["Total Amount of Fines in Dollars"]) or 0) - amount[c]) > 1 + 0.5 * fines[c]:
            bad += 1
    return _result("penalties", "Penalty detail ties to facility penalty totals", "gate", bad == 0,
                   f"Fine counts, fine dollars, and payment denials compared for {len(providers):,} facilities; {bad} do not tie.")


CHAIN_RATINGS = [
    ("Chain Average Overall 5-star Rating", "Overall Rating"),
    ("Chain Average Health Inspection Rating", "Health Inspection Rating"),
    ("Chain Average Staffing Rating", "Staffing Rating"),
    ("Chain Average QM Rating", "QM Rating"),
]


def check_chain_rollups(providers):
    """Portfolio rollups use a simple average of rated facilities. CMS publishes
    the same figure for every chain, so the method is proven on each refresh."""
    chains = defaultdict(list)
    for r in providers:
        if r["Chain ID"].strip():
            chains[r["Chain ID"]].append(r)
    compared, bad = 0, []
    for cid, members in chains.items():
        count = num(members[0]["Number of Facilities in Chain"])
        if count is not None and count != len(members):
            bad.append(cid)
            continue
        for chain_col, col in CHAIN_RATINGS:
            published = num(members[0][chain_col])
            values = [v for v in (num(m[col]) for m in members) if v is not None]
            if published is None or not values:
                continue
            compared += 1
            if abs(statistics.fmean(values) - published) > 0.05 + 2e-5:
                bad.append(cid)
    ok = compared > 0 and not bad
    detail = (f"Facility counts and four average ratings rolled up for {len(chains):,} chains "
              f"({compared:,} comparisons); all tie to CMS's published chain figures.") if ok else \
        f"{len(set(bad))} chains do not tie: " + ", ".join(sorted(set(bad))[:10])
    return _result("chains", "Portfolio rollup method ties to CMS chain averages", "gate", ok, detail)


def check_cycle1_counts(providers, health_def):
    counts = Counter(d[CCN] for d in health_def if d["Inspection Cycle"] == "1")
    checked = diff = 0
    for r in providers:
        published = num(r["Rating Cycle 1 Total Number of Health Deficiencies"])
        if published is None:
            continue
        checked += 1
        if published != counts[r[CCN]]:
            diff += 1
    return _result("cycle1", "Cycle 1 deficiency counts versus the deficiency detail (informational)", "info", diff == 0,
                   f"{checked - diff:,} of {checked:,} facilities tie exactly. The rating cycle count and the detail "
                   f"file use different complaint survey windows, so some differences are expected. Both are shown as published.")


def check_history_seed(current_snapshot, archived_snapshot):
    """The release history is seeded from CMS's own archives. When the archive
    for the current release is on hand, it must match the live files exactly."""
    if archived_snapshot is None:
        return _result("history", "Release history matches CMS's archive (informational)", "info", True,
                       "No archived copy of this release is on hand yet, so there is nothing to compare.")
    diff = sum(1 for c, row in current_snapshot.items() if archived_snapshot.get(c) != row) + \
        sum(1 for c in archived_snapshot if c not in current_snapshot)
    return _result("history", "Release history matches CMS's archive of this release", "gate", diff == 0,
                   f"{len(current_snapshot):,} facility snapshots compared with CMS's archived copy; {diff} differ.")


def check_pbj(providers, pbj, quarter, period):
    """Daily staffing rolled up to the quarter must reproduce CMS's published
    hours per resident day before any PBJ-derived detail is shown."""
    if pbj is None:
        return _result("pbj", "Daily staffing detail (supplementary)", "info", False,
                       "The daily staffing file for the published staffing period was not available or its layout changed. Contract staffing and RN coverage are left out of this release.")
    checked = tied = 0
    for r in providers:
        published = num(r["Reported Total Nurse Staffing Hours per Resident per Day"])
        a = pbj.get(r[CCN])
        if published is None or not a or not a["census"]:
            continue
        checked += 1
        if abs(a["hours"] / a["census"] - published) <= 0.0051:
            tied += 1
    rate = tied / checked if checked else 0
    ok = checked > 10000 and rate >= 0.99
    return _result("pbj", "Daily staffing file reproduces published staffing hours (supplementary)", "info", ok,
                   f"Quarter {quarter} ({period}). Total nurse hours per resident day rebuilt from daily records for {checked:,} facilities; "
                   f"{tied:,} tie to the published figure ({rate:.2%})." + ("" if ok else " Below the 99% threshold, so contract staffing and RN coverage are left out of this release."))


def check_cut_points(providers, thresholds):
    from .extras import cut_point_band
    checked = same = 0
    for r in providers:
        score, rating = num(r["Total Weighted Health Survey Score"]), num(r["Health Inspection Rating"])
        if score is None or rating is None or r["State"] not in thresholds:
            continue
        checked += 1
        band = cut_point_band(score, thresholds[r["State"]])
        if r["Abuse Icon"] == "Y":
            band = min(band, 2)
        same += band == rating
    return _result("cutpoints", "Health inspection ratings versus current state cut points (informational)", "info", checked > 0 and same == checked,
                   f"{same:,} of {checked:,} published ratings match the band implied by the current cut points. CMS holds a rating "
                   f"until new survey activity, so some differences are expected. The published rating is always shown; the cut point band is context only.")


def check_chow(providers, official, release_date):
    if official is None:
        return _result("chow", "CMS change of ownership file (supplementary)", "info", False,
                       "The CMS Skilled Nursing Facility Change of Ownership file was not available or its layout changed. "
                       "Change dates on the CHOW page are estimates from the ownership file for this release.")
    flagged = [p[CCN] for p in providers if (p.get("Provider Changed Ownership in Last 12 Months") or "").strip().upper() == "Y"]
    matched = sum(1 for c in flagged if any(t[0] <= release_date for t in official.get(c, [])))
    latest = max((t[0] for v in official.values() for t in v if t[0] <= release_date), default="")
    return _result("chow", "CMS change of ownership file loaded (supplementary)", "info", True,
                   f"{sum(len(v) for v in official.values()):,} transactions on file, the latest effective {latest}. "
                   f"{matched} of the {len(flagged)} facilities CMS flags as changed ownership have a transaction on file; the rest show an estimated date.")


def check_vbp(providers, vbp, fy):
    if vbp is None:
        return _result("vbp", "SNF Value-Based Purchasing (supplementary)", "info", False,
                       "The VBP facility file was not available or its layout changed. The VBP section is left out of this release.")
    known = {r[CCN] for r in providers}
    matched = sum(1 for c in vbp if c in known)
    return _result("vbp", "SNF Value-Based Purchasing file loaded (supplementary)", "info", True,
                   f"FY {fy}: {len(vbp):,} facilities in the VBP file, {matched:,} of them in the current facility list.")


def run_all(headers, meta, data, previous_manifest=None):
    results = [check_schema(headers)]
    if results[0]["status"] == "fail":
        return results  # nothing else can be trusted if the layout changed
    prev_count = (previous_manifest or {}).get("facility_count")
    checks = [
        ("release", "All files come from the same CMS release", lambda: check_release_consistency(meta, data)),
        ("count", "Facility count is plausible and CCNs are unique", lambda: check_provider_count(data["provider"], prev_count)),
        ("orphans", "Detail files tie to the facility list", lambda: check_orphans(data)),
        ("averages", "State and national averages tie to CMS", lambda: check_averages(data["provider"], data["averages"])),
        ("stars", "Overall star ratings rebuild to the published value", lambda: check_star_rebuild(data["provider"])),
        ("weighted", "Weighted health survey scores tie to cycle scores", lambda: check_weighted_score(data["provider"])),
        ("penalties", "Penalty detail ties to facility penalty totals", lambda: check_penalties(data["provider"], data["penalties"])),
        ("chains", "Portfolio rollup method ties to CMS chain averages", lambda: check_chain_rollups(data["provider"])),
        ("cycle1", "Cycle 1 deficiency counts versus the deficiency detail (informational)", lambda: check_cycle1_counts(data["provider"], data["health_def"])),
    ]
    for cid, name, run in checks:
        try:
            out = run()
        except Exception as e:   # a file CMS has never shaped this way: stop the release with a clear reason
            out = _result(cid, name, "gate", False, f"This check could not be completed ({type(e).__name__}: {e}). "
                          "The file is in a form the pipeline has not seen, so the release is held until it is reviewed.")
        results.extend(out if isinstance(out, list) else [out])
    return results


def passed(results):
    return all(r["status"] != "fail" for r in results)
