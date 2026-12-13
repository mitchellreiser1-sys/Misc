"""One-time build of the event ledger (pipeline/ledger.py) from CMS's public archives.

  python3 -m tools.build_ledger <folder of nursing-homes archives YYYY-MM-DD.zip> <CHOW versions list.tsv> <out.json.gz>
        [--current <work folder with meta.json and raw/>]

Monthly releases: each archive is CMS's snapshot of a monthly release. The processing date in the
Provider Information file identifies the release. Where CMS posted the same release in more than one
archive, the data of the last posting is used (as in tools/backfill_history.py) and the publication
date is the date of the first posting. The archive date is CMS's own date for the archived snapshot;
for the one release where both are on hand (October 2026) it equals the catalog's release date.
Archives without the provider, health citation and penalty files are skipped.

Change of ownership: list.tsv has one line per quarterly version CMS lists in data.cms.gov/data.json:
version label, CMS catalog date, file URL; the file itself is <version>.csv in the same folder.
"""
import csv
import io
import json
import os
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from pipeline import extras, ledger, run  # noqa: E402


def read(z, token):
    names = [n for n in z.namelist() if token in n]
    if not names:
        return None
    with z.open(names[0]) as fh:
        return list(csv.DictReader(io.TextIOWrapper(fh, encoding="utf-8-sig", errors="replace")))


def processing_date(z):
    names = [n for n in z.namelist() if "NH_ProviderInfo" in n]
    if not names:
        return None
    with z.open(names[0]) as fh:
        return next(csv.DictReader(io.TextIOWrapper(fh, encoding="utf-8-sig", errors="replace")))["Processing Date"]


def main(folder, chow_list, out, current=None):
    posts = {}
    for fn in sorted(os.listdir(folder)):
        if not fn.endswith(".zip"):
            continue
        z = zipfile.ZipFile(os.path.join(folder, fn))
        need = ("NH_ProviderInfo", "NH_HealthCitations", "NH_Penalties")
        if not all(any(t in n for n in z.namelist()) for t in need):
            print(fn, "-> skipped, archive is missing a required file")
            continue
        posts.setdefault(processing_date(z), []).append(fn)
    L = ledger.empty()
    for date in sorted(posts):
        fns = sorted(posts[date])
        z = zipfile.ZipFile(os.path.join(folder, fns[-1]))
        providers = read(z, "NH_ProviderInfo")
        intervals = read(z, "NH_DataCollectionIntervals") or []
        ledger.add_release(L, date, fns[0][:10], "CMS archive date", extras.staffing_quarter(intervals), providers,
                           extras.citation_events(read(z, "NH_HealthCitations")), extras.penalty_events(read(z, "NH_Penalties")))
        print(date, "published", fns[0][:10], "from", fns[-1], len(providers), "facilities")
    if current:
        meta = json.load(open(os.path.join(current, "meta.json")))
        raw = os.path.join(current, "raw")
        _, providers = run.load(os.path.join(raw, meta["provider"]["file"]))
        _, cites = run.load(os.path.join(raw, meta["health_def"]["file"]))
        _, pens = run.load(os.path.join(raw, meta["penalties"]["file"]))
        _, intervals = run.load(os.path.join(raw, meta["intervals"]["file"]))
        date = providers[0]["Processing Date"]
        ledger.add_release(L, date, meta["provider"].get("released"), "CMS catalog release date", extras.staffing_quarter(intervals), providers,
                           extras.citation_events(cites), extras.penalty_events(pens))
        print(date, "published", meta["provider"].get("released"), "from the current CMS files")
    base = os.path.dirname(chow_list)
    for line in open(chow_list):
        version, catalog, url = line.rstrip("\n").split("\t")[:3]
        _, rows = run.load(os.path.join(base, version + ".csv"), lenient=True)
        ledger.add_chow_version(L, version, ledger.chow_version_of(url.split("/")[-1].replace("%20", " ")), catalog, extras.read_chow(rows))
        print("change of ownership version", version, "catalog", catalog, len(rows), "rows")
    import gzip
    with gzip.open(out, "wt", encoding="utf-8", compresslevel=9) as f:
        json.dump(L, f, separators=(",", ":"))
    print("releases:", [r[0] for r in L["releases"]])


if __name__ == "__main__":
    args = sys.argv[1:]
    cur = None
    if "--current" in args:
        i = args.index("--current")
        cur = args[i + 1]
        args = args[:i] + args[i + 2:]
    main(*args, current=cur)
