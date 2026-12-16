// Schedule versions, shared by calendar.html and today.html.
//
// Data saved in Supabase (table schedule_store, row "main"):
// {
//   notes: { "<activity name>": "note text" },
//   versions: [
//     { id: "v1", name: "During driving classes", start: null,         schedule: { Monday: [ {name, cat, start, dur} ], ... } },
//     { id: "v2", name: "After driving classes",  start: "2027-01-20", schedule: { ... } }
//   ],
//   schedule: { ... }   // copy of the first version, kept for older copies of the site
// }
//
// A version's start is a date (YYYY-MM-DD) in your own time zone, or null for "from the beginning".
// On any day, the version in use is the one with the latest start that is on or before that day.
(function () {
  const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

  // Used only once, when versions are first set up: when the second version starts.
  // After that, change the date on the Weekly Schedule page.
  const DEFAULT_NEXT_START = "2027-01-20";

  function emptyWeek() { const w = {}; DAYS.forEach(d => w[d] = []); return w; }
  function copy(x) { return JSON.parse(JSON.stringify(x)); }
  function fullWeek(s) { const w = emptyWeek(); DAYS.forEach(d => { if (s && Array.isArray(s[d])) w[d] = s[d]; }); return w; }

  function dateKey(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  // Make sure state has a versions list. Returns true if it had to change anything.
  function normalize(state) {
    let changed = false;
    if (!state.notes) { state.notes = {}; changed = true; }
    if (!Array.isArray(state.versions) || !state.versions.length) {
      const first = fullWeek(state.schedule);
      state.versions = [
        { id: "v1", name: "During driving classes", start: null, schedule: first },
        { id: "v2", name: "After driving classes", start: DEFAULT_NEXT_START, schedule: copy(first) }
      ];
      changed = true;
    }
    state.versions.forEach((v, i) => {
      if (!v.id) { v.id = "v" + (i + 1) + "_" + Date.now().toString(36); changed = true; }
      if (!v.schedule) { v.schedule = emptyWeek(); changed = true; }
      DAYS.forEach(d => { if (!Array.isArray(v.schedule[d])) { v.schedule[d] = []; changed = true; } });
      if (v.start === "") v.start = null;
    });
    sortVersions(state);
    state.schedule = state.versions[0].schedule;   // keep older pages working
    return changed;
  }

  function sortVersions(state) {
    state.versions.sort((a, b) => (a.start || "").localeCompare(b.start || ""));
  }

  // The version in use on a given date (Date object or YYYY-MM-DD).
  function versionFor(state, when) {
    const vs = (state && state.versions) || [];
    if (!vs.length) return state && state.schedule ? { id: "legacy", name: "", start: null, schedule: state.schedule } : null;
    const key = typeof when === "string" ? when : dateKey(when || new Date());
    let pick = null;
    vs.forEach(v => { if (!v.start || v.start <= key) { if (!pick || (v.start || "") >= (pick.start || "")) pick = v; } });
    return pick || vs.reduce((a, b) => ((a.start || "") <= (b.start || "") ? a : b));
  }

  // The next version that starts after a given date, if any.
  function nextVersionAfter(state, when) {
    const key = typeof when === "string" ? when : dateKey(when || new Date());
    return ((state && state.versions) || []).filter(v => v.start && v.start > key)
      .sort((a, b) => a.start.localeCompare(b.start))[0] || null;
  }

  // One-off overrides (table schedule_overrides): {day: "YYYY-MM-DD", start_hour, end_hour, label, cat}.
  // Returns the plan for one date: schedule items with anything overlapping an override removed,
  // plus the overrides themselves. Each item: {name, cat, start, end, dur, source, override}.
  function planFor(state, when, overrides) {
    const d = typeof when === "string" ? new Date(when + "T00:00:00") : when;
    const key = dateKey(d);
    const day = DAYS[(d.getDay() + 6) % 7];
    const v = versionFor(state, d);
    const base = ((v && v.schedule && v.schedule[day]) || [])
      .filter(ev => ev && typeof ev.start === "number" && typeof ev.dur === "number")
      .map(ev => ({ name: ev.name, cat: ev.cat, start: ev.start, end: ev.start + ev.dur, dur: ev.dur, source: "schedule" }));
    const ovs = (overrides || []).filter(o => o && o.day === key)
      .map(o => ({ name: o.label, cat: o.cat || "personal", start: Number(o.start_hour), end: Number(o.end_hour),
                   dur: Number(o.end_hour) - Number(o.start_hour), source: "override", override: o }));
    const displaced = [];
    const kept = base.filter(ev => {
      const hit = ovs.find(o => ev.start < o.end && ev.end > o.start);
      if (hit) { displaced.push({ ...ev, by: hit.name }); return false; }
      return true;
    });
    const items = kept.concat(ovs).sort((a, b) => a.start - b.start || a.end - b.end);
    return { day, key, version: v, items, displaced };
  }

  window.ScheduleVersions = { planFor,  DAYS, DEFAULT_NEXT_START, normalize, sortVersions, versionFor, nextVersionAfter, dateKey, emptyWeek, copy };
})();
