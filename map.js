// Map of every day: Leaflet map with numbered day pins, grey idea pins, day chips and a list toggle.
// Leaflet loads lazily the first time the Map tab opens. One persistent map element survives re-renders.
const LEAFLET = "https://unpkg.com/leaflet@1.9.4/dist/";
const COLORS = ["#f2b27a", "#d9622b", "#3a4270", "#a23b8f", "#b88a1c", "#4a8f2f", "#c2415d", "#6a5acd"];
const IDEA = "#8a918c";

const CSS = `
.mp { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; min-width: 0; }
.mp > * { min-width: 0; max-width: 100%; }
.mp-chips { display: flex; gap: 8px; overflow-x: auto; padding: 2px 0 4px; scrollbar-width: none; -webkit-overflow-scrolling: touch; }
.mp-chips::-webkit-scrollbar { display: none; }
.mp-chips .chip { flex: none; white-space: nowrap; display: inline-flex; align-items: center; gap: 8px; min-height: 44px; padding: 0 16px; font-size: 14px; font-weight: 600; background: var(--panel); color: var(--ink); border: 1px solid var(--line); border-radius: 999px; }
.mp-chips .chip i { width: 10px; height: 10px; border-radius: 50%; display: inline-block; flex: none; }
.mp-chips .chip.on { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
.mp-chips .chip.on i { box-shadow: 0 0 0 2px var(--accent-ink); }
.mp-host { position: relative; isolation: isolate; height: clamp(380px, calc(100dvh - 340px), 780px); border-radius: 20px; overflow: hidden; border: 1px solid var(--line); background: var(--accent-soft); box-shadow: var(--shadow); }
.mp-host .mp-load { position: absolute; inset: 0; display: grid; place-items: center; padding: 24px; text-align: center; color: var(--muted); font-size: 14px; }
.mp-canvas { position: absolute; inset: 0; }
.mp-note { position: absolute; left: 8px; right: 8px; bottom: 8px; z-index: 500; padding: 6px 10px; border-radius: 10px; background: color-mix(in srgb, var(--panel) 92%, transparent); color: var(--muted); font-size: 12.5px; text-align: center; pointer-events: none; }
.mp-bar { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; justify-content: space-between; }
.mp-bar .muted { margin: 0; flex: 1 1 200px; }
.mp-tog { display: inline-flex; gap: 4px; padding: 4px; background: var(--panel); border: 1px solid var(--line); border-radius: 999px; }
.mp-tog button { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 14px; border: 0; border-radius: 999px; background: transparent; color: var(--muted); font-size: 13px; font-weight: 600; }
.mp-tog button .i { width: 16px; height: 16px; }
.mp-tog button.on { background: var(--accent-soft); color: var(--accent-soft-ink); }
.mp-tog button:hover { border: 0; color: var(--ink); }
.mp-pin { width: 30px; height: 30px; border-radius: 50% 50% 50% 4px; transform: rotate(-45deg); border: 2px solid #fff; box-shadow: 0 2px 6px rgba(15, 23, 42, .45); display: grid; place-items: center; color: #fff; font-family: var(--font); font-weight: 700; font-size: 13px; }
.mp-pin span { transform: rotate(45deg); }
.mp-w { position: relative; width: 30px; height: 30px; }
.mp-lbl { position: absolute; left: 34px; top: 4px; max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 600 11.5px/1.2 var(--font); color: var(--ink); background: color-mix(in srgb, var(--panel) 90%, transparent); border-radius: 8px; padding: 2px 6px; box-shadow: 0 1px 4px rgba(15, 23, 42, .25); pointer-events: none; }
.mp-w.ring .mp-lbl { left: 24px; top: 0; }
.mp-pin.idea { width: 20px; height: 20px; border-radius: 50%; transform: none; background: var(--panel) !important; border: 3px solid var(--muted); box-shadow: 0 1px 4px rgba(15, 23, 42, .35); }
.mp-pin.done { background: #8a918c !important; opacity: .6; }
.mp-w.done .mp-lbl { text-decoration: line-through; opacity: .7; }
.mp-pin.bk { opacity: .55; width: 22px; height: 22px; border-style: dashed; font-size: 11px; }
.mp-w.bk .mp-lbl { left: 26px; top: 0; opacity: .8; font-weight: 500; }
.mp .leaflet-control-zoom { border: 0; border-radius: 12px; overflow: hidden; box-shadow: var(--shadow); }
.mp .leaflet-control-zoom a { width: 40px; height: 40px; line-height: 40px; font-size: 20px; background: var(--panel); color: var(--ink); border-bottom-color: var(--line); }
.mp .leaflet-control-zoom a:hover { background: var(--accent-soft); color: var(--accent-soft-ink); }
.mp .leaflet-control-attribution { background: color-mix(in srgb, var(--panel) 85%, transparent); color: var(--muted); font-size: 11px; }
.mp .leaflet-control-attribution a { color: var(--accent-soft-ink); }
.mp .leaflet-popup-content-wrapper { background: var(--panel); color: var(--ink); border-radius: 16px; box-shadow: 0 8px 24px rgba(15, 23, 42, .22); }
.mp .leaflet-popup-tip { background: var(--panel); }
.mp .leaflet-popup-close-button { width: 36px; height: 36px; font-size: 20px; line-height: 36px; color: var(--muted); }
.mp .leaflet-popup-content { margin: 12px 14px; font-family: var(--font); font-size: 14px; line-height: 1.35; min-width: min(190px, 100%); }
.mp .leaflet-popup-content b { display: block; margin-bottom: 2px; font-family: var(--display); font-size: 16px; }
.mp .leaflet-popup-content .muted { margin: 0 0 8px; }
.mp-pop-acts { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.mp-pop-acts .btn-s.on { background: var(--accent-soft); color: var(--accent-soft-ink); }
.mp-pop-more { margin-top: 8px; font-size: 12px; color: var(--muted); display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
.mp-pop-more button { padding: 2px 9px; font-size: 12px; }
.mp .leaflet-popup-content a.btn-s { text-decoration: none; color: var(--ink); }
.mp .leaflet-popup-content a.btn-s.primary { color: var(--accent-ink); }
.mp-list { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.mp-list h4 { margin: 10px 0 0; font-size: 12px; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); font-weight: 700; }
.mp-row { display: flex; gap: 12px; align-items: center; background: var(--panel); border: 1px solid var(--line); border-radius: 16px; padding: 8px 14px 8px 10px; text-align: left; width: 100%; min-height: 52px; }
.mp-row .n { flex: none; width: 30px; height: 30px; border-radius: 50%; color: #fff; display: grid; place-items: center; font-size: 13px; font-weight: 700; }
.mp-row .n .i { width: 16px; height: 16px; }
.mp-row .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; font-size: 15px; }
.mp-row .muted { flex: none; }
@media (prefers-reduced-motion: reduce) { .mp .leaflet-zoom-anim .leaflet-zoom-animated, .mp .leaflet-fade-anim .leaflet-popup { transition: none !important; } }
`;

