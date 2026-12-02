// Drone Show: the show. A night sky over a city; the drones sit on the ground and light up, take off in a wave, swarm into a sphere
// that turns in depth, then fly into the portrait (and the name) and hold there, twinkling, while fireworks go off at the sides.
// Drones are 3D points seen by a simple camera (on the ground, looking up at the show), drawn as glowing dots (pre-made sprites,
// added together with 'lighter') on a layer that fades a little every frame, so fast moves leave short trails.
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const easeIO = k => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const easeOut = k => 1 - Math.pow(1 - k, 3);
export function rng(seed) { let s = (seed >>> 0) || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }

// the timeline, in seconds
export const T = { lightUp: 0.15, lift: 1.3, liftDur: 2.7, liftSpread: 1.0, sphereEnd: 7.3, morphDur: 2.3, morphSpread: 0.8, nameLag: 0.6,
  flash: 10.6, fireworks: 9.9, end: 17.5 };
// the world, in metres: the portrait is PH tall, its bottom PB above the ground, facing the camera at z = 0
const PH = 110, PB = 40, NAME_Y = 29, SPH = { y: 96, r: 40 };
const FLIGHT = ['#FF5E9C', '#FF6F8E', '#FF8577', '#FF9A66', '#FFB15C', '#FFC266', '#E58BFF', '#B98CFF', '#8FA2FF', '#FF7AD9'];
const WARM = ['#FFE7CF', '#FFDDBE', '#FFEEDC', '#FFD3AE'];
const FW = ['#FFC857', '#FF4FA3', '#4FD8FF', '#7CFF6B', '#FFFFFF', '#FF8A3D', '#C08BFF'];

function sprite(col, size = 64, crisp = false) {   // a glowing dot: white-hot core, coloured glow (crisp: a bigger solid core, for the picture)
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'), r = size / 2;
  const gr = g.createRadialGradient(r, r, 0, r, r, r);
  if (crisp) { gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, col); gr.addColorStop(0.34, col + 'D0'); gr.addColorStop(0.5, col + '38'); gr.addColorStop(1, col + '00'); }
  else { gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.1, col); gr.addColorStop(0.28, col + 'AA'); gr.addColorStop(0.55, col + '30'); gr.addColorStop(1, col + '00'); }
  g.fillStyle = gr; g.fillRect(0, 0, size, size); return c;
}

