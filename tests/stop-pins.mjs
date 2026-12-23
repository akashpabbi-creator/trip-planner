// Review job 6: a typed stop finds its own pin. One clear match near the day's town is pinned; several or a far one ask; generic names are skipped.
// Run: node tests/stop-pins.mjs   (demo mode in a temp copy, Nominatim faked)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-pin-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 9500 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const row = (lat, lon, name) => ({ lat: String(lat), lon: String(lon), display_name: name });
const FAKE = (q) => {
  q = (q || "").toLowerCase();
  if (q.startsWith("galleria borghese")) return [row(41.9142, 12.4921, "Galleria Borghese, Piazzale Scipione Borghese, Rome"), row(41.9143, 12.4922, "Galleria Borghese, Rome")]; // one place twice
  if (q.startsWith("santa maria")) return [row(41.8896, 12.4770, "Santa Maria in Aracoeli, Rome"), row(41.8969, 12.4731, "Santa Maria sopra Minerva, Rome"), row(41.8893, 12.4698, "Santa Maria in Cosmedin, Rome")];
  if (q.startsWith("trattoria far")) return [row(45.4642, 9.19, "Trattoria Far, Milan")];
  if (q.startsWith("rome")) return [row(41.9028, 12.4964, "Rome, Lazio, Italy")];
  return [];
};
const b = await chromium.launch();
const errors = [], asked = [];
try {
  const shot = process.env.SHOTS;
  for (const [view, vp] of Object.entries({ phone: { width: 390, height: 844 }, tablet: { width: 820, height: 1180 }, laptop: { width: 1366, height: 768 } })) {
    for (const scheme of ["light", "dark"]) {
      if (!shot && (view !== "phone" || scheme !== "light")) continue;
      const tag = `${view}-${scheme}`;
      const bctx = await b.newContext({ viewport: vp, hasTouch: view !== "laptop", isMobile: view === "phone", colorScheme: scheme, locale: "en-IN", timezoneId: "Asia/Kolkata" });
      const p = await bctx.newPage();
      p.on("pageerror", (e) => errors.push(e.message));
      await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
        const u = new URL(r.request().url());
        if (u.hostname === "nominatim.openstreetmap.org") { asked.push(u.searchParams.get("q")); return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(FAKE(u.searchParams.get("q"))) }); }
        return r.fulfill({ status: 200, contentType: "application/json", body: "{}" });
      });
      await p.goto(`http://127.0.0.1:${PORT}/`);
      await p.fill("#demoName", "Akash");
      await p.click("[data-action=signin]");
      await p.click("[data-action=newTrip]");
      await p.fill("[name=name]", "Italy");
      await p.fill("[name=destination]", "Italy");
      await p.fill("[name=startDate]", "2027-04-10");
      await p.fill("[name=numDays]", "3");
      await p.click("#modalForm button[value=ok]");
      await p.waitForSelector(".tab-body");
      await p.waitForTimeout(800);
      await p.evaluate(async () => { const c = window.__tripCtx, S = c.S; await S.store.updateTrip(S.tripId, { days: S.trip.days.map((d, i) => (i === 0 ? { ...d, base: "Rome" } : d)) }); });
      await p.evaluate(() => { const c = window.__tripCtx; c.S.tab = "plan"; c.focusDay(c.S.trip.days[0].id); c.render(); });
      const add = async (text) => {
        await p.evaluate((t) => { const f = document.querySelector("form[data-dayadd]"); f.elements.q.value = t; f.requestSubmit(); }, text);
        await p.waitForTimeout(200);
      };
      const item = (t) => p.evaluate((t) => { const x = window.__tripCtx.S.items.find((i) => i.title === t); return x && { lat: x.lat, lng: x.lng, ask: x.pinAsk?.length || 0, failed: !!x.geoFailed }; }, t);
      const wait = (t, f) => p.waitForFunction(([t, f]) => { const x = window.__tripCtx.S.items.find((i) => i.title === t); return x && (f === "pin" ? Number.isFinite(x.lat) : f === "ask" ? x.pinAsk?.length : x.geoFailed); }, [t, f], { timeout: 15000 });
      console.log(`typed stops (${tag})`);
      await add("Galleria Borghese");
      await wait("Galleria Borghese", "pin");
      const g = await item("Galleria Borghese");
      ok(Math.abs(g.lat - 41.9142) < 0.01 && !g.ask, "Galleria Borghese is pinned (two listings of one place count as one)");
      await add("Lunch");
      await p.waitForTimeout(2500);
      const l = await item("Lunch");
      ok(!Number.isFinite(l.lat) && !l.ask, "Lunch gets no pin and no question");
      ok(!asked.some((q) => /^lunch/i.test(q)), "Lunch is never looked up");
      await add("Santa Maria");
      await wait("Santa Maria", "ask");
      ok((await item("Santa Maria")).ask === 3 && !Number.isFinite((await item("Santa Maria")).lat), "an ambiguous name asks with a short list, unpinned");
      await add("Trattoria Far");
      await wait("Trattoria Far", "ask");
      ok((await item("Trattoria Far")).ask === 1, "one match far from the day's town asks instead of pinning");
      console.log(`choosing (${tag})`);
      const sid = await p.evaluate(() => window.__tripCtx.S.items.find((i) => i.title === "Santa Maria").id);
      ok(await p.locator(".stop-row", { hasText: "Santa Maria" }).textContent().then((t) => /Which place/.test(t)), "the row says Which place?");
      await p.click(`.stop-row[data-id="${sid}"]`);
      await p.waitForSelector(".pin-ask");
      if (shot) await p.screenshot({ path: `${process.env.SHOTS}/ask-${tag}.png` });
      await p.click(".pin-ask .pin-opt >> nth=1");
      await p.waitForTimeout(300);
      const s = await item("Santa Maria");
      ok(Math.abs(s.lat - 41.8969) < 0.01 && !s.ask, "picking an option pins that place and clears the question");
      await bctx.close();
    }
  }
  ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
} finally { await b.close(); srv.kill(); }
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
