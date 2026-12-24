/* Everything on the page comes loose: a small physics engine for flat, convex shapes.
   The controls keep being real page elements, the letters are still drawn by scene.js; both just get told where they are.
   Every moment is recorded, so the whole fall can be played backwards at the end. */
'use strict';

window.createGravity = ({ scene, main }) => {
  const PULL = 2300, STEP = 1 / 120, ROUNDS = 10;
  let bodies = [], W = 1, H = 1, owed = 0, tape = [], held = null, spares = [], on = false, clock = 0;

  /* ---------- shapes ---------- */
  function hull(points) {                          // the rubber band around some points, clockwise on screen
    const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = list => { const out = []; for (const q of list) { while (out.length > 1 && turn(out.at(-2), out.at(-1), q) <= 0) out.pop(); out.push(q); } out.pop(); return out; };
    let ring = [...half(p), ...half([...p].reverse())];
    while (ring.length > 9) {                       // drop the corner that matters least
      let least = 0, size = Infinity;
      ring.forEach((q, i) => { const a = Math.abs(turn(ring.at(i - 1), q, ring[(i + 1) % ring.length])); if (a < size) { size = a; least = i; } });
      ring = ring.filter((_, i) => i !== least);
    }
    return ring;
  }
  function body(points, put) {
    const ring = hull(points); let area = 0, x = 0, y = 0;
    ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length], c = a[0] * b[1] - b[0] * a[1]; area += c; x += (a[0] + b[0]) * c; y += (a[1] + b[1]) * c; });
    x /= 3 * area; y /= 3 * area; area = Math.abs(area) / 2;
    const local = ring.map(q => [q[0] - x, q[1] - y]), r = Math.max(...local.map(q => Math.hypot(...q))), mass = area ** .6;      // gentler than real weights, so small things survive under big ones
    const turn = mass * local.reduce((s, q) => s + q[0] ** 2 + q[1] ** 2, 0) / local.length * .55;
    return { x, y, a: 0, vx: 0, vy: 0, w: 0, im: 1 / mass, ii: 1 / turn, mass, local, r, x0: x, y0: y, pts: ring.map(q => [...q]), out: local.map(() => [0, 0]), put };
  }
  function turnOut(b) {
    const c = Math.cos(b.a), s = Math.sin(b.a), n = b.local.length;
    for (let i = 0; i < n; i++) { const q = b.local[i]; b.pts[i][0] = b.x + q[0] * c - q[1] * s; b.pts[i][1] = b.y + q[0] * s + q[1] * c; }
    for (let i = 0; i < n; i++) { const p = b.pts[i], q = b.pts[(i + 1) % n], dx = q[0] - p[0], dy = q[1] - p[1], d = Math.hypot(dx, dy) || 1; b.out[i][0] = dy / d; b.out[i][1] = -dx / d; }
  }

  /* ---------- touching ---------- */
  function apart(a, b) {                            // the side of a that b is furthest outside of
    let best = -Infinity, side = 0;
    for (let i = 0; i < a.pts.length; i++) {
      const p = a.pts[i], n = a.out[i]; let least = Infinity;
      for (const q of b.pts) { const d = (q[0] - p[0]) * n[0] + (q[1] - p[1]) * n[1]; if (d < least) least = d; }
      if (least > best) { best = least; side = i; if (best > 0) break; }
    }
    return [best, side];
  }
  function touch(a, b, list) {
    const [da, sa] = apart(a, b); if (da > 0) return;
    const [db, sb] = apart(b, a); if (db > 0) return;
    const flip = db > da + .3, r = flip ? b : a, o = flip ? a : b, side = flip ? sb : sa, n = r.out[side];
    let face = 0, most = Infinity;
    o.out.forEach((m, i) => { const d = m[0] * n[0] + m[1] * n[1]; if (d < most) { most = d; face = i; } });
    const p = r.pts[side], q = r.pts[(side + 1) % r.pts.length], tx = -n[1], ty = n[0], ends = [o.pts[face], o.pts[(face + 1) % o.pts.length]];
    const along = v => v[0] * tx + v[1] * ty, lo = Math.min(along(p), along(q)), hi = Math.max(along(p), along(q)), [u, v] = ends, au = along(u), av = along(v);
    const at = s => { const k = Math.abs(av - au) < 1e-6 ? 0 : Math.min(1, Math.max(0, (s - au) / (av - au))); return [u[0] + (v[0] - u[0]) * k, u[1] + (v[1] - u[1]) * k]; };
    for (const e of [at(Math.min(hi, Math.max(lo, au))), at(Math.min(hi, Math.max(lo, av)))]) {
      const deep = -((e[0] - p[0]) * n[0] + (e[1] - p[1]) * n[1]);
      if (deep > 0) list.push(contact(a, b, e, flip ? -n[0] : n[0], flip ? -n[1] : n[1], deep));
    }
  }
  function contact(a, b, p, nx, ny, deep) {         // the normal points from a to b; b may be null for a wall, which then pushes on a
    const ax = p[0] - a.x, ay = p[1] - a.y, bx = b ? p[0] - b.x : 0, by = b ? p[1] - b.y : 0, im = a.im + (b ? b.im : 0);
    const an = ax * ny - ay * nx, bn = bx * ny - by * nx, at = ax * nx + ay * ny, bt = bx * nx + by * ny;
    const c = { a, b, ax, ay, bx, by, nx, ny, kn: 1 / (im + an * an * a.ii + (b ? bn * bn * b.ii : 0)), kt: 1 / (im + at * at * a.ii + (b ? bt * bt * b.ii : 0)), pn: 0, pt: 0, want: 0 };
    const hit = speed(c, nx, ny);
    c.want = Math.min(260, Math.max(0, deep - .6) * 14) + (hit < -90 ? -hit * .28 : 0);
    return c;
  }
  const speed = (c, x, y) => {
    const a = c.a, b = c.b;
    return ((b ? b.vx - b.w * c.by : 0) - a.vx + a.w * c.ay) * x + ((b ? b.vy + b.w * c.bx : 0) - a.vy - a.w * c.ax) * y;
  };
  function push(c, x, y, p) {
    const a = c.a, b = c.b;
    a.vx -= x * p * a.im; a.vy -= y * p * a.im; a.w -= (c.ax * y - c.ay * x) * p * a.ii;
    if (b) { b.vx += x * p * b.im; b.vy += y * p * b.im; b.w += (c.bx * y - c.by * x) * p * b.ii; }
  }

  function step(tilt, weight) {
    const list = [], thick = weight ? 1 : .9985;
    for (const b of bodies) { b.vx *= thick; b.vy = b.vy * thick + PULL * weight * STEP; b.vx += PULL * (weight ? .7 : .12) * tilt * STEP; b.touching = 0; turnOut(b); }
    if (held) {                                     // hangs from the pointer by the spot where it was picked up
      const b = held.body, c = Math.cos(b.a), s = Math.sin(b.a), rx = held.x * c - held.y * s, ry = held.x * s + held.y * c;
      for (const [x, y, gap] of [[1, 0, held.px - b.x - rx], [0, 1, held.py - b.y - ry]]) {
        const arm = rx * y - ry * x, v = (b.vx - b.w * ry) * x + (b.vy + b.w * rx) * y, p = (Math.max(-3600, Math.min(3600, gap * 16)) - v) * .55 / (b.im + arm * arm * b.ii);
        b.vx += x * p * b.im; b.vy += y * p * b.im; b.w += arm * p * b.ii;
      }
      b.w *= .985;
    }
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      for (let j = i + 1; j < bodies.length; j++) { const b = bodies[j], r = a.r + b.r; if (Math.abs(a.x - b.x) < r && Math.abs(a.y - b.y) < r) touch(a, b, list); }
      if (a.y + a.r > H || a.y < a.r || a.x < a.r || a.x + a.r > W) for (const p of a.pts) {
        if (p[1] > H) list.push(contact(a, null, p, 0, 1, p[1] - H)); else if (p[1] < 0) list.push(contact(a, null, p, 0, -1, -p[1]));
        if (p[0] < 0) list.push(contact(a, null, p, -1, 0, -p[0])); else if (p[0] > W) list.push(contact(a, null, p, 1, 0, p[0] - W));
      }
    }
    for (let k = 0; k < ROUNDS; k++) for (const c of list) {
      const was = c.pn; c.pn = Math.max(0, was + (c.want - speed(c, c.nx, c.ny)) * c.kn); push(c, c.nx, c.ny, c.pn - was);
      const old = c.pt, most = c.pn * .5; c.pt = Math.max(-most, Math.min(most, old - speed(c, -c.ny, c.nx) * c.kt)); push(c, -c.ny, c.nx, c.pt - old);
    }
    for (const c of list) { c.a.touching = 1; if (c.b) c.b.touching = 1; }
    let knock = 0;
    for (const b of bodies) {
      const calm = weight && b.touching && Math.abs(b.vx) + Math.abs(b.vy) + Math.abs(b.w) * b.r < 34 ? .82 : .9996;      // comes to rest instead of trembling
      b.vx *= calm; b.vy *= calm; b.w *= calm * .999;
      b.w = Math.max(-14, Math.min(14, b.w)); b.x += b.vx * STEP; b.y += b.vy * STEP; b.a += b.w * STEP;
      if (b.x < -200 || b.x > W + 200 || b.y > H + 300) { b.x = Math.max(b.r, Math.min(W - b.r, b.x)); b.y = H - b.r; b.vx = b.vy = 0; }
    }
    for (const c of list) if (c.pn / c.a.mass > 200) knock = Math.max(knock, c.pn);
    return knock;
  }

  /* ---------- what falls ---------- */
  const box = r => [[r.left, r.top], [r.right, r.top], [r.right, r.bottom], [r.left, r.bottom]];
  const round = r => Array.from({ length: 9 }, (_, i) => { const a = i / 9 * Math.PI * 2; return [(r.left + r.right) / 2 + Math.cos(a) * r.width / 2, (r.top + r.bottom) / 2 + Math.sin(a) * r.height / 2]; });
  function element(el, shape = 'text') {
    let r = el.getBoundingClientRect(); const own = r;
    if (!r.width || !r.height) return;
    if (shape === 'text') { const range = document.createRange(); range.selectNodeContents(el); const t = range.getBoundingClientRect(); if (t.width) r = t; }
    const b = body(shape === 'round' ? round(r) : box(r), (x, y, a) => { el.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) rotate(${a.toFixed(4)}rad)`; });
    el.style.transformOrigin = `${b.x0 - own.left}px ${b.y0 - own.top}px`; el.style.willChange = 'transform';
    b.el = el; bodies.push(b);
  }
  function words(p) {                               // each word of the sentence falls by itself
    if (!p.dataset.split) { p.dataset.split = 1; p.replaceChildren(...p.textContent.split(' ').flatMap((w, i) => { const s = document.createElement('span'); s.textContent = w; s.style.display = 'inline-block'; return i ? [' ', s] : [s]; })); }
    return [...p.querySelectorAll('span')];
  }
  function slices(wave) {                           // the waveform breaks into planks
    const canvas = wave.querySelector('canvas'), r = canvas.getBoundingClientRect(), n = Math.max(3, Math.round(r.width / 120)), k = canvas.width / r.width;
    for (let i = 0; i < n; i++) {
      const part = document.createElement('canvas'), a = Math.round(r.width * i / n / 5) * 5, b = i === n - 1 ? r.width : Math.round(r.width * (i + 1) / n / 5) * 5;
      part.width = Math.round((b - a) * k); part.height = canvas.height; part.getContext('2d').drawImage(canvas, -a * k, 0);
      part.className = 'plank'; part.style.cssText = `left:${a}px;right:auto;width:${b - a}px`;
      wave.append(part); spares.push(part); element(part, 'box');
    }
  }

  return {
    get on() { return on; },
    start() {
      ({ clientWidth: W } = document.documentElement); H = innerHeight; bodies = []; tape = []; owed = clock = 0; held = null; on = true;
      main.classList.add('loose');
      const all = s => [...main.querySelectorAll(s)];
      if (!document.body.classList.contains('cinema')) {
        element(main.querySelector('.who img'), 'round'); element(main.querySelector('.who p')); all('.links > *').forEach(el => element(el));
        words(main.querySelector('.bio')).forEach(el => element(el));
        element(main.querySelector('.play'), 'round'); element(main.querySelector('.song')); element(main.querySelector('.time'));
        slices(main.querySelector('.wave')); all('.track').forEach(el => element(el)); all('.controls button svg').forEach(el => element(el, 'box'));
        const v = main.querySelector('#volume'); if (!v.hidden) element(v, 'box');
      }
      for (const l of scene.letters) {
        const b = body(scene.hull(l), (x, y, a) => { l.body = a || x || y ? { x: b.x0 + x, y: b.y0 + y, a, x0: b.x0, y0: b.y0 } : null; });
        b.letter = l; bodies.push(b);
      }
      for (const b of bodies) { const up = b.y0 > H * .3; b.vx = (Math.random() - .5) * 190; b.vy = (up ? -1 : .7) * (70 + Math.random() * (b.letter ? 120 : 190)); b.w = (Math.random() - .5) * (b.letter ? 1.5 : 3.4); }
    },
    /** Lets things fall. Returns how hard something just landed. */
    fall(dt, tilt = 0, weight = 1) {
      owed = Math.min(owed + dt / 1000, .05); let knock = 0;
      while (owed >= STEP) { knock = Math.max(knock, step(tilt, weight)); owed -= STEP; }
      clock += dt; tape.push({ t: clock, at: Float32Array.from(bodies.flatMap(b => [b.x - b.x0, b.y - b.y0, b.a])) });
      for (const b of bodies) b.put(b.x - b.x0, b.y - b.y0, b.a);
      return knock;
    },
    /** Gravity is back, all at once. */
    slam() { for (const b of bodies) { b.vy += 700; b.w += (Math.random() - .5) * 3; } },
    /** The floor jumps. */
    kick(power) { for (const b of bodies) { const near = Math.min(1, Math.max(.25, (b.y / H - .3) * 1.8)); b.vy -= (760 + Math.random() * 420) * power * near; b.vx += (Math.random() - .5) * 420 * power; b.w += (Math.random() - .5) * (b.letter ? 5 : 12) * power; } },
    /** k: 0 is the end of the recording, 1 its start. */
    rewind(k) {
      if (held) held = null;
      if (!tape.length) return;
      const t = clock * (1 - k); let i = tape.length - 1; while (i > 0 && tape[i].t > t) i--;
      const at = k >= 1 ? null : tape[i].at;
      bodies.forEach((b, n) => at ? b.put(at[n * 3], at[n * 3 + 1], at[n * 3 + 2]) : b.put(0, 0, 0));
    },
    grab(x, y) {
      for (const b of bodies) turnOut(b);
      const over = bodies.filter(b => b.pts.every((p, i) => (x - p[0]) * b.out[i][0] + (y - p[1]) * b.out[i][1] < 6)).sort((a, b) => a.r - b.r)[0];
      if (!over) { for (const b of bodies) { const dx = b.x - x, dy = b.y - y, d = Math.hypot(dx, dy) + 40, k = 1500 * Math.exp(-d / 230); b.vx += dx / d * k; b.vy += dy / d * k - k * .5; b.w += (Math.random() - .5) * k * .01; } return false; }
      const c = Math.cos(over.a), s = Math.sin(over.a), dx = x - over.x, dy = y - over.y;
      held = { body: over, x: dx * c + dy * s, y: -dx * s + dy * c, px: x, py: y }; return true;
    },
    drag(x, y) { if (held) { held.px = x; held.py = y; } return !!held; },
    release() { const was = !!held; held = null; return was; },
    stop() {
      on = false; held = null; main.classList.remove('loose');
      for (const b of bodies) { if (b.letter) b.letter.body = null; else b.el.style.transform = b.el.style.transformOrigin = b.el.style.willChange = ''; }
      spares.forEach(s => s.remove()); spares = []; bodies = []; tape = [];
    },
  };
};
