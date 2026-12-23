// Finding a way: a search over whole pieces from one open end to another, round whatever stands between them, over it or
// under it; and the run of track a piece belongs to. No screen code here. What to do with it is plan.js's business.
import * as THREE from 'three';
import { Layout, PLAY, PARTNER, mate, frame, localPorts, xport, portErr, fits, rowMajor, fromRows, kindOf } from '#model';

const sysOf = kind => kind === 'brio' ? 'rail' : 'road', opp = g => g === 'male' ? 'female' : g === 'female' ? 'male' : null, D45 = Math.PI / 4;
const Z = new THREE.Vector3(0, 0, 1), FLAT = { straight: 1, curve: 1, sbend: 1, 'curve 45': 1, diagonal: 1 };
const COST = { straight: 1, curve: 1.05, sbend: 1.6, climb: 1.5, bridge: 1.5, adapter: 3.1, 'curve 45': 1.35, diagonal: 1.3 };

// every way a piece can go in at an end: how far on it takes you, how it turns, climbs or changes the peg
function kit(cat, sys) {
  cat.kits ||= {}; if (cat.kits[sys]) return cat.kits[sys];
  const at0 = { pos: new THREE.Vector3(), dir: new THREE.Vector3(1, 0, 0), up: Z.clone() }, kind = kindOf(sys), deck = sys === 'rail' ? 12 : 4.8, out = [], slopes = [], seen = new Set();
  const lay = (e, mirror, p, at) => { const M = mate(at).multiply(frame(p).invert()); if (M.elements[10] < .99995) return null; const P = localPorts(e, mirror), q = P.find(x => x.name === PARTNER[p.name]); return q && q.kind === kind ? { M, q: xport(q, M) } : null; };
  const keep = (parts, q, foot, type, len) => {
    const h = Math.round(Math.atan2(q.dir.y, q.dir.x) / D45), m = { parts, x: q.pos.x, y: q.pos.y, z: q.pos.z, h, foot, type, len, gin: parts[0].gin, gout: parts[parts.length - 1].gout, size: parts[0].e.size };
    const k = [Math.round(m.x), Math.round(m.y), Math.round(m.z), h, Math.round(foot), type, m.gin, m.gout].join(); if (seen.has(k)) return; seen.add(k);
    m.cost = parts.reduce((a, p) => a + COST[p.e.type], 0) + len / 1500 + (foot < -20 && type !== 'climb' ? .15 : 0) + (type === 'curve' && m.size === 'S' ? .12 : 0) + (/45/.test(m.size) ? .3 : 0) + (parts.some(p => p.e.free) ? 1.2 : 0); out.push(m);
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
export class Route {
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
  hits(P, Q, skip) { const L = this.lay; let o; return (o = L.overlap(P, Q, 'solid', skip, 4)) && o.n >= 4 || (o = L.overlap(P, Q, 'air', skip, 3)) && o.n >= 3 || (o = L.overlap(Q, P, 'air', skip, 3)) && o.n >= 3; }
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
      for (const m of this.K) {                        // never two adapters: the second only undoes the first
        if (Math.abs(lv + m.foot) > 1.5 || (n.sex && m.gin && n.sex === m.gin) || (m.type === 'adapter' && n.ad) || (m.type === 'straight' && n.m && n.m.type === 'straight' && m.len > n.m.len + 1)) continue; const a = n.h * D45, c = Math.cos(a), s = Math.sin(a), k = n.k + m.parts.length; if (k > this.max) continue;
        const q = { x: n.x + m.x * c - m.y * s, y: n.y + m.x * s + m.y * c, z: n.z + m.z, h: ((n.h + m.h) % 8 + 8) % 8, sex: m.gout, cost: n.cost + m.cost, up: n, m, k, ad: n.ad || m.type === 'adapter' }; q.f = q.cost + this.guess(q) * 1.1; if (q.f < this.lim + 6) this.heap.push(q);
      }
    }
    this.out.sort((a, b) => a.cost - b.cost); return this.done = true;
  }
}
// the shape of a way, for telling two of them apart: 216 + 108 is the same way as 108 + 216
export const sign = list => { const o = []; let L = 0; const flush = () => { if (L) o.push(L); L = 0; }; for (const c of list) if (c.e.type === 'straight') L += +c.e.size; else { flush(); o.push(c.e.id + (c.mirror ? '~' : '') + c.port); } flush(); return o.join('|'); };

export const plain = (L, x) => !x.stop && !x.e.mech && !x.e.hidden && (FLAT[x.e.type] || x.e.type === 'climb' || x.e.type === 'bridge') && x.e.P.length === 2;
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
  optionAt(at, only) { const e = this.cat.pieces.filter(x => !x.hidden && only(x) && x.sys === sysOf(at.kind)), fl = this.floor(); for (const x of e) for (const p of localPorts(x, false)) { if (p.kind !== at.kind || !fits(p, at)) continue; const M = mate(at).multiply(frame(p).invert()); if (M.elements[10] < .99995 || Math.abs(M.elements[14] + x.stands - fl) > 1.5) continue; return { e: x, port: p.name, exit: PARTNER[p.name], mirror: false, M }; } return null; },
  // Like run(), but straight on through stations, crossings and forks too (marked stop: they can be passed, not moved or taken out)
  ring(uid, by) {
    const to = new Map(); for (const [a, b] of this.graph().joints) { to.set(a.uid + '.' + a.name, b); to.set(b.uid + '.' + b.name, a); } const first = this.get(uid); if (!first) return { list: [], loop: false };
    const P = this.e(first).P, a = by || P[0].name, b = PARTNER[a], me = { pc: first, e: this.e(first), a, b, stop: P.length !== 2 };
    // on a siding: the way round comes back into the same fork, and has to leave it by the branch we came from
    let F = to.get(first.uid + '.' + a); for (let k = 0; F && k < 400 && this.e(this.get(F.uid)).P.length === 2 && F.uid !== first.uid; k++) F = to.get(F.uid + '.' + PARTNER[F.name]); if (F && F.name !== 'branch') F = null;
    const go = (pc, out) => { const l = []; for (let k = 0; k < 400; k++) { const q = to.get(pc.uid + '.' + out); if (!q) return { l }; const n = this.get(q.uid), e = this.e(n), b = F && F.uid === n.uid && q.name === 'in' && out !== null ? 'branch' : PARTNER[q.name]; if (n === first && q.name === a) return { l, loop: true }; if (!b || !e.P.some(x => x.name === b) || l.some(x => x.pc === n && x.a === q.name)) return { l }; l.push({ pc: n, e, a: q.name, b, stop: e.P.length !== 2 }); pc = n; out = b; } return { l }; };
    const f = go(first, b); if (f.loop) return { list: [me, ...f.l], loop: true }; const g = go(first, a); return { list: [...g.l.reverse().map(x => ({ ...x, a: x.b, b: x.a })), me, ...f.l], loop: false };
  },
  // every piece on the way from one to another (the shorter way round a loop)
  between(a, b) { const R = this.ring(a), n = R.list.length, i = R.list.findIndex(x => x.pc.uid === a), j = R.list.findIndex(x => x.pc.uid === b); if (i < 0 || j < 0) return null; const [p, q] = i < j ? [i, j] : [j, i], mid = R.list.slice(p, q + 1); if (R.loop && q - p > n / 2) return [...R.list.slice(q), ...R.list.slice(0, p + 1)].map(x => x.pc.uid); return mid.map(x => x.pc.uid); },
};
Object.assign(Layout.prototype, PROTO);
