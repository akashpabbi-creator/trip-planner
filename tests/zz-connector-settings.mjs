// Connector C3 render check: a trip made by create_trip, and settings, cover and Drive folder written the way tests/mcp-trip-settings.mjs asserts,
// show up in the app's own screens. Run: node tests/zz-connector-settings.mjs   (demo mode in a temp copy)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-connset-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 9190 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const b = await chromium.launch();
const errors = [];
const COVER = `http://127.0.0.1:${PORT}/icons/cover-test.jpg`;
try {
  const bctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await bctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await p.goto(`http://127.0.0.1:${PORT}/`);
  await p.fill("#demoName", "Akash");
  await p.click("[data-action=signin]");
  await p.waitForSelector("[data-action=newTrip]");

  console.log("a trip made by create_trip");
  const id = await p.evaluate(async () => {
    const { S } = window.__tripCtx;
    const rid = () => Math.random().toString(36).slice(2, 9);
    // exactly the document create_trip writes
    return await S.store.createTrip({ name: "Goa getaway", destination: "Goa, India", startDate: "2027-11-20", budget: 60000, currency: "INR",
      days: Array.from({ length: 4 }, () => ({ id: rid(), title: "", base: "", notes: "" })), extras: [], owner: S.me.email, members: [S.me.email], memberNames: { [S.me.email]: "Akash" },
      profile: { diet: "Vegetarian, eats eggs.", rest: true, splurges: true, linksToDays: false, pace: "auto", travellers: 2, home: "" }, createdAt: Date.now(), updatedBy: S.me.email, updatedByName: "Claude", updatedAt: Date.now() });
  });
  await p.waitForSelector(".trip-card");
  ok((await p.textContent(".home")).includes("Goa getaway"), "the trip is on Your trips");
  await p.evaluate((i) => window.__tripCtx.openTrip(i), id);
  await p.waitForSelector(".tab-body");
  await p.waitForTimeout(800);
  ok((await p.evaluate(() => window.__tripCtx.S.trip.days.length)) === 4, "it opens with its 4 empty days");

  console.log("settings, cover and Drive folder as the connector writes them");
  await p.evaluate(async ({ cover }) => {
    const { S } = window.__tripCtx;
    await S.store.updateTrip(S.tripId, {
      prefs: { dayEnd: "21:00", dayStart: "09:30", pace: "relaxed", travel: "transit" },
      profile: { ...S.trip.profile, home: "Bengaluru", pace: "slow", rest: false },
      coverUrl: cover,
      driveFolder: { by: "akash@x", id: "1AbCdEfGhIjKlMnOpQrSt", name: "Travel - Sanj_Akash/Goa - Nov 2027", url: "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrSt" },
    });
  }, { cover: COVER });
  await p.waitForTimeout(500);
  await p.click(".tabs-bar [data-tab=trip]");
  await p.waitForSelector(".hub-list");
  ok(await p.$eval(".hub-head h2", (e) => /Goa getaway/.test(e.textContent)), "the trip page opens");
  await p.evaluate(() => window.__tripCtx.openTab("settings")); // the Settings row is gone from Trip; the cover, dates and food are on its header
  await p.waitForSelector("#trip-details");
  const prefs = await p.evaluate(() => window.__tripCtx.S.trip.prefs);
  ok(prefs.pace === "relaxed" && prefs.travel === "transit" && prefs.dayEnd === "21:00" && !(await p.$("[data-pref]")), "the connector's pace, getting around and finish time stay saved on the trip; Settings no longer shows them: " + JSON.stringify(prefs));
  const cover = await p.$eval(".tcover", (e) => ({ img: e.classList.contains("has-img"), css: e.getAttribute("style") || "" }));
  ok(cover.img && cover.css.includes("cover-test.jpg"), "the trip page shows the new cover");
  const prof = await p.evaluate(() => window.__tripCtx.S.trip.profile);
  ok(prof.home === "Bengaluru" && prof.rest === false && prof.pace === "slow", "the preferences carry the connector's profile fields");
  await p.evaluate(() => window.__tripCtx.openTab("drive"));
  await p.waitForSelector("#drive-folder");
  ok(/Goa - Nov 2027/.test(await p.textContent("#drive-folder")) && !!(await p.$("#drive-folder a[href^='https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrSt']")), "the Drive folder shows with its name and link");
  await p.click("[data-action=home]");
  await p.waitForSelector(".trip-card");
  const card = await p.$eval(".trip-card .tc-img", (e) => e.getAttribute("style") || "");
  ok(card.includes("cover-test.jpg"), "the trip card shows the new cover");
  ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
} catch (e) {
  fails++;
  console.log("  FAIL exception: " + (e.stack || e).toString().split("\n").slice(0, 4).join(" / "));
} finally {
  await b.close();
  srv.kill();
}
console.log(fails ? `\n${fails} failure(s)` : "\nAll connector-settings render checks passed");
process.exit(fails ? 1 : 0);
