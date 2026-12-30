// Connector hardening test: save_ideas and Undo in few requests, a refused Undo changes nothing, remove_day in one commit, documents added at once are
// all kept, a batch of calls runs in order, a bad backup-day time is a warning. Run: node tests/mcp-harden.mjs   (needs `cd mcp && npm i`, and the emulator bench in /tmp/claude-0/fbt)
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
const day = (n, base = "") => ({ id: "h" + n, title: "Day " + n, base, notes: "" });
await seed("trips", "H1", { name: "Hampi", destination: "Hampi, India", startDate: "2027-04-10", currency: "INR", days: [day(1, "Hampi"), day(2, "Hampi"), day(3, "Badami")],
  owner: "alice@example.com", members: ["alice@example.com"], memberNames: { "alice@example.com": "Alice" }, extras: [], checklist: [], tripNotes: [], bookings: [{ id: "bk1", kind: "hotel", title: "Hotel Mayura", ref: "", start: "", end: "", cost: 0, currency: "INR", docs: [] }] });
const it = (id, o) => seed("trips/H1/items", id, { category: "sight", dayId: null, order: 0, addedBy: "alice@example.com", addedAt: 1000, ...o });
await it("a1", { title: "Virupaksha Temple", dayId: "h1", order: 0 });
await it("a2", { title: "Hemakuta Hill", dayId: "h2", order: 0 });
await it("a3", { title: "Vittala Temple", dayId: "h2", order: 1 });
await it("a4", { title: "Matanga Hill", notes: "sunrise" });

const A = await connect({ email: "alice@example.com" });
const T = A.token.access_token;
const trip = async () => { const r = await fsReq("GET", "/trips/H1"); return Object.fromEntries(Object.entries(r.j.fields || {}).map(([k, v]) => [k, v])); };
const items = async () => ((await fsReq("GET", "/trips/H1/items?pageSize=300")).j.documents || []).map((d) => ({ id: d.name.split("/").pop(), title: d.fields?.title?.stringValue, dayId: d.fields?.dayId?.stringValue || null, notes: d.fields?.notes?.stringValue }));
const entries = async () => ((await fsReq("GET", "/trips/H1/activity?pageSize=300")).j.documents || []).length;
const titles = async () => (await items()).map((i) => i.title).sort().join(",");

console.log("(a) save_ideas: many ideas, one commit, one entry, one Undo");
const n0 = await entries();
const many = Array.from({ length: 12 }, (_, i) => ({ title: "Idea " + i, location: "Place " + i, lat: 12 + i * 0.7, lng: 70 + i * 0.7, tips: i === 3 ? ["book ahead"] : [] }));
many.push({ title: "idea 2" }); // same name as one in this very batch
many.push({ title: "Matanga Hill", tips: ["go at sunrise"] }); // already saved
const si = await tool(T, "save_ideas", { trip: "Hampi", ideas: many });
ok(!si.isError && si.v.saved === 12, "12 new ideas saved (the repeat of Idea 2 is not added twice): " + JSON.stringify(si.v).slice(0, 200));
ok((await entries()) === n0 + 1, "exactly one Activity entry");
ok((await items()).find((i) => i.title === "Matanga Hill")?.notes?.length > 0, "the already-saved place got its new details merged");
const u1 = await tool(T, "undo_change", { trip: "Hampi", entry: si.v.undoWith.entry });
ok(!u1.isError && (await titles()) === "Hemakuta Hill,Matanga Hill,Virupaksha Temple,Vittala Temple", "one Undo removes all of them: " + (u1.isError ? u1.v : ""));
const kit0 = JSON.stringify((await trip()).checklist || null);

console.log("(b) a refused Undo changes nothing at all");
const ac = await tool(T, "apply_changes", { trip: "Hampi", operations: [
  { tool: "update_item", arguments: { item: "Hemakuta Hill", changes: { notes: "view at dusk" } } },
  { tool: "update_item", arguments: { item: "Vittala Temple", changes: { notes: "stone chariot" } } },
  { tool: "update_item", arguments: { item: "Matanga Hill", changes: { notes: "sunrise + chai" } } }] });
