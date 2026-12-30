import { ic, wxIcon } from "./icons.js";
import { createStore } from "./store.js";
import { unfurl, extractUrl, sourceOf, BLOCKED } from "./unfurl.js";
import { analyse, locateAll, km, has, recommendMode, geocode, geocodeMany, isGenericStop, decidePin } from "./smart.js";
import { readLink } from "./linkinfo.js";
import { loadDestination, fetchWeather, fetchCurrent, GUIDE_V, goodCover, isIllus, illustrationUrl } from "./discover.js";
import * as mapMod from "./map.js";
import * as socialMod from "./social.js";
import * as searchMod from "./search.js";
import * as captureMod from "./capture.js";
import * as kitMod from "./kit.js";
import * as changesMod from "./changes.js";
import * as connectorMod from "./connector.js";
import * as bookingsMod from "./bookings.js";
import * as notesMod from "./notes.js";
import * as undoMod from "./undo.js";
import * as connUndoMod from "./connector-undo.js";
import * as shareMod from "./share.js";
import * as driveMod from "./drive.js";
import * as hubMod from "./trip-hub.js";
import * as planMod from "./plan.js";
import * as stopsMod from "./stops.js";
import * as askMod from "./ask.js";
import * as homeMod from "./home.js";
import { askDialog } from "./confirm.js";
import * as ideasMod from "./ideas.js";
import * as backupsMod from "./backups.js";
import * as todayMod from "./today.js";
import * as docsMod from "./docs.js";
import * as localMod from "./local.js";
import * as budgetMod from "./budget.js";
import * as offlineMod from "./offline.js";
import * as phrasesMod from "./phrases.js";
import * as shortcutsMod from "./shortcuts.js";
import { findDup, mergePatch, seenNote } from "./dedupe.js";
import { DEFAULT_PROFILE, profileOf, profileText, dayShape, vegTip, chooseMode, vegOk, vegLevel, placeScale } from "./profile.js";
window.__appStarted = true; // every file of this release has loaded

/* ---------------------------------------------------------------- constants */
const CATEGORIES = {
  sight: { label: "Sightseeing", icon: "<svg class=i aria-hidden=true><use href=icons.svg#landmark /></svg>" },
  activity: { label: "Activity", icon: "<svg class=i aria-hidden=true><use href=icons.svg#ticket /></svg>" },
  food: { label: "Food & drink", icon: "<svg class=i aria-hidden=true><use href=icons.svg#food /></svg>" },
  stay: { label: "Stay", icon: "<svg class=i aria-hidden=true><use href=icons.svg#hotel /></svg>" },
  shopping: { label: "Shopping", icon: "<svg class=i aria-hidden=true><use href=icons.svg#shop /></svg>" },
  nature: { label: "Nature", icon: "<svg class=i aria-hidden=true><use href=icons.svg#leaf /></svg>" },
  transport: { label: "Flights & tickets", icon: "<svg class=i aria-hidden=true><use href=icons.svg#ticket /></svg>" },
  other: { label: "Other", icon: "<svg class=i aria-hidden=true><use href=icons.svg#pushpin /></svg>" },
};
const MODES = {
  walk: { label: "Walk", icon: "<svg class=i aria-hidden=true><use href=icons.svg#walk /></svg>", gm: "walking" },
  transit: { label: "Public transport", icon: "<svg class=i aria-hidden=true><use href=icons.svg#train /></svg>", gm: "transit" },
  bus: { label: "Bus", icon: "<svg class=i aria-hidden=true><use href=icons.svg#bus /></svg>", gm: "transit" },
  train: { label: "Train", icon: "<svg class=i aria-hidden=true><use href=icons.svg#train /></svg>", gm: "transit" },
  car: { label: "Own car", icon: "<svg class=i aria-hidden=true><use href=icons.svg#car /></svg>", gm: "driving" },
  rental: { label: "Rental / hired car", icon: "<svg class=i aria-hidden=true><use href=icons.svg#car /></svg>", gm: "driving" },
  taxi: { label: "Taxi / ride-share", icon: "<svg class=i aria-hidden=true><use href=icons.svg#car /></svg>", gm: "driving" },
  bike: { label: "Bike / scooter", icon: "<svg class=i aria-hidden=true><use href=icons.svg#bike /></svg>", gm: "bicycling" },
  ferry: { label: "Ferry / boat", icon: "<svg class=i aria-hidden=true><use href=icons.svg#ferry /></svg>", gm: "transit" },
  flight: { label: "Flight", icon: "<svg class=i aria-hidden=true><use href=icons.svg#flight /></svg>", gm: "" },
};
const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD", "THB", "JPY", "AUD", "CAD", "CHF", "IDR", "LKR", "MYR", "VND"];

/* -------------------------------------------------------------------- state */
const S = {
  store: null,
  me: null,
  trips: [],
  tripId: null,
  trip: null,
  items: [],
  activity: [],
  tab: localGet("tab") || "plan",
  busy: false,
  unsubs: [],
  flash: new Set(),
};
// Feature modules plug in through these registries (see ctx at the bottom).
const REG = { tabs: [], actions: {}, events: {}, slots: {}, costs: [] };
const emit = (name, ...args) => (REG.events[name] || []).forEach((fn) => { try { fn(...args); } catch (e) { console.error(name, e); } });
const slot = (name, ...args) => (REG.slots[name] || []).map((fn) => { try { return fn(...args) || ""; } catch (e) { console.error("slot " + name, e); return ""; } }).join("");
const $app = document.getElementById("app");
const $modal = document.getElementById("modal");
const $form = document.getElementById("modalForm");

function localGet(k) {
  try { return localStorage.getItem("tp-" + k); } catch { return null; }
}
function localSet(k, v) {
  try { localStorage.setItem("tp-" + k, v); } catch {}
}
// sessionStorage lasts while the app stays open (reloads, a trip in the background) and is gone once it is closed.
function sessionGet(k) {
  try { return sessionStorage.getItem("tp-" + k); } catch { return null; }
}
function sessionSet(k, v) {
  try { v ? sessionStorage.setItem("tp-" + k, v) : sessionStorage.removeItem("tp-" + k); } catch {}
}

/* ------------------------------------------------------------------ helpers */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "");
// Covers may also be our own generated illustration ("illus:coffee"), never an arbitrary data: URL.
const safeCover = (u) => (isIllus(u) ? u : safeUrl(u));
const coverSrc = (u) => (isIllus(u) ? illustrationUrl(u) : safeUrl(u));
const uid = () => Math.random().toString(36).slice(2, 9);
const firstName = (n) => String(n || "").split(/[\s@]/)[0];

function money(n, cur = S.trip?.currency || "INR") {
  const v = Number(n) || 0;
  try {
    return new Intl.NumberFormat(cur === "INR" ? "en-IN" : undefined, { style: "currency", currency: cur, maximumFractionDigits: v % 1 ? 2 : 0 }).format(v);
  } catch {
    return cur + " " + v.toLocaleString();
  }
}
function ago(ms) {
  if (!ms) return "";
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 45) return "just now";
  if (s < 3600) return Math.round(s / 60) + " min ago";
  if (s < 86400) return Math.round(s / 3600) + " h ago";
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
const stamp = (ms) =>
  new Date(ms).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
function dayDate(i) {
  if (!S.trip?.startDate) return null;
  const d = new Date(S.trip.startDate + "T00:00:00");
  d.setDate(d.getDate() + i);
  return d;
}
const fmtDay = (d) => (d ? d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) : "");
const toMin = (hhmm) => (/^\d{1,2}:\d{2}$/.test(hhmm || "") ? +hhmm.split(":")[0] * 60 + +hhmm.split(":")[1] : null);
const fromMin = (m) => {
  m = ((m % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60), mm = String(m % 60).padStart(2, "0");
  return `${h}:${mm}`;
};
const dur = (m) => (!m ? "" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? " " + (m % 60) + " min" : ""}`);
const nameOf = (email) => S.trip?.memberNames?.[email] || (email === S.me?.email ? S.me.name : firstName(email));
const who = (email) => (email === S.me?.email ? "You" : firstName(nameOf(email)));

function toast(msg, ms = 2600) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(t._h);
  t._h = setTimeout(() => (t.hidden = true), ms);
}
// Raw database errors never reach the screen. { text, gone }: gone = the thing was deleted by someone else.
function friendlyError(e) {
  const code = String(e?.code || "").toLowerCase().replace(/^firestore\//, ""), msg = String(e?.message || e || "");
  if (code === "not-found" || /\bNOT_FOUND\b|no entity to update|No document to update|not-found/i.test(msg)) return { text: "That stop was deleted by someone else.", gone: true };
  if (code === "permission-denied" || /permission[-_ ]denied|Missing or insufficient permissions/i.test(msg)) return { text: "You don't have permission to change that." };
  return { text: "Couldn't save. Check your connection and try again." };
}
function stampMe() {
  return { updatedBy: S.me.email, updatedByName: S.me.name, updatedAt: Date.now() };
}
// The Activity entry and the "last change" stamp are bookkeeping: they are queued and never held up a sheet closing.
// A failure still reaches the person through store.onWriteError, and the write itself stays queued.
function log(text) {
  if (!S.tripId) return;
  S.store.log(S.tripId, { at: Date.now(), by: S.me.email, byName: S.me.name, text }).catch((e) => console.error(e));
}
function touchTrip() {
  S.store.updateTrip(S.tripId, stampMe()).catch((e) => console.error(e));
}

/* ------------------------------------------------------------ derived data */
const dayItems = (dayId) => S.items.filter((i) => i.dayId === dayId).sort((a, b) => a.order - b.order);
const ideas = () => S.items.filter((i) => (!i.dayId || !S.trip.days.some((d) => d.id === i.dayId)) && !backupsMod.isBackup(S, i)).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));

// Works out a timeline for a day: fixed times win, otherwise previous end + travel time.
function schedule(dayId) {
  const day = S.trip.days.find((d) => d.id === dayId) || (S.trip.backupDays || []).find((d) => d.id === dayId);
  let clock = toMin(day?.startTime) ?? 9 * 60;
  return dayItems(dayId).map((it, idx) => {
    const travel = idx > 0 || it.travel?.fromPrevDay ? Number(it.travel?.minutes) || 0 : 0;
    const fixed = toMin(it.time);
    // Estimated starts are shown to the nearest 5 minutes (12:27 reads as 12:25); a time somebody typed, and the day's own start, stay exact.
    const start = fixed ?? (idx === 0 && !travel ? clock : Math.round((clock + travel) / 5) * 5);
    const clash = fixed != null && idx > 0 && fixed < clock + travel; // a booked time that begins before the stop ahead of it is over
    const end = start + (Number(it.durationMin) || 60);
    clock = end;
    return { it, start, end, auto: fixed == null, clash };
  });
}
function costs() {
  const byCat = {};
  let transport = 0;
  for (const it of S.items) {
    if (!S.trip.days.some((d) => d.id === it.dayId)) continue;
    byCat[it.category || "other"] = (byCat[it.category || "other"] || 0) + Math.max(0, Number(it.cost) || 0);
    transport += Number(it.travel?.cost) || 0;
  }
  // Expenses are kept in INR; everything else here is in the trip's own currency.
  const extras = budgetMod.fromHome(S.trip, (S.trip.extras || []).reduce((s, e) => s + (Number(e.cost) || 0), 0));
  const extraRows = [];
  for (const fn of REG.costs) {
    try { extraRows.push(...(fn() || []).filter((r) => Number(r.amount))); } catch (e) { console.error("costs", e); }
  }
  const total = Object.values(byCat).reduce((a, b) => a + b, 0) + transport + extras + extraRows.reduce((s, r) => s + Number(r.amount), 0);
  const planned = Object.values(byCat).reduce((a, b) => a + b, 0) + transport; // stops and getting around, before anything is booked or paid
  return { byCat, transport, extras, extraRows, total, planned };
}
function dayCost(dayId) {
  return dayItems(dayId).reduce((s, it) => s + Math.max(0, Number(it.cost) || 0) + (Number(it.travel?.cost) || 0), 0);
}
function checks() {
  const out = [];
  const c = costs();
  // The same numbers as the Budget screen: spent plus booked, in INR, against the budget. Planned stop costs only warn.
  const bf = ctx.budget?.figures(), inr = (n) => money(n, "INR");
  if (bf?.budget) {
    if (bf.committed > bf.budget) out.push({ level: "bad", text: `Over budget by ${inr(bf.committed - bf.budget)}.` });
    else if (bf.committed + bf.planned > bf.budget) out.push({ level: "warn", text: `Spent and booked ${inr(bf.committed)}. With the planned stops (${inr(bf.planned)}) you would be ${inr(bf.committed + bf.planned - bf.budget)} over.` });
    else if (bf.committed > bf.budget * 0.9) out.push({ level: "warn", text: `Within 10% of the budget (${inr(bf.budget - bf.committed)} left).` });
  }
  const must = ideas().filter((i) => i.mustDo);
  for (const m of must) out.push({ level: "warn", text: `${who(m.addedBy)} marked “${m.title}” as a must-do, but it isn't on a day yet.` });
  S.trip.days.forEach((d, i) => {
    const sch = schedule(d.id);
    if (sch.length && sch[sch.length - 1].end > 22 * 60 + 30)
      out.push({ day: i, level: "warn", text: `Day ${i + 1} runs until ${fromMin(sch[sch.length - 1].end)}. Consider moving something.` });
    for (let k = 1; k < sch.length; k++) {
      if (!sch[k].auto && sch[k].start < sch[k - 1].end + (Number(sch[k].it.travel?.minutes) || 0))
        out.push({ day: i, level: "warn", text: `Day ${i + 1}: not enough time to reach “${sch[k].it.title}” by ${fromMin(sch[k].start)}.` });
      if (sch[k].it.travel == null || !sch[k].it.travel.mode)
        out.push({ day: i, level: "info", text: `Day ${i + 1}: how will you get to “${sch[k].it.title}”? Add the transport.` });
    }
  });
  return out;
}

