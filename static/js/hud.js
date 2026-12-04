/* Top HUD controller + Curve Radar + Overtake Proximity Arrows + Floating Group Reactions. */
window.RaceHUD = (function () {
  "use strict";

  const fuelTile = document.getElementById("hud-fuel-tile");
  const fuelBar = document.getElementById("hud-fuel-bar");
  const fuelPct = document.getElementById("hud-fuel-pct");
  const lowFuelBadge = document.getElementById("hud-low-fuel-badge");

  const boostTile = document.getElementById("hud-boost-tile");
  const boostStatus = document.getElementById("hud-boost-status");
  const boostSlots = Array.from(document.querySelectorAll("#hud-boost-slots .boost-slot"));
  const boostActiveBar = document.getElementById("hud-boost-active-bar");

  const rankEl = document.getElementById("hud-rank");
  const totalEl = document.getElementById("hud-total");
  const distKmEl = document.getElementById("hud-dist-km");
  const progressFill = document.getElementById("hud-progress-fill");
  const progressDots = document.getElementById("hud-progress-dots");
  const standingsList = document.getElementById("hud-standings-list");

  const speedEl = document.getElementById("hud-speed");
  const draftBadge = document.getElementById("hud-draft-badge");
  const speedLines = document.getElementById("speed-lines-overlay");
  const minimapCanvas = document.getElementById("minimap-canvas");
  const minimapCtx = minimapCanvas ? minimapCanvas.getContext("2d") : null;
  const proximityBar = document.getElementById("proximity-bar");
  const reactionLayer = document.getElementById("floating-reactions");

  const toastEl = document.getElementById("race-toast");
  const graceBanner = document.getElementById("grace-banner");
  const victoryBanner = document.getElementById("victory-banner");
  const victoryText = document.getElementById("victory-text");

  let toastTimer = null;
  let graceTimer = null;
  let lastStandingsMs = 0;

  function formatGap(metersBehind) {
    if (metersBehind <= 1) return "0 m";
    if (metersBehind >= 1000) return "-" + (metersBehind / 1000).toFixed(2) + " km";
    return "-" + Math.round(metersBehind) + " m";
  }

  function drawMiniMap(state, trackCurve, racers) {
    if (!minimapCtx || !trackCurve) return;
    const w = minimapCanvas.width;
    const h = minimapCanvas.height;
    minimapCtx.clearRect(0, 0, w, h);

    minimapCtx.fillStyle = "rgba(11, 17, 32, 0.78)";
    minimapCtx.beginPath();
    minimapCtx.roundRect(0, 0, w, h, 16);
    minimapCtx.fill();

    const origin = trackCurve.sample(state.z);
    const cosH = Math.cos(origin.heading);
    const sinH = Math.sin(origin.heading);
    const scale = 0.42;
    const baseX = w / 2;
    const baseY = h * 0.78;

    function project(wx, wz) {
      const dx = wx - origin.cx;
      const dz = wz - origin.cz;
      const fwd = sinH * dx + cosH * dz;
      const left = cosH * dx - sinH * dz;
      return { px: baseX - left * scale, py: baseY - fwd * scale };
    }

    minimapCtx.strokeStyle = "rgba(148, 163, 184, 0.85)";
    minimapCtx.lineWidth = 10;
    minimapCtx.lineCap = "round";
    minimapCtx.lineJoin = "round";
    minimapCtx.beginPath();
    let started = false;
    for (let ds = -35; ds <= 230; ds += 8) {
      const p = trackCurve.sample(state.z + ds);
      const pt = project(p.cx, p.cz);
      if (!started) {
        minimapCtx.moveTo(pt.px, pt.py);
        started = true;
      } else {
        minimapCtx.lineTo(pt.px, pt.py);
      }
    }
    minimapCtx.stroke();

    minimapCtx.strokeStyle = "rgba(248, 250, 252, 0.55)";
    minimapCtx.lineWidth = 2;
    minimapCtx.stroke();

    if (racers) {
      racers.forEach(function (r) {
        if (Math.abs(r.z - state.z) > 240) return;
        const wp = trackCurve.toWorld(r.x || 0, r.z, 0);
        const pt = project(wp.x, wp.z);
        minimapCtx.fillStyle = r.color;
        minimapCtx.beginPath();
        minimapCtx.arc(pt.px, pt.py, r.isLocal ? 5.5 : 4.2, 0, Math.PI * 2);
        minimapCtx.fill();
        minimapCtx.strokeStyle = "#ffffff";
        minimapCtx.lineWidth = r.isLocal ? 2 : 1.2;
        minimapCtx.stroke();
      });
    }
  }

  function updateProximityArrows(state, racers) {
    if (!proximityBar || !racers) return;
    proximityBar.innerHTML = "";
    racers.forEach(function (r) {
      if (r.isLocal) return;
      const behind = state.z - r.z;
      if (behind > 1.5 && behind < 28) {
        const chip = document.createElement("div");
        chip.className = "prox-arrow";
        chip.style.borderColor = r.color;
        chip.textContent = "▼ " + (r.name || "Racer").slice(0, 10) + " · " + Math.round(behind) + "m behind";
        proximityBar.appendChild(chip);
      }
    });
  }

  function spawnFloatingReaction(name, color, symbol) {
    if (!reactionLayer) return;
    const el = document.createElement("div");
    el.className = "float-emote";
    el.style.left = (22 + Math.random() * 56) + "%";
    el.innerHTML =
      '<span class="fe-sym">' + symbol + '</span>' +
      '<span class="fe-name" style="color:' + color + '">' + name.slice(0, 12) + "</span>";
    reactionLayer.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 1900);
  }

  function update(state, trackLength, racers, trackCurve) {
    const pct = Math.max(0, Math.min(100, Math.round(state.fuel)));
    fuelPct.textContent = pct + "%";
    fuelBar.style.width = pct + "%";
    fuelBar.classList.remove("amber", "low");
    if (pct <= 25) {
      fuelBar.classList.add("low");
      fuelTile.classList.add("low-pulse");
      lowFuelBadge.classList.remove("hidden");
      lowFuelBadge.textContent = pct === 0 ? "EMPTY — LIMP SPEED!" : "LOW FUEL!";
    } else if (pct <= 50) {
      fuelBar.classList.add("amber");
      fuelTile.classList.remove("low-pulse");
      lowFuelBadge.classList.add("hidden");
    } else {
      fuelTile.classList.remove("low-pulse");
      lowFuelBadge.classList.add("hidden");
    }

    boostSlots.forEach(function (el, idx) {
      el.classList.toggle("filled", idx < state.boostCharges);
    });
    const isBoosting = state.boostTimer > 0;
    boostTile.classList.toggle("boosting", isBoosting);
    boostStatus.textContent = isBoosting
      ? "BOOST!"
      : state.boostCharges > 0
      ? "PRESS SPACE"
      : "COLLECT ⚡";
    const boostPct = isBoosting
      ? Math.max(0, Math.min(100, (state.boostTimer / state.boostDuration) * 100))
      : 0;
    boostActiveBar.style.width = boostPct + "%";

    speedEl.textContent = Math.round(Math.max(0, state.speed) * 5);
    if (draftBadge) draftBadge.classList.toggle("hidden", !state.drafting);
    if (speedLines) speedLines.classList.toggle("active", isBoosting || state.drafting);

    const coveredKm = Math.min(trackLength, Math.max(0, state.z)) / 1000;
    const totalKm = trackLength / 1000;
    if (distKmEl) {
      distKmEl.textContent = coveredKm.toFixed(2) + " / " + totalKm.toFixed(1) + " km";
    }

    drawMiniMap(state, trackCurve, racers);

    const now = performance.now();
    if (racers && racers.length > 0 && now - lastStandingsMs > 120) {
      lastStandingsMs = now;
      updateProximityArrows(state, racers);

      const sorted = racers.slice().sort(function (a, b) {
        return b.z - a.z;
      });
      const leaderZ = sorted[0].z;
      const myRank = sorted.findIndex(function (r) {
        return r.isLocal;
      });
      rankEl.textContent = myRank >= 0 ? String(myRank + 1) : "-";
      totalEl.textContent = String(sorted.length);

      const myProg = Math.max(0, Math.min(100, (state.z / trackLength) * 100));
      progressFill.style.width = myProg + "%";

      progressDots.innerHTML = "";
      sorted.forEach(function (r) {
        const dot = document.createElement("span");
        dot.className = "progress-dot";
        dot.style.left = Math.max(0, Math.min(100, (r.z / trackLength) * 100)) + "%";
        dot.style.background = r.color;
        if (r.isLocal) {
          dot.style.zIndex = "3";
          dot.style.transform = "translate(-50%, -50%) scale(1.25)";
        }
        progressDots.appendChild(dot);
      });

      if (standingsList) {
        standingsList.innerHTML = "";
        sorted.forEach(function (r, idx) {
          const row = document.createElement("div");
          row.className = "standing-chip" + (r.isLocal ? " is-you" : "");
          const gapM = Math.max(0, leaderZ - r.z);

          const posSpan = document.createElement("span");
          posSpan.className = "st-pos";
          posSpan.textContent = idx === 0 ? "👑 1" : "#" + (idx + 1);

          const dot = document.createElement("span");
          dot.className = "st-dot";
          dot.style.background = r.color;

          const nameSpan = document.createElement("span");
          nameSpan.className = "st-name";
          nameSpan.textContent = (r.name || "Racer").slice(0, 10);

          const gapSpan = document.createElement("span");
          gapSpan.className = "st-gap" + (idx === 0 ? " leader" : gapM <= 30 ? " close" : "");
          gapSpan.textContent =
            idx === 0 ? "LEADER" : (gapM <= 30 ? "🔥 " : "") + formatGap(gapM);

          row.appendChild(posSpan);
          row.appendChild(dot);
          row.appendChild(nameSpan);
          row.appendChild(gapSpan);
          standingsList.appendChild(row);
        });
      }
    }
  }

  function showToast(msg, durationMs) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.add("hidden");
    }, durationMs || 1500);
  }

  function startGraceCountdown(seconds) {
    if (graceTimer) clearInterval(graceTimer);
    let left = seconds;
    graceBanner.textContent = "🏁 1st place finished! Race ends in " + left + "s…";
    graceBanner.classList.remove("hidden");
    graceTimer = setInterval(function () {
      left -= 1;
      if (left <= 0) {
        clearInterval(graceTimer);
        graceBanner.classList.add("hidden");
      } else {
        graceBanner.textContent = "🏁 1st place finished! Race ends in " + left + "s…";
      }
    }, 1000);
  }

  function clearGraceCountdown() {
    if (graceTimer) clearInterval(graceTimer);
    graceBanner.classList.add("hidden");
  }

  function showVictoryBanner(secondsLeft) {
    if (!victoryBanner || !victoryText) return;
    victoryText.textContent = "🏁 Race Complete! Enjoy the victory lap — results in " + secondsLeft + "s";
    victoryBanner.classList.remove("hidden");
  }

  function hideVictoryBanner() {
    if (victoryBanner) victoryBanner.classList.add("hidden");
  }

  return {
    update,
    showToast,
    spawnFloatingReaction,
    startGraceCountdown,
    clearGraceCountdown,
    showVictoryBanner,
    hideVictoryBanner,
  };
})();
