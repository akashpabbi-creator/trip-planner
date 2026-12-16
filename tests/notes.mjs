// Trip notes (notes.js) in demo mode: Notes composer, + sheet, drafts, edit/done/delete, parallel writes.
// Run: node tests/notes.mjs   (copies the repo to a temp dir in demo mode and serves it itself; SHOTS=dir saves screenshots)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync, mkdirSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-notes-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 8800 + Math.floor(Math.random() * 90);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const SHOTS = process.env.SHOTS || "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const openAdd = async (p) => { if (await p.isVisible(".add-plus") && !(await p.$(".add-wrap.open"))) await p.click("[data-action=addOpen]"); };
const kit = async (p) => { await p.evaluate(() => window.__tripCtx.openTab("notes")); await p.waitForSelector("#kit-notes"); };
const openNotes = (p) => p.evaluate(() => (window.__tripCtx.S.trip.tripNotes || []).filter((n) => !n.done));
const b = await chromium.launch();
const errors = [];

try {
  const ctxB = await b.newContext({ viewport: { width: 390, height: 800 }, colorScheme: "light" });
  const p = await ctxB.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => d.accept());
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

  console.log("empty state and order");
  await kit(p);
  ok(/No notes yet\. Jot down ideas, wishes or reminders here; both of you see them live\./.test(await p.textContent("#kit-notes")), "empty state copy");
  ok(/Trip notes/.test(await p.textContent("#kit-notes h3")), "section title");
  ok((await p.$eval(".kit", (k) => k.firstElementChild.id)) === "kit-notes", "notes come first on the Notes screen");
  ok(!(await p.$(".nt-plan")) && !(await p.$("[data-action=notePlanClaude]")), "no Plan buttons (notes are not sent to an AI from the app)");

  console.log("add from the Notes composer");
  await p.fill("#ntNew", "Day 2 should be slow\nbook the <b>train</b>");
  await p.click("[data-action=noteAdd]");
  await p.waitForSelector(".nt-row");
  ok((await p.inputValue("#ntNew")) === "", "composer clears");
  ok((await p.$eval(".nt-text", (e) => e.textContent)) === "Day 2 should be slow\nbook the <b>train</b>" && !(await p.$(".nt-text b")), "text kept with line break, HTML escaped");
  ok(/Akash · /.test(await p.textContent(".nt-meta")), "byline");
  await p.fill("#ntNew", "Try Trattoria Rosa");
  await p.press("#ntNew", "Control+Enter");
  await p.waitForFunction(() => document.querySelectorAll(".nt-row").length === 2);
  ok((await p.$$eval(".nt-text", (e) => e.map((x) => x.textContent)))[0] === "Try Trattoria Rosa", "Ctrl+Enter adds; newest first");

  console.log("no Note tile in the + sheet");
  await openAdd(p);
  ok(!(await p.$("[data-action=noteQuick]")), "the add sheet has no note tile (notes are added on the Notes screen)");
  await p.evaluate(() => { window.__tripCtx.S.addOpen = false; window.__tripCtx.render(); });
  await p.fill("#ntNew", "Pack a rain jacket");
  await p.click("[data-action=noteAdd]");
  await p.waitForFunction(() => document.querySelectorAll(".nt-row").length === 3);

  console.log("draft survives a re-render");
  await p.fill("#ntNew", "half typed");
  await p.evaluate(() => window.__tripCtx.render());
  ok((await p.inputValue("#ntNew")) === "half typed", "draft kept");
  await p.evaluate(() => window.__tripCtx.S.store.updateTrip(window.__tripCtx.S.tripId, { name: "Rome 2" }));
  await p.waitForTimeout(300);
  ok((await p.inputValue("#ntNew")) === "half typed", "draft kept after a live update");

  console.log("stored notes");
  const sn = await openNotes(p);
  ok(sn.length === 3 && sn[2].text === "Pack a rain jacket" && sn[0].text.startsWith("Day 2") && sn.every((n) => n.by && n.id), "open notes stored, newest last");
  ok(!(await p.evaluate(() => "snapshot" in (window.__tripCtx.S.trip || {}))), "no snapshot of notes is kept on the trip");

  console.log("edit, done, delete");
  const rain = ".nt-row:has-text('rain jacket')";
  await p.click(`${rain} [data-action=noteEdit]`);
  await p.fill("#modalForm textarea[name=text]", "Pack a rain jacket and an umbrella");
  await p.click("#modalForm button[value=ok]");
  await p.waitForSelector(".nt-row:has-text('umbrella')");
  ok(/edited/.test(await p.textContent(".nt-row:has-text('umbrella') .nt-meta")), "edited marker");
  await p.click(".nt-row:has-text('umbrella') input[type=checkbox]");
  await p.waitForSelector("details.nt-done");
  ok(/Done \(1\)/.test(await p.textContent("details.nt-done summary")) && !(await p.isVisible(".nt-row:has-text('umbrella')")), "done note collapses under Done (1)");
  ok((await openNotes(p)).length === 2 && !JSON.stringify(await openNotes(p)).includes("umbrella"), "done note is no longer open");
  await p.click("details.nt-done summary");
  await p.waitForTimeout(200);
  await p.evaluate(() => window.__tripCtx.render());
  ok(await p.isVisible(".nt-row.done"), "Done list stays open after a re-render");
  await p.click(".nt-row.done input[type=checkbox]");
  await p.waitForFunction(() => !document.querySelector("details.nt-done"));
  await p.click(`${rain} [data-action=noteDel]`);
  await p.waitForFunction(() => document.querySelectorAll(".nt-row").length === 2);
  ok(true, "delete removes the note");
  ok((await p.evaluate(() => window.__tripCtx.S.trip.tripNotes.length)) === 2, "stored list has 2 notes");

  console.log("two writers keep both");
  await p.evaluate(async () => { const c = window.__tripCtx; await Promise.all([1, 2, 3].map((i) => c.S.store.txTrip(c.S.tripId, (cur) => ({ tripNotes: [...(cur.tripNotes || []), { id: "x" + i, text: "n" + i, by: "a@b", byName: "Sanj Rao", at: Date.now(), done: false }] })))); });
  await p.waitForFunction(() => document.querySelectorAll(".nt-row").length === 5);
  ok(true, "five notes after parallel writes");
  ok((await openNotes(p)).filter((n) => n.byName === "Sanj Rao").length === 3, "byName is kept on parallel notes");
  await p.evaluate(async () => { const c = window.__tripCtx; await c.S.store.txTrip(c.S.tripId, (cur) => ({ tripNotes: cur.tripNotes.filter((n) => !n.id.startsWith("x")) })); });
  await p.waitForFunction(() => document.querySelectorAll(".nt-row").length === 2);

  await ctxB.close();

  console.log("dark mode");
  for (const scheme of ["dark", "light"]) {
    const dk = await b.newContext({ viewport: { width: 390, height: 800 }, colorScheme: scheme });
    const d = await dk.newPage();
    d.on("pageerror", (e) => errors.push(e.message));
    await d.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: "" }));
    await d.goto(`http://127.0.0.1:${PORT}/`);
    await d.fill("#demoName", "Akash");
    await d.click("[data-action=signin]");
    await d.click("[data-action=newTrip]");
    await d.fill("[name=name]", "Rome");
    await d.fill("[name=destination]", "Rome");
    await d.fill("[name=numDays]", "3");
    await d.click("#modalForm button[value=ok]");
    await d.waitForSelector(".tab-body");
    await d.evaluate(async () => { const c = window.__tripCtx; const now = Date.now(); await c.S.store.txTrip(c.S.tripId, () => ({ tripNotes: [
      { id: "a", text: "Day 2 should be slow: no alarms, a long lunch somewhere quiet.", by: "akash@demo", byName: "Akash", at: now - 2 * 3600e3, done: false },
      { id: "b", text: "Sanj's friend said to try Trattoria Rosa near the Pantheon", by: "sanj@demo", byName: "Sanj", at: now - 26 * 3600e3, done: false },
      { id: "c", text: "Book the Vatican tickets", by: "akash@demo", byName: "Akash", at: now - 50 * 3600e3, done: true },
    ] })); });
    await kit(d);
    await d.waitForSelector(".nt-row");
    ok(!(await d.$(".nt-plan")) && !(await d.$("[data-action=notePlanClaude]")) && (await d.$$(".nt-row")).length >= 2, `${scheme}: notes show, no Plan buttons`);
    await d.evaluate(() => { document.querySelector("#kit-notes").scrollIntoView(); window.scrollBy(0, -70); });
    await d.waitForTimeout(300);
    if (SHOTS) await d.screenshot({ path: join(SHOTS, `kit-notes-${scheme}.png`) });
    await dk.close();
  }
} catch (e) {
  fails++;
  console.log("  FAIL exception:", e.stack || e.message);
}
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await b.close();
srv.kill();
console.log(fails ? `\n${fails} failure(s)` : "\nAll notes checks passed");
process.exit(fails ? 1 : 0);
