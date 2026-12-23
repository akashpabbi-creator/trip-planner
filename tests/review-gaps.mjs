// Review job 7 gaps: Today on the place's clock, return flights as two bookings, stop costs in local money.
// Run: node tests/review-gaps.mjs   (demo mode in a temp copy)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };

console.log("place clock");
const { placeClock } = await import(join(root, "local.js"));
const at = new Date("2027-03-02T22:30:00Z"); // 04:00 on 3 March in Delhi, 23:30 on 2 March in Rome
ok(placeClock("Asia/Kolkata", at).ymd === "2027-03-03" && placeClock("Asia/Kolkata", at).min === 240, "Delhi is already the 3rd, 04:00");
ok(placeClock("Europe/Rome", at).ymd === "2027-03-02" && placeClock("Europe/Rome", at).min === 23 * 60 + 30, "Rome is still the 2nd, 23:30");
ok(typeof placeClock("", at).ymd === "string" && typeof placeClock("Not/AZone", at).min === "number", "no zone, or a bad one, falls back to the device clock");

console.log("return flights");
const { parseBookingTexts } = await import(join(root, "bookings.js"));
const mail = `Your e-ticket. Booking reference: ABC123
Outbound
Flight AI 101 Departs: 2027-03-02 02:30 Delhi (DEL)
Arrives: 2027-03-02 07:10 Rome (FCO)
Return
Flight AI 102 Departs: 2027-03-09 10:00 Rome (FCO)
Arrives: 2027-03-09 22:30 Delhi (DEL)
Total fare: INR 84,000`;
for (const [name, text] of [["with a Return heading", mail], ["without a heading", mail.replace("Return\n", "")]]) {
  const r = parseBookingTexts(text, { startDate: "2027-03-02", currency: "INR" });
  ok(r.length === 2 && r.every((b) => b.kind === "flight"), `two flight bookings ${name}`);
  ok(r[0].start === "2027-03-02T02:30" && r[1].start === "2027-03-09T10:00", "each leg has its own date and time");
  ok(r[0].cost === 84000 && r[1].cost === 0 && r[0].ref === "ABC123" && r[1].ref === "ABC123", "fare counted once, on the outbound leg; same reference");
}
ok(parseBookingTexts("Flight AI 101 Departs: 2027-03-02 02:30 Delhi (DEL) Arrives: 07:10 Rome (FCO) Booking reference: ABC123", {}).length === 1, "a one-way ticket stays one booking");
ok(parseBookingTexts("Hotel Roma. Check-in 2027-03-02, check-out 2027-03-05, 3 nights", {}).length === 1, "a hotel stays one booking");

console.log("stop cost in local money");
const dir = mkdtempSync(join(tmpdir(), "tp-gaps-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 9300 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const b = await chromium.launch();
const errors = [];
try {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await c.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await p.goto(`http://127.0.0.1:${PORT}/`);
  await p.fill("#demoName", "Akash");
  await p.click("[data-action=signin]");
  await p.click("[data-action=newTrip]");
  await p.fill("[name=name]", "Rome");
  await p.fill("[name=destination]", "Rome");
  await p.fill("[name=startDate]", "2027-03-02");
  await p.fill("[name=numDays]", "2");
  await p.click("#modalForm button[value=ok]");
  await p.waitForSelector(".tab-body");
  await p.waitForTimeout(1200);
  await p.evaluate(async () => {
    const c = window.__tripCtx, S = c.S;
    await S.store.updateTrip(S.tripId, { currency: "INR", place: { ...S.trip.place, lat: 41.9, lng: 12.5 }, geo: { "41.9,12.5": { tz: "Europe/Rome", cc: "IT", cur: "EUR" } }, rates: { base: "INR", at: Date.now(), map: { EUR: 90 } } });
    c.render();
  });
  await p.waitForTimeout(500);
  await p.click("[data-action=newItem]");
  await p.waitForSelector("#modalForm [name=costCur]");
  ok((await p.inputValue("[name=costCur]")) === "EUR", "a new stop on a Rome day offers euros first");
  await p.fill("[name=title]", "Trattoria");
  await p.fill("[name=cost]", "25");
  await p.click("#modalForm button[value=ok]");
  await p.waitForTimeout(800);
  const it = await p.evaluate(() => window.__tripCtx.S.items.find((x) => x.title === "Trattoria"));
  ok(it.cost === 2250 && it.costLocal?.cur === "EUR" && it.costLocal?.amount === 25, `saved as 2250 INR with 25 EUR remembered: ${it.cost} ${JSON.stringify(it.costLocal)}`);
  const meta = (await p.textContent(`.stop-row[data-id='${it.id}'] .c-meta`).catch(() => "")).replace(/\s+/g, " ");
  ok(/€25/.test(meta) && /2,250/.test(meta), "the stop shows €25 and the trip-currency amount: " + meta);
  const budget = await p.evaluate(() => window.__tripCtx.S.items.filter((x) => x.title === "Trattoria").reduce((s, x) => s + x.cost, 0));
  ok(budget === 2250, "budget figures use the trip currency");
  ok(!errors.length, "no page errors" + (errors.length ? ": " + errors[0] : ""));
} finally { await b.close(); srv.kill(); }
console.log(fails ? `\n${fails} FAILED` : "\nall ok");
process.exit(fails ? 1 : 0);
