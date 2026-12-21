// Track Lab: build layouts on the phone from the piece catalogue, save them, send them to Claude.
// Geometry is in the engine's frame (millimetres, z up); a `world` group turns it into three.js's y-up.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const I = {
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 19h14"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 12v8h14v-8"/></svg>',
  open: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  dots: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1"/><path d="M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/></svg>',
  file: '<svg viewBox="0 0 24 24"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/></svg>',
  pen: '<svg viewBox="0 0 24 24"><path d="M4 20l4-1 11-11-3-3L5 16z"/></svg>',
};
const FIL = { blue: '#1E5AC8', black: '#2b2e34', green: '#1C7846', white: '#e9e9e4' };
const DOT = { blue: '#1E5AC8', black: '#1C1C1E', green: '#1C7846', white: '#F0F0EC' };

// ------------------------------------------------------------------ toast
let toastT;
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms);
}
addEventListener('error', e => { $('#loader').classList.add('done'); console.error(e.error || e.message); });
addEventListener('unhandledrejection', e => { $('#loader').classList.add('done'); console.error(e.reason); });

// ------------------------------------------------------------------ 3D setup
const canvas = $('#c');
let renderer = null;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true }); }
catch (e) { document.body.classList.add('no3d'); }
const scene = new THREE.Scene();
const world = new THREE.Group(); world.rotation.x = -Math.PI / 2; scene.add(world);    // engine z-up -> three y-up
const pieceGroup = new THREE.Group(); world.add(pieceGroup);
if (renderer) {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;          // redrawn when the design changes, not every frame
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.5;
}
scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b2a6, 0.75));
const sun = new THREE.DirectionalLight(0xfff6ea, 2.2); sun.castShadow = true;
const SM = renderer && renderer.capabilities.maxTextureSize >= 8192 ? 4096 : 2048;
sun.shadow.mapSize.set(SM, SM); sun.shadow.bias = -0.0002;
scene.add(sun, sun.target);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.18 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
const grid = new THREE.GridHelper(1, 1, 0xc4cad3, 0xd5dae1); grid.material.transparent = true; grid.material.opacity = .55; scene.add(grid);
const camera = new THREE.PerspectiveCamera(36, 1, 2, 60000);
camera.position.set(600, 700, 900);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.09; controls.maxPolarAngle = Math.PI * 0.49;
controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
function resize() {
  if (renderer) renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

const tweens = new Set();
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
function tween(dur, step) { tweens.add({ t0: performance.now(), dur, step }); }

// ------------------------------------------------------------------ port maths (engine frame)
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
function mkPort(p) { return { name: p.name, kind: p.kind, gender: p.gender || null, pos: V(p.pos), dir: V(p.dir).normalize(), up: V(p.up).normalize() }; }
function left(p) { return new THREE.Vector3().crossVectors(p.up, p.dir).normalize(); }
function frame(p) { const m = new THREE.Matrix4().makeBasis(p.dir, left(p), p.up); m.setPosition(p.pos); return m; }
function mate(p) { const q = { ...p, dir: p.dir.clone().negate() }; return frame(q); }
function xport(p, M) {
  const n = new THREE.Matrix3().setFromMatrix4(M);
  return { ...p, pos: p.pos.clone().applyMatrix4(M), dir: p.dir.clone().applyMatrix3(n).normalize(), up: p.up.clone().applyMatrix3(n).normalize() };
}
function reflectAbout(p) {           // the engine's Piece.mirrored(): reflect about the vertical plane along this port
  const n = left(p), d = 2 * p.pos.dot(n);
  const m = new THREE.Matrix4().set(
    1 - 2 * n.x * n.x, -2 * n.x * n.y, -2 * n.x * n.z, d * n.x,
    -2 * n.y * n.x, 1 - 2 * n.y * n.y, -2 * n.y * n.z, d * n.y,
    -2 * n.z * n.x, -2 * n.z * n.y, 1 - 2 * n.z * n.z, d * n.z,
    0, 0, 0, 1);
  return m;
}
const rowMajor = M => { const e = M.elements; return [[e[0], e[4], e[8], e[12]], [e[1], e[5], e[9], e[13]], [e[2], e[6], e[10], e[14]], [0, 0, 0, 1]].map(r => r.map(v => Math.round(v * 1e5) / 1e5)); };
const fromRows = r => new THREE.Matrix4().set(...r[0], ...r[1], ...r[2], ...r[3]);
function portErr(a, b) {
  const gap = a.pos.distanceTo(b.pos);
  const ang = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(a.dir.dot(b.dir.clone().negate()), -1, 1)));
  const tw = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(a.up.dot(b.up), -1, 1)));
  return { gap, ang, tw };
}
const fits = (a, b) => a.kind === b.kind && (a.kind !== 'brio' || !a.gender || !b.gender || a.gender !== b.gender);

// ------------------------------------------------------------------ catalogue
let CAT = null; const byId = new Map();
function entryFor(ref) {                      // ref: {piece, gen, params}
  if (ref.piece && byId.has(ref.piece)) return byId.get(ref.piece);
  if (ref.gen === 'straight' || ref.gen === 'brio_straight') return customStraight(ref.gen, +ref.params.length);
  return null;
}
const customCache = new Map();
function customStraight(gen, L) {
  L = Math.round(L * 10) / 10;
  const id = `custom:${gen}:${L}`;
  if (customCache.has(id)) return customCache.get(id);
  const rail = gen === 'brio_straight';
  const e = {
    id, custom: true, gen, params: { length: L }, name: `${rail ? 'Straight' : 'Road straight'} ${L}`, category: rail ? 'Rail' : 'Road',
    family: rail ? 'Rail straight' : 'Road straight', note: 'Made to measure', mirror: true, personal: false, files: {},
    colours: [rail ? 'blue' : 'black'], size_mm: [Math.round(L + (rail ? 18 : 0)), 40, rail ? 12 : 15],
    grams: Math.round(L * (rail ? 0.19 : 0.163)), custom_length: rail ? [45, 300] : [68, 300],
    bounds: rail ? [[0, -20, -12], [L + 18, 20, 0]] : [[0, -19.97, -4.8], [L, 19.97, 10.25]],
    ports: [{ name: 'in', pos: [0, 0, 0], dir: [-1, 0, 0], up: [0, 0, 1], kind: rail ? 'brio' : 'hw', gender: rail ? 'female' : null },
            { name: 'out', pos: [L, 0, 0], dir: [1, 0, 0], up: [0, 0, 1], kind: rail ? 'brio' : 'hw', gender: rail ? 'male' : null }],
    thumb: (CAT.pieces.find(p => p.gen === gen && !p.hidden) || {}).thumb,
  };
  customCache.set(id, e); return e;
}
// Made-to-measure straights are the engine's own 216 mm mesh, slots, holes, peg and all, lengthened or
// shortened in its plain middle: vertex for vertex what the engine prints at that length.
async function straightTemplate(e) {
  const base = CAT.pieces.find(p => p.gen === e.gen && p.params.length === 216);
  const src = await template(base); const d = e.params.length - 216;
  const grp = new THREE.Group();
  src.children.forEach(o => {
    const g = o.geometry.clone(); const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getX(i) > 108) p.setX(i, p.getX(i) + d);
    p.needsUpdate = true; g.computeBoundingSphere(); g.computeBoundingBox();
    const m = new THREE.Mesh(g, o.material); m.name = o.name; grp.add(m);
  });
  return grp;
}

