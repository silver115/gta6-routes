"""Work out the Quick and Full route for every category. Run: python -m tools.routes"""
import json
import random
import sys
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from tools.roads import Roads

ROOT = Path(__file__).resolve().parent.parent
LAST = "Ascent Meditation"  # appears only after every other meditation, so it can't be in a Quick route
EPS = 1e-9


def length(loop, m):
    return sum(m[a][b] for a, b in zip(loop, loop[1:] + loop[:1]))


def nearest_neighbour(m, groups, first=0):
    left = set(range(len(groups))) - {first}
    loop = [groups[first][0]]
    while left:
        cost, p, g = min((m[loop[-1]][p], p, g) for g in left for p in groups[g])
        loop.append(p)
        left.remove(g)
    return loop


def improve(loop, m, copies):
    """2-opt, moving runs of up to 3 stops, and swapping copies, until nothing saves time."""
    n, better = len(loop), True
    while better and n > 2:
        better = False
        for i in range(n - 1):
            a, b = loop[i], loop[i + 1]
            for j in range(i + 2, n if i else n - 1):
                c, d = loop[j], loop[(j + 1) % n]
                if m[a][c] + m[b][d] < m[a][b] + m[c][d] - EPS:
                    loop[i + 1:j + 1] = loop[i + 1:j + 1][::-1]
                    b, better = loop[i + 1], True
        for size in (1, 2, 3):
            if n < size + 3:
                break
            for i in range(n):
                turn = loop[i:] + loop[:i]
                run, rest = turn[:size], turn[size:]
                gain = m[rest[-1]][run[0]] + m[run[-1]][rest[0]] - m[rest[-1]][rest[0]]
                if gain <= EPS:
                    continue
                cost, k, flip = min(min((m[p][run[0]] + m[run[-1]][q] - m[p][q], k, False),
                                        (m[p][run[-1]] + m[run[0]][q] - m[p][q], k, True))
                                    for k, (p, q) in enumerate(zip(rest, rest[1:]), 1))
                if cost < gain - EPS:
                    loop[:] = rest[:k] + (run[::-1] if flip else run) + rest[k:]
                    better = True
        for i, p in enumerate(loop):
            before, after = loop[i - 1], loop[(i + 1) % n]
            best = min(copies[p], key=lambda q: m[before][q] + m[q][after])
            if m[before][best] + m[best][after] < m[before][p] + m[p][after] - EPS:
                loop[i], better = best, True
    return loop


