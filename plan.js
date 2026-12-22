// Options. One question, asked everywhere: "cut the track here, put this in: what else could give, and by how much?"
// Finishing a loop, changing or adding a piece in a closed one, taking pieces out, getting round a collision and laying a
// stretch another way are all that question. A planner is a generator that hands over one outcome after another, small
// changes first, so the screen stays live while it looks. Nothing here changes the layout it was given.
import * as THREE from 'three';
import { Layout, PLAY, PARTNER, mate, frame, localPorts, xport, rowMajor, fromRows, kindOf } from '#model';
import { Route, sign, plain } from '#mend';

const Z = new THREE.Vector3(0, 0, 1), sysOf = k => k === 'brio' ? 'rail' : 'road', opp = g => g === 'male' ? 'female' : g === 'female' ? 'male' : null;
const level = p => Math.abs(p.dir.z) < .01, still = m => m.elements.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < (i > 11 && i < 15 ? .06 : 1e-3)), keyOf = m => m && !still(m) ? m.elements.map(v => Math.round(v * 20)).join() : '';
const clone = p => ({ ...p });                    // the matrix is shared on purpose: it is only ever replaced, and what is known about it stays known
const count = list => { const m = new Map(); for (const e of list) m.set(e.id, { e, n: (m.get(e.id)?.n || 0) + 1 }); return m; };
export const bare = e => e.name.replace(/^(Raised )?(Rail|Road) /i, (_, r) => r ? 'raised ' : '').replace(/, floor$/, '').replace(/^./, c => c.toUpperCase());
export const names = list => { const both = new Set(list.map(e => e.sys).filter(s => s !== 'both')).size > 1; return [...count(list).values()].sort((a, b) => b.n - a.n).map(({ e, n }) => (n > 1 ? n + ' × ' : '') + (both ? e.name.replace(/, floor$/, '') : bare(e))).join(', '); };
const pieces = (L, rail) => { const o = []; let r = L; if (rail && r % 36) { o.push(54); r -= 54; } while (r >= 288 || r === 216) { o.push(216); r -= 216; } if (r === 252) { o.push(144, 108); r = 0; } if (r === 180) { o.push(108, 72); r = 0; } if (r) o.push(r); return o; };
const can = (L, rail) => L === 0 || (L >= 72 && L % 36 === 0) || (rail && (L === 54 || (L >= 126 && L % 18 === 0)));

