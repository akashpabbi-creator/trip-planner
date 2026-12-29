// C2: expenses (INR at that day's rate, or points), link-only documents, and To book, written the way the app's budget.js,
// docs.js and bookings.js write them, so the app shows them exactly like entries the couple made themselves.
// Everything applies at once with Undo + Activity. The connector cannot send file bytes: documents are links only.
import { matchTrip, dayDate, todayIST } from "./view.js";
import { newId, stamp } from "./undo.js";
import { TRIP, writes, str } from "./tools.js";
import { finish, findItem, patchItem, editList, removeListed, nrm, withWarn } from "./control.js";

const HOME = "INR";
const MAX = 1e9;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const round2 = (n) => Math.round(n * 100) / 100;
const clean = (o) => { for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o; };

/* ------------------------------------------------------------ exchange rates (same sources as budget.js rateOn) */
async function getJson(url) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 7000);
  try {
    const r = await fetch(url, { signal: ac.signal });
    if (!r.ok) throw new Error("rate " + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
// 1 unit of `cur` in INR on `date`: a day already past gets that day's rate (frankfurter.app, ECB), today and later the latest one.
// `final` is true only for a past day's own rate; today's and later rates are estimates the app firms up after the day.
export async function rateOn(env, cur, date, today) {
  if (cur === HOME) return { r: 1, asOf: date, final: true };
  const past = YMD.test(date) && date < today;
  try {
    const j = await getJson(`${env?.FRANKFURTER_URL || "https://api.frankfurter.app"}/${past ? date : "latest"}?from=${cur}&to=${HOME}`);
    if (j?.rates?.[HOME] > 0) return { r: j.rates[HOME], asOf: j.date || date, final: past };
  } catch {}
  try {
    const j = await getJson(`${env?.ER_API_URL || "https://open.er-api.com/v6"}/latest/${cur}`);
    if (j?.rates?.[HOME] > 0) return { r: j.rates[HOME], asOf: today, final: false };
  } catch {}
  return null;
}

/* ------------------------------------------------------------ expenses */
const EXPENSE_PROPS = {
  label: { type: "string", description: "What it was, e.g. \"Hotel Aurora, 3 nights\" or \"Colosseum tickets\"." },
  amount: { type: "number", description: "The amount in the currency it was paid in (not converted)." },
  currency: { type: "string", description: "3-letter code of the currency paid. Defaults to the trip's currency. It is stored in INR at that date's exchange rate." },
  date: { type: "string", description: "YYYY-MM-DD it was paid or happens, or \"before\" (default) for something settled before the trip. A date inside the trip files it under that day." },
  day: { type: "integer", description: "Alternative to date: the trip day number from 1." },
  wholeDay: { type: "boolean", description: "True for a single total for the whole day (needs a day)." },
  detail: { type: "string", description: "Optional one-line detail, e.g. \"2 adults\"." },
  bookingId: { type: "string", description: "Optional: the booking this pays for (id from get_trip)." },
  paidWith: { type: "string", enum: ["money", "points"], description: "\"points\" for a booking paid with reward points: then give pointsUsed, programme, cashPaid (taxes paid in INR) and valueINR (what it would have cost). Only the cash counts in the budget." },
  pointsUsed: { type: "number" }, programme: { type: "string", description: "e.g. \"Air India points\"." },
  cashPaid: { type: "number", description: "Money paid on top of the points, in INR." },
  valueINR: { type: "number", description: "What the booking would have cost in INR, to show the saving." },
  valueSource: { type: "string", description: "Where that value came from." },
};

// Builds the whole budget.js entry. `old` is the entry being edited (keeps id, by, at). Returns { entry, warnings }.
async function makeEntry(a, trip, c, old) {
  const has = (k) => a[k] !== undefined;
  const warnings = [];
  const today = todayIST();
  const days = trip.days || [];
  // Where it belongs: a trip day (dayId + its date), "before", or a date outside the trip.
  let dayId = old ? old.dayId || "" : "", date = old ? old.date || "before" : "before";
  if (has("day") && a.day !== null && a.day !== "") {
    const n = Number(a.day);
    if (!Number.isInteger(n) || n < 1 || n > days.length) throw new Error(`Day must be 1 to ${days.length}.`);
    dayId = days[n - 1].id; date = dayDate(trip, n - 1) || "";
  } else if (has("date")) {
    const d = String(a.date || "before").trim().toLowerCase();
    if (d === "before" || d === "") { dayId = ""; date = "before"; }
    else {
      if (!YMD.test(d)) throw new Error("date must be YYYY-MM-DD or \"before\".");
      date = d;
      const i = days.findIndex((_, k) => dayDate(trip, k) === d);
      dayId = i >= 0 ? days[i].id : "";
      if (i < 0 && trip.startDate) warnings.push(`${d} is outside the trip's days, so it is filed under “Other dates”.`);
    }
  }
  const wholeDay = (has("wholeDay") ? !!a.wholeDay : !!old?.wholeDay) && !!dayId;
  const pts = (has("paidWith") ? a.paidWith : old?.paidWith) === "points";
  const label = (has("label") ? str(a.label, 80) : old?.label || "") || (wholeDay ? "Whole day" : pts ? "Booking paid with points" : "Expense");
  const bookingId = has("bookingId") ? str(a.bookingId, 40) : old?.bookingId || "";
  if (bookingId && !(trip.bookings || []).some((b) => b.id === bookingId)) throw new Error("No booking with that id. Use get_trip to see them.");
  const base = { id: old?.id || newId(), label, dayId: dayId || null, date, wholeDay: wholeDay || undefined, detail: (has("detail") ? str(a.detail, 160) : old?.detail) || undefined, bookingId: bookingId || undefined,
    by: old?.by || c.email, byName: old?.byName || c.client, at: old?.at || Date.now() };
  let entry;
  if (pts) {
    const used = Number(has("pointsUsed") ? a.pointsUsed : old?.pointsUsed);
    if (!(used > 0) || used > MAX) throw new Error("Points bookings need pointsUsed (a number above 0).");
    const cashIn = Number(has("cashPaid") ? a.cashPaid : old?.cashPaid) || 0;
    if (cashIn < 0 || cashIn > MAX) throw new Error("cashPaid must be 0 or more.");
    const cash = Math.max(0, cashIn);
    const valIn = Number(has("valueINR") ? a.valueINR : old?.valueINR);
    const val = valIn > 0 && valIn <= MAX ? valIn : null;
    const same = old && old.valueINR === val && old.valueCheckedOn;
    entry = { ...base, cost: round2(cash), amount: round2(cash), currency: HOME, rate: 1, rateDate: date === "before" ? today : date, rateFinal: true,
      paidWith: "points", pointsUsed: used, programme: (has("programme") ? str(a.programme, 60) : old?.programme) || "", cashPaid: round2(cash),
      valueINR: val, valueSource: val ? (has("valueSource") ? str(a.valueSource, 120) : old?.valueSource) || "" : "", valueCheckedOn: val ? (same ? old.valueCheckedOn : today) : "" };
    if (!val) warnings.push("No valueINR given, so the saving isn't shown yet. Add what it would have cost.");
  } else {
    const amount = Number(has("amount") ? a.amount : old?.amount);
    if (!(amount > 0)) throw new Error("Give the amount (above 0).");
    if (amount < 0.01 || amount > MAX) throw new Error("That amount is out of range.");
    const currency = (has("currency") ? str(a.currency, 3) : old?.currency || str(trip.currency, 3) || HOME).toUpperCase() || HOME;
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error("currency must be a 3-letter code such as EUR.");
    const want = date === "before" || !date ? today : date;
    let r = old && old.paidWith !== "points" && currency === old.currency && amount === old.amount && want === old.rateDate && old.rate > 0 && old.rateFinal ? { r: old.rate, asOf: old.rateDate, final: true } : await rateOn(c.env, currency, want, today);
    if (!r) {
      const prev = (trip.extras || []).filter((e) => e && e.currency === currency && e.rate > 0).sort((x, y) => (y.at || 0) - (x.at || 0))[0];
      if (prev) { r = { r: prev.rate, asOf: prev.rateDate || "", final: false }; warnings.push(`No exchange rate was available, so the latest ${currency} rate already in this trip was used as an estimate.`); }
      else warnings.push(`No exchange rate for ${currency} was available. The entry is saved and the app fills the INR value in when it can.`);
    }
    entry = { ...base, cost: r ? round2(amount * r.r) : null, amount, currency, rate: r ? r.r : null, rateDate: r ? r.asOf : "", rateFinal: r ? r.final : false, paidWith: "money" };
    if (r && !r.final && currency !== HOME) warnings.push(`Converted at ${currency === HOME ? 1 : +r.r.toFixed(r.r >= 100 ? 1 : 3)} (an estimate; the app switches to that day's own rate once the day has passed).`);
  }
  return { entry: clean(entry), warnings };
}
const money = (e) => (e.paidWith === "points" ? `${Number(e.pointsUsed).toLocaleString("en-IN")} points` : `${e.amount} ${e.currency}`);
const sameEntry = (x, e) => nrm(x.label) === nrm(e.label) && (x.paidWith || "money") === e.paidWith && (e.paidWith === "points" ? Number(x.pointsUsed) === e.pointsUsed : Number(x.amount) === e.amount && x.currency === e.currency) && (x.date || "before") === e.date;
const view = (e) => clean({ id: e.id, label: e.label, costINR: e.cost ?? undefined, amount: e.paidWith === "points" ? undefined : e.amount, currency: e.paidWith === "points" ? undefined : e.currency, rate: e.rate > 0 && e.currency !== HOME ? +Number(e.rate).toFixed(4) : undefined, rateDate: e.rateDate || undefined, rateFinal: e.currency !== HOME && e.rate > 0 ? e.rateFinal : undefined, date: e.date });

async function addExpense(a, c) {
  const trip = matchTrip(await c.fs.tripsFor(c.email), a.trip);
  const { entry, warnings } = await makeEntry(a, trip, c, null);
  const res = await editList(c, trip, "extras", (l) => {
    const d = l.find((x) => sameEntry(x, entry));
    if (d) return { dup: d };
    if (l.length >= 500) throw new Error("The budget list is full.");
    l.push(entry);
    return { ok: true };
  });
  if (res.dup) return { trip: trip.name, saved: false, why: "The same expense is already there.", id: res.dup.id };
  const out = await finish(c.fs.batch(), c, trip, `logged an expense: ${entry.label}, ${money(entry)}`, [{ op: "removeListed", field: "extras", ids: [entry.id] }], { saved: true, ...view(entry) });
  return withWarn(out, warnings);
}

export const LEDGER = [
  {
    name: "add_expense",
    description: "Log an expense in the trip's Budget, e.g. one line of a booking email. Give the amount in the currency it was PAID in; it is stored in INR at that date's exchange rate (past dates use that day's own rate, today and later an estimate the app firms up afterwards), exactly like an expense added in the app. For a booking paid with points use paidWith \"points\" with pointsUsed, programme, cashPaid and valueINR: only the cash counts. The same label, amount, currency and date again is skipped. Applies at once with Undo.",
    inputSchema: { type: "object", properties: { trip: TRIP, ...EXPENSE_PROPS }, required: ["label"] },
    run: addExpense,
  },
  {
    name: "add_extra",
    description: "Older name for a plain INR expense: adds \"label\" with cost in INR. Prefer add_expense, which takes any currency and a date. Applies at once with Undo.",
    inputSchema: { type: "object", properties: { trip: TRIP, label: { type: "string" }, cost: { type: "number" } }, required: ["label", "cost"] },
    async run(a, c) {
      if (!str(a.label, 80)) throw new Error("The extra needs a label.");
      return addExpense({ trip: a.trip, label: a.label, amount: a.cost, currency: HOME }, c);
    },
  },
  {
    name: "update_expense",
    description: "Change an expense (ids are in get_trip's extras). Only the fields you pass change; the INR value is recomputed when the amount, currency or date changes. Applies at once with Undo.",
    inputSchema: { type: "object", properties: { trip: TRIP, id: { type: "string" }, ...EXPENSE_PROPS }, required: ["id"] },
    async run(a, c) {
      const trip = matchTrip(await c.fs.tripsFor(c.email), a.trip);
      const { id, trip: _t, ...fields } = a;
      const old = (trip.extras || []).find((x) => x && x.id === id);
      if (!old) throw new Error("No expense with that id. Use get_trip to see them.");
      const { entry, warnings } = await makeEntry(fields, trip, c, old);
      const res = await editList(c, trip, "extras", (l) => {
        const cur = l.find((x) => x.id === id);
        if (!cur) throw new Error("That expense has since been removed.");
        const before = {}, after = {};
        for (const k of new Set([...Object.keys(cur), ...Object.keys(entry)])) if (JSON.stringify(cur[k] ?? null) !== JSON.stringify(entry[k] ?? null)) { before[k] = cur[k] ?? null; after[k] = entry[k] ?? null; }
        if (!Object.keys(after).length) return { none: true };
        for (const k of Object.keys(after)) { if (after[k] === null) delete cur[k]; else cur[k] = after[k]; }
        return { before, after };
      });
      if (res.none) return { trip: trip.name, changed: false, why: "Nothing to change." };
      const out = await finish(c.fs.batch(), c, trip, `changed an expense: ${entry.label}, ${money(entry)}`, [{ op: "patchListed", field: "extras", id, before: res.before, after: res.after }], { changed: Object.keys(res.after), ...view(entry) });
      return withWarn(out, warnings);
    },
  },
  {
    name: "remove_expense",
    description: "Delete an expense from the Budget (ids are in get_trip's extras). Undo puts it back.",
    inputSchema: { type: "object", properties: { trip: TRIP, id: { type: "string" } }, required: ["id"] },
    async run(a, c) { return removeListed(a, c, "extras", "expense", (x) => x.label); },
  },
];

/* ------------------------------------------------------------ documents (links only) */
const DOC_KINDS = ["flight", "stay", "ticket", "paper", "other"];
// A Drive FILE link gives the file id (a folder link doesn't: the app would treat that id as a file it may move or trash).
const driveIdOf = (u) => {
  try {
    const x = new URL(u);
    if (!/(^|\.)(drive|docs)\.google\.com$/.test(x.hostname)) return "";
    return /\/(?:file|document|spreadsheets|presentation)\/d\/([\w-]{10,})/.exec(x.pathname)?.[1] || (/\/folders\//.test(x.pathname) ? "" : x.searchParams.get("id") || "");
  } catch { return ""; }
};
const httpsUrl = (u) => {
  const s = str(u, 500);
  try { const x = new URL(s); if (x.protocol === "https:" && !x.username && !x.password) return x.href; } catch {}
  throw new Error("url must be a full https:// link (a Drive file link, or the booking's own page).");
};
const bookingRef = (trip, ref) => {
  const l = trip.bookings || [], q = nrm(ref);
  if (!q) throw new Error("Which booking? Pass its id or title (get_trip lists them).");
  const hit = l.find((b) => b.id === String(ref)) || (l.filter((b) => nrm(b.title) === q).length === 1 ? l.find((b) => nrm(b.title) === q) : null);
  const part = hit ? [hit] : l.filter((b) => nrm(b.title).includes(q) || (b.ref && nrm(b.ref) === q));
  if (part.length === 1) return part[0];
  throw new Error(part.length ? `“${ref}” matches several bookings, use an id: ${part.map((b) => `${b.title} (${b.id})`).join("; ")}` : `No booking matches “${ref}”.`);
};

const attach = {
  name: "attach_document",
  description: "Attach a document to a booking, to a stop, or to \"Always handy\" (passports, visas, insurance) as a LINK: a Google Drive file link or any https link (the confirmation page, e-ticket, voucher). The connector can't send file bytes, so nothing is uploaded; the app shows an \"Open\" link (\"Open in Drive\" for a Drive file). Give exactly one of booking, stop or alwaysHandy. Attaching to a stop, or to a booking linked to a stop, clears that stop's To book. The same link on the same place is skipped. Applies at once with Undo.",
  inputSchema: { type: "object", properties: { trip: TRIP,
    booking: { type: "string", description: "A booking: its id or title." }, stop: { type: "string", description: "A stop: its id or title." }, alwaysHandy: { type: "boolean", description: "True to file it under Always handy." },
    title: { type: "string", description: "Short name, e.g. \"IndiGo ticket DEL-BOM\"." }, kind: { type: "string", enum: DOC_KINDS }, url: { type: "string", description: "https link to the document." } }, required: ["title", "url"] },
  async run(a, c) {
    const trip = matchTrip(await c.fs.tripsFor(c.email), a.trip);
    const where = [a.booking ? "booking" : "", a.stop ? "stop" : "", a.alwaysHandy ? "handy" : ""].filter(Boolean);
    if (where.length !== 1) throw new Error("Say where it goes: exactly one of booking, stop or alwaysHandy.");
    const url = httpsUrl(a.url);
    const title = str(a.title, 100) || "Document";
    const driveId = driveIdOf(url);
    const handy = where[0] === "handy";
    const rec = clean({ id: "d" + newId() + newId().slice(0, 6), title, kind: handy ? "paper" : DOC_KINDS.includes(a.kind) ? a.kind : "other", url, driveId: driveId || undefined, inDrive: !!driveId, linkOnly: true, chunks: 0, handy: handy || undefined, by: c.email, at: Date.now() });
    const b = c.fs.batch(), ops = [];
    let parent = "", cleared = "";
    if (where[0] === "booking") {
      const bk = bookingRef(trip, a.booking);
      parent = `booking “${bk.title || bk.ref}”`;
      if ((bk.docs || []).some((d) => d.url === url)) return { trip: trip.name, saved: false, why: "That link is already attached there." };
      // The new list is worked out from the booking AS IT IS when saved, so a document added a moment ago by someone else is kept.
      let was = null, docs = null, dupe = false;
      await editList(c, trip, "bookings", (l) => {
        const x = l.find((y) => y.id === bk.id);
        if (!x) throw new Error("That booking has since been removed.");
        if ((x.docs || []).some((d) => d.url === url)) { dupe = true; return null; }
        was = x.docs ? [...x.docs] : null;
        x.docs = [...(x.docs || []), rec];
        docs = x.docs;
        return { ok: true };
      });
      if (dupe) return { trip: trip.name, saved: false, why: "That link is already attached there." };
      ops.push({ op: "patchListed", field: "bookings", id: bk.id, before: { docs: was }, after: { docs } });
      if (bk.itemId) { const it = (await c.fs.items(trip.id)).find((x) => x.id === bk.itemId); if (it?.toBook) { cleared = it.title; patchItem(b, c, trip, it, { toBook: null }, ops); } }
    } else if (where[0] === "stop") {
      const it = findItem(await c.fs.items(trip.id), a.stop, trip);
      parent = `“${it.title}”`;
      if ((it.docs || []).some((d) => d.url === url)) return { trip: trip.name, saved: false, why: "That link is already attached there." };
      if (it.toBook) cleared = it.title;
      patchItem(b, c, trip, it, { docs: [...(it.docs || []), rec], ...(it.toBook ? { toBook: null } : {}) }, ops);
    } else {
      parent = "Always handy";
      if ((trip.papers || []).some((d) => d.url === url)) return { trip: trip.name, saved: false, why: "That link is already in Always handy." };
      let dupe = false;
      await editList(c, trip, "papers", (l) => { if (l.some((d) => d.url === url)) { dupe = true; return null; } l.push(rec); return { ok: true }; });
      if (dupe) return { trip: trip.name, saved: false, why: "That link is already in Always handy." };
      ops.push({ op: "removeListed", field: "papers", ids: [rec.id] });
    }
    return finish(b, c, trip, `attached the document “${title}” to ${parent}`, ops, { saved: true, id: rec.id, linkOnly: true, ...(driveId ? { inDrive: true } : {}), ...(cleared ? { toBookCleared: cleared } : {}) });
  },
};

const removeDoc = {
  name: "remove_document",
  description: "Remove a document RECORD (a link added with attach_document; ids are in get_trip's documents). It never touches Drive or any stored file, and it refuses a document whose file the app saved (remove that in the app, which also cleans Drive). Undo puts it back.",
  inputSchema: { type: "object", properties: { trip: TRIP, id: { type: "string" } }, required: ["id"] },
  async run(a, c) {
    const trip = matchTrip(await c.fs.tripsFor(c.email), a.trip);
    const items = await c.fs.items(trip.id);
    const gone = (rec) => { if ((rec.chunks || 0) > 0) throw new Error(`“${rec.title}” has a file saved by the app, so remove it in the app (it also cleans up Drive).`); };
    const b = c.fs.batch(), ops = [];
    let title, parent;
    const pi = (trip.papers || []).findIndex((d) => d.id === a.id);
    const bk = (trip.bookings || []).find((x) => (x.docs || []).some((d) => d.id === a.id));
    const it = items.find((x) => (x.docs || []).some((d) => d.id === a.id));
    if (pi >= 0) {
      const rec = trip.papers[pi]; gone(rec); title = rec.title; parent = "Always handy";
      let at = pi;
      await editList(c, trip, "papers", (l) => { const k = l.findIndex((d) => d.id === a.id); if (k < 0) throw new Error("That document has since been removed."); at = k; l.splice(k, 1); return { ok: true }; });
      ops.push({ op: "reinsertListed", field: "papers", entries: [{ at, item: rec }] });
    } else if (bk) {
      const rec = bk.docs.find((d) => d.id === a.id); gone(rec); title = rec.title; parent = `booking “${bk.title || bk.ref}”`;
      let was = null, docs = null;
      await editList(c, trip, "bookings", (l) => {
        const x = l.find((y) => y.id === bk.id);
        if (!x || !(x.docs || []).some((d) => d.id === a.id)) throw new Error("That document has since been removed.");
        was = [...x.docs];
        x.docs = x.docs.filter((d) => d.id !== a.id);
        docs = x.docs;
        return { ok: true };
      });
      ops.push({ op: "patchListed", field: "bookings", id: bk.id, before: { docs: was }, after: { docs } });
    } else if (it) {
      const rec = it.docs.find((d) => d.id === a.id); gone(rec); title = rec.title; parent = `“${it.title}”`;
      patchItem(b, c, trip, it, { docs: it.docs.filter((d) => d.id !== a.id) }, ops);
    } else throw new Error("No document with that id. Use get_trip to see them.");
    return finish(b, c, trip, `removed the document “${title}” from ${parent}`, ops, { removed: title });
  },
};

/* ------------------------------------------------------------ to book */
const markToBook = {
  name: "mark_to_book",
  description: "Mark a stop (or the stop a booking is linked to) as To book, with a deadline (YYYY-MM-DD, \"book by\") and a note such as \"timed entry, sells out\". It then shows in the app's \"To book and to do\" list, soonest first. clear true removes it. Booking or attaching a document to the stop clears it automatically. Applies at once with Undo.",
  inputSchema: { type: "object", properties: { trip: TRIP, stop: { type: "string", description: "The stop: id or title." }, booking: { type: "string", description: "Instead of stop: a booking linked to a stop (id or title)." },
    deadline: { type: "string", description: "Book by, YYYY-MM-DD." }, note: { type: "string" }, clear: { type: "boolean", description: "True to remove the To book mark." } } },
  async run(a, c) {
    const trip = matchTrip(await c.fs.tripsFor(c.email), a.trip);
    const items = await c.fs.items(trip.id);
    let it;
    if (a.booking) {
      const bk = bookingRef(trip, a.booking);
      it = bk.itemId && items.find((x) => x.id === bk.itemId);
      if (!it) throw new Error(`“${bk.title}” isn't linked to a stop yet. Link it with update_booking itemId, or name the stop.`);
    } else it = findItem(items, a.stop, trip);
    const b = c.fs.batch(), ops = [];
    if (a.clear) {
      if (!it.toBook) return { trip: trip.name, changed: false, why: "It isn't marked To book." };
      patchItem(b, c, trip, it, { toBook: null }, ops);
      return finish(b, c, trip, `cleared To book on “${it.title}”`, ops, { stop: it.title, toBook: null });
    }
    const deadline = a.deadline ? String(a.deadline).trim() : "";
    if (deadline && !YMD.test(deadline)) throw new Error("deadline must be YYYY-MM-DD.");
    const note = str(a.note, 160);
    if (!deadline && !note) throw new Error("Give a deadline or a note (or clear true).");
    const toBook = { deadline, note };
    const warnings = [];
    if ((it.docs || []).length || (trip.bookings || []).some((x) => x.itemId === it.id)) warnings.push(`“${it.title}” already has a booking or document, so the app shows it as Booked rather than To book.`);
    if (!(trip.days || []).some((d) => d.id === it.dayId)) warnings.push(`“${it.title}” isn't on a day yet, so it won't appear in the To book list until it is.`);
    if (!patchItem(b, c, trip, it, { toBook }, ops)) return { trip: trip.name, changed: false, why: "Already marked that way." };
    return withWarn(await finish(b, c, trip, `marked “${it.title}” to book${deadline ? " by " + deadline : ""}`, ops, { stop: it.title, toBook }), warnings);
  },
};

export const DOCS = [attach, removeDoc, markToBook];
export const LEDGER_TOOLS = [...LEDGER, ...DOCS].map((t) => ({ annotations: writes, ...t }));
