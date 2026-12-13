"""Back-test: replay CMS's archived monthly releases through the full pipeline, one after
another, the way the scheduled refresh would have processed them: validate, build, save
state, compose the change email. For each release it also recounts the changes straight
from CMS's raw files, separately from the pipeline, and compares the two.

  python3 tools/backtest.py <folder of CMS archive zips> <scratch folder> <repo folder> [first zip name] [results.json]

Environment: CHOW_FILE (CMS change of ownership csv), SMOKE_JS and SMOKE_URL (optional page check).
The results file keeps one record per release so each can be reviewed on its own."""
import csv, io, json, os, re, shutil, subprocess, sys, zipfile


def _rows(path):
    with open(path, encoding="utf-8-sig", errors="replace", newline="") as f:
        for r in csv.DictReader(f):
            yield r


def _ccn(r):
    return (r.get("CMS Certification Number (CCN)") or r.get("Federal Provider Number") or "").strip()


def _f(v):
    try:
        return float(str(v).replace(",", "").replace("$", ""))
    except (TypeError, ValueError):
        return None


def raw_facts(raw, meta):
    """The records needed for an independent count, read straight from one release's CMS files."""
    prov, cites, fines, denials = {}, {}, {}, {}
    for r in _rows(os.path.join(raw, meta["provider"]["file"])):
        prov[_ccn(r)] = ((r.get("Overall Rating") or "").strip(), (r.get("Special Focus Status") or "").strip(),
                         _f(r.get("Number of Certified Beds")), _f(r.get("Average Number of Residents per Day")))
    for r in _rows(os.path.join(raw, meta["health_def"]["file"])):
        sev = (r.get("Scope Severity Code") or "").strip()
        if sev and sev in "GHIJKL":
            cites.setdefault(_ccn(r), {})[((r.get("Survey Date") or "").strip(), (r.get("Deficiency Prefix") or "") + (r.get("Deficiency Tag Number") or ""))] = sev
    for r in _rows(os.path.join(raw, meta["penalties"]["file"])):
        if (r.get("Penalty Type") or "").strip() == "Fine":
            fines.setdefault(_ccn(r), []).append(((r.get("Fine ID") or "").strip(), (r.get("Penalty Date") or "").strip(), _f(r.get("Fine Amount"))))
        else:
            denials.setdefault(_ccn(r), {})[((r.get("Penalty Date") or "").strip(), (r.get("Payment Denial Start Date") or "").strip())] = _f(r.get("Payment Denial Length in Days"))
    return {"prov": prov, "cites": cites, "fines": fines, "denials": denials}


