/* Speed Rush car builder (lobby showroom + race scene).
 *
 * Bodies are LOFTED: a series of rounded cross-sections along the car's
 * length, interpolated smoothly, so bonnets slope, roofs curve, tails taper
 * and the wheel arches are cut into the sills. Paint is a clear-coated
 * physical material that reflects a shared sky/studio environment; glass is
 * dark tinted and reflective. Liveries are painted into a texture laid out in
 * the body's own UV space so they wrap the curves exactly.
 *
 * Vehicle types: gt, muscle, hyper (closed cars from one loft system) and
 * formula (open-wheel single seater).
 *
 *   CarModels.createCar({
 *     model, color, style: {finish, rims, rim_color, livery, spoiler},
 *     number, name, isLocal, includeDriver, lod: "high"|"low",
 *     headlightsOn, withSpotLight
 *   })
 *
 * The returned group's userData keeps the contract the race scene animates:
 * bodyRig, wheels (spin on X), brakeLights, flames, headlightBeams (night
 * light pools), spotLight, driverHead, steerWheel.
 */
window.CarModels = (function () {
  "use strict";

  const RIM_HEX = {
    silver: 0xcbd5e1, gunmetal: 0x3f4652, black: 0x111318,
    gold: 0xc9a227, bronze: 0x8c5a2b, white: 0xf8fafc,
  };
  const DEFAULT_STYLE = { finish: "metallic", rims: "sport", rim_color: "gunmetal", livery: "none", spoiler: "lip" };

  // ------------------------------------------------------------------
  // Shared resources (live for the whole page; disposeTree skips them)
  // ------------------------------------------------------------------
  const shared = {};
  function markShared(res) {
    res.userData.shared = true;
    return res;
  }

  function envTexture() {
    if (shared.env) return shared.env;
    // A soft studio/sky panorama: bright horizon band and a few soft boxes
    // give paint and glass believable reflections without any image files.
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 256;
    const g = c.getContext("2d");
    const sky = g.createLinearGradient(0, 0, 0, 256);
    sky.addColorStop(0, "#5f7593");
    sky.addColorStop(0.4, "#b9c8db");
    sky.addColorStop(0.5, "#dfe7f1");
    sky.addColorStop(0.54, "#4b5260");
    sky.addColorStop(1, "#15181f");
    g.fillStyle = sky;
    g.fillRect(0, 0, 512, 256);
    g.fillStyle = "rgba(255,255,255,0.75)";
    [[40, 40, 70, 14], [210, 30, 90, 12], [380, 46, 60, 16]].forEach(function (r) {
      g.fillRect(r[0], r[1], r[2], r[3]);
    });
    const tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    shared.env = markShared(tex);
    return shared.env;
  }

  function carbonTexture() {
    if (shared.carbon) return shared.carbon;
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 64;
    const g = c.getContext("2d");
    g.fillStyle = "#16181d";
    g.fillRect(0, 0, 64, 64);
    for (let y = 0; y < 64; y += 8) {
      for (let x = 0; x < 64; x += 8) {
        g.fillStyle = (x + y) % 16 === 0 ? "#2a2e36" : "#1d2026";
        g.fillRect(x, y, 8, 4);
        g.fillStyle = (x + y) % 16 === 0 ? "#1d2026" : "#2a2e36";
        g.fillRect(x, y + 4, 8, 4);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(6, 6);
    tex.colorSpace = THREE.SRGBColorSpace;
    shared.carbon = markShared(tex);
    return shared.carbon;
  }

  function makeShadowTexture() {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext("2d");
    const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
    grad.addColorStop(0, "rgba(8, 10, 16, 0.62)");
    grad.addColorStop(1, "rgba(8, 10, 16, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }

  function lightPoolTexture() {
    // Elliptical falloff that reaches zero before every edge of the texture,
    // brightest just ahead of the bumper: a soft pool, no visible outline.
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 256;
    const g = c.getContext("2d");
    g.save();
    g.translate(64, 150);
    g.scale(1, 1.9);
    const grad = g.createRadialGradient(0, 22, 2, 0, 8, 60);
    grad.addColorStop(0, "rgba(255, 246, 220, 0.9)");
    grad.addColorStop(0.35, "rgba(255, 242, 210, 0.5)");
    grad.addColorStop(0.75, "rgba(255, 240, 205, 0.12)");
    grad.addColorStop(1, "rgba(255, 240, 205, 0)");
    g.fillStyle = grad;
    g.fillRect(-64, -80, 128, 140);
    g.restore();
    return new THREE.CanvasTexture(c);
  }

  function mats() {
    if (shared.mats) return shared.mats;
    const env = envTexture();
    const m = {
      glass: new THREE.MeshPhysicalMaterial({
        color: 0x0b111c, metalness: 0.25, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.03,
        envMap: env, envMapIntensity: 1.35,
      }),
      glassLow: new THREE.MeshStandardMaterial({ color: 0x0f1724, metalness: 0.4, roughness: 0.12, envMap: env }),
      carbon: new THREE.MeshStandardMaterial({ map: carbonTexture(), color: 0xffffff, roughness: 0.42, metalness: 0.35, envMap: env, envMapIntensity: 0.6 }),
      trim: new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.55, metalness: 0.2 }),
      grille: new THREE.MeshStandardMaterial({ color: 0x07080b, roughness: 0.8 }),
      chrome: new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.12, metalness: 1, envMap: env }),
      tire: new THREE.MeshStandardMaterial({ color: 0x1a1b1f, roughness: 0.92 }),
      disc: new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.45, metalness: 0.85, envMap: env }),
      caliper: new THREE.MeshStandardMaterial({ color: 0xc81e1e, roughness: 0.4, metalness: 0.2 }),
      headlight: new THREE.MeshBasicMaterial({ color: 0xf8fbff }),
      headHousing: new THREE.MeshStandardMaterial({ color: 0x0b0d12, roughness: 0.15, metalness: 0.6, envMap: env }),
      helmet: new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.35, metalness: 0.3 }),
      suit: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 }),
      visor: new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.05, metalness: 0.9, envMap: env }),
      flame: new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.85, depthWrite: false }),
      flameCore: new THREE.MeshBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.95, depthWrite: false }),
      shadow: new THREE.MeshBasicMaterial({ map: makeShadowTexture(), transparent: true, depthWrite: false }),
      pool: new THREE.MeshBasicMaterial({
        map: lightPoolTexture(), transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending,
      }),
    };
    Object.keys(m).forEach(function (k) {
      markShared(m[k]);
      if (m[k].map) markShared(m[k].map);
    });
    shared.rim = {};
    shared.mats = m;
    return m;
  }

  function rimMaterial(id) {
    mats();
    if (!shared.rim[id]) {
      const hex = RIM_HEX[id] !== undefined ? RIM_HEX[id] : RIM_HEX.gunmetal;
      shared.rim[id] = markShared(new THREE.MeshStandardMaterial({
        color: hex, metalness: 0.9, roughness: id === "black" ? 0.45 : 0.25, envMap: envTexture(),
      }));
    }
    return shared.rim[id];
  }

  // ------------------------------------------------------------------
  // Loft geometry
  // ------------------------------------------------------------------
  // stations: [{z, w (half width), top, bot}] ordered front (+z) to back.
  function sampler(stations) {
    function at(key, z) {
      const n = stations.length;
      if (z >= stations[0].z) return stations[0][key];
      if (z <= stations[n - 1].z) return stations[n - 1][key];
      let i = 0;
      while (i < n - 2 && z < stations[i + 1].z) i++;
      const a = stations[i], b = stations[i + 1];
      const t = (a.z - z) / (a.z - b.z);
      // Catmull-Rom through neighbours for smooth, unbroken surfaces.
      const p0 = (stations[i - 1] || a)[key], p1 = a[key], p2 = b[key], p3 = (stations[i + 2] || b)[key];
      const t2 = t * t, t3 = t2 * t;
      return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
    }
    return at;
  }

  function sePow(v, e) {
    return Math.sign(v) * Math.pow(Math.abs(v), e);
  }

  /* Builds a closed loft. opts: rings, seg, n (superellipse exponent),
   * tumble (top narrowing), bottomFn(z, bot), groupFn(ringFrac, angleFrac)
   * -> material index per face (optional). UV: u along length (0 = nose),
   * v around (0 = bottom centre, 0.25 = right side, 0.5 = top, 0.75 = left). */
  function loft(stations, opts) {
    const at = sampler(stations);
    const rings = opts.rings, seg = opts.seg;
    const e = 2 / (opts.n || 3);
    const tumble = opts.tumble || 0;
    const z0 = stations[0].z, z1 = stations[stations.length - 1].z;
    const pos = [], uv = [];
    const ringMid = [];
    for (let r = 0; r <= rings; r++) {
      const f = r / rings;
      const z = z0 + (z1 - z0) * f;
      const w = Math.max(0.01, at("w", z));
      const top = at("top", z);
      let bot = at("bot", z);
      if (opts.bottomFn) bot = opts.bottomFn(z, bot);
      bot = Math.min(bot, top - 0.02);
      const yc = (top + bot) / 2, h = (top - bot) / 2;
      ringMid.push([yc, z]);
      for (let k = 0; k <= seg; k++) {
        const t = -Math.PI / 2 + (k / seg) * Math.PI * 2;
        const ex = sePow(Math.cos(t), e), ey = sePow(Math.sin(t), e);
        const taper = 1 - tumble * Math.max(0, ey);
        pos.push(w * ex * taper, yc + h * ey, z);
        uv.push(f, k / seg);
      }
    }
    const row = seg + 1;
    const groups = [[], []];
    for (let r = 0; r < rings; r++) {
      for (let k = 0; k < seg; k++) {
        const a = r * row + k, b = a + 1, c = a + row, d = c + 1;
        const gi = opts.groupFn ? opts.groupFn((r + 0.5) / rings, (k + 0.5) / seg) : 0;
        groups[gi].push(a, c, b, b, c, d);
      }
    }
    // End caps (nose and tail), fanned from a slightly bulged centre.
    const fIdx = pos.length / 3;
    pos.push(0, ringMid[0][0], z0 + (opts.capBulge || 0.03));
    uv.push(0, 0.5);
    const bIdx = pos.length / 3;
    pos.push(0, ringMid[rings][0], z1 - (opts.capBulge || 0.03));
    uv.push(1, 0.5);
    const capGroup = opts.capGroup || 0;
    for (let k = 0; k < seg; k++) {
      groups[capGroup].push(fIdx, k, k + 1);
      groups[capGroup].push(bIdx, rings * row + k + 1, rings * row + k);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    const idx = groups[0].concat(groups[1]);
    geo.setIndex(idx);
    if (opts.groupFn) {
      geo.addGroup(0, groups[0].length, 0);
      geo.addGroup(groups[0].length, groups[1].length, 1);
    }
    geo.computeVertexNormals();
    return { geo: geo, at: at };
  }

  // ------------------------------------------------------------------
  // Vehicle definitions (closed cars). z: +front, metres; w = half width.
  // ------------------------------------------------------------------
  const TYPES = {
    gt: {
      wheelR: 0.36, wheelW: 0.30, axles: [1.34, -1.36], track: 0.84, n: 4.4, tumble: 0.1, exhausts: 2,
      body: [
        { z: 2.31, w: 0.86, top: 0.46, bot: 0.27 },
        { z: 2.25, w: 0.94, top: 0.55, bot: 0.22 },
        { z: 1.85, w: 0.97, top: 0.66, bot: 0.21 },
        { z: 1.20, w: 0.98, top: 0.76, bot: 0.21 },
        { z: 0.60, w: 0.99, top: 0.85, bot: 0.21 },
        { z: -0.30, w: 1.00, top: 0.88, bot: 0.21 },
        { z: -1.20, w: 1.01, top: 0.91, bot: 0.21 },
        { z: -1.90, w: 0.98, top: 0.92, bot: 0.24 },
        { z: -2.18, w: 0.90, top: 0.86, bot: 0.30 },
        { z: -2.30, w: 0.74, top: 0.74, bot: 0.40 },
      ],
      cabin: [
        { z: 0.74, w: 0.80, top: 0.85 },
        { z: 0.42, w: 0.77, top: 1.08 },
        { z: 0.05, w: 0.73, top: 1.24 },
        { z: -0.40, w: 0.71, top: 1.27 },
        { z: -0.90, w: 0.70, top: 1.22 },
        { z: -1.35, w: 0.72, top: 1.06 },
        { z: -1.78, w: 0.76, top: 0.92 },
      ],
      roof: [0.32, 0.72],
    },
    muscle: {
      wheelR: 0.38, wheelW: 0.32, axles: [1.42, -1.38], track: 0.86, n: 6.0, tumble: 0.07, exhausts: 4,
      body: [
        { z: 2.41, w: 0.92, top: 0.68, bot: 0.27 },
        { z: 2.35, w: 0.98, top: 0.80, bot: 0.22 },
        { z: 1.70, w: 0.99, top: 0.92, bot: 0.22 },
        { z: 0.80, w: 1.00, top: 0.96, bot: 0.22 },
        { z: 0.00, w: 1.00, top: 0.97, bot: 0.22 },
        { z: -1.20, w: 1.01, top: 0.98, bot: 0.22 },
        { z: -2.10, w: 0.99, top: 0.99, bot: 0.25 },
        { z: -2.36, w: 0.92, top: 0.94, bot: 0.32 },
        { z: -2.44, w: 0.80, top: 0.84, bot: 0.42 },
      ],
      cabin: [
        { z: 0.30, w: 0.82, top: 0.96 },
        { z: 0.00, w: 0.79, top: 1.20 },
        { z: -0.35, w: 0.76, top: 1.36 },
        { z: -0.95, w: 0.75, top: 1.36 },
        { z: -1.45, w: 0.77, top: 1.18 },
        { z: -1.95, w: 0.80, top: 0.99 },
      ],
      roof: [0.30, 0.68],
      scoop: true,
    },
    hyper: {
      wheelR: 0.37, wheelW: 0.33, axles: [1.40, -1.32], track: 0.88, n: 3.6, tumble: 0.14, exhausts: 2,
      body: [
        { z: 2.33, w: 0.88, top: 0.40, bot: 0.22 },
        { z: 2.25, w: 0.97, top: 0.50, bot: 0.18 },
        { z: 1.70, w: 1.00, top: 0.64, bot: 0.18 },
        { z: 1.00, w: 1.00, top: 0.72, bot: 0.18 },
        { z: 0.20, w: 0.98, top: 0.76, bot: 0.18 },
        { z: -0.60, w: 1.04, top: 0.80, bot: 0.18 },
        { z: -1.50, w: 1.06, top: 0.86, bot: 0.18 },
        { z: -2.05, w: 1.02, top: 0.86, bot: 0.22 },
        { z: -2.28, w: 0.92, top: 0.78, bot: 0.30 },
        { z: -2.36, w: 0.76, top: 0.66, bot: 0.38 },
      ],
      cabin: [
        { z: 1.12, w: 0.74, top: 0.72 },
        { z: 0.70, w: 0.72, top: 0.96 },
        { z: 0.25, w: 0.68, top: 1.10 },
        { z: -0.25, w: 0.66, top: 1.12 },
        { z: -0.80, w: 0.66, top: 1.02 },
        { z: -1.45, w: 0.70, top: 0.86 },
      ],
      roof: [0.38, 0.62],
    },
  };

  // ------------------------------------------------------------------
  // Livery texture (drawn in the body's UV space)
  // ------------------------------------------------------------------
  function contrastFor(hex) {
    const c = new THREE.Color(hex);
    const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    return lum > 0.55 ? "#0b0d12" : "#f8fafc";
  }

  function liveryTexture(colorHex, livery, number, lengthM, girthM) {
    const W = 512, H = 256;
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const g = c.getContext("2d");
    g.fillStyle = colorHex;
    g.fillRect(0, 0, W, H);
    const ink = contrastFor(colorHex);
    const vy = function (v) {
      return (1 - v) * H; // canvas row for UV v
    };
    if (livery === "stripes") {
      g.fillStyle = ink;
      [0.5 - 0.045, 0.5 + 0.018].forEach(function (v) {
        g.fillRect(0, vy(v + 0.027), W, 0.027 * H);
      });
    } else if (livery === "side") {
      g.fillStyle = ink;
      [0.25, 0.75].forEach(function (v) {
        g.fillRect(0.12 * W, vy(v + 0.03), 0.8 * W, 0.024 * H);
        g.fillRect(0.12 * W, vy(v - 0.005), 0.8 * W, 0.006 * H);
      });
    } else if (livery === "number") {
      const pxPerM_u = W / lengthM, pxPerM_v = H / girthM;
      const rx = 0.36 * pxPerM_u, ry = 0.36 * pxPerM_v;
      [0.25, 0.75].forEach(function (v) {
        const cx = 0.5 * W, cy = vy(v + 0.02);
        g.fillStyle = "#f8fafc";
        g.beginPath();
        g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        g.fill();
        g.lineWidth = Math.max(3, ry * 0.14);
        g.strokeStyle = ink === "#0b0d12" ? "#0b0d12" : "rgba(11,13,18,0.85)";
        g.stroke();
        g.save();
        g.translate(cx, cy);
        g.scale(1, ry / rx);
        g.fillStyle = "#0b0d12";
        g.font = "bold " + Math.round(rx * 1.05) + "px Inter, Arial, sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        // On the left flank the UV runs the other way round: turn it 180deg
        // so the number reads upright from both sides.
        if (v > 0.5) g.rotate(Math.PI);
        g.fillText(String(number), 0, rx * 0.06);
        g.restore();
      });
    } else if (livery === "carbon_hood") {
      const pat = g.createPattern(carbonTexture().image, "repeat");
      g.fillStyle = pat;
      g.fillRect(0, vy(0.64), 0.34 * W, 0.28 * H);
    } else if (livery === "two_tone") {
      g.fillStyle = "#0b0d12";
      g.fillRect(0, vy(0.66), W, 0.32 * H);
      g.fillStyle = ink === "#0b0d12" ? "#6b7280" : ink;
      [0.34, 0.66].forEach(function (v) {
        g.fillRect(0, vy(v + 0.004), W, 0.008 * H);
      });
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  /* Same paint without any livery artwork: small parts (mirrors, scoops,
   * wing flaps) would otherwise show random fragments of the livery. */
  function plainPaint(colorHex, style, lowDetail) {
    return paintMaterial(colorHex, Object.assign({}, style, { livery: "none" }), 0, lowDetail, null);
  }

  function paintMaterial(colorHex, style, number, lowDetail, dims) {
    const finish = style.finish;
    const livery = style.livery || "none";
    const useMap = livery !== "none" && !lowDetail;
    const params = {
      color: useMap ? 0xffffff : colorHex,
      envMap: envTexture(),
      envMapIntensity: 0.85,
    };
    if (useMap) params.map = liveryTexture(colorHex, livery, number, dims.length, dims.girth);
    if (finish === "matte") {
      params.roughness = 0.72;
      params.metalness = 0.05;
    } else if (finish === "metallic") {
      params.roughness = 0.3;
      params.metalness = 0.6;
    } else if (finish === "pearl") {
      params.roughness = 0.22;
      params.metalness = 0.35;
    } else {
      params.roughness = 0.24;
      params.metalness = 0.12;
    }
    if (lowDetail) return new THREE.MeshStandardMaterial(params);
    if (finish !== "matte") {
      params.clearcoat = 1;
      params.clearcoatRoughness = 0.06;
    }
    if (finish === "pearl") {
      params.iridescence = 0.65;
      params.iridescenceIOR = 1.5;
    }
    return new THREE.MeshPhysicalMaterial(params);
  }

  // ------------------------------------------------------------------
  // Wheels
  // ------------------------------------------------------------------
  /* Concatenate geometries that share attributes (position/normal/uv/index). */
  function mergeGeos(list) {
    let vCount = 0, iCount = 0;
    list.forEach(function (g) {
      vCount += g.attributes.position.count;
      iCount += g.index ? g.index.count : g.attributes.position.count;
    });
    const pos = new Float32Array(vCount * 3), nor = new Float32Array(vCount * 3), uv = new Float32Array(vCount * 2);
    const idx = new (vCount > 65535 ? Uint32Array : Uint16Array)(iCount);
    let vo = 0, io = 0;
    list.forEach(function (g) {
      const n = g.attributes.position.count;
      pos.set(g.attributes.position.array, vo * 3);
      nor.set(g.attributes.normal.array, vo * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array, vo * 2);
      if (g.index) {
        for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.getX(i) + vo;
      } else {
        for (let i = 0; i < n; i++) idx[io++] = i + vo;
      }
      vo += n;
      g.dispose();
    });
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    out.setIndex(new THREE.BufferAttribute(idx, 1));
    out.computeBoundingSphere();
    return out;
  }

  function wheelGeometries(r, w, rims, low) {
    mats();
    const key = [r, w, rims, low ? 1 : 0].join("|");
    shared.wheels = shared.wheels || {};
    if (shared.wheels[key]) return shared.wheels[key];
    const segs = low ? 14 : 28;
    // Tyre: lathe of a rounded-rectangle section (axis turned to X).
    const ri = r * 0.68, hw = w / 2, sh = 0.05;
    const prof = [
      new THREE.Vector2(ri, -hw),
      new THREE.Vector2(r - sh, -hw),
      new THREE.Vector2(r, -hw + sh),
      new THREE.Vector2(r, hw - sh),
      new THREE.Vector2(r - sh, hw),
      new THREE.Vector2(ri, hw),
    ];
    const tire = new THREE.LatheGeometry(prof, segs);
    tire.rotateZ(Math.PI / 2);
    const out = { tire: tire, parts: [] };
    const rimR = ri * 1.01;
    const barrel = new THREE.CylinderGeometry(rimR, rimR, w * 0.86, segs, 1, true);
    barrel.rotateZ(Math.PI / 2);
    out.barrel = barrel;
    // Rim face pieces, centred on the outer face (each side mirrors).
    const face = [];
    const hub = new THREE.CylinderGeometry(r * 0.13, r * 0.13, w * 0.92, low ? 8 : 14);
    hub.rotateZ(Math.PI / 2);
    face.push(hub);
    if (!low) {
      let count = 5, sw = 0.075, depth = w * 0.7;
      if (rims === "mesh") {
        count = 10;
        sw = 0.032;
      } else if (rims === "turbine") {
        count = 14;
        sw = 0.03;
      } else if (rims === "classic") {
        count = 6;
        sw = 0.1;
        depth = w * 0.3;
      }
      for (let i = 0; i < count; i++) {
        const sp = new THREE.BoxGeometry(depth, rimR * 0.86, sw);
        sp.translate(0, rimR * 0.5, 0);
        if (rims === "turbine") sp.rotateY(0.35);
        sp.rotateX((i / count) * Math.PI * 2);
        face.push(sp);
        if (rims === "mesh") {
          const sp2 = new THREE.BoxGeometry(depth, rimR * 0.86, sw);
          sp2.translate(0, rimR * 0.5, 0);
          sp2.rotateZ(0.0);
          sp2.rotateX((i / count) * Math.PI * 2 + Math.PI / count);
          sp2.rotateY(0.18);
          face.push(sp2);
        }
      }
      if (rims === "turbine") {
        const ring = new THREE.CylinderGeometry(rimR * 0.98, rimR * 0.98, w * 0.1, segs, 1, true);
        ring.rotateZ(Math.PI / 2);
        face.push(ring);
      }
      if (rims === "classic") {
        const lip = new THREE.TorusGeometry(rimR * 0.98, 0.022, 6, segs);
        lip.rotateY(Math.PI / 2);
        face.push(lip);
      }
    } else {
      const disc = new THREE.CylinderGeometry(rimR, rimR, w * 0.6, segs);
      disc.rotateZ(Math.PI / 2);
      face.push(disc);
    }
    out.face = [mergeGeos(face)]; // one draw call per rim instead of up to 25
    const brakeDisc = new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.04, low ? 10 : 22);
    brakeDisc.rotateZ(Math.PI / 2);
    out.disc = brakeDisc;
    out.caliper = new THREE.BoxGeometry(0.1, r * 0.34, r * 0.3);
    [tire, barrel, brakeDisc, out.caliper].concat(out.face).forEach(markShared);
    shared.wheels[key] = out;
    return out;
  }

  /* Light wheel for far-away racers: tyre + barrel + rim face merged into ONE
   * mesh (colours baked into vertices) = 1 draw call per wheel instead of 3. */
  function lowWheelGeometry(r, w, rims, rimColor) {
    mats();
    shared.wheels = shared.wheels || {};
    const key = ["lowmerged", r, w, rims, rimColor].join("|");
    if (shared.wheels[key]) return shared.wheels[key];
    const g = wheelGeometries(r, w, rims, true);
    const rimHex = RIM_HEX[rimColor] !== undefined ? RIM_HEX[rimColor] : RIM_HEX.gunmetal;
    const parts = [[g.tire, 0x1a1b1f], [g.barrel, 0x15171c]].concat(g.face.map(function (f) { return [f, rimHex]; }));
    const list = parts.map(function (p) {
      const geo = p[0].clone(); // the per-part geometries stay cached and shared
      const c = new THREE.Color(p[1]);
      const n = geo.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
      geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
      return geo;
    });
    const colors = list.map(function (geo) { return geo.attributes.color.array; });
    const merged = mergeGeos(list);
    const all = new Float32Array(merged.attributes.position.count * 3);
    let o = 0;
    colors.forEach(function (arr) { all.set(arr, o); o += arr.length; });
    merged.setAttribute("color", new THREE.BufferAttribute(all, 3));
    markShared(merged);
    shared.wheels[key] = merged;
    return merged;
  }

  function addWheel(root, x, y, z, r, w, style, low) {
    const m = mats();
    const spin = new THREE.Group(); // the part the scene rotates
    if (low) {
      if (!m.wheelLow) m.wheelLow = markShared(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.4 }));
      spin.add(new THREE.Mesh(lowWheelGeometry(r, w, style.rims, style.rim_color), m.wheelLow));
      spin.position.set(x, y, z);
      root.add(spin);
      return spin;
    }
    const g = wheelGeometries(r, w, style.rims, low);
    spin.add(new THREE.Mesh(g.tire, m.tire));
    spin.add(new THREE.Mesh(g.barrel, m.trim));
    const rimMat = rimMaterial(style.rim_color);
    g.face.forEach(function (geo) {
      spin.add(new THREE.Mesh(geo, rimMat));
    });
    if (!low) spin.add(new THREE.Mesh(g.disc, m.disc));
    spin.position.set(x, y, z);
    root.add(spin);
    if (!low) {
      const cal = new THREE.Mesh(g.caliper, m.caliper);
      cal.position.set(x - Math.sign(x) * w * 0.28, y + r * 0.22, z - r * 0.22);
      root.add(cal);
    }
    return spin;
  }

  // ------------------------------------------------------------------
  // Closed cars
  // ------------------------------------------------------------------
  function buildClosedCar(root, bodyRig, def, colorHex, style, number, low, includeDriver) {
    const m = mats();
    const rings = low ? 26 : 56, seg = low ? 16 : 30;
    const R = def.wheelR;
    const archR = R + 0.075;
    const bottomFn = function (z, bot) {
      let b = bot;
      for (let i = 0; i < def.axles.length; i++) {
        const d = Math.abs(z - def.axles[i]);
        if (d < archR) b = Math.max(b, R + Math.sqrt(archR * archR - d * d) * 0.97);
      }
      return b;
    };
    const length = def.body[0].z - def.body[def.body.length - 1].z;
    const girth = 2 * (1.0 + 0.62) * 1.08;
    const paint = paintMaterial(colorHex, style, number, low, { length: length, girth: girth });
    const plain = (style.livery || "none") === "none" || low ? paint : plainPaint(colorHex, style, low);

    // Lower body
    const body = loft(def.body, { rings: rings, seg: seg, n: def.n, tumble: def.tumble, bottomFn: bottomFn, capBulge: 0.01 });
    bodyRig.add(new THREE.Mesh(body.geo, paint));

    // Greenhouse: glass all round, painted roof panel in the middle band.
    const bodyTop = function (z) {
      return body.at("top", z);
    };
    const cabStations = def.cabin.map(function (s) {
      return { z: s.z, w: s.w, top: s.top, bot: bodyTop(s.z) - 0.04 };
    });
    // Roof: black for two-tone, stripes carry over, other liveries stay on the body.
    const roofMat = style.livery === "two_tone" ? new THREE.MeshPhysicalMaterial({
      color: 0x0b0d12, roughness: 0.25, metalness: 0.4, clearcoat: low ? 0 : 1, envMap: envTexture(),
    }) : style.livery === "stripes" ? paint : plain;
    const cab = loft(cabStations, {
      rings: low ? 14 : 30, seg: seg, n: 2.4, tumble: 0.2, capGroup: 1,
      groupFn: function (rf, af) {
        const roof = rf > def.roof[0] && rf < def.roof[1] && Math.abs(af - 0.5) < 0.13;
        return roof ? 0 : 1;
      },
    });
    bodyRig.add(new THREE.Mesh(cab.geo, [roofMat, low ? m.glassLow : m.glass]));

    const front = def.body[0].z, back = def.body[def.body.length - 1].z;
    const wFront = body.at("w", front - 0.16), topFront = body.at("top", front - 0.16);

    // Headlights: slim dark housings with an LED light line, flush with the nose.
    [-1, 1].forEach(function (side) {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.075, 0.16), m.headHousing);
      housing.position.set(side * wFront * 0.64, topFront - 0.07, front - 0.12);
      housing.rotation.y = -side * 0.34;
      bodyRig.add(housing);
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.022, 0.02), m.headlight);
      led.position.set(side * wFront * 0.64, topFront - 0.055, front - 0.045);
      led.rotation.y = -side * 0.34;
      bodyRig.add(led);
    });

    // Grille, intakes, splitter
    const grille = new THREE.Mesh(new THREE.BoxGeometry(wFront * 1.15, 0.13, 0.05), m.grille);
    grille.position.set(0, 0.34, front - 0.01);
    bodyRig.add(grille);
    [-1, 1].forEach(function (s) {
      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.06), m.grille);
      intake.position.set(s * wFront * 0.56, 0.33, front - 0.17);
      intake.rotation.y = -s * 0.2;
      bodyRig.add(intake);
    });
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(wFront * 1.85, 0.03, 0.2), m.carbon);
    splitter.position.set(0, 0.215, front - 0.16);
    bodyRig.add(splitter);

    // Side skirts
    const wbMid = (def.axles[0] + def.axles[1]) / 2;
    const skirtLen = def.axles[0] - def.axles[1] - archR * 2 - 0.05;
    [-1, 1].forEach(function (s) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, skirtLen), m.carbon);
      skirt.position.set(s * (body.at("w", wbMid) - 0.02), 0.22, wbMid);
      bodyRig.add(skirt);
    });

    // Mirrors, mounted on the door just behind the A-pillar
    const mirrorZ = def.cabin[0].z - 0.16;
    [-1, 1].forEach(function (side) {
      const wAt = body.at("w", mirrorZ);
      const yAt = bodyTop(mirrorZ);
      const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.025, 0.05), m.trim);
      stalk.position.set(side * (wAt - 0.1), yAt + 0.05, mirrorZ);
      bodyRig.add(stalk);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.085, 0.12), plain);
      cap.position.set(side * (wAt - 0.02), yAt + 0.08, mirrorZ - 0.01);
      bodyRig.add(cap);
    });

    // Muscle hood scoop
    if (def.scoop) {
      const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.09, 0.7), plain);
      scoop.position.set(0, body.at("top", 1.2) + 0.03, 1.2);
      bodyRig.add(scoop);
      const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.03), m.grille);
      mouth.position.set(0, body.at("top", 1.2) + 0.05, 1.56);
      bodyRig.add(mouth);
    }

    // Tail: full-width LED light bar + corners (these are the brake lights).
    const wBack = body.at("w", back + 0.12), topBack = body.at("top", back + 0.12);
    const tailMat = new THREE.MeshBasicMaterial({ color: 0x7f1d1d });
    const brakeLights = [];
    const bar = new THREE.Mesh(new THREE.BoxGeometry(wBack * 1.7, 0.035, 0.03), tailMat);
    bar.position.set(0, topBack - 0.1, back + 0.02);
    bodyRig.add(bar);
    brakeLights.push(bar);
    [-1, 1].forEach(function (s) {
      const corner = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.09, 0.04), tailMat);
      corner.position.set(s * wBack * 0.74, topBack - 0.11, back + 0.04);
      corner.rotation.y = s * 0.35;
      bodyRig.add(corner);
      brakeLights.push(corner);
    });

    // Diffuser with fins
    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(wBack * 1.5, 0.12, 0.3), m.carbon);
    diffuser.position.set(0, 0.27, back + 0.14);
    bodyRig.add(diffuser);
    if (!low) {
      for (let i = -2; i <= 2; i++) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.12, 0.28), m.carbon);
        fin.position.set(i * 0.22, 0.24, back + 0.12);
        bodyRig.add(fin);
      }
    }

    // Exhaust tips + boost flames
    const flames = [];
    const exX = def.exhausts === 4 ? [-0.62, -0.46, 0.46, 0.62] : [-0.5, 0.5];
    exX.forEach(function (x) {
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.16, low ? 8 : 14, 1, true), m.chrome);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(x, 0.3, back + 0.05);
      bodyRig.add(tip);
      flames.push(makeFlame(bodyRig, x, 0.3, back - 0.05));
    });

    // Spoiler
    const deckZ = def.cabin[def.cabin.length - 1].z;
    const tailZ = back + 0.18;
    if (style.spoiler === "lip") {
      const lip = new THREE.Mesh(new THREE.BoxGeometry(wBack * 1.7, 0.035, 0.14), m.carbon);
      lip.position.set(0, body.at("top", tailZ) + 0.03, tailZ);
      lip.rotation.x = -0.2;
      bodyRig.add(lip);
    } else if (style.spoiler === "wing") {
      const wz = (deckZ + back) / 2 - 0.05;
      const baseY = body.at("top", wz);
      [-0.55, 0.55].forEach(function (x) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.3, 0.14), m.carbon);
        strut.position.set(x, baseY + 0.15, wz);
        bodyRig.add(strut);
      });
      const blade = new THREE.Mesh(new THREE.BoxGeometry(wBack * 2.0, 0.04, 0.32), m.carbon);
      blade.position.set(0, baseY + 0.31, wz - 0.03);
      blade.rotation.x = 0.12;
      bodyRig.add(blade);
      [-1, 1].forEach(function (s) {
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.16, 0.38), m.carbon);
        plate.position.set(s * wBack, baseY + 0.3, wz - 0.03);
        bodyRig.add(plate);
      });
    }

    // A driver silhouette behind the tinted glass
    let driverHead = null;
    if (includeDriver && !low) {
      driverHead = new THREE.Group();
      const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), m.helmet);
      driverHead.add(helmet);
      const cz = (def.cabin[0].z + def.cabin[def.cabin.length - 1].z) / 2 + 0.05;
      driverHead.position.set(-0.3, cab.at("top", cz) - 0.24, cz);
      bodyRig.add(driverHead);
    }

    // Wheels
    const wheels = [];
    def.axles.forEach(function (az) {
      [-1, 1].forEach(function (s) {
        wheels.push(addWheel(root, s * def.track, R, az, R, def.wheelW, style, low));
      });
    });

    return {
      wheels: wheels,
      brakeLights: brakeLights,
      flames: flames,
      driverHead: driverHead,
      steerWheel: null,
      frontZ: front,
      halfWidth: wFront,
      length: length,
    };
  }

  function makeFlame(parent, x, y, z) {
    const m = mats();
    shared.flameGeo = shared.flameGeo || markShared(new THREE.ConeGeometry(0.09, 0.8, 10).rotateX(-Math.PI / 2));
    shared.flameCoreGeo = shared.flameCoreGeo || markShared(new THREE.ConeGeometry(0.05, 0.45, 8).rotateX(-Math.PI / 2));
    const fg = new THREE.Group();
    fg.add(new THREE.Mesh(shared.flameGeo, m.flame));
    const core = new THREE.Mesh(shared.flameCoreGeo, m.flameCore);
    core.position.z = 0.12;
    fg.add(core);
    fg.position.set(x, y, z - 0.35);
    fg.visible = false;
    parent.add(fg);
    return fg;
  }

  // ------------------------------------------------------------------
  // Formula car
  // ------------------------------------------------------------------
  function buildFormula(root, bodyRig, colorHex, style, number, low, includeDriver) {
    const m = mats();
    const seg = low ? 14 : 24;
    const paint = paintMaterial(colorHex, style, number, low, { length: 4.6, girth: 1.6 });
    const plain = (style.livery || "none") === "none" || low ? paint : plainPaint(colorHex, style, low);
    // Monocoque: needle nose -> cockpit -> airbox -> tapered engine cover.
    const tub = loft([
      { z: 2.45, w: 0.08, top: 0.36, bot: 0.30 },
      { z: 2.20, w: 0.14, top: 0.44, bot: 0.27 },
      { z: 1.40, w: 0.24, top: 0.56, bot: 0.24 },
      { z: 0.60, w: 0.34, top: 0.64, bot: 0.22 },
      { z: 0.00, w: 0.40, top: 0.68, bot: 0.21 },
      { z: -0.55, w: 0.40, top: 0.94, bot: 0.21 },
      { z: -1.20, w: 0.34, top: 0.86, bot: 0.22 },
      { z: -1.90, w: 0.18, top: 0.58, bot: 0.26 },
      { z: -2.15, w: 0.10, top: 0.46, bot: 0.30 },
    ], { rings: low ? 22 : 44, seg: seg, n: 2.6, tumble: 0.25 });
    bodyRig.add(new THREE.Mesh(tub.geo, paint));

    // Sidepods
    [-1, 1].forEach(function (s) {
      const pod = loft([
        { z: 0.55, w: 0.16, top: 0.56, bot: 0.24 },
        { z: 0.35, w: 0.24, top: 0.60, bot: 0.22 },
        { z: -0.40, w: 0.24, top: 0.58, bot: 0.22 },
        { z: -1.30, w: 0.12, top: 0.42, bot: 0.24 },
      ], { rings: low ? 10 : 20, seg: seg, n: 2.8, tumble: 0.2 });
      const mesh = new THREE.Mesh(pod.geo, plain);
      mesh.position.x = s * 0.52;
      bodyRig.add(mesh);
      const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.04), m.grille);
      mouth.position.set(s * 0.52, 0.42, 0.56);
      bodyRig.add(mouth);
    });

    // Floor
    const floor = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.04, 2.6), m.carbon);
    floor.position.set(0, 0.2, -0.3);
    bodyRig.add(floor);

    // Front wing (main plane + flap + endplates)
    const fw = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.03, 0.42), m.carbon);
    fw.position.set(0, 0.16, 2.3);
    bodyRig.add(fw);
    const flap = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.025, 0.2), plain);
    flap.position.set(0, 0.24, 2.18);
    flap.rotation.x = 0.35;
    bodyRig.add(flap);
    [-1, 1].forEach(function (s) {
      const ep = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.2, 0.5), m.carbon);
      ep.position.set(s * 1.1, 0.24, 2.28);
      bodyRig.add(ep);
    });

    // Rear wing
    const rw = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.035, 0.34), m.carbon);
    rw.position.set(0, 1.04, -2.12);
    rw.rotation.x = 0.16;
    bodyRig.add(rw);
    const rw2 = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.03, 0.2), plain);
    rw2.position.set(0, 1.16, -2.24);
    rw2.rotation.x = 0.4;
    bodyRig.add(rw2);
    [-1, 1].forEach(function (s) {
      const ep = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.5, 0.5), m.carbon);
      ep.position.set(s * 0.76, 0.98, -2.16);
      bodyRig.add(ep);
    });
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.4, 0.2), m.carbon);
    pylon.position.set(0, 0.8, -2.05);
    bodyRig.add(pylon);

    // Halo
    if (!low) {
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.03, 6, 20, Math.PI), m.carbon);
      halo.rotation.x = -Math.PI / 2 + 0.25;
      halo.position.set(0, 0.86, -0.15);
      bodyRig.add(halo);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.04), m.carbon);
      post.position.set(0, 0.78, 0.2);
      post.rotation.x = -0.4;
      bodyRig.add(post);
    }

    // Suspension arms
    const armGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.8, 5);
    [[1.42, 0.42], [-1.36, 0.44]].forEach(function (ax) {
      [-1, 1].forEach(function (s) {
        [0.06, -0.06].forEach(function (dy) {
          const arm = new THREE.Mesh(armGeo, m.carbon);
          arm.rotation.z = Math.PI / 2;
          arm.position.set(s * 0.56, ax[1] + dy, ax[0]);
          bodyRig.add(arm);
        });
      });
    });

    // Driver (visible in the open cockpit) + steering wheel
    let driverHead = null, steerWheel = null;
    if (includeDriver) {
      driverHead = new THREE.Group();
      const helmetMat = new THREE.MeshPhysicalMaterial({ color: colorHex, roughness: 0.2, clearcoat: low ? 0 : 1, envMap: envTexture() });
      driverHead.add(new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12), helmetMat));
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.06), m.visor);
      visor.position.set(0, 0.02, 0.13);
      driverHead.add(visor);
      driverHead.position.set(0, 0.84, -0.05);
      bodyRig.add(driverHead);
      steerWheel = new THREE.Group();
      steerWheel.add(new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.12, 0.03), m.trim));
      steerWheel.position.set(0, 0.72, 0.3);
      steerWheel.rotation.x = -0.4;
      bodyRig.add(steerWheel);
    }

    // Rain light (brake light) + flames
    const tailMat = new THREE.MeshBasicMaterial({ color: 0x7f1d1d });
    const rain = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.03), tailMat);
    rain.position.set(0, 0.5, -2.2);
    bodyRig.add(rain);
    const flames = [makeFlame(bodyRig, 0, 0.42, -2.2)];

    // Front "headlight": formula cars have none, so a small LED on the nose
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 0.02), m.headlight);
    nose.position.set(0, 0.4, 2.36);
    bodyRig.add(nose);

    const wheels = [];
    [[1.42, 0.42, 0.40], [-1.36, 0.44, 0.50]].forEach(function (ax) {
      [-1, 1].forEach(function (s) {
        wheels.push(addWheel(root, s * 0.86, ax[1], ax[0], ax[1], ax[2], style, low));
      });
    });

    return { wheels: wheels, brakeLights: [rain], flames: flames, driverHead: driverHead, steerWheel: steerWheel, frontZ: 2.45, halfWidth: 0.4, length: 4.6 };
  }

  // ------------------------------------------------------------------
  // Name tag
  // ------------------------------------------------------------------
  function makeNametagSprite(name) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "rgba(15, 23, 42, 0.84)";
    ctx.beginPath();
    ctx.roundRect(12, 10, 232, 44, 14);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.3)";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.font = "bold 26px Inter, sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(name.slice(0, 16), 128, 33);
    const tex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(3.2, 0.8, 1);
    sprite.position.set(0, 2.25, 0);
    return sprite;
  }

  // ------------------------------------------------------------------
  // Public builder
  // ------------------------------------------------------------------
  function createCar(options) {
    const m = mats();
    const opts = options || {};
    const model = (TYPES[opts.model] || opts.model === "formula") ? opts.model : "gt";
    const colorHex = opts.color || "#c8102e";
    const style = Object.assign({}, DEFAULT_STYLE, opts.style || {});
    const low = opts.lod === "low";
    const includeDriver = opts.includeDriver !== false;
    const number = opts.number || 7;

    const root = new THREE.Group();
    const bodyRig = new THREE.Group();
    root.add(bodyRig);

    shared.shadowGeo = shared.shadowGeo || markShared(new THREE.PlaneGeometry(2.6, 5.4));
    const shadow = new THREE.Mesh(shared.shadowGeo, m.shadow);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;
    root.add(shadow);

    const parts = model === "formula"
      ? buildFormula(root, bodyRig, colorHex, style, number, low, includeDriver)
      : buildClosedCar(root, bodyRig, TYPES[model], colorHex, style, number, low, includeDriver);

    // Night light pools on the road ahead (replace the old cone "beams").
    const headlightBeams = [];
    if (!low) {
      shared.poolGeo = shared.poolGeo || markShared(new THREE.PlaneGeometry(4.6, 11));
      const pool = new THREE.Mesh(shared.poolGeo, m.pool);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(0, 0.04, parts.frontZ + 5.6);
      pool.visible = !!opts.headlightsOn;
      root.add(pool);
      headlightBeams.push(pool);
    }

    let spotLight = null;
    if (opts.isLocal && opts.withSpotLight) {
      spotLight = new THREE.SpotLight(0xfff4d6, opts.headlightsOn ? 2.8 : 0, 80, Math.PI / 5, 0.55, 1.2);
      spotLight.position.set(0, 0.9, parts.frontZ - 0.2);
      const target = new THREE.Object3D();
      target.userData.keep = true; // empty on purpose: the batcher must not prune it
      target.position.set(0, 0, parts.frontZ + 26);
      bodyRig.add(target);
      spotLight.target = target;
      bodyRig.add(spotLight);
    }

    if (!opts.isLocal && opts.name) root.add(makeNametagSprite(opts.name));

    // Merge the body's static parts by material (lights, trim, carbon, paint
    // details...) into a handful of draw calls. Animated parts stay separate:
    // wheels live on root, flames are hidden, the driver is marked noBatch.
    if (parts.driverHead) parts.driverHead.userData.noBatch = true;
    if (parts.steerWheel) parts.steerWheel.userData.noBatch = true;
    if (window.StaticBatch) window.StaticBatch.batch(bodyRig, {});

    root.userData = {
      bodyRig: bodyRig,
      wheels: parts.wheels,
      brakeLights: parts.brakeLights,
      flames: parts.flames,
      headlightBeams: headlightBeams,
      spotLight: spotLight,
      driverHead: parts.driverHead,
      steerWheel: parts.steerWheel,
    };
    return root;
  }

  /* Free every GPU resource under an Object3D (geometries, materials, textures).
   * Removing a mesh from the scene does NOT free them; without this each race
   * and each showroom repaint leaks GPU memory until the tab is closed. */
  function disposeTree(root) {
    if (!root) return;
    const seen = new Set();
    function isShared(res) {
      return res && res.userData && res.userData.shared;
    }
    function freeMaterial(mat) {
      if (!mat || seen.has(mat) || isShared(mat)) return;
      seen.add(mat);
      Object.keys(mat).forEach(function (key) {
        const val = mat[key];
        if (val && val.isTexture && !seen.has(val) && !isShared(val)) {
          seen.add(val);
          val.dispose();
        }
      });
      mat.dispose();
    }
    root.traverse(function (obj) {
      if (obj.geometry && !seen.has(obj.geometry) && !isShared(obj.geometry)) {
        seen.add(obj.geometry);
        obj.geometry.dispose();
      }
      if (Array.isArray(obj.material)) obj.material.forEach(freeMaterial);
      else freeMaterial(obj.material);
      if (obj.isLight && obj.shadow && obj.shadow.map) obj.shadow.map.dispose();
    });
    if (root.parent) root.parent.remove(root);
  }

  return { createCar: createCar, makeShadowTexture: makeShadowTexture, disposeTree: disposeTree, DEFAULT_STYLE: DEFAULT_STYLE };
})();
