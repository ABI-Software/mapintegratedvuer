<template>
  <div
    ref="MapApp"
    v-loading="!isReady"
    class="mapcontent"
    element-loading-text="Loading..."
    element-loading-background="rgba(0, 0, 0, 0.3)"
  >
    <map-svg-sprite-color />
    <SplitFlow
      v-if="isReady"
      @onFullscreen="onFullscreen"
      :state="stateToSet"
      :showLongLabel="showLongLabel"
      ref="flow"
      @vue:mounted="flowMounted"
    />
  </div>
</template>

<script>
import { computed } from 'vue';
import Tagging from '../services/tagging.js';
import SplitFlow from './SplitFlow.vue';
import { onEvents } from './EventBus';
import { mapStores } from 'pinia';
import { useSettingsStore } from '../stores/settings';
import { useSplitFlowStore } from '../stores/splitFlow';
import { defaultSpecies, findSpeciesKey } from './scripts/utilities.js';
import { MapSvgSpriteColor } from '@abi-software/svg-sprite';
import { initialState, getBodyScaffoldInfo } from './scripts/utilities.js';
import RetrieveContextCardMixin from '../mixins/RetrieveContextCardMixin.js';

/**
 * Content of the app. More work flows will be added here.
 *
 * ## Screenshots
 *
 * Each viewer pane has a camera button in its header that downloads a screenshot of that pane.
 * The camera button in the top toolbar downloads all visible panes together, including the sidebar if it is open.
 * Screenshots are saved as PNG. Pick the resolution (1x to 4x the device pixel ratio) before downloading; higher resolutions suit printing.
 * On-screen controls such as zoom buttons and settings panels are left out of the image.
 * Very large outputs are reduced automatically to stay within browser canvas limits.
 *
 * Default screenshot settings can be set with `options.screenshot`,
 * and screenshots can be triggered programmatically with the `captureScreenshot` method:
 *
 * ```js
 * // All visible panes
 * this.$refs.map.captureScreenshot({ scale: 3 });
 * // A single pane, by entry id
 * this.$refs.map.captureScreenshot({ paneId: 1, scale: 2 });
 * ```
 *
 * ## Cell Type Explorer URL
 *
 * The sidebar's Cell Type Explorer can be opened from the page URL, e.g. from links in the
 * NervoSensus app. All parameters are optional; any of them opens the Cell Type Explorer, in
 * the Cell Type viewing mode, on the map given by the other parameters (e.g. `type=ac`) or the
 * default map.
 *
 * | Parameter | Example | Opens |
 * | --- | --- | --- |
 * | `celltype` | `npokb:916` | The card of this cell type (npokb CURIE). It is opened even when the search or filters below would hide it. |
 * | `celltype_search` | `pvalb` | The search text |
 * | `celltype_species` | `mouse,human` | Species filters (comma-separated) |
 * | `celltype_soma` | `dorsal root ganglion` | Soma location filters (comma-separated) |
 * | `celltype_gene` | `pvalb` | Gene filters (comma-separated) |
 *
 * With the hash router of this app:
 *
 * ```
 * https://<host>/#/?celltype=npokb:916
 * https://<host>/#/?celltype_gene=pvalb&celltype_soma=dorsal%20root%20ganglion
 * ```
 *
 * The demo app reads these parameters. An app that embeds `MapContent` reads its own URL and
 * calls the `openCellTypeExplorer` method:
 *
 * ```js
 * this.$refs.map.openCellTypeExplorer({
 *   cellTypeId: 'npokb:916',
 *   query: 'pvalb',
 *   filters: [{ facet: 'mouse', term: 'Species' }],
 * });
 * ```
 *
 * The cards link to the NervoSensus app (its cell type detail page, and the concordance and
 * compare views of the card's source publication) when `options.nervoSensusUrl` is set.
 */