const MATS = {};
function mat(col) {
  return MATS[col] ||= new THREE.MeshStandardMaterial({ color: FIL[col] || '#999', roughness: col === 'white' ? .75 : .55, metalness: 0 });
}
const gltf = new GLTFLoader();
const templates = new Map();
function template(e) {
  if (templates.has(e.id)) return templates.get(e.id);
  let p;
  if (e.custom) {
    p = straightTemplate(e);
  } else {
    p = gltf.loadAsync(e.mesh).then(gl => {
      const grp = new THREE.Group();
      gl.scene.traverse(o => {
        if (!o.isMesh) return;
        const key = (o.name || '').split('_')[0];
        const col = FIL[key] ? key : (e.colours[0] || 'white');
        o.updateWorldMatrix(true, false);
        const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); g.deleteAttribute('color');
        // rock, trees and water print as flat facets, so they are shown as flat facets; round shapes
        // (curves, holes) get smooth shading across the tiny steps of their mesh only
        const crease = (e.faceted || []).includes(col) ? 0.5 : 14;
        const m = new THREE.Mesh(toCreasedNormals(g, THREE.MathUtils.degToRad(crease)), mat(col)); m.name = col;
        grp.add(m);
      });
      return grp;
    });
  }
  templates.set(e.id, p); return p;
}

// ------------------------------------------------------------------ the design
let design = blank();
let objs = new Map();                 // uid -> Object3D
let selected = null, active = null;   // selected piece uid; active open end {uid, port}
let undo = [], redo = [];
let uidN = 1;
function blank() { return { id: null, name: 'New design', source: null, pieces: [], saved: null }; }
const newUid = () => 'p' + (Date.now().toString(36).slice(-4)) + (uidN++);

function localPorts(pc) {
  const e = entryFor(pc.ref); if (!e) return [];
  let ps = e.ports.map(mkPort);
  if (pc.mirror) { const R = reflectAbout(ps.find(p => p.name === 'in') || ps[0]); ps = ps.map(p => xport(p, R)); }
  return ps;
}
function objectMatrix(pc) {
  const M = fromRows(pc.matrix);
  if (!pc.mirror) return M;
  const e = entryFor(pc.ref); const ps = e.ports.map(mkPort);
  return M.multiply(reflectAbout(ps.find(p => p.name === 'in') || ps[0]));
}
function worldPorts(pc) { const M = fromRows(pc.matrix); return localPorts(pc).map(p => ({ ...xport(p, M), uid: pc.uid })); }

function graph() {
  const ends = design.pieces.flatMap(pc => worldPorts(pc));
  const joined = new Map(); const joints = [];
  for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
    const a = ends[i], b = ends[j];
    if (a.uid === b.uid || a.kind !== b.kind) continue;
    const e = portErr(a, b);
    if (e.gap < 0.6 && e.ang < 1.5 && e.tw < 1.5) { joints.push([a, b]); joined.set(a.uid + '.' + a.name, b); joined.set(b.uid + '.' + b.name, a); }
  }
  const open = ends.filter(p => !joined.has(p.uid + '.' + p.name));
  for (const a of open) {
    let best = null;
    for (const b of open) {
      if (b === a || b.uid === a.uid || b.kind !== a.kind) continue;
      const e = portErr(a, b);
      if (e.gap < 60 && e.ang < 25 && (!best || e.gap < best.gap)) best = { ...e, b };
    }
    a.near = best;
  }
  return { ends, joints, open, joined };
}
function neighbours(G, uid) {
  return G.joints.filter(([a, b]) => a.uid === uid || b.uid === uid).map(([a, b]) => a.uid === uid ? { mine: a, other: b } : { mine: b, other: a });
}
function reach(G, start, block) {      // pieces reachable from `start` without passing through `block`
  const seen = new Set([start]); const st = [start];
  while (st.length) { const u = st.pop(); for (const { other } of neighbours(G, u)) if (other.uid !== block && !seen.has(other.uid)) { seen.add(other.uid); st.push(other.uid); } }
  return seen;
}

function snapshot() { undo.push(JSON.stringify(design)); if (undo.length > 80) undo.shift(); redo = []; syncButtons(); }
function changed(msg) { design.dirty = true; persist(); sync(); if (msg) toast(msg); }

// ------------------------------------------------------------------ editing
async function addPiece(e, at, opts = {}) {
  const tpl = e.ports.map(mkPort);
  const mirror = opts.mirror ?? !!e.default_mirror;
  let lp = tpl;
  if (mirror) { const R = reflectAbout(tpl.find(p => p.name === 'in') || tpl[0]); lp = tpl.map(p => xport(p, R)); }
  let M, anchor = null;
  if (at) {
    const cands = lp.filter(p => fits(p, at));
    if (!cands.length) {
      const sameKind = lp.some(p => p.kind === at.kind);
      return toast(sameKind ? 'Both ends would be pegs here. Turn the last piece around first.' : at.kind === 'hw' ? 'That piece is for the train track; this end is road.' : 'That piece is for the road; this end is train track.');
    }
    const q = cands.find(p => p.name === 'in') || cands[0];
    M = mate(at).multiply(frame(q).invert()); anchor = q.name;
  } else {
    M = new THREE.Matrix4();
    if (design.pieces.length) {             // drop it beside the design
      const b = designBox(); M.setPosition(b.max.x + 120, (b.min.y + b.max.y) / 2, 0);
    }
  }
  snapshot();
  const pc = { uid: newUid(), ref: { piece: e.custom ? null : e.id, gen: e.gen, params: e.params }, mirror, matrix: rowMajor(M), anchor };
  design.pieces.push(pc);
  const G = graph();
  const free = G.open.filter(p => p.uid === pc.uid);
  active = free.length ? { uid: pc.uid, port: (free.find(p => p.name === 'out') || free[0]).name } : null;
  selected = null;
  changed();
  const joinedNow = G.joints.filter(([a, b]) => a.uid === pc.uid || b.uid === pc.uid).length;
  if (at && joinedNow > 1) toast('Loop closed');
  if (!opts.quiet) setTimeout(() => { if (design.pieces.length <= 1) fitView(); else if (!inView(pc)) fitView(600, true); }, 250);
}

