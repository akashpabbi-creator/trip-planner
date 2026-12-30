// Backups (app strip-back Job 3, backups.js): a plan B for a stop and a plan B for a whole day, for rain, closures or a full house.
// Data shapes (same as the app, see full-control/PLAN.md "Shared data shapes"):
//  - Backup stop: an item with `backupFor: <main stop id>` and `dayId: null` (plus our optional `backupWhy`). Never on a timeline, never counted.
//  - Backup day: an entry of `trip.backupDays: [{ id, title, base, notes, startTime?, forDayId? }]`; its stops are items with `dayId: <that id>`.
// Every tool applies at once with one Undo + Activity entry, like the rest of the connector (and works inside apply_changes).
import { matchTrip, backupsOf, isBackup, backupDaysOf, onDay } from "./view.js";
import { newId, stamp } from "./undo.js";
import { again } from "./stage.js";
import { findDup, mergePatch } from "./dedupe.js";
import { TRIP, writes, IDEA_PROPS, str, sameTitle } from "./tools.js";
import { stopDoc, TRAVEL_PROPS, travelDoc } from "./stopdoc.js";
import { findItem, dayIndex, dayItemsOf, patchItem, finish, editFields, changedMeanwhile, withWarn, warnFor, detachBackups, nrm, hhmm, timeArg, dayTag } from "./control.js";

const MAX_BD_STOPS = 12;
const load = async (a, c) => {
  const trip = matchTrip(await c.fs.tripsFor(c.email), a.trip);
  return { trip, items: await c.fs.items(trip.id) };
};
const q = (t) => `“${t}”`;

export function findBackupDay(trip, ref) {
  const list = backupDaysOf(trip), r = nrm(ref);
  if (!r) throw new Error("Which backup day? Pass its id or title (get_trip lists them).");
  const hit = list.find((d) => d.id === String(ref)) || list.find((d) => nrm(d.title) === r) || (list.filter((d) => nrm(d.title).includes(r)).length === 1 ? list.find((d) => nrm(d.title).includes(r)) : null);
  if (!hit) throw new Error(`No backup day matches "${ref}".` + (list.length ? " Backup days: " + list.map((d) => `${d.title || d.base || "untitled"} (id ${d.id})`).join("; ") : " There are none yet."));
  return hit;
}

/* ---------------------------------------------------------------- a backup for one stop */
// Makes `p` (an Idea-like place, or { item } naming one already saved) a backup of `main`. Returns { it, status, msg }.
// status: created | linked | already | skipped (skipped: msg says why, nothing written).
export function attachBackup(b, c, trip, items, main, p, ops, warn, where) {
  const place = { backupFor: main.id, dayId: null, order: 0, time: "" };
  const why = str(p.why ?? p.reason, 160);
  let it = null, fill = {};
  if (p.item) it = findItem(items, p.item, trip);
  else {
    const d = stopDoc({ ...p, rest: false }, c, warn, where);
    const dup = findDup(items.filter((x) => !x.dayId && x.id !== main.id), d.data);
    if (dup) { it = dup; fill = mergePatch(dup, d.data); }
    else {
      const id = newId();
      const data = { ...d.data, ...place, ...(why ? { backupWhy: why } : {}) };
      b.create(`trips/${trip.id}/items/${id}`, data);
      ops.push({ op: "deleteItem", id, force: true });
      const doc = { id, ...data };
      items.push(doc);
      return { it: doc, status: "created" };
    }
  }
  if (it.id === main.id) return { it, status: "skipped", msg: `${q(it.title)} can't be a backup of itself.` };
  if (it.dayId) {
    const d = onDay(trip, it);
    return { it, status: "skipped", msg: `${q(it.title)} is already ${d >= 0 ? "on day " + (d + 1) : "in a backup day"}. A backup has to come from Ideas, so it was not made a backup.` };
  }
  const changed = patchItem(b, c, trip, it, { ...fill, ...place, ...(why ? { backupWhy: why } : {}), ...(it.backupFor === main.id ? {} : { userEdited: true }) }, ops);
  return { it, status: changed ? "linked" : "already" };
}

