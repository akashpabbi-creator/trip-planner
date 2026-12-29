// Connector C2 test: expenses (INR at that date's rate, points), link-only documents, To book, booking links; one Undo each.
// The exchange-rate API is mocked. Run: node tests/mcp-budget-docs.mjs   (needs `cd mcp && npm i`, and the emulator bench in /tmp/claude-0/fbt)
import { spawnSync, spawn } from "child_process";
import { createServer } from "http";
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

const PORT = 8797, RATE_PORT = 8796, W = `http://127.0.0.1:${PORT}`, ORIGIN = "http://localhost:9999";
const FS = "http://127.0.0.1:8080/v1/projects/demo-trips/databases/(default)/documents";
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + m); };

/* ---- mock exchange-rate API (frankfurter: /ecb/<date|latest>?from=X&to=INR, open.er-api: /er/latest/X) */
const rateHits = [];
const RATES = { EUR: { "2025-03-10": 90.5, latest: 91 }, USD: { latest: 83 } };
const rateSrv = createServer((q, r) => {
  rateHits.push(q.url);
  const u = new URL(q.url, "http://x"), m = /^\/ecb\/([^/]+)$/.exec(u.pathname), cur = u.searchParams.get("from");
  r.setHeader("Content-Type", "application/json");
  if (m && RATES[cur]?.[m[1]]) return r.end(JSON.stringify({ date: m[1] === "latest" ? "2026-12-15" : m[1], rates: { INR: RATES[cur][m[1]] } }));
  const e = /^\/er\/latest\/(\w+)$/.exec(u.pathname);
  if (e && e[1] === "GBP") return r.end(JSON.stringify({ rates: { INR: 105 } }));
  r.statusCode = 404; r.end("{}");
}).listen(RATE_PORT, "127.0.0.1");
process.on("exit", () => rateSrv.close());

/* ---- the Worker */
const persist = mkdtempSync(join(tmpdir(), "tp-wr-"));
const worker = spawn(join(root, "mcp/node_modules/.bin/wrangler"), ["dev", "--local", "--port", String(PORT), "--ip", "127.0.0.1", "--persist-to", persist,
  "--var", "FIREBASE_PROJECT:demo-trips", "--var", `FRANKFURTER_URL:http://127.0.0.1:${RATE_PORT}/ecb`, "--var", `ER_API_URL:http://127.0.0.1:${RATE_PORT}/er`, "--var", "FIREBASE_API_KEY:x", "--var", `ALLOWED_ORIGIN:${ORIGIN}`, "--var", `CONNECT_URL:${ORIGIN}/trip-planner/connect.html`,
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
const TOBOOK = { deadline: "2027-03-20", note: "timed entry" };
await seed("trips", "R1", { name: "Rome", destination: "Rome, Italy", startDate: "2027-04-10", currency: "EUR", budget: 1000, rates: { base: "EUR", map: { INR: 0.01 } }, days: [day(1, "Rome"), day(2, "Rome"), day(3, "Florence")],
  owner: "alice@example.com", members: ["alice@example.com"], memberNames: { "alice@example.com": "Alice" }, extras: [], checklist: [{ id: "t1", text: "Buy adaptor", group: "todo", done: false }, { id: "t2", text: "Passport", group: "pack", done: false }],
  tripNotes: [], papers: [], bookings: [{ id: "bk1", kind: "flight", title: "IndiGo DEL-FCO", ref: "ABC123", start: "2027-04-10T06:00", cost: 500, currency: "EUR" }, { id: "bk2", kind: "tickets", title: "Colosseum entry", start: "2027-04-10T09:00" }] });
const it = (id, o) => seed("trips/R1/items", id, { category: "sight", dayId: null, order: 0, addedBy: "alice@example.com", addedAt: 1000, ...o });
await it("s1", { title: "Colosseum", dayId: "r1", order: 0, toBook: TOBOOK });
await it("s2", { title: "Vatican Museums", dayId: "r2", order: 0, toBook: { deadline: "2027-03-01", note: "sells out" } });
await it("s3", { title: "Pantheon", dayId: "r2", order: 1 });
await it("idea1", { title: "Trevi Fountain", toBook: { deadline: "2027-03-05", note: "not on a day" } });

const A = await connect({ email: "alice@example.com" });
const T = A.token.access_token;
const trip = async () => (await fsReq("GET", "/trips/R1")).j.fields;
const itemsNow = async () => {
  const r = await fsReq("GET", "/trips/R1/items?pageSize=300");
  return (r.j.documents || []).map((d) => ({ id: d.name.split("/").pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, v.stringValue ?? v.doubleValue ?? v.integerValue ?? v.booleanValue ?? v.mapValue ?? v.arrayValue ?? null])) }));
};
const plain = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).filter(([k, v]) => !/^updated/.test(k) && v !== null && v !== "").sort(([a], [b]) => a.localeCompare(b))));
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const snap = async () => { const t = await trip(); const { updatedAt, updatedBy, updatedByName, ...rest } = t; return JSON.stringify(sorted([rest, (await itemsNow()).sort((a, b) => a.id.localeCompare(b.id)).map((i) => Object.fromEntries(Object.entries(i).filter(([k, v]) => !/^updated/.test(k) && v !== null && v !== "")))])); };
const gt = async () => (await tool(T, "get_trip", { trip: "Rome" })).v;
const files = async () => ((await fsReq("GET", "/trips/R1/files?pageSize=50")).j.documents || []).length;
const S0 = await snap();

