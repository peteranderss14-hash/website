"""The seven letters as solid blocks -> letters.bin.gz (run it in this folder; needs numpy and scipy, and torch with a graphics card for the shading).
Every letter is an outline with rounded corners, pushed out into a block with rounded edges. Points carry how much open sky they see (ao).
The header also says what the floating needs: small cells of volume, the corners, where the legs stand in the water, and spots on top that rain hits.
File: length of the header, header (JSON), points (4 shorts: x y z letter, 4 shorts: normal ao), triangles (unsigned shorts)."""
import gzip, json, struct, sys, numpy as np
from scipy.spatial import Delaunay
HIGH, SLIM, DEEP, GAP, UNIT = 3.9, .84, 1.6, .36, 4000; EDGE = .11
rect = lambda x0, y0, x1, y1, r: [(x0, y0, r[0]), (x1, y0, r[1]), (x1, y1, r[2]), (x0, y1, r[3])]; s = .034
C = lambda *p: [(x, y, s) for x, y in p]
SHAPES = dict(
    M=(C((0, 0), (.27, 0), (.27, .55), (.47, .13), (.71, .13), (.91, .55), (.91, 0), (1.18, 0), (1.18, 1), (.88, 1), (.59, .43), (.30, 1), (0, 1)), []),
    A=(C((0, 0), (.28, 0), (.342, .19), (.718, .19), (.78, 0), (1.06, 0), (.735, 1), (.325, 1)), [C((.418, .41), (.642, .41), (.555, .735), (.505, .735))]),
    D=(rect(0, 0, .98, 1, [s, .36, .36, s]), [rect(.275, .24, .705, .76, [.03, .15, .15, .03])]),
    I=(rect(0, 0, .30, 1, [s] * 4), []),
    S=([(0, 0, s), (.93, 0, .27), (.93, .615, .27), (.275, .615, .05), (.275, .765, .05), (.88, .765, s), (.88, 1, s), (0, 1, .27), (0, .385, .27), (.655, .385, .05), (.655, .235, .05), (0, .235, s)], []),
    O=(rect(0, 0, 1.02, 1, [.36] * 4), [rect(.275, .24, .745, .76, [.15] * 4)]),
    N=(C((0, 0), (.27, 0), (.27, .555), (.69, 0), (1, 0), (1, 1), (.73, 1), (.73, .445), (.31, 1), (0, 1)), []))
def outline(corners, solid):
    """Rounds the corners, and gives points and outward directions. Solid outlines run left around, holes right around."""
    q = np.array([(x * SLIM * HIGH, y * HIGH, r * HIGH) for x, y, r in corners]); n = len(q); a = q[:, :2]; b = np.roll(a, -1, 0); area = .5 * np.sum(a[:, 0] * b[:, 1] - b[:, 0] * a[:, 1])
    if (area > 0) != solid: q = q[::-1]
    P, N = [], []
    for i in range(n):
        p, r = q[i, :2], q[i, 2]; u, v = q[i - 1, :2] - p, q[(i + 1) % n, :2] - p; lu, lv = np.hypot(*u), np.hypot(*v); u, v = u / lu, v / lv; half = .5 * np.arccos(np.clip(u @ v, -1, 1)); back = min(r / np.tan(half), .47 * lu, .47 * lv); r = back * np.tan(half)
        m = u + v; m /= np.hypot(*m); mid = p + m * r / np.sin(half); a0, a1 = [np.arctan2(*(p + w * back - mid)[::-1]) for w in (u, v)]; turn = (a1 - a0 + np.pi) % (2 * np.pi) - np.pi; k = max(4, int(np.ceil(abs(turn) * max(r, .12) / .06))); an = a0 + turn * np.linspace(0, 1, k + 1); d = np.c_[np.cos(an), np.sin(an)]
        P += list(mid + d * r); out = 1 if turn > 0 else -1; N += list(d * out)
    P, N = np.array(P), np.array(N); PP, NN, B = [], [], []
    for i in range(len(P)):                      # long straight stretches get points in between, so the shading has something to hold on to
        j = (i + 1) % len(P); l = np.hypot(*(P[j] - P[i])); k = max(1, int(l / .17)); w = np.arange(k)[:, None] / k; PP += list(P[i] * (1 - w) + P[j] * w); nn = N[i] * (1 - w) + N[j] * w; NN += list(nn / np.linalg.norm(nn, axis=1)[:, None]); B += list(w[:, 0] * (1 - w[:, 0]))
    return np.array(PP), np.array(NN), np.array(B)
