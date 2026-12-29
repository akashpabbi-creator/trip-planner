// MCP tools. Every tool runs as the signed-in user, so the Firestore rules still apply.
// Job 1: read tools. Job 2: capture tools (Ideas only, plus Kit to-dos and trip notes) and undo.
import { matchTrip, tripSummary, tripView, dayView, stop, ideasOf, onDay, memberNameOf, isBackup, inBackupDay } from "./view.js";
import { newId, record, stamp, undo } from "./undo.js";
import { findDup, mergePatch } from "./dedupe.js";
import { currentWeather } from "./outside.js";

export const TRIP = { type: "string", description: "Trip name, destination, start date (YYYY-MM-DD) or id. Optional when there is only one trip." };
export const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
export const writes = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
export const CATEGORIES = ["sight", "activity", "food", "stay", "shopping", "nature", "transport", "other"];
export const sameTitle = (a, b) => { const n = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim(); return !!n(a) && n(a) === n(b); };
export const str = (v, max) => (v == null ? "" : String(v).trim().slice(0, max));
export const num = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 && v !== "" && v !== null ? Number(v) : 0);
const BOOK = /\bbook(ing)?\b|reserv|tickets?\b|pre-?book/i;

// One Ideas card in the same shape the app writes for a saved link, so it behaves like one the couple saved themselves.
export function ideaDoc(p, c) {
  const title = str(p.title, 140);
  if (!title) throw new Error("Each idea needs a title.");
  const url = /^https?:\/\//i.test(str(p.url, 2000)) ? str(p.url, 2000) : "";
  const tips = (Array.isArray(p.tips) ? p.tips : []).map((t) => str(t, 200)).filter(Boolean).slice(0, 6);
  const notes = [str(p.notes, 600), ...tips.map((t) => "Tip: " + t), p.source ? "Source: " + str(p.source, 120) : ""].filter(Boolean).join(" · ").slice(0, 1200);
  const category = CATEGORIES.includes(p.category) ? p.category : "sight";
  const veg = category === "food" ? ({ yes: "yes", some: "yes", no: "no" })[String(p.veg || "").toLowerCase()] : undefined;
  const hasPin = Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng)) && p.lat !== null && p.lng !== null && p.lat !== "" && p.lng !== "";
  return {
    tips,
    data: {
      title, description: str(p.description, 600), image: "", siteName: "", location: str(p.location, 200),
      ...(hasPin ? { lat: Number(p.lat), lng: Number(p.lng) } : {}),
      url, category, dayId: null, order: 0, time: "", durationMin: Math.min(600, num(p.durationMin) || 60), cost: num(p.cost),
      mustDo: false, notes, bestTime: str(p.bestTime, 40),
      ...(veg ? { veg, vegSource: c.client.toLowerCase() } : {}), ...(veg && p.vegNote ? { vegNote: str(p.vegNote, 120) } : {}),
      via: c.client, fromLink: !!url, addedBy: c.email, addedByName: c.name || c.email.split("@")[0], addedAt: Date.now(), ...stamp(c),
    },
  };
}

export const IDEA_PROPS = {
  title: { type: "string", description: "Name of the place or thing, as people would search for it." },
  category: { type: "string", enum: CATEGORIES },
  location: { type: "string", description: "Address, area or town. Include the town so it can be found on the map." },
  description: { type: "string", description: "One or two sentences on what it is and why it is worth going." },
  notes: { type: "string", description: "Practical details: opening hours, price, how to get there." },
  tips: { type: "array", items: { type: "string" }, description: "Actionable tips from the source, one each: \"book 2 days ahead\", \"go before 9am\", \"closed Mondays\". A booking tip also adds a to-do to the trip's Kit." },
  url: { type: "string", description: "Link to the post, page or map the idea came from." },
  source: { type: "string", description: "Where this came from, e.g. \"Instagram reel by @foodie\" or \"screenshot from the user\"." },
  cost: { type: "number", description: "Rough cost for the two of them in the trip's currency; omit if unknown." },
  durationMin: { type: "integer" },
  bestTime: { type: "string", description: "morning, lunch, afternoon, sunset, evening ..." },
  veg: { type: "string", enum: ["yes", "some", "no", "unknown"], description: "Food only: does it have vegetarian, vegan or egg options? Say unknown if you haven't checked." },
  vegNote: { type: "string", description: "Short evidence, e.g. \"separate veg menu\"." },
  lat: { type: "number" }, lng: { type: "number" },
};

// Weather right now at the destination, looked up live (not stored) and remembered for ten minutes so repeated reads stay quick.
const wxCache = new Map();
async function weatherNow(env, trip) {
  const key = trip.id + "|" + (trip.destination || "");
  const hit = wxCache.get(key);
  if (hit && Date.now() - hit.at < 600000) return hit.v;
  const v = await currentWeather(env, trip);
  if (v) wxCache.set(key, { at: Date.now(), v });
  return v;
}

