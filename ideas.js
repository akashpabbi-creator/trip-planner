// Ideas screen and the add sheet (redesign job 6). The sheet opens from the Add field at the top of Ideas and from the Plan day's add action.
// Ideas: a quiet card per idea (photo, name, where it came from, tips and veg badges, one "Add to day" button; tapping the card opens
// its sheet), a "Book ahead" list with real dates, "New" marks for what the other person added since you last looked, and Top picks
// (moved here from Discover). The add sheet puts the link field first, reads the clipboard when it opens, then offers the other ways to add.
// html(h) gets { S, esc, ic, who, CATEGORIES, vegTag, safeUrl, sourceOf, suggestedFrom, dayDate, fmtDay, list, shown, bar, stats, topPicks, dest }.

const CSS = `
.ideas { display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr); }
.ideas-head h2 { margin: 0; font-family: var(--t-font-head, inherit); font-size: 24px; line-height: 1.15; }
.ideas-head p { margin: 2px 0 0; }
.ideas .stats { margin: 0; }
.ideas .idea-find input { border-radius: 99px; min-height: 44px; }
.ideas .idea-sort { min-height: 44px; }
.idea-tools { display: flex; align-items: center; gap: 8px; }
.idea-tools .idea-sort { flex: 1; min-width: 0; }
.idea-tool { flex: none; min-height: 44px; min-width: 44px; padding: 0 12px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; border: 1px solid var(--line); border-radius: 99px; background: var(--panel); color: var(--ink); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
.idea-tool .i { width: 18px; height: 18px; }
.idea-tool[aria-pressed="true"], .idea-tool[aria-expanded="true"] { background: var(--ink); color: var(--bg); border-color: var(--ink); }
.idea-tool:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.idea-find[hidden] { display: none; }
.ideas .idea-chips .chip { min-height: 44px; border-radius: 99px; font-weight: 600; }
.ideas-note { margin: 0; font-size: 13px; line-height: 1.4; color: var(--muted); }
.icards { display: grid; gap: 8px; grid-template-columns: minmax(0, 1fr); }
@media (min-width: 900px) { .icards { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.icard { position: relative; display: flex; align-items: center; gap: 8px; padding: 8px 8px 8px 10px; background: var(--panel); border-radius: 16px; box-shadow: var(--shadow); min-width: 0; }
.icard.flash { animation: flash 1.2s; }
.ic-open { flex: 1; min-width: 0; overflow: hidden; white-space: normal; display: flex; align-items: center; gap: 10px; padding: 0; border: 0; background: none; color: inherit; text-align: left; font: inherit; cursor: pointer; border-radius: 12px; }
.ic-open:focus-visible, .ic-add:focus-visible, .tp-toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.ic-thumb { position: relative; width: 56px; height: 56px; flex: none; border-radius: 12px; overflow: hidden; background: var(--panel-2); color: var(--muted); }
.ic-thumb img { position: absolute; inset: 0; z-index: 1; width: 100%; height: 100%; object-fit: cover; display: block; }
.ic-ph { position: absolute; inset: 0; display: grid; place-items: center; font-size: 24px; }
.ic-ph .i { width: 28px; height: 28px; }
.ic-main { min-width: 0; flex: 1; display: block; }
.ic-title { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 15px; font-weight: 600; line-height: 20px; }
.ic-tt { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ic-meta { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 1px; font-size: 12px; color: var(--muted); line-height: 16px; }
.ic-tags { display: flex; flex-wrap: nowrap; gap: 6px; margin-top: 4px; overflow: hidden; -webkit-mask-image: linear-gradient(90deg, #000 88%, transparent); mask-image: linear-gradient(90deg, #000 88%, transparent); }
.ic-tag { flex: none; font-size: 11px; font-weight: 600; line-height: 14px; padding: 2px 7px; border-radius: 6px; background: var(--panel-2); color: var(--muted); white-space: nowrap; }
.ic-tag.act { background: var(--accent-soft); color: var(--accent); }
.ic-tag.love { background: var(--accent-soft); color: var(--accent); }
.ic-tags .tag { flex: none; white-space: nowrap; font-size: 11px; line-height: 14px; padding: 2px 7px; border-radius: 6px; }
.ic-new { flex: none; display: inline-block; font-size: 10px; line-height: 14px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; padding: 1px 6px; border-radius: 6px; background: var(--accent); color: var(--accent-ink, #fff); }
.ic-heart { flex: none; width: 44px; height: 44px; display: grid; place-items: center; border: 0; border-radius: 50%; background: none; color: var(--muted); cursor: pointer; }
.ic-heart .i { width: 22px; height: 22px; }
.ic-heart[aria-pressed="true"] { color: var(--accent); }
.ic-heart[aria-pressed="true"] .i { fill: currentColor; }
.ic-heart:hover { background: var(--accent-soft); }
.ic-heart:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.ic-add { flex: none; align-self: center; min-height: 44px; padding: 0 14px; border: 0; border-radius: 22px; background: var(--accent-soft); color: var(--accent); font-size: 13px; font-weight: 600; white-space: nowrap; cursor: pointer; }
.ic-add:hover { filter: brightness(.97); }
.ideas-empty { display: grid; justify-items: center; gap: 10px; text-align: center; padding: 28px 16px; background: var(--panel); border-radius: 16px; }
.ideas-empty .es-ic { width: 48px; height: 48px; border-radius: 50%; background: var(--accent-soft); color: var(--accent); display: grid; place-items: center; }
.ideas-empty .es-ic .i { width: 24px; height: 24px; }
.ideas-empty p { margin: 0; max-width: 34ch; }
.bkh { background: var(--panel); border-radius: 16px; box-shadow: var(--shadow); }
.bkh-head { display: flex; align-items: center; gap: 10px; min-height: 52px; padding: 8px 14px; font-size: 14px; font-weight: 600; }
.bkh-head .bk-n { display: grid; gap: 1px; min-width: 0; }
.bkh-head .bk-n small { font-size: 12px; font-weight: 500; color: var(--muted); }
.bkh-head .i { width: 20px; height: 20px; color: var(--accent); flex: none; }
.bkh.soon .bkh-head .i { color: var(--t-check); }
.idea-chips .chip .i { width: 14px; height: 14px; vertical-align: -2px; }
.idea-chips .chip.soon:not(.on) { border-color: var(--t-check-line, var(--line)); }
.bkh ul { list-style: none; margin: 0; padding: 0 6px 8px; display: grid; }
.bkh li button { width: 100%; min-height: 52px; padding: 8px 8px; border: 0; background: none; color: inherit; font: inherit; text-align: left; display: flex; align-items: center; gap: 10px; border-radius: 12px; cursor: pointer; }
.bkh li button:hover { background: var(--panel-2); }
.bkh .bk-t { flex: 1; min-width: 0; display: grid; gap: 1px; }
.bkh .bk-t b { font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.bkh .bk-t small { font-size: 12px; color: var(--muted); }
.bkh .bk-by { flex: none; font-size: 12px; font-weight: 700; padding: 4px 9px; border-radius: 99px; background: var(--accent-soft); color: var(--accent); white-space: nowrap; }
.bkh .bk-by.late { background: var(--t-check-bg); color: var(--t-check-strong); border: 1px solid var(--t-check-line); }
.bkh .bk-by.none { background: var(--panel-2); color: var(--muted); font-weight: 600; }
.tp-sec { margin-top: 4px; }
.tp-toggle { width: 100%; min-height: 48px; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 0 16px; border: 0; border-radius: 99px; background: var(--panel); color: var(--ink); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; box-shadow: var(--shadow); }
.tp-toggle .i { width: 18px; height: 18px; color: var(--accent); }
.tp-toggle .chev { transition: transform .15s; margin-left: 2px; color: var(--muted); }
.tp-toggle[aria-expanded="true"] .chev { transform: rotate(180deg); }
.tp-body { margin-top: 12px; }
.tp-body .chips { margin-top: 0; }
@media (prefers-reduced-motion: reduce) { .tp-toggle .chev, .icard.flash { transition: none; animation: none; } }

/* select mode */
.icard.selecting .ic-open { cursor: pointer; }
.ic-check { flex: none; width: 24px; height: 24px; border-radius: 7px; border: 2px solid var(--line); display: grid; place-items: center; color: transparent; background: var(--panel); }
.ic-check .i { width: 16px; height: 16px; }
.icard.sel { outline: 2px solid var(--accent); }
.icard.sel .ic-check { background: var(--accent); border-color: var(--accent); color: var(--accent-ink, #fff); }
.sel-bar { position: sticky; bottom: 76px; z-index: 14; display: flex; align-items: center; gap: 8px; padding: 8px 8px 8px 14px; background: var(--ink); color: var(--bg); border-radius: 99px; box-shadow: var(--shadow); }
.sel-bar > span { flex: 1; min-width: 0; font-size: 14px; font-weight: 600; }
.sel-bar button { flex: none; min-height: 44px; padding: 0 14px; border-radius: 99px; border: 0; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; background: transparent; color: inherit; }
.sel-bar button.sel-go { background: var(--bg); color: var(--ink); }
.sel-bar button:disabled { opacity: .5; cursor: default; }
.sel-bar button:focus-visible { outline: 2px solid var(--bg); outline-offset: 2px; }

/* the add sheet: link field first */
.as-link { display: grid; gap: 8px; }
.as-clip { display: none; align-items: center; gap: 8px; min-height: 44px; padding: 6px 12px; border-radius: 12px; background: var(--accent-soft); color: var(--accent); font-size: 13px; font-weight: 600; }
.as-clip.on { display: flex; }
.as-clip .i { width: 18px; height: 18px; flex: none; }
.as-clip span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (min-width: 1100px) { .as-clip { display: none !important; } }
`;

