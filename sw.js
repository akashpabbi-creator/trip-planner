// Minimal service worker: makes the app installable (needed for "Share to Trips" on Android)
// and keeps the app shell available offline. Data sync is handled by Firestore itself.
// Bump CACHE on every release: a changed sw.js is what makes open apps show the "New version" refresh notice.
const CACHE = "trips-shell-v92";
// Firebase SDK and fonts live on other origins; versioned URLs, so cache-first is safe. Kept across shell bumps.
const CDN = "trips-cdn-v1";
const FBJS = ["firebase-app.js", "firebase-auth.js", "firebase-firestore.js"].map((f) => "https://www.gstatic.com/firebasejs/10.12.2/" + f);
// Leaflet (map.js) is loaded from the versioned unpkg path, so the Map keeps working offline once it has been opened or installed.
const LEAF = "https://unpkg.com/leaflet@1.9.4/dist/";
const LEAFLET = ["leaflet.js", "leaflet.css"].map((f) => LEAF + f);
const CDN_HOSTS = ["https://www.gstatic.com/firebasejs/", LEAF, "https://fonts.googleapis.com/", "https://fonts.gstatic.com/"];
async function cdnFetch(request) {
  const c = await caches.open(CDN);
  const hit = await c.match(request);
  const net = fetch(request).then((r) => {
    if (r.ok || (r.type === "opaque" && (request.url.includes("fonts.") || request.url.startsWith(LEAF)))) c.put(request, r.clone());
    return r;
  });
  // fonts.googleapis CSS: stale-while-revalidate; everything else cache-first.
  if (hit) { if (request.url.startsWith("https://fonts.googleapis.com/")) net.catch(() => {}); return hit; }
  return net;
}
const SHELL = ["./", "index.html", "styles.css", "app.js", "store.js", "unfurl.js", "smart.js", "discover.js", "profile.js", "linkinfo.js", "map.js", "social.js", "search.js", "capture.js", "kit.js", "changes.js", "undo.js", "connector-undo.js", "bookings.js", "notes.js", "share.js", "drive.js", "home.js", "dedupe.js", "connector.js", "mcp-config.js", "config.js", "manifest.webmanifest", "icons/icon.svg", "tokens.css", "icons.svg", "icons.js", "trip-hub.js", "plan.js", "stops.js", "ask.js", "ideas.js", "backups.js", "today.js", "docs.js", "local.js", "budget.js", "packing-hints.js", "phrases.js", "phrases-data.js", "offline.js", "shortcuts.js", "confirm.js", "icons/icon-192.png", "icons/icon-512.png"];
// Android "Share" to the installed app arrives as a POST (multipart: images + title/text/url). Images wait in
// Cache "share-inbox" until the app reads them (capture.js); text and links ride along in the redirect URL.
const INBOX = "share-inbox";
const DOC_INBOX = "share-docs"; // shared PDFs wait here until docs.js asks which booking they belong to
const PICS = "trips-pics-v1"; // cover and idea pictures kept for offline (offline.js fills it; served back when there is no signal)
const DOCS = "trips-docs-v1"; // documents kept on this phone (docs.js): never cleared by a shell update
async function takeShare(form, cache) {
  const images = form.getAll("images").filter((f) => f && typeof f === "object" && String(f.type).startsWith("image/")).slice(0, 8);
  for (const k of await cache.keys()) await cache.delete(k);
  let saved = 0;
  for (const f of images) await cache.put("shared-image/" + saved++, new Response(f, { headers: { "Content-Type": f.type } }));
  const pdfs = form.getAll("images").filter((f) => f && typeof f === "object" && f.type === "application/pdf").slice(0, 4);
  if (pdfs.length) {
    const dc = await caches.open(DOC_INBOX);
    for (const k of await dc.keys()) await dc.delete(k);
    let n = 0;
    for (const f of pdfs) await dc.put("shared-doc/" + n++ + "/" + encodeURIComponent(f.name || "document.pdf"), new Response(f, { headers: { "Content-Type": "application/pdf" } }));
  }
  const q = new URLSearchParams({ shared: "1" });
  for (const k of ["url", "text", "title"]) {
    const v = form.get(k);
    if (typeof v === "string" && v.trim()) q.set(k, v.trim().slice(0, 2000));
  }
  if (pdfs.length) q.set("docs", String(pdfs.length));
  if (saved) q.set("images", String(saved)); // so the app knows pictures are waiting even when no trip is open yet
  return { url: "./?" + q, saved };
}
async function handleShare(request) {
  let url = "./";
  try {
    url = (await takeShare(await request.formData(), await caches.open(INBOX))).url;
  } catch (e) {}
  return Response.redirect(new URL(url, self.registration.scope).href, 303);
}
self.addEventListener("install", (e) =>
  e.waitUntil(
    // cache: "reload" skips the browser's own HTTP cache so the installed copy is one whole, fresh release.
    Promise.all(SHELL.map((f) => fetch(f + "?r=" + CACHE, { cache: "reload" }).then(async (r) => { if (!r.ok) throw new Error(f + " " + r.status); return [f, new Response(await r.blob(), { headers: r.headers })]; })))
      .then((all) => caches.open(CACHE).then((c) => Promise.all(all.map(([f, r]) => c.put(f, r)))))
      .then(() => caches.open(CDN).then((c) => Promise.all(FBJS.map((u) => c.match(u).then((h) => h || c.add(new Request(u, { mode: "cors" })))))).catch(() => {})) // best effort
      .then(() => caches.open(CDN).then((c) => Promise.all(LEAFLET.map((u) => c.match(u).then((h) => h || c.add(new Request(u, { mode: "cors" })).catch(() => {}))))).catch(() => {})) // best effort, never fails the install
      .then(() => self.skipWaiting())
  )
);
// A newer release may already be installing: never delete its copy, only older ones.
const newer = (k) => /^trips-shell-v\d+$/.test(k) && +k.slice(13) > +CACHE.slice(13);
self.addEventListener("activate", (e) =>
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== CDN && k !== INBOX && k !== DOCS && k !== PICS && k !== DOC_INBOX && !newer(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
);
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === "POST" && url.href === new URL("./", self.registration.scope).href) return e.respondWith(handleShare(e.request));
  if (e.request.method === "GET" && CDN_HOSTS.some((h) => url.href.startsWith(h))) return e.respondWith(cdnFetch(e.request));
  // Pictures from other sites (covers, ideas, map tiles): network first, and the saved copy when offline.
  if (e.request.method === "GET" && url.origin !== location.origin && e.request.destination === "image")
    return e.respondWith(fetch(e.request).catch(() => caches.open(PICS).then((c) => c.match(e.request.url)).then((r) => r || Response.error())));
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // The app shell comes from the installed copy first, never file by file from the network: the app opens at once on a slow or
  // hanging connection, and a page does not mix files from two releases (index.html also reloads once if a new release takes over before app.js has started). A new release installs whole in the background (the
  // install step above fails as a whole if any file fails, so the old copy stays), then app.js shows "New version ready".
  const nav = e.request.mode === "navigate";
  e.respondWith(
    caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true })
      .then((r) => r || fetch(e.request).catch(() => (nav ? c.match("index.html") : Response.error()))))
  );
});
