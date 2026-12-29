// Connector backups test: backup stops and backup days are never Ideas; add/swap/remove tools, import_plan with backups, one Undo each.
// Run: node tests/mcp-backups.mjs   (needs `cd mcp && npm i`, and the emulator bench in /tmp/claude-0/fbt)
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
const day = (n, base = "") => ({ id: "r" + n, title: "", base, notes: "" });
await seed("trips", "R1", { name: "Rome", destination: "Rome, Italy", startDate: "2027-04-10", currency: "EUR", days: [day(1, "Rome"), day(2, "Rome"), day(3, "Florence")],
  backupDays: [{ id: "bd1", title: "Rainy day", base: "Rome", notes: "museums" }], owner: "alice@example.com", members: ["alice@example.com"], memberNames: { "alice@example.com": "Alice" }, extras: [], checklist: [], tripNotes: [], bookings: [] });
const it = (id, o) => seed("trips/R1/items", id, { category: "sight", dayId: null, order: 0, addedBy: "alice@example.com", addedAt: 1000, ...o });
await it("m1", { title: "Colosseum", dayId: "r1", order: 0, time: "09:00" });
await it("m2", { title: "Trattoria Rossa", category: "food", dayId: "r1", order: 1, veg: "no" });
await it("m3", { title: "Unchecked Cafe", category: "food", dayId: "r2", order: 0 });
await it("bk1", { title: "Capitoline Museums", backupFor: "m1", backupWhy: "if it rains" });
await it("orph", { title: "Orphan backup", backupFor: "gone" });
await it("id1", { title: "Borghese Gallery", addedAt: 2000 });
await it("bds1", { title: "Museum Hop", dayId: "bd1", order: 0 });

const A = await connect({ email: "alice@example.com" });
const T = A.token.access_token;
const trip = async () => (await fsReq("GET", "/trips/R1")).j.fields;
const itemsNow = async () => {
  const r = await fsReq("GET", "/trips/R1/items?pageSize=300");
  return (r.j.documents || []).map((d) => ({ id: d.name.split("/").pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, v.stringValue ?? v.doubleValue ?? v.integerValue ?? v.booleanValue ?? v.mapValue ?? null])) }));
};
const plain = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).filter(([k, v]) => !/^updated/.test(k) && v !== null && v !== "").sort(([a], [b]) => a.localeCompare(b))));
const snap = async () => { const t = await trip(); return JSON.stringify([t.days, t.backupDays ?? null, (await itemsNow()).sort((a, b) => a.id.localeCompare(b.id)).map(plain)]); };
const actCount = async () => ((await fsReq("GET", "/trips/R1/activity?pageSize=300")).j.documents || []).length;
const ideas = async () => (await tool(T, "list_ideas", { trip: "Rome" })).v.ideas.map((i) => i.title).sort().join();
const stopsOf = async (n) => (await tool(T, "get_day", { trip: "Rome", day: n })).v;
const S0 = await snap();

console.log("(a) reading: backups are not Ideas");
ok((await ideas()) === "Borghese Gallery,Orphan backup", "list_ideas has the Idea and the orphan backup, not the backup stop or the backup day's stop");
ok(((await tool(T, "get_day", { trip: "Rome", day: "ideas" })).v.ideas.map((i) => i.title).sort().join()) === "Borghese Gallery,Orphan backup", "get_day ideas agrees");
const g1 = await stopsOf(1);
ok(g1.schedule[0].backups?.[0]?.title === "Capitoline Museums" && g1.schedule[0].backups[0].why === "if it rains" && g1.schedule.length === 2, "get_day lists each stop's backups with why, and they are not on the timeline");
const gt = (await tool(T, "get_trip", { trip: "Rome" })).v;
ok(gt.ideasCount === 2 && gt.backupDays?.[0]?.title === "Rainy day" && gt.backupDays[0].stops[0].title === "Museum Hop" && gt.backupDays[0].fitsDays?.join() === "1,2", "get_trip: ideasCount ignores backups; backup days list their stops and which days they fit");
ok(((await tool(T, "search_items", { trip: "Rome", query: "museum" })).v.map((x) => x.where).sort().join()) === "backup,backup day", "search_items says where backups are");
const cp = (await tool(T, "check_plan", { trip: "Rome" })).v;
ok(cp.ideas === 2 && cp.warnings.some((w) => /Trattoria Rossa/.test(w)) && !cp.warnings.some((w) => /Unchecked Cafe/.test(w)), "check_plan: veg \"no\" warns, an unchecked restaurant does not; ideas count ignores backups");

