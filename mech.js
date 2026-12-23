// The moving pieces, run as physics. Everything about a mechanism comes from catalog/mech.json, which the engine
// measures from the print itself: weight, centre of mass, inertia, bearing, the gap at every step, and any gears.
//
// A joint is a hinge (degrees) or a slide (mm). Joints tied by links (gears, a crank and a rack) move as one, at their
// ratio. Your hand is a target the joint follows; let go and its own weight and the friction in the bearing decide.
// Units: grams of force, mm, seconds. Friction and printer fit are estimates and are named so on screen.
const DEG = Math.PI / 180, G = 9806.65;                       // mm/s²
const clamp = (v, a, b) => Math.min(Math.max(v, a), b), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export function spin(v, a, q) { const c = Math.cos(q), s = Math.sin(q), x = cross(a, v), d = dot(a, v) * (1 - c); return v.map((e, i) => e * c + x[i] * s + a[i] * d); }

export class Sim {
  constructor(spec) {
    this.spec = spec; this.fit = 0; this.mu = spec.friction[1]; this.onStop = null; this.J = spec.joints.map((s, i) => ({ s, i, q: s.show, k: 1, g: null }));
    const by = Object.fromEntries(this.J.map(j => [j.s.id, j])); this.groups = [];
    for (const j of this.J) {                       // tie linked joints to one master: q = q0 + k × (master's travel)
      if (j.g || (spec.links || []).some(l => l.driven === j.s.id)) continue;
      const g = { m: j, J: [], v: 0, hold: null, drive: null }; this.groups.push(g);
      const take = (x, k, link) => { x.g = g; x.k = k; x.link = link; g.J.push(x); for (const l of spec.links || []) if (l.driver === x.s.id) take(by[l.driven], k * l.ratio, l); }; take(j, 1, null);
      g.q0 = j.q; for (const x of g.J) x.q0 = x.q;
      g.turns = g.J.some(x => x.s.turns); g.span = g.turns ? 90 : null;                  // a crank: round and round, no end to it
      g.lo = g.turns ? -Infinity : Math.max(...g.J.map(x => j.q + (x.k > 0 ? x.s.lo - x.q : x.s.hi - x.q) / x.k)); g.hi = g.turns ? Infinity : Math.min(...g.J.map(x => j.q + (x.k > 0 ? x.s.hi - x.q : x.s.lo - x.q) / x.k));
      g.span ??= g.hi - g.lo;
    }
  }
  // ---------------------------------------------------------------- one joint's own numbers, at q
  shown(j, q = j.q) { return j.s.turns ? ((q % 360) + 360) % 360 : q; }                 // a crank reads 0 to 360, however often it has been round
  rest(j, q = j.q) { const e = j.s.step || j.s.lift[0], d = ((q % e) + e * 1.5) % e - e / 2; return d; }          // how far past the nearest stop, + or -
  unit(j) { return j.s.kind === 'slide' ? 1 : DEG; }                               // natural unit (rad or mm) per shown unit
  weight(j, q = j.q) {                            // what gravity does along the joint: g·mm for a hinge, g for a slide; + is towards hi
    const a = j.s.axis; if (j.s.kind === 'slide') return -j.s.grams * a[2];
    if (j.s.lift) { const [, high, near] = j.s.lift, d = this.rest(j, q); return Math.abs(d) < near && Math.abs(d) > .02 ? -Math.sign(d) * j.s.grams * high / (near * DEG) : 0; }     // it rides up its ridges, and sinks back into the next stop
    const r = spin(j.s.cg, a, q * DEG); return j.s.grams * (-r[1] * a[0] + r[0] * a[1]);
  }
  rub(j) {                                        // friction in the bearing, same units; a tight print rubs harder
    const b = j.s.bearing || {}, W = j.s.grams, up = Math.abs(j.s.axis[2]) > .9, left = this.gap(j); if (left < STUCK) return Infinity;
    const base = j.s.kind === 'slide' ? this.mu * W : this.mu * W * (j.s.lift ? b.r : up ? 2 / 3 * (b.r || 3) : (b.r || 5) * (b.kind === 'cone' ? Math.SQRT2 : 1)); return base * (left >= EASY ? 1 : 1 + 6 * (EASY - left) / (EASY - STUCK));
  }
  gap(j) { const g = j.s.gap.filter(([q]) => q - j.s.lo >= 4 && (!j.s.loose || j.s.hi - q >= 4)).map(x => x[1]); return Math.max(0, Math.min(...(g.length ? g : [j.s.bearing?.gap ?? .4])) - 2 * this.fit); }
  wobble(j) { const b = j.s.bearing || {}, w = -2 * this.fit; if (j.s.loose) return Math.max(0, (b.gap || 0) + w); return Math.max(0, (b.side || 0) + w) + (b.span ? j.s.reach * 2 * Math.max(0, (b.gap || 0) + w / 1) / b.span : 0); }
  arm(j) { const h = j.s.handles[0]; if (!h || j.s.kind === 'slide') return 1; const d = h.map((v, i) => v - j.s.pivot[i]); return Math.hypot(...cross(d, j.s.axis)); }

