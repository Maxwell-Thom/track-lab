// Track Lab phone viewer: tap a printed part, see it, share its file. No prose by design.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ICON = {
  share: '<svg viewBox="0 0 24 24"><path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 12v8h14v-8"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  focus: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/><circle cx="12" cy="12" r="2.5"/></svg>',
  size: '<svg viewBox="0 0 24 24"><path d="M4 20 20 4M4 14v6h6M14 4h6v6"/></svg>',
  weight: '<svg viewBox="0 0 24 24"><path d="M7 9h10l2 11H5z"/><circle cx="12" cy="6" r="2.5"/></svg>',
  plate: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></svg>',
  open: '<svg viewBox="0 0 24 24"><path d="M4 7h6l2 2h8v10H4z"/><path d="M12 12v5M9.5 14.5 12 17l2.5-2.5"/></svg>',
};

// ---------------- renderer, studio light ----------------
const canvas = $('#c');
// No WebGL (old phone, locked-down browser): the parts list, plates and file sharing still work.
let renderer = null;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
} catch (e) { console.warn('3D off:', e); document.body.classList.add('no3d'); }
const scene = new THREE.Scene();
if (renderer) {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
}
scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b2a6, 0.7));
const sun = new THREE.DirectionalLight(0xfff6ea, 2.3); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.8; sun.shadow.radius = 4;
scene.add(sun, sun.target);
const fill = new THREE.DirectionalLight(0xe8f0ff, 0.7); scene.add(fill, fill.target);
const catcher = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.2 }));
catcher.rotation.x = -Math.PI / 2; catcher.receiveShadow = true; scene.add(catcher);
const camera = new THREE.PerspectiveCamera(35, 1, 1, 50000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.08; controls.maxPolarAngle = Math.PI * 0.495;
controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

// ---------------- tiny tween engine ----------------
const tweens = new Set();
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
function tween(dur, step, done) {
  const tw = { t0: performance.now(), dur, step, done }; tweens.add(tw); return tw;
}
function runTweens(now) {
  for (const tw of [...tweens]) {
    const k = Math.min(1, (now - tw.t0) / tw.dur);
    tw.step(ease(k), k);
    if (k >= 1) { tweens.delete(tw); tw.done && tw.done(); }
  }
}

// ---------------- view framing (keeps the model in the part of the screen the sheet leaves free) ----------------
let shift = 0, shiftTarget = 0;
const SIDE = 428;                                    // desktop: the sheet is a panel on the right
const side = () => innerWidth >= 900 ? SIDE : 0;
function peekPx() { return 118; }
function syncPeek() { $('#sheet').style.setProperty('--peek', `calc(${peekPx()}px + var(--safe-b))`); resize(); }
function sheetCover() {
  if (innerWidth >= 900) return 0;
  const st = $('#sheet').dataset.state;
  return st === 'peek' ? peekPx() : st === 'half' ? innerHeight * 0.48 : innerHeight * 0.86;
}
function resize() {
  const w = innerWidth, h = innerHeight;
  if (renderer) renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  shiftTarget = Math.min(sheetCover(), h * 0.5) / 2;
}
addEventListener('resize', resize);
function applyShift() {
  shift += (shiftTarget - shift) * 0.14;
  const w = innerWidth, h = innerHeight;
  camera.setViewOffset(w, h, side() / 2, shift, w, h);
}

function fitDistance(box, d) {
  // distance along d that fits all 8 corners of box in the part of the screen the sheet leaves free
  const c = box.getCenter(new THREE.Vector3()), f = d.clone().negate();
  let right = new THREE.Vector3().crossVectors(f, camera.up);
  if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
  right.normalize();
  const up = new THREE.Vector3().crossVectors(right, f).normalize();
  const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const free = Math.max(0.35, (innerHeight - Math.min(sheetCover(), innerHeight * 0.5)) / innerHeight);
  const ty = tv * free * 0.92, tx = tv * camera.aspect * ((innerWidth - side()) / innerWidth) * 0.92;
  let dist = 0;
  for (let i = 0; i < 8; i++) {
    const p = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(c);
    const z = p.dot(f);
    dist = Math.max(dist, Math.abs(p.dot(right)) / tx - z, Math.abs(p.dot(up)) / ty - z);
  }
  return Math.max(dist, 60);
}
function homeDir(box) {
  // portrait: look along the layout's long side so it runs up the screen; landscape: look across it
  const s = box.getSize(new THREE.Vector3());
  const long = s.x >= s.z ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
  const short = s.x >= s.z ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
  const elongated = Math.max(s.x, s.z) > 1.6 * Math.min(s.x, s.z);
  if (camera.aspect < 0.85 && elongated)
    return long.multiplyScalar(0.62).addScaledVector(short, 0.06).add(new THREE.Vector3(0, 0.78, 0)).normalize();
  return short.multiplyScalar(0.78).addScaledVector(long, 0.32).add(new THREE.Vector3(0, 0.62, 0)).normalize();
}
function frameBox(box, dur = 900, dir) {
  const c = box.getCenter(new THREE.Vector3());
  const d = (dir || camera.position.clone().sub(controls.target)).normalize();
  const dist = fitDistance(box, d);
  const p0 = camera.position.clone(), t0 = controls.target.clone(), p1 = c.clone().addScaledVector(d, dist);
  tween(dur, k => { camera.position.lerpVectors(p0, p1, k); controls.target.lerpVectors(t0, c, k); });
}

// ---------------- state ----------------
let project = null, root = null, homeBox = null;
let meshes = [];                     // every mesh in the scene
const typeOf = new Map();            // instance id -> type record
let selected = null, filter = null;

const loader = new GLTFLoader();
async function load(pid) {
  $('#loader').classList.remove('done');
  clearSelection(true);
  if (root) { scene.remove(root); root.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); }
  const base = `projects/${pid}/`;
  project = await (await fetch(base + 'project.json?v=' + Date.now())).json();
  project.base = base;
  typeOf.clear();
  for (const t of project.types) for (const i of t.instances) typeOf.set(i, t);
  if (!renderer) {                      // lists and files only
    renderHeader(); renderParts(); renderPlates(); setSheet('half');
    $('#loader').classList.add('done'); return;
  }
  const g = await loader.loadAsync(base + 'scene.glb' + (project.scene_v ? '?v=' + project.scene_v : ''));
  root = g.scene;
  const trimeshMade = /trimesh/i.test(g.parser.json.asset?.generator || '');
  meshes = [];
  root.traverse(o => {
    if (!o.isMesh) return;
    let n = o, inst = null;
    while (n && !inst) { const id = (n.name || '').split('~')[0]; if (typeOf.has(id)) inst = id; n = n.parent; }
    const c = o.material.color.clone();
    if (trimeshMade) c.convertSRGBToLinear();          // trimesh writes sRGB bytes where glTF wants linear
    o.geometry = toCreasedNormals(o.geometry, THREE.MathUtils.degToRad(28));   // sharp edges stay sharp
    o.material = new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0, transparent: true, opacity: 1 });
    o.castShadow = o.receiveShadow = true;
    o.userData = { inst, type: inst && typeOf.get(inst), fade: 1, fadeTo: 1, glow: 0 };
    meshes.push(o);
  });
  scene.add(root);
  root.updateMatrixWorld(true);
  homeBox = new THREE.Box3().setFromObject(root);
  const c = homeBox.getCenter(new THREE.Vector3()), r = homeBox.getSize(new THREE.Vector3()).length() / 2;
  sun.position.set(c.x - r * 0.8, c.y + r * 1.6, c.z + r * 1.1); sun.target.position.copy(c);
  const sc = sun.shadow.camera; sc.left = sc.bottom = -r * 1.2; sc.right = sc.top = r * 1.2; sc.near = r * 0.2; sc.far = r * 6; sc.updateProjectionMatrix();
  fill.position.set(c.x + r * 1.5, c.y + r * 0.6, c.z - r); fill.target.position.copy(c);
  catcher.scale.set(r * 8, r * 8, 1); catcher.position.set(c.x, homeBox.min.y - 0.05, c.z);
  controls.minDistance = r * 0.08; controls.maxDistance = r * 6;
  // intro: swoop in from high above
  camera.position.copy(c).addScaledVector(new THREE.Vector3(0.2, 1, 0.3).normalize(), r * 5);
  controls.target.copy(c);
  frameBox(homeBox, 1500, homeDir(homeBox));
  renderHeader(); renderParts(); renderPlates();
  $('#loader').classList.add('done');
}

