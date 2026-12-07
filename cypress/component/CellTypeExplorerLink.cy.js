import { h } from 'vue';
import { MapContent } from '../../src/components/index.js';
import { getCellTypeExplorerQuery } from '../../src/services/cellTypeExplorerLink.js';

/**
 * Opening the Cell Type Explorer from a link (the page URL), as the app does: App.vue reads
 * the link with getCellTypeExplorerQuery and calls MapContent's openCellTypeExplorer when the
 * viewer is ready. The checks wait for the map to load, because loading it used to close the
 * sidebar, switch its tab and filter the cards by the map's species.
 *
 * The cards come from a NervoSensus data fixture (13 cards; npokb:1063 is on page 2), so the
 * tests do not depend on the SCKAN API.
 */
const CELL_CARDS_JSON_API = 'https://mock-test/cellCardsData.json';

// "#/?celltype=npokb:916" -> the options App.vue passes to openCellTypeExplorer
const getLinkOptions = (link) => {
  const search = link.split('?')[1] || '';
  return getCellTypeExplorerQuery(Object.fromEntries(new URLSearchParams(search)));
};

const mountWithLink = (link) => {
  cy.get('@stub').then((stub) => {
    cy.intercept('/sparc-api/dataset_info/using_multiple_dois/*', {
      statusCode: 200,
      body: stub.noResponse,
    });
    cy.intercept('/sparc-api/get-organ-curies', {
      statusCode: 200,
      body: stub.curiesResponse,
    });
    cy.intercept('/sparc-api/get_featured_datasets_identifiers', {
      statusCode: 200,
      body: stub.featuredDatasetResponse,
    });
  });
  cy.intercept(CELL_CARDS_JSON_API, { fixture: 'cellCardsData.json' });

  const linkOptions = getLinkOptions(link);
  cy.env(['ALGOLIA_KEY', 'ALGOLIA_ID']).then(({ ALGOLIA_KEY, ALGOLIA_ID }) => {
    // MapContent, opened on the link when it is ready (as App.vue does).
    const MapContentWithLink = {
      render() {
        return h(MapContent, {
          ref: 'map',
          options: {
            sparcApi: 'https://mock-test/sparc-api/',
            flatmapAPI: 'https://mapcore-demo.org/current/flatmap/v3/',
            algoliaKey: ALGOLIA_KEY,
            algoliaId: ALGOLIA_ID,
            cellCardsJsonApi: CELL_CARDS_JSON_API,
            cellCardsDataSource: 'json',
          },
          onIsReady: () => {
            if (linkOptions) this.$refs.map.openCellTypeExplorer(linkOptions);
          },
        });
      },
    };
    cy.mount(MapContentWithLink, {
      global: {
        stubs: {
          transition: false, // Disable transition to avoid el-tag issue - PR #432 for more details
        },
      },
    });
  });

  cy.get('.mapcontent')
    .invoke('attr', 'style', 'height: 880px')
    .should('have.attr', 'style', 'height: 880px');
};

const waitForMap = () => {
  cy.get('.maplibregl-canvas-container > .maplibregl-canvas', { timeout: 30000 }).should(
    'be.visible',
  );
  cy.get('#maplibre-minimap .maplibregl-canvas-container > .maplibregl-canvas', {
    timeout: 60000,
  }).should('be.visible');
  // The map's species reach the Cell Type Explorer shortly after the map loads, and there is
  // nothing to wait for: the checks are about what the explorer still shows after that.
  // eslint-disable-next-line cypress/no-unnecessary-waiting
  cy.wait(3000);
};

const shouldShowCellTypeExplorer = () => {
  cy.get('.viewing-mode-selector').should('contain', 'Cell Type');
  cy.get('.el-drawer.rtl.my-drawer').should('be.visible');
  cy.get('.tabs-container .active-tab').should('contain', 'Cell Type Explorer');
};

const shouldOpenCard = (id, title) => {
  shouldShowCellTypeExplorer();
  cy.get('.card.active', { timeout: 20000 })
    .should('be.visible')
    .and('contain', id)
    .and('contain', title);
};

describe('Cell Type Explorer links', () => {
  beforeEach(() => {
    cy.fixture('stubResponse.json').as('stub');
  });

  it('reads the link parameters', () => {
    expect(getLinkOptions('#/')).to.equal(null);
    expect(getLinkOptions('#/?type=ac')).to.equal(null);
    expect(getLinkOptions('#/?celltype=npokb:916')).to.deep.equal({
      cellTypeId: 'npokb:916',
      query: '',
      filters: [],
    });
    expect(
      getLinkOptions(
        '#/?celltype_search=pvalb&celltype_species=mouse,human&celltype_soma=dorsal%20root%20ganglion&celltype_gene=pvalb',
      ),
    ).to.deep.equal({
      cellTypeId: '',
      query: 'pvalb',
      filters: [
        { facet: 'mouse', term: 'Species' },
        { facet: 'human', term: 'Species' },
        { facet: 'dorsal root ganglion', term: 'Soma location' },
        { facet: 'pvalb', term: 'Gene' },
      ],
    });
  });

  it('#/ (no parameters): Exploration mode, sidebar closed', () => {
    mountWithLink('#/');
    waitForMap();
    cy.get('.viewing-mode-selector').should('contain', 'Exploration');
    cy.get('.el-drawer.rtl.my-drawer').should('not.be.visible');
  });

  it('?celltype=npokb:916 (mouse, on the human map): card open', () => {
    mountWithLink('#/?celltype=npokb:916');
    waitForMap();
    shouldOpenCard('npokb:916', 'DRG Pvalb mouse neuron');
  });

  it('?celltype=npokb:1063 (not on the first page): card open', () => {
    mountWithLink('#/?celltype=npokb:1063');
    waitForMap();
    shouldOpenCard('npokb:1063', 'DRG CGRP-alpha mouse neuron');
    cy.get('.pagination .is-active').should('contain', '2');
  });

  it('?celltype=npokb:917 (human): card open', () => {
    mountWithLink('#/?celltype=npokb:917');
    waitForMap();
    shouldOpenCard('npokb:917', 'DRG Pvalb human neuron');
  });

  it('?celltype_gene=pvalb&celltype_soma=dorsal root ganglion: filters applied', () => {
    mountWithLink('#/?celltype_gene=pvalb&celltype_soma=dorsal%20root%20ganglion');
    waitForMap();
    shouldShowCellTypeExplorer();
    cy.get('.card.active').should('not.exist');
    cy.get('.card .card-title')
      .should('have.length.at.least', 1)
      .each(($title) => expect($title.text()).to.contain('Pvalb'));
  });

  it('?celltype=npokb:9999 (unknown): explorer open, with a message', () => {
    mountWithLink('#/?celltype=npokb:9999');
    // The message shows for 3 seconds, as soon as the cards are loaded.
    cy.get('.el-message', { timeout: 30000 }).should(
      'contain',
      'Cell type npokb:9999 is not in the cell type explorer.',
    );
    waitForMap();
    shouldShowCellTypeExplorer();
    cy.get('.card.active').should('not.exist');
  });
});
