// Job B "Quick wins": Ideas heart + "+ Day", compact cards, one-tap day picker (backup option kept), search behind the magnifier,
// Book ahead chip, bulk Select + Add to day with one Undo; Budget pace pill and live rupee preview; one Edit pill on the Trip cover;
// packing hints (weather, plug type); a shared list saved while another trip is opened returns quietly.
// Run: node tests/quick-wins.mjs   (demo mode in a temp copy; external hosts mocked)   SHOTS=<dir> writes screenshots.
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync, mkdirSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-quick-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 9100 + Math.floor(Math.random() * 90);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const URL0 = `http://127.0.0.1:${PORT}/?today=2026-12-31`;
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const errors = [];
const b = await chromium.launch();
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
let rateCalls = 0;

async function open(viewport, mobile, scheme = "light") {
  const c = await b.newContext({ viewport, isMobile: mobile, hasTouch: mobile, colorScheme: scheme });
  const p = await c.newPage();
  p.on("pageerror", (e) => errors.push(e.stack));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const u = r.request().url();
    if (FONTS.test(u)) return r.continue().catch(() => r.abort());
    if (/frankfurter\.app/.test(u)) { rateCalls++; return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ date: "2026-12-31", rates: { INR: 90 } }) }); }
    return r.fulfill({ status: 200, contentType: "text/plain", body: "" });
  });
  await p.goto(URL0);
  await p.fill("#demoName", "Akash");
  await p.click("[data-action=signin]");
  await p.click("[data-action=newTrip]");
  await p.fill("[name=name]", "Italy");
  await p.fill("[name=destination]", "Italy");
  await p.fill("[name=numDays]", "4");
  await p.fill("[name=startDate]", "2026-12-30").catch(() => {});
  await p.click("#modalForm button[value=ok]");
  await p.waitForSelector(".tab-body");
  await p.waitForFunction(() => !window.__tripCtx.S.destBusy && !window.__tripCtx.S.trip.destLoading, null, { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(600);
  return { c, p };
}
const seed = (p) => p.evaluate(async () => {
  const c = window.__tripCtx, S = c.S, d = S.trip.days;
  await S.store.updateTrip(S.tripId, {
    members: [S.me.email, "sanj@example.com"], budget: 100000, currency: "INR",
    place: { for: "Italy", title: "Italy", extract: "Italy", lat: 41.9, lng: 12.5, covers: [] },
    guide: { v: 99, for: "Italy", listings: [], source: "" },
    weather: { kind: "forecast", days: [{ i: 0, min: 1, max: 8, rain: 7, rainPct: 80, icon: "rain", sunrise: "07:30", sunset: "16:50" }, { i: 1, min: 3, max: 10, rain: 0, rainPct: 10, icon: "sun", sunrise: "07:30", sunset: "16:51" }, { i: 2, min: 4, max: 12, rain: 0, rainPct: 0, icon: "sun", sunrise: "07:30", sunset: "16:52" }, { i: 3, min: 5, max: 14, rain: 0, rainPct: 0, icon: "sun", sunrise: "07:30", sunset: "16:53" }] },
    geo: {},
  });
  const add = (x) => S.store.addItem(S.tripId, { description: "", image: "", siteName: "", location: "Rome, Italy", url: "", category: "sight", durationMin: 60, cost: 0, mustDo: false, addedBy: "sanj@example.com", addedByName: "Sanj", addedAt: Date.now(), dayId: null, order: 0, time: "", lat: 41.9, lng: 12.5, ...x });
  await add({ title: "Roscioli Salumeria", category: "food", veg: "yes", notes: "Book 3 days ahead · Closed Mondays · Best at evening · Bring cash for the counter", votes: { "sanj@example.com": "love" } });
  await add({ title: "Borghese Gallery", notes: "Book 5 days in advance" });
  await add({ title: "Trevi Fountain" });
  await add({ title: "Pantheon" });
  await add({ title: "Colosseum", dayId: d[0].id, order: 1, addedBy: S.me.email });
  c.render();
});
const ideasTab = async (p) => { await p.evaluate(() => { const c = window.__tripCtx; c.S.tab = "ideas"; c.render(); }); await p.waitForSelector(".icard"); };
const stateOf = (p, fn) => p.evaluate(fn);

try {
  const { p } = await open({ width: 390, height: 844 }, true);
  await seed(p);
  await ideasTab(p);

  console.log("Ideas cards");
  ok((await p.$$(".icard .ic-heart")).length === 4 && (await p.$$(".icard .ic-add")).length === 4, "every card has a heart and + Day");
  ok((await p.textContent(".icard .ic-add")).trim() === "+ Day", "the button reads + Day");
  const h = await p.$eval(".icard:has-text('Roscioli')", (e) => e.getBoundingClientRect().height);
  ok(h <= 84, "a card is compact (about three lines): " + Math.round(h) + "px");
  ok(await p.$eval(".icard:has-text('Roscioli') .ic-tags", (e) => e.scrollWidth >= e.clientWidth && getComputedStyle(e).flexWrap === "nowrap"), "tags stay on one line");
  ok(await p.$eval(".icard:has-text('Roscioli') .ic-tag", (e) => /Bring cash|Book 3/.test(e.title) && e.title.length > 5), "the full remark is kept in the tip's title: " + (await p.$eval(".icard:has-text('Roscioli') .ic-tag", (e) => e.title)));
  ok(await p.evaluate(() => [...document.querySelectorAll(".icard button")].every((x) => x.getBoundingClientRect().height >= 44)), "touch targets are at least 44px");
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= 391), "no sideways overflow");
  await p.click(".icard:has-text('Trevi') .ic-heart");
  await p.waitForFunction(() => document.querySelector(".icard[data-id] .ic-heart[aria-pressed=true]"));
  ok(await stateOf(p, () => { const S = window.__tripCtx.S; return S.items.find((i) => i.title === "Trevi Fountain").votes?.[S.me.email] === "love"; }), "the heart saves your vote");
  await p.click(".icard:has-text('Trevi') .ic-heart");
  await p.waitForTimeout(300);
  ok(await stateOf(p, () => { const S = window.__tripCtx.S; return !S.items.find((i) => i.title === "Trevi Fountain").votes?.[S.me.email]; }), "tapping again takes it back");
  if (SHOTS) await p.screenshot({ path: join(SHOTS, "ideas-phone-light.png"), fullPage: true });

  console.log("search behind the magnifier");
  ok(!(await p.isVisible("#ideaQ")), "the search box is hidden at first");
  await p.click("[data-action=ideaFind]");
  ok(await p.isVisible("#ideaQ") && await p.evaluate(() => document.activeElement.id === "ideaQ"), "the magnifier opens it and focuses it");
  await p.fill("#ideaQ", "pantheon");
  await p.waitForFunction(() => document.querySelectorAll(".icard").length === 1);
  ok(true, "typing filters the cards");
  await p.click("[data-action=ideaFind]");
  ok(!(await p.isVisible("#ideaQ")) && (await p.$$(".icard")).length === 4, "closing it clears the search");

  console.log("Book ahead chip");
  const chip = await p.textContent(".bk-chip");
  ok(/Book ahead/.test(chip) && /2/.test(chip), "a Book ahead chip counts 2 places: " + chip.trim());
  ok(!(await p.$("#book-ahead")), "the list is closed until the chip is tapped");
  ok(await p.$eval(".idea-chips .bk-chip", (e) => e.previousElementSibling?.textContent.trim().startsWith("All")), "the chip sits straight after All");
  await p.click(".bk-chip");
  ok(await p.isVisible("#book-ahead") && (await p.$$("#book-ahead li")).length === 2, "the chip shows the list");
  await p.click(".bk-chip");

  console.log("one-tap day picker");
  await p.click(".icard:has-text('Pantheon') .ic-add");
  await p.waitForSelector("#modalForm .pick-days.one-tap");
  ok(/Tap a day/.test(await p.textContent("#modalForm .pick-hint")), "says to tap a day");
  ok(await p.isVisible("#modalForm .bk-pick select[name=bkFor]"), "the backup-for choice is still there");
  await p.waitForTimeout(500); // taps in the first moments are ignored (a double tap on + Day)
  await p.click("#modalForm .pick:nth-of-type(2)");
  await p.waitForFunction(() => !document.querySelector("#modal[open]"));
  ok(await stateOf(p, () => { const S = window.__tripCtx.S; const it = S.items.find((i) => i.title === "Pantheon"); return it.dayId === S.trip.days[1].id; }), "one tap put it on Day 2");
  ok(/Added “Pantheon” to Day 2/.test(await p.textContent(".stop-undo")), "an Undo bar says so");
  await p.click(".stop-undo button");
  await p.waitForTimeout(500);
  ok(await stateOf(p, () => !window.__tripCtx.S.items.find((i) => i.title === "Pantheon").dayId), "Undo puts it back in Ideas");
  // backup choice still works
  await p.click(".icard:has-text('Pantheon') .ic-add");
  await p.waitForSelector("#modalForm select[name=bkFor]");
  await p.selectOption("#modalForm select[name=bkFor]", { index: 1 });
  await p.click("#modalForm button[value=ok]");
  await p.waitForTimeout(500);
  ok(await stateOf(p, () => { const S = window.__tripCtx.S; const it = S.items.find((i) => i.title === "Pantheon"); return !!it.backupFor && !it.dayId; }), "choosing a stop to back up and Save still makes a backup");

  console.log("picker guards");
  await ideasTab(p);
  await p.click(".icard:has-text('Trevi') .ic-add");
  await p.waitForSelector("#modalForm .pick-days.one-tap");
  await p.click("#modalForm .pick:nth-of-type(3)"); // straight away: ignored
  await p.waitForTimeout(150);
  ok(await p.isVisible("#modalForm .pick-days") && await stateOf(p, () => !window.__tripCtx.S.items.find((i) => i.title === "Trevi Fountain").dayId), "a tap right after the dialog opens is ignored");
  await p.waitForTimeout(500);
  await p.selectOption("#modalForm select[name=bkFor]", { index: 1 });
  await p.click("#modalForm .pick:nth-of-type(3)");
  await p.waitForFunction(() => !document.querySelector("#modal[open]"));
  ok(await stateOf(p, () => { const S = window.__tripCtx.S; const it = S.items.find((i) => i.title === "Trevi Fountain"); return it.dayId === S.trip.days[2].id && !it.backupFor; }), "a tapped day wins over 'as a backup for'");
  ok(/Added “Trevi Fountain” to Day 3/.test(await p.textContent(".stop-undo")), "and the Undo bar shows");
  await p.click(".stop-undo button");
  await p.waitForTimeout(400);

  console.log("Select and add to a day");
  await ideasTab(p);
  await p.click("[data-action=ideaSelect]");
  ok(await p.isVisible(".sel-bar") && (await p.$$(".icard .ic-add")).length === 0, "Select shows the bar and hides + Day on the cards");
  ok(await p.$eval(".sel-go", (e) => e.disabled), "Add to day waits until something is ticked");
  await p.click(".icard:has-text('Roscioli') .ic-open");
  await p.click(".icard:has-text('Borghese') .ic-open");
  ok(/2 selected/.test(await p.textContent(".sel-bar")) && (await p.$$(".icard.sel")).length === 2, "two ticked: " + (await p.textContent(".sel-bar")).replace(/\s+/g, " "));
  await p.click("[data-action=ideaSelAll]");
  ok(/3 selected/.test(await p.textContent(".sel-bar")), "All ticks everything shown");
  await p.click("[data-action=ideaSelAll]");
  ok(/Tap ideas/.test(await p.textContent(".sel-bar")), "None clears them");
  await p.click(".icard:has-text('Borghese') .ic-open"); // ticked second in the list, first by hand
  await p.click(".icard:has-text('Roscioli') .ic-open");
  await p.evaluate(() => { const t = [...document.querySelectorAll(".icard.sel .ic-tt")].map((e) => e.textContent.trim()); window.__listFirst = t[0]; window.__listSecond = t[1]; });
  await p.click(".sel-go");
  await p.waitForSelector("#modalForm .pick-days.one-tap");
  await p.waitForTimeout(500);
  await p.click("#modalForm .pick:nth-of-type(3)");
  await p.waitForFunction(() => !document.querySelector("#modal[open]"));
  ok(await stateOf(p, () => { const S = window.__tripCtx.S; const d = S.trip.days[2].id; return ["Roscioli Salumeria", "Borghese Gallery"].every((t) => S.items.find((i) => i.title === t).dayId === d); }), "both went to Day 3");
  ok(await stateOf(p, () => { const S = window.__tripCtx.S; const o = (t) => S.items.find((i) => i.title === t).order; return o(window.__listFirst) < o(window.__listSecond); }), "they land in list order, not tick order");
  ok(!(await p.$(".sel-bar")), "Select mode ends after adding");
  ok(/Added 2 ideas to Day 3/.test(await p.textContent(".stop-undo")), "the Undo bar says 2 ideas");
  await p.click(".stop-undo button");
  await p.waitForTimeout(500);
  ok(await stateOf(p, () => { const S = window.__tripCtx.S; return ["Roscioli Salumeria", "Borghese Gallery"].every((t) => !S.items.find((i) => i.title === t).dayId); }), "one Undo puts both back");
  await ideasTab(p);
  await p.click("[data-action=ideaSelect]");
  await p.click("[data-action=ideaSelect]");
  ok(!(await p.$(".sel-bar")), "Done leaves Select mode");

  console.log("Budget");
  await p.evaluate(() => { const c = window.__tripCtx; c.S.tab = "budget"; c.render(); });
  await p.waitForSelector(".budget");
  const pace = await p.textContent("[data-bd=pace]");
  ok(/3 days left/.test(pace) && /33,333/.test(pace), "per-day pace: ₹1,00,000 over the 3 days left from 2026-12-31: " + pace);
  await p.click("[data-action=bdAdd]");
  await p.waitForSelector("#modalForm [name=amount]");
  await p.selectOption("#modalForm [name=currency]", "EUR");
  await p.fill("#modalForm [name=amount]", "12.5");
  await p.waitForFunction(() => /About/.test(document.querySelector("[data-bdlive]").textContent), null, { timeout: 5000 });
  const live = await p.textContent("[data-bdlive]");
  ok(/1,125/.test(live) && /EUR/.test(live), "live rupee preview while typing: " + live);
  await p.fill("#modalForm [name=amount]", "");
  await p.waitForTimeout(500);
  ok((await p.textContent("[data-bdlive]")).trim() === "", "the preview clears with the amount");
  await p.selectOption("#modalForm [name=currency]", "INR");
  await p.fill("#modalForm [name=amount]", "500");
  await p.waitForTimeout(500);
  ok((await p.textContent("[data-bdlive]")).trim() === "", "no preview for rupees");
  // preview on today, then a later day: the saved rate must still be an estimate
  await p.selectOption("#modalForm [name=currency]", "EUR");
  await p.fill("#modalForm [name=amount]", "10");
  await p.waitForFunction(() => /About/.test(document.querySelector("[data-bdlive]").textContent));
  await p.click("#modalForm .bd-days label:last-child span");
  await p.click("#modalForm button[value=ok]");
  await p.waitForFunction(() => !document.querySelector("#modal[open]"));
  ok(await stateOf(p, () => { const e = window.__tripCtx.S.trip.extras.find((x) => x.currency === "EUR"); return e && e.rateFinal === false; }), "an expense on a later day keeps an estimated rate (not final)");
  // over budget wording
  await p.evaluate(async () => { const S = window.__tripCtx.S; await S.store.updateTrip(S.tripId, { budget: 100, extras: [{ id: "x1", label: "Dinner", cost: 5000, amount: 5000, currency: "INR", rate: 1, date: "before", paidWith: "money", by: S.me.email, at: 1 }] }); window.__tripCtx.render(); });
  ok(/Over budget by/.test(await p.textContent("[data-bd=pace]")), "over budget says so instead of a per-day figure");

  console.log("Trip cover Edit pill");
  await p.evaluate(() => window.__tripCtx.openTab("trip"));
  await p.waitForSelector(".hub");
  ok((await p.$$(".hub-pill")).length === 1 && (await p.$$(".hub-head .btn-s")).length === 0, "one Edit pill, no row of buttons");
  await p.click(".hub-pill");
  await p.waitForSelector("#modalForm .hub-list");
  const rows = await p.$$eval("#modalForm .hub-row b", (a) => a.map((x) => x.textContent));
  ok(rows.length === 3 && /cover/i.test(rows[0]) && /Name/.test(rows[1]) && /Food/.test(rows[2]), "it offers cover, name and dates, food: " + rows.join(" | "));
  await p.click("#modalForm [data-action=editTrip]");
  await p.waitForSelector("#modalForm [name=name]");
  ok(true, "Name, destination and dates opens the trip form");
  await p.keyboard.press("Escape");
  if (SHOTS) await p.screenshot({ path: join(SHOTS, "trip-hub-phone-light.png") });

  console.log("Packing hints");
  await p.evaluate(async () => { const S = window.__tripCtx.S; S.store.updateTrip(S.tripId, { geo: { "41.9,12.5": { tz: "Europe/Rome", cc: "IT", cur: "EUR" } } }); window.__tripCtx.S.tab = "packing"; window.__tripCtx.render(); });
  await p.waitForSelector("#pack-hints");
  const hints = await p.$$eval("#pack-hints .k-hint b", (a) => a.map((x) => x.textContent));
  ok(hints.includes("Rain jacket or umbrella") && hints.includes("Warm layers and a coat") && hints.some((x) => /adapter for Italy \(type C, F or L\)/.test(x)), "rain, cold and the Italian plug are suggested: " + hints.join(" | "));
  ok(!hints.some((x) => /Sunscreen/.test(x)), "no heat hints for a cold trip");
  ok(/230 V/.test(await p.textContent("#pack-hints")), "the plug hint says the voltage");
  await p.click("#pack-hints .k-hint:has-text('Rain') [data-action=kHint]");
  await p.waitForFunction(() => /Rain jacket/.test(document.querySelector("#kit-pack").textContent));
  ok(await stateOf(p, () => window.__tripCtx.S.trip.checklist.some((x) => x.group === "pack" && x.text === "Rain jacket or umbrella")), "one tap adds it to Packing");
  ok(!(await p.$$eval("#pack-hints .k-hint b", (a) => a.map((x) => x.textContent))).includes("Rain jacket or umbrella"), "an added hint leaves the suggestions");
  const pure = await p.evaluate(async () => {
    const m = await import("./packing-hints.js");
    return { hot: m.weatherHints([{ min: 24, max: 35, rain: 0, rainPct: 0 }]).map((x) => x.id), none: m.weatherHints([]), jp: m.plugHints(["JP"])[0].why, home: m.plugHints(["IN", "ZZ"]) };
  });
  ok(pure.hot.join() === "sun,water" && pure.none.length === 0 && /100-240 V/.test(pure.jp) && pure.home.length === 0, "heat gives sun and water; Japan warns about 100 V; India and unknown codes give nothing: " + JSON.stringify(pure));
  if (SHOTS) await p.screenshot({ path: join(SHOTS, "packing-phone-light.png"), fullPage: true });

  console.log("a shared list while another trip is opened");
  await p.evaluate(() => { const c = window.__tripCtx; c.S.tab = "ideas"; c.render(); c.shareText("Places:\n*   **Anjuna Flea Market:** A Wednesday bazaar.\n*   **Fontainhas** - Colourful Latin Quarter.\n*   **Dudhsagar Waterfalls**: Four-tier waterfall."); });
  await p.waitForSelector("#modalForm input[name=shr]");
  await p.click("[data-action=shareAdd]");
  const res = await p.evaluate(async () => {
    const S = window.__tripCtx.S, first = S.tripId;
    S.tripId = "other-trip"; // another trip is opened while the list is still being saved
    await new Promise((r) => setTimeout(r, 2500));
    const text = document.getElementById("toast").textContent;
    S.tripId = first;
    return { text, saved: S.items.filter((i) => /Anjuna|Fontainhas|Dudhsagar/.test(i.title)).length };
  });
  ok(/left that trip/i.test(res.text) && !/Couldn.t save/.test(res.text), "it says so calmly instead of an error: " + res.text);

  console.log("a pasted link with places while another trip is opened");
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)(?!fonts)/, async (r) => { await new Promise((x) => setTimeout(x, 1500)); await r.fulfill({ status: 200, contentType: "text/plain", body: "" }).catch(() => {}); });
  const lk = await p.evaluate(async () => {
    const c = window.__tripCtx, S = c.S, first = S.tripId;
    S.tab = "ideas";
    document.getElementById("toast").textContent = "";
    c.S.addOpen = true; c.render();
    const box = document.getElementById("linkInput");
    box.value = "https://example.com/best-places-in-rome";
    box.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector("[data-action=addLink]").click();
    await new Promise((r) => setTimeout(r, 500));
    S.tripId = "other-trip";
    let text = "";
    for (let k = 0; k < 150 && !/left that trip/.test(text); k++) { await new Promise((r) => setTimeout(r, 200)); text = document.getElementById("toast").textContent; }
    S.tripId = first;
    return text;
  });
  ok(/left that trip/i.test(lk), "a link read while another trip is opened says what happened: " + lk);

  ok(errors.length === 0, "no page errors " + errors.slice(0, 3).join("; "));
} finally {
  await b.close();
  srv.kill();
}
console.log(fails ? `\n${fails} FAILED` : "\nAll quick-win checks passed");
process.exit(fails ? 1 : 0);