// ---------------- header: title + filament filter ----------------
function renderHeader() {
  const kg = (project.grams / 1000).toFixed(1);
  $('#title').innerHTML = `<b>${esc(project.name)}</b> <small>${(project.size_mm[0] / 1000).toFixed(1)}×${(project.size_mm[1] / 1000).toFixed(1)} m · ${kg} kg</small>`;
  const fs = project.types.map(t => t.filament);
  const used = fs.includes('multi') ? Object.keys(project.filaments) : [...new Set(fs.filter(f => project.filaments[f]))];
  $('#fils').innerHTML = used.map(f => `<button data-f="${f}" aria-label="${f}" aria-pressed="false"><span class="dot" style="background:${project.filaments[f]}"></span></button>`).join('');
  $('#fils').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    filter = filter === b.dataset.f ? null : b.dataset.f;
    $('#fils').querySelectorAll('button').forEach(x => { x.setAttribute('aria-pressed', x.dataset.f === filter); x.classList.toggle('dim', !!filter && x.dataset.f !== filter); });
    applyFades();
    if (filter) { const box = new THREE.Box3(); meshes.filter(m => m.userData.type?.filament === filter).forEach(m => box.expandByObject(m)); if (!box.isEmpty()) frameBox(box); }
  };
  $('#n-parts').textContent = project.types.reduce((a, t) => a + t.count, 0);
  $('#n-plates').textContent = project.plates.length;
}

