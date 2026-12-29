// Connector import test: import_plan, apply_changes and set_travel against the real Worker + Firestore/Auth emulators.
// Run: node tests/mcp-import.mjs   (needs `cd mcp && npm i`, and the emulator bench in /tmp/claude-0/fbt)
import { spawnSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync, copyFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { createHash, randomBytes } from "crypto";
import { encodeFields } from "../mcp/src/firestore.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (!process.env.MCP_CHILD) {
  const dir = mkdtempSync(join(tmpdir(), "tp-mcp-"));
  writeFileSync(join(dir, "firebase.json"), JSON.stringify({ firestore: { rules: "firestore.rules" }, emulators: { firestore: { host: "127.0.0.1", port: 8080 }, auth: { host: "127.0.0.1", port: 9099 }, hub: { host: "127.0.0.1" }, logging: { host: "127.0.0.1" }, ui: { enabled: false } } }));
  copyFileSync(join(root, "firestore.rules"), join(dir, "firestore.rules"));
  const fb = process.env.FIREBASE_BIN || "/tmp/claude-0/fbt/node_modules/.bin/firebase";
  const r = spawnSync(fb, ["emulators:exec", "--only", "firestore,auth", "--project", "demo-trips", `MCP_CHILD=1 node ${fileURLToPath(import.meta.url)}`], { stdio: "inherit", cwd: dir });
  process.exit(r.status ?? 1);
}

const PORT = 8799, W = `http://127.0.0.1:${PORT}`, ORIGIN = "http://localhost:9999";
const FS = "http://127.0.0.1:8080/v1/projects/demo-trips/databases/(default)/documents";
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + m); };

/* ---- the Worker */
const persist = mkdtempSync(join(tmpdir(), "tp-wr-"));
const worker = spawn(join(root, "mcp/node_modules/.bin/wrangler"), ["dev", "--local", "--port", String(PORT), "--ip", "127.0.0.1", "--persist-to", persist,
  "--var", "FIREBASE_PROJECT:demo-trips", "--var", "FIREBASE_API_KEY:x", "--var", `ALLOWED_ORIGIN:${ORIGIN}`, "--var", `CONNECT_URL:${ORIGIN}/trip-planner/connect.html`,
  "--var", "FIRESTORE_HOST:http://127.0.0.1:8080", "--var", "IDENTITY_URL:http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:lookup", "--var", "SECURETOKEN_URL:http://127.0.0.1:9099/securetoken.googleapis.com/v1/token"],
  { cwd: join(root, "mcp"), detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, WRANGLER_SEND_METRICS: "false", NO_COLOR: "1" } });
let wlog = "";
worker.stdout.on("data", (d) => (wlog += d)); worker.stderr.on("data", (d) => (wlog += d));
const stop = () => { try { process.kill(-worker.pid, "SIGKILL"); } catch { try { worker.kill("SIGKILL"); } catch {} } }; // the whole group, or workerd keeps the port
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

/* ---- seed */
await seed("aiUsers", "alice@example.com", { on: true });
const mkDays = (n) => Array.from({ length: n }, (_, i) => ({ id: "r" + (i + 1), title: "", base: "", notes: "" }));
await seed("trips", "R1", { name: "Rome", destination: "Rome, Italy", startDate: "2027-04-10", currency: "EUR", days: mkDays(5), owner: "alice@example.com", members: ["alice@example.com"], memberNames: { "alice@example.com": "Alice" }, extras: [], checklist: [], tripNotes: [] });
await seed("trips/R1/items", "pre1", { title: "Pantheon", category: "sight", dayId: null, order: 0, addedBy: "alice@example.com", addedAt: 1000, location: "Piazza della Rotonda" });
await seed("trips/R1/items", "pre2", { title: "Old stop", category: "sight", dayId: "r1", order: 0, addedBy: "alice@example.com", addedAt: 1000 });

