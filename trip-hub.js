// Trip hub: the "Trip" tab. Cover, people and trip settings at the top, then one row per area with a line of status text.
// Every row opens an existing page (the tabs that used to sit under More) or runs an existing action, so nothing is lost.
// view(h) gets a bag of app helpers: { S, esc, ic, money, costs, nameOf, firstName, coverOf, cssUrl, dayDate, shortDay, ago, who, wxIcon, pendingChanges, smartCount }.

// Tabs that live under the hub (they keep their own tab ids, deep links and tab memory).
export const CHILDREN = ["kit", "discover", "budget", "itinerary", "changes", "settings", "docs", "tobook", "packing", "offline"];
export const isChild = (id) => CHILDREN.includes(id);

const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;

function row(h, { icon, label, status, tab, scroll, attrs: own, warn, count }) {
  const attrs = own ? own : `data-action="tab" data-tab="${tab}"${scroll ? ` data-scroll="${scroll}"` : ""}`;
  return `<button class="hub-row ${warn ? "warn" : ""}" ${attrs}>
    <span class="hr-ic">${h.ic(icon)}</span>
    <span class="hr-t"><b>${h.esc(label)}</b>${status ? `<small>${h.esc(status)}</small>` : ""}</span>
    ${count ? `<span class="count warnc">${count}</span>` : ""}
    <span class="hr-go">${h.ic("arrow-right")}</span>
  </button>`;
}

const rs = (n) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Math.round(n));
function spentLine(h, budget, c) {
  const spent = h.budgetSpent?.() || 0;
  if (budget) return `${rs(spent)} spent of ${rs(budget)}`;
  if (spent) return `${rs(spent)} spent, no budget set`;
  return c.total ? `${h.money(c.total)} planned, no budget set` : "No budget set";
}

export function statusLines(h) {
  const t = h.S.trip;
  const c = h.costs();
  const budget = Number(t.budget) || 0;
  const bks = Array.isArray(t.bookings) ? t.bookings : [];
  const list = (g) => (t.checklist || []).filter((x) => x.group === g);
  const pack = list("pack"), todo = list("todo");
  const all = pack;
  const notes = (Array.isArray(t.tripNotes) ? t.tripNotes : []).filter((n) => !n.done);
  const w = t.weather?.days || [];
  return {
    bookings: [bks.length ? plural(bks.length, "booking") : "Nothing booked yet", h.docCount?.() ? plural(h.docCount(), "document") : ""].filter(Boolean).join(" · "),
    tobook: h.toBookCount?.() ? `${h.toBookCount()} to book` : "Nothing waiting to be booked",
    packing: all.length ? `${all.filter((x) => x.done).length} of ${all.length} done` : "Nothing on the list yet",
    notes: notes.length ? plural(notes.length, "open note") : "No open notes",
    budget: spentLine(h, budget, c),
    about: w.length ? `${Math.min(...w.map((d) => d.min))}–${Math.max(...w.map((d) => d.max))}°C` : "Forecast appears closer to the trip",
    activity: t.updatedAt ? `Last change ${h.ago(t.updatedAt)}` : "Every change, with Undo",
  };
}

// Settings: the three planning settings that used to sit on the Plan / Ask screen. Saved by app.js (data-pref change handler).
const sel = (key, opts, val) => `<select data-pref="${key}">${opts.map(([v, l]) => `<option value="${v}" ${v === val ? "selected" : ""}>${l}</option>`).join("")}</select>`;
export function settingsHtml(h) {
  const p = h.S.trip.prefs || {};
  const cover = h.coverOf?.(h.S.trip);
  return `<section class="d-sec" id="trip-details">
    <div class="d-head"><h3>${h.ic("image")} Trip details</h3></div>
    <div class="tcover ${cover ? "has-img" : ""}" ${cover ? `style="--cover:url('${h.cssUrl(cover)}')"` : ""}></div>
    <nav class="hub-list" aria-label="Trip settings">
      ${row(h, { icon: "image", label: "Cover photo", status: cover ? "Change the picture on your trip card" : "Choose a picture", attrs: 'data-action="coverPick"' })}
      ${row(h, { icon: "edit", label: "Name, destination and dates", status: "Edit trip", attrs: 'data-action="editTrip"' })}
      ${row(h, { icon: "heart", label: "Food and interests", status: "Pace, food, stay and interests", attrs: 'data-action="editProfile"' })}
    </nav>
  </section>
  <section class="d-sec" id="trip-settings">
    <div class="d-head"><h3>${h.ic("settings")} Settings</h3></div>
    <p class="muted small">These guide the day checks and suggested plans. Times are estimates: check exact times with Directions.</p>
    <div class="smart-prefs">
      <label>Pace ${sel("pace", [["relaxed", "Relaxed (≈7 h a day)"], ["balanced", "Balanced (≈9 h)"], ["packed", "Packed (≈11 h)"]], p.pace || "balanced")}</label>
      <label>Getting around ${sel("travel", [["mixed", "Whatever's best"], ["transit", "Prefer public transport"], ["car", "We'll have a car"]], p.travel || "mixed")}</label>
      <label>Finish by ${sel("dayEnd", [["20:00", "8 pm"], ["21:00", "9 pm"], ["22:00", "10 pm"], ["23:30", "Late"]], p.dayEnd || "22:00")}</label>
    </div>
  </section>`;
}

