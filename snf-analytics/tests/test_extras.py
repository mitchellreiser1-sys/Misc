import unittest

from pipeline import changes, extras, history, notify, risk, validate
from pipeline.history import F
from pipeline.sources import CCN


def row(**kw):
    r = [3, 3, 3, 3, 0, 0, 0, 20.0, 0, 0, 0, 0, 0, 100, 0, 0, 0, 0, 0, 0, 0, None, 0.0, 0.0, 0.0, 0, 0, 0]
    for k, v in kw.items():
        r[F[k]] = v
    return r


class Extras(unittest.TestCase):
    def test_repeat_tags_need_two_cycles(self):
        rows = [("F0880", "1"), ("F0880", "2"), ("F0689", "1"), ("F0689", "1"), ("F0600", "3")]
        self.assertEqual(extras.repeat_tags(rows), ["F0880"])
        self.assertEqual(extras.repeat_tags([]), [])

    def test_cut_point_band(self):
        t = [3.0, 12.0, 23.0, 46.0]
        self.assertEqual(extras.cut_point_band(0, t), 5)
        self.assertEqual(extras.cut_point_band(3.0, t), 5)
        self.assertEqual(extras.cut_point_band(3.001, t), 4)
        self.assertEqual(extras.cut_point_band(46.0, t), 2)
        self.assertEqual(extras.cut_point_band(46.5, t), 1)
        self.assertIsNone(extras.cut_point_band(None, t))
        self.assertEqual(extras.parse_cut_points([{"State": "AL", "5 Stars": "0.000-3.000", "4 Stars": "3.001-12.000",
                                                   "3 Stars": "12.001-23.000", "2 Stars": "23.001-46.000", "1 Star": ">46.000"}]),
                         {"AL": t})

    def test_band_position(self):
        t = [3.0, 12.0, 23.0, 46.0]
        p = extras.band_position(44.0, t)                      # 2-star band runs 23 to 46
        self.assertEqual((p["band"], p["lower"], p["upper"]), (2, 23.0, 46.0))
        self.assertEqual((p["to_better"], p["to_worse"], p["label"]), (21.0, 2.0, "Low"))
        self.assertEqual(extras.band_position(24.0, t)["label"], "High")
        self.assertEqual(extras.band_position(34.0, t)["label"], "Mid")
        five = extras.band_position(1.0, t)
        self.assertEqual((five["band"], five["to_better"], five["to_worse"], five["label"]), (5, None, 2.0, "High"))
        one = extras.band_position(60.0, t)
        self.assertEqual((one["band"], one["to_better"], one["to_worse"], one["label"]), (1, 14.0, None, None))
        edge = extras.band_position(46.0, t)                   # exactly on a cut point stays in the better band
        self.assertEqual((edge["band"], edge["to_worse"]), (2, 0.0))
        self.assertIsNone(extras.band_position(None, t))

    def test_pbj_metrics(self):
        a = {"census": 100.0, "hours": 400.0, "rn": 50.0, "contract": 40.0, "days": 2, "zero_rn_days": 1}
        m = extras.pbj_metrics(a)
        self.assertEqual(m["hprd"], 4.0)
        self.assertEqual(m["contract_share"], 0.1)
        self.assertEqual(m["zero_rn_days"], 1)
        self.assertIsNone(extras.pbj_metrics(None))
        self.assertIsNone(extras.pbj_metrics(dict(a, hours=0)))

    def test_chow_list(self):
        flag = extras.CHOW_FLAG
        prov = [{CCN: "000001", flag: "Y"}, {CCN: "000002", flag: "N"}, {CCN: "000003", flag: "Y"}, {CCN: "000004", flag: "Y"}]
        def own(ccn, name, typ, role, date):
            return {CCN: ccn, "Owner Name": name, "Owner Type": typ, "Role played by Owner or Manager in Facility": role, "Association Date": "since " + date}
        rows = [own("000001", "NEWCO LLC", "Organization", "5% OR GREATER DIRECT OWNERSHIP INTEREST", "03/01/2026"),
                own("000001", "SMITH, A", "Individual", "CORPORATE OFFICER", "03/01/2026"),
                own("000001", "SMITH, A", "Individual", "5% OR GREATER INDIRECT OWNERSHIP INTEREST", "03/01/2026"),
                own("000001", "LATE HIRE", "Individual", "W-2 MANAGING EMPLOYEE", "06/15/2026"),
                own("000001", "OLD OWNER", "Individual", "CORPORATE OFFICER", "01/01/2015"),
                own("000002", "NEWCO LLC", "Organization", "5% OR GREATER DIRECT OWNERSHIP INTEREST", "03/01/2026"),
                own("000003", "NEWCO LLC", "Organization", "OPERATIONAL/MANAGERIAL CONTROL", "09/01/2026"),
                own("000004", "OLD OWNER", "Individual", "CORPORATE OFFICER", "01/01/2015")]
        out = extras.chow_list(prov, rows, "2026-11-01")
        self.assertEqual([i[0] for i in out["items"]], ["000003", "000001", "000004"])            # newest first, undated last
        first = [i for i in out["items"] if i[0] == "000001"][0]
        self.assertEqual(first[1], "2026-03-01")                                                   # the most common recent date
        self.assertEqual([n[0] for n in first[2]], ["NEWCO LLC", "SMITH, A"])                      # organizations with ownership first
        self.assertEqual(first[2][1][2], "5% OR GREATER INDIRECT OWNERSHIP INTEREST")              # a name's strongest role
        self.assertEqual([i for i in out["items"] if i[0] == "000004"][0][1:4], ["", [], 0])
        self.assertEqual(out["names"], [["NEWCO LLC", "O", 2], ["SMITH, A", "I", 1]])              # every name; only flagged facilities count

    def test_chow_official_dates_and_parties(self):
        flag = extras.CHOW_FLAG
        prov = [{CCN: "000001", flag: "Y"}, {CCN: "000003", flag: "Y"}]
        own = [{CCN: "000001", "Owner Name": "NEWCO LLC", "Owner Type": "Organization", "Role played by Owner or Manager in Facility": "DIRECT OWNERSHIP INTEREST", "Association Date": "since 05/01/2026"}]
        rows = [{"CCN - BUYER": "1", "ORGANIZATION NAME - BUYER": "BUYER LLC", "ORGANIZATION NAME - SELLER": "SELLER INC", "EFFECTIVE DATE": "11/1/2025", "CHOW TYPE TEXT": "CHANGE OF OWNERSHIP"},
                {"CCN - BUYER": "000001", "ORGANIZATION NAME - BUYER": "OLD BUYER", "ORGANIZATION NAME - SELLER": "OLDER", "EFFECTIVE DATE": "03/15/2019", "CHOW TYPE TEXT": "CHANGE OF OWNERSHIP"},
                {"CCN - BUYER": "000001", "ORGANIZATION NAME - BUYER": "FUTURE", "ORGANIZATION NAME - SELLER": "X", "EFFECTIVE DATE": "12/01/2026", "CHOW TYPE TEXT": "CHANGE OF OWNERSHIP"},
                {"CCN - BUYER": "", "ORGANIZATION NAME - BUYER": "NO CCN", "ORGANIZATION NAME - SELLER": "X", "EFFECTIVE DATE": "01/01/2026", "CHOW TYPE TEXT": "CHANGE OF OWNERSHIP"}]
        official = extras.read_chow(rows)
        self.assertEqual([t[0] for t in official["000001"]], ["2026-12-01", "2025-11-01", "2019-03-15"])
        out = extras.chow_list(prov, own, "2026-11-01", official)
        a = [i for i in out["items"] if i[0] == "000001"][0]
        self.assertEqual((a[1], a[4], a[5], a[6]), ("2025-11-01", "cms", "BUYER LLC", "SELLER INC"))   # CMS's date, not the 05/01/2026 estimate, and not a future one
        b = [i for i in out["items"] if i[0] == "000003"][0]
        self.assertEqual(b[1:5], ["", [], 0, ""])                                                 # nothing on file and no estimate
        est = extras.chow_list(prov, own, "2026-11-01", None)                                     # the file is unavailable
        self.assertEqual([i for i in est["items"] if i[0] == "000001"][0][1:5:3], ["2026-05-01", "est"])

    def test_penalty_events_and_details(self):
        def fine(fid, date, amount): return {CCN: "1", "Penalty Type": "Fine", "Penalty Date": date, "Fine ID": fid, "Fine Amount": amount}
        def denial(date, start, days): return {CCN: "1", "Penalty Type": "Payment Denial", "Penalty Date": date, "Payment Denial Start Date": start, "Payment Denial Length in Days": days}
        before = extras.penalty_events([fine("10", "2023-11-02", "39368"), fine("11", "2026-05-14", "14380"), denial("2026-05-06", "2026-07-16", "12")])
        self.assertEqual(before, {"1": {"f": {"10": ["2023-11-02", 39368.0], "11": ["2026-05-14", 14380.0]}, "d": {"2026-05-06|2026-07-16": 12.0}}})
        same = extras.penalty_details(before, before)
        self.assertEqual(same, {"new_fines": {}, "revised_fines": {}, "new_denials": {}, "revised_denials": {}})
        # the oldest fine aged out, a new one arrived with an OLDER date than fine 11, fine 11 was revised, the denial was extended
        now = extras.penalty_events([fine("11", "2026-05-14", "15000"), fine("12", "2026-01-09", "23520"), fine("13", "2026-05-14", "500"), denial("2026-05-06", "2026-07-16", "13")])
        d = extras.penalty_details(before, now)
        self.assertEqual(d["new_fines"], {"1": [["2026-01-09", 23520.0], ["2026-05-14", 500.0]]})   # older date and a shared date are both found
        self.assertEqual(d["revised_fines"], {"1": [["2026-05-14", 14380.0, 15000.0]]})                # same Fine ID, new amount: a revision
        self.assertEqual(d["new_denials"], {})                                                         # 12 to 13 days is not a new denial
        self.assertEqual(d["revised_denials"], {"1": [["2026-05-06", "2026-07-16", 12.0, 13.0]]})
        d2 = extras.penalty_details(before, extras.penalty_events([fine("11", "2026-05-14", "14380"), denial("2026-09-01", "2026-10-01", "30")]))
        self.assertEqual(d2["new_denials"], {"1": [["2026-09-01", "2026-10-01", 30.0]]})
        self.assertEqual(extras.penalty_details(None, now)["new_fines"], {})                           # no prior records: nothing can be said
        # the layout saved by the previous version is still readable; unknown amounts never produce a revision
        legacy = extras.normalize_penalty_events({"1": [["10", "11"], ["2026-05-06|2026-07-16|12"]]})
        self.assertEqual(legacy, {"1": {"f": {"10": [None, None], "11": [None, None]}, "d": {"2026-05-06|2026-07-16": None}}})
        d3 = extras.penalty_details(legacy, now)
        self.assertEqual((sorted(d3["new_fines"]["1"]), d3["revised_fines"], d3["new_denials"], d3["revised_denials"]), ([["2026-01-09", 23520.0], ["2026-05-14", 500.0]], {}, {}, {}))
        self.assertEqual(extras.normalize_penalty_events(None), None)

    def test_citation_events_and_details(self):
        def cite(date, tag, sev): return {CCN: "1", "Survey Date": date, "Deficiency Prefix": "F", "Deficiency Tag Number": tag, "Scope Severity Code": sev}
        before = extras.citation_events([cite("2023-01-10", "0689", "J"), cite("2025-02-05", "0835", "K"), cite("2025-02-05", "0600", "D"), cite("2025-06-01", "0684", "G")])
        self.assertEqual(before, {"1": {"2023-01-10|F0689": "J", "2025-02-05|F0835": "K", "2025-06-01|F0684": "G"}})   # below G is not kept
        # one immediate jeopardy aged out and a new one arrived: the count is unchanged at 2
        now = extras.citation_events([cite("2025-02-05", "0835", "K"), cite("2026-09-30", "0689", "J"), cite("2025-06-01", "0684", "G")])
        self.assertEqual(extras.citation_details(before, now), {"1": [["2026-09-30", "F0689", "J", None]]})
        up = extras.citation_events([cite("2025-02-05", "0835", "K"), cite("2025-06-01", "0684", "J")])
        self.assertEqual(extras.citation_details(before, up), {"1": [["2025-06-01", "F0684", "J", "G"]]})              # raised to immediate jeopardy
        down = extras.citation_events([cite("2025-02-05", "0835", "G"), cite("2025-06-01", "0684", "H")])
        self.assertEqual(extras.citation_details(before, down), {})                                                    # lowered, or moved within harm: not an event
        self.assertEqual(extras.citation_details(None, now), {})

    def test_places_backfill_and_site_quarters(self):
        prov = [{CCN: "000001", "Provider Name": "A", "City/Town": "X", "State": "VA", "County/Parish": "Richmond City", "Latitude": "37.5", "Longitude": "-77.4"}]
        places = extras.merge_places({"000009": ["GONE", "Y", "VA", "Henrico", 37.6, -77.5]}, prov)
        self.assertEqual(places["000001"], ["A", "X", "VA", "Richmond City", 37.5, -77.4])
        self.assertIn("000009", places)                                                    # a facility that left is kept
        saved = {"periods": [["2023-07-01", "2023-09-30"], ["2024-01-01", "2024-03-31"]], "data": {"000001": [[50.0, 60, 3.0], [52.0, 60, 3.1]]}}
        seed = {"periods": [["2023-07-01", "2023-09-30"], ["2023-10-01", "2023-12-31"], ["2024-01-01", "2024-03-31"]],
                "data": {"000001": [[1.0, 1, 1.0], [51.0, 60, 3.05], [2.0, 2, 2.0]], "000009": [[10.0, 20, 3.0], [11.0, 20, 3.0], None]}, "sources": {"2023-10-01": "pbj"}}
        q = extras.backfill_quarters(saved, seed)
        self.assertEqual(q["periods"][1], ["2023-10-01", "2023-12-31"])
        self.assertEqual(q["data"]["000001"], [[50.0, 60, 3.0], [51.0, 60, 3.05], [52.0, 60, 3.1]])   # saved values win; only the missing quarter comes from the seed
        self.assertEqual(q["sources"], {"2023-10-01": "pbj"})
        self.assertEqual(extras.backfill_quarters(None, seed), seed)
        self.assertEqual(extras.backfill_quarters(q, seed)["periods"], q["periods"])                   # running it again adds nothing
        # beds come from a release dated inside the quarter when there is one
        hist = {"fields": ["overall", "beds"], "snapshots": {"2023-11-01": {"000001": [3, 58], "000009": [2, 20]}, "2024-05-01": {"000001": [3, 64]}}}
        site = extras.quarters_for_site(q, ["000001"], hist, places)
        self.assertEqual(site["bd"], [None, "2023-11-01", None])
        self.assertEqual(site["b"], [[60, 58, 60]])
        self.assertEqual(site["r"], [[50.0, 51.0, 52.0]])
        self.assertEqual(site["x"], [["000009", "GONE", "Y", "VA", "Henrico", 37.6, -77.5, [10.0, 11.0, None], [20, 20, None]]])
        self.assertEqual(extras.quarters_for_site(q, ["000001"])["b"], [[60, 60, 60]])                 # no release history: the later count is used

    def test_transactions_register_keeps_former_facilities(self):
        official = {"000001": [["2026-12-01", "F", "X", "Change of ownership", "", ""], ["2025-11-01", "B", "S", "Change of ownership", "", ""]], "000007": [["2020-01-01", "B2", "S2", "Change of ownership", "OLD HOME", ""]]}
        out = extras.transactions_for_site(official, {"000001": 4}, "2026-11-01", {"000007": ["OLD HOME NURSING", "Y", "OH", "Z", 1.0, 2.0]})
        self.assertEqual(out["rows"], [[4, "2025-11-01", "B", "S", "Change of ownership", "", ""]])           # a future-dated transaction is not shown yet
        self.assertEqual(out["former"], [["000007", "2020-01-01", "B2", "S2", "Change of ownership", "OLD HOME NURSING", "OH", "", ""]])
        self.assertEqual(extras.transactions_for_site(official, {}, "2026-11-01")["former"][-1][5], "OLD HOME")   # no place on file: the name CMS gave the buyer

    def test_quarterly_history(self):
        base = {"periods": [["2025-10-01", "2025-12-31"], ["2026-01-01", "2026-03-31"]], "data": {"000001": [[50.0, 60, 3.5], [52.0, 60, 3.6]], "000009": [[10.0, 20, 3.0], None]}}
        prov = [{CCN: "000001", "Average Number of Residents per Day": "55.5", "Number of Certified Beds": "62", "Reported Total Nurse Staffing Hours per Resident per Day": "3.71234"},
                {CCN: "000002", "Average Number of Residents per Day": "", "Number of Certified Beds": "40", "Reported Total Nurse Staffing Hours per Resident per Day": ""}]
        rows = [{"Measure Code": "STAFFING_LEVELS", "Data Collection Period From Date": "04/01/2026", "Data Collection Period Through Date": "06/30/2026"}]
        q = extras.staffing_quarter(rows)
        self.assertEqual(q, ["2026-04-01", "2026-06-30"])
        out = extras.merge_quarters(base, prov, q)
        self.assertEqual(out["periods"][-1], q)
        self.assertEqual(out["data"]["000001"], [[50.0, 60, 3.5], [52.0, 60, 3.6], [55.5, 62, 3.712]])
        self.assertEqual(out["data"]["000002"], [None, None, [None, 40, None]])                 # new facility, no census yet
        self.assertEqual(out["data"]["000009"], [[10.0, 20, 3.0], None, None])                  # closed facility keeps its past
        again = extras.merge_quarters(out, prov, q)                                             # the next monthly release repeats the quarter
        self.assertEqual(len(again["periods"]), 3)
        self.assertEqual(base["data"]["000001"], [[50.0, 60, 3.5], [52.0, 60, 3.6]])            # the input is not altered
        early = extras.merge_quarters(out, prov, ["2025-07-01", "2025-09-30"])                  # an out-of-order quarter is slotted in by date
        self.assertEqual(early["periods"][0], ["2025-07-01", "2025-09-30"])
        self.assertEqual(early["data"]["000009"], [None, [10.0, 20, 3.0], None, None])
        self.assertEqual(extras.merge_quarters(base, prov, None)["periods"], base["periods"])   # no quarter reported: nothing added
        site = extras.quarters_for_site(out, ["000002", "000001", "999999"])
        self.assertEqual(site["r"], [[None, None, None], [50.0, 52.0, 55.5], [None, None, None]])
        self.assertEqual(site["b"][1], [60, 60, 62])
        self.assertEqual(extras.staffing_quarter([{"Measure Code": "OTHER"}]), None)

    def test_vbp_years(self):
        seed = {"2025": {"000001": 0.98, "000002": 0.99}, "2026": {"000001": 0.981}}
        saved = {"2026": {"000001": 0.985, "000002": 0.97}}
        cur = {"000001": {"multiplier": 0.99, "score": 40, "ranking": 5}, "000003": {"multiplier": None, "score": None, "ranking": None}}
        y = extras.merge_vbp_years(seed, saved, cur, 2027)
        self.assertEqual(y["2026"], {"000001": 0.985, "000002": 0.97})          # saved state wins over the seed
        self.assertEqual(y["2027"], {"000001": 0.99})                            # no multiplier, not stored
        self.assertEqual(extras.vbp_series(y, "000001"), [[2025, 0.98], [2026, 0.985], [2027, 0.99]])
        self.assertEqual(extras.vbp_series(y, "000002"), [[2025, 0.99], [2026, 0.97]])
        self.assertEqual(extras.vbp_series(y, "999999"), [])
        many = {str(k): {"000001": 1.0} for k in range(2010, 2030)}
        self.assertEqual(len(extras.merge_vbp_years(many, None, None, None)), extras.MAX_VBP_YEARS)

    def test_owner_index(self):
        rows = [{CCN: "000002", "Owner Name": "SMITH, A", "Owner Type": "Individual", "Ownership Percentage": "5%",
                 "Role played by Owner or Manager in Facility": "DIRECT", "Association Date": "since 02/14/2020"},
                {CCN: "000001", "Owner Name": "SMITH, A", "Owner Type": "Individual", "Ownership Percentage": "NOT APPLICABLE",
                 "Role played by Owner or Manager in Facility": "OFFICER"},
                {CCN: "000001", "Owner Name": "", "Owner Type": "", "Ownership Percentage": "",
                 "Role played by Owner or Manager in Facility": "Ownership Data Not Available"}]
        ix = extras.owner_index(rows, {"000001": 0, "000002": 1})
        self.assertEqual(ix["names"], ["SMITH, A"])
        self.assertEqual(ix["links"], [[[1, 0, "5%", "2020-02-14"], [0, 1, "", ""]]])
        self.assertEqual(ix["roles"], ["DIRECT", "OFFICER"])


