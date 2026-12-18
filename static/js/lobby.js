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

  // Every script this page needs, by the global it defines. A file that failed
  // to load (or was never uploaded to the server) must show up as a clear
  // notice, not as a race where nothing moves.
  const REQUIRED = {
    THREE: "js/vendor/three.min.js", io: "js/vendor/socket.io.min.js", Identity: "js/identity.js",
    GameSocket: "js/socket.js", RaceAudio: "js/audio.js", CarModels: "js/car_models.js",
    LobbyShowroom: "js/showroom3d.js", TrackCurve: "js/track_curve.js", RaceHUD: "js/hud.js",
    RacePhysics: "js/physics.js", StaticBatch: "js/static_batch.js", SceneryKit: "js/scenery_kit.js",
    Traffic: "js/traffic.js", RaceScene3D: "js/scene3d.js", NetSync: "js/net_sync.js",
  };
  const missingFiles = Object.keys(REQUIRED).filter(function (g) { return !window[g]; }).map(function (g) { return REQUIRED[g]; });
  if (missingFiles.length) {
    const msg = "Some game files did not load: " + missingFiles.join(", ") + ". Refresh the page; if this stays, the server is missing these files.";
    console.error("[speed-gt] " + msg);
    const bar = document.createElement("div");
    bar.setAttribute("role", "alert");
    bar.style.cssText = "position:fixed;left:0;right:0;top:0;z-index:99999;padding:10px 14px;background:#b91c1c;color:#fff;font:600 14px/1.4 system-ui,sans-serif;text-align:center";
    bar.textContent = "⚠️ " + msg;
    document.body.appendChild(bar);
  }

  // Errors inside the per-frame loop are reported once, not 60 times a second.
  const reportedErrors = {};
  function reportOnce(key, err) {
    if (reportedErrors[key]) return;
    reportedErrors[key] = true;
    console.error("[speed-gt] " + key + " failed:", err);
  }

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

  const vehicleCards = Array.from(document.querySelectorAll("#vehicle-picker .vehicle-card"));
  const modifyBtn = document.getElementById("modify-btn");
  const modifyOverlay = document.getElementById("modify-overlay");
  const modifyPreviewMount = document.getElementById("modify-preview-mount");
  const modifyDoneBtn = document.getElementById("modify-done-btn");
  const modifyModelName = document.getElementById("modify-model-name");
  const buildSummary = document.getElementById("build-summary");
  const garageModelTag = document.getElementById("garage-model-tag");
  const paintNameEl = document.getElementById("paint-name");

  const playerCountEl = document.getElementById("player-count");
  const playerListEl = document.getElementById("player-list");
  const trackPresetSelect = document.getElementById("track-preset-select");
  const botControls = document.getElementById("bot-controls");
  const soloHint = document.getElementById("solo-hint");
  document.querySelectorAll(".bot-add").forEach(function (btn) {
    btn.addEventListener("click", function () {
      socket.emit("add_bot", { code: ROOM_CODE, level: btn.dataset.level });
    });
  });
  const locationCards = Array.from(document.querySelectorAll("#location-picker .location-card"));
  const locationBlurb = document.getElementById("location-blurb");
  const LOCATIONS = window.ROOM_BOOT.locations || {};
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
  if (!socket) {
    // The Socket.IO library itself didn't load (network/filter problem):
    // say so instead of showing a lobby that can never work.
    const banner = document.getElementById("conn-banner");
    if (banner) {
      banner.textContent = "Couldn't load the game. Check your internet and reload the page.";
      banner.classList.remove("hidden");
    }
    return;
  }

  let currentRoom = null;
  const GARAGE = window.ROOM_BOOT.garage || { models: [], colors: [] };
  function labelOf(list, id, key) {
    const hit = (list || []).find(function (x) {
      return (key ? x[key] : x.id) === id;
    });
    return hit ? hit.label || hit.name : id;
  }
  function raceNumber(uid) {
    let h = 0;
    for (let i = 0; i < (uid || "").length; i++) h = (h * 31 + uid.charCodeAt(i)) >>> 0;
    return 2 + (h % 98);
  }
  // The player's car as shown in the garage; synced from the server roster.
  let myCar = {
    model: "gt",
    color: (GARAGE.colors[0] || {}).hex || "#c8102e",
    style: Object.assign({}, CarModels.DEFAULT_STYLE),
    number: raceNumber(userId),
  };
  let lastLocalCarEdit = -Infinity; // no local edit yet: accept server values at once
  let isSpectator = false;
  let controlsUnlocked = false;
  let rafId = null;
  let lastFrameMs = 0;

  // Debug hook (console): window.__sr.stats()
  window.__sr = {
    stats: function () { return scene3d ? scene3d.getStats() : null; },
    fps: 0,
    // Debug: jump the local car to a distance (metres) to inspect scenery.
    teleport: function (z) {
      if (physics && physics.state) {
        physics.state.z = z;
        physics.state.x = 0;
        if (scene3d) scene3d.snapCamera();
      }
    },
    pos: function () { return physics ? { x: physics.state.x, z: physics.state.z, v: physics.state.speed } : null; },
    traffic: function () { return activeObstacles.map(function (o) { return { id: o.id, x: o.x, z: +o.z.toFixed(1), kmh: Math.round(o.v * 5), kind: o.kind }; }); },
  };

  let showroom = LobbyShowroom.create(showroomMount);
  if (showroom) showroom.setCar(myCar);
  window.__sr.showroom = showroom; // console/debug: __sr.showroom.setAngle(1.57)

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
    if (showroom) showroom.setCar(myCar);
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
      showConn(""); // waiting for the player, not for the network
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
    Orientation.release();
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
    showConn("Joining room…");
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
      if (!isMuted && scene3d && currentRoom) RaceAudio.startAmbience(currentRoom.location);
    });
  }

  if (showResultsNowBtn) {
    showResultsNowBtn.addEventListener("click", function () {
      if (pendingResults) revealFinishOverlay(pendingResults);
    });
  }

  // ---- Mobile touch controls ----
  // Every control derives its state from the browser's own list of fingers
  // currently on it (e.targetTouches) on EVERY touch event, instead of keeping
  // its own add/remove bookkeeping. A missed "touchend" (palm touch, fast tap,
  // gesture swallowed by the browser) can therefore never leave a control stuck
  // on. As a backstop, when no finger is on the screen at all, everything is
  // released.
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

  const touchControlsList = [];

  // A simple hold button (steer left / steer right / boost).
  function holdControl(el, key) {
    let on = false;
    function apply(next) {
      if (next === on) return;
      on = next;
      el.classList.toggle("pressed", on);
      if (on) haptic(key === "boost" ? 25 : 8);
      setTouch(key, on);
    }
    function onTouch(e) {
      e.preventDefault();
      apply(e.targetTouches.length > 0);
    }
    ["touchstart", "touchmove", "touchend", "touchcancel"].forEach(function (type) {
      el.addEventListener(type, onTouch, { passive: false });
    });
    return { el: el, release: function () { apply(false); } };
  }

  // One vertical throttle: finger in the top half = GAS, bottom half = BRAKE.
  // Sliding between halves switches without lifting.
  function throttleControl(el) {
    const gasHalf = el.querySelector('[data-zone="up"]');
    const brakeHalf = el.querySelector('[data-zone="down"]');
    let gas = false;
    let brake = false;
    function apply(nextGas, nextBrake) {
      if (nextGas !== gas) {
        gas = nextGas;
        gasHalf.classList.toggle("pressed", gas);
        if (gas) haptic(8);
        setTouch("up", gas);
      }
      if (nextBrake !== brake) {
        brake = nextBrake;
        brakeHalf.classList.toggle("pressed", brake);
        if (brake) haptic(12);
        setTouch("down", brake);
      }
    }
    function onTouch(e) {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const mid = r.top + r.height / 2;
      let g = false;
      let b = false;
      for (let i = 0; i < e.targetTouches.length; i++) {
        if (e.targetTouches[i].clientY < mid) g = true;
        else b = true;
      }
      apply(g, b);
    }
    ["touchstart", "touchmove", "touchend", "touchcancel"].forEach(function (type) {
      el.addEventListener(type, onTouch, { passive: false });
    });
    return { el: el, release: function () { apply(false, false); } };
  }

  function releaseAllTouch() {
    touchControlsList.forEach(function (c) {
      c.release();
    });
  }

  if (touchControls) {
    const isTouch = "ontouchstart" in window || navigator.maxTouchPoints > 0;
    if (isTouch) {
      touchControls.classList.remove("hidden");
      document.body.classList.add("is-touch");
    }
    touchControls.querySelectorAll("[data-touch-key]").forEach(function (btn) {
      touchControlsList.push(holdControl(btn, btn.dataset.touchKey));
    });
    const throttle = document.getElementById("throttle");
    if (throttle) touchControlsList.push(throttleControl(throttle));

    // Backstop on EVERY touch anywhere: e.touches is the browser's list of all
    // fingers on the screen right now. A control that no live finger started on
    // is released, so a control whose own touchend was lost frees itself the
    // moment any other finger touches the screen.
    function reconcile(e) {
      const live = e.touches;
      touchControlsList.forEach(function (c) {
        for (let i = 0; i < live.length; i++) {
          if (c.el.contains(live[i].target)) return;
        }
        c.release();
      });
    }
    ["touchstart", "touchend", "touchcancel"].forEach(function (type) {
      window.addEventListener(type, reconcile, { passive: true });
    });
    window.addEventListener("blur", releaseAllTouch);
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) releaseAllTouch();
    });
    // Long-press on the race view must never open the browser's menu.
    raceStage.addEventListener("contextmenu", function (e) {
      e.preventDefault();
    });
  }

  // ---- Collision feedback, scaled by severity ----
  const impactFlash = document.getElementById("impact-flash");
  function impact(kind, x, z, side, obstacle) {
    if (!scene3d) return;
    if (kind === "full") {
      if (obstacle) RaceAudio.playBump(true);
      else RaceAudio.playCarBump(true);
      scene3d.triggerShake(0.95);
      scene3d.spawnEffect(x, z, "crash");
      haptic(70);
      if (impactFlash) {
        impactFlash.classList.remove("on");
        void impactFlash.offsetWidth; // restart the animation
        impactFlash.classList.add("on");
      }
    } else if (kind === "side") {
      if (obstacle) RaceAudio.playBump(false);
      else RaceAudio.playCarBump(false);
      scene3d.triggerShake(0.28);
      scene3d.spawnEffect(x + (side || 0) * 0.9, z, "spark");
      scene3d.spawnEffect(x + (side || 0) * 0.9, z + 0.8, "spark");
      haptic(22);
    } else if (kind === "graze") {
      RaceAudio.playScrape();
      scene3d.spawnEffect(x + (side || 0) * 0.9, z, "spark");
      haptic(8);
    } else if (kind === "shove") {
      RaceAudio.playCarBump(false);
      scene3d.triggerShake(0.2);
      haptic(15);
    }
  }

  // ---- Tilt steering (optional; buttons are the default) ----
  const Tilt = (function () {
    // Tilt steering is switched off for now: phones always use the buttons, and
    // a "tilt" choice saved by an older version is ignored. Set to true to bring
    // the garage toggle (templates/room.html) and tilt steering back.
    const TILT_ENABLED = false;
    const KEY = "speed_rush_steer";
    let mode = "buttons";
    try {
      mode = TILT_ENABLED && localStorage.getItem(KEY) === "tilt" ? "tilt" : "buttons";
    } catch (e) {
      /* storage blocked */
    }
    let raw = null;
    let neutral = 0;
    let listening = false;
    let gotEvent = false;
    let fellBack = false; // no sensor data this race: buttons shown instead

    function screenAngle() {
      const a = screen.orientation && typeof screen.orientation.angle === "number"
        ? screen.orientation.angle
        : window.orientation || 0;
      return ((a % 360) + 360) % 360;
    }
    // Degrees of "steering wheel" tilt, + = right, whichever way the phone is held.
    function onOrient(e) {
      if (e.beta === null || e.gamma === null) return;
      gotEvent = true;
      const ang = screenAngle();
      if (ang === 90) raw = e.beta;
      else if (ang === 270) raw = -e.beta;
      else if (ang === 180) raw = -e.gamma;
      else raw = e.gamma;
    }
    function start() {
      if (!listening) {
        window.addEventListener("deviceorientation", onOrient);
        listening = true;
      }
      fellBack = false;
      if (touchControls) touchControls.classList.toggle("tilt-mode", mode === "tilt");
      // iPhones forget the motion permission on reload: never leave a player
      // without steering — fall back to the buttons for this race.
      setTimeout(function () {
        if (mode === "tilt" && !gotEvent) {
          fellBack = true;
          if (touchControls) touchControls.classList.remove("tilt-mode");
          RaceHUD.showToast("Tilt needs permission: tap 📱 Tilt in the garage. Using buttons now.", 3200);
        }
      }, 2000);
    }
    function stop() {
      window.removeEventListener("deviceorientation", onOrient);
      listening = false;
      raw = null;
    }
    function recenter() {
      if (raw !== null) neutral = raw;
    }
    /* -1..1 for the physics, + = LEFT. Dead zone 3deg, full lock at ~22deg. */
    function value() {
      if (raw === null) return 0;
      const d = raw - neutral;
      const a = Math.abs(d);
      if (a < 3) return 0;
      const m = Math.min(1, (a - 3) / 19);
      return -Math.sign(d) * Math.pow(m, 1.15);
    }
    function requestPermission() {
      const DOE = window.DeviceOrientationEvent;
      if (!DOE) return Promise.resolve(false);
      if (typeof DOE.requestPermission === "function") {
        return DOE.requestPermission().then(function (r) { return r === "granted"; }).catch(function () { return false; });
      }
      return Promise.resolve(true);
    }
    function setMode(next) {
      mode = next;
      try {
        localStorage.setItem(KEY, next);
      } catch (e) {
        /* storage blocked */
      }
      paint();
    }
    function paint(note) {
      document.querySelectorAll("#steer-setting .seg-btn").forEach(function (b) {
        const on = b.dataset.mode === mode;
        b.classList.toggle("active", on);
        b.setAttribute("aria-checked", on ? "true" : "false");
      });
      const n = document.getElementById("steer-note");
      if (n) {
        n.textContent = note || (mode === "tilt"
          ? "Hold the phone like a steering wheel. It centres itself at GO; tap ⟲ to recenter."
          : "");
      }
      if (touchControls) touchControls.classList.toggle("tilt-mode", mode === "tilt");
    }
    function choose(next) {
      if (next === "buttons" || !TILT_ENABLED) {
        stop();
        setMode("buttons");
        return;
      }
      requestPermission().then(function (ok) {
        if (!ok) {
          setMode("buttons");
          paint("Motion sensor permission was not given, so tilt steering is off.");
          return;
        }
        gotEvent = false;
        start();
        setMode("tilt");
        setTimeout(function () {
          if (!gotEvent && mode === "tilt") {
            stop();
            setMode("buttons");
            paint("No tilt sensor found on this device — using buttons.");
          }
        }, 1800);
      });
    }
    document.querySelectorAll("#steer-setting .seg-btn").forEach(function (b) {
      b.addEventListener("click", function () {
        choose(b.dataset.mode);
      });
    });
    window.addEventListener("orientationchange", function () {
      setTimeout(recenter, 300);
    });
    paint();
    return {
      active: function () {
        return mode === "tilt" && !fellBack && document.body.classList.contains("is-touch");
      },
      start: start,
      recenter: recenter,
      value: value,
    };
  })();
  const tiltRecenterBtn = document.getElementById("tilt-recenter");
  if (tiltRecenterBtn) {
    tiltRecenterBtn.addEventListener("click", function () {
      Tilt.recenter();
      haptic(15);
      RaceHUD.showToast("Steering centred", 800);
    });
  }

  // ---- Landscape for phones ----
  // Browsers only allow a page to lock orientation from a tap and while in
  // full screen (Android Chrome / Samsung Internet / installed app). iPhone
  // Safari has no lock at all, so there the prompt explains how to rotate.
  const Orientation = (function () {
    const overlay = document.getElementById("rotate-overlay");
    const textEl = document.getElementById("rotate-text");
    const goBtn = document.getElementById("rotate-go-btn");
    const skipBtn = document.getElementById("rotate-skip-btn");
    const rotateBtn = document.getElementById("rotate-btn");
    const SKIP_KEY = "speed_rush_keep_portrait";
    const DEFAULT_TEXT = textEl ? textEl.textContent : "";
    const portraitQuery = window.matchMedia("(orientation: portrait)");
    const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent || "") ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    let lockedTo = null; // orientation we locked ("landscape" | "portrait")
    let weFullscreened = false;

    function isPhone() {
      return document.body.classList.contains("is-touch");
    }
    function inRace() {
      return !!scene3d && !raceStage.classList.contains("hidden");
    }
    function skipped() {
      try {
        return sessionStorage.getItem(SKIP_KEY) === "1";
      } catch (e) {
        return false;
      }
    }

    // Some in-app browsers never settle these promises (neither allow nor
    // refuse); cap the wait so the player always gets an answer.
    function withTimeout(promise, ms) {
      return Promise.race([
        promise,
        new Promise(function (_, reject) {
          setTimeout(function () {
            reject(new Error("timeout"));
          }, ms);
        }),
      ]);
    }

    async function lockTo(kind) {
      // requestFullscreen must start inside the tap: it is the first await.
      try {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
          await withTimeout(document.documentElement.requestFullscreen({ navigationUI: "hide" }), 1500);
          weFullscreened = true;
        }
      } catch (e) {
        /* full screen refused or unanswered: the lock below will likely fail too */
      }
      try {
        if (screen.orientation && screen.orientation.lock) {
          await withTimeout(screen.orientation.lock(kind), 1500);
          lockedTo = kind;
          return true;
        }
      } catch (e) {
        /* not supported here (iPhone) or not allowed */
      }
      return false;
    }

    function release() {
      if (lockedTo) {
        try {
          screen.orientation.unlock();
        } catch (e) {
          /* nothing locked */
        }
        lockedTo = null;
      }
      if (weFullscreened && document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(function () {});
      }
      weFullscreened = false;
      refresh();
    }

    function hideOverlay() {
      if (overlay) overlay.classList.add("hidden");
      if (textEl) textEl.textContent = DEFAULT_TEXT;
      if (goBtn) goBtn.classList.remove("hidden");
    }

    function refresh() {
      if (!overlay || !rotateBtn) return;
      const racing = isPhone() && inRace();
      rotateBtn.classList.toggle("hidden", !racing);
      if (racing && portraitQuery.matches && !skipped()) overlay.classList.remove("hidden");
      else hideOverlay();
    }

    function manualHint() {
      if (!textEl) return;
      textEl.textContent = isIOS
        ? "Turn your phone sideways. If the screen doesn't rotate, switch off Rotation Lock in Control Centre."
        : "Turn your phone sideways. If the screen doesn't rotate, switch on Auto-rotate in quick settings.";
      if (goBtn) goBtn.classList.add("hidden");
    }

    if (goBtn) {
      goBtn.addEventListener("click", function () {
        lockTo("landscape").then(function (ok) {
          if (ok) hideOverlay();
          else manualHint();
        });
      });
    }
    if (skipBtn) {
      skipBtn.addEventListener("click", function () {
        try {
          sessionStorage.setItem(SKIP_KEY, "1");
        } catch (e) {
          /* storage blocked */
        }
        hideOverlay();
      });
    }
    if (rotateBtn) {
      rotateBtn.addEventListener("click", function () {
        const target = portraitQuery.matches ? "landscape" : "portrait";
        lockTo(target).then(function (ok) {
          if (ok) return;
          if (target === "landscape") {
            if (overlay) overlay.classList.remove("hidden");
            manualHint();
          } else {
            RaceHUD.showToast("Turn your phone upright to play in portrait", 2200);
          }
        });
      });
    }

    const onChange = function () {
      refresh();
    };
    if (portraitQuery.addEventListener) portraitQuery.addEventListener("change", onChange);
    else if (portraitQuery.addListener) portraitQuery.addListener(onChange);
    document.addEventListener("fullscreenchange", function () {
      if (!document.fullscreenElement) {
        // Leaving full screen drops any orientation lock with it.
        weFullscreened = false;
        lockedTo = null;
      }
      refresh();
    });

    return { refresh: refresh, release: release };
  })();

  // ---- Invite: copy / share / WhatsApp ----
  // The room link joins directly: someone who opens it is seated with the name
  // this device already knows, or is asked for one first (name modal).
  const inviteUrl = window.location.origin + "/room/" + encodeURIComponent(ROOM_CODE);
  const inviteText = "Race me on Speed GT! Room code " + ROOM_CODE + " 🏎️";
  const shareLinkBtn = document.getElementById("share-link-btn");
  const whatsappBtn = document.getElementById("whatsapp-btn");

  function flash(btn, label) {
    const span = btn.querySelector("span");
    const old = span ? span.textContent : "";
    btn.classList.add("done");
    if (span) span.textContent = label;
    setTimeout(function () {
      btn.classList.remove("done");
      if (span) span.textContent = old;
    }, 1600);
  }

  function copyLink(btn) {
    const done = function () {
      flash(btn, "Copied!");
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(inviteUrl).then(done, function () {
        window.prompt("Copy this room link:", inviteUrl);
      });
    } else {
      window.prompt("Copy this room link:", inviteUrl);
    }
  }

  copyCodeBtn.addEventListener("click", function () {
    copyLink(copyCodeBtn);
  });
  if (shareLinkBtn) {
    shareLinkBtn.addEventListener("click", function () {
      if (navigator.share) {
        navigator.share({ title: "Speed GT", text: inviteText, url: inviteUrl }).catch(function (e) {
          if (!e || e.name !== "AbortError") copyLink(shareLinkBtn);
        });
      } else {
        copyLink(shareLinkBtn);
      }
    });
  }
  if (whatsappBtn) {
    whatsappBtn.href = "https://wa.me/?text=" + encodeURIComponent(inviteText + "\n" + inviteUrl);
  }

  // Name prompt for someone arriving from a shared link: say whose room it is.
  (function describeInvite() {
    const info = document.getElementById("room-invite-info");
    if (!info) return;
    fetch("/api/room/" + encodeURIComponent(ROOM_CODE), { cache: "no-store" })
      .then(function (r) {
        return r.json();
      })
      .then(function (d) {
        if (!d || !d.exists) return;
        const who = d.host_name ? d.host_name + " invited you to race" : "You've been invited to race";
        info.textContent = who + " · " + d.players + "/" + window.ROOM_BOOT.maxPlayers + " racers in the room";
      })
      .catch(function () {});
  })();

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
  // ---- Garage: vehicle picker + Modify Car ----
  function paintGarage() {
    vehicleCards.forEach(function (card) {
      const on = card.dataset.model === myCar.model;
      card.classList.toggle("active", on);
      card.setAttribute("aria-checked", on ? "true" : "false");
    });
    const modelName = labelOf(GARAGE.models, myCar.model);
    const tag = (GARAGE.models.find(function (m) { return m.id === myCar.model; }) || {}).tag || "";
    if (garageModelTag) garageModelTag.textContent = tag;
    if (modifyModelName) modifyModelName.textContent = modelName;
    const colorName = labelOf(GARAGE.colors, myCar.color, "hex");
    if (paintNameEl) paintNameEl.textContent = "· " + colorName;
    document.querySelectorAll("#modify-overlay [data-field]").forEach(function (row) {
      const field = row.dataset.field;
      const current = field === "color" ? myCar.color : myCar.style[field];
      row.querySelectorAll("[data-value]").forEach(function (chip) {
        chip.classList.toggle("active", chip.dataset.value === current);
      });
      if (field === "spoiler") row.classList.toggle("disabled", myCar.model === "formula");
    });
    if (buildSummary) {
      const bits = [
        colorName + " " + labelOf(GARAGE.finishes, myCar.style.finish),
        labelOf(GARAGE.rims, myCar.style.rims) + " · " + labelOf(GARAGE.rim_colors, myCar.style.rim_color),
      ];
      if (myCar.style.livery !== "none") bits.push(labelOf(GARAGE.liveries, myCar.style.livery));
      buildSummary.innerHTML = "";
      const swatch = document.createElement("span");
      swatch.className = "summary-swatch";
      swatch.style.background = myCar.color;
      buildSummary.appendChild(swatch);
      bits.forEach(function (b) {
        const chip = document.createElement("span");
        chip.className = "summary-chip";
        chip.textContent = b;
        buildSummary.appendChild(chip);
      });
    }
  }

  // The build is remembered on this device and re-applied in the next room.
  const CAR_KEY = "speed_rush_car";
  function saveCar() {
    try {
      localStorage.setItem(CAR_KEY, JSON.stringify({ model: myCar.model, color: myCar.color, style: myCar.style }));
    } catch (e) {
      /* storage blocked */
    }
  }
  let savedCarApplied = false;
  function applySavedCar(serverPlayer) {
    if (savedCarApplied) return;
    savedCarApplied = true;
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(CAR_KEY) || "null");
    } catch (e) {
      saved = null;
    }
    if (!saved || !serverPlayer) return;
    // Show it right away; the server confirms with the next roster update.
    if (saved.model) myCar.model = saved.model;
    if (saved.color) myCar.color = saved.color;
    myCar.style = Object.assign({}, CarModels.DEFAULT_STYLE, saved.style || {});
    lastLocalCarEdit = performance.now();
    refreshShowroom();
    paintGarage();
    if (saved.color && saved.color !== serverPlayer.car_color) {
      socket.emit("select_color", { code: ROOM_CODE, color: saved.color });
    }
    const payload = Object.assign({}, saved.style || {}, { model: saved.model });
    socket.emit("select_car_style", Object.assign({ code: ROOM_CODE }, payload));
  }

  function editCar(changes, payload, event) {
    if (changes.model) myCar.model = changes.model;
    if (changes.color) myCar.color = changes.color;
    if (changes.style) myCar.style = Object.assign({}, myCar.style, changes.style);
    lastLocalCarEdit = performance.now();
    saveCar();
    refreshShowroom();
    paintGarage();
    socket.emit(event || "select_car_style", Object.assign({ code: ROOM_CODE }, payload));
  }

  vehicleCards.forEach(function (card) {
    card.addEventListener("click", function () {
      if (card.dataset.model === myCar.model) return;
      editCar({ model: card.dataset.model }, { model: card.dataset.model });
    });
  });

  document.querySelectorAll("#modify-overlay [data-field]").forEach(function (row) {
    const field = row.dataset.field;
    row.addEventListener("click", function (e) {
      const chip = e.target.closest("[data-value]");
      if (!chip || row.classList.contains("disabled")) return;
      const value = chip.dataset.value;
      if (field === "color") {
        if (value !== myCar.color) editCar({ color: value }, { color: value }, "select_color");
      } else if (value !== myCar.style[field]) {
        const change = {};
        change[field] = value;
        editCar({ style: change }, change);
      }
    });
  });

  document.querySelectorAll(".modify-tab").forEach(function (tab) {
    tab.addEventListener("click", function () {
      document.querySelectorAll(".modify-tab").forEach(function (t) {
        t.classList.toggle("active", t === tab);
      });
      document.querySelectorAll(".modify-section").forEach(function (sec) {
        sec.classList.toggle("hidden", sec.dataset.tab !== tab.dataset.tab);
      });
    });
  });

  function openModify() {
    if (!modifyOverlay) return;
    modifyOverlay.classList.remove("hidden");
    document.body.classList.add("modal-open");
    if (showroom) {
      showroom.moveTo(modifyPreviewMount);
      showroom.resume();
    }
    paintGarage();
  }
  function closeModify() {
    if (!modifyOverlay || modifyOverlay.classList.contains("hidden")) return;
    modifyOverlay.classList.add("hidden");
    document.body.classList.remove("modal-open");
    if (showroom) showroom.moveTo(showroomMount);
  }
  if (modifyBtn) modifyBtn.addEventListener("click", openModify);
  if (modifyDoneBtn) modifyDoneBtn.addEventListener("click", closeModify);
  window.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && modifyOverlay && !modifyOverlay.classList.contains("hidden")) closeModify();
  });
  paintGarage();

  trackPresetSelect.addEventListener("change", function () {
    if (!isHost()) return;
    socket.emit("update_settings", { code: ROOM_CODE, track_preset: trackPresetSelect.value });
  });

  locationCards.forEach(function (card) {
    card.addEventListener("click", function () {
      if (!isHost() || (currentRoom && currentRoom.location === card.dataset.location)) return;
      // Start downloading that location's scenery right away.
      SceneryKit.load(card.dataset.location).catch(function () {});
      socket.emit("update_settings", { code: ROOM_CODE, location: card.dataset.location });
    });
  });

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
    const loc = room.location || "usa";
    locationCards.forEach(function (card) {
      const on = card.dataset.location === loc;
      card.classList.toggle("active", on);
      card.setAttribute("aria-checked", on ? "true" : "false");
      card.disabled = !isHost();
    });
    if (locationBlurb && LOCATIONS[loc]) locationBlurb.textContent = LOCATIONS[loc].blurb;
    // Preload only the chosen location's scenery (others are never fetched).
    if (window.SceneryKit) SceneryKit.load(loc).catch(function () {});

    startRaceBtn.classList.toggle("hidden", !isHost());
    waitingHostNote.classList.toggle("hidden", isHost());
    finishHostActions.classList.toggle("hidden", !isHost());
    finishGuestNote.classList.toggle("hidden", isHost());

    const lobbyish = room.state === "LOBBY" || room.state === "FINISHED";
    if (botControls) botControls.classList.toggle("hidden", !isHost() || !lobbyish);
    const humans = room.players.filter(function (p) { return !p.is_bot; }).length;
    if (soloHint) soloHint.classList.toggle("hidden", !(humans === 1 && room.players.length === 1));
    document.querySelectorAll(".bot-add").forEach(function (b) {
      b.disabled = room.players.length >= window.ROOM_BOOT.maxPlayers;
    });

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
      modelTag.className = "model-tag" + (p.is_bot ? " bot-tag" : "");
      modelTag.textContent = p.is_bot
        ? "🤖 " + (p.bot_level || "medium").replace(/^./, function (c) { return c.toUpperCase(); })
        : labelOf(GARAGE.models, p.car_model);
      left.appendChild(dot);
      left.appendChild(nameSpan);
      left.appendChild(modelTag);

      const right = document.createElement("div");
      if (p.is_bot && isHost() && (room.state === "LOBBY" || room.state === "FINISHED")) {
        const rm = document.createElement("button");
        rm.type = "button";
        rm.className = "bot-remove";
        rm.title = "Remove " + p.name;
        rm.textContent = "✕";
        rm.addEventListener("click", function () {
          socket.emit("remove_bot", { code: ROOM_CODE, user_id: p.user_id });
        });
        right.appendChild(rm);
      }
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

        // Server truth, except right after a local edit (an older roster
        // update may still be in flight and must not flicker the choice back).
        if (performance.now() - lastLocalCarEdit > 900) {
          myCar.color = p.car_color;
          myCar.model = p.car_model || "gt";
          myCar.style = Object.assign({}, CarModels.DEFAULT_STYLE, p.car_style || {});
          refreshShowroom();
          paintGarage();
        }
      }

      li.appendChild(left);
      li.appendChild(right);
      playerListEl.appendChild(li);
    });

    if (room.state === "LOBBY") {
      teardownRace();
      pendingRace = null;
      Orientation.release(); // lobby is usable upright again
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
    RaceAudio.stopAmbience();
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
    Orientation.refresh();
  }

  // The race needs its location's scenery module. It is normally preloaded
  // from the lobby; if not, wait for it (the 3-second countdown covers it).
  let pendingRace = null;
  // Race clock for moving traffic: performance.now() at GO (null before GO).
  let raceClockStart = null;
  let activeObstacles = [];
  // Traffic is decoration + hazards: if it ever fails, the race must go on.
  function moveTraffic(t) {
    if (!activeObstacles.length || !window.Traffic) return;
    try {
      Traffic.update(activeObstacles, t);
    } catch (e) {
      reportOnce("traffic", e);
    }
  }

  function startRace(payload, alreadyRacing) {
    const loc = payload.location || "usa";
    if (window.SceneryKit && !SceneryKit.get(loc)) {
      pendingRace = { payload: payload, racing: !!alreadyRacing };
      const meta = LOCATIONS[loc];
      showConn("Loading " + (meta ? meta.title : "track") + "…");
      SceneryKit.load(loc)
        .catch(function (e) {
          console.warn(e); // falls back to a plain landscape
        })
        .then(function () {
          if (!pendingRace || pendingRace.payload.race_gen !== payload.race_gen) return;
          const p = pendingRace;
          pendingRace = null;
          showConn("");
          // GO happened while loading: start the traffic clock from that moment
          if (p.racing && p.goAt) p.payload.elapsed_ms = (p.payload.elapsed_ms || 0) + (performance.now() - p.goAt);
          launchRaceStage(p.payload, p.racing);
        });
      return;
    }
    launchRaceStage(payload, alreadyRacing);
  }

  function launchRaceStage(payload, alreadyRacing) {
    teardownRace();
    activeRaceGen = payload.race_gen;
    resultsShownGen = null;
    RaceHUD.resetCache();
    releaseAllTouch();
    closeModify();
    if (showroom) showroom.pause();
    finishOverlay.classList.add("hidden");
    lobbyView.classList.add("hidden");
    raceStage.classList.remove("hidden");

    activeTrackLength = payload.track_length;
    activeObstacles = (payload.items || []).filter(function (it) { return it.type === "obstacle"; });
    // Joined mid-race: traffic is already elapsed_ms into its drive.
    raceClockStart = alreadyRacing ? performance.now() - (payload.elapsed_ms || 0) : null;
    moveTraffic(alreadyRacing ? (payload.elapsed_ms || 0) / 1000 : 0);
    activePhysicsCfg = payload.physics;
    // Mountain locations: the road itself climbs (Config.LOCATIONS[...].altitude).
    const locMeta = LOCATIONS[payload.location || "usa"] || {};
    activeTrackCurve = TrackCurve.create(payload.track_seed, activeTrackLength, {
      climbPerKm: locMeta.climb_per_km || 0,
      altitude: locMeta.altitude || null,
    });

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
      payload.location || "usa",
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
          // Effects scale with how hard the hit was (physics reports the kind).
          onBump: function (x, z, isDirectCrash, kind) {
            impact(kind || (isDirectCrash ? "full" : "side"), x, z, 0, true);
          },
          onCarBump: function (x, z, kind, heavy, side) {
            impact(kind === "full" && !heavy ? "side" : kind, x, z, side, false);
          },
          onNearMiss: function (label) {
            RaceAudio.playNearMiss();
            RaceHUD.showToast("😮 " + label + " +speed", 900);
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
    Orientation.refresh();
    RaceAudio.startAmbience(payload.location || "usa");
    if (Tilt.active()) {
      Tilt.start();
      Tilt.recenter();
    }
  }

  function raceLoop(nowMs) {
    rafId = requestAnimationFrame(raceLoop);
    const workStart = performance.now();
    frameGapMs = nowMs - lastFrameMs;
    const dt = Math.min(frameGapMs / 1000, 0.05);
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
          remotePositions.push({ id: p.user_id, x: sample.x, z: sample.z, v: sample.v });
          if (sample.z > leadZ) {
            leadZ = sample.z;
            leadX = sample.x;
          }
        }
      });
    }

    // Move traffic to where it is at this moment of the race (same on every screen)
    // Traffic runs on the server's race clock once car packets arrive (the
    // clock the bots see), else on the local clock started at GO.
    const serverMs = netSync ? netSync.raceMs(nowMs) : null;
    moveTraffic(serverMs !== null ? Math.max(0, serverMs) / 1000 : raceClockStart === null ? 0 : (nowMs - raceClockStart) / 1000);

    if (physics && !isSpectator) {
      physics.setTilt(Tilt.active() ? Tilt.value() : null);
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
          activePhysicsCfg ? activePhysicsCfg.base_max_speed : 50,
          st.boostTimer > 0,
          st.drafting,
          { accelerating: st.accelerating, braking: st.braking, drifting: st.driftingHard }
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
    const frameWork = performance.now() - workStart;
    workMs += frameWork;
    if (frameWork > worstWorkMs) worstWorkMs = frameWork;
    if (frameGapMs > worstGapMs) worstGapMs = frameGapMs;
    fpsFrames++;
    if (nowMs - fpsSince >= 1000) {
      window.__sr.fps = Math.round((fpsFrames * 1000) / (nowMs - fpsSince));
      window.__sr.frameMs = Math.round((workMs / fpsFrames) * 100) / 100;
      window.__sr.worstFrameMs = Math.round(worstGapMs);
      window.__sr.worstWorkMs = Math.round(worstWorkMs * 10) / 10;
      window.__sr.netGapMs = netSync ? Math.round(netSync.takeMaxGap()) : 0;
      if (perfBox) {
        perfBox.textContent = window.__sr.fps + " fps · worst frame " + window.__sr.worstFrameMs +
          " ms · JS " + window.__sr.frameMs + "/" + window.__sr.worstWorkMs + " ms · net gap " + window.__sr.netGapMs + " ms · buffer " + (netSync ? Math.round(netSync.bufferMs()) : 0) + " ms";
      }
      workMs = 0;
      worstWorkMs = 0;
      worstGapMs = 0;
      fpsFrames = 0;
      fpsSince = nowMs;
    }
  }
  let fpsFrames = 0;
  let workMs = 0;
  let worstWorkMs = 0;
  let worstGapMs = 0;
  let frameGapMs = 0;
  let fpsSince = performance.now();
  // ?perf=1 shows a small live overlay: fps, worst frame gap (a hitch shows
  // up here), JS work per frame (avg/worst) and the biggest gap between car
  // packets (network jitter). Off by default.
  const perfBox = /[?&]perf=1\b/.test(location.search) ? (function () {
    const el = document.createElement("div");
    el.style.cssText = "position:fixed;left:8px;bottom:8px;z-index:9999;padding:4px 8px;border-radius:6px;" +
      "background:rgba(0,0,0,.6);color:#a7f3d0;font:12px/1.3 ui-monospace,monospace;pointer-events:none";
    document.body.appendChild(el);
    return el;
  })() : null;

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
  // Until the server confirms our seat, the page says what it is doing: a lobby
  // that silently never connected is exactly what looked like "I'm in the
  // room at 0/8 but nobody can see me".
  showConn("Connecting to game server…");
  let connectFailures = 0;
  setTimeout(function () {
    if (!joined && !leaving && !blocked) showConn("Still connecting… check your internet connection. Retrying.");
  }, 8000);
  socket.on("connect_error", function () {
    connectFailures++;
    if (!leaving && !blocked && connectFailures >= 3) {
      showConn("Can't reach the game server. Retrying… (check your internet connection)");
    }
  });

  socket.on("connect", function () {
    connDot.className = "conn-dot ok";
    connectFailures = 0;
    showConn("Joining room…");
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
    if (data.room.state === "LOBBY" || data.room.state === "FINISHED") applySavedCar(data.you);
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
        startRace(race, race.state === "RACING");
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
    startRace(payload, false);
  });

  socket.on("race_go", function (data) {
    if (pendingRace && data && data.race_gen === pendingRace.payload.race_gen) {
      pendingRace.racing = true; // still loading scenery: start unlocked
      pendingRace.goAt = performance.now();
      return;
    }
    if (!scene3d || (data && data.race_gen !== activeRaceGen)) return;
    controlsUnlocked = true;
    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
    RaceAudio.playCountdown(true);
    raceClockStart = performance.now(); // traffic starts driving at GO
    if (!isSpectator) RaceAudio.startEngine();
    if (Tilt.active()) Tilt.recenter(); // straight-ahead = how the phone is held at GO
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
