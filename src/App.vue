<template>
  <div id="app">
    <link
      rel="stylesheet"
      href="https://fonts.googleapis.com/css?family=Asap:400,400i,500,600,700&display=swap"
    />
    <div class="button-container">
      <el-popover
        ref="optionsPopover"
        placement="bottom"
        trigger="click"
        width="500"
        class="popover"
        :teleported="false"
      >
        <div class="options-container">
          <div class="row">
            <el-button @click="saveSettings()" size="small">Save Settings</el-button>
            <el-button @click="restoreSettings()" size="small">Restore Settings</el-button>
            <el-button @click="getShareableURL()" size="small">Get Link</el-button>
          </div>
          <div class="row">
            <el-button @click="setRatFlatmap()" size="small">Set Rat Flatmap</el-button>
            <el-button @click="setMultiFlatmap()" size="small">Set MultiFlatmap</el-button>
            <el-button @click="setLegacyMultiFlatmap()" size="small">
              Set Legacy MultiFlatmap
            </el-button>
            <el-button @click="setScaffold()" size="small">Set To Scaffold</el-button>
            <el-button @click="setWholebody()" size="small">Set to Wholebody</el-button>
            <el-button @click="setFlatmap()" size="small">Set Flatmap</el-button>
            <el-button @click="setSearch()" size="small">Set Search</el-button>
          </div>
          <div class="row radio-row">
            <span class="radio-label">Open new species in:</span>
            <el-radio-group v-model="openNewSpeciesInSplitView" size="small">
              <el-radio :value="false">Current view</el-radio>
              <el-radio :value="true">Split view</el-radio>
            </el-radio-group>
          </div>
          <div class="row radio-row">
            <span class="radio-label">Cell cards data:</span>
            <el-radio-group
              v-model="cellCardsDataSource"
              size="small"
              @change="onCellCardsDataSourceChange"
            >
              <el-radio value="api">SCKAN data</el-radio>
              <el-radio value="json">NervoSensus data</el-radio>
            </el-radio-group>
          </div>
          <div class="row radio-row">
            <span class="radio-label">Compare cell cards:</span>
            <el-checkbox v-model="cellCardsCompare" size="small" @change="onCellCardsCompareChange">
              NervoSensus vs SCKAN
            </el-checkbox>
          </div>
        </div>
        <template #reference>
          <el-button class="options-button" :icon="ElIconSetting">Options</el-button>
        </template>
      </el-popover>
    </div>
    <div class="map-app">
      <MapContent
        v-if="routerIsReady"
        ref="map"
        :startingMap="startingMap"
        :options="options"
        :state="state"
        :showLongLabel="showLongLabel"
        :truncateLongLabel="truncateLongLabel"
        :showIdInTooltip="showIdInTooltip"
        :shareLink="shareLink"
        :connectivityInfoSidebar="true"
        :allClosable="false"
        :showGlobalSettings="true"
        :showOpenMapButton="true"
        :openNewSpeciesInSplitView="openNewSpeciesInSplitView"
        @updateShareLinkRequested="updateUUID"
        @isReady="viewerIsReady"
        @mapLoaded="mapIsLoaded"
      />
    </div>
  </div>
</template>

<script>
import { shallowRef } from 'vue';
import MapContent from './components/MapContent.vue';
import { Setting as ElIconSetting } from '@element-plus/icons-vue';
import { ElMessage as Message } from 'element-plus';
import 'element-plus/es/components/message/style/css';

// Cell cards data source (the values stay 'api' and 'json'):
// - 'api':  SCKAN data, from the cell precision queries on SCKAN (default)
// - 'json': NervoSensus data, copied from the NervoSensus app
const CELL_CARDS_DATA_SOURCE_NAMES = { api: 'SCKAN data', json: 'NervoSensus data' };
const CELL_CARDS_DATA_SOURCE_KEY = 'mapintegratedvuer-cell-cards-data-source';
const getStoredCellCardsDataSource = () => {
  try {
    return localStorage.getItem(CELL_CARDS_DATA_SOURCE_KEY) === 'json' ? 'json' : 'api';
  } catch {
    return 'api';
  }
};

