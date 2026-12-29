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

// Weather the app stored on the trip (discover.js fetchWeather): a forecast within about two weeks, otherwise the same dates last year ("typical", shown with a ~ in the app).
const SKY = { sun: "clear", "sun-cloud": "partly cloudy", cloud: "overcast", fog: "fog", rain: "rain", snow: "snow", storm: "thunderstorm" };
export const skyText = (icon) => SKY[icon] || "";
export function dayWeather(trip, i) {
  const w = trip.weather, d = w?.days?.[i];
  if (!d) return undefined;
  const forecast = w.kind === "forecast";
  return clean({
    kind: forecast ? "forecast" : "typical", approx: forecast ? undefined : true,
    note: forecast ? undefined : "Typical: the same date last year, not a forecast (the app shows it with a ~).",
    highC: d.max, lowC: d.min, sky: skyText(d.icon) || undefined, rainMm: d.rain ?? undefined, rainChancePct: d.rainPct ?? undefined,
    sunrise: d.sunrise || undefined, sunset: d.sunset || undefined,
  });
}

// Google Maps links, built the way the app builds them (plan.js dayMapsUrl, stops.js leg sheet).
export const GM_MODE = { walk: "walking", transit: "transit", bus: "transit", train: "transit", car: "driving", rental: "driving", taxi: "driving", bike: "bicycling", ferry: "transit", flight: "" };
const has = (it) => Number.isFinite(it?.lat) && Number.isFinite(it?.lng);
export const pointOf = (trip, it) => (has(it) ? `${it.lat},${it.lng}` : [it.location || it.title, trip.destination].filter(Boolean).join(", "));
// "Start this day in Google Maps": the day in order, rest blocks and done stops skipped, at most 9 stops between the first and the last.
export function dayMapsUrl(trip, list) {
  const pts = list.filter((it) => !it.rest && !it.done);
  if (!pts.length) return undefined;
  const p = pts.map((it) => pointOf(trip, it));
  const q = new URLSearchParams({ api: "1", destination: p[p.length - 1] });
  if (p.length > 1) q.set("origin", p[0]);
  if (p.length > 2) q.set("waypoints", p.slice(1, -1).slice(0, 9).join("|"));
  return "https://www.google.com/maps/dir/?" + q.toString();
}
// Directions for one leg in that leg's own mode (no travelmode for a flight or an unset mode); the exact place when it has a Google place id.
export function legUrl(trip, prev, it) {
  const q = new URLSearchParams({ api: "1" });
  if (prev) { q.set("origin", pointOf(trip, prev)); if (prev.placeId) q.set("origin_place_id", prev.placeId); }
  q.set("destination", pointOf(trip, it));
  if (it.placeId) q.set("destination_place_id", it.placeId);
  const gm = GM_MODE[it.travel?.mode];
  if (gm) q.set("travelmode", gm);
  return "https://www.google.com/maps/dir/?" + q.toString();
}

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
    ...(head.day ? { weather: dayWeather(trip, head.day - 1), startInGoogleMaps: dayMapsUrl(trip, list) } : {}),
    schedule: list.map((it, idx) => {
      const travel = idx > 0 || it.travel?.fromPrevDay ? Number(it.travel?.minutes) || 0 : 0;
      const start = toMin(it.time) ?? clock + travel;
      clock = start + (Number(it.durationMin) || 60);
      const prev = idx > 0 ? list[idx - 1] : null;
      return { ...stop(trip, it, nameOf, items, zone), ...clean({ mapsUrl: it.mapsUrl, directions: it.rest ? undefined : legUrl(trip, prev && !prev.rest ? prev : null, it) }), estStart: fromMin(start) };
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

// How much 1 INR is worth in the trip's currency, from the rates the app saved on the trip (budget.js homeRate), or null.
function homeRateOf(trip) {
  const cur = String(trip?.currency || "INR").toUpperCase(), r = trip?.rates;
  if (cur === "INR") return 1;
  return r && String(r.base).toUpperCase() === cur && Number(r.map?.INR) > 0 ? Number(r.map.INR) : null;
}
// A booking's cost in INR, or null without a rate (budget.js bookingINR).
function bookingINROf(trip, b) {
  const amount = Number(b.cost) || 0;
  if (!(amount > 0)) return 0;
  const c = String(b.currency || trip.currency || "INR").toUpperCase();
  if (c === "INR") return amount;
  const own = String(trip.currency || "INR").toUpperCase(), h = homeRateOf(trip);
  if (c === own) return h ? amount / h : null;
  const r = trip.rates, inOwn = r && String(r.base).toUpperCase() === own && Number(r.map?.[c]) > 0 ? amount * Number(r.map[c]) : null;
  return inOwn != null && h ? inOwn / h : null;
}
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
  const pending = lg.filter((x) => x.inTrip == null).length + ex.filter((e) => e.currency && e.currency !== "INR" && !(e.rate > 0)).length + 0;
  // Same figures as the app's budget.js figures(): the budget is typed in the trip's own currency and compared in INR through the
  // rate saved on the trip; bookings count unless an expense already stands in for them.
  const own = String(trip.currency || "INR").toUpperCase();
  const h = homeRateOf(trip);
  const typed = Number(trip.budget) || 0;
  const budget = typed ? (h ? Math.round(typed / h) : 0) : 0;
  const covered = new Set(ex.map((e) => e.bookingId).filter(Boolean));
  let booked = 0, bookedPending = 0;
  for (const b of trip.bookings || []) {
    if (!b || typeof b !== "object" || !(Number(b.cost) > 0) || covered.has(b.id)) continue;
    const v = bookingINROf(trip, b);
    if (v == null) bookedPending++; else booked += v;
  }
  const committed = spent + booked;
  return clean({
    currency: "INR", budget: budget || undefined, budgetAsSet: typed && own !== "INR" ? `${typed} ${own}` : undefined,
    budgetNote: typed && !budget ? `The budget (${typed} ${own}) can't be compared yet: the app has no exchange rate for ${own} saved on this trip. Open the trip in the app once.` : undefined,
    spent: r2(spent), booked: booked ? r2(booked) : undefined, committed: r2(committed),
    left: budget && committed <= budget ? r2(budget - committed) : undefined, over: budget && committed > budget ? r2(committed - budget) : undefined,
    savedWithPoints: saved ? r2(saved) : undefined, waitingForRate: (pending + bookedPending) || undefined,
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

// The app's own defaults (profile.js DEFAULT_PROFILE), so a new trip reads like one made in the app and get_trip shows what the Settings screen shows.
export const DEFAULT_PROFILE = {
  home: "", travellers: 2, pace: "auto",
  diet: "Vegetarian, eats eggs. No meat or fish.",
  food: "Both ends: street food, markets and local joints, plus one or two notable chef-driven restaurants. Skip mid-range tourist restaurants.",
  stays: "Boutique or design stays with character, a well-located 4-star as the default, a resort when the property is the point. At most 2 hotels per trip unless it's multi-city.",
  interests: "Food, markets, cafes and bars; local life and shopping; history, architecture and museums; nature, hikes and scenic drives.",
  rest: true, splurges: true, linksToDays: false,
  earlyStarts: "Happy to start very early when the hour transforms the experience (sunrise, markets, empty temples). At most two early starts a trip.",
  flights: "Avoid red-eye and very early flights unless they save more than 10%.",
};
export const membersView = (trip) => (trip.members || []).map((m) => clean({ email: m, name: trip.memberNames?.[m] || m.split("@")[0], owner: m === trip.owner ? true : undefined }));

export function tripView(trip, items) {
  const nameOf = memberNameOf(trip);
  return {
    ...tripSummary(trip),
    days: (trip.days || []).map((d, i) => clean({
      day: i + 1, date: dayDate(trip, i), title: d.title, stayingIn: d.base, weather: dayWeather(trip, i),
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
    profile: { ...DEFAULT_PROFILE, ...(trip.profile || {}) },
    members: membersView(trip),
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