console.log("(b) writes never treat a backup as an Idea");
const e1 = await tool(T, "plan_day", { trip: "Rome", day: 3, stops: [{ item: "Capitoline Museums" }] });
ok(e1.isError && /backup/.test(e1.v), "plan_day refuses a backup stop by id/title: " + e1.v);
const e2 = await tool(T, "plan_day", { trip: "Rome", day: 3, stops: [{ title: "Museum Hop", category: "sight" }] });
ok(e2.isError && /backup day/.test(e2.v), "plan_day refuses a backup-day stop");
const e3 = await tool(T, "move_item", { trip: "Rome", item: "Capitoline Museums", day: 3 });
ok(e3.isError && /swap_backup/.test(e3.v), "move_item refuses a backup");
const e4 = await tool(T, "apply_changes", { trip: "Rome", operations: [{ tool: "move_item", arguments: { item: "Museum Hop", day: 2 } }] });
ok(e4.isError && (await snap()) === S0, "apply_changes refuses it too and writes nothing");
const imp0 = await tool(T, "import_plan", { trip: "Rome", days: [{ day: 3, stops: [{ title: "Capitoline Museums", category: "sight", lat: 41.893, lng: 12.483 }] }] });
const bkRaw = (await itemsNow()).find((i) => i.id === "bk1");
ok(bkRaw.backupFor === "m1" && bkRaw.dayId === null && (await stopsOf(3)).schedule?.length === 1 && (await stopsOf(3)).schedule[0].backupFor === undefined, "import_plan with the same name makes its own stop; the existing backup is untouched");
await tool(T, "undo_change", { trip: "Rome" });
ok((await snap()) === S0, "…and undo restores everything");

console.log("(c) swap_backup round-trip");
const a0 = await actCount();
const sw = await tool(T, "swap_backup", { trip: "Rome", stop: "Colosseum" });
const g1b = await stopsOf(1);
ok(!sw.isError && g1b.schedule.map((s) => s.title).join() === "Capitoline Museums,Trattoria Rossa" && g1b.schedule[0].fixedTime === "09:00" && g1b.schedule[0].backups?.[0]?.title === "Colosseum", "the backup took the day, order and time; the old stop is its backup");
ok((await actCount()) === a0 + 1, "one Activity entry");
await tool(T, "undo_change", { trip: "Rome", entry: sw.v.undoWith.entry });
ok((await snap()) === S0, "one Undo restores it exactly");

console.log("(d) add_backup, remove_backup");
const ab = await tool(T, "add_backup", { trip: "Rome", stop: "Trattoria Rossa", backup: { title: "Pizzeria Verde", category: "food", veg: "yes", lat: 41.9, lng: 12.47, location: "Rome" }, reason: "closed Mondays" });
ok(!ab.isError && (await stopsOf(1)).schedule[1].backups?.[0]?.title === "Pizzeria Verde" && (await ideas()) === "Borghese Gallery,Orphan backup", "new backup is linked, shown on the stop and not an Idea: " + (ab.isError ? ab.v : ""));
const abRaw = (await itemsNow()).find((i) => i.title === "Pizzeria Verde");
ok(abRaw.dayId === null && abRaw.backupFor === "m2" && abRaw.backupWhy === "closed Mondays" && abRaw.lat === 41.9, "stored as dayId null + backupFor (+ reason, pin)");
const ab2 = await tool(T, "add_backup", { trip: "Rome", stop: "Colosseum", backup: { item: "Borghese Gallery" } });
ok(!ab2.isError && (await ideas()) === "Orphan backup", "an Idea can become a backup");
const rb = await tool(T, "remove_backup", { trip: "Rome", backup: "Borghese Gallery" });
ok(!rb.isError && (await ideas()) === "Borghese Gallery,Orphan backup", "remove_backup sends it back to Ideas");
ok((await tool(T, "add_backup", { trip: "Rome", stop: "Colosseum", backup: { item: "Unchecked Cafe" } })).isError, "a stop that is already on a day can't become a backup");
await tool(T, "undo_change", { trip: "Rome" }); await tool(T, "undo_change", { trip: "Rome" }); await tool(T, "undo_change", { trip: "Rome" });
ok((await snap()) === S0, "three Undos put the three changes back");

