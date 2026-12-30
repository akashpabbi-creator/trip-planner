// Plan, one day at a time: the date strip (status dots, All days), the All days overview, the empty-day buttons and swipe between days.
// The day itself (head, stops, legs, foot) is still drawn by app.js; this module decides which day shows and draws the pieces around it.
// h is a bag of app helpers: { S, esc, ic, dayDate, fmtDay, today, schedule, dayItems, dayCost, money, checks, dayWeather }.

// "empty" (nothing on the day), "check" (a warning on the day, or a food stop with no veg options), or "planned".
export function dayStatus(h, i) {
  const d = h.S.trip.days[i];
  if (!d) return "empty";
  const items = h.dayItems(d.id);
  if (!items.length) return "empty";
  if (h.checks().some((c) => c.day === i && c.level !== "info")) return "check";
  if (items.some((it) => it.category === "food" && it.veg === "no")) return "check";
  return "planned";
}
const STATUS_TXT = { empty: "nothing planned", planned: "planned", check: "something to check" };

// Which day shows. A freshly opened trip lands on the linked day, else today during the trip, else Day 1.
export function selected(h) {
  const S = h.S, n = S.trip?.days?.length || 0;
  if (!n) return 0;
  if (S.scrollToday && S.items && S.tab === "plan") {
    const l = S.linkDay != null && S.linkDay < n ? S.linkDay : h.today();
    if (l >= 0) { S.stripDay = l; S.planAll = false; }
  }
  return Math.max(0, Math.min(S.stripDay || 0, n - 1));
}

export function stripHtml(h) {
  const S = h.S, t = S.trip;
  if (!t.days.length) return "";
  const ti = h.today();
  const act = selected(h);
  const all = `<button class="dchip all ${S.planAll ? "on" : ""}" data-action="planAll" aria-pressed="${!!S.planAll}" aria-label="All days"><small>View</small><b>All</b><span>${t.days.length} day${t.days.length === 1 ? "" : "s"}</span></button>`;
  return `<nav class="dstrip" aria-label="Days">${all}${t.days.map((d, i) => {
    const dt = h.dayDate(i);
    const st = dayStatus(h, i);
    const on = !S.planAll && i === act;
    return `<button class="dchip ${on ? "on" : ""} ${i === ti ? "today" : ""} st-${st}" data-action="dayJump" data-i="${i}" aria-pressed="${on}" aria-label="Day ${i + 1}${dt ? ", " + h.fmtDay(dt) : ""}, ${STATUS_TXT[st]}"><small>${i === ti ? "Today" : dt ? dt.toLocaleDateString(undefined, { weekday: "short" }) : "Day"}</small><b>${dt ? dt.getDate() : i + 1}</b><span>${h.esc(h.dayTown ? h.dayTown(i) : d.base || "")}</span>${h.wxShort ? h.wxShort(i) : ""}<i class="sdot" aria-hidden="true"></i></button>`;
  }).join("")}</nav>`;
}

