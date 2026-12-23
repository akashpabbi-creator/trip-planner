// Things to check: one full screen for the rule checks (veg, rest, pace) and a link to Activity. Opens from Trip (S.askOpen), closes with Back, Escape or the arrow.
// html(h) gets { S, esc, ic, smartList, smartAll, undoBar }.

const KIND_ICON = { veg: "leaf", rest: "coffee", splurge: "sparkle", route: "map", car: "car", legs: "train", load: "scale", must: "star", fill: "plan", spread: "pin", hop: "train", fair: "handshake", budget: "wallet", locate: "search", leg: "walk" };

export function checksHtml(h) {
  const { S, esc, ic } = h;
  const list = h.smartList();
  const hidden = h.smartAll().length - list.length;
  return `<section class="ask-card" id="ask-checks">
    <h3>${ic("alert")} Things to check${list.length ? ` <span class="count warnc">${list.length}</span>` : ""}</h3>
    <p class="muted small">Suggestions update as either of you edits. Times are estimates: check exact times and fares with Directions.</p>
    <div class="smart-actions">
      ${hidden ? `<button class="link" data-action="undismiss">Show ${hidden} dismissed</button>` : ""}
    </div>
    ${list.length ? list.map((x) => `<article class="sug ${x.level}">
        <div class="sug-ic">${ic(KIND_ICON[x.kind] || "sparkle")}</div>
        <div class="sug-body">
          <div class="sug-title">${esc(x.title)}</div>
          ${x.rows ? "" : x.detail ? `<div class="sug-detail">${esc(x.detail).replace(/\n/g, "<br>")}</div>` : ""}
          ${x.rows ? `<ul class="sug-rows">${x.rows.map((r) => `<li><span>${esc(r.title)}</span>${r.act ? `<button class="btn-s" data-action="checkDo" data-id="${esc(x.id)}" data-row="${esc(r.id)}">${esc(r.act.label)}</button>` : ""}</li>`).join("")}</ul>` : ""}
        </div>
        <div class="sug-act">
          ${x.act ? `<button class="btn-s primary" data-action="checkDo" data-id="${esc(x.id)}">${esc(x.act.label)}</button>` : ""}
          <button class="btn-s" data-action="dismissSug" data-id="${esc(x.id)}">Dismiss</button>
        </div>
      </article>`).join("") : `<p class="empty">${ic("check-circle")} The plan looks good. Nothing to fix right now.</p>`}
  </section>`;
}

export function html(h) {
  const { S, esc, ic } = h;
  const t = S.trip;
  return `<section class="ask-screen">
    <header class="thead">
      <button class="tb-btn tb-back" data-action="askClose" aria-label="Back" title="Back">${ic("arrow-left")}</button>
      <div class="tb-title"><h1>Things to check</h1><small>${esc(t.name)}</small></div>
    </header>
    <div class="ask-body">
      ${h.undoBar()}
      ${checksHtml(h)}
      <button class="hub-row ask-activity" data-action="tab" data-tab="changes"><span class="hr-ic">${ic("clock")}</span><span class="hr-t"><b>Recent changes and undo</b><small>Every change, with Undo</small></span><span class="hr-go">${ic("arrow-right")}</span></button>
    </div>
  </section>`;
}

const CSS = `
.ask-screen { max-width: 720px; margin: 0 auto; padding-bottom: 40px; }
.ask-body { display: grid; gap: 14px; padding-top: 12px; }
.ask-card { background: var(--panel); border-radius: 16px; box-shadow: var(--shadow); padding: 14px; min-width: 0; }
.ask-card h3 { display: flex; align-items: center; gap: 8px; margin: 0 0 8px; font-family: var(--display); font-size: 18px; }
.ask-card h3 .i { width: 20px; height: 20px; }
.ask-card .smart-actions .btn-s { min-height: 44px; }
.ask-card .smart-prefs { margin: 10px 0; }
.ask-card .smart-actions { margin-bottom: 6px; }
.ask-activity { width: 100%; }
.sug-rows { list-style: none; margin: 6px 0 0; padding: 0; display: grid; gap: 6px; }
.sug-rows li { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 13px; }
.sug-rows li span { min-width: 0; overflow-wrap: anywhere; }
.sug-rows .btn-s { flex: none; min-height: 44px; }
@media (max-width: 700px) { .ask-card .sug { flex-wrap: wrap; } .ask-card .sug-body { flex: 1 1 calc(100% - 40px); } .ask-card .sug-act { flex: 1 1 100%; justify-content: flex-start; padding-left: 34px; } }
`;

export function init(ctx) {
  document.head.append(Object.assign(document.createElement("style"), { id: "css-ask", textContent: CSS }));
}
