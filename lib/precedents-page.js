// Starts the Precedents page's search (lib/precedents-search.js) with the box and results the page carries, and a few examples to rotate through.
(function () {
  if (window.PrecedentsSearch) window.PrecedentsSearch.mount({
    input: '#prec-search', results: '#prec-results', filter: '#prec-filter', outline: '.rules-page', sets: [{ key: 'd', url: 'precedents-data/deschler.json?v=20261205h' }, { key: 'h', url: 'precedents-data/hinds.json?v=20261206a' }, { key: 'c', url: 'precedents-data/cannon.json?v=20261206a' }, { key: 'p', url: 'precedents-data/p2017.json?v=20261205k' }],
    examples: ['words taken down', 'motion to recommit with instructions', 'point of order against legislation in an appropriation bill', 'previous question', 'germane amendment', 'unanimous consent request'],
  });
})();
