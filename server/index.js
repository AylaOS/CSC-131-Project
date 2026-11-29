// Waste Collection Survey — Node.js backend

require("dotenv").config({ quiet: true });

const path = require("path");
const crypto = require("crypto");
const express = require("express");
const helmet = require("helmet");

const store = require("./store");
const { buildCollectionRow, ValidationError, OPTIONS } = require("./validate");
const { requireRole, AuthError } = require("./auth");
const { rolesWith } = require("./roles");

const app = express();
const PORT = process.env.PORT || 3000;
const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 2 * 1024 * 1024; //after the browser's compression, photos are 200 KB

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      //Google Maps entries follow Google's CSP guide for the Maps JavaScript API (collections map.html)
      "script-src": ["'self'", "https://esm.sh", "https://cdn.jsdelivr.net", "https://cdnjs.cloudflare.com",
        "https://*.googleapis.com", "https://*.gstatic.com", "https://*.google.com", "https://*.ggpht.com", "https://*.googleusercontent.com", "blob:", "'unsafe-eval'"],
      "connect-src": ["'self'", "https://*.supabase.co", "wss://*.supabase.co", "https://esm.sh", "https://cdn.jsdelivr.net",
        "https://*.googleapis.com", "https://*.google.com", "https://*.gstatic.com", "data:", "blob:"],
      "img-src": ["'self'", "data:", "blob:", "https://*.supabase.co",
        "https://*.googleapis.com", "https://*.gstatic.com", "https://*.google.com", "https://*.googleusercontent.com"],
      "frame-src": ["https://*.google.com"],
      "worker-src": ["'self'", "blob:"], //'self' lets the offline service worker (sw.js) register
      //so site still works over http://localhost.
      "upgrade-insecure-requests": process.env.NODE_ENV === "production" ? [] : null
    }
  }
}));

app.use(express.json({ limit: "8mb" })); //room for 3 photos

/* ACCESS RULES (FR3, see server/roles.js): every /api route needs a logged-in, active user.
   Submitting pickups: Driver, Supervisor, Administrator.
   Viewing all records (dashboard, reports, history, map): Supervisor, OoS Staff, Administrator. */
const anyUser = requireRole();
const canSubmit = requireRole(...rolesWith("canSubmit"));
const canViewRecords = requireRole(...rolesWith("canViewRecords"));

//FR32: each record gets a random ID in the browser, so a record sent twice is only saved once
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* CURRENT USER: the front end uses this to show the name/role and decide which pages to show */
app.get("/api/me", anyUser, (req, res) => res.json({ user: req.user }));

/* FORM OPTIONS (same lists validate.js checks against) */

app.get("/api/options", anyUser, (req, res) => res.json(OPTIONS));

/* BINS */

app.get("/api/bins", anyUser, wrap(async (req, res) => {
  const bins = await store.listBins();
  res.json({ bins: bins.map(binForClient) });
}));

/* COLLECTIONS */

app.post("/api/collections", canSubmit, wrap(async (req, res) => {
  const { record, photos, clientRef } = req.body || {};
  //the driver name comes from the logged-in account, not from what the browser sent
  if (record) record.driverName = req.user.name;

  if (clientRef != null && !UUID.test(String(clientRef))) throw new ValidationError("Invalid record reference.");
  if (clientRef) {
    //already saved (e.g. the connection dropped before the browser got the reply)
    const existing = await store.findCollectionByClientRef(String(clientRef));
    if (existing) return res.status(200).json({ ok: true, recordId: recordId(existing.id), duplicate: true });
  }

  const bin = record && (await store.getBin(String(record.binId || "")));
  if (!bin) throw new ValidationError("Unknown bin ID.");

  const row = buildCollectionRow(record, bin);
  row.submitted_by = req.user.id;
  if (clientRef) row.client_ref = String(clientRef).toLowerCase();

  const images = (Array.isArray(photos) ? photos : []).slice(0, MAX_PHOTOS).map((p, i) => {
    const buffer = Buffer.from(String(p.data || ""), "base64");
    if (!buffer.length || buffer.length > MAX_PHOTO_BYTES) throw new ValidationError(`Photo ${i + 1} is empty or too large.`);
    if (!(buffer[0] === 0xff && buffer[1] === 0xd8)) throw new ValidationError(`Photo ${i + 1} isn't a JPEG image.`);
    return buffer;
  });

  for (const buffer of images) {
    const photoPath = `${row.collected_date}/${bin.bin_id}/${crypto.randomUUID()}.jpg`;
    row.photo_paths.push(await store.savePhoto(photoPath, buffer, "image/jpeg"));
  }

  const id = await store.insertCollection(row);
  res.status(201).json({ ok: true, recordId: recordId(id) });
}));

