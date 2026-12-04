/* Low-latency 20 Hz state sender + 90ms buffered remote car interpolation.
 * The server batches every racer's state into one ``cars`` packet per tick:
 *   {g: race_gen, c: [[grid_slot, x, z, v, yaw, boosting, braking], ...]}
 * grid_slot -> user_id comes from the race grid (slotMap). */
window.NetSync = (function () {
  "use strict";

  const INTERP_DELAY_MS = 90;
  const MAX_EXTRAP_MS = 200;

  function create(socket, sendHz, slotMap) {
    const sendIntervalMs = 1000 / (sendHz || 20);
    let lastSendMs = 0;
    // Map<user_id, Array<{t, x, z, v, y, b, k}>>
    const buffers = new Map();

    function reset() {
      buffers.clear();
      lastSendMs = 0;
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

    function pushBatch(packet, localUserId, raceGen) {
      if (!packet || !Array.isArray(packet.c)) return;
      if (raceGen != null && packet.g !== raceGen) return; // packet from an older race
      for (let i = 0; i < packet.c.length; i++) {
        const row = packet.c[i];
        if (!row) continue;
        const uid = slotMap ? slotMap.get(row[0]) : row[0];
        if (!uid || uid === localUserId) continue;
        pushRemote({ u: uid, x: row[1], z: row[2], v: row[3], y: row[4], b: row[5], k: row[6] });
      }
    }

    function drop(userId) {
      buffers.delete(userId);
    }

    function pushRemote(pkt) {
      if (!pkt || !pkt.u) return;
      const now = performance.now();
      let buf = buffers.get(pkt.u);
      if (!buf) {
        buf = [];
        buffers.set(pkt.u, buf);
      }
      buf.push({
        t: now,
        x: Number(pkt.x) || 0,
        z: Number(pkt.z) || 0,
        v: Number(pkt.v) || 0,
        y: Number(pkt.y) || 0,
        b: !!pkt.b,
        k: !!pkt.k,
      });
      // Keep only the last 5 snapshots per car
      if (buf.length > 5) buf.shift();
    }

    function sampleRemote(userId, nowMs) {
      const buf = buffers.get(userId);
      if (!buf || buf.length === 0) return null;

      const renderTime = nowMs - INTERP_DELAY_MS;

      if (buf.length === 1) {
        const s = buf[0];
        const dtSec = Math.min(MAX_EXTRAP_MS, Math.max(0, nowMs - s.t)) / 1000;
        return {
          x: s.x,
          z: s.z + s.v * dtSec,
          v: s.v,
          yaw: s.y,
          boosting: s.b,
          braking: s.k,
        };
      }

      // Find bracketing snapshots [a, b] around renderTime
      for (let i = buf.length - 1; i >= 1; i--) {
        const a = buf[i - 1];
        const b = buf[i];
        if (renderTime >= a.t && renderTime <= b.t) {
          const span = Math.max(1, b.t - a.t);
          const alpha = (renderTime - a.t) / span;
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

      // If renderTime is ahead of newest snapshot, gently extrapolate up to MAX_EXTRAP_MS
      const latest = buf[buf.length - 1];
      if (renderTime > latest.t) {
        const extrapSec = Math.min(MAX_EXTRAP_MS, renderTime - latest.t) / 1000;
        return {
          x: latest.x,
          z: latest.z + latest.v * extrapSec,
          v: latest.v,
          yaw: latest.y,
          boosting: latest.b,
          braking: latest.k,
        };
      }

      const oldest = buf[0];
      return {
        x: oldest.x,
        z: oldest.z,
        v: oldest.v,
        yaw: oldest.y,
        boosting: oldest.b,
        braking: oldest.k,
      };
    }

    return { reset, maybeSendLocal, pushRemote, pushBatch, drop, sampleRemote };
  }

  return { create };
})();
