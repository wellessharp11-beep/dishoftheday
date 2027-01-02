// The puzzle generation pipeline. Runs OFFLINE at build time (scripts/build-puzzles.mjs)
// and in the Puzzle Lab for inspection. Players never run it.
//
//   1 select     a recipe card (Forkue live/snapshot, or a local card) + its plan
//   2 normalize  ingredient lines -> game words (lexicon); unknown words flagged
//   3 account    every card ingredient is used or explicitly omitted
//   4 map steps  each plan step -> a transition with a known tool
//   5 graph      items + edges; starting words = base ingredients used (+ decoys)
//   6 validate   missing inputs, cycles, reachability, tool sense, depth, replay
//   7 score      quality 0-100 + difficulty 1-10
//   8 gate       publish only if valid, score >= threshold and review approved

import { TOOLS, TOOL_ORDER } from '../data/tools.js';
import { lexiconById } from '../data/lexicon.js';
import { normalizeCard } from './normalize.js';
import { validatePuzzle } from './validate.js';
import { qualityScore, difficulty, isPublishable, WEIGHTS } from '../scoring.js';

export const PIPELINE_VERSION = 1;

function sourceFor(card, origin) {
  if (origin === 'local') {
    return { type: 'local-curated', recipeId: card.id, name: card.name, url: null, license: card.license, attribution: card.attribution, related: card.related || null };
  }
  return {
    type: 'forkue',
    origin, // 'live' or 'snapshot'
    recipeId: card.id,
    name: card.name,
    url: card.url,
    license: card.license,
    licenseUrl: card.licenseUrl,
    attribution: card.attribution,
    embed: card.embed || null,
    stepsNote: 'Forkue does not publish the method in its open data. The puzzle steps are a hand-written game simplification, not Forkue\'s method.',
  };
}

