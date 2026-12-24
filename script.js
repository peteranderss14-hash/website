(() => {
  'use strict';

  // Changing a track? Regenerate levels.js too, or the lettering won't match the music.
  const TRACKS = [
    { artist: 'LUCKI', title: 'GEEKED N BLESSED', src: 'track-01-lucki-geeked-n-blessed.mp3' },
    { artist: 'LUCKI X BOAT', title: '01.11.25', src: 'track-02-lucki-x-boat-011125.m4a' },
    { artist: 'Yeat & Summrs', title: "Can't Get That", src: 'track-03-yeat-summrs-cant-get-that.mp3' },
  ];
  const NAME = 'madison';

  const $ = id => document.getElementById(id);
  const root = document.documentElement, body = document.body;
  const audio = $('audio'), video = $('bg'), seek = $('seek'), volume = $('volume'), song = document.querySelector('.song');
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const clock = s => Number.isFinite(s) ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '0:00';
  const say = text => { $('status').textContent = text; };

  /* ---------- reduced motion ----------
     Respected by default, but plenty of people switch Windows animations off for speed,
     so they get a button on the enter screen to turn them back on for this site. */
  const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
  const prefersLess = matchMedia('(prefers-reduced-motion: reduce)');
  let calm = false;
  function showMotion() {
    calm = prefersLess.matches && store.get('motion') !== 'on';
    root.classList.toggle('calm', calm);
    $('motion').hidden = !prefersLess.matches;
    $('motion').textContent = calm ? 'turn on animations' : 'turn off animations';
    if (!entered) calm ? video.pause() : video.play().catch(() => {});   // muted preview in the small window
  }
  $('motion').onclick = () => { store.set('motion', calm ? 'on' : 'off'); showMotion(); };
  prefersLess.addEventListener('change', showMotion);

  /* ---------- loudness data ---------- */
  const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const decode = str => Float32Array.from(str || '', c => DIGITS.indexOf(c) / 63);
  const FPS = window.LEVELS ? LEVELS.fps : 15;
  const levels = TRACKS.map((_, i) => {
    const t = window.LEVELS && LEVELS.tracks[i];
    return { peaks: t ? decode(t.peaks) : new Float32Array(160).fill(.4), bands: decode(t && t.bands) };
  });
  const bandAt = (bands, letter, t) => {
    const f = Math.max(0, t * FPS), a = Math.floor(f), k = f - a;
    const p = bands[a * 7 + letter] || 0, q = bands[(a + 1) * 7 + letter] || 0;
    return p + (q - p) * k;
  };

  /* ---------- state ---------- */
  let index = 0, entered = false, enteredAt = 0;
  let playing = false;     // what the visitor asked for; the audio element follows
  let switching = false, token = 0;
  let level = .65, gain = 1, fadeTimer = 0;
  let head = 0;            // playhead in seconds, smoothed between the browser's coarse updates

  const length = () => Number.isFinite(audio.duration) && !switching ? audio.duration : levels[index].bands.length / 7 / FPS;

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
  async function select(i, play) {
    const mine = ++token;
    const forward = i >= index;
    index = (i + TRACKS.length) % TRACKS.length;
    if (play) playing = true;
    switching = true; head = 0;
    showTrack(forward); showState(); wake();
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
    b.onclick = () => i === index ? (playing || start()) : select(i, true);
    $('tracks').append(b);
    return b;
  });
  function showTrack() {
    const t = TRACKS[index];
    const write = () => { $('title').textContent = t.title; $('artist').textContent = t.artist; };
    song.classList.add('swap'); write();
    song.offsetWidth;                          // restart the slide-in
    song.classList.remove('swap');
    trackButtons.forEach((b, i) => b.setAttribute('aria-current', i === index));
    say('');
    morphFrom = shown.slice(); morphStart = performance.now();
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title, artist: t.artist, artwork: [{ src: 'avatar-madisonbeer.jpg', type: 'image/jpeg' }],
    });
  }
  function showState() {
    body.classList.toggle('playing', playing);
    $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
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

  /* ---------- waveform ---------- */
  const canvas = $('wave'), pen = canvas.getContext('2d');
  const shown = levels[0].peaks.slice();
  let morphFrom = shown.slice(), morphStart = -1e4, hover = -1, W = 0, H = 0;
  function drawWave(now) {
    const target = levels[index].peaks, n = shown.length, age = now - morphStart;
    for (let i = 0; i < n; i++) {              // bars roll over to the new song from left to right
      const k = 1 - Math.pow(1 - clamp((age - i * 2) / 420, 0, 1), 3);
      shown[i] = morphFrom[i] + (target[i] - morphFrom[i]) * k;
    }
    const step = 5, bars = Math.floor((W + 2) / step), at = clamp(head / (length() || 1), 0, 1) * bars;
    pen.clearRect(0, 0, W, H);
    for (let b = 0; b < bars; b++) {
      const h = Math.max(3, Math.pow(shown[Math.floor(b / bars * n)], 1.5) * H), x = b * step;
      const done = clamp(at - b, 0, 1), near = hover >= 0 && b <= hover * bars;
      if (done < 1) { pen.fillStyle = near ? '#f3ecdc99' : '#f3ecdc4d'; pen.fillRect(x, H - h, 3, h); }
      if (done > 0) { pen.fillStyle = '#bccb90'; pen.fillRect(x, H - h, 3 * done, h); }
    }
    return age < 420 + n * 2;
  }

  /* ---------- lettering ---------- */
  const TALL = .74, FONT = 'Syne, sans-serif';         // height of the tallest letter, in ems
  const plate = $('letters'), ink = plate.getContext('2d');
  const letters = [...NAME].map(char => ({ char, x: 0, push: 0, rise: 0, speed: 0 }));
  let rest = 1.3, reach = 1.15, size = 100, base = 0, plateScale = 1;

  function fitLetters(dpr) {
    const h1 = $('name'), css = getComputedStyle(root), width = h1.clientWidth;
    rest = +css.getPropertyValue('--rest'); reach = +css.getPropertyValue('--reach');
    ink.setTransform(1, 0, 0, 1, 0, 0);
    ink.font = '800 100px ' + FONT;
    let x = 0;
    const marks = letters.map(l => { const m = ink.measureText(l.char); l.x = x; x += m.width - 4.5; return m; });
    const left = -marks[0].actualBoundingBoxLeft, end = marks.length - 1;
    const span = letters[end].x + marks[end].actualBoundingBoxRight - left;      // edge to edge, ignoring side gaps
    size = Math.min(width / span * 100, Math.max(56, (innerHeight - 250) * .5));
    letters.forEach(l => { l.x = (l.x - left) * size / 100; });
    h1.style.setProperty('--size', size + 'px');

    // Never let a loud moment push the letters into the header.
    const room = h1.getBoundingClientRect().bottom - document.querySelector('.top').getBoundingClientRect().bottom - 12;
    reach = clamp(room / (TALL * size) - rest, .2, reach);
    base = Math.ceil(TALL * size * (rest + reach) * 1.08);
    const height = base + Math.ceil(size * .06 * (rest + reach));      // round letters dip below the line
    plate.width = width * dpr; plate.height = height * dpr;
    plate.style.height = height + 'px'; plate.style.bottom = base - height + 'px';
    ink.font = '800 ' + size + 'px ' + FONT;
    ink.fillStyle = '#f3ecdc';
    plateScale = dpr;
  }

  function moveLetters(now, dt) {
    let busy = false;
    const bands = levels[index].bands, sounding = playing && !switching && !audio.paused;
    ink.setTransform(1, 0, 0, 1, 0, 0);
    ink.clearRect(0, 0, plate.width, plate.height);
    letters.forEach((l, i) => {
      // Standing up on entry: a soft spring, one letter after another.
      const up = entered && now - enteredAt > (calm ? 0 : 520 + i * 65) ? 1 : 0;
      if (calm) l.rise = up;
      else for (let s = dt; s > 0; s -= 8) {
        const h = Math.min(s, 8) / 1000;
        l.speed += ((up - l.rise) * 130 - l.speed * 15) * h;
        l.rise += l.speed * h;
      }
      // Then the music: jump up fast, fall back slowly.
      const want = sounding && !calm ? bandAt(bands, i, head) : 0;
      l.push += (want - l.push) * (1 - Math.exp(-dt / (want > l.push ? 42 : 190)));
      if (Math.abs(up - l.rise) > .001 || Math.abs(l.speed) > .001 || l.push > .002) busy = true;
      const tall = Math.max(0, l.rise * (rest + reach * l.push));
      if (tall < .002) return;
      ink.setTransform(plateScale, 0, 0, plateScale * tall, l.x * plateScale, base * plateScale);
      ink.fillText(l.char, 0, 0);
    });
    return busy || (entered && now - enteredAt < 1200);
  }

  /* ---------- background drift ---------- */
  const aim = { x: 0, y: 0 }, drift = { x: 0, y: 0 };
  function moveVideo(dt) {
    const k = 1 - Math.exp(-dt / 260);
    drift.x += (aim.x - drift.x) * k; drift.y += (aim.y - drift.y) * k;
    video.style.transform = `translate3d(${(drift.x * -1.6).toFixed(3)}%,${(drift.y * -1.6).toFixed(3)}%,0) scale(1.05)`;
    return Math.abs(aim.x - drift.x) + Math.abs(aim.y - drift.y) > .002;
  }
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) addEventListener('pointermove', e => {
    if (!entered || calm) return;
    aim.x = e.clientX / innerWidth * 2 - 1; aim.y = e.clientY / innerHeight * 2 - 1;
    wake();
  }, { passive: true });

  /* ---------- one loop for everything that moves; it sleeps when nothing does ---------- */
  let frame = 0, last = 0;
  function tick(now) {
    const dt = clamp(now - last, 1, 50); last = now;
    if (!switching) {
      const real = audio.currentTime;
      if (audio.paused || audio.seeking || audio.readyState < 3) head = real;
      else { head += dt / 1000; const off = real - head; head = Math.abs(off) > .25 ? real : head + off * .08; }
    }
    const a = moveLetters(now, dt), b = drawWave(now), c = moveVideo(dt);
    showTime();
    frame = a || b || c || !audio.paused ? requestAnimationFrame(tick) : 0;
  }
  function wake() { if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick); } }

  function measure() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    fitLetters(dpr);
    wake();
  }
  addEventListener('resize', measure);
  document.fonts.load('800 100px Syne', NAME).then(measure, () => {});

  /* ---------- controls ---------- */
  $('entry').onclick = () => {
    if (entered) return;
    entered = true; enteredAt = performance.now();
    body.classList.add('entered');
    $('main').inert = false;
    video.play().catch(() => {});
    start(1400);
    $('play').focus({ preventScroll: true });
  };
  $('play').onclick = () => playing ? stop() : start();
  $('prev').onclick = () => select(index - 1, true);
  $('next').onclick = () => select(index + 1, true);

  const jump = t => { if (!switching) { audio.currentTime = head = clamp(t, 0, Math.max(0, length() - .1)); lastSecond = ''; wake(); } };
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
  audio.onplay = audio.onseeked = audio.ondurationchange = wake;
  audio.onplaying = wake;
  audio.onpause = () => { if (playing && !switching && !audio.ended) { playing = false; showState(); } };   // headphones, phone calls
  if ('mediaSession' in navigator) {
    const on = (name, fn) => { try { navigator.mediaSession.setActionHandler(name, fn); } catch { /* not supported here */ } };
    on('play', () => start()); on('pause', stop);
    on('previoustrack', () => select(index - 1, true)); on('nexttrack', () => select(index + 1, true));
    on('seekto', d => jump(d.seekTime));
  }

  showMotion();
  measure();
  select(0, false);
})();
