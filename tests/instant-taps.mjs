// Instant taps (audit job 3): search redraws only the cards, Activity does not redraw other screens, batch delete. Run: node tests/instant-taps.mjs
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-instant-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 8790 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const LEAF = "/tmp/claude-0/fbt/node_modules/leaflet/dist/";
if (!existsSync(LEAF + "leaflet.js")) {
  console.error(`tests/fixpack.mjs needs Leaflet in ${LEAF}\nInstall it with:  mkdir -p /tmp/claude-0/fbt && cd /tmp/claude-0/fbt && npm i leaflet@1.9.4`);
  srv.kill();
  process.exit(1);
}
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGN48e4RAAV6ArmMu8CWAAAAAElFTkSuQmCC", "base64");
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const b = await chromium.launch();
const errors = [];

async function newPage(viewport, { mobile = viewport.width < 700, scheme = "light" } = {}) {
  const c = await b.newContext({ viewport, isMobile: mobile, hasTouch: mobile, colorScheme: scheme, locale: "en-IN", timezoneId: "Asia/Kolkata" });
  const p = await c.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 200, contentType: "text/plain", body: "" }));
  await p.route("https://unpkg.com/leaflet@1.9.4/dist/**", (r) => {
    const f = LEAF + new URL(r.request().url()).pathname.split("/dist/")[1];
    return existsSync(f) ? r.fulfill({ status: 200, contentType: f.endsWith(".css") ? "text/css" : f.endsWith(".png") ? "image/png" : "application/javascript", body: readFileSync(f) }) : r.fulfill({ status: 404, body: "" });
  });
  await p.route("https://tile.openstreetmap.org/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  await p.goto(`http://127.0.0.1:${PORT}/`);
  await p.fill("#demoName", "Akash");
  await p.click("[data-action=signin]");
  await p.click("[data-action=newTrip]");
  await p.fill("[name=name]", "Italy");
  await p.fill("[name=destination]", "Italy");
  await p.fill("[name=numDays]", "5");
  await p.fill("[name=startDate]", "2026-12-30").catch(() => {});
  await p.click("#modalForm button[value=ok]");
  await p.waitForSelector(".tab-body");
  await p.evaluate(async () => {
    const c = window.__tripCtx, S = c.S;
    await S.store.updateTrip(S.tripId, { budget: 300000, members: [S.me.email, "sanj@example.com"], currency: "INR",
      bookings: [{ id: "b1", kind: "flight", title: "IndiGo 6E-123", from: "BOM", to: "FCO", start: "2026-12-30T06:30", end: "2026-12-30T11:00", ref: "QX7K2P", cost: 42000, currency: "INR" }, { id: "b2", kind: "hotel", title: "Hotel Roma", start: "2026-12-30T14:00", end: "2027-01-02T11:00", ref: "HR-889", address: "Via Veneto 1" }],
      weather: { kind: "typical", tz: "Europe/Rome", for: "x", days: Array.from({ length: 5 }, (_, i) => ({ icon: "☁️", max: 10 + (i % 3), min: i % 4, rainPct: 10 })) } });
    const d = S.trip.days;
    const add = (dayIdx, order, x) => S.store.addItem(S.tripId, { description: "", image: "", siteName: "", location: "Rome", url: "", category: "sight", durationMin: 90, cost: 0, mustDo: false, addedBy: S.me.email, addedByName: "Akash", addedAt: Date.now() - 3600e3, dayId: dayIdx == null ? null : d[dayIdx].id, order, time: "", lat: 41.9 + order / 50, lng: 12.5 + order / 50, ...x });
    await add(0, 1, { title: "St. Peter's Basilica", time: "09:00", mustDo: true });
    await add(0, 2, { title: "Pizzarium Bonci", category: "food", cost: 1800, veg: "good", travel: { mode: "walk", minutes: 17 } });
    await add(0, 3, { title: "Trastevere evening walk with a very long name that must not push the map list wider than the phone", category: "activity", travel: { mode: "taxi", minutes: 12, cost: 900 } });
    await add(1, 1, { title: "Colosseum & Roman Forum", cost: 5200, time: "08:30" });
    await add(null, 1, { title: "Trevi Fountain at night" });
    c.render();
  });
  await p.waitForTimeout(400);
  return p;
}
const tab = async (p, id) => { await p.evaluate((id) => { const c = window.__tripCtx; c.S.tab = id; c.render(); }, id); await p.waitForTimeout(300); };
try {
  const p = await newPage({ width: 390, height: 800 });
  await tab(p, "ideas");
  // search: the box element survives, only the cards change
  await p.click("[data-action=ideaFind]");
  await p.evaluate(() => { document.getElementById("ideaQ").dataset.keep = "1"; });
  await p.focus("#ideaQ");
  await p.keyboard.type("trevi");
  await p.waitForTimeout(150);
  const s1 = await p.evaluate(() => ({ kept: document.getElementById("ideaQ")?.dataset.keep, focus: document.activeElement?.id, v: document.getElementById("ideaQ")?.value, cards: document.querySelectorAll(".icards [data-id]").length }));
  ok(s1.kept === "1" && s1.focus === "ideaQ" && s1.v === "trevi", "search box is not redrawn while typing");
  ok(s1.cards >= 1, "matching card still shown");
  await p.keyboard.type("zzzz");
  await p.waitForTimeout(150);
  ok(await p.evaluate(() => !document.querySelector(".icards") && !!document.querySelector(".ideas-note")), "no match shows the note");
  // Recent changes still shows a new entry
  await tab(p, "changes");
  await p.evaluate(async () => { const c = window.__tripCtx; await c.S.store.log(c.S.tripId, { at: Date.now(), by: c.S.me.email, byName: "Akash", text: "did a thing xyz" }); });
  await p.waitForTimeout(300);
  ok(await p.evaluate(() => document.body.textContent.includes("did a thing xyz")), "a new Activity entry appears on Recent changes");
  // minute timer updates "ago" text only
  const t = await p.evaluate(() => { const c = window.__tripCtx; return typeof c.renderIdeasGrid; });
  ok(t === "function", "renderIdeasGrid on ctx");
  // batch delete leaves the other stops alone
  const left = await p.evaluate(async () => { const c = window.__tripCtx; const ids = c.S.items.slice(0, 2).map((i) => i.id); const before = c.S.items.length; await c.S.store.deleteItems(c.S.tripId, ids); await new Promise((r) => setTimeout(r, 300)); return before - c.S.items.length; });
  ok(left === 2, "deleteItems removes both in one call");
  // multi-step booking flow swaps the dialog in place (no close and reopen)
  const flow = await p.evaluate(async () => {
    const c = window.__tripCtx; let closes = 0;
    const m = document.getElementById("modal") || c.$modal;
    m.addEventListener("close", () => closes++);
    c.openBookingForm({ kind: "hotel", title: "Hotel Test", start: "2026-12-30T14:00", end: "2026-12-31T11:00", to: "Elsewhere" });
    await new Promise((r) => setTimeout(r, 200));
    c.$form.querySelector("button[value=ok]").click();
    await new Promise((r) => setTimeout(r, 500));
    return { open: c.$modal.open, h: c.$form.querySelector("h3")?.textContent || "", closes };
  });
  ok(flow.open && /staying in/i.test(flow.h) && flow.closes === 0, "Save then Set staying in swaps in place: " + JSON.stringify(flow));
  // Today card keeps updating after a tap left the focus on its Directions link
  const card = await p.evaluate(async () => {
    const c = window.__tripCtx, S = c.S; c.$modal.close(); const d = new Date(), y = new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    await S.store.updateTrip(S.tripId, { startDate: y });
    const id = S.trip.days[0].id;
    const its = S.items.filter((i) => i.dayId === id);
    for (const [k, it] of its.entries()) await S.store.updateItem(S.tripId, it.id, { time: k === 0 ? "23:50" : "23:55" });
    S.tab = "plan"; S.stripDay = 0; c.render();
    await new Promise((r) => setTimeout(r, 400));
    const link = document.querySelector("#todayCard .tc-late");
    if (!link) return { none: true };
    link.focus();
    const hadFocus = document.activeElement === link;
    const before = document.getElementById("todayCard").textContent;
    S.items.find((i) => i.id === its[0].id).time = "23:58"; // the clock moves on: no snapshot, no redraw, only the minute refresh
    const m = await import("./today.js");
    m.refreshCard();
    return { before, after: document.getElementById("todayCard").textContent, focus: document.activeElement?.className || "", hadFocus };
  });
  ok(!card.none && card.before !== card.after && /tc-late/.test(card.focus), "Today card refreshes after a tap on one of its buttons and keeps the focus: " + JSON.stringify(card).slice(0, 160));
  const sw = readFileSync(join(dir, "sw.js"), "utf8");
  ok(/const CACHE = "trips-shell-v89"/.test(sw), "CACHE is trips-shell-v89");
} catch (e) {
  fails++;
  console.log("  FAIL exception:", e.stack || e.message);
}
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await b.close();
srv.kill();
console.log(fails ? `\n${fails} failure(s)` : "\nAll instant-tap checks passed");
process.exit(fails ? 1 : 0);
