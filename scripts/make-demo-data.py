"""Builds data/demo_collections.csv: six weeks of pickups (Oct 19 - Nov 30, 2026) that show
off the dashboard, reports, map and alerts. Load it with:  npm run seed -- --demo

Scenarios (see SCENARIOS below):
  * two bins that keep overflowing        -> FR27 alerts, "frequently full", "more pickups"
  * underused FM Trailers bins            -> "fewer pickups", FR30 fuel/carbon on low-fill pickups
  * contamination hotspots                -> contamination charts and rates
  * damaged bins and missed services      -> work requests (FR28)
  * game-day spikes at the stadium        -> event overflow that doesn't trigger an alert
  * a bin upgraded from 2YD to 3YD        -> old records keep the old size (FR26)
  * Veterans Day + Thanksgiving closures  -> gaps and low fill in the date charts
  * five drivers on separate routes       -> driver filter
Run again to rebuild; the output is the same every time (fixed random seed)."""

import csv, random, datetime as dt
from pathlib import Path

random.seed(131)
ROOT = Path(__file__).resolve().parent.parent
BINS = {r["Bin ID"]: r for r in csv.DictReader(open(ROOT / "data" / "bins.csv", newline=""))}

START, END = dt.date(2026, 10, 19), dt.date(2026, 11, 30)
CLOSED = {dt.date(2026, 11, 11), dt.date(2026, 11, 26), dt.date(2026, 11, 27)}  # Veterans Day, Thanksgiving
BREAK = {dt.date(2026, 11, 23), dt.date(2026, 11, 24), dt.date(2026, 11, 25)}   # students away
GAME_DAYS = [dt.date(2026, 10, 24), dt.date(2026, 11, 7), dt.date(2026, 11, 21)]  # home games (Saturdays)
DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"]

def service_days(text):
    text = (text or "").upper()
    if "-" in text:
        a, b = text.split("-")
        return set(DAYS[DAYS.index(a):DAYS.index(b) + 1])
    return set(t for t in text.split("/") if t)

# route -> (driver, start time, bins in order)
ROUTES = {
    "housing":  ("Priya Patel", "05:30", ["201036-T1", "201036-R1", "201035-T1", "201035-R1", "201028-T1", "201028-R1",
                                         "201030-T1", "201030-R1", "201032-T1", "201032-R1", "202442-T1", "202442-R1"]),
    "academic": ("Marcus Alvarez", "06:00", ["201024-T1", "201024-T2", "201024-R1", "201026-T1", "201026-R1", "201018-T1",
                                            "201018-R1", "201027-T1", "201027-R1", "201022-T1", "201022-R1", "201025-T1",
                                            "201025-R1", "201005-T1", "201005-R1", "201003-T1", "201009-T1", "202475-R1",
                                            "202473-R1", "201007-T1"]),
    "union":    ("Jasmine Chen", "06:15", ["202433-T1", "202433-R1", "202433-R2", "202251-R1", "202252-T1", "202432-T1",
                                          "202440-R1", "202469-R1", "204622-T1"]),
    "fm":       ("David Ortiz", "07:00", ["201046-T1", "201046-T2", "201046-T3", "201020-T1", "201020-R1"]),
    "organics": ("Kevin Nguyen", "05:45", ["201036-O1", "201028-O1", "202251-O1", "202440-O1", "202469-O1", "201744-O1",
                                          "202253-O1", "201046-O1", "201046-O2", "201046-O3", "201006-O1"]),
}
EVENT_BINS = ["206804-T1", "206804-R1", "204885-T1", "204885-R1", "204885-O1", "204885-O2"]

HOUSING = {"201036", "201035", "201028", "201030", "201032", "202442"}
CONTAM_TYPES = {
    "Recycling": ["Food waste in recycling", "Liquids in container", "Mixed trash in recycling"],
    "Organics": ["Mixed trash in organics", "Non-compostable item in organics"],
    "Trash": ["Recyclables in trash"],
}

def pick(weights):
    """weights: {fullness: weight}"""
    return random.choices(list(weights), list(weights.values()))[0]

NORMAL = {25: 2, 50: 5, 75: 5, 100: 0.35}

