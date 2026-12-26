// Puzzle QUALITY score (0-100) and DIFFICULTY estimate (1-10).
// These judge the PUZZLE, never the player. All thresholds are PROVISIONAL,
// adjustable assumptions, not established facts. Change them in WEIGHTS below.
//
// Quality = Depth + Variety + Familiarity + Fairness + Clarity (each 0-20).
// An unsolvable / invalid puzzle is DISQUALIFIED (total 0), never averaged.
//
// Not scored by formula (kept as human-review fields instead): cleverness and
// puns/wordplay (e.g. the notes' "empty -> MT"). A formula can't judge those.

import { lexiconById, FAMILIARITY_VALUE } from './data/lexicon.js';

export const WEIGHTS = {
  // Depth: points for the longest chain of steps. Sweet spot 3-4 (assumption);
  // the notes' rule "Depth < 6" makes 6+ invalid.
  depthTable: { 0: 0, 1: 6, 2: 13, 3: 20, 4: 20, 5: 14 },
  // Variety: 6 per extra distinct tool + 8 x (1 - share of the most-used tool).
  varietyPerTool: 6,
  varietyBalance: 8,
  // Clarity: free up to 6 starting words and 1 unrelated "decoy" word.
  clarityFreeWords: 6,
  clarityPerExtraWord: 2,
  clarityFreeDecoys: 1,
  clarityPerExtraDecoy: 4,
  clarityTooFewWords: 6, // penalty when fewer than 2 starting words
  // Fairness: base from how guessable each output name is, minus penalties.
  fairnessTrapPenalty: 4,
  fairnessUnexplainedPenalty: 3,
  publishThreshold: 60,
};

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const r1 = (x) => Math.round(x * 10) / 10;
// Crude stemmer: "potatoes" -> "potato", "slices" -> "slice".
const stem = (w) => (w.endsWith('oes') ? w.slice(0, -2) : w.replace(/s$/, ''));
const words = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z]+/g)?.map(stem) || [];

/** Does the output's name share a word with an input's name (so it can be guessed)? */
export function isNameLinked(puzzle, t) {
  const outWords = new Set(words(puzzle.items[t.output]?.label));
  return t.inputs.some((i) => words(puzzle.items[i]?.label).some((w) => outWords.has(w)));
}

export function qualityScore(puzzle, validation) {
  const m = validation.metrics;
  if (!validation.ok || !m) {
    return {
      total: 0,
      disqualified: true,
      band: 'disqualified',
      reasons: validation.errors.map((e) => e.message),
      components: null,
    };
  }
  const W = WEIGHTS;

  // 1. Depth
  const depthPts = W.depthTable[m.depth] ?? 0;

  // 2. Variety
  const shares = Object.values(m.toolCounts).map((c) => c / m.steps);
  const maxShare = Math.max(...shares);
  const varietyRaw = W.varietyPerTool * (m.distinctTools - 1) + W.varietyBalance * (1 - maxShare);
  const varietyPts = r1(clamp(varietyRaw, 0, 20));

  // 3. Familiarity of starting words
  const famValues = puzzle.start.map((id) => {
    const lex = lexiconById(puzzle.items[id]?.lex);
    if (!lex) return { id, tier: 'unknown', value: FAMILIARITY_VALUE.unknown };
    if (lex.properNoun) return { id, tier: 'proper noun', value: 0 };
    return { id, tier: lex.familiarity, value: FAMILIARITY_VALUE[lex.familiarity] };
  });
  const famMean = famValues.reduce((a, b) => a + b.value, 0) / famValues.length;
  const familiarityPts = r1(clamp(20 * famMean, 0, 20));

  // 4. Fairness (only reached if replay verified the solution)
  const linked = puzzle.transitions.filter((t) => isNameLinked(puzzle, t)).length;
  const linkedShare = linked / puzzle.transitions.length;
  const fairnessRaw = 20 * (0.5 + 0.5 * linkedShare) - W.fairnessTrapPenalty * m.traps - W.fairnessUnexplainedPenalty * m.unexplainedSteps;
  const fairnessPts = r1(clamp(fairnessRaw, 0, 20));

  // 5. Clarity vs. too many / unrelated starting words
  const clarityRaw = 20
    - W.clarityPerExtraWord * Math.max(0, m.startingWords - W.clarityFreeWords)
    - W.clarityPerExtraDecoy * Math.max(0, m.unusedLeaves - W.clarityFreeDecoys)
    - (m.startingWords < 2 ? W.clarityTooFewWords : 0);
  const clarityPts = r1(clamp(clarityRaw, 0, 20));

  const components = {
    depth: { points: depthPts, inputs: { depth: m.depth }, formula: `table[${m.depth}]` },
    variety: {
      points: varietyPts,
      inputs: { distinctTools: m.distinctTools, maxShare: r1(maxShare * 100) / 100 },
      formula: `clamp(6×(${m.distinctTools}−1) + 8×(1−${(Math.round(maxShare * 100) / 100)}), 0, 20) = ${r1(varietyRaw)}`,
    },
    familiarity: {
      points: familiarityPts,
      inputs: { words: famValues },
      formula: `20 × mean(${famValues.map((f) => f.value).join(', ')}) = ${r1(20 * famMean)}`,
    },
    fairness: {
      points: fairnessPts,
      inputs: { verified: true, nameLinkedSteps: `${linked}/${puzzle.transitions.length}`, traps: m.traps, unexplained: m.unexplainedSteps },
      formula: `clamp(20×(0.5+0.5×${r1(linkedShare * 100) / 100}) − 4×${m.traps} − 3×${m.unexplainedSteps}, 0, 20) = ${r1(fairnessRaw)}`,
    },
    clarity: {
      points: clarityPts,
      inputs: { startingWords: m.startingWords, unrelatedWords: m.unusedLeaves },
      formula: `clamp(20 − 2×max(0, ${m.startingWords}−6) − 4×max(0, ${m.unusedLeaves}−1)${m.startingWords < 2 ? ' − 6' : ''}, 0, 20) = ${r1(clarityRaw)}`,
    },
  };
  const total = Math.round(depthPts + varietyPts + familiarityPts + fairnessPts + clarityPts);
  return {
    total: clamp(total, 0, 100),
    disqualified: false,
    band: total >= 70 ? 'high' : total >= 40 ? 'medium' : 'low',
    components,
  };
}

/** Difficulty for the player, separate from quality. 1-10 and a label. */
export function difficulty(validation) {
  const m = validation.metrics;
  if (!validation.ok || !m) return { value: null, label: 'n/a', raw: null, formula: 'invalid puzzle' };
  const raw = m.depth + 0.25 * m.steps + (m.branching - 1) + 0.5 * m.unusedLeaves;
  const value = clamp(Math.round(raw), 1, 10);
  return {
    value,
    label: value <= 4 ? 'Easy' : value <= 7 ? 'Medium' : 'Hard',
    raw: Math.round(raw * 100) / 100,
    formula: `depth ${m.depth} + 0.25×steps ${m.steps} + (branching ${m.branching} − 1) + 0.5×decoys ${m.unusedLeaves} = ${Math.round(raw * 100) / 100}`,
  };
}

export const isPublishable = (puzzle, quality) =>
  !quality.disqualified &&
  quality.total >= WEIGHTS.publishThreshold &&
  ['approved', 'approved-provisional'].includes(puzzle.review?.status);