// Compare cell cards: a Compare button on each card shows it from NervoSensus and SCKAN data.
// On by default (off only when turned off here); only offered in these dev options.
const CELL_CARDS_COMPARE_KEY = 'mapintegratedvuer-cell-cards-compare';
const getStoredCellCardsCompare = () => {
  try {
    return localStorage.getItem(CELL_CARDS_COMPARE_KEY) !== 'false';
  } catch {
    return true;
  }
};

const getAnnotationId = (api, withAnnotation) => {
  return new Promise((resolve) => {
    let anonymousAnnotations =
      JSON.parse(sessionStorage.getItem('anonymous-annotation')) || undefined;
    if (withAnnotation && anonymousAnnotations) {
      let maxRetry = 3;
      const annotationUrl = api + '/annotation/getshareid';
      const getId = (attempt) => {
        fetch(annotationUrl, {
          method: 'POST',
          headers: {
            'Content-type': 'application/json',
          },
          body: JSON.stringify({ state: anonymousAnnotations }),
        })
          .then((response) => {
            if (response.ok) {
              return response.json();
            }
            throw new Error('Unsuccessful attempt to get annotation id');
          })
          .then((data) => {
            resolve(data.uuid);
          })
          .catch((_error) => {
            if (maxRetry > attempt) {
              getId(attempt + 1);
            } else {
              resolve(undefined);
            }
          });
      };
      getId(1);
    } else {
      resolve(undefined);
    }
  });
};

const getAnnotationState = (api, annotationId) => {
  return new Promise((resolve) => {
    let maxRetry = 3;
    const annotationUrl = api + '/annotation/getstate';
    const getState = (attempt) => {
      fetch(annotationUrl, {
        method: 'POST',
        headers: {
          'Content-type': 'application/json',
        },
        body: JSON.stringify({ uuid: annotationId }),
      })
        .then((response) => {
          if (response.ok) {
            return response.json();
          }
          throw new Error('Unsuccessful attempt to get annotations');
        })
        .then((data) => {
          resolve(data);
        })
        .catch((_error) => {
          console.log(`Unable to get annotation state: attempt ${attempt} of ${maxRetry}`);
          if (maxRetry > attempt) {
            getState(attempt + 1);
          } else {
            resolve(undefined);
          }
        });
    };
    getState(1);
  });
};

