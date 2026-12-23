// UI fix pack: expense sheet fits and keeps Save in view, booking card buttons do not overlap, Map tab fits a phone with the list on,
// one Things to check number, readable selected chips, 44px touch targets, 12px text, one money format, 5-minute estimated times.
// Leaflet is served from /tmp/claude-0/fbt like tests/map.mjs. Run: node tests/fixpack.mjs
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-fixpack-"));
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
  /* 1, 19: the Add an expense sheet */
  for (const w of [360, 390]) {
    const p = await newPage({ width: w, height: 800 });
    await tab(p, "budget");
    await p.click("[data-action=bdAdd]");
    await p.waitForSelector("dialog[open] .bd-form");
    const m = await p.evaluate(() => { const f = document.querySelector("dialog[open] form"), d = document.querySelector("dialog[open]"); return { sw: f.scrollWidth, cw: f.clientWidth, dsw: d.scrollWidth, dcw: d.clientWidth, ok: document.querySelector("dialog[open] button[value=ok]").getBoundingClientRect() }; });
    ok(m.sw <= m.cw && m.dsw <= m.dcw, `expense form fits at ${w}px (form ${m.sw}/${m.cw}, dialog ${m.dsw}/${m.dcw})`);
    ok(m.ok.left >= 0 && m.ok.right <= w && m.ok.top >= 0 && m.ok.bottom <= 800, `Save is fully inside the viewport at ${w}px`);
    ok(await p.evaluate(() => [...document.querySelectorAll("dialog[open] .bd-form > *, dialog[open] .bd-amtrow > *")].every((e) => e.getBoundingClientRect().right <= innerWidth + 0.5)), `every field is inside the screen at ${w}px`);
    await p.context().close();
  }
  {
    const p = await newPage({ width: 1366, height: 768 });
    await tab(p, "budget");
    await p.click("[data-action=bdAdd]");
    await p.waitForSelector("dialog[open] .bd-form");
    const s = await p.evaluate(() => { const f = document.querySelector("dialog[open] form"); return { scrolls: f.scrollHeight > f.clientHeight, ok: document.querySelector("dialog[open] button[value=ok]").getBoundingClientRect(), cancel: document.querySelector("dialog[open] button[data-close]").getBoundingClientRect() }; });
    ok(s.ok.bottom <= 768 && s.ok.top >= 0 && s.cancel.bottom <= 768, `Cancel/Save row is in view on a 1366x768 laptop (Save bottom ${Math.round(s.ok.bottom)}, form scrolls: ${s.scrolls})`);
    await p.evaluate(() => { const f = document.querySelector("dialog[open] form"); f.scrollTop = f.scrollHeight; });
    const e = await rect(p, "dialog[open] button[value=ok]");
    ok(e.b <= 768 && e.t >= 0, `and still in view when the form is scrolled to the end (Save ${Math.round(e.t)}..${Math.round(e.b)})`);
    await p.context().close();
  }

  /* 6: selected "Which day" chip is readable, light and dark */
  for (const scheme of ["light", "dark"]) {
    const p = await newPage({ width: 390, height: 800 }, { scheme });
    await tab(p, "budget");
    await p.click("[data-action=bdAdd]");
    await p.waitForSelector("dialog[open] .bd-days input:checked + span");
    const c = await contrast(p, "dialog[open] .bd-days input:checked + span");
    ok(c >= 4.5, `selected Which day chip contrast ${c} >= 4.5 (${scheme})`);
    await p.context().close();
  }

  /* 7, 20: day strip */
  for (const scheme of ["light", "dark"]) {
    const p = await newPage({ width: 360, height: 800 }, { scheme });
    await p.waitForSelector(".dchip.on .wxs");
    for (const sel of [".dchip.on .wxs", ".dchip.on small", ".dchip.on span"]) { const c = await contrast(p, sel); ok(c >= 4.5, `selected day chip ${sel} contrast ${c} >= 4.5 (${scheme})`); }
    if (scheme === "light") {
      const fs = await p.evaluate(() => [".dchip small", ".dchip span", ".dchip .wxs", ".tabs-bar .t-l", ".tag", ".date-tile small"].map((s) => [s, parseFloat(getComputedStyle(document.querySelector(s) || document.body).fontSize)]));
      ok(fs.every(([, f]) => f >= 12), "day strip, tab labels, tags and date tile text are at least 12px: " + fs.map((x) => x.join("=")).join(" "));
      const chips = await p.evaluate(() => [...document.querySelectorAll(".dchip")].slice(0, 5).map((e) => { const r = e.getBoundingClientRect(); return { w: Math.round(r.width), over: [...e.children].some((k) => k.scrollWidth > k.clientWidth + 1 && getComputedStyle(k).overflow === "visible") }; }));
      ok(chips.every((c) => c.w <= 66) && chips.length === 5 && !chips.some((c) => c.over), "5 chips still fit at 360px: widths " + chips.map((c) => c.w).join(","));
      const total = await p.evaluate(() => { const n = document.querySelector(".dstrip"); return n ? [...n.querySelectorAll(".dchip")].slice(0, 5).reduce((s, e) => s + e.getBoundingClientRect().width, 0) : 0; });
      ok(total > 0 && total <= 360, "five chips together fit the screen width (" + Math.round(total) + "px)");
    }
    await p.context().close();
  }

  /* 2, 16, 17: bookings and documents */
  for (const [w, h] of [[390, 844], [1366, 768]]) {
    const p = await newPage({ width: w, height: h });
    await tab(p, "docs");
    const a = await rect(p, ".bk-card[data-id=b2] [data-action=docAdd]"), s = await rect(p, ".bk-card[data-id=b2] [data-action=bkStay]");
    ok(a && s && !hit(a, s), `Add document and Set staying in do not overlap at ${w}px (docAdd x ${Math.round(a?.l)}..${Math.round(a?.r)}, bkStay x ${Math.round(s?.l)}..${Math.round(s?.r)})`);
    ok(a.w > 100, `Add document keeps its label at ${w}px (${Math.round(a.w)}px wide)`);
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scroll on Bookings at ${w}px`);
    const card = await p.textContent(".bk-card[data-id=b1]");
    ok(/₹42,000/.test(card) && !/INR 42,000/.test(card), "booking card shows the cost as ₹42,000");
    if (w === 390) {
      for (const sel of ["[data-action=docAdd]", "[data-action=bkEmail]", "[data-action=bkNew]", "[data-action=bkEdit]", "[data-action=bkStay]", "[data-action=bkCopy]", "[data-action=docFilter]"]) {
        const r = await rect(p, ".tab-body " + sel);
        ok(r && r.h >= 43.5, `touch target ${sel} is ${r ? Math.round(r.h) : "missing"}px tall (>= 44)`);
      }
    }
    await p.context().close();
  }

  /* 16: plan screen touch targets, 17, 18: itinerary */
  {
    const p = await newPage({ width: 390, height: 844 });
    await tab(p, "plan");
    for (const sel of ["[data-action=mapDay]", "[data-action=editDay].day-more"]) {
      const r = await rect(p, ".tab-body " + sel);
      ok(r && r.h >= 43.5, `touch target ${sel} is ${r ? Math.round(r.h) : "missing"}px tall (>= 44)`);
    }
    const leg = await p.evaluate(() => { const e = document.querySelector("[data-action=openLeg]"); const r = e.getBoundingClientRect(), q = getComputedStyle(e, "::before"); return { h: r.height + parseFloat(q.top) * -1 + parseFloat(q.bottom) * -1, before: q.content }; });
    ok(leg.h >= 44, `a travel row has a ${Math.round(leg.h)}px hit area`);
    const times = await p.evaluate(() => window.__tripCtx.schedule(window.__tripCtx.S.trip.days[0].id).map((s) => ({ auto: s.auto, start: s.start })));
    ok(times.filter((t) => t.auto).every((t) => t.start % 5 === 0) && times.some((t) => t.auto), "estimated start times land on 5 minutes: " + times.map((t) => t.start).join(","));
    ok(times[0].start === 540, "a time typed by the user is kept exactly (09:00)");
    await tab(p, "itinerary");
    const doc = await p.textContent("#itinDoc");
    ok(/₹3,00,000/.test(doc) && !/₹300,000/.test(doc), "Itinerary shows the budget as ₹3,00,000");
    const stamps = [...doc.matchAll(/(\d\d):(\d\d)–(\d\d):(\d\d)/g)].filter((m) => !/^(09:00|08:30)$/.test(m[1] + ":" + m[2]));
    ok(stamps.length > 0 && stamps.every((m) => +m[2] % 5 === 0), "itinerary start times are on 5 minutes: " + stamps.map((m) => m[0]).join(" "));
    await p.context().close();
  }

  /* 5: one Things to check number */
  {
    const p = await newPage({ width: 390, height: 844 });
    await p.evaluate(() => { const c = window.__tripCtx; c.S.tab = "trip"; c.render(); });
    await p.waitForSelector(".hub-list");
    const badge = Number((await p.textContent(".tabs-bar [data-tab=trip] .count").catch(() => "0")) || 0);
    const pending = await p.evaluate(() => window.__tripCtx.pendingChanges?.() || 0);
    const rowTxt = await p.textContent(".hub-list [data-action=ask]");
    await p.click(".hub-list [data-action=ask]");
    await p.waitForSelector(".ask-screen #ask-checks");
    const cards = await p.$$eval(".ask-screen .sug", (e) => e.length);
    const head = Number((await p.textContent("#ask-checks h3 .count").catch(() => "0")) || 0);
    ok(cards > 0, `Things to check lists ${cards} cards`);
    ok(head === cards, `heading count ${head} = cards ${cards}`);
    ok(badge - pending === cards, `tab badge ${badge} (minus ${pending} pending changes) = cards ${cards}`);
    ok(new RegExp(`^\\s*${cards}\\b`).test(rowTxt.replace(/Things to check/, "").trim()) || rowTxt.includes(`${cards} thing`), `hub row says the same number: ${rowTxt.replace(/\s+/g, " ").trim()}`);
    await p.click(".ask-screen [data-action=dismissSug]");
    await p.waitForTimeout(300);
    const cards2 = await p.$$eval(".ask-screen .sug", (e) => e.length);
    ok(cards2 === cards - 1 && Number(await p.textContent("#ask-checks h3 .count").catch(() => "0")) === cards2 || (cards2 === 0 && cards === 1), `dismissing one card leaves ${cards2}`);
    await p.context().close();
  }

  /* 3: Map tab with the list on, 390px */
  {
    const p = await newPage({ width: 390, height: 844 });
    await tab(p, "map");
    await p.waitForSelector(".mp-host .leaflet-container", { timeout: 8000 });
    await p.click("[data-action=mapList]");
    await p.waitForSelector(".mp-list .mp-row");
    await p.waitForTimeout(300);
    const wide = await p.evaluate(() => [...document.querySelectorAll(".mp, .mp *")].filter((e) => !e.closest(".leaflet-container") || e.classList.contains("leaflet-container")).filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 0.5 || r.left < -0.5) && !e.closest(".mp-chips .chip"); }).map((e) => `${e.tagName}.${String(e.className).slice(0, 20)} ${Math.round(e.getBoundingClientRect().left)}..${Math.round(e.getBoundingClientRect().right)}`));
    ok(wide.length === 0, "with the list on, nothing in the Map tab is wider than the 390px screen" + (wide.length ? ": " + wide.slice(0, 5).join("; ") : ""));
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways page scroll on the Map tab");
    const chips = await p.evaluate(() => { const e = document.querySelector(".mp-chips"); const r = e.getBoundingClientRect(); return { w: r.width, scrolls: e.scrollWidth > e.clientWidth }; });
    ok(chips.w <= 390 && chips.scrolls, `day chips row is ${Math.round(chips.w)}px and scrolls inside itself`);
    await p.evaluate(() => document.querySelector(".mp-pin:not(.idea)")?.click());
    await p.waitForSelector(".leaflet-popup-content", { timeout: 4000 }).catch(() => {});
    await p.waitForTimeout(900);
    const pop = await p.evaluate(() => { const e = document.querySelector(".leaflet-popup-content-wrapper"), m = document.querySelector(".mp-host"); if (!e) return null; const r = e.getBoundingClientRect(), h = m.getBoundingClientRect(); return { l: r.left - h.left, r: h.right - r.right }; });
    ok(pop && pop.l >= -0.5 && pop.r >= -0.5, "the pin popup stays inside the map" + (pop ? ` (margins ${Math.round(pop.l)}, ${Math.round(pop.r)})` : " (no popup opened)"));
    await p.context().close();
  }

  /* 4: service worker caches Leaflet */
  {
    const sw = readFileSync(join(root, "sw.js"), "utf8");
    ok(/const CDN_HOSTS = \[[^\]]*https:\/\/unpkg\.com\/leaflet@1\.9\.4\/dist\/|const LEAF = "https:\/\/unpkg\.com\/leaflet@1\.9\.4\/dist\/"/.test(sw) && /CDN_HOSTS = \[[^\]]*LEAF/.test(sw), "sw.js handles unpkg leaflet@1.9.4 cache-first");
    ok(/leaflet\.js/.test(sw) && /leaflet\.css/.test(sw) && /LEAFLET\.map/.test(sw), "sw.js pre-caches leaflet.js and leaflet.css on install");
    ok(/const CACHE = "trips-shell-v72"/.test(sw), "CACHE is trips-shell-v72");
  }
} catch (e) {
  fails++;
  console.log("  FAIL exception:", e.stack || e.message);
}
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await b.close();
srv.kill();
console.log(fails ? `\n${fails} failure(s)` : "\nAll fix-pack checks passed");
process.exit(fails ? 1 : 0);
