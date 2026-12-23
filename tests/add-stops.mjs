// Simplify adding stops and the stop sheet (device review job 3): one Add a stop box per day, one Add to day on an idea, labelled stop-sheet
// actions with a single Add menu, a grip on stop rows, a short Ideas header, and a three-field expense form with points behind More.
// Leaflet is served from /tmp/claude-0/fbt like tests/map.mjs. Run: node tests/add-stops.mjs
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-addstops-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 8790 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const LEAF = "/tmp/claude-0/fbt/node_modules/leaflet/dist/";
if (!existsSync(LEAF + "leaflet.js")) {
  console.error(`tests/add-stops.mjs needs Leaflet in ${LEAF}\nInstall it with:  mkdir -p /tmp/claude-0/fbt && cd /tmp/claude-0/fbt && npm i leaflet@1.9.4`);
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
  const p = await newPage({ width: 390, height: 844 });
  const day = (i) => p.evaluate((i) => { const c = window.__tripCtx; return c.dayItems(c.S.trip.days[i].id).map((x) => x.title); }, i);
  const dayBox = (i) => `section.day[data-day] form[data-dayadd]`;

  /* one Add a stop box per day, no choice sheet */
  ok((await p.$$("[data-action=addStop]")).length === 0, "no Add a stop button that opens a choice sheet");
  ok((await p.$$("form[data-dayadd]")).length === 1, "one Add a stop box on the day shown");
  const box = await rect(p, "form[data-dayadd] [name=q]");
  ok(box && box.h >= 44 && box.r <= 390, `the box is 44px tall and fits the phone (${Math.round(box.h)}px, right edge ${Math.round(box.r)})`);
  const n0 = (await day(0)).length;
  await p.fill("form[data-dayadd] [name=q]", "Campo de' Fiori market");
  await p.press("form[data-dayadd] [name=q]", "Enter");
  await p.waitForTimeout(500);
  const d0 = await day(0);
  ok(d0.length === n0 + 1 && d0[d0.length - 1] === "Campo de' Fiori market", "typing a name and pressing Enter adds it to the end of that day");
  ok(!(await p.$eval("#modal", (e) => e.open)), "no sheet opened for it");
  ok((await p.inputValue("form[data-dayadd] [name=q]")) === "", "the box is empty again");
  await p.click("form[data-dayadd] button[type=submit]");
  await p.waitForTimeout(200);
  ok((await day(0)).length === n0 + 1, "Add with an empty box adds nothing");
  await p.fill("form[data-dayadd] [name=q]", "https://example.com/rome-guide");
  await p.click("form[data-dayadd] button[type=submit]");
  await p.waitForTimeout(1500);
  const after = await p.evaluate(() => { const c = window.__tripCtx; return { onDay: c.dayItems(c.S.trip.days[0].id).filter((x) => /example\.com/.test(x.url || "")).length, ideas: c.ideas().filter((x) => /example\.com/.test(x.url || "")).length }; });
  ok(after.onDay === 1 && after.ideas === 0, `a pasted link is read and lands on that day, not in Ideas (day ${after.onDay}, ideas ${after.ideas})`);
  await p.click("form[data-dayadd] [data-action=newItem]");
  await p.waitForSelector("#modalForm [name=title]");
  ok((await p.$eval("#modalForm [name=dayId]", (e) => e.value)) === await p.evaluate(() => window.__tripCtx.S.trip.days[0].id), "the pencil opens the full form already set to that day");
  await closeAll(p);
  await p.click(".dchip[data-i='4']");
  await p.waitForTimeout(300);
  ok(/Nothing planned yet/.test(await p.textContent(".day-empty")) && !!(await p.$("form[data-dayadd]")) && !/Add a stop myself/.test(await p.textContent(".day")), "an empty day has the box and no second add button");

  /* grip on stop rows */
  await p.click(".dchip[data-i='0']");
  await p.waitForTimeout(300);
  ok((await p.$$(".day .stop-row .sr-grip")).length >= 3, "every stop row shows a grip handle");

  /* the stop sheet */
  await p.click(".day .stop-row >> nth=1");
  await p.waitForSelector(".ssheet");
  const labels = await p.$$eval(".ssheet .card .lab-b", (els) => els.map((e) => e.textContent.replace(/\s+/g, " ").trim()));
  ok(labels.some((t) => /Edit/.test(t)) && /Earlier/.test(await p.textContent(".ssheet .ss-morelist")) && /Later/.test(await p.textContent(".ssheet .ss-morelist")), "edit is visible, Earlier and Later are in the More menu: " + labels.join(" | "));
  const tiny = await p.$$eval(".ssheet .card .lab-b, .ssheet .ss-actions > *, .ssheet .ss-addmenu summary", (els) => els.filter((e) => e.getBoundingClientRect().height < 43.5).length);
  ok(tiny === 0, "the sheet's actions are at least 44px tall");
  ok((await p.$$(".ssheet #stop-docs [data-action=docAdd], .ssheet [data-action=tbBook]:not(.ss-addlist *), .ssheet [data-action=bdAdd]:not(.ss-addlist *)")).length === 0, "no loose Add document / booking / expense buttons outside the menu");
  ok((await p.$$(".ssheet .ss-addmenu")).length === 1, "one Add menu");
  const hidden = await p.$eval(".ssheet .ss-addmenu", (e) => !e.open);
  ok(hidden, "the menu is closed until Add is tapped");
  await p.click(".ssheet .ss-addmenu summary");
  const items = await p.$$eval(".ssheet .ss-addlist button", (els) => els.map((e) => e.dataset.action));
  ok(["docAdd", "tbBook", "tbMark", "bdAdd"].every((a) => items.includes(a)), "the menu offers document, booking, mark to book and expense: " + items.join(","));
  const mr = await rect(p, ".ssheet .ss-addlist");
  ok(mr.l >= 0 && mr.r <= 390 && mr.t >= 0, "the open menu is inside the screen");
  await p.click(".ssheet .ss-addlist [data-action=bdAdd]");
  await p.waitForSelector("dialog[open] .bd-form");
  ok((await p.inputValue("dialog[open] [name=label]")).length > 0, "Add an expense from the menu opens the expense form with the stop's name");
  await closeAll(p);
  await p.evaluate(() => { const c = window.__tripCtx; c.S.sheet = null; c.render(); });

  /* an idea has one add button */
  await tab(p, "ideas");
  ok((await p.$$(".icard .ic-add")).length >= 1 && /Add to day/.test(await p.textContent(".icard .ic-add")), "an idea card has Add to day");
  await p.click(".icard .ic-open >> nth=0");
  await p.waitForSelector(".ssheet");
  const adds = await p.$$eval(".ssheet [data-action=schedule]", (els) => els.map((e) => e.textContent.trim()));
  ok(adds.length === 1 && adds[0] === "Add to day", "an idea's sheet has exactly one add button: " + adds.join(" | "));
  await p.evaluate(() => { const c = window.__tripCtx; c.S.sheet = null; c.render(); });

  /* a shorter Ideas header */
  ok(!(await p.$(".ideas .ideas-note")) && !(await p.$(".ideas .stats")), "the explainer sentence and the picks-planned line are gone");
  const top = await p.evaluate(() => { const r = document.querySelector(".icard")?.getBoundingClientRect(); return r ? r.top : null; });
  ok(top != null && top < 360, `the first idea starts higher on a phone (${Math.round(top)}px from the top, was about 430)`);

  /* the expense form: three fields, points behind More */
  await tab(p, "budget");
  await p.click(".bd-add [data-action=bdAdd]");
  await p.waitForSelector("dialog[open] .bd-form");
  const vis = await p.evaluate(() => [...document.querySelectorAll("dialog[open] .bd-form input:not([type=radio]):not([type=checkbox]), dialog[open] .bd-form select")].filter((e) => e.offsetParent !== null && !e.closest("details:not([open])")).map((e) => e.name));
  ok(vis.join(",") === "amount,currency,label", "the visible fields are amount, currency and what for: " + vis.join(","));
  ok((await p.$$("dialog[open] .bd-days input")).length > 1, "Which day is still there");
  ok(await p.$eval("dialog[open] .bd-more", (e) => !e.open), "More is closed");
  await p.fill("dialog[open] [name=amount]", "250");
  await p.click("dialog[open] button[value=ok]");
  await p.waitForTimeout(600);
  ok(await p.evaluate(() => (window.__tripCtx.S.trip.extras || []).some((x) => x.amount === 250)), "an expense saves from the three fields alone");
  await p.click(".bd-add [data-action=bdAdd]");
  await p.waitForSelector("dialog[open] .bd-form");
  await p.click("dialog[open] .bd-more > summary");
  await p.check("dialog[open] [data-bdpts]");
  ok(await p.$eval("dialog[open] [name=pointsUsed]", (e) => e.offsetParent !== null), "More shows paid with points and its fields");
  await p.fill("dialog[open] [name=pointsUsed]", "20000");
  await p.click("dialog[open] button[value=ok]");
  await p.waitForTimeout(600);
  ok(await p.evaluate(() => (window.__tripCtx.S.trip.extras || []).some((x) => x.pointsUsed === 20000)), "a points expense still saves through More");
  await p.context().close();

  const sw = readFileSync(join(root, "sw.js"), "utf8");
  ok(/const CACHE = "trips-shell-v77"/.test(sw), "CACHE is trips-shell-v74");
} catch (e) {
  fails++;
  console.log("  FAIL exception:", e.stack || e.message);
}
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await b.close();
srv.kill();
console.log(fails ? `\n${fails} failure(s)` : "\nAll add-stops checks passed");
process.exit(fails ? 1 : 0);
