/* The layer between the video and the page: the lettering, the snow, and the camera moves.
   Everything is drawn on one canvas so snow can settle on the letters and the letters can become windows. */
'use strict';

window.createScene = (canvas, { name, font, ink = '#f3ecdc', night = '#0b0c08' }) => {
  const ctx = canvas.getContext('2d');
  const TALL = .74;          // height of the tallest letter, in ems
  const COL = 3;             // snow is tracked in columns this many pixels wide
  const GLOW = 1.5;          // how much brighter the video gets while it is only visible through the letters
  const FLY = 1500, COVER = 170, HOLD = 760, BURST = 560;
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const mix = (a, b, k) => a + (b - a) * k;
  const rand = (a, b) => a + Math.random() * (b - a);

  let W = 1, H = 1, dpr = 1, size = 100, left = 0, pad = 0, rest = 1.3, reach = 1, deep = 12;
  let pageGround = 0, enterGround = 0, lowGround = 0, ground = 0;
  let sunk = false, sunkSince = -1e9;                // cinema mode: the name rests at the bottom of the screen
  let mode = 'enter', since = 0, riseFrom = -1e9, still = false, done = {};
  let snowing = true, amount = 1;

  const letters = [...name].map(char => ({
    char, x: 0, wide: 0, top: null, snow: null, hole: null, stem: null,
    push: 0, rise: 1, speed: 0, tall: 1,           // music and standing up
    pull: 0, pullV: 0, lean: 0, leanV: 0, held: null, sink: 0, sinkV: 0,
  }));

  /* ---------- measuring: read each glyph's outline from its pixels ---------- */
  const pad2d = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  function scan(l) {
    const w = Math.ceil(l.wide + pad * 2), h = Math.ceil(size * 1.1), base = Math.round(size * .85);
    pad2d.canvas.width = w; pad2d.canvas.height = h;
    pad2d.font = `800 ${size}px ${font}`;
    pad2d.fillText(l.char, pad, base);
    const px = pad2d.getImageData(0, 0, w, h).data, solid = i => px[i * 4 + 3] > 120;

    const cols = Math.ceil(w / COL);
    l.top = new Float32Array(cols);
    if (!l.snow || l.snow.length !== cols) l.snow = new Float32Array(cols);
    for (let c = 0; c < cols; c++) {
      const x = Math.min(w - 1, Math.round((c + .5) * COL));
      for (let y = 0; y < base; y++) if (solid(y * w + x)) { l.top[c] = base - y; break; }
    }

    // Holes: background that can't be reached from the outside, like the middle of an "o".
    const seen = new Uint8Array(w * h), todo = [0];
    seen[0] = 1;
    while (todo.length) {
      const i = todo.pop(), x = i % w;
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (j >= 0 && j < w * h && !seen[j] && !solid(j)) { seen[j] = 1; todo.push(j); }
    }
    let x0 = w, x1 = 0, y0 = h, y1 = 0, n = 0;
    for (let i = 0; i < w * h; i++) if (!seen[i] && px[i * 4 + 3] < 40) {
      const x = i % w, y = (i - x) / w; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    l.hole = n > size * size * .008 ? { x: (x0 + x1) / 2 - pad, y: base - (y0 + y1) / 2, rx: (x1 - x0) / 2, ry: (y1 - y0) / 2 } : null;

    // The tallest solid upright, used as the doorway when the video bursts out of the letters.
    let best = 0; const run = new Float32Array(w);
    for (let x = 0; x < w; x++) { let r = 0; for (let y = 0; y < h; y++) { r = solid(y * w + x) ? r + 1 : 0; if (r > run[x]) run[x] = r; } best = Math.max(best, run[x]); }
    let a = run.findIndex(r => r > best * .94), b = a; while (b < w - 1 && run[b + 1] > best * .94) b++;
    l.stem = { x: (a + b) / 2 - pad, y: best / 2, half: (b - a) / 2, height: best };
  }

  function measure(o) {
    ({ W, H, dpr, left, rest, reach } = o);
    pageGround = o.ground; lowGround = Math.max(o.ground, H - Math.max(left, 28));
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);

    ctx.font = `800 100px ${font}`;
    let x = 0;
    const marks = letters.map(l => { const m = ctx.measureText(l.char); l.x = x; l.wide = m.width; x += m.width - 4.5; return m; });
    const start = -marks[0].actualBoundingBoxLeft, end = marks.length - 1;
    const span = letters[end].x + marks[end].actualBoundingBoxRight - start;
    const was = size;
    size = Math.min(o.width / span * 100, o.maxSize);
    pad = Math.ceil(size * .06); deep = clamp(size * .1, 8, 21);
    letters.forEach(l => { l.x = left + (l.x - start) * size / 100; l.wide *= size / 100; if (was !== size) l.snow = null; scan(l); });

    enterGround = H / 2 + TALL * size * rest * .42;
    if (mode === 'enter' || mode === 'fly') ground = enterGround;
    else ground = pageGround;
    fillSky();
    return { size, top: enterGround - TALL * size * rest, bottom: enterGround };
  }
  const setReach = room => { reach = clamp(room / (TALL * size) - rest, .2, reach); };

  /* ---------- snow ---------- */
  const flake = document.createElement('canvas'); flake.width = flake.height = 64;
  { const f = flake.getContext('2d'), g = f.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, '#fff'); g.addColorStop(.35, '#ffffffd9'); g.addColorStop(1, '#fff0'); f.fillStyle = g; f.fillRect(0, 0, 64, 64); }
  let sky = [], puffs = [], gust = 0;
  function newFlake(f, anywhere) {
    f.x = rand(-40, W + 40); f.y = anywhere ? rand(0, H) : rand(-60, -6);
    f.vx = 0; f.vy = 0; f.swing = rand(0, 6.28);
    return f;
  }
  function fillSky() {
    if (W < 2) return;                              // not measured yet
    const n = snowing ? Math.round(clamp(W * H / 6200, 60, 230) * amount) : 0;
    const make = i => {
      const plane = i % 14 === 0 ? 2 : i % 2;        // 0 far behind, 1 level with the letters, 2 close to the lens
      const r = [rand(.9, 1.8), rand(2, 4.2), rand(7, 15)][plane];
      return newFlake({ plane, r, fall: [rand(26, 46), rand(52, 96), rand(130, 200)][plane], alpha: [rand(.3, .55), rand(.7, 1), rand(.08, .17)][plane] }, true);
    };
    sky = sky.filter(f => f.x < W + 60).slice(0, n);
    while (sky.length < n) sky.push(make(sky.length));
  }
  const foot = l => ground + l.sink * (lowGround - pageGround);      // where this letter stands right now
  const topAt = (l, c) => foot(l) - l.top[c] * l.tall - l.snow[c];
  function land(f, before) {
    for (const l of letters) {
      const c = Math.floor((f.x - l.x + pad) / COL);
      if (c < 0 || c >= l.top.length || !l.top[c] || l.rise < .9) continue;
      const y = topAt(l, c);
      if (before > y + 3 || f.y < y) continue;
      for (let j = -3; j <= 3; j++) if (l.top[c + j]) l.snow[c + j] = Math.min(deep, l.snow[c + j] + f.r * 1.35 * (1 - Math.abs(j) / 4.5));
      return true;
    }
    return false;
  }
  function settle(l) {                              // steep piles slide down, edges crumble
    const n = l.top.length;
    for (let c = 0; c < n; c++) {
      if (!l.top[c] || l.snow[c] <= 0) continue;
      const mine = l.top[c] * l.tall + l.snow[c];
      for (const j of [c - 1, c + 1]) {
        if (!l.top[j]) { if (l.snow[c] > 2) l.snow[c] -= (l.snow[c] - 2) * .12; continue; }
        const drop = mine - (l.top[j] * l.tall + l.snow[j]) - COL * 1.15;
        if (drop > 0) { const m = Math.min(l.snow[c], drop * .22); l.snow[c] -= m; if (drop < 40) l.snow[j] = Math.min(deep, l.snow[j] + m); }
      }
    }
  }
  function shake(l, power) {                        // throw the pile off the top of a letter
    for (let c = 0; c < l.top.length; c += 2) {
      const pile = l.snow[c];
      if (pile < .7) continue;
      if (puffs.length < 420) puffs.push({ x: l.x - pad + c * COL + rand(-2, 2), y: topAt(l, c), r: 1 + pile * rand(.12, .3), vx: rand(-90, 90), vy: -rand(90, 330) * (.5 + power), age: 0, life: rand(.6, 1.25) });
      const keep = 1 - rand(.55, .95) * power;
      l.snow[c] *= keep; if (l.snow[c + 1]) l.snow[c + 1] *= keep;
    }
  }
  function moveSnow(now, dt, pointer) {
    const s = dt / 1000;
    gust += (Math.sin(now / 5200) * 16 + Math.sin(now / 1900) * 7 - gust) * .02;
    const shove = pointer && pointer.speed > .15 ? clamp(pointer.speed, 0, 2.5) : 0;
    for (const f of sky) {
      if (shove) {
        const dx = f.x - pointer.x, dy = f.y - pointer.y, d = dx * dx + dy * dy, r = 130 + f.r * 6;
        if (d < r * r) { const k = (1 - Math.sqrt(d) / r) * shove * 60; f.vx += pointer.vx * k; f.vy += pointer.vy * k; }
      }
      const slow = Math.exp(-s * 2.2);
      f.vx *= slow; f.vy *= slow;
      const before = f.y;
      f.x += (gust * (f.plane + 1) * .6 + Math.sin(now / 900 + f.swing) * 9 + f.vx) * s;
      f.y += (f.fall + f.vy) * s;
      if (f.plane === 1 && land(f, before)) newFlake(f);
      else if (f.y > H + 20) newFlake(f);
      if (f.x > W + 50) f.x = -45; else if (f.x < -50) f.x = W + 45;
    }
    for (const p of puffs) { p.age += s; p.vy += 620 * s; p.vx *= Math.exp(-s * 1.6); p.x += p.vx * s; p.y += p.vy * s; }
    puffs = puffs.filter(p => p.age < p.life && p.y < H + 10);
    letters.forEach(settle);
  }
  function drawFlakes(near) {
    if (still) return;
    const floor = foot(letters[letters.length >> 1]);
    for (const f of sky) {
      if ((f.plane === 2) !== near) continue;
      const low = mode === 'live' ? clamp(1 - (f.y - floor) / (H * .1), .22, 1) : 1;      // keep the player readable
      ctx.globalAlpha = f.alpha * low;
      ctx.drawImage(flake, f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
    }
    ctx.globalAlpha = 1;
  }
  function drawPuffs() {
    for (const p of puffs) { ctx.globalAlpha = Math.min(1, (p.life - p.age) * 3); ctx.drawImage(flake, p.x - p.r, p.y - p.r, p.r * 2, p.r * 2); }
    ctx.globalAlpha = 1;
  }

  /* ---------- drawing the letters through the camera ---------- */
  const lens = { z: 1, ox: 0, oy: 0, cx: 0, cy: 0 };
  function aim(z, ox, oy, cx, cy) { Object.assign(lens, { z, ox, oy, cx, cy }); }
  const flat = () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const world = () => ctx.setTransform(lens.z * dpr, 0, 0, lens.z * dpr, (lens.cx - lens.ox * lens.z) * dpr, (lens.cy - lens.oy * lens.z) * dpr);
  function onLetter(l) {                            // stand at the letter's foot, stretched and leaning
    const z = lens.z * dpr;
    if (l.body) {                                   // it has come loose (gravity.js)
      const { x, y, a, x0, y0 } = l.body, c = Math.cos(a) * dpr, s = Math.sin(a) * dpr;
      ctx.setTransform(c, s, -s, c, x * dpr, y * dpr); ctx.transform(1, 0, -l.lean * l.tall, l.tall, l.x - x0, foot(l) - y0); return;
    }
    ctx.setTransform(z, 0, -l.lean * l.tall * z, l.tall * z,
      (lens.cx + (l.x - lens.ox) * lens.z) * dpr, (lens.cy + (foot(l) - lens.oy) * lens.z) * dpr);
  }
  function onScreen(l) {
    const a = lens.cx + (l.x - pad - lens.ox) * lens.z, b = lens.cx + (l.x + l.wide + pad - lens.ox) * lens.z;
    return b > -80 && a < W + 80;
  }
  const visible = () => letters.filter(l => l.tall > .004 && onScreen(l));
  const loose = l => Math.min(1, Math.abs(l.pull) * 1.5 + Math.abs(l.lean) * 5);
  function drawLetters() {
    ctx.font = `800 ${size}px ${font}`;
    for (const l of visible()) { onLetter(l); ctx.fillText(l.char, 0, 0); }
  }
  const soft = document.createElement('canvas'), softPen = soft.getContext('2d');
  soft.width = 96; soft.height = 54;
  function putBehind(cut, light, amount, tint = .5) {
    flat();
    ctx.globalCompositeOperation = 'source-atop';          // only where there is lettering or snow
    ctx.imageSmoothingQuality = 'high';
    if (light) { ctx.globalAlpha = tint; ctx.drawImage(light, 0, 0, W, H); }      // the shot's own light falls on the name
    if (light && amount > .01) {                             // and the people cast a soft shadow on it
      softPen.globalCompositeOperation = 'copy'; softPen.drawImage(cut, 0, 0, soft.width, soft.height);
      ctx.globalAlpha = .5 * amount; ctx.drawImage(soft, -W * .012, H * .012, W * 1.024, H * 1.024);
    }
    ctx.globalCompositeOperation = 'destination-out'; ctx.globalAlpha = amount;
    ctx.drawImage(cut, 0, 0, W, H);                         // open the letters up where someone stands in front
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  }
  function drawName(which = () => true) {
    ctx.font = `800 ${size}px ${font}`; ctx.lineJoin = 'round';
    for (const l of visible().filter(which).sort((a, b) => loose(a) - loose(b))) {
      onLetter(l);
      const edge = loose(l);
      if (edge > .06) { ctx.strokeStyle = night; ctx.lineWidth = size * .024 * edge; ctx.strokeText(l.char, 0, 0); }
      ctx.fillStyle = ink; ctx.fillText(l.char, 0, 0);
      drawCap(l);
    }
    flat();
  }
  function drawHoles() {
    for (const l of letters) if (l.hole && l.tall > .02 && onScreen(l)) {
      onLetter(l); ctx.beginPath();
      ctx.ellipse(l.hole.x, -l.hole.y, l.hole.rx * 1.14, l.hole.ry * 1.14, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  function drawCap(l) {
    if (l.rise < .5 || l.body) return;
    world();
    const n = l.top.length, X = c => l.x - pad + (c + .5) * COL + l.lean * l.top[c] * l.tall, Y = c => foot(l) - l.top[c] * l.tall;
    let c = 0;
    while (c < n) {
      while (c < n && (!l.top[c] || l.snow[c] < .5)) c++;
      const a = c;
      while (c < n && l.top[c] && l.snow[c] >= .5 && (c === a || Math.abs(l.top[c] - l.top[c - 1]) * l.tall < 15)) c++;
      const b = c - 1;
      if (b - a < 2) { if (c === a) c++; continue; }
      const under = d => { for (let i = b; i >= a; i--) ctx.lineTo(X(i), Y(i) + d(i)); ctx.closePath(); };
      const over = () => {
        ctx.beginPath(); ctx.moveTo(X(a) - 1.5, Y(a) + 1);
        for (let i = a; i < b; i++) ctx.quadraticCurveTo(X(i), Y(i) - l.snow[i], (X(i) + X(i + 1)) / 2, (Y(i) - l.snow[i] + Y(i + 1) - l.snow[i + 1]) / 2);
        ctx.quadraticCurveTo(X(b), Y(b) - l.snow[b], X(b) + 1.5, Y(b) + 1);
      };
      over(); under(i => 1 + Math.min(5, l.snow[i] * .45)); ctx.fillStyle = '#9fb0c4'; ctx.fill();      // cool underside
      over(); under(i => 1 + Math.min(1.5, l.snow[i] * .1)); ctx.fillStyle = '#fff'; ctx.fill();
    }
  }

  /* ---------- letter motion ---------- */
  function moveLetters(now, dt, want) {
    let busy = false;
    letters.forEach((l, i) => {
      const up = now > riseFrom + (still ? 0 : i * 62) ? 1 : 0;
      const down = now > sunkSince + i * (sunk ? 55 : 22) === sunk ? 1 : 0;
      if (still) { l.rise = up; l.speed = 0; }
      for (let left = dt; left > 0; left -= 8) {
        const h = Math.min(left, 8) / 1000;
        if (!still) { l.speed += ((up - l.rise) * 130 - l.speed * 15) * h; l.rise += l.speed * h; }
        if (!l.held) {                              // let go: spring back with a wobble
          l.pullV += (-l.pull * 230 - l.pullV * 8.5) * h; l.pull += l.pullV * h;
          l.leanV += (-l.lean * 190 - l.leanV * 6.5) * h; l.lean += l.leanV * h;
        }
        // Critically damped: glides into place without bouncing, and can turn round at any point.
        const pace = sunk ? 5 : 8.5;
        l.sinkV += ((down - l.sink) * pace * pace - l.sinkV * 2 * pace) * h; l.sink += l.sinkV * h;
      }
      const target = l.held ? 0 : want(i, l), was = l.push;
      l.push += (target - l.push) * (1 - Math.exp(-dt / (target > l.push ? 42 : 190)));
      l.climb = (l.push - was) / dt * 1000;
      l.tall = Math.max(0, l.rise * (rest + reach * l.push + l.pull));
      if (Math.abs(up - l.rise) + Math.abs(l.speed) + l.push + Math.abs(l.pull) + Math.abs(l.pullV) + Math.abs(l.lean) + Math.abs(l.leanV) + Math.abs(down - l.sink) + Math.abs(l.sinkV) > .004) busy = true;
    });
    return busy;
  }

  /** One frame. Returns what the video and the page shading should do. */
  function frame(now, dt, { want, pointer, cut, light, amount: front = 1, glass, torch, controls, rope }) {
    const t = now - since;
    const out = { busy: false, zoom: 1, boost: 0, shade: mode === 'live' ? 1 : 0 };
    let wish = want;
    if (mode === 'swap' && t < COVER + HOLD) wish = () => .8;      // stand tall to give the video a bigger window
    out.busy = moveLetters(now, dt, wish);
    if (snowing && !still) { moveSnow(now, dt, pointer); out.busy = true; }

    flat(); ctx.globalCompositeOperation = 'source-over'; ctx.clearRect(0, 0, W, H);
    aim(1, 0, 0, 0, 0);

    if (mode === 'enter' || mode === 'fly') {
      if (mode === 'fly') {                        // straight through the middle of the "o"
        const door = letters.reduce((a, l) => l.char === 'o' || (!a.hole && l.hole) ? l : a, letters[0]), k = clamp(t / FLY, 0, 1);
        const e = k < .5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
        const hole = door.hole || { x: door.wide / 2, y: size * .3, rx: 10, ry: 10 };
        const x = door.x + hole.x, y = ground - hole.y * door.tall;
        const far = 1.12 * Math.hypot(W / 2 / hole.rx, H / 2 / (hole.ry * door.tall)), c = clamp(e * 1.5, 0, 1);
        aim(Math.exp(Math.log(far) * e), x, y, mix(x, W / 2, c), mix(y, H / 2, c));
        out.busy = true; out.zoom = 1 + .5 * (1 - e); out.boost = GLOW * (1 - e);
        out.shade = clamp((k - .8) / .2, 0, 1);
        if (k === 1) { mode = 'live'; since = now; ground = pageGround; letters.forEach(l => { l.rise = l.speed = 0; l.snow.fill(0); }); riseFrom = now - 40; ctx.clearRect(0, 0, W, H); done.arrive?.(); return out; }
      } else { out.zoom = 1.5; out.boost = GLOW; }
      ctx.fillStyle = night; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = '#000'; drawHoles();
      ctx.globalCompositeOperation = 'source-over'; flat();
      if (mode === 'enter') drawFlakes(false);
      drawName(); drawPuffs();
      if (mode === 'enter') drawFlakes(true);
      return out;
    }

    if (mode === 'swap') {
      out.busy = true;
      const cover = clamp(t / COVER, 0, 1), k = clamp((t - COVER - HOLD) / BURST, 0, 1);
      if (k > 0) {
        const door = letters.reduce((a, l) => l.stem.height > a.stem.height ? l : a), e = k ** 1.7;
        if (!done.burst) { done.burst = true; done.onBurst?.(door.x + door.stem.x, foot(door) - door.stem.y * door.tall); }
        const x = door.x + door.stem.x, y = foot(door) - door.stem.y * door.tall;
        const far = 1.15 * Math.max(W / door.stem.half, H / (door.stem.y * door.tall));
        aim(Math.exp(Math.log(far) * e), x, y, mix(x, W / 2, e), mix(y, H / 2, e));
      }
      out.shade = 1 - cover; out.boost = cover * GLOW;
      if (k === 1) { mode = 'live'; since = now - 1; riseFrom = now + 60; letters.forEach(l => { l.rise = l.speed = l.push = 0; l.snow.fill(0); }); out.boost = GLOW; out.shade = 0; }
      else {
        if (cover < 1) { drawFlakes(false); drawFlakes(true); }
        ctx.globalAlpha = cover; ctx.fillStyle = night; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = '#000'; drawLetters();
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = mix(1, .17 * (1 - k), cover);      // a trace of the lettering stays, so the darkest shots still read
        ctx.fillStyle = ink; drawLetters(); ctx.globalAlpha = 1;
        flat(); drawPuffs();
      }
      return out;
    }

    // Live. For a moment after a burst the shading eases back in.
    if (done.burst) { const k = clamp((now - since) / 650, 0, 1); out.shade = k; out.boost = GLOW * (1 - k); out.busy = true; if (k === 1) done.burst = false; }
    drawFlakes(false);
    if (glass) {                                  // the lettering is chrome, or in pieces: some behind the people, some in front
      const put = part => { const c = glass.draw(part); if (c) { flat(); ctx.drawImage(c, 0, 0, W, H); } };
      put('back'); if (cut) putBehind(cut, light, front, glass.tint); put('front'); flat();
    } else if (cut) { drawName(l => !l.held); putBehind(cut, light, front); drawName(l => l.held); } else drawName();
    if (rope) {                                   // the metal between two windows (windows.js) runs behind one letter and in front of the next
      flat(); ctx.globalCompositeOperation = 'destination-over'; ctx.drawImage(rope, 0, 0, W, H); ctx.globalCompositeOperation = 'source-over';
      ctx.save(); ctx.beginPath(); letters.forEach((l, i) => { if (i % 2 === 0) ctx.rect(l.x - 2, 0, l.wide * .98, H); }); ctx.clip(); ctx.drawImage(rope, 0, 0, W, H); ctx.restore();
    }
    drawPuffs(); drawFlakes(true);
    if (torch) {                                  // a power cut: only what the torch falls on can be seen
      flat(); ctx.globalCompositeOperation = 'source-atop';
      const r = H * (W < H ? .30 : .40), g = ctx.createRadialGradient(torch.x, torch.y, 0, torch.x, torch.y, r), least = 1 - clamp(torch.on, 0, 1);
      for (const [at, a] of [[0, .06], [.45, .22], [.78, .72], [1, .965]]) g.addColorStop(at, `rgba(5,6,5,${Math.max(a, least * .965)})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = 'source-over';
    }
    if (controls) { flat(); controls(ctx, W, H); }
    return out;
  }

  /* ---------- grabbing letters ---------- */
  function letterAt(x, y) {
    if (mode !== 'live') return null;
    return letters.find(l => x > l.x && x < l.x + l.wide * .97 && y < foot(l) + 8 && y > foot(l) - Math.max(...l.top) * l.tall - 14) || null;
  }
  function grab(l, x, y) { l.held = { x, share: Math.max(.12, (foot(l) - y) / l.tall / size) }; l.pullV = l.leanV = 0; }
  function drag(l, x, y) {
    const most = (foot(l) - 8) / (TALL * size);
    l.pull = clamp((foot(l) - y) / (l.held.share * size), rest * .3, Math.max(rest, most)) - rest - reach * l.push;
    l.lean = clamp((x - l.held.x) / Math.max(90, foot(l) - y), -.75, .75);
  }
  function release(l) {
    const force = Math.min(1, Math.abs(l.pull) * .7 + Math.abs(l.lean));
    l.held = null;
    if (force > .15) shake(l, clamp(force + .3, 0, 1));
    const i = letters.indexOf(l);
    for (const j of [i - 1, i + 1]) if (letters[j]) { letters[j].pullV -= l.pull * 3; letters[j].leanV += l.lean * 2.4; }
    return force;
  }

  return {
    letters, foot, measure, setReach, frame, letterAt, grab, drag, release, shake,
    get size() { return size; },
    /** Nothing is rising, sinking or springing: the outline can be measured. */
    get settled() { return mode === 'live' && letters.every(l => l.rise > .985 && Math.abs(l.speed) < .3 && Math.abs(l.sinkV) < .03 && Math.abs(l.sink - Math.round(l.sink)) < .003 && Math.abs(l.pull) + Math.abs(l.lean) < .04); },
    /** The outline of a letter as page points, for gravity.js. */
    hull(l) {
      const points = [], y = foot(l); let a = -1, b = 0;
      for (let c = 0; c < l.top.length; c++) if (l.top[c]) { if (a < 0) a = c; b = c; points.push([l.x - pad + (c + .5) * COL, y - l.top[c] * l.tall]); }
      const x0 = l.x - pad + a * COL + 3, x1 = l.x - pad + (b + 1) * COL - 3;
      return [...points.map(([x, h]) => [clamp(x, x0, x1), h]), [x0, y], [x1, y]];
    },
    /** The band of the page the lettering can reach, for shatter.js. */
    room() { const low = foot(letters[0]) + pad * 1.5, high = low - TALL * size * (rest + reach) - pad * 4; return { y: high, h: low - high }; },
    /** Draws the bare lettering on another canvas, k pixels per page pixel, starting at height y. */
    stencil(pen, k, y) {
      pen.font = `800 ${size}px ${font}`; pen.fillStyle = '#fff';
      for (const l of visible()) { pen.setTransform(k, 0, -l.lean * l.tall * k, l.tall * k, l.x * k, (foot(l) - y) * k); pen.fillText(l.char, 0, 0); }
    },
    get mode() { return mode; },
    set sunk(on) { if (on !== sunk) { sunk = on; sunkSince = performance.now(); } },
    set still(on) { still = on; if (on) { puffs = []; letters.forEach(l => l.snow?.fill(0)); } },
    set snow(on) { snowing = on; },
    set amount(n) { amount = n; fillSky(); },
    moveTo(y) { pageGround = y; if (mode === 'live' || mode === 'swap') ground = y; },
    enter(now, arrive) {
      done.arrive = arrive;
      if (still) { mode = 'live'; since = now; ground = pageGround; riseFrom = -1e9; arrive(); } else { mode = 'fly'; since = now; }
    },
    /** The page is behind a breaking sheet of glass (mirror.js): be ready there at once, and let the name rise once it falls. */
    reveal(now, wait) {
      mode = 'live'; since = now + wait; riseFrom = now + wait; ground = pageGround; done.burst = true; puffs = [];
      letters.forEach(l => { l.rise = l.speed = l.push = 0; l.snow.fill(0); });
    },
    /** The song-change transition where the glass can't be used. Calling it again mid-way keeps the letters open a little longer. */
    swap(now, onBurst) {
      if (still || mode === 'enter' || mode === 'fly') return;
      done.onBurst = onBurst;
      if (mode === 'swap' && now - since < COVER + HOLD) { since = Math.max(since, now - COVER); return; }
      done.burst = false; letters.forEach(l => shake(l, 1));
      mode = 'swap'; since = now;
    },
  };
};