export const TOOLS = [
  {
    name: "whoami",
    description: "Which account this connector is signed in as, and what it can reach. Call first to confirm the connection.",
    inputSchema: { type: "object", properties: {} },
    async run(_a, c) {
      const trips = await c.fs.tripsFor(c.email);
      return { email: c.email, name: c.name || undefined, aiUser: true, trips: trips.length };
    },
  },
  {
    name: "list_trips",
    description: "List the trips this account is a member of (name, destination, dates, number of days). Use to find the right trip before reading or changing one.",
    inputSchema: { type: "object", properties: {} },
    async run(_a, c) {
      return (await c.fs.tripsFor(c.email)).map(tripSummary);
    },
  },
  {
    name: "get_trip",
    description: "One trip in full: dates, travellers, a one-line overview of every day with its weather (forecast, or kind typical = the same dates last year), how many ideas are waiting, bookings, shared trip notes, extras, checklist, and driveFolder (the trip's Google Drive folder: save the Trip Sheet PDF and any notes there, by its id, when it is set), the weather right now at the destination (weatherNow), the Settings (prefs) and food/style notes (profile), and members. Use get_day for the stops of a day.",
    inputSchema: { type: "object", properties: { trip: TRIP } },
    async run(a, c) {
      const trip = matchTrip(await c.fs.tripsFor(c.email), a.trip);
      const view = tripView(trip, await c.fs.items(trip.id));
      const now = await weatherNow(c.env, trip);
      return now ? { ...view, weatherNow: now } : view;
    },
  },
  {
    name: "get_day",
    description: "The stops on one day in order, with start times, categories, locations, vegetarian notes and who added each, the day's weather (forecast or typical, with sunset), `startInGoogleMaps` (the day as one Google Maps route, done stops and backups skipped) and, on every stop, a Google Maps `directions` link in that leg's mode. Day 1 is the first day. Pass day 0 or \"ideas\" for the Ideas list (saved places not yet on a day).",
    inputSchema: { type: "object", properties: { trip: TRIP, day: { type: ["integer", "string"], description: "Day number from 1, or 0 / \"ideas\" for Ideas." } }, required: ["day"] },
    async run(a, c) {
      const trip = matchTrip(await c.fs.tripsFor(c.email), a.trip);
      const items = await c.fs.items(trip.id);
      const nameOf = memberNameOf(trip);
      if (a.day === 0 || String(a.day).toLowerCase() === "ideas" || a.day === "0") {
        return { ideas: ideasOf(trip, items).slice(0, 100).map((it) => stop(trip, it, nameOf)) };
      }
      const n = Number(a.day);
      if (!Number.isInteger(n) || n < 1 || n > trip.days.length) throw new Error(`Day must be 1 to ${trip.days.length}.`);
      return dayView(trip, items, n - 1, nameOf);
    },
  },
  {
    name: "search_items",
    description: "Find saved places and stops by words in the title, location, notes or description, optionally limited to a category (sight, activity, food, stay, shopping, nature, transport, other) or a day. Searches the days and Ideas. Use before adding something, to avoid duplicates.",
    inputSchema: { type: "object", properties: {
      trip: TRIP, query: { type: "string", description: "Words to look for. Empty lists everything that matches the other filters." },
      category: { type: "string" }, day: { type: ["integer", "string"], description: "Day number from 1, or \"ideas\"." },
    } },
    async run(a, c) {
      const trip = matchTrip(await c.fs.tripsFor(c.email), a.trip);
      const nameOf = memberNameOf(trip);
      const q = String(a.query || "").toLowerCase().split(/\s+/).filter(Boolean);
      const out = [];
      const all = await c.fs.items(trip.id);
      for (const it of all) {
        const d = onDay(trip, it);
        if (a.category && it.category !== a.category) continue;
        const where = d >= 0 ? `day ${d + 1}` : inBackupDay(trip, it) ? "backup day" : isBackup(trip, all, it) ? "backup" : "ideas";
        if (a.day !== undefined && a.day !== "") {
          if (String(a.day).toLowerCase() === "ideas" ? where !== "ideas" : d !== Number(a.day) - 1) continue;
        }
        const hay = [it.title, it.location, it.notes, it.description].join(" ").toLowerCase();
        if (!q.every((w) => hay.includes(w))) continue;
        out.push({ ...stop(trip, it, nameOf), where });
        if (out.length >= 50) break;
      }
      return out;
    },
  },
  {
    name: "list_ideas",
    description: "Show the Ideas list: saved places not yet on a day, newest first, optionally limited to a category or words. Same list as get_day with day 0. In Claude it appears as a row of cards with an Add to day button.",
    inputSchema: { type: "object", properties: { trip: TRIP, category: { type: "string", description: "sight, activity, food, stay, shopping, nature, transport or other." }, query: { type: "string", description: "Words to look for in the title, location or notes." } } },
    async run(a, c) {
      const trip = matchTrip(await c.fs.tripsFor(c.email), a.trip);
      const nameOf = memberNameOf(trip);
      const q = String(a.query || "").toLowerCase().split(/\s+/).filter(Boolean);
      const hits = ideasOf(trip, await c.fs.items(trip.id)).filter((it) => (!a.category || it.category === a.category) && q.every((w) => [it.title, it.location, it.notes, it.description].join(" ").toLowerCase().includes(w)));
      return { ideas: hits.slice(0, 100).map((it) => stop(trip, it, nameOf)) };
    },
  },
  {
    name: "recent_activity",
    description: "The trip's activity log, newest first: who added, moved or changed what, including changes made through this connector. Entries with undoable true can be reversed with undo_change.",
    inputSchema: { type: "object", properties: { trip: TRIP, limit: { type: "integer", description: "How many entries (default 20, max 100)." } } },
    async run(a, c) {
      const trip = matchTrip(await c.fs.tripsFor(c.email), a.trip);
      const rows = await c.fs.activity(trip.id, Math.min(100, Math.max(1, Number(a.limit) || 20)));
      return rows.map((r) => ({ id: r.id, at: new Date(r.at).toISOString(), by: r.byName || r.by, text: r.text, ...(r.undo && !r.undone ? { undoable: true } : {}) }));
    },
  },
].map((t) => ({ annotations: readOnly, ...t }));