def solve(m, groups):
    """Loop through one point of each group. Repeatedly shakes up the best loop and keeps improvements."""
    copies = {p: g for g in groups for p in g}
    best = improve(nearest_neighbour(m, groups), m, copies)
    n, rng = len(best), random.Random(6)
    if n < 8:
        return best
    for _ in range(min(300, 30000 // n)):
        i, j, k = sorted(rng.sample(range(1, n), 3))
        trial = improve(best[:i] + best[j:k] + best[i:j] + best[k:], m, copies)
        if length(trial, m) < length(best, m) - EPS:
            best = trial
    return best


def trim(loops, matrices, key, weight, target, by_set=False):
    """Drop the stops (or sets) that cost the most time, across all loops, while the target is still met."""
    loops = [list(loop) for loop in loops]
    while True:
        keys = {}
        for r, loop in enumerate(loops):
            for p in loop:
                keys.setdefault(key(r, p), []).append((r, p))
        worth = {k: 1 if by_set else sum(weight(r, p) for r, p in v) for k, v in keys.items()}
        have = sum(worth.values())
        options = []
        for k, members in keys.items():
            if have - worth[k] < target:
                continue
            saving = 0
            for r in {r for r, _ in members}:
                gone = {p for q, p in members if q == r}
                if len(gone) == 1:
                    n, i = len(loops[r]), loops[r].index(*gone)
                    a, p, b = loops[r][i - 1], loops[r][i], loops[r][(i + 1) % n]
                    saving += matrices[r][a][p] + matrices[r][p][b] - matrices[r][a][b]
                else:
                    saving += length(loops[r], matrices[r]) - length([p for p in loops[r] if p not in gone], matrices[r])
            options.append((saving / worth[k], k))
        if not options:
            return loops
        for r, p in keys[max(options)[1]]:
            loops[r].remove(p)


class Category:
    """The points of one category: one per usable copy of each item."""

    def __init__(self, info, items, roads):
        self.info, self.roads, self.points, self.groups = info, roads, [], []
        for item in items:
            usable = [a for a in item["alts"] if not a["early"]] or item["alts"]
            group = []
            for alt in usable:
                group.append(len(self.points))
                self.points.append({"item": item, "alt": item["alts"].index(alt), "at": (alt["x"], alt["y"])})
            self.groups.append(group)
        self.m = roads.matrix([p["at"] for p in self.points], info["mode"])

    def resolve(self, keep):
        ids = {self.points[p]["item"]["id"] for p in keep}
        return [g for g in self.groups if self.points[g[0]]["item"]["id"] in ids]

    def route(self, groups):
        loop = solve(self.m, groups)
        # Start after the longest leg, so a player who begins at stop 1 never has to drive it
        worst = max(range(len(loop)), key=lambda i: (self.points[loop[i - 1]]["item"]["name"] == LAST,
                                                     self.m[loop[i - 1]][loop[i]]))
        loop = loop[worst:] + loop[:worst]
        legs = [self.roads.leg(self.points[a]["at"], self.points[b]["at"], self.info["mode"])
                for a, b in zip(loop, loop[1:] + loop[:1])]
        return loop, {"minutes": round(length(loop, self.m), 1),
                      "baseline": round(length(nearest_neighbour(self.m, groups), self.m), 1),
                      "stops": [{"item": self.points[p]["item"]["id"], "alt": self.points[p]["alt"]} for p in loop],
                      "legs": legs}


def work(infos, catalog, features):
    """Build the routes for categories that share one target."""
    roads = Roads(features)
    cats = [Category(c, [i for i in catalog["items"] if i["cat"] == c["id"]], roads) for c in infos]
    full = [c.route(c.groups) for c in cats]
    quick = [None] * len(cats)
    if infos[0]["target"]:
        def item(r, p):
            return cats[r].points[p]["item"]
        by_set = infos[0]["unit"] == "set"
        loops = [[p for p in loop if item(r, p)["name"] != LAST] for r, (loop, _) in enumerate(full)]
        if infos[0]["id"] == "card":
            # A set with few known cards is probably missing some, so finishing it is less certain
            size = Counter(i["set"] for i in catalog["items"] if i["cat"] == "card")
            best = {s for s, _ in size.most_common(infos[0]["target"])}
            loops = [[p for p in loops[0] if item(0, p)["set"] in best]]
        kept = trim(loops, [c.m for c in cats],
                    lambda r, p: item(r, p)["set"] if by_set else (r, p),
                    lambda r, p: len(item(r, p)["ticks"]), infos[0]["target"], by_set)
        quick = [c.route(c.resolve(k))[1] if k else None for c, k in zip(cats, kept)]
    return [(c["id"], q, f) for c, q, (_, f) in zip(infos, quick, full)]


def main():
    catalog = json.loads((ROOT / "site/data/catalog.json").read_text(encoding="utf-8"))
    features = json.loads((ROOT / "data/src/roads.json").read_text(encoding="utf-8"))["features"]
    pools = {}
    for c in catalog["categories"]:
        pools.setdefault(c["pool"], []).append(c)
    out = ROOT / "site/data/routes"
    out.mkdir(exist_ok=True)
    size = 0
    with ProcessPoolExecutor(6) as pool:
        for job in [pool.submit(work, infos, catalog, features) for infos in pools.values()]:
            for cat, quick, full in job.result():
                text = json.dumps({"quick": quick, "full": full}, separators=(",", ":"))
                (out / f"{cat}.json").write_text(text, encoding="utf-8")
                size += len(text)
                print(f"{cat:14}", " | ".join(
                    f"{n} {len(r['stops']):3} stops {r['minutes']:6} min (nearest-first {r['baseline']})"
                    for n, r in (("quick", quick), ("full", full)) if r), flush=True)
    print(f"total {size / 1e6:.1f} MB")


if __name__ == "__main__":
    sys.exit(main())
