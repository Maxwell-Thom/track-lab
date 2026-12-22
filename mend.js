// Mending track. A search that finds a way from one open end to another round whatever stands between them, over it or
// under it; and what follows from it: carrying a change through a loop, going round a collision, closing up after a
// lot of pieces are taken out. No screen code here. Nothing below changes a layout: each answer is a new list of pieces.
import * as THREE from 'three';
import { Layout, PLAY, PARTNER, mate, frame, localPorts, xport, portErr, fits, rowMajor, fromRows, kindOf } from '#model';

const sysOf = kind => kind === 'brio' ? 'rail' : 'road', opp = g => g === 'male' ? 'female' : g === 'female' ? 'male' : null, D45 = Math.PI / 4;
const Z = new THREE.Vector3(0, 0, 1), FLAT = { straight: 1, curve: 1, sbend: 1 };
const COST = { straight: 1, curve: 1.05, sbend: 1.6, climb: 1.5, bridge: 1.5, adapter: 1.9 };

// every way a piece can go in at an end: how far on it takes you, how it turns, climbs or changes the peg
function kit(cat, sys) {
  cat.kits ||= {}; if (cat.kits[sys]) return cat.kits[sys];
  const at0 = { pos: new THREE.Vector3(), dir: new THREE.Vector3(1, 0, 0), up: Z.clone() }, kind = kindOf(sys), deck = sys === 'rail' ? 12 : 4.8, out = [], slopes = [], seen = new Set();
  const lay = (e, mirror, p, at) => { const M = mate(at).multiply(frame(p).invert()); if (M.elements[10] < .99995) return null; const P = localPorts(e, mirror), q = P.find(x => x.name === PARTNER[p.name]); return q && q.kind === kind ? { M, q: xport(q, M) } : null; };
  const keep = (parts, q, foot, type, len) => {
    const h = Math.round(Math.atan2(q.dir.y, q.dir.x) / D45), m = { parts, x: q.pos.x, y: q.pos.y, z: q.pos.z, h, foot, type, len, gin: parts[0].gin, gout: parts[parts.length - 1].gout, size: parts[0].e.size };
    const k = [Math.round(m.x), Math.round(m.y), Math.round(m.z), h, Math.round(foot), type, m.gin, m.gout].join(); if (seen.has(k)) return; seen.add(k);
    m.cost = parts.reduce((a, p) => a + COST[p.e.type], 0) + len / 1500 + (foot < -20 && type !== 'climb' ? .15 : 0) + (type === 'curve' && m.size === 'S' ? .12 : 0) + (/45/.test(m.size) ? .3 : 0) + (/Brio/.test(m.size) ? .5 : 0); out.push(m);
  };
  for (const e of cat.pieces) {
    if (e.hidden || e.personal || e.sys !== sys || e.P.length !== 2 || !(COST[e.type])) continue;
    for (const mirror of e.mirror && !e.sym ? [!!e.default_mirror, !e.default_mirror] : [false]) for (const p of localPorts(e, mirror)) {
      const len = e.lines?.[0]?.length || Math.hypot(e.P[0].pos.x - e.P[1].pos.x, e.P[0].pos.y - e.P[1].pos.y), part = q => ({ e, mirror, port: p.name, exit: PARTNER[p.name], gin: p.gender, gout: q.gender });
      if (Math.abs(p.dir.z) > .01) { slopes.push({ e, mirror, p, part, len: typeof len === 'number' ? len : 216 }); continue; }
      const r = lay(e, mirror, p, at0); if (!r) continue; const n = Math.hypot(r.q.pos.x, r.q.pos.y) * (Math.abs(r.q.dir.x) < .1 ? 1.11 : 1);
      if (Math.abs(r.q.dir.z) < .01) keep([{ ...part(r.q), M: r.M }], r.q, r.M.elements[14] + e.stands, e.type, n); else slopes.push({ first: { ...part(r.q), M: r.M }, q: r.q, foot: r.M.elements[14] + e.stands, n });
    }
  }
  for (const a of slopes) if (a.first) for (const b of slopes) if (!b.first) {              // a road goes up in two halves
    if (Math.abs(b.p.dir.z + a.q.dir.z) > .002) continue; const r = lay(b.e, b.mirror, b.p, a.q); if (!r || Math.abs(r.q.dir.z) > .01 || Math.abs(r.q.pos.z) < 60 || Math.abs(r.M.elements[14] + b.e.stands - a.foot) > 1) continue;
    keep([a.first, { ...b.part(r.q), M: r.M }], r.q, a.foot, 'climb', a.n + 216);
  }
  out.deck = deck; return cat.kits[sys] = out;
}

