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
  const touchBoost = document.getElementById("touch-boost");

  const rankEl = document.getElementById("hud-rank");
  const totalEl = document.getElementById("hud-total");
  const distKmEl = document.getElementById("hud-dist-km");
  const progressFill = document.getElementById("hud-progress-fill");
  const progressDots = document.getElementById("hud-progress-dots");
  const standingsList = document.getElementById("hud-standings-list");

  const speedEl = document.getElementById("hud-speed");
  const speedArc = document.getElementById("hud-speed-arc");
  const speedoEl = document.getElementById("hud-speedo");
  const SPEEDO_MAX_KMH = 425; // boost tops out at 380 (+ slipstream)

  // Speedometer dial: a tick every 25 km/h, labelled every 100. The arc runs
  // 270 degrees clockwise from bottom-left (135 deg) to bottom-right (405 deg).
  (function buildSpeedoTicks() {
    const g = document.getElementById("speedo-ticks");
    if (!g) return;
    const NS = "http://www.w3.org/2000/svg";
    const steps = SPEEDO_MAX_KMH / 25;
    for (let i = 0; i <= steps; i++) {
      const kmh = i * 25;
      const major = kmh % 100 === 0;
      const a = ((135 + (270 * i) / steps) * Math.PI) / 180;
      const r1 = major ? 40 : 43;
      const r2 = 46.5;
      const line = document.createElementNS(NS, "line");
      line.setAttribute("x1", (60 + r1 * Math.cos(a)).toFixed(2));
      line.setAttribute("y1", (60 + r1 * Math.sin(a)).toFixed(2));
      line.setAttribute("x2", (60 + r2 * Math.cos(a)).toFixed(2));
      line.setAttribute("y2", (60 + r2 * Math.sin(a)).toFixed(2));
      line.setAttribute("class", major ? "speedo-tick major" : "speedo-tick");
      g.appendChild(line);
      if (major) {
        const t = document.createElementNS(NS, "text");
        t.setAttribute("x", (60 + 33 * Math.cos(a)).toFixed(2));
        t.setAttribute("y", (60 + 33 * Math.sin(a)).toFixed(2));
        t.setAttribute("class", "speedo-label");
        t.textContent = String(kmh);
        g.appendChild(t);
      }
    }
  })();
  const draftBadge = document.getElementById("hud-draft-badge");
  const speedLines = document.getElementById("speed-lines-overlay");
  const minimapCanvas = document.getElementById("minimap-canvas");
  const minimapCtx = minimapCanvas ? minimapCanvas.getContext("2d") : null;
  const proximityBar = document.getElementById("proximity-bar");

  const altEl = document.getElementById("hud-alt");
  const altValEl = document.getElementById("hud-alt-val");
  const altPlaceEl = document.getElementById("hud-alt-place");

  const toastEl = document.getElementById("race-toast");
  const graceBanner = document.getElementById("grace-banner");
  const victoryBanner = document.getElementById("victory-banner");
  const victoryText = document.getElementById("victory-text");

  let toastTimer = null;
  let graceTimer = null;
  let lastStandingsMs = 0;
  let lastMinimapMs = 0;
  let lastStandingsSig = "";
  let lastProxSig = "";

  // The HUD runs every frame; touching the DOM only when a value really
  // changes avoids style recalcs/layout on every frame.
  const cache = new Map();
  function setText(el, val) {
    if (!el) return;
    const key = el.id || el;
    if (cache.get(key) === val) return;
    cache.set(key, val);
    el.textContent = val;
  }
  function setWidth(el, pct) {
    if (!el) return;
    const key = (el.id || "") + ":w";
    const v = Math.round(pct * 2) / 2; // half-percent steps are invisible
    if (cache.get(key) === v) return;
    cache.set(key, v);
    el.style.width = v + "%";
  }
  // Meter fills are driven by a CSS variable so the same element can run
  // horizontally (desktop) or vertically (phone rail).
  function setFill(el, pct) {
    if (!el) return;
    const key = (el.id || "") + ":f";
    const v = Math.round(pct * 2) / 2;
    if (cache.get(key) === v) return;
    cache.set(key, v);
    el.style.setProperty("--fill", v + "%");
  }
  function setClass(el, cls, on) {
    if (!el) return;
    const key = (el.id || "") + ":" + cls;
    if (cache.get(key) === on) return;
    cache.set(key, on);
    el.classList.toggle(cls, on);
  }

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
    const close = [];
    racers.forEach(function (r) {
      if (r.isLocal) return;
      const behind = state.z - r.z;
      if (behind > 1.5 && behind < 28) close.push({ r: r, m: Math.round(behind) });
    });
    const sig = close.map(function (c) { return c.r.user_id + c.m; }).join("|");
    if (sig === lastProxSig) return;
    lastProxSig = sig;
    proximityBar.textContent = "";
    close.forEach(function (c) {
      const chip = document.createElement("div");
      chip.className = "prox-arrow";
      chip.style.borderColor = c.r.color;
      chip.textContent = "▼ " + (c.r.name || "Racer").slice(0, 10) + " · " + c.m + "m behind";
      proximityBar.appendChild(chip);
    });
  }

  function update(state, trackLength, racers, trackCurve) {
    const pct = Math.max(0, Math.min(100, Math.round(state.fuel)));
    setText(fuelPct, pct + "%");
    setFill(fuelBar, pct);
    const low = pct <= 25;
    setClass(fuelBar, "low", low);
    setClass(fuelBar, "amber", !low && pct <= 50);
    setClass(fuelTile, "low-pulse", low);
    setClass(lowFuelBadge, "hidden", !low);
    if (low) setText(lowFuelBadge, pct === 0 ? "EMPTY" : "LOW");

    for (let i = 0; i < boostSlots.length; i++) {
      const on = i < state.boostCharges;
      if (boostSlots[i]._on !== on) {
        boostSlots[i]._on = on;
        boostSlots[i].classList.toggle("filled", on);
      }
    }
    const isBoosting = state.boostTimer > 0;
    setClass(boostTile, "boosting", isBoosting);
    setClass(speedoEl, "boosting", isBoosting);
    setClass(touchBoost, "ready", !isBoosting && state.boostCharges > 0);
    setClass(touchBoost, "firing", isBoosting);
    setText(boostStatus, isBoosting ? "BOOST!" : state.boostCharges > 0 ? "SPACE" : "—");
    setFill(
      boostActiveBar,
      isBoosting ? Math.max(0, Math.min(100, (state.boostTimer / state.boostDuration) * 100)) : 0
    );

    const kmh = Math.round(Math.max(0, state.speed) * 5);
    setText(speedEl, String(kmh));
    if (speedArc) {
      const offset = Math.round((100 - Math.min(1, kmh / SPEEDO_MAX_KMH) * 100) * 2) / 2;
      if (cache.get("arc") !== offset) {
        cache.set("arc", offset);
        speedArc.setAttribute("stroke-dashoffset", String(offset));
      }
    }
    setClass(draftBadge, "hidden", !state.drafting);
    setClass(speedLines, "active", isBoosting || state.drafting);

    const coveredKm = Math.min(trackLength, Math.max(0, state.z)) / 1000;
    setText(distKmEl, coveredKm.toFixed(2) + " / " + (trackLength / 1000).toFixed(1) + " km");

    const now = performance.now();
    if (now - lastMinimapMs >= 33) {
      lastMinimapMs = now;
      drawMiniMap(state, trackCurve, racers);
    }

    if (racers && racers.length > 0 && now - lastStandingsMs > 150) {
      lastStandingsMs = now;
      updateProximityArrows(state, racers);

      const sorted = racers.slice().sort(function (a, b) {
        return b.z - a.z;
      });
      const leaderZ = sorted[0].z;
      const myRank = sorted.findIndex(function (r) {
        return r.isLocal;
      });
      setText(rankEl, myRank >= 0 ? String(myRank + 1) : "-");
      setText(totalEl, String(sorted.length));
      setWidth(progressFill, Math.max(0, Math.min(100, (state.z / trackLength) * 100)));

      // Rebuild the dots/standings only when what they show has changed.
      const sig = sorted
        .map(function (r) {
          return r.user_id + ":" + Math.round((r.z / trackLength) * 200) + ":" + Math.round(Math.max(0, leaderZ - r.z));
        })
        .join("|");
      if (sig === lastStandingsSig) return;
      lastStandingsSig = sig;

      progressDots.textContent = "";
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
        const frag = document.createDocumentFragment();
        sorted.forEach(function (r, idx) {
          const row = document.createElement("div");
          row.className = "standing-chip" + (r.isLocal ? " is-you" : "");
          const gapM = Math.max(0, leaderZ - r.z);

          const posSpan = document.createElement("span");
          posSpan.className = "st-pos";
          posSpan.textContent = String(idx + 1);

          const dot = document.createElement("span");
          dot.className = "st-dot";
          dot.style.background = r.color;

          const nameSpan = document.createElement("span");
          nameSpan.className = "st-name";
          nameSpan.textContent = (r.name || "Racer").slice(0, 10);

          const gapSpan = document.createElement("span");
          gapSpan.className = "st-gap" + (idx === 0 ? " leader" : gapM <= 30 ? " close" : "");
          gapSpan.textContent = idx === 0 ? "LEAD" : formatGap(gapM);

          row.appendChild(posSpan);
          row.appendChild(dot);
          row.appendChild(nameSpan);
          row.appendChild(gapSpan);
          frag.appendChild(row);
        });
        standingsList.textContent = "";
        standingsList.appendChild(frag);
      }
    }
  }

  /* Forget cached DOM values (new race: elements may have been reset). */
  function resetCache() {
    cache.clear();
    lastStandingsSig = "";
    lastProxSig = "";
    boostSlots.forEach(function (el) { el._on = undefined; });
  }

  function showToast(msg, durationMs) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.add("hidden");
    }, durationMs || 1500);
  }

  /* Mountain locations: show "⛰ 1,240 m  Devprayag". Pass null to hide. */
  function setAltitude(meters, place) {
    if (!altEl) return;
    if (meters === null || meters === undefined) {
      setClass(altEl, "hidden", true);
      return;
    }
    setClass(altEl, "hidden", false);
    setText(altValEl, Math.round(meters).toLocaleString("en-US") + " m");
    setText(altPlaceEl, place || "");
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
    setAltitude,
    resetCache,
    startGraceCountdown,
    clearGraceCountdown,
    showVictoryBanner,
    hideVictoryBanner,
  };
})();
