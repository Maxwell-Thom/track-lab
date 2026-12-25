// The piece finder's brain: one card per kind and size of piece (raised, floor, up and down versions share a card;
// the one that fits is picked for you), the categories, and a search that forgives spelling and knows the words
// people use ("drawbridge", "switch", "ramp", "waterfall").
export const CATS = [
  ['straight', 'Straight', 'straight', ['straight', 'diagonal']], ['curve', 'Curves', 'left', ['curve', 'curve 45', 'sbend', 'bank']], ['double', 'Double', 'double', ['double']], ['climb', 'Climbs', 'up', ['climb']],
  ['station', 'Stations', 'station', ['station']], ['bridge', 'Bridges', 'bridge', ['bridge', 'over', 'lift']], ['tunnel', 'Tunnels', 'tunnel', ['tunnel', 'tunnel climb']],
  ['cliff', 'Cliffs', 'cliff', ['cliff', 'cliff climb']], ['fork', 'Forks', 'fork', ['fork', 'merge', 'turntable']], ['crossing', 'Crossings', 'crossing', ['crossing']], ['race', 'Racing', 'loop', ['loop', 'start']], ['end', 'Ends', 'stop', ['end', 'adapter', 'part']],
  ['tools', 'Tools', null, []], ['layouts', 'Layouts', 'loops', []],
];
const TAGS = {
  straight: 'line long short basic plain', curve: 'turn bend corner left right round arc circle', sbend: 'curve chicane wiggle wave shift sidestep esses', climb: 'ramp slope hill incline up down rise raise lower ascending descending',
  'curve 45': 'turn bend left right diagonal angle slant half', diagonal: 'straight 45 slant angle line across', bank: 'curve banked lean speed fast race tilt wall high', double: 'two lane lanes parallel pair twin side by side crossover scissors dual',
  station: 'building house hall depot platform stop town city terminal roof garage shed engine workshop', bridge: 'overpass over viaduct girder arch raised', over: 'bridge overpass hump hill up down', lift: 'bridge drawbridge crank lever raise lower open moving bascule hinge swing',
  tunnel: 'rock mountain cave trees nature scenery landscape natural through hole', 'tunnel climb': 'rock mountain cave trees nature scenery landscape natural slope ramp hill down slant', 'cliff climb': 'rock mountain trees pines nature scenery landscape natural slope ramp hill up down rise raise', cliff: 'waterfall water river pond rock mountain trees pines forest nature scenery landscape natural feature raised',
  turntable: 'turn table round rotate spin circle crank lever handle roundhouse shed engine exits junction gear', fork: 'switch split junction points turnout branch siding y pointer', merge: 'switch join junction points turnout branch siding y', crossing: 'cross intersection x junction plus', end: 'stop buffer bumper wall last finish', start: 'launch tower gravity drop hill begin ramp starting gate race racing release lever clamp table go grid', loop: 'loop looping looper circle upside down round stunt spin race racing trick vertical', part: 'connector clip joiner link tongue click snap join joint small hot wheels orange', adapter: 'peg hole connector male female join convert',
};
const SYS = { road: 'road car cars hot wheels hotwheels truck street', rail: 'rail train trains brio thomas wooden railway tracks', both: 'road rail car cars train trains both shared' };
const SIZE = { S: 'small', M: 'medium', L: 'large big' };
const bare = n => { const s = n.replace(/^Raised /, '').replace(/^(Road|Rail) /i, '').replace(/, (low half|high half|up|down|floor|out|in|off|back)$/, '').replace(/, (out|in)$/, ''); return s[0].toUpperCase() + s.slice(1); };

