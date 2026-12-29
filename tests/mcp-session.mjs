// Connector sign-in and request hardening, no emulator needed: a tiny local server stands in for Google and Firestore.
// Covers: fetch timeouts, one shared sign-in for concurrent calls, a rotated refresh token being followed, a revoked ID token (401) renewed once,
// and the per-call read memo (a read after a write is never stale).
// Run: node tests/mcp-session.mjs
import http from "http";
import { fetchJson, FetchTimeout, firestoreClient } from "../mcp/src/firestore.js";
import { session, exchange, latestToken, SignInExpired } from "../mcp/src/session.js";

let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + m); };
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (email, exp = Math.floor(Date.now() / 1000) + 3600) => `${b64u({ alg: "none" })}.${b64u({ email, email_verified: true, name: "T", exp })}.x`;

const log = [];
let tokenCalls = 0, rotate = false, revokedOnce = false, itemsReads = 0;
const srv = http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    log.push(req.method + " " + req.url.split("?")[0]);
    const json = (s, o) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
    if (req.url.startsWith("/hang")) return; // never answers
    if (req.url.startsWith("/stall")) { res.writeHead(200, { "Content-Type": "application/json", "Content-Length": "100" }); res.write('{"a":'); return; } // headers, then a body that never finishes
    if (req.url.startsWith("/busy")) return json(503, { error: { message: "unavailable" } });
    if (req.url.startsWith("/token")) {
      tokenCalls++;
      return setTimeout(() => json(200, { id_token: jwt("a@example.com"), refresh_token: rotate ? "R2" : "R1" }), 80);
    }
    if (req.url.includes("/documents/aiUsers/")) return json(200, { name: "projects/p/databases/(default)/documents/aiUsers/a@example.com", fields: { on: { booleanValue: true } } });
    if (req.url.includes("/documents/trips/T1/items/") && req.method === "GET") {
      if (!revokedOnce) { revokedOnce = true; return json(401, { error: { status: "UNAUTHENTICATED", message: "revoked" } }); }
      return json(200, { name: "projects/p/databases/(default)/documents/trips/T1/items/x", fields: { title: { stringValue: "ok" } } });
    }
    if (req.url.includes(":runQuery")) { itemsReads++; return json(200, [{ document: { name: "projects/p/databases/(default)/documents/trips/T1/items/i" + itemsReads, updateTime: "2026-01-01T00:00:00Z", fields: { title: { stringValue: "n" + itemsReads } } } }]); }
    if (req.url.includes(":commit")) return json(200, { writeResults: [{}] });
    json(404, {});
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const base = "http://127.0.0.1:" + srv.address().port;
const env = { SECURETOKEN_URL: base + "/token", FIRESTORE_HOST: base, FIREBASE_PROJECT: "p", FIREBASE_API_KEY: "k" };

console.log("(a) every outgoing call has a deadline");
const t0 = Date.now();
const to = await fetchJson(base + "/hang", {}, 250).catch((e) => e);
ok(to instanceof FetchTimeout && Date.now() - t0 < 1500, "a call that never answers fails with a plain 'timed out' message after the deadline: " + to?.message);

const st = await fetchJson(base + "/stall", {}, 250).catch((e) => e);
ok(st instanceof FetchTimeout, "a reply that stalls part way is a timeout too (not an empty answer): " + st?.message);
const sw = await firestoreClient({ ...env, FETCH_MS: "250", FIRESTORE_HOST: base + "/stall" }, "t").create("trips/T1/items", "x", { a: 1 }).catch((e) => e);
ok(sw instanceof FetchTimeout && /may already have been saved/.test(sw.message), "a write that timed out says it may have been saved: " + sw?.message);
const sr = await firestoreClient({ ...env, FETCH_MS: "250", FIRESTORE_HOST: base + "/stall" }, "t").items("T1").catch((e) => e);
ok(sr instanceof FetchTimeout && !/saved/.test(sr.message), "a read that timed out just says to try again");
const dn = await exchange({ ...env, SECURETOKEN_URL: base + "/busy" }, "R9").catch((e) => e);
ok(!(dn instanceof SignInExpired) && /not answering/.test(dn.message), "Google being down is not 'sign in again': " + dn?.message);

console.log("(b) one sign-in is shared, and a rotated refresh token is followed");
const [s1, s2, s3] = await Promise.all([session(env, "R0"), session(env, "R0"), session(env, "R0")]);
ok(tokenCalls === 1 && s1.email === "a@example.com" && s2.email === s3.email, `three calls at once make ONE token request (${tokenCalls})`);
rotate = true;
const who = await exchange(env, "RX");
ok(who.refreshToken === "R2", "exchange reports the refresh token Google handed back");
await session(env, "RY").catch(() => {});
ok(latestToken("RY") === "R2", "a later call with the old token uses the new one");
ok(latestToken("never-seen") === "never-seen", "tokens Google didn't replace are left alone");
const bad = await exchange({ ...env, SECURETOKEN_URL: base + "/nope" }, "R9").catch((e) => e);
ok(bad instanceof SignInExpired, "a refused refresh is SignInExpired");

console.log("(c) a revoked ID token (401) is replaced once");
let renewed = 0;
const fs = firestoreClient(env, "old", async () => { renewed++; return "new"; });
const got = await fs.get("trips/T1/items/x");
ok(renewed === 1 && got?.title === "ok", "the call is retried with a fresh token and succeeds");

console.log("(d) reads are remembered for one call and forgotten by any write");
const fs2 = firestoreClient(env, "t");
itemsReads = 0;
const a = await fs2.items("T1"), b = await fs2.items("T1");
ok(itemsReads === 1 && a[0].title === b[0].title, "the same items are read once");
a[0].title = "changed";
ok((await fs2.items("T1"))[0].title !== "changed", "what a tool does to its copy can't leak into the next read");
const bt = fs2.batch(); bt.patch("trips/T1/items/i1", { title: "z" }); await bt.commit();
const c3 = await fs2.items("T1");
ok(itemsReads === 2, "after a write the items are read again, so a card never shows stale data");
ok(typeof c3[0].updateTime === "string" || c3[0].updateTime === undefined, "documents keep their update time out of their fields");
ok(!("updateTime" in JSON.parse(JSON.stringify(c3[0]))), "…and it never gets written back as data");

srv.close();
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