// what a layout looks like, however its straights are cut up and wherever it lies: two outcomes with the same shape are one
const shapeKey = lay => { const l = lay.pieces.map(p => [p, lay.e(p)]).filter(([, e]) => e.type !== 'straight').map(([p, e]) => { const P = lay.ports(p), q = P[0] || { pos: { x: p.matrix[0][3], y: p.matrix[1][3], z: 0 } }; let x = 0, y = 0; for (const r of P) { x += r.pos.x; y += r.pos.y; } return { k: e.id + (P.length === 2 && Math.abs(P[0].dir.dot(P[1].dir)) < .9 ? '' : ''), x: x / (P.length || 1), y: y / (P.length || 1), z: q.pos.z }; }), x0 = Math.min(...l.map(a => a.x)), y0 = Math.min(...l.map(a => a.y)); return l.map(a => `${a.k}@${Math.round((a.x - x0) / 6)},${Math.round((a.y - y0) / 6)}`).sort().join(';'); };
// The track around a cut. rest: what comes after it in driving order [{ pc, e, a, b, stop }] (in by a, out by b), in a loop all the
// way back to the cut. hold: the end before the cut. far: the end after it. seq: what goes in (options already placed at hold).
class Cut {
  constructor(lay, o) {
    this.made = o; Object.assign(this, { lay, loop: false, cut: [], seq: [], keep: null, avoid: [], gone: null, away: 0, linked: true }, o); const n = this.n = this.rest.length;
    this.pa = this.rest.map(x => lay.port(x.pc.uid, x.a)); this.pb = this.rest.map(x => x.b ? lay.port(x.pc.uid, x.b) : null); this.gap = !this.seq.length; this.rail = this.hold.kind === 'brio';
    const lab = new Layout(lay.cat, lay.pieces.filter(p => !this.cut.includes(p.uid))); this.base = lab; this.end = this.hold; for (const c of this.seq) this.end = xport(localPorts(c.e, c.mirror).find(p => p.name === c.exit) || { ...this.hold }, c.M);
    this.sexed = !(this.gap && this.far && this.rail && this.hold.gender && this.far.gender && this.hold.gender === this.far.gender);      // two pegs: they can meet but not join
    this.D = this.far && mate(this.end).multiply(frame(this.far).invert()); const e = this.D?.elements; this.flat = !!e && e[10] > .99995 && Math.abs(e[14]) < 1; this.straight = this.flat && Math.abs(e[0] - 1) < 1e-3; if (this.flat) e[14] = 0;
    // what hangs off the track without being on it: it moves with the piece it hangs on, or, held in two places, keeps both together
    const on = new Set([...this.rest.map(x => x.pc.uid), ...this.cut]), idx = new Map(); this.rest.forEach((x, i) => (idx.get(x.pc.uid) || idx.set(x.pc.uid, []).get(x.pc.uid)).push(i)); this.idx = idx; this.hang = []; const seen = new Set();
    for (const p of lay.pieces) { if (on.has(p.uid) || seen.has(p.uid)) continue; const set = new Set([p.uid]), at = new Set(), st = [p.uid]; while (st.length) for (const q of lay.neighbours(st.pop())) { const u = q.other.uid; if (this.cut.includes(u) || q.mine.uid === this.hold.uid && q.mine.name === this.hold.name) continue;          // the joint that is being cut holds nothing
        if (on.has(u)) { idx.get(u).forEach(i => at.add(i)); continue; } if (!set.has(u)) { set.add(u); st.push(u); } } set.forEach(u => seen.add(u)); this.hang.push({ set, at: [...at], fixed: set.has(this.hold.uid) }); }
    this.ids = new Set(lay.issues(null).filter(i => i.type !== 'high').map(i => i.id)); const real = !!this.hold.uid; this.opens = this.cut.length ? lab.graph().open.length + (real ? -1 : 1) + (this.far ? -1 : 1) - (this.gap ? (real ? 0 : 1) + (this.far ? 0 : 1) : 0) : lay.graph().open.length - (this.gap && this.far ? 2 : 0);
  }
  // tr: how each piece of `rest` moves (null: stays). adds: placed options. -> the new layout, or null if it would pull something apart
  make(tr, drop, adds) {
    const { lay, rest } = this, to = new Map(), gone = new Set(drop); let torn = false; for (let i = 0; i < this.n; i++) { const u = rest[i].pc.uid; if (gone.has(u)) continue; const k = keyOf(tr[i]); if (to.has(u) && keyOf(to.get(u)) !== k) return null; to.set(u, k ? tr[i] : null); }
    for (const h of this.hang) { const ks = new Set(h.at.filter(i => !gone.has(rest[i].pc.uid)).map(i => keyOf(tr[i]))); if (h.fixed) ks.add(''); if (ks.size > 1) { if (!this.tear) return null; torn = true; continue; } const i = h.at.find(i => keyOf(tr[i])); if (i !== undefined && !h.fixed) for (const u of h.set) to.set(u, tr[i]); }
    const P = [], cut = new Set(this.cut); for (const p of lay.pieces) { if (gone.has(p.uid) || cut.has(p.uid)) continue; const q = clone(p), m = to.get(p.uid); if (m) q.matrix = rowMajor(m.clone().multiply(fromRows(q.matrix))); P.push(q); }
    const t = new Layout(lay.cat, P), mine = this.seq.map((c, i) => { const q = t.add(c); if (this.keep && !i) q.uid = this.keep; t.touch(); return q.uid; }); return { lay: t, mine, fresh: adds.map(c => t.add(c).uid), drop: [...gone], torn };
  }
  // Another loop hangs on this one in two places that no longer move together: that loop is mended in its turn
  *heal(r) {
    if (!r || !r.torn) return r; const had = new Set(this.lay.pieces.map(p => p.uid)), loose = new Set(r.lay.graph().open.map(p => p.uid + '.' + p.name)), J = this.lay.graph().joints.filter(([a, b]) => loose.has(a.uid + '.' + a.name) && loose.has(b.uid + '.' + b.name)); r.also = null;
    for (const [a, b] of J) {
      if (!r.lay.get(a.uid) || !r.lay.get(b.uid)) return null; if (r.lay.graph().joined.has(a.uid + '.' + a.name) && r.lay.graph().joined.has(b.uid + '.' + b.name)) continue; let best = null, n = 0; r.also = sysOf(a.kind);
      for (const x of r.lay.planJoin({ uid: a.uid, port: a.name }, { uid: b.uid, port: b.name })) { yield null; if (x && x.more || n++ > 260) break; if (x && x.lay && !x.left && !x.open && (!best || x.score < best.score)) { best = x; if (x.score < 3) break; } }
      if (!best) return null; const out = new Set(best.drop); r = { ...r, lay: best.lay, fresh: [...r.fresh.filter(u => !out.has(u)), ...best.fresh], drop: [...r.drop, ...best.drop.filter(u => had.has(u))] };
    }
    return r;
  }
  *see(r, how) { if (r && r.torn) { r = yield* this.heal(r); if (r) how.also = r.also; } const p = this.judge(r, how); yield p; return p; }
  // Is it any good, what does it cost, and how to say it
  judge(r, how = {}) {
    // no track at all is not an answer
    if (!r || this.gap && this.n && !r.fresh.length && r.drop.length >= this.n) return null; const { lay } = this, t = r.lay; this.settle(r);const was = new Map(lay.pieces.map(p => [p.uid, p])), moved = t.pieces.filter(p => { const o = was.get(p.uid); return o && !r.mine.includes(p.uid) && o.matrix.some((row, i) => row.some((v, j) => Math.abs(v - p.matrix[i][j]) > (j === 3 ? .1 : 2e-3))); }).map(p => p.uid);
    const touched = new Set([...r.mine, ...r.fresh, ...moved]), side = new Set(this.seq.flatMap((c, i) => c.e.P.filter(p => p.name !== c.port && p.name !== c.exit).map(p => r.mine[i] + '.' + p.name))), open = t.graph().open.filter(p => !side.has(p.uid + '.' + p.name)).length; if (!how.open && open > this.opens) return null;
    const left = t.issues(null, touched).filter(i => i.type !== 'high' && !this.ids.has(i.id)); if (this.gone) { if (t.issues(null).some(i => i.id === this.gone)) return null; if (left.length) return null; }
    const E = u => lay.e(was.get(u)), into = r.fresh.map(u => t.e(t.get(u))), out = [...r.drop, ...(this.gap ? this.cut : [])].map(E), A = count(into), B = count(out), fresh = [], spare = []; for (const [k, { e, n }] of A) for (let i = 0; i < n - (B.get(k)?.n || 0); i++) fresh.push(e); for (const [k, { e, n }] of B) for (let i = 0; i < n - (A.get(k)?.n || 0); i++) spare.push(e);
    const p = { ...r, moved, left: left.length, open: how.open ? open - this.opens : 0, into, out, fresh_: fresh, spare, how }; p.title = title(this, p); p.sig = (how.open ? 'open' : '') + shapeKey(t) + (into.length + out.length ? '' : '|'); if (this.gap && p.sig.replace('|', '') === (this.key ||= shapeKey(lay)) && this.cut.length && !how.open) return null; p.score = fresh.length + spare.length * .5 + into.length * .12 + Math.min(moved.length, 40) * .03 + left.length * 6 + (how.cost || 0) + (how.open ? 30 : 0); if (left.length && !how.open) { p.issues = left; (this.soft ||= new Map()).set(p.sig, p); } if (!left.length && !how.open) this.found = (this.found || 0) + 1; return p;
  }
  // The bigger part of the track stays where it is: if more would move than stay, move the smaller part instead
  settle(r) {
    const t = r.lay, was = new Map(this.lay.pieces.map(p => [p.uid, p])), start = r.mine[0] || this.rest[0]?.pc.uid; if (!start || !t.get(start)) return; const comp = t.reach(start, null), groups = new Map();
    for (const u of comp) { const o = was.get(u), p = t.get(u); if (!o || r.mine.includes(u)) continue; const m = fromRows(p.matrix).multiply(fromRows(o.matrix).invert()), k = keyOf(m), g = groups.get(k) || { m, n: 0 }; g.n++; groups.set(k, g); }
    const [k, g] = [...groups].sort((a, b) => b[1].n - a[1].n)[0] || []; if (!k || g.n <= 1.3 * (groups.get('')?.n || 0)) return; const X = g.m.clone().invert(); for (const u of comp) { const p = t.get(u); p.matrix = rowMajor(X.clone().multiply(fromRows(p.matrix))); } t.touch();
  }
  none() { return this.rest.map(() => null); }

