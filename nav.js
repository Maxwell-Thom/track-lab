// Moving around, the way phone maps do it, because that is what hands already know:
//   one finger      slides the layout; what you grabbed stays under your finger, in every direction
//   two fingers     pinch to zoom, twist to spin (both about the spot between them), up or down together to tilt
//   double tap      zooms in there; tap with two fingers zooms out; double tap and hold, then slide, zooms one-handed
//   mouse           drag slides, right-drag spins and tilts, wheel zooms; a trackpad slides with two fingers
// The layout can never be pushed out of sight.
import * as THREE from 'three';
const UP = new THREE.Vector3(0, 1, 0), DEG = Math.PI / 180;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const ease = t => 1 - Math.pow(1 - t, 3);
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

export class Nav {
  // o: change() the view moved, start() a hand is on it, tap(x, y), rect() the clear part of the screen, grab(x, y) is there a lever to take hold of (then pull, let), floor() its height, box() the layout, all in world units
  constructor(cam, el, o) {
    Object.assign(this, { cam, el, o, target: new THREE.Vector3(), enabled: true, flat: false, pts: new Map(), g: null, slide: null, anim: null, last: null, min: 110, far: 9000, lowest: 80 * DEG });
    this.was = [new THREE.Vector3(NaN), new THREE.Vector3(NaN)]; this.time = performance.now();
    const on = (n, f, opt) => el.addEventListener(n, f, opt);
    on('pointerdown', e => this.down(e)); on('pointermove', e => this.moveTo(e)); on('pointerup', e => this.up(e)); on('pointercancel', e => this.up(e, true));
    on('contextmenu', e => e.preventDefault());
    on('click', e => { if (this.dragged) { e.stopPropagation(); e.preventDefault(); } }, true);              // a drag that began on an arrow is not a press of the arrow
    on('wheel', e => this.wheel(e), { passive: false });
  }