export default {
  name: 'app',
  components: {
    MapContent,
  },
  data: function () {
    return {
      uuid: undefined,
      state: undefined,
      prefix: '/map',
      api: import.meta.env.VITE_API_LOCATION,
      discover_api: import.meta.env.PENNSIEVE_DISCOVER_API || 'https://api.pennsieve.io/discover',
      mapSettings: [],
      startingMap: 'AC',
      ElIconSetting: shallowRef(ElIconSetting),
      routerIsReady: false,
      showLongLabel: true,
      isMapLoaded: false,
      truncateLongLabel: true,
      showIdInTooltip: true,
      openNewSpeciesInSplitView: true,
      cellCardsDataSource: getStoredCellCardsDataSource(),
      cellCardsCompare: getStoredCellCardsCompare(),
    };
  },
  computed: {
    shareLink: function () {
      if (this.uuid) return this.prefix + '#/?id=' + this.uuid;
      return this.prefix;
    },
    options: function () {
      return {
        sparcApi: import.meta.env.VITE_API_LOCATION,
        algoliaIndex: import.meta.env.VITE_ALGOLIA_INDEX,
        algoliaKey: import.meta.env.VITE_ALGOLIA_KEY,
        algoliaId: import.meta.env.VITE_ALGOLIA_ID,
        pennsieveApi: import.meta.env.VITE_PENNSIEVE_API_LOCATION,
        flatmapAPI: this.$route.query.flatmapserver
          ? this.$route.query.flatmapserver
          : import.meta.env.VITE_FLATMAPAPI_LOCATION,
        cellCardsApi: import.meta.env.VITE_APP_CELL_CARDS_API,
        cellCardsSourceId: import.meta.env.VITE_APP_CELL_CARDS_SOURCE_ID,
        cellCardsJsonApi: import.meta.env.VITE_APP_CELL_CARDS_JSON_API,
        nervoSensusUrl: import.meta.env.VITE_APP_NERVOSENSUS_URL,
        cellCardsDataSource: this.cellCardsDataSource,
        cellCardsCompare: this.cellCardsCompare,
        rootUrl: import.meta.env.VITE_ROOT_URL,
      };
    },
  },
  methods: {
    onCellCardsCompareChange: function (compare) {
      try {
        localStorage.setItem(CELL_CARDS_COMPARE_KEY, String(Boolean(compare)));
      } catch {
        // Storage is not available; the choice applies to this session only.
      }
    },
    onCellCardsDataSourceChange: function (dataSource) {
      try {
        localStorage.setItem(CELL_CARDS_DATA_SOURCE_KEY, dataSource);
      } catch {
        // Storage is not available; the choice applies to this session only.
      }

      const url =
        dataSource === 'json'
          ? import.meta.env.VITE_APP_CELL_CARDS_JSON_API
          : import.meta.env.VITE_APP_CELL_CARDS_API;
      const name = CELL_CARDS_DATA_SOURCE_NAMES[dataSource === 'json' ? 'json' : 'api'];
      Message({
        message: url
          ? `Cell cards now use ${name}.`
          : `Cell cards source "${name}" has no URL configured in the .env file.`,
        type: url ? 'success' : 'warning',
        showClose: true,
        duration: 2000,
      });
    },
    closePopover: function () {
      if (this.$refs.optionsPopover) {
        this.$refs.optionsPopover.hide();
      }
    },
    changeViewingMode: function (modeName) {
      this.$refs.map.changeViewingMode(modeName);
    },
    saveSettings: function () {
      const mapState = JSON.parse(JSON.stringify(this.$refs.map.getState()));
      this.mapSettings.push(mapState);
      Message({
        message: `Settings saved successfully! There are ${this.mapSettings.length} saved setting(s).`,
        type: 'success',
        showClose: true,
        duration: 1200,
      });
    },
    restoreSettings: function () {
      if (this.mapSettings.length > 0) {
        this.$refs.map.$refs.flow.sidebarStateRestored = false; // reset sidebar state flag
        this.$refs.map.$refs.flow._externalStateSet = false; // reset state flag
        // this.$refs.map.setState(this.mapSettings.pop());
        this.state = this.mapSettings.pop();
        Message({
          message: 'Settings restored successfully!',
          type: 'success',
          showClose: true,
          duration: 1200,
        });
      } else {
        Message({
          message: 'There are no saved settings to restore.',
          type: 'warning',
          showClose: true,
          duration: 1200,
        });
      }
    },
    updateUUID: function (withAnnotation) {
      let url = this.api + 'map/getshareid';
      let state = this.$refs.map.getState(false);

      const maxRetry = 3;
      const getShareLink = (attempt) => {
        fetch(url, {
          method: 'POST',
          headers: {
            'Content-type': 'application/json',
          },
          body: JSON.stringify({ state: state }),
        })
          .then((response) => {
            if (response.ok) {
              return response.json();
            }
            throw new Error('Unsuccessful attempt to get shareid');
          })
          .then((data) => {
            this.uuid = data.uuid;
          })
          .catch((_error) => {
            console.log(`Unable to create permalink: attempt ${attempt} of ${maxRetry}`);
            if (maxRetry > attempt) {
              getShareLink(attempt + 1);
            }
          });
      };
      getAnnotationId(this.api, withAnnotation).then((annotationId) => {
        if (annotationId) {
          state.annotationId = annotationId;
        }
        getShareLink(1);
      });
    },
    setFlatmap: function () {
      this.$refs.map.setCurrentEntry({
        type: 'Flatmap',
        resource: 'FunctionalConnectivity',
        label: 'Functional',
      });
      this.closePopover();
    },
    setLegacyMultiFlatmap: function () {
      this.$refs.map.setCurrentEntry({
        type: 'MultiFlatmap',
        taxo: 'NCBITaxon:10114',
        uuid: '01fedbf9-d783-509c-a10c-827941ab13da',
      });
      this.closePopover();
    },
    setMultiFlatmap: function () {
      this.$refs.map.setCurrentEntry({
        type: 'MultiFlatmap',
        taxo: 'NCBITaxon:9606',
        biologicalSex: 'PATO:0000384',
        //organ: "heart"
        organ: 'UBERON:0018675',
      });
      this.closePopover();
    },
    setRatFlatmap: function () {
      this.$refs.map.setCurrentEntry({
        type: 'MultiFlatmap',
        taxo: 'NCBITaxon:10114',
      });
      this.closePopover();
    },
    setScaffold: function () {
      this.$refs.map.setCurrentEntry({
        type: 'Scaffold',
        label: 'Colon',
        url: `${this.api}/s3-resource/76/files/derivative/colonMouse_metadata.json?s3BucketName=sparc-prod-aod-discover-publish50-use1`,
        viewUrl: 'colonMouse_Layout1_view.json',
      });
      this.closePopover();
    },
    setWholebody: function () {
      this.$refs.map.setCurrentEntry({
        type: 'Scaffold',
        label: 'Human',
        isBodyScaffold: true,
      });
      this.closePopover();
    },
    setSearch: function () {
      this.$refs.map.openSearch([], '10.26275/1uno-tynt');
      this.closePopover();
    },
    mapIsLoaded: function (map) {
      console.log('map is loaded', map);
      this.isMapLoaded = true;
      // map.changeViewingMode('Annotation')
    },
    viewerIsReady: function () {
      console.log('viewer is ready');
      this.parseQuery();
    },
    fetchDataFromApi: async function (url) {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      if (!response.ok) {
        throw new Error(`Error fetching data from API: ${response.statusText}`);
      }
      return await response.json();
    },
    getDatasetInfo: async function (discoverApi, datasetId, datasetVersion) {
      let url = `${discoverApi}/datasets/${datasetId}`;
      if (datasetVersion) {
        url = `${discoverApi}/datasets/${datasetId}/versions/${datasetVersion}`;
      }
      return await this.fetchDataFromApi(url);
    },
    checkFileExists: async function (path) {
      const url = `${this.api}/exists/${path}`;
      return await this.fetchDataFromApi(url);
    },
    extractS3BucketName: function (uri) {
      if (uri) {
        const substring = uri.split('//')[1];
        if (substring) {
          return substring.split('/')[0];
        }
      }
      return undefined;
    },
    getScaffoldEntry: async function (dataset_id, file_path, dataset_version, viewUrl) {
      const datasetInfo = await this.getDatasetInfo(this.discover_api, dataset_id, dataset_version);
      const s3Bucket = datasetInfo ? this.extractS3BucketName(datasetInfo.uri) : undefined;

      if (s3Bucket) {
        let path = `${dataset_id}/${file_path}`;
        if (s3Bucket) {
          path = path + `?s3BucketName=${s3Bucket}`;
        }
        const fileCheckResults = await this.checkFileExists(path);

        if (fileCheckResults?.exists) {
          return {
            type: 'Scaffold',
            label: `Dataset ${dataset_id}`,
            url: `${this.api}/s3-resource/${path}`,
            viewUrl: viewUrl,
            dataset_id: dataset_id,
            dataset_version: dataset_version,
          };
        }
      }
      return null;
    },
    waitForRouter: function () {
      this.$router.isReady().then(async () => {
        this.routerIsReady = true;
      });
    },
    parseQuery: function () {
      this.$router.isReady().then(async () => {
        this.uuid = this.$route.query.id;
        const type = this.$route.query.type;
        const taxo = this.$route.query.taxo || this.$route.query.taxon;
        const anatomy = this.$route.query.anatomy || this.$route.query.uberonid;
        const dataset_id = this.$route.query.dataset_id;
        const dataset_version = this.$route.query.dataset_version;
        const file_path = this.$route.query.file_path;
        const viewUrl = this.$route.query.viewUrl;
        const cellTypeOptions = this.getCellTypeExplorerQuery(this.$route.query);

        if (window) {
          this.prefix = window.location.origin + window.location.pathname;
        }
        if (this.uuid) {
          let xmlhttp = new XMLHttpRequest();
          let url = this.api + 'map/getstate';
          xmlhttp.open('POST', url, true);
          //Send the proper header information along with the request
          xmlhttp.setRequestHeader('Content-type', 'application/json');
          xmlhttp.onreadystatechange = () => {
            //Call a function when the state changes.
            if (xmlhttp.readyState == 4 && xmlhttp.status == 200) {
              let state = JSON.parse(xmlhttp.responseText);
              console.log(state);
              if (state?.state?.annotationId) {
                getAnnotationState(this.api, state.state.annotationId).then((data) => {
                  if (data) {
                    sessionStorage.setItem('anonymous-annotation', JSON.stringify(data.state));
                  }
                  this.state = state.state;
                });
              } else {
                this.state = state.state;
              }
            }
          };
          xmlhttp.send(JSON.stringify({ uuid: this.uuid }));
        }

        if (type === 'ac') {
          // Load AC map with different species
          this.startingMap = 'AC';
          this.$nextTick(() => {
            const currentEntry = {
              type: 'MultiFlatmap',
              taxo: taxo || '',
            };
            if (anatomy) {
              currentEntry.organ = anatomy;
            }
            this.$refs.map.setCurrentEntry(currentEntry);
          });
        } else if (type === 'fc') {
          // Load FC map
          this.startingMap = 'FC';
          this.$nextTick(() => {
            const currentEntry = {
              type: 'Flatmap',
              resource: 'FunctionalConnectivity',
              label: 'Functional',
            };
            if (this.$route.query.fid) {
              currentEntry.resource = this.$route.query.fid;
            }
            this.$refs.map.setCurrentEntry(currentEntry);
          });
        } else if (type === 'wholebody') {
          // Load Wholebody scaffold
          this.startingMap = 'WholeBody';
          this.$nextTick(() => {
            this.$refs.map.setCurrentEntry({
              type: 'Scaffold',
              label: 'Human',
              isBodyScaffold: true,
            });
          });
        } else if (type === 'scaffold' && dataset_id && file_path) {
          // Load scaffold from dataset
          // e.g. type=scaffold&dataset_id=444&dataset_version=1&file_path=[file_path]_metadata.json
          const scaffoldEntry = await this.getScaffoldEntry(
            dataset_id,
            file_path,
            dataset_version,
            viewUrl,
          );
          if (scaffoldEntry) {
            this.$refs.map.setCurrentEntry(scaffoldEntry);
          }
        }

        // Cell Type Explorer, with or without a map type above (the default map otherwise)
        if (cellTypeOptions) {
          this.$refs.map.openCellTypeExplorer(cellTypeOptions);
        }
      });
    },
    /**
     * The Cell Type Explorer URL parameters, e.g. from the NervoSensus app:
     * celltype=npokb:916, celltype_search=pvalb, celltype_species=mouse,human,
     * celltype_soma=dorsal root ganglion, celltype_gene=pvalb (lists are comma-separated).
     * @returns {Object|null} the options of openCellTypeExplorer, or null when there are none
     */
    getCellTypeExplorerQuery: function (query) {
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
    },
  },
  mounted: function () {
    this.waitForRouter();
  },
};
</script>