const addBackup = {
  name: "add_backup",
  description: "Give a stop a backup (plan B): a place to go instead if it is closed, full or rained out, or a backup lunch spot. The backup is an existing Ideas place (pass its title or id) or a new place (pass title, location, lat/lng and the usual details); it is NOT put on the day and does not count in timings, routes or checks. Say why in `reason` (\"rain\", \"closed Mondays\"). Applies at once with Undo.",
  inputSchema: { type: "object", properties: { trip: TRIP, stop: { type: "string", description: "The main stop on a day: its id or title." },
    backup: { type: "object", properties: { item: { type: "string", description: "A place already in Ideas: its id or exact title. Leave out to create a new place." }, ...IDEA_PROPS }, description: "The backup place." },
    reason: { type: "string", description: "Why / when to use it, e.g. \"if it rains\"." } }, required: ["stop", "backup"] },
  async run(a, c) {
    const { trip, items } = await load(a, c);
    const main = findItem(items, a.stop, trip);
    if (main.rest) throw new Error("A rest block can't have a backup.");
    if (isBackup(trip, items, main)) throw new Error(`${q(main.title)} is itself a backup. Give a backup to a stop that is on a day.`);
    if (!main.dayId) throw new Error(`${q(main.title)} isn't on a day yet. Backups belong to the stops of the plan: put it on a day first.`);
    const bk = typeof a.backup === "string" ? { title: a.backup } : a.backup || {};
    const b = c.fs.batch(), ops = [], warn = [];
    const r = attachBackup(b, c, trip, items, main, { ...bk, reason: a.reason ?? bk.reason }, ops, warn, "Backup");
    if (r.status === "skipped") throw new Error(r.msg);
    if (r.status === "already") return { trip: trip.name, changed: false, why: `${q(r.it.title)} is already a backup of ${q(main.title)}.` };
    const out = await finish(b, c, trip, `added ${q(r.it.title)} as a backup for ${q(main.title)}`, ops, { backupFor: main.title, backup: r.it.title, id: r.it.id, ...(r.status === "linked" ? { fromIdeas: true } : {}) });
    return warn.length ? { ...out, warnings: warn } : out;
  },
};

const swapBackup = {
  name: "swap_backup",
  description: "Swap a stop for one of its backups: the backup takes the stop's day, position and fixed time, the old stop becomes a backup of it, and the other backups follow the new stop. Use it when the user says it rained or the place is closed; never swap unasked. Applies at once with Undo; answers with warnings for the day.",
  inputSchema: { type: "object", properties: { trip: TRIP, stop: { type: "string", description: "The main stop (id or title). Passing the backup itself also works." }, backup: { type: "string", description: "Which backup (id or title). Optional when the stop has just one." } }, required: ["stop"] },
  async run(a, c) {
    const { trip, items } = await load(a, c);
    let m = findItem(items, a.stop, trip), bk = null;
    if (m.backupFor && items.some((x) => x.id === m.backupFor)) { bk = m; m = items.find((x) => x.id === m.backupFor); }
    const list = backupsOf(items, m.id);
    if (!list.length) throw new Error(`${q(m.title)} has no backups. Use add_backup first.`);
    if (!bk) {
      if (a.backup) {
        const r = nrm(a.backup);
        bk = list.find((x) => x.id === String(a.backup)) || list.find((x) => nrm(x.title) === r) || list.filter((x) => nrm(x.title).includes(r))[0];
        if (!bk) throw new Error(`${q(m.title)} has no backup called "${a.backup}". Its backups: ${list.map((x) => x.title).join(", ")}.`);
      } else if (list.length === 1) bk = list[0];
      else throw new Error(`${q(m.title)} has ${list.length} backups, say which: ${list.map((x) => `${x.title} (id ${x.id})`).join("; ")}.`);
    }
    const day = onDay(trip, m);
    const b = c.fs.batch(), ops = [];
    patchItem(b, c, trip, bk, { dayId: m.dayId || null, order: m.order || 0, time: m.time || "", backupFor: null, userEdited: true }, ops);
    patchItem(b, c, trip, m, { dayId: null, order: 0, time: "", backupFor: bk.id }, ops);
    for (const x of list) if (x.id !== bk.id) patchItem(b, c, trip, x, { backupFor: bk.id }, ops);
    const where = day >= 0 ? dayTag(trip, day) : "its backup day";
    const r = await finish(b, c, trip, `swapped ${q(m.title)} for its backup ${q(bk.title)} on ${where}`, ops, { nowOnTheDay: bk.title, nowTheBackup: m.title, day: day >= 0 ? day + 1 : undefined });
    return withWarn(r, day >= 0 ? warnFor(trip, items, [day]) : []);
  },
};

