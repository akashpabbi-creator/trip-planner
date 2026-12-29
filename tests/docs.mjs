// Job 6: Bookings and documents. Add a file to a booking, one file one document (hash), Drive filing (subfolder, name, move on date change),
// synced copy on a second phone, offline open, remove with Undo, To book list, stop sheet. Drive is mocked.
// Run: node tests/docs.mjs   (demo mode in a temp copy)
import { createRequire } from "module";
import { execSync, spawn } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("/opt/node-tools/node_modules/playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "tp-docs-"));
execSync(`cp -r "${root}/." "${dir}" && rm -rf "${dir}/.git"`);
writeFileSync(join(dir, "config.js"), "window.FIREBASE_CONFIG = null;\n");
const PORT = 9090 + Math.floor(Math.random() * 100);
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: dir, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
let fails = 0;
const ok = (c, msg) => { if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); };
const b = await chromium.launch();
const errors = [];
const drive = []; // every Drive call: { m, url, body }
const pdf = (text) => Buffer.from(`%PDF-1.4\n% ${text}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF`);
const route = (page) => page.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
  const u = r.request().url(), m = r.request().method(), body = r.request().postData() || "";
  if (/googleapis\.com\/(upload\/)?drive\/v3\/files/.test(u)) {
    drive.push({ m, u: decodeURIComponent(u), body });
    const j = (o) => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(o) });
    if (/PICKFAIL\w*\/copy/.test(u)) return r.fulfill({ status: 403, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: "{\"error\":{\"message\":\"copy refused\"}}" });
    if (m === "GET" && /alt=media/.test(u)) return r.fulfill({ status: 200, contentType: "application/pdf", headers: { "access-control-allow-origin": "*" }, body: "bytes of " + (u.match(/files\/([^?/]+)/) || [])[1] });
    if (m === "GET") return j({ files: [] });
    if (/uploadType=multipart/.test(u)) { const name = (body.match(/"name":"([^"]+)"/) || [])[1]; return j({ id: "file" + drive.length, name, webViewLink: "https://drive.google.com/file/d/file" + drive.length + "/view" }); }
    if (m === "POST") { const name = (body.match(/"name":"([^"]+)"/) || [])[1]; return j({ id: "sub-" + name, name, webViewLink: "https://drive.google.com/x" }); }
    return j({ id: (u.match(/files\/([^?/]+)/) || [])[1], webViewLink: "https://drive.google.com/file/d/moved/view" });
  }
  return r.fulfill({ status: 200, contentType: "application/json", body: "{}" });
});
try {
  const bctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await bctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await route(p);
  await p.goto(`http://127.0.0.1:${PORT}/`);
  await p.fill("#demoName", "Akash");
  await p.click("[data-action=signin]");
  await p.click("[data-action=newTrip]");
  await p.fill("[name=name]", "Rome");
  await p.fill("[name=destination]", "Rome");
  await p.fill("[name=startDate]", "2026-11-10");
  await p.fill("[name=numDays]", "3");
  await p.click("#modalForm button[value=ok]");
  await p.waitForSelector(".tab-body");
  await p.waitForTimeout(1200);
  const C = (fn, arg) => p.evaluate(fn, arg);
  const ids = await C(async () => {
    const c = window.__tripCtx, S = c.S;
    const d0 = S.trip.days[0].id;
    const s1 = await S.store.addItem(S.tripId, { title: "Colosseum", category: "sight", dayId: d0, order: 1, time: "10:00", durationMin: 90, cost: 0, lat: 41.89, lng: 12.49, toBook: { deadline: "2026-11-01", note: "book 2 weeks ahead" }, addedBy: S.me.email, addedAt: Date.now() });
    await S.store.updateTrip(S.tripId, {
      driveFolder: { id: "root1", name: "Rome - November 2026", url: "https://drive.google.com/drive/folders/root1", by: S.me.email },
      bookings: [{ id: "bk1", kind: "train", title: "Train Rome to Florence", start: "2026-11-11T09:00", end: "2026-11-11T10:30", from: "Rome", to: "Florence", currency: "INR" },
                 { id: "bk2", kind: "hotel", title: "Hotel Roma", start: "2026-11-10T14:00", end: "2026-11-12T11:00", currency: "INR" }],
    });
    S.aiUser = true;
    return { s1 };
  });
  await p.waitForTimeout(500);

  console.log("hub rows and the screen");
  await p.click(".tabs-bar [data-tab=trip]");
  const rows = await p.$$eval(".hub-list .hr-t b", (e) => e.map((x) => x.textContent.trim()));
  ok(rows.includes("Bookings and documents") && rows.includes("To book and to do"), "Trip lists Bookings and documents and To book and to do");
  await p.click(".hub-list [data-tab=docs]");
  await p.waitForSelector("#bk-sec");
  ok((await p.$$(".dc-filters button")).length === 5, "filters: All, Flights, Stays, Tickets, Papers");
  ok(!!(await p.$("#dc-handy")), "an Always handy group");
  const order = await p.$$eval("#bk-sec .bk-card .bk-title", (e) => e.map((x) => x.textContent.trim()));
  ok(order[0] === "Hotel Roma" && order[1] === "Train Rome to Florence", "bookings are in time order: " + order.join(" | "));
  await p.click("[data-action=docFilter][data-id=stays]");
  ok((await p.$$("#bk-sec .bk-card")).length === 1, "the Stays filter shows only the hotel");
  await p.click("[data-action=docFilter][data-id=all]");

  console.log("add a document to a booking");
  await p.click(".bk-card[data-id=bk1] [data-action=docAdd]");
  await p.waitForSelector("[data-docfile]", { state: "attached" });
  await p.setInputFiles("[data-docfile]", { name: "tickets.pdf", mimeType: "application/pdf", buffer: pdf("train") });
  await p.waitForSelector("[data-docsave]");
  ok((await p.inputValue("[name=parent]")) === "booking:bk1", "belongs to the booking it was added from");
  ok((await p.inputValue("[name=kind]")) === "flight", "a train booking suggests the transport type");
  await p.fill("[name=title]", "Train tickets, Rome to Florence");
  await p.click("[data-docsave]");
  await p.waitForFunction(() => (window.__tripCtx.S.trip.bookings.find((x) => x.id === "bk1").docs || []).length === 1);
  await p.waitForFunction(() => window.__tripCtx.S.trip.bookings.find((x) => x.id === "bk1").docs[0].inDrive === true, null, { timeout: 15000 });
  const d1 = await C(() => window.__tripCtx.S.trip.bookings.find((x) => x.id === "bk1").docs[0]);
  ok(d1.kind === "flight" && d1.chunks === 1 && d1.hash && d1.size > 0, "the record has type, one chunk, hash and size");
  ok(d1.driveName === "2026-11-11 Train tickets, Rome to Florence.pdf", "Drive name is date + name: " + d1.driveName);
  ok(d1.driveSub === "Flights and transport", "filed in the Flights and transport subfolder");
  ok(drive.some((x) => x.m === "POST" && /Flights and transport/.test(x.body) && /root1/.test(x.body)), "that subfolder was made inside the trip folder");
  ok(drive.some((x) => /uploadType=multipart/.test(x.u) && /sub-Flights and transport/.test(x.body)), "the file was uploaded into the subfolder");
  ok(/Train tickets/.test(await p.textContent(".bk-card[data-id=bk1]")), "the booking row shows its document");

  console.log("one document, one file");
  const uploads = () => drive.filter((x) => /uploadType=multipart/.test(x.u)).length;
  const n0 = uploads();
  await p.click("#dc-handy [data-action=docAdd]");
  await p.setInputFiles("[data-docfile]", { name: "copy-of-tickets.pdf", mimeType: "application/pdf", buffer: pdf("train") });
  await p.waitForSelector("[data-docsave]");
  await p.click("[data-docsave]");
  await p.waitForFunction(() => (window.__tripCtx.S.trip.papers || []).length === 1);
  const papers = await C(() => window.__tripCtx.S.trip.papers);
  ok(papers[0].id === d1.id, "the same file attached to Always handy keeps the same document id");
  await p.waitForTimeout(2500);
  ok(uploads() === n0, "no second upload to Drive");

  console.log("moving the booking updates the file name in Drive");
  await C(() => { const S = window.__tripCtx.S; return S.store.txTrip(S.tripId, (c) => ({ bookings: c.bookings.map((x) => (x.id === "bk1" ? { ...x, start: "2026-11-12T09:00" } : x)) })); });
  await p.waitForFunction(() => window.__tripCtx.S.trip.bookings.find((x) => x.id === "bk1").docs[0].driveName === "2026-11-12 Train tickets, Rome to Florence.pdf", null, { timeout: 15000 });
  ok(drive.some((x) => x.m === "PATCH" && /2026-11-12 Train tickets/.test(x.body)), "Drive file renamed with the new date");

  console.log("viewer and offline");
  await p.click("[data-action=docOpen]");
  await p.waitForSelector(".dc-view");
  ok(!!(await p.$(".dc-view object")) && /Train tickets/.test(await p.textContent(".dc-view")), "the viewer shows the PDF");
  ok(!!(await p.$("[data-docrename]")) && !!(await p.$("[data-docreplace]")) && !!(await p.$("[data-docremove]")), "rename, replace and remove are offered");
  await p.keyboard.press("Escape");
  await bctx.setOffline(true);
  await C(() => window.__tripCtx.S.items); // still usable
  await p.click(".bk-card[data-id=bk1] [data-action=docOpen]");
  await p.waitForSelector(".dc-view object");
  ok(true, "opens with the network off");
  await p.keyboard.press("Escape");
  await bctx.setOffline(false);

  console.log("synced copy on a second phone");
  const p2 = await bctx.newPage();
  p2.on("pageerror", (e) => errors.push(e.message));
  await route(p2);
  await C(() => { const S = window.__tripCtx.S; return S.store.txTrip(S.tripId, (c) => ({ members: [...c.members, "sanj@demo"] })); });
  await p2.goto(`http://127.0.0.1:${PORT}/`);
  await p2.fill("#demoName", "Sanj");
  await p2.click("[data-action=signin]");
  await p2.waitForFunction(() => window.__tripCtx?.S.trips.length === 1);
  await p2.evaluate((id) => window.__tripCtx.openTrip(id), await C(() => window.__tripCtx.S.tripId));
  await p2.waitForSelector(".tab-body");
  await p2.evaluate(() => caches.delete("trips-docs-v1"));
  await p2.evaluate(() => window.__tripCtx.openTab("docs"));
  await p2.waitForSelector(".bk-card[data-id=bk1] [data-action=docOpen]");
  await p2.click(".bk-card[data-id=bk1] [data-action=docOpen]");
  await p2.waitForSelector(".dc-view object", { timeout: 8000 });
  ok(true, "her phone opens the document from the synced chunks (own cache emptied first)");
  await p2.keyboard.press("Escape");
  await p2.close();

  console.log("a stop: To book, then a booking prefilled");
  await C(() => window.__tripCtx.openTab("tobook"));
  await p.waitForSelector(".tb-row");
  ok(/Colosseum/.test(await p.textContent(".tb-row")) && /book by/.test(await p.textContent(".tb-row")), "the To book list shows the stop and its deadline");
  await p.click(".tb-row [data-action=tbBook]");
  await p.waitForSelector(".bk-form");
  ok((await p.inputValue("[name=title]")) === "Colosseum" && /2026-11-10T10:00/.test(await p.inputValue("[name=start]")), "Add booking is prefilled with the stop and its date");
  await p.click("#modalForm button[value=ok]");
  await p.waitForFunction((id) => !window.__tripCtx.S.items.find((x) => x.id === id).toBook, ids.s1);
  ok(true, "saving the booking clears To book on the stop");
  const tag = await C((id) => { const c = window.__tripCtx; return c.S.items.find((x) => x.id === id).toBook === null; }, ids.s1);
  ok(tag, "the stop is Booked, not To book");

  console.log("remove with Undo");
  await C(() => window.__tripCtx.openTab("docs"));
  await p.click(".bk-card[data-id=bk1] [data-action=docOpen]");
  await p.click("[data-docremove]");
  await p.waitForFunction(() => !(window.__tripCtx.S.trip.bookings.find((x) => x.id === "bk1").docs || []).length);
  ok((await C(() => (window.__tripCtx.S.trip.papers || []).length)) === 1, "removing it from the booking keeps the Always handy copy");
  await p.click(".stop-undo button");
  await p.waitForFunction(() => (window.__tripCtx.S.trip.bookings.find((x) => x.id === "bk1").docs || []).length === 1);
  ok(true, "Undo puts it back");
  await C(async () => { const c = window.__tripCtx; await c.S.store.txTrip(c.S.tripId, (t) => ({ papers: [] })); });
  await p.click(".bk-card[data-id=bk1] [data-action=docOpen]");
  await p.click("[data-docremove]");
  await p.waitForFunction(() => (window.__tripCtx.S.trip.docTrash || []).length === 1);
  ok(true, "the last copy goes to a trash list (Drive file trashed and synced copy deleted after the Undo window)");
  await p.click(".stop-undo button");
  await p.waitForFunction(() => !(window.__tripCtx.S.trip.docTrash || []).length);
  ok(true, "Undo cancels the pending trash");
  console.log("links the connector attached are never moved, renamed or trashed");
  const before = drive.length;
  await C(async () => { const S = window.__tripCtx.S; await S.store.txTrip(S.tripId, (c) => ({
    bookings: c.bookings.map((x) => (x.id === "bk2" ? { ...x, docs: [
      { id: "dl1", title: "Hotel voucher", kind: "stay", url: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQ/view", driveId: "1AbCdEfGhIjKlMnOpQ", inDrive: true, linkOnly: true, chunks: 0, by: "claude@x" },
      { id: "dl2", title: "Old connector link", kind: "stay", url: "https://drive.google.com/file/d/9ZyXwVuTsRqPoNmLk/view", driveId: "9ZyXwVuTsRqPoNmLk", inDrive: true, chunks: 0, by: "claude@x" },
      { id: "dl3", title: "Booking page", kind: "other", url: "https://example.com/booking/1", chunks: 0, by: "claude@x" }] } : x)) })); });
  await C(async () => { await window.__tripCtx.fileDocs(true); });
  await p.waitForTimeout(1500);
  ok(drive.length === before, "filing makes no Drive call for linked files (no move, rename, upload or trash): " + drive.slice(before).map((x) => x.m + " " + x.u).join(" | "));
  await C(() => { window.__tripCtx.$modal.close(); window.__tripCtx.openTab("docs"); });
  await p.waitForSelector(".bk-card[data-id=bk2] [data-id=dl3]");
  await p.click(".bk-card[data-id=bk2] [data-action=docOpen][data-id=dl3]");
  await p.waitForFunction(() => /Booking page/.test(document.querySelector(".dc-view")?.textContent || ""));
  ok(/Open link/.test(await p.textContent(".dc-view")) && !/Not in Drive yet/.test(await p.textContent(".dc-view")), "a non-Drive link says Open link, not Open in Drive or Not in Drive yet");
  await p.click("[data-close]");
  await p.click(".bk-card[data-id=bk2] [data-action=docOpen][data-id=dl1]");
  await p.waitForFunction(() => /Hotel voucher/.test(document.querySelector(".dc-view")?.textContent || ""));
  ok(/Open in Drive/.test(await p.textContent(".dc-view")), "a Drive link still says Open in Drive");
  await p.click("[data-docremove]");
  await p.waitForFunction(() => (window.__tripCtx.S.trip.docTrash || []).some((t) => t.id === "dl1"));
  ok(!(await C(() => window.__tripCtx.S.trip.docTrash.find((t) => t.id === "dl1").driveId)), "removing a linked document never queues a Drive trash for it");
  console.log("replacing a linked file makes an app file of its own and never touches the link");
  const before2 = drive.length;
  await C(() => { window.__tripCtx.$modal.close(); window.__tripCtx.openTab("docs"); });
  await p.click(".bk-card[data-id=bk2] [data-action=docOpen][data-id=dl2]");
  await p.waitForFunction(() => /Old connector link/.test(document.querySelector(".dc-view")?.textContent || ""));
  await p.click("[data-docreplace]");
  await p.setInputFiles("[data-docfile]", { name: "mine.pdf", mimeType: "application/pdf", buffer: pdf("mine") });
  await p.waitForFunction(() => { const d = window.__tripCtx.S.trip.bookings.find((x) => x.id === "bk2").docs.find((x) => x.id === "dl2"); return d.inDrive === true && d.driveId && d.driveId !== "9ZyXwVuTsRqPoNmLk"; }, null, { timeout: 15000 });
  ok(!drive.slice(before2).some((x) => /9ZyXwVuTsRqPoNmLk/.test(x.u)), "the linked Drive file got no rename, move or content change; the replacement was uploaded as a new file");
  console.log("a file picked from Drive is still filed, but removing or replacing the document never trashes or overwrites the original");
  const before3 = drive.length;
  await C(async () => { const S = window.__tripCtx.S; await S.store.txTrip(S.tripId, (c) => ({
    bookings: c.bookings.map((x) => (x.id === "bk2" ? { ...x, docs: [...x.docs, { id: "dp1", title: "Picked passport", kind: "paper", name: "passport.pdf", ext: "pdf", mime: "application/pdf", size: 900, hash: "h-picked", chunks: 0, url: "https://drive.google.com/file/d/PICKED123456789/view", driveId: "PICKED123456789", driveName: "passport.pdf", inDrive: true, picked: true, by: "me" }] } : x)) })); });
  await C(() => { window.__tripCtx.$modal.close(); window.__tripCtx.openTab("docs"); });
  await p.click(".bk-card[data-id=bk2] [data-action=docOpen][data-id=dp1]");
  await p.waitForFunction(() => /Picked passport/.test(document.querySelector(".dc-view")?.textContent || ""));
  await p.click("[data-docremove]");
  await p.waitForFunction(() => (window.__tripCtx.S.trip.docTrash || []).some((t) => t.id === "dp1"));
  await p.waitForTimeout(1200);
  await C(async () => { await window.__tripCtx.fileDocs(true); });
  ok(!drive.slice(before3).some((x) => /PICKED123456789/.test(x.u) && (x.m === "DELETE" || /trashed/.test(x.body))) && !(await C(() => window.__tripCtx.S.trip.docTrash.find((t) => t.id === "dp1").driveId)), "removing a picked document queues no Drive trash and no trash call reaches the original");
  await C(async () => { const S = window.__tripCtx.S; await S.store.txTrip(S.tripId, (c) => ({ docTrash: [], bookings: c.bookings.map((x) => (x.id === "bk2" ? { ...x, docs: [...x.docs.filter((d) => d.id !== "dp1"), { id: "dp2", title: "Picked visa", kind: "paper", name: "visa.pdf", ext: "pdf", mime: "application/pdf", size: 900, hash: "h-picked2", chunks: 0, url: "https://drive.google.com/file/d/PICKED222222222/view", driveId: "PICKED222222222", driveName: "visa.pdf", inDrive: true, picked: true, by: "me" }] } : x)) })); });
  const before4 = drive.length;
  await C(() => { window.__tripCtx.$modal.close(); window.__tripCtx.openTab("docs"); });
  await p.click(".bk-card[data-id=bk2] [data-action=docOpen][data-id=dp2]");
  await p.waitForFunction(() => /Picked visa/.test(document.querySelector(".dc-view")?.textContent || ""));
  await p.click("[data-docreplace]");
  await p.setInputFiles("[data-docfile]", { name: "visa2.pdf", mimeType: "application/pdf", buffer: pdf("visa2") });
  await p.waitForFunction(() => { const d = window.__tripCtx.S.trip.bookings.find((x) => x.id === "bk2").docs.find((x) => x.id === "dp2"); return d.inDrive === true && d.driveId && d.driveId !== "PICKED222222222" && !d.picked; }, null, { timeout: 15000 });
  ok(!drive.slice(before4).some((x) => /PICKED222222222/.test(x.u) && (/upload/.test(x.u) || /trashed/.test(x.body))), "replacing a picked document uploads a new Drive file and never writes to the original");
  console.log("picking from Drive copies the file into the trip folder and leaves the original alone");
  const stubPicker = (f) => C((f) => {
    window.google = { picker: { ViewId: { DOCS: 1 }, Action: { PICKED: "picked", CANCEL: "cancel" },
      DocsView: class { setIncludeFolders() { return this; } },
      PickerBuilder: class { addView() { return this; } setOAuthToken() { return this; } setDeveloperKey() { return this; } setAppId() { return this; } setTitle() { return this; }
        setCallback(cb) { this.cb = cb; return this; } build() { return { setVisible: () => setTimeout(() => this.cb({ action: "picked", docs: [f] }), 10) }; } } } };
  }, f);
  const pickOne = async (f, title) => {
    await stubPicker(f);
    await C(() => { window.__tripCtx.$modal.close(); window.__tripCtx.openTab("docs"); });
    await p.click("#dc-handy [data-action=docAdd]");
    await p.click("[data-docpick=drive]");
    await p.waitForSelector("[data-docsave]");
    await p.fill("[name=title]", title);
    await p.click("[data-docsave]");
  };
  const toastText = () => p.evaluate(() => [...document.querySelectorAll(".toast, #toast, [role=status]")].map((x) => x.textContent).join(" | "));
  const before5 = drive.length;
  await pickOne({ id: "PICKSMALL12345", name: "small.pdf", mimeType: "application/pdf", sizeBytes: "500", url: "https://drive.google.com/file/d/PICKSMALL12345/view" }, "Small pick");
  await p.waitForFunction(() => { const d = (window.__tripCtx.S.trip.papers || []).find((x) => x.title === "Small pick"); return d && d.inDrive && d.driveId && d.driveId !== "PICKSMALL12345"; }, null, { timeout: 15000 });
  await p.waitForTimeout(1500);
  const sm = await C(() => window.__tripCtx.S.trip.papers.find((x) => x.title === "Small pick"));
  ok(drive.slice(before5).some((x) => x.m === "POST" && /PICKSMALL12345\/copy/.test(x.u)) && !drive.slice(before5).some((x) => /uploadType=multipart/.test(x.u)) && sm.chunks >= 1, "a small file is copied by Google (full quality), no upload of the reduced phone copy, and the bytes are still saved for offline");
  ok(!drive.slice(before5).some((x) => /PICKSMALL12345/.test(x.u) && x.m !== "GET" && !/\/copy/.test(x.u)), "the small original only got a download and the copy call");
  const before6 = drive.length;
  await pickOne({ id: "PICKBIG123456", name: "big.pdf", mimeType: "application/pdf", sizeBytes: String(9 * 1024 * 1024), url: "https://drive.google.com/file/d/PICKBIG123456/view" }, "Big pick");
  await p.waitForFunction(() => (window.__tripCtx.S.trip.papers || []).some((x) => x.title === "Big pick" && x.driveId), null, { timeout: 15000 });
  const big = await C(() => window.__tripCtx.S.trip.papers.find((x) => x.title === "Big pick"));
  ok(drive.slice(before6).some((x) => x.m === "POST" && /PICKBIG123456\/copy/.test(x.u)) && big.driveId !== "PICKBIG123456" && big.inDrive && !big.linkOnly, "a big file is copied by Google and the document points at the copy");
  await p.waitForTimeout(1500);
  ok(!drive.slice(before6).some((x) => /PICKBIG123456/.test(x.u) && x.m !== "GET" && !/\/copy/.test(x.u)), "the big original is never renamed, moved or trashed");
  console.log("when Google refuses the copy");
  const before7 = drive.length;
  await pickOne({ id: "PICKFAILSM12345", name: "refused.pdf", mimeType: "application/pdf", sizeBytes: "500", url: "https://drive.google.com/file/d/PICKFAILSM12345/view" }, "Refused small");
  await p.waitForFunction(() => { const d = (window.__tripCtx.S.trip.papers || []).find((x) => x.title === "Refused small"); return d && d.driveId && d.driveId !== "PICKFAILSM12345"; }, null, { timeout: 15000 });
  ok(drive.slice(before7).some((x) => /uploadType=multipart/.test(x.u)), "a small file whose copy fails is uploaded from the saved bytes instead");
  await pickOne({ id: "PICKFAILBIG12345", name: "refusedbig.pdf", mimeType: "application/pdf", sizeBytes: String(9 * 1024 * 1024), url: "https://drive.google.com/file/d/PICKFAILBIG12345/view" }, "Refused big");
  await p.waitForFunction(() => (window.__tripCtx.S.trip.papers || []).some((x) => x.title === "Refused big"), null, { timeout: 15000 });
  const rb = await C(() => window.__tripCtx.S.trip.papers.find((x) => x.title === "Refused big"));
  ok(rb.linkOnly === true && rb.driveId === "PICKFAILBIG12345" && /PICKFAILBIG12345/.test(rb.url), "a big file whose copy fails stays a link to the original");
  ok(/Couldn.t copy it to the trip folder/.test(await toastText()), "and the user is told it only links to the original: " + (await toastText()).slice(0, 120));
  console.log("no shared copy and no folder: the link is kept");
  await C(() => { const S = window.__tripCtx.S; window.__oldPut = S.store.putFile; S.store.putFile = async () => { throw new Error("sync down"); }; const d = S.trip.driveFolder; window.__oldFolder = d; S.trip.driveFolder = null; });
  await pickOne({ id: "PICKNOSYNC1234", name: "nosync.pdf", mimeType: "application/pdf", sizeBytes: "500", url: "https://drive.google.com/file/d/PICKNOSYNC1234/view" }, "No sync pick");
  await p.waitForFunction(() => (window.__tripCtx.S.trip.papers || []).some((x) => x.title === "No sync pick"), null, { timeout: 15000 });
  const ns = await C(() => window.__tripCtx.S.trip.papers.find((x) => x.title === "No sync pick"));
  ok(ns.linkOnly === true && ns.driveId === "PICKNOSYNC1234" && ns.url, "if the shared copy can't be saved and there is no folder, the original's link is kept (never an empty document)");
  await C(() => { const S = window.__tripCtx.S; S.store.putFile = window.__oldPut; S.trip.driveFolder = window.__oldFolder; });
  ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
} catch (e) {
  fails++;
  console.log("  FAIL exception: " + (e.stack || e).toString().split("\n").slice(0, 4).join(" / "));
} finally {
  await b.close();
  srv.kill();
}
console.log(fails ? `\n${fails} failure(s)` : "\nAll document tests passed");
process.exit(fails ? 1 : 0);