/* ----------------------------------------------------------- subscriptions */
function stopTrip() {
  const prev = S.tripId;
  S.unsubs.forEach((u) => u && u());
  S.unsubs = [];
  S.trip = null;
  S.items = [];
  S.activity = [];
  if (prev) { homeMod.markOpened(prev); emit("close", prev); }
}
// Deep links: #trip=<tripId>[&tab=<tabId>][&day=<n>] (day is 1-based). Opened from a link, the trip lands on that tab and day;
// the address then settles back to plain #trip=<tripId>. Unknown tabs fall back to Plan, a day outside the trip is ignored.
export function parseTripLink(hash) {
  const get = (k) => (String(hash || "").match(new RegExp("[#&]" + k + "=([\\w-]+)")) || [])[1] || "";
  const day = parseInt(get("day"), 10);
  return { trip: get("trip"), tab: get("tab"), day: day >= 1 ? day : 0 };
}
function applyLink(id, link) {
  if (!link) return;
  if (link.tab === "kit") link.tab = "tobook"; // the Kit tab is gone: its to-dos live on To book and to do
  if (link.tab === "smart" || link.tab === "ask") { // the old Smart tab is the Things to check screen now
    S.askOpen = true;
    S.askScroll = 0;
  } else if (link.tab && REG.tabs.some((x) => x.id === link.tab)) {
    S.tab = link.tab;
    rememberTab(id, S.tab);
  }
  S.linkDay = link.day && S.tab === "plan" ? link.day - 1 : null;
  S.scrollToday = true;
}
function openTrip(id, opts = {}) {
  stopTrip();
  lastLook = Date.now();
  S.tripId = id;
  ideasMod.seed(id);
  S.scrollToday = true;
  S.moreOpen = false;
  S.addOpen = false;
  S.askOpen = false;
  S.sheet = null;
  S.stripDay = 0;
  localSet("trip", id); // last trip opened: the default when something is shared into the app
  sessionSet("trip", id);
  S.tab = tabMemory()[id] || S.tab;
  S.linkDay = null;
  applyLink(id, opts.link);
  enterTripEntry(id, opts);
  let prevItems = new Map();
  S.unsubs.push(
    S.store.watchTrip(id, (t) => {
      if (!t) {
        toast("That trip was deleted or you don't have access.");
        goHome();
        return;
      }
      if (t.members && !t.members.includes(S.me.email)) { // removed from the trip (the demo has no rules to refuse the read)
        toast("You're no longer on this trip.");
        goHome();
        return;
      }
      S.trip = { days: [], members: [], memberNames: {}, ...t };
      renderSoon();
      if (shortcutsMod.takePendingAdd()) { S.addOpen = true; render(); ideasMod.onAddOpen(ctx); } // "Add idea" shortcut
      emit("trip", S.trip);
      ensureDestination();
    }, (e) => {
      toast("No access to this trip.");
      console.error(e);
      goHome();
    }),
    S.store.watchItems(id, (items) => {
      // Flash cards the other person just changed so live edits are easy to spot.
      for (const it of items) {
        const old = prevItems.get(it.id);
        if (it.updatedBy && it.updatedBy !== S.me.email && (!old || old.updatedAt !== it.updatedAt) && Date.now() - (it.updatedAt || 0) < 15000)
          S.flash.add(it.id);
      }
      prevItems = new Map(items.map((i) => [i.id, i]));
      S.items = items;
      renderSoon();
      emit("items", items);
      setTimeout(() => { S.flash.clear(); }, 2500);
    }),
    S.store.watchActivity(id, (a) => { S.activity = a; if (S.tab === "changes") renderSoon(); }) // only the Recent changes screen draws it
  );
  emit("open", id);
}
// Back button: one history entry for "inside a trip" and one for each open layer (dialog, Add sheet, More menu), so Back peels them off in order.
// `ignoreBack` counts popstate events we caused ourselves (history.go) so they are not mistaken for the Back button.
try { history.scrollRestoration = "manual"; } catch {} // our own history.go() (closing a layer) must not jump the page
const NAV = { tripEntry: false, layers: 0, ignoreBack: 0, dirty: false };
function unwind(n) {
  if (n <= 0) return;
  NAV.ignoreBack++;
  history.go(-n);
}
function enterTripEntry(id, { hashEntry } = {}) {
  if (NAV.tripEntry || hashEntry) { // already inside a trip (or the browser just made this entry): only the link changes
    if (location.hash !== "#trip=" + id) history.replaceState(null, "", "#trip=" + id);
    NAV.tripEntry = true;
    return;
  }
  if (location.hash) history.replaceState(null, "", location.pathname + location.search); // opened from a link: Your trips sits under it
  if (NAV.layers > 0) { // opened from a dialog that is still closing (the New trip form): its entry becomes the trip's
    history.replaceState({ tp: "trip" }, "", "#trip=" + id);
    NAV.layers--;
  } else history.pushState({ tp: "trip" }, "", "#trip=" + id);
  NAV.tripEntry = true;
}
// Layer registry: modules (search, map popup, ...) and the app itself (account menu, Trip sub-pages) register { isOpen, close, base? }.
// Each open layer owns one history entry; Back closes the top one. `base` layers (a Trip sub-page) sit under every dialog and sheet.
const EXTRA_LAYERS = [];
const addLayer = (def) => { EXTRA_LAYERS.push(def); return def; };
const extraOpen = (base) => EXTRA_LAYERS.filter((l) => !!l.base === base && l.isOpen());
const layersOpen = () => ($modal.open ? 1 : 0) + (S.sheet ? 1 : 0) + (S.addOpen ? 1 : 0) + (S.moreOpen ? 1 : 0) + (S.askOpen ? 1 : 0) + extraOpen(false).length + extraOpen(true).length;
addLayer({ isOpen: () => !!(S.userMenu && S.me), close: () => { S.userMenu = false; renderUser(); } });
// Trip sub-pages (Bookings, To book, Packing, ...): Back returns to the Trip hub, like the "Trip" link.
addLayer({ base: true, isOpen: () => !!(S.me && S.tripId && S.trip && !S.askOpen && hubMod.isChild(S.tab)), close: () => { S.tab = "trip"; localSet("tab", "trip"); if (S.tripId) rememberTab(S.tripId, "trip"); } });
let syncTimer = 0;
function syncLayers() { // runs once things settle: closing a sheet and opening a dialog in the same tap must not pop and push
  clearTimeout(syncTimer);
  syncTimer = setTimeout(applyLayers, 0);
}
function applyLayers() {
  if (NAV.ignoreBack > 0) { NAV.dirty = true; return; } // wait for our own history.go to land
  const open = layersOpen();
  while (NAV.layers < open) { history.pushState({ tp: "layer" }, ""); NAV.layers++; }
  if (NAV.layers > open) { unwind(NAV.layers - open); NAV.layers = open; }
}
function goHome({ fromBack } = {}) {
  S.askOpen = false;
  S.addOpen = false;
  S.sheet = null;
  S.moreOpen = false;
  if ($modal.open) $modal.close();
  if (!fromBack) unwind(NAV.layers + (NAV.tripEntry ? 1 : 0));
  NAV.layers = 0;
  NAV.tripEntry = false;
  stopTrip();
  S.tripId = null;
  sessionSet("trip", "");
  history.replaceState(null, "", location.pathname + location.search);
  render();
}
window.addEventListener("popstate", () => {
  if (NAV.ignoreBack > 0) {
    NAV.ignoreBack--;
    // the trip may have been switched while a dialog was open: the entry we landed on still names the old one
    if (S.tripId && NAV.tripEntry && location.hash !== "#trip=" + S.tripId) history.replaceState(history.state, "", "#trip=" + S.tripId);
    if (!NAV.ignoreBack && NAV.dirty) { NAV.dirty = false; applyLayers(); }
    return;
  }
  if (NAV.layers > 0) { // Back closes whatever is on top first
    NAV.layers--;
    const top = extraOpen(false)[0];
    if (top) { top.close(); return render(); }
    if ($modal.open) $modal.close();
    else if (S.sheet) S.sheet = null;
    else if (S.addOpen) S.addOpen = false;
    else if (S.moreOpen) S.moreOpen = false;
    else if (S.askOpen) { S.askOpen = false; S.scrollBack = S.askScroll || 0; }
    else extraOpen(true)[0]?.close();
    return render();
  }
  if (S.tripId && NAV.tripEntry && !/[#&]trip=/.test(location.hash)) goHome({ fromBack: true });
});
$modal.addEventListener("close", syncLayers);
// Feature modules call $modal.showModal() themselves: watch the dialog so every open gets its history entry (and every close gives it back).
let modalDirty = false;
new MutationObserver(() => { if ($modal.open) modalDirty = false; syncLayers(); }).observe($modal, { attributes: true, attributeFilter: ["open"] });
// Tapping outside a dialog closes it, unless the person has changed something in it (that would lose what was typed).
for (const ev of ["input", "change"]) $modal.addEventListener(ev, (e) => { if (e.isTrusted) modalDirty = true; });
let modalDown = false;
$modal.addEventListener("pointerdown", (e) => { modalDown = e.target === $modal; });
$modal.addEventListener("click", (e) => {
  if (e.target !== $modal || !modalDown) return; // a drag that started inside (selecting text) must not close it
  if (!modalDirty) return $modal.close();
  toast("Tap Cancel to discard what you typed.");
  try { $modal.animate([{ transform: "translateX(0)" }, { transform: "translateX(-6px)" }, { transform: "translateX(6px)" }, { transform: "translateX(0)" }], { duration: 220 }); } catch {}
});
// Each trip remembers its tab for the rest of the session.
function tabMemory() { try { return JSON.parse(sessionStorage.getItem("tp-tabs") || "{}"); } catch { return {}; } }
function rememberTab(id, tab) { try { sessionStorage.setItem("tp-tabs", JSON.stringify({ ...tabMemory(), [id]: tab })); } catch {} }

/* ------------------------------------------------------------------ render */
// Re-rendering replaces the DOM; keep whatever the person is typing (and the cursor) intact.
// The other person's edits arrive at any moment, so half-typed text (fields marked data-draft) and opened sections also survive.
const viewKey = () => [S.tripId, S.tab, S.askOpen, S.planAll, S.stripDay, S.sheet?.kind, S.sheet?.id].join("|");
let lastView = "";
function openSections() {
  const seen = {};
  return [...$app.querySelectorAll("details")].map((d) => {
    const host = d.closest("[data-id], [data-day], [id]");
    const k = [d.className, host?.dataset.id || host?.dataset.day || host?.id || ""].join("|");
    seen[k] = (seen[k] || 0) + 1;
    return { d, key: k + "|" + seen[k] };
  });
}
// Snapshots from the server (items, trip, activity) can land several at once: draw them together, once.
let soon = 0;
function renderSoon() {
  if (soon) return;
  soon = 1;
  queueMicrotask(() => { soon = 0; render(); }); // same task, so nothing observes a stale screen; snapshots arriving together draw once
}
function render() {
  if (S.dragging) { S.renderLater = true; return; } // a stop or day is under the finger: draw once it is dropped
  const a = document.activeElement;
  const sameView = lastView === viewKey();
  const opened = sameView ? new Set(openSections().filter((x) => x.d.open).map((x) => x.key)) : new Set();
  const drafts = [...$app.querySelectorAll("[data-draft]")].filter((el) => el.id && el.value).map((el) => [el.id, el.value]);
  const keep = a && a.id && $app.contains(a) ? { id: a.id, v: a.value, s: a.selectionStart, e: a.selectionEnd } : null;
  const scroll = S.scrollBack != null ? S.scrollBack : S.askOpen && !S.askWas ? 0 : window.scrollY;
  S.scrollBack = null;
  S.askWas = !!S.askOpen;
  const sheetScroll = $app.querySelector(".ss-body")?.scrollTop || 0;
  // Select mode: drop ticks that no longer apply (before drawing, so the count is right the first time)
  if (S.sel && (S.tab !== "ideas" || S.selTrip !== S.tripId || !S.trip)) S.sel = null;
  if (S.sel && S.items) { const live = new Set(ideas().map((i) => i.id)); for (const id of [...S.sel]) if (!live.has(id)) S.sel.delete(id); } // moved or deleted by someone else
  $app.innerHTML = (S.me ? iosTip() : "") + (!S.me ? viewSignIn() : S.tripId && S.trip ? viewTrip() : S.tripId ? `<div class="loading">Opening trip…</div>` : viewHome());
  lastView = viewKey();
  for (const [id, v] of drafts) { const el = document.getElementById(id); if (el) el.value = v; }
  if (opened.size) for (const x of openSections()) if (opened.has(x.key)) x.d.open = true;
  if (keep) {
    const el = document.getElementById(keep.id);
    if (el) {
      el.value = keep.v;
      el.focus();
      try { el.setSelectionRange(keep.s, keep.e); } catch {}
    }
  }
  window.scrollTo(0, scroll);
  if (sheetScroll) { const sb = $app.querySelector(".ss-body"); if (sb) sb.scrollTop = sheetScroll; }
  document.body.classList.toggle("in-trip", !!(S.me && S.tripId && S.trip));
  document.body.classList.toggle("at-home", !!(S.me && !(S.tripId)));
  renderUser();
  renderSync();
  initStrip();
  scrollToToday();
  syncLayers();
  ideasMod.visit(S.me && S.tripId && S.trip ? S.tripId : null, !!(S.me && S.tripId && S.trip && S.tab === "ideas" && !S.askOpen));
  emit("render");
}
// Ideas search: swap the chip counts and the cards, leave the search box (and the keyboard) alone.
function renderIdeasGrid() {
  const cur = $app.querySelector(".ideas");
  if (!cur || S.tab !== "ideas") return render();
  const nxt = Object.assign(document.createElement("div"), { innerHTML: viewIdeas() }).querySelector(".ideas");
  const sel = ".idea-chips, .icards, .ideas-note, .ideas-empty, .sel-bar";
  const a = [...cur.querySelectorAll(sel)], b = [...nxt.querySelectorAll(sel)];
  if (!a.length || a.length !== b.length || a.some((el, i) => el.className !== b[i].className)) return render();
  a.forEach((el, i) => el.replaceWith(b[i]));
}
// Plan opens on today's day during the trip (once per opened trip).
function scrollToToday() {
  if (!S.scrollToday || !S.trip || S.tab !== "plan" || !S.items) return;
  S.scrollToday = false;
  S.linkDay = null;
  window.scrollTo(0, 0); // the selected day (the linked day, today, or Day 1) was chosen while drawing the strip
}
// 0-based index of today within the trip dates, or -1. `?today=YYYY-MM-DD` overrides the date for testing.
const TODAY_OVERRIDE = (new URLSearchParams(location.search).get("today") || "").match(/^\d{4}-\d{2}-\d{2}$/)?.[0] || "";
function today() {
  const t = S.trip;
  if (!t?.startDate || !t.days?.length) return -1;
  // Today is today at the place (its time zone once known), so a phone still on home time doesn't show yesterday or tomorrow.
  const ymd = TODAY_OVERRIDE || localMod.placeClock(ctx.local?.tripTz?.()).ymd;
  const i = Math.round((new Date(ymd + "T00:00:00") - new Date(t.startDate + "T00:00:00")) / 86400000);
  return i >= 0 && i < t.days.length ? i : -1;
}
// A phone left on the trip overnight wakes on yesterday's day: when a new day of the trip has begun since the app last looked, jump to it.
// Checked when the app comes back to the front and once a minute. Both moments are read on the place's clock, so a time zone that loads
// late is not a new day. Waits while a sheet or dialog is open or a box holds half-typed text; does nothing before and after the trip.
let lastLook = Date.now();
function newDayCheck() {
  if (TODAY_OVERRIDE || !S.trip || !S.items) return;
  const tz = ctx.local?.tripTz?.();
  if (localMod.placeClock(tz, new Date(lastLook)).ymd === localMod.placeClock(tz).ymd || today() < 0) { lastLook = Date.now(); return; }
  if (layersOpen() || document.querySelector("dialog[open]") || [...$app.querySelectorAll("[data-draft]")].some((el) => el.value)) return; // try again at the next check
  lastLook = Date.now();
  S.scrollToday = true;
  S.linkDay = null;
  render();
}
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && newDayCheck());
setInterval(newDayCheck, 60000);
// Today as a Date (honours ?today=YYYY-MM-DD, like today()).
const nowDate = () => (TODAY_OVERRIDE ? new Date(TODAY_OVERRIDE + "T00:00:00") : new Date());
// Switch to a trip tab from code (what the "tab" action does, without a button).
function openTab(tab) {
  S.askOpen = false;
  S.tab = tab;
  S.moreOpen = false;
  localSet("tab", tab);
  if (S.tripId) rememberTab(S.tripId, tab);
  render();
  window.scrollTo(0, 0);
}
// Sync state shows in the trip header only when it is not "saved" (saving, or offline).
function renderSync() {
  const t = document.getElementById("tsync");
  if (!t) return;
  const st = S.sync || "saved";
  t.hidden = st === "saved";
  t.className = "thead-sync " + st;
  t.querySelector(".sync-l").textContent = { saving: "Saving…", offline: "Offline" }[st] || "";
}
function renderUser() {
  const box = document.getElementById("userBox");
  syncLayers();
  if (!S.me) return (box.innerHTML = "");
  const ini = esc(firstName(S.me.name).slice(0, 1).toUpperCase() || "?");
  box.innerHTML = `<button class="avatar-btn" data-action="userMenu" aria-label="Account menu" aria-expanded="${!!S.userMenu}" title="${esc(S.me.email)}">${S.me.photo ? `<img src="${esc(S.me.photo)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}<span>${ini}</span></button>
    ${S.userMenu ? `<div class="user-menu" role="menu"><div class="um-name">${esc(S.me.name || "")}</div><div class="um-mail">${esc(S.me.email || "")}</div><button class="um-out" role="menuitem" data-action="signout">Sign out</button></div>` : ""}`;
}
// The Plan side panel (day map, ideas waiting) shows from 760 px: a laptop, or a tablet held upright.
const wideMQ = typeof matchMedia === "function" ? matchMedia("(min-width: 760px)") : null;
const isWide = () => !!wideMQ?.matches;
wideMQ?.addEventListener?.("change", () => { if (S.trip) render(); });
// Plan tab, laptop and upright tablet: the right-hand panel holds the assistant card, the day map and the first few ideas (weather is already on the day chips and the day header).
function sidePanel(asst) {
  const t = S.trip;
  const list = ideas().slice(0, 5);
  const selI = planMod.selected(planH());
  const sel = S.planAll ? "all" : selI;
  return `<aside class="side">
    ${asst}
    <section class="side-card side-map-card"><h4>${S.planAll ? "All days" : "Day " + (selI + 1)} on the map <button class="link" data-action="${S.planAll ? "tab" : "mapDay"}" data-tab="map" data-id="${selI}">Open map</button></h4><div class="side-map" id="sideMap" data-day="${sel}"><div class="mp-load">Loading map…</div></div></section>
    <section class="side-card"><h4>Ideas waiting${ideas().length ? ` <span class="muted">${ideas().length}</span>` : ""}</h4>
      ${list.length ? list.map((it) => `<div class="side-idea"><span class="si-t">${esc(it.title)}</span><button class="btn-s" data-action="schedule" data-id="${it.id}">Add to day</button></div>`).join("") : `<p class="muted small">No ideas waiting. Paste a link to save one.</p>`}
      <button class="link" data-action="tab" data-tab="ideas">See all ideas</button>
    </section>
  </aside>`;
}
// The cover to show: the chosen one of place.covers (older trips: place.image), never a flag, map or emblem.
function coversOf(t) {
  const p = t?.place || {};
  let list = (p.covers?.length ? p.covers : [p.image]).filter((u) => safeCover(u) && goodCover(u));
  if (!list.length) {
    const g = (t?.guide?.listings || []).find((l) => safeUrl(l.image) && goodCover(l.image));
    if (g) list = [g.image];
  }
  return list;
}
// A photo link pasted by the trip's people wins over the picked cover. A picked cover is kept by URL, and only while it is still a candidate.
function coverOf(t) {
  if (safeUrl(t?.coverUrl)) return t.coverUrl;
  const list = coversOf(t);
  if (!list.length) return "";
  if (t.coverPick && list.includes(t.coverPick)) return t.coverPick;
  if (!t.coverPick && t.coverIdx != null) return list[(Number(t.coverIdx) || 0) % list.length];
  return list[0];
}
const cssUrl = (u) => esc(coverSrc(u)).replace(/'/g, "%27");
function coverPicker() {
  const t = S.trip, list = coversOf(t), p = t.place || {};
  const cur = safeUrl(t.coverUrl) ? "" : coverOf(t);
  const at = (arr, u) => ((arr || [])[(p.covers || []).indexOf(u)] || "");
  const cap = (u) => at(p.coverCaptions, u), credit = (u) => at(p.coverCredits, u);
  openModal(`<h3>Choose a cover</h3>
    ${list.length ? `<div class="cover-grid">${list.map((u, i) => `<button type="button" class="cover-opt ${u === cur ? "on" : ""}" data-action="coverPick" data-i="${i}" aria-label="Use cover ${i + 1}${cap(u) ? ": " + esc(cap(u)) : ""}" aria-pressed="${u === cur}"><img src="${esc(coverSrc(u))}" alt="" loading="lazy" referrerpolicy="no-referrer">${cap(u) ? `<span>${esc(cap(u))}${credit(u) ? `<small>${esc(credit(u))}</small>` : ""}</span>` : ""}</button>`).join("")}</div>`
      : `<p class="muted small">No photos found for this place. Paste a photo link instead.</p>`}
    <label>Use a photo link<input name="coverUrl" type="url" inputmode="url" placeholder="https://…/photo.jpg" value="${esc(safeUrl(t.coverUrl))}"></label>
    ${safeUrl(t.coverUrl) ? `<button type="button" class="link danger" data-action="coverClear">Remove</button>` : ""}`,
    async (f) => {
      const u = (f.coverUrl || "").trim();
      if (u === (t.coverUrl || "")) return;
      if (u && !/^https:\/\//i.test(u)) return toast("Use an https:// photo link."), false;
      await S.store.updateTrip(S.tripId, { coverUrl: u, ...stampMe() });
    });
}
function viewSignIn() {
  const demo = S.store.mode === "demo";
  return `<section class="welcome">
    <div class="w-art"><svg class=i aria-hidden=true><use href=icons.svg#compass /></svg></div>
    <h1>Plan the trip together.</h1>
    <p>Save places from Instagram, Facebook or any website, drop them onto days, and see each other's changes as they happen.</p>
    ${pendingJoin() ? `<p class="join-note"><b>You've been invited to a trip.</b> ${demo ? "Start" : "Sign in"} to join it.</p>` : ""}
    ${demo
      ? `<div class="demo-note"><b>Demo mode.</b> Firebase isn't connected yet, so everything stays in this browser. Open a second tab with a different name to try editing together.</div>
         <div class="row"><input id="demoName" placeholder="Your name" autocomplete="name"><button class="primary" data-action="signin">Start</button></div>`
      : `<button class="primary big" data-action="signin">Sign in with Google</button>
         <p class="muted small">Only people you invite by email can see a trip.</p>`}
  </section>`;
}

// Only approved people (creators/{email}, or an AI user) start trips; everyone else joins by invite link.
const canCreate = () => S.creator === true;

function viewHome() {
  const trips = homeMod.list(S.trips);
  return `<section class="home">
    ${homeMod.view(S.trips)}
    ${canCreate() ? `<button class="home-new" data-action="newTrip"><svg class=i aria-hidden=true><use href=icons.svg#plus /></svg>New trip</button>` : ""}
    ${trips.length ? "" : S.creator === false ? `<p class="empty">This is a private app. Ask the person planning your trip for an invite link.</p>` : canCreate() ? `<p class="empty">No trips yet. Create one, then invite your partner by email.</p>` : ""}
  </section>`;
}

const shortDay = (d) => (d ? d.toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "");
function openAsk() {
  if (S.askOpen) return;
  S.askScroll = window.scrollY;
  S.askOpen = true;
  S.moreOpen = false;
  S.addOpen = false;
  S.sheet = null;
  render();
}
const askH = () => ({
  S, esc, ic, smartList, smartAll,
  undoBar: () => (ctx.undoBarHtml ? ctx.undoBarHtml() : ""),
});
function viewTrip() {
  if (S.askOpen) return askMod.html(askH());
  const t = S.trip;
  const tabs = [...REG.tabs].sort((x, y) => x.order - y.order);
  const cur = tabs.find((x) => x.id === S.tab) || tabs.find((x) => x.id === "plan");
  const counts = new Map(tabs.map((x) => [x.id, (x.count && x.count()) || 0]));
  const body = runView(cur);
  const aside = cur?.id === "plan" && isWide() ? sidePanel(S.asstHtml || "") : "";
  const hubChild = hubMod.isChild(cur?.id);
  const st = S.sync || "saved";
  return `<section class="trip ${aside ? "has-side" : ""} tab-${cur?.id || "plan"}">
    <header class="thead">
      <button class="tb-btn tb-back" data-action="home" aria-label="Back to Trips" title="Trips"><svg class=i aria-hidden=true><use href=icons.svg#arrow-left /></svg></button>
      <div class="tb-title"><h1>${esc(t.name)}</h1></div>
      <span class="thead-sync ${st}" id="tsync" ${st === "saved" ? "hidden" : ""}><span class="sync-dot"></span><span class="sync-l">${{ saving: "Saving…", offline: "Offline" }[st] || ""}</span></span>
      ${slot("heroActs")}
    </header>

    ${cur?.id === "plan" ? dayStrip() : ""}

    ${viewAddLink()}

    ${viewNav(tabs, cur, counts)}
    <div class="tab-body">${hubChild ? `<button class="hub-back" data-action="tab" data-tab="trip">${ic("arrow-left")} Trip<span>${esc(cur.label)}</span></button>` : ""}${body}</div>
    ${aside}
    ${stopsMod.html(stopsH())}
    <p class="foot muted small">${t.updatedAt ? `Last change <span data-ago="${t.updatedAt}">${ago(t.updatedAt)}</span> by ${esc(who(t.updatedBy))}` : ""}</p>
  </section>`;
}

// Plan: a sticky row of day chips (plan.js) picks which day shows; "All" shows a one-row-per-day overview.
// Town of day i: its own "staying in", else the hotel covering that night (bookings.js). Worked out here, never saved on the trip.
const dayTown = (i) => (ctx.dayTown ? ctx.dayTown(i) : (S.trip?.days[i]?.base || "").trim());
const townKey = (s) => String(s || "").split(",")[0].trim().toLowerCase();
const planH = () => ({ S, esc, ic, dayBookings: (i) => ctx.dayBookings?.(i) || [], dayTown, bookingKinds: bookingsMod.KINDS, dayDate, fmtDay, fromMin, today, schedule, dayItems, dayCost, money, checks, dayWeather, wxShort, backupDays: () => backupsMod.daysHtml({ S, esc, ic }) });
const dayStrip = () => planMod.stripHtml(planH());
const stopsH = () => ({ S, esc, ic, card, slot, backups: (it) => backupsMod.sheetHtml({ S, esc, ic }, it), schedule, dayItems, fromMin, dur, money, km, MODES, directionsUrl });
function layoutVars() {
  const r = document.documentElement.style;
  r.setProperty("--tb", (document.querySelector(".thead")?.offsetHeight || document.querySelector(".topbar")?.offsetHeight || 52) + "px");
  r.setProperty("--strip", ($app.querySelector(".dstrip")?.offsetHeight || 0) + "px");
}
function markStrip(i, instant) {
  const strip = $app.querySelector(".dstrip");
  if (!strip) return;
  const c = strip.querySelector(".dchip.on");
  if (c && strip.scrollWidth > strip.clientWidth) strip.scrollTo({ left: c.offsetLeft - (strip.clientWidth - c.offsetWidth) / 2, behavior: instant ? "auto" : "smooth" });
}
function initStrip() {
  layoutVars();
  markStrip(0, true);
}
// Show a day on the Plan (used after something is added to it or found by search).
function focusDay(dayId) {
  const i = S.trip?.days.findIndex((d) => d.id === dayId);
  if (i >= 0) { S.stripDay = i; S.planAll = false; }
}
window.addEventListener("resize", () => layoutVars());

const NAV_SVG = { plan: ic("plan"), map: ic("map"), ideas: ic("ideas"), trip: ic("trip") };
const MAIN_TABS = ["plan", "ideas", "map", "trip"];
// Four tabs everywhere: Plan, Ideas, Map, Trip (a bottom bar on phones and tablets, a side menu on a computer).
// Kit, Budget, Discover, Itinerary, Activity and Settings open from the Trip hub rows.
function viewNav(tabs, cur, counts) {
  const items = MAIN_TABS.map((id) => {
    const x = tabs.find((t) => t.id === id);
    if (!x) return "";
    const on = id === "trip" ? cur?.id === "trip" || hubMod.isChild(cur?.id) : cur?.id === id;
    const fresh = id === "ideas" ? ideasMod.newOnes({ S }, ideas()).length : 0; // what the other person added since you last looked
    const n = id === "trip" ? smartList().length + (ctx.pendingChanges?.() || 0) : id === "ideas" ? fresh || counts.get("ideas") : 0;
    return `<button class="${on ? "on" : ""}" data-action="tab" data-tab="${id}"><span class="t-ic">${NAV_SVG[id] || x.icon}</span><span class="t-l">${esc(x.label)}</span>${n ? `<span class="count ${id === "trip" ? "warnc" : fresh ? "newc" : ""}" ${fresh ? `aria-label="${fresh} new"` : ""}>${n}</span>` : ""}</button>`;
  }).join("");
  return `<nav class="tabs tabs-desk" aria-label="Trip">${items}</nav>
    <nav class="tabs tabs-bar" aria-label="Trip">${items}</nav>`;
}
function runView(tab) {
  try { return tab.view(); } catch (e) { console.error("view " + tab.id, e); return `<p class="empty">Couldn't show this tab. ${esc(e.message)}</p>`; }
}

function viewAddLink() {
  // Phones: the + opens a bottom sheet with one field (paste a link or type a place; it reads the clipboard) and a photo button.
  // Desktop: the same field and button sit inline above the tab. Everything lands in Ideas first.
  const photo = slot("addBar"); // capture.js: the photo / screenshot button (Gemini or Claude users)
  return `<div class="add-wrap ${S.addOpen ? "open" : ""}">
    <div class="sheet-back" data-action="addClose"></div>
    <div class="add-sheet" role="dialog" aria-label="Add to the trip">
      <div class="grab"></div>
      <h3>Add to the trip</h3>
      <p class="muted small">Links and places land in Ideas. Move them to a day when you are ready.</p>
      <div class="as-link">
        <div class="add-link">
          <span class="al-ic"><svg class=i aria-hidden=true><use href=icons.svg#link /></svg></span>
          <input id="linkInput" type="text" enterkeyhint="done" autocomplete="off" data-draft placeholder="Paste a link or type a place" aria-label="Paste a link or type a place" ${S.busy ? "disabled" : ""}>
          <button class="primary" data-action="addLink" ${S.busy ? "disabled" : ""}>${S.busy ? "Working…" : "Save"}</button>
        </div>
        <div class="as-clip" role="status"><svg class=i aria-hidden=true><use href=icons.svg#clipboard /></svg><span></span></div>
      </div>
      ${photo ? `<div class="as-grid">${photo}</div>` : ""}
    </div>
  </div>${typeof S.busy === "string" ? `<p class="muted small busy-line">${esc(S.busy)}</p>` : ""}`;
}

// Booked when a booking is linked to the stop (booking.itemId); To book, with its deadline, when the stop carries item.toBook.
function stopTags(it) {
  if ((S.trip.bookings || []).some((b) => b.itemId === it.id) || (it.docs || []).length) return `<span class="tag booked">Booked</span>`;
  if (it.toBook) return `<span class="tag tobook">To book${it.toBook.deadline ? " by " + esc(fmtShort(it.toBook.deadline)) : ""}</span>`;
  if (it.pinAsk?.length && !Number.isFinite(it.lat)) return `<span class="tag tobook" title="Open the stop to say which place it is">Which place?</span>`;
  return "";
}
const fmtShort = (iso) => { const d = new Date(iso + "T12:00:00"); return isNaN(d) ? iso : d.toLocaleDateString(undefined, { day: "numeric", month: "short" }); };
// One-tap Google Maps directions to a stop: its coordinates when known, else its place name near the destination.
function directionsUrl(it) {
  const dest = Number.isFinite(it.lat) && Number.isFinite(it.lng) ? `${it.lat},${it.lng}` : decodeURIComponent(mapsQ(it.location || it.title || ""));
  // Offline, Google Maps can only route by car from its saved maps, so ask for that.
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}${navigator.onLine === false ? "&travelmode=driving" : ""}`;
}
// Who suggested a stop that came from a helper, not typed or shared by one of us.
function suggestedFrom(it) {
  const ai = (n) => (S.aiUser ? n : "the planner"); // friends don't see Gemini or Claude
  if (it.suggestedBy === "ai") return ai(it.aiSource || (it.siteName === "Claude" ? "Claude" : "Gemini"));
  if (it.suggestedBy) return "the travel guide";
  return it.via === "Claude" || it.via === "Gemini" ? ai(it.via) : "";
}
// The reference (tap to copy) and the pass of a booking linked to this stop, on the stop's own row.
function stopBookingChips(it) {
  const bs = (S.trip.bookings || []).filter((b) => b.itemId === it.id);
  const docs = [...bs.flatMap((b) => b.docs || []), ...(it.docs || [])];
  const chips = [...bs.filter((b) => b.ref).map((b) => `<button type="button" class="bk-ref" data-action="bkCopy" data-id="${esc(b.id)}" title="Tap to copy" aria-label="Copy reference ${esc(b.ref)}">${esc(b.ref)}</button>`),
    ...docs.slice(0, 3).map((d) => `<button type="button" class="bk-chip" data-action="docOpen" data-id="${esc(d.id)}" aria-label="Open ${esc(d.title || "pass")}">${ic("paperclip")} ${docs.length > 1 ? esc(String(d.title || "Pass").slice(0, 18)) : "Pass"}</button>`)];
  return chips.length ? `<div class="bk-chips sr-chips">${chips.join("")}</div>` : "";
}
function card(it, opts = {}) {
  const cat = CATEGORIES[it.category] || CATEGORIES.other;
  const img = safeUrl(it.image);
  const src = sourceOf(it.url || "");
  const badge = { instagram: "Instagram", facebook: "Facebook", maps: "Maps", youtube: "YouTube", tiktok: "TikTok" }[src] || "";
  if (opts.inDay && !opts.full) { // on the Plan: a quiet row; the stop sheet (stops.js) holds every action
    return `<article class="card stop-row ${S.flash.has(it.id) ? "flash" : ""} ${it.mustDo ? "must" : ""} ${it.rest ? "rest" : ""} ${it.done ? "done" : ""}" data-id="${it.id}" data-action="openStop" role="button" tabindex="0" aria-label="Open ${esc(it.title || "stop")}">
      <span class="sr-grip" aria-hidden="true" title="Press and hold, then drag to move">${ic("grip")}</span>
      <div class="c-body">
        <div class="c-top">
          <span class="c-title">${esc(it.title || "Untitled")}</span>
          ${it.mustDo ? `<span class="tag must-tag">Must-do</span>` : ""}
          ${it.rating ? `<span class="tag star"><svg class=i aria-hidden=true><use href=icons.svg#star /></svg> ${esc(it.rating)}</span>` : ""}
        </div>
        <div class="c-meta">
          <span>${cat.icon} ${cat.label}</span>
          ${it.durationMin ? `<span>${dur(+it.durationMin)}</span>` : ""}
          ${Number(it.cost) ? `<span>${costText(it)}</span>` : ""}
          ${it.category === "food" ? vegTag(it.veg, it.vegNote, true) : ""}
          ${stopTags(it)}${backupsMod.backupTag(S, it)}${opts.clash ? `<span class="tag clash" title="This stop has a fixed time that starts before the stop ahead of it ends">Clashes with the stop before</span>` : ""}${opts.over ? `<span class="tag clash" title="This stop overlaps a booking. Its time is not moved.">Overlaps the ${esc(opts.over)}</span>` : ""}${opts.closed ? `<span class="tag clash" title="Its notes say it is closed on ${esc(opts.closed)}s, and this day is a ${esc(opts.closed)}">Closed ${esc(opts.closed)}</span>` : ""}
        </div>
        ${stopBookingChips(it)}
      </div>
      ${opts.today ? `<button type="button" class="sr-tick" data-action="todayTick" data-id="${it.id}" role="checkbox" aria-checked="${!!it.done}" aria-label="${it.done ? "Done: " : "Tick off "}${esc(it.title || "stop")}"><span class="ring">${ic("check")}</span></button>` : ""}
      <span class="sr-go" aria-hidden="true">${ic("arrow-right")}</span>
    </article>`;
  }
  return `<article class="card ${S.flash.has(it.id) ? "flash" : ""} ${it.mustDo ? "must" : ""} ${it.rest ? "rest" : ""}" data-id="${it.id}">
    <div class="c-body">
      <div class="c-top">
        ${opts.time && !opts.rail ? `<span class="time ${opts.auto ? "auto" : ""}" title="${opts.auto ? "Estimated from the stops before it" : "Fixed time"}">${opts.time}</span>` : ""}
        <span class="c-title">${esc(it.title || "Untitled")}</span>
        ${it.mustDo ? `<span class="tag must-tag">Must-do</span>` : ""}
        ${it.rating ? `<span class="tag star"><svg class=i aria-hidden=true><use href=icons.svg#star /></svg> ${esc(it.rating)}${it.reviews ? ` <span class="muted">(${Number(it.reviews).toLocaleString()})</span>` : ""}</span>` : ""}
      </div>
      <div class="c-meta">
        <span>${cat.icon} ${cat.label}</span>
        ${it.durationMin ? `<span>${dur(+it.durationMin)}</span>` : ""}
        ${Number(it.cost) ? `<span>${costText(it)}</span>` : ""}
        ${it.location ? `<a href="https://www.google.com/maps/search/?api=1&query=${mapsQ(it.location)}" target="_blank" rel="noopener"><svg class=i aria-hidden=true><use href=icons.svg#pin /></svg> ${esc(it.location)}</a>` : ""}
        ${badge ? `<span class="tag">${badge}</span>` : ""}
        ${it.category === "food" ? vegTag(it.veg, it.vegNote, true) : ""}
      </div>
      ${it.description ? `<p class="c-desc">${esc(it.description.slice(0, 220))}${it.description.length > 220 ? "…" : ""}</p>` : ""}
      ${it.notes ? `<p class="c-notes"><svg class=i aria-hidden=true><use href=icons.svg#note /></svg> ${esc(it.notes)}</p>` : ""}
      ${it.category === "food" && it.vegNote ? `<p class="c-notes"><svg class=i aria-hidden=true><use href=icons.svg#leaf /></svg> ${esc(it.vegNote)}</p>` : ""}
    </div>
    ${img ? `<img class="thumb" src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.outerHTML='<div class=&quot;thumb ph&quot;>${cat.icon}</div>'">` : `<div class="thumb ph">${cat.icon}</div>`}
    <div class="c-links">
        ${slot("card", it, opts)}
        <a class="btn-s dir-link" href="${directionsUrl(it)}" target="_blank" rel="noopener" title="Directions in Google Maps">Directions</a>
        ${safeUrl(it.url) ? `<a class="btn-s c-out" href="${esc(it.url)}" target="_blank" rel="noopener" title="Open the original link">Link ↗</a>` : ""}
        <span class="c-actions">
          <button class="btn-s lab-b" data-action="editItem" data-id="${it.id}" title="Edit" aria-label="Edit"><svg class=i aria-hidden=true><use href=icons.svg#edit /></svg> Edit</button>
        </span>
      </div>
      <div class="c-foot">
        <span class="muted small c-by">${suggestedFrom(it) ? `Suggested by ${esc(suggestedFrom(it))}` : `Added by ${esc(who(it.addedBy))}`} <span data-ago="${it.addedAt}">${ago(it.addedAt)}</span>${it.updatedAt && it.updatedAt !== it.addedAt ? ` · edited by ${esc(who(it.updatedBy))} <span data-ago="${it.updatedAt}">${ago(it.updatedAt)}</span>` : ""}</span>
      </div>
  </article>`;
}

function legView(prev, it, dayIdx) {
  const t = it.travel || {};
  const m = MODES[t.mode];
  return `<div class="leg ${m ? "" : "empty"}">
    <button class="leg-btn" data-action="openLeg" data-id="${it.id}" aria-label="Getting there: ${m ? esc(m.label) : "not set"}">
      ${m ? `${m.icon} ${m.label}${t.minutes ? ` · ${dur(+t.minutes)}` : ""}${Number(t.cost) ? ` · ${money(t.cost)}` : ""}${t.notes ? ` · ${esc(t.notes)}` : ""}${t.auto ? ` <span class="muted">· estimated</span>` : ""}` : `<svg class=i aria-hidden=true><use href=icons.svg#plus /></svg> How do we get here?`}
    </button>
  </div>`;
}

// The day's timeline: stops in order, with bookings (flights, trains, check-in and out) as rows at their time. Bookings never move a stop;
// a stop that overlaps a flight or train is marked.
function dayRows(sch, bks, i, todayI) {
  const rows = [];
  let b = 0;
  // The sunset divider sits at the first row that starts at or after sunset, or at the end of the day. No sunset saved: no divider.
  const sunset = planMod.sunsetMin(planH(), i);
  let sunDone = sunset == null;
  const sun = () => { if (!sunDone) { sunDone = true; rows.push(`<div class="sun-div" role="separator" aria-label="Sunset ${fromMin(sunset)}">${ic("sun")} Sunset ${fromMin(sunset)}</div>`); } };
  const flush = (upTo) => { while (b < bks.length && (upTo == null || (bks[b].at ?? -1) <= upTo)) { if (bks[b].at != null && sunset != null && bks[b].at >= sunset) sun(); rows.push(ctx.bookingRowHtml(bks[b++])); } };
  const date = dayDate(i);
  sch.forEach((s, k) => {
    flush(s.start);
    if (s.start >= (sunset ?? Infinity)) sun();
    if (k) rows.push(legView(sch[k - 1].it, s.it, i));
    else if (s.it.travel?.fromPrevDay && MODES[s.it.travel.mode]) rows.push(`<div class="leg"><button class="leg-btn" data-action="openLeg" data-id="${s.it.id}">From yesterday: ${MODES[s.it.travel.mode].icon} ${MODES[s.it.travel.mode].label} · ${dur(+s.it.travel.minutes)}</button></div>`);
    const over = ctx.bookingClash ? ctx.bookingClash(i, s.start, s.end, s.it.title || "") : "";
    rows.push(`<div class="stop"><span class="tm ${s.auto ? "auto" : ""}" title="${s.auto ? "Estimated from the stops before it" : "Fixed time"}">${fromMin(s.start)}</span>${card(s.it, { inDay: true, time: fromMin(s.start), auto: s.auto, rail: true, clash: s.clash, over, closed: planMod.closedOn(s.it, date), today: i === todayI })}</div>`);
  });
  flush(null);
  sun();
  return rows.join("");
}
// Phones: a collapsed "Day 2 route map" row. The map (and the map library) only load once it is opened. Wide screens have the side map instead.
function miniRouteHtml(d, i) {
  if (isWide()) return "";
  const { n, km } = planMod.routeInfo(planH(), d.id);
  if (!n) return "";
  const open = !!S.miniMap;
  const kmTxt = n > 1 ? ` · ~${km < 10 ? km.toFixed(1) : Math.round(km)} km` : "";
  return `<button type="button" class="mini-route" data-action="miniMap" aria-expanded="${open}">${ic("map")}<span>Day ${i + 1} route map (${n} stop${n === 1 ? "" : "s"}${kmTxt})</span><b>${open ? "Hide" : "Show"}</b></button>${open ? `<div class="mini-map" id="sideMap" data-day="${i}"><div class="mp-load">Loading map…</div></div>` : ""}`;
}
function viewPlan() {
  const t = S.trip;
  const todayI = today();
  // One number everywhere: the same count as the Trip badge and Things to check. The banner lists the top few and links to the rest.
  const all = smartList();
  const ch = all.slice(0, 4);
  const lvl = (x) => (x.level === "fix" ? "warn" : "info");
  const checkBox = !all.length || todayI >= 0 ? "" /* during the trip the checks live under Trip */ : `<details class="checks"><summary class="${all.some((x) => x.level === "fix") ? "warn" : "info"}"><span class="ar-ic w"><svg class=i aria-hidden=true><use href=icons.svg#alert /></svg></span><span class="ar-t">${all.length} thing${all.length === 1 ? "" : "s"} to check</span><b>See</b></summary>${ch.map((x) => `<div class="check ${lvl(x)}">${esc(x.title)}</div>`).join("")}<button type="button" class="link" data-action="ask">See all ${all.length}</button></details>`;
  const selI = planMod.selected(planH());
  const asstInner = `
    ${slot("planTop")}
    ${checkBox}
`;
  const asstHtml = asstInner.replace(/\s+/g, "") ? `<div class="asst">${asstInner}</div>` : "";
  S.asstHtml = asstHtml;
  return `
    ${slot("planToday")}
    ${isWide() ? "" : asstHtml}
    ${S.planAll ? planMod.overviewHtml(planH()) : ""}
    <div class="days" ${S.planAll ? "hidden" : ""}>
    ${t.days.map((d, i) => (i !== selI || S.planAll ? "" : (() => {
      const sch = schedule(d.id);
      const date = dayDate(i);
      const bks = ctx.dayBookings ? ctx.dayBookings(i) : [];
      const town = dayTown(i);
      const heading = d.title || town || "";
      const sub = [`${sch.length} stop${sch.length === 1 ? "" : "s"}`, dayCost(d.id) ? money(dayCost(d.id)) : "", d.title && town ? `staying in ${esc(town)}` : ""].filter(Boolean).join(" · ");
      return `<section class="day ${i === todayI ? "today" : ""}" data-day="${d.id}">
        <header class="day-head">
          <div class="dh-row">
            <div class="date-tile"><small>${date ? date.toLocaleDateString(undefined, { month: "short" }) : "Day"}</small><b>${date ? date.getDate() : i + 1}</b></div>
            <div class="dh-t" data-action="editDay" data-id="${d.id}" role="button" tabindex="0" title="Edit this day's city and title">
              <div class="day-n">Day ${i + 1}${heading ? ` · ${esc(heading)}` : ""}${i === todayI ? ` <span class="tag today-tag">Today</span>` : ""}</div>
              <div class="day-sub">${sub}${dayWeather(i)}</div>
            </div>
            <button class="day-more" data-action="editDay" data-id="${d.id}" title="Edit this day" aria-label="Edit this day"><svg class=i aria-hidden=true><use href=icons.svg#more /></svg></button>
          </div>
          <div class="day-side">${slot("dayHead", d, i)}</div>
        </header>
        ${miniRouteHtml(d, i)}
        ${sch.length || bks.length ? `<div class="tl">${dayRows(sch, bks, i, todayI)}</div>` : ""}
        ${sch.length ? "" : emptyDayHtml(d, bks.length)}
        ${sch.length ? planMod.dayMapsLinks(planH(), d.id).map((l) => `<a class="day-maps link" href="${esc(l.url)}" target="_blank" rel="noopener">${ic("map")} ${l.of > 1 ? `Google Maps, part ${l.part} of ${l.of}` : "Start this day in Google Maps"}</a>`).join("") : ""}
        <form class="day-add day-addbox" data-dayadd="${d.id}" autocomplete="off">
          <input id="dayAdd-${esc(d.id)}" name="q" type="text" enterkeyhint="done" data-draft placeholder="Add a stop or link" aria-label="Add a stop to Day ${i + 1}">
          <button type="submit" class="primary">Add</button>
          <button type="button" class="btn-s ic-b" data-action="newItem" data-day="${d.id}" title="Add with details (time, cost, notes)" aria-label="Add with details">${ic("edit")}</button>
        </form>
        <div class="day-foot">${slot("dayFoot", d, i)}</div>
      </section>`;
    })())).join("")}
    </div>
    ${t.days.length ? "" : `<div class="empty"><p>No days yet.</p><button class="btn-s primary" data-action="addDay">${ic("plus")} Add a day</button></div>`}`;
}
// An empty day: what to do next. Assistants (Akash only) are opened in their own app; the connector does the writing.
function emptyDayHtml(d, nBooked = 0) {
  const waiting = ideas();
  const fresh = ideasMod.newOnes({ S }, waiting).length;
  return `<div class="empty small day-empty"><p><b>${nBooked ? "No stops yet" : "Nothing planned yet"}</b></p>
    ${S.aiUser ? `<div class="empty-links"><button type="button" class="btn-s" data-action="openAssistant" data-to="gemini" data-day="${esc(d.id)}">Open Gemini</button><button type="button" class="btn-s" data-action="openAssistant" data-to="claude" data-day="${esc(d.id)}">Open Claude</button><button class="link" data-action="tab" data-tab="trip">Set up Gemini or Claude</button></div>` : ""}
    ${waiting.length ? `<button class="link waiting-row" data-action="tab" data-tab="ideas">${waiting.length} idea${waiting.length === 1 ? "" : "s"} waiting in Ideas${fresh ? ` · ${fresh} new since you last looked` : ""}</button>` : ""}
  </div>`;
}

