/* Two windows, one world: open the page twice and the windows find each other. Liquid metal stretches between them
   across the desktop, and the newer window plays the same song and the same moment as the older one, silently.
   Everything stays on this computer: the windows talk through a BroadcastChannel, nothing is sent anywhere. */
'use strict';

window.createWindows = ({ film, scene, app }) => {
  if (!window.BroadcastChannel || !film) return null;
  const { gl, build, canFloat } = film.kit, NODES = 14, MOST = 3;
  const id = Math.random().toString(36).slice(2, 10), born = Date.now() + Math.random(), line = new BroadcastChannel('madison');
  const peers = new Map(), ropes = new Map();      // ropes: by the ids of the two windows they join
  let off = null, shader, saidAt = 0, following = false, checkedAt = 0;
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

  addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && e.screenX) off = [e.screenX - e.clientX - screenX, e.screenY - e.clientY - screenY]; }, { passive: true });
  function rect() {                                 // where the page itself is on the desktop
    const side = Math.max(0, (outerWidth - innerWidth) / 2), [x, y] = off || [side, Math.max(0, outerHeight - innerHeight - side)];
    return [screenX + x, screenY + y, innerWidth, innerHeight];
  }
  const middle = () => { const l = scene.letters[3]; return [l.x + l.wide / 2, scene.foot(l) - scene.size * .42 * l.tall]; };
  function me() { const r = rect(), m = middle(); return { type: 'here', id, born, rect: r, at: [r[0] + m[0], r[1] + m[1]], now: Date.now(), ...mood() }; }
  const mood = () => { const s = app.state(); return { ...s, entered: s.entered && screenX > -20000 }; };      // Windows parks minimized windows far off the desktop
  const older = () => [...peers.values()].filter(p => p.entered && p.born < born).sort((a, b) => a.born - b.born)[0];

  line.onmessage = ({ data }) => {
    if (!data || data.id === id) return;
    if (data.type === 'bye') { const p = peers.get(data.id); if (p) p.gone = true; settle(); return; }
    if (data.type === 'act') { app.act(data.kind); return; }
    if (data.type !== 'here') return;
    const fresh = !peers.has(data.id);
    peers.set(data.id, { ...data, heard: performance.now(), gone: false });
    if (data.ropes) for (const [key, nodes] of data.ropes) { const r = ropes.get(key) || { join: 0 }; ropes.set(key, Object.assign(r, { nodes, theirs: performance.now() })); }
    if (fresh) { say(); app.wake(); }
    settle();
  };
  function settle() {
    const lead = older();
    if (lead && !lead.gone) { if (!following) { following = true; app.follow(true); } const now = performance.now(); if (now - checkedAt > 700) { checkedAt = now; app.match(lead, (Date.now() - lead.now) / 1000); } }
    else if (following) { following = false; app.follow(false); }
  }
  function say(extra) { saidAt = performance.now(); line.postMessage({ ...me(), ...extra }); }
  setInterval(() => {                               // keeps saying hello even while nothing is drawn
    const now = performance.now();
    for (const [k, p] of peers) if (p.gone || now - p.heard > 3200) { peers.delete(k); p.gone = true; settle(); }
    if (now - saidAt > 600) say();
  }, 700);
  addEventListener('pagehide', () => line.postMessage({ type: 'bye', id }));

  /* ---------- the rope of metal, in desktop pixels, moved by the older of the two windows ---------- */
  function move(rope, a, b, dt) {
    const n = NODES;
    if (!rope.pos) { rope.pos = Array.from({ length: n }, (_, i) => { const k = i / (n - 1); return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, 0, 0]; }); rope.nodes = rope.pos; }
    const far = Math.hypot(b[0] - a[0], b[1] - a[1]), rest = far * 1.03 / (n - 1);
    for (let left = Math.min(dt, 40); left > 0; left -= 8) {
      const h = Math.min(left, 8) / 1000;
      rope.pos[0][0] = a[0]; rope.pos[0][1] = a[1]; rope.pos[n - 1][0] = b[0]; rope.pos[n - 1][1] = b[1];
      for (let i = 1; i < n - 1; i++) {
        const p = rope.pos[i]; let fx = 0, fy = 260;
        for (const q of [rope.pos[i - 1], rope.pos[i + 1]]) { const dx = q[0] - p[0], dy = q[1] - p[1], d = Math.hypot(dx, dy) || 1, f = (d - rest) * 420 + d * 18; fx += dx / d * f; fy += dy / d * f; }
        p[2] = (p[2] + fx * h) * Math.exp(-h * 3.4); p[3] = (p[3] + fy * h) * Math.exp(-h * 3.4);
      }
      for (let i = 1; i < n - 1; i++) { const p = rope.pos[i]; p[0] += p[2] * h; p[1] += p[3] * h; }
    }
    rope.nodes = rope.pos;
  }
  const FRAGMENT = `#version 300 es
    precision highp float; in vec2 uv; out vec4 o;
    uniform sampler2D film; uniform vec3 nodes[${NODES * MOST}]; uniform int ropes; uniform vec2 page; uniform float share, time;
    ${window.DROPS ? DROPS.METAL : ''}
    void main() {
      vec2 p = vec2(uv.x, 1. - uv.y) * page, grad = vec2(0); float sum = 0., size = 0.; const float K = 15.;
      for (int r = 0; r < ropes; r++) for (int i = 0; i < ${NODES - 1}; i++) {
        vec3 a = nodes[r * ${NODES} + i], b = nodes[r * ${NODES} + i + 1]; if (a.z + b.z < 1.) continue;
        vec2 ab = b.xy - a.xy, to = p - a.xy; float h = clamp(dot(to, ab) / max(dot(ab, ab), .01), 0., 1.); vec2 d = to - ab * h;
        float far = length(d), thick = mix(a.z, b.z, h), w = exp(-clamp((far - thick) / K, -8., 12.)); sum += w; grad += d / max(far, .5) * w; size += thick * w;
      }
      if (sum < .6) discard;
      float d = -K * log(sum), deep = clamp(-d / (size / sum), 0., 1.), out_ = 1. - deep;
      vec2 at = uv * 2. - 1.; float aspect = page.x / page.y;
      vec3 n = normalize(vec3(grad / sum * vec2(1, -1) * out_ * 1.05, sqrt(max(1. - out_ * out_, .02))));
      n = normalize(n + vec3(sin(p.y * .045 + time * 2.4), sin(p.x * .038 - time * 2.), 0) * .10 * deep);
      vec3 eye = normalize(vec3(at * vec2(aspect, 1) * .42, -1)), r = reflect(eye, n);
      vec2 look = r.xy / (2. * sqrt(max(dot(r.xy, r.xy) + (r.z + 1.) * (r.z + 1.), .02))), q = 1. - abs(1. - mod(.5 + look * 1.25 + at * vec2(.3, .22), 2.));
      vec3 room = textureLod(film, vec2(q.x, 1. - share + share * q.y), 0.).rgb, light = studio(clamp(look.y * 2.1 + at.y * .22, -1., 1.));
      vec3 c = room * (.55 + light * 1.5) + light * .52 + pow(max(dot(r, normalize(vec3(-.45, .62, .64))), 0.), 70.) * 2.4 + pow(max(dot(r, normalize(vec3(.7, .2, .5))), 0.), 26.) * vec3(.55, .42, .28);
      c = c * c * (3. - 2. * min(c, 1.)) * .55 + c * .5 + pow(1. - n.z, 3.) * .12;
      float a = smoothstep(1., -1., d); o = vec4(min(c, 1.) * a, a);
    }`;

  const packed = new Float32Array(NODES * MOST * 3);
  let seen = 0;
  function update(now, dt) {
    const all = [{ id, born, me: true }, ...[...peers.values()]].filter(p => p.me || p.entered).sort((a, b) => a.born - b.born), mine = me(), keys = new Set(), shared = [];
    if (!mood().entered || all.length < 2) { if (!ropes.size) return; }
    else for (let i = 0; i + 1 < all.length && i < MOST; i++) {
      const [a, b] = [all[i], all[i + 1]], key = a.id + b.id; keys.add(key);
      let rope = ropes.get(key); if (!rope) ropes.set(key, rope = { join: 0 });
      rope.alive = true; rope.away = a.me ? 1 : 0;
      if (a.me) { move(rope, mine.at, b.at, dt); shared.push([key, rope.nodes.map(p => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10])]); }
    }
    for (const [key, rope] of ropes) {
      const was = rope.join, there = keys.has(key) && rope.nodes;
      rope.join = clamp(was + (there ? dt / 1500 : -dt / 420), 0, 1);
      if (was < 1 && rope.join >= 1) app.met(...toPage(rope.nodes[NODES >> 1]));
      if (!there && rope.join <= 0) ropes.delete(key);
    }
    if (peers.size) say(shared.length ? { ropes: shared } : null);      // every frame while someone is listening
    seen = now;
  }
  const toPage = p => { const r = rect(); return [p[0] - r[0], p[1] - r[1]]; };

  /** The metal as a picture for scene.js, which weaves it through the letters. Borrows the video's canvas, so it goes before the video is drawn. */
  const skin = document.createElement('canvas'), pen = skin.getContext('2d');
  function draw(now, loud, cut, front) {
    if (!ropes.size || !canFloat || !window.DROPS || !film.kit.alive) return null;
    if (shader === undefined) try { shader = build(FRAGMENT); } catch (err) { console.warn('No link between windows:', err.message); shader = null; }
    if (!shader) return null;
    const r = rect(), t = now / 1000; let k = 0;
    for (const rope of ropes.values()) {
      if (!rope.nodes || k >= MOST) continue;
      const list = rope.nodes; let long = 0; for (let i = 1; i < NODES; i++) long += Math.hypot(list[i][0] - list[i - 1][0], list[i][1] - list[i - 1][1]);
      const thick = clamp(Math.min(innerWidth, 1500) * .046 * Math.sqrt(760 / Math.max(long, 200)), 16, 84) * (1 + .25 * loud), reach = rope.join < 1 ? rope.join * .58 : 1;
      for (let i = 0; i < NODES; i++) {
        const u = i / (NODES - 1), near = Math.min(u, 1 - u) * 2, grown = clamp((reach - near) * 9, 0, 1), wave = Math.exp(-(((u - (Date.now() / 1400) % 1.4 + .2) * 7) ** 2)), j = (k * NODES + i) * 3;
        const end = Math.exp(-near * near * 34) * Math.min(46, innerWidth * .036);
        packed[j] = list[i][0] - r[0]; packed[j + 1] = list[i][1] - r[1] + Math.sin(t * 2.1 + i * .9) * 5;
        packed[j + 2] = (thick * (.72 + .55 * wave + .16 * Math.sin(t * 3 + i * 1.7)) + end) * grown;
      }
      k++;
    }
    if (!k) return null;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; const s = film.kit.canvas.width / innerWidth;
    for (let i = 0; i < k * NODES; i++) { const g = packed[i * 3 + 2] + 60; x0 = Math.min(x0, packed[i * 3] - g); x1 = Math.max(x1, packed[i * 3] + g); y0 = Math.min(y0, packed[i * 3 + 1] - g); y1 = Math.max(y1, packed[i * 3 + 1] + g); }
    x0 = clamp(x0, 0, innerWidth); x1 = clamp(x1, 0, innerWidth); y0 = clamp(y0, 0, innerHeight); y1 = clamp(y1, 0, innerHeight);
    if (x1 - x0 < 1 || y1 - y0 < 1) return null;
    gl.useProgram(shader.program); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, film.kit.canvas.width, film.kit.canvas.height);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, film.kit.film); gl.uniform1i(shader.at('film'), 0);
    gl.uniform3fv(shader.at('nodes[0]'), packed); gl.uniform1i(shader.at('ropes'), k); gl.uniform2f(shader.at('page'), innerWidth, innerHeight); gl.uniform1f(shader.at('share'), app.share); gl.uniform1f(shader.at('time'), t % 1000);
    const { width: cw, height: ch } = film.kit.canvas, bx = Math.floor(x0 * s), by = Math.floor(y0 * s), bw = Math.min(cw - bx, Math.ceil((x1 - x0) * s) + 1), bh = Math.min(ch - by, Math.ceil((y1 - y0) * s) + 1);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(bx, ch - by - bh, bw, bh); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.SCISSOR_TEST);
    if (skin.width !== cw || skin.height !== ch) { skin.width = cw; skin.height = ch; } else pen.clearRect(0, 0, cw, ch);
    pen.globalCompositeOperation = 'source-over'; pen.globalAlpha = 1; pen.drawImage(film.kit.canvas, bx, by, bw, bh, bx, by, bw, bh);
    if (cut) { pen.globalCompositeOperation = 'destination-out'; pen.globalAlpha = Math.max(front, .001); pen.drawImage(cut, 0, 0, cw, ch); }      // people stand in front of it
    return skin;
  }

  say();
  return {
    update, draw,
    get linked() { return ropes.size > 0; }, get following() { return following; }, get count() { return peers.size; },
    act(kind) { if (peers.size) line.postMessage({ type: 'act', id, kind }); },
    open() {                                        // a second window beside this one, only ever from a click or a key
      const w = Math.round(clamp(screen.availWidth * .36, 440, 760)), h = Math.round(clamp(screen.availHeight * .66, 680, 820)), right = screenX + outerWidth + w < screen.availWidth + (screen.availLeft || 0);
      return !!window.open(location.pathname, 'madison-two', `popup,width=${w},height=${h},left=${right ? screenX + outerWidth + 60 : Math.max(0, screen.availWidth - w - 40)},top=${screenY + 80}`);
    },
  };
};
