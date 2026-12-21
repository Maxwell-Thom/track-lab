// Track Lab viewer: look at 3D-print models, nothing more.
// Z is up and units are millimetres, like a slicer.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { ThreeMFLoader } from 'three/addons/loaders/3MFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PALETTE = ['#f26a1b', '#1f4fd8', '#c49a6c', '#2f9e66', '#b8323c', '#8a5cd1', '#d4a017', '#3a9fb8'];

// ---------- scene ----------
const stage = $('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.localClippingEnabled = true;
renderer.toneMapping = THREE.NeutralToneMapping;   // keeps filament colours true; no ACES crush on darks
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
stage.prepend(renderer.domElement);
const scene = new THREE.Scene();
// studio lighting: image-based room light for soft fill and reflections, plus key / fill / rim
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b2a6, 0.7));
const sun = new THREE.DirectionalLight(0xfff6ea, 2.4); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6; sun.shadow.radius = 4;
scene.add(sun, sun.target);
const fill = new THREE.DirectionalLight(0xe8f0ff, 0.7); scene.add(fill, fill.target);
const rim = new THREE.DirectionalLight(0xffffff, 1.0); scene.add(rim, rim.target);
const catcher = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.22 }));
catcher.receiveShadow = true; scene.add(catcher);
function placeLights(box) {
  // lights follow the model so every size gets the same look; the key comes from the front-left, high
  const c = box.getCenter(new THREE.Vector3()), r = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 50);
  const aim = (l, x, y, z) => { l.position.set(c.x + x * r, c.y + y * r, c.z + z * r); l.target.position.copy(c); };
  aim(sun, -1.2, -1.6, 2.4); aim(fill, 1.8, -0.6, 0.8); aim(rim, 0.6, 2.0, 1.4);
  const sc = sun.shadow.camera; sc.left = sc.bottom = -r * 1.3; sc.right = sc.top = r * 1.3; sc.near = r * 0.5; sc.far = r * 8; sc.updateProjectionMatrix();
  catcher.scale.set(r * 8, r * 8, 1); catcher.position.set(c.x, c.y, box.min.z - 0.05);
}
const persp = new THREE.PerspectiveCamera(35, 1, 0.5, 200000);
const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -100000, 100000);
let camera = persp;
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
const world = new THREE.Group(); scene.add(world);
const helpers = new THREE.Group(); scene.add(helpers);
const clip = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);
const models = [];
let wire = false;

function size() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false);
  persp.aspect = w / h; persp.updateProjectionMatrix();
  const s = ortho.userData.span || 500;
  ortho.left = -s * w / h; ortho.right = s * w / h; ortho.top = s; ortho.bottom = -s; ortho.updateProjectionMatrix();
}
new ResizeObserver(size).observe(stage);

// ---------- loading ----------
const loaders = {
  stl: buf => { const g = new STLLoader().parse(buf); return meshFrom(g); },
  ply: buf => { const g = new PLYLoader().parse(buf); g.computeVertexNormals(); return meshFrom(g); },
  obj: buf => new OBJLoader().parse(new TextDecoder().decode(buf)),
  '3mf': buf => new ThreeMFLoader().parse(buf),
  glb: buf => new Promise((ok, bad) => new GLTFLoader().parse(buf, '', g => {
    if (/trimesh/i.test(g.parser.json.asset?.generator || '')) g.scene.traverse(o => {
      if (o.isMesh && o.material?.color && !o.material.userData.srgbFixed) { o.material.color.convertSRGBToLinear(); o.material.userData.srgbFixed = true; }
      const a = o.isMesh && o.geometry.attributes.color; if (!a) return;
      const n = a.count, out = new Float32Array(n * 3), col = new THREE.Color();
      for (let i = 0; i < n; i++) { col.setRGB(a.getX(i), a.getY(i), a.getZ(i), THREE.SRGBColorSpace); out[i * 3] = col.r; out[i * 3 + 1] = col.g; out[i * 3 + 2] = col.b; }
      o.geometry.setAttribute('color', new THREE.BufferAttribute(out, 3));
    });
    g.scene.rotation.x = Math.PI / 2; ok(g.scene); }, bad)),
  gltf: buf => loaders.glb(buf),
  step: buf => loadStep(buf), stp: buf => loadStep(buf),
};

function meshFrom(geo) {
  if (!geo.attributes.normal) geo.computeVertexNormals();
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
}

