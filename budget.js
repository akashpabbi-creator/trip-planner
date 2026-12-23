// Budget (strip-back Job 7): every expense is entered in the currency paid and shown with INR beside it, converted at THAT
// day's rate; every total is in INR (the home currency). Points bookings count only the money paid and show what they saved.
// Entry (trip.extras, the list Budget always read; cost stays the INR value so older code keeps working):
//   { id, label, cost, dayId?, date: "YYYY-MM-DD"|"before", wholeDay?, amount, currency, rate, rateDate, rateFinal, detail?,
//     bookingId?, paidWith: "money"|"points", pointsUsed?, programme?, cashPaid?, valueINR?, valueSource?, valueCheckedOn?,
//     by, byName, at }
// Older entries ({ id, label, cost, by }) and the older Kit "spends" still show; nothing is deleted.
import { rateFor } from "./kit.js";

const HOME = "INR";

// Expenses are kept in INR, the trip's budget and planned costs in the trip's own currency. This is how much 1 INR is worth in that
// currency, from the rates saved on the trip (kit.js rateFor), or null when no rate is known yet.
const homeRate = (trip) => {
  const cur = String(trip?.currency || HOME).toUpperCase(), r = trip?.rates;
  if (cur === HOME) return 1;
  return r && String(r.base).toUpperCase() === cur && Number(r.map?.[HOME]) > 0 ? Number(r.map[HOME]) : null;
};
// An INR amount in the trip's currency (0 while the rate is unknown, so currencies are never added up as if they were the same).
export const fromHome = (trip, inr) => inr * (homeRate(trip) ?? 0);
const BEFORE = "before";
const p2 = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const MAX = 1e9;
const rateMem = new Map(); // "EUR|2026-12-30" -> { r, asOf }

const CSS = `
.bd-top { padding: 4px 0 12px; }
.bd-big { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
.bd-big b { font-family: var(--head, inherit); font-size: 34px; line-height: 1.1; }
.bd-saved { text-align: right; font-size: 13px; color: var(--muted); }
.bd-saved b { display: block; font-size: 18px; color: var(--accent); }
.bd-bar { height: 8px; border-radius: 99px; background: var(--line); overflow: hidden; margin: 10px 0 4px; }
.bd-bar i { display: block; height: 100%; background: var(--accent); }
.bd-bar.over i { background: var(--bad, #c0392b); }
.bd-grp { border-top: 1px solid var(--line); padding: 10px 0 4px; }
.bd-gh { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; font-weight: 700; color: var(--muted); font-size: 14px; }
.bd-gh small { display: block; font-weight: 500; font-size: 12px; }
.bd-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; width: 100%; text-align: left; background: none; border: 0; padding: 9px 0; color: var(--ink); min-height: 44px; }
.bd-row .bd-t small { display: block; color: var(--muted); font-size: 12px; margin-top: 1px; }
.bd-amt { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.bd-amt b { display: block; }
.bd-amt small { display: block; color: var(--muted); font-size: 12px; }
.bd-warn { color: var(--warn, #b26a00); }
.bd-add { position: sticky; bottom: 76px; margin: 14px 0 0; }
.bd-add button { width: 100%; min-height: 52px; font-size: 16px; }
.bd-days { display: flex; gap: 8px; overflow-x: auto; padding: 2px 0 6px; }
.bd-days label { flex: none; position: relative; }
.bd-days input { position: absolute; opacity: 0; pointer-events: none; }
.bd-days span { display: inline-flex; align-items: center; min-height: 40px; padding: 0 16px; border-radius: 99px; border: 1px solid var(--line); font-weight: 600; background: var(--panel); }
.bd-days input:checked + span { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
.bd-form { min-width: 0; }
.bd-form > * { min-width: 0; }
.bd-amtrow { display: flex; gap: 8px; min-width: 0; }
.bd-amtrow input { flex: 1; min-width: 0; font-size: 22px; }
.bd-amtrow select { flex: 0 0 96px; }
.bd-form label.bd-chk { display: flex; align-items: center; gap: 10px; }
.bd-form label.bd-chk input { width: 20px; height: 20px; }
.bd-more > summary { cursor: pointer; min-height: 44px; display: flex; align-items: center; font-weight: 600; color: var(--muted); }
.bd-more[open] > summary { margin-bottom: 4px; }
.bd-pts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.bd-pts .wide { grid-column: 1 / -1; }
.bd-pts input { width: 100%; min-width: 0; }
`;

