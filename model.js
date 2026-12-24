// Track Lab, the logic: how pieces join, which variant fits an end, what is wrong with a layout and how to
// close a loop. No screen code here, so tests can run it on its own. Engine frame: millimetres, z up.
import * as THREE from 'three';

export const JOIN = 0.6, PLAY = 3.0;         // ends this close are joined / joined with a little normal play
const V = a => new THREE.Vector3(a[0], a[1], a[2]);
const UP = new THREE.Vector3(0, 0, 1);

// ------------------------------------------------------------------ catalogue
export class Catalogue {
  constructor(json) {
    this.json = json; this.pieces = json.pieces; this.examples = json.examples; this.cell = json.cell || 5;
    this.byId = new Map(json.pieces.map(p => [p.id, p]));
    this.shapes = null;
    for (const e of this.pieces) e.P = e.ports.map(p => ({ name: p.name, kind: p.kind, gender: p.gender || null, pos: V(p.pos), dir: V(p.dir).normalize(), up: V(p.up).normalize() }));
  }
  // A design saved before the grid was tidied up: the same piece under its new name, standing on the same floor. (Bridge height was 88 for a road, it is 108 now.)
  renew(p) {
    if (!p.ref || !p.ref.piece || !Array.isArray(p.matrix) || !p.matrix[2]) return p; const r = !this.byId.has(p.ref.piece) && this.json.old && this.json.old[p.ref.piece], e = !r && this.byId.get(p.ref.piece);
    const up = r ? r[1] : e && Math.abs(p.matrix[2][3] + e.stands + 20) < .3 ? 20 : 0; if (!r && !up) return p;                       // same name, taller now (road bridge, lift bridge, start tower)
    const matrix = p.matrix.map(x => [...x]); matrix[2][3] = +(matrix[2][3] + up).toFixed(3); return { ...p, matrix, ref: r ? { piece: r[0] } : p.ref };
  }
  entry(ref) {
    if (!ref) return null;
    if (ref.piece && this.byId.has(ref.piece)) return this.byId.get(ref.piece);
    return this.pieces.find(p => p.gen === ref.gen && sameParams(p.params, ref.params || {})) || null;
  }
  setShapes(json) {
    const dec = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Int16Array(u.buffer); };
    // flat arrays and a grid to look a spot up in: the search for a way round asks this a hundred thousand times
    const load = s => {
      const a = dec(s), by = new Map(); for (let i = 0; i < a.length; i += 4) { const k = a[i] * 4096 + a[i + 1]; (by.get(k) || by.set(k, []).get(k)).push(i); }
      const n = by.size, X = new Float32Array(n), Y = new Float32Array(n), at = new Int32Array(n + 1), S = new Float32Array(a.length / 2); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, c = 0, k = 0; for (const l of by.values()) { x0 = Math.min(x0, a[l[0]]); y0 = Math.min(y0, a[l[0] + 1]); x1 = Math.max(x1, a[l[0]]); y1 = Math.max(y1, a[l[0] + 1]); }
      const w = n ? x1 - x0 + 1 : 0, h = n ? y1 - y0 + 1 : 0, G = new Int32Array(w * h).fill(-1); for (const l of by.values()) { X[c] = (a[l[0]] + .5) * this.cell; Y[c] = (a[l[0] + 1] + .5) * this.cell; G[(a[l[0]] - x0) * h + a[l[0] + 1] - y0] = c; at[c] = k; for (const i of l) { S[k++] = a[i + 2] / 2; S[k++] = a[i + 3] / 2; } c++; } at[n] = k;
      return { n, X, Y, at, S, G, x0, y0, w, h };
    };
    this.shapes = new Map(); const raw = json; const cat = this;
    this.shape = id => { if (!cat.shapes.has(id)) { const r = raw[id]; cat.shapes.set(id, r ? { solid: load(r.solid), air: load(r.air), hand: r.hand ? load(r.hand) : null } : null); } return cat.shapes.get(id); };
  }
}
export function sameParams(a, b) {
  for (const k of Object.keys(b)) {
    const x = a[k], y = b[k];
    if (typeof x === 'number' || typeof y === 'number') { if (!(Math.abs(+x - +y) < 1e-3)) return false; }
    else if (String(x).toLowerCase() !== String(y).toLowerCase()) return false;
  }
  return true;
}

// ------------------------------------------------------------------ port maths
const leftOf = p => new THREE.Vector3().crossVectors(p.up, p.dir).normalize();
export function frame(p) { const m = new THREE.Matrix4().makeBasis(p.dir, leftOf(p), p.up); m.setPosition(p.pos); return m; }
export function mate(p) { return frame({ ...p, dir: p.dir.clone().negate() }); }
export function xport(p, M) {
  const n = new THREE.Matrix3().setFromMatrix4(M);
  return { ...p, pos: p.pos.clone().applyMatrix4(M), dir: p.dir.clone().applyMatrix3(n).normalize(), up: p.up.clone().applyMatrix3(n).normalize() };
}
export function reflectAbout(p) {            // the engine's Piece.mirrored(): the vertical plane along this port
  const n = leftOf(p), d = 2 * p.pos.dot(n);
  return new THREE.Matrix4().set(
    1 - 2 * n.x * n.x, -2 * n.x * n.y, -2 * n.x * n.z, d * n.x,
    -2 * n.y * n.x, 1 - 2 * n.y * n.y, -2 * n.y * n.z, d * n.y,
    -2 * n.z * n.x, -2 * n.z * n.y, 1 - 2 * n.z * n.z, d * n.z, 0, 0, 0, 1);
}
const homePort = e => e.P.find(p => p.name === 'in') || e.P[0];
export function localPorts(e, mirror) { if (!mirror) return e.P; const R = reflectAbout(homePort(e)); return e.P.map(p => xport(p, R)); }
export const rowMajor = M => { const e = M.elements; return [0, 1, 2].map(r => [e[r], e[4 + r], e[8 + r], e[12 + r]].map(v => Math.round(v * 1e5) / 1e5)).concat([[0, 0, 0, 1]]); };
export const fromRows = r => new THREE.Matrix4().set(...r[0], ...r[1], ...r[2], ...r[3]);
export const fits = (a, b) => a.kind === b.kind && (a.kind !== 'brio' || !a.gender || !b.gender || a.gender !== b.gender);
const deg = c => THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(c, -1, 1)));
export function portErr(a, b) { return { gap: a.pos.distanceTo(b.pos), ang: deg(-a.dir.dot(b.dir)), tw: deg(a.up.dot(b.up)) }; }
export const PARTNER = { in: 'out', out: 'in', road_in: 'road_out', road_out: 'road_in', in2: 'out2', out2: 'in2', in3: 'out3', out3: 'in3', rail_in: 'rail_out', rail_out: 'rail_in', branch: 'in' };
const sysOf = kind => kind === 'brio' ? 'rail' : 'road';
export const kindOf = sys => sys === 'rail' ? 'brio' : 'hw';

