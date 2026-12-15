import { wxIcon } from "./icons.js";
// kit: Exports (day route link, .kml), Today card, Packing + To-dos, simple expenses.
// Other modules add their sections to the Kit tab through the "kit" slot (shown first); "kitTop" sits above even those.
let ctx, S;
const q = new URLSearchParams(typeof location !== "undefined" ? location.search : ""); // guarded so tests can import this file in Node
const NOW_OVERRIDE = (q.get("now") || "").match(/^\d{1,2}:\d{2}$/)?.[0] || ""; // test override: ?now=HH:MM
const TRANSIT = new Set(["transit", "bus", "train", "ferry"]);
const drafts = {}; // typed-but-unsent input values, kept across re-renders
const ui = { spendForm: false };
let lastCur = "";

const CSS = `
.today-card { background: var(--accent-soft); border: 1px solid var(--line); border-radius: var(--radius); padding: 14px 16px; margin: 0 0 14px; }
.today-card .tc-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.today-card .tc-next { margin-top: 10px; display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.today-card .tc-t { font-size: 18px; font-weight: 600; }
.today-card .tc-line { margin-top: 4px; font-size: 14px; }
.k-sec .k-list { list-style: none; margin: 0; padding: 0; }
.k-row { display: flex; align-items: center; gap: 8px; padding: 8px 2px; border-bottom: 1px solid var(--line); }
.k-row label { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 0; cursor: pointer; }
.k-row input[type=checkbox] { width: 20px; height: 20px; flex: none; accent-color: var(--accent); }
.k-row.done .k-t { text-decoration: line-through; color: var(--muted); }
.k-row .k-meta { margin-left: auto; white-space: nowrap; }
.k-row .k-x { border: 0; background: none; color: var(--muted); padding: 2px 8px; }
.k-add { margin-top: 10px; }
.k-add select { flex: 0 1 130px; }
.k-sum { display: flex; gap: 6px 18px; flex-wrap: wrap; margin: 4px 0 10px; font-size: 14px; }
.k-sum b { font-size: 17px; }
.k-spend-form { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 10px 0; }
.k-spend-form .wide { grid-column: 1 / -1; }
.k-spend-form input, .k-spend-form select { width: 100%; min-width: 0; }
.k-day-h { margin: 12px 0 2px; font-size: 13px; color: var(--muted); font-weight: 600; }
.k-amt { margin-left: auto; text-align: right; white-space: nowrap; }
.k-how { flex-basis: 100%; margin: 2px 0 0; }
.k-route { text-decoration: none; color: var(--accent); }
`;

export function init(c) {
  ctx = c;
  S = c.S;
  document.head.append(Object.assign(document.createElement("style"), { id: "css-kit", textContent: CSS }));

  ctx.tab({ id: "kit", icon: "<svg class=i aria-hidden=true><use href=icons.svg#backpack /></svg>", label: "Kit", order: 50, view: viewKit });
  ctx.slot("planToday", todayCard);
  ctx.slot("dayHead", routeLink);
  ctx.slot("itinActions", exportButtons);
  ctx.slot("budget", spendSection);

  ctx.action("kAdd", addItem);
  ctx.action("kTick", tickItem);
  ctx.action("kDel", delItem);
  ctx.action("kKml", () => download(slug() + ".kml", "application/vnd.google-earth.kml+xml", buildKml()));
  ctx.action("kSpendForm", () => { ui.spendForm = !ui.spendForm; ctx.render(); });
  ctx.action("kSpendAdd", addSpend);
  ctx.action("kSpendDel", delSpend);

  document.addEventListener("input", (e) => { if (e.target.dataset?.kd) drafts[e.target.id] = e.target.value; });
  document.addEventListener("keydown", (e) => {
    const m = /^kAdd-(pack|todo)$/.exec(e.target.id || "");
    if (m && e.key === "Enter") { e.preventDefault(); addItem(null, m[1]); }
  });
  ctx.on("render", restoreDrafts);
  ctx.on("render", guideFailNote);
  ctx.on("trip", () => fixPending());
  window.addEventListener("online", () => fixPending(true));
}

