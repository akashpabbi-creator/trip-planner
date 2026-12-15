// Job 1 of the full-control plan: put a whole checked plan into the trip in ONE call (import_plan), run several edits as one
// (apply_changes) and say how to get to a stop (set_travel). Everything applies at once as ONE Activity entry and ONE undo_change.
// Nothing is written until the whole call has worked: the writes are collected and sent to Firestore in a single atomic commit,
// which also keeps the number of requests small (the Worker's free plan allows few per call).
import { LEDGER_TOOLS } from "./ledger.js";
import { matchTrip, onDay, isBackup } from "./view.js";
import { newId, record, stamp } from "./undo.js";
import { findDup, mergePatch } from "./dedupe.js";
import { TRIP, writes, CATEGORIES, IDEA_PROPS, ideaDoc, str, num, sameTitle } from "./tools.js";
import { MODES, travelDoc, TRAVEL_PROPS, stopDoc } from "./stopdoc.js";
import { BACKUPS, BACKUP_DAY_PROPS, attachBackup, upsertBackupDay } from "./backups.js";
import { CONTROL, refuseBackup, dayIndex, findItem, dayItemsOf, warnFor, setOrder, patchItem, dayTag, hhmm, tripWarnings } from "./control.js";

const MAX_DAYS = 14, MAX_STOPS = 12, MAX_IDEAS = 40, MAX_OPS = 25, MAX_WRITES = 480;
const BOOK = /\bbook(ing)?\b|reserv|tickets?\b|pre-?book/i;

/* ------------------------------------------------------------ staged Firestore: collect writes, send them once */
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export async function stageFor(c, tripRef) {
  const trips = await c.fs.tripsFor(c.email);
  const trip = matchTrip(trips, tripRef);
  const items = await c.fs.items(trip.id);
  const log = []; // { kind: create|patch|remove, path, data }
  const apply = (path, data) => { if (path === `trips/${trip.id}`) Object.assign(trip, data); };
  const fs = {
    tripsFor: async () => [trip],
    items: async () => items,
    get: (p) => c.fs.get(p),
    batch() {
      return {
        get size() { return log.length; },
        create(path, data) { log.push({ kind: "create", path, data }); },
        patch(path, data) { log.push({ kind: "patch", path, data }); apply(path, data); },
        remove(path) { log.push({ kind: "remove", path }); },
        async commit() {},
      };
    },
    patch: async (path, data) => { log.push({ kind: "patch", path, data }); apply(path, data); },
    txTrip: async (_id, fn) => {
      const patch = fn(JSON.parse(JSON.stringify(trip)));
      if (!patch) return null;
      log.push({ kind: "patch", path: `trips/${trip.id}`, data: patch });
      Object.assign(trip, patch);
      return patch;
    },
  };
  // Folds the log so each document is written once, then sends it as one atomic commit.
  const flush = async () => {
    const byPath = new Map();
    for (const w of log) {
      const cur = byPath.get(w.path);
      if (!cur) byPath.set(w.path, { ...w, data: w.data ? { ...w.data } : undefined });
      else if (w.kind === "remove") byPath.set(w.path, cur.kind === "create" ? { kind: "drop" } : { kind: "remove", path: w.path });
      else if (cur.kind === "remove" || cur.kind === "drop") throw new Error("Internal: wrote to a removed place.");
      else { cur.data = { ...cur.data, ...w.data }; if (w.kind === "create") cur.kind = "create"; }
    }
    const out = [...byPath.values()].filter((w) => w.kind !== "drop");
    if (out.length > MAX_WRITES) throw new Error(`That would change ${out.length} records at once (the limit is ${MAX_WRITES}). Split it into smaller calls.`);
    const b = c.fs.batch();
    for (const w of out) b[w.kind](w.path, ...(w.data ? [w.data] : []));
    await b.commit();
    return out.length;
  };
  return { trip, items, fs, log, flush };
}

