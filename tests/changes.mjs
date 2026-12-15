// "Ask for a change" (changes.js) in demo mode with a mocked Gemini, plus the Claude link in demo mode.
// Run: node tests/changes.mjs   (copies the repo to a temp dir in demo mode and serves it itself)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-changes-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 8900 + Math.floor(Math.random() * 90);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));

let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const b = await chromium.launch();
const errors = [];
let geminiPrompt = "", geminiReply = null;

try {
  const ctxB = await b.newContext({ viewport: { width: 1100, height: 900 } });
  const p = await ctxB.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
    const u = new URL(r.request().url());
    if (u.hostname === "generativelanguage.googleapis.com") {
      geminiPrompt = JSON.parse(r.request().postData()).contents[0].parts[0].text;
      return r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: "```json\n" + JSON.stringify(geminiReply) + "\n```" }] } }] }) });
    }
    if (u.hostname === "nominatim.openstreetmap.org") return r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify([{ lat: "41.9", lon: "12.5" }]) });
    return r.fulfill({ status: 404, body: "" });
  });
  await p.goto(`http://127.0.0.1:${PORT}/`);
  await p.fill("#demoName", "Akash");
  await p.click("[data-action=signin]");
  await p.click("[data-action=newTrip]");
  await p.fill("[name=name]", "Rome");
  await p.fill("[name=destination]", "Rome");
  await p.fill("[name=numDays]", "3");
  await p.fill("[name=startDate]", "2026-11-10");
  await p.click("#modalForm button[value=ok]");
  await p.waitForSelector(".tab-body");
  const ids = await p.evaluate(async () => {
    const c = window.__tripCtx, S = c.S, d = S.trip.days, ids = {};
    const mk = async (k, data) => (ids[k] = await S.store.addItem(S.tripId, { description: "", image: "", siteName: "", url: "", time: "", cost: 0, mustDo: false, notes: "", durationMin: 60, addedBy: S.me.email, addedByName: S.me.name, addedAt: Date.now(), ...c.stampMe(), ...data }));
    await mk("a", { title: "Colosseum", category: "sight", location: "Rome", lat: 41.89, lng: 12.49, dayId: d[0].id, order: 1 });
    await mk("b", { title: "Pantheon", category: "sight", location: "Rome", lat: 41.9, lng: 12.47, dayId: d[0].id, order: 2 });
    return ids;
  });

  console.log("the box");
  ok(!(await p.$("#changeInput")), "the Plan tab no longer carries the box");
  await p.evaluate(() => window.__tripCtx.openAsk());
  await p.waitForSelector(".ask-screen #changeInput");
  ok(await p.isVisible("#changeInput") && /Ask for a change/.test(await p.getAttribute("#changeInput", "placeholder")), "the Ask screen has the change line");
  ok(await p.isVisible("[data-action=chgClaude]") && !(await p.$("[data-action=chgGemini]")), "Ask Claude is there; no Ask Gemini without a key");
  await p.evaluate(() => window.__tripCtx.S.store.updatePrivate(window.__tripCtx.S.me.email, { ai: { key: "K", model: "m" } }));
  await p.waitForTimeout(300);
  await p.fill("#changeInput", "make Day 1 slower");
  await p.evaluate(() => window.__tripCtx.render());
  ok((await p.inputValue("#changeInput")) === "make Day 1 slower" && (await p.isVisible("[data-action=chgGemini]")), "text survives a re-render and keeps the buttons showing; Ask Gemini appears with a key");

  console.log("Ask Gemini (mocked)");
  geminiReply = { kind: "changes", summary: "Moved the Pantheon to Day 2 and gave Day 1 a late start.", ops: [
    { type: "move", itemId: ids.b, toDay: 2, why: "Day 1 is packed." },
    { type: "day", day: 1, notes: "Slow start." },
    { type: "move", itemId: "ghost", toDay: 1 },
    { type: "teleport", itemId: ids.a },
    { type: "add", place: { name: "Gelato", category: "food", location: "Rome", veg: "no" }, toDay: 2 },
  ] };
  await p.click("[data-action=chgGemini]");
  await p.waitForSelector("#undoBar");
  ok(/make Day 1 slower/.test(geminiPrompt) && /vegetarian/i.test(geminiPrompt) && /itemId/.test(geminiPrompt) && geminiPrompt.includes(ids.b), "prompt has the request, the veg rule, the op formats and the plan with ids");
  ok(!(await p.$(".smart-banner[data-action=chgOpen]")) && !(await p.evaluate(() => window.__tripCtx.S.trip.changes)), "nothing waits for review: the changes are already applied");
  const after = await p.evaluate((id) => ({ day: window.__tripCtx.S.trip.days.findIndex((d) => d.id === window.__tripCtx.S.items.find((i) => i.id === id).dayId) + 1, notes: window.__tripCtx.S.trip.days[0].notes, gelato: window.__tripCtx.S.items.find((i) => i.title === "Gelato") }), ids.b);
  ok(after.day === 2 && after.notes === "Slow start." && after.gelato, "the valid changes are applied straight away (move, day note, new place)");
  const bar = (await p.textContent("#undoBar")).replace(/\s+/g, " ");
  ok(/Gemini changed 3 things for “make Day 1 slower”/.test(bar), "the bar names Gemini and the count: " + bar);
  ok(/no vegetarian options confirmed/.test(bar) && /Skipped “Move “a stop that's no longer here”/.test(bar.replace(/\s+/g, " ")), "warnings: the no-veg place and the changes that could not be applied are listed, nothing blocked");
  ok(await p.isVisible("#undoBar [data-action=aiUndo]"), "an Undo button");
  ok(await p.evaluate(() => window.__tripCtx.S.activity.some((a) => /Gemini changed the plan \(3 changes\)/.test(a.text))), "an activity entry says what changed");
  console.log("Undo");
  await p.click("[data-action=aiUndo]");
  await p.waitForFunction(() => !window.__tripCtx.S.trip.undo, null, { timeout: 10000 });
  await p.waitForTimeout(500);
  const back = await p.evaluate((id) => ({ day: window.__tripCtx.S.trip.days.findIndex((d) => d.id === window.__tripCtx.S.items.find((i) => i.id === id).dayId) + 1, notes: window.__tripCtx.S.trip.days[0].notes || "", gelato: window.__tripCtx.S.items.some((i) => i.title === "Gelato"), undid: window.__tripCtx.S.activity.some((a) => /undid Gemini's changes/.test(a.text)) }), ids.b);
  ok(back.day === 1 && back.notes === "" && !back.gelato, "Undo puts the move, the day note and the new place back");
  ok(back.undid && !(await p.$("#undoBar")), "Undo is in Activity and the bar is gone");
  console.log("Keep");
  await p.fill("#changeInput", "make Day 1 slower");
  await p.click("[data-action=chgGemini]");
  await p.waitForSelector("#undoBar");
  await p.click("[data-action=aiKeep]");
  await p.waitForFunction(() => !window.__tripCtx.S.trip.undo, null, { timeout: 5000 });
  ok(await p.evaluate((id) => window.__tripCtx.S.items.find((i) => i.id === id).dayId === window.__tripCtx.S.trip.days[1].id, ids.b), "Keep dismisses the bar and the changes stay");

  console.log("Gemini quota / failure");
  geminiReply = { summary: "nothing", ops: [] };
  await p.fill("#changeInput", "do nothing");
  await p.press("#changeInput", "Enter");
  await p.waitForFunction(() => /couldn't do that|no changes/i.test(document.getElementById("toast").textContent), null, { timeout: 5000 });
  ok(!(await p.evaluate(() => window.__tripCtx.S.trip.changes)), "an answer with no changes says so and stores nothing");

  console.log("Ask Claude without the link: copy, paste back");
  await p.evaluate(() => { window.open = () => null; navigator.clipboard.writeText = async (t) => { window.__copied = t; }; });
  await p.fill("#changeInput", "add a rest day on day 3");
  await p.click("[data-action=chgClaude]");
  await p.waitForSelector("#modalForm button[value=cancel]");
  ok(/Connect once and every Claude button opens Claude with your trip ready\./.test(await p.textContent("#modalForm")) && (await p.textContent("#modalForm button[value=cancel]")) === "Not now", "first Ask Claude with the link off offers to connect (the nudge)");
  await p.click("#modalForm button[value=cancel]");
  await p.waitForSelector("#modalForm textarea[name=answer]");
  const copied = await p.evaluate(() => window.__copied);
  ok(/add a rest day on day 3/.test(copied) && copied.includes(ids.a) && /"type":"move"/.test(copied) && /vegetarian/.test(copied), "copied request has the ask, the plan with ids and the change formats");
  await p.fill("textarea[name=answer]", "```json\n" + JSON.stringify({ kind: "changes", summary: "Day 3 is a rest day.", ops: [{ type: "day", day: 3, title: "Rest day", why: "You asked." }, { type: "check", text: "Book dinner", group: "todo" }] }) + "\n```");
  await p.click("#modalForm button[value=ok]");
  await p.waitForFunction(() => window.__tripCtx.S.trip.undo?.source === "Claude", null, { timeout: 5000 });
  ok(/Claude changed 2 things for “add a rest day on day 3”/.test((await p.textContent("#undoBar")).replace(/\s+/g, " ")), "pasted answer is applied: 'Claude changed 2 things'");
  ok(await p.evaluate(() => window.__tripCtx.S.trip.checklist?.length === 1 && window.__tripCtx.S.trip.days[2].title === "Rest day"), "a check op creates trip.checklist and the day is renamed");
  await p.click("[data-action=aiUndo]");
  await p.waitForFunction(() => !window.__tripCtx.S.trip.checklist?.length && !window.__tripCtx.S.trip.days[2].title, null, { timeout: 5000 });
  ok(true, "Undo removes the to-do and the day name");

  console.log("Ask Claude again: no nudge, straight to copy/paste");
  await p.fill("#changeInput", "another thing");
  await p.click("[data-action=chgClaude]");
  await p.waitForSelector("#modalForm textarea[name=answer]");
  ok(true, "the nudge shows only once");
  await p.click("[data-close]");

  console.log("Connect from the nudge: Connect continues straight to Claude");
  await p.evaluate(() => { localStorage.removeItem("tp-claude-nudged"); window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; }; });
  await p.evaluate(() => window.__tripCtx.S.store.updatePrivate(window.__tripCtx.S.me.email, { ai: null }));
  await p.setViewportSize({ width: 390, height: 800 });
  await p.fill("#changeInput", "swap two stops");
  await p.click("[data-action=chgClaude]");
  await p.waitForSelector("#modalForm button[value=cancel]");
  await p.click("#modalForm button[value=ok]");
  await p.waitForFunction(() => window.__opened.length === 1, null, { timeout: 10000 });
  const tok = await p.evaluate(() => window.__tripCtx.bridgeToken());
  const u0 = await p.evaluate(() => window.__opened[0]);
  const q0 = decodeURIComponent(u0.split("?q=")[1] || "");
  ok(u0.startsWith("https://claude.ai/new?q=") && q0.includes("token: " + tok) && q0.includes("Request: Please handle our new request in the trip planner: swap two stops"), "Connect opens claude.ai/new?q= with the token and the request");
  ok((await p.evaluate(() => window.__copied)) === q0, "the clipboard holds the same text");
  ok(await p.evaluate(() => window.__tripCtx.bridgeAsk()?.request === "swap two stops"), "the request is saved for Claude too");

  console.log("Claude link in demo mode");
  await p.waitForFunction((t) => JSON.parse(localStorage.getItem("tripplanner-demo-v1")).bridges[t]?.snapshot, tok, { timeout: 10000 });
  ok(true, "demo bridge gets a snapshot");
  await p.evaluate((t) => window.__demoBridgePush(t, { id: "d1", at: Date.now(), json: JSON.stringify({ kind: "review", summary: "Fine.", suggestions: [{ title: "Eat more pasta", detail: "Always.", action: { type: "none" } }] }) }), tok);
  await p.waitForFunction(() => window.__tripCtx.S.trip.aiReview?.source === "Claude", null, { timeout: 5000 });
  ok(/Claude sent a review/.test(await p.textContent("#toast")), "inbox entry becomes a review: " + (await p.textContent("#toast")));
  ok(await p.evaluate((t) => JSON.parse(localStorage.getItem("tripplanner-demo-v1")).bridges[t].inbox.length === 0, tok), "inbox emptied");
  await p.evaluate((t) => window.__demoBridgePush(t, { id: "d2", at: Date.now(), json: "not json" }), tok);
  await p.waitForFunction(() => /couldn't use/.test(document.getElementById("toast").textContent), null, { timeout: 5000 });
  ok(true, "garbage in the inbox gives a plain-words toast, no crash");
  const del = await p.evaluate(async (t) => { await window.__tripCtx.S.store.deleteTrip(window.__tripCtx.S.tripId, window.__tripCtx.bridgeToken()); return JSON.parse(localStorage.getItem("tripplanner-demo-v1")).bridges[t]; }, tok);
  ok(del === undefined, "deleting the trip deletes its bridge doc");
} catch (e) {
  fails++;
  console.log("  FAIL exception:", e.stack || e.message);
}
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await b.close();
srv.kill();
console.log(fails ? `\n${fails} failure(s)` : "\nAll changes checks passed");
process.exit(fails ? 1 : 0);