// All days: one row per day (date, base city, summary, weather, drag handle). Tap a row to open that day; the three dots add or
// remove a day; hold the handle and drag to move the whole day. Empty days are in the warning colour.
export function overviewHtml(h) {
  const S = h.S, t = S.trip, ti = h.today();
  return `<div class="ov-list" id="ovList">${t.days.map((d, i) => {
    const sch = h.schedule(d.id);
    const dt = h.dayDate(i);
    const st = dayStatus(h, i);
    const cost = h.dayCost(d.id);
    const titles = sch.slice(0, 3).map((s) => h.esc(s.it.title || "Untitled")).join(" · ") + (sch.length > 3 ? ` · +${sch.length - 3}` : "");
    const head = d.title || (h.dayTown ? h.dayTown(i) : d.base) || "";
    const bks = h.dayBookings ? h.dayBookings(i) : [];
    const bkTxt = bks.map((r) => `${(h.bookingKinds?.[r.b.kind] || {}).label || "Booking"}${r.role === "in" ? " check-in" : r.role === "out" ? " check-out" : r.role === "land" ? " arrives" : ""}`).filter((x, k, arr) => arr.indexOf(x) === k).join(" · ");
    return `<div class="ov-item" data-day="${d.id}" data-i="${i}">
    <button class="ov-grip" type="button" aria-label="Move Day ${i + 1}: press and drag" title="Press and drag to move this day">${h.ic("grip")}</button>
    <button class="ov-row st-${st} ${i === ti ? "today" : ""}" data-action="dayJump" data-i="${i}" aria-label="Open Day ${i + 1}, ${STATUS_TXT[st]}">
      <span class="date-tile"><small>${dt ? dt.toLocaleDateString(undefined, { month: "short" }) : "Day"}</small><b>${dt ? dt.getDate() : i + 1}</b></span>
      <span class="ov-t"><b>Day ${i + 1}${head ? ` · ${h.esc(head)}` : ""}${i === ti ? ` <span class="tag today-tag">Today</span>` : ""}</b>
        <small class="${sch.length || bks.length ? "" : "ov-empty"}">${sch.length ? `${sch.length} stop${sch.length === 1 ? "" : "s"}${cost ? " · " + h.money(cost) : ""}${bks.length ? ` · ${bks.length} booking${bks.length === 1 ? "" : "s"}` : ""}${h.dayWeather(i) ? " ·" + h.dayWeather(i) : ""}` : bks.length ? `No stops yet · ${bks.length} booking${bks.length === 1 ? "" : "s"}${h.dayWeather(i) ? " ·" + h.dayWeather(i) : ""}` : "Nothing planned yet"}</small>
        ${titles || bkTxt ? `<small class="ov-stops">${titles || h.esc(bkTxt)}</small>` : ""}</span>
    </button>
    <button class="ov-more" type="button" data-action="editDay" data-id="${d.id}" aria-label="Day ${i + 1} options: add or remove a day" title="Add or remove a day">${h.ic("more")}</button>
    </div>`;
  }).join("")}</div>
  <div class="ov-add"><button type="button" class="btn-s" data-action="addDay">${h.ic("plus")} Add a day</button></div>
  ${h.backupDays ? h.backupDays() : ""}`;
}

// Google Maps directions for the whole day, in order (the one Maps button per day). Stops use their pin when they have one, done
// stops and rests are left out, and the travel mode is the day's (walking when every leg walks, transit when any leg is public
// transport, else driving). Google takes an origin, a destination and 9 stops between: a longer day is split into links that
// share the stop where one ends and the next begins, so no stop is dropped. Returns [] for a day with nothing to route.
const TRANSIT = new Set(["transit", "bus", "train", "ferry"]);
const MAX_PTS = 11; // origin + 9 waypoints + destination
export function dayMapsLinks(h, dayId) {
  const stops = h.schedule(dayId).map((s) => s.it).filter((it) => !it.rest && !it.done);
  const pts = stops.map((it) => {
    if (Number.isFinite(it.lat) && Number.isFinite(it.lng)) return `${it.lat},${it.lng}`;
    return [it.location || it.title, h.S.trip.destination].filter(Boolean).join(", ");
  });
  if (!pts.length) return [];
  const modes = stops.slice(1).map((s) => s.travel?.mode).filter(Boolean);
  const mode = navigator.onLine === false ? "driving" : modes.length && modes.every((m) => m === "walk") ? "walking" : modes.some((m) => TRANSIT.has(m)) ? "transit" : modes.length ? "driving" : "";
  const chunks = [];
  for (let from = 0; ; from += MAX_PTS - 1) {
    chunks.push(pts.slice(from, from + MAX_PTS));
    if (from + MAX_PTS >= pts.length) break;
  }
  return chunks.map((c, k) => {
    const q = new URLSearchParams({ api: "1", destination: c[c.length - 1] });
    if (c.length > 1) q.set("origin", c[0]);
    if (c.length > 2) q.set("waypoints", c.slice(1, -1).join("|"));
    if (mode) q.set("travelmode", mode);
    return { url: "https://www.google.com/maps/dir/?" + q.toString(), part: k + 1, of: chunks.length };
  });
}
export const dayMapsUrl = (h, dayId) => dayMapsLinks(h, dayId)[0]?.url || "";

// Sunset on day i, in minutes after midnight, from the weather saved with the trip. null when the day has none (the divider then stays out).
export function sunsetMin(h, i) {
  const t = String(h.S.trip?.weather?.days?.[i]?.sunset || "").match(/^(\d{1,2}):(\d{2})$/);
  return t ? +t[1] * 60 + +t[2] : null;
}

