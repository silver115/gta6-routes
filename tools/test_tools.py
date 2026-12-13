import json
import math
import unittest
from pathlib import Path

from tools.catalog import build_catalog
from tools.roads import Roads
from tools.routes import length, solve, trim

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

    def test_categories_whose_ticks_may_not_count_are_marked(self):
        self.assertEqual({c["id"] for c in CAT["categories"] if c["doubt"]}, {"card", "waink", "racechallenge", "gang"})


def line(kind, *points):
    return {"properties": {"kind": kind}, "geometry": {"type": "LineString", "coordinates": list(points)}}


class RoadNetwork(unittest.TestCase):
    R = Roads([line("highway", [0, 0], [10, 0]), line("street", [10.1, 0], [10.1, 10]),
               line("street", [10.6, 10], [20, 10]), line("street", [5, -5], [5, 5])])

    def dashes(self, a, b):
        return [s["d"] for s in self.R.leg(a, b, "road")["segs"]]

    def test_small_gap_is_joined_solid(self):
        self.assertEqual(set(self.dashes((0, 0), (10.1, 10))), {0})

    def test_wide_gap_is_joined_dashed(self):
        self.assertEqual(self.dashes((0, 0), (20, 10)), [0, 1, 0])

    def test_crossing_lines_are_not_joined(self):  # one may be a bridge
        self.assertIn(1, self.dashes((0, 0), (5, 5)))

    def test_far_stop_is_dashed(self):
        self.assertEqual(self.dashes((0, 0), (0, 50))[-1], 1)

    def test_neighbours_go_straight_there(self):
        leg = self.R.leg((2, 3), (3, 3), "road")
        self.assertEqual(leg["segs"], [{"d": 1, "p": [[2, 3], [3, 3]]}])

    def test_air_is_one_straight_line(self):
        self.assertEqual(self.R.leg((0, 0), (30, 40), "air")["segs"], [{"d": 1, "p": [[0, 0], [30, 40]]}])

    def test_leg_starts_and_ends_at_the_stops(self):
        segs = self.R.leg((2, 3), (12, 8), "road")["segs"]
        self.assertEqual((segs[0]["p"][0], segs[-1]["p"][-1]), ([2, 3], [12, 8]))
        for a, b in zip(segs, segs[1:]):
            self.assertEqual(a["p"][-1], b["p"][0])

    def test_drive_time(self):  # 10 units of highway at 45 m/s, 32 m per unit
        self.assertAlmostEqual(self.R.leg((0, 0), (10, 0), "road")["min"], 320 / 45 / 60, places=3)

    def test_matrix_matches_leg(self):
        points = [(0, 0), (10.1, 10), (0, 50), (3, 0), (2, 3)]
        m = self.R.matrix(points, "road")
        for i, a in enumerate(points):
            for j, b in enumerate(points):
                self.assertAlmostEqual(m[i][j], self.R.leg(a, b, "road")["min"], places=3)
                self.assertAlmostEqual(m[i][j], m[j][i], places=6)


def dist(points):
    return [[math.dist(a, b) for b in points] for a in points]


