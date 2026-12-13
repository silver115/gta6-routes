"""Join the traced road lines into one network and find travel times and paths on it."""
import heapq
import math
from collections import defaultdict

UNIT = 32  # game units (treated as metres) per map unit
# Guessed average speeds in metres per second
SPEED = {"highway": 45, "main": 30, "street": 20, "minor": 15, "offroad": 8, "boat": 20, "air": 60}
SOLID_GAP, MAX_GAP = 0.25, 0.5  # gaps in the traced roads, in map units
NEAR_ROAD = 4    # farther than this is off the road network
WALK = 2         # stops this close are reached directly
CELL = 2


def minutes(a, b, speed):
    return math.dist(a, b) * UNIT / SPEED[speed] / 60


def project(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    size = dx * dx + dy * dy
    t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / size)) if size else 0
    q = (a[0] + dx * t, a[1] + dy * t)
    return math.dist(p, q), t, q


class Grid:
    """Finds the nearest line pieces to a point."""

    def __init__(self, pieces):
        self.cells = defaultdict(list)
        for key, a, b in pieces:
            for x in range(int(min(a[0], b[0]) // CELL), int(max(a[0], b[0]) // CELL) + 1):
                for y in range(int(min(a[1], b[1]) // CELL), int(max(a[1], b[1]) // CELL) + 1):
                    self.cells[x, y].append((key, a, b))

    def ring(self, p, r):
        x, y = int(p[0] // CELL), int(p[1] // CELL)
        for i in range(x - r, x + r + 1):
            for j in ((y - r, y + r) if abs(i - x) < r and r else range(y - r, y + r + 1)):
                yield from self.cells.get((i, j), ())

    def within(self, p, reach):
        for r in range(math.ceil(reach / CELL) + 1):
            for key, a, b in self.ring(p, r):
                d, t, q = project(p, a, b)
                if d <= reach + 1e-6:
                    yield d, t, q, key

    def nearest(self, p):
        best, r = None, 0
        while best is None or best[0] > (r - 1) * CELL:
            for key, a, b in self.ring(p, r):
                hit = (*project(p, a, b), key)
                if best is None or hit[0] < best[0]:
                    best = hit
            r += 1
        return best


def simplify(points, tolerance=0.1):
    keep, stack = {0, len(points) - 1}, [(0, len(points) - 1)]
    while stack:
        i, j = stack.pop()
        far = max(range(i + 1, j), key=lambda k: project(points[k], points[i], points[j])[0], default=None)
        if far and project(points[far], points[i], points[j])[0] > tolerance:
            keep.add(far)
            stack += [(i, far), (far, j)]
    return [points[k] for k in sorted(keep)]


class Roads:
    def __init__(self, features):
        lines = []
        for f in features:
            g = f["geometry"]
            for c in [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]:
                lines.append((f["properties"]["kind"], [tuple(p[:2]) for p in c]))
        self._contract(self._largest(self._join(lines)))

    def _join(self, lines):
        """Link line ends to nearby lines. Lines that only cross stay apart, since one may be a bridge."""
        grid = Grid(((i, k), a, b) for i, (_, pts) in enumerate(lines) for k, (a, b) in enumerate(zip(pts, pts[1:])))
        splits, joins = defaultdict(list), []
        for i, (_, pts) in enumerate(lines):
            for end in (0, len(pts) - 1):
                hits = {}
                for d, t, q, (j, k) in grid.within(pts[end], MAX_GAP):
                    if j != i and (j not in hits or d < hits[j][0]):
                        hits[j] = (d, t, q, k)
                close = {j: h for j, h in hits.items() if h[0] <= SOLID_GAP}
                if not close and hits:
                    j = min(hits, key=lambda j: hits[j][0])
                    close = {j: hits[j]}
                for j, (d, t, q, k) in close.items():
                    splits[j].append((k, t, q, len(joins)))
                    joins.append((i, end, d))

        self.at, self.graph = [], defaultdict(list)
        vertex, split_node = {}, {}
        for i, (kind, pts) in enumerate(lines):
            mine = sorted([(k, 0, p, None) for k, p in enumerate(pts)] + splits[i], key=lambda m: m[:2])
            last = None
            for k, _, p, join in mine:
                node = len(self.at)
                self.at.append(p)
                if join is None:
                    vertex[i, k] = node
                else:
                    split_node[join] = node
                if last is not None:
                    self._link(last, node, kind, 0)
                last = node
        for n, (i, end, d) in enumerate(joins):
            self._link(vertex[i, end], split_node[n], "street", int(d > SOLID_GAP))
        return self.graph

    def _link(self, a, b, kind, dashed):
        cost = minutes(self.at[a], self.at[b], kind)
        self.graph[a].append((b, cost, dashed))
        self.graph[b].append((a, cost, dashed))

    def _largest(self, graph):
        seen, best, best_size, total = set(), [], -1, 0
        for start in list(graph):
            if start in seen:
                continue
            seen.add(start)
            part, stack, size = [], [start], 0
            while stack:
                a = stack.pop()
                part.append(a)
                for b, _, _ in graph[a]:
                    size += math.dist(self.at[a], self.at[b])
                    if b not in seen:
                        seen.add(b)
                        stack.append(b)
            total += size
            if size > best_size:
                best, best_size = part, size
        self.share = best_size / total
        return best

    def _contract(self, nodes):
        """Turn runs of plain points into single edges, so searches visit junctions only."""
        stops = [n for n in nodes if len(self.graph[n]) != 2] or nodes[:1]
        is_stop, self.edges, self.adj, used = set(stops), [], defaultdict(list), set()
        for s in stops:
            for first in self.graph[s]:
                if (s, first[0]) in used:
                    continue
                path, times, dashes, prev, step = [s], [0], [], s, first
                while True:
                    n, cost, dashed = step
                    path.append(n)
                    times.append(times[-1] + cost)
                    dashes.append(dashed)
                    if n in is_stop:
                        break
                    a, b = self.graph[n]
                    prev, step = n, b if a[0] == prev else a
                used.add((n, prev))
                used.add((s, first[0]))
                e = len(self.edges)
                self.edges.append(([self.at[p] for p in path], times, dashes, s, n))
                self.adj[s].append((n, times[-1], e))
                self.adj[n].append((s, times[-1], e))
        self.grid = Grid(((e, k), a, b) for e, (pts, *_) in enumerate(self.edges)
                         for k, (a, b) in enumerate(zip(pts, pts[1:])))

    def snap(self, p):
        d, t, q, (e, k) = self.grid.nearest(p)
        times = self.edges[e][1]
        return {"d": d, "q": q, "e": e, "k": k, "time": times[k] + t * (times[k + 1] - times[k])}

    def _search(self, s):
        pts, times, _, a, b = self.edges[s["e"]]
        best, back, heap = {}, {}, []
        for node, cost in ((a, s["time"]), (b, times[-1] - s["time"])):
            heapq.heappush(heap, (cost, node, -1, -1))
        while heap:
            cost, node, prev, e = heapq.heappop(heap)
            if node in best:
                continue
            best[node], back[node] = cost, (prev, e)
            for n, c, e in self.adj[node]:
                if n not in best:
                    heapq.heappush(heap, (cost + c, n, node, e))
        return best, back

    def _between(self, a, b, sa, sb, best):
        """Cheapest way between two stops as (minutes, how)."""
        _, times, _, start, end = self.edges[sb["e"]]
        ways = [(best[start] + sb["time"], "start"), (best[end] + times[-1] - sb["time"], "end")]
        if sa["e"] == sb["e"]:
            ways.append((abs(sa["time"] - sb["time"]), "same"))
        cost, how = min(ways)
        cost += minutes(a, sa["q"], "offroad") + minutes(b, sb["q"], "offroad")
        if max(sa["d"], sb["d"]) > NEAR_ROAD or math.dist(a, b) <= WALK:
            cost, how = min((cost, how), (minutes(a, b, "offroad"), "direct"))
        return cost, how

    def matrix(self, points, mode):
        if mode != "road":
            return [[minutes(a, b, mode) for b in points] for a in points]
        snaps = [self.snap(p) for p in points]
        out = []
        for i, a in enumerate(points):
            best, _ = self._search(snaps[i])
            out.append([self._between(a, b, snaps[i], snaps[j], best)[0] for j, b in enumerate(points)])
        # The two directions can differ in the last decimals
        return [[(out[i][j] + out[j][i]) / 2 for j in range(len(points))] for i in range(len(points))]

    def _piece(self, e, frm, to):
        """Points and dash flags along edge e between two snaps, or its ends when None."""
        pts, times, dashes, *_ = self.edges[e]
        k1, q1 = (frm["k"], frm["q"]) if frm else (-1, None)
        k2, q2 = (to["k"], to["q"]) if to else (len(pts), None)
        out = [(q1, dashes[k1])] if frm else []
        out += [(pts[k], dashes[min(k, len(dashes) - 1)]) for k in range(k1 + 1, min(k2 + 1, len(pts)))]
        return out + ([(q2, 0)] if to else [])

    def leg(self, a, b, mode):
        direct = [{"d": 1, "p": [list(a), list(b)]}]
        if mode != "road":
            return {"min": round(minutes(a, b, mode), 4), "segs": direct}
        sa, sb = self.snap(a), self.snap(b)
        best, back = self._search(sa)
        cost, how = self._between(a, b, sa, sb, best)
        if how == "direct":
            return {"min": round(cost, 4), "segs": direct}

        # Each step is (point, dashed) with the flag describing the line to the next point
        steps = []

        def add(piece, reverse):
            if reverse:
                pts = [p for p, _ in piece][::-1]
                flags = [d for _, d in piece[:-1]][::-1] + [0]
                piece = list(zip(pts, flags))
            if steps:
                steps.pop()
            steps.extend(piece)

        if how == "same":
            first, last = sorted((sa, sb), key=lambda s: s["time"])
            add(self._piece(sa["e"], first, last), first is sb)
        else:
            edge = self.edges[sb["e"]]
            node = edge[3] if how == "start" else edge[4]
            chain = []
            while back[node][0] >= 0:
                prev, e = back[node]
                chain.append((prev, e))
                node = prev
            # node is now an end of the first edge; pick the end that was really used
            first = self.edges[sa["e"]]
            at_start = node == first[3] and (node != first[4] or sa["time"] <= first[1][-1] - sa["time"])
            add(self._piece(sa["e"], None, sa) if at_start else self._piece(sa["e"], sa, None), at_start)
            for prev, e in reversed(chain):
                add(self._piece(e, None, None), self.edges[e][3] != prev)
            add(self._piece(sb["e"], None, sb) if how == "start" else self._piece(sb["e"], sb, None), how == "end")

        steps = [(tuple(a), int(sa["d"] > NEAR_ROAD)), *steps[:-1], (steps[-1][0], int(sb["d"] > NEAR_ROAD)), (tuple(b), 0)]
        segs = []
        for (p, dashed), (q, _) in zip(steps, steps[1:]):
            if p == q:
                continue
            if not segs or segs[-1]["d"] != dashed:
                segs.append({"d": dashed, "p": [p]})
            segs[-1]["p"].append(q)
        for s in segs:
            s["p"] = [[round(x, 2), round(y, 2)] for x, y in simplify(s["p"])]
        return {"min": round(cost, 4), "segs": segs or direct}
