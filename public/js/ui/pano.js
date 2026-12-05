// 街景绘制：天空、建筑、行人。全部用 emoji + CSS，无图片资源。
import { h } from './dom.js';
import { SEGMENTS, SEG_IDS, slotIndex } from '../engine/data.js';
import { rngFor } from '../engine/rng.js';

const BLD = {
  metro: ['🏬', '🚉', '🏢', '🚏'], office: ['🏢', '🏦', '🏢', '🌴'], site: ['🏗️', '🚧', '🏚️', '🚜'],
  resid: ['🏘️', '🌳', '🏠', '🛝'], school: ['🏫', '🌳', '🏤', '🌲'], nightmkt: ['🎪', '🏮', '🎡', '🏮'],
};
const SUN = { morning: '🌤️', noon: '☀️', evening: '🌇', night: '🌙' };
const PEOPLE = {
  worker: ['👷', '👷‍♂️', '👷‍♀️'], office: ['👩‍💼', '👨‍💼', '🧑‍💼'], neighbor: ['👵', '👴', '🧓'],
  student: ['🧑‍🎓', '👩‍🎓', '👨‍🎓'], commuter: ['🚶', '🏃', '🚶‍♀️', '🏃‍♀️'], night: ['🕺', '💃', '🧑‍🎤'],
};

export function sky(slotId) { return h('div', { class: 'sky ' + slotId }); }
export function sun(slotId, weatherIcon) { return h('div', { class: 'sun' }, weatherIcon || SUN[slotId]); }
export function buildings(spotId) {
  const b = BLD[spotId] || BLD.metro;
  return h('div', { class: 'bld' }, h('span', { class: 'b2' }, b[1]), h('span', { class: 'b1' }, b[0]), h('span', { class: 'b3' }, b[3]), h('span', { class: 'b2' }, b[2]));
}
export function ground() { return h('div', { class: 'ground' }); }

// crowd: [{seg, n}]；按人数比例放小人。eatShare(seg) 决定头上有没有"🍴"
export function walkers(crowd, slotId, seed, opts = {}) {
  const si = slotIndex(slotId);
  const total = crowd.reduce((a, c) => a + c.n, 0);
  const max = opts.max || 26;
  const count = total <= 0 ? 0 : Math.max(2, Math.min(max, Math.round(Math.sqrt(total) * 0.52)));
  const rng = rngFor(seed, 'walk', slotId, total);
  const out = [];
  const bandH = opts.bandH || 62;
  for (let i = 0; i < count; i++) {
    const c = rng.weighted(crowd, (x) => x.n);
    const S = SEGMENTS[c.seg];
    const fast = c.seg === 'commuter';
    const dur = (fast ? 5 : 9) + rng.f() * (fast ? 3 : 7);
    const eat = rng.chance(Math.min(0.95, S.appetite[si] * 1.1));
    const w = h('span', { class: 'walker' + (rng.chance(0.5) ? ' rev' : ''), style: { bottom: Math.round(4 + rng.f() * bandH) + 'px', animationDuration: dur.toFixed(1) + 's', animationDelay: (-rng.f() * dur).toFixed(1) + 's', zIndex: String(2) } },
      h('span', { class: 'body' }, rng.pick(PEOPLE[c.seg])), eat && opts.forks !== false ? h('span', { class: 'fork' }, '🍴') : null);
    out.push(w);
  }
  return out;
}

export function legend() {
  return h('div', { class: 'legend' }, SEG_IDS.map((g) => h('span', null, `${PEOPLE[g][0]} ${SEGMENTS[g].name}`)), h('span', null, '🍴 在找吃的'));
}
export { PEOPLE };
