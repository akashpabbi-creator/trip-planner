// Local time and local money of each place (strip-back Job 7).
// Times in the app are always wall-clock times AT the place (a flight's departure is Delhi time, its arrival is Rome time),
// so nothing is converted; this module finds each place's time zone and says it next to the time.
// Zones and currencies are looked up once per place (Open-Meteo for the zone, OpenStreetMap for the country) and kept on the
// trip as trip.geo = { "<lat1>,<lng1>" | "q:<place text>": { tz, cc, cur } }, so they also work offline.
import { geocode } from "./smart.js";

const EUR = "AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK".split(" ");
const CUR_OF = { IN: "INR", US: "USD", GB: "GBP", AE: "AED", SG: "SGD", TH: "THB", JP: "JPY", AU: "AUD", CA: "CAD", CH: "CHF", ID: "IDR", LK: "LKR", MY: "MYR", VN: "VND", ...Object.fromEntries(EUR.map((c) => [c, "EUR"])) };
const TRANSPORT = new Set(["flight", "train", "bus", "ferry", "car"]);
const p2 = (n) => String(n).padStart(2, "0");

export const geoKey = (lat, lng) => `${Number(lat).toFixed(1)},${Number(lng).toFixed(1)}`;
export const textKey = (s) => "q:" + String(s || "").toLowerCase().replace(/\s+/g, " ").trim();

// Minutes the zone is ahead of UTC at a wall-clock time "YYYY-MM-DDTHH:mm".
export function offsetMin(tz, local) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(local || "");
  if (!m || !tz) return null;
  const want = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let fmt;
  try { fmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch { return null; }
  const at = (ms) => {
    const g = {};
    for (const x of fmt.formatToParts(new Date(ms))) g[x.type] = +x.value;
    return (Date.UTC(g.year, g.month - 1, g.day, g.hour, g.minute) - ms) / 60000;
  };
  let off = at(want);
  off = at(want - off * 60000);
  return off;
}
export const utcLabel = (min) => (min == null ? "" : `UTC${min < 0 ? "-" : "+"}${Math.floor(Math.abs(min) / 60)}${Math.abs(min) % 60 ? ":" + p2(Math.abs(min) % 60) : ""}`);
export const cityOf = (tz) => String(tz || "").split("/").pop().replace(/_/g, " ");
// Minutes in the air or on the road between a departure and an arrival, each in its own zone.
export function travelMinutes(start, startTz, end, endTz) {
  const a = offsetMin(startTz, start), b = offsetMin(endTz, end);
  if (a == null || b == null) return null;
  const ms = (s, off) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13), +s.slice(14, 16)) - off * 60000;
  const d = Math.round((ms(end, b) - ms(start, a)) / 60000);
  return d > 0 && d < 40 * 60 ? d : null;
}
// The wall clock at a place right now: { ymd, min }. Falls back to this device's clock without a zone.
export function placeClock(tz, now = new Date()) {
  if (tz) {
    try {
      const g = {};
      for (const x of new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(now)) g[x.type] = x.value;
      return { ymd: `${g.year}-${g.month}-${g.day}`, min: +g.hour * 60 + +g.minute };
    } catch { /* unknown zone: use the device clock */ }
  }
  return { ymd: `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}`, min: now.getHours() * 60 + now.getMinutes() };
}
export const hm = (min) => `${Math.floor(min / 60)} h${min % 60 ? " " + p2(min % 60) + " min" : ""}`;

