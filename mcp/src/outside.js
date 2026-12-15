// C3: the few things the connector reads from outside Firestore, with the same free sources and filters the app uses:
// weather right now (discover.js fetchCurrent), cover photos (discover.js goodCover / commonsSearch / fetchOpenverse), and a check that a cover URL really is an image.
// Every base URL can be overridden by an env var so the tests can run against a local mock.
import { skyText } from "./view.js";

const WMO = (c) => (c == null ? "" : c === 0 ? "sun" : c <= 2 ? "sun-cloud" : c === 3 ? "cloud" : c <= 48 ? "fog" : c <= 67 ? "rain" : c <= 77 ? "snow" : c <= 82 ? "rain" : "storm");
const getJson = async (url, ms = 4500) => {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { signal: ac.signal, headers: { "User-Agent": "trips-mcp/1 (personal trip planner)" } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
};

/* ------------------------------------------------------------ weather right now */
// Where the destination is: the app stores it in trip.place after the trip has been opened once; otherwise ask Open-Meteo's free geocoder.
async function whereIs(env, trip) {
  const p = trip.place;
  if (Number.isFinite(p?.lat) && Number.isFinite(p?.lng)) return { lat: p.lat, lng: p.lng };
  const name = String(trip.destination || "").split(",")[0].trim();
  if (!name) return null;
  const j = await getJson(`${env?.GEOCODE_URL || "https://geocoding-api.open-meteo.com/v1/search"}?count=1&name=${encodeURIComponent(name)}`);
  const g = j.results?.[0];
  return g && Number.isFinite(g.latitude) ? { lat: g.latitude, lng: g.longitude } : null;
}
// Same Open-Meteo call as fetchCurrent. Not stored. Never throws: a missing answer just leaves the field out.
export async function currentWeather(env, trip) {
  try {
    const at = await whereIs(env, trip);
    if (!at) return undefined;
    const j = await getJson(`${env?.OPEN_METEO_URL || "https://api.open-meteo.com/v1/forecast"}?latitude=${at.lat}&longitude=${at.lng}&current=temperature_2m,weather_code&timezone=auto`);
    const c = j.current || {};
    if (!Number.isFinite(c.temperature_2m)) return undefined;
    return { tempC: Math.round(c.temperature_2m), sky: skyText(WMO(c.weather_code)) || undefined, at: new Date().toISOString(), place: trip.destination || undefined };
  } catch { return undefined; }
}

/* ------------------------------------------------------------ covers */
// Never a flag, map, logo or diagram (discover.js BAD_COVER / goodCover).
const BAD_COVER = /Flag_of|Coat_of_arms|_location_|Locator|Map_of|Emblem|\.svg|(^|[_\s\-(.,/])(maps?|taluks?|taluka|census|hobli|panchayat|districts?|diagrams?|logos?|seals?|charts?|graphs?|plans?|flags?|emblems?|locators?)([_\s\-).,]|$)/i;
const decoded = (u) => { try { return decodeURIComponent(String(u)); } catch { return String(u); } };
export const goodCover = (u, w, h) => {
  if (/^illus:[a-z]+$/.test(String(u || ""))) return true;
  if (!u || BAD_COVER.test(decoded(u).replace(/ /g, "_"))) return false;
  if (w > 0 && h > 0 && h > w * 1.05) return false;
  if (w > 0 && w < 900) return false;
  return true;
};
const landscape = (w, h) => w > 0 && h > 0 && w >= 1.2 * h;
const stripHtml = (s) => String(s || "").replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

// Photos from Wikimedia Commons with their licence (1600px thumbnails, landscape, 1200px or wider).
async function commons(env, q) {
  const j = await getJson(`${env?.COMMONS_URL || "https://commons.wikimedia.org/w/api.php"}?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=30&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1600&gsrsearch=${encodeURIComponent(q + " filetype:bitmap")}`);
  return Object.values(j.query?.pages || {})
    .map((p) => ({ p, i: p.imageinfo?.[0] }))
    .filter(({ p, i }) => i?.thumburl && i.mime === "image/jpeg" && landscape(i.width, i.height) && i.width >= 1200 && goodCover(p.title || i.url, i.width, i.height) && goodCover(i.url) && goodCover(i.thumburl))
    .sort((a, b) => (a.p.index || 0) - (b.p.index || 0))
    .map(({ p, i }) => ({
      url: i.thumburl, source: "Wikimedia Commons", page: i.descriptionurl || undefined,
      caption: decoded(String(p.title || "")).replace(/^File:/i, "").replace(/\.\w+$/, "").replace(/_/g, " ").trim(),
      credit: stripHtml(i.extmetadata?.Artist?.value).slice(0, 80) || undefined, licence: stripHtml(i.extmetadata?.LicenseShortName?.value) || undefined,
    }));
}
// Openverse: CC-licensed photos with creator and licence.
async function openverse(env, q) {
  const j = await getJson(`${env?.OPENVERSE_URL || "https://api.openverse.org/v1/images/"}?aspect_ratio=wide&size=large&mature=false&page_size=20&q=${encodeURIComponent(q)}`);
  return (j.results || [])
    .map((x) => { const ok = (u) => /^https:/i.test(u || "") || (String(env?.ALLOW_INSECURE_URLS) === "1" && /^http:/i.test(u || "")); return { x, url: ok(x.url) ? x.url : ok(x.thumbnail) ? x.thumbnail : "" }; })
    .filter(({ x, url }) => url && !(x.width > 0 && x.height > 0 && (x.height > x.width * 1.05 || x.width < 1000)) && goodCover(url, x.width, x.height) && goodCover(x.title || "x"))
    .map(({ x, url }) => ({ url, source: "Openverse", page: x.foreign_landing_url || undefined, caption: String(x.title || "").replace(/\s+/g, " ").trim().slice(0, 80), credit: x.creator || undefined,
      licence: x.license ? `CC ${String(x.license).toUpperCase()}${x.license_version ? " " + x.license_version : ""}` : undefined }));
}

// The app's own choices for this trip (trip.place.covers, filled when the trip was opened in the app), then fresh ones from the same free sources.
export async function coverChoices(env, trip) {
  const p = trip.place || {};
  const seen = new Set();
  const out = [];
  const add = (c) => { if (c.url && (/^https:\/\//i.test(c.url) || String(env?.ALLOW_INSECURE_URLS) === "1") && goodCover(c.url) && !seen.has(c.url)) { seen.add(c.url); out.push(c); } };
  (p.covers || []).forEach((u, i) => add({ url: u, source: "the app's own pick", caption: p.coverCaptions?.[i] || undefined, credit: p.coverCredits?.[i] || undefined }));
  const own = out.length;
  const q = String(trip.destination || trip.name || "").split(",")[0].trim();
  if (q && out.length < 6) {
    const [cm, ov] = await Promise.all([commons(env, q).catch(() => []), openverse(env, q).catch(() => [])]);
    [...cm.slice(0, 5), ...ov.slice(0, 5)].forEach(add);
  }
  return { choices: out.slice(0, 12), own };
}

// A cover must answer as an image. HEAD first; some hosts refuse HEAD, so fall back to a one-byte ranged GET.
export async function checkImage(env, url) {
  const u = new URL(url);
  const local = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[)/.test(u.hostname) || u.hostname.endsWith(".local") || u.hostname.endsWith(".internal");
  if (!(String(env?.ALLOW_INSECURE_URLS) === "1") && (u.protocol !== "https:" || local)) throw new Error("Use a public https:// image link.");
  const tryIt = async (method, headers) => {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 7000);
    try {
      const r = await fetch(url, { method, headers, signal: ac.signal, redirect: "follow" });
      try { await r.body?.cancel(); } catch {}
      return r;
    } finally { clearTimeout(t); }
  };
  let r;
  try { r = await tryIt("HEAD"); } catch { r = null; }
  if (!r || !r.ok || !/^image\//i.test(r.headers.get("content-type") || "")) {
    try { r = await tryIt("GET", { Range: "bytes=0-0" }); } catch { throw new Error("That link didn't answer, so it wasn't used."); }
  }
  const type = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!(r.ok || r.status === 206) || !/^image\//.test(type)) throw new Error(`That link isn't an image (it answered ${r.status} ${type || "with no type"}), so it wasn't used. Give a direct link to a photo.`);
  if (type === "image/svg+xml") throw new Error("SVG drawings aren't used as covers. Give a photo (JPEG, PNG or WebP).");
  return type;
}
