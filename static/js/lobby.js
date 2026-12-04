/* Main room coordinator: 3D Showroom, Car Model/Color/Decal Pickers, Emotes/Horn, Touch Controls, Awards. */
(function () {
  "use strict";

  const ROOM_CODE = window.ROOM_BOOT.code;
  const ALLOWED_EMOJIS = window.ROOM_BOOT.allowedEmojis || ["🔥", "😂", "💨", "👋"];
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
  const hornBtn = document.getElementById("horn-btn");
  const emojiBtns = Array.from(document.querySelectorAll(".emote-btn"));
  const showResultsNowBtn = document.getElementById("show-results-now-btn");
  const touchControls = document.getElementById("touch-controls");

  const countdownOverlay = document.getElementById("countdown-overlay");
  const countdownText = document.getElementById("countdown-text");
  const spectatorBanner = document.getElementById("spectator-banner");

  const finishOverlay = document.getElementById("finish-overlay");
  const finishResultsList = document.getElementById("finish-results-list");
  const finishHostActions = document.getElementById("finish-host-actions");
  const finishGuestNote = document.getElementById("finish-guest-note");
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
    const name = Identity.getName();
    if (!name) {
      nameModal.classList.remove("hidden");
      modalNameInput.focus();
      return;
    }
    nameModal.classList.add("hidden");
    socket.emit("join_room", { code: ROOM_CODE, name: name, user_id: userId });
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

  if (hornBtn) {
    hornBtn.addEventListener("click", function () {
      sendEmote("horn", "📯");
    });
  }

  emojiBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      sendEmote("emoji", btn.dataset.emoji);
    });
  });

  if (showResultsNowBtn) {
    showResultsNowBtn.addEventListener("click", function () {
      if (pendingResults) revealFinishOverlay(pendingResults);
    });
  }

  // Mobile Touch Controls binding
  if (touchControls) {
    const isTouch = "ontouchstart" in window || navigator.maxTouchPoints > 0;
    if (isTouch) touchControls.classList.remove("hidden");
    touchControls.querySelectorAll("[data-touch-key]").forEach(function (btn) {
      const key = btn.dataset.touchKey;
      const down = function (e) {
        e.preventDefault();
        if (physics) physics.setTouchKey(key, true);
      };
      const up = function (e) {
        e.preventDefault();
        if (physics) physics.setTouchKey(key, false);
      };
      btn.addEventListener("touchstart", down, { passive: false });
      btn.addEventListener("touchend", up, { passive: false });
      btn.addEventListener("touchcancel", up, { passive: false });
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

  leaveBtn.addEventListener("click", function () {
    RaceAudio.stopEngine();
    socket.emit("leave_room", { code: ROOM_CODE });
    window.location.href = "/";
  });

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

  function renderLobby(room) {
    currentRoom = room;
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
      lobbyView.classList.remove("hidden");
      raceStage.classList.add("hidden");
      finishOverlay.classList.add("hidden");
      if (showroom) showroom.resize();
    }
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
    activeTrackCurve = null;
    controlsUnlocked = false;
    RaceHUD.clearGraceCountdown();
    countdownOverlay.classList.add("hidden");
    spectatorBanner.classList.add("hidden");
  }

  function launchRaceStage(payload, alreadyRacing) {
    teardownRace();
    finishOverlay.classList.add("hidden");
    lobbyView.classList.add("hidden");
    raceStage.classList.remove("hidden");

    activeTrackLength = payload.track_length;
    activePhysicsCfg = payload.physics;
    activeTrackCurve = TrackCurve.create(payload.track_seed, activeTrackLength);

    const myEntry = payload.grid.find(function (g) {
      return g.user_id === userId;
    });
    isSpectator = !myEntry;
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
    netSync = NetSync.create(socket, payload.physics.state_send_hz);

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
          onEmojiKey: function (idx) {
            if (ALLOWED_EMOJIS[idx]) sendEmote("emoji", ALLOWED_EMOJIS[idx]);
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
  }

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
    finishOverlay.classList.remove("hidden");
  }

  // ---------- Socket.IO Events ----------
  socket.on("connect", function () {
    connDot.className = "conn-dot ok";
    joinNow();
  });

  socket.on("disconnect", function () {
    connDot.className = "conn-dot err";
  });

  socket.on("error", function (data) {
    lobbyError.textContent = (data && data.message) || "Something went wrong.";
  });

  socket.on("room_joined", function (data) {
    lobbyError.textContent = "";
    renderLobby(data.room);
    if (data.active_race) {
      launchRaceStage(data.active_race, data.active_race.state === "RACING");
    }
  });

  socket.on("room_update", function (room) {
    renderLobby(room);
  });

  socket.on("race_countdown", function (payload) {
    launchRaceStage(payload, false);
  });

  socket.on("race_go", function () {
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

  socket.on("car_state", function (pkt) {
    if (netSync) netSync.pushRemote(pkt);
  });

  socket.on("player_emote", function (data) {
    if (!data) return;
    if (data.kind === "horn") RaceAudio.playHorn();
    RaceHUD.spawnFloatingReaction(data.name || "Racer", data.color || "#38bdf8", data.val || "📯");
  });

  socket.on("player_finished", function (info) {
    if (info.user_id !== userId) {
      RaceHUD.showToast("🏁 " + info.name + " finished #" + info.place + "!", 1800);
    }
  });

  socket.on("finish_grace_started", function (data) {
    RaceHUD.startGraceCountdown(data.seconds || 20);
  });

  socket.on("race_ended", function (data) {
    RaceHUD.clearGraceCountdown();
    pendingResults = data.results || [];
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
