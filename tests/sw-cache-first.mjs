// Service worker serves the app shell from the installed copy (fable review finding 1).
// With a stalled file or every file taking 2 s the app still opens at once; a new release installs whole and takes over.
// Run: node tests/sw-cache-first.mjs   (own static server; service worker registered by hand because the app only does so on https)
import { createRequire } from "module"; import http from "http"; import { readFileSync, existsSync, mkdtempSync, writeFileSync, cpSync } from "fs"; import { tmpdir } from "os"; import { join, extname, dirname } from "path"; import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-swc-")); cpSync(root, dir, { recursive: true, filter: (s) => !/[\\/](\.git|node_modules)([\\/]|$)/.test(s) });
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const T = { ".js": "text/javascript", ".html": "text/html", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/json" };
const w = (ms) => new Promise((r) => setTimeout(r, ms));
let hang = () => false, delay = () => 0, fetched = 0; const seen = []; const stale = {};
const srv = http.createServer(async (q, s) => {
  const f = q.url.split("?")[0], path = f === "/" ? "/index.html" : f; fetched++; seen.push(q.url);
  if (hang(path)) return; const d = delay(path); if (d) await w(d);
  if (stale[path] && !q.url.includes("?r=")) { s.writeHead(200, { "content-type": T[".js"] }); return s.end(stale[path]); } // a CDN edge still handing out the old file
  const fp = join(dir, path); if (!existsSync(fp)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { "content-type": T[extname(path)] || "text/plain", "cache-control": "no-store" }); s.end(readFileSync(fp));
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r)); const U = `http://127.0.0.1:${srv.address().port}/`;
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + m); };
const b = await chromium.launch({ args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
try {
  const p = await (await b.newContext()).newPage(); await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await p.goto(U); await p.evaluate(() => navigator.serviceWorker.register("sw.js"));
  await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 }); await w(1000); await p.reload(); await p.waitForSelector("#demoName");
  const open = async () => { const t = Date.now(); await p.goto(U, { waitUntil: "commit" }); const v = await p.waitForSelector("#demoName", { timeout: 20000 }).then(() => true, () => false); return [v, Date.now() - t]; };
  let r;
  hang = (f) => f === "/phrases-data.js"; r = await open(); ok(r[0] && r[1] < 1500, "one file stalled: the app opens at once (" + r[1] + " ms)");
  hang = () => true; r = await open(); ok(r[0] && r[1] < 1500, "every file stalled: the app opens at once (" + r[1] + " ms)");
  hang = () => false; delay = () => 2000; r = await open(); ok(r[0] && r[1] < 1500, "every file taking 2 s: the app opens at once (" + r[1] + " ms)");
  delay = () => 0;
  // Pages that are not part of the shell come from the network; index.html only stands in when the network fails.
  writeFileSync(join(dir, "connect.html"), "<!doctype html><title>CONNECT PAGE</title><p id=conn>connect</p>");
  await p.goto(U + "connect.html"); ok(await p.locator("#conn").count() === 1, "connect.html opens connect.html, not the trip planner");
  // Install files are asked for with ?r=<cache name> (so a stale copy at a CDN edge is not reused) and stored under the plain name.
  ok(seen.some((u) => /plan\.js\?r=trips-shell-v\d+$/.test(u)), "install fetches files with ?r=<cache name>");
  ok(await p.evaluate(async () => { const k = (await caches.keys()).find((n) => n.startsWith("trips-shell-")); const c = await caches.open(k); return !!(await c.match("plan.js")); }), "and stores them under the plain name");
  // A new release: change the cache name and a script; the update installs whole, takes over, and files now come from the new copy.
  const sw = readFileSync(join(dir, "sw.js"), "utf8"); writeFileSync(join(dir, "sw.js"), sw.replace(/trips-shell-v\d+/, "trips-shell-v9999"));
  stale["/plan.js"] = readFileSync(join(dir, "plan.js"), "utf8"); // the edge keeps serving the old file under its plain name
  writeFileSync(join(dir, "plan.js"), readFileSync(join(dir, "plan.js"), "utf8") + "\nwindow.__rel2 = 1;\n");
  await p.goto(U); await p.waitForSelector("#demoName");
  ok(!(await p.evaluate(() => window.__rel2)), "still the old release in this page");
  const swapped = p.evaluate(() => new Promise((res) => navigator.serviceWorker.addEventListener("controllerchange", () => res(true))));
  await p.evaluate(() => navigator.serviceWorker.getRegistration().then((g) => g.update()));
  ok(await Promise.race([swapped, w(10000).then(() => false)]), "a new release installs and takes over (the page is told, so the notice can show)");
  ok((await p.evaluate(() => caches.keys())).includes("trips-shell-v9999"), "the new release is saved whole");
  await p.reload(); await p.waitForSelector("#demoName");
  ok(await p.evaluate(() => window.__rel2 === 1), "after Refresh the page runs the new release");
} finally { await b.close(); srv.close(); }
console.log(fails ? `\n${fails} failure(s)` : "\nAll cache-first checks passed"); process.exit(fails ? 1 : 0);