async function saveIdeas(a, c) {
  const trip = matchTrip(await c.fs.tripsFor(c.email), a.trip);
  const list = Array.isArray(a.ideas) ? a.ideas.slice(0, 20) : [];
  if (!list.length) throw new Error("Pass at least one idea.");
  const have = await c.fs.items(trip.id);
  const results = [], made = [], merged = [], ops = [], todos = [];
  const b = c.fs.batch();
  const creates = new Map(); // id -> the document about to be created (a repeat of a place in this same call is merged into it)
  for (const p of list) {
    let d;
    try { d = ideaDoc(p, c); } catch (e) { results.push({ title: str(p?.title, 80), status: "skipped", why: e.message }); continue; }
    const dup = findDup([...have, ...made], d.data);
    if (dup) {
      const day = onDay(trip, dup);
      const patch = mergePatch(dup, d.data);
      const keys = Object.keys(patch);
      if (keys.length) {
        if (creates.has(dup.id)) Object.assign(creates.get(dup.id), patch); // not saved yet: just fill in the new card
        else {
          const before = Object.fromEntries(keys.map((k) => [k, dup[k] ?? null]));
          b.patch(`trips/${trip.id}/items/${dup.id}`, { ...patch, ...stamp(c) });
          ops.push({ op: "patchItem", id: dup.id, before, after: patch });
          merged.push({ id: dup.id, title: dup.title });
        }
        Object.assign(dup, patch);
      }
      results.push({ title: d.data.title, status: keys.length ? "already saved, merged the new details" : "already saved", saved_as: dup.title, where: day >= 0 ? `day ${day + 1}` : "ideas", ...(keys.length ? { added: keys } : {}) });
      if (d.tips.some((t) => BOOK.test(t)) || BOOK.test(d.data.notes)) todos.push(`Book ${dup.title}`);
      continue;
    }
    const id = newId();
    creates.set(id, d.data);
    made.push({ id, ...d.data });
    ops.push({ op: "deleteItem", id });
    results.push({ title: d.data.title, status: "saved to ideas", id });
    if (d.tips.some((t) => BOOK.test(t)) || BOOK.test(d.data.notes)) todos.push(`Book ${d.data.title}`);
  }
  for (const [id, data] of creates) b.create(`trips/${trip.id}/items/${id}`, data);
  // Booking to-dos for the Kit list, worked out from the trip as read (the commit fails, and everything is read again, if it has changed since).
  const kitIds = [];
  let checklist = null;
  if (todos.length) {
    const l = [...(trip.checklist || [])];
    const seen = new Set(l.map((x) => x.group + "|" + String(x.text).trim().toLowerCase()));
    for (const t of todos) {
      if (seen.has("todo|" + t.toLowerCase())) continue;
      seen.add("todo|" + t.toLowerCase());
      const id = newId();
      kitIds.push(id);
      l.push({ id, text: t, group: "todo", who: "", done: false, doneBy: "", at: Date.now(), auto: true, by: c.email });
    }
    if (kitIds.length) { checklist = l; ops.push({ op: "removeListed", field: "checklist", ids: kitIds }); }
  }
  const kit = kitIds.length;
  if (!(made.length || merged.length || kit)) return { trip: trip.name, saved: 0, results };
  const mtext = merged.length ? `added new details to ${merged.slice(0, 3).map((m) => "“" + m.title + "”").join(", ")}${merged.length > 3 ? ", …" : ""} (already saved)` : "";
  const text = !made.length ? mtext : (made.length === 1 ? `added “${made[0].title}” to ideas` : `added ${made.length} ideas (${made.slice(0, 3).map((m) => "“" + m.title + "”").join(", ")}${made.length > 3 ? ", …" : ""})`) + (mtext ? " and " + mtext : "");
  const todoText = kit ? `${kit} booking to-do${kit > 1 ? "s" : ""}` : "";
  const entry = await record(c, trip.id, [text, todoText].filter(Boolean).join(" and "), ops, b);
  b.patchIf(`trips/${trip.id}`, { ...(checklist ? { checklist } : {}), ...stamp(c) }, trip.updateTime);
  await b.commit();
  return { trip: trip.name, saved: made.length, kitTodos: kit, results, undoWith: { tool: "undo_change", entry } };
}