let occt;
async function loadStep(buf) {
  hud('Loading the STEP reader (first time only)…');
  if (!occt) {
    await new Promise((ok, bad) => { const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/occt-import-js@0.0.23/dist/occt-import-js.js'; s.onload = ok; s.onerror = bad; document.head.append(s); });
    occt = await window.occtimportjs({ locateFile: f => 'https://cdn.jsdelivr.net/npm/occt-import-js@0.0.23/dist/' + f });
  }
  const res = occt.ReadStepFile(new Uint8Array(buf), { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001 });
  if (!res.success) throw new Error('STEP file could not be read');
  const group = new THREE.Group();
  for (const m of res.meshes) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(m.attributes.position.array, 3));
    if (m.attributes.normal) g.setAttribute('normal', new THREE.Float32BufferAttribute(m.attributes.normal.array, 3));
    g.setIndex(new THREE.Uint32BufferAttribute(m.index.array, 1));
    const mat = new THREE.MeshStandardMaterial();
    if (m.color) mat.userData.fileColor = new THREE.Color(...m.color);
    group.add(new THREE.Mesh(g, mat));
  }
  return group;
}

async function addFile(name, buf) {
  const ext = name.split('.').pop().toLowerCase();
  if (!loaders[ext]) { hud(`Can't open .${esc(ext)} files`); return; }
  hud(`Loading <b>${esc(name)}</b>…`);
  let obj;
  try { obj = await loaders[ext](buf); } catch (e) { hud(`Couldn't read <b>${esc(name)}</b>: ${esc(e.message || e)}`); return; }
  const color = PALETTE[models.length % PALETTE.length];
  let tris = 0;
  obj.traverse(o => {
    if (!o.isMesh) return;
    const keep = o.material && (o.material.vertexColors || o.material.userData?.fileColor || (o.material.color && ext !== 'stl' && ext !== 'ply' && o.material.color.getHex() !== 0xffffff));
    const vc = !!o.geometry.attributes.color && ext !== 'stl';
    const noNormals = !o.geometry.attributes.normal;               // e.g. trimesh GLBs: shade facets crisply
    if (noNormals) o.geometry.computeVertexNormals();
    const base = vc ? new THREE.Color(0xffffff) : keep ? (o.material.userData?.fileColor || o.material.color) : new THREE.Color(color);
    // printed PLA: matte, non-metallic
    o.material = new THREE.MeshStandardMaterial({ color: base, roughness: 0.62, metalness: 0, side: THREE.DoubleSide,
      vertexColors: vc, clippingPlanes: [clip], wireframe: wire, polygonOffset: true, polygonOffsetFactor: 1,
      flatShading: noNormals });
    o.castShadow = o.receiveShadow = true;
    o.userData.keepColor = !!keep;
    const g = o.geometry; tris += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
  });
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const m = { name, obj, color, tris: Math.round(tris), box, visible: true };
  models.push(m); world.add(obj);
  renderList(); updateBed(); fitAll(); hud(`<b>${esc(name)}</b> · ${dims(box)} · ${m.tris.toLocaleString()} triangles`);
}

function dims(b) { const s = b.getSize(new THREE.Vector3()); return `${s.x.toFixed(1)} × ${s.y.toFixed(1)} × ${s.z.toFixed(1)} mm`; }

async function openFiles(fileList) {
  for (const f of fileList) await addFile(f.name, await f.arrayBuffer());
}

// ---------- list ----------
function renderList() {
  document.body.classList.toggle('has-models', models.length > 0);
  if (!models.length) { $('list').innerHTML = '<li class="muted">Nothing loaded yet. Open a file or pick one from the gallery.</li>'; return; }
  $('list').innerHTML = models.map((m, i) => `<li data-i="${i}">
      <input type="checkbox" ${m.visible ? 'checked' : ''} aria-label="Show ${esc(m.name)}">
      <input type="color" value="${m.color}" aria-label="Colour of ${esc(m.name)}">
      <span class="name" title="${esc(m.name)}">${esc(m.name)}<br><small>${dims(m.box)}</small></span>
      <button aria-label="Remove ${esc(m.name)}">×</button></li>`).join('');
}
$('list').addEventListener('input', e => {
  const li = e.target.closest('li'); if (!li) return; const m = models[+li.dataset.i];
  if (e.target.type === 'checkbox') { m.visible = e.target.checked; m.obj.visible = m.visible; updateBed(); }
  if (e.target.type === 'color') { m.color = e.target.value; m.obj.traverse(o => { if (o.isMesh) { o.material.color.set(m.color); o.material.vertexColors = false; o.material.needsUpdate = true; } }); }
});
$('list').addEventListener('click', e => {
  const li = e.target.closest('li'); if (!li || li.dataset.i === undefined) return; const i = +li.dataset.i;
  if (e.target.tagName === 'BUTTON') { world.remove(models[i].obj); models.splice(i, 1); renderList(); updateBed(); return; }
  if (e.target.classList.contains('name')) { fitBox(models[i].box); hud(`<b>${esc(models[i].name)}</b> · ${dims(models[i].box)} · ${models[i].tris.toLocaleString()} triangles`); }
});
$('clear').addEventListener('click', () => { models.forEach(m => world.remove(m.obj)); models.length = 0; renderList(); updateBed(); clearMeasure(); });

