/* Three ways out of the flat page, all drawn on the video's own canvas from the page as it looks right now:
   pull: the camera flies backwards and the page turns out to be a screen in a dark, wet warehouse;
   fall: the middle of the "o" holds the whole page again, forever.
   show.js decides when, and hands over how far along each one is. */
'use strict';

window.createWorld = (film, scene, words) => {
  const { gl, canFloat, map, canvas } = film.kit;
  if (!canFloat) return null;

  const SHEET = `#version 300 es
    out vec2 uv; void main() { uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2. - 1., 0, 1); }`;
  const COMMON = `#version 300 es
    precision highp float; precision highp int;
    in vec2 uv; out vec4 o;
    uniform float aspect, time;
    const vec3 NIGHT = vec3(.043, .047, .031), INK = vec3(.953, .925, .863);
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
    float fbm(vec2 p) { return noise(p) * .5 + noise(p * 2.13 + 7.) * .27 + noise(p * 4.4 + 3.) * .15 + noise(p * 9.1) * .08; }`;
  // The same three fades as .shade in the stylesheet. y: page pixels from the top.
  const FADE = `
    uniform vec4 lids;                              // foot of the lettering, depth of the top fade, page height, strength
    vec3 fade(vec3 c, float y) {
      float a = y < lids.y * .42 ? mix(.902, .69, y / (lids.y * .42)) : .69 * clamp((lids.y - y) / (lids.y * .58), 0., 1.);
      float b = y < lids.x + 10. ? .722 * clamp((y - lids.x + 60.) / 70., 0., 1.) : mix(.722, .933, clamp((y - lids.x - 10.) / max(lids.z - lids.x - 10., 1.), 0., 1.));
      float m = lids.z * .62, d = y < m ? .22 * clamp((y - lids.z * .38) / (m - lids.z * .38), 0., 1.) : .22 * clamp((lids.x + 1. - y) / max(lids.x + 1. - m, 1.), 0., 1.);
      return mix(mix(mix(c, NIGHT, a * lids.w), NIGHT, b * lids.w), NIGHT, d * lids.w);
    }`;
  // Distance to the lettering, in page heights; negative inside. p: page heights from the middle of the page.
  const OUTLINE = `
    uniform sampler2D outline; uniform vec2 band;
    float letters(vec2 p) {
      vec2 q = vec2(p.x / aspect + .5, (p.y + .5 - band.x) / band.y), k = clamp(q, .002, .998);
      return texture(outline, k).r + length((q - k) * vec2(aspect, band.y));
    }`;

  /* ---------- the warehouse ---------- */
  const PULL = `${COMMON} ${OUTLINE} ${FADE}
    uniform sampler2D pic, words, plate;
    uniform vec4 map; uniform vec3 eye, target; uniform float on, thick, front, grow, foot, stand, home, fine;
    uniform float edges[8], tall[7], lift[7];
    const float HALF = .4142;
    vec3 glow; vec2 rect; float rise;
    vec3 grade(vec3 c) { c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, .86); return ((c - .5) * 1.05 + .5) * .76; }
    vec3 emptied(vec2 q) { vec4 s = vec4(0); for (int i = 0; i < 8; i++) s += textureLod(plate, q, float(i)) * (1. - min(s.a, 1.)); return grade(s.rgb / max(s.a, .001)); }
    int which(float x) { for (int i = 1; i < 7; i++) if (x < edges[i]) return i - 1; return 6; }
    float solid(vec2 p) {                           // a slice through the monoliths
      float x = p.x / grow; int i = which(x);
      return letters(vec2(x, (p.y - stand - lift[i]) / (grow * tall[i]) + foot)) * grow * min(1., tall[i]);
    }
    vec3 onScreen(vec2 at, float rough) {
      vec2 k = vec2(at.x / aspect + .5, at.y + .5);
      vec3 c = textureLod(pic, k, rough).rgb;
      float m = textureLod(pic, k, max(rough, 2.)).a;
      if (on > .01 && m > .01) c = mix(c, emptied(map.xy + k * map.zw), smoothstep(.02, .3, m) * smoothstep(0., .3, on));
      c = mix(fade(c, (1. - k.y) * lids.z), c, on);
      vec4 w = textureLod(words, k, rough * .7) * smoothstep(-.001, .006, letters(at));      // the controls; the lettering itself stands in front
      c = max(c * (1. - w.a) + w.rgb, 0.); return mix(c, 1.12 * (1. - exp(-c * 1.75)), on);
    }
    /** Everything that stands in the room, front to back. Colour already multiplied by its cover. */
    vec4 things(vec3 ro, vec3 rd, float most, float rough, int steps) {
      vec4 sum = vec4(0);
      if (rd.z > -.001) return sum;
      float t0 = max((front - ro.z) / rd.z, 0.), t1 = (front - thick - ro.z) / rd.z;
      if (t1 > 0. && t0 < most) {
        float t = t0, flat_ = length(rd.xy) + .0001, best = 1e3, bt = t0, d = 0.; bool hit = false; vec3 p = ro + rd * t;
        for (int i = 0; i < steps; i++) {
          p = ro + rd * t; d = solid(p.xy);
          if (d < .0006) { hit = true; break; }
          if (d / t < best) { best = d / t; bt = t; }
          t += max(d * .9 / flat_, .0015); if (t > t1) break;
        }
        float cover = hit ? 1. : clamp(1. - best / (fine * 1.2), 0., 1.); if (!hit) p = ro + rd * bt;
        if (cover > 0. && p.y > -.499) {
          vec2 e = vec2(.009, 0); vec2 s = vec2(solid(p.xy + e.xy) - solid(p.xy - e.xy), solid(p.xy + e.yx) - solid(p.xy - e.yx));
          bool face = t <= t0 + .0001; vec3 n = face ? vec3(0, 0, 1) : vec3(normalize(s + 1e-5), 0);
          if (face) { float b = smoothstep(-.012, 0., solid(p.xy)); n = normalize(vec3(normalize(s + 1e-5) * b * 1.1, 1.)); }
          vec3 toScreen = normalize(vec3(0, .02, 0) - p), key = normalize(vec3(-.4, .9, .75));
          float up = clamp((p.y + .5) * 1.4, 0., 1.);
          vec3 c = INK * (.20 + 1.22 * pow(max(dot(n, key), 0.), 1.4) * mix(.36, 1., up)) * mix(vec3(1.), normalize(glow + .05) * 1.5, .22);
          c += glow * INK * (2. * max(dot(n, toScreen), 0.) + .30 * (1. - up) + (face ? .0 : .35));
          vec3 r = reflect(rd, n); c += glow * pow(max(dot(r, toScreen), 0.), 8.) * 2.;
          vec2 h = vec2(p.x / grow / aspect + .5, (p.y - stand) / grow + foot + .5);
          vec4 w = texture(words, h); float k = smoothstep(.05, .45, on);
          c = mix(w.rgb / max(w.a, .01), c, k); cover *= mix(w.a, 1., smoothstep(.0, .25, on));
          sum = vec4(c, 1) * cover;
          if (sum.a > .99) return sum;
        }
      }
      float z = .13 * on, t = (z - ro.z) / rd.z, k = mix((home - z) / home, 1.06, on);      // the people step out of the picture
      if (t > 0. && t < most) {
        vec3 p = ro + rd * t; vec2 q = vec2(p.x / k / aspect + .5, mix(p.y / k + .5, (p.y + .5) / k, on));
        if (q.x > .003 && q.x < .997 && q.y > .003 && q.y < .997) {
          vec4 c = textureLod(pic, q, rough); float a = c.a * smoothstep(0., .1, on);
          sum += (1. - sum.a) * vec4(mix(c.rgb, 1.1 * (1. - exp(-c.rgb * 1.7)), on), 1) * a;
        }
      }
      t = -ro.z / rd.z;
      if (t > 0. && t < most && sum.a < .99) {
        vec3 p = ro + rd * t; vec2 d = abs(p.xy - vec2(0, rise)) - rect; float a = on < .001 ? 1. : smoothstep(fine * t, -fine * t, max(d.x, d.y));
        vec3 c = onScreen((p.xy - vec2(0, rise)) / rect * vec2(aspect, 1) * .5, rough);
        sum += (1. - sum.a) * vec4(c, 1) * a;
      }
      return sum;
    }
    vec3 room(vec3 ro, vec3 rd) {
      vec3 far = vec3(aspect * .5 + 1.7, 1.75, -1.25), t = vec3((sign(rd.x) * far.x - ro.x) / rd.x, (far.y - ro.y) / rd.y, (far.z - ro.z) / rd.z);
      t.y = rd.y > 0. ? t.y : 1e4; t.z = rd.z < 0. ? t.z : 1e4;
      float m = min(t.x, min(t.y, t.z)); vec3 p = ro + rd * m; float lit, d;
      vec2 out_ = max(abs(p.xy - vec2(0, rise)) - rect, 0.);
      if (m == t.z) { d = length(out_); lit = exp(-d * 2.6) * 1.1 * (.62 + .38 * abs(sin(p.x * 34.))) * (.8 + .2 * step(.03, abs(fract(p.y * 1.6) - .5))); }
      else if (m == t.x) { float c = abs(fract(p.z * .9 + .2) - .5); lit = .5 / (1. + dot(p, p) * .35) * (c > .40 ? 1.5 : .45 + .15 * step(.06, abs(fract(p.y * 2.) - .5))); }
      else { float c = abs(fract(p.z * 1.1) - .5), x = abs(fract(p.x * .5) - .5); lit = .34 / (1. + dot(p, p) * .4) * (c > .42 || x > .47 ? 1.7 : .3); }
      return glow * lit * (.75 + .5 * noise(p.xy * 9. + p.z * 7.)) + vec3(.006, .007, .009);
    }
    void main() {
      rect = vec2(aspect * .5 * mix(1., .90, on), .5 * mix(1., .86, on)); rise = .045 * on;
      glow = textureLod(pic, vec2(.5), 20.).rgb * 1.5 + textureLod(pic, uv * .5 + .25, 7.).rgb * .35 + .015;
      vec3 f = normalize(target - eye), r = normalize(cross(f, vec3(0, 1, 0))), u = cross(r, f);
      vec2 s = (uv - .5) * 2. * HALF; vec3 rd = normalize(f + r * s.x * aspect + u * s.y);
      float tf = rd.y < -.0001 ? (-.5 - eye.y) / rd.y : 1e4;
      vec4 c = things(eye, rd, tf, 0., 48); vec3 back = vec3(0); float reach = tf;
      if (c.a < .99) {
        if (tf < 1e3 && abs((eye + rd * tf).x) < aspect * .5 + 1.7 && (eye + rd * tf).z > -1.25) {      // the wet floor
          vec3 p = eye + rd * tf; float n = fbm(p.xz * 2.6 + 3.), wet = smoothstep(.40, .56, n), grit = noise(p.xz * 60.);
          vec2 e = vec2(.03, 0); float w = time * .7;
          vec2 bump = vec2(noise(p.xz * 14. + e.xy + w) - noise(p.xz * 14. - e.xy + w), noise(p.xz * 14. + e.yx - w) - noise(p.xz * 14. - e.yx - w)) * .10 + (vec2(hash(floor(p.xz * 220.)), hash(floor(p.zx * 220.) + 5.)) - .5) * .05 * (1. - wet);
          vec3 q = normalize(vec3(rd.x + bump.x * mix(1., .25, wet), -rd.y, rd.z + bump.y * mix(1., .25, wet)));
          float rough = mix(4.2, .8, wet);
          vec4 m = things(p + vec3(0, .001, 0), q, 1e3, rough, 26); vec3 mirror = m.rgb + room(p, q) * (1. - m.a);
          float edge = .30 + .70 * pow(1. - max(-rd.y, 0.), 3.);
          back = mirror * edge * mix(.34, .92, wet) + glow * (.012 + .05 * grit * (1. - wet)) * 2.2 / (1. + p.z * p.z * .7 + p.x * p.x * .4);
        } else back = room(eye, rd);
      }
      vec3 col = c.rgb + back * (1. - c.a);
      float tz = -eye.z / rd.z; vec3 q = eye + rd * tz; vec2 d = max(abs(q.xy - vec2(0, rise)) - rect, 0.);      // haze around the screen
      col += glow * on * (exp(-length(d) * 5.) * .13 + .02) * step(0., tz);
      col *= 1. - .38 * on * pow(length((uv - .5) * vec2(1.1, 1.)), 2.) * 1.6;
      o = vec4(col + (hash(uv * 900. + fract(time)) - .5) * .018 * on, 1);
    }`;

  /* ---------- the endless fall ---------- */
  const FALL = `${COMMON} ${OUTLINE} ${FADE}
    uniform sampler2D pic, words; uniform vec4 ring; uniform float small, deep, open, speed, cutout, taps;      // ring: middle of the "o" and its half sizes
    vec4 inside(vec2 p) { vec2 d = (p - ring.xy) / ring.zw; return vec4(d, dot(d, d), 0); }
    float edge(vec2 q) {                                                      // up close: smoothed, so the curve stays a curve
      vec2 e = .9 / vec2(textureSize(outline, 0)) * vec2(aspect, band.y);
      return (letters(q + e) + letters(q - e) + letters(q + vec2(e.x, -e.y)) + letters(q - vec2(e.x, -e.y))) * .25;
    }
    vec3 layer(vec2 q, float big, out float gate) {                           // one copy of the page, magnified "big" times
      vec2 k = vec2(q.x / aspect + .5, q.y + .5); float lod = max(0., log2(1. / big));
      vec4 f = textureLod(pic, k, lod); vec3 c = fade(f.rgb, (1. - k.y) * lids.z);
      vec4 w = textureLod(words, k, lod); float d = big < 1.25 ? letters(q) : edge(q), px = 1.3 / (lids.z * big), sharp = smoothstep(1.25, 2.2, big), man = f.a * cutout;
      vec4 tone = textureLod(words, k, 4.5); vec3 ink = mix(INK, tone.rgb / max(tone.a, .05), step(.1, tone.a) * .8);
      float a = mix(w.a, (1. - smoothstep(-px, px, d)) * (1. - man), sharp);
      c = c * (1. - a) + mix(w.rgb, ink * a, sharp);
      float r = inside(q).z; gate = r < 1.35 ? smoothstep(-px, px, d) * (1. - man) * smoothstep(1.35, 1.2, r) : 0.;
      return c;
    }
    vec3 dive(vec2 p, float u) {
      vec2 still = ring.xy / (1. - small), q = still + (p - still) * pow(small, u); float big = pow(small, -u), rest = 1.; vec3 sum = vec3(0);
      for (int i = 0; i < 5; i++) {
        float gate; vec3 c = layer(q, big, gate); gate *= open;
        sum += c * rest * (1. - gate); rest *= gate; if (rest < .01) break;
        q = (q - ring.xy) / small; big *= small;
      }
      return sum;
    }
    void main() {
      vec2 p = (uv - .5) * vec2(aspect, 1); float roll = sin(deep * 6.283) * .10 * open; vec2 still = ring.xy / (1. - small);
      p = still + mat2(cos(roll), sin(roll), -sin(roll), cos(roll)) * (p - still);
      float u = fract(deep), blur = clamp(abs(speed) * .055, 0., .16); vec3 c = vec3(0);
      if (blur < .003) c = dive(p, u);
      else { float j = hash(uv * 700. + time) - .5; for (float i = 0.; i < taps; i++) c += dive(still + (p - still) * exp(((i + .5 + j) / taps - .5) * 2.5 * blur), u); c /= taps; }
      c *= 1. - clamp(abs(speed) * .5, 0., .55) * smoothstep(.35, 1.1, length(p));
      o = vec4(c, 1);
    }`;

  const FLAKES = [`#version 300 es
    precision highp float; uniform vec3 eye, target; uniform float aspect, time, on, dot_; out float a;
    float h(float n) { return fract(sin(n * 91.345) * 47453.545); }
    void main() {
      float i = float(gl_VertexID); vec3 p = vec3((h(i) - .5) * (aspect + 2.6), fract(h(i + .3) - time * (.05 + .07 * h(i + .7))) * 2.1 - .5, .62 + h(i + .5) * 2.6);
      p.x += sin(time * .8 + i) * .05; vec3 f = normalize(target - eye), r = normalize(cross(f, vec3(0, 1, 0))), u = cross(r, f), d = p - eye; float z = dot(d, f);
      gl_Position = z < .08 ? vec4(2, 2, 2, 1) : vec4(dot(d, r) / (.4142 * aspect), dot(d, u) / .4142, 0, z);
      gl_PointSize = clamp(dot_ * (.006 + .008 * h(i + .9)) / z, 1.2, dot_ * .06); a = on * (.25 + .6 * h(i + .2)) * smoothstep(.08, .5, z);
    }`, `#version 300 es
    precision highp float; in float a; out vec4 o; uniform vec3 tint; void main() { float d = length(gl_PointCoord - .5) * 2.; o = vec4(tint * smoothstep(1., .1, d) * a, 0); }`];

  const programs = {}, launched = {}, parallel = gl.getExtension('KHR_parallel_shader_compile');
  const SOURCES = { pull: PULL, fall: FALL };
  function launch(name) {                           // hand it to the driver without waiting for it
    if (launched[name]) return launched[name];
    const [vertex, fragment] = name === 'flakes' ? FLAKES : [SHEET, SOURCES[name]], program = gl.createProgram(), shaders = [];
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) { const s = gl.createShader(type); gl.shaderSource(s, source.trim()); gl.compileShader(s); gl.attachShader(program, s); shaders.push(s); }
    gl.linkProgram(program);
    return launched[name] = { program, shaders };
  }
  const waiting = name => programs[name] === undefined && !!parallel && !gl.getProgramParameter(launch(name).program, parallel.COMPLETION_STATUS_KHR);
  function get(name) {
    if (programs[name] !== undefined) return programs[name];
    const { program, shaders } = launch(name), at = {};
    if (gl.getProgramParameter(program, gl.LINK_STATUS)) return programs[name] = { program, at: n => at[n] ??= gl.getUniformLocation(program, n) };
    console.warn('No ' + name + ' here:', shaders.map(s => gl.getShaderInfoLog(s)).join(' ').trim() || gl.getProgramInfoLog(program));
    return programs[name] = null;
  }

  /* ---------- pictures the shaders read ---------- */
  function texture(mips, wrap = gl.CLAMP_TO_EDGE) {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }
  let pic = null, lettering = null, outline = null, w = 0, h = 0, band = { y: 0, h: 1 }, dummy = null;
  function targets() {
    if (!pic) {
      const make = () => ({ texture: texture(true), target: gl.createFramebuffer() });
      pic = make(); lettering = texture(true); outline = texture(false); dummy = texture(false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([20, 20, 20, 255]));
    }
    if (w === canvas.width && h === canvas.height) return;
    w = canvas.width; h = canvas.height;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, pic.texture); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, pic.target); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pic.texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function mips(t) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.generateMipmap(gl.TEXTURE_2D); }

  /** The exact distance from every point to the edge of the lettering, so it stays razor sharp from any distance. */
  const flatPen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  function trace(W, H) {
    targets(); band = scene.room();
    const sw = Math.min(1024, Math.round(W)), k = sw / W, sh = Math.max(8, Math.round(band.h * k)), n = sw * sh, big = 1e9;
    flatPen.canvas.width = sw; flatPen.canvas.height = sh; scene.stencil(flatPen, k, band.y);
    const px = flatPen.getImageData(0, 0, sw, sh).data, inside = new Float32Array(n), outside = new Float32Array(n);
    for (let i = 0; i < n; i++) { const a = px[i * 4 + 3] / 255; outside[i] = a >= 1 ? 0 : a <= 0 ? big : Math.max(0, .5 - a) ** 2; inside[i] = a >= 1 ? big : a <= 0 ? 0 : Math.max(0, a - .5) ** 2; }
    const size = Math.max(sw, sh), f = new Float32Array(size), v = new Int32Array(size), z = new Float32Array(size + 1);
    const line = (grid, from, step, count) => {
      for (let q = 0; q < count; q++) f[q] = grid[from + q * step];
      let e = 0; v[0] = 0; z[0] = -big; z[1] = big;
      for (let q = 1; q < count; q++) {
        let s; do { const r = v[e]; s = (f[q] - f[r] + q * q - r * r) / (q - r) / 2; } while (s <= z[e] && --e > -1);
        e++; v[e] = q; z[e] = s; z[e + 1] = big;
      }
      for (let q = 0, j = 0; q < count; q++) { while (z[j + 1] < q) j++; const r = v[j]; grid[from + q * step] = f[r] + (q - r) ** 2; }
    };
    for (const grid of [inside, outside]) { for (let x = 0; x < sw; x++) line(grid, x, sw, sh); for (let y = 0; y < sh; y++) line(grid, y * sw, 1, sw); }
    const d = new Float32Array(n); for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) { const i = y * sw + x; d[(sh - 1 - y) * sw + x] = (Math.sqrt(outside[i]) - Math.sqrt(inside[i])) / k / H; }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, outline); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, sw, sh, 0, gl.RED, gl.FLOAT, d);
  }
  function use(name, set, textures) {
    const p = get(name); gl.useProgram(p.program);
    for (const [k, v] of Object.entries(set)) {
      const at = p.at(k); if (at === null) continue;
      if (typeof v === 'number') gl.uniform1f(at, v); else if (k === 'edges' || k === 'tall' || k === 'lift') gl.uniform1fv(at, v); else gl[`uniform${v.length}fv`](at, v);
    }
    textures.forEach(([k, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(p.at(k), i); });
    return p;
  }

  return {
    /** Has the shaders built while nothing is going on yet. */
    warm() { ['fall', 'pull', 'flakes'].forEach(launch); },
    /** Can this device do it, and is it ready? */
    can(kind) { const need = kind === 'pull' ? ['pull', 'flakes'] : [kind]; return film.kit.alive && !need.some(waiting) && need.every(get); },
    trace,
    /** what: { kind, ...numbers }. env: { W, H, now, dt, view, floor, lid, shade } as the flat page would use them. */
    draw(what, env) {
      targets();
      const { W, H, now } = env, aspect = W / H, time = now / 1000 % 1000, lids = [env.floor, env.lid, H, env.shade];
      gl.disable(gl.BLEND);
      film.drawTo(pic.target, w, h, now, env.dt, env.view); mips(pic.texture);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, lettering);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, words);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.generateMipmap(gl.TEXTURE_2D);
      const bandUp = [1 - (band.y + band.h) / H, band.h / H], common = { aspect, time, lids, band: bandUp };
      const show = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); gl.drawArrays(gl.TRIANGLES, 0, 3); };
      if (what.kind === 'fall') {
        const { x, y, rx, ry } = what.ring, small = Math.max(2 * rx / W, 2 * ry / H) * 1.02;
        use('fall', { ...common, ring: [(x - W / 2) / H, .5 - y / H, rx / H, ry / H], small, deep: what.deep, open: what.open, speed: what.speed, cutout: what.cutout, taps: what.taps }, [['pic', pic.texture], ['words', lettering], ['outline', outline]]); show();
      } else if (what.kind === 'pull') {
        const plate = film.kit.plate() || dummy, home = .5 / .4142;
        use('pull', { ...common, map: Array.from(map), eye: what.eye, target: what.target, on: what.on, thick: what.thick, front: what.front, grow: what.grow, foot: what.foot, stand: what.stand, home, fine: .8284 / h, edges: what.edges, tall: what.tall, lift: what.lift },
          [['pic', pic.texture], ['words', lettering], ['outline', outline], ['plate', plate]]); show();
        if (what.on > .05) {
          use('flakes', { eye: what.eye, target: what.target, aspect, time, on: what.on, dot_: h, tint: [.75, .78, .85] }, []);
          gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.drawArrays(gl.POINTS, 0, what.flakes); gl.disable(gl.BLEND);
        }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
  };
};
