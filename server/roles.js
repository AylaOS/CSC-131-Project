// FR3: one place that says what each role can see and do.
// The server enforces these rules on every /api route. /api/me sends them to the browser, and app.js uses them only to hide pages and buttons the role can't use.

const ROLES = {
  driver: {
    label: "Driver",
    pages: ["index", "survey"],
    canSubmit: true,
    canViewRecords: false,
    canExport: false,
    canManageBins: false
  },
  supervisor: {
    label: "Supervisor",
    pages: ["index", "survey", "dashboard", "reports", "map"],
    canSubmit: true,
    canViewRecords: true,
    canExport: false, //reports are view-only for supervisors
    canManageBins: false
  },
  oos_staff: {
    label: "OoS Staff",
    pages: ["index", "dashboard", "reports", "map"],
    canSubmit: false,
    canViewRecords: true,
    canExport: true,
    canManageBins: false
  },
  admin: {
    label: "Administrator",
    pages: ["index", "survey", "dashboard", "reports", "map", "bins"],
    canSubmit: true,
    canViewRecords: true,
    canExport: true,
    canManageBins: true //FR26: only administrators add, edit, deactivate and move bins
  }
};

const ROLE_NAMES = Object.keys(ROLES);

//role names that have a given permission, e.g. rolesWith("canExport") -> ["oos_staff", "admin"]
function rolesWith(permission) {
  return ROLE_NAMES.filter(name => ROLES[name][permission]);
}

module.exports = { ROLES, ROLE_NAMES, rolesWith };