// The distinct towns the trip stays in, in order of first night. Ideas can be filtered by them when there is more than one.
function tripTowns() {
  const seen = new Map();
  S.trip.days.forEach((d, i) => { const t = dayTown(i); const k = townKey(t); if (k.length > 2 && !seen.has(k)) seen.set(k, t.split(",")[0].trim()); });
  return [...seen].map(([key, name]) => ({ key, name }));
}
// Ideas (ideas.js): quiet cards, Book ahead with real dates, New marks, and Top picks (moved here from Discover).
function viewIdeas() {
  const list = ideas();
  const members = S.trip.members;
  const stats = members.map((m) => {
    const all = S.items.filter((i) => i.addedBy === m && !i.suggestedBy);
    const sched = all.filter((i) => S.trip.days.some((d) => d.id === i.dayId));
    return `<span class="stat"><b>${esc(who(m))}</b>: ${sched.length} of ${all.length} picks planned</span>`;
  }).join("");
  return ideasMod.html({
    S, esc, ic, who, firstName, CATEGORIES, vegTag, safeUrl, sourceOf, suggestedFrom, dayDate, fmtDay, now: nowDate,
    list, stats,
    bar: socialMod.ideasBar(list, members, CATEGORIES, tripTowns(), ideasMod.bookChip({ S, ic, dayDate, now: nowDate })),
    shown: socialMod.arrangeIdeas(list, members, CATEGORIES, tripTowns()),
    dest: S.trip.destination,
    topPicks: topPicksBody,
  });
}