<style lang="scss">
$button-container-size: 50px;
$gap: 24px;

#app {
  height: 100%;
  width: 100%;
  position: absolute;
  font-family: 'Asap', sans-serif;
  background-color: #f5f7fa;
  --el-color-primary: #8300bf;
  --el-color-primary-light-7: #dab3ec;
  --el-color-primary-light-8: #e6ccf2;
  --el-color-primary-light-9: #f3e6f9;
}

body {
  margin: 0px;
}

.map-app {
  margin: 0 auto;
  width: calc(100% - #{$gap * 2});
  height: calc(100% - #{$button-container-size + $gap});
  border: solid 1px #dcdfe6;
  box-shadow: 0 1px 8px 0 rgba(0, 0, 0, 0.06);
  box-sizing: border-box;
  position: relative;
}

.popover {
  top: 10px;
  right: 50%;
  position: absolute;
  z-index: 1000;
}

.row {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;

  + .row {
    margin-top: 12px;
  }

  .el-button + .el-button {
    margin: 0;
  }
}

.button-container {
  display: flex;
  align-items: center;
  justify-content: center;
  height: $button-container-size;
}

.options-container {
  text-align: center;
}

.radio-row {
  align-items: center;
}

.radio-label {
  font-size: 12px;
}

.map-icon {
  color: $app-primary-color !important;
}

.el-message.is-closable {
  border-radius: var(--el-border-radius-base);
  --el-message-border-color: #{$app-primary-color};
  --el-message-text-color: #{$app-primary-color};

  .el-message__content {
    font-family: 'Asap', sans-serif;
    font-size: 12px;
  }
}
</style>