const M = {
  L: null, loading: null, failed: false,
  map: null, el: null, layer: null, markers: new Map(),
  sel: "all", ideas: false, list: false, sig: "", fitKey: "", scrolled: false, ctx: null,
};

// Try the map library again after a failed load (back online, or the route map opened again).
export function retryLoad(ctx) {
  if (!M.failed) return;
  M.failed = false;
  M.loading = null;
  ctx?.render();
}

export function init(ctx) {
  window.addEventListener("online", () => retryLoad(ctx));
  window.__tripMaps = { main: () => M.map, mini: () => MINI.map }; // read by tests/real-use.mjs
  M.ctx = ctx;
  document.head.append(Object.assign(document.createElement("style"), { id: "css-map", textContent: CSS }));
  ctx.tab({ id: "map", icon: "<svg class=i aria-hidden=true><use href=icons.svg#map /></svg>", label: "Map", order: 20, view: () => view(ctx) });
  ctx.slot("dayHead", (day, i) => `<button class="btn-s" data-action="mapDay" data-id="${i}" title="Show this day on the map">Map</button>`);
  ctx.on("render", () => sync(ctx));
  // An open pin popup is a layer: Back closes it, and so does a tap anywhere outside the map.
  const popupOpen = () => !!(M.map && M.el?.isConnected && M.map._popup && M.map._popup.isOpen?.());
  ctx.layer?.({ isOpen: popupOpen, close: () => M.map?.closePopup() });
  document.addEventListener("pointerdown", (e) => { if (popupOpen() && !e.target.closest?.(".leaflet-container")) M.map.closePopup(); }, true);
  ctx.on("close", () => { M.sel = "all"; M.sig = ""; M.fitKey = ""; });
  ctx.action("mapDay", (btn, id) => {
    M.sel = Number(id);
    ctx.S.tab = "map";
    try { localStorage.setItem("tp-tab", "map"); } catch {}
    ctx.render();
  });
  ctx.action("mapSel", (btn, id) => { M.sel = id === "all" ? "all" : Number(id); ctx.render(); });
  ctx.action("mapIdeas", () => { M.ideas = !M.ideas; ctx.render(); });
  ctx.action("mapList", () => { M.list = !M.list; ctx.render(); });
  ctx.action("mapFind", () => ctx.runAnalyse());
  ctx.action("mapFocus", (btn, id) => focus(id));
  ctx.action("mapDone", async (btn, id) => {
    const it = ctx.S.items.find((x) => x.id === id);
    if (!it) return;
    M.map?.closePopup();
    await ctx.S.store.updateItem(ctx.S.tripId, id, { done: !it.done, ...ctx.stampMe() });
    await ctx.log(`${it.done ? "unticked" : "ticked off"} “${it.title}”`);
    await ctx.touchTrip();
  });
  ctx.action("mapAdd", async (btn, id) => {
    const { S } = ctx, it = S.items.find((x) => x.id === id), day = S.trip.days[Number(btn.dataset.day)];
    if (!it || !day) return;
    M.map?.closePopup();
    await S.store.updateItem(S.tripId, id, { dayId: day.id, order: ctx.nextOrder(day.id), userEdited: true, ...ctx.stampMe() });
    await ctx.log(`scheduled “${it.title}” on ${ctx.dayLabel(day.id)}`);
    await ctx.touchTrip();
    ctx.toast(`Added to ${ctx.dayLabel(day.id)}`);
  });
}

