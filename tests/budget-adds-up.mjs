// Review job 3: one line at the top (Spent, Booked, Left); bookings count as booked; an expense with a bookingId replaces its
// booking's cost (never twice); planned stop costs are a separate quiet line; checks use the same numbers as the screen.
// Run: node tests/budget-adds-up.mjs   (demo mode in a temp copy)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-bud-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 9500 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const b = await chromium.launch();
const errors = [];
const shot = process.env.SHOTS;
try {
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
      const S = (fn, a) => p.evaluate(fn, a);
      await S(async () => {
        const S = window.__tripCtx.S, d = S.trip.days;
        await S.store.addItem(S.tripId, { title: "Pantheon", category: "sight", cost: 30000, dayId: d[0].id, order: 1, time: "10:00", durationMin: 60, addedBy: S.me.email, addedAt: Date.now() });
        await S.store.updateTrip(S.tripId, { currency: "INR", budget: 100000, bookings: [
          { id: "b1", kind: "flight", title: "Air India AI-123", from: "BOM", to: "FCO", start: "2027-04-10T02:30", end: "2027-04-10T08:00", cost: 40000, currency: "INR" },
          { id: "b2", kind: "hotel", title: "Hotel Artemide", start: "2027-04-10T14:00", end: "2027-04-12T11:00", cost: 20000, currency: "INR" } ],
          extras: [{ id: "x1", label: "Visa", cost: 5000, amount: 5000, currency: "INR", date: "before", at: 1 }] });
      });
      await p.waitForTimeout(300);
      await S(() => { const c = window.__tripCtx; c.S.tab = "budget"; c.render(); });
      await p.waitForTimeout(300);
      const v = (k) => p.textContent(`[data-bd=${k}]`);
      console.log(`budget line (${tag})`);
      ok(/₹5,000/.test(await v("spent")) && /₹60,000/.test(await v("booked")) && /₹35,000/.test(await v("left")), `Spent 5,000 / Booked 60,000 / Left 35,000: ${await v("spent")} ${await v("booked")} ${await v("left")}`);
      ok(/Planned in the itinerary, not counted above: ₹30,000/.test(await v("planned")), "planned stop costs are their own quiet line: " + await v("planned"));
      ok(/Air India AI-123/.test(await p.textContent("[data-group=booked]")), "the flight shows as booked");
      if (shot) await p.screenshot({ path: join(process.env.SHOTS, `budget-${tag}.png`) });
      if (view === "phone" && scheme === "light") {
        console.log("logging the same flight as an expense");
        await p.click("[data-group=booked] [data-booking=b1]");
        ok((await p.inputValue("[name=amount]")) === "40000" && (await p.inputValue("[name=bookingId]")) === "b1", "tapping a booked row opens the form filled in");
        await p.click("#modalForm button[value=ok]");
        await p.waitForTimeout(500);
        ok(/₹45,000/.test(await v("spent")) && /₹20,000/.test(await v("booked")) && /₹35,000/.test(await v("left")), `the total did not change: spent ${await v("spent")}, booked ${await v("booked")}, left ${await v("left")}`);
        ok(!/Air India AI-123/.test(await p.textContent("[data-group=booked]")), "the flight is no longer listed as booked");
        ok(/Paid for Air India/.test(await p.textContent(".budget")), "the expense says which booking it pays for");
        ok((await S(() => window.__tripCtx.costs().total)) === 30000 + 20000 + 45000, "costs() counts the flight once");
        console.log("checks use the same numbers");
        await S(() => { const S = window.__tripCtx.S; return S.store.updateTrip(S.tripId, { budget: 60000 }); });
        await p.waitForTimeout(300);
        let ch = await S(() => window.__tripCtx.checks().map((c) => c.text));
        ok(ch.some((t) => /Over budget by ₹5,000/.test(t)), "check: over budget by spent + booked - budget: " + JSON.stringify(ch.filter((t) => /budget/i.test(t))));
        const sm = await S(() => window.__tripCtx.smartAll().map((x) => x.title));
        ok(sm.some((t) => /Over budget by ₹5,000/.test(t)), "Things to check agrees: " + JSON.stringify(sm.filter((t) => /budget/i.test(t))));
        await S(() => { const S = window.__tripCtx.S; return S.store.updateTrip(S.tripId, { budget: 80000 }); });
        await p.waitForTimeout(300);
        ch = await S(() => window.__tripCtx.checks().map((c) => c.text));
        ok(ch.some((t) => /Spent and booked ₹65,000.*₹15,000 over/.test(t)), "planned stops only warn: " + JSON.stringify(ch.filter((t) => /budget|booked/i.test(t))));
        ok(!ch.some((t) => /Over budget/.test(t)), "and are not called over budget");
        await S(() => { const c = window.__tripCtx; c.S.tab = "trip"; c.render(); });
        ok(/₹45,000 spent, ₹20,000 booked of ₹80,000/.test(await p.textContent(".hub")), "the Trip row says spent and booked");
      }
      await bctx.close();
    }
  }
} finally { await b.close(); srv.kill(); }
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