// ------------------------------------------------------------------ the layout
let uidN = 1; const PLACED = new WeakMap(), TMP = new THREE.Matrix4();
export const newUid = () => 'p' + Date.now().toString(36).slice(-5) + (uidN++).toString(36);

export class Layout {
  constructor(cat, pieces = []) { this.cat = cat; this.pieces = pieces.map(p => cat.renew(p)); this._g = null; }
  touch() { this._g = null; }
  get(uid) { return this.pieces.find(p => p.uid === uid); }
  e(pc) { return this.cat.entry(pc.ref); }
  matrix(pc) { const M = fromRows(pc.matrix); return pc.mirror ? M.multiply(reflectAbout(homePort(this.e(pc)))) : M; }
  ports(pc) { const M = fromRows(pc.matrix); return localPorts(this.e(pc), pc.mirror).map(p => ({ ...xport(p, M), uid: pc.uid })); }
  port(uid, name) { const pc = this.get(uid); return pc ? this.ports(pc).find(p => p.name === name) || null : null; }

  graph() {
    if (this._g) return this._g;
    const ends = this.pieces.flatMap(pc => this.ports(pc)), joints = [], joined = new Map();
    const key = p => p.uid + '.' + p.name;
    // nearest first, one partner each
    const pairs = [];
    for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
      const a = ends[i], b = ends[j];
      if (a.uid === b.uid || a.kind !== b.kind || Math.abs(a.pos.x - b.pos.x) > PLAY || Math.abs(a.pos.y - b.pos.y) > PLAY) continue;
      const e = portErr(a, b);
      if (e.gap <= PLAY && e.ang < 1.5 && e.tw < 1.5) pairs.push([e.gap, a, b]);
    }
    const clash = [];
    pairs.sort((p, q) => p[0] - q[0]).forEach(([gap, a, b]) => {
      if (joined.has(key(a)) || joined.has(key(b))) return;
      if (!fits(a, b)) { clash.push([a, b]); return; }                       // peg meets peg, or hole meets hole
      joined.set(key(a), b); joined.set(key(b), a); joints.push([a, b, gap]);
    });
    const open = ends.filter(p => !joined.has(key(p)));
    return this._g = { ends, joints, open, joined, clash };
  }
  // where the road's connectors go: into every joint between two road ends
  clips() { return this.graph().joints.filter(([a]) => a.kind === 'hw').map(([a, b]) => { const M = frame(a); M.setPosition(a.pos.clone().add(b.pos).multiplyScalar(.5).addScaledVector(a.up, -3.45)); return M; }); }
  neighbours(uid) { return this.graph().joints.filter(([a, b]) => a.uid === uid || b.uid === uid).map(([a, b]) => a.uid === uid ? { mine: a, other: b } : { mine: b, other: a }); }
  reach(start, block) {
    const seen = new Set([start]), st = [start];
    while (st.length) { const u = st.pop(); for (const { other } of this.neighbours(u)) if (other.uid !== block && !seen.has(other.uid)) { seen.add(other.uid); st.push(other.uid); } }
    return seen;
  }
  upright(pc) { return pc.matrix[2][2] > 0.99995; }
  foot(pc) { return pc.matrix[2][3] + this.e(pc).stands; }
  // the floor: the level most pieces stand on
  floor() {
    if (this._g && this._g.floor !== undefined) return this._g.floor;
    const n = new Map();
    for (const pc of this.pieces) if (this.upright(pc)) { const f = this.foot(pc), k = Math.round(f * 2) / 2, c = n.get(k) || [0, 0]; c[0]++; c[1] += f; n.set(k, c); }
    let best = 0, v = 0;
    for (const [k, [c, s]] of n) if (c > best || (c === best && s / c < v)) { best = c; v = s / c; }
    this.graph().floor = v; return v;
  }
  level(p) { return p.pos.z - this.floor() - (p.kind === 'brio' ? 12 : 4.8); }     // how far an end is above floor track
  sloped(p) { return Math.abs(p.dir.z) > 0.01; }
  box() {
    const b = new THREE.Box3();
    for (const pc of this.pieces) { const e = this.e(pc); b.union(this.boxOf(pc, e)); }
    return b;
  }
  // where a piece stands, worked out once: a placed piece's matrix is never changed in place, only replaced
  placed(pc, e = this.e(pc)) { let k = PLACED.get(pc.matrix); if (!k || k.e !== e || k.mirror !== !!pc.mirror) { const M = fromRows(pc.matrix), w = pc.mirror ? M.multiply(reflectAbout(homePort(e))) : M; k = { e, mirror: !!pc.mirror, w, i: null, box: new THREE.Box3(V(e.bounds[0]), V(e.bounds[1])).applyMatrix4(w) }; PLACED.set(pc.matrix, k); } return k; }
  boxOf(pc, e) { return this.placed(pc, e).box.clone(); }

  // ---------------------------------------------------------------- what fits at an end
  // Every piece, port and hand that joins `at` (a world port, or null for a fresh start), with why not if it doesn't.
  // Every joint lies on a 36 mm grid, along it or at 45 degrees: a turn off the grid and its way back, a diagonal and a straight are told apart by where they
  // would end. Brio's own curves and the 54 are off it on purpose, and once an end is off the grid the rule is dropped.
  offGrid(pos, o) { return Math.max(...['x', 'y'].map(k => { const v = (pos[k] - o[k]) / 36; return Math.abs(v - Math.round(v)) * 36; })) > 0.9; }
  origin() { const p = this.pieces[0]; return p ? this.ports(p)[0].pos : null; }
  options(sys, at, only) {
    const out = [], fl = this.pieces.length ? this.floor() : 0, o0 = at ? this.origin() : null, grid = !!o0 && !this.offGrid(at.pos, o0);
    for (const e of this.cat.pieces) {
      if (e.hidden || (only && !only(e)) || !(e.sys === sys || e.sys === 'both')) continue;
      for (const mirror of e.mirror ? [false, true] : [false]) {
        for (const p of localPorts(e, mirror)) {
          if (p.kind !== kindOf(sys)) continue;
          if (!at && p.name !== homePort(e).name && !(e.sys === 'both' && p.name === [sys + '_in', 'in', 'in2'].find(n => e.P.some(q => q.name === n && q.kind === kindOf(sys))))) continue;
          let M, why = null;
          if (at) {
            if (!fits(p, at)) continue;
            M = mate(at).multiply(frame(p).invert());
            const zz = M.elements[10], foot = M.elements[14] + e.stands;
            if (zz < 0.99995) why = 'slope';
            else if (foot > fl + 0.75) why = 'air';
            else if (foot < fl - 0.75) why = 'under';
            else if (grid && !e.free && e.P.length > 1 && localPorts(e, mirror).some(x => x.name !== p.name && this.offGrid(x.pos.clone().applyMatrix4(M), o0))) why = 'grid';
          } else M = new THREE.Matrix4().setPosition(0, 0, fl - e.stands);
          const outName = PARTNER[p.name], q = localPorts(e, mirror).find(x => x.name === outName);
          let turn = 0, rise = 0;
          if (q) {
            const back = p.dir.clone().negate(), side = new THREE.Vector3().crossVectors(UP, back);
            turn = Math.round(THREE.MathUtils.radToDeg(Math.atan2(q.dir.dot(side), q.dir.dot(back)))); rise = q.pos.z - p.pos.z;
            if (!turn) { const lat = q.pos.clone().sub(p.pos).dot(side); if (Math.abs(lat) > 5) turn = Math.sign(lat); }   // an S-bend leans one way too
          }
          out.push({ e, port: p.name, exit: q ? outName : null, mirror, M, turn, rise, why, ok: !why });
        }
      }
    }
    return out;
  }

  add(c, tag) {
    const pc = { uid: newUid(), ref: { piece: c.e.id, gen: c.e.gen, params: c.e.params }, mirror: c.mirror, matrix: rowMajor(c.M), anchor: c.port, ...(tag || {}) };
    this.pieces.push(pc); this.touch(); return pc;
  }

  // ---------------------------------------------------------------- changing a piece that is already there
  anchorOf(pc) {
    const nb = this.neighbours(pc.uid);
    if (pc.anchor && nb.some(n => n.mine.name === pc.anchor)) return pc.anchor;
    return nb.length ? nb[0].mine.name : (pc.anchor && this.e(pc).P.some(p => p.name === pc.anchor) ? pc.anchor : homePort(this.e(pc)).name);
  }
  // what the piece hangs on: the neighbour's end, or a stand-in where its own end is
  holder(pc) {
    const a = this.anchorOf(pc), nb = this.neighbours(pc.uid).find(n => n.mine.name === a);
    if (nb) return nb.other;
    const m = this.ports(pc).find(p => p.name === a);
    return { ...m, dir: m.dir.clone().negate(), gender: m.gender ? (m.gender === 'male' ? 'female' : 'male') : null, uid: null };
  }
  // put another piece / hand / way round in its place; what hangs off its far ends comes along unless that is a loop
  swap(uid, c) {
    const pc = this.get(uid), anc = this.anchorOf(pc), nbs = this.neighbours(uid);
    const hold = nbs.find(n => n.mine.name === anc);
    const side = hold ? this.reach(hold.other.uid, uid) : new Set();
    const kids = nbs.filter(n => n.mine.name !== anc).map(n => ({ port: n.mine, other: n.other, set: this.reach(n.other.uid, uid) }));
    const was = PARTNER[anc];
    pc.ref = { piece: c.e.id, gen: c.e.gen, params: c.e.params }; pc.mirror = c.mirror; pc.matrix = rowMajor(c.M); pc.anchor = c.port;
    const after = this.ports(pc).filter(p => p.name !== c.port);
    let broke = false; const moved = new Set();
    for (const k of kids) {
      const t = (k.port.name === was && after.find(p => p.name === c.exit)) || after.find(p => p.name === k.port.name && p.name !== c.exit) || after.find(p => p.kind === k.port.kind);
      if (!t || t.kind !== k.port.kind) { broke = true; continue; }
      const D = frame(t).multiply(frame(k.port).invert());
      if (D.elements.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-3)) continue;   // ends where it did
      if (D.elements[10] < 0.99995 || [...k.set].some(u => side.has(u))) { broke = true; continue; }     // never tip the rest over, never tear a loop
      for (const u of k.set) if (!moved.has(u)) { moved.add(u); const o = this.get(u); o.matrix = rowMajor(D.clone().multiply(fromRows(o.matrix))); }
    }
    this.touch(); return { broke, moved: moved.size };
  }
  optionsFor(uid, only) {                       // what could stand in this piece's place
    const pc = this.get(uid), h = this.holder(pc);
    const rest = new Layout(this.cat, this.pieces.length > 1 ? this.pieces.filter(p => p !== pc) : this.pieces);
    return rest.options(sysOf(h.kind), h, only);
  }
  flip(uid) {                                   // left hand <-> right hand
    const pc = this.get(uid), e = this.e(pc); if (!e.mirror) return null;
    const a = this.anchorOf(pc), h = this.holder(pc), p = localPorts(e, !pc.mirror).find(q => q.name === a);
    return { e, port: a, exit: PARTNER[a], mirror: !pc.mirror, M: mate(h).multiply(frame(p).invert()) };
  }
  turn(uid) {                                   // the same piece, the other way round
    const pc = this.get(uid), e = this.e(pc), a = this.anchorOf(pc), h = this.holder(pc);
    for (const p of localPorts(e, pc.mirror)) {
      if (p.name === a || !fits(p, h)) continue;
      const M = mate(h).multiply(frame(p).invert());
      if (M.elements[10] < 0.99995) continue;
      return { e, port: p.name, exit: PARTNER[p.name] === undefined ? a : (PARTNER[p.name] === p.name ? a : PARTNER[p.name]), mirror: pc.mirror, M };
    }
    return null;
  }
  remove(uid) {                                 // -> the end to go on building from
    const pc = this.get(uid), a = this.anchorOf(pc), nbs = this.neighbours(uid);
    const hold = nbs.find(n => n.mine.name === a) || nbs[0], far = nbs.filter(n => n !== hold);
    this.pieces = this.pieces.filter(p => p.uid !== uid); this.touch();
    return { from: hold ? { uid: hold.other.uid, port: hold.other.name } : null, far: far.map(n => ({ uid: n.other.uid, port: n.other.name })) };
  }
  // a piece with two lines (a station) put into a gap: if its other line's loose ends are a hand's width off, that
  // loop slides over to meet it, as it would on the floor. Not if that puts anything in the way.
  snug(uid, reach = 130) {
    const flat = p => Math.abs(p.dir.z) < 0.01, bad = () => this.issues(null).filter(i => i.type !== 'high').length; let moved = 0;
    for (let k = 0; k < 3; k++) {
      const G = this.graph(), mine = this.reach(uid, null), my = G.open.filter(p => p.uid === uid && flat(p)); let best = null;
      for (const q of my) for (const p of G.open) {
        if (mine.has(p.uid) || p.kind !== q.kind || !fits(p, q) || !flat(p) || p.dir.dot(q.dir) > -0.9999) continue;
        const d = q.pos.clone().sub(p.pos); if (Math.abs(d.z) > 1 || d.length() > reach) continue;
        const set = this.reach(p.uid, null), n = my.filter(a => G.open.some(b => set.has(b.uid) && b.kind === a.kind && b.dir.dot(a.dir) < -0.9999 && b.pos.clone().add(d).distanceTo(a.pos) < PLAY)).length;
        if (!best || n > best.n || (n === best.n && d.length() < best.d.length())) best = { d, set, n };
      }
      if (!best) break; const was = [...best.set].map(u => [this.get(u), JSON.stringify(this.get(u).matrix)]), b0 = bad();
      for (const [o] of was) { o.matrix = o.matrix.map(r => [...r]); ['x', 'y', 'z'].forEach((c, i) => { o.matrix[i][3] = Math.round((o.matrix[i][3] + best.d[c]) * 1e5) / 1e5; }); }
      this.touch(); if (bad() > b0) { for (const [o, m] of was) o.matrix = JSON.parse(m); this.touch(); break; } moved += best.set.size;
    }
    return moved;
  }
  pull(a, b) {                                  // bring b's side over so that it joins a
    const A = this.port(a.uid, a.port), B = this.port(b.uid, b.port);
    if (!A || !B || !fits(A, B)) return false;
    const set = this.reach(b.uid, null); if (set.has(a.uid)) return false;
    const D = mate(A).multiply(frame(B).invert()); if (D.elements[10] < 0.99995) return false;
    for (const u of set) { const o = this.get(u); o.matrix = rowMajor(D.clone().multiply(fromRows(o.matrix))); }
    this.touch(); return true;
  }

  // ---------------------------------------------------------------- what is wrong
  overlap(A, B, what, skip, stop = 1e9) {       // cells of A's solid / driving space that B's solid fills (stop: that many will do)
    const a = this.cat.shape(A.ref.piece || this.e(A).id), b = this.cat.shape(B.ref.piece || this.e(B).id);
    if (!a || !b) return 0;
    const p = a[what], q = b.solid, ka = this.placed(A), kb = this.placed(B), W = ka.w.elements, Mb = kb.w, T = TMP.multiplyMatrices(kb.i ||= Mb.clone().invert(), ka.w).elements, cell = this.cat.cell, dz = T[14];
    const need = what === 'air' ? 2.0 : 2.5; let n = 0, sx = 0, sy = 0, sz = 0;
    for (let c = 0; c < p.n; c++) {
      const X = p.X[c], Y = p.Y[c], gx = Math.floor((T[0] * X + T[4] * Y + T[12]) / cell) - q.x0; if (gx < 0 || gx >= q.w) continue;
      const gy = Math.floor((T[1] * X + T[5] * Y + T[13]) / cell) - q.y0; if (gy < 0 || gy >= q.h) continue; const o = q.G[gx * q.h + gy]; if (o < 0) continue;
      const wx = W[0] * X + W[4] * Y + W[12], wy = W[1] * X + W[5] * Y + W[13]; let out = false;
      for (const s of skip) if ((s.pos.x - wx) ** 2 + (s.pos.y - wy) ** 2 < 729) { out = true; break; } if (out) continue; let hit = false;
      for (let i = p.at[c]; i < p.at[c + 1] && !hit; i += 2) for (let j = q.at[o]; j < q.at[o + 1]; j += 2) {
        const lo = Math.max(p.S[i] + dz, q.S[j]), hi = Math.min(p.S[i + 1] + dz, q.S[j + 1]);
        if (hi - lo > need) { hit = true; sz += (lo + hi) / 2 + Mb.elements[14]; break; }
      }
      if (hit) { n++; sx += wx; sy += wy; if (n >= stop) break; }
    }
    return n ? { n, at: new THREE.Vector3(sx / n, sy / n, sz / n) } : 0;
  }
  issues(active, only = null) {                  // only: a set of pieces; then just what involves them
    const out = [], fl = this.floor(), G = this.graph(), nm = pc => this.e(pc).name;
    const top = pc => { const b = this.boxOf(pc); return new THREE.Vector3((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, b.max.z); };
    const bad = new Set();
    for (const pc of this.pieces) {
      if (!this.upright(pc)) { out.push({ id: 'tilt:' + pc.uid, type: 'tilt', uids: [pc.uid], at: top(pc), title: 'Tilted', text: `${nm(pc)} is joined to a sloping end and can't stand up.` }); bad.add(pc.uid); continue; }
      const h = this.foot(pc) - fl;
      if (h > 1.5) { out.push({ id: 'air:' + pc.uid, type: 'air', uids: [pc.uid], at: top(pc), title: 'Hanging in the air', text: `${nm(pc)} is ${Math.round(h)} mm up with nothing under it.` }); bad.add(pc.uid); }
      else if (h < -1.5) { out.push({ id: 'under:' + pc.uid, type: 'under', uids: [pc.uid], at: top(pc), title: 'Below the floor', text: `${nm(pc)} would sit ${Math.round(-h)} mm under the floor.` }); bad.add(pc.uid); }
    }
    if (this.cat.shape) {
      const box = this.pieces.map(pc => this.boxOf(pc).expandByScalar(1)), seen = new Set();
      const tall = box.map(b => { const c = b.clone(); c.max.z += 70; return c; });
      for (let i = 0; i < this.pieces.length; i++) for (let j = 0; j < this.pieces.length; j++) {
        const A = this.pieces[i], B = this.pieces[j];
        if (only && !only.has(A.uid) && !only.has(B.uid)) continue; if (i === j || bad.has(A.uid) || bad.has(B.uid) || !tall[i].intersectsBox(box[j])) continue;
        const skip = G.joints.filter(([a, b]) => (a.uid === A.uid && b.uid === B.uid) || (a.uid === B.uid && b.uid === A.uid)).map(([a]) => a);
        const k = [A.uid, B.uid].sort().join('+');
        if (i < j) {
          const o = this.overlap(A, B, 'solid', skip);
          if (o && o.n >= 4) { seen.add(k); out.push({ id: 'hit:' + k, type: 'hit', uids: [A.uid, B.uid], at: o.at, title: 'In each other’s way', text: `${nm(A)} runs into ${nm(B)}.` }); continue; }
        }
        if (seen.has(k)) continue;
        const o = this.overlap(A, B, 'air', skip);
        if (o && o.n >= 3) {
          seen.add(k); const rail = this.e(A).sys === 'rail' || (this.e(A).sys === 'both' && this.e(B).sys === 'road');
          out.push({ id: 'low:' + k, type: 'low', uids: [B.uid, A.uid], at: o.at, title: rail ? 'No room for the train' : 'No room for cars', text: `${nm(B)} blocks ${nm(A)}.` });
        }
      }
    }
    if (this.cat.shape) for (const A of this.pieces) {                             // a covered stretch is open on one side, for small hands: is that side still free?
      if (bad.has(A.uid) || only && !only.has(A.uid)) continue; const h = this.cat.shape(A.ref.piece || this.e(A).id), z = h && h.hand; if (!z) continue;
      const near = this.boxOf(A).expandByScalar(62); let n = 0, most = 0, who = null, at = null;
      for (const B of this.pieces) { if (B === A || !near.intersectsBox(this.boxOf(B))) continue; const o = this.overlap(A, B, 'hand', []); if (!o) continue; n += o.n; if (o.n > most) { most = o.n; who = B; at = o.at; } }
      if (n > z.n * .5) out.push({ id: 'hand:' + A.uid, type: 'hand', uids: [A.uid, who.uid], at, title: 'No way in for a hand', text: `${nm(who)} stands in front of ${nm(A)}’s open side. Whatever stops inside is out of reach.` });
    }
    for (const [a, b] of G.clash) {
      const peg = a.gender === 'male';
      out.push({ id: `clash:${a.uid}.${a.name}`, type: 'clash', uids: [a.uid, b.uid], ends: [a, b], at: a.pos.clone().add(new THREE.Vector3(0, 0, 14)), title: peg ? 'Two pegs meet' : 'Two holes meet', text: peg ? 'Turn one side round, or take one straight out and use a hole adapter.' : 'Turn one side round, or use a peg adapter.' });
    }
    const act = active ? active.uid + '.' + active.port : '';
    for (const p of G.open) {
      if (p.uid + '.' + p.name === act || G.clash.some(c => c.includes(p))) continue;
      const pc = this.get(p.uid); if (bad.has(p.uid)) continue;
      if (this.level(p) > 6) out.push({ id: `high:${p.uid}.${p.name}`, type: 'high', uids: [p.uid], ends: [p], at: p.pos.clone().add(new THREE.Vector3(0, 0, 14)), title: p.kind === 'brio' ? 'Rail ends up high' : 'Road ends up high', text: `${nm(pc)} stops ${Math.round(this.level(p))} mm up.` });
    }
    return out;
  }

  // ---------------------------------------------------------------- closing a loop
  // Fewest standard pieces from one open end to another: straights and quarter turns on the grid, a climb where
  // the heights differ, an S-bend for a sidestep. Returns [{ e, port, mirror }...] or null.
  finish(from, to, { limit = 70, clear = true } = {}) {
    const A = this.port(from.uid, from.port), B = this.port(to.uid, to.port);
    if (!A || !B || A.kind !== B.kind) return null;
    const sys = sysOf(A.kind), rail = sys === 'rail';
    if (rail && A.gender === B.gender) return null;                          // needs an adapter somewhere: not ours to guess
    const pre = [];
    let start = A, work = this;
    if (this.sloped(A)) {                                                    // finish the climb we are on first
      const want = Math.sign(this.level(B) - this.level(A) + 0.1) || 1;
      const c = this.options(sys, A, e => e.type === 'climb').find(o => o.ok && Math.sign(o.rise) === (Math.sign(A.dir.z) || want));
      if (!c) return null;
      work = new Layout(this.cat, [...this.pieces]); const pc = work.add(c); pre.push(c); start = work.port(pc.uid, c.exit);
    }
    if (this.sloped(B)) return null;
    // A's frame: x ahead, y to the left
    const ahead = start.dir.clone().setZ(0).normalize(), leftv = new THREE.Vector3().crossVectors(UP, ahead);
    const d = B.pos.clone().sub(start.pos), X = d.dot(ahead), Y = d.dot(leftv), Z = d.z;
    const goal = B.dir.clone().negate(); let hq = Math.atan2(goal.dot(leftv), goal.dot(ahead)) / (Math.PI / 2);
    if (Math.abs(hq - Math.round(hq)) > 0.02) return null; hq = ((Math.round(hq) % 4) + 4) % 4;
    if (Math.hypot(X, Y) < 1 && hq === 0) return pre.length ? pre : null;
    const step = rail ? 54 : 108, climbs = Math.round(Z / step); if (Math.abs(Z - climbs * step) > 1 || Math.abs(climbs) > 1) return null;
    const climbLen = climbs ? (rail ? 216 : 432) : 0;
    const F = { S: 144, M: 180, L: 216 }, DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]], sizes = Object.keys(F);
    const cost = L => Math.floor(L / 216) + (L % 216 ? (L % 216 === 36 || L % 216 === 180 ? 2 : 1) : 0);
    const can = L => L === 0 || (L >= 72 && L % 36 === 0) || (rail && (L === 54 || (L >= 126 && L % 18 === 0)));
    const found = [];
    const solve = (moves) => {                                               // moves: turns / S-bends in order; straights go between them
      let h = 0, x = 0, y = 0; const heads = [0];
      for (const m of moves) {
        const [cx, cy] = DIR[h], lx = -cy, ly = cx;
        if (m.s) { x += 288 * cx + m.s * 72 * lx; y += 288 * cy + m.s * 72 * ly; }
        else { x += F[m.f] * (cx + m.t * lx); y += F[m.f] * (cy + m.t * ly); h = (h + m.t + 4) % 4; }
        heads.push(h);
      }
      if (h !== hq) return;
      const rx = X - x, ry = Y - y, grid = rail ? 18 : 36, qx = Math.round(rx / grid) * grid, qy = Math.round(ry / grid) * grid;
      if (Math.hypot(rx - qx, ry - qy) > PLAY - 0.2) return;
      const idx = s => heads.map((q, i) => q === s ? i : -1).filter(i => i >= 0);
      const axis = (q, plus, minus) => {                                      // ways to cover q along one axis
        const pos = q >= 0 ? plus : minus, neg = q >= 0 ? minus : plus, L = Math.abs(q), ways = [];
        if (can(L)) { if (!L) ways.push([]); else for (const i of pos) ways.push([[i, L]]); }
        if (!ways.length || L === 0) for (const e of [72, 108, 144]) if (pos.length && neg.length && can(L + e)) { ways.push([[pos[0], L + e], [neg[0], e]]); break; }
        return ways;
      };
      for (const cl of climbs ? heads.map((_, i) => i) : [-1]) {
        let ax = qx, ay = qy;
        if (cl >= 0) { ax -= climbLen * DIR[heads[cl]][0]; ay -= climbLen * DIR[heads[cl]][1]; }
        for (const wx of axis(ax, idx(0), idx(2))) for (const wy of axis(ay, idx(1), idx(3))) {
          const run = heads.map(() => 0); for (const [i, L] of [...wx, ...wy]) run[i] += L;
          const n = moves.length + run.reduce((a, L) => a + cost(L), 0) + (climbs ? (rail ? 1 : 2) : 0);
          found.push({ n: n * 100 + run.reduce((a, b) => a + b, 0) / 20 + moves.reduce((a, m) => a + (m.f === 'S' ? 3 : m.f === 'L' ? 1 : 0) + (m.s ? 60 : 0), 0), moves, run, cl });
        }
      }
    };
    const turns = []; for (const t of [1, -1]) for (const f of sizes) turns.push({ t, f });
    solve([]); for (const s of [1, -1]) { solve([{ s }]); solve([{ s }, { s }]); }
    const rec = (ms, k) => { if (k === 0) return solve(ms); for (const m of turns) rec([...ms, m], k - 1); };
    rec([], 1); rec([], 2); rec([], 3);
    if (!found.length || found.length < 12) { const same = sizes.flatMap(f => [1, -1].map(t => ({ t, f }))); for (const a of same) for (const b of same) for (const f of sizes) for (const t of [1, -1]) for (const t2 of [1, -1]) solve([a, b, { t, f }, { t: t2, f }]); }
    found.sort((a, b) => a.n - b.n);
    const split = L => { const o = []; let r = L; if (rail && r % 36) { o.push('54'); r -= 54; } while (r >= 288 || r === 216) { o.push('216'); r -= 216; } if (r === 252) { o.push('144', '108'); r = 0; } if (r === 180) { o.push('108', '72'); r = 0; } if (r) o.push(String(r)); return o; };
    const base = clear ? this.issues(null).filter(i => i.type !== 'high').length : 0; let best = null;
    for (const f of found.slice(0, limit)) {
      const seq = [];
      f.run.forEach((L, i) => {
        for (const s of split(L)) seq.push({ type: 'straight', size: s });
        if (f.cl === i) for (let k = 0; k < (rail ? 1 : 2); k++) seq.push({ type: 'climb', size: 'Straight', rise: climbs });
        const m = f.moves[i]; if (m) seq.push(m.s ? { type: 'sbend', turn: m.s } : { type: 'curve', size: m.f, turn: m.t });
      });
      const t = new Layout(this.cat, [...work.pieces]), placed = [...pre]; let at = start, ok = true;
      for (const s of seq) {
        const c = t.options(sys, at, e => e.type === s.type && (!s.size || e.size === s.size)).find(o => o.ok && (s.turn === undefined || Math.sign(o.turn) === s.turn) && (s.rise === undefined || Math.sign(o.rise) === s.rise));
        if (!c) { ok = false; break; }
        const pc = t.add(c); placed.push(c); at = t.port(pc.uid, c.exit);
      }
      if (!ok || !placed.length) continue;
      const err = portErr(at, B); if (err.gap > PLAY || err.ang > 1.5) continue;
      const faults = clear ? t.issues(null).filter(i => i.type !== 'high').length - base : 0;
      if (faults <= 0) return placed;
      if (!best || faults < best.faults) best = { faults, placed };
    }
    return best && !clear ? best.placed : null;
  }

  // ---------------------------------------------------------------- a big piece into finished track
  // The run of pieces through uid, in driving order: [{ pc, e, a, b }] (in by a, out by b), and whether it is a loop.
  run(uid) {
    const to = new Map(); for (const [a, b] of this.graph().joints) { to.set(a.uid + '.' + a.name, b); to.set(b.uid + '.' + b.name, a); }
    const two = pc => { const e = this.e(pc), l = e.P.length === 2; return l; }, first = this.get(uid); if (!first || !two(first)) return { list: [], loop: false };
    const go = (pc, out) => { const list = []; for (let k = 0; k < 400; k++) { const q = to.get(pc.uid + '.' + out); if (!q) return { list }; const n = this.get(q.uid); if (n === first) return { list, loop: true }; const e = this.e(n), w = e.P.length === 2; const b = w ? e.P.find(x => x.name !== q.name).name : null; list.push({ pc: n, e, a: q.name, b, stop: !w }); if (!w) return { list }; pc = n; out = b; } return { list }; };
    const [P, Q] = this.e(first).P.map(x => x.name), f = go(first, Q), me = { pc: first, e: this.e(first), a: P, b: Q }; if (f.loop) return { list: [me, ...f.list], loop: true };
    const g = go(first, P); return { list: [...g.list.reverse().map(x => ({ ...x, a: x.b, b: x.a })), me, ...f.list], loop: false };
  }
  // Put piece e (straight through or a quarter turn, on the floor or up high) into that run. Plain floor track is taken out,
  // as little as will do, and e goes in with its climbs and whatever straights make the ends meet again.
  // must: this piece has to be among those taken out. -> { drop: [uid], list: [options], from: {uid, port} } or null
  weave(e, uid, { must = null, ms = 1800 } = {}) {
    const R = this.run(uid), n = R.list.length; if (n < 2 || e.P.length !== 2 || e.sys === 'both') return null; const t0 = Date.now(), sys = e.sys, rail = sys === 'rail';
    const D = e.P[1].pos.clone().sub(e.P[0].pos), a0 = e.P[0].dir, b0 = e.P[1].dir, fwd = -(D.x * a0.x + D.y * a0.y), side = Math.abs(D.x * -a0.y + D.y * a0.x), turned = Math.abs(a0.x * b0.x + a0.y * b0.y) < .02; if (Math.abs(D.z) > 1 || Math.abs(a0.z) > .02 || Math.abs(b0.z) > .02) return null;
    if (turned ? Math.abs(fwd - side) > 1 || fwd % 36 > 1 : side > 1 || Math.round(fwd) % 36) return null; const span = Math.round(fwd), fl = this.floor();
    const deck = rail ? 12 : 4.8, high = -e.stands - deck > 20, step = rail ? 54 : 108; if (high && Math.abs(-e.stands - deck - step) > 1.5) return null;      // only one storey up
    const plain = x => !x.stop && !x.e.mech && !x.e.hidden && ['straight', 'curve', 'sbend'].includes(x.e.type) && x.e.sys === sys && Math.abs(this.foot(x.pc) - fl) < 1.5 && (x.e.type !== 'curve' || /^[SML]$/.test(x.e.size));
    const F = { S: 144, M: 180, L: 216 }, DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]], climb = high ? (rail ? 216 : 432) : 0, cost = L => Math.floor(L / 216) + (L % 216 ? 1 : 0), can = L => L === 0 || (L >= 72 && L % 36 === 0) || (rail && (L === 54 || (L >= 126 && L % 18 === 0)));
    const dirOf = (x, back) => { const p = this.port(x.pc.uid, back ? x.a : x.b), d = p.dir.clone().setZ(0).normalize(); return back ? d.negate() : d; };
    const sign = x => { const u = dirOf(x, true), v = dirOf(x, false); return Math.sign(Math.round((u.x * v.y - u.y * v.x) * 10)); }, found = [];
    for (let s = 0; s < (R.loop ? n : n - 2); s++) for (let k = 1; k <= Math.min(n - (R.loop ? 1 : 2), 14); k++) {
      const at = i => R.list[(i + n) % n], cut = []; if (!R.loop && s + k >= n - 1) break; const i0 = R.loop ? s : s + 1; let ok = true; for (let i = 0; i < k; i++) { const x = at(i0 + i); if (!plain(x)) { ok = false; break; } cut.push(x); } if (!ok) break;
      if (must && !cut.some(x => x.pc.uid === must)) continue; const A = this.port(at(i0 - 1).pc.uid, at(i0 - 1).b), B = this.port(at(i0 + k).pc.uid, at(i0 + k).a); if (!A || !B || at(i0 - 1).stop && !at(i0 - 1).b || Math.abs(A.dir.z) > .02 || Math.abs(B.dir.z) > .02) continue;
      const bends = cut.map((x, i) => ({ x, i, t: x.e.type === 'curve' ? sign(x) : 0 })).filter(q => q.x.e.type !== 'straight'); if (bends.length > 5 || bends.some(q => q.x.e.type === 'sbend')) continue;
      const ahead = A.dir.clone().setZ(0).normalize(), left = new THREE.Vector3().crossVectors(UP, ahead), d = B.pos.clone().sub(A.pos), X = d.dot(ahead), Y = d.dot(left); if (Math.abs(d.z) > 1) continue; const home = must ? cut.findIndex(x => x.pc.uid === must) : -1;
      const spots = turned ? bends.map((q, v) => ({ v, far: home < 0 ? 0 : Math.abs(q.i - home) })) : [...Array(bends.length + 1).keys()].map(v => ({ v, far: home < 0 ? 0 : Math.min(...cut.map((x, i) => i).filter(i => bends.filter(q => q.i < i).length === v && x0(cut[i])).map(i => Math.abs(i - home)), 9) }));
      for (const { v, far } of spots) {
        const free = bends.filter((_, i) => !(turned && i === v)), combos = free.reduce((o, q) => o.flatMap(c => (free.length <= 2 ? ['S', 'M', 'L'] : [q.x.e.size]).map(f => [...c, f])), [[]]);
        for (const c of combos) {
          const moves = bends.map(q => ({ t: q.t })); let ci = 0, changed = 0; moves.forEach((m, i) => { if (turned && i === v) m.via = true; else { m.f = c[ci]; if (free[ci].x.e.size !== c[ci]) changed++; ci++; } }); if (!turned) moves.splice(v, 0, { via: true, t: 0 });
          let h = 0, x = 0, y = 0; const heads = [0]; for (const m of moves) { const [cx, cy] = DIR[h], f = m.via ? span : F[m.f]; x += f * (cx - (m.t ? m.t * cy : 0)); y += f * (cy + (m.t ? m.t * cx : 0)); h = (h + m.t + 4) % 4; heads.push(h); }
          for (let cu = high ? v : -1; cu >= (high ? 0 : -1); cu--) for (let cd = high ? v + 1 : -1; cd < (high ? heads.length : 0); cd++) {
            let ax = X - x, ay = Y - y; for (const q of high ? [cu, cd] : []) { ax -= climb * DIR[heads[q]][0]; ay -= climb * DIR[heads[q]][1]; }
            const g = rail ? 18 : 36, qx = Math.round(ax / g) * g, qy = Math.round(ay / g) * g; if (Math.hypot(ax - qx, ay - qy) > PLAY - .2) continue;
            const idx = s => heads.map((q, i) => q === s ? i : -1).filter(i => i >= 0), put = (q, plus, minus) => { const pos = q >= 0 ? plus : minus, neg = q >= 0 ? minus : plus, L = Math.abs(q); if (!L) return [[]]; if (can(L)) return pos.map(i => [[i, L]]); for (const e of [72, 108, 144]) if (pos.length && neg.length && can(L + e)) return [[[pos[0], L + e], [neg[0], e]]]; return []; };
            for (const wx of put(qx, idx(0), idx(2))) for (const wy of put(qy, idx(1), idx(3))) {
              const run = heads.map(() => 0); for (const [i, L] of [...wx, ...wy]) run[i] += L; const size = run.reduce((a, L) => a + cost(L), 0) + moves.length;
              found.push({ n: size + k * .9 + changed * .5 + far * .7 + (high ? Math.abs(cu - v) + cd - v - 1 : 0) * .8, A, cut, moves, run, cu, cd });
            }
          }
        }
      }
      if (Date.now() - t0 > ms * .5) { s = n; break; }
    }
    found.sort((a, b) => a.n - b.n); const split = L => { const o = []; let r = L; if (rail && r % 36) { o.push('54'); r -= 54; } while (r >= 288 || r === 216) { o.push('216'); r -= 216; } if (r === 252) { o.push('144', '108'); r = 0; } if (r === 180) { o.push('108', '72'); r = 0; } if (r) o.push(String(r)); return o; };
    const base = this.issues(null).length, tried = new Map();
    for (const f of found.slice(0, 160)) {
      if (Date.now() - t0 > ms) break; const gone = new Set(f.cut.map(x => x.pc)), t = new Layout(this.cat, this.pieces.filter(p => !gone.has(p))), list = [], seq = [], up = r => { for (let k = 0; k < (rail ? 1 : 2); k++) seq.push({ type: 'climb', size: 'Straight', rise: r }); };
      f.run.forEach((L, i) => { if (f.cd === i) up(-1); for (const s of split(L)) seq.push({ type: 'straight', size: s }); if (f.cu === i) up(1); const m = f.moves[i]; if (m) seq.push(m.via ? { via: true, turn: m.t } : { type: 'curve', size: m.f, turn: m.t }); });
      let at = t.port(f.A.uid, f.A.name), end = t.graph().open, ok = true; const last = f.cut[f.cut.length - 1], first = f.cut[0], B = this.port(last.pc.uid, last.b);
      for (const s of seq) { const o = t.options(sys, at, s.via ? x => x === e : x => x.type === s.type && x.size === s.size).filter(o => o.ok && (s.turn === undefined || Math.sign(o.turn) === s.turn) && (s.rise === undefined || Math.sign(o.rise) === s.rise)), c = o.find(o => o.mirror === !!o.e.default_mirror) || o[0]; if (!c) { ok = false; break; } const pc = t.add(c); if (s.via) f.via = pc.uid; list.push(c); at = t.port(pc.uid, c.exit); }
      if (!ok || at.pos.distanceTo(B.pos) > PLAY || at.dir.dot(B.dir) < .999) continue;
      if (t.issues(null).length <= base) return { drop: [...gone].map(p => p.uid), list, from: { uid: f.A.uid, port: f.A.name }, k: seq.findIndex(s => s.via) };
    }
    return null;
  }
}