const cap = (x) => (x ? x[0].toUpperCase() + x.slice(1) : x);
const plural = (n, a, b) => `${n} ${n === 1 ? a : b || a + "s"}`;
const DAY = 86400000;

/* ---------------------------------------------------------------- tips and dates */
// "Book 3 days ahead" or "Book 3 days in advance" anywhere in a note: how many days before the visit.
export function bookDays(text) {
  const m = String(text || "").match(/\bbook(?:ing)?\b[^.·;]{0,24}?(\d{1,3})\s*days?\s*(?:ahead|in advance|before|prior)/i);
  const n = m ? +m[1] : 0;
  return n >= 1 && n <= 365 ? n : 0;
}
// Tip chips for a card: the note's parts ("Book 3 days ahead · Closed Mondays · Best at evening"), at most two, short.
export function tipTags(it, max = 2) {
  const parts = String(it.notes || "").split(/\s+·\s+|\n+/).map((x) => x.trim()).filter(Boolean);
  const act = /\b(book|reserv|ticket|closed|cash|early|before|queue|advance|only)\b/i;
  const ranked = [...parts.filter((p) => act.test(p)), ...parts.filter((p) => !act.test(p))].slice(0, max);
  return ranked.map((p) => ({ text: p.length > 38 ? p.slice(0, 37).trimEnd() + "…" : p, full: p, act: act.test(p) }));
}
// Places that say "book N days ahead" with the real date to book by when the place is on a day of a dated trip.
// Sorted: soonest date first, then the ones that wait for a day. `today` is a Date (start of the day).
export function deadlines(h, today) {
  today = today || new Date();
  const { S } = h;
  const t = S.trip;
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const out = [];
  for (const it of S.items) {
    const n = bookDays(it.notes) || bookDays(it.description);
    if (!n || it.rest) continue;
    const di = t.days.findIndex((d) => d.id === it.dayId);
    const visit = di >= 0 ? h.dayDate(di) : null;
    const by = visit ? new Date(visit.getFullYear(), visit.getMonth(), visit.getDate() - n) : null;
    out.push({ it, n, di, visit, by, late: !!by && by.getTime() < t0, left: by ? Math.round((by.getTime() - t0) / DAY) : null });
  }
  return out.sort((a, b) => (a.by ? a.by.getTime() : Infinity) - (b.by ? b.by.getTime() : Infinity) || a.it.title.localeCompare(b.it.title));
}