class Heap { constructor() { this.a = []; } get size() { return this.a.length; }
  push(n) { const a = this.a; let i = a.push(n) - 1; while (i) { const p = (i - 1) >> 1; if (a[p].f <= n.f) break; a[i] = a[p]; i = p; } a[i] = n; }
  pop() { const a = this.a, r = a[0], n = a.pop(); if (a.length) { let i = 0; for (; ;) { let c = 2 * i + 1; if (c >= a.length) break; if (c + 1 < a.length && a[c + 1].f < a[c].f) c++; if (a[c].f >= n.f) break; a[i] = a[c]; i = c; } a[i] = n; } return r; } }

// A* over whole pieces. step(ms) works for a while and says whether it is done; out holds the ways found, cheapest first.
class Route {
  constructor(lay, from, to, { n = 1, max = 14, nodes = 60000, avoid = null, wide = false } = {}) {
    Object.assign(this, { lay, n, max, nodes, avoid: [].concat(avoid || []), out: [], done: true, tried: 0 }); const A = this.A = from.pos ? from : lay.port(from.uid, from.port), B = this.B = to.pos ? to : lay.port(to.uid, to.port);
    if (!A || !B || A.kind !== B.kind || Math.abs(A.dir.z) > .01 || Math.abs(B.dir.z) > .01) return;
    this.fl = lay.floor(); this.a0 = Math.atan2(A.dir.y, A.dir.x); const c = this.c = Math.cos(this.a0), s = this.s = Math.sin(this.a0), dx = B.pos.x - A.pos.x, dy = B.pos.y - A.pos.y, h = (Math.atan2(-B.dir.y, -B.dir.x) - this.a0) / D45;
    if (Math.abs(h - Math.round(h)) > .03) return; this.g = { x: dx * c + dy * s, y: -dx * s + dy * c, z: B.pos.z - A.pos.z, h: ((Math.round(h) % 8) + 8) % 8 };
    const sys = sysOf(A.kind), grid = sys === 'rail' ? 18 : 36, off = v => Math.abs(v - Math.round(v / grid) * grid), K = kit(lay.cat, sys);
    this.diag = this.g.h % 2 === 1 || off(this.g.x) > PLAY - .3 || off(this.g.y) > PLAY - .3; this.K = K.filter(m => this.diag || wide || m.h % 2 === 0); this.top = K.reduce((a, m) => Math.max(a, Math.hypot(m.x, m.y) / m.cost), 1);
    this.world = lay.pieces.map(pc => ({ pc, box: lay.boxOf(pc) })); this.near = (p, q) => (this.world.find(w => w.pc.uid === p.uid) ? [p] : []);
    this.heap = new Heap(); this.seen = new Map(); this.done = false; this.lim = Math.hypot(this.g.x, this.g.y) / this.top + 9;
    this.heap.push({ x: 0, y: 0, z: 0, h: 0, sex: A.gender, cost: 0, f: 0, up: null, m: null, k: 0 });
  }
  guess(n) { const g = this.g, d = Math.hypot(g.x - n.x, g.y - n.y), t = Math.abs(((g.h - n.h + 12) % 8) - 4), away = (Math.cos(n.h * D45) * (g.x - n.x) + Math.sin(n.h * D45) * (g.y - n.y)); return Math.max(d / this.top, Math.ceil(t / 2) * 1.15 + (d > 1 && !t && away < -1 ? 2.2 : 0)) + (Math.abs(g.z - n.z) > 1 ? 1.6 : 0); }
  place(n, part) { const M = new THREE.Matrix4().makeRotationZ(this.a0 + n.h * D45).setPosition(this.A.pos.x + n.x * this.c - n.y * this.s, this.A.pos.y + n.x * this.s + n.y * this.c, this.A.pos.z + n.z); return M.multiply(part.M); }
  world_(n) { const a = this.a0 + n.h * D45; return { kind: this.A.kind, gender: n.sex, uid: 'new', pos: new THREE.Vector3(this.A.pos.x + n.x * this.c - n.y * this.s, this.A.pos.y + n.x * this.s + n.y * this.c, this.A.pos.z + n.z), dir: new THREE.Vector3(Math.cos(a), Math.sin(a), 0), up: Z }; }
  hits(P, Q, skip) { const L = this.lay; let o; return (o = L.overlap(P, Q, 'solid', skip)) && o.n >= 4 || (o = L.overlap(P, Q, 'air', skip)) && o.n >= 3 || (o = L.overlap(Q, P, 'air', skip)) && o.n >= 3; }
  free(n) {                                       // is there room for the piece that brought us here?
    if (!this.lay.cat.shape) return true; const last = Math.hypot(this.g.x - n.x, this.g.y - n.y) < PLAY && n.h === this.g.h; n.pcs = n.m.parts.map(p => { const M = this.place(n.up, p); return { ref: { piece: p.e.id }, mirror: p.mirror, matrix: rowMajor(M), e: p.e }; });
    for (let i = 0; i < n.pcs.length; i++) {
      const P = n.pcs[i], box = P.box = this.lay.boxOf(P, P.e).expandByScalar(1), tall = box.clone(); tall.max.z += 70; const ends = []; if (n.up.m === null && i === 0) ends.push(this.A); if (last && i === n.pcs.length - 1) ends.push(this.B);
      for (const w of this.world) { const b = w.box; if (box.max.x < b.min.x || box.min.x > b.max.x || box.max.y < b.min.y || box.min.y > b.max.y || tall.max.z < b.min.z || box.min.z > b.max.z + 70) continue; if (this.hits(P, w.pc, ends.filter(p => p.uid === w.pc.uid))) return false; }
      for (let u = n.up, d = 0; u && u.m; u = u.up, d++) for (const Q of u.pcs) { if (d === 0) { const j = this.world_(n.up); if (i === 0 && Q === u.pcs[u.pcs.length - 1]) continue; } const b = Q.box; if (box.max.x < b.min.x || box.min.x > b.max.x || box.max.y < b.min.y || box.min.y > b.max.y) continue; if (this.hits(P, Q, [])) return false; }
    }
    return true;
  }
  step(ms = 1e9) {
    if (this.done) return true; const t0 = Date.now(), g = this.g;
    while (this.heap.size) {
      if (this.tried++ > this.nodes) break; if ((this.tried & 7) === 0 && Date.now() - t0 > ms) return false; const n = this.heap.pop(); if (this.out.length && n.f > this.out[0].cost * 1.7 + 2.5 || n.f > this.lim + 4) break;
      const key = `${Math.round(n.x / 5)},${Math.round(n.y / 5)},${Math.round(n.z / 20)},${n.h},${n.sex}`, was = this.seen.get(key) || 0; if (was >= (this.n > 1 ? 2 : 1)) continue; if (n.m && !this.free(n)) continue; this.seen.set(key, was + 1);
      if (Math.hypot(g.x - n.x, g.y - n.y) < PLAY - .3 && Math.abs(g.z - n.z) < 1 && n.h === g.h && (this.A.kind !== 'brio' || !n.sex || !this.B.gender || n.sex !== this.B.gender) && (n.m || !this.avoid.length)) {
        const L = []; for (let u = n; u.m; u = u.up) L.unshift(...u.m.parts.map((p, i) => ({ e: p.e, port: p.port, exit: p.exit, mirror: p.mirror, M: this.place(u.up, p) }))); const sig = sign(L); this.seen.delete(key);
        if (!this.avoid.includes(sig) && !this.out.some(o => o.sig === sig)) { this.out.push({ list: L, cost: n.cost, sig }); if (this.out.length >= this.n) break; } continue;
      }
      if (n.k >= this.max) continue; const lv = this.A.pos.z + n.z - this.fl;
      for (const m of this.K) {
        if (Math.abs(lv + m.foot) > 1.5 || (n.sex && m.gin && n.sex === m.gin) || (m.type === 'straight' && n.m && n.m.type === 'straight' && m.len > n.m.len + 1)) continue; const a = n.h * D45, c = Math.cos(a), s = Math.sin(a), k = n.k + m.parts.length; if (k > this.max) continue;
        const q = { x: n.x + m.x * c - m.y * s, y: n.y + m.x * s + m.y * c, z: n.z + m.z, h: ((n.h + m.h) % 8 + 8) % 8, sex: m.gout, cost: n.cost + m.cost, up: n, m, k }; q.f = q.cost + this.guess(q) * 1.1; if (q.f < this.lim + 6) this.heap.push(q);
      }
    }
    this.out.sort((a, b) => a.cost - b.cost); return this.done = true;
  }
}
// the shape of a way, for telling two of them apart: 216 + 108 is the same way as 108 + 216
export const sign = list => { const o = []; let L = 0; const flush = () => { if (L) o.push(L); L = 0; }; for (const c of list) if (c.e.type === 'straight') L += +c.e.size; else { flush(); o.push(c.e.id + (c.mirror ? '~' : '') + c.port); } flush(); return o.join('|'); };

