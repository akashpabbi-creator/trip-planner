// Fixes from the 2026-12-23 whole-app review: half-typed text survives the other person's edits, typed places are saved to Ideas, moves work
// when two stops share an order number, a drag survives a re-render, Undo stays in its own trip, budgets in another currency, and smaller ones.
// Leaflet is served from /tmp/claude-0/fbt like tests/map.mjs. Run: node tests/zz-review-fixes.mjs (named to sort last so CI shards don't shift)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-review-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 8790 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const LEAF = "/tmp/claude-0/fbt/node_modules/leaflet/dist/";
if (!existsSync(LEAF + "leaflet.js")) {
  console.error(`tests/zz-review-fixes.mjs needs Leaflet in ${LEAF}\nInstall it with:  mkdir -p /tmp/claude-0/fbt && cd /tmp/claude-0/fbt && npm i leaflet@1.9.4`);
  srv.kill();
  process.exit(1);
}
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGN48e4RAAV6ArmMu8CWAAAAAElFTkSuQmCC", "base64");
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const b = await chromium.launch();
const errors = [];
const PHONE = { width: 390, height: 844 };

async function newPage(viewport = PHONE, { mobile = viewport.width < 700, query = "?today=2026-12-29&now=09:00", currency = "INR" } = {}) {
  const c = await b.newContext({ viewport, isMobile: mobile, hasTouch: mobile, locale: "en-IN", timezoneId: "Asia/Kolkata" });
  const p = await c.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 200, contentType: "text/plain", body: "" }));
  await p.route("https://unpkg.com/leaflet@1.9.4/dist/**", (r) => {
    const f = LEAF + new URL(r.request().url()).pathname.split("/dist/")[1];
    return existsSync(f) ? r.fulfill({ status: 200, contentType: f.endsWith(".css") ? "text/css" : f.endsWith(".png") ? "image/png" : "application/javascript", body: readFileSync(f) }) : r.fulfill({ status: 404, body: "" });
  });
  await p.route("https://tile.openstreetmap.org/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  await p.route("https://nominatim.openstreetmap.org/**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([{ lat: "41.9009", lon: "12.4833" }]) }));
  await p.goto(`http://127.0.0.1:${PORT}/${query}`);
  await p.fill("#demoName", "Akash");
  await p.click("[data-action=signin]");
  await p.click("[data-action=newTrip]");
  await p.fill("[name=name]", "Italy");
  await p.fill("[name=destination]", "Italy");
  await p.fill("[name=numDays]", "5");
  await p.fill("[name=startDate]", "2026-12-30").catch(() => {});
  await p.click("#modalForm button[value=ok]");
  await p.waitForSelector(".tab-body");
  await p.evaluate(async (currency) => {
    const c = window.__tripCtx, S = c.S;
    await S.store.updateTrip(S.tripId, { budget: 4000, members: [S.me.email, "sanj@example.com"], currency,
      bookings: [{ id: "b1", kind: "flight", title: "IndiGo 6E-123", from: "BOM", to: "FCO", start: "2026-12-30T06:30", end: "2026-12-30T11:00", ref: "QX7K2P", docs: [{ id: "d1", title: "E-ticket" }] }],
      checklist: [{ id: "k1", text: "Umbrella", group: "pack", done: false }, { id: "k2", text: "Umbrella insurance", group: "todo", done: false }] });
    const d = S.trip.days;
    const add = (dayIdx, order, x) => S.store.addItem(S.tripId, { description: "", image: "", siteName: "", location: "Rome", url: "", category: "sight", durationMin: 90, cost: 0, mustDo: false, addedBy: S.me.email, addedByName: "Akash", addedAt: Date.now() - 3600e3, dayId: dayIdx == null ? null : d[dayIdx].id, order, time: "", ...x });
    // both people added at the same moment: every stop has the same order number
    await add(1, 5, { title: "Colosseum", lat: 41.89, lng: 12.492 });
    await add(1, 5, { title: "Pizzarium", category: "food", lat: 41.907, lng: 12.446 });
    await add(1, 5, { title: "Trastevere", lat: 41.889, lng: 12.47 });
    await add(null, 1, { title: "Trevi by night", lat: 41.9009, lng: 12.4833, mustDo: true });
    for (let i = 0; i < 6; i++) await add(null, 2 + i, { title: "Far must-do " + i, location: "", mustDo: true, durationMin: 180 });
    c.render();
  }, currency);
  await p.waitForTimeout(300);
  return p;
}
const S = (p, fn, arg) => p.evaluate(fn, arg);
const day = async (p, i) => { await S(p, () => { const c = window.__tripCtx; c.S.tab = "plan"; c.S.planAll = false; c.render(); }); await p.click(`.dchip[data-i="${i}"]`); await p.waitForTimeout(250); };
const tab = async (p, id) => { await S(p, (id) => { const c = window.__tripCtx; c.S.tab = id; c.S.planAll = false; c.render(); }, id); await p.waitForTimeout(300); };
// What the app sees when the other person edits something.
const partnerEdit = async (p) => { await S(p, () => window.__tripCtx.S.store.updateTrip(window.__tripCtx.S.tripId, { updatedAt: Date.now(), updatedBy: "sanj@example.com" })); await p.waitForTimeout(250); };
const titles = (p) => S(p, () => [...document.querySelectorAll(".stop-row .c-title")].map((e) => e.innerText));
const toast = (p) => S(p, () => document.getElementById("toast").innerText);