class SharedPortfolios(unittest.TestCase):
    def _load(self, obj):
        import json, os, tempfile
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "portfolios.json")
            json.dump(obj, open(p, "w"))
            return extras.load_shared_portfolios(p)

    def test_valid_file(self):
        got = self._load([{"name": " Deal A 2026 ", "ccns": ["235357", "235357", "23539a"]}])
        self.assertEqual(got, [{"id": "deal-a-2026", "name": "Deal A 2026", "ccns": ["235357", "23539A"]}])
        self.assertEqual(extras.load_shared_portfolios("/nonexistent/portfolios.json"), [])

    def test_malformed_file_stops_the_refresh(self):
        for bad in ({"name": "x"}, [{"name": "", "ccns": ["235357"]}], [{"name": "x", "ccns": []}],
                    [{"name": "x", "ccns": ["35357"]}], [{"name": "x", "ccns": ["235357"]}, {"name": "X", "ccns": ["235357"]}]):
            with self.assertRaises(ValueError):
                self._load(bad)


class History(unittest.TestCase):
    def test_add_release_replaces_and_orders(self):
        h = history.empty()
        history.add_release(h, "2026-02-01", {"a": row()})
        history.add_release(h, "2026-01-01", {"a": row(overall=4)})
        history.add_release(h, "2026-02-01", {"a": row(overall=5)})
        self.assertEqual(history.dates(h), ["2026-01-01", "2026-02-01"])
        self.assertEqual(history.previous_date(h, "2026-02-01"), "2026-01-01")
        self.assertIsNone(history.previous_date(h, "2026-01-01"))
        self.assertEqual(history.series(h, "a")["overall"], [4, 5])
        self.assertEqual(history.series(h, "missing")["overall"], [None, None])

    def test_snapshot_counts_severity(self):
        p = {CCN: "1", "Overall Rating": "2", "Health Inspection Rating": "", "Staffing Rating": "4", "QM Rating": "4",
             "Special Focus Status": "SFF Candidate", "Abuse Icon": "Y", "Provider Changed Ownership in Last 12 Months": "N",
             "Total Weighted Health Survey Score": "44.000", "Number of Fines": "2", "Total Amount of Fines in Dollars": "650.00",
             "Number of Payment Denials": "", "Number of Certified Beds": "57"}
        p["Total nursing staff turnover"] = "41.8"
        mk = lambda code, cycle, tag: {CCN: "1", "Scope Severity Code": code, "Inspection Cycle": cycle,
                                       "Deficiency Prefix": "F", "Deficiency Tag Number": tag}
        defs = [mk("J", "1", "0600"), mk("K", "2", "0600"), mk("D", "1", "0880"), mk("D", "2", "0880"),
                mk("G", "3", "0689"), mk("G", "3", "0700"), mk("", "1", "0999")]
        p["Processing Date"] = "2026-10-01"
        pen = lambda date, kind, amt: {CCN: "1", "Penalty Date": date, "Penalty Type": kind, "Fine Amount": amt}
        pens = [pen("2026-03-01", "Fine", "1000"), pen("2025-10-01", "Fine", "500"), pen("2025-09-30", "Fine", "250"),
                pen("2023-11-30", "Fine", "198188"), pen("2023-11-30", "Payment Denial", "")]
        snap = history.snapshot([p], defs, pens)["1"]
        self.assertEqual((snap[F["fine1"]], snap[F["fine2"]], snap[F["fine3"]]), (1000.0, 750.0, 198188.0))
        self.assertEqual((snap[F["den1"]], snap[F["den2"]], snap[F["den3"]]), (0, 0, 1))
        self.assertEqual(snap[F["ij"]], 2)
        self.assertEqual(snap[F["harm"]], 2)
        self.assertEqual((snap[F["ij1"]], snap[F["ij2"]], snap[F["ij3"]]), (1, 1, 0))
        self.assertEqual((snap[F["harm1"]], snap[F["harm2"]], snap[F["harm3"]]), (0, 0, 2))
        self.assertEqual(snap[F["repeat_severe"]], 1)      # F0600 at J then K; F0880 repeats only at D
        self.assertEqual(snap[F["turnover"]], 41.8)
        self.assertEqual(snap[F["sff"]], 1)
        self.assertIsNone(snap[F["health"]])
        self.assertEqual(snap[F["denials"]], 0)


