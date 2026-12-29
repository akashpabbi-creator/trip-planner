// Offline edits: the real app against the Firebase emulators; goes offline, edits (Save pop-up, txTrip), reconnects, checks the server.
// Run: node tests/offline.mjs   (starts the emulators itself; needs /tmp/claude-0/fbt for firebase-tools and the SDK files)
import { createRequire } from "module";
import { execSync, spawn, spawnSync } from "child_process";
import { mkdtempSync, writeFileSync, copyFileSync, readFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const FBT = "/tmp/claude-0/fbt/node_modules";
if (!process.env.OFFLINE_CHILD) {
  const dir = mkdtempSync(join(tmpdir(), "tp-offline-emu-"));
  writeFileSync(join(dir, "firebase.json"), JSON.stringify({ firestore: { rules: "firestore.rules" }, emulators: { firestore: { port: 8080 }, auth: { port: 9099 }, ui: { enabled: false } } }));
  copyFileSync(join(root, "firestore.rules"), join(dir, "firestore.rules"));
  const r = spawnSync(`${FBT}/.bin/firebase`, ["emulators:exec", "--only", "firestore,auth", "--project", "demo-trips", `OFFLINE_CHILD=1 node ${fileURLToPath(import.meta.url)}`], { stdio: "inherit", cwd: dir });
  process.exit(r.status ?? 1);
}

const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");
const dir = mkdtempSync(join(tmpdir(), "tp-offline-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), `window.FIREBASE_CONFIG = { apiKey: "fake-key", authDomain: "demo-trips.firebaseapp.com", projectId: "demo-trips" };
window.FIREBASE_EMULATORS = true; window.TEST_GOOGLE_USER = { email: "akash@example.com", name: "Akash" };\n`);
const PORT = 8800 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const URL0 = `http://127.0.0.1:${PORT}/`;
const FS = "http://127.0.0.1:8080/v1/projects/demo-trips/databases/(default)/documents";

let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const errors = [];
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 800 } });
const p = await ctx.newPage();
p.on("pageerror", (e) => errors.push(e.message));
p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR|offline|WebChannel|transport errored|Could not reach/i.test(m.text())) errors.push("console: " + m.text()); });
await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
  const u = new URL(r.request().url());
  if (u.hostname === "www.gstatic.com" && u.pathname.startsWith("/firebasejs/10.12.2/"))
    return r.fulfill({ status: 200, contentType: "application/javascript", headers: { "access-control-allow-origin": "*" }, body: readFileSync(join(FBT, "firebase", u.pathname.split("/").pop())) });
  return r.fulfill({ status: 200, contentType: "text/plain", headers: { "access-control-allow-origin": "*" }, body: "" });
});
const until = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f().catch(() => false)) return true; await new Promise((r) => setTimeout(r, 300)); } return false; };
const rest = async (path) => (await fetch(`${FS}/${path}`, { headers: { Authorization: "Bearer owner" } })).json();
const tripJson = async (id) => rest("trips/" + id);
const itemsJson = async (id) => (await rest(`trips/${id}/items`)).documents || [];
try {
  // Only approved people can create trips: seed the test user as one.
  await fetch(`${FS}/creators?documentId=akash@example.com`, { method: "POST", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" }, body: JSON.stringify({ fields: { on: { booleanValue: true } } }) });
  await p.goto(URL0);
  await p.click("[data-action=signin]");
  await p.click("[data-action=newTrip]");
  await p.fill("[name=name]", "Offline test");
  await p.fill("[name=destination]", "Rome");
  await p.fill("[name=numDays]", "3");
  await p.click("#modalForm button[value=ok]");
  await p.waitForSelector(".tab-body");
  const tripId = await p.evaluate(() => window.__tripCtx.S.tripId);
  const itemId = await p.evaluate(async () => {
    const c = window.__tripCtx, S = c.S;
    return S.store.addItem(S.tripId, { title: "Colosseum", category: "sight", location: "Rome", description: "", image: "", siteName: "", url: "", time: "", cost: 0, mustDo: false, notes: "", durationMin: 60, addedBy: S.me.email, addedByName: S.me.name, addedAt: Date.now(), dayId: S.trip.days[0].id, order: 1, ...c.stampMe() });
  });
  await p.waitForSelector(".stop-row");
  await p.waitForFunction(async () => (await new Promise((r) => setTimeout(r, 600)), true));
  ok((await itemsJson(tripId)).length === 1, "online: stop reached the server");

  console.log("go offline");
  await ctx.setOffline(true);
  await p.waitForFunction(() => !navigator.onLine);
  ok(true, "context offline (navigator.onLine false)");

  // (a) Save pop-up closes quickly and the change shows
  await p.click(".stop-row");
  await p.click(".ssheet [data-action=editItem]");
  await p.evaluate(() => { window.__tripCtx.S.sheet = null; window.__tripCtx.render(); });
  await p.fill("#modalForm [name=title]", "Colosseum EDITED");
  const t0 = Date.now();
  await p.click("#modalForm button[value=ok]");
  await p.waitForFunction(() => !document.getElementById("modal")?.open && !document.querySelector("dialog[open]"), null, { timeout: 2500 });
  const dt = Date.now() - t0;
  ok(dt < 1500, `Save pop-up closed offline in ${dt}ms`);
  await p.waitForFunction(() => document.body.textContent.includes("Colosseum EDITED"), null, { timeout: 3000 });
  ok(true, "edited stop title shows offline");
  const act = await p.evaluate(() => window.__tripCtx.S.activity?.length ?? null);
  console.log("  (activity entries locally: " + act + ")");

  // (b) txTrip edit offline
  const nDays = await p.evaluate(() => window.__tripCtx.S.trip.days.length);
  await p.click(".dchip.all:not(.on)").catch(() => {});
  await p.click("[data-action=addDay]");
  await p.waitForFunction((n) => window.__tripCtx.S.trip.days.length === n + 1, nDays, { timeout: 3000 });
  ok(true, "add day (txTrip) works offline and shows");
  const sync = await p.evaluate(() => window.__tripCtx.S.sync);
  ok(sync === "offline", "sync indicator says offline: " + sync);
  const srvDays = (await tripJson(tripId)).fields.days.arrayValue.values.length;
  ok(srvDays === nDays, "server still has the old day count while offline (" + srvDays + ")");

  console.log("back online");
  await ctx.setOffline(false);
  await p.waitForFunction(() => navigator.onLine);
  await p.waitForFunction(async ([tid, n]) => {
    const j = await (await fetch(`http://127.0.0.1:8080/v1/projects/demo-trips/databases/(default)/documents/trips/${tid}`, { headers: { Authorization: "Bearer owner" } })).json();
    return j.fields?.days?.arrayValue?.values?.length === n + 1;
  }, [tripId, nDays], { timeout: 20000 });
  ok(true, "server received the offline day edit after reconnect");
  ok(await until(async () => (await itemsJson(tripId))[0].fields.title.stringValue === "Colosseum EDITED"), "server received the offline stop edit");
  ok(await until(async () => { const a = (await rest(`trips/${tripId}/activity`)).documents || []; return a.some((d) => /edited .Colosseum EDITED/.test(d.fields.text.stringValue)) && a.some((d) => /added a day/.test(d.fields.text.stringValue)); }), "activity log entries (issued offline) reached the server");

  // fresh second context sees both
  const ctx2 = await b.newContext({ viewport: { width: 390, height: 800 } });
  const p2 = await ctx2.newPage();
  await p2.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
    const u = new URL(r.request().url());
    if (u.hostname === "www.gstatic.com") return r.fulfill({ status: 200, contentType: "application/javascript", headers: { "access-control-allow-origin": "*" }, body: readFileSync(join(FBT, "firebase", u.pathname.split("/").pop())) });
    return r.fulfill({ status: 200, contentType: "text/plain", body: "" });
  });
  await p2.goto(URL0);
  await p2.click("[data-action=signin]");
  await p2.waitForFunction((n) => window.__tripCtx?.S.trip?.days?.length === n + 1, nDays, { timeout: 15000 }).catch(async () => { await p2.click(".trip-card, [data-action=openTrip]").catch(() => {}); await p2.waitForFunction((n) => window.__tripCtx?.S.trip?.days?.length === n + 1, nDays, { timeout: 15000 }); });
  await p2.waitForFunction(() => document.body.textContent.includes("Colosseum EDITED"), null, { timeout: 10000 });
  ok(true, "second signed-in browser sees both changes");

  console.log("both phones offline, both add and change things");
  const lists = (pg, fn) => pg.evaluate(fn);
  await lists(p, async () => { const S = window.__tripCtx.S; await S.store.txTrip(S.tripId, () => ({ checklist: [{ id: "k1", text: "Passport", group: "pack", done: false }, { id: "k2", text: "Charger", group: "pack", done: false }, { id: "k3", text: "Umbrella", group: "pack", done: false }] })); });
  await p2.waitForFunction(() => window.__tripCtx.S.trip.checklist?.length === 3, null, { timeout: 10000 });
  await ctx.setOffline(true); await ctx2.setOffline(true);
  await p.waitForFunction(() => !navigator.onLine); await p2.waitForFunction(() => !navigator.onLine);
  const edit = (who) => { // what budget.js, bookings.js and kit.js do: read the list, change it, write it back
    const S = window.__tripCtx.S, first = who === "A";
    const tx = (fn) => { S.store.txTrip(S.tripId, fn); return new Promise((r) => setTimeout(r, 150)); };
    return (async () => {
      await tx((c) => ({ extras: [...(c.extras || []), { id: "x" + who, label: "Dinner " + who, cost: 100, at: first ? 1 : 2 }] }));
      await tx((c) => ({ bookings: [...(c.bookings || []), { id: "b" + who, kind: "other", title: "Ticket " + who, start: "" }] }));
      await tx((c) => ({ checklist: first ? c.checklist.map((x) => (x.id === "k1" ? { ...x, done: true } : x)) : c.checklist.filter((x) => x.id !== "k3").map((x) => (x.id === "k2" ? { ...x, done: true } : x)) }));
      return { extras: S.trip.extras?.length, done: S.trip.checklist.filter((x) => x.done).map((x) => x.id) };
    })();
  };
  const la = await p.evaluate(edit, "A"), lb = await p2.evaluate(edit, "B");
  ok(la.extras === 1 && la.done.join() === "k1" && lb.extras === 1 && lb.done.join() === "k2", "each phone shows its own offline changes at once");
  await ctx.setOffline(false);
  await until(async () => /Dinner A/.test(JSON.stringify(await tripJson(tripId))));
  await ctx2.setOffline(false);
  await until(async () => /Dinner B/.test(JSON.stringify(await tripJson(tripId))));
  await new Promise((r) => setTimeout(r, 1500));
  const got = await p.evaluate(() => { const t = window.__tripCtx.S.trip; return { extras: (t.extras || []).map((x) => x.id).sort().join(), bookings: (t.bookings || []).map((x) => x.id).sort().join(), checklist: t.checklist.map((x) => x.id + (x.done ? "+" : "")).sort().join() }; });
  ok(got.extras === "xA,xB", "both offline expenses are kept: " + got.extras);
  ok(got.bookings === "bA,bB", "both offline bookings are kept: " + got.bookings);
  ok(got.checklist === "k1+,k2+", "both ticks and the delete are kept: " + got.checklist);

  console.log("undo of a connector change, offline, while another phone adds an expense");
  await p.evaluate(async () => {
    const S = window.__tripCtx.S, st = S.store;
    S.aiUser = true;
    await st.txTrip(S.tripId, (c) => ({ extras: [...(c.extras || []), { id: "uV", label: "Visa", cost: 50, at: 5 }, { id: "uT", label: "Taxi", cost: 20, at: 6 }] }));
    await st.log(S.tripId, { at: Date.now(), by: S.me.email, byName: "Claude", via: "Claude", text: "Claude added a Taxi expense", undo: JSON.stringify([{ op: "removeListed", field: "extras", ids: ["uT"] }]), undone: false });
    window.__tripCtx.openTab("changes");
  });
  await until(async () => /uT/.test(JSON.stringify(await tripJson(tripId))));
  await p.waitForSelector("[data-action=undoEntry]");
  await ctx.setOffline(true);
  await p.waitForFunction(() => !navigator.onLine);
  await p.click("[data-action=undoEntry]");
  await p.waitForFunction(() => !(window.__tripCtx.S.trip.extras || []).some((x) => x.id === "uT"), null, { timeout: 5000 });
  // meanwhile the other phone's expense reaches the server
  const cur = (await tripJson(tripId)).fields.extras.arrayValue.values;
  const wife = { mapValue: { fields: { id: { stringValue: "uW" }, label: { stringValue: "Wife dinner" }, cost: { integerValue: "80" }, at: { integerValue: "7" } } } };
  await fetch(`${FS}/trips/${tripId}?updateMask.fieldPaths=extras`, { method: "PATCH", headers: { Authorization: "Bearer owner", "content-type": "application/json" }, body: JSON.stringify({ fields: { extras: { arrayValue: { values: [...cur, wife] } } } }) });
  await ctx.setOffline(false);
  await until(async () => !/uT/.test(JSON.stringify(await tripJson(tripId))));
  const ids = ((await tripJson(tripId)).fields.extras.arrayValue.values || []).map((v) => v.mapValue.fields.id.stringValue).sort().join();
  ok(ids.includes("uW") && ids.includes("uV") && !ids.includes("uT"), "the undo removed only the Taxi; the other phone's expense survived: " + ids);
  // One tick on the Plan = a handful of redraws at most (the sync bar updates in place, Activity doesn't redraw this screen).
  const renders = await p.evaluate(async () => {
    const c = window.__tripCtx; c.S.tab = "plan"; c.render();
    const a = document.getElementById("app"), d = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
    let n = 0;
    Object.defineProperty(a, "innerHTML", { get() { return d.get.call(this); }, set(v) { n++; d.set.call(this, v); }, configurable: true });
    const it = c.S.items[0];
    await c.S.store.updateItem(c.S.tripId, it.id, { done: !it.done });
    c.log("ticked off"); c.touchTrip();
    await new Promise((r) => setTimeout(r, 2500));
    delete a.innerHTML;
    return n;
  });
  ok(renders <= 3, "a tick plus its log and stamp redraws the screen at most 3 times (got " + renders + ")");
} catch (e) {
  fails++;
  console.log("  FAIL exception:", e.stack || e.message);
}
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.slice(0, 4).join(" | ") : ""));
await b.close();
srv.kill();
console.log(fails ? `\n${fails} failure(s)` : "\nAll offline checks passed");
process.exit(fails ? 1 : 0);