let tried = new Set();
let slow = Promise.resolve();
async function getJson(url) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 8000);
  try {
    const r = await fetch(url, { signal: ac.signal, headers: { "Accept-Language": "en" } });
    if (!r.ok) throw new Error("local " + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
// Nominatim asks for at most one request a second.
const nominatim = (lat, lng) => (slow = slow.catch(() => {}).then(async () => {
  const j = await getJson(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=3&lat=${lat}&lon=${lng}`);
  await new Promise((r) => setTimeout(r, 1100));
  return j;
}));
export async function lookup(lat, lng) {
  const [w, g] = await Promise.all([
    getJson(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m&timezone=auto`),
    nominatim(lat, lng).catch(() => null),
  ]);
  const cc = String(g?.address?.country_code || "").toUpperCase();
  return { tz: w?.timezone || "", cc, cur: CUR_OF[cc] || "" };
}

export function init(ctx) {
  const { S, esc } = ctx;
  const trip = () => S.trip;
  const geo = () => trip()?.geo || {};
  const ymd = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;

  // The point a day is "at": its first stop with a location, else the trip's destination.
  function anchor(i) {
    const d = trip()?.days?.[i];
    if (!d) return null;
    const it = S.items.filter((x) => x.dayId === d.id && Number.isFinite(x.lat) && Number.isFinite(x.lng)).sort((a, b) => (a.order || 0) - (b.order || 0))[0];
    if (it) return { lat: it.lat, lng: it.lng };
    const p = trip().place;
    return p && Number.isFinite(p.lat) && Number.isFinite(p.lng) ? { lat: p.lat, lng: p.lng } : null;
  }
  // A day's own place if it is known, else the trip's destination (until the lookup for the day's place comes back).
  const dayZone = (i) => {
    const a = anchor(i), p = trip()?.place;
    return (a && geo()[geoKey(a.lat, a.lng)]) || (p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && geo()[geoKey(p.lat, p.lng)]) || null;
  };
  // Only the day's own first stop's place (null until looked up): no fall-back to the trip's place.
  const dayOwnZone = (i) => {
    const d = trip()?.days?.[i];
    const it = d && S.items.filter((x) => x.dayId === d.id && Number.isFinite(x.lat) && Number.isFinite(x.lng)).sort((a, b) => (a.order || 0) - (b.order || 0))[0];
    return (it && geo()[geoKey(it.lat, it.lng)]) || null;
  };
  const tripZone = () => { const p = trip()?.place; return (p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && geo()[geoKey(p.lat, p.lng)]) || null; };
  const dayIndexOf = (date) => (trip()?.days || []).findIndex((_, i) => ctx.dayDate(i) && ymd(ctx.dayDate(i)) === date);
  const dayCurrency = (i) => dayZone(i)?.cur || "";
  const zoneOfBooking = (b, end) => {
    if (TRANSPORT.has(b.kind)) {
      const z = geo()[textKey(end ? b.to : b.from)];
      if (z) return z;
    }
    const i = dayIndexOf(((end ? b.end : b.start) || b.start || "").slice(0, 10));
    return i >= 0 ? dayZone(i) : null;
  };

  function bookingWhen(b) {
    const t = (s) => (s && s.slice(11, 16) !== "00:00" ? s.slice(11, 16) : "");
    const t1 = t(b.start), t2 = t(b.end);
    if (!t1 && !t2) return null;
    const z1 = zoneOfBooking(b, false), z2 = zoneOfBooking(b, true);
    const name = (txt, z) => String(txt || "").replace(/\s*\(.*?\)\s*/g, " ").trim().split(/[,/]/)[0].trim() || cityOf(z.tz);
    const lab = (z, s, txt) => (z ? ` ${esc(TRANSPORT.has(b.kind) ? name(txt, z) : cityOf(z.tz))}<small title="${esc(z.tz)}"> ${utcLabel(offsetMin(z.tz, s))}</small>` : "");
    const sameDay = (b.end || "").slice(0, 10) === (b.start || "").slice(0, 10);
    let out = t1 ? `${t1}${lab(z1, b.start, b.from)}` : "";
    if (b.end && sameDay && t2) out += ` → ${t2}${lab(z2, b.end, b.to)}`;
    else if (b.end && !sameDay) out += ` until ${new Date(b.end.slice(0, 10) + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}${t2 ? " " + t2 + lab(z2, b.end, b.to) : ""}`;
    if (TRANSPORT.has(b.kind) && z1 && z2 && t1 && t2) {
      const m = travelMinutes(b.start, z1.tz, b.end, z2.tz);
      if (m) out += ` · ${hm(m)}`;
    }
    return out;
  }
  // The clock the trip runs on: the first day's place (else the destination). Today is judged on it, not on the phone's own zone.
  const tripTz = () => {
    for (let i = 0; i < (trip()?.days || []).length; i++) { const z = dayZone(i); if (z?.tz) return z.tz; }
    return "";
  };
  ctx.local = { tripTz, geoKey, textKey, dayZone, dayOwnZone, tripZone, dayCurrency, bookingWhen, zoneOfBooking, lookup, ensure };

  // "Times are Rome time": the note on every day, so nobody has to wonder which clock a time is on.
  ctx.slot("dayHead", (day, i) => {
    const z = dayZone(i);
    if (!z) return "";
    const off = offsetMin(z.tz, (ymd(ctx.dayDate(i) || new Date()) + "T12:00"));
    return `<p class="tz-note muted small" title="${esc(z.tz)}">Times are local: ${esc(cityOf(z.tz))} time (${utcLabel(off)})</p>`;
  });

  // Look up what is missing, a few at a time, online only. Every member's app may do it; the result is the same.
  async function ensure() {
    const t = trip();
    if (!t || !S.tripId || navigator.onLine === false) return;
    const want = new Map(); // key -> () => point
    for (let i = 0; i < (t.days || []).length; i++) { const a = anchor(i); if (a) want.set(geoKey(a.lat, a.lng), { lat: a.lat, lng: a.lng }); }
    for (const b of t.bookings || []) {
      if (!TRANSPORT.has(b.kind)) continue;
      for (const txt of [b.from, b.to]) if (txt) want.set(textKey(txt), { text: txt });
    }
    const todo = [...want].filter(([k]) => !geo()[k] && !tried.has(S.tripId + k)).slice(0, 4);
    if (!todo.length) return;
    for (const [k] of todo) tried.add(S.tripId + k);
    const found = {};
    for (const [k, w] of todo) {
      try {
        const pt = w.text ? await geocode(w.text) : w;
        if (!pt) continue;
        const r = await lookup(pt.lat, pt.lng);
        if (r.tz) found[k] = r;
      } catch (e) { console.warn("local time lookup", e?.message || e); }
    }
    if (!Object.keys(found).length) return;
    await S.store.txTrip(S.tripId, (cur) => ({ geo: { ...(cur.geo || {}), ...found } })).catch(() => {});
  }
  let timer = null;
  const later = () => { clearTimeout(timer); timer = setTimeout(() => ensure().catch(() => {}), 1500); };
  ctx.on("trip", later);
  ctx.on("items", later);
  ctx.on("close", () => { tried = new Set(); });
  window.addEventListener("online", later);
}