// Popups never wider than the map minus a margin, so they stay inside it on a phone.
const popOpts = () => ({ maxWidth: Math.max(180, Math.min(300, (M.el?.clientWidth || window.innerWidth) - 56)), autoPanPadding: [12, 12] });
const has = (it) => Number.isFinite(it.lat) && Number.isFinite(it.lng);
const colorOf = (i) => COLORS[i % COLORS.length];


// Where to look when a day has nothing pinned: that day's stay (the day's base town or the hotel booked for its date), else the trip's own place,
// else every pinned stop in the trip. Returns { pts, zoom } (pts: [lat, lng] list) or null.
function emptyView(ctx, sel) {
  const { S } = ctx, t = S.trip;
  const all = S.items.filter((it) => has(it) && !it.rest);
  const norm = (x) => String(x || "").toLowerCase();
  if (sel !== "all" && t.days[sel]) {
    const d = t.days[sel];
    const names = [d.base];
    let dt = null;
    try { dt = ctx.dayDate?.(sel); } catch {}
    const ymd = dt ? `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}` : "";
    for (const b of t.bookings || []) {
      if (b.kind !== "hotel" || !ymd || !b.start || !b.end || !(b.start.slice(0, 10) <= ymd && ymd < b.end.slice(0, 10) || b.start.slice(0, 10) === ymd)) continue;
      names.push(b.title, String(b.address || "").split(",").pop());
    }
    const keys = names.map((n) => norm(n).trim()).filter((n) => n.length > 2);
    const stays = all.filter((it) => it.category === "stay" && keys.some((k) => norm(it.title + " " + it.location).includes(k)));
    const near = stays.length ? stays : all.filter((it) => keys.some((k) => norm(it.location + " " + it.title).includes(k) || (norm(it.location).length > 2 && k.includes(norm(it.location)))));
    if (near.length) return { pts: near.map((it) => [it.lat, it.lng]), zoom: stays.length ? 14 : 12 };
  }
  if (t.place && Number.isFinite(Number(t.place.lat)) && Number.isFinite(Number(t.place.lng)) && t.place.lat !== null && t.place.lng !== null) return { pts: [[Number(t.place.lat), Number(t.place.lng)]], zoom: 11 };
  if (all.length) return { pts: all.map((it) => [it.lat, it.lng]), zoom: 12 };
  return null;
}
function fitView(map, v, pad, maxZoom) {
  if (!v) return;
  if (v.pts.length === 1) map.setView(v.pts[0], v.zoom);
  else map.fitBounds(v.pts, { padding: [pad, pad], maxZoom });
}