  // 1. Straights make up for it: one stretch, or two, get longer or shorter. need: how far the end is from where it should be.
  *straights(need = null, bulge = false) {
    if (!need) { if (!this.D) return; need = { x: -this.D.elements[12], y: -this.D.elements[13] }; }
    const { n, pa, pb, rest, rail, hold } = this, slots = []; if (!this.straight && !bulge || !this.linked) return;
    for (let i = 0; i <= n; i++) {
      if (i === n && !this.loop) break; const d0 = i < n ? pa[i].dir.clone().negate() : hold.dir.clone(); if (Math.abs(d0.z) > .01 || i < n && !pa[i]) continue; const d = { x: Math.round(d0.x * 1e4) / 1e4, y: Math.round(d0.y * 1e4) / 1e4 }; let L = 0, k = i;
      while (k < n && rest[k].e.type === 'straight' && !rest[k].e.hidden && pb[k] && plain(this.lay, rest[k])) { L += Math.round(pb[k].pos.distanceTo(pa[k].pos)); k++; } slots.push({ i, k, d, L, z: i < n ? pa[i].pos.z : hold.pos.z }); if (k > i) i = k - 1 + (k >= n ? 1 : 0);
    }
    const fit = (s, dl) => { const L = s.L + dl; return Math.abs(dl) > 1 && L >= 0 && can(Math.round(L), rail) && Math.abs(L - Math.round(L)) < 1.2 ? Math.round(L) : null; }, along = (d, v) => v.x * d.x + v.y * d.y, off = (d, v) => Math.abs(v.x * d.y - v.y * d.x), all = [], len = Math.hypot(need.x, need.y);
    if (len > 1) for (const s of slots) { const a = along(s.d, need); if (off(s.d, need) < 1 && fit(s, a) !== null) all.push([[s, fit(s, a)]]); }
    for (let p = 0; p < slots.length; p++) for (let q = p + 1; q < slots.length; q++) {
      const u = slots[p], v = slots[q], det = u.d.x * v.d.y - u.d.y * v.d.x;
      if (Math.abs(det) > .3) { if (len < 1) continue; const a = (need.x * v.d.y - need.y * v.d.x) / det, b = (u.d.x * need.y - u.d.y * need.x) / det; if (fit(u, a) !== null && fit(v, b) !== null) all.push([[u, fit(u, a)], [v, fit(v, b)]]); }
      else if (off(u.d, need) < 1) for (const e of [36, 72, 108, 144, 216, -36, -72, -108, -144, -216]) { const a = along(u.d, need) - e, b = e * (u.d.x * v.d.x + u.d.y * v.d.y); if (fit(u, a) !== null && fit(v, b) !== null) all.push([[u, fit(u, a)], [v, fit(v, b)]]); }
    }
    const mine = hold.dir, near = s => Math.min(s.i, n - s.k), price = P => P.reduce((a, [s, L]) => { const now = pieces(s.L, rail), then = pieces(L, rail), b = [...now]; let add = 0; for (const z of then) { const i = b.indexOf(z); if (i >= 0) b.splice(i, 1); else add++; } return a + add + b.length * .5 + (this.away && near(s) === 0 && s.d.x * mine.x + s.d.y * mine.y > .5 ? this.away : 0) + near(s) * .004; }, 0) + (P.length - 1) * .3;
    all.sort((a, b) => price(a) - price(b)); let ok = 0, tries = 0;
    const part = bulge && this.two, of = (u, tr) => { const i = this.idx.get(u)?.[0]; if (i !== undefined) return keyOf(tr[i]); const h = this.hang.find(h => h.set.has(u)); return h && h.at.length ? keyOf(tr[h.at[0]]) : ''; }; let asked = 0;
    for (const P of all.slice(0, bulge ? 6000 : 260)) {
      const by = new Map(P.map(([s, L]) => [s.i, [s, L]])), tr = this.none(), drop = [], adds = []; let x = -need.x, y = -need.y, good = true, i = 0; if (bulge) x = y = 0;
      while (i <= n && good) {
        const e = by.get(i); if (e) { by.delete(i); const [s, L] = e, port = i < n ? pa[i] : null, p0 = port ? port.pos : hold.pos; let g = { kind: hold.kind, gender: port ? opp(port.gender) : hold.gender, pos: new THREE.Vector3(p0.x + x, p0.y + y, p0.z), dir: new THREE.Vector3(s.d.x, s.d.y, 0), up: Z };
          for (const z of pieces(L, rail)) { const o = this.base.optionAt(g, x => x.type === 'straight' && x.size === String(z)); if (!o) { good = false; break; } adds.push(o); g = xport(localPorts(o.e, o.mirror).find(q => q.name === o.exit), o.M); } for (let q = s.i; q < s.k; q++) drop.push(rest[q].pc.uid); x += s.d.x * (L - s.L); y += s.d.y * (L - s.L); if (s.k > i) { i = s.k; continue; } }
        if (i < n && Math.hypot(x, y) > .5) tr[i] = new THREE.Matrix4().makeTranslation(x, y, 0); i++;
      }
      if (!good || Math.hypot(x, y) > PLAY - .3) continue; if (part) { const [u, v] = this.two; if (of(u, tr) === of(v, tr)) { if (!(++asked & 63)) yield null; continue; } } const r = yield* this.see(this.make(tr, drop, adds), { kind: 'straights', by: P.reduce((a, [s, L]) => a + L - s.L, 0), parts: P.map(([s, L]) => ({ L: L - s.L, near: near(s) })), cost: P.reduce((a, [s]) => a + (this.away && near(s) === 0 && s.d.x * mine.x + s.d.y * mine.y > .5 ? this.away : 0), 0) });
      if (r && !r.left && ++ok >= (this.tear ? 3 : 6) || this.tear && ++tries > 14) return;
    }
  }
  // 2. A stretch is laid another way. The first m pieces after the cut move along, the next k come out, and a way is found across.
  *stretch(k0, k1, nodes, { most = 1, wide = false, ends = false } = {}) {
    const { n, rest, D } = this, last = this.loop ? n : n - 1; if (!this.linked) return;
    for (let k = k0; k <= Math.min(k1, last); k++) {
      const ms = []; for (let m = 0; m + k <= last; m++) ms.push(m); ms.sort((a, b) => Math.min(a, last - k - a) - Math.min(b, last - k - b)); ms.length = Math.min(ms.length, ends ? 6 : 26);
      for (const m of ms) {
        if (m && !this.flat || !m && !k && this.gap) continue; let ok = true; for (let i = m; i < m + k; i++) if (!plain(this.lay, rest[i])) { ok = false; break; } if (!ok || this.gap && m + k === n && !m) continue;
        const tr = this.none(); if (m) tr.fill(D, 0, m); const drop = rest.slice(m, m + k).map(x => x.pc.uid), b = this.make(tr, drop, []); yield null; if (!b) continue;
        const s0 = b.mine[0], s1 = b.mine[b.mine.length - 1], c0 = this.seq[0], c1 = this.seq[this.seq.length - 1], A = m ? b.lay.port(rest[m - 1].pc.uid, rest[m - 1].b) : c1 ? b.lay.port(s1, c1.exit) : this.hold, B = m + k < n ? b.lay.port(rest[m + k].pc.uid, rest[m + k].a) : c0 ? b.lay.port(s0, c0.port) : b.lay.port(rest[0].pc.uid, rest[0].a); if (!A || !B || !level(A) || !level(B)) continue;
        const R = new Route(b.lay, A, B, { n: most, nodes, max: k + 6, wide }); while (!R.step(8)) yield null;
        for (const w of R.out) yield* this.see(this.make(tr, drop, w.list), { kind: 'way', near: Math.min(m, last - k - m), way: w });
      }
    }
  }
  // 3. Straight across the gap, then with a few pieces taken back on either side of it
  *across(k1, nodes, most = 1) {
    if (!this.gap || !this.far) return; const { n, rest } = this;
    if (!this.neat && !this.cut.length && this.hold.uid && this.far.uid) { this.neat = 1; const l = this.lay.finish({ uid: this.hold.uid, port: this.hold.name }, { uid: this.far.uid, port: this.far.name }, { limit: 60 }); if (l && l.length) yield this.judge(this.make(this.none(), [], l), { kind: 'across', near: 0, back: 0 }); }      // the tidy one, on the grid
    for (let k = 0; k <= k1; k++) for (let i = 0; i <= k; i++) {
      const j = k - i, A = j ? this.backA(j) : { port: this.hold, drop: [] }, B = i ? this.frontB(i) : { port: this.far, drop: [] }; if (!A || !B || !level(A.port) || !level(B.port) || A.drop.some(u => B.drop.includes(u))) continue;
      const drop = [...A.drop, ...B.drop], b = this.make(this.none(), drop, []); yield null; if (!b) continue; const R = new Route(b.lay, A.port, B.port, { n: k ? 1 : most, nodes: k ? nodes : nodes * 3, max: Math.max(12, k + 8), avoid: k ? null : this.avoid }); while (!R.step(8)) yield null;
      for (const w of R.out) yield this.judge(this.make(this.none(), drop, w.list), { kind: 'across', near: 0, way: w, back: k });
    }
  }
  frontB(i) { const l = this.linked ? this.rest : this.front; if (!l || i >= l.length) return null; const c = l.slice(0, i); return c.every(x => plain(this.lay, x)) ? { port: this.lay.port(l[i].pc.uid, l[i].a), drop: c.map(x => x.pc.uid) } : null; }
  backA(j) { const l = this.linked ? [...this.rest].reverse().map(x => ({ ...x, a: x.b, b: x.a })) : this.back; if (!l || j >= l.length) return null; const c = l.slice(0, j); return c.every(x => plain(this.lay, x)) ? { port: this.lay.port(l[j].pc.uid, l[j].a), drop: c.map(x => x.pc.uid) } : null; }
  // 4. Nothing else changes, or everything after it simply moves along
  *plainly() {
    if (!this.far) { yield this.judge(this.make(this.none(), [], []), { kind: 'none' }); return; }
    if (!this.gap && still(this.D)) { yield this.judge(this.make(this.none(), [], []), { kind: 'none' }); return; }
    if (this.gap && this.sexed && still(this.D)) { yield this.judge(this.make(this.none(), [], []), { kind: 'none' }); return; }
    if (!this.loop && this.flat && this.sexed) yield this.judge(this.make(this.rest.map(() => this.D), [], []), { kind: 'along' });
  }
  // 5. Leave it open on the far side for now, to go on from there
  *later() {
    if (this.gap) { yield this.judge(this.make(this.none(), [], []), { kind: 'open', open: true }); return; } if (!this.far) return; const { n, rest } = this;
    const mid = [...Array(n).keys()].sort((a, b) => Math.abs(a - n / 2) - Math.abs(b - n / 2)); let first = null;
    for (const m of mid) { if (m && !this.flat || !m || !this.loop) continue; const tr = this.none(); tr.fill(this.D, 0, m); const r = this.judge(this.make(tr, [], []), { kind: 'open', open: true, at: { uid: rest[m - 1].pc.uid, port: rest[m - 1].b } }); yield null; if (r && !r.left) { yield r; return; } first ||= r; }
    for (let k = 1; k < n; k++) { if (!plain(this.lay, rest[k - 1])) break; const r = this.judge(this.make(this.none(), rest.slice(0, k).map(x => x.pc.uid), []), { kind: 'open', open: true }); yield null; if (r && !r.left) { yield r; return; } first ||= r; } yield first || this.judge(this.make(this.none(), [], []), { kind: 'open', open: true, cost: 9 });
  }
  *all() {
    yield* this.easy(); yield* this.both(); if (!this.found) yield* this.instead(); yield* this.onward(); yield { last: 1 }; yield* this.hard();
  }
  // It fits, but now it is in something else's way: clear that too, and so on. The whole chain is one outcome, with its steps.
  *onward() {
    if (this.gone) return; const soft = [...(this.soft?.values() || [])].sort((a, b) => a.score - b.score).slice(0, 5); let ok = 0;
    for (const p of soft) {
      let lay = p.lay, todo = p.issues, steps = []; const keep = new Set(p.mine);
      for (let s = 0; s < 4 && todo.length; s++) {
        let best = null, n = 0; for (const x of lay.planClear(todo[0], { keep, quick: true })) { yield null; if (n++ > 220) break; if (!x || !x.lay || x.left || x.open || x.how.kind === 'rm') continue; if (!best || x.score < best.score) best = x; if (best.score < 2.6) break; }
        if (!best) break; steps.push(best.title); lay = best.lay; todo = lay.issues(null).filter(i => i.type !== 'high' && !this.ids.has(i.id));
      }
      if (todo.length) continue; const had = new Set(this.lay.pieces.map(x => x.uid)), now = new Set(lay.pieces.map(x => x.uid)), r = this.judge({ lay, mine: p.mine, fresh: lay.pieces.filter(x => !had.has(x.uid) && !keep.has(x.uid)).map(x => x.uid), drop: [...had].filter(u => !now.has(u) && !this.cut.includes(u)) }, { ...p.how, cost: (p.how.cost || 0) + steps.length }); if (!r || r.left) continue;
      r.title = p.title; r.steps = [p.title, ...steps]; yield r; if (++ok > 2) return;
    }
  }
  // the next sizes up and down, if the one asked for will not close
  *instead() {
    let ok = 0; for (const c of this.others || []) { const k = new Cut(this.lay, { ...this.made, seq: seqAt(this.base, sysOf(this.hold.kind), this.hold, c) }); k.word = this.word; for (const g of [k.plainly(), k.straights(), k.both(), k.stretch(0, 2, 160)]) { let hit = false; for (const p of g) { if (p && p.lay && !p.left && !p.open) { p.title = `${bare(c.e)} instead`; p.score += 3; p.into = [...p.into]; p.instead = c.e; yield p; hit = true; break; } yield null; } if (hit) { ok++; break; } } if (ok > 1) return; }
  }
  *both() { if (!this.hang.some(h => h.at.length > 1) || !this.loop && !(this.gap && this.linked)) return; this.tear = true; if (this.straight) yield* this.straights(); yield* this.stretch(0, 2, 160); this.tear = false;
  }
  *easy() {
    const { n } = this; yield* this.plainly(); if (this.gap && this.sexed && !this.avoid.length && this.far && this.linked && this.straight) yield* this.straights(); if (!this.gap && this.loop) yield* this.straights(); if (!this.linked || this.seq.length || this.cut.length) yield* this.later();
    if (this.gap) yield* this.across(0, 2500, 4); if (this.linked && this.far && (!this.gap || this.sexed)) { yield* this.stretch(0, 3, 160); yield* this.across(2, 900); yield* this.stretch(1, 6, 900); }
    yield* this.across(4, 1200); yield { more: 1 };
  }
  *hard() {
    const { n } = this; if (this.linked && this.far) yield* this.stretch(2, Math.min(n, 9), 3500, { most: 2, ends: true }); yield* this.across(9, 3500); if (this.linked && this.far) yield* this.stretch(4, Math.min(n, 16), 9000, { wide: true, ends: true }); yield* this.across(14, 9000);
  }
}

