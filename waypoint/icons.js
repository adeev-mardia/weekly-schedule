// Waypoint markers, all original artwork drawn as inline SVG.
// Map markers are teardrop pins in a bright colour with a black glyph; lists use round badges.
(function () {
  // Each glyph is drawn in a 24x24 box centred at 12,12, filled with the current colour.
  const G = {
    food: '<path d="M8 4v6a2 2 0 0 0 2 2v8h1.6v-8a2 2 0 0 0 2-2V4h-1.3v5h-.9V4h-1.2v5h-.9V4z"/><path d="M16.5 4c-1.6 1-2.2 3-2.2 5.5V13h1.6v7h1.6V4z"/>',
    coffee: '<path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16v-1.6h1.5a.9.9 0 0 0 0-1.8H16z"/><rect x="7" y="4" width="1.6" height="3.5" rx=".8"/><rect x="10.2" y="4" width="1.6" height="3.5" rx=".8"/>',
    fuel: '<path d="M6 5h8v15H6zm1.6 1.6v4h4.8v-4z" fill-rule="evenodd"/><path d="M15 8l3 2.5V17a1.5 1.5 0 0 1-3 0v-3h-1v-1.6h2.6V17h.4v-5.7L14.6 9.4z"/>',
    ev: '<path d="M13.5 3 6 13.5h5L9.5 21 18 10h-5.2z"/>',
    atm: '<path d="M11.1 4h1.8v1.6c1.9.3 3.2 1.5 3.4 3.2h-2c-.2-.8-1-1.4-2.3-1.4-1.4 0-2.2.6-2.2 1.4 0 .9.8 1.2 2.6 1.6 2.4.5 4.1 1.3 4.1 3.4 0 1.8-1.4 3-3.6 3.3V19h-1.8v-1.9c-2.2-.3-3.6-1.6-3.7-3.5h2c.1 1 1.1 1.7 2.6 1.7 1.5 0 2.4-.6 2.4-1.5s-.8-1.3-2.7-1.7c-2.3-.5-3.9-1.3-3.9-3.3 0-1.7 1.3-2.9 3.3-3.2z"/>',
    hospital: '<path d="M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5z"/>',
    pharmacy: '<rect x="4.5" y="9" width="15" height="6" rx="3" transform="rotate(-40 12 12)"/>',
    gym: '<rect x="3" y="9" width="3" height="6" rx="1"/><rect x="18" y="9" width="3" height="6" rx="1"/><rect x="6" y="7" width="2.6" height="10" rx="1"/><rect x="15.4" y="7" width="2.6" height="10" rx="1"/><rect x="8.6" y="11" width="6.8" height="2"/>',
    parking: '<path d="M8 4h5a4.5 4.5 0 0 1 0 9h-2.6v7H8zm2.4 2.4v4.2H13a2.1 2.1 0 0 0 0-4.2z"/>',
    shop: '<path d="M5 8h14l-1.2 12H6.2z"/><path d="M9 9V7a3 3 0 0 1 6 0v2h-1.6V7a1.4 1.4 0 0 0-2.8 0v2z"/>',
    beach: '<path d="M4 12a8 8 0 0 1 16 0z"/><rect x="11.2" y="11" width="1.6" height="9"/><path d="M4 20h16v1.5H4z"/>',
    temple: '<path d="M12 3l2 3h-4zM9 7h6l1 3H8zM7 11h10l1 3H6zM5 15h14v5H5z"/>',
    home: '<path d="M12 4l8 7h-2.5v8h-4v-5h-3v5h-4v-8H4z"/>',
    work: '<path d="M9 6V5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5v1h4.5v12h-15V6zm1.6 0h2.8V5.2h-2.8z"/>',
    star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z"/>',
    flag: '<path d="M6 3.5h1.8V21H6z"/><path d="M8.5 4h10l-2.5 4 2.5 4h-10z"/>',
    pin: '<circle cx="12" cy="12" r="5"/>',
    school: '<path d="M12 5l10 5-10 5-10-5z"/><path d="M6 12.5v4c2 2 10 2 12 0v-4l-6 3z"/>',
    hotel: '<path d="M3 7h2v6h14a2 2 0 0 1 2 2v4h-2v-2H5v2H3z"/><circle cx="8" cy="10.5" r="2"/><path d="M11 9h6a2 2 0 0 1 2 2v1h-8z"/>',
    transit: '<path d="M9 3.5h6a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3zm-1 3v4h8v-4zm1 6.3a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zm6 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2z" fill-rule="evenodd"/><path d="M8 17l-2 3.5h2l1.2-2h5.6l1.2 2h2L16 17z"/>',
    place: '<circle cx="12" cy="12" r="4.5"/>'
  };

  // Marker colours per kind: hot pink for where you are going, teal for home, and so on.
  const C = {
    food: '#ff9a3d', coffee: '#e0a374', fuel: '#ffd23f', ev: '#3ddc84', atm: '#57d46d',
    hospital: '#ff5468', pharmacy: '#ff86b8', gym: '#a874ff', parking: '#4b93ff', shop: '#ffb5d0',
    beach: '#3fd3e3', temple: '#ffb347', home: '#1ec8cf', work: '#8f63ff', star: '#ffe14d',
    flag: '#ff2d87', pin: '#ff2d87', school: '#ffd166', hotel: '#a395ff', transit: '#6cc3ff', place: '#d4cde0'
  };
  const INK = '#141019';

  // Round badge: colour fill, thin black ring, black glyph.
  function blip(kind, size) {
    const k = G[kind] ? kind : 'place';
    const s = size || 34;
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s + '" viewBox="0 0 32 32" aria-hidden="true">' +
      '<circle cx="16" cy="16" r="14.6" fill="' + C[k] + '" stroke="' + INK + '" stroke-width="2"/>' +
      '<g transform="translate(5.2 5.2) scale(.9)" fill="' + INK + '">' + G[k] + '</g></svg>';
  }

  // Teardrop pin for the map: tip sits on the spot (use anchor "bottom").
  function pin(kind, size) {
    const k = G[kind] ? kind : 'place';
    const s = size || 36;
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + Math.round(s * 1.3) + '" viewBox="0 0 32 42" aria-hidden="true">' +
      '<path d="M16 41C10 32 2.5 25.5 2.5 16a13.5 13.5 0 0 1 27 0C29.5 25.5 22 32 16 41z" fill="' + C[k] + '" stroke="' + INK + '" stroke-width="2.4" stroke-linejoin="round"/>' +
      '<g transform="translate(6.4 6.4) scale(.8)" fill="' + INK + '">' + G[k] + '</g></svg>';
  }

  // Map an OSM key/value (from search results) to a marker kind.
  function kindFor(key, value) {
    const v = value || '';
    if (/restaurant|fast_food|food_court|biergarten|ice_cream/.test(v)) return 'food';
    if (/cafe|coffee/.test(v)) return 'coffee';
    if (v === 'fuel') return 'fuel';
    if (v === 'charging_station') return 'ev';
    if (v === 'atm' || v === 'bank') return 'atm';
    if (/hospital|clinic|doctors/.test(v)) return 'hospital';
    if (v === 'pharmacy' || v === 'chemist') return 'pharmacy';
    if (/fitness|sports_centre|gym/.test(v)) return 'gym';
    if (/parking/.test(v)) return 'parking';
    if (key === 'shop' || /mall|supermarket|marketplace/.test(v)) return 'shop';
    if (v === 'beach') return 'beach';
    if (v === 'place_of_worship') return 'temple';
    if (/school|college|university/.test(v)) return 'school';
    if (/hotel|hostel|guest_house/.test(v)) return 'hotel';
    if (/station|bus_stop|halt|aerodrome|terminal/.test(v) || key === 'railway' || key === 'public_transport') return 'transit';
    return 'place';
  }

  window.WaypointIcons = { blip, pin, kindFor, kinds: Object.keys(G), colors: C };
})();
