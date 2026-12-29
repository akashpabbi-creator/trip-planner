// Today (strip-back Job 5): on a trip day the Plan opens on today with a "Next" card (leave-by time, Directions), Running late (push the
// rest of the day by 15, 30 or 60 minutes), a tick on every stop of today (struck through, left out of routes) and a rain prompt that
// offers a stop's indoor backup (never swaps by itself). Drawn into the "planToday" slot above the day.
// The clock is the device clock; ?now=HH:MM overrides it for tests.
import { ic } from "./icons.js";
import { placeClock } from "./local.js";
let C, S;
const q = new URLSearchParams(typeof location !== "undefined" ? location.search : "");
const NOW_OVERRIDE = (q.get("now") || "").match(/^\d{1,2}:\d{2}$/)?.[0] || "";
const ui = { late: false, hideRain: "" };
let hourly = null; // { key, at, hours: [{ h, p }] } rain chances for today, kept in memory only
let busy = "";

const CSS = `
.today-card { display: grid; gap: 12px; background: var(--panel); border: 1px solid var(--line); border-radius: 20px; padding: 16px; margin: 0 0 12px; }
.today-card .tc-kick { font-size: 12px; font-weight: 600; color: var(--link); }
.today-card .tc-t { font-family: var(--t-font-head, inherit); font-size: 22px; font-weight: 700; line-height: 1.2; margin: 2px 0; overflow-wrap: anywhere; }
.today-card .tc-sub { font-size: 13px; color: var(--muted); }
.today-card .tc-line { font-size: 14px; }
.today-card .tc-acts { display: flex; gap: 8px; flex-wrap: wrap; }
.today-card .tc-acts a, .today-card .tc-acts button { min-height: 48px; border-radius: 24px; padding: 0 18px; display: inline-flex; align-items: center; justify-content: center; gap: 8px; font-weight: 600; font-size: 15px; text-decoration: none; }
.today-card .tc-dir { flex: 1 1 100%; background: var(--accent); color: var(--accent-ink); border: 1px solid var(--accent); }
.today-card .tc-big { flex: 1 1 0; background: transparent; color: var(--ink); border: 1px solid var(--line); font-size: 14px; }
.today-card .tc-late { flex: 1 1 0; background: transparent; color: var(--ink); border: 1px solid var(--line); font-size: 14px; }
.today-card .tc-late-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.today-card .tc-late-row span { font-size: 13px; color: var(--muted); flex-basis: 100%; }
.today-card .tc-late-row button { min-height: 44px; padding: 0 16px; border-radius: 22px; border: 1px solid var(--line); background: transparent; color: var(--ink); font-weight: 600; }
.today-rain { display: flex; align-items: center; gap: 8px; padding: 0 4px 0 14px; border-radius: 22px; border: 1px solid var(--warn); margin: 0 0 12px; font-size: 13px; min-height: 44px; }
.today-rain p { margin: 0; flex: 1; min-width: 0; padding: 4px 0; line-height: 1.25; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
.today-rain button { flex: none; min-height: 44px; padding: 0 12px; border-radius: 22px; border: 0; background: transparent; color: var(--link); font-weight: 700; }
.today-rain .tr-x { padding: 0; width: 44px; border: 0; color: var(--muted); }
.tc-bigcard { text-align: center; padding: 8px 4px; }
.tc-bigk { margin: 0; font-size: 12px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
.tc-bigt { margin: 8px 0 12px; font-size: 34px; line-height: 1.15; overflow-wrap: anywhere; }
.tc-bigaddr { margin: 0 0 16px; padding: 16px; border-radius: 14px; background: var(--panel-2); font-size: 24px; line-height: 1.3; font-weight: 600; overflow-wrap: anywhere; }
.stop-row.done .c-title, .stop-row.done .c-meta { text-decoration: line-through; color: var(--muted); }
.stop-row.done { opacity: .75; }
.stop-row .sr-tick { order: 2; flex: none; width: 44px; height: 44px; display: grid; place-items: center; border: 0; background: none; padding: 0; color: var(--muted); }
.stop-row .sr-tick .ring { width: 24px; height: 24px; border-radius: 50%; border: 2px solid var(--muted); display: grid; place-items: center; }
.stop-row .sr-tick .ring .i { width: 16px; height: 16px; opacity: 0; }
.stop-row.done .sr-tick .ring { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
.stop-row.done .sr-tick .ring .i { opacity: 1; }
`;

