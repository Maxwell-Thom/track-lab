// Track Lab: build Hot Wheels and wooden-train layouts on a phone. Tap a shape and it is placed at the glowing end;
// tap a piece to change it. The rules live in model.js, the 3D in view.js; this file is the hands-on part.
import { Catalogue, Layout, TILES, tileOf, sizeLabel, PARTNER, kindOf, newUid, sameParams, rowMajor } from '#model';
import { View, THREE } from '#view';
import { pinPage } from '#nav';
import { CATS, cards, search, item } from '#find';
import { Sim, fitWord } from '#mech';
import { sign } from '#mend';
import { Asking, names, bare as short, outcome } from '#plan';
import { shape, ico } from '#icons';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DOT = { blue: '#1E5AC8', black: '#1C1C1E', green: '#1C7846', white: '#F0F0EC' };
const sysOf = k => k === 'brio' ? 'rail' : 'road';
const hm = h => h < .92 ? `${Math.max(5, Math.round(h * 12) * 5)} min` : h < 9.75 ? `${Math.round(h * 2) / 2} h`.replace('.5', '½') : `${Math.round(h)} h`;              // how long it prints
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const buzz = n => { try { navigator.vibrate && navigator.vibrate(n); } catch (e) { } };
addEventListener('error', e => { $('#loader').classList.add('done'); console.error(e.error || e.message); });
addEventListener('unhandledrejection', e => { $('#loader').classList.add('done'); console.error(e.reason); });

// ------------------------------------------------------------------ state
let CAT, L, view;
let D = { id: null, name: 'New layout', source: null };        // the open design; its pieces live in L
let active = null, sys = 'road', last = null, sel = null, mode = 'build', swapping = false;
let issues = [], fin = null, undo = [], redo = [], opened = '[]';
const sizeMem = {};
const LS = { designs: 'tracklab.designs.v1', current: 'tracklab.current.v1' };
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } } };

// ------------------------------------------------------------------ toast
let toastT;
function toast(msg, act, ms) {
  const t = $('#toast'); t.innerHTML = `<span>${esc(msg)}</span>` + (act ? `<button>${esc(act.label)}</button>` : ''); t.classList.add('on');
  if (act) t.querySelector('button').onclick = () => { hush(); act.do(); };
  clearTimeout(toastT); toastT = setTimeout(hush, ms || (act ? 6500 : 2600));
}
function hush() { $('#toast').classList.remove('on'); }

// ------------------------------------------------------------------ saving: everything you do is kept, in My designs
let saveT;
const packed = () => L.pieces.map(p => ({ uid: p.uid, ref: p.ref, mirror: p.mirror, matrix: p.matrix, anchor: p.anchor }));
function save(now) {
  if (solo) return;                                // a piece being tried out on its own is nobody's layout
  clearTimeout(saveT); saveT = setTimeout(() => {
    if (!D.id) { store.set(LS.current, D.source ? { ex: D.source } : { none: 1 }); return; }
    const all = store.get(LS.designs, []), i = all.findIndex(d => d.id === D.id), old = i >= 0 ? all[i] : {};
    const rec = { id: D.id, name: D.name, updated: Date.now(), n: L.pieces.length, thumb: view.thumb() || old.thumb || null, data: { name: D.name, source: D.source, pieces: packed() } };
    if (i >= 0) all.splice(i, 1); all.unshift(rec);
    if (!store.set(LS.designs, all)) { all.forEach((d, k) => { if (k) d.thumb = null; }); if (!store.set(LS.designs, all)) toast('This phone is out of space for designs'); }
    store.set(LS.current, { id: D.id });
  }, now ? 0 : 500);
}
function own() {                                  // the first change to a ready-made layout makes it yours
  if (D.id) return; D.id = 'd' + Date.now().toString(36);
  const all = store.get(LS.designs, []); let n = D.source ? `My ${D.name}` : D.name; const has = x => all.some(d => d.name === x);
  if (has(n)) { let k = 2; while (has(`${n} ${k}`)) k++; n = `${n} ${k}`; } D.name = n;
}

// ------------------------------------------------------------------ opening
function clean(pieces) {                          // drop anything today's catalogue no longer has; -> [pieces, dropped]
  const ok = []; let gone = 0; const ids = new Set();
  for (let p of pieces || []) {
    p = CAT.renew(p); const e = p.ref && CAT.entry(p.ref), m = p.matrix; if (!e || !Array.isArray(m) || m.length < 3 || m.flat().some(v => !Number.isFinite(v))) { gone++; continue; }
    let uid = String(p.uid || newUid()); if (ids.has(uid)) uid = newUid(); ids.add(uid);
    ok.push({ uid, ref: { piece: e.id, gen: e.gen, params: e.params }, mirror: !!p.mirror && e.mirror, matrix: m.length === 3 ? [...m, [0, 0, 0, 1]] : m, anchor: p.anchor || null });
  }
  return [ok, gone];
}
function open(d, msg) {
  peek = null; for (const k in sizeMem) delete sizeMem[k];      // sizes are remembered within a layout, not from the one before
  stopRun(); const [pieces, gone] = clean(d.pieces);
  D = { id: d.id || null, name: d.name || 'New layout', source: d.source || null }; L = new Layout(CAT, pieces); opened = JSON.stringify(packed());
  many = []; undo = []; redo = []; sel = last = null; mode = 'build'; swapping = false; active = pickEnd(); if (active) sys = sysOf(L.port(active.uid, active.port).kind); else if (pieces.length) sys = 'road';
  refresh([]); view.fit(0); save(true);
  if (gone) toast(`${plural(gone, 'piece')} from an older catalogue ${gone === 1 ? 'was' : 'were'} left out`); else if (msg) toast(msg);
}
async function openExample(x) {
  const d = await (await fetch('catalog/' + x.file)).json();
  open({ name: x.name, source: x.id, pieces: d.pieces.map(p => ({ uid: p.id, ref: { piece: p.piece, gen: p.gen, params: p.params }, mirror: p.mirror, matrix: p.matrix, anchor: null })) });
}
function pickEnd(prefer) {                        // which open end to build from
  const o = L.graph().open; if (!o.length) return null;
  const good = p => p.name === 'out' || p.name === 'road_out' || p.name === 'rail_out' ? 0 : 1;
  const c = [...o].filter(p => !prefer || sysOf(p.kind) === prefer).sort((a, b) => good(a) - good(b)); return c[0] ? { uid: c[0].uid, port: c[0].name } : null;
}

// ------------------------------------------------------------------ after every change
function snap() { undo.push(JSON.stringify({ p: L.pieces, active, last, sys })); if (undo.length > 120) undo.shift(); redo = []; }
function restore(s) { many = []; const o = JSON.parse(s); L = new Layout(CAT, o.p); active = o.active; last = o.last; sys = o.sys; if (sel && !L.get(sel)) sel = null; mode = sel ? 'piece' : 'build'; swapping = false; refresh([]); own(); save(); if (active) view.follow(endPos(active)); }
const endPos = a => { const p = L.port(a.uid, a.port); return p ? p.pos.clone().addScaledVector(p.dir, 20) : new THREE.Vector3(); };
function changed(fresh = []) { own(); L.touch(); refresh(fresh); save(); }
let finT, finN = 0;
function refresh(fresh) {
  settle();
  if (active) { const G = L.graph(), p = L.port(active.uid, active.port); if (!p || (G.joined.has(active.uid + '.' + active.port) && !active.insert)) active = null; }
  if (last && !L.get(last)) last = null;
  issues = L.pieces.length ? L.issues(active) : [];
  view.sync(L, fresh); view.mark(mode === 'try' ? null : mode === 'many' ? new Set(many) : sel, new Set(issues.filter(i => i.type !== 'high' && i.type !== 'clash').flatMap(i => i.uids.slice(0, 1))));
  fin = null; view.ghosts(null); const n = ++finN; clearTimeout(finT);
  if (active && !active.insert && mode === 'build') finT = setTimeout(() => { if (n === finN) findFinish(n); }, 60);
  $('#start').hidden = !!L.pieces.length || mode === 'run'; if (!L.pieces.length) drawStart();
  drawTop(); drawDock(); drawMarks();
}
// The ways on from here to another loose end: the plain one at once, then, a slice at a time so nothing stutters, others:
// round what is in the way, over it, or simply a different line. fin: { all: [{ s, loop }], i }
function findFinish(n) {
  const A = active && L.port(active.uid, active.port); if (!A || A.kind !== kindOf(sys)) return;
  const mine = L.reach(active.uid, null), all = L.graph().open.filter(p => p.kind === A.kind && !(p.uid === A.uid && p.name === A.name));
  all.sort((a, b) => (mine.has(b.uid) - mine.has(a.uid)) || a.pos.distanceTo(A.pos) - b.pos.distanceTo(A.pos)); if (!all.length) return;
  let best = null;
  for (const b of all.slice(0, 5)) { const s = L.finish(active, { uid: b.uid, port: b.name }, { limit: 40 }); if (s && s.length && s.length <= 12 && (!best || s.length < best.s.length)) best = { s, b, loop: mine.has(b.uid) }; if (best && best.loop && best.s.length < 4) break; }
  if (best) { fin = { all: [best], i: 0 }; showFin(); }
  if (!CAT.shape || Math.abs(A.dir.z) > .01) return; const goals = best ? [best.b] : all.slice(0, 2); let g = 0, job = L.routing(active, { uid: goals[0].uid, port: goals[0].name }, { n: 4 }), spent = 0;
  const go = () => {
    if (n !== finN) return; const t = performance.now(), done = job.step(9); spent += performance.now() - t; if (!done && spent < (job.out.length ? 900 : 2200)) return void (finT = setTimeout(go, 14));
    const more = job.out.filter(w => w.list.length <= 16).map(w => ({ s: w.list, loop: mine.has(goals[g].uid), sig: w.sig })); if (fin) { const have = new Set(fin.all.map(x => x.sig || sign(x.s))); fin.all.push(...more.filter(x => !have.has(x.sig))); } else if (more.length) fin = { all: more, i: 0 };
    if (!fin && ++g < goals.length) { job = L.routing(active, { uid: goals[g].uid, port: goals[g].name }, { n: 4 }); spent = 0; return void (finT = setTimeout(go, 14)); }
    if (!fin && all.some(p => mine.has(p.uid))) { const b = all.find(p => mine.has(p.uid)); fin = { all: [], i: 0, b: { uid: b.uid, port: b.name } }; }
    if (!fin && all.length) fin = { all: [], i: 0 }; if (fin) showFin();
  };
  finT = setTimeout(go, 30);
}
function showFin() {                              // draw the way that is up now as ghosts
  const w = fin.all[fin.i]; if (w) { const list = []; let at = L.port(active.uid, active.port); const t = new Layout(CAT, [...L.pieces]);
    for (const c of w.s) { const o = again(t, at, c); if (!o) { fin.all.splice(fin.i, 1); fin.i = 0; if (!fin.all.length) fin = null; else return showFin(); return drawDock(); } const pc = t.add(o); list.push({ e: c.e, M: t.matrix(pc) }); at = t.port(pc.uid, o.exit); } view.ghosts(list); }
  drawDock();
}
const again = (lay, at, c) => lay.options(sysOf(at.kind), at, e => e === c.e).find(o => o.ok && o.port === c.port && o.mirror === c.mirror);

// ------------------------------------------------------------------ building
function spot() { const p = active && L.port(active.uid, active.port); return p && sysOf(p.kind) === sys ? p : null; }
function choose(lay, at, tile, size, hand) {      // the piece this shape means here: right height, right slope, the size you like
  const o = lay.options(sys, at, tile.of).filter(c => !tile.want || tile.want(c)), ok = o.filter(c => c.ok);
  if (!ok.length) return { why: o.length ? o.map(c => c.why) : ['none'], o };
  const want = size || sizeMem[sys + tile.id], flat = c => c.e.type.includes('climb') && c.e.type !== 'climb' ? 1 : 0;
  const rank = c => (want && c.e.size === want && (!sizeMem[sys + tile.id + 't'] || sizeMem[sys + tile.id + 't'] === c.e.type) ? 0 : 10) + (['216', 'M', 'Straight', 'Parallel', 'Junction', 'Level'].includes(c.e.size) ? 0 : 2) + flat(c) + (hand !== undefined ? (c.mirror === hand ? 0 : .5) : c.mirror === !!c.e.default_mirror ? 0 : .5) + (c.port === 'in' || c.port === 'road_in' ? 0 : .2);
  return { c: ok.sort((a, b) => rank(a) - rank(b))[0] };
}
function put(c, at) {                             // place one piece; what already hangs on an inserted spot moves along
  const lay = L; if (!at && lay.pieces.length) { const b = lay.box(); c.M.setPosition(b.max.x + 110 - Math.min(0, c.e.bounds[0][0]), (b.min.y + b.max.y) / 2, c.M.elements[14]); }
  let tail = null; if (at && active && active.insert) { const nb = lay.neighbours(at.uid).find(n => n.mine.name === at.name); if (nb) tail = { port: nb.other, set: lay.reach(nb.other.uid, at.uid) }; }
  const pc = lay.add(c); last = pc.uid; sizeMem[sys + (tileOf(c.e, c)?.id || '')] = c.e.size;
  if (tail && !tail.set.has(at.uid)) { const q = lay.port(pc.uid, c.exit); if (q) { const T = matrixTo(q, tail.port); for (const u of tail.set) { const o = lay.get(u); o.matrix = rowMajor(T.clone().multiply(new THREE.Matrix4().set(...o.matrix.flat()))); } lay.touch(); } }
  const G = lay.graph(), free = G.open.filter(p => p.uid === pc.uid && sysOf(p.kind) === sys);
  const nx = free.find(p => p.name === c.exit) || free[0];
  active = active && active.insert && c.exit && !nx ? { uid: pc.uid, port: c.exit, insert: true } : nx ? { uid: pc.uid, port: nx.name } : null;
  return pc;
}
function matrixTo(q, p) { const f = x => new THREE.Matrix4().makeBasis(x.dir, new THREE.Vector3().crossVectors(x.up, x.dir), x.up).setPosition(x.pos); return f({ ...q, dir: q.dir.clone().negate() }).multiply(f(p).invert()); }
function done(fresh, joinsBefore, slid) {
  const closed = !active && L.graph().joints.length > joinsBefore + fresh.length - (joinsBefore ? 0 : 1);
  changed(fresh); buzz(closed ? 24 : 8);
  if (!active) { const o = L.graph().open; if (closed) { if (!o.length) { toast(slid ? 'It all closes: one loop moved over to fit' : 'Loop closed', { label: 'Test run', do: startRun }); } else toast('Joined up'); } active = closed ? pickEnd(sys) || null : pickEnd(sys); if (active) refresh([]); }
  setTimeout(() => { if (L.pieces.length <= 1 || (closed && !L.graph().open.length)) view.fit(600, L.pieces.length > 1); else if (active) view.follow(endPos(active)); else if (last && L.get(last)) view.follow(L.boxOf(L.get(last)).getCenter(new THREE.Vector3())); }, 40);
}
const tap = id => tapTile(TILES.find(t => t.id === id));
function tapTile(tile) {
  hush();
  if (swapping) return swapTo(tile);
  const at = spot(), J = L.graph().joints.length;
  if (tile.section) return section(tile, at);
  const r = choose(L, at, tile);
  if (!r.c) return explain(tile, at, r);
  if (at && active.insert && closed(active)) return planAdd(active, r.c);
  snap(); const pc = put(r.c, at), slid = at && r.c.e.P.length > 2 && L.snug(pc.uid); if (slid && active && !L.graph().open.some(p => p.uid === active.uid && p.name === active.port)) active = null; sel = null; mode = 'build'; done([pc.uid], J, slid);
}
function section(tile, at) {
  const t = new Layout(CAT, [...L.pieces]), list = []; let p = at;
  for (const id of tile.section[sys]) { const r = choose(t, p, TILES.find(x => x.id === id), id === 'bridge' ? undefined : 'Straight'); if (!r.c) return explain(tile, at, r); list.push(r.c); const pc = t.add(r.c); p = t.port(pc.uid, r.c.exit); }
  if (!at && L.pieces.length) return tapAll(list);
  tapAll(list);
}
function tapAll(list) {
  if (list.length && spot() && active.insert && closed(active)) return planAdd(active, list);
  const J = L.graph().joints.length; snap(); const fresh = []; let at = spot();
  for (const c of list) { const o = at ? again(L, at, c) : c; if (!o) break; const pc = put(o, at); fresh.push(pc.uid); at = active ? L.port(active.uid, active.port) : null; if (!at) break; }
  sel = null; mode = 'build'; done(fresh, J);
}
// say why a shape won't go here, and offer the way round it
function explain(tile, at, r) {
  const name = tile.label, why = new Set(r.why); buzz(20);
  if (!at) return toast(`Pick an end to build from first`);
  const h = L.level(at), slope = L.sloped(at);
  if (tile.section && (h > 6 || slope)) return toast('Over starts from the floor: up, across and down again', h > 6 ? { label: 'Come down first', do: () => level(0) } : null);
  if (slope) { const up = at.dir.z > 0; return toast(`This end is on a slope. ${up ? 'Go on up' : 'Go on down'} first.`, { label: up ? 'Up' : 'Down', do: () => tap(up ? 'up' : 'down') }); }
  if (tile.id === 'down') return toast("You're on the floor already");
  if (tile.id === 'up') return toast('This is as high as it goes');
  if (h > 6 && why.has('air')) return toast(`${name}: only on the floor`, { label: 'Come down, add it', do: () => level(0, tile) });
  if (h <= 6 && why.has('under')) return toast(`${name}: only up high`, { label: 'Climb, add it', do: () => level(1, tile) });
  if (sys === 'rail') return toast(at.gender === 'male' ? 'This end is a peg. Add a hole adapter first.' : 'This end is a hole. Add a peg adapter first.', { label: 'Adapter', do: () => tap('adapter') });
  toast(`${name} doesn't fit here`);
}
function level(up, then) {                        // climb or come down as far as needed, then add the shape
  const t = new Layout(CAT, [...L.pieces]), list = []; let p = spot(); if (!p) return;
  for (let k = 0; k < 3; k++) { if (!t.sloped(p) && (up ? t.level(p) > 6 : t.level(p) < 6)) break; const r = choose(t, p, TILES.find(x => x.id === (up ? 'up' : 'down')), 'Straight'); if (!r.c) break; list.push(r.c); const pc = t.add(r.c); p = t.port(pc.uid, r.c.exit); }
  if (then) { const r = choose(t, p, then); if (r.c) list.push(r.c); }
  if (list.length) tapAll(list);
}
function finishLoop() { if (!fin) return; const a = active; ask({ title: fin.all[0]?.loop === false ? 'Join them up' : 'Finish the loop', why: 'Pick how. The first is the least work', gen: L.planFinish(a), close: true }); }
// take over a mended layout
function take(r) { L = new Layout(CAT, r.lay.pieces); if (sel && !L.get(sel)) { sel = null; if (mode !== 'many') mode = 'build'; } if (last && !L.get(last)) last = null; if (active && !L.port(active.uid, active.port)) active = null; }


