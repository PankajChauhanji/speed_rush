/* Client-side 60 FPS arcade car physics:
 * - Fair relative collisions:
 *     * Full rear-end crash (dx < 1.15) drops speed near zero like a standstill impact
 *     * Side-swipe graze (1.15 <= dx < 2.2) keeps fair momentum (0.65x) with gentle side push
 * - Touch/mobile input API (`setTouchKey`) alongside keyboard controls
 * - Tracks casual fun stats (boosts, fuel, bumps, draft_sec) for podium awards
 */
window.RacePhysics = (function () {
  "use strict";

  function create(cfg, trackLength, items, startPos, trackCurve, callbacks) {
    const keys = {
      up: false,
      down: false,
      left: false,
      right: false,
    };

    const state = {
      x: startPos.x || 0,
      z: startPos.z || 0,
      speed: 0,
      yaw: 0,
      steerInput: 0,
      roll: 0,
      pitch: 0,
      fuel: cfg.fuel_max,
      boostCharges: 0,
      boostTimer: 0,
      boostDuration: cfg.boost_duration_sec,
      bumpGrace: 0,
      braking: false,
      accelerating: false,
      draftCharge: 0,
      drafting: false,
      scrapingRail: false,
      driftingHard: false,
      finished: false,
      stats: { boosts: 0, fuel: 0, bumps: 0, draft_sec: 0 },
    };

    const collectedIds = new Set();
    const bumpedIds = new Set();

    function tryActivateBoost() {
      if (state.finished) return;
      if (state.boostTimer > 0) return;
      if (state.boostCharges <= 0) return;
      if (state.fuel <= 0.5) {
        if (callbacks.onToast) callbacks.onToast("⛽ Need fuel to boost!", 1200);
        return;
      }
      state.boostCharges -= 1;
      state.boostTimer = cfg.boost_duration_sec;
      state.stats.boosts += 1;
      if (callbacks.onBoostIgnite) callbacks.onBoostIgnite();
      if (callbacks.onToast) callbacks.onToast("⚡ FULL THROTTLE BOOST!", 1100);
    }

    function setTouchKey(name, pressed) {
      if (name === "boost") {
        if (pressed) tryActivateBoost();
        return;
      }
      if (name in keys) keys[name] = !!pressed;
    }

    function onKeyDown(e) {
      if (e.code === "ArrowUp" || e.code === "KeyW") keys.up = true;
      else if (e.code === "ArrowDown" || e.code === "KeyS") keys.down = true;
      else if (e.code === "ArrowLeft" || e.code === "KeyA") keys.left = true;
      else if (e.code === "ArrowRight" || e.code === "KeyD") keys.right = true;
      else if (e.code === "Space") {
        e.preventDefault();
        tryActivateBoost();
      } else if (e.code === "KeyH" && callbacks.onHorn) {
        callbacks.onHorn();
      } else if (e.key >= "1" && e.key <= "4" && callbacks.onEmojiKey) {
        callbacks.onEmojiKey(Number(e.key) - 1);
      }
    }

    function onKeyUp(e) {
      if (e.code === "ArrowUp" || e.code === "KeyW") keys.up = false;
      else if (e.code === "ArrowDown" || e.code === "KeyS") keys.down = false;
      else if (e.code === "ArrowLeft" || e.code === "KeyA") keys.left = false;
      else if (e.code === "ArrowRight" || e.code === "KeyD") keys.right = false;
    }

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    function destroy() {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    }

    function step(rawDt, controlsUnlocked, remoteCars) {
      const dt = Math.min(rawDt, 0.05);

      if (!controlsUnlocked) {
        state.speed = 0;
        state.yaw = 0;
        state.roll = 0;
        state.pitch = 0;
        state.steerInput = 0;
        return state;
      }

      if (state.bumpGrace > 0) state.bumpGrace = Math.max(0, state.bumpGrace - dt);
      if (state.boostTimer > 0) state.boostTimer = Math.max(0, state.boostTimer - dt);

      const isBoosting = state.boostTimer > 0 && state.fuel > 0;
      if (state.fuel <= 0 && state.boostTimer > 0) state.boostTimer = 0;

      // Slipstream / drafting detection
      let inSlipstreamZone = false;
      if (!state.finished && state.speed > 18 && remoteCars && remoteCars.length > 0) {
        for (let i = 0; i < remoteCars.length; i++) {
          const rc = remoteCars[i];
          const dz = rc.z - state.z;
          const dx = Math.abs(rc.x - state.x);
          if (dz > 4.0 && dz < 28.0 && dx < 2.4) {
            inSlipstreamZone = true;
            break;
          }
        }
      }
      if (inSlipstreamZone && (keys.up || isBoosting)) {
        state.draftCharge = Math.min(1, state.draftCharge + dt * 1.25);
      } else {
        state.draftCharge = Math.max(0, state.draftCharge - dt * 1.8);
      }
      state.drafting = state.draftCharge >= 0.75;
      if (state.drafting) state.stats.draft_sec += dt;

      const draftMult = state.drafting ? (cfg.draft_bonus_mult || 1.12) : 1.0;
      const baseTop = cfg.base_max_speed * draftMult;
      const maxSpeed =
        state.fuel <= 0
          ? cfg.limp_max_speed
          : isBoosting
          ? cfg.boost_max_speed
          : baseTop;

      const boostMult = cfg.boost_accel_mult || 2.0;
      state.braking = false;
      state.accelerating = false;
      state.scrapingRail = false;
      state.driftingHard = false;

      if (state.finished) {
        const cruiseSpeed = 18.0;
        if (state.speed > cruiseSpeed) {
          state.speed = Math.max(cruiseSpeed, state.speed - cfg.coast_decel * 2.0 * dt);
        } else {
          state.speed = Math.min(cruiseSpeed, state.speed + cfg.accel_rate * 0.5 * dt);
        }
        state.z += state.speed * dt;
        state.x += (0 - state.x) * Math.min(1, dt * 1.6);
        state.yaw *= 0.85;
        state.roll *= 0.85;
        state.pitch *= 0.85;
        state.steerInput = 0;
        state.drafting = false;
        return state;
      }

      if (isBoosting) {
        state.accelerating = true;
        state.speed += cfg.accel_rate * boostMult * dt;
      } else if (keys.up) {
        state.accelerating = true;
        const speedRatio = Math.min(1, state.speed / Math.max(1, maxSpeed));
        const smoothCurve = 1.0 - 0.35 * speedRatio;
        const draftAccel = state.drafting ? 1.25 : 1.0;
        state.speed += cfg.accel_rate * smoothCurve * draftAccel * dt;
      } else if (keys.down) {
        state.braking = true;
        state.speed -= cfg.brake_rate * dt;
      } else {
        state.speed -= cfg.coast_decel * dt;
      }

      if (state.speed > maxSpeed) {
        state.speed = Math.max(maxSpeed, state.speed - cfg.coast_decel * 1.8 * dt);
      }
      if (state.speed < 0) state.speed = 0;

      if (isBoosting) {
        state.fuel = Math.max(0, state.fuel - cfg.fuel_drain_boost * dt);
      } else if (keys.up && state.speed > 1) {
        state.fuel = Math.max(0, state.fuel - cfg.fuel_drain_drive * dt);
      }

      // Lateral steering (+X = screen left, -X = screen right)
      const steerDir = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
      state.steerInput += (steerDir - state.steerInput) * Math.min(1, dt * 12);
      const steerFactor = Math.min(1, 0.35 + state.speed / 16);
      if (steerDir !== 0 && state.speed > 0.5) {
        state.x += steerDir * cfg.steer_speed * steerFactor * dt;
      }

      let curvePush = 0;
      if (trackCurve && state.speed > 8) {
        const k = trackCurve.sample(state.z).curvature;
        curvePush = -k * state.speed * state.speed * 0.42;
        state.x += curvePush * dt;
        if (Math.abs(curvePush) > 2.2) state.driftingHard = true;
      }

      const targetYaw = steerDir * 0.17 * steerFactor - curvePush * 0.015;
      state.yaw += (targetYaw - state.yaw) * Math.min(1, dt * 11);

      const targetRoll = (-steerDir * 0.095 + curvePush * 0.012) * steerFactor;
      const targetPitch = isBoosting
        ? -0.055
        : state.accelerating && state.speed < maxSpeed * 0.92
        ? -0.025
        : state.braking && state.speed > 3
        ? 0.05
        : 0;
      state.roll += (targetRoll - state.roll) * Math.min(1, dt * 10);
      state.pitch += (targetPitch - state.pitch) * Math.min(1, dt * 10);

      const edgeLimit = cfg.road_half_width - 1.15;
      if (state.x < -edgeLimit) {
        state.x = -edgeLimit;
        state.speed *= 0.985;
        if (state.speed > 12) state.scrapingRail = true;
      } else if (state.x > edgeLimit) {
        state.x = edgeLimit;
        state.speed *= 0.985;
        if (state.speed > 12) state.scrapingRail = true;
      }

      state.z += state.speed * dt;

      // Road items: Fuel cans, Speed boosters, Relative-collision Standing Vehicles
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const dz = item.z - state.z;
        if (dz < -7) continue;
        if (dz > 9) break;

        const dx = Math.abs(item.x - state.x);
        if (item.type === "fuel") {
          if (!collectedIds.has(item.id) && dx < 2.0 && Math.abs(dz) < 2.6) {
            collectedIds.add(item.id);
            state.fuel = Math.min(cfg.fuel_max, state.fuel + cfg.fuel_can_refill);
            state.stats.fuel += 1;
            if (callbacks.onPickup) callbacks.onPickup(item);
            if (callbacks.onToast) callbacks.onToast("⛽ +" + Math.round(cfg.fuel_can_refill) + "% Fuel!", 1000);
          }
        } else if (item.type === "boost") {
          if (!collectedIds.has(item.id) && dx < 2.0 && Math.abs(dz) < 2.6) {
            collectedIds.add(item.id);
            if (state.boostCharges < cfg.max_boost_charges) {
              state.boostCharges += 1;
              if (callbacks.onPickup) callbacks.onPickup(item);
              if (callbacks.onToast) {
                callbacks.onToast("⚡ Speed Booster Ready (" + state.boostCharges + "/" + cfg.max_boost_charges + ")", 1100);
              }
            } else {
              if (callbacks.onToast) callbacks.onToast("⚡ Boost Tank Full (Press SPACE!)", 1000);
            }
          }
        } else if (item.type === "obstacle") {
          if (state.bumpGrace <= 0 && !bumpedIds.has(item.id) && dx < 2.2 && Math.abs(dz) < 3.9) {
            bumpedIds.add(item.id);
            state.bumpGrace = cfg.obstacle_grace_sec;
            state.stats.bumps += 1;

            // Fair relative collision: direct rear-end hit (dx < 1.15) stops car near zero;
            // side-swipe graze (dx >= 1.15) keeps fair momentum!
            const isDirectRearCrash = dx < 1.15 && dz > -1.0;
            if (isDirectRearCrash) {
              state.speed = Math.max(1.5, state.speed * (cfg.obstacle_rear_crash_mult || 0.08));
              state.boostTimer = 0; // crash cancels active boost
              const pushDir = state.x >= item.x ? 1 : -1;
              state.x = Math.max(-edgeLimit, Math.min(edgeLimit, state.x + pushDir * 1.6));
              if (callbacks.onBump) callbacks.onBump(state.x, state.z, true);
              if (callbacks.onToast) callbacks.onToast("💥 Direct Crash! Restarting speed…", 1300);
            } else {
              state.speed *= cfg.obstacle_sideswipe_mult || 0.65;
              const pushDir = state.x >= item.x ? 1 : -1;
              state.x = Math.max(-edgeLimit, Math.min(edgeLimit, state.x + pushDir * 1.15));
              if (callbacks.onBump) callbacks.onBump(state.x, state.z, false);
              if (callbacks.onToast) callbacks.onToast("⚡ Side-swiped a parked vehicle!", 1000);
            }
          }
        }
      }

      if (!state.finished && state.z >= trackLength) {
        state.finished = true;
        if (callbacks.onFinish) callbacks.onFinish(state);
      }

      return state;
    }

    return { state, step, setTouchKey, destroy };
  }

  return { create };
})();