console.log("(a) add_expense: INR at that date's rate");
const x1 = await tool(T, "add_expense", { trip: "Rome", label: "Hotel Aurora, 3 nights", amount: 300, currency: "EUR", date: "2025-03-10", detail: "2 adults", bookingId: "bk1" });
ok(!x1.isError && x1.v.saved === true && x1.v.costINR === 27150 && x1.v.rate === 90.5 && x1.v.rateDate === "2025-03-10" && x1.v.rateFinal === true, "a past EUR date is converted at THAT date's rate (300 x 90.5 = 27150), final: " + JSON.stringify(x1.v));
ok(rateHits.some((u) => u.startsWith("/ecb/2025-03-10?from=EUR&to=INR")), "the dated rate was asked for");
const e1 = (await trip()).extras.arrayValue.values[0].mapValue.fields;
ok(e1.paidWith.stringValue === "money" && e1.currency.stringValue === "EUR" && Number(e1.amount.doubleValue ?? e1.amount.integerValue) === 300 && Number(e1.cost.doubleValue ?? e1.cost.integerValue) === 27150 && e1.rateFinal.booleanValue === true && e1.date.stringValue === "2025-03-10" && e1.bookingId.stringValue === "bk1" && e1.detail.stringValue === "2 adults" && e1.byName.stringValue && e1.by.stringValue === "alice@example.com", "stored with the full budget.js shape (amount, currency, rate, rateDate, rateFinal, paidWith, date, bookingId, detail, by, byName)");
const x2 = await tool(T, "add_expense", { trip: "Rome", label: "Hotel Aurora, 3 nights", amount: 300, currency: "EUR", date: "2025-03-10" });
ok(x2.v.saved === false, "the same expense again is skipped");
const x3 = await tool(T, "add_expense", { trip: "Rome", label: "Day tour", amount: 200, currency: "EUR", date: "2099-01-01" });
ok(x3.v.costINR === 18200 && x3.v.rateFinal === false && rateHits.some((u) => u.startsWith("/ecb/latest?from=EUR")), "a future date uses the latest rate and is marked as an estimate (rateFinal false)");
const x4 = await tool(T, "add_expense", { trip: "Rome", label: "Gelato", amount: 6, day: 2 });
ok(x4.v.date === "2027-04-11" && x4.v.currency === "EUR", "day N files it under that day (date 2027-04-11) in the trip's currency by default");
const x5 = await tool(T, "add_expense", { trip: "Rome", label: "Museum pass", amount: 40, currency: "GBP", date: "2025-03-10" });
ok(!x5.isError && x5.v.costINR === 4200 && x5.v.rateFinal === false && x5.v.warnings?.length, "when the dated source has no rate it falls back to the latest rate, marked as an estimate, with a warning");
const x6 = await tool(T, "add_expense", { trip: "Rome", label: "Souvenirs", amount: 10, currency: "XYZ", date: "2025-03-10" });
ok(!x6.isError && x6.v.costINR === undefined && x6.v.warnings?.some((w) => /No exchange rate/.test(w)), "no rate anywhere: saved with the rate pending and a warning (the app fills it in)");
const inr = await tool(T, "add_expense", { trip: "Rome", label: "Visa fee", amount: 2500, currency: "INR" });
ok(inr.v.costINR === 2500 && inr.v.rate === undefined, "INR needs no rate");
ok((await tool(T, "add_expense", { trip: "Rome", label: "x", amount: -5 })).isError && (await tool(T, "add_expense", { trip: "Rome", label: "x", amount: 5, date: "tomorrow" })).isError && (await tool(T, "add_expense", { trip: "Rome", label: "x", amount: 5, bookingId: "nope" })).isError, "bad amount, date or booking id are refused");

