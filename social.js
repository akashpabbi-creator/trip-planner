// One heart per stop (the Ideas filter and the planners read votes). Votes: item.votes = { [email]: "love" | "like" | "no" }; the older "like" / "no" votes and item.comments stay in the data.

import { itemMatches } from "./search.js";
let C = null; // ctx, set by init

const view = { cat: "all", sort: "love", q: "" }; // Ideas tab filter and sort

/* ----------------------------------------------------------- pure helpers (also used by app.js, ai.js) */
const norm = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
// Same place when the names match, or one contains the other ("Colosseum" vs "The Colosseum, Rome").
export function sameName(a, b) {
  a = norm(a); b = norm(b);
  if (!a || !b) return false;
  return a === b || (Math.min(a.length, b.length) >= 5 && (a.includes(b) || b.includes(a)));
}
const votesOf = (it) => it?.votes || {};
export const isVetoed = (it) => Object.values(votesOf(it)).includes("no");
export const loveCount = (it) => Object.values(votesOf(it)).filter((v) => v === "love").length;
// Everyone on the trip picked ❤️ (needs two or more people to mean anything).
export const bothLove = (it, members) => (members || []).length >= 2 && members.every((m) => votesOf(it)[m] === "love");
export const lovedNames = (items, members) => byLove(items.filter((i) => !isVetoed(i) && loveCount(i) > 0), members).map((i) => i.title).filter(Boolean);
export const vetoedNames = (items) => items.filter(isVetoed).map((i) => i.title).filter(Boolean);
// Most loved first (both love, then one love), keeping the given order otherwise.
export function byLove(list, members) {
  const rank = (i) => (bothLove(i, members) ? 0 : loveCount(i) ? 1 : 2);
  return list.map((x, k) => [x, k]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((x) => x[0]);
}
// Takes vetoed places out of a drafted plan ({ days: [{ items }], stays }); returns the cleaned draft and the names dropped.
export function dropVetoed(draft, items) {
  const veto = vetoedNames(items);
  const dropped = [];
  const keep = (x) => {
    if (x?.name && veto.some((v) => sameName(v, x.name))) { dropped.push(String(x.name)); return false; }
    return true;
  };
  if (!veto.length) return { draft, dropped };
  return {
    draft: { ...draft, days: (draft.days || []).map((d) => ({ ...d, items: (d.items || []).filter(keep) })), ...(draft.stays ? { stays: draft.stays.filter(keep) } : {}) },
    dropped,
  };
}

/* ------------------------------------------------------------------ card row */
// One heart per stop. It writes votes[me] = "love"; older "like" / "no" votes and comments stay in the data, readable, but have no buttons.
const initial = (email) => C.firstName(C.nameOf(email)).slice(0, 1).toUpperCase();
function cardRow(it) {
  if (!C.S.trip || !C.S.me) return "";
  const members = C.S.trip.members;
  const votes = votesOf(it);
  const on = votes[C.S.me.email] === "love";
  const who = members.filter((m) => votes[m] === "love");
  const names = who.map((m) => C.who(m)).join(", ");
  return `<div class="rx-row"><button type="button" class="rx ${on ? "on" : ""} ${who.length ? "has" : ""}" data-action="vote" data-id="${it.id}" data-v="love" title="${C.esc("Love it" + (names ? ": " + names : ""))}" aria-label="Love it" aria-pressed="${on}"><svg class=i aria-hidden=true><use href=icons.svg#heart /></svg>${who.length ? `<span class="rx-who">${who.map((m) => C.esc(initial(m))).join("")}</span>` : ""}</button>
    ${bothLove(it, members) ? `<span class="tag rx-both">Both love it</span>` : ""}
  </div>`;
}

/* ---------------------------------------------------------------- actions */
async function vote(id, v) {
  const { S } = C;
  const it = S.items.find((x) => x.id === id);
  if (!it) return;
  const next = votesOf(it)[S.me.email] === v ? undefined : v;
  await S.store.setItemPath(S.tripId, id, ["votes", S.me.email], next);
}

/* -------------------------------------------------------------- Ideas tab */
// A search box and sort, then pinned filter chips (All, Both love, each category present) with counts. Shown from the first idea.
// The counts follow the search box, so "pizza" + Food reads as the Food count for "pizza".
let lastTrip = null;
const catLabel = (cats, i) => cats[i.category || "other"]?.label || "";
const queried = (list, cats) => list.filter((i) => itemMatches(i, view.q, catLabel(cats, i)));
export function ideasBar(list, members, cats) {
  if (lastTrip !== C.S.tripId) { lastTrip = C.S.tripId; view.q = ""; view.cat = "all"; }
  const present = Object.keys(cats).filter((k) => list.some((i) => (i.category || "other") === k));
  const both = list.filter((i) => bothLove(i, members)).length;
  if (view.cat !== "all" && !(view.cat === "love" ? both : present.includes(view.cat))) view.cat = "all"; // that filter has nothing left
  if (!list.length) return "";
  const hit = queried(list, cats);
  const n = (k) => hit.filter((i) => (k === "love" ? bothLove(i, members) : (i.category || "other") === k)).length;
  const chip = (k, label, count) => `<button type="button" class="chip ${view.cat === k ? "on" : ""} ${count ? "" : "zero"}" data-action="ideaFilter" data-id="${k}">${label} <span class="chip-n">${count}</span></button>`;
  return `<div class="idea-bar">
    <div class="idea-find"><input type="search" id="ideaQ" data-ideaq value="${C.esc(view.q)}" placeholder="Search ideas" autocomplete="off" enterkeyhint="search" aria-label="Search ideas">
      <select class="idea-sort" data-sort aria-label="Sort ideas"><option value="love" ${view.sort === "love" ? "selected" : ""}>Both love first</option><option value="new" ${view.sort === "new" ? "selected" : ""}>Newest first</option></select></div>
    <div class="chips idea-chips">${chip("all", "All", hit.length)}${both ? chip("love", "<svg class=i aria-hidden=true><use href=icons.svg#heart /></svg> Both love", n("love")) : ""}${present.map((k) => chip(k, `${cats[k].icon} ${C.esc(cats[k].label)}`, n(k))).join("")}</div>
  </div>`;
}
// Both-loved first, vetoed last, then newest. "Newest" keeps pure date order.
export function arrangeIdeas(list, members, cats = {}) {
  const cat = view.cat;
  const shown = queried(list, cats).filter((i) => cat === "all" || (cat === "love" ? bothLove(i, members) : (i.category || "other") === cat));
  const newest = (a, b) => (b.addedAt || 0) - (a.addedAt || 0);
  if (view.sort === "new") return shown.sort(newest);
  const rank = (i) => (bothLove(i, members) ? 0 : isVetoed(i) ? 2 : 1);
  return shown.sort((a, b) => rank(a) - rank(b) || newest(a, b));
}

/* --------------------------------------------------------------------- init */
const CSS = `
.rx-row { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; margin-top: 6px; }
.rx { border: 1px solid transparent; background: transparent; color: var(--muted); border-radius: 99px; padding: 1px 8px; font-size: 13px; line-height: 1.6; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; filter: grayscale(1); opacity: 0.7; min-height: 32px; }
@media (max-width: 700px) { .rx { min-height: 36px; min-width: 36px; justify-content: center; } }
.rx:hover { opacity: 1; background: var(--accent-soft); }
.rx.has { opacity: 1; }
.rx.on { background: var(--accent-soft); border-color: var(--line); color: var(--ink); filter: none; opacity: 1; }
.rx-who { font-size: 11px; font-weight: 600; letter-spacing: 0.02em; }
.rx-both { background: var(--accent-soft); color: var(--accent); margin-left: 4px; }
.idea-bar { position: sticky; top: var(--tb, 52px); z-index: 12; background: var(--bg); margin: 0 -4px 10px; padding: 6px 4px 8px; border-bottom: 1px solid var(--line); }
.idea-find { display: flex; gap: 8px; align-items: center; }
.idea-find input { flex: 1; min-width: 0; font-size: 16px; padding: 8px 14px; border-radius: 99px; }
.idea-chips { align-items: center; margin: 8px 0 0; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; }
.idea-chips::-webkit-scrollbar { display: none; }
.idea-chips .chip { flex: none; white-space: nowrap; background: var(--panel); border: 1px solid var(--line); color: var(--ink); font-size: 13px; padding: 4px 10px; cursor: pointer; }
.idea-chips .chip.on { background: var(--ink); color: var(--bg); border-color: var(--ink); }
.idea-chips .chip.zero:not(.on) { opacity: 0.5; }
.chip-n { font-weight: 700; margin-left: 2px; opacity: 0.8; }
.idea-sort { width: auto; font-size: 13px; padding: 6px 8px; border-radius: 99px; border: 1px solid var(--line); background: var(--panel); color: var(--muted); }
`;

export function init(ctx) {
  C = ctx;
  document.head.append(Object.assign(document.createElement("style"), { id: "css-social", textContent: CSS }));
  ctx.slot("card", (it) => cardRow(it));
  ctx.action("vote", (btn, id) => vote(id, btn.dataset.v));
  ctx.action("ideaFilter", (btn, id) => { view.cat = id; ctx.render(); });
  ctx.resetIdeaView = () => { view.cat = "all"; view.q = ""; };
  document.addEventListener("input", (e) => {
    if (e.target.matches?.("input[data-ideaq]")) { view.q = e.target.value; ctx.render(); }
  });
  document.addEventListener("change", (e) => {
    if (e.target.matches?.("select[data-sort]")) { view.sort = e.target.value; ctx.render(); }
  });
}
