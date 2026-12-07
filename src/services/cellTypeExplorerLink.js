/**
 * The Cell Type Explorer URL parameters, e.g. from the NervoSensus app:
 * celltype=npokb:916, celltype_search=pvalb, celltype_species=mouse,human,
 * celltype_soma=dorsal root ganglion, celltype_gene=pvalb (lists are comma-separated).
 * See the "Cell Type Explorer URL" section of the MapContent docs.
 * @param {Object} query the URL query, e.g. the router's `$route.query`
 * @returns {Object|null} the options of MapContent's openCellTypeExplorer, or null when there
 *          are none
 */
export function getCellTypeExplorerQuery(query = {}) {
  const text = (value) => String((Array.isArray(value) ? value[0] : value) || '').trim();
  const list = (value) =>
    text(value)
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);

  const cellTypeId = text(query.celltype);
  const search = text(query.celltype_search);
  const filters = [
    ...list(query.celltype_species).map((facet) => ({ facet, term: 'Species' })),
    ...list(query.celltype_soma).map((facet) => ({ facet, term: 'Soma location' })),
    ...list(query.celltype_gene).map((facet) => ({ facet, term: 'Gene' })),
  ];

  if (!cellTypeId && !search && !filters.length) return null;
  return { cellTypeId, query: search, filters };
}
