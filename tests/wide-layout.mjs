// Tablet and laptop layout (device review job 4): two columns on an upright tablet, the day map in the laptop side panel, denser stop rows,
// the paste box only on Plan and Ideas, no repeated weather card, a trip grid on Home. Run: node tests/wide-layout.mjs
// Leaflet is served from /tmp/claude-0/fbt like tests/map.mjs.
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-wide-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 8790 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const LEAF = "/tmp/claude-0/fbt/node_modules/leaflet/dist/";
if (!existsSync(LEAF + "leaflet.js")) {
  console.error(`tests/wide-layout.mjs needs Leaflet in ${LEAF}\nInstall it with:  mkdir -p /tmp/claude-0/fbt && cd /tmp/claude-0/fbt && npm i leaflet@1.9.4`);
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
const tab = async (p, id) => { await p.evaluate((id) => { const c = window.__tripCtx; c.S.tab = id; c.S.planAll = false; c.render(); }, id); await p.waitForTimeout(400); };
const closeAll = async (p) => { await p.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close())); await p.waitForTimeout(150); };
// WCAG contrast of an element's text on what is really behind it (walks up to the first opaque background, folds in opacity).
const contrast = (p, sel) => p.evaluate((sel) => {
  const parse = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return [0, 0, 0, 1]; const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [v[0], v[1], v[2], v[3] ?? 1]; };
  const lum = ([r, g, b]) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const el = document.querySelector(sel);
  if (!el) return null;
  let bg = [255, 255, 255], chain = [];
  for (let e = el; e; e = e.parentElement) chain.push(e);
  for (const e of chain.reverse()) { const c = parse(getComputedStyle(e).backgroundColor); if (c[3] > 0) bg = bg.map((x, i) => x * (1 - c[3]) + c[i] * c[3]); }
  let op = 1; for (let e = el; e; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
  const fg = parse(getComputedStyle(el).color), a = fg[3] * op;
  const mix = [0, 1, 2].map((i) => bg[i] * (1 - a) + fg[i] * a);
  const [l1, l2] = [lum(mix), lum(bg)].sort((x, y) => y - x);
  return Math.round(((l1 + 0.05) / (l2 + 0.05)) * 100) / 100;
}, sel);
const rect = (p, sel) => p.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; }, sel);
const hit = (a, c) => a.l < c.r && c.l < a.r && a.t < c.b && c.t < a.b;

try {
  const metrics = (p) => p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
    side: !!document.querySelector(".side"), sideMap: !!document.getElementById("sideMap"), wx: [...document.querySelectorAll(".side .side-card h4")].map((h) => h.textContent),
    pins: document.querySelectorAll("#sideMap .mp-pin").length, paste: (() => { const e = document.querySelector(".add-wrap"); return e ? getComputedStyle(e).display : "none"; })() }));
  // upright tablet: two columns
  for (const [w, h] of [[820, 1180], [768, 1024]]) {
    console.log(`tablet upright ${w}`);
    const p = await newPage({ width: w, height: h }, { mobile: true });
    const m = await metrics(p);
    ok(m.side && m.sideMap, "Plan shows the side column with the day map");
    ok(m.sw <= m.cw, `no sideways scroll (${m.sw} / ${m.cw})`);
    const list = await rect(p, ".tab-body"), side = await rect(p, ".side");
    ok(list && side && side.l >= list.r - 1 && Math.abs(side.t - list.t) < 400, `timeline left (${Math.round(list.w)} px), side column right (${Math.round(side.w)} px)`);
    ok(list.w >= 380, "timeline column is still wide enough to read");
    ok(m.wx.every((t) => !/weather/i.test(t)) && !(await p.$(".side .wx-strip")), "no repeated weather card");
    await p.waitForSelector("#sideMap .mp-pin", { timeout: 5000 }).catch(() => {});
    ok((await metrics(p)).pins >= 3, "day map has numbered pins for the day's stops: " + (await metrics(p)).pins);
    ok(!!(await p.$(".tabs-bar")) && (await p.evaluate(() => getComputedStyle(document.querySelector(".tabs-bar")).position)) === "fixed", "bottom bar is still the navigation");
    await tab(p, "ideas");
    ok(!(await p.$(".side")), "Ideas has no side column");
    await p.close();
  }
  // tablet in split screen / narrow: stays one column
  { console.log("narrow 700");
    const p = await newPage({ width: 700, height: 1000 }, { mobile: true });
    const m = await metrics(p);
    ok(!m.side || (await p.evaluate(() => getComputedStyle(document.querySelector(".side")).display)) === "none", "no side column under 760 px");
    ok(m.sw <= m.cw, "no sideways scroll");
    await p.close(); }
  // laptop
  for (const [w, h] of [[1366, 768], [1680, 1000]]) {
    console.log(`laptop ${w}`);
    const p = await newPage({ width: w, height: h }, { mobile: false });
    const m = await metrics(p);
    ok(m.side && m.sideMap, "Plan has the day map in the right panel");
    ok(m.sw <= m.cw, "no sideways scroll");
    ok(m.wx.every((t) => !/weather/i.test(t)) && !(await p.$(".side .wx-strip")), "weather is not repeated in the side panel");
    ok(m.paste === "none", "Plan keeps only the per-day Add a stop box: the top paste box is hidden on a laptop");
    await p.waitForSelector("#sideMap .mp-pin", { timeout: 5000 }).catch(() => {});
    ok((await metrics(p)).pins >= 3, "map shows the day's pins: " + (await metrics(p)).pins);
    const card = await rect(p, ".day .card");
    ok(card.h <= 66, `stop rows are denser (${Math.round(card.h)} px tall)`);
    // pick day 2: the map follows
    await p.click(".dchip:nth-of-type(3)").catch(() => {});
    await p.waitForTimeout(500);
    const day2 = await p.evaluate(() => document.getElementById("sideMap")?.dataset.day);
    ok(day2 === "1", "side map follows the chosen day (data-day " + day2 + ")");
    await p.click(".side-map-card .link");
    await p.waitForTimeout(500);
    ok(await p.evaluate(() => window.__tripCtx.S.tab === "map"), "Open map goes to the Map tab");
    ok((await metrics(p)).paste === "none", "paste box is hidden on Map");
    await tab(p, "ideas");
    ok((await metrics(p)).paste !== "none", "paste box shows on Ideas");
    await tab(p, "trip");
    ok((await metrics(p)).paste === "none", "paste box is hidden on Trip");
    await p.close();
  }
  // Home grid
  { console.log("home laptop");
    const p = await newPage({ width: 1366, height: 768 }, { mobile: false });
    await p.evaluate(() => document.querySelector("[data-action=home]")?.click());
    await p.waitForSelector(".trip-cards", { timeout: 5000 }).catch(() => {});
    const cols = await p.evaluate(() => { const g = document.querySelector(".trip-cards"); return g ? getComputedStyle(g).gridTemplateColumns.split(" ").length : 0; });
    ok(cols >= 1, "trip cards grid shows (" + cols + " columns)");
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "Home has no sideways scroll");
    await p.close(); }
  ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.slice(0, 2).join(" | ") : ""));
} finally {
  await b.close();
  srv.kill();
}
console.log(fails ? `\n${fails} FAILED` : "\nall ok");
process.exit(fails ? 1 : 0);
