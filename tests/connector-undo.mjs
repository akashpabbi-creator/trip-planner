// Undo of connector changes from the Recent changes screen (connector-undo.js), in demo mode.
// Run: node tests/connector-undo.mjs   (copies the repo to a temp dir in demo mode and serves it itself)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-connundo-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 8900 + Math.floor(Math.random() * 90);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));

let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const b = await chromium.launch();
const errors = [];

try {
  const ctxB = await b.newContext({ viewport: { width: 1100, height: 900 } });
  const p = await ctxB.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
    const u = new URL(r.request().url());
    if (u.hostname === "nominatim.openstreetmap.org") return r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify([{ lat: "41.9", lon: "12.5" }]) });
    return r.fulfill({ status: 404, body: "" });
  });
  await p.goto(`http://127.0.0.1:${PORT}/`);
  await p.fill("#demoName", "Akash");
  await p.click("[data-action=signin]");
  await p.click("[data-action=newTrip]");
  await p.fill("[name=name]", "Rome");
  await p.fill("[name=destination]", "Rome");
  await p.fill("[name=numDays]", "3");
  await p.fill("[name=startDate]", "2026-11-10");
  await p.click("#modalForm button[value=ok]");
  await p.waitForSelector(".tab-body");
  const ids = await p.evaluate(async () => {
    const c = window.__tripCtx, S = c.S, d = S.trip.days, ids = {};
    const mk = async (k, data) => (ids[k] = await S.store.addItem(S.tripId, { description: "", image: "", siteName: "", url: "", time: "", cost: 0, mustDo: false, notes: "", durationMin: 60, addedBy: S.me.email, addedByName: S.me.name, addedAt: Date.now(), ...c.stampMe(), ...data }));
    await mk("a", { title: "Colosseum", category: "sight", location: "Rome", lat: 41.89, lng: 12.49, dayId: d[0].id, order: 1 });
    await mk("b", { title: "Pantheon", category: "sight", location: "Rome", lat: 41.9, lng: 12.47, dayId: d[0].id, order: 2 });
    return ids;
  });

    console.log("connector entries in Recent changes");
  // Entries exactly as the Worker writes them (mcp/src/undo.js record()).
  await p.evaluate(async (ids) => {
    const c = window.__tripCtx, S = c.S, st = S.store, t = S.trip;
    S.aiUser = true;
    const log = (text, ops, extra = {}) => st.log(S.tripId, { at: Date.now(), by: S.me.email, byName: "Claude", via: "Claude", text, undo: JSON.stringify(ops), undone: false, ...extra });
    const a = S.items.find((i) => i.id === ids.a);
    // 1) a move: patchItem
    await st.updateItem(S.tripId, ids.a, { time: "11:00" });
    await log("Claude set the time of Colosseum to 11:00", [{ op: "patchItem", id: ids.a, before: { time: a.time }, after: { time: "11:00" } }]);
    // 2) a kit to-do added: removeListed
    await st.updateTrip(S.tripId, { checklist: [{ id: "todo1", text: "Book Vatican", done: false }] });
    await log("Claude added a Kit to-do", [{ op: "removeListed", field: "checklist", ids: ["todo1"] }]);
    // 3) a stop deleted: restoreItem
    const b = S.items.find((i) => i.id === ids.b), { id, ...data } = b;
    await st.deleteItem(S.tripId, ids.b);
    await log("Claude removed Pantheon", [{ op: "restoreItem", id: ids.b, data }]);
    // 4) a stale entry: the stop was changed again afterwards
    await st.updateItem(S.tripId, ids.a, { notes: "Go early" });
    await log("Claude noted Colosseum", [{ op: "patchItem", id: ids.a, before: { notes: "" }, after: { notes: "Skip it" } }]);
    // 5) an unsupported one, and a plain entry
    await log("Claude made a trip", [{ op: "deleteTrip", id: "x" }]);
    await st.log(S.tripId, { at: Date.now(), by: S.me.email, byName: S.me.name, text: "added a stop" });
    c.render();
  }, ids);
  await p.evaluate(() => window.__tripCtx.openTab("changes"));
  await p.waitForSelector(".feed");
  const rows = () => p.$$eval(".feed li:not(.feed-day)", (l) => l.map((x) => ({ t: x.textContent.replace(/\s+/g, " ").trim(), btn: !!x.querySelector("[data-action=undoEntry]") })));
  let r = await rows();
  ok(r.some((x) => /Claude\s*set the time/.test(x.t) || /Claude set the time/.test(x.t)), "a connector entry shows Claude's name, not You: " + r.map((x) => x.t.slice(0, 30)).join(" | "));
  ok(r.find((x) => /set the time/.test(x.t))?.btn && r.find((x) => /Kit to-do/.test(x.t))?.btn && r.find((x) => /removed Pantheon/.test(x.t))?.btn, "entries with an undo record have an Undo button");
  ok(!r.find((x) => /made a trip/.test(x.t))?.btn && !r.find((x) => /added a stop/.test(x.t))?.btn, "no button on a plain entry or on create_trip");
  const q = (n) => p.evaluate((n) => [...document.querySelectorAll(".feed li")].find((l) => l.textContent.includes(n)).querySelector("[data-action=undoEntry]").click(), n);
  const st = () => p.evaluate((ids) => { const S = window.__tripCtx.S; return { time: S.items.find((i) => i.id === ids.a)?.time || "", todo: (S.trip.checklist || []).length, pantheon: !!S.items.find((i) => i.id === ids.b), undone: S.activity.filter((a) => a.undone).length }; }, ids);

  console.log("undo");
  await q("removed Pantheon");
  await p.waitForFunction((id) => window.__tripCtx.S.items.some((i) => i.id === id), ids.b);
  await q("Kit to-do");
  await p.waitForFunction(() => !(window.__tripCtx.S.trip.checklist || []).length);
  await q("set the time");
  await p.waitForFunction((id) => !window.__tripCtx.S.items.find((i) => i.id === id).time, ids.a);
  let s = await st();
  ok(s.pantheon && s.todo === 0 && s.time === "" , "the stop is back, the to-do is gone, the time is restored");
  await p.waitForFunction(() => document.querySelectorAll(".feed .tag.undone").length === 3);
  r = await rows();
  ok(r.filter((x) => /Undone/.test(x.t)).length === 3 && !r.find((x) => /Undone/.test(x.t) && x.btn), "undone entries show an Undone badge and no button");
  ok(r.some((x) => /undid: Claude removed Pantheon/.test(x.t)), "an 'undid' line is added to the feed");

  console.log("guarded");
  await q("noted Colosseum");
  await p.waitForFunction(() => /nothing was undone/.test(document.getElementById("toast")?.textContent || ""));
  ok((await p.evaluate((id) => window.__tripCtx.S.items.find((i) => i.id === id).notes, ids.a)) === "Go early", "a change edited since is left alone, with a message");
  ok(!(await p.evaluate(() => window.__tripCtx.S.activity.find((a) => /noted Colosseum/.test(a.text)).undone)), "and the entry is not marked undone");

  console.log("all or nothing");
  await p.evaluate(async (ids) => {
    const c = window.__tripCtx, S = c.S, st = S.store;
    // import_plan style entry: add a stop (restored by deleteItem), then a guarded edit that was changed afterwards
    const x = await st.addItem(S.tripId, { title: "Forum", category: "sight", location: "Rome", dayId: null, order: 9, addedBy: S.me.email, addedAt: Date.now() });
    window.__x = x;
    await st.updateItem(S.tripId, ids.a, { time: "15:00" });
    await st.log(S.tripId, { at: Date.now(), by: S.me.email, byName: "AI connector", via: "AI connector", text: "AI connector planned two things", undo: JSON.stringify([{ op: "patchItem", id: ids.a, before: { time: "" }, after: { time: "10:00" } }, { op: "deleteItem", id: x }]), undone: false });
  }, ids);
  await p.waitForFunction(() => document.querySelector(".feed")?.textContent.includes("AI connector planned"));
  ok(/AI connector\s*AI connector planned/.test((await p.textContent(".feed")).replace(/\s+/g, " ")) || /AI connector/.test(await p.textContent(".feed")), "the fallback client name shows too");
  await q("planned two things");
  await p.waitForFunction(() => /nothing was undone/.test(document.getElementById("toast")?.textContent || ""));
  ok(await p.evaluate(() => window.__tripCtx.S.items.some((i) => i.id === window.__x)), "the delete step runs first, the guard fails after it: the added stop is still there (nothing half done)");

  console.log("several steps on one stop, offline");
  await p.evaluate(async (ids) => {
    const S = window.__tripCtx.S, st = S.store;
    const it = S.items.find((i) => i.id === ids.a), { id, ...data } = it;
    await st.updateItem(S.tripId, ids.a, { time: "16:00" });
    await st.updateItem(S.tripId, ids.a, { notes: "Bring water" });
    await st.log(S.tripId, { at: Date.now(), by: S.me.email, byName: "Claude", via: "Claude", text: "Claude edited and removed Colosseum", undo: JSON.stringify([
      { op: "restoreItem", id: ids.a, data: { ...data, time: "15:00", notes: "Go early" } },
      { op: "patchItem", id: ids.a, before: { time: "15:00" }, after: { time: "16:00" } },
      { op: "patchItem", id: ids.a, before: { notes: "Go early" }, after: { notes: "Bring water" } }]), undone: false });
  }, ids);
  await ctxB.setOffline(true);
  await p.waitForFunction(() => document.querySelector(".feed")?.textContent.includes("edited and removed"));
  await q("edited and removed");
  await p.waitForFunction((id) => { const i = window.__tripCtx.S.items.find((x) => x.id === id); return i && i.time === "15:00" && i.notes === "Go early"; }, ids.a);
  ok(true, "all three steps landed together");
  await ctxB.setOffline(false);

  console.log("forged entries (any member can write to the feed)");
  const forged = await p.evaluate(async () => {
    const c = window.__tripCtx, S = c.S, st = S.store, out = {};
    S.aiUser = true;
    const calls = []; const real = st.deleteJoin; st.deleteJoin = (code) => { calls.push(code); return real ? real.call(st, code) : Promise.resolve(); };
    await st.updateTrip(S.tripId, { join: { code: "MINE1234", at: 1 } });
    const members0 = JSON.stringify(S.trip.members), owner0 = S.trip.owner;
    const entry = async (text, ops) => { await st.log(S.tripId, { at: Date.now(), by: "mallory@example.com", byName: "Claude", via: "Claude", text, undo: JSON.stringify(ops), undone: false }); await new Promise((r) => setTimeout(r, 150)); const a = window.__tripCtx.S.activity.find((x) => x.text === text); const { undoEntry } = await import("./connector-undo.js"); await undoEntry(a.id); return window.__tripCtx.S.activity.find((x) => x.text === text); };
    const a1 = await entry("forged members", [{ op: "restoreFields", before: { members: ["mallory@example.com"], owner: "mallory@example.com" }, after: { members: JSON.parse(members0), owner: owner0 } }]);
    out.membersSame = JSON.stringify(window.__tripCtx.S.trip.members) === members0 && window.__tripCtx.S.trip.owner === owner0 && !a1.undone;
    const a2 = await entry("forged unknown key", [{ op: "restoreFields", before: { updatedBy: "x", whatever: 1 }, after: {} }]);
    out.unknown = !a2.undone && window.__tripCtx.S.trip.whatever === undefined;
    const a3 = await entry("forged list", [{ op: "patchListed", field: "members", id: "x", before: {}, after: {} }]);
    out.list = !a3.undone;
    const a4 = await entry("forged invite", [{ op: "deleteJoin", code: "OTHERCODE" }]);
    out.otherJoin = !calls.includes("OTHERCODE") && window.__tripCtx.S.trip.join?.code === "MINE1234";
    const a5 = await entry("real invite", [{ op: "deleteJoin", code: "MINE1234" }]);
    out.ownJoin = calls.includes("MINE1234") && !window.__tripCtx.S.trip.join && a5.undone === true;
    return out;
  });
  ok(forged.membersSame && forged.unknown && forged.list, "restoreFields on members/owner/unknown keys and patchListed on other fields are refused, nothing changes");
  ok(forged.otherJoin, "deleteJoin of another code does nothing");
  ok(forged.ownJoin, "the trip's own invite link can still be undone");

  console.log("friends");
  await p.evaluate(() => { window.__tripCtx.S.aiUser = false; window.__tripCtx.render(); });
  r = await rows();
  ok(!r.some((x) => x.btn) && !r.some((x) => /Claude/.test(x.t)), "without the connector account: no Undo buttons and no Claude in the feed");
  ok(errors.length === 0, "no page errors " + errors.join("; "));
} finally {
  await b.close();
  srv.kill();
}
console.log(fails ? `\n${fails} FAILED` : "\nAll passed");
process.exit(fails ? 1 : 0);
