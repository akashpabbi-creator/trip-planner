// Ideas-first test: saved links never land on days unless the new linksToDays preference is on, and a post's advice
// (tips, book-ahead) is kept in notes, the Kit to-dos and the trip notes without doubling up.
// Run: node tests/ideas-first.mjs   (copies the repo to a temp dir in demo mode; other hosts are mocked)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-ideas-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 8890 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const URL0 = `http://127.0.0.1:${PORT}/`;

let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const place = (title, extra = {}) => ({ title, category: "food", location: "Via Roma 1", lat: 41.9, lng: 12.49, durationMin: 60, cost: 1500, bestTime: "evening", notes: "", ...extra });
const tips1 = ["Carry small cash for village stalls", "Buses stop at 9pm", "a".repeat(400), "", "t4", "t5", "t6"];
const openLinkField = async (pg) => { if (!(await pg.isVisible("#linkInput"))) await pg.evaluate(() => { const b = document.createElement("button"); b.dataset.action = "addOpen"; document.body.append(b); b.click(); b.remove(); }); }; // phones: the link field is in the + sheet
const b = await chromium.launch();
const errors = [];
const c = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "light" });
const d = await c.newPage();
d.on("pageerror", (e) => errors.push(e.stack));
await d.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
  const u = r.request().url();
  if (u.includes("microlink")) return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "success", data: { title: "Rome food guide", description: "Book 3 days in advance at Trattoria Verde", publisher: "Instagram" } }) });
  if (u.includes("nominatim")) return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([{ lat: "41.9", lon: "12.49" }]) });
  return r.fulfill({ status: 200, contentType: "text/plain", body: "" });
});

