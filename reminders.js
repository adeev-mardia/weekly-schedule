// Reminders, shared by reminders.html, calendar.html and today.html.
//
// Table public.reminders (Supabase). Times are decimal hours in your own time zone: 14.5 = 2:30 PM.
//   title, note, remind_date (one-time: the day; repeating: first day, or null),
//   remind_time (null = any time that day), repeat: none | daily | weekdays | weekly,
//   repeat_days (weekly: 0 = Monday ... 6 = Sunday), end_date (repeating, optional),
//   completed (one-time), done_dates (repeating: days checked off), skipped_dates (repeating: days removed once),
//   important, deleted_at (deleted on the site), synced_at (set by Claude), updated_at.
// A reminder with no date, no time and no repeat is listed under "No time yet".
(function () {
  const LS_KEY = "adeev_reminders_v1";
  const WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  let sb = null, items = [], listeners = [], lastStatus = null;

  // ---------- helpers ----------
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  function key(d) { return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; }
  function parse(k) { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  const dow = (k) => (parse(k).getDay() + 6) % 7;
  const todayKey = () => key(new Date());
  const nowHour = () => { const n = new Date(); return n.getHours() + n.getMinutes() / 60; };
  function fmtTime(h) {
    if (h == null || h === "") return "";
    let t = Math.round(Number(h) * 60); t = ((t % 1440) + 1440) % 1440;
    const hh = Math.floor(t / 60), mm = t % 60, ap = hh >= 12 ? "PM" : "AM";
    let d = hh % 12; if (d === 0) d = 12;
    return `${d}:${String(mm).padStart(2, "0")} ${ap}`;
  }
  const toHHMM = (h) => { if (h == null) return ""; const t = Math.round(Number(h) * 60); return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };
  const fromHHMM = (s) => { if (!s) return null; const [h, m] = s.split(":").map(Number); return h + m / 60; };
  function dayDiff(k) { return Math.round((parse(k) - parse(todayKey())) / 86400000); }
  function fmtDay(k) {
    if (!k) return "";
    const d = dayDiff(k);
    if (d === 0) return "Today";
    if (d === 1) return "Tomorrow";
    if (d === -1) return "Yesterday";
    const x = parse(k);
    const thisYear = x.getFullYear() === new Date().getFullYear();
    return `${WD[(x.getDay() + 6) % 7]} ${x.getDate()} ${MON[x.getMonth()]}${thisYear ? "" : " " + x.getFullYear()}`;
  }
  const repeating = (r) => r.repeat && r.repeat !== "none";
  const noTime = (r) => !repeating(r) && !r.remind_date && r.remind_time == null;
  function weeklyDays(r) {
    const d = (r.repeat_days || []).map(Number).filter(n => n >= 0 && n < 7);
    if (d.length) return d;
    return [r.remind_date ? dow(r.remind_date) : dow(todayKey())];
  }
  function repeatLabel(r) {
    if (r.repeat === "daily") return "Every day";
    if (r.repeat === "weekdays") return "Weekdays";
    if (r.repeat === "weekly") { const d = weeklyDays(r).sort(); return d.length === 7 ? "Every day" : "Every " + d.map(i => WD[i]).join(", "); }
    return "";
  }
  function whenLabel(r) {
    if (repeating(r)) return [repeatLabel(r), fmtTime(r.remind_time)].filter(Boolean).join(" · ");
    if (noTime(r)) return "No time yet";
    return [fmtDay(r.remind_date), fmtTime(r.remind_time)].filter(Boolean).join(" · ");
  }

  // ---------- which days a reminder shows on ----------
  function appliesOn(r, k) {
    if (r.deleted_at) return false;
    if (!repeating(r)) return !!r.remind_date && r.remind_date === k;
    if (r.remind_date && k < r.remind_date) return false;
    if (r.end_date && k > r.end_date) return false;
    if ((r.skipped_dates || []).includes(k)) return false;
    const w = dow(k);
    if (r.repeat === "daily") return true;
    if (r.repeat === "weekdays") return w < 5;
    if (r.repeat === "weekly") return weeklyDays(r).includes(w);
    return false;
  }
  const isDone = (r, k) => repeating(r) ? (r.done_dates || []).includes(k) : !!r.completed;
  const sortVal = (h) => h == null ? -1 : Number(h);
  function occurrencesOn(date) {
    const k = typeof date === "string" ? date : key(date);
    return items.filter(r => appliesOn(r, k))
      .map(r => ({ r, key: k, time: r.remind_time == null ? null : Number(r.remind_time), done: isDone(r, k) }))
      .sort((a, b) => sortVal(a.time) - sortVal(b.time) || String(a.r.title).localeCompare(b.r.title));
  }
  // The next day a repeating reminder is due and not yet checked off, from a day onwards.
  function nextKey(r, fromKey, includeDone) {
    if (!repeating(r)) return r.remind_date || null;
    let d = parse(fromKey || todayKey());
    for (let i = 0; i < 400; i++, d = addDays(d, 1)) {
      const k = key(d);
      if (r.end_date && k > r.end_date) return null;
      if (appliesOn(r, k) && (includeDone || !isDone(r, k))) return k;
    }
    return null;
  }
  // Upcoming reminders, soonest first: [{r, key, time}], not checked off, from now on.
  function upcoming(limit, daysAhead) {
    const out = [], t = todayKey(), h = nowHour();
    let d = parse(t);
    for (let i = 0; i <= (daysAhead || 60) && out.length < 200; i++, d = addDays(d, 1)) {
      occurrencesOn(d).forEach(o => {
        if (o.done) return;
        if (o.key === t && o.time != null && o.time < h - 1e-6) return;
        out.push(o);
      });
    }
    return out.slice(0, limit || out.length);
  }

  // ---------- data ----------
  function emit() { listeners.forEach(fn => { try { fn(items); } catch (e) {} }); }
  function status(kind, text) { lastStatus = { kind, text }; listeners.forEach(fn => { if (fn.onStatus) try { fn.onStatus(kind, text); } catch (e) {} }); }
  function saveLocal() { try { localStorage.setItem(LS_KEY, JSON.stringify(items)); } catch (e) {} }
  function loadLocal() { try { const a = JSON.parse(localStorage.getItem(LS_KEY) || "[]"); if (Array.isArray(a)) items = a; } catch (e) {} }
  async function refresh() {
    if (!sb) return;
    try {
      const { data, error } = await sb.from("reminders").select("*").is("deleted_at", null)
        .order("remind_date", { ascending: true, nullsFirst: false }).order("remind_time", { ascending: true, nullsFirst: true }).order("sort_order");
      if (error) throw error;
      items = data || []; saveLocal(); status("ok", "Synced"); emit();
    } catch (e) { status("offline", "Offline"); }
  }
  function init(client, onChange, onStatus) {
    sb = client;
    if (onChange) { if (onStatus) onChange.onStatus = onStatus; listeners.push(onChange); }
    loadLocal(); emit();
    refresh();
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && !overlay.classList.contains("open")) refresh(); });
    window.addEventListener("online", refresh);
  }
  async function update(r, patch) {
    Object.assign(r, patch); saveLocal(); emit();
    if (String(r.id).startsWith("local-")) return;
    status("saving", "Saving");
    try { const { error } = await sb.from("reminders").update(patch).eq("id", r.id); if (error) throw error; status("ok", "Synced"); }
    catch (e) { status("offline", "Offline"); }
  }
  async function add(row) {
    const full = Object.assign({ title: "", note: "", remind_date: null, remind_time: null, repeat: "none", repeat_days: [], end_date: null,
      completed: false, done_dates: [], skipped_dates: [], important: false, sort_order: Date.now(), source: "site" }, row);
    status("saving", "Saving");
    try {
      const { data, error } = await sb.from("reminders").insert(full).select().single();
      if (error) throw error;
      items.push(data); saveLocal(); status("ok", "Synced"); emit(); return data;
    } catch (e) {
      const local = Object.assign({ id: "local-" + Date.now() }, full);
      items.push(local); saveLocal(); status("offline", "Offline, not saved"); emit(); return local;
    }
  }
  // Deleting keeps the row with a deleted mark, so Claude can see it was removed.
  async function remove(r) {
    items = items.filter(x => x !== r && x.id !== r.id); saveLocal(); emit();
    if (String(r.id).startsWith("local-")) return;
    status("saving", "Saving");
    try { const { error } = await sb.from("reminders").update({ deleted_at: new Date().toISOString() }).eq("id", r.id); if (error) throw error; status("ok", "Synced"); }
    catch (e) { status("offline", "Offline"); }
  }
  function toggle(r, k) {
    if (!repeating(r)) return update(r, { completed: !r.completed });
    const set = new Set(r.done_dates || []);
    set.has(k) ? set.delete(k) : set.add(k);
    return update(r, { done_dates: [...set].sort() });
  }
  function skipDay(r, k) {
    const set = new Set(r.skipped_dates || []); set.add(k);
    return update(r, { skipped_dates: [...set].sort() });
  }
  const byId = (id) => items.find(x => String(x.id) === String(id));

  // ---------- styles, bubble, editor and action sheet ----------
  const css = `
  .rm-bubble { display: inline-flex; align-items: center; gap: 7px; max-width: 100%; min-width: 0; cursor: pointer;
    background: rgba(255,206,84,0.13); border: 1px solid rgba(255,206,84,0.5); color: #ffe2a0;
    border-radius: 13px 13px 13px 4px; padding: 5px 7px 5px 10px; font-size: 13px; line-height: 1.25; font-weight: 500;
    box-shadow: 0 4px 14px rgba(0,0,0,0.25); -webkit-tap-highlight-color: transparent; text-align: left; font-family: inherit; }
  .rm-bubble:hover { background: rgba(255,206,84,0.2); }
  .rm-bubble .rm-ico { font-size: 12px; flex-shrink: 0; }
  .rm-bubble .rm-t { font-variant-numeric: tabular-nums; opacity: 0.8; flex-shrink: 0; font-size: 0.92em; }
  .rm-bubble .rm-x { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  .rm-bubble .rm-ck { width: 18px; height: 18px; border-radius: 50%; border: 1.6px solid rgba(255,226,160,0.7); flex-shrink: 0;
    display: inline-flex; align-items: center; justify-content: center; font-size: 11px; line-height: 1; color: transparent; margin-left: 2px; background: none; padding: 0; cursor: pointer; }
  .rm-bubble .rm-ck:hover { border-color: #ffe2a0; background: rgba(255,226,160,0.15); }
  .rm-bubble.done { opacity: 0.5; }
  .rm-bubble.done .rm-x { text-decoration: line-through; }
  .rm-bubble.done .rm-ck { background: #ffce54; border-color: #ffce54; color: #1b1b1f; }
  .rm-bubble.missed { border-color: rgba(255,107,107,0.7); }

  .rm-overlay { position: fixed; inset: 0; z-index: 1000; background: rgba(0,0,0,0.5); display: none; align-items: center; justify-content: center; padding: 16px; }
  .rm-overlay.open { display: flex; }
  .rm-sheet { width: 100%; max-width: 400px; max-height: calc(100vh - 32px); overflow-y: auto; background: #26262b; border: 1px solid #38383f; border-radius: 18px;
    padding: 18px; color: #e8e8ea; font-family: inherit; box-shadow: 0 20px 60px rgba(0,0,0,0.5); }
  .rm-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; gap: 10px; }
  .rm-head b { font-size: 17px; font-weight: 700; }
  .rm-close { background: none; border: none; color: #9a9aa2; font-size: 22px; cursor: pointer; line-height: 1; padding: 2px 6px; }
  .rm-sheet label { display: block; font-size: 12px; font-weight: 600; color: #9a9aa2; margin: 12px 0 6px; }
  .rm-sheet input, .rm-sheet select, .rm-sheet textarea { width: 100%; box-sizing: border-box; background: #2e2e34; border: 1px solid #38383f; border-radius: 10px;
    color: #e8e8ea; font: inherit; font-size: 15px; padding: 10px 11px; color-scheme: dark; }
  .rm-sheet textarea { min-height: 64px; resize: vertical; }
  .rm-sheet input:focus, .rm-sheet select:focus, .rm-sheet textarea:focus { outline: none; border-color: #ffce54; }
  .rm-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .rm-2 label { margin-top: 12px; }
  .rm-days { display: flex; gap: 5px; margin-top: 8px; }
  .rm-days button { flex: 1; padding: 8px 0; border-radius: 9px; border: 1px solid #38383f; background: #2e2e34; color: #9a9aa2; font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
  .rm-days button.on { background: rgba(255,206,84,0.18); border-color: #ffce54; color: #ffe2a0; }
  .rm-hint { font-size: 12px; color: #6f6f77; margin-top: 12px; line-height: 1.45; }
  .rm-actions { display: flex; gap: 8px; margin-top: 16px; }
  .rm-actions button, .rm-list button { flex: 1; min-height: 44px; border-radius: 11px; border: 1px solid #38383f; background: #2e2e34; color: #e8e8ea; font: inherit; font-size: 14.5px; font-weight: 600; cursor: pointer; }
  .rm-actions .rm-save { background: #ffce54; border-color: #ffce54; color: #1b1b1f; }
  .rm-actions .rm-del, .rm-list .rm-del { color: #ff6b6b; }
  .rm-list { display: flex; flex-direction: column; gap: 8px; margin-top: 6px; }
  .rm-list button { text-align: left; padding: 0 14px; }
  .rm-sub { color: #9a9aa2; font-size: 13.5px; margin: -8px 0 12px; }
  .rm-notes { font-size: 13.5px; color: #c9c9ce; white-space: pre-wrap; margin-bottom: 12px; line-height: 1.45; }
  .rm-err { color: #ff6b6b; font-size: 13px; margin-top: 10px; min-height: 0; }
  @media (max-width: 560px) { .rm-overlay { align-items: flex-end; padding: 0; } .rm-sheet { max-width: none; border-radius: 18px 18px 0 0; padding-bottom: calc(env(safe-area-inset-bottom) + 18px); } }
  `;
  const style = document.createElement("style"); style.textContent = css; document.head.appendChild(style);
  const overlay = document.createElement("div"); overlay.className = "rm-overlay";
  overlay.innerHTML = `<div class="rm-sheet" role="dialog" aria-modal="true"></div>`;
  const sheet = overlay.firstElementChild;
  const mount = () => { if (!overlay.isConnected) document.body.appendChild(overlay); };
  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);
  function close() { overlay.classList.remove("open"); sheet.innerHTML = ""; }
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && overlay.classList.contains("open")) close(); });

  // A small chat-bubble for one occurrence. Clicks are handled by bind().
  function bubble(o, opts) {
    opts = opts || {};
    const missed = !o.done && o.key < todayKey();
    const t = opts.hideTime ? "" : `<span class="rm-t">${o.time == null ? "Any time" : fmtTime(o.time)}</span>`;
    return `<span class="rm-bubble${o.done ? " done" : ""}${missed ? " missed" : ""}" data-rid="${esc(o.r.id)}" data-key="${o.key}" title="${esc(o.r.title)}${o.r.note ? " · " + esc(o.r.note) : ""}">`
      + `<span class="rm-ico">🔔</span>${t}<span class="rm-x">${esc(o.r.title)}</span>`
      + `<button type="button" class="rm-ck" aria-label="${o.done ? "Mark not done" : "Mark done"}">✓</button></span>`;
  }
  // Wire up every bubble inside a container: the circle checks it off, the rest opens the actions.
  function bind(container) {
    container.querySelectorAll(".rm-bubble[data-rid]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const r = byId(el.dataset.rid); if (!r) return;
        if (e.target.closest(".rm-ck")) toggle(r, el.dataset.key);
        else openActions(r, el.dataset.key);
      };
    });
  }

  function dayWord(k) { const f = fmtDay(k); return /^(Today|Tomorrow|Yesterday)$/.test(f) ? f.toLowerCase() : f; }
  function openActions(r, k) {
    const done = isDone(r, k), rep = repeating(r);
    const when = rep ? `${fmtDay(k)} · ${fmtTime(r.remind_time) || "any time"} · ${repeatLabel(r)}` : whenLabel(r);
    sheet.innerHTML = `
      <div class="rm-head"><b>🔔 ${esc(r.title)}</b><button class="rm-close" aria-label="Close">×</button></div>
      <div class="rm-sub">${esc(when)}</div>
      ${r.note && r.note.trim() ? `<div class="rm-notes">${esc(r.note)}</div>` : ""}
      <div class="rm-list">
        <button data-a="done">${done ? "↩︎  Mark not done" : "✓  Mark done" + (rep ? " for " + dayWord(k) : "")}</button>
        <button data-a="edit">✎  Edit</button>
        ${rep ? `<button data-a="skip">⤼  Remove just this day</button>` : ""}
        <button data-a="del" class="rm-del">🗑  Delete reminder${rep ? " (every day)" : ""}</button>
      </div>`;
    sheet.querySelector(".rm-close").onclick = close;
    sheet.querySelectorAll("[data-a]").forEach(b => b.onclick = () => {
      const a = b.dataset.a;
      if (a === "done") { toggle(r, k); close(); }
      else if (a === "edit") openEditor(r);
      else if (a === "skip") { skipDay(r, k); close(); }
      else if (a === "del") { if (confirm(`Delete the reminder "${r.title}"?`)) { remove(r); close(); } }
    });
    mount(); overlay.classList.add("open");
  }

  // Add or edit form. defaults: { date: "YYYY-MM-DD", time: 14.5 } for a new reminder.
  function openEditor(r, defaults) {
    const isNew = !r; defaults = defaults || {};
    const v = r ? Object.assign({}, r) : { title: "", note: "", remind_date: defaults.date || null, remind_time: defaults.time != null ? defaults.time : null,
      repeat: "none", repeat_days: [], end_date: null };
    let days = new Set(weeklyDays(v));
    sheet.innerHTML = `
      <div class="rm-head"><b>${isNew ? "New reminder" : "Edit reminder"}</b><button class="rm-close" aria-label="Close">×</button></div>
      <label for="rmText">Reminder</label>
      <input id="rmText" type="text" placeholder="e.g. Call Santhosh" value="${esc(v.title)}" autocomplete="off">
      <div class="rm-2">
        <div><label for="rmDate" id="rmDateLbl">Date</label><input id="rmDate" type="date" value="${v.remind_date || ""}"></div>
        <div><label for="rmTime">Time</label><input id="rmTime" type="time" step="300" value="${toHHMM(v.remind_time)}"></div>
      </div>
      <label for="rmRepeat">Repeat</label>
      <select id="rmRepeat">
        <option value="none">Once</option><option value="daily">Every day</option>
        <option value="weekdays">Weekdays (Mon to Fri)</option><option value="weekly">On certain days each week</option>
      </select>
      <div class="rm-days" id="rmDays">${WD.map((d, i) => `<button type="button" data-d="${i}">${d}</button>`).join("")}</div>
      <div id="rmEndWrap"><label for="rmEnd">Last day (optional)</label><input id="rmEnd" type="date" value="${v.end_date || ""}"></div>
      <label for="rmNote">Notes</label>
      <textarea id="rmNote" placeholder="Add a note">${esc(v.note || "")}</textarea>
      <div class="rm-hint">Leave the date and time empty to keep it under No time yet. This saves it on your site; to also get a message from Claude at this time, tell Claude in the chat.</div>
      <div class="rm-err" id="rmErr"></div>
      <div class="rm-actions">
        ${isNew ? "" : `<button type="button" class="rm-del" id="rmDel">Delete</button>`}
        <button type="button" id="rmCancel">Cancel</button>
        <button type="button" class="rm-save" id="rmSave">${isNew ? "Add" : "Save"}</button>
      </div>`;
    const $ = (id) => sheet.querySelector("#" + id);
    $("rmRepeat").value = v.repeat || "none";
    const sync = () => {
      const rep = $("rmRepeat").value;
      $("rmDays").style.display = rep === "weekly" ? "flex" : "none";
      $("rmEndWrap").style.display = rep === "none" ? "none" : "";
      $("rmDateLbl").textContent = rep === "none" ? "Date" : "Starts (optional)";
      sheet.querySelectorAll("#rmDays button").forEach(b => b.classList.toggle("on", days.has(Number(b.dataset.d))));
    };
    sheet.querySelectorAll("#rmDays button").forEach(b => b.onclick = () => { const d = Number(b.dataset.d); days.has(d) ? days.delete(d) : days.add(d); if (!days.size) days.add(d); sync(); });
    $("rmRepeat").onchange = sync; sync();
    sheet.querySelector(".rm-close").onclick = close;
    $("rmCancel").onclick = close;
    if ($("rmDel")) $("rmDel").onclick = () => { if (confirm(`Delete the reminder "${r.title}"?`)) { remove(r); close(); } };
    $("rmSave").onclick = async () => {
      const title = $("rmText").value.trim();
      if (!title) { $("rmErr").textContent = "Write what the reminder is."; $("rmText").focus(); return; }
      const rep = $("rmRepeat").value;
      let date = $("rmDate").value || null;
      const time = fromHHMM($("rmTime").value);
      if (rep === "none" && !date && time != null) date = todayKey();   // a time with no date means today
      const patch = { title, note: $("rmNote").value, remind_date: date, remind_time: time, repeat: rep,
        repeat_days: rep === "weekly" ? [...days].sort() : [], end_date: rep === "none" ? null : ($("rmEnd").value || null) };
      if (patch.end_date && patch.remind_date && patch.end_date < patch.remind_date) { $("rmErr").textContent = "The last day is before the start."; return; }
      close();
      if (isNew) await add(patch); else await update(r, patch);
    };
    mount(); overlay.classList.add("open");
    if (isNew) setTimeout(() => $("rmText") && $("rmText").focus(), 50);
  }

  window.Reminders = {
    init, refresh, all: () => items.slice(), byId, occurrencesOn, upcoming, nextKey, appliesOn, isDone, repeating, noTime,
    update, add, remove, toggle, skipDay, bubble, bind, openEditor, openActions, close,
    fmtTime, fmtDay, repeatLabel, whenLabel, dayDiff, todayKey, key, parse, addDays, toHHMM, fromHHMM, status: () => lastStatus,
  };
})();