/* ----------------------------------------------------------------- "new since you looked" */
// Per device and trip: when you last left the Ideas tab. What the other person added after that carries a New mark.
const KEY = "tp-ideas-seen";
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { return {}; } };
const write = (m) => { try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* private window: marks just reset */ } };
let base = null;      // { trip, at } while the Ideas tab is open
let inIdeas = false;
// Start of a trip's marks: a trip with no record yet starts clean (nothing is "new" the first time).
export function seed(tripId) {
  const m = read();
  if (tripId && m[tripId] == null) { m[tripId] = Date.now(); write(m); }
}
// Called after every render with whether the Ideas tab is showing.
export function visit(tripId, onIdeas) {
  if (onIdeas && tripId) {
    if (!inIdeas || base?.trip !== tripId) { inIdeas = true; base = { trip: tripId, at: read()[tripId] ?? Date.now() }; }
  } else if (inIdeas) {
    inIdeas = false;
    if (base?.trip) { const m = read(); m[base.trip] = Date.now(); write(m); }
    base = null;
  }
}
// The ideas the other person added since this device last left the Ideas tab.
export function newOnes(h, list) {
  const at = base?.trip === h.S.tripId ? base.at : read()[h.S.tripId];
  if (at == null) return [];
  return list.filter((i) => (i.addedAt || 0) > at && i.addedBy !== h.S.me?.email);
}

