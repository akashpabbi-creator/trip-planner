// Bookings and documents (strip-back Job 6).
// A document (ticket, voucher, passport copy) belongs to a booking, a stop, or "Always handy" (trip.papers).
// Three copies of every file: (1) the original in the trip's Drive folder, named "YYYY-MM-DD Name.ext" inside a subfolder
// (Flights and transport, Stays, Tickets, Papers, Receipts); (2) the record on the trip (booking.docs, item.docs, trip.papers)
// so every phone lists it; (3) the bytes as base64 chunks in trips/{id}/files so every member's phone gets the file through
// the normal sync, plus Cache Storage (trips-docs-v1) so the viewer opens at once, offline too.
// Record: { id, title, kind: flight|stay|ticket|paper|other, name, ext, mime, size, hash, chunks, url?, driveId?, inDrive,
//           driveName?, driveSub?, driveFolderId?, by, at }  (the id is also the file id in trips/{id}/files).
import { DOC_FOLDERS, ensureSubfolder, docFileName, uploadFile, replaceContent, renameMove, copyFile, trashFile, downloadFile, pickDriveFile } from "./drive.js";

const MAX_BYTES = 5 * 1024 * 1024; // bigger files stay in Drive only
const CHUNK = 600000; // raw bytes per chunk: about 800 KB of base64, under Firestore's 1 MiB doc limit
const CACHE = "trips-docs-v1";
const TRASH_AFTER = 60000; // Undo window before the synced copy is deleted and the Drive file goes to the trash
const KIND_LABEL = { flight: "Flight or transport", stay: "Stay", ticket: "Ticket", paper: "Paper", other: "Other" };
const CAT_OF_KIND = { flight: "flights", stay: "stays", ticket: "tickets", paper: "papers", other: "tickets" };
const CAT_OF_BOOKING = { flight: "flights", train: "flights", bus: "flights", ferry: "flights", car: "flights", hotel: "stays", tickets: "tickets", other: "tickets" };
const KIND_OF_BOOKING = { flight: "flight", train: "flight", bus: "flight", ferry: "flight", car: "flight", hotel: "stay", tickets: "ticket", other: "other" };
const FILTERS = [["all", "All"], ["flights", "Flights"], ["stays", "Stays"], ["tickets", "Tickets"], ["papers", "Papers"]];
const CSS = `
.dc-head { margin: 0 0 8px; }
.dc-head h2 { margin: 4px 0 2px; font-size: 22px; }
.dc-filters { display: flex; gap: 6px; overflow-x: auto; padding: 4px 0 10px; }
.dc-filters button { flex: none; min-height: 36px; padding: 0 14px; border-radius: 99px; border: 1px solid var(--line); background: var(--panel); color: var(--ink); font-weight: 600; }
.dc-filters button.on { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
.dc-warn { margin: 0 0 12px; padding: 10px 12px; border-radius: 12px; background: var(--accent-soft); display: flex; gap: 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
.dc-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; align-items: center; }
.doc-chip { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 12px; border-radius: 99px; border: 1px solid var(--line); background: var(--panel-2, var(--panel)); color: var(--ink); font-size: 13px; font-weight: 600; max-width: 100%; }
.doc-chip .i { width: 16px; height: 16px; flex: none; }
.doc-chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 200px; }
.doc-chip small { color: var(--muted); font-weight: 500; }
.doc-chip.off small { color: var(--t-check, #b45309); }
.doc-add { min-height: 36px; white-space: nowrap; flex: none; min-width: max-content; }
@media (pointer: coarse) { .dc-filters button, .doc-add { min-height: 44px; } }
.dc-group { margin: 14px 0 0; }
.dc-stop { padding: 10px 0; border-bottom: 1px solid var(--line); }
.dc-stop b { display: block; }
.dc-pick { display: grid; gap: 8px; margin: 12px 0; }
.dc-pick button { min-height: 52px; text-align: left; display: flex; align-items: center; gap: 10px; font-weight: 600; }
.dc-view { display: grid; gap: 10px; }
.dc-view iframe, .dc-view img, .dc-view object { width: 100%; max-height: 62vh; border: 1px solid var(--line); border-radius: 12px; background: #fff; }
.dc-view iframe, .dc-view object { height: 62vh; }
.tb-row { padding: 10px 0; border-bottom: 1px solid var(--line); display: flex; gap: 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
.tb-row b { display: block; }
.tb-row.late b { color: var(--t-check, #b45309); }
`;

