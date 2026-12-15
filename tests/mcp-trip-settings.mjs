// Connector C3 test: create_trip, set_preferences, covers, weather, Google Maps links, members, invite link, Drive folder; one Undo each.
// Weather, geocoder, Wikimedia/Openverse and image hosts are mocked. Run: node tests/mcp-trip-settings.mjs   (needs `cd mcp && npm i`, and the emulator bench in /tmp/claude-0/fbt)
import { spawnSync, spawn } from "child_process";
import { createServer } from "http";
import { mkdtempSync, writeFileSync, copyFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { createHash, randomBytes } from "crypto";
import { encodeFields, decodeFields } from "../mcp/src/firestore.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (!process.env.MCP_CHILD) {
  const dir = mkdtempSync(join(tmpdir(), "tp-mcp-"));
  writeFileSync(join(dir, "firebase.json"), JSON.stringify({ firestore: { rules: "firestore.rules" }, emulators: { firestore: { host: "127.0.0.1", port: 8080 }, auth: { host: "127.0.0.1", port: 9099 }, hub: { host: "127.0.0.1" }, logging: { host: "127.0.0.1" }, ui: { enabled: false } } }));
  copyFileSync(join(root, "firestore.rules"), join(dir, "firestore.rules"));
  const fb = process.env.FIREBASE_BIN || "/tmp/claude-0/fbt/node_modules/.bin/firebase";
  const r = spawnSync(fb, ["emulators:exec", "--only", "firestore,auth", "--project", "demo-trips", `MCP_CHILD=1 node ${fileURLToPath(import.meta.url)}`], { stdio: "inherit", cwd: dir });
  process.exit(r.status ?? 1);
}

const PORT = 8799, MOCK_PORT = 8798, W = `http://127.0.0.1:${PORT}`, ORIGIN = "http://localhost:9999";
const FS = "http://127.0.0.1:8080/v1/projects/demo-trips/databases/(default)/documents";
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + m); };

/* ---- mock outside world: Open-Meteo (/meteo), its geocoder (/geo), Commons (/commons), Openverse (/ov), image hosts (/img) */
const hits = [];
const mockSrv = createServer((q, r) => {
  hits.push(q.method + " " + q.url);
  const u = new URL(q.url, "http://x");
  const json = (o) => { r.setHeader("Content-Type", "application/json"); r.end(JSON.stringify(o)); };
  if (u.pathname === "/meteo/forecast") return json({ current: { temperature_2m: 21.4, weather_code: 2 } });
  if (u.pathname === "/geo/search") return json({ results: [{ latitude: 41.9, longitude: 12.5 }] });
  if (u.pathname === "/commons/w/api.php") {
    const pg = (i, title, w, h, extra = {}) => [String(i), { index: i, title, imageinfo: [{ url: `http://127.0.0.1:${MOCK_PORT}/img/${i}.jpg`, thumburl: `http://127.0.0.1:${MOCK_PORT}/img/${i}.jpg`, width: w, height: h, mime: "image/jpeg", descriptionurl: "https://commons.wikimedia.org/wiki/" + title,
      extmetadata: { Artist: { value: "<a href='x'>Diego Delso</a>" }, LicenseShortName: { value: "CC BY-SA 4.0" } }, ...extra }] }];
    return json({ query: { pages: Object.fromEntries([pg(1, "File:Rome Colosseum.jpg", 3000, 2000), pg(2, "File:Flag of Rome.jpg", 3000, 2000), pg(3, "File:Tall tower.jpg", 1500, 3000), pg(4, "File:Rome skyline.jpg", 2400, 1200)]) } });
  }
  if (u.pathname === "/ov/images/") return json({ results: [{ url: `http://127.0.0.1:${MOCK_PORT}/img/ov.jpg`, width: 2000, height: 1200, title: "Trevi at dawn", creator: "Jane", license: "by", license_version: "2.0", foreign_landing_url: "https://example.org/trevi" }] });
  if (u.pathname === "/img/page.html") { r.setHeader("Content-Type", "text/html"); return r.end("<html>"); }
  if (u.pathname === "/img/nohead.jpg") { if (q.method === "HEAD") { r.statusCode = 405; return r.end(); } r.statusCode = 206; r.setHeader("Content-Type", "image/jpeg"); return r.end("x"); }
  if (u.pathname === "/img/logo.svg") { r.setHeader("Content-Type", "image/svg+xml"); return r.end("<svg/>"); }
  if (/^\/img\//.test(u.pathname)) { r.setHeader("Content-Type", "image/jpeg"); return r.end(q.method === "HEAD" ? undefined : "jpgdata"); }
  r.statusCode = 404; r.end("{}");
}).listen(MOCK_PORT, "127.0.0.1");
process.on("exit", () => mockSrv.close());

/* ---- the Worker */
const persist = mkdtempSync(join(tmpdir(), "tp-wr-"));
const worker = spawn(join(root, "mcp/node_modules/.bin/wrangler"), ["dev", "--local", "--port", String(PORT), "--ip", "127.0.0.1", "--persist-to", persist,
  "--var", "FIREBASE_PROJECT:demo-trips", "--var", `OPEN_METEO_URL:http://127.0.0.1:${MOCK_PORT}/meteo/forecast`, "--var", `GEOCODE_URL:http://127.0.0.1:${MOCK_PORT}/geo/search`, "--var", `COMMONS_URL:http://127.0.0.1:${MOCK_PORT}/commons/w/api.php`, "--var", `OPENVERSE_URL:http://127.0.0.1:${MOCK_PORT}/ov/images/`, "--var", "ALLOW_INSECURE_URLS:1", "--var", "FIREBASE_API_KEY:x", "--var", `ALLOWED_ORIGIN:${ORIGIN}`, "--var", `CONNECT_URL:${ORIGIN}/trip-planner/connect.html`,
  "--var", "FIRESTORE_HOST:http://127.0.0.1:8080", "--var", "IDENTITY_URL:http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:lookup", "--var", "SECURETOKEN_URL:http://127.0.0.1:9099/securetoken.googleapis.com/v1/token"],
  { cwd: join(root, "mcp"), stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, WRANGLER_SEND_METRICS: "false", NO_COLOR: "1" } });
