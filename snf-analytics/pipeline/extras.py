"""Supplementary metrics built from published CMS rows.

Each function is small, deterministic, and unit tested. Anything derived is
labeled as derived on screen."""
import csv
import re
import json
import os
import datetime
from collections import defaultdict

from .metrics import num, text
from .sources import CCN

NURSE_COLS = ["Hrs_RNDON", "Hrs_RNadmin", "Hrs_RN", "Hrs_LPNadmin", "Hrs_LPN", "Hrs_CNA", "Hrs_NAtrn", "Hrs_MedAide"]
RN_COLS = ["Hrs_RNDON", "Hrs_RNadmin", "Hrs_RN"]
PBJ_REQUIRED = ["PROVNUM", "CY_Qtr", "WorkDate", "MDScensus"] + NURSE_COLS + [c + "_ctr" for c in NURSE_COLS]


def repeat_tags(health_rows):
    """Health deficiency tags cited in more than one inspection cycle.

    health_rows: iterable of (tag, cycle). Returns a sorted list of tags."""
    cycles = defaultdict(set)
    for tag, cycle in health_rows:
        cycles[tag].add(cycle)
    return sorted(t for t, c in cycles.items() if len(c) > 1)


def parse_cut_points(rows):
    """State health inspection cut points: {state: [max score for 5, 4, 3, 2 stars]}."""
    out = {}
    for r in rows:
        out[r["State"]] = [float(r[k].split("-")[1]) for k in ("5 Stars", "4 Stars", "3 Stars", "2 Stars")]
    return out


def cut_point_band(score, thresholds):
    """Star band a weighted health score falls in under the state's current cut points."""
    if score is None or not thresholds:
        return None
    for stars, top in zip((5, 4, 3, 2), thresholds):
        if score <= top:
            return stars
    return 1


def band_position(score, thresholds):
    """Where a weighted health score sits inside its star band under the state's
    current cut points. Lower scores are better.

    Returns {band, lower, upper, to_better, to_worse, label}:
      to_better  points the score would need to fall to reach the next higher star (None at 5 stars)
      to_worse   points the score could rise before reaching the next lower star (None at 1 star)
      label      "High", "Mid", or "Low" within the band by thirds (None at 1 star, which has no floor)
    Pure arithmetic on two published numbers. It describes the current cut
    points only and is not a forecast."""
    band = cut_point_band(score, thresholds)
    if band is None:
        return None
    bounds = [0.0] + list(thresholds)            # upper edge of 5,4,3,2 star bands, preceded by zero
    i = 5 - band                                  # 0 for 5 stars ... 4 for 1 star
    lower = bounds[i]
    upper = bounds[i + 1] if band > 1 else None
    out = {"band": band, "lower": lower, "upper": upper,
           "to_better": round(score - lower, 3) if band < 5 else None,
           "to_worse": round(upper - score, 3) if upper is not None else None, "label": None}
    if upper is not None and upper > lower:
        share = (upper - score) / (upper - lower)   # 1.0 at the best edge of the band
        out["label"] = "High" if share >= 2 / 3 else "Low" if share < 1 / 3 else "Mid"
    return out


def read_pbj(path):
    """Roll the Payroll Based Journal daily file up to one row per facility.

    Returns ({ccn: {...}}, quarter, header). Hours follow CMS's nurse staffing
    definition: RN (including DON and administrative), LPN (including
    administrative), and nurse aides (including aides in training and
    medication aides)."""
    agg = {}
    quarter = None
    with open(path, encoding="latin-1", newline="") as fh:
        rd = csv.reader(fh)
        header = next(rd)
        if any(c not in header for c in PBJ_REQUIRED):
            return None, None, header
        ix = {c: i for i, c in enumerate(header)}
        nurse = [ix[c] for c in NURSE_COLS]
        ctr = [ix[c + "_ctr"] for c in NURSE_COLS]
        rn = [ix[c] for c in RN_COLS]
        for r in rd:
            a = agg.get(r[ix["PROVNUM"]])
            if a is None:
                a = agg[r[ix["PROVNUM"]]] = {"census": 0.0, "hours": 0.0, "rn": 0.0, "contract": 0.0, "days": 0,
                                             "zero_rn_days": 0, "we_census": 0.0, "we_hours": 0.0}
                quarter = quarter or r[ix["CY_Qtr"]]
            hours = sum(float(r[i] or 0) for i in nurse)
            rn_hours = sum(float(r[i] or 0) for i in rn)
            census = float(r[ix["MDScensus"]] or 0)
            a["census"] += census
            a["hours"] += hours
            a["rn"] += rn_hours
            a["contract"] += sum(float(r[i] or 0) for i in ctr)
            a["days"] += 1
            if rn_hours == 0:
                a["zero_rn_days"] += 1
            d = r[ix["WorkDate"]]
            if datetime.date(int(d[:4]), int(d[4:6]), int(d[6:8])).weekday() >= 5:
                a["we_census"] += census
                a["we_hours"] += hours
    return agg, quarter, header


def pbj_metrics(a):
    """Derived staffing detail for one facility from its PBJ rollup."""
    if not a or not a["hours"]:
        return None
    return {
        "hprd": a["hours"] / a["census"] if a["census"] else None,
        "contract_share": a["contract"] / a["hours"],
        "zero_rn_days": a["zero_rn_days"],
        "days": a["days"],
    }


