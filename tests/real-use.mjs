// Real-use fixes, Group B: assistant buttons on every empty day and in the day dialog, empty-day map view, one Things to check number,
// grouped checks, a placeholder that fits 360 px, no "Kit" in search text, a laptop side panel you can scroll to the end.
// Demo mode, a part-planned Italy trip (10 days, 81 ideas, one day planned). Run: node tests/real-use.mjs
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-realuse-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 9500 + Math.floor(Math.random() * 300);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const LEAF = "/tmp/claude-0/fbt/node_modules/leaflet/dist/";
if (!existsSync(LEAF + "leaflet.js")) {
  console.error(`tests/real-use.mjs needs Leaflet in ${LEAF}\nInstall it with:  mkdir -p /tmp/claude-0/fbt && cd /tmp/claude-0/fbt && npm i leaflet@1.9.4`);
  srv.kill();
  process.exit(1);
}
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGN48e4RAAV6ArmMu8CWAAAAAElFTkSuQmCC", "base64");
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const b = await chromium.launch();
const errors = [];
const PLACES = { Rome: [41.9, 12.49], Florence: [43.77, 11.25], Venice: [45.44, 12.33], Siena: [43.32, 11.33], Amalfi: [40.63, 14.6] };

async function newPage(viewport, { place = false } = {}) {
  const mobile = viewport.width < 700;
  const c = await b.newContext({ viewport, isMobile: mobile, hasTouch: mobile, locale: "en-IN", timezoneId: "Asia/Kolkata" });
  const p = await c.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await c.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 200, contentType: "text/plain", body: "" }));
  await c.route("https://unpkg.com/leaflet@1.9.4/dist/**", (r) => {
    const f = LEAF + new URL(r.request().url()).pathname.split("/dist/")[1];
    return existsSync(f) ? r.fulfill({ status: 200, contentType: f.endsWith(".css") ? "text/css" : f.endsWith(".png") ? "image/png" : "application/javascript", body: readFileSync(f) }) : r.fulfill({ status: 404, body: "" });
  });
  await c.route("https://tile.openstreetmap.org/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  await c.addInitScript(() => { window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; }; });
  await p.goto(`http://127.0.0.1:${PORT}/`);
  await p.fill("#demoName", "Akash");
  await p.click("[data-action=signin]");
  await p.click("[data-action=newTrip]");
  await p.fill("[name=name]", "Italy");
  await p.fill("[name=destination]", "Italy");
  await p.fill("[name=numDays]", "10");
  await p.fill("[name=startDate]", "2027-04-10").catch(() => {});
  await p.click("#modalForm button[value=ok]");
  await p.waitForSelector(".tab-body");
  await p.evaluate(async ({ PLACES, place }) => {
    const c = window.__tripCtx, S = c.S;
    S.aiUser = true; // demo accounts are not AI users; Gemini and Claude are for S.aiUser only
    await S.store.updateTrip(S.tripId, { budget: 400000, members: [S.me.email, "sanj@example.com"], memberNames: { [S.me.email]: "Akash", "sanj@example.com": "Sanj" }, currency: "INR",
      ...(place ? { place: { name: "Italy", lat: 42.5, lng: 12.5 } } : {}),
      bookings: [{ id: "b2", kind: "hotel", title: "Hotel Artemide Rome", start: "2027-04-10T14:00", end: "2027-04-13T11:00", address: "Via Nazionale 22, Rome" }] });
    const d = S.trip.days, names = Object.keys(PLACES), cats = ["sight", "food", "activity", "shopping", "sight", "food", "stay"];
    for (let i = 0; i < 81; i++) {
      const city = names[i % names.length], [la, ln] = PLACES[city], cat = cats[i % cats.length];
      await S.store.addItem(S.tripId, { title: `${city} ${cat} idea ${i + 1}`, description: "", image: "", siteName: "", location: city, url: "", category: cat, durationMin: 90, cost: 0, mustDo: i % 11 === 0, addedBy: S.me.email, addedByName: "Akash", addedAt: Date.now() - i * 3600e3, dayId: null, order: i, time: "", lat: la + ((i * 37) % 20) / 400, lng: ln + ((i * 53) % 20) / 400 });
    }
    const add = (k, order, x) => S.store.addItem(S.tripId, { description: "", image: "", siteName: "", location: "Rome", url: "", category: "sight", durationMin: 90, cost: 0, mustDo: false, addedBy: S.me.email, addedByName: "Akash", addedAt: Date.now(), dayId: d[k].id, order, time: "", lat: 41.9 + order / 50, lng: 12.5 + order / 50, ...x });
    await add(1, 1, { title: "Colosseum & Roman Forum", time: "09:00" });
    await add(1, 2, { title: "Pizzarium Bonci", category: "food" });
    c.render();
  }, { PLACES, place });
  await p.waitForTimeout(500);
  if (place) { // the app loads the destination (and writes place) after a trip is made: wait for that, then give the place a position
    await p.waitForFunction(() => { const S = window.__tripCtx.S; return S.trip.place?.for === "Italy" && !S.destBusy; }, null, { timeout: 15000 });
    await p.evaluate(async () => { const S = window.__tripCtx.S; await S.store.updateTrip(S.tripId, { place: { ...S.trip.place, lat: 42.5, lng: 12.5 } }); });
    await p.waitForTimeout(500);
  }
  return p;
}
const goDay = async (p, i) => { await p.evaluate((i) => { const c = window.__tripCtx; c.S.tab = "plan"; c.S.planAll = false; c.S.stripDay = i; c.render(); }, i); await p.waitForTimeout(400); };
// Leaflet instances live inside map.js; map.js exposes them for tests as window.__tripMaps.
const mapView = (p, which) => p.evaluate((which) => { const m = window.__tripMaps?.[which]?.(); if (!m) return null; const c = m.getCenter(); return { lat: c.lat, lng: c.lng, zoom: m.getZoom() }; }, which);
const near = (v, lat, lng, r) => v && Math.abs(v.lat - lat) < r && Math.abs(v.lng - lng) < r;

