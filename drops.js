/* Two more things the chrome lettering can do on a drop, next to breaking (shatter.js, which calls these):
   liquid: it melts into floating beads of liquid metal; dust: it blows away as gold dust. Both end exactly on the beat. */
'use strict';

window.DROPS = (() => {
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x)), rand = (a, b) => a + Math.random() * (b - a), mix = (a, b, k) => a + (b - a) * k;
  const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };

  // What polished metal looks like here: it mirrors the video and an invisible photo studio. n: the way the surface faces; at: -1..1 on screen.
  const METAL = `
    vec3 studio(float y) {                          // a photo studio: soft box above, bright horizon, dark floor
      vec3 c = mix(vec3(.05, .055, .07), vec3(.30, .27, .24), smoothstep(-1., -.12, y));
      c = mix(c, vec3(.72, .76, .84), smoothstep(-.03, .05, y));
      c = mix(c, vec3(.16, .19, .25), smoothstep(.10, .62, y));
      return mix(c, vec3(1.25), smoothstep(.70, .82, y) * (1. - smoothstep(.93, 1., y) * .4));
    }
    vec3 metal(vec3 n, vec2 at, float aspect, sampler2D room, float share, out vec3 film) {
      vec3 eye = normalize(vec3(at * vec2(aspect, 1) * .42, -1));
      if (dot(n, eye) > 0.) n = -n;
      vec3 r = reflect(eye, n);
      vec2 look = r.xy / (2. * sqrt(max(dot(r.xy, r.xy) + (r.z + 1.) * (r.z + 1.), .02)));
      vec2 uv = .5 + look * 1.25 + at * vec2(.30, .22);
      uv = 1. - abs(1. - mod(uv, 2.));
      film = textureLod(room, vec2(uv.x, (1. - uv.y) * share), 1.5).rgb;
      vec3 light = studio(clamp(look.y * 2.1 + at.y * .22, -1., 1.));
      vec3 c = film * (.55 + light * 1.5) + light * .52;
      c += pow(max(dot(r, normalize(vec3(-.45, .62, .64))), 0.), 70.) * 2.4 + pow(max(dot(r, normalize(vec3(.7, .2, .5))), 0.), 26.) * vec3(.55, .42, .28);
      return c * c * (3. - 2. * min(c, 1.)) * .55 + c * .5;                       // more contrast, like polished metal
    }`;
  const SHEET = `#version 300 es
    out vec2 uv; void main() { uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2. - 1., 0, 1); }`;

  /** How far things have flown at t seconds, and how much of that is left on the way back. hang: time nearly stops in between. */
  function flight(t, long, hang, late = 0) {
    const from = hang ? .84 + late * .3 : .5 + late;
    return { out: 1 - Math.exp(-t * 4.6), stay: 1 - clamp((t - long * from) / (long * (1 - from)), 0, 1) ** 3.2, slow: hang ? .35 * (1 - Math.exp(-t * 3)) + t * .05 : t };
  }

  /* ---------- liquid: beads whose fields add up, so they run together and pull apart ---------- */
  const EDGE = .2;                                   // where the summed field counts as surface
  function createLiquid(gl, kit) {
    const beads = kit.build(`#version 300 es
      layout(location = 0) in vec4 bead; uniform vec2 page; uniform float size; out vec2 c; flat out float r;
      void main() { c = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; r = bead.z / size; vec2 p = bead.xy + c * bead.z; gl_Position = vec4(p.x / page.x * 2. - 1., 1. - p.y / page.y * 2., 0, 1); }`, `#version 300 es
      precision highp float; in vec2 c; flat in float r; out vec4 o;
      void main() { float f = max(0., 1. - dot(c, c)); f = f * f * f; o = vec4(f, f * r, 0, 1); }`);
    const letters = kit.build(SHEET, `#version 300 es
      precision highp float; in vec2 uv; uniform sampler2D height; uniform vec2 band; uniform float amount; out vec4 o;
      void main() {
        float y = (1. - uv.y - band.x) / band.y; if (y < 0. || y > 1.) discard;
        float h = texture(height, vec2(uv.x, y)).r, f = (h < .5 ? h * ${(EDGE * 2).toFixed(3)} : ${EDGE} + (h - .5) * 1.3) * amount;
        o = vec4(f, f * .09, 0, 1);
      }`);
    const skin = kit.build(SHEET, `#version 300 es
      precision highp float; in vec2 uv; uniform sampler2D field, room; uniform vec2 texel; uniform float aspect, size, flash, time; out vec4 o;
      ${METAL}
      float sum(vec2 p) { return texture(field, p).r; }
      void main() {
        vec2 f = texture(field, uv).rg; if (f.r < ${(EDGE * .6).toFixed(3)}) discard;
        vec2 slope = vec2(sum(uv + vec2(texel.x, 0)) - sum(uv - vec2(texel.x, 0)), sum(uv + vec2(0, texel.y)) - sum(uv - vec2(0, texel.y)));
        float root = pow(f.r, 1. / 3.), high = sqrt(max(.012, 1. - (1. - root) / .415)), round = .644 * f.g / f.r * size;
        vec3 n = normalize(vec3(-slope * round / (2. * high * .415 * 3. * root * root), 1.));
        n = normalize(n + vec3(sin(uv.y * 31. + time * 2.1) * .035, sin(uv.x * 27. - time * 1.7) * .035, 0));
        vec3 film, c = metal(n, uv * 2. - 1., aspect, room, 1., film);
        c += pow(1. - n.z, 3.) * (film * .9 + .10) + flash * vec3(1., .96, .9);
        float a = smoothstep(${(EDGE * .86).toFixed(3)}, ${(EDGE * 1.1).toFixed(3)}, f.r);
        o = vec4(min(c, 1.) * a, a);
      }`);
    if (!beads || !letters || !skin) return null;
    const field = gl.createTexture(), target = gl.createFramebuffer(), store = gl.createBuffer(), shape = gl.createVertexArray(), none = gl.createVertexArray();
    gl.bindVertexArray(shape); gl.bindBuffer(gl.ARRAY_BUFFER, store); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(0, 1); gl.bindVertexArray(null);
    let list = [], fw = 0, fh = 0, amount = 0, orbs = [], flash = 0, time = 0;
    return {
      get beads() { return list; },
      clear() { list = []; },
      /** spots: points inside the lettering, as {x, y, letter}. */
      start(scene, spots, many) {
        const S = scene.size, { W, H } = kit.page; list = []; amount = 0;
        orbs = scene.letters.map((l, i) => ({ x: l.x + l.wide / 2 + rand(-.05, .05) * S, y: scene.foot(l) - S * (.55 + .42 * ((i * 2 + 1) % 3) / 2) - rand(0, .1) * S, phase: rand(0, 6.28), size: rand(.86, 1.12), front: W < 820 ? i % 2 === 1 : i % 3 === 1 }));      // some float in front of the people, some behind
        scene.letters.forEach((l, i) => {
          const mine = spots.filter(s => s.letter === l); if (!mine.length) return;
          const n = many ? 9 : 7;
          for (let k = 0; k < n; k++) {
            const s = mine[Math.floor((k + Math.random()) / n * mine.length)], a = k / n * 6.283 + rand(-.3, .3), wide = Math.min(1, l.wide / S / .55);
            list.push({ orb: i, front: orbs[i].front, hx: s.x, hy: s.y, ox: Math.cos(a) * S * .13 * wide, oy: Math.sin(a) * S * .13 * wide, r: S * .255 * (.72 + .28 * wide) * orbs[i].size, spin: rand(.5, 1.1), a, wait: rand(0, .06), vx: rand(-.35, .35) * S, vy: -rand(.1, .8) * S, foot: scene.foot(l) });
          }
          for (let k = 0; k < (many ? 6 : 3); k++) {                        // loose drops that fly out and come home
            const s = mine[Math.floor(Math.random() * mine.length)], a = rand(0, 6.283);
            list.push({ loose: true, front: Math.random() < .42, hx: s.x, hy: s.y, r: S * rand(.05, .13), vx: Math.cos(a) * rand(.12, .34) * W * .7, vy: Math.sin(a) * rand(.1, .42) * H - H * .08, wait: rand(0, .08), a, spin: rand(.4, 1.3), foot: scene.foot(l) });
          }
        });
        list.sort((p, q) => !!p.front - !!q.front);
        list.forEach(b => { b.px = b.py = b.pvx = b.pvy = 0; });
      },
      update(scene, t, long, look, o) {
        const S = scene.size, { W, H, scale } = kit.page, back = flight(t, long, o.hang).stay; flash = look.flash; time = t;
        // The lettering thins out while the beads fill it, then swells back at the very end.
        amount = Math.max(1 - smooth(0, .34, t), 1 - smooth(0, .24, back));
        if (list.length * 4 !== this.data?.length) this.data = new Float32Array(list.length * 4);
        list.forEach((b, i) => {
          const { out, stay, slow } = flight(t, long, o.hang, b.wait), sink = scene.foot(scene.letters[b.orb ?? 3]) - b.foot;
          let x, y, r = b.r;
          if (b.loose) {
            x = b.hx + b.vx * out * (.8 + .25 * slow / long) * stay + Math.sin(slow * 2 + b.a) * S * .05 * stay; y = b.hy + (b.vy * out * (.8 + .2 * slow / long) + H * .03 * slow * slow / long) * stay;
            r *= smooth(0, .12, t) * (.35 + .65 * stay) * (1 + .2 * Math.sin(slow * 5 + b.a * 3));
          } else {
            const orb = orbs[b.orb], beat = o.loud[b.orb] || 0, a = b.a + slow * b.spin * 1.6, pull = 1 - (1 - out) ** 1.4, wobble = 1 + .35 * Math.exp(-t * 2.4) * Math.sin(t * 15 + orb.phase);
            const cx = orb.x + Math.sin(slow * 1.1 + orb.phase) * S * .07 + o.yaw * W * .06, cy = orb.y + Math.sin(slow * 1.6 + orb.phase * 2) * S * .10;
            x = mix(b.hx, cx + Math.cos(a) * Math.abs(b.ox) * 1.5 * wobble + b.vx * Math.exp(-t * 5) * out, pull * stay);
            y = mix(b.hy, cy + Math.sin(a) * Math.abs(b.ox) * 1.5 / wobble + b.vy * Math.exp(-t * 5) * out, pull * stay);
            r *= mix(.62, 1 + .16 * beat, pull * stay) * smooth(0, .16, t);
          }
          kit.push(b, x + b.px * stay, y + b.py * stay, o, S * .9, 3.4);
          this.data.set([x + b.px * stay, y + b.py * stay + sink, Math.max(.5, r), 0], i * 4);
        });
        const w = Math.round(W * scale * .5), h = Math.round(H * scale * .5);
        if (w !== fw || h !== fh) {
          fw = w; fh = h; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, field);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, fw, fh, 0, gl.RGBA, gl.HALF_FLOAT, null);
          for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
          gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, field, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, store); gl.bufferData(gl.ARRAY_BUFFER, this.data, gl.DYNAMIC_DRAW);
      },
      draw(part, scene) {
        const { W, H } = kit.page, near = list.findIndex(b => b.front), cut = near < 0 ? list.length : near, n = part === 'front' ? list.length - cut : cut;
        if (!n) return false;
        gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(0, 0, fw, fh); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        if (part === 'back' && amount > .003) {
          gl.bindVertexArray(none); gl.useProgram(letters.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, kit.height); gl.uniform1i(letters.at('height'), 0);
          gl.uniform2f(letters.at('band'), kit.box().y / H, kit.box().h / H); gl.uniform1f(letters.at('amount'), amount); gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        gl.bindVertexArray(shape); gl.useProgram(beads.p); gl.uniform2f(beads.at('page'), W, H); gl.uniform1f(beads.at('size'), scene.size);
        gl.bindBuffer(gl.ARRAY_BUFFER, store); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, (part === 'front' ? cut : 0) * 16);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null); kit.clear();
        gl.bindVertexArray(none); gl.useProgram(skin.p); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, field); gl.uniform1i(skin.at('field'), 0);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, kit.room); gl.uniform1i(skin.at('room'), 1);
        const step = Math.max(1, scene.size * .006 * fw / W);                 // the same smoothness at every size
        gl.uniform2f(skin.at('texel'), step / fw, step / fh); gl.uniform1f(skin.at('size'), scene.size / (step * W / fw));
        gl.uniform1f(skin.at('aspect'), W / H); gl.uniform1f(skin.at('flash'), flash); gl.uniform1f(skin.at('time'), time);
        gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
        return true;
      },
    };
  }

  /* ---------- dust: a hundred thousand gold grains in four long ribbons, moved entirely on the graphics card ---------- */
  function createDust(gl, kit) {
    const grains = kit.build(`#version 300 es
      layout(location = 0) in vec2 home; layout(location = 1) in vec4 dice;
      uniform vec2 page; uniform float t, long_, size, dot_, hang, sink, yaw, front; uniform vec2 lean; uniform vec4 trail[8]; uniform vec2 pulse[8];
      out vec4 colour; out float sharp;
      void main() {
        vec2 h = home / size; float across = home.x / page.x, own = fract(dice.y * 7.31), id = floor(dice.y * 4.);      // dice.y picks the ribbon
        float u = max(0., t - across * .30 - dice.x * .16);                      // the wind takes the left side first
        float from = hang > .5 ? .84 + own * .06 : .50 + .10 * across + own * .10;
        float back = clamp((t - long_ * from) / (long_ * (1. - from)), 0., 1.), stay = 1. - pow(back, 2.6);
        float slow = hang > .5 ? .5 * (1. - exp(-u * 2.4)) + u * .07 : u, out_ = 1. - exp(-u * 2.1), depth = dice.z * 2. - 1.;
        vec2 p = h, w = vec2(0);
        // A slowly turning wind: each swirl bends the next, so the dust hangs in ribbons instead of a cloud.
        for (int i = 0; i < 3; i++) {
          float f = 1.1 + float(i) * 1.35;
          w += vec2(sin(p.y * f + slow * 1.5 + float(i) * 2.1 + depth), -sin(p.x * f * .8 - slow * 1.2 + float(i) * 1.3 + depth * 1.7)) / f;
          p = h + w * .55 + vec2(slow * .5, -slow * .2);
        }
        vec2 fly = w * (.55 + .5 * dice.w) + vec2(.55 + 1.5 * own * own, -.22 - .75 * dice.w * dice.w) * (.55 + .30 * slow) + (dice.xw - .5) * .55;
        fly.x += yaw * depth * 1.4 + lean.x * slow * .8; fly.y += lean.y * slow * .8;
        // Most of it gathers into ribbons that wave and twist across the screen; the rest stays loose dust.
        float s = across * 1.2 - .1 + (dice.x - .5) * .22 + slow * .06, twist = s * 5.4 + id * 2.3 + slow * .9;
        vec2 ribbon = page * vec2(s, .25 + .10 * id + .13 * sin(s * 4.4 + id * 1.9 + slow * .7) + .045 * sin(s * 10. - slow * 1.1 + id * 3.));
        ribbon.y += (dice.w - .5) * sin(twist) * size * .85; ribbon += (vec2(dice.z, fract(dice.x * 91.7)) - .5) * size * .07 + w * size * .05;
        ribbon += vec2(yaw * (id > 2.5 ? 1. : -.3) * page.x * .10, 0) + lean * slow * size * .8;
        float gather = (1. - exp(-u * 1.9)) * step(.16, dice.w * .5 + fract(dice.x * 37.3) * .5);
        vec2 at = home + vec2(0, sink) + mix(fly * size * out_ * mix(1., 1.35, max(depth, 0.)), ribbon - home, gather * gather) * stay;
        float sheen = mix(1., .42 + 1.05 * pow(abs(cos(twist)), 1.6), gather * stay);
        float shove = 0.;
        for (int i = 0; i < 8; i++) {                                              // fingers and mouse push it aside
          vec2 d = at - trail[i].xy; float r = size * (.38 + pulse[i].y), k = exp(-dot(d, d) / (r * r)) * pulse[i].x * stay * step(.001, u);
          at += (trail[i].zw * .22 + d / (length(d) + 1.) * size * .34) * k; shove += k;
        }
        gl_Position = vec4(at.x / page.x * 2. - 1., 1. - at.y / page.y * 2., 0, 1);
        float moving = out_ * stay, big = step(.988, dice.x) * moving;
        gl_PointSize = dot_ * (mix(2.7, 1. + own * 1.2, moving) + big * (5. + 9. * dice.z)) * (1. + .35 * max(depth, 0.) * moving);
        float glitter = pow(.5 + .5 * sin(dice.w * 60. + t * (3. + 9. * dice.x) + across * 9.), 14.);
        vec3 gold = mix(vec3(.46, .25, .05), vec3(1., .74, .30), .2 + .8 * own); gold = mix(gold, vec3(1., .93, .74), glitter * .95);
        float a = mix(1., .6 + .4 * own, moving) * mix(1., .16, big);
        colour = vec4(gold * sheen * (1. + shove * .5 + glitter * .8), a); sharp = 1. - big;
      }`, `#version 300 es
      precision highp float; in vec4 colour; in float sharp; out vec4 o; uniform float flash;
      void main() { float d = length(gl_PointCoord - .5) * 2., a = (1. - smoothstep(mix(.1, .55, sharp), 1., d)) * colour.a; o = vec4(min(colour.rgb + flash * vec3(1., .85, .5), 1.) * a, a * .82); }`);
    if (!grains) return null;
    const store = gl.createBuffer(), shape = gl.createVertexArray();
    gl.bindVertexArray(shape); gl.bindBuffer(gl.ARRAY_BUFFER, store);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 24, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 24, 8); gl.bindVertexArray(null);
    const trail = new Float32Array(32), pulse = new Float32Array(16);
    let n = 0, near = 0, now = {}, foot = 0, slot = 0, last = { x: 0, y: 0 };
    return {
      clear() { n = 0; },
      start(scene, spots, many) {
        const count = many ? 110000 : 34000, data = new Float32Array(count * 6); n = spots.length ? count : 0; near = Math.round(n * .22); foot = scene.foot(scene.letters[3]);
        for (let i = 0; i < n; i++) { const s = spots[Math.floor(Math.random() * spots.length)]; data.set([s.x + rand(-.5, .5) * s.step, s.y + rand(-.5, .5) * s.step, Math.random(), i < near ? rand(.75, .9999) : rand(0, .7499), i < near ? rand(.55, 1) : rand(0, .8), Math.random()], i * 6); }
        gl.bindBuffer(gl.ARRAY_BUFFER, store); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        trail.fill(0); pulse.fill(0);
      },
      blow(x, y) { slot = (slot + 1) % 8; trail.set([x, y, 0, 0], slot * 4); pulse.set([2.2, .55], slot * 2); },
      update(scene, t, long, look, o) {
        now = { t, long, look, o };
        for (let i = 0; i < 8; i++) pulse[i * 2] *= Math.exp(-o.dt / 420);
        const { pointer } = o;
        if (pointer.speed > .05 && Math.hypot(pointer.x - last.x, pointer.y - last.y) > scene.size * .10) {
          slot = (slot + 1) % 8; last = { x: pointer.x, y: pointer.y };
          const k = Math.min(1, pointer.speed); trail.set([pointer.x, pointer.y, clamp(pointer.vx, -3, 3) * 260, clamp(pointer.vy, -3, 3) * 260], slot * 4); pulse.set([k, 0], slot * 2);
        }
      },
      draw(part, scene) {
        const { W, H, scale } = kit.page, { t, long, look, o } = now;
        kit.clear(); gl.bindVertexArray(shape); gl.useProgram(grains.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniform2f(grains.at('page'), W, H); gl.uniform2f(grains.at('lean'), o.tilt.x, o.tilt.y);
        for (const [k, v] of Object.entries({ t, long_: long, size: scene.size, dot_: scale * clamp(scene.size / 170, 1, 1.7), hang: o.hang ? 1 : 0, sink: scene.foot(scene.letters[3]) - foot, yaw: o.yaw, flash: look.flash * .6 })) gl.uniform1f(grains.at(k), v);
        gl.uniform4fv(grains.at('trail'), trail); gl.uniform2fv(grains.at('pulse'), pulse);
        part === 'front' ? gl.drawArrays(gl.POINTS, 0, near) : gl.drawArrays(gl.POINTS, near, n - near);
        gl.bindVertexArray(null);
        return true;
      },
    };
  }

  return { METAL, flight, createLiquid, createDust };
})();