def inside(p, loops):
    hit = np.zeros(len(p), bool)
    for l in loops:
        a, b = l, np.roll(l, -1, 0)
        for (x0, y0), (x1, y1) in zip(a, b): c = (y0 > p[:, 1]) != (y1 > p[:, 1]); hit ^= c & (p[:, 0] < (x1 - x0) * (p[:, 1] - y0) / (y1 - y0 + 1e-12) + x0)
    return hit
points, triangles, row, start, total = [], [], [], 0, sum(max(x for x, *_ in SHAPES[c][0]) for c in 'MADISON') * SLIM * HIGH + 6 * GAP; at = -total / 2
bend = np.linspace(0, np.pi / 2, 6); walls = np.linspace(-1, 1, 9)[1:-1] * (DEEP / 2 - EDGE)
for i, ch in enumerate('MADISON'):
    outer, holes = SHAPES[ch]; loops = [outline(outer, True)] + [outline(h, False) for h in holes]; wide = loops[0][0][:, 0].max(); V, N, F, count = [], [], [], 0; rims = []
    for P, D, B in loops:
        L = len(P); rings = []                   # from the back edge over the wall to the front edge
        prof = [(-EDGE * (1 - np.sin(t)), -DEEP / 2 + EDGE * (1 - np.cos(t)), np.sin(t), -np.cos(t)) for t in bend] + [(0, z, 1, 0) for z in walls] + [(-EDGE * (1 - np.sin(t)), DEEP / 2 - EDGE * (1 - np.cos(t)), np.sin(t), np.cos(t)) for t in bend[::-1]]
        for off, z, nr, nz in prof: V.append(np.c_[P + D * off, np.full(L, z)]); N.append(np.c_[D * nr, np.full(L, nz)])
        for r in range(len(prof) - 1): a = count + r * L + np.arange(L); b = count + r * L + (np.arange(L) + 1) % L; F += [np.c_[a, b, b + L], np.c_[a, b + L, a + L]]
        rims.append((P - D * EDGE, count, count + (len(prof) - 1) * L, P - D * EDGE + D * B[:, None] * .012)); count += len(prof) * L
    flat = [r[3] for r in rims]      # straight edges bulge a hair here, or the triangles would skip points on them
    both = np.concatenate(flat); lo, hi = both.min(0), both.max(0); g = np.stack(np.meshgrid(np.arange(lo[0], hi[0], .2), np.arange(lo[1], hi[1], .2)), -1).reshape(-1, 2) + .07; g = g[inside(g, flat)]; near = np.min(np.linalg.norm(g[:, None] - both[None], axis=2), 1); g = g[near > .1]; allp = np.r_[both, g]
    t = Delaunay(allp).simplices; t = t[inside(allp[t].mean(1), flat)]; a = allp[t]; e1, e2 = a[:, 1] - a[:, 0], a[:, 2] - a[:, 0]; cr = e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]; t = t[np.abs(cr) > 1e-7]; cr = cr[np.abs(cr) > 1e-7]; t[cr < 0] = t[cr < 0][:, ::-1]
    for side in (0, 1):
        name = np.r_[np.concatenate([np.arange(len(r[0])) + r[1 + side] for r in rims]), count + np.arange(len(g))]; V.append(np.c_[g, np.full(len(g), (-1, 1)[side] * DEEP / 2)]); N.append(np.tile([0, 0, (-1., 1.)[side]], (len(g), 1))); count += len(g); q = name[t]; F.append(q if side else q[:, ::-1])
    V, N, F = np.concatenate(V), np.concatenate(N), np.concatenate(F); mid = np.array([wide / 2, 0, 0]); a = V[F]; volume = np.sum(np.einsum('ij,ij->i', a[:, 0], np.cross(a[:, 1], a[:, 2]))) / 6
    e = np.sort(np.r_[F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]], 1); c = np.unique(e, axis=0, return_counts=True)[1]; facing = np.einsum('ij,ij->i', np.cross(a[:, 1] - a[:, 0], a[:, 2] - a[:, 0]), N[F].sum(1)); print(ch, len(V), 'points', len(F), 'triangles', 'open edges', (c != 2).sum(), 'wrong way round', (facing < -1e-9).sum(), f'volume {volume:.2f}')
    # how much sky each point sees, with the neighbour blocks standing beside it
    import torch
    box = []; tri = torch.tensor(a, dtype=torch.float32).cuda(); vp = torch.tensor(V + N * .01, dtype=torch.float32).cuda(); vn = torch.tensor(N, dtype=torch.float32).cuda(); torch.manual_seed(1); rays = torch.nn.functional.normalize(torch.randn(192, 3), dim=1).cuda(); ao = []
    A, E1, E2 = tri[:, 0], tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]
    for k in range(0, len(V), 24):
        o, nn = vp[k:k + 24], vn[k:k + 24]; d = torch.nn.functional.normalize(nn[:, None] + rays[None] * .999, dim=2); h = torch.cross(d[:, :, None].expand(-1, -1, len(A), -1), E2[None, None].expand(len(o), 192, -1, -1), dim=3); det = (h * E1).sum(3); inv = 1 / (det + 1e-12); S = o[:, None, None] - A; u = (S * h).sum(3) * inv; q = torch.cross(S.expand(-1, 192, -1, -1), E1[None, None].expand(len(o), 192, -1, -1), dim=3); v = (q * d[:, :, None]).sum(3) * inv; tt = (q * E2).sum(3) * inv
        hit = ((u > 0) & (v > 0) & (u + v < 1) & (tt > .004) & (det.abs() > 1e-9)).any(2)
        for side in (-1, 1):                     # the neighbours, as plain boxes
            if 0 <= i + side < 7: wall = (GAP if side > 0 else -GAP) + (wide if side > 0 else 0); tw = (wall - o[:, None, 0]) / d[:, :, 0]; pt = o[:, None] + d * tw[:, :, None]; hit |= (tw > 0) & (pt[:, :, 1] > 0) & (pt[:, :, 1] < HIGH) & (pt[:, :, 2].abs() < DEEP / 2)
        ao.append(1 - hit.float().mean(1))
    ao = torch.cat(ao).cpu().numpy()
    # cells of volume, corners, legs in the water, spots that rain hits
    cx, cy = [np.arange(c / 2, m, c) for c, m in ((wide / max(3, round(wide / .42)), wide), (HIGH / 9, HIGH))]; cell = np.stack(np.meshgrid(cx, cy), -1).reshape(-1, 2); full = [l[0] for l in loops]; dense = np.random.default_rng(1).random((60000, 2)) * [wide, HIGH]; ok = inside(dense, full); key = np.argmin(np.abs(dense[:, None, 0] - cx[None]), 1) + len(cx) * np.argmin(np.abs(dense[:, None, 1] - cy[None]), 1); part = np.bincount(key[ok], minlength=len(cell)) / 60000 * wide * HIGH * DEEP
    mean = np.array([np.bincount(key[ok], dense[ok, k], len(cell)) for k in (0, 1)]).T / np.maximum(np.bincount(key[ok], minlength=len(cell)), 1)[:, None]; use = part > .02; cells = np.c_[mean[use] - mid[:2], part[use]]
    line = np.sort(np.unique(np.round(dense[ok & (np.abs(dense[:, 1] - .17 * HIGH) < .015 * HIGH), 0], 2))); cut = np.where(np.diff(line) > .12)[0]; legs = [[float(line[s] - mid[0]), float(line[t] - mid[0])] for s, t in zip(np.r_[0, cut + 1], np.r_[cut, len(line) - 1])]
    up = N[F].mean(1)[:, 1] > .75; ar = np.linalg.norm(np.cross(a[:, 1] - a[:, 0], a[:, 2] - a[:, 0]), axis=1) * up; rng = np.random.default_rng(i); pick = rng.choice(len(F), 36, p=ar / ar.sum()); w = rng.dirichlet([1, 1, 1], 36); tops = np.einsum('ij,ijk->ik', w, a[pick]) - mid
    V = V - mid; points.append(np.c_[np.round(V * UNIT), np.full(len(V), i), np.round(N / np.linalg.norm(N, axis=1)[:, None] * 32767), np.round(ao * 32767)]); triangles.append(F + start); start += len(V); r3 = lambda v: np.round(v, 3).tolist()
    row.append(dict(x=round(at + wide / 2, 3), wide=round(wide, 3), volume=round(float(volume), 3), cells=r3(cells), legs=r3(np.array(legs)), tops=r3(tops))); at += wide + GAP
points, triangles = np.concatenate(points), np.concatenate(triangles); assert start < 65536 and np.abs(points).max() < 32768, (start, np.abs(points).max())
head = json.dumps(dict(unit=UNIT, points=start, indices=triangles.size, high=HIGH, deep=DEEP, row=row), separators=(',', ':')).encode(); head += b' ' * (-(4 + len(head)) % 4)
body = gzip.compress(struct.pack('<I', len(head)) + head + points.astype('<i2').tobytes() + triangles.astype('<u2').tobytes(), 9, mtime=0); open(sys.argv[1] if len(sys.argv) > 1 else '../../letters.bin.gz', 'wb').write(body)
print('all', start, 'points', triangles.size // 3, 'triangles', len(body), 'bytes, word', round(total, 2), 'wide', [len(r['cells']) for r in row])