console.log("(b) points entries count only the cash");
const p1 = await tool(T, "add_expense", { trip: "Rome", label: "Air India flight", paidWith: "points", pointsUsed: 45000, programme: "Flying Returns", cashPaid: 4200, valueINR: 38000, date: "before" });
ok(!p1.isError && p1.v.costINR === 4200, "cost is only the cash paid: " + JSON.stringify(p1.v));
const pe = (await trip()).extras.arrayValue.values.map((v) => v.mapValue.fields).find((f) => f.label.stringValue === "Air India flight");
ok(pe.paidWith.stringValue === "points" && Number(pe.pointsUsed.integerValue ?? pe.pointsUsed.doubleValue) === 45000 && pe.programme.stringValue === "Flying Returns" && Number(pe.valueINR.integerValue ?? pe.valueINR.doubleValue) === 38000 && pe.currency.stringValue === "INR" && pe.rateFinal.booleanValue === true && pe.valueCheckedOn.stringValue, "stored as paidWith points with programme, pointsUsed, cashPaid, valueINR");
ok((await tool(T, "add_expense", { trip: "Rome", label: "x", paidWith: "points" })).isError, "points without pointsUsed is refused");
const b1 = (await gt()).budgetSummary;
ok(b1.spent === 27150 + 18200 + 6 * 91 + 4200 + 2500 + 4200 + 0 && b1.savedWithPoints === 33800 && b1.budget === 100000 && b1.left === 100000 - b1.spent && b1.waitingForRate === 1, "get_trip.budgetSummary: spent, left vs budget, saved with points (value - cash), waiting for a rate: " + JSON.stringify(b1));
ok(b1.byDay.find((d) => d.label === "Day 2")?.total === 546 && b1.byDay[0].label === "Before you go", "spent by day (Day 2 = 6 EUR at 91) and Before you go first");

console.log("(c) update, remove, Undo");
const n0 = (await gt()).extras.length;
const u1 = await tool(T, "update_expense", { trip: "Rome", id: x4.v.id, amount: 8 });
ok(!u1.isError && u1.v.costINR === 728, "update_expense recomputes the INR value");
await tool(T, "undo_change", { trip: "Rome", entry: u1.v.undoWith.entry });
ok(((await gt()).extras.find((e) => e.id === x4.v.id).cost) === 546, "Undo restores the old value");
const u2 = await tool(T, "update_expense", { trip: "Rome", id: x4.v.id, label: "Gelato (day 2)" });
ok(!u2.isError && ((await gt()).extras.find((e) => e.id === x4.v.id).rate) === 91, "a label-only change keeps the rate");
const rm = await tool(T, "remove_expense", { trip: "Rome", id: x1.v.id });
ok(!rm.isError && (await gt()).extras.length === n0 - 1, "remove_expense");
await tool(T, "undo_change", { trip: "Rome", entry: rm.v.undoWith.entry });
ok((await gt()).extras.length === n0, "Undo puts it back");
const ex = await tool(T, "add_extra", { trip: "Rome", label: "Return flights", cost: 24000 });
ok(ex.v.saved === true && (await tool(T, "add_extra", { trip: "Rome", label: "return flights", cost: 24000 })).v.saved === false && (await gt()).extras.find((e) => e.id === ex.v.id).cost === 24000, "add_extra still works as an INR alias");

