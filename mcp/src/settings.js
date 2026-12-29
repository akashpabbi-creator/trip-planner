// C3: create a trip, trip settings (preferences), cover photo, people and the Drive folder, written the way the app's own screens write them
// (app.js newTrip / editProfile / data-pref, home.js changeCover, app.js makeJoin, drive.js saveFolder). Everything applies at once with Undo + Activity.
// Not here, on purpose: deleting a trip, removing people, leaving a trip.
import { matchTrip, DEFAULT_PROFILE, membersView } from "./view.js";
import { newId, record, stamp } from "./undo.js";
import { TRIP, writes, readOnly, str, num } from "./tools.js";
import { finish, editFields } from "./control.js";
import { coverChoices, checkImage } from "./outside.js";

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]?\d|2[0-3]):[0-5]\d$/;
const nrm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
const sortKeys = (o) => Object.fromEntries(Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => [k, o[k]]));
const appBase = (env) => String(env?.CONNECT_URL || "https://akashpabbi-creator.github.io/trip-planner/connect.html").replace(/connect\.html.*$/, "");
const isOwner = (trip, c) => trip.owner === c.email;

/* ------------------------------------------------------------ create_trip */
const createTrip = {
  name: "create_trip",
  description: "Start a new trip, the same as New trip in the app: a name, destination, start date (YYYY-MM-DD), number of days, currency and budget (in that currency). The account becomes its owner and the only member (use invite_link to bring others in); its days are empty, and nothing is planned until asked. The app adds the destination's photo, place and weather the first time the trip is opened there. Applies at once with Undo (Undo removes the trip only while it is still empty). Check list_trips first: the same name, destination and date again is not created twice.",
  inputSchema: { type: "object", properties: {
    name: { type: "string", description: "e.g. \"Rome\" or \"Kerala in monsoon\"." },
    destination: { type: "string", description: "Town, region or country, e.g. \"Rome, Italy\". It decides the photo, weather and local times." },
    startDate: { type: "string", description: "YYYY-MM-DD, or leave out when the dates are not fixed." },
    days: { type: "integer", description: "How many days (1 to 60). Default 3." },
    currency: { type: "string", description: "3-letter code of the currency they will mostly spend in (default INR). Expenses are always totalled in INR." },
    budget: { type: "number", description: "Total budget in the trip's own currency (EUR for a EUR trip); 0 or leave out for none. The app compares it in INR through the exchange rate it saves on the trip." },
  }, required: ["name"] },
  async run(a, c) {
    const name = str(a.name, 80);
    if (!name) throw new Error("The trip needs a name.");
    const destination = str(a.destination, 120);
    const startDate = a.startDate ? String(a.startDate).trim() : "";
    if (startDate && !YMD.test(startDate)) throw new Error("startDate must be YYYY-MM-DD.");
    if (startDate && Number.isNaN(Date.parse(startDate + "T00:00:00Z"))) throw new Error("That start date doesn't exist.");
    const n = a.days === undefined || a.days === null || a.days === "" ? 3 : Number(a.days);
    if (!Number.isInteger(n) || n < 1 || n > 60) throw new Error("days must be a whole number from 1 to 60.");
    const currency = (str(a.currency, 3) || "INR").toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error("currency must be a 3-letter code such as EUR.");
    const trips = await c.fs.tripsFor(c.email);
    const dup = trips.find((t) => nrm(t.name) === nrm(name) && nrm(t.destination) === nrm(destination) && (t.startDate || "") === startDate);
    if (dup) return { created: false, why: "A trip with the same name, destination and start date already exists.", trip: { id: dup.id, name: dup.name } };
    const id = newId();
    const now = Date.now();
    const data = {
      name, destination, startDate, budget: num(a.budget), currency,
      days: Array.from({ length: n }, () => ({ id: newId().slice(0, 7), title: "", base: "", notes: "" })),
      extras: [], owner: c.email, members: [c.email], memberNames: { [c.email]: c.name || c.email.split("@")[0] },
      profile: trips.find((t) => t.profile)?.profile || { ...DEFAULT_PROFILE },
      createdAt: now, ...stamp(c),
    };
    try { await c.fs.create("trips", id, data); }
    catch (e) {
      if (e.status === 403) throw new Error("This account isn't allowed to start trips. Only people on the approved creators list (or Claude/Gemini accounts) can; ask the app's owner to add it, or have the trip invite you instead.");
      throw e;
    }
    const entry = await record(c, id, `created the trip “${name}”`, [{ op: "deleteTrip", id }]);
    return { created: true, trip: { id, name, destination: destination || undefined, startDate: startDate || undefined, days: n, currency, budget: data.budget || undefined },
      note: "The days are empty. The app adds the photo, place and weather the first time the trip is opened there; until then get_trip shows no weather and suggest_covers searches Wikimedia itself.", undoWith: { tool: "undo_change", trip: id, entry } };
  },
};