const sha = async (buf) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 32);
const b64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const extOf = (name, mime) => (String(name || "").match(/\.([A-Za-z0-9]{1,5})$/)?.[1] || { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic" }[mime] || "").toLowerCase();
const KB = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");

// Pictures are downscaled to about 1600 px (JPEG) for the synced copy; the Drive original stays as it was.
async function downscale(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = Object.assign(document.createElement("canvas"), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.85));
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch { return file; }
}

export function init(ctx) {
  const { S, esc, toast, uid } = ctx;
  document.head.append(Object.assign(document.createElement("style"), { id: "css-docs", textContent: CSS }));
  const ic = (n) => `<svg class=i aria-hidden=true><use href=icons.svg#${n} /></svg>`;
  let chunks = new Map();   // fileId -> Map(n -> base64)
  let unwatch = null, watching = null;
  let filter = "all";
  let pending = null;       // the file being added: { file, drive, parent }
  let busy = false, timer = null, forceTk = null;
  const failed = new Set(); // "docId:expected" that failed this session (no hot loops)
  const cacheUrl = (fileId) => `./__doc/${S.tripId}/${fileId}`;

  /* ---------------------------------------------------------------- where documents live */
  const papers = () => (Array.isArray(S.trip?.papers) ? S.trip.papers : []);
  const stopsWithDocs = () => S.items.filter((it) => (it.docs || []).length);
  function all() {
    const out = [];
    for (const b of S.trip?.bookings || []) for (const d of b.docs || []) out.push({ d, kind: "booking", pid: b.id, parent: b });
    for (const it of S.items) for (const d of it.docs || []) out.push({ d, kind: "stop", pid: it.id, parent: it });
    for (const d of papers()) out.push({ d, kind: "papers", pid: "papers", parent: null });
    return out;
  }
  // A link the connector attached (Claude or Gemini): the app never uploads, renames, moves or trashes what it didn't make.
  const linkOnly = (d) => d.linkOnly === true || (d.linkOnly !== false && !!d.url && d.name === undefined && d.hash === undefined); // the app always writes name and hash; the connector never does
  const isDriveUrl = (u) => { try { return /(^|\.)(drive|docs)\.google\.com$/.test(new URL(u).hostname); } catch { return false; } };
  ctx.docLinkOnly = linkOnly;
  const find = (id) => all().find((x) => x.d.id === id);
  const docsOf = (kind, pid) => (kind === "booking" ? (S.trip.bookings || []).find((b) => b.id === pid)?.docs : kind === "stop" ? S.items.find((i) => i.id === pid)?.docs : papers()) || [];
  const ymd = (d) => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : "");
  const dateOfParent = (e) => {
    if (e.kind === "booking") return (e.parent.start || "").slice(0, 10);
    if (e.kind === "stop") { const i = S.trip.days.findIndex((x) => x.id === e.parent.dayId); return i >= 0 ? ymd(ctx.dayDate(i)) : ""; }
    return "";
  };
  const expected = (e) => ({ sub: DOC_FOLDERS[e.d.kind] || DOC_FOLDERS.other, name: docFileName(e.d.title, dateOfParent(e), e.d.ext) });
  const parentTitle = (e) => (e.kind === "booking" ? e.parent.title : e.kind === "stop" ? e.parent.title : "Always handy");

  // Writes one change to every place that holds this document (a shared file can sit on several), without touching others.
  async function patchEverywhere(fn, stamp) {
    const tripPatch = await new Promise((done, no) => {
      let out = null;
      S.store.txTrip(S.tripId, (c) => {
        const p = {};
        const bk = (c.bookings || []).map((b) => (b.docs ? { ...b, docs: fn(b.docs) } : b));
        if (JSON.stringify(bk) !== JSON.stringify(c.bookings || [])) p.bookings = bk;
        const pp = fn(c.papers || []);
        if (JSON.stringify(pp) !== JSON.stringify(c.papers || [])) p.papers = pp;
        out = Object.keys(p).length ? { ...p, ...(stamp ? ctx.stampMe() : {}) } : null;
        return out;
      }).then(() => done(out), no);
    });
    for (const it of S.items) {
      if (!(it.docs || []).length) continue;
      const next = fn(it.docs);
      if (JSON.stringify(next) !== JSON.stringify(it.docs)) await S.store.updateItem(S.tripId, it.id, { docs: next, ...(stamp ? ctx.stampMe() : {}) });
    }
    return tripPatch;
  }
  const patchDoc = (id, patch, stamp) => patchEverywhere((list) => list.map((d) => (d.id === id ? { ...d, ...patch } : d)), stamp);

  async function addToParent(kind, pid, rec) {
    if (kind === "papers") {
      await S.store.txTrip(S.tripId, (c) => ({ papers: [...(c.papers || []), { ...rec, handy: true }], ...ctx.stampMe() }));
    } else if (kind === "booking") {
      await S.store.txTrip(S.tripId, (c) => ({ bookings: (c.bookings || []).map((b) => (b.id === pid ? { ...b, docs: [...(b.docs || []), rec] } : b)), ...ctx.stampMe() }));
      const b = (S.trip.bookings || []).find((x) => x.id === pid);
      if (b?.itemId && S.items.some((x) => x.id === b.itemId && x.toBook)) await S.store.updateItem(S.tripId, b.itemId, { toBook: null, ...ctx.stampMe() }).catch(() => {});
    } else {
      const it = S.items.find((x) => x.id === pid);
      if (!it) throw new Error("That stop is gone.");
      await S.store.updateItem(S.tripId, pid, { docs: [...(it.docs || []), rec], ...(it.toBook ? { toBook: null } : {}), ...ctx.stampMe() });
    }
  }
  async function removeFromParent(kind, pid, id) {
    if (kind === "papers") await S.store.txTrip(S.tripId, (c) => ({ papers: (c.papers || []).filter((d) => d.id !== id), ...ctx.stampMe() }));
    else if (kind === "booking") await S.store.txTrip(S.tripId, (c) => ({ bookings: (c.bookings || []).map((b) => (b.id === pid ? { ...b, docs: (b.docs || []).filter((d) => d.id !== id) } : b)), ...ctx.stampMe() }));
    else { const it = S.items.find((x) => x.id === pid); if (it) await S.store.updateItem(S.tripId, pid, { docs: (it.docs || []).filter((d) => d.id !== id), ...ctx.stampMe() }); }
  }

  /* ---------------------------------------------------------------- bytes: chunks, cache, blobs */
  function startWatch(id) {
    unwatch?.(); chunks = new Map(); watching = id;
    unwatch = S.store.watchFiles(id, (docs) => {
      const m = new Map();
      for (const c of docs) { if (!m.has(c.fileId)) m.set(c.fileId, new Map()); m.get(c.fileId).set(c.n, c.b64); }
      chunks = m;
      warmCache();
      scheduleFile();
      if (S.tab === "docs") ctx.render();
    }, (e) => console.warn("files", e?.message));
  }
  ctx.on("open", (id) => startWatch(id));
  ctx.on("close", () => { unwatch?.(); unwatch = null; watching = null; chunks = new Map(); clearTimeout(timer); });
  const complete = (d) => { const m = chunks.get(d.id); return !!m && m.size >= (d.chunks || 1) && [...Array(d.chunks || 1).keys()].every((n) => m.has(n)); };
  async function cachePut(d, blob) {
    try { await (await caches.open(CACHE)).put(cacheUrl(d.id), new Response(blob, { headers: { "Content-Type": d.mime || "application/octet-stream" } })); } catch {}
  }
  const cached = new Set();
  async function warmCache() { // every phone keeps its own copy for instant, offline opening
    for (const e of all()) {
      const d = e.d;
      if (cached.has(d.id) || !complete(d)) continue;
      cached.add(d.id);
      const blob = assemble(d);
      if (blob) await cachePut(d, blob);
    }
  }
  function assemble(d) {
    if (!complete(d)) return null;
    const m = chunks.get(d.id);
    return new Blob([...Array(d.chunks || 1).keys()].map((n) => unb64(m.get(n))), { type: d.mime || "application/octet-stream" });
  }
  async function blobOf(d) {
    const a = assemble(d);
    if (a) return a;
    try { const r = await (await caches.open(CACHE)).match(cacheUrl(d.id)); if (r) return await r.blob(); } catch {}
    return null;
  }
  async function saveBytes(fileId, file, mime) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const parts = [];
    for (let i = 0; i < bytes.length; i += CHUNK) parts.push(b64(bytes.subarray(i, i + CHUNK)));
    if (!parts.length) parts.push("");
    await S.store.putFile(S.tripId, fileId, parts, { mime });
    return parts.length;
  }

  /* ---------------------------------------------------------------- Drive filing (background, retried) */
  const folderId = () => S.trip?.driveFolder?.id || "";
  const canFile = () => !!folderId() && (S.aiUser || S.trip?.driveFolder?.by === S.me?.email);
  const notInDrive = () => all().filter((e, i, a) => a.findIndex((x) => x.d.id === e.d.id) === i && !e.d.inDrive && !linkOnly(e.d));
  function scheduleFile() {
    clearTimeout(timer);
    timer = setTimeout(() => fileAll(false), 1500);
  }
  ctx.on("trip", scheduleFile);
  ctx.on("items", scheduleFile);
  window.addEventListener("online", scheduleFile);
  // force: called from a tap, so Google's sign-in popup is allowed.
  async function fileAll(force) {
    if (busy || !S.trip || !S.tripId || navigator.onLine === false) return 0;
    const trash = S.trip.docTrash || [];
    const todo = [];
    const seen = new Set();
    for (const e of all()) {
      if (seen.has(e.d.id)) continue; seen.add(e.d.id);
      const x = expected(e);
      if (linkOnly(e.d)) continue;
      const need = !e.d.driveId ? "upload" : e.d.driveName !== x.name || e.d.driveSub !== x.sub ? "move" : "";
      if (need && (force || !failed.has(e.d.id + ":" + need + x.name))) todo.push({ e, x, need });
    }
    const dueTrash = trash.filter((t) => Date.now() - t.at > TRASH_AFTER);
    if (!todo.length && !dueTrash.length) return 0;
    busy = true;
    let tk = null;
    try {
      // Synced copies of removed documents go first (no Drive needed); Drive files go to the trash when we can sign in.
      const needDrive = todo.length || dueTrash.some((t) => t.driveId && !t.linkOnly);
      if (needDrive && canFile()) tk = force ? await S.store.driveToken() : S.store.driveTokenWarm?.() || null;
      let done = 0;
      for (const t of dueTrash) {
        if (t.linkOnly) t.driveId = ""; // never trash a file we only link to
        if (t.driveId && !tk) continue;
        try {
          if (t.driveId) await trashFile(tk, t.driveId);
          await S.store.deleteFile(S.tripId, t.id, t.chunks || 1);
          await S.store.txTrip(S.tripId, (c) => ({ docTrash: (c.docTrash || []).filter((z) => z.id !== t.id) }));
        } catch (err) { console.warn("docs trash", err); }
      }
      if (!tk) return 0;
      const root = folderId();
      for (const { e, x, need } of todo) {
        try {
          const subId = await ensureSubfolder(tk, root, x.sub);
          if (need === "upload") {
            const blob = await blobOf(e.d);
            if (!blob) continue; // the bytes haven't arrived on this phone yet
            const r = await uploadFile(tk, subId, new File([blob], x.name, { type: e.d.mime || blob.type }), x.name);
            await patchDoc(e.d.id, { driveId: r.id, url: r.url, inDrive: true, driveName: x.name, driveSub: x.sub, driveFolderId: subId });
          } else {
            const r = await renameMove(tk, e.d.driveId, { name: x.name, from: e.d.driveFolderId || "", to: subId });
            await patchDoc(e.d.id, { driveName: x.name, driveSub: x.sub, driveFolderId: subId, url: r.webViewLink || e.d.url });
          }
          done++;
        } catch (err) { console.warn("docs filing", err); failed.add(e.d.id + ":" + need + x.name); }
      }
      return done;
    } catch (err) {
      console.warn("docs filing", err);
      if (force) toast("Google Drive: " + (err.message || err), 5000);
      return 0;
    } finally { busy = false; if (S.tab === "docs") ctx.render(); }
  }
  ctx.fileDocs = fileAll;

  /* ---------------------------------------------------------------- the add sheet */
  const modal = (html) => {
    document.activeElement?.blur?.();
    ctx.$form.innerHTML = html;
    ctx.$form.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => ctx.$modal.close()));
    ctx.$form.onsubmit = (e) => { e.preventDefault(); };
    if (!ctx.$modal.open) ctx.$modal.showModal();
  };
  function parentOptions(sel) {
    const opt = (v, l) => `<option value="${esc(v)}" ${v === sel ? "selected" : ""}>${esc(l)}</option>`;
    const bks = (S.trip.bookings || []).map((b) => opt("booking:" + b.id, `${(b.start || "").slice(0, 10) || "No date"} · ${b.title}`)).join("");
    const stops = S.items.filter((i) => S.trip.days.some((d) => d.id === i.dayId)).sort((a, b) => S.trip.days.findIndex((d) => d.id === a.dayId) - S.trip.days.findIndex((d) => d.id === b.dayId) || (a.order || 0) - (b.order || 0))
      .map((i) => opt("stop:" + i.id, `Day ${S.trip.days.findIndex((d) => d.id === i.dayId) + 1} · ${i.title}`)).join("");
    return `${opt("papers:papers", "Always handy (passports, visas, insurance)")}${bks ? `<optgroup label="Bookings">${bks}</optgroup>` : ""}${stops ? `<optgroup label="Stops">${stops}</optgroup>` : ""}`;
  }
  function pickStep(parent) {
    pending = { file: null, drive: null, parent };
    modal(`<h3>${ic("paperclip")} Add a document</h3>
      <p class="muted small">Tickets, vouchers and papers are kept in the trip's Drive folder and on everyone's phone, so they open without a connection.</p>
      <div class="dc-pick">
        <button type="button" data-docpick="file">${ic("folder")} Choose a file</button>
        <button type="button" data-docpick="photo">${ic("camera")} Take a photo</button>
        ${canFile() || S.aiUser ? `<button type="button" data-docpick="drive">${ic("link")} Pick from Drive</button>` : ""}
      </div>
      <input type="file" data-docfile accept="application/pdf,image/*" hidden>
      <input type="file" data-docphoto accept="image/*" capture="environment" hidden>
      <div class="m-actions"><button type="button" data-close>Cancel</button></div>`);
    const take = (inp) => inp && (inp.onchange = () => { const f = inp.files?.[0]; if (f) { pending.file = f; detailsStep(); } });
    take(ctx.$form.querySelector("[data-docfile]")); take(ctx.$form.querySelector("[data-docphoto]"));
    ctx.$form.querySelector("[data-docpick=file]").onclick = () => ctx.$form.querySelector("[data-docfile]").click();
    ctx.$form.querySelector("[data-docpick=photo]").onclick = () => ctx.$form.querySelector("[data-docphoto]").click();
    const dr = ctx.$form.querySelector("[data-docpick=drive]");
    if (dr) dr.onclick = async () => {
      try {
        const tk = await S.store.driveToken();
        ctx.$modal.close();
        const f = await pickDriveFile(tk, "Pick a file for this trip");
        if (!f) return;
        pending.drive = f; detailsStep();
      } catch (e) { if (e.code !== "auth/popup-closed-by-user") toast("Google Drive: " + (e.message || e), 5000); }
    };
  }
  function detailsStep() {
    const f = pending.file, df = pending.drive;
    const name = (f?.name || df?.name || "Document").replace(/\.\w{1,5}$/, "");
    const p = pending.parent || "papers:papers";
    const guess = /passport|visa|insurance|vaccin/i.test(name) ? "paper" : /hotel|stay|booking\.com|airbnb|reservation/i.test(name) ? "stay" : /flight|boarding|e-?ticket|pnr|train|rail/i.test(name) ? "flight" : /ticket|entry|pass|voucher/i.test(name) ? "ticket" : "other";
    const pk = p.split(":")[0], pid = p.split(":")[1];
    const bk = pk === "booking" ? (S.trip.bookings || []).find((b) => b.id === pid) : null;
    const kind = p === "papers:papers" ? "paper" : bk ? KIND_OF_BOOKING[bk.kind] || guess : guess;
    modal(`<h3>${ic("paperclip")} Add a document</h3>
      <p class="muted small">${esc(f ? `${f.name} · ${KB(f.size)}` : `${df.name} (from Drive)`)}</p>
      <label>Name<input name="title" required value="${esc(name)}" maxlength="100"></label>
      <label>Type<select name="kind">${Object.entries(KIND_LABEL).map(([v, l]) => `<option value="${v}" ${v === kind ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label>Belongs to<select name="parent">${parentOptions(p)}</select></label>
      ${f && f.size > MAX_BYTES ? `<p class="muted small">Over 5 MB: it goes to Drive only and won't open offline.</p>` : ""}
      <div class="m-actions"><button type="button" data-close>Cancel</button><button class="primary" type="submit" data-docsave>Save</button></div>`);
    ctx.$form.querySelector("[data-docsave]").onclick = async (ev) => {
      ev.preventDefault();
      const fd = Object.fromEntries(new FormData(ctx.$form).entries());
      const btn = ev.currentTarget; btn.disabled = true;
      try { await saveDoc(fd); ctx.$modal.close(); } catch (e) { console.error(e); toast("Couldn't save the document: " + (e.message || e), 5000); btn.disabled = false; }
    };
  }
  async function saveDoc(fd) {
    const [pk, pid] = String(fd.parent || "papers:papers").split(":");
    const title = String(fd.title || "").trim().slice(0, 100) || "Document";
    const kind = KIND_LABEL[fd.kind] ? fd.kind : "other";
    let { file, drive } = pending;
    let buf = null, hash = "", size = 0, mime = "", name = "";
    if (file) { buf = await file.arrayBuffer(); hash = await sha(buf); size = file.size; mime = file.type || "application/octet-stream"; name = file.name; }
    else if (drive) {
      name = drive.name; mime = drive.mime || ""; size = drive.size || 0;
      if (size && size <= MAX_BYTES) { try { const blob = await downloadFile(await S.store.driveToken(), drive.id); file = new File([blob], name, { type: blob.type || mime }); buf = await blob.arrayBuffer(); hash = await sha(buf); size = blob.size; mime = blob.type || mime; } catch (e) { console.warn("drive download", e); } }
    }
    // One document, one file: the same file again is attached, not filed twice.
    const dup = hash && all().find((e) => e.d.hash === hash && e.d.size === size);
    if (dup) {
      if (docsOf(pk, pid).some((d) => d.id === dup.d.id)) { toast("That file is already attached there."); return; }
      await addToParent(pk, pid, { ...dup.d, title, kind, handy: pk === "papers" || undefined });
      await ctx.log(`attached the existing document “${dup.d.title}” to “${pk === "papers" ? "Always handy" : pk === "booking" ? (S.trip.bookings.find((b) => b.id === pid)?.title || "a booking") : (S.items.find((i) => i.id === pid)?.title || "a stop")}”`);
      toast("That file was already saved, so it is attached instead of filed twice.");
      return;
    }
    const id = "d" + uid() + uid();
    // A file picked from Drive is COPIED into the trip folder (by Google, so photos keep their full quality): the original is never
    // renamed, moved, overwritten or trashed. If Google can't copy it and we hold the bytes, they are uploaded instead; if we hold
    // nothing either, the document stays a plain link to the original (linkOnly).
    const rec = { id, title, kind, name, ext: extOf(name, mime), mime, size, hash, chunks: 0, inDrive: false, by: S.me.email, at: Date.now() };
    let copyFailed = false;
    if (drive && canFile()) {
      try {
        const parent = pk === "booking" ? (S.trip.bookings || []).find((b) => b.id === pid) : pk === "stop" ? S.items.find((i) => i.id === pid) : null;
        const fileName = docFileName(title, parent ? dateOfParent({ kind: pk, parent }) : "", rec.ext);
        const sub = DOC_FOLDERS[kind] || DOC_FOLDERS.other;
        const tk = await S.store.driveToken();
        const subId = await ensureSubfolder(tk, folderId(), sub);
        const c = await copyFile(tk, drive.id, { name: fileName, parent: subId });
        Object.assign(rec, { driveId: c.id, url: c.webViewLink || "", inDrive: true, driveName: fileName, driveSub: sub, driveFolderId: subId });
      } catch (e) { console.warn("drive copy", e); copyFailed = true; }
    }
    let synced = false;
    if (file && size <= MAX_BYTES) {
      const small = await downscale(file);
      rec.mime = small.type || mime;
      await cachePut({ id, mime: rec.mime }, small);
      try { rec.chunks = await saveBytes(id, small, rec.mime); synced = true; rec.size = size; }
      catch (e) { console.warn("sync copy", e); rec.chunks = 0; }
      cached.add(id);
    } else if (file && !drive && !canFile()) {
      throw new Error("That file is over 5 MB and this trip has no Drive folder for you to file it in.");
    } else if (file) { await cachePut({ id, mime }, file); cached.add(id); }
    // Nothing of the picked file is saved anywhere (no copy, no bytes): keep the link to the original so it isn't lost.
    const linked = !!drive && !rec.driveId && !synced;
    if (linked) Object.assign(rec, { driveId: drive.id, url: drive.url, inDrive: true, linkOnly: true });
    await addToParent(pk, pid, rec);
    await ctx.log(`added the document “${title}”`);
    if (linked && (copyFailed || !canFile())) toast(copyFailed ? "Couldn't copy it to the trip folder, so this links to your original file in Drive." : "This trip has no Drive folder for you, so this links to your original file in Drive.", 6000);
    else if (copyFailed && file) toast("Couldn't copy it inside Drive, so the copy saved on this phone is being uploaded instead.", 5000);
    else if (file && !synced && size <= MAX_BYTES) toast("Saved on this phone. The shared copy isn't available yet, so the other phones will only get the Drive link.", 6000);
    else toast(canFile() ? "Document saved. Filing it in Drive…" : "Document saved.");
    fileAll(true).catch(() => {});
  }

  /* ---------------------------------------------------------------- viewer */
  let viewUrl = "";
  async function openDoc(id) {
    const e = find(id);
    if (!e) return;
    const d = e.d, blob = await blobOf(d);
    const where = e.kind === "stop" ? e.parent : null;
    const isPdf = /pdf/i.test(d.mime || "") || d.ext === "pdf";
    if (viewUrl) URL.revokeObjectURL(viewUrl);
    viewUrl = blob ? URL.createObjectURL(blob) : "";
    const safe = ctx.safeUrl(d.url);
    modal(`<div class="dc-view"><h3>${ic("paperclip")} ${esc(d.title)}</h3>
      <p class="muted small">${esc(KIND_LABEL[d.kind] || "")} · ${esc(parentTitle(e))}${dateOfParent(e) ? " · " + esc(dateOfParent(e)) : ""}${d.size ? " · " + KB(d.size) : ""}${d.inDrive || linkOnly(d) ? "" : " · Not in Drive yet"}</p>
      ${blob ? (isPdf ? `<object data="${viewUrl}" type="application/pdf" aria-label="${esc(d.title)}"><a class="btn-s" href="${viewUrl}" target="_blank" rel="noopener">Open the PDF</a></object>` : `<img src="${viewUrl}" alt="${esc(d.title)}">`)
        : `<p class="empty small">The file isn't on this phone yet.${safe ? (isDriveUrl(d.url) ? " Open it from Drive." : " Open the link.") : " It will appear when you are online."}</p>`}
      <div class="dc-row">
        ${blob ? `<a class="btn-s" href="${viewUrl}" download="${esc(docFileName(d.title, dateOfParent(e), d.ext))}">Save</a><button type="button" class="btn-s" data-docshare="${esc(id)}">Share</button>` : ""}
        ${safe ? `<a class="btn-s" href="${esc(d.url)}" target="_blank" rel="noopener">${isDriveUrl(d.url) ? "Open in Drive" : "Open link"} ↗</a>` : ""}
        ${where ? `<button type="button" class="btn-s" data-docgo="${esc(where.id)}">Go to the stop</button>${Number.isFinite(where.lat) ? `<a class="btn-s" href="${esc(ctx.directionsUrl(where))}" target="_blank" rel="noopener">Directions ↗</a>` : ""}` : ""}
        ${e.kind === "booking" ? `<button type="button" class="btn-s" data-docgo-b="${esc(e.pid)}">Go to the booking</button>` : ""}
      </div>
      <div class="dc-row">
        <button type="button" class="btn-s" data-docrename="${esc(id)}">Rename or move</button>
        <button type="button" class="btn-s" data-docreplace="${esc(id)}">Replace the file</button>
        <button type="button" class="btn-s danger" data-docremove="${esc(id)}">Remove</button>
      </div>
      <div class="m-actions"><button type="button" data-close>Close</button></div></div>`);
    const q = (s) => ctx.$form.querySelector(s);
    q("[data-docshare]")?.addEventListener("click", async () => { try { await navigator.share({ files: [new File([blob], docFileName(d.title, "", d.ext), { type: d.mime })], title: d.title }); } catch (err) { if (err.name !== "AbortError") toast(safe || "Sharing isn't available here."); } });
    q("[data-docgo]")?.addEventListener("click", () => { ctx.$modal.close(); ctx.S.tab = "plan"; ctx.focusDay?.(where.dayId); S.sheet = { kind: "stop", id: where.id, idea: false }; ctx.render(); });
    q("[data-docgo-b]")?.addEventListener("click", () => { ctx.$modal.close(); ctx.openTab("docs"); setTimeout(() => document.querySelector(`.bk-card[data-id="${e.pid}"]`)?.scrollIntoView({ block: "center" }), 50); });
    q("[data-docrename]")?.addEventListener("click", () => editStep(id));
    q("[data-docreplace]")?.addEventListener("click", () => replaceStep(id));
    q("[data-docremove]")?.addEventListener("click", () => removeDoc(id, e.kind, e.pid));
  }
  ctx.$modal.addEventListener("close", () => { if (viewUrl) { URL.revokeObjectURL(viewUrl); viewUrl = ""; } });

  function editStep(id) {
    const e = find(id); if (!e) return;
    const cur = `${e.kind}:${e.pid}`;
    modal(`<h3>${ic("edit")} Rename or move</h3>
      <label>Name<input name="title" required value="${esc(e.d.title)}" maxlength="100"></label>
      <label>Type<select name="kind">${Object.entries(KIND_LABEL).map(([v, l]) => `<option value="${v}" ${v === e.d.kind ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label>Belongs to<select name="parent">${parentOptions(cur)}</select></label>
      <p class="muted small">${linkOnly(e.d) ? "Only the name here changes. The linked file is left alone." : "The file in Drive is renamed and moved to match."}</p>
      <div class="m-actions"><button type="button" data-close>Cancel</button><button class="primary" type="submit" data-docsave>Save</button></div>`);
    ctx.$form.querySelector("[data-docsave]").onclick = async (ev) => {
      ev.preventDefault();
      const fd = Object.fromEntries(new FormData(ctx.$form).entries());
      const [pk, pid] = String(fd.parent).split(":");
      const title = String(fd.title || "").trim().slice(0, 100) || e.d.title;
      const kind = KIND_LABEL[fd.kind] ? fd.kind : e.d.kind;
      try {
        if (`${pk}:${pid}` !== cur) { await addToParent(pk, pid, { ...e.d, title, kind, handy: pk === "papers" || undefined }); await removeFromParent(e.kind, e.pid, id); }
        else await patchDoc(id, { title, kind }, true);
        await ctx.log(`changed the document “${title}”`);
        ctx.$modal.close(); ctx.render(); fileAll(true).catch(() => {});
      } catch (err) { toast("Couldn't save: " + (err.message || err)); }
    };
  }
  function replaceStep(id) {
    const e = find(id); if (!e) return;
    modal(`<h3>${ic("paperclip")} Replace the file</h3>
      <p class="muted small">The new file replaces “${esc(e.d.title)}” here and ${linkOnly(e.d) || e.d.picked ? "is saved in the app and uploaded to your Drive as a new file. The original file is left alone." : "becomes a new version of the same file in Drive."}</p>
      <input type="file" data-docfile accept="application/pdf,image/*">
      <div class="m-actions"><button type="button" data-close>Cancel</button></div>`);
    ctx.$form.querySelector("[data-docfile]").onchange = async (ev) => {
      const f = ev.target.files?.[0]; if (!f) return;
      try {
        if (f.size > MAX_BYTES) throw new Error("Files over 5 MB can't be replaced here.");
        const hash = await sha(await f.arrayBuffer());
        const small = await downscale(f);
        const n = await saveBytes(id, small, small.type || f.type);
        if (n < (e.d.chunks || 0)) await S.store.deleteFile(S.tripId, id, e.d.chunks).catch(() => {}), await saveBytes(id, small, small.type || f.type);
        await cachePut({ id, mime: small.type || f.type }, small);
        const ext = extOf(f.name, f.type);
        // A linked file isn't ours to overwrite: the new file becomes an app file of its own and is uploaded as a new Drive file.
        const wasLink = linkOnly(e.d) || e.d.picked === true;
        await patchDoc(id, { hash, size: f.size, mime: small.type || f.type, chunks: n, ext, name: f.name, ...(wasLink ? { linkOnly: false, picked: false, url: "", driveId: "", inDrive: false, driveName: "", driveSub: "", driveFolderId: "" } : {}) }, true);
        const tk = canFile() && e.d.driveId && !wasLink ? S.store.driveTokenWarm?.() || (await S.store.driveToken().catch(() => null)) : null;
        if (tk) await replaceContent(tk, e.d.driveId, f, f.type);
        await ctx.log(`replaced the document “${e.d.title}”`);
        ctx.$modal.close(); toast("Replaced."); fileAll(true).catch(() => {});
      } catch (err) { toast("Couldn't replace: " + (err.message || err), 5000); }
    };
  }
  async function removeDoc(id, kind, pid) {
    const e = find(id); if (!e) return;
    const rec = { ...e.d };
    await removeFromParent(kind, pid, id);
    ctx.$modal.close();
    const stillUsed = all().some((x) => x.d.id === id);
    if (!stillUsed) await S.store.txTrip(S.tripId, (c) => ({ docTrash: [...(c.docTrash || []), { id, driveId: linkOnly(rec) || rec.picked ? "" : rec.driveId || "", ...(linkOnly(rec) ? { linkOnly: true } : {}), chunks: rec.chunks || 1, at: Date.now() }] }));
    await ctx.log(`removed the document “${rec.title}”`);
    ctx.render();
    ctx.undoBar?.(`Removed “${rec.title}”`, async () => {
      await S.store.txTrip(S.tripId, (c) => ({ docTrash: (c.docTrash || []).filter((z) => z.id !== id) }));
      await addToParent(kind, pid, rec);
      await ctx.log(`put back the document “${rec.title}”`);
    });
    scheduleFile();
  }

  /* ---------------------------------------------------------------- screens and rows */
  const chip = (d) => `<button type="button" class="doc-chip ${d.inDrive || linkOnly(d) ? "" : "off"}" data-action="docOpen" data-id="${esc(d.id)}" title="${esc(d.title)}">${ic("paperclip")}<span>${esc(d.title)}</span>${d.inDrive || linkOnly(d) ? "" : `<small>Not in Drive yet</small>`}</button>`;
  // The documents of one booking or stop (also drawn on the stop sheet).
  ctx.docsRow = (kind, pid, opts = {}) => {
    const list = docsOf(kind, pid);
    if (opts.noAdd && !list.length) return "";
    return `<div class="dc-row">${list.map(chip).join("")}${opts.noAdd ? "" : `<button type="button" class="btn-s doc-add" data-action="docAdd" data-parent="${kind}:${esc(pid)}">${ic("plus")} ${list.length || opts.label === false ? "Add" : "Add document"}</button>`}</div>`;
  };
  // For Use offline: how many documents are fully on this phone, and how big they are.
  ctx.docOffline = () => { const seen = new Map(); for (const e of all()) seen.set(e.d.id, e.d); const ds = [...seen.values()]; const have = ds.filter((d) => complete(d)); return { total: ds.length, have: have.length, bytes: have.reduce((s, d) => s + (Number(d.size) || 0), 0) }; };
  ctx.docWarm = () => warmCache();
  ctx.docCount = () => new Set(all().map((e) => e.d.id)).size;
  const catOfDoc = (d) => CAT_OF_KIND[d.kind] || "tickets";
  function view() {
    const f = filter;
    const bkKeep = (b) => f === "all" || CAT_OF_BOOKING[b.kind] === f || (b.docs || []).some((d) => catOfDoc(d) === f);
    const hp = papers().filter((d) => f === "all" || f === "papers" || catOfDoc(d) === f);
    const stops = stopsWithDocs().filter((it) => f === "all" || it.docs.some((d) => catOfDoc(d) === f))
      .sort((a, b) => S.trip.days.findIndex((d) => d.id === a.dayId) - S.trip.days.findIndex((d) => d.id === b.dayId) || (a.order || 0) - (b.order || 0));
    const off = notInDrive().length;
    return `<div class="docs">
      <div class="dc-head"><h2>Bookings and documents</h2>
        <p class="muted small">Everything we've booked, in time order, with the tickets and papers that go with it.</p></div>
      <div class="dc-filters" role="tablist" aria-label="Show">${FILTERS.map(([v, l]) => `<button type="button" role="tab" class="${v === f ? "on" : ""}" aria-selected="${v === f}" data-action="docFilter" data-id="${v}">${l}</button>`).join("")}</div>
      ${off ? `<div class="dc-warn" id="dc-offdrive"><span>${off} document${off > 1 ? "s" : ""} not in Drive yet.${canFile() ? "" : " The trip's folder owner's app files them next time it opens the trip online."}</span>${canFile() ? `<button class="btn-s" data-action="docFile">File ${off > 1 ? "them" : "it"} now</button>` : ""}</div>` : ""}
      <section class="d-sec dc-group" id="dc-handy">
        <div class="d-head"><h3>${ic("pushpin")} Always handy</h3><button class="btn-s" data-action="docAdd" data-parent="papers:papers">${ic("plus")} Add</button></div>
        ${hp.length ? `<div class="dc-row">${hp.map(chip).join("")}</div>` : `<p class="empty small">Passports, visas and insurance live here, always one tap away.</p>`}
      </section>
      ${f === "papers" ? "" : ctx.bookingsSection ? ctx.bookingsSection(bkKeep) : ""}
      ${stops.length ? `<section class="d-sec dc-group" id="dc-stops"><div class="d-head"><h3>${ic("pin")} Documents on stops</h3></div>
        ${stops.map((it) => `<div class="dc-stop"><b>${esc(it.title)}</b><span class="muted small">Day ${S.trip.days.findIndex((d) => d.id === it.dayId) + 1}</span>${ctx.docsRow("stop", it.id)}</div>`).join("")}</section>` : ""}
    </div>`;
  }
  ctx.tab({ id: "docs", icon: ic("ticket"), label: "Bookings and documents", view, order: 62, more: true });

  /* ---------------------------------------------------------------- To book and to do */
  const niceD = (iso) => { const d = new Date(iso + "T12:00:00"); return isNaN(d) ? iso : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }); };
  const toBookList = () => S.items.filter((it) => it.toBook && S.trip.days.some((d) => d.id === it.dayId))
    .sort((a, b) => (a.toBook.deadline || "9999").localeCompare(b.toBook.deadline || "9999") || (a.title || "").localeCompare(b.title || ""));
  ctx.toBookCount = () => toBookList().length;
  const todayYmd = () => ymd(new Date());
  function tobookView() {
    const tb = toBookList();
    return `<div class="docs">${ctx.renderSlot("kitTop")}<div class="dc-head"><h2>To book and to do</h2><p class="muted small">Stops that need a booking first, soonest deadline on top, then your to-dos.</p></div>
      <section class="d-sec"><div class="d-head"><h3>${ic("ticket")} To book</h3></div>
      ${tb.length ? tb.map((it) => { const i = S.trip.days.findIndex((d) => d.id === it.dayId); const late = it.toBook.deadline && it.toBook.deadline < todayYmd();
        return `<div class="tb-row ${late ? "late" : ""}" data-id="${esc(it.id)}"><span><b>${esc(it.title)}</b><span class="muted small">Day ${i + 1}${it.toBook.deadline ? ` · book by ${esc(niceD(it.toBook.deadline))}${late ? " (past)" : ""}` : ""}${it.toBook.note ? ` · ${esc(it.toBook.note)}` : ""}</span></span>
          <span class="dc-row"><button class="btn-s" data-action="tbBook" data-id="${esc(it.id)}">Add booking</button><button class="btn-s" data-action="tbDoc" data-id="${esc(it.id)}">Add document</button><button class="btn-s" data-action="tbClear" data-id="${esc(it.id)}">Not needed</button></span></div>`; }).join("")
        : `<p class="empty small">Nothing waiting to be booked. Mark a stop “To book” from its sheet.</p>`}
      </section>
      ${ctx.checklistSection("todo", "To-dos", "No to-dos yet. Visas, tickets and things to book before you go can live here.", "Add a to-do")}
    </div>`;
  }
  ctx.tab({ id: "tobook", icon: ic("check-circle"), label: "To book and to do", view: tobookView, order: 63, more: true });

  /* ---------------------------------------------------------------- the stop sheet */
  // What is attached to the stop (documents, a To book note). The buttons to add more live in the sheet's one Add menu (slot "stopAdd").
  const onDay = (it) => S.trip.days.some((d) => d.id === it.dayId);
  ctx.slot("stopSheet", (it) => {
    if (!onDay(it)) return "";
    const booked = (S.trip.bookings || []).some((b) => b.itemId === it.id);
    const docs = ctx.docsRow("stop", it.id, { noAdd: true });
    const note = it.toBook && !(it.docs || []).length && !booked ? `<p class="small"><span class="tag tobook">To book${it.toBook.deadline ? " by " + esc(niceD(it.toBook.deadline)) : ""}</span> ${it.toBook.note ? esc(it.toBook.note) : ""}</p>` : "";
    return docs || note ? `<section class="d-sec ss-docs" id="stop-docs"><div class="d-head"><h3>${ic("paperclip")} Booking and documents</h3></div>${note}${docs}</section>` : "";
  });
  ctx.slot("stopAdd", (it) => {
    if (!onDay(it)) return "";
    const booked = (S.trip.bookings || []).some((b) => b.itemId === it.id);
    return `<button type="button" data-action="docAdd" data-parent="stop:${esc(it.id)}">${ic("paperclip")} A document or ticket</button>
      <button type="button" data-action="tbBook" data-id="${esc(it.id)}">${ic("ticket")} A booking</button>
      ${it.toBook ? `<button type="button" data-action="tbMark" data-id="${esc(it.id)}">${ic("clock")} Change the book-by date</button><button type="button" data-action="tbClear" data-id="${esc(it.id)}">${ic("x")} Not needed to book</button>` : !(it.docs || []).length && !booked ? `<button type="button" data-action="tbMark" data-id="${esc(it.id)}">${ic("clock")} Mark as to book</button>` : ""}`;
  });
  function markStep(id) {
    const it = S.items.find((x) => x.id === id); if (!it) return;
    modal(`<h3>${ic("ticket")} To book</h3><p class="muted small">${esc(it.title)}</p>
      <label>Book by<input type="date" name="deadline" value="${esc(it.toBook?.deadline || "")}"></label>
      <label>Note<input name="note" value="${esc(it.toBook?.note || "")}" placeholder="e.g. book 2 weeks ahead" maxlength="140"></label>
      <div class="m-actions"><button type="button" data-close>Cancel</button><button class="primary" type="submit" data-docsave>Save</button></div>`);
    ctx.$form.querySelector("[data-docsave]").onclick = async (ev) => {
      ev.preventDefault();
      const fd = Object.fromEntries(new FormData(ctx.$form).entries());
      await S.store.updateItem(S.tripId, id, { toBook: { deadline: /^\d{4}-\d{2}-\d{2}$/.test(fd.deadline) ? fd.deadline : "", note: String(fd.note || "").trim().slice(0, 140) }, ...ctx.stampMe() });
      await ctx.log(`marked “${it.title}” as to book`);
      ctx.$modal.close(); ctx.render();
    };
  }

  /* ---------------------------------------------------------------- actions */
  ctx.action("docAdd", (btn) => pickStep(btn.dataset.parent || ""));
  ctx.action("docOpen", (btn, id) => openDoc(id || btn.dataset.id));
  ctx.action("docFilter", (btn, id) => { filter = id || btn.dataset.id || "all"; ctx.render(); });
  ctx.action("docFile", async () => { const n = await fileAll(true); if (n) toast(`Filed ${n} document${n > 1 ? "s" : ""} in Drive.`); else toast("Nothing could be filed. Check the Drive folder and try again.", 4500); ctx.render(); });
  ctx.action("tbMark", (btn, id) => markStep(id || btn.dataset.id));
  ctx.action("tbClear", async (btn, id) => {
    id = id || btn.dataset.id; const it = S.items.find((x) => x.id === id); if (!it) return;
    const prev = it.toBook;
    await S.store.updateItem(S.tripId, id, { toBook: null, ...ctx.stampMe() });
    await ctx.log(`cleared “To book” on “${it.title}”`);
    ctx.undoBar?.(`“${it.title}” no longer needs booking`, async () => { await S.store.updateItem(S.tripId, id, { toBook: prev, ...ctx.stampMe() }); });
  });
  ctx.action("tbBook", (btn, id) => { // Add a booking, prefilled from the stop
    id = id || btn.dataset.id; const it = S.items.find((x) => x.id === id); if (!it) return;
    const i = S.trip.days.findIndex((d) => d.id === it.dayId);
    const date = i >= 0 ? ymd(ctx.dayDate(i)) : "";
    S.sheet = null;
    ctx.openBookingForm?.({ kind: it.category === "stay" ? "hotel" : "tickets", title: it.title, address: it.location || "", start: date ? date + (it.time ? "T" + it.time : "T00:00") : "", itemId: it.id });
  });
  ctx.action("tbDoc", (btn, id) => pickStep("stop:" + (id || btn.dataset.id)));
  // A PDF shared into the app (sw.js parks it in Cache "share-docs"): the Add document sheet opens with it.
  async function takeSharedDoc() {
    let n = 0;
    try { n = Number(sessionStorage.getItem("tp-shared-docs")) || 0; } catch {}
    if (!n || !S.trip || ctx.$modal.open || !window.caches) return;
    try { sessionStorage.removeItem("tp-shared-docs"); } catch {}
    const c = await caches.open("share-docs");
    const reqs = await c.keys();
    const files = [];
    for (const r of reqs) { const res = await c.match(r); const blob = await res.blob(); files.push(new File([blob], decodeURIComponent(r.url.split("/").pop()), { type: "application/pdf" })); }
    await caches.delete("share-docs");
    if (!files.length) return;
    pickStep("");
    pending.file = files[0];
    detailsStep();
    if (files.length > 1) toast("Only the first PDF was added. Share the others one at a time.", 5000);
  }
  // Pictures (or PDFs) handed over by another screen, such as a shared picture that is a ticket: the same Add document sheet.
  ctx.docAddFiles = (files) => {
    const list = (files || []).filter(Boolean);
    if (!list.length) return;
    pickStep("");
    pending.file = list[0];
    detailsStep();
    if (list.length > 1) toast("Only the first one was added. Share the others one at a time.", 5000);
  };
  ctx.on("trip", () => takeSharedDoc().catch((e) => console.warn("shared doc", e)));
  ctx.seedDocs = (list) => { chunks = new Map(list); }; // tests
}
