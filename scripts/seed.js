//npm run seed                    bin registry from data/bins.csv
//npm run seed -- --sample        imports data/sample_collections.csv (demo pickups)
//npm run seed -- --demo          imports data/demo_collections.csv (demo scenarios, Oct 19 - Nov 30, 2026)
//npm run seed -- --demo --shift-to-today   same, with every date moved so the last day is today
//(data/demo_collections.csv is made by scripts/make-demo-data.py)

require("dotenv").config({ quiet: true });
const path = require("path");
const store = require("../server/store");
const readCsv = require("./csv");
const { checkBinId } = require("../server/validate");

const args = process.argv.slice(2);
const DATA = path.join(__dirname, "..", "data");

async function main() {
  console.log(`Storage: ${store.kind}`);

  const bins = readCsv(path.join(DATA, "bins.csv")).map(r => ({
    bin_id: r["Bin ID"],
    account_number: r["Account #"],
    location: r["Location"],
    waste_stream: r["Waste Stream"],
    container_size: r["Container Size"],
    pickups_per_week: r["Pickups Per Week"] ? Number(r["Pickups Per Week"]) : null,
    service_days: r["Service Days"] || null,
    notes: r["Notes"] || null,
    active: true
  }));
  //FR13: stop before saving anything if a bin ID isn't account-stream-number
  for (const b of bins) {
    try {
      checkBinId(b.bin_id, b.account_number, b.waste_stream);
    } catch (err) {
      throw new Error(`bins.csv: ${b.bin_id}: ${err.message}`);
    }
  }
  await store.upsertBins(bins);
  console.log(`Bins: ${bins.length} loaded`);

  const file = args.includes("--demo") ? "demo_collections.csv" : args.includes("--sample") ? "sample_collections.csv" : null;
  if (file) {
    let csvRows = readCsv(path.join(DATA, file));
    if (args.includes("--shift-to-today")) csvRows = shiftToToday(csvRows);
    const rows = csvRows.map(r => ({
      driver_name: r["Driver/Employee Name"],
      collected_date: r["Date"],
      collected_time: r["Time"].padStart(5, "0"),
      bin_id: r["Bin ID"],
      account_number: r["Account #"],
      location: r["Building/Location"],
      waste_stream: r["Waste Stream"],
      container_size: r["Container Type/Size"],
      fullness: r["Fullness Level (%)"] === "" ? null : Number(r["Fullness Level (%)"]),
      service_completed: r["Service Completed"],
      service_issue: r["Service Issue Reason"] || null,
      overflow: r["Overflow/Material Outside Bin"] === "Yes",
      contamination: r["Contamination Observed"] === "Yes",
      contamination_types: r["Contamination Type"] ? r["Contamination Type"].split(";").map(s => s.trim()) : [],
      damaged: r["Damaged Bin/Maintenance Issue"] === "Yes",
      maintenance_issue: r["Maintenance Notes"] || null,
      comments: r["Additional Comments"] || null,
      photo_paths: []
    }));
    await store.insertCollections(rows);
    console.log(`${file}: ${rows.length} collections imported (${rows[0].collected_date} to ${rows.at(-1).collected_date})`);
  }
}

//move every date by the same number of days so the latest one is today (Sacramento time)
function shiftToToday(rows) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
  const last = rows.reduce((max, r) => (r["Date"] > max ? r["Date"] : max), "");
  const offset = Date.parse(today) - Date.parse(last);
  return rows.map(r => ({ ...r, Date: new Date(Date.parse(r["Date"]) + offset).toISOString().slice(0, 10) }));
}

main().catch(err => {
  console.error(err.message);
  process.exit(1);
});