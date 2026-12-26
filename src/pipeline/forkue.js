// Adapter for the Forkue Recipe API (https://forkue.com/developers/).
// Checked 2026-12-21 against https://forkue.com/openapi.json:
//   GET /open/v1/index.json            -> { recipes: [{id, name, url, json, ...}] }
//   GET /open/v1/recipes/{slug}.json   -> RecipeCard (CC BY 4.0)
// No key needed, CORS open, static cards have no rate limit.
// IMPORTANT: cards contain ingredients but NOT the method (steps). Forkue keeps
// the method on its own pages. So step plans in this project are hand-written.
// Licence: CC BY 4.0. Show "Recipe by Forkue" and link each recipe's url.
//
// To add another data source, write an adapter with the same shape:
//   fetchCard(id, opts) -> { ok: true, card, origin } | { ok: false, kind, error }
// where card has at least: id, name, url, ingredients[], license, attribution.

import { SNAPSHOT_CARDS, SNAPSHOT_META } from '../data/forkue-snapshot.js';

export const FORKUE_BASE = 'https://forkue.com';
export const REQUIRED_CARD_FIELDS = ['id', 'name', 'url', 'cuisine', 'course', 'minutes', 'servings', 'ingredients', 'license', 'attribution'];
const SLUG = /^[a-z0-9-]{1,120}$/;

export const cardUrl = (id) => `${FORKUE_BASE}/open/v1/recipes/${id}.json`;

/** Check a card against the fields the RecipeCard schema marks required. */
export function checkCard(card) {
  const problems = [];
  if (!card || typeof card !== 'object') return { ok: false, problems: ['not an object'] };
  for (const f of REQUIRED_CARD_FIELDS) if (card[f] === undefined) problems.push(`missing "${f}"`);
  if (card.ingredients !== undefined && (!Array.isArray(card.ingredients) || card.ingredients.length === 0)) problems.push('ingredients must be a non-empty list');
  if (card.url !== undefined && !String(card.url).startsWith(`${FORKUE_BASE}/`)) problems.push('url is not a Forkue page');
  return { ok: problems.length === 0, problems };
}

/** Fetch one live card. Never throws: failures come back as { ok:false, kind, error }. */
export async function fetchCard(id, { fetchImpl = globalThis.fetch, timeoutMs = 8000 } = {}) {
  if (!SLUG.test(String(id))) return { ok: false, kind: 'bad-id', error: 'Recipe id must be lower-case letters, digits and dashes.' };
  if (typeof fetchImpl !== 'function') return { ok: false, kind: 'offline', error: 'No network available (fetch unsupported).' };
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(cardUrl(id), { signal: controller?.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) return { ok: false, kind: res.status === 404 ? 'not-found' : 'http', error: `Forkue answered HTTP ${res.status}.` };
    let card;
    try { card = await res.json(); } catch { return { ok: false, kind: 'invalid', error: 'Forkue sent something that is not valid JSON.' }; }
    const check = checkCard(card);
    if (!check.ok) return { ok: false, kind: 'invalid', error: `Card failed schema check: ${check.problems.join('; ')}.` };
    if (card.id !== id) return { ok: false, kind: 'invalid', error: `Asked for "${id}" but got "${card.id}".` };
    return { ok: true, card, origin: 'live' };
  } catch (e) {
    const aborted = e?.name === 'AbortError';
    return { ok: false, kind: aborted ? 'timeout' : 'offline', error: aborted ? `No answer within ${timeoutMs / 1000}s.` : `Network error: ${e?.message || e}` };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function snapshotCard(id) {
  const card = SNAPSHOT_CARDS.find((c) => c.id === id);
  return card ? { ok: true, card, origin: 'snapshot', snapshotDate: SNAPSHOT_META.fetched } : { ok: false, kind: 'not-in-snapshot', error: `"${id}" is not in the local snapshot.` };
}

/** Live first, then the local snapshot. The result always says which one it used. */
export async function getCard(id, opts = {}) {
  const live = await fetchCard(id, opts);
  if (live.ok) return live;
  const snap = snapshotCard(id);
  return snap.ok ? { ...snap, liveError: live } : { ok: false, kind: live.kind, error: live.error, snapshotError: snap.error };
}
