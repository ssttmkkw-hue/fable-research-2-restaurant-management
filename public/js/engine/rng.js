// 可复现随机：所有随机都来自 seed + 若干标签 的派生流。
// 这样存档只需要存 JSON 状态，不需要存 RNG 内部状态；同一天重算结果一致。

export function hashStr(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15; h = Math.imul(h, 2246822507);
  h ^= h >>> 13; h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return h >>> 0;
}

export function mulberry32(a) {
  let s = a >>> 0;
  return function () {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// rngFor(seed, 'day', 3, 'weather') -> 独立随机流
export function rngFor(seed, ...tags) {
  const r = mulberry32(hashStr(String(seed) + '|' + tags.join('|')));
  r(); r();
  return makeRng(r);
}

export function makeRng(r) {
  const api = {
    f: () => r(),
    range: (a, b) => a + (b - a) * r(),
    int: (a, b) => Math.floor(a + (b - a + 1) * r()),
    chance: (p) => r() < p,
    pick: (arr) => arr[Math.floor(r() * arr.length)],
    normal: () => {
      let u = 0, v = 0;
      while (u === 0) u = r();
      while (v === 0) v = r();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    // 随机取整：期望值不变
    round: (x) => {
      const fl = Math.floor(x);
      return fl + (r() < x - fl ? 1 : 0);
    },
    shuffle: (arr) => {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    },
    weighted: (items, wf) => {
      let tot = 0;
      const ws = items.map((it) => { const w = Math.max(0, wf(it)); tot += w; return w; });
      if (tot <= 0) return items[0];
      let x = r() * tot;
      for (let i = 0; i < items.length; i++) { x -= ws[i]; if (x <= 0) return items[i]; }
      return items[items.length - 1];
    },
  };
  return api;
}

export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const round2 = (x) => Math.round(x * 100) / 100;
export const yuan = (x) => Math.round(x);
