/* Remote-car smoothness + delay under network jitter: runs the real static/js/net_sync.js.
 *   node tests/net_sync_smooth.js
 * A car accelerates/decelerates (30-50 m/s) and weaves across lanes; the
 * server sends 30 packets/s stamped with race time, which ARRIVE with
 * jitter (uniform 0..J ms, plus 3% late spikes of 2J). Rendering at 60 fps
 * we measure, per jitter level, the buffer the client settles on (= added
 * delay) and the worst error between on-screen and true speed, forward and
 * sideways, while driving normally; and separately the biggest one-frame
 * position correction around a 150 ms network stall (plus one out-of-order
 * packet).
 * Prints JSON {"<J>": {bufferMs, fwdErr, sideErr, minStep, stallSnapM}}. */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const src = fs.readFileSync(path.join(__dirname, "..", "static/js/net_sync.js"), "utf8");

function run(J) {
  let now = 0;
  const sb = { window: {}, Math, performance: { now: () => now }, isFinite };
  vm.createContext(sb);
  vm.runInContext(src, sb);
  const sync = sb.window.NetSync.create({ connected: false, emit() {} }, 20, new Map([[1, "car"]]));
  const TICK = 1000 / 30, LAT = 50;
  const zAt = (t) => { t /= 1000; return 40 * t - 10 * Math.cos(t) + 10; };
  const vAt = (t) => 40 + 10 * Math.sin(t / 1000);
  const xAt = (t) => 3.5 * Math.sin((t / 1000) * 1.6);
  const xvAt = (t) => 3.5 * 1.6 * Math.cos((t / 1000) * 1.6);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const pk = [];
  for (let k = 0; k < 30 * 14; k++) {
    const t = k * TICK;
    let a = t + LAT + rnd() * J;
    if (rnd() < 0.03) a += 2 * J;
    if (k >= 300 && k < 305) a = 305 * TICK + LAT + J;   // 150 ms stall, then a burst
    pk.push({ a, p: { g: 1, t: Math.round(t), c: [[1, xAt(t), zAt(t), vAt(t), 0, 0, 0]] } });
  }
  [pk[200], pk[201]] = [pk[201], pk[200]];
  pk.sort((x, y) => x.a - y.a);
  let i = 0, lz = null, lx = null, fwd = 0, side = 0, minStep = Infinity, snap = 0, bufAtStall = 0;
  const STALL_FROM = 9800, STALL_TO = 11800;
  for (now = 0; now < 13500; now += 1000 / 60) {
    while (i < pk.length && pk[i].a <= now) sync.pushBatch(pk[i++].p, "me", 1);
    const s = sync.sampleRemote("car", now);
    if (!s) continue;
    if (now > 4000 && lz !== null) {           // after the estimates settle
      const shown = now - sync.bufferMs() - LAT; // the moment the car shows
      const stepErr = Math.abs((s.z - lz) - vAt(shown) / 60);
      minStep = Math.min(minStep, s.z - lz);
      if (now >= STALL_FROM && now <= STALL_TO) {
        snap = Math.max(snap, stepErr);
      } else {
        if (now < STALL_FROM) bufAtStall = sync.bufferMs();
        fwd = Math.max(fwd, Math.abs((s.z - lz) * 60 - vAt(shown)));
        side = Math.max(side, Math.abs((s.x - lx) * 60 - xvAt(shown)));
      }
    }
    lz = s.z; lx = s.x;
  }
  return { bufferMs: Math.round(bufAtStall), fwdErr: +fwd.toFixed(1), sideErr: +side.toFixed(1),
           minStep: +minStep.toFixed(3), stallSnapM: +snap.toFixed(2) };
}
const out = {};
for (const J of [10, 40, 80]) out[J] = run(J);
console.log(JSON.stringify(out));
