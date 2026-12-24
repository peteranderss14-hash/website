/* The drop: the lettering turns to chrome, breaks into solid pieces, and slams back together.
   drops.js holds two other things it can do instead: melt into liquid metal, or blow away as gold dust.
   Draws on its own hidden canvas; scene.js puts the pieces behind and in front of the people in the video. */
'use strict';

window.createShatter = video => {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: 'high-performance' });
  if (!gl) return null;
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x)), mix = (a, b, k) => a + (b - a) * k, rand = (a, b) => a + Math.random() * (b - a);
  const LAYERS = 26, SIZE = 15;                     // most copies of a piece that make up its thickness; numbers per corner

  const PIECES = [`#version 300 es
    in vec4 pos; in vec3 at; in vec3 across; in vec3 up; in vec2 kind;
    out vec3 vAt; out vec3 vAcross; out vec3 vUp; out vec2 vKind; out vec2 vScreen;
    void main() { gl_Position = pos; vAt = at; vAcross = across; vUp = up; vKind = kind; vScreen = pos.xy / pos.w; }`, `#version 300 es
    precision highp float;
    uniform sampler2D stencil, height, room;
    uniform vec2 texel; uniform float wipe, crack, share, flash, aspect, bevel, gold;
    in vec3 vAt; in vec3 vAcross; in vec3 vUp; in vec2 vKind; in vec2 vScreen;
    out vec4 o;
    ${DROPS.METAL}
    void main() {
      bool splinter = vAt.x < -.5;
      float a = splinter ? 1. : texture(stencil, vAt.xy).a;
      if (a < .02) discard;
      vec2 slope = splinter ? vec2(0) : vec2(
        texture(height, vAt.xy - vec2(texel.x, 0)).r - texture(height, vAt.xy + vec2(texel.x, 0)).r,
        texture(height, vAt.xy + vec2(0, texel.y)).r - texture(height, vAt.xy - vec2(0, texel.y)).r);
      vec3 n = normalize(vec3(slope * bevel, 1));
      vec3 face = normalize(cross(vAcross, vUp));
      n = normalize(vAcross * n.x + vUp * n.y + face * n.z);
      vec3 film, c = metal(n, vScreen, aspect, room, share, film);
      if (vKind.x < .99) {                          // the cut sides: brushed metal, brightest along the front rim
        float rim = smoothstep(.80, .97, vKind.x);
        vec3 side = film * (.35 + .75 * smoothstep(-.6, .8, face.x * .6 + face.y)) + studio(face.y * .9 + face.x * .35) * .30;
        c = mix(side * (.45 + .5 * vKind.x), side + .45, rim * .7);
      }
      c *= mix(vec3(1), vec3(1.16, .84, .40), gold);
      float width = fwidth(vAt.z) * 1.3, seam = splinter ? 0. : 1. - smoothstep(width * .4, width, vAt.z);
      c += seam * crack * vec3(1.5, 1.15, .75) + flash * vec3(1., .93, .82);
      float done = smoothstep(-.05, .05, wipe - vAt.x * .86 - (1. - vAt.y) * .14);
      vec3 paper = vec3(.953, .925, .863);
      if (!splinter) { c = mix(paper, c, done); c += (1. - abs(done * 2. - 1.)) * vec3(.9, .8, .6); }  // a bright line where it changes
      a *= splinter ? vKind.y : 1.;
      o = vec4(min(c, 1.) * a, a);
    }`];
  const BLUR = [`#version 300 es
    in vec4 pos; out vec2 uv; void main() { uv = pos.xy * .5 + .5; gl_Position = vec4(pos.xy, 0, 1); }`, `#version 300 es
    precision highp float; uniform sampler2D source; uniform vec2 by; uniform float alpha; in vec2 uv; out vec4 o;
    void main() { float t = 0., w = 0.; for (int i = -9; i <= 9; i++) { float k = exp(-float(i * i) / 32.); vec4 c = texture(source, uv + by * float(i)); t += k * mix(c.r, c.a, alpha); w += k; } o = vec4(t / w, 0, 0, 1); }`];
  function build([vertex, fragment]) {
    const p = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    ['pos', 'at', 'across', 'up', 'kind'].forEach((name, i) => gl.bindAttribLocation(p, i, name));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const at = {};
    return { p, at: name => at[name] ??= gl.getUniformLocation(p, name) };
  }
  let pieces, blur;
  try { pieces = build(PIECES); blur = build(BLUR); } catch (err) { console.warn('Shatter effect off:', err.message); return null; }

  const canFloat = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  gl.getExtension('OES_texture_float_linear');
  const texture = mip => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  };
  const stencil = texture(), room = texture(true), soft = [texture(), texture()], targets = [gl.createFramebuffer(), gl.createFramebuffer()];
  const corners = gl.createBuffer(), sheet = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, sheet); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 0, 1, 3, -1, 0, 1, -1, 3, 0, 1]), gl.STATIC_DRAW);
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; });

  const mask = document.createElement('canvas'), maskPen = mask.getContext('2d');
  const tiny = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const mirror = document.createElement('canvas'), mirrorPen = mirror.getContext('2d');
  mirror.width = 256; mirror.height = 144;
  let lost = false, W = 1, H = 1, scale = 1, box = null, bits = [], letterSize = 100, data = new Float32Array(0), softSize = [0, 0], show = null;

  /* ---------- breaking: every letter's box is cut into cells around random points ---------- */
  function clip(cell, mx, my, nx, ny) {             // keep the part of a cell on the near side of a line
    const out = [];
    for (let i = 0; i < cell.length; i++) {
      const a = cell[i], b = cell[(i + 1) % cell.length], da = (a[0] - mx) * nx + (a[1] - my) * ny, db = (b[0] - mx) * nx + (b[1] - my) * ny;
      if (da <= 0) out.push(a);
      if (da * db < 0) { const k = da / (da - db); out.push([mix(a[0], b[0], k), mix(a[1], b[1], k)]); }
    }
    return out;
  }
  function plan(scene, count) {
    const letters = scene.letters, edges = letters.map((l, i) => i ? (letters[i - 1].x + letters[i - 1].wide + l.x) / 2 : 0).concat(W);
    box = scene.room(); bits = [];
    letters.forEach((l, i) => {
      const x0 = edges[i], x1 = edges[i + 1], inner = [Math.max(x0, l.x), Math.min(x1, l.x + l.wide)], seeds = [];
      const cols = Math.max(2, Math.round(Math.sqrt(count * (inner[1] - inner[0]) / box.h))), rows = Math.max(3, Math.round(count / cols));
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) seeds.push([mix(inner[0], inner[1], (c + rand(.08, .92)) / cols), box.y + box.h * (r + rand(.08, .92)) / rows]);
      seeds.forEach((s, j) => {
        let cell = [[x0, box.y], [x1, box.y], [x1, box.y + box.h], [x0, box.y + box.h]];
        seeds.forEach((q, k) => { if (k !== j && cell.length) cell = clip(cell, (s[0] + q[0]) / 2, (s[1] + q[1]) / 2, q[0] - s[0], q[1] - s[1]); });
        if (cell.length > 2) bits.push({ letter: l, foot: scene.foot(l), cell, cx: s[0], cy: s[1], home: true });
      });
    });
    bits.forEach(launch);
  }
  function launch(b) {
    const deep = H * 1.35, side = (b.cx - W / 2) / (W / 2), high = (box.y + box.h * .6 - b.cy) / box.h, near = Math.random();
    b.vx = side * W * .26 + rand(-.13, .13) * W; b.vy = high * H * .34 + rand(-.10, .30) * H;
    b.vz = near < .3 ? -deep * rand(.25, 1.1) : near > .93 ? deep * rand(.52, .7) : deep * rand(.04, .46);
    const a = rand(0, 6.283), t = rand(-.75, .75); b.ax = Math.cos(a) * Math.sqrt(1 - t * t); b.ay = Math.sin(a) * Math.sqrt(1 - t * t); b.az = t;
    b.turn = rand(2.2, 6.5) * (Math.random() < .5 ? -1 : 1); b.wait = rand(0, .12);
    b.px = b.py = b.pvx = b.pvy = b.ps = b.pvs = 0;
  }
  /** The moment of the break: throw away empty cells, balance the rest, and add splinters. */
  function shatter(splinters) {
    const w = 256, h = Math.max(8, Math.round(w * box.h / W)); tiny.canvas.width = w; tiny.canvas.height = h; tiny.drawImage(mask, 0, 0, w, h);
    const px = tiny.getImageData(0, 0, w, h).data;
    bits = bits.filter(b => {
      let n = 0, sx = 0, sy = 0; const xs = b.cell.map(p => p[0]), ys = b.cell.map(p => p[1]);
      for (let y = Math.floor((Math.min(...ys) - box.y) / box.h * h); y < (Math.max(...ys) - box.y) / box.h * h; y++) for (let x = Math.floor(Math.min(...xs) / W * w); x < Math.max(...xs) / W * w; x++) {
        const X = (x + .5) / w * W, Y = box.y + (y + .5) / h * box.h;
        if (y < 0 || x < 0 || y >= h || x >= w || px[(y * w + x) * 4 + 3] < 90) continue;
        if (b.cell.every((p, i) => { const q = b.cell[(i + 1) % b.cell.length]; return (q[0] - p[0]) * (Y - p[1]) - (q[1] - p[1]) * (X - p[0]) >= -1; })) { n++; sx += X; sy += Y; }
      }
      if (!n) return false;
      b.cx = sx / n; b.cy = sy / n; launch(b); return true;
    });
    const whole = bits.length;
    for (let i = 0; i < splinters && whole; i++) {
      const from = bits[Math.floor(Math.random() * whole)], r = rand(2, 9) * Math.min(1.3, W / 900), a = rand(0, 6.28), cx = from.cx + rand(-20, 20), cy = from.cy + rand(-20, 20);
      const b = { letter: from.letter, foot: from.foot, cx, cy, splinter: true, cell: [0, 2.1, 4.2].map(q => [cx + Math.cos(a + q) * r * rand(.5, 1.5), cy + Math.sin(a + q) * r * rand(.4, 1)]) };
      launch(b); b.vx *= rand(1, 2.1); b.vy *= rand(1, 1.9); b.turn *= 2.4; bits.push(b);
    }
  }

  /* ---------- where every piece is, from the time since the break alone, so it always ends on the beat ---------- */
  /** Whatever is in the air can be shoved by the mouse or a finger, and slides when a phone is tilted. x, y: where it is on screen. */
  function push(b, x, y, o, reach, friction) {
    const s = o.dt / 1000, keep = Math.exp(-s * friction), { pointer: p, tilt } = o;
    b.sx = x; b.sy = y; b.pvx *= keep; b.pvy *= keep;
    if (b.pvs !== undefined) { b.pvs *= keep; b.ps += b.pvs * s; }
    if (p.speed > .04) {
      const dx = x - p.x, dy = y - p.y, d = Math.hypot(dx, dy);
      if (d < reach) {
        const k = (1 - d / reach) * (1 - Math.exp(-o.dt / 40)), out = Math.min(1, p.speed) * 900 / (d + 1);
        b.pvx += (p.vx * 1000 - b.pvx) * k * .8 + dx * out * k; b.pvy += (p.vy * 1000 - b.pvy) * k * .8 + dy * out * k;
        if (b.pvs !== undefined) b.pvs += (Math.random() < .5 ? -1 : 1) * k * 26 * Math.min(1, p.speed);
      }
    }
    b.pvx += tilt.x * W * 3.2 * s; b.pvy += tilt.y * H * 2.2 * s;
    b.px += b.pvx * s; b.py += b.pvy * s;
  }
  function place(t, long, foot, thick, o) {
    const deep = H * 1.35, cy = Math.cos(o.yaw), sy = Math.sin(o.yaw);
    for (const b of bits) {
      if (t <= 0) { b.x = b.y = b.z = b.angle = 0; b.fade = 1; } else {
        const from = o.hang ? .84 + b.wait * .4 : .44 + b.wait, k = clamp((t - long * from) / (long * (1 - from)), 0, 1), stay = 1 - k ** 3.4;       // falls back slowly, then slams shut
        const run = o.hang ? .05 * t + .28 * (1 - Math.exp(-t * 3.4)) : t;                             // time all but stops while it hangs
        const out = 1 - Math.exp(-t * 5.2), slow = .8 * out + .2 * Math.min(1.4, run / long * 1.5), near = Math.max(.1, 1 - b.z / deep);
        push(b, b.cx + (b.x || 0) / near, b.cy - (b.y || 0) / near, o, Math.min(W, H) * .2 + 40, 1.5);
        b.x = (b.vx * slow + b.px) * stay; b.y = (b.vy * slow - H * .05 * run * run / long - b.py) * stay; b.z = Math.min(b.vz * slow * stay, deep * .74);
        b.angle = (b.turn * (.62 * out + .5 * run / long) + b.ps) * stay; b.fade = b.splinter ? clamp((1 - run / long) * 2.2, 0, 1) * (o.hang ? stay : 1) : 1;
      }
      b.drop = foot(b.letter) - b.foot;
    }
    bits.sort((p, q) => p.z - q.z);
    const need = bits.reduce((n, b) => n + b.cell.length * (b.splinter ? 6 : 3 * LAYERS + 6), 0) * SIZE;
    if (data.length < need) data = new Float32Array(need);
    let i = 0; show = { back: [0, 0], front: [0, 0] };
    for (const b of bits) {
      const c = Math.cos(b.angle), s = Math.sin(b.angle), n = 1 - c, { ax, ay, az } = b;
      const X = [c + ax * ax * n, ay * ax * n + az * s, az * ax * n - ay * s], Y = [ax * ay * n - az * s, c + ay * ay * n, az * ay * n + ax * s], Z = [ax * az * n + ay * s, ay * az * n - ax * s, c + az * az * n];
      if (sy) for (const v of [X, Y, Z]) [v[0], v[2]] = [v[0] * cy + v[2] * sy, v[2] * cy - v[0] * sy];       // the camera has moved round
      const midX = (b.cx - W / 2 + b.x) * cy + b.z * sy, midZ = Math.min(b.z * cy - (b.cx - W / 2 + b.x) * sy, deep * .8);
      // As many copies as it takes to look solid from this side: few when it faces us, more when it is edge-on or close.
      const seen = thick * Math.hypot(Z[0], Z[1]) / Math.max(.1, 1 - b.z / deep) * scale;
      const layers = t <= 0 ? 1 : b.splinter ? 2 : clamp(Math.ceil(seen / 1.15) + 1, 2, LAYERS), start = i / SIZE, grow = t <= 0 ? 1.006 : 1;                       // no hairlines between resting pieces
      const mx = b.cell.reduce((a, p) => a + p[0], 0) / b.cell.length, my = b.cell.reduce((a, p) => a + p[1], 0) / b.cell.length;
      const put = (px, py, edge, depth, lit, across, up) => {
        const dx = (px - b.cx) * grow, dy = -(py - b.cy) * grow;
        const x = midX + X[0] * dx + Y[0] * dy + Z[0] * depth, y = H / 2 - b.cy - b.drop + b.y + X[1] * dx + Y[1] * dy + Z[1] * depth, z = midZ + X[2] * dx + Y[2] * dy + Z[2] * depth;
        data[i++] = x / (W / 2); data[i++] = y / (H / 2); data[i++] = 0; data[i++] = Math.max(.1, 1 - z / deep);
        data[i++] = b.splinter ? -1 : px / W; data[i++] = (py - box.y) / box.h; data[i++] = edge;
        data[i++] = across[0]; data[i++] = across[1]; data[i++] = across[2]; data[i++] = up[0]; data[i++] = up[1]; data[i++] = up[2];
        data[i++] = lit; data[i++] = b.fade;
      };
      const walls = () => {                           // the broken sides: solid from front to back
        for (let j = 0; j < b.cell.length; j++) {
          const p = b.cell[j], q = b.cell[(j + 1) % b.cell.length], ex = q[0] - p[0], ey = p[1] - q[1], far = Math.hypot(ex, ey) || 1, E = [0, 1, 2].map(k => (X[k] * ex + Y[k] * ey) / far);
          if (Z[0] * E[1] - Z[1] * E[0] <= 0) continue;                      // on the far side
          const near = Z[2] > 0 ? 0 : -thick, off = -thick - near;
          for (const [c, d] of [[p, near], [q, near], [q, off], [p, near], [q, off], [p, off]]) put(c[0], c[1], 1, d, d === near ? .985 : 0, Z, E);
        }
      };
      for (let layer = 0; layer < layers; layer++) {                           // from the side facing away to the side facing us
        const lit = layers === 1 ? 1 : layer / (layers - 1), depth = layers === 1 ? 0 : (Z[2] > 0 ? lit - 1 : -lit) * thick * (b.splinter ? .2 : 1);
        if (layer === layers - 1 && layers > 1 && !b.splinter) walls();
        for (let j = 0; j < b.cell.length; j++) { const p = b.cell[j], q = b.cell[(j + 1) % b.cell.length]; put(mx, my, 1, depth, lit, X, Y); put(p[0], p[1], 0, depth, lit, X, Y); put(q[0], q[1], 0, depth, lit, X, Y); }
      }
      const part = b.z > 0 ? show.front : show.back;                       // sorted, so each part is one run of corners
      if (!part[1]) part[0] = start;
      part[1] += i / SIZE - start;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, corners); gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, i), gl.DYNAMIC_DRAW);
  }

  /** Points spread evenly inside the lettering, for the effects that rebuild it from small parts. */
  function spots(scene) {
    const w = Math.min(mask.width, 900), h = Math.max(8, Math.round(w * box.h / W)); tiny.canvas.width = w; tiny.canvas.height = h; tiny.drawImage(mask, 0, 0, w, h);
    const px = tiny.getImageData(0, 0, w, h).data, list = [], { letters } = scene, ends = letters.map((l, i) => letters[i + 1] ? (l.x + l.wide + letters[i + 1].x) / 2 : 1e9);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 120) { const X = (x + .5) / w * W; list.push({ x: X, y: box.y + (y + .5) / h * box.h, step: W / w, letter: letters[ends.findIndex(e => X < e)] }); }
    return list;
  }
  const kit = {
    page: { get W() { return W; }, get H() { return H; }, get scale() { return scale; } }, room, height: soft[1], box: () => box, push,
    build(...pair) { try { return build(pair); } catch (err) { console.warn('One drop effect off:', err.message); return null; } },
    clear() { gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); },
  };
  const others = { liquid: canFloat ? DROPS.createLiquid(gl, kit) : null, dust: DROPS.createDust(gl, kit) };
  let style = 'glass', active = null, stage = null;

  function copyLetters(scene) {                      // the lettering as it stands right now, sharp and as a soft height map
    const k = Math.min(scale, 2048 / W), w = Math.round(W * k), h = Math.max(4, Math.round(box.h * k));
    if (mask.width !== w || mask.height !== h) { mask.width = w; mask.height = h; } else { maskPen.setTransform(1, 0, 0, 1, 0, 0); maskPen.clearRect(0, 0, w, h); }
    scene.stencil(maskPen, k, box.y);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, stencil);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask);
    const sw = Math.round(w / 2), sh = Math.round(h / 2);
    if (softSize[0] !== sw || softSize[1] !== sh) {
      softSize = [sw, sh];
      soft.forEach((t, i) => {
        gl.bindTexture(gl.TEXTURE_2D, t);
        canFloat ? gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, sw, sh, 0, gl.RGBA, gl.HALF_FLOAT, null) : gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sw, sh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, targets[i]); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      });
    }
    const step = scene.size * .036 / 4;              // the bevel is a share of the letter size
    gl.useProgram(blur.p); gl.disable(gl.BLEND); gl.viewport(0, 0, sw, sh);
    gl.bindBuffer(gl.ARRAY_BUFFER, sheet);
    for (let a = 0; a < 5; a++) gl.disableVertexAttribArray(a);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.uniform1i(blur.at('source'), 0);
    [[stencil, step / W, 0, 1], [soft[0], 0, step / box.h, 0]].forEach(([from, x, y, alpha], i) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, targets[i]); gl.bindTexture(gl.TEXTURE_2D, from);
      gl.uniform2f(blur.at('by'), x, y); gl.uniform1f(blur.at('alpha'), alpha); gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function takeRoom(share) {                         // what the chrome reflects: the video itself
    if (video.readyState < 2) return;
    mirrorPen.drawImage(video, 0, 0, video.videoWidth, video.videoHeight * share, 0, 0, mirror.width, mirror.height);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, room);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mirror); gl.generateMipmap(gl.TEXTURE_2D);
  }

  let look = { wipe: 0, crack: 0, flash: 0, gold: 0 };
  return {
    get ready() { return !lost && bits.length > 0; },
    get pieces() { return bits.length; },
    resize(w, h, s) { W = w; H = h; scale = s; canvas.width = Math.round(w * s); canvas.height = Math.round(h * s); bits = []; },
    /** kind: 'glass', 'liquid' or 'dust'. One this device can't do becomes glass; the one in use is returned. */
    plan(scene, count, kind = 'glass') { style = others[kind] ? kind : 'glass'; active = null; plan(scene, count); return style; },
    shatter(scene, many) { if (style === 'glass') shatter(many ? 110 : 45); else others[style].start(scene, spots(scene), many); },
    clear() { bits = []; active = null; others.liquid?.clear(); others.dust?.clear(); }, sweep() { bits = bits.filter(b => !b.splinter); },
    /** A tap or click: everything in the air is thrown away from it. */
    poke(x, y) {
      if (active === others.dust) return active?.blow(x, y);
      for (const b of active ? active.beads : bits) {
        if (b.sx === undefined) continue;
        const dx = b.sx - x, dy = b.sy - y, d = Math.hypot(dx, dy) + 1, k = Math.exp(-d * d / (W * H * .05)) * H * 1.5;
        b.pvx += dx / d * k; b.pvy += dy / d * k; if (b.pvs !== undefined) b.pvs += (Math.random() - .5) * k * .03;
      }
    },
    /** Once per frame. t: seconds since the break, or 0 while whole. long: seconds until everything is back.
        o: dt, pointer, tilt, hang (time stops in between), yaw (how far the camera has moved round), loud (each letter's music). */
    update(scene, share, t, long, next, o) {
      look = next; letterSize = scene.size; stage = scene;
      if (t <= 0) copyLetters(scene);
      takeRoom(share);
      active = t > 0 && style !== 'glass' ? others[style] : null;
      if (active) active.update(scene, t, long, look, o); else place(t, long, scene.foot, scene.size * .07, o);
    },
    /** part: 'back' or 'front' of the people. Returns the canvas, or null when there is nothing there. */
    draw(part) {
      if (lost) return null;
      if (active) return active.draw(part, stage) ? canvas : null;
      if (!show || !show[part][1]) return null;
      kit.clear();
      gl.useProgram(pieces.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      [['stencil', stencil], ['height', soft[1]], ['room', room]].forEach(([name, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(pieces.at(name), i); });
      const step = scaleStep();
      gl.uniform2f(pieces.at('texel'), step / W, step / box.h); gl.uniform1f(pieces.at('aspect'), W / H); gl.uniform1f(pieces.at('share'), 1);
      gl.uniform1f(pieces.at('bevel'), .052 * letterSize / step);          // the same roundness at every letter size
      for (const k of ['wipe', 'crack', 'flash', 'gold']) gl.uniform1f(pieces.at(k), look[k]);
      gl.bindBuffer(gl.ARRAY_BUFFER, corners);
      [4, 3, 3, 3, 2].reduce((from, n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, SIZE * 4, from * 4); return from + n; }, 0);
      gl.drawArrays(gl.TRIANGLES, show[part][0], show[part][1]);
      return canvas;
    },
  };
  function scaleStep() { return Math.max(1.5, 2 / Math.min(scale, 2048 / W)); }
};