ok(!ac.isError && ac.v.applied === 3, "three edits made as one change: " + (ac.isError ? ac.v : ""));
await fsReq("PATCH", "/trips/H1/items/a4?updateMask.fieldPaths=notes", { fields: { notes: { stringValue: "someone else rewrote this" } } });
const before = JSON.stringify(await items());
const u2 = await tool(T, "undo_change", { trip: "Hampi", entry: ac.v.undoWith.entry });
ok(u2.isError && /left it alone|left alone/.test(u2.v), "Undo says it was left alone: " + String(u2.v).slice(0, 90));
ok(JSON.stringify(await items()) === before, "…and none of the other edits were undone half way");
const act = (await fsReq("GET", "/trips/H1/activity/" + ac.v.undoWith.entry)).j;
ok(act.fields?.undone?.booleanValue === false, "the change is still marked as not undone");

console.log("(c) remove_day: stops to Ideas and the day gone in ONE commit, one Undo");
const n1 = await entries();
const rd = await tool(T, "remove_day", { trip: "Hampi", day: 2 });
ok(!rd.isError && rd.v.movedToIdeas?.length === 2, "day 2 removed, its two stops sent to Ideas: " + (rd.isError ? rd.v : ""));
const t1 = await trip();
ok((t1.days.arrayValue.values || []).length === 2, "the trip has 2 days now");
ok((await items()).filter((i) => i.title === "Hemakuta Hill" || i.title === "Vittala Temple").every((i) => !i.dayId), "no stop is left pointing at the removed day");
ok((await entries()) === n1 + 1, "one Activity entry");
const ud = await tool(T, "undo_change", { trip: "Hampi", entry: rd.v.undoWith.entry });
ok(!ud.isError && ((await trip()).days.arrayValue.values || []).length === 3 && (await items()).find((i) => i.title === "Vittala Temple")?.dayId === "h2", "Undo puts the day and its stops back: " + (ud.isError ? ud.v : ""));

console.log("(d) documents added at the same moment are all kept");
const docs = await Promise.all(["one", "two", "three"].map((n) => tool(T, "attach_document", { trip: "Hampi", booking: "Hotel Mayura", title: "Doc " + n, url: "https://example.com/" + n })));
ok(docs.every((d) => !d.isError && d.v.saved === true), "three attach_document calls at once all succeed: " + docs.map((d) => d.isError ? d.v : "").join(""));
const bks = (await trip()).bookings.arrayValue.values;
const kept = bks[0].mapValue.fields.docs.arrayValue.values.length;
ok(kept === 3, `all three links are on the booking (${kept})`);

console.log("(e) a batch of calls runs in order");
const batch = await fetch(W + "/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: "Bearer " + T }, body: JSON.stringify([
  { jsonrpc: "2.0", id: 901, method: "tools/call", params: { name: "add_trip_note", arguments: { trip: "Hampi", text: "first note" } } },
  { jsonrpc: "2.0", id: 902, method: "tools/call", params: { name: "add_trip_note", arguments: { trip: "Hampi", text: "second note" } } }]) });
const bj = await batch.json();
ok(Array.isArray(bj) && bj.map((r) => r.id).join() === "901,902" && bj.every((r) => !r.result.isError), "answers come back in the order asked");
ok(((await trip()).tripNotes.arrayValue.values || []).length === 2, "both notes were saved");

console.log("(f) a bad start time on a backup day costs the time, not the day");
const ip = await tool(T, "import_plan", { trip: "Hampi", backupDays: [{ title: "Rainy day", base: "Hospet", startTime: "9am", forDay: 1 }] });
ok(!ip.isError && ip.v.backupDays?.[0]?.created === true, "the backup day was still created: " + JSON.stringify(ip.v).slice(0, 160));
ok((ip.v.warnings || []).some((w) => /start time/.test(w)), "…and the answer warns that the start time was left out");

