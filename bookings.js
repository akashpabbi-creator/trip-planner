// bookings: Kit tab section "Bookings" (flights, hotels, tickets; from pasted emails). Also a strip on each Plan day and costs in Budget.
import { rateFor } from "./kit.js";
import { ic } from "./icons.js";

export const KINDS = {
  flight: { icon: "<svg class=i aria-hidden=true><use href=icons.svg#flight /></svg>", label: "Flight" }, hotel: { icon: "<svg class=i aria-hidden=true><use href=icons.svg#hotel /></svg>", label: "Hotel" }, train: { icon: "<svg class=i aria-hidden=true><use href=icons.svg#train /></svg>", label: "Train" },
  bus: { icon: "<svg class=i aria-hidden=true><use href=icons.svg#bus /></svg>", label: "Bus" }, ferry: { icon: "<svg class=i aria-hidden=true><use href=icons.svg#ferry /></svg>", label: "Ferry" }, car: { icon: "<svg class=i aria-hidden=true><use href=icons.svg#car /></svg>", label: "Car" },
  tickets: { icon: "<svg class=i aria-hidden=true><use href=icons.svg#ticket /></svg>", label: "Tickets" }, other: { icon: "<svg class=i aria-hidden=true><use href=icons.svg#pushpin /></svg>", label: "Other" },
};
const CUR_SYM = { "₹": "INR", "rs": "INR", "inr": "INR", "$": "USD", "usd": "USD", "€": "EUR", "eur": "EUR", "£": "GBP", "gbp": "GBP", "aed": "AED", "sgd": "SGD", "thb": "THB", "jpy": "JPY", "¥": "JPY" };

function cleanBooking(b, trip) {
  const dt = (v) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v || "") ? v.slice(0, 16) : /^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v + "T00:00" : "");
  return {
    kind: KINDS[b.kind] ? b.kind : "other", title: String(b.title || "").slice(0, 120), ref: String(b.ref || "").slice(0, 40),
    start: dt(b.start), end: dt(b.end), from: String(b.from || "").slice(0, 80), to: String(b.to || "").slice(0, 80),
    address: String(b.address || "").slice(0, 160), cost: Number(b.cost) || 0, currency: String(b.currency || trip.currency || "INR").toUpperCase().slice(0, 3),
    notes: String(b.notes || "").slice(0, 200),
  };
}

/* ------------------------------------------------------------ regex fallback */
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const MONRE = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*";
const p2 = (n) => String(n).padStart(2, "0");