/* ---------------------------------------------------------------- the card */
function origin(h, it) {
  const sug = h.suggestedFrom(it);
  if (sug) return `suggested by ${sug}`;
  const me = it.addedBy === h.S.me?.email;
  const nm = me ? "your" : `${cap(h.firstName(h.who(it.addedBy)))}'s`;
  const src = h.sourceOf(it.url || "");
  const kind = { instagram: "Instagram post", facebook: "Facebook post", youtube: "video", tiktok: "TikTok", maps: "Maps pin" }[src]
    || (it.via === "screenshot" ? "screenshot" : it.via === "Claude" || it.via === "Gemini" ? "" : it.url ? "link" : "note");
  return kind ? `from ${nm} ${kind}` : `added by ${me ? "you" : cap(h.firstName(h.who(it.addedBy)))}`;
}
export function ideaCard(h, it, isNew) {
  const { esc, ic } = h;
  const sel = h.S.sel; // a Set while Select is on, else null
  const picked = !!sel && sel.has(it.id);
  const mine = it.votes?.[h.S.me?.email] === "love";
  const cat = h.CATEGORIES[it.category] || h.CATEGORIES.other;
  const img = h.safeUrl(it.image);
  const place = String(it.location || "").split(",")[0].trim();
  const members = h.S.trip.members;
  const loved = members.filter((m) => it.votes?.[m] === "love");
  const noVote = members.some((m) => it.votes?.[m] === "no");
  const loveTag = loved.length >= 2 && loved.length === members.length ? "Both love it"
    : loved.length ? `${loved.includes(h.S.me?.email) && loved.length === 1 ? "You love" : cap(h.firstName(h.who(loved[0]))) + " loves"} this` : "";
  const tags = [
    ...tipTags(it).map((x) => `<span class="ic-tag ${x.act ? "act" : ""}" title="${esc(x.full)}">${esc(x.text)}</span>`),
    it.mustDo ? `<span class="ic-tag act">Must-do</span>` : "",
    it.category === "food" ? h.vegTag(it.veg, it.vegNote, true) : "",
    loveTag ? `<span class="ic-tag love">${esc(loveTag)}</span>` : "",
    noVote ? `<span class="ic-tag">Not for us</span>` : "",
  ].filter(Boolean).join("");
  return `<article class="icard ${h.S.flash?.has(it.id) ? "flash" : ""} ${sel ? "selecting" : ""} ${picked ? "sel" : ""}" data-id="${esc(it.id)}">
    <button type="button" class="ic-open" data-action="${sel ? "ideaPick" : "openStop"}" data-id="${esc(it.id)}" ${sel ? `aria-pressed="${picked}" aria-label="Select ${esc(it.title || "idea")}"` : `aria-label="Open ${esc(it.title || "idea")}"`}>
      ${sel ? `<span class="ic-check" aria-hidden="true">${ic("check")}</span>` : ""}
      <span class="ic-thumb">${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}<span class="ic-ph">${cat.icon}</span></span>
      <span class="ic-main">
        <span class="ic-title"><span class="ic-tt">${esc(it.title || "Untitled")}</span>${isNew ? `<span class="ic-new">New</span>` : ""}</span>
        <span class="ic-meta">${esc([place, origin(h, it)].filter(Boolean).join(" · "))}</span>
        ${tags ? `<span class="ic-tags">${tags}</span>` : ""}
      </span>
    </button>
    ${sel ? "" : `<button type="button" class="ic-heart" data-action="vote" data-id="${esc(it.id)}" data-v="love" aria-pressed="${mine}" aria-label="${mine ? "Remove your heart from" : "Love"} ${esc(it.title || "this idea")}">${ic("heart")}</button>
    <button type="button" class="ic-add" data-action="schedule" data-id="${esc(it.id)}" aria-label="Add ${esc(it.title || "this idea")} to a day">+ Day</button>`}
  </article>`;
}

