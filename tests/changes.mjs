// Changes arriving through the connector (changes.js applyChanges + the Undo bar) in demo mode; the Ask screen has no change box.
// Run: node tests/changes.mjs   (copies the repo to a temp dir in demo mode and serves it itself)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-changes-"));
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

  console.log("the Ask screen");
  ok(!(await p.$("#changeInput")), "the Plan tab has no change box");
  await p.evaluate(() => window.__tripCtx.openAsk());
  await p.waitForSelector(".ask-screen");
  ok(!(await p.$("#changeInput, [data-action=chgClaude], [data-action=chgGemini]")), "the Ask screen (Things to check) has no change line and no Ask buttons");
  await p.click("[data-action=askClose]");

  console.log("changes arriving (connector)");
  const apply = (ops, request, source = "Claude") => p.evaluate(({ ops, request, source }) => import("./changes.js").then((m) => m.applyChanges({ source, request, summary: "Moved the Pantheon to Day 2 and gave Day 1 a late start.", ops })), { ops, request, source });
  await apply([
    { type: "move", itemId: ids.b, toDay: 2, why: "Day 1 is packed." },
    { type: "day", day: 1, notes: "Slow start." },
    { type: "move", itemId: "ghost", toDay: 1 },
    { type: "teleport", itemId: ids.a },
    { type: "add", place: { name: "Gelato", category: "food", location: "Rome", veg: "no" }, toDay: 2 },
  ], "make Day 1 slower");
  await p.waitForSelector("#undoBar");
  ok(!(await p.$(".smart-banner[data-action=chgOpen]")) && !(await p.evaluate(() => window.__tripCtx.S.trip.changes)), "nothing waits for review: the changes are already applied");
  const after = await p.evaluate((id) => ({ day: window.__tripCtx.S.trip.days.findIndex((d) => d.id === window.__tripCtx.S.items.find((i) => i.id === id).dayId) + 1, notes: window.__tripCtx.S.trip.days[0].notes, gelato: window.__tripCtx.S.items.find((i) => i.title === "Gelato") }), ids.b);
  ok(after.day === 2 && after.notes === "Slow start." && after.gelato, "the valid changes are applied straight away (move, day note, new place)");
  const bar = (await p.textContent("#undoBar")).replace(/\s+/g, " ");
  ok(/Claude changed 3 things for “make Day 1 slower”/.test(bar), "the bar names Claude and the count: " + bar);
  ok(/no vegetarian options confirmed/.test(bar) && /Skipped “Move “a stop that's no longer here”/.test(bar), "warnings: the no-veg place and the changes that could not be applied are listed, nothing blocked");
  ok(await p.isVisible("#undoBar [data-action=aiUndo]"), "an Undo button");
  ok(await p.evaluate(() => window.__tripCtx.S.activity.some((a) => /Claude changed the plan \(3 changes\)/.test(a.text))), "an activity entry says what changed");
  console.log("Undo");
  await p.click("[data-action=aiUndo]");
  await p.waitForFunction(() => !window.__tripCtx.S.trip.undo, null, { timeout: 10000 });
  await p.waitForTimeout(500);
  const back = await p.evaluate((id) => ({ day: window.__tripCtx.S.trip.days.findIndex((d) => d.id === window.__tripCtx.S.items.find((i) => i.id === id).dayId) + 1, notes: window.__tripCtx.S.trip.days[0].notes || "", gelato: window.__tripCtx.S.items.some((i) => i.title === "Gelato"), undid: window.__tripCtx.S.activity.some((a) => /undid Claude's changes/.test(a.text)) }), ids.b);
  ok(back.day === 1 && back.notes === "" && !back.gelato, "Undo puts the move, the day note and the new place back");
  ok(back.undid && !(await p.$("#undoBar")), "Undo is in Activity and the bar is gone");
  console.log("Keep");
  await apply([{ type: "move", itemId: ids.b, toDay: 2 }, { type: "day", day: 1, notes: "Slow start." }], "make Day 1 slower");
  await p.waitForSelector("#undoBar");
  await p.click("[data-action=aiKeep]");
  await p.waitForFunction(() => !window.__tripCtx.S.trip.undo, null, { timeout: 5000 });
  ok(await p.evaluate((id) => window.__tripCtx.S.items.find((i) => i.id === id).dayId === window.__tripCtx.S.trip.days[1].id, ids.b), "Keep dismisses the bar and the changes stay");

  console.log("nothing usable");
  let msg = "";
  try { await apply([], "do nothing"); } catch (e) { msg = e.message; }
  ok(/no changes/i.test(msg) && !(await p.evaluate(() => window.__tripCtx.S.trip.changes)), "an answer with no changes says so and stores nothing: " + msg.split("\n")[0]);

  console.log("check and day-title ops, then Undo");
  await apply([{ type: "day", day: 3, title: "Rest day", why: "You asked." }, { type: "check", text: "Book dinner", group: "todo" }], "add a rest day on day 3");
  await p.waitForFunction(() => window.__tripCtx.S.trip.undo?.source === "Claude", null, { timeout: 5000 });
  ok(/Claude changed 2 things for “add a rest day on day 3”/.test((await p.textContent("#undoBar")).replace(/\s+/g, " ")), "applied: 'Claude changed 2 things'");
  ok(await p.evaluate(() => window.__tripCtx.S.trip.checklist?.length === 1 && window.__tripCtx.S.trip.days[2].title === "Rest day"), "a check op creates trip.checklist and the day is renamed");
  await p.click("[data-action=aiUndo]");
  await p.waitForFunction(() => !window.__tripCtx.S.trip.checklist?.length && !window.__tripCtx.S.trip.days[2].title, null, { timeout: 5000 });
  ok(true, "Undo removes the to-do and the day name");
} catch (e) {
  fails++;
  console.log("  FAIL exception:", e.stack || e.message);
}
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await b.close();
srv.kill();
console.log(fails ? `\n${fails} failure(s)` : "\nAll changes checks passed");
process.exit(fails ? 1 : 0);
