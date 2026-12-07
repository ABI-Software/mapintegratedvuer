<template>
  <el-container style="height: 100%; background: white">
    <el-header
      ref="header"
      style="text-align: left; font-size: 14px; padding: 0"
      height="32px"
      class="dialog-header"
    >
      <DialogToolbarContent
        :numberOfEntries="entries.length"
        @onFullscreen="onFullscreen"
        @local-search="onDisplaySearch"
        @fetch-suggestions="fetchSuggestions"
        @open-cell-card-explorer="openCellCardExplorerFromToolbar"
        :helpModeProvider="getHelpModeOptions"
        :captureScreenshot="captureScreenshot"
        :getScreenshotTarget="getScreenshotElement"
        ref="dialogToolbar"
      />
    </el-header>
    <el-main class="dialog-main">
      <div
        ref="captureArea"
        style="width: 100%; height: 100%; position: relative; overflow: hidden"
      >
        <SideBar
          ref="sideBar"
          :envVars="envVars"
          :visible="sideBarVisibility"
          :class="['side-bar', { 'start-up': startUp }]"
          :open-at-start="startUp"
          :annotationEntry="annotationEntry"
          :createData="createData"
          :connectivityEntry="connectivityEntry"
          :connectivityKnowledge="connectivityKnowledge"
          :filterOptions="filterOptions"
          :showVisibilityFilter="showVisibilityFilter"
          :showLongLabel="true"
          :showCellCards="showCellCards"
          @tabClicked="onSidebarTabClicked"
          @tabClosed="onSidebarTabClosed"
          @actionClick="actionClick"
          @search-changed="searchChanged($event)"
          @anatomy-in-datasets="updateMarkers($event)"
          @annotation-submitted="onAnnotationSubmitted"
          @confirm-create="onConfirmCreate"
          @cancel-create="onCancelCreate"
          @confirm-delete="onConfirmDelete"
          @number-of-datasets-for-anatomies="updateScaffoldMarkers($event)"
          @hover-changed="hoverChanged($event)"
          @contextUpdate="contextUpdate($event)"
          @datalink-clicked="datalinkClicked($event)"
          @show-connectivity="onShowConnectivity"
          @show-reference-connectivities="onShowReferenceConnectivities"
          @connectivity-hovered="onConnectivityHovered"
          @connectivity-collapse-change="onConnectivityCollapseChange"
          @connectivity-source-change="onConnectivitySourceChange"
          @show-connectivity-graph="onShowConnectivityGraph"
          @filter-visibility="onFilterVisibility"
          @connectivity-item-close="onConnectivityItemClose"
          @soma-location-hovered="showSomaLocation"
          @soma-locations-ready="onSomaLocationsReady"
          @trackEvent="trackEvent"
        />
        <SplitDialog
          :entries="entries"
          ref="splitdialog"
          @resource-selected="resourceSelected"
          @species-changed="speciesChanged"
          @update-active-species="updateActiveSpeciesForEntries"
        />
      </div>
    </el-main>
    <HelpModeTour
      v-model="helpTourOpen"
      :steps="helpTourSteps"
      @change="onHelpTourChange"
      @finish="onHelpTourEnd('help_mode_finish')"
      @close="onHelpTourEnd('help_mode_exit')"
      @empty="onHelpTourEmpty"
    />
    <HelpModeHover
      v-model="helpHoverOpen"
      :steps="helpHoverSteps"
      :container="getHelpContainer"
      @close="onHelpHoverClose"
    />
  </el-container>
</template>

<script>
import { provide, markRaw, computed } from 'vue';
import { ElMessage } from 'element-plus';
import Tagging from '../services/tagging.js';
import DialogToolbarContent from './DialogToolbarContent.vue';
import { captureElement, ScreenshotError } from '../services/screenshot';
import EventBus, { onEvents } from './EventBus';
import SplitDialog from './SplitDialog.vue';
// import contextCards from './context-cards'
import { SideBar } from '@abi-software/map-side-bar';
import '@abi-software/map-side-bar/dist/style.css';
import {
  HelpModeHover,
  HelpModeTour,
  collectHelpModeSteps,
  getHelpModeAreas,
  queryForwardBackwardConnections,
} from '@abi-software/map-utilities';
import {
  capitalise,
  getNewMapEntry,
  initialDefaultState,
  intersectArrays,
} from './scripts/utilities.js';
import { AnnotationService } from '@abi-software/sparc-annotation';
import { mapStores } from 'pinia';
import { useEntriesStore } from '../stores/entries';
import { useMainStore } from '../stores/index';
import { useSettingsStore } from '../stores/settings';
import { useSplitFlowStore } from '../stores/splitFlow';
import { useConnectivitiesStore } from '../stores/connectivities';

const getAllFacetLabels = (children) => {
  const labels = [];
  if (children) {
    children.forEach((child) => {
      if (child.label) {
        labels.push(child.label.toLowerCase());
      }
      labels.push(...getAllFacetLabels(child.children));
    });
  }
  return labels;
};

const getFacetsFromAction = (action) => {
  const actionFacets = action.facets ? action.facets : action.labels ? action.labels : [];
  return actionFacets;
};

const getAnatomyTermsForFilters = (action, availableNameCurieMapping) => {
  const facets = [];
  const actionFacets = getFacetsFromAction(action);
  for (const facet of actionFacets) {
    if (facet in availableNameCurieMapping) {
      facets.push(availableNameCurieMapping[facet]);
    } else {
      facets.push(facet);
    }
  }
  return facets;
};

/**
 * Component of the floating dialogs.
 */