def _iso_date(text):
    """'since 02/14/2000' -> '2000-02-14'; anything else -> ''."""
    import re
    m = re.search(r"(\d{2})/(\d{2})/(\d{4})", text or "")
    return "%s-%s-%s" % (m.group(3), m.group(1), m.group(2)) if m else ""


def owner_index(ownership_rows, ccn_position):
    """Index of owner and manager names across all facilities.

    Names are matched exactly as CMS publishes them. Returns
    {"names": [...], "types": [...], "roles": [...], "links": [[ [facility index, role index, percent, association date], ...], ...]}"""
    roles, role_ix = [], {}
    by_name = {}
    for r in ownership_rows:
        name = r["Owner Name"].strip()
        if not name:
            continue
        role = r["Role played by Owner or Manager in Facility"]
        if role not in role_ix:
            role_ix[role] = len(roles)
            roles.append(role)
        entry = by_name.setdefault(name, [r["Owner Type"][:1], []])
        entry[1].append([ccn_position[r[CCN]], role_ix[role], "" if r["Ownership Percentage"] == "NOT APPLICABLE" else r["Ownership Percentage"],
                         _iso_date(r.get("Association Date", ""))])
    names = sorted(by_name)
    return {"names": names, "types": [by_name[n][0] for n in names], "roles": roles, "links": [by_name[n][1] for n in names]}


def load_shared_portfolios(path):
    """Portfolios published with the site, from portfolios.json in the repo.

    THE SITE IS PUBLIC: anything in that file is visible to anyone. Returns
    [{"id", "name", "ccns"}]. Raises ValueError on a malformed file so a typo
    stops the refresh instead of silently dropping a portfolio."""
    import json
    import os
    import re
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as f:
        raw = json.load(f)
    if not isinstance(raw, list):
        raise ValueError("portfolios.json must be a list")
    out, seen = [], set()
    for p in raw:
        name = str(p.get("name", "")).strip() if isinstance(p, dict) else ""
        ccns = p.get("ccns") if isinstance(p, dict) else None
        if not name or not isinstance(ccns, list) or not ccns:
            raise ValueError("Each portfolio needs a name and a list of CCNs")
        clean = []
        for c in ccns:
            c = str(c).strip().upper()
            if not re.fullmatch(r"[0-9A-Z]{6}", c):
                raise ValueError(f"'{c}' in portfolio '{name}' is not a six-character CCN")
            if c not in clean:
                clean.append(c)
        pid = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "portfolio"
        if pid in seen:
            raise ValueError(f"Two portfolios share the name '{name}'")
        seen.add(pid)
        out.append({"id": pid, "name": name, "ccns": clean})
    return out


VBP_REQUIRED = [CCN, "SNF VBP Program Ranking", "Performance Score", "Incentive Payment Multiplier"]


def vbp_by_ccn(rows):
    out = {}
    for r in rows:
        out[r[CCN]] = {"ranking": num(r["SNF VBP Program Ranking"]), "score": num(r["Performance Score"]),
                       "multiplier": num(r["Incentive Payment Multiplier"])}
    return out


MAX_VBP_YEARS = 8


def load_vbp_seed(path):
    """{fiscal year: {ccn: multiplier}} built once from CMS's archived VBP files."""
    import gzip
    if not os.path.exists(path):
        return {}
    with gzip.open(path, "rt", encoding="utf-8") as f:
        return json.load(f)


def merge_vbp_years(seed, saved, current, current_fy):
    """Combine the seed, the saved state, and this release's multipliers into
    {fiscal year (text): {ccn: multiplier}}. Saved state wins over the seed and
    the current file wins over both for its own year. Keeps the newest years."""
    out = {str(k): dict(v) for k, v in (seed or {}).items()}
    for k, v in (saved or {}).items():
        out[str(k)] = dict(v)
    if current and current_fy:
        out[str(current_fy)] = {c: v["multiplier"] for c, v in current.items() if v.get("multiplier") is not None}
    for old in sorted(out, key=int)[:-MAX_VBP_YEARS]:
        del out[old]
    return out


def vbp_series(vbp_years, ccn):
    """[[fiscal year, multiplier], ...] oldest first, for the years a facility was in the program."""
    return [[int(fy), vbp_years[fy][ccn]] for fy in sorted(vbp_years, key=int) if ccn in vbp_years[fy]]


CHOW_FLAG = "Provider Changed Ownership in Last 12 Months"
CHOW_LOOKBACK_DAYS = 550   # the flag covers 12 months and can lag a quarter; allow for both


def _role_rank(owner_type, role):
    """Order names so the parties most likely to be the new owner or operator come first."""
    org = 0 if owner_type.startswith("O") else 1
    r = role.upper()
    kind = 0 if "OWNERSHIP INTEREST" in r else 1 if "OPERATIONAL/MANAGERIAL" in r else 2 if "PARTNERSHIP" in r else 3
    return (org, kind)