function dot(f) {
  if (f === 'multi') return `<span class="dot" style="background:conic-gradient(${Object.values(project.filaments).join(',')})"></span>`;
  return `<span class="dot" style="background:${project.filaments[f] || '#999'}"></span>`;
}

// ---------------- parts list ----------------
function renderParts() {
  $('#parts').innerHTML = project.types.map((t, i) => `
    <li style="--i:${i}"><div class="row${selected === t ? ' on' : ''}" data-type="${esc(t.type)}">${dot(t.filament)}
      <span class="nm">${esc(t.name)}</span><span class="x">×${t.count}</span>
      ${t.plates.map(n => `<span class="chip plate-chip">${n}</span>`).join('')}
      ${t.personal ? `<span class="lock">${ICON.lock}</span>` : ''}</div></li>`).join('');
}
$('#parts').onclick = e => {
  const r = e.target.closest('.row'); if (!r) return;
  const t = project.types.find(x => x.type === r.dataset.type);
  select(t, true);
};

// ---------------- plates ----------------
function renderPlates() {
  $('#plates').innerHTML = project.plates.map((p, i) => {
    const pieces = Object.entries(p.pieces).map(([k, n]) => {
      const t = project.types.find(x => x.type === k);
      return `<span class="chip">${esc(t ? t.name : k)} ×${n}</span>`;
    }).join('');
    const thumb = p.png ? `<img src="${project.base + p.png}" alt="" loading="lazy">` : `<div class="ph" style="display:grid;place-items:center">${dot('multi')}</div>`;
    const act = p.file ? `<button class="act" data-file="${esc(p.file)}" data-name="${esc(project.name)}-plate-${p.n}.3mf" aria-label="Share plate ${p.n}">${ICON.share}</button>`
                       : `<button class="act ghost" disabled aria-label="Personal file">${ICON.lock}</button>`;
    return `<li style="--i:${i}"><div class="plate" id="plate-${p.n}">${thumb}
      <div class="meta"><div class="hd"><span class="chip plate-chip">${p.n}</span>${dot(p.filament)}<span class="chip">${ICON.weight}${p.grams} g</span></div>${pieces}</div>
      ${act}</div></li>`;
  }).join('');
}
$('#plates').onclick = e => { const b = e.target.closest('.act[data-file]'); if (b) shareFile(project.base + b.dataset.file, b.dataset.name); };

