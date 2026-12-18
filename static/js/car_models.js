/* Speed GT car builder (lobby showroom + race scene).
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
    // 2x2 twill-ish weave: each cell is a lit fibre bundle with dark gaps.
    const S = 128, cell = 16;
    const c = document.createElement("canvas");
    c.width = S;
    c.height = S;
    const g = c.getContext("2d");
    g.fillStyle = "#07080b";
    g.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += cell) {
      for (let x = 0; x < S; x += cell) {
        const horiz = ((x + y) / cell) % 2 === 0;
        const gr = horiz ? g.createLinearGradient(x, y, x, y + cell) : g.createLinearGradient(x, y, x + cell, y);
        gr.addColorStop(0, "#14171c");
        gr.addColorStop(0.5, horiz ? "#4a515d" : "#363c47");
        gr.addColorStop(1, "#14171c");
        g.fillStyle = gr;
        g.fillRect(x + 1, y + 1, cell - 2, cell - 2);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    shared.carbon = markShared(tex);
    return shared.carbon;
  }

  function canvasTex(w, h, draw, repeat) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    draw(c.getContext("2d"), w, h);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return markShared(tex);
  }

  /* Mesh grille: dark panel with a diamond lattice. */
  function grilleTexture() {
    if (shared.grilleTex) return shared.grilleTex;
    shared.grilleTex = canvasTex(64, 64, function (g, W, H) {
      g.fillStyle = "#050608";
      g.fillRect(0, 0, W, H);
      g.strokeStyle = "#4b525e";
      g.lineWidth = 3;
      g.beginPath();
      for (let i = -H; i <= W + H; i += 16) {
        g.moveTo(i, 0); g.lineTo(i + H, H);
        g.moveTo(i, 0); g.lineTo(i - H, H);
      }
      g.stroke();
    }, true);
    return shared.grilleTex;
  }

  /* Tyre: tread grooves in the middle, brand + size lettering on both
   * sidewalls (u runs round the wheel so the text curves with the tyre). */
  function tireTexture(kind) {
    shared.tireTex = shared.tireTex || {};
    if (shared.tireTex[kind]) return shared.tireTex[kind];
    shared.tireTex[kind] = canvasTex(1024, 256, function (g, W, H) {
      g.fillStyle = "#1a1b1f";
      g.fillRect(0, 0, W, H);
      const vy = function (v) { return (1 - v) * H; };
      // tread: v 0.4 .. 0.6 (+ shoulders)
      g.fillStyle = "#121317";
      g.fillRect(0, vy(0.62), W, 0.24 * H);
      g.fillStyle = "#050507";
      if (kind === "slick") {
        g.fillRect(0, vy(0.505), W, 0.01 * H);
      } else {
        [0.43, 0.5, 0.57].forEach(function (v) { g.fillRect(0, vy(v + 0.012), W, 0.024 * H); });
        g.fillStyle = "#1d1e23";
        for (let x = 0; x < W; x += 24) g.fillRect(x, vy(0.6), 2, 0.2 * H * 0.5);
      }
      // sidewalls: v 0..0.2 (-x) and 0.8..1 (+x)
      [[0.0, 1], [0.8, -1]].forEach(function (sw) {
        const v0 = sw[0];
        // light ring close to the rim and a thin shoulder line
        g.fillStyle = kind === "slick" ? "#e5e7eb" : "#2a2c33";
        g.fillRect(0, vy(v0 + (sw[1] > 0 ? 0.035 : 0.2) ), W, 0.012 * H);
        if (kind === "slick") {
          g.fillStyle = "#e11d2e"; // soft-compound band
          g.fillRect(0, vy(v0 + 0.15), W, 0.075 * H);
        }
        g.save();
        const ty = vy(v0 + 0.1);
        g.translate(0, ty);
        g.fillStyle = kind === "slick" ? "#f3f4f6" : "#aeb3bd";
        g.font = "bold " + Math.round(0.07 * H) + "px Arial, sans-serif";
        g.textBaseline = "middle";
        const label = kind === "slick" ? "SPEED GT   SLICK   SOFT" : "SPEED GT  SPORT   245/35 ZR19   TUBELESS";
        for (let x = 20; x < W; x += 520) g.fillText(label, x, 0);
        g.restore();
      });
    }, true);
    return shared.tireTex[kind];
  }

  /* Cross-drilled brake disc, drawn for the cylinder cap UVs. */
  function discTexture() {
    if (shared.discTex) return shared.discTex;
    shared.discTex = canvasTex(128, 128, function (g, W) {
      const c = W / 2;
      g.fillStyle = "#9aa1ab";
      g.fillRect(0, 0, W, W);
      g.fillStyle = "#6a707a";
      g.beginPath(); g.arc(c, c, c * 0.34, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#20242b";
      g.beginPath(); g.arc(c, c, c * 0.14, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#14161b";
      [[0.82, 28, 3.4], [0.62, 20, 3.0]].forEach(function (ring) {
        for (let i = 0; i < ring[1]; i++) {
          const a = (i / ring[1]) * Math.PI * 2 + (ring[0] < 0.7 ? 0.1 : 0);
          g.beginPath();
          g.arc(c + Math.cos(a) * c * ring[0], c + Math.sin(a) * c * ring[0], ring[2], 0, Math.PI * 2);
          g.fill();
        }
      });
      g.strokeStyle = "#3b4048";
      g.lineWidth = 2;
      g.beginPath(); g.arc(c, c, c * 0.97, 0, Math.PI * 2); g.stroke();
    });
    return shared.discTex;
  }

  /* Number plate with generic lettering. */
  function plateTexture(text, rear) {
    shared.plates = shared.plates || {};
    const key = text + (rear ? "|r" : "|f");
    if (shared.plates[key]) return shared.plates[key];
    shared.plates[key] = canvasTex(512, 112, function (g, W, H) {
      g.fillStyle = "#0a0c10";
      g.beginPath(); g.roundRect(0, 0, W, H, 14); g.fill();
      g.fillStyle = rear ? "#f4c430" : "#f3f4ee";
      g.beginPath(); g.roundRect(7, 7, W - 14, H - 14, 10); g.fill();
      g.fillStyle = "#1e40af";
      g.fillRect(7, 7, 52, H - 14);
      g.fillStyle = "#ffffff";
      g.beginPath(); g.arc(33, H / 2, 13, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#1e40af";
      g.beginPath(); g.arc(33, H / 2, 7, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#0b0d12";
      g.font = "bold 76px Arial, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, 288, H / 2 + 4, 410);
    });
    return shared.plates[key];
  }

  /* White race-number roundel. */
  function roundelTexture(number) {
    shared.roundels = shared.roundels || {};
    const key = String(number);
    if (shared.roundels[key]) return shared.roundels[key];
    shared.roundels[key] = canvasTex(128, 128, function (g, W) {
      g.fillStyle = "#f8fafc";
      g.beginPath(); g.arc(W / 2, W / 2, W / 2 - 3, 0, Math.PI * 2); g.fill();
      g.lineWidth = 6;
      g.strokeStyle = "#0b0d12";
      g.stroke();
      g.fillStyle = "#0b0d12";
      g.font = "bold " + (key.length > 1 ? 70 : 88) + "px Arial, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(key, W / 2, W / 2 + 5, W - 26);
    });
    return shared.roundels[key];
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
      glassHi: new THREE.MeshPhysicalMaterial({
        color: 0x0b111c, metalness: 0.2, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.03,
        envMap: env, envMapIntensity: 1.2, transparent: true, opacity: 0.62, side: THREE.DoubleSide,
      }),
      carbon: new THREE.MeshStandardMaterial({ map: carbonTexture(), color: 0xffffff, roughness: 0.42, metalness: 0.35, envMap: env, envMapIntensity: 0.6 }),
      grilleMesh: new THREE.MeshStandardMaterial({ map: grilleTexture(), color: 0xffffff, roughness: 0.6, metalness: 0.4, envMap: env, envMapIntensity: 0.5 }),
      grilleDS: new THREE.MeshStandardMaterial({ color: 0x050609, roughness: 1, side: THREE.DoubleSide }),
      amber: new THREE.MeshBasicMaterial({ color: 0xf59e0b }),
      steel: new THREE.MeshStandardMaterial({ color: 0x9aa3af, roughness: 0.35, metalness: 0.9, envMap: env }),
      leather: new THREE.MeshStandardMaterial({ color: 0x20232a, roughness: 0.7, metalness: 0.05 }),
      belt: new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.6 }),
      trim: new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.55, metalness: 0.2 }),
      grille: new THREE.MeshStandardMaterial({ color: 0x07080b, roughness: 0.8 }),
      chrome: new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.12, metalness: 1, envMap: env }),
      tire: new THREE.MeshStandardMaterial({ map: tireTexture("road"), color: 0xffffff, roughness: 0.92 }),
      tireSlick: new THREE.MeshStandardMaterial({ map: tireTexture("slick"), color: 0xffffff, roughness: 0.9 }),
      disc: new THREE.MeshStandardMaterial({ map: discTexture(), color: 0xffffff, roughness: 0.45, metalness: 0.85, envMap: env }),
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
    // Surfaces whose texture repeats in metres (box UVs are rescaled to world size).
    m.carbon.userData.uvTile = 0.17;
    m.grilleMesh.userData.uvTile = 0.045;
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
  // Detail collector: hundreds of tiny parts -> one merged mesh per material
  // ------------------------------------------------------------------
  const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _sc = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0), _dir = new THREE.Vector3();
  function Det() {
    this.lists = new Map();
  }
  Det.prototype.addM = function (mat, geo, matrix) {
    const g = geo.clone();
    g.applyMatrix4(matrix);
    if (!g.index) {
      const n = g.attributes.position.count, ix = new Array(n);
      for (let i = 0; i < n; i++) ix[i] = i;
      g.setIndex(ix);
    }
    if (matrix.determinant() < 0) { // mirrored: keep faces pointing outward
      const ix = g.index;
      for (let i = 0; i < ix.count; i += 3) {
        const b = ix.getX(i + 1), c = ix.getX(i + 2);
        ix.setX(i + 1, c);
        ix.setX(i + 2, b);
      }
    }
    let list = this.lists.get(mat);
    if (!list) this.lists.set(mat, list = []);
    list.push(g);
  };
  Det.prototype.mat = function (x, y, z, rx, ry, rz, sx, sy, sz, parent) {
    _e.set(rx || 0, ry || 0, rz || 0, "XYZ");
    _q.setFromEuler(_e);
    _p.set(x || 0, y || 0, z || 0);
    _sc.set(sx === undefined ? 1 : sx, sy === undefined ? 1 : sy, sz === undefined ? 1 : sz);
    const mm = new THREE.Matrix4().compose(_p, _q, _sc);
    if (parent) mm.premultiply(parent);
    return mm;
  };
  Det.prototype.add = function (mat, geo, x, y, z, rx, ry, rz, sx, sy, sz, parent) {
    this.addM(mat, geo, this.mat(x, y, z, rx, ry, rz, sx, sy, sz, parent));
  };
  function scaleBoxUV(g, w, h, d, tile) {
    const uv = g.attributes.uv;
    const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++) {
      for (let i = 0; i < 4; i++) {
        const k = f * 4 + i;
        uv.setXY(k, uv.getX(k) * dims[f][0] / tile, uv.getY(k) * dims[f][1] / tile);
      }
    }
  }
  Det.prototype.box = function (mat, w, h, d, x, y, z, rx, ry, rz, parent) {
    const g = new THREE.BoxGeometry(w, h, d);
    const tile = mat.userData && mat.userData.uvTile;
    if (tile) scaleBoxUV(g, w, h, d, tile);
    this.addM(mat, g, this.mat(x, y, z, rx, ry, rz, 1, 1, 1, parent));
  };
  /* Cylinder along the line a -> b (arrays [x,y,z]). */
  Det.prototype.rod = function (mat, a, b, r, seg, r2) {
    _dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = _dir.length();
    _dir.normalize();
    _q.setFromUnitVectors(_up, _dir);
    _p.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    _sc.set(1, 1, 1);
    const mm = new THREE.Matrix4().compose(_p, _q, _sc);
    this.addM(mat, new THREE.CylinderGeometry(r2 === undefined ? r : r2, r, len, seg || 6, 1), mm);
  };
  /* Flat strip along a polyline: pts [[x,y,z]...], half width hw, width
   * direction wd, facing nrm (all arrays). Two triangles per segment. */
  Det.prototype.ribbon = function (mat, pts, hw, wd, nrm) {
    const pos = [], nor = [], uv = [], idx = [];
    const wl = Math.hypot(wd[0], wd[1], wd[2]) || 1;
    const nl = Math.hypot(nrm[0], nrm[1], nrm[2]) || 1;
    pts.forEach(function (p, i) {
      pos.push(p[0] - wd[0] / wl * hw, p[1] - wd[1] / wl * hw, p[2] - wd[2] / wl * hw);
      pos.push(p[0] + wd[0] / wl * hw, p[1] + wd[1] / wl * hw, p[2] + wd[2] / wl * hw);
      nor.push(nrm[0] / nl, nrm[1] / nl, nrm[2] / nl, nrm[0] / nl, nrm[1] / nl, nrm[2] / nl);
      uv.push(i / (pts.length - 1), 0, i / (pts.length - 1), 1);
    });
    // winding so the strip faces nrm
    const a = [pos[0], pos[1], pos[2]], b = [pos[6], pos[7], pos[8]], c = [pos[3], pos[4], pos[5]];
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const ccw = cr[0] * nrm[0] + cr[1] * nrm[1] + cr[2] * nrm[2] > 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const q = i * 2;
      if (ccw) idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
      else idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.addM(mat, g, new THREE.Matrix4());
  };
  Det.prototype.flush = function (parent) {
    this.lists.forEach(function (list, mat) {
      parent.add(new THREE.Mesh(mergeGeos(list), mat));
    });
    this.lists.clear();
  };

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
    // Surface queries (right-hand side, t in [-PI/2, PI/2]); the left side
    // mirrors. Used to place panel lines and parts exactly on the skin.
    function ringAt(z) {
      const top = at("top", z);
      let bot = at("bot", z);
      if (opts.bottomFn) bot = opts.bottomFn(z, bot);
      bot = Math.min(bot, top - 0.02);
      return { w: Math.max(0.01, at("w", z)), top: top, bot: bot, yc: (top + bot) / 2, h: (top - bot) / 2 };
    }
    function ptAt(z, t) {
      const r = ringAt(z);
      const ey = sePow(Math.sin(t), e);
      return [r.w * sePow(Math.cos(t), e) * (1 - tumble * Math.max(0, ey)), r.yc + r.h * ey];
    }
    function tForY(z, y) {
      const r = ringAt(z);
      const ey = Math.max(-1, Math.min(1, (y - r.yc) / r.h));
      return Math.asin(sePow(ey, 1 / e));
    }
    function tForX(z, x) { // upper side, t in [0, PI/2]
      let lo = 0, hi = Math.PI / 2;
      for (let i = 0; i < 22; i++) {
        const mid = (lo + hi) / 2;
        if (ptAt(z, mid)[0] > x) lo = mid; else hi = mid;
      }
      return (lo + hi) / 2;
    }
    return { geo: geo, at: at, ringAt: ringAt, ptAt: ptAt, tForY: tForY, tForX: tForX, z0: z0, z1: z1 };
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

  function liveryTexture(colorHex, livery, number, lengthM, girthM, decor) {
    const W = decor ? 1024 : 512, H = decor ? 512 : 256;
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
    if (decor) decor(g, W, H);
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

  function paintMaterial(colorHex, style, number, lowDetail, dims, decor) {
    const finish = style.finish;
    const livery = style.livery || "none";
    const useMap = (livery !== "none" || !!decor) && !lowDetail;
    const params = {
      color: useMap ? 0xffffff : colorHex,
      envMap: envTexture(),
      envMapIntensity: 0.85,
    };
    if (useMap) params.map = liveryTexture(colorHex, livery, number, dims ? dims.length : 4, dims ? dims.girth : 3.5, decor);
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
      // Centre plate (the lug nuts sit on it) and a polished outer lip.
      const plate = new THREE.CylinderGeometry(r * 0.2, r * 0.2, w * 0.9, 18);
      plate.rotateZ(Math.PI / 2);
      face.push(plate);
      [-1, 1].forEach(function (sd) {
        const lip = new THREE.RingGeometry(rimR * 0.9, rimR * 1.03, segs, 1);
        lip.rotateY(sd * Math.PI / 2);
        lip.translate(sd * w * 0.435, 0, 0);
        face.push(lip);
      });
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
    if (!low) {
      // Chrome lug nuts and centre caps, both faces, in one geometry.
      const studs = [];
      [-1, 1].forEach(function (sd) {
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2 + 0.3;
          const lug = new THREE.CylinderGeometry(r * 0.03, r * 0.03, 0.02, 6);
          lug.rotateZ(Math.PI / 2);
          lug.translate(sd * w * 0.46, Math.cos(a) * r * 0.135, Math.sin(a) * r * 0.135);
          studs.push(lug);
        }
        const cap = new THREE.CylinderGeometry(r * 0.065, r * 0.065, 0.016, 14);
        cap.rotateZ(Math.PI / 2);
        cap.translate(sd * w * 0.47, 0, 0);
        studs.push(cap);
      });
      out.studs = markShared(mergeGeos(studs));
    }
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

  function addWheel(root, x, y, z, r, w, style, low, slick) {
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
    spin.add(new THREE.Mesh(g.tire, slick ? m.tireSlick : m.tire));
    spin.add(new THREE.Mesh(g.barrel, m.trim));
    const rimMat = rimMaterial(style.rim_color);
    g.face.forEach(function (geo) {
      spin.add(new THREE.Mesh(geo, rimMat));
    });
    if (!low) {
      spin.add(new THREE.Mesh(g.disc, m.disc));
      if (g.studs) spin.add(new THREE.Mesh(g.studs, m.chrome));
    }
    spin.position.set(x, y, z);
    root.add(spin);
    if (!low) {
      const cal = new THREE.Mesh(g.caliper, m.caliper);
      cal.position.set(x - Math.sign(x) * w * 0.28, y + r * 0.22, z - r * 0.22);
      root.add(cal);
    }
    return spin;
  }

  // Per-type detail layout (positions of cut lines, vents, plates ...).
  TYPES.gt.id = "gt";
  TYPES.gt.d = {
    plate: "SPEED GT", doorF: 0.60, doorR: -0.60, hood: [2.0, 0.84], deck: -1.98, bumF: 1.95, bumR: -2.0,
    fuel: [-1.62, 0.74, 1], vent: { z: [0.68, 0.88], y: [0.46, 0.62], n: 4 },
    hoodVents: [[0.32, 0.52, 1.5, 1.8]], louvres: 0, fin: "shark",
  };
  TYPES.muscle.id = "muscle";
  TYPES.muscle.d = {
    plate: "V8 MUSCLE", doorF: 0.74, doorR: -0.80, hood: [2.2, 0.38], deck: -2.05, bumF: 2.15, bumR: -2.15,
    fuel: [-1.78, 0.80, -1], vent: { z: [0.8, 0.94], y: [0.52, 0.74], n: 3, slash: true },
    hoodVents: [], louvres: 0, fin: "whip", chromeBumper: true, round: true,
  };
  TYPES.hyper.id = "hyper";
  TYPES.hyper.d = {
    plate: "HYPER 01", doorF: 0.74, doorR: -0.30, hood: [1.95, 1.18], deck: -1.50, bumF: 1.9, bumR: -2.0,
    fuel: [-0.1, 0.62, -1], vent: { z: [-0.42, -0.86], y: [0.40, 0.70], n: 3, intake: true },
    hoodVents: [[0.2, 0.5, 1.45, 1.9]], louvres: 7, fin: "dorsal",
  };

  /* Panel gaps, vents, fuel flap ... drawn straight into the body paint
   * texture (UV space), so they follow the curves exactly for free. */
  function paintBodyDecor(g, W, H, def, body) {
    const d = def.d;
    const z0 = body.z0, z1 = body.z1;
    const U = function (z) { return (z0 - z) / (z0 - z1) * W; };
    const Y = function (v) { return (1 - v) * H; };
    const vOf = function (t, sd) {
      const v = (t + Math.PI / 2) / (Math.PI * 2);
      return sd > 0 ? v : 1 - v;
    };
    const pS = function (z, y, sd) { return [U(z), Y(vOf(body.tForY(z, y), sd))]; };
    const pT = function (z, x) { return [U(z), Y(vOf(body.tForX(z, Math.abs(x)), x >= 0 ? 1 : -1))]; };
    const topAt = function (z) { return body.ringAt(z).top; };
    const wAt = function (z) { return body.ringAt(z).w; };
    function stroke(pts, w, col) {
      g.strokeStyle = col;
      g.lineWidth = w;
      g.lineCap = g.lineJoin = "round";
      g.beginPath();
      pts.forEach(function (p, i) { if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); });
      g.stroke();
    }
    function fill(pts, col) {
      g.fillStyle = col;
      g.beginPath();
      pts.forEach(function (p, i) { if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); });
      g.closePath();
      g.fill();
    }
    const GAP = "rgba(4,5,8,0.82)", GAPW = 3;
    function lerpZ(za, zb, n, fn) {
      const out = [];
      for (let i = 0; i <= n; i++) out.push(fn(za + (zb - za) * i / n));
      return out;
    }
    function perim(z) {
      const r = body.ringAt(z);
      let sum = 0, prev = null;
      for (let i = 0; i <= 24; i++) {
        const p = body.ptAt(z, -Math.PI / 2 + Math.PI * i / 24);
        if (prev) sum += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
        prev = p;
      }
      return Math.max(1, sum * 2) + 0 * r.w;
    }

    [1, -1].forEach(function (sd) {
      // Doors: front/rear cut, shoulder line, sill line, handle recess.
      const yLo = 0.31;
      const yHi = function (z) { return topAt(z) - 0.1; };
      stroke([pS(d.doorF, yLo, sd), pS(d.doorF - 0.03, yHi(d.doorF), sd)], GAPW, GAP);
      stroke([pS(d.doorR, yLo, sd), pS(d.doorR + 0.02, yHi(d.doorR), sd)], GAPW, GAP);
      stroke(lerpZ(d.doorF - 0.03, d.doorR + 0.02, 10, function (z) { return pS(z, yHi(z), sd); }), 2.2, "rgba(4,5,8,0.55)");
      stroke(lerpZ(d.doorF, d.doorR, 10, function (z) { return pS(z, yLo, sd); }), 2.4, "rgba(4,5,8,0.6)");
      const hz = d.doorR + 0.3, hy = yHi(hz) - 0.06;
      fill([pS(hz + 0.11, hy + 0.03, sd), pS(hz - 0.11, hy + 0.03, sd), pS(hz - 0.11, hy - 0.03, sd), pS(hz + 0.11, hy - 0.03, sd)], "rgba(2,3,5,0.6)");
      // Bumper/fender seams.
      stroke([pS(d.bumF, 0.3, sd), pS(d.bumF + 0.02, 0.58, sd)], 2.4, "rgba(4,5,8,0.7)");
      stroke([pS(d.bumR, 0.34, sd), pS(d.bumR - 0.02, 0.64, sd)], 2.4, "rgba(4,5,8,0.7)");
      // Shoulder crease: a soft shadow + highlight pair along the flank.
      const crease = lerpZ(d.bumF - 0.1, d.bumR + 0.1, 24, function (z) { return pS(z, topAt(z) - 0.2, sd); });
      stroke(crease, 3, "rgba(0,0,0,0.12)");
      stroke(crease.map(function (p) { return [p[0], p[1] - 3.5]; }), 1.6, "rgba(255,255,255,0.14)");

      // Side vent / intake.
      const v = d.vent;
      if (v && (v.intake || sd === 1 || true)) {
        const za = v.z[0], zb = v.z[1], ya = v.y[0], yb = v.y[1];
        if (v.slash) {
          for (let i = 0; i < v.n; i++) {
            const zz = za + (zb - za) * i / (v.n - 1);
            fill([pS(zz + 0.025, yb, sd), pS(zz - 0.01, yb, sd), pS(zz - 0.05, ya, sd), pS(zz - 0.015, ya, sd)], "rgba(6,7,10,0.92)");
            stroke([pS(zz + 0.025, yb, sd), pS(zz - 0.015, ya, sd)], 1.2, "rgba(190,196,206,0.6)");
          }
        } else {
          fill([pS(za, yb, sd), pS(zb, yb, sd), pS(zb, ya, sd), pS(za, ya, sd)], "rgba(5,6,9,0.95)");
          for (let i = 1; i <= v.n; i++) {
            const yy = ya + (yb - ya) * i / (v.n + 1);
            stroke([pS(za + 0.01, yy, sd), pS(zb - 0.01, yy, sd)], 2.4, "rgba(96,104,116,0.95)");
          }
          stroke([pS(za, yb, sd), pS(zb, yb, sd), pS(zb, ya, sd), pS(za, ya, sd), pS(za, yb, sd)], 2, "rgba(150,156,166,0.55)");
        }
      }

      // Fuel flap on one flank.
      if (sd === d.fuel[2]) {
        const c = pS(d.fuel[0], d.fuel[1], sd);
        const rx = 0.07 * W / (z0 - z1), ry = 0.07 * H / perim(d.fuel[0]);
        g.fillStyle = "rgba(0,0,0,0.14)";
        g.beginPath(); g.ellipse(c[0], c[1], rx, ry, 0, 0, Math.PI * 2); g.fill();
        g.strokeStyle = "rgba(4,5,8,0.8)";
        g.lineWidth = 2.4;
        g.stroke();
        g.fillStyle = "rgba(210,214,222,0.7)";
        g.beginPath(); g.ellipse(c[0], c[1], rx * 0.3, ry * 0.3, 0, 0, Math.PI * 2); g.fill();
      }
    });

    // Hood outline and boot / engine-cover outline.
    const hF = d.hood[0], hR = d.hood[1];
    const hx = function (z) { return wAt(z) * 0.72; };
    stroke([pT(hF, -hx(hF)), pT(hF, hx(hF))], GAPW, GAP);
    stroke([pT(hR, -hx(hR)), pT(hR, hx(hR))], GAPW, GAP);
    [-1, 1].forEach(function (sd) {
      stroke(lerpZ(hF, hR, 12, function (z) { return pT(z, sd * hx(z)); }), GAPW, GAP);
    });
    const dk = d.deck, tb = def.body[def.body.length - 1].z + 0.14;
    stroke([pT(dk, -hx(dk)), pT(dk, hx(dk))], GAPW, GAP);
    [-1, 1].forEach(function (sd) {
      stroke(lerpZ(dk, tb, 10, function (z) { return pT(z, sd * hx(z) * 0.96); }), GAPW, GAP);
    });
    // Hood vents / engine louvres (dark slots with light slats).
    (d.hoodVents || []).forEach(function (hv) {
      [-1, 1].forEach(function (sd) {
        const xa = hv[0] * sd, xb = hv[1] * sd, za = hv[2], zb = hv[3];
        fill([pT(za, xa), pT(za, xb), pT(zb, xb), pT(zb, xa)], "rgba(4,5,8,0.95)");
        for (let i = 1; i < 5; i++) {
          const zz = za + (zb - za) * i / 5;
          stroke([pT(zz, xa), pT(zz, xb)], 2.2, "rgba(90,98,110,0.9)");
        }
      });
    });
    if (d.louvres) {
      const za = dk - 0.08, zb = tb + 0.12;
      fill([pT(za, -0.5), pT(za, 0.5), pT(zb, 0.5), pT(zb, -0.5)], "rgba(4,5,8,0.92)");
      for (let i = 0; i < d.louvres; i++) {
        const zz = za + (zb - za) * (i + 0.5) / d.louvres;
        stroke([pT(zz, -0.48), pT(zz, 0.48)], 3, "rgba(70,78,90,0.95)");
      }
    }
  }

  function plateMaterial(text, rear) {
    const key = text + (rear ? "|r" : "|f");
    shared.plateMats = shared.plateMats || {};
    if (!shared.plateMats[key]) {
      shared.plateMats[key] = markShared(new THREE.MeshStandardMaterial({ map: plateTexture(text, rear), color: 0xffffff, roughness: 0.55, metalness: 0.1 }));
    }
    return shared.plateMats[key];
  }

  // ------------------------------------------------------------------
  // Closed cars
  // ------------------------------------------------------------------
  function buildClosedCar(root, bodyRig, def, colorHex, style, number, low, includeDriver) {
    const m = mats();
    const det = new Det();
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
    const d = def.d;
    const length = def.body[0].z - def.body[def.body.length - 1].z;
    const girth = 2 * (1.0 + 0.62) * 1.08;
    const front = def.body[0].z, back = def.body[def.body.length - 1].z;

    // Lower body (built first: the paint texture's panel lines need its shape)
    const body = loft(def.body, { rings: rings, seg: seg, n: def.n, tumble: def.tumble, bottomFn: bottomFn, capBulge: 0.01 });
    const decor = low ? null : function (g, W, H) { paintBodyDecor(g, W, H, def, body); };
    const paint = paintMaterial(colorHex, style, number, low, { length: length, girth: girth }, decor);
    const plain = low ? paint : plainPaint(colorHex, style, false);
    bodyRig.add(new THREE.Mesh(body.geo, paint));
    const sideX = function (z, y) {
      return body.ptAt(z, body.tForY(z, y))[0];
    };
    const topAtX = function (z, x) {
      return body.ptAt(z, body.tForX(z, Math.abs(x)))[1];
    };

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
    }) : style.livery === "stripes" ? (low ? paint : paintMaterial(colorHex, style, number, false, { length: length, girth: girth }, null)) : plain;
    const cab = loft(cabStations, {
      rings: low ? 14 : 30, seg: seg, n: 2.4, tumble: 0.2, capGroup: 1,
      groupFn: function (rf, af) {
        const roof = rf > def.roof[0] && rf < def.roof[1] && Math.abs(af - 0.5) < 0.13;
        return roof ? 0 : 1;
      },
    });
    bodyRig.add(new THREE.Mesh(cab.geo, [roofMat, low ? m.glassLow : m.glassHi]));

    const cabFront = def.cabin[0].z, cabBack = def.cabin[def.cabin.length - 1].z;
    const wFront = body.at("w", front - 0.16), topFront = body.at("top", front - 0.16);
    const wBack = body.at("w", back + 0.12), topBack = body.at("top", back + 0.12);
    const round = !!d.round;

    // ---------------- Front end ----------------
    [-1, 1].forEach(function (side) {
      if (round) {
        // Classic round lamp pods.
        const py = topFront - 0.15, px = side * wFront * 0.7, pz = front - 0.13;
        const Pm = det.mat(px, py, pz, 0, -side * 0.22, 0);
        det.add(m.headHousing, new THREE.CylinderGeometry(0.12, 0.12, 0.12, low ? 10 : 18), 0, 0, 0, Math.PI / 2, 0, 0, 1, 1, 1, Pm);
        det.add(m.chrome, new THREE.TorusGeometry(0.12, 0.014, 5, low ? 10 : 20), 0, 0, 0.062, 0, 0, 0, 1, 1, 1, Pm);
        det.add(m.headlight, new THREE.CircleGeometry(0.09, low ? 8 : 16), 0, 0, 0.064, 0, 0, 0, 1, 1, 1, Pm);
        if (!low) {
          det.add(m.headHousing, new THREE.RingGeometry(0.03, 0.045, 12), 0, 0, 0.066, 0, 0, 0, 1, 1, 1, Pm);
          det.add(m.amber, new THREE.PlaneGeometry(0.09, 0.03), side * 0.01, -0.145, 0.0, 0, 0, 0, 1, 1, 1, Pm);
        }
        return;
      }
      const Hm = det.mat(side * wFront * 0.64, topFront - 0.07, front - 0.12, 0, -side * 0.34, 0);
      det.box(m.headHousing, 0.46, 0.075, 0.16, 0, 0, 0, 0, 0, 0, Hm);
      det.box(m.headlight, 0.42, 0.022, 0.02, 0, 0.015, 0.075, 0, 0, 0, Hm);
      if (!low) {
        // Projector lenses, a dark inner bezel and an amber indicator.
        [-0.1, 0.07].forEach(function (lx) {
          det.add(m.chrome, new THREE.TorusGeometry(0.027, 0.005, 5, 14), lx, -0.012, 0.081, 0, 0, 0, 1, 1, 1, Hm);
          det.add(m.headlight, new THREE.CircleGeometry(0.022, 12), lx, -0.012, 0.082, 0, 0, 0, 1, 1, 1, Hm);
          det.add(m.headHousing, new THREE.RingGeometry(0.008, 0.014, 8), lx, -0.012, 0.0835, 0, 0, 0, 1, 1, 1, Hm);
        });
        det.box(m.amber, 0.055, 0.016, 0.01, side * 0.185, -0.022, 0.08, 0, 0, 0, Hm);
        det.box(m.headlight, 0.2, 0.008, 0.01, -side * 0.02, -0.03, 0.082, 0, 0, 0, Hm);
      }
    });

    // Grille (mesh), frame, badge, plate; side intakes with fog lamps.
    det.box(m.grille, wFront * 1.15, 0.13, 0.05, 0, 0.34, front - 0.01);
    if (!low) {
      det.box(m.grilleMesh, wFront * 1.08, 0.1, 0.012, 0, 0.34, front + 0.017);
      [0.395, 0.285].forEach(function (yy) { det.box(m.chrome, wFront * 1.12, 0.012, 0.014, 0, yy, front + 0.018); });
      [-1, 1].forEach(function (s) { det.box(m.chrome, 0.012, 0.122, 0.014, s * wFront * 0.56, 0.34, front + 0.018); });
      const plate = plateMaterial(d.plate, false);
      det.add(plate, new THREE.PlaneGeometry(0.36, 0.08), 0, 0.335, front + 0.026);
      det.add(m.chrome, new THREE.CylinderGeometry(0.032, 0.032, 0.012, 16), 0, 0.43, front - 0.03, Math.PI / 2, 0, 0);
      det.add(m.headHousing, new THREE.CylinderGeometry(0.022, 0.022, 0.014, 12), 0, 0.43, front - 0.027, Math.PI / 2, 0, 0);
    }
    [-1, 1].forEach(function (s) {
      det.box(m.grille, 0.3, 0.12, 0.06, s * wFront * 0.56, 0.33, front - 0.17, 0, -s * 0.2, 0);
      if (!low) {
        const Im = det.mat(s * wFront * 0.56, 0.33, front - 0.17, 0, -s * 0.2, 0);
        det.box(m.grilleMesh, 0.27, 0.1, 0.01, 0, 0, 0.032, 0, 0, 0, Im);
        // Fog lamp, outboard of the intake
        const Fm = det.mat(s * wFront * 0.86, 0.3, front - 0.3, 0, -s * 0.55, 0);
        det.add(m.chrome, new THREE.TorusGeometry(0.036, 0.007, 5, 14), 0, 0, 0.0, 0, 0, 0, 1, 1, 1, Fm);
        det.add(m.headlight, new THREE.CircleGeometry(0.03, 12), 0, 0, 0.002, 0, 0, 0, 1, 1, 1, Fm);
        // Splitter end fins
        det.box(m.carbon, 0.018, 0.06, 0.24, s * wFront * 0.93, 0.235, front - 0.17);
        // Side markers
        det.box(m.amber, 0.012, 0.025, 0.07, s * (sideX(front - 0.45, 0.5) + 0.004), 0.5, front - 0.45);
      }
    });
    det.box(m.carbon, wFront * 1.85, 0.03, 0.2, 0, 0.215, front - 0.16);
    if (!low) det.box(m.carbon, wFront * 1.7, 0.02, 0.06, 0, 0.2, front - 0.02);
    if (d.chromeBumper) {
      det.box(m.chrome, wFront * 1.7, 0.045, 0.06, 0, 0.255, front + 0.0);
      [-1, 1].forEach(function (s) { det.box(m.chrome, 0.05, 0.12, 0.09, s * wFront * 0.82, 0.3, front - 0.12, 0, -s * 0.4, 0); });
    }

    // Side skirts
    const wbMid = (def.axles[0] + def.axles[1]) / 2;
    const skirtLen = def.axles[0] - def.axles[1] - archR * 2 - 0.05;
    [-1, 1].forEach(function (s) {
      det.box(m.carbon, 0.06, 0.08, skirtLen, s * (body.at("w", wbMid) - 0.02), 0.22, wbMid);
      if (!low) {
        det.box(m.carbon, 0.03, 0.03, skirtLen * 0.96, s * (body.at("w", wbMid) + 0.01), 0.19, wbMid);
        det.box(m.chrome, 0.008, 0.012, skirtLen * 0.9, s * (body.at("w", wbMid) + 0.012), 0.265, wbMid);
      }
    });

    // Wheel-well liners (stop you seeing straight through the arches)
    if (!low) {
      def.axles.forEach(function (az) {
        [-1, 1].forEach(function (s) {
          const xin = s * (def.track - def.wheelW / 2 - 0.035);
          det.add(m.grilleDS, new THREE.CircleGeometry(archR + 0.01, 18, 0, Math.PI), xin, R, az, 0, s * Math.PI / 2, 0);
          const liner = new THREE.CylinderGeometry(archR - 0.005, archR - 0.005, def.wheelW + 0.1, 18, 1, true, 0, Math.PI);
          liner.rotateZ(Math.PI / 2);
          det.add(m.grilleDS, liner, s * (def.track - 0.01), R, az);
        });
      });
    }

    // ---------------- Side details ----------------
    const mirrorZ = cabFront - 0.16;
    [-1, 1].forEach(function (side) {
      const wAt = body.at("w", mirrorZ);
      const yAt = bodyTop(mirrorZ);
      det.box(m.trim, 0.1, 0.025, 0.05, side * (wAt - 0.1), yAt + 0.05, mirrorZ);
      if (low) {
        det.box(plain, 0.13, 0.085, 0.12, side * (wAt - 0.02), yAt + 0.08, mirrorZ - 0.01);
      } else {
        det.add(plain, new THREE.SphereGeometry(0.5, 12, 8), side * (wAt - 0.02), yAt + 0.08, mirrorZ - 0.01, 0, side * 0.1, 0, 0.15, 0.085, 0.14);
        det.add(m.steel, new THREE.PlaneGeometry(0.1, 0.06), side * (wAt - 0.025), yAt + 0.08, mirrorZ - 0.082, 0, Math.PI + side * 0.1, 0);
        det.box(m.amber, 0.02, 0.012, 0.03, side * (wAt + 0.05), yAt + 0.075, mirrorZ + 0.04);
      }
    });

    // Door handles
    if (!low) {
      [-1, 1].forEach(function (side) {
        const hz = d.doorR + 0.3;
        const hy = body.at("top", hz) - 0.16;
        det.box(m.chrome, 0.014, 0.018, 0.16, side * (sideX(hz, hy) + 0.006), hy, hz);
      });
    }

    // Pillar: black B-pillar bar between the two side windows, window seals.
    const cabSide = function (z, t) {
      const p = cab.ptAt(z, t);
      return [p[0], p[1]];
    };
    if (!low) {
      const pz = (cabFront + cabBack) / 2 + 0.15;
      [-1, 1].forEach(function (side) {
        const t0 = cab.tForY(pz, bodyTop(pz) + 0.02), t1 = 0.78;
        let prev = null;
        for (let i = 0; i <= 6; i++) {
          const q = cabSide(pz, t0 + (t1 - t0) * i / 6);
          const pt = [side * (q[0] + 0.004), q[1], pz];
          if (prev) det.rod(m.trim, prev, pt, 0.018, 5);
          prev = pt;
        }
      });
      // Chrome window-frame strip along the roof/glass boundary.
      [-1, 1].forEach(function (side) {
        const pts = [];
        for (let i = 0; i <= 10; i++) {
          const z = cabFront - 0.1 - (cabFront - cabBack - 0.3) * i / 10;
          const q = cabSide(z, 0.78);
          pts.push([side * (q[0] + 0.003), q[1] + 0.003, z]);
        }
        for (let i = 0; i < pts.length - 1; i++) det.rod(m.chrome, pts[i], pts[i + 1], 0.0065, 4);
      });
    }

    // Roof furniture
    if (d.fin === "shark") {
      const fz = cabBack + 0.62;
      det.box(m.trim, 0.014, low ? 0.04 : 0.05, 0.17, 0, cab.at("top", fz) + 0.02, fz, -0.35, 0, 0);
    } else if (d.fin === "whip" && !low) {
      det.rod(m.chrome, [0.7, body.at("top", -1.4) - 0.02, -1.4], [0.82, body.at("top", -1.4) + 0.55, -1.75], 0.004, 4);
    }

    // Wipers
    if (!low) {
      const wz = cabFront - 0.1;
      [[-0.55, -0.1], [-0.05, 0.32]].forEach(function (wp) {
        const y0 = cab.at("top", wz) - 0.015;
        det.rod(m.trim, [wp[0], y0 - 0.0, wz - 0.06], [wp[1], y0 + 0.07, wz - 0.19], 0.007, 4);
      });
    }

    // Hood scoop (muscle) / dorsal fin (hyper)
    if (def.scoop) {
      det.box(plain, 0.5, 0.09, 0.7, 0, body.at("top", 1.2) + 0.03, 1.2);
      det.box(m.grille, 0.42, 0.05, 0.03, 0, body.at("top", 1.2) + 0.05, 1.56);
      if (!low) {
        for (let i = -2; i <= 2; i++) det.box(m.chrome, 0.01, 0.012, 0.5, i * 0.085, body.at("top", 1.2) + 0.078, 1.2);
        [-1, 1].forEach(function (s) { det.box(m.chrome, 0.02, 0.03, 0.02, s * 0.55, body.at("top", 1.9) + 0.012, 1.85); });
      }
    }
    if (d.fin === "dorsal") {
      const zs = [cabBack + 0.05, cabBack - 0.25, cabBack - 0.55, back + 0.1];
      for (let i = 0; i < zs.length - 1; i++) {
        const za = zs[i], zb = zs[i + 1];
        const ya = bodyTop(za) + 0.07, yb = bodyTop(zb) + 0.08;
        const len = Math.hypot(za - zb, ya - yb);
        det.box(plain, 0.024, 0.16, len, 0, (ya + yb) / 2, (za + zb) / 2, Math.atan2(ya - yb, zb - za), 0, 0);
      }
    }

    // ---------------- Tail ----------------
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
    const cornerM = function (s) { return det.mat(s * wBack * 0.74, topBack - 0.11, back + 0.04, 0, s * 0.35, 0); };
    [-1, 1].forEach(function (s) {
      const Cm = cornerM(s);
      // dark bezel behind the lamp
      det.box(m.grille, 0.34, 0.12, 0.02, 0, 0, 0.0, 0, 0, 0, Cm);
      if (!low) {
        // lens segments (same material as the brake light, so they glow with it)
        [-0.09, 0, 0.09].forEach(function (lx) { det.box(tailMat, 0.07, 0.055, 0.012, lx, 0.0, 0.026, 0, 0, 0, Cm); });
        det.box(m.headlight, 0.05, 0.018, 0.012, -s * 0.11, -0.05, 0.024, 0, 0, 0, Cm);
        det.box(m.amber, 0.07, 0.012, 0.012, s * 0.08, -0.05, 0.024, 0, 0, 0, Cm);
        det.box(m.grille, 0.012, 0.05, 0.016, -0.045, 0, 0.026, 0, 0, 0, Cm);
        det.box(m.grille, 0.012, 0.05, 0.016, 0.045, 0, 0.026, 0, 0, 0, Cm);
      }
    });
    if (!low) {
      for (let i = -3; i <= 3; i++) det.box(m.grille, 0.012, 0.04, 0.034, i * wBack * 0.24, topBack - 0.1, back + 0.022);
      // third brake light in the rear window
      const rz = cabBack + 0.16;
      det.box(tailMat, 0.34, 0.016, 0.016, 0, cab.at("top", rz) + 0.0, rz, -0.45, 0, 0);
    }
    // Rear plate (a lit white plate even on the cheap model)
    const rearY = (topBack - 0.1 + 0.3) / 2 - 0.04;
    if (low) {
      det.box(m.plateLow || (m.plateLow = markShared(new THREE.MeshStandardMaterial({ color: 0xe8e4cf, roughness: 0.6 }))), 0.44, 0.1, 0.012, 0, rearY, back - 0.004);
    } else {
      det.add(plateMaterial(d.plate, true), new THREE.PlaneGeometry(0.46, 0.1), 0, rearY, back - 0.006, 0, Math.PI, 0);
      det.box(m.grille, 0.5, 0.14, 0.01, 0, rearY, back - 0.001);
      det.add(m.chrome, new THREE.CylinderGeometry(0.03, 0.03, 0.012, 16), 0, rearY + 0.16, back + 0.02, Math.PI / 2, 0, 0);
      det.box(m.headlight, 0.07, 0.025, 0.012, -0.28, rearY + 0.0, back - 0.004); // plate lamps / reverse
      det.box(m.headlight, 0.07, 0.025, 0.012, 0.28, rearY + 0.0, back - 0.004);
    }
    if (d.chromeBumper) det.box(m.chrome, wBack * 1.7, 0.05, 0.06, 0, 0.36, back + 0.04);

    // Diffuser with fins
    det.box(m.carbon, wBack * 1.5, 0.12, 0.3, 0, 0.27, back + 0.14);
    if (!low) {
      det.box(m.grille, wBack * 1.3, 0.09, 0.02, 0, 0.27, back + 0.0);
      for (let i = -3; i <= 3; i++) det.box(m.carbon, 0.02, 0.12, 0.28, i * 0.18, 0.24, back + 0.12);
      det.box(m.carbon, wBack * 1.5, 0.02, 0.1, 0, 0.19, back + 0.2);
      det.box(m.amber, 0.04, 0.03, 0.01, wBack * 0.7, 0.34, back - 0.004); // rear fog lamp
    }

    // Exhaust tips + boost flames
    const flames = [];
    const exX = def.exhausts === 4 ? [-0.62, -0.46, 0.46, 0.62] : [-0.5, 0.5];
    exX.forEach(function (x) {
      det.add(m.chrome, new THREE.CylinderGeometry(0.055, 0.06, 0.16, low ? 8 : 16, 1, true), x, 0.3, back + 0.05, Math.PI / 2, 0, 0);
      if (!low) {
        det.add(m.grilleDS, new THREE.CylinderGeometry(0.05, 0.05, 0.14, 12, 1, true), x, 0.3, back + 0.06, Math.PI / 2, 0, 0);
        det.add(m.grille, new THREE.CircleGeometry(0.05, 12), x, 0.3, back + 0.09, 0, Math.PI, 0);
        det.add(m.chrome, new THREE.RingGeometry(0.045, 0.066, 16), x, 0.3, back - 0.031, 0, Math.PI, 0);
      }
      flames.push(makeFlame(bodyRig, x, 0.3, back - 0.05));
    });

    // Spoiler
    const tailZ = back + 0.18;
    if (style.spoiler === "lip") {
      det.box(m.carbon, wBack * 1.7, 0.035, 0.14, 0, body.at("top", tailZ) + 0.03, tailZ, -0.2, 0, 0);
      if (!low) [-1, 1].forEach(function (s) { det.box(m.carbon, 0.02, 0.05, 0.15, s * wBack * 0.85, body.at("top", tailZ) + 0.04, tailZ, -0.2, 0, 0); });
    } else if (style.spoiler === "wing") {
      const wz = (cabBack + back) / 2 - 0.05;
      const baseY = body.at("top", wz);
      [-0.55, 0.55].forEach(function (x) {
        det.box(m.carbon, 0.03, 0.3, 0.14, x, baseY + 0.15, wz);
        if (!low) det.box(m.carbon, 0.07, 0.03, 0.2, x, baseY + 0.01, wz);
      });
      det.box(m.carbon, wBack * 2.0, 0.04, 0.32, 0, baseY + 0.31, wz - 0.03, 0.12, 0, 0);
      if (!low) {
        det.box(m.carbon, wBack * 2.0, 0.03, 0.12, 0, baseY + 0.37, wz - 0.12, 0.45, 0, 0);
        det.box(m.carbon, wBack * 2.0, 0.025, 0.02, 0, baseY + 0.33, wz - 0.2, 0.0, 0, 0);
      }
      [-1, 1].forEach(function (s) {
        det.box(m.carbon, 0.02, 0.16, 0.38, s * wBack, baseY + 0.3, wz - 0.03);
        if (!low) det.box(m.amber, 0.022, 0.025, 0.03, s * wBack, baseY + 0.25, wz + 0.1);
      });
    }

    // ---------------- Interior (visible through the tinted glass) ----------------
    let driverHead = null, steerWheel = null;
    if (!low) {
      const cz = (cabFront + cabBack) / 2 + 0.05;
      const hy = cab.at("top", cz) - 0.24;
      const fl = bodyTop(cz) + 0.008;
      const accent = 0xb91c1c;
      if (!m.seatAccent) m.seatAccent = markShared(new THREE.MeshStandardMaterial({ color: accent, roughness: 0.6 }));
      // floor
      const zA = cabFront - 0.02, zB = cabBack + 0.02;
      for (let i = 0; i < 10; i++) {
        const za = zA + (zB - zA) * i / 10, zb = zA + (zB - zA) * (i + 1) / 10;
        const ya = bodyTop(za), yb = bodyTop(zb);
        const wf = Math.max(0.1, cab.at("w", (za + zb) / 2) * 0.8);
        det.box(m.grille, wf * 2, 0.012, Math.hypot(za - zb, ya - yb) + 0.02, 0, (ya + yb) / 2 + 0.01, (za + zb) / 2, Math.atan2(ya - yb, zb - za), 0, 0);
      }
      [-1, 1].forEach(function (s) {
        const sx = s * 0.3;
        det.box(m.leather, 0.42, 0.08, 0.42, sx, fl + 0.04, cz - 0.02);
        det.box(m.leather, 0.42, hy - fl + 0.06, 0.09, sx, (fl + hy) / 2 + 0.02, cz - 0.22, -0.12, 0, 0);
        det.box(m.seatAccent, 0.3, hy - fl - 0.04, 0.02, sx, (fl + hy) / 2 + 0.0, cz - 0.17, -0.12, 0, 0);
        det.box(m.leather, 0.2, 0.15, 0.08, sx, hy + 0.0, cz - 0.24);
      });
      det.box(m.leather, 0.12, 0.07, 0.5, 0, fl + 0.045, cz + 0.0);
      // dashboard + instrument hood
      const dz = cabFront - 0.28;
      const dy = Math.min(bodyTop(dz) + 0.1, cab.at("top", dz) - 0.06);
      det.box(m.leather, 1.2, 0.1, 0.26, 0, dy, dz, 0.1, 0, 0);
      det.box(m.leather, 0.34, 0.07, 0.14, -0.3, dy + 0.07, dz - 0.02);
      det.box(m.seatAccent, 0.3, 0.012, 0.012, 0.0, dy + 0.055, dz - 0.12);
      det.box(m.headlight, 0.16, 0.05, 0.01, 0.0, dy + 0.02, dz - 0.14, 0.1, 0, 0);

      if (includeDriver) {
        driverHead = new THREE.Group();
        driverHead.add(new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), m.helmet));
        const visor = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.1), m.visor);
        visor.position.set(0, 0.02, 0.07);
        driverHead.add(visor);
        driverHead.position.set(-0.3, hy, cz);
        bodyRig.add(driverHead);
        // torso in a racing suit, behind the wheel
        det.box(m.suit, 0.34, hy - fl - 0.12, 0.16, -0.3, (fl + hy) / 2 - 0.06, cz - 0.11, -0.12, 0, 0);
        // steering wheel (rotated by the scene when you steer)
        steerWheel = new THREE.Group();
        const rimG = new THREE.TorusGeometry(0.115, 0.016, 6, 18);
        steerWheel.add(new THREE.Mesh(rimG, m.leather));
        const hub = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.02), m.trim);
        steerWheel.add(hub);
        const spokeG = new THREE.BoxGeometry(0.22, 0.016, 0.014);
        steerWheel.add(new THREE.Mesh(spokeG, m.trim));
        const mark = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.03, 0.016), m.belt);
        mark.position.set(0, 0.11, 0);
        steerWheel.add(mark);
        steerWheel.position.set(-0.3, fl + (hy - fl) * 0.72 + 0.04, cz + 0.38);
        steerWheel.rotation.set(0.7, Math.PI, 0);
        bodyRig.add(steerWheel);
      }
    }

    // Wheels
    const wheels = [];
    def.axles.forEach(function (az) {
      [-1, 1].forEach(function (s) {
        wheels.push(addWheel(root, s * def.track, R, az, R, def.wheelW, style, low));
      });
    });

    det.flush(bodyRig);

    return {
      wheels: wheels,
      brakeLights: brakeLights,
      flames: flames,
      driverHead: driverHead,
      steerWheel: steerWheel,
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
