import json
import unittest
from pathlib import Path

from tools.catalog import build_catalog

ROOT = Path(__file__).resolve().parent.parent
LOC = json.loads((ROOT / "data/src/locations.json").read_text(encoding="utf-8"))
CAT = build_catalog(LOC)


def category(cat):
    return next(c for c in CAT["categories"] if c["id"] == cat)


def items(cat):
    return [i for i in CAT["items"] if i["cat"] == cat]


class Catalog(unittest.TestCase):
    def test_counts(self):
        for cat, n in {"hoop": 100, "stunt": 130, "bridge": 202, "knife": 40, "basejump": 25,
                       "underwater": 33, "bank": 22, "payday": 7, "smash": 35, "drone": 42,
                       "race": 40, "racechallenge": 15, "pool": 7, "minigolf": 3, "range": 14,
                       "magazine": 34, "arcade": 2, "kenton": 41}.items():
            with self.subTest(cat):
                self.assertEqual(len(items(cat)), n)

    def test_sets(self):
        self.assertEqual([category(c)["known"] for c in ("card", "kenton", "playlist")], [18, 7, 2])

    def test_meditation(self):
        self.assertEqual(len(items("meditation")), 10)
        self.assertEqual(sum(len(i["ticks"]) for i in items("meditation")), 18)

    def test_first_meditation_has_a_later_replacement(self):
        first = next(i for i in items("meditation") if i["ticks"] == ["Lucia"])
        self.assertEqual([a["early"] for a in first["alts"]], [True, False])

    def test_every_magazine_has_a_copy_after_chapter_1(self):
        for i in items("magazine"):
            with self.subTest(i["name"]):
                self.assertTrue(any(not a["early"] for a in i["alts"]))

    def test_standard_and_misspelled_cards_are_one_item(self):
        corkers = [i["name"].lower() for i in items("card") if i["set"] == "Los Santos Corkers"]
        self.assertEqual(len([n for n in corkers if "woo ch" in n]), 1)
        self.assertEqual(len([n for n in corkers if "ayala" in n]), 1)

    def test_ids_unique_and_stable(self):
        ids = [i["id"] for i in CAT["items"]]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual(CAT["items"], build_catalog(list(reversed(LOC)))["items"])

    def test_mismatch_has_note(self):
        for c in CAT["categories"]:
            if c["total"] and c["known"] != c["total"]:
                with self.subTest(c["id"]):
                    self.assertTrue(c["note"])


if __name__ == "__main__":
    unittest.main()
