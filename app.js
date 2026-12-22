// Track Lab: build Hot Wheels and wooden-train layouts on a phone. Tap a shape and it is placed at the glowing end;
// tap a piece to change it. The rules live in model.js, the 3D in view.js; this file is the hands-on part.
import { Catalogue, Layout, TILES, tileOf, sizeLabel, PARTNER, kindOf, newUid, sameParams, rowMajor } from '#model';
import { View, THREE } from '#view';
import { pinPage } from '#nav';
import { CATS, cards, search, item } from '#find';
import { shape, ico } from '#icons';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DOT = { blue: '#1E5AC8', black: '#1C1C1E', green: '#1C7846', white: '#F0F0EC' };
const sysOf = k => k === 'brio' ? 'rail' : 'road';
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
  for (const p of pieces || []) {
    const e = p.ref && CAT.entry(p.ref), m = p.matrix; if (!e || !Array.isArray(m) || m.length < 3 || m.flat().some(v => !Number.isFinite(v))) { gone++; continue; }
    let uid = String(p.uid || newUid()); if (ids.has(uid)) uid = newUid(); ids.add(uid);
    ok.push({ uid, ref: { piece: e.id, gen: e.gen, params: e.params }, mirror: !!p.mirror && e.mirror, matrix: m.length === 3 ? [...m, [0, 0, 0, 1]] : m, anchor: p.anchor || null });
  }
  return [ok, gone];
}
function open(d, msg) {
  stopRun(); const [pieces, gone] = clean(d.pieces);
  D = { id: d.id || null, name: d.name || 'New layout', source: d.source || null }; L = new Layout(CAT, pieces); opened = JSON.stringify(packed());
  undo = []; redo = []; sel = last = null; mode = 'build'; swapping = false; active = pickEnd(); if (active) sys = sysOf(L.port(active.uid, active.port).kind); else if (pieces.length) sys = 'road';
  stripX = 0; refresh([]); view.fit(0); save(true);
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
function restore(s) { const o = JSON.parse(s); L = new Layout(CAT, o.p); active = o.active; last = o.last; sys = o.sys; if (sel && !L.get(sel)) sel = null; mode = sel ? 'piece' : 'build'; swapping = false; refresh([]); own(); save(); if (active) view.follow(endPos(active)); }
const endPos = a => { const p = L.port(a.uid, a.port); return p ? p.pos.clone().addScaledVector(p.dir, 20) : new THREE.Vector3(); };
function changed(fresh = []) { own(); L.touch(); refresh(fresh); save(); }
let finT, finN = 0;
function refresh(fresh) {
  if (active) { const G = L.graph(), p = L.port(active.uid, active.port); if (!p || (G.joined.has(active.uid + '.' + active.port) && !active.insert)) active = null; }
  if (last && !L.get(last)) last = null;
  issues = L.pieces.length ? L.issues(active) : [];
  view.sync(L, fresh); view.mark(sel, new Set(issues.filter(i => i.type !== 'high' && i.type !== 'clash').flatMap(i => i.uids.slice(0, 1))));
  fin = null; view.ghosts(null); const n = ++finN; clearTimeout(finT);
  if (active && !active.insert && mode === 'build') finT = setTimeout(() => { if (n === finN) findFinish(); }, 60);
  $('#start').hidden = !!L.pieces.length || mode === 'run'; if (!L.pieces.length) drawStart();
  drawTop(); drawDock(); drawMarks();
}
function findFinish() {
  const A = active && L.port(active.uid, active.port); if (!A || A.kind !== kindOf(sys)) return;
  const mine = L.reach(active.uid, null), all = L.graph().open.filter(p => p.kind === A.kind && !(p.uid === A.uid && p.name === A.name));
  all.sort((a, b) => (mine.has(b.uid) - mine.has(a.uid)) || a.pos.distanceTo(A.pos) - b.pos.distanceTo(A.pos));
  let best = null;
  for (const b of all.slice(0, 5)) { const s = L.finish(active, { uid: b.uid, port: b.name }, { limit: 40 }); if (s && s.length && s.length <= 12 && (!best || s.length < best.s.length)) best = { s, loop: mine.has(b.uid) }; if (best && best.loop && best.s.length < 4) break; }
  if (!best) return; fin = best;
  const list = []; let at = A; const t = new Layout(CAT, [...L.pieces]);
  for (const c of best.s) { const o = again(t, at, c); if (!o) { fin = null; return; } const pc = t.add(o); list.push({ e: c.e, M: t.matrix(pc) }); at = t.port(pc.uid, o.exit); }
  view.ghosts(list); drawDock();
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
  snap(); const pc = put(r.c, at), slid = at && r.c.e.P.length > 2 && L.snug(pc.uid); if (slid && active && !L.graph().open.some(p => p.uid === active.uid && p.name === active.port)) active = null; sel = null; mode = 'build'; done([pc.uid], J, slid);
}
function section(tile, at) {
  const t = new Layout(CAT, [...L.pieces]), list = []; let p = at;
  for (const id of tile.section[sys]) { const r = choose(t, p, TILES.find(x => x.id === id), id === 'bridge' ? undefined : 'Straight'); if (!r.c) return explain(tile, at, r); list.push(r.c); const pc = t.add(r.c); p = t.port(pc.uid, r.c.exit); }
  if (!at && L.pieces.length) return tapAll(list);
  tapAll(list);
}
function tapAll(list) {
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
function finishLoop() { if (!fin) return; const s = fin.s; tapAll(s); }

// ------------------------------------------------------------------ changing a piece
function select(uid) { swapping = false; hush(); if (!uid || !L.get(uid)) { sel = null; mode = 'build'; } else { sel = uid; mode = 'piece'; buzz(6); } refresh([]); if (sel) { const b = L.boxOf(L.get(sel)); view.follow(b.getCenter(new THREE.Vector3())); } }
function afterSwap(r, what) {
  changed([]); const p = L.get(sel || last); if (!r) return;
  if (r.broke) toast(`${what}. The loop is open there now.`, { label: 'Undo', do: doUndo }); else if (what) toast(what, null, 1500);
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
  const ord = ['54', '72', '108', '144', '216', 'S', 'M', 'L', '45°', 'Brio', 'Brio small'];
  return [...m].map(([k, v]) => ({ k, ...v })).sort((a, b) => (ord.indexOf(a.k) + 99 * (ord.indexOf(a.k) < 0)) - (ord.indexOf(b.k) + 99 * (ord.indexOf(b.k) < 0)));
}
function resize(uid, k) { const s = sizes(uid).find(x => x.k === k); if (!s || s.on) return; snap(); const t = tileOf(s.o.e, s.o); if (t) sizeMem[sys + t.id] = s.o.e.size; const r = keepEnd(uid, L.swap(uid, s.o)); afterSwap(r, ''); }
function flip(uid) { const c = L.flip(uid); if (!c) { const e = L.e(L.get(uid)); return toast(e.type === 'station' ? "Its name would read backwards. Use Turn instead." : "This piece can't be flipped"); } snap(); afterSwap(keepEnd(uid, L.swap(uid, c)), 'Flipped'); }
function turn(uid) { const c = L.turn(uid); if (!c) return toast(L.e(L.get(uid)).sys === 'rail' ? 'A peg would meet a peg that way round' : 'It only goes in this way round'); snap(); afterSwap(keepEnd(uid, L.swap(uid, c)), 'Turned round'); }
function swapTo(tile) {
  if (!tile.of) return toast('Pick a single shape to swap in');
  const uid = sel, s0 = sys, h = L.holder(L.get(uid)); sys = sysOf(h.kind);
  const o = L.optionsFor(uid, tile.of).filter(c => !tile.want || tile.want(c)), ok = o.filter(c => c.ok); sys = s0;
  if (!ok.length) { buzz(20); return toast(o.some(c => c.why === 'air') ? `${tile.label} only stands on the floor` : o.some(c => c.why === 'under') ? `${tile.label} needs bridge height` : `${tile.label} doesn't fit in this spot`); }
  const want = sizeMem[sysOf(h.kind) + tile.id]; ok.sort((a, b) => (a.e.size === want ? 0 : 1) - (b.e.size === want ? 0 : 1) || (a.mirror === !!a.e.default_mirror ? 0 : 1) - (b.mirror === !!b.e.default_mirror ? 0 : 1));
  snap(); swapping = false; afterSwap(keepEnd(uid, L.swap(uid, ok[0])), 'Swapped');
}
function remove(uid) {
  const nm = L.e(L.get(uid)).name; snap(); const r = L.remove(uid); if (sel === uid) sel = null; mode = 'build'; swapping = false;
  active = r.from || (r.far[0] ? r.far[0] : null) || pickEnd(sys); if (active) { const p = L.port(active.uid, active.port); if (p) sys = sysOf(p.kind); } last = r.from ? r.from.uid : null; if (last && !lastFits()) last = null;
  changed([]); const far = r.from && r.far.length === 1 ? r.far[0] : null, apart = far && !L.reach(r.from.uid, null).has(far.uid);
  toast(`${nm} removed`, apart ? { label: 'Close the gap', do: () => { snap(); if (L.pull(r.from, far)) { active = pickEnd(sys); changed([]); toast('Pulled together', null, 1500); } else { undo.pop(); toast("They don't fit together. Add a piece between them."); } } } : { label: 'Undo', do: doUndo });
  if (active) view.follow(endPos(active));
}
const lastFits = () => active && last === active.uid;
function buildFrom(uid) {
  const pc = L.get(uid), G = L.graph(), free = G.open.filter(p => p.uid === uid), a = L.anchorOf(pc);
  if (free.length) { const p = free.find(x => x.name === PARTNER[a]) || free[0]; active = { uid, port: p.name }; sys = sysOf(p.kind); }
  else {
    const nb = L.neighbours(uid).find(n => n.mine.name === PARTNER[a]) || L.neighbours(uid).find(n => n.mine.name !== a);
    if (!nb || L.reach(nb.other.uid, uid).has(uid) || [...L.reach(nb.other.uid, uid)].some(u => L.neighbours(uid).some(n => n.mine.name !== nb.mine.name && n.other.uid === u))) return toast('This loop is closed. Swap or remove a piece to change it.');
    active = { uid, port: nb.mine.name, insert: true }; sys = sysOf(nb.mine.kind); toast('New pieces go in after this one');
  }
  sel = null; last = uid; mode = 'build'; refresh([]); view.follow(endPos(active));
}
function doUndo() { if (!undo.length) return; redo.push(JSON.stringify({ p: L.pieces, active, last, sys })); restore(undo.pop()); }
function doRedo() { if (!redo.length) return; undo.push(JSON.stringify({ p: L.pieces, active, last, sys })); restore(redo.pop()); }

// ------------------------------------------------------------------ what needs fixing
function fixFor(i) {
  const pc = L.get(i.uids[0]); if (!pc) return null;
  if (i.type === 'air' || i.type === 'under') {
    const cur = current(pc.uid), tile = tileOf(L.e(pc), cur), h = L.holder(pc);
    const o = tile && h.uid ? L.optionsFor(pc.uid, tile.of).filter(c => c.ok && sameWay(c, tile, cur)).sort((a, b) => (a.e.size === cur.e.size ? 0 : 1) - (b.e.size === cur.e.size ? 0 : 1))[0] : null;
    if (o) return { label: i.type === 'air' ? 'Use the raised one' : 'Use the one that fits', do: () => { L.swap(pc.uid, o); } };
    if (!L.neighbours(pc.uid).length) return { label: 'Put it on the floor', do: () => { pc.matrix[2][3] = L.floor() - L.e(pc).stands; L.touch(); } };
    return { label: 'Take it out', do: () => { L.remove(pc.uid); } };
  }
  if (i.type === 'tilt') return { label: 'Take it out', do: () => { L.remove(pc.uid); } };
  if (i.type === 'high') { const p = i.ends[0]; return { label: 'Bring it down', do: () => { let at = L.port(p.uid, p.name); for (let k = 0; k < 3 && at && (L.sloped(at) || L.level(at) > 6); k++) { const s0 = sys; sys = sysOf(at.kind); const r = choose(L, at, TILES.find(t => t.id === (L.sloped(at) && at.dir.z > 0 ? 'up' : 'down')), 'Straight'); sys = s0; if (!r.c) break; const n = L.add(r.c); at = L.port(n.uid, r.c.exit); } } }; }
  return null;
}
function drawIssues() {
  if (!issues.length) return closeSheet();
  const fx = issues.map(fixFor);
  sheet('issues', `${plural(issues.length, 'thing')} to fix`, issues.map((i, k) => { const e = L.e(L.get(i.uids[0])), t = tileOf(e); return `<div class="wrn"><div class="sw">${shape(t ? t.id : 'straight', e.sys === 'rail', 36)}</div><div class="r"><div><b>${esc(i.title)}</b><p>${esc(i.text)}</p></div><div class="bt">${fx[k] ? `<button class="do" data-fix="${k}">${esc(fx[k].label)}</button><button data-show="${k}">Show me</button>` : `<button class="do" data-show="${k}">Show me</button><button data-rm="${k}">Take it out</button>`}</div></div></div>`; }).join(''), true, b => {
    b.querySelectorAll('[data-fix]').forEach(x => x.onclick = () => { snap(); fx[+x.dataset.fix].do(); if (active && !L.port(active.uid, active.port)) active = pickEnd(sys); changed([]); toast('Fixed', { label: 'Undo', do: () => { doUndo(); } }, 2500); if (issues.length) drawIssues(); else closeSheet(); });
    b.querySelectorAll('[data-show]').forEach(x => x.onclick = () => { const i = issues[+x.dataset.show]; closeSheet(); select(i.uids[0]); let box = new THREE.Box3(); i.uids.forEach(u => L.get(u) && box.union(L.boxOf(L.get(u)))); view.look(box); });
    b.querySelectorAll('[data-rm]').forEach(x => x.onclick = () => { const i = issues[+x.dataset.rm]; closeSheet(); remove(i.uids[0]); });
  });
}

// ------------------------------------------------------------------ drawing the controls
function drawTop() {
  const n = L.pieces.length, G = L.graph(); $('#t-name').textContent = n ? D.name : 'Track Lab';
  $('#t-sub').textContent = !n ? '' : mode === 'run' ? 'Test run' : `${plural(n, 'piece')}, ${G.open.length ? plural(G.open.length, 'open end') : 'all joined'}`;
  $('#b-undo').disabled = !undo.length; $('#b-redo').disabled = !redo.length;
  const c = $('#chip'); c.hidden = !issues.length || mode === 'run'; c.innerHTML = ico('warn', 2.4) + `${plural(issues.length, 'thing')} to fix`;
  $('#side').hidden = !n || mode === 'run'; $('#dock').hidden = !n && mode !== 'run';
}
function segHTML(uid) { const s = sizes(uid); return s.length > 1 ? `<div class="seg">${s.map(x => `<button data-size="${esc(x.k)}" aria-pressed="${x.on}">${esc(x.k)}</button>`).join('')}</div>` : ''; }
const strip = rail => {
  const at = spot(), s = rail ? 'rail' : 'road';
  return `<div class="strip">` + TILES.filter(t => (!t.only || t.only === s) && !(swapping && t.section)).map(t => {
    let no = false; if (!swapping && at && t.of) no = !L.options(sys, at, t.of).some(c => c.ok && (!t.want || t.want(c))); if (!swapping && at && t.section) no = L.sloped(at) || L.level(at) > 6;
    return `<button class="tile${no ? ' no' : ''}${t.wide ? ' wide' : ''}" data-tile="${t.id}">${shape(t.id, rail)}${t.label}</button>`;
  }).join('') + `<button class="tile more" data-tile="all">${ico('find', 2.2)}Find</button>` + '</div>';
};
let stripX = 0;
function drawDock() {
  const d = $('#dock'); if (d.querySelector('.strip')) stripX = d.querySelector('.strip').scrollLeft; let h = '';
  if (mode === 'run') return drawRun();
  if (mode === 'piece' && sel && L.get(sel)) {
    const pc = L.get(sel), e = L.e(pc), rail = sysOf(L.holder(pc).kind) === 'rail';
    h = `<div class="hd"><div class="nm"><b>${swapping ? 'Swap it for' : esc(e.name)}</b><span>${swapping ? esc(e.name) : esc((pc.mirror && !/straight/i.test(e.name) && e.mirror ? 'Flipped. ' : '') + (e.note || `${e.grams} g`))}</span></div><button class="ib soft" data-do="${swapping ? 'unswap' : 'close'}" aria-label="Done">${ico('x')}</button></div>`;
    h += swapping ? strip(rail) : (sizes(sel).length > 1 ? `<div class="row">${segHTML(sel)}</div>` : '') + (e.moves ? `<div class="row"><button class="tool wide" data-do="lift">${ico(view.isUp(sel) ? 'lower' : 'lift')}${view.isUp(sel) ? 'Lower the bridge' : 'Raise the bridge'}</button></div>` : '') + `<div class="acts"><button class="act" data-do="swap">${ico('swap')}Swap</button><button class="act" data-do="flip"${e.sym ? ' disabled' : ''}>${ico('flip')}Flip</button><button class="act" data-do="turn">${ico('turn')}Turn</button><button class="act danger" data-do="rm">${ico('bin')}Remove</button></div>
      <div class="two" style="padding:0 12px"><button data-do="from" style="background:var(--bg);justify-content:center">Build from here</button><button data-do="about" style="background:var(--bg);justify-content:center">Print file</button></div>`;
  } else {
    const at = spot(), lp = last && L.get(last), le = lp && L.e(lp), both = `<div class="sys"><button data-sys="road" aria-pressed="${sys === 'road'}">Road</button><button class="rl" data-sys="rail" aria-pressed="${sys === 'rail'}">Rail</button></div>`;
    const where = lp && !active ? (L.graph().open.length ? 'Tap an open end to go on' : 'All joined up') : !at ? `New ${sys === 'rail' ? 'train track' : 'road'}, beside the rest` : L.sloped(at) ? 'On a slope' : L.level(at) > 6 ? `${Math.round(L.level(at))} mm up` : 'On the floor';
    const mine = lp && (!active || active.uid === last);
    h = `<div class="hd"><div class="nm"><b>${mine ? esc(le.name) : at ? `Add to the ${sys === 'rail' ? 'train track' : 'road'}` : 'Add'}</b><span>${active && active.insert ? 'Going in after this piece' : where}</span></div>${both}</div>`;
    if (mine && !active?.insert) h += `<div class="row${sizes(last).length > 1 ? '' : ' solo'}">${segHTML(last)}${le.sym ? '' : `<button class="tool" data-do="flipl">${ico('flip')}Flip</button>`}<button class="tool sq danger" data-do="rml" aria-label="Remove ${esc(le.name)}">${ico('bin')}</button></div>`;
    h += strip(sys === 'rail');
    if (fin) h += `<button id="finish">${fin.loop ? 'Finish the loop' : 'Join them up'}: ${plural(fin.s.length, 'piece')}</button>`;
  }
  d.innerHTML = h; const s = d.querySelector('.strip'); if (s) s.scrollLeft = stripX; const on = d.querySelector('.seg [aria-pressed=true]'); if (on) { const g = on.parentElement; g.scrollLeft = on.offsetLeft - g.clientWidth / 2 + on.clientWidth / 2; } sizeDock();
}
const sizeDock = () => document.documentElement.style.setProperty('--dock', ($('#dock').hidden ? 0 : $('#dock').offsetHeight) + 'px');
$('#dock').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (b.id === 'finish') return finishLoop();
  if (d.tile) return d.tile === 'all' ? drawPieces() : tap(d.tile);
  if (d.size) return resize(mode === 'piece' ? sel : last, d.size);
  if (d.sys) { sys = d.sys; const p = active && L.port(active.uid, active.port); if (!p || sysOf(p.kind) !== sys) active = pickEnd(sys); refresh([]); if (active) view.follow(endPos(active)); return; }
  ({ lift: () => { const up = !view.isUp(sel); view.lift(sel, up); buzz(12); drawDock(); }, flipl: () => flip(last), rml: () => remove(last), close: () => select(null), swap: () => { swapping = true; stripX = 0; drawDock(); }, unswap: () => { swapping = false; drawDock(); }, flip: () => flip(sel), turn: () => turn(sel), rm: () => remove(sel), from: () => buildFrom(sel), about: () => drawPiece(L.e(L.get(sel)), true, L.get(sel).mirror),
    pause: () => { view.run.paused = !view.run.paused; drawRun(); }, fast: () => { view.run.speed = view.run.speed === 1 ? 2 : view.run.speed === 2 ? .5 : 1; drawRun(); }, ride: () => ride(), stop: () => stopRun(true) })[d.do]?.();
});