/* ------------------------------------------------------------ set_travel */
const setTravel = {
  name: "set_travel",
  description: "Set how they get to a stop: mode of transport (walk, transit, bus, train, car, rental, taxi, bike, ferry, flight), minutes, fare and a note. It shows on the stop's \"Getting here\" leg in the app and counts in the day's timings and budget. Applies at once with Undo.",
  inputSchema: { type: "object", properties: { trip: TRIP, item: { type: "string", description: "The stop: its id or title." }, ...TRAVEL_PROPS }, required: ["item", "mode"] },
  async run(a, c) {
    const st = c.staged || (await stageFor(c, a.trip));
    const { trip, items } = st;
    const it = findItem(items, a.item, trip);
    const b = st.fs.batch(), ops = [];
    const travel = travelDoc(a, it.travel || {});
    if (!patchItem(b, c, trip, it, { travel }, ops)) return { trip: trip.name, changed: false, why: "That leg is already set that way." };
    const text = `set how to get to “${it.title}”: ${a.mode}${travel.minutes ? `, ${travel.minutes} min` : ""}`;
    if (c.collect) { c.collect.ops.push(...ops); c.collect.texts.push(text); return { trip: trip.name, item: it.title, travel }; }
    await st.flush();
    const entry = await record(c, trip.id, text, ops);
    await c.fs.patch(`trips/${trip.id}`, stamp(c));
    return { trip: trip.name, item: it.title, travel, undoWith: { tool: "undo_change", entry } };
  },
};

/* ------------------------------------------------------------ import_plan */
const STOP_PROPS = {
  item: { type: "string", description: "Optional: a place already in the trip (id or exact title) to move here. Otherwise places already in the trip are matched by name and map pin automatically." },
  ...IDEA_PROPS,
  mapsUrl: { type: "string", description: "Google Maps link to the exact place (https://www.google.com/maps/... or https://maps.app.goo.gl/...)." },
  placeId: { type: "string", description: "Google place id, if you have it." },
  time: { type: "string", description: "Fixed start time HH:MM. Leave out to let it follow the previous stop." },
  rest: { type: "boolean", description: "True for a rest or buffer block." },
  travel: { type: "object", properties: TRAVEL_PROPS, required: ["mode"], description: "How they get to this stop from the previous one (first stop: from the hotel, or the day before with fromPrevDay)." },
};