// ------------------------------------------------------------------ changing a piece
function select(uid) {
  many = [];  swapping = false; hush(); const had = sel; if (!uid || !L.get(uid)) { sel = null; mode = 'build'; } else { sel = uid; mode = 'piece'; buzz(6); } refresh([]);
  if (!sel) return stepBack(); if (mode === 'try') closer(sel, had); else { const b = L.boxOf(L.get(sel)); view.follow(b.getCenter(new THREE.Vector3())); }
}
// A chosen piece that can move is live at once: lever, arc and reading. No mode to go into or come out of.
let panel = 'move', peek = null;
function settle() {
  const live = !solo && !swapping && (mode === 'piece' || mode === 'try') && sel && L.get(sel) && simOf(sel);
  if (solo) return; if (live) { mode = 'try'; if (!tr || tr.uid !== sel) { dropAll(); tr = fresh(sel); } } else { dropAll(); if (mode === 'try') mode = sel && L.get(sel) ? 'piece' : 'build'; }
}
const fresh = uid => ({ uid, j: 0, cut: 0, p: null, pin: false, from: simOf(uid).J.map(j => j.q) });
function dropAll() { const s = tr && simOf(tr.uid); if (s) { s.J.forEach((_, i) => s.drop(i)); s.fit = 0; } printFit = 0; tr = null; }
const shapeOf = uid => { const s = simOf(uid); return view.shape(uid, s.J.map(x => [0, .25, .5, .75, 1].map(k => view.joint(x.s, x.s.lo + k * (x.s.hi - x.s.lo))))); };
function closer(uid, had) {                       // too small to take hold of: come nearer, and remember the way back
  const r = view.rect(), P = shapeOf(uid).filter((_, i) => i % 5 === 0).map(p => view.screen(view.world.worldToLocal(p.clone()))), X = P.map(p => p.x), Y = P.map(p => p.y), w = Math.max(...X) - Math.min(...X), h = Math.max(...Y) - Math.min(...Y);
  const inside = Math.min(...X) > 6 && Math.max(...X) < innerWidth - 6 && Math.min(...Y) > r.t - 30 && Math.max(...Y) < r.b + 26; const G = grips().map(g => view.screen(g.at())), crowd = G.length > 1 && Math.hypot(G[0].x - G[1].x, G[0].y - G[1].y) < 70; if (inside && !crowd && Math.max(w / (r.r - r.l), h / (r.b - r.t)) > .7) return;
  if (!peek) peek = { pos: view.camera.position.clone(), tgt: view.controls.target.clone() }; aim(!crowd && (!!had || view.planMode)); peek.at = view.touched;
}
function stepBack() { if (!peek) return; const p = peek; peek = null; if (view.touched === p.at) view.move(p.pos, p.tgt, 450); }
function afterSwap(r, what) {
  changed([]); const p = L.get(sel || last); if (!r) return;
  if (r.broke) toast(`${what ? what + '. ' : ''}The loop is open there now.`, { label: 'Undo', do: doUndo }); else if (what) toast(what, null, 1500);
  if (mode === 'build' && active) view.follow(endPos(active)); else if (p) view.follow(L.boxOf(p).getCenter(new THREE.Vector3()));
}
function keepEnd(uid, r) {                        // after a change to the piece you build from, carry on from its far end
  const pc = L.get(uid), free = L.graph().open.filter(p => p.uid === uid); if (active && active.uid === uid && free.length) { const x = free.find(p => p.name === PARTNER[pc.anchor]) || free[0]; active = { uid, port: x.name }; } return r;
}
const sameWay = (o, tile, cur) => (tile.id === 'left' || tile.id === 'right' ? Math.sign(o.turn) === Math.sign(cur.turn) : (!tile.want || tile.want(o)) && (!o.turn || !cur.turn || Math.sign(o.turn) === Math.sign(cur.turn))) && Math.sign(Math.round(o.rise)) === Math.sign(Math.round(cur.rise));
function current(uid) {                           // how this piece sits: from its anchor to its far end
  const pc = L.get(uid), e = L.e(pc), a = L.anchorOf(pc); return L.optionsFor(uid, x => x === e).find(o => o.port === a && o.mirror === pc.mirror) || { e, port: a, turn: 0, rise: 0, mirror: pc.mirror };
}
function sizes(uid) {
  const cur = current(uid), tile = tileOf(cur.e, cur); if (!tile) return [];
  const m = new Map(); for (const o of L.optionsFor(uid, tile.kin || tile.of)) { if (!o.ok || (tile.want && !tile.want(o)) || !sameWay(o, tile, cur)) continue; const k = sizeLabel(o.e), was = m.get(k), sc = (o.port === cur.port ? 0 : 2) + (o.mirror === cur.mirror ? 0 : 1); if (!was || sc < was.sc) m.set(k, { o, sc, on: o.e === cur.e }); }
  const ord = ['54', '72', '108', '144', '216', 'Diagonal 2', 'Diagonal 3', 'Diagonal 4', 'S', 'M', 'L', 'XL', '45°', 'Brio', 'Brio small'];
  return [...m].map(([k, v]) => ({ k, ...v })).sort((a, b) => (ord.indexOf(a.k) + 99 * (ord.indexOf(a.k) < 0)) - (ord.indexOf(b.k) + 99 * (ord.indexOf(b.k) < 0)));
}
// Change a piece. In a loop something else has to make up for it: then you get to see what could.
function change(uid, c, what) {
  const t = new Layout(CAT, L.pieces.map(p => ({ ...p }))), breaks = t.swap(uid, c).broke;
  if (breaks && c.exit) { const A = new Asking(L.planChange(uid, c)); A.step(60); const p = A.all.find(p => p.how.kind === 'none' && !p.left); if (!p) return planChange(uid, c, what); snap(); take(p); changed([]); buzz(10); return toast(what || 'The loop still closes', { label: 'Undo', do: doUndo }, 2500); }
  snap(); const k = keepEnd(uid, L.swap(uid, c)); if (k.broke) { const far = c.exit && L.port(uid, c.exit); if (far && !L.graph().joined.has(uid + '.' + c.exit)) { active = { uid, port: c.exit }; sys = sysOf(far.kind); } } afterSwap(k, what);
}
function resize(uid, k) { const s = sizes(uid).find(x => x.k === k); if (!s || s.on) return; const t = tileOf(s.o.e, s.o); if (t) sizeMem[sys + t.id] = s.o.e.size; change(uid, s.o, ''); }
function flip(uid) { const c = L.flip(uid); if (!c) { const e = L.e(L.get(uid)); return toast(e.type === 'station' ? "Its name would read backwards. Use Turn instead." : "This piece can't be flipped"); } change(uid, c, 'Flipped'); }
function turn(uid) { const c = L.turn(uid); if (!c) return toast(L.e(L.get(uid)).sys === 'rail' ? 'A peg would meet a peg that way round' : 'It only goes in this way round'); change(uid, c, 'Turned round'); }
// A big piece into track that is already joined up: a little plain track comes out, and it goes in with its climbs.
const BIG = new Set(['cliff', 'cliff climb', 'tunnel', 'tunnel climb', 'bridge', 'lift']);
const loops = s => { const seen = new Set(), out = []; for (const p of [sel, last, ...L.pieces.map(x => x.uid)].map(u => u && L.get(u)).filter(Boolean)) { if (seen.has(p.uid) || L.e(p).sys !== s || L.e(p).P.length !== 2) continue; const r = L.run(p.uid); r.list.forEach(x => seen.add(x.pc.uid)); if (r.list.length > 2) out.push({ uid: p.uid, n: r.list.length, loop: r.loop }); } return out.sort((a, b) => b.loop - a.loop || b.n - a.n); };
function weaveIn(es, must) {
  es = es.filter(e => BIG.has(e.type) && e.P.length === 2 && e.sys !== 'both'); if (!es.length) return false; const s = es[0].sys, flat = es.some(e => !/ climb$/.test(e.type)), rings = must ? [must] : loops(s).filter(r => flat || L.ring(r.uid).loop).map(r => r.uid); if (!rings.length) return false;
  ask({ title: `${short(es[0]).replace(/, (low half|high half|up|down)$/, '')} in your ${s === 'rail' ? 'train track' : 'road'}`, why: 'Pick where. It goes in with whatever it needs', gen: L.planPlace(es, rings, must), said: 'It’s in', after: p => { active = null; last = p.mine[0] || last; sys = s; } }); return true;
}
function swapTo(tile) {
  if (!tile.of) return toast('Pick a single shape to swap in');
  const uid = sel, s0 = sys, h = L.holder(L.get(uid)); sys = sysOf(h.kind);
  const o = L.optionsFor(uid, tile.of).filter(c => !tile.want || tile.want(c)), ok = o.filter(c => c.ok); sys = s0;
  const pc0 = L.get(uid), far = L.e(pc0).P.length === 2 && L.port(uid, PARTNER[L.anchorOf(pc0)]), keeps = c => { const q = c.exit && c.e.P.find(p => p.name === c.exit); return q && far && q.pos.clone().applyMatrix4(c.M).distanceTo(far.pos) < 2; };
  if (!ok.some(keeps) && L.neighbours(uid).length > 1 && weaveIn(CAT.pieces.filter(e => !e.hidden && tile.of(e)), uid)) return;
  if (!ok.length) { buzz(20); return toast(o.some(c => c.why === 'under') && !tile.wide ? `No room here for ${tile.label} and its climbs. Give it a longer run of track.` : o.some(c => c.why === 'air') ? `${tile.label} only stands on the floor` : o.some(c => c.why === 'under') ? `${tile.label} needs bridge height` : `${tile.label} doesn't fit in this spot`); }
  const want = sizeMem[sysOf(h.kind) + tile.id]; ok.sort((a, b) => (a.e.size === want ? 0 : 1) - (b.e.size === want ? 0 : 1) || (a.mirror === !!a.e.default_mirror ? 0 : 1) - (b.mirror === !!b.e.default_mirror ? 0 : 1));
  swapping = false; change(uid, ok[0], 'Swapped');
}
function remove(uid) {
  peek = null;
  const nm = L.e(L.get(uid)).name, ring = L.e(L.get(uid)).P.length === 2 && L.ring(uid).loop; snap(); const r = L.remove(uid); if (sel === uid) sel = null; mode = 'build'; swapping = false;
  active = r.from || (r.far[0] ? r.far[0] : null) || pickEnd(sys); if (active) { const p = L.port(active.uid, active.port); if (p) sys = sysOf(p.kind); } last = r.from ? r.from.uid : null; if (last && !lastFits()) last = null;
  changed([]); const far = r.from && r.far.length === 1 ? r.far[0] : null, apart = far && !L.reach(r.from.uid, null).has(far.uid);
  toast(`${nm} removed`, apart ? { label: 'Close the gap', do: () => { snap(); if (L.pull(r.from, far)) { active = pickEnd(sys); changed([]); toast('Pulled together', null, 1500); } else { undo.pop(); toast("They don't fit together. Add a piece between them."); } } } : ring ? { label: 'Close it up', do: () => closeUp(uid) } : { label: 'Undo', do: doUndo });
  if (active) view.follow(endPos(active));
}
function closeUp(uids) { const o = JSON.parse(undo[undo.length - 1]); planOut(new Layout(CAT, o.p), [].concat(uids)); }       // the loop without them: the ways the rest can come together
// ------------------------------------------------------------------ options
// Every change that something else has to make up for ends up here: the ways it can be done, what each one costs, and the
// layout as it would be. Nothing is changed until you say so. The search goes on in small slices while you look.
let plan = null;
function ask(o) {                                  // { title, why, gen, from: the layout it starts from, after(p), step }
  hush(); clearTimeout(finT); finN++; fin = null; view.ghosts(null); peek = null; const back = plan ? plan.back : { sel, last, active, mode: mode === 'plan' ? 'build' : mode, many: [...many] }; if (plan) clearTimeout(plan.t);
  plan = { limit: 7000, from: L, ...o, A: new Asking(o.gen), list: [], i: 0, back, shown: null, touched: false }; sel = null; swapping = false; dropAll(); mode = 'plan'; view.sync(L, []); view.mark(null, null); drawTop(); drawDock(); drawMarks(); lookOn(plan);
}
function lookOn(P) {
  if (P !== plan || mode !== 'plan') return; const A = P.A, got = A.step(11); if (got) P.dirty = true; const good = A.good().length, first = !P.list.length;
  if (P.dirty && (!first || good > 2 || A.spent > 350 && A.all.length || A.done || A.paused)) gather(P);
  if (A.done || A.paused || A.spent > P.limit) { if (P.dirty) gather(P); P.idle = true; if (!P.touched && P.i) P.i = 0; paintPlan(); return showPlan(); } P.t = setTimeout(() => lookOn(P), 13);
}
function gather(P) {                               // what is up stays where it is once you have started choosing; new ones join below
  P.dirty = false; const best = P.A.best(5), cur = P.list[P.i]; if (!P.touched) { P.list = best; P.i = Math.max(0, cur ? best.findIndex(p => p.sig === cur.sig) : 0); if (P.i > 0 && best[0].score < cur.score - 1.5) P.i = 0; }
  else { P.list = P.list.map(p => best.find(q => q.sig === p.sig) || p); for (const p of best) if (P.list.length < 6 && !P.list.some(q => q.sig === p.sig)) P.list.push(p); } paintPlan(); showPlan();
}
function showPlan() {                              // the layout as it would be: new pieces lit, what comes out as a red shadow
  const P = plan, p = P?.list[P.i]; if (!p) return; if (P.shown === p && view.layout === p.lay) return aimPlan(); P.shown = p; P.aimed = null; const lay = p.lay, was = P.from, lit = new Set([...p.fresh, ...p.mine]); view.sync(lay, []).then(() => { if (plan === P && P.shown === p) view.mark(lit, new Set(p.left ? lay.issues(null).filter(i => i.type !== 'high').flatMap(i => i.uids.slice(0, 1)).filter(u => !lit.has(u)) : []), true); }); view.mark(lit, null, true);
  const gone = [...p.drop, ...(P.cut || [])].map(u => was.get(u)).filter(q => q && !lay.pieces.some(z => z.ref.piece === q.ref.piece && Math.hypot(z.matrix[0][3] - q.matrix[0][3], z.matrix[1][3] - q.matrix[1][3]) < 4)); view.ghosts(gone.map(q => ({ e: was.e(q), M: was.matrix(q) })), 0xC62A1C, .32);
  const b = new THREE.Box3(); for (const u of lit) if (lay.get(u)) b.union(lay.boxOf(lay.get(u))); for (const q of gone) b.union(was.boxOf(q)); if (b.isEmpty()) for (const u of p.moved.slice(0, 40)) b.union(lay.boxOf(lay.get(u))); P.box = b.isEmpty() ? null : b; P.hand = view.touched; aimPlan();
}
// all of the change stays in view, above the sheet, also when the sheet grows; not after you have moved the map yourself
function aimPlan() { const P = plan, h = $('#dock').offsetHeight; if (!P?.box || P.aimed === h || P.hand !== view.touched) return; P.aimed = h; if (!view.sees(P.box)) view.look(P.box); }
const tally = p => { const a = p.fresh_.length, b = p.spare.length; return `${a ? `<b>+${a}</b>` : ''}${b ? `<i>−${b}</i>` : ''}${a + b ? '' : '<u>0</u>'}`; };
function costs(p) {
  const s = []; if (p.steps && p.steps.length > 1) s.push('Then ' + p.steps.slice(1).map(x => x.replace(/^./, c => c.toLowerCase())).join(', then ')); else if (p.left) s.push(`Then ${plural(p.left, 'thing')} to fix`); if (p.fresh_.length) s.push('In: ' + names(p.fresh_)); if (p.spare.length) s.push('Out: ' + names(p.spare)); if (!p.fresh_.length && !p.spare.length && !p.open) s.push(p.into.length ? 'The same pieces, laid another way' : p.moved.length ? 'No other pieces' : 'As it is'); if (p.open && !s.length) s.push('Go on from there yourself'); if (p.how.also) s.push(`The ${p.how.also === 'rail' ? 'train track' : 'road'} changes too`); return s.join('. ');
}
function mini(p, from) {                           // the changed part from above: grey stays, blue moved, orange new, red goes
  const f = view.world.worldToLocal(view.controls.target.clone()).sub(view.world.worldToLocal(view.camera.position.clone())), tn = Math.round((Math.PI / 2 - Math.atan2(f.y, f.x)) / (Math.PI / 2)) * Math.PI / 2, co = Math.round(Math.cos(tn)), si = Math.round(Math.sin(tn));      // turned the way you are looking
  const W = 62, H = 50, lay = p.lay, lit = new Set([...p.fresh, ...p.mine]), mv = new Set(p.moved), out = p.drop.map(u => from.get(u)).filter(Boolean), pts = (l, q) => { const M = l.matrix(q); return l.e(q).lines.map(n => n.p.map(a => { const v = new THREE.Vector3(...a).applyMatrix4(M); return [v.x * co - v.y * si, -(v.x * si + v.y * co)]; })); };
  const near = [...lit].map(u => lay.get(u)).filter(Boolean).map(q => pts(lay, q)).concat(out.map(q => pts(from, q))).flat(2), all = near.length ? near : lay.pieces.flatMap(q => pts(lay, q)).flat(1), X = all.map(a => a[0]), Y = all.map(a => a[1]); let x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y); const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w = Math.max(620, (x1 - x0) * 1.18 + 120, ((y1 - y0) * 1.18 + 120) * W / H), h = w * H / W, k = w / W;
  const path = (l, q) => pts(l, q).map(n => 'M' + n.map(a => a.map(v => Math.round(v)).join(' ')).join('L')).join(''), seen = q => { const m = q.matrix, x = m[0][3] * co - m[1][3] * si, y = -(m[0][3] * si + m[1][3] * co); return Math.abs(x - cx) < w * .75 + 220 && Math.abs(y - cy) < h * .75 + 220; }, g = (c, d, x = '') => d ? `<path d="${d}" stroke="${c}" stroke-width="${(3.1 * k).toFixed(1)}" ${x}/>` : '';
  const pick = f => lay.pieces.filter(q => f(q) && seen(q)).map(q => path(lay, q)).join(''); return `<svg viewBox="${(cx - w / 2).toFixed(0)} ${(cy - h / 2).toFixed(0)} ${w.toFixed(0)} ${h.toFixed(0)}" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${g('#E08077', out.filter(seen).map(q => path(from, q)).join(''), `stroke-dasharray="${(2 * k).toFixed(1)} ${(5 * k).toFixed(1)}"`)}${g('#B9C0CA', pick(q => !lit.has(q.uid) && !mv.has(q.uid)))}${g('#7C9BD6', pick(q => mv.has(q.uid) && !lit.has(q.uid)))}${g('#D9480F', pick(q => lit.has(q.uid)))}</svg>`;
}
function planHTML() {
  const P = plan, n = P.list.length, good = P.list.some(p => !p.left && !p.open), p = P.list[P.i];
  const why = !n ? (P.idle ? 'Nothing fits here with standard pieces' : 'Working out what can give') : !good && P.idle ? 'Nothing closes it in one go. These come closest' : P.why;
  return `<div class="hd"><div class="nm"><b>${esc(P.title)}</b><span>${esc(why)}</span></div><button class="ib soft" data-do="noplan" aria-label="Leave it as it was">${ico('x')}</button></div>
    <div class="opts" role="radiogroup" aria-label="Ways to do it">${P.list.map((q, i) => `<button class="opt" role="radio" data-opt="${i}" aria-checked="${i === P.i}">${q.mini ||= mini(q, P.from)}<span class="tx"><b>${esc(q.title)}</b><small>${esc(costs(q))}</small></span><span class="n" aria-label="${plural(q.fresh_.length, 'new piece')}, ${q.spare.length} left over">${tally(q)}</span></button>`).join('')}${!n ? `<div class="opt wait"${P.idle ? ' hidden' : ''}><i></i></div>` : ''}</div>
    <div class="row go2"><button class="big" data-do="doplan"${p ? '' : ' disabled'}>${p ? (p.left ? 'Do this step' : p.open ? 'Leave it open' : 'Do it') : 'Looking'}</button>${P.idle && (P.A.paused || !P.A.done) ? `<button class="tool" data-do="deeper">More ways</button>` : P.idle ? '' : `<span class="look" role="status">Still looking</span>`}</div>`;
}
function paintPlan() { if (mode !== 'plan') return; const d = $('#dock'), s = d.querySelector('.opts')?.scrollTop || 0; d.innerHTML = planHTML(); const o = d.querySelector('.opts'); if (o) o.scrollTop = s; sizeDock(); aimPlan(); }
function pickPlan(i) { const P = plan; if (!P || !P.list[i]) return; P.touched = true; P.i = i; P.hand = view.touched; P.aimed = null; P.box = null; buzz(6); try { showPlan(); } finally { paintPlan(); } }
function deeper() { const P = plan; P.A.deep = true; P.A.paused = false; P.A.rest = false; P.limit = P.A.spent + 9000; P.idle = false; P.touched = true; paintPlan(); lookOn(P); }
function endPlan() { const P = plan; if (!P) return; clearTimeout(P.t); plan = null; view.ghosts(null); }
function noPlan() { const P = plan; endPlan(); ({ sel, last, active } = P.back); many = P.back.many || []; mode = P.back.mode; if (sel && !L.get(sel)) sel = null; if (!sel && (mode === 'piece' || mode === 'try')) mode = 'build'; refresh([]); }
function doPlan() {
  const P = plan, p = P?.list[P.i]; if (!p) return; const was = new Set(L.issues(null).map(i => i.id)); endPlan(); snap(); mode = 'build'; many = []; sel = null; swapping = false; active = null; take(p); last = P.last && L.get(P.last) ? P.last : p.mine[0] && L.get(p.mine[0]) ? p.mine[0] : p.fresh[0] || null; if (P.after) P.after(p);
  if (p.open) { const o = L.graph().open.filter(q => !was.has(q)); const at = p.how.at || null; active = at && L.port(at.uid, at.port) ? at : o[0] ? { uid: o[0].uid, port: o[0].name } : null; if (active) sys = sysOf(L.port(active.uid, active.port).kind); } else if (!active) active = pickEnd(sys);
  const swapped = p.mine.length ? [] : p.fresh; changed(swapped); buzz(18); const todo = issues.filter(i => !was.has(i.id) || P.step), Undo = { label: 'Undo', do: doUndo };
  if (todo.length && (p.left || P.step)) return fix(todo[0], (P.step || 1) + 1); if (P.step && !issues.length) toast('That’s everything fixed', Undo, 4000); else toast(p.open ? 'Open there now. Go on building, or finish it.' : P.said || (L.graph().open.length ? p.title : 'All closed up'), Undo, 4500);
  if (!p.open && !L.graph().open.length && P.close) toast('Loop closed', { label: 'Test run', do: startRun });
}
// how much more, or less, track the change makes, in words
function gives(a, b) { const len = e => e ? Math.round(e.lines?.[0]?.length || (e.P.length > 1 ? e.P[0].pos.distanceTo(e.P[1].pos) : 0)) : 0, turns = e => !!e && e.P.length > 1 && Math.abs(e.P[0].dir.dot(e.P[1].dir)) < .95; if (turns(a) !== turns(b)) return 'It bends the track. The rest has to follow'; if (turns(b)) return 'It ends somewhere else, to make up for'; const d = len(b) - len(a); return d ? `${Math.abs(d)} mm ${d > 0 ? 'more' : 'less'} here, to make up elsewhere` : 'Something else has to give'; }
const planChange = (uid, c, what) => { const e = L.e(L.get(uid)), others = L.optionsFor(uid, x => x.type === c.e.type && x !== c.e && x !== e && x.size !== c.e.size).filter(q => q.ok && q.port === c.port && q.mirror === c.mirror).sort((a, b) => Math.abs(a.e.P[1]?.pos.distanceTo(a.e.P[0].pos) - c.e.P[1]?.pos.distanceTo(c.e.P[0].pos)) - Math.abs(b.e.P[1]?.pos.distanceTo(b.e.P[0].pos) - c.e.P[1]?.pos.distanceTo(c.e.P[0].pos))); ask({ title: e === c.e ? `${what || 'Changed'}: ${short(e)}` : `${short(c.e)} for ${short(e)}`, why: gives(e, c.e), gen: L.planChange(uid, c, { others }), last: uid, after: () => { sel = uid; mode = 'piece'; } }); };
const planAdd = (at, c) => { const l = [].concat(c), e = l[0].e, hold = L.port(at.uid, at.port), others = l.length > 1 ? [] : L.options(sysOf(hold.kind), hold, x => x.type === e.type && x !== e && x.size !== e.size).filter(q => q.ok && Math.sign(q.turn) === Math.sign(c.turn) && q.mirror === c.mirror); ask({ title: `${short(e)}${l.length > 1 ? ` and ${l.length - 1} more` : ''} after ${short(L.e(L.get(at.uid)))}`, why: gives(null, e), gen: L.planInsert(at, c, { others }), after: p => { const u = p.mine[p.mine.length - 1], x = l[l.length - 1]; if (!p.open && u && L.get(u) && L.port(u, x.exit)) active = { uid: u, port: x.exit, insert: true }; } }); };
const planOut = (was, uids) => ask({ title: uids.length === 1 ? `Close up without ${short(was.e(was.get(uids[0])))}` : `Close up without those ${uids.length}`, why: 'The two ends have to meet again', from: was, cut: uids, gen: uids.length === 1 ? was.planChange(uids[0], null) : was.planWithout(uids) });
const closed = at => { const q = L.graph().joined.get(at.uid + '.' + at.port); if (!q) return false; return L.ring(q.uid, q.name).loop || L.reach(q.uid, at.uid).has(at.uid) || L.neighbours(at.uid).some(n => n.mine.name !== at.port && L.reach(q.uid, at.uid).has(n.other.uid)); };
// one thing at a time, until nothing is left to fix
function fix(i, step = 1) {
  const quickly = function* () {
    const t = new Layout(CAT, L.pieces.map(p => ({ ...p }))), keep = L, s0 = sys, a0 = active; let f = null; L = t; try { f = fixFor(i); if (f) f.do(); } finally { L = keep; sys = s0; active = a0; } t.touch(); if (f && !t.issues(null).some(x => x.id === i.id)) yield outcome(L, t, f.label, { cost: f.label === 'Take it out' ? 9 : 0 });
    if (i.type === 'hit' || i.type === 'low' || i.type === 'hand') yield* L.planClear(i); else if (i.type === 'clash') yield* L.planJoin({ uid: i.ends[0].uid, port: i.ends[0].name }, { uid: i.ends[1].uid, port: i.ends[1].name }); else if (i.type === 'high') yield* L.planFinish({ uid: i.ends[0].uid, port: i.ends[0].name });
    else if (L.neighbours(i.uids[0]).length > 1) yield* L.planWithout([i.uids[0]], true);
  };
  const n = issues.length; ask({ title: i.title, why: (step > 1 || n > 1 ? `${n} to go. ` : '') + i.text, gen: quickly(), step }); let box = new THREE.Box3(); i.uids.forEach(u => L.get(u) && box.union(L.boxOf(L.get(u)))); if (!view.sees(box)) view.look(box);
}

