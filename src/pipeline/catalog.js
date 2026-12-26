// Pairs each plan with its recipe card (offline: local cards + Forkue snapshot)
// and runs the pipeline. Used by the build script, the Puzzle Lab and the tests.
import { PLANS } from './plans.js';
import { LOCAL_CARDS } from '../data/local-cards.js';
import { SNAPSHOT_CARDS } from '../data/forkue-snapshot.js';
import { generatePuzzle } from './generate.js';

export function cardForPlan(plan) {
  if (plan.cardSource === 'local') return { card: LOCAL_CARDS.find((c) => c.id === plan.recipeId) || null, origin: 'local' };
  return { card: SNAPSHOT_CARDS.find((c) => c.id === plan.recipeId) || null, origin: 'snapshot' };
}

export function runPlan(plan, cardOverride) {
  const { card, origin } = cardOverride || cardForPlan(plan);
  return generatePuzzle({ card, plan, origin });
}

export const runAllPlans = () => PLANS.map((plan) => ({ plan, result: runPlan(plan) }));

/** Snapshot cards that have no plan: shown in the Lab as the "can't map" fallback. */
export const unplannedCards = () => SNAPSHOT_CARDS.filter((c) => !PLANS.some((p) => p.recipeId === c.id));