def independent_counts(a, b):
    """Changes between two releases, counted from the raw records, for facilities in both.
    Also what the earlier count-comparison rule would have reported, to measure what it missed."""
    both = [c for c in b["prov"] if c in a["prov"]]
    o = dict(ij=0, harm=0, fines=0, new_fine_events=0, denials=0, fine_rev=0, revised_fine_events=0, denial_rev=0,
             count_rule_ij=0, count_rule_harm=0, count_rule_fines=0, count_rule_denials=0,
             ij_missed_by_count_rule=0, harm_missed_by_count_rule=0, fines_missed_by_count_rule=0, denials_missed_by_count_rule=0,
             denial_revisions_count_rule_called_new=0, rating_published_at_1_or_2_not_a_downgrade=0, over_100_occupancy=0, sff_moves={})
    n = lambda d, keep: sum(1 for v in d.values() if keep(v))
    for c in both:
        ca, cb = a["cites"].get(c, {}), b["cites"].get(c, {})
        ij = any(s in "JKL" and (k not in ca or ca[k] not in "JKL") for k, s in cb.items())
        harm = any(s in "GHI" and k not in ca for k, s in cb.items())
        cij = n(cb, lambda s: s in "JKL") > n(ca, lambda s: s in "JKL"); charm = n(cb, lambda s: s in "GHI") > n(ca, lambda s: s in "GHI")
        o["ij"] += ij; o["harm"] += harm; o["count_rule_ij"] += cij; o["count_rule_harm"] += charm
        o["ij_missed_by_count_rule"] += ij and not cij; o["harm_missed_by_count_rule"] += harm and not charm
        fa, fb = a["fines"].get(c, []), b["fines"].get(c, [])
        if all(x[0] for x in fa) and all(x[0] for x in fb):
            # Both releases carry CMS Fine IDs: match on the ID
            ia = {x[0]: x[2] for x in fa}
            newf = [x for x in fb if x[0] not in ia]
            revf = [x for x in fb if x[0] in ia and ia[x[0]] is not None and x[2] is not None and abs(ia[x[0]] - x[2]) >= 0.5]
        else:
            # A release from before CMS added Fine IDs (June 2026): match on penalty date. On each date,
            # identical amounts pair off first; what is left pairs as revisions; any extra is new.
            newf, revf = [], []
            for d in {x[1] for x in fb}:
                pa, pb = [x[2] for x in fa if x[1] == d], [x[2] for x in fb if x[1] == d]
                for v in list(pb):
                    if v in pa:
                        pa.remove(v); pb.remove(v)
                known = [v for v in pb if v is not None]; blank = len(pb) - len(known)
                olds = sorted([v for v in pa if v is not None]) + [None] * sum(1 for v in pa if v is None)
                for i, v in enumerate(sorted(known) + [None] * blank):
                    if i >= len(olds):
                        newf.append(v)
                    elif olds[i] is not None and v is not None and abs(olds[i] - v) >= 0.5:
                        revf.append(v)
        o["fines"] += bool(newf); o["new_fine_events"] += len(newf); o["fine_rev"] += bool(revf); o["revised_fine_events"] += len(revf)
        o["count_rule_fines"] += len(fb) > len(fa); o["fines_missed_by_count_rule"] += bool(newf) and not len(fb) > len(fa)
        da, db = a["denials"].get(c, {}), b["denials"].get(c, {})
        newd = [k for k in db if k not in da]; revd = [k for k in db if k in da and da[k] is not None and db[k] is not None and da[k] != db[k]]
        o["denials"] += bool(newd); o["denial_rev"] += bool(revd)
        o["count_rule_denials"] += len(db) > len(da); o["denials_missed_by_count_rule"] += bool(newd) and not len(db) > len(da)
        o["denial_revisions_count_rule_called_new"] += bool(revd) and not newd
        pa, pb = a["prov"][c], b["prov"][c]
        if not pa[0].isdigit() and pb[0] in ("1", "2"):
            o["rating_published_at_1_or_2_not_a_downgrade"] += 1
        if pa[1] != pb[1]:
            k = "%s -> %s" % (pa[1] or "None", pb[1] or "None"); o["sff_moves"][k] = o["sff_moves"].get(k, 0) + 1
    o["over_100_occupancy"] = sum(1 for v in b["prov"].values() if v[2] and v[3] is not None and v[3] / v[2] > 1)
    return {k: (int(v) if not isinstance(v, dict) else v) for k, v in o.items()}


ARCH, ROOT, REPO = sys.argv[1], sys.argv[2], sys.argv[3]
ONLY_FROM = sys.argv[4] if len(sys.argv) > 4 else ""
RESULTS = sys.argv[5] if len(sys.argv) > 5 else os.path.join(ROOT, "results.json")
records, before = [], None
TOK = {"provider": "NH_ProviderInfo", "health_def": "NH_HealthCitations", "fire_def": "NH_FireSafetyCitations", "qm_mds": "NH_QualityMsr_MDS",
       "qm_claims": "NH_QualityMsr_Claims", "ownership": "NH_Ownership", "penalties": "NH_Penalties", "averages": "NH_StateUSAverages",
       "survey_dates": "NH_SurveyDates", "cutpoints": "NH_HlthInspecCutpointsState", "intervals": "NH_DataCollectionIntervals"}
work, out = os.path.join(ROOT, "work"), os.path.join(ROOT, "dist")
state = os.path.join(ROOT, "state.json.gz"); prev_manifest = os.path.join(ROOT, "prev_manifest.json")
for p in (state, prev_manifest):
    if os.path.exists(p): os.remove(p)
log = open(os.path.join(ROOT, "replay.log"), "w")
def say(*a):
    line = " ".join(str(x) for x in a); print(line, flush=True); log.write(line + "\n"); log.flush()
