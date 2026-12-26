// Stable identities for open-ended combinations. Shared by browser and server.
//
// ITEM IDENTITY = normalized name + "@" + state, e.g. "garlic@raw", "garlic@cut".
//   - Case, spacing, accents, punctuation and simple plurals don't matter:
//     "Bread Slices", "bread slice", "bread  slices" -> "bread slice"
//   - State DOES matter: raw garlic and cut garlic are different things.
// COMBINATION KEY = version | tool | sorted input identities (a multiset).
//   - Input order never matters ("A onto B" == "B onto A").
//   - The tool (operation) matters: knife(x) != oven(x).
// So equivalent inputs always hit the same key, and the same key always
// replays the same stored result.

import { TOOLS, STATE_WORDS } from '../data/tools.js';
import { CATEGORY_COLORS } from '../visuals.js';

export const KEY_VERSION = 'v1';
export const CATEGORIES = Object.keys(CATEGORY_COLORS);
export const FORMS = ['solid', 'liquid', 'paste', 'powder'];
export const STATES = Object.keys(STATE_WORDS);
export const MAX_INPUTS = 8;
// Letters (incl. accented), spaces, apostrophes, hyphens. 1-40 chars, max 5 words.
const LABEL_RE = /^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ' -]{0,39}$/;

const stem = (w) => (w.endsWith('oes') ? w.slice(0, -2) : w.endsWith('ss') ? w : w.replace(/s$/, ''));

export function normLabel(label) {
  return String(label)
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z\s-]/g, ' ')
    .replace(/-/g, ' ')
    .split(/\s+/).filter(Boolean).map(stem).join(' ');
}

export const identityOf = (item) => `${normLabel(item.label)}@${item.state || 'raw'}`;

export function comboKey(tool, identities) {
  return `${KEY_VERSION}|${tool}|${[...identities].sort().join('+')}`;
}

export function isValidLabel(label) {
  return typeof label === 'string' && LABEL_RE.test(label.trim()) && label.trim().split(/\s+/).length <= 5 && normLabel(label).length > 0;
}

/** Check an input descriptor sent by a client. Returns an error string or null. */
export function inputProblem(d) {
  if (!d || typeof d !== 'object') return 'input is not an object';
  if (!isValidLabel(d.label)) return 'input label must be 1-40 letters (max 5 words)';
  if (!CATEGORIES.includes(d.category)) return `bad category "${d.category}"`;
  if (!FORMS.includes(d.form)) return `bad form "${d.form}"`;
  if (!STATES.includes(d.state)) return `bad state "${d.state}"`;
  return null;
}

/** Strictly validate a known-combination entry. Returns a list of problems ([] = valid).
 *  Used before saving (server), before caching (browser) and before replaying. */
export function entryProblems(e) {
  const p = [];
  if (!e || typeof e !== 'object') return ['entry is not an object'];
  const tool = TOOLS[e.tool];
  if (!tool) p.push(`unknown tool "${e.tool}"`);
  if (!Array.isArray(e.inputs) || e.inputs.length < 1 || e.inputs.length > MAX_INPUTS) p.push('inputs must be a list of 1-8');
  else {
    e.inputs.forEach((i, n) => {
      const prob = inputProblem(i);
      if (prob) p.push(`input ${n}: ${prob}`);
      else if (i.identity !== identityOf(i)) p.push(`input ${n}: identity mismatch`);
    });
    if (tool && (e.inputs.length < tool.minInputs || e.inputs.length > tool.maxInputs)) p.push(`${e.tool} takes ${tool.minInputs}-${tool.maxInputs} inputs`);
  }
  const o = e.output;
  if (!o || typeof o !== 'object') p.push('missing output');
  else {
    if (!isValidLabel(o.label)) p.push('output label must be 1-40 letters (max 5 words)');
    if (!CATEGORIES.includes(o.category)) p.push(`bad output category "${o.category}"`);
    if (!FORMS.includes(o.form)) p.push(`bad output form "${o.form}"`);
    if (tool && o.state !== tool.outputState) p.push(`output state must be "${tool.outputState}" for ${e.tool}`);
    if (o.identity !== identityOf(o)) p.push('output identity mismatch');
    if (Array.isArray(e.inputs) && e.inputs.some((i) => i.identity === o.identity)) p.push('output is the same as an input');
  }
  if (typeof e.why !== 'string' || !e.why.trim() || e.why.length > 200) p.push('why must be 1-200 characters');
  if (!p.length && e.key !== comboKey(e.tool, e.inputs.map((i) => i.identity))) p.push('key does not match tool + inputs');
  return p;
}

/** Descriptor of a game item, as sent to the server / stored in entries. */
export const describe = (item) => ({
  label: item.label,
  category: CATEGORIES.includes(item.category) ? item.category : 'unknown',
  form: FORMS.includes(item.form) ? item.form : 'solid',
  state: item.state || 'raw',
});
