/* The entrance: a living eye in a pool of liquid chrome. It follows the cursor or finger, blinks, and sleeps while its owner is offline.
   Clicking drops the camera through the pupil, which opens onto the real page underneath.
   Everything is worked out per pixel: the metal is a height field, and what it mirrors is a handful of lights, the name and the video.
   Units: the eyeball has radius 1 and sits at 0, 0, 0; x is right, y is up, z comes towards the visitor. */
'use strict';

window.createEye = (canvas, video, { name, share, iris: picture }) => {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: 'high-performance' });
  if (!gl || !gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return null;
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  const { sin, cos, exp, hypot, sqrt, min, max, PI } = Math;
  const clamp = (x, a = 0, b = 1) => max(a, min(b, x)), smooth = (a, b, x) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); };
  const jerk = k => { k = clamp(k); return k ** 3 * (10 - 15 * k + 6 * k * k); };          // how eyes really speed up and slow down
  const spring = (x, f, z) => { if (x <= 0) return 0; const w = 2 * PI * f, d = w * sqrt(1 - z * z); return 1 - exp(-z * w * x) * (cos(d * x) + z / sqrt(1 - z * z) * sin(d * x)); };
  const wander = (t, s) => .5 * sin(t * 1.45 + s * 1.7) + .3 * sin(t * 3.5 + s * 4.1) + .2 * sin(t * 7.3 + s * 2.3);      // smooth, about -1 to 1
  const rand = (a, b) => a + Math.random() * (b - a);

  /* ---------- shaders ---------- */
  const HEAD = `#version 300 es
    precision highp float; precision highp sampler2D;
    float sm(float a, float b, float x) { float k = clamp((x - a) / (b - a), 0., 1.); return k * k * (3. - 2. * k); }
    float sq(float x) { return x * x; }
    const vec2 SPAN = vec2(6.4, 4.8);`;
  const SHEET = `#version 300 es
    in vec2 pos; out vec2 at; void main() { at = pos; gl_Position = vec4(pos, 0, 1); }`;

  /* What the metal sees. s: how much of the room one pixel covers, so thin lights fade instead of flickering. */
  const ROOM = `
    uniform vec4 pAt[7], pX[7], pY[7]; uniform vec3 pTint[7];
    uniform vec4 sAt, sX, sY, vAt, vX, vY; uniform float time, blind; uniform sampler2D word, film;
    float band(float u, float w, float s) { float W = sqrt(w * w + s * s); return abs(u) < W * .5 ? cos(3.14159 * u / W) * w / W : 0.; }
    vec4 plane(vec3 p, vec3 r, vec4 o, vec4 X, vec4 Y, float f) {
      vec3 n = cross(X.xyz, Y.xyz); float d = dot(r, n), t = dot(o.xyz - p, n) / d; vec3 h = p + r * t - o.xyz;
      return vec4(dot(h, X.xyz), dot(h, Y.xyz), f * t / max(abs(d), .15), t);
    }
    vec3 room(vec3 p, vec3 r, float f) {
      vec3 c = vec3(.008, .009, .012);
      if (r.z > .02) {                                // nine strips far behind the visitor
        float t = (17.5 - p.z) / r.z, s = f * t / max(r.z, .15); vec2 h = p.xy + r.xy * t; float g = floor((h.y + 10.4) / 2.6 + .5), side = band(h.x, 34., s);
        for (float j = -1.; j < 1.5; j++) {
          float i = g + j; if (i < 0. || i > 8.) continue;
          c += side * band(h.y + 10.4 - 2.6 * i - .9 * sin(time * .6 + i), .62, s) * (.55 + .45 * sin(time * .9 + i * 1.3)) * blind * (mod(i, 2.) > .5 ? vec3(1, .90, .76) : vec3(.80, .89, 1));
        }
      }
      for (int i = 0; i < 7; i++) {
        vec4 h = plane(p, r, pAt[i], pX[i], pY[i], f);
        if (h.w > 0.) c += pTint[i] * pAt[i].w * band(h.x, pX[i].w, h.z) * band(h.y, pY[i].w, h.z);
      }
      vec4 h = plane(p, r, vAt, vX, vY, f);
      if (h.w > 0.) {
        vec2 u = h.xy / vec2(vX.w, vY.w) + .5, e = vec2(.5) - abs(u - .5); float a = clamp(min(e.x * vX.w, e.y * vY.w) / (h.z + .02) + .5, 0., 1.);
        if (a > 0.) c = mix(c, textureLod(film, vec2(u.x, 1. - u.y), log2(max(1., h.z / vX.w * 640.))).rgb * vAt.w, a);
      }
      h = plane(p, r, sAt, sX, sY, f);
      if (h.w > 0.) {
        vec2 u = h.xy / vec2(sX.w, sY.w) + .5;
        if (all(lessThan(abs(u - .5), vec2(.5)))) c = mix(c, vec3(1, .93, .80) * sAt.w, textureLod(word, vec2(u.x, 1. - u.y), log2(max(1., h.z / sX.w * 1024.))).a);
      }
      return c;
    }
    vec3 look(vec3 c) {                               // the film's colours: AgX with a punchy finish
      c = mat3(.842479, .0423282, .0423756, .0784336, .878469, .0784336, .0792237, .0791661, .879143) * max(c, 1e-6);
      vec3 x = clamp((log2(c) + 12.47393) / 16.5, 0., 1.), y = x * x, z = y * y;
      c = 15.5 * z * y - 40.14 * z * x + 31.96 * z - 6.868 * y * x + .4298 * y + .1191 * x - .00232;
      c = pow(max(c, 0.), vec3(1.35)); c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, 1.4);
      return clamp(mat3(1.196879, -.0528969, -.0529716, -.0980209, 1.151903, -.0980435, -.0990297, -.0989612, 1.151074) * c, 0., 1.);
    }`;

  /* The slow shapes and the waves, once per frame into two small pictures: height and slope of each. */
  const RELIEF = `${HEAD}
    uniform sampler2D waves; uniform float time, grown, rise; in vec2 at;
    layout(location = 0) out vec4 a; layout(location = 1) out vec4 b;
    vec4 w(float f) { float g = 1. - f; return vec4(g * g * g, 3. * f * f * f - 6. * f * f + 4., -3. * f * f * f + 3. * f * f + 3. * f + 1., f * f * f) / 6.; }
    vec4 dw(float f) { return vec4(-.5 * (1. - f) * (1. - f), 1.5 * f * f - 2. * f, -1.5 * f * f + f + .5, .5 * f * f); }
    vec3 wave(vec2 p) {
      vec2 g = (p + SPAN) / .05 - .5, i = floor(g), f = g - i; vec4 X = w(f.x), Y = w(f.y), DX = dw(f.x), DY = dw(f.y); vec3 s = vec3(0);
      for (int m = 0; m < 4; m++) for (int n = 0; n < 4; n++) { float h = texelFetch(waves, clamp(ivec2(i) + ivec2(m - 1, n - 1), ivec2(0), ivec2(255, 191)), 0).r; s += h * vec3(X[m] * Y[n], DX[m] * Y[n] / .05, X[m] * DY[n] / .05); }
      return s;
    }
    vec3 way(vec3 i) { i = fract(i * vec3(.1031, .1030, .0973)); i += dot(i, i.yxz + 33.33); return fract((i.xxy + i.yxx) * i.zyx) * 2. - 1.; }
    float noise(vec3 p) {
      vec3 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6. - 15.) + 10.); float v[8];
      for (int k = 0; k < 8; k++) { vec3 o = vec3(k & 1, k >> 1 & 1, k >> 2); v[k] = dot(way(i + o), f - o); }
      return mix(mix(mix(v[0], v[1], u.x), mix(v[2], v[3], u.x), u.y), mix(mix(v[4], v[5], u.x), mix(v[6], v[7], u.x), u.y), u.z);
    }
    float form(vec2 p) {                              // brow, bridge of the nose, cheek
      float x = p.x, y = p.y;
      return .30 + grown * (-.10 * sq(x / 3.) + .55 * exp(-sq((y - 1.75 - .10 * x) / .62) - sq((x + .1) / 2.6)) + (.60 + .12 * sin(y * 1.3 + time * .8)) * exp(-sq((x + 3. + .25 * sin(y * .9 + 1.)) / 1.15)) * sm(1.9, -.9, y) + .28 * exp(-sq((y + 1.95) / .8) - sq((x - .6) / 1.7)));
    }
    float swell(vec2 p) {                             // it never lies still
      float s = .022 * sin(2.199 * dot(p, vec2(.9, .4)) + time * 1.21 + 6.25) + .013 * sin(3.343 * dot(p, vec2(-.6, .8)) + time * 1.76 + 9.5) + .007 * sin(4.750 * dot(p, vec2(.3, -.95)) + time * 2.42 + 13.5) + .03 * sin(1.407 * dot(p, vec2(-.2, 1)) + time * .88 + 4.);
      return s * sm(.9, 2.2, length(p)) + .022 * noise(vec3(p, time * .3));
    }
    void main() {
      vec2 p = at * SPAN, e = vec2(.012, 0); float f = form(p), s = swell(p), away = 1. - clamp(rise, 0., 1.) * .90 * (1. - sm(.95, 1.75, length(p)));
      a = vec4(f, (form(p + e) - f) / e.x, (form(p + e.yx) - f) / e.x, 1);
      b = vec4(vec3(s, (swell(p + e) - s) / e.x, (swell(p + e.yx) - s) / e.x) + wave(p) * away, 1);
    }`;

  const MAIN = `${HEAD}${ROOM}
    uniform vec3 cam, camX, camY, camZ; uniform vec2 lens; uniform mat3 turn; uniform vec4 lid; uniform vec2 gaze;      // lid: open, lower, curved, rise
    uniform float shut, pupil, inside, light, grain, red; uniform sampler2D ground, ripple, iris, relief, white;
    in vec2 at; out vec4 o;
    vec4 edges(float x) {                             // upper and lower lid at this x, and their slopes
      float s = clamp(x, -1.0185, 1.0185), e = 1. - s * s / 1.0404, d = -2. * s / 1.0404, k = .8 - .08 * min(1., lid.x * 2.), A = -.335 + lid.x * .955, B = .045 + .02 * min(1., lid.x), C = -.335 + lid.y, u = pow(e, k), l = pow(e, .8);
      vec4 v = vec4(A * u + B * s * e, C * l + .045 * s * e, A * k * u / e * d + B * (e + s * d), C * .8 * l / e * d + .045 * (e + s * d)) + .07 * vec4(s, s, 1, 1);
      v.x = max(v.x, v.y + .0008); return v * lid.z;
    }
    vec4 skin(vec2 p, float base) {                   // height of the metal; distances past the upper lid, the lower lid, the corner
      float r = length(p); if (r > 3.1) return vec4(base, 9, 9, 9);
      float o = lid.x, ball = r < .84 ? sqrt(1.2544 - r * r) : .74081 - 1.13389 * (r - .84), up = lid.w, q = sm(.55, 1., up);
      vec2 g = (p - sin(gaze) * 1.02) / .56; float gg = dot(g, g); ball += (.085 + .03 * (1. - min(1., o * 2.))) * exp(-gg * gg) - (1. - up) * 1.5;
      float z = max(ball, base) + log(1. + exp(-5.5 * abs(ball - base))) / 5.5;
      vec4 m = edges(p.x); float du = p.y - m.x, dl = m.y - p.y; du *= mix(1. / sqrt(1. + m.z * m.z), 1., sm(.02, .22, du)); dl *= mix(1. / sqrt(1. + m.w * m.w), 1., sm(.02, .22, dl)); float ex = max(0., abs(p.x) - 1.0185), d = max(du, dl);
      if (ex > 0.) d = length(vec2(ex, max(d, 0.)));
      float x2 = p.x * p.x, x6 = x2 * x2 * x2, wide = 1. - x2 / 1.5, cu = p.y - ((-.335 + o * .955) * wide + .07 * p.x) * lid.z, cl = ((-.335 + lid.y) * wide + .07 * p.x) * lid.z - p.y, high = sm(-.05, .05, p.y - (m.x + m.y) * .5), fd = max(d, 0.);
      z -= q * (high * (.11 * exp(-sq((cu - .30 - .13 * o) / .055) - x6 / .606) + .045 * exp(-sq((cu - .47 - .16 * o) / .05) - x6 / .377) * min(1., o * 1.4)) + (1. - high) * .034 * exp(-sq((cl - .27) / .07) - x6 / .262));
      float lip = .028 + .047 * sm(0., .4, o), i = clamp(1. - fd / lip, 0., 1.); z -= .10 * q * (1. - sqrt(max(1. - i * i, 0.)));
      return vec4(z, du, dl, ex);
    }
    vec3 pool(sampler2D s, vec2 p) { return textureLod(s, p / SPAN * .5 + .5, 0.).xyz; }
    void main() {
      vec3 d = normalize(camX * at.x * lens.x + camY * at.y * lens.y - camZ), G, W; float t = (.75 - cam.z) / d.z; vec2 p = cam.xy + d.xy * t; vec4 s;
      for (int i = 0; i < 4; i++) { G = pool(ground, p); W = pool(ripple, p); s = skin(p, G.x); t = (s.x + W.x - cam.z) / d.z; p = cam.xy + d.xy * t; }
      G = pool(ground, p); W = pool(ripple, p); s = skin(p, G.x);
      float px = lens.y * grain * t, open = max(s.y, s.z), far = length(p); vec3 P, N, c = vec3(0), mirror = vec3(.87, .87, .89); float clear = 0., dull = .010 + .022 * sm(1.3, 3.2, far);
      if (open < 0. && s.w <= 0.) {                   // through the lids: the eyeball
        vec3 C = vec3(0, 0, -(1. - lid.w) * 1.5 - .015 * shut), O = (cam - C) * turn, D = d * turn, H; float b = dot(O, D), k = b * b - dot(O, O) + 1.;
        vec3 Q = O - vec3(0, 0, .43524); float b2 = dot(Q, D), k2 = b2 * b2 - dot(Q, Q) + .4356; H = O + D * (-b2 - sqrt(max(k2, 0.))); float rho = length(H.xy);
        bool window = k2 > 0. && H.z > .7 && rho < .53; vec3 S = O + D * (-b - sqrt(max(k, 0.)));
        vec3 n = window ? normalize(mix((H - vec3(0, 0, .43524)) / .66, normalize(H), sm(.45, .535, rho))) : normalize(S), at3 = window ? H : S; rho = window ? rho : length(S.xy);
        P = turn * at3 + C; N = turn * n;
        vec3 toKey = vec3(-3, 4, 6.8) - P, toRim = vec3(4.2, -1.2, 5.2) - P; float kd = dot(toKey, toKey), rd = dot(toRim, toRim); toKey /= sqrt(kd); toRim /= sqrt(rd);
        float under = -s.y, over = -s.z, shade = mix(.16, 1., sm(.0, .17, under - .03)) * (1. - exp(-over / .035) * .6) * mix(.10, 1., sm(-.01, .17, 1.0 - abs(p.x)));
        float whole = sm(.455, .545, rho); vec3 key = vec3(1, .94, .86) * 52. / kd * light, rim = vec3(1, .80, .55) * 13. / rd * light;
        if (whole > 0.) {
          vec3 w = textureLod(white, vec2(atan(at3.y, at3.x) / 6.28318, clamp(rho / 1.1, .02, .98)), max(0., log2(px * 190.))).rgb;
          float a = max(0., dot(N, toKey) * .86 + .14), e = max(0., dot(N, toRim) * .8 + .2);
          w = max(vec3(0), mix(w, w * vec3(1.02, .80, .75) - vec3(0, 1, .9) * max(0., w.r - w.g - .015) * 1.7, red)); w *= 1. - .5 * exp(-sq((rho - .51) / .022)); c = whole * w * (key * a * shade * mix(vec3(1), vec3(1.05, .96, .92), 1. - a) + rim * e * (.4 + .6 * shade) + vec3(.045, .046, .052) * light * (.35 + .65 * shade));
          c = mix(c, vec3(.40, .15, .115) * (.35 + .65 * a) * (.3 + .7 * shade) * (.9 * light), sm(-.865, -.925, p.x + .35 * abs(p.y + .08)) * whole);      // the pink corner by the nose
        }
        float gloss = mix(.33, .045 + .9 * pow(1. - max(0., dot(-d, N)), 5.), whole);
        if (whole < 1.) {
          vec3 f = refract(D, n, 1. / 1.34); vec2 q = H.xy + f.xy * ((.80 - H.z) / f.z); float r = length(q), a = atan(q.y, q.x) / 6.28318, edge = pupil * (1. + .007 * sin(a * 69.1 + 1.) + .004 * sin(a * 125.7)), bend = 1. / (1. - .5 * (pupil - .17));
          float R = pow(clamp((r - edge) / (.515 - edge), 0., 1.), bend), lod = max(0., log2(px * 520.));
          float h = -.568 + 1.692 * textureLod(relief, vec2(a, clamp(R, .01, .99)), max(0., lod - 1.)).r; q += f.xy * (.032 * h + .03 * (1. - R)) / f.z; r = length(q);
          a = atan(q.y, q.x) / 6.28318; R = pow(clamp((r - edge) / (.515 - edge), 0., 1.), bend); vec2 uv = vec2(a, clamp(R, .006, .994));
          vec3 col = textureLod(iris, uv, lod).rgb; float hr = textureLod(relief, uv + vec2(0, .012), lod).r - textureLod(relief, uv - vec2(0, .012), lod).r, ha = textureLod(relief, uv + vec2(.0016, 0), lod).r - textureLod(relief, uv - vec2(.0016, 0), lod).r;
          vec2 out2 = q / max(r, 1e-4); vec3 slope = normalize(vec3(-out2 * hr * 2.6 - vec2(-out2.y, out2.x) * ha * 5. / max(.4, r * 3.), 1)); vec3 K = toKey * turn, M = toRim * turn;
          float lit = max(0., dot(slope, K)), glow = pow(max(0., dot(out2, -normalize(K.xy))) * sm(.12, .5, r), 2.);      // light bent by the clear dome gathers on the far side
          col *= mix(vec3(.60), vec3(1.08), sm(.42, .74, dot(col, vec3(.45, .45, .1)))) * vec3(.93, .97, 1.08); vec3 I = col * (key * lit * shade * (.66 + .75 * glow) + rim * max(0., dot(slope, M)) * .8 + vec3(.04) * light + .07 * light);
          float hole = 1. - sm(edge - px * 1.2, edge + px * 1.2, r); I *= 1. - .5 * exp(-(r - edge) / .02);
          I *= 1. - .75 * sm(.40, .50, rho); c += (1. - whole) * .67 * mix(I, vec3(.0004), hole); clear = inside * hole * (1. - whole); gloss *= 1. - .8 * clear;
        }
        float brim = clamp(1. - over / .030, 0., 1.); N = normalize(N + vec3(0, 1.1, .2) * brim * brim); gloss += brim * brim * .35;      // tears along the lower lid
        mirror = vec3(gloss * mix(1., .35 + .65 * shade, whole)); dull = .004;
      } else {
        vec2 e = vec2(.0016, 0); float z = s.x; N = normalize(vec3((z - skin(p + e, G.x + G.y * e.x).x) / e.x - W.y, (z - skin(p + e.yx, G.x + G.z * e.x).x) / e.x - W.z, 1)); P = vec3(p, z + W.x);
        vec3 r = reflect(d, N), Z = vec3(0, 0, -(1. - lid.w) * 1.5), Q = P - Z; float b = dot(Q, r), k = b * b - dot(Q, Q) + 1.2544;
        if (r.z < -.02 && P.z > .34) {     // the metal sees itself: the ball in the pool, the pool in the ball
          float go = (.30 - P.z) / r.z; P += r * go; vec2 h = clamp(P.xy, -SPAN, SPAN); vec3 g = pool(ground, h), w = pool(ripple, h); N = normalize(vec3(-g.yz - w.yz, 1)); d = r;
          mirror *= .85 * exp(-.30 * max(0., go - .5)) * mix(.10, 1., sm(.95, 1.35, length(P.xy))); dull += .02 + .05 * go;
        } else if (far > 1.35 && k > 0. && b < 0.) { P += r * (-b - sqrt(k)); if (P.z > .25) { N = normalize(P - Z); d = r; mirror *= .85; dull += .03; } else P -= r * (-b - sqrt(k)); }
      }
      vec3 r = reflect(d, N); float f = min(1.5, length(fwidth(r)) * .75) + dull;
      c += mirror * room(P + N * .001, r, f);
      o = vec4(look(c) * 1., 1. - clear);
    }`;

  const LASH = [`#version 300 es
    precision highp float; in vec3 pos; in vec3 along; in vec3 kind; uniform vec3 cam, camX, camY, camZ; uniform vec2 lens, size; out vec3 v;
    vec4 see(vec3 p) { p -= cam; return vec4(dot(p, camX) / lens.x, dot(p, camY) / lens.y, 0, -dot(p, camZ)); }
    void main() {
      vec4 a = see(pos), b = see(pos + along * .02); vec2 d = (b.xy / b.w - a.xy / a.w) * size; d /= max(length(d), 1e-5);
      float r = kind.y / a.w / lens.y * size.y * .5, w = max(r, .35) + .8; gl_Position = a; gl_Position.xy += vec2(-d.y, d.x) * kind.x * w * 2. / size * a.w; v = vec3(kind.x * w, r, kind.z);
      if (a.w < .05) gl_Position = vec4(2, 2, 2, 1);
    }`, `#version 300 es
    precision highp float; in vec3 v; uniform float light, rootless; out vec4 o;
    void main() { float a = clamp(v.y - abs(v.x) + .5, 0., 1.) * min(1., v.y * 1.6 + .12) * smoothstep(.02, .16, v.z); vec3 c = vec3(.055, .043, .038) * light * (.35 + .65 * v.z) + .10 * light * pow(max(0., 1. - abs(v.x / max(v.y, .5) - .3)), 6.); o = vec4(c * a, a); }`];

  const BEAD = [`#version 300 es
    precision highp float; in vec4 pos; in vec2 corner; uniform vec3 cam, camX, camY, camZ; uniform vec2 lens; out vec2 v; out vec3 mid; out float big;
    void main() { v = corner * 1.08; mid = pos.xyz; big = pos.w; vec3 p = pos.xyz + (camX * v.x + camY * v.y) * pos.w - cam; gl_Position = vec4(dot(p, camX) / lens.x, dot(p, camY) / lens.y, 0, -dot(p, camZ)); }`, `${HEAD}${ROOM}
    in vec2 v; in vec3 mid; in float big; uniform vec3 cam, camX, camY, camZ; out vec4 o;
    void main() {
      float q = dot(v, v), a = 1. - smoothstep(1. - fwidth(q) * 1.5, 1., q); if (a <= 0.) discard;
      vec3 n = camX * v.x + camY * v.y + camZ * sqrt(max(0., 1. - q)), p = mid + n * big, r = reflect(normalize(p - cam), n);
      o = vec4(look(.87 * room(p, r, min(1., length(fwidth(r)) * .8) + .02)) * a, a);
    }`];

  const BLUR = `${HEAD} uniform sampler2D source; uniform vec2 by; uniform float width; uniform bool first; in vec2 at; out vec4 o;
    void main() {
      vec2 uv = at * .5 + .5; vec3 c = vec3(0); float t = 0.;
      for (float i = -8.; i < 8.5; i++) { float k = exp(-i * i / (2. * width * width)); vec3 s = texture(source, uv + by * i).rgb; if (first) { s = pow(s, vec3(2.2)); s *= clamp((max(s.r, max(s.g, s.b)) - .38) / .5, 0., 1.); s = sqrt(s); } c += (first ? s * s : s * s) * k; t += k; }
      o = vec4(sqrt(c / t), 1);
    }`;

  const LAST = `${HEAD} uniform sampler2D shot, near, mid, wide, streak; uniform vec2 texel, middle; uniform float flash, rush, fade, seed, aspect, dim; in vec2 at; out vec4 o;
    float lum(vec3 c) { return dot(c, vec3(.299, .587, .114)); }
    vec4 clean(vec2 uv) {                             // smooths stair-steps along edges
      vec4 m = texture(shot, uv); vec3 a = texture(shot, uv + texel * vec2(-1, -1)).rgb, b = texture(shot, uv + texel * vec2(1, -1)).rgb, c = texture(shot, uv + texel * vec2(-1, 1)).rgb, d = texture(shot, uv + texel).rgb;
      float A = lum(a), B = lum(b), C = lum(c), D = lum(d), M = lum(m.rgb), lo = min(M, min(min(A, B), min(C, D))), hi = max(M, max(max(A, B), max(C, D)));
      if (hi - lo < .04) return m;
      vec2 e = vec2(-((A + B) - (C + D)), (A + C) - (B + D)); e = clamp(e / (min(abs(e.x), abs(e.y)) + max((A + B + C + D) * .03125, .0078)), -8., 8.) * texel;
      vec4 p = .5 * (texture(shot, uv + e * (1. / 3. - .5)) + texture(shot, uv + e * (2. / 3. - .5))), q = p * .5 + .25 * (texture(shot, uv + e * -.5) + texture(shot, uv + e * .5)); float Q = lum(q.rgb);
      return Q < lo || Q > hi ? p : q;
    }
    float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    void main() {
      vec2 uv = at * .5 + .5, w = vec2(at.x, at.y / aspect); float r2 = dot(w, w); vec4 s;
      if (rush > .004) { s = vec4(0); float j = hash(gl_FragCoord.xy + seed); for (float i = 0.; i < 10.; i++) s += texture(shot, middle + (uv - middle) * (1. - rush * (i + j) / 10.)); s /= 10.; } else s = clean(uv);
      vec3 c = pow(s.rgb, vec3(2.2)); float amount = (.0016 + .006 * flash + .02 * rush) * (.25 + r2);
      if (amount * .5 > texel.x * .6 && rush <= .004) { c.r = pow(texture(shot, uv + at * -.5 * amount).r, 2.2); c.b = pow(texture(shot, uv + at * .5 * amount).b, 2.2); }
      vec3 n = texture(near, uv).rgb, m = texture(mid, uv).rgb, g = texture(wide, uv).rgb, k = texture(streak, uv).rgb;
      c += ((n * n * .30 + m * m * .22 + g * g * .20) * vec3(1.12, .92, .72) + k * k * .11 * vec3(.8, 1, 1.25)) * (1. + .9 * flash);
      c *= 1. + .35 * flash; c = mix(c, .75 + (1. - exp(-(c - .75) * 2.2)) * .25, step(.75, c));
      c *= 1. - .42 * pow(min(r2, 1.4), 1.2); c *= 1. - dim * (sm(.36, .02, uv.y) * .82 + sm(.84, 1., uv.y) * .72);
      c = pow(clamp(c, 0., 1.), vec3(1. / 2.2)); float v = hash(gl_FragCoord.xy + seed * 7.13) + hash(gl_FragCoord.yx + seed * 3.7 + 19.) - 1.;
      c += v * .022 * s.a; o = vec4(clamp(c, 0., 1.) * fade, s.a) * mix(1., 1., fade); o.a = mix(1., s.a, fade);
    }`;

  const ATTRIBUTES = ['pos', 'along', 'kind', 'corner'], programs = {};
  function start(key, vertex, fragment) {
    const p = gl.createProgram(), parts = [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].map(([type, text]) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s); return s; });
    ATTRIBUTES.forEach((n, i) => gl.bindAttribLocation(p, i, n)); gl.linkProgram(p); const at = {};
    programs[key] = { p, parts, at: n => n in at ? at[n] : at[n] = gl.getUniformLocation(p, n) };
  }
  start('relief', SHEET, RELIEF); start('main', SHEET, MAIN); start('lash', ...LASH); start('bead', ...BEAD); start('blur', SHEET, BLUR); start('last', SHEET, LAST);

  /* ---------- pictures ---------- */
  function texture(filter = gl.LINEAR, wrap = gl.CLAMP_TO_EDGE) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter === gl.NEAREST ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t;
  }
  const MIP = gl.LINEAR_MIPMAP_LINEAR, tex = { waves: texture(gl.NEAREST), ground: texture(), ripple: texture(), iris: texture(MIP, gl.REPEAT), relief: texture(MIP, gl.REPEAT), white: texture(MIP, gl.REPEAT), word: texture(MIP), film: texture(MIP) };
  const fill = (t, source, srgb) => { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source); gl.generateMipmap(gl.TEXTURE_2D); };
  const sheetOf = (w, h, paint) => { const c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d')); return c; };
  let pictured = false, lettered = false, failed = false, linked = false, lost = false;
  const img = new Image();
  img.onload = () => { if (lost) return; [['iris', 0, 384, true], ['relief', 384, 192, false], ['white', 576, 192, true]].forEach(([k, y, h, srgb]) => fill(tex[k], sheetOf(1536, h, pen => pen.drawImage(img, 0, y, 1536, h, 0, 0, 1536, h)), srgb)); pictured = true; };
  img.onerror = () => { failed = true; }; img.src = picture;
  function writeWord() {
    if (lost) return;
    fill(tex.word, sheetOf(1024, 320, pen => {
      pen.font = '800 100px Syne, sans-serif'; const wide = pen.measureText(name).width, size = 100 * 960 / wide; pen.font = `800 ${size}px Syne, sans-serif`; pen.fillStyle = '#fff'; pen.textAlign = 'center';
      const m = pen.measureText(name); pen.fillText(name, 512, 160 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
    }));
    lettered = true;
  }
  document.fonts.load('800 100px Syne', name).then(writeWord, writeWord);
  const small = document.createElement('canvas'), smallPen = small.getContext('2d', { alpha: false }); small.width = 640; small.height = 360; fill(tex.film, small, true);
  let seen = -1;
  function takeFilm() {
    if (video.readyState < 2 || video.currentTime === seen) return;
    seen = video.currentTime; smallPen.drawImage(video, 0, 0, video.videoWidth, video.videoHeight * share, 0, 0, 640, 360); fill(tex.film, small, true);
  }

  const buffers = {}; ['sheet', 'lash', 'lashOrder', 'bead'].forEach(k => { buffers[k] = gl.createBuffer(); });
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers.sheet); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const frames = {};
  function target(key, w, h, list, format = gl.RGBA8, type = gl.UNSIGNED_BYTE) {
    const f = frames[key] ??= { fb: gl.createFramebuffer() }; f.w = w; f.h = h; gl.bindFramebuffer(gl.FRAMEBUFFER, f.fb); gl.activeTexture(gl.TEXTURE0);
    list.forEach((t, i) => { gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, format, w, h, 0, gl.RGBA, type, null); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0); });
    gl.drawBuffers(list.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  }
  ['shot', 'nearA', 'near', 'midA', 'mid', 'wideA', 'wide', 'streak'].forEach(k => { tex[k] = texture(); });
  if (!target('relief', 512, 384, [tex.ground, tex.ripple], gl.RGBA16F, gl.HALF_FLOAT)) return null;

  /* ---------- the metal: a sheet of liquid with real waves ---------- */
  const NX = 256, NY = 192, DX = .05, STEP = 1 / 150, high = new Float32Array(NX * NY), fast = new Float32Array(NX * NY), calm = new Float32Array(NX * NY), big = new Float32Array(NX * NY), ring = new Float32Array(NX * NY);
  for (let j = 0, i = 0; j < NY; j++) for (let k = 0; k < NX; k++, i++) {
    const x = (k + .5) * DX - 6.4, y = (j + .5) * DX - 4.8, r = hypot(x, y), edge = clamp(min(6.4 - Math.abs(x), 4.8 - Math.abs(y)) / 1.1);
    calm[i] = exp(-STEP * (.95 + 9 * (1 - edge) ** 2)); big[i] = exp(-((r / 1.25) ** 2)); ring[i] = exp(-(((r - 1.35) / .22) ** 2));
  }
  gl.bindTexture(gl.TEXTURE_2D, tex.waves); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, NX, NY, 0, gl.RED, gl.FLOAT, high);
  function push(x, y, r, much) {                     // a soft shove at one spot
    const cx = (x + 6.4) / DX - .5, cy = (y + 4.8) / DX - .5, n = r / DX * 2.4;
    for (let j = max(1, Math.ceil(cy - n)); j <= min(NY - 2, cy + n); j++) for (let k = max(1, Math.ceil(cx - n)); k <= min(NX - 2, cx + n); k++) fast[j * NX + k] += much * exp(-((k - cx) ** 2 + (j - cy) ** 2) * DX * DX / (r * r));
  }
  function flow() {
    const g = 4.4 * 4.4 / DX / DX * STEP;
    for (let j = 1; j < NY - 1; j++) for (let i = j * NX + 1, end = i + NX - 2; i < end; i++) fast[i] = (fast[i] + (high[i - 1] + high[i + 1] + high[i - NX] + high[i + NX] - 4 * high[i]) * g) * calm[i];
    for (let i = NX; i < NX * NY - NX; i++) high[i] += fast[i] * STEP;
  }

  /* ---------- lashes ---------- */
  let dice = 7; const roll = () => { dice = dice + 0x6D2B79F5 | 0; let t = Math.imul(dice ^ dice >>> 15, 1 | dice); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }, bell = s => (roll() + roll() + roll() - 1.5) * 2 * s;
  const UP = 118, LOW = 64, JOINTS = 12, hairs = [];
  for (let i = 0; i < UP; i++) { const q = (i + .5) / UP; hairs.push({ s: .040 + .42 * q + bell(.0013), long: (.44 + .22 * sin(PI * min(1, (1 - q) * 1.2))) * (.68 + .4 * roll()), thick: .0082 * (.7 + .45 * roll()), side: sin(i * 1.7) * .17 + bell(.07), up: 1 }); }
  for (let i = 0; i < LOW; i++) { const q = (i + .5) / LOW; hairs.push({ s: .545 + .41 * q + bell(.002), long: .20 * (.55 + .55 * roll()), thick: .0042, side: bell(.17), up: -1 }); }
  hairs.forEach(h => { const a = h.s * 2 * PI; h.x = 1.02 * cos(a); h.e = clamp(1 - (h.x / 1.02) ** 2); });
  const hairData = new Float32Array(hairs.length * JOINTS * 2 * 9), order = new Uint16Array(hairs.length * (JOINTS - 1) * 6);
  for (let i = 0, k = 0; i < hairs.length; i++) for (let j = 0; j < JOINTS - 1; j++) { const a = (i * JOINTS + j) * 2; order.set([a, a + 1, a + 2, a + 2, a + 1, a + 3], k); k += 6; }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers.lashOrder); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, order, gl.STATIC_DRAW);
  const margin = (x, e, upper) => {                 // the same curve as edges() above
    const o = S.open, lo = (-.335 + S.low) * e ** .8 + .045 * x * e, hi = (-.335 + o * .955) * e ** (.8 - .08 * min(1, o * 2)) + (.045 + .02 * min(1, o)) * x * e;
    return ((upper ? max(hi, lo + .0008) : lo) + .07 * x) * S.curved;
  };
  function comb() {
    const { rise: b, lag } = S, grow = smooth(.75, 1, b), k = min(1, lag * 1.75), swing = clamp((S.open - lag) * 1.3, -.7, .7); let n = 0;
    for (const h of hairs) {
      const x = h.x, y = margin(x, h.e, h.up > 0), u = h.up, fan = x * .85 + h.side + .03 * sin(S.t * 2.1 + h.s * 40);
      let px = x, py = y, pz = sqrt(max(1.1881 - x * x - y * y, .05)) - .035 + .07 * (1 - min(1, S.open * 2)) * exp(-((hypot(x, y) / .62) ** 4)) - (1 - b) * 1.5;
      const up = u > 0 ? .95 * (-.60 + 1.60 * k) - swing : .8 + 1.5 * S.low, out = u > 0 ? .10 + .55 * (1 - k) : .10, l1 = hypot(fan * .35, .10, 1), l2 = hypot(fan * 1.1, up, out) || 1;
      const ax = fan * .35 / l1, ay = -.10 * u / l1, az = 1 / l1, bx = fan * 1.1 / l2 - ax, by = u * up / l2 - ay, bz = out / l2 - az, step = h.long * grow / (JOINTS - 1);
      for (let i = 0; i < JOINTS; i++) {
        const q = i / (JOINTS - 1), m = min(1, q * 1.25); let dx = ax + bx * m, dy = ay + by * m, dz = az + bz * m; const l = hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
        const r = h.thick * (1 - q ** 1.6) * max(.02, grow) + .0004;
        for (const side of [-1, 1]) { hairData[n++] = px; hairData[n++] = py; hairData[n++] = pz; hairData[n++] = dx; hairData[n++] = dy; hairData[n++] = dz; hairData[n++] = side; hairData[n++] = r; hairData[n++] = q; }
        px += dx * step; py += dy * step; pz += dz * step;
      }
    }
  }

  /* ---------- drops of metal in the air ---------- */
  let beads = []; const beadData = new Float32Array(40 * 6 * 6), G = 26;
  function splash(x, y, count, force) { for (let i = 0; i < count && beads.length < 39; i++) { const a = rand(0, 2 * PI), s = rand(1.1, 2.6) * force; beads.push({ x, y, z: .32, vx: cos(a) * s, vy: sin(a) * s, vz: rand(5.5, 9.5) * force, r: rand(.028, .062) }); } }
  function flyBeads(dt) {
    beads = beads.filter(b => {
      b.vz -= G * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      if (b.z > .3 || b.vz > 0) return true;
      if (b.main) { push(b.x, b.y, .26, -6); splash(b.x, b.y, 12, 1); S.hitAt = S.t; } else push(b.x, b.y, .13, -b.r * 30);
      return false;
    });
  }

  /* ---------- how it lives ---------- */
  const RISE = .95, OPEN = 2.3;                      // seconds after it appears
  const S = { t: 0, rise: 0, open: 0, vOpen: 0, low: 0, shut: 0, gx: 0, gy: 0, pupil: .33, vPupil: 0, light: .1, sign: 0, lag: 0, curved: 0, grown: 0, inside: 0, dive: 0, flash: 0, hitAt: -9, cam: [0, 0, 15.6], roll: 0, zoom: 100, lens: [.18, .1], X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1], awakeAt: 0 };
  const DIVE = 1.14;                                 // seconds from the click's first jolt to the page
  let mood = 'online', clicked = 0, leaving = -1, blinks = [], nextBlink = 0, jump = null, jumpAt = 0, target2 = [0, 0], dwell = 0, saw = 0, dropped = false, wasX = 0, wasY = 0, wasOpen = 0, wasG = 0, wasRise = 0, spill = 0, W = 1, H = 1, scale = 1, drops = 0, wet = 0, peeking = 0, visits = 0, late = false;
  const lidShape = (x, slow) => x < 0 ? 0 : x < .075 ? jerk(x / .075) : x < .10 ? 1 : exp(-(((x - .10) / (.085 * slow)) ** 1.35));
  const blink = (how = 1, slow = 1, wait = 0) => blinks.push({ at: S.t + wait, how, slow });
  const awake = () => mood !== 'offline' || leaving >= 0;
  function wake() { if (!S.awakeAt) { S.awakeAt = S.t; S.flash = 1; nextBlink = S.t + rand(1.4, 2.6); if (visits && leaving < 0) { blink(1, 1, .46); blink(.9, 1, .72); } } }      // blinks twice: is that really you?

  /** Where a spot on the screen is on the surface of the metal. */
  function touch(x, y) {
    const a = (x / W * 2 - 1) * S.lens[0], b = (1 - y / H * 2) * S.lens[1], d = [0, 1, 2].map(i => S.X[i] * a + S.Y[i] * b - S.Z[i]), t = (.45 - S.cam[2]) / d[2];
    return [S.cam[0] + d[0] * t, S.cam[1] + d[1] * t];
  }
  function live(dt, now, pointer, sway) {
    const { t } = S, [px, py] = touch(pointer.x, pointer.y), here = pointer.x > -1e3, fresh = here && now - pointer.at < 2600, near = here ? hypot(px / 1.5, py) : 9;
    if (!dropped && t > .02) { dropped = true; beads.push({ main: true, x: .42, y: .32, z: 13.6, vx: -.42 / .47, vy: -.32 / .47, vz: -22, r: .17 }); }
    S.rise = spring(t - RISE, .62, .62); S.curved = smooth(.42, .95, S.rise); S.grown = clamp(S.rise, 0, 1.08);
    if (awake() && t > OPEN && !S.awakeAt) wake();
    if (!awake() && S.awakeAt && leaving < 0) S.awakeAt = 0;

    // lids
    const up = S.awakeAt > 0, since = up ? t - S.awakeAt : 0, stranger = !visits && up && since < 4.2 ? smooth(4.2, 3.2, since) : 0, friend = visits && since > .55 ? exp(-max(0, since - 1.7) / .9) * smooth(.55, .8, since) : 0;      // narrows at someone new, lights up at someone it knows
    const tired = leaving >= 0 ? .93 : ({ idle: .42, dnd: .57 }[mood] ?? .80) * (late ? .80 : 1) * (1 - .47 * stranger) + .13 * friend;
    peeking += ((!up && t > OPEN && near < 1 && fresh ? 1 : 0) - peeking) * (1 - exp(-dt * 5));
    let want = up ? tired + .62 * S.gy + .010 * wander(t, 6) : t > RISE + .9 ? .018 * max(0, wander(t * .7, 4)) + .13 * peeking : 0;
    if (up && mood === 'idle' && leaving < 0) want -= .10 * max(0, wander(t * .22, 9));             // nodding off
    if (!up && t > OPEN - .22 && awake()) want = .13;
    const w = 2 * PI * (up ? 2.5 : 3.4), z = up ? .52 : .6; S.vOpen += (w * w * (want - S.rawOpen || 0) - 2 * z * w * S.vOpen) * dt; S.rawOpen = max(-.04, (S.rawOpen || 0) + S.vOpen * dt);
    if (up && t > nextBlink && leaving < 0) { const slow = mood === 'idle' ? 2.6 : late ? 1.9 : 1; blink(1, slow); if (Math.random() < .18) blink(.9, slow, .30); nextBlink = t + rand(2.1, 5.6); }
    if (up && pointer.speed > 2.2 && near < 1.1 && t - drops > .9 && leaving < 0) { drops = t; blink(1, .8); }      // something flew past its face
    blinks = blinks.filter(b => t - b.at < 1.6); S.shut = blinks.reduce((m, b) => max(m, b.how * lidShape(t - b.at, b.slow)), 0);
    S.open = max(0, S.rawOpen * (1 - S.shut)); S.low = .055 * S.shut + (up ? .06 * max(-.6, S.gy) + (mood === 'dnd' && leaving < 0 ? .045 : 0) + .05 * stranger : 0);
    S.lag += (S.open - S.lag) * (1 - exp(-dt / .032));

    // where it looks: at whatever moves, otherwise around the room and back at the visitor, in jumps
    if (leaving >= 0) target2 = [0, 0];
    else if (!up) { if (t > dwell) { target2 = [rand(-.26, .26), rand(-.05, .05)]; dwell = t + (Math.random() < .6 ? rand(.12, .3) : rand(.8, 2.4)); } }                          // dreaming
    else if (stranger > .5) { target2 = since < .9 ? [0, 0] : since < 1.5 ? [-.05, -.22] : since < 2.1 ? [.05, .13] : [0, 0]; dwell = t + .2; }      // up and down, slowly
    else if (friend > .6) { target2 = [0, 0]; dwell = t + .3; }
    else if (fresh && since > .5) { target2 = [clamp(Math.atan(px / 5.2) * 1.15, -.52, .52), clamp(Math.atan(py / 6.2) * 1.15, -.26, .26)]; if (near < .34) target2 = [0, 0]; dwell = t + .7; }
    else if (t > dwell) { const r = Math.random(); target2 = since < 1 || r < .48 ? [0, 0] : r < .62 ? [0, -.20] : [rand(-.42, .42), rand(-.12, .14)]; dwell = t + rand(.7, 2.3); }
    if (jump && !jump.done) {
      const k = (t - jump.at) / jump.long, s = jerk(k) * (1 + .05 * exp(-max(0, t - jump.at - jump.long) / .05)); jump.x = jump.fx + (jump.tx - jump.fx) * s; jump.y = jump.fy + (jump.ty - jump.fy) * s;
      if (k > 2.4) jumpAt = t, jump = { ...jump, done: true, fx: jump.x, fy: jump.y, tx: jump.x, ty: jump.y };
    } else jump ??= { x: 0, y: 0, done: true };
    const off = hypot(target2[0] - jump.x, target2[1] - jump.y);
    if (jump.done) {
      if (off > .045 && t - jumpAt > .06) { jump = { at: t, long: .024 + .062 * off, fx: jump.x, fy: jump.y, tx: target2[0] * rand(.96, 1.02), ty: target2[1], x: jump.x, y: jump.y }; if (off > .5 && Math.random() < .4) blink(.8, 1, .01); }
      else { const k = 1 - exp(-dt * 9); jump.x += (target2[0] - jump.x) * k; jump.y += (target2[1] - jump.y) * k; }                      // following something slow
    }
    S.gx = jump.x + .006 * wander(t * 1.4, 1) - .035 * S.shut; S.gy = jump.y + .005 * wander(t * 1.4, 2) - .06 * S.shut;

    // pupil: wide in the dark, small in the light, a little wider for a visitor who comes close
    const wideTo = leaving >= 0 ? .365 : !up ? .33 : (.165 + .035 * smooth(1.2, .3, near) * (fresh ? 1 : 0) + .006 * wander(t * 2, 8) - .045 * stranger + .125 * friend + (visits ? .02 : 0)); S.vPupil += (((leaving >= 0 ? 190 : 38) * (wideTo - S.pupil)) - (leaving >= 0 ? 20 : 8.8) * S.vPupil) * dt; S.pupil = clamp(S.pupil + S.vPupil * dt, .10, .37);
    S.flash = max(0, S.flash - dt / .5 * S.flash * 3); S.light = .10 + .55 * smooth(RISE, RISE + .9, t) + (up ? .35 * smooth(0, .1, since) : 0) + .5 * S.flash;
    const tube = !up ? 0 : since < .06 ? 1.2 : since < .13 ? .1 : since < .18 ? .9 : since < .27 ? .05 : 1; S.sign += (tube - S.sign) * (up ? 1 : 1 - exp(-dt * 8));

    // the camera breathes, and leans with the cursor
    const back = 15.4 - .9 * smooth(0, 4, t) + (leaving >= 0 ? .55 * exp(-(((leaving - .16) / .15) ** 2)) : 0); let k = 0;
    if (leaving >= 0) { k = clamp((leaving - (clicked ? .18 : 0)) / DIVE); k = k ** 2.3; }
    S.rush = (k - S.dive) / dt; S.dive = k; S.inside = leaving >= 0 ? smooth(.0, .16, leaving) : 0;
    const zz = back * (1.42 / back) ** k, free = zz / 15 * (1 - k); wet = zz;
    S.cam = [(.42 * sin(.37 * t - 1.5) + .06 * wander(t * .6, 11) + sway.x * .95) * free, (.10 + .24 * sin(.29 * t + 2.2) + .05 * wander(t * .6, 13) - sway.y * .55) * free, zz];
    S.roll = (.021 * wander(t * .3, 15)) * (1 - k) + .23 * sin(PI * k) * k; S.zoom = 100 - 56 * smooth(.15, 1, k);

    // the metal answers every movement
    const dOpen = clamp(S.open - wasOpen, -.12, .12), dG = S.gx - wasG, dRise = S.rise - wasRise; wasOpen = S.open; wasG = S.gx; wasRise = S.rise;
    if (Math.abs(dRise) > 1e-5) for (let i = 0; i < fast.length; i++) fast[i] += big[i] * dRise * 5.5;
    if (Math.abs(dOpen) > 1e-4) for (let i = 0; i < fast.length; i++) fast[i] -= ring[i] * dOpen * 1.15;
    if (up && Math.abs(dG) > 1e-4) { push(1.45, 0, .35, dG * 1.9); push(-1.45, 0, .35, -dG * 1.9); }
    if (here && t > .5 && leaving < 0 && pointer.x !== saw) {
      const far = min(1.4, hypot(px - wasX, py - wasY)); if (far > .004 && far < 1.39) { const n = Math.ceil(far / .12); for (let i = 1; i <= n; i++) push(wasX + (px - wasX) * i / n, wasY + (py - wasY) * i / n, .20, -min(.55, far * 1.5 / n + .06)); spill += far; }
      if (pointer.speed > 3.2 && spill > 2.6 && near > 1.05) { spill = 0; splash(px, py, 3, .8); }      // flicked hard enough to throw drops
      wasX = px; wasY = py; saw = pointer.x;
    }
  }

  /* ---------- drawing ---------- */
  const LIGHTS = [[2.2, 15, .88, .93, 1], [1.6, 15, 1, .78, .52], [13, 2, 1, .95, .88], [20, 3, .82, .88, 1], [14, 18, 1, .84, .66], [14, 18, .80, .88, 1], [2, 26, 1, .97, .92]];
  const unit = v => { const l = hypot(...v) || 1; return v.map(x => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  function facing(at, to) { const Z = unit(at.map((v, i) => v - to[i])), X = unit(cross([0, 1, 0], Z)); return [X, cross(Z, X)]; }
  const tints = new Float32Array(LIGHTS.flatMap(l => l.slice(2))), pAt = new Float32Array(28), pX = new Float32Array(28), pY = new Float32Array(28); let sign, screen;
  function light() {
    const { t } = S, dim = .22 + .78 * smooth(RISE, RISE + 1, t), way = (t * .16 + .1) % 1;
    const spots = [[-12, 1 + 4 * sin(t * .7), 3 + 2 * sin(t * .5)], [11, 4 * sin(t * .6 + 2), 2 + 2 * sin(t * .45 + 1)], [6 * sin(t * .5 + .5), 11, 3], [0, -13, 5], [15, -2, 9], [-15, -4, 9], [-17 + 34 * way, 0, 12.5]];
    const power = [5, 8, 5, 1.8, .26, .13].map(p => p * dim).concat(.85 * sin(PI * way) * (.5 + .5 * dim));
    spots.forEach((at, i) => {
      let [X, Y] = facing(at, [0, 0, 0]);
      if (i === 6) [X, Y] = [X, Y].map(v => [v[0] * cos(.45) - v[1] * sin(.45), v[0] * sin(.45) + v[1] * cos(.45), v[2]]);
      pAt.set([...at, power[i]], i * 4); pX.set([...X, LIGHTS[i][0]], i * 4); pY.set([...Y, LIGHTS[i][1]], i * 4);
    });
    const a = [0, 1.7, 10.5], b = [0, -6.8, 11.5], [A, B] = facing(a, [0, 0, 1]), [C, D] = facing(b, [0, 0, 1]), gone = 1 - S.inside;
    sign = [[...a, 1.95 * S.sign * gone], [...A, 19], [...B, 5.94]]; screen = [[...b, (.25 + 1.35 * smooth(0, .3, S.awakeAt ? t - S.awakeAt : 0)) * smooth(.6, 2.2, t) * gone], [...C, 15], [...D, 8.44]];
    S.blind = 1.9 * (S.awakeAt ? 1 - .80 * smooth(0, .4, t - S.awakeAt) : 1) * (1 - S.dive);
  }
  let on = null;
  function use(key, textures = {}) {
    on = programs[key]; gl.useProgram(on.p);
    Object.entries(textures).forEach(([n, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(on.at(n), i); });
  }
  const set = values => { for (const [n, v] of Object.entries(values)) { const at = on.at(n); if (at === null) continue; typeof v === 'number' ? gl.uniform1f(at, v) : gl['uniform' + v.length + 'fv'](at, v); } };
  const into = key => { const f = key ? frames[key] : { fb: null, w: canvas.width, h: canvas.height }; gl.bindFramebuffer(gl.FRAMEBUFFER, f.fb); gl.viewport(0, 0, f.w, f.h); };
  const sheet = () => { gl.disable(gl.BLEND); gl.bindBuffer(gl.ARRAY_BUFFER, buffers.sheet); [1, 2, 3].forEach(i => gl.disableVertexAttribArray(i)); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  function furnish() {
    gl.uniform4fv(on.at('pAt'), pAt); gl.uniform4fv(on.at('pX'), pX); gl.uniform4fv(on.at('pY'), pY); gl.uniform3fv(on.at('pTint'), tints);
    set({ sAt: sign[0], sX: sign[1], sY: sign[2], vAt: screen[0], vX: screen[1], vY: screen[2], time: S.t, blind: S.blind });
  }
  function point() {                                 // the camera, from where it is and what it aims at
    const [x, y, z] = S.cam, Z = unit([x * .88, y * .88, z - .8]), X = unit(cross([sin(S.roll), cos(S.roll), 0], Z)); S.Z = Z; S.X = X; S.Y = cross(Z, X);
    const v = max(.10125, .100 / (W / H)) * 100 / S.zoom; S.lens = [v * W / H, v];
  }
  function paint() {
    point(); light(); takeFilm();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex.waves); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NX, NY, gl.RED, gl.FLOAT, high);
    into('relief'); use('relief', { waves: tex.waves }); set({ time: S.t, grown: S.grown, rise: S.rise }); sheet();

    const view = { cam: S.cam, camX: S.X, camY: S.Y, camZ: S.Z, lens: S.lens }, a = -S.gy, b = S.gx, sa = sin(a), ca = cos(a), sb = sin(b), cb = cos(b);
    into('shot'); use('main', { ground: tex.ground, ripple: tex.ripple, iris: tex.iris, relief: tex.relief, white: tex.white, word: tex.word, film: tex.film }); furnish();
    set({ ...view, lid: [S.open, S.low, S.curved, S.rise], gaze: [S.gx, S.gy], shut: S.shut, pupil: S.pupil, inside: S.inside, light: S.light, red: late ? 1 : 0, grain: 2 / frames.shot.h });
    gl.uniformMatrix3fv(on.at('turn'), false, [cb, 0, -sb, sb * sa, ca, cb * sa, sb * ca, -sa, cb * ca]); sheet();

    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (beads.length) {
      let n = 0; for (const d of beads) for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { beadData.set([d.x, d.y, d.z, d.r, x, y], n); n += 6; }
      use('bead', { word: tex.word, film: tex.film }); furnish(); set(view); gl.bindBuffer(gl.ARRAY_BUFFER, buffers.bead); gl.bufferData(gl.ARRAY_BUFFER, beadData.subarray(0, n), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 24, 0); gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 24, 16); [1, 2].forEach(i => gl.disableVertexAttribArray(i)); gl.drawArrays(gl.TRIANGLES, 0, n / 6);
    }
    if (S.rise > .75) {
      comb(); use('lash'); set({ ...view, size: [frames.shot.w, frames.shot.h], light: S.light }); gl.bindBuffer(gl.ARRAY_BUFFER, buffers.lash); gl.bufferData(gl.ARRAY_BUFFER, hairData, gl.DYNAMIC_DRAW); gl.disableVertexAttribArray(3);
      [0, 1, 2].forEach(i => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 36, i * 12); }); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers.lashOrder); gl.drawElements(gl.TRIANGLES, order.length, gl.UNSIGNED_SHORT, 0);
    }

    const soften = (from, to, x, y, width, first = 0) => { into(to); use('blur', { source: tex[from] }); set({ by: [x, y], width }); gl.uniform1i(on.at('first'), first); sheet(); }, q = k => frames[k];
    soften('shot', 'nearA', 1 / q('near').w, 0, 2.5, 1); soften('nearA', 'near', 0, 1 / q('near').h, 2.5); soften('near', 'midA', 1 / q('mid').w, 0, 2.2); soften('midA', 'mid', 0, 1 / q('mid').h, 2.2);
    soften('mid', 'wideA', 1 / q('wide').w, 0, 3.4); soften('wideA', 'wide', 0, 1 / q('wide').h, 3.4); soften('near', 'streak', 1.6 / q('streak').w, 0, 4.6);
    into(null); use('last', { shot: tex.shot, near: tex.near, mid: tex.mid, wide: tex.wide, streak: tex.streak });
    const hit = exp(-max(0, S.t - S.hitAt) / .10) * (S.hitAt > 0);
    set({ texel: [1 / frames.shot.w, 1 / frames.shot.h], middle: [.5, .5], flash: min(1, S.flash + .5 * hit), rush: clamp((S.rush || 0) * .022, 0, .14), fade: smooth(-.05, .5, S.t), seed: S.t * 61 % 97, aspect: W / H, dim: 1 - S.inside }); sheet();
  }

  /* ---------- the rush of falling in, and the landing ---------- */
  function hear(loud) {
    try {
      const a = new AudioContext(), at = a.currentTime + .02, end = at + .18 + DIVE, out = a.createGain(); out.gain.value = loud * .55; out.connect(a.destination);
      const air = a.createBuffer(1, a.sampleRate * 2, a.sampleRate), d = air.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const wind = a.createBufferSource(), band = a.createBiquadFilter(), g = a.createGain(); wind.buffer = air; band.type = 'bandpass'; band.Q.value = .8;
      band.frequency.setValueAtTime(110, at); band.frequency.exponentialRampToValueAtTime(3600, end); g.gain.setValueAtTime(.0001, at); g.gain.exponentialRampToValueAtTime(.5, end - .05); g.gain.exponentialRampToValueAtTime(.0001, end + .03); wind.connect(band).connect(g).connect(out); wind.start(at); wind.stop(end + .1);
      const boom = a.createOscillator(), b = a.createGain(); boom.frequency.setValueAtTime(130, end); boom.frequency.exponentialRampToValueAtTime(34, end + .16); b.gain.setValueAtTime(.0001, end - .001); b.gain.exponentialRampToValueAtTime(.95, end + .006); b.gain.exponentialRampToValueAtTime(.0001, end + .95); boom.connect(b).connect(out); boom.start(end); boom.stop(end + 1);
      boom.onended = () => a.close();
    } catch { /* no sound here */ }
  }

  /* ---------- outside ---------- */
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; });
  function check() {                                  // shaders are built in the background; look only when they are done
    if (linked || failed || lost) return linked;
    if (parallel && !Object.values(programs).every(p => gl.getProgramParameter(p.p, parallel.COMPLETION_STATUS_KHR))) return false;
    for (const [key, { p, parts }] of Object.entries(programs)) if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { failed = true; console.warn('Eye off:', key, gl.getProgramInfoLog(p), ...parts.map(s => gl.getShaderInfoLog(s))); return false; }
    return linked = true;
  }
  let owed = 0;
  return {
    state: S, paint,
    get failed() { return failed || lost; },
    get ready() { return check() && pictured && lettered && !lost; },
    get opened() { return S.awakeAt > 0 && S.t - S.awakeAt > .3 || S.t > OPEN + .4; },
    get leaving() { return leaving >= 0; },
    /** The owner's Discord status. Offline: it sleeps. */
    set mood(m) { mood = m; },
    get mood() { return mood; },
    /** How often this visitor was here before, and whether it is the middle of their night. */
    remember(n, night) { visits = n; late = night; },
    resize(w, h, s) {
      const cw = Math.round(w * s), ch = Math.round(h * s); W = w; H = h; if (lost || canvas.width === cw && canvas.height === ch && frames.shot) return;
      scale = s; canvas.width = cw; canvas.height = ch; const part = n => [max(2, Math.round(cw / n)), max(2, Math.round(ch / n))];
      target('shot', cw, ch, [tex.shot]); for (const [k, n] of [['near', 4], ['mid', 16], ['wide', 32]]) { target(k + 'A', ...part(n), [tex[k + 'A']]); target(k, ...part(n), [tex[k]]); } target('streak', max(2, Math.round(cw / 32)), max(2, Math.round(ch / 4)), [tex.streak]);
    },
    /** One frame. pointer: x, y, speed, at. sway: -1 to 1, how far the cursor is from the middle. */
    frame(now, dt, pointer, sway) {
      dt = min(dt, 50) / 1000; S.t += dt; if (leaving >= 0) leaving += dt;
      if (lost || !linked) return;
      owed = min(owed + dt, .05); live(dt, now, pointer, sway); flyBeads(dt); while (owed > STEP) { flow(); owed -= STEP; }
      paint();
    },
    /** Through the pupil. Returns how long it takes, in milliseconds. */
    enter(loud = 0) { const asleep = !S.awakeAt; if (loud) hear(loud); leaving = 0; clicked = 1; if (asleep) wake(); S.flash = max(S.flash, .35); return (.18 + DIVE) * 1000; },
    /** While falling in: where the hole is on screen and how large (its radius in pixels), and whether we are through. */
    get hole() {
      const front = [sin(S.gx), sin(S.gy), .86].map((v, i) => (i < 2 ? v * .86 : v) - S.cam[i]), dot = v => v[0] * front[0] + v[1] * front[1] + v[2] * front[2], deep = -dot(S.Z);
      return { x: W / 2 * (1 + dot(S.X) / deep / S.lens[0]), y: H / 2 * (1 - dot(S.Y) / deep / S.lens[1]), r: S.pupil * 1.14 / max(.05, deep) / S.lens[1] * H / 2, through: leaving >= .18 + DIVE, k: S.dive };
    },
    get scale() { return scale; },
    /** Gives the graphics memory back. */
    free() { if (!lost) gl.getExtension('WEBGL_lose_context')?.loseContext(); lost = true; canvas.width = canvas.height = 1; },
  };
};
