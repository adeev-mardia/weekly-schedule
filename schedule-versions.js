// Schedule versions, shared by calendar.html and today.html.
//
// Data saved in Supabase (table schedule_store, row "main"):
// {
//   notes: { "<activity name>": "note text" },
//   versions: [
//     { id: "v1", name: "During driving classes", start: null,         schedule: { Monday: [ {name, cat, start, dur} ], ... } },
//     { id: "v2", name: "After driving classes",  start: "2027-01-20", schedule: { ... } }
//   ],
//   schedule: { ... },  // copy of the first version, kept for older copies of the site
//   weeks: {            // changes for one week only, keyed by that week's Monday
//     "2026-12-21": { removed: [ {day, name, start} ], added: [ {day, name, cat, start, dur} ] }
//   }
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

  function mondayOf(d) {
    const x = typeof d === "string" ? new Date(d + "T00:00:00") : d;
    return new Date(x.getFullYear(), x.getMonth(), x.getDate() - ((x.getDay() + 6) % 7));
  }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }

  // This week's own changes (or null). With create=true, makes an empty entry to edit.
  function weekEntry(state, when, create) {
    const key = dateKey(mondayOf(when));
    if (!state.weeks || typeof state.weeks !== "object") { if (!create) return null; state.weeks = {}; }
    if (!state.weeks[key] && create) state.weeks[key] = { removed: [], added: [] };
    const w = state.weeks[key];
    if (w) { if (!Array.isArray(w.removed)) w.removed = []; if (!Array.isArray(w.added)) w.added = []; }
    return w || null;
  }
  function weekHasChanges(state, when) {
    const w = weekEntry(state, when, false);
    return !!(w && (w.removed.length || w.added.length));
  }
  // Drop week changes older than 8 weeks, and empty ones.
  function pruneWeeks(state) {
    if (!state.weeks) return;
    const cutoff = dateKey(addDays(mondayOf(new Date()), -56));
    Object.keys(state.weeks).forEach(k => {
      const w = state.weeks[k];
      if (k < cutoff || !w || (!(w.removed || []).length && !(w.added || []).length)) delete state.weeks[k];
    });
  }
  const sameEv = (r, day, name, start) => r.day === day && r.name === name && Number(r.start) === Number(start);

  function dateKey(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  // Make sure state has a versions list. Returns true if it had to change anything.
  function normalize(state) {
    let changed = false;
    if (!state.notes) { state.notes = {}; changed = true; }
    if (!state.weeks || typeof state.weeks !== "object" || Array.isArray(state.weeks)) { state.weeks = {}; changed = true; }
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

  // The plan for one date, in three layers:
  //   1. the schedule version in use that day (source "schedule"),
  //   2. this week's own changes: some of those removed, some added (source "week"),
  //   3. one-off overrides from the table schedule_overrides {day, start_hour, end_hour, label, cat}:
  //      anything overlapping one is moved out (listed in displaced) and the override shows (source "override").
  // Each item: {name, cat, start, end, dur, source, ...}.
  function planFor(state, when, overrides) {
    const d = typeof when === "string" ? new Date(when + "T00:00:00") : when;
    const key = dateKey(d);
    const day = DAYS[(d.getDay() + 6) % 7];
    const v = versionFor(state, d);
    const wk = state ? weekEntry(state, d, false) : null;
    const removedByWeek = [];
    const base = ((v && v.schedule && v.schedule[day]) || [])
      .filter(ev => ev && typeof ev.start === "number" && typeof ev.dur === "number")
      .map(ev => ({ name: ev.name, cat: ev.cat, start: ev.start, end: ev.start + ev.dur, dur: ev.dur, source: "schedule" }))
      .filter(ev => {
        if (wk && wk.removed.some(r => sameEv(r, day, ev.name, ev.start))) { removedByWeek.push(ev); return false; }
        return true;
      })
      .concat(wk ? wk.added.map((a, idx) => ({ a, idx })).filter(x => x.a.day === day && typeof x.a.start === "number")
        .map(({ a, idx }) => ({ name: a.name, cat: a.cat, start: a.start, end: a.start + a.dur, dur: a.dur, source: "week", addedIndex: idx })) : []);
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
    return { day, key, version: v, items, displaced, removedByWeek };
  }

  window.ScheduleVersions = { planFor, mondayOf, addDays, weekEntry, weekHasChanges, pruneWeeks, sameEv,  DAYS, DEFAULT_NEXT_START, normalize, sortVersions, versionFor, nextVersionAfter, dateKey, emptyWeek, copy };
})();