def chow_list(providers, ownership_rows, release_date, official=None):
    """Facilities CMS flags as having changed ownership in the last 12 months.

    CMS publishes the flag but not the date. The date shown is the most common
    recent association date among the facility's current owner and manager
    records, which is when the new parties took their roles. Returns
    {"items": [[ccn, date or "", names, total names, source, buyer, seller, type]], "names": [[name, type, facilities]]}
    where names is [[name, type letter, role]] for the parties associated on the estimated date.

    When CMS's Change of Ownership file has a transaction for the facility, the
    date, buyer and seller come from it (source "cms"). Otherwise the date is the
    estimate described above (source "est"), or blank (source "")."""
    flagged = [p[CCN] for p in providers if (p.get(CHOW_FLAG) or "").strip().upper() == "Y"]
    wanted = set(flagged)
    cutoff = (datetime.date.fromisoformat(release_date) - datetime.timedelta(days=CHOW_LOOKBACK_DAYS)).isoformat()
    recent = defaultdict(list)
    for r in ownership_rows:
        if r[CCN] not in wanted or not r["Owner Name"].strip():
            continue
        d = _iso_date(r.get("Association Date", ""))
        if d and cutoff <= d <= release_date:
            recent[r[CCN]].append((d, r["Owner Type"].strip(), r["Owner Name"].strip(), r["Role played by Owner or Manager in Facility"].strip()))
    items, tally = [], defaultdict(set)
    for ccn in flagged:
        rows = recent.get(ccn, [])
        deal = None
        for t in (official or {}).get(ccn, []):
            if t[0] <= release_date:
                deal = t
                break
        tail = ["cms", deal[1], deal[2], deal[3]] if deal else None
        if not rows:
            items.append([ccn, deal[0] if deal else "", [], 0] + (tail or ["", "", "", ""]))
            continue
        counts = defaultdict(int)
        for d, _, _, _ in rows:
            counts[d] += 1
        date = sorted(counts, key=lambda d: (-counts[d], d))[0]
        best = {}
        for d, typ, name, role in rows:
            if d != date:
                continue
            rank = _role_rank(typ, role)
            if name not in best or rank < best[name][0]:
                best[name] = (rank, typ[:1], role)
        ordered = sorted(best, key=lambda n: (best[n][0], n))
        for n in ordered:
            tally[(n, best[n][1])].add(ccn)
        items.append([ccn, deal[0] if deal else date, [[n, best[n][1], best[n][2]] for n in ordered[:80]], len(ordered)] + (tail or ["est", "", "", ""]))
    items.sort(key=lambda x: (x[1] == "", x[1]), reverse=False)
    items.sort(key=lambda x: x[1], reverse=True)
    names = sorted(([n, t, len(c)] for (n, t), c in tally.items()), key=lambda x: (-x[2], x[0]))   # every name, most changes first
    return {"items": items, "names": names}


def load_json_gz(path):
    import gzip
    if not os.path.exists(path):
        return None
    with gzip.open(path, "rt", encoding="utf-8") as f:
        return json.load(f)


def penalty_events(penalty_rows):
    """Every penalty on file, keyed so the next release can be compared event by event:
    {ccn: {"f": {fine id: [penalty date, amount]}, "d": {"penalty date|start date": length in days}}}.
    CMS gives every fine its own Fine ID. Payment denials have no ID, so each is keyed by
    its penalty date and start date; the length can be revised without it being a new denial.
    CMS added the Fine ID in June 2026. A fine with no ID is keyed "date:<date>:<amount>" (with
    "#2", "#3" when a facility has identical fines on one date) and is matched by date instead."""
    out = {}
    for r in penalty_rows:
        slot = out.setdefault(r[CCN], {"f": {}, "d": {}})
        date = (r.get("Penalty Date") or "").strip()
        if r.get("Penalty Type") == "Fine":
            fid = (r.get("Fine ID") or "").strip()
            if not fid:
                fid, n = "date:%s:%s" % (date, (r.get("Fine Amount") or "").strip()), 1
                while fid in slot["f"]:
                    n += 1
                    fid = "date:%s:%s#%d" % (date, (r.get("Fine Amount") or "").strip(), n)
            slot["f"][fid] = [date, num(r.get("Fine Amount"))]
        else:
            slot["d"][date + "|" + (r.get("Payment Denial Start Date") or "").strip()] = num(r.get("Payment Denial Length in Days"))
    return out


def normalize_penalty_events(events):
    """Accept the layout saved by an earlier version ({ccn: [[fine ids], [denial keys with length]]})
    and return today's. Amounts and lengths that the old layout did not keep come back as None,
    which means "unknown": a revision cannot be detected against them, a new event still can."""
    if events is None:
        return None
    out = {}
    for ccn, v in events.items():
        if isinstance(v, dict):
            out[ccn] = v
        else:
            out[ccn] = {"f": {fid: [None, None] for fid in v[0]}, "d": {"|".join(k.split("|")[:2]): None for k in v[1]}}
    return out


def citation_events(health_def_rows):
    """Every health citation at scope and severity G or higher on file:
    {ccn: {"survey date|tag": severity}}. CMS has one row per facility, survey date and tag."""
    out = {}
    for d in health_def_rows:
        sev = (d.get("Scope Severity Code") or "").strip()
        if sev and sev in "GHIJKL":
            out.setdefault(d[CCN], {})[(d.get("Survey Date") or "").strip() + "|" + (d.get("Deficiency Prefix") or "") + (d.get("Deficiency Tag Number") or "")] = sev
    return out


