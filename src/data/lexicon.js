// The word list: every base ingredient word the game knows.
// category    -> drives the bar colour (see src/visuals.js)
// form        -> solid | liquid | paste | powder (used by tool rules)
// familiarity -> common | moderate | rare  (used by the quality score)
// properNoun  -> true would flag "requires outside knowledge" (none today)
// aliases     -> raw names seen in recipe data that should map to this word
//
// PROVISIONAL: familiarity tiers are hand-assigned judgements, not measured
// word-frequency data. Swap in a frequency list later if needed.

export const LEXICON = [
  { id: 'bread', label: 'Bread', category: 'grain', form: 'solid', familiarity: 'common', aliases: ['sourdough bread', 'white bread', 'sandwich bread', 'loaf'] },
  { id: 'baguette', label: 'Baguette', category: 'grain', form: 'solid', familiarity: 'common', aliases: ['french bread'] },
  { id: 'rolled-oats', label: 'Rolled oats', category: 'grain', form: 'solid', familiarity: 'common', aliases: ['oats', 'old-fashioned oats'] },
  { id: 'cheese', label: 'Cheese', category: 'cheese', form: 'solid', familiarity: 'common', aliases: [] },
  { id: 'cheddar', label: 'Cheddar', category: 'cheese', form: 'solid', familiarity: 'common', aliases: ['cheddar cheese', 'sharp cheddar'] },
  { id: 'mozzarella', label: 'Mozzarella', category: 'cheese', form: 'solid', familiarity: 'common', aliases: ['mozzarella cheese'] },
  { id: 'butter', label: 'Butter', category: 'fat', form: 'paste', familiarity: 'common', aliases: ['unsalted butter', 'salted butter'] },
  { id: 'olive-oil', label: 'Olive oil', category: 'fat', form: 'liquid', familiarity: 'common', aliases: ['extra virgin olive oil', 'oil'] },
  { id: 'greek-yogurt', label: 'Greek yogurt', category: 'dairy', form: 'paste', familiarity: 'common', aliases: ['plain greek yogurt', 'yogurt'] },
  { id: 'milk', label: 'Milk', category: 'dairy', form: 'liquid', familiarity: 'common', aliases: ['whole milk'] },
  { id: 'garlic', label: 'Garlic', category: 'aromatic', form: 'solid', familiarity: 'common', aliases: ['garlic clove', 'cloves garlic'] },
  { id: 'onion', label: 'Onion', category: 'aromatic', form: 'solid', familiarity: 'common', aliases: ['white onion', 'yellow onion'] },
  { id: 'parsley', label: 'Parsley', category: 'herb', form: 'solid', familiarity: 'common', aliases: ['fresh parsley'] },
  { id: 'cilantro', label: 'Cilantro', category: 'herb', form: 'solid', familiarity: 'moderate', aliases: ['coriander leaves'] },
  { id: 'rosemary', label: 'Rosemary', category: 'herb', form: 'solid', familiarity: 'moderate', aliases: ['fresh rosemary'] },
  { id: 'potato', label: 'Potatoes', category: 'vegetable', form: 'solid', familiarity: 'common', aliases: ['potatoes', 'yukon gold potatoes', 'russet potatoes'] },
  { id: 'avocado', label: 'Avocados', category: 'vegetable', form: 'solid', familiarity: 'common', aliases: ['avocados'] },
  { id: 'jalapeno', label: 'Jalapeño', category: 'vegetable', form: 'solid', familiarity: 'moderate', aliases: ['jalapeño', 'jalapeno pepper'] },
  { id: 'strawberries', label: 'Strawberries', category: 'fruit', form: 'solid', familiarity: 'common', aliases: ['strawberry', 'frozen strawberries'] },
  { id: 'banana', label: 'Bananas', category: 'fruit', form: 'solid', familiarity: 'common', aliases: ['bananas'] },
  { id: 'lime-juice', label: 'Lime juice', category: 'citrus', form: 'liquid', familiarity: 'common', aliases: [] },
  { id: 'lemon-juice', label: 'Lemon juice', category: 'citrus', form: 'liquid', familiarity: 'common', aliases: [] },
  { id: 'chickpeas', label: 'Chickpeas', category: 'legume', form: 'solid', familiarity: 'common', aliases: ['garbanzo beans', 'canned chickpeas'] },
  { id: 'tahini', label: 'Tahini', category: 'seed', form: 'paste', familiarity: 'moderate', aliases: ['sesame paste'] },
  { id: 'pumpkin-seeds', label: 'Pumpkin seeds', category: 'seed', form: 'solid', familiarity: 'moderate', aliases: ['pepitas'] },
  { id: 'salt', label: 'Salt', category: 'seasoning', form: 'powder', familiarity: 'common', aliases: ['kosher salt', 'sea salt'] },
  { id: 'black-pepper', label: 'Black pepper', category: 'seasoning', form: 'powder', familiarity: 'common', aliases: ['pepper', 'ground black pepper'] },
  { id: 'garlic-powder', label: 'Garlic powder', category: 'seasoning', form: 'powder', familiarity: 'common', aliases: [] },
];

const byId = new Map(LEXICON.map((w) => [w.id, w]));
const byName = new Map();
for (const w of LEXICON) {
  byName.set(w.id.replace(/-/g, ' '), w);
  byName.set(w.label.toLowerCase(), w);
  for (const a of w.aliases) byName.set(a.toLowerCase(), w);
}

export function lexiconById(id) {
  return byId.get(id) || null;
}

/** Look up a cleaned, lower-case ingredient name. Returns null if unknown. */
export function lexiconByName(name) {
  return byName.get(String(name).toLowerCase().trim()) || null;
}

export const FAMILIARITY_VALUE = { common: 1.0, moderate: 0.6, rare: 0.2, unknown: 0.3 };
