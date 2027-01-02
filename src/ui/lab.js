// Puzzle Lab: a developer view. Re-runs the generation pipeline in the browser
// so you can trace any puzzle back to its recipe, see each validation check,
// the full score arithmetic, and the review fields. (It must never show the dish schedule: players can open this.)

import { PLANS } from '../pipeline/plans.js';
import { runPlan, unplannedCards, cardForPlan } from '../pipeline/catalog.js';
import { generatePuzzle } from '../pipeline/generate.js';
import { fetchCard, getCard } from '../pipeline/forkue.js';
import { SNAPSHOT_META } from '../data/forkue-snapshot.js';
import { WEIGHTS } from '../scoring.js';
import { LIMITS } from '../pipeline/validate.js';

export function renderLab(main, { h }) {
  const unplanned = unplannedCards();
  const options = [
    ...PLANS.map((p) => ({ value: `plan:${p.puzzleId}`, label: `${p.title} (${p.kind})` })),
    ...unplanned.map((c) => ({ value: `card:${c.id}`, label: `${c.name} (no plan: fallback demo)` })),
  ];
  const out = h('div', {});
  const select = h('select', { id: 'lab-select', 'aria-label': 'Puzzle or recipe to inspect', onchange: () => show(select.value) },
    options.map((o) => h('option', { value: o.value }, o.label)));

  const idInput = h('input', { type: 'text', id: 'forkue-id', placeholder: 'e.g. banana-pancakes', 'aria-label': 'Forkue recipe id', autocomplete: 'off', spellcheck: 'false' });
  const tryOut = h('div', { 'aria-live': 'polite' });
  const tryForm = h('form', {
    class: 'lab-pick',
    onsubmit: async (e) => {
      e.preventDefault();
      const id = idInput.value.trim().toLowerCase();
      tryOut.replaceChildren(h('p', { class: 'muted' }, `Fetching “${id}” from Forkue…`));
      const r = await getCard(id);
      if (!r.ok) {
        tryOut.replaceChildren(h('p', { class: 'status-bad' }, `Could not get that recipe (${r.kind}): ${r.error} Nothing was generated.`));
        return;
      }
      const plan = PLANS.find((p) => p.recipeId === id) || null;
      const res = generatePuzzle({ card: r.card, plan, origin: r.origin });
      tryOut.replaceChildren(
        h('p', {}, `Got “${r.card.name}” (${r.origin === 'live' ? 'live from Forkue' : `from the local snapshot, ${r.snapshotDate}; live failed: ${r.liveError?.error}`}). `,
          h('a', { href: r.card.url, target: '_blank', rel: 'noopener' }, 'Recipe by Forkue')),
        resultView(h, res));
    },
  }, idInput, h('button', { type: 'submit', class: 'btn' }, 'Fetch and run pipeline'));

  function show(value) {
    const [kind, id] = value.split(':');
    let res;
    if (kind === 'plan') res = runPlan(PLANS.find((p) => p.puzzleId === id));
    else res = generatePuzzle({ card: unplanned.find((c) => c.id === id), plan: null, origin: 'snapshot' });
    const recipeId = kind === 'plan' ? PLANS.find((p) => p.puzzleId === id).recipeId : id;
    const isForkue = kind === 'card' || PLANS.find((p) => p.puzzleId === id).cardSource === 'forkue';
    out.replaceChildren(resultView(h, res), isForkue ? liveCheck(h, recipeId, kind === 'plan' ? cardForPlan(PLANS.find((p) => p.puzzleId === id)).card : unplanned.find((c) => c.id === id)) : null);
  }

  main.replaceChildren(
    h('section', { class: 'panel' },
      h('p', { class: 'eyebrow' }, 'For puzzle makers'),
      h('h1', {}, 'Puzzle lab'),
      h('p', {}, 'Every puzzle is made by a pipeline: recipe card → game words → hand-written step plan → graph → checks → replay → score → review gate. Pick one to see each stage. Players never run this; the game plays only published puzzles.'),
      h('p', { class: 'small muted' }, `Offline data: Forkue snapshot from ${SNAPSHOT_META.fetched}. Limits: depth ≤ ${LIMITS.maxDepth}, ≤ ${LIMITS.maxStartingWords} starting words, publish at quality ≥ ${WEIGHTS.publishThreshold}.`),
      h('div', { class: 'lab-pick' }, h('label', { for: 'lab-select' }, 'Inspect:'), select)),
    out,
    h('section', { class: 'panel' },
      h('h2', {}, 'Try any Forkue recipe'),
      h('p', { class: 'small muted' }, 'Fetches a live card and runs the pipeline. Without a reviewed step plan it stops at "no plan". It never guesses steps, because Forkue does not publish recipe methods.'),
      tryForm, tryOut));
  show(select.value);
}

function mark(h, ok) {
  return h('span', { class: ok ? 'ok-mark' : 'bad-mark' }, ok ? '✓ ' : '✗ ');
}

