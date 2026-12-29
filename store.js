// Data layer. Two interchangeable backends with the same API:
//  - Firebase (Google sign-in + Firestore realtime) when window.FIREBASE_CONFIG is set
//  - Demo (localStorage + BroadcastChannel) otherwise, so the app can be tried with no setup.

const FB = "https://www.gstatic.com/firebasejs/10.12.2/";

// Lists on the trip whose entries carry an id and whose order doesn't matter (the screens sort them). `days` is not one: its order is the plan.
const ID_LISTS = ["extras", "spends", "bookings", "checklist", "tripNotes", "papers"];
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
// Splits a trip patch into entries taken out of and put into those lists, and the rest. A changed entry is both: the old one out, the new one in.
export function listChanges(before, patch) {
  const rest = {}, gone = {}, added = {};
  for (const [k, next] of Object.entries(patch)) {
    const prev = before[k] ?? [];
    const plain = (l) => Array.isArray(l) && l.every((x) => x && typeof x === "object" && x.id != null);
    if (!ID_LISTS.includes(k) || !plain(prev) || !plain(next)) { rest[k] = next; continue; }
    const had = new Set(prev.map(canon)), has = new Set(next.map(canon));
    const out = prev.filter((x) => !has.has(canon(x))), put = next.filter((x) => !had.has(canon(x)));
    if (out.length) gone[k] = out;
    if (put.length) added[k] = put;
  }
  return { rest, gone, added };
}
// Both phones changed the same entry offline: two versions of it arrive. Show the last one.
function oneEach(t) {
  for (const k of ID_LISTS) if (Array.isArray(t[k]) && new Set(t[k].map((x) => x?.id)).size < t[k].length) t[k] = [...new Map(t[k].map((x) => [x?.id, x])).values()];
  return t;
}

export async function createStore() {
  if (window.FIREBASE_CONFIG) return firebaseStore(window.FIREBASE_CONFIG);
  return demoStore();
}