console.log("(e) a main stop leaving the plan releases its backups");
const mv = await tool(T, "move_item", { trip: "Rome", item: "Colosseum", day: "ideas" });
const bk1 = (await itemsNow()).find((i) => i.id === "bk1");
ok(!mv.isError && bk1.backupFor === undefined || bk1.backupFor === null, "backupFor is cleared");
ok((await ideas()) === "Borghese Gallery,Capitoline Museums,Colosseum,Orphan backup", "the backup and the stop are both Ideas now");
await tool(T, "undo_change", { trip: "Rome", entry: mv.v.undoWith.entry });
ok((await snap()) === S0, "Undo relinks the backup");
const rm = await tool(T, "remove_item", { trip: "Rome", item: "Colosseum" });
ok(!rm.isError && (await ideas()).includes("Capitoline Museums"), "remove_item also releases its backups");
await tool(T, "undo_change", { trip: "Rome", entry: rm.v.undoWith.entry });
ok((await snap()) === S0, "Undo brings the stop and the link back");

console.log("(f) backup days: add, swap_day, remove");
const sd = await tool(T, "swap_day", { trip: "Rome", backupDay: "Rainy day", day: 3 });
const g3 = await stopsOf(3), gt2 = (await tool(T, "get_trip", { trip: "Rome" })).v;
ok(!sd.isError && g3.schedule.map((s) => s.title).join() === "Museum Hop" && gt2.backupDays.length === 1 && gt2.backupDays[0].title !== "Rainy day" && gt2.days[2].date === "2027-04-12", "the backup day is now day 3 (date kept); the old day 3 became a backup day");
await tool(T, "undo_change", { trip: "Rome", entry: sd.v.undoWith.entry });
ok((await snap()) === S0, "one Undo restores both lists");
const abd = await tool(T, "add_backup_day", { trip: "Rome", title: "Cooking class day", base: "Rome", forDay: 2, stops: [{ title: "Cooking class", category: "activity", lat: 41.9, lng: 12.5 }, { title: "Rest & recharge", rest: true }] });
ok(!abd.isError && (await tool(T, "get_trip", { trip: "Rome" })).v.backupDays.find((d) => d.title === "Cooking class day")?.stops.length === 2 && (await ideas()) === "Borghese Gallery,Orphan backup", "add_backup_day with stops; nothing leaks into Ideas: " + (abd.isError ? abd.v : ""));
const abd2 = await tool(T, "add_backup_day", { trip: "Rome", title: "Cooking class day", base: "Rome", stops: [{ title: "Cooking class", category: "activity", lat: 41.9, lng: 12.5 }, { title: "Rest & recharge", rest: true }] });
ok(abd2.v.changed === false, "the same call again changes nothing");
await tool(T, "undo_change", { trip: "Rome", entry: abd.v.undoWith.entry });
ok((await snap()) === S0, "Undo removes the new backup day and its stops");
const cp1 = await tool(T, "add_backup_day", { trip: "Rome", title: "Copy of day 1", copyOf: 1 });
ok(!cp1.isError && (await tool(T, "get_trip", { trip: "Rome" })).v.backupDays.find((d) => d.title === "Copy of day 1")?.stops.length === 2, "copyOf copies the day's stops");
const rbd = await tool(T, "remove_backup_day", { trip: "Rome", backupDay: "Rainy day" });
ok(!rbd.isError && (await ideas()) === "Borghese Gallery,Museum Hop,Orphan backup", "remove_backup_day sends its stops to Ideas");
await tool(T, "undo_change", { trip: "Rome", entry: rbd.v.undoWith.entry });
await tool(T, "undo_change", { trip: "Rome", entry: cp1.v.undoWith.entry });
ok((await snap()) === S0, "Undo restores the backup day");

