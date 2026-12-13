/* Moving road traffic for Speed Rush.
 *
 * Positions are a pure function of the race items and race time, mirrored
 * exactly by game/track.py:traffic_positions on the server (which drives the
 * bots), so every player and every bot sees each vehicle in the same place:
 *
 *   z(t) = z0 + v * t, but never closer than GAP behind the vehicle ahead in
 *   the same lane (a faster car queues behind a slower one and takes its speed).
 *
 * Rendering: one InstancedMesh per vehicle kind (sedan / van / truck) for the
 * bodies, one for the red tail-light units and one for their glow, updated
 * every frame - nine draw calls for all traffic. Tail lights ignore fog so
 * traffic stays readable at speed and in Europe's mist.
 */
window.Traffic = (function () {
  "use strict";

  const GAP = 10.0;

  /* Updates item.z / item.v in place for every obstacle (keeps item.z0).
   * Lanes are grouped and ordered once per race (cached on the array), so a
   * frame allocates nothing - no garbage-collector hitches at 60 fps. */
  const laneCache = new WeakMap();
  function lanesOf(obstacles) {
    let lanes = laneCache.get(obstacles);
    if (lanes && lanes.n === obstacles.length) return lanes.list;
    const byX = new Map();
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      if (o.z0 === undefined) {
        o.z0 = o.z;
        o.v0 = o.v || 0;
      }
      if (!byX.has(o.x)) byX.set(o.x, []);
      byX.get(o.x).push(o);
    }
    const list = [];
    byX.forEach(function (lane) {
      lane.sort(function (a, b) { return b.z0 - a.z0; }); // front first
      list.push(lane);
    });
    laneCache.set(obstacles, { n: obstacles.length, list: list });
    return list;
  }

  function update(obstacles, t) {
    t = Math.max(0, t || 0);
    const lanes = lanesOf(obstacles);
    for (let l = 0; l < lanes.length; l++) {
      const lane = lanes[l];
      let prevZ = 0, prevV = 0;
      for (let i = 0; i < lane.length; i++) {
        const o = lane[i];
        let v = o.v0;
        let z = o.z0 + v * t;
        if (i > 0 && z > prevZ - GAP) {
          z = prevZ - GAP;
          v = Math.min(v, prevV);
        }
        o.z = z;
        o.v = v;
        prevZ = z;
        prevV = v;
      }
    }
  }

  // ------------------------------------------------------------------
  // Rendering
  // ------------------------------------------------------------------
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
  function boxAt(w, h, d, hex, x, y, z) {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    return tint(g, hex);
  }
  function wheelAt(x, z, r) {
    const g = new THREE.CylinderGeometry(r, r, 0.32, 12);
    g.rotateZ(Math.PI / 2);
    g.translate(x, r, z);
    return tint(g, 0x141414);
  }
  function merge(list) {
    let v = 0, idx = 0;
    list.forEach(function (g) {
      v += g.attributes.position.count;
      idx += g.index.count;
    });
    const pos = new Float32Array(v * 3), nor = new Float32Array(v * 3), col = new Float32Array(v * 3);
    const ind = new Uint16Array(idx);
    let vo = 0, io = 0;
    list.forEach(function (g) {
      pos.set(g.attributes.position.array, vo * 3);
      nor.set(g.attributes.normal.array, vo * 3);
      col.set(g.attributes.color.array, vo * 3);
      for (let i = 0; i < g.index.count; i++) ind[io++] = g.index.getX(i) + vo;
      vo += g.attributes.position.count;
      g.dispose();
    });
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    out.setAttribute("color", new THREE.BufferAttribute(col, 3));
    out.setIndex(new THREE.BufferAttribute(ind, 1));
    return out;
  }

  // White body parts get the vehicle colour (instanceColor multiplies);
  // dark parts (glass, tyres, trim) stay dark.
  const BODY = 0xffffff, GLASS = 0x1b2430, TRIM = 0x22262c, CHROME = 0xb8bec6;
  const KINDS = {
    sedan: {
      body: function () {
        return [
          boxAt(1.9, 0.62, 4.5, BODY, 0, 0.62, 0),
          boxAt(1.62, 0.6, 2.3, GLASS, 0, 1.22, -0.25),
          boxAt(1.56, 0.08, 2.0, BODY, 0, 1.55, -0.3),
          boxAt(1.94, 0.22, 0.2, TRIM, 0, 0.42, 2.25),
          boxAt(1.94, 0.22, 0.2, TRIM, 0, 0.42, -2.25),
          wheelAt(-0.86, 1.4, 0.34), wheelAt(0.86, 1.4, 0.34), wheelAt(-0.86, -1.4, 0.34), wheelAt(0.86, -1.4, 0.34),
        ];
      },
      tail: { y: 0.78, z: -2.27, x: 0.66, w: 0.42, h: 0.16 },
      glow: { y: 0.78, z: -2.35, w: 2.6, h: 1.0 },
    },
    van: {
      body: function () {
        return [
          boxAt(2.0, 1.75, 5.0, BODY, 0, 1.25, -0.1),
          boxAt(1.9, 0.62, 0.1, GLASS, 0, 1.6, 2.4),
          boxAt(2.04, 0.55, 3.2, GLASS, 0, 1.6, 0.7),
          boxAt(2.04, 0.25, 0.22, TRIM, 0, 0.45, 2.42),
          boxAt(2.04, 0.25, 0.22, TRIM, 0, 0.45, -2.62),
          wheelAt(-0.9, 1.6, 0.36), wheelAt(0.9, 1.6, 0.36), wheelAt(-0.9, -1.7, 0.36), wheelAt(0.9, -1.7, 0.36),
        ];
      },
      tail: { y: 1.0, z: -2.62, x: 0.84, w: 0.26, h: 0.42 },
      glow: { y: 1.0, z: -2.7, w: 2.8, h: 1.3 },
    },
    truck: {
      body: function () {
        return [
          boxAt(2.3, 2.5, 4.6, BODY, 0, 1.85, -1.0),            // box body
          boxAt(2.1, 1.7, 1.8, BODY, 0, 1.35, 2.3),            // cab
          boxAt(1.95, 0.7, 0.1, GLASS, 0, 1.7, 3.21),
          boxAt(2.3, 0.3, 0.25, CHROME, 0, 0.5, -3.35),
          boxAt(2.12, 0.3, 0.25, TRIM, 0, 0.5, 3.25),
          wheelAt(-0.98, 2.4, 0.45), wheelAt(0.98, 2.4, 0.45), wheelAt(-0.98, -2.2, 0.45), wheelAt(0.98, -2.2, 0.45),
        ];
      },
      tail: { y: 0.85, z: -3.32, x: 0.88, w: 0.34, h: 0.3 },
      glow: { y: 0.95, z: -3.4, w: 3.0, h: 1.4 },
    },
  };

  let glowTex = null;
  function glowTexture() {
    if (glowTex) return glowTex;
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 64;
    const g = c.getContext("2d");
    [-1, 1].forEach(function (s) {
      const cx = 64 + s * 36;
      const grad = g.createRadialGradient(cx, 32, 1, cx, 32, 30);
      grad.addColorStop(0, "rgba(255,60,50,1)");
      grad.addColorStop(0.35, "rgba(255,20,20,0.55)");
      grad.addColorStop(1, "rgba(255,0,0,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 64);
    });
    glowTex = new THREE.CanvasTexture(c);
    glowTex.userData.shared = true;
    return glowTex;
  }

  /* Creates the traffic renderer for one race scene. */
  function createRenderer(scene, curve, obstacles) {
    const groups = {};
    obstacles.forEach(function (o) {
      const k = KINDS[o.kind] ? o.kind : "sedan";
      (groups[k] = groups[k] || []).push(o);
    });
    const bodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2020, fog: false });
    const glowMat = new THREE.MeshBasicMaterial({
      map: glowTexture(), transparent: true, opacity: 0.9, depthWrite: false,
      blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide,
    });
    const sets = [];
    Object.keys(groups).forEach(function (k) {
      const spec = KINDS[k];
      const list = groups[k];
      const body = new THREE.InstancedMesh(merge(spec.body()), bodyMat, list.length);
      const t = spec.tail;
      const tailGeo = merge([boxAt(t.w, t.h, 0.06, 0xffffff, -t.x, t.y, t.z), boxAt(t.w, t.h, 0.06, 0xffffff, t.x, t.y, t.z)]);
      const tail = new THREE.InstancedMesh(tailGeo, tailMat, list.length);
      const gl = spec.glow;
      const glowGeo = new THREE.PlaneGeometry(gl.w, gl.h);
      glowGeo.translate(0, gl.y, gl.z);
      const glow = new THREE.InstancedMesh(glowGeo, glowMat, list.length);
      const col = new THREE.Color();
      list.forEach(function (o, i) {
        body.setColorAt(i, col.set(o.color || "#cbd5e1"));
      });
      [body, tail, glow].forEach(function (m) {
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.frustumCulled = false; // instances move every frame
        scene.add(m);
      });
      sets.push({ list: list, meshes: [body, tail, glow] });
    });

    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const one = new THREE.Vector3(1, 1, 1);
    const wp = { x: 0, y: 0, z: 0, heading: 0 };
    const pose = curve.poseInto
      ? function (x, z) { return curve.poseInto(x, z, wp); }
      : function (x, z) { return curve.toWorld(x, z, 0); };
    function render() {
      for (let s = 0; s < sets.length; s++) {
        const set = sets[s];
        for (let i = 0; i < set.list.length; i++) {
          const o = set.list[i];
          const p = pose(o.x, o.z);
          pos.set(p.x, p.y, p.z);
          q.setFromAxisAngle(up, p.heading);
          m4.compose(pos, q, one);
          for (let k = 0; k < set.meshes.length; k++) set.meshes[k].setMatrixAt(i, m4);
        }
        for (let k = 0; k < set.meshes.length; k++) set.meshes[k].instanceMatrix.needsUpdate = true;
      }
    }
    render();
    return { render: render };
  }

  return { update: update, createRenderer: createRenderer, GAP: GAP };
})();
