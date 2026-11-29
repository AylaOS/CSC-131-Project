//check each submission to turn -> database row

const FULLNESS = [0, 25, 50, 75, 100];
const SERVICE = ["Yes", "Partial", "No"];
const YES_NO = ["Yes", "No"];
const MAX_TEXT = 1000;

//dropdown lists for the survey form (the form loads these from GET /api/options)
const OPTIONS = {
  wasteStreams: ["Trash", "Recycling", "Organics"],
  fullness: FULLNESS,
  serviceCompleted: SERVICE,
  serviceIssueReasons: ["Access blocked", "Bin locked or inaccessible", "Ran out of time", "Vehicle or equipment issue", "Other"],
  contaminationTypes: ["Food waste in recycling", "Liquids in container", "Mixed trash in recycling", "Mixed trash in organics", "Non-compostable item in organics", "Recyclables in trash", "Other"],
  maintenanceIssues: ["Broken or missing lid", "Cracked or leaking body", "Wheel damaged", "Graffiti or needs cleaning", "Other"]
};

class ValidationError extends Error {}

function text(value, max = MAX_TEXT) {
  return String(value ?? "").trim().slice(0, max);
}

function oneOf(value, allowed, field) {
  if (!allowed.includes(value)) throw new ValidationError(`"${field}" must be one of: ${allowed.join(", ")}`);
  return value;
}

//real calendar date only (rejects 2026-02-31 and 2026-13-45)
function checkDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (!match) throw new ValidationError("Date must be YYYY-MM-DD.");
  const [, y, m, d] = match.map(Number);
  const day = new Date(Date.UTC(y, m - 1, d));
  if (day.getUTCFullYear() !== y || day.getUTCMonth() !== m - 1 || day.getUTCDate() !== d) {
    throw new ValidationError("Date is not a real calendar date.");
  }
  return value;
}

//today's date in Sacramento as YYYY-MM-DD (the server itself may run in another time zone)
function todayOnCampus() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
}

//00:00 to 23:59, always returned as HH:MM
function checkTime(value) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || ""));
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) throw new ValidationError("Time must be HH:MM (00:00 to 23:59).");
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

//the form sends an array, the CSV import sends "a; b"
function list(value) {
  const items = Array.isArray(value) ? value : String(value ?? "").split(";");
  return [...new Set(items.map(s => text(s, 100)).filter(Boolean))];
}

//FR13: bin IDs are account-stream-number, e.g. 201003-T1 (account 201003, Trash, bin 1).
//The same rule is a check constraint on the bins table (supabase/schema.sql).
const STREAM_LETTER = { Trash: "T", Recycling: "R", Organics: "O" };
function checkBinId(binId, accountNumber, wasteStream) {
  const match = /^(\d+)-([TRO])(\d+)$/.exec(String(binId || ""));
  if (!match) throw new ValidationError("Bin ID must look like 201003-T1 (account-stream-number).");
  if (match[1] !== String(accountNumber)) throw new ValidationError("Bin ID must start with the bin's account number.");
  if (match[2] !== STREAM_LETTER[wasteStream]) throw new ValidationError("Bin ID's letter must match the waste stream (T, R or O).");
  return binId;
}

/* FR26: check what an administrator typed for a bin and turn it into bins-table columns.
   Only the keys that were sent are returned, so an edit can change one field at a time. */