// Closed days written on a stop ("Closed Mondays", "Closed Mon-Wed", "Monday: Closed", "Mondays closed", "closed weekends"), checked against
// the date the stop is on. Returns "Mon" when the stop is on a day it is closed, else "". Whole day names only, right next to "closed";
// "not closed", "never closed", part-day ("closed Sunday evening", "closed after sunset") and "first Monday" wording never count.
// It only knows what a link or the guide wrote in the notes.
const DOW = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DOW_LABEL = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY = "(?:mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)s?\\b";
const ITEM = `(?:\\b${DAY}(?:\\s*(?:-|–|—|to|until|through)\\s*${DAY})?|\\bweekends?\\b)`;
const SPEC = `${ITEM}(?:\\s*(?:,|&|and|/)\\s*${ITEM})*`;
const AFTER = new RegExp(`\\bclosed\\b(?:\\s*:)?(?:\\s+on)?(?:\\s+every)?\\s+(${SPEC})(?!\\s*(?:evenings?|mornings?|afternoons?|nights?|lunch|dinner|at\\b|after|from|until|for|during|\\d))`, "gi");
const BEFORE = new RegExp(`(${SPEC})\\s*:?\\s*closed\\b`, "gi");
const dayNo = (w) => DOW.indexOf(w.slice(0, 3).toLowerCase());
function daysOf(spec) {
  const out = new Set();
  for (const m of spec.matchAll(new RegExp(`\\bweekends?\\b|\\b${DAY}(?:\\s*(?:-|–|—|to|until|through)\\s*${DAY})?`, "gi"))) {
    if (/^weekend/i.test(m[0])) { out.add(0); out.add(6); continue; }
    const ds = [...m[0].matchAll(new RegExp(`\\b${DAY}`, "gi"))].map((d) => dayNo(d[0]));
    if (ds.length === 2) for (let k = ds[0]; ; k = (k + 1) % 7) { out.add(k); if (k === ds[1]) break; }
    else out.add(ds[0]);
  }
  return out;
}
const negated = (text, at) => /\b(?:not|never|isn['’]t|aren['’]t|rarely|seldom|no longer)\s*$/i.test(text.slice(Math.max(0, at - 14), at));
// "Open daily except Monday": the days after "except" are closed days.
const EXCEPT = new RegExp(`\\bexcept(?:\\s+on)?\\s+(${SPEC})(?!\\s*(?:evenings?|mornings?|afternoons?|nights?|lunch|dinner|at\\b|after|from|until|for|during))`, "gi");
// "Open Tue-Sun", "Tuesday to Sunday 10am-6pm": a day range right after "open"/"hours", or at the start of a sentence and before a time,
// lists the open days. A wrong "Closed" is worse than none, so a day counts as closed only when the text names it nowhere else, and never
// when the text also says "daily". "Happy hour Mon-Fri 5-7pm", "Light show Fri-Sun 19:30" and "Mon-Wed 9-11 Nov" are not opening days.
const RANGE = `\\b${DAY}\\s*(?:-|–|—|to|until|through)\\s*${DAY}`;
const LIST = `(?:${ITEM}\\s*(?:,|&|and|/)\\s*)*${RANGE}(?:\\s*(?:,|&|and|/)\\s*${ITEM})*`;
const CLOCK = "\\s*[,:]?\\s*(?:from\\s+)?\\d{1,2}(?:[:.]\\d\\d)?\\s*(?:am|pm)?(?:\\s*(?:-|–|—|to)\\s*\\d{1,2}(?:[:.]\\d\\d)?\\s*(?:am|pm)?)?(?!\\s*(?:nights?|days?|\\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))";
const OPEN_RANGE = new RegExp(`\\b(?:opens?|(?:opening\\s+)?hours)\\b\\s*:?\\s*(?:from\\s+|on\\s+)?${LIST}|(?:^|[·.;|\\n]\\s*)${LIST}(?=${CLOCK})`, "gi");
const ALWAYS = /\b(?:daily|every\s*day|all\s+week|(?:7|seven)\s+days|24\s*(?:hours|hrs|\/\s*7))\b/i;
function openDays(text) {
  if (ALWAYS.test(text)) return null;
  if (![...text.matchAll(OPEN_RANGE)].some((m) => !negated(text, m.index))) return null;
  return daysOf(text.replace(BEFORE, " ").replace(AFTER, " "));
}
export function closedOn(it, date) {
  if (!date || isNaN(date)) return "";
  const text = [it.hours, it.notes].filter(Boolean).join(" · ");
  const today = date.getDay();
  for (const m of text.matchAll(EXCEPT)) if (!negated(text, m.index) && daysOf(m[1]).has(today) && /\bopen\b|\bdaily\b|\bevery\s*day\b/i.test(text.slice(Math.max(0, m.index - 40), m.index))) return DOW_LABEL[today];
  const open = openDays(text);
  if (open && !open.has(today)) return DOW_LABEL[today];
  for (const re of [AFTER, BEFORE]) {
    for (const m of text.matchAll(re)) {
      const at = m.index + (re === AFTER ? 0 : m[0].search(/closed/i));
      if (negated(text, at)) continue;
      if (daysOf(m[1]).has(today)) return DOW_LABEL[today];
    }
  }
  return "";
}

