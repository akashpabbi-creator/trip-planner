// Backups (strip-back Job 3): a plan B for a stop and a plan B for a whole day.
// Data shapes (also in the project's full-control/PLAN.md, "Shared data shapes"):
//  - Backup stop: an item with `backupFor: "<main stop id>"` and `dayId: null`. It never enters timings, routes, totals or checks,
//    and Ideas hides it while its main stop is on a day. Swap: the backup takes the main stop's day, order and time; the old main
//    becomes a backup of it (`dayId: null, backupFor: <new main>`); the other backups follow the new main.
//  - Backup day: an entry in `trip.backupDays: [{ id, title, base, notes, startTime? }]`; its stops are items with `dayId: <backup day id>`.
//    Swap in: it takes the place of `trip.days[i]` (dates are positional, so the date stays); the replaced day moves into `backupDays`.
// No firestore.rules change: both live on the trip doc and on items, which members can already write.

const CSS = `
.bk-sec { border-top: 1px solid var(--line); padding-top: 10px; }
.bk-sec h4, .bk-days h3 { margin: 0 0 6px; font-size: 14px; }
.bk-row { display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 4px 4px 4px 12px; border-radius: 14px; background: var(--panel-2); margin-bottom: 6px; }
.bk-row > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bk-row button, .bk-day-actions button { min-height: 44px; padding: 0 14px; }
.bk-row .bk-x { width: 44px; padding: 0; display: grid; place-items: center; }
.bk-sec .bk-add { min-height: 44px; border-style: dashed; padding: 0 16px; }
.tag.bk-tag { background: var(--panel-2); color: var(--muted); }
.bk-days { margin: 18px 0 12px; }
.bk-day { background: var(--panel); border: 1px solid var(--line); border-radius: 18px; padding: 12px 14px; margin-bottom: 10px; }
.bk-day b { display: block; }
.bk-day .bk-stops { margin: 6px 0; font-size: 13.5px; }
.bk-day-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.bk-day-actions .danger { margin-left: auto; }
`;

let C = null;

// ---- helpers (pure; S = app state) --------------------------------------------------------------------------------
const bdays = (S) => S.trip?.backupDays || [];
const isBackupDay = (S, id) => !!id && bdays(S).some((d) => d.id === id);
const dayKnown = (S, id) => !!id && (S.trip.days.some((d) => d.id === id) || isBackupDay(S, id));
// A backup stop that hides from Ideas: its main stop exists and is on a day (or in a backup day). Once the main goes back to Ideas the backup shows there too.
export function isBackup(S, it) {
  if (!it) return false;
  if (isBackupDay(S, it.dayId)) return true;
  if (!it.backupFor) return false;
  const main = S.items.find((x) => x.id === it.backupFor);
  return !!main && dayKnown(S, main.dayId);
}
export const backupsOf = (S, mainId) => S.items.filter((x) => x.backupFor === mainId).sort((a, b) => (a.order || 0) - (b.order || 0) || (a.addedAt || 0) - (b.addedAt || 0));
export const backupTag = (S, it) => {
  const n = it?.rest ? 0 : backupsOf(S, it.id).length;
  return n ? `<span class="tag bk-tag">${n} backup${n === 1 ? "" : "s"}</span>` : "";
};

// ---- stop sheet section ---------------------------------------------------------------------------------------------
export function sheetHtml(h, it) {
  if (!it || it.rest) return "";
  const list = backupsOf(h.S, it.id);
  return `<section class="bk-sec" aria-label="Backups">
    <h4>Backups</h4>
    ${list.length ? list.map((b) => `<div class="bk-row"><span>${h.esc(b.title || "Untitled")}</span>
      <button type="button" data-action="bkSwap" data-id="${it.id}" data-b="${b.id}">Swap in</button>
      <button type="button" class="bk-x" data-action="bkRemove" data-id="${b.id}" aria-label="Take ${h.esc(b.title || "this backup")} out of the backups (back to Ideas)">${h.ic("x")}</button></div>`).join("")
      : `<p class="muted small" style="margin:0 0 8px">A plan B if this is closed, full or rained out.</p>`}
    <button type="button" class="btn-s bk-add" data-action="bkAdd" data-id="${it.id}">${h.ic("plus")} Add a backup</button>
  </section>`;
}

