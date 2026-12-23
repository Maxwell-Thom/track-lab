// The 3D view: pieces, camera, picking, ghosts and the test run. Draws only when something changes, so an idle
// phone stays cool.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Nav } from '#nav';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

const FIL = { blue: '#1E5AC8', black: '#2b2e34', green: '#1C7846', white: '#e9e9e4' };
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const ease = t => 1 - Math.pow(1 - t, 3);

export class View {
  constructor(canvas, insets) {
    this.canvas = canvas; this.insets = insets; this.objs = new Map(); this.tpl = new Map(); this.tweens = new Set(); this.dirty = true; this.onFrame = null; this.planMode = false;
    this.scene = new THREE.Scene(); this.world = new THREE.Group(); this.world.rotation.x = -Math.PI / 2; this.scene.add(this.world);       // engine z-up -> y-up
    this.group = new THREE.Group(); this.ghostGroup = new THREE.Group(); this.carGroup = new THREE.Group(); this.clipGroup = new THREE.Group(); this.world.add(this.group, this.ghostGroup, this.carGroup, this.clipGroup);
    this.world.updateMatrixWorld(true);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b2a6, 0.75));
    const sun = this.sun = new THREE.DirectionalLight(0xfff6ea, 2.2); sun.castShadow = true; sun.shadow.bias = -0.0002; this.scene.add(sun, sun.target);
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.18 })); this.floor.rotation.x = -Math.PI / 2; this.floor.receiveShadow = true;
    this.grid = new THREE.GridHelper(1, 1, 0xc4cad3, 0xd5dae1); this.scene.add(this.floor);
    this.camera = new THREE.PerspectiveCamera(36, 1, 4, 60000); this.camera.position.set(600, 700, 900);
    this.controls = new Nav(this.camera, canvas.parentElement, {
      change: () => { this.dirty = true; }, start: () => { this.stopCam(); this.touched = (this.touched || 0) + 1; }, tap: (x, y) => this.onTap && this.onTap(x, y), grab: (x, y) => this.onGrab && this.onGrab(x, y), pull: (x, y) => this.onPull(x, y), let: () => this.onLet(), rect: () => this.rect(),
      floor: () => this.layout && this.layout.pieces.length ? this.layout.floor() : 0, box: () => this.worldBox(),
    });
    this.gltf = new GLTFLoader(); this.mats = {}; this.setUp(canvas);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.shadows(); }); addEventListener('pageshow', () => this.shadows());
    addEventListener('resize', () => this.resize()); this.resize();
    const loop = now => { requestAnimationFrame(loop); this.frame(now); }; requestAnimationFrame(loop);
  }
  // A phone can take the graphics memory back at any time (another app, low battery). The page then keeps its last picture
  // and nothing that is drawn after that shows. So the renderer can be made again, on a canvas of its own, as often as needed.
  setUp(canvas) {
    let r; try { r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch (e) { return false; }
    const poor = this.lost > 1, small = matchMedia('(pointer: coarse)').matches || r.capabilities.maxTextureSize < 8192;       // a phone gets a shadow of a quarter of the memory; it is as sharp as its screen
    this.renderer = r; this.canvas = canvas; this.SM = poor ? 1024 : small ? 2048 : 4096;
    r.setPixelRatio(Math.min(devicePixelRatio, poor ? 1.5 : 2)); r.toneMapping = THREE.NeutralToneMapping;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.shadowMap.autoUpdate = false;
    this.scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture; this.scene.environmentIntensity = 0.5;
    const s = this.sun.shadow; s.mapSize.set(this.SM, this.SM); if (s.map) { s.map.dispose(); s.map = null; }
    canvas.addEventListener('webglcontextlost', e => e.preventDefault()); return true;
  }
  alive(now) {                                   // is there still something to draw on? If not, make it again
    const r = this.renderer; if (!r) return false; if (!r.getContext().isContextLost()) return true;
    if (document.hidden || now < (this.again || 0)) return false; this.lost = (this.lost || 0) + 1; this.again = now + 700;
    const old = r.domElement, c = old.cloneNode(false); if (!this.setUp(c)) return false; old.replaceWith(c); try { r.dispose(); } catch (e) { }
    for (const k in this.mats) this.mats[k].needsUpdate = true; this.floor.material.needsUpdate = true; this.resize(); if (this.layout) this.lights(); this.shadows(); return true;
  }
  resize() { const w = innerWidth, h = innerHeight; if (this.renderer) this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.dirty = true; }
  tween(dur, step, done, tag) { if (calm.matches) dur = 1; const t = { t0: performance.now(), dur, step, done, tag }; this.tweens.add(t); return t; }
  stopCam() { for (const t of this.tweens) if (t.tag === 'cam') this.tweens.delete(t); }
  frame(now) {                                   // one part that fails must never stop the picture
    const go = f => { try { f(); } catch (e) { console.error(e); } };
    for (const t of [...this.tweens]) { const k = Math.min(1, Math.max(0, (now - t.t0) / t.dur)); if (k >= 1) this.tweens.delete(t); go(() => { t.step(ease(k)); if (k >= 1 && t.done) t.done(); }); this.dirty = true; }
    if (this.run) { go(() => this.stepRun(now)); this.dirty = true; }
    go(() => { if (this.onTick && this.onTick(Math.min(.05, (now - (this.ticked || now)) / 1000), now)) this.dirty = true; }); this.ticked = now;
    this.controls.update(); const alive = this.alive(now);
    if (!this.dirty) return; this.dirty = false;
    go(() => this.onFrame && this.onFrame());
    if (alive) this.renderer.render(this.scene, this.camera); else if (this.renderer) this.dirty = true;
  }
  // what no layout on the screen uses gives its graphics memory back; it is sent again when it is needed
  tidy() { const used = new Set(); for (const o of this.objs.values()) used.add(o.userData.eid); for (const g of this.ghostGroup.children) used.add(g.userData.eid); for (const [id, p] of this.tpl) if (!used.has(id)) p.then(t => t.traverse(m => m.isMesh && m.geometry.dispose()), () => { }); }

  // ---------------------------------------------------------------- pieces
  mat(col) { return this.mats[col] ||= new THREE.MeshStandardMaterial({ color: FIL[col] || '#999', roughness: col === 'white' ? .75 : .55, metalness: 0 }); }
  template(e) {
    if (!this.tpl.has(e.id)) this.tpl.set(e.id, this.gltf.loadAsync('catalog/' + e.mesh).then(gl => {
      const grp = new THREE.Group();
      gl.scene.traverse(o => {
        if (!o.isMesh) return;
        const nm = /^([a-z]+)(?:~(\d+))?/.exec(o.name || '') || [], col = FIL[nm[1]] ? nm[1] : (e.colours[0] || 'white');
        o.updateWorldMatrix(true, false); const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); g.deleteAttribute('color');
        // rock, trees and water print as flat facets and are shown as flat facets; round shapes are smoothed across
        // the tiny steps of their mesh only. Nothing else is changed: this is the print file's own surface.
        const m = new THREE.Mesh(toCreasedNormals(g, THREE.MathUtils.degToRad((e.faceted || []).includes(col) ? 0.5 : 14)), this.mat(col)); m.name = col; if (nm[2] !== undefined) m.userData.j = +nm[2]; grp.add(m);
      });
      if (e.mech) this.pose(grp, this.mechs[e.id], null); return grp;
    }, x => { this.tpl.delete(e.id); throw x; }));
    return this.tpl.get(e.id);
  }
  async sync(layout, fresh = []) {
    this.layout = layout; const n = this.syncN = (this.syncN || 0) + 1; let short = false;
    const keep = new Set(layout.pieces.map(p => p.uid));
    for (const [u, o] of this.objs) if (!keep.has(u)) { this.group.remove(o); this.objs.delete(u); }
    await Promise.all(layout.pieces.map(async pc => {
      const e = layout.e(pc); let o = this.objs.get(pc.uid);
      if (!o || o.userData.eid !== e.id) {
        const tpl = await this.template(e).catch(() => null); if (!tpl) { short = true; return; } if (!layout.get(pc.uid) || this.layout !== layout) return;
        const was = this.objs.get(pc.uid); if (was && was.userData.eid === layout.e(layout.get(pc.uid)).id) o = was;
        else {
          if (was) this.group.remove(was);
          o = tpl.clone(true); o.userData = { uid: pc.uid, eid: e.id };
          o.traverse(m => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; m.userData.uid = pc.uid; } });
          o.matrixAutoUpdate = false; this.group.add(o); this.objs.set(pc.uid, o); if (e.mech && this.onMech) this.onMech(pc.uid);
        }
      }
      const cur = layout.get(pc.uid); if (!cur) return;
      const M = layout.matrix(cur), k = fresh.indexOf(pc.uid);
      if (k >= 0 && !o.userData.dropped) {
        o.userData.dropped = true; const up = new THREE.Matrix4(); const t0 = performance.now() + k * 90; o.visible = k === 0;
        const t = this.tween(260, s => { o.visible = performance.now() >= t0; up.makeTranslation(0, 0, 46 * (1 - s)); o.matrix.copy(up.multiply(layout.get(pc.uid) ? layout.matrix(layout.get(pc.uid)) : M)); o.matrixWorldNeedsUpdate = true; }, () => this.shadows()); t.t0 = t0;
      } else { o.matrix.copy(M); o.matrixWorldNeedsUpdate = true; }
    }));
    if (n !== this.syncN) return; this.miss = short ? (this.miss || 0) + 1 : 0; if (short && this.miss < 8) setTimeout(() => n === this.syncN && this.sync(layout), 600 * this.miss);      // no signal for a moment: ask again
    this.mark(this.sel, this.bad, this.planned); this.lights(); this.clips(layout); if (this.tpl.size > 60) this.tidy();
  }
  mark(sel, bad, plan = false) {                 // plan: pieces that would be new, in plain orange whatever they are made of
    this.sel = sel; this.bad = bad; this.planned = plan;
    for (const [u, o] of this.objs) {
      const st = (sel instanceof Set ? sel.has(u) : u === sel) ? (plan ? 3 : 1) : (bad && bad.has(u)) ? 2 : 0; if (o.userData.st === st) continue; o.userData.st = st;
      o.traverse(m => { if (!m.isMesh) return; const base = this.mat(m.name); if (!st) { m.material = base; return; } const k = m.name + st; m.material = this.mats[k] ||= st === 3 ? Object.assign(base.clone(), { color: base.color.clone().lerp(new THREE.Color(0xE8590C), .82) }) : Object.assign(base.clone(), { emissive: new THREE.Color(st === 1 ? 0xf26a1b : 0xe09a00), emissiveIntensity: st === 1 ? .38 : .3 }); });
    }
    this.dirty = true;
  }
  // moving parts: put every joint where the simulation says (qs[joint]; null: as the catalogue shows it)
  joint(s, q) {
    const a = new THREE.Vector3(...s.axis), p = s.pivot; if (s.kind === 'slide') return new THREE.Matrix4().makeTranslation(a.x * q, a.y * q, a.z * q);
    let up = 0; if (s.lift) { const [every, high, near] = s.lift, d = Math.abs((((q % every) + every * 1.5) % every) - every / 2); up = high * Math.min(1, d / near); }      // a turntable rides up a little between two stops
    return new THREE.Matrix4().makeTranslation(p[0] + a.x * up, p[1] + a.y * up, p[2] + a.z * up).multiply(new THREE.Matrix4().makeRotationAxis(a, THREE.MathUtils.degToRad(q))).multiply(new THREE.Matrix4().makeTranslation(-p[0], -p[1], -p[2]));
  }
  pose(o, spec, qs) {
    if (!o || !spec) return; const T = spec.joints.map((s, i) => this.joint(s, qs ? qs[i] : s.show));
    o.traverse(m => { if (m.isMesh && m.userData.j !== undefined) { m.matrixAutoUpdate = false; m.matrix.copy(T[m.userData.j]); m.matrixWorldNeedsUpdate = true; } }); this.shadows();
  }
  shape(uid, poses) {                            // a few hundred points on the piece, its moving parts at every one of these poses
    const o = this.objs.get(uid), out = [], n = []; o.updateMatrixWorld(true); o.traverse(m => m.isMesh && n.push(m));
    for (const m of n) { const a = m.geometry.attributes.position, st = Math.max(1, Math.floor(a.count / 160)), T = m.userData.j === undefined ? [m.matrix] : poses[m.userData.j]; for (let i = 0; i < a.count; i += st) { const p = new THREE.Vector3().fromBufferAttribute(a, i); for (const q of T) out.push(p.clone().applyMatrix4(q).applyMatrix4(o.matrixWorld)); } }
    return out;
  }
  hold(uid, x, y) {                              // is there a moving part under (or right beside) the finger? -> { joint, point in the piece's own frame }
    const o = this.objs.get(uid); if (!o) return null; const ms = []; o.traverse(m => { if (m.isMesh && m.userData.j !== undefined) ms.push(m); }); const ray = new THREE.Raycaster();
    for (const r of [0, 14, 26]) for (let k = 0; k < (r ? 8 : 1); k++) {
      const px = x + r * Math.cos(k * Math.PI / 4), py = y + r * Math.sin(k * Math.PI / 4); ray.setFromCamera(new THREE.Vector2(px / innerWidth * 2 - 1, 1 - py / innerHeight * 2), this.camera);
      const h = ray.intersectObjects(ms, false)[0]; if (!h) continue; const all = r === 0 && ray.intersectObject(o, true)[0]; if (all && all.object !== h.object && all.distance < h.distance - 1) continue;
      return { j: h.object.userData.j, p: h.object.worldToLocal(h.point.clone()) };
    }
    return null;
  }
  shadows() { if (this.renderer) this.renderer.shadowMap.needsUpdate = true; this.dirty = true; }
  box() { const L = this.layout, b = L && L.pieces.length ? L.box() : new THREE.Box3(new THREE.Vector3(-150, -150, 0), new THREE.Vector3(150, 150, 60)); return b; }
  worldBox() { if (this.wbL !== this.layout || this.wbN !== this.syncN) { this.wbL = this.layout; this.wbN = this.syncN; this.wb = new THREE.Box3().setFromPoints(this.corners(this.box())); } return this.wb; }
  toWorld(v) { return this.world.localToWorld(v.clone()); }
  corners(b) { const out = []; for (let i = 0; i < 8; i++) out.push(this.toWorld(new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z))); return out; }
  lights() {
    const b = this.box(), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()), R = Math.max(s.x, s.y, 400) * 0.75 + 200;
    const C = this.toWorld(new THREE.Vector3(c.x, c.y, b.min.z)), sun = this.sun;
    this.floor.position.set(C.x, C.y - 0.15, C.z); this.floor.scale.setScalar(R * 6);          // the floor is where the pieces stand
    sun.position.set(C.x + R * .6, C.y + R * 1.6, C.z + R * .8); sun.target.position.copy(C); sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
    const view = new THREE.Matrix4().lookAt(sun.position, C, new THREE.Vector3(0, 1, 0)).setPosition(sun.position).invert(), lb = new THREE.Box3();
    for (const p of this.corners(b)) lb.expandByPoint(p.applyMatrix4(view));
    const sc = sun.shadow.camera, m = 20; sc.left = lb.min.x - m; sc.right = lb.max.x + m; sc.bottom = lb.min.y - m; sc.top = lb.max.y + m; sc.near = Math.max(1, -lb.max.z - 60); sc.far = -lb.min.z + 60; sc.updateProjectionMatrix();
    sun.shadow.normalBias = 1.6 * Math.max(sc.right - sc.left, sc.top - sc.bottom) / this.SM; this.shadows();
  }
  // the clips between road pieces: one at every joint, put there by itself, as it will be on the floor
  async clips(layout) {
    const e = this.catalogue?.pieces.find(p => p.type === 'part'), n = this.clipN = (this.clipN || 0) + 1; if (!e) return; const at = layout.clips(), tpl = at.length ? await this.template(e) : null; if (n !== this.clipN) return;
    for (const o of this.clipGroup.children) o.dispose(); this.clipGroup.clear(); if (!tpl) return void (this.dirty = true); tpl.traverse(m => { if (!m.isMesh) return; const I = new THREE.InstancedMesh(m.geometry, this.mat(m.name), at.length); at.forEach((M, i) => I.setMatrixAt(i, M)); I.receiveShadow = true; I.frustumCulled = false; this.clipGroup.add(I); }); this.shadows();
  }
  async ghosts(list, color = 0xE8590C, alpha = .26) {      // [{ e, M (with the mirror already in it) }]
    const n = this.ghostN = (this.ghostN || 0) + 1; this.ghostGroup.clear(); this.dirty = true; if (!list || !list.length) return;
    const mat = (this.ghostMats ||= {})[color] ||= new THREE.MeshBasicMaterial({ color, transparent: true, opacity: alpha, depthWrite: false });
    for (const g of list) { const tpl = await this.template(g.e); if (n !== this.ghostN) return; const o = tpl.clone(true); o.traverse(m => { if (m.isMesh) m.material = mat; }); o.matrixAutoUpdate = false; o.matrix.copy(g.M); o.userData = { eid: g.e.id }; this.ghostGroup.add(o); }
    this.world.updateMatrixWorld(true); this.dirty = true;
  }

  // ---------------------------------------------------------------- camera
  screen(v) { const p = this.toWorld(v).project(this.camera); return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight, off: p.z > 1 }; }
  rect() { const i = this.insets(); return { l: 40, r: innerWidth - 40, t: i.top + 44, b: innerHeight - i.bottom - 40 }; }
  move(pos, tgt, dur = 450) {
    const p0 = this.camera.position.clone(), t0 = this.controls.target.clone(); this.stopCam(); this.controls.halt();
    if (!dur) { this.camera.position.copy(pos); this.controls.target.copy(tgt); this.dirty = true; return; }
    this.tween(dur, k => { this.camera.position.lerpVectors(p0, pos, k); this.controls.target.lerpVectors(t0, tgt, k); }, null, 'cam');
  }
  shiftFor(cam, tgt, wp, sx, sy) {               // how far to slide the camera, level with the floor, so that world point wp shows at (sx, sy)
    const c = this.camera.clone(); c.position.copy(cam); c.up.set(0, 1, 0); c.lookAt(tgt); c.updateMatrixWorld(true);
    const far = new THREE.Vector3(sx / innerWidth * 2 - 1, 1 - sy / innerHeight * 2, .5).unproject(c).sub(cam).normalize();
    if (far.y > -0.06) far.y = -0.06;
    return wp.clone().sub(cam.clone().addScaledVector(far, (wp.y - cam.y) / far.y)).setY(0);
  }
  fit(dur = 600, keep = false, box = this.box(), from = null, shape = null) {
    const pts = shape || this.corners(box), bb = new THREE.Box3().setFromPoints(pts), c = bb.getCenter(new THREE.Vector3()), s = bb.getSize(new THREE.Vector3()), r = this.rect(); if (from) { r.t -= 34; r.b += 30; r.l -= 22; r.r += 22; }
    const wide = s.x >= s.z, tall = innerHeight - this.insets().bottom > innerWidth, d = new THREE.Vector3();
    if (from) d.copy(from); else if (this.planMode) d.set(tall === wide ? 0.0008 : 0, 1, tall === wide ? 0 : 0.0008);
    else if (keep) d.copy(this.camera.position).sub(this.controls.target).normalize();
    else { const long = wide ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1), short = wide ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0), far = Math.max(s.x, s.z) > 1.5 * Math.min(s.x, s.z);
      if (tall && far) d.addScaledVector(long, .55).addScaledVector(short, .16).add(new THREE.Vector3(0, .8, 0)); else d.addScaledVector(short, .75).addScaledVector(long, .3).add(new THREE.Vector3(0, .66, 0)); }
    d.normalize();
    const f = d.clone().negate(), right = new THREE.Vector3().crossVectors(f, this.camera.up).normalize(), up = new THREE.Vector3().crossVectors(right, f).normalize();
    const tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2), ty = tv * (r.b - r.t) / innerHeight, tx = tv * this.camera.aspect * (r.r - r.l) / innerWidth;
    let dist = (from ? 70 : 230) / tx; for (const p of pts) { const q = p.clone().sub(c), z = q.dot(f); dist = Math.max(dist, Math.abs(q.dot(right)) / tx - z, Math.abs(q.dot(up)) / ty - z); }
    if (shape) for (let n = 0; n < 4; n++) {      // centre what is seen, not the box round it
      const far = [0, 1].map(k => { const v = pts.map(p => { const q = p.clone().sub(c); return q.dot(k ? up : right) / (dist + q.dot(f)); }); return [Math.min(...v), Math.max(...v)]; });
      c.addScaledVector(right, (far[0][0] + far[0][1]) / 2 * dist).addScaledVector(up, (far[1][0] + far[1][1]) / 2 * dist); dist = Math.max(200, dist * Math.max((far[0][1] - far[0][0]) / 2 / tx, (far[1][1] - far[1][0]) / 2 / ty));
    }
    const cam = c.clone().addScaledVector(d, dist), sh = this.shiftFor(cam, c, c, (r.l + r.r) / 2, (r.t + r.b) / 2);
    this.move(cam.add(sh), c.clone().add(sh), dur);
  }
  follow(v, dur = 420, force = false) {          // slide just enough to keep an engine point in the clear part of the screen
    const p = this.screen(v), r = this.rect(); if (!force && !p.off && p.x > r.l && p.x < r.r && p.y > r.t && p.y < r.b) return;
    const cx = force ? (r.l + r.r) / 2 : Math.min(Math.max(p.x, r.l + (r.r - r.l) * .3), r.r - (r.r - r.l) * .3), cy = force ? (r.t + r.b) / 2 : Math.min(Math.max(p.y, r.t + (r.b - r.t) * .3), r.b - (r.b - r.t) * .3);
    const sh = this.shiftFor(this.camera.position, this.controls.target, this.toWorld(v), p.off ? (r.l + r.r) / 2 : cx, p.off ? (r.t + r.b) / 2 : cy);
    this.move(this.camera.position.clone().add(sh), this.controls.target.clone().add(sh), dur);
  }
  sees(box) { const r = this.rect(), b = box.clone(); return this.corners(b).every(p => { const q = p.project(this.camera), x = (q.x + 1) / 2 * innerWidth, y = (1 - q.y) / 2 * innerHeight; return q.z < 1 && x > 4 && x < innerWidth - 4 && y > r.t - 34 && y < r.b + 24; }); }
  look(box) { const b = box.clone().expandByScalar(70); this.fit(550, true, b); }
  plan(on) {
    this.planMode = this.controls.flat = on; this.fit(on ? 0 : 500);
  }
  pick(x, y) {
    const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2), this.camera);
    const h = ray.intersectObjects([...this.objs.values()], true)[0]; return h ? h.object.userData.uid : null;
  }
  thumb(w = 220, h = 160) {                      // a small picture of the whole layout
    if (!this.renderer || !this.layout || !this.layout.pieces.length) return null;
    try {
      const rt = new THREE.WebGLRenderTarget(w * 2, h * 2, { samples: 4 }), cam = new THREE.PerspectiveCamera(30, w / h, 4, 60000), b = this.box(), pts = this.corners(b), c = new THREE.Box3().setFromPoints(pts).getCenter(new THREE.Vector3());
      const low = b.max.z - b.min.z > .35 * Math.max(b.max.x - b.min.x, b.max.y - b.min.y), d = new THREE.Vector3(.45, low ? .5 : .95, .8).normalize(), f = d.clone().negate(), right = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize(), up = new THREE.Vector3().crossVectors(right, f), t = Math.tan(Math.PI / 12) * .92; let dist = 100;
      for (const p of pts) { const q = p.clone().sub(c), z = q.dot(f); dist = Math.max(dist, Math.abs(q.dot(right)) / (t * w / h) - z, Math.abs(q.dot(up)) / t - z); }
      cam.position.copy(c).addScaledVector(d, dist); cam.lookAt(c); const g = this.ghostGroup.visible; this.ghostGroup.visible = false; const bg = this.scene.background, ca = this.renderer.getClearAlpha(); this.scene.background = null; this.renderer.setClearAlpha(0);
      this.renderer.setRenderTarget(rt); this.renderer.render(this.scene, cam); const px = new Uint8Array(w * h * 16); this.renderer.readRenderTargetPixels(rt, 0, 0, w * 2, h * 2, px); this.renderer.setRenderTarget(null); this.ghostGroup.visible = g; this.scene.background = bg; this.renderer.setClearAlpha(ca); rt.dispose();
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const x = cv.getContext('2d'), im = x.createImageData(w, h), g8 = v => 255 * Math.pow(v / 255 * .74, 1 / 2.2);
      const s = w * 8, page = [240, 243, 247];
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {          // the page's own light grey behind it
        const o = ((h - 1 - j) * 2 * w * 2 + i * 2) * 4, m = k => (px[o + k] + px[o + 4 + k] + px[o + s + k] + px[o + s + 4 + k]) / 4, al = m(3) / 255, q = (j * w + i) * 4; for (let k = 0; k < 3; k++) im.data[q + k] = (al ? g8(Math.min(255, m(k) / al)) * al : 0) + page[k] * (1 - al); im.data[q + 3] = 255;
      }
      x.putImageData(im, 0, 0); this.dirty = true; return cv.toDataURL('image/jpeg', .72);
    } catch (e) { return null; }
  }

  // ---------------------------------------------------------------- test run
  vehicle(rail) {
    const g = new THREE.Group(), add = (parent, geo, col, x, y, z, rough = .4) => { const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: col, roughness: rough })); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
    const wheels = (o, xs, y, r, w) => xs.forEach(x => [-y, y].forEach(s => { const c = add(o, new THREE.CylinderGeometry(r, r, w, 20), 0x17191d, x, s, r); return c; }));
    const cars = [];
    const body = (len, wid, hgt, r) => { const s = new THREE.Shape(), a = len / 2; s.moveTo(-a + r, 0); s.lineTo(a - r, 0); s.quadraticCurveTo(a, 0, a, r); s.lineTo(a, hgt - r); s.quadraticCurveTo(a, hgt, a - r, hgt); s.lineTo(-a + r, hgt); s.quadraticCurveTo(-a, hgt, -a, hgt - r); s.lineTo(-a, r); s.quadraticCurveTo(-a, 0, -a + r, 0); const e = new THREE.ExtrudeGeometry(s, { depth: wid - 3, bevelSize: 1.5, bevelThickness: 1.5, bevelSegments: 2 }); e.rotateX(Math.PI / 2); e.translate(0, (wid - 3) / 2, 0); return e; };
    if (!rail) {
      const c = new THREE.Group(); add(c, body(66, 27, 11, 4), 0xE8590C, 0, 0, 4, .25); add(c, body(32, 22, 10, 5), 0x1b2430, -5, 0, 13, .15); wheels(c, [-20, 20], 12.5, 6, 5); cars.push({ o: c, back: 0, base: 26 });
    } else {
      const loco = new THREE.Group(); add(loco, body(64, 30, 9, 3), 0x17191d, 0, 0, 6); add(loco, new THREE.CylinderGeometry(12, 12, 38, 24).rotateZ(Math.PI / 2), 0xC9400A, 9, 0, 26, .3); add(loco, body(22, 30, 34, 4), 0xC9400A, -20, 0, 15, .3); add(loco, new THREE.CylinderGeometry(4.5, 3.6, 13, 16).rotateX(Math.PI / 2), 0x17191d, 20, 0, 43); wheels(loco, [-20, 0, 20], 13, 8, 5);
      cars.push({ o: loco, back: 0, base: 40 });
      [0x1C7846, 0xE0A000].forEach((c, i) => { const w = new THREE.Group(); add(w, body(56, 30, 9, 3), 0x17191d, 0, 0, 6); add(w, body(50, 28, 16, 3), c, 0, 0, 15, .4); wheels(w, [-17, 17], 13, 7, 5); cars.push({ o: w, back: 72 + i * 64, base: 36 }); });
    }
    cars.forEach(c => { c.o.matrixAutoUpdate = false; g.add(c.o); }); return { g, cars };
  }
  startRun(routes, cb) {                          // routes: [{ rail, pts: [Vector3], loop, len }]
    this.stopRun(); this.run = { t: performance.now(), speed: 1, paused: false, ride: false, cb, v: routes.map(r => {
      const cum = [0]; for (let i = 1; i < r.pts.length; i++) cum.push(cum[i - 1] + r.pts[i].distanceTo(r.pts[i - 1]));
      const m = this.vehicle(r.rail); this.carGroup.add(m.g); return { ...r, ...m, cum, L: cum[cum.length - 1], s: r.loop ? 0 : 150, dir: 1, laps: 0, gates: (r.gates || []).map(g => ({ ...g, s0: cum[g.i0], s1: cum[Math.min(g.i1, cum.length - 1)] })) }; }) };
    for (const v of this.run.v) if (v.loop) { const on = q => v.gates.some(g => [-v.L, 0, v.L].some(o => q + 60 > g.s0 + o && q - 260 < g.s1 + o)); for (let q = 0; q < v.L; q += 20) if (!on(q)) { v.s = q; break; } }      // nobody starts out on a moving bridge
  }
  at(v, s) {
    if (v.loop) s = ((s % v.L) + v.L) % v.L; else s = Math.min(Math.max(s, 0), v.L);
    let lo = 0, hi = v.cum.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (v.cum[m] <= s) lo = m; else hi = m; }
    return v.pts[lo].clone().lerp(v.pts[hi], (s - v.cum[lo]) / Math.max(1e-6, v.cum[hi] - v.cum[lo]));
  }
  over(v, s) {                                   // which way is up for a car there: only a loop says anything else than up
    if (v.loop) s = ((s % v.L) + v.L) % v.L; let lo = 0, hi = v.cum.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (v.cum[m] <= s) lo = m; else hi = m; }
    const Z = new THREE.Vector3(0, 0, 1), a = v.pts[lo].up || Z, b = v.pts[hi].up || Z; return a === b ? a : a.clone().lerp(b, Math.min(1, Math.max(0, (s - v.cum[lo]) / Math.max(1e-6, v.cum[hi] - v.cum[lo])))).normalize();
  }
  stepRun(now) {
    const R = this.run, dt = Math.min(.05, (now - R.t) / 1000); R.t = now; if (R.paused) return;
    for (const v of R.v) {
      const a = this.at(v, v.s - 12 * v.dir), b = this.at(v, v.s + 12 * v.dir), fall = (a.z - b.z) / 24;
      const goal = this.over(v, v.s).z < .97 ? 480 : (v.rail ? 210 : 330) * (1 + Math.max(-.45, Math.min(1.1, fall * (v.rail ? .6 : 2.2)))); v.vel = (v.vel ?? goal) + (goal - (v.vel ?? goal)) * Math.min(1, dt * 2.2);
      const stop = this.redLight(v); v.wait = stop && stop.gap < 60 && v.vel < 30 ? stop.g : null; if (stop) v.vel = Math.min(v.vel, Math.sqrt(Math.max(0, 2 * 700 * (stop.gap - 6)))); if (stop && stop.gap < 7) v.vel = 0; if (!!v.wait !== !!v.was) { v.was = v.wait; R.cb && R.cb('wait', v); }
      v.s += v.vel * dt * v.dir * R.speed;
      if (v.loop) { if (Math.abs(v.s) >= v.L) { v.s -= Math.sign(v.s) * v.L; v.laps++; R.cb && R.cb('lap', v); } }
      else { const tail = v.cars[v.cars.length - 1].back + 40; if (v.dir > 0 && v.s > v.L - 34) { v.dir = -1; v.s = v.L - 34; R.cb && R.cb('end', v); } else if (v.dir < 0 && v.s < tail) { v.dir = 1; v.s = tail; R.cb && R.cb('end', v); } }
      for (const c of v.cars) {
        const s = v.s - c.back, p = this.at(v, s - c.base / 2), q = this.at(v, s + c.base / 2), x = q.clone().sub(p); if (x.lengthSq() < 1e-6) continue; x.normalize();
        const y = this.over(v, s).clone().cross(x).normalize(), z = x.clone().cross(y); c.o.matrix.makeBasis(x, y, z).setPosition(p.add(q).multiplyScalar(.5)); c.o.matrixWorldNeedsUpdate = true;
      }
    }
    if (R.ride && R.v.length) {
      const v = R.v[R.rideN % R.v.length] || R.v[0], h = this.toWorld(this.at(v, v.s + 110 * v.dir)), b = this.at(v, v.s - 330 * v.dir), t = this.at(v, v.s); b.z = Math.max(b.z, t.z) + 190; const c = this.toWorld(b);
      const k = Math.min(1, dt * 4); this.camera.position.lerp(c, k); this.controls.target.lerp(h, Math.min(1, dt * 7));
    }
    if (!R.sh || now - R.sh > 45) { R.sh = now; this.shadows(); }
  }
  redLight(v) {                                  // the nearest closed gate ahead of this one's nose, and how far
    let best = null; const nose = v.rail ? 34 : 35;
    for (const g of v.gates) {
      if (!this.gateShut || !this.gateShut(g.uid, g.line)) continue; const line = v.dir > 0 ? g.s0 : g.s1; let gap = (line - v.s) * v.dir - nose; if (v.loop) gap = ((gap % v.L) + v.L) % v.L; if (gap < 0 || (v.loop && gap > v.L * .6)) continue;
      if (!best || gap < best.gap) best = { g, gap };
    }
    return best && best.gap < 420 ? best : null;
  }
  onGate(uid) {                                  // is anything standing on that piece?
    return !!this.run && this.run.v.some(v => v.gates.some(g => { if (g.uid !== uid) return false; const tail = v.cars[v.cars.length - 1].back + 40, a = v.dir > 0 ? v.s - tail : v.s - 36, b = v.dir > 0 ? v.s + 36 : v.s + tail; for (const o of v.loop ? [-v.L, 0, v.L] : [0]) if (b + o > g.s0 && a + o < g.s1) return true; return false; }));
  }
  stopRun() { if (!this.run) return; this.carGroup.clear(); this.run = null; this.shadows(); }
}
export { THREE };
