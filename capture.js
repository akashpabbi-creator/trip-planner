// capture: pictures shared into the app (the Android image share target). They are offered as a document for the trip
// (docs.js); reading them for places happens in Gemini or Claude, which add the places through the connector.
const CSS = `
.cap-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
`;

export function init(ctx) {
  const { S, esc } = ctx;
  document.head.append(Object.assign(document.createElement("style"), { id: "css-capture", textContent: CSS }));
  let checked = false;

  // A small sheet in the shared dialog (no Save button: it only offers choices).
  function sheet(html) {
    ctx.$form.innerHTML = html;
    ctx.$form.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => ctx.$modal.close()));
    ctx.$form.onsubmit = (e) => { e.preventDefault(); ctx.$modal.close(); };
    if (!ctx.$modal.open) ctx.$modal.showModal();
  }

  /* Android share sheet: sw.js parks shared pictures in Cache "share-inbox"; they are read once and removed. */
  async function sharedFiles() {
    const c = await caches.open("share-inbox");
    const out = [];
    for (const k of await c.keys()) {
      const r = await c.match(k);
      const blob = r && (await r.blob());
      if (blob) out.push(new File([blob], "shared.jpg", { type: blob.type || "image/jpeg" }));
    }
    await caches.delete("share-inbox");
    return out;
  }
  async function checkShared() {
    if (checked || !S.trip || !window.caches || S.shareWaiting?.()) return; // with several trips, wait for "which trip?"
    checked = true;
    try {
      if (!(await caches.has("share-inbox"))) return;
      const n = (await (await caches.open("share-inbox")).keys()).length;
      if (!n) return;
      const what = n > 1 ? n + " pictures" : "a picture";
      sheet(`<h3><svg class=i aria-hidden=true><use href=icons.svg#camera /></svg> You shared ${what}</h3>
        <p>Add ${n > 1 ? "them" : "it"} to “${esc(S.trip.name)}” as a document (a ticket, voucher or paper)?</p>
        <div class="cap-actions">
          <button type="button" class="primary" data-action="captureShared" data-id="doc">Add as a document</button>
          <button type="button" data-action="captureShared" data-id="skip">Not now</button></div>`);
    } catch (e) { console.warn("shared pictures", e); }
  }

  ctx.action("captureShared", async (btn, id) => {
    ctx.$modal.close();
    const files = await sharedFiles();
    if (id === "doc") ctx.docAddFiles?.(files); // a ticket, voucher or paper: docs.js opens its Add document sheet
  });
  ctx.on("open", () => { checked = false; });
  ctx.on("render", checkShared);
}