const removeBackup = {
  name: "remove_backup",
  description: "Take a place out of a stop's backups and send it back to Ideas (nothing is deleted). Applies at once with Undo.",
  inputSchema: { type: "object", properties: { trip: TRIP, backup: { type: "string", description: "The backup place: its id or title." } }, required: ["backup"] },
  async run(a, c) {
    const { trip, items } = await load(a, c);
    const it = findItem(items, a.backup, trip);
    if (!it.backupFor) throw new Error(`${q(it.title)} isn't a backup of a stop.`);
    const main = items.find((x) => x.id === it.backupFor);
    const b = c.fs.batch(), ops = [];
    patchItem(b, c, trip, it, { backupFor: null, dayId: null, order: 0 }, ops);
    return finish(b, c, trip, `took ${q(it.title)} out of the backups (back to Ideas)`, ops, { removed: it.title, wasBackupFor: main?.title, nowIn: "Ideas" });
  },
};

/* ---------------------------------------------------------------- backup days */
const DAYSTOP = { ...IDEA_PROPS, mapsUrl: { type: "string" }, placeId: { type: "string" }, time: { type: "string", description: "Fixed start time HH:MM." }, rest: { type: "boolean" }, travel: { type: "object", properties: TRAVEL_PROPS, required: ["mode"] } };
export const BACKUP_DAY_PROPS = {
  title: { type: "string", description: "e.g. \"Rainy day: museums\"." },
  base: { type: "string", description: "Town or hotel." },
  notes: { type: "string" }, startTime: { type: "string", description: "HH:MM." },
  forDay: { type: "integer", description: "The dated day (1..) this is the plan B for." },
  stops: { type: "array", maxItems: MAX_BD_STOPS, items: { type: "object", properties: DAYSTOP } },
};

