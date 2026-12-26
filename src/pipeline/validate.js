// Puzzle validation: graph checks + replaying the solution in the real engine.
// A puzzle is only playable if this returns ok: true.

import { TOOLS, toolRuleProblem } from '../data/tools.js';
import { applyTool, createGame } from '../engine.js';

export const LIMITS = {
  // From the notes' "Rules of the game": Depth < 6. Adjustable assumption.
  maxDepth: 5,
  maxStartingWords: 12,
};

const key = (t) => `${t.tool}:${[...t.inputs].sort().join('+')}`;

/** Longest chain of tool steps from a starting word to `itemId`. */
export function depthOf(puzzle, itemId, seen = new Set()) {
  if (puzzle.start.includes(itemId)) return 0;
  const t = puzzle.transitions.find((x) => x.output === itemId);
  if (!t || seen.has(itemId)) return Infinity;
  seen.add(itemId);
  const d = 1 + Math.max(...t.inputs.map((i) => depthOf(puzzle, i, seen)));
  seen.delete(itemId);
  return d;
}

/** Find a cycle in the item graph (input -> output edges). Returns the cycle path or null. */
export function findCycle(transitions) {
  const edges = new Map();
  for (const t of transitions) {
    for (const i of t.inputs) {
      if (!edges.has(i)) edges.set(i, []);
      edges.get(i).push(t.output);
    }
  }
  const WHITE = 0, GREY = 1, BLACK = 2;
  const color = new Map();
  const stack = [];
  const dfs = (n) => {
    color.set(n, GREY);
    stack.push(n);
    for (const m of edges.get(n) || []) {
      if (color.get(m) === GREY) return [...stack.slice(stack.indexOf(m)), m];
      if ((color.get(m) || WHITE) === WHITE) {
        const c = dfs(m);
        if (c) return c;
      }
    }
    stack.pop();
    color.set(n, BLACK);
    return null;
  };
  for (const n of edges.keys()) {
    if ((color.get(n) || WHITE) === WHITE) {
      const c = dfs(n);
      if (c) return c;
    }
  }
  return null;
}

/** Everything that can ever be made from the start (ignoring "used up"). */
export function reachableItems(puzzle) {
  const have = new Set(puzzle.start);
  let grew = true;
  while (grew) {
    grew = false;
    for (const t of puzzle.transitions) {
      if (!have.has(t.output) && t.inputs.every((i) => have.has(i))) {
        have.add(t.output);
        grew = true;
      }
    }
  }
  return have;
}

/** Items the target actually depends on (walking back from the target). */
export function requiredItems(puzzle) {
  const need = new Set();
  const visit = (id) => {
    if (need.has(id)) return;
    need.add(id);
    const t = puzzle.transitions.find((x) => x.output === id);
    if (t) t.inputs.forEach(visit);
  };
  visit(puzzle.target);
  return need;
}

/** `limits` overrides LIMITS; `relaxedTools` allows what real recipes do but the puzzle
 *  rules don't (cooking something twice, many things in one pan). */