try {
  await d.goto(URL0);
  await d.fill("#demoName", "Akash");
  await d.click("[data-action=signin]");
  await d.click("[data-action=newTrip]");
  await d.fill("[name=name]", "Rome trip");
  await d.fill("[name=destination]", "Rome");
  await d.fill("[name=numDays]", "4");
  await d.fill("[name=startDate]", "2026-11-10").catch(() => {});
  await d.click("#modalForm button[value=ok]");
  await d.waitForSelector(".tab-body");
  // The old default is stored on the trip.
  await d.evaluate(async () => {
    const c = window.__tripCtx;
    await c.S.store.txTrip(c.S.tripId, () => ({ profile: { autoPlace: true } }));
  });
  await d.waitForFunction(() => window.__tripCtx.S.trip.profile?.autoPlace === true);

  console.log("ideas first");
  ok(await d.evaluate(() => window.__tripCtx.profileOf(window.__tripCtx.S.trip).linksToDays === false), "stored autoPlace: true does not turn on placing on days");
  const P1 = [place("Trattoria Verde", { notes: "Book 3 days in advance · Closed Mondays" }), place("Colosseo Cafe", { category: "sight", notes: "Cash only" }), place("Hidden Garden", { category: "nature" }), place("Quiet Pizza")];
  const r1 = await d.evaluate((p) => window.__tripCtx.addPlaces(p, { url: "https://www.instagram.com/p/AAA111/" }), P1);
  const kit1 = await d.evaluate((t) => window.__tripCtx.saveTips({ todos: ["Book Trattoria Verde (3 days ahead)", "Book Colosseo Cafe (2 days ahead)"], tips: t, label: "this post" }), tips1);
  const s1 = await d.evaluate(() => { const S = window.__tripCtx.S; return { items: S.items.filter((i) => i.fromLink).map((i) => ({ t: i.title, dayId: i.dayId, notes: i.notes })), list: S.trip.checklist, notes: S.trip.tripNotes }; });
  ok(r1.length === 4 && s1.items.length === 4 && s1.items.every((i) => i.dayId === null) && r1.every((x) => x.where === null), "all 4 places are in Ideas (dayId null)");
  const tv = s1.items.find((i) => i.t === "Trattoria Verde");
  ok(/^Book 3 days in advance/.test(tv.notes) && /Closed Mondays/.test(tv.notes), "notes are kept: " + tv.notes);
  const todos = (s1.list || []).filter((x) => x.group === "todo");
  ok(kit1.todos === 2 && todos.some((x) => x.text === "Book Trattoria Verde (3 days ahead)") && todos.some((x) => x.text === "Book Colosseo Cafe (2 days ahead)"), "Kit to-dos: " + todos.map((x) => x.text).join(" | "));
  ok(!todos.some((x) => /Quiet Pizza|Hidden Garden/.test(x.text)), "places with nothing to book make no to-do");
  ok(s1.notes.length === 1 && /^Tips from /.test(s1.notes[0].text) && /Carry small cash/.test(s1.notes[0].text), "one general tips note: " + s1.notes[0]?.text.slice(0, 90));

  console.log("no double-up");
  const r2 = await d.evaluate((p) => window.__tripCtx.addPlaces(p, { url: "https://www.instagram.com/p/BBB222/" }), [place("Trattoria Verde", { notes: "Reserve by WhatsApp" })]);
  const dupe = await d.evaluate(() => { const S = window.__tripCtx.S; return { n: S.items.filter((i) => i.fromLink).length, tv: S.items.filter((i) => i.title === "Trattoria Verde").map((i) => i.notes) }; });
  ok(r2[0].merged && dupe.n === 4 && dupe.tv.length === 1, "the same restaurant in a second post is not added again");
  ok(/Reserve by WhatsApp/.test(dupe.tv[0]) && /Book 3 days in advance/.test(dupe.tv[0]), "its new details are merged into the saved card: " + dupe.tv[0]);
  await d.evaluate(() => window.__tripCtx.saveTips({ todos: ["Book Trattoria Verde (3 days ahead)"], tips: ["Carry small cash for village stalls"], label: "x" }));
  await d.evaluate(() => window.__tripCtx.saveTips({ tips: ["Carry small cash for village stalls"], label: "x" }));
  const s3 = await d.evaluate(() => { const t = window.__tripCtx.S.trip; return { todos: t.checklist.filter((x) => /Trattoria/.test(x.text)).length, notes: t.tripNotes.length, placed: window.__tripCtx.S.items.filter((i) => i.fromLink && i.dayId).length }; });
  ok(s3.todos === 1, "saveTips again: no duplicate to-do");
  ok(s3.notes === 2, "saveTips: a different tips list adds a note, the same note text twice adds only one");
  ok(s3.placed === 0, "nothing from links is on a day");

  console.log("rule-read link saved to Ideas");
  await d.evaluate(() => { window.__tripCtx.S.tab = "plan"; window.__tripCtx.render(); });
  await openLinkField(d);
  await d.fill("#linkInput", "https://www.instagram.com/p/DDD444/");
  await d.press("#linkInput", "Enter");
  await d.waitForFunction(() => window.__tripCtx.S.items.some((i) => i.url === "https://www.instagram.com/p/DDD444/"), null, { timeout: 15000 });
  await d.waitForFunction(() => !window.__tripCtx.S.busy);
  ok(await d.evaluate(() => window.__tripCtx.S.items.find((i) => i.url === "https://www.instagram.com/p/DDD444/").dayId === null), "a pasted link is saved to Ideas, not a day");

  console.log("linksToDays on");
  await d.evaluate(async () => { const c = window.__tripCtx; await c.S.store.txTrip(c.S.tripId, () => ({ profile: { linksToDays: true } })); });
  await d.waitForFunction(() => window.__tripCtx.profileOf(window.__tripCtx.S.trip).linksToDays === true);
  await d.evaluate((p) => window.__tripCtx.addPlaces(p, { url: "https://www.instagram.com/p/CCC333/" }), [place("Opt In Museum", { category: "sight" })]);
  ok(await d.evaluate(() => !!window.__tripCtx.S.items.find((i) => i.title === "Opt In Museum").dayId), "with linksToDays on, the place goes onto a day");
  const pref = await d.evaluate(() => window.__tripCtx.addPlaces([{ title: "Explicit off", category: "sight", lat: 41.9, lng: 12.49 }], { autoPlace: false }).then((r) => r[0].where));
  ok(pref === null, "explicit autoPlace: false still wins");

  ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors[0] : ""));
} catch (e) {
  fails++;
  console.log("  FAIL exception", e.stack);
} finally {
  await b.close();
  srv.kill();
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