async function importPlan(a, c) {
  const days = Array.isArray(a.days) ? a.days : [];
  const bdays = Array.isArray(a.backupDays) ? a.backupDays : [];
  const ideas = Array.isArray(a.ideas) ? a.ideas : [];
  if (!days.length && !ideas.length && !bdays.length) throw new Error("Pass at least one day (or some ideas or backup days).");
  if (bdays.length > 5) throw new Error("At most 5 backup days per call.");
  if (days.length > MAX_DAYS) throw new Error(`At most ${MAX_DAYS} days per call. Send the rest in a second call.`);
  if (ideas.length > MAX_IDEAS) throw new Error(`At most ${MAX_IDEAS} ideas per call.`);
  for (const d of days) if ((Array.isArray(d.stops) ? d.stops.length : 0) > MAX_STOPS) throw new Error(`Day ${d.day} has ${d.stops.length} stops. At most ${MAX_STOPS} a day.`);
  const st = await stageFor(c, a.trip);
  const { trip, items } = st;
  const b = st.fs.batch(), ops = [], warn = [], unpinned = [], report = [];
  const named = new Set();
  let todosWanted = [];
  const tripBefore = { days: JSON.parse(JSON.stringify(trip.days)) };
  const dayEdits = JSON.parse(JSON.stringify(trip.days));
  let changes = 0;

  // Find the place already in the trip: explicit item, a rest block on the day, else same name / same spot.
  const match = (s, d, day) => {
    if (s.item) { const f = findItem(items, s.item, trip); refuseBackup(trip, items, f); return f; }
    if (s.rest) return items.find((x) => x.rest && x.dayId === day.id && (!s.title || sameTitle(x.title, s.title) || /rest/i.test(x.title))) || null;
    return findDup(items.filter((x) => !isBackup(trip, items, x)), d.data); // a backup is never "the same place" as a stop of the plan
  };

  for (const dd of days) {
    const di = dayIndex(trip, dd.day);
    if (named.has(di)) throw new Error(`Day ${dd.day} appears twice.`);
    named.add(di);
    const day = trip.days[di], where = `Day ${di + 1}`;
    const rep = { day: di + 1, added: [], moved: [], alreadyThere: [], updated: [], backups: [] };
    const stops = Array.isArray(dd.stops) ? dd.stops : [];
    // Day details
    const edit = dayEdits[di];
    if (dd.title !== undefined) edit.title = str(dd.title, 80);
    if (dd.base !== undefined) edit.base = str(dd.base, 80);
    if (dd.startTime !== undefined) edit.startTime = dd.startTime === "" ? "" : hhmm(dd.startTime);
    if (dd.notes !== undefined) edit.notes = str(dd.notes, 600);
    // Build the day's list: existing stops that stay (unless replace), then this plan's stops in order.
    let leftovers = dayItemsOf(items, day.id).map((i) => i.id);
    const fresh = []; // { it, isNew, s }
    const taken = new Set();
    const prepared = stops.map((s) => {
      const d = stopDoc(s, c, warn, where);
      return { s, d, hit: match(s, d, day) };
    });
    for (const p of prepared) if (p.hit) taken.add(p.hit.id);
    if (dd.replace) {
      const out = leftovers.filter((id) => !taken.has(id));
      if (out.length) { setOrder(b, c, trip, items, null, out, ops); rep.sentToIdeas = out.map((id) => items.find((x) => x.id === id).title); }
      leftovers = [];
    } else leftovers = leftovers.filter((id) => !taken.has(id));
    const list = [...leftovers];
    const creates = [];
    for (const p of prepared) {
      let it = p.hit;
      if (!it && !p.s.rest) { const twin = findDup(creates, p.d.data); if (twin) { rep.alreadyThere.push(twin.title + " (listed twice, kept once)"); continue; } }
      if (it && fresh.some((f) => f.it.id === it.id)) { rep.alreadyThere.push(it.title + " (listed twice, kept once)"); continue; }
      const tr = p.s.travel && typeof p.s.travel === "object" ? p.s.travel : null;
      const first = fresh.length === 0;
      let travel;
      if (tr) { try { travel = (old) => travelDoc({ ...tr, fromPrevDay: first ? tr.fromPrevDay : false }, old); travel({}); } catch (e) { warn.push(`${where}: how to get to “${p.d.data.title}” was skipped (${e.message})`); travel = null; } }
      if (it) {
        const from = onDay(trip, it);
        if (from === di) rep.alreadyThere.push(it.title);
        else rep.moved.push(from >= 0 ? `${it.title} (from day ${from + 1})` : `${it.title} (from Ideas)`);
        // fill gaps on the card and set only what the plan states
        const fill = mergePatch(it, p.d.data);
        if (p.d.data.mapsUrl && !it.mapsUrl) fill.mapsUrl = p.d.data.mapsUrl;
        if (p.d.data.placeId && !it.placeId) fill.placeId = p.d.data.placeId;
        const set = {};
        for (const [k, v] of Object.entries(p.d.explicit)) if (v !== undefined && v !== "" && !same(it[k], v)) set[k] = v;
        if (travel) set.travel = travel(it.travel || {});
        if (patchItem(b, c, trip, it, { ...fill, ...set }, ops) && from === di) rep.updated.push(it.title);
      } else {
        const id = newId();
        it = { id, ...p.d.data, dayId: day.id, order: 0, ...(travel ? { travel: travel({}) } : {}) };
        creates.push(it);
        items.push(it);
        rep.added.push(it.title);
      }
      const pos = Number.isInteger(p.s.position) ? Math.min(Math.max(1, p.s.position), list.length + 1) - 1 : list.length;
      list.splice(pos, 0, it.id);
      fresh.push({ it, s: p.s, d: p.d });
      if (!Number.isFinite(it.lat) && !it.rest) unpinned.push(`${where}: ${it.title}`);
      if (BOOK.test(p.d.data.notes || "") && !it.rest) todosWanted.push(`Book ${it.title}`);
    }
    // Written order: new places carry their order in the document itself, the rest are patched where it changed.
    for (const n of creates) n.order = list.indexOf(n.id);
    for (const n of creates) { b.create(`trips/${trip.id}/items/${n.id}`, (({ id, ...rest }) => rest)(n)); ops.push({ op: "deleteItem", id: n.id, force: true }); }
    setOrder(b, c, trip, items, day.id, list, ops);
    // Backups (plan B) of this day's stops: kept off the timeline, linked with backupFor. A repeat finds them and adds nothing.
    for (const f of fresh) {
      const bl = Array.isArray(f.s.backups) ? f.s.backups.slice(0, 3) : [];
      if (!bl.length || f.it.rest) { if (bl.length) warn.push(`${where}: a rest block can't have backups, so they were skipped.`); continue; }
      for (const bp of bl) {
        let r;
        try { r = attachBackup(b, c, trip, items, f.it, bp, ops, warn, where + " backup"); } catch (e) { warn.push(`${where}: a backup for “${f.it.title}” was skipped (${e.message})`); continue; }
        if (r.status === "skipped") warn.push(`${where}: ${r.msg}`);
        else rep.backups.push(`${r.it.title} (for ${f.it.title})${r.status === "already" ? " already" : ""}`);
      }
    }
    // close the gaps left on days we took stops from
    for (const p of prepared) if (p.hit) { /* handled below */ }
    report.push(rep);
  }
  // Gaps on source days that were not rebuilt
  for (let i = 0; i < trip.days.length; i++) if (!named.has(i)) {
    const rest = dayItemsOf(items, trip.days[i].id);
    if (rest.some((x, k) => (x.order || 0) !== k)) setOrder(b, c, trip, items, trip.days[i].id, rest.map((x) => x.id), ops);
  }

  // Whole plan-B days
  const cs = { ...c, fs: st.fs };
  const bdReport = [];
  for (const spec of bdays) {
    try {
      const r = await upsertBackupDay(b, cs, trip, items, spec, ops, warn);
      bdReport.push({ title: r.bd.title || r.bd.base, ...(r.created ? { created: true } : {}), ...(r.added.length ? { added: r.added } : {}), ...(r.already.length ? { alreadyThere: r.already } : {}) });
    } catch (e) { warn.push(`A backup day was skipped: ${e.message}`); }
  }

  // Ideas only (never put on a day)
  const ideaReport = { added: [], alreadyThere: [] };
  for (const p of ideas) {
    let d;
    try { d = stopDoc({ ...p, rest: false }, c, warn, "Ideas"); } catch (e) { warn.push(`An idea was skipped: ${e.message}`); continue; }
    const dup = findDup(items, d.data);
    if (dup) {
      const fill = mergePatch(dup, d.data);
      if (d.data.mapsUrl && !dup.mapsUrl) fill.mapsUrl = d.data.mapsUrl;
      if (d.data.placeId && !dup.placeId) fill.placeId = d.data.placeId;
      patchItem(b, c, trip, dup, fill, ops);
      ideaReport.alreadyThere.push(dup.title);
      continue;
    }
    const id = newId();
    const it = { id, ...d.data, dayId: null, order: 0 };
    items.push(it);
    b.create(`trips/${trip.id}/items/${id}`, d.data);
    ops.push({ op: "deleteItem", id, force: true });
    ideaReport.added.push(d.data.title);
    if (BOOK.test(d.data.notes || "")) todosWanted.push(`Book ${d.data.title}`);
  }

  // Trip-level fields: day details and booking to-dos, in one patch
  const tripPatch = {};
  if (!same(dayEdits, trip.days)) {
    tripPatch.days = dayEdits;
    ops.push({ op: "restoreFields", before: { days: tripBefore.days }, after: { days: dayEdits } });
  }
  const kitIds = [];
  if (todosWanted.length) {
    const list = [...(trip.checklist || [])];
    const seen = new Set(list.map((x) => x.group + "|" + String(x.text).trim().toLowerCase()));
    for (const t of todosWanted) {
      if (seen.has("todo|" + t.toLowerCase())) continue;
      seen.add("todo|" + t.toLowerCase());
      const id = newId(); kitIds.push(id);
      list.push({ id, text: t, group: "todo", who: "", done: false, doneBy: "", at: Date.now(), auto: true, by: c.email });
    }
    if (kitIds.length) { tripPatch.checklist = list; ops.push({ op: "removeListed", field: "checklist", ids: kitIds }); }
  }
  changes = ops.length;
  if (!changes) {
    return { trip: trip.name, changed: false, why: "Nothing changed: everything in this plan is already in the trip.", ...(unpinned.length ? { unpinned } : {}), ...(warn.length ? { warnings: warn } : {}) };
  }
  if (Object.keys(tripPatch).length) await st.fs.patch(`trips/${trip.id}`, { ...tripPatch, ...stamp(c) });
  else await st.fs.patch(`trips/${trip.id}`, stamp(c));
  await st.flush();
  const n = report.reduce((s, r) => s + r.added.length, 0) + ideaReport.added.length;
  const nb = report.reduce((s, r) => s + r.backups.filter((x) => !/ already$/.test(x)).length, 0) + bdReport.filter((x) => x.created || x.added).length;
  const mv = report.reduce((s, r) => s + r.moved.length, 0);
  const text = `imported a plan for ${[...named].map((i) => i + 1).sort((x, y) => x - y).map((i) => "day " + i).join(", ") || "Ideas"}: ${n} new place${n === 1 ? "" : "s"}${mv ? `, ${mv} moved` : ""}${nb ? `, ${nb} backup${nb === 1 ? "" : "s"}` : ""}`;
  const entry = await record(c, trip.id, text, ops);
  const warnings = [...new Set([...warnFor(trip, items, [...named]), ...warn])];
  return {
    trip: trip.name, changed: true,
    days: report.map((r) => Object.fromEntries(Object.entries(r).filter(([, v]) => !(Array.isArray(v) && !v.length)))),
    ...(bdReport.length ? { backupDays: bdReport } : {}),
    ...(ideas.length ? { ideas: Object.fromEntries(Object.entries(ideaReport).filter(([, v]) => v.length)) } : {}),
    ...(kitIds.length ? { kitTodos: kitIds.length } : {}),
    ...(unpinned.length ? { unpinned: { note: "Kept in the plan but without a map pin. Give lat/lng to pin them.", stops: unpinned } } : {}),
    ...(warnings.length ? { warnings } : {}),
    undoWith: { tool: "undo_change", entry },
  };
}