// What is on the map right now: per shown day its stops, plus ideas.
function data(ctx) {
  const { S } = ctx;
  const days = S.trip.days.map((d, i) => ({ d, i, stops: ctx.dayItems(d.id) }));
  const shown = M.sel === "all" ? days : days.filter((x) => x.i === M.sel);
  const ideas = M.ideas ? ctx.ideas() : [];
  const all = [...shown.flatMap((x) => x.stops), ...ideas];
  return { days, shown, ideas, unmapped: all.filter((it) => !has(it) && !it.rest) };
}

function view(ctx) {
  const { S, esc } = ctx;
  const t = S.trip;
  if (M.sel !== "all" && M.sel >= t.days.length) M.sel = "all";
  const { shown, ideas, unmapped } = data(ctx);
  const chip = (id, label, color) => `<button class="chip ${String(M.sel) === String(id) ? "on" : ""}" data-action="mapSel" data-id="${id}">${color ? `<i style="background:${color}"></i>` : ""}${label}</button>`;
  const none = shown.every((x) => !x.stops.some(has)) && !ideas.some(has);
  const canFind = unmapped.some((it) => !it.geoFailed);
  const row = (it, n, color) => `<button class="mp-row" data-action="mapFocus" data-id="${it.id}"><span class="n" style="background:${color}">${n}</span><span class="t">${esc(it.title)}</span>${has(it) ? "" : `<span class="muted small">not on map</span>`}</button>`;
  return `<div class="mp">
    <div class="mp-chips">${chip("all", "All days")}${t.days.map((d, i) => chip(i, `Day ${i + 1}`, colorOf(i))).join("")}</div>
    <div class="mp-host" id="mapHost"><div class="mp-load">${M.failed ? "Couldn't load the map. Check your connection." : "Loading map…"}</div></div>
    <div class="mp-bar">
      ${unmapped.length
        ? `<p class="muted small">${unmapped.length} place${unmapped.length > 1 ? "s aren't" : " isn't"} on the map yet. ${S.analysing ? esc(S.analysing) : canFind ? `<button class="link" data-action="mapFind">Find them</button>` : "Edit their location to fix it."}</p>`
        : none ? `<p class="muted small">${M.sel === "all" ? "Nothing to show yet. Add places and they appear here." : "Nothing on the map for this day yet."}</p>` : `<p class="muted small">Tap any pin to go there from where you are, tick it off, or add it to a day.</p>`}
      <div class="mp-tog">
        <button class="btn-s ${M.ideas ? "on" : ""}" data-action="mapIdeas" aria-pressed="${M.ideas}"><svg class=i aria-hidden=true><use href=icons.svg#ideas /></svg> Ideas</button>
        <button class="btn-s ${M.list ? "on" : ""}" data-action="mapList" aria-pressed="${M.list}"><svg class=i aria-hidden=true><use href=icons.svg#note /></svg> ${M.list ? "Hide list" : "Show list"}</button>
      </div>
    </div>
    ${M.list ? `<div class="mp-list">${shown.map((x) => {
      let n = 0;
      return x.stops.length ? `<h4>Day ${x.i + 1}${x.d.title ? " · " + esc(x.d.title) : ""}</h4>${x.stops.map((it) => row(it, has(it) ? ++n : "–", colorOf(x.i))).join("")}` : "";
    }).join("")}${ideas.length ? `<h4>Ideas</h4>${ideas.map((it) => row(it, "<svg class=i aria-hidden=true><use href=icons.svg#ideas /></svg>", IDEA)).join("")}` : ""}</div>` : ""}
  </div>`;
}

/* ---------------------------------------------------------------- leaflet */
function loadLeaflet() {
  if (M.L) return Promise.resolve(M.L);
  if (M.loading) return M.loading;
  M.loading = new Promise((resolve, reject) => {
    if (window.L?.map) return resolve(window.L);
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = LEAFLET + "leaflet.css";
    document.head.append(css);
    const js = document.createElement("script");
    js.src = LEAFLET + "leaflet.js";
    js.onload = () => (window.L ? resolve(window.L) : reject(new Error("no L")));
    js.onerror = () => reject(new Error("load failed"));
    document.head.append(js);
  }).then((L) => (M.L = L), (e) => { M.failed = true; M.loading = null; M.ctx.render(); throw e; });
  return M.loading;
}