/* ------------------------------------------------------------ set_preferences */
const PREF_ENUMS = { pace: ["relaxed", "balanced", "packed"], travel: ["mixed", "transit", "car"] };
const PROFILE_PACE = ["auto", "dense", "slow"];
const PROFILE_TEXT = { home: 60, diet: 300, food: 400, stays: 400, interests: 400, earlyStarts: 300, flights: 300 };
const setPreferences = {
  name: "set_preferences",
  description: "Change the trip's Settings, exactly as the Settings and \"Our preferences\" screens do. Only what you pass changes. `settings`: pace (relaxed ≈7 h a day, balanced ≈9 h, packed ≈11 h), travel (mixed, transit, car), dayStart and dayEnd (HH:MM). `profile`: the couple's food and style notes (diet, food, stays, interests, home city, earlyStarts, flights), pace (auto, dense, slow), rest (a rest block every day), splurges (one each in food, stay and experience), linksToDays (shared links go straight onto days; keep false), travellers. These steer the day checks and plans. Applies at once with Undo. get_trip shows both.",
  inputSchema: { type: "object", properties: { trip: TRIP,
    settings: { type: "object", properties: { pace: { type: "string", enum: PREF_ENUMS.pace }, travel: { type: "string", enum: PREF_ENUMS.travel }, dayStart: { type: "string", description: "HH:MM the days start by default." }, dayEnd: { type: "string", description: "HH:MM the days finish by." } } },
    profile: { type: "object", properties: { pace: { type: "string", enum: PROFILE_PACE }, home: { type: "string" }, diet: { type: "string" }, food: { type: "string" }, stays: { type: "string" }, interests: { type: "string" }, earlyStarts: { type: "string" }, flights: { type: "string" }, rest: { type: "boolean" }, splurges: { type: "boolean" }, linksToDays: { type: "boolean" }, travellers: { type: "integer" } } },
  } },
  async run(a, c) {
    const trip = matchTrip(await c.fs.tripsFor(c.email), a.trip);
    const s = a.settings || {}, p = a.profile || {};
    const prefChanges = {}, profChanges = {};
    for (const k of ["pace", "travel"]) if (s[k] !== undefined) { if (!PREF_ENUMS[k].includes(s[k])) throw new Error(`settings.${k} must be one of: ${PREF_ENUMS[k].join(", ")}.`); prefChanges[k] = s[k]; }
    for (const k of ["dayStart", "dayEnd"]) if (s[k] !== undefined) {
      if (s[k] === "") prefChanges[k] = ""; else { if (!HHMM.test(String(s[k]))) throw new Error(`settings.${k} must be HH:MM.`); prefChanges[k] = String(s[k]).padStart(5, "0"); }
    }
    if (p.pace !== undefined) { if (!PROFILE_PACE.includes(p.pace)) throw new Error(`profile.pace must be one of: ${PROFILE_PACE.join(", ")}.`); profChanges.pace = p.pace; }
    for (const [k, max] of Object.entries(PROFILE_TEXT)) if (p[k] !== undefined) profChanges[k] = str(p[k], max);
    for (const k of ["rest", "splurges", "linksToDays"]) if (p[k] !== undefined) profChanges[k] = !!p[k];
    if (p.travellers !== undefined) { const t = Number(p.travellers); if (!Number.isInteger(t) || t < 1 || t > 20) throw new Error("profile.travellers must be a whole number from 1 to 20."); profChanges.travellers = t; }
    if (!Object.keys(prefChanges).length && !Object.keys(profChanges).length) throw new Error("Pass settings and/or profile with at least one field to change.");
    const res = await editFields(c, trip, (cur) => {
      const before = {}, after = {}, patch = {};
      if (Object.keys(prefChanges).length) {
        const next = sortKeys({ ...(cur.prefs || {}), ...prefChanges });
        if (JSON.stringify(sortKeys(cur.prefs || {})) !== JSON.stringify(next)) { before.prefs = cur.prefs ? sortKeys(cur.prefs) : null; after.prefs = next; patch.prefs = next; }
      }
      if (Object.keys(profChanges).length) {
        const next = sortKeys({ ...DEFAULT_PROFILE, ...(cur.profile || {}), ...profChanges });
        delete next.autoPlace; // the old on-by-default switch, dropped by the app too
        if (JSON.stringify(sortKeys({ ...DEFAULT_PROFILE, ...(cur.profile || {}) })) !== JSON.stringify(next)) { before.profile = cur.profile ? sortKeys(cur.profile) : null; after.profile = next; patch.profile = next; }
      }
      return Object.keys(patch).length ? { patch: { ...patch, ...stamp(c) }, before, after } : null;
    });
    if (!res) return { trip: trip.name, changed: false, why: "Those settings are already as asked." };
    const bits = [...Object.keys(prefChanges).map((k) => `settings.${k}`), ...Object.keys(profChanges).map((k) => `profile.${k}`)];
    return finish(c.fs.batch(), c, trip, `changed the trip preferences (${bits.join(", ")})`, [{ op: "restoreFields", before: res.before, after: res.after }], { changed: { ...(res.after.prefs ? { settings: res.after.prefs } : {}), ...(res.after.profile ? { profile: res.after.profile } : {}) } });
  },
};

