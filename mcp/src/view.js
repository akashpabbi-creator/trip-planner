// Read-only views of a trip, shaped like the app's own plan snapshot (app.js planSnapshot) so Claude sees what the couple see.
const toMin = (h) => (/^\d{1,2}:\d{2}$/.test(h || "") ? +h.split(":")[0] * 60 + +h.split(":")[1] : null);
const fromMin = (m) => { m = ((m % 1440) + 1440) % 1440; return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`; };
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "" && v !== false));

export const dayDate = (trip, i) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trip.startDate || "")) return undefined;
  const d = new Date(trip.startDate + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + i);
  return d.toISOString().slice(0, 10);
};
export const onDay = (trip, it) => (trip.days || []).findIndex((d) => d.id === it.dayId);
// Backups (app backups.js): a backup stop has backupFor and dayId null; a backup day is trip.backupDays[i] and its stops carry dayId = its id.
export const backupDaysOf = (trip) => (Array.isArray(trip.backupDays) ? trip.backupDays : []);
export const inBackupDay = (trip, it) => !!it.dayId && backupDaysOf(trip).some((d) => d.id === it.dayId);
const dayKnown = (trip, id) => !!id && ((trip.days || []).some((d) => d.id === id) || backupDaysOf(trip).some((d) => d.id === id));
// Same rule as the app's isBackup: a backup only hides while its main stop is on a day (or in a backup day); an orphan counts as an Idea.
export function isBackup(trip, items, it) {
  if (!it) return false;
  if (inBackupDay(trip, it)) return true;
  if (!it.backupFor) return false;
  const main = items.find((x) => x.id === it.backupFor);
  return !!main && dayKnown(trip, main.dayId);
}
export const backupsOf = (items, mainId) => items.filter((x) => x.backupFor === mainId).sort((a, b) => (a.order || 0) - (b.order || 0) || (a.addedAt || 0) - (b.addedAt || 0));
export const ideasOf = (trip, items) => items.filter((it) => onDay(trip, it) < 0 && !isBackup(trip, items, it)).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));

// Times are wall-clock at the place (app local.js). trip.geo = { "<lat1>,<lng1>" | "q:<text>": { tz, cc, cur } }; we only read it, never convert.
const geoKey = (lat, lng) => `${Number(lat).toFixed(1)},${Number(lng).toFixed(1)}`;
const textKey = (s) => "q:" + String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
export function zoneOf(trip, it) {
  const g = trip.geo || {};
  if (it && Number.isFinite(it.lat) && Number.isFinite(it.lng) && g[geoKey(it.lat, it.lng)]?.tz) return g[geoKey(it.lat, it.lng)].tz;
  if (it?.location && g[textKey(it.location)]?.tz) return g[textKey(it.location)].tz;
  return undefined;
}

export function stop(trip, it, nameOf, items, dayZone) {
  const zone = zoneOf(trip, it);
  const bks = items ? backupsOf(items, it.id).map((b) => clean({ id: b.id, title: b.title, why: b.backupWhy, category: b.category, location: b.location })) : [];
  return clean({
    id: it.id, title: it.title, category: it.category, location: it.location, fixedTime: it.time, durationMin: it.durationMin,
    cost: it.cost, mustDo: it.mustDo, veg: it.veg, vegNote: it.vegNote, notes: it.notes, description: it.description, url: it.url,
    rating: it.rating, rest: it.rest,
    addedBy: it.suggestedBy ? (it.aiSource || it.siteName || "suggestion") : nameOf(it.addedBy),
    travelToHere: it.travel?.mode ? { mode: it.travel.mode, minutes: it.travel.minutes } : undefined,
    pinned: it.lat != null && it.lng != null ? true : undefined,
    done: it.done ? true : undefined,
    toBook: it.toBook?.deadline || it.toBook?.note ? clean({ deadline: it.toBook.deadline, note: it.toBook.note }) : undefined,
    timeZone: zone && zone !== dayZone ? zone : undefined,
    backupFor: it.backupFor || undefined,
    backups: bks.length ? bks : undefined,
  });
}

// Same timeline rule as the app: a fixed time wins, otherwise previous end plus travel.
export function dayView(trip, items, i, nameOf) {
  const day = trip.days[i];
  let clock = toMin(day.startTime) ?? 9 * 60;
  const list = items.filter((it) => it.dayId === day.id).sort((a, b) => (a.order || 0) - (b.order || 0));
  return dayShape(trip, items, list, day, clock, { day: i + 1, date: dayDate(trip, i) }, nameOf);
}
// Shared by dated days and backup days; zone = the place's time zone when trip.geo knows it (times are wall-clock there).
function dayShape(trip, items, list, day, clock, head, nameOf) {
  const zone = list.map((it) => zoneOf(trip, it)).find(Boolean) || trip.geo?.[textKey(day.base)]?.tz;
  return clean({
    ...head, title: day.title, stayingIn: day.base, notes: day.notes, timeZone: zone,
    schedule: list.map((it, idx) => {
      const travel = idx > 0 || it.travel?.fromPrevDay ? Number(it.travel?.minutes) || 0 : 0;
      const start = toMin(it.time) ?? clock + travel;
      clock = start + (Number(it.durationMin) || 60);
      return { ...stop(trip, it, nameOf, items, zone), estStart: fromMin(start) };
    }),
  });
}

export const memberNameOf = (trip) => (email) => trip.memberNames?.[email] || (email || "").split("@")[0];

export function tripSummary(trip) {
  return clean({
    id: trip.id, name: trip.name, destination: trip.destination, startDate: trip.startDate, days: (trip.days || []).length,
    currency: trip.currency, budget: trip.budget, travellers: Object.values(trip.memberNames || {}).length ? Object.values(trip.memberNames) : trip.members,
    owner: trip.owner, updatedAt: trip.updatedAt,
  });
}

export function backupDayView(trip, items, d, nameOf) {
  const stops = items.filter((it) => it.dayId === d.id).sort((a, b) => (a.order || 0) - (b.order || 0));
  const fitsIdx = (trip.days || []).findIndex((x) => x.id === d.forDayId);
  const fits = fitsIdx >= 0 ? [fitsIdx + 1] : d.base ? (trip.days || []).map((x, i) => (nrmT(x.base) === nrmT(d.base) ? i + 1 : 0)).filter(Boolean) : [];
  return clean({ id: d.id, title: d.title, stayingIn: d.base, notes: d.notes, fitsDays: fits.length ? fits : undefined, stops: stops.map((it) => stop(trip, it, nameOf, undefined, undefined)) });
}
const nrmT = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();

// "Today" in IST, the project's time zone: decides what is overdue.
export const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

// The budget the way the app's Budget screen shows it: everything in INR, each expense at its own day's rate; points bookings count only the money paid.
export function budgetView(trip) {
  const ex = (trip.extras || []).filter((e) => e && typeof e === "object");
  const lg = (trip.spends || []).filter((s) => s && typeof s === "object");
  const days = trip.days || [];
  const r2 = (n) => Math.round(n * 100) / 100;
  const groups = [{ label: "Before you go", id: "before", total: 0, count: 0 }, ...days.map((d, i) => ({ label: `Day ${i + 1}`, id: d.id, date: dayDate(trip, i), total: 0, count: 0 })), { label: "Other dates", id: "other", total: 0, count: 0 }];
  const put = (e, v) => {
    let g = e.date === "before" ? groups[0] : e.dayId ? groups.find((x) => x.id === e.dayId) : null;
    if (!g && e.date && e.date !== "before") g = groups.find((x) => x.date === e.date);
    if (!g) g = e.dayId || (e.date && e.date !== "before") ? groups[groups.length - 1] : groups[0];
    g.total += v; g.count++;
  };
  for (const e of ex) put(e, Number(e.cost) || 0);
  for (const s of lg) put({ date: s.date }, Number(s.inTrip) || 0);
  const spent = ex.reduce((t, e) => t + (Number(e.cost) || 0), 0) + lg.reduce((t, s) => t + (Number(s.inTrip) || 0), 0);
  const saved = ex.reduce((t, e) => t + (e.paidWith === "points" && Number(e.valueINR) > 0 ? Math.max(0, Number(e.valueINR) - (Number(e.cashPaid) || 0)) : 0), 0);
  const pending = lg.filter((x) => x.inTrip == null).length + ex.filter((e) => e.currency && e.currency !== "INR" && !(e.rate > 0)).length;
  const budget = Number(trip.budget) || 0;
  return clean({
    currency: "INR", budget: budget || undefined, spent: r2(spent),
    left: budget && spent <= budget ? r2(budget - spent) : undefined, over: budget && spent > budget ? r2(spent - budget) : undefined,
    savedWithPoints: saved ? r2(saved) : undefined, waitingForRate: pending || undefined,
    byDay: groups.filter((g) => g.count).map((g) => clean({ label: g.label, date: g.date, total: r2(g.total), expenses: g.count })),
  });
}

// "To book and to do", as the app lists it: stops on a dated day marked To book, soonest deadline first, then the open to-dos.
export function toBookList(trip, items) {
  const today = todayIST();
  return items.filter((it) => it.toBook && (trip.days || []).some((d) => d.id === it.dayId))
    .sort((a, b) => (a.toBook.deadline || "9999").localeCompare(b.toBook.deadline || "9999") || String(a.title || "").localeCompare(String(b.title || "")))
    .map((it) => { const i = onDay(trip, it); return clean({ id: it.id, title: it.title, day: i + 1, date: dayDate(trip, i), deadline: it.toBook.deadline, note: it.toBook.note, overdue: it.toBook.deadline && it.toBook.deadline < today ? true : undefined }); });
}

// Every document record, wherever it hangs: a booking, a stop, or Always handy. Link-only records have url and no bytes.
export function documentsOf(trip, items) {
  const row = (d, on) => clean({ id: d.id, title: d.title, kind: d.kind, url: d.url, inDrive: d.inDrive ? true : undefined, on });
  return [
    ...(trip.papers || []).map((d) => row(d, "Always handy")),
    ...(trip.bookings || []).flatMap((b) => (b.docs || []).map((d) => row(d, `booking: ${b.title || b.ref}`))),
    ...items.flatMap((it) => (it.docs || []).map((d) => row(d, `stop: ${it.title}`))),
  ];
}

export function tripView(trip, items) {
  const nameOf = memberNameOf(trip);
  return {
    ...tripSummary(trip),
    days: (trip.days || []).map((d, i) => clean({
      day: i + 1, date: dayDate(trip, i), title: d.title, stayingIn: d.base,
      stops: items.filter((it) => it.dayId === d.id).length,
    })),
    backupDays: backupDaysOf(trip).map((d) => backupDayView(trip, items, d, nameOf)),
    // The trip's Google Drive folder (set in the app). File the Trip Sheet PDF and notes here.
    driveFolder: trip.driveFolder?.id ? clean({ id: trip.driveFolder.id, name: trip.driveFolder.name, url: trip.driveFolder.url }) : undefined,
    ideasCount: ideasOf(trip, items).length,
    bookings: (trip.bookings || []).map((b) => clean({ id: b.id, kind: b.kind, title: b.title, ref: b.ref, from: b.from, to: b.to, date: b.date, start: b.start, end: b.end, cost: b.cost, currency: b.currency, itemId: b.itemId })),
    tripNotes: (trip.tripNotes || []).map((n) => clean({ id: n.id, text: n.text, by: nameOf(n.by), done: n.done })),
    extras: trip.extras || [],
    budgetSummary: budgetView(trip),
    toBook: toBookList(trip, items),
    openTodos: (trip.checklist || []).filter((x) => x && x.group !== "pack" && !x.done).map((x) => clean({ id: x.id, text: x.text, who: x.who })),
    documents: documentsOf(trip, items),
    checklist: trip.checklist,
    prefs: trip.prefs,
  };
}

export function matchTrip(trips, query) {
  if (!trips.length) throw new Error("No trips found for this account.");
  const q = String(query || "").trim().toLowerCase();
  if (!q) {
    if (trips.length === 1) return trips[0];
    throw new Error("Which trip? " + trips.map((t) => `${t.name} (${t.destination || "no destination"}, id ${t.id})`).join("; "));
  }
  const exact = trips.find((t) => t.id === query);
  if (exact) return exact;
  const hits = trips.filter((t) => [t.name, t.destination, t.startDate].some((f) => String(f || "").toLowerCase().includes(q)));
  if (hits.length === 1) return hits[0];
  if (!hits.length) throw new Error(`No trip matches "${query}". Trips: ` + trips.map((t) => `${t.name} (id ${t.id})`).join("; "));
  throw new Error(`"${query}" matches several trips, ask which one: ` + hits.map((t) => `${t.name} (${t.destination || ""}, ${t.startDate || "no date"}, id ${t.id})`).join("; "));
}