// The small day map in the Plan side panel (laptop and upright tablet): its own Leaflet map, same pins, no popups.
const MINI = { map: null, el: null, layer: null, sig: "" };
function syncMini(ctx) {
  const host = document.getElementById("sideMap");
  const { S } = ctx;
  if (!host || !S.trip) return;
  if (!M.L) {
    if (M.failed) host.innerHTML = `<div class="mp-load">Map not available offline.</div>`;
    else loadLeaflet().then(() => syncMini(ctx)).catch(() => {});
    return;
  }
  const L = M.L;
  const sel = host.dataset.day === "all" ? "all" : Number(host.dataset.day) || 0;
  const days = S.trip.days.map((d, i) => ({ i, pts: ctx.dayItems(d.id).filter(has) })).filter((x) => sel === "all" || x.i === sel);
  const empty = !days.some((x) => x.pts.length);
  host.innerHTML = "";
  if (!MINI.el) { MINI.el = document.createElement("div"); MINI.el.className = "mp-canvas"; }
  host.append(MINI.el);
  if (empty) host.insertAdjacentHTML("beforeend", `<div class="mp-note">Pins show up here as stops get a place.</div>`);
  if (!MINI.map) {
    MINI.map = L.map(MINI.el, { zoomControl: false, attributionControl: true }).setView([20, 0], 2);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a>' }).addTo(MINI.map);
    MINI.layer = L.layerGroup().addTo(MINI.map);
    MINI.sig = "";
  }
  MINI.map.invalidateSize();
  // On a phone the route map sits in the middle of the page: one finger must scroll the page, not drag the map (pinch and the Open map tab still work).
  if (host.classList.contains("mini-map")) MINI.map.dragging.disable(); else MINI.map.dragging.enable();
  const fb = empty ? emptyView(ctx, sel) : null;
  const sig = JSON.stringify([S.tripId, sel, days.map((x) => x.pts.map((p) => [p.id, p.lat, p.lng, !!p.done])), fb]);
  if (sig === MINI.sig) return;
  MINI.sig = sig;
  MINI.layer.clearLayers();
  const bounds = [];
  for (const x of days) {
    const color = colorOf(x.i);
    if (x.pts.length > 1) L.polyline(x.pts.map((p) => [p.lat, p.lng]), { color, weight: 3, opacity: 0.8 }).addTo(MINI.layer);
    x.pts.forEach((p, k) => {
      L.marker([p.lat, p.lng], { icon: L.divIcon({ className: "", html: `<div class="mp-w"><div class="mp-pin ${p.done ? "done" : ""}" style="background:${color}"><span>${k + 1}</span></div></div>`, iconSize: [30, 30], iconAnchor: [15, 30] }), title: p.title, interactive: false }).addTo(MINI.layer);
      bounds.push([p.lat, p.lng]);
    });
  }
  if (empty) fitView(MINI.map, fb, 28, 13);
  else if (bounds.length === 1) MINI.map.setView(bounds[0], 14);
  else MINI.map.fitBounds(bounds, { padding: [28, 28], maxZoom: 15 });
}

function sync(ctx) {
  const { S } = ctx;
  syncMini(ctx);
  if (S.tab !== "map" || !S.trip) { M.scrolled = false; return; }
  const host = document.getElementById("mapHost");
  if (!host) return;
  if (!M.L) { loadLeaflet().then(() => sync(ctx)).catch(() => {}); return; }
  const L = M.L;
  if (!M.el) {
    M.el = document.createElement("div");
    M.el.className = "mp-canvas";
  }
  host.append(M.el);
  if (!M.map) {
    M.map = L.map(M.el, { zoomControl: true, attributionControl: true }).setView([20, 0], 2);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(M.map);
    M.layer = L.layerGroup().addTo(M.map);
    M.map.on("popupopen popupclose", () => M.ctx?.syncLayers?.());
  }
  M.map.invalidateSize();
  // Opening the tab brings the day chips and the map to the top of the screen (the trip header is tall).
  if (!M.scrolled) {
    M.scrolled = true;
    window.scrollTo(0, Math.max(0, window.scrollY + host.parentElement.getBoundingClientRect().top - 62));
  }
  draw(ctx);
}

