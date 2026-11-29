/* FR32: offline data entry.
Records (and their photos) that can't be sent right away are kept in this device's
IndexedDB "outbox" and uploaded automatically once a connection returns: when the
browser comes back online, every 30 seconds while records are waiting, and whenever
a page with this script opens. Each record carries an ID made here (clientRef), so the
server saves it only once even if it's sent twice.

Records only upload while the person who entered them is signed in on this device.
Needs app.js loaded first (window.api, window.authReady). */
(function () {
  "use strict";

  const DB_NAME = "wasteCollectionOffline";
  const STORE = "outbox";
  const RETRY_MS = 30000;

  let dbPromise = null;
  let syncing = false;
  let lastProblem = "";
  const listeners = new Set();

  function openDb() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        if (!("indexedDB" in window)) return reject(new Error("This browser can't store records offline."));
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "id" });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      dbPromise.catch(() => { dbPromise = null; });
    }
    return dbPromise;
  }

  async function run(mode, action) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req && req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("Storage was blocked."));
    });
  }

  const putEntry = entry => run("readwrite", s => s.put(entry));
  const deleteEntry = id => run("readwrite", s => s.delete(id));
  const allEntries = () => run("readonly", s => s.getAll());

  async function list(userId) {
    const entries = await allEntries();
    return entries.filter(e => e.userId === userId).sort((a, b) => a.savedAt.localeCompare(b.savedAt));
  }

  function newId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map(x => x.toString(16).padStart(2, "0")).join("");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  /* send one record now. Resolves with the server's reply; rejects with
     window.OfflineError when there's no connection. */
  async function send(record, photoBlobs, clientRef) {
    const photos = await Promise.all(photoBlobs.map(async blob => ({ data: await blobToBase64(blob) })));
    const res = await window.api("/api/collections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ record, photos, clientRef }),
      authRedirect: false
    });
    const body = await res.json().catch(() => ({}));
    return { res, body };
  }

  //keep a record on this device to upload later
  async function add({ id, userId, record, photos }) {
    const entry = {
      id: id || newId(),
      userId,
      record,
      photos: photos || [], //JPEG Blobs
      savedAt: new Date().toISOString(),
      status: "pending",
      error: ""
    };
    await putEntry(entry);
    //ask the browser not to clear this storage when space runs low
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    notify();
    return entry;
  }

  async function remove(id) {
    await deleteEntry(id);
    notify();
  }

  async function count(userId) {
    return (await list(userId)).length;
  }

  //upload everything waiting for the signed-in user, oldest first
  async function sync() {
    const user = window.currentUser;
    if (syncing || !user || !navigator.onLine) return;
    syncing = true;
    lastProblem = "";
    notify();
    let uploaded = 0;
    try {
      const waiting = (await list(user.id)).filter(e => e.status !== "failed");
      for (const entry of waiting) {
        let reply;
        try {
          reply = await send(entry.record, entry.photos, entry.id);
        } catch (err) {
          lastProblem = err instanceof window.OfflineError
            ? "Still offline. Will try again automatically."
            : "Sign in again to upload these records.";
          break;
        }
        const { res, body } = reply;
        if (res.ok) {
          await deleteEntry(entry.id);
          uploaded++;
          continue;
        }
        if (res.status === 401) {
          lastProblem = "Your session expired. Sign in again to upload these records.";
          break;
        }
        if (res.status >= 500) {
          lastProblem = "The server had a problem. Will try again automatically.";
          break;
        }
        //the server rejected this record (e.g. the bin was removed, or the date is too old): keep it so it can be reviewed
        entry.status = "failed";
        entry.error = body.error || `Rejected by the server (error ${res.status}).`;
        await putEntry(entry);
      }
    } catch (err) {
      lastProblem = `Couldn't read records saved on this device (${err.message}).`;
    } finally {
      syncing = false;
      notify();
      if (uploaded) window.dispatchEvent(new CustomEvent("outbox:uploaded", { detail: { count: uploaded } }));
    }
  }

  function onChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function notify() {
    listeners.forEach(fn => { try { fn(); } catch (err) { console.error(err); } });
    render();
  }

  /* PANEL: any page with <section id="outbox-panel"> shows what's waiting */

  async function render() {
    const panel = document.getElementById("outbox-panel");
    const user = window.currentUser;
    if (!panel || !user) return;

    let entries = [];
    try { entries = await list(user.id); } catch { entries = []; }
    panel.hidden = entries.length === 0;
    if (!entries.length) return panel.replaceChildren();

    const waiting = entries.filter(e => e.status !== "failed").length;
    const heading = document.createElement("h2");
    heading.textContent = `Saved on this device (${entries.length})`;

    const status = document.createElement("p");
    status.className = "panel-sub";
    status.setAttribute("role", "status");
    status.textContent = syncing ? "Uploading…"
      : !navigator.onLine ? "You're offline. These records will upload automatically when the connection returns."
      : lastProblem || (waiting ? "Waiting to upload." : "These records need attention.");

    const items = document.createElement("ul");
    items.className = "outbox-list";
    entries.forEach(entry => {
      const li = document.createElement("li");
      if (entry.status === "failed") li.className = "failed";
      const what = document.createElement("span");
      what.textContent = `${entry.record.date} ${entry.record.time} · Bin ${entry.record.binId}`;
      const state = document.createElement("small");
      state.textContent = entry.status === "failed" ? `Not uploaded: ${entry.error}` : "Waiting to upload";
      li.append(what, state);
      if (entry.status === "failed") {
        const del = document.createElement("button");
        del.type = "button";
        del.className = "secondary-button";
        del.textContent = "Remove";
        del.addEventListener("click", () => {
          if (window.confirm(`Remove the record for bin ${entry.record.binId}? It hasn't been saved to the server.`)) remove(entry.id);
        });
        li.append(del);
      }
      items.append(li);
    });

    const children = [heading, status, items];
    if (waiting && navigator.onLine && !syncing) {
      const now = document.createElement("button");
      now.type = "button";
      now.className = "primary-button";
      now.textContent = "Upload now";
      now.addEventListener("click", sync);
      children.push(now);
    }
    panel.replaceChildren(...children);
  }

  window.outbox = { add, remove, list, count, sync, send, onChange, newId };

  window.authReady.then(() => {
    render();
    sync();
  }).catch(() => {});
  window.addEventListener("online", sync);
  window.addEventListener("offline", render);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") sync(); });
  setInterval(() => { if (navigator.onLine) sync(); }, RETRY_MS);
})();
