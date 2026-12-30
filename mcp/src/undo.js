// Undo log. Every change the connector makes writes one activity entry in the trip (the same feed the app shows) that also
// carries `undo`: a JSON list of inverse operations. Entries live in the existing `activity` sub-collection, so no rules change.
// Inverse operations (extend this table when a tool needs a new one):
//   { op: "deleteItem", id, force? }             undoes adding an item (left alone if it has since been put on a day, unless force: used for items the connector put straight on a day)
//   { op: "removeListed", field, ids }           undoes appending to a list on the trip doc (tripNotes, checklist, bookings, extras)
//   { op: "reinsertListed", field, entries }     undoes removing from such a list: entries are { at, item }
//   { op: "patchListed", field, id, before, after }  undoes editing one entry of such a list (guarded like patchItem)
//   { op: "restoreItem", id, data }              undoes deleting an item
//   { op: "patchItem", id, before, after }       undoes edits/moves of an item; left alone if someone changed those fields since
//   { op: "deleteTrip", id }                    undoes create_trip, only while the trip is still empty (then the whole undo ends: its feed is deleted with it)
//   { op: "deleteJoin", code }                  undoes making an invite link
//   { op: "restoreFields", before, after }       undoes edits of plain trip fields or the days list, with the same guard
// undo() checks every step first (nothing is written if any guard fails), then writes the trip's own fields in one guarded
// commit and every item change, the "undone" mark and the new feed entry in a second one: a handful of requests however many steps.
import { onDay } from "./view.js";

const rid = () => crypto.randomUUID().replace(/-/g, "").slice(0, 20);
export const newId = rid;

// Writes the feed entry. `by` is the account, `byName` the client (Claude / Gemini) so the feed reads "Claude added ...".
// With a batch `b` the entry joins that commit instead of being its own request. The text is kept on `c.noted` for receipts.
export async function record(c, tripId, text, ops = [], b = null) {
  const id = rid();
  const data = {
    at: Date.now(), by: c.email, byName: c.client, text: String(text).slice(0, 300), via: c.client,
    ...(ops.length ? { undo: JSON.stringify(ops), undone: false } : {}),
  };
  (c.noted ||= {})[id] = data.text;
  if (b) b.create(`trips/${tripId}/activity/${id}`, data);
  else await c.fs.create(`trips/${tripId}/activity`, id, data);
  return id;
}

// Same value whatever order the keys are stored in (Firestore returns map keys sorted, the recipe may not be).
const canon = (v) => JSON.stringify(v ?? null, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));
const same = (a, b) => canon(a) === canon(b);
export const stamp = (c) => ({ updatedBy: c.email, updatedByName: c.client, updatedAt: Date.now() });

const LIST_NAME = { checklist: "the Kit list", tripNotes: "trip notes", bookings: "bookings", extras: "the budget extras" };
const TRIP_OPS = new Set(["removeListed", "reinsertListed", "patchListed", "restoreFields", "deleteJoin"]);
const ITEM_OPS = new Set(["deleteItem", "restoreItem", "patchItem"]);
// Undo steps come from the activity feed, which any member can write to, so they are never trusted: only these trip fields and lists
// can be restored. Owner, members, join and the like are never on it. Keep in step with connector-undo.js in the app.
export const SAFE_FIELDS = new Set(["days", "backupDays", "name", "destination", "startDate", "currency", "budget", "prefs", "profile", "coverUrl", "coverPick", "coverIdx", "driveFolder"]);
export const SAFE_LISTS = new Set(["checklist", "tripNotes", "bookings", "extras", "papers"]);
const NO = "That change can't be undone from here (its undo steps are not ones the connector writes).";
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
// Throws when any step touches something the connector never writes. The legacy invite step { restoreFields on join only } is allowed
// only next to a deleteJoin and is then skipped (deleteJoin clears the trip's own invite itself).
export function checkOps(ops) {
  if (!Array.isArray(ops) || !ops.every(isObj)) throw new Error(NO);
  const hasJoin = ops.some((o) => o.op === "deleteJoin");
  for (const op of ops) {
    if (op.op === "restoreFields") {
      if (!isObj(op.before) || !isObj(op.after)) throw new Error(NO);
      const ks = [...Object.keys(op.before), ...Object.keys(op.after)];
      if (hasJoin && ks.length && ks.every((k) => k === "join")) continue;
      if (!ks.length || !ks.every((k) => SAFE_FIELDS.has(k))) throw new Error(NO);
    } else if (op.op === "patchListed" || op.op === "removeListed" || op.op === "reinsertListed") {
      if (!SAFE_LISTS.has(op.field)) throw new Error(NO);
      if (op.op === "patchListed" && (!isObj(op.before) || !isObj(op.after) || [...Object.keys(op.before), ...Object.keys(op.after)].includes("id"))) throw new Error(NO);
    } else if (op.op === "deleteJoin") {
      if (typeof op.code !== "string") throw new Error(NO);
    }
  }
}