def merge_places(base, providers):
    """Name and location of every facility seen so far: {ccn: [name, city, state, county, lat, lon]}.
    Kept so a facility that later closes or leaves CMS's list can still be placed in its
    market for the quarters when it was operating."""
    out = dict(base or {})
    for p in providers:
        out[p[CCN]] = [text(p.get("Provider Name")) or "", text(p.get("City/Town")) or "", text(p.get("State")) or "",
                       text(p.get("County/Parish")) or "", num(p.get("Latitude")), num(p.get("Longitude"))]
    return out


def backfill_quarters(saved, seed):
    """Add to the saved quarterly history any quarter that only the seed has (a quarter
    rebuilt after the history was first saved). Saved values are never overwritten."""
    if not saved:
        return seed
    if not seed:
        return saved
    missing = [p for p in seed.get("periods", []) if list(p) not in [list(x) for x in saved.get("periods", [])]]
    if not missing:
        if seed.get("sources") and not saved.get("sources"):
            saved = dict(saved, sources=dict(seed["sources"]))
        return saved
    periods = sorted([list(p) for p in saved["periods"]] + [list(p) for p in missing])
    at_saved = {tuple(p): i for i, p in enumerate([list(x) for x in saved["periods"]])}
    at_seed = {tuple(p): i for i, p in enumerate([list(x) for x in seed["periods"]])}
    data = {}
    for c in set(saved.get("data", {})) | set(seed.get("data", {})):
        a, b = saved.get("data", {}).get(c) or [], seed.get("data", {}).get(c) or []
        row = []
        for p in periods:
            t = tuple(p)
            if t in at_saved and c in saved.get("data", {}):
                row.append(a[at_saved[t]] if at_saved[t] < len(a) else None)
            elif t in at_seed:
                row.append(b[at_seed[t]] if at_seed[t] < len(b) else None)
            else:
                row.append(None)
        data[c] = row
    sources = dict(seed.get("sources") or {})
    sources.update(saved.get("sources") or {})
    return {"periods": periods, "data": data, "sources": sources}


CHOW_REQUIRED = ["CCN - BUYER", "ORGANIZATION NAME - BUYER", "ORGANIZATION NAME - SELLER", "EFFECTIVE DATE", "CHOW TYPE TEXT"]


def read_chow(rows):
    """CMS Skilled Nursing Facility Change of Ownership file as
    {ccn: [[effective date, buyer, seller, type, buyer doing-business-as, seller doing-business-as,
            buyer enrollment ID, buyer enrollment state], ...]}
    newest first. The key is the buyer's CCN exactly as CMS's file gives it. For most rows that is
    the facility's CCN; some rows carry a longer enrollment identifier (see link_chow)."""
    out = defaultdict(list)
    for r in rows:
        m = re.match(r"\s*(\d{1,2})/(\d{1,2})/(\d{4})\s*$", r.get("EFFECTIVE DATE") or "")
        ccn = (r.get("CCN - BUYER") or "").strip()
        if not m or not ccn:
            continue
        date = "%s-%02d-%02d" % (m.group(3), int(m.group(1)), int(m.group(2)))
        out[ccn.zfill(6)].append([date, r["ORGANIZATION NAME - BUYER"].strip(), r["ORGANIZATION NAME - SELLER"].strip(), r["CHOW TYPE TEXT"].strip().capitalize(),
                                  (r.get("DOING BUSINESS AS NAME - BUYER") or "").strip(), (r.get("DOING BUSINESS AS NAME - SELLER") or "").strip(),
                                  (r.get("ENROLLMENT ID - BUYER") or "").strip(), (r.get("ENROLLMENT STATE - BUYER") or "").strip()])
    for v in out.values():
        v.sort(reverse=True)
    return dict(out)


def _name_key(s):
    return re.sub(r"[^A-Z0-9]", "", (s or "").upper().replace("&", "AND"))


_STREET_WORDS = {"STREET": "ST", "AVENUE": "AVE", "ROAD": "RD", "DRIVE": "DR", "BOULEVARD": "BLVD", "LANE": "LN", "COURT": "CT", "PLACE": "PL",
                 "HIGHWAY": "HWY", "PARKWAY": "PKWY", "CIRCLE": "CIR", "TERRACE": "TER", "TRAIL": "TRL", "SQUARE": "SQ", "TURNPIKE": "TPKE",
                 "NORTH": "N", "SOUTH": "S", "EAST": "E", "WEST": "W", "NORTHEAST": "NE", "NORTHWEST": "NW", "SOUTHEAST": "SE", "SOUTHWEST": "SW",
                 "FIRST": "1ST", "SECOND": "2ND", "THIRD": "3RD", "FOURTH": "4TH", "FIFTH": "5TH", "SAINT": "ST", "MOUNT": "MT", "FORT": "FT",
                 "ROUTE": "RT", "RTE": "RT", "POST": "PO"}