// Stops with a pin, in order: how many and the straight-line distance between them in km (for "4 stops · ~3.4 km").
export function routeInfo(h, dayId) {
  const pts = h.schedule(dayId).map((s) => s.it).filter((it) => !it.rest && Number.isFinite(it.lat) && Number.isFinite(it.lng));
  let km = 0;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1], b = pts[k], r = Math.PI / 180;
    const x = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
    km += 12742 * Math.asin(Math.sqrt(x));
  }
  return { n: pts.length, km };
}

// One day as plain text to send to a driver, a concierge or family: the date and town, where you sleep, every stop and booking in
// time order (with the booking reference) and the Google Maps route.
export function dayText(h, i) {
  const S = h.S, d = S.trip.days[i];
  if (!d) return "";
  const date = h.dayDate(i);
  const town = h.dayTown ? h.dayTown(i) : d.base || "";
  const head = [`Day ${i + 1}`, date ? h.fmtDay(date) : "", d.title || town].filter(Boolean).join(" · ");
  const ds = date ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}` : "";
  const lines = [head, S.trip.name ? S.trip.name : ""].filter(Boolean);
  const stay = ds ? (S.trip.bookings || []).find((b) => b.kind === "hotel" && String(b.start || "").slice(0, 10) <= ds && String(b.end || "").slice(0, 10) > ds) : null;
  if (stay) lines.push(`Staying at ${[stay.title, stay.address].filter(Boolean).join(", ")}${stay.ref ? ` (ref ${stay.ref})` : ""}`);
  lines.push("");
  const hm = (m) => h.fromMin(m);
  const rows = [];
  for (const s of h.schedule(d.id)) {
    const refs = (S.trip.bookings || []).filter((b) => b.itemId === s.it.id && b.ref).map((b) => b.ref).join(", "); // a booking linked to this stop shows on the stop
    rows.push({ at: s.start, text: `${hm(s.start)}  ${s.it.title || "Stop"}${s.it.rest ? "" : s.it.location && s.it.location !== s.it.title ? ` (${s.it.location})` : ""}${refs ? ` · ref ${refs}` : ""}` });
  }
  for (const r of h.dayBookings ? h.dayBookings(i) : []) {
    const b = r.b, kind = (h.bookingKinds?.[b.kind] || {}).label || "Booking";
    const what = r.role === "in" ? "Check-in" : r.role === "out" ? "Check-out" : r.role === "land" ? "Arrives" : kind;
    rows.push({ at: r.at ?? -1, text: `${r.at != null ? hm(r.at) : "  –  "}  ${what}: ${b.title || kind}${b.from || b.to ? ` (${[b.from, b.to].filter(Boolean).join(" → ")})` : ""}${b.ref ? ` · ref ${b.ref}` : ""}${b.address ? ` · ${b.address}` : ""}` });
  }
  rows.sort((a, b) => a.at - b.at);
  lines.push(...rows.map((r) => r.text));
  const links = dayMapsLinks(h, d.id);
  if (links.length) lines.push("", ...links.map((l) => (links.length > 1 ? `Route, part ${l.part} of ${l.of}: ` : "Route: ") + l.url));
  return lines.join("\n");
}

const CSS = `
.ov-item { display: flex; align-items: stretch; gap: 4px; position: relative; }
.ov-item .ov-row { flex: 1; min-width: 0; }
.ov-grip, .ov-more { flex: none; width: 36px; border: 0; background: none; color: var(--muted); display: grid; place-items: center; border-radius: 12px; touch-action: none; }
.ov-more { touch-action: auto; }
@media (pointer: coarse) { .ov-more { width: 44px; min-height: 44px; } }
.ov-grip { cursor: grab; }
.ov-grip .i, .ov-more .i { width: 20px; height: 20px; }
.ov-empty { color: var(--muted) !important; font-weight: 500; }
.ov-item.dragging { z-index: 30; }
.ov-item.dragging .ov-row { box-shadow: 0 12px 32px rgba(0,0,0,.28); transform: scale(1.02); }
.ov-item.drag-shift { transition: transform .15s; }
.ov-add { display: flex; justify-content: center; margin: 4px 0 18px; }
.ov-add .btn-s { border-style: dashed; min-height: 44px; padding: 0 18px; }
.dchip.drop { outline: 2px dashed var(--accent); outline-offset: 2px; }
.day-maps { display: inline-flex; align-items: center; gap: 6px; margin: 10px 0 0 56px; font-weight: 600; font-size: 13.5px; min-height: 44px; }
.day-add { margin: 12px 0 0 56px; }
.day-add .btn-s { min-height: 44px; padding: 0 18px; }
.day-empty .empty-links { display: flex; gap: 8px; flex-wrap: wrap; margin: 8px 0; }
.day-empty .waiting-row { display: block; width: 100%; text-align: left; margin-top: 8px; }
.tag.tobook { background: var(--tip-bg, #FFE2A8); color: var(--tip-ink, #3a2a00); }
.tag.booked { background: var(--booked-bg, #cfeedb); color: var(--booked-ink, #0f3d1f); }
.tag.clash { background: var(--warn-bg); color: var(--warn); }
.dchip .wxs { display: block; font-style: normal; font-size: 12px; color: var(--muted); font-weight: 600; }
.dchip.on .wxs { color: var(--accent-ink); opacity: .9; }
.dchip .wxs svg { width: 12px; height: 12px; vertical-align: -2px; margin-right: 2px; }
.sun-div { display: flex; align-items: center; gap: 10px; margin: 4px 0 6px; color: var(--warn); font-size: 12.5px; font-weight: 600; }
.sun-div::before, .sun-div::after { content: ""; flex: 1; border-top: 1px dashed color-mix(in srgb, var(--warn) 45%, transparent); }
.sun-div .i { width: 14px; height: 14px; }
.mini-route { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 48px; margin: 0 0 10px; padding: 0 14px; border-radius: 14px; border: 1px solid var(--line); background: var(--panel); color: var(--ink); font-size: 14px; text-align: left; }
.mini-route .i { width: 18px; height: 18px; flex: none; }
.mini-route span { flex: 1; min-width: 0; }
.mini-route b { color: var(--link); font-size: 13px; }
.mini-map { position: relative; isolation: isolate; height: 220px; margin: -2px 0 12px; border-radius: 14px; overflow: hidden; border: 1px solid var(--line); background: var(--accent-soft); }
.mini-map .mp-load { position: absolute; inset: 0; display: grid; place-items: center; padding: 16px; text-align: center; color: var(--muted); font-size: 13px; }
.hub-now { margin: 4px 0 0; font-size: 14px; display: flex; gap: 6px; align-items: center; }
.hub-now svg { width: 18px; height: 18px; }
.tz-note { margin: 4px 0 0; }
body.drop-day .dstrip { box-shadow: 0 0 0 2px var(--accent) inset; }
`;

// Hold the grip of an All days row, drag it up or down, let go: the whole day (and its stops) move to that place.
function dragDays(ctx) {
  const S = ctx.S;
  let d = null;
  document.addEventListener("pointerdown", (e) => {
    const g = e.target.closest?.(".ov-grip");
    if (!g || e.button > 0 || !S.planAll) return;
    const me = g.closest(".ov-item");
    const rows = [...document.querySelectorAll("#ovList .ov-item")];
    d = { me, rows, idx: rows.indexOf(me), to: rows.indexOf(me), y0: e.clientY, rects: rows.map((r) => r.getBoundingClientRect()), id: e.pointerId, ids: S.trip.days.map((y) => y.id) };
    try { g.setPointerCapture(e.pointerId); } catch {}
    S.dragging = true; // app.js waits with re-rendering until the drop
    me.classList.add("dragging");
    rows.forEach((r) => r !== me && r.classList.add("drag-shift"));
    navigator.vibrate?.(12);
    e.preventDefault();
  });
  document.addEventListener("pointermove", (e) => {
    if (!d) return;
    e.preventDefault();
    const dy = e.clientY - d.y0;
    d.me.style.transform = `translateY(${dy}px)`;
    const mid = d.rects[d.idx].top + d.rects[d.idx].height / 2 + dy;
    let to = d.idx;
    d.rects.forEach((r, k) => { if (k < d.idx && mid < r.top + r.height / 2) to = Math.min(to, k); if (k > d.idx && mid > r.top + r.height / 2) to = Math.max(to, k); });
    d.to = to;
    const hh = d.rects[d.idx].height + 8;
    d.rows.forEach((r, k) => { if (k !== d.idx) r.style.transform = d.to < d.idx && k >= d.to && k < d.idx ? `translateY(${hh}px)` : d.to > d.idx && k <= d.to && k > d.idx ? `translateY(${-hh}px)` : ""; });
  }, { passive: false });
  const end = (commit) => {
    if (!d) return;
    const x = d;
    d = null;
    S.dragging = false;
    x.rows.forEach((r) => { r.style.transform = ""; r.classList.remove("dragging", "drag-shift"); });
    const same = x.ids.join() === S.trip?.days.map((y) => y.id).join(); // the days changed under the finger: don't move the wrong one
    if (S.renderLater) { S.renderLater = false; ctx.render(); }
    if (commit && !same) return ctx.toast("The days just changed. Try that move again.");
    if (commit && x.to !== x.idx) ctx.moveDay(x.idx, x.to).catch((e) => { console.error(e); ctx.toast("Couldn't move that day."); });
  };
  document.addEventListener("pointerup", () => end(true));
  document.addEventListener("pointercancel", () => end(false));
}

export function init(ctx) {
  const S = ctx.S;
  document.head.append(Object.assign(document.createElement("style"), { id: "css-plan", textContent: CSS }));
  dragDays(ctx);
  ctx.action("planAll", () => {
    S.planAll = !S.planAll;
    ctx.render();
    window.scrollTo(0, 0);
  });
  // Swipe left or right on a phone to go to the next or previous day.
  let t0 = null;
  const skip = "input, textarea, select, .dstrip, .chips, .idea-chips, .dc-filters, .mp-chips, .bd-days, .ov-grip, .leaflet-container, .mp-wrap, .modal, dialog, [draggable=true], .leg-btn";
  const root = document.getElementById("app") || document.body;
  root.addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    t0 = e.touches.length === 1 && S.tab === "plan" && !S.planAll && S.trip && !e.target.closest?.(skip) ? { x: t.clientX, y: t.clientY, at: Date.now() } : null;
  }, { passive: true });
  root.addEventListener("touchend", (e) => {
    if (!t0) return;
    const t = e.changedTouches[0], dx = t.clientX - t0.x, dy = t.clientY - t0.y, dt = Date.now() - t0.at;
    t0 = null;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.8 || dt > 900) return;
    const n = S.trip?.days?.length || 0;
    const to = Math.max(0, Math.min(n - 1, (S.stripDay || 0) + (dx < 0 ? 1 : -1)));
    if (to === (S.stripDay || 0)) return;
    S.stripDay = to;
    ctx.render();
    window.scrollTo(0, 0);
  }, { passive: true });
  // Left and right arrow keys do the same on a keyboard (not while typing).
  document.addEventListener("keydown", (e) => {
    if (S.tab !== "plan" || S.planAll || !S.trip || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    if (document.querySelector("dialog[open]") || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable) return;
    const n = S.trip.days.length;
    const to = Math.max(0, Math.min(n - 1, (S.stripDay || 0) + (e.key === "ArrowRight" ? 1 : -1)));
    if (to === (S.stripDay || 0)) return;
    S.stripDay = to;
    ctx.render();
  });
}
