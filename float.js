/* How the seven blocks move: as solid bodies in the water that trip.js makes. Every block is cut into some sixty cells. A cell under water is pushed
   up by the weight of the water it takes the place of and slowed down by the water around it; the rest is weight, turning and bumping. They are hollow
   steel with ballast in the foot, so they stand upright by themselves, bob, lean and swing back. A loose mooring line keeps each one near its place. */
'use strict';

window.createFloats = trip => {
  const { min, max, abs, hypot, exp, sin, cos, sqrt } = Math, clamp = (x, a = 0, b = 1) => max(a, min(b, x)), G = 9.81, FOOT = .60;      // FOOT: how high the centre of weight lies, in metres
  const { row, high, deep } = trip.blocks, HEAVY = .15;                        // how heavy they are next to water: that is also how deep they lie
  const cells = row.map(l => { const list = []; let all = 0; for (const [x, y, v] of l.cells) for (const z of [-.27, .27]) { list.push(x, y - FOOT, z * deep, v / 2); all += v / 2; } return { list: Float32Array.from(list), k: l.volume / all }; });
  const L = row.map((l, i) => {
    const m = l.volume * HEAVY; let ix = 0, iy = 0, iz = 0, sum = 0; const c = cells[i].list; for (let j = 0; j < c.length; j += 4) { ix += c[j + 3] * ((c[j + 1]) ** 2 + c[j + 2] ** 2); iy += c[j + 3] * (c[j] ** 2 + c[j + 2] ** 2); iz += c[j + 3] * (c[j] ** 2 + c[j + 1] ** 2); sum += c[j + 3]; }
    return { m, turn: [ix, iy, iz].map(v => v / sum * m * 1.55 + m * .10), x: l.x, wide: l.wide, legs: l.legs, keel: .62 * max(1, min(1.7, 1.9 / l.wide)) };      // moving through water also moves some of the water
  });
  const N = 7, body = new Float32Array(N * 16), pace = new Float32Array(N * 3), damp = new Float32Array(N), pour = new Float32Array(N), legs = new Float32Array(56), sizes = new Float32Array(56);
  let state = [], hush = 0;
  const fresh = () => L.map(l => ({ p: [l.x, -9 + FOOT, 0], q: [1, 0, 0, 0], v: [0, 0, 0], w: [0, 0, 0], sunk: 1, was: null, now: null, out: false }));
  const turnBy = q => { const [w, x, y, z] = q; return [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y), 2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x), 2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)]; };      // columns
  function reset() { state = fresh(); pace.fill(0); damp.fill(1); pour.fill(0); hush = 0; write(); }
  function write() {
    let k = 0; state.forEach((s, i) => {
      const R = s.R = turnBy(s.q), o = i * 16; for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) body[o + c * 4 + r] = R[c * 3 + r]; body[o + 15] = 1;
      for (let r = 0; r < 3; r++) body[o + 12 + r] = s.p[r] - R[3 + r] * FOOT; pace.set(s.v, i * 3); const dir = hypot(R[0], R[2]) || 1, deepNow = s.now ? clamp(s.now[0] - (s.p[1] - FOOT), 0, 1.4) * (s.sunk > .93 ? 0 : 1) : 0;
      for (const [a, b] of L[i].legs) { if (k > 13) break; const m = (a + b) / 2, y = -FOOT + .17 * high; legs.set([s.p[0] + R[0] * m + R[3] * y, s.p[2] + R[2] * m + R[5] * y, R[0] / dir, R[2] / dir], k * 4); sizes.set([(b - a) / 2, deep / 2, deepNow * .30, 0], k * 4); k++; }
    }); for (; k < 14; k++) { legs.set([999, 999, 1, 0], k * 4); sizes.set([.1, .1, 0, 0], k * 4); }
  }
  /** Moves everything on by dt milliseconds. s: the sea now. hold[i]: 1 while block i is kept down in the deep, 0 when it may float. tell(what, x, y, z, power): something splashed. */
  function step(s, dt, hold, tell) {
    const sec = min(dt, 60) / 1000, n = max(1, Math.ceil(sec / .0042)), h = sec / n; hush -= sec;
    state.forEach((b, i) => {                                                // the water at every block, once per frame; in between it changes evenly
      b.was = b.now; b.now = trip.water(s, b.p[0], b.p[2], s.tide); if (!b.was || abs(b.now[0] - b.was[0]) > 2.5) b.was = b.now; b.pull ??= [0, 0, 0]; for (let c = 0; c < 3; c++) b.pull[c] += (clamp((b.now[3 + c] - b.was[3 + c]) / max(sec, .004), -9, 14) - b.pull[c]) * (1 - exp(-sec / .09));      // how the water around it speeds up: that drags it along
    });
    for (let k = 1; k <= n; k++) {
      const f = k / n;
      state.forEach((b, i) => {
        const { list, k: fill } = cells[i], l = L[i], R = turnBy(b.q), [px, py, pz] = b.p, W = b.now.map((v, j) => b.was[j] + (v - b.was[j]) * f), F = [0, 0, 0], M = [0, 0, 0]; let sunk = 0, all = 0; const down = hold[i], [vx, vy, vz] = b.v, [wx, wy, wz] = b.w, half = high / 18;
        for (let j = 0; j < list.length; j += 4) {
          const a = list[j], c = list[j + 1], d = list[j + 2], vol = list[j + 3] * fill, rx = R[0] * a + R[3] * c + R[6] * d, ry = R[1] * a + R[4] * c + R[7] * d, rz = R[2] * a + R[5] * c + R[8] * d; all += vol;
          const under = clamp((W[0] + W[1] * rx + W[2] * rz - (py + ry)) / (half * 2) + .5); if (!under) continue; const deepIn = exp(-max(0, W[0] - py - ry) * .16), ux = vx + wy * rz - wz * ry - W[3] * deepIn, uy = vy + wz * rx - wx * rz - W[4] * deepIn, uz = vz + wx * ry - wy * rx - W[5] * deepIn, fast = hypot(ux, uy, uz), rub = vol * under * (.34 + .11 * fast);
          const push = vol * under * G, drag = vol * under * 1.3 * deepIn, fx = -rub * ux - push * W[1] * .7 + drag * b.pull[0], fy = push - rub * uy * 1.25 + drag * b.pull[1], fz = -rub * uz - push * W[2] * .7 + drag * b.pull[2] * .5; F[0] += fx; F[1] += fy; F[2] += fz; M[0] += ry * fz - rz * fy; M[1] += rz * fx - rx * fz; M[2] += rx * fy - ry * fx; sunk += vol * under;
        }
        sunk /= all; b.sunk = sunk; const heavy = l.m + .42 * all * sunk; F[1] -= l.m * G;                      // the water that has to move along
        // the mooring: a slack line at the foot; the deep: heavy, slow water that keeps them down until it lets go
        const footX = px - R[3] * FOOT, footZ = pz - R[5] * FOOT, loose = 1 - .8 * min(1, s.giant[1] * clamp((abs(W[2]) - .15) * 2)), gx = clamp((l.x - footX) * 1.5, -3.2, 3.2) - vx * .55, gz = clamp(-footZ * 1.3, -3.2, 3.2) - vz * .5, tie = l.m * 1.7 * loose; F[0] += gx * tie; F[2] += gz * tie; M[0] += -gz * tie * FOOT * .5; M[2] += gx * tie * FOOT * .5;
        if (down > 0) { const goal = -7.4 - 1.1 * sin(i * 2.1) - .5 * sin(s.time * .7 + i); F[1] = F[1] * (1 - down) + down * heavy * ((goal - py) * 3.2 - vy * 3.4); const calm = down * (1 - min(1, s.giant[1])); F[0] += calm * heavy * ((l.x - px) * 1.5 - vx * 1.6); F[2] += calm * heavy * (-pz * 1.5 - vz * 1.6); const sway = .16 * down * l.turn[2]; M[0] += sway * sin(s.time * .9 + i * 1.9); M[2] += sway * sin(s.time * .7 + i * 2.7); M[1] += sway * 1.5 * sin(s.time * .5 + i * 1.3); }
        const keel = l.m * G * l.keel * (1 - .75 * min(1, s.giant[1] * clamp(sunk * 2 - 1))); M[0] -= R[5] * keel; M[2] += R[3] * keel; const yaw = Math.atan2(R[6], R[8]), easy = l.turn[1]; M[1] += easy * (-yaw * 2.2 - wy * 1.1); M[0] -= l.turn[0] * wx * (.45 + .5 * down); M[2] -= l.turn[2] * wz * (.45 + .5 * down); if (down > .01) { M[0] -= down * l.turn[0] * R[5] * 3.5; M[2] += down * l.turn[2] * R[3] * 3.5; }
        for (let c = 0; c < 3; c++) { b.v[c] += F[c] / heavy * h; b.p[c] += b.v[c] * h; }
        const body3 = [0, 1, 2].map(c => (R[c * 3] * M[0] + R[c * 3 + 1] * M[1] + R[c * 3 + 2] * M[2]) / l.turn[c]); for (let r = 0; r < 3; r++) b.w[r] = clamp(b.w[r] + (R[r] * body3[0] + R[3 + r] * body3[1] + R[6 + r] * body3[2]) * h, -2.6, 2.6);
        const [qw, qx, qy, qz] = b.q, [ax, ay, az] = b.w.map(v => v * h * .5), Q = [qw - ax * qx - ay * qy - az * qz, qx + ax * qw + ay * qz - az * qy, qy + ay * qw + az * qx - ax * qz, qz + az * qw + ax * qy - ay * qx], len = hypot(...Q); b.q = Q.map(v => v / len);
      });
      for (let i = 0; i < N - 1; i++) { apart(state[i], state[i + 1], L[i], L[i + 1], h); knock(state[i], state[i + 1], L[i], L[i + 1], h, tell); }
    }
    state.forEach((b, i) => {
      const above = 1 - b.sunk; pour[i] = b.sunk > .9 ? 1 : max(0, pour[i] - sec / 3.4); damp[i] = b.sunk > .85 ? 1 : max(.12 + .75 * s.storm, damp[i] * exp(-sec / 9)); const level = b.now[0], speed = b.v[1] - b.now[4];
      if (!b.out && b.p[1] + high * .75 > level && b.p[1] < level + 1 && above > .12) { b.out = true; if (speed > 1) tell('out', b.p[0], level, b.p[2], clamp(speed / 7, .2, 1.2), L[i].wide); }      // it breaks through the surface
      if (b.sunk > .97) b.out = false; if (b.out && speed < -1.7 && b.last >= -1.7 && b.sunk > .05 && b.sunk < .8) tell('slam', b.p[0], level, b.p[2], clamp(-speed / 6, .15, 1), L[i].wide); b.last = speed;
    });
    write();
  }
  /** The water squeezed between two neighbours holds them apart, so that none slides in front of the next one for long. */
  function apart(a, b, la, lb, h) {
    const tight = clamp(.22 - (b.p[0] - a.p[0] - (la.wide + lb.wide) / 2), 0, 1.3); if (!tight) return; const f = min(la.m, lb.m) * (tight * 11 - (b.v[0] - a.v[0]) * 1.6) * h; if (f <= 0) return; a.v[0] -= f / la.m; b.v[0] += f / lb.m;
  }
  /** Two neighbours that touch push each other away, where they touch, and make a sound. */
  function knock(a, b, la, lb, h, tell) {
    const Ra = turnBy(a.q), Rb = turnBy(b.q);
    for (const [p, q, Rp, Rq, lp, lq, side] of [[a, b, Ra, Rb, la, lb, 1], [b, a, Rb, Ra, lb, la, -1]]) for (const y of [.05, .5, .95]) for (const z of [-.46, .46]) {
      const X = side * lp.wide / 2, Y = y * high - FOOT, Z = z * deep, r = [0, 1, 2].map(c => Rp[c] * X + Rp[3 + c] * Y + Rp[6 + c] * Z), w = r.map((v, c) => v + p.p[c]), d = w.map((v, c) => v - q.p[c]), local = [0, 1, 2].map(c => Rq[c * 3] * d[0] + Rq[c * 3 + 1] * d[1] + Rq[c * 3 + 2] * d[2]);
      const into = side * local[0] + lq.wide / 2; if (into <= 0 || into > .9 || local[1] < -FOOT || local[1] > high - FOOT || abs(local[2]) > deep / 2) continue;
      const nx = [-side * Rq[0], -side * Rq[1], -side * Rq[2]], vp = p.v.map((v, c) => v + (p.w[(c + 1) % 3] * r[(c + 2) % 3] - p.w[(c + 2) % 3] * r[(c + 1) % 3])), vq = q.v.map((v, c) => v + (q.w[(c + 1) % 3] * d[(c + 2) % 3] - q.w[(c + 2) % 3] * d[(c + 1) % 3])), close = nx.reduce((s, v, c) => s + v * (vp[c] - vq[c]), 0), m = min(lp.m, lq.m), force = max(0, m * (into * 90 - close * 4)) * .5;
      for (const [o, arm, l, s] of [[p, r, lp, 1], [q, d, lq, -1]]) { const f = nx.map(v => v * force * s); for (let c = 0; c < 3; c++) { o.v[c] += f[c] / l.m * h; o.w[c] += (arm[(c + 1) % 3] * f[(c + 2) % 3] - arm[(c + 2) % 3] * f[(c + 1) % 3]) / l.turn[c] * h; } }
      if (close < -.35 && hush <= 0) { hush = .18; tell('knock', w[0], w[1], w[2], clamp(-close / 2.5, .1, 1), 0); }
    }
  }
  reset();
  return { reset, step, body, pace, damp, pour, legs, sizes, get state() { return state; } };
};