// ------------------------------------------------------------------ several pieces at once
let many = [];
function pickMany(uid) { sel = null; swapping = false; hush(); peek = null; many = uid ? [uid] : []; mode = 'many'; refresh([]); }
function tapMany(u) { if (!u) return; many = many.includes(u) ? many.filter(x => x !== u) : [...many, u]; buzz(6); refresh([]); }
const spanOf = () => { if (many.length < 2) return null; const b = L.between(many[0], many[many.length - 1]); return b && b.some(u => !many.includes(u)) ? b : null; };
function manyHTML() {
  const n = many.length, sp = spanOf(), whole = n ? [...L.reach(many[0], null)] : [], ringed = n && L.ring(many[0]), loop = ringed && ringed.loop && ringed.list.some(x => !many.includes(x.pc.uid));
  return `<div class="hd"><div class="nm"><b>${n ? plural(n, 'piece') : 'Pick pieces'}</b><span>${n < 2 ? 'Tap pieces to add them' : 'Tap to add or leave out'}</span></div><button class="ib soft" data-do="nomany" aria-label="Done">${ico('x')}</button></div>
    <div class="row pick3"><button class="tool wide" data-m="between"${sp ? '' : ' disabled'}>All between</button><button class="tool wide" data-m="loop"${loop ? '' : ' disabled'}>Whole loop</button><button class="tool wide" data-m="all"${whole.length > n ? '' : ' disabled'}>All joined</button></div>
    <div class="acts two2"><button class="act" data-m="way"${n ? '' : ' disabled'}>${ico('turn')}Another way</button><button class="act danger" data-m="rm"${n ? '' : ' disabled'}>${ico('bin')}Remove</button></div>`;
}
function doMany(k) {
  if (k === 'between') many = [...new Set([...many, ...(spanOf() || [])])]; else if (k === 'loop') many = [...new Set([...many, ...L.ring(many[0]).list.map(x => x.pc.uid)])]; else if (k === 'all') many = [...L.reach(many[0], null)];
  else if (k === 'rm') { const n = many.length, gone = new Set(many), edge = L.graph().joints.flatMap(([a, b]) => gone.has(a.uid) && !gone.has(b.uid) ? [b] : gone.has(b.uid) && !gone.has(a.uid) ? [a] : []); const out = [...many], R = L.ring(out[0]), part = R.loop && out.every(u => R.list.some(x => x.pc.uid === u)) && R.list.length > out.length + 1; snap(); L.pieces = L.pieces.filter(p => !gone.has(p.uid)); many = []; mode = 'build'; last = null; active = edge[0] ? { uid: edge[0].uid, port: edge[0].name } : null; if (active) sys = sysOf(edge[0].kind); else active = pickEnd(sys); changed([]); buzz(14); toast(`${plural(n, 'piece')} removed`, part ? { label: 'Close it up', do: () => closeUp(out) } : { label: 'Undo', do: doUndo }); if (active) view.follow(endPos(active)); return; }
  else if (k === 'way') { const u = [...many]; return ask({ title: 'Another way', why: `Instead of ${u.length === 1 ? 'that piece' : `those ${u.length}`}`, cut: u, gen: L.planWithout(u, true) }); }
  buzz(6); refresh([]);
}
const lastFits = () => active && last === active.uid;
function buildFrom(uid) {
  const pc = L.get(uid), G = L.graph(), free = G.open.filter(p => p.uid === uid), a = L.anchorOf(pc);
  if (free.length) { const p = free.find(x => x.name === PARTNER[a]) || free[0]; active = { uid, port: p.name }; sys = sysOf(p.kind); }
  else {
    const nb = L.neighbours(uid).find(n => n.mine.name === PARTNER[a]) || L.neighbours(uid).find(n => n.mine.name !== a);
    if (!nb) return toast('Nothing joins on here'); return addAt(uid, nb.mine.name);
  }
  sel = null; last = uid; mode = 'build'; refresh([]); view.follow(endPos(active));
}
function addAt(uid, port) { active = { uid, port, insert: true }; const p = L.port(uid, port); sys = sysOf(p.kind); sel = null; last = uid; mode = 'build'; peek = null; refresh([]); view.follow(endPos(active)); toast(closed(active) ? 'Pick a piece to put in here. You’ll see what has to change' : 'New pieces go in here', null, 3200); }
function doUndo() { if (!undo.length) return; if (plan) endPlan(); redo.push(JSON.stringify({ p: L.pieces, active, last, sys })); restore(undo.pop()); }
function doRedo() { if (!redo.length) return; if (plan) endPlan(); undo.push(JSON.stringify({ p: L.pieces, active, last, sys })); restore(redo.pop()); }

