// Long, realistic text must wrap inside its card, not run past the screen edge (booking rows, stops, legs, ideas, budget, trip pages).
// Also: a stop that IS the flight (same flight code) is not flagged as overlapping it. Run: node tests/long-text.mjs
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-long-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 9500 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const b = await chromium.launch();
const errors = [];
try {
  for (const width of [360, 390]) {
    const bctx = await b.newContext({ viewport: { width, height: 800 }, hasTouch: true, isMobile: true, locale: "en-IN", timezoneId: "Asia/Kolkata" });
    const p = await bctx.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
    await p.goto(`http://127.0.0.1:${PORT}/`);
    await p.fill("#demoName", "Akash");
    await p.click("[data-action=signin]");
    await p.click("[data-action=newTrip]");
    await p.fill("[name=name]", "Paris and Italy with a very long trip name for the whole family");
    await p.fill("[name=destination]", "Rome");
    await p.fill("[name=startDate]", "2027-02-12");
    await p.fill("[name=numDays]", "3");
    await p.click("#modalForm button[value=ok]");
    await p.waitForSelector(".tab-body");
    await p.waitForTimeout(1000);
    await p.evaluate(async () => {
      const S = window.__tripCtx.S, d = S.trip.days;
      const add = (o) => S.store.addItem(S.tripId, { category: "sight", cost: 0, addedBy: S.me.email, addedAt: Date.now(), ...o });
      await add({ title: "Paris Orly Airport — Transavia TO 3808 to Catania", category: "transport", dayId: d[0].id, order: 0, time: "13:15", durationMin: 285, cost: 23500 });
      await add({ title: "Locanda Cerami (Valentine's Day Dinner with the whole extended family)", category: "food", dayId: d[0].id, order: 1, time: "20:15", durationMin: 105, cost: 8100, notes: "Book at least three days ahead and ask for the table by the window overlooking the square" });
      await add({ title: "Rest & check-in (Central Catania, near Via Crociferi and the cathedral)", dayId: d[0].id, order: 2, time: "18:45", durationMin: 75 });
      await add({ title: "An extremely long idea title about visiting the Roman Forum, Colosseum and Palatine Hill together", dayId: null, order: 5 });
      await S.store.updateTrip(S.tripId, { bookings: [
        { id: "b1", kind: "flight", title: "Transavia TO 3808 ORY to CTA (Tentative)", from: "ORY (Paris Orly)", to: "CTA (Catania Fontanarossa)", start: "2027-02-12T15:20", end: "2027-02-12T18:05", ref: "ABCDEF123456XYZ", currency: "INR" },
        { id: "b2", kind: "flight", title: "Qatar Airways QR 573 BLR to DOH (Tentative)", from: "BLR (Bengaluru)", to: "DOH (Doha)", start: "2027-02-12T03:50", end: "2027-02-12T06:05", currency: "INR" },
        { id: "b3", kind: "hotel", title: "Grand Hotel Villa Igiea, a Rocco Forte Hotel, Palermo", start: "2027-02-12T14:00", end: "2027-02-14T11:00", address: "Salita Belmonte 43, Palermo", currency: "EUR" } ] });
    });
    await p.waitForTimeout(500);
    const over = async (label) => {
      const bad = await p.evaluate(() => {
        const W = document.documentElement.clientWidth, out = [];
        if (document.documentElement.scrollWidth > W + 1) out.push("page scrolls sideways: " + document.documentElement.scrollWidth);
        for (const el of document.querySelectorAll("body *")) {
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height || r.right <= W + 1) continue;
          let a = el, clipped = false;
          while ((a = a.parentElement)) { const o = getComputedStyle(a).overflowX; if (o !== "visible" && a.getBoundingClientRect().right <= W + 1) { clipped = true; break; } }
          if (!clipped && getComputedStyle(el).position !== "fixed") out.push(`${el.tagName}.${(el.className + "").split(" ")[0]} ${Math.round(r.right)}: ${(el.textContent || "").trim().slice(0, 40)}`);
        }
        // text must also stay inside its own card, even where a parent clips the overflow
        for (const card of document.querySelectorAll(".bk-trow, .stop-row, .card, .ov-row, .sug, .leg")) {
          const cr = card.getBoundingClientRect();
          if (!cr.width) continue;
          for (const el of card.querySelectorAll("b, small, span, .c-title")) {
            const r = el.getBoundingClientRect();
            if (el.clientWidth && getComputedStyle(el).textOverflow !== "ellipsis" && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== "inline") { out.push(`text runs out of its box in ${card.className.split(" ")[0]}: ${(el.textContent || "").trim().slice(0, 30)}`); break; }
            if (r.width && r.right > cr.right + 1 && getComputedStyle(el).position !== "absolute") { out.push(`in ${card.className.split(" ")[0]}: ${(el.textContent || "").trim().slice(0, 30)} ${Math.round(r.right)}>${Math.round(cr.right)}`); break; }
          }
        }
        return out.slice(0, 6);
      });
      ok(bad.length === 0, `${width}px ${label}: nothing past the edge${bad.length ? " | " + bad.join(" | ") : ""}`);
    };
    await over("Plan, day 1");
    const clash = await p.$$eval(".stop-row .tag.clash", (e) => e.map((x) => x.textContent));
    ok(!clash.some((t) => /Overlaps the flight at 15:20/.test(t)), "the Orly stop is not marked as overlapping its own flight: " + clash.join("|"));
    await p.evaluate(() => { const S = window.__tripCtx.S; S.planAll = true; window.__tripCtx.render(); });
    await p.waitForTimeout(300);
    await over("All days");
    await p.evaluate(() => { const c = window.__tripCtx; c.S.planAll = false; c.render(); });
    for (const tab of ["ideas", "map", "trip", "budget", "tobook", "docs", "notes", "drive", "people"]) {
      await p.evaluate((t) => { const c = window.__tripCtx; c.S.tab = t; c.render(); }, tab);
      await p.waitForTimeout(250);
      await over("tab " + tab);
    }
    await bctx.close();
  }
  ok(errors.length === 0, "no page errors " + errors.join(";"));
} finally { await b.close(); srv.kill(); }
console.log(fails ? `\n${fails} FAILED` : "\nAll passed");
process.exit(fails ? 1 : 0);