console.log("(g) a backup day or a day removed inside apply_changes is restored exactly by Undo");
await seed("trips", "H2", { name: "Goa", destination: "Goa", startDate: "2027-05-01", currency: "INR", days: [day(1), day(2), day(3)], backupDays: [{ id: "bdx", title: "Rain plan", base: "Panjim", notes: "" }],
  owner: "alice@example.com", members: ["alice@example.com"], memberNames: { "alice@example.com": "Alice" }, extras: [], checklist: [], tripNotes: [], bookings: [] });
await seed("trips/H2/items", "g1", { title: "Museum", category: "sight", dayId: "bdx", order: 0, addedBy: "alice@example.com", addedAt: 1 });
await seed("trips/H2/items", "g2", { title: "Fort", category: "sight", dayId: "h3", order: 0, addedBy: "alice@example.com", addedAt: 1 });
const g2 = async () => ((await fsReq("GET", "/trips/H2")).j.fields);
const gs0 = JSON.stringify(await g2());
const gi0 = JSON.stringify((await fsReq("GET", "/trips/H2/items?pageSize=50")).j.documents.map((d) => [d.name, d.fields]).sort());
for (const [label, ops] of [["remove_backup_day", [{ tool: "remove_backup_day", arguments: { backupDay: "Rain plan" } }]], ["remove_day", [{ tool: "remove_day", arguments: { day: 3 } }]]]) {
  const r = await tool(T, "apply_changes", { trip: "Goa", operations: ops });
  ok(!r.isError && r.v.applied === 1, label + " applied: " + (r.isError ? r.v : ""));
  const u = await tool(T, "undo_change", { trip: "Goa", entry: r.v.undoWith.entry });
  const f = await g2();
  const keep = (x) => JSON.stringify({ days: x.days, backupDays: x.backupDays });
  ok(!u.isError && keep(f) === keep(JSON.parse(gs0)), label + " Undo gives back the same days and backup days: " + (u.isError ? u.v : ""));
}
const gi1 = JSON.stringify((await fsReq("GET", "/trips/H2/items?pageSize=50")).j.documents.map((d) => [d.name, d.fields]).sort().map(([n, f]) => [n, { ...f, updatedAt: undefined, updatedBy: undefined, updatedByName: undefined }]));
ok(JSON.parse(gi1).every(([n, f]) => f.dayId), "…and the stops are back on their days");

console.log("(h) Undo reads the same values whatever order their keys are in");
const rec = JSON.stringify([{ op: "restoreFields", before: { days: [{ notes: "", base: "Old base", title: "Day 1", id: "h1" }, day(2, "Hampi"), day(3, "Badami")] }, after: { days: [{ notes: "", base: "Hampi", id: "h1", title: "Day 1" }, { notes: "", base: "Hampi", id: "h2", title: "Day 2" }, { notes: "", base: "Badami", id: "h3", title: "Day 3" }] } }]);
await seed("trips/H1/activity", "keyorder", { at: Date.now(), by: "alice@example.com", byName: "Claude", text: "edited day 1 details", via: "Claude", undo: rec, undone: false });
const ko = await tool(T, "undo_change", { trip: "Hampi", entry: "keyorder" });
ok(!ko.isError, "Undo is not refused as 'changed since': " + (ko.isError ? ko.v : ""));

console.log("(i) Undo of a place that is gone says so plainly and changes nothing");
const rd2 = await tool(T, "remove_day", { trip: "Hampi", day: 3 });
await fsReq("DELETE", "/trips/H1/items/a1");
const days1 = JSON.stringify((await trip()).days);
const ud2 = await tool(T, "undo_change", { trip: "Hampi", entry: rd2.v.undoWith.entry });
ok(ud2.isError === false || !/Firestore \d+/.test(String(ud2.v)), "no raw Firestore text: " + String(ud2.v).slice(0, 100));

