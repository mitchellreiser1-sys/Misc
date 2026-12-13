"""Event ledger: every serious citation, fine and payment denial CMS has published, each recorded
once with the release it first appeared in, the last release it appeared in, and any later revision
of its severity, amount or length. Also each facility's CMS chain (affiliated entity) by release,
and the quarterly change of ownership file version in which each transaction first appeared.

It lets Monthly Changes compare any two releases without counting an event twice and without
losing an event whose older neighbours left CMS's reporting window. Built once from CMS's public
monthly archives (tools/build_ledger.py) and extended each month from the files the refresh already
downloads (add_release). Nothing here can stop a release.

Layout (dates are CMS processing dates, "YYYY-MM-DD"):
  releases       [[processing date, publication date or None, where the publication date comes from,
                   [staffing quarter from, to] or None], ...]  oldest first
  cites          {ccn: {"survey date|tag": [first, last, [[date, severity], ...]]}}
                 an earlier appearance of a key that left the file and came back is kept as "key@first"
  fines          {ccn: {entry id: [first, last, penalty date, matching key, [[date, amount], ...],
                                   [[date, matching key], ...] only once the key has changed]}}  (CMS added the Fine ID in June 2026)
  denials        {ccn: {"penalty date|start date": [first, last, [[date, length in days], ...]]}}
  aff            {ccn: [[date, chain ID, chain name], ...]}   a row only when the chain changes
  chow           {"identifier|effective date|buyer": version index}
  chow_versions  [[version label, file date, CMS catalog date], ...]

Matching is the same as the release-to-release comparison (extras.penalty_details and
extras.citation_details): a fine by its Fine ID, a fine published before CMS added the Fine ID by
its penalty date; a denial by its penalty date and start date; a citation by survey date and tag.
An event that leaves the file and later returns starts a new entry, as it would between two releases;
the earlier entry is kept.
"""
from . import extras
from .metrics import num
from .sources import CCN

VERSION = 1


def empty():
    return {"v": VERSION, "releases": [], "cites": {}, "fines": {}, "denials": {}, "aff": {}, "chow": {}, "chow_versions": []}


def usable(ledger):
    return isinstance(ledger, dict) and ledger.get("v") == VERSION and isinstance(ledger.get("releases"), list)


def truncate(ledger, date):
    """Remove everything recorded for `date` and later releases, so a release can be (re)added and a
    historical replay never sees a later release."""
    ledger["releases"] = [r for r in ledger["releases"] if r[0] < date]
    prev = ledger["releases"][-1][0] if ledger["releases"] else None
    for section, hist_at in (("cites", 2), ("fines", 4), ("denials", 2)):
        for ccn in list(ledger[section]):
            book = ledger[section][ccn]
            for k in list(book):
                e = book[k]
                if e[0] >= date:
                    del book[k]
                    continue
                e[hist_at] = [x for x in e[hist_at] if x[0] < date]
                if section == "fines" and len(e) > 5:
                    # the matching key as it was then (CMS added the Fine ID in June 2026)
                    e[5] = [x for x in e[5] if x[0] < date]
                    e[3] = e[5][-1][1]
                    if len(e[5]) == 1:
                        del e[5]
                if e[1] >= date:
                    e[1] = prev
            if section != "fines":
                _restore_latest(book)
            if not book:
                del ledger[section][ccn]
    for ccn in list(ledger["aff"]):
        rows = [x for x in ledger["aff"][ccn] if x[0] < date]
        if rows:
            ledger["aff"][ccn] = rows
        else:
            del ledger["aff"][ccn]
    return ledger


def _retire(book, key):
    """Keep an earlier appearance of a citation or denial that left CMS's file, under "key@first release",
    so a later appearance of the same key does not overwrite it."""
    e = book.pop(key, None)
    if e is not None:
        book[key + "@" + e[0]] = e


def _restore_latest(book):
    """After a truncation removed the latest appearance of a key, put its most recent earlier
    appearance back under the plain key, as if the later releases had never been added."""
    latest = {}
    for k, e in book.items():
        if "@" in k:
            base = k.split("@")[0]
            if base not in book and (base not in latest or e[0] > book[latest[base]][0]):
                latest[base] = k
    for base, k in latest.items():
        book[base] = book.pop(k)


