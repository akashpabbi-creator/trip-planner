// Runs the real app in a browser against the real sites (demo mode, no sign-in) and checks the travel guide loads and leaves the days empty.
import { chromium } from "playwright";
const TRIPS = [
  { name: "Italy", destination: "Italy", days: 7, start: "2026-11-10" },
  { name: "Rome", destination: "Rome", days: 3, start: "2026-11-10" },
];
const b = await chromium.launch();
let fails = 0;
for (const T of TRIPS) {
  const p = await b.newPage();
  p.on("pageerror", (e) => console.log("  PAGE ERROR", e.message));
  p.on("console", (m) => /warn|error/.test(m.type()) && console.log("  console." + m.type(), m.text().slice(0, 200)));
  await p.goto("http://127.0.0.1:8765/");
  await p.evaluate(() => localStorage.clear());
  await p.reload();
  await p.fill("#demoName", "Akash");
  await p.click("[data-action=signin]");
  await p.click("[data-action=newTrip]");
  await p.fill("[name=name]", T.name);
  await p.fill("[name=destination]", T.destination);
  await p.fill("[name=numDays]", String(T.days));
  await p.fill("[name=startDate]", T.start).catch(() => {});
  await p.click("#modalForm button[value=ok]");
  // Days stay empty: the app no longer fills them for you.
  await p.waitForFunction(() => { const db = JSON.parse(localStorage.getItem("tripplanner-demo-v1") || "{}"); const t = Object.values(db.trips || {})[0]; return t?.guide?.listings?.length; }, null, { timeout: 180000 }).catch(() => console.log("  guide didn't load"));
  await p.waitForTimeout(3000);
  const early = await p.evaluate(() => { const db = JSON.parse(localStorage.getItem("tripplanner-demo-v1")); const t = Object.values(db.trips)[0]; return Object.values(db.items?.[t.id] || {}).filter((i) => i.dayId).length; });
  if (early) { fails++; console.log(`  ❌ ${early} stops were put on days before anyone asked`); }
  const db = await p.evaluate(() => JSON.parse(localStorage.getItem("tripplanner-demo-v1")));
  const trip = Object.values(db.trips)[0];
  const items = Object.values(db.items?.[trip.id] || {});
  console.log(`\n=== App: ${T.name} (${T.days} days from ${T.start}), guide v${trip.guide?.v} with ${trip.guide?.listings?.length} listings`);
  console.log("  weather:", JSON.stringify((trip.weather?.days || []).slice(0, 3)));
  if (!trip.guide?.listings?.length) { fails++; console.log("  ❌ the travel guide returned nothing"); }
  console.log("  ideas:", items.filter((x) => !x.dayId).map((x) => x.title).join(" | "));
  await p.screenshot({ path: `e2e-${T.name}.png`, fullPage: true });
  await p.close();
}
await b.close();
console.log(fails ? `\n${fails} problem(s)` : "\nApp guides look right");
process.exit(fails ? 1 : 0);