// ---- backup days list under All days -------------------------------------------------------------------------------------
export function daysHtml(h) {
  const S = h.S, list = bdays(S);
  return `<section class="bk-days" aria-label="Backup days">
    <h3>Backup days</h3>
    ${list.length ? list.map((d) => {
      const stops = S.items.filter((x) => x.dayId === d.id && !x.rest).sort((a, b) => (a.order || 0) - (b.order || 0));
      return `<div class="bk-day" data-bd="${d.id}">
        <b>${h.esc(d.title || d.base || "Backup day")}</b>
        <small class="muted">${stops.length} stop${stops.length === 1 ? "" : "s"}${d.base && d.title ? " · " + h.esc(d.base) : ""}</small>
        ${stops.length ? `<div class="bk-stops">${stops.map((s) => h.esc(s.title || "Untitled")).join(" · ")}</div>` : ""}
        <div class="bk-day-actions">
          <button type="button" class="primary" data-action="bkDaySwap" data-id="${d.id}">Swap in</button>
          <button type="button" data-action="bkDayAddStop" data-id="${d.id}">${h.ic("plus")} Add a stop</button>
          <button type="button" class="danger" data-action="bkDayDelete" data-id="${d.id}">${h.ic("trash")} Delete</button>
        </div>
      </div>`;
    }).join("") : `<p class="muted small">A whole plan B for a day, for rain or a closed attraction. Swap it in when you need it.</p>`}
    <button type="button" class="btn-s" data-action="bkDayAdd" style="min-height:44px;border-style:dashed;padding:0 18px">${h.ic("plus")} Add a backup day</button>
  </section>`;
}

// ---- actions ----------------------------------------------------------------------------------------------------------
const stop = (id) => C.S.items.find((i) => i.id === id);
const label = (it) => `“${it?.title || "stop"}”`;

// Choose from Ideas or type a name, then attach it as a backup of a stop or put it in a backup day.
function addModal(target) {
  const { S, esc } = C;
  const main = target.mainId ? stop(target.mainId) : null;
  const bd = target.dayId ? bdays(S).find((d) => d.id === target.dayId) : null;
  if (!main && !bd) return;
  const pool = C.ideas();
  C.openModal(`<h3>${main ? `Backup for ${esc(main.title)}` : `Add a stop to ${esc(bd.title || bd.base || "the backup day")}`}</h3>
    <label>Pick from Ideas<select name="pick"><option value="">${pool.length ? "Choose…" : "No ideas waiting"}</option>${pool.map((i) => `<option value="${i.id}">${esc(i.title)}</option>`).join("")}</select></label>
    <label>Or type a name<input name="title" placeholder="${main ? "e.g. the café next door" : "e.g. Museum visit"}" autocomplete="off"></label>`,
  async (f) => {
    const title = (f.title || "").trim();
    if (!f.pick && !title) return C.toast("Pick one from Ideas or type a name."), false;
    const place = main ? { backupFor: main.id, dayId: null, order: 0, time: "" } : { dayId: bd.id, order: C.nextOrder(bd.id), backupFor: null };
    let id = f.pick, t = stop(f.pick)?.title;
    if (f.pick) await S.store.updateItem(S.tripId, f.pick, { ...place, userEdited: true, ...C.stampMe() });
    else {
      t = title;
      id = await S.store.addItem(S.tripId, { title, category: main?.category || "sight", description: "", image: "", cost: 0, durationMin: 60, ...place, addedBy: S.me.email, addedByName: S.me.name, addedAt: Date.now(), ...C.stampMe() });
    }
    await C.log(main ? `added “${t}” as a backup for “${main.title}”` : `added “${t}” to a backup day`);
    await C.touchTrip();
    C.render();
    if (f.pick) C.undoBar(main ? `“${t}” is now a backup` : `“${t}” added to the backup day`, C.restoreOrder([[id, { backupFor: null, dayId: null, order: 0 }]], "undid the backup"));
  });
}

async function swapBackup(mainId, backupId) {
  const { S } = C;
  const m = stop(mainId), b = stop(backupId);
  if (!m || !b || b.backupFor !== m.id) return;
  const others = backupsOf(S, m.id).filter((x) => x.id !== b.id);
  const ups = [
    [b.id, { dayId: m.dayId, order: m.order, time: m.time || "", backupFor: null, userEdited: true, ...C.stampMe() }],
    [m.id, { dayId: null, order: 0, time: "", backupFor: b.id, ...C.stampMe() }],
    ...others.map((x) => [x.id, { backupFor: b.id, ...C.stampMe() }]),
  ];
  const before = [
    [b.id, { dayId: null, order: b.order || 0, time: b.time || "", backupFor: m.id }],
    [m.id, { dayId: m.dayId, order: m.order, time: m.time || "", backupFor: null }],
    ...others.map((x) => [x.id, { backupFor: m.id }]),
  ];
  S.sheet = null;
  await S.store.batchUpdateItems(S.tripId, ups);
  const what = `swapped ${label(m)} for its backup ${label(b)} on ${C.dayLabel(m.dayId)}`;
  await C.log(what);
  await C.touchTrip();
  C.render();
  C.undoBar(`${b.title} is now the plan; ${m.title} is the backup`, C.restoreOrder(before, what));
}