/** Run the whole pipeline. Never throws for bad data: problems end up in the trace. */
export function generatePuzzle({ card, plan, origin }) {
  const trace = [];
  const step = (stage, ok, detail, data) => trace.push({ stage, ok, detail, data });
  const fail = (status) => ({ status, puzzle: null, trace, validation: null, quality: null, difficulty: null });

  // 1 select
  if (!card) { step('select', false, 'No recipe card.'); return fail('rejected'); }
  step('select', true, `${card.name} (${card.id}) from ${origin === 'local' ? 'local curated card' : `Forkue (${origin})`}.`, { url: card.url });
  if (!plan) {
    step('plan', false, 'No reviewed step plan exists for this recipe. Forkue cards have no method, so steps cannot be safely mapped. Not playable; the app falls back to curated puzzles.');
    step('normalize', true, 'Ingredient words (for whoever writes a plan):', normalizeCard(card));
    return fail('no-plan');
  }

  // 2 normalize
  const norm = normalizeCard(card);
  const unmapped = norm.filter((n) => n.status === 'unmapped');
  step('normalize', unmapped.length === 0, unmapped.length ? `${unmapped.length} word(s) not in the lexicon: ${unmapped.map((u) => u.name).join(', ')}.` : `All ${norm.length} ingredients matched to game words.`, norm);

  // 3 account for every ingredient
  const used = new Set(plan.steps.flatMap((s) => s.inputs));
  const omitted = new Map(plan.omit.map((o) => [o.name, o.reason]));
  const accounting = norm.map((n) => ({
    ingredient: n.line,
    word: n.lexId,
    fate: n.lexId && used.has(n.lexId) ? 'used' : omitted.has(n.lexId) || omitted.has(n.name) ? `omitted: ${omitted.get(n.lexId) || omitted.get(n.name)}` : 'UNACCOUNTED',
  }));
  const unaccounted = accounting.filter((a) => a.fate === 'UNACCOUNTED');
  step('account', unaccounted.length === 0, unaccounted.length ? `Not used and not explicitly omitted: ${unaccounted.map((a) => a.ingredient).join('; ')}.` : 'Every card ingredient is used or omitted with a reason.', accounting);

  // 4 map steps -> transitions
  const cardWords = new Set(norm.map((n) => n.lexId).filter(Boolean));
  const outputs = new Set(plan.steps.map((s) => s.output.id));
  const stepProblems = [];
  for (const s of plan.steps) {
    if (!TOOLS[s.tool]) stepProblems.push(`${s.id}: unsupported tool "${s.tool}".`);
    for (const i of s.inputs) {
      if (!outputs.has(i) && !cardWords.has(i)) stepProblems.push(`${s.id}: "${i}" is not on the recipe card and not made by any step.`);
    }
  }
  const transitions = plan.steps.map((s) => ({ id: s.id, tool: s.tool, inputs: [...s.inputs], output: s.output.id, why: s.why, ...(s.bake ? { bake: s.bake } : {}), ...(s.minutes ? { minutes: s.minutes } : {}) }));
  step('map-steps', stepProblems.length === 0, stepProblems.length ? stepProblems.join(' ') : `${transitions.length} steps mapped to tools: ${transitions.map((t) => `${t.id}=${t.tool}`).join(', ')}.`, transitions);

  // 5 graph: items + starting words
  const items = {};
  const baseIds = [...new Set(plan.steps.flatMap((s) => s.inputs).filter((i) => !outputs.has(i)))];
  for (const id of [...baseIds, ...plan.decoys]) {
    const lex = lexiconById(id);
    items[id] = lex
      ? { label: lex.label, lex: id, category: lex.category, form: lex.form, state: 'raw', decoy: plan.decoys.includes(id) || undefined }
      : { label: id, lex: null, category: 'unknown', form: 'solid', state: 'raw' };
  }
  for (const s of plan.steps) {
    items[s.output.id] = { label: s.output.label, form: s.output.form || 'solid', state: TOOLS[s.tool]?.outputState || 'raw', madeBy: s.id };
  }
  // Starting words keep recipe-card order (stable, and no hidden hint in ordering).
  const cardOrder = norm.map((n) => n.lexId);
  const rank = (id) => (cardOrder.includes(id) ? cardOrder.indexOf(id) : 100 + plan.decoys.indexOf(id));
  const start = [...baseIds, ...plan.decoys].sort((a, b) => rank(a) - rank(b));
  step('graph', true, `${start.length} starting words, ${Object.keys(items).length - start.length} things to make, target "${plan.target}".`, {
    start,
    edges: transitions.map((t) => `${t.inputs.join(' + ')} --${t.tool}--> ${t.output}`),
  });

  const puzzle = {
    schemaVersion: 1,
    id: plan.puzzleId,
    kind: plan.kind,
    title: plan.title,
    target: plan.target,
    items,
    start,
    tools: [...TOOL_ORDER],
    transitions,
    solution: transitions.map((t) => t.id), // plan order is a valid dependency order (checked by replay)
    source: sourceFor(card, origin),
    review: plan.review,
    pipelineVersion: PIPELINE_VERSION,
  };

  // 6 validate (graph + replay)
  const validation = validatePuzzle(puzzle);
  const preErrors = [...unaccounted.map((a) => ({ code: 'unaccounted', message: `Unaccounted ingredient: ${a.ingredient}` })),
    ...stepProblems.map((m) => ({ code: 'missing-input', message: m }))];
  if (preErrors.length) {
    validation.errors.unshift(...preErrors);
    validation.ok = false;
  }
  step('validate', validation.ok, validation.ok
    ? `Valid. Replayed ${puzzle.solution.length} steps from the exact starting words and reached the target.`
    : validation.errors.map((e) => e.message).join(' '), validation);

  // 7 score
  const quality = qualityScore(puzzle, validation);
  const diff = difficulty(validation);
  step('score', !quality.disqualified, quality.disqualified ? 'Disqualified (invalid puzzles get no score).' : `Quality ${quality.total}/100 (${quality.band}); difficulty ${diff.value}/10 (${diff.label}).`, { quality, difficulty: diff });

  // 8 gate
  const publishable = isPublishable(puzzle, quality);
  const status = !validation.ok ? 'rejected' : publishable ? 'published' : 'proposed';
  step('gate', publishable, publishable
    ? `Published (review: ${plan.review.status}${plan.review.humanReviewed ? '' : ', awaiting human sign-off'}).`
    : !validation.ok ? 'Rejected: failed validation.'
    : quality.total < WEIGHTS.publishThreshold ? `Held: quality ${quality.total} is below the publish threshold ${WEIGHTS.publishThreshold}.`
    : `Held: review status is "${plan.review.status}".`);

  return { status, puzzle: { ...puzzle, quality, difficulty: diff, metrics: validation.metrics }, trace, validation, quality, difficulty: diff };
}
