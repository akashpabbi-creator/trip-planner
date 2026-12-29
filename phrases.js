// Phrases (job C): a sheet of food and everyday phrases in the language of the town the day is in, for showing to a cook or driver.
// A fixed list (phrases-data.js), no AI, nothing to download: the file is in the offline shell. Opened from Today, a day's header and the Trip tab.
// The language follows the day: the country saved for that day's place (trip.geo, see local.js), else a word in the town or destination.
import { LANGS, BASICS, FOOD, LABEL, OF_COUNTRY, OF_NAME, SOURCES } from "./phrases-data.js";
let C, S;
const ui = { day: 0, lang: "" };

const CSS = `
.ph { display: grid; gap: 10px; }
.ph h3 { margin: 0; font-size: 20px; }
.ph .ph-sub { margin: 0; font-size: 13px; color: var(--muted); }
.ph-chips { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.ph-chips button, .ph-chips select { min-height: 44px; padding: 0 14px; border-radius: 22px; border: 1px solid var(--line); background: transparent; color: var(--ink); font-weight: 600; font-size: 14px; }
.ph-chips button[aria-pressed="true"] { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
.ph h4 { margin: 8px 0 0; font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
.ph-list { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.ph-row { display: flex; align-items: stretch; gap: 4px; border: 1px solid var(--line); border-radius: 14px; background: var(--panel); }
.ph-show { flex: 1; min-width: 0; min-height: 56px; padding: 10px 12px; border: 0; background: none; color: var(--ink); text-align: left; display: grid; gap: 2px; border-radius: 14px; box-shadow: none; white-space: normal; }
.ph-show small { color: var(--muted); font-size: 12px; }
.ph-show b { font-size: 17px; line-height: 1.3; font-weight: 600; overflow-wrap: anywhere; }
.ph-show i { font-style: normal; color: var(--muted); font-size: 14px; overflow-wrap: anywhere; }
.ph-copy { flex: none; width: 48px; border: 0; background: none; color: var(--muted); font-size: 12px; font-weight: 600; border-radius: 14px; }
.ph .m-actions button { min-height: 44px; }
.ph-note { padding: 10px 12px; border-radius: 12px; background: var(--panel-2); font-size: 13px; line-height: 1.4; }
.ph-src { font-size: 12px; color: var(--muted); }
.ph-src summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; }
.ph-src a { color: var(--link); overflow-wrap: anywhere; }
.ph-bigcard { text-align: center; padding: 8px 4px; }
.ph-bigk { margin: 0; font-size: 12px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
.ph-bigt { margin: 12px 0 8px; font-size: 34px; line-height: 1.25; overflow-wrap: anywhere; }
.ph-bigp { margin: 0 0 16px; font-size: 20px; color: var(--muted); overflow-wrap: anywhere; }
.ph-bigm { margin: 0 0 16px; font-size: 14px; color: var(--muted); }
`;

const ccOfText = (txt) => { for (const [re, cc] of OF_NAME) if (re.test(txt || "")) return cc; return ""; };
// The language(s) for a day: the saved country of the day's place, else the town or destination text, else none (the person picks).
export function langsFor(i) {
  const z = C.local?.dayZone?.(i);
  let cc = String(z?.cc || "").toUpperCase();
  if (!OF_COUNTRY[cc]) cc = ccOfText(`${C.dayTown?.(i) || S.trip?.days?.[i]?.base || ""} ${S.trip?.destination || ""}`) || cc;
  return OF_COUNTRY[cc] ? OF_COUNTRY[cc].slice() : [];
}
const tripDay = () => {
  const t = C.today();
  if (t >= 0) return t;
  const n = S.trip?.days?.length || 1;
  return Math.max(0, Math.min(S.stripDay || 0, n - 1));
};

function rows(lang, list) {
  const L = LANGS[lang];
  const by = new Map(L.rows.map((r) => [r[0], r]));
  return list.map(([k]) => by.get(k)).filter(Boolean);
}
function rowHtml(r, lang) {
  const E = C.esc, lab = r[4] || LABEL[r[0]];
  return `<li class="ph-row"><button type="button" class="ph-show" data-action="phraseBig" data-k="${r[0]}" data-lang="${lang}" aria-label="Show big: ${E(lab)}"><small>${E(lab)}</small><b lang="${lang}">${E(r[1])}</b><i>${E(r[2])}</i></button>
    <button type="button" class="ph-copy" data-action="phraseCopy" data-k="${r[0]}" data-lang="${lang}" aria-label="Copy ${E(lab)}">Copy</button></li>`;
}

