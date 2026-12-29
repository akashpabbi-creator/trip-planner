// In-app yes/no dialog. Replaces the browser's confirm() popup, which looks foreign, blocks the whole page and can't be styled.
// Used only for steps that can't be taken back (delete a trip, leave a trip, remove someone, disconnect an app, remove days
// that hold stops). Everything that can be undone just happens and shows an Undo bar instead.
const CSS = `
dialog.ask-dlg { border: 0; border-radius: 20px; padding: 22px 20px 16px; width: min(92vw, 380px); background: var(--panel, #fff); color: var(--ink, #111); box-shadow: var(--shadow, 0 12px 40px rgba(0,0,0,.35)); }
dialog.ask-dlg::backdrop { background: rgba(0,0,0,.45); }
.ask-dlg p { margin: 0 0 18px; font-size: 16px; line-height: 1.45; }
.ask-dlg .ask-actions { display: flex; gap: 10px; justify-content: flex-end; }
.ask-dlg button { min-height: 44px; padding: 0 18px; border-radius: 12px; border: 1px solid var(--line, #ccc); background: none; color: inherit; font: inherit; font-weight: 600; cursor: pointer; }
.ask-dlg button.ask-ok { background: var(--accent, #333); border-color: transparent; color: var(--on-accent, #fff); }
.ask-dlg button.ask-ok.danger { background: var(--bad, #c0392b); color: #fff; }
`;
export function askDialog(message, okLabel = "OK", { danger = true } = {}) {
  if (!document.getElementById("css-ask")) document.head.append(Object.assign(document.createElement("style"), { id: "css-ask", textContent: CSS }));
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "ask-dlg";
    d.setAttribute("aria-label", "Please confirm");
    const p = document.createElement("p");
    p.textContent = message;
    const row = document.createElement("div");
    row.className = "ask-actions";
    const no = Object.assign(document.createElement("button"), { type: "button", textContent: "Cancel" });
    const yes = Object.assign(document.createElement("button"), { type: "button", textContent: okLabel, className: "ask-ok" + (danger ? " danger" : "") });
    yes.dataset.ask = "ok"; no.dataset.ask = "cancel";
    row.append(no, yes);
    d.append(p, row);
    let answer = false;
    yes.onclick = () => { answer = true; d.close(); };
    no.onclick = () => d.close();
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); }); // tap outside = cancel
    const born = Date.now();
    const back = () => { if (Date.now() - born > 120) d.close(); }; // the Back button answers no (not the menu that opened this closing itself)
    window.addEventListener("popstate", back);
    d.addEventListener("close", () => { window.removeEventListener("popstate", back); d.remove(); resolve(answer); });
    document.body.append(d);
    d.showModal();
    no.focus(); // the safe choice is the one a stray Enter picks
  });
}
