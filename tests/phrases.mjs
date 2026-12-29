// Job C "Phrases for where you are": a fixed list per language that follows each day's town (food first), shown big, copied, offline.
// Also: the Select count in Ideas is right at once when someone else moves a ticked idea.
// Run: node tests/phrases.mjs   (demo mode in a temp copy; external hosts mocked)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };

console.log("the lists");
const D = await import(join(root, "phrases-data.js"));
const get = (l, k) => D.LANGS[l].rows.find((r) => r[0] === k);
const KEYS = new Set([...D.BASICS, ...D.FOOD].map((x) => x[0]));
ok(Object.keys(D.LANGS).length >= 12, "12 languages: " + Object.keys(D.LANGS).join(", "));
for (const [k, L] of Object.entries(D.LANGS)) {
  const seen = new Set();
  const bad = L.rows.filter((r) => r.length < 4 || r.length > 5 || !r[1] || !r[2] || !["A", "B"].includes(r[3]) || !KEYS.has(r[0]) || seen.has(r[0]) || !seen.add(r[0]));
  ok(!bad.length, `${L.name}: every row has text, pronunciation, a tier and a known label` + (bad.length ? " (bad: " + bad.map((r) => r[0]).join(",") + ")" : ""));
  const has = (x) => L.rows.some((r) => r[0] === x);
  ok(["veg", "nomeat", "hasmeat", "toilet", "bill", "thanks"].every(has), `${L.name}: the food and everyday basics are there`);
  ok(!L.rows.some((r) => r[0] === "eggs" && /\b(jay|jeh)\b/i.test(r[1] + r[2])), `${L.name}: the egg line does not use a strict vegan word`);
}
ok(get("ja", "nodashi") && get("ja", "nobonito") && get("ja", "stock"), "Japanese has the dashi and bonito lines");
ok(get("th", "nofishsauce") && get("th", "nooyster") && get("th", "noshrimp"), "Thai has fish sauce, oyster sauce and shrimp paste");
ok(get("vi", "nofishsauce"), "Vietnamese has no fish sauce");
ok(get("th", "veg") && !/กินเจ/.test(get("th", "veg")[1]), "Thai does not use kin jay (strict vegan, no egg) for vegetarian");
ok(/ครับ/.test(get("th", "thanks")[1]) && /ค่ะ/.test(get("th", "thanks")[1]), "Thai shows both the man's and the woman's ending");
ok(Object.values(D.OF_COUNTRY).flat().every((l) => D.LANGS[l]), "every country points at a language we have");
const hit = (t) => D.OF_NAME.filter(([r]) => r.test(t)).map((x) => x[1]).join();
ok(["Indianapolis", "Romania", "Romantic Road", "capital", "Turku", "Portofino", "Turkmenistan"].every((t) => hit(t) === "" || (t === "Romania" && hit(t) === "RO")), "place names match whole words only (Indianapolis, Romantic Road, capital, Turku, Portofino)");
ok(hit("Rome, Italy") === "IT" && hit("Zurich, Switzerland") === "CH" && hit("Vienna, Austria") === "AT" && hit("Rio, Brazil") === "BR" && hit("Kyoto") === "JP", "real names still match, also Switzerland, Austria, Brazil");
ok(!/\(man\)|\(woman\)|\(Brazil/.test(Object.values(D.LANGS).flatMap((L) => L.rows.map((r) => r[1])).join("|")), "no English notes inside the text shown or copied");
ok(get("vi", "nomeat")[2].includes("kah") && !/\bga\b/.test(get("vi", "nomeat")[2]), "Vietnamese fish is respelled kah, never ga (chicken)");
const sw = readFileSync(join(root, "sw.js"), "utf8");
ok(/"phrases\.js"/.test(sw) && /"phrases-data\.js"/.test(sw), "both files are in the offline shell");

const dir = mkdtempSync(join(tmpdir(), "tp-phr-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 9200 + Math.floor(Math.random() * 90);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const errors = [];
const b = await chromium.launch();
try {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p = await c.newPage();
  p.on("pageerror", (e) => errors.push(e.stack));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 200, contentType: "text/plain", body: "" }));
  await p.goto(`http://127.0.0.1:${PORT}/?today=2026-12-31`);
  await p.fill("#demoName", "Akash");
  await p.click("[data-action=signin]");
  await p.click("[data-action=newTrip]");
  await p.fill("[name=name]", "Italy and Japan");
  await p.fill("[name=destination]", "Italy");
  await p.fill("[name=numDays]", "3");
  await p.fill("[name=startDate]", "2026-12-30").catch(() => {});
  await p.click("#modalForm button[value=ok]");
  await p.waitForSelector(".tab-body");
  await p.waitForTimeout(600);
  // Day 1 in Rome (IT), day 2 in Bangkok (TH), day 3 with nothing known.
  await p.evaluate(async () => {
    const c = window.__tripCtx, S = c.S, d = S.trip.days;
    await S.store.updateTrip(S.tripId, {
      place: { for: "Rome", title: "Rome", extract: "", lat: 41.9, lng: 12.5, covers: [] },
      guide: { v: 99, for: "Rome", listings: [], source: "" },
      geo: { "41.9,12.5": { tz: "Europe/Rome", cc: "IT", cur: "EUR" }, "13.8,100.5": { tz: "Asia/Bangkok", cc: "TH", cur: "THB" } },
    });
    const add = (x) => S.store.addItem(S.tripId, { description: "", image: "", siteName: "", location: "", url: "", category: "sight", durationMin: 60, cost: 0, mustDo: false, addedBy: S.me.email, addedByName: "Akash", addedAt: Date.now(), dayId: null, order: 0, time: "", ...x });
    await add({ title: "Colosseum", dayId: d[0].id, order: 1, lat: 41.9, lng: 12.5, time: "10:00" });
    await add({ title: "Grand Palace", dayId: d[1].id, order: 1, lat: 13.75, lng: 100.49, time: "10:00" });
    c.render();
  });
  const open = async (i) => { await p.evaluate((i) => { const b = document.createElement("button"); b.dataset.action = "phrasesOpen"; b.dataset.id = String(i); document.body.append(b); b.click(); b.remove(); }, i); await p.waitForSelector(".ph"); };
  const text = () => p.textContent("#modalForm");
  await p.evaluate(() => { const c = window.__tripCtx; c.S.planAll = false; c.S.tab = "plan"; c.S.stripDay = 0; c.render(); });
  console.log("it follows the day");
  await open(0);
  ok(/Italian/.test(await text()) && /Sono vegetariano/.test(await text()), "day 1 in Rome shows Italian food phrases");
  ok((await p.$$eval(".ph h4", (e) => e.map((x) => x.textContent))).join() === "Food,Everyday", "Food comes first, then Everyday");
  ok(/Eggs, onion and garlic are fine/.test(await text()), "the sheet says eggs, onion and garlic are fine");
  await p.click(".ph-show >> nth=0");
  ok(await p.isVisible(".ph-bigt") && await p.$eval(".ph-bigt", (e) => parseFloat(getComputedStyle(e).fontSize) >= 30), "a phrase shows big");
  await p.click("#phBack");
  await p.waitForSelector(".ph");
  await p.evaluate(() => { window.__copied = ""; navigator.clipboard.writeText = async (t) => { window.__copied = t; }; });
  await p.click(".ph-copy >> nth=0");
  ok((await p.evaluate(() => window.__copied)).includes("Sono vegetariano"), "Copy puts the phrase on the clipboard");
  const small = await p.evaluate(() => [...document.querySelectorAll(".ph button, .ph select")].filter((x) => x.getBoundingClientRect().height < 44).map((x) => x.className + ":" + Math.round(x.getBoundingClientRect().height)));
  ok(!small.length, "touch targets are at least 44px " + small.join());
  ok(await p.evaluate(() => document.getElementById("modalForm").scrollWidth <= document.getElementById("modalForm").clientWidth + 1), "no sideways overflow");
  await p.click("#modalForm [data-close] >> nth=-1");
  await p.waitForTimeout(150);
  await open(1);
  ok(/Thai/.test(await text()) && /น้ำปลา/.test(await text()) && /No fish sauce/.test(await text()), "day 2 in Bangkok shows Thai with the fish sauce line");
  ok(/khráp/.test(await text()), "Thai shows how to say it with the man's and woman's ending");
  await p.click("#modalForm [data-close] >> nth=-1");
  await p.waitForTimeout(150);
  await open(2);
  ok(/Italian/.test(await text()), "day 3 with no place of its own uses the trip's place");
  await p.selectOption('select[data-action="phraseLangPick"]', "ja");
  await p.waitForFunction(() => /Japanese/.test(document.getElementById("modalForm").textContent));
  ok(/だし/.test(await text()) && /かつお節/.test(await text()), "the picker switches to another language (Japanese: dashi, bonito)");
  await p.click("#modalForm [data-close] >> nth=-1");

  console.log("the day's own town wins over the trip's country");
  const setup = (fn, arg) => p.evaluate(fn, arg);
  await setup(async () => { const c = window.__tripCtx, S = c.S; S.trip.days[1].base = "Bangkok"; S.items.filter((x) => x.dayId === S.trip.days[1].id).forEach((x) => (x.dayId = null)); c.render(); });
  await open(1);
  ok(/· Thai$/.test(await p.textContent(".ph-sub")), "trip place Rome, day 2 staying in Bangkok with no stops: Thai");
  await p.click("#modalForm [data-close] >> nth=-1");
  await setup(async () => { const c = window.__tripCtx, S = c.S; S.trip.days[1].base = "Kyoto"; S.trip.destination = "Italy and Japan"; c.render(); });
  await open(1);
  ok(/· Japanese$/.test(await p.textContent(".ph-sub")), "destination Italy and Japan, day 2 in Kyoto: Japanese");
  await p.click("#modalForm [data-close] >> nth=-1");
  await setup(async () => { const c = window.__tripCtx, S = c.S; S.trip.days[1].base = ""; S.trip.days[0].base = ""; S.trip.place = null; S.trip.geo = {}; c.render(); });
  await open(0);
  ok((await p.$$eval(".ph-chips button", (e) => e.map((x) => x.textContent))).join() === "Italian,Japanese", "two countries in the destination offer both languages as chips");
  await p.click("#modalForm [data-close] >> nth=-1");

  console.log("a known country without a list");
  await setup(async () => { const c = window.__tripCtx, S = c.S; S.trip.place = { for: "Romania", title: "Romania", extract: "", lat: 41.9, lng: 12.5, covers: [] }; S.trip.days[0].base = "Bucharest, Romania"; S.trip.destination = "Romania"; S.trip.geo = { ...S.trip.geo, "41.9,12.5": { tz: "Europe/Bucharest", cc: "RO", cur: "RON" } }; S.items.forEach((x) => (x.dayId = null)); c.render(); });
  await open(0);
  ok(/No language list for this place yet/.test(await text()) && !(await p.$(".ph-list")), "Bucharest, Romania: no list, and not Italian (the 'roma' in Romania)");
  await p.click("#modalForm [data-close] >> nth=-1");
  await setup(async () => { const c = window.__tripCtx, S = c.S; S.trip.days[0].base = ""; S.trip.destination = "Amsterdam and Paris"; S.trip.geo = { "41.9,12.5": { tz: "Europe/Amsterdam", cc: "NL", cur: "EUR" } }; c.render(); });
  await open(0);
  ok(/No language list for this place yet/.test(await text()) && !(await p.$(".ph-list")), "country NL, destination Amsterdam and Paris: no list, not French");
  await p.click("#modalForm [data-close] >> nth=-1");

  console.log("tap outside after choosing a language");
  await setup(async () => { const c = window.__tripCtx; c.S.trip.destination = "Italy"; c.S.trip.geo = { "41.9,12.5": { tz: "Europe/Rome", cc: "IT", cur: "EUR" } }; c.render(); });
  await open(0);
  await p.selectOption('select[data-action="phraseLangPick"]', "th");
  await p.waitForFunction(() => /Thai/.test(document.getElementById("modalForm").textContent));
  const closed = await p.evaluate(async () => { const m = document.getElementById("modal"); m.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); m.dispatchEvent(new MouseEvent("click", { bubbles: true })); await new Promise((r) => setTimeout(r, 100)); return !m.open; });
  ok(closed, "a tap outside closes the sheet after another language was picked");
  ok(!/Tap Cancel/.test(await p.textContent("#toast")), "and does not ask for a Cancel button");
  await open(0);
  await p.evaluate(() => { document.getElementById("modal").scrollTop = 400; document.getElementById("modalForm").scrollTop = 400; });
  await p.click(".ph-show >> nth=6");
  await p.click("#phBack");
  ok(await p.evaluate(() => document.getElementById("modal").scrollTop > 0 || document.getElementById("modalForm").scrollTop > 0), "Back from the big view keeps your place in the list");
  await p.click("#modalForm [data-close] >> nth=-1");

  console.log("unknown place");
  await p.evaluate(async () => { const S = window.__tripCtx.S; await S.store.updateTrip(S.tripId, { place: null, destination: "Zanzibar", geo: {} }); window.__tripCtx.render(); });
  await p.waitForTimeout(200);
  await open(2);
  ok(/Choose a language/.test(await text()) && !(await p.$(".ph-list")), "with no known country the sheet asks you to choose, and shows no wrong language");
  await p.click("#modalForm [data-close] >> nth=-1");

  console.log("entry points");
  await p.evaluate(() => { const c = window.__tripCtx; c.S.tab = "trip"; c.render(); });
  ok(!!(await p.$(".hub-row[data-action=phrasesOpen]")), "the Trip tab has a Phrases row");
  await p.click(".hub-row[data-action=phrasesOpen]");
  await p.waitForSelector(".ph");
  ok(true, "it opens from the Trip tab");
  await p.click("#modalForm [data-close] >> nth=-1");
  await p.evaluate(() => { const c = window.__tripCtx; c.S.tab = "plan"; c.render(); });
  ok(!!(await p.$(".day-side [data-action=phrasesOpen]")), "each day's header has a Phrases button");

  console.log("Select count after someone else moves a ticked idea");
  const r = await p.evaluate(async () => {
    const c = window.__tripCtx, S = c.S;
    await S.store.addItem(S.tripId, { title: "Pantheon", description: "", image: "", siteName: "", location: "", url: "", category: "sight", durationMin: 60, cost: 0, mustDo: false, addedBy: S.me.email, addedByName: "Akash", addedAt: Date.now(), dayId: null, order: 0, time: "", lat: 41.9, lng: 12.5 });
    S.tab = "ideas"; c.render();
    document.querySelector("[data-action=ideaSelect]").click();
    await new Promise((r) => setTimeout(r, 100));
    const it = S.items.find((i) => i.title === "Pantheon");
    document.querySelector(`[data-action=ideaPick][data-id="${it.id}"]`).click();
    await new Promise((r) => setTimeout(r, 100));
    const before = S.sel.size;
    await S.store.updateItem(S.tripId, it.id, { dayId: S.trip.days[0].id });
    await new Promise((r) => setTimeout(r, 400));
    return { before, after: S.sel ? S.sel.size : -1, bar: document.querySelector(".sel-bar")?.textContent || "" };
  });
  ok(r.before === 1 && r.after <= 0 && !/\b1 selected\b/i.test(r.bar), "moved elsewhere: the count drops at once (" + JSON.stringify(r) + ")");
  ok(errors.length === 0, "no page errors " + errors.slice(0, 3).join("; "));
} finally {
  await b.close();
  srv.kill();
}
console.log(fails ? `\n${fails} FAILED` : "\nAll phrases checks passed");
process.exit(fails ? 1 : 0);
