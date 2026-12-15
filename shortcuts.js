// Long-press app icon shortcuts (manifest "shortcuts"): ./?go=today|add|docs|map. The URL can't name a trip, so the app picks one.
// The go value is kept in sessionStorage (like a pending join) so it survives sign-in, and is resolved once, at the first trips snapshot.
const KEY = "tp-go";
const WORDS = ["today", "add", "docs", "map"];
const DAY = 86400000;
let pendingAdd = false;

// Called at boot: remember ?go= and drop only that param from the address (a reload must not fire it again).
export function takeGo(loc = location) {
  const p = new URLSearchParams(loc.search);
  if (!p.has("go")) return;
  const go = p.get("go");
  p.delete("go");
  try { if (WORDS.includes(go)) sessionStorage.setItem(KEY, go); } catch { /* private window */ }
  const q = p.toString();
  history.replaceState(null, "", loc.pathname + (q ? "?" + q : "") + loc.hash);
}
export function peekGo() { try { return sessionStorage.getItem(KEY) || ""; } catch { return ""; } }
export function clearGo() { try { sessionStorage.removeItem(KEY); } catch { /* ignore */ } }

const startOf = (t) => (t.startDate ? new Date(t.startDate + "T00:00:00") : null);
const endOf = (t) => { const s = startOf(t); return s ? new Date(s.getTime() + (Math.max((t.days || []).length, 1) - 1) * DAY) : null; };
const dayStart = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
export const happeningToday = (t, now) => { const s = startOf(t), e = endOf(t), n = dayStart(now); return !!s && s <= n && e >= n; };

// Which trip a shortcut opens: open in this session > happening today (most recently opened if two) > next upcoming > last opened.
// opened = { tripId: ms } (home.js "seen" map); last = localStorage tp-trip. Returns a trip id or "".
export function pickTrip(trips, now, { session = "", last = "", opened = {} } = {}) {
  const has = (id) => id && trips.some((t) => t.id === id);
  if (has(session)) return session;
  const n = dayStart(now);
  const byOpened = (a, b) => (opened[b.id] || 0) - (opened[a.id] || 0);
  const live = trips.filter((t) => happeningToday(t, n)).sort(byOpened);
  if (live.length) return live[0].id;
  const next = trips.filter((t) => startOf(t) && startOf(t) > n).sort((a, b) => startOf(a) - startOf(b));
  if (next.length) return next[0].id;
  if (has(last)) return last;
  return "";
}

// Decide what the shortcut does. Returns { trip, tab, add } to open a trip, or { home: true, note } to stay on Your trips.
export function resolve(go, trips, now, ctxIn) {
  if (!WORDS.includes(go)) return null;
  if (go === "today") {
    const s = ctxIn.session && trips.find((t) => t.id === ctxIn.session);
    const id = s && happeningToday(s, now) ? s.id : pickLive(trips, now, ctxIn.opened);
    return id ? { trip: id, tab: "plan" } : { home: true };
  }
  const trip = pickTrip(trips, now, ctxIn);
  if (!trip) return { home: true, note: "Make or join a trip first" };
  if (go === "add") return { trip, add: true };
  return { trip, tab: go === "docs" ? "docs" : "map" };
}
function pickLive(trips, now, opened = {}) {
  const n = dayStart(now);
  const live = trips.filter((t) => happeningToday(t, n)).sort((a, b) => (opened[b.id] || 0) - (opened[a.id] || 0));
  return live[0]?.id || "";
}

export function readOpened() { try { return JSON.parse(localStorage.getItem("tp-trip-seen") || "{}") || {}; } catch { return {}; } }
export const setPendingAdd = (v) => { pendingAdd = !!v; };
export function takePendingAdd() { const v = pendingAdd; pendingAdd = false; return v; }