export class Show {
  constructor(canvas) {
    this.c = canvas; this.g = canvas.getContext('2d');
    this.layer = document.createElement('canvas'); this.lg = this.layer.getContext('2d');      // drones (with trails)
    this.fwl = document.createElement('canvas'); this.fg = this.fwl.getContext('2d');          // fireworks (longer trails)
    this.bg = document.createElement('canvas');
    this.spF = FLIGHT.map(c => sprite(c)); this.spW = WARM.map(c => sprite(c, 64, true)); this.spX = FW.map(c => sprite(c, 48));
    this.n = 0; this.t = 0; this.playing = false; this.speed = 1; this.onend = null; this.ended = false;
    this.fw = []; this.nextFw = 0; this.rand = rng(7);
    this.resize(); addEventListener('resize', () => this.resize());
    this._tick = this._tick.bind(this); requestAnimationFrame(this._tick);
  }
  resize() {
    const dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(this.c.clientWidth * dpr) || 2, h = Math.round(this.c.clientHeight * dpr) || 2;
    if (w === this.c.width && h === this.c.height && this._cam) return;
    for (const cv of [this.c, this.layer, this.fwl, this.bg]) { cv.width = w; cv.height = h; }
    this.W = w; this.H = h; this.dpr = dpr; this._camera(); this._background(); this._frame && this.Tg && this._frame();
  }
  _camera() {   // on the ground, D m back, tilted up so the show box fills the screen (portrait phone or landscape laptop)
    const D = 270, ey = 9, box = { x: 50, y0: -4, y1: PB + PH + 6 };
    const cy = (box.y0 + box.y1) / 2 - 4, pitch = Math.atan2(cy - ey, D);
    const f = Math.min(this.W * 0.94 / (2 * box.x), this.H * 0.9 / (box.y1 - box.y0)) * Math.hypot(D, cy - ey);
    this._cam = { D, ey, cp: Math.cos(pitch), sp: Math.sin(pitch), f, cx: this.W / 2, cy: this.H / 2 };
    this.ground = this.project(0, 0, 0).y;
  }
  project(x, y, z) {
    const C = this._cam, ry = y - C.ey, rz = z + C.D, y2 = ry * C.cp - rz * C.sp, z2 = ry * C.sp + rz * C.cp;
    return { x: C.cx + C.f * x / z2, y: C.cy - C.f * y2 / z2, s: C.f / z2 };
  }
  _background() {   // the sky, stars, the purple glow on the horizon and the city
    const g = this.bg.getContext('2d'), W = this.W, H = this.H, gy = this.ground, r = rng(11), u = Math.min(W, H) / 400;
    const sky = g.createLinearGradient(0, 0, 0, gy); sky.addColorStop(0, '#04030A'); sky.addColorStop(0.55, '#0A0918'); sky.addColorStop(0.86, '#1A0F35'); sky.addColorStop(1, '#3A1A63');
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    const glow = g.createRadialGradient(W / 2, gy, 0, W / 2, gy, Math.max(W, H) * 0.6); glow.addColorStop(0, 'rgba(160,70,220,0.35)'); glow.addColorStop(1, 'rgba(160,70,220,0)');
    g.fillStyle = glow; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 220; i++) { const x = r() * W, y = r() * gy * 0.92, a = 0.15 + r() * 0.6; g.fillStyle = `rgba(255,255,255,${a * (1 - y / gy * 0.7)})`; g.fillRect(x, y, u * (r() < 0.1 ? 1.6 : 0.9), u * (r() < 0.1 ? 1.6 : 0.9)); }
    // the city: rows of buildings, the back row lighter; lit windows; the ground in front
    this.blinks = [];
    for (const [shade, hMax, back] of [['#120E22', 0.15, 1], ['#09070F', 0.11, 0]]) {
      let x = -10 * u;
      while (x < W) {
        const bw = (14 + r() * 46) * u, bh = (0.02 + Math.pow(r(), 1.7) * hMax) * H, top = gy - bh + (back ? -0.01 * H : 0.004 * H);
        g.fillStyle = shade; g.fillRect(x, top, bw, gy - top + 2);
        if (r() < 0.25) { const aw = Math.max(1, 1.2 * u); g.fillRect(x + bw / 2 - aw / 2, top - 8 * u - r() * 10 * u, aw, 8 * u + 10 * u); if (r() < 0.6) this.blinks.push([x + bw / 2, top - 9 * u, r() * TAU]); }
        if (!back || r() < 0.5) for (let wy = top + 4 * u; wy < gy - 4 * u; wy += 5 * u) for (let wx = x + 3 * u; wx < x + bw - 4 * u; wx += 5 * u)
          if (r() < 0.14) { g.fillStyle = `rgba(255,${190 + (r() * 40) | 0},120,${0.12 + r() * 0.35})`; g.fillRect(wx, wy, 1.8 * u, 2.4 * u); }
        x += bw + (r() < 0.2 ? r() * 10 * u : 0);
      }
    }
    const gr = g.createLinearGradient(0, gy, 0, H); gr.addColorStop(0, '#0B0815'); gr.addColorStop(1, '#030206'); g.fillStyle = gr; g.fillRect(0, gy, W, H - gy);
  }

  // targets: {portrait: [{x, y, b}] (x across, y up, in portrait heights: y 0..1), name: [{x, y, b}] (same units, around 0)}
  load({ portrait, name, spacing = 0.02 }) {
    this.dot = spacing * PH;   // the grid spacing in metres: the picture's dots are sized to it
    const P = portrait.map(p => ({ x: p.x * PH, y: PB + p.y * PH, b: p.b, name: 0 })).concat(name.map(p => ({ x: p.x * PH, y: NAME_Y + p.y * PH, b: p.b, name: 1 })));
    const n = P.length, r = rng(n * 31 + 5); this.n = n;
    const A = k => new Float32Array(n);
    this.G = [A(), A(), A()]; this.S = [A(), A(), A()]; this.Tg = [A(), A(), A()]; this.B = A(); this.d1 = A(); this.d2 = A(); this.ph = A(); this.col = new Uint8Array(n); this.wc = new Uint8Array(n); this.on = A();
    // the ground: a grid on the field in front of the city
    const cols = Math.ceil(Math.sqrt(n * 4.5)), rows = Math.ceil(n / cols), gx = [];
    for (let i = 0; i < n; i++) { const c = i % cols, rr = (i / cols) | 0; gx.push([lerp(-74, 74, c / Math.max(1, cols - 1)), 0.4, lerp(-6, 14, rr / Math.max(1, rows - 1))]); }
    // the sphere: a Fibonacci sphere; drones keep their left-right order from the ground to the sphere
    const sp = []; for (let i = 0; i < n; i++) { const y = 1 - 2 * (i + 0.5) / n, rad = Math.sqrt(1 - y * y), a = i * 2.399963; sp.push([Math.cos(a) * rad, y, Math.sin(a) * rad]); }
    const byGX = [...Array(n).keys()].sort((a, b) => gx[a][0] - gx[b][0]), bySX = [...Array(n).keys()].sort((a, b) => sp[a][0] - sp[b][0]);
    const sOf = new Int32Array(n); byGX.forEach((d, k) => sOf[d] = bySX[k]);
    // the portrait: drones high on the sphere go to points high in the portrait
    const byHeight = [...Array(n).keys()].sort((a, b) => sp[sOf[b]][1] - sp[sOf[a]][1] + (r() - 0.5) * 0.25);
    const byTY = [...Array(n).keys()].sort((a, b) => P[b].y - P[a].y);
    const tOf = new Int32Array(n); byHeight.forEach((d, k) => tOf[d] = byTY[k]);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) { this.G[k][i] = gx[i][k]; this.S[k][i] = sp[sOf[i]][k]; }
      const p = P[tOf[i]]; this.Tg[0][i] = p.x; this.Tg[1][i] = p.y; this.Tg[2][i] = 0; this.B[i] = p.b;
      this.d1[i] = Math.abs(gx[i][0]) / 74 * 0.8 + r() * 0.2;                                  // the middle takes off first
      this.d2[i] = r() * 0.55 + Math.min(1, Math.hypot(p.x, p.y - PB - PH / 2) / 60) * 0.45 + (p.name ? T.nameLag / T.morphSpread : 0);
      this.ph[i] = r() * TAU; this.col[i] = (r() * FLIGHT.length) | 0; this.wc[i] = (r() * WARM.length) | 0;
      this.on[i] = (gx[i][0] + 74) / 148;                                                     // lights come on left to right
    }
    this.fw = []; this.nextFw = T.fireworks; this.t = 0; this.ended = false; this._frame();
  }
  _frame() {   // the push-in after the face forms: fit the picture and the name to ~84% of the screen height (and 90% of the width)
    if (!this.n) return;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < this.n; i++) { const p = this.project(this.Tg[0][i], this.Tg[1][i], 0); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    this.zoomAt = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }; this.zoomTo = clamp(Math.min(this.H * 0.84 / (y1 - y0), this.W * 0.9 / (x1 - x0)), 1, 1.6);
  }
  play(at = 0) { this._lt = at; this.t = at; this.playing = true; this.ended = false; this.fw = []; this.nextFw = T.fireworks; this._last = performance.now(); this.lg.clearRect(0, 0, this.W, this.H); this.fg.clearRect(0, 0, this.W, this.H); }
  pause() { this.playing = false; }

  _pos(i, t, o) {   // where drone i is at time t (o = [x, y, z]), and how far it is into the morph (0..1)
    const sa = (t - T.lift) * 0.5, ca = Math.cos(sa), sn = Math.sin(sa), tilt = 0.35;
    let ux = this.S[0][i], uy = this.S[1][i], uz = this.S[2][i];
    const rx = ux * ca + uz * sn, rz = -ux * sn + uz * ca, ry = uy * Math.cos(tilt) - rz * Math.sin(tilt), rz2 = uy * Math.sin(tilt) + rz * Math.cos(tilt);
    const breathe = 1 + 0.04 * Math.sin(t * 2.2 + uy * 3);
    const sx = rx * SPH.r * breathe, sy = SPH.y + ry * SPH.r * breathe, sz = rz2 * SPH.r * breathe;
    const t1 = T.lift + this.d1[i] * T.liftSpread, t2 = T.sphereEnd + this.d2[i] * T.morphSpread;
    if (t < t1) { o[0] = this.G[0][i]; o[1] = this.G[1][i]; o[2] = this.G[2][i]; return 0; }
    if (t < t1 + T.liftDur) {
      const k = (t - t1) / T.liftDur, ky = easeOut(Math.min(1, k * 1.2)), kx = easeIO(k), sw = Math.sin(k * Math.PI);
      o[0] = lerp(this.G[0][i], sx, kx) + sw * 10 * Math.sin(this.ph[i] + k * 5); o[1] = lerp(this.G[1][i], sy, ky); o[2] = lerp(this.G[2][i], sz, kx) + sw * 10 * Math.cos(this.ph[i] + k * 4);
      return 0;
    }
    if (t < t2) { o[0] = sx; o[1] = sy; o[2] = sz; return 0; }
    const tx = this.Tg[0][i], ty = this.Tg[1][i];
    if (t < t2 + T.morphDur) {
      const k = (t - t2) / T.morphDur, e = easeIO(k), sw = Math.sin(k * Math.PI);
      o[0] = lerp(sx, tx, e) + sw * 6 * Math.sin(this.ph[i] * 3 + k * 6); o[1] = lerp(sy, ty, e) + sw * 5 * Math.cos(this.ph[i] * 2 + k * 5); o[2] = lerp(sz, 0, e) - sw * 22;
      return e;
    }
    o[0] = tx + 0.05 * Math.sin(t * 1.1 + this.ph[i]); o[1] = ty + 0.05 * Math.cos(t * 1.3 + this.ph[i]); o[2] = 0.2 * Math.sin(t * 0.9 + this.ph[i]);   // holding still, like real show drones
    return 1;
  }

  step(t) { this.manual = true; this.playing = true; this.t = t; this.draw(t); }   // frame-exact rendering (tests, captures)
  _tick(now) {
    requestAnimationFrame(this._tick);
    if (this.manual) return;
    if (this.playing) {   // fast (for filming the reel): the build-up at the reference's pace, easing back to real time as the face lands
      const f = this.fast || 1, sp = this.t < T.flash - 1.2 ? f : this.t < T.flash ? lerp(f, 1, (this.t - T.flash + 1.2) / 1.2) : 1;
      this.t += Math.min(0.05, (now - (this._last || now)) / 1000) * this.speed * sp;
    }
    this._last = now; this.draw(this.t);
    if (this.playing && !this.ended && this.t >= T.end) { this.ended = true; this.onend && this.onend(); }
  }
  draw(t) {
    const g = this.g, lg = this.lg, W = this.W, H = this.H, o = [0, 0, 0];
    lg.globalCompositeOperation = 'destination-out'; lg.fillStyle = `rgba(0,0,0,${this.playing ? 0.42 : 1})`; lg.fillRect(0, 0, W, H);
    lg.globalCompositeOperation = 'lighter';
    const flash = 1 + 0.35 * Math.exp(-Math.pow((t - T.flash) / 0.35, 2));     // everyone brightens once the face is formed
    for (let i = 0; i < this.n; i++) {
      const m = this._pos(i, t, o), p = this.project(o[0], o[1], o[2]);
      if (p.s <= 0) continue;
      let a;
      const grounded = t < T.lift + this.d1[i] * T.liftSpread;
      if (grounded) a = clamp((t - T.lightUp - this.on[i] * 0.9) / 0.12, 0, 1) * 0.14;   // on the ground: dim, small
      else a = 0.95;
      const tw = m >= 1 ? 0.93 + 0.07 * Math.sin(t * 3.1 + this.ph[i] * 7) : 0.82 + 0.18 * Math.sin(t * 3.1 + this.ph[i] * 7);
      const rad = (grounded ? 0.5 : 1) * Math.max(2 * this.dpr, lerp(0.95, 0.52 * this.dot, m) * p.s);   // the picture: crisp dots with dark space between
      if (m < 1) { lg.globalAlpha = a * (1 - m) * tw; lg.drawImage(this.spF[(this.col[i] + ((t * 0.8) | 0)) % FLIGHT.length], p.x - rad, p.y - rad, rad * 2, rad * 2); }
      if (m > 0) { lg.globalAlpha = clamp(a * m * lerp(0.35, 1, this.B[i]) * tw * flash, 0, 1); lg.drawImage(this.spW[this.wc[i]], p.x - rad, p.y - rad, rad * 2, rad * 2); }
    }
    lg.globalAlpha = 1; lg.globalCompositeOperation = 'source-over';
    this._fireworks(t);
    const zk = easeIO(clamp((t - T.flash + 0.3) / 2.8, 0, 1)), z = lerp(1, this.zoomTo || 1, zk), c0 = this.zoomAt || { x: W / 2, y: H / 2 };
    const zx = lerp(c0.x, W / 2, zk), zy = lerp(c0.y, H / 2, zk);   // the face drifts to the middle as the camera pushes in
    g.setTransform(z, 0, 0, z, zx - z * c0.x, zy - z * c0.y);
    g.globalCompositeOperation = 'source-over'; g.drawImage(this.bg, 0, 0);
    for (const [x, y, ph] of this.blinks) { const v = Math.sin(t * 2.4 + ph); if (v > 0.6) { g.fillStyle = `rgba(255,40,40,${(v - 0.6) * 2})`; g.beginPath(); g.arc(x, y, 1.6 * this.dpr, 0, TAU); g.fill(); } }
    g.globalCompositeOperation = 'lighter'; g.drawImage(this.fwl, 0, 0); g.drawImage(this.layer, 0, 0); g.globalCompositeOperation = 'source-over'; g.setTransform(1, 0, 0, 1, 0, 0);
  }
  _fireworks(t) {
    const fg = this.fg, W = this.W, H = this.H, r = this.rand, u = Math.min(W, H) / 400;
    fg.globalCompositeOperation = 'destination-out'; fg.fillStyle = 'rgba(0,0,0,0.16)'; fg.fillRect(0, 0, W, H); fg.globalCompositeOperation = 'lighter';
    if (this.playing && t >= this.nextFw) {   // a rocket from the city, to one side of the portrait
      const side = r() < 0.5 ? -1 : 1, x = W / 2 + side * W * (0.3 + r() * 0.17), top = this.ground - (0.25 + r() * 0.4) * (this.ground);
      this.fw.push({ kind: 0, x, y: this.ground, vy: -(this.ground - top) / 0.85, top, col: (r() * FW.length) | 0, t0: t });
      this.nextFw = t + 0.45 + r() * 0.75;
    }
    const dt = clamp(t - (this._lt ?? t), 0, 0.05), keep = []; this._lt = t;
    for (const f of this.fw) {
      if (f.kind === 0) {
        f.y += f.vy * dt;
        for (let q = 0; q < 4; q++) { const s2 = (2.2 - q * 0.4) * u; fg.globalAlpha = 0.7 - q * 0.15; fg.drawImage(this.spX[5], f.x - s2, f.y - s2 - f.vy * dt * q * 0.6, s2 * 2, s2 * 2); }
        if (f.y <= f.top) {
          const n = 60 + ((r() * 40) | 0), sp = (70 + r() * 70) * u, c2 = r() < 0.4 ? (r() * FW.length) | 0 : f.col;
          for (let k = 0; k < n; k++) { const a = k / n * TAU + r() * 0.1, v = sp * (0.6 + r() * 0.5); keep.push({ kind: 1, x: f.x + Math.cos(a) * v * 0.04, y: f.y + Math.sin(a) * v * 0.04, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1.3 + r() * 0.6, age: 0, col: k % 3 ? f.col : c2 }); }
        } else keep.push(f);
      } else {
        f.age += dt; if (f.age > f.life) continue;
        f.vx *= 0.975; f.vy = f.vy * 0.975 + 38 * u * dt; f.x += f.vx * dt; f.y += f.vy * dt;
        const a = (1 - f.age / f.life) * clamp(f.age / 0.08, 0.25, 1), s = (3.4 + 2 * a) * u;
        fg.globalAlpha = a * (0.75 + 0.25 * Math.sin(f.age * 40 + f.x)); fg.drawImage(this.spX[f.col], f.x - s, f.y - s, s * 2, s * 2); keep.push(f);
      }
    }
    this.fw = keep; fg.globalAlpha = 1; fg.globalCompositeOperation = 'source-over';
  }
}