def address_parts(address, city, state, zip_code):
    """An address reduced to what can be compared: house number, street with common words
    abbreviated the same way, city, state, five-digit ZIP."""
    words = re.sub(r"[^A-Z0-9 ]", " ", (address or "").upper()).split()
    number = words[0] if words and words[0][0].isdigit() else ""
    street = " ".join(_STREET_WORDS.get(w, w) for w in (words[1:] if number else words))
    return {"number": number, "street": street, "city": "".join(_STREET_WORDS.get(w, w) for w in re.sub(r"[^A-Z ]", " ", (city or "").upper()).split()),
            "state": (state or "").strip().upper(), "zip": re.sub(r"\D", "", zip_code or "")[:5]}


_STREET_TYPES = {"ST", "AVE", "RD", "DR", "BLVD", "LN", "CT", "PL", "HWY", "PKWY", "CIR", "TER", "TRL", "SQ", "TPKE", "WAY", "PIKE"}


def compare_addresses(a, b):
    """How two addresses from address_parts compare.
    ("full", [])        house number, street, city, state and ZIP all agree
    ("minor", [what])   house number, street name and state agree; what differs is listed and is only
                        the street type (ST against DR, or left off), the city, or the ZIP code
    ("different", [])   the house number, street name or state differs
    ("incomplete", [what])  either address has no house number or no street, so it cannot confirm a
                        match; the parts present on both are still compared and any city or ZIP that
                        differs is listed (a differing state or house number is "different")
    (None, [])          no address to compare"""
    if not a or not b:
        return None, []
    def core(x):
        words = x["street"].split()
        while len(words) > 1 and words[-1] in _STREET_TYPES:
            words = words[:-1]
        return "".join(words)
    if not a["number"] or not b["number"] or not a["street"] or not b["street"]:
        if not any(a.values()) or not any(b.values()):
            return None, []
        # A street with no house number is often a mailing line (PO BOX 12), so street names are not
        # compared here; a house number or state present on both and differing is a different address.
        if any(a[k] and b[k] and a[k] != b[k] for k in ("state", "number")):
            return "different", []
        return "incomplete", [label for label, k in (("city", "city"), ("ZIP code", "zip")) if a[k] and b[k] and a[k] != b[k]]
    if a["number"] != b["number"] or a["state"] != b["state"] or core(a) != core(b):
        return "different", []
    differs = [label for label, same in (("street type", a["street"].replace(" ", "") == b["street"].replace(" ", "")),
                                         ("city", a["city"] == b["city"]), ("ZIP code", a["zip"] == b["zip"])) if not same]
    return ("minor", differs) if differs else ("full", [])


ENROLL_REQUIRED = ["ENROLLMENT ID", "CCN", "ADDRESS LINE 1", "CITY", "STATE", "ZIP CODE"]
SUFFIX = re.compile(r"^(.{6})([A-Z]|\d{3})$")      # a six-character CCN followed by one letter or three digits


def read_enrollments(rows):
    """The part of CMS's Skilled Nursing Facility Enrollments file needed to check a change of ownership
    against an address: {"by_id": {enrollment ID: record}, "by_ccn": {identifier as enrolled: record}},
    record = [identifier as enrolled, address, city, state, zip]. Only enrollments whose identifier is
    longer than a six-character CCN are kept, which is a few hundred rows."""
    out = {"by_id": {}, "by_ccn": {}}
    for r in rows:
        ccn = (r.get("CCN") or "").strip()
        if len(ccn) <= 6:
            continue
        rec = [ccn, (r.get("ADDRESS LINE 1") or "").strip(), (r.get("CITY") or "").strip(), (r.get("STATE") or "").strip(), (r.get("ZIP CODE") or "").strip()]
        if (r.get("ENROLLMENT ID") or "").strip():
            out["by_id"][r["ENROLLMENT ID"].strip()] = rec
        out["by_ccn"][ccn] = rec
    return out


