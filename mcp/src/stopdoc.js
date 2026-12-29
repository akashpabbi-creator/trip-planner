// Shared by import_plan and the backup tools: one stop as the plan describes it -> one item document, plus how to get there.
import { CATEGORIES, ideaDoc, str, num } from "./tools.js";
import { hhmm } from "./control.js";

export const MODES = ["walk", "transit", "bus", "train", "car", "rental", "taxi", "bike", "ferry", "flight"];
const MAPS = /^https:\/\/(www\.google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl\/maps)/i;
export function travelDoc(p, old = {}) {
  if (!MODES.includes(p.mode)) throw new Error(`mode must be one of: ${MODES.join(", ")}.`);
  const t = { ...old, mode: p.mode, auto: false };
  if (p.minutes !== undefined) t.minutes = Math.min(1440, Math.round(num(p.minutes)));
  if (p.cost !== undefined) t.cost = num(p.cost);
  if (p.notes !== undefined) t.notes = str(p.notes, 160);
  if (p.fromPrevDay !== undefined) { if (p.fromPrevDay) t.fromPrevDay = true; else delete t.fromPrevDay; }
  return Object.fromEntries(Object.keys(t).sort().map((k) => [k, t[k]])); // stored in sorted key order so a repeat import compares equal
}
export const TRAVEL_PROPS = {
  mode: { type: "string", enum: MODES, description: "How they get to this stop: walk, transit (metro/tram/public transport), bus, train, car (own), rental (hired car), taxi (taxi or ride-share), bike (bike/scooter), ferry, flight." },
  minutes: { type: "integer", description: "Door-to-door minutes for this leg." },
  cost: { type: "number", description: "Fare for the two of them, in the trip's currency." },
  notes: { type: "string", description: "Short, e.g. \"line 2 to Termini, then walk 5 min\"." },
  fromPrevDay: { type: "boolean", description: "True on the first stop of a day when the leg starts from where they stayed (hotel) or the day before." },
};

export function stopDoc(p, c, warn, where) {
  const q = p.rest ? { title: "Rest & recharge", category: "other", durationMin: 90, ...p } : p;
  if (q.category && !CATEGORIES.includes(q.category)) q.category = undefined;
  const d = ideaDoc(q, c);
  const lat = Number(p.lat), lng = Number(p.lng);
  const pinned = p.lat != null && p.lng != null && p.lat !== "" && p.lng !== "" && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  if (!pinned) { delete d.data.lat; delete d.data.lng; if (p.lat != null || p.lng != null) warn.push(`${where}: “${d.data.title}” has coordinates that don't make sense, so it was kept without a pin.`); }
  if (p.mapsUrl) { if (MAPS.test(str(p.mapsUrl, 500))) d.data.mapsUrl = str(p.mapsUrl, 500); else warn.push(`${where}: the map link for “${d.data.title}” isn't a Google Maps link, so it was left out.`); }
  if (p.placeId) d.data.placeId = str(p.placeId, 200);
  if (p.rest) d.data.rest = true;
  if (p.time !== undefined && p.time !== "" && p.time !== null && !hhmm(p.time)) warn.push(`${where}: “${d.data.title}” has “${p.time}” as its time, which isn't HH:MM, so it was left without a fixed time.`);
  if (hhmm(p.time)) d.data.time = hhmm(p.time);
  return { ...d, pinned: !!d.data.lat || d.data.lat === 0, explicit: { time: hhmm(p.time), durationMin: p.durationMin != null && p.durationMin !== "" ? Math.min(900, Math.max(5, Math.round(num(p.durationMin)) || 60)) : undefined, cost: p.cost != null && p.cost !== "" ? num(p.cost) : undefined } };
}