// ------------------------------------------------------------------ what needs fixing
function fixFor(i) {
  const pc = L.get(i.uids[0]); if (!pc) return null;
  if (i.type === 'air' || i.type === 'under') {
    const cur = current(pc.uid), tile = tileOf(L.e(pc), cur), h = L.holder(pc);
    const o = tile && h.uid ? L.optionsFor(pc.uid, tile.of).filter(c => c.ok && sameWay(c, tile, cur)).sort((a, b) => (a.e.size === cur.e.size ? 0 : 1) - (b.e.size === cur.e.size ? 0 : 1))[0] : null;
    if (o) return { label: i.type === 'air' ? 'Use the raised one' : 'Use the one that fits', do: () => { L.swap(pc.uid, o); } };
    if (!L.neighbours(pc.uid).length) return { label: 'Put it on the floor', do: () => { const z = L.floor() - L.e(pc).stands; pc.matrix = pc.matrix.map((r, i) => i === 2 ? [r[0], r[1], r[2], z] : [...r]); L.touch(); } };
    return { label: 'Take it out', do: () => { L.remove(pc.uid); } };
  }
  if (i.type === 'hand') { const c = L.flip(pc.uid); return c && { label: 'Open it to the other side', do: () => { L.swap(pc.uid, c); } }; }
  if (i.type === 'tilt') return { label: 'Take it out', do: () => { L.remove(pc.uid); } };
  if (i.type === 'high') { const p = i.ends[0]; return { label: 'Bring it down', do: () => { let at = L.port(p.uid, p.name); for (let k = 0; k < 3 && at && (L.sloped(at) || L.level(at) > 6); k++) { const s0 = sys; sys = sysOf(at.kind); const r = choose(L, at, TILES.find(t => t.id === (L.sloped(at) && at.dir.z > 0 ? 'up' : 'down')), 'Straight'); sys = s0; if (!r.c) break; const n = L.add(r.c); at = L.port(n.uid, r.c.exit); } } }; }
  return null;
}
function drawIssues() {
  if (!issues.length) return closeSheet();
  sheet('issues', `${plural(issues.length, 'thing')} to fix`, issues.map((i, k) => { const e = L.e(L.get(i.uids[0])), t = tileOf(e); return `<div class="wrn"><div class="sw">${shape(t ? t.id : 'straight', e.sys === 'rail', 36)}</div><div class="r"><div><b>${esc(i.title)}</b><p>${esc(i.text)}</p></div><div class="bt"><button class="do" data-fix="${k}">See options</button><button data-show="${k}">Show me</button></div></div></div>`; }).join(''), true, b => {
    b.querySelectorAll('[data-fix]').forEach(x => x.onclick = () => { const i = issues[+x.dataset.fix]; closeSheet(); fix(i); });
    b.querySelectorAll('[data-show]').forEach(x => x.onclick = () => { const i = issues[+x.dataset.show]; closeSheet(); select(i.uids[0]); let box = new THREE.Box3(); i.uids.forEach(u => L.get(u) && box.union(L.boxOf(L.get(u)))); view.look(box); });
  });
}

// ------------------------------------------------------------------ drawing the controls
function drawTop() {
  const n = L.pieces.length, G = L.graph(); $('#t-name').textContent = n ? D.name : 'Track Lab';
  $('#t-sub').textContent = !n ? '' : mode === 'plan' ? 'Not changed yet' : mode === 'run' ? 'Test run' : solo ? 'Trying it out' : `${plural(n, 'piece')}, ${G.open.length ? plural(G.open.length, 'open end') : 'all joined'}`;
  $('#b-undo').disabled = !undo.length || !!solo; $('#b-redo').disabled = !redo.length || !!solo; $('#b-menu').disabled = $('#title').disabled = !!solo;
  const c = $('#chip'); c.hidden = !issues.length || mode === 'run' || mode === 'plan' || !!solo; c.innerHTML = ico('warn', 2.4) + `${plural(issues.length, 'thing')} to fix`;
  $('#side').hidden = !n || mode === 'run' || !!solo; $('#dock').hidden = !n && mode !== 'run';
}
function segHTML(uid) { const s = sizes(uid); return s.length > 1 ? `<div class="seg">${s.map(x => `<button data-size="${esc(x.k)}" aria-pressed="${x.on}">${esc(x.k)}</button>`).join('')}</div>` : ''; }
const TRACK = ['straight', 'left', 'right', 'up', 'down'], SHELF = [['cliff', 'Cliffs', 'curve|Mountain'], ['tunnel', 'Tunnels', 'Mountain|curve|Rock'], ['bridge', 'Bridges', 'Lift'], ['station', 'Stations', 'Central']];
const tray = rail => {                            // plain track on top, the big pieces under it as pictures; nothing off to the side
  const at = spot(), s = rail ? 'rail' : 'road'; CARDS ||= cards(CAT);
  return '<div class="tray">' + TRACK.map(id => {
    const t = TILES.find(x => x.id === id); let no = false; if (!swapping && at && t.of) no = !L.options(sys, at, t.of).some(c => c.ok && (!t.want || t.want(c)));
    return `<button class="tile${no ? ' no' : ''}" data-tile="${t.id}">${shape(t.id, rail)}${t.label}</button>`;
  }).join('') + SHELF.map(([id, name, face]) => {
    const k = CATS.findIndex(c => c[0] === id), mine = CARDS.filter(c => c.cat === k && !c.tile && (c.sys === s || c.sys === 'both')), c = face.split('|').map(f => mine.find(x => x.name.includes(f))).find(Boolean) || mine[0];
    return `<button class="tile pic" data-shelf="${id}"><img src="catalog/${c.vars[0].thumb}" alt=""><span>${name}</span></button>`;
  }).join('') + `<button class="tile more" data-tile="all">${ico('find', 2.2)}All</button></div>`;
};
let solo = null;
const editHTML = uid => { const e = L.e(L.get(uid)); return (sizes(uid).length > 1 ? `<div class="row">${segHTML(uid)}</div>` : '') + `<div class="acts"><button class="act" data-do="swap">${ico('swap')}Swap</button><button class="act" data-do="flip"${e.sym ? ' disabled' : ''}>${ico('flip')}Flip</button><button class="act" data-do="turn">${ico('turn')}Turn</button><button class="act danger" data-do="rm">${ico('bin')}Remove</button></div>
      <div class="two three"><button data-do="from">Build from here</button><button data-do="more">Pick more</button><button data-do="about">Print file</button></div>`; };
function drawDock() {
  const d = $('#dock'); let h = '';
  settle(); if (mode === 'plan') { d.innerHTML = planHTML(); return sizeDock(); } if (mode === 'many') { d.innerHTML = manyHTML(); return sizeDock(); } if (mode === 'run') return drawRun(); if (mode === 'try') return drawTry();
  if (mode === 'piece' && sel && L.get(sel)) {
    const pc = L.get(sel), e = L.e(pc), rail = sysOf(L.holder(pc).kind) === 'rail';
    h = `<div class="hd"><div class="nm"><b>${swapping ? 'Swap it for' : esc(e.name)}</b><span>${swapping ? esc(e.name) : esc((pc.mirror && !/straight/i.test(e.name) && e.mirror ? 'Flipped. ' : '') + (e.note || `${e.grams} g`))}</span></div><button class="ib soft" data-do="${swapping ? 'unswap' : 'close'}" aria-label="Done">${ico('x')}</button></div>`;
    h += swapping ? tray(rail) : editHTML(sel);
  } else {
    const at = spot(), lp = last && L.get(last), le = lp && L.e(lp), both = `<div class="sys"><button data-sys="road" aria-pressed="${sys === 'road'}">Road</button><button class="rl" data-sys="rail" aria-pressed="${sys === 'rail'}">Rail</button></div>`;
    const where = lp && !active ? (L.graph().open.length ? 'Tap an open end to go on' : 'All joined up') : !at ? `New ${sys === 'rail' ? 'train track' : 'road'}, beside the rest` : L.sloped(at) ? 'On a slope' : L.level(at) > 6 ? `${Math.round(L.level(at))} mm up` : 'On the floor';
    const mine = lp && (!active || active.uid === last);
    h = `<div class="hd"><div class="nm"><b>${mine ? esc(le.name) : at ? `Add to the ${sys === 'rail' ? 'train track' : 'road'}` : 'Add'}</b><span>${active && active.insert ? 'Going in after this piece' : where}</span></div>${both}</div>`;
    if (mine && !active?.insert) h += `<div class="row${sizes(last).length > 1 ? '' : ' solo'}">${segHTML(last)}${le.sym ? '' : `<button class="tool" data-do="flipl">${ico('flip')}Flip</button>`}<button class="tool sq danger" data-do="rml" aria-label="Remove ${esc(le.name)}">${ico('bin')}</button></div>`;
    h += tray(sys === 'rail');
    if (fin) { const w = fin.all[fin.i], m = fin.all.length; h += `<div id="fin"><button id="finish">${w && !w.loop ? 'Join them up' : 'Finish the loop'}<span>${m > 1 ? `${m} ways` : 'See how'}</span></button></div>`; }
  }
  d.innerHTML = h; const on = d.querySelector('.seg [aria-pressed=true]'); if (on) { const g = on.parentElement; g.scrollLeft = on.offsetLeft - g.clientWidth / 2 + on.clientWidth / 2; } sizeDock();
}
const sizeDock = () => document.documentElement.style.setProperty('--dock', ($('#dock').hidden ? 0 : $('#dock').offsetHeight) + 'px');
$('#dock').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (b.id === 'finish') return finishLoop(); if (d.opt) return pickPlan(+d.opt); if (d.m) return doMany(d.m);
  if (d.shelf) return drawPieces(d.shelf); if (d.tile) return d.tile === 'all' ? drawPieces('') : tap(d.tile);
  if (d.ty) return tryTap(d.ty, d.v);
  if (d.size) return resize(sel || last, d.size);
  if (d.sys) { sys = d.sys; const p = active && L.port(active.uid, active.port); if (!p || sysOf(p.kind) !== sys) active = pickEnd(sys); refresh([]); if (active) view.follow(endPos(active)); return; }
  ({ lift: () => { if (mode === 'try') { tr.pin = false; tr.from = simOf(tr.uid).J.map(j => j.q); } act(mode === 'try' ? tr.uid : sel); }, try: () => tryIt(sel), untry: endTry, flipl: () => flip(last), rml: () => remove(last), close: () => select(null), swap: () => { swapping = true; refresh([]); }, unswap: () => { swapping = false; refresh([]); }, more: () => pickMany(sel), noplan: noPlan, doplan: doPlan, deeper, nomany: () => { many = []; mode = 'build'; refresh([]); }, flip: () => flip(sel), turn: () => turn(sel), rm: () => remove(sel), from: () => buildFrom(sel), about: () => drawPiece(L.e(L.get(sel)), true, L.get(sel).mirror),
    pause: () => { view.run.paused = !view.run.paused; drawRun(); }, fast: () => { view.run.speed = view.run.speed === 1 ? 2 : view.run.speed === 2 ? .5 : 1; drawRun(); }, ride: () => ride(), stop: () => stopRun(true) })[d.do]?.();
});

// ends and flags float over the picture
let marks = [];
function drawMarks() {
  const box = $('#marks'); box.innerHTML = ''; marks = []; if (mode === 'run' || mode === 'many' || mode === 'plan') return; if (mode === 'try') { tryMarks(box); if (solo) return; }
  const add = (cls, pos, html, fn, label, dir) => { const b = document.createElement('button'); b.className = cls; b.innerHTML = html; b.setAttribute('aria-label', label); b.onclick = fn; box.append(b); marks.push({ b, pos, dir }); };
  for (const p of L.graph().open) {
    const on = active && active.uid === p.uid && active.port === p.name;
    add(`end ${sysOf(p.kind)}${on && mode === 'build' ? ' on' : ''}`, p.pos.clone().addScaledVector(p.dir, on ? 26 : 12).add(new THREE.Vector3(0, 0, p.kind === 'brio' ? 2 : 8)), `<i>${ico('arrow', 3)}</i>`, () => { active = { uid: p.uid, port: p.name }; sys = sysOf(p.kind); sel = null; mode = 'build'; swapping = false; hush(); refresh([]); view.follow(endPos(active)); }, on ? 'Building from here' : `Build the ${p.kind === 'brio' ? 'train track' : 'road'} from here`, p.dir);
  }
  const S = (mode === 'piece' || mode === 'try' && panel === 'edit') && !swapping && !solo && sel && L.get(sel); if (S) for (const { mine: p } of L.neighbours(sel)) if (!L.sloped(p)) add('end plus', p.pos.clone().add(new THREE.Vector3(0, 0, 12)), `<i>${ico('plus', 3)}</i>`, () => addAt(p.uid, p.name), 'Add a piece in this joint');
  if (active && active.insert && mode === 'build') for (const { mine: q } of L.neighbours(active.uid)) if (q.name !== active.port && !L.sloped(q)) add(`end ${sysOf(q.kind)}`, q.pos.clone().add(new THREE.Vector3(0, 0, 12)), `<i>${ico('plus', 3)}</i>`, () => addAt(q.uid, q.name), 'Put it in at this end instead');
  if (active && active.insert) { const p = L.port(active.uid, active.port); add('end on', p.pos.clone().add(new THREE.Vector3(0, 0, 12)), `<i>${ico('plus', 3)}</i>`, () => { }, 'New pieces go in here'); }
  issues.forEach(i => add('flag', i.at.clone().add(new THREE.Vector3(0, 0, 12)), `<i>${ico('warn', 2.4)}</i>`, drawIssues, i.title));
  placeMarks();
}
function placeMarks() {
  if (mode === 'try' && tr) gauge();
  const r = view.insets(), H = innerHeight - r.bottom - 8;
  const plus = marks.filter(m => m.b.classList.contains('plus')), P = plus.map(m => view.screen(m.pos)), tight = P.length > 1 && P.some((a, i) => P.some((b, j) => j > i && Math.hypot(a.x - b.x, a.y - b.y) < 62));      // from far off they would cover the piece itself
  for (const m of marks) {
    if (tight && plus.includes(m)) { m.b.classList.add('off'); continue; }
    const s = view.screen(m.at ? m.at() : m.pos), off = s.off || s.x < -20 || s.x > innerWidth + 20 || s.y < 50 || s.y > H + 26; m.b.classList.toggle('off', off); if (off) continue;
    m.b.style.transform = `translate(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px)`;
    if (m.dir) { const q = view.screen(m.pos.clone().addScaledVector(m.dir, 30)); m.b.style.setProperty('--a', (Math.atan2(q.y - s.y, q.x - s.x) * 180 / Math.PI + 90).toFixed(0) + 'deg'); }
  }
}

// ------------------------------------------------------------------ moving pieces: the same numbers the print has
const sims = new Map(), SHOWN = { white: '#D5D9DF', black: '#3A3F47', blue: '#1E5AC8', green: '#1C7846' }; let tr = null, printFit = 0, read = 'pos';
const bareName = e => e.name.replace(/^(Rail|Road) /, '').replace(/, .*$/, '').replace(/^./, c => c.toLowerCase());
function simOf(uid) {
  const pc = L.get(uid), e = pc && L.e(pc); if (!e || !e.mech || !view.mechs[e.id]) return null; let r = sims.get(uid);
  if (!r || r.id !== e.id) { r = { id: e.id, sim: new Sim(view.mechs[e.id]) }; r.sim.fit = printFit; r.sim.onStop = hit => buzz(hit > 200 ? 18 : 9); sims.set(uid, r); } return r.sim;
}
function showSim(uid) { const s = simOf(uid); if (s) view.pose(view.objs.get(uid), s.spec, s.J.map(j => j.q)); }
function tick(dt) {
  let on = false; for (const [uid, r] of sims) { if (!L.get(uid)) { sims.delete(uid); continue; } if (r.sim.moving && r.sim.step(dt)) { showSim(uid); on = true; r.on = 1; } else if (r.on) { r.on = 0; if (mode === 'piece' && uid === sel && !swapping) drawDock(); } }
  if (mode === 'try' && (on || (tr && tr.p))) paintTry(); return on;
}
const spins = s => s.J.some(j => j.s.turns), allAt = (s, end) => spins(s) ? end === 0 : s.J.every((j, i) => s.end(i) === end);
function act(uid, end) { const s = simOf(uid); if (!s) return; const to = end ?? (allAt(s, 1) ? 0 : 1); buzz(8); if (!s.J.map((_, i) => s.go(i, to)).some(Boolean)) toast('Printed this tight, it won’t move'); }
const actIn = uid => { const s = simOf(uid), up = +allAt(s, 1), ty = L.e(L.get(uid)).type; return ico(ty === 'fork' || ty === 'turntable' ? 'turn' : (ty === 'lift') === !up ? 'lift' : 'lower') + esc(s.J[0].s.act[up]); };
const actHTML = uid => `<button class="tool wide" data-do="lift">${actIn(uid)}</button>`;
function clearWay() {                             // at the start of a test run everything stands so that both can go, and forks point the way
  const use = new Map(); for (const r of runs) for (const g of r.gates || []) (use.get(g.uid) || use.set(g.uid, new Set()).get(g.uid)).add(g.line);
  for (const [uid, lines] of use) { const s = simOf(uid); for (const end of spins(s) ? [0, 1, 2, 3] : [0, 1]) { const c = new Sim(s.spec); c.J.forEach((_, i) => c.set(i, end)); if ([...(spins(s) ? [lines.values().next().value] : lines)].every(l => c.clear(l))) { if (spins(s)) { s.set(0, end); showSim(uid); break; } s.J.forEach((_, i) => s.go(i, end)); break; } } }
}
function runTap(uid) {
  const s = uid && simOf(uid); if (!s) return; const e = L.e(L.get(uid)); if (e.type === 'fork') return toast('Forks point the way for the run. Try it from the builder.');
  if (view.onGate(uid)) { buzz(20); return toast(`Wait until the ${bareName(e)} is clear`, null, 1600); } act(uid);
}