const A = await connect({ email: "alice@example.com" });
const T = A.token.access_token;
const trip = async () => (await fsReq("GET", "/trips/R1")).j.fields;
const itemsNow = async () => {
  const r = await fsReq("GET", "/trips/R1/items?pageSize=300");
  return (r.j.documents || []).map((d) => ({ id: d.name.split("/").pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, v.stringValue ?? v.doubleValue ?? v.integerValue ?? v.booleanValue ?? v.mapValue ?? null])) }));
};
// Everything except the "last edited" stamps (undo restores the content, and the stamp records that someone just edited).
const plain = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).filter(([k]) => !/^updated/.test(k)).sort(([a], [b]) => a.localeCompare(b))));
const snap = async () => JSON.stringify([(await trip()).days, (await itemsNow()).sort((a, b) => a.id.localeCompare(b.id)).map(plain)]);
const actCount = async () => ((await fsReq("GET", "/trips/R1/activity?pageSize=300")).j.documents || []).length;
const stopOf = (title, cat, lat, lng, o = {}) => ({ title, category: cat, location: o.loc || "Rome", lat, lng, mapsUrl: "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(title), ...o });
const PLAN = { trip: "Rome", days: [
  { day: 1, title: "Ancient Rome", base: "Rome", stops: [
    stopOf("Colosseum", "sight", 41.8902, 12.4922, { time: "09:00", durationMin: 120, travel: { mode: "transit", minutes: 25, cost: 1.5, notes: "metro B to Colosseo", fromPrevDay: true } }),
    stopOf("Roman Forum", "sight", 41.8925, 12.4853, { travel: { mode: "walk", minutes: 8 } }),
    { title: "Rest & recharge", rest: true, category: "other" },
    stopOf("Trattoria Da Enzo", "food", 41.8889, 12.4698, { travel: { mode: "taxi", minutes: 12, cost: 9 }, notes: "dinner, no veg info yet" }),
  ] },
  { day: 2, title: "Vatican", stops: [
    stopOf("Vatican Museums", "sight", 41.9065, 12.4536, { tips: ["book 3 days ahead"], travel: { mode: "train", minutes: 30 } }),
    stopOf("Pantheon", "sight", 41.8986, 12.4769, { travel: { mode: "bus", minutes: 20 } }),
    stopOf("Il Pizzaiolo", "food", 41.9, 12.47, { veg: "yes", vegNote: "margherita, vegan menu" }),
  ] },
  { day: 3, stops: [stopOf("Trastevere stroll", "nature", 41.8896, 12.4695), { title: "Unpinned wine bar", category: "food", location: "Testaccio", veg: "some" }] },
], ideas: [stopOf("Borghese Gallery", "sight", 41.9142, 12.4921, { notes: "reserve a slot" })] };

console.log("(a) tools are listed");
const names = ((await mcp(T, "tools/list")).j?.result?.tools || []).map((t) => t.name);
ok(["import_plan", "apply_changes", "set_travel", "plan_day", "undo_change"].every((n) => names.includes(n)), "import_plan, apply_changes and set_travel are in the tool list next to the old ones");
const init = await mcp(T, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
ok(/import_plan/.test(init.j?.result?.instructions || "") && /unpinned|warning/i.test(init.j.result.instructions), "the server instructions teach look-up, then one import_plan, and passing on warnings");

console.log("(b) a 5-day style plan imports in one call");
const before = await actCount();
const imp = await tool(T, "import_plan", PLAN);
if (imp.isError) console.log("  import error:", imp.v);
ok(imp.v.changed === true && imp.v.days.length === 3 && imp.v.undoWith?.entry, "one call, one answer with an undo id");
ok((await actCount()) === before + 1, "exactly one Activity entry");
const day1 = await tool(T, "get_day", { trip: "Rome", day: 1 });
ok(day1.v.title === "Ancient Rome" && day1.v.stayingIn === "Rome", "day title and base set");
ok(["Old stop", "Colosseum", "Roman Forum", "Rest & recharge", "Trattoria Da Enzo"].join() === day1.v.schedule.map((s) => s.title).join(), "stops on day 1 in order (existing stop first, plan after it)");
const col = day1.v.schedule[1], forum = day1.v.schedule[2];
ok(col.fixedTime === "09:00" && col.durationMin === 120 && col.pinned, "time, duration and pin stored");
ok(col.travelToHere?.mode === "transit" && col.travelToHere.minutes === 25 && forum.travelToHere?.mode === "walk" && day1.v.schedule[4].travelToHere?.mode === "taxi", "each leg's mode and minutes are readable (item.travel)");
const raw = (await itemsNow()).find((i) => i.title === "Colosseum");
ok(raw.lat === 41.8902 && raw.lng === 12.4922, "pins equal the given coordinates exactly (no geocoding)");
ok(/google\.com\/maps/.test(raw.mapsUrl), "the Google Maps link is stored on the stop");
const colRaw = (await fsReq("GET", "/trips/R1/items/" + raw.id)).j.fields.travel.mapValue.fields;
ok(colRaw.mode.stringValue === "transit" && colRaw.fromPrevDay.booleanValue === true && colRaw.cost.doubleValue === 1.5 && colRaw.notes.stringValue === "metro B to Colosseo", "travel is stored in the shape the app reads (mode, minutes, cost, notes, fromPrevDay)");
const day2 = await tool(T, "get_day", { trip: "Rome", day: 2 });
ok(day2.v.schedule.map((s) => s.title).join() === "Vatican Museums,Pantheon,Il Pizzaiolo", "day 2 in order");
const pantheon = (await itemsNow()).filter((i) => i.title === "Pantheon");
ok(pantheon.length === 1 && pantheon[0].id === "pre1", "Pantheon already in Ideas was MOVED to day 2, not copied");
ok(imp.v.days[1].moved?.[0]?.startsWith("Pantheon"), "the answer says it was moved");
ok((await tool(T, "get_day", { trip: "Rome", day: "ideas" })).v.ideas.map((i) => i.title).join() === "Borghese Gallery", "ideas list holds only the Borghese idea");
ok(!(imp.v.warnings || []).some((w) => /Trattoria Da Enzo/.test(w)), "no veg warning for a food stop that is simply unchecked");
ok((imp.v.warnings || []).some((w) => /no rest block/.test(w)) , "pace/rest rules come back as warnings, never blocks");
ok(JSON.stringify(imp.v.unpinned || {}).includes("Unpinned wine bar") && day1.v.schedule.length === 5, "the stop without coordinates is kept and listed as unpinned");
ok(((await trip()).checklist?.arrayValue?.values || []).map((v) => v.mapValue.fields.text.stringValue).sort().join() === "Book Borghese Gallery,Book Vatican Museums", "booking tips become Kit to-dos");

console.log("(c) importing the same plan again changes nothing");
const s1 = await snap(), a1 = await actCount();
const imp2 = await tool(T, "import_plan", PLAN);
ok(imp2.v.changed === false && /already in the trip/.test(imp2.v.why), "answer says nothing changed");
ok((await snap()) === s1 && (await actCount()) === a1, "no item, day or activity changed");

console.log("(d) one undo restores the trip exactly");
const u = await tool(T, "undo_change", { trip: "Rome", entry: imp.v.undoWith.entry });
ok(!u.isError && /imported a plan/.test(u.v.undid), "undo_change reverses the import");
const after = await itemsNow();
ok(after.length === 2 && after.find((i) => i.id === "pre1").dayId === null && after.find((i) => i.id === "pre2").dayId === "r1", "items are back: Pantheon in Ideas, Old stop on day 1, nothing else");
const tdays = (await trip()).days.arrayValue.values.map((v) => v.mapValue.fields.title.stringValue);
ok(tdays.every((t) => t === "") && ((await trip()).checklist?.arrayValue?.values || []).length === 0, "day titles and the Kit to-dos are back");

console.log("(e) replace sends old stops to Ideas, never deletes");
const rep = await tool(T, "import_plan", { trip: "Rome", days: [{ day: 1, replace: true, stops: [stopOf("Capitoline Museums", "sight", 41.893, 12.483)] }] });
ok(rep.v.changed && (await tool(T, "get_day", { trip: "Rome", day: 1 })).v.schedule.map((s) => s.title).join() === "Capitoline Museums", "day 1 holds only the new stop");
ok((await tool(T, "get_day", { trip: "Rome", day: "ideas" })).v.ideas.some((i) => i.title === "Old stop"), "the old stop went to Ideas");
await tool(T, "undo_change", { trip: "Rome", entry: rep.v.undoWith.entry });

console.log("(f) limits and errors");
const tooMany = await tool(T, "import_plan", { trip: "Rome", days: [{ day: 1, stops: Array.from({ length: 13 }, (_, i) => ({ title: "S" + i })) }] });
ok(tooMany.isError && /At most 12 a day/.test(tooMany.v), "13 stops in a day is refused with a clear message");
const badDay = await tool(T, "import_plan", { trip: "Rome", days: [{ day: 9, stops: [{ title: "x" }] }] });
ok(badDay.isError && /Day must be 1 to 5/.test(badDay.v), "a day outside the trip is refused");
ok((await itemsNow()).length === 2, "nothing was written by the failed calls");
const badMaps = await tool(T, "import_plan", { trip: "Rome", days: [{ day: 5, stops: [{ title: "Bad link place", mapsUrl: "https://evil.example/x", lat: 41.9, lng: 12.5 }] }] });
ok(badMaps.v.warnings?.some((w) => /isn't a Google Maps link/.test(w)) && !(await itemsNow()).find((i) => i.title === "Bad link place").mapsUrl, "a link that isn't Google Maps is dropped with a warning");
await tool(T, "undo_change", { trip: "Rome", entry: badMaps.v.undoWith.entry });

console.log("(g) set_travel");
const st = await tool(T, "set_travel", { trip: "Rome", item: "Old stop", mode: "ferry", minutes: 40, cost: 6, notes: "Tiber boat" });
ok(!st.isError && st.v.undoWith?.entry && (await tool(T, "get_day", { trip: "Rome", day: 1 })).v.schedule[0].travelToHere.mode === "ferry", "set_travel writes the leg and the day view reads it");
const stBad = await tool(T, "set_travel", { trip: "Rome", item: "Old stop", mode: "teleport" });
ok(stBad.isError && /mode must be one of/.test(stBad.v), "an unknown mode is refused");
await tool(T, "undo_change", { trip: "Rome", entry: st.v.undoWith.entry });
ok((await tool(T, "get_day", { trip: "Rome", day: 1 })).v.schedule[0].travelToHere === undefined, "undo removes the leg");

console.log("(h) apply_changes: all or nothing, one undo");
const s2 = await snap(), a2 = await actCount();
const bad3 = await tool(T, "apply_changes", { trip: "Rome", operations: [
  { tool: "update_day", arguments: { day: 2, title: "Should not stick" } },
  { tool: "add_todo", arguments: { text: "Buy metro pass" } },
  { tool: "move_item", arguments: { item: "No such place", day: 1 } },
] });
ok(bad3.isError && /Operation 3 \(move_item\) failed, so nothing was applied/.test(bad3.v), "a bad 3rd operation is named in the error");
ok((await snap()) === s2 && (await actCount()) === a2, "nothing at all was applied (days, items, to-dos, activity)");
const good = await tool(T, "apply_changes", { trip: "Rome", operations: [
  { tool: "add_day" },
  { tool: "update_day", arguments: { day: 6, title: "Day trip to Ostia" } },
  { tool: "plan_day", arguments: { day: 6, stops: [{ title: "Ostia Antica", category: "sight", lat: 41.7556, lng: 12.2897 }] } },
  { tool: "move_item", arguments: { item: "Old stop", day: 6 } },
  { tool: "set_travel", arguments: { item: "Ostia Antica", mode: "train", minutes: 35 } },
  { tool: "add_todo", arguments: { text: "Buy metro pass", group: "todo" } },
] });
if (good.isError) console.log("  apply error:", good.v);
ok(good.v.changed && good.v.applied === 6 && good.v.undoWith?.entry, "six operations ran in order, later ones saw earlier ones (new day 6)");
const d6 = await tool(T, "get_day", { trip: "Rome", day: 6 });
ok(d6.v.title === "Day trip to Ostia" && d6.v.schedule.map((s) => s.title).join() === "Ostia Antica,Old stop" && d6.v.schedule[0].travelToHere?.mode === "train" && (await itemsNow()).find((i) => i.title === "Ostia Antica").travel, "day 6, its stops and the leg are all there");
ok((await actCount()) === a2 + 1, "one Activity entry for the whole call");
await tool(T, "undo_change", { trip: "Rome", entry: good.v.undoWith.entry });
ok((await snap()) === s2, "one undo_change puts everything back exactly (6 days become 5 again)");
ok((await tool(T, "apply_changes", { trip: "Rome", operations: [{ tool: "undo_change", arguments: {} }] })).isError, "tools that aren't plain edits can't be run inside apply_changes");

stop();
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
