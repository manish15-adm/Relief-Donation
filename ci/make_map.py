#!/usr/bin/env python3
"""Builds frontend/src/data/india-map.json: the shapes the built-in (offline) map draws.

Sources (both free to reuse, credited in the README):
  * State outlines: the India TopoJSON shipped in the npm package react-datamaps-india (MIT licence).
  * Neighbouring land: world-atlas countries-50m.json (ISC licence), made from Natural Earth (public domain).

Usage: python3 ci/make_map.py <india.topo.json> <countries-50m.json> <output.json>

The map is a sketch for orientation. No international boundary line is drawn, and the northern outline of
Jammu & Kashmir and Ladakh is approximate. It is not a source for boundaries.
"""
import json, sys

def decode(topo):
    sx, sy = topo['transform']['scale']; tx, ty = topo['transform']['translate']
    arcs = []
    for a in topo['arcs']:
        x = y = 0; pts = []
        for dx, dy in a:
            x += dx; y += dy; pts.append((x * sx + tx, y * sy + ty))
        arcs.append(pts)
    def ring(ids):
        out = []
        for i in ids:
            pts = arcs[i] if i >= 0 else arcs[~i][::-1]
            out.extend(pts if not out else pts[1:])
        return out
    def polys(g):
        if g['type'] == 'Polygon': return [[ring(r) for r in g['arcs']]]
        if g['type'] == 'MultiPolygon': return [[ring(r) for r in p] for p in g['arcs']]
        return []
    return polys

def area(r):
    return abs(sum(r[i][0] * r[(i + 1) % len(r)][1] - r[(i + 1) % len(r)][0] * r[i][1] for i in range(len(r)))) / 2

def simplify(pts, tol):
    """Douglas-Peucker on a closed ring."""
    if len(pts) < 5: return pts
    keep = [False] * len(pts); keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1: continue
        ax, ay = pts[a]; bx, by = pts[b]; dx, dy = bx - ax, by - ay; L = dx * dx + dy * dy
        best, bi = 0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            if L == 0: d = (px - ax) ** 2 + (py - ay) ** 2
            else:
                t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L))
                d = (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2
            if d > best: best, bi = d, i
        if best > tol * tol:
            keep[bi] = True; stack.append((a, bi)); stack.append((bi, b))
    return [p for p, k in zip(pts, keep) if k]

def clip(ring, x0, y0, x1, y1):
    """Sutherland-Hodgman: the part of a ring inside a box."""
    def cut(pts, inside, cross):
        out = []
        for i in range(len(pts)):
            a, b = pts[i - 1], pts[i]
            if inside(b):
                if not inside(a): out.append(cross(a, b))
                out.append(b)
            elif inside(a): out.append(cross(a, b))
        return out
    def xcross(x): return lambda a, b: (x, a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]))
    def ycross(y): return lambda a, b: (a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]), y)
    pts = ring
    for inside, cross in [(lambda p: p[0] >= x0, xcross(x0)), (lambda p: p[0] <= x1, xcross(x1)),
                          (lambda p: p[1] >= y0, ycross(y0)), (lambda p: p[1] <= y1, ycross(y1))]:
        if not pts: break
        pts = cut(pts, inside, cross)
    return pts

def flat(r):
    out = []
    for x, y in r:
        q = [round(x * 100), round(y * 100)]
        if out[-2:] != q: out.extend(q)
    return out

def centre(r):
    a = cx = cy = 0
    for i in range(len(r)):
        x0, y0 = r[i]; x1, y1 = r[(i + 1) % len(r)]; f = x0 * y1 - x1 * y0
        a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f
    return (cx / (3 * a), cy / (3 * a)) if a else r[0]

NAMES = {'AN': 'Andaman and Nicobar Islands', 'DN': 'Dadra and Nagar Haveli', 'DD': 'Daman and Diu', 'JK': 'Jammu & Kashmir and Ladakh',
         'DL': 'Delhi', 'PY': 'Puducherry'}
# Where a state's name is written when the middle of its outline is a poor place for it: [name, longitude, latitude]
LABELS = {'JK': [['Jammu & Kashmir', 75.1, 33.7], ['Ladakh', 77.6, 34.4]], 'AN': [['Andaman & Nicobar', 92.9, 11.8]], 'LD': [['Lakshadweep', 72.7, 10.6]],
          'WB': [['West Bengal', 87.8, 23.0]], 'AP': [['Andhra Pradesh', 79.2, 15.4]], 'MH': [['Maharashtra', 76.2, 19.4]], 'UP': [['Uttar Pradesh', 80.6, 27.0]],
          'DD': [], 'DN': [], 'CH': [], 'PY': [], 'DL': [], 'AS': [['Assam', 92.8, 26.3]], 'KL': [['Kerala', 76.5, 10.2]],
          'HP': [['Himachal Pradesh', 77.3, 31.9]], 'GJ': [['Gujarat', 71.6, 22.9]], 'OD': [['Odisha', 84.6, 20.4]], 'TN': [['Tamil Nadu', 78.4, 11.0]]}
OTHER_LABELS = [['PAKISTAN', 68.6, 28.6], ['AFGHANISTAN', 66.0, 33.3], ['CHINA', 87.0, 33.0], ['NEPAL', 84.1, 28.5], ['BHUTAN', 90.45, 27.5],
                ['BANGLADESH', 90.3, 23.9], ['MYANMAR', 96.2, 21.2], ['SRI LANKA', 80.7, 7.7]]
