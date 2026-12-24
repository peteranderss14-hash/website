/* What cinema mode flies through, drawn live on the video's own canvas: the video with real depth, a sea at night with the name floating in it as heavy
   blocks, a breaking wave, a storm. This file only draws one moment; the flight itself is planned in flight.js and the blocks are moved by float.js.
   Metres and seconds; y is up; the sea lies at y = 0; the name stands around the origin and faces +z; the page hangs far behind it, towards -z.
   The sea is some two hundred waves with the strengths measured at sea. The breaking wave comes from wave.bin.gz: it was worked out from the
   equations of water flow (tools/wave). The blocks come from letters.bin.gz (tools/blocks), the depth of the video from depth.webp (tools/depth). */
'use strict';

window.createTrip = (film, { version = 1 } = {}) => {
  const { gl, canFloat, canvas } = film.kit;
  if (!canFloat || !window.DecompressionStream) return null;
  const { sin, cos, atan, min, max, hypot, abs, floor, sqrt, exp, PI } = Math, TAU = PI * 2;
  const PAGE = { x: 0, y: 31, z: -100, half: 30 };                             // the page: its middle, and half its height
  const TILE = [128, 37, 11, 3.1], WAVES = 48, POND = [44, 0, 5], FOAM = [180, 0, -20];      // the four squares of sea that repeat; the pond around the name and the foam: how wide, and the middle (x, z)
  const f1 = v => { const t = String(+v.toFixed(6)); return /[.e]/.test(t) ? t : t + '.'; };

  /* ---------- shaders ---------- */
  const HEAD = `#version 300 es
    precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray;
    float sm(float a, float b, float x) { float k = clamp((x - a) / (b - a), 0., 1.); return k * k * (3. - 2. * k); }
    float sq(float x) { return x * x; }
    float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    vec3 h3(float n) { return fract(sin(vec3(n, n + 17.3, n + 41.9) * vec3(91.345, 73.156, 57.293)) * 47453.545); }
    float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); vec2 q = i.xy + i.z * vec2(37., 17.);
      vec4 a = vec4(hash(q), hash(q + vec2(1, 0)), hash(q + vec2(0, 1)), hash(q + 1.)), b = vec4(hash(q + vec2(37, 17)), hash(q + vec2(38, 17)), hash(q + vec2(37, 18)), hash(q + vec2(38, 18)));
      vec4 m = mix(a, b, f.z); vec2 v = mix(m.xz, m.yw, f.x); return mix(v.x, v.y, f.y); }`;
  const SHEET = `#version 300 es
    out vec2 uv; void main() { uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2. - 1., 0, 1); }`;

  /* The sky, from any point in any direction: the sea and the steel ask it what they mirror. rough: how blurred. */
  const SKY = `
    uniform vec3 eye; uniform vec4 screen, bolt[3]; uniform vec4 line; uniform float veil, time, drift, storm, melt, tear, aspect, fizz, inside; uniform sampler2D page, soft, tone, stage, crowd;
    const vec3 MOON = vec3(.40, .36, -.843), COLD = vec3(.60, .73, 1.), DEEP = vec3(.0030, .0150, .0190);
    float under = 0.; void wet(vec3 d) { under = sm(-.05, .05, line.x + dot(line.yz, d.xz) * line.w - d.y * line.w); }      // is this pixel's bit of the lens below the water line?
    float behind = 0.;                                        // mirrors also see a faint picture behind the camera, so the steel always has something to show
    vec3 shine() { return textureLod(tone, vec2(.5), 0.).rgb * 1.5 + .006; }      // the light of the picture; it follows a cut in the video softly
    float clouds(vec2 p, float lod) {
      vec2 w = drift * vec2(.0030, .0016); vec4 a = textureLod(soft, p * .040 + w, lod); vec2 q = p + a.zw * .9;
      return a.r * .52 + textureLod(soft, q * .117 - w * 1.7, lod).g * .31 + textureLod(soft, q * .37 + w * 2.6, lod + .5).r * .17;
    }
    vec4 cl; float flash;                                     // the clouds of the last look (density in w), and how much lightning was in it
    vec3 vapour(vec3 d, float rough) {
      float up = max(d.y, 0.), front = .5 - .5 * d.z; vec3 g = shine();
      vec3 c = mix(vec3(.0060, .0092, .0180), vec3(.0010, .0016, .0044), sm(0., .5, up)) + g * (.03 + .42 * front * front * front) * exp(-up * 9.) * (1. - .7 * storm) + storm * vec3(.0125, .0160, .0205) * (.35 + .65 * exp(-up * 3.));
      vec2 q = d.xz / (up + .13); float n = clouds(q, rough), cover = sm(mix(.49, .34, storm), mix(.70, .56, storm), n), side = clamp((n - clouds(q - vec2(.5, -1.), rough + 1.)) * 4.2 + .22, 0., 1.); side *= side * (3. - 2. * side);
      float m = max(dot(d, MOON), 0.); float e = 5200. / (1. + rough * rough * 14.); c += COLD * (pow(m, e) * .0068 * e + pow(m, 300.) * .20 + pow(m, 22.) * .045) * (1. - storm);
      cl.rgb = mix(mix(vec3(.0028, .0040, .0070), vec3(.0085, .0110, .0150), storm), COLD * mix(.085, .092, storm), side) + COLD * (pow(m, 12.) * .30 * side * (1. - .55 * storm) + pow(m, 5.) * .035 * storm) + g * (.02 + .34 * front * exp(-up * 3.5)) * (.18 + .82 * side) * (1. - .6 * storm);
      flash = 0.; for (int i = 0; i < 3; i++) { float a = max(dot(d, bolt[i].xyz), 0.), f = bolt[i].w * (pow(a, 90.) * 2.6 + pow(a, 14.) * .5 + pow(a, 3.) * .03); flash += f; cl.rgb += COLD * f * (.10 + 1.3 * side); }
      cl.w = cover; c = mix(c, cl.rgb, cover * sm(.0, .12, up)) + COLD * flash * .05;
      float az = atan(d.x, -d.z), curtain = textureLod(soft, vec2(az * 1.3 + drift * .012, d.y * .07 - drift * .05), 0.).r; return c + (COLD * (.012 + flash * .10) + g * .05 * front) * storm * sm(.42, .72, curtain) * exp(-up * 4.);      // far away, rain hangs from the clouds in curtains
    }
    float rip(float y) { return (textureLod(soft, vec2(y * .11, .37), 0.).r - .5) * 1.1 + (textureLod(soft, vec2(y * .47, .71), 0.).r - .5) * .34 + (textureLod(soft, vec2(y * 1.9, .13), 0.).g - .5) * .10; }
    /** The video with real depth. Everything in it lies on the ray from the spot where the page fills the view, only at its own distance: from that spot it looks exactly like the flat page. */
    vec2 onto(vec3 P, vec3 d, float deep) { float t = (screen.z - screen.w * 2.38095 * deep - P.z) / d.z; return 1. - abs(1. - mod((P.xy + d.xy * t - screen.xy) / ((1. + deep) * screen.w * vec2(aspect, 1)) * .5 + .5, 2.)); }
    vec3 room(vec3 P, vec3 d) {
      float a = 0., b = 0.; vec2 q = vec2(.5); for (int i = 1; i <= 18; i++) { b = float(i) * .09 * inside; q = onto(P, d, b); if (textureLod(stage, q, 0.).a * inside <= b) break; a = b; }
      for (int i = 0; i < 5; i++) { float m = (a + b) * .5; q = onto(P, d, m); if (textureLod(stage, q, 0.).a * inside <= m) b = m; else a = m; }
      q = onto(P, d, b); vec4 v = textureLod(page, q, 0.); float near = max(v.a, textureLod(page, q, 3.).a); vec3 c = mix(v.rgb, textureLod(stage, q, 0.).rgb, sm(.03, .30, near) * sm(0., .12, inside)); c *= mix(1., .82 + .18 * exp(-b * 1.2), inside);
      float deep = .3 * inside; for (int i = 0; i < 6; i++) { q = onto(P, d, deep); deep = mix(deep, textureLod(crowd, q, 0.).r * inside, .8); }
      v = textureLod(page, q, 0.); return mix(c, v.rgb, sm(.12, .80, v.a));
    }
    /** The page: far behind the name, its edges eaten by the clouds. In a storm it is only there while it flashes, until the sky tears open and lets it through. */
    vec4 pageAt(vec3 P, vec3 d, float rough) {
      float t = (screen.z - P.z) / d.z; vec2 h = (P.xy + d.xy * t - screen.xy) / (screen.w * vec2(aspect, 1)), e = 1. - abs(h); if (d.z > -.02 || t < 0. || min(e.x, e.y) < 0.) return vec4(0);
      float n = textureLod(soft, h * vec2(.31, .19) + time * .004, 0.).r, m = textureLod(soft, h * vec2(1.1, .7) - time * .006, 1.).g, rag = min(e.x * aspect, e.y), k = mix(1., sm(0., .03 + .40 * melt, rag - melt * (.75 * n + .35 * m - .42)), sm(0., .02, melt));
      vec3 v = inside > .001 && rough < .5 ? room(P, d) : textureLod(page, h * .5 + .5, rough + log2(max(1., t * .008))).rgb; vec3 p = clamp(mix(vec3(dot(v, vec3(.3, .6, .1))), v, .88), .004, .955); v = mix(v * v * 1.75, .437 * pow(p, vec3(.9)) / (.0165 - log(p)), inside) * mix(1., .45 + 1.1 * m, melt * .45); float there = mix(1., clamp(flash * 1.9, 0., 1.) * (.15 + .85 * cl.w), storm); vec3 rim = vec3(0);
      if (tear > 0.) {
        float side = h.x * aspect - rip(h.y * .8) * (1. - tear), reach = sm(-.25, .25, h.y + 3.2 * min(tear * 5., 1.) - 1.6), wide = tear * tear * aspect * 2.4 * (.5 + textureLod(soft, vec2(h.y * .21, .9), 0.).r), x = abs(side) - wide, in_ = sm(.014, -.014, x) * reach;
        rim = mix(COLD, vec3(1., .74, .42), .65) * (exp(-max(x, 0.) * 34.) * 1.5 + exp(-max(x, 0.) * 5.) * .10 * (.3 + 1.4 * cl.w)) * reach * (1. - in_) * sm(0., .05, tear) * sm(1., .6, tear) * sm(0., .25, rag) + v * exp(min(x, 0.) * 12.) * in_ * .5 * sm(1., .6, tear); there = max(there, in_);
      }
      k *= there; return vec4(v * k + rim, k);
    }
    vec3 sky(vec3 P, vec3 d, float rough) {
      vec3 c = vapour(d, rough); vec4 v = pageAt(P, d, rough); c = c * (1. - v.a) + v.rgb;
      if (behind > 0. && d.z > .02) { vec2 h = d.xy / d.z * vec2(.55 / aspect, .55) - vec2(0, .30), e = .5 - abs(h); if (min(e.x, e.y) > 0.) { vec3 p = textureLod(page, vec2(.5 - h.x, h.y + .5), rough + 2.5).rgb; c += p * p * behind * sm(0., .3, min(e.x, e.y)) * (1. - .8 * storm); } }
      return c;
    }
    vec3 sink(vec3 c, float L, vec3 d) {                       // looking through the water: dark, with shafts of light from the surface, and milky with bubbles after the wave has come down
      if (under < .001) return c; float up = max(d.y + .22, 0.), s = textureLod(soft, d.xz / (max(d.y, 0.) + .42) * .16 + time * vec2(.006, .003), 0.).r, far = 1. - exp(-L * .036); vec3 g = shine();
      float lip = under * (1. - under) * 4.; c *= 1. - .7 * lip; vec3 w = mix(c, DEEP * (.35 + 5.5 * up * up) + g * .16 * up * up, far) + (vec3(.10, .20, .26) + g * .55) * sm(.50, .80, s) * up * up * .20 * far;
      if (fizz > .002) { // clouds of tiny bubbles, whirled up: folded into each other, lit from above, each layer nearer and faster than the last
        vec2 q = vec2(d.x / (1.25 + d.z * .5 * sign(-d.z)), d.y) * .9; float milk = 0., lum = 0.; for (int i = 0; i < 3; i++) { float z = 1. + float(i) * .85; vec2 p = q / z * .42 + vec2(float(i) * .37, float(i) * .21 - time * .030 / z); vec4 a = textureLod(soft, p + vec2(time * .004, 0), 1.); p += a.zw * .0075; float n = textureLod(soft, p, 1.).r * .56 + textureLod(soft, p * 2.7 + a.zw * .010 - vec2(0, time * .035), .5).g * .30 + textureLod(soft, p * 7.1 - vec2(0, time * .07), .5).r * .14, m = textureLod(soft, p + vec2(.012, .030), 1.5).r * .56 + textureLod(soft, p * 2.7 + a.zw * .010 + vec2(.02, .05) - vec2(0, time * .035), 1.).g * .30 + .07;
          float k = sm(.66 - .42 * fizz, .86 - .36 * fizz, n) * (1. - exp(-L * .5)) * (1. - milk); lum += k * clamp(.42 + (n - m) * 5.5 + .5 * up, .10, 1.5); milk += k * .82; }
        w = mix(w, (vec3(.050, .118, .132) * (.40 + 1.1 * up) + g * .16 * up + COLD * flash * .25) * lum / max(milk, .01), milk * min(fizz * 1.5, 1.)); }
      return mix(c, w, under);
    }
    vec3 abyss(vec3 d) { float was = under; under = 1.; vec3 w = sink(vec3(0), 1e3, d); under = was; return w; }
    vec3 way(vec3 v, vec3 other) { float q = dot(v, v); return q > 1e-8 ? v * inversesqrt(q) : other; }      // a direction, also where there is none
    vec4 seenThrough(vec3 c, float L, vec3 d) { if (!(c.r + c.g + c.b < 1e4)) c = DEEP; c = mix(c, vapour(vec3(d.x, .06, d.z), 3.) * .9 + COLD * .006, (1. - exp(-L * .0050)) * storm * (1. - under)); c = sink(c, L, d); return vec4(veil > .001 ? mix(c, abyss(d), veil) : c, 1); }`;

  const AIR = [SHEET, `${HEAD}${SKY}
    in vec2 uv; out vec4 o; uniform vec3 right, high, back; uniform vec2 half_;
    void main() { vec2 s = (uv * 2. - 1.) * half_; vec3 d = normalize(right * s.x + high * s.y - back); wet(d); o = seenThrough(sky(eye, d, 0.), under > .5 ? 1e3 : 0., d); }`];

  /* One square of sea: 48 waves added up. Where each bit of water is, and how the surface slopes there. */
  const SWELL = `${HEAD}
    in vec2 uv; uniform vec4 w[${WAVES}]; uniform float wide; layout(location = 0) out vec4 o; layout(location = 1) out vec4 g;
    void main() {
      vec2 p = uv * wide; o = g = vec4(0);
      for (int i = 0; i < ${WAVES}; i++) { vec4 q = w[i]; float f = dot(q.xy, p) + q.z, c = cos(f) * q.w, s = sin(f) * q.w, k = length(q.xy); vec2 n = q.xy / k; o += vec4(-n.x * s, c, -n.y * s, -n.x * n.y * k * c); g += vec4(-q.xy * s, -n * n * k * c); }
    }`;

  /* The breaking wave. giant: which moment of it, how much of it, where its water was at rest (z), metres per unit. It breaks first in the middle and later towards the sides. */
  const giantHead = () => `
    uniform sampler2D surge, slope; uniform vec4 giant;
    const float END = ${f1(G.end)}, TIP = ${f1(G.tip)}, JET = ${f1(G.jet)}, WIDE = ${f1(G.wide)}, SHARE = ${f1(G.share)}, EDGE = ${f1(G.edge)}, FAST = ${f1(G.speed)}, SLOW = ${f1(G.first)}, ROWS = ${f1(G.rows)};
    float late(float x) { return 1.15 * (1. - exp(-x * x / 2116.)) + .055 * sin(x * .11 + 1.) + .03 * sin(x * .27 + .4) - .058; }
    float later(float x) { return 1.15 * exp(-x * x / 2116.) * x / 1058. + .00605 * cos(x * .11 + 1.) + .0081 * cos(x * .27 + .4); }
    float gone(float T) { return min(T, 0.) * SLOW + max(T - END, 0.) * FAST; }
    struct Surge { vec2 move, along, across, more; float k, T, a; };      // shift (z, y), direction along and across the wave, water to look through and distance to the tip of the lip
    Surge surgeAt(vec2 p) {
      Surge r; r.move = r.across = vec2(0); r.along = vec2(1, 0); r.more = vec2(40., -40.); r.k = 0.; r.T = giant.x - late(p.x); r.a = (p.y - giant.z) / giant.w - gone(r.T); if (giant.y < .0005) return r;
      float t = clamp(r.T, 0., END), q = r.a - t * 1.05; r.k = giant.y * sm(-3., -1.7, q) * (1. - sm(1.9, 3.1, q)); if (r.k < .0003) return r;
      float b = mod(r.a - JET + ${f1(PI)}, ${f1(TAU)}) - ${f1(PI)}; vec2 at = vec2(.5 + .5 * ((1. - SHARE) * b / ${f1(TAU)} + SHARE * atan(b / WIDE) / ${f1(PI)}) / EDGE, (t / END * (ROWS - 1.) + .5) / ROWS); vec4 d = textureLod(surge, at, 0.), s = textureLod(slope, at, 0.);
      r.move = d.xy * r.k * giant.w; r.along += s.xy * r.k; r.across = -later(p.x) * giant.w * r.k * (r.T < 0. ? -SLOW * s.xy : r.T > END ? -FAST * s.xy : s.zw); r.more = d.zw * giant.w; return r;
    }`;
  const seaHead = `
    uniform sampler2DArray sea0, sea1; uniform vec4 gain; uniform float time; const float TILE[4] = float[4](${TILE.map(f1)});
    vec3 ripples(vec2 p, float net) { vec3 o = vec3(0); for (int i = 0; i < 3; i++) o += textureLod(sea0, vec3(p / TILE[i], i), log2(max(1., net * 2.2 / TILE[i] * float(textureSize(sea0, 0).x)))).xyz * gain[i]; return o; }`;
  const seaVertex = strip => `${HEAD}${giantHead()}${seaHead}
    uniform mat4 cam; uniform sampler2D soft_; uniform vec3 eye; uniform vec2 grid; uniform float yaw, spread; ${strip ? 'uniform sampler2D labels;' : ''} out vec3 P, N, Z; out vec2 R; out vec4 M;
    void main() {
      ivec2 g = ivec2(grid) + 1; vec2 c = vec2(gl_VertexID % g.x, gl_VertexID / g.x) / grid, p; float net;
      ${strip ? `float x = c.x * 2. - 1.; p.x = x * (34. + 86. * x * x); float a = texelFetch(labels, ivec2(gl_VertexID / g.x, 0), 0).r; p.y = giant.z + giant.w * (a + gone(giant.x - late(p.x))); net = .35 + .008 * length(p - eye.xz);`
      : `float a = (c.x * 2. - 1.) * spread, r = .22 * (exp(c.y * 8.1) - 1.); p = eye.xz + r * vec2(sin(a - yaw), -cos(a - yaw)); net = .02 + r * .030;`}
      Surge b = surgeAt(p); float l = max(length(b.along), .02), wall = sm(.05, .5, b.k) * sm(1.1, 2., l), edge = exp(-sq(b.more.y / 3.)) * b.k * sm(1.6, 2.6, b.T);
      Z = vec3(0, b.along.y, b.along.x) / l; vec3 X = normalize(vec3(1, b.across.y, b.across.x)); N = normalize(cross(Z, X)); vec3 o = ripples(p, net) * (1. - .45 * wall) * (1. - .8 * edge);
      ${strip ? `if (edge > .01) o.y += pow(edge, 6.) * ((textureLod(soft_, vec2(p.x * .017, .3 + time * .02), 2.).r - .5) * 3.2 + (textureLod(soft_, vec2(p.x * .061, .7 - time * .03), 2.).g - .5) * 1.6 + (textureLod(soft_, vec2(p.x * .19, .1), 1.).r - .5) * .7);      // the lip tears into fingers` : ''}
      P = vec3(p.x, b.move.y, p.y + b.move.x) + X * o.x + N * o.y + Z * o.z; R = p; M = vec4(b.more, l, b.k); gl_Position = cam * vec4(P, 1);
    }`;
  const seaFragment = strip => `${HEAD}${SKY}${giantHead()}${seaHead.replace('uniform float time;', '')}
    in vec3 P, N, Z; in vec2 R; in vec4 M; layout(location = 0) out vec4 o; uniform sampler2D mirror, pond, foam, lace, rings; uniform vec4 var; uniform vec2 size; uniform float bass, gulp, between; float pondAt(vec2 q) { vec4 h = texture(pond, q); return mix(h.g, h.r, between); }
    void main() {
      ${strip ? '' : `if (giant.y > .0005) { float a = (R.y - giant.z) / giant.w - gone(giant.x - late(R.x)); if (a > ${f1(STRIP[0] + .03)} && a < ${f1(STRIP[1] - .03)} && abs(R.x) < 119.) discard; }      // here the finer net of the breaking wave takes over`}
      behind = .35; vec3 d = P - eye; float L = length(d); d /= L; wet(d);
      // the slope of all waves at this spot, and how much of it is too fine to see from here (that makes the water rough instead)
      vec2 fw = max(abs(dFdx(R)), abs(dFdy(R))); float foot = max(fw.x, fw.y), lost = .0004, gust = .55 + .9 * textureLod(soft, R * .0045 + time * vec2(.0016, .0011), 1.).r, l = max(M.z, 1.), wall = sm(1.15, 2.6, l) * M.w; vec4 g = vec4(0); float cross_ = 0., swells = 0.;
      for (int i = 0; i < 4; i++) { float k = gain[i] * (i > 1 ? gust : 1.); g += texture(sea1, vec3(R / TILE[i], i)) * k; cross_ += texture(sea0, vec3(R / TILE[i], i)).w * k; if (i == 2) swells = g.z + g.w; lost += var[i] * k * k * sm(.10, 1.4, foot / (TILE[i] * .10)); }
      vec2 a = g.xy / max(1. + g.zw, .35); a.y /= mix(1., l, .40); a.x *= 1. + 1.1 * wall; vec4 up1 = texture(soft, vec2(R.x * .19, M.y * .035 + time * .05)), up2 = texture(soft, vec2(R.x * .61, M.y * .11 + time * .11)); a.x += (up1.z * .16 + up2.z * .10) * wall; float J = (1. + g.z) * (1. + g.w) - cross_ * cross_;
      vec2 q = (P.xz - vec2(${f1(POND[1])}, ${f1(POND[2])})) / ${f1(POND[0])} + .5; float at = sm(0., .08, min(min(q.x, 1. - q.x), min(q.y, 1. - q.y))), white = 0.;
      if (at > 0. && M.w < .6) { vec4 h = texture(pond, q); float e = 1. / 256.; vec2 s = vec2(pondAt(q + vec2(e, 0)) - pondAt(q - vec2(e, 0)), pondAt(q + vec2(0, e)) - pondAt(q - vec2(0, e))) / (2. * e * ${f1(POND[0])}); at *= 1. - sm(.1, .6, M.w); a += s * at; white = h.b * at; }
      if (storm > .01) { vec2 r = texture(rings, R / 2.3).xy + texture(rings, R.yx / 3.1 + .37).xy; float near = exp(-L * .030); a += r * .55 * storm * near; lost += .012 * storm * (1. - near) + .010 * storm; }
      vec3 flat_ = way(N, vec3(0, 1, 0)), along_ = way(Z, vec3(0, 0, 1)), X = way(cross(flat_, along_), vec3(1, 0, 0)), n = way(flat_ - X * a.x - along_ * a.y, flat_), view = -d; float facing = clamp(dot(n, view), -1., 1.);
      // foam: where crests fold over, where the blocks churn the water, and all over the falling lip
      vec2 fq = (R - vec2(${f1(FOAM[1])}, ${f1(FOAM[2])})) / ${f1(FOAM[0])} + .5; vec4 fm = texture(foam, fq); float inMap = sm(0., .06, min(min(fq.x, 1. - fq.x), min(fq.y, 1. - fq.y)));
      white = max(white, mix(sm(.62, .20, J) * .8, fm.r, inMap)); float curl = sm(1.75, 2.9, giant.x - late(R.x)) * M.w, tip = M.y;
      vec2 fall = vec2(R.x * .11 + .02 * sin(tip * .5), tip * .022 + time * .07); float strands = texture(soft, fall).r * .6 + texture(soft, fall * vec2(4.1, 3.7) + .3).g * .4, lip = 0.;
      if (curl > .001) { lip = curl * exp(tip < 0. ? tip * .34 : -tip * .75); white = max(white, sm(.15, .95, lip * 1.25 + (strands - .5) * 1.7)); white = max(white, curl * .62 * sm(.55, .72, strands) * (tip < 0. ? sm(-15., -1., tip) : sm(64., 6., tip))); }
      vec2 fp = R + a * .15; float w1 = texture(lace, fp * .115 + time * .002).r, w2 = texture(lace, fp.yx * .37 - time * .003).g, bubbles = texture(lace, fp * 1.35).b, net = w1 * .55 + w2 * .45; if (curl > .001) { vec2 fw_ = vec2(R.x, tip - time * 1.5); net = mix(net, texture(lace, fw_ * .10).r * .5 + texture(lace, fw_.yx * vec2(.29, .33)).g * .5, sm(0., .25, curl)); bubbles = mix(bubbles, texture(lace, fw_ * .9).b, sm(0., .25, curl)); } float cover = sm(1. - white * 1.10, 1.42 - white * 1.02, net + .18 * bubbles) * sm(.02, .18, white);
      vec3 c, sun = shine(), up = vapour(vec3(0, 1, 0), 5.) + COLD * .012; vec3 toPage = normalize(screen.xyz - P);
      if (facing < 0. && under > .5) {                        // from below: the sky squeezed into a round window, a mirror around it, and pale foam
        vec3 r = refract(d, -n, 1.33); float open = dot(r, r) > .5 ? sm(.0, .25, r.y) : 0.; c = open > 0. ? sky(P, r, 1.) * 1.9 * open : vec3(0); c += DEEP * (1. - open) * 2.5; c = mix(c, vec3(.05, .10, .11) + sun * .5 + up * 2., cover * .8);
      } else {
        n = way(n + view * max(0., .05 - facing), view); facing = clamp(dot(n, view), .03, 1.); float rough = sqrt(lost), wide = log2(1. + rough * 22.) + .15; vec3 r = reflect(d, n); float dip = sm(.02, -.35, r.y); r.y = abs(r.y) + rough * .35 + .003; r = normalize(r);
        float F = .02 + .98 * pow(1. - facing, 5. * exp(-2.7 * rough)) / (1. + 22.7 * pow(rough, 1.5)); vec3 s = vapour(r, wide) * (1. - .75 * dip * wall);
        for (int i = -1; i < 2; i++) { vec3 t = normalize(r + vec3(0, float(i) * rough * 1.3, 0)); t.y = max(t.y, .002); vec4 v = pageAt(P, t, wide * .8 + 1.); s += (v.rgb - s * v.a) * (i == 0 ? .4 : .3); }      // light on rough water is drawn out upright
        vec3 h = normalize(view + MOON); float nh = max(dot(n, h), 0.), t2 = (1. - nh * nh) / max(nh * nh, 1e-4), s2 = 2. * lost + .0006; s += COLD * .055 * exp(-t2 / s2) / (s2 * max(nh * nh * nh * nh, .05) * 4. * max(facing, .12)) * (1. - storm) * sm(-.02, .10, dot(n, MOON));      // the moon, broken up by all those little slopes
        for (int i = 0; i < 2; i++) { vec3 k = normalize(view + bolt[i].xyz); float b = max(dot(n, k), 0.), u = (1. - b * b) / max(b * b, 1e-4); s += COLD * bolt[i].w * .10 * exp(-u / (s2 + .01)) / ((s2 + .01) * 4. * max(facing, .2)); }
        vec4 m = textureLod(mirror, gl_FragCoord.xy / size + vec2(n.x - flat_.x, -abs(n.z - flat_.z) * .7 - rough * .02) * vec2(.30, .42) / (1. + L * .02), wide * .9); s = s * (1. - m.a * (1. - wall)) + m.rgb * (1. - wall);
        // the water itself: nearly black from above, sea green where light comes through a thin crest
        vec3 body = vec3(.0016, .0085, .0105) * (.6 + 14. * dot(up, vec3(.33))) + vec3(.004, .020, .021) * dot(sun, vec3(.33)) * .8, tint = vec3(.10, .62, .52);
        float through = pow(max(dot(d, toPage), 0.), 3.) * .8 + .2, crest = clamp(P.y * .30 * (1. - M.w) + .10, 0., 1.); vec3 light = sun * 1.15 + COLD * (.10 * (1. - storm) + .55 * (bolt[0].w + bolt[1].w)) + up * .6;
        body += tint * light * crest * through * pow(1. - abs(facing), 1.5) * .16; float back = sm(.18, -.42, dot(flat_, vec3(0, .41, -.91))), focus = clamp(1. + 1.9 * (n.y - flat_.y) - .9 * swells, .40, 2.3); light = sun * (.35 + .8 * through) + COLD * ((.34 + .9 * pow(max(dot(d, MOON), 0.), 3.)) * (1. - storm) + 1.5 * (bolt[0].w + bolt[1].w)); if (M.w > .01) body += light * (exp(-(max(M.x, 0.) + .4) * vec3(.52, .20, .205)) * .66 + exp(-(max(M.x, 0.) + 4.) * vec3(.26, .085, .085)) * .085) * vec3(.60, .92, .84) * M.w * back * focus;
        c = mix(body, s, clamp(F, 0., 1.));
        // foam is matt and white: it shows whatever light there is
        vec4 b1 = texture(soft, curl > .001 ? vec2(R.x * .09, tip * .05 + time * .03) : fp * .07), b2 = texture(soft, curl > .001 ? vec2(R.x * .31, tip * .17 + time * .08) : fp * .31); vec3 fn = normalize(n + vec3(w1 - .5, .0, w2 - .5) * .9 + vec3(b1.z + b2.z * .6, 0, b1.w + b2.w * .6) * .55); float puffy = clamp(.55 + (b1.g - .5) * 1.6 + (b2.r - .5) * 1.2 + .35 * fn.y, .12, 1.4); vec3 lit = (up * 5. + COLD * .20 * (1. - storm)) * puffy + sun * (.16 + .85 * max(dot(fn, toPage), 0.) + .35 * (1. - max(dot(fn, toPage), 0.)) * wall) + COLD * .14 * max(dot(fn, MOON), 0.) * (1. - storm); for (int i = 0; i < 2; i++) lit += COLD * bolt[i].w * (.25 + .8 * max(dot(fn, bolt[i].xyz), 0.));
        c = mix(c, lit * .82 * (.66 + .34 * bubbles) * (.72 + .28 * cover), cover * mix(.94, .82, storm));
        c = mix(c, vapour(normalize(vec3(d.x, .012, d.z)), 3.), 1. - exp(-L * .0032));
        if (P.z < screen.z) { vapour(vec3(d.x, .02, d.z), 3.); vec4 v = pageAt(eye, d, 0.); c = c * (1. - v.a) + v.rgb; }
      }
      if (gulp > .001) c = mix(c, abyss(d), gulp * sm(16., 3., L));      // the wave turns into the deep as it closes in
      o = seenThrough(c, L, d);
    }`;

  /* The blocks: heavy polished steel, a little dented and brushed, with rain beading on it and running down. */
  const LETTERS = [`${HEAD}
    layout(location = 0) in vec4 p; layout(location = 1) in vec4 n; uniform mat4 cam, body[7]; uniform float unit; centroid out vec3 P, N, Q, M; centroid out float ao; flat out int id;
    void main() { id = int(p.w + .5); Q = p.xyz / unit; M = n.xyz; ao = n.w; N = mat3(body[id]) * n.xyz; P = (body[id] * vec4(Q, 1)).xyz; gl_Position = cam * vec4(P, 1); }`, `${HEAD}${SKY}
    centroid in vec3 P, N, Q, M; centroid in float ao; flat in int id; layout(location = 0) out vec4 o; uniform mat4 body[7]; uniform float bass, lit, keep, damp[7]; uniform sampler2DArray sea1; uniform vec4 gain; uniform sampler2D pond, lace;
    vec3 world(vec3 P, vec3 r, float rough) {                 // what a mirror sees in direction r: the sky, or the sea in front of the blocks
      vec3 c = vec3(0); float down = sm(.03, -.03, r.y); if (down < 1.) c = sky(P, normalize(vec3(r.x, max(r.y, .003), r.z)), rough); if (down <= 0.) return c;
      float t = max(P.y + .15, .05) / max(-r.y, .05); vec2 h = P.xz + r.xz * t; float lod = 2.6 + rough + log2(1. + t * .16); vec4 g = textureLod(sea1, vec3(h / 128., 0), max(lod - 3., 0.)) * gain.x + textureLod(sea1, vec3(h / 37., 1), max(lod - 1.5, 0.)) * gain.y + textureLod(sea1, vec3(h / 11., 2), lod) * gain.z;
      vec3 n = normalize(vec3(-g.x, 1, -g.y)), q = reflect(r, n); q.y = abs(q.y) + .02; q = normalize(q); float F = .03 + .97 * pow(1. - clamp(dot(-r, n), 0., 1.), 4.); vec2 w = (h - vec2(${f1(POND[1])}, ${f1(POND[2])})) / ${f1(POND[0])} + .5; float f = min(w.x, w.y) > 0. && max(w.x, w.y) < 1. ? textureLod(pond, w, 1.).b : 0.;
      vec3 s = sky(vec3(h.x, .1, h.y), q, rough + 1.5) * F + vec3(.002, .010, .012) + shine() * .012; s += (shine() * .3 + COLD * (.02 + flash * .3)) * sm(.25, .9, f); return mix(c, s, down);
    }
    vec2 beads(vec2 u, float amount, float foot) {            // drops that sit on the steel, and drops that run down it
      vec2 s = vec2(0); for (int k = 0; k < 2; k++) { float z = k == 0 ? 7. : 15.; vec2 c = u * z + float(k) * 5.3, i = floor(c), h = vec2(hash(i), hash(i + 71.)); float r = (.10 + .30 * h.x * h.x) * amount * step(h.y, .75); vec2 e = c - i - .5 - (vec2(hash(i + 13.), hash(i + 29.)) - .5) * .5; float q = length(e) / max(r, .001); s += e / max(r, .001) * sm(1., .82, q) * .85 * sm(.45, .12, foot * z); }
      for (int k = 0; k < 2; k++) { float z = k == 0 ? 2.6 : 4.9, i = floor(u.x * z), h = hash(vec2(i, float(k) * 7. + 3.)), y = u.y + float(k) * 2.; float x = u.x * z - i - .5 - (h - .5) * .5 - .10 * sin(y * 5. + h * 40.) - .05 * sin(y * 13. + h * 9.), f = fract(y * .21 + time * (.10 + .22 * h) + h * 7.), w = mix(.030, .075, sm(.92, 1., f)); float tail = sm(.0, .5, f) * sm(1., .985, f) * step(h, .25 + .65 * amount); s.x += x / w * exp(-x * x / (w * w)) * 1.3 * tail * sm(.35, .10, foot * z * 3.); }
      return s;
    }
    void main() {
      if (keep > .5 && P.y < -.05) discard;                   // the mirror only sees what is above the water
      behind = .30; vec3 d = P - eye; float L = length(d); d /= L; wet(d); mat3 B = mat3(body[id]); vec3 a = abs(M), uDir, vDir; vec2 u;
      if (a.z > max(a.x, a.y)) { u = Q.xy; uDir = vec3(1, 0, 0); vDir = vec3(0, 1, 0); } else if (a.y > a.x) { u = Q.xz; uDir = vec3(1, 0, 0); vDir = vec3(0, 0, 1); } else { u = Q.zy; uDir = vec3(0, 0, 1); vDir = vec3(0, 1, 0); }
      u += float(id) * vec2(3.17, 1.3); vec2 fw = fwidth(u); float foot = max(fw.x, fw.y), side = sm(.80, .97, max(a.x, max(a.y, a.z)));      // side: 0 on the rounded edges
      vec2 dent = texture(soft, u * .055).zw * .010 + texture(soft, u * .17 + .4).zw * .0045; float grain = (texture(soft, vec2(u.x * 9.3, u.y * .11)).r - .5) * .05 + (texture(soft, vec2(u.x * 23.1, u.y * .23)).g - .5) * .06, smudge = texture(soft, u * .19 + .7).g; dent += vec2(grain * .10, 0) * side;
      float water = damp[id] * (1. - under), upright = a.y > .8 ? 0. : 1.; vec2 bead = beads(u, water, foot) * water * (.35 + .65 * upright); vec2 s = dent + bead * .55 + vec2(sin(u.y * 2.1 + time * 9.), cos(u.x * 2.7 - time * 11.)) * .010 * bass;
      vec3 n = normalize(normalize(N) - B * (uDir * s.x + vDir * s.y) * (.35 + .65 * side)); n = normalize(n - d * max(0., .04 + dot(n, d))); float nv = clamp(dot(n, -d), .02, 1.), rough = mix(.35, 1.5, sm(.35, .68, smudge)) * (1. - .75 * min(length(bead), 1.));
      vec3 r = reflect(d, n), spread = B * uDir * .035 * side, c = world(P, normalize(r + spread), rough + .6) * .3 + world(P, r, rough) * .4 + world(P, normalize(r - spread), rough + .6) * .3;      // brushed steel smears what it mirrors across the grain
      vec3 F0 = mix(vec3(.50, .52, .56), vec3(.68, .69, .72), sm(.3, .7, smudge)), F = F0 + (1. - F0) * pow(1. - nv, 5.); float open = clamp(pow(nv + ao, 1.4) - 1. + ao, 0., 1.); open = mix(open, 1., .12);
      c = c * F * open * 1.25; float puff = textureLod(soft, r.xz * .23 + vec2(float(id) * .13, time * .006), 1.5).r;
      c += F * (COLD * (sm(.35, 1., r.y) * .34 * sm(.26, .70, puff) + .045 * sm(-.25, .6, r.y) * sm(.0, .8, r.z) + (sm(.80, .98, -r.x) + sm(.80, .98, r.x)) * .06 * (.4 + puff)) * (1. + .9 * storm) + COLD * flash * .25 + (shine() * .8 + .02) * sm(.13, .0, abs(r.y - .30)) * .09) * open;      // soft lights that only the steel sees
      vec3 h = normalize(MOON - d); float al = .012 + .10 * sm(.35, .68, smudge), nh = max(dot(n, h), 0.), g = nh * nh * (al * al - 1.) + 1.; c += COLD * F * al * al / (g * g) * .035 * max(dot(n, MOON), 0.) * (1. - storm) * ao; vec3 page_ = normalize(screen.xyz - P); h = normalize(page_ - d); nh = max(dot(n, h), 0.); al = .10; g = nh * nh * (al * al - 1.) + 1.; c += shine() * F * al * al / (g * g) * .10 * max(dot(n, page_), 0.) * ao * (1. - .8 * storm);
      for (int i = 0; i < 2; i++) { h = normalize(bolt[i].xyz - d); nh = max(dot(n, h), 0.); al = .14; g = nh * nh * (al * al - 1.) + 1.; c += COLD * bolt[i].w * F * (al * al / (g * g) * .5 + .05) * max(dot(n, bolt[i].xyz), 0.) * ao; }
      c = mix(vec3(dot(c, vec3(.27, .58, .15))) * vec3(.95, 1., 1.08), c, .50 + .35 * storm) * 1.30; c *= mix(sm(-.25, .7, P.y) * .55 + .45, 1., under);
      if (under > .001) {                                     // light from the surface, drawn into moving nets by the waves, and the glow of the song along the edges
        vec2 q = P.xz * .085 + vec2(P.y * .050, P.y * .021), wob = texture(soft, q * .5 + time * .01).zw * .010; float net = min(texture(lace, q + wob + time * vec2(.011, .006)).r, texture(lace, q * 1.23 - wob - time * vec2(.008, .012) + .4).r); net = pow(clamp(net * 1.75 - .28, 0., 1.), 2.6); vec3 glow = (shine() * .5 + vec3(.06, .17, .20)) * exp(min(P.y, 0.) * .07);
        vec3 q3 = r; q3.y = abs(q3.y) * .9 + .1 * q3.y + .05; vec3 deepLight = (abyss(normalize(q3)) * .55 + abyss(r) + glow * .55 * pow(max(r.y, 0.), 3.)) * F * open * 1.7; c = mix(c, deepLight, under); c += glow * F * under * (net * 3.4 + .03) * (.10 + 1.1 * max(n.y, 0.) + .26 * side) * (.35 + .65 * ao); float rim = pow(1. - nv, 3.) + (1. - side) * .55; c += vec3(1., .84, .62) * lit * (.012 + .42 * rim) * (.3 + .7 * ao);
      }
      c = c / (1. + .10 * max(c.r, max(c.g, c.b))); o = seenThrough(c, L * mix(1., .55, under), d);
    }`];

  /* Water in the air. Every drop is a short streak: as long as it moves while the shutter is open, and never thinner than a pixel, only fainter. */
  const STREAK = `
    uniform mat4 cam; uniform sampler2D tone; uniform vec3 eye, ride, glare; uniform vec4 bolt[3], screen; uniform vec2 px; uniform float time, high, many, storm; out vec2 e; out vec4 tint; out float seed;
    vec3 lightAt(vec3 p, float clear) { vec3 sun = textureLod(tone, vec2(.5), 0.).rgb * 1.5 + .006; sun = mix(vec3(dot(sun, vec3(.3, .55, .15))) * vec3(.92, .98, 1.08), sun, .22);                       // drops shine most when the light is behind them
      vec3 d = normalize(p - eye), c = vec3(.012, .016, .024); float a = max(dot(d, normalize(screen.xyz - p)), 0.); c += sun * (.10 + clear * (pow(a, 6.) * .9 + pow(a, 40.) * 1.2)); c += glare * (.10 + clear * (pow(a, 5.) * .9));
      for (int i = 0; i < 2; i++) { float b = max(dot(d, bolt[i].xyz), 0.); c += vec3(.60, .73, 1.) * bolt[i].w * (.22 + clear * pow(b, 5.) * 1.4); } c += vec3(.60, .73, 1.) * .05 * (1. - storm); return c;
    }
    void streak(vec3 p, vec3 v, float wide, float shut, float blur, int k, vec4 c) {      // wide: metres; shut: how long the shutter is open; blur: pixels out of focus
      vec4 A = cam * vec4(p, 1), B = cam * vec4(p - (v - ride) * shut, 1); float s = k == 1 || k == 2 || k == 4 ? 1. : -1., f = k == 2 || k == 4 || k == 5 ? 1. : 0.; e = vec2(s, f); tint = c; seed = p.x * 7. + p.z * 3.;
      if (min(A.w, B.w) < .12 || c.a <= .0004) { gl_Position = vec4(2, 2, 2, 1); return; }
      vec2 a = A.xy / A.w / px, b = B.xy / B.w / px, u = b - a; float l = length(u); u = l > .01 ? u / l : vec2(0, 1); float w = wide * high / A.w, r = max(w, .72) + blur, grow = max(r * 2. - l, 0.) * .5; tint.a *= w / r * (l + .5) / (l + .5 + 2. * grow + blur);
      vec4 C = f > .5 ? B : A; C.xy += (vec2(-u.y, u.x) * s * r + u * (f > .5 ? 1. : -1.) * (grow + blur * .5)) * px * C.w; gl_Position = C;
    }`;
  const STREAK_ = `${HEAD} in vec2 e; in vec4 tint; in float seed; layout(location = 0) out vec4 o;
    void main() { float a = sq(1. - e.x * e.x) * sm(0., .12, e.y) * sm(1., .80, e.y) * (.86 + .16 * sin(e.y * 17. + seed)) * tint.a; o = vec4(tint.rgb * a, a * .55); }`;
  const RAIN = [`${HEAD}${STREAK}
    void main() {
      int id = gl_VertexID / 6; float n = float(id), near = step(n, many * .30); vec3 h = h3(n), g = h3(n + 731.), box = mix(vec3(48., 24., 48.), vec3(13., 10., 13.), near); if (n >= many) { gl_Position = vec4(2, 2, 2, 1); return; }
      float size = min(1.1 - log(max(g.x, .003)) * .55, 4.6), fall = 9.65 - 10.3 * exp(-.6 * size); vec3 v = vec3(-1.9 - .7 * g.y, -fall, 1.5 + .7 * g.z), p = mod(h * box + v * time - eye, box) - box * .5; float l = length(p); p += eye;      // millimetres, and how fast drops of that size fall
      float fade = sm(box.x * .5, box.x * .36, l) * sm(.5, 1.4, l) * sm(-1., .4, p.y); streak(p, v, size * .0010, .019, max(0., 7. / max(l, .6) - 2.2), gl_VertexID % 6, vec4(lightAt(p, 1.) * 6., .66 * fade * storm * (.12 + .88 * h.z * sqrt(g.y))));
    }`, STREAK_];
  /* Drops thrown up: kind 0 where rain hits the tops of the blocks, 1 water running off them, 2 splashes (burst: where and how old, how strong, how wide, how high). */
  const SPLASH = [`${HEAD}${STREAK}
    uniform mat4 body[7]; uniform vec4 burst[16]; uniform vec3 pace[7]; uniform float kind, pour[7]; uniform sampler2D tops;
    void main() {
      int id = gl_VertexID / 6; float n = float(id); vec3 h = h3(n), p, v; float a = 1., size = .0012 + .0022 * h.z * h.z; vec3 fall = vec3(0, -9.81, 0); if (n >= many) { gl_Position = vec4(2, 2, 2, 1); return; }
      if (kind < 1.5) {
        float life = kind < .5 ? .20 + .16 * h.x : .75 + .5 * h.x, c = time / life + h.y * 17., t = fract(c) * life; vec3 g = h3(n + floor(c) * 57.31); vec4 q = texelFetch(tops, ivec2(int(g.x * 251.99), 0), 0); int i = int(q.w); vec3 at = (body[i] * vec4(q.xyz, 1)).xyz;
        if (kind < .5) { float w = h.z * 6.283; v = vec3(cos(w) * (.3 + .9 * g.y), .5 + 1.5 * g.z, sin(w) * (.3 + .9 * g.y)); a = storm * sm(.0, .4, at.y) * .9; }
        else { vec3 o = mat3(body[i]) * normalize(vec3(g.y - .5, 0, q.z + (g.z - .5) * .2)); at += mat3(body[i]) * vec3(0, -3.6 * g.z * g.z, sign(q.z) * (.82 - abs(q.z))); v = pace[i] * .8 + o * (.4 + .8 * g.y); a = step(h.z, pour[i]) * sm(.1, .5, at.y); size *= 1.6; }
        p = at + v * t + .5 * fall * t * t; v += fall * t; a *= sm(life, life * .6, t) * sm(0., .02, t);
      } else {
        int k = id & 7; vec4 b = burst[k * 2], s = burst[k * 2 + 1]; float t = b.w, r = sqrt(h.x), w = h.y * 6.283, drag = 1.1 - .7 * h.z, m = exp(-drag * t); vec3 q = h3(n + 977.); float up = s.z * (.35 + .75 * q.x) * (1.1 - .5 * r); v = vec3(cos(w) * (.6 + 1.6 * r) * s.x, up, sin(w) * (.6 + 1.6 * r) * s.x * .8);
        p = b.xyz + vec3(cos(w) * r * s.y, 0, sin(w) * r * min(s.y, 1.1)) + v * (1. - m) / drag + fall * (t - (1. - m) / drag) / drag; v = v * m + fall * (1. - m) / drag; a = s.w * sm(0., .05, t) * sm(3.2, 1.6, t); size = .0016 + .009 * q.y * q.y * q.y;
      }
      a *= sm(-.35, .15, p.y); streak(p, v, size, .018, max(0., 5. / max(distance(p, eye), .6) - 1.2), gl_VertexID % 6, vec4(lightAt(p, .8) * 6., min(a * 1.25, 1.)));
    }`, STREAK_];
  /* Where rain hits the sea: a little crown, up for a tenth of a second. */
  const crowns = () => [`${HEAD}${giantHead()}${seaHead}
    uniform mat4 cam; uniform sampler2D tone; uniform vec3 eye, right; uniform vec4 bolt[3]; uniform float many, storm, high; out vec2 e; out vec4 tint; out float age;
    void main() {
      int id = gl_VertexID / 6, k = gl_VertexID % 6; float n = float(id), life = .16 + .10 * hash(vec2(n, 3.)), c = time / life + hash(vec2(n, 9.)) * 31., t = fract(c); vec3 h = h3(mod(n + floor(c) * 61.7, 4001.)); vec2 p = mod(h.xy * 24. - eye.xz, 24.) - 12. + eye.xz; Surge b = surgeAt(p); vec3 o = ripples(p, .15), P = vec3(p.x, b.move.y, p.y + b.move.x) + o;
      e = vec2(k == 1 || k == 2 || k == 4 ? 1. : -1., k == 2 || k == 4 || k == 5 ? 1. : 0.); age = t; float l = distance(P, eye), size = (.012 + .030 * h.z * h.z) * (.55 + .7 * sqrt(t)); size = max(size, .8 * l / high); vec3 q = P + right * e.x * size + vec3(0, e.y * size * 1.5 - .006, 0);
      vec3 sun = textureLod(tone, vec2(.5), 0.).rgb * 1.5 + .006, light = sun * .55 + vec3(.60, .73, 1.) * (.035 + .5 * (bolt[0].w + bolt[1].w)); tint = vec4(light * 1.6, storm * sm(11., 3.5, l) * sm(.4, 1.2, l) * sm(1., .45, t) * (1. - sm(.05, .3, b.k)) * step(n, many) * .60); gl_Position = tint.a < .001 ? vec4(2, 2, 2, 1) : cam * vec4(q, 1);
    }`, `${HEAD} in vec2 e; in vec4 tint; in float age; layout(location = 0) out vec4 o;
    void main() { float x = abs(e.x), y = e.y, w = .30 + .42 * age + .20 * y, top = .30 + .70 * sin(min(age * 1.6, 1.) * 3.1416 * .75), wall = (exp(-sq((x - w) / .20)) * .8 + sm(w + .15, w - .15, x) * .42) * sm(1., .1, y / top), jet = exp(-sq(x / .10)) * sm(.45, .8, age) * sm(1., .6, y), low = exp(-sq(y / .16)) * sm(1., .4, x) * .6, a = min(wall + jet * .7 + low, 1.) * tint.a; o = vec4(tint.rgb * a, a * .7); }`];
  /* Mist: off the lip of the breaking wave, blown back from its crest, and over every splash. Soft puffs, torn by a drifting pattern. */
  const mist = () => [`${HEAD}${giantHead()}
    uniform mat4 cam; uniform sampler2D tone; uniform vec3 eye, right, up, glare; uniform vec4 bolt[3], burst[16], screen; uniform float time, many, storm, tide, kind, high; out vec2 e; out vec4 tint; out float seed, above;
    void main() {
      float low = -99., drop = 0.; int id = gl_VertexID / 6, k = gl_VertexID % 6; float n = float(id); e = vec2(k == 1 || k == 2 || k == 4 ? 1. : -1., k == 2 || k == 4 || k == 5 ? 1. : -1.); vec3 h = h3(n), g = h3(n + 411.), p; float a = 0., size = .3; seed = h.x * 9.;
      if (kind < .5) {                                        // tide: how many moments of the wave go by in a second
        float life = 1.1 + 1.3 * h.y, c = time / life + h.z * 13., t = fract(c) * life; vec3 q = h3(n + floor(c) * 57.31); float x = (q.x * 2. - 1.) * 78.; vec2 r = vec2(x, 0); float T = giant.x - t * tide, back = step(.62, g.x), label = TIP + mix(-.12 + .16 * q.y, -1.25 + .85 * q.y, back), when = T - late(x); r.y = giant.z + giant.w * (label + gone(when));
        Surge s; { float at = (.5 + .5 * ((1. - SHARE) * (label - JET) / ${f1(TAU)} + SHARE * atan((label - JET) / WIDE) / ${f1(PI)}) / EDGE), tt = clamp(when, 0., END) / END; vec4 m = textureLod(surge, vec2(at, (tt * (ROWS - 1.) + .5) / ROWS), 0.), w = textureLod(slope, vec2(at, (tt * (ROWS - 1.) + .5) / ROWS), 0.); s.move = m.xy * giant.w; s.across = when < 0. ? -SLOW * w.xy : when > END ? -FAST * w.xy : w.zw; }
        vec3 v = vec3(0, s.across.y, s.across.x) * giant.w * tide + vec3(q.z - .5, q.y * 1.2, q.x - .5) * 2.4; float drag = mix(.8, 1.9, back), m = exp(-drag * t); vec3 wind = vec3(-3., 1.1, -5.5) * back; p = vec3(x, s.move.y, r.y + s.move.x) + wind * (t - (1. - m) / drag) + v * (1. - m) / drag + vec3(0, -9.81 * mix(.85, .10, back), 0) * (t - (1. - m) / drag) / drag;
        float on = mix(sm(2.5, 3.3, when), sm(1.7, 2.7, when), back); a = on * giant.y * sm(0., .18, t) * sm(life, life * .35, t) * mix(.13, .17, back); size = mix(.5 + 1.9 * t, .6 + 2.6 * t, back) * (.6 + .8 * g.y); if (h.z * 7.31 - floor(h.z * 7.31) < .66) { p += (h3(n + 1311.) - .5) * vec3(1.2, 1.6, 1.6) * (.4 + 1.6 * t) * mix(1., 1.8, back); size = .012 + .055 * sq(sq(g.y)) + .012 * g.z; a = on * giant.y * sm(0., .08, t) * sm(life, life * .7, t) * .9; drop = 1.; }
      } else {
        int i = id & 7; vec4 b = burst[i * 2], s = burst[i * 2 + 1]; float t = b.w, w = h.y * 6.283, m = 1. - exp(-1.9 * t); p = b.xyz + vec3(cos(w) * (s.y * h.x + m * s.x * .9), m * s.z * .42 * g.x + .1, sin(w) * (min(s.y, 1.) * h.x + m * s.x * .7)) + vec3(-1.2, -.4, -.5) * t * t * .4; a = s.w * sm(0., .10, t) * sm(1.9, .25, t) * .075; size = (.18 + .9 * m) * (.5 + .9 * g.z) * (.5 + .25 * s.x); low = b.y;
      }
      vec3 sun = textureLod(tone, vec2(.5), 0.).rgb * 1.5 + .006; sun = mix(vec3(dot(sun, vec3(.3, .55, .15))) * vec3(.92, .98, 1.08), sun, .22); float l = distance(p, eye); vec3 d = (p - eye) / l; float b = max(dot(d, normalize(screen.xyz - p)), 0.); vec3 c = sun * (.35 + .9 * pow(b, 4.)) + glare * (.3 + pow(b, 4.)) + vec3(.60, .73, 1.) * (.05 + .10 * (1. - storm)); for (int i = 0; i < 2; i++) c += vec3(.60, .73, 1.) * bolt[i].w * .8;
      if (drop > .5) { a *= sm(3., 9., l); float s = max(size, .9 * l / high); a *= sq(size / s); size = s; c *= 1.7; seed = -1.; } tint = vec4(c, a * sm(1., 4., l) * step(n, many)); float turn = h.z * 6.283 + (g.x - .5) * time * .5; vec2 q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * e * size; above = p.y + right.y * q.x + up.y * q.y - low; gl_Position = tint.a < .002 ? vec4(2, 2, 2, 1) : cam * vec4(p + right * q.x + up * q.y, 1); if (tint.a >= .002) { vec4 z = cam * vec4(p - d * min(size * 2.5, l * .6), 1); gl_Position.z = z.z / z.w * gl_Position.w; }
    }`, `${HEAD} in vec2 e; in vec4 tint; in float seed, above; uniform sampler2D soft; layout(location = 0) out vec4 o;
    void main() { float r = dot(e, e); if (r > 1.) discard; if (seed < 0.) { float a = sm(1., .25, r) * tint.a; o = vec4(tint.rgb * a, a * .6); return; } float n = texture(soft, e * .16 + seed).r * .6 + texture(soft, e * .47 + seed * 1.7).g * .4, a = sq(1. - r) * sm(.36, .74, n + .16 * (1. - r)) * tint.a * sm(-.1, .7, above); o = vec4(tint.rgb * a, a); }`];
  /* Small round things: spray hanging over a calm sea (0), bubbles (2), snow between the people in the video and the room behind them (3). */
  const BITS = [`${HEAD}
    uniform mat4 cam; uniform vec3 eye; uniform vec4 screen; uniform float time, kind, dot_, many, inside, aspect; uniform sampler2D crowd, page; out float a; out float K;
    void main() {
      float id = float(gl_VertexID), s; vec3 h = h3(id), g = h3(id + 731.), p;
      if (kind == 2.) { vec3 b = vec3(16., 12., 16.); p = mod(h * b + vec3(sin(time * 1.3 + id) * .25, time * (.5 + 1.6 * g.x), cos(time + id) * .2) - eye, b) - b * .5 + eye; s = .006 + .045 * g.y * g.y * g.y; a = .5; }
      else if (kind == 3.) { vec3 b = vec3(90., 56., 100.); p = mod(h * b + vec3(sin(time * .31 + id) * 1.6 + time * .9, -time * (1.1 + 1.3 * g.x), cos(time * .23 + id) * 1.8) - vec3(0, 31., 0), b) - vec3(45., 28., 0.) + vec3(0, 31., -160.); s = .05 + .16 * g.y * g.y; a = .75 * sm(-42., -62., p.z) * sm(-158., -140., p.z);
        float deep = (screen.z - p.z) / (screen.w * 2.38095); if (deep > 0.) { vec2 q = (p.xy - screen.xy) / ((1. + deep) * screen.w * vec2(aspect, 1)) * .5 + .5; a *= 1. - sm(.2, .8, textureLod(page, q, 1.).a) * sm(-.03, .03, deep - textureLod(crowd, q, 0.).r); } }
      else { vec3 b = vec3(44., 9., 40.); p = mod(h * b + vec3(time * .5, time * (.12 + .3 * g.x), sin(time * .3 + id) * .6) - vec3(eye.x, 0, eye.z), b) - vec3(22., 0, 20.) + vec3(eye.x, 0, eye.z); s = .006 + .014 * g.y; a = .40 * sm(0., 1.2, p.y) * sm(9., 5., p.y); }
      gl_Position = cam * vec4(p, 1); float w = s * dot_ / gl_Position.w, r = clamp(w, 1.3, dot_ * .03); a *= min(w * w / (r * r) * 1.6, 1.); gl_PointSize = r; a *= sm(.3, 1.6, gl_Position.w); if (id >= many || a < .003) gl_Position = vec4(2, 2, 2, 1); K = kind;
    }`, `${HEAD} in float a, K; layout(location = 0) out vec4 o; uniform vec3 tint;
    void main() { float r = length(gl_PointCoord - .5) * 2.; float s = K == 2. ? sm(1., .8, r) * (.15 + sm(.4, .95, r)) : sm(1., .1, r); o = vec4(tint * a * s, 0); }`];

  /* Lightning: a jagged ribbon, worked out in walk order from its foot to the clouds. */
  const BOLT = [`${HEAD}
    layout(location = 0) in vec4 p; layout(location = 1) in vec4 q; uniform mat4 cam; uniform vec2 px; uniform float wide; out float e; out float b;
    void main() { int k = gl_VertexID % 6; bool far = k == 2 || k == 4 || k == 5; float s = k == 1 || k == 2 || k == 4 ? 1. : -1.; vec4 A = cam * vec4(p.xyz, 1), B = cam * vec4(q.xyz, 1); vec2 v = normalize((B.xy / B.w - A.xy / A.w) / px + 1e-5), n = vec2(-v.y, v.x); vec4 C = far ? B : A; e = s; b = far ? q.w : p.w; C.xy += (n * s + v * (far ? .5 : -.5)) * px * C.w * wide * (.35 + .65 * b); gl_Position = min(A.w, B.w) < .1 ? vec4(2, 2, 2, 1) : C; }`, `${HEAD}
    in float e, b; layout(location = 0) out vec4 o; uniform float power; void main() { float d = abs(e); o = vec4((vec3(1.) * exp(-d * d * 60.) * 9. + vec3(.42, .56, 1.) * exp(-d * d * 7.) * .9) * power * b * (1. - d), 0); }`];

  /* ---------- pictures that keep moving: the pond around the name, foam on the sea, rings of rain ---------- */
  const RIPPLE = `${HEAD} in vec2 uv; out vec4 o; uniform sampler2D was; uniform vec4 legs[14], size[14], hits[4]; uniform float first, storm, churn;      // legs: x, z, direction; size: half width, half depth, how deep now and one step ago
    void main() {
      float e = 1. / 256.; vec4 c = texture(was, uv); vec2 p = (uv - .5) * ${f1(POND[0])} + vec2(${f1(POND[1])}, ${f1(POND[2])}); float r = texture(was, uv + vec2(e, 0)).r, l = texture(was, uv - vec2(e, 0)).r, u = texture(was, uv + vec2(0, e)).r, d = texture(was, uv - vec2(0, e)).r, diag = texture(was, uv + e).r + texture(was, uv - e).r + texture(was, uv + vec2(e, -e)).r + texture(was, uv + vec2(-e, e)).r;
      float around = (r + l + u + d) * .2 + diag * .05 - c.r, h = c.r + (c.r - c.g) * .992 + around * .055, f = c.b, edge = min(min(uv.x, 1. - uv.x), min(uv.y, 1. - uv.y)), rub = 0.; h *= .9994 - .05 * sm(.08, .0, edge);
      for (int i = 0; i < 14; i++) { vec4 a = legs[i], s = size[i]; vec2 q = p - a.xy; q = abs(vec2(q.x * a.z - q.y * a.w, q.x * a.w + q.y * a.z)) - s.xy; float gap = length(max(q, 0.)) + min(max(q.x, q.y), 0.); h += (s.w - s.z) * sm(.22, -.10, gap) * first; rub = max(rub, sm(.42, .02, gap) * sm(-.4, .1, gap) * min(abs(s.w - s.z) * 60. + .16 + .5 * storm, 1.) * step(.05, s.z)); }
      for (int i = 0; i < 4; i++) { vec2 q = p - hits[i].xy; float g = exp(-dot(q, q) / (hits[i].z * hits[i].z)); h -= g * hits[i].w * .10 * first; f += g * hits[i].w * .5 * first; }
      f += rub * .020; f = min(f + churn * .05, 1.1) * .9962 + ((texture(was, uv + vec2(e, e)).b + texture(was, uv - vec2(e, e)).b) * .5 - f) * .02; o = vec4(clamp(h, -.9, .9), c.r, max(f, 0.), 1);
    }`;
  const foamMap = () => `${HEAD}${giantHead()} in vec2 uv; out vec4 o; uniform sampler2D was; uniform sampler2DArray sea0, sea1; uniform vec4 gain; uniform float dt, churn;
    void main() {
      vec2 p = (uv - .5) * ${f1(FOAM[0])} + vec2(${f1(FOAM[1])}, ${f1(FOAM[2])}); vec4 g = vec4(0); float x = 0.; for (int i = 0; i < 3; i++) { vec3 q = vec3(p / float[3](${TILE.slice(0, 3).map(f1)})[i], i); float l = i == 0 ? 0. : i == 1 ? 1. : 2.5; g += textureLod(sea1, q, l) * gain[i]; x += textureLod(sea0, q, l).w * gain[i]; }
      float J = (1. + g.z) * (1. + g.w) - x * x, f = texture(was, uv + vec2(.00010, -.00006)).r * exp(-dt * .28); f = max(f, sm(.62, .18, J)); Surge s = surgeAt(p); f = max(f, s.k * sm(END - .15, END + .5, s.T) * sm(-20., 2., s.more.y) * .95); o = vec4(f, 0, 0, 1);
    }`;
  const RINGS = `${HEAD} in vec2 uv; out vec4 o; uniform float time;
    void main() {
      vec2 p = uv * 13., i = floor(p), s = vec2(0); for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { vec2 c = mod(i + vec2(x, y), 13.); float h = hash(c + 3.), t = time / (.42 + .30 * h) + h * 9., n = floor(t), a = t - n; vec2 k = vec2(hash(c + n * 7.1), hash(c.yx + n * 3.7 + 5.)); vec2 d = p - i - vec2(x, y) - k; float l = length(d) + 1e-4, r = a * 1.05, q = l - r; s += d / l * cos(q * 34.) * exp(-q * q * 95.) * (1. - a) * (1. - a) * sm(0., .08, a) * (.4 + .6 * h); }
      o = vec4(s, 0, 1);
    }`;
  const NOISE = `${HEAD} in vec2 uv; out vec4 o;       // one tile that clouds and ripples are made of
    float h(vec2 p, float n) { return hash(mod(p, n) + n * .37); }
    float v(vec2 p, float n) { p *= n; vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(h(i, n), h(i + vec2(1, 0), n), f.x), mix(h(i + vec2(0, 1), n), h(i + 1., n), f.x), f.y); }
    float fb(vec2 p, float n) { float s = 0., a = .5; for (int i = 0; i < 6; i++) { s += a * v(p, n); a *= .52; n *= 2.; } return s / .98; }
    float w(vec2 p) { return v(p, 6.) * .62 + v(p + .37, 13.) * .27 + v(p + .71, 27.) * .11; }
    void main() { vec2 q = uv + (vec2(fb(uv + .3, 4.), fb(uv + .7, 4.)) - .5) * .11; float e = 1. / 400.; o = vec4(fb(q, 5.), fb(q + .5, 8.), (w(uv + vec2(e, 0)) - w(uv - vec2(e, 0))) * 36., (w(uv + vec2(0, e)) - w(uv - vec2(0, e))) * 36.); }`;
  const LACE = `${HEAD} in vec2 uv; out vec4 o;        // one tile of foam: threads around bubbles that have run together, at three sizes
    vec2 cell(vec2 p, float n) { p *= n; vec2 i = floor(p), f = p - i; float a = 9., b = 9.; for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { vec2 c = mod(i + vec2(x, y), n), k = vec2(hash(c + n), hash(c.yx + n * 1.7)) * .84 + .08; float d = length(vec2(x, y) + k - f); if (d < a) { b = a; a = d; } else b = min(b, d); } return vec2(a, b - a); }
    float v(vec2 p, float n) { p *= n; vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(mod(i, n)), hash(mod(i + vec2(1, 0), n)), f.x), mix(hash(mod(i + vec2(0, 1), n)), hash(mod(i + 1., n)), f.x), f.y); }
    void main() { vec2 q = uv + (vec2(v(uv, 7.), v(uv + .43, 7.)) - .5) * .10 + (vec2(v(uv, 19.), v(uv + .21, 19.)) - .5) * .035; float a = 1. - sm(.0, .34, cell(q, 6.).y), b = 1. - sm(.0, .36, cell(q + .31, 15.).y), c = 1. - sm(.0, .40, cell(q + .57, 38.).y), n = v(uv, 5.) * .6 + v(uv, 11.) * .4; o = vec4(clamp(a * .55 + b * .30 + n * .42 - .06, 0., 1.), clamp(b * .50 + c * .32 + v(uv, 9.) * .38 - .08, 0., 1.), sm(.55, .10, cell(uv, 44.).x), 1); }`;

  /* ---------- the video's depth, turned into the page's own frame ---------- */
  const BARE = `${HEAD} in vec2 uv; out vec4 o; uniform sampler2D page; void main() { vec4 c = textureLod(page, uv, 1.); float k = 1. - sm(.02, .22, max(max(c.a, textureLod(page, uv, 2.).a), textureLod(page, uv, 3.5).a)); o = vec4(c.rgb * k, k); }`;      // the page without its people
  const STAGE = `${HEAD} in vec2 uv; uniform sampler2D sheet, plate; uniform vec4 map, cell; uniform float between; layout(location = 0) out vec4 o; layout(location = 1) out vec4 c;      // cell: which small picture now and which one next
    vec2 far(vec2 q, float n) { vec2 g = vec2(mod(n, 32.), floor(n / 32.)); q = clamp(q, .012, .988); g += vec2(q.x, 1. - q.y); return vec2(textureLod(sheet, g / cell.zw, 0.).r, textureLod(sheet, (g + vec2(0, cell.w * .5)) / cell.zw, 0.).r); }
    void main() { vec2 q = 1. - abs(1. - mod(map.xy + uv * map.zw, 2.)), m = mix(far(q, cell.x), far(q, cell.y), between), deep = 1. / mix(vec2(.46), vec2(1), m) - 1.; vec4 s = vec4(0); for (int i = 0; i < 10; i++) s += textureLod(plate, uv, float(i) * .9) * (1. - min(s.a, 1.)); o = vec4(s.rgb / max(s.a, .001), deep.x); c = vec4(deep.y, 0, 0, 1); }`;

  /* ---------- the way to the screen ---------- */
  const DOWN = `${HEAD} uniform sampler2D from; uniform vec2 texel; uniform float first; in vec2 uv; out vec4 o;
    vec3 t(vec2 k) { vec3 c = texture(from, uv + texel * k).rgb; if (!(c.r + c.g + c.b < 1e5)) c = vec3(0); return first > .5 ? c / (1. + max(c.r, max(c.g, c.b)) * .25) : c; }
    void main() { o = vec4((t(vec2(-1, -1)) + t(vec2(1, -1)) + t(vec2(-1, 1)) + t(vec2(1))) * .15 + t(vec2(0)) * .4, 1); }`;
  const UP = `${HEAD} uniform sampler2D from; uniform vec2 texel; uniform float amount; in vec2 uv; out vec4 o;
    void main() { vec3 s = texture(from, uv).rgb * 4.; for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) if (x != 0 || y != 0) s += texture(from, uv + texel * vec2(x, y)).rgb * (x == 0 || y == 0 ? 2. : 1.); o = vec4(s / 16., amount); }`;
  const LAST = `${HEAD} uniform sampler2D shot, bloom, page, soft; uniform float seed, gain, hit, fade, aspect, on, under, time, rush, sheet, spots, inside; in vec2 uv; out vec4 o;
    vec3 look(vec3 c) {
      c = mat3(.842479, .0423282, .0423756, .0784336, .878469, .0784336, .0792237, .0791661, .879143) * max(c, 1e-6); vec3 x = clamp((log2(c) + 12.47393) / 16.5, 0., 1.), y = x * x, z = y * y;
      c = 15.5 * z * y - 40.14 * z * x + 31.96 * z - 6.868 * y * x + .4298 * y + .1191 * x - .00232; c = pow(max(c, 0.), vec3(1.46)); c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, 1.32);
      return clamp(mat3(1.196879, -.0528969, -.0529716, -.0980209, 1.151903, -.0980435, -.0990297, -.0989612, 1.151074) * c, 0., 1.);
    }
    vec2 glass() {                                            // water on the lens: a sheet running off after coming up, then single drops that sit, grow and slide
      vec2 s = vec2(0), u = uv * vec2(aspect, 1); if (sheet > .002) { vec4 a = textureLod(soft, vec2(u.x * .34, u.y * .10 + time * .30), 1.), b = textureLod(soft, vec2(u.x * .81 + .3, u.y * .22 + time * .52), 1.); s += (a.zw * vec2(1., .35) + b.zw * vec2(.6, .2)) * .0085 * sheet * sm(.0, .5, a.r + sheet - .45); }
      if (spots > .002) for (int k = 0; k < 2; k++) {
        float z = k == 0 ? 5. : 10.; vec2 c = u * z + float(k) * 3.7, i = floor(c); vec3 h = vec3(hash(i + 5.), hash(i + 17.), hash(i + 41.)); float t = time * (.10 + .10 * h.x) + h.y * 7., a = fract(t), n = floor(t), r = (.05 + .11 * sq(hash(i + n * 3.1))) * sm(0., .10, a) * sm(1., .80, a) * step(hash(i + n * 9.7), spots * (k == 0 ? .20 : .26));
        vec2 at = vec2(.5) + (vec2(hash(i + n * 1.3), hash(i + n * 2.3)) - .5) * .45 - vec2(0, sq(sm(.55, 1., a)) * .32), e = (c - i - at) * vec2(1., .86); float turn = atan(e.y, e.x), odd = hash(i + n * 4.3) * 6.3, q = length(e) / max(r * (1. + .16 * sin(turn * 2. + odd) + .09 * sin(turn * 3. - odd * 1.7)), .001); if (q < 1. && r > .012) s -= e / r * (.35 + .65 * q * q) * sm(1., .80, q) * (k == 0 ? .060 : .034);
      }
      return s;
    }
    void main() {
      vec2 at = uv * 2. - 1.; float r2 = dot(at * vec2(1, 1. / aspect), at * vec2(1, 1. / aspect)); vec2 q = uv + under * vec2(sin(uv.y * 14. + time * 1.7), cos(uv.x * 11. + time * 1.4)) * .0035, ca = at * (.0009 + .010 * hit) * (.3 + r2); vec3 c = vec3(0);
      if (sheet + spots > .002) q = clamp(q + glass() * vec2(1. / aspect, 1), .002, .998);
      vec3 fast = vec3(0); if (rush > .0002) { float j = hash(gl_FragCoord.xy + seed); for (float i = 0.; i < 14.; i++) fast += texture(shot, q - at * rush * .10 * (i + j) / 14.).rgb; } c = mix(vec3(texture(shot, q - ca).r, texture(shot, q).g, texture(shot, q + ca).b), fast / 14., sm(0., .03, rush));
      c += texture(bloom, q).rgb * .15 * (1. - .75 * inside); c *= gain * (1. - .42 * (1. - .85 * inside) * pow(min(r2, 1.4), 1.15)); c = look(c); float v = hash(gl_FragCoord.xy + seed * 71.) + hash(gl_FragCoord.yx + seed * 37. + 19.) - 1.; c += v * mix(.018, .006, inside);
      o = vec4(mix(texture(page, uv).rgb, max(c, 0.) * fade, on), 1);
    }`;
  const TONE = `${HEAD} uniform sampler2D page; uniform float k; out vec4 o; void main() { vec3 c = textureLod(page, vec2(.5), 20.).rgb; o = vec4(c * c, k); }`, COPY = `${HEAD} uniform sampler2D from; uniform float k; in vec2 uv; out vec4 o; void main() { o = vec4(texture(from, uv).rgb, k); }`;

  /* ---------- building the programs in the background ---------- */
  const STRIP = [3.2, 5.9];                                                   // which water of the breaking wave gets the finer net
  let G = null, D = null;                                                     // the breaking wave, the blocks
  const sources = () => ({ air: AIR, sea: [seaVertex(false), seaFragment(false)], giant: [seaVertex(true), seaFragment(true)], letters: LETTERS, rain: RAIN, splash: SPLASH, crowns: crowns(), mist: mist(), bits: BITS, bolt: BOLT, swell: [SHEET, SWELL], ripple: [SHEET, RIPPLE], foam: [SHEET, foamMap()], rings: [SHEET, RINGS],
    noise: [SHEET, NOISE], lace: [SHEET, LACE], bare: [SHEET, BARE], stage: [SHEET, STAGE], down: [SHEET, DOWN], up: [SHEET, UP], last: [SHEET, LAST], tone: [SHEET, TONE], copy: [SHEET, COPY] });
  const programs = {}, parallel = gl.getExtension('KHR_parallel_shader_compile'), sharp = gl.getExtension('EXT_texture_filter_anisotropic');
  let linked = false, failed = false, loaded = false, made = false, on = null, small = false;
  function build() {
    for (const [key, [vertex, fragment]] of Object.entries(sources())) {
      const p = gl.createProgram(), parts = [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].map(([type, text]) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s); return s; });
      gl.linkProgram(p); const at = {}; programs[key] = { p, parts, at: n => n in at ? at[n] : at[n] = gl.getUniformLocation(p, n) };
    }
  }
  function check() {
    if (linked || failed || !programs.last) return linked;
    if (parallel && !Object.values(programs).every(p => gl.getProgramParameter(p.p, parallel.COMPLETION_STATUS_KHR))) return false;
    for (const [key, { p, parts }] of Object.entries(programs)) if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { failed = true; console.warn('No flight:', key, gl.getProgramInfoLog(p), ...parts.map(s => gl.getShaderInfoLog(s))); return false; }
    return linked = true;
  }
  const deepOnes = new Set();                                                 // textures with several layers
  function use(key, textures = {}) { on = programs[key]; gl.useProgram(on.p); let i = 0; for (const [n, t] of Object.entries(textures)) { const at = on.at(n); if (at === null) continue; gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(deepOnes.has(t) ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, t); gl.uniform1i(at, i++); } }
  const LIST = { bolt: 4, w: 4, legs: 4, size: 4, hits: 4, burst: 4, pace: 3, damp: 1, pour: 1 };
  function set(values) {
    for (const [n, v] of Object.entries(values)) { const at = on.at(n); if (at === null) continue; if (typeof v === 'number') gl.uniform1f(at, v); else if (LIST[n] && v.length > 4) gl[`uniform${LIST[n]}fv`](at, v); else if (v.length % 16 === 0) gl.uniformMatrix4fv(at, false, v); else gl[`uniform${v.length}fv`](at, v); }
  }

  /* ---------- pictures ---------- */
  const T = {}, F = {}, HALF = { format: gl.RGBA16F, type: gl.HALF_FLOAT };
  function texture(key, w, h, { format = gl.RGBA8, type = gl.UNSIGNED_BYTE, mips = false, wrap = gl.CLAMP_TO_EDGE, layers = 0, data = null, nearest = false } = {}) {
    const t = T[key] ??= gl.createTexture(), kind = layers ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(kind, t); const pixels = format === gl.R32F ? gl.RED : gl.RGBA;
    if (layers) { deepOnes.add(t); gl.texImage3D(kind, 0, format, w, h, layers, 0, pixels, type, null); } else gl.texImage2D(kind, 0, format, w, h, 0, pixels, type, data);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, nearest ? gl.NEAREST : mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR], [gl.TEXTURE_MAG_FILTER, nearest ? gl.NEAREST : gl.LINEAR], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap]]) gl.texParameteri(kind, k, v);
    if (mips && sharp && wrap === gl.REPEAT) gl.texParameterf(kind, sharp.TEXTURE_MAX_ANISOTROPY_EXT, small ? 2 : 8); return t;
  }
  function target(key, w, h, { depth = false, samples = 0, also = null } = {}) {
    const f = F[key] ??= { fb: gl.createFramebuffer() }; f.w = w; f.h = h; gl.bindFramebuffer(gl.FRAMEBUFFER, f.fb);
    const store = (rb, kind) => { gl.bindRenderbuffer(gl.RENDERBUFFER, rb); samples ? gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, kind, w, h) : gl.renderbufferStorage(gl.RENDERBUFFER, kind, w, h); };
    if (samples) { store(f.colour ??= gl.createRenderbuffer(), gl.RGBA16F); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, f.colour); } else gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, T[key], 0);
    if (also) { gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, T[also], 0); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); }
    if (depth) { store(f.depth ??= gl.createRenderbuffer(), gl.DEPTH_COMPONENT24); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, f.depth); }
  }
  const into = key => { const f = key ? F[key] : { fb: null, w: canvas.width, h: canvas.height }; gl.bindFramebuffer(gl.FRAMEBUFFER, f.fb); gl.viewport(0, 0, f.w, f.h); }, sheet = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
  const mips = t => { const kind = deepOnes.has(t) ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(kind, t); gl.generateMipmap(kind); };

  /* ---------- the sea: which waves there are ---------- */
  const calmer = { v: 7 }, roll = () => { calmer.v = (calmer.v * 1103515245 + 12345) % 2147483648; return calmer.v / 2147483648; };      // the same sea every time
  const SEAS = TILE.map((wide, c) => {
    const longest = [80, 15, 4.4, 1.15][c], shortest = [15, 4.4, 1.15, .22][c], list = [], used = new Set(), peak = sqrt(9.81 * TAU / 62);
    for (let tries = 0; list.length < WAVES && tries < 4000; tries++) {
      const band = tries % 12, wave = longest * (shortest / longest) ** ((band + roll()) / 12), spread = c === 0 ? .75 : c === 1 ? 1.1 : 1.5, to = 1.15 + (roll() + roll() - 1) * spread * 1.25 + (c > 1 && roll() < .22 ? PI : 0);      // most waves run with the wind, small ones also across and against it
      const m = Math.round(cos(to) * wide / wave), n = Math.round(sin(to) * wide / wave), key = m + ',' + n; if ((!m && !n) || used.has(key)) continue; used.add(key);
      const kx = TAU * m / wide, kz = TAU * n / wide, k = hypot(kx, kz), w = sqrt(9.81 * k * (1 + (k / 370) ** 2)), r = exp(-((w - peak) ** 2) / (2 * (w < peak ? .07 : .09) ** 2 * peak * peak)), energy = w ** -5 * exp(-1.25 * (peak / w) ** 4) * 3.3 ** r * w;      // the JONSWAP measurements of the North Sea, for bands that each cover the same share of w
      list.push({ kx, kz, k, w, a: sqrt(energy), at: roll() * TAU });
    }
    const steep = sqrt(list.reduce((s, v) => s + .5 * (v.a * v.k) ** 2, 0)); for (const v of list) v.a /= steep; while (list.length < WAVES) list.push({ kx: 0, kz: 0, k: 1, w: 0, a: 0, at: 0 });      // so that `gain` is simply how steep this square is
    return { list, now: new Float32Array(WAVES * 4) };
  });
  const CALM = [.030, .062, .080, .085], WILD = [.118, .165, .160, .150]; let clock = null;
  const gains = s => CALM.map((v, i) => (v + (WILD[i] - v) * s.storm) * s.swell);
  function tide(time) { if (clock === time) return; clock = time; for (const { list, now } of SEAS) list.forEach((v, i) => now.set([v.kx, v.kz, (v.at - v.w * time) % TAU, v.a], i * 4)); }

  /* ---------- the breaking wave, for everything that floats ---------- */
  const late = x => 1.15 * (1 - exp(-x * x / 2116)) + .055 * sin(x * .11 + 1) + .03 * sin(x * .27 + .4) - .058;
  function unpack(bytes) {
    const n = new DataView(bytes).getUint32(0, true); G = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, n))); const { cols: C, rows: R } = G, raw = new Int16Array(bytes, 4 + n), size = C * R, all = new Float32Array(size * 4), way = new Float32Array(size * 4), a = G.at = new Float32Array(C);
    for (let c = 0; c < 4; c++) { const v = new Int32Array(size); for (let i = 0; i < size; i++) { v[i] = raw[c * size + i] + (i >= C ? v[i - C] : 0) + (i >= 2 * C ? v[i - C] - v[i - 2 * C] : 0); all[i * 4 + c] = v[i] / G.unit[c]; } }
    for (let i = 0; i < C; i++) { const want = ((i + .5) / C - .5) * 2 * G.edge; let lo = -PI, hi = PI; for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; (1 - G.share) * m / TAU + G.share * atan(m / G.wide) / PI < want ? lo = m : hi = m; } a[i] = G.jet + (lo + hi) / 2; }
    const step = G.end / (R - 1); for (let r = 0; r < R; r++) for (let i = 0; i < C; i++) { const q = (r * C + i) * 4, l = (r * C + (i + C - 1) % C) * 4, m = (r * C + (i + 1) % C) * 4, da = i === 0 ? a[1] - a[C - 1] + TAU : i === C - 1 ? a[0] + TAU - a[C - 2] : a[i + 1] - a[i - 1], u = max(r - 1, 0), o = min(r + 1, R - 1); for (let c = 0; c < 2; c++) { way[q + c] = (all[m + c] - all[l + c]) / da; way[q + 2 + c] = (all[(o * C + i) * 4 + c] - all[(u * C + i) * 4 + c]) / ((o - u) * step); } }
    G.all = all; G.way = way;
  }
  /** The breaking wave at (x, z): height, where that water was at rest, slope along z, speed z and y per unit of its own time. Under the falling lip it gives the water below. */
  function surge(s, x, z, all_ = null) {
    const [T0, much, base, S] = s.giant; if (much < .0005) return [0, z, 0, 0, 0]; const { cols: C, rows: R, at: A, all, way, end } = G, T = T0 - late(x), gone = min(T, 0) * G.first + max(T - end, 0) * G.speed, t = max(0, min(end, T)), mid = t * 1.05, f = t / end * (R - 1), r0 = min(R - 2, floor(f)), q = f - r0, u = r0 * C * 4, o = u + C * 4;
    const ramp = (a, b, v) => { const k = max(0, min(1, (v - a) / (b - a))); return k * k * (3 - 2 * k); }, near = (z - base) / S - gone; if (near < mid - 4.2 || near > mid + 4.2) return [0, z, 0, 0, 0];
    let was = null, best = null;
    for (let turn = -1; turn < 2; turn++) for (let i = 0; i < C; i += 3) {
      const a = A[i] + turn * TAU, w = a - mid; if (w < -3.4 || w > 3.4) continue; const k = much * ramp(-3, -1.7, w) * (1 - ramp(1.9, 3.1, w)), j = i * 4, X = base + S * (a + gone + k * (all[u + j] * (1 - q) + all[o + j] * q)), Y = S * k * (all[u + j + 1] * (1 - q) + all[o + j + 1] * q);
      if (was && (was[0] - z) * (X - z) <= 0 && X !== was[0]) { const m = (z - was[0]) / (X - was[0]), y = was[1] + (Y - was[1]) * m; all_?.push(y); if (!best || y < best[0]) { const v = c => (way[u + j + c] * (1 - q) + way[o + j + c] * q) * k * S; best = [y, base + S * (was[2] + (a - was[2]) * m + gone), max(-1.6, min(1.6, (Y - was[1]) / (X - was[0]))), v(2), v(3)]; } }
      was = [X, Y, a];
    }
    return best || [0, z, 0, 0, 0];
  }
  /** The sea at (x, z): height, slopes along x and z, and how fast the water moves (x, y, z). The same sums as on the graphics card. tempo: moments of the breaking wave per second. */
  function water(s, x, z, tempo = 0) {
    tide(s.time); const g = s.gains, [Y, rest, slope, vz, vy] = surge(s, x, z); let px = x, pz = rest, o; const quiet = s.giant[1] > .0005 ? 1 - .5 * min(1, abs(slope)) : 1;
    const at = () => { const r = [0, 0, 0, 0, 0, 0, 0, 0]; for (let c = 0; c < 2; c++) { const list = SEAS[c].list, now = SEAS[c].now, k = g[c] * quiet; for (let i = 0; i < WAVES; i++) { const v = list[i], ph = v.kx * px + v.kz * pz + now[i * 4 + 2], a = v.a * k, C = cos(ph) * a, S = sin(ph) * a, nx = v.kx / v.k, nz = v.kz / v.k; r[0] -= nx * S; r[1] += C; r[2] -= nz * S; r[3] -= v.kx * S; r[4] -= v.kz * S; r[5] += nx * C * v.w; r[6] += S * v.w; r[7] += nz * C * v.w; } } return r; };
    for (let i = 0; i < 2; i++) { o = at(); px = x - o[0]; pz = rest - o[2]; } return [Y + o[1], o[3], o[4] + slope, o[5], o[6] + vy * tempo, o[7] + vz * tempo];
  }

  /** Is there water at this spot? Also right in the breaking wave, where air lies under its lip. */
  function wetAt(s, x, y, z) { const list = [], [low] = surge(s, x, z, list), h = water(s, x, z)[0]; return list.length < 2 ? y < h : list.filter(v => v + h - low > y).length % 2 === 1; }

  /* ---------- loading ---------- */
  let load = null, vaos = {}, steps = null, depths = null;
  const unzip = async name => { const answer = await fetch(name + '?v=' + version); if (!answer.ok) throw new Error(name + ' ' + answer.status); const bytes = await answer.arrayBuffer(); return new Uint8Array(bytes)[0] === 31 ? new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : bytes; };      // some servers unpack it themselves
  function fetchAll() {
    return load ??= (async () => {
      const far = fetch('depth.webp?v=' + version).then(r => r.ok ? r.blob() : null).then(b => b && createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })).catch(() => null);      // without it the video simply stays flat
      const [bytes, wave] = await Promise.all([unzip('letters.bin.gz'), unzip('wave.bin.gz')]); unpack(wave); build();
      const n = new DataView(bytes).getUint32(0, true); D = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, n))); D.from = 4 + n; D.bytes = bytes; depths = await far; loaded = true;
    })().catch(err => { failed = true; console.warn('No flight:', err.message); });
  }
  function net(key, w, h) {                                                   // a net of w x h squares; the shader works out where its points are
    const v = vaos[key] ??= { vao: gl.createVertexArray(), b: gl.createBuffer() }; if (v.w === w && v.h === h) return v; const list = new Uint32Array(w * h * 6); let n = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const a = y * (w + 1) + x, b = a + w + 1; list[n++] = a; list[n++] = a + 1; list[n++] = b + 1; list[n++] = a; list[n++] = b + 1; list[n++] = b; }
    gl.bindVertexArray(v.vao); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, v.b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, list, gl.STATIC_DRAW); gl.bindVertexArray(null); return Object.assign(v, { w, h, n });
  }
  const NETS = () => detail > 1 ? [300, 260, 200, 320] : detail ? [200, 170, 130, 220] : [130, 120, 80, 150], keys = [];
  const PARTS = [() => {
    const buffer = (type, from, count) => { const b = gl.createBuffer(); gl.bindBuffer(type, b); gl.bufferData(type, new Uint8Array(D.bytes, from, count), gl.STATIC_DRAW); };
    vaos.letters = gl.createVertexArray(); gl.bindVertexArray(vaos.letters); buffer(gl.ARRAY_BUFFER, D.from, D.points * 16); buffer(gl.ELEMENT_ARRAY_BUFFER, D.from + D.points * 16, D.indices * 2);
    [0, 1].forEach(i => gl.enableVertexAttribArray(i)); gl.vertexAttribPointer(0, 4, gl.SHORT, false, 16, 0); gl.vertexAttribPointer(1, 4, gl.SHORT, true, 16, 8); vaos.none = gl.createVertexArray(); D.bytes = null; gl.bindVertexArray(vaos.none);
    const tops = new Float32Array(252 * 4); D.row.forEach((l, i) => l.tops.forEach((p, k) => tops.set([...p, i], (i * 36 + k) * 4))); texture('tops', 252, 1, { format: gl.RGBA32F, type: gl.FLOAT, data: tops, nearest: true });
  }, () => {
    const wave = { format: gl.RGBA16F, type: gl.FLOAT, wrap: gl.REPEAT }; texture('surge', G.cols, G.rows, { ...wave, data: G.all }); texture('slope', G.cols, G.rows, { ...wave, data: G.way }); for (const t of ['surge', 'slope']) { gl.bindTexture(gl.TEXTURE_2D, T[t]); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); }
    vaos.bolt = gl.createVertexArray(); vaos.line = gl.createBuffer(); gl.bindVertexArray(vaos.bolt); gl.bindBuffer(gl.ARRAY_BUFFER, vaos.line); [0, 1].forEach(i => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); gl.vertexAttribDivisor(i, 1); });
    gl.bindVertexArray(vaos.none); gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }, () => { const s = small ? 512 : 1024; texture('soft', s, s, { ...HALF, mips: true, wrap: gl.REPEAT }); target('soft', s, s); into('soft'); use('noise'); sheet(); mips(T.soft); },
  () => { const s = small ? 512 : 1024; texture('lace', s, s, { mips: true, wrap: gl.REPEAT }); target('lace', s, s); into('lace'); use('lace'); sheet(); mips(T.lace); },
  () => {
    for (const k of ['pondA', 'pondB']) { texture(k, 256, 256, HALF); target(k, 256, 256); } for (const k of ['foamA', 'foamB']) { texture(k, 512, 512, HALF); target(k, 512, 512); } texture('nothing', 1, 1, HALF); target('nothing', 1, 1); into('nothing'); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    const shots = window.SHOTS?.shots.map(v => v[0]), last = 4080; if (depths && shots) { shots.forEach((a, i) => { const b = (shots[i + 1] ?? last) - 1; for (let f = a; f < b; f += 6) keys.push(f); keys.push(b); }); texture('sheet', 4, 4); gl.bindTexture(gl.TEXTURE_2D, T.sheet); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, depths); depths.close?.(); for (const k of ['stage', 'crowd']) texture(k, 512, 288, HALF); target('stage', 512, 288, { also: 'crowd' }); texture('bare', 512, 288, { ...HALF, mips: true }); target('bare', 512, 288); }
  }, () => { sizeSea(); made = true; }];
  function sizeSea() {
    const s = detail ? 256 : 128, r = detail ? 512 : 256; for (const k of ['sea0', 'sea1']) texture(k, s, s, { ...HALF, mips: true, wrap: gl.REPEAT, layers: 4 });
    for (let i = 0; i < 4; i++) { const f = F['sq' + i] ??= { fb: gl.createFramebuffer() }; f.w = f.h = s; gl.bindFramebuffer(gl.FRAMEBUFFER, f.fb); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, T.sea0, 0, i); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, T.sea1, 0, i); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); }
    texture('rings', r, r, { ...HALF, mips: true, wrap: gl.REPEAT }); target('rings', r, r); const [a, b, c, d] = NETS(), rows = new Float32Array(d + 1); net('sea', a, b); net('giant', c, d);
    const v = l => { const m = l - G.jet; return ((1 - G.share) * m / TAU + G.share * atan(m / G.wide) / PI) / G.edge * .5 + .5; }, from = v(STRIP[0]), to = v(STRIP[1]); for (let i = 0; i <= d; i++) { const want = from + (to - from) * i / d; let lo = STRIP[0], hi = STRIP[1]; for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; v(m) < want ? lo = m : hi = m; } rows[i] = (lo + hi) / 2; }
    texture('labels', d + 1, 1, { format: gl.R32F, type: gl.FLOAT, data: rows, nearest: true });
  }

  /* ---------- looking ---------- */
  const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
  const looking = (e, X, Y, Z) => new Float32Array([X[0], Y[0], Z[0], 0, X[1], Y[1], Z[1], 0, X[2], Y[2], Z[2], 0, -(X[0] * e[0] + X[1] * e[1] + X[2] * e[2]), -(Y[0] * e[0] + Y[1] * e[1] + Y[2] * e[2]), -(Z[0] * e[0] + Z[1] * e[1] + Z[2] * e[2]), 1]);
  const lens = (hx, hy, n = .1, f = 1100) => new Float32Array([1 / hx, 0, 0, 0, 0, 1 / hy, 0, 0, 0, 0, (n + f) / (n - f), -1, 0, 0, 2 * n * f / (n - f), 0]);
  const flipY = new Float32Array([1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  /** Right, up and back of a camera that looks along yaw and pitch. yaw 0 looks at the page. */
  function axes(yaw, pitch, roll = 0) {
    const Z = [sin(yaw) * cos(pitch), -sin(pitch), cos(yaw) * cos(pitch)], x = [cos(yaw), 0, -sin(yaw)], y = [Z[1] * x[2] - Z[2] * x[1], Z[2] * x[0] - Z[0] * x[2], Z[0] * x[1] - Z[1] * x[0]], c = cos(roll), s = sin(roll);
    return [x.map((v, i) => v * c + y[i] * s), y.map((v, i) => v * c - x[i] * s), Z];
  }
  let W = 0, H = 0, detail = 2, samples = 0, toned = false, shot = -1, fading = 0, owed = 0, seaDetail = 2;
  const legsWere = new Float32Array(14);
  function size() {
    if (seaDetail !== detail) { seaDetail = detail; sizeSea(); }
    const w = canvas.width, h = canvas.height; if (w === W && h === H) return; W = w; H = h;
    const most = max(0, ...(gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) || [])); samples = min(detail > 1 ? 4 : detail ? 2 : 0, most);
    texture('page', w, h, { mips: true }); target('page', w, h); texture('was', w, h); target('was', w, h); texture('tone', 1, 1, HALF); target('tone', 1, 1); toned = false; texture('shot', w, h, HALF); target('shot', w, h, { depth: !samples }); if (samples) target('fine', w, h, { depth: true, samples });
    const mw = max(8, w >> 1), mh = max(8, h >> 1); texture('mirror', mw, mh, { ...HALF, mips: true }); target('mirror', mw, mh, { depth: true });
    for (let i = 0, a = w, b = h; i < 6; i++) { a = max(2, a >> 1); b = max(2, b >> 1); texture('b' + i, a, b, HALF); target('b' + i, a, b); }
  }
  /** What moves on by itself: the squares of sea, the pond around the name, the foam, the rings of rain. */
  function live(s, dt, still) {
    tide(s.time); SEAS.forEach((q, i) => { into('sq' + i); use('swell'); set({ w: q.now, wide: TILE[i] }); sheet(); }); mips(T.sea0); mips(T.sea1);
    if (s.storm > .01) { into('rings'); use('rings'); set({ time: s.time }); sheet(); mips(T.rings); }
    owed = min(owed + dt, 50); const n = floor(owed / 8.3333); owed -= n * 8.3333;
    for (let i = 0; i < n && !still; i++) {
      const k = (i + 1) / n, k0 = i / n, size = new Float32Array(s.sizes); for (let j = 0; j < 14; j++) { const now = s.sizes[j * 4 + 2], was = legsWere[j]; size[j * 4 + 2] = was + (now - was) * k; size[j * 4 + 3] = was + (now - was) * k0; }
      into('pondB'); use('ripple', { was: T.pondA }); set({ legs: s.legs, size, hits: s.hits, first: 1, storm: s.storm, churn: s.churn }); sheet(); [T.pondA, T.pondB] = [T.pondB, T.pondA]; [F.pondA, F.pondB] = [F.pondB, F.pondA]; s.hits.fill(0); for (let j = 0; j < 4; j++) s.hits[j * 4 + 2] = 1;
    }
    if (n) for (let j = 0; j < 14; j++) legsWere[j] = s.sizes[j * 4 + 2];
    into('foamB'); use('foam', { was: T.foamA, sea0: T.sea0, sea1: T.sea1, surge: T.surge, slope: T.slope }); set({ gain: s.gains, giant: s.giant, dt: dt / 1000 }); sheet(); [T.foamA, T.foamB] = [T.foamB, T.foamA]; [F.foamA, F.foamB] = [F.foamB, F.foamA];
  }
  /** The depth of the frame that is on screen, and the room without the people. */
  function dig(frame) {
    if (!keys.length) return false; let lo = 0, hi = keys.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; keys[m] <= frame ? lo = m : hi = m - 1; } const next = min(lo + 1, keys.length - 1), gap = keys[next] - keys[lo];
    gl.disable(gl.BLEND); into('bare'); use('bare', { page: T.page }); sheet(); mips(T.bare); into('stage'); use('stage', { sheet: T.sheet, plate: T.bare }); set({ map: film.kit.map, cell: [lo, next, 32, 2 * Math.ceil(keys.length / 32)], between: gap > 1 ? min(1, max(0, (frame - keys[lo]) / gap)) : 0 }); sheet(); gl.enable(gl.BLEND); return true;
  }

  const lost = () => !film.kit.alive;
  return {
    PAGE, POND, axes, water, wetAt, surge, gains, late, get failed() { return failed || lost(); }, get ready() { return made && linked && !lost(); }, get blocks() { return D; }, get breaker() { return G; }, get deep() { return keys.length > 0; },
    /** Fetches everything and gets it onto the graphics card, a bit per call. True once it can be drawn. */
    prepare(phone) {
      if (!load) small = phone; fetchAll(); if (failed || lost() || !loaded || !check()) return false; if (made) return true;
      const vao = gl.getParameter(gl.VERTEX_ARRAY_BINDING); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); if (vaos.none) gl.bindVertexArray(vaos.none); steps ??= [...PARTS]; steps.shift()?.(); gl.bindVertexArray(vao); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return made;
    },
    set detail(n) { if (n !== detail) { detail = n; W = 0; } }, get detail() { return detail; },
    /** A flat pond and a clean sea, for a new flight. */
    calm() { if (!made) return; gl.clearColor(0, 0, 0, 0); for (const k of ['pondA', 'pondB', 'foamA', 'foamB']) { into(k); gl.clear(gl.COLOR_BUFFER_BIT); } legsWere.fill(0); owed = 0; gl.bindFramebuffer(gl.FRAMEBUFFER, null); },
    /** One frame. s: where the camera is and what everything is doing. flat: the page's own view, for film.drawTo. */
    draw(s, flat, now, dt, cut = 0, quiet = false) {
      size(); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.bindVertexArray(vaos.none);
      if (cut !== shot) { if (shot >= 0 && toned) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, F.page.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, F.was.fb); gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST); fading = s.on; } shot = cut; }      // the video cuts to another shot: up here one melts into the next
      const frame = film.look(now, dt) * 24; gl.bindVertexArray(null); film.drawTo(F.page.fb, W, H, now, dt, flat);
      gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(vaos.none); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      if (fading > .002) { const k = min(fading, s.on); into('page'); use('copy', { from: T.was }); set({ k: k * k * (3 - 2 * k) }); sheet(); fading -= dt / 340; }
      mips(T.page); const inside = s.inside > .001 && dig(frame + .02) ? s.inside : 0; into('tone'); use('tone', { page: T.page }); set({ k: toned ? 1 - exp(-dt / 300) : 1 }); sheet(); gl.disable(gl.BLEND); toned = true; const wide = s.sea > 0; if (wide) live(s, dt, quiet && dt === 0);
      const aspect = W / H, hy = s.fov, hx = hy * aspect, [X, Y, Z] = axes(s.yaw, s.pitch, s.roll), lensed = lens(hx, hy), see = looking(s.eye, X, Y, Z), cam = mul(lensed, see), none = T.nothing, pics = { page: T.page, soft: T.soft, tone: T.tone, stage: T.stage || none, crowd: T.crowd || none, surge: T.surge, slope: T.slope, sea0: T.sea0, sea1: T.sea1, pond: T.pondA, lace: T.lace }, high = H / (2 * hy);
      const air = { time: s.time, drift: s.drift, storm: s.storm, melt: s.melt, tear: s.tear, aspect, line: [s.line, s.tilt[0], s.tilt[1], .8], veil: s.veil, eye: s.eye, screen: [PAGE.x, PAGE.y, PAGE.z, PAGE.half], bolt: s.bolt, bass: s.bass, fizz: s.fizz, inside, giant: s.giant, gain: s.gains, body: s.body };
      const name = (cam, eye, keep) => { if (!s.name) return; gl.bindVertexArray(vaos.letters); use('letters', pics); set({ ...air, eye, cam, unit: D.unit, lit: s.lit, keep, damp: s.damp }); gl.drawElements(gl.TRIANGLES, D.indices, gl.UNSIGNED_SHORT, 0); gl.bindVertexArray(vaos.none); };
      const ribbons = cam => { if (!s.ribbons || s.flash < .02) return; gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); gl.bindVertexArray(vaos.bolt); use('bolt'); set({ cam, px: [2 / W, 2 / H], wide: H * .022, power: s.flash * (1 - s.veil) }); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, s.ribbons.length / 8); gl.bindVertexArray(vaos.none); gl.depthMask(true); gl.disable(gl.BLEND); };
      if (s.ribbons && s.fresh) { gl.bindBuffer(gl.ARRAY_BUFFER, vaos.line); gl.bufferData(gl.ARRAY_BUFFER, s.ribbons, gl.DYNAMIC_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, null); s.fresh = false; }
      gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.clearColor(0, 0, 0, 0); gl.bindVertexArray(vaos.none);

      if (wide) { into('mirror'); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); if (s.eye[1] > -3) { gl.enable(gl.DEPTH_TEST); const c = mul(lensed, mul(see, flipY)), keep = air.line; air.line = [-99, 0, 0, 1]; air.veil = 0; name(c, s.eye.map((v, i) => i === 1 ? -v : v), 1); air.line = keep; air.veil = s.veil; ribbons(c); } mips(T.mirror); }

      into(samples ? 'fine' : 'shot'); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.DEPTH_TEST); use('air', pics); set({ ...air, right: X, high: Y, back: Z, half_: [hx, hy] }); sheet(); gl.enable(gl.DEPTH_TEST);
      if (wide) {
        name(cam, s.eye, 0); const sea = { ...pics, mirror: T.mirror, foam: T.foamA, lace: T.lace, rings: T.rings }, more = { ...air, cam, yaw: s.yaw, spread: min(PI, (atan(hypot(hx, hy)) + abs(s.pitch) * 1.6) * 1.25 + .15), var: [1, 1, 1, 1], gulp: s.gulp, size: [W, H], between: owed / 8.3333 };
        const grid = (key, extra) => { const v = vaos[key]; use(key, { ...sea, soft_: T.soft, ...extra }); set({ ...more, grid: [v.w, v.h] }); gl.bindVertexArray(v.vao); gl.drawElements(gl.TRIANGLES, v.n, gl.UNSIGNED_INT, 0); gl.bindVertexArray(vaos.none); }; if (s.giant[1] > .0005) grid('giant', { labels: T.labels }); grid('sea');
        ribbons(cam);
      }
      const few = detail > 1 ? 1 : detail ? .55 : .3, glare = s.tear > 0 ? [1.1, .82, .5].map(v => v * min(1, s.tear * 6) * s.storm) : [0, 0, 0], drops = { cam, eye: s.eye, ride: s.ride, right: X, up: Y, px: [2 / W, 2 / H], high, time: s.time, bolt: s.bolt, screen: air.screen, storm: s.storm, glare, giant: s.giant, gain: s.gains, body: s.body, burst: s.burst, pace: s.pace, pour: s.pour, tide: s.tide, aspect, inside };
      gl.enable(gl.BLEND); gl.depthMask(false); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); const clear = (1 - s.deep) * (1 - s.veil);
      const cast = (key, kind, many, extra = {}) => { many = floor(many * few); if (many < 1) return; use(key, { ...pics, tops: T.tops }); set({ ...drops, kind, many, ...extra }); gl.drawArrays(gl.TRIANGLES, 0, many * 6); };
      if (wide && clear > .02) { if (s.giant[1] > .02) cast('mist', 0, 6000); if (s.busy) { cast('mist', 1, 420); cast('splash', 2, 5200); } if (s.wetting > .02) cast('splash', 1, 2200); if (s.storm > .02) { cast('splash', 0, 1500); cast('crowns', 0, 2400); cast('rain', 0, 34000 * clear); } }
      gl.blendFunc(gl.ONE, gl.ONE); const bits = (kind, many, much, tint) => { if (much < .004) return; many = floor(many * few); use('bits', pics); set({ ...drops, kind, dot_: H / hy, many, tint: tint.map(v => v * much) }); gl.drawArrays(gl.POINTS, 0, many); };
      if (wide) { bits(2, 900 + 5200 * s.fizz, s.deep, [.26, .36, .42]); bits(0, 500, (1 - s.storm) * clear, [.45, .50, .60]); } bits(3, 700, inside * min(1, max(0, (-17 - s.eye[2]) / 9)), [.30, .29, .27]); gl.depthMask(true); gl.disable(gl.BLEND);
      if (samples) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, F.fine.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, F.shot.fb); gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST); }

      gl.disable(gl.DEPTH_TEST);
      for (let i = 0; i < 6; i++) { into('b' + i); use('down', { from: i ? T['b' + (i - 1)] : T.shot }); const f = i ? F['b' + (i - 1)] : F.shot; set({ texel: [1 / f.w, 1 / f.h], first: i ? 0 : 1 }); sheet(); }
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE); for (let i = 4; i >= 0; i--) { into('b' + i); use('up', { from: T['b' + (i + 1)] }); const f = F['b' + (i + 1)]; set({ texel: [1 / f.w, 1 / f.h], amount: .85 }); sheet(); } gl.disable(gl.BLEND);
      into(quiet ? 'was' : null); use('last', { shot: T.shot, bloom: T.b0, page: T.page, soft: T.soft }); set({ seed: now / 1000 * 61 % 97, gain: s.gain, hit: s.hit, fade: s.fade, aspect, on: s.on, under: s.deep, time: s.time, rush: s.rush, sheet: s.sheet, spots: s.spots, inside }); sheet(); gl.bindVertexArray(null); if (quiet) into(null);
    },
  };
};