/* ------------------------------------------------------------------ helpers */
const trip = () => S.trip;
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const nowMin = () => {
  if (NOW_OVERRIDE) return ctx.toMin(NOW_OVERRIDE);
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};
const slug = () => (trip().name || "trip").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "trip";
const members = () => trip().members || [];
function restoreDrafts() {
  for (const [id, v] of Object.entries(drafts)) {
    const el = document.getElementById(id);
    if (el && el.value !== v && document.activeElement !== el) el.value = v;
  }
}
const clearDrafts = (...ids) => ids.forEach((id) => { delete drafts[id]; const el = document.getElementById(id); if (el) el.value = ""; });
function download(name, mime, text) {
  if (text == null) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// Discover: when the travel guide could not be reached, say so instead of "No guide listings found".
function guideFailNote() {
  const g = S.trip?.guide;
  if (!g?.failed || g.listings?.length) return;
  for (const p of document.querySelectorAll(".d-sec p.muted.small"))
    if (/^No guide listings found/.test(p.textContent)) p.textContent = "Couldn't reach the travel guide. Check your connection and tap Refresh.";
}

/* ------------------------------------------------------------ day route link */
function pointOf(it) {
  if (Number.isFinite(it.lat) && Number.isFinite(it.lng)) return `${it.lat},${it.lng}`;
  return decodeURIComponent(ctx.mapsQ(it.location || it.title || ""));
}
function routeMode(stops) {
  const modes = stops.slice(1).map((s) => s.travel?.mode).filter(Boolean);
  if (modes.length && modes.every((m) => m === "walk")) return "walking";
  if (modes.some((m) => TRANSIT.has(m))) return "transit";
  return "driving";
}
export function routeUrl(stops) {
  if (stops.length < 2) return "";
  let mids = stops.slice(1, -1);
  if (mids.length > 9) mids = Array.from({ length: 9 }, (_, k) => mids[Math.round((k * (mids.length - 1)) / 8)]);
  const e = encodeURIComponent;
  let u = `https://www.google.com/maps/dir/?api=1&origin=${e(pointOf(stops[0]))}&destination=${e(pointOf(stops[stops.length - 1]))}`;
  if (mids.length) u += `&waypoints=${mids.map((s) => e(pointOf(s))).join("%7C")}`;
  return u + `&travelmode=${routeMode(stops)}`;
}
function routeLink(day) {
  const stops = ctx.schedule(day.id).map((s) => s.it);
  if (stops.length < 2) return "";
  return `<a class="btn-s k-route" href="${ctx.esc(routeUrl(stops))}" target="_blank" rel="noopener" title="The whole day as one route in Google Maps">Route</a>`;
}

/* ---------------------------------------------------------------- Today card */
function todayCard() {
  const i = ctx.today();
  if (i < 0) return "";
  const t = trip(), day = t.days[i], date = ctx.dayDate(i);
  const sch = ctx.schedule(day.id);
  const now = nowMin();
  const E = ctx.esc;
  const nextK = sch.findIndex((s) => s.start > now);
  const cur = sch.find((s) => s.start <= now && s.end > now);
  const next = nextK >= 0 ? sch[nextK] : null;
  const then = nextK >= 0 ? sch[nextK + 1] : null;
  const w = t.weather?.days?.[i];
  const wx = w && Number.isFinite(w.max) ? `<span class="small">${wxIcon(w.icon)} ${w.max}°/${w.min}°${w.rainPct >= 40 ? ` · ${w.rainPct}% rain` : ""}</span>` : "";
  const day8 = date ? ymd(date) : "";
  const books = (t.bookings || []).filter((b) => day8 && String(b.start || "").slice(0, 10) === day8);
  let leg = 0;
  if (next) leg = nextK > 0 || next.it.travel?.fromPrevDay ? Number(next.it.travel?.minutes) || 0 : 0;
  const m = next && ctx.MODES[next.it.travel?.mode];
  return `<section class="today-card" id="todayCard">
    <div class="tc-head"><b>Today · Day ${i + 1}</b><span class="muted small">${E(ctx.fmtDay(date))}</span>${wx}</div>
    ${cur ? `<div class="tc-line">Now: <b>${E(cur.it.title)}</b> <span class="muted">until ${ctx.fromMin(cur.end)}</span></div>` : ""}
    ${next
      ? `<div class="tc-next"><div><div class="tc-t">${ctx.fromMin(next.start)} · ${E(next.it.title)}</div>
          ${leg ? `<div class="tc-line">Leave by <b>${ctx.fromMin(next.start - leg)}</b> <span class="muted">· ${m ? m.icon + " " : ""}${ctx.dur(leg)}</span></div>` : ""}</div>
          <a class="btn-s dir-link" href="${ctx.directionsUrl(next.it)}" target="_blank" rel="noopener">Directions</a></div>`
      : `<div class="tc-line">${sch.length ? "That's everything planned for today." : "Nothing is planned for today yet."}</div>`}
    ${then ? `<div class="tc-line muted">Then: ${ctx.fromMin(then.start)} · ${E(then.it.title)}</div>` : ""}
    ${books.map((b) => `<div class="tc-line"><svg class=i aria-hidden=true><use href=icons.svg#ticket /></svg> ${E(b.title)}${b.start.length > 10 ? ` · ${E(b.start.slice(11, 16))}` : ""}${b.ref ? ` · <b>${E(b.ref)}</b>` : ""}</div>`).join("")}
  </section>`;
}

/* ----------------------------------------------------------------- Kit tab */
function viewKit() {
  return `<div class="kit">
    ${ctx.renderSlot("kitTop")}
    ${ctx.renderSlot("kit")}
    ${checklistSection("pack", "Packing", "Nothing to pack yet. Add the things you need.", "Add something to pack")}
    ${checklistSection("todo", "To-dos", "No to-dos yet. Visas, tickets and things to book before you go can live here.", "Add a to-do")}
  </div>`;
}
const list = (group) => (trip().checklist || []).filter((x) => x.group === group);
function checklistSection(group, title, empty, ph) {
  const E = ctx.esc, items = list(group), done = items.filter((x) => x.done).length;
  const me = S.me.email;
  return `<section class="d-sec k-sec" id="kit-${group}">
    <div class="d-head"><h3>${group === "pack" ? "<svg class=i aria-hidden=true><use href=icons.svg#backpack /></svg>" : "<svg class=i aria-hidden=true><use href=icons.svg#check-circle /></svg>"} ${title}</h3>${items.length ? `<span class="muted small">${done} of ${items.length} done</span>` : ""}</div>
    ${items.length ? `<ul class="k-list">${items.map((x) => `<li class="k-row ${x.done ? "done" : ""}" data-kid="${x.id}">
      <label><input type="checkbox" data-action="kTick" data-id="${x.id}" ${x.done ? "checked" : ""}><span class="k-t">${E(x.text)}</span></label>
      <span class="muted small k-meta">${[x.who ? "for " + E(ctx.who(x.who)) : "", x.done && x.doneBy ? "ticked by " + E(ctx.who(x.doneBy)) : ""].filter(Boolean).join(" · ")}</span>
      ${!x.by || x.by === me || x.auto ? `<button class="k-x" data-action="kDel" data-id="${x.id}" title="Delete" aria-label="Delete ${E(x.text)}"><svg class=i aria-hidden=true><use href=icons.svg#x /></svg></button>` : ""}
    </li>`).join("")}</ul>` : `<p class="empty small">${empty}</p>`}
    <div class="row k-add"><input id="kAdd-${group}" data-kd="1" placeholder="${ph}" autocomplete="off">
      ${group === "todo" ? `<select id="kWho" data-kd="1" aria-label="Who"><option value="">Anyone</option>${members().map((m) => `<option value="${E(m)}">${E(ctx.who(m))}</option>`).join("")}</select>` : ""}
      <button class="btn-s" data-action="kAdd" data-id="${group}">Add</button></div>
  </section>`;
}
async function mutateList(fn) {
  await S.store.txTrip(S.tripId, (cur) => ({ checklist: fn([...(cur.checklist || [])]), ...ctx.stampMe() }));
}
async function addItem(btn, group) {
  group = group || btn.dataset.id;
  const el = document.getElementById("kAdd-" + group);
  const text = (el?.value || "").trim();
  if (!text) return el?.focus();
  const who = group === "todo" ? document.getElementById("kWho")?.value || "" : "";
  const item = { id: ctx.uid(), text, group, who, done: false, doneBy: "", at: Date.now(), auto: false, by: S.me.email };
  clearDrafts("kAdd-" + group, "kWho");
  await mutateList((l) => [...l, item]);
  ctx.log(`added “${text}” to ${group === "pack" ? "Packing" : "To-dos"}`);
}
async function tickItem(btn, id) {
  await mutateList((l) => l.map((x) => (x.id !== id ? x : x.done ? { ...x, done: false, doneBy: "", at: Date.now() } : { ...x, done: true, doneBy: S.me.email, at: Date.now() })));
}
async function delItem(btn, id) {
  const it = (trip().checklist || []).find((x) => x.id === id);
  await mutateList((l) => l.filter((x) => x.id !== id));
  if (it) ctx.log(`removed “${it.text}” from ${it.group === "pack" ? "Packing" : "To-dos"}`);
}

/* ------------------------------------------------------------ Spending log */
const HOURS12 = 12 * 3600e3;
async function getJson(url) {
  const ac = new AbortController();
  const h = setTimeout(() => ac.abort(), 7000);
  try {
    const r = await fetch(url, { signal: ac.signal });
    if (!r.ok) throw new Error("rate " + r.status);
    return await r.json();
  } finally { clearTimeout(h); }
}
async function fetchRate(from, to) {
  const tries = [
    async () => (await getJson(`https://api.frankfurter.app/latest?from=${from}&to=${to}`))?.rates?.[to],
    async () => (await getJson(`https://open.er-api.com/v6/latest/${from}`))?.rates?.[to],
  ];
  for (const t of tries) {
    try { const v = Number(await t()); if (v > 0) return v; } catch {}
  }
  return 0;
}
// 1 unit of `from` in trip currency. Cached on the trip for 12 h; a stale rate beats none when offline.
export async function rateFor(from) {
  const base = trip().currency || "INR";
  if (from === base) return 1;
  const r = trip().rates;
  const fresh = r && r.base === base && Date.now() - (r.at || 0) < HOURS12;
  if (fresh && r.map?.[from]) return r.map[from];
  const v = await fetchRate(from, base);
  if (v) {
    await S.store.txTrip(S.tripId, (cur) => {
      const c = cur.rates, keep = c && c.base === base && Date.now() - (c.at || 0) < HOURS12;
      return { rates: { base, at: keep ? c.at : Date.now(), map: { ...(keep ? c.map : {}), [from]: v } } };
    });
    return v;
  }
  return (r && r.base === base && r.map?.[from]) || 0;
}
let fixing = false, fixedAt = 0;
async function fixPending(force) {
  const t = trip();
  if (fixing || !t || !S.tripId || (!force && Date.now() - fixedAt < 30000)) return;
  const pend = (t.spends || []).filter((s) => s.inTrip == null);
  if (!pend.length || navigator.onLine === false) return;
  fixing = true; fixedAt = Date.now();
  try {
    const rates = {};
    for (const cur of new Set(pend.map((s) => s.currency))) rates[cur] = await rateFor(cur);
    if (Object.values(rates).some(Boolean))
      await S.store.txTrip(S.tripId, (cur) => ({ spends: (cur.spends || []).map((s) => (s.inTrip == null && rates[s.currency] ? { ...s, inTrip: Math.round(s.amount * rates[s.currency] * 100) / 100 } : s)) }));
  } finally { fixing = false; }
}
const MAX_AMOUNT = 1e9;
let addingSpend = false;
async function addSpend() {
  if (addingSpend) return;
  const t = trip(), val = (id) => document.getElementById(id)?.value || "";
  const amount = Number(val("kSpAmt"));
  if (!(amount > 0)) { document.getElementById("kSpAmt")?.focus(); return ctx.toast("Enter the amount first."); }
  if (amount < 0.01) { document.getElementById("kSpAmt")?.focus(); return ctx.toast("That amount is too small. Use 0.01 or more."); }
  if (!(amount <= MAX_AMOUNT)) { document.getElementById("kSpAmt")?.focus(); return ctx.toast("That amount is too big. Check the number."); }
  const currency = val("kSpCur") || t.currency || "INR";
  const category = "other";
  const typed = val("kSpLabel"), label = typed.trim() || "Expense";
  const date = val("kSpDate") || ymd(new Date());
  const paidBy = S.me.email;
  // Everything is read and the fields are cleared before any waiting, so a second tap has nothing left to save.
  addingSpend = true;
  lastCur = currency;
  clearDrafts("kSpAmt", "kSpLabel");
  try {
    const rate = await rateFor(currency);
    const spend = { id: ctx.uid(), label, amount, currency, inTrip: rate ? Math.round(amount * rate * 100) / 100 : null, category, paidBy, date, by: S.me.email, at: Date.now() };
    await S.store.txTrip(S.tripId, (cur) => ({ spends: [...(cur.spends || []), spend], ...ctx.stampMe() }));
    ctx.log(`logged an expense: ${label}, ${ctx.money(amount, currency)}`);
    if (!rate) ctx.toast("Saved. The exchange rate will be added when you're back online.", 5000);
  } catch (e) {
    console.warn(e);
    drafts.kSpAmt = String(amount); drafts.kSpLabel = typed; // give the text back so nothing is lost
    restoreDrafts();
    ctx.toast("Couldn't save that expense. Check your connection and try again.");
  } finally { addingSpend = false; }
}
async function delSpend(btn, id) {
  const s = (trip().spends || []).find((x) => x.id === id);
  await S.store.txTrip(S.tripId, (cur) => ({ spends: (cur.spends || []).filter((x) => x.id !== id), ...ctx.stampMe() }));
  if (s) ctx.log(`removed the expense “${s.label}”`);
}
function spendSection() {
  const t = trip(), E = ctx.esc, cur = t.currency || "INR";
  const spends = [...(t.spends || [])].sort((a, b) => (a.date || "").localeCompare(b.date || "") || a.at - b.at);
  const spent = spends.reduce((s, x) => s + (x.inTrip || 0), 0);
  const pending = spends.filter((x) => x.inTrip == null).length;
  const planned = ctx.costs().total, budget = Number(t.budget) || 0;
  const dayOf = (d) => { const k = t.days.findIndex((_, i) => ctx.dayDate(i) && ymd(ctx.dayDate(i)) === d); return k >= 0 ? `Day ${k + 1} · ${ctx.fmtDay(ctx.dayDate(k))}` : d ? ctx.fmtDay(new Date(d + "T00:00:00")) : "No date"; };
  let last = null;
  const rows = spends.map((s) => {
    const head = s.date !== last ? `<div class="k-day-h">${E(dayOf(s.date))}</div>` : "";
    last = s.date;
    return `${head}<div class="k-row"><span class="k-t">${E(s.label)}</span>
      <span class="k-amt">${ctx.money(s.amount, s.currency)}${s.currency !== cur ? `<div class="muted small">${s.inTrip == null ? "rate pending" : "≈ " + ctx.money(s.inTrip, cur)}</div>` : ""}</span>
      <button class="k-x" data-action="kSpendDel" data-id="${s.id}" title="Delete" aria-label="Delete ${E(s.label)}"><svg class=i aria-hidden=true><use href=icons.svg#x /></svg></button></div>`;
  }).join("");
  const today = ctx.today(), defDate = ymd(today >= 0 ? ctx.dayDate(today) : new Date());
  const form = ui.spendForm ? `<div class="k-spend-form">
      <input id="kSpAmt" data-kd="1" type="number" inputmode="decimal" min="0" max="1000000000" step="any" placeholder="Amount">
      <select id="kSpCur" data-kd="1" aria-label="Currency">${[...new Set([lastCur || cur, cur, ...ctx.CURRENCIES])].map((c) => `<option ${c === (drafts.kSpCur || lastCur || cur) ? "selected" : ""}>${c}</option>`).join("")}</select>
      <input id="kSpDate" class="wide" data-kd="1" type="date" value="${E(drafts.kSpDate || defDate)}" aria-label="Date">
      <input id="kSpLabel" data-kd="1" class="wide" placeholder="What was it? (optional)">
      <button class="primary wide" data-action="kSpendAdd">Add expense</button></div>` : "";
  return `<section class="d-sec k-sec" id="kit-spend">
    <div class="d-head"><h3><svg class=i aria-hidden=true><use href=icons.svg#card /></svg> Expenses</h3><button class="btn-s" data-action="kSpendForm">${ui.spendForm ? "Close" : "+ Add an expense"}</button></div>
    ${spends.length ? `<div class="k-sum"><span><span class="muted small">Spent</span><br><b>${ctx.money(spent, cur)}</b></span><span><span class="muted small">Planned</span><br><b>${ctx.money(planned, cur)}</b></span>${budget ? `<span><span class="muted small">${spent > budget ? "Over budget by" : "Left of budget"}</span><br><b class="${spent > budget ? "bad" : "good"}">${ctx.money(Math.abs(budget - spent), cur)}</b></span>` : ""}</div>${pending ? `<p class="muted small">${pending} expense${pending > 1 ? "s" : ""} waiting for an exchange rate, not in the total yet.</p>` : ""}` : `<p class="empty small">Nothing logged yet. Add what you pay as you go, with an amount and a day.</p>`}
    ${form}${rows}
  </section>`;
}