def add_release(ledger, date, published, published_source, quarter, providers, cite_now, pen_now):
    """Record one release. `cite_now` is extras.citation_events and `pen_now` extras.penalty_events
    for that release. Replaces anything already recorded for `date` or later."""
    truncate(ledger, date)
    prev = ledger["releases"][-1][0] if ledger["releases"] else None
    ledger["releases"].append([date, published, published_source, list(quarter) if quarter else None])

    for ccn, cur in cite_now.items():
        book = ledger["cites"].setdefault(ccn, {})
        for key, sev in cur.items():
            e = book.get(key)
            if e is None or e[1] != prev:
                _retire(book, key)
                book[key] = [date, date, [[date, sev]]]
            else:
                e[1] = date
                if e[2][-1][1] != sev:
                    e[2].append([date, sev])

    for ccn, cur in pen_now.items():
        book = ledger["fines"].setdefault(ccn, {})
        active = {eid: e for eid, e in book.items() if e[1] == prev and prev is not None}
        by_key = {e[3]: eid for eid, e in active.items()}
        matched = set()

        def update(eid, key, amount):
            e = book[eid]
            if key != e[3]:
                if len(e) < 6:
                    e.append([[e[0], e[3]]])
                e[5].append([date, key])
            e[1], e[3] = date, key
            old = e[4][-1][1] if e[4] else None
            if old is not None and amount is not None and abs(old - amount) >= 0.5:
                e[4].append([date, amount])
            elif old is None and amount is not None:
                e[4].append([date, amount])
            matched.add(eid)

        unmatched = []
        for key, (pdate, amount) in cur["f"].items():
            eid = by_key.get(key)
            if eid is not None:
                update(eid, key, amount)
            else:
                unmatched.append((key, pdate, amount))
        # Fines published without a Fine ID are matched by penalty date, as in extras.penalty_details
        loose = {}
        for eid, e in active.items():
            if e[3].startswith("date:") and e[3] not in cur["f"] and eid not in matched:
                amount = e[4][-1][1] if e[4] else None
                loose.setdefault(e[2], []).append((amount, eid))
        for d in loose:
            loose[d].sort(key=lambda x: (x[0] is None, x[0] or 0))
        n = 0
        for key, pdate, amount in sorted(unmatched, key=lambda u: (u[1], u[2] is None, u[2] or 0)):
            pool = loose.get(pdate)
            if pool:
                update(pool.pop(0)[1], key, amount)
                continue
            n += 1
            eid = "%s#%d" % (date, n)
            while eid in book:
                n += 1
                eid = "%s#%d" % (date, n)
            book[eid] = [date, date, pdate, key, [[date, amount]]]

        dbook = ledger["denials"].setdefault(ccn, {})
        for key, length in cur["d"].items():
            e = dbook.get(key)
            if e is None or e[1] != prev:
                _retire(dbook, key)
                dbook[key] = [date, date, [[date, length]]]
            else:
                e[1] = date
                old = e[2][-1][1]
                if old is not None and length is not None and old != length:
                    e[2].append([date, length])
        if not book:
            del ledger["fines"][ccn]
        if not dbook:
            del ledger["denials"][ccn]

    for p in providers:
        cid = (p.get("Chain ID") or p.get("Affiliated Entity ID") or "").strip()
        name = (p.get("Chain Name") or p.get("Affiliated Entity Name") or "").strip()
        rows = ledger["aff"].setdefault(p[CCN], [])
        if not rows or rows[-1][1] != cid or rows[-1][2] != name:
            rows.append([date, cid, name])
    return ledger


def chow_key(identifier, effective, buyer):
    return "%s|%s|%s" % (identifier, effective, extras._name_key(buyer))


def add_chow_version(ledger, version, file_date, catalog_date, official):
    """Record a quarterly change of ownership file version. `official` is extras.read_chow of that
    version. A transaction is credited to the first version it appears in. Adding a version that is
    already recorded changes nothing."""
    labels = [v[0] for v in ledger["chow_versions"]]
    if version in labels:
        return ledger
    ledger["chow_versions"].append([version, file_date, catalog_date])
    order = sorted(range(len(ledger["chow_versions"])), key=lambda i: ledger["chow_versions"][i][0])
    if order != list(range(len(order))):
        # an older version arrived after a newer one: renumber, and credit transactions to the earliest
        remap = {old: new for new, old in enumerate(order)}
        ledger["chow_versions"] = [ledger["chow_versions"][i] for i in order]
        ledger["chow"] = {k: remap[v] for k, v in ledger["chow"].items()}
    idx = [v[0] for v in ledger["chow_versions"]].index(version)
    for ident, deals in official.items():
        for t in deals:
            k = chow_key(ident, t[0], t[1])
            if k not in ledger["chow"] or ledger["chow"][k] > idx:
                ledger["chow"][k] = idx
    return ledger


def chow_version_of(file_name):
    """File date from a CMS change of ownership file name (SNF_CHOW_2026.09.29.csv), or None."""
    import re
    m = re.search(r"(20\d\d)[._](\d\d)[._](\d\d)", file_name or "")
    return "%s-%s-%s" % m.groups() if m else None


