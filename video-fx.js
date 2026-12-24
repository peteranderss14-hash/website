/* Draws the background video through WebGL so it can ripple like water and glitch on the bass.
   The lower third of the video file is a cutout of the people in the picture above it; scene.js uses it
   to stand the name behind them. The same cutout lets it turn those people into chrome, and move the camera
   around them while the picture is frozen, keep copies of them from earlier beats, run one side of the screen
   behind the other, and light them with a torch. world.js builds its 3D scenes from the picture drawn here.
   createVideoFX returns null when WebGL2 isn't available; the plain <video> underneath then shows instead. */
window.createVideoFX = (canvas, video, options) => {
  'use strict';
  const share = options?.share ?? 1, stacked = share < 1;      // share: how much of the file's height is picture; the rest is the cutout
  const gl = canvas.getContext('webgl2', { alpha: stacked, antialias: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) return null;

  const VERTEX = `#version 300 es
    out vec2 uv;
    void main() { uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2. - 1., 0, 1); }`;

  // A height field: each cell swings towards its neighbours' average, so every drop spreads as a ring.
  const WATER = `#version 300 es
    precision highp float;
    in vec2 uv; out vec4 o;
    uniform sampler2D prev; uniform vec2 texel; uniform float aspect;
    uniform vec4 drops[16]; uniform int count;             // x, y, radius, force
    void main() {
      vec2 c = texture(prev, uv).rg;
      float around = texture(prev, uv + vec2(texel.x, 0)).r + texture(prev, uv - vec2(texel.x, 0)).r
                   + texture(prev, uv + vec2(0, texel.y)).r + texture(prev, uv - vec2(0, texel.y)).r;
      float h = mix(around * .5 - c.g, around * .25, .025) * .986;
      for (int i = 0; i < count; i++) {
        vec2 d = (uv - drops[i].xy) * vec2(aspect, 1);
        h += drops[i].w * exp(-dot(d, d) / (drops[i].z * drops[i].z));
      }
      o = vec4(clamp(h, -1.5, 1.5), c.r, 0, 1);
    }`;

  const PICTURE = `#version 300 es
    precision highp float;
    in vec2 uv; out vec4 o;
    uniform sampler2D film, water, fine, wide, plate;
    uniform vec2 cover, drift, texel, swing;
    uniform float zoom, glitch, seed, wet, boost, share, only, chrome, frozen, time, aspect, mark, dark;
    uniform vec3 torch;                                      // where it points on screen, and how bright it is
    uniform highp sampler2DArray past, stills;               // the last couple of seconds of video, and frames kept from earlier beats
    uniform vec4 bend, clones[10];                           // bend: centre, strength in frames, newest layer. clones: shift, size, strength, layer
    uniform int copies;
    float late = 0.;                                         // how many frames ago this pixel is
    ${window.DROPS ? DROPS.METAL : 'vec3 metal(vec3 n, vec2 at, float aspect, sampler2D room, float share, out vec3 film) { film = vec3(0); return film; }'}
    float rnd(float n) { return fract(sin(n * 127.1 + seed * 311.7) * 43758.5453); }
    vec2 fold(vec2 q) { return 1. - abs(1. - mod(q, 2.)); }
    vec3 tape(vec2 p) {
      if (late < .02) return texture(film, p).rgb;
      float n = float(textureSize(past, 0).z), at = bend.w - late, a = floor(at);
      float k = at - a; k = k * k * (3. - 2. * k);          // four frames run together, so fast moves smear instead of doubling
      vec3 then = (texture(past, vec3(p, mod(a - 1. + n, n))).rgb * (1. - k) + texture(past, vec3(p, mod(a + n, n))).rgb * (2. - k) + texture(past, vec3(p, mod(a + 1. + n, n))).rgb * (1. + k)
                 + (late > 2. ? texture(past, vec3(p, mod(a + 2. + n, n))).rgb : texture(film, p).rgb) * k) * .25;
      return late > 1. ? then : mix(texture(film, p).rgb, then, late);
    }
    vec3 look(vec2 q) { q = fold(q); return tape(vec2(q.x, 1. - share + share * clamp(q.y, .0012, .9988))); }
    float person(vec2 q) { q = fold(q); return smoothstep(.1, .9, tape(vec2(q.x, (1. - share) * clamp(q.y, .003, .997))).g); }
    float bright(vec4 c) { return dot(c.rgb, vec3(.2126, .7152, .0722)); }
    /** The room as it would look without anyone in it: borrowed from around them, from ever further away until something is found. */
    vec3 empty(vec2 q) {
      q = fold(q); vec4 sum = vec4(0);
      for (int i = 0; i < 8; i++) sum += textureLod(plate, q, float(i)) * (1. - min(sum.a, 1.));
      return sum.rgb / max(sum.a, .001);
    }
    /** The person as poured metal: rounded by the outline, shaped by the light and dark of the picture itself. */
    vec3 poured(vec2 q) {
      vec2 e = 1. / vec2(textureSize(fine, 0)), x = vec2(e.x, 0), y = vec2(0, e.y);
      vec4 fx = texture(fine, q + x) - texture(fine, q - x), fy = texture(fine, q + y) - texture(fine, q - y);
      vec4 wx = texture(wide, q + x * 3.) - texture(wide, q - x * 3.), wy = texture(wide, q + y * 3.) - texture(wide, q - y * 3.);
      vec2 slope = vec2(bright(fx), bright(fy)) * 4.6 + vec2(bright(wx), bright(wy)) * 5.5 + vec2(wx.a, wy.a) * 2.6;
      float in_ = texture(wide, q).a;
      slope += vec2(sin(q.y * 34. + time * 2.6 + in_ * 5.), cos(q.x * 41. - time * 2.1 + in_ * 4.)) * .07;      // it is still moving
      vec3 n = normalize(vec3(-slope * 1.5, 1.)), film_, c = metal(n, uv * 2. - 1., aspect, wide, 0., film_);
      float rim = 1. - smoothstep(.45, .98, in_);
      return c * 1.05 + rim * vec3(.20, .22, .26);
    }
    vec3 scene(vec2 q) {
      vec2 near = q + swing * .58; float who = person(near);
      vec3 c;
      if (frozen > .001) {                                  // the room and the people slide past each other
        vec2 far = q - swing * .42;
        c = mix(look(far), empty(far), smoothstep(.015, .16, texture(fine, fold(far)).a));
        c = mix(c, vec3(dot(c, vec3(.2126, .7152, .0722))) * vec3(.80, .92, 1.12), .55 * frozen) * (1. - .34 * frozen);
        c = mix(c, look(near), who);
      } else c = look(q);
      if (copies > 0) {                                      // earlier selves, oldest furthest back
        c *= 1. - .35 * clones[copies - 1].z;
        for (int i = 0; i < copies; i++) {
          vec4 k = clones[i]; vec2 at = (q - vec2(.5 + k.x, .06)) / k.y + vec2(.5, .06);
          if (at.x < .004 || at.x > .996 || at.y > .996 || at.y < .004) continue;
          float m = smoothstep(.12, .85, texture(stills, vec3(at.x, (1. - share) * clamp(at.y, .003, .997), k.w)).g) * k.z;
          m *= smoothstep(.004, .07, at.x) * smoothstep(.996, .93, at.x);      // someone cut off by the edge of the frame fades out there
          if (m < .01) continue;
          float edge = m - smoothstep(.12, .85, texture(stills, vec3(at.x + (k.x > 0. ? -.006 : .006), (1. - share) * clamp(at.y + .004, .003, .997), k.w)).g) * k.z;
          vec3 body = texture(stills, vec3(at.x, 1. - share + share * at.y, k.w)).rgb; float age = float(copies - i) / 10.;
          body = mix(body, vec3(bright(vec4(body, 1.))) * mix(vec3(1.25, .92, .62), vec3(.55, .80, 1.35), age), .30 + .45 * age) * (1.12 - .5 * age);
          c = mix(c, body, m) + max(edge, 0.) * vec3(1., .93, .84) * .22;
        }
        c = mix(c, look(q), who);
      }
      if (chrome > 0. && who > .01) {
        float line = chrome * 1.4 - .2 - near.y - .035 * sin(near.x * 38. + time * 3.) - .02 * sin(near.x * 91.);      // pours upwards
        float done = smoothstep(-.012, .012, line);
        if (done > 0.) c = mix(c, poured(fold(near)), done * who);
        c += (exp(-line * line * 5200.) * 1.5 + exp(-line * line * 260.) * .28) * who * vec3(1., .92, .80) * step(chrome, .999);
      }
      return c;
    }
    /** A torch held just in front of the picture: people are rounded by their outline and cast a shadow on the room behind them. */
    vec3 torchlight(vec3 c, vec2 q, vec2 toTexture) {
      vec2 e = 1.6 / vec2(textureSize(wide, 0)), to = (torch.xy - uv) * vec2(aspect, 1); q = fold(q);
      vec4 fx = texture(fine, q + vec2(e.x, 0)) - texture(fine, q - vec2(e.x, 0)), fy = texture(fine, q + vec2(0, e.y)) - texture(fine, q - vec2(0, e.y));
      vec4 wx = texture(wide, q + vec2(e.x * 3., 0)) - texture(wide, q - vec2(e.x * 3., 0)), wy = texture(wide, q + vec2(0, e.y * 3.)) - texture(wide, q - vec2(0, e.y * 3.));
      float who = person(q), far = length(to), size = aspect < 1. ? .26 : .34;
      vec3 n = normalize(vec3(-(vec2(bright(fx), bright(fy)) * 2.2 + vec2(bright(wx), bright(wy)) * 2.6 + vec2(wx.a, wy.a) * 3.2 * who), 1.));
      vec3 l = normalize(vec3(to, .20 + .16 * (1. - who)));
      float shade = 0.;                                      // the room behind a person, seen from the torch
      for (int i = 1; i <= 10; i++) shade = max(shade, texture(wide, fold(q + (torch.xy - uv) * toTexture * float(i) * .022)).a * (1.15 - float(i) * .07));
      float beam = smoothstep(size, size * .35, far) + .30 * smoothstep(size * 1.03, size * .92, far) * smoothstep(size * .70, size * .95, far) + .16 * exp(-far * far * 7.);
      float hit = max(dot(n, l), 0.), gloss = pow(max(dot(reflect(-l, n), vec3(0, 0, 1)), 0.), 18.) * who;
      float lit = beam * (.30 + 1.5 * hit * hit) * (1. - .86 * (1. - who) * smoothstep(.25, .9, shade));
      vec3 lift = c * 1.35 + pow(max(c, 0.), vec3(.6)) * .15, seen = lift * lit * torch.z * vec3(1.06, 1., .90) + gloss * beam * torch.z * .14;
      return 1. - exp(-seen * 1.25) + c * .012 + beam * torch.z * .012;      // bright walls glow instead of burning out
    }
    void main() {
      vec2 p = uv, slope = vec2(0);
      if (bend.y < -1.) late = bend.z;                        // everything runs late: the tape played backwards
      else if (bend.z > .01) { vec2 d = (uv - bend.xy) * vec2(aspect, .55); late = bend.z * smoothstep(.02, max(.75, aspect * .62), length(d)); }
      if (wet > .5) slope = vec2(
        texture(water, uv + vec2(texel.x, 0)).r - texture(water, uv - vec2(texel.x, 0)).r,
        texture(water, uv + vec2(0, texel.y)).r - texture(water, uv - vec2(0, texel.y)).r);
      slope = clamp(slope, -.6, .6);

      float band = floor(p.y * mix(9., 34., rnd(1.)));      // torn strips, a new pattern every few frames
      p.x += step(1. - glitch * .5, rnd(band + 2.)) * (rnd(band + 9.) - .5) * .2 * glitch;

      vec2 q = (p - .5) / zoom * cover + .5 + drift + slope * .13;
      vec2 split = vec2(glitch * .011, 0) + slope * .028;
      if (only > .5) { o = vec4(0, 0, 0, person(q + swing * .58)); return; }
      vec3 c = dot(split, split) < 1e-8 ? scene(q) : vec3(scene(q + split).r, scene(q).g, scene(q - split).b);

      c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, .86);
      c = ((c - .5) * 1.05 + .5) * mix(.76, 1., boost);
      if (dark > .001) c = mix(c, torchlight(c, q, cover / zoom), dark);
      float shine = max(0., dot(slope, vec2(.55, .83))) * (1. - dark);
      o = vec4(c + shine * shine * 2.2 + shine * .12, mark > .5 ? person(q) : 1.);
    }`;

  // Small copies of the frame with the cutout as their alpha: sharp-ish, blurred, and one with the people taken out.
  const SMALL = `#version 300 es
    precision highp float; in vec2 uv; out vec4 o; uniform sampler2D film; uniform float share; uniform vec2 by;
    void main() {
      o = vec4(0);
      for (int i = 0; i < 4; i++) {
        vec2 q = clamp(uv + (vec2(i & 1, i >> 1) - .5) * by, .001, .999);
        o += vec4(texture(film, vec2(q.x, 1. - share + share * q.y)).rgb, smoothstep(.1, .9, texture(film, vec2(q.x, (1. - share) * clamp(q.y, .003, .997))).g)) * .25;
      }
    }`;
  const SOFTEN = `#version 300 es
    precision highp float; in vec2 uv; out vec4 o; uniform sampler2D source; uniform vec2 by;
    void main() { o = vec4(0); float w = 0.; for (int i = -6; i <= 6; i++) { float k = exp(-float(i * i) / 14.); o += texture(source, uv + by * float(i)) * k; w += k; } o /= w; }`;
  const PLATE = `#version 300 es
    precision highp float; in vec2 uv; out vec4 o; uniform sampler2D source, fine;
    void main() { float k = 1. - smoothstep(.01, .12, max(texture(fine, uv).a, texture(source, uv).a)); o = vec4(texture(source, uv).rgb * k, k); }`;

  function build(fragment) {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source.trim()); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    const at = {};
    return { program, at: name => at[name] ??= gl.getUniformLocation(program, name) };
  }

  let picture, waves;
  try { picture = build(PICTURE); waves = build(WATER); } catch (err) { console.warn('Video effects off:', err.message); return null; }

  const canFloat = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));

  /* ---------- the small copies: only made while something needs them ---------- */
  const SW = 480, SH = 270;
  let small = null, smallStamp = -1, plateStamp = -1;
  function prepare() {
    if (small) return small;
    try {
      const [shrink, soften, clean] = [SMALL, SOFTEN, PLATE].map(build);
      const [raw, half, fine, wide, plate] = [0, 1, 2, 3, 4].map(i => {
        const texture = gl.createTexture(), target = gl.createFramebuffer(), levels = i === 4;
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texStorage2D(gl.TEXTURE_2D, levels ? 9 : 1, gl.RGBA16F, SW, SH);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, levels ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('no room for the small copies');
        return { texture, target };
      });
      small = { shrink, soften, clean, raw, half, fine, wide, plate };
    } catch (err) { console.warn('Chrome people off:', err.message); small = { off: true }; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return small;
  }
  function pass(program, to, sources, by) {
    gl.useProgram(program.program); gl.bindFramebuffer(gl.FRAMEBUFFER, to.target); gl.viewport(0, 0, SW, SH);
    Object.entries(sources).forEach(([name, texture], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, texture); gl.uniform1i(program.at(name), i); });
    if (by) gl.uniform2f(program.at('by'), ...by);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function shrinkFrame(empty) {
    const s = prepare(); if (s.off) return false;
    if (smallStamp !== stamp) {
      smallStamp = stamp;
      gl.useProgram(s.shrink.program); gl.uniform1f(s.shrink.at('share'), share);
      pass(s.shrink, s.raw, { film }, [.5 / SW, .5 / SH]);
      pass(s.soften, s.half, { source: s.raw.texture }, [.7 / SW, 0]); pass(s.soften, s.fine, { source: s.half.texture }, [0, .7 / SH]);
      pass(s.soften, s.half, { source: s.fine.texture }, [3 / SW, 0]); pass(s.soften, s.wide, { source: s.half.texture }, [0, 3 / SH]);
    }
    if (empty && plateStamp !== stamp) {
      plateStamp = stamp;
      pass(s.clean, s.plate, { source: s.raw.texture, fine: s.fine.texture });
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, s.plate.texture); gl.generateMipmap(gl.TEXTURE_2D);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return true;
  }

  /* ---------- the tape: the last couple of seconds of video, and single frames kept from earlier beats ---------- */
  const COPY = `#version 300 es
    precision highp float; in vec2 uv; out vec4 o; uniform sampler2D film; uniform vec2 by;
    void main() { o = vec4(0); for (int i = 0; i < 4; i++) o += texture(film, uv + (vec2(i & 1, i >> 1) - .5) * by) * .25; }`;
  const STILLS = 10;
  function layers(n, w, h) {
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, w, h, n);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
    return texture;
  }
  const blank = layers(1, 1, 1);
  let reel = null, taping = false, newest = 0, filled = 0, stillAt = 0;
  function thread(big) {                            // load the tape: big screens keep more, and sharper, frames
    if (reel) return !reel.off;
    try {
      const w = big ? 720 : 400, h = Math.round(w * (video.videoHeight / video.videoWidth || .84)), n = big ? 44 : 26;
      reel = { w, h, n, past: layers(n, w, h), stills: layers(STILLS, w, h), copy: build(COPY), target: gl.createFramebuffer() };
      if (gl.getError() === gl.OUT_OF_MEMORY) throw new Error('no room for the tape');
    } catch (err) { console.warn('Time effects off:', err.message); reel = { off: true }; }
    return !reel.off;
  }
  function record(texture, layer) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, reel.target); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, texture, 0, layer);
    gl.viewport(0, 0, reel.w, reel.h); gl.useProgram(reel.copy.program);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, film); gl.uniform1i(reel.copy.at('film'), 0); gl.uniform2f(reel.copy.at('by'), .5 / reel.w, .5 / reel.h);
    gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  const film = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, film);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT], [gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT]]) gl.texParameteri(gl.TEXTURE_2D, k, v);

  /* ---------- water ---------- */
  let pools = [], poolW = 0, poolH = 0, waterOn = canFloat, calmAt = 0, owed = 0;
  const queue = [], packed = new Float32Array(64);
  function fillPools(aspect) {
    pools.forEach(p => { gl.deleteTexture(p.texture); gl.deleteFramebuffer(p.target); });
    poolH = aspect < 1 ? 220 : 180; poolW = Math.max(60, Math.round(poolH * aspect));
    pools = [0, 1].map(() => {
      const texture = gl.createTexture(), target = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, poolW, poolH, 0, gl.RG, gl.HALF_FLOAT, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) waterOn = false;
      gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      return { texture, target };
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function stepWater() {
    const n = Math.min(16, queue.length);
    queue.splice(0, n).forEach((d, i) => packed.set(d, i * 4));
    gl.useProgram(waves.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, pools[1].target);
    gl.viewport(0, 0, poolW, poolH);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, pools[0].texture);
    gl.uniform1i(waves.at('prev'), 0);
    gl.uniform2f(waves.at('texel'), 1 / poolW, 1 / poolH);
    gl.uniform1f(waves.at('aspect'), W / H);
    gl.uniform4fv(waves.at('drops'), packed); gl.uniform1i(waves.at('count'), n);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    pools.reverse();
  }

  /* ---------- a tiny copy of the frame for script.js to read colours from; the answer is fetched later, so nothing waits for it ---------- */
  const GLANCE = `#version 300 es
    precision highp float; in vec2 uv; out vec4 o; uniform sampler2D film; uniform float share;
    void main() {
      vec4 sum = vec4(0);
      for (int i = 0; i < 64; i++) {
        vec2 p = uv + (vec2(i & 7, i >> 3) / 8. - .4375) / vec2(24, 14);
        sum += vec4(texture(film, vec2(p.x, 1. - share + p.y * share)).rgb, texture(film, vec2(p.x, p.y * (1. - share))).r);
      }
      o = sum / 64.;
    }`;
  let eye = null;
  function openEye() {
    try {
      const program = build(GLANCE), store = gl.createRenderbuffer(), target = gl.createFramebuffer(), buffer = gl.createBuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, store); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, 24, 14);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, store);
      const fine = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!fine) return { off: true };
      return { program, target, buffer, sync: null, px: new Uint8Array(24 * 14 * 4) };
    } catch (err) { console.warn('Reading colours the slow way:', err.message); return { off: true }; }
  }

  /* ---------- video frames: upload each one once ---------- */
  let fresh = true, loaded = false, shown = 0;            // shown: the time of the frame on screen, to the exact frame
  if (video.requestVideoFrameCallback) {
    const next = (_, about) => { fresh = true; shown = about.mediaTime; video.requestVideoFrameCallback(next); };
    video.requestVideoFrameCallback(next);
    video.addEventListener('seeked', () => { fresh = true; });
  } else video.addEventListener('timeupdate', () => { fresh = true; shown = video.currentTime; });

  let W = 1, H = 1, glitch = 0, seed = 0, seedAge = 0, alive = true, lastLook = '';
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); alive = false; canvas.hidden = true; });

  const cut = document.createElement('canvas'), cutPen = cut.getContext('2d');
  let wet = false, begun = -1, stamp = 0, cutStamp = -1, cutKey = '';
  function begin(now, dt) {                         // once per screen frame: move the water on and take in a new video frame
    if (begun === now) return;
    begun = now;
    wet = waterOn && pools.length > 0 && now < calmAt;
    glitch = glitch > .02 ? glitch * Math.exp(-dt / 110) : 0;
    seedAge += dt;
    if (seedAge > 55) { seed = Math.random(); seedAge = 0; }
    if (wet) {
      owed = Math.min(owed + dt, 34);
      while (owed >= 8.33) { stepWater(); owed -= 8.33; }
    }
    if (fresh || !loaded) {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, film);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      fresh = false; loaded = true; stamp++;
      if (taping) { newest = (newest + 1) % reel.n; filled = Math.min(filled + 1, reel.n); record(reel.past, newest); }
    }
  }
  const crop = { x: 0, wide: 1 };                   // the part of the frame's width that is on screen
  const map = [0, 0, 1, 1];                         // from screen to frame: left, bottom, width, height
  function paint({ driftX, driftY, zoom, boost = 0, focus = .5, chrome = 0, frozen = 0, swing = 0, rise = 0, bend = null, clones = null, dark = 0, torch = null }, w, h, only, target = null) {
    const extra = (chrome > 0 || frozen > .001 || dark > .001) && canFloat && !!window.DROPS && shrinkFrame(frozen > .001);
    const screen = W / H, frame = video.videoWidth / (video.videoHeight * share) || screen;
    crop.wide = Math.min(1, screen / frame) / zoom;
    const spare = (1 - crop.wide) / 2 - .015;       // on narrow screens, follow the person instead of the middle of the frame
    if (spare > .15) driftX += Math.max(-spare, Math.min(spare, focus - .5));
    crop.x = .5 + driftX - crop.wide / 2;
    gl.useProgram(picture.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, film);
    gl.uniform1i(picture.at('film'), 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, pools.length ? pools[0].texture : film);
    gl.uniform1i(picture.at('water'), 1);
    gl.uniform2f(picture.at('texel'), 1 / (poolW || 1), 1 / (poolH || 1));
    gl.uniform2f(picture.at('cover'), Math.min(1, screen / frame), Math.min(1, frame / screen));
    gl.uniform2f(picture.at('drift'), driftX, driftY);
    gl.uniform1f(picture.at('zoom'), zoom);
    gl.uniform1f(picture.at('glitch'), glitch);
    gl.uniform1f(picture.at('seed'), seed);
    gl.uniform1f(picture.at('wet'), wet ? 1 : 0);
    gl.uniform1f(picture.at('boost'), boost);
    gl.uniform1f(picture.at('share'), share);
    gl.uniform1f(picture.at('only'), only);
    const cover = Math.min(1, screen / frame) / zoom;          // the same distance on screen on a phone as on a desktop
    gl.uniform2f(picture.at('swing'), extra ? swing * cover : 0, extra ? rise * cover : 0);
    gl.uniform1f(picture.at('chrome'), extra ? chrome : 0); gl.uniform1f(picture.at('frozen'), extra ? frozen : 0);
    const seenX = Math.min(1, screen / frame) / zoom, seenY = Math.min(1, frame / screen) / zoom, tape = reel && !reel.off;
    map[0] = .5 + driftX - seenX / 2; map[1] = .5 + driftY - seenY / 2; map[2] = seenX; map[3] = seenY;
    gl.uniform1f(picture.at('mark'), target ? 1 : 0); gl.uniform1f(picture.at('dark'), extra ? dark : 0);
    gl.uniform3f(picture.at('torch'), torch ? torch.x / W : .5, torch ? 1 - torch.y / H : .5, torch ? torch.on : 0);
    gl.uniform4f(picture.at('bend'), bend && !bend.flat ? bend.x / W : .5, bend ? (bend.flat ? -9 : 1 - bend.y / H) : .5, tape && bend ? bend.on * Math.max(0, filled - 2) : 0, newest);
    const k = tape && clones ? clones.length : 0;
    gl.uniform1i(picture.at('copies'), k);
    if (k) gl.uniform4fv(picture.at('clones'), clones.flatMap(c => [c.shift * seenX, c.size, c.on, c.layer]));
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tape ? reel.past : blank); gl.uniform1i(picture.at('past'), 5);
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tape ? reel.stills : blank); gl.uniform1i(picture.at('stills'), 6);
    gl.uniform1f(picture.at('time'), performance.now() / 1000 % 1000); gl.uniform1f(picture.at('aspect'), screen);
    ['fine', 'wide', 'plate'].forEach((name, i) => { gl.activeTexture(gl.TEXTURE2 + i); gl.bindTexture(gl.TEXTURE_2D, extra ? small[name].texture : film); gl.uniform1i(picture.at(name), 2 + i); });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  return {
    get ready() { return loaded && alive; },
    get crop() { return crop; },
    /** Makes the next draw() happen even if nothing changed, so the canvas can be copied right after it. */
    again() { lastLook = ''; },
    /** Takes in the newest video frame and returns its time in seconds. */
    look(now, dt) { if (alive && video.readyState >= 2) begin(now, dt); return shown; },
    set water(on) { waterOn = on && canFloat; queue.length = 0; },
    resize(w, h, scale) {
      const aspect = w / h, was = W / H;
      W = w; H = h;
      canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
      if (waterOn && (!pools.length || Math.abs(aspect - was) > .01)) fillPools(aspect);
      lastLook = '';
    },
    /** x, y in page pixels; radius as a share of the screen height. */
    drop(x, y, radius, force) {
      if (!waterOn || queue.length > 60) return;
      queue.push([x / W, 1 - y / H, radius, force]);
      calmAt = performance.now() + 4500;
    },
    steady: false,                             // true during the flight of cinema mode: no glitches then
    hit(power) { if (!this.steady) glitch = Math.max(glitch, power); },
    /** The people in the current frame, as black shapes on a clear canvas, lined up with what draw() is about to show. */
    cutout(now, dt, view) {
      if (!stacked || !alive || video.readyState < 2) return null;
      begin(now, dt);
      const w = Math.round(canvas.width * .6), h = Math.round(canvas.height * .6), key = [view.driftX.toFixed(5), view.driftY.toFixed(5), view.zoom, view.focus.toFixed(4), (view.swing || 0).toFixed(5), w, h].join();
      if (stamp === cutStamp && key === cutKey && !wet && !glitch && !view.bend) return cut;
      cutStamp = stamp; cutKey = key; lastLook = '';
      if (cut.width !== w || cut.height !== h) { cut.width = w; cut.height = h; }
      paint(view, w, h, 1);
      cutPen.globalCompositeOperation = 'copy';
      cutPen.drawImage(canvas, 0, canvas.height - h, w, h, 0, 0, w, h);
      return cut;
    },
    draw(now, dt, view, force) {
      if (!alive || video.readyState < 2) return;
      begin(now, dt);
      const look = [stamp, view.driftX.toFixed(5), view.driftY.toFixed(5), view.zoom.toFixed(5), view.focus.toFixed(4), view.boost.toFixed(3), (view.swing || 0).toFixed(5), (view.frozen || 0).toFixed(3)].join();
      if (!force && !wet && !glitch && !view.chrome && !view.bend && !view.clones && !view.dark && look === lastLook) return;
      lastLook = look;
      paint(view, canvas.width, canvas.height, 0);
    },
    /** For world.js: the same picture into a texture, with the people as its alpha. */
    drawTo(target, w, h, now, dt, view) { if (!alive || video.readyState < 2) return; begin(now, dt); paint(view, w, h, 0, target); lastLook = ''; },
    /** Can this device read colours without waiting? */
    get glances() { return alive && !(eye ??= openEye()).off; },
    /** Asks for 24 x 14 averaged colours of the current frame, with the people as alpha. */
    glance() {
      if (!this.glances || eye.sync || !loaded) return;
      gl.useProgram(eye.program.program); gl.bindFramebuffer(gl.FRAMEBUFFER, eye.target); gl.viewport(0, 0, 24, 14);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, film); gl.uniform1i(eye.program.at('film'), 0); gl.uniform1f(eye.program.at('share'), share);
      gl.disable(gl.BLEND); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, eye.buffer); gl.bufferData(gl.PIXEL_PACK_BUFFER, 24 * 14 * 4, gl.STREAM_READ); gl.readPixels(0, 0, 24, 14, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); eye.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
    },
    /** The colours, once they are there; null until then. */
    glanced() {
      if (!alive || !eye?.sync || gl.getSyncParameter(eye.sync, gl.SYNC_STATUS) !== gl.SIGNALED) return null;
      gl.deleteSync(eye.sync); eye.sync = null;
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, eye.buffer); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, eye.px); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      return eye.px;
    },
    /** Keeps the last couple of seconds of video while on. False when this device can't. */
    tape(on, big) { taping = on && alive && thread(big); if (!on) filled = 0; return taping; },
    /** Keeps the current frame and returns the layer it is in. */
    keep() { stillAt = (stillAt + 1) % STILLS; if (taping && loaded) record(reel.stills, stillAt); return stillAt; },
    kit: { gl, build, canFloat, map, canvas, film, plate() { return shrinkFrame(true) ? small.plate.texture : null; }, get alive() { return alive; } },
  };
};