const BACKUP_PROPS = { ...IDEA_PROPS, item: { type: "string", description: "Optional: a place already in Ideas (id or exact title) to use as the backup." }, why: { type: "string", description: "Why / when to use it, e.g. \"if it rains\"." } };
const DAY_STOP_PROPS = { ...STOP_PROPS, backups: { type: "array", maxItems: 3, items: { type: "object", properties: BACKUP_PROPS }, description: "Plan B places for this stop (closed, full, rained out). They are NOT put on the day. A backup lunch spot goes here too." } };
const importTool = {
  name: "import_plan",
  description: "Put a whole checked itinerary, or part of one, into the trip in ONE call. Research and check the places first (Google Maps / Search: opening hours, vegetarian, vegan or egg options, exact pin, how to get there), then call this once. Each day lists its stops in order with lat/lng, a Google Maps link, time, duration, cost, notes and how to get there from the previous stop (travel.mode). Places already in the trip (same name or same spot) are moved or updated, never copied, so sending the same plan again changes nothing. Each stop may carry `backups` (a plan B kept off the day), and `backupDays` adds whole plan-B days; both are deduped on a repeat. Fills only the days named; replace true sends that day's old stops back to Ideas (nothing is deleted). `ideas` are saved to Ideas only. Applies at once as one change with one Undo. Stops without lat/lng are kept and listed as unpinned. Answers with what was added or moved per day and `warnings` (vegetarian options, rest block, too many sights): tell the user every one. Limits: 14 days, 12 stops a day, 40 ideas.",
  inputSchema: { type: "object", properties: { trip: TRIP,
    days: { type: "array", maxItems: MAX_DAYS, items: { type: "object", properties: {
      day: { type: "integer", description: "Day number from 1." }, title: { type: "string" }, base: { type: "string", description: "Where they sleep / base town for the day." },
      startTime: { type: "string", description: "HH:MM the day starts." }, notes: { type: "string" }, replace: { type: "boolean", description: "Send this day's old stops back to Ideas first. Default false." },
      stops: { type: "array", maxItems: MAX_STOPS, items: { type: "object", properties: DAY_STOP_PROPS } } }, required: ["day"] } },
    backupDays: { type: "array", maxItems: 5, items: { type: "object", properties: BACKUP_DAY_PROPS }, description: "Whole plan-B days (rain, closures), kept apart from the dated days; forDay says which day each is for. Same title = same backup day, so a repeat adds nothing." },
    ideas: { type: "array", maxItems: MAX_IDEAS, items: { type: "object", properties: STOP_PROPS, required: ["title"] }, description: "Places for the Ideas list only." },
  } },
  run: importPlan,
};