function binFields(input) {
  const r = input || {};
  const out = {};
  if ("accountNumber" in r) {
    out.account_number = text(r.accountNumber, 20);
    if (!/^\d{3,10}$/.test(out.account_number)) throw new ValidationError("Account number must be 3 to 10 digits.");
  }
  if ("location" in r) {
    out.location = text(r.location, 120).toUpperCase();
    if (!out.location) throw new ValidationError("Building or location is required.");
  }
  if ("wasteStream" in r) out.waste_stream = oneOf(r.wasteStream, OPTIONS.wasteStreams, "wasteStream");
  if ("container" in r) {
    out.container_size = text(r.container, 40).toUpperCase();
    if (!out.container_size) throw new ValidationError("Container size is required.");
  }
  if ("pickupsPerWeek" in r) {
    const v = r.pickupsPerWeek;
    out.pickups_per_week = v === "" || v == null ? null : Number(v);
    if (out.pickups_per_week !== null && !(Number.isInteger(out.pickups_per_week) && out.pickups_per_week >= 0 && out.pickups_per_week <= 14)) {
      throw new ValidationError("Pickups per week must be a whole number from 0 to 14, or blank.");
    }
  }
  if ("serviceDays" in r) out.service_days = text(r.serviceDays, 40).toUpperCase() || null;
  if ("notes" in r) out.notes = text(r.notes, 500) || null;
  if ("active" in r) {
    if (typeof r.active !== "boolean") throw new ValidationError("\"active\" must be true or false.");
    out.active = r.active;
  }
  return out;
}

//next free bin ID for an account and stream, e.g. 201003-T3 when T1 and T2 exist (active or not)
function nextBinId(accountNumber, wasteStream, existingIds) {
  const prefix = `${accountNumber}-${STREAM_LETTER[wasteStream]}`;
  let highest = 0;
  for (const id of existingIds) {
    if (id.startsWith(prefix) && /^\d+$/.test(id.slice(prefix.length))) highest = Math.max(highest, Number(id.slice(prefix.length)));
  }
  return `${prefix}${highest + 1}`;
}

function buildCollectionRow(input, bin) {
  const r = input || {};

  const driverName = text(r.driverName, 100);
  if (!driverName) throw new ValidationError("Driver name is required.");

  const date = checkDate(r.date);
  const time = checkTime(r.time);

  //FR11: no more than 30 days in the past or one day in the future, counted in calendar days on campus
  const daysAhead = (Date.parse(date) - Date.parse(todayOnCampus())) / 86400000;
  if (daysAhead > 1 || daysAhead < -30) throw new ValidationError("Date must be within the last 30 days and no more than one day ahead.");

  const service = oneOf(r.serviceCompleted, SERVICE, "serviceCompleted");
  const fullness = r.fullness === "" || r.fullness == null ? null : Number(r.fullness);
  if (fullness !== null) oneOf(fullness, FULLNESS, "fullness");
  if (fullness === null && service !== "No") throw new ValidationError("Fullness is required when the bin was serviced.");

  const serviceIssue = service === "Yes" ? "" : text(r.serviceIssueReason, 200);
  if (service !== "Yes" && !serviceIssue) throw new ValidationError("Give a reason when service was partial or not completed.");

  const contamination = oneOf(r.contamination, YES_NO, "contamination") === "Yes";
  const contaminationTypes = contamination ? list(r.contaminationTypes ?? r.contaminationType).slice(0, 10) : [];
  if (contamination && !contaminationTypes.length) throw new ValidationError("Pick at least one contamination type.");

  const damaged = oneOf(r.damaged, YES_NO, "damaged") === "Yes";
  const maintenanceIssue = damaged ? text(r.maintenanceIssue ?? r.maintenanceNotes, 200) : "";
  if (damaged && !maintenanceIssue) throw new ValidationError("Pick the maintenance issue for the damaged bin.");

  return {
    driver_name: driverName,
    collected_date: date,
    collected_time: time,
    bin_id: bin.bin_id,
    account_number: bin.account_number,
    location: bin.location,
    waste_stream: bin.waste_stream,
    container_size: bin.container_size,
    fullness: fullness,
    service_completed: service,
    service_issue: serviceIssue || null,
    overflow: oneOf(r.overflow, YES_NO, "overflow") === "Yes",
    contamination: contamination,
    contamination_types: contaminationTypes,
    damaged: damaged,
    maintenance_issue: maintenanceIssue || null,
    comments: text(r.comments ?? r.notes) || null,
    photo_paths: []
  };
}

module.exports = { checkBinId, binFields, nextBinId, buildCollectionRow, ValidationError, OPTIONS };