export function init(ctx) {
  const { S, esc, toast, uid } = ctx;
  document.head.append(Object.assign(document.createElement("style"), { id: "css-budget", textContent: CSS }));
  const trip = () => S.trip;
  const inr = (n) => ctx.money(Math.round(Number(n) || 0), HOME); // the one money formatter (app.js), Indian grouping for INR
  const days = () => trip()?.days || [];
  const dayIdx = (dayId) => days().findIndex((d) => d.id === dayId);
  const dayYmd = (i) => (ctx.dayDate(i) ? ymd(ctx.dayDate(i)) : "");
  const dayLabel = (i) => {
    const d = days()[i], dt = ctx.dayDate(i);
    return [dt ? ctx.fmtDay(dt) : `Day ${i + 1}`, d?.base || d?.title].filter(Boolean).join(" · ");
  };
  const today = () => ymd(ctx.today() >= 0 && ctx.dayDate(ctx.today()) ? ctx.dayDate(ctx.today()) : new Date());
  let lastCur = "";

  /* ----------------------------------------------------------------- exchange rates */
  async function getJson(url) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 7000);
    try {
      const r = await fetch(url, { signal: ac.signal });
      if (!r.ok) throw new Error("rate " + r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  }
  // 1 unit of `cur` in INR on `date` (a day already past gets that day's rate; today and later get the latest one).
  // Free and keyless: frankfurter.app (ECB rates, history back to 1999), then open.er-api.com for the latest.
  // Returns { r, asOf, final } or null when offline and nothing is known. "final" means it is that day's own rate.
  async function rateOn(cur, date) {
    if (cur === HOME) return { r: 1, asOf: date, final: true };
    const past = /^\d{4}-\d\d-\d\d$/.test(date) && date < today();
    const key = `${cur}|${past ? date : "latest"}`;
    if (rateMem.has(key)) return rateMem.get(key);
    let out = null;
    if (navigator.onLine !== false) {
      try {
        const j = await getJson(`https://api.frankfurter.app/${past ? date : "latest"}?from=${cur}&to=${HOME}`);
        if (j?.rates?.[HOME] > 0) out = { r: j.rates[HOME], asOf: j.date || date, final: date <= today() };
      } catch {}
      if (!out) {
        try {
          const j = await getJson(`https://open.er-api.com/v6/latest/${cur}`);
          if (j?.rates?.[HOME] > 0) out = { r: j.rates[HOME], asOf: today(), final: false };
        } catch {}
      }
    }
    if (out) { rateMem.set(key, out); return out; }
    // Offline: the newest rate this trip already saved for the same currency, marked as not final.
    const old = (trip().extras || []).filter((e) => e.currency === cur && e.rate > 0).sort((a, b) => (b.at || 0) - (a.at || 0))[0];
    return old ? { r: old.rate, asOf: old.rateDate || "", final: false } : null;
  }
  const round2 = (n) => Math.round(n * 100) / 100;

  /* ----------------------------------------------------------------- numbers */
  const extras = () => (trip()?.extras || []).filter((e) => e && typeof e === "object");
  const legacy = () => (trip()?.spends || []).filter((s) => s && typeof s === "object");
  const isPts = (e) => e.paidWith === "points";
  const savedOf = (e) => (isPts(e) && Number(e.valueINR) > 0 ? Math.max(0, Number(e.valueINR) - (Number(e.cashPaid) || 0)) : 0);
  const spentOf = (e) => Number(e.cost) || 0;
  function totals() {
    const ex = extras(), lg = legacy();
    const spent = ex.reduce((s, e) => s + spentOf(e), 0) + lg.reduce((s, x) => s + (Number(x.inTrip) || 0), 0);
    const saved = ex.reduce((s, e) => s + savedOf(e), 0);
    return { spent, saved, pending: lg.filter((x) => x.inTrip == null).length + ex.filter((e) => e.currency && e.currency !== HOME && !(e.rate > 0)).length };
  }
  // Groups: "Before you go", then each day in order (legacy Kit spends by their date), then anything undated.
  function groups() {
    const out = [{ id: BEFORE, title: "Before you go", rows: [] }];
    days().forEach((d, i) => out.push({ id: d.id, i, title: dayLabel(i), date: dayYmd(i), rows: [] }));
    const other = { id: "other", title: "Other dates", rows: [] };
    const find = (e) => {
      if (e.date === BEFORE) return out[0];
      if (e.dayId) { const g = out.find((x) => x.id === e.dayId); if (g) return g; }
      if (e.date) { const g = out.find((x) => x.date === e.date); if (g) return g; }
      return e.dayId || e.date ? other : out[0]; // old entries without a day were costs to settle before the trip
    };
    for (const e of extras()) find(e).rows.push({ kind: "x", e, at: e.at || 0 });
    for (const s of legacy()) (out.find((x) => x.date && x.date === s.date) || other).rows.push({ kind: "l", s, at: s.at || 0 });
    for (const g of out) g.rows.sort((a, b) => a.at - b.at);
    if (other.rows.length) out.push(other);
    return out.filter((g) => g.id === BEFORE || g.rows.length);
  }
  const groupTotal = (g) => g.rows.reduce((s, r) => s + (r.kind === "x" ? spentOf(r.e) : Number(r.s.inTrip) || 0), 0);
  function groupRate(g) {
    const foreign = g.rows.filter((r) => r.kind === "x" && r.e.currency && r.e.currency !== HOME && r.e.rate > 0);
    if (!foreign.length) return "";
    const cur = new Set(foreign.map((r) => r.e.currency));
    return [...cur].map((c) => { const e = foreign.find((r) => r.e.currency === c).e; return `1 ${c} = ₹${+Number(e.rate).toFixed(e.rate >= 100 ? 1 : 3)}${e.rateFinal === false ? " (estimate)" : ""}`; }).join(" · ");
  }

  /* ----------------------------------------------------------------- the screen */
  function rowHtml(r) {
    if (r.kind === "l") {
      const s = r.s, cur = trip().currency || HOME;
      return `<div class="bd-row" style="cursor:default"><span class="bd-t">${esc(s.label)}</span><span class="bd-amt">${s.inTrip == null ? `<small>rate pending</small>` : `<b>${ctx.money(s.inTrip, cur)}</b>`}${s.currency !== cur ? `<small>${ctx.money(s.amount, s.currency)}</small>` : ""}</span><button class="k-x" data-action="kSpendDel" data-id="${esc(s.id)}" title="Delete" aria-label="Delete ${esc(s.label)}"><svg class=i aria-hidden=true><use href=icons.svg#x /></svg></button></div>`;
    }
    const e = r.e;
    const foreign = e.currency && e.currency !== HOME;
    let sub = "";
    if (isPts(e)) {
      const v = Number(e.valueINR) > 0;
      sub = `${Number(e.pointsUsed).toLocaleString()} ${esc(e.programme || "points")}${v ? `, worth ${inr(e.valueINR)}` : ""}`;
    } else if (e.wholeDay) sub = "A day total, no detail";
    else if (e.detail) sub = esc(e.detail);
    else if (e.byName && e.by && e.by !== S.me?.email && /gemini|claude/i.test(e.byName)) sub = `Added by ${esc(e.byName)}`;
    const right = isPts(e)
      ? `<b>${inr(spentOf(e))}</b>${savedOf(e) ? `<small>saved ${inr(savedOf(e))}</small>` : `<small class="bd-warn">Value not checked</small>`}`
      : `<b>${e.cost == null || (foreign && !(e.rate > 0)) ? "rate pending" : inr(spentOf(e))}</b>${foreign ? `<small>${esc(ctx.money(e.amount, e.currency))}${e.rate > 0 && e.rateFinal === false ? " · estimate" : ""}</small>` : ""}`;
    return `<button class="bd-row" data-action="bdEdit" data-id="${esc(e.id)}"><span class="bd-t">${esc(e.label || "Expense")}${sub ? `<small>${sub}</small>` : ""}</span><span class="bd-amt">${right}</span></button>`;
  }
  // The budget in INR: { inr, own } where own is it as typed, for a trip kept in another currency; inr is null until a rate is known.
  const tripCur = () => (trip().currency || HOME).toUpperCase();
  function budgetHome() {
    const b = Number(trip().budget) || 0, r = homeRate(trip());
    return { inr: r ? b / r : null, own: b && tripCur() !== HOME ? ctx.money(b, tripCur()) : "" };
  }
  const budgetText = () => { const b = budgetHome(); return b.inr == null ? b.own : inr(b.inr); };
  let rateAt = 0;
  function ensureHomeRate() {
    if (!trip() || tripCur() === HOME || homeRate(trip()) || navigator.onLine === false || Date.now() - rateAt < 30000) return;
    rateAt = Date.now();
    rateFor(HOME).catch((e) => console.warn("home rate", e?.message));
  }
  function view() {
    const t = trip(), tot = totals(), c = ctx.costs();
    ensureHomeRate();
    const { inr: budgetInr, own } = budgetHome();
    const budget = Math.round(budgetInr || 0), noRate = budgetInr == null && !!own;
    const pct = budget ? Math.min(100, Math.round((tot.spent / budget) * 100)) : 0;
    const planned = Math.max(0, c.total - c.extras);
    const hasAny = extras().length || legacy().length;
    const groupsHtml = groups().map((g) => {
      const rate = groupRate(g);
      return `<section class="bd-grp" data-group="${esc(g.id)}"><div class="bd-gh"><span>${esc(g.title)}${rate ? `<small>${esc(rate)}</small>` : ""}</span><span>${inr(groupTotal(g))}</span></div>
        ${g.rows.map(rowHtml).join("") || `<p class="muted small">Nothing yet.</p>`}</section>`;
    }).join("");
    return `<div class="budget">
      <div class="bd-top">
        <div class="bd-big"><b>${inr(tot.spent)}</b>${tot.saved ? `<span class="bd-saved">saved with points<b>${inr(tot.saved)}</b></span>` : ""}</div>
        <div class="muted small">${budget ? `spent of ${inr(budget)} · ${tot.spent > budget ? `<span class="bad">${inr(tot.spent - budget)} over</span>` : `${inr(budget - tot.spent)} left`}` : noRate ? `spent · budget ${own}, compared once there is an exchange rate` : `spent · <button class="link" data-action="editTrip">set a budget</button>`}${budget && own ? ` · budget set as ${own}` : ""}</div>
        ${budget ? `<div class="bd-bar ${tot.spent > budget ? "over" : ""}" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>` : ""}
        ${tot.pending ? `<p class="muted small">${tot.pending} expense${tot.pending > 1 ? "s" : ""} waiting for an exchange rate. It is added when you are back online.</p>` : ""}
        ${planned ? `<p class="muted small">Planned in the itinerary: ${ctx.money(planned)}${t.members.length > 1 ? ` · ${ctx.money(planned / t.members.length)} each` : ""}</p>` : ""}
      </div>
      ${hasAny ? "" : `<p class="empty small">Nothing logged yet. Add what you pay, in the money you paid it in.${S.aiUser ? " Gemini or Claude can add your booking emails for you." : ""}</p>`}
      ${groupsHtml}
      ${c.extraRows.length ? `<section class="bd-grp"><div class="bd-gh"><span>Bookings <small>costs on your bookings, not logged as expenses</small></span></div>${c.extraRows.map((r) => `<div class="bd-row" style="cursor:default"><span class="bd-t">${esc(r.label)}</span><span class="bd-amt"><b>${ctx.money(Number(r.amount))}</b></span></div>`).join("")}</section>` : ""}
      ${ctx.renderSlot("budget")}
      <div class="bd-add"><button class="primary" data-action="bdAdd">+ Add an expense</button></div>
    </div>`;
  }

  /* ----------------------------------------------------------------- add / edit */
  function formHtml(e, pre) {
    const cur = e?.currency || pre.currency;
    const curs = [...new Set([cur, pre.currency, lastCur, HOME, ...ctx.CURRENCIES].filter(Boolean))];
    const sel = e ? (e.date === BEFORE ? BEFORE : e.dayId || BEFORE) : pre.dayId || BEFORE;
    const pts = e ? isPts(e) : false;
    return `<h3>${e ? "Edit expense" : "Add an expense"}</h3>
      <div class="bd-form">
      <label>Amount<div class="bd-amtrow"><input name="amount" type="number" inputmode="decimal" min="0" step="any" max="${MAX}" value="${esc(e ? (pts ? "" : e.amount ?? e.cost ?? "") : "")}" placeholder="0" autocomplete="off"><select name="currency" aria-label="Currency">${curs.map((c) => `<option ${c === cur ? "selected" : ""}>${c}</option>`).join("")}</select></div></label>
      <label>What for (optional)<input name="label" maxlength="120" value="${esc(e?.label && e.label !== "Whole day" ? e.label : pre.label || "")}" placeholder="e.g. Dinner in Trastevere" autocomplete="off"></label>
      <div>Which day<div class="bd-days"><label><input type="radio" name="day" value="${BEFORE}" ${sel === BEFORE ? "checked" : ""}><span>Before trip</span></label>${days().map((d, i) => `<label><input type="radio" name="day" value="${esc(d.id)}" ${sel === d.id ? "checked" : ""}><span>${esc(ctx.dayDate(i) ? ctx.dayDate(i).toLocaleDateString(undefined, { weekday: "short", day: "numeric" }) : "Day " + (i + 1))}</span></label>`).join("")}</div></div>
      <details class="bd-more" ${pts || e?.wholeDay ? "open" : ""}><summary>More: whole-day total, paid with points</summary>
      <label class="bd-chk"><input type="checkbox" name="whole" ${e?.wholeDay ? "checked" : ""}> This is the total for the whole day</label>
      <label class="bd-chk"><input type="checkbox" name="points" ${pts ? "checked" : ""} data-bdpts> Paid with points</label>
      <div class="bd-pts" data-bdptsbox ${pts ? "" : "hidden"}>
        <label>Points used<input name="pointsUsed" type="number" inputmode="numeric" min="0" max="${MAX}" value="${esc(e?.pointsUsed ?? "")}"></label>
        <label>Programme<input name="programme" maxlength="60" value="${esc(e?.programme || "")}" placeholder="e.g. Air India points"></label>
        <label>Money paid on top (${HOME}, taxes)<input name="cashPaid" type="number" inputmode="decimal" min="0" max="${MAX}" value="${esc(e?.cashPaid ?? "")}"></label>
        <label>What it would have cost (${HOME})<input name="valueINR" type="number" inputmode="decimal" min="0" max="${MAX}" value="${esc(e?.valueINR ?? "")}"></label>
        <label class="wide">Where that price comes from<input name="valueSource" maxlength="120" value="${esc(e?.valueSource || "")}" placeholder="e.g. Google Flights, 14 Dec"></label>
        <p class="muted small wide">Leave the price empty if you have not checked it: it shows as “Value not checked”.</p>
      </div>
      </details>
      ${e ? `<div><button type="submit" value="del" class="link bad">Delete this expense</button></div>` : `<p class="muted small">Saved in ${HOME} at that day's exchange rate.</p>`}
      </div>`;
  }
  function openForm(e, pre = {}) {
    pre = { currency: lastCur || trip().currency || HOME, ...pre };
    ctx.openModal(formHtml(e, pre), (f, sub) => save(e, f, sub?.value));
    const box = ctx.$form.querySelector("[data-bdptsbox]");
    const chk = ctx.$form.querySelector("[data-bdpts]");
    chk.onchange = () => { box.hidden = !chk.checked; };
  }
  let saving = false;
  async function save(old, f, submitter) {
    if (saving) return false;
    if (submitter === "del" && old) {
      await S.store.txTrip(S.tripId, (cur) => ({ extras: (cur.extras || []).filter((x) => x.id !== old.id), ...ctx.stampMe() }));
      ctx.log(`removed the expense “${old.label}”`);
      return true;
    }
    const pts = !!f.points;
    const amount = Number(f.amount);
    if (!pts && !(amount > 0)) { toast("Enter the amount first."); return false; }
    if (!pts && amount < 0.01) { toast("That amount is too small. Use 0.01 or more."); return false; }
    if (!pts && amount > MAX) { toast("That amount is too big. Check the number."); return false; }
    const used = Number(f.pointsUsed);
    if (pts && !(used > 0)) { toast("Enter how many points were used."); return false; }
    saving = true;
    try {
      const dayId = f.day && f.day !== BEFORE ? f.day : "";
      const di = dayId ? dayIdx(dayId) : -1;
      const date = di >= 0 ? dayYmd(di) || "" : BEFORE;
      const wholeDay = !!f.whole && !!dayId;
      const label = (f.label || "").trim() || (wholeDay ? "Whole day" : pts ? "Booking paid with points" : "Expense");
      const base = { id: old?.id || uid(), label, dayId: dayId || null, date, wholeDay: wholeDay || undefined, by: old?.by || S.me.email, byName: old?.byName || S.me.name, at: old?.at || Date.now() };
      let entry;
      if (pts) {
        const cash = Math.max(0, Number(f.cashPaid) || 0), val = Number(f.valueINR) > 0 ? Number(f.valueINR) : null;
        entry = { ...base, cost: round2(cash), amount: round2(cash), currency: HOME, rate: 1, rateDate: date === BEFORE ? today() : date, rateFinal: true,
          paidWith: "points", pointsUsed: used, programme: (f.programme || "").trim(), cashPaid: round2(cash),
          valueINR: val, valueSource: val ? (f.valueSource || "").trim() : "", valueCheckedOn: val ? (old?.valueINR === val && old.valueCheckedOn ? old.valueCheckedOn : today()) : "" };
      } else {
        const currency = f.currency || HOME;
        lastCur = currency;
        const want = date === BEFORE || !date ? today() : date;
        const r = currency === old?.currency && amount === old?.amount && want === old?.rateDate && old?.rate > 0 && old.rateFinal ? { r: old.rate, asOf: old.rateDate, final: true } : await rateOn(currency, want);
        entry = { ...base, cost: r ? round2(amount * r.r) : null, amount, currency, rate: r ? r.r : null, rateDate: r ? r.asOf : "", rateFinal: r ? r.final : false, paidWith: "money" };
      }
      for (const k of Object.keys(entry)) if (entry[k] === undefined) delete entry[k];
      await S.store.txTrip(S.tripId, (cur) => {
        const list = cur.extras || [];
        return { extras: old && list.some((x) => x.id === old.id) ? list.map((x) => (x.id === old.id ? entry : x)) : [...list, entry], ...ctx.stampMe() };
      });
      ctx.log(`${old ? "changed" : "logged"} an expense: ${label}, ${pts ? `${used.toLocaleString()} points` : ctx.money(amount, entry.currency)}`);
      if (entry.cost == null) toast("Saved. The exchange rate is added when you are back online.", 5000);
      return true;
    } finally { saving = false; }
  }

  /* ----------------------------------------------------------------- keep rates honest */
  let fixing = false, fixedAt = 0;
  async function fixRates(force) {
    const t = trip();
    if (fixing || !t || !S.tripId || navigator.onLine === false || (!force && Date.now() - fixedAt < 30000)) return;
    const need = extras().filter((e) => e.paidWith !== "points" && e.currency && e.currency !== HOME && e.amount > 0 && (!(e.rate > 0) || (e.rateFinal === false && e.date && e.date !== BEFORE && e.date < today())));
    if (!need.length) return;
    fixing = true; fixedAt = Date.now();
    try {
      const fixed = {};
      for (const e of need) {
        const r = await rateOn(e.currency, e.date && e.date !== BEFORE ? e.date : today());
        if (r && (r.final || !(e.rate > 0))) fixed[e.id] = { rate: r.r, rateDate: r.asOf, rateFinal: r.final, cost: round2(e.amount * r.r) };
      }
      if (Object.keys(fixed).length) await S.store.txTrip(S.tripId, (cur) => ({ extras: (cur.extras || []).map((x) => (fixed[x.id] ? { ...x, ...fixed[x.id] } : x)) }));
    } finally { fixing = false; }
  }
  ctx.on("trip", () => fixRates().catch((e) => console.warn("rates", e?.message)));
  window.addEventListener("online", () => fixRates(true).catch(() => {}));

  /* ----------------------------------------------------------------- wiring */
  ctx.tab({ id: "budget", icon: "<svg class=i aria-hidden=true><use href=icons.svg#wallet /></svg>", label: "Budget", view, order: 70, more: true });
  ctx.action("bdAdd", (btn) => {
    const dayId = btn?.dataset?.day || "";
    const i = dayId ? dayIdx(dayId) : -1;
    openForm(null, { dayId: dayId || (ctx.today() >= 0 && btn?.dataset?.today ? days()[ctx.today()]?.id : ""), currency: (i >= 0 && ctx.local?.dayCurrency(i)) || (btn?.dataset?.today && ctx.today() >= 0 && ctx.local?.dayCurrency(ctx.today())) || "", label: btn?.dataset?.label || "" });
  });
  ctx.action("bdEdit", (btn, id) => { const e = extras().find((x) => x.id === (id || btn.dataset.id)); if (e) openForm(e); });
  // Add an expense from the stop sheet and from Today, with that day and its local currency already chosen.
  ctx.slot("stopAdd", (it) => (it.dayId && dayIdx(it.dayId) >= 0 ? `<button type="button" data-action="bdAdd" data-day="${esc(it.dayId)}" data-label="${esc(it.title || "")}"><svg class=i aria-hidden=true><use href=icons.svg#wallet /></svg> An expense</button>` : ""));
  ctx.slot("planToday", () => (ctx.today() >= 0 ? `<p class="small bd-today"><button class="btn-s" data-action="bdAdd" data-day="${esc(days()[ctx.today()]?.id || "")}">+ Add an expense for today</button></p>` : ""));
  ctx.budget = { totals, rateOn, budgetText };
  ctx.on("trip", ensureHomeRate);
}
