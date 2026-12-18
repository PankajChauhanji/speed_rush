/* True 3D Arc-Length Curvy Road Spline for Speed GT.
 *
 * Precomputes a smooth, deterministic winding highway with genuine sweeping
 * left/right turns, S-chicanes, and rolling hills from `trackSeed`.
 *
 * Coordinate contract (matches physics.js & scene3d.js):
 * - Forward tangent T = (sin(h), 0, cos(h))
 * - Screen-LEFT normal L = (cos(h), 0, -sin(h))  (+localX = left, -localX = right)
 * - curvature(s) = dh/ds  (>0 turns left, <0 turns right)
 */
window.TrackCurve = (function () {
  "use strict";

  /* opts (optional, used by mountain locations):
   *   climbPerKm - total road height gained per km of track (metres)
   *   altitude   - [[u, metres], ...] real altitude by track fraction u (0..1);
   *                the road climbs in the same shape (steep where altitude jumps)
   * Without opts the road only rolls gently, exactly as before. */
  function create(seed, maxDistance, opts) {
    const sSeed = Number(seed) || 12345;
    const climbTable = opts && opts.altitude && opts.altitude.length > 1 && opts.climbPerKm > 0 ? opts.altitude : null;
    const climbTotal = climbTable ? opts.climbPerKm * ((maxDistance || 5000) / 1000) : 0;
    const STEP = 2.0;
    const zMin = -100;
    const zMax = Math.max(2000, (maxDistance || 5000) + 1000);
    const count = Math.ceil((zMax - zMin) / STEP) + 2;

    const cx = new Float32Array(count);
    const cy = new Float32Array(count);
    const cz = new Float32Array(count);
    const heading = new Float32Array(count);
    const curv = new Float32Array(count);
    const pitch = new Float32Array(count);

    // Seeded pseudo-random generator (mulberry32)
    let a = sSeed >>> 0;
    function rand() {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    // Build a sequence of sweeping corners, S-chicanes, and straights
    // Each segment: { startS, endS, peakCurv }
    const segments = [];
    let cursorS = 95; // keep starting grid straight & crisp
    let lastDir = rand() < 0.5 ? 1 : -1;
    while (cursorS < zMax - 120) {
      const segType = rand();
      if (segType < 0.25) {
        // Short straightaway
        cursorS += 70 + rand() * 80;
      } else if (segType < 0.65) {
        // Sweeping arcade turn (35° to 68° total bend)
        const len = 110 + rand() * 90;
        const dir = rand() < 0.72 ? -lastDir : lastDir;
        lastDir = dir;
        const peak = dir * (0.0055 + rand() * 0.0042);
        segments.push({ startS: cursorS, endS: cursorS + len, peak: peak });
        cursorS += len + 30 + rand() * 45;
      } else {
        // Flowing S-curve chicane (left-then-right or right-then-left)
        const len1 = 85 + rand() * 55;
        const len2 = 85 + rand() * 55;
        const dir = -lastDir;
        lastDir = -dir;
        const mag = 0.0062 + rand() * 0.0038;
        segments.push({ startS: cursorS, endS: cursorS + len1, peak: dir * mag });
        segments.push({ startS: cursorS + len1 + 10, endS: cursorS + len1 + 10 + len2, peak: -dir * mag });
        cursorS += len1 + len2 + 55;
      }
    }

    function evalCurvature(s) {
      if (s <= 80) return 0;
      let k = 0;
      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        if (s > seg.startS && s < seg.endS) {
          const u = (s - seg.startS) / (seg.endS - seg.startS);
          // Smooth raised-cosine bell (0 at ends, smooth peak in middle)
          k += seg.peak * 0.5 * (1 - Math.cos(Math.PI * 2 * u));
        }
      }
      return k;
    }

    // Hill phase offsets
    const hPhase1 = rand() * Math.PI * 2;
    const hPhase2 = rand() * Math.PI * 2;
    // Fraction (0..1) of the total climb reached at track fraction u.
    function climbFrac(u) {
      const t = climbTable;
      const a0 = t[0][1];
      const span = t[t.length - 1][1] - a0 || 1;
      if (u <= t[0][0]) return 0;
      for (let i = 1; i < t.length; i++) {
        if (u <= t[i][0]) {
          const k = (u - t[i - 1][0]) / (t[i][0] - t[i - 1][0] || 1);
          return (t[i - 1][1] + (t[i][1] - t[i - 1][1]) * k - a0) / span;
        }
      }
      return 1;
    }
    function evalElevation(s) {
      if (s <= 65) return 0;
      const r = s >= 165 ? 1 : (s - 65) / 100;
      const smooth = r * r * (3 - 2 * r);
      const rolling = Math.sin(s * 0.0072 + hPhase1) * 3.8 + Math.sin(s * 0.015 + hPhase2) * 1.4;
      if (!climbTable) return smooth * rolling;
      // Climbing road: gentler rolling on top, so the grade never reverses.
      return smooth * (rolling * 0.45 + climbTotal * climbFrac(s / (maxDistance || 5000)));
    }

    // Integrate backward from s=0 (starting line at world 0,0,0 facing +Z)
    const zeroIdx = Math.round((0 - zMin) / STEP);
    cx[zeroIdx] = 0;
    cz[zeroIdx] = 0;
    heading[zeroIdx] = 0;
    cy[zeroIdx] = 0;

    // Backward (straight behind start line)
    for (let i = zeroIdx - 1; i >= 0; i--) {
      const s = zMin + i * STEP;
      heading[i] = 0;
      curv[i] = 0;
      cx[i] = 0;
      cz[i] = s;
      cy[i] = 0;
    }

    // Forward integration along arc length
    let x = 0;
    let z = 0;
    let h = 0;
    for (let i = zeroIdx; i < count; i++) {
      const s = zMin + i * STEP;
      const k = evalCurvature(s);
      curv[i] = k;
      heading[i] = h;
      cx[i] = x;
      cz[i] = z;
      cy[i] = evalElevation(s);

      // Midpoint step for clean arc integration
      const hMid = h + k * (STEP * 0.5);
      x += Math.sin(hMid) * STEP;
      z += Math.cos(hMid) * STEP;
      h += k * STEP;
    }

    // Precompute road slope pitch
    for (let i = 1; i < count - 1; i++) {
      const dy = cy[i + 1] - cy[i - 1];
      pitch[i] = -Math.atan2(dy, STEP * 2);
    }

    function sample(s) {
      const f = (s - zMin) / STEP;
      const i0 = Math.max(0, Math.min(count - 2, Math.floor(f)));
      const t = Math.max(0, Math.min(1, f - i0));
      const hVal = heading[i0] + (heading[i0 + 1] - heading[i0]) * t;
      const sinH = Math.sin(hVal);
      const cosH = Math.cos(hVal);
      return {
        cx: cx[i0] + (cx[i0 + 1] - cx[i0]) * t,
        cy: cy[i0] + (cy[i0 + 1] - cy[i0]) * t,
        cz: cz[i0] + (cz[i0 + 1] - cz[i0]) * t,
        heading: hVal,
        curvature: curv[i0] + (curv[i0 + 1] - curv[i0]) * t,
        pitch: pitch[i0] + (pitch[i0 + 1] - pitch[i0]) * t,
        tx: sinH,
        tz: cosH,
        lx: cosH,   // screen-LEFT unit vector (+localX)
        lz: -sinH,
      };
    }

    function toWorld(localX, s, yOffset) {
      const p = sample(s);
      return {
        x: p.cx + p.lx * localX,
        y: p.cy + (yOffset || 0),
        z: p.cz + p.lz * localX,
        heading: p.heading,
        pitch: p.pitch,
        curvature: p.curvature,
        tx: p.tx,
        tz: p.tz,
        lx: p.lx,
        lz: p.lz,
      };
    }

    /* Allocation-free world pose for per-frame use (traffic): fills ``out``
     * with x, y, z, heading - same numbers as toWorld(). */
    function poseInto(localX, s, out) {
      const f = (s - zMin) / STEP;
      const i0 = Math.max(0, Math.min(count - 2, Math.floor(f)));
      const t = Math.max(0, Math.min(1, f - i0));
      const h = heading[i0] + (heading[i0 + 1] - heading[i0]) * t;
      const sinH = Math.sin(h);
      const cosH = Math.cos(h);
      out.x = cx[i0] + (cx[i0 + 1] - cx[i0]) * t + cosH * localX;
      out.y = cy[i0] + (cy[i0 + 1] - cy[i0]) * t;
      out.z = cz[i0] + (cz[i0 + 1] - cz[i0]) * t - sinH * localX;
      out.heading = h;
      return out;
    }

    return { sample, toWorld, poseInto, zMin, zMax };
  }

  return { create };
})();
