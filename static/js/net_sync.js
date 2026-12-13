/* Low-latency 20 Hz state sender + buffered remote car interpolation on SERVER time.
 * The server batches every racer's state into one ``cars`` packet per tick:
 *   {g: race_gen, t: race_ms, c: [[grid_slot, x, z, v, yaw, boosting, braking], ...]}
 * grid_slot -> user_id comes from the race grid (slotMap).
 *
 * Smoothness: snapshots are placed on the server's race clock (``t``), mapped
 * to local time with a clock offset (the lowest arrival delay seen over the
 * last few seconds, smoothed). Network jitter - packets arriving bunched or
 * late - therefore never shows up as cars stopping and jumping, as it did
 * when snapshots were stamped with their arrival time.
 * raceMs(now) gives that same race clock to the rest of the game (traffic). */
window.NetSync = (function () {
  "use strict";

  // Interpolation buffer ADAPTS to each player's connection: just enough to
  // hide its jitter (measured), so good Wi-Fi gets ~70 ms of delay and a
  // jittery mobile link gets up to 180 ms instead of stutter.
  const MIN_DELAY_MS = 60;
  const MAX_DELAY_MS = 180;
  const START_DELAY_MS = 100;
  const MAX_EXTRAP_MS = 200;
  const MAX_SIDE_EXTRAP_MS = 100;   // sideways: only briefly, a lane change ends
  const MAX_SIDE_SPEED = 14;        // m/s, a bit above full steering
  const MAX_SNAPSHOTS = 10;
  const OFFSET_WINDOW = 90; // ~3 s of packets for the offset / jitter estimate

  function create(socket, sendHz, slotMap) {
    const sendIntervalMs = 1000 / (sendHz || 20);
    let lastSendMs = 0;
    // Map<user_id, Array<{t, x, z, v, y, b, k}>>  (t = local ms on the server timeline)
    const buffers = new Map();
    // Clock offset: local performance.now() - server race ms
    const offSamples = [];
    const spread = [];
    let offset = null;
    let delayMs = START_DELAY_MS;
    let tickMs = 1000 / 30;
    let lastServerT = null;
    // Debug / perf overlay: biggest gap between packets in the last window
    let lastPacketAt = 0;
    let maxGapMs = 0;

    function reset() {
      buffers.clear();
      lastSendMs = 0;
      offSamples.length = 0;
      offset = null;
      delayMs = START_DELAY_MS;
      lastServerT = null;
      lastPacketAt = 0;
      maxGapMs = 0;
    }

    function maybeSendLocal(nowMs, state) {
      if (nowMs - lastSendMs < sendIntervalMs) return;
      if (!socket.connected) return; // never queue stale positions while offline
      lastSendMs = nowMs;
      socket.emit("car_state", {
        x: Math.round(state.x * 100) / 100,
        z: Math.round(state.z * 100) / 100,
        v: Math.round(state.speed * 10) / 10,
        y: Math.round(state.yaw * 1000) / 1000,
        b: state.boostTimer > 0 ? 1 : 0,
        k: state.braking ? 1 : 0,
      });
    }

    function noteServerTime(tServer, arrival) {
      const sample = arrival - tServer;
      offSamples.push(sample);
      if (offSamples.length > OFFSET_WINDOW) offSamples.shift();
      let lo = Infinity;
      for (let i = 0; i < offSamples.length; i++) if (offSamples[i] < lo) lo = offSamples[i];
      // Jump at once to a lower (faster) estimate only at the start; otherwise
      // glide, so a changing estimate never makes cars visibly speed up / slow down.
      if (offset === null) offset = lo;
      else offset += (lo - offset) * 0.1;

      // Server tick spacing, from the newest packet seen (reordered packets
      // must not inflate it)
      if (lastServerT === null || tServer > lastServerT) {
        if (lastServerT !== null) tickMs += (Math.min(200, tServer - lastServerT) - tickMs) * 0.05;
        lastServerT = tServer;
      }

      // Jitter = how much later than the fastest packet the slow ones arrive
      // (90th percentile over the window). Buffer = that + 1.5 ticks.
      if (offSamples.length >= 15) {
        spread.length = 0;
        for (let i = 0; i < offSamples.length; i++) spread.push(offSamples[i] - lo);
        spread.sort(function (a, b) { return a - b; });
        const p90 = spread[Math.floor(spread.length * 0.9)];
        const target = Math.max(MIN_DELAY_MS, Math.min(MAX_DELAY_MS, p90 + tickMs * 1.5));
        // Change the buffer gently: a fast change would visibly speed up or
        // slow down every remote car. Grow <= 1.5 ms, shrink <= 0.5 ms per
        // packet (at most ~4.5% / ~1.5% of real time).
        const diff = target - delayMs;
        delayMs += diff > 0 ? Math.min(diff, 1.5) : Math.max(diff, -0.5);
      }
    }

    function pushBatch(packet, localUserId, raceGen) {
      if (!packet || !Array.isArray(packet.c)) return;
      if (raceGen != null && packet.g !== raceGen) return; // packet from an older race
      const arrival = performance.now();
      if (lastPacketAt) maxGapMs = Math.max(maxGapMs, arrival - lastPacketAt);
      lastPacketAt = arrival;
      let stamp = arrival; // older servers without ``t``: arrival time
      if (typeof packet.t === "number" && isFinite(packet.t)) {
        noteServerTime(packet.t, arrival);
        stamp = packet.t + offset;
      }
      for (let i = 0; i < packet.c.length; i++) {
        const row = packet.c[i];
        if (!row) continue;
        const uid = slotMap ? slotMap.get(row[0]) : row[0];
        if (!uid || uid === localUserId) continue;
        pushSnapshot(uid, stamp, row[1], row[2], row[3], row[4], row[5], row[6]);
      }
    }

    function drop(userId) {
      buffers.delete(userId);
    }

    function pushSnapshot(uid, t, x, z, v, y, b, k) {
      let buf = buffers.get(uid);
      if (!buf) {
        buf = [];
        buffers.set(uid, buf);
      }
      const snap = { t: t, x: Number(x) || 0, z: Number(z) || 0, v: Number(v) || 0, y: Number(y) || 0, b: !!b, k: !!k };
      // Usually newest; a reordered packet is slotted into place (still useful)
      let i = buf.length;
      while (i > 0 && buf[i - 1].t > t) i--;
      if (i > 0 && buf[i - 1].t === t) return; // duplicate
      if (i === 0 && buf.length >= MAX_SNAPSHOTS) return; // older than everything kept
      buf.splice(i, 0, snap);
      if (buf.length > MAX_SNAPSHOTS) buf.shift();
    }

    // Kept for callers that push a single car (tests / older code paths)
    function pushRemote(pkt) {
      if (!pkt || !pkt.u) return;
      pushSnapshot(pkt.u, performance.now(), pkt.x, pkt.z, pkt.v, pkt.y, pkt.b, pkt.k);
    }

    function sampleRemote(userId, nowMs) {
      const buf = buffers.get(userId);
      if (!buf || buf.length === 0) return null;

      const renderTime = nowMs - delayMs;

      if (buf.length === 1) {
        const s = buf[0];
        const dtSec = Math.min(MAX_EXTRAP_MS, Math.max(0, renderTime - s.t)) / 1000;
        return { x: s.x, z: s.z + s.v * dtSec, v: s.v, yaw: s.y, boosting: s.b, braking: s.k };
      }

      // Find bracketing snapshots [a, b] around renderTime
      for (let i = buf.length - 1; i >= 1; i--) {
        const a = buf[i - 1];
        const b = buf[i];
        if (renderTime >= a.t && renderTime <= b.t) {
          const alpha = (renderTime - a.t) / Math.max(1, b.t - a.t);
          return {
            x: a.x + (b.x - a.x) * alpha,
            z: a.z + (b.z - a.z) * alpha,
            v: a.v + (b.v - a.v) * alpha,
            yaw: a.y + (b.y - a.y) * alpha,
            boosting: b.b,
            braking: b.k,
          };
        }
      }

      // Ahead of the newest snapshot (late packet): keep moving - forward at
      // its speed, sideways briefly at its recent lateral speed - instead of
      // freezing and then snapping when the packet lands.
      const latest = buf[buf.length - 1];
      if (renderTime > latest.t) {
        const ahead = renderTime - latest.t;
        const extrapSec = Math.min(MAX_EXTRAP_MS, ahead) / 1000;
        const prev = buf[buf.length - 2];
        let xv = (latest.x - prev.x) / Math.max(1, latest.t - prev.t) * 1000;
        xv = Math.max(-MAX_SIDE_SPEED, Math.min(MAX_SIDE_SPEED, xv));
        const sideSec = Math.min(MAX_SIDE_EXTRAP_MS, ahead) / 1000;
        return { x: latest.x + xv * sideSec, z: latest.z + latest.v * extrapSec, v: latest.v, yaw: latest.y, boosting: latest.b, braking: latest.k };
      }

      const oldest = buf[0];
      return { x: oldest.x, z: oldest.z, v: oldest.v, yaw: oldest.y, boosting: oldest.b, braking: oldest.k };
    }

    /* Server race clock in ms for a local timestamp (null until the first packet). */
    function raceMs(nowMs) {
      return offset === null ? null : nowMs - offset;
    }

    /* Current interpolation buffer in ms (perf overlay). */
    function bufferMs() {
      return delayMs;
    }

    /* Biggest gap between car packets since the last call (perf overlay). */
    function takeMaxGap() {
      const g = maxGapMs;
      maxGapMs = 0;
      return g;
    }

    return { reset, maybeSendLocal, pushRemote, pushBatch, drop, sampleRemote, raceMs, takeMaxGap, bufferMs };
  }

  return { create };
})();
