// Starts the Precedents page's search (lib/precedents-search.js) with the box and results the page carries, and a few examples to rotate through.
(function () {
  if (window.PrecedentsSearch) window.PrecedentsSearch.mount({
    input: '#prec-search', results: '#prec-results', filter: '#prec-filter', outline: '.rules-page', sets: [{ key: 'd', url: 'precedents-data/deschler.json?v=20261206c' }, { key: 'd', url: 'precedents-data/d18.json?v=20261206a' }, { key: 'h', url: 'precedents-data/hinds.json?v=20261206b' }, { key: 'c', url: 'precedents-data/cannon.json?v=20261206b' }, { key: 'p', url: 'precedents-data/p2017.json?v=20261206c' }],
    examples: ['words taken down', 'motion to recommit with instructions', 'point of order against legislation in an appropriation bill', 'previous question', 'germane amendment', 'unanimous consent request'],
  });
})();