// ------------------------------------------------------------------ the build bar's shapes
const x0 = x => x.e.type === 'straight';
const is = (...t) => e => t.includes(e.type);
export const TILES = [
  { id: 'straight', label: 'Straight', of: is('straight', 'diagonal') },
  { id: 'left', label: 'Left', of: is('curve', 'curve 45'), want: o => o.turn > 0 },
  { id: 'right', label: 'Right', of: is('curve', 'curve 45'), want: o => o.turn < 0 },
  { id: 'up', label: 'Up', of: is('climb'), want: o => o.rise > 1 },
  { id: 'down', label: 'Down', of: is('climb'), want: o => o.rise < -1 },
  { id: 'bridge', label: 'Bridge', of: is('bridge') },
  { id: 'lift', label: 'Lift bridge', of: is('lift') },
  { id: 'over', label: 'Over', section: { road: ['up', 'up', 'bridge', 'down', 'down'], rail: ['up', 'bridge', 'down'] } },
  { id: 'station', label: 'Junction Hall', of: e => e.type === 'station' && e.size === 'Junction', kin: is('station'), wide: true },
  { id: 'central', label: 'Central Station', of: e => e.type === 'station' && e.size === 'Central', kin: is('station'), wide: true },
  { id: 'shed', label: 'Engine shed', of: e => e.type === 'station' && e.size === 'Shed', kin: is('station'), wide: true },
  { id: 'tunnel', label: 'Tunnel', of: is('tunnel', 'tunnel climb') },
  { id: 'cliff', label: 'Cliff', of: is('cliff', 'cliff climb') },
  { id: 'sbend', label: 'S-bend', of: is('sbend') },
  { id: 'bank', label: 'Banked curve', of: is('bank') },
  { id: 'double', label: 'Double track', of: is('double') },
  { id: 'fork', label: 'Fork', of: is('fork'), want: o => o.port === 'in' },
  { id: 'merge', label: 'Merge', of: e => e.type === 'merge' || (e.type === 'fork' && e.sys === 'road'), want: o => o.port !== 'in' },
  { id: 'crossing', label: 'Crossing', of: e => e.type === 'crossing' && e.sys !== 'both' },
  { id: 'level', label: 'Level', of: e => e.type === 'crossing' && e.sys === 'both' },
  { id: 'turntable', label: 'Turntable', of: is('turntable'), only: 'rail', wide: true },
  { id: 'ramp', label: 'Exit ramp', of: e => e.type === 'end' && e.size === 'Ramp', only: 'road' },
  { id: 'stop', label: 'End stop', of: e => e.type === 'end' && e.size !== 'Ramp' },
  { id: 'start', label: 'Start', of: is('start'), only: 'road' },
  { id: 'loop', label: 'Loop', of: is('loop'), only: 'road', wide: true },
  { id: 'adapter', label: 'Adapter', of: is('adapter'), only: 'rail' },
];
export const tileOf = (e, o) => TILES.find(t => t.of && t.of(e) && (!t.want || !o || t.want(o)));
export function sizeLabel(e) { return e.type === 'tunnel climb' || e.type === 'cliff climb' ? (e.size === 'Curve M' ? 'Slope, curve' : 'Slope') : e.type === 'curve 45' ? '45°' : e.type === 'curve' ? e.size.replace('Brio large', 'Brio').replace('Brio small', 'Brio small') : e.size; }
