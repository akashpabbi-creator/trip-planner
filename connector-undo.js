// Undo for changes made through the Trips connector (Claude or Gemini), from the Recent changes screen.
// The connector (mcp/src/undo.js) writes each change as an activity entry with `undo`: a JSON list of inverse steps. This module
// runs the same steps with the app's own store, so a change made in Claude can be taken back here. Keep the two in step:
// when mcp/src/undo.js gets a new op, add it to run() below (or to UNSUPPORTED if the app should not do it).
let ctx;
const UNSUPPORTED = new Set(["deleteTrip"]); // removing a whole trip stays in Claude
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const LISTS = { checklist: "the Kit list", tripNotes: "trip notes", bookings: "bookings", extras: "the budget extras" };
let busy = false;

const opsOf = (a) => { try { return JSON.parse(a.undo); } catch { return null; } };
// Only Akash (the account with the connector) gets the button, and only for entries the app knows how to take back.
export function canUndo(a) {
  if (!ctx?.S.aiUser || !a.undo || a.undone) return false;
  const ops = opsOf(a);
  return !!ops?.length && !ops.some((o) => UNSUPPORTED.has(o.op));
}
const fromConnector = (a) => !!a.via && /^(Claude|Gemini)$/.test(a.via);
export function rowHtml(a, plain) {
  const { esc } = ctx, S = ctx.S;
  const who = S.aiUser && fromConnector(a) ? a.byName || a.via : ctx.who(a.by);
  const badge = a.undone ? ` <span class="tag undone">Undone</span>` : "";
  const btn = canUndo(a) ? ` <button type="button" class="btn-s act-undo" data-action="undoEntry" data-id="${esc(a.id)}">Undo</button>` : "";
  return `<li><span class="f-time">${new Date(a.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</span><span class="f-who">${esc(who)}</span> ${esc(plain(a.text))}${badge}${btn}</li>`;
}

async function run(op) {
  const { S } = ctx, store = S.store, tripId = S.tripId, me = ctx.stampMe();
  const item = (id) => S.items.find((i) => i.id === id);
  if (op.op === "deleteItem") {
    const it = item(op.id);
    if (!it) return;
    if (!op.force && S.trip.days.some((d) => d.id === it.dayId)) throw new Error(`“${it.title}” has since been put on a day, so it was left alone. Remove it from that day yourself.`);
    await store.deleteItem(tripId, op.id);
  } else if (op.op === "removeListed") {
    await store.txTrip(tripId, (cur) => {
      const list = Array.isArray(cur[op.field]) ? cur[op.field] : [];
      const next = list.filter((x) => !op.ids.includes(x.id));
      return next.length !== list.length ? { [op.field]: next, ...me } : null;
    });
  } else if (op.op === "reinsertListed") {
    await store.txTrip(tripId, (cur) => {
      const list = Array.isArray(cur[op.field]) ? [...cur[op.field]] : [];
      let n = 0;
      for (const e of [...op.entries].sort((a, b) => a.at - b.at)) {
        if (list.some((x) => x.id === e.item.id)) continue;
        list.splice(Math.min(e.at, list.length), 0, e.item);
        n++;
      }
      return n ? { [op.field]: list, ...me } : null;
    });
  } else if (op.op === "patchListed") {
    await store.txTrip(tripId, (cur) => {
      const list = [...(cur[op.field] || [])];
      const i = list.findIndex((x) => x.id === op.id);
      if (i < 0) throw new Error(`That entry in ${LISTS[op.field] || op.field} has since been removed, so it was left alone.`);
      for (const k of Object.keys(op.after)) if (!same(list[i][k], op.after[k])) throw new Error(`“${list[i].title || list[i].text || list[i].label || op.id}” has been changed since, so it was left alone.`);
      list[i] = { ...list[i], ...op.before };
      return { [op.field]: list, ...me };
    });
  } else if (op.op === "restoreItem") {
    if (!item(op.id)) await store.restoreItem(tripId, op.id, op.data);
  } else if (op.op === "patchItem") {
    const it = item(op.id);
    if (!it) throw new Error("That place has since been removed, so it was left alone.");
    for (const k of Object.keys(op.after)) if (!same(it[k], op.after[k])) throw new Error(`“${it.title}” has been changed since, so it was left alone.`);
    await store.updateItem(tripId, op.id, { ...op.before, ...me });
  } else if (op.op === "restoreFields") {
    await store.txTrip(tripId, (cur) => {
      for (const k of Object.keys(op.after)) if (!same(cur[k], op.after[k])) throw new Error(`The trip's ${k} has been changed since, so it was left alone.`);
      return { ...op.before, ...me };
    });
  } else if (op.op === "deleteJoin") {
    await store.deleteJoin(op.code).catch(() => {});
  } else throw new Error("That change can't be undone here. Ask Claude to undo it.");
}

// Takes one entry back, newest step first. Stops at the first step that was changed since and says why.
export async function undoEntry(id) {
  const { S } = ctx, a = S.activity.find((x) => x.id === id);
  if (!a || busy || !canUndo(a)) return;
  busy = true;
  try {
    for (const op of opsOf(a).reverse()) await run(op);
    await S.store.updateActivity(S.tripId, a.id, { undone: true });
    await ctx.log(`undid: ${a.text}`);
    ctx.toast("Undone.");
  } catch (e) {
    console.warn("undoEntry", e);
    ctx.toast(/left alone|can't be undone/.test(e.message) ? e.message : "Couldn't undo that. Check your connection and try again.", 6000);
  } finally {
    busy = false;
    ctx.render();
  }
}

export function init(c) {
  ctx = c;
  document.head.append(Object.assign(document.createElement("style"), { id: "css-connector-undo", textContent: `
.feed li .act-undo { margin-left: 6px; padding: 2px 10px; min-height: 28px; }
.feed .tag.undone { margin-left: 6px; }` }));
  ctx.action("undoEntry", async (b) => { b.disabled = true; await undoEntry(b.dataset.id); });
}
