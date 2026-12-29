// kit: Packing screen, the shared checklist code (To-dos show on To book and to do), Exports (day route link, .kml), Packing + To-dos. Expenses moved to budget.js; delSpend and the rate fixer stay for older Kit expenses.
// "kitTop" is the quiet offline bar above the Packing and To book screens.
import { hints as packHints } from "./packing-hints.js";
let ctx, S;
const drafts = {}; // typed-but-unsent input values, kept across re-renders

const CSS = `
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
.k-hints { margin-bottom: 12px; }
.k-hints ul { list-style: none; margin: 0; padding: 0; }
.k-hint { display: flex; align-items: center; gap: 10px; padding: 8px 2px; border-bottom: 1px solid var(--line); }
.k-hint span { flex: 1; min-width: 0; display: grid; gap: 1px; }
.k-hint small { color: var(--muted); font-size: 12px; }
.k-hint .btn-s { flex: none; min-height: 40px; }
`;

export function init(c) {
  ctx = c;
  S = c.S;
  document.head.append(Object.assign(document.createElement("style"), { id: "css-kit", textContent: CSS }));

  ctx.tab({ id: "packing", icon: "<svg class=i aria-hidden=true><use href=icons.svg#backpack /></svg>", label: "Packing", order: 51, view: viewPacking, more: true });
  ctx.checklistSection = checklistSection; // the To-dos list lives on the To book and to do screen
  ctx.slot("itinActions", exportButtons);

  ctx.action("kAdd", addItem);
  ctx.action("kHint", addHint);
  ctx.action("kTick", tickItem);
  ctx.action("kDel", delItem);
  ctx.action("kKml", () => download(slug() + ".kml", "application/vnd.google-earth.kml+xml", buildKml()));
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

/* ------------------------------------------------------- Packing screen */
function viewPacking() {
  const items = list("pack"), done = items.filter((x) => x.done).length, pct = items.length ? Math.round((done / items.length) * 100) : 0;
  return `<div class="kit packing">
    ${ctx.renderSlot("kitTop")}
    ${items.length ? `<div class="k-sum"><span><span class="muted small">Packed</span><br><b>${done} of ${items.length}</b></span>${done === items.length ? `<span class="good"><b>All packed</b></span>` : ""}</div>
    <div class="bd-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>` : ""}
    ${hintsHtml()}
    ${checklistSection("pack", "Packing", `Nothing to pack yet. Add the things you need${S.aiUser ? ", or ask Gemini or Claude to suggest a list for the weather" : ""}.`, "Add something to pack")}
  </div>`;
}
// Hints (packing-hints.js): from the forecast and each day's country. One tap adds one to the list.
function tripCountries() {
  const n = trip().days?.length || 0, out = [];
  for (let i = 0; i < n; i++) { const cc = ctx.local?.dayZone?.(i)?.cc; if (cc) out.push(cc); }
  return out;
}
const hintList = () => packHints(trip(), tripCountries());
function hintsHtml() {
  const E = ctx.esc, hs = hintList();
  if (!hs.length) return "";
  return `<section class="d-sec k-hints" id="pack-hints" aria-label="Packing hints">
    <div class="d-head"><h3><svg class=i aria-hidden=true><use href=icons.svg#sparkle /></svg> Worth packing</h3><span class="muted small">${trip().weather?.kind === "forecast" ? "from the forecast" : "from the usual weather"} and where you go</span></div>
    <ul>${hs.map((h) => `<li class="k-hint"><span><b>${E(h.text)}</b><small>${E(h.why)}</small></span><button class="btn-s" data-action="kHint" data-id="${E(h.id)}" aria-label="Add ${E(h.text)} to Packing">+ Add</button></li>`).join("")}</ul>
  </section>`;
}
async function addHint(btn, id) {
  const h = hintList().find((x) => x.id === id);
  if (!h) return;
  const item = { id: ctx.uid(), text: h.text, group: "pack", who: "", done: false, doneBy: "", at: Date.now(), auto: false, by: S.me.email };
  await mutateList((l) => (l.some((x) => x.group === "pack" && x.text.trim().toLowerCase() === h.text.toLowerCase()) ? l : [...l, item]));
  ctx.log(`added “${h.text}” to Packing`);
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
async function delSpend(btn, id) {
  const s = (trip().spends || []).find((x) => x.id === id);
  await S.store.txTrip(S.tripId, (cur) => ({ spends: (cur.spends || []).filter((x) => x.id !== id), ...ctx.stampMe() }));
  if (s) {
    ctx.log(`removed the expense “${s.label}”`);
    const copy = JSON.parse(JSON.stringify(s));
    ctx.undoBar?.(`Expense “${s.label}” deleted`, async () => {
      await S.store.txTrip(S.tripId, (cur) => ((cur.spends || []).some((x) => x.id === copy.id) ? null : { spends: [...(cur.spends || []), copy], ...ctx.stampMe() }));
      ctx.log(`undid: removed the expense “${s.label}”`);
    });
  }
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
