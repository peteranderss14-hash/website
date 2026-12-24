(() => {
  'use strict';

  // Changing a song? Run tools/make-levels.py too, or the effects won't match the music.
  // drop: what the name does when the beat drops: 'glass' shatters, 'liquid' melts, 'dust' blows away as gold.
  const TRACKS = [
    { artist: 'LUCKI', title: 'GEEKED N BLESSED', src: 'track-01-lucki-geeked-n-blessed.mp3', drop: 'glass' },
    { artist: 'LUCKI X BOAT', title: '01.11.25', src: 'track-02-lucki-x-boat-011125.m4a', drop: 'liquid' },
    { artist: 'Yeat & Summrs', title: "Can't Get That", src: 'track-03-yeat-summrs-cant-get-that.mp3', drop: 'dust' },
  ];
  const NAME = 'madison';
  // Live Discord status through lanyard.rest. Needs this account to stay in discord.gg/lanyard; leave empty to hide it.
  const DISCORD_ID = '1267110208484937792';
  const CINEMA_AFTER = 15000;

  const $ = id => document.getElementById(id);
  const root = document.documentElement, body = document.body;
  const audio = $('audio'), video = $('bg'), seek = $('seek'), volume = $('volume'), song = document.querySelector('.song');
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const clock = s => Number.isFinite(s) ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '0:00';
  const say = text => { $('status').textContent = text; };

  const scene = createScene($('scene'), { name: NAME, font: 'Syne, sans-serif' });
  const SHARE = 2 / 3;                         // the picture fills the top two thirds of the video file, the cutout the rest
  const film = window.createVideoFX ? createVideoFX($('film'), video, { share: SHARE }) : null;
  const glass = film && window.createShatter ? createShatter(video) : null;
  const mirror = film && window.createMirror ? createMirror($('glass')) : null;

  /* ---------- reduced motion ----------
     Respected by default, but plenty of people switch Windows animations off for speed,
     so they get a button on the enter screen to turn them back on for this site. */
  const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
  const prefersLess = matchMedia('(prefers-reduced-motion: reduce)');
  let calm = false;
  function showMotion() {
    calm = prefersLess.matches && store.get('motion') !== 'on';
    root.classList.toggle('calm', calm);
    scene.still = calm;
    if (calm) { $('film').hidden = true; document.querySelector('.stage').classList.remove('drawn'); }
    $('motion').hidden = !prefersLess.matches;
    $('motion').textContent = calm ? 'turn on animations' : 'turn off animations';
    if (!entered) calm ? video.pause() : video.play().catch(() => {});
    wake();
  }
  $('motion').onclick = () => { store.set('motion', calm ? 'on' : 'off'); showMotion(); };
  prefersLess.addEventListener('change', showMotion);

  /* ---------- loudness data ---------- */
  const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const decode = str => Float32Array.from(str || '', c => DIGITS.indexOf(c) / 63);
  const FPS = window.LEVELS ? LEVELS.fps : 15;
  const levels = TRACKS.map((_, i) => {
    const t = window.LEVELS && LEVELS.tracks[i];
    return { peaks: t ? decode(t.peaks) : new Float32Array(160).fill(.4), bands: decode(t && t.bands), hits: t && t.hits || [], beats: (t && t.beats || []).map(ms => ms / 1000), drops: t && t.drops || [] };
  });
  // Beats on which the people turn to chrome: the last bar of every four, well clear of the drops.
  levels.forEach(l => {
    l.pours = [];
    for (let b = 12, last = 0; b + 2 < l.beats.length; b++) {
      if (l.drops.includes(b)) last = b;
      if ((b - last) % 16 === 12 && !l.drops.some(d => d > b && d < b + 4)) l.pours.push(b);
    }
  });
  const bandAt = (bands, letter, t) => {
    const f = Math.max(0, t * FPS), a = Math.floor(f), k = f - a;
    const p = bands[a * 7 + letter] || 0, q = bands[(a + 1) * 7 + letter] || 0;
    return p + (q - p) * k;
  };

  /* ---------- state ---------- */
  let index = 0, entered = false;
  let picture = 'avatar-madisonbeer.jpg';     // replaced by the Discord one as soon as it loads
  let playing = false;     // what the visitor asked for; the audio element follows
  let switching = false, token = 0;
  let level = .65, gain = 1, fadeTimer = 0;
  let head = 0;            // playhead in seconds, smoothed between the browser's coarse updates

  const length = () => Number.isFinite(audio.duration) && !switching ? audio.duration : levels[index].bands.length / 7 / FPS;
  const sounding = () => playing && !switching && !audio.paused;

  /* ---------- sound ---------- */
  function fade(to, ms) {
    clearInterval(fadeTimer);
    const from = gain, start = performance.now();
    return new Promise(done => {
      const step = () => {
        const k = clamp((performance.now() - start) / ms, 0, 1);
        gain = from + (to - from) * k;
        audio.volume = gain * level;
        if (k === 1) { clearInterval(fadeTimer); done(); }
      };
      fadeTimer = setInterval(step, 16);
      step();
    });
  }
  function start(ms = 260) {
    playing = true; showState();
    if (switching) return;
    if (audio.paused) gain = 0;
    fade(1, ms);
    audio.play().then(() => say('')).catch(err => {
      if (err.name === 'AbortError') return;   // a newer track took over
      playing = false; showState();
      say('Playback unavailable. Press play to retry.');
    });
  }
  async function stop() {
    playing = false; showState();
    if (switching) return;
    await fade(0, 140);
    if (!playing) audio.pause();
  }
  async function select(i, play, from) {
    const mine = ++token, broke = entered && smash(from, .3);      // before anything changes: the glass keeps the old song's picture
    index = (i + TRACKS.length) % TRACKS.length;
    if (play) playing = true;
    switching = true; head = 0;
    if (broke) { scene.reveal(performance.now(), 330); otherShot(); } else if (entered && !document.hidden) scene.swap(performance.now(), burst);
    showTrack(); showState(); wake();
    if (!audio.paused && !document.hidden) await fade(0, 150);
    if (mine !== token) return;
    audio.src = TRACKS[index].src;
    switching = false;
    if (playing) start();
  }

  /* ---------- text and buttons ---------- */
  const trackButtons = TRACKS.map((t, i) => {
    const b = document.createElement('button'), who = document.createElement('b');
    b.className = 'track';
    who.textContent = t.artist + ' — ';
    b.append(who, t.title);
    b.setAttribute('aria-label', t.artist + ', ' + t.title);
    b.onclick = e => i === index ? (playing || start()) : select(i, true, e);
    $('tracks').append(b);
    return b;
  });
  function showTrack() {
    const t = TRACKS[index];
    song.classList.add('swap');
    $('title').textContent = t.title; $('artist').textContent = t.artist;
    song.offsetWidth;                          // restart the slide-in
    song.classList.remove('swap');
    trackButtons.forEach((b, i) => b.setAttribute('aria-current', i === index));
    say('');
    morphFrom = shown.slice(); morphStart = performance.now();
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title, artist: t.artist, artwork: [{ src: picture }],
    });
  }
  function showState() {
    body.classList.toggle('playing', playing);
    $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
    if (!playing) stir();                      // a pause brings the controls back; the next song starting doesn't
    wake();
  }
  let lastSecond = '';
  function showTime() {
    const now = clock(head), end = clock(length()), key = now + end;
    if (key === lastSecond) return;
    lastSecond = key;
    $('time').textContent = now; $('duration').textContent = end;
    seek.value = 1000 * head / (length() || 1);
    seek.setAttribute('aria-valuetext', now + ' of ' + end);
  }

  /* ---------- colour: follow the strongest hue in the video ---------- */
  const swatch = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  swatch.canvas.width = 24; swatch.canvas.height = 14;
  const tint = [188, 203, 144], tintTo = [188, 203, 144];
  let tintCss = '#bccb90', sampledAt = 0, tintShownAt = 0, crowd = 0;      // crowd: how much of the picture is people
  function sampleColour(now) {
    if (now - sampledAt < 320 || video.readyState < 2) return;
    sampledAt = now;
    let px;
    try {
      swatch.drawImage(video, 0, video.videoHeight * SHARE, video.videoWidth, video.videoHeight * (1 - SHARE), 0, 0, 24, 14);
      crowd = swatch.getImageData(0, 0, 24, 14).data.reduce((sum, v, i) => i % 4 ? sum : sum + v, 0) / 255 / 336;
      swatch.drawImage(video, 0, 0, video.videoWidth, video.videoHeight * SHARE, 0, 0, 24, 14); px = swatch.getImageData(0, 0, 24, 14).data;
    } catch { return; }
    const hues = new Float32Array(18); let vivid = 0;
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255, hi = Math.max(r, g, b), d = hi - Math.min(r, g, b);
      if (d < .02) continue;
      const h = hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4, w = d * d;
      hues[Math.floor(h * 3) % 18] += w; vivid += d;
    }
    vivid /= px.length / 4;
    const spread = [...hues].map((w, i) => w + (hues[(i + 1) % 18] + hues[(i + 17) % 18]) * .5), best = spread.indexOf(Math.max(...spread));
    const hue = best * 20 + 10, s = clamp((vivid - .05) * 5, .06, .82), l = .77;
    const f = n => { const k = (n + hue / 30) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
    [tintTo[0], tintTo[1], tintTo[2]] = [f(0), f(8), f(4)];
  }
  function moveTint(now, dt) {
    const k = 1 - Math.exp(-dt / 420);
    for (let i = 0; i < 3; i++) tint[i] += (tintTo[i] - tint[i]) * k;
    if (now - tintShownAt < 100) return;
    tintShownAt = now;
    const css = `rgb(${tint.map(Math.round).join()})`;
    if (css !== tintCss) { tintCss = css; root.style.setProperty('--accent', css); }
  }

  /* ---------- waveform ---------- */
  const canvas = $('wave'), pen = canvas.getContext('2d');
  const shown = levels[0].peaks.slice();
  let morphFrom = shown.slice(), morphStart = -1e4, hover = -1, W = 0, H = 0, thump = 0;
  function drawWave(now, dt) {
    const target = levels[index].peaks, n = shown.length, age = now - morphStart;
    for (let i = 0; i < n; i++) {              // bars roll over to the new song from left to right
      const k = 1 - Math.pow(1 - clamp((age - i * 2) / 420, 0, 1), 3);
      shown[i] = morphFrom[i] + (target[i] - morphFrom[i]) * k;
    }
    thump *= Math.exp(-dt / 130);
    const step = 5, bars = Math.floor((W + 2) / step), at = clamp(head / (length() || 1), 0, 1) * bars;
    pen.clearRect(0, 0, W, H);
    for (let b = 0; b < bars; b++) {
      const kick = calm ? 0 : thump * .5 * Math.exp(-((b - at) ** 2) / 60);      // a bump that rides the playhead
      const h = clamp(Math.pow(shown[Math.floor(b / bars * n)], 1.5) * H * (1 + kick) + kick * 8, 3, H), x = b * step;
      const done = clamp(at - b, 0, 1), near = hover >= 0 && b <= hover * bars;
      if (done < 1) { pen.fillStyle = near ? '#f3ecdc99' : '#f3ecdc4d'; pen.fillRect(x, H - h, 3, h); }
      if (done > 0) { pen.fillStyle = tintCss; pen.fillRect(x, H - h, 3 * done, h); }
    }
    return age < 420 + n * 2;
  }

  /* ---------- the beat: every bass hit moves the snow, the water and the picture together ---------- */
  let heard = 0, glitchedAt = 0, punch = 0;
  function listen(now) {
    const hits = levels[index].hits;
    if (!sounding() || calm || scene.mode !== 'live') { heard = head; return; }
    if (head < heard || head - heard > .4) heard = head;      // seeked
    for (let i = 0; i < hits.length; i += 2) {
      const at = hits[i] / 100;
      if (at <= heard) continue;
      if (at > head) break;
      const power = hits[i + 1] / 99;
      thump = Math.max(thump, power);
      scene.letters.forEach((l, k) => {
        const loud = bandAt(levels[index].bands, k, at + .03);
        if (loud * power < .42) return;
        scene.shake(l, clamp(loud * power * .9, 0, 1));
        film?.drop(l.x + l.wide / 2, scene.foot(l), .045, .16 * loud * power);
      });
      const cutSoon = plan && plan.beat - head < .9;        // leave the picture alone just before a cut lands
      if (power > .72 && !cutSoon && now - glitchedAt > 1700) { glitchedAt = now; film?.hit(.35 + .5 * power); }
    }
    heard = head;
  }
  function burst(x, y) {
    film?.hit(1);
    for (let i = 0; i < 5; i++) film?.drop(x, y, .05 + i * .035, .5);
  }

  /* ---------- the page as a sheet of glass, for entering and for changing songs ---------- */
  let lastView = null;
  function paintPage(pen, k) {                  // the page as it looks this instant, without the controls
    const now = performance.now(), w = root.clientWidth, h = innerHeight, all = c => { pen.setTransform(1, 0, 0, 1, 0, 0); pen.drawImage(c, 0, 0, pen.canvas.width, pen.canvas.height); pen.setTransform(k, 0, 0, k, 0, 0); };
    film.again(); film.draw(now, 0, lastView); all($('film'));
    const floor = parseFloat(root.style.getPropertyValue('--floor')) || h, lid = parseFloat(getComputedStyle($('shade')).getPropertyValue('--lid')) || 230;      // the same three fades as .shade
    pen.globalAlpha = Math.max(0, shade);
    for (const stops of [[[0, 'e6'], [lid * .42, 'b0'], [lid, '00']], [[floor - 60, '00'], [floor + 10, 'b8'], [h, 'ee']], [[h * .38, '00'], [h * .62, '38'], [floor + 1, '00']]]) {
      const from = stops[0][0], to = stops[2][0], g = pen.createLinearGradient(0, from, 0, to);
      stops.forEach(([y, a]) => g.addColorStop(clamp((y - from) / ((to - from) || 1), 0, 1), '#0b0c08' + a));
      pen.fillStyle = g; pen.fillRect(0, 0, w, h);
    }
    pen.globalAlpha = 1; all($('scene'));
    if (!entered) for (const el of [...$('entry').querySelectorAll('span, strong, small'), $('motion')]) {
      if (el.hidden) continue;
      const css = getComputedStyle(el), at = el.getBoundingClientRect();
      pen.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`; pen.letterSpacing = css.letterSpacing === 'normal' ? '0px' : css.letterSpacing;
      pen.textAlign = 'center'; pen.fillStyle = css.color;
      const m = pen.measureText(el.textContent);
      pen.fillText(el.textContent, at.left + at.width / 2, at.top + at.height / 2 + (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2);
    }
    if (mirror.running) { mirror.draw(now); all($('glass')); }      // skipping again while the last one is still falling
  }
  /** Cracks the page where it was clicked; the pieces let go after `wait` seconds. False when this device can't. */
  function smash(from, wait) {
    if (!mirror?.ready || !film.ready || !lastView || calm || !quality || document.hidden) return false;
    const clicked = from && from.detail > 0, x = clicked ? from.clientX : innerWidth * (.3 + .4 * Math.random()), y = clicked ? from.clientY : innerHeight * (.3 + .25 * Math.random());
    mirror.smash(performance.now(), x, y, wait, quality === 2, paintPage);
    setTimeout(() => film.hit(.5), wait * 1000);
    return true;
  }
  function otherShot() {                       // behind the glass the video is somewhere else already
    thaw();
    const at = Math.round(video.currentTime * 24), next = shots.findIndex((s, i) => s[0] > at + 30 && (shots[i + 1]?.[0] ?? 0) - s[0] > 40);
    const to = (next < 0 ? shots[0] : shots[next])[0] / 24 + .05;
    for (let i = 0; i < video.buffered.length; i++) if (video.buffered.start(i) <= to && video.buffered.end(i) > to + 1.5) { video.currentTime = to; return; }      // only if it is here already
  }

  /* ---------- pointer: stir the water and the snow, grab the letters ---------- */
  const pointer = { x: -1e4, y: -1e4, vx: 0, vy: 0, speed: 0, at: 0 };
  const aim = { x: 0, y: 0 }, drift = { x: 0, y: 0 };
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const onControl = target => !!target.closest?.('button, a, input');
  let held = null;
  addEventListener('pointermove', e => {
    if (e.clientX === pointer.x && e.clientY === pointer.y) return;      // browsers also report a move when the page changes under a still mouse
    stir();
    if (calm) return;
    const now = performance.now(), dt = clamp(now - pointer.at, 4, 60), dx = e.clientX - pointer.x, dy = e.clientY - pointer.y;
    if (pointer.x > -1e3 && now - pointer.at < 200) {
      pointer.vx = dx / dt; pointer.vy = dy / dt; pointer.speed = Math.hypot(dx, dy) / dt;
      const steps = clamp(Math.ceil(Math.hypot(dx, dy) / 16), 1, 8), force = clamp(pointer.speed * .05, .006, .085);
      if (scene.mode === 'live') for (let i = 1; i <= steps; i++) film?.drop(pointer.x + dx * i / steps, pointer.y + dy * i / steps, .02, force);
    }
    pointer.x = e.clientX; pointer.y = e.clientY; pointer.at = now;
    if (fine) { aim.x = e.clientX / innerWidth * 2 - 1; aim.y = e.clientY / innerHeight * 2 - 1; }
    if (held) scene.drag(held, e.clientX, e.clientY);
    else if (fine) body.classList.toggle('over-letter', !onControl(e.target) && !!scene.letterAt(e.clientX, e.clientY));
    wake();
  }, { passive: true });
  $('main').addEventListener('pointerdown', e => {
    if (e.button || calm || onControl(e.target)) return;
    if (drop) {                                // in the middle of a drop: throw the pieces away from the finger
      if (drop.broken && !drop.whole) { glass.poke(e.clientX, e.clientY); film.drop(e.clientX, e.clientY, .07, .6); wake(); }
      return;
    }
    const l = scene.letterAt(e.clientX, e.clientY);
    if (l) {
      held = l; scene.grab(l, e.clientX, e.clientY);
      try { $('main').setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      body.classList.add('holding');
    } else film?.drop(e.clientX, e.clientY, .05, .55);
    wake();
  });
  $('main').addEventListener('dblclick', e => { if (!onControl(e.target) && scene.letterAt(e.clientX, e.clientY)) shatterNow(); });
  function letGo() {
    if (!held) return;
    const l = held, force = scene.release(l);
    held = null; body.classList.remove('holding', 'over-letter');
    film?.drop(l.x + l.wide / 2, scene.foot(l) - 40, .07, .7 * force);
    if (force > .75) film?.hit(.45);
    wake();
  }
  addEventListener('pointerup', letGo); addEventListener('pointercancel', letGo); addEventListener('blur', letGo);

  /* ---------- tilting a phone: whatever is in the air slides that way ---------- */
  const tilt = { x: 0, y: 0 }, level0 = { x: 0, y: 0, known: false };
  function onTilt(e) {
    if (e.beta === null || e.gamma === null) return;
    const b = e.beta * Math.PI / 180, g = e.gamma * Math.PI / 180, a = (screen.orientation?.angle || 0) * Math.PI / 180;
    const right = Math.sin(g) * Math.cos(b), down = Math.sin(b), x = right * Math.cos(a) + down * Math.sin(a), y = down * Math.cos(a) - right * Math.sin(a);
    if (!level0.known) Object.assign(level0, { x, y, known: true });
    level0.x += (x - level0.x) * .008; level0.y += (y - level0.y) * .008;      // however the phone is usually held counts as level
    tilt.x = clamp((x - level0.x) * 1.7, -1, 1); tilt.y = clamp((y - level0.y) * 1.7, -1, 1);
  }
  const listenToTilt = () => { removeEventListener('deviceorientation', onTilt); addEventListener('deviceorientation', onTilt); };
  let askedTilt = fine || !window.DeviceOrientationEvent?.requestPermission;
  if (!fine) listenToTilt();                   // most phones just send it
  function allowTilt(e) {                      // iPhones ask the visitor first, so only do that once they reach for the name
    if (askedTilt || level0.known || onControl(e.target) || !(drop || scene.letterAt(e.clientX, e.clientY))) return;
    askedTilt = true;
    DeviceOrientationEvent.requestPermission().then(answer => { if (answer === 'granted') listenToTilt(); }).catch(() => {});
  }
  $('main').addEventListener('click', allowTilt);

  /* ---------- cinema mode ---------- */
  let idleTimer = 0;
  function cinema(on) {
    if (body.classList.contains('cinema') === on) return;
    body.classList.toggle('cinema', on);
    scene.sunk = on;
    wake();
  }
  function stir() {
    cinema(false);
    clearTimeout(idleTimer);
    idleTimer = setTimeout(settleIn, CINEMA_AFTER);
  }
  function settleIn() {
    // Not while a letter is held; look again later. Any key, click or mouse move brings the controls back.
    if (entered && playing && !calm && !held) cinema(true);
    else idleTimer = setTimeout(settleIn, CINEMA_AFTER);
  }
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(type, stir, { passive: true });

  /* ---------- cuts on the beat: the video runs a touch faster or slower, so its next cut lands on a beat of the song ---------- */
  let plan = null, speed = 1, bentAt = 0;
  function setSpeed(x, now) {
    if (Math.abs(x - speed) < .004) return;
    speed = x; bentAt = now;
    try { video.playbackRate = x; } catch { /* this browser wants normal speed */ }
  }
  function nextCut(at) {
    const beats = levels[index].beats, i = shots.findIndex(s => s[0] / 24 > at + .45);      // cuts closer than that flash by as a group
    const cut = i < 0 ? video.duration : shots[i][0] / 24, left = cut - at;
    let best = null;
    for (const [slowest, fastest] of [[.8, 1.27], [.66, 1.5]]) {
      for (let k = 0; k < beats.length * 2 - 1; k++) {
        const b = k >> 1, beat = k & 1 ? (beats[b] + beats[b + 1]) / 2 : beats[b], rate = left / (beat - head);
        if (beat <= head || rate > fastest) continue;
        if (rate < slowest) break;
        // Bars beat half bars, half bars beat single beats, and a small change of speed beats a big one.
        const weight = levels[index].drops.includes(b) && !(k & 1) ? -.15 : k & 1 ? .16 : [0, .07, .035, .07][b % 4], cost = weight + Math.abs(Math.log(rate));
        if (!best || cost < best.cost) best = { cut, beat, cost, weight: 1 - weight * 4, from: at, since: head };
      }
      if (best) break;
    }
    return best || { cut, beat: head + left, weight: 0, from: at, since: head };
  }
  function steer(now) {
    const at = video.currentTime;
    if (!sounding() || calm || video.paused || video.seeking || !levels[index].beats.length || !(video.duration > 0)) { plan = null; setSpeed(1, now); return; }
    if (plan && (at >= plan.cut || at < plan.from - .1 || head > plan.beat + .06 || head < plan.since - .1)) plan = null;      // it landed, or someone jumped
    if (!plan) { plan = nextCut(at); bentAt = -1e4; }
    const left = plan.cut - at, wait = plan.beat - head;
    // Browsers drift a little, so check again on the way there. Not right before the cut: a change needs a moment to take hold.
    if (wait > .12 && now - bentAt > 300 && Math.abs(left / speed - wait) > .008) setSpeed(clamp(left / wait, .6, 1.6), now);
  }
  function landed(now) {                       // the picture just cut: push in on it, harder on the first beat of a bar
    if (!plan || !sounding() || calm || Math.abs(plan.beat - head) > .1) return;
    punch = Math.max(punch, .35 + .65 * plan.weight);
    if (plan.weight > .8 && !drop && now - glitchedAt > 900) { glitchedAt = now; film?.hit(.55); }
    thump = Math.max(thump, .8 * plan.weight);
  }

  /* ---------- on some beats the people pour full of liquid metal, and snap back two beats later ---------- */
  let pour = null, spared = -1;
  function pouring() {
    const { beats, pours } = levels[index];
    if (!sounding() || calm || !quality || drop || scene.mode !== 'live') { pour = null; return 0; }
    if (pour !== null && (head < beats[pour - 1] || head >= beats[pour + 2])) {
      if (head >= beats[pour + 2] && head < beats[pour + 2] + .3) { film.hit(.8); glitchedAt = performance.now(); punch = Math.max(punch, 1.1); }
      pour = null;
    }
    if (pour === null) {
      const b = pours.find(b => head >= beats[b - 1] && head < beats[b]);
      if (b === undefined || b === spared) return 0;
      if (crowd < .035) { spared = b; return 0; }      // nobody there
      spared = -1; pour = b;
    }
    const k = clamp((head - beats[pour - 1]) / (beats[pour] - beats[pour - 1]), 0, 1);
    return Math.max(.001, k * k * (3 - 2 * k));
  }

  /* ---------- the frozen moment: the video stops on the drop while the camera moves round the people ---------- */
  const camera = { frozen: 0, swing: 0, rise: 0, yaw: 0 };
  const SWING = .034;                          // further than this and the filled-in room behind people starts to show
  let icy = false;
  const ease = k => k * k * (3 - 2 * k);
  function thaw() { Object.assign(camera, { frozen: 0, swing: 0, rise: 0, yaw: 0 }); if (icy) { icy = false; video.play().catch(() => {}); } }
  function moveCamera() {
    if (!drop?.hang || drop.whole || head < drop.hit + .13) return;      // a cut may land right on the drop: let it
    if (!icy) { icy = true; video.pause(); }
    const k = clamp((head - drop.hit - .13) / (drop.back - drop.hit - .13), 0, 1);
    const path = k < .2 ? -.6 * ease(k / .2) : -.6 + 1.6 * ease(clamp((k - .2) / .66, 0, 1)), snap = 1 - clamp((k - .86) / .14, 0, 1) ** 2;
    camera.frozen = Math.min(1, k * 14); camera.swing = SWING * path * snap; camera.rise = .007 * Math.sin(k * 5) * snap; camera.yaw = -.34 * path * snap;
  }

  /* ---------- the drop: chrome for two beats, in pieces for a bar, back together on the first beat of the next one ---------- */
  let drop = null, turns = 0;
  function schedule(from, hit, back, gone, star) {
    letGo();
    const style = glass.plan(scene, quality === 2 ? 17 : 10, TRACKS[index].drop);
    scene.letters.forEach(l => { scene.shake(l, 1); });
    drop = { from, hit, back, gone, style, star, hang: false, song: index, broken: false, whole: false, last: head, flash: 0 };
  }
  function shatterNow() {                      // double-click the name: break it on the next beat
    const { beats } = levels[index], b = beats.findIndex(x => x > head + .3);
    if (glass && !drop && sounding() && !calm && quality && scene.mode === 'live' && b > 0 && b + 8 < beats.length) schedule(head, beats[b], beats[b + 4], beats[b + 8], turns++ % 2 === 0);
  }
  function watchDrop(dt) {
    if (!glass) return null;
    const { beats, drops } = levels[index];
    if (!drop && sounding() && !calm && quality && scene.mode === 'live') {
      const d = drops.find(d => beats[d + 8] && head >= beats[d - 2] && head < beats[d - 1]);
      if (d) schedule(beats[d - 2], beats[d], beats[d + 4], beats[d + 8], drops.indexOf(d) % 2 === 0);      // time stops on every other one
    }
    if (!drop) return null;
    if (drop.song !== index || switching || calm || scene.mode !== 'live' || !glass.ready || head < drop.last - .3 || head > drop.last + 1 || head >= drop.gone) { drop = null; glass.clear(); thaw(); body.classList.remove('flying'); return null; }
    drop.last = head;
    scene.letters.forEach(l => l.snow.fill(0));
    if (!drop.broken && head >= drop.hit) {
      drop.broken = true; drop.flash = 1; punch = 2.1;
      drop.hang = drop.star && crowd > .03 && crowd < .72 && !video.paused; body.classList.add('flying');
      glass.shatter(scene, quality === 2); film.hit(1); glitchedAt = performance.now();
      for (let i = 0; i < 7; i++) film.drop(innerWidth * (.14 + .12 * i), scene.foot(scene.letters[i % scene.letters.length]) - 60, .07, .55);
    }
    if (!drop.whole && head >= drop.back) {
      drop.whole = true; thaw(); body.classList.remove('flying'); glass.sweep(); drop.flash = .75; punch = 1.5; thump = 1;
      film.hit(.6); scene.letters.forEach(l => film.drop(l.x + l.wide / 2, scene.foot(l), .05, .4));
    }
    moveCamera();
    drop.flash = drop.flash > .01 ? drop.flash * Math.exp(-dt / 90) : 0;
    const lead = clamp((head - drop.from) / (drop.hit - drop.from), 0, 1), cool = clamp((head - mixTime(drop.back, drop.gone, .5)) / ((drop.gone - drop.back) * .5), 0, 1);
    const t = drop.whole ? 0 : Math.max(0, head - drop.hit);
    glass.tint = .5 - .36 * Math.min(1, lead * 1.4) * (1 - cool);
    glass.update(scene, SHARE, t, drop.back - drop.hit, { wipe: drop.whole ? 1.1 - 1.2 * cool : -.1 + 1.25 * Math.min(1, lead * 1.7), crack: drop.style !== 'glass' ? 0 : drop.broken ? (drop.whole ? drop.flash : .25) : Math.max(0, lead - .45) * 1.8,
      flash: drop.flash * .8, gold: drop.style === 'dust' ? 1 : 0 }, { dt, pointer, tilt, hang: drop.hang, yaw: camera.yaw, loud: scene.letters.map((_, i) => music(i)) });
    return glass;
  }
  const mixTime = (a, b, k) => a + (b - a) * k;
  /** While chrome, the letters rise together and stand still, so the pieces fit when they come back. */
  const standing = (i, l) => {
    const free = music(i, l);
    if (drop.whole) return free + (.9 - free) * clamp(1 - (head - drop.back) / .25, 0, 1);
    return free + (.9 - free) * clamp((head - drop.from) / (drop.hit - drop.from) * 1.5, 0, 1);
  };

  /* ---------- what the current shot needs: levels come from shots.js, which tools/make-cutout.py writes ---------- */
  const { shots, focus: track, every } = window.SHOTS || { shots: [[0, 15]], focus: [50], every: 1 };
  let shot = 0, front = 1;
  function direct(time, now, dt) {
    const n = Math.round(time * 24), was = shot;
    if (n < shots[shot][0]) shot = 0;
    while (shot + 1 < shots.length && n >= shots[shot + 1][0]) shot++;
    if (shot !== was) landed(now);
    // Someone filling the screen would hide the whole name, so in those shots it steps out in front.
    const tall = innerWidth < innerHeight, low = body.classList.contains('cinema');
    const goal = shots[shot][1] >> ((tall ? 2 : 0) + (low ? 1 : 0)) & 1;
    front = shot === was ? front + (goal - front) * (1 - Math.exp(-dt / 160)) : goal;      // at a cut it changes with the picture
    const first = Math.ceil(shots[shot][0] / every), final = Math.max(first, Math.floor(((shots[shot + 1]?.[0] ?? track.length * every) - 1) / every));
    const p = clamp(n / every, first, final), i = Math.floor(p), next = Math.min(i + 1, final);
    return (track[i] + (track[next] - track[i]) * (p - i)) / 100;
  }

  /* ---------- the light in the current shot, as a tiny blurred picture ---------- */
  const lamp = document.createElement('canvas'), lampPen = lamp.getContext('2d');
  lamp.width = 24; lamp.height = 14;
  let lampAt = -1;
  function shotLight() {
    if (video.currentTime === lampAt) return lamp;
    lampAt = video.currentTime;
    lampPen.globalCompositeOperation = 'source-over'; lampPen.globalAlpha = .35;      // eases between frames, so cuts don't flicker
    lampPen.drawImage(video, clamp(film.crop.x, 0, 1) * video.videoWidth, 0, Math.min(1, film.crop.wide) * video.videoWidth, video.videoHeight * SHARE, 0, 0, 24, 14);
    lampPen.globalAlpha = .22; lampPen.globalCompositeOperation = 'color-dodge'; lampPen.fillStyle = '#8a8a8a'; lampPen.fillRect(0, 0, 24, 14);
    lampPen.globalAlpha = 1;
    return lamp;
  }

  /* ---------- one loop for everything that moves; it sleeps when nothing does ---------- */
  let frame = 0, last = 0, shade = -1, cinemaShade = 0;
  const idle = (i, l) => {                     // before entering: a slow swell, and letters rise to meet the cursor
    if (calm) return 0;
    const near = fine ? Math.exp(-(((pointer.x - l.x - l.wide / 2) / (l.wide * 1.1)) ** 2)) : 0;
    return .1 + .09 * Math.sin(performance.now() / 700 - i * .75) + near * .55;
  };
  const music = i => sounding() && !calm ? bandAt(levels[index].bands, i, head) : 0;
  function tick(now) {
    const raw = now - last, dt = clamp(raw, 1, 50); last = now;
    if (!switching) {
      const real = audio.currentTime;
      if (audio.paused || audio.seeking || audio.readyState < 3) head = real;
      else { head += dt / 1000; const off = real - head; head = Math.abs(off) > .25 ? real : head + off * .08; }
    }
    listen(now);
    const k = 1 - Math.exp(-dt / 260);
    drift.x += (aim.x - drift.x) * k; drift.y += (aim.y - drift.y) * k;
    const drifting = Math.abs(aim.x - drift.x) + Math.abs(aim.y - drift.y) > .002;
    const view = { driftX: drift.x * .014, driftY: -drift.y * .014, zoom: 1.06, focus: .5 };
    if (film && !calm) view.focus = direct(film.look(now, dt), now, dt);
    steer(now);
    punch = punch > .004 ? punch * Math.exp(-dt / 170) : 0;
    view.zoom = 1.06 * (1 + .045 * punch + .035 * ease(camera.frozen));
    Object.assign(view, { frozen: camera.frozen, swing: camera.swing, rise: camera.rise, chrome: film ? pouring() : 0 });
    const cut = film && !calm && scene.mode === 'live' ? film.cutout(now, dt, view) : null;
    const broken = watchDrop(dt);
    const s = scene.frame(now, dt, { want: drop ? standing : entered ? music : idle, glass: broken, pointer, cut, light: cut && quality ? shotLight() : null, amount: front });
    pointer.speed *= Math.exp(-dt / 90);
    if (film && !calm) {
      film.draw(now, dt, lastView = { ...view, zoom: view.zoom * s.zoom, boost: s.boost + .1 * punch });
      if (film.ready && $('film').hidden) { $('film').hidden = false; document.querySelector('.stage').classList.add('drawn'); }
    }
    mirror?.draw(now);
    cinemaShade += ((body.classList.contains('cinema') ? .45 : 0) - cinemaShade) * (1 - Math.exp(-dt / 600));
    const dark = s.shade * (1 - cinemaShade);
    if (Math.abs(dark - shade) > .002) { shade = dark; $('shade').style.opacity = dark.toFixed(3); }

    if (!calm) sampleColour(now);
    moveTint(now, dt);
    const waving = entered && drawWave(now, dt);
    showTime();
    watchSpeed(raw);
    frame = s.busy || waving || drifting || !audio.paused || (!calm && !document.hidden) ? requestAnimationFrame(tick) : 0;
  }
  function wake() { if (!frame) { last = performance.now() - 16; frame = requestAnimationFrame(tick); } }

  /* ---------- slower devices: step the effects down until it runs smoothly ---------- */
  let quality = matchMedia('(max-width: 820px)').matches ? 1 : 2, slow = 0, counted = 0;
  function watchSpeed(raw) {
    if (raw > 250 || !quality) return;         // a background tab, not a slow one
    slow += raw; counted++;
    if (counted < 100) return;
    const average = slow / counted; slow = counted = 0;
    if (average > 23) { quality--; setQuality(); }
  }
  function setQuality() {
    scene.amount = [.35, .7, 1][quality];
    if (film) film.water = quality > 0;
    measure();
  }

  /* ---------- size ---------- */
  function measure() {
    const h1 = $('name'), box = h1.getBoundingClientRect(), css = getComputedStyle(root);
    const dpr = Math.min(devicePixelRatio || 1, [1, 1.75, 2][quality]), w = root.clientWidth, h = innerHeight;
    const place = () => scene.measure({
      W: w, H: h, dpr, left: box.left, width: box.width, ground: h1.getBoundingClientRect().bottom,
      rest: +css.getPropertyValue('--rest'), reach: +css.getPropertyValue('--reach'), maxSize: Math.max(56, (h - 250) * .5),
    });
    let at = place();
    if (Math.abs(h1.offsetHeight - .72 * at.size * +css.getPropertyValue('--rest')) > 1) { h1.style.setProperty('--size', at.size + 'px'); at = place(); }
    scene.setReach(h1.getBoundingClientRect().bottom - document.querySelector('.top').getBoundingClientRect().bottom - 12);
    root.style.setProperty('--floor', h1.getBoundingClientRect().bottom + 'px');
    root.style.setProperty('--name-top', at.top + 'px'); root.style.setProperty('--name-bottom', at.bottom + 'px');
    glass?.resize(w, h, Math.min(devicePixelRatio || 1, w < 820 ? 2 : quality === 2 ? 1.5 : 1.25, 2048 / w));
    mirror?.resize(w, h, Math.min(devicePixelRatio || 1, w < 820 ? 2 : quality === 2 ? 1.5 : 1.25, 2048 / w));
    film?.resize(w, h, Math.min(devicePixelRatio || 1, 1.5, 1920 / w) * [.6, .85, 1][quality]);

    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    wake();
  }
  addEventListener('resize', measure);
  addEventListener('scroll', () => { scene.moveTo($('name').getBoundingClientRect().bottom); wake(); }, { passive: true });
  document.fonts.load('800 100px Syne', NAME).then(measure, () => {});

  /* ---------- controls ---------- */
  $('entry').onclick = e => {
    if (entered) return;
    const broke = smash(e, .46);
    entered = true;
    body.classList.add('entered', 'arriving'); body.classList.toggle('smashed', broke);
    setTimeout(() => body.classList.remove('arriving'), 3600);
    $('main').inert = false;
    video.play().catch(() => {});
    start(1600);
    stir();                                    // the wait for cinema mode starts from here
    if (broke) scene.reveal(performance.now(), 560); else scene.enter(performance.now(), () => burst(innerWidth / 2, innerHeight / 2));
    $('play').focus({ preventScroll: true });
  };
  $('play').onclick = () => playing ? stop() : start();
  $('prev').onclick = e => select(index - 1, true, e);
  $('next').onclick = e => select(index + 1, true, e);

  const jump = t => { if (!switching) { audio.currentTime = head = heard = clamp(t, 0, Math.max(0, length() - .1)); lastSecond = ''; wake(); } };
  seek.oninput = () => jump(seek.value / 1000 * length());
  seek.onkeydown = e => {
    const by = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5 }[e.key];
    if (by) { e.preventDefault(); jump(head + by); }
  };
  seek.onpointermove = e => { if (e.pointerType === 'mouse') { hover = e.offsetX / seek.clientWidth; wake(); } };
  seek.onpointerleave = () => { hover = -1; wake(); };

  volume.oninput = () => {
    level = +volume.value;
    volume.style.setProperty('--v', level);
    audio.volume = gain * level;
  };
  audio.volume = .5;
  if (audio.volume !== .5) volume.hidden = true;   // iPhones only allow the hardware buttons
  audio.volume = level;

  let copied = 0;
  $('discord').onclick = async () => {
    try {
      await navigator.clipboard.writeText('madisonbeer');
      $('discord-name').textContent = 'copied';
      say('Discord username copied.');
      clearTimeout(copied);
      copied = setTimeout(() => { $('discord-name').textContent = 'madisonbeer'; say(''); }, 1800);
    } catch { say('Discord: madisonbeer'); }
  };

  audio.onended = () => select(index + 1, true);
  audio.onerror = () => { playing = false; showState(); say('Track could not load. Try another track.'); };
  audio.onplay = audio.onseeked = audio.ondurationchange = audio.onplaying = wake;
  audio.onpause = () => { if (playing && !switching && !audio.ended) { playing = false; showState(); } };   // headphones, phone calls
  if ('mediaSession' in navigator) {
    const on = (name, fn) => { try { navigator.mediaSession.setActionHandler(name, fn); } catch { /* not supported here */ } };
    on('play', () => start()); on('pause', stop);
    on('previoustrack', () => select(index - 1, true)); on('nexttrack', () => select(index + 1, true));
    on('seekto', d => jump(d.seekTime));
  }

  /* ---------- live Discord status and picture, through lanyard.rest ---------- */
  function showPicture(url) {
    if (url === picture) return;
    const next = new Image();                  // load it first, so a failed download keeps the current picture
    next.onload = () => {
      picture = url;
      const img = document.querySelector('.who img');
      const swap = () => { img.src = url; img.style.opacity = ''; };
      if (entered && !calm) { img.style.opacity = 0; setTimeout(swap, 260); } else swap();
      document.querySelector('link[rel=icon]').href = url;
      if ('mediaSession' in navigator && navigator.mediaSession.metadata) navigator.mediaSession.metadata.artwork = [{ src: url }];
      store.set('picture', url);
    };
    next.onerror = () => { if (store.get('picture') === url) store.set('picture', ''); };
    next.src = url;
  }
  function discordPicture(hash) {
    if (!/^(a_)?[0-9a-f]{32}$/.test(hash || '')) return '';
    const moving = hash.startsWith('a_') && !calm;
    return `https://cdn.discordapp.com/avatars/${DISCORD_ID}/${hash}.${moving ? 'gif' : 'png'}?size=256`;
  }
  async function showPresence() {
    if (document.hidden) return;
    try {
      const { data } = await (await fetch('https://api.lanyard.rest/v1/users/' + DISCORD_ID)).json();
      showPicture(discordPicture(data.discord_user.avatar) || 'avatar-madisonbeer.jpg');
      const game = data.activities.find(a => a.type === 0), state = data.discord_status;
      const text = data.listening_to_spotify && data.spotify ? 'listening to ' + data.spotify.song : game ? 'playing ' + game.name : { online: 'online', idle: 'away', dnd: 'do not disturb' }[state] || 'offline';
      $('presence').textContent = text;
      $('presence').style.setProperty('--state', { online: '#5fcf86', idle: '#f0b45a', dnd: '#ef6a63' }[state] || '#8b8f86');
      $('presence').hidden = false;
    } catch { $('presence').hidden = true; }
  }

  select(0, false);
  setQuality();
  showMotion();
  if (/^\d{15,21}$/.test(DISCORD_ID)) {
    const known = store.get('picture');        // last picture seen, so returning visitors don't watch it change
    if (known && known.startsWith(`https://cdn.discordapp.com/avatars/${DISCORD_ID}/`)) showPicture(known);
    showPresence(); setInterval(showPresence, 30000);
  }
})();
