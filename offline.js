// Use offline (strip-back Job 7): what is on this phone, a quiet bar while changes wait to sync, and a manual refresh.
// Firestore's local cache keeps stops, ideas, bookings, packing, budget and notes; docs.js keeps document files; this module
// also keeps the cover and idea pictures in Cache Storage (sw.js serves them back when there is no signal).
const PICS = "trips-pics-v1";

const CSS = `
.off-bar { margin: 0 0 12px; padding: 10px 12px; border-radius: 12px; background: var(--accent-soft); display: flex; gap: 10px; align-items: center; font-size: 14px; }
.off-bar .i { width: 18px; height: 18px; flex: none; }
.off-list { list-style: none; margin: 14px 0; padding: 0; }
.off-list li { display: flex; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--line); align-items: flex-start; }
.off-list .i { width: 22px; height: 22px; flex: none; color: var(--accent); }
.off-list b { display: block; }
.off-list small { color: var(--muted); }
.off-need { margin: 18px 0; }
.off-need h4 { margin: 0 0 4px; }
.off-act { margin: 16px 0 24px; }
.off-act button { width: 100%; min-height: 52px; font-size: 16px; }
`;

export function init(ctx) {
  const { S, esc } = ctx;
  document.head.append(Object.assign(document.createElement("style"), { id: "css-offline", textContent: CSS }));
  const ic = (n) => `<svg class=i aria-hidden=true><use href=icons.svg#${n} /></svg>`;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;
  let offT = null, picCount = 0, warming = false, syncedAt = 0, lastN = -1, lastOff = null;

  /* ------------------------------------------------------------ pictures */
  function picUrls() {
    const t = S.trip;
    if (!t) return [];
    const urls = new Set();
    const add = (u) => { const s = u ? ctx.coverSrc?.(u) || ctx.safeUrl(u) : ""; if (s && /^https?:/.test(s)) urls.add(s); };
    try { add(ctx.coverOf(t)); (ctx.coversOf(t) || []).slice(0, 6).forEach(add); } catch {}
    for (const it of S.items) add(it.image);
    return [...urls];
  }
  async function countPics() {
    if (!window.caches) return 0;
    const c = await caches.open(PICS);
    const have = new Set((await c.keys()).map((r) => r.url));
    return picUrls().filter((u) => have.has(u)).length;
  }
  async function warmPics() {
    if (!window.caches || navigator.onLine === false) return;
    const c = await caches.open(PICS);
    for (const u of picUrls().slice(0, 60)) {
      try {
        if (await c.match(u)) continue;
        const r = await fetch(u, { mode: "no-cors" });
        await c.put(u, r);
      } catch {}
    }
    const keys = await c.keys(); // keep the folder small: oldest first out
    for (const k of keys.slice(0, Math.max(0, keys.length - 150))) await c.delete(k);
  }
  async function warm(manual) {
    if (warming || !S.trip) return;
    warming = true;
    try {
      await warmPics();
      await ctx.docWarm?.();
      syncedAt = Date.now();
      picCount = await countPics();
      if (manual) ctx.toast("Everything is saved on this phone.", 3000);
    } finally { warming = false; if (S.tab === "offline") ctx.render(); }
  }

  /* ------------------------------------------------------------ the quiet bar */
  const waiting = () => S.store?.pendingCount?.() || 0;
  const offline = () => navigator.onLine === false;
  const barText = (n, off) => (off ? (n ? `Offline. ${plural(n, "change")} will sync when you are back.` : "Offline. You can keep planning and ticking things off. It all syncs when you are back.") : `${plural(n, "change")} waiting to sync.`);
  function bar() {
    const n = waiting(), off = offline();
    if (!off && !n) return "";
    const text = barText(n, off);
    return `<div class="off-bar" id="offBar" role="status">${ic("cloud-off")}<span>${esc(text)}</span></div>`;
  }
  ctx.slot("planTop", bar);
  ctx.slot("kitTop", bar);
  // The bar is the only thing that changes: update its text in place, and only draw the screen when the bar has to appear (offline at once,
  // online once changes have waited about 2 s, so a quick save never flashes it).
  let barT = 0;
  const onScreen = () => S.trip && ["plan", "tobook", "packing", "budget"].includes(S.tab) && !ctx.$modal.open;
  const refreshBar = () => {
    const n = waiting(), off = offline();
    if (n === lastN && off === lastOff) return;
    lastN = n; lastOff = off;
    const el = document.getElementById("offBar");
    if (!off && !n) { el?.remove(); clearTimeout(barT); return; }
    if (el) { const sp = el.querySelector("span"); if (sp) sp.textContent = barText(n, off); return; }
    const show = () => { if (onScreen() && !document.getElementById("offBar") && (waiting() || offline())) ctx.render(); };
    clearTimeout(barT);
    if (off) show(); else barT = setTimeout(show, 2000);
  };
  window.addEventListener("online", () => { refreshBar(); warm(); });
  window.addEventListener("offline", refreshBar);
  let syncing = false; // one subscription for the whole session, not one per trip opened
  ctx.on("open", () => { if (!syncing) { syncing = true; S.store?.onSync?.(() => refreshBar()); } warm(); });
  ctx.on("trip", () => { clearTimeout(offT); offT = setTimeout(() => warm(), 4000); });

  /* ------------------------------------------------------------ the screen */
  const mb = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB");
  function status() {
    const t = S.trip;
    const ideas = ctx.ideas().length, stops = S.items.length - ideas;
    const ex = (t.extras || []).length + (t.spends || []).length;
    const rates = new Set((t.extras || []).filter((e) => e.rate > 0 && e.currency && e.currency !== "INR").map((e) => `${e.currency}|${e.rateDate}`)).size;
    const docs = ctx.docOffline?.() || { total: 0, have: 0, bytes: 0 };
    const packs = (t.checklist || []).length, notes = (Array.isArray(t.tripNotes) ? t.tripNotes : []).length;
    const pics = picUrls().length;
    const cities = [...new Set(t.days.map((d) => (d.base || "").trim()).filter(Boolean))];
    return { ideas, stops, ex, rates, docs, packs, notes, pics, cities, wx: (t.weather?.days || []).length };
  }
  function view() {
    const t = S.trip, st = status(), E = esc;
    const ok = (title, sub) => `<li>${ic("check-circle")}<div><b>${title}</b><small>${sub}</small></div></li>`;
    const docsOk = st.docs.total === st.docs.have;
    const maps = st.cities.length ? `<li>${ic("download")}<div style="flex:1"><b>Maps of ${E(st.cities.slice(0, 4).join(", "))}${st.cities.length > 4 ? " and more" : ""}</b><small>Google Maps keeps these. Download each city there; offline Google Maps gives driving directions only.</small></div>
      <a class="btn-s" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(st.cities[0])}" target="_blank" rel="noopener">Open</a></li>` : "";
    return `<div class="offline">
      <h2>${E(t.name)} is ${offline() ? "here on this phone" : "ready offline"}</h2>
      <p class="muted">Everything below is on this phone. You can plan, edit and tick things off with no signal, and it all syncs when you are back online.</p>
      ${bar()}
      <ul class="off-list">
        ${ok("Plan, ideas and bookings", `${plural(t.days.length, "day")} · ${plural(st.stops, "stop")} · ${plural(st.ideas, "idea")} · ${plural((t.bookings || []).length, "booking")}${syncedAt ? " · refreshed " + ctx.ago(syncedAt) : ""}`)}
        ${st.docs.total ? ok("Documents", `${st.docs.have} of ${st.docs.total} saved on this phone${st.docs.bytes ? " · " + mb(st.docs.bytes) : ""}${docsOk ? "" : " · the rest need a connection once"}`) : ok("Documents", "None added yet")}
        ${ok("Packing, notes and budget", `${plural(st.packs, "packing or to-do item")} · ${plural(st.notes, "note")} · ${plural(st.ex, "expense")}${st.rates ? ` · ${plural(st.rates, "day's exchange rate", "days' exchange rates")} saved` : ""}`)}
        ${ok("Cover and photos", `${picCount} of ${st.pics} pictures${st.wx ? ` · weather for ${plural(st.wx, "day")}` : ""}`)}
        ${maps}
      </ul>
      <div class="off-need"><h4>Needs a connection</h4><p class="muted small">New weather, new exchange rates, ${S.aiUser ? "Gemini and Claude, " : ""}adding a place from a link, and map tiles you have not looked at before. Expenses use the last saved rate and correct themselves later.</p></div>
      <div class="off-act"><button class="primary" data-action="offWarm" ${offline() ? "disabled" : ""}>${ic("download")} Refresh the offline copy</button><p class="muted small" style="text-align:center">It also refreshes by itself each time you open the trip online.</p></div>
    </div>`;
  }
  ctx.tab({ id: "offline", icon: ic("download"), label: "Use offline", view, order: 64, more: true });
  ctx.action("offWarm", () => warm(true));
  ctx.offlineStatus = () => {
    if (!S.trip) return "";
    const n = waiting();
    if (offline()) return n ? `Offline · ${plural(n, "change")} waiting` : "Offline · everything here is saved";
    return n ? `${plural(n, "change")} waiting to sync` : picCount || syncedAt ? "Ready without a signal" : "Everything opens without a signal";
  };
}
