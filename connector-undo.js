// Undo for changes made through the Trips connector (Claude or Gemini), from the Recent changes screen.
// The connector (mcp/src/undo.js) writes each change as an activity entry with `undo`: a JSON list of inverse steps. This module
// runs the same steps with the app's own store, so a change made in Claude can be taken back here. Keep the two in step:
// when mcp/src/undo.js gets a new op, add it to run() below (or to UNSUPPORTED if the app should not do it).
let ctx;
const UNSUPPORTED = new Set(["deleteTrip"]); // removing a whole trip stays in Claude
const canon = (v) => JSON.stringify(v ?? null, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));
const same = (a, b) => canon(a) === canon(b); // key order doesn't matter
const LISTS = { checklist: "the Kit list", tripNotes: "trip notes", bookings: "bookings", extras: "the budget extras" };
let busy = false;
// Undo steps come from the activity feed, which any member can write to, so they are never trusted: only these trip fields and lists
// can be restored (owner, members, join and the like never can). Keep in step with mcp/src/undo.js.
const SAFE_FIELDS = new Set(["days", "backupDays", "name", "destination", "startDate", "currency", "budget", "prefs", "profile", "coverUrl", "coverPick", "coverIdx", "driveFolder"]);
const SAFE_LISTS = new Set(["checklist", "tripNotes", "bookings", "extras", "papers"]);
const NO = "That change can't be undone here (its undo steps are not ones the connector writes).";
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
export function checkOps(ops) {
  if (!Array.isArray(ops) || !ops.every(isObj)) throw new Error(NO);
  const hasJoin = ops.some((o) => o.op === "deleteJoin");
  for (const op of ops) {
    if (op.op === "restoreFields") {
      if (!isObj(op.before) || !isObj(op.after)) throw new Error(NO);
      const ks = [...Object.keys(op.before), ...Object.keys(op.after)];
      if (hasJoin && ks.length && ks.every((k) => k === "join")) continue; // older invite entries: deleteJoin does the work
      if (!ks.length || !ks.every((k) => SAFE_FIELDS.has(k))) throw new Error(NO);
    } else if (op.op === "patchListed" || op.op === "removeListed" || op.op === "reinsertListed") {
      if (!SAFE_LISTS.has(op.field)) throw new Error(NO);
      if (op.op === "patchListed" && (!isObj(op.before) || !isObj(op.after) || [...Object.keys(op.before), ...Object.keys(op.after)].includes("id"))) throw new Error(NO);
    } else if (op.op === "deleteJoin") {
      if (typeof op.code !== "string") throw new Error(NO);
    }
  }
}

const opsOf = (a) => { try { return JSON.parse(a.undo); } catch { return null; } };
// Only Akash (the account with the connector) gets the button, and only for entries the app knows how to take back.
export function canUndo(a) {
  if (!ctx?.S.aiUser || !a.undo || a.undone) return false;
  const ops = opsOf(a);
  return !!ops?.length && !ops.some((o) => UNSUPPORTED.has(o.op));
}
const fromConnector = (a) => !!a.via; // any client name the connector wrote (Claude, Gemini, or its "AI connector" fallback)
export function rowHtml(a, plain) {
  const { esc } = ctx, S = ctx.S;
  const who = S.aiUser && fromConnector(a) ? a.byName || a.via : ctx.who(a.by);
  const badge = a.undone ? ` <span class="tag undone">Undone</span>` : "";
  const btn = canUndo(a) ? ` <button type="button" class="btn-s act-undo" data-action="undoEntry" data-id="${esc(a.id)}">Undo</button>` : "";
  return `<li><span class="f-time">${new Date(a.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</span><span class="f-who">${esc(who)}</span> ${esc(plain(a.text))}${badge}${btn}</li>`;
}