class Changes(unittest.TestCase):
    def test_diff(self):
        prev = {"a": row(), "b": row(overall=None), "gone": row()}
        cur = {"a": row(overall=2, sff=2, abuse=1, chow=1, ij=1, fines=1, fine_total=500, denials=1),
               "b": row(overall=4), "new": row()}
        got = {(c, k): (o, n) for c, k, o, n in changes.diff(prev, cur)}
        self.assertEqual(got[("a", "overall")], (3, 2))
        self.assertEqual(got[("a", "sff")], ("None", "SFF"))
        self.assertEqual(got[("a", "abuse")], (False, True))
        self.assertEqual(got[("a", "ij")], (0, 1))
        self.assertEqual(got[("a", "fines")], (0, 500))
        self.assertEqual(got[("b", "overall")], (None, 4))
        self.assertIn(("new", "added"), got)
        self.assertIn(("gone", "dropped"), got)
        self.assertIn(("a", "chow"), got)
        s = changes.summarize(changes.diff(prev, cur))
        self.assertEqual((s["up"], s["down"]), (0, 1))

    def test_old_history_layout_falls_back(self):
        import gzip, json, os, tempfile
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "h.json.gz")
            with gzip.open(path, "wt") as f:
                json.dump({"fields": ["overall"], "snapshots": {}}, f)
            self.assertIsNone(history.load(path))
            history.save(history.empty(), path)
            self.assertEqual(history.load(path)["fields"], history.FIELDS)

    def test_changes_use_events_when_on_hand(self):
        prev, cur = {"a": row(fines=2, denials=1, ij=2, harm=1)}, {"a": row(fines=2, denials=1, ij=2, harm=1)}    # every count is unchanged
        self.assertEqual(changes.diff(prev, cur), [])                                                # no event records: counts only
        none = {"new_fines": {}, "revised_fines": {}, "new_denials": {}, "revised_denials": {}}
        self.assertEqual(changes.diff(prev, cur, none, {}), [])
        pen = dict(none, new_fines={"a": [["2026-01-09", 23520.0]]}, revised_fines={"a": [["2026-05-14", 14380.0, 15000.0]]}, revised_denials={"a": [["2026-05-06", "2026-07-16", 12.0, 13.0]]})
        got = {c[1]: c[2:] for c in changes.diff(prev, cur, pen, {})}
        self.assertEqual(sorted(got), ["denial_rev", "fine_rev", "fines"])                           # a revised denial is not a new denial
        self.assertEqual((got["fine_rev"], got["denial_rev"]), ([14380.0, 15000.0], [12.0, 13.0]))
        cites = {"a": [["2026-09-30", "F0689", "J", None]]}
        self.assertEqual([c[1] for c in changes.diff(prev, cur, none, cites)], ["ij"])               # found although the count stayed at 2
        self.assertEqual([c[1] for c in changes.diff(prev, cur, none, {"a": [["2026-09-30", "F0684", "H", None]]})], ["harm"])
        self.assertEqual([c[1] for c in changes.diff({"a": row(ij=1)}, {"a": row(ij=3)}, none, {})], [])    # a higher count with no new record is not an event
        self.assertEqual([c[1] for c in changes.diff({"a": row(ij=3, harm=2)}, {"a": row(ij=1, harm=1)}, none, {"a": [["2026-09-30", "F0689", "K", None]]})], ["ij"])   # two aged out, one new

    def test_no_change_is_empty_and_decreases_are_not_events(self):
        self.assertEqual(changes.diff({"a": row()}, {"a": row()}), [])
        self.assertEqual(changes.diff({"a": row(ij=3, fines=2, denials=1, chow=1)}, {"a": row()}), [])


