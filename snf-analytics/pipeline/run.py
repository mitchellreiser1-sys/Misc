"""Refresh entry point.

  python -m pipeline.run --work work --out dist [--previous prev_manifest.json] [--force]

Exit codes: 0 built (or nothing new), 1 a validation gate failed, 2 download error.
Writes `changed=true|false` to $GITHUB_OUTPUT when running in GitHub Actions.
"""
import argparse
import csv
import datetime
import hashlib
import json
import os
import subprocess
import sys

import re

from . import build as builder
from . import changes as changes_mod
from . import extras, history, ledger as ledger_mod, validate
from .metrics import num
from .sources import API, CATALOG, CHOW_TITLE, ENROLL_TITLE, DATA_JSON, DATASETS, PBJ_TITLE, VBP_TITLE

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def _get(url, dest=None):
    """Download with curl. CMS's CDN rejects some non-browser HTTP clients
    (including Python's default client) but accepts curl, so curl is used
    for every request. Retries cover transient network errors."""
    target = (dest + ".part") if dest else "-"
    cmd = ["curl", "-sS", "--fail", "--location", "--max-time", "900",
           "--retry", "4", "--retry-delay", "5", "--retry-all-errors", "-o", target, url]
    proc = subprocess.run(cmd, capture_output=True)
    if proc.returncode != 0:
        raise RuntimeError(f"Download failed: {url}: {proc.stderr.decode(errors='replace').strip()}")
    if dest is None:
        return proc.stdout
    h = hashlib.sha256()
    with open(target, "rb") as f:
        while chunk := f.read(1 << 20):
            h.update(chunk)
    os.replace(target, dest)
    return h.hexdigest()


def fetch_metadata():
    meta = {}
    for key, spec in DATASETS.items():
        d = json.loads(_get(API.format(id=spec["id"])))
        meta[key] = {
            "id": spec["id"], "title": d["title"], "modified": d["modified"],
            "released": d.get("released"), "next_update": d.get("nextUpdateDate"),
            "url": d["distribution"][0]["downloadURL"],
            "file": d["distribution"][0]["downloadURL"].rsplit("/", 1)[-1],
        }
    return meta


def unchanged(meta, previous):
    if not previous:
        return False
    old = previous.get("datasets", {})
    return all(k in old and old[k]["modified"] == m["modified"] and old[k]["url"] == m["url"] for k, m in meta.items())


def find_vbp():
    """Latest fiscal year SNF VBP facility-level dataset, or None."""
    best = None
    for d in json.loads(_get(CATALOG)):
        m = re.match(VBP_TITLE, d.get("title", ""))
        if m and (best is None or int(m.group(1)) > best["fy"]):
            url = d["distribution"][0]["downloadURL"]
            best = {"fy": int(m.group(1)), "title": d["title"], "url": url, "file": url.rsplit("/", 1)[-1],
                    "modified": d.get("modified"), "released": d.get("released")}
    return best


def find_pbj(period_start):
    """PBJ daily staffing file for the calendar quarter starting on period_start (YYYY-MM-DD), or None.

    CMS's catalog dates for these files are inconsistent, so the file is
    matched on the quarter in its name (for example CY2026Q2). The quarter
    inside the file and the reconciliation check then confirm it is the right one."""
    y, m = int(period_start[:4]), int(period_start[5:7])
    token = f"cy{y}q{(m - 1) // 3 + 1}"
    for d in json.loads(_get(DATA_JSON)).get("dataset", []):
        if not d.get("title", "").startswith(PBJ_TITLE):
            continue
        for dist in d.get("distribution", []):
            url = dist.get("downloadURL") or ""
            if url.lower().endswith(".csv") and token in url.lower().replace("_", ""):
                return {"title": d["title"], "url": url, "file": url.rsplit("/", 1)[-1], "modified": dist.get("modified")}
    return None


def find_enroll():
    """Latest CMS Skilled Nursing Facility Enrollments file, or None. Used only to check a change of
    ownership transaction against the address on the buyer's enrollment."""
    return find_chow(ENROLL_TITLE)


