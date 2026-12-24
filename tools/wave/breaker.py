"""A real breaking wave, computed from the equations of water flow (no friction, no swirl, free surface, flat sea bed): the boundary integral
method of Longuet-Higgins & Cokelet (1976) in the dipole form of Baker, Meiron & Orszag (1982). The water is only described by points on its
surface; each step solves for the flow under it and moves the points along. One wave is 2 pi long and gravity is 1.
  python breaker.py DEPTH AMPLITUDE OUT.npz [POINTS]"""
import sys, time, numpy as np, torch
torch.set_default_dtype(torch.float64); torch.set_default_device('cuda')
d, a, out = float(sys.argv[1]), float(sys.argv[2]), sys.argv[3]; N = int(sys.argv[4]) if len(sys.argv) > 4 else 400; LIMIT = float(sys.argv[5]) if len(sys.argv) > 5 else 100; CALM = float(sys.argv[6]) if len(sys.argv) > 6 else 5; OFTEN = int(sys.argv[7]) if len(sys.argv) > 7 else 3
H = 2 * np.pi / N; e = np.arange(N) * H; K = np.fft.fftfreq(N, 1 / N); soft = np.exp(-36 * (np.abs(K) / (N / 3)) ** 10)
te, tK, ts, eye = torch.tensor(e), torch.tensor(K), torch.tensor(soft), torch.eye(N); i = torch.arange(N); odd = (i[:, None] - i[None]) % 2 == 1; one = torch.eye(N, dtype=torch.bool); fft, ifft = torch.fft.fft, torch.fft.ifft
der = lambda f: ifft(1j * tK * ts * fft(f)); clean = lambda f: ifft(ts * fft(f)); calm = lambda f: ifft(torch.exp(-(tK.abs() / (N / CALM)) ** 6) * fft(f)); nder = lambda f: np.fft.ifft(1j * K * soft * np.fft.fft(f))
def cot(x, y): s = torch.cosh(2 * y) - torch.cos(2 * x); return torch.sin(2 * x) / s, -torch.sinh(2 * y) / s
def flow(z, phi):
    """Velocity of every surface point: a layer of dipoles on the surface, and its mirror image under the sea bed, solved so that it gives phi."""
    ze = 1 + der(z - te); z = te + clean(z - te); x, y = z.real, z.imag;      # points and slopes smoothed alike, or noise grows (Beale, Hou & Lowengrub 1996)
    dx, dy = (x[None] - x[:, None]) / 2, (y[None] - y[:, None]) / 2; dx = dx.masked_fill(one, 1.); cr, ci = cot(dx, dy); cr, ci = cr * odd, ci * odd
    mr, mi = cot((x[None] - x[:, None]) / 2, (-y[None] - y[:, None] - 2 * d) / 2); q = H / (4 * np.pi)      # 1 / 4 pi i turns (r + i m) into (m - i r)
    A = 2 * q * (ci * ze.real[None] + cr * ze.imag[None]) - q * (mi * ze.real[None] - mr * ze.imag[None]) - .5 * eye
    g = der(torch.linalg.solve(A, phi)).real; u = 2 * q * (ci @ g) - q * (mi @ g); v = -2 * q * (cr @ g) + q * (mr @ g)
    return torch.conj(torch.complex(u, v) - .5 * g / ze)
def rate(z, phi): w = flow(z, phi); return w, .5 * w.abs() ** 2 - z.imag
def at(f, x): return (torch.exp(1j * x[:, None] * tK[None]) @ (fft(f + 0j) / N))
def regrid(z, phi, lab):
    """Spreads the points again: evenly, but closer together where the surface bends. Everything is read off as a sum of sines, so nothing gets rougher."""
    ze = 1 + der(z - te); zee = der(ze - 1); k = (torch.conj(ze) * zee).imag.abs() / ze.abs() ** 3; w = ze.abs() * (1 + 1.6 * k.clamp(max=60) ** .5); f = fft(w + 0j) * torch.exp(-(tK / 16) ** 2); mean = f[0].real / N; f[0] = 0
    up = ifft(torch.where(tK == 0, 0j, f / (1j * torch.where(tK == 0, 1., tK)))); x = te.clone(); zero = at(up, x[:1]).real
    for _ in range(12): x = x - (mean * x + at(up, x).real - zero - mean * te) / (mean + at(ifft(f), x).real).clamp(min=.15 * mean)
    return calm(at(z - te, x) + x - te) + te, calm(at(phi, x).real).real, at(lab - te, x).real + x
w0 = np.sqrt(np.tanh(d)); z = e + 1j * a * np.cos(e); phi = a / w0 * np.sin(e) * np.cosh(z.imag + d) / np.cosh(d);
lab = z.real.copy(); t, frames, began, k = 0., [], time.time(), 0; T = lambda v: torch.tensor(v)
z, phi, lab = T(z), T(phi), T(lab)
try:
    while t < 14 and time.time() - began < LIMIT:
        k1 = rate(z, phi); gap = (torch.roll(z, -1) - z).abs(); gap[-1] = (z[0] + 2 * np.pi - z[-1]).abs(); low = gap.min().item(); fast = k1[0].abs().max().item(); dt = min(.02, .35 * low / max(fast, 1e-3) + .0004, .25 * low ** .5)
        if k % 3 == 0: frames.append((t, z.cpu().numpy(), k1[0].cpu().numpy(), lab.cpu().numpy()))
        k2 = rate(z + dt / 2 * k1[0], phi + dt / 2 * k1[1]); k3 = rate(z + dt / 2 * k2[0], phi + dt / 2 * k2[1]); k4 = rate(z + dt * k3[0], phi + dt * k3[1])
        z = z + dt / 6 * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]); phi = phi + dt / 6 * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]); t += dt; k += 1
        if k % OFTEN == 0: z, phi, lab = regrid(z, phi, lab)
        if k % 200 == 0: print(f'{k} t={t:.3f} dt={dt:.4f} top={z.imag.max().item():.3f} rough={(fft(z - te).abs()[N // 5:N // 4].max() / N).item():.0e} fast={fast:.2f} {time.time() - began:.0f}s', flush=True)
        if not torch.isfinite(z.real).all() or fast > 14: print('stopped: numbers ran away'); break
        # the jet has come down when its tip touches the water in front
        if k > 60 and k % 6 == 0:
            tip = int(k1[0].real.argmax()); ahead = z[(tip + N // 10 + torch.arange(N // 3)) % N]; gap = ahead - z[tip]; gap = torch.complex((gap.real + np.pi) % (2 * np.pi) - np.pi, gap.imag).abs()
            if fast > 1.2 * w0 and gap.min() < .025: print('touch down'); break
except torch.linalg.LinAlgError: print(f'stopped: no solution at t={t:.3f}, step {k}, dt={dt:.5f}, closest points {low:.5f}, fastest {fast:.2f}')
np.savez(out, t=np.array([f[0] for f in frames]), z=np.array([f[1] for f in frames]), w=np.array([f[2] for f in frames]), lab=np.array([f[3] for f in frames]), d=d, a=a)
top = max(f[1].imag.max() for f in frames); print(f'd={d} a={a}: {len(frames)} pictures, {k} steps, t={t:.3f}, highest {top:.3f}, {time.time() - began:.0f}s')