class Risk(unittest.TestCase):
    def test_clean_facility_scores_zero(self):
        self.assertEqual(risk.score(survey_pct=0.0, staffing=4, qm=4)[0], 0)
        self.assertEqual(risk.score()[0], 0)

    def test_older_citations_count_less(self):
        self.assertEqual(risk.score(ij_cycles=(1, 0, 0))[1]["ij"], 6)
        self.assertEqual(risk.score(ij_cycles=(0, 1, 0))[1]["ij"], 3)
        self.assertEqual(risk.score(ij_cycles=(0, 0, 1))[1]["ij"], 2)     # 1.5 rounds half up
        self.assertEqual(risk.score(ij_cycles=(0, 0, 2))[1]["ij"], 3)
        self.assertEqual(risk.score(ij_cycles=(9, 9, 9))[1]["ij"], 15)
        self.assertEqual(risk.score(harm_cycles=(1, 0, 0))[1]["harm"], 3)
        self.assertEqual(risk.score(harm_cycles=(0, 1, 0))[1]["harm"], 2)  # 1.5 rounds half up
        self.assertEqual(risk.score(harm_cycles=(0, 0, 1))[1]["harm"], 1)  # 0.75 rounds to 1
        self.assertEqual(risk.score(harm_cycles=(0, 0, 4))[1]["harm"], 3)
        self.assertEqual(risk.score(harm_cycles=(9, 9, 9))[1]["harm"], 7)

    def test_components_add_to_exactly_100(self):
        self.assertEqual(sum(c[3] for c in risk.COMPONENTS), 100)
        total, p = risk.score(survey_pct=1.0, ij_cycles=(5, 0, 0), harm_cycles=(5, 0, 0), repeat_severe=2, sff=2, abuse=True,
                              staffing=1, turnover=61, contract_share=0.21, zero_rn_days=3, denials_by_age=(1, 0, 0),
                              fines_by_age=(25000, 0, 0), qm=2, chow=True)
        self.assertEqual(p, {c[0]: c[3] for c in risk.COMPONENTS})   # every component reaches its stated maximum
        self.assertEqual(total, 100)

    def test_point_values(self):
        self.assertEqual(risk.score(sff=1)[1]["sff"], 10)
        self.assertEqual(risk.score(staffing=2)[1]["staffing"], 5)
        self.assertEqual(risk.score(fines_by_age=(24999, 0, 0))[1]["penalties"], 4)
        self.assertEqual(risk.score(denials_by_age=(1, 0, 0), fines_by_age=(198188, 0, 0))[1]["penalties"], 14)
        self.assertEqual(risk.score(survey_pct=0.5)[1]["survey"], 12)
        self.assertEqual(risk.score(survey_pct=12114 / 14647)[1]["survey"], 20)
        self.assertEqual(risk.score(survey_pct=None)[1]["survey"], 0)
        self.assertEqual(risk.score(turnover=60, contract_share=0.20, zero_rn_days=0, qm=3)[0], 0)
        # a single recent severe citation outweighs the repeat flag
        self.assertGreater(risk.score(harm_cycles=(1, 0, 0))[1]["harm"], risk.score(repeat_severe=1)[1]["repeat"])

    def test_special_focus_status_is_always_top_tier(self):
        self.assertEqual(risk.tier(28, sff=1), "Very High Risk")
        self.assertEqual(risk.tier(0, sff=2), "Very High Risk")
        self.assertEqual(risk.tier(28, sff=0), "Moderate Risk")
        self.assertTrue(risk.tier_set_by_status(28, sff=1))
        self.assertFalse(risk.tier_set_by_status(60, sff=1))     # already top tier on points
        self.assertFalse(risk.tier_set_by_status(28, sff=0))

    def test_penalties_count_less_as_they_age(self):
        pp = risk.penalty_points
        self.assertEqual([pp((0, 0, 0), d) for d in ((1, 0, 0), (0, 1, 0), (0, 0, 1), (0, 0, 0))], [6, 3, 2, 0])   # 1.5 rounds to 2
        self.assertEqual([pp(f, (0, 0, 0)) for f in ((25000, 0, 0), (0, 25000, 0), (0, 0, 25000))], [8, 4, 2])
        self.assertEqual([pp(f, (0, 0, 0)) for f in ((100, 0, 0), (0, 100, 0), (0, 0, 100))], [4, 2, 1])
        self.assertEqual(pp((0, 0, 198188), (0, 0, 1)), 4)            # an old large fine and denial
        self.assertEqual(pp((1000, 0, 198188), (0, 0, 0)), 4)         # a small recent fine outweighs an old large one
        self.assertEqual(pp((10000, 10000, 10000), (0, 0, 0)), 4)     # groups are not added together
        self.assertEqual(pp((30000, 0, 0), (5, 5, 5)), 14)            # the most recent denial sets the denial points

    def test_tiers(self):
        self.assertEqual([risk.tier(s) for s in (0, 14, 15, 29, 30, 44, 45, 100)],
                         ["Low Risk", "Low Risk", "Moderate Risk", "Moderate Risk", "Elevated Risk", "Elevated Risk",
                          "Very High Risk", "Very High Risk"])

    def test_every_component_is_documented(self):
        self.assertEqual({c[0] for c in risk.COMPONENTS}, set(risk.score()[1]))

    def test_percentiles_and_lower_share(self):
        self.assertEqual(risk.percentiles([0, 0, 10, 20]), {0: 0, 10: 50, 20: 75})
        self.assertEqual(risk.lower_share([5.0, 5.0, 9.0, 20.0]), {5.0: 0.0, 9.0: 0.5, 20.0: 0.75})

    def test_scoring_from_history_row(self):
        r = row(staffing=1, sff=1, ij1=1, harm2=1, repeat_severe=1, den1=1, fine1=500.0, chow=1, turnover=70.0, qm=1)
        total, p = risk.score_snapshot_row(r, 0.5)
        self.assertEqual(total, 12 + 10 + 10 + 10 + 6 + 2 + 2 + 4 + 1 + 2)
        self.assertEqual((p["contract"], p["rn"]), (0, 0))

    def test_backtest_runs_on_history(self):
        a = {str(i): row(weighted=float(i), staffing=1 if i % 2 else 4) for i in range(200)}
        b = {k: row(ij=1 if int(k) >= 150 else 0) for k in a}
        bt = risk.backtest({"2025-10-01": a, "2026-10-01": b}, "2025-10-01", "2026-10-01")
        self.assertEqual(bt["facilities"], 200)
        self.assertEqual(len(bt["rows"]), 4)
        self.assertGreater(bt["rows"][3][2], bt["rows"][0][2])
        self.assertIsNone(risk.backtest({"a": {"1": row()}, "b": {"1": row()}}, "a", "b"))