/* ------------------------------------------------------------ apply_changes */
const ALLOWED = () => Object.fromEntries([...CONTROL, ...BACKUPS, ...LEDGER_TOOLS, setTravel].filter((t) => !t.annotations?.readOnlyHint).map((t) => [t.name, t]));

const applyChanges = {
  name: "apply_changes",
  description: `Run up to ${MAX_OPS} edits in one call, in order, as ONE change with ONE Undo. Each operation names a write tool (plan_day, move_item, update_item, remove_item, update_day, add_day, remove_day, update_trip, add_booking, update_booking, remove_booking, add_expense, update_expense, remove_expense, add_extra, remove_extra, attach_document, remove_document, mark_to_book, add_todo, set_todo, remove_todo, set_trip_note, set_travel, add_backup, swap_backup, remove_backup, add_backup_day, swap_day, remove_backup_day) and its arguments (leave out "trip"). Later operations see the effect of earlier ones (add_day, then plan_day on the new day). If any operation fails, NOTHING is applied and the error says which one. Answers with the combined warnings.`,
  inputSchema: { type: "object", properties: { trip: TRIP, operations: { type: "array", minItems: 1, maxItems: MAX_OPS, items: { type: "object", properties: { tool: { type: "string" }, arguments: { type: "object" } }, required: ["tool"] } } }, required: ["operations"] },
  async run(a, c) {
    const opsIn = Array.isArray(a.operations) ? a.operations : [];
    if (!opsIn.length) throw new Error("Pass at least one operation.");
    if (opsIn.length > MAX_OPS) throw new Error(`At most ${MAX_OPS} operations per call.`);
    const allowed = ALLOWED();
    opsIn.forEach((o, i) => { if (!allowed[o?.tool]) throw new Error(`Operation ${i + 1}: “${o?.tool}” can't be used here. Use one of: ${Object.keys(allowed).join(", ")}.`); });
    const st = await stageFor(c, a.trip);
    const collect = { ops: [], texts: [] };
    const cc = { ...c, fs: st.fs, collect, staged: st };
    const results = [], warns = [];
    for (let i = 0; i < opsIn.length; i++) {
      const o = opsIn[i];
      try {
        const r = await allowed[o.tool].run({ ...(o.arguments || {}), trip: st.trip.id }, cc);
        results.push({ step: i + 1, tool: o.tool, ...(r && typeof r === "object" ? Object.fromEntries(Object.entries(r).filter(([k]) => !["trip", "warnings", "undoWith"].includes(k))) : {}) });
        if (r?.warnings) warns.push(...r.warnings);
      } catch (e) {
        throw new Error(`Operation ${i + 1} (${o.tool}) failed, so nothing was applied: ${e.message}`);
      }
    }
    if (!collect.ops.length) return { trip: st.trip.name, changed: false, why: "Nothing to change.", results };
    await st.fs.patch(`trips/${st.trip.id}`, stamp(c));
    await st.flush();
    const text = `${collect.texts.length === 1 ? collect.texts[0] : `made ${collect.texts.length} changes: ${collect.texts.slice(0, 3).join("; ")}${collect.texts.length > 3 ? "; …" : ""}`}`;
    const entry = await record(c, st.trip.id, text, collect.ops);
    const now = new Set(tripWarnings(st.trip, st.items));
    const warnings = [...new Set(warns)].filter((w) => now.has(w));
    return { trip: st.trip.name, changed: true, applied: collect.texts.length, results, ...(warnings.length ? { warnings } : {}), undoWith: { tool: "undo_change", entry } };
  },
};

export const IMPORT = [importTool, applyChanges, setTravel].map((t) => ({ annotations: writes, ...t }));