export function sheetHtml() {
  const E = C.esc;
  const i = ui.day;
  const sugg = langsFor(i);
  const lang = LANGS[ui.lang] ? ui.lang : sugg[0] || "";
  const town = (C.dayTown?.(i) || "").split(",")[0].trim() || S.trip?.destination || "";
  const chips = sugg.length > 1 ? `<div class="ph-chips" role="group" aria-label="Language">${sugg.map((l) => `<button type="button" data-action="phraseLang" data-lang="${l}" aria-pressed="${l === lang}">${E(LANGS[l].name)}</button>`).join("")}</div>` : "";
  const all = `<div class="ph-chips"><select data-action="phraseLangPick" aria-label="Another language"><option value="">${lang ? "Another language" : "Choose a language"}</option>${Object.entries(LANGS).map(([k, v]) => `<option value="${k}">${E(v.name)}</option>`).join("")}</select></div>`;
  const head = `<h3>Phrases</h3><p class="ph-sub">Day ${i + 1}${town ? " · " + E(town) : ""}${lang ? " · " + E(LANGS[lang].name) : ""}</p>`;
  if (!lang) return `<div class="ph">${head}<p class="ph-note">No language list for this place yet. Choose one below.</p>${all}<div class="m-actions"><button type="button" class="primary" data-close>Done</button></div></div>`;
  const food = rows(lang, FOOD), basics = rows(lang, BASICS);
  const L = LANGS[lang];
  return `<div class="ph">${head}${chips}${all}
    <h4>Food</h4><p class="ph-note">Eggs, onion and garlic are fine. Tap a phrase to show it big, or Copy it.${L.note ? " " + E(L.note) : ""}</p>
    <ul class="ph-list">${food.map((r) => rowHtml(r, lang)).join("")}</ul>
    <h4>Everyday</h4><ul class="ph-list">${basics.map((r) => rowHtml(r, lang)).join("")}</ul>
    <details class="ph-src"><summary>Where the wording comes from</summary><p>A fixed list, checked against these pages. Phrases are exact quotes or are built from words they confirm. If a cook looks unsure, point at the picture words, not the sentence.</p>
      <ul>${SOURCES.map(([t, u]) => `<li><a href="${E(u)}" target="_blank" rel="noopener">${E(t)}</a></li>`).join("")}</ul></details>
    <div class="m-actions"><button type="button" class="primary" data-close>Done</button></div></div>`;
}

function open(day) {
  ui.day = day;
  ui.lang = "";
  draw();
  if (!C.$modal.open) C.$modal.showModal();
}
function draw() {
  C.$form.innerHTML = sheetHtml();
  C.$form.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => C.$modal.close()));
  C.$form.onsubmit = (e) => { e.preventDefault(); C.$modal.close(); };
  const sel = C.$form.querySelector('select[data-action="phraseLangPick"]');
  if (sel) sel.onchange = () => { if (LANGS[sel.value]) { ui.lang = sel.value; draw(); } };
}
const find = (btn) => LANGS[btn.dataset.lang]?.rows.find((r) => r[0] === btn.dataset.k);

function big(btn) {
  const r = find(btn);
  if (!r) return;
  const E = C.esc;
  C.$form.innerHTML = `<div class="ph-bigcard"><p class="ph-bigk">${E(r[4] || LABEL[r[0]])}</p><h3 class="ph-bigt" lang="${btn.dataset.lang}">${E(r[1])}</h3><p class="ph-bigp">${E(r[2])}</p>
    <div class="m-actions"><button type="button" id="phBack">Back</button><button type="button" class="primary" data-close>Done</button></div></div>`;
  C.$form.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => C.$modal.close()));
  C.$form.querySelector("#phBack").onclick = draw;
}
async function copy(btn) {
  const r = find(btn);
  if (!r) return;
  try { await navigator.clipboard.writeText(r[1]); C.toast("Copied"); } catch { C.toast(r[1]); }
}

export function init(c) {
  C = c;
  S = c.S;
  document.head.append(Object.assign(document.createElement("style"), { id: "css-phrases", textContent: CSS }));
  C.action("phrasesOpen", (btn, id) => open(id != null && id !== "" && Number.isFinite(Number(id)) ? Number(id) : tripDay()));
  C.action("phraseBig", (btn) => big(btn));
  C.action("phraseCopy", (btn) => copy(btn));
  C.action("phraseLang", (btn) => { ui.lang = btn.dataset.lang; draw(); });
  C.slot("dayHead", (d, i) => `<button class="btn-s" data-action="phrasesOpen" data-id="${i}" title="Food and everyday phrases for this town">Phrases</button>`);
}