def link_chow(official, providers, ownership_rows, enrollments=None, saved=None, release_date=None):
    """Attach transactions that CMS's file lists under a longer enrollment identifier to the facility
    they belong to, where CMS's own records support it.

    CMS's change of ownership file comes from its enrollment system. For about 1% of rows the buyer
    CCN is a six-character CCN followed by a letter (475020B) or by three digits (335528001). CMS's
    data dictionary does not explain the suffix and CMS publishes no crosswalk, so a suffix is never
    simply removed. Each such transaction is placed in one tier:

      supported  the first six characters are a CCN in the current release, the buyer's legal name is
                 exactly the facility's Legal Business Name, and the address on the buyer's enrollment
                 (CMS Enrollments file) is the facility's address: house number, street, city, state
                 and ZIP. Also supported: the same, where exactly one of street type, city or ZIP differs,
                 if the facility's ownership file also has an association dated the effective date.
      possible   the first six characters are a current CCN but the evidence above is incomplete, for
                 example legal name and ownership date with no enrollment address. Legal name and date
                 alone produced false matches in testing, so these are not added to a facility's history.
      unmatched  everything else.

    `saved` is the links supported in an earlier release ({"identifier|date": {...}}), each stored with
    the transaction it was validated for: identifier, effective date, buyer, seller, buyer enrollment
    ID and the enrollment address. A saved link is kept when this release cannot re-check it (the
    Enrollments file is unavailable, or the enrollment has left it), unless something now contradicts
    it: the base CCN is no longer listed, an enrollment address on hand is a different address or
    differs in two or more of street type, city and ZIP (an address with no house number or street is
    judged on the state, city and ZIP it does have), or CMS has revised the transaction's buyer
    or buyer enrollment. A later change to the facility's own legal name does not contradict it.
    A contradicted link is returned marked "contradicted" and is never used again as a saved match;
    only a fresh validation against the Enrollments file replaces it.

    Returns (official with supported transactions moved under the facility's CCN, links to save, counts).
    A moved transaction gets two more fields: the identifier in CMS's file, and the evidence."""
    counts = {"exact": 0, "supported": 0, "possible": 0, "unmatched": 0, "kept_from_cache": 0}
    if not official:
        return official, dict(saved or {}), counts
    prov = {p[CCN]: p for p in providers}
    assoc = defaultdict(set)
    for r in ownership_rows or []:
        d = _iso_date(r.get("Association Date", ""))
        if d:
            assoc[r[CCN]].add(d)
    by_id, by_ccn = (enrollments or {}).get("by_id", {}), (enrollments or {}).get("by_ccn", {})
    out, links = {}, {}
    for key, deals in official.items():
        m = SUFFIX.match(key)
        base = m.group(1) if m else None
        if key in prov or not m or base not in prov:
            out.setdefault(key, []).extend([t[:8] for t in deals])
            counts["exact" if key in prov else "unmatched"] += len(deals)
            continue
        p = prov[base]
        here = address_parts(p.get("Provider Address"), p.get("City/Town"), p.get("State"), p.get("ZIP Code"))
        for t in deals:
            legal = bool(_name_key(t[1])) and _name_key(t[1]) == _name_key(p.get("Legal Business Name"))
            dated = t[0] in assoc[base]
            e = by_id.get(t[6] if len(t) > 6 else "") or by_ccn.get(key)
            addr, differs = compare_addresses(address_parts(e[1], e[2], e[3], e[4]), here) if e else (None, [])
            tag = key + "|" + t[0]
            basis = ""
            if legal and addr == "full":
                basis = "exact legal name and enrollment address" + (" and ownership date" if dated else "")
            elif legal and addr == "minor" and len(differs) == 1 and dated:
                # One difference only. Two or more (say city and ZIP) could be another facility at the
                # same numbered address in another town, so that is a possible match, not a supported one.
                basis = "exact legal name, ownership date, and enrollment address (same house number and street; the " + differs[0] + " on the enrollment differs)"
            was = (saved or {}).get(tag)
            if basis:
                links[tag] = {"ccn": base, "basis": basis, "validated": release_date, "identifier": key, "effective": t[0],
                              "buyer": t[1], "seller": t[2], "enrollment_id": t[6] if len(t) > 6 else "",
                              "enrollment_address": ", ".join(e[1:5]) if e else ""}
            elif (was and not was.get("contradicted") and was.get("ccn") == base
                  # no enrollment address on hand (file unavailable, or the enrollment has left it), or the
                  # address still agrees with at most one of street type, city or ZIP differing. An incomplete
                  # address (no house number or street) is judged on what it has: a different state, or a
                  # different city and ZIP, contradicts the saved match.
                  and (addr is None or addr == "full" or (addr in ("minor", "incomplete") and len(differs) <= 1))
                  # the transaction itself must still be the one that was validated: same buyer and same
                  # buyer enrollment. If CMS has revised either, the saved match is dropped and the
                  # transaction is judged afresh. A later change to the facility's own legal name is not
                  # a revision of the transaction and does not drop it.
                  and "buyer" in was and _name_key(was["buyer"]) == _name_key(t[1])
                  and (was.get("enrollment_id") or "") == (t[6] if len(t) > 6 else "")):
                links[tag] = was
                basis = saved[tag]["basis"] + ", as validated in the release of " + str(saved[tag].get("validated"))
                counts["kept_from_cache"] += 1
            if basis:
                out.setdefault(base, []).append(t[:8] + [key, basis])
                counts["supported"] += 1
            else:
                why = [w for w, ok in (("exact legal name", legal), ("ownership date", dated)) if ok]
                why.append("no enrollment address on hand" if addr is None else "enrollment address differs" if addr == "different"
                           else "enrollment address has no house number or street" + (" and the " + " and ".join(differs) + " differ" if differs else "") if addr == "incomplete"
                           else "enrollment address agrees except the " + " and ".join(differs) if differs else "enrollment address agrees")
                if was and "buyer" in was and (_name_key(was["buyer"]) != _name_key(t[1]) or (was.get("enrollment_id") or "") != (t[6] if len(t) > 6 else "")):
                    why.append("CMS has revised the buyer since this was matched in the release of " + str(was.get("validated")))
                if was and "buyer" in was:
                    # Remember that the saved match was contradicted, so it cannot come back from an older
                    # saved copy in a later release that has no enrollment address to check. Only a fresh
                    # validation against the Enrollments file can restore it.
                    links[tag] = was if was.get("contradicted") else dict(was, contradicted=release_date, contradicted_because=", ".join(why))
                    if was.get("contradicted"):
                        why.append("a match saved in the release of %s was set aside in the release of %s" % (was.get("validated"), was.get("contradicted")))
                out.setdefault(key, []).append(t[:8] + [base, "", ", ".join(why)])
                counts["possible"] += 1
    for tag, was in (saved or {}).items():      # a set-aside match stays set aside even if its transaction is absent this release
        if was.get("contradicted") and tag not in links:
            links[tag] = was
    for v in out.values():
        v.sort(key=lambda t: t[0], reverse=True)
    return out, links, counts