console.log("(g) import_plan with backups and a backup day");
const PLAN = { trip: "Rome", days: [{ day: 3, title: "Florence day", stops: [
  { title: "Uffizi Gallery", category: "sight", lat: 43.7687, lng: 11.2556, tips: ["book 3 days ahead"], backups: [{ title: "Accademia Gallery", category: "sight", lat: 43.7768, lng: 11.2589, why: "if the Uffizi is full" }] },
  { title: "Trattoria Mario", category: "food", veg: "yes", lat: 43.77, lng: 11.26, backups: [{ title: "Il Latini", category: "food", veg: "some", lat: 43.771, lng: 11.25 }] },
] }], backupDays: [{ title: "Florence in the rain", base: "Florence", forDay: 3, stops: [{ title: "Palazzo Pitti", category: "sight", lat: 43.7650, lng: 11.2500 }, { title: "Rest & recharge", rest: true }] }] };
const a1 = await actCount();
const imp = await tool(T, "import_plan", PLAN);
if (imp.isError) console.log("  import error:", imp.v);
ok(imp.v.changed === true && (await actCount()) === a1 + 1, "one call, one Activity entry");
const g3b = await stopsOf(3);
ok(g3b.schedule.map((s) => s.title).join() === "Uffizi Gallery,Trattoria Mario" && g3b.schedule[0].backups?.[0]?.title === "Accademia Gallery" && g3b.schedule[0].backups[0].why === "if the Uffizi is full" && g3b.schedule[1].backups?.[0]?.title === "Il Latini", "stops carry their backups, which are not on the timeline");
const gt3 = (await tool(T, "get_trip", { trip: "Rome" })).v;
ok(gt3.backupDays.find((d) => d.title === "Florence in the rain")?.stops.length === 2 && gt3.backupDays.find((d) => d.title === "Florence in the rain").fitsDays?.join() === "3", "the backup day is created with its stops and the day it is for");
ok(!(await ideas()).match(/Accademia|Il Latini|Pitti/), "none of them are Ideas");
ok((imp.v.kitTodos || 0) === 1, "the booking tip still becomes a Kit to-do");
const s1 = await snap(), a2 = await actCount();
const imp2 = await tool(T, "import_plan", PLAN);
ok(imp2.v.changed === false && (await snap()) === s1 && (await actCount()) === a2, "re-running the same plan changes nothing: " + JSON.stringify(imp2.v).slice(0, 200));
await tool(T, "undo_change", { trip: "Rome", entry: imp.v.undoWith.entry });
ok((await snap()) === S0, "one Undo removes the whole import, backups and backup day included");

console.log("(h) instructions and tools");
const init = await mcp(T, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
ok(/swap_backup/.test(init.j?.result?.instructions || "") && /never swap unasked/i.test(init.j.result.instructions), "the instructions teach backups and never swapping unasked");
const names = ((await mcp(T, "tools/list")).j?.result?.tools || []).map((t) => t.name);
ok(["add_backup", "swap_backup", "remove_backup", "add_backup_day", "swap_day", "remove_backup_day"].every((n) => names.includes(n)), "the six backup tools are listed");
const ac = await tool(T, "apply_changes", { trip: "Rome", operations: [{ tool: "add_backup", arguments: { stop: "Colosseum", backup: { item: "Borghese Gallery" } } }, { tool: "swap_backup", arguments: { stop: "Colosseum", backup: "Capitoline Museums" } }] });
ok(!ac.isError && ac.v.applied === 2, "backup tools also work inside apply_changes: " + (ac.isError ? ac.v : ""));
await tool(T, "undo_change", { trip: "Rome", entry: ac.v.undoWith.entry });
ok((await snap()) === S0, "…with one Undo");

stop();
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