export function validatePuzzle(puzzle, limits = {}) {
  const L = { ...LIMITS, ...limits };
  const errors = [];
  const warnings = [];
  const err = (code, message) => errors.push({ code, message });
  const warn = (code, message) => warnings.push({ code, message });

  for (const f of ['id', 'title', 'target', 'items', 'start', 'tools', 'transitions', 'solution', 'source']) {
    if (puzzle[f] === undefined) err('schema', `Missing field "${f}".`);
  }
  if (errors.length) return { ok: false, errors, warnings, metrics: null };

  if (!puzzle.items[puzzle.target]) err('schema', `Target "${puzzle.target}" has no item entry.`);
  if (puzzle.start.length === 0) err('schema', 'No starting words.');
  if (puzzle.start.length > L.maxStartingWords) err('too-many-words', `More than ${L.maxStartingWords} starting words.`);
  if (puzzle.start.includes(puzzle.target)) err('trivial', 'The target is already a starting word.');
  if (!puzzle.source || !puzzle.source.url && puzzle.source.type !== 'local-curated') {
    err('source', 'Missing source URL / trace.');
  }

  const produced = new Map();
  const seenKeys = new Map();
  for (const t of puzzle.transitions) {
    const tool = TOOLS[t.tool];
    if (!tool) { err('unsupported-tool', `${t.id}: unknown tool "${t.tool}".`); continue; }
    if (!puzzle.tools.includes(t.tool)) err('unsupported-tool', `${t.id}: tool "${t.tool}" is not offered in this puzzle.`);
    for (const id of [...t.inputs, t.output]) {
      if (!puzzle.items[id]) err('schema', `${t.id}: item "${id}" has no item entry.`);
    }
    if (t.inputs.includes(t.output)) err('cycle', `${t.id}: output is also an input.`);
    if (!t.why) err('unexplained', `${t.id}: missing a one-sentence "why".`);
    const k = key(t);
    if (seenKeys.has(k)) err('ambiguous', `${t.id} and ${seenKeys.get(k)} use the same tool on the same items.`);
    seenKeys.set(k, t.id);
    if (produced.has(t.output)) err('ambiguous', `"${t.output}" can be made two ways (${produced.get(t.output)}, ${t.id}).`);
    produced.set(t.output, t.id);
    if (puzzle.start.includes(t.output)) err('ambiguous', `${t.id} makes "${t.output}", which is already a starting word.`);

    // Does the step make sense for that tool?
    const ins = t.inputs.map((id) => puzzle.items[id]).filter(Boolean);
    if (tool && ins.length === t.inputs.length) {
      const problem = L.relaxedTools ? null : toolRuleProblem(tool, ins);
      if (problem) err('nonsensical', `${t.id} (${tool.label}): ${problem}`);
      const out = puzzle.items[t.output];
      if (out && out.state !== tool.outputState) {
        err('nonsensical', `${t.id}: ${tool.label} should produce a "${tool.outputState}" item, but "${t.output}" is "${out.state}".`);
      }
    }
  }

  // Missing inputs: not a starting word and not made by any step.
  for (const t of puzzle.transitions) {
    for (const i of t.inputs) {
      if (!puzzle.start.includes(i) && !produced.has(i)) err('missing-input', `${t.id} needs "${i}", which is never available.`);
    }
  }

  const cycle = findCycle(puzzle.transitions);
  if (cycle) err('cycle', `Cycle: ${cycle.join(' → ')}.`);

  const reach = reachableItems(puzzle);
  if (!reach.has(puzzle.target)) err('unreachable', `Target "${puzzle.target}" can't be reached from the starting words.`);

  const depth = cycle ? Infinity : depthOf(puzzle, puzzle.target);
  if (Number.isFinite(depth) && depth > L.maxDepth) err('too-deep', `Solution depth ${depth} exceeds the limit of ${L.maxDepth}.`);

  // Replay the declared solution from the exact initial state.
  let replayState = null;
  const solutionTs = puzzle.solution.map((id) => puzzle.transitions.find((t) => t.id === id));
  if (solutionTs.some((t) => !t)) err('solution', 'Solution names a step that does not exist.');
  else if (!errors.length) {
    let s = createGame(puzzle);
    for (const t of solutionTs) {
      const r = applyTool(puzzle, s, t.tool, t.inputs);
      if (!r.ok) { err('solution', `Replay failed at ${t.id}: ${r.message}`); break; }
      s = r.state;
    }
    replayState = s;
    if (!s.won) err('solution', 'Replaying the solution does not produce the target.');
  }

  // Metrics used by scoring and difficulty.
  const required = requiredItems(puzzle);
  const unusedLeaves = puzzle.start.filter((id) => !required.has(id));
  if (unusedLeaves.length) warn('decoys', `Starting words not needed for the dish: ${unusedLeaves.join(', ')}.`);
  const toolCounts = {};
  for (const t of solutionTs.filter(Boolean)) toolCounts[t.tool] = (toolCounts[t.tool] || 0) + 1;
  const traps = puzzle.transitions.filter((t) => !puzzle.solution.includes(t.id) && t.inputs.some((i) => required.has(i)));
  if (traps.length) warn('traps', `Side steps that use up needed items (undo fixes them): ${traps.map((t) => t.id).join(', ')}.`);

  // Branching: on the solution path, how many steps are possible at each point?
  let branching = 0;
  if (!errors.length) {
    let s = createGame(puzzle);
    const counts = [];
    for (const t of solutionTs) {
      const inv = new Set(s.inventory);
      counts.push(puzzle.transitions.filter((x) => x.inputs.every((i) => inv.has(i))).length);
      s = applyTool(puzzle, s, t.tool, t.inputs).state;
    }
    branching = counts.reduce((a, b) => a + b, 0) / counts.length;
  }

  const metrics = {
    depth: Number.isFinite(depth) ? depth : null,
    steps: puzzle.solution.length,
    startingWords: puzzle.start.length,
    unusedLeaves: unusedLeaves.length,
    toolCounts,
    distinctTools: Object.keys(toolCounts).length,
    branching: Math.round(branching * 100) / 100,
    traps: traps.length,
    unexplainedSteps: puzzle.transitions.filter((t) => !t.why).length,
  };
  return { ok: errors.length === 0, errors, warnings, metrics, replayWon: Boolean(replayState?.won) };
}
