/* FR27: overflow alerts for managers (Supervisor, OoS Staff, Administrator).
Any page with <section id="alerts-panel"> shows bins that keep overflowing, from GET /api/alerts.
Checks again every 5 minutes while the page is open. Needs app.js loaded first. */
(function () {
  "use strict";

  const panel = document.getElementById("alerts-panel");
  if (!panel) return;
  const REFRESH_MS = 5 * 60 * 1000;

  async function load() {
    let data;
    try {
      const res = await window.api("/api/alerts", { cache: "no-store", authRedirect: false });
      if (!res.ok) return;
      data = await res.json();
    } catch {
      return; //offline: keep whatever is showing
    }
    render(data);
  }

  function render({ alerts = [], days, threshold }) {
    panel.hidden = alerts.length === 0;
    if (!alerts.length) return panel.replaceChildren();

    const heading = document.createElement("h2");
    heading.textContent = alerts.length === 1 ? "1 bin keeps overflowing" : `${alerts.length} bins keep overflowing`;

    const sub = document.createElement("p");
    sub.className = "panel-sub";
    sub.textContent = `Overflow reported ${threshold} or more times in the last ${days} days. Consider more pickups or a larger container.`;

    const list = document.createElement("ul");
    list.className = "alert-list";
    alerts.forEach(a => {
      const li = document.createElement("li");
      const what = document.createElement("strong");
      what.textContent = `${a.binId}`;
      const where = document.createElement("span");
      where.textContent = `${a.location} · ${a.wasteStream}`;
      const count = document.createElement("small");
      count.textContent = `${a.overflowCount} overflows · last ${a.lastOverflow}`;
      li.append(what, where, count);
      list.append(li);
    });

    panel.replaceChildren(heading, sub, list);
  }

  window.authReady.then(user => {
    if (!user.canViewRecords) return; //drivers don't get alerts
    load();
    setInterval(load, REFRESH_MS);
  }).catch(() => {});
})();
