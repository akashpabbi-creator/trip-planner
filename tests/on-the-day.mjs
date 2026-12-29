// Job A, "On the day": bookings in time order with tap-to-copy refs, Pass and Airport chips, one-line rain pill, Show driver big,
// sunset divider, Closed-day badge, Share this day, collapsed phone route map. Run: node tests/on-the-day.mjs
// Leaflet is served from /tmp/claude-0/fbt like tests/map.mjs.
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-otd-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 9090 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const LEAF = "/tmp/claude-0/fbt/node_modules/leaflet/dist/";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGN48e4RAAV6ArmMu8CWAAAAAElFTkSuQmCC", "base64");
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const b = await chromium.launch();
const errors = [];
const calls = { leaflet: 0 };
let leafOn = true;
try {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, permissions: ["clipboard-read", "clipboard-write"] });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await p.route("https://unpkg.com/leaflet@1.9.4/dist/**", (r) => {
    calls.leaflet++;
    if (!leafOn) return r.abort();
    const f = LEAF + new URL(r.request().url()).pathname.split("/dist/")[1];
    return existsSync(f) ? r.fulfill({ status: 200, contentType: f.endsWith(".css") ? "text/css" : f.endsWith(".png") ? "image/png" : "application/javascript", body: readFileSync(f) }) : r.fulfill({ status: 404, body: "" });
  });
  await p.route("https://tile.openstreetmap.org/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  await p.goto(`http://127.0.0.1:${PORT}/?today=2026-11-09&now=11:00`); // 2026-11-09 is a Monday
  await p.fill("#demoName", "Akash");
  await p.click("[data-action=signin]");
  await p.click("[data-action=newTrip]");
  await p.fill("[name=name]", "Rome");
  await p.fill("[name=destination]", "Rome");
  await p.fill("[name=startDate]", "2026-11-09");
  await p.fill("[name=numDays]", "2");
  await p.click("#modalForm button[value=ok]");
  await p.waitForSelector(".tab-body");
  await p.waitForTimeout(1500);
  const C = (fn, arg) => p.evaluate(fn, arg);
  await C(async () => {
    const c = window.__tripCtx, S = c.S;
    await S.store.updateTrip(S.tripId, { place: { ...S.trip.place, lat: 41.9, lng: 12.5 } });
    const d0 = S.trip.days[0].id;
    const mk = (o) => S.store.addItem(S.tripId, { title: "x", category: "sight", dayId: d0, order: 1, time: "", durationMin: 60, cost: 0, lat: 41.9, lng: 12.48, addedBy: S.me.email, addedAt: Date.now(), ...o });
    const col = await mk({ title: "Colosseum", order: 1, time: "09:00", notes: "Hours: 9-19 · Closed Mondays" });
    await mk({ title: "Pizzarium", category: "food", order: 2, time: "11:30", lat: 41.91, lng: 12.45 });
    await mk({ title: "Pincio Terrace", order: 3, time: "17:30", lat: 41.91, lng: 12.48, notes: "Closed Tuesdays" });
    await S.store.updateTrip(S.tripId, {
      weather: { kind: "forecast", for: "2026-11-09|2", fetchedAt: Date.now(), days: [{ max: 18, min: 9, sunset: "16:48", sunrise: "06:50", icon: "sun" }, { max: 18, min: 9, icon: "sun" }] },
      bookings: [
        { id: "bk1", kind: "flight", title: "AZ 203 · FCO → DEL", ref: "AZ9K42", start: "2026-11-09T13:00", end: "2026-11-09T14:00", from: "FCO", to: "DEL", docs: [{ id: "doc1", title: "Boarding pass", mime: "application/pdf" }] },
        { id: "bk2", kind: "flight", title: "AZ 210 · DEL → FCO", ref: "ZZ1", start: "2026-11-09T18:40", from: "DEL", to: "FCO" },
        { id: "bk4", kind: "tickets", title: "Colosseum entry", ref: "COL88", start: "2026-11-09T09:00", itemId: S.items.find((x) => x.title === "Colosseum").id, docs: [{ id: "doc2", title: "Entry ticket" }] },
        { id: "bk3", kind: "hotel", title: "Hotel Roma", ref: "H77", start: "2026-11-09T14:00", end: "2026-11-11T11:00", address: "Via Roma 1" },
      ],
    });
    S.scrollToday = true; S.tab = "plan"; S.planAll = false; c.render();
  });
  await p.waitForTimeout(2500); // the app's own (blocked) weather lookup finishes first, then ours stays
  await C(async () => { const c = window.__tripCtx, S = c.S; await S.store.updateTrip(S.tripId, { weather: { kind: "forecast", for: "2026-11-09|2", fetchedAt: Date.now(), days: [{ max: 18, min: 9, sunset: "16:48", sunrise: "06:50", icon: "sun" }, { max: 18, min: 9, icon: "sun" }] } }); c.render(); });
  await p.waitForTimeout(500);
  const order = () => C(() => [...document.querySelectorAll(".tl > .stop, .tl > .sun-div")].map((e) => e.classList.contains("sun-div") ? "SUN" : e.classList.contains("bkd-row") ? "BK:" + e.querySelector(".bk-tx b").textContent.slice(0, 6) : e.querySelector(".c-title")?.textContent));
  const txt = async (sel) => ((await p.textContent(sel).catch(() => "")) || "").replace(/\s+/g, " ");

  console.log("bookings in time order");
  const o = await order();
  console.log("   ", o.join(" | "));
  ok(o.join("|") === "Colosseum|Pizzarium|BK:AZ 203|BK:Hotel |SUN|Pincio Terrace|BK:AZ 210", "stops and bookings sit in one time order, sunset (16:48) before the 17:30 stop: " + o.join("|"));
  ok(!/Booked for today|AZ9K42/.test(await txt("#todayCard")), "the Today card no longer repeats the bookings");
  ok((await C(() => document.querySelector(".bkd-row .bk-ref")?.textContent)) === "AZ9K42", "the reference is a chip");
  ok(!!(await p.$(".bkd-row .bk-chip[data-action=docOpen]")), "a Pass chip opens the attached document");
  const air = await p.$eval(".bkd-row a.bk-chip", (a) => a.textContent.trim() + " " + a.href);
  ok(/^Airport .*FCO%20airport|^Airport .*FCO\+airport/.test(air), "an Airport chip gives directions: " + air.slice(0, 90));
  ok(!!(await p.$(".bkd-row .bk-trow[data-action=bkView]")), "the row still opens the booking");
  await p.click(".bkd-row .bk-ref");
  await p.waitForTimeout(300);
  ok((await C(() => navigator.clipboard.readText())) === "AZ9K42" && /Copied ref AZ9K42/.test(await txt("#toast")), "tap copies the reference and says so");

  const linked = await C(() => [...document.querySelectorAll(".stop-row")].find((r) => /Colosseum/.test(r.textContent)).querySelector(".bk-chips")?.textContent.replace(/\s+/g, " ") || "");
  ok(/COL88/.test(linked) && /Pass/.test(linked), "a booking linked to a stop shows its reference and pass on the stop's row: " + linked);
  await p.click(".stop-row .bk-ref");
  await p.waitForTimeout(300);
  ok((await C(() => navigator.clipboard.readText())) === "COL88" && !(await C(() => !!document.querySelector(".ssheet"))), "tapping it copies and does not open the stop");

  console.log("sunset divider");
  ok(/Sunset 16:48/.test(await txt(".sun-div")), "divider reads Sunset 16:48");
  await p.click(".dchip[data-i='1']");
  ok(!(await p.$(".sun-div")), "no divider on a day without a sunset time");
  await p.click(".dchip[data-i='0']");

  console.log("closed badge (day 1 is a Monday)");
  const tags = await C(() => [...document.querySelectorAll(".stop-row")].map((r) => r.querySelector(".c-title").textContent + ":" + [...r.querySelectorAll(".tag.clash")].map((t) => t.textContent).join(",")));
  ok(tags.includes("Colosseum:Closed Mon") && tags.includes("Pincio Terrace:") && !tags.some((t) => /Pizzarium:./.test(t)), "only the stop closed on Monday is flagged: " + tags.join(" | "));
  await C(() => { window.__tripCtx.S.stripDay = 1; window.__tripCtx.render(); });
  const pl = await C(async () => { const c = window.__tripCtx; const it = c.S.items.find((x) => x.title === "Pincio Terrace"); await c.S.store.updateItem(c.S.tripId, it.id, { dayId: c.S.trip.days[1].id }); });
  await p.waitForTimeout(400);
  ok((await C(() => [...document.querySelectorAll(".stop-row .tag.clash")].map((t) => t.textContent).join())) === "Closed Tue", "moved to Tuesday it shows Closed Tue");
  await C(async () => { const c = window.__tripCtx; const it = c.S.items.find((x) => x.title === "Pincio Terrace"); await c.S.store.updateItem(c.S.tripId, it.id, { dayId: c.S.trip.days[0].id }); c.S.stripDay = 0; c.render(); });
  await p.waitForTimeout(400);

  console.log("show driver big");
  await C(() => { window.__tripCtx.S.stripDay = 0; window.__tripCtx.render(); });
  await p.waitForSelector("#todayCard [data-action=todayBig]");
  await p.click("#todayCard [data-action=todayBig]");
  await p.waitForSelector(".tc-bigcard");
  const big = await txt(".tc-bigcard");
  ok(/Pizzarium/.test(big) && /Rome/.test(big), "big card shows the next stop and its address: " + big.slice(0, 80));
  const fs = await C(() => parseFloat(getComputedStyle(document.querySelector(".tc-bigt")).fontSize));
  ok(fs >= 30, "title is large: " + fs + "px");
  await p.click("#tcBigCopy");
  ok(/Pizzarium/.test(await C(() => navigator.clipboard.readText())), "Copy puts the name and address on the clipboard");
  await p.click(".tc-bigcard [data-close]");
  ok(!(await C(() => document.getElementById("modal").open)), "Done closes it");

  console.log("share this day");
  await C(() => { window.__shared = null; navigator.share = async (d) => { window.__shared = d; }; });
  await p.click("[data-action=dayShare]");
  await p.waitForTimeout(300);
  const sh = await C(() => window.__shared?.text || "");
  ok(/^Day 1/.test(sh) && /9:00 {2}Colosseum/.test(sh) && /ref AZ9K42/.test(sh) && /Colosseum.* · ref COL88/.test(sh) && /Staying at Hotel Roma, Via Roma 1/.test(sh) && /Route: https:\/\/www\.google\.com\/maps\/dir/.test(sh), "share sheet gets the day as text: " + sh.replace(/\n/g, " / ").slice(0, 160));
  ok(sh.indexOf("Colosseum") < sh.indexOf("Pizzarium") && sh.indexOf("Pizzarium") < sh.indexOf("AZ 203"), "stops and bookings are in time order in the text");
  await C(() => { navigator.share = undefined; });
  await p.click("[data-action=dayShare]");
  await p.waitForTimeout(300);
  ok(/^Day 1/.test(await C(() => navigator.clipboard.readText())), "no share sheet: the text is copied");

  console.log("mini route map");
  const row = await txt(".mini-route");
  ok(/Day 1 route map \(3 stops · ~\d/.test(row) && /Show/.test(row), "collapsed row: " + row);
  ok(!(await p.$("#sideMap")) && calls.leaflet === 0 && !(await p.$(".leaflet-container")), "closed: no map and no map library requested");
  leafOn = false;
  await p.click(".mini-route");
  await p.waitForFunction(() => /not available/.test(document.querySelector(".mini-map")?.textContent || ""));
  ok(true, "library fails: the row says the map is not available");
  leafOn = true;
  await p.click(".mini-route"); // Hide
  await p.click(".mini-route"); // Show again: tries the library again
  await p.waitForSelector(".mini-map .leaflet-container");
  ok(calls.leaflet >= 2, "opening again retries and loads the map library");
  ok(await C(() => !window.__tripMaps.mini().dragging.enabled()), "one-finger dragging is off on the phone route map");
  ok((await C(() => document.querySelectorAll(".mini-map .mp-pin").length)) === 3, "three numbered pins");
  ok(/Hide/.test(await txt(".mini-route")), "button now says Hide");
  await p.click(".mini-route");
  ok(!(await p.$("#sideMap")), "Hide closes it");

  console.log("a failed library also retries when the phone is back online");
  await p.click(".mini-route"); // Hide
  leafOn = false;
  await p.reload();
  await p.waitForSelector(".mini-route");
  await p.click(".mini-route");
  await p.waitForFunction(() => /not available/.test(document.querySelector(".mini-map")?.textContent || ""));
  leafOn = true;
  await p.evaluate(() => window.dispatchEvent(new Event("online")));
  await p.waitForSelector(".mini-map .leaflet-container", { timeout: 8000 });
  ok(true, "back online: the map loads without reopening the row");

  console.log("wide screens keep the side map, not the phone row");
  await p.setViewportSize({ width: 1200, height: 800 });
  await p.waitForTimeout(500);
  ok(!(await p.$(".mini-route")) && !!(await p.$("aside #sideMap")), "laptop: side map only");

  if (errors.length) { fails++; console.log("  FAIL page errors:", errors.join(" | ")); }
} finally {
  await b.close();
  srv.kill();
}
console.log(fails ? `\n${fails} failure(s)` : "\nAll On-the-day checks passed");
process.exit(fails ? 1 : 0);