try {
  console.log("B1 assistant buttons on every empty day, and in the day dialog");
  const p = await newPage({ width: 390, height: 844 });
  await goDay(p, 0);
  const t0 = await p.evaluate(() => document.querySelector(".day-empty")?.textContent || "");
  ok(/Open Gemini/.test(t0) && /Open Claude/.test(t0), "Day 1 is empty and Day 2 has stops: Open Gemini and Open Claude still show");
  await p.click(".day-empty [data-action=openAssistant][data-to=claude]");
  let opened = await p.evaluate(() => window.__opened.slice());
  ok(opened.length === 1 && /claude\.ai\/new\?q=/.test(opened[0]) && decodeURIComponent(opened[0]).includes('"Italy"') && /Day 1/.test(decodeURIComponent(opened[0])), "Open Claude carries the trip message for Day 1");
  await goDay(p, 1);
  ok(!(await p.$(".day-empty")), "the planned day shows no empty box");
  await p.click(".day-more");
  await p.waitForSelector("#modalForm [data-action=openAssistant]");
  const dlg = await p.evaluate(() => [...document.querySelectorAll("#modalForm [data-action=openAssistant]")].map((x) => x.textContent.trim()));
  ok(dlg.join("|") === "Plan this day with Gemini|Plan this day with Claude", "the day ⋯ dialog offers Gemini and Claude on a planned day: " + dlg.join("|"));
  await p.click("#modalForm [data-action=openAssistant][data-to=claude]");
  opened = await p.evaluate(() => window.__opened.slice());
  ok(opened.length === 2 && /Day 2/.test(decodeURIComponent(opened[1])), "the dialog button opens Claude with the Day 2 message");
  await p.keyboard.press("Escape");

  console.log("B3 / B4 one number, grouped cards");
  await goDay(p, 0);
  const counts = await p.evaluate(() => ({ badge: Number([...document.querySelectorAll(".tabs button, .tabs-desk button")].find((x) => /Trip/.test(x.textContent))?.querySelector(".count")?.textContent || 0), banner: Number((document.querySelector(".asst .checks .ar-t")?.textContent.match(/\d+/) || [])[0] || 0) }));
  await p.click(".asst .checks > summary");
  await p.click(".asst .checks [data-action=ask]");
  await p.waitForSelector(".ask-screen");
  const shown = await p.evaluate(() => ({ n: Number(document.querySelector("#ask-checks h3 .count")?.textContent || 0), titles: [...document.querySelectorAll(".ask-screen .sug-title")].map((x) => x.textContent) }));
  const titles = shown.titles;
  counts.list = shown.n;
  ok(counts.banner === counts.list && counts.list > 0, `Plan banner (${counts.banner}) equals the Things to check count (${counts.list})`);
  ok(counts.badge === counts.list && titles.length === counts.list, `Trip badge (${counts.badge}) and the cards on the screen (${titles.length}) agree`);
  ok(titles.filter((x) => /is empty/.test(x)).length === 0 && titles.some((x) => /^9 days are empty$/.test(x)), "empty days are one card: 9 days are empty");
  const must = titles.filter((x) => /must-do/.test(x));
  ok(must.length === 1 && /must-dos not on a day yet$/.test(must[0]), "must-dos are one card: " + must[0]);
  ok(counts.list < 15, "the list is short now: " + counts.list);
  const card = await p.evaluate(() => [...document.querySelectorAll(".ask-screen .sug")].find((x) => /days are empty/.test(x.textContent))?.textContent || "");
  ok(/Day 1 is empty/.test(card) && /Day 10 is empty/.test(card), "the grouped card lists every empty day");
  const before = await p.evaluate(() => document.querySelectorAll(".ask-screen .sug").length);
  await p.evaluate(() => [...document.querySelectorAll(".ask-screen .sug")].find((x) => /days are empty/.test(x.textContent)).querySelector("[data-action=dismissSug]").click());
  await p.waitForTimeout(300);
  ok((await p.evaluate(() => document.querySelectorAll(".ask-screen .sug").length)) === before - 1, "one Dismiss clears the whole group");
  await p.evaluate(() => window.__tripCtx.S.askOpen = false);

  console.log("B5 placeholder");
  await p.setViewportSize({ width: 360, height: 740 });
  await goDay(p, 0);
  const ph = await p.evaluate(() => { const i = document.querySelector(".day-add input[name=q]"); const c = document.createElement("canvas").getContext("2d"); const cs = getComputedStyle(i); c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; return { text: i.placeholder, inner: i.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), need: c.measureText(i.placeholder).width }; });
  ok(ph.need <= ph.inner, `the placeholder "${ph.text}" fits at 360 px (${Math.round(ph.need)} of ${Math.round(ph.inner)} px)`);

  console.log("B6 search text");
  await p.click("[data-action=search]");
  const empty = await p.evaluate(() => document.querySelector(".srch-res .empty")?.textContent || "");
  ok(/Bookings/.test(empty) && !/Kit/.test(empty), "the search empty-state does not name Kit: " + empty);
  await p.fill("#srchQ", "Vatican zzz");
  await p.keyboard.press("Escape");
  await p.close();

  console.log("B2 empty-day map: centred on the stay, else the trip place, else the trip's stops");
  for (const place of [false, true]) {
    const q = await newPage({ width: 1366, height: 768 }, { place });
    await goDay(q, 3); // Day 4, empty: no base and no hotel booked for that date
    await q.waitForSelector("#sideMap .leaflet-container", { timeout: 8000 });
    await q.waitForTimeout(700);
    const mini = await mapView(q, "mini");
    if (place) ok(near(mini, 42.5, 12.5, 0.01) && mini.zoom >= 8, `side map, no stay: centred on the trip place, zoom ${mini?.zoom}`);
    else ok(mini && mini.zoom >= 4 && near(mini, 42.5, 12.5, 4), `side map, no stay and no place: fits the trip's stops, centre ${mini && mini.lat.toFixed(1)},${mini && mini.lng.toFixed(1)} zoom ${mini?.zoom}`);
    await goDay(q, 0); // Day 1: the Rome hotel is booked for this date
    await q.waitForTimeout(700);
    const stay = await mapView(q, "mini");
    ok(near(stay, 41.9, 12.5, 0.6) && stay.zoom >= 9, `side map, Day 1: fits the Rome stay, centre ${stay && stay.lat.toFixed(2)},${stay && stay.lng.toFixed(2)} zoom ${stay?.zoom}`);
    ok(await q.evaluate(() => /Pins show up here/.test(document.querySelector("#sideMap")?.textContent || "")), "the side map keeps its note for an empty day");
    // the Map tab, day chip
    await q.evaluate(() => { const c = window.__tripCtx; c.S.tab = "map"; c.render(); });
    await q.waitForSelector("#mapHost .leaflet-container", { timeout: 8000 });
    await q.click(".mp-chips [data-id='0']");
    await q.waitForTimeout(700);
    const main = await mapView(q, "main");
    ok(near(main, 41.9, 12.5, 0.6) && main.zoom >= 9, `Map tab, Day 1 chip: fits the stay, zoom ${main?.zoom}`);
    await q.click(".mp-chips [data-id='5']");
    await q.waitForTimeout(700);
    const m5 = await mapView(q, "main");
    ok(m5 && m5.zoom >= 5 && (place ? near(m5, 42.5, 12.5, 0.01) : near(m5, 42.5, 12.5, 4)), `Map tab, empty Day 6: not the world view (zoom ${m5?.zoom})`);
    ok(await q.evaluate(() => /Nothing on the map for this day yet/.test(document.querySelector(".mp-bar")?.textContent || "")), "the note stays: Nothing on the map for this day yet");
    if (!place) {
      console.log("B7 laptop side panel");
      await goDay(q, 0);
      const side = await q.evaluate(() => { const s = document.querySelector(".side"); const l0 = [...s.querySelectorAll(".link")].find((x) => /See all ideas/.test(x.textContent)).getBoundingClientRect().bottom; const fit = l0 <= s.getBoundingClientRect().bottom + 1; s.scrollTop = s.scrollHeight; const l = [...s.querySelectorAll(".link")].find((x) => /See all ideas/.test(x.textContent)).getBoundingClientRect(); const r = s.getBoundingClientRect(); return { linkBottom: l.bottom, panelBottom: r.bottom, vh: innerHeight, fit }; });
      ok(side.linkBottom <= side.panelBottom + 1 && side.linkBottom <= side.vh, `"See all ideas" is fully visible after scrolling the panel (${Math.round(side.linkBottom)} of ${side.vh})`);
      ok(side.fit, "at 1366x768 the whole panel fits without scrolling");
      ok(side.panelBottom <= side.vh, `the panel ends inside the window (${Math.round(side.panelBottom)} of ${side.vh})`);
    }
    await q.close();
  }
} catch (e) {
  fails++;
  console.log("  FAIL exception: " + e.stack);
}
srv.kill();
await b.close();
console.log(errors.length ? "page errors: " + errors.join(" | ") : "no page errors");
console.log(fails ? `\n${fails} FAILED` : "\nALL OK");
process.exit(fails ? 1 : 0);