function rebase(pc, newLocalAnchor, oldAnchorWorld) {
  const M = frame(oldAnchorWorld).multiply(frame(newLocalAnchor).invert());
  pc.matrix = rowMajor(M);
}
function anchorOf(pc, G) {
  const lp = localPorts(pc);
  if (pc.anchor && lp.some(p => p.name === pc.anchor)) return pc.anchor;
  const nb = neighbours(G, pc.uid)[0];
  return nb ? nb.mine.name : (lp.find(p => p.name === 'in') || lp[0]).name;
}
// apply a change to one piece and carry whatever hangs off its other ends along with it
function edit(uid, fn) {
  const pc = design.pieces.find(p => p.uid === uid); if (!pc) return;
  const G = graph();
  const anc = anchorOf(pc, G);
  const before = worldPorts(pc);
  const ancW = before.find(p => p.name === anc);
  const ancSide = (() => { const nb = neighbours(G, uid).find(n => n.mine.name === anc); return nb ? reach(G, nb.other.uid, uid) : new Set(); })();
  const kids = neighbours(G, uid).filter(n => n.mine.name !== anc).map(n => ({ port: n.mine, set: reach(G, n.other.uid, uid) }));
  const old = JSON.stringify(pc);
  const res = fn(pc, anc);
  if (res === false) return;
  const newAnc = res?.anchor || anc;
  const lp = localPorts(pc);
  const q = lp.find(p => p.name === newAnc);
  if (!q) { Object.assign(pc, JSON.parse(old)); return toast("That doesn't fit here."); }
  rebase(pc, q, ancW);
  pc.anchor = newAnc;
  const after = worldPorts(pc);
  const freeNew = after.filter(p => p.name !== newAnc);
  let broke = false;
  kids.forEach((k, i) => {
    if ([...k.set].some(u => ancSide.has(u))) { broke = true; return; }     // a closed loop: leave it, show the gap
    const target = res?.map ? freeNew.find(p => p.name === res.map[k.port.name]) : (freeNew.find(p => p.name === k.port.name) || freeNew[i]);
    if (!target) { broke = true; return; }
    const D = frame(target).multiply(frame(k.port).invert());
    for (const u of k.set) { const o = design.pieces.find(p => p.uid === u); o.matrix = rowMajor(D.clone().multiply(fromRows(o.matrix))); }
  });
  return broke;
}

function doMirror(uid) {
  const pc = design.pieces.find(p => p.uid === uid); const e = entryFor(pc.ref);
  if (!e.mirror) return toast(e.mirror_note ? `Can't mirror: ${e.mirror_note}.` : "This piece can't be mirrored.");
  snapshot();
  const broke = edit(uid, p => { p.mirror = !p.mirror; });
  changed(broke ? 'Mirrored. The loop is open now: see the gap marker.' : 'Mirrored');
}
function doTurn(uid) {
  const pc = design.pieces.find(p => p.uid === uid);
  const G = graph();
  const anc = anchorOf(pc, G);
  const lp = localPorts(pc);
  const partner = neighbours(G, uid).find(n => n.mine.name === anc)?.other;
  const ancPort = lp.find(p => p.name === anc);
  const opts = lp.filter(p => p.name !== anc && p.kind === ancPort.kind && (!partner || fits(p, partner)));
  if (!opts.length) return toast(ancPort.kind === 'brio' ? "Can't turn it: the other end is a peg too." : "This piece only joins one way.");
  snapshot();
  const next = opts[0].name;
  const map = {}; map[next] = anc; lp.filter(p => p.name !== anc && p.name !== next).forEach(p => map[p.name] = p.name);
  const broke = edit(uid, () => ({ anchor: next, map }));
  changed(broke ? 'Turned around. The loop is open now.' : 'Turned around');
}
function doReplace(uid, e) {
  snapshot();
  const broke = edit(uid, p => {
    const was = localPorts(p).map(x => x.name);
    p.ref = { piece: e.custom ? null : e.id, gen: e.gen, params: e.params };
    if (!e.mirror) p.mirror = false;
    const now = e.ports.map(x => x.name);
    if (!now.includes(p.anchor)) return { anchor: now[0] };
  });
  changed(broke ? 'Changed. The loop is open now: see the gap marker.' : null);
}
function doDelete(uid) {
  snapshot();
  design.pieces = design.pieces.filter(p => p.uid !== uid);
  if (selected === uid) selected = null;
  if (active?.uid === uid) active = null;
  changed('Removed');
}

// ------------------------------------------------------------------ scene sync
function designBox() {
  const b = new THREE.Box3();
  for (const pc of design.pieces) {
    const e = entryFor(pc.ref); if (!e || !e.bounds) continue;
    const bb = e.bounds;
    const box = new THREE.Box3(V(bb[0]), V(bb[1])).applyMatrix4(objectMatrix(pc)); b.union(box);
  }
  if (b.isEmpty()) b.set(new THREE.Vector3(-150, -150, 0), new THREE.Vector3(150, 150, 50));
  return b;
}
let syncN = 0;
async function sync() {
  const n = ++syncN;
  const keep = new Set(design.pieces.map(p => p.uid));
  for (const [u, o] of objs) if (!keep.has(u)) { pieceGroup.remove(o); objs.delete(u); }
  await Promise.all(design.pieces.map(async pc => {
    const e = entryFor(pc.ref); if (!e) return;
    let o = objs.get(pc.uid);
    if (!o || o.userData.eid !== e.id) {
      const tpl = await template(e); if (n !== syncN && objs.get(pc.uid)) return;
      if (objs.get(pc.uid)) pieceGroup.remove(objs.get(pc.uid));
      o = tpl.clone(true); o.userData = { uid: pc.uid, eid: e.id };
      o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; m.material = m.material.clone(); m.userData.uid = pc.uid; } });
      o.matrixAutoUpdate = false; pieceGroup.add(o); objs.set(pc.uid, o);
    }
    o.matrix.copy(objectMatrix(pc)); o.matrixWorldNeedsUpdate = true;
  }));
  if (n !== syncN) return;
  highlight(); layoutLights(); drawEnds(); status(); syncButtons(); renderSel();
}
function highlight() {
  for (const [u, o] of objs) o.traverse(m => {
    if (!m.isMesh) return;
    m.material.emissive.set(u === selected ? 0xf26a1b : 0x000000);
    m.material.emissiveIntensity = u === selected ? 0.35 : 0;
  });
}
function layoutLights() {
  const b = designBox(); const c = b.getCenter(new THREE.Vector3()); const s = b.getSize(new THREE.Vector3());
  const R = Math.max(s.x, s.y, 400) * 0.75 + 200;
  const C = new THREE.Vector3(c.x, c.y, b.min.z); world.localToWorld(C);
  // the floor is where the pieces stand: the lowest underside, not the height of a rail or a deck
  floor.position.set(C.x, C.y - 0.15, C.z); floor.scale.setScalar(R * 4);
  grid.position.set(C.x, C.y - 0.1, C.z); grid.scale.setScalar(Math.ceil(R * 4 / 100) * 100);
  sun.position.set(C.x + R * .6, C.y + R * 1.6, C.z + R * .8); sun.target.position.copy(C);
  sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
  // shadow camera wrapped tightly round the design as the sun sees it: finer shadows, no saw-teeth
  const view = new THREE.Matrix4().lookAt(sun.position, C, new THREE.Vector3(0, 1, 0)).setPosition(sun.position).invert();
  const lb = new THREE.Box3();
  for (let i = 0; i < 8; i++) lb.expandByPoint(world.localToWorld(new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z)).applyMatrix4(view));
  const sc = sun.shadow.camera, m = 20;
  sc.left = lb.min.x - m; sc.right = lb.max.x + m; sc.bottom = lb.min.y - m; sc.top = lb.max.y + m;
  sc.near = Math.max(1, -lb.max.z - 60); sc.far = -lb.min.z + 60; sc.updateProjectionMatrix();
  sun.shadow.normalBias = 1.6 * Math.max(sc.right - sc.left, sc.top - sc.bottom) / SM;
  if (renderer) renderer.shadowMap.needsUpdate = true;
}
function fitView(dur = 700, keepDir = false) {
  const b = designBox(); const pts = [];
  for (let i = 0; i < 8; i++) pts.push(world.localToWorld(new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z)));
  const bb = new THREE.Box3().setFromPoints(pts); const c = bb.getCenter(new THREE.Vector3()); const sz = bb.getSize(new THREE.Vector3());
  let d;
  if (keepDir) d = camera.position.clone().sub(controls.target).normalize();
  else {
    // portrait: look along the layout's long side so it runs up the screen; landscape: look across it
    const long = sz.x >= sz.z ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    const short = sz.x >= sz.z ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    const elong = Math.max(sz.x, sz.z) > 1.5 * Math.min(sz.x, sz.z);
    d = camera.aspect < 0.85 && elong ? long.multiplyScalar(0.55).addScaledVector(short, 0.12).add(new THREE.Vector3(0, 0.82, 0))
                                      : short.multiplyScalar(0.75).addScaledVector(long, 0.3).add(new THREE.Vector3(0, 0.62, 0));
    d.normalize();
  }
  // distance that fits all 8 corners, leaving room for the top bar and the nav
  const f = d.clone().negate(); const right = new THREE.Vector3().crossVectors(f, camera.up).normalize();
  const up = new THREE.Vector3().crossVectors(right, f).normalize();
  const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const ty = tv * 0.78, tx = tv * camera.aspect * 0.9;
  let dist = 80;
  for (const p of pts) { const q = p.clone().sub(c); const z = q.dot(f); dist = Math.max(dist, Math.abs(q.dot(right)) / tx - z, Math.abs(q.dot(up)) / ty - z); }
  const p0 = camera.position.clone(), t0 = controls.target.clone(), p1 = c.clone().addScaledVector(d, dist);
  if (!dur) { camera.position.copy(p1); controls.target.copy(c); return; }
  tween(dur, k => { camera.position.lerpVectors(p0, p1, k); controls.target.lerpVectors(t0, c, k); });
}
function inView(pc) {
  const e = entryFor(pc.ref); if (!e) return true;
  const bb = e.bounds;
  const box = new THREE.Box3(V(bb[0]), V(bb[1])).applyMatrix4(objectMatrix(pc));
  for (let i = 0; i < 8; i++) {
    const v = world.localToWorld(new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z)).project(camera);
    if (v.z > 1 || Math.abs(v.x) > 0.92 || v.y > 0.78 || v.y < -0.72) return false;
  }
  return true;
}

