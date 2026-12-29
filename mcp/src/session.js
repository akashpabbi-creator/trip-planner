// Turns the Firebase refresh token stored with the OAuth grant into short-lived ID tokens, and re-checks aiUsers.
import { firestoreClient, fetchJson } from "./firestore.js";

const cache = new Map(); // refresh token -> { idToken, exp, email, aiAt }
const flights = new Map(); // refresh token -> the sign-in already under way (concurrent calls share it)
const rotated = new Map(); // refresh token Google replaced -> its successor, so later calls in this isolate use the new one
const AI_RECHECK_MS = 5 * 60 * 1000;

export class SignInExpired extends Error {}
export class NotAiUser extends Error {}

const b64 = (s) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))));
export const claims = (jwt) => b64(jwt.split(".")[1]);

export async function exchange(env, refreshToken, ms) {
  const url = (env.SECURETOKEN_URL || "https://securetoken.googleapis.com/v1/token") + "?key=" + encodeURIComponent(env.FIREBASE_API_KEY);
  const { ok, status, j } = await fetchJson(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }),
  }, ms);
  // Only a refusal (4xx) means the sign-in is gone. Google being down or busy is not a reason to remove the connector.
  if (status >= 500 || status === 429) throw new Error("Google sign-in is not answering right now (" + status + "). Try again in a minute.");
  if (!ok || !j.id_token) throw new SignInExpired(j?.error?.message || "refresh failed");
  const c = claims(j.id_token);
  if (!c.email || c.email_verified !== true) throw new SignInExpired("email not verified");
  return { idToken: j.id_token, exp: c.exp * 1000, email: String(c.email).toLowerCase(), name: c.name || "", refreshToken: j.refresh_token || refreshToken };
}

// Google may hand back a new refresh token. Remember it for this isolate; index.js saves it into the grant (tokenExchangeCallback).
export const latestToken = (t) => { for (let i = 0; i < 5 && rotated.has(t); i++) t = rotated.get(t); return t; };

async function fresh(env, refreshToken) {
  const key = latestToken(refreshToken);
  let p = flights.get(key);
  if (!p) {
    p = exchange(env, key).then((s) => {
      if (s.refreshToken !== key) { rotated.set(key, s.refreshToken); }
      return { ...s, aiAt: 0 };
    }).finally(() => flights.delete(key));
    flights.set(key, p);
  }
  return p;
}

// Returns { fs, email, name }: a Firestore client acting as the user. Throws NotAiUser or SignInExpired.
export async function session(env, refreshToken, client = "") {
  const key = latestToken(refreshToken);
  let s = cache.get(key);
  if (!s?.idToken || s.exp - Date.now() < 120000) {
    s = await fresh(env, key);
    cache.set(latestToken(key), s);
    if (cache.size > 50) cache.delete(cache.keys().next().value);
  }
  // Google revoked the ID token early (401): drop it and sign in again once.
  const renew = async () => { cache.delete(latestToken(key)); const n = await fresh(env, key); cache.set(latestToken(key), n); s.idToken = n.idToken; return n.idToken; };
  const fs = firestoreClient(env, s.idToken, renew);
  if (Date.now() - (s.aiAt || 0) > AI_RECHECK_MS) {
    if (!(await fs.exists(`aiUsers/${s.email}`))) { cache.delete(latestToken(key)); throw new NotAiUser(s.email); }
    s.aiAt = Date.now();
  }
  return { fs, email: s.email, name: s.name, client: client || "AI connector", env };
}
