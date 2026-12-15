// Firestore rules test for synced document copies: trips/{id}/files is readable and writable by trip members only. Emulator.
// Run: node tests/docs-rules.mjs   (starts the emulators itself via the firebase CLI in /tmp/claude-0/fbt)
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

const A = "akash@example.com", F = "fiona@example.com", X = "xena@example.com";
const [akash, fiona, xena] = await Promise.all([A, F, X].map(signIn));
await create("trips", "T1", { name: "Goa", owner: A, members: [A, F] }, "owner");
const chunk = (n) => ({ fileId: "d1", n, total: 2, b64: "QUJD", mime: "application/pdf" });

console.log("synced document copies (trips/{id}/files)");
ok((await create("trips/T1/files", "d1_0", chunk(0), akash)).s === 200, "the owner writes a chunk");
ok((await create("trips/T1/files", "d1_1", chunk(1), fiona)).s === 200, "another member writes a chunk");
ok((await req("GET", "/trips/T1/files/d1_0", { token: fiona })).s === 200, "a member reads a chunk");
ok((await req("GET", "/trips/T1/files", { token: fiona })).s === 200, "a member lists the chunks");
ok((await req("GET", "/trips/T1/files/d1_0", { token: xena })).s === 403, "someone not on the trip can't read a chunk");
ok((await create("trips/T1/files", "d2_0", chunk(0), xena)).s === 403, "someone not on the trip can't write one");
ok((await req("GET", "/trips/T1/files/d1_0")).s === 403, "signed-out can't read one");
ok((await req("DELETE", "/trips/T1/files/d1_1", { token: fiona })).s === 200, "a member deletes a chunk (removing a document)");
ok((await create("trips/T1/other", "x", { a: "b" }, akash)).s === 403, "other subcollections stay closed");

console.log(fails ? `\n${fails} failure(s)` : "\nAll document rules checks passed");
process.exit(fails ? 1 : 0);