MAX_QUARTERS = 28


def staffing_quarter(interval_rows):
    """(from, to) ISO dates of the quarter CMS's census and staffing figures cover, or None."""
    def iso(s):
        m = re.match(r"\s*(\d{1,2})/(\d{1,2})/(\d{4})", s or "")
        return "%s-%02d-%02d" % (m.group(3), int(m.group(1)), int(m.group(2))) if m else (s or "").strip()[:10]
    for r in interval_rows:
        if r.get("Measure Code") == "STAFFING_LEVELS":
            a, b = iso(r.get("Data Collection Period From Date")), iso(r.get("Data Collection Period Through Date"))
            if re.match(r"\d{4}-\d{2}-\d{2}$", a) and re.match(r"\d{4}-\d{2}-\d{2}$", b):
                return [a, b]
    return None


def merge_quarters(base, providers, quarter):
    """Quarterly census, certified beds and nurse hours per facility.

    CMS reports average residents per day and staffing hours for one calendar
    quarter and repeats them in each monthly release until the next quarter is
    published, so the history is kept by quarter, not by release. `base` is the
    saved history (or the seed built from CMS's archives):
    {"periods": [[from, to], ...], "data": {ccn: [[residents, beds, nurse hours] or None, ...]}}.
    The current release fills, or refreshes, its own quarter."""
    out = {"periods": [list(p) for p in (base or {}).get("periods", [])],
           "data": {c: list(v) for c, v in (base or {}).get("data", {}).items()},
           "sources": dict((base or {}).get("sources") or {})}
    if not quarter:
        return out
    quarter = list(quarter)
    if quarter not in out["periods"]:
        out["periods"].append(quarter)
        order = sorted(range(len(out["periods"])), key=lambda i: out["periods"][i])
        out["periods"] = [out["periods"][i] for i in order]
        for c, v in out["data"].items():
            v = v + [None] * (len(order) - len(v))
            out["data"][c] = [v[i] for i in order]
    i, n = out["periods"].index(quarter), len(out["periods"])
    for p in providers:
        res, beds, hp = num(p.get("Average Number of Residents per Day")), num(p.get("Number of Certified Beds")), num(p.get("Reported Total Nurse Staffing Hours per Resident per Day"))
        row = out["data"].setdefault(p[CCN], [None] * n)
        if len(row) < n:
            row.extend([None] * (n - len(row)))
        row[i] = [res, int(beds) if beds is not None else None, round(hp, 3) if hp is not None else None]
    if n > MAX_QUARTERS:
        cut = n - MAX_QUARTERS
        out["periods"] = out["periods"][cut:]
        out["data"] = {c: v[cut:] for c, v in out["data"].items()}
        keep = {p[0] for p in out["periods"]}
        out["sources"] = {k: v for k, v in out["sources"].items() if k in keep}
    return out


def quarters_for_site(quarters, ccns, history=None, places=None):
    """The quarterly history for the site.

    Certified beds for a quarter are taken from a monthly release dated inside that
    quarter when the release history has one, so census and beds describe the same
    period. Otherwise they are the beds CMS reported alongside the census, which is
    a later count. "bd" gives, per quarter, the release date the beds came from
    (None when the later count is used). Facilities that have since left CMS's
    list are returned under "x" with their name and location, so a market can be
    shown as it was in each quarter.

    {"periods": [...], "sources": {...}, "bd": [...],
     "r": [[residents per quarter]...], "b": [[beds]...], "h": [[nurse hours]...]   (site index order)
     "x": [[ccn, name, city, state, county, lat, lon, [residents], [beds]], ...]}"""
    periods = quarters.get("periods", [])
    n = len(periods)
    snaps = (history or {}).get("snapshots") or {}
    fields = (history or {}).get("fields") or []
    bi = fields.index("beds") if "beds" in fields else None
    dates = sorted(snaps)
    bd = []
    for p in periods:
        inside = [d for d in dates if p[0] <= d <= p[1]] if bi is not None else []
        bd.append(inside[-1] if inside else None)

    def rows_for(c):
        v = quarters.get("data", {}).get(c) or []
        v = list(v) + [None] * (n - len(v))
        res = [x[0] if x else None for x in v]
        beds = []
        for i, x in enumerate(v):
            snap_row = snaps[bd[i]].get(c) if bd[i] else None
            beds.append(snap_row[bi] if snap_row and snap_row[bi] else (x[1] if x else None))
        return res, beds, [x[2] if x and len(x) > 2 else None for x in v]

    r, b, h = [], [], []
    for c in ccns:
        res, beds, hrs = rows_for(c)
        r.append(res); b.append(beds); h.append(hrs)
    current = set(ccns)
    former = []
    for c in sorted(set(quarters.get("data", {})) - current):
        res, beds, _ = rows_for(c)
        place = (places or {}).get(c)
        if place and any(v is not None for v in res):
            former.append([c] + list(place) + [res, beds])
    return {"periods": periods, "sources": quarters.get("sources") or {}, "bd": bd, "r": r, "b": b, "h": h, "x": former}