// a few words for an outcome
function title(c, p) {
  const { how, into, out, moved, fresh_, spare } = p, new_ = t => fresh_.some(e => e.type === t) && !spare.some(e => e.type === t), it = c.word || 'it';
  if (how.kind === 'open') return c.gap ? 'Leave the gap' : how.at ? 'Leave a gap across from it' : 'Leave it open after it';
  if (how.kind === 'none') return c.gap ? 'They meet as they are' : 'Nothing else changes'; if (how.kind === 'along') return c.gap ? 'Bring them together' : 'The rest moves along';
  if (how.kind === 'shift') return how.by > 0 ? `Move that side out ${Math.round(how.by)} mm` : `Move that side in ${Math.round(-how.by)} mm`; if (how.kind === 'rm') return `Take out ${how.name}`; if (how.kind === 'as') return how.name;
  if (!c.gap && !fresh_.length && spare.length === 1 && how.near === 0) return `In place of ${bare(spare[0])}`;
  const S = [...into, ...out].every(e => e.type === 'straight');
  if (how.kind === 'straights' || S) { const P = how.parts || [], up = P.filter(x => x.L > 0).length, dn = P.filter(x => x.L < 0).length, close = P.length && P.every(x => x.near === 0); if (!into.length && out.length === 1 && close) return `In place of ${bare(out[0])}`; if (up && dn) return close ? 'Trade straights beside it' : 'Trade straights'; if (P.length) return `${up ? 'Longer' : 'Shorter'} straight${P.length > 1 ? 's' : ''} ${close ? 'next to ' + it : P.length > 1 ? 'on two sides' : 'across from ' + it}`; if (c.gap && !how.back) return 'Straight across'; const L = l => l.reduce((a, e) => a + (+e.size || 0), 0), d = L(into) - L(out), by = how.near === 0 ? `next to ${it}` : how.near > 1 ? `across from ${it}` : `near ${it}`; return d > 0 ? `Longer straight ${by}` : d < 0 ? (into.length ? `Shorter straight ${by}` : `Take out a straight ${by}`) : 'Trade straights'; }
  if (new_('climb') || new_('bridge')) return 'Over the top'; if (into.some(e => /climb/.test(e.type)) && out.some(e => /climb/.test(e.type))) return 'The slope moves'; if (new_('adapter')) return 'With an adapter'; if (new_('sbend')) { const n = into.filter(e => e.type === 'sbend').length; return n > 1 ? `With ${n === 2 ? 'two' : n} S-bends` : c.seq.some(q => q.e.type === 'sbend') ? 'With a second S-bend' : 'With an S-bend'; } if (fresh_.some(e => /45/.test(e.size))) return 'With 45° curves';
  const nc = l => l.filter(e => e.type === 'curve').length, size = l => l.filter(e => e.type === 'curve').reduce((a, e) => a + ({ S: 1, M: 2, L: 3 }[e.size] || 2), 0); if (out.length && nc(into) === nc(out) && nc(into)) { const d = size(into) - size(out); return d > 0 ? 'Wider curves' : d < 0 ? 'Tighter curves' : (() => { const L = l => l.reduce((a, e) => a + (e.type === 'straight' ? +e.size || 0 : 0), 0), d = L(into) - L(out); return d < 0 ? 'Pull the curves in' : d > 0 ? 'Push the curves out' : 'The curves move along'; })(); }
  if (out.length && nc(into) > nc(out)) return 'A longer way round'; if (out.length && nc(into) < nc(out)) return 'A shorter way round'; if (c.gap && !how.back) { if (nc(into) < 3) return 'The short way'; const z = ['S', 'M', 'L'].filter(s => into.some(e => e.type === 'curve' && e.size === s)); return z.length ? `Round with ${z.join(', ').replace(/, (\w)$/, ' and $1')} curves` : 'The long way round'; } return 'New way round';
}