export function cards(CAT) {
  const m = new Map();
  for (const e of CAT.pieces) { if (e.hidden) continue; const k = `${e.sys}|${e.type}|${e.size}`; if (!m.has(k)) m.set(k, { key: k, sys: e.sys, type: e.type, size: e.size, vars: [], name: bare(e.name) }); m.get(k).vars.push(e); }
  const out = [...m.values()];
  for (const c of out) if (c.type === 'straight') c.name = `Straight ${c.size}`; else if (c.type === 'curve' && c.vars.length > 1) c.name = `Curve ${c.size}`;
  for (const s of ['road', 'rail']) { const b = out.find(c => c.sys === s && c.type === 'bridge'); if (b) out.push({ key: `${s}|over`, sys: s, type: 'over', size: '', vars: b.vars, name: 'Up and over', tile: 'over' }); }
  for (const c of out) {
    c.cat = CATS.findIndex(x => x[3].includes(c.type));
    c.words = words([c.name, c.vars.map(e => e.name).join(' '), c.type, TAGS[c.type] || '', SYS[c.sys], c.size, SIZE[(c.size.match(/\b[SML]\b/) || [])[0]] || '', c.type === 'crossing' && c.sys === 'both' ? 'level railroad' : '', c.size === 'Barriers' ? 'barrier gate gates boom arm swing moving lever' : '', /^Lever/.test(c.size) ? 'lever arm handle diverter moving push' : '', c.size === 'Peak' ? 'peak summit mountain alps' : '', c.size === 'Two levels' ? 'double deck water behind gallery tunnel road over train' : ''].join(' ')); c.nameWords = words(/^Flyover/.test(c.name) ? 'Flyover' : c.name);          // "ramp" is first of all a ramp, not one part of a set c.noteWords = words(c.vars.map(e => e.note || '').join(' '));
  }
  const rank = c => { const t = CATS[c.cat]?.[3] || []; return c.cat * 100 + t.indexOf(c.type) * 10; };
  return out.sort((a, b) => rank(a) - rank(b));
}

const STOP = new Set(['the', 'a', 'an', 'of', 'to', 'my', 'for', 'piece', 'pieces', 'and', 'with', 'in', 'on', 'add', 'other', 'some', 'show', 'me']);
const words = s => [...new Set(s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/°/g, ' ').split(/[^a-z0-9]+/).filter(Boolean))];
function near(a, b) {                              // one slip apart: a wrong, missing, extra or swapped letter
  if (Math.abs(a.length - b.length) > 1) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i); return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
function hit(t, w, slips) {
  if (w === t) return 5; if (w === t + 's' || t === w + 's') return 4.5; if (w.startsWith(t)) return 3.5; if (t.length > 2 && w.includes(t)) return 2; if (slips && t.length > 3 && w.length > 3) { if (near(t, w)) return 1.6; if (w.length > t.length && near(t, w.slice(0, t.length))) return 1.1; } return 0;
}
// items: [{ words, nameWords }]. Every word typed has to mean something; if nothing has them all, the closest come back.
export function search(q, items, only) {
  const all = words(q), ts = all.filter(t => !STOP.has(t)), T = ts.length ? ts : all; if (!T.length) return [];
  const best = (t, ws, slips) => (ws || []).reduce((m, w) => Math.max(m, hit(t, w, slips)), 0);
  for (const slips of only === undefined ? [false, true] : [only]) {             // as typed first; only then allow for a slip of the thumb
    const r = items.map((it, i) => { let s = 0, n = 0; for (const t of T) { const v = Math.max(best(t, it.words, slips), best(t, it.nameWords, slips) * 1.5, best(t, it.noteWords, slips) * .4); if (v) { n++; s += v; } } return { it, i, s, n }; }).filter(x => x.n);
    const full = r.filter(x => x.n === T.length), some = slips ? r.filter(x => x.n >= Math.ceil(T.length / 2)) : [], out = (full.length ? full : some).sort((a, b) => b.n - a.n || b.s - a.s || a.i - b.i);
    if (out.length) return out.filter(x => x.s >= .6 * out[0].s).map(x => x.it);
  }
  return [];
}
export const item = (o, tags = '') => ({ ...o, nameWords: words(o.name), words: words(o.name + ' ' + tags) });
