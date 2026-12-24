"""The seven letters as inflated chrome -> letters.bin.gz (run it in this folder; needs numpy, scipy and opencv).
A balloon is z = sqrt(u), where u solves the Poisson equation inside the outline. Close to the outline the balloon turns away very fast, so there the
points stand in rows that follow the outline, each row the same bit higher than the one before: that keeps the silhouette clean from every side.
File: length of the header, header (JSON), points (4 shorts: x y z letter, 3 shorts + 1: normal), triangles (unsigned shorts)."""
import gzip, json, struct, sys, numpy as np, cv2
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import spsolve
from scipy.spatial import Delaunay
from scipy.ndimage import map_coordinates, gaussian_filter
ADV = [-610.5, 381.9, 1019.7, 1678.5, 1896.9, 2402.1, 3011.7]; WIDE = 4221.; WORD, TALL = 21.0, 2.1; S = WORD / WIDE; UNIT = 4000; UP = 4
ROWS = np.array([0, .12, .5, 1.1, 2.0, 3.3, 6.0]); STEP = 7.
points, triangles, row, start = [], [], [], 0
sample = lambda A, p, s=1, order=1: map_coordinates(A, [(p[:, 1] + .5) * s - .5, (p[:, 0] + .5) * s - .5], order=order, mode='nearest')
for i, ch in enumerate('madison'):
    im = cv2.imread(f'{i}.png', 0).astype(np.float32) / 255
    ys, xs = np.where(im > .5); x0, x1, y0, y1 = xs.min() - 12, xs.max() + 13, ys.min() - 12, ys.max() + 13
    im = np.pad(im, 12)[y0 + 12:y1 + 12, x0 + 12:x1 + 12]
    k = 1 / 3; m = cv2.resize(im, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) > .5; h, w = m.shape
    idx = -np.ones(m.shape, int); idx[m] = np.arange(m.sum()); n = m.sum(); yy, xx = np.where(m); rows, cols, vals = [np.arange(n)], [np.arange(n)], [np.full(n, 0.)]; diag = np.zeros(n)
    ay = 1 / (TALL ** 2)                        # the letter is stretched, so the balloon is worked out in stretched space
    for dy, dx, c in ((0, 1, 1.), (0, -1, 1.), (1, 0, ay), (-1, 0, ay)):
        q = idx[np.clip(yy + dy, 0, h - 1), np.clip(xx + dx, 0, w - 1)]; ok = q >= 0; diag += c; rows.append(np.where(ok)[0]); cols.append(q[ok]); vals.append(np.full(ok.sum(), -c))
    vals[0] = diag; U = np.zeros(m.shape); U[m] = spsolve(coo_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), shape=(n, n)).tocsc(), np.ones(n)); U = gaussian_filter(U, .8)
    T = .52 / np.sqrt(U.max()); uy, ux = np.gradient(U); f = lambda A, p: sample(A, p, k, 3)
    # a fine, soft map of how far it is to the outline
    big = cv2.resize(cv2.GaussianBlur(im, (0, 0), 1.6), None, fx=UP, fy=UP, interpolation=cv2.INTER_CUBIC); inside = (big > .5).astype(np.uint8)
    far = (cv2.distanceTransform(inside, cv2.DIST_L2, 5) - cv2.distanceTransform(1 - inside, cv2.DIST_L2, 5)) / UP; far = cv2.GaussianBlur(far, (0, 0), 1.2 * UP / 2); fy, fx = np.gradient(far, 1 / UP)
    def ring(level, step):
        res = []
        for c in cv2.findContours((far > level).astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)[0]:
            c = (c[:, 0] + .5) / UP - .5
            if len(c) < 60: continue
            for a in (0, 1): c[:, a] = np.convolve(np.r_[c[-8:, a], c[:, a], c[:8, a]], np.ones(17) / 17, 'valid')
            cc = np.r_[c, c[:1]]; seg = np.r_[0, np.cumsum(np.hypot(*np.diff(cc, axis=0).T))]; q = np.linspace(0, seg[-1], max(8, int(seg[-1] / step)), endpoint=False)
            res.append(np.c_[np.interp(q, seg, cc[:, 0]), np.interp(q, seg, cc[:, 1])])
        return res
    P, N, Z, tri, last, count = [], [], [], [], [], 0; same = np.arange(200000)
    for c in ring(0, STEP):                     # rows along the outline: every point walks straight inwards
        L = len(c); p = c.copy(); trail, at = [c], 0.
        for d in ROWS[1:]:
            for _ in range(8):
                g = np.c_[sample(fx, p, UP), sample(fy, p, UP)]; g /= np.linalg.norm(g, axis=1, keepdims=True) + 1e-6; p = p + g * (d - at) / 8
            at = d; trail.append(p.copy())
        inward = trail[-1] - trail[0]; inward = (np.roll(inward, 1, 0) + 2 * inward + np.roll(inward, -1, 0)); inward /= np.linalg.norm(inward, axis=1, keepdims=True) + 1e-6
        e = ROWS[-1]; ue = np.maximum(f(U, trail[-1]), 1e-3); ge = (f(ux, trail[-1]) * inward[:, 0] + f(uy, trail[-1]) * inward[:, 1]) * k
        for _ in range(3): ue, ge = [(np.roll(v, 1) + 2 * v + np.roll(v, -1)) / 4 for v in (ue, ge)]
        ge = np.clip(ge, .25 * ue / e, ue / e); B = (e * ge - ue) / e ** 2; A = ge - 2 * e * B
        for r, d in enumerate(ROWS):
            u = np.maximum(A * d + B * d * d, 0); g = (A + 2 * B * d)[:, None] * inward; P.append(trail[r]); Z.append(T * np.sqrt(u)); N.append(np.c_[-T * .5 * g[:, 0] / S, T * .5 * g[:, 1] / (S * TALL), np.sqrt(u)])
            if r:
                a = count + (r - 1) * L + np.arange(L); b = count + (r - 1) * L + (np.arange(L) + 1) % L; tri += [np.c_[a, b, a + L], np.c_[b, b + L, a + L]]
        for r in range(1, len(ROWS)):           # in sharp corners the rows run into each other: points that meet become one
            q = np.arange(L); gap = np.linalg.norm(trail[r] - np.roll(trail[r], 1, 0), axis=1) < .9
            for j in range(1, L): q[j] = q[j - 1] if gap[j] else j
            same[count + r * L + np.arange(L)] = count + r * L + q
        last.append(count + (len(ROWS) - 1) * L + np.arange(L)); count += len(ROWS) * L
    last = np.unique(same[np.concatenate(last)]); P, Z, N = np.concatenate(P), np.concatenate(Z), np.concatenate(N)
    gx, gy = np.meshgrid(np.arange(0, im.shape[1], 13.), np.arange(0, im.shape[0], 13.)); g = np.c_[gx.ravel() + (np.arange(gx.size) // gx.shape[1] % 2) * 6.5, gy.ravel()]; g = g[sample(far, g, UP) > 41]
    mid_ = np.concatenate([q for d, st in ((10, 8.), (15.5, 9.), (23, 10.), (33, 12.)) for q in ring(d, st)] + [g]); u = np.maximum(f(U, mid_), 0)
    both = np.r_[P[last], mid_]; name = np.r_[last, len(P) + np.arange(len(mid_))]; t = Delaunay(both).simplices; c = both[t].mean(1); own = (t < len(last)).all(1); keep = sample(far, c, UP) > np.where(own, ROWS[-1] + .25, ROWS[-1] - .6); tri.append(name[t[keep]])
    P = np.r_[P, mid_]; Z = np.r_[Z, T * np.sqrt(u)]; N = np.r_[N, np.c_[-T * .5 * f(ux, mid_) * k / S, T * .5 * f(uy, mid_) * k / (S * TALL), np.sqrt(u)]]; N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9; tri = same[np.concatenate(tri)]; tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 2] != tri[:, 0])]; rim = Z < 1e-9
    e = np.sort(np.r_[tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]], 1); e, c = np.unique(e, axis=0, return_counts=True); e = e[(c == 1) & ~(rim[e[:, 0]] & rim[e[:, 1]])]; near = {}; holes = 0
    for a, b in e: near.setdefault(a, set()).add(b); near.setdefault(b, set()).add(a)
    while any(near.values()):                    # whatever is still open gets closed
        loop = [next(a for a in near if near[a])]
        while near[loop[-1]]:
            b = near[loop[-1]].pop(); near[b].discard(loop[-1])
            if b in loop: tri = np.r_[tri, [[b, loop[j], loop[j + 1]] for j in range(loop.index(b) + 1, len(loop) - 1)]]; loop = loop[:loop.index(b) + 1]; holes += 1
            else: loop.append(b)
    a = P[tri]; e1, e2 = a[:, 1] - a[:, 0], a[:, 2] - a[:, 0]; area = e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]; cw = area > 0; tri[cw] = tri[cw][:, ::-1]      # image y points down
    X = (P[:, 0] + x0 - 40) * S; Y = (620 - y0 - P[:, 1]) * S * TALL; mid = (X.min() + X.max()) / 2; X = X - mid; q = len(P); other = np.arange(q); other[~rim] = q + np.arange((~rim).sum())
    V = np.r_[np.c_[X, Y, Z], np.c_[X, Y, -Z][~rim]]; NN = np.r_[N, (N * [1, 1, -1])[~rim]]; F = np.r_[tri, other[tri][:, ::-1]]
    used = np.unique(F); new = np.zeros(len(V), int); new[used] = np.arange(len(used)); V, NN, F = V[used], NN[used], new[F]; e = np.sort(np.r_[F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]], 1); c = np.unique(e, axis=0, return_counts=True)[1]
    points.append(np.c_[np.round(V * UNIT), np.full(len(V), i), np.round(NN * 32767), np.zeros(len(V))]); triangles.append(F + start); start += len(V)
    row.append(dict(low=V.min(0).round(3).tolist(), high=V.max(0).round(3).tolist(), x=round(float((ADV[i] - ADV[0]) * S - WORD / 2 + mid), 3))); print(ch, len(V), 'points', len(F), 'triangles', holes, 'gaps closed, still open:', (c == 1).sum(), 'doubled:', (c > 2).sum())
points, triangles = np.concatenate(points), np.concatenate(triangles); assert start < 65536 and np.abs(points).max() < 32768, (start, np.abs(points).max())
head = json.dumps(dict(unit=UNIT, points=start, indices=triangles.size, row=row), separators=(',', ':')).encode(); head += b' ' * (-(4 + len(head)) % 4)
body = gzip.compress(struct.pack('<I', len(head)) + head + points.astype('<i2').tobytes() + triangles.astype('<u2').tobytes(), 9, mtime=0); open(sys.argv[1] if len(sys.argv) > 1 else '../../letters.bin.gz', 'wb').write(body); print(len(body) // 1024, 'KB', start, 'points', len(triangles), 'triangles')