console.log("(d) attach_document: links only");
await tool(T, "undo_change", { trip: "Rome" }); // the add_extra
const F0 = await files();
const d1 = await tool(T, "attach_document", { trip: "Rome", stop: "Colosseum", title: "Colosseum timed ticket", kind: "ticket", url: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQ/view?usp=sharing" });
ok(!d1.isError && d1.v.saved && d1.v.linkOnly && d1.v.inDrive && d1.v.toBookCleared === "Colosseum", "attached to a stop; the Drive id is parsed; its To book is cleared: " + JSON.stringify(d1.v));
const s1 = (await itemsNow()).find((i) => i.id === "s1");
const dr = s1.docs.values[0].mapValue.fields;
ok(s1.toBook === null && dr.driveId.stringValue === "1AbCdEfGhIjKlMnOpQ" && dr.inDrive.booleanValue === true && Number(dr.chunks.integerValue ?? 0) === 0 && dr.kind.stringValue === "ticket" && dr.url.stringValue.startsWith("https://drive.google.com/") && dr.by.stringValue === "alice@example.com" && dr.id.stringValue.startsWith("d"), "the stop holds a link-only record (chunks 0, driveId, inDrive, kind, url, by) and no toBook");
ok((await tool(T, "attach_document", { trip: "Rome", stop: "Colosseum", title: "again", url: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQ/view?usp=sharing" })).v.saved === false, "the same link on the same stop is skipped");
const d2 = await tool(T, "attach_document", { trip: "Rome", booking: "IndiGo DEL-FCO", title: "E-ticket", kind: "flight", url: "https://example.com/eticket/ABC123" });
ok(!d2.isError && d2.v.saved && !d2.v.inDrive, "attached to a booking by title; a plain https link has no Drive id");
const d3 = await tool(T, "attach_document", { trip: "Rome", alwaysHandy: true, title: "Travel insurance", url: "https://example.com/policy.pdf" });
const tr = await trip();
ok(!d3.isError && tr.papers.arrayValue.values.length === 1 && tr.papers.arrayValue.values[0].mapValue.fields.handy.booleanValue === true && tr.papers.arrayValue.values[0].mapValue.fields.kind.stringValue === "paper", "Always handy gets a paper record marked handy");
ok((await tool(T, "attach_document", { trip: "Rome", title: "x", url: "https://x.com/a" })).isError && (await tool(T, "attach_document", { trip: "Rome", stop: "Colosseum", booking: "IndiGo DEL-FCO", title: "x", url: "https://x.com/a" })).isError, "exactly one place is required");
ok((await tool(T, "attach_document", { trip: "Rome", stop: "Pantheon", title: "x", url: "http://x.com/a" })).isError && (await tool(T, "attach_document", { trip: "Rome", stop: "Pantheon", title: "x", url: "javascript:alert(1)" })).isError, "only https links are accepted");
const dup = await tool(T, "attach_document", { trip: "Rome", booking: "bk1", title: "dup", url: "https://example.com/eticket/ABC123" });
ok(dup.v.saved === false, "the same link on the same booking is skipped");
const docs = (await gt()).documents; 
ok(docs.length === 3 && docs.some((d) => d.on === "Always handy") && docs.some((d) => d.on === "stop: Colosseum") && docs.some((d) => /booking: IndiGo/.test(d.on)), "get_trip lists every document with where it hangs");
ok((await files()) === F0, "nothing was written to the files subcollection");

console.log("(e) a booking linked to a stop: attaching clears To book");
const l1 = await tool(T, "update_booking", { trip: "Rome", id: "bk2", itemId: "Vatican Museums" });
ok(!l1.isError && (await itemsNow()).find((i) => i.id === "s2").toBook === null && ((await trip()).bookings.arrayValue.values.find((b) => b.mapValue.fields.id.stringValue === "bk2").mapValue.fields.itemId.stringValue === "s2"), "update_booking itemId links the booking to the stop and clears its To book");
await tool(T, "undo_change", { trip: "Rome", entry: l1.v.undoWith.entry });
ok((await itemsNow()).find((i) => i.id === "s2").toBook !== null, "Undo restores the To book and unlinks");
const mk = await tool(T, "mark_to_book", { trip: "Rome", booking: "bk2" });
ok(mk.isError && /isn't linked/.test(mk.v), "mark_to_book by a booking needs it linked to a stop");
await tool(T, "update_booking", { trip: "Rome", id: "bk2", itemId: "s3" });
const d4 = await tool(T, "attach_document", { trip: "Rome", booking: "bk2", title: "Entry voucher", kind: "ticket", url: "https://example.com/v/1" });
ok(!d4.isError && d4.v.saved, "a booking linked to a stop takes a document");
ok((await tool(T, "update_booking", { trip: "Rome", id: "bk2", itemId: "" })).v.changed?.includes("itemId"), "an empty itemId unlinks");
ok((await tool(T, "update_booking", { trip: "Rome", id: "bk2", itemId: "No such place" })).isError, "an unknown stop is refused");
const ab = await tool(T, "add_booking", { trip: "Rome", kind: "tickets", title: "Pantheon entry", start: "2027-04-11T11:00", itemId: "Vatican Museums" });
ok(!ab.isError && ab.v.linkedTo === "Vatican Museums" && (await itemsNow()).find((i) => i.id === "s2").toBook === null, "add_booking itemId also links and clears To book");
await tool(T, "undo_change", { trip: "Rome", entry: ab.v.undoWith.entry });

console.log("(f) mark_to_book and the list");
const m1 = await tool(T, "mark_to_book", { trip: "Rome", stop: "Pantheon", deadline: "2027-03-15", note: "free but queue" });
ok(!m1.isError && m1.v.toBook?.deadline === "2027-03-15", "mark_to_book sets a deadline and note");
ok((await tool(T, "mark_to_book", { trip: "Rome", stop: "Colosseum", note: "x" })).v.warnings?.some((w) => /already has a booking or document/.test(w)), "…and warns when the stop already has a document (the app then shows Booked)");
await tool(T, "undo_change", { trip: "Rome" });
await tool(T, "update_booking", { trip: "Rome", id: "bk2", itemId: "" });
const m2 = await tool(T, "mark_to_book", { trip: "Rome", stop: "Trevi Fountain", deadline: "2027-03-02", note: "x" });
ok(m2.v.warnings?.some((w) => /isn't on a day/.test(w)), "an Idea can be marked, with a warning that it isn't listed until it is on a day");
ok((await tool(T, "mark_to_book", { trip: "Rome", stop: "Pantheon", deadline: "15/03" })).isError && (await tool(T, "mark_to_book", { trip: "Rome", stop: "Pantheon" })).isError, "a bad deadline, or nothing to set, is refused");
const tb = (await gt()).toBook;
ok(tb.map((x) => x.title).join() === "Vatican Museums,Pantheon" || tb.map((x) => x.title).join() === "Pantheon,Vatican Museums", "get_trip.toBook lists stops on days only (not the Idea): " + tb.map((x) => x.title).join());
ok(tb[0].deadline <= tb[1].deadline && tb[0].day >= 1 && tb[0].overdue === undefined || tb[0].overdue === true, "sorted by deadline, with day numbers");
const g = await gt();
ok(g.openTodos.length === 1 && g.openTodos[0].text === "Buy adaptor", "get_trip lists open to-dos (not packing)");
const cl = await tool(T, "mark_to_book", { trip: "Rome", stop: "Pantheon", clear: true });
ok(!cl.isError && (await itemsNow()).find((i) => i.id === "s3").toBook === null, "clear true removes it");
await tool(T, "undo_change", { trip: "Rome", entry: cl.v.undoWith.entry });
ok((await itemsNow()).find((i) => i.id === "s3").toBook !== null, "Undo puts it back");

console.log("(g) remove_document and Undo");
const colDoc = (await gt()).documents.find((d) => d.on === "stop: Colosseum").id;
const nDocs = (await gt()).documents.length;
const rd = await tool(T, "remove_document", { trip: "Rome", id: colDoc });
ok(!rd.isError && (await gt()).documents.length === nDocs - 1 && (await files()) === F0, "removes the record only (the files subcollection is untouched)");
await tool(T, "undo_change", { trip: "Rome", entry: rd.v.undoWith.entry });
ok((await gt()).documents.some((d) => d.id === colDoc), "Undo restores it");
const hd = (await gt()).documents.find((d) => d.on === "Always handy").id;
const rd2 = await tool(T, "remove_document", { trip: "Rome", id: hd });
ok(!rd2.isError && (((await trip()).papers.arrayValue?.values) || []).length === 0, "an Always handy record is removed");
await tool(T, "undo_change", { trip: "Rome", entry: rd2.v.undoWith.entry });
ok((await gt()).documents.some((d) => d.id === hd), "…and restored");
await seed("trips/R1/items", "withfile", { title: "Has file", category: "sight", dayId: "r3", order: 0, addedBy: "alice@example.com", addedAt: 1, docs: [{ id: "dfile", title: "Uploaded", kind: "ticket", chunks: 2, inDrive: true }] });
ok((await tool(T, "remove_document", { trip: "Rome", id: "dfile" })).isError, "a document whose file the app saved is refused (remove it in the app)");
ok((await tool(T, "remove_document", { trip: "Rome", id: "nope" })).isError, "an unknown id is refused");

console.log("(h) apply_changes: one Undo for expenses, a document and To book");
const S1 = await snap();
const ac = await tool(T, "apply_changes", { trip: "Rome", operations: [
  { tool: "add_expense", arguments: { label: "Dinner", amount: 50, currency: "EUR", date: "2025-03-10" } },
  { tool: "attach_document", arguments: { stop: "Pantheon", title: "Pantheon slot", url: "https://example.com/p" } },
  { tool: "mark_to_book", arguments: { stop: "Vatican Museums", deadline: "2027-03-01", note: "book" } } ] });
ok(!ac.isError && ac.v.changed && ac.v.applied === 3, "three operations apply together: " + (ac.isError ? ac.v : ""));
ok((await gt()).extras.some((e) => e.label === "Dinner" && e.cost === 4525), "the staged expense kept its rate");
await tool(T, "undo_change", { trip: "Rome", entry: ac.v.undoWith.entry });
const S2 = await snap(); if (S2 !== S1) { const a1 = JSON.parse(S1), a2 = JSON.parse(S2); console.log(JSON.stringify(a1[0]).length, JSON.stringify(a2[0]).length); for (const k of Object.keys(a1[0])) if (JSON.stringify(a1[0][k]) !== JSON.stringify(a2[0][k])) console.log("DIFF", k, JSON.stringify(a1[0][k]).slice(0, 600), "\n  vs", JSON.stringify(a2[0][k]).slice(0, 600)); a1[1].forEach((x, i) => { if (x !== a2[1][i]) console.log("ITEM", x, "\n  vs", a2[1][i]); }); }
ok(S2 === S1, "one Undo puts all of it back");

console.log("(e) F7/F8: a EUR trip: budget in EUR through the saved rate, bookings counted; documents are link-only");
const bb0 = (await gt()).budgetSummary;
ok(bb0.budget === 100000 && bb0.budgetAsSet === "1000 EUR", "a 1000 EUR budget at 0.01 EUR per INR is 100,000 INR (not 1,000 INR, not 1000 EUR as rupees): " + JSON.stringify(bb0));
const nb = await tool(T, "add_booking", { trip: "Rome", kind: "hotel", title: "Hotel Roma", start: "2027-04-10", end: "2027-04-13", cost: 200, currency: "EUR" });
const bb1 = (await gt()).budgetSummary;
ok(!nb.isError && bb1.booked === 20000 && bb1.committed === bb0.spent + 20000 && bb1.left === 100000 - bb0.spent - 20000, "a booking with no expense counts against the budget like the app's Budget screen: " + JSON.stringify(bb1));
const rr = (await tool(T, "create_trip", { name: "Paris", destination: "Paris", startDate: "2027-06-01", days: 2, currency: "EUR", budget: 2000 })).v;
ok(rr.created && rr.trip.budget === 2000, "create_trip keeps the budget in the trip's own currency");
ok(dr.linkOnly?.booleanValue === true, "linked documents are saved with linkOnly true, so the app never moves or trashes them");

console.log("(i) tools are listed, receipts exist");
const list = (await mcp(T, "tools/list", {})).j.result.tools.map((t) => t.name);
ok(["add_expense", "update_expense", "remove_expense", "attach_document", "remove_document", "mark_to_book", "add_extra", "remove_extra"].every((n) => list.includes(n)) && list.filter((n) => n === "add_extra").length === 1, "tools/list has the new tools, add_extra once");

stop();
console.log(fails ? `\n${fails} FAILED` : "\nAll connector budget/docs checks passed");
process.exit(fails ? 1 : 0);
