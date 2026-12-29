// Firestore REST client that acts as the signed-in user: every request carries the user's own Firebase ID token,
// so the published firestore.rules (members, aiUsers) decide what the connector may read or write.

export function decode(v) {
  if (v == null) return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("nullValue" in v) return null;
  if ("timestampValue" in v) return Date.parse(v.timestampValue);
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(decode);
  if ("mapValue" in v) return decodeFields(v.mapValue.fields);
  if ("geoPointValue" in v) return v.geoPointValue;
  return null;
}
export const decodeFields = (f) => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, decode(v)]));
export function encode(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "string") return { stringValue: v };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encode) } };
  return { mapValue: { fields: encodeFields(v) } };
}
export const encodeFields = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, encode(v)]));

// Every outgoing request has a deadline, so a stalled Google or Firestore call fails with a clear message instead of hanging the tool.
export const FETCH_MS = 10000;
export class FetchTimeout extends Error {}
export async function fetchJson(url, init = {}, ms = FETCH_MS) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { ...init, signal: ctl.signal });
    let j = {};
    try { j = await r.json(); } catch (e) { if (ctl.signal.aborted) throw e; } // an empty or non-JSON body is fine; a stalled one is a timeout
    return { r, j, ok: r.ok, status: r.status };
  } catch (e) {
    if (ctl.signal.aborted) throw new FetchTimeout("Timed out talking to " + new URL(url).host + ". Try again.");
    throw e;
  } finally { clearTimeout(timer); }
}

export class FirestoreError extends Error {
  constructor(status, body) {
    super(`Firestore ${status}: ${body?.error?.message || ""}`.trim());
    this.status = status;
    this.detail = `${body?.error?.message || ''}`.slice(0, 200);
    this.code = body?.error?.status;
  }
}

const maskOf = (data) => Object.keys(data).filter((k) => data[k] !== undefined).map((k) => "updateMask.fieldPaths=" + encodeURIComponent(k)).join("&");

