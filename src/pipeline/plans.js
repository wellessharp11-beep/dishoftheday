// Step plans: the human-written part of the pipeline.
//
// Why hand-written? Forkue's open cards list ingredients but NOT the method
// (steps). So a person writes a short plan: which tool turns which items into
// what. The pipeline then checks it against the real card and the tool rules,
// builds the graph, replays the solution, and scores it.
//
// Each step: { id, tool, inputs: [ids], output: { id, label, form? }, why }
//   - inputs are lexicon ids (base ingredients from the card) or earlier outputs.
//   - `why` is the one sentence the player sees after the step succeeds.
// `omit` must list every card ingredient the puzzle leaves out, with a reason:
// nothing is dropped silently.
// `review.status`: draft | approved-provisional | approved. Only approved
// (or approved-provisional) plans can be published.

const PROVISIONAL_REVIEW = {
  status: 'approved-provisional',
  reviewer: 'Claude Code (prototype author)',
  humanReviewed: false,
  date: '2026-12-21',
  cleverness: null, // 0-5, human judgement only
  pun: null, // wordplay note, human judgement only
  notes: 'Checked by the pipeline. Needs a human to confirm it reads well and the steps feel fair.',
};

export const PLANS = [
  {
    puzzleId: 'grilled-cheese-tutorial',
    kind: 'tutorial',
    recipeId: 'grilled-cheese-basic',
    cardSource: 'local',
    title: 'Grilled Cheese',
    target: 'grilled-cheese',
    omit: [],
    decoys: [],
    steps: [
      { id: 't1', tool: 'knife', inputs: ['bread'], output: { id: 'bread-slices', label: 'Bread slices' }, why: 'The knife cuts the loaf into slices.' },
      { id: 't2', tool: 'knife', inputs: ['cheese'], output: { id: 'cheese-slices', label: 'Cheese slices' }, why: 'The knife cuts the block of cheese into thin slices.' },
      { id: 't3', tool: 'assemble', inputs: ['bread-slices', 'cheese-slices'], output: { id: 'uncooked-sandwich', label: 'Uncooked cheese sandwich' }, why: 'Cheese goes between two slices of bread. Nothing is cooked yet.' },
      { id: 't4', tool: 'stovetop', inputs: ['uncooked-sandwich'], output: { id: 'grilled-cheese', label: 'Grilled cheese' }, minutes: { min: 5, max: 8 }, why: 'The hot pan toasts the bread and melts the cheese, about 3 or 4 minutes a side.' },
    ],
    review: { ...PROVISIONAL_REVIEW, notes: 'Tutorial. Butter is left out on purpose to keep the first puzzle to four steps.' },
  },
  {
    // Example only: an earlier draft of the tutorial, kept to show how the
    // score reacts to changes. Never published (status: draft).
    puzzleId: 'grilled-cheese-draft',
    kind: 'example',
    recipeId: 'grilled-cheese-basic',
    cardSource: 'local',
    title: 'Cheese Sandwich (draft)',
    target: 'cheese-sandwich',
    omit: [],
    decoys: ['banana', 'chickpeas', 'rolled-oats'],
    steps: [
      { id: 't1', tool: 'knife', inputs: ['bread'], output: { id: 'bread-slices', label: 'Bread slices' }, why: 'The knife cuts the loaf into slices.' },
      { id: 't2', tool: 'assemble', inputs: ['bread-slices', 'cheese'], output: { id: 'cheese-sandwich', label: 'Cheese sandwich' }, why: 'Cheese goes between the slices.' },
    ],
    review: { ...PROVISIONAL_REVIEW, status: 'draft', notes: 'Draft kept as a scoring example: too shallow, three unrelated words.' },
  },
  {
    puzzleId: 'garlic-bread-grilled-cheese',
    kind: 'daily',
    recipeId: 'garlic-bread-grilled-cheese',
    cardSource: 'forkue',
    title: 'Garlic Bread Grilled Cheese',
    target: 'garlic-grilled-cheese',
    omit: [],
    decoys: [],
    steps: [
      { id: 't1', tool: 'knife', inputs: ['garlic'], output: { id: 'grated-garlic', label: 'Grated garlic' }, why: 'The knife works the garlic very finely (the recipe grates it).' },
      { id: 't2', tool: 'knife', inputs: ['parsley'], output: { id: 'chopped-parsley', label: 'Chopped parsley' }, why: 'The knife chops the parsley leaves.' },
      { id: 't3', tool: 'whisk', inputs: ['butter', 'grated-garlic', 'chopped-parsley'], output: { id: 'garlic-butter', label: 'Garlic butter', form: 'paste' }, why: 'Soft butter is stirred together with garlic and parsley.' },
      { id: 't4', tool: 'knife', inputs: ['bread'], output: { id: 'bread-slices', label: 'Bread slices' }, why: 'The knife cuts the sourdough into slices.' },
      { id: 't5', tool: 'knife', inputs: ['cheddar'], output: { id: 'grated-cheddar', label: 'Grated cheddar' }, why: 'The cheddar is cut into fine shreds (the recipe grates it).' },
      { id: 't6', tool: 'knife', inputs: ['mozzarella'], output: { id: 'grated-mozzarella', label: 'Grated mozzarella' }, why: 'The mozzarella is cut into fine shreds.' },
      { id: 't7', tool: 'assemble', inputs: ['bread-slices', 'garlic-butter'], output: { id: 'garlic-bread-slices', label: 'Garlic-buttered bread slices' }, why: 'Garlic butter is spread on the outside of each slice.' },
      { id: 't8', tool: 'assemble', inputs: ['garlic-bread-slices', 'grated-cheddar', 'grated-mozzarella'], output: { id: 'garlic-sandwich', label: 'Uncooked garlic cheese sandwich' }, why: 'Both cheeses go between the buttered slices.' },
      { id: 't9', tool: 'stovetop', inputs: ['garlic-sandwich'], output: { id: 'garlic-grilled-cheese', label: 'Garlic bread grilled cheese' }, minutes: { min: 8, max: 10 }, why: 'The pan crisps the garlic butter and melts both cheeses.' },
    ],
    review: PROVISIONAL_REVIEW,
  },
  {
    puzzleId: 'guacamole',
    kind: 'daily',
    recipeId: 'guacamole',
    cardSource: 'forkue',
    title: 'Guacamole',
    target: 'guacamole',
    omit: [],
    decoys: [],
    steps: [
      { id: 't1', tool: 'knife', inputs: ['avocado'], output: { id: 'avocado-halves', label: 'Avocado halves' }, why: 'The knife halves the avocados so the soft flesh can be scooped out.' },
      { id: 't2', tool: 'blender', inputs: ['avocado-halves', 'lime-juice', 'salt'], output: { id: 'mashed-avocado', label: 'Mashed avocado', form: 'paste' }, why: 'A quick pulse mashes the avocado with lime and salt. (Real recipes often mash by hand; the game uses the blender.)' },
      { id: 't3', tool: 'knife', inputs: ['onion'], output: { id: 'chopped-onion', label: 'Chopped onion' }, why: 'The knife chops the onion finely.' },
      { id: 't4', tool: 'knife', inputs: ['jalapeno'], output: { id: 'minced-jalapeno', label: 'Minced jalapeño' }, why: 'The knife seeds and minces the jalapeño.' },
      { id: 't5', tool: 'knife', inputs: ['cilantro'], output: { id: 'chopped-cilantro', label: 'Chopped cilantro' }, why: 'The knife chops the cilantro leaves.' },
      { id: 't6', tool: 'whisk', inputs: ['mashed-avocado', 'chopped-onion', 'minced-jalapeno', 'chopped-cilantro'], output: { id: 'guacamole', label: 'Guacamole', form: 'paste' }, why: 'Everything is folded together into guacamole.' },
    ],
    review: PROVISIONAL_REVIEW,
  },
  {
    puzzleId: 'hummus',
    kind: 'daily',
    recipeId: 'hummus',
    cardSource: 'forkue',
    title: 'Hummus',
    target: 'hummus',
    omit: [],
    decoys: [],
    steps: [
      { id: 't1', tool: 'knife', inputs: ['garlic'], output: { id: 'chopped-garlic', label: 'Chopped garlic' }, why: 'The knife peels and roughly chops the clove so it blends smoothly.' },
      { id: 't2', tool: 'blender', inputs: ['chickpeas', 'tahini', 'chopped-garlic', 'greek-yogurt', 'lemon-juice', 'salt'], output: { id: 'hummus', label: 'Hummus', form: 'paste' }, why: 'The blender purées everything into a smooth dip.' },
    ],
    review: PROVISIONAL_REVIEW,
  },
  {
    puzzleId: 'roasted-potatoes',
    kind: 'daily',
    recipeId: 'roasted-potatoes',
    cardSource: 'forkue',
    title: 'Roasted Potatoes',
    target: 'roasted-potatoes',
    omit: [],
    decoys: [],
    steps: [
      { id: 't1', tool: 'knife', inputs: ['potato'], output: { id: 'potato-chunks', label: 'Potato chunks' }, why: 'The knife cuts the potatoes into 1-inch chunks.' },
      { id: 't2', tool: 'knife', inputs: ['rosemary'], output: { id: 'chopped-rosemary', label: 'Chopped rosemary' }, why: 'The knife chops the rosemary finely.' },
      { id: 't3', tool: 'whisk', inputs: ['potato-chunks', 'olive-oil', 'chopped-rosemary', 'garlic-powder', 'salt', 'black-pepper'], output: { id: 'seasoned-potatoes', label: 'Seasoned potato chunks' }, why: 'The chunks are tossed with oil, rosemary and seasoning.' },
      { id: 't4', tool: 'oven', inputs: ['seasoned-potatoes'], output: { id: 'roasted-potatoes', label: 'Roasted potatoes' }, bake: { tempF: 425, min: 40, max: 45 }, why: 'The oven roasts the chunks until golden and crisp. Turn them once, after 25 minutes.' },
    ],
    review: PROVISIONAL_REVIEW,
  },
  {
    puzzleId: 'smoothie-bowl',
    kind: 'daily',
    recipeId: 'strawberry-banana-smoothie-bowl',
    cardSource: 'forkue',
    title: 'Strawberry Banana Smoothie Bowl',
    target: 'smoothie-bowl',
    omit: [],
    decoys: [],
    steps: [
      { id: 't1', tool: 'knife', inputs: ['banana'], output: { id: 'banana-slices', label: 'Banana slices' }, why: 'The knife slices the bananas.' },
      { id: 't4', tool: 'freezer', inputs: ['banana-slices'], output: { id: 'frozen-banana', label: 'Frozen banana slices' }, why: 'Frozen fruit is what makes the bowl thick and cold.' },
      { id: 't2', tool: 'blender', inputs: ['strawberries', 'frozen-banana', 'greek-yogurt', 'milk'], output: { id: 'smoothie', label: 'Strawberry-banana smoothie', form: 'liquid' }, why: 'The blender turns the fruit, yogurt and milk into a thick smoothie.' },
      { id: 't3', tool: 'assemble', inputs: ['smoothie', 'pumpkin-seeds', 'rolled-oats'], output: { id: 'smoothie-bowl', label: 'Smoothie bowl', form: 'paste' }, why: 'The smoothie goes in a bowl, topped with seeds and oats.' },
    ],
    review: PROVISIONAL_REVIEW,
  },
  {
    puzzleId: 'garlic-bread',
    kind: 'daily',
    recipeId: 'garlic-bread',
    cardSource: 'forkue',
    title: 'Garlic Bread',
    target: 'garlic-bread',
    omit: [],
    decoys: [],
    steps: [
      { id: 't1', tool: 'knife', inputs: ['garlic'], output: { id: 'grated-garlic', label: 'Grated garlic' }, why: 'The knife works the garlic very finely (the recipe grates it).' },
      { id: 't2', tool: 'knife', inputs: ['parsley'], output: { id: 'chopped-parsley', label: 'Chopped parsley' }, why: 'The knife chops the parsley.' },
      { id: 't3', tool: 'whisk', inputs: ['butter', 'grated-garlic', 'chopped-parsley', 'salt'], output: { id: 'garlic-butter', label: 'Garlic butter', form: 'paste' }, why: 'Soft butter is mixed with garlic, parsley and salt.' },
      { id: 't4', tool: 'knife', inputs: ['baguette'], output: { id: 'split-baguette', label: 'Split baguette' }, why: 'The knife splits the loaf lengthwise.' },
      { id: 't5', tool: 'assemble', inputs: ['split-baguette', 'garlic-butter'], output: { id: 'buttered-baguette', label: 'Garlic-buttered baguette' }, why: 'Garlic butter is spread over the cut sides.' },
      { id: 't6', tool: 'oven', inputs: ['buttered-baguette'], output: { id: 'garlic-bread', label: 'Garlic bread' }, bake: { tempF: 400, min: 15, max: 17 }, why: 'The oven bakes it until the edges are golden: 10 minutes in foil, then open for the rest.' },
    ],
    review: PROVISIONAL_REVIEW,
  },
  // creamy-tomato-soup is in the snapshot on purpose WITHOUT a plan: it shows
  // the "can't be safely mapped" fallback (15 ingredients, several unknown words).
];
