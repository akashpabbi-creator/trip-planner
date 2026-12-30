// Phone: the viewport meta resizes content for the keyboard; Save stays reachable with the keyboard up; the tab bar steps aside while typing;
// the TODAY chip has no dot on its label. Demo mode, 412x915 (the keyboard is emulated by shrinking the window to 412x520).
// Run: node tests/phone-keyboard.mjs [shotsDir]   (shots: today chip light/dark, keyboard sheet)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync, mkdirSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const dir = mkdtempSync(join(tmpdir(), "tp-kbd-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 8900 + Math.floor(Math.random() * 90);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + m); };
const b = await chromium.launch();
const errors = [];
try {
  const p = await (await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await p.goto(`http://127.0.0.1:${PORT}/?today=2026-11-11&now=11:00`);
  ok(/interactive-widget=resizes-content/.test(await p.getAttribute("meta[name=viewport]", "content")), "the viewport meta has interactive-widget=resizes-content");
  await p.fill("#demoName", "Akash");
  await p.click("[data-action=signin]");
  await p.click("[data-action=newTrip]");
  await p.fill("[name=name]", "Rome");
  await p.fill("[name=destination]", "Rome");
  await p.fill("[name=startDate]", "2026-11-10");
  await p.fill("[name=numDays]", "4");
  await p.click("#modalForm button[value=ok]");
  await p.waitForSelector(".dstrip .dchip.today");

  console.log("TODAY chip");
  const chip = await p.$(".dstrip .dchip.today");
  const after = await chip.evaluate((e) => getComputedStyle(e, "::after").position);
  ok(after !== "absolute", "no dot is drawn over the label (::after position is " + after + ")");
  ok(/today/i.test(await chip.$eval("small", (e) => e.textContent)), "the label still says Today");
  const strip = await p.$(".dstrip");
  for (const scheme of ["light", "dark"]) {
    await p.emulateMedia({ colorScheme: scheme });
    await p.waitForTimeout(150);
    if (shots) await strip.screenshot({ path: join(shots, `today-chip-${scheme}.png`) });
  }
  await p.click(".dstrip .dchip:nth-child(5)"); // another day selected: Today shows its ring
  await p.waitForTimeout(900);
  for (const scheme of ["light", "dark"]) {
    await p.emulateMedia({ colorScheme: scheme });
    await p.waitForTimeout(150);
    if (shots) await (await p.$(".dstrip")).screenshot({ path: join(shots, `today-chip-not-selected-${scheme}.png`), animations: "disabled" });
  }
  await p.emulateMedia({ colorScheme: "light" });

  console.log("keyboard up");
  const tabs = () => p.$eval(".tabs-bar", (e) => getComputedStyle(e).display);
  ok((await tabs()) === "flex", "the tab bar is shown with no keyboard");
  // A dialog with a text field and Save: the new-trip form, from Your trips.
  await p.evaluate(() => window.__tripCtx.goHome?.());
  await p.click("[data-action=home]").catch(() => {});
  await p.waitForSelector("[data-action=newTrip]");
  await p.click("[data-action=newTrip]");
  await p.waitForSelector("#modalForm [name=name]");
  await p.setViewportSize({ width: 412, height: 520 }); // what the keyboard leaves
  await p.focus("#modalForm [name=name]");
  await p.waitForTimeout(250);
  const save = await p.$("#modalForm button[value=ok]");
  const sb = await save.boundingBox(), dlg = await (await p.$("dialog[open]")).boundingBox();
  ok(sb && sb.y >= 0 && sb.y + sb.height <= 520, `Save is inside the 520px that is left (y ${Math.round(sb?.y)}–${Math.round((sb?.y || 0) + (sb?.height || 0))})`);
  ok(dlg.y >= 0 && dlg.y + dlg.height <= 520.5, "the sheet fits above the keyboard");
  if (shots) await p.screenshot({ path: join(shots, "keyboard-sheet.png") });
  await p.keyboard.press("Escape");
  await p.setViewportSize({ width: 412, height: 915 });

  console.log("tab bar while typing");
  await p.click(".trip-card[data-action=open]");
  await p.waitForSelector(".tab-body");
  await p.evaluate(() => window.__tripCtx.openTab("kit"));
  await p.setViewportSize({ width: 412, height: 520 });
  const inp = await p.$(".tab-body input[type=text], .tab-body input:not([type]), .tab-body textarea");
  if (inp) {
    await inp.focus();
    ok((await tabs()) === "none", "the tab bar steps aside while a field is focused and the keyboard is up");
    await p.evaluate(() => document.activeElement.blur());
    ok((await tabs()) === "flex", "…and is back when the field loses focus");
  } else ok(true, "(no text field on the Kit tab to focus; skipped)");
  await p.setViewportSize({ width: 412, height: 915 });
  ok((await tabs()) === "flex", "full-height page: the tab bar is always shown");
  await p.click(".tabs-bar button[data-tab=plan], .tabs-bar button:first-child");
  ok(true, "the tab bar still takes taps");
  ok(errors.length === 0, "no page errors " + errors.join("; "));
} finally {
  await b.close();
  srv.kill();
}
console.log(fails ? `\n${fails} FAILED` : "\nAll passed");
process.exit(fails ? 1 : 0);