/* ----------------------------------------------------------------- Exports */
function exportButtons() {
  return `<button data-action="kKml"><svg class=i aria-hidden=true><use href=icons.svg#map /></svg> Google My Maps file</button>
    <span class="muted small k-how">My Maps: create a new map at mymaps.google.com, choose Import and pick the .kml file.</span>`;
}
const xml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);
export function buildKml() {
  const t = trip();
  let missing = 0;
  const has = (it) => Number.isFinite(it.lat) && Number.isFinite(it.lng);
  const mark = (it, name, extra = "") => {
    if (!has(it)) { missing++; return ""; }
    const desc = [ctx.CATEGORIES[it.category]?.label, extra, it.location, it.notes, ctx.safeUrl(it.url)].filter(Boolean).join("\n");
    return `<Placemark><name>${xml(name)}</name><description>${xml(desc)}</description><Point><coordinates>${it.lng},${it.lat},0</coordinates></Point></Placemark>`;
  };
  const folders = t.days.map((d, i) => {
    const sch = ctx.schedule(d.id);
    const date = ctx.dayDate(i);
    const pts = sch.map((s, k) => mark(s.it, `${k + 1}. ${s.it.title}`, `Day ${i + 1}, ${ctx.fromMin(s.start)}`)).join("");
    const co = sch.filter((s) => has(s.it)).map((s) => `${s.it.lng},${s.it.lat},0`);
    const line = co.length > 1 ? `<Placemark><name>${xml(`Day ${i + 1} route`)}</name><LineString><tessellate>1</tessellate><coordinates>${co.join(" ")}</coordinates></LineString></Placemark>` : "";
    return `<Folder><name>${xml(`Day ${i + 1}${date ? " · " + ctx.fmtDay(date) : ""}${d.title ? " · " + d.title : ""}`)}</name>${pts}${line}</Folder>`;
  });
  const idea = ctx.ideas().map((it) => mark(it, it.title)).join("");
  if (idea) folders.push(`<Folder><name>Ideas</name>${idea}</Folder>`);
  if (missing) ctx.toast(`${missing} place${missing > 1 ? "s" : ""} without a location ${missing > 1 ? "were" : "was"} left out of the map file.`, 5000);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(t.name || "Trip")}</name>${folders.join("")}</Document></kml>\n`;
}
