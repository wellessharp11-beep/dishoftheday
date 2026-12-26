// The Forkue recipe cookbook: every recipe in Forkue's open dataset, saved offline.
// Source: https://forkue.com/open/v1/forkue-recipe-cards.json (one download, CC BY 4.0;
// see https://forkue.com/developers/recipe-dataset/). Each recipe shown must link to
// its Forkue page (the url field), with "Recipe by Forkue". Methods stay on Forkue:
// the dataset has no steps, and this file never invents any.
// Pure functions only: scripts/snapshot-cookbook.mjs writes the file, the UI reads it.

export const DATASET_URL = 'https://forkue.com/open/v1/forkue-recipe-cards.json';
export const COOKBOOK_FILE = 'assets/data/forkue-cookbook.json';
const RECIPE_URL = /^https:\/\/forkue\.com\/recipe\/[a-z0-9-]+\/$/;
const ID = /^[a-z0-9-]{1,120}$/;
const text = (v, max = 200) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

/** Why a recipe entry (full card or slim entry) can't be listed, or [] if it can. */
export function recipeProblems(r) {
  if (!r || typeof r !== 'object') return ['not an object'];
  const p = [];
  if (!ID.test(String(r.id))) p.push('bad id');
  if (!text(r.name)) p.push('missing name');
  if (!RECIPE_URL.test(String(r.url)) || (ID.test(String(r.id)) && !String(r.url).endsWith(`/${r.id}/`))) p.push('url is not this recipe\'s Forkue page');
  if (!Array.isArray(r.ingredients) || r.ingredients.length === 0 || !r.ingredients.every((i) => text(i, 300))) p.push('ingredients must be a non-empty list of text');
  return p;
}

/** Keep only what the cookbook shows. */
export function slimRecipe(card) {
  const total = card.minutes?.total ?? card.total;
  return {
    id: card.id, name: card.name.trim(), url: card.url,
    cuisine: text(card.cuisine, 80) ? card.cuisine : null,
    course: text(card.course, 80) ? card.course : null,
    total: Number.isFinite(total) && total > 0 ? total : null,
    servings: Number.isFinite(card.servings) && card.servings > 0 ? card.servings : null,
    ingredients: card.ingredients.map((i) => i.trim()),
  };
}

/** Turn Forkue's dataset into the cookbook file. Bad entries are skipped and counted, never repaired. */
export function buildCookbook(raw, { fetched }) {
  if (!raw || !Array.isArray(raw.recipes)) throw new Error('Dataset has no "recipes" list.');
  if (raw.license !== 'CC-BY-4.0') throw new Error(`Unexpected dataset licence "${raw.license}"; check Forkue's terms before using it.`);
  const seen = new Set();
  const recipes = [];
  const skipped = [];
  for (const card of raw.recipes) {
    const problems = recipeProblems(card);
    if (!problems.length && seen.has(card.id)) problems.push('duplicate id');
    if (problems.length) { skipped.push({ id: card?.id ?? null, problems }); continue; }
    seen.add(card.id);
    recipes.push(slimRecipe(card));
  }
  recipes.sort((a, b) => a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id));
  return {
    cookbook: {
      meta: {
        source: DATASET_URL, docs: 'https://forkue.com/developers/recipe-dataset/', site: 'https://forkue.com/',
        license: raw.license, licenseUrl: raw.licenseUrl || 'https://creativecommons.org/licenses/by/4.0/',
        attribution: 'Recipe by Forkue. Each recipe links to its page on forkue.com.',
        built: raw.built ?? null, fetched, declaredCount: raw.count ?? null, count: recipes.length,
      },
      recipes,
    },
    skipped,
  };
}

/** Check a cookbook file loaded in the browser; returns the usable recipes or throws. */
export function readCookbook(json) {
  if (!json || !json.meta || !Array.isArray(json.recipes)) throw new Error('The saved Forkue cookbook is not in the expected format.');
  const recipes = json.recipes.filter((r) => recipeProblems(r).length === 0);
  return { meta: json.meta, recipes };
}

export const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Search by name, cuisine, course or ingredient. Every word typed must match somewhere. */
export function searchCookbook(recipes, { query = '', cuisine = '' } = {}) {
  const words = fold(query).split(/[^a-z0-9]+/).filter(Boolean);
  const wantCuisine = fold(cuisine);
  return recipes.filter((r) => {
    if (wantCuisine && fold(r.cuisine) !== wantCuisine) return false;
    if (!words.length) return true;
    const hay = r._hay ?? fold([r.name, r.cuisine, r.course, ...r.ingredients].join(' '));
    return words.every((w) => hay.includes(w));
  });
}

/** Precompute search text once (not saved to disk). */
export const indexForSearch = (recipes) => recipes.map((r) => ({ ...r, _hay: fold([r.name, r.cuisine, r.course, ...r.ingredients].join(' ')) }));

/** Cuisines with recipe counts, most recipes first. */
export function cuisineCounts(recipes) {
  const counts = new Map();
  for (const r of recipes) if (r.cuisine) counts.set(r.cuisine, (counts.get(r.cuisine) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