def penalty_details(before, now):
    """What changed in the penalty records between two releases, event by event.
    Returns {"new_fines": {ccn: [[date, amount]]}, "revised_fines": {ccn: [[date, old amount, new amount]]},
             "new_denials": {ccn: [[penalty date, start date, length]]}, "revised_denials": {ccn: [[penalty date, start date, old length, new length]]}}.
    `before` None means the prior release's records are not on hand, so nothing can be said."""
    out = {"new_fines": {}, "revised_fines": {}, "new_denials": {}, "revised_denials": {}}
    if before is None or now is None:
        return out
    for ccn, cur in now.items():
        was = before.get(ccn) or {"f": {}, "d": {}}
        unmatched = []
        for fid, (date, amount) in cur["f"].items():
            if fid not in was["f"]:
                unmatched.append((fid, date, amount))
            else:
                old = was["f"][fid][1]
                if old is not None and amount is not None and abs(old - amount) >= 0.5:
                    out["revised_fines"].setdefault(ccn, []).append([date, old, amount])
        # Fines on file without a Fine ID (releases before June 2026) are matched by penalty date:
        # the same date with a different amount is a revision, not a new fine.
        loose = {}
        for fid, v in was["f"].items():
            if fid.startswith("date:") and fid not in cur["f"]:
                d, a = _no_id_fine(fid, v)
                loose.setdefault(d, []).append(a)
        for d in loose:
            loose[d].sort(key=lambda a: (a is None, a or 0))
        for fid, date, amount in sorted(unmatched, key=lambda u: (u[1], u[2] is None, u[2] or 0)):
            pool = loose.get(date)
            if not pool:
                out["new_fines"].setdefault(ccn, []).append([date, amount])
                continue
            old = pool.pop(0)
            if old is not None and amount is not None and abs(old - amount) >= 0.5:
                out["revised_fines"].setdefault(ccn, []).append([date, old, amount])
        for key, length in cur["d"].items():
            pdate, start = (key.split("|") + [""])[:2]
            if key not in was["d"]:
                out["new_denials"].setdefault(ccn, []).append([pdate, start, length])
            else:
                old = was["d"][key]
                if old is not None and length is not None and old != length:
                    out["revised_denials"].setdefault(ccn, []).append([pdate, start, old, length])
    for group in out.values():
        for rows in group.values():
            rows.sort(key=_none_last)
    return out


def _none_last(row):
    """Sort key for rows that can hold a blank (None) beside numbers and dates."""
    return [(v is None, "" if v is None else v if isinstance(v, str) else float(v)) if not isinstance(v, str) else (False, v) for v in row]


def _no_id_fine(key, value):
    """Date and amount of a fine saved without a Fine ID, from its value or, for the layout an
    earlier version saved, from its "date:<date>:<amount>" key."""
    date, amount = (value or [None, None])[:2]
    if date is None:
        parts = key.split("#")[0].split(":")
        date, amount = (parts[1] if len(parts) > 1 else ""), num(parts[2] if len(parts) > 2 else None)
    return date, amount


def citation_details(before, now):
    """Serious citations that are new, or newly raised to immediate jeopardy, between two releases:
    {ccn: [[survey date, tag, severity, prior severity or None]]}. A citation that only left the
    file, or whose severity moved without reaching immediate jeopardy, is not an event here."""
    out = {}
    if before is None or now is None:
        return out
    for ccn, cur in now.items():
        was = before.get(ccn) or {}
        for key, sev in cur.items():
            date, tag = (key.split("|") + [""])[:2]
            if key not in was:
                out.setdefault(ccn, []).append([date, tag, sev, None])
            elif sev in "JKL" and was[key] not in "JKL":
                out.setdefault(ccn, []).append([date, tag, sev, was[key]])
    for rows in out.values():
        rows.sort()
    return out


def transactions_for_site(official, position, release_date, places=None):
    """Every CMS change of ownership transaction, newest first.
    {"rows": [[index position, effective date, buyer, seller, type, identifier in CMS's file when it is
               not the facility's CCN, evidence for the link], ...]              matched to a facility on the site
     "former": [[identifier, effective date, buyer, seller, type, name, state, candidate CCN, evidence], ...]}
    "former" holds transactions not matched to a CCN in the current release. Nothing is dropped. The
    candidate CCN is set for a possible match (see link_chow); the state is the buyer's enrollment
    state when the identifier was never in CMS's facility list."""
    rows, former = [], []
    for ccn, deals in (official or {}).items():
        for t in deals:
            if t[0] > release_date:
                continue
            if ccn in position:
                rows.append([position[ccn], t[0], t[1], t[2], t[3], t[8] if len(t) > 9 and t[9] else "", t[9] if len(t) > 9 else ""])
            else:
                place = (places or {}).get(ccn) or []
                former.append([ccn, t[0], t[1], t[2], t[3], (place[0] if place else "") or (t[4] if len(t) > 4 else "") or t[1],
                               (place[2] if len(place) > 2 else "") or (t[7] if len(t) > 7 else ""),
                               t[8] if len(t) > 10 else "", t[10] if len(t) > 10 else ""])
    rows.sort(key=lambda x: (x[1], x[0]), reverse=True)
    former.sort(key=lambda x: (x[1], x[0]), reverse=True)
    return {"rows": rows, "former": former}