// A short name for the label beside a pin: the first words of the title, never more than 22 characters.
const short = (t) => { const x = String(t || "").replace(/\s+/g, " ").trim(); return x.length <= 22 ? x : x.slice(0, 21).replace(/\s\S*$/, "") + "…"; };
const lbl = (t) => `<span class="mp-lbl">${String(short(t)).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]))}</span>`;
const pinIcon = (n, color, it) => M.L.divIcon({ className: "", html: `<div class="mp-w ${it.done ? "done" : ""}"><div class="mp-pin ${it.done ? "done" : ""}" style="background:${color}"><span>${n}</span></div>${lbl(it.title)}</div>`, iconSize: [30, 30], iconAnchor: [15, 30], popupAnchor: [0, -28] });
// Ideas are hollow rings; backups are lighter, dashed pins with no number.
const ideaIcon = (it) => M.L.divIcon({ className: "", html: `<div class="mp-w ring"><div class="mp-pin idea"></div>${lbl(it.title)}</div>`, iconSize: [20, 20], iconAnchor: [10, 10], popupAnchor: [0, -10] });
const backupIcon = (it, color) => M.L.divIcon({ className: "", html: `<div class="mp-w bk"><div class="mp-pin bk" style="background:${color}"><span>↻</span></div>${lbl(it.title)}</div>`, iconSize: [22, 22], iconAnchor: [11, 22], popupAnchor: [0, -20] });

// Redraws pins and lines only when what they show has changed.
function draw(ctx) {
  const { S } = ctx;
  const { shown, ideas } = data(ctx);
  const pick = (it) => [it.id, it.title, it.lat, it.lng, it.dayId, it.order, it.category, !!it.done, it.backupFor || 0];
  const sig = JSON.stringify([M.sel, M.ideas, S.trip.days.map((d) => d.id), shown.map((x) => x.stops.map(pick)), ideas.map(pick), backs(ctx).map((b) => pick(b.it))]);
  if (sig === M.sig) return;
  M.sig = sig;
  const L = M.L;
  M.layer.clearLayers();
  M.markers.clear();
  const bounds = [];
  for (const g of ideas) {
    if (!has(g)) continue;
    const m = L.marker([g.lat, g.lng], { icon: ideaIcon(g), title: g.title }).bindPopup(() => popup(ctx, g, null), popOpts()).addTo(M.layer);
    M.markers.set(g.id, m);
    bounds.push([g.lat, g.lng]);
  }
  for (const x of shown) {
    const color = colorOf(x.i);
    const pts = x.stops.filter(has);
    if (pts.length > 1) L.polyline(pts.map((p) => [p.lat, p.lng]), { color, weight: 4, opacity: 0.8 }).addTo(M.layer);
    pts.forEach((p, k) => {
      const m = L.marker([p.lat, p.lng], { icon: pinIcon(k + 1, color, p), title: p.title, zIndexOffset: 100 }).bindPopup(() => popup(ctx, p, x.i), popOpts()).addTo(M.layer);
      M.markers.set(p.id, m);
      bounds.push([p.lat, p.lng]);
    });
  }
  for (const b of backs(ctx)) {
    const m = L.marker([b.it.lat, b.it.lng], { icon: backupIcon(b.it, colorOf(b.day)), title: b.it.title + " (backup)" }).bindPopup(() => popup(ctx, b.it, b.day, b.main), popOpts()).addTo(M.layer);
    M.markers.set(b.it.id, m);
    bounds.push([b.it.lat, b.it.lng]);
  }
  const key = String(M.sel) + (M.ideas ? "i" : "") + ":" + S.tripId + (bounds.length ? "" : "-empty");
  if (!bounds.length && key !== M.fitKey) {
    M.fitKey = key;
    fitView(M.map, emptyView(ctx, M.sel), 36, 13);
  } else if (bounds.length && key !== M.fitKey) {
    M.fitKey = key;
    if (bounds.length === 1) M.map.setView(bounds[0], 13);
    else M.map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
  }
}