const plain = (L, x) => !x.stop && !x.e.mech && !x.e.hidden && (FLAT[x.e.type] || x.e.type === 'climb' || x.e.type === 'bridge') && x.e.P.length === 2;
const PROTO = {
  routing(from, to, o) { return new Route(this, from, to, o); },
  // up to n different ways from one open end to another
  ways(from, to, o = {}) { const r = new Route(this, from, to, o); r.step(o.ms || 600); return r.out; },
  // the list as a new layout: `drop` taken out, `list` put in from `from`
  with(drop, list, from) {
    const gone = new Set(drop), t = new Layout(this.cat, this.pieces.filter(p => !gone.has(p.uid)).map(p => ({ ...p, matrix: p.matrix.map(r => [...r]) }))), fresh = [];
    for (const c of list) fresh.push(t.add(c).uid); return { lay: t, fresh, drop: [...gone] };
  },
  faults() { return this.issues(null).filter(i => i.type !== 'high').length; },
  // Join two loose ends. If nothing fits between them, take up to `give` plain pieces back from either side and try from there.
  mend(from, to, { give = 4, ms = 1500, max = 12, skip = null } = {}) {
    const t0 = Date.now(), A = this.port(from.uid, from.port), B = this.port(to.uid, to.port); if (!A || !B || A.kind !== B.kind) return null;
    const back = p => { const pc = this.get(p.uid), R = this.ring(p.uid, p.name); if (!R.list.length) return []; let l = R.list; const i = l.findIndex(x => x.pc === pc); if (i < 0) return []; const x = l[i]; l = x.b === p.name ? l.slice(0, i + 1).reverse() : l.slice(i).map(x => ({ ...x, a: x.b, b: x.a })); return l; };       // each: { pc, a: the end further in, b: the end towards the gap }
    const la = back(A), lb = back(B), base = this.faults(); let best = null;
    for (let k = 0; k <= give; k++) { for (let i = 0; i <= k; i++) {
      const j = k - i; if (i >= Math.max(1, la.length) && i || j >= Math.max(1, lb.length) && j) continue; const ca = la.slice(0, i), cb = lb.slice(0, j); if (![...ca, ...cb].every(x => plain(this, x))) continue;
      if (Date.now() - t0 > ms) return best; const drop = [...new Set([...ca, ...cb].map(x => x.pc.uid))], t = drop.length ? new Layout(this.cat, this.pieces.filter(p => !drop.includes(p.uid))) : this;
      const a = i ? this.port(la[i].pc.uid, la[i].b) : A, b = j ? this.port(lb[j].pc.uid, lb[j].b) : B; if (Math.abs(a.dir.z) > .01 || Math.abs(b.dir.z) > .01) continue;
      const w = t.ways(a, b, { ms: k ? 160 : 420, max, nodes: k ? 1500 : 6000 })[0]; if (!w || skip && w.sig === skip) continue; const c = w.cost + drop.length * 1.1; if (best && best.c <= c) continue; const r = this.with(drop, w.list); if (r.lay.faults() > base) continue; best = { ...r, c, list: w.list };
    } if (best) return best; }
    return best;
  },
  // Change one piece inside a loop and carry the change round: what follows moves along, and as few plain pieces as possible
  // further on are swapped so that the ends meet again. c: the option to put in (null: take the piece out).
  adapt(uid, c, { ms = 1600 } = {}) {
    const t0 = Date.now(), pc = this.get(uid), anc = this.anchorOf(pc), R = this.ring(uid, anc); if (!R.loop || !pc) return null; const base = this.faults(); let l = R.list; const i0 = l.findIndex(x => x.pc === pc); l = [...l.slice(i0), ...l.slice(0, i0)]; if (l[0].b === anc) l = [l[0], ...l.slice(1).reverse()].map(x => ({ ...x, a: x.b, b: x.a }));
    const n = l.length, old = this.port(uid, l[0].b), hold = this.port(l[n - 1].pc.uid, l[n - 1].b), me = c ? { ...pc, ref: { piece: c.e.id, gen: c.e.gen, params: c.e.params }, mirror: c.mirror, matrix: rowMajor(c.M), anchor: c.port } : null;
    const T0 = new Layout(this.cat, me ? [me] : []), end = me ? T0.port(uid, c.exit) : hold; if (!end) return null; const D = frame(end).multiply((me ? frame(old) : mate({ ...old, dir: old.dir.clone().negate() })).invert()); if (D.elements[10] < .99995) return null;
    if (!me) { const far = this.port(l[1].pc.uid, l[1].a); D.copy(mate(hold)).multiply(frame(far).invert()); }
    const flat = Math.abs(D.elements[14] + 0) < 1e9 && Math.hypot(D.elements[8], D.elements[9]) < 1e-3; if (!flat) return null;
    // a station or crossing can move along too, if what hangs on its other line hangs on nothing else: that comes with it
    const ringOf = new Set(l.map(x => x.pc.uid)), kin = l.map((x, i) => { if (!x.stop || !i) return []; const seen = new Set([x.pc.uid]), st = this.neighbours(x.pc.uid).filter(q => q.mine.name !== x.a && q.mine.name !== x.b).map(q => q.other.uid); while (st.length) { const u = st.pop(); if (ringOf.has(u)) return null; if (seen.has(u)) continue; seen.add(u); for (const q of this.neighbours(u)) if (!seen.has(q.other.uid)) st.push(q.other.uid); } seen.delete(x.pc.uid); return l.some((y, j) => j !== i && y.pc === x.pc) ? null : [...seen]; });
    const build = (carry, drop, list, more) => { const M = new Map(carry.map(([u, m]) => [u, m])), gone = new Set(drop), P = []; for (const p of this.pieces) { if (gone.has(p.uid) || p === pc && !me) continue; const q = p === pc ? { ...me } : { ...p, matrix: p.matrix.map(r => [...r]) }, m = M.get(p.uid); if (m) q.matrix = rowMajor(m.clone().multiply(fromRows(q.matrix))); P.push(q); } const t = new Layout(this.cat, P), fresh = []; for (const o of list) fresh.push(t.add(o).uid); return { lay: t, fresh, drop: [...gone] }; };
    const good = r => r.lay.ring(me ? uid : l[1].pc.uid, me ? c.port : l[1].a).loop && r.lay.faults() <= base;
    // 1. no turn in the change: make straights elsewhere longer or shorter by the same amount
    const turnless = Math.abs(D.elements[0] - 1) < 1e-3; let best = null;
    const at = i => this.port(l[i].pc.uid, l[i].a), rail = l[0].e.sys === 'rail' || at(1 % n)?.kind === 'brio', can = L => L === 0 || (L >= 72 && L % 36 === 0) || (rail && (L === 54 || (L >= 126 && L % 18 === 0)));
    if (turnless) {
      const t = { x: D.elements[12], y: D.elements[13] }, slots = [];                                     // a slot: a stretch of straights, or a joint where one could go in
      for (let i = 1; i <= n; i++) {
        const x = l[i % n], p = i < n ? at(i) : (me ? xport({ ...localPorts(me ? c.e : pc, false)[0] }, new THREE.Matrix4()) : null), d0 = (i < n ? p.dir.clone().negate() : hold.dir.clone()); if (Math.abs(d0.z) > .01) continue; const d = { x: Math.round(d0.x * 1e4) / 1e4, y: Math.round(d0.y * 1e4) / 1e4 };
        let L = 0, k = i; while (k < n && l[k].e.type === 'straight' && !l[k].e.hidden && plain(this, l[k])) { L += Math.round(this.port(l[k].pc.uid, l[k].b).pos.distanceTo(at(k).pos)); k++; } slots.push({ i, k, d, L }); if (k > i) i = k - 1 + (k >= n ? 1 : 0);
      }
      const fit = (s, dl) => { const L = s.L + dl; return Math.abs(dl) > 1 && L >= 0 && can(Math.round(L)) && Math.abs(L - Math.round(L)) < 1.2 ? Math.round(L) : null; }, plans = [], along = (d, v) => v.x * d.x + v.y * d.y, off = (d, v) => Math.abs(v.x * d.y - v.y * d.x), need = { x: -t.x, y: -t.y };
      for (const s of slots) { const a = along(s.d, need); if (off(s.d, need) < 1 && fit(s, a) !== null) plans.push([[s, fit(s, a)]]); }
      for (let p = 0; p < slots.length; p++) for (let q = p + 1; q < slots.length; q++) {
        const u = slots[p], v = slots[q], det = u.d.x * v.d.y - u.d.y * v.d.x; if (Math.abs(det) > .3) { const a = (need.x * v.d.y - need.y * v.d.x) / det, b = (u.d.x * need.y - u.d.y * need.x) / det; if (fit(u, a) !== null && fit(v, b) !== null) plans.push([[u, fit(u, a)], [v, fit(v, b)]]); }
        else if (off(u.d, need) < 1) for (const e of [36, 72, 108, 144, -36, -72, -108, -144]) { const a = along(u.d, need) - e, b = e * (u.d.x * v.d.x + u.d.y * v.d.y); if (fit(u, a) !== null && fit(v, b) !== null) plans.push([[u, fit(u, a)], [v, fit(v, b)]]); }
      }
      const cut = L => { const o = []; let r = L; if (rail && r % 36) { o.push(54); r -= 54; } while (r >= 288 || r === 216) { o.push(216); r -= 216; } if (r === 252) { o.push(144, 108); r = 0; } if (r === 180) { o.push(108, 72); r = 0; } if (r) o.push(r); return o; };
      const mine = hold.dir, price = P => P.reduce((a, [s, L]) => a + Math.max(cut(L).length, s.k - s.i) + (s.L ? 0 : .6) + (s.d.x * mine.x + s.d.y * mine.y > .5 ? 4 : 0), 0)       // the far side of the loop gives way: filling the same stretch up again would undo the change
        + P.reduce((a, [s]) => a + s.i, 0) * .01; plans.sort((a, b) => price(a) - price(b));
      for (const P of plans.slice(0, 60)) {
        if (Date.now() - t0 > ms * .6) break; const by = new Map(P.map(([s, L]) => [s.i, [s, L]])), carry = [], drop = [], list = []; let sh = { x: t.x, y: t.y }, ok = true, sex = null, k = 1;
        while (k <= n && ok) {
          const e = by.get(k);
          if (e) { const [s, L] = e, port = k < n ? at(k) : null, p0 = k < n ? port.pos : hold.pos, gate = { kind: hold.kind, gender: k < n ? opp(port.gender) : hold.gender, pos: new THREE.Vector3(p0.x + sh.x, p0.y + sh.y, p0.z), dir: new THREE.Vector3(s.d.x, s.d.y, 0), up: Z }; let g = gate;
            for (const z of cut(L)) { const o = this.optionAt(g, x => x.type === 'straight' && x.size === String(z)); if (!o) { ok = false; break; } list.push(o); g = { ...xport(localPorts(o.e, o.mirror).find(q => q.name === o.exit), o.M) }; }
            for (let q = s.i; q < s.k; q++) drop.push(l[q].pc.uid); sh = { x: sh.x + s.d.x * (L - s.L), y: sh.y + s.d.y * (L - s.L) }; by.delete(k); if (s.k > k) { k = s.k; continue; } }
          if (k < n && Math.hypot(sh.x, sh.y) > .5) { if (!kin[k]) { ok = false; break; } const by = new THREE.Matrix4().makeTranslation(sh.x, sh.y, 0); for (const u of [l[k].pc.uid, ...kin[k]]) carry.push([u, by]); } k++;
        }
        if (!ok || Math.hypot(sh.x, sh.y) > PLAY - .3) continue; const r = build(carry, drop, list); if (good(r)) { best = { ...r, moved: carry.length }; break; }
      }
      if (best) return best;
    }
    // 2. carry some of what follows along, take a few plain pieces out, and find a way across what is left
    const tryAt = (k, m, o) => {
      let ok = true; for (let i = 1; i <= m; i++) if (!kin[i]) ok = false; for (let i = m + 1; i <= m + k; i++) if (!plain(this, l[i])) ok = false; if (!ok || !me && m === 0 && k === 0) return null;
      const carry = l.slice(1, m + 1).flatMap((x, i) => [x.pc.uid, ...kin[i + 1]].map(u => [u, D])), drop = l.slice(m + 1, m + k + 1).map(x => x.pc.uid), b = build(carry, drop, []), A = m ? b.lay.port(l[m].pc.uid, l[m].b) : me ? b.lay.port(uid, c.exit) : b.lay.port(l[n - 1].pc.uid, l[n - 1].b), z = m + k + 1, B = z < n ? b.lay.port(l[z].pc.uid, l[z].a) : me ? b.lay.port(uid, c.port) : null; if (!A || !B || Math.abs(A.dir.z) > .01 || Math.abs(B.dir.z) > .01) return null;
      const w = b.lay.ways(A, B, { ...o, max: k + 5 })[0]; if (!w) return null; const r = build(carry, drop, w.list); return good(r) ? { ...r, moved: m, c: w.cost + drop.length * 1.2 + m * .05 } : null;
    };
    for (let k = 0; k <= Math.min(5, n - 1); k++) {
      for (let m = 0; m + k <= n - 1; m++) { if (Date.now() - t0 > ms * .75) break; const r = tryAt(k, m, { ms: 40, nodes: 260 }); if (r && (!best || r.c < best.c)) best = r; }
      if (best) return best; for (const m of [0, n - 1 - k]) { if (Date.now() - t0 > ms) return null; const r = tryAt(k, m, { ms: 260, nodes: 3000 }); if (r && (!best || r.c < best.c)) best = r; } if (best) return best;
    }
    return best;
  },
  // Put a row of pieces that end at another height (a cliff climb, a sloping tunnel) into a finished loop: some plain track
  // comes out, they go in, and the way back down and round is found from there. seq: catalogue entries in driving order from the floor.
  climbIn(seq, uid, { ms = 3000 } = {}) {
    const t0 = Date.now(), R = this.ring(uid), n = R.list.length; if (!R.loop || n < 3) return null; const base = this.faults(), at = i => R.list[((i % n) + n) % n], fl = this.floor(); let best = null;
    for (const way of [1, -1]) for (let k = 1; k <= Math.min(n - 2, 7); k++) for (let s = 0; s < n; s++) {
      if (Date.now() - t0 > ms * (best ? .6 : 1)) return best; const cut = []; for (let i = 0; i < k; i++) cut.push(at(s + i)); if (!cut.every(x => plain(this, x) && Math.abs(this.foot(x.pc) - fl) < 1.5)) continue; const p = at(s - 1), q = at(s + k); let A = this.port(p.pc.uid, p.b), B = this.port(q.pc.uid, q.a); if (way < 0) [A, B] = [B, A]; if (Math.abs(A.dir.z) > .01 || Math.abs(B.dir.z) > .01 || Math.abs(this.level(A)) > 6) continue;
      const drop = cut.map(x => x.pc.uid);
      for (const hand of [false, true]) {
        const t = new Layout(this.cat, this.pieces.filter(p => !drop.includes(p.uid))), list = []; let g = A; for (const e of seq) { const o = t.options(sysOf(A.kind), g, x => x === e).filter(o => o.ok), c = o.find(o => o.mirror === hand) || (hand ? null : o[0]); if (!c) { g = null; break; } const pc = t.add(c); list.push(c); g = t.port(pc.uid, c.exit); } if (!g || t.level(g) < 6) continue; if (t.faults() > base) continue;
        const w = t.ways(g, B, { ms: 140, nodes: 5000, max: 11 })[0]; if (!w) continue; const c = w.cost + k * 1.05; if (best && best.c <= c) continue; const r = this.with(drop, [...list, ...w.list]); if (r.lay.faults() <= base && r.lay.graph().open.length <= this.graph().open.length) best = { ...r, c, k: r.fresh[0] };
      }
      if (best && best.c < k * 1.05 + 9) return best;
    }
    return best;
  },
  optionAt(at, only) { const e = this.cat.pieces.filter(x => !x.hidden && only(x) && x.sys === sysOf(at.kind)), fl = this.floor(); for (const x of e) for (const p of localPorts(x, false)) { if (p.kind !== at.kind || !fits(p, at)) continue; const M = mate(at).multiply(frame(p).invert()); if (M.elements[10] < .99995 || Math.abs(M.elements[14] + x.stands - fl) > 1.5) continue; return { e: x, port: p.name, exit: PARTNER[p.name], mirror: false, M }; } return null; },
  // Lay the stretch with these pieces in it some other way. uids: they have to go; grow: how many plain neighbours may go with them.
  redo(uids, { grow = 6, ms = 1800, same = true, avoid = [] } = {}) {
    const t0 = Date.now(), R = this.ring(uids[0]), n = R.list.length; if (n < 3) return null; const base = this.faults(), idx = R.list.map((x, i) => uids.includes(x.pc.uid) ? i : -1).filter(i => i >= 0); if (!idx.length) return null;
    let lo = idx[0], hi = idx[idx.length - 1]; if (R.loop && hi - lo > n / 2) { let gap = 0; idx.forEach((v, i) => { const w = idx[(i + 1) % idx.length] + (i + 1 === idx.length ? n : 0); if (w - v > gap) { gap = w - v; lo = w % n; hi = lo + n - gap; } }); }
    const at = i => R.list[((i % n) + n) % n], list = (a, b) => { const o = []; for (let i = a; i <= b; i++) o.push(at(i)); return o; }, was = l => sign(l.map(x => ({ e: x.e, mirror: x.pc.mirror, port: x.a })));
    for (let g = 0; g <= grow; g++) for (let a = 0; a <= g; a++) {
      const i = lo - a, j = hi + g - a; if (Date.now() - t0 > ms) return null; if (j - i + 1 > n - 1 || (!R.loop && (i < 1 || j > n - 2))) continue; const cut = list(i, j); if (!cut.every(x => plain(this, x) || uids.includes(x.pc.uid) && !x.stop)) continue;
      const A = this.port(at(i - 1).pc.uid, at(i - 1).b), B = this.port(at(j + 1).pc.uid, at(j + 1).a); if (!A || !B || Math.abs(A.dir.z) > .01 || Math.abs(B.dir.z) > .01) continue; const drop = cut.map(x => x.pc.uid), t = new Layout(this.cat, this.pieces.filter(p => !drop.includes(p.uid)));
      const w = t.ways(A, B, { ms: 300, nodes: 2500, max: Math.max(6, cut.length + 5), avoid: same ? [was(cut), ...avoid] : null, wide: g > 2 }); for (const q of w) { const r = this.with(drop, q.list), f = r.lay.faults(); if (same ? f <= base : f < base) return { ...r, sig: q.sig }; }
    }
    return null;
  },
  // Like run(), but straight on through stations, crossings and forks too (marked stop: they can be passed, not moved or taken out)
  ring(uid, by) {
    const to = new Map(); for (const [a, b] of this.graph().joints) { to.set(a.uid + '.' + a.name, b); to.set(b.uid + '.' + b.name, a); } const first = this.get(uid); if (!first) return { list: [], loop: false };
    const P = this.e(first).P, a = by || P[0].name, b = PARTNER[a], me = { pc: first, e: this.e(first), a, b, stop: P.length !== 2 };
    const go = (pc, out) => { const l = []; for (let k = 0; k < 400; k++) { const q = to.get(pc.uid + '.' + out); if (!q) return { l }; const n = this.get(q.uid), e = this.e(n), b = PARTNER[q.name]; if (n === first && q.name === a) return { l, loop: true }; if (!b || !e.P.some(x => x.name === b) || l.some(x => x.pc === n && x.a === q.name)) return { l }; l.push({ pc: n, e, a: q.name, b, stop: e.P.length !== 2 }); pc = n; out = b; } return { l }; };
    const f = go(first, b); if (f.loop) return { list: [me, ...f.l], loop: true }; const g = go(first, a); return { list: [...g.l.reverse().map(x => ({ ...x, a: x.b, b: x.a })), me, ...f.l], loop: false };
  },
  // every piece on the way from one to another (the shorter way round a loop)
  between(a, b) { const R = this.ring(a), n = R.list.length, i = R.list.findIndex(x => x.pc.uid === a), j = R.list.findIndex(x => x.pc.uid === b); if (i < 0 || j < 0) return null; const [p, q] = i < j ? [i, j] : [j, i], mid = R.list.slice(p, q + 1); if (R.loop && q - p > n / 2) return [...R.list.slice(q), ...R.list.slice(0, p + 1)].map(x => x.pc.uid); return mid.map(x => x.pc.uid); },
};
Object.assign(Layout.prototype, PROTO);