// ------------------------------------------------------------------ the questions
const seqAt = (lay, sys, hold, c) => {             // a piece that ends on a slope is not finished: carry on up until it is level
  const seq = [c], t = new Layout(lay.cat, [...lay.pieces]); let pc = t.add(c), at = c.exit && t.port(pc.uid, c.exit); for (let k = 0; at && !level(at) && k < 3; k++) { const o = t.options(sys, at, e => !e.hidden && (e.type === c.e.type || e.type === 'climb')).filter(o => o.ok && Math.sign(o.rise) === Math.sign(at.dir.z)).sort((a, b) => (a.e.type === c.e.type ? 0 : 1) - (b.e.type === c.e.type ? 0 : 1) || (a.mirror === c.mirror ? 0 : 1) - (b.mirror === c.mirror ? 0 : 1) || (a.e.size === c.e.size ? 0 : 1) - (b.e.size === c.e.size ? 0 : 1))[0]; if (!o) break; seq.push(o); pc = t.add(o); at = t.port(pc.uid, o.exit); }
  return seq;
};
const PROTO = {
  // pieces lo..hi of a run come out (none: just the joint after `after`), seq goes in. -> the Cut
  cutAt(uids, { after = null, seq = [], ...o } = {}) {
    let R, i0, len; if (after) { const q = this.graph().joined.get(after.uid + '.' + after.port); if (!q) return null; R = this.ring(q.uid, q.name); i0 = R.list.findIndex(x => x.pc.uid === q.uid && x.a === q.name); if (i0 < 0) return null; const l = R.list, n = l.length, rest = R.loop ? [...l.slice(i0), ...l.slice(0, i0)] : l.slice(i0); return new Cut(this, { rest, loop: R.loop, hold: this.port(after.uid, after.port), far: this.port(q.uid, q.name), cut: [], seq, ...o }); } else {
      R = this.ring(uids[0], o.by); const l = R.list, n = l.length, ix = l.map((x, i) => uids.includes(x.pc.uid) ? i : -1).filter(i => i >= 0); let lo = ix[0], hi = ix[ix.length - 1]; if (R.loop && ix.length > 1) { let g = lo + n - hi; ix.forEach((v, k) => { if (k && v - ix[k - 1] > g) { g = v - ix[k - 1]; lo = v; hi = ix[k - 1] + n; } }); } i0 = lo; len = hi - lo + 1; }
    const l = R.list, n = l.length, at = i => l[((i % n) + n) % n], cut = [...new Set([...Array(len).keys()].map(k => at(i0 + k).pc.uid))], rest = R.loop ? [...Array(n - len).keys()].map(k => at(i0 + len + k)) : l.slice(i0 + len), prev = R.loop || i0 > 0 ? at(i0 - 1) : null; if (R.loop && !rest.length) return null;
    const hold = prev ? this.port(prev.pc.uid, prev.b) : o.hold, far = rest[0] ? this.port(rest[0].pc.uid, rest[0].a) : null; if (!hold) return null; delete o.by; delete o.hold; return new Cut(this, { rest, loop: R.loop, hold, far, cut, seq, ...o });
  },
  // put c in place of uid (null: take uid out and close up)
  *planChange(uid, c, { others = [] } = {}) {
    const pc = this.get(uid), anc = this.anchorOf(pc), h = this.holder(pc); if (c && !c.exit) return; const seq = c ? seqAt(new Layout(this.cat, this.pieces.filter(p => p !== pc)), sysOf(h.kind), h, c) : [];
    const cut = this.cutAt([uid], { by: anc, hold: h, seq, keep: c ? uid : null, away: 3, avoid: c ? [] : [sign([{ e: this.e(pc), mirror: pc.mirror, port: anc }])] }); if (!cut) return; if (!c) cut.word = 'the gap'; cut.others = others; yield* cut.all();
  },
  // add something at the joint after this end. of: which pieces will do (the first that fits is the one)
  *planInsert(at, c, { others = [] } = {}) { const p = this.port(at.uid, at.port), seq = Array.isArray(c) ? c : seqAt(this, sysOf(p.kind), p, c), cut = this.cutAt([], { after: at, seq }); if (!cut) return; cut.others = others; yield* cut.all(); },
  // take these out and join up what is left / lay them another way
  *planWithout(uids, same = false) {
    const R = this.ring(uids[0]), was = R.list.filter(x => uids.includes(x.pc.uid)).map(x => ({ e: x.e, mirror: x.pc.mirror, port: x.a })), back = [...was].reverse().map(x => ({ ...x, port: PARTNER[x.port] })), cut = this.cutAt(uids, { avoid: [sign(was), sign(back)] }); if (!cut || !cut.far) return; cut.word = 'the gap';
    if (same) { yield* cut.across(0, 6000, 6); yield* cut.across(3, 1500); yield { more: 1 }; yield* cut.across(8, 6000); return; } yield* cut.all();
  },
  // join two loose ends
  *planJoin(a, b) {
    const A = this.port(a.uid, a.port), B = this.port(b.uid, b.port); if (!A || !B || A.kind !== B.kind) return; const R = this.ring(b.uid, b.port), end = R.list[R.list.length - 1], chain = R.list[0]?.pc.uid === b.uid && R.list[0].a === b.port && end && end.pc.uid === a.uid && end.b === a.port, inward = p => { const Q = this.ring(p.uid, p.port), i = Q.list.findIndex(x => x.pc.uid === p.uid && x.a === p.port); return i < 0 ? [] : Q.list.slice(i); };
    if (chain) { const c = new Cut(this, { rest: R.list, loop: false, hold: A, far: B }); c.word = 'the gap'; yield* c.easy(); yield* c.both(); yield* c.onward(); yield* c.hard(); return; }
    const same = this.reach(a.uid, null).has(b.uid), rest = inward(b), c = new Cut(this, { rest, loop: false, hold: A, far: B, linked: false }); c.front = rest; c.back = inward(a); c.word = 'the gap';
    if (!same && c.flat && c.sexed) { const g = this.reach(b.uid, null), t = new Layout(this.cat, this.pieces.map(p => { const q = clone(p); if (g.has(p.uid)) q.matrix = rowMajor(c.D.clone().multiply(fromRows(q.matrix))); return q; })); yield c.judge({ lay: t, mine: [], fresh: [], drop: [] }, { kind: 'along' }); }
    yield* c.across(3, 350, 2); yield* c.across(0, 2500, 4); yield* c.across(4, 1200); yield { more: 1 }; yield* c.across(12, 6000);
  },
  // from this loose end to whichever other end makes sense
  *planFinish(a) {
    const A = this.port(a.uid, a.port); if (!A) return; const mine = this.reach(a.uid, null), all = this.graph().open.filter(p => p.kind === A.kind && !(p.uid === a.uid && p.name === a.port)).sort((p, q) => mine.has(q.uid) - mine.has(p.uid) || p.pos.distanceTo(A.pos) - q.pos.distanceTo(A.pos)); let k = 0;
    if (!level(A)) { for (const o of this.options(sysOf(A.kind), A, e => e.type === 'climb').filter(o => o.ok && Math.sign(o.rise) === Math.sign(A.dir.z))) { const t = new Layout(this.cat, this.pieces.map(clone)), pc = t.add(o); for (const p of t.planFinish({ uid: pc.uid, port: o.exit })) { if (p && p.lay) { p.fresh.unshift(pc.uid); p.into.unshift(o.e); p.fresh_.unshift(o.e); p.score++; } yield p; } } return; }
    for (const b of all.slice(0, 3)) { let more = false; for (const p of this.planJoin(a, { uid: b.uid, port: b.name })) { if (p && p.more) { if (!more && ++k) more = true; if (all.length > 1 && b !== all[Math.min(all.length, 3) - 1]) break; } if (p && p.lay) { p.goal = b; if (b !== all[0]) p.score += 1.5; } yield p; } }
  },
  // A big piece into finished track, wherever it goes best: a few different places to choose from. rings: a piece of each loop
  *planPlace(es, rings, must = null) {
    const up = es.filter(e => / climb$/.test(e.type)), flat = es.filter(e => !/ climb$/.test(e.type)); let n = 0;
    if (up.length && !must) for (const pass of [0, 1]) for (const u of rings) {
      const R = this.ring(u); if (!R.loop) continue; const J = R.list.map(x => this.port(x.pc.uid, x.b)).filter(p => p && level(p) && Math.abs(this.level(p)) < 6), step = Math.max(1, Math.floor(J.length / 7));
      for (let i = pass ? step >> 1 : 0; i < J.length; i += step) for (const way of [0, 1]) {
        const at = way ? this.graph().joined.get(J[i].uid + '.' + J[i].name) : J[i], o = at && this.options(sysOf(at.kind), at, x => up.includes(x)).filter(o => o.ok && o.exit).sort((a, b) => (a.mirror === !!a.e.default_mirror ? 0 : 1) - (b.mirror === !!b.e.default_mirror ? 0 : 1))[0]; yield null; if (!o) continue; const cut = this.cutAt([], { after: { uid: at.uid, port: at.name }, seq: seqAt(this, sysOf(at.kind), at, o) }); if (!cut || !cut.far) continue;
        let k = 0; for (const p of cut.stretch(1, 7, 1100, { ends: true })) { if (p && p.lay && !p.left) { p.title = `After ${bare(this.e(this.get(at.uid)))}`; yield p; if (++k > 1) break; } else yield null; } n += k;
      }
      if (n > 5) return;
    }
    for (const e of flat) for (const u of must ? [must] : rings) {
      const seen = new Set(), spots = must ? [must] : [null, ...this.run(u).list.filter(x => plain(this, x)).map(x => x.pc.uid)];
      for (const m of spots) {
        const w = this.weave(e, u, { must: m, ms: m && !must ? 260 : 1200 }); yield null; if (!w) continue; const k = [...w.drop].sort().join(); if (seen.has(k)) continue; seen.add(k); const lay = new Layout(this.cat, this.pieces.filter(p => !w.drop.includes(p.uid)).map(clone)), mine = []; let at = lay.port(w.from.uid, w.from.port), ok = true;
        w.list.forEach((c, i) => { const o = at && lay.options(sysOf(at.kind), at, x => x === c.e).find(o => o.ok && o.port === c.port && o.mirror === c.mirror); if (!o) return void (ok = false); const p = lay.add(o); if (i === w.k) mine.push(p.uid); at = lay.port(p.uid, o.exit); }); if (!ok) continue;
        const r = outcome(this, lay, ''); r.mine = mine; r.big = mine[0]; const out = r.spare.length ? r.spare : r.out; r.title = w.list.some(c => c.e.type === 'climb') ? `Up and over${out.length ? `, for ${out.length === 1 ? bare(out[0]) : out.length + ' pieces'}` : ''}` : out.length ? `In place of ${out.length === 1 ? bare(out[0]) : out.length + ' pieces'}` : 'Between the others'; if (!r.left) { yield r; n++; }
      }
    }
  },
  // two things in each other's way: move one side over, lay either another way, over or under, or take one out
  *planClear(issue, { keep = null, quick = false } = {}) {
    const can_ = issue.uids.filter(u => this.get(u) && !(quick && keep && keep.has(u))), id = issue.id, hands = p => !keep || !p || !p.lay || !p.drop.some(u => keep.has(u));
    for (const u of can_) { const x = this.e(this.get(u)); if (x.P.length > 4) continue; const R = this.ring(u); if (!R.loop) continue; const i = R.list.findIndex(x => x.pc.uid === u), rest = [...R.list.slice(i), ...R.list.slice(0, i)], z = rest[rest.length - 1], c = new Cut(this, { rest, loop: true, hold: this.port(z.pc.uid, z.b), far: this.port(rest[0].pc.uid, rest[0].a), gone: id, two: issue.uids }); c.gap = false; for (const p of c.straights({ x: 0, y: 0 }, true)) { if (p && p.lay) { p.how.kind = 'shift'; const m = p.moved.map(q => { const a = this.get(q).matrix, b = p.lay.get(q).matrix; return Math.hypot(a[0][3] - b[0][3], a[1][3] - b[1][3]); }); p.how.by = Math.max(0, ...m) * (p.how.by < 0 ? -1 : 1); p.title = title(c, p); } if (hands(p)) yield p; } }
    for (const [k1, nodes] of [[2, 1500], [5, 2500]]) for (const u of can_) { const x = this.ring(u).list.find(x => x.pc.uid === u); if (!x || x.stop || x.e.hidden || this.neighbours(u).length < 2) continue; const c = this.cutAt([u]); if (!c || !c.far) continue; c.gone = id; for (const p of c.across(k1, nodes, 3)) if (hands(p)) yield p; }
    if (quick) return; yield { last: 1 };
    for (const u of can_) { const lay = new Layout(this.cat, this.pieces.filter(p => p.uid !== u).map(clone)), e = this.e(this.get(u)); yield { lay, mine: [], fresh: [], drop: [u], moved: [], left: 0, open: lay.graph().open.length - this.graph().open.length, into: [], out: [e], fresh_: [], spare: [e], how: { kind: 'rm' }, title: `Take out ${bare(e)}`, sig: 'rm' + u, score: 40 + (e.P.length > 2 ? 8 : 0) }; }
  },
};
// any other way of getting from one layout to another, told as an outcome
export function outcome(was, lay, title, how = {}) {
  const had = new Map(was.pieces.map(p => [p.uid, p])), now = new Set(lay.pieces.map(p => p.uid)), fresh = lay.pieces.filter(p => { const o = had.get(p.uid); return !o || o.ref.piece !== p.ref.piece; }).map(p => p.uid), drop = was.pieces.filter(p => !now.has(p.uid)).map(p => p.uid), same = (a, b) => a.matrix.every((r, i) => r.every((v, j) => Math.abs(v - b.matrix[i][j]) < (j === 3 ? .1 : 2e-3)));
  const moved = lay.pieces.filter(p => { const o = had.get(p.uid); return o && o.ref.piece === p.ref.piece && (!same(o, p) || !!o.mirror !== !!p.mirror); }).map(p => p.uid), into = fresh.map(u => lay.e(lay.get(u))), out = [...drop, ...fresh.filter(u => had.has(u))].map(u => was.e(had.get(u))), A = count(into), B = count(out), fresh_ = [], spare = []; for (const [k, { e, n }] of A) for (let i = 0; i < n - (B.get(k)?.n || 0); i++) fresh_.push(e); for (const [k, { e, n }] of B) for (let i = 0; i < n - (A.get(k)?.n || 0); i++) spare.push(e);
  const ids = new Set(was.issues(null).map(i => i.id)), left = lay.issues(null).filter(i => i.type !== 'high' && !ids.has(i.id)).length, open = Math.max(0, lay.graph().open.length - was.graph().open.length); return { lay, mine: [], fresh, drop, moved, into, out, fresh_, spare, left, open: how.open ? open : 0, how: { kind: 'as', ...how }, title, sig: title + shapeKey(lay), score: fresh_.length + spare.length * .5 + into.length * .12 + left * 6 + (how.cost || 0) };
}
Object.assign(Layout.prototype, PROTO);