export function view(h) {
  const { S, esc } = h;
  const t = S.trip;
  const st = statusLines(h);
  const end = h.dayDate(t.days.length - 1);
  const w = t.weather?.days || [];
  const names = t.members.map((m) => h.firstName(h.nameOf(m)));
  const people = names.length > 1 ? `You and ${names.filter((n, i) => t.members[i] !== S.me?.email).join(", ")} · invite someone` : "Just you · invite someone";
  const smartN = h.smartCount();
  const chgN = h.pendingChanges();
  const ai = (label, status, attrs, icon) => `<button class="hub-row sub" ${attrs}><span class="hr-ic">${h.ic(icon)}</span><span class="hr-t"><b>${esc(label)}</b><small>${esc(status)}</small></span><span class="hr-go">${h.ic("arrow-right")}</span></button>`;
  return `<div class="hub">
    <section class="hub-head">
      <h2>${esc(t.name)}</h2>
      <p>${t.startDate ? `${h.shortDay(h.dayDate(0))} to ${h.shortDay(end)} · ${plural(t.days.length, "day")}` : `<button class="link" data-action="editTrip">Set dates</button> · ${plural(t.days.length, "day")}`}</p>
      ${S.curWx && S.curWx.tripId === S.tripId ? `<p class="hub-now" title="Weather right now at ${esc(t.destination || "the destination")}">${h.wxIcon(S.curWx.icon)} <b>${S.curWx.temp}°C now</b>${t.destination ? ` in ${esc(t.destination)}` : ""}</p>` : ""}
      ${w.length ? `<p class="muted small">${t.weather.kind === "forecast" ? "Forecast" : "Usually (about)"} ~${Math.min(...w.map((d) => d.min))}–${Math.max(...w.map((d) => d.max))}°C on your dates</p>` : ""}
    </section>
    <nav class="hub-list" aria-label="Trip">
      ${row(h, { icon: "people", label: "People", status: people, attrs: 'data-action="invite"' })}
      ${row(h, { icon: "ticket", label: "Bookings and documents", status: st.bookings, tab: "docs" })}
      ${row(h, { icon: "check-circle", label: "To book and to do", status: st.tobook, tab: "tobook", warn: (h.toBookCount?.() || 0) > 0 })}
      ${row(h, { icon: "backpack", label: "Packing", status: st.packing, tab: "packing" })}
      ${row(h, { icon: "wallet", label: "Budget", status: st.budget, tab: "budget" })}
      ${row(h, { icon: "note", label: "Notes", status: st.notes, tab: "kit", scroll: "kit-notes" })}
      ${S.aiUser ? `<details class="hub-about hub-ai"><summary class="hub-row ${smartN ? "warn" : ""}"><span class="hr-ic">${h.ic("sparkle")}</span><span class="hr-t"><b>Gemini and Claude</b><small>${h.hasKey() ? "Connected · ask them in their own apps" : "Ask, plan and check the trip"}</small></span>${smartN ? `<span class="count warnc">${smartN}</span>` : ""}<span class="hr-go">${h.ic("arrow-down")}</span></summary>
        <div class="ha-body">
          ${ai("Ask and things to check", smartN ? plural(smartN, "thing") + " to check" : "Ask for changes, plan, check", 'data-action="ask"', "alert")}
          ${ai("Connect Claude", "Link this trip to your Claude project", 'data-action="bridgeOpen"', "sparkle")}${ai("Connector", "Use Trips from Claude or Gemini", 'data-action="connectorOpen"', "plug")}${ai("Gemini key", h.hasKey() ? "Connected" : "Free, optional", 'data-action="aiSettings"', "robot")}
        </div>
      </details>` : row(h, { icon: "alert", label: "Things to check", status: smartN ? plural(smartN, "thing") + " to check" : "Ask for changes, plan, check", attrs: 'data-action="ask"', warn: smartN > 0, count: smartN || 0 })}
      ${row(h, { icon: "download", label: "Use offline", status: h.offlineStatus?.() || "Everything opens without a signal", tab: "offline" })}
      ${row(h, { icon: "folder", label: "Drive folder", status: "Where the final plan is saved", tab: "kit", scroll: "drive-folder" })}
      ${row(h, { icon: "printer", label: "Itinerary and exports", status: "Print, copy as text, My Maps file", tab: "itinerary" })}
      ${row(h, { icon: "clock", label: "Recent changes", status: chgN ? plural(chgN, "change") + " waiting" : st.activity, tab: "changes", count: chgN || 0, warn: chgN > 0 })}
      ${row(h, { icon: "settings", label: "Settings", status: "Food, pace, dates, cover photo", tab: "settings" })}
    </nav>
  </div>`;
}
