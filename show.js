/* The seven big moments, one for each letter of the name:
     m  monoliths    the camera flies out of the screen into a warehouse        (world.js)
     a  afterimages  the people leave copies of themselves, then time bends     (video-fx.js)
     d  dark         a power cut; the pointer is a torch until the drop         (video-fx.js)
     i  in two       a second window joins this one                             (windows.js)
     s  shatter      the name breaks on the next beat                           (shatter.js, started by script.js)
     o  onwards      a dive through the "o", which holds the whole page again   (world.js)
     n  newton       everything falls down, then rewinds                        (gravity.js)
   script.js starts them on the beats listed with each song, or when someone taps a letter or types it.
   Time here is counted in beats since the moment started, so everything lands with the music. */
'use strict';

window.createShow = ({ film, scene, world, gravity, main, app }) => {
  const LONG = { pull: 16, fall: 8, time: 12, dark: 8, gravity: 12 }, BEAT = 750;      // BEAT: how long one lasts in ms while no music plays
  const WORLDS = new Set(['pull', 'fall']), STILL = new Set(['pull', 'fall', 'gravity']);      // STILL: these need the name at rest, to know its outline
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x)), mix = (a, b, k) => a + (b - a) * k;
  const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
  const body = document.body, slowOnes = new Set();
  let act = null, wish = null, look = { x: 0, y: 0 }, torch = { x: 0, y: 0, on: 0 };

  /* ---------- the controls as a drawing, so they can be bent, swallowed and flown past like the rest ---------- */
  const panel = document.createElement('canvas'), pen = panel.getContext('2d'), icons = new Map();
  let paintedAt = -1e9, face = null, faceUrl = '';
  function portrait() {                            // the picture again, in a form that may be used in WebGL
    const url = main.querySelector('.who img').src;
    if (url === faceUrl) return; faceUrl = url;
    const img = new Image(); img.crossOrigin = 'anonymous'; img.onload = () => { face = img; };
    img.onerror = () => { const own = new Image(); own.onload = () => { face = own; }; own.src = 'avatar-madisonbeer.jpg'; };
    img.src = url;
  }
  function paintPanel(now, W, H, k) {
    if (now - paintedAt < 240 && panel.width === Math.round(W * k)) return;
    paintedAt = now; panel.width = Math.round(W * k); panel.height = Math.round(H * k); pen.setTransform(k, 0, 0, k, 0, 0);
    if (body.classList.contains('cinema')) return;
    portrait();
    const img = main.querySelector('.who img').getBoundingClientRect();
    if (face) { pen.save(); pen.beginPath(); pen.arc(img.left + img.width / 2, img.top + img.height / 2, img.width / 2, 0, 7); pen.clip(); pen.drawImage(face, img.left, img.top, img.width, img.height); pen.restore(); }
    const play = main.querySelector('.play'), r = play.getBoundingClientRect();
    pen.fillStyle = getComputedStyle(play).backgroundColor; pen.beginPath(); pen.arc(r.left + r.width / 2, r.top + r.height / 2, r.width / 2, 0, 7); pen.fill();
    for (const svg of main.querySelectorAll('svg')) {
      const css = getComputedStyle(svg), at = svg.getBoundingClientRect(), d = svg.firstElementChild.getAttribute('d');
      if (+css.opacity < .5 || !at.width) continue;
      if (!icons.has(d)) icons.set(d, new Path2D(d));
      pen.save(); pen.translate(at.left, at.top); pen.scale(at.width / 24, at.height / 24); pen.fillStyle = css.color; pen.fill(icons.get(d)); pen.restore();
    }
    const dot = main.querySelector('#presence');
    if (!dot.hidden) { const at = dot.getBoundingClientRect(); pen.fillStyle = dot.style.getPropertyValue('--state') || '#8b8f86'; pen.beginPath(); pen.arc(at.left + 4, at.top + at.height / 2, 4, 0, 7); pen.fill(); }
    const v = main.querySelector('#volume'), vr = v.getBoundingClientRect();
    if (!v.hidden) { const y = vr.top + vr.height / 2; pen.fillStyle = '#f3ecdc2e'; pen.fillRect(vr.left, y - 1.5, vr.width, 3); pen.fillStyle = '#f3ecdc'; pen.fillRect(vr.left, y - 1.5, vr.width * v.value, 3); pen.beginPath(); pen.arc(vr.left + 6.5 + (vr.width - 13) * v.value, y, 6.5, 0, 7); pen.fill(); }
    const walk = document.createTreeWalker(main, NodeFilter.SHOW_TEXT), range = document.createRange();
    pen.textBaseline = 'alphabetic';
    for (let node; (node = walk.nextNode());) {
      if (!node.data.trim() || node.parentElement.closest('h1, svg')) continue;
      const css = getComputedStyle(node.parentElement);
      pen.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`; pen.fillStyle = css.color; pen.letterSpacing = css.letterSpacing === 'normal' ? '0px' : css.letterSpacing;
      const up = pen.measureText('x').fontBoundingBoxAscent;
      for (const word of node.data.matchAll(/\S+/g)) {
        range.setStart(node, word.index); range.setEnd(node, word.index + word[0].length);
        const at = range.getClientRects()[0]; if (at && at.width) pen.fillText(word[0], at.left, at.top + up);
      }
    }
  }
  function drawPanel(ctx, W, H) {                   // called by scene.js as the last thing on its canvas
    if (body.classList.contains('cinema')) return;
    ctx.drawImage(panel, 0, 0, W, H);
    const wave = main.querySelector('#wave'), r = wave.getBoundingClientRect();
    if (r.width && wave.width) ctx.drawImage(wave, r.left, r.top, r.width, r.height);
  }

  /* ---------- starting and stopping ---------- */
  function begin(kind, { from = null, beats = LONG[kind], scroll = 0 } = {}) {
    if (act || !LONG[kind] || app.blocked() || (!scene.settled && STILL.has(kind))) return false;
    if (WORLDS.has(kind) && (!world || !world.can(kind))) return false;
    if (from !== null && slowOnes.has(kind)) return false;      // too much for this device last time: only when asked for
    const pos = app.position();
    let b = -.45; if (from !== null) b = pos - from; else if (scroll) b = 0; else if (pos !== null) b = pos - Math.ceil(pos + .25);
    act = { kind, b, n: beats, zero: pos === null ? null : pos - b, stage: 0, kept: -1, copies: [], frames: 0, spent: 0, deep: 0, v: 0, free: !!scroll, quiet: 0, side: 1 };
    body.dataset.moment = kind; app.letGo();
    if (kind !== 'time' && kind !== 'dark') {
      act.pose = scene.letters.map(l => l.push); scene.letters.forEach(l => { scene.shake(l, 1); l.snow.fill(0); });
      act.trace = kind !== 'gravity'; act.foot = scene.foot(scene.letters[0]);
    }
    if (WORLDS.has(kind)) { const { W, H } = app.size(); paintedAt = -1e9; act.W = W; act.H = H; }
    if (kind === 'time' && !film.tape(true, app.quality() === 2)) { act = null; delete body.dataset.moment; return false; }
    if (kind === 'gravity' && app.quality() > 0) film.tape(true, app.quality() === 2);
    if (kind === 'dark') { const p = app.pointer(); torch = { x: p.x > 0 ? p.x : innerWidth / 2, y: p.y > 0 ? p.y : innerHeight * .4, on: 0 }; }
    return true;
  }
  function end() {
    if (!act) return;
    const { kind } = act; act = null; delete body.dataset.moment;
    if (kind === 'gravity') gravity.stop();
    if (kind === 'gravity' || kind === 'time') film.tape(false);
    if (body.classList.contains('away')) { body.classList.add('back'); setTimeout(() => body.classList.remove('back'), 60); }      // the real controls take over at once, no fading in
    body.classList.remove('away', 'dim', 'falling'); app.settle();
  }

  /* ---------- once per frame, before anything is drawn ---------- */
  function update(now, dt, view) {
    if (!act && wish) { const { kind, by, at } = wish; if (now - at > 2600) wish = null; else if (begin(kind, { scroll: by ? 1 : 0 })) { act.v = clamp(by * 1.5, -2.6, 2.6); wish = null; } }
    if (!act) return;
    const { W, H } = app.size(), pos = app.position();
    if (app.broken() || (act.W && (act.W !== W || act.H !== H))) { end(); film.hit(.7); return; }      // another song, a resize, a pause for reduced motion
    if (!act.free) {
      if (pos !== null) {
        if (act.zero === null) act.zero = pos - act.b;
        const b = pos - act.zero;
        if (b < act.b - .6 || b > act.b + 2) { end(); film.hit(.7); return; }      // someone jumped to another part of the song
        act.b = Math.max(act.b, b);
      } else { act.zero = null; act.b += dt / BEAT; }
    } else act.b += dt / BEAT;
    if (dt < 49) { act.spent += dt; act.frames++; }
    play[act.kind](now, dt, view, act.b, act.n, W, H);
    if (act && WORLDS.has(act.kind)) { paintPanel(now, W, H, app.scale()); body.classList.toggle('away', drawing()); }
    if (act && act.b >= act.n && !act.free) finish();
  }
  function finish() {
    if (act.frames > 60 && act.spent / act.frames > 30) slowOnes.add(act.kind);
    end();
  }
  const drawing = () => !!act && WORLDS.has(act.kind) && !!act.what;
  const once = n => act.stage < n && (act.stage = n, true);

  const play = {
    /* The camera leaves through the back of the room, looks around, and slams back in on the last beat. */
    pull(now, dt, view, b, n, W, H) {
      if (act.trace) { act.trace = false; world.trace(W, H); }
      const aim = app.aim(), k = 1 - Math.exp(-dt / 420); look.x += (aim.x - look.x) * k; look.y += (aim.y - look.y) * k;
      if (b < 0) return;
      if (once(1)) { film.hit(1); app.punch(1.6); }
      const out = 1 - (1 - clamp(b / 3.6, 0, 1)) ** 4, back = clamp((b - n + 1.7) / 1.7, 0, 1), on = out * (1 - back ** 3.4), tall = W < H;
      const p = b / n, yaw = (.68 * Math.sin(p * 6.6 - .5) - look.x * .5) * on, pitch = clamp(.15 + .10 * Math.sin(p * 5.2 + 1) + look.y * .16, .02, .42) * on, far = mix(.5 / .4142, (tall ? 2.35 : 2.3) - .35 * Math.sin(p * Math.PI) + .02 * Math.sin(now / 900), on);
      const target = [0, 0, .12 * on], eye = [target[0] + far * Math.sin(yaw) * Math.cos(pitch), target[1] + far * Math.sin(pitch), target[2] + far * Math.cos(yaw) * Math.cos(pitch)];
      const L = scene.letters, edges = new Float32Array(8), loud = app.loud();
      for (let i = 1; i < 7; i++) edges[i] = ((L[i - 1].x + L[i - 1].wide + L[i].x) / 2 - W / 2) / H;
      edges[0] = -1e3; edges[7] = 1e3;
      const foot = .5 - act.foot / H;
      act.what = { kind: 'pull', on, eye, target, front: (tall ? .42 : .60) * on, thick: (tall ? .065 : .16) * on, grow: mix(1, .9, on), foot, stand: mix(foot, -.5, on), edges, flakes: tall ? 260 : 520,
        tall: Float32Array.from(L, (_, i) => 1 + on * (.12 + .75 * loud[i])), lift: new Float32Array(7) };
    },

    /* Falling through the "o". By itself it dives a whole number of floors, so it ends exactly where it began. */
    fall(now, dt, view, b, n, W, H) {
      if (act.trace) { act.trace = false; world.trace(W, H); }
      if (b < 0) return;
      const was = act.deep; let open;
      if (act.free) {                              // the wheel or a finger drives
        act.v *= Math.exp(-dt / 420); act.quiet += dt; act.deep += act.v * dt / 1000;
        if (act.quiet > 260) { const goal = Math.round(act.deep + act.v * .25); act.v += ((goal - act.deep) * 26 - act.v * 6) * dt / 1000; if (Math.abs(goal - act.deep) < .002 && Math.abs(act.v) < .02) act.shut = (act.shut || 0) + dt / 380; else act.shut = 0; if (act.shut) act.deep = goal; }
        else act.shut = 0;
        open = smooth(0, .45, b) * (1 - smooth(0, 1, act.shut || 0));
        if (act.shut >= 1) { end(); return; }
      } else {
        const floors = act.n >= 8 ? 2 : 1, k = clamp((b - .3) / (n - 1), 0, 1); act.deep = floors * (k < .5 ? 8 * k ** 4 : 1 - (-2 * k + 2) ** 4 / 2);
        open = smooth(0, .3, b) * (1 - smooth(n - .6, n, b));
      }
      const speed = (act.deep - was) / Math.max(dt, 1) * 1000, o = ring();
      if (Math.floor(was + .5) !== Math.floor(act.deep + .5) && Math.abs(speed) > .3) app.punch(.8);
      act.what = { kind: 'fall', ring: o, deep: act.deep, open, speed, cutout: app.front(), taps: app.quality() === 2 ? 10 : 5 };
    },

    /* Every half beat the people leave a copy behind. Then the copies snap back and one side of the room runs late. */
    time(now, dt, view, b, n, W, H) {
      if (b < 0) return;
      const split = n / 2, half = Math.floor(b * 2);
      if (half > act.kept && b < split - .4) { act.kept = half; act.side *= -1; act.copies.push({ b, layer: film.keep(), side: act.side }); if (act.copies.length > 10) act.copies.shift(); app.punch(.45); }
      const home = 1 - smooth(split - .1, split + .7, b);
      if (home > .001) view.clones = act.copies.filter(c => b - c.b < 5).map(c => { const age = (b - c.b) / 5, on = clamp((b - c.b) * 7, 0, 1) * (1 - age ** 5) * Math.min(1, home * 1.6); return { shift: c.side * (.045 + .36 * age ** .8) * home * smooth(0, .4, b - c.b), size: mix(1, 1 - .34 * age, home), on, layer: c.layer }; });
      if (!view.clones?.length) view.clones = null;
      if (b > split && once(2)) film.hit(.8);
      const p = app.pointer(), idle = now - p.at > 2500 || p.x < 0, gx = idle ? W * (.5 + .34 * Math.sin(now / 1300)) : p.x, gy = idle ? H * .4 : p.y, k = 1 - Math.exp(-dt / 160);
      if (act.gx === undefined) { act.gx = gx; act.gy = gy; } act.gx += (gx - act.gx) * k; act.gy += (gy - act.gy) * k;
      const on = smooth(split + .1, split + 1.6, b) * (1 - smooth(n - 1, n - .05, b)); if (on > .001) view.bend = { x: act.gx, y: act.gy, on };
    },

    /* The power goes. A torch follows the pointer, or looks around by itself. */
    dark(now, dt, view, b, n, W, H) {
      if (b < 0) return;
      const cut = b < .16 ? 1 : b < .26 ? .25 : b < .36 ? 1 : b < .44 ? .5 : 1, last = b > n - .10 ? 0 : 1;      // the lights stutter first
      view.dark = Math.max(.001, cut * last);
      const p = app.pointer(), idle = now - p.at > 2600 || p.x < 0, k = 1 - Math.exp(-dt / (idle ? 700 : 70)), t = now / 1000;
      torch.x += ((idle ? W * (.5 + (app.focus() - .5) * .5 + .24 * Math.sin(t * .9)) : p.x) - torch.x) * k; torch.y += ((idle ? H * (.40 + .13 * Math.sin(t * 1.37 + 1)) : p.y) - torch.y) * k;
      const lit = b < .62 ? 0 : b < .70 ? .7 : b < .78 ? .15 : 1; torch.on = lit * (1.25 + .04 * Math.sin(t * 31) * Math.sin(t * 7.3)); view.torch = torch;
      if (b >= .62 && once(1)) app.thump(.5);
      body.classList.toggle('dim', last > 0); const s = main.style; s.setProperty('--tx', torch.x.toFixed(1) + 'px'); s.setProperty('--ty', (torch.y + scrollY).toFixed(1) + 'px');      // on this one element only: page-wide it costs a full restyle every frame
    },

    /* Gravity fails: everything drifts off, crashes back down, and the bass kicks the pile about.
       On the last two beats it all runs backwards, the video too. */
    gravity(now, dt, view, b, n) {
      if (b < 0) return;
      if (once(1)) { body.classList.add('falling'); gravity.start(); film.hit(.8); app.punch(1.2); }
      const rest = clamp((b - n + 2.1) / 2.1, 0, 1);
      const back = Math.round(n / 3), kick = Math.floor(b);
      if (b >= back && once(2)) { film.hit(.6); app.punch(1); gravity.slam(); }
      if (b > back + 1.5 && !rest && kick > act.kept && (kick - back) % 2 === 0) { act.kept = kick; gravity.kick(.75 + .5 * Math.random()); app.punch(1.1); app.thump(); }
      if (!rest) { const knock = gravity.fall(dt, app.tilt().x, b < back ? 0 : 1); if (knock && now - (act.knocked || 0) > 130) { act.knocked = now; app.punch(.35); } return; }
      const k = rest < .5 ? 2 * rest * rest : 1 - (-2 * rest + 2) ** 2 / 2; gravity.rewind(k); film.hit(.22 + .2 * Math.random());
      view.bend = { flat: true, on: Math.min(.96, rest * 1.02) };
    },
  };
  function ring() {                                 // the inside of the "o", in page pixels
    const l = scene.letters.find(l => l.char === 'o' && l.hole) || scene.letters.find(l => l.hole), h = l.hole;
    return { x: l.x + h.x, y: scene.foot(l) - h.y * l.tall, rx: h.rx, ry: h.ry * l.tall };
  }

  return {
    begin, end, update, drawPanel,
    /** Asked for by a visitor: starts now, or as soon as the name is at rest. */
    ask(kind) { if (begin(kind)) wish = null; else if (!act) wish = { kind, by: 0, at: performance.now() }; },
    /** Something of its own is on: no drops, no chrome people, no cinema mode starting or stopping. */
    get solo() { return !!act && act.kind !== 'dark'; }, get kind() { return act && act.kind; }, get pose() { return act && act.pose; },
    get world() { return drawing(); }, get torch() { return act && act.kind === 'dark' && act.b >= 0 && act.b < act.n - .1 ? torch : null; }, get beat() { return act && act.b; },
    draw(now, dt, view, shade) {
      const css = document.documentElement.style, { W, H } = app.size();
      world.draw(act.what, { W, H, now, dt, view, shade, floor: parseFloat(css.getPropertyValue('--floor')) || H, lid: W <= 820 ? 270 : 230 });
    },
    /** The wheel or a finger, in screen heights. Starts a dive if nothing else is going on. */
    scroll(by) {
      if (act && act.kind === 'fall') { if (act.free) { act.v = clamp(act.v + by * 1.5, -2.6, 2.6); act.quiet = 0; } return true; }
      if (!begin('fall', { scroll: 1 })) { if (!act) wish = { kind: 'fall', by: (wish?.by || 0) + by, at: performance.now() }; return false; }      // the name is still sliding back from cinema mode: in a moment then
      wish = null; act.v = by * 1.5; return true;
    },
  };
};
