/* Uttarakhand — Himalayan Climb. Loaded only when this location is chosen.
 *
 * A real climb: the road gains height from Rishikesh (340 m) by the Ganga up to
 * Kedarnath (3,583 m). Along the way the world changes with altitude:
 *
 *   Rishikesh      wide green Ganga, sand ghats, Lakshman-Jhula style footbridge, Shiva statue
 *   Devprayag      two rivers meet (clear Bhagirathi + muddy Alaknanda), terraced hill homes
 *   Bhagirathi gorge   long viaduct with cable-stayed pylons and prayer flags over a deep gorge
 *   Hill tunnel    through the mountain
 *   Gangotri / Badrinath / Kedarnath   temples under the snow peaks, snowfall at the top
 *
 * The ground is real terrain built here (theme.terrain = true): valley walls,
 * a carved river, a gorge, and world-space Himalayan peaks beyond. The HUD
 * shows the altitude (RaceHUD.setAltitude) and a toast announces each place.
 */
(function () {
  "use strict";

  const ID = "uttarakhand";
  // Mirrors Config.LOCATIONS["uttarakhand"]["altitude"] (the server's copy wins).
  const FALLBACK_ALT = [[0, 340], [0.17, 830], [0.35, 1150], [0.62, 2620], [0.8, 3100], [0.88, 3300], [0.97, 3583], [1, 3583]];

  // Places announced on the HUD as you pass them (u = fraction of the track).
  const PLACES = [
    { u: 0.0, name: "Rishikesh", note: "Gateway to the Himalayas" },
    { u: 0.14, name: "Devprayag", note: "Bhagirathi meets Alaknanda — the Ganga is born" },
    { u: 0.34, name: "Bhagirathi Gorge", note: "Crossing the river high above the rapids" },
    { u: 0.63, name: "Harsil Valley", note: "Through the mountain, into the high Himalaya" },
    { u: 0.8, name: "Gangotri", note: "Source of the Ganga" },
    { u: 0.885, name: "Badrinath", note: "Beneath Neelkanth peak" },
    { u: 0.955, name: "Kedarnath", note: "Shiva's abode — finish line ahead" },
  ];

  // ------------------------------------------------------------------
  // Small math helpers
  // ------------------------------------------------------------------
  function clamp(v, a, b) {
    return v < a ? a : v > b ? b : v;
  }
  function lerp(a, b, t) {
    return a + (b - a) * t;
  }
  // Smoothstep; also works with reversed edges (a > b).
  function smooth(a, b, x) {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function tab(t, u) {
    if (u <= t[0][0]) return t[0][1];
    for (let i = 1; i < t.length; i++) {
      if (u <= t[i][0]) return lerp(t[i - 1][1], t[i][1], (u - t[i - 1][0]) / (t[i][0] - t[i - 1][0] || 1));
    }
    return t[t.length - 1][1];
  }
  function hash2(ix, iy) {
    let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function vnoise(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
    return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
  }
  function fbm(x, y, oct) {
    let v = 0, amp = 0.5, f = 1, sum = 0;
    for (let i = 0; i < oct; i++) {
      v += amp * vnoise(x * f, y * f);
      sum += amp;
      amp *= 0.5;
      f *= 2.03;
    }
    return v / sum;
  }
  // Polynomial smooth-minimum (rounded river banks).
  function smin(a, b, k) {
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    return Math.min(a, b) - h * h * k * 0.25;
  }

  // ------------------------------------------------------------------
  // Landscape profile tables, by track fraction u (0 = Rishikesh, 1 = Kedarnath)
  // ------------------------------------------------------------------
  const T_WID = [[0, 430], [0.3, 380], [0.5, 250], [0.7, 280], [0.85, 340], [1, 430]];   // valley-wall run (m)
  const T_HMAX = [[0, 150], [0.3, 240], [0.5, 330], [0.7, 310], [0.85, 300], [1, 340]];   // wall height (m)
  const T_RW = [[0, 30], [0.17, 26], [0.3, 16], [0.5, 9], [0.7, 7], [0.85, 6], [1, 5]];   // river half-width
  const T_RC = [[0, 66], [0.17, 58], [0.3, 46], [0.7, 42], [1, 36]];                      // river distance from road
  const T_D0 = [[0, 3.5], [0.17, 5], [0.3, 8], [0.5, 12], [0.7, 14], [1, 12]];            // river depth below road
  const T_SNOW = [[0, 900], [0.45, 520], [0.62, 300], [0.8, 150], [0.9, 70], [1, 22]];    // snow starts this far above the road
  const T_TREELINE = [[0, 520], [0.5, 300], [0.75, 170], [0.86, 70], [0.93, 14], [1, 0]]; // trees up to this height above the road

  // Sky / light stages along the climb.
  const SKY_KEYS = [
    { u: 0.0, top: 0x4f97db, hor: 0xe4ece6, fog: 0xcfdde8, hemiSky: 0xe8f2ff, hemiGround: 0x6d7c4b, hemiI: 0.85, sun: 0xfff0d2, sunI: 1.45, fogFar: 3000 },
    { u: 0.45, top: 0x3b85d8, hor: 0xd6e8f5, fog: 0xd4e6f3, hemiSky: 0xe2f0ff, hemiGround: 0x74805a, hemiI: 0.88, sun: 0xfff4de, sunI: 1.5, fogFar: 3600 },
    { u: 0.85, top: 0x1f64c2, hor: 0xcadff3, fog: 0xcadef1, hemiSky: 0xdcebff, hemiGround: 0x8a8f95, hemiI: 0.9, sun: 0xfff8ea, sunI: 1.6, fogFar: 4200 },
    { u: 1.0, top: 0x2f70b9, hor: 0xdce8f4, fog: 0xdae7f3, hemiSky: 0xe6f0fb, hemiGround: 0x9aa3ad, hemiI: 0.92, sun: 0xfff6e6, sunI: 1.5, fogFar: 3800 },
  ];

  SceneryKit.register(ID, {
    theme: {
      terrain: true,       // this location builds its own ground, rivers and gorges
      cameraFar: 4600,     // the Himalayas are far away
      sky: 0xbcd6ea,
      fog: 0xdfe9e4,
      fogNear: 160,
      fogFar: 3000,
      hemiSky: 0xe8f2ff,
      hemiGround: 0x6d7c4b,
      hemiInt: 0.85,
      sunColor: 0xfff0d2,
      sunInt: 1.45,
      sunPos: [-90, 130, 70],
      sun: { color: 0xfff6dd, pos: [-250, 220, 290] },
      ground: { type: "lush", color: 0xffffff },
      sidewalk: 0x85816f,
      water: 0x56a9a6,
      horizon: { type: "none" },
      clouds: { count: 14, opacity: 0.85, color: 0xffffff },
    },

    build: function (kit) {
      const T = kit.THREE;
      const L = kit.trackLength;
      const curve = kit.curve;
      const zn = kit.zones;
      const scene = kit.scene;
      const rand = kit.rand;
      const ROW = 8; // terrain row spacing (m)
      const S0 = Math.max(-96, kit.sStart - 60);
      const S1 = Math.min(kit.sEnd + 520, curve.zMax - 8);
      const NR = Math.ceil((S1 - S0) / ROW) + 1;

      const meta = window.ROOM_BOOT && window.ROOM_BOOT.locations && window.ROOM_BOOT.locations[ID];
      const ALT = (meta && meta.altitude) || FALLBACK_ALT;
      function altAt(u) {
        return tab(ALT, clamp(u, 0, 1));
      }

      const col = function (hex) {
        const c = new T.Color(hex);
        return [c.r, c.g, c.b];
      };
      const mixc = function (a, b, t) {
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
      };

      // ----------------------------------------------------------------
      // Where the settlements are (flat building shelves beside the road)
      // ----------------------------------------------------------------
      const TOWNS = [
        { id: "rishikesh", c: 0.045, w: 0.115 },
        { id: "devprayag", c: 0.215, w: 0.05 },
        { id: "gangotri", c: 0.84, w: 0.05 },
        { id: "badrinath", c: 0.915, w: 0.042 },
        { id: "kedarnath", c: 0.99, w: 0.075 },
      ].map(function (t) {
        return { id: t.id, c: t.c * L, w: Math.max(t.w * L, 70) };
      });
      function townMask(s) {
        let m = 0;
        for (let i = 0; i < TOWNS.length; i++) {
          const t = TOWNS[i];
          m = Math.max(m, 1 - smooth(t.w * 0.75, t.w * 1.1, Math.abs(s - t.c)));
        }
        return m;
      }

      const CONF = 0.205 * L; // Devprayag: where the muddy Alaknanda joins
      // Ramp lengths shrink on short tracks so features never overlap.
      const ramp = clamp(L * 0.014, 14, 70);
      const tRamp = clamp(L * 0.005, 8, 26);

      // ----------------------------------------------------------------
      // Per-row landscape parameters
      // ----------------------------------------------------------------
      function rowParams(s) {
        const u = clamp(s / L, 0, 1.3);
        const uc = clamp(u, 0, 1);
        const P = { s: s, u: u, uc: uc };
        P.wid = tab(T_WID, uc);
        P.hmax = tab(T_HMAX, uc);
        P.town = townMask(s);
        P.gm = smooth(zn.bridgeStart - ramp * 0.45, zn.bridgeStart + ramp * 0.55, s) *
          (1 - smooth(zn.bridgeEnd - ramp * 0.2, zn.bridgeEnd + ramp * 0.8, s));
        P.tm = smooth(zn.tunnelStart - tRamp, zn.tunnelStart, s) * (1 - smooth(zn.tunnelEnd, zn.tunnelEnd + tRamp, s));
        const rwNat = tab(T_RW, uc);
        const D0 = tab(T_D0, uc);
        const xcNat = Math.max(tab(T_RC, uc) + 9 * Math.sin(s * 0.0045 + 1.3) + 5 * Math.sin(s * 0.013), rwNat + 30);
        P.rw = lerp(rwNat, 7.5, P.gm);
        P.xc = lerp(xcNat, 3 * Math.sin(s * 0.02), P.gm);
        P.Dg = 34 + 6 * Math.sin(s * 0.011);
        P.lv = lerp(-D0 + 0.4, -P.Dg + 0.5, P.gm);
        P.slope = lerp(0.55, 1.75, P.gm);
        P.tOn = s >= CONF - 2 && s <= CONF + 340 && P.gm < 0.01;
        P.xt = P.xc + (s - CONF);
        P.rwt = 15;
        P.lvt = P.lv + 0.00022 * Math.max(0, s - CONF) * Math.max(0, s - CONF);
        return P;
      }

      // Height (m) of the ground above the road surface, at lateral x (+ = river side).
      function heightAt(x, P) {
        const a = Math.abs(x);
        const side = x >= 0 ? 1 : -1;
        let base;
        if (a < 15.4) {
          base = a <= 8 ? -0.3 : lerp(-0.3, -0.02, (a - 8) / 7.4); // hidden under the road / its shoulders
        } else {
          const bw = 2.5 + 36 * P.town; // flat shoulder (wide shelf in towns)
          const a2 = Math.max(0, a - 15.4 - bw);
          const t = a2 / P.wid;
          let rise = P.hmax * (t <= 1 ? Math.pow(t, 1.45) : 1 + 0.55 * (t - 1));
          rise *= 0.5 + 1.0 * fbm(P.s * 0.0045 + side * 17.3, a * 0.0035, 3); // spurs and re-entrants
          rise += (fbm(P.s * 0.02 + 5, a * 0.02 + side * 9, 3) - 0.5) * 16 * smooth(25, 220, a) * smooth(0, 40, rise);
          rise = Math.max(0, rise);
          const cut = side < 0 ? 8 * smooth(0, 14, a2) * (1 - P.town) : 0; // rock cut beside the road
          base = -0.02 + rise + cut;
        }
        // River channel (also the gorge under the viaduct).
        if (a > 15.9 || P.gm > 0.02) {
          const d = Math.abs(x - P.xc) - P.rw * 0.9;
          base = smin(base, P.lv - 0.5 + P.slope * Math.max(0, d), 2.2);
        }
        // Alaknanda: a side valley joining the main river at Devprayag.
        if (P.tOn) {
          const dT = Math.abs(x - P.xt) - P.rwt * 0.9;
          base = smin(base, P.lvt - 0.5 + 0.7 * Math.max(0, dT), 2.2);
        }
        // Mountain over the tunnel.
        if (P.tm > 0.001 && a >= 10.5) {
          const hTun = 9.3 * smooth(10.5, 14, a) + Math.max(0, 0.5 * (a - 14.5)) +
            (fbm(P.s * 0.03, a * 0.03, 2) - 0.5) * 10 * smooth(14, 100, a);
          base = lerp(base, Math.max(base, hTun), P.tm);
        }
        return base;
      }

      // ----------------------------------------------------------------
      // Smoothed copies of the road centre line: far terrain follows a calmer
      // path so valley walls never fold over on the inside of a bend.
      // ----------------------------------------------------------------
      const SCALES = [0, 20, 50, 110, 220, 420]; // half-window (m)
      const rowS = new Float32Array(NR);
      const raw = { x: new Float32Array(NR), y: new Float32Array(NR), z: new Float32Array(NR), nx: new Float32Array(NR), nz: new Float32Array(NR) };
      for (let i = 0; i < NR; i++) {
        const s = S0 + i * ROW;
        rowS[i] = s;
        const p = curve.sample(s);
        raw.x[i] = p.cx;
        raw.y[i] = p.cy;
        raw.z[i] = p.cz;
        raw.nx[i] = p.lx;
        raw.nz[i] = p.lz;
      }
      const C = [raw];
      for (let k = 1; k < SCALES.length; k++) {
        const hw = Math.round(SCALES[k] / ROW);
        const out = { x: new Float32Array(NR), y: new Float32Array(NR), z: new Float32Array(NR), nx: new Float32Array(NR), nz: new Float32Array(NR) };
        ["x", "y", "z"].forEach(function (key) {
          const pre = new Float64Array(NR + 1);
          for (let i = 0; i < NR; i++) pre[i + 1] = pre[i] + raw[key][i];
          for (let i = 0; i < NR; i++) {
            const lo = Math.max(0, i - hw), hi = Math.min(NR - 1, i + hw);
            out[key][i] = (pre[hi + 1] - pre[lo]) / (hi - lo + 1);
          }
        });
        for (let i = 0; i < NR; i++) {
          const a = Math.max(0, i - 1), b = Math.min(NR - 1, i + 1);
          let tx = out.x[b] - out.x[a], tz = out.z[b] - out.z[a];
          const len = Math.hypot(tx, tz) || 1;
          tx /= len;
          tz /= len;
          out.nx[i] = tz; // left normal = (Tz, -Tx)
          out.nz[i] = -tx;
        }
        C.push(out);
      }
      // Farther from the road = calmer centre line (see SCALES above).
      function wOf(a) {
        return clamp((a - 60) * 0.9, 0, SCALES[SCALES.length - 1]);
      }
      const cen = { x: 0, y: 0, z: 0, nx: 0, nz: 0 };
      function centreAt(i, w) {
        let k = 0;
        while (k < SCALES.length - 2 && w > SCALES[k + 1]) k++;
        const f = clamp((w - SCALES[k]) / (SCALES[k + 1] - SCALES[k]), 0, 1);
        const A = C[k], B = C[k + 1];
        cen.x = lerp(A.x[i], B.x[i], f);
        cen.y = lerp(A.y[i], B.y[i], f);
        cen.z = lerp(A.z[i], B.z[i], f);
        let nx = lerp(A.nx[i], B.nx[i], f), nz = lerp(A.nz[i], B.nz[i], f);
        const len = Math.hypot(nx, nz) || 1;
        cen.nx = nx / len;
        cen.nz = nz / len;
        return cen;
      }

      // ----------------------------------------------------------------
      // Terrain grid
      // ----------------------------------------------------------------
      const OFFS = [15.4, 17.5, 20.5, 24.5, 29.5, 36, 44, 54, 67, 83, 103, 128, 158, 195, 240, 295, 360, 440, 540, 660];
      const COLS = [];
      for (let k = OFFS.length - 1; k >= 0; k--) COLS.push(-OFFS[k]);
      COLS.push(-12.4, -10.2, -8, 0, 8, 10.2, 12.4);
      OFFS.forEach(function (o) { COLS.push(o); });
      const NC = COLS.length;
      const gPos = new Float32Array(NR * NC * 3);
      const gH = new Float32Array(NR * NC);
      const rowP = new Array(NR);

      for (let i = 0; i < NR; i++) {
        const P = rowParams(rowS[i]);
        rowP[i] = P;
        for (let j = 0; j < NC; j++) {
          const x = COLS[j];
          const c = centreAt(i, wOf(Math.abs(x)));
          const h = heightAt(x, P);
          const o = (i * NC + j) * 3;
          gPos[o] = c.x + c.nx * x;
          gPos[o + 1] = c.y + h;
          gPos[o + 2] = c.z + c.nz * x;
          gH[i * NC + j] = h;
        }
      }
      // Smooth normals from neighbouring vertices (computed over the whole grid so chunk seams match).
      const gNor = new Float32Array(NR * NC * 3);
      for (let i = 0; i < NR; i++) {
        const i0 = Math.max(0, i - 1), i1 = Math.min(NR - 1, i + 1);
        for (let j = 0; j < NC; j++) {
          const j0 = Math.max(0, j - 1), j1 = Math.min(NC - 1, j + 1);
          const a = (i1 * NC + j) * 3, b = (i0 * NC + j) * 3, c2 = (i * NC + j1) * 3, d = (i * NC + j0) * 3;
          const sx = gPos[a] - gPos[b], sy = gPos[a + 1] - gPos[b + 1], sz = gPos[a + 2] - gPos[b + 2];
          const lx = gPos[c2] - gPos[d], ly = gPos[c2 + 1] - gPos[d + 1], lz = gPos[c2 + 2] - gPos[d + 2];
          // along-road x lateral(left) = up
          let nx = sy * lz - sz * ly, ny = sz * lx - sx * lz, nz = sx * ly - sy * lx;
          const len = Math.hypot(nx, ny, nz) || 1;
          const o = (i * NC + j) * 3;
          gNor[o] = nx / len;
          gNor[o + 1] = ny / len;
          gNor[o + 2] = nz / len;
        }
      }

      // ----------------------------------------------------------------
      // Ground colours: by altitude stage, slope, snow line, river banks, forest
      // ----------------------------------------------------------------
      const PAL = {
        lush: col(0x4f8f2f), lush2: col(0x3f7a28), forest: col(0x2f5a2a), conifer: col(0x1d4228),
        alpine: col(0x8d9a4f), alpineDry: col(0x8c8a58), rock: col(0x8b8981), rockDark: col(0x5d5a55),
        soil: col(0x7b5b3d), sand: col(0xdac79b), gravel: col(0x9b978c), snow: col(0xf4f8fc),
        verge: col(0x7d7a62), shadow: col(0xb9cbe0),
      };
      const gCol = new Float32Array(NR * NC * 3);
      for (let i = 0; i < NR; i++) {
        const P = rowP[i];
        const s = rowS[i];
        const u = P.uc;
        const snowRel = tab(T_SNOW, u);
        const treeRel = tab(T_TREELINE, u);
        for (let j = 0; j < NC; j++) {
          const x = COLS[j];
          const a = Math.abs(x);
          const o = (i * NC + j) * 3;
          const h = gH[i * NC + j];
          const ny = gNor[o + 1];
          const n1 = fbm(s * 0.05, x * 0.05, 3);
          const n2 = fbm(s * 0.013 + 40, x * 0.013, 3);
          let g = mixc(PAL.lush, PAL.lush2, n1);
          g = mixc(g, PAL.forest, smooth(0.18, 0.45, u));
          g = mixc(g, PAL.alpine, smooth(0.6, 0.8, u));
          g = mixc(g, PAL.alpineDry, smooth(0.85, 1.0, u));
          // forest patches read as dark conifer on distant slopes
          const treeOK = h < treeRel + (n2 - 0.5) * 60 && u < 0.9;
          if (treeOK && h > 4 && n2 > 0.42 && ny > 0.7) g = mixc(g, PAL.conifer, 0.55 * smooth(0.42, 0.6, n2) * smooth(0.1, 0.3, u + 0.12));
          // terraced fields on gentle lower slopes
          if (u > 0.04 && u < 0.55 && ny > 0.82 && h > 6 && h < 90 && a > 22) {
            const band = 0.5 + 0.5 * Math.sin(h * 1.1 + n2 * 6);
            g = mixc(g, col(0xa9b457), 0.38 * band * (1 - P.town));
          }
          // steep faces show rock, more with altitude
          const rockAmt = smooth(0.84, 0.62, ny) * (0.45 + 0.55 * smooth(0.05, 0.7, u));
          g = mixc(g, mixc(PAL.rock, PAL.rockDark, n1), clamp(rockAmt, 0, 1));
          // fresh cut beside the road
          if (a < 48 && side(x) < 0 && h > 1.5 && h < 30) g = mixc(g, mixc(PAL.soil, PAL.rock, smooth(0.1, 0.6, u)), 0.55 * (1 - P.town));
          // verge and shoulders
          if (a < 19) g = mixc(g, PAL.verge, 0.5 * smooth(19, 15, a));
          // river banks: sand low down, gravel and boulders higher up
          const dr = Math.abs(x - P.xc) - P.rw;
          if (dr < 16 && h < P.lv + 5) {
            const bank = 1 - smooth(0, 16, dr);
            g = mixc(g, mixc(PAL.sand, PAL.gravel, smooth(0.18, 0.38, u)), clamp(bank * 1.15, 0, 1));
          }
          // snow: above the snow line, shed by steep faces; a dusting on the finale meadows
          let sn = smooth(snowRel * 0.9, snowRel * 1.2 + 20, h + (n1 - 0.5) * 50) * smooth(0.55, 0.8, ny);
          sn = Math.max(sn, 0.55 * smooth(0.9, 1.0, u) * smooth(0.6, 0.9, ny) * smooth(8, 30, a));
          if (sn > 0) g = mixc(g, PAL.snow, clamp(sn, 0, 1));
          // valley floors sit in shade
          const ao = h < -1 ? 0.86 : 1;
          const v = (0.93 + 0.14 * n1) * ao;
          gCol[o] = g[0] * v;
          gCol[o + 1] = g[1] * v;
          gCol[o + 2] = g[2] * v;
        }
      }
      function side(x) {
        return x >= 0 ? 1 : -1;
      }

      // Build the ground as ~190 m chunks (culled by the renderer).
      // Fine grain (grass blades, soil, rock) tiled over the vertex colours: removes the "airbrushed" look.
      const detail = kit.canvasTexture("ut:detail", 256, 256, function (g, w, h) {
        g.fillStyle = "#d9d9d9";
        g.fillRect(0, 0, w, h);
        for (let i = 0; i < 5200; i++) {
          const v = 150 + Math.floor(hash2(i, 7) * 105);
          g.fillStyle = "rgba(" + v + "," + v + "," + v + "," + (0.25 + hash2(i, 3) * 0.5) + ")";
          const x = hash2(i, 11) * w, y = hash2(i, 13) * h, r = 1 + hash2(i, 17) * 3.2;
          g.fillRect(x, y, r, r * (0.6 + hash2(i, 19) * 1.8));
        }
        g.strokeStyle = "rgba(80,80,80,0.16)";
        g.lineWidth = 1;
        for (let i = 0; i < 90; i++) {
          const x = hash2(i, 23) * w, y = hash2(i, 29) * h;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + (hash2(i, 31) - 0.5) * 26, y + (hash2(i, 37) - 0.5) * 26);
          g.stroke();
        }
      });
      const terrainMat = kit.lambert("ut:terrain2", { vertexColors: true, map: detail, side: T.DoubleSide });
      const CHUNK = 24;
      for (let r0 = 0; r0 < NR - 1; r0 += CHUNK) {
        const r1 = Math.min(NR - 1, r0 + CHUNK);
        const rows = r1 - r0 + 1;
        const pos = new Float32Array(rows * NC * 3);
        const nor = new Float32Array(rows * NC * 3);
        const cl = new Float32Array(rows * NC * 3);
        pos.set(gPos.subarray(r0 * NC * 3, (r1 + 1) * NC * 3));
        nor.set(gNor.subarray(r0 * NC * 3, (r1 + 1) * NC * 3));
        cl.set(gCol.subarray(r0 * NC * 3, (r1 + 1) * NC * 3));
        const idx = new Uint16Array((rows - 1) * (NC - 1) * 6);
        let q = 0;
        for (let i = 0; i < rows - 1; i++) {
          for (let j = 0; j < NC - 1; j++) {
            const A = i * NC + j, B = (i + 1) * NC + j, Cc = i * NC + j + 1, D = (i + 1) * NC + j + 1;
            idx[q++] = A; idx[q++] = B; idx[q++] = Cc;
            idx[q++] = B; idx[q++] = D; idx[q++] = Cc;
          }
        }
        const geo = new T.BufferGeometry();
        geo.setAttribute("position", new T.BufferAttribute(pos, 3));
        geo.setAttribute("normal", new T.BufferAttribute(nor, 3));
        geo.setAttribute("color", new T.BufferAttribute(cl, 3));
        const uv = new Float32Array(rows * NC * 2);
        for (let v = 0; v < rows * NC; v++) {
          uv[v * 2] = pos[v * 3] / 11;
          uv[v * 2 + 1] = pos[v * 3 + 2] / 11;
        }
        geo.setAttribute("uv", new T.BufferAttribute(uv, 2));
        geo.setIndex(new T.BufferAttribute(idx, 1));
        geo.computeBoundingSphere();
        const mesh = new T.Mesh(geo, terrainMat);
        mesh.userData.noBatch = true; // already one mesh per chunk
        kit.root.add(mesh);
      }

      // Point on the ground at lateral x, distance s (bilinear on the grid above).
      function groundAt(x, s, out) {
        const fi = clamp((s - S0) / ROW, 0, NR - 1.001);
        const i = Math.floor(fi), ti = fi - i;
        let j = 0;
        while (j < NC - 2 && COLS[j + 1] < x) j++;
        const tj = clamp((x - COLS[j]) / (COLS[j + 1] - COLS[j]), 0, 1);
        for (let c = 0; c < 3; c++) {
          const a = gPos[((i * NC) + j) * 3 + c], b = gPos[((i * NC) + j + 1) * 3 + c];
          const d = gPos[(((i + 1) * NC) + j) * 3 + c], e = gPos[(((i + 1) * NC) + j + 1) * 3 + c];
          out[c] = lerp(lerp(a, b, tj), lerp(d, e, tj), ti);
        }
        return out;
      }
      const _g = [0, 0, 0];

      // ----------------------------------------------------------------
      // The river (Ganga / Bhagirathi): ribbon on the exact road path
      // ----------------------------------------------------------------
      (function buildRiver() {
        const pos = [], clr = [], idx = [];
        const water = { low: col(0x4aa59f), mid: col(0x4fb0b2), high: col(0x7fb6c8) };
        const foam = col(0xf2f8fb);
        const MUD = col(0x93785a);
        for (let i = 0; i < NR; i++) {
          const P = rowP[i];
          const s = rowS[i];
          const wLow = mixc(water.low, water.mid, smooth(0.1, 0.4, P.uc));
          const wc = mixc(wLow, water.high, smooth(0.5, 0.9, P.uc));
          for (let k = 0; k < 5; k++) {
            const t = k / 4; // 0 = left bank .. 1 = right bank
            const x = P.xc + (t * 2 - 1) * P.rw;
            const c = centreAt(i, wOf(Math.abs(x))); // same path as the ground, so banks line up
            pos.push(c.x + c.nx * x, c.y + P.lv, c.z + c.nz * x);
            const edge = 1 - smooth(0.0, 0.28, Math.min(t, 1 - t));
            const rapids = smooth(0.25, 0.75, P.uc) * 0.35 + P.gm * 0.45;
            const streak = smooth(0.55, 0.85, vnoise(s * 0.11, x * 0.35)) * rapids;
            const f = clamp(edge * 0.55 + streak, 0, 0.85);
            let base = wc;
            if (s < CONF + 14) {
              // below Devprayag the two rivers run side by side: clear green and muddy brown
              const down = Math.max(0, CONF - s);
              const mud = smooth(0.35, 0.7, t) * (1 - smooth(100, 700, down) * 0.55) * (1 - smooth(CONF, CONF + 14, s));
              base = mixc(wc, MUD, mud);
            }
            const cc = mixc(base, foam, f);
            clr.push(cc[0], cc[1], cc[2]);
          }
          if (i > 0) {
            for (let k = 0; k < 4; k++) {
              const a = (i - 1) * 5 + k, b = i * 5 + k;
              idx.push(a, b, a + 1, b, b + 1, a + 1);
            }
          }
        }
        const geo = new T.BufferGeometry();
        geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
        geo.setAttribute("color", new T.Float32BufferAttribute(clr, 3));
        const nrm = new Float32Array(pos.length);
        for (let n = 0; n < nrm.length; n += 3) nrm[n + 1] = 1; // water faces up
        geo.setAttribute("normal", new T.BufferAttribute(nrm, 3));
        geo.setIndex(idx);
        geo.computeBoundingSphere();
        const mesh = new T.Mesh(geo, kit.standard("ut:river", { vertexColors: true, roughness: 0.3, metalness: 0.15, side: T.DoubleSide }));
        mesh.userData.noBatch = true;
        kit.root.add(mesh);

        // The muddy Alaknanda coming down its own valley.
        const tp = [], tc = [], ti = [];
        const MUD2 = col(0x8c7152);
        let n = 0;
        for (let i = 0; i < NR; i++) {
          const P = rowP[i];
          if (!P.tOn || P.s < CONF) continue;
          if (heightAt(P.xt, P) > P.lvt + 0.1) break; // channel climbs out of the ground: stop
          for (let k = 0; k < 5; k++) {
            const t = k / 4;
            const x = P.xt + (t * 2 - 1) * P.rwt;
            const c = centreAt(i, wOf(Math.abs(x)));
            tp.push(c.x + c.nx * x, c.y + P.lvt, c.z + c.nz * x);
            const f = clamp((1 - smooth(0, 0.3, Math.min(t, 1 - t))) * 0.45 + smooth(0.6, 0.85, vnoise(P.s * 0.1, x * 0.3)) * 0.25, 0, 0.7);
            const cc = mixc(MUD2, foam, f);
            tc.push(cc[0], cc[1], cc[2]);
          }
          if (n > 0) for (let k = 0; k < 4; k++) {
            const a = (n - 1) * 5 + k, b = n * 5 + k;
            ti.push(a, b, a + 1, b, b + 1, a + 1);
          }
          n++;
        }
        if (n > 1) {
          const g2 = new T.BufferGeometry();
          g2.setAttribute("position", new T.Float32BufferAttribute(tp, 3));
          g2.setAttribute("color", new T.Float32BufferAttribute(tc, 3));
          const nr2 = new Float32Array(tp.length);
          for (let q = 0; q < nr2.length; q += 3) nr2[q + 1] = 1;
          g2.setAttribute("normal", new T.BufferAttribute(nr2, 3));
          g2.setIndex(ti);
          g2.computeBoundingSphere();
          const m2 = new T.Mesh(g2, kit.standard("ut:river", { vertexColors: true, roughness: 0.3, metalness: 0.15, side: T.DoubleSide }));
          m2.userData.noBatch = true;
          kit.root.add(m2);
        }
      })();

      // ----------------------------------------------------------------
      // Himalayan peaks (world space): snow-capped, lit, hazed by fog
      // ----------------------------------------------------------------
      const sunDir = new T.Vector3(-90, 130, 70).normalize();
      function peakGeometry(spec, cx, cy, cz) {
        const N = 26;
        const R = spec.R, H = spec.H;
        const yaw = spec.yaw, cyw = Math.cos(yaw), syw = Math.sin(yaw);
        const sm = spec.summits;
        const hs = new Float32Array((N + 1) * (N + 1));
        for (let i = 0; i <= N; i++) {
          for (let j = 0; j <= N; j++) {
            const x = (i / N * 2 - 1) * R, z = (j / N * 2 - 1) * R;
            let h = 0;
            for (let k = 0; k < sm.length; k++) {
              const d = Math.hypot(x - sm[k].x * R, z - sm[k].z * R);
              const t = 1 - d / (sm[k].r * R);
              if (t > 0) h = Math.max(h, sm[k].h * H * Math.pow(t, sm[k].p));
            }
            const ridge = 1 - Math.abs(2 * fbm(x * 0.0035 + spec.seed, z * 0.0035, 4) - 1);
            h *= 0.72 + 0.4 * ridge;
            h += h > 0 ? (fbm(x * 0.011 + 7, z * 0.011 + spec.seed, 3) - 0.5) * 0.07 * H : 0;
            hs[i * (N + 1) + j] = Math.max(0, h);
          }
        }
        const P = [];
        const vert = function (i, j) {
          const x = (i / N * 2 - 1) * R, z = (j / N * 2 - 1) * R;
          return [cx + x * cyw - z * syw, cy + hs[i * (N + 1) + j] - 140, cz + x * syw + z * cyw, hs[i * (N + 1) + j]];
        };
        const colors = [];
        const tri = function (a, b, c) {
          if (a[3] <= 0.5 && b[3] <= 0.5 && c[3] <= 0.5) return;
          const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
          const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
          let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
          const len = Math.hypot(nx, ny, nz) || 1;
          nx /= len; ny /= len; nz /= len;
          if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
          const hf = ((a[3] + b[3] + c[3]) / 3) / H;
          const nz2 = fbm(a[0] * 0.01, a[2] * 0.01, 3);
          const snowLine = spec.snow + (nz2 - 0.5) * 0.12;
          let g = mixc(PAL.conifer, mixc(PAL.rockDark, PAL.rock, 0.45), smooth(0.06, 0.18, hf));
          g = mixc(g, mixc(PAL.rock, PAL.gravel, nz2), smooth(0.14, 0.3, hf));
          const snowAmt = smooth(snowLine, snowLine + 0.1, hf) * smooth(0.2, 0.5, ny) + 0.4 * smooth(snowLine, snowLine + 0.12, hf) * smooth(0.1, 0.25, ny);
          g = mixc(g, PAL.snow, clamp(Math.max(snowAmt, 0.85 * smooth(snowLine + 0.2, snowLine + 0.34, hf)), 0, 1));
          // baked light/shadow so the faces read as relief
          const lit = clamp(nx * sunDir.x + ny * sunDir.y + nz * sunDir.z, 0, 1);
          g = mixc(g, [g[0] * 0.8, g[1] * 0.86, g[2] * 1.0], smooth(0.5, 0.05, lit));
          for (let v = 0; v < 3; v++) colors.push(g[0], g[1], g[2]);
          P.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
        };
        for (let i = 0; i < N; i++) {
          for (let j = 0; j < N; j++) {
            const a = vert(i, j), b = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1);
            tri(a, b, c);
            tri(b, d, c);
          }
        }
        const geo = new T.BufferGeometry();
        geo.setAttribute("position", new T.Float32BufferAttribute(P, 3));
        geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
        geo.computeVertexNormals();
        return geo;
      }
      function summitsFor(shape) {
        if (shape === "spire") return [{ x: 0, z: 0, h: 1, r: 0.85, p: 1.45 }, { x: 0.35, z: 0.12, h: 0.6, r: 0.5, p: 1.3 }];
        if (shape === "dome") return [{ x: 0, z: 0, h: 1, r: 0.95, p: 0.85 }, { x: -0.4, z: 0.15, h: 0.72, r: 0.5, p: 1.1 }, { x: 0.35, z: -0.2, h: 0.6, r: 0.45, p: 1.1 }];
        if (shape === "multi") return [{ x: -0.4, z: 0, h: 0.85, r: 0.5, p: 1.35 }, { x: 0, z: 0.05, h: 1, r: 0.52, p: 1.3 }, { x: 0.42, z: -0.05, h: 0.9, r: 0.5, p: 1.35 }, { x: 0.8, z: 0.1, h: 0.62, r: 0.4, p: 1.3 }];
        return [{ x: 0, z: 0, h: 1, r: 0.92, p: 1.25 }, { x: 0.35, z: 0.25, h: 0.55, r: 0.5, p: 1.3 }, { x: -0.3, z: -0.3, h: 0.5, r: 0.45, p: 1.3 }]; // pyramid
      }
      const roadPts = [];
      for (let s = S0; s < S1; s += 40) {
        const p = curve.sample(s);
        roadPts.push([p.cx, p.cz]);
      }
      const peakMat = kit.lambert("ut:peak", { vertexColors: true, side: T.DoubleSide });
      function addPeak(def) {
        let d = def.d;
        for (let attempt = 0; attempt < 7; attempt++, d += 130) {
          const wp = curve.toWorld(def.side * d, def.s, 0);
          let near = 1e9;
          for (let k = 0; k < roadPts.length; k++) near = Math.min(near, Math.hypot(roadPts[k][0] - wp.x, roadPts[k][1] - wp.z));
          if (near < def.R * 0.85 + 380) continue;
          const spec = { R: def.R, H: def.H, yaw: rand() * 6.283, seed: Math.floor(rand() * 90), snow: def.snow, summits: summitsFor(def.shape) };
          const base = curve.sample(def.s).cy;
          const mesh = new T.Mesh(peakGeometry(spec, wp.x, base, wp.z), peakMat);
          mesh.userData.noBatch = true;
          kit.root.add(mesh);
          return true;
        }
        return false;
      }
      // Named hero peaks, then filler ranges along the whole route.
      const HERO = [
        { n: "Swargarohini", u: 0.02, side: -1, d: 1500, H: 1050, shape: "multi", snow: 0.34 },
        { n: "Bandarpunch", u: 0.12, side: 1, d: 1450, H: 1100, shape: "dome", snow: 0.34 },
        { n: "Trishul", u: 0.45, side: 1, d: 1250, H: 1250, shape: "multi", snow: 0.3 },
        { n: "Chaukhamba", u: 0.66, side: -1, d: 1150, H: 1300, shape: "multi", snow: 0.28 },
        { n: "Shivling", u: 0.82, side: -1, d: 900, H: 1450, shape: "spire", snow: 0.2 },
        { n: "Bhagirathi", u: 0.84, side: 1, d: 1050, H: 1400, shape: "multi", snow: 0.22 },
        { n: "Neelkanth", u: 0.92, side: -1, d: 880, H: 1650, shape: "pyr", snow: 0.18 },
        { n: "Nar Parvat", u: 0.9, side: 1, d: 1000, H: 1400, shape: "dome", snow: 0.2 },
        { n: "Kedarnath", u: 1.12, side: 1, d: 140, H: 1750, shape: "dome", snow: 0.16 },
        { n: "Bharatkhunta", u: 1.0, side: -1, d: 1000, H: 1400, shape: "multi", snow: 0.2 },
        { n: "Nanda Devi", u: 0.55, side: -1, d: 1650, H: 1500, shape: "spire", snow: 0.28 },
      ];
      HERO.forEach(function (hp) {
        addPeak({ s: hp.u * L, side: hp.side, d: hp.d, R: hp.d * 0.5, H: hp.H, shape: hp.shape, snow: hp.snow });
      });
      const SHAPES = ["pyr", "multi", "dome", "spire", "multi", "pyr"];
      for (let u = 0.0, n = 0; u < 1.12; u += 0.05, n++) {
        const side = n % 2 ? 1 : -1;
        const d = 950 + rand() * 600;
        addPeak({
          s: (u + (rand() - 0.5) * 0.03) * L, side: side, d: d, R: d * 0.5,
          H: 600 + rand() * 600 + 450 * smooth(0.3, 0.9, u), shape: SHAPES[Math.floor(rand() * SHAPES.length)],
          snow: 0.34 - 0.16 * smooth(0.2, 0.95, u) + rand() * 0.05,
        });
      }

      // ----------------------------------------------------------------
      // Sky dome that follows the camera, tinted by altitude
      // ----------------------------------------------------------------
      const skyGeo = new T.SphereGeometry(4200, 24, 16);
      const skyCols = new Float32Array(skyGeo.attributes.position.count * 3);
      skyGeo.setAttribute("color", new T.BufferAttribute(skyCols, 3));
      const sky = new T.Mesh(skyGeo, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false, depthWrite: false }));
      sky.renderOrder = -100;
      sky.frustumCulled = false;
      sky.userData.noBatch = true;
      scene.add(sky);
      const cTop = new T.Color(), cHor = new T.Color(), cTmp = new T.Color(), cTmp2 = new T.Color();
      let lastSkyU = -1;
      function skyAt(u) {
        let k = 0;
        while (k < SKY_KEYS.length - 2 && u > SKY_KEYS[k + 1].u) k++;
        const A = SKY_KEYS[k], B = SKY_KEYS[k + 1];
        const f = clamp((u - A.u) / (B.u - A.u), 0, 1);
        return { A: A, B: B, f: f };
      }
      function applySky(u) {
        const q = skyAt(u);
        const A = q.A, B = q.B, f = q.f;
        cTop.set(A.top).lerp(cTmp.set(B.top), f);
        cHor.set(A.hor).lerp(cTmp.set(B.hor), f);
        const pos = skyGeo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const e = clamp(pos.getY(i) / 4200, 0, 1);
          cTmp2.copy(cHor).lerp(cTop, Math.pow(e, 0.5));
          skyCols[i * 3] = cTmp2.r;
          skyCols[i * 3 + 1] = cTmp2.g;
          skyCols[i * 3 + 2] = cTmp2.b;
        }
        skyGeo.attributes.color.needsUpdate = true;
        if (scene.fog) {
          scene.fog.color.set(A.fog).lerp(cTmp.set(B.fog), f);
          scene.fog.far = lerp(A.fogFar, B.fogFar, f);
        }
        if (scene.background && scene.background.isColor) scene.background.copy(cHor);
        const hemi = kit.lights.hemi, sun = kit.lights.sun;
        if (hemi) {
          hemi.color.set(A.hemiSky).lerp(cTmp.set(B.hemiSky), f);
          hemi.groundColor.set(A.hemiGround).lerp(cTmp.set(B.hemiGround), f);
          hemi.intensity = lerp(A.hemiI, B.hemiI, f);
        }
        if (sun) {
          sun.color.set(A.sun).lerp(cTmp.set(B.sun), f);
          sun.intensity = lerp(A.sunI, B.sunI, f);
        }
        lastSkyU = u;
      }
      applySky(0);

      // ----------------------------------------------------------------
      // (settlements, bridges, tunnel, temples are added below)
      // ----------------------------------------------------------------
      const world = { T: T, L: L, kit: kit, curve: curve, zn: zn, rand: rand, S0: S0, S1: S1, rowParams: rowParams, heightAt: heightAt, groundAt: groundAt, townMask: townMask, TOWNS: TOWNS, altAt: altAt, col: col, mixc: mixc, fbmN: function (x, y) { return fbm(x, y, 3); }, treeLine: function (u) { return tab(T_TREELINE, u); } };
      const extra = buildPlaces(world);
      if (extra && extra.update) extra.update(0, null, 0); // first frame: only the nearby chunks

      // ----------------------------------------------------------------
      // Runtime: altitude, sky, snow, HUD
      // ----------------------------------------------------------------
      const snow = kit.snowfall(1100);
      snow.setIntensity(0);
      let placeIdx = -1;
      let hudT = 0;
      let lastAlt = -1;
      function hud() {
        return window.RaceHUD || null;
      }
      return {
        update: function (dt, camera, info) {
          const s = info && typeof info.s === "number" ? info.s : 0;
          const u = clamp(s / L, 0, 1.15);
          if (Math.abs(u - lastSkyU) > 0.004) applySky(clamp(u, 0, 1));
          sky.position.copy(camera.position);
          snow.setIntensity(smooth(0.78, 0.94, u));
          snow.update(dt, camera);
          if (extra && extra.update) extra.update(dt, camera, s, u);
          hudT -= dt;
          if (hudT <= 0) {
            hudT = 0.12;
            const H = hud();
            if (H) {
              let k = -1;
              for (let i = 0; i < PLACES.length; i++) if (u >= PLACES[i].u) k = i;
              const alt = Math.round(altAt(u));
              if (alt !== lastAlt || k !== placeIdx) {
                lastAlt = alt;
                H.setAltitude(alt, k >= 0 ? PLACES[k].name : PLACES[0].name);
              }
              if (k > placeIdx) {
                const p = PLACES[k];
                placeIdx = k;
                H.showToast("📍 " + p.name + " · " + Math.round(altAt(p.u)).toLocaleString("en-US") + " m — " + p.note, 3400);
              }
            }
          }
        },
        dispose: function () {
          snow.dispose();
          scene.remove(sky);
          skyGeo.dispose();
          sky.material.dispose();
          if (window.RaceHUD) window.RaceHUD.setAltitude(null);
        },
      };

      // ================================================================
      // Settlements, vegetation, bridges, tunnel and temples
      // ================================================================
      function buildPlaces(W) {
        const T = W.T, kit = W.kit, L = W.L, curve = W.curve, zn = W.zn, rand = W.rand;
        const rowParams = W.rowParams, heightAt = W.heightAt, groundAt = W.groundAt, TOWNS = W.TOWNS;
        const col = W.col;
        const S0 = W.S0, S1 = W.S1;
        const vc = kit.vcMat("ut");
        const PI = Math.PI;
        // Far chunks of trees / merged props are hidden beyond ~1.5 km (they are tiny and hazy there):
        // keeps the triangle count flat however long the track is.
        const cull = [];
        const town = function (id) {
          return TOWNS.filter(function (t) { return t.id === id; })[0];
        };

        // ---- merged vertex-coloured geometry, cut into ~240 m pieces so the renderer can cull it ----
        const bucket = new Map();
        function put(parts, x, s, y, rotY) {
          const g = kit.placed(kit.merge(parts), x, s, y || 0, rotY || 0);
          const k = Math.floor(s / 240);
          if (!bucket.has(k)) bucket.set(k, []);
          bucket.get(k).push(g);
        }
        function addGeo(g, s) {
          const k = Math.floor(s / 240);
          if (!bucket.has(k)) bucket.set(k, []);
          bucket.get(k).push(g);
        }

        // ---- instanced props placed at world positions (trees on slopes) ----
        function scatterW(geo, mat, items) {
          const chunks = new Map();
          items.forEach(function (it) {
            const k = Math.floor(it.s / 260);
            if (!chunks.has(k)) chunks.set(k, []);
            chunks.get(k).push(it);
          });
          const dummy = new T.Object3D();
          const cc = new T.Color();
          chunks.forEach(function (list) {
            const mesh = new T.InstancedMesh(geo, mat, list.length);
            list.forEach(function (it, i) {
              dummy.position.set(it.x, it.y, it.z);
              dummy.rotation.set(0, it.rot || 0, 0);
              dummy.scale.set(it.sx || it.sc || 1, it.sy || it.sc || 1, it.sz || it.sc || 1);
              dummy.updateMatrix();
              mesh.setMatrixAt(i, dummy.matrix);
              if (it.c !== undefined) mesh.setColorAt(i, cc.set(it.c));
            });
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
            mesh.computeBoundingSphere();
            mesh.userData.noBatch = true;
            kit.root.add(mesh);
            let lo = 1e9, hi = -1e9;
            list.forEach(function (it) { lo = Math.min(lo, it.s); hi = Math.max(hi, it.s); });
            cull.push({ mesh: mesh, lo: lo, hi: hi });
          });
        }

        // ================== materials ==================
        const roof = {
          slate: kit.colorMat(0x59606a), red: kit.colorMat(0xb23a3a), blue: kit.colorMat(0x2f5fa8),
          green: kit.colorMat(0x2f8a52), flat: kit.colorMat(0xb7ada0), parapet: kit.colorMat(0xe7e0d2),
        };
        const pastel = ["#f2a7b8", "#f6d36b", "#7fcfc4", "#f0ece2", "#f3a35a", "#9cc3e6", "#b5d88a"].map(function (c, i) {
          return kit.facadeMat("ut-pastel-" + i, { style: "grid", wall: c, glass: "#2a3138", frame: "#f8f6f0", sill: "#e9e2d2" });
        });
        const lodge = ["#d64545", "#f2c230", "#3563c9", "#2f9e5a", "#e87a2a", "#8d4fb8"].map(function (c, i) {
          return kit.facadeMat("ut-lodge-" + i, { style: "grid", wall: c, glass: "#2a3138", frame: "#fff6e0", sill: "#fff6e0" });
        });
        const shops = ["#c2410c", "#15803d", "#1d4ed8", "#b91c1c", "#7c3aed", "#0e7490"].map(function (c, i) {
          return kit.facadeMat("ut-shop-" + i, { style: "shop", wall: "#5b5048", sign: c, shutter: "#9ca3af" });
        });
        const stoneWall = kit.facadeMat("ut-stone", { style: "grid", wall: "#9b9080", glass: "#2b2f36", frame: "#5a4630", noiseColors: ["rgba(0,0,0,0.16)", "rgba(255,255,255,0.1)"] });
        const marble = kit.facadeMat("ut-marble", { style: "adobe", wall: "#f1eee6", glass: "#c9a227", frame: "#c9a227", noiseColors: ["rgba(0,0,0,0.05)", "rgba(255,255,255,0.05)"] });

        // ================== geometry recipes (return fresh part lists) ==================
        const GOLD = 0xf0b72f, ORANGE = 0xe8782a, SAFFRON = 0xf08a24;
        function shikhara(o) {
          const parts = [];
          const n = o.tiers;
          let y = o.y0 || 0;
          let w = o.w;
          for (let i = 0; i < n; i++) {
            w = o.w * (1 - Math.pow(i / n, o.curve || 1.4) * (o.taper || 0.62));
            parts.push(kit.box(w, o.th, w, i % 2 ? o.band : o.body, 0, y + o.th / 2, 0));
            parts.push(kit.box(w + 0.35, 0.22, w + 0.35, o.band, 0, y + o.th, 0)); // ledge
            y += o.th;
          }
          parts.push(kit.cyl(w * 0.7, w * 0.7, 0.7, o.gold || GOLD, 0, y + 0.35, 0, 12)); // amalaka
          parts.push(kit.cyl(w * 0.35, w * 0.35, 0.6, o.gold || GOLD, 0, y + 1.0, 0, 10));
          parts.push(kit.blob(w * 0.34, o.gold || GOLD, 0, y + 1.6, 0, 1, 1.1, 1, 1));
          parts.push(kit.cyl(0.07, 0.07, 2.4, 0x6b5a2b, 0, y + 3.0, 0, 5));
          parts.push(kit.box(1.1, 0.6, 0.05, 0xdc2626, 0.55, y + 3.9, 0)); // flag
          return { parts: parts, top: y };
        }
        function pole(x, y0, h, hex, r) {
          return kit.cyl(r || 0.12, r || 0.14, h, hex, x, y0 + h / 2, 0, 6);
        }

        // ================== settlements ==================
        // Houses stand on the flat shelf beside the road; a stone plinth hides the road grade.
        function houseParts(o) {
          return [kit.box(o.w + 0.5, 1.6, o.d + 0.5, 0x8f887c, 0, -0.5, 0)];
        }
        function addHouse(style, side, s, aFront) {
          let w, d, h, facade, roofMat, gable = 0, base = null, parapet = 0;
          const floors = style === "ghat" ? 2 + Math.floor(rand() * 3) : style === "lodge" ? 2 + Math.floor(rand() * 2) : 1 + Math.floor(rand() * 2);
          w = 8 + rand() * 4;
          d = 9 + rand() * 5;
          h = floors * 3.1;
          if (style === "ghat") { facade = kit.pick(pastel); roofMat = roof.flat; parapet = 0.9; }
          else if (style === "lodge") { facade = kit.pick(lodge); roofMat = kit.pick([roof.red, roof.blue, roof.green]); gable = 2.6; }
          else { facade = stoneWall; roofMat = roof.slate; gable = 3.0; }
          const g = kit.building({
            w: w, d: d, h: h, facade: facade, roof: roofMat, cellW: 3.2, floorH: 3.1, gable: gable, overhang: 0.7, parapet: parapet, parapetMat: roof.parapet,
            base: style !== "stone" && rand() < 0.75 ? kit.pick(shops) : null, baseH: 3.3, baseCellW: 3.6,
          });
          const extras = houseParts({ w: w, d: d });
          const front = -side * (w / 2);
          if (style === "ghat") {
            for (let f = 1; f < floors; f++) {
              extras.push(kit.box(1.1, 0.18, d * 0.55, 0xd6cfc2, front - side * 0.55, f * 3.1, 0));
              extras.push(kit.box(0.08, 0.9, d * 0.55, 0x374151, front - side * 1.08, f * 3.1 + 0.5, 0));
            }
            if (rand() < 0.8) extras.push(kit.cyl(0.9, 0.9, 1.7, rand() < 0.5 ? 0x111827 : 0x1d4ed8, w * 0.2, h + 1.0, d * 0.1, 10)); // water tank
            if (rand() < 0.25) extras.push(kit.cone(1.0, 2.4, SAFFRON, -w * 0.25, h + 1.2, 0, 4)); // rooftop shrine
          } else {
            extras.push(kit.box(1.0, 0.16, d * 0.6, 0x7c5a36, front - side * 0.5, 3.1, 0)); // timber balcony
            extras.push(kit.box(0.08, 0.8, d * 0.6, 0x5a3d22, front - side * 1.0, 3.5, 0));
            extras.push(kit.box(0.7, 2.4, 0.7, 0x7c6f64, w * 0.22, h + 1.9, d * 0.1)); // chimney
          }
          g.add(new T.Mesh(kit.merge(extras), vc));
          kit.place(g, side * (aFront + w / 2), s, -0.02);
          return d;
        }
        function settle(id, style, opts) {
          const t = town(id);
          if (!t) return;
          const half = t.w * 0.72;
          const skipLo = opts.skip ? opts.skip[0] : 0, skipHi = opts.skip ? opts.skip[1] : 0;
          [-1, 1].forEach(function (side) {
            let s = t.c - half;
            while (s < t.c + half) {
              if (s > skipLo && s < skipHi) { s = skipHi; continue; }
              // river side has little room: only small buildings, and not at all where the bank drops
              if (side > 0 && (opts.riverSide === false || rand() > 0.5)) { s += 18; continue; }
              const a = side < 0 ? 17.5 + rand() * 3 : 17.5;
              const d = addHouse(style, side, s + 6, a);
              s += d + 3 + rand() * (opts.gap || 10);
            }
          });
          // a second, taller row climbing the shelf behind
          if (opts.backRow) {
            let s = t.c - half;
            while (s < t.c + half) {
              if (!(s > skipLo && s < skipHi) && rand() < 0.8) {
                const d = addHouse(style, -1, s + 6, 38 + rand() * 4);
                s += d + 6 + rand() * 12;
              } else s += 20;
            }
          }
        }

        // ---------------- Welcome gate (just after the start) ----------------
        (function welcomeGate() {
          const s = 95;
          const p = [];
          [-1, 1].forEach(function (side) {
            p.push(kit.box(2.2, 9.2, 2.2, 0xd8d2c4, side * 10.6, 4.6, 0));
            p.push(kit.box(2.9, 0.7, 2.9, SAFFRON, side * 10.6, 9.4, 0));
            p.push(kit.cone(1.7, 3.2, SAFFRON, side * 10.6, 11.4, 0, 4));
            p.push(kit.blob(0.45, GOLD, side * 10.6, 13.2, 0));
          });
          p.push(kit.box(23.5, 2.4, 1.2, 0xf4efe3, 0, 8.3, 0));
          p.push(kit.box(23.5, 0.4, 1.4, SAFFRON, 0, 9.65, 0));
          p.push(kit.cone(2.2, 3.4, SAFFRON, 0, 11.6, 0, 4));
          put(p, 0, s, 0);
          const tex = kit.canvasTexture("ut:sign:gate", 512, 96, function (g, w, h) {
            g.fillStyle = "#f4efe3"; g.fillRect(0, 0, w, h);
            g.fillStyle = "#b45309"; g.font = "bold 40px 'Trebuchet MS', Arial, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
            g.fillText("DEVBHOOMI UTTARAKHAND", w / 2, h / 2 - 8);
            g.fillStyle = "#475569"; g.font = "bold 22px Arial, sans-serif";
            g.fillText("Land of the Gods  ·  Welcome", w / 2, h / 2 + 24);
          }, { repeat: false });
          const sign = new T.Mesh(new T.PlaneGeometry(22.6, 2.2), kit.lambert("ut:sign-gate", { map: tex }));
          kit.place(sign, 0, s - 0.65, 8.3, PI);
        })();

        // ---------------- Rishikesh ----------------
        (function rishikesh() {
          const t = town("rishikesh");
          settle("rishikesh", "ghat", { skip: [0, 0], gap: 8, backRow: true });
          // Trimbakeshwar-style tall tiered temple
          const sT = Math.max(t.c + t.w * 0.2, 180);
          const tall = [];
          for (let i = 0; i < 11; i++) {
            const w = 9 - i * 0.5;
            tall.push(kit.box(w, 2.6, w, i % 2 ? 0xf3e3c3 : SAFFRON, 0, 1.3 + i * 2.6, 0));
            tall.push(kit.box(w + 0.5, 0.25, w + 0.5, 0xb45309, 0, 2.6 + i * 2.6, 0));
          }
          tall.push(kit.cone(3.4, 4.5, GOLD, 0, 31, 0, 8));
          tall.push(kit.cyl(0.08, 0.08, 3, 0x6b5a2b, 0, 34, 0, 5));
          put(tall, -46, sT, 0, PI / 2);
          // Lakshman-Jhula style suspension footbridge across the Ganga
          const sB = Math.max(t.c - t.w * 0.2, 110);
          (function jhula() {
            const P = rowParams(sB);
            const xA = 21.5, xB = P.xc + P.rw + 20;
            const yA = 0.4, yB = Math.max(0.4, heightAt(xB, P) + 0.5);
            const parts = [];
            const spans = Math.round((xB - xA) / 2.5);
            for (let i = 0; i <= spans; i++) {
              const x = xA + (xB - xA) * (i / spans);
              const y = yA + (yB - yA) * (i / spans) + 5.5;
              parts.push(kit.box(2.6, 0.18, 2.4, 0x6b4a2b, 0, 0, 0).translate(0, 0, 0) && null);
            }
            // deck planks and rails as straight members
            const members = [];
            const deckA = [xA, sB, yA + 5.5], deckB = [xB, sB, yB + 5.5];
            members.push(kit.beam(deckA, deckB, 1.0, 0x6b4a2b, 4));
            members.push(kit.beam([xA, sB - 0.9, yA + 6.4], [xB, sB - 0.9, yB + 6.4], 0.08, 0x2b3a4f, 4));
            members.push(kit.beam([xA, sB + 0.9, yA + 6.4], [xB, sB + 0.9, yB + 6.4], 0.08, 0x2b3a4f, 4));
            // towers + catenary cables + hangers
            const towers = [xA + 1.5, xB - 1.5];
            const topY = [yA + 17.5, yB + 17.5];
            towers.forEach(function (tx, k) {
              [-1.6, 1.6].forEach(function (dz) {
                members.push(kit.beam([tx, sB + dz, (k ? yB : yA) + 0.2], [tx, sB + dz, topY[k]], 0.42, 0xcfd6dd, 6));
              });
              members.push(kit.beam([tx, sB - 1.6, topY[k] - 3], [tx, sB + 1.6, topY[k] - 3], 0.32, 0xcfd6dd, 6));
              members.push(kit.beam([tx, sB - 1.6, topY[k]], [tx, sB + 1.6, topY[k]], 0.32, 0xcfd6dd, 6));
            });
            [-1, 1].forEach(function (dz) {
              let prev = null;
              for (let i = 0; i <= 16; i++) {
                const u = i / 16;
                const x = towers[0] + (towers[1] - towers[0]) * u;
                const yTop = lerpN(topY[0], topY[1], u) - Math.sin(u * PI) * 9.5;
                const pt = [x, sB + dz * 1.55, yTop];
                if (prev) members.push(kit.beam(prev, pt, 0.1, 0x20262e, 4));
                if (i > 0 && i < 16) {
                  const yDeck = lerpN(yA, yB, (x - xA) / (xB - xA)) + 5.6;
                  members.push(kit.beam([x, sB + dz * 1.55, yDeck], pt, 0.04, 0x3a4350, 3));
                }
                prev = pt;
              }
            });
            members.forEach(function (g) { addGeo(g, sB); });
            // bank anchors
            put([kit.box(5, 5.6, 6, 0xcdbf9f, 0, 2.8, 0)], xA - 1, sB, 0);
          })();
          function lerpN(a, b, k) { return a + (b - a) * k; }

          // Giant seated Shiva statue in the river
          const sS = Math.max(t.c - t.w * 0.55, 60) + 20;
          (function shiva() {
            const P = rowParams(sS);
            const x = P.xc - 2;
            const base = P.lv - 1;
            const wht = 0xe9e3d6, shade = 0xd3cbbb, blue = 0x4a7fd0;
            const y0 = 3.6;
            const parts = [
              kit.cyl(5.8, 6.6, y0 - base, 0xcdbf9f, 0, base + (y0 - base) / 2, 0, 12),   // river pedestal
              kit.cyl(5.0, 5.4, 0.9, 0xe8dcc0, 0, y0 + 0.45, 0, 12),
              kit.cyl(4.4, 4.7, 0.7, 0xf2c6d0, 0, y0 + 1.2, 0, 12),                       // lotus seat
              kit.blob(3.9, wht, 0, y0 + 2.5, 0.2, 1.5, 0.46, 1.0, 1),                     // crossed legs
              kit.blob(1.6, shade, 0, y0 + 2.3, 2.6, 1.7, 0.5, 0.8, 1),                   // feet
              kit.cyl(1.9, 2.5, 4.6, wht, 0, y0 + 5.0, 0, 10),                             // torso
              kit.blob(2.6, wht, 0, y0 + 7.1, 0, 1.4, 0.55, 0.95, 1),                      // shoulders
              kit.cyl(0.85, 0.95, 0.9, wht, 0, y0 + 8.1, 0, 8),                            // neck
              kit.blob(1.5, wht, 0, y0 + 9.4, 0.1, 1, 1.1, 1.05, 1),                       // head
              kit.box(0.28, 0.5, 0.3, shade, 0, y0 + 9.3, 1.55),                           // nose
              kit.box(0.5, 0.1, 0.12, 0x3b3b3b, -0.5, y0 + 9.75, 1.38),                    // eyes
              kit.box(0.5, 0.1, 0.12, 0x3b3b3b, 0.5, y0 + 9.75, 1.38),
              kit.box(0.14, 0.34, 0.1, 0xc2272d, 0, y0 + 10.2, 1.42),                      // third eye
              kit.cone(1.15, 3.0, 0x2b2622, 0, y0 + 11.8, -0.1, 8),                         // jata (matted hair)
              kit.blob(0.45, 0xeef2f7, 0.7, y0 + 11.0, 0.6, 1, 0.6, 0.4, 1),              // crescent moon
              kit.part(new T.TorusGeometry(1.15, 0.2, 6, 14), 0x39483c, 0, y0 + 7.9, 0.1, PI / 2, 0, 0), // snake around the neck
            ];
            // arms, hands resting on the knees
            [-1, 1].forEach(function (sd) {
              parts.push(kit.part(new T.CylinderGeometry(0.55, 0.7, 4.0, 7), wht, sd * 3.2, y0 + 5.6, 0.8, 0.45, 0, sd * 0.3));
              parts.push(kit.blob(0.6, wht, sd * 3.9, y0 + 3.7, 2.2, 1, 0.6, 1.1, 0));
            });
            // Ganga streaming from the hair
            parts.push(kit.cyl(0.18, 0.12, 6.0, 0xdff1ff, -1.4, y0 + 8.6, 0.2, 5));
            parts.push(kit.blob(0.5, 0xdff1ff, -1.4, y0 + 5.5, 0.2, 1, 0.5, 1, 0));
            // trident
            parts.push(kit.cyl(0.13, 0.13, 18, 0x6b5a2b, 6.9, y0 + 9, 0, 6));
            [-0.8, 0, 0.8].forEach(function (dx) {
              parts.push(kit.cone(0.17, dx ? 1.9 : 2.6, GOLD, 6.9 + dx, y0 + 19.1, 0, 4));
            });
            parts.push(kit.box(2.0, 0.15, 0.15, GOLD, 6.9, y0 + 18.2, 0));
            parts.push(kit.box(0.3, 0.9, 0.05, 0xdc2626, 7.3, y0 + 16.5, 0)); // damaru-flag
            put(parts, x, sS, 0, -PI / 2);
          })();

          // Ghat steps + aarti platform on the bank near the statue
          (function ghat() {
            const p = [];
            for (let i = 0; i < 5; i++) p.push(kit.box(9 + i * 1.4, 0.45, 26 + i * 2.2, 0xd2c6a6, 0, -0.05 - i * 0.44, 0));
            p.push(kit.box(5, 0.5, 22, 0xe6dcc0, 3.8, 0.35, 0));
            for (let k = -2; k <= 2; k++) {
              p.push(kit.cyl(0.18, 0.18, 2.6, 0xb45309, 5.8, 1.9, k * 4.5, 6));
              p.push(kit.blob(0.32, 0xffb347, 5.8, 3.3, k * 4.5, 1, 1.2, 1, 0));
            }
            put(p, 26, sS - 8, 0, 0);
          })();

          // Rafts drifting on the river
          (function rafts() {
            const colors = [0xf97316, 0xfacc15, 0x2563eb, 0xef4444, 0x16a34a];
            let n = 0;
            for (let s = 40; s < t.c + t.w; s += 55 + rand() * 40) {
              const P = rowParams(s);
              if (P.gm > 0.05) continue;
              const x = P.xc + (rand() - 0.5) * P.rw * 0.9;
              const c = colors[n++ % colors.length];
              const p = [kit.blob(1.4, c, 0, 0.35, 0, 1.0, 0.34, 2.1, 1)];
              for (let k = 0; k < 4; k++) p.push(kit.blob(0.26, 0xfde047, (k % 2 ? 0.55 : -0.55), 0.95, -1.5 + k * 0.9, 1, 1, 1, 0));
              put(p, x, s, P.lv + 0.05, 0);
            }
          })();
        })();

        // ---------------- Devprayag: two rivers meet ----------------
        (function devprayag() {
          settle("devprayag", "ghat", { gap: 14, backRow: true });
          const t = town("devprayag");
          // Sangam temple on the promontory between the rivers
          const sT = t.c + t.w * 0.15;
          const P = rowParams(sT);
          const x = P.xc + P.rw + 46;
          const body = shikhara({ w: 6.2, tiers: 6, th: 1.9, body: 0xf3e3c3, band: SAFFRON, taper: 0.55 });
          const g = new T.Group();
          g.add(new T.Mesh(kit.merge(body.parts.concat([kit.box(12, 1.4, 12, 0xcdbf9f, 0, 0.1, 0), kit.box(9, 1.0, 9, 0xe6dcc0, 0, 1.3, 0)]).map(function (q) { return q; })), vc));
          const gp = groundAt(x, sT, [0, 0, 0]);
          g.position.set(gp[0], gp[1] - 0.2, gp[2]);
          g.rotation.y = curve.sample(sT).heading + PI / 2;
          kit.root.add(g);
        })();

        // ---------------- Gangotri / Badrinath / Kedarnath ----------------
        function plaza(c, s, w, d, hex) {
          return kit.placed(kit.merge([kit.box(w, 0.5, d, hex, 0, -0.25, 0)]), c, s, 0.02, 0);
        }
        function templeGangotri(s) {
          const side = -1, xC = side * 33;
          const p = [];
          p.push(kit.box(20, 0.7, 24, 0xd9d3c6, 0, 0, 0)); // plinth
          for (let i = 0; i < 5; i++) p.push(kit.box(8.5 - i * 0.2, 0.3, 1.2, 0xe6e0d2, -side * (10.6 + 0.0) , -0.0, 0)); // placeholder steps (hidden)
          p.push(kit.box(9, 7.5, 9, 0xf3efe6, 0, 4.4, -1));                                  // sanctum
          p.push(kit.box(6.6, 5.2, 6.8, 0xf3efe6, 0, 3.3, 6.4));                              // mandapa
          p.push(kit.box(7.2, 0.5, 7.4, 0xc9a227, 0, 6.1, 6.4));                               // gold band
          const sh = shikhara({ w: 7.6, tiers: 5, th: 1.7, body: 0xf3efe6, band: GOLD, taper: 0.58, y0: 8.0 });
          sh.parts.forEach(function (q) { p.push(q); });
          p.push(kit.cone(3.2, 2.8, GOLD, 0, 9.3, 6.4, 4));
          // steps toward the road
          for (let i = 0; i < 5; i++) p.push(kit.box(7.5, 0.28, 1.3, 0xe6e0d2, 0, 0.2 + i * 0.28, 10 + (4 - i) * 1.1 + 0.0));
          put(p, xC, s, 0.0, PI / 2);
          // river-side marble ghat
          put([kit.box(22, 0.6, 14, 0xe9e3d6, 0, 0, 0), kit.box(1.0, 0.9, 14, 0xc9a227, 10.5, 0.7, 0), kit.box(1.0, 0.9, 14, 0xc9a227, -10.5, 0.7, 0)], 22, s + 8, 0, 0);
        }
        function templeBadrinath(s) {
          const xC = -34;
          const p = [];
          p.push(kit.box(26, 0.8, 28, 0xcfc8ba, 0, 0, 0));
          // Singhdwar: the painted gateway
          const bands = [0xd64545, 0xf2c230, 0x3563c9, 0x2f9e5a, 0xd64545, 0xf2c230];
          bands.forEach(function (c, i) { p.push(kit.box(15, 1.7, 3.2, c, 0, 1.5 + i * 1.7, 8)); });
          p.push(kit.box(5.4, 7.4, 3.5, 0x1b2230, 0, 4.6, 8));                                // arch opening
          p.push(kit.cone(8.6, 4.2, 0xf6f1e4, 0, 14.0, 8, 4));
          p.push(kit.box(15.6, 0.5, 3.8, GOLD, 0, 11.9, 8));
          // temple body behind + golden dome
          p.push(kit.box(11, 9.5, 11, 0xe9c25a, 0, 5.4, -3));
          [0, 1, 2].forEach(function (i) { p.push(kit.box(11 - i * 1.2, 0.5, 11 - i * 1.2, 0xd64545, 0, 3.4 + i * 3.1, -3)); });
          p.push(kit.cone(7.2, 5.6, 0xc9a227, 0, 12.2, -3, 4));
          [-6.2, -3.1, 3.1, 6.2].forEach(function (x) { p.push(kit.blob(0.55, GOLD, x, 12.9, 8, 1, 1.2, 1, 1)); });
          [-8.8, 8.8].forEach(function (x) {
            p.push(kit.cyl(0.1, 0.1, 9, 0x6b5a2b, x, 4.5, 11, 5));
            p.push(kit.box(2.2, 1.3, 0.05, 0xdc2626, x + (x < 0 ? 1.2 : -1.2), 8.4, 11));
          });
          p.push(kit.blob(3.6, GOLD, 0, 15.6, -3, 1, 1.15, 1, 1));
          p.push(kit.cyl(0.08, 0.08, 3.6, 0x6b5a2b, 0, 19.8, -3, 5));
          p.push(kit.box(1.6, 0.8, 0.06, 0xdc2626, 0.8, 21, -3));
          for (let i = 0; i < 6; i++) p.push(kit.box(8, 0.28, 1.2, 0xe2dccd, 0, 0.5 + i * 0.28, 12.4 + (5 - i) * 1.2)); // steps
          put(p, xC, s, 0.0, PI / 2);
        }
        function templeKedarnath(s) {
          const xC = -36;
          const p = [];
          p.push(kit.box(30, 0.6, 34, 0xb3ada2, 0, 0, 0));
          // mandapa with sloped slate roof
          p.push(kit.box(12, 7, 11, 0xb9b3a6, 0, 4.1, 6));
          const roofG = kit.gableGeo(12, 11, 7.6, 3.6, 0.9, 3, 3);
          p.push(kit.tint(roofG.slopes, 0x6d7782));
          p.push(kit.tint(roofG.gables, 0xb9b3a6));
          p.geoOffset = null;
          // main sanctum: tall curved stone shikhara
          p.push(kit.box(10, 8.5, 10, 0xb9b3a6, 0, 4.7, -5));
          const sh = shikhara({ w: 8.6, tiers: 9, th: 2.1, body: 0xc2bcaf, band: 0x9a948a, taper: 0.7, curve: 1.8, y0: 9.0, gold: GOLD });
          sh.parts.forEach(function (q) { q.translate(0, 0, -5); p.push(q); });
          // Nandi in front, stone wall around
          p.push(kit.cyl(0.12, 0.12, 14, 0x6b5a2b, 11, 7, 15, 5));
          p.push(kit.box(3.2, 2.0, 0.06, SAFFRON, 12.6, 12.8, 15)); // dhwaja flag
          [-1, 1].forEach(function (sd) { [0, 1].forEach(function (k) { p.push(kit.cyl(0.35, 0.4, 2.6, 0xb9b3a6, sd * 4.6, 1.6, 14 + k * 4, 6)); p.push(kit.blob(0.5, 0xffcc66, sd * 4.6, 3.2, 14 + k * 4, 1, 1, 1, 0)); }); });
          p.push(kit.box(2.2, 1.7, 3.4, 0xe3ddd0, 0, 1.4, 17.5));
          p.push(kit.blob(0.85, 0xe3ddd0, 0, 2.6, 19.4, 1, 1, 1.2, 1));
          p.push(kit.box(0.2, 0.5, 0.2, 0x6b5a2b, 0.5, 3.3, 19.6));
          p.push(kit.box(0.2, 0.5, 0.2, 0x6b5a2b, -0.5, 3.3, 19.6));
          [-1, 1].forEach(function (sd) {
            p.push(kit.box(0.9, 1.5, 34, 0x7c7870, sd * 15.2, 0.9, 0));
          });
          for (let i = 0; i < 5; i++) p.push(kit.box(9, 0.28, 1.2, 0xa8a296, 0, 0.5 + i * 0.26, 21.6 + (4 - i) * 1.2));
          const g = kit.merge(p.filter(Boolean));
          const mesh = new T.Mesh(g, vc);
          kit.place(mesh, xC, s, 0.0, PI / 2);
        }
        // prayer-flag strings across the road
        const FLAGS = [0x2a6fdb, 0xf8fafc, 0xe03131, 0x2f9e44, 0xfab005];
        const flagAt = [];
        function flagString(s, hi) {
          for (let q = 0; q < flagAt.length; q++) if (Math.abs(flagAt[q] - s) < 60) return;
          flagAt.push(s);
          const p = [];
          p.push(kit.cyl(0.14, 0.18, 9.5, 0x6b4a2b, -17.2, 4.75, 0, 6));
          p.push(kit.cyl(0.14, 0.18, 9.5, 0x6b4a2b, 17.2, 4.75, 0, 6));
          const n = 26;
          for (let i = 0; i < n; i++) {
            const u = (i + 0.5) / n;
            const x = -17.2 + 34.4 * u;
            const y = 8.7 - Math.sin(u * PI) * 1.5;
            p.push(kit.box(0.95, 0.75, 0.04, FLAGS[(i + hi) % 5], x, y - 0.45, 0));
          }
          for (let i = 0; i < n; i++) {
            const u = i / n, v = (i + 1) / n;
            p.push(kit.beam([-17.2 + 34.4 * u, 0, 8.7 - Math.sin(u * PI) * 1.5], [-17.2 + 34.4 * v, 0, 8.7 - Math.sin(v * PI) * 1.5], 0.025, 0x3a2f24, 3));
          }
          put(p.map(function (g) { return g; }), 0, s, 0, 0);
        }

        // Gangotri
        (function highTowns() {
          const g = town("gangotri"), b = town("badrinath"), k = town("kedarnath");
          settle("gangotri", "stone", { gap: 14, riverSide: false });
          settle("badrinath", "lodge", { gap: 8, riverSide: false, backRow: true, skip: [b.c - 40, b.c + 40] });
          settle("kedarnath", "stone", { gap: 20, riverSide: false, skip: [k.c - 52, k.c + 5] });
          templeGangotri(g.c);
          templeBadrinath(b.c);
          templeKedarnath(Math.min(k.c - 20, L - 30));
          [g, b, k].forEach(function (t) {
            for (let s = t.c - t.w * 0.7, i = 0; s < t.c + t.w * 0.7; s += 70, i++) flagString(s, i);
          });
        })();

        // ---------------- Roadside: signs, parapets, shrines, prayer flags ----------------
        (function roadside() {
          // altitude boards
          for (let i = 1; i <= 9; i++) {
            const u = i / 10;
            const s = u * L - 20;
            const alt = Math.round(W.altAt(u) / 10) * 10;
            const key = "ut:sign:alt" + alt;
            const tex = kit.canvasTexture(key, 256, 112, function (g, w, h) {
              g.fillStyle = "#1e4fa3"; g.fillRect(0, 0, w, h);
              g.strokeStyle = "#f8fafc"; g.lineWidth = 5; g.strokeRect(5, 5, w - 10, h - 10);
              g.fillStyle = "#f8fafc"; g.textAlign = "center"; g.textBaseline = "middle";
              g.font = "bold 22px Arial, sans-serif"; g.fillText("ALTITUDE", w / 2, 30);
              g.font = "bold 44px Arial, sans-serif"; g.fillText(alt.toLocaleString("en-US") + " m", w / 2, 74);
            }, { repeat: false });
            const sign = new T.Group();
            sign.add(new T.Mesh(new T.PlaneGeometry(3.6, 1.6), kit.lambert("ut:signmat:" + key, { map: tex })));
            sign.children[0].position.set(0, 2.9, 0);
            const posts = new T.Mesh(kit.merge([kit.cyl(0.07, 0.07, 3.4, 0x475569, -1.4, 1.7, -0.06, 5), kit.cyl(0.07, 0.07, 3.4, 0x475569, 1.4, 1.7, -0.06, 5)]), vc);
            sign.add(posts);
            kit.place(sign, -17.6, s, 0, PI);
          }
          // black-and-white parapet stones along the drop (river side, both sides over the gorge)
          const stone = kit.prop("ut:parapet", function () {
            return [kit.box(1.15, 0.7, 0.55, 0xffffff, 0, 0.35, 0)];
          });
          const items = [];
          let n = 0;
          for (let s = 4; s < L + 880; s += 2.3) {
            const P = rowParams(s);
            if (P.tm > 0.2 || P.town > 0.8 && false) continue;
            const c = n++ % 2 ? 0x16181d : 0xf2f2ee;
            items.push({ x: 15.1, s: s, y: 0.0, rot: PI / 2, c: c });
            if (P.gm > 0.3) items.push({ x: -15.1, s: s, y: 0.0, rot: PI / 2, c: c });
          }
          kit.scatter(stone, vc, items);

          // low retaining wall on the hillside of the road
          const wall = [];
          for (let s = 20; s < L + 860; s += 8) {
            const P = rowParams(s + 4);
            if (P.tm > 0.2 || P.town > 0.5 || P.gm > 0.05) continue;
            wall.push(kit.placed(kit.box(0.7, 1.0, 8.1, 0x8d877b, 0, 0.45, 0), -15.8, s + 4, 0));
            wall.push(kit.placed(kit.box(0.76, 0.14, 8.1, 0xcfc8ba, 0, 1.0, 0), -15.8, s + 4, 0));
          }
          wall.forEach(function (g, i) { addGeo(g, 20 + i * 4); });

          // electric poles and sagging wires along the hillside of the road
          (function poles() {
            const step = 44;
            let prev = null;
            const geos = [];
            for (let s = 30; s < L + 860; s += step) {
              const P = rowParams(s);
              if (P.tm > 0.02 || P.gm > 0.02) { prev = null; continue; }
              geos.push(kit.placed(kit.merge([
                kit.cyl(0.13, 0.17, 8.6, 0x6b5a48, 0, 4.3, 0, 6),
                kit.box(2.4, 0.14, 0.14, 0x4a3b2c, 0, 7.9, 0),
                kit.box(0.14, 0.2, 0.14, 0xe5e7eb, -1.0, 8.1, 0),
                kit.box(0.14, 0.2, 0.14, 0xe5e7eb, 1.0, 8.1, 0),
                kit.box(0.14, 0.2, 0.14, 0xe5e7eb, 0, 8.55, 0),
              ]), -16.9, s, 0, PI / 2));
              if (prev !== null) {
                [-1.0, 0, 1.0].forEach(function (dz) {
                  const y = dz === 0 ? 8.6 : 8.2;
                  for (let k = 0; k < 4; k++) {
                    const u0 = k / 4, u1 = (k + 1) / 4;
                    const sag = function (u) { return Math.sin(u * PI) * 0.9; };
                    geos.push(kit.beam([-16.9 + dz, prev + (s - prev) * u0, y - sag(u0)], [-16.9 + dz, prev + (s - prev) * u1, y - sag(u1)], 0.025, 0x1f2328, 3));
                  }
                });
              }
              prev = s;
            }
            geos.forEach(function (g, i) { addGeo(g, 30 + i * 9); });
          })();

          // waterfalls streaming down the hillside into roadside culverts
          (function waterfalls() {
            const pts = [];
            const wpv = [0, 0, 0];
            const UPV = new T.Vector3(0, 1, 0);
            let sF = 0.2 * L;
            const geos = [];
            for (let q = 0; q < 12 && sF < 0.78 * L; q++, sF += (0.58 * L) / 11 + rand() * 40) {
              const P = rowParams(sF);
              if (P.town > 0.2 || P.gm > 0.05 || P.tm > 0.05) continue;
              const aTop = 60 + rand() * 50;
              const aList = [aTop, aTop * 0.72, aTop * 0.5, aTop * 0.34, 28, 20.5];
              const line = aList.map(function (a) {
                groundAt(-a, sF + (aTop - a) * 0.12, wpv);
                return new T.Vector3(wpv[0], wpv[1] + 0.35, wpv[2]);
              });
              for (let k = 0; k < line.length - 1; k++) {
                const dir = new T.Vector3().subVectors(line[k + 1], line[k]);
                const len = dir.length();
                const g = new T.CylinderGeometry(0.5 + k * 0.1, 0.5 + k * 0.1, len, 6, 1, true);
                const quat = new T.Quaternion().setFromUnitVectors(UPV, dir.clone().normalize());
                g.applyMatrix4(new T.Matrix4().compose(line[k].clone().add(line[k + 1]).multiplyScalar(0.5), quat, new T.Vector3(1, 1, 1)));
                geos.push(kit.tint(g, 0xeaf6ff));
              }
              const e = line[line.length - 1];
              const sp = kit.blob(1.5, 0xf4fbff, e.x, e.y + 0.2, e.z, 1.2, 0.5, 1.2, 1);
              geos.push(sp);
              addGeo(kit.merge(geos.splice(0)), sF);
            }
          })();

          // roadside shrines (small, saffron, with a bell and flags)
          for (let s = 160; s < L - 40; s += 260 + rand() * 120) {
            const P = rowParams(s);
            if (P.town > 0.3 || P.gm > 0.05 || P.tm > 0.05) continue;
            const side = rand() < 0.6 ? -1 : 1;
            const sh = [
              kit.box(2.6, 0.5, 2.6, 0xcfc8ba, 0, 0.25, 0),
              kit.box(1.8, 1.6, 1.8, 0xf3e3c3, 0, 1.3, 0),
              kit.cone(1.5, 1.6, SAFFRON, 0, 2.9, 0, 4),
              kit.blob(0.2, GOLD, 0, 3.8, 0),
              kit.cyl(0.04, 0.04, 2.4, 0x6b5a2b, 1.2, 1.5, 0.9, 4),
              kit.box(0.7, 0.45, 0.04, 0xdc2626, 1.55, 2.5, 0.9),
            ];
            put(sh, side * 19.5, s, 0.0, side < 0 ? PI / 2 : -PI / 2);
          }
          // prayer flags across the high road
          for (let s = 0.58 * L; s < 0.995 * L; s += 150 + rand() * 80) {
            const P = rowParams(s);
            if (P.tm > 0.02 || P.gm > 0.02 || P.town > 0.2) continue;
            flagString(s, Math.floor(s) % 5);
          }
        })();

        // ---------------- Bhagirathi gorge viaduct ----------------
        (function viaduct() {
          const sa = zn.bridgeStart - 14, sb = zn.bridgeEnd + 28;
          const stone = 0xb6b0a3, steel = 0x2d4a74;
          // underside slab + painted fascia + railings
          for (let s = sa; s < sb; s += 8) {
            const parts = [
              kit.box(31.2, 1.0, 8.05, stone, 0, -0.55, 4),
              kit.box(0.5, 1.4, 8.05, 0xe8e2d4, -15.5, -0.45, 4),
              kit.box(0.5, 1.4, 8.05, 0xe8e2d4, 15.5, -0.45, 4),
              kit.box(0.52, 0.3, 8.07, SAFFRON, -15.5, -0.1, 4),
              kit.box(0.52, 0.3, 8.07, SAFFRON, 15.5, -0.1, 4),
            ];
            for (let k = 0; k < 2; k++) {
              [-15.2, 15.2].forEach(function (x) {
                parts.push(kit.box(0.16, 1.4, 0.16, steel, x, 0.7, k * 4 + 0.1));
              });
            }
            [-15.2, 15.2].forEach(function (x) {
              parts.push(kit.box(0.12, 0.12, 8.05, steel, x, 1.35, 4));
              parts.push(kit.box(0.1, 0.1, 8.05, steel, x, 0.8, 4));
            });
            put(parts, 0, s, 0, 0);
          }
          // piers down to the river bed
          for (let s = sa + 24; s < sb - 10; s += 48) {
            const P = rowParams(s);
            const parts = [];
            [-11, 0, 11].forEach(function (x) {
              const bed = heightAt(x, P) - 1.5;
              parts.push(kit.cyl(1.7, 2.7, -1.1 - bed, 0xa59d90, x, (bed - 1.1) / 2, 0, 8));
            });
            parts.push(kit.box(29, 1.8, 3.6, 0xb6b0a3, 0, -1.9, 0));
            put(parts, 0, s, 0, 0);
          }
          // cable-stayed pylons with prayer flags
          const nP = 3;
          for (let k = 0; k < nP; k++) {
            const s = zn.bridgeStart + (zn.bridgeEnd - zn.bridgeStart) * (0.2 + 0.3 * k);
            const P = rowParams(s);
            const parts = [];
            [-18.2, 18.2].forEach(function (x) {
              const bed = heightAt(x, P) - 2;
              const top = 50;
              parts.push(kit.box(2.0, top - bed, 2.4, 0xe9edf2, x, bed + (top - bed) / 2, 0));
              parts.push(kit.cone(1.6, 3.2, 0xe03131, x, top + 1.6, 0, 4));
            });
            parts.push(kit.box(37, 1.5, 2.4, 0xe9edf2, 0, 32, 0));
            parts.push(kit.box(37, 1.5, 2.4, 0xe9edf2, 0, 48, 0));
            put(parts, 0, s, 0, 0);
            const cables = [];
            [-1, 1].forEach(function (sd) {
              [-1, 1].forEach(function (dir) {
                for (let i = 1; i <= 6; i++) {
                  const off = dir * (9 + i * 11);
                  cables.push(kit.beam([sd * 18.2, s, 49 - i * 2.4], [sd * 15.2, s + off, 1.2], 0.1, 0xe7d9a8, 4));
                }
              });
              // prayer-flag strings from the pylon top down to the deck, far out
              [-1, 1].forEach(function (dir) {
                const a = [sd * 18.2, s, 50], b = [sd * 15.2, s + dir * 100, 1.4];
                const nF = 30;
                for (let i = 0; i < nF; i++) {
                  const u = (i + 0.5) / nF;
                  const pt = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u - 1.6 * Math.sin(u * PI)];
                  const fl = kit.box(0.5, 0.8, 0.9, FLAGS[(i + k) % 5], 0, 0, 0);
                  cables.push(kit.placed(fl, pt[0], pt[1], pt[2] - 0.7, 0));
                }
                cables.push(kit.beam(a, b, 0.03, 0x3a2f24, 3));
              });
            });
            cables.forEach(function (g) { addGeo(g, s); });
          }
        })();

        // ---------------- Hill tunnel ----------------
        (function tunnel() {
          const t0 = zn.tunnelStart, t1 = zn.tunnelEnd;
          const rock = 0x8c867b;
          const tunMat = kit.lambert("ut:tunnel", { vertexColors: true, emissive: 0x6a645a });
          const tunBucket = new Map();
          function tput(parts, s) {
            const g = kit.placed(kit.merge(parts), 0, s, 0, 0);
            const k = Math.floor(s / 240);
            if (!tunBucket.has(k)) tunBucket.set(k, []);
            tunBucket.get(k).push(g);
          }
          for (let s = t0; s < t1; s += 12) {
            const parts = [
              kit.box(1.3, 8.2, 12.2, 0xb3ac9c, -9.3, 4.1, 6),
              kit.box(1.3, 8.2, 12.2, 0xb3ac9c, 9.3, 4.1, 6),
              kit.box(28, 1.1, 12.2, rock, 0, 8.8, 6),
              kit.box(12, 0.15, 0.7, 0xfff1c4, 0, 8.18, 6),
              kit.box(0.2, 0.5, 0.9, 0xffb347, -8.55, 3.6, 6),
              kit.box(0.2, 0.5, 0.9, 0xffb347, 8.55, 3.6, 6),
              kit.box(19.4, 0.6, 0.7, 0xa39c8c, 0, 8.1, 0.4),                               // ceiling rib
              kit.box(0.06, 0.45, 12.1, 0xf5c542, -8.6, 1.1, 6),
              kit.box(0.06, 0.45, 12.1, 0xf5c542, 8.6, 1.1, 6),
              kit.box(0.06, 0.2, 12.1, 0xffffff, -8.6, 1.5, 6),
              kit.box(0.06, 0.2, 12.1, 0xffffff, 8.6, 1.5, 6),
              kit.box(0.5, 0.2, 0.5, 0xffffff, -4.5, 8.0, 6),
              kit.box(0.5, 0.2, 0.5, 0xffffff, 4.5, 8.0, 6),
            ];
            tput(parts, s);
          }
          tunBucket.forEach(function (list) { kit.addMerged(list, tunMat); });
          [t0, t1].forEach(function (s, idx) {
            const p = [
              kit.box(4, 13, 3.5, 0x9a9488, -11.5, 6.5, 0),
              kit.box(4, 13, 3.5, 0x9a9488, 11.5, 6.5, 0),
              kit.box(27, 3.2, 3.5, 0x9a9488, 0, 10.9, 0),
              kit.box(27.6, 0.5, 3.9, SAFFRON, 0, 12.7, 0),
              kit.box(27, 0.35, 3.7, 0xf3efe6, 0, 9.35, 0),
            ];
            put(p, 0, s, 0, idx ? PI : 0);
            const tex = kit.canvasTexture("ut:sign:tunnel", 512, 96, function (g, w, h) {
              g.fillStyle = "#15397a"; g.fillRect(0, 0, w, h);
              g.strokeStyle = "#f8fafc"; g.lineWidth = 5; g.strokeRect(5, 5, w - 10, h - 10);
              g.fillStyle = "#f8fafc"; g.textAlign = "center"; g.textBaseline = "middle";
              g.font = "bold 40px Arial, sans-serif"; g.fillText("HIMALAYAN HILL TUNNEL", w / 2, 36);
              g.font = "bold 24px Arial, sans-serif"; g.fillText("Headlights on  ·  No overtaking", w / 2, 72);
            }, { repeat: false });
            const sign = new T.Mesh(new T.PlaneGeometry(14, 2.6), kit.lambert("ut:signmat:tunnel", { map: tex }));
            kit.place(sign, 0, s + (idx ? 1.9 : -1.9), 10.9, idx ? 0 : PI);
          });
        })();

        flushBucket();
        const vegetation = plantVegetation();
        function flushBucket() {
          bucket.forEach(function (list, k) {
            const m = kit.addMerged(list, vc);
            if (m) {
              m.userData.noBatch = true;
              cull.push({ mesh: m, lo: k * 240 - 60, hi: k * 240 + 300 });
            }
          });
        }

        // ================== vegetation ==================
        function plantVegetation() {
          const sal = kit.prop("ut:sal", function () {
            return [kit.cyl(0.22, 0.34, 3.6, 0x6b4a2b, 0, 1.8, 0, 6), kit.blob(2.6, 0x3d8a33, 0, 4.2, 0, 1, 0.75, 1, 1), kit.blob(2.2, 0x48963a, 1.3, 5.3, 0.5, 1, 0.8, 1, 1), kit.blob(2.1, 0x3a8030, -1.3, 5.0, -0.6, 1, 0.8, 1, 1), kit.blob(1.8, 0x4fa040, 0.1, 6.6, 0.1, 1, 0.8, 1, 1), kit.blob(1.6, 0x357a2d, -0.5, 4.2, 1.5, 1, 0.8, 1, 1)];
          });
          const oak = kit.prop("ut:oak", function () {
            return [kit.cyl(0.25, 0.4, 3.0, 0x5d4636, 0, 1.5, 0, 6), kit.blob(2.8, 0x2f7a3d, 0, 4.4, 0, 1, 0.78, 1, 1), kit.blob(2.0, 0x2a6f37, 1.6, 5.0, 0.6, 1, 0.8, 1, 1), kit.blob(1.9, 0x34823f, -1.5, 4.8, -0.7, 1, 0.8, 1, 1), kit.blob(1.5, 0x3a8a44, 0, 6.2, 0, 1, 0.8, 1, 1)];
          });
          const pine = kit.prop("ut:pine", function () {
            const p = [kit.cyl(0.2, 0.3, 2.4, 0x5a3d26, 0, 1.2, 0, 6)];
            [[2.7, 3.0, 2.9], [2.3, 2.8, 4.7], [1.85, 2.6, 6.4], [1.35, 2.3, 7.9], [0.8, 1.9, 9.2]].forEach(function (t) { p.push(kit.cone(t[0], t[1], 0x2f6b46, 0, t[2], 0, 7)); });
            return p;
          });
          const birch = kit.prop("ut:birch", function () {
            return [kit.cyl(0.14, 0.2, 4.6, 0xe9e6dc, 0, 2.3, 0, 5), kit.blob(1.7, 0xa9bf4f, 0, 5.4, 0, 1, 1.15, 1, 1), kit.blob(1.2, 0x98b044, 0.6, 6.4, 0.2, 1, 1.1, 1, 1)];
          });
          const rhodo = kit.prop("ut:rhodo", function () {
            const p = [kit.blob(1.0, 0x2f5d33, 0, 0.8, 0, 1.4, 0.85, 1.2, 1)];
            for (let i = 0; i < 6; i++) p.push(kit.blob(0.24, 0xe23b5a, Math.cos(i * 1.7) * 0.9, 1.15 + (i % 3) * 0.18, Math.sin(i * 1.7) * 0.7, 1, 1, 1, 0));
            return p;
          });
          const shrub = kit.prop("ut:shrub", function () {
            return [kit.blob(0.8, 0x9a8f4a, 0, 0.45, 0, 1.4, 0.65, 1.1, 1), kit.blob(0.5, 0x8a8040, 0.6, 0.3, 0.3, 1, 0.7, 1, 0)];
          });
          const rock = kit.prop("ut:rock", function () {
            return [kit.blob(1.3, 0x8f8b84, 0, 0.55, 0, 1.4, 0.85, 1.1, 0), kit.blob(0.8, 0x77736c, 1.2, 0.3, 0.5, 1, 0.7, 1, 0)];
          });
          const sets = { sal: [], oak: [], pine: [], birch: [], rhodo: [], shrub: [], rock: [], cliff: [] };
          const cliffRock = kit.prop("ut:cliff", function () {
            return [kit.blob(2.6, 0x8a857c, 0, 1.6, 0, 1.2, 1.1, 1.0, 1), kit.blob(1.8, 0x77736b, 2.0, 1.0, 0.8, 1, 1.2, 1, 1), kit.blob(1.5, 0x9b968c, -1.6, 0.9, -0.9, 1, 0.9, 1.2, 1)];
          });
          const wp = [0, 0, 0];
          function plant(kind, x, s, sc, c) {
            groundAt(x, s, wp);
            sets[kind].push({ x: wp[0], y: wp[1] - 0.35, z: wp[2], s: s, rot: rand() * 6.283, sc: sc, c: c });
          }
          const tint = function () {
            const v = 0.72 + rand() * 0.28;
            return (Math.round(v * 255) << 16) | (Math.round(Math.min(1, v + 0.04) * 255) << 8) | Math.round(v * 255 * 0.95);
          };
          const step = Math.max(6, Math.min(13, L / 460));
          for (let s = S0 + 10; s < S1 - 10; s += step * (0.7 + rand() * 0.6)) {
            const P = rowParams(s);
            const u = P.uc;
            const treeRel = tab2(u);
            [-1, 1].forEach(function (side) {
              for (let k = 0; k < 5; k++) {
                const a = 18.5 + Math.pow(rand(), 1.6) * 270;
                const x = side * a;
                if (a < 58 && P.town > 0.3) continue;
                if (a < 70 && P.gm > 0.03) continue;
                if (a < 26 && P.tm > 0.05) continue;
                const h = heightAt(x, P);
                const slope = Math.abs(heightAt(x + 3, P) - heightAt(x - 3, P)) / 6;
                if (slope > 0.95) {
                  if (slope < 1.5 && a < 160 && u > 0.15 && rand() < 0.5) plant("cliff", x, s, 1.6 + rand() * 2.6, tint());
                  continue;
                }
                if (Math.abs(x - P.xc) < P.rw + 3 && h < P.lv + 1.8) continue;
                const forestN = W.fbmN(s * 0.011 + 100, a * 0.012);
                const dens = (u < 0.3 ? 0.9 : 0.8) * (forestN < 0.3 ? 0.08 : Math.min(1, (forestN - 0.3) / 0.15)) + (a < 30 ? 0.15 : 0);
                if (rand() > dens) continue;
                if (h > treeRel + (forestN - 0.5) * 50) {
                  if (rand() < 0.35) plant(rand() < 0.5 ? "shrub" : "rock", x, s, 0.8 + rand() * 1.3, tint());
                  continue;
                }
                const r = rand();
                const sc = 0.8 + rand() * 0.8;
                if (u < 0.22) plant(r < 0.55 ? "sal" : r < 0.8 ? "oak" : "pine", x, s, sc, tint());
                else if (u < 0.55) plant(r < 0.45 ? "pine" : r < 0.8 ? "oak" : r < 0.9 ? "sal" : "rhodo", x, s, r < 0.9 ? sc : 1.0 + rand(), r < 0.9 ? tint() : undefined);
                else if (u < 0.84) plant(r < 0.65 ? "pine" : r < 0.82 ? "birch" : "rhodo", x, s, r < 0.82 ? sc : 1.1 + rand() * 0.6, r < 0.82 ? tint() : undefined);
                else plant(r < 0.5 ? "birch" : "pine", x, s, 0.65 + rand() * 0.45, tint());
              }
            });
          }
          // roadside boulders and bushes
          for (let s = 30; s < S1 - 30; s += 22 + rand() * 20) {
            const P = rowParams(s);
            if (P.tm > 0.05 || P.gm > 0.03) continue;
            const x = -(17.5 + rand() * 5);
            plant("rock", x, s, 0.6 + rand() * 1.1, tint());
            if (P.town < 0.3) plant(P.uc > 0.82 ? "shrub" : "rhodo", (rand() < 0.5 ? -1 : 1) * (16.8 + rand() * 2), s + 7, 0.7 + rand() * 0.5, undefined);
          }
          scatterW(sal, vc, sets.sal);
          scatterW(oak, vc, sets.oak);
          scatterW(pine, vc, sets.pine);
          scatterW(birch, vc, sets.birch);
          scatterW(rhodo, vc, sets.rhodo);
          scatterW(shrub, vc, sets.shrub);
          scatterW(rock, vc, sets.rock);
          scatterW(cliffRock, vc, sets.cliff);
          return null;
        }
        function tab2(u) {
          return W.treeLine(u);
        }
        let cullT = 0;
        return {
          update: function (dt, camera, s) {
            cullT -= dt;
            if (cullT > 0) return;
            cullT = 0.3;
            for (let i = 0; i < cull.length; i++) {
              const c = cull[i];
              c.mesh.visible = c.hi > s - 260 && c.lo < s + 1500;
            }
          },
        };
      }
    },
  });
})();
