// Trip notes: free text for the whole trip, shared live. Gemini and Claude read them through the connector.
// Notes live on the trip doc as `tripNotes`.

const MAX_NOTES = 100;
const MAX_CHARS = 2000;
const PH = `Anything for the trip: a place a friend mentioned, "Day 2 should be slow", "book the train"…`;
const CSS = `
.nt-ta { width: 100%; min-height: 84px; resize: vertical; font-size: 15px; }
.nt-add { display: flex; justify-content: flex-end; align-items: center; gap: 10px; margin-top: 8px; }
.nt-list { list-style: none; margin: 12px 0 0; padding: 0; }
.nt-row { display: flex; gap: 10px; padding: 10px 2px; border-bottom: 1px solid var(--line); }
.nt-row input[type=checkbox] { width: 20px; height: 20px; flex: none; margin-top: 2px; accent-color: var(--accent); }
.nt-body { flex: 1; min-width: 0; }
.nt-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.nt-meta { margin-top: 3px; }
.nt-acts { display: flex; gap: 12px; margin-top: 4px; }
.nt-row.done .nt-text { color: var(--muted); text-decoration: line-through; }
.nt-done { margin-top: 10px; }
.nt-done > summary { cursor: pointer; color: var(--muted); font-size: 14px; padding: 6px 0; }
`;

const clean = (s) => String(s || "").replace(/\r\n?/g, "\n").trim().slice(0, MAX_CHARS);