export default {
  name: 'MapContent',
  components: {
    MapSvgSpriteColor,
    SplitFlow,
  },
  mixins: [RetrieveContextCardMixin],
  props: {
    /**
     * A link (URL) to share.
     */
    shareLink: {
      type: String,
      default: undefined,
    },
    /**
     * State containing state of the scaffold.
     */
    state: {
      type: Object,
      default: undefined,
    },
    showLongLabel: {
      type: Boolean,
      default: true,
    },
    truncateLongLabel: {
      type: Boolean,
      default: true,
    },
    showIdInTooltip: {
      type: Boolean,
      default: true,
    },
    /**
     * The options include APIs and Keys.
     * `options.screenshot` sets the screenshot defaults,
     * e.g. `{ scale: 2, legend: 'include', toolbar: true }`.
     */
    options: {
      type: Object,
      default: () => ({}),
      required: true,
    },
    /**
     * New option to start the map in AC, FC or WholeBody.
     */
    startingMap: {
      type: String,
      default: 'AC',
    },
    /**
     * The option to show connectivity info in sidebar.
     * Default is `true`. Set `false` to show as popup on map.
     */
    connectivityInfoSidebar: {
      type: Boolean,
      default: true,
    },
    /**
     * The option to show annotation in sidebar.
     * Default is `true`. Set `false` to show as popup on map.
     */
    annotationSidebar: {
      type: Boolean,
      default: true,
    },
    /**
     * All panes including primary default viewer will be closable
     * when this is set to true.
     */
    allClosable: {
      type: Boolean,
      default: true,
    },
    /**
     * The option to show global settings UI.
     * Set to `false` to hide the global settings and show local settings for flatmap and scaffold viewers.
     * Default is `true`.
     */
    showGlobalSettings: {
      type: Boolean,
      default: true,
    },
    /**
     * The option to show open new map button
     */
    showOpenMapButton: {
      type: Boolean,
      default: true,
    },
    /**
     * The option to open a species from the species dropdown's "open new view"
     * in a split view. From a single view, it opens as a vertical split on the right.
     * From a split view, it replaces the other pane's view.
     * Default is `true`.
     */
    openNewSpeciesInSplitView: {
      type: Boolean,
      default: true,
    },
    /**
     * The `crossorigin` attribute value used for images.
     */
    crossorigin: {
      type: String,
      default: 'anonymous',
    },
  },
  provide: function () {
    return {
      crossorigin: computed(() => this.crossorigin),
      showGlobalSettings: this.showGlobalSettings,
      showOpenMapButton: this.showOpenMapButton,
      truncateLongLabel: computed(() => this.truncateLongLabel),
      showIdInTooltip: computed(() => this.showIdInTooltip),
    };
  },
  data: function () {
    return {
      isReady: false,
      initialState: undefined,
      displaySearchFromQuery: '',
    };
  },
  methods: {
    /**
     * @public
     * Function to check whether it is in fullscreen mode or not.
     *
     */
    isFullscreen: function () {
      return (
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.mozFullScreenElement ||
        document.msFullscreenElement
      );
    },
    /**
     * @public
     * Function to toggle fullscreen.
     * @arg `fullscreenReq`
     */
    onFullscreen: function (fullscreenReq) {
      //If a request is sent, try it
      if (fullscreenReq !== undefined) {
        if (fullscreenReq && !this.isFullscreen()) {
          this.goFullscreen();
        }
        if (!fullscreenReq && this.isFullscreen()) {
          this.leaveFullscreen();
        }
      }
      // Else we toggle fullscreen
      else {
        if (this.isFullscreen()) {
          this.leaveFullscreen();
        } else {
          this.goFullscreen();
        }
      }
    },
    /**
     * @public
     * Function to leave fullscreen mode.
     */
    leaveFullscreen: function () {
      if (this.isFullscreen()) {
        if (document.exitFullscreen) {
          document.exitFullscreen();
        } else if (document.mozCancelFullScreen) {
          /* Firefox */
          document.mozCancelFullScreen();
        } else if (document.webkitExitFullscreen) {
          /* Chrome, Safari and Opera */
          document.webkitExitFullscreen();
        } else if (document.msExitFullscreen) {
          /* IE/Edge */
          document.msExitFullscreen();
        }

        let mapApp = this.$refs.MapApp;
        this.replacePopupsOnFullscreen(mapApp, document.body);
      }
    },
    /**
     * @public
     * Function to go to fullscreen mode.
     */
    goFullscreen: function () {
      let mapApp = this.$refs.MapApp;
      if (mapApp.requestFullscreen) {
        mapApp.requestFullscreen();
      } else if (mapApp.mozRequestFullScreen) {
        /* Firefox */
        mapApp.mozRequestFullScreen();
      } else if (mapApp.webkitRequestFullscreen) {
        /* Chrome, Safari and Opera */
        mapApp.webkitRequestFullscreen();
      } else if (parent.msRequestFullscreen) {
        /* IE/Edge */
        mapApp.msRequestFullscreen();
      }

      this.replacePopupsOnFullscreen(document.body, mapApp);
    },
    replacePopupsOnFullscreen: function (containerA, containerB) {
      const allTeleportedPopovers = containerA.querySelectorAll('[id^="el-popper-container"]');

      allTeleportedPopovers.forEach((teleportedPopover) => {
        containerB.append(teleportedPopover);
      });
    },
    /**
     * @public
     * Restore state of the map viewer from a state provided in the
     * state argument, use the getState method to get the current state.
     *
     * @arg `state`
     */
    setState: function (state) {
      return this.$refs.flow.setState(state);
    },
    /**
     * @public
     * Get the current state of the map viewer, these states can be used to
     * restore settings and viewers using the setState method.
     * Set anonymousAnnotations to true if the user would like to perserve the
     * state of anonymous annotations.
     * @arg `anonymousAnnotations`
     */
    getState: function (anonymousAnnotations = false) {
      return this.$refs.flow.getState(anonymousAnnotations);
    },
    /**
     * @public
     * Capture a screenshot and download it as PNG.
     * Captures the pane with `paneId` (entry id) if provided,
     * otherwise all visible panes including the sidebar.
     * `legend` is `exclude` (default), `include` or `only`,
     * the latter downloads only the legend panel of each pane.
     * `toolbar` includes the header bar of each pane (default `false`).
     * The default `scale`, `legend` and `toolbar` come from `options.screenshot`.
     * @arg `options` { paneId, scale: Number, legend: String, toolbar: Boolean }
     */
    captureScreenshot: function (options = {}) {
      return this.$refs.flow.captureScreenshot(options);
    },
    /**
     * @public
     * Provide a way to set the current view, this is currently limited
     * to setting view for flatmapm, multiflatmap or scaffold.
     * In the case of the multiflatmap, it will not create a new entry and
     * instead change the current entry by setting the state.
     * @arg `state`
     */
    setCurrentEntry: async function (state) {
      if (state && state.type) {
        if (state.type === 'Scaffold' && (state.url || state.isBodyScaffold)) {
          //State for scaffold containing the following items:
          //  label - Setting the name of the dialog
          //  region - Which region/group currently focusing on
          //  resource - the url to metadata
          //  state - state to restore (viewport)
          //  viewUrl - relative path of the view file to metadata
          let newView = {
            type: state.type,
            label: state.label,
            region: state.region,
            resource: state.url,
            state: state.state,
            viewUrl: state.viewUrl,
            discoverId: state.dataset_id,
            version: state.dataset_version,
          };
          if (state.isBodyScaffold) {
            const data = await getBodyScaffoldInfo(this.options.sparcApi, state.label);
            newView = { ...newView, ...data.datasetInfo, resource: data.url };
          } else {
            // Add content from scicrunch for the context card
            const contextCardInfo = await this.retrieveContextCardFromUrl(state.url);
            newView = { ...newView, ...contextCardInfo };
          }
          this.$refs.flow.createNewEntry(newView);
        } else if (state.type === 'MultiFlatmap') {
          if (state.resource) {
            //State for new multiflatmap containing the following items:
            //  label - Setting the name of the dialog
            //  resource - the url to metadata
            //  state - state to restore (viewport)
            const newView = {
              type: state.type,
              resource: state.resource,
              state: state.state,
              label: state.label,
              discoverId: state.dataset_id,
              version: state.dataset_version,
            };
            // sourceId is only provided by "open new view" from the species dropdown
            this.$refs.flow.createNewEntry(newView, {
              openInSplitView: this.openNewSpeciesInSplitView && state.sourceId !== undefined,
              sourceId: state.sourceId,
            });
          } else {
            //State for multiflatmap containing the following items:
            //  taxo - taxo of species to set
            //  biologicalSex - biological sex to be displayed (PATO)
            //  organ - Target organ, flatmap will conduct a local search
            //          using this

            let key = '';

            //Look for the key in the available species array,
            //it will use the taxo and biologicalSex as hints.
            if (state.taxo) {
              key = findSpeciesKey(state);
            }

            // If no taxo is provided, or no match found,
            // use default species key
            if (!key) {
              key = defaultSpecies;
            }

            if (key) {
              const currentState = this.getState();
              if (currentState && currentState.entries) {
                for (let i = 0; i < currentState.entries.length; i++) {
                  const entry = currentState.entries[i];
                  if (entry.type === 'MultiFlatmap') {
                    entry.resource = key;
                    entry.state = { species: key };
                    if (state.organ || state.uuid) {
                      entry.state.state = { searchTerm: state.organ, uuid: state.uuid };
                      //if it contains an uuid, use the taxo to help identify if the uuid
                      //is current
                      if (state.uuid) entry.state.state.entry = state.taxo;
                    }
                    if (state.organ) {
                      this.displaySearchFromQuery = state.organ;
                    }
                    this.$refs.flow.setState(currentState);
                    //Do not create a new entry, instead set the multiflatmap viewer
                    //to the primary slot
                    this.$refs.flow.setIdToPrimaryPane(entry.id);
                    break;
                  }
                }
              }
            }
          }
        } else if (state.type === 'Flatmap') {
          //State for flatmap containing the following items:
          //  label - Setting the name of the dialog
          //  resource - the url to metadata
          //  state - state to restore (viewport)
          const newView = {
            type: state.type,
            resource: state.resource,
            state: state.state,
            label: state.label,
            discoverId: state.dataset_id,
            version: state.dataset_version,
          };
          this.$refs.flow.createNewEntry(newView);
        }
      }
    },
    /**
     * @public
     * Open the sidebar with the specified facets and query.
     * @arg `facets`,
     * @arg `query`
     */
    openSearch: function (facets, query) {
      return this.$refs.flow.openSearch(facets, query);
    },
    /**
     * @public
     * Open the sidebar's Cell Type Explorer in the Cell Type viewing mode, e.g. from the page
     * URL (see the "Cell Type Explorer URL" section in the docs).
     * @arg `options.cellTypeId` the cell type to open, e.g. `npokb:916` (optional)
     * @arg `options.query` the search text (optional)
     * @arg `options.filters` filters (optional), each with a `facet` and a `term`: `Species`, `Soma location`, `Gene` or `Source`
     */
    openCellTypeExplorer: function ({ cellTypeId = '', query = '', filters = [] } = {}) {
      return this.$refs.flow.openCellTypeExplorerFromLink({ cellTypeId, query, filters });
    },
    /**
     * @public
     * Function to run when the component is mounted.
     */
    flowMounted: function () {
      this._flowMounted = true;
      /**
       * This event emit when the component is mounted.
       */
      this.$emit('isReady');

      // GA Tagging
      // Page view tracking for maps' buttons click on portal
      // category: AC | FC | WholeBody
      Tagging.sendEvent({
        event: 'interaction_event',
        event_name: 'portal_maps_page_view',
        category: this.startingMap,
      });
    },
  },
  computed: {
    ...mapStores(useSettingsStore, useSplitFlowStore),
    stateToSet() {
      return this.state ? this.state : this.initialState;
    },
  },
  watch: {
    shareLink: {
      handler: function (newLink) {
        this.settingsStore.updateShareLink(newLink);
      },
      immediate: true,
    },
    'options.cellCardsDataSource': function (dataSource) {
      // Switching between the cell cards API and the demo JSON reloads the cell cards.
      this.settingsStore.updateCellCardsDataSource(dataSource);
    },
    'options.cellCardsCompare': function (compare) {
      // Shows or hides the Compare button on the cell cards (JSON vs API).
      this.settingsStore.updateCellCardsCompare(compare);
    },
  },
  beforeMount: function () {
    if (this.options) {
      // Split options prop up to commit to the store
      this.options.sparcApi ? this.settingsStore.updateSparcAPI(this.options.sparcApi) : null;
      this.options.algoliaIndex
        ? this.settingsStore.updateAlgoliaIndex(this.options.algoliaIndex)
        : null;
      this.options.algoliaKey ? this.settingsStore.updateAlgoliaKey(this.options.algoliaKey) : null;
      this.options.algoliaId ? this.settingsStore.updateAlgoliaId(this.options.algoliaId) : null;
      this.options.pennsieveApi
        ? this.settingsStore.updatePennsieveApi(this.options.pennsieveApi)
        : null;
      this.options.flatmapAPI ? this.settingsStore.updateFlatmapAPI(this.options.flatmapAPI) : null;
      this.options.cellCardsApi
        ? this.settingsStore.updateCellCardsApi(this.options.cellCardsApi)
        : null;
      this.options.cellCardsSourceId
        ? this.settingsStore.updateCellCardsSourceId(this.options.cellCardsSourceId)
        : null;
      this.options.cellCardsJsonApi
        ? this.settingsStore.updateCellCardsJsonApi(this.options.cellCardsJsonApi)
        : null;
      this.options.nervoSensusUrl
        ? this.settingsStore.updateNervoSensusUrl(this.options.nervoSensusUrl)
        : null;
      this.options.cellCardsDataSource
        ? this.settingsStore.updateCellCardsDataSource(this.options.cellCardsDataSource)
        : null;
      // On by default: only an explicit value changes it.
      this.options.cellCardsCompare !== undefined
        ? this.settingsStore.updateCellCardsCompare(this.options.cellCardsCompare)
        : null;
      this.options.rootUrl ? this.settingsStore.updateRootUrl(this.options.rootUrl) : null;
      this.options.screenshot
        ? this.settingsStore.updateScreenshotOptions(this.options.screenshot)
        : null;
    }
    this.settingsStore.updateAllClosable(this.allClosable);
    this.splitFlowStore?.reset();
    this.splitFlowStore?.getAvailableTerms(this.settingsStore.sparcApi);
  },
  mounted: async function () {
    this._offBus = onEvents({
      updateShareLinkRequested: (data) => {
        /**
         * This event emits when the share link is requested.
         */
        this.$emit('updateShareLinkRequested', data);
      },
      trackEvent: (taggingData) => {
        /**
         * This event triggers data tracking for Google Tag Manager (GTM) related to map interactions.
         */
        this.$emit('trackEvent', taggingData);
      },
      mapLoaded: (map) => {
        // Check if there is a search term to display
        if (this.displaySearchFromQuery) {
          setTimeout(() => {
            this.$refs.flow?.onDisplaySearch({ term: this.displaySearchFromQuery });
            this.displaySearchFromQuery = ''; // Clear after using it from first load
          });
        }
        /**
         * This event emit when the map is loaded.
         */
        this.$emit('mapLoaded', map);
      },
      // Allow other components to request opening a map via setCurrentEntry
      SetCurrentEntry: (entry) => {
        // Ignore requests until the flow is ready, as before
        if (entry && this.isReady) {
          this.setCurrentEntry(entry);
        }
      },
    });
    if (!this.state) {
      this.initialState = await initialState(this.startingMap, this.options.sparcApi);
      // The component may have been unmounted while awaiting
      if (this._unmounted) return;
    }
    this.isReady = true;
    this.settingsStore.updateConnectivityInfoSidebar(this.connectivityInfoSidebar);
    this.settingsStore.updateAnnotationSidebar(this.annotationSidebar);
  },
  beforeUnmount: function () {
    this._unmounted = true;
    this._offBus?.();
  },
};
</script>

<style scoped lang="scss">
:deep(.el-loading-spinner) {
  .path {
    stroke: $app-primary-color;
  }
  .el-loading-text {
    color: $app-primary-color;
  }
}

.map-help-dialog {
  position: fixed;
  z-index: 20;
  bottom: 30px;
  right: 30px;
}

.mapcontent {
  height: 100%;
  width: 100%;
  z-index: 1;
  position: relative;
}
</style>

<style lang="scss">
.mapcontent {
  --el-color-primary: #8300bf;
  --el-color-primary-light-7: #dab3ec;
  --el-color-primary-light-8: #e6ccf2;
  --el-color-primary-light-9: #f3e6f9;
}
</style>
