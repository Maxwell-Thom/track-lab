// The shapes on the build bar, drawn as you would see them from above (climbs and bridges from the side).
const track = (d, rail) => { const c = rail ? '#1E5AC8' : '#23262B';
  return `<path d="${d}" stroke="${c}" stroke-width="15"/>` + (rail ? `<path d="${d}" stroke="#123E8F" stroke-width="8.5"/><path d="${d}" stroke="${c}" stroke-width="4.5"/>` : `<path d="${d}" stroke="#5F6773" stroke-width="9"/>`); };
const ORANGE = '#C9400A', STONE = '#C6CCD5', GREEN = '#1C7846';
const T = {
  straight: r => track('M24 45V3', r), left: r => track('M34 45V32A18 18 0 0 0 16 14H3', r), right: r => track('M14 45V32A18 18 0 0 1 32 14H45', r),
  sbend: r => track('M14 45C14 24 34 24 34 3', r), fork: r => track('M17 45C17 26 34 24 34 3', r) + track('M17 45V3', r), merge: r => track('M34 45C34 24 17 26 17 3', r) + track('M17 45V3', r),
  double: r => track('M13 45V3', r) + track('M35 45V3', r), bank: r => `<path d="M41 46V33A21 21 0 0 0 19 8H3" stroke="${STONE}" stroke-width="7"/>` + track('M31 45V33A16 16 0 0 0 15 18H3', r),
  crossing: r => track('M3 24H45', r) + track('M24 45V3', r), level: () => track('M24 45V3', false) + track('M3 24H45', true),
  up: r => `<path d="M3 38C22 38 28 10 45 10V45H3Z" fill="${STONE}"/><path d="M3 38C22 38 28 10 45 10" stroke="${r ? '#1E5AC8' : '#23262B'}" stroke-width="7"/><path d="M12 26V11M6 17l6-6 6 6" stroke="${ORANGE}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`,
  down: r => `<path d="M3 10C20 10 26 38 45 38V45H3Z" fill="${STONE}"/><path d="M3 10C20 10 26 38 45 38" stroke="${r ? '#1E5AC8' : '#23262B'}" stroke-width="7"/><path d="M36 11v15M30 20l6 6 6-6" stroke="${ORANGE}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`,
  bridge: r => `<path d="M3 18H45V44H35V38A11 11 0 0 0 13 38V44H3Z" fill="${STONE}"/><path d="M3 16H45" stroke="${r ? '#1E5AC8' : '#23262B'}" stroke-width="8"/>`,
  lift: r => { const c = r ? '#1E5AC8' : '#23262B'; return `<path d="M3 26H17V44H3ZM35 26H45V44H35Z" fill="${STONE}"/><path d="M3 24H14M36 24H45" stroke="${c}" stroke-width="7"/><path d="M15 24 29 5" stroke="${GREEN}" stroke-width="7"/><circle cx="15" cy="24" r="5.5" fill="${GREEN}"/><path d="M41 17V5M36 10l5-5 5 5" stroke="${ORANGE}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`; },
  over: r => `<path d="M2 43C10 43 10 18 17 18H31C38 18 38 43 46 43H34V38a10 10 0 0 0-20 0v5Z" fill="${STONE}"/><path d="M2 42C11 42 10 15 18 15H30C38 15 37 42 46 42" stroke="${r ? '#1E5AC8' : '#23262B'}" stroke-width="7"/>`,
  tunnel: r => `<path d="M4 45 9 20 18 8 30 5 40 17 45 45Z" fill="${STONE}"/><path d="M9 20 18 8 30 5 40 17 30 14 20 18Z" fill="${GREEN}"/><path d="M15 45V33l9-9 9 9V45Z" fill="${r ? '#1E5AC8' : '#23262B'}"/>`,
  cliff: r => `<path d="M3 45V34H45V45Z" fill="${STONE}"/><path d="M5 30V17l8-5 7 6 7-9 9 4 7 7v10Z" fill="${STONE}"/><path d="M5 17l8-5 7 6 7-9 9 4 7 7-9-1-8 2-9 2-6-3Z" fill="${GREEN}"/><path d="M3 33H45" stroke="${r ? '#1E5AC8' : '#23262B'}" stroke-width="7"/>`,
  station: r => `<path d="M4 22 24 7 44 22Z" fill="${GREEN}"/><path d="M9 22H39V40H9Z" fill="${STONE}"/><path d="M20 28h8v12h-8z" fill="#23262B"/><path d="M3 42H45" stroke="${r ? '#1E5AC8' : '#23262B'}" stroke-width="6"/>`,
  shed: r => `<path d="M7 24H41V40H7Z" fill="${STONE}"/><path d="M3 25 12 11H36L45 25Z" fill="${GREEN}"/><path d="M17 11V7H31V11Z" fill="${GREEN}"/><path d="M15 40V31L24 24 33 31V40Z" fill="#23262B"/>`,
  central: r => `<path d="M3 26 14 17H45V26Z" fill="${GREEN}"/><path d="M7 26H42V40H7Z" fill="${STONE}"/><path d="M13 40V13H25V40Z" fill="${STONE}" stroke="#fff" stroke-width="1.5"/><path d="M11 14 19 3 27 14Z" fill="${GREEN}"/><circle cx="19" cy="20" r="4" fill="#fff" stroke="#23262B" stroke-width="1.8"/><path d="M30 30h7v10h-7z" fill="#23262B"/><path d="M3 42H45" stroke="${r ? '#1E5AC8' : '#23262B'}" stroke-width="6"/>`,
  turntable: r => `<circle cx="24" cy="24" r="19" fill="${STONE}"/>` + track('M24 46V2', r) + `<path d="M37 34a17 17 0 0 0 1-19M34 15l4-1 1 5" stroke="${GREEN}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`,
  loop: r => `<circle cx="25" cy="21" r="15" stroke="${STONE}" stroke-width="13"/><circle cx="25" cy="21" r="15" stroke="${r ? '#1E5AC8' : '#23262B'}" stroke-width="7"/><path d="M3 40H45" stroke="${r ? '#1E5AC8' : '#23262B'}" stroke-width="8"/>`,
  ramp: () => `<path d="M3 19H22L45 42V45H3Z" fill="${STONE}"/><path d="M3 18H21L44 41" stroke="#23262B" stroke-width="8" stroke-linejoin="round"/><path d="M31 10h9v9M40 10 30 20" stroke="${ORANGE}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`,
  stop: r => track('M24 45V19', r) + `<path d="M10 13H38" stroke="${ORANGE}" stroke-width="8" stroke-linecap="round"/>`,
  start: () => `<path d="M12 14H36V45H12Z" fill="${STONE}"/><path d="M8 14H40" stroke="#23262B" stroke-width="8"/><path d="M24 41V24M17 34l7 7 7-7" stroke="${ORANGE}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`,
  adapter: () => `<path d="M12 15H36V33H12Z" fill="#1E5AC8"/><circle cx="6.5" cy="24" r="5" fill="#1E5AC8"/><circle cx="41.5" cy="24" r="5" fill="#1E5AC8"/>`,
  loops: () => `<rect x="5" y="16" width="38" height="16" rx="8" stroke="#1E5AC8" stroke-width="6"/><rect x="16" y="5" width="16" height="38" rx="8" stroke="#23262B" stroke-width="6"/>`,
};
export const shape = (id, rail, s = 44) => `<svg class="shape" aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 48 48" fill="none">${(T[id] || T.straight)(rail)}</svg>`;
const D = {
  menu: 'M4 7h16M4 12h16M4 17h10', undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', redo: 'm15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3', fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  flip: 'M12 3v18M8 7l-5 5 5 5V7zM16 7l5 5-5 5V7z', bin: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', x: 'M6 6l12 12M18 6 6 18', play: 'M8 5l11 7-11 7V5z', pause: 'M8 5v14M16 5v14', fast: 'M4 6v12l8-6zM13 6v12l8-6z',
  lift: 'M4 19h16M6 19 17 7M17 13V7h-6', lower: 'M4 19h16M6 8l11 6M17 8v6h-6',
  hand: 'M8 12.5V6a1.6 1.6 0 0 1 3.2 0v5M11.2 11V4.6a1.6 1.6 0 0 1 3.2 0V11M14.4 11V6a1.6 1.6 0 0 1 3.2 0v8c0 4-2.4 6.5-6 6.5-3 0-4.4-1.2-5.8-3.6L3.6 13a1.6 1.6 0 0 1 2.7-1.7L8 13.5',
  spin: 'M20.5 12c0 2.2-3.8 4-8.5 4M12 8c4.7 0 8.5 1.8 8.5 4M3.5 12c0-2.2 3.8-4 8.5-4M3.5 12c0 1.7 2.2 3.1 5.3 3.7M9.5 12.7l3 3.3-3 3.3',
  turn: 'M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5', swap: 'M7 4 3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7', share: 'M12 15V3M7 8l5-5 5 5M5 12v8h14v-8', down: 'M12 4v11M7 10l5 5 5-5M5 19h14',
  copy: 'M9 9h11v11H9zM15 9V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h4', link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1', back: 'M15 5l-7 7 7 7', ok: 'M5 12.5l4.5 4.5L19 7.5',
  warn: 'M12 4 2.5 20h19L12 4zM12 10v4.5M12 17.2v.1', arrow: 'M12 19V6M6 12l6-6 6 6', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', dots: 'M5 12h.01M12 12h.01M19 12h.01', find: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4.5 4.5', grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  pen: 'M4 20l4-1 11-11-3-3L5 16z', reset: 'M4 12a8 8 0 1 0 2.5-5.8L4 8.5M4 4v4.5h4.5', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', file: 'M7 3h7l5 5v13H7zM14 3v5h5', list: 'M5 7h14M5 12h14M5 17h9', seat: 'M4 17h16M6 17l1.5-6h9L18 17M9 11V8h6v3',
  clock: 'M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0zM12 7.5V12l3 2',
};
export const ico = (n, w = 2) => `<svg class="ic" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"><path d="${D[n] || ''}"/></svg>`;
