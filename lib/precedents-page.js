// Starts the Precedents page's search (lib/precedents-search.js) with the box and results the page carries, and a few examples to rotate through.
(function () {
  if (window.PrecedentsSearch) window.PrecedentsSearch.mount({
    input: '#prec-search', results: '#prec-results', data: 'precedents-data/deschler.json?v=20261205e',
    examples: ['words taken down', 'motion to recommit with instructions', 'point of order against legislation in an appropriation bill', 'previous question', 'germane amendment', 'unanimous consent request'],
  });
})();