seen_dates = set()
for fn in sorted(os.listdir(ARCH)):
    if not fn.endswith(".zip") or fn < ONLY_FROM: continue
    sys.path.insert(0, REPO)
    z = zipfile.ZipFile(os.path.join(ARCH, fn)); names = z.namelist()
    missing = [k for k, t in TOK.items() if not any(t in n for n in names)]
    if missing == ["fire_def"]:
        missing = []; NOFIRE = True
    else: NOFIRE = False
    if missing:
        say(fn, "| NOT REPLAYED: archive is missing", ", ".join(missing))
        records.append({"archive": fn, "status": "NOT REPLAYED", "reason": "CMS archive is missing " + ", ".join(missing)}); continue
    raw = os.path.join(work, "raw")
    shutil.rmtree(work, ignore_errors=True); os.makedirs(raw)
    meta = {}
    for k, t in TOK.items():
        if k == "fire_def" and NOFIRE:
            from pipeline.sources import DATASETS as _D
            with open(os.path.join(raw, "NH_FireSafetyCitations_missing.csv"), "w", newline="") as f: csv.writer(f).writerow(_D[k]["required"])
            meta[k] = {"id": "", "title": k, "file": "NH_FireSafetyCitations_missing.csv"}; continue
        n = [x for x in names if t in x][0]
        with z.open(n) as src, open(os.path.join(raw, os.path.basename(n)), "wb") as dst: shutil.copyfileobj(src, dst)
        meta[k] = {"id": "", "title": k, "file": os.path.basename(n)}
    # Stress mode: an older CMS layout lacks columns CMS added later. Add them as
    # blanks so the release runs through every later step with gaps in the data.
    sys.path.insert(0, REPO)
    from pipeline.sources import DATASETS
    filled = []
    for k, m in meta.items():
        path = os.path.join(raw, m["file"])
        with open(path, encoding="utf-8-sig", errors="replace", newline="") as f:
            rd = csv.reader(f); head = next(rd); add = [c for c in DATASETS[k]["required"] if c not in head]
            if not add: continue
            body = list(rd)
        with open(path, "w", encoding="utf-8", newline="") as f:
            w = csv.writer(f); w.writerow(head + add); pad = [""] * len(add)
            for row in body: w.writerow(row + pad)
        filled.append("%s +%d" % (k, len(add)))
    with open(os.path.join(raw, meta["provider"]["file"]), encoding="utf-8-sig", errors="replace") as f:
        date = next(csv.DictReader(f))["Processing Date"]
    for m in meta.values(): m.update(modified=date, released=fn[:10], next_update=None, url="")
    json.dump(meta, open(os.path.join(work, "meta.json"), "w"))
    supp = {}
    v = [x for x in names if "SNF_VBP_Facility" in x]
    if v:
        with z.open(v[0]) as src, open(os.path.join(raw, os.path.basename(v[0])), "wb") as dst: shutil.copyfileobj(src, dst)
        supp["vbp"] = {"fy": int(re.search(r"FY_(\d{4})", v[0]).group(1)), "title": "", "url": "", "file": os.path.basename(v[0]), "modified": date, "released": fn[:10]}
    if os.environ.get("CHOW_FILE") and os.environ.get("CHOW_SKIP") != fn[:10]:
        shutil.copy(os.environ["CHOW_FILE"], os.path.join(raw, "SNF_CHOW_test.csv"))
        supp["chow"] = {"version": "2026-09-01", "title": "", "url": "", "file": "SNF_CHOW_test.csv", "modified": date}
    if os.environ.get("ENROLL_FILE") and "chow" in supp and os.environ.get("ENROLL_SKIP") != fn[:10]:
        shutil.copy(os.environ["ENROLL_FILE"], os.path.join(raw, "SNF_Enrollments_test.csv"))
        supp["enroll"] = {"version": os.environ.get("ENROLL_VERSION", "2026-11-01"), "title": "", "url": "", "file": "SNF_Enrollments_test.csv", "modified": date}
    json.dump(supp, open(os.path.join(work, "supp.json"), "w"))
    cmd = [sys.executable, "-m", "pipeline.run", "--offline", "--work", work, "--out", out, "--state-out", state + ".new"]
    if os.path.exists(state): cmd += ["--state-in", state]
    if os.path.exists(prev_manifest): cmd += ["--previous", prev_manifest]
    r = subprocess.run(cmd, cwd=REPO, capture_output=True, text=True, env=dict(os.environ, GITHUB_REPOSITORY="example/replay"))
    text = r.stdout + r.stderr
    fails = [l[:260] for l in text.splitlines() if l.startswith("[FAIL")]
    gate_fail = "VALIDATION FAILED" in text
    crash = "Traceback" in text
    status = "CRASH" if crash else "BLOCKED" if r.returncode == 1 and gate_fail else "ERROR rc=%d" % r.returncode if r.returncode else "OK"
    note = ""
    if status == "OK":
        os.replace(state + ".new", state)
        shutil.copy(os.path.join(out, "data", "manifest.json"), prev_manifest)
        n = subprocess.run([sys.executable, "-m", "pipeline.notify", "--site", out, "--site-url", "https://example.invalid/"], cwd=REPO, capture_output=True, text=True,
                           env={k: v for k, v in os.environ.items() if k not in ("RESEND_API_KEY", "ALERT_TO", "SMTP_HOST")})
        note = "| email step rc=%d%s" % (n.returncode, " CRASH" if "Traceback" in n.stdout + n.stderr else "")
        files = ["index.json", "lookups.json", "manifest.json", "owners.json", "chow.json", "portfolios.json"]
        absent = [f for f in files if not os.path.exists(os.path.join(out, "data", f))]
        ch = os.path.exists(os.path.join(out, "data", "changes.json"))
        chow = json.load(open(os.path.join(out, "data", "chow.json")))
        note += " | changes file: %s | chow: %d | missing outputs: %s" % ("yes" if ch else "no", len(chow["items"]), absent or "none")
    if status == "OK" and os.environ.get("SMOKE_URL"):
        sm = subprocess.run(["node", os.environ["SMOKE_JS"], os.environ["SMOKE_URL"]], capture_output=True, text=True, cwd=os.path.dirname(os.environ["SMOKE_JS"]))
        note += " | pages: " + (sm.stdout.strip() or sm.stderr.strip()[-200:])[:700]
    rec = {"archive": fn, "cms_processing_date": date, "status": status, "validation_failures": fails, "blank_columns_added": filled, "notes": note.strip(" |")}
    if status == "OK":
        facts = raw_facts(raw, meta)
        site_changes = os.path.join(out, "data", "changes.json")
        if before is not None and os.path.exists(site_changes):
            ind = independent_counts(before[1], facts)
            cj = json.load(open(site_changes)); sm_ = cj.get("summary") or {}
            keys = ["ij", "harm", "fines", "denials", "fine_rev", "denial_rev"]
            site = {k: int(sm_.get(k, 0)) for k in keys}
            site["new_fine_events"] = sum(len(v) for v in (cj.get("new_fines") or {}).values())
            site["revised_fine_events"] = sum(len(v) for v in (cj.get("revised_fines") or {}).values())
            diffs = {k: [site[k], ind[k]] for k in site if site[k] != ind[k]}
            rec.update(compared_with=before[0], event_level=bool(cj.get("event_level")), site_counts=site, independent_counts_from_raw_cms_files=ind,
                       site_matches_independent_count=not diffs, differences_site_vs_independent=diffs)
            note += " | site vs raw recount: " + ("MATCH" if not diffs else "DIFFERENT " + json.dumps(diffs))
        before = (date, facts)
        # Change of ownership: every row of CMS's file must be accounted for exactly once
        tx_path = os.path.join(out, "data", "transactions.json")
        if "chow" in supp and os.path.exists(tx_path):
            tx = json.load(open(tx_path)); recon = json.load(open(os.path.join(out, "data", "lookups.json"))).get("chow_recon") or {}
            with open(os.path.join(raw, supp["chow"]["file"]), encoding="cp1252", errors="replace", newline="") as f:
                crows = list(csv.DictReader(f))
            def iso(d):
                m = re.match(r"\s*(\d{1,2})/(\d{1,2})/(\d{4})", d or "")
                return "%s-%02d-%02d" % (m.group(3), int(m.group(1)), int(m.group(2))) if m else None
            usable = [r for r in crows if iso(r.get("EFFECTIVE DATE")) and (r.get("CCN - BUYER") or "").strip()]
            shown_expected = sum(1 for r in usable if iso(r["EFFECTIVE DATE"]) <= date)
            ccns = set(facts["prov"])
            exact_expected = sum(1 for r in usable if r["CCN - BUYER"].strip().zfill(6) in ccns)
            keys = [(json.dumps(t[:5])) for t in tx["rows"]] + [json.dumps(t[:5]) for t in tx["former"]]
            tied = (recon.get("exact", 0) + recon.get("supported", 0) + recon.get("possible", 0) + recon.get("unmatched", 0) + (recon.get("not_usable") or 0)) == len(crows)
            own = {"rows_in_cms_file": len(crows), "site_reconciliation": recon, "reconciliation_ties_to_file": tied,
                   "transactions_shown": len(tx["rows"]) + len(tx["former"]), "transactions_expected_from_raw_file": shown_expected,
                   "exact_matches_expected_from_raw_file": exact_expected, "exact_matches_match": recon.get("exact") == exact_expected,
                   "supported_shown": sum(1 for t in tx["rows"] if t[6]), "possible_shown": sum(1 for t in tx["former"] if t[7]),
                   "enrollments_file": "supplied" if "enroll" in supp else "withheld for this release"}
            own["ok"] = tied and own["transactions_shown"] == shown_expected and own["exact_matches_match"]
            rec["ownership_matching"] = own
            note += " | ownership: exact %s, supported %s, possible %s, unmatched %s, %s" % (recon.get("exact"), recon.get("supported"), recon.get("possible"), recon.get("unmatched"), "TIES" if own["ok"] else "DOES NOT TIE")
        # Monthly Changes: the history the page uses must end at this release, reproduce changes.json,
        # and match the shipped ledger cut at this release (publication dates aside)
        mc = subprocess.run(["node", os.path.join(REPO, "tools", "check_monthly.js"), out, date], capture_output=True, text=True)
        try:
            rec["monthly_changes"] = json.loads(mc.stdout.strip().splitlines()[-1])
        except Exception:
            rec["monthly_changes"] = {"ok": False, "problems": [(mc.stdout + mc.stderr)[-300:]]}
        try:
            import copy, gzip
            from pipeline import ledger as L
            replay = json.load(gzip.open(state))["ledger"]
            shipped = L.truncate(copy.deepcopy(json.load(gzip.open(os.path.join(REPO, "seed", "ledger.json.gz")))), date + "~")
            strip = lambda led: {k: ([[r[0], r[3]] for r in v] if k == "releases" else v) for k, v in led.items() if k not in ("chow", "chow_versions")}
            same = strip(replay) == strip(shipped)
            rec["monthly_changes"]["ledger_matches_shipped_history"] = same
            if not same:
                rec["monthly_changes"]["ok"] = False
                rec["monthly_changes"].setdefault("problems", []).append("replayed ledger differs from shipped ledger: " +
                    ", ".join(k for k in strip(replay) if strip(replay)[k] != strip(shipped).get(k)))
        except Exception as e:
            rec["monthly_changes"]["ledger_matches_shipped_history"] = None
            rec["monthly_changes"].setdefault("problems", []).append("ledger check error: %s" % e)
        m_ = rec["monthly_changes"]
        note += " | monthly changes: %s%s" % ("OK" if m_.get("ok") else "PROBLEM " + "; ".join(m_.get("problems", []))[:300],
                                              (" (%s vs changes.json %s)" % (m_["previous_release"]["engine"], m_["previous_release"]["changes_json"])) if m_.get("previous_release") else "")
    records.append(rec)
    json.dump({"releases": records}, open(RESULTS, "w"), indent=1)
    dup = " (same processing date as an earlier archive)" if date in seen_dates else ""
    seen_dates.add(date)
    say(fn, date + dup, "|", status, note, ("| blank columns added: " + ", ".join(filled)) if filled else "")
    for l in fails: say("     ", l)
    if crash: say("     ", text[text.find("Traceback"):][-900:])
say("done")
