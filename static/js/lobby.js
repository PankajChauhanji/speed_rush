/* Main room coordinator: 3D Showroom, Car Model/Color/Decal Pickers, Emotes/Horn, Touch Controls, Awards.
 *
 * Room membership is kept equal to the server's truth:
 *   - join_room on every (re)connect; room_joined carries the full state, and
 *     rebuilds the race only if it is a different race than the one on screen;
 *   - a heartbeat (``sync``) every few seconds proves the socket is alive and
 *     re-joins if the server does not have this socket on file or we missed an
 *     update (e.g. a phone that slept with the tab open);
 *   - room_error / session_replaced show a blocking notice instead of leaving
 *     the player on a dead room page;
 *   - Leave / Exit wait for the server's ack before navigating away.
 */
(function () {
  "use strict";

  const ROOM_CODE = window.ROOM_BOOT.code;
  const userId = Identity.getUserId();

  const nameModal = document.getElementById("name-modal");
  const modalNameInput = document.getElementById("modal-name-input");
  const modalJoinBtn = document.getElementById("modal-join-btn");
  const modalError = document.getElementById("modal-error");

  const lobbyView = document.getElementById("lobby-view");
  const raceStage = document.getElementById("race-stage");
  const canvasMount = document.getElementById("canvas-mount");
  const showroomMount = document.getElementById("showroom-mount");

  const connDot = document.getElementById("conn-dot");
  const copyCodeBtn = document.getElementById("copy-code-btn");
  const leaveBtn = document.getElementById("leave-btn");
  const lobbyError = document.getElementById("lobby-error");

  const modelBtns = Array.from(document.querySelectorAll("#model-picker .pill-btn"));
  const decalBtns = Array.from(document.querySelectorAll("#decal-picker .pill-btn"));
  const swatchBtns = Array.from(document.querySelectorAll("#color-swatches .swatch-btn"));

  const playerCountEl = document.getElementById("player-count");
  const playerListEl = document.getElementById("player-list");
  const trackPresetSelect = document.getElementById("track-preset-select");
  const timeThemeSelect = document.getElementById("time-theme-select");
  const startRaceBtn = document.getElementById("start-race-btn");
  const waitingHostNote = document.getElementById("waiting-host-note");

  const muteBtn = document.getElementById("mute-audio-btn");
  const showResultsNowBtn = document.getElementById("show-results-now-btn");
  const touchControls = document.getElementById("touch-controls");

  const countdownOverlay = document.getElementById("countdown-overlay");
  const countdownText = document.getElementById("countdown-text");
  const spectatorBanner = document.getElementById("spectator-banner");

  const finishOverlay = document.getElementById("finish-overlay");
  const finishResultsList = document.getElementById("finish-results-list");
  const finishHostActions = document.getElementById("finish-host-actions");
  const finishGuestNote = document.getElementById("finish-guest-note");
  const finishLeaveBtn = document.getElementById("finish-leave-btn");
  const exitRaceBtn = document.getElementById("exit-race-btn");
  const exitModal = document.getElementById("exit-modal");
  const exitLeaveBtn = document.getElementById("exit-leave-btn");
  const exitWatchBtn = document.getElementById("exit-watch-btn");
  const exitCancelBtn = document.getElementById("exit-cancel-btn");
  const connBanner = document.getElementById("conn-banner");
  const noticeModal = document.getElementById("notice-modal");
  const noticeTitle = document.getElementById("notice-title");
  const noticeText = document.getElementById("notice-text");
  const noticePrimaryBtn = document.getElementById("notice-primary-btn");
  const noticeSecondaryBtn = document.getElementById("notice-secondary-btn");
  const raceAgainBtn = document.getElementById("race-again-btn");
  const backLobbyBtn = document.getElementById("back-lobby-btn");

  const socket = GameSocket.connect();

  let currentRoom = null;
  let myColor = "#ff2a3c";
  let myModel = "roadster";
  let myDecal = "stripes";
  let isSpectator = false;
  let controlsUnlocked = false;
  let rafId = null;
  let lastFrameMs = 0;

  // Debug hook (console): window.__sr.stats()
  window.__sr = { stats: function () { return scene3d ? scene3d.getStats() : null; }, fps: 0 };

  let showroom = LobbyShowroom.create(showroomMount);
  if (showroom) showroom.setCar(myModel, myColor, myDecal);

  let scene3d = null;
  let physics = null;
  let netSync = null;
  let activeTrackCurve = null;
  let activeTrackLength = 5000;
  let activePhysicsCfg = null;
  let countdownInterval = null;
  let victoryTimer = null;
  let pendingResults = null;
  let smokeTimer = 0;
  let skidTimer = 0;
  let lastEmoteMs = 0;

  // ---- membership state ----
  const HEARTBEAT_MS = 8000;
  const SYNC_TIMEOUT_MS = 4000;
  const JOIN_RETRY_MS = 6000;
  let joined = false; // server confirmed our seat at least once on this socket
  let leaving = false; // user chose to leave: never auto-rejoin
  let blocked = false; // fatal notice on screen (room gone / other tab)
  let joinTimer = null;
  let heartbeatTimer = null;
  let syncInFlight = false;
  let lastVersion = -1;
  let activeRaceGen = null; // race currently built on screen
  let resultsShownGen = null;
  function isHost() {
    return currentRoom && currentRoom.host_id === userId;
  }

  function refreshShowroom() {
    if (showroom) showroom.setCar(myModel, myColor, myDecal);
  }

  function sendEmote(kind, val) {
    const now = performance.now();
    if (now - lastEmoteMs < 550) return;
    lastEmoteMs = now;
    socket.emit("player_emote", { kind: kind, val: val });
  }

  function joinNow() {
    if (leaving || blocked || !socket.connected) return;
    const name = Identity.getName();
    if (!name) {
      nameModal.classList.remove("hidden");
      modalNameInput.focus();
      return;
    }
    nameModal.classList.add("hidden");
    socket.emit("join_room", { code: ROOM_CODE, name: name, user_id: userId });
    // No room_joined / room_error in time (lost packet, server busy): try again.
    if (joinTimer) clearTimeout(joinTimer);
    joinTimer = setTimeout(function () {
      joinTimer = null;
      if (!joined) joinNow();
    }, JOIN_RETRY_MS);
  }

  let rejoinQueued = false;
  function requestRejoin() {
    if (rejoinQueued || leaving || blocked) return;
    rejoinQueued = true;
    setTimeout(function () {
      rejoinQueued = false;
      joined = false;
      joinNow();
    }, 150);
  }

  // ---- heartbeat ----
  function heartbeat() {
    if (leaving || blocked || syncInFlight || !joined || !socket.connected) return;
    if (document.visibilityState === "hidden") return;
    syncInFlight = true;
    socket.timeout(SYNC_TIMEOUT_MS).emit("sync", { code: ROOM_CODE }, function (err, ack) {
      syncInFlight = false;
      if (leaving || blocked) return;
      if (err) {
        // No answer: the transport is dead however alive it looks. Rebuild it.
        showConn("Reconnecting…");
        socket.disconnect();
        socket.connect();
        return;
      }
      if (!ack || !ack.room) {
        showNotice("Room closed", "This room no longer exists. Start a new one from the home page.");
        return;
      }
      if (ack.stale || ack.v > lastVersion) requestRejoin();
    });
  }

  function startHeartbeat() {
    if (!heartbeatTimer) heartbeatTimer = setInterval(heartbeat, HEARTBEAT_MS);
  }

  function stopHeartbeat() {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState !== "visible" || leaving || blocked) return;
    if (!socket.connected) socket.connect();
    else heartbeat();
  });

  // A page restored from the back/forward cache holds a dead socket and old
  // state: always start clean.
  window.addEventListener("pageshow", function (e) {
    if (e.persisted) window.location.reload();
  });

  // ---- connection banner / notices ----
  function showConn(text) {
    if (!connBanner) return;
    connBanner.textContent = text || "";
    connBanner.classList.toggle("hidden", !text || leaving || blocked);
  }

  function goHome() {
    leaving = true;
    stopHeartbeat();
    try {
      socket.disconnect();
    } catch (e) {
      /* already closed */
    }
    window.location.replace("/");
  }

  function showNotice(title, text, secondary) {
    blocked = true;
    stopHeartbeat();
    teardownRace();
    showConn("");
    nameModal.classList.add("hidden");
    exitModal.classList.add("hidden");
    noticeTitle.textContent = title;
    noticeText.textContent = text;
    noticePrimaryBtn.onclick = goHome;
    if (secondary) {
      noticeSecondaryBtn.textContent = secondary.label;
      noticeSecondaryBtn.onclick = secondary.onClick;
      noticeSecondaryBtn.classList.remove("hidden");
    } else {
      noticeSecondaryBtn.classList.add("hidden");
    }
    noticeModal.classList.remove("hidden");
  }

  function leaveRoom() {
    if (leaving) return;
    leaving = true;
    stopHeartbeat();
    exitModal.classList.add("hidden");
    teardownRace();
    let done = false;
    function finish() {
      if (done) return;
      done = true;
      goHome();
    }
    if (socket.connected) {
      socket.timeout(1500).emit("leave_room", { code: ROOM_CODE }, finish);
    }
    setTimeout(finish, socket.connected ? 1800 : 0);
  }

  modalJoinBtn.addEventListener("click", function () {
    const val = modalNameInput.value.trim();
    if (!val) {
      modalError.textContent = "Please enter a racer name.";
      return;
    }
    Identity.setName(val);
    modalError.textContent = "";
    joinNow();
  });

  modalNameInput.addEventListener("keydown", function (e) {
    if (e.key === "Enter") modalJoinBtn.click();
  });

  if (muteBtn) {
    muteBtn.addEventListener("click", function () {
      const isMuted = RaceAudio.toggleMute();
      muteBtn.textContent = isMuted ? "🔇" : "🔊";
      if (!isMuted && controlsUnlocked) RaceAudio.startEngine();
    });
  }

  if (showResultsNowBtn) {
    showResultsNowBtn.addEventListener("click", function () {
      if (pendingResults) revealFinishOverlay(pendingResults);
    });
  }

  // ---- Mobile touch controls ----
  // Each control tracks its own touch identifiers, so several thumbs work at
  // once and a finger can slide across the steering pad without lifting.
  function haptic(ms) {
    if (navigator.vibrate) {
      try {
        navigator.vibrate(ms);
      } catch (e) {
        /* not allowed */
      }
    }
  }

  function setTouch(key, on) {
    if (physics) physics.setTouchKey(key, on);
  }

  function bindHoldControl(el, key) {
    const ids = new Set();
    function sync() {
      const on = ids.size > 0;
      if (el.classList.contains("pressed") !== on) el.classList.toggle("pressed", on);
      setTouch(key, on);
    }
    el.addEventListener("touchstart", function (e) {
      e.preventDefault();
      const wasEmpty = ids.size === 0;
      for (let i = 0; i < e.changedTouches.length; i++) ids.add(e.changedTouches[i].identifier);
      if (wasEmpty) haptic(key === "boost" ? 25 : 8);
      sync();
    }, { passive: false });
    function release(e) {
      e.preventDefault();
      for (let i = 0; i < e.changedTouches.length; i++) ids.delete(e.changedTouches[i].identifier);
      sync();
    }
    el.addEventListener("touchend", release, { passive: false });
    el.addEventListener("touchcancel", release, { passive: false });
    return function reset() {
      ids.clear();
      el.classList.remove("pressed");
    };
  }

  function bindSteerPad(pad) {
    const halves = {};
    pad.querySelectorAll(".steer-half").forEach(function (h) {
      halves[h.dataset.side] = h;
    });
    const sides = new Map(); // touch id -> "left" | "right"
    let shown = { left: false, right: false };
    function sync() {
      let left = false;
      let right = false;
      sides.forEach(function (side) {
        if (side === "left") left = true;
        else right = true;
      });
      if (left !== shown.left || right !== shown.right) {
        if ((left && !shown.left) || (right && !shown.right)) haptic(6);
        shown = { left: left, right: right };
        halves.left.classList.toggle("active", left);
        halves.right.classList.toggle("active", right);
      }
      setTouch("left", left && !right);
      setTouch("right", right && !left);
    }
    function sideOf(touch) {
      const r = pad.getBoundingClientRect();
      return touch.clientX < r.left + r.width / 2 ? "left" : "right";
    }
    function track(e) {
      e.preventDefault();
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        sides.set(t.identifier, sideOf(t));
      }
      sync();
    }
    function release(e) {
      e.preventDefault();
      for (let i = 0; i < e.changedTouches.length; i++) sides.delete(e.changedTouches[i].identifier);
      sync();
    }
    pad.addEventListener("touchstart", track, { passive: false });
    pad.addEventListener("touchmove", track, { passive: false });
    pad.addEventListener("touchend", release, { passive: false });
    pad.addEventListener("touchcancel", release, { passive: false });
    return function reset() {
      sides.clear();
      shown = { left: false, right: false };
      halves.left.classList.remove("active");
      halves.right.classList.remove("active");
    };
  }

  const touchResets = [];
  if (touchControls) {
    const isTouch = "ontouchstart" in window || navigator.maxTouchPoints > 0;
    if (isTouch) {
      touchControls.classList.remove("hidden");
      document.body.classList.add("is-touch");
    }
    const pad = document.getElementById("steer-pad");
    if (pad) touchResets.push(bindSteerPad(pad));
    touchControls.querySelectorAll("[data-touch-key]").forEach(function (btn) {
      touchResets.push(bindHoldControl(btn, btn.dataset.touchKey));
    });
    // Long-press on the race view must never open the browser's menu.
    raceStage.addEventListener("contextmenu", function (e) {
      e.preventDefault();
    });
  }

  copyCodeBtn.addEventListener("click", function () {
    navigator.clipboard
      .writeText(window.location.href)
      .then(function () {
        copyCodeBtn.textContent = "Copied!";
        setTimeout(function () {
          copyCodeBtn.textContent = "Copy Link";
        }, 1600);
      })
      .catch(function () {
        copyCodeBtn.textContent = ROOM_CODE;
      });
  });

  leaveBtn.addEventListener("click", leaveRoom);
  if (finishLeaveBtn) finishLeaveBtn.addEventListener("click", leaveRoom);

  // ---- in-race Exit ----
  function openExitModal() {
    if (!scene3d || leaving || blocked) return;
    const racing = !isSpectator && physics;
    exitWatchBtn.classList.toggle("hidden", !racing);
    exitCancelBtn.textContent = racing ? "Keep Racing" : "Keep Watching";
    exitModal.classList.remove("hidden");
  }

  function closeExitModal() {
    exitModal.classList.add("hidden");
  }

  if (exitRaceBtn) exitRaceBtn.addEventListener("click", openExitModal);
  exitCancelBtn.addEventListener("click", closeExitModal);
  exitLeaveBtn.addEventListener("click", leaveRoom);
  exitWatchBtn.addEventListener("click", function () {
    exitWatchBtn.disabled = true;
    socket.timeout(3000).emit("forfeit_race", {}, function (err, ack) {
      exitWatchBtn.disabled = false;
      closeExitModal();
      if (!err && ack && ack.ok) becomeSpectator("👀 You stopped racing — watching until the next race.");
    });
  });

  window.addEventListener("keydown", function (e) {
    if (e.key !== "Escape" || !scene3d) return;
    if (exitModal.classList.contains("hidden")) openExitModal();
    else closeExitModal();
  });

  function becomeSpectator(message) {
    if (isSpectator) return;
    isSpectator = true;
    if (physics) {
      physics.destroy();
      physics = null;
    }
    RaceAudio.stopEngine();
    if (scene3d) scene3d.removeCar(userId);
    spectatorBanner.textContent = message;
    spectatorBanner.classList.remove("hidden");
  }

  // Top Customizer Controls: Model, Decal, Color
  modelBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      myModel = btn.dataset.model;
      modelBtns.forEach(function (b) { b.classList.toggle("active", b === btn); });
      refreshShowroom();
      socket.emit("select_car_style", { code: ROOM_CODE, model: myModel });
    });
  });

  decalBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      myDecal = btn.dataset.decal;
      decalBtns.forEach(function (b) { b.classList.toggle("active", b === btn); });
      refreshShowroom();
      socket.emit("select_car_style", { code: ROOM_CODE, decal: myDecal });
    });
  });

  swatchBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      myColor = btn.dataset.color;
      swatchBtns.forEach(function (b) { b.classList.toggle("selected", b === btn); });
      refreshShowroom();
      socket.emit("select_color", { code: ROOM_CODE, color: myColor });
    });
  });

  trackPresetSelect.addEventListener("change", function () {
    if (!isHost()) return;
    socket.emit("update_settings", { code: ROOM_CODE, track_preset: trackPresetSelect.value });
  });

  if (timeThemeSelect) {
    timeThemeSelect.addEventListener("change", function () {
      if (!isHost()) return;
      socket.emit("update_settings", { code: ROOM_CODE, time_theme: timeThemeSelect.value });
    });
  }

  startRaceBtn.addEventListener("click", function () {
    lobbyError.textContent = "";
    socket.emit("start_race", { code: ROOM_CODE });
  });

  raceAgainBtn.addEventListener("click", function () {
    socket.emit("start_race", { code: ROOM_CODE });
  });

  backLobbyBtn.addEventListener("click", function () {
    socket.emit("return_to_lobby", { code: ROOM_CODE });
  });

  function pruneRemoteCars(room) {
    if (!scene3d) return;
    const racing = new Set();
    room.players.forEach(function (p) {
      if (!p.spectator) racing.add(p.user_id);
    });
    scene3d.getRacerList().forEach(function (r) {
      if (!racing.has(r.user_id)) {
        scene3d.removeCar(r.user_id);
        if (netSync) netSync.drop(r.user_id);
      }
    });
  }

  function reconcile(room) {
    // Are we still seated? (A server sweep could have dropped us while asleep.)
    const me = room.players.find(function (p) {
      return p.user_id === userId;
    });
    if (!me) {
      requestRejoin();
      return;
    }
    // Server is racing a race we have not built (missed race_countdown), or
    // finished one whose results we never got: re-join to get the snapshot.
    const inRace = room.state === "COUNTDOWN" || room.state === "RACING";
    if (inRace && activeRaceGen !== room.race_gen) requestRejoin();
    if (room.state === "FINISHED" && !scene3d && resultsShownGen !== room.race_gen) requestRejoin();
  }

  function renderLobby(room) {
    currentRoom = room;
    if (typeof room.v === "number") lastVersion = Math.max(lastVersion, room.v);
    playerCountEl.textContent = String(room.players.length);
    trackPresetSelect.value = room.track_preset;
    trackPresetSelect.disabled = !isHost();
    if (timeThemeSelect) {
      timeThemeSelect.value = room.time_theme || "cycle";
      timeThemeSelect.disabled = !isHost();
    }

    startRaceBtn.classList.toggle("hidden", !isHost());
    waitingHostNote.classList.toggle("hidden", isHost());
    finishHostActions.classList.toggle("hidden", !isHost());
    finishGuestNote.classList.toggle("hidden", isHost());

    playerListEl.innerHTML = "";
    room.players.forEach(function (p) {
      const li = document.createElement("li");
      li.className = "player-row" + (p.connected ? "" : " offline");

      const left = document.createElement("div");
      left.className = "player-left";
      const dot = document.createElement("span");
      dot.className = "car-dot";
      dot.style.background = p.car_color;
      const nameSpan = document.createElement("span");
      nameSpan.textContent = p.name;
      const modelTag = document.createElement("span");
      modelTag.className = "model-tag";
      modelTag.textContent = p.car_model === "f1" ? "Formula" : "Roadster";
      left.appendChild(dot);
      left.appendChild(nameSpan);
      left.appendChild(modelTag);

      const right = document.createElement("div");
      if (p.user_id === room.host_id) {
        const b = document.createElement("span");
        b.className = "badge-host";
        b.textContent = "👑 Host";
        right.appendChild(b);
      }
      if (p.user_id === userId) {
        const y = document.createElement("span");
        y.className = "badge-you";
        y.textContent = "You";
        y.style.marginLeft = "6px";
        right.appendChild(y);

        myColor = p.car_color;
        myModel = p.car_model || "roadster";
        myDecal = p.car_decal || "stripes";
        swatchBtns.forEach(function (btn) { btn.classList.toggle("selected", btn.dataset.color === myColor); });
        modelBtns.forEach(function (btn) { btn.classList.toggle("active", btn.dataset.model === myModel); });
        decalBtns.forEach(function (btn) { btn.classList.toggle("active", btn.dataset.decal === myDecal); });
        refreshShowroom();
      }

      li.appendChild(left);
      li.appendChild(right);
      playerListEl.appendChild(li);
    });

    if (room.state === "LOBBY") {
      teardownRace();
      resultsShownGen = null;
      lobbyView.classList.remove("hidden");
      raceStage.classList.add("hidden");
      finishOverlay.classList.add("hidden");
      if (showroom) {
        showroom.resume();
        showroom.resize();
      }
    } else {
      pruneRemoteCars(room);
    }
    if (joined) reconcile(room);
  }

  // ---------- 3D Race Lifecycle ----------
  function clearVictoryTimer() {
    if (victoryTimer) {
      clearInterval(victoryTimer);
      victoryTimer = null;
    }
    RaceHUD.hideVictoryBanner();
  }

  function teardownRace() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
    clearVictoryTimer();
    pendingResults = null;
    RaceAudio.stopEngine();
    if (physics) {
      physics.destroy();
      physics = null;
    }
    if (scene3d) {
      scene3d.destroy();
      scene3d = null;
    }
    if (netSync) {
      netSync.reset();
      netSync = null;
    }
    activeTrackCurve = null;
    activeRaceGen = null;
    controlsUnlocked = false;
    isSpectator = false;
    RaceHUD.clearGraceCountdown();
    countdownOverlay.classList.add("hidden");
    spectatorBanner.classList.add("hidden");
    if (exitModal) exitModal.classList.add("hidden");
  }

  function launchRaceStage(payload, alreadyRacing) {
    teardownRace();
    activeRaceGen = payload.race_gen;
    resultsShownGen = null;
    RaceHUD.resetCache();
    touchResets.forEach(function (reset) {
      reset();
    });
    if (showroom) showroom.pause();
    finishOverlay.classList.add("hidden");
    lobbyView.classList.add("hidden");
    raceStage.classList.remove("hidden");

    activeTrackLength = payload.track_length;
    activePhysicsCfg = payload.physics;
    activeTrackCurve = TrackCurve.create(payload.track_seed, activeTrackLength);

    const myEntry = payload.grid.find(function (g) {
      return g.user_id === userId;
    });
    // Not on the grid (joined late / stopped racing) or already crossed the
    // line before a reconnect: watch instead of driving.
    isSpectator = !myEntry || !!myEntry.finished;
    spectatorBanner.textContent = !myEntry
      ? "👀 Spectating current race — you'll join the starting line next race!"
      : myEntry.finished
        ? "🏁 You finished! Watching the others…"
        : "";
    spectatorBanner.classList.toggle("hidden", !isSpectator);

    scene3d = RaceScene3D.create(
      canvasMount,
      activeTrackLength,
      activeTrackCurve,
      payload.time_theme || "cycle",
      payload.items,
      payload.grid,
      userId
    );
    const slotMap = new Map();
    payload.grid.forEach(function (g) {
      slotMap.set(g.slot, g.user_id);
    });
    netSync = NetSync.create(socket, payload.physics.state_send_hz, slotMap);

    if (!isSpectator) {
      physics = RacePhysics.create(
        payload.physics,
        activeTrackLength,
        payload.items,
        { x: myEntry.x, z: myEntry.z },
        activeTrackCurve,
        {
          onPickup: function (item) {
            scene3d.markPickupCollected(item);
            if (item.type === "fuel") RaceAudio.playFuelPickup();
            else if (item.type === "boost") RaceAudio.playBoostPickup();
          },
          onBoostIgnite: function () {
            RaceAudio.playBoostIgnite();
            scene3d.triggerShake(0.32);
          },
          onBump: function (x, z, isDirectCrash) {
            RaceAudio.playBump(isDirectCrash);
            scene3d.spawnEffect(x, z, isDirectCrash ? "crash" : "bump");
          },
          onHorn: function () {
            sendEmote("horn", "📯");
          },
          onToast: function (msg, ms) {
            RaceHUD.showToast(msg, ms);
          },
          onFinish: function (st) {
            RaceAudio.playFinishFanfare();
            scene3d.spawnEffect(st.x, activeTrackLength, "confetti");
            socket.emit("race_finish", { code: ROOM_CODE, stats: st.stats });
            RaceHUD.showToast("🏁 You crossed the finish line! Cruising…", 2600);
          },
        }
      );
    }

    controlsUnlocked = !!alreadyRacing;
    if (alreadyRacing && !isSpectator) RaceAudio.startEngine();

    if (!alreadyRacing) {
      let count = payload.countdown_sec || 3;
      countdownText.textContent = String(count);
      countdownOverlay.classList.remove("hidden");
      RaceAudio.playCountdown(false);
      countdownInterval = setInterval(function () {
        count -= 1;
        if (count > 0) {
          countdownText.textContent = String(count);
          RaceAudio.playCountdown(false);
        } else {
          clearInterval(countdownInterval);
          countdownInterval = null;
        }
      }, 1000);
    }

    lastFrameMs = performance.now();
    rafId = requestAnimationFrame(raceLoop);
  }

  function raceLoop(nowMs) {
    rafId = requestAnimationFrame(raceLoop);
    const workStart = performance.now();
    const dt = Math.min((nowMs - lastFrameMs) / 1000, 0.05);
    lastFrameMs = nowMs;

    if (!scene3d) return;

    let leadZ = -Infinity;
    let leadX = 0;
    const remotePositions = [];
    if (currentRoom && netSync) {
      currentRoom.players.forEach(function (p) {
        if (p.user_id === userId || p.spectator) return;
        const sample = netSync.sampleRemote(p.user_id, nowMs);
        if (sample) {
          scene3d.updateCar(
            p.user_id,
            sample.x,
            sample.z,
            sample.yaw,
            sample.v,
            sample.boosting,
            sample.braking,
            dt,
            false,
            -sample.yaw * 0.45,
            0,
            sample.yaw * 4
          );
          remotePositions.push({ x: sample.x, z: sample.z });
          if (sample.z > leadZ) {
            leadZ = sample.z;
            leadX = sample.x;
          }
        }
      });
    }

    if (physics && !isSpectator) {
      const st = physics.step(dt, controlsUnlocked, remotePositions);
      scene3d.updateCar(
        userId,
        st.x,
        st.z,
        st.yaw,
        st.speed,
        st.boostTimer > 0,
        st.braking,
        dt,
        st.bumpGrace > 0,
        st.roll,
        st.pitch,
        st.steerInput
      );
      scene3d.updateCamera(st.x, st.z, st.yaw, st.boostTimer > 0, st.drafting, dt);

      if (controlsUnlocked) {
        netSync.maybeSendLocal(nowMs, st);
        RaceAudio.updateEngine(
          st.speed,
          activePhysicsCfg ? activePhysicsCfg.base_max_speed : 36,
          st.boostTimer > 0,
          st.drafting
        );
      }

      smokeTimer += dt;
      if (smokeTimer > 0.08) {
        smokeTimer = 0;
        if ((st.braking && st.speed > 10) || (st.accelerating && st.speed > 1 && st.speed < 12) || st.driftingHard) {
          scene3d.spawnEffect(st.x, st.z, "smoke");
        }
        if (st.scrapingRail) scene3d.spawnEffect(st.x, st.z, "spark");
      }

      skidTimer += dt;
      if (skidTimer > 0.045) {
        skidTimer = 0;
        if ((st.braking && st.speed > 12) || st.driftingHard) {
          scene3d.laySkidMark(st.x, st.z);
        }
      }

      RaceHUD.update(st, activeTrackLength, scene3d.getRacerList(), activeTrackCurve);
    } else if (isSpectator && leadZ > -Infinity) {
      scene3d.updateCamera(leadX, leadZ, 0, false, false, dt);
    }

    scene3d.render(dt);
    workMs += performance.now() - workStart;
    fpsFrames++;
    if (nowMs - fpsSince >= 1000) {
      window.__sr.fps = Math.round((fpsFrames * 1000) / (nowMs - fpsSince));
      window.__sr.frameMs = Math.round((workMs / fpsFrames) * 100) / 100;
      workMs = 0;
      fpsFrames = 0;
      fpsSince = nowMs;
    }
  }
  let fpsFrames = 0;
  let workMs = 0;
  let fpsSince = performance.now();

  function formatTime(ms) {
    if (ms == null) return "DNF";
    const totalSec = ms / 1000;
    const mins = Math.floor(totalSec / 60);
    const secs = (totalSec % 60).toFixed(2).padStart(5, "0");
    return mins > 0 ? mins + ":" + secs : secs + "s";
  }

  function revealFinishOverlay(results) {
    clearVictoryTimer();
    RaceAudio.stopEngine();
    finishResultsList.innerHTML = "";
    const medals = ["🥇", "🥈", "🥉"];
    (results || []).forEach(function (r, idx) {
      const li = document.createElement("li");
      li.className = "finish-row";

      const topLine = document.createElement("div");
      topLine.className = "finish-row-top";

      const left = document.createElement("div");
      left.className = "player-left";
      const rankBadge = document.createElement("strong");
      rankBadge.textContent = medals[idx] || "#" + r.place;
      const dot = document.createElement("span");
      dot.className = "car-dot";
      dot.style.background = r.car_color;
      const nameSpan = document.createElement("span");
      nameSpan.textContent = r.name;
      left.appendChild(rankBadge);
      left.appendChild(dot);
      left.appendChild(nameSpan);

      const right = document.createElement("strong");
      right.textContent = r.finished ? formatTime(r.time_ms) : (r.progress_pct || 0) + "%";

      topLine.appendChild(left);
      topLine.appendChild(right);
      li.appendChild(topLine);

      if (r.awards && r.awards.length > 0) {
        const awardRow = document.createElement("div");
        awardRow.className = "award-row";
        r.awards.forEach(function (aw) {
          const pill = document.createElement("span");
          pill.className = "award-pill";
          pill.textContent = aw;
          awardRow.appendChild(pill);
        });
        li.appendChild(awardRow);
      }

      finishResultsList.appendChild(li);
    });

    finishHostActions.classList.toggle("hidden", !isHost());
    finishGuestNote.classList.toggle("hidden", isHost());
    if (exitModal) exitModal.classList.add("hidden");
    resultsShownGen = currentRoom ? currentRoom.race_gen : resultsShownGen;
    finishOverlay.classList.remove("hidden");
  }

  // ---------- Socket.IO Events ----------
  socket.on("connect", function () {
    connDot.className = "conn-dot ok";
    showConn("");
    joined = false;
    syncInFlight = false;
    joinNow();
  });

  socket.on("disconnect", function (reason) {
    connDot.className = "conn-dot err";
    joined = false;
    if (leaving || blocked) return;
    showConn("Reconnecting…");
    // Server-side kick: socket.io will not retry by itself in this case.
    if (reason === "io server disconnect") socket.connect();
  });

  socket.on("room_error", function (data) {
    const msg = (data && data.message) || "Something went wrong.";
    const reason = data && data.reason;
    if (leaving) return;
    if (reason === "room_not_found") {
      showNotice("Room closed", msg);
    } else if (reason === "room_full") {
      showNotice("Room is full", msg);
    } else if (reason === "bad_name") {
      modalError.textContent = msg;
      nameModal.classList.remove("hidden");
    } else if (reason === "not_seated") {
      requestRejoin();
    } else {
      lobbyError.textContent = msg;
      if (scene3d) RaceHUD.showToast(msg, 2200);
    }
    if (joinTimer && (reason === "room_not_found" || reason === "room_full" || reason === "bad_name")) {
      clearTimeout(joinTimer);
      joinTimer = null;
    }
  });

  socket.on("session_replaced", function (data) {
    socket.disconnect();
    showNotice(
      "Opened somewhere else",
      (data && data.message) || "This racer was opened in another tab or window.",
      {
        label: "Play Here",
        onClick: function () {
          window.location.reload();
        },
      }
    );
  });

  socket.on("room_joined", function (data) {
    if (leaving || blocked) return;
    joined = true;
    if (joinTimer) {
      clearTimeout(joinTimer);
      joinTimer = null;
    }
    showConn("");
    lobbyError.textContent = "";
    startHeartbeat();

    currentRoom = data.room;
    const race = data.active_race;
    if (race) {
      if (race.race_gen === activeRaceGen && scene3d) {
        // Same race already on screen (resync / reconnect): keep driving.
        if (race.state === "RACING" && !controlsUnlocked) {
          controlsUnlocked = true;
          countdownOverlay.classList.add("hidden");
          if (!isSpectator) RaceAudio.startEngine();
        }
      } else {
        launchRaceStage(race, race.state === "RACING");
      }
    }
    if (!race && data.room.state === "FINISHED" && data.last_results && resultsShownGen !== data.room.race_gen) {
      if (!scene3d) {
        lobbyView.classList.add("hidden");
        raceStage.classList.remove("hidden");
      }
      revealFinishOverlay(data.last_results);
    }
    renderLobby(data.room);
  });

  socket.on("room_update", function (room) {
    if (leaving || blocked) return;
    renderLobby(room);
  });

  socket.on("race_countdown", function (payload) {
    if (leaving || blocked) return;
    launchRaceStage(payload, false);
  });

  socket.on("race_go", function (data) {
    if (!scene3d || (data && data.race_gen !== activeRaceGen)) return;
    controlsUnlocked = true;
    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
    RaceAudio.playCountdown(true);
    if (!isSpectator) RaceAudio.startEngine();
    countdownText.textContent = "GO!";
    countdownOverlay.classList.remove("hidden");
    setTimeout(function () {
      countdownOverlay.classList.add("hidden");
    }, 650);
  });

  socket.on("cars", function (packet) {
    if (netSync) netSync.pushBatch(packet, userId, activeRaceGen);
  });

  socket.on("race_cancelled", function (data) {
    teardownRace();
    lobbyError.textContent = (data && data.message) || "Race cancelled.";
  });

  socket.on("player_forfeited", function (info) {
    if (!info || info.user_id === userId) return;
    if (scene3d) {
      scene3d.removeCar(info.user_id);
      RaceHUD.showToast("🚪 " + info.name + " stopped racing", 1800);
    }
    if (netSync) netSync.drop(info.user_id);
  });

  socket.on("player_emote", function (data) {
    if (!data || !scene3d) return;
    // Racing-focused HUD: the horn is a sound only, no pop-ups.
    if (data.kind === "horn") RaceAudio.playHorn();
  });

  socket.on("player_finished", function (info) {
    if (scene3d && info.user_id !== userId) {
      RaceHUD.showToast("🏁 " + info.name + " finished #" + info.place + "!", 1800);
    }
  });

  socket.on("finish_grace_started", function (data) {
    if (scene3d) RaceHUD.startGraceCountdown(data.seconds || 20);
  });

  socket.on("race_ended", function (data) {
    RaceHUD.clearGraceCountdown();
    pendingResults = data.results || [];
    if (!scene3d) {
      // Not watching the race (e.g. reconnected right at the end): show results now.
      lobbyView.classList.add("hidden");
      raceStage.classList.remove("hidden");
      revealFinishOverlay(pendingResults);
      return;
    }
    let waitLeft = (activePhysicsCfg && activePhysicsCfg.post_finish_wait_sec) || 10;
    clearVictoryTimer();
    RaceHUD.showVictoryBanner(waitLeft);
    victoryTimer = setInterval(function () {
      waitLeft -= 1;
      if (waitLeft <= 0) {
        revealFinishOverlay(pendingResults);
      } else {
        RaceHUD.showVictoryBanner(waitLeft);
      }
    }, 1000);
  });
})();