// A backup goes back to the Ideas list.
async function removeBackup(id) {
  const b = stop(id);
  if (!b) return;
  const before = [[id, { backupFor: b.backupFor || null, dayId: b.dayId || null, order: b.order || 0 }]];
  await C.S.store.updateItem(C.S.tripId, id, { backupFor: null, dayId: null, order: 0, ...C.stampMe() });
  await C.log(`took ${label(b)} out of the backups (back to Ideas)`);
  await C.touchTrip();
  C.render();
  C.undoBar(`${b.title} is back in Ideas`, C.restoreOrder(before, "undid taking a backup out"));
}

// A main stop is deleted: its backups go to Ideas (backupFor cleared). Returns a function that puts the link back (for Undo).
export async function detachBackups(mainId) {
  const list = backupsOf(C.S, mainId);
  if (!list.length) return async () => {};
  await C.S.store.batchUpdateItems(C.S.tripId, list.map((x) => [x.id, { backupFor: null, ...C.stampMe() }]));
  return async () => {
    const ids = list.filter((x) => stop(x.id));
    if (ids.length) await C.S.store.batchUpdateItems(C.S.tripId, ids.map((x) => [x.id, { backupFor: mainId, ...C.stampMe() }]));
  };
}

function addDayModal() {
  const { S, esc } = C;
  C.openModal(`<h3>Add a backup day</h3>
    <label>Name<input name="title" placeholder="e.g. Rainy day: museums" autocomplete="off"></label>
    <label>City<input name="base" placeholder="Town or hotel"></label>
    <label>Start from a copy of<select name="copy"><option value="">An empty day</option>${S.trip.days.map((d, i) => `<option value="${d.id}">Day ${i + 1}${d.title || d.base ? " · " + esc(d.title || d.base) : ""} (${C.dayItems(d.id).length} stops)</option>`).join("")}</select></label>`,
  async (f) => {
    const src = S.trip.days.find((d) => d.id === f.copy);
    const day = { id: C.uid(), title: (f.title || "").trim() || (src ? "Backup for " + C.dayLabel(src.id) : ""), base: (f.base || "").trim() || src?.base || "", notes: src?.notes || "" };
    if (src?.startTime) day.startTime = src.startTime;
    await S.store.txTrip(S.tripId, (cur) => ({ backupDays: [...(cur.backupDays || []), day], ...C.stampMe() }));
    if (src) {
      for (const it of C.dayItems(src.id).filter((x) => !x.rest)) {
        const { id, ...rest } = JSON.parse(JSON.stringify(it));
        await S.store.addItem(S.tripId, { ...rest, dayId: day.id, backupFor: null, addedAt: Date.now(), ...C.stampMe() });
      }
    }
    await C.log(`added a backup day${day.title ? " “" + day.title + "”" : ""}${src ? " (copy of " + C.dayLabel(src.id) + ")" : ""}`);
    C.render();
  });
}

function swapDayModal(bdId) {
  const { S, esc } = C;
  const bd = bdays(S).find((d) => d.id === bdId);
  if (!bd) return;
  C.openModal(`<h3>Use “${esc(bd.title || bd.base || "this backup day")}” instead of…</h3>
    <div class="pick-days">${S.trip.days.map((d, i) => `<label class="pick"><input type="radio" name="slot" value="${i}" ${i === 0 ? "checked" : ""}> Day ${i + 1}${C.dayDate(i) ? " · " + C.fmtDay(C.dayDate(i)) : ""}${d.title || d.base ? " · " + esc(d.title || d.base) : ""} <span class="muted small">(${C.dayItems(d.id).length} stops)</span></label>`).join("")}</div>
    <p class="muted small">The day you replace moves into Backup days. Dates stay where they are.</p>`,
  async (f) => { await swapDay(bdId, +f.slot); });
}
async function swapDay(bdId, i) {
  const { S } = C;
  const bd = bdays(S).find((d) => d.id === bdId), old = S.trip.days[i];
  if (!bd || !old) return;
  const apply = (outId, inId) => (cur) => {
    const days = [...cur.days], back = [...(cur.backupDays || [])];
    const k = days.findIndex((d) => d.id === outId), j = back.findIndex((d) => d.id === inId);
    if (k < 0 || j < 0) return null;
    const [inDay] = back.splice(j, 1);
    back.push(days[k]);
    days[k] = inDay;
    return { days, backupDays: back, ...C.stampMe() };
  };
  await S.store.txTrip(S.tripId, apply(old.id, bd.id));
  const what = `swapped Day ${i + 1} for the backup day “${bd.title || bd.base || "backup"}”`;
  await C.log(what);
  await C.touchTrip();
  C.render();
  C.undoBar(`Day ${i + 1} is now “${bd.title || bd.base || "the backup day"}”`, async () => {
    await S.store.txTrip(S.tripId, apply(bd.id, old.id));
    await C.log(`undid: ${what}`);
  });
}