// Friends (no AI) never see Gemini or Claude, so activity lines that name them are reworded.
function plainLog(text) {
  if (S.aiUser) return text;
  if (/^(connected|disconnected)\b.*\b(Gemini|Claude)\b/i.test(text)) return "changed the planner settings";
  return text.replace(/\b(Gemini|Claude)['\u2019]s\b/g, "the planner's").replace(/\b(Gemini|Claude)\b/g, "the planner");
}
function viewChanges() {
  if (!S.activity.length) return `<p class="empty">Changes either of you make will show up here with the time.</p>`;
  let lastDay = "";
  return `<ol class="feed">${S.activity.map((a) => {
    const d = new Date(a.at).toDateString();
    const head = d !== lastDay ? `<li class="feed-day">${new Date(a.at).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</li>` : "";
    lastDay = d;
    return head + connUndoMod.rowHtml(a, plainLog);
  }).join("")}</ol>`;
}

// Bookings for the itinerary, matched to days the way the Plan strip does it (bookings.js): a booking belongs to the day it starts,
// and a hotel also shows on the day it ends (check-out). Anything that lands on no day of the trip goes in "Other bookings".
const ymdOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function itinBookings() {
  const t = S.trip, bs = [...(t.bookings || [])].sort((a, b) => (a.start || "9").localeCompare(b.start || "9"));
  const dayStrs = t.days.map((_, i) => (dayDate(i) ? ymdOf(dayDate(i)) : ""));
  const days = dayStrs.map((d) => (d ? bs.flatMap((b) => ((b.start || "").slice(0, 10) === d ? [{ b }] : b.kind === "hotel" && (b.end || "").slice(0, 10) === d ? [{ b, out: true }] : [])) : []));
  const used = new Set(days.flat().map((x) => x.b));
  return { days, other: bs.filter((b) => !used.has(b)) };
}
function bookingLi({ b, out }) {
  const k = bookingsMod.KINDS[b.kind] || bookingsMod.KINDS.other;
  const tm = (s) => (s && s.slice(11, 16) && s.slice(11, 16) !== "00:00" ? s.slice(11, 16) : "");
  const route = [b.from, b.to].filter(Boolean).join(" → ");
  const when = out ? (tm(b.end) ? `check-out ${tm(b.end)}` : "check-out") : b.kind === "hotel" ? (tm(b.start) ? `check-in ${tm(b.start)}` : "check-in") : tm(b.start);
  const parts = [route, when, b.ref ? `Ref ${b.ref}` : "", b.address].filter(Boolean).map(esc);
  return `<li class="itin-bk">${k.icon} <b>${esc(b.title || k.label)}</b>${parts.length ? ` <span class="muted">· ${parts.join(" · ")}</span>` : ""}</li>`;
}
function viewItinerary() {
  const t = S.trip;
  const c = costs();
  const bk = itinBookings();
  return `<div class="itin">
    <div class="itin-actions"><button data-action="print"><svg class=i aria-hidden=true><use href=icons.svg#printer /></svg> Print / save as PDF</button><button data-action="copyItin">Copy as text</button>${slot("itinActions")}</div>
    <div class="itin-doc" id="itinDoc">
      <h1>${esc(t.name)}</h1>
      <p class="muted">${esc(t.destination || "")}${t.startDate ? ` · ${fmtDay(dayDate(0))} – ${fmtDay(dayDate(t.days.length - 1))}` : ""} · ${t.days.length} days · ${t.members.map((m) => esc(nameOf(m))).join(" & ")}</p>
      <p><b>Estimated cost:</b> ${money(c.total)}${t.budget ? ` of ${money(t.budget)} budget` : ""}</p>
      ${t.days.map((d, i) => {
        const sch = schedule(d.id);
        return `<section class="itin-day">
          <h2>Day ${i + 1}${dayDate(i) ? ` · ${fmtDay(dayDate(i))}` : ""}${d.title ? ` · ${esc(d.title)}` : ""}</h2>
          ${dayTown(i) ? `<p class="muted">Staying in ${esc(dayTown(i))}</p>` : ""}
          ${d.notes ? `<p>${esc(d.notes)}</p>` : ""}
          ${bk.days[i]?.length ? `<ul class="itin-bks">${bk.days[i].map(bookingLi).join("")}</ul>` : ""}
          ${sch.length ? `<ul>${sch.map((s, k) => {
            const leg = (k || s.it.travel?.fromPrevDay) && MODES[s.it.travel?.mode] ? `<li class="itin-leg">${MODES[s.it.travel.mode].icon} ${MODES[s.it.travel.mode].label}${s.it.travel.minutes ? `, ${dur(+s.it.travel.minutes)}` : ""}${Number(s.it.travel.cost) ? `, ${money(s.it.travel.cost)}` : ""}${s.it.travel.notes ? ` (${esc(s.it.travel.notes)})` : ""}</li>` : "";
            return `${leg}<li><b>${fromMin(s.start)}–${fromMin(s.end)}</b> ${CATEGORIES[s.it.category]?.icon || ""} ${esc(s.it.title)}${s.it.location ? ` <span class="muted">· ${esc(s.it.location)}</span>` : ""}${Number(s.it.cost) ? ` · ${money(s.it.cost)}` : ""}${s.it.notes ? `<div class="muted small">${esc(s.it.notes)}</div>` : ""}</li>`;
          }).join("")}</ul>` : bk.days[i]?.length ? "" : `<p class="muted">Free day.</p>`}
          <p class="muted small">Day total: ${money(dayCost(d.id))}</p>
        </section>`;
      }).join("")}
      ${bk.other.length ? `<section class="itin-day"><h2>Other bookings</h2><ul class="itin-bks">${bk.other.map((b) => bookingLi({ b })).join("")}</ul></section>` : ""}
    </div>
  </div>`;
}

/* ----------------------------------------------------- destination + discover */
const GUIDE_MIN = { see: 90, do: 120, eat: 75, drink: 60, sleep: 60, buy: 60 };
function dayWeather(i) {
  const w = S.trip.weather?.days?.[i];
  if (!w || !Number.isFinite(w.max)) return "";
  const rain = w.rainPct != null ? (w.rainPct >= 40 ? ` · ${w.rainPct}% rain` : "") : w.rain >= 2 ? " · rainy" : "";
  const typ = S.trip.weather.kind !== "forecast" ? "~" : "";
  return ` <span class="wx" title="${typ ? "Typical weather: the same date last year" : "Forecast"}">${wxIcon(w.icon)} ${typ}${w.max}°/${typ}${w.min}°${rain}</span>`;
}
// Short weather for the day strip: icon and high, with a tilde when it is typical weather, not a forecast.
function wxShort(i) {
  const w = S.trip.weather?.days?.[i];
  if (!w || !Number.isFinite(w.max)) return "";
  return `<em class="wxs" title="${S.trip.weather.kind === "forecast" ? "Forecast" : "Typical weather (same date last year)"}">${wxIcon(w.icon)}${S.trip.weather.kind === "forecast" ? "" : "~"}${w.max}°</em>`;
}
// Weather right now at the destination, for the Trip screen. Fetched at most every 30 minutes, never written to the trip.
function ensureCurrentWx() {
  const t = S.trip, c = S.curWx;
  if (!t?.place || t.place.lat == null || S.curWxBusy) return;
  if (c && c.tripId === S.tripId && Date.now() - c.at < 30 * 60e3) return;
  if (S.curWxTried === S.tripId + ":" + Math.floor(Date.now() / (5 * 60e3))) return;
  S.curWxTried = S.tripId + ":" + Math.floor(Date.now() / (5 * 60e3));
  S.curWxBusy = true;
  fetchCurrent(t.place.lat, t.place.lng).then((w) => { S.curWx = { ...w, tripId: S.tripId }; render(); }).catch(() => {}).finally(() => { S.curWxBusy = false; });
}
async function ensureDestination(force = false) {
  const t = S.trip;
  if (!t?.destination || S.destBusy) return;
  const wantW = `${t.startDate}|${t.days.length}`;
  const tripId = S.tripId;
  // A trip whose travel guide was read by an older version of the app: read it again. Days are never filled here;
  // they fill only when someone asks (Gemini or Claude through the connector).
  const upgrade = !force && t.place?.for === t.destination && t.guide?.for === t.destination && (t.guide.v || 1) < GUIDE_V && S.upgraded !== tripId;
  if (upgrade) S.upgraded = tripId;
  if (!force && !upgrade && t.place?.for === t.destination) {
    const stale = t.weather?.kind === "forecast" && Date.now() - (t.weather.fetchedAt || 0) > 6 * 3600e3;
    if (t.place.lat != null && (t.weather?.for !== wantW || stale) && S.weatherTried !== wantW + tripId) {
      S.destBusy = true;
      S.weatherTried = wantW + tripId;
      try {
        const w = await fetchWeather(t.place.lat, t.place.lng, t.startDate, t.days.length);
        await S.store.updateTrip(tripId, { weather: { ...w, for: wantW } });
      } catch (e) {
        console.warn(e);
      } finally {
        S.destBusy = false;
      }
    }
    return;
  }
  // If the other person is already loading it, let them.
  if (!force && t.destLoading?.for === t.destination && t.destLoading.by !== S.me.email && Date.now() - t.destLoading.at < 60000) return;
  S.destBusy = true;
  render();
  try {
    await S.store.updateTrip(tripId, { destLoading: { for: t.destination, at: Date.now(), by: S.me.email } });
    const d = await loadDestination(t);
    await S.store.updateTrip(tripId, { place: d.place, weather: d.weather ? { ...d.weather, for: wantW } : null, guide: d.guide, destLoading: null });
  } catch (e) {
    console.warn(e);
    await S.store.updateTrip(tripId, { destLoading: null }).catch(() => {});
  } finally {
    S.destBusy = false;
    render();
  }
}
function guideToItem(l) {
  return {
    title: l.name, description: l.content || "", image: l.image || "", siteName: "Wikivoyage",
    location: l.address || l.name, ...(l.lat ? { lat: l.lat, lng: l.lng } : {}), url: l.url || "",
    category: l.category, dayId: null, order: 0, time: "", durationMin: GUIDE_MIN[l.type] || 60, cost: 0, mustDo: false,
    notes: [l.price && "Price: " + l.price, l.hours && "Hours: " + l.hours].filter(Boolean).join(" · "),
    ...(l.category === "food" && vegLevel(l) ? { veg: vegLevel(l) } : {}),
    suggestedBy: "guide", addedBy: S.me.email, addedByName: S.me.name, addedAt: Date.now(), ...stampMe(),
  };
}
// Stops nobody has touched since they were added; waitFor polls until a condition holds.
const untouched = (i) => !i.userEdited && !(i.updatedAt && i.addedAt && i.updatedAt - i.addedAt > 120000 && i.updatedBy && i.updatedBy !== i.addedBy);
const waitFor = async (ok, ms = 4000) => { for (let n = 0; n < ms / 100 && !ok(); n++) await new Promise((r) => setTimeout(r, 100)); };
const inTrip = (name) => S.items.find((i) => i.title.trim().toLowerCase() === String(name).trim().toLowerCase());
const mapsQ = (loc) => {
  const d = S.trip?.destination || "";
  return encodeURIComponent(d && !loc.toLowerCase().includes(d.split(",")[0].toLowerCase()) ? `${loc}, ${d}` : loc);
};

// Stops and ideas flag only a place with NO vegetarian options (flagOnly); Discover also shows the positive "Veg options" tag. An unchecked place shows nothing.
function vegTag(level, note = "", flagOnly = false) {
  const tip = note ? ` title="${esc(note)}"` : "";
  if (level === "no") return `<span class="tag nonveg-tag"${tip}><svg class=i aria-hidden=true><use href=icons.svg#alert /></svg> No vegetarian options</span>`;
  if (level === "yes" && !flagOnly) return `<span class="tag veg-tag"${tip}><svg class=i aria-hidden=true><use href=icons.svg#leaf /></svg> Veg options</span>`;
  return "";
}
function discoverCard(x, src, idx) {
  const cat = CATEGORIES[x.category] || CATEGORIES.other;
  const there = inTrip(x.name);
  const img = safeUrl(x.image);
  return `<article class="dcard">
    <div class="d-img ${img ? "" : "ph"}">${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.classList.add('ph');this.remove()">` : ""}<span class="d-cat">${cat.icon} ${cat.label}</span></div>
    <div class="d-body">
      <div class="d-title">${esc(x.name)}</div>
      <div class="d-meta">
        ${x.rating ? `<span class="star"><svg class=i aria-hidden=true><use href=icons.svg#star /></svg> ${esc(x.rating)}${x.reviews ? ` (${Number(x.reviews).toLocaleString()})` : ""}</span>` : ""}
        ${x.priceLevel ? `<span>${esc(x.priceLevel)}</span>` : ""}
        ${x.price ? `<span>${esc(x.price)}</span>` : ""}
        ${x.area ? `<span><svg class=i aria-hidden=true><use href=icons.svg#pin /></svg> ${esc(x.area)}</span>` : ""}
        ${x.category === "food" ? vegTag(vegLevel(x)) : ""}
      </div>
      <p class="d-desc">${esc((x.why || x.content || x.address || "").slice(0, 180))}</p>
      <div class="d-act">
        ${there ? `<span class="added"><svg class=i aria-hidden=true><use href=icons.svg#check /></svg> ${there.dayId && S.trip.days.some((d) => d.id === there.dayId) ? dayLabel(there.dayId) : "In ideas"}</span>` : `<button class="btn-s primary" data-action="discAdd" data-src="${src}" data-id="${idx}">＋ Add</button>`}
        <a class="btn-s" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${mapsQ(x.address || x.area || x.name)}">Map</a>
      </div>
    </div>
  </article>`;
}
// Top picks: filter chips, the Gemini/Claude picks (AI users) and the travel-guide picks. Shown in Ideas (S.picksOpen).
function topPicksBody() {
  const t = S.trip;
  if (!t.destination) return `<p class="muted small">Add a destination to see top sights, food and places to stay.</p>`;
  const loading = S.destBusy || (t.destLoading && Date.now() - t.destLoading.at < 60000);
  const f = S.discFilter || "all";
  const filters = [["all", "All"], ["sight", "<svg class=i aria-hidden=true><use href=icons.svg#landmark /></svg> Sights"], ["activity", "<svg class=i aria-hidden=true><use href=icons.svg#ticket /></svg> Do"], ["food", "<svg class=i aria-hidden=true><use href=icons.svg#food /></svg> Eat & drink"], ["stay", "<svg class=i aria-hidden=true><use href=icons.svg#hotel /></svg> Stay"], ["nature", "<svg class=i aria-hidden=true><use href=icons.svg#leaf /></svg> Nature"], ["shopping", "<svg class=i aria-hidden=true><use href=icons.svg#shop /></svg> Shop"]];
  const ok = (x) => f === "all" || x.category === f;
  const guide = (t.guide?.for === t.destination ? t.guide.listings : []).map((x, i) => [x, i]).filter(([x]) => ok(x))
    .sort(([a], [b]) => (a.category === "food" && !vegOk(a)) - (b.category === "food" && !vegOk(b)));
  return `
    <div class="chips">${filters.map(([k, l]) => `<button class="chip ${f === k ? "on" : ""}" data-action="discFilter" data-id="${k}">${l}</button>`).join("")}</div>

    <section class="d-sec">
      <div class="d-head"><h3><svg class=i aria-hidden=true><use href=icons.svg#note /></svg> Travel guide picks</h3><button class="btn-s" data-action="refreshDest" ${loading ? "disabled" : ""}>${loading ? "Loading…" : "Refresh"}</button></div>
      ${guide.length ? `<div class="dgrid">${guide.map(([x, i]) => discoverCard(x, "guide", i)).join("")}</div>`
        : `<p class="muted small">${loading ? "Loading the guide for " + esc(t.destination) + "…" : "No guide listings found for this destination. Try a city name, e.g. “Ubud” rather than “Bali”."}</p>`}
      ${t.guide?.source ? `<p class="muted small">From <a href="${esc(t.guide.source)}" target="_blank" rel="noopener">Wikivoyage</a>, the free travel guide.</p>` : ""}
    </section>
  `;
}
function viewDiscover() {
  const t = S.trip;
  if (!t.destination) return `<div class="empty-state"><div class="es-ic"><svg class=i aria-hidden=true><use href=icons.svg#compass /></svg></div><p>Add a destination to see top sights, food and places to stay.</p><button class="primary" data-action="editTrip">Add destination</button></div>`;
  const w = t.weather?.days || [];
  return `<div class="discover">
    ${slot("discoverTop")}
    ${w.length ? `<div class="wx-strip">${w.map((d, i) => `<div class="wx-day"><div class="muted small">${dayDate(i) ? dayDate(i).toLocaleDateString(undefined, { weekday: "short" }) : "Day " + (i + 1)}</div><div class="wx-ic">${wxIcon(d.icon)}</div><div><b>${d.max}°</b> <span class="muted">${d.min}°</span></div></div>`).join("")}</div>
      <p class="muted small">${t.weather.kind === "forecast" ? "Weather forecast for your dates." : "Weather on the same dates last year, as a guide. The forecast appears about two weeks before you go."}</p>` : ""}
    ${prefsCard()}
    <button class="btn-s primary" data-action="topPicks">${ic("sparkle")} Top picks for ${esc(t.destination)} are in Ideas</button>
  </div>`;
}

function prefsCard() {
  const t = S.trip, p = profileOf(t);
  const mode = chooseMode(p, t);
  const tip = vegTip(t.destination);
  return `<section class="d-sec prefs-card">
    <div class="d-head"><h3><svg class=i aria-hidden=true><use href=icons.svg#heart /></svg> Planned around your preferences</h3><button class="btn-s" data-action="editProfile">Edit</button></div>
    <ul class="prefs-list small">
      <li><svg class=i aria-hidden=true><use href=icons.svg#egg /></svg> ${esc(p.diet)}</li>
      <li>${mode === "slow" ? "<svg class=i aria-hidden=true><use href=icons.svg#palm /></svg> Slow pace: 1–2 anchors a day" : "<svg class=i aria-hidden=true><use href=icons.svg#skyline /></svg> Full days: 3–4 sights a day, 4 when it's cool"}${p.pace === "auto" ? " (picked for this destination)" : ""}</li>
      ${p.rest ? "<li><svg class=i aria-hidden=true><use href=icons.svg#coffee /></svg> A rest block every day, timed to the heat and sunset</li>" : ""}
      ${p.splurges ? "<li><svg class=i aria-hidden=true><use href=icons.svg#sparkle /></svg> One splurge each: food, stay, experience</li>" : ""}
      <li><svg class=i aria-hidden=true><use href=icons.svg#food /></svg> Street food and markets, plus one notable restaurant</li>
      ${p.linksToDays ? "<li><svg class=i aria-hidden=true><use href=icons.svg#link /></svg> Places from your shared links go straight onto the best day</li>" : "<li><svg class=i aria-hidden=true><use href=icons.svg#link /></svg> Places from your shared links wait in Ideas until you move them to a day</li>"}
    </ul>
    ${tip ? `<p class="small veg-tip"><svg class=i aria-hidden=true><use href=icons.svg#speech /></svg> ${esc(tip)}</p>` : ""}
  </section>`;
}
function editProfile() {
  const p = profileOf(S.trip);
  const ta = (name, label) => `<label>${label}<textarea name="${name}" rows="2">${esc(p[name])}</textarea></label>`;
  openModal(`<h3><svg class=i aria-hidden=true><use href=icons.svg#heart /></svg> Our preferences</h3>
    <p class="muted small">Used for the plan checks. Everyone on the trip can change these.</p>
    <label>Pace<select name="pace">${[["auto", "Pick per destination (cities full, beaches and hills slow)"], ["dense", "Full days"], ["slow", "Slow"]].map(([v, l]) => `<option value="${v}" ${p.pace === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
    <label>Home city<input name="home" value="${esc(p.home || "")}" placeholder="e.g. Mumbai" autocomplete="off"></label>
    ${ta("diet", "Food we eat")}${ta("food", "Where we like to eat")}${ta("stays", "Stays")}${ta("interests", "Interests")}
    <label class="row"><input type="checkbox" name="rest" ${p.rest ? "checked" : ""}> A rest block every day</label>
    <label class="row"><input type="checkbox" name="splurges" ${p.splurges ? "checked" : ""}> One splurge each in food, stay and experience</label>
    <label class="row"><input type="checkbox" name="linksToDays" ${p.linksToDays ? "checked" : ""}> Put places from shared links straight onto the best day (off: they wait in Ideas)</label>`,
    async (f) => {
      const next = { ...p, home: (f.home || "").trim(), pace: f.pace, diet: f.diet.trim(), food: f.food.trim(), stays: f.stays.trim(), interests: f.interests.trim(), rest: !!f.rest, splurges: !!f.splurges, linksToDays: !!f.linksToDays };
      delete next.autoPlace; // the old on-by-default switch
      await S.store.txTrip(S.tripId, () => ({ profile: next, ...stampMe() }));
      await log("updated the trip preferences");
    });
}

/* ---------------------------------------------------------------------- AI */
function planSnapshot() {
  const t = S.trip;
  const stop = (it) => ({
    id: it.id, title: it.title, category: it.category, location: it.location || undefined, fixedTime: it.time || undefined,
    durationMin: it.durationMin, cost: it.cost || undefined, mustDo: it.mustDo || undefined,
    addedBy: it.suggestedBy ? "suggestion" : nameOf(it.addedBy), notes: it.notes || undefined,
    travelToHere: it.travel?.mode ? { mode: it.travel.mode, minutes: it.travel.minutes } : undefined,
  });
  const snap = {
    destination: t.destination, startDate: t.startDate || undefined, currency: t.currency, budget: t.budget || undefined,
    plannedTotal: costs().total, travellers: t.members.map(nameOf), prefs: t.prefs || {}, preferences: profileText(profileOf(t)),
    days: t.days.map((d, i) => ({
      day: i + 1, date: dayDate(i)?.toDateString(), title: d.title || undefined, stayingIn: d.base || undefined,
      weather: t.weather?.days?.[i] ? `${t.weather.days[i].max}/${t.weather.days[i].min}°C${t.weather.kind === "typical" ? " (typical)" : ""}` : undefined,
      schedule: schedule(d.id).map((s) => ({ ...stop(s.it), estStart: fromMin(s.start) })),
    })),
    ideasNotScheduled: ideas().map(stop).slice(0, 40),
  };
  for (const fn of REG.slots.snapshot || []) {
    try { fn(snap); } catch (e) { console.error("slot snapshot", e); }
  }
  return snap;
}
function smartAll() {
  return analyse({ trip: S.trip, items: S.items, dayItems, ideas, who, money, total: costs().total, budgetFig: ctx.budget?.figures(), inr: (n) => money(n, "INR"), profile: profileOf(S.trip) });
}
// Does one suggestion (or one row of a grouped one) when asked. Always with Undo and an Activity entry; checks never act alone.
async function checkDo(id, rowId) {
  const card = smartAll().find((x) => x.id === id);
  const act = rowId ? card?.rows?.find((r) => r.id === rowId)?.act : card?.act;
  const title = rowId ? card.rows.find((r) => r.id === rowId).title : card?.title;
  if (!act) return;
  if (act.tab) { S.askOpen = false; S.tab = act.tab; return render(); }
  const before = [], created = [];
  const keep = (it, keys) => { if (it && !before.some(([i]) => i === it.id)) before.push([it.id, Object.fromEntries(keys.map((k) => [k, it[k] === undefined ? (k === "travel" ? null : "") : it[k]]))]); };
  const ups = [];
  for (const c of act.changes) {
    const it = c.id && S.items.find((x) => x.id === c.id);
    if (c.type === "item" && it) { keep(it, Object.keys(c.patch)); ups.push([c.id, { ...c.patch, ...stampMe() }]); }
    else if (c.type === "order") c.ids.forEach((iid, k) => { const x = S.items.find((y) => y.id === iid); if (x) { keep(x, ["order"]); ups.push([iid, { order: k + 1, ...stampMe() }]); } });
    else if (c.type === "add") created.push(await S.store.addItem(S.tripId, { ...c.item, order: dayItems(c.item.dayId).length + 1, addedBy: S.me.email, addedByName: S.me.name, addedAt: Date.now(), ...stampMe() }));
  }
  if (ups.length) await S.store.batchUpdateItems(S.tripId, ups);
  const what = `${act.label.toLowerCase()}: ${title}`;
  await log(what);
  await touchTrip();
  const restore = stopsMod.restoreOrder(before, what);
  stopsMod.undoBar(`Done: ${title}`, async () => {
    for (const cid of created) await S.store.deleteItem(S.tripId, cid).catch(() => {});
    await restore();
    if (created.length) { await log(`undid: ${what}`); await touchTrip(); }
  });
  render();
}
function smartList() {
  let dismissed = new Set();
  try { dismissed = new Set(JSON.parse(localGet("dismiss-" + S.tripId) || "[]")); } catch {}
  return smartAll().filter((x) => !dismissed.has(x.id));
}
async function runAnalyse() {
  S.analysing = "Looking up places…";
  render();
  try {
    const found = await locateAll(S.items, S.trip.destination, (k, n, title) => {
      S.analysing = `Finding ${k}/${n}: ${title.slice(0, 24)}`;
      render();
    });
    if (found.length) await S.store.batchUpdateItems(S.tripId, found);
    const ok = found.filter(([, p]) => !p.geoFailed).length;
    toast(found.length ? `Found ${ok} of ${found.length} places on the map.` : "All places are already on the map.");
  } catch (e) {
    toast("Couldn't look up places: " + e.message);
  } finally {
    S.analysing = null;
    render();
  }
}
// Order for a new stop with a fixed time: just before the first later fixed-time stop of the day.
function orderForTime(dayId, time) {
  if (!dayId) return 0;
  const t = toMin(time);
  const list = dayItems(dayId);
  const sch = schedule(dayId);
  const k = t == null ? -1 : sch.findIndex((x) => x.start > t || (toMin(x.it.time) != null && toMin(x.it.time) > t));
  if (k < 0) return nextOrder(dayId);
  return k === 0 ? list[0].order - 1 : (list[k - 1].order + list[k].order) / 2;
}
/* ------------------------------------------------------------------ modals */
// Who can create trips (admins only): the list lives in creators/{email}.
function creatorsOpen() {
  if (!S.aiUser) return;
  let list = [], unsub = null;
  const paint = () => {
    const el = $form.querySelector("[data-creators]");
    if (!el) return unsub?.();
    el.innerHTML = list.length ? list.sort((a, b) => a.email.localeCompare(b.email)).map((c) => `<li><span>${esc(c.email)}${c.email === S.me.email ? ' <small class="muted">(you)</small>' : ""}</span>${c.email === S.me.email ? "" : `<button type="button" class="btn-s danger" data-rm="${esc(c.email)}">Remove</button>`}</li>`).join("") : `<li class="muted small">Just you for now.</li>`;
  };
  $form.innerHTML = `<h3>Who can create trips</h3>
    <p class="muted small">These people can start new trips. Anyone else who signs in can only join trips they are invited to.</p>
    <ul class="creators-list" data-creators></ul>
    <label>Add an email<input name="email" type="email" autocomplete="off" placeholder="name@gmail.com" data-cr-email></label>
    <div class="m-actions"><button type="button" data-close>Done</button><button type="button" class="primary" data-cr-add>Add</button></div>`;
  $form.querySelector("[data-close]").onclick = () => $modal.close();
  $form.onsubmit = (e) => { e.preventDefault(); $form.querySelector("[data-cr-add]").click(); };
  const add = async () => {
    const inp = $form.querySelector("[data-cr-email]"), email = inp.value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast("Enter a full email address.");
    try { await S.store.addCreator(email, S.me.email); inp.value = ""; toast(`${email} can now create trips.`); } catch (e) { toast(friendlyError(e).text); }
  };
  $form.querySelector("[data-cr-add]").onclick = add;
  $form.querySelector("[data-creators]").onclick = async (e) => {
    const b = e.target.closest("[data-rm]");
    if (!b) return;
    try { await S.store.removeCreator(b.dataset.rm); toast(`${b.dataset.rm} can no longer create trips.`); } catch (er) { toast(friendlyError(er).text); }
  };
  unsub = S.store.watchCreators((l) => { list = l; paint(); }, () => {});
  $modal.addEventListener("close", () => unsub?.(), { once: true });
  $modal.showModal();
  syncLayers();
}
function openModal(html, onSubmit) {
  $form.innerHTML = html + `<div class="m-actions"><button type="button" value="cancel" data-close>Cancel</button><button class="primary" value="ok">Save</button></div>`;
  $form.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => $modal.close()));
  let pending = false; // a second tap on Save while the first is still saving must not save twice
  const mine = async (e) => {
    e.preventDefault();
    if (pending) return;
    pending = true;
    const fd = Object.fromEntries(new FormData($form).entries());
    fd._submitter = e.submitter?.value;
    const okBtn = $form.querySelector("button[value=ok]");
    if (okBtn) okBtn.disabled = true;
    try {
      // A step that opened the next step took over the form in place: keep the dialog open.
      if ((await onSubmit(fd, e.submitter)) !== false && $form.onsubmit === mine) $modal.close();
    } catch (err) {
      console.error(err);
      const fe = friendlyError(err);
      toast(fe.text);
      if (fe.gone) $modal.close();
    } finally {
      pending = false;
      if (okBtn) okBtn.disabled = false;
    }
  };
  $form.onsubmit = mine;
  modalDirty = false; // a step swapped in place starts clean
  if (!$modal.open) $modal.showModal();
  syncLayers();
  $form.querySelector("input:not([type=radio]),select,textarea")?.focus();
}
const opt = (obj, sel) => Object.entries(obj).map(([k, v]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${v.label}</option>`).join("");
const dayOpts = (sel) => `<option value="">Ideas (not on a day yet)</option>` + S.trip.days.map((d, i) => `<option value="${d.id}" ${d.id === sel ? "selected" : ""}>Day ${i + 1}${dayDate(i) ? " · " + fmtDay(dayDate(i)) : ""}${d.title ? " · " + esc(d.title) : ""}</option>`).join("");

function tripForm(t = {}) {
  return `<h3>${t.id ? "Edit trip" : "New trip"}</h3>
    <label>Trip name<input name="name" required value="${esc(t.name || "")}" placeholder="e.g. Bali anniversary"></label>
    <label>Destination<input name="destination" value="${esc(t.destination || "")}" placeholder="e.g. Bali, Indonesia"></label>
    <div class="grid2">
      <label>Start date<input name="startDate" type="date" value="${esc(t.startDate || "")}"></label>
      <label>Number of days<input name="numDays" type="number" min="1" max="60" value="${(t.days || []).length || 3}"></label>
    </div>
    <div class="grid2">
      <label>Expected budget<input name="budget" type="number" min="0" max="100000000" inputmode="decimal" value="${esc(t.budget || "")}"></label>
      <label>Currency<select name="currency">${CURRENCIES.map((c) => `<option ${c === (t.currency || "INR") ? "selected" : ""}>${c}</option>`).join("")}</select></label>
    </div>
    ${t.id ? `<div class="trip-danger">${t.owner === S.me?.email ? `<button type="button" class="danger link" data-action="deleteTrip">Delete this trip</button>` : ""}</div>` : ""}`;
}

// Whitespace is not a name. Returns the thing to tell the person, or "" when the form is fine.
function tripFormProblem(f) {
  if (!String(f.name || "").trim()) return "Give it a name";
  if (String(f.destination || "") && !String(f.destination).trim()) return "Add a destination, or leave it empty";
  return "";
}
async function newTrip() {
  if (!canCreate()) return toast("Only approved people can start a trip. Ask for an invite link instead.");
  openModal(tripForm(), async (f) => {
    const bad = tripFormProblem(f);
    if (bad) return toast(bad), false;
    const n = Math.max(1, Math.min(60, +f.numDays || 3));
    const now = Date.now();
    const id = await S.store.createTrip({
      name: f.name.trim(),
      destination: f.destination.trim(),
      startDate: f.startDate || "",
      budget: +f.budget || 0,
      currency: f.currency,
      days: Array.from({ length: n }, () => ({ id: uid(), title: "", base: "", notes: "" })),
      extras: [],
      owner: S.me.email,
      members: [S.me.email],
      memberNames: { [S.me.email]: S.me.name },
      profile: S.trips.find((x) => x.profile)?.profile || { ...DEFAULT_PROFILE },
      createdAt: now,
      ...stampMe(),
    });
    S.tripId = id;
    await log(`created the trip “${f.name.trim()}”`);
    openTrip(id);
  });
}

// Moves the stops on these days back to Ideas (no day, no order, no time) and takes out the Rest & recharge blocks. Returns how many stops went.
async function releaseDays(dayIds) {
  const ids = new Set(dayIds);
  const list = S.items.filter((it) => ids.has(it.dayId));
  const back = list.filter((it) => !it.rest), rest = list.filter((it) => it.rest);
  if (back.length) await S.store.batchUpdateItems(S.tripId, back.map((it) => [it.id, { dayId: null, order: 0, time: "", ...stampMe() }]));
  if (rest.length) await S.store.deleteItems(S.tripId, rest.map((it) => it.id));
  return back.length;
}
const dayRange = (a, b) => (a === b ? `Day ${a}` : `Days ${a}-${b}`);
function editTrip() {
  const t = S.trip;
  const wasOwner = t.owner === S.me.email;
  openModal(tripForm(t), async (f) => {
    const bad = tripFormProblem(f);
    if (bad) return toast(bad), false;
    const n = Math.max(1, Math.min(60, +f.numDays || askedDays));
    const delta = n - askedDays; // relative to the form: leaving the number alone never touches the days
    const patch = {};
    if (f.name.trim() !== asked.name.trim()) patch.name = f.name.trim();
    if (f.destination.trim() !== asked.destination.trim()) patch.destination = f.destination.trim();
    if ((f.startDate || "") !== (asked.startDate || "")) patch.startDate = f.startDate || "";
    if ((+f.budget || 0) !== (+asked.budget || 0)) patch.budget = +f.budget || 0;
    if (f.currency !== asked.currency) patch.currency = f.currency;
    // Fewer days: the stops on the dropped days go back to Ideas first, after asking.
    const cur0 = S.trip.days;
    const keep = delta < 0 ? Math.max(1, cur0.length + delta) : cur0.length;
    const dropped = cur0.slice(keep);
    if (dropped.length) {
      const stops = S.items.filter((it) => dropped.some((d) => d.id === it.dayId));
      const real = stops.filter((it) => !it.rest).length;
      if (stops.length && !(await askDialog(`${dayRange(keep + 1, cur0.length)} ${dropped.length === 1 ? "has" : "have"} ${real} stop${real === 1 ? "" : "s"}. They'll go back to Ideas.`, "Remove days"))) return false;
      await releaseDays(dropped.map((d) => d.id));
    }
    if (!Object.keys(patch).length && !delta) return;
    await S.store.txTrip(S.tripId, (cur) => {
      const out = { ...patch, ...stampMe() };
      const days = cur.days || [];
      if (delta > 0) out.days = days.concat(Array.from({ length: delta }, () => ({ id: uid(), title: "", base: "", notes: "" })));
      else if (delta < 0) out.days = days.slice(0, Math.max(1, days.length + delta));
      return out;
    });
    const was = cur0.length, now = Math.max(1, was + delta);
    const changes = [];
    if (delta) changes.push(`changed the trip from ${was} to ${now} days`);
    if ("budget" in patch) changes.push(`set the budget to ${money(patch.budget, f.currency)}`);
    if ("startDate" in patch) changes.push(`moved the start date to ${f.startDate ? fmtDay(new Date(f.startDate + "T00:00")) : "unset"}`);
    if ("name" in patch || "destination" in patch) changes.push(`renamed the trip to “${f.name.trim()}${f.destination.trim() ? " · " + f.destination.trim() : ""}”`);
    for (const c of changes) await log(c);
  });
  // What the form showed when it opened: only what the person changes is sent, so the partner's edits survive.
  const fv = (k) => $form.elements[k].value;
  const asked = { name: fv("name"), destination: fv("destination"), startDate: fv("startDate"), budget: fv("budget"), currency: fv("currency") };
  const askedDays = Math.max(1, Math.min(60, +fv("numDays") || t.days.length));
  $form.querySelector("[data-action=deleteTrip]")?.addEventListener("click", async () => {
    if (!wasOwner) return;
    if (!(await askDialog("Delete this trip for everyone? This can't be undone.", "Delete trip"))) return;
    $modal.close();
    const id = S.tripId, tok = ctx.bridgeToken();
    goHome();
    try {
      await S.store.deleteTrip(id, tok);
    } catch (err) {
      console.error(err);
      toast(friendlyError(err).text);
      return openTrip(id);
    }
    if (tok) await S.store.updatePrivate(S.me.email, { bridges: { [id]: null } }).catch(() => {});
    toast("Trip deleted.");
  });
}

