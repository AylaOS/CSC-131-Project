/* FR26: Bin Management page (bins.html), Administrator only.
Lists every bin (active and inactive) from GET /api/admin/bins and lets an administrator
add, edit, deactivate/reactivate and move bins. The server checks the role and every field
(server/index.js, server/validate.js); this page only makes it easy. */
(function () {
  "use strict";

  const $ = id => document.getElementById(id);
  const STREAM_LETTER = { Trash: "T", Recycling: "R", Organics: "O" };

  let bins = [];
  let mode = null; //"add" | "edit" | "move"
  let current = null; //the bin being edited or moved

  /* LOAD */

  async function load() {
    $("bins-status").textContent = "Loading bins…";
    try {
      const res = await window.api("/api/admin/bins", { cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Server error (${res.status}).`);
      bins = body.bins;
      const active = bins.filter(b => b.active).length;
      $("bins-status").textContent = `${active} active and ${bins.length - active} inactive bins.`;
      fillLists();
      render();
    } catch (err) {
      $("bins-status").textContent = err instanceof window.OfflineError
        ? "You're offline. Bin management needs a connection."
        : `Couldn't load bins: ${err.message}`;
    }
  }

  function unique(values) {
    return [...new Set(values.filter(Boolean))].sort();
  }

  function fillLists() {
    const options = (list, values) => list.replaceChildren(...values.map(v => new Option(v)));
    options($("account-list"), unique(bins.map(b => b.accountNumber)));
    options($("location-list"), unique(bins.map(b => b.location)));
    options($("container-list"), unique(bins.map(b => b.container)));

    const filter = $("filter-location");
    const chosen = filter.value;
    filter.replaceChildren(new Option("All buildings", ""), ...unique(bins.map(b => b.location)).map(l => new Option(l)));
    filter.value = chosen;
  }

  /* TABLE */

  function render() {
    const q = $("q").value.trim().toUpperCase();
    const location = $("filter-location").value;
    const stream = $("filter-stream").value;
    const status = $("filter-status").value;

    const shown = bins.filter(b =>
      (!q || [b.binId, b.accountNumber, b.location].some(v => String(v).toUpperCase().includes(q))) &&
      (!location || b.location === location) &&
      (!stream || b.wasteStream === stream) &&
      (!status || (status === "active") === b.active));

    $("bins-count").textContent = `Showing ${shown.length} of ${bins.length} bins.`;
    $("bins-body").replaceChildren(...shown.map(row));
    if (!shown.length) {
      const tr = document.createElement("tr");
      const td = cell("No bins match these filters.");
      td.colSpan = 7;
      tr.append(td);
      $("bins-body").append(tr);
    }
  }

  function row(b) {
    const tr = document.createElement("tr");
    if (!b.active) tr.className = "inactive";

    const id = document.createElement("strong");
    id.textContent = b.binId;
    const where = cell(b.location);
    const account = document.createElement("small");
    account.textContent = `Account ${b.accountNumber}`;
    where.append(document.createElement("br"), account);
    if (b.notes) {
      const notes = document.createElement("small");
      notes.className = "bin-notes";
      notes.textContent = b.notes;
      where.append(document.createElement("br"), notes);
    }

    const schedule = b.pickupsPerWeek ? `${b.pickupsPerWeek}x/week${b.serviceDays ? ` (${b.serviceDays})` : ""}` : "No schedule";
    const badge = document.createElement("span");
    badge.className = `badge ${b.active ? "good" : ""}`;
    badge.textContent = b.active ? "Active" : "Inactive";

    const actions = document.createElement("td");
    actions.className = "bin-actions";
    actions.append(button("Edit", () => openEditor("edit", b)));
    if (b.active) {
      actions.append(button("Move", () => openEditor("move", b)), button("Deactivate", () => setActive(b, false)));
    } else {
      actions.append(button("Reactivate", () => setActive(b, true)));
    }

    const first = document.createElement("td");
    first.append(id);
    tr.append(first, where, cell(b.wasteStream), cell(b.container), cell(schedule), wrapCell(badge), actions);
    return tr;
  }

  function cell(text) {
    const td = document.createElement("td");
    td.textContent = text;
    return td;
  }

  function wrapCell(node) {
    const td = document.createElement("td");
    td.append(node);
    return td;
  }

  function button(label, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "secondary-button";
    b.textContent = label;
    b.addEventListener("click", onClick);
    return b;
  }

  /* EDITOR: add, edit and move share one form */

  function openEditor(newMode, bin = null) {
    mode = newMode;
    current = bin;
    hideMessage();
    $("editor-error").hidden = true;
    $("bin-editor").querySelectorAll("[data-for]").forEach(f => { f.hidden = !f.dataset.for.split(" ").includes(mode); });

    const set = (id, v) => { $(id).value = v == null ? "" : v; };
    if (mode === "add") {
      $("editor-title").textContent = "Add a bin";
      $("editor-help").textContent = "Pick an account and the building fills in. The bin ID is given automatically (FR13: account-stream-number).";
      $("editor-save").textContent = "Add bin";
      $("f-account-label").textContent = "Account number";
      $("f-location-label").textContent = "Building or location";
      ["f-account", "f-location", "f-container", "f-pickups", "f-days", "f-notes"].forEach(id => set(id, ""));
      set("f-stream", "Trash");
    } else if (mode === "edit") {
      $("editor-title").textContent = `Edit ${bin.binId}`;
      $("editor-help").textContent = `${bin.wasteStream}, account ${bin.accountNumber}. The ID, account and stream can't change; to move the bin to another account, use Move.`;
      $("editor-save").textContent = "Save changes";
      $("f-location-label").textContent = "Building or location";
      set("f-location", bin.location);
      set("f-container", bin.container);
      set("f-pickups", bin.pickupsPerWeek);
      set("f-days", bin.serviceDays);
      set("f-notes", bin.notes);
    } else {
      $("editor-title").textContent = `Move ${bin.binId}`;
      $("editor-help").textContent = `Now at ${bin.location} (account ${bin.accountNumber}). Moving gives the bin a new ID at the new account and deactivates ${bin.binId}. Past records keep the old ID and building.`;
      $("editor-save").textContent = "Move bin";
      $("f-account-label").textContent = "New account number";
      $("f-location-label").textContent = "New building or location";
      set("f-account", "");
      set("f-location", "");
    }
    updatePreview();
    $("bin-editor").hidden = false;
    $("bin-editor").scrollIntoView({ behavior: "smooth", block: "start" });
    (mode === "edit" ? $("f-location") : $("f-account")).focus({ preventScroll: true });
  }

  function closeEditor() {
    $("bin-editor").hidden = true;
    mode = null;
    current = null;
  }

  //picking a known account fills in its building
  function onAccountInput() {
    const known = bins.find(b => b.accountNumber === $("f-account").value.trim());
    if (known && !$("f-location").value.trim()) $("f-location").value = known.location;
    updatePreview();
  }

  //same rule as nextBinId() in server/validate.js, so the admin sees the ID before saving
  function nextBinId(account, stream) {
    const prefix = `${account}-${STREAM_LETTER[stream]}`;
    let highest = 0;
    bins.forEach(b => {
      const rest = b.binId.startsWith(prefix) ? b.binId.slice(prefix.length) : "";
      if (/^\d+$/.test(rest)) highest = Math.max(highest, Number(rest));
    });
    return `${prefix}${highest + 1}`;
  }

  function updatePreview() {
    const account = $("f-account").value.trim();
    const preview = $("bin-id-preview");
    if (mode === "edit" || !/^\d{3,10}$/.test(account)) {
      preview.textContent = "";
      return;
    }
    const stream = mode === "move" ? current.wasteStream : $("f-stream").value;
    preview.textContent = `New bin ID: ${nextBinId(account, stream)}`;
  }

  async function onSave(event) {
    event.preventDefault();
    $("editor-error").hidden = true;
    const save = $("editor-save");
    save.disabled = true;

    const fields = {
      location: $("f-location").value,
      container: $("f-container").value,
      pickupsPerWeek: $("f-pickups").value,
      serviceDays: $("f-days").value,
      notes: $("f-notes").value
    };
    let url, method, payload;
    if (mode === "add") {
      url = "/api/admin/bins"; method = "POST";
      payload = { bin: { accountNumber: $("f-account").value, wasteStream: $("f-stream").value, ...fields } };
    } else if (mode === "edit") {
      url = `/api/admin/bins/${encodeURIComponent(current.binId)}`; method = "PUT";
      payload = { bin: fields };
    } else {
      url = `/api/admin/bins/${encodeURIComponent(current.binId)}/move`; method = "POST";
      payload = { accountNumber: $("f-account").value, location: $("f-location").value };
    }

    try {
      const res = await window.api(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Server error (${res.status}).`);

      const message = mode === "add" ? `Added ${body.bin.binId} at ${body.bin.location}.`
        : mode === "edit" ? `Saved ${body.bin.binId}.`
        : `Moved: ${body.newBin.binId} is now active at ${body.newBin.location}, and ${body.oldBin.binId} is inactive. Past records are unchanged.`;
      closeEditor();
      showMessage(message);
      await load();
    } catch (err) {
      $("editor-error").textContent = err instanceof window.OfflineError ? "You're offline. Try again when you're connected." : err.message;
      $("editor-error").hidden = false;
    } finally {
      save.disabled = false;
    }
  }

  async function setActive(bin, active) {
    const question = active
      ? `Reactivate ${bin.binId}? Drivers will see it in the survey again.`
      : `Deactivate ${bin.binId} at ${bin.location}? It will disappear from the survey and QR labels. Past records stay as they are.`;
    if (!window.confirm(question)) return;
    try {
      const res = await window.api(`/api/admin/bins/${encodeURIComponent(bin.binId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bin: { active } })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Server error (${res.status}).`);
      showMessage(`${bin.binId} is now ${active ? "active" : "inactive"}.`);
      await load();
    } catch (err) {
      showMessage(err instanceof window.OfflineError ? "You're offline. Try again when you're connected." : err.message, true);
    }
  }

  function showMessage(text, isError = false) {
    const box = $("bins-message");
    box.textContent = text;
    box.className = `notice${isError ? " critical" : ""}`;
    box.hidden = false;
  }

  function hideMessage() {
    $("bins-message").hidden = true;
  }

  /* START */

  $("add-bin").addEventListener("click", () => openEditor("add"));
  $("editor-cancel").addEventListener("click", closeEditor);
  $("bin-form").addEventListener("submit", onSave);
  $("f-account").addEventListener("input", onAccountInput);
  $("f-stream").addEventListener("change", updatePreview);
  ["q", "filter-location", "filter-stream", "filter-status"].forEach(id => $(id).addEventListener("input", render));

  window.authReady.then(load).catch(() => {});
})();