/* ------------------------------------------------------------ covers */
const suggestCovers = {
  name: "suggest_covers",
  description: "Cover photo choices for a trip: the app's own picks for the destination first (the same Wikimedia/Openverse sources and filters: never flags, maps or logos; landscape, large), then fresh ones. Each has a url, caption, credit and licence where the source gives them (name the source when you show them). Pick one, or find your own photo elsewhere, and call set_cover. Prefer freely licensed photos (Wikimedia Commons, CC).",
  annotations: readOnly,
  inputSchema: { type: "object", properties: { trip: TRIP } },
  async run(a, c) {
    const trip = matchTrip(await c.fs.tripsFor(c.email), a.trip);
    const { choices } = await coverChoices(c.env, trip);
    const cur = trip.coverUrl || trip.coverPick || "";
    return { trip: trip.name, current: cur || "the app's default pick", choices: choices.map((x, i) => ({ n: i + 1, ...x, current: x.url === cur ? true : undefined })), next: "Call set_cover with a url from here, or any direct https link to a photo." };
  },
};
const setCover = {
  name: "set_cover",
  description: "Set the trip's cover photo (shown on its card and trip page). Give a url from suggest_covers or any direct https link to a photo you found; it is checked to answer as an image (JPEG, PNG or WebP) before it is used. Pass clear true to go back to the app's own pick. Say where the photo came from. Applies at once with Undo.",
  inputSchema: { type: "object", properties: { trip: TRIP, url: { type: "string", description: "Direct https link to the image file." }, credit: { type: "string", description: "Photographer / source / licence, e.g. \"Diego Delso, CC BY-SA 4.0, Wikimedia Commons\"." }, clear: { type: "boolean" } } },
  async run(a, c) {
    const trip = matchTrip(await c.fs.tripsFor(c.email), a.trip);
    let want, text, warn;
    if (a.clear) { want = { coverUrl: "", coverPick: "", coverIdx: null }; text = "removed the cover photo link"; }
    else {
      const url = str(a.url, 2000);
      if (!url) throw new Error("Give the image url (or clear true).");
      if (!/^https:\/\//i.test(url) && String(c.env?.ALLOW_INSECURE_URLS) !== "1") throw new Error("Use an https:// image link.");
      const own = (trip.place?.covers || []).indexOf(url);
      if (own >= 0) want = { coverPick: url, coverIdx: own, coverUrl: "" }; // one of the app's own picks: written the way the app writes its picker
      else { await checkImage(c.env, url); want = { coverUrl: url }; }
      text = "changed the cover photo" + (a.credit ? ` (${str(a.credit, 100)})` : "");
      if (!a.credit) warn = ["No credit was given. If the photo isn't freely licensed, tell Akash where it came from."];
    }
    const res = await editFields(c, trip, (cur) => {
      const before = {}, after = {};
      for (const [k, v] of Object.entries(want)) if (JSON.stringify(cur[k] ?? null) !== JSON.stringify(v ?? null)) { before[k] = cur[k] ?? null; after[k] = v; }
      return Object.keys(after).length ? { patch: { ...after, ...stamp(c) }, before, after } : null;
    });
    if (!res) return { trip: trip.name, changed: false, why: "That is already the cover." };
    const out = await finish(c.fs.batch(), c, trip, text, [{ op: "restoreFields", before: res.before, after: res.after }], { changed: true, cover: a.clear ? "the app's own pick" : str(a.url, 300) });
    return warn ? { ...out, warnings: warn } : out;
  },
};

/* ------------------------------------------------------------ people and Drive */
const listMembers = {
  name: "list_members",
  description: "Who is on the trip: names, emails, who owns it, and which one is the signed-in account. Whether an invite link exists is shown too (the link itself only to the owner, via invite_link).",
  annotations: readOnly,
  inputSchema: { type: "object", properties: { trip: TRIP } },
  async run(a, c) {
    const trip = matchTrip(await c.fs.tripsFor(c.email), a.trip);
    return { trip: trip.name, members: membersView(trip).map((m) => (m.email === c.email ? { ...m, you: true } : m)), youAreOwner: isOwner(trip, c), inviteLinkExists: !!trip.join?.code };
  },
};
const randCode = () => {
  const a = crypto.getRandomValues(new Uint8Array(24));
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  return [...a].map((n) => abc[n % 62]).join("");
};
const inviteLink = {
  name: "invite_link",
  description: "The trip's invite link, the same one the app's Invite sheet shows: anyone with it who signs in joins the trip. Owner only. Returns the existing link, or makes one (with Undo) if there is none. Share it only with the person the user names.",
  inputSchema: { type: "object", properties: { trip: TRIP } },
  async run(a, c) {
    const trip = matchTrip(await c.fs.tripsFor(c.email), a.trip);
    if (!isOwner(trip, c)) return { trip: trip.name, link: null, why: `Only the owner (${trip.memberNames?.[trip.owner] || trip.owner}) can see or make this trip's invite link.` };
    const base = appBase(c.env);
    if (trip.join?.code) return { trip: trip.name, link: `${base}#join=${trip.join.code}`, existing: true };
    const code = randCode(), at = Date.now();
    // Set the link on the trip first, and only if nobody made one meanwhile; the joins/{code} document follows. A link that never
    // gets its document just doesn't work yet, whereas a document with no trip pointing at it would be an orphan.
    let raced = null;
    await editFields(c, trip, (cur) => {
      if (cur.join?.code) { raced = cur.join.code; return null; }
      return { patch: { join: sortKeys({ code, at }), ...stamp(c) } };
    });
    if (raced) return { trip: trip.name, link: `${base}#join=${raced}`, existing: true };
    try { await c.fs.create("joins", code, { tripId: trip.id, by: c.email, at }); }
    catch (e) { await editFields(c, trip, (cur) => (cur.join?.code === code ? { patch: { join: null, ...stamp(c) } } : null)).catch(() => {}); throw e; }
    const ops = [{ op: "restoreFields", before: { join: null }, after: { join: sortKeys({ code, at }) } }, { op: "deleteJoin", code }];
    const out = await finish(c.fs.batch(), c, trip, "made an invite link", ops, { link: `${base}#join=${code}`, existing: false });
    return out;
  },
};
const FOLDER_ID = /^[A-Za-z0-9_-]{10,}$/;
const setDriveFolder = {
  name: "set_drive_folder",
  description: "Link the trip to a Google Drive folder (where the final plan and documents are saved), the same as the trip's Drive folder setting. Give the folder's URL (…/drive/folders/ID) or its id, and optionally its name. The connector can't open Drive, so it can't check the folder exists: say so. Pass clear true to unlink. Applies at once with Undo. get_trip shows driveFolder.",
  inputSchema: { type: "object", properties: { trip: TRIP, folder: { type: "string", description: "Drive folder URL or id." }, name: { type: "string", description: "Folder name to show, e.g. \"Travel - Sanj_Akash/Rome - Apr 2027\"." }, clear: { type: "boolean" } } },
  async run(a, c) {
    const trip = matchTrip(await c.fs.tripsFor(c.email), a.trip);
    let next = null, text;
    if (a.clear) text = "removed the trip’s Google Drive folder";
    else {
      const raw = str(a.folder, 500);
      if (!raw) throw new Error("Give the folder's URL or id (or clear true).");
      const id = (/\/folders\/([A-Za-z0-9_-]+)/.exec(raw) || /[?&]id=([A-Za-z0-9_-]+)/.exec(raw) || [])[1] || (FOLDER_ID.test(raw) ? raw : "");
      if (!id) throw new Error("That doesn't look like a Drive folder link. Open the folder in Drive and copy its address (…/drive/folders/…).");
      const name = str(a.name, 120) || (trip.driveFolder?.id === id ? trip.driveFolder.name : "") || "Drive folder";
      next = sortKeys({ id, name, url: `https://drive.google.com/drive/folders/${id}`, by: c.email });
      text = `${trip.driveFolder?.id ? "changed" : "set"} the trip’s Google Drive folder to “${name}”`;
    }
    const res = await editFields(c, trip, (cur) => {
      if (JSON.stringify(cur.driveFolder ?? null) === JSON.stringify(next)) return null;
      return { patch: { driveFolder: next, ...stamp(c) }, before: { driveFolder: cur.driveFolder ?? null }, after: { driveFolder: next } };
    });
    if (!res) return { trip: trip.name, changed: false, why: "That folder is already linked." };
    return finish(c.fs.batch(), c, trip, text, [{ op: "restoreFields", before: res.before, after: res.after }], { driveFolder: next ? { id: next.id, name: next.name, url: next.url } : null, ...(next ? { note: "Not checked: the connector can't open Drive. If the link is wrong the app's Drive buttons will say so." } : {}) });
  },
};

export const SETTINGS = [createTrip, setPreferences, suggestCovers, setCover, listMembers, inviteLink, setDriveFolder].map((t) => ({ annotations: writes, ...t }));
