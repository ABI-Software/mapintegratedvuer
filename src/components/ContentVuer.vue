<template>
  <div
    :class="[{ highlighted: isHighlighted, preview }, 'content-container']"
    @mouseover="mouseHovered = true"
    @mouseleave="mouseHovered = false"
  >
    <ContentBar
      class="toolbar"
      :entry="entry"
      ref="contentBar"
      @chooser-changed="onResize"
      @scaffold-view-clicked="scaffoldViewClicked"
      :captureScreenshot="captureScreenshot"
      :getScreenshotTarget="getScreenshotElement"
      :viewerReady="viewerReady"
      @vue:mounted="setPanesBoundary"
    />
    <!--
    <DatasetHeader
      v-if="entry.datasetTitle"
      class="dataset-header"
      :entry="entry"
    ></DatasetHeader>
  -->
    <div class="component-container" ref="container">
      <Suspense>
        <Component
          :is="viewerType"
          :entry="entry"
          :mouseHovered="mouseHovered"
          :visible="visible || preview"
          :lazy="true"
          ref="viewer"
          @flatmap-provenance-ready="flatmapProvenanceReady"
          @resource-selected="resourceSelected"
          @species-changed="speciesChanged"
          @viewer-ready="viewerReady = $event"
        />
      </Suspense>
    </div>
  </div>
</template>

<script>
import { defineAsyncComponent } from 'vue';
import ContentBar from './ContentBar.vue';
import { mapStores } from 'pinia';
import { useEntriesStore } from '../stores/entries';
import { useSettingsStore } from '../stores/settings';
import { useSplitFlowStore } from '../stores/splitFlow';
import { captureElement, findLegends } from '../services/screenshot';

const Flatmap = defineAsyncComponent(() => import('./viewers/Flatmap.vue'));
const MapIframe = defineAsyncComponent(() => import('./viewers/Iframe.vue'));
const MultiFlatmap = defineAsyncComponent(() => import('./viewers/MultiFlatmap.vue'));
const ConnectivityGraph = defineAsyncComponent(() => import('./viewers/ConnectivityGraph.vue'));
const Plot = defineAsyncComponent(() => import('./viewers/Plot.vue'));
const Scaffold = defineAsyncComponent(() => import('./viewers/Scaffold.vue'));
const Simulation = defineAsyncComponent(() => import('./viewers/Simulation.vue'));

