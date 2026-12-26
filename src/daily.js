// Deterministic daily selection.
//
// TIMEZONE: the player's LOCAL calendar date (like Wordle). Everyone whose
// calendar says 2026-12-21 gets the same puzzle; it changes at local midnight.
// SEED: DAILY_SEED below. Same seed + same date + same pool = same puzzle,
// on every refresh and every device. No server needed.
//
// How: count days since EPOCH. Days are grouped into "cycles" the length of the
// pool; each cycle uses a seeded shuffle of the pool, so no puzzle repeats
// within a cycle. CAVEAT: adding/removing puzzles changes future picks. A real
// launch should freeze a schedule file or serve it (see README "Shared schedule").

export const DAILY_SEED = 'splice-quiz/daily/v1';
export const EPOCH = '2026-12-01';

/** 'YYYY-MM-DD' from the LOCAL calendar date of `date`. */
export function localDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;
export function dayNumber(dateKey, epoch = EPOCH) {
  const parse = (k) => {
    const m = DATE_KEY.exec(k);
    if (!m) throw new Error(`Bad date key: ${k}`);
    return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  };
  return Math.round((parse(dateKey) - parse(epoch)) / 86400000);
}

/** FNV-1a 32-bit string hash. */
export function hashString(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** mulberry32 PRNG: small, fast, deterministic. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle(list, seedString) {
  const rand = mulberry32(hashString(seedString));
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Pick the puzzle for a date. Pool order doesn't matter (sorted by id first). */
export function pickDaily(pool, dateKey, seed = DAILY_SEED) {
  if (!pool.length) return null;
  const sorted = [...pool].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const day = dayNumber(dateKey);
  const n = sorted.length;
  const cycle = Math.floor(day / n);
  const index = ((day % n) + n) % n;
  const order = seededShuffle(sorted.map((p) => p.id), `${seed}#${cycle}`);
  const id = order[index];
  return { puzzle: sorted.find((p) => p.id === id), dateKey, dayNumber: day, cycle, index, seed };
}