// Finds every date in the text, in order, as { at, ymd }. A missing year comes from the trip.
export function datesIn(text, trip = {}) {
  const found = [];
  const base = trip.startDate ? new Date(trip.startDate + "T00:00:00") : new Date();
  const fix = (d, m, y) => {
    d = Number(d); m = Number(m);
    if (!(d >= 1 && d <= 31 && m >= 1 && m <= 12)) return null;
    if (y) y = Number(y) < 100 ? 2000 + Number(y) : Number(y);
    else {
      y = base.getFullYear();
      if (new Date(y, m - 1, d) < new Date(base.getTime() - 120 * 86400000)) y++;
    }
    return `${y}-${p2(m)}-${p2(d)}`;
  };
  const add = (re, fn) => { for (const m of text.matchAll(re)) { const ymd = fn(m); if (ymd) found.push({ at: m.index, ymd }); } };
  add(/\b(20\d\d)-(\d\d)-(\d\d)\b/g, (m) => fix(m[3], m[2], m[1]));
  add(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-,/]+${MONRE}(?:[\\s\\-,.]+(\\d{4})(?!\\d)|-(\\d{2})(?![\\d:]))?`, "gi"), (m) => fix(m[1], MON[m[2].toLowerCase()], m[3] || m[4]));
  add(new RegExp(`\\b${MONRE}\\.?\\s+(\\d{1,2})(?!\\d)(?:st|nd|rd|th)?(?:,?\\s+(\\d{4})(?!\\d))?`, "gi"), (m) => fix(m[2], MON[m[1].toLowerCase()], m[3]));
  add(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4}|\d{2})\b/g, (m) => fix(m[1], m[2], m[3]));
  return found.sort((a, b) => a.at - b.at).filter((x, i, a) => !i || x.at - a[i - 1].at > 3);
}
// Finds every clock time as { at, hm }: "06:40", "6:40 PM", "6 pm", "0640 hrs".
export function timesIn(text) {
  const found = [];
  const to24 = (h, mi, ap) => {
    h = Number(h);
    if (ap) { ap = ap.toLowerCase(); if (ap === "pm" && h < 12) h += 12; if (ap === "am" && h === 12) h = 0; }
    return h < 24 && Number(mi) < 60 ? `${p2(h)}:${p2(mi)}` : null;
  };
  const add = (re, fn) => { for (const m of text.matchAll(re)) { const hm = fn(m); if (hm) found.push({ at: m.index, hm }); } };
  add(/(?<![\d:.])(\d{1,2}):([0-5]\d)(?::\d\d)?\s*(am|pm)?(?![\d])/gi, (m) => to24(m[1], m[2], m[3]));
  add(/(?<![\d:.])([01]\d|2[0-3])([0-5]\d)\s*(?:hrs?|h)\b/gi, (m) => to24(m[1], m[2]));
  add(/(?<![\d:.])(\d{1,2})\s*(am|pm)\b/gi, (m) => to24(m[1], "00", m[2]));
  return found.sort((a, b) => a.at - b.at).filter((x, i, a) => !i || x.at - a[i - 1].at > 2);
}
const firstDateTime = (seg, trip) => ({ date: datesIn(seg, trip)[0]?.ymd || "", time: timesIn(seg)[0]?.hm || "" });
const plusDay = (ymd) => { const d = new Date(ymd + "T00:00:00"); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };

const REF_LABEL = /(?:PNR(?:\s*(?:no\.?|number))?|booking\s*(?:ref(?:erence)?|id|no\.?|number|code)|confirmation\s*(?:no\.?|number|code|#|id)?|reservation\s*(?:no\.?|number|code|id)?|record\s*locator|itinerary\s*(?:no\.?|number)|ticket\s*(?:no\.?|number)|reference\s*(?:no\.?|number)?)/i;
function findRef(text) {
  const re = new RegExp(REF_LABEL.source + "(?:\\s*\\([^)]{1,14}\\))?\\s*(?:is|:|#|-|–)?\\s*:?\\s*([A-Za-z0-9]{5,14})\\b", "gi");
  for (const m of text.matchAll(re)) {
    const c = m[1];
    if (/^(number|details|confirmed|reference|booking|reservation|status)$/i.test(c)) continue;
    if (/\d/.test(c) || c === c.toUpperCase()) return c.toUpperCase();
  }
  return "";
}
function findCost(text, fallbackCur) {
  const cur = (s) => CUR_SYM[(s || "").toLowerCase().replace(/[.\s]/g, "")] || "";
  const money = "(₹|rs\\.?|inr|usd|eur|gbp|aed|sgd|thb|jpy|\\$|€|£|¥)?\\s*([\\d][\\d,]*(?:\\.\\d{1,2})?)\\s*(inr|usd|eur|gbp|aed|sgd|thb|jpy)?";
  for (const label of ["grand total", "total(?:\\s+(?:amount|fare|price|paid|payable|cost))?", "amount (?:paid|payable|charged)", "net (?:amount|fare)", "(?:base )?fare", "price"]) {
    const re = new RegExp(`\\b${label}\\b[^\\d₹$€£¥\\n]{0,24}?${money}`, "i");
    const m = text.match(re);
    if (m) {
      const amount = Number(m[2].replace(/,/g, ""));
      if (amount > 0) return { cost: amount, currency: cur(m[1]) || cur(m[3]) || fallbackCur };
    }
  }
  return { cost: 0, currency: fallbackCur };
}
const AIRLINES = "6E|AI|UK|SG|IX|QP|I5|G8|9W|S5|2T|AK|EK|QR|EY|SQ|BA|LH|AF|KL|TG|TK|UL|WY|GF|FZ|G9|MH|VN|CX|NH|JL|QF|VS|LX|OS|AY|SK|EI|IB|TP|AZ|LO|OD|FD|SV|KU|J9|W6|FR|U2|DL|UA|AA|AC|AM|JQ|NZ|PR|CI|BR|KE|OZ|MU|CA|CZ|HU|SC|BI|VJ|JT|ID|QZ";
function findFlightNo(text) {
  let m = text.match(/\bflight\s*(?:no\.?|number|#)?\s*[:\-]?\s*([A-Z0-9]{2})[\s-]?(\d{2,4})\b/);
  if (!m || !/[A-Z]/.test(m[1])) m = text.match(new RegExp(`\\b(${AIRLINES})[\\s-]?(\\d{2,4})\\b`));
  return m ? `${m[1]} ${m[2]}` : "";
}
const WORD = "[A-Z][A-Za-z.']+(?: [A-Z][A-Za-z.']+)*";
function placeOf(seg) {
  const m = seg.match(new RegExp(`(${WORD})\\s*\\(([A-Z]{3,5})\\)`));
  return m ? { name: m[1], code: m[2], text: `${m[1]} (${m[2]})` } : null;
}

// Fills a booking from the text of a confirmation email: PNR/confirmation code, flight number, dates, times,
// check-in/out, amount. Always returns something; `got` says how many facts were found.
export function parseBookingText(text, trip = {}) {
  text = String(text || "").replace(/\r/g, "").replace(/[ \t]+/g, " ");
  const cur0 = trip.currency || "INR";
  const b = { kind: "other", title: "", ref: findRef(text), start: "", end: "", from: "", to: "", address: "", cost: 0, currency: cur0, notes: "" };
  Object.assign(b, findCost(text, cur0));
  const flightNo = findFlightNo(text);
  const addr = text.match(/\baddress\s*[:\-]\s*(.+)/i);
  if (addr) b.address = addr[1].trim().slice(0, 160);

  if (flightNo || /\b(boarding pass|airline|e-?ticket)\b/i.test(text)) {
    b.kind = "flight";
    const dep = text.search(/\bdepart/i), arr = text.search(/\barriv/i);
    const depSeg = dep >= 0 ? text.slice(dep, arr > dep ? arr : dep + 220) : text;
    const arrSeg = arr >= 0 ? text.slice(arr, arr + 220) : "";
    const d = firstDateTime(depSeg, trip), a = firstDateTime(arrSeg, trip);
    if (!d.date) d.date = datesIn(text, trip)[0]?.ymd || "";
    if (!d.time) d.time = timesIn(text)[0]?.hm || "";
    if (!a.time) a.time = timesIn(text)[1]?.hm || "";
    const from = placeOf(depSeg), to = placeOf(arrSeg);
    const pair = text.match(/\b([A-Z]{3})\s*(?:→|->|–|—|-|to)\s*([A-Z]{3})\b/);
    b.from = from?.text || pair?.[1] || "";
    b.to = to?.text || pair?.[2] || "";
    if (d.date) b.start = `${d.date}T${d.time || "00:00"}`;
    const adate = a.date || d.date;
    if (adate && a.time) b.end = `${adate === d.date && a.time < d.time ? plusDay(adate) : adate}T${a.time}`;
    const codes = [from?.code || pair?.[1], to?.code || pair?.[2]].filter(Boolean);
    b.title = [flightNo, codes.length === 2 ? `${codes[0]} → ${codes[1]}` : ""].filter(Boolean).join(" · ") || "Flight";
  } else if (/check[\s-]?in|check[\s-]?out|\bhotel\b|\bresort\b|\bnights?\b/i.test(text) && !/\b(train|irctc)\b/i.test(text)) {
    b.kind = "hotel";
    const ci = text.search(/check[\s-]?in/i), co = text.search(/check[\s-]?out/i);
    const ciSeg = ci >= 0 ? text.slice(ci, co > ci ? co : ci + 120) : "";
    const coSeg = co >= 0 ? text.slice(co, co > ci ? co + 120 : co + 120) : "";
    const i = firstDateTime(ciSeg, trip), o = firstDateTime(coSeg, trip);
    if (!i.date) i.date = datesIn(text, trip)[0]?.ymd || "";
    if (i.date) b.start = `${i.date}T${i.time || "14:00"}`;
    const nights = Number((text.match(/(\d+)\s*nights?/i) || [])[1]) || 0;
    let outDate = o.date;
    if (!outDate && i.date && nights) { let x = i.date; for (let n = 0; n < nights; n++) x = plusDay(x); outDate = x; }
    if (outDate) b.end = `${outDate}T${o.time || "11:00"}`;
    const name =
      (text.match(/\b(?:hotel|property|resort)\s*(?:name)?\s*[:\-]\s*(.+)/i) || [])[1] ||
      (text.match(/\b(?:your (?:stay|booking|reservation) (?:at|with)|booking at|reservation at|welcome to)\s+([^\n.!,]{3,70})/i) || [])[1] ||
      (text.split("\n").find((l) => /\b(hotel|resort|inn|suites?|villa|lodge|homestay|hostel|residency|palace)\b/i.test(l) && l.length < 80) || "");
    b.title = name.replace(/^[\s:–-]+|\s+(?:is|has been) confirmed.*$/i, "").trim().slice(0, 80) || "Hotel stay";
    if (!b.address) b.address = "";
    b.notes = [nights && `${nights} night${nights > 1 ? "s" : ""}`, (text.match(/\b(?:room type|room)\s*[:\-]\s*([^\n]{3,50})/i) || [])[1]].filter(Boolean).join(" · ");
  } else {
    const kind = /\b(train|irctc|railway)\b/i.test(text) ? "train" : /\b(bus|redbus|volvo)\b/i.test(text) ? "bus" : /\bferry\b/i.test(text) ? "ferry" : /\b(car rental|rental car|self[- ]drive|pick-?up)\b/i.test(text) ? "car" : /\b(ticket|admission|entry|museum|tour)\b/i.test(text) ? "tickets" : "other";
    b.kind = kind;
    const d = datesIn(text, trip)[0];
    const t = timesIn(text);
    if (d) b.start = `${d.ymd}T${t[0]?.hm || "00:00"}`;
    if (d && t[1]) b.end = `${t[1].hm < t[0].hm ? plusDay(d.ymd) : d.ymd}T${t[1].hm}`;
    const no = (text.match(/\btrain\s*(?:no\.?|number|#)?\s*[:\-]?\s*(\d{4,5})\b/i) || [])[1];
    const from = placeOf(text.slice(text.search(/\b(from|board|depart)/i) >= 0 ? text.search(/\b(from|board|depart)/i) : 0));
    const to = placeOf(text.slice(text.search(/\b(to|arriv|destination)\b/i) >= 0 ? text.search(/\b(to|arriv|destination)\b/i) : 0));
    b.from = from?.text || ""; b.to = to && to.text !== b.from ? to.text : "";
    b.title = [KINDS[kind].label, no].filter(Boolean).join(" ") + (b.from && b.to ? ` · ${b.from} → ${b.to}` : "");
  }
  b.got = ["ref", "start", "end", "cost"].filter((k) => b[k]).length + (b.title && !/^(Flight|Hotel stay|Other)$/.test(b.title) ? 1 : 0);
  return b;
}

// A round-trip confirmation holds two flights: returns one booking per leg. The outbound leg, the return leg
// (from the "Return" / "Inbound" heading, else the second flight number). The fare is kept on the outbound leg only,
// so the budget never counts it twice. Anything that is not a clear two-flight email comes back as one booking.
export function parseBookingTexts(text, trip = {}) {
  const t = String(text || "").replace(/\r/g, "");
  const one = () => [parseBookingText(t, trip)];
  const nos = [...new Set([...t.matchAll(/\b([A-Z][A-Z0-9]|[A-Z]\d|\d[A-Z])[\s-]?(\d{2,4})\b/g)].map((m) => `${m[1]}${m[2]}`))].filter((n) => /[A-Z]/.test(n));
  if (!/\b(boarding pass|airline|e-?ticket|flight)\b/i.test(t)) return one();
  const heads = [...t.matchAll(/^\s*(?:return(?:ing)?|inbound)\b.*$/gim)];
  let cut = -1;
  if (heads.length) cut = heads[0].index;
  else if (nos.length >= 2) {
    const at = t.indexOf(t.match(new RegExp(nos[1].replace(/^([A-Z0-9]{2})/, "$1[\\s-]?")))?.[0] ?? "\u0000");
    if (at > 0) cut = t.lastIndexOf("\n", at);
  }
  if (cut <= 20) return one();
  const out = [parseBookingText(t.slice(0, cut), trip), parseBookingText(t.slice(cut), trip)];
  if (out.some((b) => b.kind !== "flight" || !b.start)) return one();
  const ref = out[0].ref || out[1].ref;
  out[0].ref = ref; out[1].ref = ref;
  Object.assign(out[0], findCost(t, trip.currency || "INR"));
  out[1].cost = 0; // the whole fare sits on the outbound leg
  out[1].notes = [out[1].notes, "Return leg; the fare is on the outbound booking."].filter(Boolean).join(" · ");
  out[0].notes = [out[0].notes, "Outbound leg."].filter(Boolean).join(" · ");
  return out;
}

const ymdOf = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;

const CSS = `
.bk-date { font-size: 13px; color: var(--muted); margin: 14px 0 6px; font-weight: 600; text-transform: uppercase; letter-spacing: .03em; }
.bk-card { background: var(--panel); border-radius: var(--radius); box-shadow: var(--shadow); padding: 12px 14px; margin-bottom: 8px; display: grid; grid-template-columns: 30px 1fr auto; gap: 4px 10px; align-items: start; }
.bk-ic { font-size: 22px; grid-row: span 2; }
.bk-title { font-weight: 600; overflow-wrap: anywhere; }
.bk-meta { grid-column: 2 / 4; display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: 13px; color: var(--muted); align-items: center; }
.bk-meta a { color: var(--accent); }
.bk-ref { border: 1px dashed var(--line); background: var(--panel-2); border-radius: 8px; padding: 1px 8px; font-family: ui-monospace, monospace; font-size: 13px; color: var(--ink); }
.bk-acts { grid-column: 2 / 4; display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
.bk-card > .dc-row { grid-column: 2 / 4; min-width: 0; }
.bk-card .btn-s, .bk-acts .btn-s { white-space: normal; text-align: center; flex: 0 1 auto; }
.bk-empty { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.bkd-row .bk-trow { display: flex; align-items: center; gap: 10px; width: 100%; box-sizing: border-box; text-align: left; font: inherit; color: var(--ink); padding: 10px 12px; margin: 4px 0; border: 1px dashed var(--line); border-radius: var(--radius); background: var(--panel-2); min-height: 48px; cursor: pointer; white-space: normal; overflow: hidden; }
.bk-trow .bk-ic { font-size: 18px; grid-row: auto; flex: none; }
.bk-trow .bk-tx { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.bk-trow .bk-tx b { font-weight: 600; overflow-wrap: anywhere; white-space: normal; }
.bk-trow .bk-tx small { color: var(--muted); font-size: 12.5px; overflow-wrap: anywhere; white-space: normal; }
.bkd-row .bk-wrap { min-width: 0; }
.bkd-row .bk-wrap .bk-trow { margin-bottom: 0; }
.bk-chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 6px; }
.bk-chips .bk-ref, .bk-chip { display: inline-flex; align-items: center; gap: 4px; min-height: 36px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--line); background: var(--panel); color: var(--ink); font-size: 13px; font-weight: 600; text-decoration: none; }
.bk-chips .bk-ref { border-style: dashed; background: var(--panel-2); font-weight: 500; }
.bk-chip .i { width: 14px; height: 14px; }
.bk-trow .bk-nd { flex: none; display: inline-flex; align-items: center; gap: 2px; font-size: 12px; color: var(--link); }
.bk-view .dc-row { margin: 8px 0; }
.bk-warn { font-size: 12px; color: var(--warn); }
.bk-links { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.bk-links a { text-decoration: none; }
.bk-form .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
`;

export function init(ctx) {
  const { S, esc, toast, uid } = ctx;
  document.head.append(Object.assign(document.createElement("style"), { id: "css-bookings", textContent: CSS }));
  let queue = [];

  const list = () => [...(S.trip?.bookings || [])].sort((a, b) => (a.start || "9").localeCompare(b.start || "9"));
  const dateOf = (b) => (b.start || "").slice(0, 10);
  const timeOf = (s) => (s && s.slice(11, 16) !== "00:00" ? s.slice(11, 16) : "");
  const cur = () => S.trip?.currency || "INR";
  const mapLink = (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
  const dayStr = (i) => (ctx.dayDate(i) ? ymdOf(ctx.dayDate(i)) : "");
  const niceDate = (ymd) => ymd ? new Date(ymd + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) : "No date";

  // The cost of a booking in the trip's currency, or null when we can't convert it.
  function inTrip(b) {
    const amount = Number(b.cost) || 0;
    if (!amount) return 0;
    const c = (b.currency || cur()).toUpperCase();
    if (c === cur().toUpperCase()) return amount;
    const r = S.trip.rates;
    // trip.rates.map[X] is how much 1 X is worth in the trip currency (same as the spending log).
    if (r && String(r.base).toUpperCase() === cur().toUpperCase() && Number(r.map?.[c]) > 0) return amount * Number(r.map[c]);
    return null;
  }
  const excluded = () => list().filter((b) => inTrip(b) === null);
  // Fetch (and cache on the trip) rates for bookings in other currencies, at most every 30 s.
  let rateBusy = false, rateAt = 0;
  async function ensureRates(force) {
    if (rateBusy || !S.trip || !S.tripId || navigator.onLine === false || (!force && Date.now() - rateAt < 30000)) return;
    const cs = [...new Set(excluded().map((b) => (b.currency || "").toUpperCase()).filter(Boolean))];
    if (!cs.length) return;
    rateBusy = true; rateAt = Date.now();
    try { for (const c of cs) await rateFor(c); } catch (e) { console.warn("booking rate", e); } finally { rateBusy = false; }
    ctx.render();
  }

  /* ---- stays: nights */
  function nightsOf(b) {
    const s = dateOf(b), e = (b.end || "").slice(0, 10);
    if (!s || !e || e <= s) return [];
    const out = [];
    for (let i = 0; i < S.trip.days.length; i++) { const d = dayStr(i); if (d && d >= s && d < e) out.push(i); }
    return out;
  }
  /* ---- Kit sections */
  function bookingCard(b) {
    const k = KINDS[b.kind] || KINDS.other;
    const t1 = timeOf(b.start), t2 = timeOf(b.end);
    const sameDay = (b.end || "").slice(0, 10) === dateOf(b);
    const when = [t1 && (t2 && sameDay ? `${t1} → ${t2}` : t1), !sameDay && b.end ? `until ${niceDate(b.end.slice(0, 10))}${t2 ? " " + t2 : ""}` : ""].filter(Boolean).join(" ");
    const local = ctx.local?.bookingWhen(b); // local.js: each time in the zone of its place, flights with their length
    const route = b.from || b.to ? [b.from, b.to].filter(Boolean).join(" → ") : "";
    const conv = inTrip(b);
    const stayOffer = b.kind === "hotel" && nightsOf(b).length && nightsOf(b).some((i) => !S.trip.days[i].base);
    return `<article class="bk-card" data-id="${esc(b.id)}">
      <div class="bk-ic">${k.icon}</div>
      <div class="bk-title">${esc(b.title || k.label)}</div>
      <button class="btn-s" data-action="bkEdit" data-id="${esc(b.id)}" aria-label="Edit booking"><svg class=i aria-hidden=true><use href=icons.svg#more /></svg></button>
      <div class="bk-meta">
        ${local || when ? `<span>${local || esc(when)}</span>` : ""}${route ? `<span>${esc(route)}</span>` : ""}
        ${b.ref ? `<button class="bk-ref" data-action="bkCopy" data-id="${esc(b.id)}" title="Tap to copy">${esc(b.ref)}</button>` : ""}
        ${b.address ? `<a href="${esc(mapLink(b.address))}" target="_blank" rel="noopener"><svg class=i aria-hidden=true><use href=icons.svg#pin /></svg> ${esc(b.address)}</a>` : ""}
        ${Number(b.cost) ? `<span>${esc(ctx.money(b.cost, (b.currency || cur()).toUpperCase()))}</span>` : ""}
        ${conv === null ? `<span class="bk-warn">Not in the budget (different currency)</span>` : ""}
        ${b.notes ? `<span>${esc(b.notes)}</span>` : ""}
      </div>
      ${ctx.docsRow ? ctx.docsRow("booking", b.id) : ""}
      ${stayOffer ? `<div class="bk-acts"><button class="btn-s" data-action="bkStay" data-id="${esc(b.id)}">Set “staying in” for these nights</button></div>` : ""}
    </article>`;
  }
  function bookingsSection(keep) {
    const bs = list().filter((b) => !keep || keep(b));
    const groups = {};
    bs.forEach((b) => (groups[dateOf(b)] ||= []).push(b));
    return `<section class="d-sec" id="bk-sec">
      <div class="d-head"><h3><svg class=i aria-hidden=true><use href=icons.svg#ticket /></svg> Bookings</h3>
        <span class="bk-links"><button class="btn-s" data-action="bkEmail">Add from an email</button><button class="btn-s" data-action="bkNew">Add booking</button></span></div>
      ${bs.length
        ? Object.keys(groups).sort().map((d) => `<div class="bk-date">${esc(niceDate(d))}</div>${groups[d].map(bookingCard).join("")}`).join("")
        : `<p class="empty">Flights, hotels and tickets in one place. Paste a confirmation email and the details fill in for you.</p>`}
    </section>`;
  }
  ctx.bookingsSection = bookingsSection; // shown on the Bookings and documents screen (docs.js)
  ctx.bookingKinds = KINDS;
  ctx.slot("budget", () => {
    const n = excluded().length;
    return n ? `<p class="muted small" id="bkNotCounted">${n} booking${n > 1 ? "s" : ""} in other currencies ${n > 1 ? "aren't" : "isn't"} counted yet (waiting for an exchange rate).</p>` : "";
  });
  ctx.on("trip", () => ensureRates());
  window.addEventListener("online", () => ensureRates(true));
  /* ---- Plan: bookings as rows of the day's timeline (not stops: no drag handle, they never move a stop's time) */
  const toM = (s) => (s && s.slice(11, 16) !== "00:00" && /^\d\d:\d\d$/.test(s.slice(11, 16)) ? +s.slice(11, 13) * 60 + +s.slice(14, 16) : null);
  const HM = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const TRANSIT = new Set(["train", "bus", "ferry"]);
  const BLOCKS = new Set(["flight", "train", "bus", "ferry"]);
  // Rows for day i: a booking belongs to the day it starts; a hotel also shows on the day it ends (check-out), a flight or train that arrives on a later day shows there as "Arrives".
  // A booking linked to a stop that is on a day shows once, on the stop.
  ctx.dayBookings = (i) => {
    const d = dayStr(i);
    if (!d) return [];
    const onStop = (b) => b.itemId && S.items.some((x) => x.id === b.itemId && S.trip.days.some((dd) => dd.id === x.dayId));
    const rows = [];
    for (const b of list()) {
      if (onStop(b)) continue;
      if (dateOf(b) === d) rows.push({ b, role: b.kind === "hotel" ? "in" : "start", at: toM(b.start), end: BLOCKS.has(b.kind) ? ((b.end || "").slice(0, 10) === d ? toM(b.end) : 24 * 60) : null });
      else if (b.kind === "hotel" && (b.end || "").slice(0, 10) === d) rows.push({ b, role: "out", at: toM(b.end) });
      else if (BLOCKS.has(b.kind) && (b.end || "").slice(0, 10) === d && dateOf(b) && dateOf(b) < d) rows.push({ b, role: "land", at: toM(b.end) }); // lands on a later day: shows there too
    }
    return rows.sort((x, y) => (x.at ?? -1) - (y.at ?? -1));
  };
  // The town of day i, worked out when drawing (never written to the trip): the day's own "staying in", else the hotel that covers that night.
  ctx.dayTown = (i) => {
    const own = (S.trip.days[i]?.base || "").trim();
    if (own) return own;
    const h = list().filter((b) => b.kind === "hotel" && nightsOf(b).includes(i)).sort((a, b) => (a.start || "").localeCompare(b.start || ""))[0];
    return h ? townOf(h).trim() : "";
  };
  // The stop (start..end, minutes) overlaps a flight/train: name the first one, else "".
  // A stop that IS the booking's flight (its name carries the flight code, e.g. "TO 3808") is not a clash with it.
  const codeOf = (t) => ((t || "").match(/\b[A-Z][A-Z0-9]\s?\d{2,4}\b/g) || []).map((c) => c.replace(/\s/g, "").toUpperCase());
  ctx.bookingClash = (i, start, end, name = "") => {
    const mine = codeOf(name);
    const r = ctx.dayBookings(i).find((x) => x.end != null && x.at != null && start < x.end && end > x.at && !(mine.length && codeOf(x.b.title).some((c) => mine.includes(c))));
    return r ? `${(KINDS[r.b.kind] || KINDS.other).label.toLowerCase()} at ${HM(r.at)}` : "";
  };
  ctx.bookingRowHtml = (r) => {
    const { b } = r, k = KINDS[b.kind] || KINDS.other;
    const route = [b.from, b.to].filter(Boolean).join(" → ");
    const what = r.role === "in" ? "Check-in" : r.role === "out" ? "Check-out" : r.role === "land" ? "Arrives" : "";
    const meta = [what, route, r.role === "start" && b.end && (b.end || "").slice(0, 10) === dateOf(b) && timeOf(b.end) ? `arrives ${timeOf(b.end)}` : ""].filter(Boolean).map(esc).join(" · ");
    const nd = (b.docs || []).length;
    // Quiet chips under the row: the reference (tap to copy), the pass or ticket (opens offline), and the way to the airport, station or hotel.
    const dirTo = r.role === "out" || r.role === "land" ? "" : b.address || (b.kind === "flight" && b.from ? `${b.from} airport` : TRANSIT.has(b.kind) ? b.from || "" : "");
    const where = b.kind === "flight" ? "Airport" : b.kind === "train" ? "Station" : b.kind === "bus" ? "Bus stop" : b.kind === "ferry" ? "Port" : "Directions";
    const label = (d) => String(d.title || "Pass").length > 18 ? String(d.title).slice(0, 17) + "…" : String(d.title || "Pass");
    const chips = [
      b.ref ? `<button type="button" class="bk-ref" data-action="bkCopy" data-id="${esc(b.id)}" title="Tap to copy" aria-label="Copy reference ${esc(b.ref)}">${esc(b.ref)}</button>` : "",
      ...(b.docs || []).slice(0, 3).map((d) => `<button type="button" class="bk-chip" data-action="docOpen" data-id="${esc(d.id)}" aria-label="Open ${esc(d.title || "pass")}">${ic("paperclip")} ${nd > 1 ? esc(label(d)) : "Pass"}</button>`),
      dirTo ? `<a class="bk-chip" href="${esc(mapLink(dirTo))}" target="_blank" rel="noopener" aria-label="Directions to ${esc(where.toLowerCase())}">${ic("map")} ${where}</a>` : "",
    ].filter(Boolean).join("");
    return `<div class="stop bkd-row"><span class="tm">${r.at != null ? HM(r.at) : ""}</span>
      <div class="bk-wrap"><button type="button" class="bk-trow" data-action="bkView" data-id="${esc(b.id)}" aria-label="Open ${esc(b.title || k.label)}">
        <span class="bk-ic">${k.icon}</span>
        <span class="bk-tx"><b>${esc(b.title || k.label)}</b>${meta ? `<small>${meta}</small>` : ""}</span>
        ${nd ? `<span class="bk-nd" title="${nd} document${nd > 1 ? "s" : ""}">${ic("paperclip")}${nd}</span>` : ""}
      </button>${chips ? `<div class="bk-chips">${chips}</div>` : ""}</div></div>`;
  };
  ctx.action("bkView", (btn, id) => {
    const b = (S.trip.bookings || []).find((x) => x.id === id);
    if (!b) return;
    const k = KINDS[b.kind] || KINDS.other;
    const when = ctx.local?.bookingWhen(b) || esc([timeOf(b.start), b.end && timeOf(b.end) ? "→ " + timeOf(b.end) : ""].filter(Boolean).join(" "));
    const route = [b.from, b.to].filter(Boolean).join(" → ");
    const dirTo = b.address || (b.kind === "flight" && b.from ? `${b.from} airport` : TRANSIT.has(b.kind) ? b.from || "" : "");
    modal(`<div class="bk-view"><h3>${k.icon} ${esc(b.title || k.label)}</h3>
      <p class="muted small">${esc(niceDate(dateOf(b)))}${when ? " · " + when : ""}${route ? " · " + esc(route) : ""}</p>
      ${b.ref ? `<p><button type="button" class="bk-ref" data-action="bkCopy" data-id="${esc(b.id)}" title="Tap to copy">${esc(b.ref)}</button> <span class="muted small">tap to copy</span></p>` : ""}
      ${ctx.docsRow ? ctx.docsRow("booking", b.id) : ""}
      <div class="dc-row">${dirTo ? `<a class="btn-s" href="${esc(mapLink(dirTo))}" target="_blank" rel="noopener">Directions</a>` : ""}<button type="button" class="btn-s" data-bkedit="${esc(b.id)}">Edit booking</button></div>
      ${b.notes ? `<p class="muted small">${esc(b.notes)}</p>` : ""}
</div>`, () => true, "Done");
    ctx.$form.querySelector("[data-bkedit]")?.addEventListener("click", () => { ctx.$modal.close(); editBooking(id); });
  });
  // A booking with an expense logged for it (bookingId) is counted once, as that expense (budget.js).
  ctx.costs(() => list().filter((b) => !(S.trip.extras || []).some((e) => e && e.bookingId === b.id)).map((b) => ({ booking: true, label: `${b.title || KINDS[b.kind]?.label || "Booking"}`, amount: inTrip(b) || 0 })).filter((r) => r.amount));

  /* ---- modal helper (works for the first and every later step) */
  let submitting = false;
  function modal(html, onSubmit, okLabel = "Save") {
    document.activeElement?.blur?.();
    ctx.$form.innerHTML = html + `<div class="m-actions"><button type="button" value="cancel" data-close>Cancel</button><button class="primary" value="ok">${esc(okLabel)}</button></div>`;
    ctx.$form.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => ctx.$modal.close()));
    ctx.resetModalDirty?.(); // a step swapped in place starts clean
    const mine = async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(ctx.$form).entries());
      if (submitting) return;
      submitting = true;
      try {
        // If saving opened the next step, that step took over the form in place: keep the dialog open.
        if ((await onSubmit(fd)) !== false && ctx.$form.onsubmit === mine) ctx.$modal.close();
      } catch (err) {
        console.error(err);
        toast("Couldn't save: " + err.message);
      } finally { submitting = false; }
    };
    ctx.$form.onsubmit = mine;
    if (!ctx.$modal.open) ctx.$modal.showModal();
    ctx.$form.querySelector("input,select,textarea")?.focus();
  }

  /* ---- booking form */
  const MAX_COST = 1e9;
  function formHtml(b, note = "") {
    const k = (n) => esc(b[n] ?? "");
    return `<div class="bk-form"><h3>${b.id ? "Edit booking" : "Booking"}</h3>
      ${note ? `<p class="muted small">${note}</p>` : ""}
      <label>Type<select name="kind">${Object.entries(KINDS).map(([v, o]) => `<option value="${v}" ${b.kind === v ? "selected" : ""}>${o.label}</option>`).join("")}</select></label>
      <label>Title<input name="title" required value="${k("title")}" placeholder="e.g. IndiGo 6E 2145, or the hotel name"></label>
      <label>Booking reference<input name="ref" value="${k("ref")}" placeholder="PNR or confirmation number" autocapitalize="characters"></label>
      <div class="grid2"><label>Starts<input name="start" type="datetime-local" value="${k("start")}"></label><label>Ends<input name="end" type="datetime-local" value="${k("end")}"></label></div>
      <div class="grid2"><label>From<input name="from" value="${k("from")}"></label><label>To<input name="to" value="${k("to")}"></label></div>
      <label>Address<input name="address" value="${k("address")}" placeholder="Hotels and tickets"></label>
      <div class="grid2"><label>Cost<input name="cost" type="number" min="0" max="1000000000" step="any" value="${b.cost || ""}"></label>
        <label>Currency<select name="currency">${[...new Set([b.currency || cur(), ...ctx.CURRENCIES])].map((c) => `<option ${c === (b.currency || cur()) ? "selected" : ""}>${c}</option>`).join("")}</select></label></div>
      <label>Notes<input name="notes" value="${k("notes")}"></label>
      ${b.itemId ? `<input type="hidden" name="itemId" value="${k("itemId")}">` : ""}
      ${b.id ? `<button type="button" class="btn-s" data-action="bkDelete" data-id="${esc(b.id)}">Delete this booking</button>` : ""}
    </div>`;
  }
  async function saveBooking(f, id) {
    const rawCost = Number(f.cost || 0);
    if (!Number.isFinite(rawCost) || rawCost > MAX_COST) { toast("That cost is too big. Check the number."); return false; }
    if (rawCost < 0) { toast("The cost can't be negative."); return false; }
    const clean = cleanBooking({ ...f, cost: f.cost }, S.trip);
    if (clean.start && clean.end && clean.end < clean.start && !(clean.end.endsWith("T00:00") && clean.end.slice(0, 10) >= clean.start.slice(0, 10))) {
      toast("The end is before the start. Check the dates."); return false;
    }
    clean.title = (f.title || "").trim().slice(0, 120) || KINDS[clean.kind].label;
    if (f.itemId) clean.itemId = String(f.itemId);
    // The new booking is built before the write, with its id fixed: on a weak connection the write can take longer than the screen
    // waits, and a retry (or a second tap) must find the same booking, never add another.
    const base = id ? (S.trip.bookings || []).find((x) => x.id === id) : null;
    let saved = id ? { ...base, ...clean } : { id: uid(), ...clean, by: S.me.email, at: Date.now() };
    const sid = saved.id;
    await S.store.txTrip(S.tripId, (cur_) => {
      const all = cur_.bookings || [];
      if (id) return { bookings: all.map((x) => (x.id === id ? (saved = { ...x, ...clean }) : x)), ...ctx.stampMe() };
      if (all.some((x) => x.id === sid)) return null; // already there
      return { bookings: [...all, saved], ...ctx.stampMe() };
    });
    await ctx.log(`${id ? "updated" : "added"} the booking “${clean.title}”`);
    // A booking linked to a stop that was marked To book makes it Booked.
    if (clean.itemId && S.items.some((x) => x.id === clean.itemId && x.toBook)) await S.store.updateItem(S.tripId, clean.itemId, { toBook: null, ...ctx.stampMe() }).catch(() => {});
    // A price in another currency needs a rate to count in the budget: fetch it now (same as the spending log).
    if (clean.cost && clean.currency.toUpperCase() !== cur().toUpperCase()) rateFor(clean.currency).then(() => ctx.render(), () => {});
    return saved;
  }
  // Shows each prefilled booking in turn so the couple can check it before it is saved.
  function nextFromQueue(total) {
    const b = queue.shift();
    if (!b) return;
    const n = total - queue.length;
    modal(formHtml(b, `${total > 1 ? `Booking ${n} of ${total}. ` : ""}${b.got === 0 ? "I couldn't find much in that email, so please fill in the rest." : "Check the details, then save."}`), async (f) => {
      const saved = await saveBooking(f);
      if (!saved) return false;
      toast("Booking saved.");
      if (saved.kind === "hotel") offerStay(saved, queue.length ? () => nextFromQueue(total) : null);
      else if (queue.length) nextFromQueue(total);
    });
  }
  function offerStay(b, then) {
    const idx = nightsOf(b);
    if (!idx.length || idx.every((i) => (S.trip.days[i].base || "").trim().toLowerCase() === townOf(b).toLowerCase())) return then?.();
    const first = idx[0] + 1, last = idx[idx.length - 1] + 1;
    modal(`<h3><svg class=i aria-hidden=true><use href=icons.svg#hotel /></svg> Set “staying in”?</h3>
      <p>Mark ${esc(b.title)} on ${first === last ? `Day ${first}` : `Days ${first} to ${last}`} (${idx.length} night${idx.length > 1 ? "s" : ""}) so new places land on the right days.</p>
      <label>Staying in<input name="base" required value="${esc(townOf(b))}" placeholder="Town or area"></label>`,
      async (f) => {
        const base = f.base.trim();
        await S.store.txTrip(S.tripId, (c) => ({ days: c.days.map((d, i) => (idx.includes(i) ? { ...d, base } : d)), ...ctx.stampMe() }));
        await ctx.log(`set “staying in ${base}” for ${idx.length} night${idx.length > 1 ? "s" : ""} from the booking “${b.title}”`);
        toast(`Set “staying in ${base}”.`);
        then?.();
      }, "Set it");
    if (then) ctx.$form.querySelector("[data-close]").onclick = () => then();
  }
  // A town for "staying in": the booking's city field, else the last words of the address that aren't a number or code, else the destination.
  function townOf(b) {
    if (b.to && b.kind === "hotel") return b.to.trim();
    const parts = String(b.address || "").split(",").map((s) => s.trim()).filter((s) => s && !/\d/.test(s));
    return parts.length ? parts[parts.length - 1] : S.trip.destination || "";
  }

  /* ---- actions */
  // Opens the booking form prefilled (To book list, stop sheet).
  ctx.openBookingForm = (b) => { queue = []; modal(formHtml({ kind: "other", currency: cur(), ...b }), async (f) => { const s = await saveBooking(f); if (!s) return false; if (s.kind === "hotel") offerStay(s); }); };
  ctx.action("bkNew", () => { queue = []; modal(formHtml({ kind: "flight", currency: cur() }), async (f) => { const s = await saveBooking(f); if (!s) return false; if (s.kind === "hotel") offerStay(s); }); });
  function editBooking(id) {
    const b = (S.trip.bookings || []).find((x) => x.id === id);
    if (b) modal(formHtml(b), (f) => saveBooking(f, id));
  }
  ctx.action("bkEdit", (btn, id) => editBooking(id));
  ctx.action("bkDelete", async (btn, id) => {
    const b = (S.trip.bookings || []).find((x) => x.id === id);
    if (!b) return;
    await S.store.txTrip(S.tripId, (c) => ({ bookings: (c.bookings || []).filter((x) => x.id !== id), ...ctx.stampMe() }));
    await ctx.log(`deleted the booking “${b.title}”`);
    ctx.$modal.close();
    const gone = JSON.parse(JSON.stringify(b)); // with its documents
    ctx.undoBar(`Deleted “${b.title}”`, async () => {
      await S.store.txTrip(S.tripId, (c) => ((c.bookings || []).some((x) => x.id === id) ? null : { bookings: [...(c.bookings || []), gone], ...ctx.stampMe() }));
      await ctx.log(`undid: deleted the booking “${b.title}”`);
    });
  });
  ctx.action("bkCopy", async (btn, id) => {
    const b = (S.trip.bookings || []).find((x) => x.id === id);
    try { await navigator.clipboard.writeText(b.ref); toast(`Copied ref ${b.ref}`); } catch { toast(b.ref); }
  });
  ctx.action("bkStay", (btn, id) => { const b = (S.trip.bookings || []).find((x) => x.id === id); if (b) offerStay(b); });
  ctx.action("bkEmail", () => {
    modal(`<h3><svg class=i aria-hidden=true><use href=icons.svg#ticket /></svg> Add from an email</h3>
      <p class="muted small">Paste the confirmation email (flight, hotel, train, tickets). I read it myself, then you check the details before anything is saved.</p>
      <textarea name="text" rows="9" required placeholder="Paste the email text here"></textarea>`,
      async (f) => {
        const text = f.text.trim();
        if (text.length < 20) { toast("Paste the whole email first."); return false; }
        let found = [], via = "";
        if (!found.length) { found = parseBookingTexts(text, S.trip); via = "rules"; }
        found.forEach((b) => (b.got ??= ["ref", "start", "end", "cost"].filter((k) => b[k]).length + (b.title ? 1 : 0)));
        queue = found;
        setTimeout(() => nextFromQueue(found.length), 0);
        return false;
      }, "Read email");
  });
}