// Plays every step on copies first. Nothing is written unless all of them pass, then one batch writes the result (and marks the
// entry undone), so a guard that fails halfway can't leave the plan half undone, and several steps on one stop can't trip over
// a write that hasn't shown up yet.
function plan(ops) {
  const { S } = ctx;
  const trip = structuredClone(S.trip), touched = new Set(), joins = [];
  const items = new Map(S.items.map((i) => [i.id, structuredClone(i)]));
  const sets = {}, updates = {}, deletes = new Set(); // full docs to write / field patches / ids to remove
  const patchItem = (id, fields) => {
    Object.assign(items.get(id), fields);
    if (sets[id]) Object.assign(sets[id], fields); else updates[id] = { ...(updates[id] || {}), ...fields };
  };
  const listOf = (f) => (Array.isArray(trip[f]) ? trip[f] : []);
  const setList = (f, list) => { trip[f] = list; touched.add(f); };
  for (const op of ops) {
    if (op.op === "deleteItem") {
      const it = items.get(op.id);
      if (!it) continue;
      if (!op.force && trip.days.some((d) => d.id === it.dayId)) throw new Error(`“${it.title}” has since been put on a day, so nothing was undone. Remove it from that day yourself.`);
      items.delete(op.id); delete sets[op.id]; delete updates[op.id]; deletes.add(op.id);
    } else if (op.op === "removeListed") {
      setList(op.field, listOf(op.field).filter((x) => !op.ids.includes(x.id)));
    } else if (op.op === "reinsertListed") {
      const list = [...listOf(op.field)];
      for (const e of [...op.entries].sort((x, y) => x.at - y.at)) if (!list.some((x) => x.id === e.item.id)) list.splice(Math.min(e.at, list.length), 0, e.item);
      setList(op.field, list);
    } else if (op.op === "patchListed") {
      const list = [...listOf(op.field)], i = list.findIndex((x) => x.id === op.id);
      if (i < 0) throw new Error(`That entry in ${LISTS[op.field] || op.field} has since been removed, so nothing was undone.`);
      for (const k of Object.keys(op.after)) if (!same(list[i][k], op.after[k])) throw new Error(`“${list[i].title || list[i].text || list[i].label || op.id}” has been changed since, so nothing was undone.`);
      list[i] = { ...list[i], ...op.before };
      setList(op.field, list);
    } else if (op.op === "restoreItem") {
      if (!items.has(op.id)) { items.set(op.id, { id: op.id, ...op.data }); sets[op.id] = { ...op.data }; deletes.delete(op.id); }
    } else if (op.op === "patchItem") {
      const it = items.get(op.id);
      if (!it) throw new Error("That place has since been removed, so nothing was undone.");
      for (const k of Object.keys(op.after)) if (!same(it[k], op.after[k])) throw new Error(`“${it.title}” has been changed since, so nothing was undone.`);
      patchItem(op.id, op.before);
    } else if (op.op === "restoreFields") {
      if (Object.keys(op.before).concat(Object.keys(op.after)).every((k) => k === "join")) continue; // older invite entries: deleteJoin below
      for (const k of Object.keys(op.after)) if (!same(trip[k], op.after[k])) throw new Error(`The trip's ${k} has been changed since, so nothing was undone.`);
      for (const k of Object.keys(op.before)) { trip[k] = op.before[k]; touched.add(k); }
    } else if (op.op === "deleteJoin") {
      // only the trip's own invite: its document is removed after the batch (below), and the trip stops pointing at it
      if (op.code === trip.join?.code) { trip.join = null; touched.add("join"); joins.push(op.code); }
    } else throw new Error("That change can't be undone here. Ask Claude to undo it.");
  }
  const patch = Object.fromEntries([...touched].map((k) => [k, trip[k]]));
  return { patch, sets, updates, deletes: [...deletes], joins, before: S.trip };
}

// Takes one entry back, all or nothing.
export async function undoEntry(id) {
  const { S } = ctx, a = S.activity.find((x) => x.id === id);
  if (!a || busy || !canUndo(a)) return;
  busy = true;
  const tripId = S.tripId, me = ctx.stampMe(); // fixed now: leaving the trip mid-undo must not redirect the writes
  try {
    const ops0 = opsOf(a);
    checkOps(ops0);
    if (ops0.some((o) => o.op === "restoreFields" && Object.keys(o.before).concat(Object.keys(o.after)).every((k) => k === "join")) && !ops0.some((o) => o.op === "deleteJoin")) throw new Error(NO);
    const ops = ops0.reverse(), w = plan(ops);
    for (const k of Object.keys(w.updates)) w.updates[k] = { ...w.updates[k], ...me };
    for (const k of Object.keys(w.sets)) w.sets[k] = { ...w.sets[k], ...me };
    await S.store.applyUndo(tripId, { trip: Object.keys(w.patch).length ? { ...w.patch, ...me } : null, ...w, before: structuredClone(w.before), activityId: a.id });
    for (const code of w.joins) await S.store.deleteJoin(code).catch(() => {});
    await S.store.log(tripId, { at: Date.now(), by: me.updatedBy, byName: me.updatedByName, text: `undid: ${a.text}` });
    ctx.toast("Undone.");
  } catch (e) {
    console.warn("undoEntry", e);
    ctx.toast(/nothing was undone|can't be undone/.test(e.message) ? e.message : "Couldn't undo that. Check your connection and try again.", 6000);
  } finally {
    busy = false;
    ctx.render();
  }
}

export function init(c) {
  ctx = c;
  document.head.append(Object.assign(document.createElement("style"), { id: "css-connector-undo", textContent: `
.feed li .act-undo { margin-left: 6px; padding: 2px 10px; min-height: 28px; }
@media (pointer: coarse) { .feed li .act-undo { min-height: 44px; min-width: 56px; } }
.feed .tag.undone { margin-left: 6px; }` }));
  ctx.action("undoEntry", async (b) => { b.disabled = true; await undoEntry(b.dataset.id); });
}