/* ------------------------------------------------------------------ Firebase */
async function firebaseStore(config) {
  const appMod = await import(FB + "firebase-app.js");
  const authMod = await import(FB + "firebase-auth.js");
  const fs = await import(FB + "firebase-firestore.js");

  const app = appMod.initializeApp(config);
  const auth = authMod.getAuth(app);
  const db = fs.initializeFirestore(app, {
    ignoreUndefinedProperties: true,
    localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }),
  });
  // Local testing only: point at the Firebase emulators.
  if (window.FIREBASE_EMULATORS) {
    authMod.connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    fs.connectFirestoreEmulator(db, "127.0.0.1", 8080);
  }

  const snapToObj = (d) => ({ id: d.id, ...d.data() });
  const bridgeRef = (token) => fs.doc(db, "bridges", token);

  // Sync indicator: counts writes the server hasn't confirmed yet. Offline writes stay pending until we reconnect.
  let pending = 0;
  const syncCbs = new Set();
  const syncState = () => (!navigator.onLine ? "offline" : pending > 0 ? "saving" : "saved");
  const syncEmit = () => syncCbs.forEach((cb) => cb(syncState()));
  const track = (p) => {
    pending++;
    syncEmit();
    const done = () => { pending--; syncEmit(); };
    p.then(done, done);
    return p;
  };
  // Firestore write promises only resolve on a server ack, so offline they'd hang (pop-ups stay open, follow-up writes never issue).
  // settle() lets callers continue when offline, or after 0.8s online (flaky signal); the write itself stays queued in the SDK.
  // Errors that land after we settled can't reach the caller, so they go to onWriteError callbacks.
  const errCbs = new Set();
  const settle = (p, ms = 800) =>
    new Promise((res, rej) => {
      let done = false;
      const fin = () => { if (!done) { done = true; clearTimeout(t); res(); } };
      const t = setTimeout(fin, ms);
      if (!navigator.onLine) fin();
      p.then(fin, (e) => {
        if (!done) { done = true; clearTimeout(t); return rej(e); }
        console.error(e);
        errCbs.forEach((cb) => cb(e));
      });
    });
  const wr = (p, val) => settle(track(p)).then(() => val);
  window.addEventListener("online", syncEmit);
  window.addEventListener("offline", syncEmit);
  fs.onSnapshotsInSync(db, syncEmit);
  const tripRef = (id) => fs.doc(db, "trips", id);
  const sub = (tripId, name) => fs.collection(db, "trips", tripId, name);

  let driveTok = {};
  const store = {
    mode: "firebase",
    pendingCount: () => pending, // writes made here that the server has not confirmed yet (offline edits wait here)
    onSync(cb) {
      syncCbs.add(cb);
      cb(syncState());
      return () => syncCbs.delete(cb);
    },
    onWriteError(cb) {
      errCbs.add(cb);
      return () => errCbs.delete(cb);
    },
    onUser(cb) {
      return authMod.onAuthStateChanged(auth, (u) =>
        cb(u ? { email: u.email.toLowerCase(), name: u.displayName || u.email.split("@")[0], photo: u.photoURL } : null)
      );
    },
    async signIn() {
      const provider = new authMod.GoogleAuthProvider();
      if (window.FIREBASE_EMULATORS && window.TEST_GOOGLE_USER) {
        // Emulator accepts an unsigned Google ID token; lets automated tests sign in without a popup.
        const u = window.TEST_GOOGLE_USER;
        const tok = JSON.stringify({ sub: u.email, email: u.email, email_verified: true, name: u.name });
        return authMod.signInWithCredential(auth, authMod.GoogleAuthProvider.credential(tok));
      }
      try {
        await authMod.signInWithPopup(auth, provider);
      } catch (e) {
        if (e.code === "auth/popup-blocked" || e.code === "auth/operation-not-supported-in-this-environment") {
          await authMod.signInWithRedirect(auth, provider);
        } else throw e;
      }
    },
    // Google Drive access (drive.file only: folders the user picks and files the app makes), asked for when first needed.
    // Re-authenticates the SAME account with the extra scope; the token lasts about an hour and is only kept in memory.
    async driveToken() {
      if (window.FIREBASE_EMULATORS) return "emulator-drive-token";
      if (driveTok.t && driveTok.exp > Date.now() + 120000) return driveTok.t;
      const provider = new authMod.GoogleAuthProvider();
      provider.addScope("https://www.googleapis.com/auth/drive.file");
      provider.setCustomParameters({ login_hint: auth.currentUser?.email || "" });
      const r = await authMod.reauthenticateWithPopup(auth.currentUser, provider);
      const t = authMod.GoogleAuthProvider.credentialFromResult(r)?.accessToken;
      if (!t) throw new Error("Google didn't give Drive access");
      driveTok = { t, exp: Date.now() + 55 * 60000 };
      return t;
    },
    // The cached Drive token when there is one (no popup), else null: for background filing.
    driveTokenWarm: () => (window.FIREBASE_EMULATORS ? "emulator-drive-token" : driveTok.t && driveTok.exp > Date.now() + 120000 ? driveTok.t : null),
    signOut: () => authMod.signOut(auth),
    idToken: (force) => auth.currentUser?.getIdToken(!!force),

    watchTrips(email, cb, onErr) {
      const q = fs.query(fs.collection(db, "trips"), fs.where("members", "array-contains", email));
      return fs.onSnapshot(q, (s) => cb(s.docs.map(snapToObj)), onErr);
    },
    createTrip(data) {
      const ref = fs.doc(fs.collection(db, "trips"));
      return wr(fs.setDoc(ref, data), ref.id);
    },
    updateTrip: (id, patch) => fs.updateDoc(tripRef(id), patch),
    async deleteTrip(id, token) {
      // Only the owner may delete: the rules block just the trip doc, so without this check anyone could wipe the stops and activity first.
      const trip = (await fs.getDoc(tripRef(id))).data();
      if (!trip || trip.owner !== auth.currentUser?.email?.toLowerCase()) throw Object.assign(new Error("Only the owner can delete this trip."), { code: "permission-denied" });
      if (!token) token = trip.bridge?.token; // older trips kept the token on the trip
      if (token) await fs.deleteDoc(bridgeRef(token)).catch(() => {});
      if (trip.join?.code) await fs.deleteDoc(fs.doc(db, "joins", trip.join.code)).catch(() => {});
      for (const name of ["items", "activity", "presence", "files"]) {
        const s = await fs.getDocs(sub(id, name));
        await Promise.all(s.docs.map((d) => fs.deleteDoc(d.ref)));
      }
      await fs.deleteDoc(tripRef(id));
    },
    // Read-modify-write on the trip doc so two people changing days at once don't overwrite each other.
    // Offline (transactions need the server) it falls back to cache read + updateDoc; two people editing the same list field
    // offline may overwrite each other (last sync wins).
    txTrip(id, fn) {
      // Offline the write waits on this phone and lands later, on top of whatever the other phone wrote meanwhile. So lists are sent as
      // "take these entries out, put these in", not as a whole: two expenses added on two offline phones are both kept.
      const viaCache = async () => {
        const snap = await fs.getDocFromCache(tripRef(id)).catch(() => fs.getDoc(tripRef(id)));
        const patch = fn({ id, ...snap.data() });
        if (!patch) return;
        const { rest, gone, added } = listChanges(snap.data() || {}, patch); // data() is a fresh copy: fn may have changed the first in place
        const batch = fs.writeBatch(db);
        const first = { ...rest, ...Object.fromEntries(Object.entries(gone).map(([k, v]) => [k, fs.arrayRemove(...v)])) };
        if (Object.keys(first).length) batch.update(tripRef(id), first);
        if (Object.keys(added).length) batch.update(tripRef(id), Object.fromEntries(Object.entries(added).map(([k, v]) => [k, fs.arrayUnion(...v)])));
        await batch.commit();
      };
      if (!navigator.onLine) return viaCache();
      return fs
        .runTransaction(db, async (tx) => {
          const snap = await tx.get(tripRef(id));
          const patch = fn({ id, ...snap.data() });
          if (patch) tx.update(tripRef(id), patch);
        })
        .catch((e) => (e.code === "unavailable" || e.code === "failed-precondition" || /offline/i.test(e.message || "") ? viaCache() : Promise.reject(e)));
    },
    watchTrip: (id, cb, onErr) => fs.onSnapshot(tripRef(id), (d) => cb(d.exists() ? oneEach(snapToObj(d)) : null), onErr),
    watchItems: (id, cb) => fs.onSnapshot(sub(id, "items"), (s) => cb(s.docs.map(snapToObj))),
    watchActivity: (id, cb) =>
      fs.onSnapshot(fs.query(sub(id, "activity"), fs.orderBy("at", "desc"), fs.limit(200)), (s) => cb(s.docs.map(snapToObj))),
    // Synced copies of documents: trips/{id}/files/{fileId}_{n}, each one a base64 chunk of the file (under 900 KB).
    watchFiles: (id, cb, onErr) => fs.onSnapshot(sub(id, "files"), (s) => cb(s.docs.map(snapToObj)), onErr || (() => cb([]))),
    async putFile(tripId, fileId, chunks, meta) {
      for (let n = 0; n < chunks.length; n++)
        await fs.setDoc(fs.doc(db, "trips", tripId, "files", `${fileId}_${n}`), { fileId, n, total: chunks.length, b64: chunks[n], ...meta });
    },
    async deleteFile(tripId, fileId, total) {
      for (let n = 0; n < total; n++) await fs.deleteDoc(fs.doc(db, "trips", tripId, "files", `${fileId}_${n}`)).catch(() => {});
    },

    addItem(tripId, data) {
      const ref = fs.doc(sub(tripId, "items"));
      return wr(fs.setDoc(ref, data), ref.id);
    },
    updateItem: (tripId, itemId, patch) => fs.updateDoc(fs.doc(db, "trips", tripId, "items", itemId), patch),
    deleteItem: (tripId, itemId) => fs.deleteDoc(fs.doc(db, "trips", tripId, "items", itemId)),
    // Many stops at once: one batch, one wait (a loop of awaited deletes took a round trip each).
    deleteItems(tripId, itemIds) {
      if (!itemIds.length) return Promise.resolve();
      const b = fs.writeBatch(db);
      for (const id of itemIds) b.delete(fs.doc(db, "trips", tripId, "items", id));
      return b.commit();
    },
    // Puts a deleted stop back under its old id (Undo).
    restoreItem: (tripId, itemId, data) => fs.setDoc(fs.doc(db, "trips", tripId, "items", itemId), data),
    batchUpdateItems(tripId, updates) {
      const b = fs.writeBatch(db);
      for (const [itemId, patch] of updates) b.update(fs.doc(db, "trips", tripId, "items", itemId), patch);
      return b.commit();
    },
    // Sets (or, when value is undefined, deletes) one nested field. Emails contain dots, so the path goes in as segments.
    setItemPath: (tripId, itemId, path, value) =>
      fs.updateDoc(fs.doc(db, "trips", tripId, "items", itemId), new fs.FieldPath(...path), value === undefined ? fs.deleteField() : value),
    arrayAdd: (tripId, itemId, field, value) => fs.updateDoc(fs.doc(db, "trips", tripId, "items", itemId), { [field]: fs.arrayUnion(value) }),
    arrayRemove: (tripId, itemId, field, value) => fs.updateDoc(fs.doc(db, "trips", tripId, "items", itemId), { [field]: fs.arrayRemove(value) }),
    log: (tripId, entry) => wr(fs.setDoc(fs.doc(sub(tripId, "activity")), entry)),
    // Undo from Recent changes: the trip fields, stop writes and the entry's undone flag go in one batch (all or nothing, and it also works offline).
    applyUndo(tripId, w) {
      const b = fs.writeBatch(db), item = (id) => fs.doc(db, "trips", tripId, "items", id);
      if (w.trip) {
        // Lists go in as "take these entries out, put these in" (as in txTrip offline), never as a whole: another phone's
        // entries that arrive before this lands would otherwise be wiped. days and backupDays stay last write wins.
        const { rest, gone, added } = listChanges(w.before || {}, w.trip);
        const first = { ...rest, ...Object.fromEntries(Object.entries(gone).map(([k, v]) => [k, fs.arrayRemove(...v)])) };
        if (Object.keys(first).length) b.update(tripRef(tripId), first);
        if (Object.keys(added).length) b.update(tripRef(tripId), Object.fromEntries(Object.entries(added).map(([k, v]) => [k, fs.arrayUnion(...v)])));
      }
      for (const [id, d] of Object.entries(w.sets)) b.set(item(id), d);
      for (const [id, d] of Object.entries(w.updates)) b.update(item(id), d);
      for (const id of w.deletes) b.delete(item(id));
      b.update(fs.doc(db, "trips", tripId, "activity", w.activityId), { undone: true });
      return b.commit();
    },

    // AI users: an `aiUsers/{email}` doc (made by hand in the console) turns on Gemini and Claude for that account.
    // Their key and Claude link token live in `private/{email}`, which nobody else can read.
    async aiUser(email) {
      try {
        return (await fs.getDoc(fs.doc(db, "aiUsers", email))).exists();
      } catch (e) {
        if (e.code === "permission-denied") return false;
        const c = await fs.getDocFromCache(fs.doc(db, "aiUsers", email)).catch(() => null); // offline: what we saw last time
        return c ? c.exists() : null; // null = couldn't tell yet, ask again when online
      }
    },
    // Creators: an `creators/{email}` doc lets that account create trips. Admins (AI users) manage the list and always count as creators.
    async isCreator(email) {
      try {
        return (await fs.getDoc(fs.doc(db, "creators", email))).exists();
      } catch (e) {
        if (e.code === "permission-denied") return false;
        const c = await fs.getDocFromCache(fs.doc(db, "creators", email)).catch(() => null); // offline: what we saw last time
        return c ? c.exists() : null; // null = couldn't tell yet, ask again when online
      }
    },
    watchCreators: (cb, onErr) => fs.onSnapshot(fs.collection(db, "creators"), (s) => cb(s.docs.map((d) => ({ email: d.id, ...d.data() }))), onErr),
    addCreator: (email, by) => fs.setDoc(fs.doc(db, "creators", email), { on: true, by, at: Date.now() }),
    removeCreator: (email) => fs.deleteDoc(fs.doc(db, "creators", email)),
    async ensureCreator(email) { // an admin's own doc, written the first time they open the hub
      const ref = fs.doc(db, "creators", email);
      if (!(await fs.getDoc(ref)).exists()) await fs.setDoc(ref, { on: true, by: email, at: Date.now() });
    },

    watchPrivate: (email, cb) => fs.onSnapshot(fs.doc(db, "private", email), (d) => cb(d.exists() ? d.data() : {}), (e) => { console.warn("private", e.message); cb({}); }),
    updatePrivate: (email, patch) => fs.setDoc(fs.doc(db, "private", email), patch, { merge: true }),

    // Join link: `joins/{code}` names a trip. The joiner can't read the trip yet, so this is one plain update (no transaction).
    // Emails contain dots, so the name goes in as a path of two segments.
    createJoin: (code, data) => fs.setDoc(fs.doc(db, "joins", code), data),
    deleteJoin: (code) => fs.deleteDoc(fs.doc(db, "joins", code)),
    async joinTrip(code, me) {
      const j = await fs.getDoc(fs.doc(db, "joins", code));
      if (!j.exists() || typeof j.data().tripId !== "string") return null;
      const tripId = j.data().tripId;
      await fs.updateDoc(tripRef(tripId), "members", fs.arrayUnion(me.email), new fs.FieldPath("memberNames", me.email), me.name,
        "lastJoin", code, "updatedBy", me.email, "updatedByName", me.name, "updatedAt", Date.now());
      return tripId;
    },

    // Claude link: a doc named by a secret token that a Claude session reads and writes.
    createBridge: (token, data) => fs.setDoc(bridgeRef(token), data),
    updateBridge: (token, patch) => fs.updateDoc(bridgeRef(token), patch),
    deleteBridge: (token) => fs.deleteDoc(bridgeRef(token)),
    watchBridge: (token, cb, onErr) => fs.onSnapshot(bridgeRef(token), (d) => cb(d.exists() ? d.data() : null), onErr),
    // Takes everything in the inbox and empties it, in a transaction so only one phone gets each entry.
    takeInbox: (token) =>
      fs.runTransaction(db, async (tx) => {
        const snap = await tx.get(bridgeRef(token));
        const inbox = snap.exists() ? snap.data().inbox || [] : [];
        if (inbox.length) tx.update(bridgeRef(token), { inbox: [] });
        return inbox;
      }),
  };
  for (const k of ["updateTrip", "updatePrivate", "updateItem", "deleteItem", "deleteItems", "restoreItem", "batchUpdateItems", "setItemPath", "arrayAdd", "arrayRemove", "txTrip", "applyUndo", "putFile", "deleteFile"]) {
    const fn = store[k];
    // txTrip runs the caller's function inside the transaction (it builds what the caller reads afterwards): give it the full 3 s, or the caller resumes before it ran.
    store[k] = (...a) => {
      const raw = track(fn(...a)), p = settle(raw, k === "txTrip" ? 3000 : 800);
      p.confirmed = raw; // resolves when the server has the write (callers that must be sure, like claiming a change, wait on this)
      return p;
    };
  }
  return store;
}