def base_record(bin_id, day, driver, time):
    b = BINS[bin_id]
    return {
        "Driver/Employee Name": driver, "Date": day.isoformat(), "Time": time,
        "Building/Location": b["Location"], "Account #": b["Account #"], "Bin ID": bin_id,
        "Waste Stream": b["Waste Stream"], "Container Type/Size": b["Container Size"],
        "Fullness Level (%)": "", "Contamination Observed": "No", "Contamination Type": "",
        "Service Completed": "Yes", "Overflow/Material Outside Bin": "No",
        "Damaged Bin/Maintenance Issue": "No", "Maintenance Notes": "", "Additional Comments": "",
        "Service Issue Reason": "",
    }

def fill(rec, bin_id, day):
    """Fullness, overflow and contamination for one pickup, by scenario."""
    stream = rec["Waste Stream"]
    weights = dict(NORMAL)
    overflow_chance = 0.15
    contam_chance = 0.04
    days_left = (END - day).days

    if bin_id == "202433-T1":                       # Dining Commons trash: always full -> alert
        weights, overflow_chance = {75: 1, 100: 8}, 0.9
        if random.random() < 0.3: rec["Additional Comments"] = "Bags stacked beside the bin again."
    elif bin_id == "202251-R1":                     # Union recycling: gets worse at semester end -> alert
        if days_left <= 14:
            weights, overflow_chance = {75: 1, 100: 5}, 0.75
            if random.random() < 0.3: rec["Additional Comments"] = "Cardboard piling up, end-of-semester move-out."
    elif bin_id.startswith("201046-") or bin_id == "201007-T1":  # FM Trailers / Art lab: underused
        weights, overflow_chance = {0: 3, 25: 6, 50: 1}, 0
    elif bin_id in ("202433-R1", "202433-R2"):      # Dining Commons recycling: contamination hotspot
        contam_chance = 0.45
    elif bin_id in ("201036-O1", "201028-O1"):      # residence hall organics: trash mixed in
        contam_chance = 0.35
    elif bin_id == "201035-R1":
        contam_chance = 0.25
    elif bin_id == "201018-T1":                     # Mariposa: 2YD overflowing, upgraded Nov 2 to 3YD
        if day < dt.date(2026, 11, 2):
            rec["Container Type/Size"] = "2YD"
            weights, overflow_chance = {75: 1, 100: 4}, 0.6
        elif day < dt.date(2026, 11, 4):
            rec["Additional Comments"] = "New 3YD container in place."
            weights = {50: 1}

    #dining trash stays full over break (staff meals, catering), so it keeps its alert
    if day in BREAK and bin_id != "202433-T1" and (rec["Account #"] in HOUSING or rec["Account #"] in ("202433", "202251", "202252")):
        weights, overflow_chance = {0: 2, 25: 4, 50: 1}, 0   # Thanksgiving week: students away

    rec["Fullness Level (%)"] = str(pick(weights))
    if rec["Fullness Level (%)"] == "100" and random.random() < overflow_chance:
        rec["Overflow/Material Outside Bin"] = "Yes"
    if random.random() < contam_chance:
        rec["Contamination Observed"] = "Yes"
        kinds = CONTAM_TYPES[stream]
        rec["Contamination Type"] = ";".join(random.sample(kinds, k=min(len(kinds), random.choice([1, 1, 2]))))

