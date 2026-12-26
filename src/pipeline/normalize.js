// Step 2 of the pipeline: turn a recipe card's ingredient lines into game words.
// "2 lb yukon gold potatoes, scrubbed, cut into 1-inch chunks"
//   -> { name: 'yukon gold potatoes', prep: 'scrubbed, cut into 1-inch chunks', lexId: 'potato' }
// Unknown words are NOT guessed: they come back as status 'unmapped' for review.

import { lexiconByName } from '../data/lexicon.js';

const UNITS = /^(cups?|tbsp|tsp|tablespoons?|teaspoons?|oz|ounces?|lbs?|pounds?|g|kg|ml|l|cans?|cloves?|slices?|pinch|dash|stalks?|bunch|handful|sprigs?|large|small|medium)\b\.?\s*/i;
const QTY = /^[\d\s.,/½¼¾⅓⅔⅛-]+/;
const CUT_WORDS = /\b(chop|chopped|dice|diced|mince|minced|slice|sliced|grate|grated|cut|split|halved|quartered|shredded)\b/i;

/** Clean a raw name and find it in the lexicon, dropping leading words if needed
 *  ("plain greek yogurt" -> "greek yogurt"). */
export function matchName(raw, singular) {
  const name = String(raw).toLowerCase().replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim();
  const tries = [name, singular && singular.toLowerCase()].filter(Boolean);
  const parts = name.split(' ');
  for (let i = 1; i < parts.length; i++) tries.push(parts.slice(i).join(' '));
  for (const t of tries) {
    const lex = lexiconByName(t);
    if (lex) return { lex, matchedOn: t };
  }
  return null;
}

function parseLine(line) {
  const [head, ...rest] = String(line).split(',');
  const name = head.replace(QTY, '').replace(UNITS, '').replace(QTY, '').trim();
  return { n: name, p: rest.join(',').trim() || undefined };
}

export function normalizeCard(card) {
  const rows = (card.measures && card.measures.length === card.ingredients.length)
    ? card.measures
    : card.ingredients.map(parseLine);
  return rows.map((m, i) => {
    const hit = matchName(m.n, m.o);
    return {
      line: card.ingredients[i],
      name: m.n,
      prep: m.p || '',
      lexId: hit ? hit.lex.id : null,
      label: hit ? hit.lex.label : m.n,
      matchedOn: hit ? hit.matchedOn : null,
      status: hit ? 'mapped' : 'unmapped',
      // A hint for the plan author only: the card says this gets cut.
      suggestsKnife: CUT_WORDS.test(m.p || ''),
    };
  });
}