/* ---------------------------------------------------------------------- Demo */
function demoStore() {
  const KEY = "tripplanner-demo-v1";
  const chan = "BroadcastChannel" in window ? new BroadcastChannel(KEY) : null;
  const listeners = new Set();
  const load = () => {
    try {
      return JSON.parse(localStorage.getItem(KEY)) || { trips: {}, items: {}, activity: {}, presence: {}, bridges: {}, private: {}, joins: {} };
    } catch {
      return { trips: {}, items: {}, activity: {}, presence: {}, bridges: {}, private: {}, joins: {} };
    }
  };
  let state = load();
  const fix = () => { state.bridges ||= {}; state.private ||= {}; state.joins ||= {}; };
  fix();
  const save = () => {
    localStorage.setItem(KEY, JSON.stringify(state));
    chan?.postMessage("changed");
    emit();
  };
  const emit = () => listeners.forEach((fn) => fn());
  const reload = () => {
    state = load();
    fix();
    emit();
  };
  chan?.addEventListener("message", reload);
  window.addEventListener("storage", (e) => e.key === KEY && reload());
  const listen = (fn) => {
    const run = () => fn();
    listeners.add(run);
    queueMicrotask(run);
    return () => listeners.delete(run);
  };
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  const tripItems = (tripId) => (state.items[tripId] ||= {});

  // Each tab can pretend to be a different person, to try out joint editing.
  const nameKey = "tripplanner-demo-user";
  let user = JSON.parse(sessionStorage.getItem(nameKey) || "null");
  const userCbs = new Set();

  // Tests (and the console) can play the part of Claude writing to the inbox.
  window.__demoBridgePush = (token, entry) => {
    state = load();
    fix();
    const b = state.bridges[token];
    if (!b) return false;
    (b.inbox ||= []).push(entry);
    b.inboxAt = Date.now();
    save();
    return true;
  };

  return {
    mode: "demo",
    pendingCount: () => 0,
    onSync(cb) {
      cb("saved");
      return () => {};
    },
    onUser(cb) {
      userCbs.add(cb);
      queueMicrotask(() => cb(user));
      return () => userCbs.delete(cb);
    },
    async signIn(name) {
      name = (name || "").trim() || "Me";
      user = { email: name.toLowerCase().replace(/[^a-z0-9]+/g, ".") + "@demo", name };
      sessionStorage.setItem(nameKey, JSON.stringify(user));
      userCbs.forEach((cb) => cb(user));
    },
    driveToken: async () => "demo-drive-token",
    driveTokenWarm: () => "demo-drive-token",
    async signOut() {
      user = null;
      sessionStorage.removeItem(nameKey);
      userCbs.forEach((cb) => cb(null));
    },
    watchTrips(email, cb) {
      return listen(() => cb(Object.values(state.trips).filter((t) => t.members.includes(email))));
    },
    async createTrip(data) {
      const id = uid();
      state.trips[id] = { id, ...data };
      save();
      return id;
    },
    async updateTrip(id, patch) {
      Object.assign(state.trips[id], patch);
      save();
    },
    async deleteTrip(id, token) {
      state = load();
      fix();
      const trip = state.trips[id];
      if (!trip || trip.owner !== user?.email) throw Object.assign(new Error("Only the owner can delete this trip."), { code: "permission-denied" });
      token ||= trip.bridge?.token;
      if (token) delete state.bridges[token];
      try { if (trip.join?.code) delete state.joins[trip.join.code]; } catch {}
      delete state.trips[id];
      delete state.items[id];
      delete state.activity[id];
      delete (state.files || {})[id];
      save();
    },
    async txTrip(id, fn) {
      state = load();
      const patch = fn(structuredClone(state.trips[id]));
      if (patch) Object.assign(state.trips[id], patch);
      save();
    },
    watchTrip: (id, cb) => listen(() => cb(state.trips[id] ? structuredClone(state.trips[id]) : null)),
    watchItems: (id, cb) => listen(() => cb(Object.values(tripItems(id)).map((x) => structuredClone(x)))),
    watchActivity: (id, cb) => listen(() => cb([...(state.activity[id] || [])].sort((a, b) => b.at - a.at).slice(0, 200))),
    watchFiles: (id, cb) => listen(() => cb(Object.values((state.files ||= {})[id] || {}).map((x) => structuredClone(x)))),
    async putFile(tripId, fileId, chunks, meta) {
      const m = ((state.files ||= {})[tripId] ||= {});
      chunks.forEach((c, n) => (m[`${fileId}_${n}`] = { id: `${fileId}_${n}`, fileId, n, total: chunks.length, b64: c, ...meta }));
      try { save(); } catch (e) { chunks.forEach((_, n) => delete m[`${fileId}_${n}`]); throw e; }
    },
    async deleteFile(tripId, fileId, total) {
      const m = ((state.files ||= {})[tripId] ||= {});
      for (let n = 0; n < total; n++) delete m[`${fileId}_${n}`];
      save();
    },
    async addItem(tripId, data) {
      const id = uid();
      tripItems(tripId)[id] = { id, ...data };
      save();
      return id;
    },
    async updateItem(tripId, itemId, patch) {
      Object.assign(tripItems(tripId)[itemId], patch);
      save();
    },
    async deleteItem(tripId, itemId) {
      delete tripItems(tripId)[itemId];
      save();
    },
    async deleteItems(tripId, itemIds) {
      for (const id of itemIds) delete tripItems(tripId)[id];
      save();
    },
    async restoreItem(tripId, itemId, data) {
      tripItems(tripId)[itemId] = { id: itemId, ...structuredClone(data) };
      save();
    },
    async batchUpdateItems(tripId, updates) {
      for (const [itemId, patch] of updates) Object.assign(tripItems(tripId)[itemId], patch);
      save();
    },
    async setItemPath(tripId, itemId, path, value) {
      state = load();
      let o = tripItems(tripId)[itemId];
      for (const k of path.slice(0, -1)) o = o[k] && typeof o[k] === "object" ? o[k] : (o[k] = {});
      const last = path[path.length - 1];
      if (value === undefined) delete o[last];
      else o[last] = structuredClone(value);
      save();
    },
    async arrayAdd(tripId, itemId, field, value) {
      state = load();
      const it = tripItems(tripId)[itemId];
      const arr = (it[field] ||= []);
      if (!arr.some((x) => JSON.stringify(x) === JSON.stringify(value))) arr.push(structuredClone(value));
      save();
    },
    async arrayRemove(tripId, itemId, field, value) {
      state = load();
      const it = tripItems(tripId)[itemId];
      it[field] = (it[field] || []).filter((x) => JSON.stringify(x) !== JSON.stringify(value));
      save();
    },
    // Everyone is an AI user in the demo unless `?noai` or localStorage["tripplanner-demo-noai"] = "1".
    async aiUser() {
      let off = new URLSearchParams(location.search).has("noai");
      try { off ||= localStorage.getItem("tripplanner-demo-noai") === "1"; } catch {}
      return !off;
    },
    // Demo: everyone can create trips unless `?nocreate` or localStorage["tripplanner-demo-nocreator"] = "1".
    async isCreator() {
      let off = new URLSearchParams(location.search).has("nocreate");
      try { off ||= localStorage.getItem("tripplanner-demo-nocreator") === "1"; } catch {}
      return !off;
    },
    watchCreators: (cb) => listen(() => cb(Object.entries(state.creators || {}).map(([email, v]) => ({ email, ...v })))),
    async addCreator(email, by) { state = load(); (state.creators ||= {})[email] = { on: true, by, at: Date.now() }; save(); },
    async removeCreator(email) { state = load(); delete (state.creators ||= {})[email]; save(); },
    async ensureCreator(email) { state = load(); (state.creators ||= {})[email] ||= { on: true, by: email, at: Date.now() }; save(); },
    watchPrivate: (email, cb) => listen(() => cb(structuredClone(state.private[email] || {}))),
    async updatePrivate(email, patch) {
      state = load();
      fix();
      const merge = (to, from) => {
        for (const [k, v] of Object.entries(from)) to[k] = v && typeof v === "object" && !Array.isArray(v) && to[k] && typeof to[k] === "object" ? merge(to[k], v) : structuredClone(v);
        return to;
      };
      merge((state.private[email] ||= {}), patch);
      save();
    },
    async createJoin(code, data) {
      state = load();
      fix();
      state.joins[code] = structuredClone(data);
      save();
    },
    async deleteJoin(code) {
      state = load();
      fix();
      delete state.joins[code];
      save();
    },
    async joinTrip(code, me) {
      state = load();
      fix();
      const tripId = state.joins[code]?.tripId, t = state.trips[tripId];
      if (!t) return null;
      if (!t.members.includes(me.email)) t.members.push(me.email);
      Object.assign(t, { memberNames: { ...t.memberNames, [me.email]: me.name }, lastJoin: code, updatedBy: me.email, updatedByName: me.name, updatedAt: Date.now() });
      save();
      return tripId;
    },
    async createBridge(token, data) {
      state.bridges[token] = structuredClone(data);
      save();
    },
    async updateBridge(token, patch) {
      state = load();
      fix();
      if (!state.bridges[token]) throw new Error("No such bridge");
      Object.assign(state.bridges[token], structuredClone(patch));
      save();
    },
    async deleteBridge(token) {
      delete state.bridges[token];
      save();
    },
    watchBridge: (token, cb) => listen(() => cb(state.bridges[token] ? structuredClone(state.bridges[token]) : null)),
    async takeInbox(token) {
      state = load();
      fix();
      const b = state.bridges[token];
      const inbox = b?.inbox || [];
      if (inbox.length) {
        b.inbox = [];
        save();
      }
      return structuredClone(inbox);
    },
    async log(tripId, entry) {
      (state.activity[tripId] ||= []).push({ id: uid(), ...entry });
      save();
    },
    async applyUndo(tripId, w) {
      state = load();
      if (w.trip) Object.assign(state.trips[tripId], w.trip);
      const m = tripItems(tripId);
      for (const [id, d] of Object.entries(w.sets)) m[id] = { id, ...d };
      for (const [id, d] of Object.entries(w.updates)) if (m[id]) Object.assign(m[id], d);
      for (const id of w.deletes) delete m[id];
      const e = (state.activity[tripId] || []).find((x) => x.id === w.activityId);
      if (e) e.undone = true;
      save();
    },
  };
}