export default {
  name: 'ContentVuer',
  props: {
    /**
     * Object containing information for
     * the required viewing.
     */
    entry: Object,
    visible: {
      type: Boolean,
      default: true,
    },
    /**
     * Shown as a floating preview while not in an active pane.
     * The viewer renders, but the pane is not treated as visible by the parent.
     */
    preview: {
      type: Boolean,
      default: false,
    },
  },
  components: {
    //DatasetHeader,
    ContentBar,
    ConnectivityGraph,
    Flatmap,
    MapIframe,
    MultiFlatmap,
    Plot,
    Scaffold,
    Simulation,
  },
  methods: {
    flatmapProvenanceReady: function (prov) {
      this.$refs.contentBar?.setupFlatmapContextCard(prov);
      this.entriesStore.updateMapForEntry(this.entry, prov);
    },
    getId: function () {
      return this.entry.id;
    },
    getState: function () {
      return this.$refs.viewer?.getState();
    },
    /**
     * Capture this pane and download it.
     * The header bar is included only if `toolbar` is set.
     * @param {Object} options - { scale, legend, toolbar }
     */
    captureScreenshot: function (options = {}) {
      const scale = options.scale || this.settingsStore.screenshot.scale;
      const legend = options.legend || this.settingsStore.screenshot.legend;
      const toolbar = options.toolbar ?? this.settingsStore.screenshot.toolbar;
      const title = this.$refs.contentBar?.getEntryTitle(this.entry) || this.entry.type;
      return captureElement(this.getScreenshotElement({ legend, toolbar }), {
        scale,
        legend,
        toolbar,
        title,
        viewers: [this],
      });
    },
    hasLegend: function () {
      return findLegends(this.$refs.container).length > 0;
    },
    /**
     * The whole pane when the header bar is included, otherwise only the viewer.
     * @param {Object} options - { legend, toolbar }
     */
    getScreenshotElement: function (options = {}) {
      const { legend, toolbar } = options;
      return toolbar && legend !== 'only' ? this.$el : this.$refs.container;
    },
    getScreenshotSources: function (pixelRatio) {
      return this.$refs.viewer?.getScreenshotSources?.(pixelRatio) || [];
    },
    resourceSelected: function (payload) {
      this.$emit('resource-selected', payload);
    },
    scaffoldViewClicked: function (viewUrl) {
      if (this.entry.viewUrl !== viewUrl) {
        this.entriesStore.updateViewForEntry({ id: this.entry.id, viewUrl });
      } else {
        //Manually set it as it cannot be set with reactivity
        this.$refs.viewer?.updateWithViewUrl(viewUrl);
      }
    },
    /**
     * Perform a local search on this contentvuer
     * @param {string} term - The search term to look for
     */
    search: function (term) {
      return this.$refs.viewer?.search(term);
    },
    /**
     * Push the suggested terms into the suggestions array
     */
    searchSuggestions: function (term, suggestions) {
      this.$refs.viewer?.searchSuggestions(term, suggestions);
    },
    setPanesBoundary: function () {
      this.$refs.contentBar?.setBoundary(this.$refs['container']);
    },
    speciesChanged: function (species) {
      this.activeSpecies = species;
      this.$emit('species-changed', species);
    },
    onResize: function () {
      this.$refs.viewer?.onResize();
    },
    //The following handle EventBus.on from SplitDialog
    onConnectivityItemClose: function () {
      this.$refs.viewer?.onConnectivityItemClose();
    },
    onConnectivitySourceChange: function (payload, ongoingSource) {
      this.$refs.viewer?.changeConnectivitySource(payload, ongoingSource);
    },
    onFlatmapMarkerUpdate: function () {
      this.$refs.viewer?.flatmapMarkerUpdate();
    },
    onGlobalViewerSettingsUpdate: function () {
      this.$refs.viewer?.updateViewerSettings();
    },
    onHoverUpdate: function (payload) {
      this.$refs.viewer?.sidebarHoverHighlight(payload);
    },
    onShowConnectivity: function (payload) {
      this.$refs.viewer?.showConnectivity(payload);
    },
    onShowConnectivityTooltips: function (payload) {
      this.$refs.viewer?.showConnectivityTooltips(payload);
    },
    onShowReferenceConnectivity: function (payload) {
      this.$refs.viewer?.showConnectivitiesByReference(payload);
    },
    onSidebarAnnotationClose: function () {
      this.$refs.viewer?.onSidebarAnnotationClose();
    },
    getTitle: function () {
      return this.$refs.contentBar?.getEntryTitle(this.entry) ?? '';
    },
    onFilterVisibility: function (payload) {
      this.$refs.viewer?.setVisibilityFilter(payload);
    },
    onLoadConnectivityDetail: function (payload) {
      if (this.$refs.viewer?.entry.type !== 'ConnectivityGraph') {
        this.$refs.viewer?.getKnowledgeTooltip(payload);
      }
    },
    toggleMinimap: function (option, prevState) {
      this.$refs.viewer?.toggleMinimap(option, prevState);
    },
  },
  data: function () {
    return {
      mouseHovered: false,
      activeSpecies: 'Rat',
      // Viewers without a ready event are considered ready immediately
      viewerReady: !['Flatmap', 'MultiFlatmap', 'Scaffold'].includes(this.entry.type),
    };
  },
  computed: {
    ...mapStores(useEntriesStore, useSettingsStore, useSplitFlowStore),
    viewerType() {
      switch (this.entry.type) {
        case 'MapIframe':
          return 'MapIframe';
        default:
          return this.entry.type;
      }
    },
    isHighlighted() {
      return this.splitFlowStore.highlightedIds.includes(this.entry.id);
    },
  },
  mounted: function () {
    // Tell the viewer whenever its area changes size, e.g. when the pane is shown,
    // previewed, swapped or dragged. Viewers cannot be relied on to notice by themselves
    // after being hidden.
    this._resizeObserver = new ResizeObserver((entries) => {
      const { width, height } = entries[0].contentRect;
      if (width > 0 && height > 0) this.onResize();
    });
    this._resizeObserver.observe(this.$refs.container);
  },
  beforeUnmount: function () {
    this._resizeObserver?.disconnect();
  },
};
</script>

<!-- Add "scoped" attribute to limit CSS to this component only -->
<style scoped lang="scss">
.toolbar {
  width: 100%;
  background-color: #f5f7fa !important;
  position: absolute;
  transition: all 1s ease;
  height: 32px;
  border-bottom: 1px solid rgb(220, 223, 230);
  z-index: 7;
  box-sizing: border-box;
  display: flex;
  flex-direction: row;
  justify-content: space-between;
}

.component-container {
  height: calc(100% - 32px);
  width: 100%;
  bottom: 0px;
  position: absolute;
  z-index: 6;
  overflow: hidden;
}

.dataset-header {
  height: 23px;
}

.content-container {
  height: 100%;
  width: 100%;
  &.preview {
    .toolbar {
      display: none;
    }
    .component-container {
      height: 100%;
    }
  }
  &.highlighted::after {
    content: '';
    position: absolute;
    inset: 0;
    border: 3px solid #8300bf;
    box-sizing: border-box;
    pointer-events: none;
    z-index: 7;
  }
}

.open-scaffold {
  position: absolute;
  left: calc(50% - 64px);
  z-index: 2;
  top: 8px;
  font-size: 16px;
  padding-top: 9px;
  padding-bottom: 9px;
  &.el-button--primary.is-plain {
    &:hover,
    &:active,
    &:focus {
      color: #8300bf;
      background: #f3e6f9;
      border-color: #cd99e5;
    }
    &:hover {
      box-shadow: -3px 2px 4px rgba(0, 0, 0, 0.2);
    }
  }
}
</style>
