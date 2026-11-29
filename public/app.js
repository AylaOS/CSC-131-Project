/* Login session, roles and navigation, shared by every page except the login pages.
This only controls what the browser shows. The real access check happens on
the server (server/auth.js + server/roles.js), so editing this file can't unlock any data.

FR3: which pages each role sees comes from the server (/api/me -> user.pages).
FR32: the last account check is kept on this device so the survey still opens offline,
and a service worker (sw.js) keeps a copy of the pages for offline use. */
(function () {
  "use strict";

  const SUPABASE_URL = "https://xwzjokwjhadsliuoufpu.supabase.co";
  const SUPABASE_KEY = "sb_publishable_1cdPK9k5b5eTuXDQ27Qg5g_3sit3svN";
  const LOGIN_PAGE = "/loginAndSignIn/login.html";
  const USER_KEY = "wasteCollectionUser";

  document.documentElement.classList.add("auth-pending");

  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

  //thrown by window.api when the server can't be reached (no connection)
  class OfflineError extends Error {
    constructor() {
      super("No connection to the server.");
      this.name = "OfflineError";
    }
  }
  window.OfflineError = OfflineError;
  window.offlineMode = false;

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js").catch(err => console.warn("Offline support unavailable:", err));
    });
  }

  function goToLogin() {
    window.location.replace(LOGIN_PAGE);
  }

  function looksOffline(error) {
    return !navigator.onLine || (error && (error.name === "AuthRetryableFetchError" || error.status === 0));
  }

  async function getSession() {
    try {
      const { data, error } = await client.auth.getSession();
      return { session: data ? data.session : null, error };
    } catch (error) {
      return { session: null, error };
    }
  }

  /* fetch with the login token. options.authRedirect = false keeps the page open on 401
     (used by the background upload of offline records). */
  window.api = async function (url, options = {}) {
    const { authRedirect = true, ...fetchOptions } = options;
    const { session, error } = await getSession();
    if (!session) {
      //an expired token can't be refreshed offline; that isn't the same as being logged out
      if (error && looksOffline(error)) throw new OfflineError();
      if (authRedirect) goToLogin();
      throw new Error("Not logged in.");
    }
    const headers = { ...(fetchOptions.headers || {}), Authorization: `Bearer ${session.access_token}` };
    let res;
    try {
      res = await fetch(url, { ...fetchOptions, headers });
    } catch {
      throw new OfflineError(); //fetch only rejects when the request couldn't be sent
    }
    if (res.status === 401 && authRedirect) goToLogin();
    return res;
  };

  window.authReady = (async () => {
    let res;
    try {
      res = await window.api("/api/me");
    } catch (err) {
      if (err instanceof OfflineError) {
        const cached = readCachedUser();
        if (cached) {
          window.offlineMode = true;
          applyUser(cached);
          return cached;
        }
        showBlocked("You're offline, and this device hasn't signed in while online yet. Connect once, then offline entry will work here.");
      }
      throw err;
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      showBlocked(body.error || `Couldn't check your account (error ${res.status}).`);
      throw new Error(body.error || "Account check failed.");
    }
    saveCachedUser(body.user);
    applyUser(body.user);
    return body.user;
  })();
  window.authReady.catch(() => {});

  function applyUser(user) {
    window.currentUser = user;
    const allowed = user.pages || [];
    const page = document.body.dataset.page;
    if (page && !allowed.includes(page)) {
      window.location.replace("/index.html");
      return;
    }

    document.querySelectorAll("[data-page-link]").forEach(link => {
      link.hidden = !allowed.includes(link.dataset.pageLink);
    });
    document.querySelectorAll("[data-role-label]").forEach(el => { el.textContent = user.roleLabel || user.role; });
    document.querySelectorAll("[data-user-name]").forEach(el => { el.textContent = user.name; });

    document.documentElement.classList.remove("auth-pending");
  }

  function showBlocked(message) {
    const main = document.querySelector("main");
    if (main) {
      const box = document.createElement("section");
      box.className = "panel";
      const p = document.createElement("p");
      p.textContent = message;
      box.append(p);
      main.replaceChildren(box);
    }
    document.querySelectorAll("[data-page-link]").forEach(link => { link.hidden = link.dataset.pageLink !== "index"; });
    document.documentElement.classList.remove("auth-pending");
  }

  function readCachedUser() {
    try {
      const user = JSON.parse(localStorage.getItem(USER_KEY) || "null");
      return user && user.id && Array.isArray(user.pages) ? user : null;
    } catch {
      return null;
    }
  }

  function saveCachedUser(user) {
    try { localStorage.setItem(USER_KEY, JSON.stringify(user)); } catch { /* storage full or blocked */ }
  }

  function clearCachedUser() {
    try { localStorage.removeItem(USER_KEY); } catch { /* ignore */ }
  }

  async function logOut() {
    //records saved offline only upload while their owner is signed in
    if (window.outbox && window.currentUser) {
      const waiting = await window.outbox.count(window.currentUser.id).catch(() => 0);
      if (waiting && !window.confirm(`${waiting} record(s) saved on this device haven't uploaded yet. They'll upload the next time you sign in here. Log out anyway?`)) return;
    }
    clearCachedUser();
    try {
      //offline, the server can't be told; "local" still removes the session from this device
      await client.auth.signOut(navigator.onLine ? undefined : { scope: "local" });
    } finally {
      goToLogin();
    }
  }

  document.querySelectorAll("[data-logout]").forEach(button => button.addEventListener("click", logOut));

  // logging out in one tab logs out every tab
  client.auth.onAuthStateChange(event => {
    if (event === "SIGNED_OUT") {
      clearCachedUser();
      goToLogin();
    }
  });
})();
