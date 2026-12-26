// The transition engine: the rules of play, with no DOM and no network.
//
// RULES (implemented consistently here):
// 1. You pick one or more items on your counter, then pick a tool.
// 2. If the puzzle has a transition with EXACTLY that tool and EXACTLY those
//    items (order doesn't matter), it succeeds: the inputs are USED UP (removed
//    from the counter) and the output appears where the first input was.
// 3. Otherwise nothing changes: no item is used up, and you get a short reason.
// 4. Undo puts the counter back exactly as it was before your last successful step.
// 5. Reset puts the counter back to the starting words.
// 6. You win the moment the target dish is on your counter.
//
// 7. OPEN-ENDED COMBINATIONS: a combination that is not a puzzle step can be
//    LEARNED (see learn()). A learned combination becomes a normal transition
//    in state.discovered and then works mechanically, exactly like a puzzle
//    step. Puzzle steps always take priority. Learned knowledge survives undo
//    and reset (it is knowledge, not something on the counter).
//
// Stats are counted for the whole puzzle-day and are NOT erased by undo or
// reset (so reset can't be used to hide attempts): moves (successful tool uses,
// including ones later undone), invalid tries, undos, hints, resets.

import { TOOLS, toolRuleProblem } from './data/tools.js';
import { identityOf, entryProblems, isValidLabel } from './combine/identity.js';
import { timeProblem, TIMED, fmtRange, fmtTemp } from './time.js';

const sameSet = (a, b) => a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|');

export function itemInfo(puzzle, id) {
  return puzzle.items[id] || { label: id, category: 'unknown', form: 'solid', state: 'raw' };
}

export function createGame(puzzle) {
  return {
    puzzleId: puzzle.id,
    inventory: [...puzzle.start],
    history: [], // successful steps currently in effect: {transitionId, before}
    discovered: { items: {}, transitions: [] }, // learned open-ended combinations
    stats: { moves: 0, invalid: 0, undos: 0, hints: 0, resets: 0 },
    hint: null, // { transitionId, level }
    won: false,
    served: false, // the finished dish was put in the serving box
    firstWin: null, // stats snapshot at the first win
    lastMessage: null,
  };
}

/** The puzzle plus everything learned in this game. Puzzle steps come first. */
export function effective(puzzle, state) {
  const d = state?.discovered;
  if (!d || (!d.transitions.length && !Object.keys(d.items).length)) return puzzle;
  return { ...puzzle, items: { ...puzzle.items, ...d.items }, transitions: [...puzzle.transitions, ...d.transitions] };
}

/** Is there already a puzzle or learned step for exactly this tool + items? */
export function hasTransition(puzzle, state, toolId, inputs) {
  return Boolean(findTransition(effective(puzzle, state), toolId, inputs));
}

/** Learn a validated known-combination entry for these concrete items.
 *  Pure. Returns { ok, state, transition, message }. Idempotent. */
export function learn(puzzle, state, entry, inputIds) {
  const problems = entryProblems(entry);
  if (problems.length) return { ok: false, state, message: `Ignored a malformed combination (${problems[0]}).` };
  const eff = effective(puzzle, state);
  const ids = [...inputIds];
  const idents = ids.map((id) => identityOf(itemInfo(eff, id))).sort();
  if (idents.join('+') !== entry.inputs.map((i) => i.identity).sort().join('+')) {
    return { ok: false, state, message: 'That combination is for different items.' };
  }
  const existing = findTransition(eff, entry.tool, ids);
  if (existing) return { ok: true, state, transition: existing, message: '' };
  // Same identity as something this puzzle already knows -> reuse its id (so a
  // new route can still produce the puzzle's target).
  // Recipe levels teach the real steps, so there a shortcut makes an "Almost ..." instead.
  let made = entry.output;
  const own = puzzle.items && Object.keys(puzzle.items).find((id) => identityOf(puzzle.items[id]) === made.identity);
  if (puzzle.kind === 'recipe' && own && !puzzle.start.includes(own)) {
    const label = `Almost ${made.label.toLowerCase()}`;
    made = { ...made, label: isValidLabel(label) ? label : 'Almost the right thing' };
  }
  const outId = Object.keys(eff.items).find((id) => identityOf(eff.items[id]) === identityOf(made)) || `x:${identityOf(made)}`;
  if (ids.includes(outId)) return { ok: false, state, message: 'That combination would not change anything.' };
  const transition = { id: `d:${entry.key}:${[...ids].sort().join('+')}`, tool: entry.tool, inputs: ids, output: outId, why: entry.why, discovered: true, key: entry.key };
  const items = { ...state.discovered.items };
  if (!eff.items[outId]) {
    items[outId] = { label: made.label, category: made.category, form: made.form, state: made.state, madeBy: transition.id, discovered: true };
  }
  return {
    ok: true,
    transition,
    message: '',
    state: { ...state, discovered: { items, transitions: [...state.discovered.transitions, transition] } },
  };
}

