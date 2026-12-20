// Waypoint: game-style street map with search, routes, travel times and a drive HUD.
// Data: OpenFreeMap tiles, Photon search, OSRM routing (FOSSGIS), Overpass nearby search.
(() => {
  'use strict';

  // ---------- constants ----------
  const CHENNAI = [80.2707, 13.0827];
  const API = {
    photon: 'https://photon.komoot.io/api/',
    reverse: 'https://photon.komoot.io/reverse',
    router: {
      car: 'https://routing.openstreetmap.de/routed-car/route/v1/driving/',
      bike: 'https://routing.openstreetmap.de/routed-bike/route/v1/driving/',
      foot: 'https://routing.openstreetmap.de/routed-foot/route/v1/driving/'
    },
    carFallback: 'https://router.project-osrm.org/route/v1/driving/',
    overpass: 'https://overpass-api.de/api/interpreter'
  };
  const MODES = [
    { id: 'car', label: 'Car', router: 'car', gm: 'driving', voice: [500, 120, 25] },
    { id: 'two', label: '2-Wheeler', router: 'car', gm: 'driving', voice: [400, 100, 20] },
    { id: 'bike', label: 'Cycle', router: 'bike', gm: 'bicycling', voice: [200, 50, 15] },
    { id: 'foot', label: 'Walk', router: 'foot', gm: 'walking', voice: [100, 25, 8] }
  ];
  const CATS = [
    { id: 'food', label: 'Food', icon: 'food', q: 'nwr["amenity"~"^(restaurant|fast_food|food_court)$"]' },
    { id: 'coffee', label: 'Coffee', icon: 'coffee', q: 'nwr["amenity"="cafe"]' },
    { id: 'fuel', label: 'Fuel', icon: 'fuel', q: 'nwr["amenity"="fuel"]' },
    { id: 'atm', label: 'ATM', icon: 'atm', q: 'nwr["amenity"~"^(atm|bank)$"]' },
    { id: 'hospital', label: 'Hospital', icon: 'hospital', q: 'nwr["amenity"~"^(hospital|clinic)$"]' },
    { id: 'pharmacy', label: 'Pharmacy', icon: 'pharmacy', q: 'nwr["amenity"="pharmacy"]' },
    { id: 'gym', label: 'Gym', icon: 'gym', q: 'nwr["leisure"="fitness_centre"]' },
    { id: 'shop', label: 'Groceries', icon: 'shop', q: 'nwr["shop"~"^(supermarket|convenience|greengrocer)$"]' },
    { id: 'parking', label: 'Parking', icon: 'parking', q: 'nwr["amenity"="parking"]' },
    { id: 'ev', label: 'EV charge', icon: 'ev', q: 'nwr["amenity"="charging_station"]' },
    { id: 'temple', label: 'Temples', icon: 'temple', q: 'nwr["amenity"="place_of_worship"]' },
    { id: 'beach', label: 'Beaches', icon: 'beach', q: 'nwr["natural"="beach"]' }
  ];
  const OWN_SOURCES = ['rt'];
  const OWN_LAYERS = ['rt-hit', 'rt-alt', 'rt-glow', 'rt-case', 'rt-line'];
  const { blip, pin, kindFor } = window.WaypointIcons;

  // ---------- small helpers ----------
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const load = (k, d) => { try { const v = localStorage.getItem('wp.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem('wp.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } };
  const uid = () => Math.random().toString(36).slice(2, 9);
  const R = 6371008.8;
  const rad = (d) => d * Math.PI / 180;
  function hav(a, b) { // [lng,lat]
    const dLat = rad(b[1] - a[1]), dLng = rad(b[0] - a[0]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function bearing(a, b) {
    const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
    const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }
  function fmtDist(m) {
    if (m == null || isNaN(m)) return '--';
    if (m < 1000) return (m < 100 ? Math.max(10, Math.round(m / 10) * 10) : Math.round(m / 50) * 50) + ' m';
    return (m < 10000 ? (m / 1000).toFixed(1) : Math.round(m / 1000)) + ' km';
  }
  function fmtDur(s) {
    if (s == null || isNaN(s)) return '--';
    const m = Math.max(1, Math.round(s / 60));
    if (m < 60) return m + ' min';
    const h = Math.floor(m / 60), r = m % 60;
    return h + ' h' + (r ? ' ' + r + ' min' : '');
  }
  const fmtClock = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  function toast(msg, ms) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms || 2600);
  }
  async function fetchJSON(url, opts) {
    const o = opts || {};
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), o.timeout || 15000);
    if (o.signal) o.signal.addEventListener('abort', () => ctl.abort());
    try {
      const r = await fetch(url, { method: o.method || 'GET', body: o.body, headers: o.headers, signal: ctl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(timer); }
  }

  // ---------- state ----------
  const settings = Object.assign({ theme: 'day', threeD: true, voice: true, traffic: true, mode: 'car' }, load('settings', {}));
  if (settings.theme === 'neon') settings.theme = 'night';
  if (settings.theme === 'classic') settings.theme = 'day';
  const GLYPHS = location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '') + 'glyphs/{fontstack}/{range}.pbf';
  const styleFor = () => window.WaypointStyle(settings.theme, { threeD: settings.threeD, glyphs: GLYPHS });
  let saved = load('saved', []);
  let recents = load('recents', []);
  const last = load('view', null);
  let me = null;            // {lng,lat,acc,heading,speed}
  let compassHeading = null;
  let ui = 'explore';       // explore | place | results | plan | drive
  let searchTarget = 'explore';
  let currentPlace = null;
  let activeCat = null;
  let results = [];
  let plan = { from: null, stops: [], to: null, leaveAt: null };
  let routes = { car: null, bike: null, foot: null };
  let selRoute = 0;
  let nav = null;
  let wakeLock = null;
  const markers = { results: [], dest: null, stops: [], origin: null, place: null };

  document.body.dataset.theme = settings.theme;
  save('settings', settings);

  // ---------- map ----------
  const map = new maplibregl.Map({
    container: 'map',
    style: styleFor(),
    center: last ? last.c : CHENNAI,
    zoom: last ? last.z : 12,
    attributionControl: { compact: true },
    maxPitch: 70,
    dragRotate: true
  });
  map.touchZoomRotate.enableRotation();

  function addOwnLayers() {
    if (map.getSource('rt')) return;
    const P = window.WaypointPalettes[settings.theme];
    map.addSource('rt', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    const accent = getComputedStyle(document.body).getPropertyValue('--route').trim() || '#ff2d87';
    const before = map.getLayer('water-name') ? 'water-name' : undefined;
    map.addLayer({ id: 'rt-hit', type: 'line', source: 'rt', filter: ['==', ['get', 'sel'], false], paint: { 'line-color': '#000', 'line-opacity': 0.01, 'line-width': 24 } }, before);
    map.addLayer({ id: 'rt-alt', type: 'line', source: 'rt', filter: ['==', ['get', 'sel'], false], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': accent, 'line-opacity': 0.38, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 4, 17, 10] } }, before);
    map.addLayer({ id: 'rt-glow', type: 'line', source: 'rt', filter: ['==', ['get', 'sel'], true], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': accent, 'line-opacity': 0.3, 'line-blur': 8, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 12, 17, 26] } }, before);
    map.addLayer({ id: 'rt-case', type: 'line', source: 'rt', filter: ['==', ['get', 'sel'], true], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': P.routeCase, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 7, 17, 15] } }, before);
    map.addLayer({ id: 'rt-line', type: 'line', source: 'rt', filter: ['==', ['get', 'sel'], true], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': accent, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 4.5, 17, 10] } }, before);
  }

  function restyle() {
    document.body.dataset.theme = settings.theme;
    const accent = getComputedStyle(document.body).getPropertyValue('--route').trim();
    map.setStyle(styleFor(), {
      diff: false,
      transformStyle: (prev, next) => {
        if (!prev) return next;
        const keepSrc = {};
        OWN_SOURCES.forEach((s) => { if (prev.sources[s]) keepSrc[s] = prev.sources[s]; });
        const own = prev.layers.filter((l) => OWN_LAYERS.includes(l.id)).map((l) => {
          const c = JSON.parse(JSON.stringify(l));
          if (c.paint && c.paint['line-color'] && l.id !== 'rt-hit') c.paint['line-color'] = l.id === 'rt-case' ? window.WaypointPalettes[settings.theme].routeCase : accent;
          return c;
        });
        const idx = next.layers.findIndex((l) => l.id === 'water-name');
        const layers = next.layers.slice();
        layers.splice(idx < 0 ? layers.length : idx, 0, ...own);
        return Object.assign({}, next, { sources: Object.assign({}, next.sources, keepSrc), layers });
      }
    });
    save('settings', settings);
    $('threeDBtn').classList.toggle('on', settings.threeD);
  }

  let mapReady = false;
  map.on('load', () => {
    mapReady = true;
    const at = document.querySelector('.maplibregl-ctrl-attrib');
    if (at && innerWidth < 900) at.classList.remove('maplibregl-compact-show');
    addOwnLayers();
    hideSplash();
    if (nav === null && ui === 'plan') drawRoutes();
  });
  map.on('styledata', () => { if (mapReady && !map.getSource('rt')) addOwnLayers(); });
  map.on('error', (e) => { if (e && e.error && /Failed to fetch|NetworkError/.test(String(e.error.message))) console.warn('Map fetch failed', e.error.message); });
  map.on('moveend', () => save('view', { c: map.getCenter().toArray(), z: map.getZoom() }));
  map.on('rotate', () => { $('compassIcon').style.transform = 'rotate(' + (-map.getBearing()) + 'deg)'; });
  function hideSplash() { const s = $('splash'); s.classList.add('gone'); setTimeout(() => s.remove(), 700); }
  setTimeout(() => { if ($('splash')) hideSplash(); }, 7000);

  // ---------- my location ----------
  const meEl = document.createElement('div');
  meEl.className = 'me';
  meEl.innerHTML = '<div class="acc"></div><svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="15" fill="#141019" stroke="#fff" stroke-width="2"/><path d="M16 6.5 23 24 16 20 9 24z" fill="#fff" stroke-linejoin="round"/></svg>';
  const meMarker = new maplibregl.Marker({ element: meEl, rotationAlignment: 'map', pitchAlignment: 'map' });
  let firstFix = true, geoWatch = null;

  function startGeo() {
    if (!('geolocation' in navigator)) { toast('This browser has no location access'); return; }
    if (geoWatch !== null) return;
    geoWatch = navigator.geolocation.watchPosition(onGeo, (err) => {
      geoWatch = null;
      if (err.code === 1) toast('Location is off. Allow it in Settings > Safari > Location to see yourself on the map', 4500);
    }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }
  function onGeo(pos) {
    const c = pos.coords;
    const prev = me;
    const p = { lng: c.longitude, lat: c.latitude, acc: c.accuracy, speed: c.speed, heading: null, t: pos.timestamp };
    if (c.heading != null && !isNaN(c.heading) && (c.speed || 0) > 0.8) p.heading = c.heading;
    else if (prev && prev.t && hav([prev.lng, prev.lat], [p.lng, p.lat]) > 6) p.heading = bearing([prev.lng, prev.lat], [p.lng, p.lat]);
    else p.heading = compassHeading != null ? compassHeading : (prev ? prev.heading : null);
    if ((p.speed == null || isNaN(p.speed)) && prev && p.t > prev.t) p.speed = hav([prev.lng, prev.lat], [p.lng, p.lat]) / ((p.t - prev.t) / 1000);
    me = p;
    updateMeMarker();
    if (firstFix) {
      firstFix = false;
      if (!last || hav([p.lng, p.lat], map.getCenter().toArray()) > 50000) map.jumpTo({ center: [p.lng, p.lat], zoom: 15 });
      if (ui === 'plan' && !plan.from) computeRoutes();
    }
    if (nav && !nav.sim) onNavPosition(p);
  }
  function updateMeMarker() {
    if (!me) return;
    meMarker.setLngLat([me.lng, me.lat]);
    if (!meMarker._map) meMarker.addTo(map);
    meMarker.setRotation(me.heading || 0);
  }
  function enableCompass() {
    const handler = (e) => {
      if (e.webkitCompassHeading != null) compassHeading = e.webkitCompassHeading;
      else if (e.absolute && e.alpha != null) compassHeading = (360 - e.alpha) % 360;
      if (me && (me.speed || 0) < 0.8 && compassHeading != null) { me.heading = compassHeading; updateMeMarker(); }
    };
    try {
      if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function') {
        DeviceOrientationEvent.requestPermission().then((s) => { if (s === 'granted') addEventListener('deviceorientation', handler); }).catch(() => {});
      } else if (window.DeviceOrientationEvent) {
        addEventListener('deviceorientationabsolute', handler); addEventListener('deviceorientation', handler);
      }
    } catch (e) { /* not supported */ }
  }
  const myPos = () => (me ? [me.lng, me.lat] : null);
  const biasPos = () => myPos() || map.getCenter().toArray();

  // ---------- places ----------
  function placeFromPhoton(f) {
    const p = f.properties || {};
    const street = [p.housenumber, p.street].filter(Boolean).join(' ');
    const name = p.name || street || p.district || p.city || p.state || 'Unnamed place';
    const parts = [];
    [street !== name ? street : '', p.district || p.locality, p.city || p.county, p.state].forEach((x) => { if (x && !parts.includes(x) && x !== name) parts.push(x); });
    return { id: (p.osm_type || '') + (p.osm_id || uid()), name, sub: parts.join(', '), lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], kind: kindFor(p.osm_key, p.osm_value), type: (p.osm_value || '').replace(/_/g, ' ') };
  }
  function addRecent(pl) {
    if (!pl || pl.mine) return;
    const item = { id: pl.id, name: pl.name, sub: pl.sub, lng: pl.lng, lat: pl.lat, kind: pl.kind };
    recents = [item].concat(recents.filter((r) => !(Math.abs(r.lng - pl.lng) < 1e-5 && Math.abs(r.lat - pl.lat) < 1e-5))).slice(0, 15);
    save('recents', recents);
  }
  const savedOf = (kind) => saved.find((s) => s.kind === kind && (kind === 'home' || kind === 'work'));
  const distTo = (pl) => { const m = myPos(); return m ? hav(m, [pl.lng, pl.lat]) : null; };

  // ---------- search ----------
  const q = $('q');
  let searchAbort = null, searchTimer = null;

  function sugTop() {
    const head = ui === 'plan' ? $('planner') : $('top');
    const b = head.getBoundingClientRect();
    document.documentElement.style.setProperty('--sug-top', (ui === 'plan' ? b.bottom - 40 : b.top + 62) + 'px');
  }
  function openSearch(target) {
    searchTarget = target;
    if (target !== 'explore') {
      $('top').hidden = false; $('planner').hidden = true;
      q.placeholder = { from: 'Choose start', to: 'Choose destination', setHome: 'Search your home address', setWork: 'Search your work address' }[target] || (target.startsWith('stop') ? 'Add a stop' : 'Where to?');
    }
    q.value = '';
    q.focus();
    renderSuggest('');
  }
  function closeSearch() {
    $('suggest').hidden = true;
    q.blur();
    if (searchTarget !== 'explore') {
      q.placeholder = 'Where to?';
      searchTarget = 'explore';
      if (ui === 'plan') { $('top').hidden = true; $('planner').hidden = false; }
    }
    $('clearQ').hidden = !q.value;
  }

  function parseCoords(s) {
    const m = s.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
    if (!m) return null;
    const lat = +m[1], lng = +m[2];
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { id: 'c' + lat + lng, name: lat.toFixed(5) + ', ' + lng.toFixed(5), sub: 'Coordinates', lat, lng, kind: 'pin' };
  }

  function rowHTML(pl, idx, group) {
    const d = distTo(pl);
    return '<button class="srow" data-g="' + group + '" data-i="' + idx + '">' + blip(pl.kind || 'place', 32) +
      '<div class="txt"><div class="t">' + esc(pl.name) + '</div><div class="s">' + esc(pl.sub || pl.type || '') + '</div></div>' +
      (d != null ? '<div class="d">' + fmtDist(d) + '</div>' : '') + '</button>';
  }
  let sugLists = {};
  function renderSuggest(text, remote, loading) {
    const box = $('suggest');
    sugTop();
    const t = text.trim().toLowerCase();
    sugLists = { mine: [], rec: [], res: remote || [], extra: [] };
    let html = '';
    if (searchTarget === 'from' || searchTarget.startsWith('stop')) {
      if (searchTarget === 'from') sugLists.extra.push({ id: 'me', name: 'My location', sub: me ? 'Current GPS position' : 'Waiting for GPS', kind: 'pin', isMe: true });
    }
    if (sugLists.extra.length) html += sugLists.extra.map((p, i) => rowHTML(p, i, 'extra')).join('');
    sugLists.mine = saved.filter((s) => !t || s.name.toLowerCase().includes(t) || (s.sub || '').toLowerCase().includes(t));
    const c = parseCoords(text);
    if (c) sugLists.mine.unshift(c);
    if (sugLists.mine.length) html += '<div class="sgroup">Saved</div>' + sugLists.mine.map((p, i) => rowHTML(p, i, 'mine')).join('');
    if (!t) {
      sugLists.rec = recents.slice(0, 8);
      if (sugLists.rec.length) html += '<div class="sgroup">Recent</div>' + sugLists.rec.map((p, i) => rowHTML(p, i, 'rec')).join('');
      if (!html) html = '<div class="empty">Search a place, an address or coordinates. You can also long-press the map to drop a waypoint.</div>';
    } else {
      html += '<div class="sgroup">Places</div>';
      if (loading && !sugLists.res.length) html += '<div class="empty">Searching…</div>';
      else if (!sugLists.res.length) html += '<div class="empty">' + (remote ? 'No places found. Try another spelling or add the area name.' : 'Searching…') + '</div>';
      else html += sugLists.res.map((p, i) => rowHTML(p, i, 'res')).join('');
    }
    box.innerHTML = html;
    box.hidden = false;
  }
  async function runSearch(text) {
    if (searchAbort) searchAbort.abort();
    const t = text.trim();
    if (t.length < 2) { renderSuggest(text); return; }
    searchAbort = new AbortController();
    renderSuggest(text, null, true);
    const b = biasPos();
    const url = API.photon + '?q=' + encodeURIComponent(t) + '&limit=10&lang=en&lat=' + b[1].toFixed(5) + '&lon=' + b[0].toFixed(5) + '&location_bias_scale=0.35';
    try {
      const data = await fetchJSON(url, { signal: searchAbort.signal, timeout: 10000 });
      if (q.value.trim() !== t) return;
      const list = (data.features || []).map(placeFromPhoton);
      const pos = b;
      list.sort((a, c) => (hav(pos, [a.lng, a.lat]) > 300000) - (hav(pos, [c.lng, c.lat]) > 300000));
      renderSuggest(text, list);
    } catch (e) {
      if (e.name !== 'AbortError' && q.value.trim() === t) { renderSuggest(text, []); toast('Search is not reachable right now'); }
    }
  }
  q.addEventListener('focus', () => { if (ui === 'drive') return; renderSuggest(q.value); });
  q.addEventListener('input', () => {
    $('clearQ').hidden = !q.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => runSearch(q.value), 230);
  });
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const first = $('suggest').querySelector('.srow'); if (first) first.click(); }
    if (e.key === 'Escape') closeSearch();
  });
  $('clearQ').addEventListener('click', () => { q.value = ''; $('clearQ').hidden = true; q.focus(); renderSuggest(''); });
  $('suggest').addEventListener('click', (e) => {
    const row = e.target.closest('.srow');
    if (!row) return;
    const pl = sugLists[row.dataset.g][+row.dataset.i];
    if (pl) choosePlace(pl);
  });

  function choosePlace(pl) {
    const target = searchTarget;
    closeSearch();
    if (!pl.isMe) addRecent(pl);
    if (target === 'explore') { q.value = pl.name; $('clearQ').hidden = false; showPlace(pl, true); return; }
    if (target === 'setHome' || target === 'setWork') {
      const kind = target === 'setHome' ? 'home' : 'work';
      saved = saved.filter((s) => s.kind !== kind);
      saved.unshift({ id: uid(), name: kind === 'home' ? 'Home' : 'Work', sub: pl.name + (pl.sub ? ', ' + pl.sub : ''), lng: pl.lng, lat: pl.lat, kind, mine: true });
      save('saved', saved);
      toast((kind === 'home' ? 'Home' : 'Work') + ' saved');
      q.value = '';
      renderExplore();
      return;
    }
    if (target === 'from') plan.from = pl.isMe ? null : pl;
    else if (target === 'to') plan.to = pl;
    else if (target.startsWith('stop')) {
      const i = +target.split(':')[1];
      if (!pl.isMe) plan.stops[i] = pl;
    }
    plan.stops = plan.stops.filter(Boolean);
    q.value = '';
    renderPlanner();
    computeRoutes();
  }

  // ---------- markers ----------
  function clearResults() { markers.results.forEach((m) => m.remove()); markers.results = []; }
  function setPlaceMarker(pl) {
    if (markers.place) markers.place.remove();
    markers.place = null;
    if (!pl) return;
    const el = document.createElement('div');
    el.className = 'wp dest';
    el.innerHTML = pin(pl.kind === 'place' ? 'flag' : pl.kind, 40);
    markers.place = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([pl.lng, pl.lat]).addTo(map);
  }
  function setPlanMarkers() {
    [markers.dest, markers.origin].forEach((m) => m && m.remove());
    markers.stops.forEach((m) => m.remove());
    markers.dest = markers.origin = null; markers.stops = [];
    setPlaceMarker(null);
    if (plan.to) {
      const el = document.createElement('div'); el.className = 'wp dest'; el.innerHTML = pin('flag', 42);
      markers.dest = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([plan.to.lng, plan.to.lat]).addTo(map);
    }
    plan.stops.forEach((s) => {
      const el = document.createElement('div'); el.className = 'wp'; el.innerHTML = pin('star', 32);
      markers.stops.push(new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([s.lng, s.lat]).addTo(map));
    });
    if (plan.from) {
      const el = document.createElement('div'); el.className = 'wp'; el.innerHTML = blip('pin', 30);
      markers.origin = new maplibregl.Marker({ element: el }).setLngLat([plan.from.lng, plan.from.lat]).addTo(map);
    }
  }
  function clearPlanMarkers() {
    [markers.dest, markers.origin].forEach((m) => m && m.remove());
    markers.stops.forEach((m) => m.remove());
    markers.dest = markers.origin = null; markers.stops = [];
  }

  // ---------- sheet ----------
  const sheet = $('sheet');
  const sheetBody = $('sheetBody');
  function setSheet(html, opts) {
    const o = opts || {};
    sheetBody.innerHTML = html;
    sheet.classList.toggle('empty', !!o.flat);
    sheet.classList.toggle('collapsed', !o.expanded);
    sheet.hidden = false;
    requestAnimationFrame(syncSheetH);
  }
  function syncSheetH() {
    const h = sheet.hidden ? 0 : sheet.getBoundingClientRect().height;
    document.documentElement.style.setProperty('--sheet-h', h + 'px');
    if (ui !== 'drive') $('fabs').hidden = h > innerHeight * 0.5;
  }
  new ResizeObserver(syncSheetH).observe(sheet);
  $('handle').addEventListener('click', () => { sheet.classList.toggle('collapsed'); });

  // ---------- explore ----------
  function quickBtn(kind, title, small, act) {
    return '<button class="qbtn" data-act="' + act + '">' + blip(kind, 32) + '<span>' + esc(title) + '<small>' + esc(small) + '</small></span></button>';
  }
  function renderExplore() {
    ui = 'explore';
    $('top').hidden = false; $('planner').hidden = true; $('fabs').hidden = false;
    const home = savedOf('home'), work = savedOf('work');
    let qs = '';
    qs += home ? quickBtn('home', 'Home', etaHint(home), 'go:' + home.id) : quickBtn('home', 'Home', 'Set address', 'setHome');
    qs += work ? quickBtn('work', 'Work', etaHint(work), 'go:' + work.id) : quickBtn('work', 'Work', 'Set address', 'setWork');
    saved.filter((s) => s.kind !== 'home' && s.kind !== 'work').slice(0, 8).forEach((s) => { qs += quickBtn(s.kind, s.name, etaHint(s), 'go:' + s.id); });
    setSheet('<div class="quick">' + qs + '</div><div class="note">Long-press anywhere on the map to drop a waypoint.</div>', { flat: true });
  }
  function etaHint(pl) { const d = distTo(pl); return d == null ? (pl.sub || '').split(',')[0] : fmtDist(d) + ' away'; }
  sheetBody.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const [act, arg] = b.dataset.act.split(/:(.+)/);
    actions[act] && actions[act](arg, b);
  });

  const actions = {
    setHome: () => openSearch('setHome'),
    setWork: () => openSearch('setWork'),
    go: (id) => { const pl = saved.find((s) => s.id === id); if (pl) startPlan(pl); },
    directions: () => currentPlace && startPlan(currentPlace),
    startFrom: () => { if (!currentPlace) return; plan = { from: currentPlace, stops: [], to: null, leaveAt: null }; enterPlan(); openSearch('to'); },
    savePlace: () => currentPlace && savePlaceDialog(currentPlace),
    unsave: (id) => { saved = saved.filter((s) => s.id !== id); save('saved', saved); toast('Removed from saved'); if (currentPlace) showPlace(currentPlace, false); },
    copy: () => {
      if (!currentPlace) return;
      const txt = currentPlace.name + ' — https://www.google.com/maps/search/?api=1&query=' + currentPlace.lat.toFixed(6) + ',' + currentPlace.lng.toFixed(6);
      copyText(txt);
    },
    result: (i) => { const pl = results[+i]; if (pl) showPlace(pl, true); },
    closePlace: () => { setPlaceMarker(null); currentPlace = null; q.value = ''; $('clearQ').hidden = true; if (activeCat) renderResults(); else renderExplore(); },
    closeResults: () => { activeCat = null; clearResults(); renderChips(); renderExplore(); },
    mode: (id) => { settings.mode = id; save('settings', settings); selRoute = 0; drawRoutes(); renderRouteCard(); fitRoute(); },
    alt: (i) => { selRoute = +i; drawRoutes(); renderRouteCard(); },
    steps: () => { sheet.classList.toggle('collapsed'); },
    drive: () => startDrive(false),
    preview: () => startDrive(true),
    retry: () => computeRoutes()
  };

  function copyText(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(() => toast('Copied'), () => toast('Copy failed'));
    else toast('Copy is not available here');
  }

  // ---------- place card ----------
  function showPlace(pl, fly) {
    ui = 'place';
    currentPlace = pl;
    $('top').hidden = false; $('planner').hidden = true;
    setPlaceMarker(pl);
    markers.results.forEach((m) => m.getElement().classList.toggle('sel', m._pl === pl));
    if (fly) map.flyTo({ center: [pl.lng, pl.lat], zoom: Math.max(map.getZoom(), 15.5), offset: [0, -90], duration: 900 });
    const d = distTo(pl);
    const isSaved = saved.find((s) => Math.abs(s.lng - pl.lng) < 1e-6 && Math.abs(s.lat - pl.lat) < 1e-6);
    const gm = 'https://www.google.com/maps/search/?api=1&query=' + pl.lat.toFixed(6) + ',' + pl.lng.toFixed(6);
    setSheet(
      '<div class="placehead">' + blip(pl.kind || 'place', 44) + '<div style="flex:1"><div class="h1">' + esc(pl.name) + '</div>' +
      '<div class="sub">' + esc([pl.type && pl.type !== pl.name ? cap(pl.type) : '', pl.sub].filter(Boolean).join(' · ')) + '</div>' +
      '<div class="sub" id="placeEta">' + (d != null ? fmtDist(d) + ' away' : '') + '</div></div>' +
      '<button class="iconbtn" data-act="closePlace" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z"/></svg></button></div>' +
      '<div class="row"><button class="btn primary" data-act="directions"><svg viewBox="0 0 24 24"><path d="M21.7 11.3 12.7 2.3a1 1 0 0 0-1.4 0l-9 9a1 1 0 0 0 0 1.4l9 9a1 1 0 0 0 1.4 0l9-9a1 1 0 0 0 0-1.4zM14 14.5V12h-4v3H8v-4a1 1 0 0 1 1-1h5V7.5l3.5 3.5z"/></svg>Directions</button>' +
      (isSaved && isSaved.mine ? '<button class="btn small" data-act="unsave:' + isSaved.id + '">★ Saved</button>' : '<button class="btn small" data-act="savePlace">☆ Save</button>') + '</div>' +
      '<div class="row"><button class="btn small" data-act="startFrom">Start here</button><button class="btn small" data-act="copy">Copy link</button>' +
      '<a class="btn small" href="' + gm + '" target="_blank" rel="noopener">Google Maps</a></div>'
    );
    if (pl.name === 'Dropped pin') reverseName(pl);
    quickEta(pl);
  }
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  async function quickEta(pl) {
    const m = myPos();
    if (!m) return;
    try {
      const r = await osrm('car', [m, [pl.lng, pl.lat]], false);
      if (currentPlace !== pl || !r || !r[0]) return;
      const f = trafficFactor(new Date(), 'car');
      const el = $('placeEta');
      if (el) el.textContent = fmtDist(r[0].distance) + ' · about ' + fmtDur(r[0].duration * f) + ' by car';
    } catch (e) { /* ignore */ }
  }
  async function reverseName(pl) {
    try {
      const d = await fetchJSON(API.reverse + '?lat=' + pl.lat + '&lon=' + pl.lng + '&lang=en&limit=1', { timeout: 8000 });
      const f = d.features && d.features[0];
      if (!f || currentPlace !== pl) return;
      const r = placeFromPhoton(f);
      pl.name = r.name; pl.sub = r.sub || pl.sub;
      if (currentPlace === pl && ui === 'place') showPlace(pl, false);
    } catch (e) { /* keep coords */ }
  }

  function savePlaceDialog(pl) {
    const kinds = ['star', 'home', 'work', 'food', 'coffee', 'gym', 'school', 'shop', 'beach', 'temple', 'hospital', 'pin'];
    let kind = pl.kind && kinds.includes(pl.kind) ? pl.kind : 'star';
    const box = $('modalBox');
    box.innerHTML = '<div class="h1" style="font-size:22px">Save place</div><div class="sub" style="margin-bottom:12px">' + esc(pl.sub || '') + '</div>' +
      '<input type="text" id="saveName" maxlength="40" value="' + esc(pl.name) + '" aria-label="Name">' +
      '<div class="iconpick" id="iconPick">' + kinds.map((k) => '<button data-k="' + k + '" class="' + (k === kind ? 'on' : '') + '" aria-label="' + k + '">' + blip(k, 30) + '</button>').join('') + '</div>' +
      '<div class="row"><button class="btn" id="saveCancel">Cancel</button><button class="btn primary" id="saveOk">Save</button></div>';
    $('modal').hidden = false;
    $('iconPick').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; kind = b.dataset.k; box.querySelectorAll('#iconPick button').forEach((x) => x.classList.toggle('on', x === b)); };
    $('saveCancel').onclick = () => { $('modal').hidden = true; };
    $('saveOk').onclick = () => {
      const name = $('saveName').value.trim() || pl.name;
      if (kind === 'home' || kind === 'work') saved = saved.filter((s) => s.kind !== kind);
      saved.unshift({ id: uid(), name: kind === 'home' ? 'Home' : kind === 'work' ? 'Work' : name, sub: kind === 'home' || kind === 'work' ? name : pl.sub, lng: pl.lng, lat: pl.lat, kind, mine: true });
      save('saved', saved);
      $('modal').hidden = true;
      toast('Saved');
      if (ui === 'place') showPlace(pl, false);
    };
  }
  $('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') $('modal').hidden = true; });

  // ---------- categories ----------
  function renderChips() {
    $('chips').innerHTML = CATS.map((c) => '<button class="chip' + (activeCat === c.id ? ' on' : '') + '" data-c="' + c.id + '">' + blip(c.icon, 24) + esc(c.label) + '</button>').join('');
  }
  $('chips').addEventListener('click', (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    if (activeCat === b.dataset.c) { actions.closeResults(); return; }
    searchNearby(CATS.find((c) => c.id === b.dataset.c));
  });
  async function searchNearby(cat) {
    activeCat = cat.id;
    renderChips();
    clearResults();
    setPlaceMarker(null);
    const ctr = map.getCenter().toArray();
    const m = myPos();
    const origin = m && map.getBounds().contains(m) ? m : ctr;
    const radius = Math.min(8000, Math.max(1500, 2 ** (16 - map.getZoom()) * 1500));
    setSheet('<div class="h1">' + esc(cat.label) + ' nearby</div><div class="sub">Searching…</div>', { flat: true });
    const query = '[out:json][timeout:20];(' + cat.q + '(around:' + Math.round(radius) + ',' + origin[1].toFixed(5) + ',' + origin[0].toFixed(5) + '););out center 80;';
    try {
      const data = await fetchJSON(API.overpass, { method: 'POST', body: 'data=' + encodeURIComponent(query), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 25000 });
      if (activeCat !== cat.id) return;
      results = (data.elements || []).map((el) => {
        const t = el.tags || {};
        const lat = el.lat != null ? el.lat : el.center && el.center.lat;
        const lng = el.lon != null ? el.lon : el.center && el.center.lon;
        if (lat == null) return null;
        const addr = [t['addr:housenumber'], t['addr:street'], t['addr:suburb'] || t['addr:city']].filter(Boolean).join(' ');
        const brand = t.brand && t.brand !== t.name ? t.brand : '';
        return { id: el.type + el.id, name: t['name:en'] || t.name || brand || 'Unnamed ' + cat.label.toLowerCase(), sub: [brand, addr, t.opening_hours ? 'Hours ' + t.opening_hours : ''].filter(Boolean).join(' · '), lat, lng, kind: cat.icon, type: cat.label };
      }).filter(Boolean);
      results.forEach((r) => { r.d = hav(origin, [r.lng, r.lat]); });
      results.sort((a, b) => (a.name.startsWith('Unnamed') - b.name.startsWith('Unnamed')) || a.d - b.d);
      results = results.slice(0, 40);
      results.forEach((r) => {
        const el = document.createElement('div');
        el.className = 'blip';
        el.innerHTML = pin(r.kind, 30);
        const mk = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([r.lng, r.lat]).addTo(map);
        mk._pl = r;
        el.addEventListener('click', (ev) => { ev.stopPropagation(); showPlace(r, false); });
        markers.results.push(mk);
      });
      if (results.length) {
        const b = new maplibregl.LngLatBounds();
        results.slice(0, 15).forEach((r) => b.extend([r.lng, r.lat]));
        b.extend(origin);
        map.fitBounds(b, { padding: { top: 140, bottom: 260, left: 40, right: 70 }, maxZoom: 16, duration: 800 });
      }
      renderResults();
    } catch (e) {
      if (activeCat === cat.id) setSheet('<div class="h1">' + esc(cat.label) + ' nearby</div><div class="sub">Nearby search is busy right now. Try again in a moment.</div><div class="row"><button class="btn" data-act="closeResults">Close</button></div>', { flat: true });
    }
  }
  function renderResults() {
    ui = 'results';
    const cat = CATS.find((c) => c.id === activeCat);
    const rows = results.map((r, i) => '<button class="srow" data-act="result:' + i + '">' + blip(r.kind, 32) + '<div class="txt"><div class="t">' + esc(r.name) + '</div><div class="s">' + esc(r.sub || '') + '</div></div><div class="d">' + fmtDist(r.d) + '</div></button>').join('');
    setSheet('<div class="placehead"><div style="flex:1"><div class="h1">' + esc(cat ? cat.label : 'Places') + ' nearby</div><div class="sub">' + results.length + ' found in this area</div></div>' +
      '<button class="iconbtn" data-act="closeResults" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z"/></svg></button></div>' +
      (results.length ? '<div class="more" style="margin:8px -14px 0">' + rows + '</div>' : '<div class="sub">Nothing here. Zoom out or move the map and tap the chip again.</div>'), { expanded: false });
  }

  // ---------- long press / taps on map ----------
  let pressTimer = null, pressStart = null;
  map.on('touchstart', (e) => {
    if (ui === 'drive' || e.originalEvent.touches.length !== 1) return;
    pressStart = e.point;
    const ll = e.lngLat;
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => { dropPin(ll); if (navigator.vibrate) navigator.vibrate(20); }, 550);
  });
  map.on('touchmove', (e) => { if (pressStart && (Math.abs(e.point.x - pressStart.x) > 10 || Math.abs(e.point.y - pressStart.y) > 10)) clearTimeout(pressTimer); });
  map.on('touchend', () => clearTimeout(pressTimer));
  map.on('touchcancel', () => clearTimeout(pressTimer));
  map.on('dragstart', () => clearTimeout(pressTimer));
  map.on('contextmenu', (e) => { if (ui !== 'drive') dropPin(e.lngLat); });
  function dropPin(ll) {
    closeSearch();
    const pl = { id: 'pin' + uid(), name: 'Dropped pin', sub: ll.lat.toFixed(5) + ', ' + ll.lng.toFixed(5), lat: ll.lat, lng: ll.lng, kind: 'flag' };
    if (ui === 'plan') { plan.to = pl; renderPlanner(); computeRoutes(); reverseName(pl); return; }
    showPlace(pl, false);
  }
  map.on('click', (e) => {
    if (!$('suggest').hidden) { closeSearch(); return; }
    if (ui === 'drive') return;
    const alt = map.getLayer('rt-hit') ? map.queryRenderedFeatures(e.point, { layers: ['rt-hit'] }) : [];
    if (alt.length && ui === 'plan') { actions.alt(alt[0].properties.i); return; }
    const pois = map.getLayer('poi') ? map.queryRenderedFeatures([[e.point.x - 8, e.point.y - 8], [e.point.x + 8, e.point.y + 8]], { layers: ['poi'] }) : [];
    if (pois.length && ui !== 'plan') {
      const f = pois[0], p = f.properties;
      const ll = f.geometry.type === 'Point' ? f.geometry.coordinates : [e.lngLat.lng, e.lngLat.lat];
      showPlace({ id: 'poi' + (p.name || uid()), name: p['name:en'] || p.name || 'Place', sub: (p.subclass || p.class || '').replace(/_/g, ' '), lng: ll[0], lat: ll[1], kind: kindFor(p.class, p.subclass || p.class) }, false);
    }
  });

  // ---------- traffic estimate ----------
  // Free-flow router times scaled by typical Chennai traffic for the hour and day.
  function trafficFactor(date, mode) {
    if (!settings.traffic || mode === 'bike' || mode === 'foot') return 1;
    const h = date.getHours() + date.getMinutes() / 60, day = date.getDay();
    let f;
    if (day === 0) f = h >= 17 && h < 21 ? 1.3 : h >= 10 && h < 17 ? 1.2 : 1.08;
    else if (day === 6) f = h >= 17 && h < 21.5 ? 1.5 : h >= 10 && h < 17 ? 1.35 : h >= 7 && h < 10 ? 1.2 : 1.08;
    else if (h < 6) f = 1.05;
    else if (h < 8) f = 1.2;
    else if (h < 11) f = 1.65;
    else if (h < 16) f = 1.35;
    else if (h < 17) f = 1.45;
    else if (h < 21) f = 1.75;
    else if (h < 23) f = 1.3;
    else f = 1.1;
    return mode === 'two' ? 1 + (f - 1) * 0.55 : f;
  }
  function heatLevel(f) { return f < 1.12 ? 1 : f < 1.3 ? 2 : f < 1.5 ? 3 : f < 1.7 ? 4 : 5; }
  function starsHTML(n) {
    let s = '';
    for (let i = 1; i <= 5; i++) s += '<svg viewBox="0 0 24 24"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z" fill="' + (i <= n ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.6" opacity="' + (i <= n ? 1 : 0.35) + '"/></svg>';
    return '<span class="stars">' + s + '</span>';
  }

  // ---------- routing ----------
  async function osrm(router, coords, alts, signal) {
    const path = coords.map((c) => c[0].toFixed(6) + ',' + c[1].toFixed(6)).join(';');
    const qs = '?overview=full&geometries=geojson&steps=true' + (alts ? '&alternatives=true' : '');
    try {
      const d = await fetchJSON(API.router[router] + path + qs, { signal, timeout: 15000 });
      if (d.code !== 'Ok') throw new Error(d.code);
      return d.routes;
    } catch (e) {
      if (e.name === 'AbortError' || router !== 'car') throw e;
      const d = await fetchJSON(API.carFallback + path + qs, { signal, timeout: 15000 });
      if (d.code !== 'Ok') throw new Error(d.code);
      return d.routes;
    }
  }

  function startPlan(dest) {
    plan = { from: null, stops: [], to: dest, leaveAt: null };
    enterPlan();
    computeRoutes();
  }
  function enterPlan() {
    ui = 'plan';
    activeCat = null; clearResults(); renderChips();
    setPlaceMarker(null);
    $('top').hidden = true; $('planner').hidden = false;
    renderPlanner();
  }
  function exitPlan() {
    const dest = plan.to;
    routes = { car: null, bike: null, foot: null };
    clearPlanMarkers();
    if (map.getSource('rt')) map.getSource('rt').setData({ type: 'FeatureCollection', features: [] });
    plan = { from: null, stops: [], to: null, leaveAt: null };
    if (dest) showPlace(dest, false); else renderExplore();
  }
  function renderPlanner() {
    const f = (cls, label, act, removable) => '<button class="pf ' + cls + '" data-pf="' + act + '"><i class="dot"></i><span>' + esc(label) + '</span>' + (removable ? '<i class="x" data-rm="' + act + '">×</i>' : '') + '</button>';
    let h = f('from', plan.from ? plan.from.name : 'My location', 'from');
    plan.stops.forEach((s, i) => { h += f('stop', s.name, 'stop:' + i, true); });
    h += f('to', plan.to ? plan.to.name : 'Choose destination', 'to');
    $('pfields').innerHTML = h;
    $('addStop').hidden = plan.stops.length >= 3;
    $('leaveAt').value = plan.leaveAt ? String(plan.leaveAt.getHours()).padStart(2, '0') + ':' + String(plan.leaveAt.getMinutes()).padStart(2, '0') : '';
    $('leaveNow').classList.toggle('on', !plan.leaveAt);
    setPlanMarkers();
  }
  $('pfields').addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm]');
    if (rm) { const i = +rm.dataset.rm.split(':')[1]; plan.stops.splice(i, 1); renderPlanner(); computeRoutes(); return; }
    const b = e.target.closest('[data-pf]');
    if (b) openSearch(b.dataset.pf);
  });
  $('plannerBack').addEventListener('click', exitPlan);
  $('swapBtn').addEventListener('click', () => {
    if (!plan.to) return;
    const from = plan.from || (me ? null : null);
    if (!plan.from && !me) { toast('Waiting for your location'); return; }
    const mine = plan.from ? plan.from : { id: 'mypos', name: 'Where I am now', sub: 'Saved GPS point', lng: me.lng, lat: me.lat, kind: 'pin' };
    plan.from = plan.to; plan.to = mine; plan.stops.reverse();
    void from;
    renderPlanner(); computeRoutes();
  });
  $('addStop').addEventListener('click', () => openSearch('stop:' + plan.stops.length));
  $('leaveAt').addEventListener('change', () => {
    const v = $('leaveAt').value;
    if (!v) { plan.leaveAt = null; } else {
      const [hh, mm] = v.split(':').map(Number);
      const d = new Date(); d.setHours(hh, mm, 0, 0);
      if (d < new Date(Date.now() - 5 * 60000)) d.setDate(d.getDate() + 1);
      plan.leaveAt = d;
    }
    renderPlanner(); renderRouteCard();
  });
  $('leaveNow').addEventListener('click', () => { plan.leaveAt = null; renderPlanner(); renderRouteCard(); });

  let routeAbort = null;
  async function computeRoutes() {
    if (!plan.to) { setSheet('<div class="sub">Choose where you are going.</div>', { flat: true }); return; }
    const origin = plan.from ? [plan.from.lng, plan.from.lat] : myPos();
    if (!origin) {
      setSheet('<div class="h1">Finding you…</div><div class="sub">Allow location, or tap “My location” above to pick a start point.</div>', { flat: true });
      startGeo();
      return;
    }
    const coords = [origin].concat(plan.stops.map((s) => [s.lng, s.lat]), [[plan.to.lng, plan.to.lat]]);
    if (routeAbort) routeAbort.abort();
    routeAbort = new AbortController();
    const sig = routeAbort.signal;
    routes = { car: null, bike: null, foot: null };
    setSheet('<div class="h1">Plotting route…</div><div class="sub">' + esc(plan.to.name) + '</div>', { flat: true });
    const alts = coords.length === 2;
    const jobs = ['car', 'bike', 'foot'].map((r) => osrm(r, coords, alts && r === 'car', sig).then((x) => { routes[r] = x; }).catch((e) => { if (e.name !== 'AbortError') routes[r] = []; }));
    // Show the car result as soon as it lands.
    jobs[0].then(() => { if (!sig.aborted) { selRoute = 0; drawRoutes(); renderRouteCard(); fitRoute(); } });
    await Promise.all(jobs);
    if (sig.aborted) return;
    drawRoutes(); renderRouteCard(); fitRoute();
  }
  function modeObj(id) { return MODES.find((m) => m.id === (id || settings.mode)) || MODES[0]; }
  function curRoutes(modeId) { return routes[modeObj(modeId).router] || []; }
  function curRoute() { const r = curRoutes(); return r[selRoute] || r[0] || null; }
  function departTime() { return plan.leaveAt || new Date(); }

  function drawRoutes() {
    const src = map.getSource('rt');
    if (!src) return;
    const list = curRoutes();
    const feats = list.map((r, i) => ({ type: 'Feature', properties: { i, sel: i === selRoute }, geometry: r.geometry }));
    feats.sort((a, b) => a.properties.sel - b.properties.sel);
    src.setData({ type: 'FeatureCollection', features: feats });
  }
  function fitRoute() {
    const r = curRoute();
    if (!r) return;
    const b = new maplibregl.LngLatBounds();
    r.geometry.coordinates.forEach((c) => b.extend(c));
    const top = $('planner').getBoundingClientRect().bottom + 20;
    const bottom = Math.min(innerHeight * 0.55, sheet.getBoundingClientRect().height + 30);
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    map.fitBounds(b, { padding: { top, bottom, left: 50, right: 90 }, maxZoom: 16.5, duration: 900, pitch: 0, bearing: 0 });
  }
  function mainRoad(route) {
    const by = {};
    route.legs.forEach((l) => l.steps.forEach((s) => { const n = s.name || s.ref; if (n) by[n] = (by[n] || 0) + s.distance; }));
    const top = Object.entries(by).sort((a, b) => b[1] - a[1])[0];
    return top ? top[0] : '';
  }
  function routeTime(route, modeId, date) { return route.duration * trafficFactor(date, modeObj(modeId).id); }

  function renderRouteCard() {
    if (ui !== 'plan') return;
    const date = departTime();
    const modes = MODES.map((m) => {
      const r = (routes[m.router] || [])[0];
      const t = r ? fmtDur(routeTime(r, m.id, date)) : routes[m.router] ? '—' : '…';
      return '<button class="mode' + (m.id === settings.mode ? ' on' : '') + '" data-act="mode:' + m.id + '"><b>' + t + '</b>' + m.label + '</button>';
    }).join('');
    const list = curRoutes();
    const r = curRoute();
    if (!r) {
      const pending = routes[modeObj().router] === null;
      setSheet('<div class="modes">' + modes + '</div>' + (pending ? '<div class="sub" style="margin-top:12px">Plotting route…</div>' :
        '<div class="sub" style="margin-top:12px">No route found for this mode. The routing service may be busy, or there is no road connection.</div><div class="row"><button class="btn" data-act="retry">Try again</button></div>'), { flat: true });
      return;
    }
    const m = modeObj();
    const f = trafficFactor(date, m.id);
    const t = routeTime(r, m.id, date);
    const arrive = new Date(date.getTime() + t * 1000);
    const via = mainRoad(r);
    const traffic = (m.id === 'car' || m.id === 'two') && settings.traffic
      ? '<div class="meta">' + starsHTML(heatLevel(f)) + ' Typical traffic for ' + date.toLocaleDateString([], { weekday: 'short' }) + ' ' + fmtClock(date) + '. Empty roads: ' + fmtDur(r.duration) + '.</div>' : '';
    const alts = list.length > 1 ? '<div class="alts">' + list.map((x, i) => '<button class="alt' + (i === selRoute ? ' on' : '') + '" data-act="alt:' + i + '">Route ' + (i + 1) + ' · ' + fmtDur(routeTime(x, m.id, date)) + ' · ' + fmtDist(x.distance) + '</button>').join('') + '</div>' : '';
    const steps = [];
    r.legs.forEach((l) => l.steps.forEach((s) => steps.push(s)));
    const stepsHTML = steps.map((s) => '<div class="step"><div class="ic">' + arrowSVG(s.maneuver) + '</div><div class="tx">' + esc(instruction(s)) + '</div><div class="dd">' + (s.distance > 0 ? fmtDist(s.distance) : '') + '</div></div>').join('');
    const origin = plan.from ? [plan.from.lng, plan.from.lat] : myPos();
    const gmUrl = 'https://www.google.com/maps/dir/?api=1&origin=' + origin[1].toFixed(6) + ',' + origin[0].toFixed(6) + '&destination=' + plan.to.lat.toFixed(6) + ',' + plan.to.lng.toFixed(6) +
      (plan.stops.length ? '&waypoints=' + encodeURIComponent(plan.stops.map((s) => s.lat.toFixed(6) + ',' + s.lng.toFixed(6)).join('|')) : '') + '&travelmode=' + m.gm;
    setSheet(
      '<div class="modes">' + modes + '</div>' +
      '<div class="bigtime"><b>' + fmtDur(t) + '</b><span>' + fmtDist(r.distance) + '</span></div>' +
      '<div class="meta">Arrive ' + fmtClock(arrive) + (via ? ' · via ' + esc(via) : '') + '</div>' + traffic + alts +
      '<div class="row"><button class="btn primary" data-act="drive"><svg viewBox="0 0 24 24"><path d="M12 2 4.5 20.3l.7.7L12 18l6.8 3 .7-.7z"/></svg>Start</button>' +
      '<button class="btn small" data-act="preview">Preview</button><button class="btn small" data-act="steps">Steps</button></div>' +
      '<div class="row"><a class="btn small" style="flex:1" href="' + gmUrl + '" target="_blank" rel="noopener">Check live traffic in Google Maps</a></div>' +
      '<div class="more"><div class="steps">' + stepsHTML + '</div>' +
      '<div class="note">Times are estimates: road travel time from OpenStreetMap routing, adjusted for typical Chennai traffic at that hour. For live traffic, use the Google Maps button.</div></div>'
    );
  }

  // ---------- instructions ----------
  const DIRS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  function instruction(s) {
    const m = s.maneuver, mod = m.modifier || '', name = s.name || s.ref || '';
    const onto = name ? ' onto ' + name : '';
    const lr = mod.includes('left') ? 'left' : 'right';
    switch (m.type) {
      case 'depart': return 'Head ' + DIRS[Math.round((m.bearing_after || 0) / 45) % 8] + (name ? ' on ' + name : '');
      case 'arrive': return 'Arrive at your destination';
      case 'roundabout': case 'rotary': return 'At the roundabout, take exit ' + (m.exit || 1) + onto;
      case 'roundabout turn': return 'At the roundabout, turn ' + lr + onto;
      case 'exit roundabout': case 'exit rotary': return 'Exit the roundabout' + onto;
      case 'merge': return 'Merge ' + lr + onto;
      case 'on ramp': return 'Take the ramp on the ' + lr + onto;
      case 'off ramp': return 'Take the exit on the ' + lr + onto;
      case 'fork': return 'Keep ' + lr + ' at the fork' + onto;
      case 'end of road': return 'At the end of the road, turn ' + lr + onto;
      case 'new name': return 'Continue' + onto;
      case 'continue': return (mod && mod !== 'straight' ? 'Keep ' + mod.replace('slight ', '') : 'Continue straight') + onto;
      default:
        if (mod === 'uturn') return 'Make a U-turn' + onto;
        if (mod === 'straight') return 'Go straight' + onto;
        return 'Turn ' + (mod || 'ahead') + onto;
    }
  }
  const ARROWS = {
    straight: 'M11 21V8H7l5-5.5L17 8h-4v13z',
    slight: 'M7.5 21v-6.2c0-1.9.8-3.4 2.1-4.7l4.3-4.2H10.4V3.8H18v7.6h-2.1V7.4l-4.3 4.2c-.9.9-1.9 1.9-1.9 3.2V21z',
    turn: 'M6 21v-8a4 4 0 0 1 4-4h6.5V5.5L21.5 10l-5 4.5V11H10a2 2 0 0 0-2 2v8z',
    sharp: 'M6.5 21V8.5a4.5 4.5 0 0 1 8-2.9l3.6 4.4.6-3.6 2 .3-1.1 7.1-7.1-1 .3-2 3.7.5-3.6-4.4A2.5 2.5 0 0 0 8.5 8.5V21z',
    uturn: 'M15 21V9a3 3 0 0 0-6 0v5h3.2L8 19l-4.2-5H7V9a5 5 0 0 1 10 0v12z',
    round: 'M12 4a6 6 0 0 1 5.9 5h2.1l-3 3.6L14 9h1.8A4 4 0 1 0 13 14.8V21h-2v-6.2A6 6 0 0 1 12 4z',
    arrive: 'M6 3.5h1.8V21H6zM8.5 4h10l-2.5 4 2.5 4h-10z',
    merge: 'M7 21v-5.5c0-1.6.6-3 1.7-4.1L13 7.1V10h2V3.8H8.8v2h2.8L7.3 10C5.8 11.5 5 13.4 5 15.5V21zm10 0h2v-6l-3.3-3.3-1.4 1.4L17 15.9z'
  };
  function arrowSVG(m) {
    const t = m.type, mod = m.modifier || 'straight';
    let p = ARROWS.straight, flip = mod.includes('left');
    if (t === 'arrive') { p = ARROWS.arrive; flip = false; }
    else if (/roundabout|rotary/.test(t)) { p = ARROWS.round; flip = false; }
    else if (t === 'merge') p = ARROWS.merge;
    else if (mod === 'uturn') { p = ARROWS.uturn; flip = false; }
    else if (mod.startsWith('sharp')) p = ARROWS.sharp;
    else if (mod.startsWith('slight') || t === 'fork' || /ramp/.test(t)) p = ARROWS.slight;
    else if (mod === 'left' || mod === 'right') p = ARROWS.turn;
    return '<svg viewBox="0 0 24 24"' + (flip ? ' style="transform:scaleX(-1)"' : '') + '><path d="' + p + '"/></svg>';
  }

  // ---------- drive mode ----------
  function buildNav(route, modeId) {
    const coords = route.geometry.coordinates;
    const cum = [0];
    for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + hav(coords[i - 1], coords[i]));
    const total = cum[cum.length - 1] || 1;
    const steps = [];
    let acc = 0;
    route.legs.forEach((l) => l.steps.forEach((s) => { steps.push({ s, at: acc }); acc += s.distance; }));
    const scale = acc > 0 ? total / acc : 1;
    steps.forEach((x) => { x.at *= scale; });
    return { route, coords, cum, total, steps, mode: modeId, idx: 0, along: 0, spoken: {}, offCount: 0, lastReroute: 0, follow: true, start: Date.now(), startDist: total, factor: trafficFactor(new Date(), modeId) };
  }
  function project(n, p) {
    const lat0 = rad(p[1]), kx = Math.cos(lat0) * 111320, ky = 110540;
    let best = { d: Infinity, i: 0, t: 0 };
    const scan = (a, b) => {
      for (let i = a; i < b; i++) {
        const A = n.coords[i], B = n.coords[i + 1];
        const ax = (A[0] - p[0]) * kx, ay = (A[1] - p[1]) * ky, bx = (B[0] - p[0]) * kx, by = (B[1] - p[1]) * ky;
        const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
        let t = L ? -(ax * dx + ay * dy) / L : 0;
        t = Math.max(0, Math.min(1, t));
        const x = ax + t * dx, y = ay + t * dy, d = Math.sqrt(x * x + y * y);
        if (d < best.d) best = { d, i, t };
      }
    };
    const last = n.coords.length - 1;
    scan(Math.max(0, n.idx - 5), Math.min(last, n.idx + 300));
    if (best.d > 80) scan(0, last);
    const A = n.coords[best.i], B = n.coords[best.i + 1] || A;
    return { off: best.d, i: best.i, along: n.cum[best.i] + best.t * (n.cum[best.i + 1] - n.cum[best.i] || 0), pt: [A[0] + (B[0] - A[0]) * best.t, A[1] + (B[1] - A[1]) * best.t] };
  }
  function pointAt(n, d) {
    let lo = 0, hi = n.cum.length - 1;
    while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (n.cum[mid] <= d) lo = mid; else hi = mid; }
    const A = n.coords[lo], B = n.coords[hi] || A, seg = n.cum[hi] - n.cum[lo] || 1, t = Math.max(0, Math.min(1, (d - n.cum[lo]) / seg));
    return { pt: [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t], brg: bearing(A, B) };
  }

  async function startDrive(simulate) {
    const r = curRoute();
    if (!r) return;
    if (!simulate) {
      if (!me) { toast('Turn on location to start. Preview works without it.'); startGeo(); return; }
      enableCompass();
      if (plan.from && hav([plan.from.lng, plan.from.lat], myPos()) > 150) {
        toast('Routing from where you are now');
        plan.from = null; renderPlanner();
        await computeRoutes();
        if (!curRoute()) return;
      }
    }
    primeVoice();
    nav = buildNav(curRoute(), settings.mode);
    ui = 'drive';
    closeSearch();
    $('top').hidden = true; $('planner').hidden = true; $('fabs').hidden = true; sheet.hidden = true; syncSheetH();
    $('hud').hidden = false; $('recenterBtn').hidden = true;
    if (markers.origin) markers.origin.remove();
    map.setPadding({ top: Math.round(innerHeight * 0.38), bottom: 90, left: 0, right: 0 });
    renderMute();
    $('destName').textContent = plan.to ? plan.to.name : '';
    requestWake();
    const m = modeObj(nav.mode);
    speak('Starting route to ' + plan.to.name + '. ' + spokenDur(nav.route.duration * nav.factor) + '.');
    if (simulate) {
      const v = Math.max(4, Math.min(30, r.distance / r.duration)) * 4;
      nav.sim = { d: 0, v, timer: setInterval(() => {
        nav.sim.d = Math.min(nav.total, nav.sim.d + v * 0.25);
        const a = pointAt(nav, nav.sim.d);
        const p = { lng: a.pt[0], lat: a.pt[1], heading: a.brg, speed: v / 4, acc: 5, t: Date.now() };
        meMarker.setLngLat(a.pt).setRotation(a.brg);
        if (!meMarker._map) meMarker.addTo(map);
        onNavPosition(p);
      }, 250) };
    } else {
      onNavPosition(me);
    }
    void m;
  }

  function onNavPosition(p) {
    const n = nav;
    if (!n) return;
    const pr = project(n, [p.lng, p.lat]);
    n.idx = pr.i;
    n.along = Math.max(n.along - 30, pr.along);
    // off-route check (real GPS only)
    const tol = Math.max(45, (p.acc || 10) * 1.5);
    if (!n.sim && pr.off > tol) n.offCount++; else n.offCount = 0;
    if (!n.sim && n.offCount >= 3 && Date.now() - n.lastReroute > 10000) { reroute(p); }
    const remaining = Math.max(0, n.total - n.along);
    const remTime = n.route.duration * n.factor * (remaining / n.total);
    // next maneuver
    let k = n.steps.findIndex((x) => x.at > n.along + 3);
    if (k < 0) k = n.steps.length - 1;
    const next = n.steps[k];
    const distNext = Math.max(0, next.at - n.along);
    $('turnIcon').innerHTML = arrowSVG(next.s.maneuver);
    $('turnDist').textContent = next.s.maneuver.type === 'arrive' && distNext < 30 ? 'Arriving' : fmtDist(distNext);
    $('turnRoad').textContent = shortInstr(next.s);
    const after = n.steps[k + 1];
    if (after && after.at - next.at < 160 && next.s.maneuver.type !== 'arrive') { $('thenBox').hidden = false; $('thenIcon').innerHTML = arrowSVG(after.s.maneuver); } else $('thenBox').hidden = true;
    // voice
    const th = modeObj(n.mode).voice;
    const say = (tag, txt) => { const key = k + tag; if (!n.spoken[key]) { n.spoken[key] = 1; speak(txt); } };
    if (next.s.maneuver.type === 'arrive') { if (distNext < th[1] && distNext > th[2]) say('n', 'Your destination is ahead'); }
    else if (distNext <= th[2] + 5) say('z', instruction(next.s));
    else if (distNext <= th[1]) say('n', 'In ' + spokenDist(distNext) + ', ' + lowerFirst(instruction(next.s)));
    else if (distNext <= th[0] && distNext > th[1] * 1.6) say('f', 'In ' + spokenDist(distNext) + ', ' + lowerFirst(instruction(next.s)));
    // HUD numbers
    const speedK = Math.max(0, Math.round((p.speed || 0) * 3.6));
    $('speedVal').textContent = speedK;
    $('heat').innerHTML = starsHTML(heatLevel(trafficFactor(new Date(), n.mode)));
    $('progBar').style.width = Math.min(100, (n.along / n.total) * 100).toFixed(1) + '%';
    $('timeBar').style.width = Math.min(100, (remTime / Math.max(1, n.route.duration * n.factor)) * 100).toFixed(1) + '%';
    $('remDistBig').textContent = fmtDist(remaining);
    $('heading').textContent = p.heading != null ? ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(p.heading / 45) % 8] : '--';
    $('etaTime').textContent = fmtClock(new Date(Date.now() + remTime * 1000));
    $('remTime').textContent = fmtDur(remTime);
    $('remDist').textContent = fmtDist(remaining);
    // route ahead only
    const src = map.getSource('rt');
    if (src) src.setData({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { i: 0, sel: true }, geometry: { type: 'LineString', coordinates: [pr.pt].concat(n.coords.slice(pr.i + 1)) } }] });
    // camera
    if (n.follow) {
      const hd = p.heading != null ? p.heading : map.getBearing();
      const z = speedK > 70 ? 15.6 : speedK > 40 ? 16.2 : speedK > 15 ? 16.8 : 17.3;
      map.easeTo({ center: [p.lng, p.lat], bearing: hd, pitch: 58, zoom: z, duration: n.sim ? 240 : 900, easing: (t) => t });
    }
    if (remaining < 25 || (pr.i >= n.coords.length - 2 && hav([p.lng, p.lat], n.coords[n.coords.length - 1]) < 30)) arrive();
  }
  const lowerFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);
  function shortInstr(s) {
    const name = s.name || s.ref;
    if (s.maneuver.type === 'arrive') return plan.to ? plan.to.name : 'Destination';
    if (/roundabout|rotary/.test(s.maneuver.type) && s.maneuver.exit) return 'Exit ' + s.maneuver.exit + (name ? ' · ' + name : '');
    return name || instruction(s);
  }
  function spokenDist(m) { return m >= 1000 ? (m / 1000).toFixed(1).replace('.0', '') + ' kilometres' : (Math.round(m / 50) * 50 || Math.round(m / 10) * 10) + ' metres'; }
  function spokenDur(s) { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? m + ' minutes' : Math.floor(m / 60) + ' hours ' + (m % 60) + ' minutes'; }

  async function reroute(p) {
    const n = nav;
    n.lastReroute = Date.now();
    n.offCount = 0;
    speak('Rerouting');
    try {
      const rs = await osrm(modeObj(n.mode).router, [[p.lng, p.lat], [plan.to.lng, plan.to.lat]], false);
      if (nav !== n || !rs || !rs[0]) return;
      const fresh = buildNav(rs[0], n.mode);
      fresh.spoken = {}; fresh.startDist = n.startDist; fresh.start = n.start;
      nav = fresh;
    } catch (e) { toast('Could not reroute. Keep going and I will try again.'); }
  }

  function arrive() {
    const n = nav;
    if (!n) return;
    const mins = fmtDur((Date.now() - n.start) / 1000);
    speak('You have arrived');
    $('missionSub').textContent = (plan.to ? plan.to.name + ' · ' : '') + (n.sim ? 'Preview finished' : 'Trip time ' + mins);
    $('mission').hidden = false;
    setTimeout(() => { $('mission').hidden = true; }, 3800);
    endDrive(true);
  }
  function endDrive(arrived) {
    if (!nav) return;
    if (nav.sim) clearInterval(nav.sim.timer);
    const wasSim = !!nav.sim;
    nav = null;
    if (window.speechSynthesis) speechSynthesis.cancel();
    releaseWake();
    $('hud').hidden = true;
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    map.easeTo({ pitch: settings.threeD ? 50 : 0, duration: 600 });
    if (wasSim) updateMeMarker();
    if (wasSim && !me) meMarker.remove();
    if (arrived && !wasSim) { exitPlan(); return; }
    ui = 'plan';
    $('planner').hidden = false; $('fabs').hidden = false;
    renderPlanner(); drawRoutes(); renderRouteCard(); fitRoute();
  }
  $('endBtn').addEventListener('click', () => endDrive(false));
  map.on('dragstart', () => { if (nav) { nav.follow = false; $('recenterBtn').hidden = false; } });
  $('recenterBtn').addEventListener('click', () => { if (nav) { nav.follow = true; $('recenterBtn').hidden = true; } });

  // voice
  let voiceReady = false;
  function primeVoice() {
    if (!window.speechSynthesis || voiceReady) return;
    try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); voiceReady = true; } catch (e) { /* no voice */ }
  }
  function speak(text) {
    if (!settings.voice || !window.speechSynthesis) return;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-IN'; u.rate = 1.02;
      speechSynthesis.speak(u);
    } catch (e) { /* ignore */ }
  }
  function renderMute() {
    $('muteIcon').innerHTML = settings.voice
      ? '<path d="M4 9h4l5-4v14l-5-4H4zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/>'
      : '<path d="M4 9h4l5-4v14l-5-4H4zm12.6.2 1.4-1.4 2 2 2-2 1.4 1.4-2 2 2 2-1.4 1.4-2-2-2 2-1.4-1.4 2-2z"/>';
  }
  $('muteBtn').addEventListener('click', () => { settings.voice = !settings.voice; save('settings', settings); renderMute(); if (!settings.voice && window.speechSynthesis) speechSynthesis.cancel(); });
  async function requestWake() { try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { wakeLock = null; } }
  function releaseWake() { try { if (wakeLock) wakeLock.release(); } catch (e) { /* ignore */ } wakeLock = null; }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && nav) requestWake(); });

  // ---------- fabs ----------
  $('locateBtn').addEventListener('click', () => {
    enableCompass();
    if (!me) { startGeo(); toast('Finding you…'); return; }
    map.flyTo({ center: [me.lng, me.lat], zoom: Math.max(map.getZoom(), 16), duration: 800 });
  });
  $('compassBtn').addEventListener('click', () => map.easeTo({ bearing: 0, pitch: settings.threeD ? 50 : 0, duration: 500 }));
  $('threeDBtn').addEventListener('click', () => { settings.threeD = !settings.threeD; restyle(); map.easeTo({ pitch: settings.threeD ? 55 : 0, duration: 700 }); });
  $('themeBtn').addEventListener('click', () => { settings.theme = settings.theme === 'day' ? 'night' : 'day'; restyle(); toast(settings.theme === 'day' ? 'Day map' : 'Night map', 1400); });
  $('threeDBtn').classList.toggle('on', settings.threeD);

  // ---------- menu ----------
  $('menuBtn').addEventListener('click', openMenu);
  $('menuClose').addEventListener('click', () => { $('menu').hidden = true; });
  function seg(name, opts, cur) { return '<div class="seg" data-seg="' + name + '">' + opts.map(([v, l]) => '<button data-v="' + v + '" class="' + (v === cur ? 'on' : '') + '">' + l + '</button>').join('') + '</div>'; }
  function sw(name, on) { return '<button class="switch' + (on ? ' on' : '') + '" data-sw="' + name + '" role="switch" aria-checked="' + on + '" aria-label="' + name + '"><i></i></button>'; }
  function openMenu() {
    closeSearch();
    const savedRows = saved.map((s, i) => '<div class="srow" style="padding-left:0;padding-right:0">' + blip(s.kind, 30) + '<button class="txt" data-mopen="s' + i + '" style="text-align:left"><div class="t">' + esc(s.name) + '</div><div class="s">' + esc(s.sub || '') + '</div></button><button class="iconbtn" data-mdel="' + s.id + '" aria-label="Delete ' + esc(s.name) + '">×</button></div>').join('') || '<div class="sub">Nothing saved yet. Open a place and tap Save.</div>';
    const recRows = recents.slice(0, 10).map((s, i) => '<div class="srow" style="padding-left:0;padding-right:0">' + blip(s.kind, 30) + '<button class="txt" data-mopen="r' + i + '" style="text-align:left"><div class="t">' + esc(s.name) + '</div><div class="s">' + esc(s.sub || '') + '</div></button></div>').join('') || '<div class="sub">No recent searches.</div>';
    $('menuBody').innerHTML =
      '<div class="msec"><h3>Saved places</h3>' + savedRows + '</div>' +
      '<div class="msec"><h3>Recent</h3>' + recRows + (recents.length ? '<div class="row"><button class="btn small" id="clearRecents">Clear recent</button></div>' : '') + '</div>' +
      '<div class="msec"><h3>Settings</h3>' +
      '<div class="set"><span>Map look</span>' + seg('theme', [['day', 'Day'], ['night', 'Night']], settings.theme) + '</div>' +
      '<div class="set"><span>Default travel</span>' + seg('mode', MODES.map((m) => [m.id, m.label.replace('2-Wheeler', '2W')]), settings.mode) + '</div>' +
      '<div class="set"><span>3D buildings</span>' + sw('threeD', settings.threeD) + '</div>' +
      '<div class="set"><span>Voice directions</span>' + sw('voice', settings.voice) + '</div>' +
      '<div class="set"><span>Traffic-adjusted times</span>' + sw('traffic', settings.traffic) + '</div></div>' +
      '<div class="msec"><h3>Backup saved places</h3><div class="sub" style="margin-bottom:8px">Saved places live only on this phone. Copy this text somewhere safe, or paste a backup and tap Import.</div>' +
      '<textarea id="backup" aria-label="Saved places backup">' + esc(JSON.stringify(saved)) + '</textarea><div class="row"><button class="btn small" id="copyBackup">Copy</button><button class="btn small" id="importBackup">Import</button></div></div>' +
      '<div class="msec"><h3>About</h3><div class="sub">Map tiles from OpenFreeMap. Map data © OpenStreetMap contributors. Search by Photon, routes by OSRM (FOSSGIS), nearby places from Overpass. Travel times are estimates adjusted for typical traffic; the Google Maps button shows live traffic.</div></div>';
    $('menu').hidden = false;
  }
  $('menuBody').addEventListener('click', (e) => {
    const t = e.target;
    const segBtn = t.closest('.seg button');
    if (segBtn) {
      const name = segBtn.parentElement.dataset.seg;
      settings[name] = segBtn.dataset.v;
      save('settings', settings);
      if (name === 'theme') restyle();
      if (name === 'mode' && ui === 'plan') { selRoute = 0; drawRoutes(); renderRouteCard(); }
      openMenu(); return;
    }
    const s = t.closest('[data-sw]');
    if (s) {
      const k = s.dataset.sw; settings[k] = !settings[k]; save('settings', settings);
      if (k === 'threeD') { restyle(); map.easeTo({ pitch: settings.threeD ? 55 : 0 }); }
      if (k === 'traffic' && ui === 'plan') renderRouteCard();
      openMenu(); return;
    }
    const o = t.closest('[data-mopen]');
    if (o) {
      const id = o.dataset.mopen; const pl = id[0] === 's' ? saved[+id.slice(1)] : recents[+id.slice(1)];
      $('menu').hidden = true;
      if (pl) { if (ui === 'plan') exitPlan(); showPlace(pl, true); }
      return;
    }
    const d = t.closest('[data-mdel]');
    if (d) { saved = saved.filter((x) => x.id !== d.dataset.mdel); save('saved', saved); openMenu(); if (ui === 'explore') renderExplore(); return; }
    if (t.id === 'clearRecents') { recents = []; save('recents', recents); openMenu(); return; }
    if (t.id === 'copyBackup') { copyText($('backup').value); return; }
    if (t.id === 'importBackup') {
      try {
        const arr = JSON.parse($('backup').value);
        if (!Array.isArray(arr)) throw new Error('not a list');
        const clean = arr.filter((x) => x && typeof x.lat === 'number' && typeof x.lng === 'number').map((x) => ({ id: String(x.id || uid()), name: String(x.name || 'Place').slice(0, 60), sub: String(x.sub || '').slice(0, 160), lat: x.lat, lng: x.lng, kind: window.WaypointIcons.kinds.includes(x.kind) ? x.kind : 'star', mine: true }));
        saved = clean; save('saved', saved); toast('Imported ' + clean.length + ' places'); openMenu(); if (ui === 'explore') renderExplore();
      } catch (err) { toast('That backup text could not be read'); }
    }
  });

  // ---------- boot ----------
  renderChips();
  renderExplore();
  startGeo();
  addEventListener('resize', () => { syncSheetH(); if (!$('suggest').hidden) sugTop(); });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  // Exposed for testing in the browser console.
  window.__waypoint = { map, get state() { return { ui, plan, routes, nav, settings, saved }; } };
})();
