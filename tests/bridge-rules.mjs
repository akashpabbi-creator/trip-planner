// Firestore rules test: the old Claude link (bridges) is closed except delete, and the existing trip rules still hold, against the emulator.
// Run: node tests/bridge-rules.mjs   (starts the emulators itself via the firebase CLI in /tmp/claude-0/fbt)
import { spawnSync } from "child_process";
import { mkdtempSync, writeFileSync, copyFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (!process.env.RULES_CHILD) {
  const dir = mkdtempSync(join(tmpdir(), "tp-rules-"));
  writeFileSync(join(dir, "firebase.json"), JSON.stringify({ firestore: { rules: "firestore.rules" }, emulators: { firestore: { port: 8080 }, auth: { port: 9099 }, ui: { enabled: false } } }));
  copyFileSync(join(root, "firestore.rules"), join(dir, "firestore.rules"));
  const fb = process.env.FIREBASE_BIN || "/tmp/claude-0/fbt/node_modules/.bin/firebase";
  const r = spawnSync(fb, ["emulators:exec", "--only", "firestore,auth", "--project", "demo-trips", `RULES_CHILD=1 node ${fileURLToPath(import.meta.url)}`], { stdio: "inherit", cwd: dir });
  process.exit(r.status ?? 1);
}

const FS = "http://127.0.0.1:8080/v1/projects/demo-trips/databases/(default)/documents";
const DOC = "projects/demo-trips/databases/(default)/documents";
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + m); };

const val = (v) => v === null ? { nullValue: null } : typeof v === "string" ? { stringValue: v } : typeof v === "boolean" ? { booleanValue: v }
  : typeof v === "number" ? { integerValue: String(v) } : Array.isArray(v) ? { arrayValue: { values: v.map(val) } } : { mapValue: { fields: fields(v) } };
const fields = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, val(v)]));
async function signIn(email) {
  const tok = JSON.stringify({ sub: email, email, email_verified: true, name: email });
  const r = await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=x", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ postBody: `id_token=${encodeURIComponent(tok)}&providerId=google.com`, requestUri: "http://localhost", returnIdpCredential: true, returnSecureToken: true }),
  });
  return (await r.json()).idToken;
}
async function req(method, path, { token, body } = {}) {
  const r = await fetch(FS + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => ({})) };
}
const create = (col, id, data, token) => req("POST", `/${col}?documentId=${id}`, { token, body: { fields: fields(data) } });
const patch = (path, data, token) => req("PATCH", `/${path}?${Object.keys(data).map((k) => "updateMask.fieldPaths=" + k).join("&")}`, { token, body: { fields: fields(data) } });
const commit = (writes, token) => fetch(`http://127.0.0.1:8080/v1/projects/demo-trips/databases/(default)/documents:commit`, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: JSON.stringify({ writes }) }).then(async (r) => ({ s: r.status, j: await r.json().catch(() => ({})) }));
const append = (tok, entries, extra = []) => commit([{ transform: { document: `${DOC}/bridges/${tok}`, fieldTransforms: [
  { fieldPath: "inbox", appendMissingElements: { values: entries.map((e) => val(e)) } }, { fieldPath: "inboxAt", setToServerValue: "REQUEST_TIME" }, ...extra] }, currentDocument: { exists: true } }]);

const alice = await signIn("alice@example.com"), bob = await signIn("bob@example.com"), eve = await signIn("eve@example.com"), carl = await signIn("carl@example.com");
// alice and eve are AI users (admins); bob and carl are plain members. "owner" bypasses the rules to seed.
for (const e of ["alice@example.com", "eve@example.com"]) await create("aiUsers", e, { on: true }, "owner");
await create("trips", "T1", { name: "Rome", owner: "alice@example.com", members: ["alice@example.com"] }, alice);
await patch("trips/T1", { members: ["alice@example.com", "bob@example.com"] }, alice);
await create("trips", "T2", { name: "Other", owner: "eve@example.com", members: ["eve@example.com"] }, eve);
const TOK = "tok_" + "a".repeat(28);
const doc = { tripId: "T1", by: "Alice", at: 1, on: true, snapshot: "", snapshotAt: 0, inbox: [] };
await create("bridges", TOK, doc, "owner"); // a leftover from before the bridge was removed

console.log("(a) the old Claude link can no longer be read, made or changed");
ok((await req("GET", `/bridges/${TOK}`)).s === 403, "unauthenticated GET by token is denied");
ok((await req("GET", `/bridges/${TOK}`, { token: alice })).s === 403, "even an AI member can't read it");
ok((await req("GET", `/bridges`, { token: alice })).s === 403, "list is denied");
ok((await create("bridges", "tok_new_" + "n".repeat(20), doc, alice)).s === 403, "an AI member can't create one");
ok((await patch(`bridges/${TOK}`, { snapshot: "x" }, alice)).s === 403, "an AI member can't update it");
const entry = { id: "e1", at: 1700000000000, json: "{}" };
ok((await append(TOK, [entry])).s === 403, "unauthenticated inbox append is denied");
ok((await patch(`bridges/${TOK}`, { inbox: [entry] })).s === 403, "unauthenticated inbox write is denied");

console.log("(b) cleanup still works: delete is for AI users on the trip");
ok((await req("DELETE", `/bridges/${TOK}`)).s === 403, "unauthenticated delete denied");
ok((await req("DELETE", `/bridges/${TOK}`, { token: bob })).s === 403, "a plain member can't delete");
ok((await req("DELETE", `/bridges/${TOK}`, { token: eve })).s === 403, "an AI user who isn't on the trip can't delete");
ok((await req("DELETE", `/bridges/${TOK}`, { token: alice })).s === 200, "an AI user on the trip deletes it");

console.log("(c) existing trip rules still hold");
ok((await req("GET", `/trips/T1`)).s === 403, "unauthenticated trip read denied");
ok((await req("GET", `/trips/T1`, { token: bob })).s === 200, "member reads the trip");
ok((await req("GET", `/trips/T1`, { token: eve })).s === 403, "non-member trip read denied");
ok((await patch(`trips/T1`, { name: "Rome 2" }, bob)).s === 200, "member edits the trip");
ok((await patch(`trips/T1`, { owner: "bob@example.com" }, bob)).s === 403, "owner can't be changed");
ok((await create("trips", "T3", { name: "x", owner: "alice@example.com", members: ["alice@example.com", "bob@example.com"] }, alice)).s === 403, "can't create a trip with someone else as a member");
ok((await create("trips", "T4", { name: "x", owner: "carl@example.com", members: ["carl@example.com"] }, carl)).s === 403, "someone with no creators doc and no aiUsers doc can't create a trip");
ok((await create("trips/T1/items", "i1", { title: "Colosseum" }, bob)).s === 200, "member adds an item");
ok((await create("trips/T1/items", "i2", { title: "Nope" }, eve)).s === 403, "non-member can't add an item");
ok((await req("GET", `/trips/T1/items/i1`)).s === 403, "unauthenticated item read denied");
ok((await req("GET", `/trips/T1/secrets/x`, { token: alice })).s === 403, "other subcollections are denied");
ok((await req("DELETE", `/trips/T1`, { token: bob })).s === 403, "only the owner deletes a trip");
ok((await req("DELETE", `/trips/T1`, { token: alice })).s === 200, "owner deletes the trip");

console.log(fails ? `\n${fails} failure(s)` : "\nAll rules checks passed");
process.exit(fails ? 1 : 0);