export function firestoreClient(env, idToken, renew) {
  const root = `${(env.FIRESTORE_HOST || "https://firestore.googleapis.com").replace(/\/$/, "")}/v1/projects/${env.FIREBASE_PROJECT}/databases/(default)/documents`;
  let token = idToken;
  // Reads of the trip list and of a trip's items are remembered for the length of one tool call, and forgotten by any write,
  // so a card's structure step does not read again what the tool just read (and always sees what the tool just wrote).
  let tripsMemo = null, tripsSeen = null;
  const itemsMemo = new Map();
  const forget = () => { tripsMemo = null; itemsMemo.clear(); };
  const call = async (method, path, body) => {
    const write = method !== "GET" && !path.endsWith(":runQuery");
    try {
      for (let again = 0; ; again++) {
        const { ok, status, j } = await fetchJson(root + path, {
          method,
          headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: body ? JSON.stringify(body) : undefined,
        }, Number(env.FETCH_MS) || undefined);
        // A cached ID token Google has since revoked: get a fresh one once and go again.
        if (status === 401 && renew && !again) { token = await renew(); continue; }
        if (!ok) throw new FirestoreError(status, j);
        return j;
      }
    } catch (e) {
      // A write that timed out may still have gone through, so never say "just try again".
      if (e instanceof FetchTimeout && write) throw new FetchTimeout("Timed out saving to the trip planner. The change may already have been saved: check the trip before repeating it.");
      throw e;
    } finally { if (write) forget(); }
  };
  const toDoc = (d) => {
    const o = { id: d.name.split("/").pop(), ...decodeFields(d.fields) };
    Object.defineProperty(o, "updateTime", { value: d.updateTime, enumerable: false });
    return o;
  };
  const dup = (o) => { const c = structuredClone(o); if (o.updateTime) Object.defineProperty(c, "updateTime", { value: o.updateTime, enumerable: false }); return c; };
  // runQuery lives on the parent document: "" for top-level collections, "/trips/ID" for sub-collections.
  const query = async (parent, structuredQuery) => {
    const rows = await call("POST", `${parent}:runQuery`, { structuredQuery });
    return rows.filter((r) => r.document).map((r) => toDoc(r.document));
  };
  const docName = (path) => `projects/${env.FIREBASE_PROJECT}/databases/(default)/documents/${path}`;
  const memo = (map, key, load) => {
    let p = map.get(key);
    if (!p) { p = load(); map.set(key, p); p.catch(() => map.get(key) === p && map.delete(key)); }
    return p.then((v) => v.map(dup));
  };
  const api = {
    // Several writes in one atomic request (the Worker's free plan allows few outgoing requests per call).
    // b.create fails if the id exists; b.patch changes only the named fields; b.remove deletes.
    // b.patchIf is b.patch that fails if the document changed since `updateTime` (a doc read earlier carries it).
    batch() {
      const writes = [], touched = new Set();
      return {
        get size() { return writes.length; },
        touches: (path) => touched.has(path),
        create(path, data) { touched.add(path); writes.push({ update: { name: docName(path), fields: encodeFields(data) }, currentDocument: { exists: false } }); },
        patch(path, data, updateTime) {
          touched.add(path);
          const keys = Object.keys(data).filter((k) => data[k] !== undefined);
          writes.push({ update: { name: docName(path), fields: encodeFields(data) }, updateMask: { fieldPaths: keys }, currentDocument: updateTime ? { updateTime } : { exists: true } });
        },
        patchIf(path, data, updateTime) { if (!updateTime) throw new Error("patchIf needs the document's updateTime."); this.patch(path, data, updateTime); },
        remove(path) { touched.add(path); writes.push({ delete: docName(path) }); },
        async commit() { for (let i = 0; i < writes.length; i += 500) await call("POST", ":commit", { writes: writes.slice(i, i + 500) }); },
      };
    },
    async get(path) {
      try { return toDoc(await call("GET", "/" + path)); }
      catch (e) { if (e.status === 404) return null; throw e; }
    },
    // aiUsers/{email}: the rules let an account read only its own doc, so 404 means "not an AI user".
    exists: async (path) => !!(await api.get(path)),
    tripsFor(email) {
      if (!tripsMemo) {
        tripsMemo = query("", {
          from: [{ collectionId: "trips" }],
          where: { fieldFilter: { field: { fieldPath: "members" }, op: "ARRAY_CONTAINS", value: { stringValue: email } } },
        });
        const mine = tripsMemo;
        mine.then((v) => { tripsSeen = v; }, () => { if (tripsMemo === mine) tripsMemo = null; });
      }
      return tripsMemo.then((v) => v.map(dup));
    },
    // The trips as they were first read in this tool call (ids and names), for cards that only need to say which trip.
    async tripIndex(email) { return tripsSeen ? tripsSeen.map(dup) : api.tripsFor(email); },
    items: (tripId) => memo(itemsMemo, tripId, () => query(`/trips/${tripId}`, { from: [{ collectionId: "items" }], limit: 2000 })),
    activity: (tripId, limit = 30) => query(`/trips/${tripId}`, {
      from: [{ collectionId: "activity" }], orderBy: [{ field: { fieldPath: "at" }, direction: "DESCENDING" }], limit,
    }),
    // Patch named fields of one document.
    async patch(path, data) {
      return toDoc(await call("PATCH", `/${path}?${maskOf(data)}`, { fields: encodeFields(data) }));
    },
    // New document with the given id in a collection path like "trips/T1/items". Fails (409) if the id exists.
    async create(collection, id, data) {
      return toDoc(await call("POST", `/${collection}?documentId=${encodeURIComponent(id)}`, { fields: encodeFields(data) }));
    },
    async remove(path) { await call("DELETE", "/" + path); },
    // Read-modify-write one trip: fn(current) returns the fields to change (or null for nothing). The write carries the
    // document's updateTime as a precondition, so if someone else saved in between it reads again and retries.
    async txTrip(tripId, fn, tries = 5) {
      for (let i = 0; i < tries; i++) {
        const raw = await call("GET", "/trips/" + tripId);
        const patch = fn(toDoc(raw));
        if (!patch) return null;
        try {
          await call("POST", ":commit", { writes: [{
            update: { name: `projects/${env.FIREBASE_PROJECT}/databases/(default)/documents/trips/${tripId}`, fields: encodeFields(patch) },
            updateMask: { fieldPaths: Object.keys(patch).filter((k) => patch[k] !== undefined) },
            currentDocument: { updateTime: raw.updateTime },
          }] });
          return patch;
        } catch (e) {
          if (i < tries - 1 && (e.status === 409 || e.code === "FAILED_PRECONDITION" || e.code === "ABORTED")) continue;
          throw e;
        }
      }
    },
  };
  return api;
}
