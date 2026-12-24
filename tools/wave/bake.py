"""breaker.py's wave -> wave.bin.gz: where every bit of water goes. Columns follow the water itself (its place before the wave came), rows are moments.
  python bake.py IN.npz OUT.bin.gz [PICTURE.png]
Four tables of ROWS x COLS shorts, one after the other: shift along, height, water the light has to pass, distance to the tip of the lip. They are divided by
the head's `unit`, and every row holds only what changed since a straight guess from the two rows before it, which packs far smaller."""
import gzip, json, struct, sys, numpy as np
from scipy.interpolate import CubicSpline, PchipInterpolator
D = np.load(sys.argv[1]); t, Z, W, LAB = D['t'], D['z'], D['w'], D['lab']; COLS, ROWS, TAU = 512, 72, 2 * np.pi
ok = np.array([np.abs(w).max() < 4 for w in W]); t, Z, W, LAB = t[ok], Z[ok], W[ok], LAB[ok]; END = t[-1]
tip_e = np.array([np.argmax(w.real) for w in W]); tip_l = np.array([l[i] % TAU for l, i in zip(LAB, tip_e)]); JET = float(np.median(tip_l[t > END - .5])); print('ends at', END, 'the lip is the water that was at', JET, 'spread', tip_l[t > END - .8].min(), tip_l[t > END - .8].max())
# columns: close together where the lip will be drawn out
v = (np.arange(COLS) + .5) / COLS
def columns(mid, wide, share): f = lambda a: (1 - share) * (a - mid) / TAU + share * np.arctan((a - mid) / wide) / np.pi; edge = f(mid + np.pi); fine = np.linspace(mid - np.pi, mid + np.pi, 40001); return np.interp(v, .5 + .5 * f(fine) / edge, fine), float(edge)
def at(k, a):
    l, z, w = LAB[k], Z[k], W[k]; l = np.r_[l - TAU, l, l + TAU]; z = np.r_[z - TAU, z, z + TAU]; w = np.r_[w, w, w]; o = np.r_[True, np.diff(l) > 1e-9]; l, z, w = l[o], z[o], w[o]
    return CubicSpline(l, z)(a), CubicSpline(l, w)(a), CubicSpline(l, z).derivative()(a)
late = [k for k in range(len(t)) if t[k] > END - 1.6][::60] + [len(t) - 1]; JET, WIDE, SHARE = min(((m, w, q) for m in np.arange(4.6, 5.3, .05) for w in (.18, .26, .36, .5, .7) for q in (.5, .6, .7, .8)), key=lambda c: max(np.abs(np.diff(at(k, columns(*c)[0])[0])).max() for k in late)); A, edge = columns(JET, WIDE, SHARE); print('columns around', round(JET, 3), WIDE, SHARE)
# the tip of the lip is where the front stops going forward; before there is a lip, the water that will be its tip
def foremost(k): x = at(k, FINE)[0].real; i = np.flatnonzero((x[1:-1] > x[:-2]) & (x[1:-1] >= x[2:])); return FINE[i[0] + 1] if len(i) else np.nan
FINE = np.linspace(2.5, 6, 3001); some = np.arange(0, len(t), 25); tips = np.array([foremost(k) for k in some]); known = ~np.isnan(tips); TIP = lambda g: float(np.interp(g, t[some][known], tips[known])); print('tip', TIP(0), TIP(END))
grid = np.linspace(0, END, ROWS); near = [np.clip(np.searchsorted(t, g), 1, len(t) - 1) for g in grid]; one, two, shape = [], [], []; down = np.array([-np.cos(.42), np.sin(.42)])
for g, k in zip(grid, near):
    q = (g - t[k - 1]) / (t[k] - t[k - 1]); z, w, s = [(1 - q) * x + q * y for x, y in zip(at(k - 1, A), at(k, A))]; s = s / np.abs(s); long = np.concatenate([z - TAU, z, z + TAU]); p, r = long[:-1], np.diff(long)
    # how much water lies between a spot and the light behind the wave
    L = down[0] + 1j * down[1]; c = lambda a, b: a.real * b.imag - a.imag * b.real; o = z - 1j * s * 0 + (-1j * s) * 1e-3; den = c(L * np.ones((COLS, 1)), r[None]); u = c(p[None] - o[:, None], r[None]) / den; m = c(p[None] - o[:, None], L * np.ones((COLS, 1))) / den; hit = np.where((u > 1e-4) & (m >= 0) & (m < 1), u, 9.); thick = np.minimum(hit.min(1), 1.5)
    ds = np.abs(np.diff(z)); arc = np.r_[0, np.cumsum(ds)]; one.append(np.c_[z.real - A, z.imag, thick, np.clip(arc - np.interp(TIP(g), A, arc), -4, 4)]); two.append(np.c_[s.real, s.imag, w.real, w.imag]); shape.append(z)
one, two = np.array(one), np.array(two); from scipy.ndimage import gaussian_filter; one[..., 3] = gaussian_filter(one[..., 3], (2, 0)); one[..., 2] = gaussian_filter(one[..., 2], (.7, 1.2))
top = one[..., 1].argmax(1); crest = np.array([shape[i][k].real for i, k in enumerate(top)]); speed = float(np.polyfit(grid[ROWS // 3:], np.unwrap(crest[ROWS // 3:]), 1)[0]); first = float(np.tanh(D['d']) ** .5)
gap = max(np.abs(np.diff(z)).max() for z in shape); print('widest gap between columns', round(gap, 4), 'crest', crest[[0, ROWS // 2, -1]].round(3), 'speed', round(speed, 3), 'slow start', round(first, 3), 'heights', one[..., 1].max().round(3), one[..., 1].min().round(3))
UNIT = [6000, 24000, 8000, 4000]; whole = [np.round(one[..., i] * UNIT[i]).astype(np.int64) for i in range(4)]; packed = []
for m in whole: g = np.zeros_like(m); g[1:] = m[:-1]; g[2:] += m[1:-1] - m[:-2]; packed.append((m - g))
packed = np.array(packed); assert np.abs(packed).max() < 32768, np.abs(packed).max()
head = json.dumps(dict(cols=COLS, rows=ROWS, end=float(END), jet=JET, tip=round(TIP(END), 3), wide=WIDE, share=SHARE, edge=edge, speed=speed, first=first, unit=UNIT), separators=(',', ':')).encode(); head += b' ' * (-(4 + len(head)) % 4)
body = gzip.compress(struct.pack('<I', len(head)) + head + packed.astype('<i2').tobytes(), 9, mtime=0); open(sys.argv[2], 'wb').write(body); print(len(body), 'bytes')
if len(sys.argv) > 3:
    import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
    fig, ax = plt.subplots(2, 1, figsize=(12, 9))
    for i in range(0, ROWS, 5): ax[0].plot(shape[i].real, shape[i].imag, '-', lw=.8)
    ax[0].set_aspect('equal'); z = shape[-1]; q = ax[1].scatter(z.real, z.imag, c=one[-1, :, 2], s=6, cmap='viridis'); ax[1].set_xlim(z.real[COLS // 2] - 1.2, z.real[COLS // 2] + 1); ax[1].set_aspect('equal'); plt.colorbar(q); plt.tight_layout(); plt.savefig(sys.argv[3], dpi=70)