// open ends as real buttons
let endEls = [];
function drawEnds() {
  const G = graph();
  const box = $('#ends'); box.innerHTML = ''; endEls = [];
  if (active && !G.open.some(p => p.uid === active.uid && p.name === active.port)) active = null;
  if (!active && G.open.length && design.pieces.length) {
    const last = design.pieces[design.pieces.length - 1];
    const f = G.open.find(p => p.uid === last.uid); if (f) active = { uid: f.uid, port: f.name };
  }
  for (const p of G.open) {
    const b = document.createElement('button');
    b.className = 'end ' + (p.kind === 'brio' ? 'rail' : 'road');
    if (active && active.uid === p.uid && active.port === p.name) b.classList.add('active');
    if (p.near && p.near.gap > 0.6) { b.classList.add('near'); b.dataset.gap = p.near.gap < 1.5 ? 'almost' : `${Math.round(p.near.gap)} mm`; }
    b.innerHTML = I.plus; b.setAttribute('aria-label', p.kind === 'brio' ? 'Add to train track' : 'Add to road');
    const pos = p.pos.clone().addScaledVector(p.dir, 22).addScaledVector(p.up, p.kind === 'brio' ? 6 : 14);
    b.onclick = ev => { ev.stopPropagation(); active = { uid: p.uid, port: p.name }; selected = null; highlight(); renderSel(); openPieces(); };
    box.appendChild(b); endEls.push({ el: b, pos });
  }
  const ab = $('#b-add'); ab.classList.remove('rail', 'road');
  const ap = activePort(); if (ap) ab.classList.add(ap.kind === 'brio' ? 'rail' : 'road');
}
function placeEnds() {
  const v = new THREE.Vector3();
  for (const { el, pos } of endEls) {
    v.copy(pos); world.localToWorld(v); v.project(camera);
    const off = v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1;
    el.classList.toggle('off', off);
    if (!off) el.style.transform = `translate(${(v.x + 1) / 2 * innerWidth}px, ${(1 - v.y) / 2 * innerHeight}px)` + (el.classList.contains('active') ? ' scale(1.25)' : '');
  }
}
function activePort() {
  if (!active) return null;
  const pc = design.pieces.find(p => p.uid === active.uid); if (!pc) return null;
  return worldPorts(pc).find(p => p.name === active.port) || null;
}
function status() {
  $('#t-name').textContent = design.name || 'Untitled';
  if (!design.pieces.length) { $('#t-status').textContent = 'Tap Add to start'; return; }
  const G = graph();
  const g = design.pieces.reduce((a, pc) => a + (entryFor(pc.ref)?.grams || 0), 0);
  const open = G.open.length;
  $('#t-status').textContent = `${design.pieces.length} pieces · ${(g / 1000).toFixed(g > 950 ? 1 : 2)} kg · ` + (open ? `${open} open end${open > 1 ? 's' : ''}` : 'all ends joined');
  $('#b-save').hidden = !design.dirty;
}
function syncButtons() { $('#b-undo').disabled = !undo.length; $('#b-redo').disabled = !redo.length; }

// ------------------------------------------------------------------ selection
let downAt = null;
canvas.addEventListener('pointerdown', e => { downAt = { x: e.clientX, y: e.clientY, t: performance.now() }; });
canvas.addEventListener('pointerup', e => {
  if (!downAt) return; const d = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y), dt = performance.now() - downAt.t; downAt = null;
  if (d > 9 || dt > 600) return;
  const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1), camera);
  const hit = ray.intersectObjects([...objs.values()], true)[0];
  selected = hit ? hit.object.userData.uid : null;
  highlight(); renderSel();
});
function renderSel() {
  const bar = $('#selbar');
  const pc = design.pieces.find(p => p.uid === selected);
  if (!pc) { bar.hidden = true; return; }
  const e = entryFor(pc.ref);
  bar.hidden = false;
  $('#sel-name').innerHTML = `${esc(e.name)}${pc.mirror ? ' (mirrored)' : ''}<small>${e.size_mm.join(' × ')} mm · ${e.grams} g</small>`;
  bar.querySelector('[data-act=mirror]').disabled = !e.mirror;
  bar.querySelector('[data-act=size]').disabled = !(familyOf(e).length > 1 || e.custom_length);
  if (navigator.vibrate) navigator.vibrate(6);
}
$('#sel-acts').addEventListener('click', e => {
  const b = e.target.closest('button[data-act]'); if (!b || !selected) return;
  const act = b.dataset.act;
  if (act === 'mirror') doMirror(selected);
  else if (act === 'turn') doTurn(selected);
  else if (act === 'delete') doDelete(selected);
  else if (act === 'info') openDetail(entryFor(design.pieces.find(p => p.uid === selected).ref));
  else if (act === 'size') openSize(selected);
});

