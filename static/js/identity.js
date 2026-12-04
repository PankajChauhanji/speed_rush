/* Identity helpers shared by the landing and room pages.
 *
 * user_id: one per browser TAB (sessionStorage). It survives a reload of that
 *          tab, so a refresh reattaches to the same car, but two tabs in the
 *          same browser are two different racers. (It used to live in
 *          localStorage, which made every tab the *same* racer: the second tab
 *          silently took over the first one's seat, leaving one of them "in"
 *          a room the server no longer had them in.)
 * name:    per tab too, prefilled from the last name used in this browser.
 */
window.Identity = (function () {
  "use strict";

  const UID_KEY = "speed_rush_tab_uid";
  const NAME_KEY = "speed_rush_name";
  const LAST_NAME_KEY = "speed_rush_last_name";
  const LEGACY_UID_KEY = "speed_rush_uid";

  function store(kind) {
    try {
      return window[kind];
    } catch (e) {
      return null;
    }
  }

  const ss = store("sessionStorage");
  const ls = store("localStorage");
  let memoryUid = null;

  // Clean up the old shared id from earlier versions.
  try {
    if (ls) ls.removeItem(LEGACY_UID_KEY);
  } catch (e) {
    /* storage blocked */
  }

  function newId() {
    return (
      "u_" +
      (window.crypto && crypto.randomUUID
        ? crypto.randomUUID().replace(/-/g, "")
        : Date.now().toString(36) + Math.random().toString(36).slice(2, 12))
    );
  }

  function getUserId() {
    try {
      let id = ss && ss.getItem(UID_KEY);
      if (!id) {
        id = newId();
        if (ss) ss.setItem(UID_KEY, id);
      }
      return id;
    } catch (e) {
      if (!memoryUid) memoryUid = newId();
      return memoryUid;
    }
  }

  function getName() {
    try {
      return ((ss && ss.getItem(NAME_KEY)) || (ls && ls.getItem(LAST_NAME_KEY)) || "").trim();
    } catch (e) {
      return "";
    }
  }

  function setName(name) {
    const clean = (name || "").trim().slice(0, 20);
    try {
      if (ss) ss.setItem(NAME_KEY, clean);
      if (ls) ls.setItem(LAST_NAME_KEY, clean);
    } catch (e) {
      /* storage blocked */
    }
  }

  return { getUserId, getName, setName };
})();