// Creates (or completes) a backup day. `spec`: { title, base, notes, startTime, forDay, stops[], copyOf }. Same title = same day, so a repeat adds nothing.
// c must carry the (possibly staged) fs. Returns { bd, created, added[], already[] }.
export async function upsertBackupDay(b, c, trip, items, spec, ops, warn, lenient = false) {
  const title = str(spec.title, 80), copy = spec.copyOf != null ? dayIndex(trip, spec.copyOf) : -1;
  const src = copy >= 0 ? trip.days[copy] : null;
  const forIdx = spec.forDay != null ? dayIndex(trip, spec.forDay) : copy;
  // From import_plan (lenient) an unreadable start time is dropped with a warning instead of losing the whole backup day.
  let startT = "";
  if (spec.startTime !== undefined) {
    try { startT = timeArg(spec.startTime); }
    catch (e) { if (!lenient) throw e; warn.push(`Backup day “${title || "untitled"}”: ${e.message} It was saved without a start time.`); }
  }
  const want = {
    title: title || (src ? "Backup for " + dayTag(trip, copy) : ""), base: str(spec.base, 80) || src?.base || "", notes: str(spec.notes, 600) || src?.notes || "",
    ...(startT || src?.startTime ? { startTime: startT || src.startTime } : {}),
    ...(forIdx >= 0 ? { forDayId: trip.days[forIdx].id } : {}),
  };
  if (!want.title && !want.base && !(spec.stops || []).length && !src) throw new Error("A backup day needs a title, a base or some stops.");
  let bd = backupDaysOf(trip).find((d) => nrm(d.title) === nrm(want.title) && want.title);
  let created = false;
  if (!bd) { bd = { id: newId(), ...want }; created = true; }
  const have = items.filter((x) => x.dayId === bd.id);
  const docs = [];
  if (src) for (const it of dayItemsOf(items, src.id).filter((x) => !x.rest)) {
    const { id, done, ...rest } = JSON.parse(JSON.stringify(it));
    docs.push({ data: { ...rest, dayId: bd.id, backupFor: null, addedAt: Date.now(), ...stamp(c) }, copy: true });
  }
  for (const s of (Array.isArray(spec.stops) ? spec.stops : []).slice(0, MAX_BD_STOPS)) {
    const d = stopDoc(s, c, warn, `Backup day ${q(bd.title || bd.base)}`);
    let travel = null;
    if (s.travel && typeof s.travel === "object") { try { travel = travelDoc({ ...s.travel, fromPrevDay: false }, {}); } catch (e) { warn.push(`Backup day: how to get to ${q(d.data.title)} was skipped (${e.message})`); } }
    docs.push({ data: { ...d.data, dayId: bd.id, backupFor: null, ...(travel ? { travel } : {}) } });
  }
  const added = [], already = [];
  let order = have.reduce((m, x) => Math.max(m, (x.order || 0) + 1), 0);
  for (const d of docs) {
    const twin = d.data.rest ? have.find((x) => x.rest) : findDup(have.filter((x) => !x.rest), d.data);
    if (twin) { if (!d.data.rest) { const fill = mergePatch(twin, d.data); if (d.data.mapsUrl && !twin.mapsUrl) fill.mapsUrl = d.data.mapsUrl; patchItem(b, c, trip, twin, fill, ops); } already.push(twin.title); continue; }
    const id = newId();
    const data = { ...d.data, order: order++ };
    b.create(`trips/${trip.id}/items/${id}`, data);
    ops.push({ op: "deleteItem", id, force: true });
    const doc = { id, ...data };
    items.push(doc); have.push(doc);
    added.push(data.title);
  }
  // Everything above could throw (a bad stop), and nothing has been written. The new day joins the SAME commit as its stops and the
  // Activity entry, only if the trip is as we read it, so a bad stop leaves nothing behind.
  if (created) {
    const listBefore = trip.backupDays ? JSON.parse(JSON.stringify(trip.backupDays)) : null;
    const list = [...(trip.backupDays || []), bd];
    b.patchIf(`trips/${trip.id}`, { backupDays: list, ...stamp(c) }, trip.updateTime || (c.staged ? "staged" : undefined));
    trip.backupDays = list;
    ops.push({ op: "restoreFields", before: { backupDays: listBefore }, after: { backupDays: JSON.parse(JSON.stringify(list)) } });
  }
  return { bd, created, added, already };
}

const addBackupDay = {
  name: "add_backup_day",
  description: "Add a backup day: a whole plan B for a day (rain, a closed attraction). Give it a title, the town (base), optionally the dated day it is for (forDay) and its stops (same shape as import_plan stops), or copyOf a day number to start from a copy of that day. It is kept apart from the dated days, so dates never shift. Swap it in with swap_day only when the user asks. Calling it again with the same title adds only what is missing. Applies at once with Undo.",
  inputSchema: { type: "object", properties: { trip: TRIP, ...BACKUP_DAY_PROPS, copyOf: { type: "integer", description: "Start from a copy of this day number's stops." } } },
  async run(a, c) {
    const { trip, items } = await load(a, c);
    const b = c.fs.batch(), ops = [], warn = [];
    const r = await upsertBackupDay(b, c, trip, items, a, ops, warn);
    if (!ops.length) return { trip: trip.name, changed: false, why: "That backup day is already there with those stops.", ...(warn.length ? { warnings: warn } : {}) };
    const out = await changedMeanwhile(finish(b, c, trip, `${r.created ? "added" : "completed"} the backup day ${q(r.bd.title || r.bd.base || "backup")}${r.added.length ? ` (${r.added.length} stop${r.added.length === 1 ? "" : "s"})` : ""}`, ops, { backupDay: r.bd.id, title: r.bd.title, added: r.added, ...(r.already.length ? { alreadyThere: r.already } : {}) }), "backup days");
    return warn.length ? { ...out, warnings: warn } : out;
  },
};