/** A new combination the resolver judged as "makes nothing": counts as a try. */
export function rejectCombination(state, message) {
  return { ok: false, message, state: { ...state, stats: { ...state.stats, invalid: state.stats.invalid + 1 }, lastMessage: message } };
}

function findTransition(puzzle, toolId, inputs) {
  return puzzle.transitions.find((t) => t.tool === toolId && sameSet(t.inputs, inputs)) || null;
}

/** A helpful, non-spoiling reason why tool + selection does nothing. */
export function explainInvalid(puzzle, toolId, selected) {
  const tool = TOOLS[toolId];
  if (!tool || !puzzle.tools.includes(toolId)) return 'That tool is not in this kitchen today.';
  if (selected.length === 0) return `Pick one or more items first, then the ${tool.label.toLowerCase()}.`;
  const items = selected.map((id) => itemInfo(puzzle, id));
  const ruleProblem = toolRuleProblem(tool, items);
  if (ruleProblem) return ruleProblem;

  const sel = new Set(selected);
  const sameTool = puzzle.transitions.filter((t) => t.tool === toolId);
  if (toolId === 'assemble' && sameTool.some((t) => selected.every((id) => t.inputs.includes(id)) && t.inputs.length > selected.length)) {
    return 'Getting closer: these go together, but something else belongs in the stack too.';
  }
  if (sameTool.some((t) => selected.every((id) => t.inputs.includes(id)) && t.inputs.length > selected.length)) {
    return `Getting closer: the ${tool.label.toLowerCase()} can use ${selected.length > 1 ? 'these' : 'this'}, but it needs something else alongside.`;
  }
  if (sameTool.some((t) => t.inputs.every((id) => sel.has(id)))) {
    return `Too much at once: the ${tool.label.toLowerCase()} would work with fewer of these.`;
  }
  if (puzzle.transitions.some((t) => t.tool !== toolId && sameSet(t.inputs, selected))) {
    return selected.length > 1
      ? `These belong together, just not with the ${tool.label.toLowerCase()}. Try a different tool.`
      : `${items[0].label} is ready for a step, just not with the ${tool.label.toLowerCase()}. Try a different tool.`;
  }
  const names = items.map((i) => i.label.toLowerCase()).join(' + ');
  if (toolId === 'assemble') return `${names[0].toUpperCase()}${names.slice(1)} don't go together in this recipe.`;
  return `The ${tool.label.toLowerCase()} doesn't do anything useful with ${names} in this recipe.`;
}

/** Can these items sit together in a stack? Yes if they are all inputs of one
 *  step (any tool), so the stack can still become something. Assembling
 *  happens by dragging items onto each other; a stack that exactly matches an
 *  Assemble step combines at once. A stack that matches another tool's step
 *  waits to be dropped on that appliance. */
export function canStack(puzzle, ids) {
  return puzzle.transitions.some((t) => ids.every((id) => t.inputs.includes(id)));
}

/** Try a tool on the selected items. Returns { ok, state, transition, message }.
 *  `settings` = { tempF, minutes } the oven was set to. A step with real baking
 *  data (t.bake) only works at about the right temperature and time; without
 *  settings (replaying a solution) that check is skipped. */