// The invite link: `joins/{code}` points at the trip; the owner can make, share and reset it.
const joinUrl = (code) => location.origin + location.pathname + "#join=" + code;
function randCode() {
  const a = new Uint8Array(24);
  crypto.getRandomValues(a);
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  return [...a].map((n) => abc[n % 62]).join("");
}
async function makeJoin(reset) {
  const old = S.trip.join?.code;
  const code = randCode();
  await S.store.createJoin(code, { tripId: S.tripId, by: S.me.email, at: Date.now() });
  await S.store.updateTrip(S.tripId, { join: { code, at: Date.now() }, ...stampMe() });
  if (old) await S.store.deleteJoin(old).catch(() => {});
  await log(reset ? "made a new invite link" : "made an invite link");
  return code;
}
function invite() {
  const t = S.trip, owner = t.owner === S.me.email;
  const jc = t.join?.code;
  openModal(`<h3>Who's planning this trip</h3>
    <ul class="members">${t.members.map((m) => `<li>${esc(nameOf(m))} <span class="muted">${esc(m)}</span>${m === t.owner ? ` <span class="tag">owner</span>` : ""}${owner && m !== S.me.email ? ` <button type="button" class="btn-s danger" data-action="removeMember" data-id="${esc(m)}">Remove</button>` : ""}</li>`).join("")}</ul>
    ${owner ? "" : `<p><button type="button" class="danger link" data-action="leaveTrip">Leave this trip</button></p>`}
    ${owner ? `<section class="join-sec"><h4>Invite link</h4>
      <p class="muted small">Anyone with the link can join this trip after signing in. Reset it to stop the old link working.</p>
      ${jc ? `<input class="join-url" readonly value="${esc(joinUrl(jc))}" aria-label="Invite link">
        <div class="row"><button type="button" class="btn-s primary" data-action="joinShare">Share</button><button type="button" class="btn-s" data-action="joinCopy">Copy</button><button type="button" class="btn-s" data-action="joinReset">Reset link</button></div>`
        : `<button type="button" class="btn-s primary" data-action="joinMake">Create invite link</button>`}</section>` : ""}
    <label>Invite by Google email${S.store.mode === "demo" ? `<input name="email" placeholder="Their name">` : `<input name="email" type="email" placeholder="partner@gmail.com" required>`}</label>
    <p class="muted small">${S.store.mode === "demo"
      ? "Demo mode: type a name, then open another tab and sign in with that same name."
      : `They sign in at <b>${esc(location.origin + location.pathname)}</b> with that Google account and the trip appears for them.`}</p>`,
    async (f) => {
      let email = (f.email || "").trim().toLowerCase();
      if (!email) return;
      if (S.store.mode === "demo" && !email.includes("@")) email = email.replace(/[^a-z0-9]+/g, ".") + "@demo";
      if (t.members.includes(email)) return toast("Already on this trip."), false;
      await S.store.txTrip(S.tripId, (cur) => ({ members: [...new Set([...(cur.members || []), email])], ...stampMe() }));
      await log(`invited ${email}`);
      toast("Invited. Send them the link to this page.");
    });
}