let wlog = "";
worker.stdout.on("data", (d) => (wlog += d)); worker.stderr.on("data", (d) => (wlog += d));
const stop = () => { try { worker.kill("SIGKILL"); } catch {} };
process.on("exit", stop);
for (let i = 0; ; i++) {
  if (await fetch(W + "/").then((r) => r.ok, () => false)) break;
  if (i > 120) { console.log(wlog); console.log("  FAIL worker did not start"); process.exit(1); }
  await new Promise((r) => setTimeout(r, 500));
}

/* ---- helpers */
async function signIn(email) {
  const tok = JSON.stringify({ sub: email, email, email_verified: true, name: email.split("@")[0] });
  const r = await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=x", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ postBody: `id_token=${encodeURIComponent(tok)}&providerId=google.com`, requestUri: "http://localhost", returnIdpCredential: true, returnSecureToken: true }),
  });
  return await r.json();
}
const fsReq = async (method, path, body, token = "owner") => {
  const r = await fetch(FS + path, { method, headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => ({})) };
};
const seed = (col, id, data) => fsReq("POST", `/${col}?documentId=${id}`, { fields: encodeFields(data) });
const b64u = (b) => Buffer.from(b).toString("base64url");

async function connect({ email, redirect = "https://claude.ai/api/mcp/auth_callback", secret = false, origin = ORIGIN, name = "Claude" }) {
  const who = await signIn(email);
  const reg = await (await fetch(W + "/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
    client_name: name, redirect_uris: [redirect], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
    token_endpoint_auth_method: secret ? "client_secret_post" : "none" }) })).json();
  const verifier = b64u(randomBytes(32)), challenge = b64u(createHash("sha256").update(verifier).digest());
  const q = new URLSearchParams({ response_type: "code", client_id: reg.client_id, redirect_uri: redirect, state: "st-" + email, code_challenge: challenge, code_challenge_method: "S256", resource: W + "/mcp", scope: "trips" });
  const a1 = await fetch(`${W}/authorize?${q}`);
  const page = await a1.text();
  const handle = /name="handle" value="([^"]+)"/.exec(page)?.[1];
  const cookie = (a1.headers.getSetCookie?.() || []).map((c) => c.split(";")[0]).join("; ");
  const a2 = await fetch(W + "/authorize", { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie, Origin: W },
    body: new URLSearchParams({ handle: handle || "", decision: "approve" }) });
  const loc = a2.headers.get("Location") || "";
  const id = new URL(loc, "http://x").searchParams.get("id");
  const done = await fetch(W + "/connect/complete", { method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify({ id, refreshToken: who.refreshToken }) });
  const dj = await done.json().catch(() => ({}));
  const out = { reg, page, consentStatus: a1.status, loc, doneStatus: done.status, dj, who };
  if (dj.redirectTo) {
    const cb = new URL(dj.redirectTo);
    out.callbackOk = cb.origin + cb.pathname === redirect && cb.searchParams.get("state") === "st-" + email;
    const tok = await (await fetch(W + "/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({
      grant_type: "authorization_code", code: cb.searchParams.get("code"), redirect_uri: redirect, client_id: reg.client_id, code_verifier: verifier, ...(secret ? { client_secret: reg.client_secret } : {}) }) })).json();
    out.token = tok;
  }
  return out;
}
let rid = 0;
const mcp = async (token, method, params) => {
  const r = await fetch(W + "/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rid, method, params }) });
  return { status: r.status, j: await r.json().catch(() => null) };
};
const tool = async (token, name, args = {}) => {
  const { j } = await mcp(token, "tools/call", { name, arguments: args });
  const t = j?.result?.content?.[0]?.text ?? "";
  let v; try { v = JSON.parse(t); } catch { v = t; }
  return { isError: !!j?.result?.isError, v };
};


/* ---- seed: Alice owns Rome (a Rome place with typical weather) and Kerala (forecast); Bob is a member of Kerala only */
const day = (n, base = "") => ({ id: "r" + n, title: "", base, notes: "" });
const wx = (kind) => ({ kind, tz: "Europe/Rome", fetchedAt: 1, for: "x", days: [{ i: 0, max: 24, min: 14, rain: 0, rainPct: null, icon: "sun", sunrise: "06:31", sunset: "19:48" }, { i: 1, max: 19, min: 12, rain: 4.2, rainPct: 70, icon: "rain", sunrise: "06:30", sunset: "19:49" }] });
await seed("aiUsers", "alice@example.com", { on: true });
await seed("aiUsers", "bob@example.com", { on: true });
await seed("trips", "R1", { name: "Rome", destination: "Rome, Italy", startDate: "2027-04-10", currency: "EUR", budget: 100000, days: [day(1, "Rome"), day(2, "Rome"), day(3, "Rome")],
  owner: "alice@example.com", members: ["alice@example.com"], memberNames: { "alice@example.com": "Alice" }, extras: [], place: { lat: 41.9, lng: 12.5, covers: ["https://upload.wikimedia.org/a.jpg", "https://upload.wikimedia.org/b.jpg"] }, weather: wx("typical") });
await seed("trips", "K1", { name: "Kerala", destination: "Kochi, India", startDate: "2027-05-01", currency: "INR", budget: 0, days: [day(1), day(2)],
  owner: "alice@example.com", members: ["alice@example.com", "bob@example.com"], memberNames: { "alice@example.com": "Alice", "bob@example.com": "Bob" }, extras: [], weather: wx("forecast") });
const it = (t, id, o) => seed(`trips/${t}/items`, id, { category: "sight", dayId: null, order: 0, addedBy: "alice@example.com", addedAt: 1000, ...o });
await it("R1", "s1", { title: "Colosseum", dayId: "r1", order: 0, lat: 41.8902, lng: 12.4922, placeId: "ChIJrRMgU7ZhLxMRxAOFkC7I8Sg", mapsUrl: "https://www.google.com/maps/place/Colosseum", travel: { mode: "taxi", minutes: 15, fromPrevDay: true } });
await it("R1", "s2", { title: "Roman Forum", dayId: "r1", order: 1, lat: 41.8925, lng: 12.4853, done: true, travel: { mode: "walk", minutes: 8 } });
await it("R1", "s3", { title: "Rest", dayId: "r1", order: 2, rest: true, category: "other" });
await it("R1", "s4", { title: "Pantheon", dayId: "r1", order: 3, location: "Piazza della Rotonda, Rome", travel: { mode: "transit", minutes: 20 } });
await it("R1", "s5", { title: "Trastevere dinner", dayId: "r1", order: 4, lat: 41.889, lng: 12.47, category: "food", travel: { mode: "flight", minutes: 5 } });
await it("R1", "b1", { title: "Backup museum", dayId: null, backupFor: "s1", lat: 41.9, lng: 12.5 });

const A = await connect({ email: "alice@example.com" });
const T = A.token.access_token;
const B = await connect({ email: "bob@example.com", redirect: "https://claude.ai/api/mcp/auth_callback", name: "Gemini" });
const TB = B.token.access_token;
const docOf = async (path) => { const r = await fsReq("GET", path); return r.s === 200 ? { id: path.split("/").pop(), ...decodeFields(r.j.fields) } : null; };
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const noStamp = (o) => { const { updatedAt, updatedBy, updatedByName, ...r } = o || {}; return JSON.stringify(sorted(r)); };

console.log("(a) create_trip");
const t0 = (await tool(T, "list_trips")).v.length;
const c1 = await tool(T, "create_trip", { name: "Goa getaway", destination: "Goa, India", startDate: "2027-11-20", days: 4, currency: "inr", budget: 60000 });
ok(!c1.isError && c1.v.created === true && c1.v.trip.days === 4, "a trip is created: " + JSON.stringify(c1.v).slice(0, 140));
const lt = (await tool(T, "list_trips")).v;
const goa = lt.find((x) => x.name === "Goa getaway");
ok(lt.length === t0 + 1 && goa?.days === 4 && goa.startDate === "2027-11-20" && goa.currency === "INR" && goa.budget === 60000 && goa.owner === "alice@example.com", "list_trips shows it with the right dates, days, currency, budget and owner");
const g = await docOf("/trips/" + c1.v.trip.id);
ok(g.members.length === 1 && g.members[0] === "alice@example.com" && g.owner === "alice@example.com" && g.memberNames["alice@example.com"] && g.days.length === 4 && g.days.every((d) => d.id && d.title === "" && d.base === "" && d.notes === "") && Array.isArray(g.extras) && g.profile?.diet && g.createdAt > 0, "stored in the same shape home.js writes (owner, members, memberNames, empty days with ids, extras, profile, createdAt)");
const c2 = await tool(T, "create_trip", { name: "goa getaway", destination: "Goa, India", startDate: "2027-11-20", days: 4 });
ok(c2.v.created === false && (await tool(T, "list_trips")).v.length === t0 + 1, "the same trip again is not created twice");
ok((await tool(T, "create_trip", { name: "x", days: 99 })).isError && (await tool(T, "create_trip", { name: "x", startDate: "20-11-2027" })).isError && (await tool(T, "create_trip", { name: "" })).isError, "bad days, dates and an empty name are refused");
const u1 = await tool(T, "undo_change", { trip: c1.v.trip.id, entry: c1.v.undoWith.entry });
ok(!u1.isError && (await docOf("/trips/" + c1.v.trip.id)) === null && (await tool(T, "list_trips")).v.length === t0, "Undo removes a trip that is still empty");
const c3 = await tool(T, "create_trip", { name: "Goa getaway", destination: "Goa, India", days: 2 });
await it(c3.v.trip.id, "g1", { title: "Palolem beach" });
const u2 = await tool(T, "undo_change", { trip: c3.v.trip.id, entry: c3.v.undoWith.entry });
ok(u2.isError && /filled in/.test(String(u2.v)) && (await docOf("/trips/" + c3.v.trip.id)), "Undo leaves a trip alone once something is in it");
const noDate = await tool(T, "create_trip", { name: "Someday", days: 1 });
ok(noDate.v.created && (await docOf("/trips/" + noDate.v.trip.id)).startDate === "" , "dates and destination are optional");

console.log("(b) set_preferences");
const p0 = await docOf("/trips/R1");
const sp = await tool(T, "set_preferences", { trip: "Rome", settings: { pace: "relaxed", travel: "transit", dayStart: "9:30", dayEnd: "21:00" }, profile: { diet: "Vegetarian, eats eggs.", rest: false, pace: "slow", home: "Bengaluru", linksToDays: false, travellers: 2 } });
const p1 = await docOf("/trips/R1");
ok(!sp.isError && p1.prefs.pace === "relaxed" && p1.prefs.travel === "transit" && p1.prefs.dayStart === "09:30" && p1.prefs.dayEnd === "21:00", "settings are written under trip.prefs with the keys the Settings screen uses: " + JSON.stringify(p1.prefs));
ok(p1.profile.diet === "Vegetarian, eats eggs." && p1.profile.rest === false && p1.profile.pace === "slow" && p1.profile.home === "Bengaluru" && p1.profile.splurges === true && p1.profile.food && p1.profile.linksToDays === false, "profile fields change and the rest keep the app's defaults");
const gt = (await tool(T, "get_trip", { trip: "Rome" })).v;
ok(gt.prefs.pace === "relaxed" && gt.profile.home === "Bengaluru" && gt.members?.[0]?.email === "alice@example.com", "get_trip returns prefs, profile and members");
ok((await tool(T, "set_preferences", { trip: "Rome", settings: { pace: "frantic" } })).isError && (await tool(T, "set_preferences", { trip: "Rome", settings: { dayEnd: "late" } })).isError && (await tool(T, "set_preferences", { trip: "Rome" })).isError, "bad values and an empty call are refused");
ok((await tool(T, "set_preferences", { trip: "Rome", settings: { pace: "relaxed" } })).v.changed === false, "an unchanged value says nothing changed");
await tool(T, "undo_change", { trip: "Rome", entry: sp.v.undoWith.entry });
const p2 = await docOf("/trips/R1");
ok(p2.prefs == null && p2.profile == null, "one Undo puts prefs and profile back");

console.log("(c) covers");
const sc = await tool(T, "suggest_covers", { trip: "Rome" });
const urls = (sc.v.choices || []).map((x) => x.url);
ok(urls[0] === "https://upload.wikimedia.org/a.jpg" && urls[1] === "https://upload.wikimedia.org/b.jpg", "the app's own picks come first");
ok(urls.some((u) => u.endsWith("/img/1.jpg")) && urls.some((u) => u.endsWith("/img/4.jpg")) && !urls.some((u) => u.endsWith("/img/2.jpg")) && !urls.some((u) => u.endsWith("/img/3.jpg")), "Commons photos are filtered like the app (flag and portrait photos are dropped)");
const co = sc.v.choices.find((x) => x.url.endsWith("/img/1.jpg"));
ok(co?.credit === "Diego Delso" && co.licence === "CC BY-SA 4.0" && co.source === "Wikimedia Commons" && sc.v.choices.some((x) => x.source === "Openverse" && x.licence === "CC BY 2.0"), "each has credit and licence (Commons and Openverse)");
if (!urls.some((u) => u.endsWith("/img/1.jpg"))) console.log("    debug choices:", JSON.stringify(sc.v).slice(0, 500), hits.slice(-6));
const base = `http://127.0.0.1:${MOCK_PORT}`;
const bad1 = await tool(T, "set_cover", { trip: "Rome", url: base + "/img/page.html" });
if (!/isn't an image/.test(String(bad1.v))) console.log("    debug bad1:", JSON.stringify(bad1.v).slice(0, 300));
ok(bad1.isError && /isn't an image/.test(String(bad1.v)) && (await docOf("/trips/R1")).coverUrl == null, "a link that is a web page is rejected and nothing is written");
ok((await tool(T, "set_cover", { trip: "Rome", url: base + "/img/logo.svg" })).isError, "an SVG is rejected");
ok((await tool(T, "set_cover", { trip: "Rome", url: base + "/nothing" })).isError, "a link that 404s is rejected");
const good = await tool(T, "set_cover", { trip: "Rome", url: base + "/img/1.jpg", credit: "Diego Delso, CC BY-SA 4.0, Wikimedia Commons" });
ok(!good.isError && (await docOf("/trips/R1")).coverUrl === base + "/img/1.jpg" && !good.v.warnings, "a real image is set as trip.coverUrl");
ok((await tool(T, "set_cover", { trip: "Rome", url: base + "/img/nohead.jpg" })).isError === false, "a host that refuses HEAD is checked with a ranged GET");
await tool(T, "undo_change", { trip: "Rome" });
await tool(T, "undo_change", { trip: "Rome", entry: good.v.undoWith?.entry });
const own = await tool(T, "set_cover", { trip: "Rome", url: "https://upload.wikimedia.org/b.jpg", credit: "app pick" });
const d1 = await docOf("/trips/R1");
ok(d1.coverPick === "https://upload.wikimedia.org/b.jpg" && d1.coverIdx === 1 && d1.coverUrl === "", "one of the app's own picks is written the way the app's picker writes it (coverPick, coverIdx, coverUrl empty)");
const nc = await tool(T, "set_cover", { trip: "Rome", url: base + "/img/ov.jpg" });
ok(nc.v.warnings?.length, "no credit gives a reminder to say where it came from");
await tool(T, "undo_change", { trip: "Rome", entry: nc.v.undoWith.entry });
await tool(T, "undo_change", { trip: "Rome", entry: own.v.undoWith.entry });
const d2 = await docOf("/trips/R1");
ok(d2.coverUrl == null && d2.coverPick == null, "Undo restores the cover fields");
ok((await tool(T, "recent_activity", { trip: "Rome", limit: 20 })).v.some((r) => /cover photo/.test(r.text)), "the Activity feed names the change");

console.log("(d) weather");
const w = (await tool(T, "get_trip", { trip: "Rome" })).v;
ok(w.weatherNow?.tempC === 21 && w.weatherNow.sky === "partly cloudy", "get_trip returns the weather right now: " + JSON.stringify(w.weatherNow));
ok(w.days[0].weather?.kind === "typical" && w.days[0].weather.approx === true && w.days[0].weather.highC === 24 && w.days[0].weather.sunset === "19:48" && /last year/.test(w.days[0].weather.note), "per-day weather from trip.weather is marked typical (the app's ~) with sunset");
ok(w.days[1].weather.sky === "rain" && w.days[1].weather.rainChancePct === 70 && w.days[2].weather === undefined, "rain and chance show; a day beyond the stored forecast has none");
const gd = (await tool(T, "get_day", { trip: "Rome", day: 1 })).v;
ok(gd.weather?.highC === 24 && gd.weather.kind === "typical", "get_day returns that day's weather");
const kd = (await tool(T, "get_day", { trip: "Kerala", day: 2 })).v;
ok(kd.weather?.kind === "forecast" && kd.weather.approx === undefined && kd.weather.sky === "rain", "a forecast day is not marked approximate");
const k = (await tool(T, "get_trip", { trip: "Kerala" })).v;
ok(k.weatherNow?.tempC === 21 && hits.some((h) => h.startsWith("GET /geo/search")), "a trip the app hasn't opened yet (no place) is located with the free geocoder");

console.log("(e) Google Maps links");
ok(gd.startInGoogleMaps && !/Roman/.test(decodeURIComponent(gd.startInGoogleMaps)) && true, "start link exists");
const su = new URL(gd.startInGoogleMaps);
const sq = su.searchParams;
ok(su.origin + su.pathname === "https://www.google.com/maps/dir/" && sq.get("api") === "1" && sq.get("origin") === "41.8902,12.4922" && sq.get("destination") === "41.889,12.47" && sq.get("waypoints") === "Piazza della Rotonda, Rome, Rome, Italy", "the day link has first stop as origin, last as destination and the stops between, skipping the done stop, the rest block and backups: " + gd.startInGoogleMaps);
ok(!/12\.4853|Backup|41\.9,12\.5/.test(decodeURIComponent(gd.startInGoogleMaps)), "done stops and backups are not in it");
const sch = gd.schedule;
const l0 = new URL(sch[0].directions).searchParams, l1 = new URL(sch.find((x) => x.title === "Roman Forum").directions).searchParams, l3 = new URL(sch.find((x) => x.title === "Pantheon").directions).searchParams, l4 = new URL(sch.find((x) => x.title === "Trastevere dinner").directions).searchParams;
ok(l0.get("travelmode") === "driving" && l0.get("destination") === "41.8902,12.4922" && l0.get("destination_place_id") === "ChIJrRMgU7ZhLxMRxAOFkC7I8Sg" && !l0.get("origin"), "a taxi leg: driving, the exact place id, no origin on the first stop");
ok(l1.get("travelmode") === "walking" && l1.get("origin") === "41.8902,12.4922" && l1.get("origin_place_id") === "ChIJrRMgU7ZhLxMRxAOFkC7I8Sg", "a walking leg starts at the previous stop (with its place id)");
ok(l3.get("travelmode") === "transit" && l3.get("destination") === "Piazza della Rotonda, Rome, Rome, Italy", "a transit leg to an unpinned stop uses its address");
ok(l4.get("travelmode") === null, "a flight leg has no travelmode");
ok(sch[0].mapsUrl === "https://www.google.com/maps/place/Colosseum" && !sch.find((x) => x.rest)?.directions, "the stop's own Google Maps link is shown; a rest block has no directions");
ok(!sch.some((x) => x.title === "Backup museum"), "a backup stop is not on the schedule");

console.log("(f) people and invite link");
const lm = (await tool(T, "list_members", { trip: "Kerala" })).v;
ok(lm.members.length === 2 && lm.members.find((m) => m.owner)?.email === "alice@example.com" && lm.members.find((m) => m.you)?.email === "alice@example.com" && lm.youAreOwner === true && lm.inviteLinkExists === false, "list_members shows names, the owner and who you are");
const lmb = (await tool(TB, "list_members", { trip: "Kerala" })).v;
ok(lmb.youAreOwner === false && lmb.members.find((m) => m.you)?.email === "bob@example.com", "a member sees themselves, not as owner");
const nb = await tool(TB, "invite_link", { trip: "Kerala" });
ok(!nb.isError && nb.v.link === null && /Only the owner/.test(nb.v.why) && (await docOf("/trips/K1")).join == null, "a non-owner gets a clear answer and nothing is made");
const il = await tool(T, "invite_link", { trip: "Kerala" });
const kd1 = await docOf("/trips/K1");
const code = kd1.join?.code;
ok(!il.isError && code?.length === 24 && il.v.link === `http://localhost:9999/trip-planner/#join=${code}` && il.v.existing === false, "the owner makes a link in the shape the app shares: " + il.v.link);
const jd = await docOf("/joins/" + code);
ok(jd?.tripId === "K1" && jd.by === "alice@example.com", "its joins/{code} doc names the trip");
const il2 = await tool(T, "invite_link", { trip: "Kerala" });
ok(il2.v.existing === true && il2.v.link === il.v.link, "asking again returns the same link");
ok((await tool(TB, "invite_link", { trip: "Kerala" })).v.link === null, "a non-owner still can't see an existing link");
await tool(T, "undo_change", { trip: "Kerala", entry: il.v.undoWith.entry });
ok((await docOf("/joins/" + code)) === null && (await docOf("/trips/K1")).join == null, "Undo removes the link and its joins doc");

console.log("(g) Drive folder");
const df = await tool(T, "set_drive_folder", { trip: "Rome", folder: "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrSt?usp=sharing", name: "Travel - Sanj_Akash/Rome - Apr 2027" });
const r1 = await docOf("/trips/R1");
ok(!df.isError && r1.driveFolder.id === "1AbCdEfGhIjKlMnOpQrSt" && r1.driveFolder.name === "Travel - Sanj_Akash/Rome - Apr 2027" && r1.driveFolder.url === "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrSt" && r1.driveFolder.by === "alice@example.com", "a folder URL is stored in drive.js's shape (id, name, url, by)");
ok((await tool(T, "get_trip", { trip: "Rome" })).v.driveFolder?.id === "1AbCdEfGhIjKlMnOpQrSt", "get_trip shows it");
ok((await tool(T, "set_drive_folder", { trip: "Rome", folder: "https://example.com/not-drive" })).isError && (await tool(T, "set_drive_folder", { trip: "Rome", folder: "" })).isError, "something that isn't a Drive folder is refused");
const dc = await tool(T, "set_drive_folder", { trip: "Rome", clear: true });
ok((await docOf("/trips/R1")).driveFolder === null, "clear unlinks it");
await tool(T, "undo_change", { trip: "Rome", entry: dc.v.undoWith.entry });
ok((await docOf("/trips/R1")).driveFolder?.id === "1AbCdEfGhIjKlMnOpQrSt", "Undo relinks it");
const idOnly = await tool(T, "set_drive_folder", { trip: "Kerala", folder: "1ZyXwVuTsRqPoNmLkJi" });
ok((await docOf("/trips/K1")).driveFolder.id === "1ZyXwVuTsRqPoNmLkJi" && (await docOf("/trips/K1")).driveFolder.name === "Drive folder", "a bare id works, name defaults");

console.log("(h) tools are listed");
const list = (await mcp(T, "tools/list", {})).j.result.tools.map((t) => t.name);
ok(["create_trip", "set_preferences", "suggest_covers", "set_cover", "list_members", "invite_link", "set_drive_folder"].every((n) => list.includes(n)) && new Set(list).size === list.length, "tools/list has the new tools, no duplicates");

stop();
console.log(fails ? `\n${fails} FAILED` : "\nAll connector trip-settings checks passed");
process.exit(fails ? 1 : 0);