const swapDay = {
  name: "swap_day",
  description: "Use a backup day instead of a dated day: the backup day takes that day's place (the date stays), and the day it replaces moves into the backup days, with all its stops. Use it when the user says to switch the day (rain, closure); never swap unasked. Applies at once with Undo; answers with warnings for the day.",
  inputSchema: { type: "object", properties: { trip: TRIP, backupDay: { type: "string", description: "The backup day: its id or title (get_trip lists them)." }, day: { type: "integer", description: "The dated day number (from 1) it takes over." } }, required: ["backupDay", "day"] },
  async run(a, c) {
    const { trip, items } = await load(a, c);
    const bd = findBackupDay(trip, a.backupDay);
    const di = dayIndex(trip, a.day);
    const old = trip.days[di];
    const res = await editFields(c, trip, (cur) => {
      const days = JSON.parse(JSON.stringify(cur.days)), back = JSON.parse(JSON.stringify(cur.backupDays || []));
      const k = days.findIndex((d) => d.id === old.id), j = back.findIndex((d) => d.id === bd.id);
      if (k < 0 || j < 0) throw new Error("The days changed while this ran. Try again.");
      const [inDay] = back.splice(j, 1);
      back.push(days[k]);
      days[k] = inDay;
      return { patch: { days, backupDays: back, ...stamp(c) }, before: { days: cur.days, backupDays: cur.backupDays ?? null }, after: { days, backupDays: back } };
    });
    trip.days = res.after.days; trip.backupDays = res.after.backupDays;
    const label = bd.title || bd.base || "the backup day";
    const r = await finish(c.fs.batch(), c, trip, `swapped Day ${di + 1} for the backup day ${q(label)}`, [{ op: "restoreFields", before: res.before, after: res.after }], { day: di + 1, nowTheDay: label, movedToBackupDays: old.title || old.base || `Day ${di + 1}` });
    return withWarn(r, warnFor(trip, items, [di]));
  },
};

const removeBackupDay = {
  name: "remove_backup_day",
  description: "Delete a backup day. Its stops go back to Ideas (rest blocks are removed), nothing else is lost. Applies at once with Undo.",
  inputSchema: { type: "object", properties: { trip: TRIP, backupDay: { type: "string", description: "The backup day: its id or title." } }, required: ["backupDay"] },
  async run(a, c) {
    const { trip, items } = await load(a, c);
    const bd = findBackupDay(trip, a.backupDay);
    const mine = items.filter((x) => x.dayId === bd.id);
    const b = c.fs.batch(), ops = [];
    const stops = mine.filter((x) => !x.rest);
    for (const x of stops) detachBackups(b, c, trip, items, x.id, ops);
    for (const x of stops) patchItem(b, c, trip, x, { dayId: null, order: 0, time: "" }, ops);
    for (const x of mine.filter((y) => y.rest)) {
      const { id, ...data } = x;
      ops.push({ op: "restoreItem", id, data });
      b.remove(`trips/${trip.id}/items/${id}`);
    }
    // The day is removed in the SAME commit as its stops going back to Ideas, and only if the trip hasn't changed since we read it.
    const list = (trip.backupDays || []).filter((d) => d.id !== bd.id);
    const listBefore = trip.backupDays ? JSON.parse(JSON.stringify(trip.backupDays)) : null; // taken first: a staged patch updates `trip` straight away
    ops.push({ op: "restoreFields", before: { backupDays: listBefore }, after: { backupDays: list } });
    b.patchIf(`trips/${trip.id}`, { backupDays: list, ...stamp(c) }, trip.updateTime || (c.staged ? "staged" : undefined));
    trip.backupDays = list;
    return changedMeanwhile(finish(b, c, trip, `deleted the backup day ${q(bd.title || bd.base || "backup")}`, ops, { removed: bd.title || bd.base, backInIdeas: stops.map((x) => x.title) }), "backup days");
  },
};

export const BACKUPS = [addBackup, swapBackup, removeBackup, addBackupDay, swapDay, removeBackupDay].map((t) => again({ annotations: writes, ...t }));