SEA_LABELS = [['Arabian Sea', 65.8, 15.5], ['Bay of Bengal', 88.3, 14.5], ['Indian Ocean', 78.0, 4.6], ['Gulf of Kutch', 69.55, 22.62], ['Gulf of Khambhat', 72.42, 21.5]]
BOX = (58.0, 0.0, 104.0, 42.0)


def fit_latitude(states, true_outline):
    """The state file's latitudes are squeezed. Match its southern and northern edges to the true outline, column by column."""
    def edge(rings, x):
        ys = []
        for r in rings:
            for i in range(len(r)):
                (x0, y0), (x1, y1) = r[i - 1], r[i]
                if (x0 - x) * (x1 - x) <= 0 and x0 != x1: ys.append(y0 + (y1 - y0) * (x - x0) / (x1 - x0))
        return (min(ys), max(ys)) if ys else None
    pairs = []
    x = 69.0
    while x < 96.5:
        a, b = edge(states, x), edge([true_outline], x)
        if a and b:
            pairs.append((a[0], b[0]))
            if 80.5 < x < 88 or x > 89: pairs.append((a[1], b[1]))
        x += 0.25
    m = c = 0
    for _ in range(4):   # fit, drop the columns that disagree (islands, enclaves), fit again
        n = len(pairs); sx = sum(p[0] for p in pairs); sy = sum(p[1] for p in pairs)
        sxx = sum(p[0] ** 2 for p in pairs); sxy = sum(p[0] * p[1] for p in pairs)
        m = (n * sxy - sx * sy) / (n * sxx - sx * sx); c = (sy - m * sx) / n
        pairs = [p for p in pairs if abs(p[1] - (c + m * p[0])) < 0.25]
    return c, m, len(pairs)


def path(rings):
    """Rings as one SVG path in hundredths of a degree, written with relative steps to keep the file small."""
    out = []
    for r in rings:
        f = flat(r)
        if len(f) < 8: continue
        seg = ['M%d %d' % (f[0], f[1]), 'l']
        steps = []
        for i in range(2, len(f), 2): steps.append('%d %d' % (f[i] - f[i - 2], f[i + 1] - f[i - 1]))
        out.append(seg[0] + 'l' + ' '.join(steps) + 'z')
    return ''.join(out)


if __name__ == '__main__':
    india = json.load(open(sys.argv[1])); world = json.load(open(sys.argv[2]))
    pol = decode(india); polw = decode(world)
    geoms = india['objects']['india']['geometries']
    big = [p[0] for g in geoms for p in pol(g) if area(p[0]) > 0.3]
    true_india = max((p[0] for g in world['objects']['countries']['geometries'] if g['properties']['name'] == 'India' for p in polw(g)), key=area)
    c, m, used = fit_latitude(big, true_india)
    print('latitude = %.4f + %.4f x file value (from %d edge points)' % (c, m, used))
    fix = lambda r: [(x, c + m * y) for x, y in r]

    states = []
    for g in geoms:
        code = 'AN' if g['id'] == '-99' else g['id']
        rings = [fix(p[0]) for p in pol(g)]
        rings.sort(key=area, reverse=True)
        keep = [simplify(r, 0.012) for i, r in enumerate(rings) if i == 0 or area(r) > 0.004]
        name = NAMES.get(code, (g['properties'].get('name') or '').replace(' & ', ' and '))
        found = next((s for s in states if s['code'] == code), None)
        if found: found['rings'].extend(keep); continue
        labels = LABELS.get(code)
        if labels is None:
            cx, cy = centre(rings[0]); labels = [[name, round(cx, 2), round(cy, 2)]]
        states.append({'code': code, 'name': name, 'rings': keep, 'labels': labels, 'size': round(area(rings[0]), 1)})
    others = []
    x0, y0, x1, y1 = BOX
    for g in world['objects']['countries']['geometries']:
        if g['properties']['name'] == 'India': continue
        for p in polw(g):
            r = p[0]
            xs = [q[0] for q in r]; ys = [q[1] for q in r]
            if max(xs) < x0 or min(xs) > x1 or max(ys) < y0 or min(ys) > y1: continue
            r = clip(r, x0, y0, x1, y1)
            if len(r) >= 4 and area(r) > 0.02: others.append(simplify(r, 0.04))
    out = {
        'note': 'Sketch map for orientation only. Boundaries are approximate and no international boundary line is drawn.',
        'sources': 'State outlines: react-datamaps-india (MIT). Neighbouring land: world-atlas (ISC), from Natural Earth (public domain).',
        'unit': 0.01,
        'states': [{'code': s['code'], 'name': s['name'], 'd': path(s['rings']), 'labels': s['labels'], 'size': s['size']} for s in states],
        'others': path(others),
        'otherLabels': OTHER_LABELS, 'seaLabels': SEA_LABELS,
    }
    text = json.dumps(out, ensure_ascii=False, separators=(',', ':'))
    open(sys.argv[3], 'w').write(text)
    pts = sum(len(r) for s in states for r in s['rings'])
    print('%d states and territories, %d outline points; %d pieces of neighbouring land; %d kB' % (len(states), pts, len(others), len(text) // 1024))
