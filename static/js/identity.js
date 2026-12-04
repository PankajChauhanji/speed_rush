/* Identity helpers shared by the landing and room pages (reused from draw_hunt).
 *
 * user_id: stable per browser (localStorage), survives reloads/reconnects.
 * name:    per tab session (sessionStorage).
 */
window.Identity = (function () {
  "use strict";

  const UID_KEY = "speed_rush_uid";
  const NAME_KEY = "speed_rush_name";

  function getUserId() {
    let id = localStorage.getItem(UID_KEY);
    if (!id) {
      id =
        "u_" +
        (crypto.randomUUID
          ? crypto.randomUUID()
          : Date.now().toString(36) + Math.random().toString(36).slice(2));
      localStorage.setItem(UID_KEY, id);
    }
    return id;
  }

  function getName() {
    return (sessionStorage.getItem(NAME_KEY) || "").trim();
  }

  function setName(name) {
    sessionStorage.setItem(NAME_KEY, (name || "").trim());
  }

  return { getUserId, getName, setName };
})();
