// Review job 2: days know their town (own "staying in", else the hotel covering the night), shown on the strip, All days, day heading
// and Add to day; Ideas get town chips when the trip has more than one town; Add to day starts on the first Florence night.
// Run: node tests/day-town.mjs   (demo mode in a temp copy)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-town-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 9400 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const b = await chromium.launch();
const errors = [];
try {
  const shot = process.env.SHOTS;
  for (const [view, vp] of Object.entries({ phone: { width: 390, height: 844 }, tablet: { width: 820, height: 1180 }, laptop: { width: 1366, height: 768 } })) {
    for (const scheme of ["light", "dark"]) {
      if (!shot && (view !== "phone" || scheme !== "light")) continue;
      const tag = `${view}-${scheme}`;
      const bctx = await b.newContext({ viewport: vp, hasTouch: view !== "laptop", isMobile: view === "phone", colorScheme: scheme, locale: "en-IN", timezoneId: "Asia/Kolkata" });
      const p = await bctx.newPage();
      p.on("pageerror", (e) => errors.push(e.message));
      await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
      await p.goto(`http://127.0.0.1:${PORT}/`);
      await p.fill("#demoName", "Akash");
      await p.click("[data-action=signin]");
      await p.click("[data-action=newTrip]");
      await p.fill("[name=name]", "Italy");
      await p.fill("[name=destination]", "Italy");
      await p.fill("[name=startDate]", "2027-04-10");
      await p.fill("[name=numDays]", "5");
      await p.click("#modalForm button[value=ok]");
      await p.waitForSelector(".tab-body");
      await p.waitForTimeout(1000);
      await p.evaluate(async () => {
        const S = window.__tripCtx.S, d = S.trip.days;
        const add = (o) => S.store.addItem(S.tripId, { category: "sight", cost: 0, addedBy: S.me.email, addedAt: Date.now(), ...o });
        await add({ title: "Pantheon", location: "Rome", dayId: d[0].id, order: 1, time: "10:00", durationMin: 60 });
        await add({ title: "Uffizi Gallery", location: "Florence" });
        await add({ title: "Duomo di Firenze", location: "Florence" });
        await add({ title: "Trattoria Mario", category: "food", location: "Florence" });
        await add({ title: "Borghese Gallery", location: "Rome" });
        await S.store.updateTrip(S.tripId, {
          days: d.map((x, i) => (i === 4 ? { ...x, base: "Venice" } : x)),
          bookings: [
            { id: "h1", kind: "hotel", title: "Hotel Artemide", start: "2027-04-10T14:00", end: "2027-04-12T11:00", address: "Via Nazionale 22, Rome", currency: "EUR" },
            { id: "h2", kind: "hotel", title: "Hotel Brunelleschi", start: "2027-04-12T14:00", end: "2027-04-14T11:00", to: "Florence", currency: "EUR" } ] });
      });
      await p.waitForTimeout(400);
      console.log(`strip and All days (${tag})`);
      const chips = await p.$$eval(".dstrip .dchip:not(.all) span", (e) => e.map((x) => x.textContent.trim()));
      ok(JSON.stringify(chips.slice(0, 5)).includes("Rome") && chips[2] === "Florence" && chips[4] === "Venice", "strip shows the town per day: " + JSON.stringify(chips));
      ok(await p.evaluate(() => window.__tripCtx.S.trip.days[0].base === "" || !window.__tripCtx.S.trip.days[0].base), "the town is not written to the trip");
      await p.click("[data-action=planAll]");
      const ov = await p.$$eval("#ovList .ov-t", (e) => e.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
      ok(/Day 3 · Florence/.test(ov[2]) && /Day 1 · Rome/.test(ov[0]), "All days headings show the town: " + ov[2]);
      const col = await p.$eval("#ovList .ov-empty", (e) => getComputedStyle(e).color);
      ok(!/^rgb\(194, 65, 12\)/.test(col), "'Nothing planned yet' is not orange: " + col);
      if (shot) await p.screenshot({ path: `${process.env.SHOTS}/alldays-${tag}.png` });
      await p.evaluate(() => { const c = window.__tripCtx; c.S.planAll = false; c.focusDay(c.S.trip.days[2].id); c.render(); });
      ok(/Day 3 · Florence/.test(await p.textContent(".day-n")), "the day heading shows the town");

      console.log(`ideas filter + Add to day (${tag})`);
      await p.evaluate(() => window.__tripCtx.openTab("ideas"));
      await p.waitForSelector(".idea-towns");
      const names = await p.$$eval(".idea-towns .chip", (e) => e.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
      ok(names.length === 4 && /Florence 3/.test(names[2]), "town chips: " + JSON.stringify(names));
      await p.click(".idea-towns [data-id=florence]");
      const shown = await p.$$eval(".icards .icard, .icards > *", (e) => e.map((x) => x.textContent).join("|"));
      ok(/Uffizi/.test(shown) && /Duomo/.test(shown) && /Trattoria/.test(shown) && !/Borghese/.test(shown), "Florence ideas filter together");
      if (shot) await p.screenshot({ path: `${process.env.SHOTS}/ideas-${tag}.png` });
      const id = await p.evaluate(() => window.__tripCtx.S.items.find((x) => x.title === "Uffizi Gallery").id);
      await p.click(`.icards [data-action=schedule][data-id="${id}"]`);
      await p.waitForSelector(".pick-days");
      ok(await p.$eval(".pick-days input:checked", (e) => e.closest("label").textContent.includes("Day 3")), "Add to day starts on the first Florence night (Day 3)");
      ok(/Florence/.test(await p.textContent(".pick-days label:nth-child(3)")), "the list names the town");
      if (shot) await p.screenshot({ path: `${process.env.SHOTS}/addtoday-${tag}.png` });
      await bctx.close();
    }
  }
  ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
} finally { await b.close(); srv.kill(); }
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
