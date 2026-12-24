/* The whole screen as a sheet of glass: takes a picture of the page, cracks it from one point and drops the pieces.
   Used when entering and when the song changes. Draws on its own canvas, just under the controls. */
'use strict';

window.createMirror = canvas => {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, depth: true, powerPreference: 'high-performance' });
  if (!gl) return null;
  const rand = (a, b) => a + Math.random() * (b - a), mix = (a, b, k) => a + (b - a) * k;
  const SIZE = 15;                                  // numbers per corner

  const VERTEX = `#version 300 es
    layout(location = 0) in vec3 pos; layout(location = 1) in vec2 mid; layout(location = 2) in vec4 dice; layout(location = 3) in vec4 info; layout(location = 4) in vec2 out2;
    uniform vec2 page, hit; uniform float t, hold, half_;
    out vec2 vAt; out vec3 vNormal; out vec3 vPlace; flat out vec4 vDice; flat out float vFace; out float vEdge; out float vFade; out float vLoose;
    vec3 turn(vec3 v, vec3 a, float r) { float c = cos(r), s = sin(r); return v * c + cross(a, v) * s + a * dot(a, v) * (1. - c); }
    void main() {
      float far = length(page), away = length(mid - hit) / far;
      vec2 way = normalize(mid - hit + vec2(.01, .013)) * vec2(1, -1);
      float u = max(0., t - hold - away * .34 - dice.x * .07), go = 1. - exp(-u * 2.6);
      // Close to the blow the pieces are punched out hard, further away they tip over and drop.
      vec3 axis = normalize(vec3(-way.y, way.x, (dice.y - .5) * 1.1));
      float angle = (dice.w < .5 ? -1. : 1.) * (go * mix(1.7, .5, min(1., away * 1.6)) + u * (.5 + dice.z * 2.2));
      vec3 p = turn(vec3((pos.xy - mid) * vec2(1, -1), pos.z * half_), axis, angle);
      vec3 n = info.y > 1.5 ? vec3(out2 * vec2(1, -1), 0) : vec3(0, 0, info.y > .5 ? -1 : 1);
      float power = mix(1.15, .3, min(1., away * 1.7)) * (.55 + dice.y * .9);
      p.xy += (mid - page * .5) * vec2(1, -1) + way * power * page.y * .62 * go;
      p.y -= page.y * (1.25 + .5 * dice.x) * u * u;
      p.z += page.y * go * (dice.z < .62 ? mix(.10, .74, dice.w) : -.7 * dice.w);
      float w = 1. - p.z / (page.y * 1.3);
      gl_Position = vec4(p.x / (page.x * .5), p.y / (page.y * .5), (.5 - p.z / (page.y * 9.)) * max(w, .02) - .5 * max(w, .02), max(w, .02));
      vAt = pos.xy; vNormal = turn(n, axis, angle); vPlace = vec3(gl_Position.xy / gl_Position.w, w); vDice = dice; vFace = info.y; vEdge = info.x; vLoose = min(1., u * 9.);
      vFade = smoothstep(.12, .34, w) * (1. - smoothstep(1.35, 1.75, u));
    }`;
  const FRAGMENT = `#version 300 es
    precision highp float;
    uniform sampler2D shot; uniform vec2 page, hit; uniform float t, hold, ratio;
    in vec2 vAt; in vec3 vNormal; in vec3 vPlace; flat in vec4 vDice; flat in float vFace; in float vEdge; in float vFade; in float vLoose;
    out vec4 o;
    void main() {
      float reach = length(page) * 1.1 * pow(clamp(t / hold, 0., 1.), .55), far = length(vAt - hit);
      float cracked = smoothstep(0., 40., reach - far);              // the cracks race outwards from the blow
      vec3 n = normalize(vNormal), light = normalize(vec3(-.42, .66, .62));
      vec2 uv = vAt / page + (vDice.xy - .5) * .011 * cracked * (1. - .5 * vLoose);      // every piece sits a little crooked
      vec3 c = texture(shot, uv).rgb;
      float tilt = 1. - abs(n.z);
      vec3 r = reflect(normalize(vec3(vPlace.xy * vec2(page.x / page.y, 1) * .4, -1)), n);
      float glint = pow(max(dot(r, light), 0.), 42.), sheen = smoothstep(.0, .5, .5 - abs(r.x * .8 + r.y * .55 - .18)) * .5;
      if (vFace < .5) {
        c = c * (1. - tilt * .35) + vec3(.80, .90, 1.) * (glint * 1.7 + sheen * tilt * .75 + vLoose * .025);
        c += (vDice.z - .5) * .085 * cracked;                        // tilted a hair, so each catches different light
      } else if (vFace < 1.5) c = c * .22 + vec3(.05, .06, .07) + vec3(.8, .9, 1.) * (glint * 1.2 + sheen * .4);
      else c = mix(vec3(.30, .42, .42), vec3(.86, .97, .96), clamp(n.y * .6 + .45 + glint, 0., 1.));
      if (vFace < 1.5) {
        float thin = fwidth(vEdge), line = 1. - smoothstep(thin * .35, thin * 1.35 + ratio * .25, vEdge), wide = 1. - smoothstep(0., 7. + 9. * vDice.w, vEdge);
        c += cracked * (line * (.16 + .84 * vDice.y * vDice.y) + wide * .07 * vDice.x) * vec3(.86, .96, 1.);
        float edge = 1. - smoothstep(0., 26., abs(reach - far)); c += edge * line * 1.6 * step(t, hold);
      }
      float dust = exp(-far / (page.y * .035)) * cracked * (1. - vLoose); c += dust * .5 * vec3(.9, .97, 1.);
      o = vec4(min(c, 1.) * vFade, vFade);
    }`;
  let program; const at = {};
  try {
    program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  } catch (err) { console.warn('Mirror effect off:', err.message); return null; }
  const uniform = name => at[name] ??= gl.getUniformLocation(program, name);
  const shot = gl.createTexture(), corners = gl.createBuffer();
  gl.bindTexture(gl.TEXTURE_2D, shot);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  let lost = false, W = 1, H = 1, scale = 1, count = 0, begun = 0, hit = [0, 0], hold = .3, running = false;
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; running = false; canvas.hidden = true; });

  const paper = document.createElement('canvas'), pen = paper.getContext('2d');

  function clip(cell, mx, my, nx, ny) {             // keep the part of a cell on the near side of a line
    const out = [];
    for (let i = 0; i < cell.length; i++) {
      const a = cell[i], b = cell[(i + 1) % cell.length], da = (a[0] - mx) * nx + (a[1] - my) * ny, db = (b[0] - mx) * nx + (b[1] - my) * ny;
      if (da <= 0) out.push(a);
      if (da * db < 0) { const k = da / (da - db); out.push([mix(a[0], b[0], k), mix(a[1], b[1], k)]); }
    }
    return out;
  }
  /** Cracks run out from the blow like spokes, forking as they go, with short breaks across: slivers close by, long slabs further out. */
  function web(x, y, many) {
    const far = Math.max(Math.hypot(x, y), Math.hypot(W - x, y), Math.hypot(x, H - y), Math.hypot(W - x, H - y)), cells = [], spokes = many ? 15 : 11, wide = Math.min(W, H) * (many ? .24 : .32);
    const point = (a, r) => [x + Math.cos(a) * r, y + Math.sin(a) * r];
    const add = cell => {
      for (const [mx, my, nx, ny] of [[-3, 0, -1, 0], [W + 3, 0, 1, 0], [0, -3, 0, -1], [0, H + 3, 0, 1]]) if (cell.length) cell = clip(cell, mx, my, nx, ny);
      if (cell.length > 2) cells.push(cell);
    };
    const grow = (a, ra, b, rb) => {
      for (let i = 0; i < 12 && Math.min(ra, rb) < far * 1.6; i++) {
        const k = rand(1.45, 2.15), sa = ra * k * rand(.86, 1.16), sb = rb * k * rand(.86, 1.16), p = point(a, ra), q = point(b, rb), u = point(b, sb), v = point(a, sa);
        if (Math.random() < .3) { add([p, q, u]); add([p, u, v]); } else add([p, q, u, v]);
        ra = sa; rb = sb;
        if (Math.hypot(u[0] - v[0], u[1] - v[1]) > wide) {                      // fork
          const m = rand(.35, .65), n = [mix(v[0], u[0], m), mix(v[1], u[1], m)], r = Math.hypot(n[0] - x, n[1] - y); let c = Math.atan2(n[1] - y, n[0] - x);
          while (c < a) c += Math.PI * 2; while (c > a + Math.PI * 2) c -= Math.PI * 2;
          grow(a, ra, c, r); grow(c, r, b, rb); return;
        }
      }
    };
    const start = rand(0, 6.283), sides = Array.from({ length: spokes }, (_, i) => ({ a: start + (i + rand(-.3, .3)) / spokes * Math.PI * 2, r: far * rand(.016, .034) }));
    sides.forEach((s, i) => { const e = sides[(i + 1) % spokes], b = i === spokes - 1 ? e.a + Math.PI * 2 : e.a; add([[x, y], point(s.a, s.r), point(b, e.r)]); grow(s.a, s.r, b, e.r); });
    return cells;
  }
  function cut(x, y, many) {
    const data = [];
    for (const cell of web(x, y, many)) {
      const mx = cell.reduce((a, p) => a + p[0], 0) / cell.length, my = cell.reduce((a, p) => a + p[1], 0) / cell.length, dice = [Math.random(), Math.random(), Math.random(), Math.random()];
      const put = (px, py, z, edge, face, nx, ny) => data.push(px, py, z, mx, my, ...dice, edge, face, 0, 0, nx, ny);
      for (let i = 0; i < cell.length; i++) {
        const p = cell[i], q = cell[(i + 1) % cell.length], ex = q[0] - p[0], ey = q[1] - p[1], long = Math.hypot(ex, ey) || 1, nx = ey / long, ny = -ex / long;
        const deep = Math.abs((mx - p[0]) * nx + (my - p[1]) * ny);          // how far the middle is from this side, so cracks have one width
        for (const [z, face] of [[1, 0], [-1, 1]]) { put(mx, my, z, deep, face, 0, 0); put(p[0], p[1], z, 0, face, 0, 0); put(q[0], q[1], z, 0, face, 0, 0); }
        for (const [a, z] of [[p, 1], [q, 1], [q, -1], [p, 1], [q, -1], [p, -1]]) put(a[0], a[1], z, 0, 2, nx, ny);
      }
    }
    count = data.length / SIZE;
    gl.bindBuffer(gl.ARRAY_BUFFER, corners); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
  }

  return {
    get ready() { return !lost; },
    get running() { return running; },
    resize(w, h, s) { if (W === w && H === h && scale === s) return; W = w; H = h; scale = s; canvas.width = Math.round(w * s); canvas.height = Math.round(h * s); running = false; canvas.hidden = true; },
    /** paint(pen, k) draws the page as it looks right now; the glass then breaks from x, y after `wait` seconds of cracking. */
    smash(now, x, y, wait, many, paint) {
      if (lost) return;
      paper.width = canvas.width; paper.height = canvas.height;
      paint(pen, scale);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, shot); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paper);
      hit = [x, y]; hold = wait; begun = now; running = true; canvas.hidden = false;
      cut(x, y, many); this.draw(now);
    },
    draw(now) {
      if (!running || lost) return;
      const t = (now - begun) / 1000;
      if (t > hold + 2.2) { running = false; canvas.hidden = true; return; }
      gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(program); gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, shot); gl.uniform1i(uniform('shot'), 0);
      gl.uniform2f(uniform('page'), W, H); gl.uniform2f(uniform('hit'), ...hit);
      gl.uniform1f(uniform('t'), t); gl.uniform1f(uniform('hold'), hold); gl.uniform1f(uniform('ratio'), 1 / scale); gl.uniform1f(uniform('half_'), Math.max(2.5, H * .0042));
      gl.bindBuffer(gl.ARRAY_BUFFER, corners);
      [3, 2, 4, 4, 2].reduce((from, n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, SIZE * 4, from * 4); return from + n; }, 0);
      gl.drawArrays(gl.TRIANGLES, 0, count);
    },
  };
};