/* --------------------------------------------------------------- Book ahead */
// A chip in the filter row (with the count); tapping it shows or hides the list of places with their real booking dates.
export function bookChip(h) {
  const list = deadlines(h, h.now?.());
  if (!list.length) return "";
  const open = S_OPEN.has(h.S.tripId);
  const dated = list.filter((x) => x.by);
  const soon = dated.some((x) => x.late || x.left <= 3);
  return `<button type="button" class="chip bk-chip ${open ? "on" : ""} ${soon ? "soon" : ""}" data-action="bookToggle" aria-pressed="${open}" aria-controls="book-ahead">${h.ic("ticket")} Book ahead <span class="chip-n">${list.length}</span></button>`;
}
export function bookAheadHtml(h) {
  const { esc, ic } = h;
  if (!S_OPEN.has(h.S.tripId)) return "";
  const list = deadlines(h, h.now?.());
  if (!list.length) return "";
  const dated = list.filter((x) => x.by);
  const late = dated.filter((x) => x.late).length;
  const next = dated.find((x) => !x.late);
  const sum = late ? `${plural(late, "date")} passed` : next ? `next: ${h.fmtDay(next.by)}` : "dates appear once they are on a day";
  const soon = !!late || (next && next.left <= 3);
  return `<section class="bkh ${soon ? "soon" : ""}" id="book-ahead">
    <div class="bkh-head">${ic("ticket")}<span class="bk-n"><span>Book ahead</span><small>${esc(plural(list.length, "place"))} · ${esc(sum)}</small></span></div>
    <ul>${list.map((x) => `<li><button type="button" data-action="openStop" data-id="${esc(x.it.id)}">
      <span class="bk-t"><b>${esc(x.it.title)}</b><small>${esc(x.n === 1 ? "Book a day ahead" : `Book ${x.n} days ahead`)}${x.visit ? ` · visit ${esc(h.fmtDay(x.visit))}` : " · not on a day yet"}</small></span>
      ${x.by ? `<span class="bk-by ${x.late ? "late" : ""}">${x.late ? "Was due " : "Book by "}${esc(h.fmtDay(x.by))}</span>` : `<span class="bk-by none">Needs a day</span>`}
    </button></li>`).join("")}</ul>
  </section>`;
}
const S_OPEN = new Set(); // trips whose Book ahead list is showing (kept across re-renders)