// ------------------------------------------------------------------ sheets
function openSheet(id, stack) { if (!stack) document.querySelectorAll('.sheet').forEach(s => { if (s.id !== id) s.hidden = true; }); $('#' + id).hidden = false; }
function closeSheet(id) { $('#' + id).hidden = true; }
document.querySelectorAll('.sheet [data-close]').forEach(b => b.onclick = () => b.closest('.sheet').hidden = true);

let chip = 'All';
function openPieces() {
  const ap = activePort();
  const tg = $('#pc-target');
  if (ap) {
    tg.hidden = false; tg.className = ap.kind === 'brio' ? 'rail' : '';
    tg.innerHTML = `Adding to the ${ap.kind === 'brio' ? 'train track' : 'road'} end <button id="pc-any">Browse all</button>`;
    $('#pc-any').onclick = () => { active = null; drawEnds(); openPieces(); };
    $('#pc-title').textContent = 'Add a piece';
  } else { tg.hidden = true; $('#pc-title').textContent = 'Pieces'; }
  renderChips(); renderGrid(); renderFill(ap);
  openSheet('sh-pieces');
}
function renderChips() {
  const cats = ['All', ...CAT.categories.filter(c => CAT.pieces.some(p => p.category === c && !p.hidden))];
  $('#pc-chips').innerHTML = cats.map(c => `<button aria-pressed="${c === chip}">${esc(c)}</button>`).join('');
  $('#pc-chips').querySelectorAll('button').forEach(b => b.onclick = () => { chip = b.textContent; renderChips(); renderGrid(); });
}
const isNew = e => /cliff|tunnel|girder|central_station/.test(e.gen);
function cardHTML(e, dim) {
  const dots = `<span class="dots">${e.colours.map(c => `<i style="background:${DOT[c]}"></i>`).join('')}</span>`;
  return `<button class="card${dim ? ' dim' : ''}" data-id="${esc(e.id)}"><img loading="lazy" src="${esc(e.thumb)}" alt="">
    <div class="meta"><div class="nm">${esc(e.name)}</div><div class="sub">${dots}${e.size_mm[0]}×${e.size_mm[1]} · ${e.grams} g
    ${isNew(e) ? '<span class="badge new">New</span>' : ''}${e.personal ? '<span class="badge">Koaxke</span>' : ''}</div></div></button>`;
}
function renderGrid() {
  const q = $('#pc-q').value.trim().toLowerCase();
  const ap = activePort();
  const list = CAT.pieces.filter(e => !e.hidden && (chip === 'All' || e.category === chip) &&
    (!q || (e.name + ' ' + e.family + ' ' + e.category + ' ' + e.note).toLowerCase().includes(q)));
  const ok = e => !ap || e.ports.some(p => p.kind === ap.kind);
  list.sort((a, b) => ok(b) - ok(a));
  $('#pc-grid').innerHTML = list.map(e => `<li>${cardHTML(e, !ok(e))}</li>`).join('') || '<p class="note">Nothing matches.</p>';
  $('#pc-grid').querySelectorAll('.card').forEach(c => c.onclick = () => {
    const e = byId.get(c.dataset.id);
    if (ap) { if (!ok(e)) return toast(ap.kind === 'brio' ? 'That one is for the road.' : 'That one is for the train track.'); closeSheet('sh-pieces'); addPiece(e, ap); }
    else openDetail(e);
  });
}
$('#pc-q').addEventListener('input', renderGrid);
// "close the loop": a straight that exactly bridges this end to the open end it faces
function renderFill(ap) {
  const box = $('#pc-fill'); box.innerHTML = '';
  if (!ap) return;
  const G = graph();
  for (const b of G.open) {
    if (b.uid === ap.uid || b.kind !== ap.kind) continue;
    const d = b.pos.clone().sub(ap.pos); const L = d.dot(ap.dir);
    const side = d.clone().addScaledVector(ap.dir, -L).length();
    if (L < 5 || L > 320 || side > 0.6 || ap.dir.dot(b.dir) > -0.9998) continue;
    if (ap.kind === 'brio' && ap.gender === b.gender) continue;
    const gen = ap.kind === 'brio' ? 'brio_straight' : 'straight';
    const min = gen === 'straight' ? 68 : 45;
    if (L < min) { box.innerHTML = `<div class="fill"><span>The gap here is ${Math.round(L * 10) / 10} mm, too short for a piece (${min} mm is the shortest). Make a neighbouring straight shorter with Size.</span></div>`; return; }
    box.innerHTML = `<div class="fill">${I.link}<span>Close the gap: a ${Math.round(L * 10) / 10} mm straight</span><button>Add</button></div>`;
    box.querySelector('button').onclick = () => {
      closeSheet('sh-pieces');
      const e = customStraight(gen, L);
      // a wooden straight goes socket-first onto a peg; turned if this end is a socket
      addPiece(e, ap, { mirror: false });
    };
    return;
  }
}