// ends and flags float over the picture
let marks = [];
function drawMarks() {
  const box = $('#marks'); box.innerHTML = ''; marks = []; if (mode === 'run') return;
  const add = (cls, pos, html, fn, label, dir) => { const b = document.createElement('button'); b.className = cls; b.innerHTML = html; b.setAttribute('aria-label', label); b.onclick = fn; box.append(b); marks.push({ b, pos, dir }); };
  for (const p of L.graph().open) {
    const on = active && active.uid === p.uid && active.port === p.name;
    add(`end ${sysOf(p.kind)}${on && mode === 'build' ? ' on' : ''}`, p.pos.clone().addScaledVector(p.dir, on ? 26 : 12).add(new THREE.Vector3(0, 0, p.kind === 'brio' ? 2 : 8)), `<i>${ico('arrow', 3)}</i>`, () => { active = { uid: p.uid, port: p.name }; sys = sysOf(p.kind); sel = null; mode = 'build'; swapping = false; hush(); refresh([]); view.follow(endPos(active)); }, on ? 'Building from here' : `Build the ${p.kind === 'brio' ? 'train track' : 'road'} from here`, p.dir);
  }
  if (active && active.insert) { const p = L.port(active.uid, active.port); add('end on', p.pos.clone().add(new THREE.Vector3(0, 0, 12)), `<i>${ico('plus', 3)}</i>`, () => { }, 'New pieces go in here'); }
  issues.forEach(i => add('flag', i.at.clone().add(new THREE.Vector3(0, 0, 12)), `<i>${ico('warn', 2.4)}</i>`, drawIssues, i.title));
  placeMarks();
}
function placeMarks() {
  const r = view.insets(), H = innerHeight - r.bottom - 8;
  for (const m of marks) {
    const s = view.screen(m.pos), off = s.off || s.x < -20 || s.x > innerWidth + 20 || s.y < 50 || s.y > H + 26; m.b.classList.toggle('off', off); if (off) continue;
    m.b.style.transform = `translate(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px)`;
    if (m.dir) { const q = view.screen(m.pos.clone().addScaledVector(m.dir, 30)); m.b.style.setProperty('--a', (Math.atan2(q.y - s.y, q.x - s.x) * 180 / Math.PI + 90).toFixed(0) + 'deg'); }
  }
}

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
  if (c.tile) { const p = cache.at[c.sys]; return { e: c.vars[0], why: swapping ? 'no' : p && (L.sloped(p) || L.level(p) > 6) ? 'air' : null }; }
  const o = cache.of(c.sys).filter(x => c.vars.includes(x.e)); if (!o.length) return { e: c.vars[0], why: cache.any(c.sys) ? 'end' : null };
  const k = o.find(x => x.ok); return k ? { e: k.e, why: null } : { e: c.vars[0], why: o[0].why };
}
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
  if (c.tile) return tapTile(cardTile(c)); const r = route(cardTile(c)); if (!r || r.length === 1) return tapTile(cardTile(c));
  const f = cardFit(c, fitCache()); tapAll(r); toast(`${c.name} added. ${{ under: 'It goes up to it first', air: 'It comes down to it first', slope: 'It finishes the slope first', end: 'With an adapter' }[f.why] || ''}`, { label: 'Undo', do: doUndo });
}
function toolList() {                             // everything the app can do, for the search and the Tools shelf
  const has = L.pieces.length > 0, one = sel || (last && L.get(last) ? last : null), nm = one && L.e(L.get(one)).name, T = (name, icon, tags, go, when = true) => when ? [item({ name, icon, go }, tags)] : [];
  const lifts = L.pieces.filter(p => L.e(p).moves), up = lifts.some(p => view.isUp(p.uid));
  return [
    ...T('Finish the loop', 'ok', 'close complete join connect auto', finishLoop, !!fin), ...T(`Things to fix: ${issues.length}`, 'warn', 'warnings problems errors issues wrong check', drawIssues, !!issues.length),
    ...T('Test run', 'play', 'drive cars train run race try simulate watch', startRun, has), ...T(up ? 'Lower the lift bridge' : 'Raise the lift bridge', up ? 'lower' : 'lift', 'drawbridge crank lever open close', () => { lifts.forEach(p => view.lift(p.uid, !up)); drawDock(); }, !!lifts.length),
    ...T(`Swap ${nm}`, 'swap', 'change replace exchange piece', () => { select(one); swapping = true; stripX = 0; drawDock(); }, !!one), ...T(`Flip ${nm}`, 'flip', 'mirror invert left right other hand reverse', () => flip(one), !!one && !L.e(L.get(one)).sym && L.e(L.get(one)).mirror), ...T(`Turn ${nm} round`, 'turn', 'rotate reverse direction backwards', () => turn(one), !!one), ...T(`Remove ${nm}`, 'bin', 'delete trash erase take out', () => remove(one), !!one),
    ...T('Undo', 'undo', 'back mistake revert', doUndo, !!undo.length), ...T('Redo', 'redo', 'forward again', doRedo, !!redo.length),
    ...T('See all of it', 'fit', 'zoom out centre center home lost view fit', () => view.fit(), has), ...T(view.planMode ? 'Back to 3D' : 'Look from above', 'eye', 'plan top flat map 2d 3d view', () => $('#b-plan').click(), has), ...T('Spin the view', 'spin', 'rotate camera turn around angle', () => view.controls.turn(90), has),
    ...T('Parts and print files', 'list', 'download 3mf stl bambu weight grams shopping list count', drawParts, has), ...T('Copy a link', 'link', 'share send url friend', shareLink, has), ...T('Send to Claude', 'share', 'export yaml help chat', sendToClaude, has), ...T('Rename', 'pen', 'name title', rename, has),
    ...T('Make a copy', 'copy', 'duplicate save as version', copyDesign, has), ...T('My designs', 'menu', 'saved layouts open load save', drawDesigns), ...T('New layout', 'plus', 'start over empty blank fresh clear', () => open({ pieces: [], name: 'My layout' })), ...T('Open a design file', 'file', 'import load yaml json', () => $('#f-open').click()),
  ];
}
function layoutList() {
  const all = store.get(LS.designs, []).filter(d => d.id !== D.id);
  return [...all.map(d => item({ name: d.name, img: d.thumb, sub: `${ago(d.updated)}. ${plural(d.n, 'piece')}`, go: () => open({ ...d.data, id: d.id, name: d.name }) }, 'layout design saved mine open')), ...CAT.examples.map(x => item({ name: x.name, img: x.thumb, sub: `${plural(x.pieces, 'piece')}, ready made`, go: () => openExample(x) }, 'layout example ready made open'))];
}
function drawPieces() {
  CARDS ||= cards(CAT); const cache = fitCache(), held = swapping && sel ? sysOf(L.holder(L.get(sel)).kind) : null; pcSys = held || pcSys || sys; const swap = swapping;
  const tools = swap ? [] : toolList(), lays = swap ? [] : layoutList(); let rows = [];
  sheet('pieces', swap ? 'Swap it for' : 'Find', `<div class="ftop"><label class="find">${ico('find')}<input type="search" placeholder="${swap ? 'Search pieces' : 'Pieces, tools, layouts'}" aria-label="Search" autocomplete="off" autocorrect="off" enterkeyhint="search" value="${esc(pcQ)}"></label>${held ? '' : `<div class="sys"><button data-s="road">Road</button><button class="rl" data-s="rail">Rail</button></div>`}</div><div class="cats"></div><div id="found"></div>`, false, b => {
    const inp = b.querySelector('input'), found = b.querySelector('#found'), cats = b.querySelector('.cats');
    const card = (c, tag) => { const f = cardFit(c, cache), i = rows.push(c) - 1, cap = tag ? (c.sys === 'both' ? 'Road and rail' : c.sys === 'road' ? 'Road' : 'Rail') : ''; return `<div class="card${f.why && (swap || !WHY[f.why]) ? ' no' : ''}"><button class="see" data-card="${i}"><img loading="lazy" src="catalog/${f.e.thumb}" alt=""><b>${esc(c.name)}</b><span>${f.why ? (cap ? cap + '. ' : '') + (swap ? WHY.no : WHY[f.why] || WHY.no) : cap || `${f.e.grams} g`}</span></button><button class="add" data-add="${i}" aria-label="${swap ? 'Swap in' : 'Add'} ${esc(c.name)}">${ico(swap ? 'swap' : 'plus', 2.6)}</button></div>`; };
    const line = x => { const i = rows.push(x) - 1; return `<button class="item go" data-go="${i}">${x.img !== undefined ? `<img loading="lazy" src="${x.img || ''}" alt="">` : `<span class="sw">${ico(x.icon)}</span>`}<div class="tx"><b>${esc(x.name)}</b>${x.sub ? `<span>${esc(x.sub)}</span>` : ''}</div></button>`; };
    const block = (h, html, grid) => html ? `<section><h2>${h}</h2><div class="${grid ? 'cards' : 'lines'}">${html}</div></section>` : '';
    const draw = () => {
      const q = pcQ.trim(); rows = []; let html = '';
      b.querySelectorAll('[data-s]').forEach(x => x.setAttribute('aria-pressed', !q && x.dataset.s === pcSys)); cats.hidden = !!q;
      if (q) {
        const pool = CARDS.filter(x => !held || x.sys === held || x.sys === 'both'), all = slips => [search(q, pool, slips), search(q, tools, slips), search(q, lays, slips)]; let [c, t, l] = all(false); if (!c.length && !t.length && !l.length) [c, t, l] = all(true);
        const pcs = block('Pieces', c.map(x => card(x, !held)).join(''), true), tls = block('Tools', t.map(line).join('')), lys = block('Layouts', l.map(line).join(''));
        html = (t[0] && t[0].nameWords.includes(q.toLowerCase()) ? tls + pcs + lys : pcs + tls + lys) || `<p class="note">Nothing for “${esc(q)}”. Try a shape, like curve, or what it does, like cross.</p>`;
      } else {
        const mine = CARDS.filter(c => c.sys === pcSys || c.sys === 'both'); if (swap && (pcCat === 'tools' || pcCat === 'layouts')) pcCat = '';
        cats.innerHTML = CATS.filter(c => !swap || c[3].length).map(c => `<button data-cat="${c[0]}" aria-pressed="${pcCat === c[0]}">${c[2] ? shape(c[2], pcSys === 'rail', 30) : ico('dots', 3)}${c[1]}</button>`).join('');
        html = CATS.map((c, k) => { if (pcCat && pcCat !== c[0]) return ''; if (c[0] === 'tools') return block('Tools', tools.map(line).join('')); if (c[0] === 'layouts') return block('Layouts', lays.map(line).join('')); return block(c[1], mine.filter(x => x.cat === k).map(x => card(x)).join(''), true); }).join('');
      }
      found.innerHTML = html;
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
const verName = e => e.type === 'climb' || e.type === 'tunnel climb' ? (/up$|, up/.test(e.name) ? 'Up' : /down$/.test(e.name) ? 'Down' : /low/.test(e.name) ? 'Low half' : 'High half') : /^Raised/.test(e.name) ? 'Up high' : 'On the floor';
function drawPiece(e, placed, mirrored) {
  const f = e.files || {}, at = !placed && spot(), dl = mirrored && f['3mf_mirror'];
  CARDS ||= cards(CAT); const kin = placed ? null : cardOf(e), swap = swapping && !placed;
  sheet('piece', e.name, `<img class="hero" src="catalog/${e.thumb}" alt="">${kin && kin.vars.length > 1 ? `<div class="tabs">${kin.vars.map((v, i) => `<button data-v="${i}" aria-pressed="${v === e}">${verName(v)}</button>`).join('')}</div>` : ''}${e.note ? `<p class="note">${esc(e.note)}</p>` : ''}<div class="facts"><span>${e.size_mm.join(' × ')} mm</span><span>${e.grams} g</span><span>${dots(e)}</span></div>
    ${e.personal ? '<p class="note">Koaxke’s model is for personal use, so its print files stay on your PC and this picture is a plain stand-in.</p>' : ''}
    ${placed ? '' : `<button class="big" data-a="add">${ico(swap ? 'swap' : 'plus', 2.4)}${swap ? 'Swap it in' : L.pieces.length ? 'Add it' : 'Start with it'}</button>`}
    ${f['3mf'] ? `<button class="big alt" data-a="f">${ico('down')}Print file${mirrored && f['3mf_mirror'] ? ', flipped' : ''}</button>` : ''}${f['3mf_mirror'] ? `<button class="big alt" data-a="m">${ico('flip')}Print file, ${mirrored ? 'not flipped' : 'flipped'}</button>` : ''}`, !!placed, b => {
    const on = (a, fn) => { const x = b.querySelector(`[data-a=${a}]`); if (x) x.onclick = fn; };
    on('f', () => shareFile('catalog/' + (dl || f['3mf']), e.name + (dl ? ' flipped' : ''))); on('m', () => shareFile('catalog/' + (dl ? f['3mf'] : f['3mf_mirror']), e.name + (dl ? '' : ' flipped')));
    on('add', () => addEntry(e, at)); b.querySelectorAll('[data-v]').forEach(x => x.onclick = () => drawPiece(kin.vars[+x.dataset.v]));
  }, placed ? null : drawPieces);
}
function addEntry(e) {
  closeSheet(); pcQ = ''; if (swapping) return swapTo({ id: '', label: e.name, of: x => x === e }); if (e.sys !== 'both' && e.sys !== sys) { sys = e.sys; const p = active && L.port(active.uid, active.port); if (!p || sysOf(p.kind) !== sys) active = pickEnd(sys); }
  const at = spot(), o = L.options(sys, at, x => x === e), ok = o.filter(c => c.ok).sort((a, b) => (a.mirror === !!e.default_mirror ? 0 : 1) - (b.mirror === !!e.default_mirror ? 0 : 1) || (a.port === 'in' ? 0 : 1) - (b.port === 'in' ? 0 : 1)), J = L.graph().joints.length;
  if (!ok.length) { if (at) refresh([]); const t = tileOf(e); return explain(t || { id: '', label: e.name }, at, { why: o.length ? o.map(c => c.why) : ['none'] }); }
  snap(); const pc = put(ok[0], at); sel = null; mode = 'build'; done([pc.uid], J);
}
async function shareFile(url, name) {
  try { const blob = await (await fetch(url)).blob(); await give(new File([blob], name.replace(/[^\w .-]/g, '') + '.3mf', { type: 'model/3mf' })); } catch (e) { if (e.name !== 'AbortError') toast("Couldn't get that file. Are you online?"); }
}
async function give(file) {
  try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: file.name }); return; } } catch (e) { if (e.name === 'AbortError') return; }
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
      <h2>Ready made</h2>${CAT.examples.map(x => `<div class="item"><button class="go" data-ex="${x.id}">${im(x.thumb)}<div class="tx"><b>${esc(x.name)}</b><span>${plural(x.pieces, 'piece')}${x.id === 'over_and_under' ? ', the set you printed' : ''}</span></div></button></div>`).join('')}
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
  const rows = counts(), g = rows.reduce((a, r) => a + r.n * r.e.grams, 0), con = L.graph().joints.filter(([a]) => a.kind === 'hw').length;
  sheet('parts', 'Parts', `<div class="facts"><span>${plural(L.pieces.length, 'piece')}</span><span>${(g / 1000).toFixed(1)} kg</span></div>
    ${rows.map((r, i) => `<div class="item"><img src="catalog/${r.e.thumb}" alt=""><div class="tx"><b>${r.n} × ${esc(r.e.name)}</b><span>${r.mir ? 'Flipped. ' : ''}${r.e.grams} g each</span></div>${r.file ? `<button class="ib soft" data-f="${i}" aria-label="Print file for ${esc(r.e.name)}">${ico('down')}</button>` : ''}</div>`).join('')}
    ${con ? `<p class="note">Plus ${plural(con, 'road connector')}, one for every road joint: Koaxke’s, in your files on the PC.</p>` : ''}
    <button class="big alt" data-a="txt">${ico('share')}Share the list</button><div id="plates"></div>`, false, async b => {
    b.querySelectorAll('[data-f]').forEach(x => x.onclick = () => { const r = rows[+x.dataset.f]; shareFile('catalog/' + r.file, r.e.name + (r.mir ? ' flipped' : '')); });
    b.querySelector('[data-a=txt]').onclick = () => give(new File([`${D.name}\n` + rows.map(r => `${r.n} x ${r.e.name}${r.mir ? ' (flipped)' : ''}`).join('\n') + (con ? `\n${con} x road connector` : '') + `\n${(g / 1000).toFixed(1)} kg\n`], `${D.name.replace(/[^\w -]/g, '')} parts.txt`, { type: 'text/plain' }));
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
    const pts = [], seen = new Map(); let p = { uid, name }, loop = false;
    for (let k = 0; k < 400; k++) {
      const pc = L.get(p.uid), e = L.e(pc), key = p.uid + '.' + p.name; if (seen.has(key)) { loop = seen.get(key) === 0; if (!loop) { pts.splice(0, seen.get(key)); loop = true; } break; } seen.set(key, pts.length);
      const l = (e.lines || []).filter(x => x.a === p.name || x.b === p.name); if (!l.length) break;
      const w = l.find(x => !used.has(p.uid + x.a + x.b)) || l[0]; used.add(p.uid + w.a + w.b);
      const M = L.matrix(pc), q = w.p.map(v => new THREE.Vector3(...v).applyMatrix4(M)); if (w.a !== p.name) q.reverse(); pts.push(...(pts.length ? q.slice(1) : q));
      const far = w.a === p.name ? w.b : w.a; if (!far) break; const nx = L.graph().joined.get(p.uid + '.' + far); if (!nx) break; p = { uid: nx.uid, name: nx.name };
    }
    return { pts, loop };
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
  view.allDown();
  hush(); closeSheet(); runs = routes(); if (!runs.length) return toast('Add a few more pieces first');
  sel = null; mode = 'run'; view.ghosts(null); view.mark(null, null); drawTop(); drawMarks();
  view.startRun(runs, (what, v) => { v.note = what === 'lap' ? 'round' : 'end'; if (mode === 'run') drawRun(); }); view.run.rideN = 0; drawRun(); view.fit(600);
}
function drawRun() {
  const R = view.run; if (!R) return; const say = v => { const n = v.rail ? 'Train' : 'Car'; return v.loop ? `${n}: ${v.laps ? plural(v.laps, 'lap') : 'off it goes'}` : v.note === 'end' ? `${n}: end of the line, coming back` : `${n}: this track isn't a loop yet`; };
  const blocked = issues.filter(i => i.type === 'low' || i.type === 'hit').length;
  const hd = `<div class="hd"><div class="nm"><b>${R.v.map(say).join('. ')}</b><span>${blocked ? `${plural(blocked, 'spot')} would stop them for real: see what to fix` : R.v.map(v => `${(v.len / 1000).toFixed(1)} m${v.loop ? ' a lap' : ''}`).join(', ')}</span></div></div>`, acts = `<div class="acts"><button class="act" data-do="pause">${ico(R.paused ? 'play' : 'pause')}${R.paused ? 'Go' : 'Pause'}</button><button class="act" data-do="fast">${ico('fast')}${R.speed === 1 ? 'Normal' : R.speed === 2 ? 'Fast' : 'Slow'}</button><button class="act" data-do="ride">${ico('seat')}${R.ride ? (R.v.length > 1 && R.rideN === 0 ? 'Ride train' : 'Look on') : 'Ride along'}</button><button class="act" data-do="stop">${ico('x')}Stop</button></div>`, d = $('#dock');
  if (d.dataset.acts === acts && d.querySelector('.run')) d.querySelector('.run').innerHTML = hd; else { d.innerHTML = `<div class="run">${hd}</div>${acts}`; d.dataset.acts = acts; }      // the buttons stay put while the words change
  sizeDock();
}
function ride() { const R = view.run; if (!R.ride) { R.ride = true; R.rideN = 0; view.controls.enabled = false; } else if (R.rideN + 1 < R.v.length) R.rideN++; else { R.ride = false; view.controls.enabled = true; view.fit(600); } drawRun(); }
function stopRun(fit) { if (!view || mode !== 'run') return; view.controls.enabled = true; view.stopRun(); mode = 'build'; refresh([]); if (fit) view.fit(500, !view.run); }

// ------------------------------------------------------------------ start screen
function drawStart() {
  const s = $('#start'), p = (id, i, t, d, rail) => `<button class="pickb" data-start="${id}"><div class="sw">${shape(i, rail, 46)}</div><div><b>${t}</b><span>${d}</span></div></button>`;
  s.innerHTML = `<div class="in"><h1>Start with</h1>${p('station', 'station', 'Junction Hall', 'Road and rail through one hall')}${p('central', 'central', 'Central Station', 'Clock tower, road and rail under canopies')}${p('road', 'straight', 'Road', 'For Hot Wheels')}${p('rail', 'straight', 'Rail', 'For Brio and Thomas', true)}${p('loops', 'loops', 'A road loop and a rail loop', 'They cross on the level. Change them how you like')}<h2>Or open one</h2><div class="exs">${CAT.examples.map(x => `<button data-ex="${x.id}"><img src="${x.thumb || ''}" alt="">${esc(x.name)}</button>`).join('')}</div></div>`;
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
function tapped(x, y) { if (mode === 'run') return; const u = view.pick(x, y); if (u && swapping && u === sel) return; if (u || sel) select(u === sel ? null : u); }
$('#b-spin').onclick = () => { view.controls.turn(90); }; pinPage();
addEventListener('keydown', e => {
  if (e.target.matches('input')) return; const z = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z'; if (z) { e.preventDefault(); return e.shiftKey ? doRedo() : doUndo(); }
  if (e.key === 'Escape') { if ($('#sheets').firstElementChild) closeSheet(); else if (mode === 'run') stopRun(true); else select(null); }
  if ((e.key === 'Delete' || e.key === 'Backspace') && (sel || last) && mode !== 'run') remove(sel || last);
});
addEventListener('resize', () => { sizeDock(); });

(async function () {
  const insets = () => ({ top: 60, bottom: $('#dock').hidden ? 0 : $('#dock').offsetHeight + (fin ? 58 : 0) });
  try {
    CAT = new Catalogue(await (await fetch('catalog/catalog.json?t=' + Date.now())).json());
    L = new Layout(CAT); view = new View($('#c'), insets); view.onFrame = () => marks.length && placeMarks(); view.onTap = tapped;
    if (!view.renderer) toast("3D isn't available in this browser");
    const h = location.hash.match(/#d=([\w-]+)/), cur = store.get(LS.current, null), all = store.get(LS.designs, []); let ok = false;
    if (h) try { open(await fromLink(h[1]), 'Opened from a link'); own(); save(true); drawTop(); history.replaceState(null, '', location.pathname); ok = true; } catch (e) { toast("That link didn't open"); }
    if (!ok && cur) {
      const d = cur.id && all.find(x => x.id === cur.id), ex = CAT.examples.find(x => x.id === (cur.ex || (!cur.id && !cur.dirty && cur.source)));
      if (d) { open({ ...d.data, id: d.id, name: d.name }); ok = true; } else if (ex) { await openExample(ex); ok = true; }
      else if (cur.pieces?.length) { open({ name: cur.name, source: null, pieces: cur.pieces }); own(); save(true); ok = true; }      // a draft from the first version of this app
      else if (cur.none) { open({ pieces: [], name: 'My layout' }); ok = true; }
    }
    if (!ok) await openExample(CAT.examples[0]);
    fetch('catalog/' + CAT.json.shapes).then(r => r.json()).then(j => { CAT.setShapes(j); L.touch(); refresh([]); });
  } catch (e) { console.error(e); toast("Couldn't load. Check your connection and try again."); }
  finally { $('#loader').classList.add('done'); }
  if (matchMedia('(pointer: coarse)').matches && L?.pieces.length && !$('#toast').classList.contains('on') && !store.get('tracklab.hands.v1', 0)) { store.set('tracklab.hands.v1', 1); toast('One finger slides. Two zoom, twist and tilt.', null, 6000); }
})();
// for automated checks
window.__tl = { THREE, get L() { return L; }, get D() { return D; }, get active() { return active; }, get last() { return last; }, get sel() { return sel; }, get mode() { return mode; }, get issues() { return issues; }, get fin() { return fin; }, get sys() { return sys; }, get view() { return view; }, get CAT() { return CAT; }, toYAML, open, openExample, tap, finishLoop, select, fromLink, routes };