function tryIt(uid) {                              // from Find, or a piece on its own: come round to its side as well
  if (!simOf(uid)) return; closeSheet(); if (panel === 'edit') panel = 'move'; if (!solo) { select(uid); return void aim(); }
  sel = uid; mode = 'try'; dropAll(); tr = fresh(uid); clearTimeout(finT); finN++; view.ghosts(null); view.mark(null, null); drawTop(); drawTry(); drawMarks(); aim();
}
function tryAlone(e) {
  const was = { L, active, sys, last, sel, D, undo, redo }; closeSheet(); const uid = newUid(), M = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, -e.stands], [0, 0, 0, 1]];
  solo = was; L = new Layout(CAT, [{ uid, ref: { piece: e.id, gen: e.gen, params: e.params }, mirror: false, matrix: M, anchor: null }]); D = { id: null, name: e.name, source: null }; issues = []; $('#start').hidden = true; solo.e = e;
  view.sync(L, []).then(() => { if (solo) tryIt(uid); });
}
function endTry() {
  if (!solo) return select(null); dropAll(); const w = solo; solo = null; ({ L, active, sys, last, sel, D, undo, redo } = w); mode = 'build'; refresh([]); view.fit(0); drawPiece(w.e);
}
const place = (s, q) => L.matrix(L.get(tr.uid)).multiply(view.joint(s, q));
const grips = () => { const s = simOf(tr.uid); return s.J.flatMap(j => { const at = () => place(j.s, j.q), eye = view.world.worldToLocal(view.camera.position.clone()); let h = j.s.handles.map(p => new THREE.Vector3(...p)); if (h.length > 1) h.sort((a, b) => a.clone().applyMatrix4(at()).distanceTo(eye) - b.clone().applyMatrix4(at()).distanceTo(eye)); return h.slice(0, 1).map(p => ({ i: j.i, p, at: () => p.clone().applyMatrix4(at()) })); }); };
function tryMarks(box) { box.insertAdjacentHTML('beforeend', '<svg id="gauge" aria-hidden="true"></svg><output id="read">' + ico('hand', 2.1) + '<b></b></output>'); for (const g of grips()) { const b = document.createElement('div'); b.className = 'grip'; b.dataset.j = g.i; b.innerHTML = `<i>${ico('hand')}</i>`; box.append(b); marks.push({ b, at: g.at, pos: g.at() }); } placeMarks(); }
function aim(keep) {                                  // stand beside it, so the swing is seen side on
  const s = simOf(tr.uid), j = s.J[0].s, M = L.matrix(L.get(tr.uid)), W = v => v.clone().transformDirection(M).applyQuaternion(view.world.quaternion), a = W(new THREE.Vector3(...j.axis)), cur = view.camera.position.clone().sub(view.controls.target).normalize(), box = L.boxOf(L.get(tr.uid)); let d;
  if (Math.abs(a.y) < .9) { a.multiplyScalar(a.dot(cur) < 0 ? -1 : 1); const side = new THREE.Vector3(-a.z, 0, a.x); side.multiplyScalar(side.dot(cur) < 0 ? -1 : 1); d = a.clone().addScaledVector(side, .38).add(new THREE.Vector3(0, .42, 0)); } else d = cur.clone().setY(0).normalize().multiplyScalar(.45).add(new THREE.Vector3(0, 1, 0));
  view.fit(keep ? 350 : 700, false, box, keep ? cur : d.normalize(), shapeOf(tr.uid));
}
function grab(x, y) {
  if (mode !== 'try' || !tr) return false; const s = simOf(tr.uid); let h = view.hold(tr.uid, x, y);
  if (!h) for (const g of grips()) { const c = view.screen(g.at()); if (Math.hypot(c.x - x, c.y - y) < 40) h = { j: g.i, p: g.p }; } if (!h) return false;
  const j = s.J[h.j], c = view.screen(h.p.clone().applyMatrix4(place(j.s, j.q))); tr.was = tr.j; tr.j = h.j; tr.p = h.p; tr.dx = x - c.x; tr.dy = y - c.y; tr.pin = false; tr.from[h.j] = j.q; s.grab(h.j); buzz(6); $('#marks').classList.add('held'); if (tr.was !== tr.j) drawTry(); if (s.stuck(j)) buzz(25); return true;
}
function pull(x, y) {                             // whatever turns or slides, however you look at it: the pose that brings the spot you hold nearest your finger
  if (!tr || !tr.p) return; const s = simOf(tr.uid), j = s.J[tr.j], M = L.matrix(L.get(tr.uid)), X = x - tr.dx, Y = y - tr.dy, now = j.g.hold === null ? j.q : j.q0 + j.k * (j.g.hold - j.g.q0);
  const off = q => { const c = view.screen(tr.p.clone().applyMatrix4(view.joint(j.s, q)).applyMatrix4(M)); return Math.hypot(c.x - X, c.y - Y) + .05 * Math.abs(q - now); };
  const lo = j.s.turns ? -Infinity : j.s.lo, hi = j.s.turns ? Infinity : j.s.hi; let best = now, e = off(now), w = Math.min(j.s.hi - j.s.lo, j.s.kind === 'slide' ? 60 : 70); for (let r = 0; r < 3; r++) { const b0 = best; for (let k = -24; k <= 24; k++) { const q = Math.min(hi, Math.max(lo, b0 + w * k / 24)), v = off(q); if (v < e) { e = v; best = q; } } w /= 20; }
  s.drag(tr.j, best); view.dirty = true;
}
function letGo() { if (!tr) return; simOf(tr.uid).drop(tr.j); tr.p = null; $('#marks').classList.remove('held'); view.dirty = true; paintTry(); }

const dp = (v, d = 0) => v.toFixed(d), pathOf = ps => ps.map(q => 'M' + q.map(([u, v]) => `${u} ${-v}`).join('L') + 'Z').join('');
function drawTry() {
  const d = $('#dock'), s = simOf(tr.uid), j = s.J[tr.j], e = L.e(L.get(tr.uid)), grav = Math.abs(j.s.axis[2]) < .9, tab = solo && panel === 'edit' ? 'move' : panel; let h = `<div class="hd"><div class="nm"><b>${esc(e.name)}</b><span id="y-say"></span></div><button class="ib soft" data-do="untry" aria-label="Done">${ico('x')}</button></div>`;
  const pick = (k, v, on, label) => `<button data-ty="${k}" data-v="${v}" aria-pressed="${on}">${label}</button>`;
  h += `<div class="ptabs"><div class="seg">${pick('tab', 'move', tab === 'move', 'Move')}${solo ? '' : pick('tab', 'edit', tab === 'edit', 'Edit')}${pick('tab', 'inside', tab === 'inside', 'Inside')}</div>${s.J.length > 1 && tab !== 'edit' ? `<div class="seg">${s.J.map(x => pick('j', x.i, x.i === tr.j, esc(x.s.name.replace(/ barrier$/, '')))).join('')}</div>` : ''}</div>`;
  if (tab === 'edit') h += editHTML(tr.uid);
  else if (tab === 'move') {
    const z = grav ? s.zones(tr.j) : [{ z: 0, a: 0, b: 1 }];
    h += `<div class="step"><button data-ty="by" data-v="-1" aria-label="One less">${ico('minus', 2.6)}</button><div class="trav"><div class="zs">${z.map(x => `<i class="z${x.z}" style="flex:${Math.max(.001, x.b - x.a)}">${(x.b - x.a) * 230 > 7.2 * (x.z < 0 ? j.s.fall[0] : x.z > 0 ? j.s.fall[1] : 'Stays').length + 8 ? esc(x.z < 0 ? j.s.fall[0] : x.z > 0 ? j.s.fall[1] : 'Stays') : ''}</i>`).join('')}</div><input type="range" min="0" max="1000" id="y-q" aria-label="${esc(j.s.name)}: angle"></div><button data-ty="by" data-v="1" aria-label="One more">${ico('plus', 2.6)}</button></div>`;
    h += `<div class="nums"><div class="lead"><b id="y-a"></b><span id="y-at"></span></div><div><b id="y-h"></b><span id="y-ht"></span></div><div><b id="y-f"></b><span id="y-ft"></span></div></div>`;
    h += s.tells(tr.j).gears.map((g, k) => `<div class="pad gear"><b id="y-g${k}"></b><span>${esc(g.label)}, ${g.ratio < 0 ? 'turning against each other' : 'turning together'}</span></div>`).join('');
    h += `<div class="row"><div class="seg"><button data-ty="read" data-v="pos" aria-pressed="${read === 'pos'}">Position</button><button data-ty="read" data-v="chg" aria-pressed="${read === 'chg'}">Change</button></div><span id="y-go"></span></div>`;
  } else {
    const c = j.s.sections[tr.cut] || j.s.sections[0], near = c.label !== 'Middle' && c.label !== 'From above', r = (j.s.bearing.r || 5) + 5.5, [a, b, x, y] = c.box, vb = near ? [-r * 1.75, -r, r * 4.88, 2 * r] : [a, -y, x - a, y - b];
    h += `<div class="cut"><svg viewBox="${vb.join(' ')}" role="img" aria-label="Section through the ${esc(j.s.name)}: ${esc(c.label)}">${Object.entries(c.fixed).map(([k, ps]) => `<path class="fx" d="${pathOf(ps)}" fill="${SHOWN[k]}" stroke="${SHOWN[k]}"/>`).join('')}<g id="y-cut"><path class="mv" d="${pathOf(c.moving)}" fill="${SHOWN.green}" stroke="${SHOWN.green}"/>${near ? '<path d="M-1.6 0H1.6M0 -1.6V1.6" stroke="#fff" stroke-width=".35"/>' : ''}</g></svg>${near ? `<em style="width:${500 / (r * 2)}%">5 mm</em>` : ''}<div class="seg">${j.s.sections.length > 1 ? j.s.sections.map((q, k) => `<button data-ty="cut" data-v="${k}" aria-pressed="${k === tr.cut}">${esc(q.label)}</button>`).join('') : ''}</div></div>`;
    h += `<div class="nums"><div><b id="y-gap"></b><span>tightest gap all the way</span></div><div><b id="y-wob"></b><span id="y-wobt"></span></div><div class="wide"><b id="y-fit"></b><span id="y-fitt"></span></div></div>`;
    h += `<label class="pad fitr"><span>Loose print</span><input type="range" id="y-e" min="-10" max="25" step="1" aria-label="How your printer prints, from loose to tight"><span>Tight print</span></label>`;
  }
  d.innerHTML = h; delete d.dataset.acts; const q = $('#y-q'), f = $('#y-e');
  if (q) { q.onpointerdown = () => { tr.from[tr.j] = j.q; }; q.oninput = () => park(Math.round(j.s.lo + (j.s.hi - j.s.lo) * q.value / 1000)); }
  if (f) { f.value = Math.round(printFit * 100); f.oninput = () => { printFit = +f.value / 100; if (Math.abs(printFit) < .015) printFit = 0; s.fit = printFit; paintTry(); }; }
  paintTry(); sizeDock();
}
function paintTry() {
  if (!tr || mode !== 'try') return; const s = simOf(tr.uid), j = s.J[tr.j], y = s.tells(tr.j), T = (id, v) => { const e = $(id); if (e && e.textContent !== v) e.textContent = v; };
  const slide = j.s.kind === 'slide', u = slide ? ' mm' : '°', at = s.shown(j) - j.s.lo, d = y.q - tr.from[tr.j], tip = tipOf(tr.j), low = tip.at(j.s.lo).z <= tip.at(j.s.hi).z ? j.s.lo : j.s.hi, v = tip.at(y.q).sub(tip.at(low)), v0 = tip.at(y.q).sub(tip.at(tr.from[tr.j])), flat = Math.abs(j.s.axis[2]) > .9, sgn = (x, n) => (Math.abs(x) < .5 / 10 ** n ? '' : x > 0 ? '+' : '−') + Math.abs(x).toFixed(n), rise = p => flat ? Math.hypot(p.x, p.y) : p.z, pinned = tr.pin && y.end === null && !y.stuck;
  T('#y-say', j.s.turns ? y.say : pinned ? `Held at ${dp(at, slide ? 1 : 0)}${u}. ${y.fall ? y.say : 'Let go and it stays.'}` : tr.p && y.end === null && !y.stuck ? `${dp(at, slide ? 1 : 0)}${u} open. ${y.fall ? y.say : 'Let go and it stays.'}` : y.say);
  const chg = read === 'chg'; T('#y-a', chg ? sgn(d, slide ? 1 : 0) + u : `${dp(at, slide ? 1 : 0)}${u}`); T('#y-at', chg ? `from ${dp(tr.from[tr.j] - j.s.lo)}${u}` : `of ${dp(j.s.hi - j.s.lo)}${u}`);
  if (j.s.turns) { const t = Math.round((y.q - (chg ? tr.from[tr.j] : 0)) / 3.6) / 100; T('#y-h', dp(Math.abs(t), 2)); T('#y-ht', Math.abs(t) === 1 ? 'turn so far' : 'turns so far'); } else T('#y-h', chg ? `${sgn(rise(v0), 0)} mm` : `${dp(Math.abs(rise(v)))} mm`); if (!j.s.turns) T('#y-ht', flat ? 'tip across' : 'tip lifted'); const arm = s.arm(j);
  if (chg && !slide) { T('#y-f', `${dp(Math.abs(d) * Math.PI / 180 * arm)} mm`); T('#y-ft', `${j.s.handle} travel`); } else { T('#y-f', y.push === null ? 'Won’t move' : y.push < 1 ? 'Under 1 g' : `${dp(y.push)} g`); T('#y-ft', 'push needed'); }
  const q = $('#y-q'); if (q && !q.matches(':active')) q.value = Math.round(1000 * at / (j.s.hi - j.s.lo));
  const go = $('#y-go'), k = pinned ? 'drop' : 'act' + +allAt(s, 1); if (go && go.dataset.k !== k) { go.dataset.k = k; go.innerHTML = pinned ? `<button class="tool dark" data-ty="drop">Let go</button>` : `<button class="tool" data-do="lift">${actIn(tr.uid)}</button>`; }
  y.gears.forEach((g, k) => T(`#y-g${k}`, `${g.driver.s.name} ${Math.abs(g.driver.q - g.driver.q0) > 360 ? dp((g.driver.q - g.driver.q0) / 360, 1) + ' turns' : dp(g.driver.q - g.driver.q0) + '°'} → ${g.driven.s.name.toLowerCase()} ${dp(g.driven.q - g.driven.q0)}${g.driven.s.kind === 'slide' ? ' mm' : '°'} (${dp(Math.abs(1 / g.ratio), 1)} : 1)`));
  const c = $('#y-cut'); if (c) {
    c.setAttribute('transform', `rotate(${-y.q})`); const w = Math.abs(printFit) * 2, bg = '#EEF1F5'; for (const p of document.querySelectorAll('.cut .fx,.cut .mv')) { p.setAttribute('stroke-width', w); p.setAttribute('stroke', printFit < 0 ? bg : p.getAttribute('fill')); }
    const b = j.s.bearing, sp = !!b.span && j.s.catch; T('#y-gap', `${dp(y.gap, 2)} mm`); T('#y-wob', `±${dp(y.wobble, 1)} mm`); T('#y-wobt', sp ? `wobble at the tip; its guides take ${+j.s.catch.toFixed(1)} mm` : j.s.turns ? 'play on its pin' : j.s.loose ? 'play on its pin; it lifts off' : 'wobble at the tip'); T('#y-fit', fitWord(y.gap)); T('#y-fitt', printFit === 0 ? 'printed as designed' : printFit > 0 ? `if every wall comes out ${dp(printFit, 2)} mm fat` : `if every wall comes out ${dp(-printFit, 2)} mm thin`); $('#y-fit').parentElement.className = 'wide ' + (y.gap < .08 ? 'bad' : y.gap < .3 ? 'warm' : 'good');
  }
  placeMarks();
}
// where the far end of the moving part is, for "how high is it": the point of the print furthest from the pivot
function tipOf(i) {
  tr.tips ||= []; if (tr.tips[i]) return tr.tips[i]; const s = simOf(tr.uid).J[i].s, pv = new THREE.Vector3(...s.pivot), ax = new THREE.Vector3(...s.axis), h = new THREE.Vector3(...(s.handles[0] || s.pivot)).sub(pv).addScaledVector(ax, 0); let best = null, far = -1;
  view.objs.get(tr.uid)?.traverse(m => { if (!m.isMesh || m.userData.j !== i) return; const a = m.geometry.attributes.position; for (let k = 0; k < a.count; k += 3) { const p = new THREE.Vector3().fromBufferAttribute(a, k), r = p.clone().sub(pv); r.addScaledVector(ax, -r.dot(ax)); if (r.length() > far) { far = r.length(); best = p; } } });
  if (!best) return { at: () => new THREE.Vector3() }; return tr.tips[i] = { p: best, at: q => best.clone().applyMatrix4(view.joint(s, q)) };
}
function park(q) { const s = simOf(tr.uid), j = s.J[tr.j]; if (s.stuck(j)) return buzz(25); if (j.s.turns) q = j.q + (((q - j.q) % 360) + 540) % 360 - 180; else q = Math.min(j.s.hi, Math.max(j.s.lo, q)); s.grab(tr.j); s.drag(tr.j, q); tr.pin = true; tr.want = q; view.dirty = true; }
// the arc the lever swings along, drawn over the picture: ticks every 10, the part covered since you began, and the reading
function gauge() {
  const el = $('#gauge'); if (!el) return; const s = simOf(tr.uid), j = s.J[tr.j], g = grips().find(x => x.i === tr.j), M = L.matrix(L.get(tr.uid)); if (!g) return void (el.innerHTML = '');
  const slide = j.s.kind === 'slide', pv = new THREE.Vector3(...j.s.pivot), ax = new THREE.Vector3(...j.s.axis), off = g.p.clone().sub(pv).dot(ax), c0 = slide ? null : pv.clone().addScaledVector(ax, off), S = p => { const c = view.screen(p.clone().applyMatrix4(M)); return [c.x, c.y]; };
  const at = (q, k = 1) => { const p = g.p.clone().applyMatrix4(view.joint(j.s, q)); return S(c0 ? c0.clone().lerp(p, k) : p); }, path = (a, b, k = 1) => { const n = Math.max(2, Math.ceil(Math.abs(b - a) / 4)), o = []; for (let i = 0; i <= n; i++) o.push(at(a + (b - a) * i / n, k)); return o; }, P = o => 'M' + o.map(p => p.map(v => v.toFixed(1)).join(' ')).join('L');
  const Q = s.shown(j), base = read === 'chg' ? (j.s.turns ? Q - (((j.q - tr.from[tr.j]) % 360)) : tr.from[tr.j]) : j.s.lo, R = 1.16; let ticks = ''; for (let q = j.s.lo; q <= j.s.hi + .01; q += 10) { const big = Math.round((q - j.s.lo) / 10) % 3 === 0; ticks += P([at(q, R), at(q, R + (big ? .13 : .07))]); }
  const C = c0 && S(c0), tip = at(j.q, 1), d = C ? [tip[0] - C[0], tip[1] - C[1]] : [0, -1], len = Math.hypot(...d) || 1, r = view.rect(), up = tr.p ? [d[0] / len * 78, d[1] / len * 78] : [0, -45], lx = Math.min(innerWidth - 44, Math.max(44, tip[0] + up[0])), ly = Math.min(r.b + 20, Math.max(r.t - 22, tip[1] + up[1])), dq = j.q - tr.from[tr.j], num = q => slide ? `${q.toFixed(1)} mm` : `${Math.round(q)}°`;
  el.innerHTML = `<path class="all" d="${P(path(j.s.lo, j.s.hi, R))}"/><path class="tk" d="${ticks}"/>${C && Math.abs(Q - base) > .3 ? `<path class="sw" d="${P([C, ...path(base, Q, R)])}Z"/>` : ''}${C ? `<path class="ref" d="${P([C, at(base, R + .1)])}"/><path class="now" d="${P([C, at(j.q, R + .16)])}"/>` : ''}`;
  for (const m of document.querySelectorAll('.grip')) m.classList.toggle('mine', +m.dataset.j === tr.j); const b = $('#read'); b.style.transform = `translate(${lx.toFixed(1)}px,${ly.toFixed(1)}px)`; const tx = read === 'chg' ? `${dq >= .5 ? '+' : dq <= -.5 ? '−' : ''}${num(Math.abs(dq))}` : num(Q - j.s.lo); const o = b.lastElementChild; if (o.textContent !== tx) o.textContent = tx;
}
function tryTap(k, v) {
  if (k === 'by') { const s = simOf(tr.uid), j = s.J[tr.j]; if (!tr.pin) tr.from[tr.j] = j.q; return park(Math.round((s.held(tr.j) && tr.pin ? tr.want ?? j.q : j.q) + +v)); }
  if (k === 'drop') { tr.pin = false; tr.from[tr.j] = simOf(tr.uid).J[tr.j].q; simOf(tr.uid).drop(tr.j); view.dirty = true; return paintTry(); }
  if (k === 'read') { read = v; return drawTry(); } if (k === 'tab') { panel = v; drawTry(); if (solo) aim(true); else drawMarks(); return; } if (k === 'j') tr.j = +v; else tr.cut = +v; drawTry(); }