function familyOf(e) { return CAT.pieces.filter(p => p.family === e.family && !p.hidden); }
function openDetail(e) {
  $('#dt-title').textContent = e.name;
  const dots = e.colours.map(c => `<span class="dot" style="display:inline-block;width:14px;height:14px;border-radius:50%;background:${DOT[c]};box-shadow:0 0 0 1px rgba(0,0,0,.15)"></span> ${c}`).join(' &nbsp; ');
  const ap = activePort();
  $('#dt-body').innerHTML = `<img class="hero" src="${esc(e.thumb)}" alt="">
    ${e.note ? `<p class="note">${esc(e.note)}</p>` : ''}
    <div class="stat"><span>${e.size_mm.join(' × ')} mm</span><span>≈ ${e.grams} g</span><span>${dots}</span></div>
    ${e.personal ? `<div class="warn">Koaxke's model is for personal use, so its print files stay on your PC (out\\print_tonight). The 3D view here is a plain stand-in.</div>` : ''}
    <button class="big accent" id="dt-add">${I.plus}${ap ? 'Add at the selected end' : design.pieces.length ? 'Add to the design' : 'Start a design with it'}</button>
    ${e.files && e.files['3mf'] ? `<button class="big alt" id="dt-file">${I.down}Print file (3MF)</button>` : ''}
    ${e.files && e.files['3mf_mirror'] ? `<button class="big alt" id="dt-file-m">${I.down}Print file, mirrored</button>` : ''}`;
  $('#dt-add').onclick = () => { closeSheet('sh-detail'); closeSheet('sh-pieces'); addPiece(e, ap && e.ports.some(p => p.kind === ap.kind) ? ap : null); };
  const f = $('#dt-file'); if (f) f.onclick = () => shareFile(e.files['3mf'], `${e.name.replace(/[^\w .-]/g, '')}.3mf`);
  const fm = $('#dt-file-m'); if (fm) fm.onclick = () => shareFile(e.files['3mf_mirror'], `${e.name.replace(/[^\w .-]/g, '')} mirrored.3mf`);
  openSheet('sh-detail', !$('#sh-pieces').hidden);
}

function openSize(uid) {
  const pc = design.pieces.find(p => p.uid === uid); const e = entryFor(pc.ref);
  const fam = familyOf(e);
  let html = '';
  if (e.custom_length) {
    const L = +e.params.length;
    html += `<div class="len"><output id="sz-out">${L} mm</output><input id="sz-range" type="range" min="${e.custom_length[0]}" max="${e.custom_length[1]}" step="0.1" value="${L}">
      <div class="stp"><button data-d="-10">−10</button><button data-d="-1">−1</button><button data-d="1">+1</button><button data-d="10">+10</button></div></div>`;
  }
  if (fam.length > 1) html += `<h3>${esc(e.family)}</h3><div class="opts">` + fam.map(f => `<button class="opt" data-id="${esc(f.id)}" aria-pressed="${f.id === e.id}"><img src="${esc(f.thumb)}" alt=""><span><b>${esc(f.name)}</b><br><small>${f.size_mm.join(' × ')} mm</small></span></button>`).join('') + '</div>';
  $('#sz-body').innerHTML = html;
  const r = $('#sz-range');
  if (r) {
    let first = true;
    const set = v => {
      v = Math.max(e.custom_length[0], Math.min(e.custom_length[1], Math.round(v * 10) / 10)); r.value = v; $('#sz-out').textContent = `${v} mm`;
      const cur = design.pieces.find(p => p.uid === uid); if (!cur) return;
      if (first) { snapshot(); first = false; }
      edit(uid, p => { p.ref = { piece: null, gen: e.gen, params: { length: v } }; }); design.dirty = true; persist(); sync();
    };
    r.oninput = () => set(+r.value);
    $('#sz-body').querySelectorAll('.stp button').forEach(b => b.onclick = () => set(+r.value + +b.dataset.d));
  }
  $('#sz-body').querySelectorAll('.opt').forEach(b => b.onclick = () => { doReplace(uid, byId.get(b.dataset.id)); closeSheet('sh-size'); });
  openSheet('sh-size');
}

// ------------------------------------------------------------------ parts
function counts() {
  const m = new Map();
  for (const pc of design.pieces) { const e = entryFor(pc.ref); if (!e) continue; const mir = !!pc.mirror && !/straight$/.test(e.gen); const k = e.id + (mir ? '|m' : ''); const r = m.get(k) || { e, n: 0, mir: 0, file: e.files?.[mir ? '3mf_mirror' : '3mf'] }; r.n++; r.mir += mir ? 1 : 0; m.set(k, r); }
  return [...m.values()].sort((a, b) => a.e.category.localeCompare(b.e.category) || a.e.name.localeCompare(b.e.name));
}
async function openParts() {
  const rows = counts();
  const g = rows.reduce((a, r) => a + r.n * r.e.grams, 0);
  let html = `<div class="stat"><span>${design.pieces.length} pieces</span><span>${rows.length} kinds</span><span>≈ ${(g / 1000).toFixed(2)} kg</span></div>
    <div class="two"><button class="big" id="pt-claude">${I.share}Send to Claude</button><button class="big alt" id="pt-list">${I.file}Parts list</button></div>
    <ul class="rows">` + rows.map(r => `<li class="row"><img src="${esc(r.e.thumb)}" alt=""><div class="tx"><b>${r.n} × ${esc(r.e.name)}</b>
      <small>${r.e.size_mm.join('×')} mm · ${r.e.grams} g each${r.mir ? ' · mirrored' : ''}${r.e.custom ? ' · made to measure' : ''}</small></div>
      ${r.file ? `<button class="act" data-f="${esc(r.file)}" data-n="${esc(r.e.name)}${r.mir ? ' mirrored' : ''}" aria-label="Print file">${I.down}</button>` : ''}</li>`).join('') + '</ul>';
  html += `<p class="note">Made-to-measure straights have no file yet: Claude makes those when you send the design.</p>`;
  if (design.source === 'over_and_under' && !design.dirty) {
    try {
      const pj = await (await fetch('projects/over-and-under/project.json')).json();
      html += '<h3>Print plates</h3><ul class="rows">' + pj.plates.map(p => `<li class="row"><img src="projects/over-and-under/${esc(p.png)}" alt="">
        <div class="tx"><b>Plate ${p.n}</b><small>${p.grams} g · ${esc(p.filament)}</small></div>
        ${p.file ? `<button class="act" data-f="projects/over-and-under/${esc(p.file)}" data-n="plate ${p.n}.3mf">${I.down}</button>` : ''}</li>`).join('') + '</ul>';
    } catch (e) { }
  }
  $('#pt-body').innerHTML = html;
  $('#pt-body').querySelectorAll('[data-f]').forEach(b => b.onclick = () => shareFile(b.dataset.f, b.dataset.n.replace(/[^\w .-]/g, '') + (b.dataset.n.endsWith('.3mf') ? '' : '.3mf')));
  $('#pt-claude').onclick = sendToClaude;
  $('#pt-list').onclick = () => {
    const txt = `${design.name}\n` + rows.map(r => `${r.n} x ${r.e.name}${r.mir ? ' (mirrored)' : ''}`).join('\n') + `\n≈ ${(g / 1000).toFixed(2)} kg`;
    shareText(txt, `${design.name} parts.txt`);
  };
  openSheet('sh-parts');
}

// ------------------------------------------------------------------ export / share
function yamlNum(v) { return typeof v === 'number' ? (Number.isInteger(v) ? String(v) : String(Math.round(v * 1e4) / 1e4)) : JSON.stringify(v); }
function toYAML() {
  const lines = [`# Track Lab design, made on the phone. Compose it with: python tools/compose.py <this file>`,
    `name: ${JSON.stringify(design.name)}`, 'pieces:'];
  for (const pc of design.pieces) {
    const params = Object.entries(pc.ref.params || {}).map(([k, v]) => `${k}: ${yamlNum(v)}`).join(', ');
    lines.push(`  - id: ${pc.uid}`, `    ${pc.ref.gen}: {${params}}`);
    if (pc.mirror) lines.push('    mirror: true');
    lines.push(`    matrix: [${pc.matrix.map(r => '[' + r.map(yamlNum).join(', ') + ']').join(', ')}]`);
  }
  return lines.join('\n') + '\n';
}
async function shareText(text, name, type = 'text/plain') {
  const file = new File([text], name, { type });
  try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function shareFile(url, name) {
  try {
    const blob = await (await fetch(url)).blob(); const file = new File([blob], name, { type: 'model/3mf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  } catch (e) { if (e.name !== 'AbortError') toast("Couldn't get that file"); }
}
function sendToClaude() { shareText(toYAML(), `${(design.name || 'design').replace(/[^\w -]/g, '').trim() || 'design'}.yaml`, 'text/yaml'); }
async function pack(obj) {
  const json = JSON.stringify(obj);
  try {
    const cs = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const buf = new Uint8Array(await new Response(cs).arrayBuffer());
    return 'z' + btoa(String.fromCharCode(...buf)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch (e) { return 'j' + btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
}
async function unpack(s) {
  const b64 = s.slice(1).replace(/-/g, '+').replace(/_/g, '/');
  const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  if (s[0] === 'z') return JSON.parse(await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text());
  return JSON.parse(decodeURIComponent(escape(String.fromCharCode(...bin))));
}
async function shareLink(d = design) {
  const code = await pack({ n: d.name, p: d.pieces.map(pc => [pc.ref.piece, pc.ref.gen, pc.ref.params, pc.mirror ? 1 : 0, pc.matrix.slice(0, 3).flat(), pc.anchor]) });
  const url = location.origin + location.pathname + '#d=' + code;
  try { if (navigator.share) { await navigator.share({ title: d.name, url }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch (e) { prompt('Copy this link', url); }
}
function fromLink(o) {
  return { id: null, name: o.n || 'Shared design', source: 'link', dirty: true, pieces: o.p.map(([piece, gen, params, mir, m, anchor]) => ({
    uid: newUid(), ref: { piece, gen, params }, mirror: !!mir, anchor: anchor || null,
    matrix: [m.slice(0, 4), m.slice(4, 8), m.slice(8, 12), [0, 0, 0, 1]] })) };
}

// ------------------------------------------------------------------ saving
const LS = { designs: 'tracklab.designs.v1', current: 'tracklab.current.v1' };
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
};
function persist() { store.set(LS.current, design); status(); }
function thumbnail() {
  if (!renderer) return null;
  try {
    renderer.render(scene, camera);
    const c = document.createElement('canvas'); const s = 160 / Math.max(canvas.width, canvas.height);
    c.width = Math.round(canvas.width * s); c.height = Math.round(canvas.height * s);
    c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.7);
  } catch (e) { return null; }
}
function saveDesign(asNew) {
  const all = store.get(LS.designs, []);
  if (asNew || !design.id) { design.id = 'd' + Date.now().toString(36); }
  if (!design.name || design.name === 'New design') { const n = prompt('Name this design', design.name || ''); if (n === null) return; design.name = n.trim() || 'My design'; }
  design.dirty = false;
  const rec = { id: design.id, name: design.name, updated: Date.now(), n: design.pieces.length, thumb: thumbnail(), data: { ...design, saved: null } };
  const i = all.findIndex(d => d.id === design.id); if (i >= 0) all[i] = rec; else all.unshift(rec);
  if (!store.set(LS.designs, all)) { rec.thumb = null; store.set(LS.designs, all); }
  design.saved = JSON.stringify(design.pieces);
  persist(); toast('Saved on this phone');
}
$('#b-save').onclick = () => saveDesign(false);
function loadDesign(d, msg) {
  design = JSON.parse(JSON.stringify(d)); design.saved = d.id ? JSON.stringify(d.pieces) : null;
  undo = []; redo = []; selected = null; active = null;
  for (const [, o] of objs) pieceGroup.remove(o); objs.clear();
  persist(); sync().then(() => fitView(0)); if (msg) toast(msg);
}
async function openExample(ex) {
  $('#loader').classList.remove('done');
  try {
    const d = await (await fetch(ex.file)).json();
    const pieces = d.pieces.map(p => ({ uid: newUid(), ref: { piece: p.piece, gen: p.gen, params: p.params }, mirror: !!p.mirror, matrix: p.matrix, anchor: null }));
    loadDesign({ id: null, name: d.name, source: ex.id, pieces, dirty: false });
    // anchors from the root outwards, so edits move the right side
    const G = graph(); const seen = new Set([design.pieces[0]?.uid]); const st = [design.pieces[0]?.uid];
    while (st.length) { const u = st.pop(); for (const { other } of neighbours(G, u)) if (!seen.has(other.uid)) { seen.add(other.uid); design.pieces.find(p => p.uid === other.uid).anchor = other.name; st.push(other.uid); } }
    persist();
  } finally { $('#loader').classList.add('done'); }
}
function openDesigns() {
  const all = store.get(LS.designs, []);
  const cur = design.pieces.length ? `<div class="row"><div class="tx"><b>${esc(design.name)}</b><small>${design.dirty ? 'Not saved' : 'Saved'} · ${design.pieces.length} pieces</small></div>
      <button class="act" id="ds-rename" aria-label="Rename">${I.pen}</button><button class="act" id="ds-link" aria-label="Share link">${I.link}</button></div>
    <div class="two"><button class="big" id="ds-save">Save${design.id ? '' : ' to my designs'}</button><button class="big alt" id="ds-copy">${I.copy}Save a copy</button></div>
    <div class="two"><button class="big alt" id="ds-claude">${I.share}Send to Claude</button><button class="big alt" id="ds-discard">${design.id && design.dirty ? 'Undo all changes' : 'Close it'}</button></div>` : '';
  $('#ds-body').innerHTML = `${cur}
    <button class="big accent" id="ds-new">${I.plus}New design</button>
    <h3>My designs</h3>
    ${all.length ? '<ul class="rows">' + all.map(d => `<li class="row"><button class="wide" data-open="${d.id}">${d.thumb ? `<img src="${d.thumb}" alt="">` : '<img alt="">'}<span class="tx"><b>${esc(d.name)}</b><small>${d.n} pieces · ${new Date(d.updated).toLocaleDateString()}</small></span></button>
      <button class="act" data-link="${d.id}" aria-label="Share link">${I.link}</button><button class="act" data-del="${d.id}" aria-label="Delete">${I.trash}</button></li>`).join('') + '</ul>'
      : '<p class="note">Nothing saved yet. Your designs are kept on this phone, and a share link carries one anywhere.</p>'}
    <h3>Examples</h3><ul class="rows">${CAT.examples.map(x => `<li class="row"><button class="wide" data-ex="${x.id}"><span class="tx"><b>${esc(x.name)}</b><small>${x.pieces} pieces${x.id === 'over_and_under' ? ' · the set you printed' : x.id === 'cliffs_and_tunnels' ? ' · new pieces' : ''}</small></span></button><span class="act go">${I.open}</span></li>`).join('')}</ul>
    <h3>From Claude or a file</h3><button class="big alt" id="ds-file">${I.file}Open a design file</button>
    <p class="note">Edits save as a draft automatically; Save keeps them in My designs. Send to Claude shares a .yaml file: attach it in a chat and Claude can check it, print it or build on it.</p>`;
  const b = $('#ds-body');
  b.querySelector('#ds-new').onclick = () => { if (design.dirty && design.pieces.length && !confirm('Start a new design? Your unsaved changes are dropped.')) return; loadDesign(blank()); closeSheet('sh-designs'); openPieces(); };
  b.querySelectorAll('[data-open]').forEach(x => x.onclick = () => { const d = all.find(z => z.id === x.dataset.open); if (design.dirty && design.pieces.length && design.id !== d.id && !confirm('Open it? Your unsaved changes are dropped.')) return; loadDesign({ ...d.data, id: d.id, dirty: false }); closeSheet('sh-designs'); });
  b.querySelectorAll('[data-del]').forEach(x => x.onclick = () => { if (!confirm('Delete this design from the phone?')) return; store.set(LS.designs, all.filter(z => z.id !== x.dataset.del)); if (design.id === x.dataset.del) { design.id = null; design.dirty = true; persist(); } openDesigns(); });
  b.querySelectorAll('[data-link]').forEach(x => x.onclick = () => shareLink(all.find(z => z.id === x.dataset.link).data));
  b.querySelectorAll('[data-ex]').forEach(x => x.onclick = () => { if (design.dirty && design.pieces.length && !confirm('Open the example? Your unsaved changes are dropped.')) return; openExample(CAT.examples.find(z => z.id === x.dataset.ex)); closeSheet('sh-designs'); });
  b.querySelector('#ds-file').onclick = () => $('#f-open').click();
  if (cur) {
    b.querySelector('#ds-save').onclick = () => { saveDesign(false); openDesigns(); };
    b.querySelector('#ds-copy').onclick = () => { design.name = (design.name || 'Design') + ' copy'; saveDesign(true); openDesigns(); };
    b.querySelector('#ds-claude').onclick = sendToClaude;
    b.querySelector('#ds-link').onclick = () => shareLink();
    b.querySelector('#ds-rename').onclick = rename;
    b.querySelector('#ds-discard').onclick = () => {
      if (design.id && design.dirty) { const d = store.get(LS.designs, []).find(z => z.id === design.id); if (d && confirm('Undo every change since you last saved?')) loadDesign({ ...d.data, id: d.id, dirty: false }, 'Back to the saved version'); }
      else { if (design.dirty && !confirm('Close it without saving?')) return; loadDesign(blank()); }
      openDesigns();
    };
  }
  openSheet('sh-designs');
}
function rename() { const n = prompt('Name', design.name); if (n === null) return; design.name = n.trim() || design.name; design.dirty = true; persist(); if (!$('#sh-designs').hidden) openDesigns(); }
$('#title').onclick = rename;
$('#f-open').onchange = async () => {
  const f = $('#f-open').files[0]; $('#f-open').value = ''; if (!f) return;
  try {
    const text = await f.text();
    let o;
    try { o = JSON.parse(text); } catch (e) { const yaml = await import('https://cdn.jsdelivr.net/npm/js-yaml@4.1.0/dist/js-yaml.mjs'); o = yaml.load(text); }
    const gens = new Set(CAT.pieces.map(p => p.gen));
    const pieces = (o.pieces || []).map(it => {
      if (!it.matrix) throw new Error('This file places pieces by chaining. Ask Claude for a "phone design" export of it.');
      const gen = Object.keys(it).find(k => gens.has(k)); const params = it[gen] || {};
      const match = CAT.pieces.find(p => p.gen === gen && sameParams(p.params, params));
      return { uid: it.id || newUid(), ref: { piece: match ? match.id : null, gen, params: match ? match.params : params }, mirror: !!it.mirror, matrix: it.matrix, anchor: null };
    });
    const bad = pieces.find(p => !entryFor(p.ref));
    if (bad) throw new Error(`The catalogue here has no "${bad.ref.gen}" with those settings yet.`);
    loadDesign({ id: null, name: o.name || f.name.replace(/\.\w+$/, ''), source: 'file', pieces, dirty: true }, 'Opened');
    closeSheet('sh-designs');
  } catch (e) { alert(e.message || "Couldn't read that file"); }
};
function sameParams(a, b) {
  const ks = new Set([...Object.keys(b)]);
  for (const k of ks) { const x = a[k], y = b[k]; if (typeof x === 'number' || typeof y === 'number') { if (Math.abs(+x - +y) > 1e-6) return false; } else if (String(x) !== String(y)) return false; }
  return true;
}

// ------------------------------------------------------------------ nav + top
$('#nav').addEventListener('click', e => {
  const b = e.target.closest('button[data-go]'); if (!b) return;
  const go = b.dataset.go;
  if (go === 'pieces') { active = null; drawEnds(); openPieces(); }
  else if (go === 'add') { if (!activePort() && design.pieces.length) { const G = graph(); if (!G.open.length) return toast('Every end is joined. Tap a piece to change it, or Pieces to add a separate one.'); active = { uid: G.open[0].uid, port: G.open[0].name }; drawEnds(); } openPieces(); }
  else if (go === 'parts') { if (!design.pieces.length) return toast('Add some pieces first'); openParts(); }
  else if (go === 'fit') fitView();
});
$('#b-menu').onclick = openDesigns;
$('#b-undo').onclick = () => { if (!undo.length) return; redo.push(JSON.stringify(design)); const d = JSON.parse(undo.pop()); design = d; selected = null; persist(); sync(); syncButtons(); };
$('#b-redo').onclick = () => { if (!redo.length) return; undo.push(JSON.stringify(design)); const d = JSON.parse(redo.pop()); design = d; selected = null; persist(); sync(); syncButtons(); };

// ------------------------------------------------------------------ loop
function frameLoop(now) {
  requestAnimationFrame(frameLoop);
  for (const t of [...tweens]) { const k = Math.min(1, (now - t.t0) / t.dur); t.step(ease(k)); if (k >= 1) tweens.delete(t); }
  controls.update();
  placeEnds();
  if (renderer) renderer.render(scene, camera);
}

// ------------------------------------------------------------------ stay up to date
// Phones keep an open tab (and GitHub's 10 minute cache) long after a new version is out. On opening
// and on coming back to the tab, ask which version is current and reload if it isn't this one. The
// design on screen is a saved draft, so nothing is lost.
const BUILD = document.querySelector('meta[name=build]')?.content || '';
let lastCheck = 0;
async function checkVersion() {
  if (!BUILD || Date.now() - lastCheck < 20000) return; lastCheck = Date.now();
  try {
    const { v } = await (await fetch('version.json?t=' + Date.now(), { cache: 'no-store' })).json();
    if (v && v !== BUILD && new URLSearchParams(location.search).get('v') !== v) location.replace(location.pathname + '?v=' + v + location.hash);
  } catch (e) { }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
addEventListener('pageshow', checkVersion);

// ------------------------------------------------------------------ start
(async function start() {
  try {
    CAT = await (await fetch('catalog/catalog.json?v=' + Date.now())).json();
    CAT.pieces.forEach(p => { p.mesh = 'catalog/' + p.mesh; p.thumb = 'catalog/' + p.thumb; for (const k in p.files || {}) p.files[k] = 'catalog/' + p.files[k]; byId.set(p.id, p); });
    CAT.examples.forEach(x => x.file = 'catalog/' + x.file);
    requestAnimationFrame(frameLoop);
    const h = location.hash.match(/#d=([\w-]+)/);
    if (h) { loadDesign(fromLink(await unpack(h[1])), 'Opened from a link: Save keeps it'); history.replaceState(null, '', location.pathname); }
    else {
      const cur = store.get(LS.current, null);
      const ex = cur && !cur.id && !cur.dirty && CAT.examples.find(x => x.id === cur.source);
      if (ex) await openExample(ex);            // an example you haven't changed: always the latest version
      else if (cur && cur.pieces?.length && cur.pieces.every(p => entryFor(p.ref))) loadDesign(cur);
      else await openExample(CAT.examples.find(x => x.id === 'cliffs_and_tunnels') || CAT.examples[0]);
    }
  } catch (e) { console.error(e); toast("Couldn't load the catalogue"); }
  finally { $('#loader').classList.add('done'); }
})();
// for automated checks
window.__tl = { THREE, camera, controls, scene, renderer, layoutLights, get design() { return design; }, toYAML, graph: () => { const G = graph(); return { open: G.open.length, joints: G.joints.length }; } };
