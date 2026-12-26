// How a served dish is judged. processOf() replays the player's action log
// through the engine and writes down what really happened; ruleScore() turns
// that into flames. The server's AI writes the review from the same facts
// (server/review-service.js) and may move the score by one flame at most.
// ruleReview() is the clearly labelled fallback without AI. Weights are provisional.
import { createGame, applyTool, undo, reset, hint, learn, rejectCombination, serve, itemInfo, effective } from './engine.js';
import { TOOLS } from './data/tools.js';
import { fmtMinutes, fmtRange, fmtTemp } from './time.js';

export const MAX_FLAMES = 5;
/** Flames taken off for each of these. */
export const REVIEW_WEIGHTS = { wrongTimes: 0.5, misses: 0.25, detours: 0.5, hints: 0.5, skipped: 1, looked: 0.5 };

const toolText = (t) => (t === 'assemble' ? 'put together' : TOOLS[t]?.label.toLowerCase() || t);
const settingText = (s) => (s ? ` (set to ${s.tempF ? `${fmtTemp(s.tempF)}, ` : ''}${fmtMinutes(s.minutes)})` : '');

/** Throws if the log doesn't fit the puzzle. */
export function processOf(puzzle, actions, { looked = false } = {}) {
  let state = createGame(puzzle);
  let log = [];
  const n = { wrongTimes: 0, misses: 0, detours: 0, hints: 0, undos: 0, restarts: 0 };
  const own = new Set(puzzle.transitions.map((t) => t.id));
  for (const a of actions) {
    const names = () => (a.inputs || []).map((id) => itemInfo(effective(puzzle, state), id).label).join(' + ');
    let r;
    if (a.type === 'tool') {
      const what = `${names()}, ${toolText(a.tool)}${settingText(a.settings)}`;
      r = applyTool(puzzle, state, a.tool, a.inputs, a.settings);
      if (r.ok && own.has(r.transition.id)) log.push(`Right: ${what}.`);
      else if (r.ok) { n.detours += 1; log.push(`Not in the recipe: ${what}, which made ${itemInfo(effective(puzzle, r.state), r.transition.output).label}.`); }
      else if (r.badBake) { n.wrongTimes += 1; log.push(`Wrong time or heat: ${what}. ${r.message}`); }
      else { n.misses += 1; log.push(`Didn't work: ${what}.`); }
    } else if (a.type === 'undo') { r = undo(puzzle, state); if (r.ok) { n.undos += 1; log.push('Undid the last step.'); } }
    else if (a.type === 'reset') { r = reset(puzzle, state); n.restarts += 1; log = []; }
    else if (a.type === 'hint') { r = hint(puzzle, state); if (r.ok) { n.hints += 1; log.push('Asked for a hint.'); } }
    else if (a.type === 'learn') r = learn(puzzle, state, a.entry, a.inputs);
    else if (a.type === 'reject') { r = rejectCombination(state, 'No.'); n.misses += 1; }
    else if (a.type === 'serve') r = serve(puzzle, state, puzzle.target);
    else throw new Error(`Unknown action type: ${a.type}`);
    if (a.ok !== undefined && r.ok !== a.ok) throw new Error('The log does not fit this puzzle.');
    state = r.state;
  }
  const done = new Set(state.history.map((x) => x.transitionId));
  const skipped = puzzle.solution.map((id) => puzzle.transitions.find((t) => t.id === id)).filter((t) => !done.has(t.id));
  return { served: Boolean(state.served), log, counts: { ...n, skipped: skipped.length, looked: looked ? 1 : 0 }, skipped: skipped.map((t) => t.do || t.why) };
}

export function ruleScore(counts) {
  const off = Object.entries(REVIEW_WEIGHTS).reduce((sum, [k, w]) => sum + w * (counts[k] || 0), 0);
  return Math.max(1, Math.round(MAX_FLAMES - off));
}
export const isFlawless = (counts) => Object.keys(REVIEW_WEIGHTS).every((k) => !counts[k]);

/** What the real recipe says, one line a step. */
export const recipeLines = (puzzle) => puzzle.solution.map((id) => puzzle.transitions.find((t) => t.id === id)).map((t) =>
  `${t.do || `${t.inputs.map((i) => itemInfo(puzzle, i).label).join(' + ')}, ${toolText(t.tool)}: ${itemInfo(puzzle, t.output).label}`}${t.bake ? ` (${fmtTemp(t.bake.tempF)}, ${fmtRange(t.bake)})` : t.minutes?.min ? ` (${fmtRange(t.minutes)})` : ''}`);

const times = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export function ruleReview(process) {
  const { counts: c } = process;
  const notes = [
    c.skipped && `${times(c.skipped, 'step of the recipe was', 'steps of the recipe were')} left out`,
    c.wrongTimes && `the time or heat was off ${times(c.wrongTimes, 'time', 'times')}`,
    c.detours && `you made ${times(c.detours, 'thing', 'things')} the recipe doesn't ask for`,
    c.misses && `${times(c.misses, 'try', 'tries')} did nothing`,
    c.hints && `you used ${times(c.hints, 'hint', 'hints')}`,
    c.looked && 'you looked at the recipe',
  ].filter(Boolean);
  return {
    flames: ruleScore(c), by: 'rules',
    text: notes.length ? `You served it, and every step you made counts. What cost you flames: ${notes.join('; ')}.` : 'You followed the real recipe from start to finish, with the right times and no mistakes.',
  };
}