// ---------- camera ----------
function allBox() {
  const b = new THREE.Box3();
  models.filter(m => m.visible).forEach(m => b.union(m.box));
  if (b.isEmpty()) b.set(new THREE.Vector3(0, 0, 0), new THREE.Vector3(200, 200, 100));
  return b;
}
let view = 'iso';
function fitBox(b, v = view) {
  view = v;
  const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
  const r = Math.max(s.length() / 2, 20);
  const dirs = { iso: [1, -1.3, 0.9], top: [0, -0.0001, 1], front: [0, -1, 0.0001], side: [1, 0, 0.0001] };
  const d = new THREE.Vector3(...dirs[v]).normalize();
  const dist = r / Math.sin(THREE.MathUtils.degToRad(persp.fov / 2)) * 1.1;
  camera.position.copy(c).addScaledVector(d, dist);
  controls.target.copy(c);
  ortho.userData.span = r * 1.1; size();
  camera.near = dist / 1000; camera.far = dist * 100; camera.updateProjectionMatrix();
  controls.update();
}
function fitAll(v) { const b = allBox(); placeLights(b); fitBox(b, v); }
document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => fitAll(b.dataset.view)));
$('ortho').addEventListener('click', e => {
  const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', on);
  const pos = camera.position.clone(); camera = on ? ortho : persp; camera.position.copy(pos); camera.up.set(0, 0, 1);
  controls.object = camera; fitAll();
});
$('wire').addEventListener('click', e => {
  wire = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', wire);
  world.traverse(o => { if (o.isMesh) o.material.wireframe = wire; });
});
$('shot').addEventListener('click', () => {
  const a = document.createElement('a'); a.href = renderer.domElement.toDataURL('image/png'); a.download = 'track-lab-view.png'; a.click();
});

// ---------- bed + grid ----------
function updateBed() {
  helpers.clear();
  const v = $('bed').value;
  const b = allBox(), s = b.getSize(new THREE.Vector3());
  const span = Math.max(400, Math.ceil(Math.max(s.x, s.y) * 1.4 / 100) * 100);
  const grid = new THREE.GridHelper(span, span / 10, 0x9aa3ad, 0xd5dae0);
  grid.rotation.x = Math.PI / 2; grid.material.transparent = true; grid.material.opacity = 0.5;
  const c = b.getCenter(new THREE.Vector3()); grid.position.set(Math.round(c.x / 10) * 10, Math.round(c.y / 10) * 10, Math.min(0, b.min.z));
  helpers.add(grid);
  if (!v) { $('fit').textContent = ''; return; }
  const [bx, by, bz] = v.split(',').map(Number);
  const box = new THREE.Box3Helper(new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(bx, by, bz)), 0xf26a1b);
  const vis = models.filter(m => m.visible);
  if (vis.length) box.position.set(c.x - bx / 2, c.y - by / 2, b.min.z);
  helpers.add(box);
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(bx, by), new THREE.MeshBasicMaterial({ color: 0xf26a1b, transparent: true, opacity: 0.06, depthWrite: false }));
  plate.position.set(box.position.x + bx / 2, box.position.y + by / 2, b.min.z - 0.05); helpers.add(plate);
  $('fit').innerHTML = vis.length ? vis.map(m => { const q = m.box.getSize(new THREE.Vector3());
    const ok = (q.x <= bx && q.y <= by) || (q.y <= bx && q.x <= by); const okz = q.z <= bz;
    return `${esc(m.name)}: ${ok && okz ? '<b style="color:#2f9e66">fits</b>' : '<b style="color:#d1342f">too big</b>'}`; }).join('<br>') : '';
}
$('bed').addEventListener('change', updateBed);