export function init(ctx) {
  const { S, esc } = ctx;
  document.head.append(Object.assign(document.createElement("style"), { id: "css-notes", textContent: CSS }));
  let draft = ""; // typed-but-unsent note, kept across re-renders
  let doneOpen = false;

  const all = () => (Array.isArray(S.trip?.tripNotes) ? S.trip.tripNotes : []);
  const open = () => all().filter((n) => !n.done);
  const byName = (n) => ctx.firstName(n.byName || ctx.nameOf(n.by));

  /* ---------------------------------------------------------------- writes */
  // Every write re-reads the notes inside the transaction, so two people adding at once keep both.
  async function write(fn) {
    let full = false;
    await S.store.txTrip(S.tripId, (cur) => {
      const next = fn([...(cur.tripNotes || [])]);
      if (next === "full") return (full = true), null;
      return next ? { tripNotes: next, ...ctx.stampMe() } : null;
    });
    return !full;
  }
  async function addNote(raw) {
    const text = clean(raw);
    if (!text) return false;
    const note = { id: ctx.uid(), text, by: S.me.email, byName: S.me.name, at: Date.now(), done: false };
    const added = await write((l) => (l.length >= MAX_NOTES ? "full" : [...l, note]));
    if (!added) return ctx.toast(`That's the limit of ${MAX_NOTES} notes. Delete or clear a few first.`, 5000), false;
    ctx.log("added a trip note");
    return true;
  }

  /* ------------------------------------------------------------- Kit section */
  function noteRow(n) {
    const E = esc, edited = n.editedAt ? ` · edited${n.editedByName ? " by " + E(ctx.firstName(n.editedByName)) : ""}` : "";
    return `<li class="nt-row ${n.done ? "done" : ""}" data-nid="${E(n.id)}">
      <input type="checkbox" data-action="noteTick" data-id="${E(n.id)}" ${n.done ? "checked" : ""} aria-label="Done: ${E(n.text.slice(0, 40))}">
      <div class="nt-body">
        <div class="nt-text">${E(n.text)}</div>
        <div class="muted small nt-meta">${E(byName(n))} · ${E(ctx.ago(n.at))}${edited}</div>
        <div class="nt-acts"><button class="link" data-action="noteEdit" data-id="${E(n.id)}">Edit</button><button class="link" data-action="noteDel" data-id="${E(n.id)}">Delete</button></div>
      </div>
    </li>`;
  }
  function section() {
    if (!S.trip) return "";
    const list = all().slice().sort((a, b) => (b.at || 0) - (a.at || 0));
    const todo = list.filter((n) => !n.done), done = list.filter((n) => n.done);
    return `<section class="d-sec nt-sec" id="kit-notes">
      <div class="d-head"><h3><svg class=i aria-hidden=true><use href=icons.svg#note /></svg> Trip notes</h3>${todo.length ? `<span class="muted small">${todo.length} open</span>` : ""}</div>
      <textarea id="ntNew" class="nt-ta" maxlength="${MAX_CHARS}" placeholder="${esc(PH)}" aria-label="New trip note">${esc(draft)}</textarea>
      <div class="nt-add"><span class="muted small">Ctrl+Enter adds</span><button class="btn-s primary" data-action="noteAdd">Add note</button></div>
      ${list.length ? `<ul class="nt-list">${todo.map(noteRow).join("")}</ul>` : `<p class="empty small">No notes yet. Jot down ideas, wishes or reminders here; both of you see them live.</p>`}
      ${done.length ? `<details class="nt-done" ${doneOpen ? "open" : ""}><summary>Done (${done.length})</summary><ul class="nt-list">${done.map(noteRow).join("")}</ul></details>` : ""}
    </section>`;
  }
  const restoreDraft = () => {
    const el = document.getElementById("ntNew");
    if (el && el.value !== draft && document.activeElement !== el) el.value = draft;
  };

  /* ---------------------------------------------------------------- actions */
  async function add() {
    const el = document.getElementById("ntNew");
    const text = clean(el?.value ?? draft);
    if (!text) return el?.focus();
    draft = ""; if (el) el.value = "";
    if (!(await addNote(text))) { draft = text; if (el) el.value = text; }
  }
  function edit(btn, id) {
    const n = all().find((x) => x.id === id);
    if (!n) return;
    ctx.openModal(`<h3>Edit note</h3>
      <label>Note<textarea name="text" class="nt-ta" rows="6" maxlength="${MAX_CHARS}" required>${esc(n.text)}</textarea></label>`, async (fd) => {
      const text = clean(fd.text);
      if (!text) return false;
      if (text === n.text) return;
      let found = false;
      await write((l) => l.map((x) => (x.id !== id ? x : ((found = true), { ...x, text, editedAt: Date.now(), editedByName: S.me.name }))));
      if (!found) return ctx.toast("That note was deleted."), undefined;
      ctx.log("edited a trip note");
    });
    ctx.$form.querySelector("textarea").setSelectionRange(n.text.length, n.text.length);
  }
  async function tick(btn, id) {
    await write((l) => l.map((x) => (x.id === id ? { ...x, done: !x.done } : x)));
  }
  async function del(btn, id) {
    const n = all().find((x) => x.id === id);
    if (!n) return;
    const copy = JSON.parse(JSON.stringify(n)), at = all().findIndex((x) => x.id === id);
    await write((l) => l.filter((x) => x.id !== id));
    ctx.log("deleted a trip note");
    ctx.undoBar("Note deleted", async () => {
      await write((l) => (l.some((x) => x.id === id) ? null : (l.splice(Math.min(at, l.length), 0, copy), l)));
      ctx.log("undid: deleted a trip note");
    });
  }

  /* ------------------------------------------------------------------ wiring */
  ctx.tab({ id: "notes", icon: "<svg class=i aria-hidden=true><use href=icons.svg#note /></svg>", label: "Notes", order: 64, view: () => `<div class="kit">${section()}</div>`, more: true });
  ctx.action("noteAdd", add);
  ctx.action("noteEdit", edit);
  ctx.action("noteTick", tick);
  ctx.action("noteDel", del);
  document.addEventListener("input", (e) => { if (e.target.id === "ntNew") draft = e.target.value; });
  document.addEventListener("toggle", (e) => { if (e.target.classList?.contains("nt-done")) doneOpen = e.target.open; }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return;
    if (e.target.id === "ntNew") { e.preventDefault(); add(); }
    else if (e.target.classList?.contains("nt-ta") && e.target.closest("#modalForm")) { e.preventDefault(); ctx.$form.requestSubmit(ctx.$form.querySelector("button[value=ok]")); }
  });
  ctx.on("render", restoreDraft);
}