// Stop costs can be typed in the local money (euros in Rome). The trip keeps its own currency for budgets and checks:
// `cost` is always in the trip currency, `costLocal` ({ amount, cur }) remembers what was typed and is shown on the stop.
const costText = (it) => (it.costLocal?.cur && it.costLocal.cur !== (S.trip?.currency || "INR") ? `${money(it.costLocal.amount, it.costLocal.cur)} <span class="muted">(${money(it.cost)})</span>` : money(it.cost));
function costCurRow(it, dayId) {
  const home = S.trip?.currency || "INR";
  const di = S.trip?.days?.findIndex((d) => d.id === (it.dayId ?? dayId)) ?? -1;
  const local = di >= 0 ? ctx.local?.dayCurrency(di) || "" : "";
  const cur = it.costLocal?.cur || (it.cost ? home : local || home);
  const list = [...new Set([home, local, cur, ...CURRENCIES].filter(Boolean))];
  return `<label>Cost is in<select name="costCur">${list.map((c) => `<option ${c === cur ? "selected" : ""}>${c}</option>`).join("")}</select>${local && local !== home ? `<span class="muted small"> ${esc(local)} is the money here</span>` : ""}</label>`;
}
// Turns the typed cost into the trip currency. Returns false (and says why) when there is no rate yet.
async function settleCost(data) {
  const home = S.trip?.currency || "INR";
  const typed = data.cost, cur = data.costCur;
  delete data.costCur;
  if (!typed || !cur || cur === home) { data.costLocal = null; return true; }
  const rate = await kitMod.rateFor(cur).catch(() => 0);
  if (!(rate > 0)) { toast(`No ${cur} to ${home} rate yet. Try again online, or enter the cost in ${home}.`); return false; }
  data.cost = Math.round(typed * rate * 100) / 100;
  data.costLocal = { amount: typed, cur };
  return true;
}
function itemForm(it = {}, dayId) {
  return `<h3>${it.id ? "Edit" : "New"} place</h3>
    ${safeUrl(it.image) ? `<img class="m-img" src="${esc(it.image)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}
    <label>Name<input name="title" required value="${esc(it.title || "")}"></label>
    <label>Location / address<input name="location" value="${esc(it.location || "")}" placeholder="Used for maps and directions"></label>
    <div class="grid2">
      <label>Type<select name="category">${opt(CATEGORIES, it.category || "sight")}</select></label>
      <label>Day<select name="dayId">${dayOpts(it.dayId ?? dayId ?? "")}</select></label>
    </div>
    <div class="grid3">
      <label>Fixed time <span class="muted small">(optional)</span><input name="time" type="time" value="${esc(it.time || "")}"></label>
      <label>How long (min)<input name="durationMin" type="number" min="0" step="15" value="${esc(it.durationMin || 60)}"></label>
      <label>Cost<input name="cost" type="number" min="0" inputmode="decimal" value="${esc(it.costLocal?.amount || it.cost || "")}"></label>
    </div>
    ${costCurRow(it, dayId)}
    <label class="check-row"><input type="checkbox" name="mustDo" ${it.mustDo ? "checked" : ""}> Must-do for me</label>
    <label>Link<input name="url" type="url" value="${esc(it.url || "")}"></label>
    <label>Notes<textarea name="notes" rows="2">${esc(it.notes || "")}</textarea></label>
    ${it.id ? `<button type="button" class="danger link" data-del>Delete</button>` : ""}`;
}
function readItemForm(f) {
  return {
    title: f.title.trim(),
    location: f.location.trim(),
    category: f.category,
    dayId: f.dayId || null,
    time: f.time || "",
    durationMin: +f.durationMin || 0,
    cost: +f.cost || 0,
    costCur: f.costCur || "",
    mustDo: f.mustDo === "on",
    url: f.url.trim(),
    notes: f.notes.trim(),
  };
}
const nextOrder = (dayId) => Math.max(0, ...dayItems(dayId).map((i) => i.order || 0)) + 1;

const sameTitle = (a, b) => { const n = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim(); return !!n(a) && n(a) === n(b); };
function newItem(dayId, prefill = {}) {
  openModal(itemForm(prefill, dayId), async (f) => {
    const data = readItemForm(f);
    if (!data.title) return toast("Give it a name"), false;
    if (!(await settleCost(data))) return false;
    const dup = S.items.find((x) => sameTitle(x.title, data.title));
    const now = Date.now();
    const newId = await S.store.addItem(S.tripId, {
      image: "", description: "", ...prefill, ...data,
      order: data.dayId ? nextOrder(data.dayId) : 0,
      addedBy: S.me.email, addedByName: S.me.name, addedAt: now, ...stampMe(),
    });
    await log(`added “${data.title}”${data.dayId ? " to " + dayLabel(data.dayId) : " to ideas"}`);
    await touchTrip();
    if (data.dayId) pinStop(newId);
    // Already saved? It is added anyway (no popup); the Undo bar takes the copy away again.
    if (dup) stopsMod.undoBar(`“${data.title}” was already ${S.trip.days.some((d) => d.id === dup.dayId) ? "on " + dayLabel(dup.dayId) : "in your Ideas"}. Added again`, async () => { await S.store.deleteItem(S.tripId, newId); await log(`undid: added “${data.title}”`); });
  });
}
const dayLabel = (id) => {
  const i = S.trip.days.findIndex((d) => d.id === id);
  if (i < 0 && (S.trip.backupDays || []).some((d) => d.id === id)) return "a backup day";
  return i < 0 ? "ideas" : `Day ${i + 1}`;
};
function editItem(id) {
  const it = S.items.find((i) => i.id === id);
  if (!it) return;
  let asked = null; // the form as it opened: only what the person changes is sent, so the partner's edits to other fields survive
  openModal(itemForm(it), async (f) => {
    const data = readItemForm(f);
    if (!data.title) return toast("Give it a name"), false;
    const diff = {};
    for (const k of Object.keys(data)) if (data[k] !== asked[k]) diff[k] = data[k];
    if ("cost" in diff || "costCur" in diff) {
      Object.assign(diff, { cost: data.cost, costCur: data.costCur });
      if (!(await settleCost(diff))) return false;
    }
    delete diff.costCur;
    if (!Object.keys(diff).length) return;
    const patch = { ...diff, userEdited: true, ...stampMe() };
    if ("location" in diff) Object.assign(patch, { lat: null, lng: null, geoFailed: false, pinAsk: null });
    if ("dayId" in diff) patch.order = diff.dayId ? nextOrder(diff.dayId) : 0;
    await S.store.updateItem(S.tripId, id, patch);
    const what = [];
    if ("dayId" in diff) what.push(`moved it to ${dayLabel(diff.dayId)}`);
    if ("time" in diff) what.push(diff.time ? `set the time to ${diff.time}` : "cleared the time");
    if ("cost" in diff) what.push(`changed the cost to ${money(diff.cost)}`);
    if ("mustDo" in diff) what.push(diff.mustDo ? "marked it must-do" : "unmarked must-do");
    await log(`edited “${data.title}”${what.length ? ": " + what.join(", ") : ""}`);
    await touchTrip();
    if ("location" in diff && diff.location) pinStop(id);
  });
  asked = readItemForm(Object.fromEntries(new FormData($form).entries()));
  $form.querySelector("[data-del]")?.addEventListener("click", async () => {
    $modal.close();
    const doc = JSON.parse(JSON.stringify(it));
    const relink = await backupsMod.detachBackups(id);
    await S.store.deleteItem(S.tripId, id);
    await log(`deleted “${it.title}”`);
    await touchTrip();
    stopsMod.undoBar(`Deleted “${it.title}”`, async () => { await stopsMod.restoreDeleted(doc)(); await relink(); });
  });
}
function editLeg(id) {
  const it = S.items.find((i) => i.id === id);
  const sch = dayItems(it.dayId);
  const prev = sch[sch.findIndex((x) => x.id === id) - 1];
  const t = it.travel || {};
  const d = prev ? km(prev, it) : null;
  const rec = d != null ? recommendMode(d, S.trip.prefs, dayItems(it.dayId).some((x) => ["rental", "car"].includes(x.travel?.mode))) : null;
  openModal(`<h3>Getting there</h3>
    <p class="muted">From <b>${esc(prev?.title || "previous stop")}</b> to <b>${esc(it.title)}</b>${d != null ? ` · about ${d < 10 ? d.toFixed(1) : Math.round(d)} km` : ""}</p>
    ${rec ? `<div class="rec"><svg class=i aria-hidden=true><use href=icons.svg#sparkle /></svg> Suggested: <b>${MODES[rec.mode].icon} ${MODES[rec.mode].label}</b>, ~${dur(rec.minutes)} (${esc(rec.why)}) <button type="button" class="btn-s" data-userec>Use this</button></div>` : `<p class="muted small">Add locations to both stops to get a suggestion.</p>`}
    <label>How<select name="mode"><option value="">Choose…</option>${opt(MODES, t.mode)}</select></label>
    <div class="grid2">
      <label>Travel time (min)<input name="minutes" type="number" min="0" step="5" value="${esc(t.minutes || "")}"></label>
      <label>Cost<input name="cost" type="number" min="0" inputmode="decimal" value="${esc(t.cost || "")}"></label>
    </div>
    <label>Notes<input name="notes" value="${esc(t.notes || "")}" placeholder="e.g. Metro line 2, or rental pickup at airport"></label>
    <p class="muted small">Tip: tap “Directions” next to the leg to check times and fares in Google Maps.</p>`,
    async (f) => {
      const travel = { mode: f.mode, minutes: +f.minutes || 0, cost: +f.cost || 0, notes: f.notes.trim() };
      await S.store.updateItem(S.tripId, id, { travel, ...stampMe() });
      await log(`set travel to “${it.title}”: ${MODES[f.mode]?.label || "unspecified"}${travel.minutes ? ", " + dur(travel.minutes) : ""}${travel.cost ? ", " + money(travel.cost) : ""}`);
      await touchTrip();
    });
  $form.querySelector("[data-userec]")?.addEventListener("click", () => {
    $form.mode.value = rec.mode;
    $form.minutes.value = rec.minutes;
  });
}

function editDay(id) {
  const i = S.trip.days.findIndex((d) => d.id === id);
  const d = S.trip.days[i];
  openModal(`<h3>Day ${i + 1}${dayDate(i) ? " · " + fmtDay(dayDate(i)) : ""}</h3>
    <label>Theme / title<input name="title" value="${esc(d.title || "")}" placeholder="e.g. Ubud temples & rice terraces"></label>
    <div class="grid2">
      <label>Staying in<input name="base" value="${esc(d.base || "")}" placeholder="Town or hotel"></label>
      <label>Day starts at<input name="startTime" type="time" value="${esc(d.startTime || "09:00")}"></label>
    </div>
    <label>Notes<textarea name="notes" rows="2">${esc(d.notes || "")}</textarea></label>
    <div class="row">
      ${S.aiUser ? `<button type="button" data-action="openAssistant" data-to="gemini" data-day="${esc(id)}">Plan this day with Gemini</button><button type="button" data-action="openAssistant" data-to="claude" data-day="${esc(id)}">Plan this day with Claude</button>` : ""}
      <button type="button" data-insert-before>Add a day before</button>
      <button type="button" data-insert>Add a day after</button>
      <button type="button" data-clear ${dayItems(id).length ? "" : "disabled"}><svg class=i aria-hidden=true><use href=icons.svg#broom /></svg> Clear this day</button>
      <button type="button" class="danger" data-remove>Remove this day${dayItems(id).length ? ` (${dayItems(id).length} stop${dayItems(id).length === 1 ? "" : "s"} go back to Ideas)` : ""}</button>
    </div>`,
    async (f) => {
      await S.store.txTrip(S.tripId, (cur) => ({
        days: cur.days.map((x) => (x.id === id ? { ...x, title: f.title.trim(), base: f.base.trim(), notes: f.notes.trim(), startTime: f.startTime } : x)),
        ...stampMe(),
      }));
      await log(`updated Day ${i + 1}${f.title ? " (" + f.title.trim() + ")" : ""}`);
    });
  $form.querySelector("[data-insert-before]").onclick = async () => { $modal.close(); await addDayAt(i); };
  $form.querySelector("[data-insert]").onclick = async () => { $modal.close(); await addDayAt(i + 1); };
  $form.querySelector("[data-clear]").onclick = async () => {
    $modal.close();
    await clearDay(id, i);
  };
  $form.querySelector("[data-remove]").onclick = async () => {
    $modal.close();
    await removeDay(id, i);
  };
}
// Empties a day but keeps it: your own places go back to Ideas; untouched sample stops and rest blocks are taken out.
async function clearDay(id, i) {
  const list = dayItems(id);
  if (!list.length) return;
  const drop = list.filter((it) => it.rest || ((it.sample || ["guide", "plan"].includes(it.suggestedBy)) && untouched(it)));
  const back = list.filter((it) => !drop.includes(it));
  const before = back.map((it) => [it.id, { dayId: it.dayId, order: it.order || 0, time: it.time || "" }]);
  const gone = drop.map((it) => JSON.parse(JSON.stringify(it)));
  if (back.length) await S.store.batchUpdateItems(S.tripId, back.map((it) => [it.id, { dayId: null, order: 0, time: "", ...stampMe() }]));
  if (drop.length) await S.store.deleteItems(S.tripId, drop.map((it) => it.id));
  await log(`cleared Day ${i + 1}${back.length ? ` (${back.length} back to ideas)` : ""}`);
  stopsMod.undoBar(`Day ${i + 1} cleared${back.length ? `. ${back.length} place${back.length === 1 ? "" : "s"} back in Ideas` : ""}`, async () => {
    for (const doc of gone) await stopsMod.restoreDeleted(doc)();
    await stopsMod.restoreOrder(before, `cleared Day ${i + 1}`)();
  });
}
// Add an empty day at position `at` (0 = before Day 1). Dates follow the position, so later days move one date later.
async function addDayAt(at) {
  const id = uid();
  await S.store.txTrip(S.tripId, (cur) => {
    const days = [...cur.days];
    days.splice(Math.max(0, Math.min(at, days.length)), 0, { id, title: "", base: "", notes: "" });
    return { days, ...stampMe() };
  });
  await log(`added a day at position ${at + 1} (now ${S.trip.days.length} days)`);
  S.stripDay = Math.max(0, Math.min(at, S.trip.days.length - 1));
  render();
}
// Remove a day: its stops (not rest blocks) go back to Ideas. Undo brings back the day, in its place, with the stops on it.
async function removeDay(id, i) {
  const day = JSON.parse(JSON.stringify(S.trip.days[i]));
  const list = dayItems(id);
  const back = list.filter((it) => !it.rest);
  const rest = list.filter((it) => it.rest).map((it) => JSON.parse(JSON.stringify(it)));
  const before = back.map((it) => [it.id, { dayId: id, order: it.order, time: it.time || "" }]);
  await releaseDays([id]);
  await S.store.txTrip(S.tripId, (cur) => ({ days: cur.days.filter((x) => x.id !== id), ...stampMe() }));
  const what = `removed Day ${i + 1}${back.length ? ` (${back.length} stop(s) moved back to ideas)` : ""}, now ${S.trip.days.length} days`;
  await log(what);
  S.stripDay = Math.max(0, Math.min(i, S.trip.days.length - 1));
  render();
  stopsMod.undoBar(`Day ${i + 1} removed${back.length ? `. ${back.length} stop${back.length === 1 ? "" : "s"} back in Ideas` : ""}`, async () => {
    await S.store.txTrip(S.tripId, (cur) => (cur.days.some((x) => x.id === day.id) ? null : { days: (() => { const d = [...cur.days]; d.splice(Math.min(i, d.length), 0, day); return d; })(), ...stampMe() }));
    await stopsMod.restoreOrder(before, `removed Day ${i + 1}`)();
    for (const doc of rest) await stopsMod.restoreDeleted(doc)();
    await log(`undid: removed Day ${i + 1}`);
  });
}
// Drag a whole day to a new position in All days. Its stops go with it (they belong to the day), dates follow positions. Undo puts the order back.
async function moveDay(from, to) {
  const ids = S.trip.days.map((d) => d.id);
  if (from === to || !ids[from]) return;
  await S.store.txTrip(S.tripId, (cur) => {
    const days = [...cur.days];
    const k = days.findIndex((d) => d.id === ids[from]);
    if (k < 0) return null;
    const [m] = days.splice(k, 1);
    days.splice(Math.min(to, days.length), 0, m);
    return { days, ...stampMe() };
  });
  await log(`moved Day ${from + 1} to position ${to + 1}`);
  render();
  stopsMod.undoBar(`Moved Day ${from + 1} to position ${to + 1}`, async () => {
    await S.store.txTrip(S.tripId, (cur) => {
      const days = [...cur.days];
      const k = days.findIndex((d) => d.id === ids[from]);
      if (k < 0) return null;
      const [m] = days.splice(k, 1);
      days.splice(from, 0, m);
      return { days, ...stampMe() };
    });
    await log(`undid: moved Day ${from + 1}`);
  });
}
// Drop a stop onto another day's chip in the strip: it goes to the end of that day; fixed times stay and may now clash.
async function moveStopToDay(id, dayIdx) {
  const it = S.items.find((x) => x.id === id), nd = S.trip.days[dayIdx];
  if (!it || !nd || it.dayId === nd.id) return;
  const before = [[id, { dayId: it.dayId, order: it.order }]];
  await S.store.updateItem(S.tripId, id, { dayId: nd.id, order: nextOrder(nd.id), userEdited: true, ...stampMe() });
  const what = `moved “${it.title}” to ${dayLabel(nd.id)}`;
  await log(what);
  await touchTrip();
  render();
  stopsMod.undoBar(`Moved “${it.title}” to Day ${dayIdx + 1}`, stopsMod.restoreOrder(before, what));
}
// One "Add a stop" box per day: type a name and it becomes a stop on that day at once; paste a link and it is read, then placed on the day.
// "Add with details" (the pencil) opens the full form for time, cost and notes.
let quickBusy = false;
async function addStopQuick(dayId, raw) {
  const text = String(raw || "").trim();
  if (!text) return void toast("Type a name or paste a link.");
  if (quickBusy || !S.trip.days.some((d) => d.id === dayId)) return false;
  quickBusy = true;
  try {
    if (extractUrl(text)) {
      const added = await addLink(text);
      const loose = (added || []).filter((x) => !x.merged && x.where?.dayIndex == null);
      if (loose.length) {
        let o = nextOrder(dayId);
        await S.store.batchUpdateItems(S.tripId, loose.map((x) => [x.id, { dayId, order: o++, ...stampMe() }]));
        await log(`added ${loose.map((x) => "“" + x.title + "”").join(", ")} to ${dayLabel(dayId)}`);
        await touchTrip();
        S.tab = "plan"; S.planAll = false; focusDay(dayId);
        toast(`Added ${loose.length === 1 ? "“" + loose[0].title + "”" : loose.length + " places"} to ${dayLabel(dayId)}.`);
        render();
      }
      return !!added;
    }
    const title = text.slice(0, 120);
    const dup = S.items.find((x) => sameTitle(x.title, title));
    const newId = await S.store.addItem(S.tripId, {
      image: "", description: "", title, location: "", category: "sight", dayId, time: "", durationMin: 60, cost: 0, mustDo: false, url: "", notes: "",
      order: nextOrder(dayId), addedBy: S.me.email, addedByName: S.me.name, addedAt: Date.now(), ...stampMe(),
    });
    await log(`added “${title}” to ${dayLabel(dayId)}`);
    await touchTrip();
    if (dup) stopsMod.undoBar(`“${title}” was already ${S.trip.days.some((d) => d.id === dup.dayId) ? "on " + dayLabel(dup.dayId) : "in your Ideas"}. Added again`, async () => { await S.store.deleteItem(S.tripId, newId); await log(`undid: added “${title}”`); });
    else toast(`Added “${title}” to ${dayLabel(dayId)}. Tap it to add details.`);
    pinStop(newId); // looked up in the background: the stop is safe first
    return true;
  } finally { quickBusy = false; }
}
document.addEventListener("submit", (e) => {
  const f = e.target.closest?.("form[data-dayadd]");
  if (!f) return;
  e.preventDefault();
  const id = f.elements.q.id, text = f.elements.q.value;
  f.elements.q.value = ""; // cleared at once so the next re-render doesn't bring it back; put back if nothing was added
  const back = () => { const el = document.getElementById(id); if (el && !el.value) el.value = text; };
  addStopQuick(f.dataset.dayadd, text).then((done) => { if (!done) back(); }, (err) => { console.error(err); back(); toast("Couldn't add that."); });
});
// Days that suit a place: staying in its town that day, or other stops close by.
function daysFor(it) {
  const text = `${it.location || ""} ${it.title || ""}`.toLowerCase();
  return S.trip.days.map((d, i) => {
    const base = townKey(dayTown(i));
    return (base.length > 2 && text.includes(base)) || (has(it) && dayItems(d.id).some((x) => x.id !== it.id && has(x) && km(x, it) < 15)) ? i : -1;
  }).filter((i) => i >= 0);
}
function pickDay(itemId) {
  const it = S.items.find((i) => i.id === itemId);
  if (!it) return;
  if (!S.trip.days.length) return toast("Add a day first.");
  const now = S.trip.days.findIndex((d) => d.id === it.dayId);
  const fits = now < 0 ? daysFor(it) : [];
  const pick = now >= 0 ? now : fits.length ? fits[0] : Math.max(0, planMod.selected(planH()));
  const n = (d) => dayItems(d.id).length;
  pickOpenedAt = Date.now();
  openModal(`<h3>${now >= 0 ? "Move" : "Add"} “${esc(it.title)}” to…</h3>
    <p class="muted small pick-hint">${now >= 0 ? "Tap a day to move it there." : "Tap a day to add it."}</p>
    <div class="pick-days one-tap">${S.trip.days.map((d, i) => `<label class="pick"><input type="radio" name="dayId" value="${d.id}" ${i === pick ? "checked" : ""}> Day ${i + 1}${dayDate(i) ? " · " + fmtDay(dayDate(i)) : ""}${d.title || dayTown(i) ? " · " + esc(d.title || dayTown(i)) : ""}${d.title && dayTown(i) ? ` <span class="muted small">(${esc(dayTown(i))})</span>` : ""} <span class="muted small">(${i === now ? "it's here now" : `${n(d)} stop${n(d) === 1 ? "" : "s"}${fits.includes(i) ? ", close by" : ""}`})</span></label>`).join("")}</div>
    ${backupsMod.backupOptions(S, esc, itemId)}`,
    async (f) => {
      if (f.bkFor) return backupsMod.attachFromPicker(itemId, f.bkFor);
      if (f.dayId === it.dayId) return; // left on the day it is on
      const before = [[itemId, { dayId: it.dayId || null, order: it.order || 0 }]];
      await S.store.updateItem(S.tripId, itemId, { dayId: f.dayId, order: nextOrder(f.dayId), userEdited: true, ...stampMe() });
      focusDay(f.dayId);
      const what = now >= 0 ? `moved “${it.title}” to ${dayLabel(f.dayId)}` : `scheduled “${it.title}” on ${dayLabel(f.dayId)}`;
      await log(what);
      await touchTrip();
      stopsMod.undoBar(`${now >= 0 ? "Moved" : "Added"} “${it.title}” to Day ${S.trip.days.findIndex((d) => d.id === f.dayId) + 1}`, stopsMod.restoreOrder(before, what));
    });
}
let pickOpenedAt = 0; // when a one-tap picker last opened
// One tap on a day row in a "one-tap" picker saves it (the Save button stays for the "as a backup for" choice).
document.addEventListener("click", (e) => {
  const lab = e.target.closest?.(".pick-days.one-tap label.pick");
  if (!lab || e.detail === 0 || lab.dataset.sent || Date.now() - pickOpenedAt < 450) return; // a quick double tap on "+ Day" must not land on a row of the dialog that just opened // e.detail 0: a keyboard click on a radio, which only moves the choice
  const input = lab.querySelector("input");
  if (!input || !lab.closest("form")) return;
  lab.dataset.sent = "1";
  input.checked = true;
  const bk = lab.closest("form")?.elements?.bkFor;
  if (bk) bk.value = ""; // a tapped day wins over "as a backup for"
  setTimeout(() => { delete lab.dataset.sent; const f = lab.closest("form"); if (f?.isConnected) f.requestSubmit(f.querySelector("button[value=ok]")); }, 0);
});

/* Ideas: Select mode. Tick several ideas, then Add to day puts them all on one day (one Undo). */
// The ticked ideas, in the order the list shows them (so they land on the day in that order).
function selIdeas() {
  const shown = [...document.querySelectorAll(".icard")].map((c) => c.dataset.id), at = (id) => { const k = shown.indexOf(id); return k < 0 ? 1e9 : k; };
  return [...(S.sel || [])].map((id) => S.items.find((i) => i.id === id)).filter((it) => it && ideas().some((x) => x.id === it.id)).sort((a, b) => at(a.id) - at(b.id));
}
function selPatch(it) {
  const card = document.querySelector(`.icard[data-id="${CSS.escape(it.id)}"]`);
  const on = S.sel.has(it.id);
  card?.classList.toggle("sel", on);
  card?.querySelector(".ic-open")?.setAttribute("aria-pressed", String(on));
  const n = S.sel.size, bar = document.querySelector(".sel-bar");
  if (bar) {
    bar.querySelector("span").textContent = n ? `${n} selected` : "Tap ideas to select them";
    bar.querySelector(".sel-go").disabled = !n;
    const list = [...document.querySelectorAll(".icard")].map((c) => c.dataset.id);
    bar.querySelector("[data-action=ideaSelAll]").textContent = list.length && list.every((id) => S.sel.has(id)) ? "None" : "All";
  }
}
function bulkAdd() {
  const picked = selIdeas();
  if (!picked.length) return toast("Tick the ideas first.");
  if (!S.trip.days.length) return toast("Add a day first.");
  const first = Math.max(0, planMod.selected(planH()));
  const n = (d) => dayItems(d.id).length;
  pickOpenedAt = Date.now();
  openModal(`<h3>Add ${picked.length} idea${picked.length === 1 ? "" : "s"} to…</h3>
    <p class="muted small pick-hint">Tap a day. They go at the end of it, in the order of the list.</p>
    <div class="pick-days one-tap">${S.trip.days.map((d, i) => `<label class="pick"><input type="radio" name="dayId" value="${d.id}" ${i === first ? "checked" : ""}> Day ${i + 1}${dayDate(i) ? " · " + fmtDay(dayDate(i)) : ""}${d.title || dayTown(i) ? " · " + esc(d.title || dayTown(i)) : ""} <span class="muted small">(${n(d)} stop${n(d) === 1 ? "" : "s"})</span></label>`).join("")}</div>`,
    async (f) => {
      const tripId = S.tripId;
      const dayId = f.dayId;
      if (!S.trip.days.some((d) => d.id === dayId)) return;
      const list = selIdeas(); // asked again: someone may have moved or deleted one meanwhile
      if (!list.length) { S.sel = null; render(); return toast("Those ideas have moved on."); }
      const before = list.map((it) => [it.id, { dayId: it.dayId || null, order: it.order || 0 }]);
      let o = nextOrder(dayId);
      const ups = list.map((it) => [it.id, { dayId, order: o++, userEdited: true, ...stampMe() }]);
      await S.store.batchUpdateItems(tripId, ups);
      S.sel = null;
      focusDay(dayId);
      const di = S.trip.days.findIndex((d) => d.id === dayId) + 1;
      const what = `scheduled ${list.length} idea${list.length === 1 ? "" : "s"} on ${dayLabel(dayId)}: ${list.map((it) => "“" + it.title + "”").join(", ")}`;
      await log(what);
      await touchTrip();
      stopsMod.undoBar(`Added ${list.length} idea${list.length === 1 ? "" : "s"} to Day ${di}`, stopsMod.restoreOrder(before, what));
    });
}
async function move(id, dir) {
  const it = S.items.find((i) => i.id === id);
  const list = dayItems(it.dayId);
  const k = list.findIndex((x) => x.id === id);
  const other = list[k + dir];
  if (!other) {
    // Past the edge of the day: hop to the neighbouring day.
    const di = S.trip.days.findIndex((d) => d.id === it.dayId);
    const nd = S.trip.days[di + dir];
    if (!nd) return;
    const target = dayItems(nd.id);
    const order = dir < 0 ? (target.length ? target[target.length - 1].order + 1 : 1) : (target.length ? target[0].order - 1 : 1);
    await S.store.updateItem(S.tripId, id, { dayId: nd.id, order, userEdited: true, ...stampMe() });
    focusDay(nd.id);
    const what = `moved “${it.title}” to ${dayLabel(nd.id)}`;
    await log(what);
    await touchTrip();
    stopsMod.undoBar(`Moved “${it.title}” to ${dayLabel(nd.id)}`, stopsMod.restoreOrder([[id, { dayId: it.dayId, order: it.order }]], what));
    return;
  }
  const seq = list.slice();
  [seq[k], seq[k + dir]] = [other, it];
  const before = await stopsMod.saveSequence(seq);
  const what = `moved “${it.title}” ${dir < 0 ? "before" : "after"} “${other.title}” on ${dayLabel(it.dayId)}`;
  await log(what);
  await touchTrip();
  stopsMod.undoBar(`Moved “${it.title}” ${dir < 0 ? "earlier" : "later"}`, stopsMod.restoreOrder(before, what));
}

/* --------------------------------------------------------------- add links */
// Adds places (from a link, a screenshot, Claude or an email) to Ideas: geocodes each one and, only when the autoPlace
// option is true (or the linksToDays preference is on, off by default), puts it on the best day. Callers log and touch the trip. Returns [{ id, title, where }].
const HOLD_SKIP = new Set(["dayId", "order", "time", "addedBy", "addedByName", "addedAt", "fromLink", "url", "updatedBy", "updatedByName", "updatedAt"]);
// A link or list was still being added when another trip was opened: what was already saved stays in its trip; say what happened.
const switchedNote = (saved) => toast(saved ? "You left that trip. What you added was saved there." : "You left that trip before it was saved, so nothing more was added. Add it again from the trip you want.", 6000);
async function addPlaces(places, { url = "", source = "", autoPlace, typed = false, hold = null } = {}) {
  const t = S.trip, tripId = S.tripId; // the trip the link was saved in: if the person opens another meanwhile, nothing more is written
  const now = Date.now();
  const auto = autoPlace ?? !!profileOf(t).linksToDays;
  const out = [], made = [];
  // A place that is already saved (same name, or a pin on the same spot) gets the new details instead of a second card.
  const fold = async (dup, data) => {
    const patch = mergePatch(dup, data);
    if (Object.keys(patch).length) {
      await S.store.updateItem(tripId, dup.id, { ...patch, ...stampMe() });
      Object.assign(dup, patch);
    }
    out.push({ id: dup.id, title: dup.title, where: null, merged: true, day: S.trip.days.findIndex((d) => d.id === dup.dayId) + 1 });
  };
  for (const p of places) {
    if (S.tripId !== tripId) return null;
    const data = {
      title: p.title || "Saved link", description: p.description || "", image: p.image || "", siteName: p.siteName || "",
      location: p.location || "", ...(Number.isFinite(p.lat) ? { lat: p.lat, lng: p.lng } : {}),
      url: p.url || url, category: p.category || "sight", dayId: null, order: 0, time: "",
      durationMin: p.durationMin || 60, cost: p.cost || 0, mustDo: false, notes: p.notes || "", bestTime: p.bestTime || "",
      ...(p.veg ? { veg: p.veg } : {}), ...(p.vegSource ? { vegSource: p.vegSource } : {}), ...(p.vegNote ? { vegNote: p.vegNote } : {}),
      ...(source ? { via: source } : {}),
      ...(Array.isArray(p.driveFiles) && p.driveFiles.length ? { driveFiles: p.driveFiles } : {}),
      fromLink: !typed, addedBy: S.me.email, addedByName: S.me.name, addedAt: now, ...stampMe(),
    };
    const pool = () => [...(hold ? S.items.filter((i) => i.id !== hold.id) : S.items), ...made];
    let dup = findDup(pool(), data); // by name first: no map lookup needed for a repeat
    if (dup) { await fold(dup, data); continue; }
    if (!has(data) && !p.noGeo) {
      const g = await geocode(`${data.location || data.title}${data.location.includes(t.destination) ? "" : ", " + t.destination}`).catch(() => null);
      if (S.tripId !== tripId) return null;
      if (g) Object.assign(data, { lat: g.lat, lng: g.lng });
      dup = findDup(pool(), data); // and again with the pin
      if (dup) { await fold(dup, data); continue; }
    }
    // A link saved a card first: the first place found fills that card in place. Only what the person hasn't touched meanwhile is
    // filled in; if they deleted the card, the read stops.
    if (hold && !hold.used) {
      hold.used = true;
      const cur = S.items.find((i) => i.id === hold.id);
      if (!cur) return null;
      const patch = {};
      for (const k of Object.keys(data)) if (!HOLD_SKIP.has(k) && cur[k] === hold.init[k]) patch[k] = data[k];
      await S.store.updateItem(tripId, hold.id, { ...patch, ...stampMe() });
      Object.assign(cur, patch);
      made.push({ ...cur });
      const where = auto && !p.unread && !cur.dayId ? await placeIdea({ ...cur }) : null;
      out.push({ id: hold.id, title: cur.title, where });
      continue;
    }
    const id = await S.store.addItem(tripId, data);
    made.push({ ...data, id });
    const where = auto && !p.unread ? await placeIdea({ ...data, id }) : null;
    out.push({ id, title: data.title, where });
  }
  return out;
}
// Keeps a post's advice: "Book …" to-dos on the Kit checklist and one "Tips from …" trip note. Both are checked again
// inside the transaction, so saving a similar post twice (or two people at once) doesn't double up.
async function saveTips({ todos = [], tips = [], label = "this post" } = {}) {
  const out = { todos: 0, note: false };
  tips = tips.filter(Boolean);
  if (!todos.length && !tips.length) return out;
  const text = `Tips from ${label}: ${tips.join(" · ")}`.slice(0, 2000);
  await S.store.txTrip(S.tripId, (cur) => {
    const list = [...(cur.checklist || [])], notes = [...(cur.tripNotes || [])];
    const have = new Set(list.map((x) => x.group + "|" + x.text.trim().toLowerCase()));
    out.todos = out.note = 0;
    for (const x of todos) {
      const k = "todo|" + x.toLowerCase();
      if (have.has(k)) continue;
      have.add(k);
      list.push({ id: uid(), text: x, group: "todo", who: "", done: false, doneBy: "", at: Date.now(), auto: true, by: S.me.email });
      out.todos++;
    }
    if (tips.length && notes.length < 100 && !notes.some((n) => n.text.trim().toLowerCase() === text.toLowerCase())) {
      notes.push({ id: uid(), text, by: S.me.email, byName: S.me.name, at: Date.now(), done: false });
      out.note = true;
    }
    return out.todos || out.note ? { ...(out.todos ? { checklist: list } : {}), ...(out.note ? { tripNotes: notes } : {}), ...stampMe() } : null;
  });
  if (out.todos) log(`added ${out.todos} booking to-do${out.todos > 1 ? "s" : ""} from a saved link`);
  return out;
}
// Looks a place up in the background and gives it its pin, unless someone placed it meanwhile.
async function pinLater(id, title) {
  const tripId = S.tripId, dest = S.trip.destination || "";
  const g = await geocode(dest && !title.toLowerCase().includes(dest.toLowerCase()) ? `${title}, ${dest}` : title).catch(() => null);
  const it = S.tripId === tripId && S.items.find((i) => i.id === id);
  if (g && it && !has(it)) await S.store.updateItem(tripId, id, { lat: g.lat, lng: g.lng, ...stampMe() }).catch((e) => console.warn("pin", e));
}
// A stop typed into a day (or whose address was edited) finds its own pin in the background. One clear match near the day's town is
// pinned; several, or one far away, are put on the stop as a short list to choose from. Never pinned silently when unsure.
async function pinStop(id) {
  const tripId = S.tripId, find = () => S.tripId === tripId && S.items.find((i) => i.id === id);
  let it = find();
  if (!it || !S.trip.days.some((d) => d.id === it.dayId) || has(it) || it.rest || it.geoFailed || it.pinAsk) return;
  const text = (it.location || it.title || "").trim();
  if (!it.location && isGenericStop(it.title)) return;
  if (!text) return;
  try {
    const di = S.trip.days.findIndex((d) => d.id === it.dayId), town = dayTown(di), dest = S.trip.destination || "";
    const where = town || dest;
    const mates = dayItems(it.dayId).filter((x) => x.id !== id && has(x));
    let anchor = mates.length ? { lat: mates.reduce((s, x) => s + x.lat, 0) / mates.length, lng: mates.reduce((s, x) => s + x.lng, 0) / mates.length } : null;
    if (!anchor && where) anchor = await geocode(where).catch(() => null);
    let cands = await geocodeMany(where && !text.toLowerCase().includes(where.toLowerCase()) ? `${text}, ${where}` : text);
    if (!cands.length && where) cands = await geocodeMany(text);
    it = find();
    if (!it || has(it) || it.pinAsk || it.geoFailed || (it.location || it.title || "").trim() !== text) return; // placed or edited meanwhile
    const d = decidePin(cands, anchor);
    if (d.kind === "pin") {
      await S.store.updateItem(tripId, id, { lat: d.pick.lat, lng: d.pick.lng, ...stampMe() });
      await log(`pinned “${it.title}” on the map`);
    } else if (d.kind === "ask") {
      await S.store.updateItem(tripId, id, { pinAsk: d.options, ...stampMe() });
    } else {
      await S.store.updateItem(tripId, id, { geoFailed: true, ...stampMe() });
    }
  } catch (e) { console.warn("pin", e); }
}
const MAX_TYPED = 120; // longer than this is a message or a caption, not the name of a place
// A place typed by name (no link): saved to Ideas and looked up on the map.
async function addTyped(raw) {
  const title = String(raw || "").replace(/\s+/g, " ").trim();
  if (!title) return toast("Paste a link or type a place.");
  if (title.length > MAX_TYPED) return toast("That's too long for a place name. Type just the name, or paste a link.");
  const input = document.getElementById("linkInput");
  if (input) input.value = "";
  S.addOpen = false;
  S.busy = "Saving…";
  render();
  const tripId = S.tripId;
  try {
    const made = await addPlaces([{ title, noGeo: true }], { typed: true });
    if (!made) return switchedNote(false); // another trip was opened before it was saved
    const [x] = made;
    if (S.tripId !== tripId) return switchedNote(true); // saved in the first trip; the log and stamp must not go to the other one
    if (x.merged) return toast(`“${x.title}” is already ${x.day ? "on Day " + x.day : "in your Ideas"}.`, 5000);
    await log(`added “${x.title}” to Ideas`);
    await touchTrip();
    toast(`Saved “${x.title}” to Ideas.`);
    pinLater(x.id, title); // the map lookup can be slow: the idea is safe first
    if (S.tab !== "ideas" && !isWide()) S.tab = "ideas";
  } finally {
    S.busy = false;
    render();
  }
}
async function addLink(raw) {
  if (S.busy) return;
  const url = extractUrl(raw);
  if (!url) return addTyped(raw);
  if (S.addOpen) { // saving from the + sheet: close it, the link is on its way
    S.addOpen = false;
    $app.querySelector(".add-wrap")?.classList.remove("open");
    syncLayers();
  }
  if (S.items.some((i) => i.url === url) || reading.has(url)) return toast("You've already saved that link.");
  // The link is saved as a card at once and the box is free again; reading the page (which can take a long time on a weak
  // connection) happens in the background and fills the card in, or replaces it with the places the page lists.
  reading.add(url);
  let holder = null;
  try {
    const guess = linkGuessTitle(url);
    const init = {
      title: guess, description: "", image: "", siteName: "", location: "", url, category: "sight", dayId: null, order: 0, time: "",
      durationMin: 60, cost: 0, mustDo: false, notes: "", bestTime: "", fromLink: true,
      addedBy: S.me.email, addedByName: S.me.name, addedAt: Date.now(), ...stampMe(),
    };
    holder = { id: await S.store.addItem(S.tripId, init), init };
    const inp = document.getElementById("linkInput");
    if (inp) inp.value = "";
    toast("Saved. Reading the link in the background…", 3500);
    if (S.tab !== "ideas" && S.tab !== "plan" && !isWide()) S.tab = "ideas";
    render();
    return await finishLink(url, holder);
  } finally {
    reading.delete(url);
    render();
  }
}
const reading = new Set();
const linkGuessTitle = (url) => {
  try {
    const u = new URL(url);
    const slug = decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() || "").replace(/\.\w+$/, "").replace(/[-_]+/g, " ").trim();
    if (/[a-z]{3,} [a-z]{2,}/i.test(slug) && !/^\d+$/.test(slug)) return slug.charAt(0).toUpperCase() + slug.slice(1);
    return u.hostname.replace(/^www\./, "");
  } catch { return "Saved link"; }
};
async function finishLink(url, holder) {
  const tripId = S.tripId;
  try {
    // Never wait longer than this for a page: whatever was read by then is used, and the card stays as saved.
    const m = await Promise.race([unfurl(url), new Promise((r) => setTimeout(() => r({ url, ok: false, title: "", description: "", image: "", location: "" }), 22000))]);
    if (S.tripId !== tripId) return switchedNote(false);
    const t = S.trip;
    const places = readLink(m, t);
    const tips = [];
    const added = await addPlaces(places, { url, hold: holder });
    if (!added) return S.tripId !== tripId ? switchedNote(false) : undefined; // the saved card was deleted, or another trip was opened before the places were saved
    if (S.tripId !== tripId) return switchedNote(true); // all saved in the first trip; nothing more may be written to the other one
    // Every place was already saved elsewhere: the card made first is a leftover, and goes unless the person has changed it.
    const cur = S.items.find((i) => i.id === holder.id);
    if (cur && !holder.used && Object.keys(holder.init).every((k) => HOLD_SKIP.has(k) && k !== "dayId" && k !== "order" && k !== "time" ? true : cur[k] === holder.init[k])) await S.store.deleteItem(S.tripId, holder.id);
    const seen = seenNote(added), fresh = added.filter((x) => !x.merged);
    const kit = await saveTips({ todos: places.map((p) => p.todo).filter(Boolean), tips, label: m.title && !BLOCKED.test(m.title) ? `“${m.title.slice(0, 60)}”` : `this ${sourceOf(url) === "instagram" ? "Instagram" : "saved"} post` });
    const placedOn = added.map((x) => [x.title, x.where]);
    await log(!fresh.length ? `shared a link with ${added.length > 1 ? added.length + " places" : "“" + added[0].title + "”"} that ${added.length > 1 ? "were" : "was"} already saved; added the new details`
      : fresh.length > 1 ? `saved a link with ${fresh.length} places: ${fresh.map((p) => "“" + p.title + "”").join(", ")}` : `saved a link: “${fresh[0].title}”`);
    await touchTrip();
    const days = placedOn.filter(([, w]) => w?.dayIndex != null);
    const msg = !fresh.length ? "" : days.length
      ? days.length === 1 && placedOn.length === 1
        ? `Added “${days[0][0]}” to Day ${days[0][1].dayIndex + 1}${days[0][1].why ? ` ${days[0][1].why}` : ""}.`
        : `Added ${days.length === placedOn.length ? (days.length === 2 ? "both" : "all " + days.length) : days.length + " of " + placedOn.length} places to the plan (${[...new Set(days.map(([, w]) => "Day " + (w.dayIndex + 1)))].sort().join(", ")})${days.length < placedOn.length ? ". The rest are in Ideas" : ""}.`
      : placedOn.some(([, w]) => w?.far) ? `Saved to Ideas. It looks far from ${t.destination}.` : placedOn.length > 1 ? `Saved ${placedOn.length} places to Ideas.` : m.ok && !places[0]?.unread ? "Saved to Ideas." : `Saved to Ideas. ${m.ok ? "I couldn't find the places in that page" : "That site blocked the link reader"}.`;
    toast([msg, seen].filter(Boolean).join(" ") + (kit.todos ? ` Added ${kit.todos > 1 ? kit.todos + " booking to-dos" : "a booking to-do"} to To book and to do.` : "") + (kit.note ? " Tips are in Notes." : ""), 6000);
    // Reading ran in the background: it only reports. It never switches screens, opens a form or touches what is being typed.
    render();
    return added;
  } catch (e) {
    console.warn("link", e);
    toast("Saved the link. I couldn't read the page.");
  }
}

// Puts a new stop on the best day: near what's already there, with room, at the right time of day.
// A restaurant takes over a travel-guide meal slot; on a full day a travel-guide pick goes back to Ideas.
const PACE_H = { relaxed: 7, balanced: 9, packed: 11 };
const SLOT = { sunrise: ["06:00", true], morning: ["10:00"], lunch: ["13:00"], afternoon: ["16:30"], sunset: ["17:30", true], evening: ["18:30"], night: ["21:00"] };
async function placeIdea(it) {
  const t = S.trip;
  if (!t.days.length || ["stay", "transport", "other"].includes(it.category)) return null;
  // "Far" depends on the destination: a city trip keeps to ~150 km, a region ~400 km, a country trip covers the whole country.
  const farKm = { city: 150, region: 400, country: 2000 }[placeScale(t.place)];
  const nearOther = has(it) && S.items.some((x) => x.id !== it.id && has(x) && km(it, x) < 60);
  if (has(it) && has(t.place) && km(it, t.place) > farKm && !nearOther) return { far: true };
  const maxMin = (PACE_H[t.prefs?.pace] || 9) * 60;
  const isRest = (x) => x.rest;
  const guidePick = (x) => x.suggestedBy && !x.mustDo && !x.rest && !/splurge/i.test(x.notes || "");
  const days = t.days.map((d, i) => {
    const list = dayItems(d.id).filter((x) => x.id !== it.id);
    const pts = list.filter(has);
    const c = pts.length ? { lat: pts.reduce((a, x) => a + x.lat, 0) / pts.length, lng: pts.reduce((a, x) => a + x.lng, 0) / pts.length } : null;
    const busy = list.filter((x) => !isRest(x)).reduce((a, x) => a + (Number(x.durationMin) || 60) + (Number(x.travel?.minutes) || 0), 0);
    const dist = has(it) && c ? km(it, c) : null;
    const near = has(it) ? pts.map((x) => [km(it, x), x]).sort((a, b) => a[0] - b[0])[0] : null;
    return { d, i, list, busy, dist, near };
  });
  // Days whose "staying in" town matches the place come first (multi-city trips), then the nearest days.
  const where = `${it.location || ""} ${it.title || ""} ${it.description || ""}`.toLowerCase();
  const baseHit = (x) => !!dayTown(x.i) && where.includes(townKey(dayTown(x.i)));
  const byDist = [...days].sort((a, b) => baseHit(b) - baseHit(a) || (a.dist ?? 5) - (b.dist ?? 5) || a.busy - b.busy);
  const nearTxt = (x) => (x.near && x.near[0] < 5 ? `near ${x.near[1].title}` : "");
  const writes = [];
  let target = null, order = null, time = "", swapped = null;

  // Gelato, coffee and bakeries are a quick stop, not a meal.
  const snack = it.category === "food" && /gelat|ice cream|dessert|coffee|espresso|bakery|patisser|pastry|tea room|juice/i.test(`${it.title} ${it.description || ""}`);
  const extra = snack && (Number(it.durationMin) || 75) > 45 ? { durationMin: 45 } : {};
  it = { ...it, ...extra };
  if (it.category === "food" && !snack) {
    const want = /lunch|morning|afternoon/.test(it.bestTime) ? ["13:00"] : /evening|night|sunset/.test(it.bestTime) ? ["20:00"] : ["13:00", "20:00"];
    // Only swap a meal on a day that's in the same area (or the same "staying in" town).
    const sameArea = (x) => baseHit(x) || x.dist == null || x.dist < 15;
    for (const x of byDist.filter(sameArea)) {
      const meal = x.list.find((y) => guidePick(y) && y.category === "food" && want.includes(y.time));
      if (meal) {
        target = x; order = meal.order; time = meal.time; swapped = meal;
        writes.push([meal.id, { dayId: null, order: 0, time: "", ...stampMe() }]);
        break;
      }
    }
  }
  if (!target) {
    const need = Number(it.durationMin) || 60;
    const room = byDist.filter((x) => maxMin - x.busy >= need);
    target = room[0] || byDist[0];
    if (!room.length) {
      const out = target.list.filter((y) => guidePick(y) && y.category !== "food" && !y.time).sort((a, b) => (b.durationMin || 60) - (a.durationMin || 60))[0];
      if (out) (swapped = out), writes.push([out.id, { dayId: null, order: 0, ...stampMe() }]);
    }
    let [slot, fixed] = SLOT[it.bestTime] || SLOT.afternoon;
    // A restaurant with no meal slot to take over becomes that day's missing lunch or dinner.
    if (it.category === "food" && !snack) {
      const hasMeal = (h) => target.list.some((y) => y.category === "food" && y.time === h);
      const pick = /lunch|morning|afternoon/.test(it.bestTime) ? ["13:00", "20:00"] : ["20:00", "13:00"];
      const free = pick.find((h) => !hasMeal(h));
      if (free) (slot = free), (fixed = true);
    }
    order = orderForTime(target.d.id, slot);
    time = fixed ? slot : "";
  }
  writes.push([it.id, { dayId: target.d.id, order, time, ...extra, ...stampMe() }]);
  await S.store.batchUpdateItems(S.tripId, writes);
  await new Promise((r) => setTimeout(r, 120));
  const why = [nearTxt(target), swapped && `in place of ${swapped.title}`].filter(Boolean);
  return { dayIndex: target.i, why: why.length ? `(${why.join(", ")})` : "" };
}

// A #trip=<id> link to a trip you're not on: say so instead of silently showing the list. Waits a moment in case the list is still loading.
async function notInvited(id, email) {
  await waitFor(() => S.trips.some((t) => t.id === id) || S.tripId, 2500);
  if (S.tripId || S.trips.some((t) => t.id === id) || S.me?.email !== email) return;
  history.replaceState(null, "", location.pathname + location.search);
  toast(`You haven't been invited to that trip yet. Ask the owner to add ${email}.`, 8000);
}
// Links shared to the installed app from another app (Android share sheet) arrive as URL params.
// An invite link (#join=code) is kept across sign-in; once signed in, joinTrip adds me to the trip it names.
function takeJoin() {
  const m = location.hash.match(/[#&]join=([\w-]{8,})/);
  if (!m) return;
  try { sessionStorage.setItem("tp-join", m[1]); } catch {}
  history.replaceState(null, "", location.pathname + location.search);
}
// The same links opened while the app is already running (pasted into the address bar, or tapped from another app).
window.addEventListener("hashchange", () => {
  if (/[#&]join=([\w-]{8,})/.test(location.hash)) { takeJoin(); handleJoin(); return; }
  const link = parseTripLink(location.hash), linked = link.trip;
  if (!linked || !S.me) return;
  if (linked === S.tripId) { // already inside that trip: just move to the tab and day
    applyLink(linked, link);
    history.replaceState(history.state, "", "#trip=" + linked);
    return render();
  }
  if (S.trips.some((t) => t.id === linked)) openTrip(linked, { hashEntry: true, link });
  else notInvited(linked, S.me.email);
});
const pendingJoin = () => { try { return sessionStorage.getItem("tp-join") || ""; } catch { return ""; } };
async function handleJoin() {
  const code = pendingJoin();
  if (!code || !S.me || S.joining) return;
  S.joining = true;
  try {
    sessionStorage.removeItem("tp-join");
    const id = await S.store.joinTrip(code, S.me).catch((e) => (console.warn("join", e.message), null));
    if (!id) return toast("This invite link has expired. Ask for a new one.", 6000);
    await waitFor(() => S.trips.some((t) => t.id === id), 6000);
    openTrip(id);
    toast(`You've joined ${S.trips.find((t) => t.id === id)?.name || "the trip"}`, 4000);
  } finally {
    S.joining = false;
  }
}
// iPhone Safari (not yet on the Home Screen): sign-in is steadier from the installed app, so say so once.
function iosTip() {
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) && navigator.standalone !== true;
  if (!ios || localGet("ios-tip")) return "";
  return `<div class="ios-tip" role="note"><span>Add Trips to your Home Screen: tap Share, then Add to Home Screen. Sign in here in Safari first. iPhone can't share into the app: copy what you want to save and paste it in the link box.</span><button type="button" class="link" data-action="iosTipClose" aria-label="Dismiss">Got it</button></div>`;
}
// What was shared into the app waits in sessionStorage until a trip is open: a link, text (a Gemini answer), and/or screenshots (parked by sw.js).
const SHARE_KEYS = { url: "tp-shared", text: "tp-shared-text", images: "tp-shared-img" };
const shareGet = (k) => { try { return sessionStorage.getItem(SHARE_KEYS[k]) || ""; } catch { return ""; } };
const shareSet = (k, v) => { try { v ? sessionStorage.setItem(SHARE_KEYS[k], v) : sessionStorage.removeItem(SHARE_KEYS[k]); } catch {} };
const hasPendingShare = () => !!(shareGet("url") || shareGet("text") || shareGet("images"));
function takeSharedLink() {
  const p = new URLSearchParams(location.search);
  if (!p.has("shared") && !p.get("url") && !p.get("text")) return;
  const body = p.get("text") || "", raw = [p.get("url"), body, p.get("title")].filter(Boolean).join(" ");
  // A Gemini answer lists several places (often with source links): keep it as text, not as one link.
  if (shareMod.parseSharedList(body).length >= 2) shareSet("text", body.slice(0, 20000));
  else if (extractUrl(raw)) shareSet("url", extractUrl(raw));
  else if (body.trim().length >= 12) shareSet("text", body.slice(0, 20000));
  if (Number(p.get("images")) > 0) shareSet("images", p.get("images"));
  if (Number(p.get("docs")) > 0) { try { sessionStorage.setItem("tp-shared-docs", p.get("docs")); } catch {} } // a PDF: docs.js opens its Add document sheet
  history.replaceState(null, "", location.pathname + location.hash);
}
// With several trips the share always asks which one, even if the last trip reopened by itself.
S.shareWaiting = () => hasPendingShare() && S.trips.length > 1 && !S.shareTrip;
async function handlePendingShare() {
  if (!hasPendingShare() || !S.me || S.shareAsk) return;
  if (S.trips.length > 1 && !S.shareTrip) {
    if ($modal.open) return; // asked again a moment later
    S.shareAsk = true;
    const what = shareGet("url") || (shareGet("text") ? "the text you shared" : "your screenshot" + (Number(shareGet("images")) > 1 ? "s" : ""));
    const last = S.tripId || localGet("trip");
    const first = S.trips.some((t) => t.id === last) ? last : S.trips[0].id;
    openModal(`<h3>Save this to which trip?</h3><p class="muted small">${esc(String(what).slice(0, 120))}</p>
      <div class="pick-days">${S.trips.map((t) => `<label class="pick"><input type="radio" name="trip" value="${t.id}" ${t.id === first ? "checked" : ""}> ${esc(t.name)}</label>`).join("")}</div>`,
      async (f) => {
        S.shareTrip = f.trip;
        if (f.trip !== S.tripId) openTrip(f.trip);
      });
    $modal.addEventListener("close", () => {
      S.shareAsk = false;
      if (!S.shareTrip) { // cancelled: drop it, pictures included
        for (const k of Object.keys(SHARE_KEYS)) shareSet(k, "");
        window.caches?.delete("share-inbox").catch(() => {});
      }
    }, { once: true });
    return;
  }
  if (!S.tripId && S.trips.length === 1) return openTrip(S.trips[0].id);
  if (!S.trip || (S.shareTrip && S.tripId !== S.shareTrip)) return; // still opening
  const url = shareGet("url"), text = shareGet("text"), images = shareGet("images");
  for (const k of Object.keys(SHARE_KEYS)) shareSet(k, "");
  S.shareTrip = null;
  if (images) render(); // the screenshot sheet (capture.js) opens on this render
  if (url) await addLink(url);
  if (text && !images) ctx.shareText?.(text); // text and pictures together: the pictures get the one sheet
  else if (text) toast("Share the text again once the screenshots are done.", 5000);
}

/* ------------------------------------------------------------------ events */
document.addEventListener("click", async (e) => {
  if (S.userMenu && !e.target.closest(".user")) { S.userMenu = false; renderUser(); }
  const b = e.target.closest("[data-action]");
  if (!b) return;
  const a = b.dataset.action, id = b.dataset.id;
  if (S.addOpen && b.closest(".add-sheet")) { // a tile was used: close the sheet without a re-render
    S.addOpen = false;
    $app.querySelector(".add-wrap")?.classList.remove("open");
    syncLayers();
  }
  try {
    switch (a) {
      case "signin":
        await S.store.signIn(document.getElementById("demoName")?.value);
        break;
      case "userMenu":
        S.userMenu = !S.userMenu;
        return renderUser();
      case "userMenuClose":
        S.userMenu = false;
        return renderUser();
      case "addOpen":
        S.addOpen = !S.addOpen;
        render();
        if (S.addOpen) ideasMod.onAddOpen(ctx); // the link field is ready; a link on the clipboard fills it
        return;
      case "openAssistant": {
        const day = S.trip.days.find((x) => x.id === b.dataset.day);
        const n = S.trip.days.indexOf(day) + 1;
        const msg = `I'm planning my trip "${S.trip.name}"${S.trip.destination ? ` (${S.trip.destination})` : ""}${S.trip.startDate ? `, ${ymdOf(dayDate(0))} to ${ymdOf(dayDate(Math.max(0, S.trip.days.length - 1)))}` : ""}. Use the Trips connector, open that trip, and help me plan ${day ? `Day ${n}${S.trip.startDate ? ` (${fmtDay(dayDate(n - 1))})` : ""}${day.title ? `, ${day.title}` : ""}` : "my days"}.`;
        if (b.dataset.to === "claude") { window.open("https://claude.ai/new?q=" + encodeURIComponent(msg), "_blank", "noopener"); return; }
        try { await navigator.clipboard.writeText(msg); toast("Trip message copied. Paste it in Gemini.", 5000); } catch { toast(msg, 9000); }
        window.open("https://gemini.google.com/app", "_blank", "noopener");
        return;
      }
      case "addClose":
        S.addOpen = false;
        return render();
      case "dayJump": {
        S.stripDay = +b.dataset.i;
        S.planAll = false;
        render();
        return window.scrollTo(0, 0);
      }
      case "coverPick": {
        if (b.dataset.i == null) return coverPicker();
        $modal.close();
        {
          const pick = coversOf(S.trip)[Number(b.dataset.i) || 0] || "";
          return S.store.updateTrip(S.tripId, { coverPick: pick, coverIdx: Number(b.dataset.i) || 0, coverUrl: "", ...stampMe() });
        }
      }
      case "coverClear":
        $modal.close();
        return S.store.updateTrip(S.tripId, { coverUrl: "", ...stampMe() });
      case "signout":
        S.userMenu = false;
        goHome();
        await S.store.signOut();
        break;
      case "newTrip": return newTrip();
      case "creators": return creatorsOpen();
      case "open": return openTrip(id);
      case "editTrip": return editTrip();
      case "invite": return invite();
      case "joinMake": case "joinReset": {
        if (a === "joinReset" && !(await askDialog("Make a new invite link? The old one stops working.", "New link", { danger: false }))) return;
        const code = await makeJoin(a === "joinReset");
        S.trip = { ...S.trip, join: { code, at: Date.now() } }; // the dialog reopens before the snapshot lands
        return invite();
      }
      case "joinCopy": {
        const url = joinUrl(S.trip.join?.code);
        try { await navigator.clipboard.writeText(url); toast("Invite link copied."); } catch { $form.querySelector(".join-url")?.select(); toast("Press copy on the selected link."); }
        return;
      }
      case "joinShare": {
        const url = joinUrl(S.trip.join?.code), text = `Join our trip ${S.trip.name}: ${url}`;
        if (navigator.share) { try { await navigator.share({ text }); } catch {} return; } // dismissing the share sheet throws
        try { await navigator.clipboard.writeText(text); toast("Invite link copied."); } catch { toast(url, 8000); }
        return;
      }
      case "removeMember": {
        if (!(await askDialog(`Remove ${nameOf(id)} from this trip?`, "Remove"))) return;
        await S.store.txTrip(S.tripId, (cur) => ({ members: (cur.members || []).filter((m) => m !== id), ...stampMe() }));
        await log(`removed ${id} from the trip`);
        S.trip = { ...S.trip, members: S.trip.members.filter((m) => m !== id) }; // the dialog reopens before the snapshot lands
        return invite();
      }
      case "leaveTrip": {
        if (!(await askDialog(`Leave “${S.trip.name}”? You'll need a new invite to come back.`, "Leave trip"))) return;
        const tid = S.tripId, me = S.me.email;
        await log("left the trip");
        $modal.close();
        goHome();
        await S.store.txTrip(tid, (cur) => ({ members: (cur.members || []).filter((m) => m !== me) }));
        return toast("You left the trip.");
      }
      case "iosTipClose": localSet("ios-tip", "1"); return render();
      case "tab":
        S.askOpen = false;
        S.tab = b.dataset.tab;
        S.moreOpen = false;
        localSet("tab", S.tab);
        if (S.tripId) rememberTab(S.tripId, S.tab);
        S.hubScroll = b.dataset.scroll || "";
        render();
        if (S.hubScroll) { document.getElementById(S.hubScroll)?.scrollIntoView({ block: "start" }); S.hubScroll = ""; } else if (S.tab !== "plan") window.scrollTo(0, 0);
        return;
      case "ask": return openAsk(); // the Things to check screen: a full-page layer, so Back and Escape close it
      case "askClose":
        S.askOpen = false;
        S.scrollBack = S.askScroll || 0;
        return render();
      case "addLink": return addLink(document.getElementById("linkInput").value);
      case "newItem": return newItem(b.dataset.day);
      case "editItem": return editItem(id);
      case "editLeg": return editLeg(id);
      case "editDay": return editDay(id);
      case "schedule": return pickDay(id);
      case "up": return move(id, -1);
      case "down": return move(id, 1);
      case "addDay": return addDayAt(S.trip.days.length);
      case "print": return window.print();
      case "home": return goHome();
      case "discFilter":
        S.discFilter = id;
        return render();
      case "refreshDest": return ensureDestination(true);
      case "editProfile": return editProfile();
      case "discAdd": {
        const x = S.trip.guide.listings[+id];
        if (!x || inTrip(x.name)) return;
        const gid = await S.store.addItem(S.tripId, guideToItem(x));
        await log(`added “${x.name}” to ideas from the travel guide`);
        stopsMod.undoBar(`Added “${x.name}” to Ideas`, async () => { await S.store.deleteItem(S.tripId, gid); await log(`undid: added “${x.name}” from the travel guide`); });
        return touchTrip();
      }
      case "checkDo": return checkDo(id, b.dataset.row);
      case "dismissSug": {
        const k = "dismiss-" + S.tripId;
        const set = new Set(JSON.parse(localGet(k) || "[]"));
        set.add(id);
        localSet(k, JSON.stringify([...set]));
        return render();
      }
      case "undismiss":
        localSet("dismiss-" + S.tripId, "[]");
        return render();
      case "copyItin": {
        const txt = document.getElementById("itinDoc").innerText;
        try { await navigator.clipboard.writeText(txt); return toast("Itinerary copied."); } catch {}
        const range = document.createRange(); range.selectNodeContents(document.getElementById("itinDoc")); // no clipboard permission: select it for a manual copy
        const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
        return toast("Selected. Press copy.");
      }
      default: {
        // Feature modules register their own actions.
        if (a === "connectorOpen") S.moreOpen = false;
        const h = REG.actions[a];
        if (h) return await h(b, id, e);
      }
    }
  } catch (err) {
    console.error(err);
    toast(friendlyError(err).text);
  }
});
document.addEventListener("change", async (e) => {
  const k = e.target.dataset.pref;
  if (!k || !S.tripId) return;
  await S.store.txTrip(S.tripId, (cur) => ({ prefs: { ...(cur.prefs || {}), [k]: e.target.value }, ...stampMe() }));
  log(`set ${{ pace: "the pace", travel: "the travel style", dayEnd: "the latest finish" }[k]} to “${e.target.selectedOptions?.[0]?.text || e.target.value}”`);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && S.askOpen && !$modal.open && !S.moreOpen && !S.addOpen && !S.sheet) { S.askOpen = false; S.scrollBack = S.askScroll || 0; render(); }
  if (e.key === "Escape" && S.moreOpen) { S.moreOpen = false; render(); }
  if (e.key === "Escape" && S.addOpen) { S.addOpen = false; render(); }
  if (e.key === "Escape" && S.userMenu) { S.userMenu = false; renderUser(); }
  if (e.key === "Enter" && e.target.id === "linkInput") addLink(e.target.value);
  if (e.key === "Enter" && e.target.id === "demoName") document.querySelector("[data-action=signin]")?.click();
});
// Pasting a link straight into the box saves it immediately.
document.addEventListener("paste", (e) => {
  if (e.target.id !== "linkInput") return;
  const txt = e.clipboardData?.getData("text");
  if (extractUrl(txt)) {
    e.preventDefault();
    e.target.value = extractUrl(txt);
    addLink(txt);
  }
});
// Keep "x min ago" labels fresh.
// Only the text changes each minute; a full redraw (clocks, "today") waits for a quiet moment every 15 minutes.
setInterval(() => {
  document.querySelectorAll("[data-ago]").forEach((el) => { const t = ago(Number(el.dataset.ago)); if (el.textContent !== t) el.textContent = t; });
  try { todayMod.refreshCard(); } catch (e) { console.error(e); }
}, 60000);
setInterval(() => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "");
  if (S.tripId && !$modal.open && !S.addOpen && !typing) render();
}, 15 * 60000);