const nowMin = () => {
  if (NOW_OVERRIDE) return C.toMin(NOW_OVERRIDE);
  return placeClock(C.local?.tripTz?.()).min; // the place's clock, not the phone's
};
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const stop = (id) => S.items.find((i) => i.id === id);
const booked = (it) => (S.trip.bookings || []).some((b) => b.itemId === it.id) || (it.docs || []).length > 0;

// Words that make a place indoors, for choosing which backup to offer when it rains.
const INDOOR = /muse(um|o|e)|galler|pinacotec|church|cathedral|basilica|mall|cinema|aquarium|spa\b|library|palace|temple|theatre|theater|cafe|café|restaurant|market hall|indoor/i;
export const indoorish = (it) => it.indoor === true || ["food", "shopping", "stay", "transport"].includes(it.category) || INDOOR.test(it.title || "");

// Is the shown day today's? The card only sits on today.
function onToday() {
  const i = C.today();
  if (i < 0 || S.tab !== "plan" || S.planAll) return -1;
  const n = S.trip.days.length;
  return Math.max(0, Math.min(S.stripDay || 0, n - 1)) === i ? i : -1;
}

/* ------------------------------------------------------------ rain */
async function ensureHourly(i) {
  const p = S.trip.place;
  const date = C.dayDate(i);
  if (!p || p.lat == null || !date || busy) return;
  const key = `${S.tripId}:${ymd(date)}`;
  if (hourly?.key === key && Date.now() - hourly.at < 30 * 60e3) return;
  if (hourly?.tried === key && Date.now() - hourly.triedAt < 5 * 60e3) return;
  hourly = { ...(hourly?.key === key ? hourly : { key, at: 0, hours: [] }), tried: key, triedAt: Date.now() };
  busy = key;
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lng}&hourly=precipitation_probability&start_date=${ymd(date)}&end_date=${ymd(date)}&timezone=auto`);
    if (!r.ok) throw new Error("weather " + r.status);
    const h = (await r.json()).hourly || {};
    const hours = (h.time || []).map((t, k) => ({ h: Number(String(t).slice(11, 13)), p: h.precipitation_probability?.[k] ?? 0 }));
    hourly = { key, at: Date.now(), hours, tried: key, triedAt: Date.now() };
    busy = "";
    if (hours.length) C.render();
  } catch (e) {
    busy = "";
  }
}
// First hour from now with a real chance of rain, or -1.
function rainFrom(now) {
  const hs = hourly?.hours || [];
  const h = hs.find((x) => x.h >= Math.floor(now / 60) && x.p >= 50);
  return h ? h.h : -1;
}
function rainPrompt(sch, now, i) {
  const from = rainFrom(now);
  if (from < 0) return "";
  const key = `${S.tripId}:${i}:${from}`;
  if (ui.hideRain === key) return "";
  for (const s of sch) {
    if (s.it.done || s.end <= from * 60 || s.end <= now || indoorish(s.it)) continue;
    const b = S.items.filter((x) => x.backupFor === s.it.id).find(indoorish);
    if (!b) continue;
    const E = C.esc;
    return `<div class="today-rain" id="todayRain" role="status"><p title="Swap “${E(s.it.title)}” for its indoor backup “${E(b.title)}”"><b>Rain ${C.fromMin(from * 60)}</b> · ${E(b.title)} instead?</p>
      <button type="button" data-action="bkSwap" data-id="${s.it.id}" data-b="${b.id}" aria-label="Swap ${E(s.it.title)} for its indoor backup ${E(b.title)}">Swap</button>
      <button type="button" class="tr-x" data-action="todayRainHide" data-key="${E(key)}" aria-label="Not now">${ic("x")}</button></div>`;
  }
  return "";
}

/* ------------------------------------------------------------ card */
function card() {
  const i = onToday();
  if (i < 0) return "";
  ensureHourly(i);
  const E = C.esc;
  const day = S.trip.days[i];
  const sch = C.schedule(day.id);
  const now = nowMin();
  const open = sch.filter((s) => !s.it.done);
  const cur = open.find((s) => s.start <= now && s.end > now);
  const nextS = open.find((s) => s.start > now);
  const k = nextS ? sch.indexOf(nextS) : -1;
  const leg = nextS && (k > 0 || nextS.it.travel?.fromPrevDay) ? Number(nextS.it.travel?.minutes) || 0 : 0;
  const m = nextS && C.MODES[nextS.it.travel?.mode];
  const date = C.dayDate(i);
  const d8 = date ? ymd(date) : "";
  const nBooked = C.dayBookings ? C.dayBookings(i).length : (S.trip.bookings || []).filter((b) => d8 && String(b.start || "").slice(0, 10) === d8).length; // they sit in the day below, in time order
  let body;
  if (nextS) {
    const it = nextS.it;
    const cat = C.CATEGORIES[it.category]?.label || "Stop";
    const sub = [`${cat} at ${C.fromMin(nextS.start)}`, leg ? `${C.dur(leg)}${m ? " " + m.label.toLowerCase() : ""}` : ""].filter(Boolean).join(" · ");
    body = `<div><span class="tc-kick">Next${leg ? ` · leave by ${C.fromMin(nextS.start - leg)}` : ` · at ${C.fromMin(nextS.start)}`}</span>
        <div class="tc-t">${E(it.title)}</div><div class="tc-sub">${E(sub)}</div></div>
      <div class="tc-acts"><a class="tc-dir dir-link" href="${C.directionsUrl(it)}" target="_blank" rel="noopener">${ic("map")} Directions</a>
        <button type="button" class="tc-big" data-action="todayBig" data-id="${it.id}" aria-label="Show ${E(it.title)} big, for a driver">Show driver</button>
        <button type="button" class="tc-late" data-action="todayLate" aria-expanded="${ui.late}">Running late</button>
        <button type="button" class="tc-big" data-action="phrasesOpen" data-id="${i}" aria-label="Phrases for today's town">Phrases</button></div>
      ${ui.late ? `<div class="tc-late-row" id="todayLateRow"><span>Push the rest of today back by</span>${[15, 30, 60].map((n) => `<button type="button" data-action="todayLateBy" data-min="${n}">${n} min</button>`).join("")}</div>` : ""}`;
  } else {
    body = `<div><span class="tc-kick">Today</span><div class="tc-t">${sch.length ? "That's everything for today." : nBooked ? "Booked for today" : "Nothing planned for today."}</div></div>
      <div class="tc-acts"><button type="button" class="tc-big" data-action="phrasesOpen" data-id="${i}" aria-label="Phrases for today's town">Phrases</button></div>`;
  }
  return `${rainPrompt(sch, now, i)}<section class="today-card" id="todayCard" aria-label="Today, Day ${i + 1}">
    ${cur ? `<div class="tc-line">Now: <b>${E(cur.it.title)}</b> <span class="muted">until ${C.fromMin(cur.end)}</span></div>` : ""}
    ${body}
  </section>`;
}

// "Next" and "Now" move with the clock: redraw just the card each minute, never the page.
export function refreshCard() {
  const el = document.getElementById("todayCard");
  if (!el || !S.trip) return;
  const f = document.activeElement;
  if (f && el.contains(f) && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName)) return; // typing: leave it alone
  const nxt = Object.assign(document.createElement("div"), { innerHTML: card() }).querySelector("#todayCard");
  if (!nxt || nxt.outerHTML === el.outerHTML) return;
  // A tapped link or button keeps the focus: put it back on the matching control after the swap.
  const key = f && el.contains(f) ? (f.dataset.action ? `[data-action="${f.dataset.action}"]` : f.className ? "." + f.classList[0] : "") : "";
  el.replaceWith(nxt);
  if (key) nxt.querySelector(key)?.focus({ preventScroll: true });
}

/* ------------------------------------------------------------ actions */
async function tick(id) {
  const it = stop(id);
  if (!it) return;
  await S.store.updateItem(S.tripId, id, { done: !it.done, ...C.stampMe() });
  await C.log(`${it.done ? "unticked" : "ticked off"} “${it.title}”`);
  await C.touchTrip();
}

// Push the rest of today back: stops after now move by `mins`. A stop with a booking keeps its time (the clash warning shows if it no longer fits).
async function pushRest(mins) {
  const i = C.today();
  if (i < 0) return;
  const day = S.trip.days[i];
  const sch = C.schedule(day.id);
  const now = nowMin();
  const rest = sch.filter((s) => !s.it.done && s.start > now);
  const ups = [], before = [];
  let chained = false; // the stop before is shifted, so a stop with no fixed time follows it by itself
  for (const s of rest) {
    const fixed = !s.auto;
    if (fixed && booked(s.it)) { chained = false; continue; }
    if (!fixed && chained) continue;
    const t = Math.min(23 * 60 + 59, s.start + mins);
    ups.push([s.it.id, { time: C.fromMin(t), ...C.stampMe() }]);
    before.push([s.it.id, { time: s.it.time || "" }]);
    chained = true;
  }
  ui.late = false;
  if (!ups.length) { C.toast("Nothing left to push back today."); C.render(); return; }
  await S.store.batchUpdateItems(S.tripId, ups);
  const what = `pushed the rest of today back ${mins} min`;
  await C.log(what);
  await C.touchTrip();
  C.render();
  C.undoBar(`Rest of today pushed back ${mins} min`, C.restoreOrder(before, what));
}

// Show driver big: the next stop's name and address in large type, for a cab or tuk-tuk driver or a hotel drop-off. No network needed.
function showBig(id) {
  const it = stop(id);
  if (!it) return;
  const E = C.esc;
  const addr = it.location && it.location !== it.title ? it.location : [it.location || "", S.trip.destination].filter(Boolean).join(", ");
  C.$form.innerHTML = `<div class="tc-bigcard"><p class="tc-bigk">Show driver</p><h3 class="tc-bigt">${E(it.title || "Stop")}</h3>
    ${addr ? `<p class="tc-bigaddr">${E(addr)}</p>` : ""}
    <div class="m-actions"><button type="button" id="tcBigCopy">Copy</button><button type="button" class="primary" data-close>Done</button></div></div>`;
  C.$form.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => C.$modal.close()));
  C.$form.querySelector("#tcBigCopy").onclick = async () => {
    const txt = [it.title, addr].filter(Boolean).join("\n");
    try { await navigator.clipboard.writeText(txt); C.toast("Copied"); } catch { C.toast(txt); }
  };
  C.$form.onsubmit = (e) => { e.preventDefault(); C.$modal.close(); };
  if (!C.$modal.open) C.$modal.showModal();
}

export function init(c) {
  C = c;
  S = c.S;
  document.head.append(Object.assign(document.createElement("style"), { id: "css-today", textContent: CSS }));
  C.slot("planToday", card);
  C.action("todayTick", (btn, id) => tick(id));
  C.action("todayBig", (btn, id) => showBig(id));
  C.action("todayLate", () => { ui.late = !ui.late; C.render(); });
  C.action("todayLateBy", (btn) => pushRest(Number(btn.dataset.min)));
  C.action("todayRainHide", (btn) => { ui.hideRain = btn.dataset.key; C.render(); });
}
