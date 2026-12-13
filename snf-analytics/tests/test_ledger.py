import copy
import unittest

from pipeline import ledger
from pipeline.sources import CCN


def pen(fines=None, denials=None):
    return {"f": fines or {}, "d": denials or {}}


def prov(ccn, chain_id="", chain_name=""):
    return {CCN: ccn, "Chain ID": chain_id, "Chain Name": chain_name}


class Ledger(unittest.TestCase):
    def add(self, led, date, cites=None, pens=None, providers=None):
        return ledger.add_release(led, date, None, None, None, providers or [prov("1")], cites or {}, pens or {})

    def test_citation_first_last_and_severity_revision(self):
        led = ledger.empty()
        self.add(led, "2026-01-01", cites={"1": {"2025-12-01|F689": "G"}})
        self.add(led, "2026-02-01", cites={"1": {"2025-12-01|F689": "J"}})
        e = led["cites"]["1"]["2025-12-01|F689"]
        self.assertEqual(e[0], "2026-01-01")
        self.assertEqual(e[1], "2026-02-01")
        self.assertEqual(e[2], [["2026-01-01", "G"], ["2026-02-01", "J"]])

    def test_citation_that_leaves_and_returns_starts_a_new_entry(self):
        led = ledger.empty()
        self.add(led, "2026-01-01", cites={"1": {"k|F600": "G"}})
        self.add(led, "2026-02-01")
        self.add(led, "2026-03-01", cites={"1": {"k|F600": "G"}})
        self.assertEqual(led["cites"]["1"]["k|F600"][0], "2026-03-01")

    def test_citation_that_returns_keeps_the_earlier_appearance(self):
        led = ledger.empty()
        self.add(led, "2025-06-01", cites={"1": {"2023-10-17|F0755": "J"}})
        self.add(led, "2025-07-01", cites={"1": {"2023-10-17|F0755": "J"}})
        self.add(led, "2025-10-01")
        self.add(led, "2026-02-01", cites={"1": {"2023-10-17|F0755": "J"}})
        book = led["cites"]["1"]
        self.assertEqual(book["2023-10-17|F0755"][0], "2026-02-01")
        self.assertEqual(book["2023-10-17|F0755@2025-06-01"][:2], ["2025-06-01", "2025-07-01"])
        site = ledger.for_site(led, {d: {} for d in ("2025-06-01", "2025-07-01", "2025-10-01", "2026-02-01")}, "2026-02-01")
        self.assertEqual([r[:4] for r in site["cites"]["1"]], [["2023-10-17", "F0755", 0, 1], ["2023-10-17", "F0755", 3, 3]])

    def test_truncate_then_re_add_equals_a_straight_build(self):
        steps = [("2025-06-01", {"1": {"k|F1": "G"}}, {"1": pen(denials={"p|s": 30})}),
                 ("2025-07-01", {}, {}),
                 ("2025-09-01", {"1": {"k|F1": "G"}}, {"1": pen(denials={"p|s": 30})}),
                 ("2025-10-01", {"1": {"k|F1": "J"}}, {"1": pen(denials={"p|s": 45})})]
        straight = ledger.empty()
        for d, c, p in steps:
            self.add(straight, d, cites=c, pens=p)
        for cut in range(len(steps)):
            led = copy.deepcopy(straight)
            ledger.truncate(led, steps[cut][0])
            for d, c, p in steps[cut:]:
                self.add(led, d, cites=c, pens=p)
            self.assertEqual(led, straight, "re-added from " + steps[cut][0])

    def test_fine_revision_by_fine_id_is_one_entry(self):
        led = ledger.empty()
        self.add(led, "2026-06-01", pens={"1": pen({"id:100": ("2026-05-01", 30240.0)})})
        self.add(led, "2026-07-01", pens={"1": pen({"id:100": ("2026-05-01", 19656.0)})})
        book = led["fines"]["1"]
        self.assertEqual(len(book), 1)
        e = list(book.values())[0]
        self.assertEqual(e[4], [["2026-06-01", 30240.0], ["2026-07-01", 19656.0]])

    def test_fine_without_id_is_matched_by_penalty_date(self):
        led = ledger.empty()
        self.add(led, "2026-01-01", pens={"1": pen({"date:2025-11-01#1": ("2025-11-01", 5000.0)})})
        self.add(led, "2026-02-01", pens={"1": pen({"id:7": ("2025-11-01", 5000.0)})})
        self.assertEqual(len(led["fines"]["1"]), 1)

    def test_truncate_restores_the_key_a_fine_had_before_cms_added_its_fine_id(self):
        led = ledger.empty()
        self.add(led, "2026-05-01", pens={"1": pen({"date:2025-09-01:182969": ("2025-09-01", 182969.0)})})
        self.add(led, "2026-06-01", pens={"1": pen({"38063": ("2025-09-01", 182969.0)})})
        e = list(led["fines"]["1"].values())[0]
        self.assertEqual(e[3], "38063")
        ledger.truncate(led, "2026-06-01")
        self.assertEqual(e[3], "date:2025-09-01:182969")
        self.add(led, "2026-06-01", pens={"1": pen({"38063": ("2025-09-01", 182969.0)})})
        self.assertEqual(len(led["fines"]["1"]), 1)
        site = ledger.for_site(led, {"2026-05-01": {}}, "2026-05-01")
        self.assertEqual(site["fines"]["1"][0][1], "")
        site = ledger.for_site(led, {"2026-05-01": {}, "2026-06-01": {}}, "2026-06-01")
        self.assertEqual(site["fines"]["1"][0][1], "38063")
        self.assertEqual(site["fines"]["1"][0][5], [[0, ""], [1, "38063"]])

    def test_new_fine_after_old_one_aged_out(self):
        led = ledger.empty()
        self.add(led, "2026-01-01", pens={"1": pen({"id:1": ("2023-01-01", 10000.0)})})
        self.add(led, "2026-02-01", pens={"1": pen({"id:2": ("2026-01-15", 10000.0)})})
        book = led["fines"]["1"]
        self.assertEqual(len(book), 2)
        old = [e for e in book.values() if e[3] == "id:1"][0]
        self.assertEqual(old[1], "2026-01-01")

    def test_truncate_removes_later_releases_and_revisions(self):
        led = ledger.empty()
        self.add(led, "2026-01-01", cites={"1": {"a|F1": "G"}}, pens={"1": pen({"id:1": ("2025-12-01", 100.0)})})
        self.add(led, "2026-02-01", cites={"1": {"a|F1": "J", "b|F2": "G"}}, pens={"1": pen({"id:1": ("2025-12-01", 200.0)})},
                 providers=[prov("1", "9", "NEW CHAIN")])
        ledger.truncate(led, "2026-02-01")
        self.assertEqual([r[0] for r in led["releases"]], ["2026-01-01"])
        self.assertEqual(led["cites"]["1"], {"a|F1": ["2026-01-01", "2026-01-01", [["2026-01-01", "G"]]]})
        self.assertEqual(list(led["fines"]["1"].values())[0][4], [["2026-01-01", 100.0]])
        self.assertEqual(led["aff"]["1"], [["2026-01-01", "", ""]])

    def test_re_adding_a_release_is_idempotent(self):
        led = ledger.empty()
        self.add(led, "2026-01-01", cites={"1": {"a|F1": "G"}}, pens={"1": pen({"id:1": ("2025-12-01", 100.0)})})
        self.add(led, "2026-02-01", cites={"1": {"a|F1": "G"}}, pens={"1": pen({"id:1": ("2025-12-01", 100.0)})})
        once = copy.deepcopy(led)
        self.add(led, "2026-02-01", cites={"1": {"a|F1": "G"}}, pens={"1": pen({"id:1": ("2025-12-01", 100.0)})})
        self.assertEqual(led, once)

    def test_chain_rows_only_when_chain_changes(self):
        led = ledger.empty()
        self.add(led, "2026-01-01", providers=[prov("1", "5", "A")])
        self.add(led, "2026-02-01", providers=[prov("1", "5", "A")])
        self.add(led, "2026-03-01", providers=[prov("1", "6", "B")])
        self.assertEqual(led["aff"]["1"], [["2026-01-01", "5", "A"], ["2026-03-01", "6", "B"]])

    def test_chow_credited_to_earliest_version_even_out_of_order(self):
        led = ledger.empty()
        deal = {"0001": [("2026-03-01", "BUYER LLC")]}
        ledger.add_chow_version(led, "2026-06-01", "2026-06-01", "2026-06-20", deal)
        ledger.add_chow_version(led, "2026-03-01", "2026-03-01", "2026-03-25", deal)
        self.assertEqual([v[0] for v in led["chow_versions"]], ["2026-03-01", "2026-06-01"])
        self.assertEqual(list(led["chow"].values()), [0])
        before = copy.deepcopy(led)
        ledger.add_chow_version(led, "2026-06-01", "2026-06-01", "2026-06-20", deal)
        self.assertEqual(led, before)


if __name__ == "__main__":
    unittest.main()