/* ----------------------------------------------- feature modules (ctx) */
// Modules never import this file; everything they need comes through ctx.
const ctx = {
  openAsk,
  S, $form, $modal,
  esc, safeUrl, uid, money, ago, stamp, dayDate, fmtDay, toMin, fromMin, dur, nameOf, who, firstName, toast, friendlyError, stampMe, log, touchTrip,
  openTab, extractUrl, render, renderIdeasGrid, resetModalDirty: () => { modalDirty = false; }, focusDay, openModal, dayItems, ideas, schedule, dayCost, nextOrder, orderForTime, placeIdea, addPlaces, saveTips, dayLabel, mapsQ, inTrip,
  untouched, waitFor, planSnapshot, profileOf, profileText, card, runAnalyse,
  CATEGORIES, MODES, CURRENCIES,
  openTrip, invite, coversOf, coverOf, coverSrc, cssUrl, $form, $modal,
  today, directionsUrl, moveDay, moveStopToDay,
  // Only used to clear an old Claude-link doc when a trip is deleted.
  bridgeToken: () => (S.aiUser ? S.priv?.bridges?.[S.tripId]?.token || "" : ""),
  // Registries.
  tab: (def) => {
    const i = REG.tabs.findIndex((x) => x.id === def.id);
    if (i >= 0) REG.tabs[i] = def;
    else REG.tabs.push(def);
  },
  action: (name, fn) => { REG.actions[name] = fn; },
  on: (event, fn) => { (REG.events[event] ||= []).push(fn); },
  slot: (name, fn) => { (REG.slots[name] ||= []).push(fn); },
  renderSlot: slot,
  layer: addLayer, syncLayers,
  checks, smartAll,
  // ctx.costs(fn) registers extra cost rows; ctx.costs() returns the totals.
  costs: (fn) => (typeof fn === "function" ? void REG.costs.push(fn) : costs()),
};
// Built-in tabs use the same registry. Map and Kit are added by their modules.
ctx.tab({ id: "plan", icon: "<svg class=i aria-hidden=true><use href=icons.svg#plan /></svg>", label: "Plan", view: viewPlan, order: 10 });
ctx.tab({ id: "ideas", icon: "<svg class=i aria-hidden=true><use href=icons.svg#ideas /></svg>", label: "Ideas", view: viewIdeas, count: () => ideas().length, order: 30 });
ctx.action("hubEdit", () => {
  if (!S.trip) return;
  $form.innerHTML = hubMod.editHtml({ S, esc, ic, coverOf });
  $form.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => $modal.close()));
  $form.onsubmit = (e) => { e.preventDefault(); $modal.close(); };
  if (!$modal.open) $modal.showModal();
});
ctx.action("ideaSelect", () => { S.sel = S.sel ? null : new Set(); S.selTrip = S.tripId; render(); });
ctx.action("ideaPick", (btn, id) => { if (!S.sel) return; S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id); const it = S.items.find((x) => x.id === id); if (it) selPatch(it); });
ctx.action("ideaSelAll", () => {
  if (!S.sel) return;
  const shown = [...document.querySelectorAll(".icard")].map((c) => c.dataset.id).filter(Boolean);
  const all = shown.length && shown.every((id) => S.sel.has(id));
  shown.forEach((id) => (all ? S.sel.delete(id) : S.sel.add(id)));
  render();
});
ctx.action("ideaSelAdd", bulkAdd);
ctx.tab({ id: "discover", icon: "<svg class=i aria-hidden=true><use href=icons.svg#compass /></svg>", label: "Discover", view: viewDiscover, order: 40, more: true });
ctx.tab({ id: "itinerary", icon: "<svg class=i aria-hidden=true><use href=icons.svg#note /></svg>", label: "Itinerary", view: viewItinerary, order: 80, more: true });
ctx.tab({ id: "trip", icon: "<svg class=i aria-hidden=true><use href=icons.svg#trip /></svg>", label: "Trip", order: 100, view: () => (ensureCurrentWx(), hubMod.view({
  S, esc, ic, money, costs, nameOf, firstName, coverOf, cssUrl, dayDate, shortDay, ago, wxIcon,
  smartCount: () => smartList().length, // every card on Things to check that is not dismissed: badge, hub row and heading agree
  pendingChanges: () => ctx.pendingChanges?.() || 0,
  docCount: () => ctx.docCount?.() || 0, budgetSpent: () => ctx.budget?.totals().spent || 0, budgetBooked: () => ctx.budget?.figures().booked || 0, budgetText: () => ctx.budget?.budgetText() || "", offlineStatus: () => ctx.offlineStatus?.() || "", toBookCount: () => ctx.toBookCount?.() || 0,
})) });
ctx.tab({ id: "settings", icon: "<svg class=i aria-hidden=true><use href=icons.svg#settings /></svg>", label: "Settings", view: () => hubMod.settingsHtml({ S, ic, esc, coverOf, cssUrl }), order: 95, more: true });
ctx.tab({ id: "changes", icon: "<svg class=i aria-hidden=true><use href=icons.svg#clock /></svg>", label: "Recent changes", view: viewChanges, order: 90, more: true });
window.__tripCtx = ctx; // handy for tests and the console
// Share this day (plan.js dayText): the day as plain text for a driver, a concierge or family. The share sheet where there is one, else copied.
ctx.slot("dayHead", (d, i) => `<button class="btn-s" data-action="dayShare" data-id="${i}" title="Send this day as text">Share</button>`);
ctx.action("miniMap", () => { S.miniMap = !S.miniMap; if (S.miniMap) mapMod.retryLoad(ctx); render(); });
ctx.action("dayShare", async (btn, i) => {
  const text = planMod.dayText(planH(), Number(i));
  if (!text) return;
  const title = text.split("\n")[0];
  if (navigator.share) {
    try { await navigator.share({ title, text }); return; } catch (e) { if (e?.name === "AbortError") return; }
  }
  try { await navigator.clipboard.writeText(text); toast("Copied this day. Paste it into a message."); } catch { toast("Couldn't share this day here."); }
});
for (const m of [mapMod, socialMod, captureMod, kitMod, undoMod, connUndoMod, changesMod, connectorMod, bookingsMod, notesMod, planMod, stopsMod, askMod, shareMod, driveMod, searchMod, homeMod, ideasMod, backupsMod, todayMod, docsMod, localMod, budgetMod, offlineMod, phrasesMod]) {
  try { m.init(ctx); } catch (e) { console.error("module init", e); }
}