def special(rec, bin_id, day):
    """One-off events: damage, access problems, breakdowns. Returns False to skip the pickup."""
    d = day.isoformat()
    damage = {
        ("201024-T2", "2026-11-20"): ("Broken or missing lid", "Lid hinge snapped; lid is on the ground."),
        ("201024-T2", "2026-11-24"): ("Broken or missing lid", "Still no lid. Rain getting in."),
        ("201744-O1", "2026-11-17"): ("Wheel damaged", "Front wheel cracked, hard to roll to the truck."),
        ("202469-R1", "2026-11-18"): ("Graffiti or needs cleaning", "Graffiti on both sides."),
        ("201027-T1", "2026-10-30"): ("Cracked or leaking body", "Leaking from a crack near the base."),
    }
    if (bin_id, d) in damage:
        rec["Damaged Bin/Maintenance Issue"] = "Yes"
        rec["Maintenance Notes"], rec["Additional Comments"] = damage[(bin_id, d)]

    # Union east dock: delivery trucks block the recycling on some Mondays
    if bin_id == "202440-R1" and d in ("2026-10-26", "2026-11-09", "2026-11-16", "2026-11-30"):
        rec["Service Completed"] = "No" if d != "2026-11-16" else "Partial"
        rec["Service Issue Reason"] = "Access blocked"
        rec["Additional Comments"] = "Delivery truck parked in front of the bin."
        if rec["Service Completed"] == "No":
            rec["Fullness Level (%)"], rec["Overflow/Material Outside Bin"] = "", "No"
            rec["Contamination Observed"], rec["Contamination Type"] = "No", ""
    # Public Safety: gate locked twice
    if bin_id == "201020-T1" and d in ("2026-11-03", "2026-11-17"):
        rec.update({"Service Completed": "No", "Service Issue Reason": "Bin locked or inaccessible", "Fullness Level (%)": "",
                    "Overflow/Material Outside Bin": "No", "Additional Comments": "Gate locked, no one on site to open it."})
    # Nov 10: organics truck broke down partway through the route
    if d == "2026-11-10" and rec["Driver/Employee Name"] == "Kevin Nguyen" and bin_id in ("202469-O1", "201744-O1", "202253-O1",
                                                                                        "201046-O1", "201046-O2", "201046-O3"):
        rec.update({"Service Completed": "No" if bin_id.startswith("201046") else "Partial",
                    "Service Issue Reason": "Vehicle or equipment issue",
                    "Additional Comments": "Hydraulic issue on the truck; route finished by the backup truck." if not bin_id.startswith("201046") else "Truck down; not serviced today."})
        if rec["Service Completed"] == "No":
            rec["Fullness Level (%)"], rec["Overflow/Material Outside Bin"] = "", "No"
    # Day before break: ran out of time on the academic route
    if d == "2026-11-25" and bin_id in ("202473-R1", "201007-T1"):
        rec.update({"Service Completed": "No", "Service Issue Reason": "Ran out of time", "Fullness Level (%)": "",
                    "Overflow/Material Outside Bin": "No", "Additional Comments": "Short day before the holiday."})
    return True

def add_minutes(hhmm, minutes):
    h, m = map(int, hhmm.split(":"))
    t = h * 60 + m + minutes
    return f"{t // 60:02d}:{t % 60:02d}"

rows = []
day = START
while day <= END:
    if day not in CLOSED:
        weekday = DAYS[day.weekday()]
        for route, (driver, start, bins) in ROUTES.items():
            time = start
            for bin_id in bins:
                if weekday not in service_days(BINS[bin_id]["Service Days"]):
                    continue
                if bin_id == "201006-O1" and day < dt.date(2026, 11, 24):
                    continue  # Arboretum organics: new pickup, only a couple of readings so far
                if day == END and time > "11:30":
                    continue  # demo is at noon on Nov 30: only this morning's pickups so far
                rec = base_record(bin_id, day, driver, time)
                fill(rec, bin_id, day)
                special(rec, bin_id, day)
                rows.append(rec)
                time = add_minutes(time, random.randint(7, 15))
    # Sunday morning after a home game: stadium and tailgating cleanup
    if day - dt.timedelta(days=1) in GAME_DAYS:
        time = "07:00"
        for bin_id in EVENT_BINS:
            rec = base_record(bin_id, day, "David Ortiz", time)
            rec["Fullness Level (%)"] = "100"
            rec["Overflow/Material Outside Bin"] = "Yes" if bin_id.endswith(("T1", "R1")) else "No"
            if bin_id.startswith("204885") and random.random() < 0.6:
                kinds = CONTAM_TYPES[rec["Waste Stream"]]
                rec["Contamination Observed"], rec["Contamination Type"] = "Yes", random.choice(kinds)
            rec["Additional Comments"] = "Home game cleanup."
            rows.append(rec)
            time = add_minutes(time, random.randint(8, 14))
    day += dt.timedelta(days=1)

rows.sort(key=lambda r: (r["Date"], r["Time"]))
fields = ["Record ID", "Driver/Employee Name", "Date", "Time", "Building/Location", "Account #", "Bin ID", "Waste Stream",
          "Container Type/Size", "Fullness Level (%)", "Photo Taken", "Photo URL", "Contamination Observed", "Contamination Type",
          "Service Completed", "Overflow/Material Outside Bin", "Damaged Bin/Maintenance Issue", "Maintenance Notes",
          "Additional Comments", "Service Issue Reason", "Submitted At"]
with open(ROOT / "data" / "demo_collections.csv", "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=fields)
    w.writeheader()
    for i, r in enumerate(rows, 1):
        w.writerow({"Record ID": f"DEMO-{i:04d}", "Photo Taken": "No", "Photo URL": "", "Submitted At": "", **r})
print(f"{len(rows)} records -> data/demo_collections.csv")