class SupplementaryChecks(unittest.TestCase):
    def test_missing_supplementary_sources_warn_but_do_not_block(self):
        r = [validate.check_pbj([], None, None, None), validate.check_vbp([], None, None)]
        self.assertEqual([x["status"] for x in r], ["warn", "warn"])
        self.assertTrue(validate.passed(r))

    def test_history_gate(self):
        snap = {"a": row()}
        self.assertEqual(validate.check_history_seed(snap, {"a": row()})["status"], "pass")
        self.assertEqual(validate.check_history_seed(snap, {"a": row(overall=1)})["status"], "fail")
        self.assertEqual(validate.check_history_seed(snap, None)["status"], "pass")


class Notify(unittest.TestCase):
    CH = {"from": "2026-09-01", "to": "2026-10-01", "summary": {"up": 2, "down": 1, "ij": 1, "sff": 0},
          "items": [["000001", "overall", 3, 2], ["000001", "ij", 0, 2], ["000002", "overall", 2, 3], ["000009", "fines", 0, 650.0]]}
    FAC = {"000001": ("ALPHA <CARE>", "MOBILE", "AL"), "000002": ("BETA", "TROY", "NY")}

    def test_watchlist_parsing_restores_leading_zeros(self):
        self.assertEqual(notify.parse_watchlist("1, 000002\n01A193 junk 1"), ["000001", "000002", "01A193"])
        self.assertEqual(notify.parse_watchlist(""), [])

    def test_email_reports_only_tracked_facilities(self):
        subject, html_body, text = notify.compose(self.CH, self.FAC, ["000001", "000003"], "https://x.test/Misc/")
        self.assertIn("1 of 2 tracked facilities changed", subject)
        self.assertIn("10/1/2026", subject)
        self.assertIn("ALPHA &lt;CARE&gt;", html_body)            # names are escaped
        self.assertNotIn("BETA", html_body)                       # untracked facility is not listed
        self.assertIn("Overall rating: 3 stars to 2 stars", text)
        self.assertIn("New immediate jeopardy citation. On file in the last 3 cycles: 2 (prior release: 0)", text)
        self.assertIn("Not in the current CMS release: 000003", text)
        self.assertIn("https://x.test/Misc/#/changes", text)

    def test_email_without_watchlist_is_national_only(self):
        subject, html_body, text = notify.compose(self.CH, self.FAC, [], "https://x.test/Misc")
        self.assertNotIn("tracked", subject)
        self.assertNotIn("ALPHA", html_body)
        self.assertIn("Overall rating upgrades: 2", text)

    def test_describe(self):
        self.assertEqual(notify.describe("overall", None, 1), "Overall rating: published at 1 star (not rated in the prior release, so not a downgrade)")
        self.assertEqual(notify.describe("fines", 0, 12500.0), "New fine. Fine total: $0 to $12,500")
        self.assertEqual(notify.describe("abuse", False, True), "Abuse icon added")

    def test_not_configured_sends_nothing(self):
        import os, tempfile, json
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(os.path.join(d, "data"))
            json.dump(self.CH, open(os.path.join(d, "data", "changes.json"), "w"))
            json.dump([["000001", "ALPHA", "MOBILE", "AL"]], open(os.path.join(d, "data", "index.json"), "w"))
            saved = {k: os.environ.pop(k, None) for k in ("ALERT_TO", "RESEND_API_KEY", "SMTP_HOST")}
            try:
                self.assertEqual(notify.main(["--site", d, "--site-url", "https://x.test"]), 0)
            finally:
                for k, v in saved.items():
                    if v is not None:
                        os.environ[k] = v

class AuditRegression(unittest.TestCase):
    """Cases taken from CMS's October and November 2026 releases, named in the second independent review."""

    def test_denial_and_fine_revisions_are_not_new_penalties(self):
        # Optalis of Whitehall (235206): denial starting 04/04/2026 went from 63 to 62 days.
        # Birchwood (245200): denial starting 07/16/2026 went from 14 to 12 days, and the fine
        # dated 05/06/2026 went from $90,790 to $89,750 under the same Fine ID.
        P = "Payment Denial"
        def row(ccn, kind, date, fid="", amount="", start="", days=""):
            return {CCN: ccn, "Penalty Type": kind, "Penalty Date": date, "Fine ID": fid, "Fine Amount": amount,
                    "Payment Denial Start Date": start, "Payment Denial Length in Days": days}
        october = extras.penalty_events([row("235206", P, "2026-03-05", start="2026-04-04", days="63"),
                                         row("245200", P, "2026-05-06", start="2026-07-16", days="14"),
                                         row("245200", "Fine", "2026-05-06", fid="F1", amount="90790")])
        november = extras.penalty_events([row("235206", P, "2026-03-05", start="2026-04-04", days="62"),
                                          row("235206", "Fine", "2026-03-05", fid="F2", amount="277300"),
                                          row("245200", P, "2026-05-06", start="2026-07-16", days="12"),
                                          row("245200", "Fine", "2026-05-06", fid="F1", amount="89750")])
        d = extras.penalty_details(october, november)
        self.assertEqual(d["new_denials"], {})
        self.assertEqual(d["revised_denials"], {"235206": [["2026-03-05", "2026-04-04", 63, 62]], "245200": [["2026-05-06", "2026-07-16", 14, 12]]})
        self.assertEqual(d["new_fines"], {"235206": [["2026-03-05", 277300]]})
        self.assertEqual(d["revised_fines"], {"245200": [["2026-05-06", 90790, 89750]]})

    def test_fines_without_a_fine_id_are_matched_by_date_and_blanks_do_not_crash(self):
        # CMS added the Fine ID in June 2026. Burns Nursing Home (015009): the fine dated 03/02/2023
        # was $23,989 in the September 2025 release and $5,000 in October 2025. A blank amount
        # beside a number stopped the October 2025 replay before this was fixed.
        def fine(date, amount, fid=""):
            return {CCN: "015009", "Penalty Type": "Fine", "Penalty Date": date, "Fine ID": fid, "Fine Amount": amount}
        sep = extras.penalty_events([fine("2023-03-02", "23989"), fine("2024-01-01", "100"), fine("2024-01-01", "100")])
        octo = extras.penalty_events([fine("2023-03-02", "5000"), fine("2024-01-01", "100"), fine("2024-01-01", "100"),
                                      fine("2025-02-02", "700"), fine("2025-02-02", "")])
        d = extras.penalty_details(sep, octo)
        self.assertEqual(d["revised_fines"], {"015009": [["2023-03-02", 23989, 5000]]})
        self.assertEqual(d["new_fines"], {"015009": [["2025-02-02", 700], ["2025-02-02", None]]})
        # The first release with Fine IDs: fines already on file are not all reported as new
        june = extras.penalty_events([fine("2023-03-02", "5000", "A1"), fine("2024-01-01", "100", "A2"), fine("2024-01-01", "100", "A3"),
                                      fine("2025-02-02", "700", "A4"), fine("2025-02-02", "", "A5"), fine("2026-05-01", "900", "A6")])
        d = extras.penalty_details(octo, june)
        self.assertEqual(d["new_fines"], {"015009": [["2026-05-01", 900]]})
        self.assertEqual(d["revised_fines"], {})

    def test_new_citation_is_found_when_an_older_one_leaves_the_window(self):
        # The count stays at one, so a count comparison reports nothing; the event comparison finds it.
        def cite(date, tag, sev):
            return {CCN: "000001", "Survey Date": date, "Deficiency Prefix": "F", "Deficiency Tag Number": tag, "Scope Severity Code": sev}
        before = extras.citation_events([cite("2023-01-10", "0689", "J")])
        now = extras.citation_events([cite("2026-08-02", "0600", "K")])
        self.assertEqual(extras.citation_details(before, now), {"000001": [["2026-08-02", "F0600", "K", None]]})
        # A citation raised from actual harm to immediate jeopardy is a new immediate jeopardy
        up = extras.citation_events([cite("2023-01-10", "0689", "J"), cite("2026-08-02", "0600", "K")])
        was = extras.citation_events([cite("2023-01-10", "0689", "J"), cite("2026-08-02", "0600", "G")])
        self.assertEqual(extras.citation_details(was, up), {"000001": [["2026-08-02", "F0600", "K", "G"]]})

    def test_email_does_not_call_a_newly_published_rating_a_downgrade(self):
        from pipeline import notify
        text = notify.describe("overall", None, 1)   # Eaton Creek 445262, Waterview Heights 335082
        self.assertIn("published at 1 star", text)
        self.assertIn("not a downgrade", text)
        self.assertEqual(notify.describe("overall", 3, 1), "Overall rating: 3 stars to 1 star")
        self.assertIn("revised", notify.describe("denial_rev", 63, 62))
        self.assertIn("New payment denial", notify.describe("denials", 1, 1))


