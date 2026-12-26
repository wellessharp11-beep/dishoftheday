// Recipe cards written locally for this prototype (NOT from Forkue).
// The tutorial uses the simplest possible grilled cheese so a new player can
// learn the rules. It is a game abstraction, not a claim about the one true recipe.
export const LOCAL_CARDS = [
  {
    id: 'grilled-cheese-basic',
    name: 'Grilled Cheese (tutorial)',
    url: null,
    ingredients: ['bread', 'cheese'],
    measures: [{ n: 'bread' }, { n: 'cheese' }],
    license: 'Local prototype content',
    attribution: 'Written for the Splice Quiz prototype as a teaching example.',
    related: {
      note: 'For a real, fuller recipe see Forkue\'s Garlic Bread Grilled Cheese.',
      url: 'https://forkue.com/recipe/garlic-bread-grilled-cheese/',
    },
  },
];