// ---------- section ----------
function updateSection() {
  const ax = $('secAxis').value; $('secPos').disabled = !ax;
  if (!ax) { clip.normal.set(0, 0, -1); clip.constant = 1e9; return; }
  const b = allBox(); const t = +$('secPos').value / 1000;
  const lo = b.min[ax], hi = b.max[ax]; const p = lo + (hi - lo) * t;
  const n = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[ax].map(v => v * (flip ? 1 : -1));
  clip.normal.set(...n); clip.constant = flip ? -p : p;
  hud(`Section at ${ax.toUpperCase()} = <b>${p.toFixed(1)} mm</b>`);
}
let flip = false;
$('secAxis').addEventListener('change', updateSection);
$('secPos').addEventListener('input', updateSection);
$('secFlip').addEventListener('click', () => { flip = !flip; updateSection(); });
updateSection();

// ---------- measure ----------
let measuring = false, pts = [];
const mGroup = new THREE.Group(); scene.add(mGroup);
function clearMeasure() { mGroup.clear(); pts = []; }
$('measure').addEventListener('click', e => {
  measuring = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', measuring);
  clearMeasure(); hud(measuring ? 'Click two points on the model.' : '');
});
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2(); let down;
renderer.domElement.addEventListener('pointerdown', e => down = [e.clientX, e.clientY]);
renderer.domElement.addEventListener('pointerup', e => {
  if (!measuring || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
  const r = renderer.domElement.getBoundingClientRect();
  ptr.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const hit = ray.intersectObjects(world.children, true).find(h => clip.distanceToPoint(h.point) >= -1e-6 || $('secAxis').value === '');
  if (!hit) return;
  if (pts.length === 2) clearMeasure();
  pts.push(hit.point.clone());
  const dot = new THREE.Mesh(new THREE.SphereGeometry(allBox().getSize(new THREE.Vector3()).length() / 300 + 0.3), new THREE.MeshBasicMaterial({ color: 0x1f4fd8, depthTest: false }));
  dot.position.copy(hit.point); dot.renderOrder = 10; mGroup.add(dot);
  if (pts.length === 2) {
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x1f4fd8, depthTest: false })); line.renderOrder = 10; mGroup.add(line);
    const d = pts[1].clone().sub(pts[0]);
    hud(`Distance <b>${d.length().toFixed(2)} mm</b> · ΔX ${d.x.toFixed(2)} · ΔY ${d.y.toFixed(2)} · ΔZ ${d.z.toFixed(2)}`);
  } else hud(`Point 1 at ${hit.point.x.toFixed(2)}, ${hit.point.y.toFixed(2)}, ${hit.point.z.toFixed(2)}. Click the second point.`);
});

// ---------- drop + files ----------
$('file').addEventListener('change', e => openFiles(e.target.files));
addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('dragging'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('dragging'); openFiles(e.dataTransfer.files); });

// ---------- gallery ----------
let galleryItems = [];
async function loadGallery() {
  try {
    const items = galleryItems = await (await fetch('models/index.json?v=8')).json();
    $('gallery').innerHTML = items.map((m, i) => `<li data-i="${i}"><span class="name">${esc(m.name)}<br><small>${esc(m.note || '')}</small></span></li>`).join('');
    $('gallery').onclick = async e => { const li = e.target.closest('li'); if (!li) return; const m = items[+li.dataset.i];
      const want = 'm=' + encodeURIComponent(m.file);
      if (location.hash.slice(1) === want) await fetchModel(m.file, m.name); else location.hash = want; };  // hashchange loads it
    const h = new URLSearchParams(location.hash.slice(1)).get('m');
    if (h) { const m = items.find(x => x.file === h); if (m) fetchModel(m.file, m.name); }
  } catch { $('gallery').innerHTML = '<li class="muted">No gallery on this site.</li>'; }
}
async function fetchModel(file, name) {
  hud(`Downloading <b>${esc(name)}</b>…`);
  const buf = await (await fetch('models/' + file)).arrayBuffer();
  await addFile(file.split('/').pop(), buf);
}

addEventListener('hashchange', () => {
  const h = new URLSearchParams(location.hash.slice(1)).get('m');
  const m = h && galleryItems.find(x => x.file === h);
  if (m) fetchModel(m.file, m.name);
});
function hud(html) { $('hud').innerHTML = html || 'Drag to orbit · right-drag to pan · scroll to zoom'; $('hud').hidden = false; }
hud();
updateBed(); fitAll(); loadGallery();
(function loop() { requestAnimationFrame(loop); controls.update(); renderer.render(scene, camera); })();
