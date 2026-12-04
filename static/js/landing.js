/* Landing page: create a room or join one with a 4-letter code (reused from draw_hunt). */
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
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: Identity.getUserId() }),
    })
      .then(function (r) {
        if (!r.ok) throw new Error("create failed");
        return r.json();
      })
      .then(function (data) {
        if (data && data.code) goToRoom(data.code);
        else throw new Error("no code returned");
      })
      .catch(function () {
        showError("Couldn't create a room. Try again.");
        createBtn.disabled = false;
        createBtn.textContent = "Create a race room";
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
    goToRoom(code);
  });

  codeInput.addEventListener("keydown", function (e) {
    if (e.key === "Enter") joinBtn.click();
  });
  codeInput.addEventListener("input", function () {
    codeInput.value = codeInput.value.toUpperCase();
  });

  const remembered = Identity.getName();
  if (remembered) nameInput.value = remembered;
})();