// Delete a backup day: its stops go back to Ideas, rest blocks are removed. Undo brings it all back.
async function deleteBackupDay(id) {
  const { S } = C;
  const bd = bdays(S).find((d) => d.id === id);
  if (!bd) return;
  if (!confirm(`Delete the backup day “${bd.title || bd.base || "backup"}”? Its stops go back to Ideas.`)) return;
  const list = S.items.filter((x) => x.dayId === id);
  const back = list.filter((x) => !x.rest), rest = list.filter((x) => x.rest).map((x) => JSON.parse(JSON.stringify(x)));
  const before = back.map((x) => [x.id, { dayId: id, order: x.order || 0, time: x.time || "" }]);
  if (back.length) await S.store.batchUpdateItems(S.tripId, back.map((x) => [x.id, { dayId: null, order: 0, time: "", ...C.stampMe() }]));
  if (rest.length) await S.store.deleteItems(S.tripId, rest.map((x) => x.id));
  await S.store.txTrip(S.tripId, (cur) => ({ backupDays: (cur.backupDays || []).filter((d) => d.id !== id), ...C.stampMe() }));
  await C.log(`deleted the backup day “${bd.title || bd.base || "backup"}”`);
  C.render();
  C.undoBar(`Backup day deleted${back.length ? `. ${back.length} stop${back.length === 1 ? "" : "s"} back in Ideas` : ""}`, async () => {
    const copy = JSON.parse(JSON.stringify(bd));
    await S.store.txTrip(S.tripId, (cur) => ((cur.backupDays || []).some((d) => d.id === id) ? null : { backupDays: [...(cur.backupDays || []), copy], ...C.stampMe() }));
    await C.restoreOrder(before, "deleted a backup day")();
    for (const doc of rest) await C.restoreDeleted(doc)();
  });
}

// "Add to day" from Ideas: the picker offers "as a backup for…". Returns true when it handled the item.
export function backupOptions(S, esc, exceptId) {
  const placed = S.items.filter((x) => x.id !== exceptId && !x.rest && S.trip.days.some((d) => d.id === x.dayId));
  if (!placed.length) return "";
  const opts = placed.sort((a, b) => S.trip.days.findIndex((d) => d.id === a.dayId) - S.trip.days.findIndex((d) => d.id === b.dayId) || (a.order || 0) - (b.order || 0))
    .map((x) => `<option value="${x.id}">Day ${S.trip.days.findIndex((d) => d.id === x.dayId) + 1} · ${esc(x.title || "Untitled")}</option>`).join("");
  return `<label class="bk-pick">…or as a backup for<select name="bkFor"><option value="">Not a backup</option>${opts}</select></label>`;
}
export async function attachFromPicker(itemId, mainId) {
  const { S } = C;
  const it = stop(itemId), m = stop(mainId);
  if (!it || !m) return;
  await S.store.updateItem(S.tripId, itemId, { backupFor: m.id, dayId: null, order: 0, time: "", userEdited: true, ...C.stampMe() });
  await C.log(`added “${it.title}” as a backup for “${m.title}”`);
  await C.touchTrip();
  C.render();
}

export function init(ctx) {
  C = ctx;
  document.head.append(Object.assign(document.createElement("style"), { id: "css-backups", textContent: CSS }));
  ctx.attachBackup = attachFromPicker;
  ctx.detachBackups = detachBackups;
  ctx.action("bkAdd", (btn, id) => addModal({ mainId: id }));
  ctx.action("bkSwap", (btn) => swapBackup(btn.dataset.id, btn.dataset.b));
  ctx.action("bkRemove", (btn, id) => removeBackup(id));
  ctx.action("bkDayAdd", () => addDayModal());
  ctx.action("bkDaySwap", (btn, id) => swapDayModal(id));
  ctx.action("bkDayAddStop", (btn, id) => addModal({ dayId: id }));
  ctx.action("bkDayDelete", (btn, id) => deleteBackupDay(id));
}