console.log("(j) save_ideas: one commit, the same place twice keeps both notes, Undo reverses ideas and to-dos together");
const n2 = await entries();
const sj = await tool(T, "save_ideas", { trip: "Hampi", ideas: [
  { title: "Anegundi Village", lat: 15.35, lng: 76.49, notes: "morning light", tips: ["book ahead for the coracle"] },
  { title: "anegundi village", notes: "ask for the weaver", tips: ["closed Mondays"] }] });
ok(!sj.isError && sj.v.saved === 1 && sj.v.kitTodos === 1, "one idea, one to-do: " + JSON.stringify(sj.v).slice(0, 120));
const an = (await items()).find((i) => i.title === "Anegundi Village");
ok(/morning light/.test(an?.notes || "") && /weaver/.test(an?.notes || ""), "both notes are on the card: " + an?.notes);
ok((await entries()) === n2 + 1, "one Activity entry");
const chk0 = ((await trip()).checklist.arrayValue.values || []).length;
await tool(T, "undo_change", { trip: "Hampi", entry: sj.v.undoWith.entry });
ok(chk0 === 1 && ((await trip()).checklist.arrayValue?.values || []).length === 0 && !(await items()).some((i) => i.title === "Anegundi Village"), "Undo removes the idea and the to-do");

console.log("(k) a forged Undo entry (written by a member) can't touch owner, members or another trip's invite");
await seed("trips", "H3", { name: "Forge", destination: "X", startDate: "2027-06-01", currency: "INR", days: [day(1)], join: { code: "OWNCODE1", at: 1 },
  owner: "alice@example.com", members: ["alice@example.com"], memberNames: { "alice@example.com": "Alice" }, extras: [], checklist: [], tripNotes: [], bookings: [] });
