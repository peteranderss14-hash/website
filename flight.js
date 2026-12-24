/* The one endless shot of cinema mode (trip.js draws it, float.js moves the blocks). Nobody has to do anything: the picture gets depth and the camera
   drifts into it, leaves it, crosses the sea, is swallowed by a breaking wave, comes up in a storm and flies through the torn sky back into the page.
   Any touch brings it home at once. Everything is counted in beats, and it leaves at a moment that puts a drop of the song on one of the three big hits.
   There are no cuts: the camera follows one curve, and everything that changes does so along a curve, on a spring or by its own weight. */
'use strict';

window.createFlight = ({ trip, app }) => {
  const { sin, exp, log, min, max, atan2, hypot, abs, floor, random, sign } = Math;
  const clamp = (x, a = 0, b = 1) => max(a, min(b, x)), mix = (a, b, k) => a + (b - a) * k;
  const ease = (a, b, x) => { const k = clamp((x - a) / (b - a)); return k * k * k * (k * (k * 6 - 15) + 10); };      // starts and stops without any jolt
  const { PAGE } = trip, FOV = .42, LEAD = 12, HOME = [PAGE.x, PAGE.y, PAGE.z + PAGE.half / FOV], BEAT = 760;      // HOME: from here the page fills the view exactly. LEAD: how many beats it spends inside the picture before it leaves the page
  const CRASH = 28, SURFACE = 36, TEAR = 57, LAND = 63, END = 64, HITS = [CRASH, SURFACE, 58];
  const BIG = 28, BASE = -109, SLOWLY = Math.sqrt(BIG / 9.81), LANDS = 27.75, WAVE = BEAT / 1000 / SLOWLY;      // the breaking wave: metres per unit, where its water was at rest, seconds per unit, when its lip comes down, units per beat

  /* ---------- the path: beat, where the camera is, what it looks at ---------- */
  const PATH = [
    [-LEAD, HOME, [0, 31, -135]], [-9.2, [2.6, 31, -38], [.4, 31, -135]], [-5.6, [7.2, 30, -51], [0, 31, -135]], [-1.8, [-7, 31.8, -46], [0, 31, -135]], [1.4, [-2.4, 31, -30], [0, 31, -110]], [4, [0, 29, -13], [0, 30, -100]], [6.6, [.3, 21.5, 4.5], [0, 23, -92]], [9.2, [.4, 11.5, 17.5], [0, 12.5, -66]], [12.2, [0, 4.6, 24.5], [0, 5.4, -30]], [16, [-9, 2.5, 18.5], [-1.2, 3.0, -14]],
    [20, [-3, 2.3, 14.5], [1.6, 3.2, -14]], [23, [3.6, 2.6, 21], [.8, 4.4, -20]], [25.5, [1.6, 2.7, 26], [0, 8.5, -10]], [27.4, [0, 2.5, 25.4], [0, 12.5, -2]], [28.4, [0, 0, 24.6], [0, 4.5, -3]],
    [30.5, [0, -7.4, 24], [0, -6.0, -4]], [33, [-.8, -10.4, 20], [0, -7.0, -4]], [35, [0, -5.5, 20.5], [0, -1.5, -4]], [36.2, [0, 1.7, 23.5], [0, 2.6, -5]], [38.6, [0, 7.0, 26.5], [0, 2.6, -8]],
    [42.5, [3.4, 4.0, 26.5], [0, 4.2, -20]], [47.5, [-8.5, 3.4, 18.5], [-.6, 4.6, -20]], [52.5, [5.6, 3.3, 19.5], [.4, 7.6, -26]], [56.5, [.6, 4.0, 24], [0, 14, -50]], [59.5, [0, 11, 12], [0, 26, -95]], [62, [0, 27, -18], [0, 31, -100]], [END, HOME, [0, 31, -100]],
  ];
  function curve(ys) {                             // one line through all points whose speed and bend never jump (a natural cubic spline)
    const xs = PATH.map(p => p[0]), n = xs.length, m = new Array(n).fill(0), c = new Array(n).fill(0), d = new Array(n).fill(0);
    for (let i = 1; i < n - 1; i++) { const a = xs[i] - xs[i - 1], b = xs[i + 1] - xs[i], w = 2 * (a + b) - a * c[i - 1]; c[i] = b / w; d[i] = (6 * ((ys[i + 1] - ys[i]) / b - (ys[i] - ys[i - 1]) / a) - a * d[i - 1]) / w; }
    for (let i = n - 2; i > 0; i--) m[i] = d[i] - c[i] * m[i + 1];
    return x => { let i = 0; while (i < n - 2 && xs[i + 1] < x) i++; const h = xs[i + 1] - xs[i], a = (xs[i + 1] - x) / h, b = 1 - a; return a * ys[i] + b * ys[i + 1] + ((a ** 3 - a) * m[i] + (b ** 3 - b) * m[i + 1]) * h * h / 6; };
  }
  const LINES = [1, 2].map(j => [0, 1, 2].map(c => curve(PATH.map(p => p[j][c]))));

  /* ---------- lightning ---------- */
  const bolts = new Float32Array(12); let ribbons = null, fresh = false, flash = 0, struck = null;
  function strike(power, near) {
    const x = near ? (random() - .5) * 30 : (random() - .5) * 170, z = near ? -16 - random() * 14 : -70 - random() * 70, top = (near ? 60 : 85) * (innerHeight > innerWidth ? 2.2 : 1), lines = [];
    const fork = (a, b, wide, depth) => {         // halves the way again and again, each time a little off
      let pts = [a, b]; for (let r = hypot(a[0] - b[0], a[1] - b[1]) * .13; pts.length < 60; r *= .56) pts = pts.flatMap((p, i) => i ? [[(p[0] + pts[i - 1][0]) / 2 + (random() - .5) * r * 2, (p[1] + pts[i - 1][1]) / 2 + (random() - .5) * r, (p[2] + pts[i - 1][2]) / 2 + (random() - .5) * r], p] : [p]);
      pts.forEach((p, i) => { if (i) lines.push(...pts[i - 1], wide * (1 - .75 * depth * (i - 1) / pts.length), ...p, wide * (1 - .75 * depth * i / pts.length)); if (depth < 1 && i > 6 && random() < .085) fork(p, [p[0] + (random() - .5) * 34, p[1] - 8 - random() * 22, p[2] + (random() - .5) * 14], wide * .42, 1); });
    };
    fork([x + (random() - .5) * 26, top, z], [x, -1, z], 1, 0); ribbons = new Float32Array(lines); fresh = true; struck = { power, age: 0, glow: [0, 1].map(() => bolts[3]) };
    const l = hypot(x, 34, z - 24); bolts.set([x / l, 34 / l, (z - 24) / l], 0); bolts.set([-.4 * sign(x || 1), .32, -.86], 4); app.thunder?.(power, hypot(x, z - 24));
  }

  /* ---------- what is going on ---------- */
  let on = false, zero = null, b = 0, rate = 1 / BEAT, before = null, last = -99, home = 0, going = false, swell = 0, bass = 0, soft = 0, time = 0, drift = 0, hit = 0, knock = 0, deep = 0, below = false, water = 0, lift = 0, line = -1, tilt = [0, 0], cross = null, s = null, slow = 0, frames = 0, gear = 0, warmed = 0, tired = false, sheet = 0, fell = false, sag = 0, sagging = 0;
  const look = { x: 0, y: 0, u: 0, v: 0 }, burst = new Float32Array(64), hits = new Float32Array(16), hold = new Float32Array(7), ride = [0, 0, 0]; let floats = null, eyeWas = null;
  /** Throws water up: where, how fast it goes out and up, over what width, and how much of it. */
  function throwUp(x, y, z, out, wide, up, much) { let k = 0; for (let i = 0; i < 8; i++) if (burst[i * 8 + 3] > burst[k * 8 + 3]) k = i; burst.set([x, y, z, 0, out, wide, up, much], k * 8); }
  const press = (x, z, wide, force) => { let k = 0; for (let i = 0; i < 4; i++) if (!hits[i * 4 + 3]) { k = i; break; } hits.set([x, z, wide, force], k * 4); };      // a dent in the pond, from which rings run out
  function tell(what, x, y, z, power, wide = 1) {
    if (what === 'out') { throwUp(x, y, z, .9 + 1.5 * power, wide * .5, 2.4 + 4.6 * power, .35 + .65 * power); press(x, z, wide * .55, -2.2 * power); }
    if (what === 'slam') { throwUp(x, y, z, 1.2 + 1.9 * power, wide * .55, 1.4 + 2.6 * power, .25 + .5 * power); press(x, z, wide * .6, 2.4 * power); }
    if (what === 'knock') app.clank?.(power);
  }
  /** The next good moment to leave, in beats of the song: on a bar, and if possible so that a drop falls on a big hit. */
  function leaveAt(pos, drops) {
    const first = Math.ceil((pos + .5) / 4) * 4; let best = null;
    for (const d of drops || []) for (const h of HITS) { const at = d - h - LEAD; if (at >= pos + .5 && at < first + 13 && (best === null || at < best)) best = at; }
    return best ?? first;
  }
  function begin(from = -LEAD) {
    floats ??= createFloats(trip); half = max(...trip.blocks.row.map(l => abs(l.x) + l.wide / 2)); floats.reset(); trip.calm(); on = true; going = fell = false; home = 0; b = from; last = floor(from); before = null; time = 40; drift = 0; line = -1; tilt = [0, 0]; cross = null; hit = knock = deep = water = lift = bass = soft = swell = flash = sheet = sag = sagging = 0; below = false; ribbons = struck = eyeWas = null;
    hold.fill(1); bolts.fill(0); hits.fill(0); burst.fill(0); for (let i = 0; i < 4; i++) hits[i * 4 + 2] = 1; for (let i = 0; i < 8; i++) burst[i * 8 + 3] = 9; ride.fill(0); Object.assign(look, { x: 0, y: 0, u: 0, v: 0 });
  }
  let half = 0; const wider = () => clamp(.50 * innerHeight / innerWidth, FOV, 1.08);      // half the width of the name; how wide the lens is
  const GLIDE = 1150;                              // how long the way home takes
  const follow = (now, to, ms, dt) => now + (to - now) * (1 - exp(-dt / ms));

  function state(dt) {
    const sec = dt / 1000, aim = app.aim(), loud = app.loud(), low = (loud[0] + loud[1] + loud[2]) / 3;
    look.u = follow(look.u, aim.x, 380, dt); look.v = follow(look.v, aim.y, 380, dt); look.x = follow(look.x, look.u, 380, dt); look.y = follow(look.y, look.v, 380, dt);
    soft = follow(soft, low, low > soft ? 70 : 340, dt); bass = follow(bass, soft, 60, dt); swell = follow(swell, bass, 900, dt); time += sec;
    const storm = ease(SURFACE - 7, SURFACE, b) * (1 - ease(TEAR + 1, LAND - 1.5, b)); drift += sec * (1 + 2.5 * storm);
    knock *= exp(-dt / 260); hit = follow(hit, knock, 55, dt); sheet *= exp(-dt / 900); for (let i = 0; i < 8; i++) burst[i * 8 + 3] = min(9, burst[i * 8 + 3] + sec);
    if (struck) { struck.age += dt; const up = 1 - exp(-struck.age / 26); flash = struck.power * up * exp(-struck.age / 230); bolts[3] = max(flash, struck.glow[0] * exp(-struck.age / 200) * .6); bolts[7] = bolts[3] * .35; }
    if (floor(b) !== last) { const n = last = floor(b); if (storm > .9 && b < TEAR && n % 2 === 0) self.strike(n % 4 === 2 ? .55 : 1, n % 8 === 0); if (n === 21 || n === 23 || n === 25) self.strike((n - 17) / 8, false); }      // on every beat
    const free = ease(1, 6, b) * (1 - ease(TEAR, LAND - 1, b)), held = ease(-LEAD, -LEAD + 4, b) * (1 - ease(-2, 2, b)), away = ease(-LEAD, -LEAD + 1.5, b) * (1 - ease(LAND - 4.5, LAND, b));
    const eye = LINES[0].map((f, c) => mix(HOME[c], f(b), away)), to = LINES[1].map((f, c) => mix([0, 31, -135][c], f(b), away));
    // on narrow screens it stays far enough back for the whole name
    const wideness = wider() * innerWidth / innerHeight, back = half * 1.13 / wideness - eye[2]; eye[2] += clamp((.74 - wideness) / .16) * ease(9, 14, b) * (1 - ease(54, 58, b)) * (back > 20 ? back : .6 * log(1 + exp(back / .6)));
    eye[0] += (look.x * .8 + .12 * sin(time * .71)) * free + look.x * 2.6 * held; eye[1] += .09 * sin(time * .93 + 1) * free - look.y * 1.6 * held;
    const out = { time, drift, storm, swell: 1 + .22 * swell, giant: [trip.breaker.end + (b - LANDS) * WAVE, ease(12, 20, b) * (1 - ease(CRASH + 2, CRASH + 6, b)), BASE, BIG], tide: WAVE * rate * 1000 }; out.gains = trip.gains(out);
    // the camera rides the waves instead of dipping into them, except where it is meant to go under; the breaking wave first draws the water away from under it
    const [big] = trip.surge(out, eye[0], eye[2]); sagging = follow(sagging, clamp(big, -9, 3) * ease(17, 24, b) * (1 - ease(LANDS - .5, CRASH + .7, b)), 85, dt); sag = follow(sag, sagging, 85, dt); eye[1] += sag; to[1] += sag * .7;
    const dry = 1 - ease(CRASH - 1.5, CRASH - .3, b) * (1 - ease(SURFACE + .8, SURFACE + 3, b)); water = follow(water, trip.water({ ...out, giant: [0, 0, 0, 1] }, eye[0], eye[2])[0], 260, dt); const need = water + 1.15 - eye[1] + (b > 17 && b < CRASH ? clamp(big, -9, 3) : 0); lift = follow(lift, (need > 0 ? need + .25 * exp(-need * 4) : .25 * exp(need * 4)) * dry * free, 160, dt); eye[1] += lift;
    // the blocks: held in the deep until they are let go one after the other, taken down by the wave, let go again
    for (let i = 0; i < 7; i++) hold[i] = max(1 - ease(8.2 + i * .34, 8.6 + i * .34, b), ease(CRASH + .5, CRASH + 1.6, b) * (1 - ease(SURFACE - 1.55 + i * .11, SURFACE - 1.25 + i * .11, b)));
    if (b > 5 && b < LAND) floats.step(out, dt, hold, tell); if (!fell && b > LANDS) { fell = true; if (b < CRASH + 1) for (const x of [-9, 0, 9]) throwUp(x, eye[1] - 1.5, 28, 3.6, 5, 7, 1); }
    if (eyeWas && dt > 0) for (let c = 0; c < 3; c++) ride[c] = follow(ride[c], clamp((eye[c] - eyeWas[c]) / sec, -30, 30), 60, dt); eyeWas = [...eye]; let busy = false; for (let i = 0; i < 8; i++) busy ||= burst[i * 8 + 3] < 3.2;
    const dx = eye[0] - to[0], dz = eye[2] - to[2];
    return { ...out, eye, deep, line, tilt, ride, veil: ease(CRASH - .42, CRASH + .06, b) * (1 - ease(CRASH + 1.0, CRASH + 3.4, b)), yaw: atan2(dx, dz) - look.x * .09 * free, pitch: atan2(to[1] - eye[1], hypot(dx, dz)) - look.y * .055 * free, roll: (.030 * sin(b * .19) + .014 * storm * sin(time * .8)) * free, fov: mix(FOV, wider(), ease(1.5, 10, b) * (1 - ease(TEAR + .5, LAND - .6, b))),      // upright phones see wider, or the name wouldn't fit
      on: ease(-LEAD, -LEAD + 1, b) * (1 - ease(LAND, END, b)), inside: ease(-LEAD, -LEAD + 4.5, b) * (1 - ease(4, 9, b)) + ease(TEAR + 1.5, TEAR + 3.5, b) * (1 - ease(LAND - 1, END - .2, b)), melt: .9 * ease(.9, 10, b) * (1 - ease(TEAR + 1.5, LAND - .4, b)), tear: b > TEAR - 2 ? ease(TEAR - 2, LAND - 1, b) : 0, gulp: ease(CRASH - .7, CRASH - .1, b) * (1 - ease(CRASH + .5, CRASH + 1.2, b)), bass: bass * .7, lit: 0, gain: 1.12 + .06 * bass, hit: hit * .5, fade: 1,
      fizz: ease(CRASH - .5, CRASH + .1, b) * (1 - ease(CRASH + .8, CRASH + 6.5, b)) * .95 + .25 * ease(SURFACE - 1.6, SURFACE - .6, b) * (1 - ease(SURFACE, SURFACE + 1, b)), churn: 0, sheet, spots: storm * (1 - deep) * (1 - ease(TEAR + 1, TEAR + 3, b)), sea: b > -1 ? 1 : 0,
      rush: .10 * hit + .7 * ease(TEAR + 1, TEAR + 3.4, b) * (1 - ease(LAND - 2.6, LAND - .3, b)), name: b > 6.5, body: floats.body, damp: floats.damp, pace: floats.pace, pour: floats.pour, legs: floats.legs, sizes: floats.sizes, wetting: max(...floats.pour) * (b > 8 ? 1 : 0), burst, busy, hits, bolt: bolts, flash, ribbons, fresh };
  }

  /** Where the water line runs over the lens, for the place the camera has ended up at. It never moves faster than the eye can follow. */
  function dip(s, dt) {
    const [h, slopeX, slopeZ] = trip.water(s, s.eye[0], s.eye[2]), sunk = h - s.eye[1]; tilt = [clamp(slopeX, -.8, .8), clamp(slopeZ, -.8, .8)]; deep = follow(deep, clamp(sunk / 1.4 + .3), 150, dt); line += clamp(clamp(sunk, -.8, .8) - line, -.0045 * dt, .0045 * dt);
    if (sunk > .05 !== below && abs(sunk) > .05) { below = sunk > .05; knock = 1; app.under?.(below); app.punch?.(below ? 'crash' : 'burst'); if (!below) sheet = 1; if (!below && !going && b > SURFACE - 3 && b < SURFACE + 3) self.strike(1, false); }
    return Object.assign(s, { deep, line, tilt, sheet, lit: (.42 + .7 * bass) * deep, ribbons, fresh });
  }
  /** On the way home: between which moments (0 to 1) the camera meets the water, so that the deep can close around it just then. */
  function meets() {
    const from = s.eye, o = { ...s }; let was = null, first = -1, final = -1;
    for (let h = 0; h <= 1; h += .02) {
      const k = ease(0, 1, h), e = HOME.map((v, i) => mix(from[i], v, k)); o.giant = [s.giant[0] + h * GLIDE / 1000 * s.tide * .5, s.giant[1] * (1 - ease(0, .5, h)), BASE, BIG]; o.time = s.time + h * GLIDE / 1000; const now = trip.wetAt(o, ...e);
      if (was !== null && now !== was) { if (first < 0) first = h; final = h; } was = now;
    }
    return first < 0 ? null : [max(.15, first - .07), min(.8, final + .07)];
  }

  const self = {
    get on() { return on; }, get beat() { return b; }, get leaving() { return going; }, get under() { return on && below; }, get gear() { return gear; }, get shade() { return on && s ? 1 - s.on : 1; }, get warmed() { return warmed > 3; }, get tired() { return tired; }, leaveAt, strike,
    /** Draws a few moments out of sight, so that nothing has to be built or loaded once it is on. Call until `warmed`. */
    warm(now, flat) {
      if (on) return false; const at = [-6, 14, 30, 45][warmed]; begin(at); const under = app.under; app.under = null; s = state(16); app.thunder = null; if (warmed === 3) { strike(1, true); throwUp(0, 1, 0, 2, 2, 5, 1); Object.assign(s, { ribbons, fresh, flash: 1, tear: .1, busy: true, wetting: 1 }); fresh = false; } else dip(s, 16); trip.draw(s, flat, now, 0, 0, true); app.under = under; on = false; s = null; return ++warmed > 3;
    },
    /** Leaves the page. at: on which beat of the song, or null when no music plays. */
    start(at) { begin(); zero = at === null ? null : at + LEAD; },
    /** Back to the page, wherever it is: the flight goes on underneath while the page takes over, so even this has no jolt. */
    home() {
      if (!on || going) return; going = true; cross = s && (b > 24.5 && b < CRASH + .6 ? [.12, .60] : meets());      // under the breaking wave the water simply closes around the camera
    },
    stop() { if (on && below) app.under?.(false); on = false; s = null; },
    hit(power) { if (on && !below && b > 11 && b < 25) press((random() - .5) * 20, 4 + random() * 6, .8, 1.6 * power); },
    /** One frame. pos: where the song is, in beats, or null. cut: which shot of the video is on. Gives false when the camera is back on the page. */
    frame(now, dt, pos, flat, cut = 0) {
      // its own even clock, gently pulled towards the music: the player's clock comes in little steps
      if (pos !== null) { if (before !== null && pos > before && pos - before < .5) rate = follow(rate, clamp((pos - before) / dt, .5 / BEAT, 2 / BEAT), 1500, dt); before = pos; if (zero === null || abs(pos - zero - b) > 1.5) zero = Math.round(pos - b); } else { before = null; zero = null; }
      const run = going ? 1 - ease(0, .45, home) : 1; b += dt * rate * run; if (zero !== null && !going) b += clamp((pos - zero - b) * (1 - exp(-dt / 500)), -.6 * dt * rate, 1.5 * dt * rate);
      s = state(dt);
      if (going) {
        home = min(1, home + dt / GLIDE); const k = ease(0, 1, home), l = (x, y) => mix(x, y, k);
        Object.assign(s, { eye: s.eye.map((v, i) => l(v, HOME[i])), yaw: l(s.yaw, 0), pitch: l(s.pitch, 0), roll: l(s.roll, 0), fov: l(s.fov, FOV), storm: s.storm * (1 - ease(0, .8, home)), melt: s.melt * (1 - ease(.1, .92, home)), tear: s.tear * (1 - ease(.5, .95, home)), on: s.on * (1 - ease(.74, 1, home)), rush: max(s.rush * (1 - k), .8 * sin(3.1416 * k)), giant: [s.giant[0], s.giant[1] * (1 - ease(0, .5, home)), BASE, BIG], fizz: s.fizz * (1 - ease(.3, .8, home)), spots: s.spots * (1 - ease(.2, .7, home)), inside: l(s.inside, 0), sea: s.on > .001 ? 1 : 0, lit: l(s.lit, 0), gulp: s.gulp * (1 - ease(0, .3, home)), veil: !cross ? s.veil * (1 - ease(0, .3, home)) : max(s.veil * (1 - ease(cross[1], cross[1] + .28, home)), mix(s.veil, 1, ease(max(0, cross[0] - .17), cross[0], home)) * (1 - ease(cross[1], min(1, cross[1] + .28), home))) });
        if (home >= 1) { self.stop(); return false; }
      } else if (b >= END) { self.stop(); return false; }
      dip(s, dt); trip.draw(s, flat, now, dt, cut); fresh = s.fresh;
      if (dt < 49) { slow = slow ? mix(slow, dt, .03) : dt; if (++frames > 90 && slow > 24) { frames = 0; if (gear < 2) { gear++; trip.detail = 2 - gear; app.lighter?.(gear); } else if (slow > 34) { tired = true; self.home(); } slow = 0; } }
      return true;
    },
    /** Shows a certain beat, for trying things out. */
    seek(x) { begin(x); zero = null; if (x > 9) for (let i = 0; i < 240; i++) { b = x - (240 - i) * .0219; state(16.6667); } b = x; last = floor(x); }, state: () => s,
  };
  return self;
};