export function applyTool(basePuzzle, state, toolId, selected, settings = null) {
  const puzzle = effective(basePuzzle, state);
  if (state.won) {
    return { ok: false, state, message: 'This dish is finished. Reset to play it again.' };
  }
  const missing = selected.filter((id) => !state.inventory.includes(id));
  const t = missing.length ? null : findTransition(puzzle, toolId, selected);
  if (!t || !puzzle.tools.includes(toolId)) {
    const message = missing.length
      ? 'One of those items is no longer on your counter.'
      : explainInvalid(puzzle, toolId, selected);
    const next = { ...state, stats: { ...state.stats, invalid: state.stats.invalid + 1 }, lastMessage: message };
    return { ok: false, state: next, message };
  }
  const wrong = settings ? timeProblem(t, settings, itemInfo(puzzle, t.inputs[0]).label) : null;
  if (wrong) {
    return { ok: false, badBake: true, message: wrong, state: { ...state, stats: { ...state.stats, invalid: state.stats.invalid + 1 }, lastMessage: wrong } };
  }
  const firstIdx = Math.min(...t.inputs.map((id) => state.inventory.indexOf(id)));
  const inventory = state.inventory.filter((id) => !t.inputs.includes(id));
  inventory.splice(Math.min(firstIdx, inventory.length), 0, t.output);
  const won = inventory.includes(puzzle.target);
  const stats = { ...state.stats, moves: state.stats.moves + 1 };
  const out = itemInfo(puzzle, t.output);
  const message = won
    ? `You made ${out.label}! ${t.why}`
    : `${t.inputs.map((id) => itemInfo(puzzle, id).label).join(' + ')} → ${out.label}. ${t.do || t.why}`;
  const next = {
    ...state,
    inventory,
    history: [...state.history, { transitionId: t.id, before: state.inventory }],
    stats,
    hint: null,
    won,
    firstWin: state.firstWin || (won ? { ...stats } : null),
    lastMessage: message,
  };
  return { ok: true, state: next, transition: t, message };
}

/** Put something in the serving box. Only the finished dish is accepted; nothing is used up otherwise. */
export function serve(puzzle, state, id) {
  const target = itemInfo(puzzle, puzzle.target).label;
  if (!state.inventory.includes(id)) return { ok: false, state, message: 'That is no longer on your counter.' };
  if (id !== puzzle.target) return { ok: false, state, message: `That's not ${target} yet.` };
  return { ok: true, state: { ...state, served: true, lastMessage: null }, message: `${target} is served!` };
}

/** What an item on the counter is made of, down to the base ingredients.
 *  { id, label, amount, base, tool, parts } */
export function composition(puzzle, state, id) {
  const all = effective(puzzle, state);
  const { label, amount = null } = itemInfo(all, id);
  const made = state.history.map((x) => all.transitions.find((t) => t.id === x.transitionId)).findLast((t) => t?.output === id);
  return made
    ? { id, label, amount, base: false, tool: made.tool, parts: made.inputs.map((i) => composition(puzzle, state, i)) }
    : { id, label, amount, base: true, tool: null, parts: [] };
}

export function undo(basePuzzle, state) {
  const puzzle = effective(basePuzzle, state);
  if (state.history.length === 0) {
    return { ok: false, state, message: 'Nothing to undo yet.' };
  }
  const last = state.history[state.history.length - 1];
  const t = puzzle.transitions.find((x) => x.id === last.transitionId);
  const message = `Undid: ${itemInfo(puzzle, t.output).label} is back to ${t.inputs.map((id) => itemInfo(puzzle, id).label).join(' + ')}.`;
  return {
    ok: true,
    message,
    state: {
      ...state,
      inventory: last.before,
      history: state.history.slice(0, -1),
      stats: { ...state.stats, undos: state.stats.undos + 1 },
      won: last.before.includes(puzzle.target),
      served: false,
      hint: null,
      lastMessage: message,
    },
  };
}

export function reset(puzzle, state) {
  const message = 'Back to the starting ingredients. Your stats for today are kept.';
  return {
    ok: true,
    message,
    state: {
      ...createGame(puzzle),
      discovered: state.discovered || { items: {}, transitions: [] },
      stats: { ...state.stats, resets: state.stats.resets + 1 },
      firstWin: state.firstWin,
      lastMessage: message,
    },
  };
}

