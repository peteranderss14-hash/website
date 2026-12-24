/* Draws the background video through WebGL so it can ripple like water and glitch on the bass.
   The lower third of the video file is a cutout of the people in the picture above it; scene.js uses it
   to stand the name behind them.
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
    uniform sampler2D film, water;
    uniform vec2 cover, drift, texel;
    uniform float zoom, glitch, seed, wet, boost, share, only;
    float rnd(float n) { return fract(sin(n * 127.1 + seed * 311.7) * 43758.5453); }
    vec2 fold(vec2 q) { return 1. - abs(1. - mod(q, 2.)); }
    vec3 look(vec2 q) { q = fold(q); return texture(film, vec2(q.x, 1. - share + share * clamp(q.y, .0012, .9988))).rgb; }
    float person(vec2 q) { q = fold(q); return smoothstep(.1, .9, texture(film, vec2(q.x, (1. - share) * clamp(q.y, .003, .997))).g); }
    void main() {
      vec2 p = uv, slope = vec2(0);
      if (wet > .5) slope = vec2(
        texture(water, uv + vec2(texel.x, 0)).r - texture(water, uv - vec2(texel.x, 0)).r,
        texture(water, uv + vec2(0, texel.y)).r - texture(water, uv - vec2(0, texel.y)).r);
      slope = clamp(slope, -.6, .6);

      float band = floor(p.y * mix(9., 34., rnd(1.)));      // torn strips, a new pattern every few frames
      p.x += step(1. - glitch * .5, rnd(band + 2.)) * (rnd(band + 9.) - .5) * .2 * glitch;

      vec2 q = (p - .5) / zoom * cover + .5 + drift + slope * .13;
      vec2 split = vec2(glitch * .011, 0) + slope * .028;
      if (only > .5) { o = vec4(0, 0, 0, person(q)); return; }
      vec3 c = vec3(look(q + split).r, look(q).g, look(q - split).b);

      c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, .86);
      c = ((c - .5) * 1.05 + .5) * mix(.76, 1., boost);
      float shine = max(0., dot(slope, vec2(.55, .83)));
      o = vec4(c + shine * shine * 2.2 + shine * .12, 1);
    }`;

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

  const film = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, film);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT], [gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT]]) gl.texParameteri(gl.TEXTURE_2D, k, v);

  /* ---------- water ---------- */
  const canFloat = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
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
    }
  }
  const crop = { x: 0, wide: 1 };                   // the part of the frame's width that is on screen
  function paint({ driftX, driftY, zoom, boost = 0, focus = .5 }, w, h, only) {
    const screen = W / H, frame = video.videoWidth / (video.videoHeight * share) || screen;
    crop.wide = Math.min(1, screen / frame) / zoom;
    const spare = (1 - crop.wide) / 2 - .015;       // on narrow screens, follow the person instead of the middle of the frame
    if (spare > .15) driftX += Math.max(-spare, Math.min(spare, focus - .5));
    crop.x = .5 + driftX - crop.wide / 2;
    gl.useProgram(picture.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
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
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  return {
    get ready() { return loaded && alive; },
    get crop() { return crop; },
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
    hit(power) { glitch = Math.max(glitch, power); },
    /** The people in the current frame, as black shapes on a clear canvas, lined up with what draw() is about to show. */
    cutout(now, dt, view) {
      if (!stacked || !alive || video.readyState < 2) return null;
      begin(now, dt);
      const w = Math.round(canvas.width * .6), h = Math.round(canvas.height * .6), key = [view.driftX.toFixed(5), view.driftY.toFixed(5), view.zoom, view.focus.toFixed(4), w, h].join();
      if (stamp === cutStamp && key === cutKey && !wet && !glitch) return cut;
      cutStamp = stamp; cutKey = key; lastLook = '';
      if (cut.width !== w || cut.height !== h) { cut.width = w; cut.height = h; }
      paint(view, w, h, 1);
      cutPen.globalCompositeOperation = 'copy';
      cutPen.drawImage(canvas, 0, canvas.height - h, w, h, 0, 0, w, h);
      return cut;
    },
    draw(now, dt, view) {
      if (!alive || video.readyState < 2) return;
      begin(now, dt);
      const look = [stamp, view.driftX.toFixed(5), view.driftY.toFixed(5), view.zoom.toFixed(5), view.focus.toFixed(4), view.boost.toFixed(3)].join();
      if (!wet && !glitch && look === lastLook) return;
      lastLook = look;
      paint(view, canvas.width, canvas.height, 0);
    },
  };
};