// The steps that change the trip document itself, applied to a copy of it. Returns { patch, said: Map(op -> text) } and throws if a guard fails.
function tripSteps(c, list, cur) {
  const w = {}, said = new Map();
  const get = (k) => (k in w ? w[k] : cur[k]);
  for (const op of list) {
    if (op.op === "removeListed") {
      const l = Array.isArray(get(op.field)) ? get(op.field) : [];
      const next = l.filter((x) => !op.ids.includes(x.id));
      const n = l.length - next.length;
      if (n) w[op.field] = next;
      said.set(op, n ? `removed ${n} from ${LIST_NAME[op.field] || op.field}` : "already gone");
    } else if (op.op === "reinsertListed") {
      const l = Array.isArray(get(op.field)) ? [...get(op.field)] : [];
      let n = 0;
      for (const e of [...op.entries].sort((a, b) => a.at - b.at)) {
        if (l.some((x) => x.id === e.item.id)) continue;
        l.splice(Math.min(e.at, l.length), 0, e.item);
        n++;
      }
      if (n) w[op.field] = l;
      said.set(op, n ? `put ${n} back in ${op.field}` : "already there");
    } else if (op.op === "patchListed") {
      const l = [...(get(op.field) || [])];
      const i = l.findIndex((x) => x.id === op.id);
      if (i < 0) throw new Error("That entry has since been removed, so it was left alone.");
      for (const k of Object.keys(op.after)) if (!same(l[i][k], op.after[k])) throw new Error(`“${l[i].title || l[i].text || l[i].label || op.id}” has been changed since (${k}), so it was left alone.`);
      l[i] = { ...l[i], ...op.before };
      w[op.field] = l;
      said.set(op, `restored “${l[i].title || l[i].text || l[i].label}”`);
    } else if (op.op === "deleteJoin") {
      // only the trip's own invite: a code that isn't the current one is left alone
      if (cur.join?.code === op.code && get("join")) { w.join = null; said.set(op, "removed the invite link"); } else said.set(op, "that invite link isn't this trip's, so it was left alone");
    } else if (op.op === "restoreFields") {
      if (Object.keys(op.before).concat(Object.keys(op.after)).every((k) => k === "join")) { said.set(op, "invite link handled below"); continue; }
      for (const k of Object.keys(op.after)) if (!same(get(k), op.after[k])) throw new Error(`The trip's ${k} has been changed since, so it was left alone. Ask for the edit you want instead.`);
      Object.assign(w, op.before);
      said.set(op, "restored " + Object.keys(op.before).join(", "));
    }
  }
  return { patch: Object.keys(w).length ? { ...w, ...stamp(c) } : null, said };
}

// The steps that change items, checked against the items as they are now (and as earlier steps of this same undo leave them).
// Returns the writes to make as { id -> { create | patch | remove } } and what to say.
function itemSteps(trip, items, list) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const pend = new Map(), said = new Map();
  for (const op of list) {
    const it = byId.get(op.id);
    if (op.op === "deleteItem") {
      if (!it) { said.set(op, "already gone"); continue; }
      if (!op.force && onDay(trip, it) >= 0) throw new Error(`“${it.title}” has since been put on a day, so it was left alone. Ask for it to be removed from that day instead.`);
      byId.delete(op.id);
      if (pend.get(op.id)?.create) pend.delete(op.id); else pend.set(op.id, { remove: true });
      said.set(op, `removed “${it.title}” from Ideas`);
    } else if (op.op === "restoreItem") {
      if (it) { said.set(op, "already there"); continue; }
      byId.set(op.id, { id: op.id, ...op.data });
      pend.set(op.id, { create: { ...op.data } });
      said.set(op, `put back “${op.data.title}”`);
    } else if (op.op === "patchItem") {
      if (!it) throw new Error("That place has since been removed, so it was left alone.");
      for (const k of Object.keys(op.after)) if (!same(it[k], op.after[k])) throw new Error(`“${it.title}” has been changed since (${k}), so it was left alone. Ask for the edit you want instead.`);
      Object.assign(it, op.before);
      const p = pend.get(op.id);
      if (p?.create) Object.assign(p.create, op.before);
      else pend.set(op.id, { patch: { ...(p?.patch || {}), ...op.before } });
      said.set(op, `restored “${it.title}”`);
    }
  }
  return { pend, said };
}