export default {
  name: 'SplitFlow',
  components: {
    DialogToolbarContent,
    HelpModeHover,
    HelpModeTour,
    SplitDialog,
    SideBar,
  },
  setup(props) {
    const mainStore = useMainStore();
    const settings = useSettingsStore();
    let annotator = markRaw(new AnnotationService(`${settings.flatmapAPI}annotator`));
    provide('userApiKey', mainStore.userToken);
    provide('$annotator', annotator);
    provide(
      'showLongLabel',
      computed(() => props.showLongLabel),
    );
    return { annotator };
  },
  props: {
    state: {
      type: Object,
      default: undefined,
    },
    showLongLabel: {
      type: Boolean,
      default: true,
    },
  },
  data: function () {
    return {
      availableFacets: undefined,
      availableNameCurieMapping: undefined,
      sideBarVisibility: true,
      startUp: true,
      sidebarStateRestored: false,
      sidebarAnnotationState: false,
      // true while a permalink's sidebar.connectivityEntries are being resolved across the active viewers,
      // used to avoid flashing the full/unfiltered connectivity list
      // or dropping entries resolved by other viewers.
      restoringConnectivityState: false,
      restoreAttempts: 0,
      search: '',
      expanded: '',
      filterTriggered: false,
      connectivityEntry: [],
      annotationEntry: [],
      annotationCallback: undefined,
      confirmCreateCallback: undefined,
      cancelCreateCallback: undefined,
      confirmDeleteCallback: undefined,
      confirmCommentCallback: undefined,
      createData: {},
      connectivityProcessed: false,
      connectivityHighlight: [],
      connectivityKnowledge: [],
      connectivityExplorerClicked: [], // to support multi views
      showVisibilityFilter: false,
      filterVisibility: true,
      filterOptions: [],
      annotationHighlight: [],
      showCellCards: false,
      cellCardSomaLocations: [],
      helpTourOpen: false,
      helpTourSteps: [],
      helpHoverOpen: false,
      helpHoverSteps: [],
    };
  },
  watch: {
    'splitFlowStore.activeView': function () {
      // The panels have changed, the steps of the help are no longer valid
      this.helpTourOpen = false;
      this.helpHoverOpen = false;
    },
    'entries.length': function () {
      this.helpTourOpen = false;
      this.helpHoverOpen = false;
    },
    state: {
      handler: function (value) {
        if (value) {
          if (!this._externalStateSet) this.setState(value);
          this._externalStateSet = true;
          this.updateGlobalSettingsFromState(value);
        }
      },
      immediate: true,
    },
    connectivityHighlight: {
      handler: function () {
        this.hoverChanged({ tabType: 'connectivity' });
        this.onFilterVisibility(this.filterVisibility);
      },
    },
    annotationHighlight: {
      handler: function () {
        this.hoverChanged({ tabType: 'annotation' });
      },
    },
  },
  methods: {
    openCellCardExplorerFromToolbar: function () {
      this.openCellCardExplorer();
    },
    /**
     * Open the Cell Type Explorer from a link (e.g. the page URL) in the Cell Type viewing
     * mode, as choosing that mode does. The sidebar stays open on it while the map loads.
     */
    openCellTypeExplorerFromLink: function (payload = {}) {
      this._cellTypeExplorerFromLink = true;
      this.$refs.dialogToolbar?.setViewingMode('Cell Type', { openCellCardExplorer: false });
      this.openCellCardExplorer(payload);
    },
    openCellCardExplorer: function (payload = {}) {
      this.showCellCards = true;

      if (this.$refs.sideBar) {
        this.$refs.sideBar.tabClicked({ id: 4, type: 'cellCardExplorer' });
        this.$refs.sideBar.setDrawerOpen(true);
        if (payload && (payload.filters?.length || payload.query || payload.cellTypeId)) {
          this.$refs.sideBar.openCellCardExplorerSearch(
            payload.filters || [],
            payload.query || '',
            payload.cellTypeId || '',
          );
        }
      }
    },
    /**
     * Collect the help steps of the toolbar and all the visible panels, from the elements
     * with `v-help-mode`. Panel steps have `panel` set to the index of their panel in view order.
     */
    /**
     * The visible panels in view order, with their index and label, e.g. "Panel 2 · Heart".
     */
    getHelpPanels: function () {
      const contents = this.$refs.splitdialog?.getActiveContentsInViewOrder() ?? [];
      return contents.map((content, index) => ({
        content,
        index,
        label: `Panel ${index + 1} · ${content.getTitle()}`,
      }));
    },
    collectHelpSteps: function (panels = this.getHelpPanels()) {
      const toolbarSteps = collectHelpModeSteps(this.$refs.dialogToolbar?.$el);
      const contentSteps = panels.flatMap(({ content, index, label }) => {
        const steps = collectHelpModeSteps(content.$el).map((step) => ({ ...step, panel: index }));
        if (panels.length < 2) return steps;
        return steps.map((step) => ({
          ...step,
          id: `panel-${index + 1}-${step.id}`,
          group: label,
        }));
      });
      return [...toolbarSteps, ...contentSteps];
    },
    /**
     * Filter the help steps by view (`'all'` or a panel index) and area (`'all'` or an area key).
     * The toolbar is shared by all the views, it is only included for a single view
     * when its area is chosen.
     */
    filterHelpSteps: function (steps, view = 'all', area = 'all') {
      return steps.filter((step) => {
        const inView =
          view === 'all' || step.panel === view || (step.panel === undefined && area === 'toolbar');
        return inView && (area === 'all' || step.area === area);
      });
    },
    /**
     * Options for the help menu in the toolbar.
     */
    getHelpModeOptions: function () {
      const panels = this.getHelpPanels();
      const views = panels.map(({ index, label }) => ({ value: index, label }));
      const steps = this.collectHelpSteps(panels);
      const getAreas = (view) => {
        const viewSteps = this.filterHelpSteps(steps, view);
        // The toolbar is always available
        const toolbarSteps = view === 'all' ? [] : this.filterHelpSteps(steps, view, 'toolbar');
        return getHelpModeAreas([...toolbarSteps, ...viewSteps]);
      };
      return { views, getAreas };
    },
    /**
     * Start the help tour for the given view and area.
     */
    startHelpTour: function (view = 'all', area = 'all') {
      this.helpHoverOpen = false;
      this.helpTourSteps = this.filterHelpSteps(this.collectHelpSteps(), view, area);
      this.helpTourOpen = this.helpTourSteps.length > 0;
    },
    /**
     * The hover help only greys out the viewer, which can be embedded in a longer page.
     */
    getHelpContainer: function () {
      return this.$el;
    },
    /**
     * Start the hover help for the toolbar and all the visible panels.
     */
    startHelpHover: function () {
      this.helpTourOpen = false;
      this.helpHoverSteps = this.collectHelpSteps();
      this.helpHoverOpen = true;
    },
    onHelpTourChange: function (step, index, direction) {
      // The first step is shown when the tour starts, which is already tracked,
      // going back to it is tracked
      if (index === 0 && direction > 0) return;
      Tagging.sendEvent({
        event: 'interaction_event',
        event_name: `portal_maps_help_mode_${direction > 0 ? 'next' : 'back'}`,
        category: 'help_mode_step',
        location: step?.id,
      });
    },
    onHelpHoverClose: function () {
      Tagging.sendEvent({
        event: 'interaction_event',
        event_name: 'portal_maps_help_hover_exit',
        category: 'help_hover_exit',
        location: 'map_toolbar',
      });
    },
    onHelpTourEmpty: function () {
      ElMessage({
        message: 'There is no help to show for this area right now.',
        type: 'info',
      });
    },
    onHelpTourEnd: function (category) {
      Tagging.sendEvent({
        event: 'interaction_event',
        event_name: `portal_maps_${category}`,
        category: category,
        location: 'map_toolbar',
      });
    },
    onFilterVisibility: function (state) {
      this.filterVisibility = state;
      const filterExpression = {
        OR: [
          { NOT: { 'tile-layer': 'pathways' } },
          { NOT: { HAS: 'nerves' } },
          {
            AND: [{ 'tile-layer': 'pathways' }, { models: this.connectivityHighlight }],
          },
        ],
      };
      const validFilter = this.filterVisibility && this.connectivityProcessed;
      const payload = validFilter ? filterExpression : undefined;
      EventBus.emit('filter-visibility', payload);
    },
    onConnectivityCollapseChange: function (payload) {
      this.expanded = payload.id;
      const splitdialog = this.$refs.splitdialog;
      if (splitdialog) {
        const activeContents = splitdialog.getActiveContents();
        const hasFlatmap = activeContents.find((c) => c.viewerType.includes('Flatmap'));
        const hasHumanMaleFlatmap = activeContents.find((c) => c.activeSpecies === 'Human Male');
        let nonFlatmapLoad = false;
        activeContents.forEach((content) => {
          const isFlatmap =
            content.viewerType === 'Flatmap' || content.viewerType === 'MultiFlatmap';
          // minimise connectivity detail fetch
          const shouldLoad =
            (hasFlatmap && isFlatmap) ||
            (hasFlatmap && !hasHumanMaleFlatmap && !isFlatmap && !nonFlatmapLoad) ||
            (!hasFlatmap && !nonFlatmapLoad);

          if (shouldLoad) {
            this.connectivityExplorerClicked.push(true);
            content.onLoadConnectivityDetail({ data: [payload] });
            if (!isFlatmap) nonFlatmapLoad = true;
          }
        });
      }
    },
    onConnectivityItemClose: function () {
      EventBus.emit('connectivity-item-close');
    },
    getActiveFlatmaps: function () {
      const activeFlatmaps = [];
      let splitdialog = this.$refs.splitdialog;

      if (splitdialog) {
        const activeContents = splitdialog.getActiveContents();

        activeContents.forEach((content) => {
          if (content?.$refs['viewer']) {
            const contentViewer = content.$refs['viewer'];
            const flatmapRef = contentViewer.flatmapRef;
            const multiflatmapRef = contentViewer.multiflatmapRef;
            let flatmap = null;

            if (flatmapRef) flatmap = flatmapRef;
            if (multiflatmapRef && contentViewer.flatmapIsReady())
              flatmap = multiflatmapRef.getCurrentFlatmap();

            if (flatmap) {
              activeFlatmaps.push(flatmap);
            }
          }
        });
      }
      return activeFlatmaps;
    },
    // Scaffold viewers are not Flatmap/MultiFlatmap instances so they're not returned by getActiveFlatmaps,
    // but their own nervesKnowledge (populated once loadConnectivityExplorerConfig resolves)
    // carries the nerve-label data needed to restore their connectivity entries.
    getActiveScaffolds: function () {
      const activeScaffolds = [];
      let splitdialog = this.$refs.splitdialog;

      if (splitdialog) {
        const activeContents = splitdialog.getActiveContents();

        activeContents.forEach((content) => {
          const contentViewer = content?.$refs['viewer'];
          if (contentViewer?.scaffoldRef) {
            activeScaffolds.push(contentViewer);
          }
        });
      }
      return activeScaffolds;
    },
    /**
     * Callback when an action is performed (open new dialogs).
     */
    actionClick: function (action) {
      if (action) {
        if (!this.availableFacets || this.availableFacets.length === 0) {
          const availableFacetsRaw = localStorage.getItem('available-anatomy-facets');
          const availableFacetsAll = availableFacetsRaw ? JSON.parse(availableFacetsRaw) : [];

          // get label values
          this.availableFacets = markRaw([...new Set(getAllFacetLabels(availableFacetsAll))]);
        }

        if (
          !this.availableNameCurieMapping ||
          Object.keys(this.availableNameCurieMapping).length === 0
        ) {
          const availableDataRaw = localStorage.getItem('available-name-curie-mapping');
          const availableData = availableDataRaw ? JSON.parse(availableDataRaw) : {};

          // get label values
          this.availableNameCurieMapping = markRaw(availableData);
        }

        if (action.type == 'Search') {
          if (action.nervePath) {
            this.openSearch([action.filter], action.label);
          } else {
            this.openSearch([], action.term);
            // GA Tagging
            // Event tracking for map action search/filter data
            const eventName = action.featuredDataset
              ? 'portal_maps_featured_dataset_search'
              : 'portal_maps_action_search';
            Tagging.sendEvent({
              event: 'interaction_event',
              event_name: eventName,
              category: action.term || 'filter',
              location: 'map_location_pin',
            });
            this.filterTriggered = true;
          }
        } else if (action.type === 'OpenCellCardExplorer') {
          this.openCellCardExplorer(action);
        } else if (action.type == 'URL') {
          window.open(action.resource, '_blank');
        } else if (action.type == 'Facet') {
          if (this.$refs.sideBar) {
            const sendAction = {
              facetPropPath: 'anatomy.organ.category.name',
              facetSubPropPath: 'anatomy.organ.name',
              term: 'Anatomical structure',
            };
            const filters = [];
            const facets = getAnatomyTermsForFilters(action, this.availableNameCurieMapping);
            const actionFacets = getFacetsFromAction(action);
            const facetString = actionFacets.join(', ');
            facets.forEach((facet) => filters.push({ ...sendAction, facet }));
            this.$refs.sideBar.addFilter(filters);
            // GA Tagging
            // Event tracking for map action search/filter data
            Tagging.sendEvent({
              event: 'interaction_event',
              event_name: 'portal_maps_action_filter',
              category: facetString || 'filter_reset',
              location: 'map_location_pin',
            });
            this.filterTriggered = true;
          }
        } else if (action.type == 'Facets') {
          const facets = [];
          const facetsArray = getAnatomyTermsForFilters(action, this.availableNameCurieMapping);
          const filterValuesArray = intersectArrays(this.availableFacets, facetsArray);
          const filterValues = filterValuesArray.join(', ');

          this.settingsStore.facets.species.forEach((e) => {
            facets.push({
              facet: capitalise(e),
              term: 'Species',
              facetPropPath: 'organisms.primary.species.name',
            });
          });
          facets.push(
            ...filterValuesArray.map((val) => ({
              facet: capitalise(val),
              term: 'Anatomical structure',
              facetPropPath: 'anatomy.organ.category.name',
              facetSubPropPath: 'anatomy.organ.name',
            })),
          );
          this.openSearch(facets, '');
          // GA Tagging
          // Event tracking for map action search/filter data
          Tagging.sendEvent({
            event: 'interaction_event',
            event_name: 'portal_maps_action_filter',
            category: filterValues || 'filter_reset',
            location: 'map_popup_button',
          });
          this.filterTriggered = true;
        } else {
          this.trackGalleryClick(action);
          this.createNewEntry(action);
        }
      }
    },
    trackGalleryClick: function (action) {
      const categoryValues = [];
      const { label, type, datasetId, discoverId, resource } = action;
      let filePath = '';
      let id = datasetId ? datasetId : discoverId;
      if (label) categoryValues.push(label);
      if (type) categoryValues.push(type);
      if (datasetId) categoryValues.push('(' + id + ')');
      if (resource) {
        if (type === 'Plot') {
          filePath = resource.dataSource.url;
        } else {
          filePath = typeof resource === 'string' ? resource : resource.share_link;
        }
      }

      // GA Tagging
      // Event tracking for map sidebar gallery click
      Tagging.sendEvent({
        event: 'interaction_event',
        event_name: 'portal_maps_gallery_click',
        category: categoryValues.join(' '),
        location: 'map_sidebar_gallery',
        dataset_id: id ? id + '' : '', // change to string format
        file_path: filePath,
      });
    },
    onDisplaySearch: function (payload, tracking = true) {
      let searchFound = false;
      //Search all active viewers when global callback is on
      let splitdialog = this.$refs.splitdialog;
      if (splitdialog) {
        const activeContents = splitdialog.getActiveContents();
        activeContents.forEach((content) => {
          if (content.search(payload.term)) {
            searchFound = true;
          }
        });
      }
      this.$refs.dialogToolbar.setFailedSearch(searchFound ? undefined : payload.term);

      if (tracking) {
        // GA Tagging
        // Event tracking for map on display search
        Tagging.sendEvent({
          event: 'interaction_event',
          event_name: 'portal_maps_display_search',
          category: payload.term,
          location: 'map_toolbar',
        });
      }
    },
    fetchSuggestions: function (payload) {
      const suggestions = [];
      //Search all active viewers when global callback is on
      let splitdialog = this.$refs.splitdialog;
      const activeContents = splitdialog.getActiveContents();
      //Push new suggestions into the pre-existing suggestions array
      activeContents.forEach((content) =>
        content.searchSuggestions(payload.data.term, suggestions),
      );
      const parsed = [];
      //Remove double quote as it is used as a speical character
      suggestions.forEach((suggestion) => {
        parsed.push(suggestion.replaceAll('"', ''));
      });
      const unique = new Set(parsed);
      suggestions.length = 0;
      for (const item of unique) {
        suggestions.push({ value: '"' + item + '"' });
      }
      payload.data.cb(suggestions);
    },
    /**
     * This event is emitted when the show connectivity button in sidebar is clicked.
     * This will move the map to the highlighted connectivity area.
     * @arg featureIds
     */
    onShowConnectivity: function (featureIds) {
      if (featureIds.length) {
        const splitFlowState = this.splitFlowStore.getState();
        const activeView = splitFlowState?.activeView || '';
        // offset sidebar only on singlepanel and 2horpanel views
        EventBus.emit('show-connectivity', {
          featureIds: featureIds,
          offset: activeView === 'singlepanel' || activeView === '2horpanel',
        });
      }
    },
    openConnectivityInfo: async function (payload) {
      // expand connectivity card and show connectivity info
      // if expanded exist, payload should be an array of one element
      // skip payload not match the expanded in multiple views
      const isMatched = payload.some((entry) => entry.featureId[0] === this.expanded);
      if (this.expanded && this.connectivityExplorerClicked.length && !isMatched) {
        this.connectivityExplorerClicked.pop();
        return;
      }

      // Remove duplicate items from payload
      const uniquePayload = [
        ...new Map(payload.map((entry) => [entry.featureId[0], entry])).values(),
      ];
      const mappedPayload = uniquePayload.map((entry) => {
        let result = {
          ...entry,
          label: entry.title,
          id: entry.featureId[0],
        };
        const ck = this.connectivityKnowledge.find((ck) => ck.id === result.id);
        if (entry.ready) {
          result['nerve-label'] = entry['nerve-label'] || (ck && ck['nerve-label']);
        }
        if (ck && ck['long-label']) {
          result['long-label'] = ck['long-label'];
        }
        if (ck && ck['expert-consultants']) {
          result['expert-consultants'] = ck['expert-consultants'];
        }
        return result;
      });

      // While restoring a permalink's sidebar connectivityEntries,
      // popups from multiple active viewers (e.g. two MultiFlatmaps + a Scaffold)
      // resolve concurrently and each only reports the subset it recognises.
      // Merge by id (keeping richer fields like nerve-label/long-label, e.g. from a Scaffold viewer,
      // if a later duplicate for the same id lacks them) instead of replacing,
      // so entries resolved by one viewer are not dropped or downgraded when another viewer's payload arrives.
      if (this.restoringConnectivityState) {
        const merged = new Map(this.connectivityEntry.map((entry) => [entry.id, entry]));
        mappedPayload.forEach((entry) => {
          const existing = merged.get(entry.id);
          merged.set(
            entry.id,
            existing
              ? {
                  ...existing,
                  ...entry,
                  // Viewers emit placeholders (ready: false) before their resolved entries (ready: true),
                  // so a late placeholder from one viewer must not downgrade an entry another viewer already resolved.
                  ready: existing.ready || entry.ready,
                  'nerve-label': entry['nerve-label'] || existing['nerve-label'],
                  'long-label': entry['long-label'] || existing['long-label'],
                  'expert-consultants':
                    entry['expert-consultants'] || existing['expert-consultants'],
                }
              : entry,
          );
        });
        this.connectivityEntry = Array.from(merged.values());
        // Entries resolve asynchronously via connectivity-info-open,
        // which is not tied to connectivity-knowledge ticks, so re-run the restore completion check here.
        // Otherwise the last entries becoming ready never re-evaluates allEntriesReady
        // and the restore never finalises.
        this.checkConnectivityRestoreComplete(this.state?.sidebar);
      } else {
        this.connectivityEntry = mappedPayload;
      }

      // Fetch long-label from global connectivities if not exist in the payload,
      // this is for the case when user click on the flatmap paths/features directly without going through sidebar list,
      // which will only have id and label in the payload.
      // Skipped while restoring since connectivityEntry[0] may not relate to the entries just merged in above.
      if (
        !this.restoringConnectivityState &&
        !this.connectivityEntry[0]['long-label'] &&
        this.connectivityEntry[0].mapuuid
      ) {
        const connectivityData =
          this.connectivitiesStore.globalConnectivities[this.connectivityEntry[0].mapuuid] || [];
        if (connectivityData.length) {
          const ck = connectivityData.find((ck) => ck.id === this.connectivityEntry[0].id);
          if (ck && ck['long-label']) {
            this.connectivityEntry[0]['long-label'] = ck['long-label'];
          }
        }
      }

      if (this.connectivityExplorerClicked.length) {
        // only remove clicked if not placeholder entry
        if (this.connectivityEntry.every((entry) => entry.ready)) {
          this.connectivityExplorerClicked.pop();
        }
      } else {
        // click on the flatmap paths/features directly
        // or onDisplaySearch is performed
        const connectivityEntries = this.connectivityEntry.map((entry) => entry.id);
        const flatmapAPI = this.settingsStore.flatmapAPI;
        const { viewingMode } = this.settingsStore.globalSettings;
        const knowledgeSource = this.connectivityEntry[0].mapuuid || '';
        let mappedConnections = [];
        let forwardBackwardConnections = [];

        // fetch forward/backward connections on Neuron Connection mode
        if (viewingMode === 'Neuron Connection' && connectivityEntries.length && knowledgeSource) {
          forwardBackwardConnections = await queryForwardBackwardConnections(
            flatmapAPI,
            knowledgeSource,
            connectivityEntries,
          );
          const allConnections = [...connectivityEntries, ...forwardBackwardConnections];
          const availableConnectivities = this.connectivitiesStore.getUniqueConnectivitiesByKeys;
          mappedConnections = allConnections.map((connId) => {
            return availableConnectivities.find((ac) => ac.id === connId);
          });
        }

        // if there are forward/backward connections, use them for connectivityKnowledge
        if (forwardBackwardConnections.length) {
          this.connectivityEntry = [];
          this.connectivityKnowledge = mappedConnections;
          this.connectivityHighlight = this.connectivityKnowledge.map((ck) => ck.id);
          this.connectivityProcessed = true;
        } else {
          this.connectivityKnowledge = this.connectivityEntry;
          if (this.connectivityKnowledge.every((ck) => ck.ready)) {
            this.connectivityHighlight = this.connectivityKnowledge.map((ck) => ck.id);
            this.connectivityProcessed = true;
          }
        }

        if (this.$refs.sideBar) {
          this.$refs.sideBar.tabClicked({ id: 2, type: 'connectivityExplorer' });
          this.$refs.sideBar.setDrawerOpen(true);
        }
      }
    },
    openAnnotation: function (payload) {
      this.annotationEntry = payload.annotationEntry;
      // If drawing, `entry.models` may be undefined; use an empty array instead of [undefined]
      // to prevent errors on highlight
      this.annotationHighlight = this.annotationEntry.map((entry) => entry.models).filter(Boolean);
      if (payload.commitCallback) {
        this.annotationCallback = markRaw(payload.commitCallback);
      }
      if (!payload.createData) {
        this.createData = markRaw({});
      } else {
        this.createData = markRaw(payload.createData);
      }
      if (payload.confirmCreate) {
        this.confirmCreateCallback = markRaw(payload.confirmCreate);
      }
      if (payload.cancelCreate) {
        this.cancelCreateCallback = markRaw(payload.cancelCreate);
      }
      if (payload.confirmDelete) {
        this.confirmDeleteCallback = markRaw(payload.confirmDelete);
      }
      if (payload.confirmComment) {
        this.confirmCommentCallback = markRaw(payload.confirmComment);
      }
      if (this.$refs.sideBar) {
        this.$refs.sideBar.tabClicked({ id: 3, type: 'annotation' });
        this.$refs.sideBar.setDrawerOpen(true);
      }
    },
    onShowReferenceConnectivities: function (refSource) {
      EventBus.emit('show-reference-connectivities', refSource);
    },
    onConnectivityHovered: function (data) {
      EventBus.emit('connectivity-hovered', data);
    },
    // `curie` (UBERON id) is sent by cell card locations, so the map can find the feature by id.
    showSomaLocation: function (name, curie) {
      EventBus.emit('soma-location-hovered', curie ? { name, curie } : name);
    },
    onSomaLocationsReady: function (somaLocations) {
      const normalizedSomaLocations = (Array.isArray(somaLocations) ? somaLocations : [])
        .map((item) => {
          return {
            label: String(item?.label || '').trim(),
            curie: String(item?.curie || '').trim(),
            count: Number(item?.count || 0),
          };
        })
        .filter((item) => item.label);

      this.cellCardSomaLocations = [
        ...new Map(
          normalizedSomaLocations.map((item) => [item.label.toLowerCase(), item]),
        ).values(),
      ];
      this.updateSomaLocationMarkers(this.cellCardSomaLocations);
    },
    onConnectivitySourceChange: function (data) {
      this.connectivityExplorerClicked.push(true);
      EventBus.emit('connectivity-source-change', data);
    },
    onShowConnectivityGraph: function (data) {
      const previousPrimaryId = this.splitFlowStore.customLayout?.['pane-1']?.id;
      const connectivityGraphId = this.createNewEntry({
        connectivityInfo: data.connectivityInfo,
        resource: data.entry,
        type: 'ConnectivityGraph',
        label: data.title || data.label || data.entry || 'Connectivity Graph',
        graphPayload: { ...data },
        mapServer: this.settingsStore.flatmapAPI,
        sckanVersion: data.sckanVersion,
      });

      this.splitFlowStore.updateActiveView(
        {
          view: '2vertpanel',
          entries: this.entries,
        },
        false,
      );

      if (previousPrimaryId && previousPrimaryId !== connectivityGraphId) {
        this.splitFlowStore.assignOrSwapPaneWithIds(
          {
            source: connectivityGraphId,
            target: previousPrimaryId,
          },
          false,
        );
      }

      const secondPaneId = this.splitFlowStore.customLayout?.['pane-2']?.id;
      if (secondPaneId && secondPaneId !== connectivityGraphId) {
        this.splitFlowStore.assignOrSwapPaneWithIds(
          {
            source: connectivityGraphId,
            target: secondPaneId,
          },
          false,
        );
      }
      this.splitFlowStore.updateSplitPanels();
    },
    hoverChanged: function (data) {
      let hoverAnatomies = [],
        hoverOrgans = [],
        hoverDOI = '',
        hoverConnectivity = [];
      if (data.tabType === 'dataset') {
        hoverAnatomies = data.anatomy ? data.anatomy : [];
        hoverOrgans = data.organs ? data.organs : [];
        hoverDOI = data.doi ? data.doi : '';
      } else if (data.tabType === 'connectivity') {
        hoverConnectivity = data.id ? [data.id] : this.connectivityHighlight;
        hoverOrgans = data['nerve-label']
          ? data['nerve-label'].flatMap((nerve) => nerve.subNerves)
          : [];
      } else if (data.tabType === 'annotation') {
        hoverConnectivity = data.models ? [data.models] : this.annotationHighlight;
      }
      this.settingsStore.updateHoverFeatures(
        hoverAnatomies,
        hoverOrgans,
        hoverDOI,
        hoverConnectivity,
      );
      EventBus.emit('hoverUpdate', { connectivityProcessed: this.connectivityProcessed });
    },
    searchChanged: function (data) {
      if (data.tabType === 'dataset') {
        if (data && data.type == 'reset-update') {
          this.settingsStore.updateAppliedFacets([]);
        }
        if (data && data.type == 'query-update') {
          this.search = data.value;
          if (this.search && !this.filterTriggered) {
            // GA Tagging
            // Event tracking for map action search/filter data
            Tagging.sendEvent({
              event: 'interaction_event',
              event_name: 'portal_maps_action_search',
              category: this.search,
              location: 'map_sidebar_dataset_search',
            });
          }
          this.filterTriggered = false; // reset for next action
        }
        if (data && data.type == 'filter-update') {
          this.settingsStore.updateFacets(data.value);
          // Remove filter event from maps' popup
          if (!this.filterTriggered) {
            const filterValuesArray = data.value
              .filter((val) => {
                return val.facet && val.facet.toLowerCase() !== 'show all';
              })
              .map((val) => val.facet);
            const labels = filterValuesArray.map((val) => val.toLowerCase());
            const newFacets = [...new Set([...labels])];
            this.settingsStore.updateAppliedFacets(newFacets);
            const filterValues = filterValuesArray.join(', ');
            // GA Tagging
            // Event tracking for map action search/filter data
            Tagging.sendEvent({
              event: 'interaction_event',
              event_name: 'portal_maps_action_filter',
              category: filterValues || 'filter_reset',
              location: 'map_sidebar_dataset_filter',
            });
          }
          this.filterTriggered = false; // reset for next action
        }
      } else if (data.tabType === 'connectivity') {
        if (data && data.type == 'reset-update') {
          const activeFlatmaps = this.getActiveFlatmaps();
          activeFlatmaps.forEach((activeFlatmap) => {
            activeFlatmap.resetConnectivityfilters(data.value);
          });
        } else {
          this.expanded = '';
          this.connectivityEntry = [];
          // update connectivity filters in flatmap
          const activeFlatmaps = this.getActiveFlatmaps();
          activeFlatmaps.forEach((activeFlatmap) => {
            activeFlatmap.updateConnectivityFilters(data.filter);
          });
          EventBus.emit('connectivity-query-filter', data);

          const filterValues = data.filter
            .filter((f) => f.facet && f.facet.toLowerCase() !== 'show all')
            .map((f) => f.tagLabel)
            .join(', ');
          const searchValue = data.query;

          if (filterValues) {
            Tagging.sendEvent({
              event: 'interaction_event',
              event_name: 'portal_maps_action_filter',
              category: filterValues,
              location: 'map_sidebar_connectivity_filter',
            });
          }

          if (searchValue) {
            Tagging.sendEvent({
              event: 'interaction_event',
              event_name: 'portal_maps_action_search',
              category: searchValue,
              location: 'map_sidebar_connectivity_search',
            });
          }
        }
      } else if (data.tabType === 'cellType') {
        const filterValues = data.filter
          .filter((f) => f.facet && f.facet.toLowerCase() !== 'show all')
          .map((f) => f.tagLabel)
          .join(', ');
        const searchValue = data.query;

        if (filterValues) {
          Tagging.sendEvent({
            event: 'interaction_event',
            event_name: 'portal_maps_action_filter',
            category: filterValues,
            location: 'map_sidebar_cell_type_filter',
          });
        }

        if (searchValue) {
          Tagging.sendEvent({
            event: 'interaction_event',
            event_name: 'portal_maps_action_search',
            category: searchValue,
            location: 'map_sidebar_cell_type_search',
          });
        }
      }
    },
    updateSomaLocationMarkers: function (data) {
      this.settingsStore.updateCellCardSomaLocations(data);
      EventBus.emit('markerUpdate');
    },
    updateMarkers: function (data) {
      this.settingsStore.updateMarkers(data);
      EventBus.emit('markerUpdate');
    },
    updateScaffoldMarkers: function (data) {
      this.settingsStore.updateNumberOfDatasetsForFacets(data);
    },
    getNewEntryId: function () {
      if (this.entries.length) {
        return this.entries[this.entries.length - 1].id + 1;
      }
      return 1;
    },
    /**
     * Add new entry which will sequentially create a
     * new dialog.
     * Set `options.openInSplitView` with `options.sourceId` to open the
     * new entry next to the source entry instead of the primary pane.
     */
    createNewEntry: function (data, options = {}) {
      let newEntry = {};
      newEntry.viewUrl = undefined;
      newEntry.state = undefined;
      Object.assign(newEntry, data);
      newEntry.mode = 'normal';
      newEntry.id = this.getNewEntryId();
      newEntry.discoverId = data.discoverId;
      this.entriesStore.addNewEntry(newEntry);
      if (options.openInSplitView) {
        this.splitFlowStore.placeEntryInSplitView({
          id: newEntry.id,
          sourceId: options.sourceId,
          entries: this.entries,
        });
      } else {
        this.splitFlowStore.setIdToPrimaryPane(newEntry.id);
      }
      //close sidebar on entry creation to see the context card
      if (this.$refs.sideBar) {
        this.$refs.sideBar.setDrawerOpen(false);
      }

      return newEntry.id;
    },
    openNewMap: async function (type) {
      const entry = await getNewMapEntry(type, this.settingsStore.sparcApi);
      this.createNewEntry(entry);
      if (entry.contextCard) {
        EventBus.emit('contextUpdate', entry.contextCard);
      }
    },
    openSearch: function (facets, query) {
      // Keep the species facets currently unused
      // let facets = [{facet: "All species", facetPropPath: 'organisms.primary.species.name', term:'species'}];
      // this.settingsStore.facets.species.forEach(e => {
      //   facets.push({facet: e, facetPropPath: 'organisms.primary.species.name', term:'species'});
      // });
      this.search = query;
      this._facets = facets;
      if (this.$refs && this.$refs.sideBar) {
        this.$refs.sideBar.openSearch(facets, query);
        this.$refs.sideBar.tabClicked({ id: 1, type: 'datasetExplorer' });
      }
      this.startUp = false;
    },
    onFullscreen: function (val) {
      this.$emit('onFullscreen', val);
    },
    /**
     * Capture a screenshot and download it.
     * Captures the pane with `paneId` if provided, otherwise all
     * visible panes including the sidebar.
     * With `legend` set to `only`, the legend of each pane is downloaded as a separate image.
     * @param {Object} options - { paneId, scale, legend, toolbar }
     */
    captureScreenshot: async function (options = {}) {
      const { paneId } = options;
      const contents = this.$refs.splitdialog?.getActiveContents() || [];
      const scale = options.scale || this.settingsStore.screenshot.scale;
      const legend = options.legend || this.settingsStore.screenshot.legend;
      const toolbar = options.toolbar ?? this.settingsStore.screenshot.toolbar;

      if (paneId !== undefined) {
        const content = this.$refs.splitdialog?.getContentsWithId(paneId);

        if (!content) {
          return Promise.reject(new Error(`Pane ${paneId} not found`));
        }

        return content.captureScreenshot(options);
      }

      if (legend === 'only') {
        const withLegend = contents.filter((content) => content.hasLegend?.());
        const results = [];

        if (!withLegend.length) {
          throw new ScreenshotError('no-legend', 'No legend to capture');
        }

        for (const content of withLegend) {
          results.push(...(await content.captureScreenshot({ ...options, scale, legend })));
        }

        return results;
      }

      return captureElement(this.$refs.captureArea, {
        scale,
        legend,
        toolbar,
        title: 'maps-view',
        viewers: contents,
      });
    },
    getScreenshotElement: function () {
      return this.$refs.captureArea;
    },
    resetApp: function () {
      this.setState(initialDefaultState());
    },
    setIdToPrimaryPane: function (id) {
      this.splitFlowStore.setIdToPrimaryPane(id);
    },
    restoreConnectivityEntries: function (connectivityEntries) {
      const activeFlatmaps = this.getActiveFlatmaps();
      activeFlatmaps.forEach((activeFlatmap) => {
        if (!activeFlatmap.mapImp) return;
        const featureIds = connectivityEntries.reduce((acc, entry) => {
          // A given flatmap may not contain every restored connectivity id
          // (e.g. it belongs to another species/map); skip those instead of
          // throwing, which would otherwise abort processing for this map
          // entirely and leave its other entries stuck loading forever.
          try {
            const featureId = activeFlatmap.mapImp.modelFeatureIds(entry)[0];
            if (!featureId) return acc;
            const feature = activeFlatmap.mapImp.featureProperties(featureId);
            if (!feature) return acc;
            acc.push({
              resource: [feature.models],
              feature: feature,
              label: feature.label,
              provenanceTaxonomy: feature.taxons,
              alert: feature.alert,
            });
          } catch (_error) {
            // ignore entries that cannot be resolved in this map
          }
          return acc;
        }, []);
        if (featureIds.length) {
          activeFlatmap.checkAndCreatePopups(featureIds, true);
        }
      });

      // Restore Scaffold-only connectivity entries (e.g. carrying nerve-label)
      // via each Scaffold's own resolved knowledge, since Scaffolds aren't
      // flatmaps and are otherwise never asked to restore their entries.
      const activeScaffolds = this.getActiveScaffolds();
      activeScaffolds.forEach((scaffold) => {
        const matched = (scaffold.nervesKnowledge || []).filter((knowledge) =>
          connectivityEntries.includes(knowledge.id),
        );
        if (matched.length) {
          scaffold.getKnowledgeTooltip({ data: matched, type: scaffold.entry });
        }
      });
    },
    // Maps a sidebar activeTabId to the tab 'type' expected by tabClicked.
    getSidebarTabType: function (tabId) {
      if (tabId === 1) return 'datasetExplorer';
      if (tabId === 3) return 'annotation';
      return 'connectivityExplorer';
    },
    // Called once every restored connectivityEntry has resolved (or we've
    // given up retrying): shows only the restored/filtered connectivities
    // (not the full knowledge list) and opens the sidebar on the tab stored
    // in the permalink state.
    finalizeConnectivityRestore: function (sidebarState) {
      this.restoringConnectivityState = false;
      this.connectivityKnowledge = this.connectivityEntry;
      if (this.connectivityEntry.every((entry) => entry.ready)) {
        this.connectivityHighlight = this.connectivityEntry.map((entry) => entry.id);
        this.connectivityProcessed = true;
      }
      if (this.$refs.sideBar) {
        const tabId = sidebarState?.activeTabId ?? 2;
        this.$refs.sideBar.tabClicked({ id: tabId, type: this.getSidebarTabType(tabId) });
        this.$refs.sideBar.setDrawerOpen(true);
      }
    },
    // Shared completion check for the connectivity restore loop:
    // finalises the restore once every restored entry has resolved,
    // or gives up after enough retry attempts (an id may never be resolvable by any active viewer).
    // Called both from the connectivity-knowledge retry ticks and from openConnectivityInfo,
    // since entries resolve asynchronously through connectivity-info-open rather than the knowledge events.
    checkConnectivityRestoreComplete: function (sidebarState) {
      if (this.sidebarStateRestored || !sidebarState?.connectivityEntries?.length) {
        return;
      }
      // Multiple viewers resolve connectivity knowledge independently,
      // so keep retrying until all restored entries have resolved.
      // A becoming-active flatmap alone is not enough (its knowledge may still be loading),
      // so only finalise on that basis after enough attempts
      // to avoid getting stuck if an id can never be resolved by any viewer.
      const allEntriesReady =
        this.connectivityEntry.length >= sidebarState.connectivityEntries.length &&
        this.connectivityEntry.every((entry) => entry.ready);
      const giveUp = this.restoreAttempts >= 30;
      if (allEntriesReady || giveUp) {
        this.sidebarStateRestored = true;
        this.finalizeConnectivityRestore(sidebarState);
      }
    },
    restoreSidebarState: function (state) {
      // Restore sidebar state only if
      // - there is sidebar state
      // - sidebar component is loaded
      // - if sidebar state is not restored yet
      const sidebarState = state?.sidebar;
      // Restore Cell Type Explorer
      if (sidebarState?.activeTabId === 4) {
        this.showCellCards = true;
      }
      if (
        !this.sidebarStateRestored &&
        sidebarState &&
        this.$refs.sideBar &&
        this.connectivityKnowledge?.length
      ) {
        if (sidebarState.connectivityEntries?.length) {
          this.restoreConnectivityEntries(sidebarState.connectivityEntries);
          this.restoreAttempts += 1;
          this.checkConnectivityRestoreComplete(sidebarState);
        } else if (sidebarState.annotationEntries?.length && state.annotationId) {
          // Restore annotation state only if the state has annotationId
          this.restoreConnectivityEntries(sidebarState.annotationEntries);
          this.sidebarAnnotationState = true;
          this.sidebarStateRestored = true;
        } else {
          this.$refs.sideBar.setState(sidebarState);
          this.sidebarStateRestored = true;
        }
      }
    },
    setState: function (state) {
      this.entriesStore.setAll(state.entries);
      //Support both old and new permalink.
      if (state.splitFlow) {
        this.splitFlowStore.setState(state.splitFlow);
      } else {
        this.entries.forEach((entry) => this.splitFlowStore.setIdToPrimaryPane(entry.id));
      }

      // Seed placeholder (not-ready) connectivity entries immediately so the
      // sidebar shows a loading count right away, instead of either an empty
      // list or a flash of the full/unfiltered connectivity knowledge while
      // the active viewers and their connectivity knowledge are still loading.
      if (state?.sidebar?.connectivityEntries?.length && !this.sidebarStateRestored) {
        this.restoringConnectivityState = true;
        this.connectivityEntry = state.sidebar.connectivityEntries.map((id) => ({
          id,
          label: '',
          featureId: [id],
          ready: false,
        }));
        this.connectivityKnowledge = this.connectivityEntry;
      }

      this.restoreSidebarState(state);
      this.updateGlobalSettingsFromState(state);
    },
    getState: function (anonymousAnnotations = false) {
      let state = JSON.parse(JSON.stringify(this.entriesStore.$state));
      let splitdialog = this.$refs.splitdialog;
      let dialogStates = splitdialog.getContentsState();
      if (state.entries.length === dialogStates.length) {
        for (let i = 0; i < dialogStates.length; i++) {
          const entry = state.entries[i];
          entry.state = dialogStates[i];
          //We do not want to serialise the following properties
          if (entry.type === 'Scaffold' && 'viewUrl' in entry) delete entry.viewUrl;
          if (entry.type === 'MultiFlatmap' && 'uberonId' in entry) delete entry.uberonId;
          if (anonymousAnnotations === false) {
            if (entry.type === 'Scaffold' && entry?.state?.offlineAnnotations) {
              delete entry.state.offlineAnnotations;
            } else if (entry?.state?.state?.offlineAnnotations) {
              delete entry.state.state.offlineAnnotations;
            }
          }
        }
      }
      state.splitFlow = this.splitFlowStore.getState();
      state.globalSettings = this.settingsStore.getGlobalSettings();
      if (this.$refs.sideBar) {
        state.sidebar = this.$refs.sideBar.getState();
      }
      return state;
    },
    removeEntry: function (id) {
      let index = this.entriesStore.findIndexOfId(id);
      this.entriesStore.destroyEntry(index);
    },
    resourceSelected: function (result) {
      this.$emit('resource-selected', result);
    },
    speciesChanged: function (_species) {
      if (this.$refs.sideBar) {
        // Use to update the connectivity when switch species
        // Wait for provenance info with uuid update
        this.$nextTick(() => {
          EventBus.emit('species-layout-connectivity-update');
          this.$refs.sideBar.close();
        });
      }
    },
    updateActiveSpeciesForEntries: function (activeSpecies) {
      if (this.$refs.sideBar) {
        this.$refs.sideBar.updateActiveSpeciesForEntries(activeSpecies);
      }
    },
    contextUpdate: function (payload) {
      EventBus.emit('contextUpdate', payload);
    },
    datalinkClicked: function (payload) {
      // payload is dataset URL
      const datasetURL = payload || '';
      const substringA = 'datasets/';
      const substringB = '?type=dataset';
      const datasetId = datasetURL.substring(
        datasetURL.indexOf(substringA) + substringA.length,
        datasetURL.indexOf(substringB),
      );

      // GA Tagging
      // Event tracking for map sidebar gallery dataset click
      Tagging.sendEvent({
        event: 'interaction_event',
        event_name: 'portal_maps_gallery_click',
        category: datasetURL,
        location: 'map_sidebar_gallery',
        dataset_id: datasetId || '',
      });
    },
    onAnnotationSubmitted: function (annotation) {
      if (this.annotationCallback) {
        this.annotationCallback(annotation);
      } else if (this.confirmCommentCallback) {
        this.confirmCommentCallback(annotation);
      }
    },
    onConfirmCreate: function (payload) {
      if (this.confirmCreateCallback) {
        this.confirmCreateCallback(payload);
      }
    },
    onCancelCreate: function () {
      if (this.cancelCreateCallback) {
        this.cancelCreateCallback();
      }
    },
    onConfirmDelete: function (payload) {
      if (this.confirmDeleteCallback) {
        this.confirmDeleteCallback(payload);
      }
    },
    onSidebarTabClicked: function (tab) {
      let globalSettings = { ...this.settingsStore.globalSettings };

      if ('interactiveMode' in globalSettings) {
        if (tab.id === 1 && tab.type === 'datasetExplorer') {
          globalSettings.interactiveMode = 'dataset';
        } else if (tab.id === 2 && tab.type === 'connectivityExplorer') {
          globalSettings.interactiveMode = 'connectivity';
        }
        this.settingsStore.updateGlobalSettings(globalSettings);
      }

      this.$refs.dialogToolbar.loadGlobalSettings();
    },
    onSidebarTabClosed: function (tab) {
      if (tab.id === 3 && tab.type === 'annotation') {
        EventBus.emit('sidebar-annotation-close');
      }
    },
    updateGlobalSettingsFromState: function (state) {
      if (state?.globalSettings) {
        this.settingsStore.updateGlobalSettings(state.globalSettings);
      }
    },
    trackEvent: function (data) {
      Tagging.sendEvent(data);
    },
    updateFlatmapMinimap: function () {
      const splitdialog = this.$refs.splitdialog;

      if (splitdialog) {
        splitdialog.updateFlatmapMinimap();
      }
    },
  },
  created: function () {
    this._facets = [];
    this._externalStateSet = false;
  },
  mounted: function () {
    this._offBus = onEvents({
      CreateNewEntry: (newView) => {
        this.createNewEntry(newView);
      },
      RemoveEntryRequest: (id) => {
        this.removeEntry(id);
      },
      PopoverActionClick: (payload) => {
        this.actionClick(payload);
      },
      'annotation-open': (payload) => {
        this.openAnnotation(payload);
      },
      'sidebar-annotation-close': () => {
        const globalSettings = { ...this.settingsStore.globalSettings };
        const { interactiveMode, viewingMode } = globalSettings;

        // Sidebar annotation close event emits whenever viewing mode is changed.
        // if annotation state is being restored on first load for annotation viewing mode,
        // open the anootation tab and return.
        if (this.sidebarAnnotationState && viewingMode === 'Annotation') {
          this.sidebarAnnotationState = false;
          this.$refs.sideBar.tabClicked({ id: 3, type: 'annotation' });
          return;
        }

        this.annotationEntry = [];
        this.createData = {};

        if (this.$refs.sideBar) {
          if (viewingMode === 'Cell Type' && this.showCellCards) {
            // Stay on the Cell Type Explorer, e.g. when the map loads after a link opened it.
            this.$refs.sideBar.tabClicked({ id: 4, type: 'cellCardExplorer' });
          } else if (interactiveMode === 'dataset') {
            this.$refs.sideBar.tabClicked({ id: 1, type: 'datasetExplorer' });
          } else if (interactiveMode === 'connectivity') {
            this.$refs.sideBar.tabClicked({ id: 2, type: 'connectivityExplorer' });
          }

          this.$refs.sideBar.closeConnectivity();
          EventBus.emit('connectivity-item-close');
        }
      },
      'update-offline-annotation-enabled': (payload) => {
        this.settingsStore.updateOfflineAnnotationEnabled(payload);
      },
      'connectivity-info-open': (payload) => {
        this.openConnectivityInfo(payload);
      },
      'connectivity-info-close': (_payload) => {
        if (this.$refs.sideBar) {
          this.connectivityProcessed = false;
          this.$refs.sideBar.resetConnectivitySearch();
        }
      },
      'connectivity-error': (payload) => {
        if (this.$refs.sideBar) {
          this.$refs.sideBar.updateConnectivityError(payload.data);
        }
      },
      'neuron-connection-feature-click': (payload) => {
        if (this.$refs.sideBar) {
          const { filters, search } = payload;
          this.$refs.sideBar.openConnectivitySearch(filters, search);
          this.$refs.sideBar.tabClicked({ id: 2, type: 'connectivityExplorer' });
          this.$refs.sideBar.setDrawerOpen(true);
        }
      },
      OpenNewMap: (type) => {
        this.updateFlatmapMinimap();
        this.openNewMap(type);
      },
      startHelp: (options = {}) => {
        if (this.$refs.sideBar) {
          this.$refs.sideBar.close();
        }
        if (options.mode === 'hover') {
          this.startHelpHover();
        } else {
          this.startHelpTour(options.view, options.area);
        }
      },
      'connectivity-knowledge': (payload) => {
        // Ignore the default/global connectivity dump (emitted when no active
        // viewer's map/species keys are resolved yet) while restoring a
        // permalink's sidebar connectivityEntries, otherwise the sidebar would
        // briefly flash the entire, unfiltered connectivity list.
        if (!(payload.isDefaultKnowledge && this.restoringConnectivityState)) {
          this.connectivityKnowledge = payload.data;
          this.connectivityHighlight = payload.highlight;
          this.connectivityProcessed = payload.processed;
        }

        // Restore sidebar state if it exists and not restored yet
        // after loading connectivity knowledge
        if (!this.sidebarStateRestored) {
          this.restoreSidebarState(this.state);
        }
      },
      modeUpdate: (payload) => {
        if (payload === 'dataset') {
          this.$refs.sideBar.tabClicked({ id: 1, type: 'datasetExplorer' });
        } else if (payload === 'connectivity') {
          this.$refs.sideBar.tabClicked({ id: 2, type: 'connectivityExplorer' });
        }
      },
      'connectivity-filter-options': (payload) => {
        this.filterOptions = payload;
      },
    });
    this.$nextTick(() => {
      if (this.search === '' && this._facets.length === 0) {
        // Keep the sidebar open when a link has opened the Cell Type Explorer.
        if (this.$refs.sideBar && !this._cellTypeExplorerFromLink) {
          this.$refs.sideBar.close();
        }
        this._startUpTimer = setTimeout(() => {
          this.startUp = false;
        }, 2000);
      } else this.openSearch(this._facets, this.search);
    });
  },
  beforeUnmount: function () {
    this._offBus?.();
    clearTimeout(this._startUpTimer);
  },
  computed: {
    ...mapStores(useEntriesStore, useSettingsStore, useSplitFlowStore, useConnectivitiesStore),
    envVars: function () {
      return {
        API_LOCATION: this.settingsStore.sparcApi,
        ALGOLIA_INDEX: this.settingsStore.algoliaIndex,
        ALGOLIA_KEY: this.settingsStore.algoliaKey,
        ALGOLIA_ID: this.settingsStore.algoliaId,
        PENNSIEVE_API_LOCATION: this.settingsStore.pennsieveApi,
        ROOT_URL: this.settingsStore.rootUrl,
        FLATMAPAPI_LOCATION: this.settingsStore.flatmapAPI,
        CELL_CARDS_API: this.settingsStore.cellCardsApi,
        CELL_CARDS_SOURCE_ID: this.settingsStore.cellCardsSourceId,
        CELL_CARDS_JSON_API: this.settingsStore.cellCardsJsonApi,
        NERVOSENSUS_URL: this.settingsStore.nervoSensusUrl,
        CELL_CARDS_DATA_SOURCE: this.settingsStore.cellCardsDataSource,
        CELL_CARDS_COMPARE: this.settingsStore.cellCardsCompare,
      };
    },
    entries: function () {
      return this.entriesStore.entries;
    },
  },
};
</script>

<style scoped lang="scss">
.dialog-header {
  color: #333;
  line-height: 20px;
  border-bottom: solid 0.7px #dcdfe6;
  background-color: #f5f7fa;
}

.dialog-main {
  padding: 0px;
  width: 100%;
  height: 100%;
}

.start-up {
  :deep(.el-drawer__open) {
    .el-drawer {
      &.rtl {
        animation: unset;
      }
    }
  }
  :deep(.el-drawer-fade-leave-active) {
    animation: unset;
  }
  :deep(.el-drawer) {
    &.rtl {
      animation: rtl-drawer-out 2s linear;
    }
  }

  :deep(.el-drawer__wrapper) {
    &.side-bar {
      display: block !important;
    }
  }
}
</style>