// Runs a question a little at a time and keeps the best answers, each of another sort
export class Asking {
  constructor(gen) { this.gen = gen; this.all = []; this.sigs = new Set(); this.done = false; this.spent = 0; this.deep = false; this.tail = false; this.tries = 0; }
  // enough: stop at the end of the quick part once there is something to choose from
  step(ms, enough = 4) {
    const t0 = performance.now(), n0 = this.all.length; while (!this.done && performance.now() - t0 < ms) {
      const { value: v, done } = this.gen.next(); this.tries++; if (done) { this.done = true; break; } if (!v) continue; if (v.last) { this.tail = true; continue; } if (v.more) { if (this.good().length >= enough) { this.rest = true; if (!this.deep) { this.paused = true; break; } } continue; }
      if (!v.lay) continue;
      if (this.sigs.has(v.sig)) { const o = this.all.find(x => x.sig === v.sig); if (o && v.score < o.score - .01) this.all[this.all.indexOf(o)] = v; continue; } this.sigs.add(v.sig); this.all.push(v);
    }
    this.spent += performance.now() - t0; return this.all.length > n0;
  }
  good() { return this.all.filter(p => !p.left && !p.open); }
  best(n = 5) {
    const s = [...this.all].sort((a, b) => a.score - b.score), out = [], per = new Map(); for (const p of s) { if (out.length >= n - 1 && !p.open || p.open && out.some(q => q.open && q.how.kind === p.how.kind && p.how.kind !== 'rm')) continue; if (p.left && out.filter(q => !q.left && !q.open).length > 1) continue; const c = per.get(p.title) || 0; if (c >= (s.length > n ? 1 : 2)) continue; per.set(p.title, c + 1); out.push(p); }
    if (out.length < n) for (const p of s) { if (out.length >= n) break; if (!out.includes(p) && !p.open && !p.left && p.score < (out[0]?.score ?? 0) + 14) out.push(p); } return out.sort((a, b) => a.score - b.score);
  }
}