  // ---------------------------------------------------------------- the group: everything geared together
  at(g, q) { return g.J.map(x => [x, x.q0 + x.k * (q - g.q0)]); }
  nat(x, g) { return x.k * this.unit(x) / this.unit(g.m); }                        // natural units per natural unit of the master
  force(g, q) { let Q = 0, F = 0, I = 0; for (const [x, p] of this.at(g, q)) { const k = this.nat(x, g); Q += k * this.weight(x, p); F += Math.abs(k) * this.rub(x); I += k * k * (x.s.kind === 'slide' ? x.s.grams : x.s.inertia); } return { Q, F, I }; }
  place(g, q) { for (const [x, p] of this.at(g, q)) x.q = p; }
  held(i) { return this.J[i].g.hold !== null; }
  get moving() { return this.groups.some(g => g.hold !== null || g.drive || Math.abs(g.v) > 1e-3 || this.falls(g)); }
  falls(g) { const { Q, F } = this.force(g, g.m.q); if (Math.abs(Q) <= F * 1.1) return false; return Q > 0 ? g.m.q < g.hi - 1e-3 : g.m.q > g.lo + 1e-3; }

  // ---------------------------------------------------------------- hands
  grab(i) { const g = this.J[i].g; g.hold = g.m.q; g.drive = null; g.v = 0; }
  turn(i, dir) {                                  // a steady hand takes it to the next stop
    const j = this.J[i], g = j.g, m = g.m, e = m.s.step, d = this.rest(m, g.drive ? g.drive.to : m.q), way = dir * Math.sign(j.k), from = g.drive ? g.drive.to : m.q; if (this.stuck(j)) return false;
    g.hold = null; g.drive = { to: from - d + (Math.abs(d) > 3 && Math.sign(d) !== way ? 0 : way * e) }; return true;
  }
  drag(i, q) { const j = this.J[i], g = j.g; if (g.hold !== null) g.hold = clamp(g.q0 + (q - j.q0) / j.k, g.lo, g.hi); }
  drop(i) { const g = this.J[i].g; g.hold = null; g.v = clamp(g.v, -400, 400); }
  go(i, end) { const j = this.J[i], g = j.g; if (g.turns) return j === g.m ? this.turn(i, 1) : !this.stuck(j); if (this.stuck(j)) return false; g.hold = null; g.drive = { to: clamp(g.q0 + ((end ? j.s.hi : j.s.lo) - j.q0) / j.k, g.lo, g.hi) }; return true; }      // a steady hand does it
  set(i, end) { const j = this.J[i], g = j.g; g.hold = g.drive = null; g.v = 0; if (g.turns) return void (j === g.m && this.place(g, end * j.s.step)); this.place(g, clamp(g.q0 + ((end ? j.s.hi : j.s.lo) - j.q0) / j.k, g.lo, g.hi)); }
  stuck(j) { return j.g.J.some(x => this.gap(x) < STUCK); }
  end(i) { const j = this.J[i]; if (j.s.turns) return Math.abs(this.rest(j)) < 1.6 ? 0 : null; const t = Math.max(1.5, .02 * (j.s.hi - j.s.lo)); return j.q <= j.s.lo + t ? 0 : j.q >= j.s.hi - t ? 1 : null; }

