// Connector C2 render check: records shaped exactly like the connector writes them (tests/mcp-budget-docs.mjs asserts those shapes)
// show up in the app's own screens: a link-only document on a stop and a booking, an Always handy link, a EUR expense, a points
// expense, and a stop marked To book. Run: node tests/connector-records.mjs   (demo mode in a temp copy)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-connrec-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 9090 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const b = await chromium.launch();
const errors = [];
const drive = []; // every Drive call: { m, url, body }
const pdf = (text) => Buffer.from(`%PDF-1.4\n% ${text}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF`);
const route = (page) => page.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
  const u = r.request().url(), m = r.request().method(), body = r.request().postData() || "";
  if (/googleapis\.com\/(upload\/)?drive\/v3\/files/.test(u)) {
    drive.push({ m, u: decodeURIComponent(u), body });
    const j = (o) => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(o) });
    if (m === "GET") return j({ files: [] });
    if (/uploadType=multipart/.test(u)) { const name = (body.match(/"name":"([^"]+)"/) || [])[1]; return j({ id: "file" + drive.length, name, webViewLink: "https://drive.google.com/file/d/file" + drive.length + "/view" }); }
    if (m === "POST") { const name = (body.match(/"name":"([^"]+)"/) || [])[1]; return j({ id: "sub-" + name, name, webViewLink: "https://drive.google.com/x" }); }
    return j({ id: (u.match(/files\/([^?/]+)/) || [])[1], webViewLink: "https://drive.google.com/file/d/moved/view" });
  }
  return r.fulfill({ status: 200, contentType: "application/json", body: "{}" });
});
try {
  const bctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await bctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await route(p);
  await p.goto(`http://127.0.0.1:${PORT}/`);
  await p.fill("#demoName", "Akash");
  await p.click("[data-action=signin]");
  await p.click("[data-action=newTrip]");
  await p.fill("[name=name]", "Rome");
  await p.fill("[name=destination]", "Rome");
  await p.fill("[name=startDate]", "2026-11-10");
  await p.fill("[name=numDays]", "3");
  await p.click("#modalForm button[value=ok]");
  await p.waitForSelector(".tab-body");
  await p.waitForTimeout(1200);
  const C = (fn, arg) => p.evaluate(fn, arg);
  await C(async () => {
    const c = window.__tripCtx, S = c.S;
    const d0 = S.trip.days[0].id, d1 = S.trip.days[1].id;
    const link = (id, title, kind, url, extra = {}) => ({ id, title, kind, url, inDrive: false, chunks: 0, by: "claude@x", at: Date.now(), ...extra });
    const s1 = await S.store.addItem(S.tripId, { title: "Colosseum", category: "sight", dayId: d0, order: 1, time: "10:00", durationMin: 90, lat: 41.89, lng: 12.49,
      docs: [link("dstop1", "Colosseum timed ticket", "ticket", "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQ/view", { driveId: "1AbCdEfGhIjKlMnOpQ", inDrive: true })], addedBy: S.me.email, addedAt: Date.now() });
    await S.store.addItem(S.tripId, { title: "Vatican Museums", category: "sight", dayId: d1, order: 0, toBook: { deadline: "2099-03-01", note: "sells out" }, addedBy: S.me.email, addedAt: Date.now() });
    await S.store.addItem(S.tripId, { title: "Pantheon", category: "sight", dayId: d1, order: 1, toBook: null, addedBy: S.me.email, addedAt: Date.now() });
    await S.store.updateTrip(S.tripId, {
      bookings: [{ id: "bk1", kind: "flight", title: "IndiGo DEL-FCO", ref: "ABC123", start: "2026-11-10T06:00", itemId: s1.id || undefined, currency: "INR", cost: 0,
        docs: [link("dbk1", "E-ticket", "flight", "https://example.com/eticket/ABC123")] }],
      papers: [link("dpap1", "Travel insurance", "paper", "https://example.com/policy.pdf", { handy: true })],
      extras: [
        { id: "x1", label: "Hotel Aurora, 3 nights", cost: 27150, amount: 300, currency: "EUR", rate: 90.5, rateDate: "2026-11-10", rateFinal: true, paidWith: "money", date: "before", dayId: null, detail: "2 adults", by: "claude@x", byName: "Claude", at: Date.now() },
        { id: "x2", label: "Air India flight", cost: 4200, amount: 4200, currency: "INR", rate: 1, rateDate: "2026-11-10", rateFinal: true, paidWith: "points", pointsUsed: 45000, programme: "Flying Returns", cashPaid: 4200, valueINR: 38000, valueCheckedOn: "2026-11-10", date: "before", dayId: null, by: "claude@x", byName: "Gemini", at: Date.now() },
      ],
    });
  });
  await p.waitForTimeout(500);

  console.log("documents");
  await p.click(".tabs-bar [data-tab=trip]");
  await p.click(".hub-list [data-tab=docs]");
  await p.waitForSelector("#bk-sec");
  const docsText = await p.textContent(".tab-body");
  ok(/E-ticket/.test(docsText) && /IndiGo DEL-FCO/.test(docsText), "the booking shows the connector's link document");
  ok(/Travel insurance/.test(await p.textContent("#dc-handy")), "Always handy shows the connector's link");
  await p.click(".bk-card[data-id=bk1] [data-action=docOpen]");
  await p.waitForSelector(".dc-view");
  const view = await p.textContent(".dc-view");
  ok(/E-ticket/.test(view) && !!(await p.$(".dc-view a[href^='https://example.com/eticket']")), "the viewer opens a link-only record with a link to the page");
  await p.keyboard.press("Escape");

  console.log("To book");
  await C(() => window.__tripCtx.openTab("tobook"));
  await p.waitForSelector(".tb-row");
  const tb = await p.$$eval(".tb-row b", (e) => e.map((x) => x.textContent.trim()));
  ok(tb.join() === "Vatican Museums", "only the stop still marked To book is listed (the documented one is Booked): " + tb.join());

  console.log("Budget");
  await C(() => window.__tripCtx.openTab("budget"));
  await p.waitForSelector(".bd-grp");
  const bd = await p.textContent(".budget");
  ok(/Hotel Aurora/.test(bd) && /₹27,150/.test(bd) && /€300/.test(bd) && /1 EUR = ₹90\.5/.test(bd), "the EUR expense shows in INR with the euro amount and the rate");
  ok(/Air India flight/.test(bd) && /₹4,200/.test(bd) && /saved ₹33,800/.test(bd) && /Flying Returns/.test(bd), "the points expense counts only the cash and shows the saving");
  ok(/Added by Claude/.test(bd) || /2 adults/.test(bd), "who added it (or its detail) shows");
  ok(/₹31,350/.test(await p.textContent("[data-bd=spent]")), "the big total is the INR sum (27,150 + 4,200)");
  ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
} catch (e) {
  fails++;
  console.log("  FAIL exception: " + (e.stack || e).toString().split("\n").slice(0, 4).join(" / "));
} finally {
  await b.close();
  srv.kill();
}
console.log(fails ? `\n${fails} failure(s)` : "\nAll connector-record render checks passed");
process.exit(fails ? 1 : 0);
