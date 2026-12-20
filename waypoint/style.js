// Waypoint map style: builds a MapLibre style (OpenMapTiles schema, OpenFreeMap tiles)
// in a daylight or night palette. Labels use the app's own Barlow Condensed glyphs.
(function () {
  const TILES = 'https://tiles.openfreemap.org/planet';

  const PALETTES = {
    // Daylight city map: warm sand land, turquoise water, white streets, warm major roads.
    day: {
      bg: '#efe8dc', resid: '#eae0d1', park: '#b9e0a5', wood: '#9fd18e', sand: '#f7e3b2',
      water: '#6fd1dc', waterLine: '#3db5c5', building: '#e4d8ec', buildingTop: '#dccbeb',
      airport: '#e4dbd0', service: '#ffffff', minor: '#ffffff', case: '#cbbfb1',
      tertiary: '#ffffff', secondary: '#fff3d1', primary: '#ffd47f', trunk: '#ffad78',
      motorway: '#ff8fa6', caseMajor: '#d9a453', caseTrunk: '#dc8350', caseMotor: '#dc5f7c',
      rail: '#b3a8c8', path: '#c6b9a9', label: '#1f1a30', halo: '#ffffff', road: '#3b3352',
      waterLabel: '#16798a', district: '#6a46a8', poi: '#5a5370', boundary: '#a67ad8', routeCase: '#4a0a2a'
    },
    // Night city map: deep violet land, sunset-orange majors.
    night: {
      bg: '#16112a', resid: '#1a1430', park: '#12302a', wood: '#102b26', sand: '#3a2b3a',
      water: '#0b2744', waterLine: '#13507b', building: '#261e4a', buildingTop: '#372a69',
      airport: '#201a3a', service: '#2c2450', minor: '#3d3468', case: '#0a0716',
      tertiary: '#7464b4', secondary: '#a594e6', primary: '#f5a964', trunk: '#ffc27a',
      motorway: '#ffd89c', caseMajor: '#0a0716', caseTrunk: '#0a0716', caseMotor: '#0a0716',
      rail: '#4a3f73', path: '#3a3160', label: '#fbeaff', halo: '#0e0a1d', road: '#ece2ff',
      waterLabel: '#5fd3ef', district: '#ffb3e1', poi: '#d9c8ff', boundary: '#ff6fb5', routeCase: '#0a0716'
    }
  };
  PALETTES.classic = PALETTES.day; PALETTES.neon = PALETTES.night;

  const NAME = ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']];
  const cls = (list) => ['match', ['get', 'class'], list, true, false];
  // Road width that grows with zoom (base width at z12 -> width at z18).
  const w = (a, b) => ['interpolate', ['exponential', 1.6], ['zoom'], 10, a * 0.4, 12, a, 15, (a + b) / 2.2, 18, b];

  function roadPair(id, classes, color, caseColor, minz, wFill, wCase) {
    return [
      {
        id: id + '-case', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: minz,
        filter: ['all', cls(classes), ['!=', ['get', 'brunnel'], 'tunnel']],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': caseColor, 'line-width': wCase }
      },
      {
        id: id, type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: minz,
        filter: ['all', cls(classes)],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': color, 'line-width': wFill,
          'line-opacity': ['case', ['==', ['get', 'brunnel'], 'tunnel'], 0.45, 1]
        }
      }
    ];
  }

  window.WaypointStyle = function (theme, opts) {
    const P = PALETTES[theme] || PALETTES.day;
    const threeD = !!(opts && opts.threeD);
    const layers = [
      { id: 'bg', type: 'background', paint: { 'background-color': P.bg } },
      { id: 'resid', type: 'fill', source: 'omt', 'source-layer': 'landuse', filter: cls(['residential', 'suburb', 'neighbourhood']), paint: { 'fill-color': P.resid } },
      { id: 'wood', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: cls(['wood', 'forest']), paint: { 'fill-color': P.wood } },
      { id: 'grass', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: cls(['grass', 'farmland', 'wetland']), paint: { 'fill-color': P.park, 'fill-opacity': 0.7 } },
      { id: 'sand', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: cls(['sand']), paint: { 'fill-color': P.sand } },
      { id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', paint: { 'fill-color': P.park } },
      { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': P.water } },
      { id: 'water-edge', type: 'line', source: 'omt', 'source-layer': 'water', minzoom: 11, paint: { 'line-color': P.waterLine, 'line-width': 1.2 } },
      { id: 'waterway', type: 'line', source: 'omt', 'source-layer': 'waterway', paint: { 'line-color': P.water, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 16, 4] } },
      { id: 'aeroway', type: 'fill', source: 'omt', 'source-layer': 'aeroway', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': P.airport } },
      { id: 'boundary', type: 'line', source: 'omt', 'source-layer': 'boundary', filter: ['<=', ['get', 'admin_level'], 4], paint: { 'line-color': P.boundary, 'line-width': 1, 'line-dasharray': [3, 2] } },
      threeD
        ? { id: 'building', type: 'fill-extrusion', source: 'omt', 'source-layer': 'building', minzoom: 14,
            paint: { 'fill-extrusion-color': P.buildingTop, 'fill-extrusion-opacity': 0.85,
              'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
              'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0] } }
        : { id: 'building', type: 'fill', source: 'omt', 'source-layer': 'building', minzoom: 14,
            paint: { 'fill-color': P.building, 'fill-outline-color': P.buildingTop } },
      { id: 'path', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 15, filter: cls(['path', 'track']),
        paint: { 'line-color': P.path, 'line-width': 1, 'line-dasharray': [2, 1.5] } },
      { id: 'rail', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 11, filter: cls(['rail', 'transit']),
        paint: { 'line-color': P.rail, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1, 17, 3], 'line-dasharray': [3, 2] } },
      ...roadPair('service', ['service'], P.service, P.case, 14, w(0.8, 7), w(1.6, 9)),
      ...roadPair('minor', ['minor'], P.minor, P.case, 12, w(1, 11), w(2, 14)),
      ...roadPair('tertiary', ['tertiary'], P.tertiary, P.case, 11, w(1.5, 14), w(2.6, 17)),
      ...roadPair('secondary', ['secondary'], P.secondary, P.case, 9, w(2, 16), w(3.2, 19)),
      ...roadPair('primary', ['primary'], P.primary, P.caseMajor, 7, w(2.6, 18), w(3.8, 22)),
      ...roadPair('trunk', ['trunk'], P.trunk, P.caseTrunk, 5, w(3, 20), w(4.4, 24)),
      ...roadPair('motorway', ['motorway'], P.motorway, P.caseMotor, 4, w(3.4, 22), w(5, 26)),
      { id: 'water-name', type: 'symbol', source: 'omt', 'source-layer': 'water_name',
        layout: { 'text-field': NAME, 'text-font': ['WPCondSemi'], 'text-size': 14, 'text-letter-spacing': 0.15 },
        paint: { 'text-color': P.waterLabel, 'text-halo-color': P.halo, 'text-halo-width': 1.4 } },
      { id: 'road-name', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 13,
        layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': ['WPCondBold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 13, 11, 18, 15], 'text-max-angle': 30 },
        paint: { 'text-color': P.road, 'text-halo-color': P.halo, 'text-halo-width': 1.6 } },
      { id: 'poi', type: 'symbol', source: 'omt', 'source-layer': 'poi', minzoom: 15,
        filter: ['<=', ['coalesce', ['get', 'rank'], 99], 25],
        layout: { 'text-field': NAME, 'text-font': ['WPCondSemi'], 'text-size': 12, 'text-max-width': 8,
          'text-variable-anchor': ['top', 'bottom'], 'text-radial-offset': 0.4 },
        paint: { 'text-color': P.poi, 'text-halo-color': P.halo, 'text-halo-width': 1.2 } },
      { id: 'district', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 11,
        filter: cls(['suburb', 'neighbourhood', 'quarter', 'village', 'hamlet']),
        layout: { 'text-field': ['upcase', NAME], 'text-font': ['WPCondBlack'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 11, 12, 16, 17], 'text-letter-spacing': 0.12, 'text-max-width': 7 },
        paint: { 'text-color': P.district, 'text-halo-color': P.halo, 'text-halo-width': 1.6, 'text-opacity': 0.9 } },
      { id: 'city', type: 'symbol', source: 'omt', 'source-layer': 'place', maxzoom: 14,
        filter: cls(['city', 'town']),
        layout: { 'text-field': ['upcase', NAME], 'text-font': ['WPCondBlack'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 5, 14, 12, 24], 'text-letter-spacing': 0.14 },
        paint: { 'text-color': P.label, 'text-halo-color': P.halo, 'text-halo-width': 2 } }
    ];
    return {
      version: 8,
      name: 'waypoint-' + theme,
      glyphs: (opts && opts.glyphs) || 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sources: { omt: { type: 'vector', url: TILES, attribution: '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>' } },
      layers
    };
  };
  window.WaypointPalettes = PALETTES;
})();