// Backup stops that have a place on the map and whose main stop is on a shown day. Lighter pins; they never join the route line.
function backs(ctx) {
  const { S } = ctx;
  const out = [];
  for (const it of S.items) {
    if (!it.backupFor || !has(it)) continue;
    const main = S.items.find((x) => x.id === it.backupFor);
    const day = main ? S.trip.days.findIndex((d) => d.id === main.dayId) : -1;
    if (day < 0 || (M.sel !== "all" && M.sel !== day)) continue;
    out.push({ it, day, main });
  }
  return out;
}

// Google Maps directions from where you are now through the rest of the day (this stop onward, done stops skipped).
// With no origin Google starts from the phone's current location. At most 9 stops between (the URL limit).
export function restOfDayUrl(ctx, it) {
  const day = ctx.S.trip.days.find((d) => d.id === it.dayId);
  if (!day) return "";
  const list = ctx.dayItems(day.id).filter((x) => !x.rest && !x.done);
  const from = Math.max(0, list.findIndex((x) => x.id === it.id));
  const pts = list.slice(from).map((x) => (has(x) ? `${x.lat},${x.lng}` : [x.location || x.title, ctx.S.trip.destination].filter(Boolean).join(", ")));
  if (!pts.length) return "";
  const q = new URLSearchParams({ api: "1", destination: pts[pts.length - 1] });
  if (pts.length > 1) q.set("waypoints", pts.slice(0, -1).slice(0, 9).join("|"));
  return "https://www.google.com/maps/dir/?" + q.toString();
}

function popup(ctx, it, dayIdx, mainStop) {
  const { S, esc } = ctx;
  const cat = ctx.CATEGORIES[it.category] || ctx.CATEGORIES.other;
  const days = S.trip.days;
  const isBk = !!it.backupFor;
  const where = isBk ? `Backup for ${esc(mainStop?.title || "a stop")} · Day ${dayIdx + 1}` : dayIdx == null ? "In your ideas" : `Day ${dayIdx + 1}`;
  const onDay = dayIdx != null && !isBk;
  const rest = onDay ? restOfDayUrl(ctx, it) : "";
  const want = typeof M.sel === "number" ? M.sel : nearestDay(ctx, it);
  const add = dayIdx == null && days.length
    ? `<button class="btn-s primary" data-action="mapAdd" data-id="${it.id}" data-day="${want}">Add to Day ${want + 1}</button>` : "";
  const others = dayIdx == null && days.length > 1
    ? `<div class="mp-pop-more">or ${days.map((d, i) => (i === want ? "" : `<button class="btn-s" data-action="mapAdd" data-id="${it.id}" data-day="${i}">Day ${i + 1}</button>`)).join("")}</div>` : "";
  return `<b>${esc(it.title)}</b><p class="muted small">${cat.icon} ${cat.label} · ${where}</p>
    <div class="mp-pop-acts">${add}<a class="btn-s ${add ? "" : "primary"}" data-go href="${esc(ctx.directionsUrl(it))}" target="_blank" rel="noopener">Go here now</a>${onDay ? `<button class="btn-s ${it.done ? "on" : ""}" data-action="mapDone" data-id="${it.id}">${it.done ? "Done ✓ (undo)" : "Done"}</button>` : ""}</div>
    ${rest && !it.done ? `<div class="mp-pop-more"><a class="btn-s" data-rest href="${esc(rest)}" target="_blank" rel="noopener">Route the rest of ${dayIdx === ctx.today() ? "today" : `Day ${dayIdx + 1}`} from here</a></div>` : ""}${others}`;
}

// The day whose stops are closest to a place (for the suggested "Add to Day N").
function nearestDay(ctx, it) {
  let best = 0, bd = Infinity;
  ctx.S.trip.days.forEach((d, i) => {
    for (const s of ctx.dayItems(d.id).filter(has)) {
      const dd = (s.lat - it.lat) ** 2 + (s.lng - it.lng) ** 2;
      if (dd < bd) { bd = dd; best = i; }
    }
  });
  return best;
}

function focus(id) {
  const m = M.markers.get(id);
  if (!m || !M.map) return;
  window.scrollTo(0, Math.max(0, window.scrollY + M.el.parentElement.getBoundingClientRect().top - 62));
  M.map.setView(m.getLatLng(), Math.max(M.map.getZoom(), 14));
  m.openPopup();
}