// ------------------------------------------------------------------ sheets
function sheet(id, title, html, half, wire, back) {
  $('#sheets').innerHTML = `<section class="sheet${half ? ' half' : ''}" id="sh-${id}" aria-label="${esc(title)}"><div class="sh">${half ? '' : `<button class="ib" data-close aria-label="${back ? 'Back' : 'Close'}">${ico(back ? 'back' : 'x')}</button>`}<h1>${esc(title)}</h1>${half ? `<button class="ib soft" data-close aria-label="Close">${ico('x')}</button>` : ''}</div><div class="bd">${html}</div></section>`;
  const el = $('#sheets').firstElementChild; el.querySelector('[data-close]').onclick = back || closeSheet; document.body.classList.toggle('busy', !half); wire && wire(el.querySelector('.bd')); return el;
}
function closeSheet() { $('#sheets').innerHTML = ''; document.body.classList.remove('busy'); }
const dots = e => `<span class="dots">${e.colours.map(c => `<i style="background:${DOT[c]}"></i>`).join('')}</span>`;

let CARDS = null, pcSys = null, pcCat = '', pcQ = '', pcTop = 0;
const cardOf = e => CARDS.find(c => !c.tile && c.vars.includes(e));
const cardTile = c => c.tile ? TILES.find(t => t.id === c.tile) : { ...(tileOf(c.vars[0]) || { id: '' }), label: c.name, of: e => c.vars.includes(e), want: null };
function cardFit(c, cache) {                      // which version fits where you are building, or why none does
  if (c.type === 'part') return { e: c.vars[0], why: null }; if (c.tile) { const p = cache.at[c.sys]; return { e: c.vars[0], why: swapping ? 'no' : p && (L.sloped(p) || L.level(p) > 6) ? 'air' : null }; }
  const o = cache.of(c.sys).filter(x => c.vars.includes(x.e)); if (!o.length) return { e: c.vars[0], why: cache.any(c.sys) ? 'end' : null };
  const k = o.find(x => x.ok); return k ? { e: k.e, why: null } : { e: c.vars[0], why: o[0].why };
}
const inLoop = c => !swapping && !c.tile && BIG.has(c.type) && c.vars.some(e => e.P.length === 2);
const fitAt = s => { const p = active && L.port(active.uid, active.port); return (p && sysOf(p.kind) === s) || !!pickEnd(s); };
const WHY = { air: 'Comes down first', under: 'Goes up first', slope: 'Finishes the slope', end: 'Adds an adapter', no: "Doesn't fit here" };
function route(tile) {                            // what has to go in first so that this piece fits: a climb, the way down, an adapter
  const t = new Layout(CAT, [...L.pieces]), list = []; let p = spot(), ad = false;
  for (let k = 0; k < 6; k++) {
    const r = choose(t, p, tile); if (r.c) return [...list, r.c]; if (!p) return null;
    const why = new Set(r.why), id = t.sloped(p) ? (p.dir.z > 0 ? 'up' : 'down') : why.has('under') ? 'up' : why.has('air') ? 'down' : sys === 'rail' && !ad ? 'adapter' : null; if (!id) return null; if (id === 'adapter') ad = true;
    const s = choose(t, p, TILES.find(x => x.id === id), id === 'adapter' ? undefined : 'Straight'); if (!s.c) return null; list.push(s.c); const pc = t.add(s.c); p = t.port(pc.uid, s.c.exit); if (!p) return null;
  }
  return null;
}
function fitCache() {
  const memo = {}, held = swapping && sel ? sysOf(L.holder(L.get(sel)).kind) : null, end = s => { const p = active && L.port(active.uid, active.port); if (p && sysOf(p.kind) === s) return p; const q = pickEnd(s); return q && L.port(q.uid, q.port); };
  const at = { road: end('road'), rail: end('rail') }, sysFor = s => s === 'both' ? (held || (at[sys] ? sys : at.road ? 'road' : 'rail')) : s;
  return { at, any: s => swapping || !!at[sysFor(s)], of: s => { const k = sysFor(s); if (held && k !== held) return []; return memo[k] ||= held ? L.optionsFor(sel, e => !e.hidden) : L.options(k, at[k], e => !e.hidden); } };
}
function addCard(c) {
  closeSheet(); pcQ = ''; if (swapping) return swapTo(cardTile(c));
  if (c.sys !== 'both' && c.sys !== sys) { sys = c.sys; const p = active && L.port(active.uid, active.port); if (!p || sysOf(p.kind) !== sys) active = pickEnd(sys); }
  if (!active) active = pickEnd(sys);
  if (!spot() && !c.tile && weaveIn(c.vars)) return;
  if (c.tile) return tapTile(cardTile(c)); const r = route(cardTile(c)); if (!r || r.length === 1) return tapTile(cardTile(c));
  const f = cardFit(c, fitCache()); tapAll(r); toast(`${c.name} added. ${{ under: 'It goes up to it first', air: 'It comes down to it first', slope: 'It finishes the slope first', end: 'With an adapter' }[f.why] || ''}`, { label: 'Undo', do: doUndo });
}
function toolList() {                             // everything the app can do, for the search and the Tools shelf
  const has = L.pieces.length > 0, one = sel || (last && L.get(last) ? last : null), nm = one && L.e(L.get(one)).name, T = (name, icon, tags, go, when = true) => when ? [item({ name, icon, go }, tags)] : [];
  const mv = L.pieces.filter(p => L.e(p).mech), mine = one && L.e(L.get(one)).mech ? one : mv[0]?.uid;
  return [
    ...T('Finish the loop', 'ok', 'close complete join connect auto', finishLoop, !!fin), ...T(`Things to fix: ${issues.length}`, 'warn', 'warnings problems errors issues wrong check', drawIssues, !!issues.length),
    ...T('Test run', 'play', 'drive cars train run race try simulate watch', startRun, has), ...T(mine ? `Try the ${bareName(L.e(L.get(mine)))}` : '', 'hand', 'simulate simulation move moving mechanism lever crank gear handle physics tolerance gap balance drawbridge barrier raise lower open close', () => tryIt(mine), !!mine),
    ...T(`Swap ${nm}`, 'swap', 'change replace exchange piece', () => { select(one); swapping = true; refresh([]); }, !!one), ...T(`Flip ${nm}`, 'flip', 'mirror invert left right other hand reverse', () => flip(one), !!one && !L.e(L.get(one)).sym && L.e(L.get(one)).mirror), ...T(`Turn ${nm} round`, 'turn', 'rotate reverse direction backwards', () => turn(one), !!one), ...T(`Remove ${nm}`, 'bin', 'delete trash erase take out', () => remove(one), !!one),
    ...T('Pick several pieces', 'copy', 'select multiple bulk many remove delete all group box lasso', () => pickMany(one), has),
    ...T('Undo', 'undo', 'back mistake revert', doUndo, !!undo.length), ...T('Redo', 'redo', 'forward again', doRedo, !!redo.length),
    ...T('See all of it', 'fit', 'zoom out centre center home lost view fit', () => view.fit(), has), ...T(view.planMode ? 'Back to 3D' : 'Look from above', 'eye', 'plan top flat map 2d 3d view', () => $('#b-plan').click(), has), ...T('Spin the view', 'spin', 'rotate camera turn around angle', () => view.controls.turn(90), has),
    ...T('Parts and print files', 'list', 'download 3mf stl bambu weight grams shopping list count', drawParts, has), ...T('Copy a link', 'link', 'share send url friend', shareLink, has), ...T('Send to Claude', 'share', 'export yaml help chat', sendToClaude, has), ...T('Rename', 'pen', 'name title', rename, has),
    ...T('Make a copy', 'copy', 'duplicate save as version', copyDesign, has), ...T('My designs', 'menu', 'saved layouts open load save', drawDesigns), ...T('New layout', 'plus', 'start over empty blank fresh clear', () => open({ pieces: [], name: 'My layout' })), ...T('Open a design file', 'file', 'import load yaml json', () => $('#f-open').click()),
  ];
}
function layoutList() {
  const all = store.get(LS.designs, []).filter(d => d.id !== D.id);
  return [...all.map(d => item({ name: d.name, img: d.thumb, sub: `${ago(d.updated)}. ${plural(d.n, 'piece')}`, go: () => open({ ...d.data, id: d.id, name: d.name }) }, 'layout design saved mine open')), ...CAT.examples.filter(x => !x.hidden).map(x => item({ name: x.name, img: x.thumb, sub: `${plural(x.pieces, 'piece')}, ready made`, go: () => openExample(x) }, 'layout example ready made open'))];
}
function drawPieces(cat) {                       // cat: opened fresh from the tray, at that shelf ('' for all of it)
  CARDS ||= cards(CAT); if (cat !== undefined) { pcCat = cat; pcQ = ''; pcTop = 0; pcSys = sys; } const cache = fitCache(), held = swapping && sel ? sysOf(L.holder(L.get(sel)).kind) : null; pcSys = held || pcSys || sys; const swap = swapping;
  const tools = swap ? [] : toolList(), lays = swap ? [] : layoutList(); let rows = [];
  sheet('pieces', swap ? 'Swap it for' : 'Find', `<div class="ftop"><label class="find">${ico('find')}<input type="search" placeholder="${swap ? 'Search pieces' : 'Pieces, tools, layouts'}" aria-label="Search" autocomplete="off" autocorrect="off" enterkeyhint="search" value="${esc(pcQ)}"></label>${held ? '' : `<div class="sys"><button data-s="road">Road</button><button class="rl" data-s="rail">Rail</button></div>`}</div><div class="cats"></div><p id="fnote" hidden></p><div id="found"></div>`, false, b => {
    const inp = b.querySelector('input'), found = b.querySelector('#found'), cats = b.querySelector('.cats'), note = b.querySelector('#fnote');
    const ring = { road: !fitAt('road') && loops('road').length > 0, rail: !fitAt('rail') && loops('rail').length > 0 };
    const card = (c, tag) => { const f = cardFit(c, cache), climbs = swap && BIG.has(c.type) && f.why === 'under', into = inLoop(c) && ring[c.sys], i = rows.push(c) - 1, cap = tag ? (c.sys === 'both' ? 'Road and rail' : c.sys === 'road' ? 'Road' : 'Rail') : ''; return `<div class="card${f.why && !climbs && (swap || !WHY[f.why]) ? ' no' : ''}"><button class="see" data-card="${i}"><img loading="lazy" src="catalog/${f.e.thumb}" alt=""><b>${esc(c.name)}</b><span>${f.why ? (cap ? cap + '. ' : '') + (climbs ? 'With its climbs' : swap ? WHY.no : WHY[f.why] || WHY.no) : into ? (cap ? cap + '. ' : '') + 'Goes into your track' : c.type === 'part' ? 'In every road joint' : cap || `${f.e.grams} g`}</span></button>${c.type === 'part' ? '' : `<button class="add" data-add="${i}" aria-label="${swap ? 'Swap in' : 'Add'} ${esc(c.name)}">${ico(swap ? 'swap' : 'plus', 2.6)}</button>`}</div>`; };
    const line = x => { const i = rows.push(x) - 1; return `<button class="item go" data-go="${i}">${x.img !== undefined ? `<img loading="lazy" src="${x.img || ''}" alt="">` : `<span class="sw">${ico(x.icon)}</span>`}<div class="tx"><b>${esc(x.name)}</b>${x.sub ? `<span>${esc(x.sub)}</span>` : ''}</div></button>`; };
    const block = (h, html, grid) => html ? `<section><h2>${h}</h2><div class="${grid ? 'cards' : 'lines'}">${html}</div></section>` : '';
    const draw = () => {
      const q = pcQ.trim(); rows = []; let html = '';
      b.querySelectorAll('[data-s]').forEach(x => x.setAttribute('aria-pressed', !q && x.dataset.s === pcSys)); cats.hidden = !!q;
      if (q) {
        const pool = CARDS.filter(x => !(swap && x.type === 'part')).filter(x => !held || x.sys === held || x.sys === 'both'), all = slips => [search(q, pool, slips), search(q, tools, slips), search(q, lays, slips)]; let [c, t, l] = all(false); if (!c.length && !t.length && !l.length) [c, t, l] = all(true);
        const pcs = block('Pieces', c.map(x => card(x, !held)).join(''), true), tls = block('Tools', t.map(line).join('')), lys = block('Layouts', l.map(line).join(''));
        html = (t[0] && t[0].nameWords.includes(q.toLowerCase()) ? tls + pcs + lys : pcs + tls + lys) || `<p class="note">Nothing for “${esc(q)}”. Try a shape, like curve, or what it does, like cross.</p>`;
      } else {
        const mine = CARDS.filter(c => (c.sys === pcSys || c.sys === 'both') && !(swap && c.type === 'part')); if (swap && (pcCat === 'tools' || pcCat === 'layouts')) pcCat = '';
        cats.innerHTML = CATS.filter(c => !swap || c[3].length).map(c => `<button data-cat="${c[0]}" aria-pressed="${pcCat === c[0]}">${c[2] ? shape(c[2], pcSys === 'rail', 30) : ico('dots', 3)}${c[1]}</button>`).join('');
        if (pcCat && !swap && CATS.find(c => c[0] === pcCat)[3].length) {      // one shelf: all of it, road and rail, this track's own first
          const k = CATS.findIndex(c => c[0] === pcCat), all = CARDS.filter(x => x.cat === k), of = s => all.filter(x => x.sys === s), other = pcSys === 'rail' ? 'road' : 'rail', H = { road: 'For cars', rail: 'For trains', both: 'Cars and trains' };
          html = [pcSys, 'both', other].map(s => block(H[s], of(s).map(x => card(x)).join(''), true)).join('');
        } else html = CATS.map((c, k) => { if (pcCat && pcCat !== c[0]) return ''; if (c[0] === 'tools') return block('Tools', tools.map(line).join('')); if (c[0] === 'layouts') return block('Layouts', lays.map(line).join('')); return block(c[1], mine.filter(x => x.cat === k).map(x => card(x)).join(''), true); }).join('');
      }
      found.innerHTML = html; found.className = pcCat && !q ? 'shelf' : '';
      const at = spot(); note.textContent = q || swap || !L.pieces.length || ring.road || ring.rail ? '' : at ? 'Joins on at the orange arrow' : 'Goes beside the rest'; note.hidden = !note.textContent || !pcCat; b.parentElement.querySelector('h1').textContent = swap ? 'Swap it for' : (!q && pcCat && CATS.find(c => c[0] === pcCat)[1]) || 'Find';
    };
    inp.oninput = () => { pcQ = inp.value; draw(); b.scrollTop = 0; }; inp.onkeydown = e => { if (e.key === 'Enter') inp.blur(); };
    b.addEventListener('click', e => {
      const x = e.target.closest('button'); if (!x) return; const d = x.dataset;
      if (d.s) { pcSys = d.s; if (pcQ) { pcQ = inp.value = ''; } draw(); }
      else if (d.cat) { pcCat = pcCat === d.cat ? '' : d.cat; draw(); b.scrollTop = 0; }
      else if (d.add) addCard(rows[+d.add]); else if (d.card) { pcTop = b.scrollTop; const c = rows[+d.card]; if (c.tile) return addCard(c); drawPiece(cardFit(c, cache).e); }
      else if (d.go) { const r = rows[+d.go]; closeSheet(); pcQ = ''; r.go(); }
    });
    draw(); b.scrollTop = pcTop; pcTop = 0;
  });
}
const verName = e => /climb$/.test(e.type) ? (/up$|, up/.test(e.name) ? 'Up' : /down$/.test(e.name) ? 'Down' : /low/.test(e.name) ? 'Low half' : 'High half') : e.stands < -20 ? 'Up high' : 'On the floor';
function drawPiece(e, placed, mirrored) {
  const f = e.files || {}, at = !placed && spot(), dl = mirrored && f['3mf_mirror'];
  CARDS ||= cards(CAT); const kin = placed ? null : cardOf(e), swap = swapping && !placed;
  sheet('piece', e.name, `<img class="hero" src="catalog/${e.thumb}" alt="">${kin && kin.vars.length > 1 ? `<div class="tabs">${kin.vars.map((v, i) => `<button data-v="${i}" aria-pressed="${v === e}">${verName(v)}</button>`).join('')}</div>` : ''}${e.note ? `<p class="note">${esc(e.note)}</p>` : ''}<div class="facts">${e.units ? `<span class="units"><b>${e.units[0]} × ${e.units[1]}</b> units${e.units[2] >= 1.5 ? `, ${e.units[2]} high` : ''}</span>` : ''}<span>${e.size_mm.join(' × ')} mm</span><span>${e.grams} g</span>${e.hours ? `<span>${ico('clock')}about ${hm(e.hours)}</span>` : ''}<span>${dots(e)}</span></div>
    ${e.personal ? '<p class="note">Koaxke’s model is for personal use, so its print files stay on your PC and this picture is a plain stand-in.</p>' : ''}
    ${e.mech && !placed ? `<button class="big alt" data-a="try">${ico('hand')}Try how it moves</button>` : ''}${f.test ? `<button class="big alt" data-a="test">${ico('down')}Small test print of the joint</button>` : ''}
    ${f.many ? `<button class="big" data-a="many">${ico('down')}Print file, ${e.per_plate} on a plate</button>` : ''}${placed || e.type === 'part' ? '' : `<button class="big" data-a="add">${ico(swap ? 'swap' : 'plus', 2.4)}${swap ? 'Swap it in' : L.pieces.length ? 'Add it' : 'Start with it'}</button>`}
    ${f.parts ? `<div class="two"><button class="big alt" data-a="f">${ico('down')}File 1, base</button><button class="big alt" data-a="f2">${ico('down')}File 2, ${esc(e.apart)}</button></div><button class="big alt" data-a="m">${ico('flip')}Both files, ${mirrored ? 'not flipped' : 'flipped'}</button>${e.together ? `<p class="note">${esc(e.together)}</p>` : ''}` : f['3mf'] ? `<button class="big alt" data-a="f">${ico('down')}Print file${f.many ? ', just one' : ''}${mirrored && f['3mf_mirror'] ? ', flipped' : ''}</button>` : ''}${f['3mf_mirror'] && !f.parts ? `<button class="big alt" data-a="m">${ico('flip')}Print file, ${mirrored ? 'not flipped' : 'flipped'}</button>` : ''}${e.pull && f['3mf'] ? `<p class="note">After printing, pull the comb out of ${e.pull > 1 ? 'each road end' : 'the road end'}. ${e.pull > 1 ? `Count ${e.pull} and bin them` : 'Bin it'}: a small child could choke on one.</p>` : ''}`, !!placed, b => {
    const on = (a, fn) => { const x = b.querySelector(`[data-a=${a}]`); if (x) x.onclick = fn; };
    on('f', () => shareFile('catalog/' + (dl || f['3mf']), e.name + (dl ? ' flipped' : ''))); const two = (flip, w = flip ? ' flipped' : '') => f.parts ? [['catalog/' + (flip ? f.parts_mirror : f.parts), `${e.name} ${e.apart}${w}`]] : [];
    on('f2', () => shareFile(...two(!!dl)[0])); on('m', () => shareFile('catalog/' + (dl ? f['3mf'] : f['3mf_mirror']), e.name + (dl ? '' : ' flipped'), ...two(!dl)));
    on('many', () => shareFile('catalog/' + f.many, `${e.per_plate} ${e.name.toLowerCase()}s`)); on('try', () => tryAlone(e)); on('test', () => shareFile('catalog/' + f.test, e.name + ' test print')); on('add', () => addEntry(e, at)); b.querySelectorAll('[data-v]').forEach(x => x.onclick = () => drawPiece(kin.vars[+x.dataset.v]));
  }, placed ? null : () => drawPieces());
}
function addEntry(e) {
  closeSheet(); pcQ = ''; if (swapping) return swapTo({ id: '', label: e.name, of: x => x === e }); if (e.sys !== 'both' && e.sys !== sys) { sys = e.sys; const p = active && L.port(active.uid, active.port); if (!p || sysOf(p.kind) !== sys) active = pickEnd(sys); }
  if (!spot() && weaveIn([e])) return;
  const at = spot(), o = L.options(sys, at, x => x === e), ok = o.filter(c => c.ok).sort((a, b) => (a.mirror === !!e.default_mirror ? 0 : 1) - (b.mirror === !!e.default_mirror ? 0 : 1) || (a.port === 'in' ? 0 : 1) - (b.port === 'in' ? 0 : 1)), J = L.graph().joints.length;
  if (!ok.length) { if (at) refresh([]); const t = tileOf(e); return explain(t || { id: '', label: e.name }, at, { why: o.length ? o.map(c => c.why) : ['none'] }); }
  if (at && active.insert && closed(active)) return planAdd(active, ok[0]);
  snap(); const pc = put(ok[0], at); sel = null; mode = 'build'; done([pc.uid], J);
}
async function shareFile(url, name, ...more) {               // more: [url, name] of what prints on a plate of its own
  try { const fs = []; for (const [u, n] of [[url, name], ...more]) fs.push(new File([await (await fetch(u)).blob()], n.replace(/[^\w .-]/g, '') + '.3mf', { type: 'model/3mf' })); await give(...fs); } catch (e) { if (e.name !== 'AbortError') toast("Couldn't get that file. Are you online?"); }
}
async function give(...files) {
  try { if (navigator.canShare && navigator.canShare({ files })) { await navigator.share({ files, title: files[0].name }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  for (const file of files) save1(file);
}
function save1(file) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

const ago = t => { const d = (Date.now() - t) / 864e5; return d < .04 ? 'Just now' : d < 1 ? 'Today' : d < 2 ? 'Yesterday' : new Date(t).toLocaleDateString(); };
function drawDesigns() {
  if (saveT) save(true);
  setTimeout(() => {
    const all = store.get(LS.designs, []), cur = L.pieces.length > 0, dirty = JSON.stringify(packed()) !== opened;
    const im = t => t ? `<img src="${t}" alt="">` : '<img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">';
    sheet('designs', 'My designs', `<button class="big" data-a="new">${ico('plus', 2.4)}New layout</button>
      ${cur ? `<div class="item">${im((all.find(d => d.id === D.id) || {}).thumb || (CAT.examples.find(x => x.id === D.source) || {}).thumb)}<div class="tx"><b>${esc(D.name)}</b><span>Open now. ${plural(L.pieces.length, 'piece')}${D.id ? ', saved' : ''}</span></div><button class="ib soft" data-a="name" aria-label="Rename">${ico('pen')}</button></div>
      <div class="two"><button data-a="claude">${ico('share')}Send to Claude</button><button data-a="parts">${ico('list')}Parts, print files</button><button data-a="copy">${ico('copy')}Make a copy</button><button data-a="link">${ico('link')}Copy a link</button>${D.id ? `<button data-a="reset"${dirty ? '' : ' disabled style="opacity:.45"'}>${ico('reset')}Undo all changes</button><button class="danger" data-a="del">${ico('bin')}Throw it away</button>` : ''}</div>` : ''}
      ${all.filter(d => d.id !== D.id).map(d => `<div class="item"><button class="go" data-open="${d.id}">${im(d.thumb)}<div class="tx"><b>${esc(d.name)}</b><span>${ago(d.updated)}. ${plural(d.n, 'piece')}</span></div></button><button class="ib soft danger" data-del="${d.id}" aria-label="Throw away ${esc(d.name)}">${ico('bin')}</button></div>`).join('')}
      <h2>Ready made</h2>${CAT.examples.filter(x => !x.hidden).map(x => `<div class="item"><button class="go" data-ex="${x.id}">${im(x.thumb)}<div class="tx"><b>${esc(x.name)}</b><span>${plural(x.pieces, 'piece')}${x.id === 'over_and_under' ? ', the set you printed' : ''}</span></div></button></div>`).join('')}
      <button class="big alt" data-a="file">${ico('file')}Open a design file</button><p class="note">Designs are kept on this phone as you build. A link or Send to Claude takes one anywhere else.</p>`, false, b => {
      const on = (a, fn) => { const x = b.querySelector(`[data-a=${a}]`); if (x) x.onclick = fn; };
      on('new', () => { closeSheet(); open({ pieces: [], name: 'My layout' }); }); on('name', rename); on('claude', sendToClaude); on('parts', drawParts); on('link', shareLink);
      on('copy', copyDesign);
      on('reset', () => { snap(); L = new Layout(CAT, JSON.parse(opened)); active = pickEnd(); sel = last = null; mode = 'build'; closeSheet(); refresh([]); save(); view.fit(); toast('Back to how you opened it', { label: 'Undo', do: doUndo }); });
      on('del', () => { const rec = { d: { ...D, pieces: packed() } }; store.set(LS.designs, store.get(LS.designs, []).filter(d => d.id !== D.id)); closeSheet(); open({ pieces: [], name: 'My layout' }); toast(`${rec.d.name} thrown away`, { label: 'Undo', do: () => { open(rec.d); own(); save(true); } }); });
      on('file', () => $('#f-open').click());
      b.querySelectorAll('[data-open]').forEach(x => x.onclick = () => { const d = all.find(z => z.id === x.dataset.open); closeSheet(); open({ ...d.data, id: d.id, name: d.name }); });
      b.querySelectorAll('[data-del]').forEach(x => x.onclick = () => { const cur = store.get(LS.designs, []), k = cur.findIndex(z => z.id === x.dataset.del), d = cur[k]; cur.splice(k, 1); store.set(LS.designs, cur); drawDesigns(); toast(`${d.name} thrown away`, { label: 'Undo', do: () => { const c = store.get(LS.designs, []); c.splice(k, 0, d); store.set(LS.designs, c); if ($('#sh-designs')) drawDesigns(); } }); });
      b.querySelectorAll('[data-ex]').forEach(x => x.onclick = () => { closeSheet(); openExample(CAT.examples.find(z => z.id === x.dataset.ex)); });
    });
  }, 30);
}
function copyDesign() { const p = packed(); closeSheet(); D = { id: null, name: D.name + ' copy', source: null }; own(); opened = JSON.stringify(p); refresh([]); save(true); toast('This is the copy now'); }
function rename() {
  if (!L.pieces.length) return drawDesigns();
  sheet('name', 'Name', `<input class="name" aria-label="Name" maxlength="48" value="${esc(D.name)}"><button class="big">Done</button>`, true, b => { const i = b.querySelector('input'), ok = () => { const v = i.value.trim(); closeSheet(); if (v && v !== D.name) { own(); D.name = v; drawTop(); save(); } }; i.focus(); i.select(); i.onkeydown = e => { if (e.key === 'Enter') ok(); }; b.querySelector('button').onclick = ok; });
}
function counts() {
  const m = new Map(); for (const pc of L.pieces) { const e = L.e(pc), mir = !!pc.mirror && !!e.files?.['3mf_mirror'], k = e.id + (mir ? '|m' : ''), r = m.get(k) || { e, mir, n: 0, file: e.files?.[mir ? '3mf_mirror' : '3mf'] }; r.n++; m.set(k, r); }
  return [...m.values()].sort((a, b) => a.e.sys.localeCompare(b.e.sys) || a.e.name.localeCompare(b.e.name));
}
function drawParts() {
  const rows = counts(), con = L.graph().joints.filter(([a]) => a.kind === 'hw').length, C = CAT.pieces.find(e => e.type === 'part'); if (con && C) rows.push({ e: C, n: con, mir: false, clip: true, file: con > C.per_plate / 3 ? C.files.many : C.files['3mf'] });
  const g = rows.reduce((a, r) => a + r.n * r.e.grams, 0), hrs = rows.reduce((a, r) => a + r.n * (r.e.hours || 0), 0); sheet('parts', 'Parts', `<div class="facts"><span>${plural(L.pieces.length, 'piece')}</span>${con ? `<span>${plural(con, 'connector')}</span>` : ''}<span>${(g / 1000).toFixed(1)} kg</span>${hrs ? `<span>${ico('clock')}about ${hm(hrs)} of printing</span>` : ''}</div>
    ${rows.map((r, i) => `<div class="item"><img src="catalog/${r.e.thumb}" alt=""><div class="tx"><b>${r.n} × ${esc(r.e.name)}</b><span>${r.clip ? `One in every road joint. ${r.file === r.e.files.many ? `File has ${r.e.per_plate}` : `${r.e.grams} g each`}` : `${r.mir ? 'Flipped. ' : ''}${r.e.grams} g${r.e.hours ? `, ${hm(r.e.hours)}` : ''} each`}</span></div>${r.file ? `<button class="ib soft" data-f="${i}" aria-label="Print file for ${esc(r.e.name)}">${ico('down')}</button>` : ''}</div>`).join('')}
    <button class="big alt" data-a="txt">${ico('share')}Share the list</button><div id="plates"></div>`, false, async b => {
    b.querySelectorAll('[data-f]').forEach(x => x.onclick = () => { const r = rows[+x.dataset.f]; const w = r.mir ? ' flipped' : '', p = r.e.files[r.mir ? 'parts_mirror' : 'parts']; shareFile('catalog/' + r.file, r.e.name + w, ...(p ? [['catalog/' + p, `${r.e.name} ${r.e.apart}${w}`]] : [])); });
    b.querySelector('[data-a=txt]').onclick = () => give(new File([`${D.name}\n` + rows.map(r => `${r.n} x ${r.e.name}${r.mir ? ' (flipped)' : ''}`).join('\n') + `\n${(g / 1000).toFixed(1)} kg${hrs ? `, about ${hm(hrs)} of printing` : ''}\n`], `${D.name.replace(/[^\w -]/g, '')} parts.txt`, { type: 'text/plain' }));
    if (D.source === 'over_and_under' && !D.id) try { const pj = await (await fetch('projects/over-and-under/project.json')).json(); b.querySelector('#plates').innerHTML = '<h2>Print plates</h2>' + pj.plates.map(p => `<div class="item" style="margin-top:9px"><img src="projects/over-and-under/${esc(p.png)}" alt=""><div class="tx"><b>Plate ${p.n}</b><span>${p.grams} g, ${esc(p.filament)}</span></div>${p.file ? `<button class="ib soft" data-p="projects/over-and-under/${esc(p.file)}" data-n="Plate ${p.n}" aria-label="Plate ${p.n}">${ico('down')}</button>` : ''}</div>`).join(''); b.querySelectorAll('[data-p]').forEach(x => x.onclick = () => shareFile(x.dataset.p, x.dataset.n)); } catch (e) { }
  }, drawDesigns);
}

// ------------------------------------------------------------------ in and out
const num = v => typeof v === 'number' ? (Number.isInteger(v) ? String(v) : String(Math.round(v * 1e4) / 1e4)) : JSON.stringify(v);
function toYAML() {
  const out = ['# Track Lab design, made on the phone. Compose it with: python tools/compose.py <this file>', `name: ${JSON.stringify(D.name)}`, 'pieces:'];
  for (const p of L.pieces) { out.push(`  - id: ${p.uid}`, `    ${p.ref.gen}: {${Object.entries(L.e(p).params).map(([k, v]) => `${k}: ${num(v)}`).join(', ')}}`); if (p.mirror) out.push('    mirror: true'); out.push(`    matrix: [${p.matrix.map(r => '[' + r.map(v => String(v)).join(', ') + ']').join(', ')}]`); }
  return out.join('\n') + '\n';
}
const sendToClaude = () => give(new File([toYAML()], `${D.name.replace(/[^\w -]/g, '').trim() || 'design'}.yaml`, { type: 'text/yaml' }));
const b64 = u => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function shareLink() {
  const json = JSON.stringify({ n: D.name, p: L.pieces.map(p => [p.ref.piece, p.ref.gen, p.ref.params, p.mirror ? 1 : 0, p.matrix.slice(0, 3).flat(), p.anchor]) }); let code;
  try { const s = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw')), u = new Uint8Array(await new Response(s).arrayBuffer()); let t = ''; for (let i = 0; i < u.length; i += 8192) t += String.fromCharCode(...u.subarray(i, i + 8192)); code = 'z' + btoa(t).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); } catch (e) { code = 'j' + b64(new TextEncoder().encode(json)); }
  const url = location.origin + location.pathname + '#d=' + code;
  try { if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: D.name, url }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch (e) { toast("Couldn't copy the link"); }
}
async function fromLink(s) {
  const bin = Uint8Array.from(atob(s.slice(1).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const o = JSON.parse(s[0] === 'z' ? await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : new TextDecoder().decode(bin));
  return { name: String(o.n || 'Shared layout').slice(0, 48), pieces: o.p.map(([piece, gen, params, mir, m, anchor]) => ({ uid: newUid(), ref: { piece, gen, params }, mirror: !!mir, matrix: [m.slice(0, 4), m.slice(4, 8), m.slice(8, 12), [0, 0, 0, 1]], anchor })) };
}
$('#f-open').onchange = async () => {
  const f = $('#f-open').files[0]; $('#f-open').value = ''; if (!f) return;
  try {
    const text = await f.text(); let o; try { o = JSON.parse(text); } catch (e) { const y = await import('https://cdn.jsdelivr.net/npm/js-yaml@4.1.0/dist/js-yaml.mjs'); o = y.load(text); }
    const gens = new Set(CAT.pieces.map(p => p.gen)), pieces = (o.pieces || []).map(it => { const gen = Object.keys(it).find(k => gens.has(k)) || it.gen; return { uid: it.id, ref: { piece: it.piece || null, gen, params: it[gen] || it.params || {} }, mirror: !!it.mirror, matrix: it.matrix }; });
    if (!pieces.length || !pieces.some(p => p.matrix)) return toast('That file has no placed pieces. Ask Claude for a phone version of it.');
    closeSheet(); open({ name: String(o.name || f.name.replace(/\.\w+$/, '')).slice(0, 48), pieces }, 'Opened'); own(); save(true); drawTop();
  } catch (e) { toast("Couldn't read that file"); }
};

// ------------------------------------------------------------------ test run
function routes() {
  const out = [], used = new Set();
  const go = (uid, name) => {                      // follow the track from this end inwards
    const pts = [], seen = new Map(), gates = []; let p = { uid, name }, loop = false;
    for (let k = 0; k < 400; k++) {
      const pc = L.get(p.uid), e = L.e(pc), key = p.uid + '.' + p.name; if (seen.has(key)) { loop = seen.get(key) === 0; if (!loop) { const cut = seen.get(key); pts.splice(0, cut); gates.forEach(g => { g.i0 -= cut; g.i1 -= cut; }); loop = true; } break; } seen.set(key, pts.length);
      const l = (e.lines || []).filter(x => x.a === p.name || x.b === p.name); if (!l.length) break;
      const w = l.find(x => !used.has(p.uid + x.a + x.b)) || l[0]; used.add(p.uid + w.a + w.b);
      const M = L.matrix(pc), q = w.p.map((v, i) => { const P = new THREE.Vector3(...v).applyMatrix4(M); if (w.u) P.up = new THREE.Vector3(...w.u[i]).transformDirection(M); return P; }); if (w.a !== p.name) q.reverse(); if (e.mech) gates.push({ uid: p.uid, line: e.lines.indexOf(w), i0: Math.max(0, pts.length - 1), i1: pts.length + q.length - 2 }); pts.push(...(pts.length ? q.slice(1) : q));
      const far = w.a === p.name ? w.b : w.a; if (!far) break; const nx = L.graph().joined.get(p.uid + '.' + far); if (!nx) break; p = { uid: nx.uid, name: nx.name };
    }
    return { pts, loop, gates: gates.filter(g => g.i1 > 0).map(g => ({ ...g, i0: Math.max(0, g.i0) })) };
  };
  for (const s of ['hw', 'brio']) {
    let best = null; const st = L.pieces.filter(p => L.e(p).type === 'station');
    const from = [...st.flatMap(p => L.ports(p).filter(q => q.kind === s && /in$/.test(q.name))), ...L.graph().open.filter(q => q.kind === s), ...L.pieces.slice(0, 40).flatMap(p => L.ports(p).filter(q => q.kind === s && /in$/.test(q.name)))];
    for (const q of from.slice(0, 24)) { used.clear(); const r = go(q.uid, q.name); if (r.pts.length < 3) continue; let len = 0; for (let i = 1; i < r.pts.length; i++) len += r.pts[i].distanceTo(r.pts[i - 1]); const sc = len + (r.loop ? 1e5 : 0); if (!best || sc > best.sc) best = { ...r, len, sc, rail: s === 'brio' }; if (r.loop && st.length) break; }
    if (best && best.len > (best.rail ? 260 : 140)) out.push(best);
  }
  return out;
}
let runs = [];
function startRun() {
  if (solo) endTry(); if (sel) select(null);
  hush(); closeSheet(); runs = routes(); if (!runs.length) return toast('Add a few more pieces first');
  sel = null; mode = 'run'; view.ghosts(null); view.mark(null, null); drawTop(); drawMarks();
  view.startRun(runs, (what, v) => { if (what !== 'wait') v.note = what === 'lap' ? 'round' : 'end'; if (mode === 'run') drawRun(); }); view.run.rideN = 0; drawRun(); view.fit(600); clearWay();
  if (runs.some(r => r.pts.some(p => p.up) && Math.max(...r.pts.filter(p => !p.up).map(p => p.z)) < 300)) toast('For real, a car needs a start 45 cm up to get round the loop: a table', null, 5200);
}
function drawRun() {
  const R = view.run; if (!R) return; const say = v => { const n = v.rail ? 'Train' : 'Car'; return v.wait ? `${n}: waiting at the ${bareName(L.e(L.get(v.wait.uid)))}` : v.loop ? `${n}: ${v.laps ? plural(v.laps, 'lap') : 'off it goes'}` : v.note === 'end' ? `${n}: end of the line, coming back` : `${n}: this track doesn't close yet`; };
  const blocked = issues.filter(i => i.type === 'low' || i.type === 'hit').length;
  const hd = `<div class="hd"><div class="nm"><b>${R.v.map(say).join('. ')}</b><span>${blocked ? `${plural(blocked, 'spot')} would stop them for real: see what to fix` : R.v.some(v => v.gates.some(g => !L.e(L.get(g.uid)).type.includes('fork'))) ? `Tap the ${[...new Set(R.v.flatMap(v => v.gates.map(g => L.e(L.get(g.uid)))).filter(e => !e.type.includes('fork')).map(bareName))].join(' or ')} to work it` : R.v.map(v => `${(v.len / 1000).toFixed(1)} m${v.loop ? ' a lap' : ''}`).join(', ')}</span></div></div>`, acts = `<div class="acts"><button class="act" data-do="pause">${ico(R.paused ? 'play' : 'pause')}${R.paused ? 'Go' : 'Pause'}</button><button class="act" data-do="fast">${ico('fast')}${R.speed === 1 ? 'Normal' : R.speed === 2 ? 'Fast' : 'Slow'}</button><button class="act" data-do="ride">${ico('seat')}${R.ride ? (R.v.length > 1 && R.rideN === 0 ? 'Ride train' : 'Look on') : 'Ride along'}</button><button class="act" data-do="stop">${ico('x')}Stop</button></div>`, d = $('#dock');
  if (d.dataset.acts === acts && d.querySelector('.run')) d.querySelector('.run').innerHTML = hd; else { d.innerHTML = `<div class="run">${hd}</div>${acts}`; d.dataset.acts = acts; }      // the buttons stay put while the words change
  sizeDock();
}
function ride() { const R = view.run; if (!R.ride) { R.ride = true; R.rideN = 0; view.controls.enabled = false; } else if (R.rideN + 1 < R.v.length) R.rideN++; else { R.ride = false; view.controls.enabled = true; view.fit(600); } drawRun(); }
function stopRun(fit) { if (!view || mode !== 'run') return; view.controls.enabled = true; view.stopRun(); mode = 'build'; refresh([]); if (fit) view.fit(500, !view.run); }

// ------------------------------------------------------------------ start screen
function drawStart() {
  const s = $('#start'), p = (id, i, t, d, rail) => `<button class="pickb" data-start="${id}"><div class="sw">${shape(i, rail, 46)}</div><div><b>${t}</b><span>${d}</span></div></button>`;
  s.innerHTML = `<div class="in"><h1>Start with</h1>${p('station', 'station', 'Junction Hall', 'Road and rail through one hall')}${p('central', 'central', 'Central Station', 'Clock tower, a canopy on each side')}${p('road', 'straight', 'Road', 'For Hot Wheels')}${p('rail', 'straight', 'Rail', 'For Brio and Thomas', true)}${p('loops', 'loops', 'A road loop and a rail loop', 'They cross on the level. Change them how you like')}<h2>Or open one</h2><div class="exs">${CAT.examples.filter(x => !x.hidden).map(x => `<button data-ex="${x.id}"><img src="${x.thumb || ''}" alt="">${esc(x.name)}</button>`).join('')}</div></div>`;
  s.querySelectorAll('[data-start]').forEach(b => b.onclick = () => { const k = b.dataset.start; if (k === 'loops') return openExample(CAT.examples.find(x => x.id === 'crossroads')); sys = k === 'rail' ? 'rail' : 'road'; active = null; D = { id: null, name: 'My layout', source: null }; opened = '[]'; tap(k === 'station' || k === 'central' ? k : 'straight'); });
  s.querySelectorAll('[data-ex]').forEach(b => b.onclick = () => openExample(CAT.examples.find(x => x.id === b.dataset.ex)));
}

// ------------------------------------------------------------------ stay up to date: a phone keeps an open tab long after a new version is out
const BUILD = document.querySelector('meta[name=build]')?.content || ''; let checked = 0;
async function checkVersion() {
  if (!BUILD || BUILD === '0' || Date.now() - checked < 20000) return; checked = Date.now();
  try { const { v } = await (await fetch('version.json?t=' + Date.now(), { cache: 'no-store' })).json(); if (v && v !== BUILD && new URLSearchParams(location.search).get('v') !== v) location.replace(location.pathname + '?v=' + v + location.hash); } catch (e) { }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); else if (D.id) save(true); }); addEventListener('pageshow', checkVersion);

// ------------------------------------------------------------------ go
for (const [id, i] of [['b-menu', 'menu'], ['b-undo', 'undo'], ['b-redo', 'redo'], ['b-fit', 'fit'], ['b-spin', 'spin'], ['b-run', 'play']]) $('#' + id).innerHTML = ico(i);
$('#b-menu').onclick = drawDesigns; $('#title').onclick = rename; $('#b-undo').onclick = doUndo; $('#b-redo').onclick = doRedo; $('#chip').onclick = drawIssues;
$('#b-fit').onclick = () => view.fit(); $('#b-run').onclick = startRun; $('#b-plan').onclick = () => { const on = !view.planMode; view.plan(on); $('#b-plan').setAttribute('aria-pressed', on); $('#b-plan').textContent = on ? '3D' : 'Plan'; };
function tapped(x, y) { if (solo || mode === 'plan') return; if (mode === 'run') return runTap(view.pick(x, y)); if (mode === 'many') return tapMany(view.pick(x, y)); const u = view.pick(x, y); if (u && swapping && u === sel) return; if (u || sel) select(u === sel ? null : u); }
$('#side').addEventListener('click', () => { peek = null; }, true);
$('#b-spin').onclick = () => { view.controls.turn(90); }; pinPage();
addEventListener('keydown', e => {
  if (e.target.matches('input')) return; const z = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z'; if (z) { e.preventDefault(); return e.shiftKey ? doRedo() : doUndo(); }
  if (e.key === 'Escape') { if ($('#sheets').firstElementChild) closeSheet(); else if (mode === 'run') stopRun(true); else select(null); }
  if ((e.key === 'Delete' || e.key === 'Backspace') && (sel || last) && mode !== 'run') remove(sel || last);
});
addEventListener('resize', () => { sizeDock(); });

(async function () {
  const insets = () => ({ top: 60, bottom: $('#dock').hidden ? 0 : $('#dock').offsetHeight + (fin && mode !== 'try' ? 58 : 0) });
  try {
    CAT = new Catalogue(await (await fetch('catalog/catalog.json?t=' + Date.now())).json());
    L = new Layout(CAT); view = new View($('#c'), insets); view.catalogue = CAT; view.mechs = CAT.json.mech ? await (await fetch('catalog/' + CAT.json.mech)).json() : {}; view.onTick = tick; view.onMech = uid => showSim(uid); view.gateShut = (uid, line) => { const s = simOf(uid); return !!s && !s.clear(line); }; view.onGrab = grab; view.onPull = pull; view.onLet = letGo; view.onFrame = () => marks.length && placeMarks(); view.onTap = tapped;
    if (!view.renderer) toast("3D isn't available in this browser");
    const h = location.hash.match(/#d=([\w-]+)/), cur = store.get(LS.current, null), all = store.get(LS.designs, []); let ok = false;
    if (h) try { open(await fromLink(h[1]), 'Opened from a link'); own(); save(true); drawTop(); history.replaceState(null, '', location.pathname); ok = true; } catch (e) { toast("That link didn't open"); }
    if (!ok && cur) {
      const d = cur.id && all.find(x => x.id === cur.id), ex = CAT.examples.find(x => x.id === (cur.ex || (!cur.id && !cur.dirty && cur.source)));
      if (d) { open({ ...d.data, id: d.id, name: d.name }); ok = true; } else if (ex) { await openExample(ex); ok = true; }
      else if (cur.pieces?.length) { open({ name: cur.name, source: null, pieces: cur.pieces }); own(); save(true); ok = true; }      // a draft from the first version of this app
      else if (cur.none) { open({ pieces: [], name: 'My layout' }); ok = true; }
    }
    if (!ok) await openExample(CAT.examples.find(x => x.id === 'lift_bridge') || CAT.examples[0]);
    fetch('catalog/' + CAT.json.shapes).then(r => r.json()).then(j => { CAT.setShapes(j); L.touch(); refresh([]); });
  } catch (e) { console.error(e); toast("Couldn't load. Check your connection and try again."); }
  finally { $('#loader').classList.add('done'); }
  if (matchMedia('(pointer: coarse)').matches && L?.pieces.length && !$('#toast').classList.contains('on') && !store.get('tracklab.hands.v1', 0)) { store.set('tracklab.hands.v1', 1); toast('One finger slides. Two zoom, twist and tilt.', null, 6000); }
})();
// for automated checks
window.__tl = { tapTile: id => tap(id), THREE, get L() { return L; }, get D() { return D; }, get active() { return active; }, get last() { return last; }, get sel() { return sel; }, get mode() { return mode; }, get issues() { return issues; }, get fin() { const w = fin && fin.all[fin.i]; return fin && { ...fin, s: w ? w.s : [], loop: w ? w.loop : true }; }, get many() { return many; }, get plan() { return plan; }, ask, fix, addAt, addEntry, change, pickMany, get sys() { return sys; }, get view() { return view; }, simOf, tryIt, get tr() { return tr; }, get CAT() { return CAT; }, toYAML, open, openExample, tap, finishLoop, select, fromLink, routes };