  step(dt) {                                      // -> did anything move?
    let on = false;
    for (const g of this.groups) {
      let q = g.m.q; const was = q; if (g.J.some(x => this.gap(x) < STUCK)) { g.v = 0; g.hold = g.hold === null ? null : q; g.drive = null; continue; }
      if (g.hold !== null || g.drive) {
        const to = g.drive ? g.drive.to : g.hold, U = g.m.s.kind === 'slide' ? 1 : 1, max = (g.drive ? 1.15 * g.span : 14 * Math.max(g.span, 130)) * dt * U, d = clamp((to - q) * (g.drive ? 1 : Math.min(1, dt * 30)), -max, max);
        q += d; if (Math.abs(to - q) < 2e-3) q = to; g.v = dt ? .5 * g.v + .5 * d / dt : 0; if (g.drive && Math.abs(to - q) < 1e-3) { g.drive = null; g.v = 0; }
      } else {
        const n = Math.max(1, Math.ceil(dt * 480)), h = dt / n, u = this.unit(g.m);
        for (let k = 0; k < n; k++) {
          const { Q, F, I } = this.force(g, q); let v = g.v * u;                    // natural units
          if (Math.abs(v) < 1e-3 && Math.abs(Q) <= F * 1.1) { g.v = 0; break; }
          const dir = Math.abs(v) > 1e-3 ? Math.sign(v) : Math.sign(Q); let a = (Q - dir * F) * G / I - 1.2 * v; const nv = v + a * h; v = Math.abs(v) > 1e-3 && nv * v < 0 && Math.abs(Q) <= F * 1.1 ? 0 : nv;
          g.v = v / u; q += g.v * h;
          if (q <= g.lo || q >= g.hi) { q = clamp(q, g.lo, g.hi); const hit = Math.abs(g.v); g.v = hit > 40 ? -.16 * g.v : 0; if (hit > 40 && this.onStop) this.onStop(hit); if (!g.v) break; }
        }
      }
      if (Math.abs(q - was) > 1e-4) { this.place(g, q); on = true; }
    }
    return on;
  }

  // ---------------------------------------------------------------- what to say about it
  tells(i) {
    const j = this.J[i], g = j.g, { Q, F } = this.force(g, g.m.q), k = this.nat(j, g), free = Math.abs(Q) > F * 1.1, dir = Math.sign(Q) * Math.sign(k), end = this.end(i), stuck = this.stuck(j);
    const hill = g.J.reduce((n, x) => n + (x.s.lift ? x.s.grams * x.s.lift[1] / (x.s.lift[2] * DEG) * Math.abs(this.nat(x, g)) : 0), 0);     // the most a stop asks for, to get out of it
    const steep = Math.max(0, ...g.J.map(x => x.s.lift ? x.s.lift[1] / (x.s.lift[2] * DEG) / x.s.bearing.r : 0));                  // up a slope friction works on the sideways push as well
    const push = stuck ? null : (Math.max(Math.abs(Q), hill) + F) / (1 - Math.min(.8, steep * this.mu)) / Math.abs(k) / this.arm(j);                              // to move it on against its own weight
    return { q: j.q, end, push, gap: this.gap(j), wobble: this.wobble(j), stuck, fall: stuck || !free ? 0 : dir, say: stuck ? 'Printed this tight, it won’t move.' : j.s.turns ? this.lined(g) : end !== null ? j.s.ends[end] : !free ? 'Let go and it stays here.' : `Let go: ${j.s.fall[dir > 0 ? 1 : 0].toLowerCase()}.`,
      gears: g.J.filter(x => x.link).map(x => ({ driver: g.J.find(y => y.s.id === x.link.driver), driven: x, ratio: x.link.ratio, label: x.link.label })) };
  }
  lined(g) { const t = g.J.find(x => x.s.lift) || g.m, d = this.rest(t), n = t.s.step; return Math.abs(d) < 1.6 ? 'Lined up: trains can go.' : `Between two tracks: ${Math.round(Math.min(n - Math.abs(d), Math.abs(d)))}° off the nearest.`; }
  zones(i, n = 60) {                              // along the travel: does it go back (-1), stay (0) or go over (1)?
    const j = this.J[i], g = j.g, out = []; for (let a = 0; a <= n; a++) { const q = j.s.lo + (j.s.hi - j.s.lo) * a / n, m = g.q0 + (q - j.q0) / j.k, { Q, F } = this.force(g, m), z = Math.abs(Q) > F ? Math.sign(Q) * Math.sign(this.nat(j, g)) : 0, l = out[out.length - 1]; if (l && l.z === z) l.b = a / n; else { if (l) l.b = a / n; out.push({ z, a: a / n, b: a / n }); } }
    return out;
  }
  clear(line) { return this.J.every(j => { const p = j.s.passes.filter(x => x[0] === line); return !p.length || p.some(([, a, b]) => this.shown(j) >= a - .01 && this.shown(j) <= b + .01); }); }
}
export const STUCK = .08, EASY = .3;              // mm of gap left: below the first it fuses, above the second it turns freely (rules of thumb for PLA)
export const fitWord = gap => gap < STUCK ? 'Fused: it won’t move' : gap < .18 ? 'Tight: hard first push' : gap < EASY ? 'Snug: firm first push' : 'Turns freely';