function resultView(h, res) {
  const statusText = { published: 'Published', proposed: 'Proposed (not published)', rejected: 'Rejected', 'no-plan': 'No plan: not playable (fallback)' }[res.status];
  const p = res.puzzle;
  return h('div', {},
    h('section', { class: 'panel' },
      h('h2', {}, p ? p.title : res.trace[0]?.detail, ' ', h('span', { class: `chip ${res.status === 'published' ? 'status-ok' : 'status-bad'}` }, statusText)),
      p ? sourceView(h, p.source) : null,
      h('h3', {}, 'Pipeline trace'),
      h('ol', { class: 'trace' }, res.trace.map((t) => h('li', {}, mark(h, t.ok), h('strong', {}, t.stage), ': ', t.detail, stageDetail(h, t))))),
    p && res.quality && !res.quality.disqualified ? scoreView(h, p, res) : null,
    p ? h('section', { class: 'panel' },
      h('h3', {}, 'Human review'),
      h('div', { class: 'table-wrap' }, h('table', {}, h('tbody', {},
        Object.entries(p.review).map(([k, v]) => h('tr', {}, h('th', { scope: 'row' }, k), h('td', {}, v === null ? '— (not judged yet)' : String(v))))))),
      h('p', { class: 'small muted' }, 'Cleverness and puns (like the notes\' "empty → MT") are judged by people, not the formula. They are recorded here and do not change the 0–100 score.'),
      h('details', {}, h('summary', {}, 'Puzzle JSON (editable schema)'), h('pre', { class: 'code' }, JSON.stringify(stripScores(p), null, 2)))) : null);
}

const stripScores = ({ quality, difficulty, metrics, ...rest }) => rest;

function sourceView(h, s) {
  if (s.type === 'local-curated') {
    return h('p', { class: 'small' }, 'Source: local curated card (not from Forkue). ', s.attribution, ' ', s.related ? h('a', { href: s.related.url, target: '_blank', rel: 'noopener' }, 'Related Forkue recipe') : null);
  }
  return h('p', { class: 'small' }, 'Source: ', h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.name), ` (Forkue, ${s.origin}). ${s.attribution}. Licence ${s.license}. `, h('em', {}, s.stepsNote));
}

function stageDetail(h, t) {
  if (t.stage === 'normalize' && Array.isArray(t.data)) {
    return h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Card line'), h('th', {}, 'Name'), h('th', {}, 'Game word'), h('th', {}, 'Prep note'))),
      h('tbody', {}, t.data.map((n) => h('tr', {}, h('td', {}, n.line), h('td', {}, n.name),
        h('td', {}, n.lexId ? n.label : h('span', { class: 'status-bad' }, 'unmapped')),
        h('td', {}, n.prep, n.suggestsKnife ? ' (suggests knife)' : ''))))));
  }
  if (t.stage === 'account' && Array.isArray(t.data)) {
    return h('ul', { class: 'small' }, t.data.map((a) => h('li', {}, `${a.ingredient} → ${a.fate}`)));
  }
  if (t.stage === 'graph' && t.data) {
    return h('pre', { class: 'code' }, `start: ${t.data.start.join(', ')}\n${t.data.edges.join('\n')}`);
  }
  if (t.stage === 'validate' && t.data?.warnings?.length) {
    return h('ul', { class: 'small' }, t.data.warnings.map((w) => h('li', {}, `Warning: ${w.message}`)));
  }
  return null;
}

function scoreView(h, p, res) {
  const q = res.quality;
  const d = res.difficulty;
  const m = p.metrics;
  return h('section', { class: 'panel' },
    h('h3', {}, `Puzzle quality: ${q.total}/100 (${q.band})`),
    h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Part (0–20)'), h('th', {}, 'Measured'), h('th', {}, 'Formula'), h('th', {}, 'Points'))),
      h('tbody', {}, Object.entries(q.components).map(([name, c]) => h('tr', {},
        h('td', {}, name),
        h('td', { class: 'mono' }, name === 'familiarity' ? c.inputs.words.map((w) => `${p.items[w.id].label}: ${w.tier}`).join(', ') : JSON.stringify(c.inputs)),
        h('td', { class: 'mono' }, c.formula),
        h('td', { class: 'mono' }, String(c.points))))))),
    h('p', { class: 'small' }, `Total = round(sum) = ${q.total}. Bands: 0–39 low, 40–69 medium, 70–100 high. Invalid puzzles are disqualified (no score).`),
    h('h3', {}, `Difficulty: ${d.value}/10 (${d.label})`),
    h('p', { class: 'mono small' }, d.formula, ` → round, clamp 1–10 = ${d.value}. 1–4 Easy, 5–7 Medium, 8–10 Hard.`),
    h('p', { class: 'small muted' }, `Measured: depth ${m.depth}, ${m.steps} steps, ${m.startingWords} starting words, ${m.unusedLeaves} unrelated, branching ${m.branching}, tools ${JSON.stringify(m.toolCounts)}.`));
}

function liveCheck(h, recipeId, snapCard) {
  const out = h('p', { 'aria-live': 'polite' });
  const btn = h('button', {
    type: 'button', class: 'btn',
    onclick: async () => {
      btn.disabled = true;
      out.replaceChildren('Checking Forkue…');
      const r = await fetchCard(recipeId);
      btn.disabled = false;
      if (!r.ok) {
        out.replaceChildren(h('span', { class: 'status-bad' }, `Live check failed (${r.kind}): ${r.error} `), 'The puzzle keeps using the reviewed local snapshot.');
        return;
      }
      const same = JSON.stringify(r.card.ingredients) === JSON.stringify(snapCard.ingredients);
      out.replaceChildren(same
        ? h('span', { class: 'status-ok' }, `Live card matches the snapshot (${r.card.ingredients.length} ingredients). `)
        : h('span', { class: 'status-bad' }, 'Live card differs from the snapshot. Refresh the snapshot (npm run snapshot) and re-review the plan before publishing. '),
      h('a', { href: r.card.url, target: '_blank', rel: 'noopener' }, 'Recipe by Forkue'));
    },
  }, 'Check live card on Forkue');
  return h('section', { class: 'panel' }, h('h3', {}, 'Live data check'), h('p', { class: 'small muted' }, 'Fetches the current card and compares its ingredients to the snapshot this puzzle was built from.'), btn, out);
}