def find_chow(title=CHOW_TITLE):
    """Latest CMS Skilled Nursing Facility Change of Ownership file (published quarterly), or None."""
    best = None
    for d in json.loads(_get(DATA_JSON)).get("dataset", []):
        m = re.match(title, d.get("title", ""))
        if not m or (best and m.group(1) <= best["version"]):
            continue
        for dist in d.get("distribution", []):
            url = dist.get("downloadURL") or ""
            if url.lower().endswith(".csv"):
                best = {"version": m.group(1), "title": d["title"], "url": url, "file": url.rsplit("/", 1)[-1], "modified": d.get("modified")}
                break
    return best


def staffing_period(interval_rows):
    for r in interval_rows:
        if r["Measure Code"] == "STAFFING_LEVELS":
            m, d, y = r["Data Collection Period From Date"].split("/")
            return f"{y}-{m}-{d}", r["Data Collection Period From Date"] + " to " + r["Data Collection Period Through Date"]
    return None, None


def fetch_supplementary(kind, finder, raw, supp):
    """Locate and download one supplementary file. Never raises: a failure
    simply leaves that section out of the release."""
    try:
        m = finder()
        if not m:
            print(f"Supplementary source not found: {kind}")
            return
        print(f"Downloading {m['file']}")
        m["sha256"] = _get(m["url"], os.path.join(raw, m["file"]))
        supp[kind] = m
    except Exception as e:
        print(f"Supplementary source unavailable ({kind}): {e}")


def load(path, lenient=False):
    """Read a CSV. `lenient` is for supplementary files, which CMS does not always
    publish as UTF-8: bytes that are not valid UTF-8 are read as Windows-1252."""
    if lenient:
        with open(path, "rb") as fb:
            blob = fb.read()
        try:
            text_data = blob.decode("utf-8-sig")
        except UnicodeDecodeError:
            text_data = blob.decode("cp1252", errors="replace")
        import io
        return _read_rows(io.StringIO(text_data, newline=""))
    with open(path, encoding="utf-8-sig", newline="") as f:
        return _read_rows(f)


def _read_rows(f):
    reader = csv.DictReader(f, restval="")
    rows = []
    for row in reader:
        row.pop(None, None)                      # cells beyond the header
        if any((v or "").strip() for v in row.values()):
            rows.append(row)                     # a row of nothing but blanks is not a record
    return reader.fieldnames or [], rows