app.get("/api/collections", canViewRecords, wrap(async (req, res) => {
  const rows = await store.listCollections();
  const urls = await store.photoUrls(rows.flatMap(r => r.photo_paths || []));
  res.json({ records: rows.map(r => collectionForClient(r, urls)) });
}));

/* FR27: alert managers (Supervisor, OoS Staff, Administrator) about bins that keep overflowing:
   OVERFLOW_ALERT_COUNT or more overflow reports within the last OVERFLOW_ALERT_DAYS days. */
const OVERFLOW_ALERT_DAYS = 14;
const OVERFLOW_ALERT_COUNT = 3;

app.get("/api/alerts", canViewRecords, wrap(async (req, res) => {
  const since = new Date(Date.now() - OVERFLOW_ALERT_DAYS * 86400000).toISOString().slice(0, 10);
  const [rows, bins] = await Promise.all([store.listCollections({ from: since }), store.listBins()]);
  const active = new Map(bins.map(b => [b.bin_id, b]));

  const byBin = new Map();
  for (const r of rows) {
    if (!r.overflow || !active.has(r.bin_id)) continue; //deactivated bins don't need an alert
    const when = `${String(r.collected_date).slice(0, 10)} ${r.collected_time}`;
    const entry = byBin.get(r.bin_id) || { count: 0, last: "" };
    entry.count++;
    if (when > entry.last) entry.last = when;
    byBin.set(r.bin_id, entry);
  }

  const alerts = [...byBin]
    .filter(([, e]) => e.count >= OVERFLOW_ALERT_COUNT)
    .map(([binId, e]) => {
      const bin = active.get(binId);
      return { binId, location: bin.location, wasteStream: bin.waste_stream, overflowCount: e.count, lastOverflow: e.last };
    })
    .sort((a, b) => b.overflowCount - a.overflowCount || b.lastOverflow.localeCompare(a.lastOverflow));

  res.json({ alerts, days: OVERFLOW_ALERT_DAYS, threshold: OVERFLOW_ALERT_COUNT });
}));

app.use("/api", (req, res) => res.status(404).json({ error: "Not found." }));

//Updated the host redirection page to CSC-131-Project/public/loginAndSignIn
app.get("/", (req, res) => res.redirect("/loginAndSignIn/login.html"));
app.use(express.static(path.join(__dirname, "..", "public")));

app.use((err, req, res, next) => {
  if (err instanceof AuthError) return res.status(err.status).json({ error: err.message });
  if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
  if (err.type === "entity.too.large") return res.status(413).json({ error: "Upload is too large." });
  console.error(err);
  res.status(500).json({ error: "Something went wrong on the server. Try again." });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT} (storage: ${store.kind})`);
});

function wrap(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function recordId(id) {
  return `WC-${String(id).padStart(5, "0")}`;
}

function binForClient(b) {
  return {
    binId: b.bin_id,
    accountNumber: b.account_number,
    location: b.location,
    wasteStream: b.waste_stream,
    container: b.container_size,
    pickupsPerWeek: b.pickups_per_week == null ? "" : String(b.pickups_per_week),
    serviceDays: b.service_days || ""
  };
}

function collectionForClient(r, urls) {
  return {
    recordId: recordId(r.id),
    driverName: r.driver_name,
    date: String(r.collected_date).slice(0, 10),
    time: r.collected_time,
    location: r.location || "",
    accountNumber: r.account_number || "",
    binId: r.bin_id,
    wasteStream: r.waste_stream || "",
    container: r.container_size || "",
    fullness: r.fullness,
    serviceCompleted: r.service_completed,
    serviceIssue: r.service_issue || "",
    overflow: Boolean(r.overflow),
    contamination: Boolean(r.contamination),
    contaminationTypes: r.contamination_types || [],
    damaged: Boolean(r.damaged),
    maintenanceIssue: r.maintenance_issue || "",
    comments: r.comments || "",
    photos: (r.photo_paths || []).map(p => urls[p]).filter(Boolean)
  };
}