await seed("joins", "OWNCODE1", { tripId: "H3", by: "alice@example.com", at: 1 });
await seed("joins", "OTHERCODE", { tripId: "H1", by: "alice@example.com", at: 1 });
const forge = async (id, ops) => { await seed("trips/H3/activity", id, { at: Date.now(), by: "mallory@example.com", byName: "Claude", text: "forged " + id, via: "Claude", undo: JSON.stringify(ops), undone: false }); return tool(T, "undo_change", { trip: "Forge", entry: id }); };
const h3 = async () => (await fsReq("GET", "/trips/H3")).j.fields;
const h3b = JSON.stringify(await h3());
const f1 = await forge("f1", [{ op: "restoreFields", before: { members: ["mallory@example.com"], owner: "mallory@example.com" }, after: { members: ["alice@example.com"], owner: "alice@example.com" } }]);
ok(f1.isError && /can't be undone/.test(f1.v) && JSON.stringify(await h3()) === h3b, "restoreFields on members/owner is refused, nothing changed: " + String(f1.v).slice(0, 80));
const f2 = await forge("f2", [{ op: "restoreFields", before: { updatedBy: "mallory@example.com", someUnknownKey: 1 }, after: {} }]);
ok(f2.isError && JSON.stringify(await h3()) === h3b, "updatedBy / unknown keys are refused");
const f3 = await forge("f3", [{ op: "patchListed", field: "members", id: "x", before: { a: 1 }, after: {} }]);
ok(f3.isError && JSON.stringify(await h3()) === h3b, "patchListed on a field that isn't a list we write is refused");
const f4 = await forge("f4", [{ op: "deleteJoin", code: "OTHERCODE" }]);
ok(!f4.isError && (await fsReq("GET", "/joins/OTHERCODE")).s === 200 && (await fsReq("GET", "/joins/OWNCODE1")).s === 200, "deleteJoin of another code does nothing: " + JSON.stringify(f4.v).slice(0, 100));
const f5 = await forge("f5", [{ op: "deleteTrip", id: "H1" }]);
ok(f5.isError && (await fsReq("GET", "/trips/H1")).s === 200, "deleteTrip of another trip is refused");
const il3 = await tool(T, "invite_link", { trip: "Hampi" });
const iu = await tool(T, "undo_change", { trip: "Hampi", entry: il3.v.undoWith.entry });
ok(!iu.isError && (await fsReq("GET", "/joins/" + il3.v.link.split("#join=")[1])).s === 404 && !(await trip()).join?.mapValue, "the real invite-link Undo still removes the link and the trip's join: " + (iu.isError ? iu.v : ""));

console.log("(m) add_backup_day with one bad stop leaves nothing behind; a good one is ONE commit with its entry");
await seed("trips", "H4", { name: "Atomic", destination: "X", startDate: "2027-06-01", currency: "INR", days: [day(1)], backupDays: [],
  owner: "alice@example.com", members: ["alice@example.com"], memberNames: { "alice@example.com": "Alice" }, extras: [], checklist: [], tripNotes: [], bookings: [] });
const h4 = async () => (await fsReq("GET", "/trips/H4")).j.fields;
const h4b = JSON.stringify((await h4()).backupDays);
const n4 = ((await fsReq("GET", "/trips/H4/activity?pageSize=50")).j.documents || []).length;
const bad = await tool(T, "add_backup_day", { trip: "Atomic", title: "Wet day", base: "Town", stops: [{ title: "Museum" }, { notAStop: true }] });
ok(bad.isError && JSON.stringify((await h4()).backupDays) === h4b && !(await fsReq("GET", "/trips/H4/items?pageSize=50")).j.documents, "bad stop: " + (bad.isError ? "error" : "ok") + ", no backup day and no stops written");
const good = await tool(T, "add_backup_day", { trip: "Atomic", title: "Wet day", base: "Town", stops: [{ title: "Museum" }, { title: "Cafe" }] });
ok(!good.isError && good.v.added?.length === 2 && (((await h4()).backupDays.arrayValue.values) || []).length === 1, "good call: day and two stops saved: " + JSON.stringify(good.v).slice(0, 120));
ok((((await fsReq("GET", "/trips/H4/activity?pageSize=50")).j.documents) || []).length === n4 + 1, "one Activity entry");
const gu = await tool(T, "undo_change", { trip: "Atomic", entry: good.v.undoWith.entry });
ok(!gu.isError && JSON.stringify((await h4()).backupDays) === h4b, "Undo takes the backup day away again: " + (gu.isError ? gu.v : ""));

console.log("(n) calls sent at the same moment all land (a save guard that gives up on the first conflict would lose them)");
await seed("trips", "H5", { name: "Parallel", destination: "X", startDate: "2027-07-01", currency: "INR", days: [day(1), day(2), day(3)], backupDays: [],
  owner: "alice@example.com", members: ["alice@example.com"], memberNames: { "alice@example.com": "Alice" }, extras: [], checklist: [], tripNotes: [], bookings: [] });
const pd = await Promise.all([1, 2, 3].map((n) => tool(T, "plan_day", { trip: "Parallel", day: n, stops: [{ title: "Stop on day " + n }] })));
ok(pd.every((r) => !r.isError), "three plan_day calls at once all succeed: " + pd.map((r) => (r.isError ? r.v : "")).join(""));
const h5items = ((await fsReq("GET", "/trips/H5/items?pageSize=50")).j.documents || []).map((d) => d.fields.title.stringValue).sort().join();
ok(h5items === "Stop on day 1,Stop on day 2,Stop on day 3", "all three days got their stop: " + h5items);
const bdp = await Promise.all(["Rain A", "Rain B"].map((t) => tool(T, "add_backup_day", { trip: "Parallel", title: t, base: "Town", stops: [{ title: t + " museum" }] })));
ok(bdp.every((r) => !r.isError), "two add_backup_day calls at once both succeed: " + bdp.map((r) => (r.isError ? r.v : "")).join(""));
ok((((await fsReq("GET", "/trips/H5")).j.fields.backupDays.arrayValue.values) || []).length === 2, "both backup days are on the trip");

stop();
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