def set_output(name, value):
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a") as f:
            f.write(f"{name}={value}\n")


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", default=os.path.join(HERE, "work"))
    ap.add_argument("--out", default=os.path.join(HERE, "dist"))
    ap.add_argument("--previous", help="manifest.json from the currently published site")
    ap.add_argument("--force", action="store_true", help="rebuild even if CMS has not published new files")
    ap.add_argument("--offline", action="store_true", help="reuse files already in the work folder")
    ap.add_argument("--state-in", help="history.json.gz saved by the previous refresh")
    ap.add_argument("--state-out", help="where to write the updated history.json.gz")
    args = ap.parse_args(argv)

    previous = None
    if args.previous and os.path.exists(args.previous):
        try:
            with open(args.previous) as f:
                previous = json.load(f)
        except ValueError:
            previous = None

    raw = os.path.join(args.work, "raw")
    os.makedirs(raw, exist_ok=True)
    meta_path = os.path.join(args.work, "meta.json")
    try:
        if args.offline:
            with open(meta_path) as f:
                meta = json.load(f)
        else:
            meta = fetch_metadata()
            if unchanged(meta, previous) and not args.force:
                print("CMS has not published new files. Nothing to do.")
                set_output("changed", "false")
                return 0
            for key, m in meta.items():
                print(f"Downloading {m['file']}")
                m["sha256"] = _get(m["url"], os.path.join(raw, m["file"]))
            with open(meta_path, "w") as f:
                json.dump(meta, f, indent=1)
    except Exception as e:
        print(f"ERROR: {e}", file=sys.stderr)
        return 2

    headers, data = {}, {}
    for key, m in meta.items():
        headers[key], data[key] = load(os.path.join(raw, m["file"]))
        m["rows"] = len(data[key])

    results = validate.run_all(headers, meta, data, previous)
    extra = {}
    if validate.passed(results):
        # --- supplementary sources -------------------------------------------
        supp_path = os.path.join(args.work, "supp.json")
        period_start, period_label = staffing_period(data["intervals"])
        if args.offline:
            supp = json.load(open(supp_path)) if os.path.exists(supp_path) else {}
        else:
            supp = {}
            fetch_supplementary("vbp", find_vbp, raw, supp)
            fetch_supplementary("chow", find_chow, raw, supp)
            fetch_supplementary("enroll", find_enroll, raw, supp)
            if period_start:
                fetch_supplementary("pbj", lambda: find_pbj(period_start), raw, supp)
            with open(supp_path, "w") as f:
                json.dump(supp, f, indent=1)

        pbj = quarter = None
        if "pbj" in supp:
            try:
                pbj, quarter, _ = extras.read_pbj(os.path.join(raw, supp["pbj"]["file"]))
            except Exception as e:
                print(f"Daily staffing file could not be read: {type(e).__name__}: {e}")
                pbj = quarter = None
        r = validate.check_pbj(data["provider"], pbj, quarter, period_label)
        results.append(r)
        if r["status"] == "pass":
            extra["pbj"], extra["pbj_quarter"], extra["pbj_period"] = pbj, quarter, period_label

        vbp = None
        if "vbp" in supp:
            try:
                vh, vrows = load(os.path.join(raw, supp["vbp"]["file"]), lenient=True)
                if all(c in vh for c in extras.VBP_REQUIRED):
                    vbp = extras.vbp_by_ccn(vrows)
                    supp["vbp"]["rows"] = len(vrows)
            except Exception as e:
                print(f"Value-based purchasing file could not be read: {type(e).__name__}: {e}")
                vbp = None
        r = validate.check_vbp(data["provider"], vbp, supp.get("vbp", {}).get("fy"))
        results.append(r)
        if r["status"] == "pass":
            extra["vbp"], extra["vbp_fy"] = vbp, supp["vbp"]["fy"]

        # Supplementary: a problem with this file must never stop a release. If it cannot be
        # read, the CHOW page falls back to estimated dates and says so.
        official = None
        if "chow" in supp:
            try:
                ch, crows = load(os.path.join(raw, supp["chow"]["file"]), lenient=True)
                if all(c in ch for c in extras.CHOW_REQUIRED):
                    official = extras.read_chow(crows)
                    supp["chow"]["rows"] = len(crows)
            except Exception as e:
                print(f"Change of ownership file could not be read: {type(e).__name__}: {e}")
                official = None
        r = validate.check_chow(data["provider"], official, data["provider"][0]["Processing Date"])
        results.append(r)
        if r["status"] == "pass":
            extra["chow_official"] = official
            extra["chow_version"] = supp["chow"].get("version")
            extra["chow_raw"] = official

        extra["cut_points"] = extras.parse_cut_points(data["cutpoints"])
        results.append(validate.check_cut_points(data["provider"], extra["cut_points"]))
        for k, m in supp.items():
            meta["supp_" + k] = dict(m, id="", released=m.get("released"), next_update=None, rows=m.get("rows"))

        # --- release history and change tracking -----------------------------
        seed = os.path.join(HERE, "seed", "history.json.gz")
        hist = history.load(args.state_in) or history.load(seed) or history.empty()
        date = data["provider"][0]["Processing Date"]
        snap = history.snapshot(data["provider"], data["health_def"], data["penalties"])
        results.append(validate.check_history_seed(snap, hist["snapshots"].get(date)))
        history.add_release(hist, date, snap)

        # Change of ownership transactions filed under a longer enrollment identifier are linked to
        # their facility only where CMS's enrollment address supports it (extras.link_chow). The
        # Enrollments file is supplementary: if it is missing or unreadable, the last copy that was
        # read is used, and links supported in an earlier release are kept. Nothing here can stop a release.
        if extra.get("chow_official"):
            try:
                seed_links = extras.load_json_gz(os.path.join(HERE, "seed", "chow_links.json.gz")) or {}
                enrollments, enroll_version, cached = None, None, False
                if "enroll" in supp:
                    try:
                        eh, erows = load(os.path.join(raw, supp["enroll"]["file"]), lenient=True)
                        if all(c in eh for c in extras.ENROLL_REQUIRED):
                            enrollments, enroll_version = extras.read_enrollments(erows), supp["enroll"].get("version")
                            meta["supp_enroll"]["rows"] = len(erows)
                    except Exception as e:
                        print(f"Enrollments file could not be read: {type(e).__name__}: {e}")
                if enrollments is None:
                    kept = hist.get("enroll") or seed_links.get("enroll")
                    if kept:
                        enrollments, enroll_version, cached = kept["rows"], kept.get("version"), True
                else:
                    hist["enroll"] = {"version": enroll_version, "rows": enrollments}
                file_rows = supp.get("chow", {}).get("rows")
                parsed = sum(len(v) for v in extra["chow_official"].values())
                # Saved matches: the copy in the repository, then this site's own, newer ones. A match saved
                # before the transaction's identity was stored with it cannot be vouched for and is left out.
                saved_links = dict(seed_links.get("links") or {})
                saved_links.update({k: v for k, v in (hist.get("chow_links") or {}).items() if "buyer" in v})
                linked, links, counts = extras.link_chow(extra["chow_official"], data["provider"], data["ownership"], enrollments,
                                                         saved_links, date)
                hist["chow_links"] = links
                extra["chow_official"] = linked
                extra["chow_recon"] = dict(counts, file_rows=file_rows, not_usable=(file_rows - parsed) if file_rows is not None else None,
                                           after_release=sum(1 for v in linked.values() for t in v if t[0] > date),
                                           enroll_version=enroll_version, enroll_cached=cached, enroll_available=enrollments is not None)
                print(f"Change of ownership matching: {counts['exact']:,} exact, {counts['supported']} supported, {counts['possible']} possible, "
                      f"{counts['unmatched']} unmatched. Enrollments file: {enroll_version or 'not available'}{' (saved copy)' if cached else ''}.")
            except Exception as e:
                print(f"Change of ownership linking skipped: {type(e).__name__}: {e}")
        # Incentive payment multipliers by fiscal year, kept so a facility's
        # multiplier can be compared with the year before. Prior years come from
        # the saved state, backed by the seed built from CMS's archives.
        vbp_years = extras.merge_vbp_years(extras.load_vbp_seed(os.path.join(HERE, "seed", "vbp_history.json.gz")), hist.get("vbp"),
                                           extra.get("vbp"), extra.get("vbp_fy"))
        hist["vbp"] = vbp_years
        extra["vbp_years"] = vbp_years
        extra["history"] = hist
        prev_date = history.previous_date(hist, date)
        # Every penalty and serious citation on file, kept so the next release can be compared
        # event by event instead of by counts.
        def prior(key, seed_file):
            if prev_date and hist.get(key + "_date") == prev_date:
                return hist.get(key)
            if prev_date:
                seed_ev = extras.load_json_gz(os.path.join(HERE, "seed", seed_file))
                if seed_ev and seed_ev.get("date") == prev_date:
                    return seed_ev.get("map")
            return None
        pen_now = extras.penalty_events(data["penalties"])
        pen_before = extras.normalize_penalty_events(prior("pen_events", "pen_events.json.gz"))
        cite_now = extras.citation_events(data["health_def"])
        cite_before = prior("cite_events", "cite_events.json.gz")
        # Event ledger for Monthly Changes: each citation, fine and denial recorded once, with the release
        # it first appeared in. Extended from this release's files; it cannot stop a release.
        try:
            led = hist.get("ledger")
            if not ledger_mod.usable(led):
                led = extras.load_json_gz(os.path.join(HERE, "seed", "ledger.json.gz"))
            if not ledger_mod.usable(led):
                led = ledger_mod.empty()
            released = meta["provider"].get("released")
            ledger_mod.add_release(led, date, released, "CMS catalog release date" if released else None,
                                   extras.staffing_quarter(data["intervals"]), data["provider"], cite_now, pen_now)
            if extra.get("chow_raw") and supp.get("chow", {}).get("version"):
                ledger_mod.add_chow_version(led, supp["chow"]["version"], ledger_mod.chow_version_of(supp["chow"].get("file")),
                                            supp["chow"].get("modified"), extra["chow_raw"])
            hist["ledger"] = led
            extra["ledger"] = led
        except Exception as e:
            print(f"Event ledger skipped: {type(e).__name__}: {e}")
        hist["pen_events"], hist["pen_events_date"] = pen_now, date
        hist["cite_events"], hist["cite_events_date"] = cite_now, date
        hist.pop("pen_latest", None); hist.pop("pen_latest_date", None)
        pen_detail = extras.penalty_details(pen_before, pen_now) if pen_before is not None else None
        cite_detail = extras.citation_details(cite_before, cite_now) if cite_before is not None else None
        hist["places"] = extras.merge_places(hist.get("places") or extras.load_json_gz(os.path.join(HERE, "seed", "places.json.gz")), data["provider"])
        extra["places"] = hist["places"]
        # Quarterly census, beds and nurse hours, kept by the quarter CMS reports them for
        quarters = extras.merge_quarters(extras.backfill_quarters(hist.get("quarters"), extras.load_json_gz(os.path.join(HERE, "seed", "quarterly_history.json.gz"))),
                                         data["provider"], extras.staffing_quarter(data["intervals"]))
        hist["quarters"] = quarters
        extra["quarters"] = quarters
        hist.pop("pen_latest", None); hist.pop("pen_latest_date", None)
        if prev_date:
            # Compare only facilities that are in both releases. A facility new to CMS's list, often
            # one given a new CCN, brings its older penalties and citations with it; those are not new.
            before_set = hist["snapshots"][prev_date]
            if pen_detail is not None:
                pen_detail = {k: {c: v for c, v in g.items() if c in before_set and c in snap} for k, g in pen_detail.items()}
            if cite_detail is not None:
                cite_detail = {c: v for c, v in cite_detail.items() if c in before_set and c in snap}
            items = changes_mod.diff(before_set, snap, pen_detail, cite_detail)
            extra["changes"] = {"from": prev_date, "to": date, "summary": changes_mod.summarize(items), "items": items,
                                "new_fines": (pen_detail or {}).get("new_fines", {}), "revised_fines": (pen_detail or {}).get("revised_fines", {}),
                                "new_denials": (pen_detail or {}).get("new_denials", {}), "revised_denials": (pen_detail or {}).get("revised_denials", {}),
                                "new_cites": cite_detail or {}, "event_level": {"penalties": pen_detail is not None, "citations": cite_detail is not None}}
    for r in results:
        print(f"[{r['status'].upper():4}] {r['name']}: {r['detail']}")
    if not validate.passed(results):
        print("VALIDATION FAILED. Nothing was published; the prior data stays live.", file=sys.stderr)
        set_output("changed", "false")
        return 1

    built_at = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    manifest = builder.build(data, meta, results, os.path.join(HERE, "site"), args.out, built_at,
                             os.environ.get("GITHUB_SHA", "local")[:7], extra)
    if args.state_out and "history" in extra:
        history.save(extra["history"], args.state_out)
    set_output("new_release", "true" if not previous or previous.get("processing_date") != manifest["processing_date"] else "false")
    print(f"Built {manifest['facility_count']:,} facility reports for CMS release {manifest['processing_date']}.")
    set_output("changed", "true")
    set_output("release", manifest["processing_date"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
