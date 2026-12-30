// Staged Firestore for multi-step tools: collect the writes, then send them once as a single atomic commit.
import { matchTrip } from "./view.js";

export const MAX_WRITES = 480;
// Someone (or a second call from the same chat) saved the trip while this tool ran: nothing was written, so read it afresh and do it
// again, up to five times. Steps inside apply_changes don't: the whole apply_changes runs again.
export const again = (t) => ({ ...t, async run(a, c) {
  for (let i = 1; ; i++) {
    try { return await t.run(structuredClone(a), c); }
    catch (e) { if (!e?.again || c.staged || i >= 5) throw e; }
    await new Promise((r) => setTimeout(r, 50 * i + Math.random() * 150));
  }
} });
export async function stageFor(c, tripRef) {
  const trips = await c.fs.tripsFor(c.email);
  const trip = matchTrip(trips, tripRef);
  const items = await c.fs.items(trip.id);
  const readTime = trip.updateTime; // the trip as we read it: flush() only writes it if nobody changed it since
  const log = []; // { kind: create|patch|remove, path, data }
  const apply = (path, data) => { if (path === `trips/${trip.id}`) Object.assign(trip, data); };
  const fs = {
    tripsFor: async () => [trip],
    items: async () => items,
    get: (p) => c.fs.get(p),
    batch() {
      return {
        get size() { return log.length; },
        create(path, data) { log.push({ kind: "create", path, data }); },
        patch(path, data) { log.push({ kind: "patch", path, data }); apply(path, data); },
        patchIf(path, data) { this.patch(path, data); }, // no precondition while staged: flush() sends everything in one commit
        touches: () => false,
        remove(path) { log.push({ kind: "remove", path }); },
        async commit() {},
      };
    },
    patch: async (path, data) => { log.push({ kind: "patch", path, data }); apply(path, data); },
    txTrip: async (_id, fn) => {
      const patch = fn(JSON.parse(JSON.stringify(trip)));
      if (!patch) return null;
      log.push({ kind: "patch", path: `trips/${trip.id}`, data: patch });
      Object.assign(trip, patch);
      return patch;
    },
  };
  // Folds the log so each document is written once, then sends it as one atomic commit.
  // `extra(b)` may add more writes (the activity entry) to that same commit.
  const flush = async (extra) => {
    const byPath = new Map();
    for (const w of log) {
      const cur = byPath.get(w.path);
      if (!cur) byPath.set(w.path, { ...w, data: w.data ? { ...w.data } : undefined });
      else if (w.kind === "remove") byPath.set(w.path, cur.kind === "create" ? { kind: "drop" } : { kind: "remove", path: w.path });
      else if (cur.kind === "remove" || cur.kind === "drop") throw new Error("Internal: wrote to a removed place.");
      else { cur.data = { ...cur.data, ...w.data }; if (w.kind === "create") cur.kind = "create"; }
    }
    const out = [...byPath.values()].filter((w) => w.kind !== "drop");
    if (out.length > MAX_WRITES) throw new Error(`That would change ${out.length} records at once (the limit is ${MAX_WRITES}). Split it into smaller calls.`);
    const b = c.fs.batch();
    for (const w of out) {
      if (w.kind === "patch" && w.path === `trips/${trip.id}` && readTime) b.patchIf(w.path, w.data, readTime);
      else b[w.kind](w.path, ...(w.data ? [w.data] : []));
    }
    if (extra) await extra(b);
    try { await b.commit(); }
    catch (e) {
      if (e?.status === 409 || e?.status === 404 || e?.code === "FAILED_PRECONDITION" || e?.code === "ABORTED" || e?.code === "NOT_FOUND") throw Object.assign(new Error("The trip changed while I was saving, so nothing was applied. Try again."), { again: true });
      throw e;
    }
    return out.length;
  };
  return { trip, items, fs, log, flush };
}