// ---------------- selection ----------------
function select(t, fromList) {
  selected = t;
  applyFades();
  renderCard();
  $('#parts').querySelectorAll('.row').forEach(r => r.classList.toggle('on', r.dataset.type === t.type));
  const box = new THREE.Box3();
  meshes.filter(m => m.userData.type === t).forEach(m => { box.expandByObject(m); m.userData.glow = 1; });
  if (!box.isEmpty()) frameBox(box, 850);
  if (fromList && innerWidth < 900) setSheet('peek');
  if (navigator.vibrate) navigator.vibrate(8);
}
function clearSelection(quiet) {
  selected = null; $('#card').hidden = true; syncPeek();
  $('#parts').querySelectorAll('.row.on').forEach(r => r.classList.remove('on'));
  if (!quiet) applyFades();
}
function applyFades() {
  for (const m of meshes) {
    const t = m.userData.type;
    let on = true;
    if (selected) on = t === selected;
    else if (filter) on = t?.filament === filter || (t?.filament === 'multi');
    m.userData.fadeTo = on ? 1 : 0.14;
  }
}
function renderCard() {
  const t = selected, c = $('#card');
  if (!t) { c.hidden = true; return; }
  const s = t.size_mm;
  c.innerHTML = `<div class="hd">${dot(t.filament)}<span>${esc(t.name)}</span><span class="x" style="color:var(--soft)">×${t.count}</span></div>
    <div class="btns">
      <button class="act ghost" id="c-focus" aria-label="Focus">${ICON.focus}</button>
      ${t.stl ? `<button class="act" id="c-share" aria-label="Share STL">${ICON.share}</button>` : `<button class="act ghost" disabled aria-label="Personal file">${ICON.lock}</button>`}
      <button class="act ghost" id="c-close" aria-label="Close">${ICON.close}</button></div>
    <div class="meta"><span class="chip">${ICON.size}${s[0]}×${s[1]}×${s[2]}</span><span class="chip">${ICON.weight}${t.grams_each} g</span>
      ${t.plates.map(n => `<button class="chip plate-chip" data-plate="${n}" style="border:0;cursor:pointer">${ICON.plate}${n}</button>`).join('')}</div>`;
  c.hidden = false; syncPeek();
  c.style.animation = 'none'; void c.offsetWidth; c.style.animation = '';
  $('#c-close').onclick = () => clearSelection();
  $('#c-focus').onclick = () => select(t);
  if (t.stl) $('#c-share').onclick = () => shareFile(project.base + t.stl, `${t.name.replace(/\s+/g, '-')}.stl`);
  c.querySelectorAll('[data-plate]').forEach(b => b.onclick = () => {
    showTab('plates'); setSheet('half');
    const el = $('#plate-' + b.dataset.plate);
    setTimeout(() => { el?.scrollIntoView({ behavior: 'smooth', block: 'center' }); el?.animate([{ boxShadow: '0 0 0 3px #f26a1b' }, { boxShadow: '0 0 0 0 transparent' }], { duration: 1200 }); }, 350);
  });
}