  // ---------------------------------------------------------------- the camera
  sync() { this.cam.up.copy(UP); this.cam.lookAt(this.target); this.cam.updateMatrixWorld(true); }
  dist() { return this.cam.position.distanceTo(this.target); }
  polar() { const v = this.cam.position.clone().sub(this.target); return Math.acos(clamp(v.y / v.length(), -1, 1)); }
  level() { return this.o.floor() + 15; }
  under(x, y, h = this.level()) {                  // the spot on the table under a screen point; near the horizon it stops at a sensible distance
    const c = this.cam.position, d = new THREE.Vector3(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2, .5).unproject(this.cam).sub(c).normalize(), max = 3.2 * this.dist();
    const t = d.y < -1e-3 ? Math.min((h - c.y) / d.y, max) : max; return c.clone().addScaledVector(d, Math.max(t, 1)).setY(h);
  }
  mid() { const r = this.o.rect(); return [(r.l + r.r) / 2, (r.t + r.b) / 2]; }
  rebase() {                                       // the point looked at, back on the table: the picture does not change
    const c = this.cam.position, d = this.target.clone().sub(c).normalize(), h = this.level(); if (d.y > -0.05) return;
    this.target.copy(c).addScaledVector(d, Math.max(40, (h - c.y) / d.y));
  }
  shift(v) { this.cam.position.add(v); this.target.add(v); this.sync(); }
  pan(x0, y0, x1, y1) { this.shift(this.under(x0, y0).sub(this.under(x1, y1)).setY(0)); this.stay(); }
  zoom(A, f) {
    this.rebase(); const d = this.dist(); f = clamp(d * f, this.min, this.reach()) / d;
    this.cam.position.sub(A).multiplyScalar(f).add(A); this.target.sub(A).multiplyScalar(f).add(A); this.sync(); this.stay();
  }
  about(A, axis, ang) { for (const p of [this.cam.position, this.target]) p.sub(A).applyAxisAngle(axis, ang).add(A); this.sync(); }
  spin(A, ang) { this.about(A, UP, ang); this.stay(); }
  tilt(ang) {                                      // + towards the horizon
    if (this.flat) return; const p = this.polar(), a = clamp(p + ang, 3 * DEG, this.lowest) - p; if (Math.abs(a) < 1e-5) return;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.cam.quaternion).setY(0).normalize(); this.about(this.under(...this.mid()), right, a);
  }
  reach() { const s = this.o.box().getSize(new THREE.Vector3()); return Math.min(this.far, 700 + 1.9 * Math.hypot(s.x, s.z) / 2 / (Math.tan(this.cam.fov * DEG / 2) * Math.min(1, this.cam.aspect))); }
  stay() {                                         // the middle of the view stays over the layout, so it can't get lost
    const p = this.under(...this.mid()), b = this.o.box(), m = 130, q = new THREE.Vector3(clamp(p.x, b.min.x - m, b.max.x + m), p.y, clamp(p.z, b.min.z - m, b.max.z + m));
    q.sub(p); if (q.lengthSq() > .01) this.shift(q);
  }

  // ---------------------------------------------------------------- hands
  halt() { this.slide = null; this.anim = null; }
  down(e) {
    if (this.o.grab && this.hand === undefined && !this.pts.size && !e.target.closest('button') && e.button === 0 && this.o.grab(e.clientX, e.clientY)) { this.hand = e.pointerId; this.dragged = true; this.halt(); try { this.el.setPointerCapture(e.pointerId); } catch (x) { } return; }      // a lever, not the view
    if (!this.enabled) return;
    if (e.pointerType === 'mouse' && this.pts.size) return;
    const p = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: e.timeStamp, btn: !!e.target.closest('button'), trail: [] };
    if (!this.pts.size) { this.dragged = false; this.most = 0; }
    this.pts.set(e.pointerId, p); this.most = Math.max(this.most, this.pts.size); if (!p.btn || this.pts.size > 1) { this.halt(); this.o.start(); }
    if (this.pts.size === 1) {
      const l = this.last, again = l && p.t - l.t < 330 && Math.hypot(p.x - l.x, p.y - l.y) < 38 && !p.btn;
      this.g = { kind: 'one', mode: null, again, orbit: e.pointerType === 'mouse' && (e.button !== 0 || e.shiftKey || e.ctrlKey), x: p.x, y: p.y };
    } else if (this.pts.size === 2) this.two();
    else this.g = null;
  }
  two() { const [a, b] = [...this.pts.values()]; a.x0 = a.x; a.y0 = a.y; b.x0 = b.x; b.y0 = b.y; this.g = { kind: 'two', mode: null, t: performance.now(), turned: 0, ...this.pair() }; }
  pair() { const [a, b] = [...this.pts.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(20, Math.hypot(b.x - a.x, b.y - a.y)), a: Math.atan2(b.y - a.y, b.x - a.x) }; }
  moveTo(e) {
    if (e.pointerId === this.hand) return this.o.pull(e.clientX, e.clientY);
    const p = this.pts.get(e.pointerId); if (!p) return; p.x = e.clientX; p.y = e.clientY; const now = e.timeStamp; p.trail.push([now, p.x, p.y]); while (p.trail.length > 2 && now - p.trail[0][0] > 90) p.trail.shift();
    if (!this.dragged && Math.hypot(p.x - p.x0, p.y - p.y0) > 7) { this.dragged = true; if (p.btn) { this.halt(); this.o.start(); } for (const id of this.pts.keys()) try { this.el.setPointerCapture(id); } catch (x) { } }
    this.o.change();                               // worked out once a frame, when every finger has reported
  }
  step() {                                         // what the fingers did since the last frame
    const g = this.g; if (!g || !this.pts.size) return;
    if (g.kind === 'one') {
      const p = this.pts.values().next().value; if (!g.mode) { const m = Math.hypot(p.x - p.x0, p.y - p.y0); if (m <= 7) return; g.mode = g.orbit ? 'orbit' : g.again ? 'zoom' : 'pan'; g.x = p.x0 + (p.x - p.x0) * 7 / m; g.y = p.y0 + (p.y - p.y0) * 7 / m; g.at = this.under(p.x0, p.y0); }
      const dx = p.x - g.x, dy = p.y - g.y; if (!dx && !dy) return;
      if (g.mode === 'pan') this.pan(g.x, g.y, p.x, p.y); else if (g.mode === 'zoom') this.zoom(g.at, Math.exp(-dy * .008)); else { this.spin(this.under(...this.mid()), -dx * .4 * DEG); this.tilt(-dy * .3 * DEG); }
      g.x = p.x; g.y = p.y; return;
    }
    const n = this.pair(), [a, b] = [...this.pts.values()];
    if (!g.mode) {
      const ma = [a.x - a.x0, a.y - a.y0], mb = [b.x - b.x0, b.y - b.y0], far = Math.max(Math.hypot(...ma), Math.hypot(...mb)), near = Math.min(Math.hypot(...ma), Math.hypot(...mb)); if (far < 8) return;
      const upright = m => Math.abs(m[1]) > 1.7 * Math.abs(m[0]), beside = Math.abs(Math.cos(g.a)) > .5;
      if (near < 5 && far < 18) return;            // wait and see what the other finger does
      g.mode = !this.flat && beside && upright(ma) && upright(mb) && ma[1] * mb[1] > 0 && near > .45 * far ? 'tilt' : 'free'; if (far < 24) return Object.assign(g, n);
    }
    if (g.mode === 'tilt') this.tilt(-(n.y - g.y) * .32 * DEG);
    else {
      this.pan(g.x, g.y, n.x, n.y); const A = this.under(n.x, n.y); this.zoom(A, g.d / n.d);
      let t = n.a - g.a; if (t > Math.PI) t -= 2 * Math.PI; if (t < -Math.PI) t += 2 * Math.PI;
      if (g.twist) this.spin(this.under(n.x, n.y), t); else { g.turned += t; if (Math.abs(g.turned) > 8 * DEG) g.twist = true; }       // a pinch is never quite straight: spin only on purpose
    }
    Object.assign(g, n);
  }
  up(e, lost) {
    if (e.pointerId === this.hand) { this.hand = undefined; return this.o.let(); }
    const p = this.pts.get(e.pointerId); if (!p) return; this.step(); const g = this.g, now = e.timeStamp; this.pts.delete(e.pointerId);
    if (this.pts.size === 1 && this.most === 2) {                                                              // one finger left: it goes on sliding
      if (g && g.kind === 'two' && !g.mode && now - g.t < 280) this.tap2 = { x: g.x, y: g.y };
      const q = this.pts.values().next().value; q.x0 = q.x; q.y0 = q.y; q.trail = []; this.g = { kind: 'one', mode: null, after: true, x: q.x, y: q.y }; return;
    }
    if (this.pts.size) return; this.g = null; if (lost || !g) { this.tap2 = null; return; }
    if (this.tap2) { const t = this.tap2; this.tap2 = null; if (!g.mode) return this.glide(t.x, t.y, 1.8); }
    if (g.mode === 'pan') {
      const [a, b] = [p.trail[0], p.trail[p.trail.length - 1]], dt = b && now - b[0] < 60 ? b[0] - a[0] : 0; if (dt > 12 && !calm.matches) { const v = [(b[1] - a[1]) / dt, (b[2] - a[2]) / dt], s = Math.hypot(...v); if (s > .12) { const k = Math.min(1, 3.2 / s); this.slide = { x: p.x, y: p.y, vx: v[0] * k, vy: v[1] * k }; this.o.change(); } }
      return;
    }
    if (g.mode || g.after || this.dragged || p.btn || now - p.t > 550 || g.orbit) return;
    if (g.again) { this.last = null; return this.glide(p.x, p.y, 1 / 1.9); }
    this.last = { x: p.x, y: p.y, t: now }; this.o.tap(p.x, p.y);
  }
  wheel(e) {
    e.preventDefault(); if (!this.enabled) return; this.halt(); this.o.start(); const k = e.deltaMode === 1 ? 16 : 1, dy = e.deltaY * k, dx = e.deltaX * k; this.sync();
    if (!e.ctrlKey && !e.deltaMode && (dx || dy % 1 || Math.abs(dy) < 40)) this.pan(e.clientX, e.clientY, e.clientX - dx, e.clientY - dy); else this.zoom(this.under(e.clientX, e.clientY), Math.exp(clamp(dy, -160, 160) * (e.ctrlKey ? .01 : .0018)));
    this.o.change();
  }

  // ---------------------------------------------------------------- moves with an end
  play(dur, f) { this.halt(); this.o.start(); if (calm.matches) dur = 1; this.anim = { t0: performance.now(), dur, k: 0, f }; this.o.change(); }
  glide(x, y, f) { this.sync(); const A = this.under(x, y); this.play(320, s => this.zoom(A, Math.exp(Math.log(f) * s))); }
  turn(deg) { this.sync(); const A = this.under(...this.mid()); this.play(420, s => this.about(A, UP, deg * DEG * s)); }

  update() {                                       // once a frame, before drawing
    const now = performance.now(), dt = Math.min(40, now - this.time); this.time = now;
    if (this.enabled) {
      if (this.g || this.slide || this.anim) this.sync();
      this.step();
      if (this.slide) { const s = this.slide; this.pan(s.x, s.y, s.x + s.vx * dt, s.y + s.vy * dt); const k = Math.exp(-dt / 240); s.vx *= k; s.vy *= k; if (Math.hypot(s.vx, s.vy) < .015) this.slide = null; }
      if (this.anim) { const a = this.anim, t = clamp((now - a.t0) / a.dur, 0, 1), k = ease(t); a.f(k - a.k); a.k = k; if (t >= 1) this.anim = null; }
    }
    const [c, t] = this.was; if (c.equals(this.cam.position) && t.equals(this.target)) return;
    c.copy(this.cam.position); t.copy(this.target); this.sync(); this.o.change();
  }
}

// The web page itself never zooms: no pinch, no double tap, anywhere. (iPhones ignore user-scalable=no; the
// stylesheet's touch-action does most of it, this catches the rest.)
export function pinPage() {
  const no = e => e.preventDefault(), opt = { passive: false };
  for (const n of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick']) document.addEventListener(n, no, opt);
  document.addEventListener('touchmove', e => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, opt);
}