/* -------------------------------------------------------------------- boot */
(async function boot() {
  takeSharedLink();
  takeJoin();
  shortcutsMod.takeGo();
  try {
    S.store = await createStore();
  } catch (e) {
    $app.innerHTML = `<div class="loading">Couldn't load. Check your connection and config.js.<br><small>${esc(e.message)}</small></div>`;
    return;
  }
  S.store.onSync?.((st) => { S.sync = st; renderSync(); });
  S.store.onWriteError?.((e) => toast(friendlyError(e).text, 6000));
  let tripsUnsub = null, privUnsub = null, rolesRetry = null;
  window.addEventListener("online", () => rolesRetry?.());
  S.store.onUser((u) => {
    S.me = u;
    tripsUnsub?.();
    privUnsub?.();
    privUnsub = null;
    S.aiUser = false;
    S.creator = null; // unknown until the creators doc has been looked up
    S.priv = null;
    if (!u) {
      stopTrip();
      S.tripId = null;
      return render();
    }
    let first = true;
    tripsUnsub = S.store.watchTrips(u.email, (trips) => {
      S.trips = trips;
      homeMod.seedOpened(trips);
      // Record my display name on trips I've been invited to, so the other person sees a name, not an email.
      for (const t of trips)
        if (!t.memberNames?.[u.email])
          S.store.txTrip(t.id, (cur) => ({ memberNames: { ...(cur.memberNames || {}), [u.email]: u.name } })).catch(() => {});
      if (first) {
        first = false;
        const link = parseTripLink(location.hash), linked = link.trip;
        // A fresh start (the app was closed) opens on Your trips; a reload or a trip link reopens the trip.
        // An icon shortcut (?go=) picks its own trip and tab; a trip link wins over it.
        const go = shortcutsMod.peekGo();
        shortcutsMod.clearGo();
        const sc = !linked && go ? shortcutsMod.resolve(go, trips, nowDate(), { session: sessionGet("trip"), last: localGet("trip"), opened: shortcutsMod.readOpened() }) : null;
        if (sc?.home) { sessionSet("trip", ""); if (sc.note) toast(sc.note); }
        const want = linked || sc?.trip || (sc?.home ? "" : sessionGet("trip"));
        if (sc?.add) shortcutsMod.setPendingAdd(true);
        if (want && trips.some((t) => t.id === want)) openTrip(want, linked ? { link } : sc?.tab ? { link: { trip: want, tab: sc.tab, day: 0 } } : {});
        else if (linked) notInvited(linked, u.email);
      }
      if (!S.tripId) render();
      if (S.creator === null) rolesRetry?.(); // the first check couldn't tell
      handlePendingShare();
    }, (e) => {
      console.error(e);
      toast("Couldn't load trips: " + e.message);
    });
    // Only accounts with a creators doc (or an aiUsers doc) can start trips; only aiUsers get Gemini and Claude.
    // null from the store = couldn't tell (offline, nothing cached): stay unknown and ask again when online and when trips load.
    const checkRoles = () => {
      if (S.me?.email !== u.email) return;
      if (!S.aiUser) S.store.aiUser(u.email).then((yes) => {
        if (S.me?.email !== u.email || !yes || S.aiUser) return;
        S.aiUser = true;
        S.creator = true;
        S.store.ensureCreator(u.email).catch(() => {});
        privUnsub?.();
        privUnsub = S.store.watchPrivate(u.email, (p) => { S.priv = p || {}; emit("priv"); render(); });
        render();
      }).catch(() => {});
      if (S.creator !== true) S.store.isCreator(u.email).then((yes) => {
        if (S.me?.email !== u.email || yes === null || S.creator === true) return;
        S.creator = !!yes;
        render();
      }).catch(() => {});
    };
    checkRoles();
    rolesRetry = checkRoles;
    handleJoin();
    render();
  });
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    const hadCtl = !!navigator.serviceWorker.controller; // false on first install: no notice then
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadCtl || document.getElementById("upd")) return; // the page was opened from the saved copy, so a new release taking over always means "Refresh" is worth offering
      const t = document.createElement("div");
      t.id = "upd";
      t.className = "toast upd";
      t.innerHTML = `New version ready · <button class="link light" type="button">Refresh</button>`;
      t.querySelector("button").onclick = () => location.reload();
      document.body.appendChild(t);
    });
    navigator.serviceWorker.register("sw.js").then((reg) => {
      const up = () => reg.update().catch(() => {});
      document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && up());
      setInterval(up, 30 * 60 * 1000);
    }).catch(() => {});
  }
})();

// After a trip opens, pick up a link that was shared into the app.
setInterval(() => {
  if (S.trip && hasPendingShare() && !S.busy) handlePendingShare();
}, 800);