def for_site(ledger, snapshots, release_date, transactions=None, chow_official_ids=None):
    """The part of the ledger the site needs, for releases up to `release_date` only, in a compact
    layout indexed by release position. `snapshots` is the release history ({date: {ccn: row}}).

    {"releases": [[processing date, publication date, source, quarter]],
     "fields": [...], "s": {ccn: [[[i, value], ...] per field]},   values only where they change
     "cites": {ccn: [[survey date, tag, first i, last i, [[i, severity], ...]]]},
     "fines": {ccn: [[penalty date, Fine ID or "", first i, last i, [[i, amount], ...], [[i, Fine ID or ""], ...] when it changed]]},
     "den":   {ccn: [[penalty date, start date, first i, last i, [[i, length], ...]]]},
     "aff":   {ccn: [[i, chain ID, chain name], ...]},
     "tx":    [[ccn, effective date, version index or None], ...] aligned with transactions.json rows,
     "chowv": [[version, file date, catalog date], ...]}"""
    from .history import F
    rel = [r for r in ledger.get("releases", []) if r[0] <= release_date]
    dates = [r[0] for r in rel]
    pos = {d: i for i, d in enumerate(dates)}
    fields = ["overall", "health", "staffing", "qm", "sff", "abuse", "chow", "beds", "ij", "harm", "fine_total", "denials"]
    series, prev_seen = {}, set()
    for i, d in enumerate(dates):
        snap = snapshots.get(d) or {}
        for ccn, row in snap.items():
            s = series.setdefault(ccn, [[] for _ in fields] + [[]])
            fresh = ccn not in prev_seen          # new to the list, or back after an absence
            for j, f in enumerate(fields):
                v = row[F[f]]
                if fresh or not s[j] or s[j][-1][1] != v:
                    s[j].append([i, v])
            if fresh:
                s[-1].append([i, 1])
        for ccn in prev_seen - set(snap):
            series[ccn][-1].append([i, 0])
        prev_seen = set(snap)
    # snapshots missing for a release (should not happen) leave that release out of the series
    missing = [d for d in dates if d not in snapshots]

    def idx(d):
        return pos.get(d)

    def clip_hist(h):
        return [[pos[x[0]], x[1]] for x in h if x[0] in pos]

    cites = {}
    for ccn, book in ledger.get("cites", {}).items():
        rows = []
        for key, e in book.items():
            if e[0] not in pos:
                continue
            survey, tag = (key.split("@")[0].split("|") + [""])[:2]
            last = e[1] if e[1] in pos else dates[-1]
            rows.append([survey, tag, pos[e[0]], pos.get(last, len(dates) - 1), clip_hist(e[2])])
        if rows:
            cites[ccn] = sorted(rows)
    fines = {}
    for ccn, book in ledger.get("fines", {}).items():
        rows = []
        for eid, e in book.items():
            if e[0] not in pos:
                continue
            last = e[1] if e[1] in pos else dates[-1]
            key = [k for d, k in e[5] if d in pos][-1] if len(e) > 5 else e[3]
            row = [e[2], "" if key.startswith("date:") else key, pos[e[0]], pos.get(last, len(dates) - 1), clip_hist(e[4])]
            if len(e) > 5:
                # the Fine ID as CMS published it at each release, so a past comparison shows the
                # identifier available then (CMS added Fine IDs in June 2026)
                ids = [[pos[d], "" if k.startswith("date:") else k] for d, k in e[5] if d in pos]
                if len(set(i[1] for i in ids)) > 1:
                    row.append(ids)
            rows.append(row)
        if rows:
            fines[ccn] = sorted(rows, key=lambda r: (r[0], r[2], r[1]))
    den = {}
    for ccn, book in ledger.get("denials", {}).items():
        rows = []
        for key, e in book.items():
            if e[0] not in pos:
                continue
            pdate, start = (key.split("@")[0].split("|") + [""])[:2]
            last = e[1] if e[1] in pos else dates[-1]
            rows.append([pdate, start, pos[e[0]], pos.get(last, len(dates) - 1), clip_hist(e[2])])
        if rows:
            den[ccn] = sorted(rows)
    aff = {}
    for ccn, rows in ledger.get("aff", {}).items():
        out = [[pos[r[0]], r[1], r[2]] for r in rows if r[0] in pos]
        if out:
            aff[ccn] = out
    tx = []
    for row in transactions or []:
        ident, effective, buyer = row
        v = ledger.get("chow", {}).get(chow_key(ident, effective, buyer))
        tx.append(v)
    return {"releases": rel, "missing_snapshots": missing, "fields": fields, "s": series, "cites": cites, "fines": fines, "den": den,
            "aff": aff, "tx": tx, "chowv": ledger.get("chow_versions", [])}