class Solver(unittest.TestCase):
    def test_square_is_optimal(self):
        m = dist([(0, 0), (1, 1), (1, 0), (0, 1)])
        self.assertAlmostEqual(length(solve(m, [[0], [1], [2], [3]]), m), 4.0)

    def test_circle_is_optimal(self):
        points = [(math.cos(k * 2.4), math.sin(k * 2.4)) for k in range(40)]
        m = dist(points)
        ring = sorted(range(40), key=lambda k: math.atan2(points[k][1], points[k][0]))
        self.assertAlmostEqual(length(solve(m, [[k] for k in range(40)]), m), length(ring, m))

    def test_picks_nearer_alternative(self):
        self.assertEqual(sorted(solve(dist([(0, 0), (1, 0), (0, 1), (50, 50)]), [[0], [1], [2, 3]])), [0, 1, 2])

    def test_trim_drops_the_expensive_stop(self):
        m = dist([(0, 0), (1, 0), (0, 1), (50, 50)])
        self.assertEqual(sorted(trim([[0, 1, 2, 3]], [m], lambda r, i: i, lambda r, i: 1, 3)[0]), [0, 1, 2])

    def test_trim_drops_whole_sets(self):
        m = dist([(0, 0), (1, 0), (50, 50), (0, 1), (60, 60), (1, 1)])
        sets = [0, 0, 1, 2, 1, 2]
        self.assertEqual(sorted(trim([list(range(6))], [m], lambda r, i: sets[i], lambda r, i: 1, 2, by_set=True)[0]),
                         [0, 1, 3, 5])

    def test_trim_works_across_routes(self):
        near, far = dist([(0, 0), (1, 0), (0, 1)]), dist([(0, 0), (90, 0), (0, 90)])
        kept = trim([[0, 1, 2], [0, 1, 2]], [near, far], lambda r, i: (r, i), lambda r, i: 1, 4)
        self.assertEqual([len(k) for k in kept], [3, 1])

    def test_trim_never_goes_below_target(self):  # two ticks per stop, odd target
        m = dist([(0, 0), (1, 0), (0, 1)])
        self.assertEqual(len(trim([[0, 1, 2]], [m], lambda r, i: i, lambda r, i: 2, 3)[0]), 2)

    def test_one_and_two_stops(self):
        self.assertEqual(solve([[0]], [[0]]), [0])
        self.assertEqual(sorted(solve([[0, 1], [1, 0]], [[0], [1]])), [0, 1])


class BuiltRoutes(unittest.TestCase):
    def test_built_routes(self):
        by_id = {i["id"]: i for i in CAT["items"]}
        stunts = 0
        for c in CAT["categories"]:
            routes = json.loads((ROOT / f"site/data/routes/{c['id']}.json").read_text(encoding="utf-8"))
            for which, route in routes.items():
                if route is None:
                    self.assertEqual(c["group"], "extra")
                    continue
                with self.subTest(c["id"], route=which):
                    ids = [s["item"] for s in route["stops"]]
                    self.assertEqual(len(ids), len(set(ids)))
                    self.assertEqual(len(route["legs"]), len(ids))
                    self.assertLessEqual(route["minutes"], route["baseline"] + 0.1)
                    for s in route["stops"]:
                        alts = by_id[s["item"]]["alts"]
                        self.assertTrue(not alts[s["alt"]]["early"] or all(a["early"] for a in alts))
                    for here, there, leg in zip(route["stops"], route["stops"][1:] + route["stops"][:1], route["legs"]):
                        for stop, point in ((here, leg["segs"][0]["p"][0]), (there, leg["segs"][-1]["p"][-1])):
                            alt = by_id[stop["item"]]["alts"][stop["alt"]]
                            self.assertLess(math.dist((alt["x"], alt["y"]), point), 0.02)
                    if which == "full":
                        self.assertEqual(set(ids), {i["id"] for i in items(c["id"])})
                    elif c["pool"] == "stunts":
                        stunts += len(ids)
                    elif c["unit"] == "set":
                        got = {by_id[i]["set"] for i in ids}
                        self.assertEqual(len(got), min(c["target"], c["known"]))
                        self.assertEqual(set(ids), {i["id"] for i in items(c["id"]) if i["set"] in got})
                    else:
                        self.assertGreaterEqual(sum(len(by_id[i]["ticks"]) for i in ids), min(c["target"], c["known"]))
        self.assertEqual(stunts, 300)

    def test_quick_cards_use_the_best_covered_sets(self):
        size = {}
        for i in items("card"):
            size[i["set"]] = size.get(i["set"], 0) + 1
        quick = json.loads((ROOT / "site/data/routes/card.json").read_text(encoding="utf-8"))["quick"]
        by_id = {i["id"]: i for i in CAT["items"]}
        used = {by_id[s["item"]]["set"] for s in quick["stops"]}
        self.assertGreaterEqual(min(size[s] for s in used), max(size[s] for s in size if s not in used))

    def test_ascent_meditation_comes_last(self):
        full = json.loads((ROOT / "site/data/routes/meditation.json").read_text(encoding="utf-8"))["full"]
        self.assertEqual(next(i["name"] for i in CAT["items"] if i["id"] == full["stops"][-1]["item"]), "Ascent Meditation")


if __name__ == "__main__":
    unittest.main()