const WRITE_TOOLS = [
  {
    name: "save_ideas",
    description: "Save places or things the user shared (a screenshot, an Instagram or Maps link, a reel, a chat, a list of tips) to the trip's IDEAS. Ideas are never put on a day; the user moves them there. Read the shared material yourself, pull out each real place with its details, and pass them here (up to 20 at once). Check search_items first if the place may already be saved; a place that is already saved (same name, ignoring accents and case, or a pin on the same spot) is not added twice: its new tips, links and details are merged into the existing card. Put each actionable tip in `tips`.",
    inputSchema: { type: "object", properties: { trip: TRIP, ideas: { type: "array", minItems: 1, maxItems: 20, items: { type: "object", properties: IDEA_PROPS, required: ["title"] } } }, required: ["ideas"] },
    async run(a, c) {
      // One commit holds the ideas, the merged details, the booking to-dos, the Activity entry and the trip stamp, so a failure
      // can never leave ideas saved without their Undo. If the trip was saved by someone else meanwhile, it is all read again once.
      for (let tries = 0; ; tries++) {
        try { return await saveIdeas(a, c); }
        catch (e) {
          if (tries || !(e?.status === 409 || e?.code === "FAILED_PRECONDITION" || e?.code === "ABORTED")) throw e;
        }
      }
    },
  },
  {
    name: "add_trip_note",
    description: "Add a note to the trip's shared Trip notes (Kit tab): a wish, a reminder or a remark from the user that is not a specific place, e.g. \"Sanj wants a slow morning on day 3\". Use save_ideas for places.",
    inputSchema: { type: "object", properties: { trip: TRIP, text: { type: "string", description: "The note, one or two sentences." } }, required: ["text"] },
    async run(a, c) {
      const trip = matchTrip(await c.fs.tripsFor(c.email), a.trip);
      const text = str(a.text, 1000);
      if (!text) throw new Error("The note is empty.");
      const id = newId();
      let added = false;
      await c.fs.txTrip(trip.id, (cur) => {
        const notes = [...(cur.tripNotes || [])];
        added = false;
        if (notes.length >= 100 || notes.some((n) => n.text.trim().toLowerCase() === text.toLowerCase())) return null;
        notes.push({ id, text, by: c.email, byName: c.client, at: Date.now(), done: false });
        added = true;
        return { tripNotes: notes, ...stamp(c) };
      });
      if (!added) return { trip: trip.name, saved: false, why: "The same note is already there (or the list is full)." };
      const entry = await record(c, trip.id, `added a trip note: ${text.slice(0, 80)}`, [{ op: "removeListed", field: "tripNotes", ids: [id] }]);
      return { trip: trip.name, saved: true, undoWith: { tool: "undo_change", entry } };
    },
  },
  {
    name: "undo_change",
    description: "Undo a change made through this connector. With no entry it reverses the newest change that can still be undone; pass an entry id from recent_activity or from a tool's undoWith to pick one. Say what you are undoing before you call it.",
    inputSchema: { type: "object", properties: { trip: TRIP, entry: { type: "string", description: "Activity entry id. Optional." } } },
    async run(a, c) {
      const trip = matchTrip(await c.fs.tripsFor(c.email), a.trip);
      return undo(c, trip, a.entry ? String(a.entry) : "");
    },
  },
].map((t) => ({ annotations: writes, ...t }));

TOOLS.push(...WRITE_TOOLS);

export const byName = Object.fromEntries(TOOLS.map((t) => [t.name, t]));
