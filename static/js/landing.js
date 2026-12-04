/* Landing page: create a room or join one with a 4-letter code. */
(function () {
  "use strict";

  const nameInput = document.getElementById("name-input");
  const codeInput = document.getElementById("code-input");
  const createBtn = document.getElementById("create-btn");
  const joinBtn = document.getElementById("join-btn");
  const errorEl = document.getElementById("landing-error");

  const CODE_RE = /^[A-HJ-NP-Z]{4}$/;

  function showError(msg) {
    errorEl.textContent = msg;
  }

  function requireName() {
    const name = nameInput.value.trim();
    if (!name) {
      showError("Enter a racer name first.");
      nameInput.focus();
      return null;
    }
    return name;
  }

  function goToRoom(code) {
    window.location.href = "/room/" + code;
  }

  createBtn.addEventListener("click", function () {
    showError("");
    const name = requireName();
    if (!name) return;

    Identity.setName(name);
    createBtn.disabled = true;
    createBtn.textContent = "Creating…";

    fetch("/api/create-room", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: Identity.getUserId() }),
    })
      .then(function (r) {
        return r.json().then(function (body) {
          if (!r.ok) {
            const err = new Error("create failed");
            err.userMessage = body && body.error;
            throw err;
          }
          return body;
        });
      })
      .then(function (data) {
        if (data && data.code) goToRoom(data.code);
        else throw new Error("no code returned");
      })
      .catch(function (err) {
        showError((err && err.userMessage) || "Couldn't create a room. Try again.");
        createBtn.disabled = false;
        createBtn.textContent = "Create Race Room";
      });
  });

  joinBtn.addEventListener("click", function () {
    showError("");
    const name = requireName();
    if (!name) return;

    const code = codeInput.value.trim().toUpperCase();
    if (!CODE_RE.test(code)) {
      showError("Enter a valid 4-letter code (like WXYZ).");
      codeInput.focus();
      return;
    }
    Identity.setName(name);
    joinBtn.disabled = true;

    // Check the room is really there before leaving this page.
    fetch("/api/room/" + code, { cache: "no-store" })
      .then(function (r) {
        return r.json().catch(function () { return {}; });
      })
      .then(function (info) {
        if (!info || !info.exists) {
          showError("Room " + code + " doesn't exist. Check the code or create a new room.");
        } else if (info.full) {
          showError("Room " + code + " is full.");
        } else {
          goToRoom(code);
          return;
        }
        joinBtn.disabled = false;
        codeInput.focus();
      })
      .catch(function () {
        // Network hiccup: let the room page try (it reports a missing room itself).
        goToRoom(code);
      });
  });

  codeInput.addEventListener("keydown", function (e) {
    if (e.key === "Enter") joinBtn.click();
  });
  codeInput.addEventListener("input", function () {
    codeInput.value = codeInput.value.toUpperCase();
  });

  const remembered = Identity.getName();
  if (remembered) nameInput.value = remembered;

  // Sent here from /room/CODE when that room no longer exists.
  const params = new URLSearchParams(window.location.search);
  const missing = (params.get("missing") || "").toUpperCase();
  if (missing) {
    showError("Room " + missing + " doesn't exist anymore. Create a new room or check the code.");
    codeInput.value = "";
    history.replaceState(null, "", "/");
  }

  // Coming back via the browser's back button must not show a stale page.
  window.addEventListener("pageshow", function (e) {
    if (e.persisted) {
      createBtn.disabled = false;
      joinBtn.disabled = false;
      createBtn.textContent = "Create Race Room";
    }
  });
})();
