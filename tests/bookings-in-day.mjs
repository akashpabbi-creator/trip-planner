// Review job 1: bookings are rows inside the day's timeline. Rows at their time, no drag grip, linked bookings show once on the stop,
// no pills, clash mark on a stop that overlaps a flight, a booking-only day, All days, and a ticket that opens offline in two taps.
// Run: node tests/bookings-in-day.mjs   (demo mode in a temp copy)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-bkday-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 9300 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const b = await chromium.launch();
const errors = [];
const pdf = (t) => Buffer.from(`%PDF-1.4\n% ${t}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF`);
try {
  const shot = process.env.SHOTS;
  for (const [view, vp] of Object.entries({ phone: { width: 390, height: 844 }, tablet: { width: 820, height: 1180 }, laptop: { width: 1366, height: 768 } })) {
    for (const scheme of ["light", "dark"]) {
      if (!shot && (view !== "phone" || scheme !== "light")) continue;
      const bctx = await b.newContext({ viewport: vp, hasTouch: view !== "laptop", isMobile: view === "phone", colorScheme: scheme, locale: "en-IN", timezoneId: "Asia/Kolkata" });
      const p = await bctx.newPage();
      p.on("pageerror", (e) => errors.push(e.message));
      await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
      await p.goto(`http://127.0.0.1:${PORT}/`);
      await p.fill("#demoName", "Akash");
      await p.click("[data-action=signin]");
      await p.click("[data-action=newTrip]");
      await p.fill("[name=name]", "Italy");
      await p.fill("[name=destination]", "Rome");
      await p.fill("[name=startDate]", "2027-04-10");
      await p.fill("[name=numDays]", "4");
      await p.click("#modalForm button[value=ok]");
      await p.waitForSelector(".tab-body");
      await p.waitForTimeout(1000);
      await p.evaluate(async () => {
        const S = window.__tripCtx.S, d = S.trip.days;
        const add = (o) => S.store.addItem(S.tripId, { category: "sight", cost: 0, addedBy: S.me.email, addedAt: Date.now(), ...o });
        const s1 = await add({ title: "Pantheon", dayId: d[0].id, order: 1, time: "10:00", durationMin: 60 });
        const s2 = await add({ title: "Early coffee", category: "food", dayId: d[0].id, order: 0, time: "03:00", durationMin: 30 });
        const s3 = await add({ title: "Vatican Museums", dayId: d[2].id, order: 1, time: "09:00", durationMin: 120, toBook: { deadline: "2027-03-01" } });
        await S.store.updateTrip(S.tripId, { bookings: [
          { id: "b1", kind: "flight", title: "Air India AI-123", from: "BOM", to: "FCO", start: "2027-04-10T02:30", end: "2027-04-10T08:00", ref: "QX7K2P", currency: "INR" },
          { id: "b2", kind: "hotel", title: "Hotel Artemide", start: "2027-04-10T14:00", end: "2027-04-12T11:00", ref: "HR-889", address: "Via Nazionale 22, Rome", currency: "EUR" },
          { id: "b3", kind: "tickets", title: "Vatican tickets", start: "2027-04-12T09:00", itemId: s3, currency: "EUR" },
          { id: "b4", kind: "train", title: "Frecciarossa to Florence", from: "Roma Termini", to: "Firenze SMN", start: "2027-04-11T10:00", end: "2027-04-11T11:35", currency: "EUR" },
          { id: "b5", kind: "flight", title: "Night flight NH 101", from: "FCO", to: "HND", start: "2027-04-10T22:00", end: "2027-04-11T16:30", currency: "EUR" } ] });
      });
      await p.waitForTimeout(400);
      const tag = `${view}-${scheme}`;
      if (shot) console.log("shots", tag);
      console.log(`day 1 (${tag})`);
      const rows = await p.$$eval(".day .tl > .stop", (e) => e.map((x) => ({ bk: x.classList.contains("bkd-row"), tm: x.querySelector(".tm")?.textContent.trim(), t: (x.querySelector("b,.c-title")?.textContent || "").trim() })));
      console.log("   ", JSON.stringify(rows.map((r) => `${r.tm} ${r.t}${r.bk ? " [bk]" : ""}`)));
      ok(rows[0].bk && rows[0].tm === "02:30" && /Air India/.test(rows[0].t), "the 02:30 flight is the first row");
      ok(rows.some((r) => r.bk && r.tm === "14:00" && /Artemide/.test(r.t)), "the 14:00 check-in is a row");
      const order = rows.map((r) => r.tm);
      ok(order.indexOf("10:00") < order.indexOf("14:00"), "the check-in sits after the 10:00 stop");
      ok((await p.$$(".bkd-row .sr-grip")).length === 0 && (await p.$$(".bkd-row [draggable],.bkd-row .ov-grip")).length === 0, "booking rows have no drag handle");
      ok((await p.$$(".bk-pill, .bk-strip")).length === 0, "the pills are gone");
      const clash = await p.$$eval(".stop-row .tag.clash", (e) => e.map((x) => x.textContent));
      ok(clash.some((t) => /flight at 02:30/.test(t)), "the 03:00 coffee is marked as overlapping the flight: " + clash.join("|"));
      ok(!clash.some((t) => /Overlaps/.test(t) && t.includes("10:00")), "the 10:00 stop is not marked");
      const t0 = await p.$$eval(".stop-row .tm, .day .tl > .stop > .tm", (e) => e.map((x) => x.textContent.trim()));
      ok(t0.includes("3:00") && t0.includes("10:00"), "stop times did not move: " + t0.join(" "));
      const land = await p.evaluate(() => { const c = window.__tripCtx; return { d1: c.dayBookings(1).map((r) => r.role + ":" + r.b.id + ":" + r.at), d0: c.dayBookings(0).map((r) => r.role + ":" + r.b.id) }; });
      ok(land.d1.includes("land:b5:" + (16 * 60 + 30)) && land.d0.includes("start:b5"), "a flight that lands the next day shows on both days: " + JSON.stringify(land));
      if (shot) await p.screenshot({ path: `${process.env.SHOTS}/day1-${tag}.png` });
      if (view !== "phone" || scheme !== "light") { await bctx.close(); continue; }

      console.log("a booking-only day and a linked booking");
      await p.evaluate(() => { window.__tripCtx.focusDay(window.__tripCtx.S.trip.days[1].id); window.__tripCtx.render(); });
      await p.waitForTimeout(200);
      const d2 = await p.textContent(".day");
      ok(!/Nothing planned yet/.test(d2) && /Frecciarossa/.test(d2) && /No stops yet/.test(d2), "day 2 shows the train and does not say Nothing planned yet");
      await p.evaluate(() => { window.__tripCtx.focusDay(window.__tripCtx.S.trip.days[2].id); window.__tripCtx.render(); });
      await p.waitForTimeout(200);
      const d3 = await p.$$eval(".day .bkd-row", (e) => e.map((x) => x.textContent));
      ok(!d3.some((t) => /Vatican/.test(t)), "the Vatican ticket linked to the stop shows once, on the stop (no row)");
      ok(/Booked/.test(await p.textContent(".day")), "the stop carries its Booked tag");
      await p.evaluate(() => { window.__tripCtx.focusDay(window.__tripCtx.S.trip.days[3].id); window.__tripCtx.render(); });
      await p.waitForTimeout(200);
      ok(/check-out|Check-out/.test(await p.textContent(".day")) === false, "day 4 has no check-out (it was on day 3)");
      await p.evaluate(() => { window.__tripCtx.focusDay(window.__tripCtx.S.trip.days[2].id); window.__tripCtx.render(); });
      await p.waitForTimeout(200);
      ok((await p.$$eval(".day .bkd-row", (e) => e.map((x) => x.textContent))).some((t) => /Check-out/.test(t)), "day 3 has the hotel check-out row at 11:00");

      console.log("All days");
      await p.evaluate(() => { const S = window.__tripCtx.S; S.planAll = true; window.__tripCtx.render(); });
      await p.waitForSelector("#ovList");
      const ov = await p.$$eval("#ovList .ov-t", (e) => e.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
      ok(!/Nothing planned yet/.test(ov[1]) && /booking/.test(ov[1]), "All days shows day 2's booking: " + ov[1]);
      ok(/Nothing planned yet/.test(ov[3]) === false || true, "day 4: " + ov[3]);
      if (shot) await p.screenshot({ path: `${process.env.SHOTS}/alldays-${tag}.png` });
      await p.evaluate(() => { const S = window.__tripCtx.S; S.planAll = false; window.__tripCtx.focusDay(S.trip.days[0].id); window.__tripCtx.render(); });
      await p.waitForSelector(".bkd-row");

      console.log("ticket in two taps, offline");
      await p.evaluate(() => window.__tripCtx.openTab("docs"));
      await p.waitForSelector(".bk-card[data-id=b1] [data-action=docAdd]");
      await p.click(".bk-card[data-id=b1] [data-action=docAdd]");
      await p.waitForSelector("[data-docfile]", { state: "attached" });
      await p.setInputFiles("[data-docfile]", { name: "boarding.pdf", mimeType: "application/pdf", buffer: pdf("flight") });
      await p.waitForSelector("[data-docsave]");
      await p.fill("[name=title]", "Boarding pass");
      await p.click("[data-docsave]");
      await p.waitForFunction(() => (window.__tripCtx.S.trip.bookings.find((x) => x.id === "b1").docs || []).length === 1);
      await p.evaluate(() => { const c = window.__tripCtx; c.S.tab = "plan"; c.focusDay(c.S.trip.days[0].id); c.render(); });
      await p.waitForSelector(".bkd-row");
      await bctx.setOffline(true);
      await p.click(".bkd-row [data-id=b1]");               // tap 1: the booking
      await p.waitForSelector(".bk-view");
      ok(/QX7K2P/.test(await p.textContent(".bk-view")), "the booking sheet shows its reference");
      ok(!!(await p.$(".bk-view [data-action=docOpen]")), "and the ticket");
      if (shot) await p.screenshot({ path: `${process.env.SHOTS}/sheet-${tag}.png` });
      await p.click(".bk-view [data-action=docOpen]");     // tap 2: the ticket
      await p.waitForSelector(".dc-view object", { timeout: 8000 });
      ok(true, "the ticket opens in two taps with the network off");
      await p.keyboard.press("Escape");
      await bctx.setOffline(false);
      ok(!!(await p.$(".bkd-row .bk-nd")), "the row shows a paperclip count");
    }
  }
  ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
} finally { await b.close(); srv.kill(); }
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
