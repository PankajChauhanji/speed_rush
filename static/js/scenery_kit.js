/* Speed GT scenery toolkit.
 *
 * Shared by every race location. Locations themselves live in
 * static/js/locations/<id>.js and are downloaded ONLY when chosen
 * (SceneryKit.load). Each one registers:
 *
 *   SceneryKit.register("usa", {
 *     theme: { sky, fog, fogNear, fogFar, hemiSky, hemiGround, hemiInt, sunColor,
 *              sunInt, sunPos:[x,y,z], ground:{type,color}, sidewalk, water,
 *              curbs, horizon:{...}, clouds:{...}, night: false },
 *     build(kit) { ... add scenery ...; return { update(dt, camera) } (optional) }
 *   });
 *
 * The race core builds the road, cars and gameplay; build(kit) adds
 * everything around it. Static meshes go under kit.root, which the core
 * merges and freezes afterwards (static_batch.js). Repeated props (trees,
 * lamps, rocks) use kit.scatter -> instanced meshes, chunked along the track
 * so off-screen chunks are culled.
 */
window.SceneryKit = (function () {
  "use strict";

  // ------------------------------------------------------------------
  // Registry + lazy loader
  // ------------------------------------------------------------------
  const registry = {};
  const loading = {};

  function register(id, def) {
    registry[id] = def;
  }
  function get(id) {
    return registry[id] || null;
  }
  function load(id) {
    if (registry[id]) return Promise.resolve(registry[id]);
    if (loading[id]) return loading[id];
    const urls = (window.ROOM_BOOT && window.ROOM_BOOT.locationScripts) || {};
    if (!urls[id]) return Promise.reject(new Error("unknown location " + id));
    loading[id] = new Promise(function (resolve, reject) {
      const s = document.createElement("script");
      s.src = urls[id];
      s.async = true;
      s.onload = function () {
        if (registry[id]) resolve(registry[id]);
        else reject(new Error("location did not register: " + id));
      };
      s.onerror = function () {
        delete loading[id];
        s.remove();
        reject(new Error("failed to load location " + id));
      };
      document.head.appendChild(s);
    });
    return loading[id];
  }

  // ------------------------------------------------------------------
  // Small utilities
  // ------------------------------------------------------------------
  function rng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashStr(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  // Cached, page-lifetime resources (never disposed between races).
  const cache = { tex: {}, mat: {}, geo: {} };
  function keep(res) {
    res.userData.shared = true;
    return res;
  }

  // ------------------------------------------------------------------
  // Textures
  // ------------------------------------------------------------------
  function canvasTexture(key, w, h, draw, opts) {
    if (cache.tex[key]) return cache.tex[key];
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    draw(c.getContext("2d"), w, h);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    if (!opts || opts.repeat !== false) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    cache.tex[key] = keep(tex);
    return tex;
  }

  function speckle(g, w, h, colors, count, size, r) {
    for (let i = 0; i < count; i++) {
      g.fillStyle = colors[Math.floor(r() * colors.length)];
      const s = size * (0.5 + r());
      g.fillRect(r() * w, r() * h, s, s);
    }
  }

  /* Tiled ground (one texture tile = `tile` metres in the world). */
  function groundTexture(type) {
    return canvasTexture("ground:" + type, 256, 256, function (g, w, h) {
      const r = rng(hashStr(type));
      const spec = {
        grass: ["#4b7a2a", ["#3f6b22", "#5c8f35", "#6b9a3a", "#355d1d"]],
        lush: ["#3f7d2e", ["#336a25", "#4c9139", "#2e5f22", "#5aa043"]],
        dry: ["#8a8a4a", ["#7a7a3e", "#9a9658", "#6d6a35", "#a39a63"]],
        sand: ["#d8b47a", ["#cfa86b", "#e2c08a", "#c79b5e", "#e8cc9a"]],
        snow: ["#eef3f8", ["#e2e9f1", "#f7fafc", "#d8e2ec", "#ffffff"]],
      }[type] || ["#4b7a2a", ["#3f6b22", "#5c8f35"]];
      g.fillStyle = spec[0];
      g.fillRect(0, 0, w, h);
      speckle(g, w, h, spec[1], 2600, 3, r);
      if (type === "sand") {
        g.strokeStyle = "rgba(160,120,70,0.18)";
        g.lineWidth = 2;
        for (let y = 8; y < h; y += 14) {
          g.beginPath();
          for (let x = 0; x <= w; x += 8) g.lineTo(x, y + Math.sin(x * 0.05 + y) * 3);
          g.stroke();
        }
      }
    });
  }

  /* A building facade cell: one window bay wide (cellW m), one floor tall
   * (floorH m). The wall mesh's UVs are in cells, so windows never stretch. */
  function facadeTexture(key, spec) {
    return canvasTexture("facade:" + key, 128, 128, function (g, w, h) {
      const r = rng(hashStr(key));
      g.fillStyle = spec.wall;
      g.fillRect(0, 0, w, h);
      if (spec.noise !== false) speckle(g, w, h, spec.noiseColors || ["rgba(0,0,0,0.06)", "rgba(255,255,255,0.05)"], 500, 2, r);
      const style = spec.style || "grid";
      if (style === "curtain") {
        // Glass curtain wall: mullions + spandrel band
        g.fillStyle = spec.glass;
        g.fillRect(4, 6, w - 8, h - 28);
        const grad = g.createLinearGradient(0, 6, w, h - 22);
        grad.addColorStop(0, "rgba(255,255,255,0.28)");
        grad.addColorStop(0.5, "rgba(255,255,255,0.02)");
        grad.addColorStop(1, "rgba(255,255,255,0.18)");
        g.fillStyle = grad;
        g.fillRect(4, 6, w - 8, h - 28);
        g.fillStyle = spec.frame;
        g.fillRect(0, 0, w, 6);
        g.fillRect(0, h - 22, w, 22);
        g.fillRect(0, 0, 4, h);
        g.fillRect(w / 2 - 2, 6, 4, h - 28);
      } else if (style === "brick") {
        g.fillStyle = "rgba(0,0,0,0.12)";
        for (let y = 0; y < h; y += 8) {
          g.fillRect(0, y, w, 1);
          for (let x = (y / 8) % 2 ? 0 : 8; x < w; x += 16) g.fillRect(x, y, 1, 8);
        }
        drawWindow(g, 34, 26, 60, 72, spec);
      } else if (style === "timber") {
        g.fillStyle = spec.timber;
        g.fillRect(0, 0, w, 7);
        g.fillRect(0, h - 7, w, 7);
        g.fillRect(0, 0, 7, h);
        g.save();
        g.lineWidth = 7;
        g.strokeStyle = spec.timber;
        g.beginPath();
        g.moveTo(0, h);
        g.lineTo(30, 70);
        g.moveTo(w, h);
        g.lineTo(w - 30, 70);
        g.stroke();
        g.restore();
        drawWindow(g, 40, 22, 48, 50, spec);
      } else if (style === "adobe") {
        speckle(g, w, h, ["rgba(120,70,30,0.12)", "rgba(255,230,190,0.1)"], 400, 4, r);
        if (r() < 0.9) drawWindow(g, 44, 34, 40, 38, spec);
      } else if (style === "shop") {
        // Ground-floor shop front: shutter / glass + sign band
        g.fillStyle = spec.sign;
        g.fillRect(0, 10, w, 20);
        g.fillStyle = spec.shutter;
        g.fillRect(10, 36, w - 20, h - 40);
        g.fillStyle = "rgba(0,0,0,0.18)";
        for (let y = 40; y < h - 4; y += 6) g.fillRect(10, y, w - 20, 2);
      } else {
        drawWindow(g, 26, 24, 76, 70, spec);
      }
    });
  }

  function drawWindow(g, x, y, w, h, spec) {
    g.fillStyle = spec.frame || "#e5e7eb";
    g.fillRect(x - 4, y - 4, w + 8, h + 8);
    g.fillStyle = spec.glass || "#1f2937";
    g.fillRect(x, y, w, h);
    g.fillStyle = "rgba(255,255,255,0.16)";
    g.fillRect(x, y, w, h * 0.35);
    if (spec.mullion !== false) {
      g.fillStyle = spec.frame || "#e5e7eb";
      g.fillRect(x + w / 2 - 2, y, 4, h);
    }
    if (spec.sill) {
      g.fillStyle = spec.sill;
      g.fillRect(x - 6, y + h + 4, w + 12, 5);
    }
  }

  // ------------------------------------------------------------------
  // Materials (cached by key)
  // ------------------------------------------------------------------
  function lambert(key, params) {
    if (!cache.mat[key]) cache.mat[key] = keep(new THREE.MeshLambertMaterial(params));
    return cache.mat[key];
  }
  function standard(key, params) {
    if (!cache.mat[key]) cache.mat[key] = keep(new THREE.MeshStandardMaterial(params));
    return cache.mat[key];
  }
  function colorMat(hex) {
    return lambert("col:" + hex, { color: hex });
  }
  function vcMat(key, extra) {
    return lambert("vc:" + (key || "default"), Object.assign({ vertexColors: true }, extra || {}));
  }
  function facadeMat(key, spec) {
    return lambert("facade:" + key, { map: facadeTexture(key, spec) });
  }

  // ------------------------------------------------------------------
  // Geometry
  // ------------------------------------------------------------------
  function quadGeo(points, uvs) {
    // points: 4 corners counter-clockwise seen from outside (bl, br, tr, tl)
    const pos = [], uv = [];
    points.forEach(function (p, i) {
      pos.push(p[0], p[1], p[2]);
      uv.push(uvs[i][0], uvs[i][1]);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.computeVertexNormals();
    return g;
  }

  /* Four walls of a w x d footprint, h tall, base at y=0. UVs in facade cells. */
  function wallsGeo(w, h, d, cellW, floorH, y0) {
    y0 = y0 || 0;
    const x = w / 2, z = d / 2, top = y0 + h;
    const uW = w / cellW, uD = d / cellW, v0 = 0, v1 = h / floorH;
    const faces = [
      [[-x, y0, z], [x, y0, z], [x, top, z], [-x, top, z], uW],
      [[x, y0, -z], [-x, y0, -z], [-x, top, -z], [x, top, -z], uW],
      [[x, y0, z], [x, y0, -z], [x, top, -z], [x, top, z], uD],
      [[-x, y0, -z], [-x, y0, z], [-x, top, z], [-x, top, -z], uD],
    ];
    return merge(faces.map(function (f) {
      return quadGeo([f[0], f[1], f[2], f[3]], [[0, v0], [f[4], v0], [f[4], v1], [0, v1]]);
    }));
  }

  function roofGeo(w, d, y) {
    const x = w / 2, z = d / 2;
    return quadGeo([[-x, y, z], [x, y, z], [x, y, -z], [-x, y, -z]], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  }

  /* Gable roof, ridge along X. Returns {slopes, gables}. */
  function gableGeo(w, d, h, rise, overhang, cellW, floorH) {
    const o = overhang || 0.3;
    const X = w / 2 + o, Z = d / 2 + o, x = w / 2, z = d / 2, top = h + rise;
    const slopes = merge([
      quadGeo([[-X, h, Z], [X, h, Z], [X, top, 0], [-X, top, 0]], [[0, 0], [1, 0], [1, 1], [0, 1]]),
      quadGeo([[X, h, -Z], [-X, h, -Z], [-X, top, 0], [X, top, 0]], [[0, 0], [1, 0], [1, 1], [0, 1]]),
    ]);
    const tri = function (pts, u) {
      const g = new THREE.BufferGeometry();
      const pos = [];
      pts.forEach(function (p) { pos.push(p[0], p[1], p[2]); });
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, u, 0, u / 2, rise / floorH], 2));
      g.setIndex([0, 1, 2]);
      g.computeVertexNormals();
      return g;
    };
    const gables = merge([
      tri([[x, h, z], [x, h, -z], [x, top, 0]], d / cellW),
      tri([[-x, h, -z], [-x, h, z], [-x, top, 0]], d / cellW),
    ]);
    return { slopes: slopes, gables: gables };
  }

  /* Paint a geometry with a solid vertex colour (for merged, instanced props). */
  function tint(geo, hex) {
    const c = new THREE.Color(hex);
    const n = geo.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      arr[i * 3] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(arr, 3));
    return geo;
  }

  /* Concatenate geometries (position/normal + uv/color when all have them). */
  function merge(list) {
    let vCount = 0, iCount = 0;
    const hasUv = list.every(function (g) { return !!g.attributes.uv; });
    const hasColor = list.every(function (g) { return !!g.attributes.color; });
    list.forEach(function (g) {
      if (!g.attributes.normal) g.computeVertexNormals();
      vCount += g.attributes.position.count;
      iCount += g.index ? g.index.count : g.attributes.position.count;
    });
    const pos = new Float32Array(vCount * 3), nor = new Float32Array(vCount * 3);
    const uv = hasUv ? new Float32Array(vCount * 2) : null;
    const col = hasColor ? new Float32Array(vCount * 3) : null;
    const idx = new (vCount > 65535 ? Uint32Array : Uint16Array)(iCount);
    let vo = 0, io = 0;
    list.forEach(function (g) {
      const n = g.attributes.position.count;
      pos.set(g.attributes.position.array, vo * 3);
      nor.set(g.attributes.normal.array, vo * 3);
      if (uv) uv.set(g.attributes.uv.array, vo * 2);
      if (col) col.set(g.attributes.color.array, vo * 3);
      if (g.index) for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.getX(i) + vo;
      else for (let i = 0; i < n; i++) idx[io++] = i + vo;
      vo += n;
      g.dispose();
    });
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    if (uv) out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    if (col) out.setAttribute("color", new THREE.BufferAttribute(col, 3));
    out.setIndex(new THREE.BufferAttribute(idx, 1));
    out.computeBoundingSphere();
    return out;
  }

  /* Shorthand primitives, already placed and tinted (for merged props). */
  function part(geo, hex, x, y, z, rx, ry, rz) {
    if (rx) geo.rotateX(rx);
    if (ry) geo.rotateY(ry);
    if (rz) geo.rotateZ(rz);
    geo.translate(x || 0, y || 0, z || 0);
    return tint(geo, hex);
  }
  function box(w, h, d, hex, x, y, z, ry) {
    return part(new THREE.BoxGeometry(w, h, d), hex, x, y, z, 0, ry, 0);
  }
  function cyl(rt, rb, h, hex, x, y, z, seg) {
    return part(new THREE.CylinderGeometry(rt, rb, h, seg || 8), hex, x, y, z);
  }
  function cone(r, h, hex, x, y, z, seg) {
    return part(new THREE.ConeGeometry(r, h, seg || 8), hex, x, y, z);
  }
  function blob(r, hex, x, y, z, sx, sy, sz, detail) {
    const g = new THREE.IcosahedronGeometry(r, detail || 0);
    g.scale(sx || 1, sy || 1, sz || 1);
    return part(g, hex, x, y, z);
  }
  function prop(key, builder) {
    if (!cache.geo[key]) cache.geo[key] = keep(merge(builder()));
    return cache.geo[key];
  }

  // ------------------------------------------------------------------
  // Tree / prop species shared by several locations
  // ------------------------------------------------------------------
  const species = {
    broadleaf: function (leaf) {
      return prop("tree:broadleaf:" + leaf, function () {
        return [
          cyl(0.18, 0.28, 3.2, 0x6b4a2b, 0, 1.6, 0, 7),
          blob(2.1, leaf, 0, 4.4, 0, 1, 0.85, 1, 1),
          blob(1.5, leaf, 0.9, 5.2, 0.4, 1, 0.8, 1, 1),
          blob(1.4, leaf, -0.9, 4.9, -0.5, 1, 0.8, 1, 1),
        ];
      });
    },
    pine: function (snow) {
      return prop("tree:pine:" + (snow ? 1 : 0), function () {
        const parts = [cyl(0.16, 0.24, 2, 0x5a3d26, 0, 1, 0, 6)];
        const green = 0x1f4d34;
        [[2.2, 2.6, 2.2], [1.8, 2.3, 3.7], [1.3, 2.0, 5.0], [0.8, 1.6, 6.1]].forEach(function (t) {
          parts.push(cone(t[0], t[1], green, 0, t[2], 0, 8));
          if (snow) parts.push(cone(t[0] * 0.72, t[1] * 0.42, 0xf1f5f9, 0, t[2] + t[1] * 0.32, 0, 8));
        });
        return parts;
      });
    },
    palm: function () {
      return prop("tree:palm", function () {
        const parts = [];
        // Curved trunk from stacked, offset segments
        for (let i = 0; i < 7; i++) {
          parts.push(cyl(0.2 - i * 0.012, 0.24 - i * 0.012, 1.15, i % 2 ? 0x8b6b45 : 0x7a5c3a, i * i * 0.025, 0.55 + i * 1.08, 0, 7));
        }
        const topX = 49 * 0.025, topY = 7.9;
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          const leaf = new THREE.BoxGeometry(3.4, 0.06, 0.55);
          leaf.translate(1.6, 0, 0);
          leaf.rotateZ(-0.45);
          leaf.rotateY(a);
          parts.push(part(leaf, k % 2 ? 0x2f7d32 : 0x3a8f3a, topX, topY, 0));
        }
        parts.push(blob(0.35, 0x5b4630, topX, topY - 0.2, 0));
        return parts;
      });
    },
    acacia: function () {
      return prop("tree:acacia", function () {
        const parts = [
          cyl(0.14, 0.22, 3.4, 0x5d4636, 0, 1.7, 0, 6),
          part(new THREE.CylinderGeometry(0.08, 0.12, 2.2, 5), 0x5d4636, 0.7, 3.6, 0, 0, 0, -0.6),
          part(new THREE.CylinderGeometry(0.08, 0.12, 2.2, 5), 0x5d4636, -0.7, 3.6, 0, 0, 0, 0.6),
        ];
        const crown = new THREE.CylinderGeometry(3.4, 2.6, 0.9, 10);
        parts.push(part(crown, 0x5f7f2c, 0, 4.9, 0));
        parts.push(part(new THREE.CylinderGeometry(2.4, 2.0, 0.6, 9), 0x6f8f35, 0.4, 5.4, 0.2));
        return parts;
      });
    },
    baobab: function () {
      return prop("tree:baobab", function () {
        const parts = [cyl(0.9, 1.4, 5.5, 0x8d7a64, 0, 2.75, 0, 9)];
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          const br = new THREE.CylinderGeometry(0.12, 0.25, 2.2, 5);
          br.translate(0, 1.1, 0);
          br.rotateZ(0.9);
          br.rotateY(a);
          parts.push(part(br, 0x8d7a64, 0, 5.3, 0));
          parts.push(blob(0.8, 0x6b8e3a, Math.cos(a) * 1.9, 6.6, -Math.sin(a) * 1.9, 1, 0.6, 1));
        }
        return parts;
      });
    },
    bush: function (hex) {
      return prop("bush:" + hex, function () {
        return [blob(0.9, hex, 0, 0.55, 0, 1.3, 0.75, 1.1), blob(0.6, hex, 0.7, 0.45, 0.3, 1, 0.8, 1)];
      });
    },
    rock: function (hex) {
      return prop("rock:" + hex, function () {
        return [blob(1.2, hex, 0, 0.5, 0, 1.4, 0.8, 1.1), blob(0.7, hex, 1.1, 0.3, 0.5, 1, 0.7, 1)];
      });
    },
  };

  // ------------------------------------------------------------------
  // Horizon backdrop (follows the camera) + clouds + sun
  // ------------------------------------------------------------------
  function buildHorizon(spec, clouds, sun) {
    spec = spec || {};
    const group = new THREE.Group();
    const r = rng(hashStr("horizon:" + (spec.type || "mountains")));
    const parts = [];
    const ring = function (count, dist, fn) {
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + r() * 0.2;
        fn(Math.cos(a) * (dist + r() * 40), Math.sin(a) * (dist + r() * 40), i);
      }
    };
    const type = spec.type || "mountains";
    if (type === "none") {
      // Location draws its own mountains / sky (sun and clouds are still added below).
    } else if (type === "skyline") {
      ring(70, 300, function (x, z) {
        const h = 25 + r() * 80, w = 12 + r() * 20;
        parts.push(box(w, h, w, r() < 0.5 ? spec.color : spec.color2 || spec.color, x, h / 2 - 6, z));
      });
      ring(16, 360, function (x, z) {
        parts.push(blob(60, spec.hill || 0x7a8a99, x, -20, z, 1.6, 0.5, 1.2));
      });
    } else if (type === "hills") {
      [[340, 0.42, spec.far || 0x7f9f8a], [290, 0.5, spec.color]].forEach(function (layer) {
        ring(26, layer[0], function (x, z) {
          parts.push(blob(48 + r() * 30, layer[2], x, -14, z, 1.5, layer[1] + r() * 0.25, 1.2, 1));
        });
      });
    } else if (type === "dunes") {
      ring(30, 300, function (x, z) {
        parts.push(blob(55 + r() * 35, r() < 0.5 ? spec.color : spec.color2 || spec.color, x, -18, z, 1.8, 0.32 + r() * 0.15, 1.2, 1));
      });
      ring(8, 360, function (x, z) {
        const h = 30 + r() * 25;
        parts.push(cyl(28 + r() * 10, 40 + r() * 10, h, spec.mesa || 0xa0522d, x, h / 2 - 6, z, 9));
      });
    } else if (type === "alps") {
      ring(26, 320, function (x, z) {
        const h = 70 + r() * 70, rad = 45 + r() * 30;
        parts.push(cone(rad, h, spec.color, x, h / 2 - 10, z, 7));
        parts.push(cone(rad * 0.42, h * 0.42, spec.cap || 0xf8fafc, x, h * 0.79 - 10, z, 7));
      });
    } else {
      ring(24, 330, function (x, z) {
        const h = 38 + r() * 45;
        parts.push(cone(42 + r() * 30, h, spec.color || 0x64748b, x, h / 2 - 8, z, 6));
      });
    }
    const hzMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true });
    if (parts.length) group.add(new THREE.Mesh(merge(parts), hzMat));

    const orbMat = new THREE.MeshBasicMaterial({ color: (sun && sun.color) || 0xfef3c7, fog: false });
    const orb = new THREE.Mesh(new THREE.SphereGeometry(14, 16, 12), orbMat);
    const sp = (sun && sun.pos) || [160, 170, 180];
    orb.position.set(sp[0], sp[1], sp[2]);
    group.add(orb);

    const cloudMat = new THREE.MeshBasicMaterial({
      color: (clouds && clouds.color) || 0xffffff,
      transparent: true,
      opacity: clouds && clouds.opacity !== undefined ? clouds.opacity : 0.85,
      fog: false,
    });
    const count = clouds && clouds.count !== undefined ? clouds.count : 16;
    if (count > 0) {
      const cl = [];
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + r();
        const rad = 170 + r() * 120;
        const cx = Math.cos(a) * rad, cz = Math.sin(a) * rad, cy = 70 + r() * 40;
        const sx = 1.4 + r() * 1.2;
        for (let k = 0; k < 4; k++) {
          const g = new THREE.IcosahedronGeometry(6 + r() * 5, 1);
          g.scale(sx, 0.55, 1);
          g.translate(cx + (k - 1.5) * 9, cy + r() * 3, cz + r() * 6);
          cl.push(g);
        }
      }
      group.add(new THREE.Mesh(merge(cl), cloudMat));
    }
    return { group: group, orb: orb, orbMat: orbMat, cloudMat: cloudMat, mtnMat: hzMat };
  }

  // ------------------------------------------------------------------
  // Weather: falling snow around the camera (one Points draw call)
  // ------------------------------------------------------------------
  function snowfall(scene, count) {
    const N = count || 1400;
    const BX = 70, BY = 34, BZ = 90;
    const pos = new Float32Array(N * 3);
    const speed = new Float32Array(N);
    const r = rng(7);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (r() - 0.5) * BX;
      pos[i * 3 + 1] = r() * BY;
      pos[i * 3 + 2] = (r() - 0.5) * BZ;
      speed[i] = 1.6 + r() * 1.8;
    }
    const geo = new THREE.BufferGeometry();
    const attr = new THREE.BufferAttribute(pos, 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("position", attr);
    // Soft round flakes (a plain point is a hard square).
    const flake = canvasTexture("flake", 32, 32, function (g, w, h) {
      const grad = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      grad.addColorStop(0, "rgba(255,255,255,1)");
      grad.addColorStop(0.55, "rgba(255,255,255,0.7)");
      grad.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
    }, { repeat: false });
    const mat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.34, map: flake, transparent: true, opacity: 0.9, depthWrite: false });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    scene.add(pts);
    let t = 0;
    return {
      /* Fade the snowfall in/out (0 = none, 1 = full); hidden when ~0. */
      setIntensity: function (v) {
        mat.opacity = 0.9 * Math.max(0, Math.min(1, v));
        pts.visible = mat.opacity > 0.01;
      },
      dispose: function () {
        scene.remove(pts);
        geo.dispose();
        mat.dispose();
      },
      update: function (dt, camera) {
        if (!pts.visible) return;
        t += dt;
        pts.position.set(camera.position.x, camera.position.y - BY * 0.45, camera.position.z);
        for (let i = 0; i < N; i++) {
          let y = pos[i * 3 + 1] - speed[i] * dt;
          if (y < 0) y += BY;
          pos[i * 3 + 1] = y;
          pos[i * 3] += Math.sin(t * 0.8 + i) * 0.004;
        }
        attr.needsUpdate = true;
      },
    };
  }

  // ------------------------------------------------------------------
  // Per-race kit handed to a location's build()
  // ------------------------------------------------------------------
  function makeKit(ctx) {
    const curve = ctx.curve;
    const z = ctx.zones;
    const r = rng(ctx.seed || 1);
    const root = ctx.root;
    const dummy = new THREE.Object3D();

    function zoneAt(s) {
      if (s >= z.bridgeStart && s <= z.bridgeEnd) return "bridge";
      if (s >= z.tunnelStart && s <= z.tunnelEnd) return "tunnel";
      if (s >= z.stadiumStart && s <= ctx.trackLength + 60) return "finale";
      return "open";
    }
    function inZones(s, names, margin) {
      margin = margin || 0;
      return names.some(function (n) {
        if (n === "bridge") return s >= z.bridgeStart - margin && s <= z.bridgeEnd + margin;
        if (n === "tunnel") return s >= z.tunnelStart - margin && s <= z.tunnelEnd + margin;
        if (n === "finale") return s >= z.stadiumStart - margin && s <= ctx.trackLength + 60 + margin;
        return false;
      });
    }

    /* Place an object at (lateral x, distance s), facing along the road. */
    function place(obj, x, s, y, rotY) {
      const wp = curve.toWorld(x, s, y || 0);
      obj.position.set(wp.x, wp.y, wp.z);
      obj.rotation.y = wp.heading + (rotY || 0);
      root.add(obj);
      return obj;
    }

    /* Instanced scatter, chunked every 260 m so off-screen chunks are culled.
     * items: [{x, s, y, rot, scale | sx,sy,sz, color}] */
    function scatter(geo, mat, items) {
      const chunks = new Map();
      items.forEach(function (it) {
        const k = Math.floor(it.s / 260);
        if (!chunks.has(k)) chunks.set(k, []);
        chunks.get(k).push(it);
      });
      chunks.forEach(function (list) {
        const mesh = new THREE.InstancedMesh(geo, mat, list.length);
        const col = new THREE.Color();
        list.forEach(function (it, i) {
          const wp = curve.toWorld(it.x, it.s, it.y || 0);
          dummy.position.set(wp.x, wp.y, wp.z);
          dummy.rotation.set(0, wp.heading + (it.rot || 0), 0);
          const sc = it.scale || 1;
          dummy.scale.set(it.sx || sc, it.sy || sc, it.sz || sc);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          if (it.color !== undefined) mesh.setColorAt(i, col.set(it.color));
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
        root.add(mesh);
      });
    }

    /* Positions along the track on both sides, skipping chosen zones. */
    function along(opts) {
      const out = [];
      const step = opts.step || 30;
      const s0 = opts.from !== undefined ? opts.from : ctx.sStart + 10;
      const s1 = opts.to !== undefined ? opts.to : ctx.sEnd - 20;
      for (let s = s0; s < s1; s += step * (0.8 + r() * 0.4)) {
        if (opts.skip && inZones(s, opts.skip, opts.margin || 0)) continue;
        (opts.sides || [-1, 1]).forEach(function (side) {
          if (opts.chance !== undefined && r() > opts.chance) return;
          const off = opts.offset[0] + r() * (opts.offset[1] - opts.offset[0]);
          out.push({ s: s + (r() - 0.5) * (opts.jitter || 0), x: side * off, side: side });
        });
      }
      return out;
    }

    /* A simple building: textured walls + roof (+ optional gable). */
    function building(spec) {
      const g = new THREE.Group();
      const w = spec.w, d = spec.d, h = spec.h;
      g.add(new THREE.Mesh(wallsGeo(w, h, d, spec.cellW || 3, spec.floorH || 3.2, spec.y0 || 0), spec.facade));
      if (spec.base) {
        // A different ground floor (shops)
        g.add(new THREE.Mesh(wallsGeo(w + 0.02, spec.baseH || 3.6, d + 0.02, spec.baseCellW || 4, spec.baseH || 3.6), spec.base));
      }
      if (spec.gable) {
        const gb = gableGeo(w, d, h, spec.gable, spec.overhang, spec.cellW || 3, spec.floorH || 3.2);
        g.add(new THREE.Mesh(gb.slopes, spec.roof));
        g.add(new THREE.Mesh(gb.gables, spec.facade));
      } else {
        g.add(new THREE.Mesh(roofGeo(w, d, h), spec.roof));
        if (spec.parapet) {
          const t = 0.25, ph = spec.parapet;
          const pm = spec.parapetMat || spec.roof;
          [[w, t, 0, d / 2], [w, t, 0, -d / 2], [t, d, w / 2, 0], [t, d, -w / 2, 0]].forEach(function (p) {
            const m = new THREE.Mesh(new THREE.BoxGeometry(p[0], ph, p[1]), pm);
            m.position.set(p[2], h + ph / 2, p[3]);
            g.add(m);
          });
        }
      }
      return g;
    }

    /* World point from track coordinates. */
    function at(x, s, y) {
      const wp = curve.toWorld(x, s, y || 0);
      return new THREE.Vector3(wp.x, wp.y, wp.z);
    }
    const UP = new THREE.Vector3(0, 1, 0);
    /* A straight member between two track-space points (cables, truss bars). */
    function beam(a, b, radius, hex, seg) {
      const p1 = at(a[0], a[1], a[2]), p2 = at(b[0], b[1], b[2]);
      const dir = new THREE.Vector3().subVectors(p2, p1);
      const len = dir.length();
      const g = new THREE.CylinderGeometry(radius, radius, len, seg || 6, 1, true);
      const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize());
      const m = new THREE.Matrix4().compose(p1.clone().add(p2).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
      g.applyMatrix4(m);
      return tint(g, hex);
    }
    /* Geometry built in local space, placed at track coords (for merging). */
    function placed(geo, x, s, y, rotY) {
      const wp = curve.toWorld(x, s, y || 0);
      geo.rotateY(wp.heading + (rotY || 0));
      geo.translate(wp.x, wp.y, wp.z);
      return geo;
    }
    function addMerged(geos, mat) {
      if (!geos.length) return null;
      const mesh = new THREE.Mesh(merge(geos), mat);
      root.add(mesh);
      return mesh;
    }

    return {
      THREE: THREE,
      curve: curve,
      at: at,
      beam: beam,
      placed: placed,
      addMerged: addMerged,
      scene: ctx.scene,
      lights: ctx.lights || {},
      root: root,
      trackLength: ctx.trackLength,
      zones: z,
      sStart: ctx.sStart,
      sEnd: ctx.sEnd,
      rand: r,
      pick: function (arr) {
        return arr[Math.floor(r() * arr.length)];
      },
      zoneAt: zoneAt,
      inZones: inZones,
      place: place,
      scatter: scatter,
      along: along,
      building: building,
      ribbon: ctx.ribbon, // (sStart, sEnd, step, width, xOffset, yOffset) -> geometry
      // primitives & materials
      box: box, cyl: cyl, cone: cone, blob: blob, part: part, merge: merge, tint: tint, prop: prop,
      wallsGeo: wallsGeo, roofGeo: roofGeo, gableGeo: gableGeo,
      colorMat: colorMat, vcMat: vcMat, lambert: lambert, standard: standard,
      facadeMat: facadeMat, canvasTexture: canvasTexture, groundTexture: groundTexture,
      species: species,
      snowfall: function (count) {
        return snowfall(ctx.scene, count);
      },
      parkedCars: ctx.parkedCars,
    };
  }

  return {
    register: register,
    get: get,
    load: load,
    makeKit: makeKit,
    buildHorizon: buildHorizon,
    groundTexture: groundTexture,
    hashStr: hashStr,
    rng: rng,
  };
})();