const tests = {
  async typing() {
    const p = await newPage();
    await day(p, 1);
    await p.click(".day-addbox input");
    await p.keyboard.type("Galleria Bor");
    await partnerEdit(p);
    await p.keyboard.type("ghese");
    ok((await p.inputValue(".day-addbox input")) === "Galleria Borghese", "a half-typed stop and the keyboard survive the other person's edit");
    await S(p, () => document.activeElement.blur());
    await partnerEdit(p);
    ok((await p.inputValue(".day-addbox input")) === "Galleria Borghese", "it survives when the field has lost focus too");
    await p.press(".day-addbox input", "Enter");
    await p.waitForFunction(() => [...document.querySelectorAll(".stop-row .c-title")].some((e) => e.innerText === "Galleria Borghese"));
    ok((await p.inputValue(".day-addbox input")) === "", "adding the stop clears the field");
    await p.click(".checks summary");
    await partnerEdit(p);
    ok(await S(p, () => document.querySelector(".checks").open), "an opened list stays open when the other person edits");
    await p.context().close();
  },
  async typedIdea() {
    const p = await newPage();
    await tab(p, "ideas");
    await p.click("text=Paste a link or type a place");
    await p.waitForTimeout(300);
    await p.fill("#linkInput", "Galleria Borghese");
    await p.press("#linkInput", "Enter");
    await p.waitForFunction(() => window.__tripCtx.S.items.some((i) => i.title === "Galleria Borghese" && i.lat === 41.9009), null, { timeout: 8000 });
    const it = await S(p, () => window.__tripCtx.S.items.find((i) => i.title === "Galleria Borghese"));
    ok(!it.dayId && !it.fromLink, "a typed place lands in Ideas with a pin");
    await p.click("text=Paste a link or type a place");
    await p.waitForTimeout(300);
    await p.fill("#linkInput", "galleria borghese");
    await p.press("#linkInput", "Enter");
    await p.waitForTimeout(500);
    ok(/already in your Ideas/.test(await toast(p)) && (await S(p, () => window.__tripCtx.S.items.filter((i) => /borghese/i.test(i.title)).length)) === 1, "typing it again doesn't save it twice");
    await p.context().close();
  },
  async sameOrder() {
    const p = await newPage();
    await day(p, 1);
    const a = await titles(p);
    await p.click(".stop-row >> nth=0");
    await p.evaluate(() => { document.querySelector(".ssheet .ss-more").open = true; }); await p.click("[data-action=down]");
    await p.waitForTimeout(300);
    await p.keyboard.press("Escape");
    await p.waitForTimeout(200);
    const c = await titles(p);
    ok(c[0] === a[1] && c[1] === a[0] && c[2] === a[2], "Later works when stops share an order number: " + c);
    await p.click(".stop-undo button");
    await p.waitForTimeout(300);
    ok((await titles(p)).join() === a.join(), "and Undo puts them back");
    await p.context().close();
  },
  async drag() {
    const p = await newPage({ width: 1280, height: 860 });
    await day(p, 1);
    const a = await titles(p);
    const r = await (await p.$(".stop-row >> nth=2")).boundingBox(), top = await (await p.$(".stop-row >> nth=0")).boundingBox();
    await p.mouse.move(r.x + 60, r.y + 20);
    await p.mouse.down();
    await p.waitForSelector("body.stop-dragging");
    await p.mouse.move(r.x + 60, r.y - 20, { steps: 3 });
    // the other person adds a stop to the same day while this one is held
    await S(p, () => { const S = window.__tripCtx.S; return S.store.addItem(S.tripId, { title: "Added by Sanj", category: "sight", dayId: S.trip.days[1].id, order: 1, time: "", durationMin: 60, addedBy: "sanj@example.com", addedAt: Date.now() }); });
    await p.waitForTimeout(250);
    ok(await p.isVisible(".stop.dragging"), "the held stop stays under the pointer when the other person edits");
    await p.mouse.move(r.x + 60, top.y - 5, { steps: 5 });
    await p.mouse.up();
    await p.waitForTimeout(500);
    const c = await titles(p);
    ok(c.length === 4 && c.indexOf(a[2]) === c.indexOf(a[0]) - 1 && c.indexOf(a[0]) < c.indexOf(a[1]), "it lands before the stop it was dropped on, and the new stop is kept: " + c);
    ok(!(await p.$(".stop.dragging")) && (await S(p, () => !window.__tripCtx.S.dragging)), "the drag is over");
    await p.context().close();
  },
  async undoOtherTrip() {
    const p = await newPage();
    await day(p, 1);
    await p.click(".stop-row");
    await p.evaluate(() => { document.querySelector(".ssheet .ss-more").open = true; }); await p.click("[data-action=stopDelete]");
    await p.waitForSelector(".stop-undo button");
    await p.click(".thead [data-action=home]");
    await p.waitForSelector(".trip-card");
    ok(!(await p.isVisible(".stop-undo")), "leaving the trip takes its Undo bar away, so it can't land in another trip");
    await p.context().close();
  },
  async pickDay() {
    const p = await newPage();
    await tab(p, "ideas");
    await S(p, () => window.__tripCtx.S.items.find((i) => /Trevi/.test(i.title)).id).then((id) => p.click(`[data-action=schedule][data-id="${id}"]`));
    const at = () => S(p, () => [...document.querySelectorAll(".pick-days input")].findIndex((x) => x.checked));
    ok((await at()) === 1 && /close by/.test(await p.textContent(".pick-days label:nth-child(2)")), "Add to day starts on the day with stops close by");
    await p.click("#modalForm button[value=ok]");
    await p.waitForSelector(".stop-undo:not([hidden])");
    ok(/Added “Trevi by night” to Day 2/.test(await p.textContent(".stop-undo")), "adding offers Undo");
    await p.click(".stop-undo button");
    await p.waitForFunction(() => !window.__tripCtx.S.items.find((i) => /Trevi/.test(i.title)).dayId);
    await day(p, 1);
    await p.click(".stop-row");
    await p.click(".ss-actions [data-action=schedule]");
    ok(/^Move “/.test(await p.textContent("#modalForm h3")) && (await at()) === 1 && /here now/.test(await p.textContent(".pick-days label:nth-child(2)")), "Move to another day says Move and starts on the stop's own day");
    await p.context().close();
  },
  async euro() {
    const p = await newPage(PHONE, { currency: "EUR" });
    await S(p, () => { const S = window.__tripCtx.S; return S.store.updateTrip(S.tripId, { rates: null, extras: [{ id: "e1", label: "Visa", cost: 9000, date: "before", at: 1 }] }); });
    await tab(p, "trip");
    ok(/₹9,000 spent of €4,000/.test(await p.textContent(".hub")), "without a rate a euro budget is shown in euros, never as ₹4,000");
    await S(p, () => { const S = window.__tripCtx.S; return S.store.updateTrip(S.tripId, { rates: { base: "EUR", at: Date.now(), map: { INR: 0.01 } } }); });
    await tab(p, "budget");
    const t = (await p.textContent(".bd-top")).replace(/\s+/g, " ");
    ok(/of a ₹4,00,000 budget/.test(t) && /₹3,91,000/.test(await p.textContent("[data-bd=left]")) && /set as €4,000/.test(t), "with a rate it is compared in INR: " + t);
    ok((await S(p, () => window.__tripCtx.costs().total)) === 90, "INR expenses are converted before they are added to costs in euros");
    await p.context().close();
  },
  async checksAndWords() {
    const p = await newPage();
    await tab(p, "trip");
    await p.click(".hub-list [data-action=ask]");
    const t = await p.textContent(".ask-screen");
    ok(!/check “Pizzarium” has vegetarian/.test(t), "a restaurant nobody checked is not a warning (only 'no options' is)");
    ok(!/Analyse plan|This adds a/.test(t), "no advice about buttons that are gone");
    const days = new Set([...t.matchAll(/Far must-do \d”\s*Add to Day (\d)/g)].map((m) => m[1]));
    ok(days.size > 1, "must-dos are spread over the days, not all sent to one: " + [...days]);
    await p.click("[data-action=askClose]");
    await p.click(".thead [data-action=search]");
    await p.fill("#srchQ", "umbrella");
    ok(/Packing · 1/.test(await p.textContent(".srch-res")) && /To book and to do · 1/.test(await p.textContent(".srch-res")), "search files packing under Packing");
    await p.click(".srch-r[data-kind=pack]");
    ok((await S(p, () => window.__tripCtx.S.tab)) === "packing" && (await p.$("[data-kid=k1].srch-hit")), "and opens the Packing screen on it");
    await S(p, () => { window.__tripCtx.S.aiUser = true; window.open = (u) => { window.__opened = u; return null; }; });
    await day(p, 0);
    await p.click("[data-action=openAssistant][data-to=claude]");
    ok(/2026-12-30 to 2027-01-03/.test(decodeURIComponent(await S(p, () => window.__opened))), "Open Claude hands over the trip's real dates");
    await p.context().close();
  },
  async bookingUndo() {
    const p = await newPage();
    p.on("dialog", (d) => d.accept());
    await tab(p, "docs");
    await p.click(".bk-card [data-action=bkEdit]");
    await p.click("[data-action=bkDelete]");
    await p.waitForSelector(".stop-undo:not([hidden])");
    ok((await S(p, () => window.__tripCtx.S.trip.bookings.length)) === 0, "the booking is deleted");
    await p.click(".stop-undo button");
    await p.waitForFunction(() => window.__tripCtx.S.trip.bookings.length === 1);
    ok(await S(p, () => window.__tripCtx.S.trip.bookings[0].docs?.[0]?.id === "d1"), "Undo brings it back with its document");
    await p.context().close();
  },
  async today() {
    const p = await newPage(PHONE, { query: "?today=2026-12-30&now=09:00" });
    await tab(p, "plan");
    const t = await p.textContent("#todayCard");
    const flow = await p.textContent(".tl");
    ok(/Booked for today/.test(t) && !/Nothing planned/.test(t) && /QX7K2P/.test(flow), "a day with only a flight says what is booked, not 'Nothing planned', and the reference sits in the day below");
    await tab(p, "itinerary");
    ok(!/Free day/.test(await p.textContent(".itin-day >> nth=0")), "and the itinerary doesn't call it a free day");
    await p.context().close();
  },
};
// Three at a time: every test has its own page.
const names = process.argv[2] ? [process.argv[2]] : Object.keys(tests);
await Promise.all([0, 1, 2].map(async () => {
  for (let n; (n = names.shift()); ) {
    try { await tests[n](); } catch (e) { ok(false, `${n}: exception ${String(e.message).split("\n").slice(0, 3).join(" ")}`); }
  }
}));
ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await b.close();
srv.kill();
console.log(fails ? `\n${fails} failure(s)` : "\nAll review-fix checks passed");
process.exit(fails ? 1 : 0);