/** The next solution step that can be done right now, or null.
 *  Works from any state: it looks for a solution transition whose inputs are on
 *  the counter and whose output is still needed for the target. */
export function nextUsefulStep(puzzle, state) {
  if (state.won) return null;
  const inv = new Set(state.inventory);
  const byOutput = new Map(puzzle.transitions.map((t) => [t.output, t]));
  // Everything the target still depends on that is not already on the counter.
  const needed = new Set();
  const visit = (id) => {
    if (inv.has(id) || needed.has(id)) return;
    needed.add(id);
    const t = byOutput.get(id);
    if (t) t.inputs.forEach(visit);
  };
  visit(puzzle.target);
  for (const tid of puzzle.solution) {
    const t = puzzle.transitions.find((x) => x.id === tid);
    if (needed.has(t.output) && t.inputs.every((id) => inv.has(id))) return t;
  }
  return null; // stuck: something needed was used up elsewhere -> undo/reset
}

/** Progressive hint: 1st press names the tool, 2nd press names tool + items. */
export function hint(puzzle, state) {
  const t = nextUsefulStep(puzzle, state);
  let message;
  let level = 0;
  if (state.won) message = 'You already finished this dish!';
  else if (!t) message = 'Something you need has been used in a different way. Try Undo, or Reset.';
  else {
    level = state.hint && state.hint.transitionId === t.id ? Math.min(state.hint.level + 1, 2) : 1;
    const tool = TOOLS[t.tool];
    const into = ['stovetop', 'grill', 'knife'].includes(t.tool) ? 'on' : 'in';
    const at = t.bake ? `, at ${fmtTemp(t.bake.tempF)} for ${fmtRange(t.bake)}` : t.minutes?.min && TIMED.includes(t.tool) ? `, for ${fmtRange(t.minutes)}` : '';
    const names = t.inputs.map((id) => itemInfo(puzzle, id).label);
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
    if (t.tool === 'assemble') {
      message = level === 1
        ? 'Hint: some of your things go together. Try dragging one onto another.'
        : `Hint: stack ${list} by dragging them onto each other.`;
    } else {
      message = level === 1
        ? `Hint: the ${tool.label.toLowerCase()} would help next.`
        : names.length > 1
          ? `Hint: stack ${list}, then drop the stack ${into} the ${tool.label.toLowerCase()}${at}.`
          : `Hint: put ${list} ${into} the ${tool.label.toLowerCase()}${at}.`;
    }
  }
  return {
    ok: Boolean(t),
    message,
    state: {
      ...state,
      hint: t ? { transitionId: t.id, level } : state.hint,
      stats: t ? { ...state.stats, hints: state.stats.hints + 1 } : state.stats,
      lastMessage: message,
    },
  };
}

/** Rebuild a state from a saved action log. Every action is re-checked, so a
 *  tampered or outdated log can't put the game into an impossible state. */
export function replay(puzzle, actions) {
  let state = createGame(puzzle);
  for (const a of actions) {
    let r;
    if (a.type === 'tool') r = applyTool(puzzle, state, a.tool, a.inputs, a.settings);
    else if (a.type === 'undo') r = undo(puzzle, state);
    else if (a.type === 'reset') r = reset(puzzle, state);
    else if (a.type === 'hint') r = hint(puzzle, state);
    else if (a.type === 'serve') r = serve(puzzle, state, puzzle.target);
    else if (a.type === 'learn') {
      r = learn(puzzle, state, a.entry, a.inputs);
      if (!r.ok) throw new Error(`Saved combination can't be replayed: ${r.message}`);
    } else if (a.type === 'reject') r = rejectCombination(state, a.reason || 'That makes nothing.');
    else throw new Error(`Unknown action type: ${a.type}`);
    if (a.ok !== undefined && r.ok !== a.ok) {
      throw new Error(`Saved action no longer gives the same result: ${JSON.stringify(a)}`);
    }
    state = r.state;
  }
  return state;
}

/** Minimum number of successful moves needed (the length of the solution). */
export const optimalMoves = (puzzle) => puzzle.solution.length;