class OwnershipMatching(unittest.TestCase):
    """CMS files some change of ownership transactions under a longer enrollment identifier.
    Records are the ones in CMS's September 2026 change of ownership file, November 2026 Provider
    Information, Ownership and Enrollments files."""

    PROV = [  # CCN, legal name, address, city, state, ZIP
        ("475020", "BERLIN OPERATIONS LLC", "98 HOSPITALITY DRIVE", "BARRE", "VT", "05641"),
        ("475014", "300 PEARL STREET OPCO LLC", "300 PEARL STREET", "BURLINGTON", "VT", "05401"),
        ("475025", "105 CHESTER ROAD OPCO LLC", "105 CHESTER ROAD", "SPRINGFIELD", "VT", "05156"),
        ("475019", "1248 HOSPITAL DRIVE OPCO LLC", "1248 HOSPITAL DRIVE", "SAINT JOHNSBURY", "VT", "05819"),
        ("395166", "AVENTURA AT PEMBROOKE LLC", "1130 WEST CHESTER PIKE", "WEST CHESTER", "PA", "19380"),
        ("245244", "PREMIER HEALTHCARE MANAGEMENT OF LONG PRAIRIE LLC", "20 9TH STREET SE", "LONG PRAIRIE", "MN", "56347"),
        ("505463", "EVERETT POST ACUTE, LLC", "2520 MADISON", "EVERETT", "WA", "98203"),
        ("025025", "CENTENNIAL SNF HEALTHCARE LLC", "9100 CENTENNIAL DRIVE", "ANCHORAGE", "AK", "99504"),
        ("015009", "BURNS NURSING HOME, INC.", "701 MONROE STREET NW", "RUSSELLVILLE", "AL", "35653"),
        ("475030", "BERLIN OPERATIONS LLC", "1 OTHER ROAD", "MONTPELIER", "VT", "05602"),   # same legal name, another facility
    ]
    CHOW = [  # identifier in CMS's file, effective date, buyer, seller, enrollment ID
        ("475020B", "12/18/2024", "BERLIN OPERATIONS LLC", "98 HOSPITALITY DRIVE OPERATIONS LLC", "E1"),
        ("475014B", "12/18/2024", "300 PEARL STREET OPCO LLC", "300 PEARL STREET OPERATIONS LLC", "E2"),
        ("475025B", "12/18/2024", "105 CHESTER ROAD OPCO LLC", "105 CHESTER ROAD OPERATIONS LLC", "E3"),
        ("475019B", "12/18/2024", "1248 HOSPITAL DRIVE OPCO LLC", "1248 HOSPITAL DRIVE OPERATIONS LLC", "E4"),
        ("395166B", "12/01/2018", "AVENTURA AT PEMBROOKE LLC", "SELLER A", "E5"),
        ("245244A", "11/16/2022", "PREMIER HEALTHCARE MANAGEMENT OF LONG PRAIRIE LLC", "SELLER B", "E-OLD"),
        ("505463A", "05/01/2024", "EVERETT POST ACUTE, LLC", "SUNRISE VIEW CONVALESCENT CENTER LLC", "E7"),
        ("025025A", "08/01/2024", "CENTENNIAL SNF HEALTHCARE LLC", "CARE CENTER (ANCHORAGE) INC.", "E8"),
        ("015009", "03/01/2020", "BURNS NURSING HOME, INC.", "SELLER C", "E9"),
        ("155857", "04/01/2025", "REHAB MANAGEMENT GROUP LLC", "PULASKI MEMORIAL HOSPITAL", "E10"),
    ]
    ENROLL = [  # enrollment ID, identifier as enrolled, address, city, state, ZIP
        ("E1", "475020B", "98 HOSPITALITY DR", "BARRE", "VT", "056415360"),
        ("E2", "475014B", "300 PEARL ST", "BURLINGTON", "VT", "054018531"),
        ("E3", "475025B", "105 CHESTER RD", "SPRINGFIELD", "VT", "051562106"),
        ("E4", "475019B", "1248 HOSPITAL DR", "ST JOHNSBURY", "VT", "058199248"),
        ("E5", "395166B", "1130 W CHESTER PIKE", "WEST CHESTER", "PA", "193825005"),
        ("E6", "245244A", "20 9TH ST SE", "LONG PRAIRIE", "MN", "563471404"),
        ("E7", "505463A", "2520 MADISON ST", "EVERETT", "WA", "982034868"),
        ("E8", "025025A", "9100 CENTENNIAL CIR", "ANCHORAGE", "AK", "995041480"),
    ]
    DATES = {"475020": "12/18/2024", "475014": "12/18/2024", "475025": "12/18/2024", "475019": "12/18/2024", "395166": "12/01/2018",
             "245244": "11/16/2022", "505463": "05/01/2024", "025025": "08/01/2024", "475030": "12/18/2024"}

    def setUp(self):
        self.providers = [{CCN: c, "Legal Business Name": n, "Provider Address": a, "City/Town": ci, "State": st, "ZIP Code": z}
                          for c, n, a, ci, st, z in self.PROV]
        self.ownership = [{CCN: c, "Association Date": "since " + d} for c, d in self.DATES.items()]
        self.official = extras.read_chow([{"CCN - BUYER": c, "EFFECTIVE DATE": d, "ORGANIZATION NAME - BUYER": b, "ORGANIZATION NAME - SELLER": s,
                                           "CHOW TYPE TEXT": "CHANGE OF OWNERSHIP", "ENROLLMENT ID - BUYER": e, "ENROLLMENT STATE - BUYER": "IN" if c == "155857" else ""}
                                          for c, d, b, s, e in self.CHOW])
        self.enroll = extras.read_enrollments([{"ENROLLMENT ID": e, "CCN": c, "ADDRESS LINE 1": a, "CITY": ci, "STATE": st, "ZIP CODE": z}
                                               for e, c, a, ci, st, z in self.ENROLL])

    def link(self, enroll="given", saved=None, providers=None):
        return extras.link_chow(self.official, providers or self.providers, self.ownership, self.enroll if enroll == "given" else enroll, saved, "2026-11-01")

    def test_vermont_transactions_join_their_facilities_once(self):
        out, links, counts = self.link()
        for ccn, filed in (("475020", "475020B"), ("475014", "475014B"), ("475025", "475025B"), ("475019", "475019B")):
            self.assertEqual(len(out[ccn]), 1)
            self.assertEqual(out[ccn][0][0], "2024-12-18")
            self.assertEqual(out[ccn][0][8], filed)                       # the identifier in CMS's file is kept
            self.assertEqual(out[ccn][0][9], "exact legal name and enrollment address and ownership date")
            self.assertNotIn(filed, out)                                  # moved, not copied
        self.assertEqual(out["475020"][0][1:3], ["BERLIN OPERATIONS LLC", "98 HOSPITALITY DRIVE OPERATIONS LLC"])
        # every transaction is still there exactly once, and the tiers add up to the file
        self.assertEqual(sum(len(v) for v in out.values()), len(self.CHOW))
        self.assertEqual(counts["exact"] + counts["supported"] + counts["possible"] + counts["unmatched"], len(self.CHOW))
        self.assertEqual((counts["exact"], counts["supported"], counts["possible"], counts["unmatched"]), (1, 8, 0, 1))
        # the other facility with the same legal name and the same ownership date gets nothing
        self.assertNotIn("475030", out)

    def test_address_exceptions_need_the_ownership_date_and_say_what_differs(self):
        out, _, _ = self.link()
        self.assertIn("the ZIP code on the enrollment differs", out["395166"][0][9])       # 19382 on the enrollment, 19380 at CMS
        self.assertIn("the street type on the enrollment differs", out["505463"][0][9])    # MADISON ST against MADISON
        self.assertIn("the street type on the enrollment differs", out["025025"][0][9])    # CENTENNIAL CIR against CENTENNIAL DRIVE
        # Long Prairie: the 2022 enrollment has left the file; the current enrollment under 245244A has the address
        self.assertEqual(out["245244"][0][9], "exact legal name and enrollment address and ownership date")
        # without the matching ownership date, a partial address is not enough
        own = [r for r in self.ownership if r[CCN] != "395166"]
        out2, _, c2 = extras.link_chow(self.official, self.providers, own, self.enroll, None, "2026-11-01")
        self.assertNotIn("395166", out2)
        self.assertEqual(out2["395166B"][0][8], "395166")                 # kept as a possible match with its candidate
        self.assertEqual(c2["possible"], 1)

    def test_legal_name_and_date_alone_is_only_a_possible_match(self):
        out, links, counts = self.link(enroll=None)
        self.assertEqual((counts["supported"], counts["possible"], counts["unmatched"]), (0, 8, 1))
        self.assertNotIn("475020", out)
        self.assertEqual(out["475020B"][0][8:], ["475020", "", "exact legal name, ownership date, no enrollment address on hand"])
        self.assertEqual(links, {})

    def test_supported_matches_are_kept_when_the_enrollments_file_is_missing(self):
        _, links, _ = self.link()
        out, kept, counts = self.link(enroll=None, saved=links)
        self.assertEqual((counts["supported"], counts["kept_from_cache"], counts["possible"]), (8, 8, 0))
        self.assertIn("as validated in the release of 2026-11-01", out["475020"][0][9])
        self.assertEqual(kept, links)
        # but not when something now contradicts the saved match: the enrollment shows a different address
        moved = extras.read_enrollments([{"ENROLLMENT ID": "E1", "CCN": "475020B", "ADDRESS LINE 1": "5 ELSEWHERE AVE", "CITY": "BARRE", "STATE": "VT", "ZIP CODE": "05641"}])
        out, kept, counts = self.link(enroll=moved, saved=links)
        self.assertNotIn("475020", out)
        self.assertEqual(kept["475020B|2024-12-18"]["contradicted"], "2026-11-01")
        self.assertIn("enrollment address differs", out["475020B"][0][10])
        # or the facility's CCN is no longer in CMS's list: then it is simply unmatched
        gone = [p for p in self.providers if p[CCN] != "475014"]
        out, _, counts = self.link(enroll=None, saved=links, providers=gone)
        self.assertEqual(len(out["475014B"][0]), 8)

    def test_more_than_one_address_difference_is_only_a_possible_match(self):
        # Legal name, base identifier and ownership date all agree; only the enrollment address varies.
        prov = [{CCN: "495001", "Legal Business Name": "ALPHA OPCO LLC", "Provider Address": "12 MAIN ST", "City/Town": "ALPHA", "State": "VA", "ZIP Code": "11111"}]
        own = [{CCN: "495001", "Association Date": "since 06/01/2024"}]
        off = {"495001A": [["2024-06-01", "ALPHA OPCO LLC", "SELLER", "Change of ownership", "", "", "E1", "VA"]]}
        def tier(address, city, zip_code):
            enr = extras.read_enrollments([{"ENROLLMENT ID": "E1", "CCN": "495001A", "ADDRESS LINE 1": address, "CITY": city, "STATE": "VA", "ZIP CODE": zip_code}])
            out, links, c = extras.link_chow(off, prov, own, enr, None, "2026-11-01")
            return "supported" if c["supported"] else "possible", out
        self.assertEqual(tier("12 MAIN ST", "ALPHA", "11111")[0], "supported")
        self.assertEqual(tier("99 BROADWAY", "ALPHA", "11111")[0], "possible")
        self.assertEqual(tier("12 MAIN ST", "ALPHA", "22222")[0], "supported")          # one difference: ZIP
        self.assertEqual(tier("12 MAIN ST", "BETA", "11111")[0], "supported")           # one difference: city
        self.assertEqual(tier("12 MAIN RD", "ALPHA", "11111")[0], "supported")          # one difference: street type
        t, out = tier("12 MAIN ST", "BETA", "22222")                                     # city and ZIP
        self.assertEqual(t, "possible")
        self.assertIn("enrollment address agrees except the city and ZIP code", out["495001A"][0][10])
        self.assertEqual(tier("12 MAIN RD", "BETA", "22222")[0], "possible")            # street type, city and ZIP
        self.assertEqual(tier("12 MAIN RD", "ALPHA", "22222")[0], "possible")           # street type and ZIP

    def enrollment_for_berlin(self, address, city, zip_code):
        rows = [{"ENROLLMENT ID": i, "CCN": c, "ADDRESS LINE 1": a, "CITY": ci, "STATE": st, "ZIP CODE": z} for i, c, a, ci, st, z in self.ENROLL if i != "E1"]
        rows.append({"ENROLLMENT ID": "E1", "CCN": "475020B", "ADDRESS LINE 1": address, "CITY": city, "STATE": "VT", "ZIP CODE": zip_code})
        return extras.read_enrollments(rows)

    def test_a_saved_match_is_not_kept_when_two_or_more_address_parts_now_differ(self):
        _, links, _ = self.link()
        tag = "475020B|2024-12-18"
        cases = {"city and ZIP": ("98 HOSPITALITY DR", "MONTPELIER", "05602"),
                 "street type and ZIP": ("98 HOSPITALITY RD", "BARRE", "05602"),
                 "street type and city": ("98 HOSPITALITY RD", "MONTPELIER", "05641"),
                 "street type, city and ZIP": ("98 HOSPITALITY RD", "MONTPELIER", "05602")}
        for name, (a, ci, z) in cases.items():
            out, kept, counts = self.link(enroll=self.enrollment_for_berlin(a, ci, z), saved=links)
            self.assertNotIn("475020", out, name)                                  # not in the facility's history
            self.assertEqual(out["475020B"][0][8], "475020", name)                 # a possible match with its candidate
            self.assertIn("enrollment address agrees except the", out["475020B"][0][10], name)
            self.assertEqual((counts["supported"], counts["possible"], counts["kept_from_cache"]), (7, 1, 0), name)
            self.assertEqual(kept[tag]["contradicted"], "2026-11-01", name)
        # one difference with the legal name since changed: the saved match stands (a fresh match would need the legal name)
        renamed = [dict(p, **{"Legal Business Name": "NEW OPERATOR OF BERLIN LLC"}) if p[CCN] == "475020" else p for p in self.providers]
        out, kept, counts = self.link(enroll=self.enrollment_for_berlin("98 HOSPITALITY DR", "BARRE", "05602"), saved=links, providers=renamed)
        self.assertIn("as validated in the release of 2026-11-01", out["475020"][0][9])
        self.assertNotIn("contradicted", kept[tag])

    def test_a_contradicted_saved_match_does_not_return_in_a_later_enrollment_outage(self):
        seed = self.link()[1]                                                       # the copy kept in the repository
        tag = "475020B|2024-12-18"
        # Release 1: CMS's enrollment now shows another city and ZIP. The match is set aside.
        _, state, _ = self.link(enroll=self.enrollment_for_berlin("98 HOSPITALITY DR", "MONTPELIER", "05602"), saved=seed)
        self.assertEqual(state[tag]["contradicted"], "2026-11-01")
        # Release 2: no enrollment address on hand. Saved matches are loaded as the pipeline does:
        # the repository copy first, then the site's own state on top.
        def saved_for_next(state):
            s = dict(seed); s.update({k: v for k, v in state.items() if "buyer" in v}); return s
        for missing in (None, extras.read_enrollments([])):                        # file unavailable, or the enrollment has left it
            out, state2, counts = self.link(enroll=missing, saved=saved_for_next(state))
            self.assertNotIn("475020", out)
            self.assertEqual((counts["supported"], counts["kept_from_cache"], counts["possible"]), (7, 7, 1))   # the other seven are kept
            self.assertIn("was set aside in the release of 2026-11-01", out["475020B"][0][10])
            self.assertEqual(state2[tag]["contradicted"], "2026-11-01")
        # Release 3, still no enrollment address, and the transaction is absent from CMS's file: it stays set aside
        del self.official["475020B"]
        _, state3, _ = self.link(enroll=None, saved=saved_for_next(state2))
        self.assertEqual(state3[tag]["contradicted"], "2026-11-01")
        # Release 4: the transaction is back and the Enrollments file again shows the facility's address. A fresh validation restores it.
        self.setUp()
        out, state4, counts = self.link(saved=saved_for_next(state3))
        self.assertEqual(out["475020"][0][9], "exact legal name and enrollment address and ownership date")
        self.assertNotIn("contradicted", state4[tag])
        self.assertEqual((counts["supported"], counts["kept_from_cache"]), (8, 0))

    def test_an_incomplete_enrollment_address_is_judged_on_the_parts_it_has(self):
        seed = self.link()[1]
        tag = "475020B|2024-12-18"
        def saved_for_next(state):
            x = dict(seed); x.update({k: v for k, v in state.items() if "buyer" in v}); return x
        contradicting = {"blank street, another city and ZIP": ("", "MONTPELIER", "VT", "05602"),
                         "street with no house number, another city and ZIP": ("HOSPITALITY DR", "MONTPELIER", "VT", "05602"),
                         "blank street, another city, state and ZIP": ("", "CONCORD", "NH", "03301"),
                         "blank street, another state only": ("", "BARRE", "NH", "05641")}
        for name, (a, ci, st, z) in contradicting.items():
            rows = [{"ENROLLMENT ID": i, "CCN": c, "ADDRESS LINE 1": ad, "CITY": cy, "STATE": s_, "ZIP CODE": zp} for i, c, ad, cy, s_, zp in self.ENROLL if i != "E1"]
            rows.append({"ENROLLMENT ID": "E1", "CCN": "475020B", "ADDRESS LINE 1": a, "CITY": ci, "STATE": st, "ZIP CODE": z})
            out, state, counts = self.link(enroll=extras.read_enrollments(rows), saved=seed)
            self.assertNotIn("475020", out, name)
            self.assertEqual((counts["supported"], counts["possible"]), (7, 1), name)
            self.assertEqual(state[tag]["contradicted"], "2026-11-01", name)          # set aside ...
            out, _, counts = self.link(enroll=None, saved=saved_for_next(state))     # ... and stays set aside in a later outage
            self.assertNotIn("475020", out, name)
            self.assertIn("was set aside in the release of 2026-11-01", out["475020B"][0][10], name)
        self.assertIn("enrollment address has no house number or street and the city and ZIP code differ", self.link(
            enroll=self.enrollment_for_berlin("", "MONTPELIER", "05602"), saved=seed)[0]["475020B"][0][10])
        # nothing contradicts the saved match: a blank address, or an incomplete one with a single difference
        for name, (a, ci, z) in {"blank address": ("", "", ""), "blank street, same city and ZIP": ("", "BARRE", "05641"),
                                 "no house number, ZIP only differs": ("HOSPITALITY DR", "BARRE", "05602")}.items():
            out, state, counts = self.link(enroll=self.enrollment_for_berlin(a, ci, z), saved=seed)
            self.assertIn("as validated in the release of 2026-11-01", out["475020"][0][9], name)
            self.assertNotIn("contradicted", state[tag], name)
            # but an incomplete address never creates a new match
            out, _, counts = self.link(enroll=self.enrollment_for_berlin(a, ci, z))
            self.assertNotIn("475020", out, name)

    def test_a_saved_match_is_dropped_when_cms_revises_the_transaction(self):
        _, links, _ = self.link()
        saved = links["475020B|2024-12-18"]
        self.assertEqual((saved["identifier"], saved["effective"], saved["buyer"], saved["seller"], saved["enrollment_id"]),
                         ("475020B", "2024-12-18", "BERLIN OPERATIONS LLC", "98 HOSPITALITY DRIVE OPERATIONS LLC", "E1"))
        self.assertEqual(saved["enrollment_address"], "98 HOSPITALITY DR, BARRE, VT, 056415360")
        # CMS changes the buyer on the same identifier and date; the Enrollments file is not on hand
        self.official["475020B"][0][1] = "A COMPLETELY DIFFERENT BUYER LLC"
        out, kept, counts = self.link(enroll=None, saved=links)
        self.assertNotIn("475020", out)
        self.assertEqual(kept["475020B|2024-12-18"]["contradicted"], "2026-11-01")
        self.assertIn("CMS has revised the buyer since this was matched in the release of 2026-11-01", out["475020B"][0][10])
        self.assertEqual(counts["kept_from_cache"], 7)
        # the same with the Enrollments file on hand: still not supported, because the buyer is not the legal name
        out, kept, _ = self.link(saved=links)
        self.assertNotIn("475020", out)
        # a different buyer enrollment on the transaction also needs revalidation
        self.official["475020B"][0][1] = "BERLIN OPERATIONS LLC"
        self.official["475020B"][0][6] = "E-NEW"
        out, kept, _ = self.link(enroll=None, saved=links)
        self.assertNotIn("475020", out)
        # a match saved before the transaction's identity was stored cannot be vouched for
        self.official["475020B"][0][6] = "E1"
        old = {k: {"ccn": v["ccn"], "basis": v["basis"], "validated": v["validated"]} for k, v in links.items()}
        out, kept, counts = self.link(enroll=None, saved=old)
        self.assertEqual(counts["kept_from_cache"], 0)

    def test_a_saved_match_survives_a_later_change_of_the_facility_legal_name(self):
        _, links, _ = self.link()
        renamed = [dict(p, **{"Legal Business Name": "NEW OPERATOR OF BERLIN LLC"}) if p[CCN] == "475020" else p for p in self.providers]
        for enroll in ("given", None):                                   # with and without the Enrollments file
            out, kept, counts = self.link(enroll=enroll, saved=links, providers=renamed)
            self.assertEqual(out["475020"][0][1], "BERLIN OPERATIONS LLC")
            self.assertIn("as validated in the release of 2026-11-01", out["475020"][0][9])
            self.assertIn("475020B|2024-12-18", kept)

    def test_a_suffix_is_never_simply_removed(self):
        # Right identifier pattern and a current base CCN, but another company at another address
        self.official["475030C"] = [["2023-01-01", "SOMEONE ELSE LLC", "SELLER", "Change of ownership", "", "", "E99", "VT"]]
        self.enroll["by_id"]["E99"] = ["475030C", "77 DIFFERENT ST", "RUTLAND", "VT", "05701"]
        out, _, _ = self.link()
        self.assertNotIn("475030", out)
        # A six-character identifier that is not in the release stays as it is, with the buyer's enrollment state
        self.assertEqual(out["155857"][0][7], "IN")
        t = extras.transactions_for_site(out, {p[CCN]: i for i, p in enumerate(self.providers)}, "2026-11-01")
        self.assertEqual(len(t["rows"]) + len(t["former"]), len(self.CHOW) + 1)
        self.assertEqual([r for r in t["former"] if r[0] == "155857"][0][6], "IN")
        self.assertEqual([r for r in t["former"] if r[0] == "475030C"][0][7], "475030")   # shown as a possible match
        self.assertEqual([r[5] for r in t["rows"] if r[0] == 0], ["475020B"])

    def test_address_comparison(self):
        A = extras.address_parts
        self.assertEqual(extras.compare_addresses(A("850 PAPER MILL RD", "GLENSIDE", "PA", "190387833"), A("850 PAPERMILL ROAD", "GLENSIDE", "PA", "19038")), ("full", []))
        self.assertEqual(extras.compare_addresses(A("98 Hospitality Dr.", "Barre", "VT", "05641"), A("98 HOSPITALITY DRIVE", "BARRE", "VT", "05641-5360")), ("full", []))
        self.assertEqual(extras.compare_addresses(A("98 HOSPITALITY DR", "BARRE", "VT", "05641"), A("99 HOSPITALITY DR", "BARRE", "VT", "05641"))[0], "different")
        self.assertEqual(extras.compare_addresses(A("98 HOSPITALITY DR", "BARRE", "VT", "05641"), A("98 MAIN ST", "BARRE", "VT", "05641"))[0], "different")
        # no house number or no street: cannot confirm a match, but what is there is still compared
        self.assertEqual(extras.compare_addresses(A("PO BOX 12", "BARRE", "VT", "05641"), A("98 MAIN ST", "BARRE", "VT", "05641")), ("incomplete", []))
        self.assertEqual(extras.compare_addresses(A("", "MONTPELIER", "VT", "05602"), A("98 MAIN ST", "BARRE", "VT", "05641")), ("incomplete", ["city", "ZIP code"]))
        self.assertEqual(extras.compare_addresses(A("HOSPITALITY DR", "BARRE", "NH", "05641"), A("98 HOSPITALITY DR", "BARRE", "VT", "05641"))[0], "different")
        self.assertEqual(extras.compare_addresses(A("", "", "", ""), A("98 MAIN ST", "BARRE", "VT", "05641")), (None, []))


if __name__ == "__main__":
    unittest.main()