/* ------------------------------------------------------------------- the screen */
// The bar at the bottom while Select is on: how many are ticked, tick all that are shown, and where to put them.
function selBar(h) {
  const n = h.S.sel.size, all = h.shown.length && h.shown.every((i) => h.S.sel.has(i.id));
  return `<div class="sel-bar" role="region" aria-label="Selected ideas">
    <span>${n ? `${n} selected` : "Tap ideas to select them"}</span>
    <button type="button" data-action="ideaSelAll">${all ? "None" : "All"}</button>
    <button type="button" class="sel-go" data-action="ideaSelAdd" ${n ? "" : "disabled"}>Add to day</button>
  </div>`;
}
export function html(h) {
  const { S, esc, ic } = h;
  const t = S.trip;
  const waiting = h.list.length;
  const fresh = new Set(newOnes(h, h.list).map((i) => i.id));
  const first = h.shown.filter((i) => fresh.has(i.id));
  const rest = h.shown.filter((i) => !fresh.has(i.id));
  const cards = [...first, ...rest].map((it) => ideaCard(h, it, fresh.has(it.id))).join("");
  const sub = [t.destination, waiting ? `${waiting} waiting for a day` : "nothing waiting", fresh.size ? `${fresh.size} new` : ""].filter(Boolean).join(" · ");
  const empty = waiting
    ? `<p class="ideas-note">Nothing matches that filter yet.</p>`
    : `<div class="ideas-empty"><span class="es-ic">${ic("ideas")}</span><p><b>No ideas waiting</b></p><p class="muted small">Paste a link, add a screenshot or note, or share one to this app from your phone.${/iP(hone|ad|od)/.test(navigator.userAgent) ? " On iPhone, copy it and tap Add." : ""}</p><button class="primary" data-action="addOpen">${ic("plus")} Add an idea</button></div>`;
  const tp = h.dest ? `<section class="tp-sec" id="top-picks">
      <button type="button" class="tp-toggle" data-action="picksToggle" aria-expanded="${!!S.picksOpen}" aria-controls="tp-body">${ic("sparkle")}<span>Top picks for ${esc(h.dest)}</span>${ic("arrow-down", "chev")}</button>
      ${S.picksOpen ? `<div class="tp-body" id="tp-body">${h.topPicks()}</div>` : ""}
    </section>` : "";
  return `<div class="ideas">
    <div class="ideas-head"><h2>Ideas</h2><p class="muted small">${esc(sub)}</p></div>
    <button type="button" class="ideas-add" data-action="addOpen" aria-label="Add a link or place">${ic("link")}<span>Paste a link or type a place</span><b>Add</b></button>
    ${h.bar}
    ${bookAheadHtml(h)}
    ${cards ? `<div class="icards">${cards}</div>` : empty}
    ${S.sel ? selBar(h) : tp}
  </div>`;
}

/* ------------------------------------------------------------------ the add sheet */
// Reads the clipboard once the sheet is open. A link on it fills the field and shows a hint; the keyboard only opens when
// there is no link to use. Nothing is saved until Save is tapped.
export async function onAddOpen(C) {
  const box = document.getElementById("linkInput");
  if (!box || !C.S.addOpen) return;
  if (box.value) return;
  let url = "";
  try { url = C.extractUrl(await navigator.clipboard.readText()) || ""; } catch { /* no permission or no clipboard: just focus the field */ }
  const box2 = document.getElementById("linkInput");
  if (!box2 || !C.S.addOpen) return;
  if (url && !box2.value) {
    box2.value = url;
    document.querySelector(".as-clip")?.classList.add("on");
    const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } })();
    const sp = document.querySelector(".as-clip span");
    if (sp) sp.textContent = `Link from your clipboard: ${host}`;
    box2.closest(".add-link")?.querySelector("[data-action=addLink]")?.removeAttribute("hidden");
    box2.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  if (matchMedia("(max-width: 1099px)").matches) box2.focus({ preventScroll: true });
}

export function init(ctx) {
  document.head.append(Object.assign(document.createElement("style"), { id: "css-ideas", textContent: CSS }));
  ctx.action("picksToggle", () => { ctx.S.picksOpen = !ctx.S.picksOpen; ctx.render(); });
  // The Trip hub's "Top picks" row: Ideas with the picks open, scrolled to them.
  ctx.action("topPicks", () => {
    ctx.S.picksOpen = true;
    ctx.openTab("ideas");
    setTimeout(() => document.getElementById("top-picks")?.scrollIntoView({ block: "start" }), 60);
  });
  ctx.action("bookToggle", () => {
    const id = ctx.S.tripId;
    if (!id) return;
    S_OPEN.has(id) ? S_OPEN.delete(id) : S_OPEN.add(id);
    ctx.render();
  });
  ctx.onAddOpen = () => onAddOpen(ctx);
}