// The two steps that stay one at a time: they delete whole documents, and the feed goes with the trip.
async function slowStep(c, op) {
  if (op.op === "deleteTrip") {
    const cur = await c.fs.get(`trips/${op.id}`);
    if (!cur) return "already gone";
    const used = (await c.fs.items(op.id)).length || ["extras", "bookings", "tripNotes", "checklist", "papers", "backupDays"].some((k) => (cur[k] || []).length)
      || (cur.days || []).some((d) => d.title || d.base || d.notes || d.startTime) || (cur.members || []).length > 1;
    if (used) throw new Error("The trip has been filled in since it was made, so it was left alone. Trips with plans in them can't be deleted from here.");
    for (const r of await c.fs.activity(op.id, 100)) await c.fs.remove(`trips/${op.id}/activity/${r.id}`).catch(() => {});
    if (cur.join?.code) await c.fs.remove("joins/" + cur.join.code).catch(() => {});
    await c.fs.remove(`trips/${op.id}`);
    return `removed the empty trip “${cur.name}”`;
  }
  throw new Error("Unknown undo step " + op.op);
}

const conflict = (e) => e?.status === 409 || e?.status === 404 || e?.code === "FAILED_PRECONDITION" || e?.code === "ABORTED" || e?.code === "NOT_FOUND";

// Undoes one entry (default: the newest change that can still be undone). Returns what happened.
// All of it is ONE commit (the trip's own fields guarded by the update time of the copy that was checked), so it either happens fully or not at all.
// If the plan changed while this ran, everything is checked again, up to three times.
export async function undo(c, trip, entryId) {
  for (let tries = 0; ; tries++) {
    try { return await undoOnce(c, trip, entryId); }
    catch (e) {
      if (!conflict(e)) throw e;
      if (tries >= 2) throw new Error("The plan kept changing while this ran, so nothing was undone. Try again in a moment.");
      trip = (await c.fs.tripsFor(c.email)).find((t) => t.id === trip.id) || trip;
    }
  }
}

async function undoOnce(c, trip, entryId) {
  const rows = await c.fs.activity(trip.id, 100);
  const row = entryId ? rows.find((r) => r.id === entryId) : rows.find((r) => r.undo && !r.undone);
  if (!row) throw new Error(entryId ? "No such change in the recent activity." : "Nothing to undo.");
  if (!row.undo) throw new Error("That change can't be undone from here.");
  if (row.undone) throw new Error("That change was already undone.");
  let ops;
  try { ops = JSON.parse(row.undo); } catch { throw new Error(NO); }
  checkOps(ops);
  ops = ops.reverse();
  if (ops.some((o) => o.op === "deleteTrip" && o.id !== trip.id)) throw new Error(NO); // only this trip's own creation
  if (ops.some((o) => o.op === "deleteTrip")) {
    const said = [];
    for (const op of ops) said.push(await slowStep(c, op));
    return { undid: row.text, result: said }; // the trip and its feed are gone
  }
  for (const op of ops) if (!TRIP_OPS.has(op.op) && !ITEM_OPS.has(op.op)) throw new Error("Unknown undo step " + op.op);
  // 1. Check everything. Nothing has been written yet, so a refused step leaves the plan exactly as it was.
  const tripList = ops.filter((o) => TRIP_OPS.has(o.op)), itemList = ops.filter((o) => ITEM_OPS.has(o.op));
  let tripPlan = { patch: null, said: new Map() }, cur = null;
  if (tripList.length || itemList.length) {
    cur = await c.fs.get(`trips/${trip.id}`);
    if (!cur) throw new Error("The trip is gone.");
  }
  if (tripList.length) tripPlan = tripSteps(c, tripList, cur);
  const itemPlan = itemList.length ? itemSteps({ ...trip, ...cur, ...(tripPlan.patch || {}) }, await c.fs.items(trip.id), itemList) : { pend: new Map(), said: new Map() };
  // 2. Write it all in one commit. The trip document carries the update time of the copy we checked.
  const b = c.fs.batch();
  b.patchIf(`trips/${trip.id}`, { ...(tripPlan.patch || stamp(c)) }, cur?.updateTime || trip.updateTime);
  for (const [id, p] of itemPlan.pend) {
    if (p.create) b.create(`trips/${trip.id}/items/${id}`, p.create);
    else if (p.patch) b.patch(`trips/${trip.id}/items/${id}`, { ...p.patch, ...stamp(c) });
    else if (p.remove) b.remove(`trips/${trip.id}/items/${id}`);
  }
  b.patch(`trips/${trip.id}/activity/${row.id}`, { undone: true });
  await record(c, trip.id, `undid: ${row.text}`, [], b);
  await b.commit();
  const said = [];
  for (const op of ops) {
    if (op.op === "deleteJoin" && cur?.join?.code === op.code) await c.fs.remove("joins/" + op.code).catch(() => {});
    said.push(tripPlan.said.get(op) ?? itemPlan.said.get(op) ?? await slowStep(c, op));
  }
  return { undid: row.text, result: said };
}