// ---------------- sharing ----------------
function toast(html) { const t = $('#toast'); t.innerHTML = html; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 1800); }
async function shareBlob(blob, name) {
  const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); toast(ICON.check); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast(ICON.check + esc(name));
}
async function shareFile(url, name) {
  toast('…');
  const blob = await (await fetch(url)).blob();
  shareBlob(blob, name);
}
$('#b-all').onclick = () => project && shareFile(project.base + 'all-files.zip', `${project.name.replace(/\s+/g, '-')}-print-files.zip`);
$('#b-list').onclick = () => {
  if (!project) return;
  const rows = [['part', 'count', 'filament', 'plates', 'size_mm', 'grams_each'],
    ...project.types.map(t => [t.name, t.count, t.filament, t.plates.join(' '), t.size_mm.join('x'), t.grams_each])];
  const csv = rows.map(r => r.map(v => /[",]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(',')).join('\n');
  shareBlob(new Blob([csv], { type: 'text/csv' }), `${project.name.replace(/\s+/g, '-')}-parts.csv`);
};

// ---------------- sheet: tabs and drag ----------------
function showTab(name) {
  document.querySelectorAll('#tabs [data-tab]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === name));
  $('#parts').hidden = name !== 'parts'; $('#plates').hidden = name !== 'plates';
  if (project) (name === 'parts' ? renderParts : renderPlates)();   // nothing to list before the first load
}
function setSheet(s) { $('#sheet').dataset.state = s; resize(); }
document.querySelectorAll('#tabs [data-tab]').forEach(b => b.onclick = () => {
  showTab(b.dataset.tab); if ($('#sheet').dataset.state === 'peek') setSheet('half');
});
(() => {
  const sheet = $('#sheet');
  const handles = [$('#grip'), $('#tabs')];
  let y0 = 0, t0 = 0, base = 0, dragging = false, moved = false;
  const states = () => ({ peek: innerHeight * 0.86 - peekPx(), half: innerHeight * 0.86 - innerHeight * 0.48, full: 0 });
  const start = (y, target) => {
    if (innerWidth >= 900) return false;
    if (target.closest('button') && target.closest('#tabs')) return false;   // buttons keep their tap
    dragging = true; moved = false; y0 = y; t0 = performance.now(); base = states()[sheet.dataset.state];
    sheet.classList.add('dragging'); return true;
  };
  const move = y => {
    if (!dragging) return;
    if (Math.abs(y - y0) > 4) moved = true;
    sheet.style.transform = `translateY(${Math.max(0, base + y - y0)}px)`;
  };
  const end = y => {
    if (!dragging) return; dragging = false; sheet.classList.remove('dragging'); sheet.style.transform = '';
    const dy = y - y0, v = dy / Math.max(1, performance.now() - t0), s = states(), at = base + dy;
    let next;
    if (!moved) next = sheet.dataset.state === 'peek' ? 'half' : 'peek';
    else if (v > 0.5) next = sheet.dataset.state === 'full' ? 'half' : 'peek';
    else if (v < -0.5) next = sheet.dataset.state === 'peek' ? 'half' : 'full';
    else next = Object.entries(s).sort((a, b) => Math.abs(a[1] - at) - Math.abs(b[1] - at))[0][0];
    setSheet(next);
  };
  const usePointer = 'PointerEvent' in window;
  for (const h of handles) {
    if (usePointer) h.addEventListener('pointerdown', e => { if (start(e.clientY, e.target)) e.preventDefault(); });
    else h.addEventListener('touchstart', e => { if (start(e.touches[0].clientY, e.target)) e.preventDefault(); }, { passive: false });
  }
  if (usePointer) {
    addEventListener('pointermove', e => move(e.clientY));
    addEventListener('pointerup', e => end(e.clientY));
    addEventListener('pointercancel', e => end(e.clientY));
  } else {
    addEventListener('touchmove', e => { if (dragging) { e.preventDefault(); move(e.touches[0].clientY); } }, { passive: false });
    addEventListener('touchend', e => end(e.changedTouches[0].clientY));
  }
})();

// ---------------- tap to pick ----------------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let down = null, lastPick = 0;
function pickAt(x, y) {
  if (!renderer || !meshes.length) return;
  lastPick = performance.now();
  const r = canvas.getBoundingClientRect();
  ndc.set((x - r.left) / r.width * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  camera.updateMatrixWorld();
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(meshes.filter(m => m.userData.fade > 0.5), false)[0];
  if (hit && hit.object.userData.type) select(hit.object.userData.type);
  else if (selected) clearSelection();
}
canvas.addEventListener('pointerdown', e => { if (e.isPrimary) down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
canvas.addEventListener('pointerup', e => {
  if (!down || !e.isPrimary) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t; down = null;
  if (moved > 10 || dt > 600) return;
  pickAt(e.clientX, e.clientY);
});
canvas.addEventListener('click', e => { if (performance.now() - lastPick > 400) pickAt(e.clientX, e.clientY); });

// ---------------- header buttons ----------------
$('#b-home').onclick = () => { if (!project || !homeBox) return; clearSelection(); filter = null; renderHeader(); applyFades(); frameBox(homeBox, 1000, homeDir(homeBox)); };
$('#b-projects').onclick = async () => {
  const list = await (await fetch('projects/index.json?v=' + Date.now())).json();
  const box = $('#projects'); box.hidden = false;
  box.querySelector('ul').innerHTML = list.map(p => `<li data-id="${esc(p.id)}">${ICON.plate}${esc(p.name)}</li>`).join('')
    + `<li class="tool" data-tool="1">${ICON.open}</li>`;
  box.onclick = e => { box.hidden = true; const li = e.target.closest('li'); if (li && li.dataset.tool) { location.href = 'tool.html'; return; } if (li) { history.replaceState(null, '', '?p=' + li.dataset.id); load(li.dataset.id); } };
};

// ---------------- loop ----------------
const clock = new THREE.Clock();
renderer?.setAnimationLoop(now => {
  runTweens(now);
  const dt = Math.min(clock.getDelta(), 0.05);
  for (const m of meshes) {
    const u = m.userData;
    u.fade += (u.fadeTo - u.fade) * Math.min(1, dt * 9);
    m.material.opacity = u.fade; m.material.depthWrite = u.fade > 0.6; m.castShadow = u.fade > 0.6;
    const pulse = 0;   // the selected part keeps its true colour; fading the rest is the highlight
    u.glow = Math.max(0, u.glow - dt * 1.4);
    m.material.emissive.setRGB(1, 0.42, 0.1).multiplyScalar(Math.max(pulse, u.glow * 0.6));
  }
  controls.update();
  applyShift();
  renderer.render(scene, camera);
});

// never leave the spinner up: any startup failure shows what can still be shown
addEventListener('error', () => $('#loader').classList.add('done'));
addEventListener('unhandledrejection', () => $('#loader').classList.add('done'));
resize();
showTab('parts');
load(new URLSearchParams(location.search).get('p') || 'over-and-under').catch(err => {
  $('#loader').classList.add('done'); toast('⚠ ' + esc(err.message || err));
});
