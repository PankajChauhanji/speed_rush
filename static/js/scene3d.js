/* Three.js 3D Studio-Grade Arcade Renderer for ToyRush 3D.
 *
 * Features:
 * - Shared CarModels (Apex Roadster & Formula Racer open-top designs + decals + animated driver)
 * - Dynamic Full Day Cycle ("cycle": Morning -> Sunny Day -> Golden Sunset -> Neon Night)
 *   plus static Day / Sunset / Night themes + auto-headlights at dusk/night & inside tunnels
 * - 4 Track Zones: City Avenue -> Suspension Bridge over Water -> Neon Tunnel -> Stadium Finale
 * - Pooled tire skid marks, particles, finish confetti burst, and curve-following chase camera
 */
window.RaceScene3D = (function () {
  "use strict";

  const PRESET_THEMES = {
    morning: {
      sky: new THREE.Color(0xfda4af),
      fog: new THREE.Color(0xfde68a),
      hemiSky: new THREE.Color(0xfff1f2),
      hemiGround: new THREE.Color(0x4d7c0f),
      hemiInt: 0.95,
      sunColor: new THREE.Color(0xfef08a),
      sunInt: 1.1,
      grass: new THREE.Color(0x4ade80),
      nightFactor: 0.0,
    },
    day: {
      sky: new THREE.Color(0x38bdf8),
      fog: new THREE.Color(0xbae6fd),
      hemiSky: new THREE.Color(0xf0f9ff),
      hemiGround: new THREE.Color(0x3f6212),
      hemiInt: 1.05,
      sunColor: new THREE.Color(0xfffbeb),
      sunInt: 1.25,
      grass: new THREE.Color(0x4ade80),
      nightFactor: 0.0,
    },
    sunset: {
      sky: new THREE.Color(0xf97316),
      fog: new THREE.Color(0xfdba74),
      hemiSky: new THREE.Color(0xffedd5),
      hemiGround: new THREE.Color(0x431407),
      hemiInt: 0.88,
      sunColor: new THREE.Color(0xfde047),
      sunInt: 1.25,
      grass: new THREE.Color(0x65a30d),
      nightFactor: 0.35,
    },
    night: {
      sky: new THREE.Color(0x090d1a),
      fog: new THREE.Color(0x0f172a),
      hemiSky: new THREE.Color(0x334155),
      hemiGround: new THREE.Color(0x090d16),
      hemiInt: 0.68,
      sunColor: new THREE.Color(0x93c5fd),
      sunInt: 0.55,
      grass: new THREE.Color(0x14532d),
      nightFactor: 1.0,
    },
  };

  function makeAsphaltTexture(repeatV) {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#293241";
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2400; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const v = 34 + Math.floor(Math.random() * 26);
      ctx.fillStyle = "rgb(" + v + "," + (v + 6) + "," + (v + 15) + ")";
      ctx.fillRect(x, y, 2, 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, repeatV);
    return tex;
  }

  function makeCurbTexture(repeatV) {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 128;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 64, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, repeatV);
    return tex;
  }

  function makeChevronTexture(turnLeft) {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#facc15";
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    if (turnLeft) {
      ctx.moveTo(86, 16);
      ctx.lineTo(36, 64);
      ctx.lineTo(86, 112);
      ctx.lineTo(106, 92);
      ctx.lineTo(76, 64);
      ctx.lineTo(106, 36);
    } else {
      ctx.moveTo(42, 16);
      ctx.lineTo(92, 64);
      ctx.lineTo(42, 112);
      ctx.lineTo(22, 92);
      ctx.lineTo(52, 64);
      ctx.lineTo(22, 36);
    }
    ctx.closePath();
    ctx.fill();
    return new THREE.CanvasTexture(c);
  }

  function makeCheckeredTexture() {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext("2d");
    const sz = 16;
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 16; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? "#ffffff" : "#0f172a";
        ctx.fillRect(x * sz, y * sz, sz, sz);
      }
    }
    return new THREE.CanvasTexture(c);
  }

  function makeBannerTexture(text, bgColor) {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext("2d");
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, 512, 128);
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 3; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? "#ffffff" : "#0f172a";
        ctx.fillRect(x * 16, y * 16, 16, 16);
        ctx.fillRect(512 - (x + 1) * 16, y * 16, 16, 16);
      }
    }
    ctx.font = "bold 66px Fredoka, Inter, sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 256, 66);
    return new THREE.CanvasTexture(c);
  }

  function makeBuildingTexture(facadeHex, isNight) {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 256;
    const ctx = c.getContext("2d");
    ctx.fillStyle = isNight ? "#1e293b" : facadeHex;
    ctx.fillRect(0, 0, 128, 256);
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 4; col++) {
        const lit = isNight ? ((row * 5 + col * 3) % 3 !== 0) : ((row * 7 + col * 3) % 4 === 0);
        ctx.fillStyle = lit ? "#fde047" : "#0f172a";
        ctx.fillRect(12 + col * 28, 14 + row * 30, 18, 18);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  function makeFuelLabelTexture() {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#dc2626";
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = "#facc15";
    ctx.beginPath();
    ctx.roundRect(14, 24, 100, 80, 14);
    ctx.fill();
    ctx.font = "bold 36px Inter, sans-serif";
    ctx.fillStyle = "#991b1b";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("FUEL", 64, 65);
    return new THREE.CanvasTexture(c);
  }

  const sharedFuelTex = makeFuelLabelTexture();
  const sharedChevronLeftTex = makeChevronTexture(true);
  const sharedChevronRightTex = makeChevronTexture(false);

  function buildCurvedRibbon(sStart, sEnd, step, width, xOffset, yOffset, curve) {
    const segs = Math.max(2, Math.ceil((sEnd - sStart) / step));
    const positions = new Float32Array((segs + 1) * 2 * 3);
    const uvs = new Float32Array((segs + 1) * 2 * 2);
    const indices = [];

    const halfW = width / 2;
    let pIdx = 0;
    let uIdx = 0;
    for (let i = 0; i <= segs; i++) {
      const s = Math.min(sEnd, sStart + i * step);
      const st = curve.sample(s);
      const mx = st.cx + st.lx * xOffset;
      const my = st.cy + yOffset;
      const mz = st.cz + st.lz * xOffset;
      const vCoord = i / segs;

      positions[pIdx++] = mx - st.lx * halfW;
      positions[pIdx++] = my;
      positions[pIdx++] = mz - st.lz * halfW;

      positions[pIdx++] = mx + st.lx * halfW;
      positions[pIdx++] = my;
      positions[pIdx++] = mz + st.lz * halfW;

      uvs[uIdx++] = 0;
      uvs[uIdx++] = vCoord;
      uvs[uIdx++] = 1;
      uvs[uIdx++] = vCoord;

      if (i < segs) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, c, b, b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function createFuelCan() {
    const g = new THREE.Group();
    const redMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0x550a0a,
      roughness: 0.28,
      metalness: 0.15,
    });
    const labelMat = new THREE.MeshStandardMaterial({
      map: sharedFuelTex,
      emissive: 0x3b0808,
      roughness: 0.35,
    });
    const capMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0x713f12,
      roughness: 0.3,
    });

    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.42, 24),
      new THREE.MeshBasicMaterial({ color: 0xf87171, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.07;
    g.add(halo);

    const can = new THREE.Group();
    const tank = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.55, 0.72), [
      redMat, redMat, redMat, redMat, labelMat, labelMat,
    ]);
    tank.position.y = 1.05;
    can.add(tank);

    const handleTop = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.16, 0.22), redMat);
    handleTop.position.set(-0.18, 2.02, 0);
    can.add(handleTop);
    [-0.50, 0.14].forEach(function (hx) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.26, 0.22), redMat);
      post.position.set(hx, 1.9, 0);
      can.add(post);
    });

    const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.42, 12), redMat);
    spout.position.set(0.45, 1.96, 0);
    spout.rotation.z = -0.35;
    can.add(spout);

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.18, 12), capMat);
    cap.position.set(0.53, 2.16, 0);
    cap.rotation.z = -0.35;
    can.add(cap);

    g.add(can);
    g.userData = { spinner: can };
    return g;
  }

  function createSpeedBooster() {
    const g = new THREE.Group();
    const pad = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1.42, 24),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.07;
    g.add(pad);

    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 0.85, 0.08, 20),
      new THREE.MeshBasicMaterial({ color: 0x0284c7, transparent: true, opacity: 0.75 })
    );
    disc.position.y = 0.05;
    g.add(disc);

    const spinner = new THREE.Group();
    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.75, 0),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        roughness: 0.15,
        metalness: 0.4,
      })
    );
    crystal.scale.set(0.85, 1.35, 0.85);
    crystal.position.y = 1.35;
    spinner.add(crystal);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.92, 0.08, 8, 20),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    ring.position.y = 1.35;
    ring.rotation.x = Math.PI / 3;
    spinner.add(ring);

    g.add(spinner);
    g.userData = { spinner: spinner };
    return g;
  }

  function createStandingVehicle(colorHex, kind, hazardList, shadowMat) {
    const g = new THREE.Group();
    const isTruck = kind === "van";
    const bodyMat = new THREE.MeshStandardMaterial({
      color: isTruck ? 0xf1f5f9 : (colorHex || 0x94a3b8),
      roughness: 0.48,
      metalness: 0.12,
    });
    const cabMat = new THREE.MeshStandardMaterial({
      color: isTruck ? 0x475569 : (colorHex || 0x64748b),
      roughness: 0.4,
    });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.18, metalness: 0.5 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });

    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 6.2), shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    g.add(shadow);

    if (isTruck) {
      const cargo = new THREE.Mesh(new THREE.BoxGeometry(2.55, 2.25, 3.85), bodyMat);
      cargo.position.set(0, 1.62, -0.65);
      g.add(cargo);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.55, 1.65), cabMat);
      cab.position.set(0, 1.25, 1.95);
      g.add(cab);
      const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.72, 0.12), glassMat);
      windshield.position.set(0, 1.52, 2.76);
      g.add(windshield);
      const rearStripe = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.34, 0.08), stripeMat);
      rearStripe.position.set(0, 1.15, -2.59);
      g.add(rearStripe);
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.28, 0.24), trimMat);
      bumper.position.set(0, 0.42, -2.58);
      g.add(bumper);
    } else {
      const lower = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.96, 4.9), bodyMat);
      lower.position.set(0, 0.90, 0);
      g.add(lower);
      const upper = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.86, 2.95), bodyMat);
      upper.position.set(0, 1.75, -0.25);
      g.add(upper);
      const glass = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.56, 2.65), glassMat);
      glass.position.set(0, 1.72, -0.22);
      g.add(glass);
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.46, 0.26, 0.25), trimMat);
      bumper.position.set(0, 0.44, -2.48);
      g.add(bumper);
      const rearStripe = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.22, 0.08), stripeMat);
      rearStripe.position.set(0, 0.85, -2.47);
      g.add(rearStripe);
    }

    const rearZ = isTruck ? -2.60 : -2.48;
    [-0.86, 0.86].forEach(function (hx) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
      const hz = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.1), mat);
      hz.position.set(hx, 0.72, rearZ);
      g.add(hz);
      if (hazardList) hazardList.push(mat);
    });

    const wheelGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.38, 12);
    wheelGeo.rotateZ(Math.PI / 2);
    [
      [-1.22, 0.48, 1.55],
      [1.22, 0.48, 1.55],
      [-1.22, 0.48, -1.55],
      [1.22, 0.48, -1.55],
    ].forEach(function (pos) {
      const w = new THREE.Mesh(wheelGeo, trimMat);
      w.position.set(pos[0], pos[1], pos[2]);
      g.add(w);
    });

    return g;
  }

  function createGantry(sPos, text, bannerColor, checkTex, curve) {
    const g = new THREE.Group();
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
    [-8.8, 8.8].forEach(function (px) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.95, 7.4, 0.95), pillarMat);
      pillar.position.set(px, 3.7, 0);
      g.add(pillar);
    });
    const bannerTex = makeBannerTexture(text, bannerColor);
    const beamMat = new THREE.MeshBasicMaterial({ map: bannerTex });
    const sideMat = new THREE.MeshStandardMaterial({ color: bannerColor });
    const beam = new THREE.Mesh(
      new THREE.BoxGeometry(18.5, 2.0, 0.95),
      [sideMat, sideMat, sideMat, sideMat, beamMat, beamMat]
    );
    beam.position.set(0, 6.5, 0);
    g.add(beam);

    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(14.4, 2.6),
      new THREE.MeshBasicMaterial({ map: checkTex })
    );
    strip.rotation.x = -Math.PI / 2;
    strip.position.y = 0.05;
    g.add(strip);

    const wp = curve.toWorld(0, sPos, 0);
    g.position.set(wp.x, wp.y, wp.z);
    g.rotation.y = wp.heading;
    return g;
  }

  function createStartGridBox(localX, sPos, curve) {
    const g = new THREE.Group();
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.88 });
    const front = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.22), lineMat);
    front.rotation.x = -Math.PI / 2;
    front.position.set(0, 0.05, 2.25);
    g.add(front);
    [-1.22, 1.22].forEach(function (sx) {
      const side = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 1.5), lineMat);
      side.rotation.x = -Math.PI / 2;
      side.position.set(sx, 0.05, 1.55);
      g.add(side);
    });
    const wp = curve.toWorld(localX, sPos, 0);
    g.position.set(wp.x, wp.y, wp.z);
    g.rotation.y = wp.heading;
    return g;
  }

  function createHorizonBackdrop() {
    const backdrop = new THREE.Group();

    const orbMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, fog: false });
    const orb = new THREE.Mesh(new THREE.SphereGeometry(16, 16, 12), orbMat);
    orb.position.set(160, 180, 180);
    backdrop.add(orb);

    const mtnMat = new THREE.MeshBasicMaterial({ color: 0x64748b, fog: true });
    for (let i = 0; i < 24; i++) {
      const angle = (i / 24) * Math.PI * 2;
      const dist = 330 + (i % 3) * 28;
      const h = 38 + ((i * 19) % 45);
      const r = 42 + ((i * 11) % 30);
      const peak = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6), mtnMat);
      peak.position.set(Math.cos(angle) * dist, h / 2 - 8, Math.sin(angle) * dist);
      backdrop.add(peak);
    }

    const cloudMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.82,
      fog: false,
    });
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * Math.PI * 2 + 0.2;
      const rad = 180 + (i % 4) * 45;
      const cg = new THREE.Group();
      const p1 = new THREE.Mesh(new THREE.DodecahedronGeometry(9, 0), cloudMat);
      const p2 = new THREE.Mesh(new THREE.DodecahedronGeometry(7, 0), cloudMat);
      p2.position.set(8, -1.5, 2);
      const p3 = new THREE.Mesh(new THREE.DodecahedronGeometry(6.5, 0), cloudMat);
      p3.position.set(-7.5, -2, -1);
      cg.add(p1, p2, p3);
      cg.scale.set(1.6, 0.72, 1.0);
      cg.position.set(Math.cos(ang) * rad, 65 + (i % 3) * 18, Math.sin(ang) * rad);
      backdrop.add(cg);
    }

    return { group: backdrop, orb, orbMat, mtnMat, cloudMat };
  }

  function createParticlePool(scene) {
    const MAX = 200;
    const pool = [];
    const geo = new THREE.BoxGeometry(0.32, 0.32, 0.32);
    for (let i = 0; i < MAX; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      scene.add(mesh);
      pool.push({ mesh, mat, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.5 });
    }
    let cursor = 0;

    function spawn(x, y, z, colorHex, count, spread, upVel, maxLife) {
      for (let i = 0; i < count; i++) {
        const p = pool[cursor];
        cursor = (cursor + 1) % MAX;
        p.mesh.position.set(
          x + (Math.random() - 0.5) * 0.8,
          y + Math.random() * 0.4,
          z + (Math.random() - 0.5) * 0.8
        );
        p.vx = (Math.random() - 0.5) * (spread || 5);
        p.vy = (upVel || 3) + Math.random() * 3.5;
        p.vz = (Math.random() - 0.5) * (spread || 5);
        p.life = maxLife || 0.55;
        p.maxLife = p.life;
        p.mat.color.setHex(colorHex);
        p.mat.opacity = 0.92;
        p.mesh.scale.set(1, 1, 1);
        p.mesh.visible = true;
      }
    }

    function update(dt) {
      for (let i = 0; i < MAX; i++) {
        const p = pool[i];
        if (p.life <= 0) continue;
        p.life -= dt;
        if (p.life <= 0) {
          p.mesh.visible = false;
          continue;
        }
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        p.vy -= 9.5 * dt;
        const t = p.life / p.maxLife;
        p.mat.opacity = t * 0.9;
        const sc = 0.4 + (1 - t) * 1.1;
        p.mesh.scale.set(sc, sc, sc);
      }
    }

    return { spawn, update };
  }

  function createSkidPool(scene) {
    const MAX = 160;
    const pool = [];
    const geo = new THREE.PlaneGeometry(0.32, 1.35);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x090d16,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < MAX; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      scene.add(m);
      pool.push(m);
    }
    let cursor = 0;

    function lay(curve, localX, sPos) {
      [-0.85, 0.85].forEach(function (wheelOffset) {
        const m = pool[cursor];
        cursor = (cursor + 1) % MAX;
        const wp = curve.toWorld(localX + wheelOffset, sPos - 1.15, 0.035);
        m.position.set(wp.x, wp.y, wp.z);
        m.rotation.set(0, wp.heading, 0);
        m.rotateX(-Math.PI / 2);
        m.visible = true;
      });
    }

    return { lay };
  }

  // ---------- Main Scene Builder ----------
  function create(mountEl, trackLength, trackCurve, timeTheme, items, grid, localUserId) {
    mountEl.innerHTML = "";

    const isCycle = timeTheme === "cycle";
    const initialTheme = isCycle ? PRESET_THEMES.morning : (PRESET_THEMES[timeTheme] || PRESET_THEMES.day);
    const curve = trackCurve;

    // Track zone boundaries (distinct visual landmarks across the race!)
    const bridgeStart = trackLength * 0.35;
    const bridgeEnd = trackLength * 0.60;
    const tunnelStart = trackLength * 0.62;
    const tunnelEnd = trackLength * 0.78;
    const stadiumStart = trackLength * 0.80;

    const sStart = -80;
    const sEnd = trackLength + 900;
    const totalLen = sEnd - sStart;
    const ribbonStep = 6;

    const scene = new THREE.Scene();
    scene.background = initialTheme.sky.clone();
    scene.fog = new THREE.Fog(initialTheme.fog.clone(), 160, 410);

    const camera = new THREE.PerspectiveCamera(
      62,
      mountEl.clientWidth / Math.max(1, mountEl.clientHeight),
      0.5,
      500
    );

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(mountEl.clientWidth, mountEl.clientHeight);
    mountEl.appendChild(renderer.domElement);

    const hemiLight = new THREE.HemisphereLight(
      initialTheme.hemiSky.clone(),
      initialTheme.hemiGround.clone(),
      initialTheme.hemiInt
    );
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(initialTheme.sunColor.clone(), initialTheme.sunInt);
    sunLight.position.set(55, 85, 60);
    scene.add(sunLight);

    const horizon = createHorizonBackdrop();
    scene.add(horizon.group);

    // Terrain ribbon (grass)
    const groundMat = new THREE.MeshLambertMaterial({ color: initialTheme.grass.clone(), side: THREE.DoubleSide });
    scene.add(new THREE.Mesh(buildCurvedRibbon(sStart, sEnd, 14, 380, 0, -0.22, curve), groundMat));

    // Shimmering Water Zone under Suspension Bridge (35% -> 60%)
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      roughness: 0.18,
      metalness: 0.35,
      side: THREE.DoubleSide,
    });
    scene.add(new THREE.Mesh(buildCurvedRibbon(bridgeStart, bridgeEnd, 12, 340, 0, -0.09, curve), waterMat));

    // Sidewalks / bridge deck edges
    const sidewalkMat = new THREE.MeshLambertMaterial({ color: 0x94a3b8, side: THREE.DoubleSide });
    [-11.8, 11.8].forEach(function (sx) {
      scene.add(new THREE.Mesh(buildCurvedRibbon(sStart, sEnd, ribbonStep, 7.2, sx, -0.02, curve), sidewalkMat));
    });

    // Curved 4-lane textured asphalt highway
    scene.add(
      new THREE.Mesh(
        buildCurvedRibbon(sStart, sEnd, ribbonStep, 15.0, 0, 0.0, curve),
        new THREE.MeshStandardMaterial({
          map: makeAsphaltTexture(Math.round(totalLen / 18)),
          roughness: 0.92,
          side: THREE.DoubleSide,
        })
      )
    );

    // Red/White racing curbs
    const curbMat = new THREE.MeshLambertMaterial({
      map: makeCurbTexture(Math.round(totalLen / 14)),
      side: THREE.DoubleSide,
    });
    [-7.75, 7.75].forEach(function (cx) {
      scene.add(new THREE.Mesh(buildCurvedRibbon(sStart, sEnd, ribbonStep, 0.72, cx, 0.06, curve), curbMat));
    });

    // Dashed lane dividers
    const dashStep = 14;
    const dashCount = Math.floor(totalLen / dashStep);
    const dashMesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.22, 5.5),
      new THREE.MeshBasicMaterial({ color: 0xf8fafc, side: THREE.DoubleSide }),
      dashCount * 3
    );
    const dummy = new THREE.Object3D();
    let di = 0;
    [-3.5, 0, 3.5].forEach(function (lx) {
      for (let i = 0; i < dashCount; i++) {
        const s = sStart + 10 + i * dashStep;
        const wp = curve.toWorld(lx, s, 0.04);
        dummy.position.set(wp.x, wp.y, wp.z);
        dummy.rotation.set(0, wp.heading, 0);
        dummy.rotateX(-Math.PI / 2);
        dummy.updateMatrix();
        dashMesh.setMatrixAt(di++, dummy.matrix);
      }
    });
    dashMesh.instanceMatrix.needsUpdate = true;
    scene.add(dashMesh);

    // ---- ZONE LANDMARKS ----
    // 1. Suspension Bridge Towers (35% -> 60%)
    const bridgeSteelMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4, metalness: 0.45 });
    const bridgeBeamMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });
    for (let s = bridgeStart + 40; s < bridgeEnd - 30; s += 140) {
      const wp = curve.toWorld(0, s, 0);
      const tower = new THREE.Group();
      [-10.2, 10.2].forEach(function (px) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(1.5, 22, 1.5), bridgeSteelMat);
        col.position.set(px, 11, 0);
        tower.add(col);
      });
      const crossTop = new THREE.Mesh(new THREE.BoxGeometry(22.0, 1.6, 1.4), bridgeSteelMat);
      crossTop.position.set(0, 19.5, 0);
      tower.add(crossTop);
      const crossMid = new THREE.Mesh(new THREE.BoxGeometry(22.0, 1.1, 1.1), bridgeBeamMat);
      crossMid.position.set(0, 11.5, 0);
      tower.add(crossMid);
      tower.position.set(wp.x, wp.y, wp.z);
      tower.rotation.y = wp.heading;
      scene.add(tower);
    }

    // 2. Neon Highway Tunnel (62% -> 78%)
    const tunnelWallMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });
    const tunnelNeonCyan = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
    const tunnelNeonAmber = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    for (let s = tunnelStart; s < tunnelEnd; s += 16) {
      const wp = curve.toWorld(0, s, 0);
      const rib = new THREE.Group();
      [-9.2, 9.2].forEach(function (wx) {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(1.2, 8.2, 16.5), tunnelWallMat);
        wall.position.set(wx, 4.1, 0);
        rib.add(wall);
      });
      const roof = new THREE.Mesh(new THREE.BoxGeometry(19.6, 1.2, 16.5), tunnelWallMat);
      roof.position.set(0, 8.2, 0);
      rib.add(roof);
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(14.5, 0.25, 1.4),
        (Math.floor(s / 16) % 2 === 0) ? tunnelNeonCyan : tunnelNeonAmber
      );
      strip.position.set(0, 7.5, 0);
      rib.add(strip);
      rib.position.set(wp.x, wp.y, wp.z);
      rib.rotation.y = wp.heading;
      scene.add(rib);
    }

    // 3. Stadium Grandstands near Finish (80% -> 100%)
    const standMat = new THREE.MeshLambertMaterial({ color: 0x334155 });
    const roofStandMat = new THREE.MeshLambertMaterial({ color: 0xef4444 });
    for (let s = stadiumStart; s < trackLength + 60; s += 75) {
      [-1, 1].forEach(function (side) {
        const wp = curve.toWorld(side * 20, s, 0);
        const st = new THREE.Group();
        const tier1 = new THREE.Mesh(new THREE.BoxGeometry(8, 3, 46), standMat);
        tier1.position.set(0, 1.5, 0);
        st.add(tier1);
        const tier2 = new THREE.Mesh(new THREE.BoxGeometry(6, 5.5, 46), standMat);
        tier2.position.set(side * 2, 4.2, 0);
        st.add(tier2);
        const canopy = new THREE.Mesh(new THREE.BoxGeometry(10, 0.6, 48), roofStandMat);
        canopy.position.set(0, 9.5, 0);
        st.add(canopy);
        st.position.set(wp.x, wp.y, wp.z);
        st.rotation.y = wp.heading;
        scene.add(st);
      });
    }

    // Outer-Curve Yellow/Black Chevron Turn Warning Signs
    const signPostMat = new THREE.MeshLambertMaterial({ color: 0x334155 });
    const leftChevMat = new THREE.MeshBasicMaterial({ map: sharedChevronLeftTex, side: THREE.DoubleSide });
    const rightChevMat = new THREE.MeshBasicMaterial({ map: sharedChevronRightTex, side: THREE.DoubleSide });
    const postGeo = new THREE.CylinderGeometry(0.08, 0.08, 2.2, 6);
    const boardGeo = new THREE.PlaneGeometry(1.65, 1.65);

    for (let s = 100; s < sEnd - 80; s += 26) {
      if (s >= tunnelStart && s <= tunnelEnd) continue;
      const st = curve.sample(s);
      if (Math.abs(st.curvature) > 0.0038) {
        const turningLeft = st.curvature > 0;
        const wp = curve.toWorld(turningLeft ? -8.6 : 8.6, s, 0);
        const sg = new THREE.Group();
        const post = new THREE.Mesh(postGeo, signPostMat);
        post.position.y = 1.1;
        sg.add(post);
        const board = new THREE.Mesh(boardGeo, turningLeft ? leftChevMat : rightChevMat);
        board.position.set(0, 2.15, 0);
        board.rotation.y = Math.PI;
        sg.add(board);
        sg.position.set(wp.x, wp.y, wp.z);
        sg.rotation.y = wp.heading;
        scene.add(sg);
      }
    }

    // City Buildings (placed outside Bridge / Tunnel / Stadium zones)
    const palettes = ["#e2e8f0", "#fde68a", "#bfdbfe", "#fecaca"];
    const bldgStep = 50;
    const bldgSlots = Math.floor(totalLen / bldgStep);
    const nightBuild = timeTheme === "night" || isCycle;
    palettes.forEach(function (hex, pIdx) {
      const tex = makeBuildingTexture(hex, nightBuild);
      const bMat = new THREE.MeshLambertMaterial({ map: tex });
      const bGeo = new THREE.BoxGeometry(1, 1, 1);
      const instances = [];
      for (let i = 0; i < bldgSlots; i++) {
        const bs = sStart + 20 + i * bldgStep + ((i * 9) % 12);
        if ((bs >= bridgeStart && bs <= bridgeEnd) || (bs >= tunnelStart && bs <= tunnelEnd) || (bs >= stadiumStart && bs <= trackLength + 60)) {
          continue;
        }
        [-1, 1].forEach(function (side) {
          const hash = (i * 13 + (side > 0 ? 5 : 2)) % 4;
          if (hash !== pIdx) return;
          const w = 10 + ((i * 7 + pIdx * 3) % 8);
          const h = 14 + ((i * 11 + pIdx * 5) % 24);
          const d = 14 + ((i * 5) % 10);
          const wp = curve.toWorld(side * (23 + w / 2 + ((i * 3) % 5)), bs, h / 2 - 1.5);
          instances.push({ x: wp.x, y: wp.y, z: wp.z, sx: w, sy: h, sz: d, ry: wp.heading });
        });
      }
      if (instances.length === 0) return;
      const im = new THREE.InstancedMesh(bGeo, bMat, instances.length);
      instances.forEach(function (it, idx) {
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, it.ry, 0);
        dummy.scale.set(it.sx, it.sy, it.sz);
        dummy.updateMatrix();
        im.setMatrixAt(idx, dummy.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
      scene.add(im);
    });
    dummy.scale.set(1, 1, 1);

    // Multi-tiered lush trees (skip bridge & tunnel)
    const treeStep = 30;
    const treePositions = [];
    for (let s = sStart + 15; s < sEnd; s += treeStep) {
      if ((s >= bridgeStart && s <= bridgeEnd) || (s >= tunnelStart && s <= tunnelEnd)) continue;
      treePositions.push(s);
    }
    const trunkMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.28, 0.42, 2.8, 7),
      new THREE.MeshLambertMaterial({ color: 0x78350f }),
      treePositions.length * 2
    );
    const crownLow = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(1.95, 0),
      new THREE.MeshLambertMaterial({ color: 0x15803d }),
      treePositions.length * 2
    );
    const crownTop = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(1.4, 0),
      new THREE.MeshLambertMaterial({ color: 0x22c55e }),
      treePositions.length * 2
    );
    let ti = 0;
    treePositions.forEach(function (ts, i) {
      [-1, 1].forEach(function (side) {
        const sc = 0.85 + ((i * 3) % 4) * 0.12;
        const wp = curve.toWorld(side * (16.8 + ((i * 5) % 3)), ts, 0);
        dummy.position.set(wp.x, wp.y + 1.4 * sc, wp.z);
        dummy.scale.set(sc, sc, sc);
        dummy.rotation.set(0, i * 0.7, 0);
        dummy.updateMatrix();
        trunkMesh.setMatrixAt(ti, dummy.matrix);

        dummy.position.set(wp.x, wp.y + 3.6 * sc, wp.z);
        dummy.updateMatrix();
        crownLow.setMatrixAt(ti, dummy.matrix);

        dummy.position.set(wp.x + side * 0.25, wp.y + 4.9 * sc, wp.z + 0.2);
        dummy.updateMatrix();
        crownTop.setMatrixAt(ti, dummy.matrix);
        ti++;
      });
    });
    dummy.scale.set(1, 1, 1);
    trunkMesh.instanceMatrix.needsUpdate = true;
    crownLow.instanceMatrix.needsUpdate = true;
    crownTop.instanceMatrix.needsUpdate = true;
    scene.add(trunkMesh);
    scene.add(crownLow);
    scene.add(crownTop);

    // Streetlamps (skip tunnel)
    const lampPositions = [];
    for (let s = sStart + 25; s < sEnd; s += 60) {
      if (s >= tunnelStart && s <= tunnelEnd) continue;
      lampPositions.push(s);
    }
    const poleMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.11, 0.14, 7.2, 6),
      new THREE.MeshLambertMaterial({ color: 0x475569 }),
      lampPositions.length * 2
    );
    const bulbMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.1, 0.24, 0.45),
      new THREE.MeshBasicMaterial({ color: 0xfef9c3 }),
      lampPositions.length * 2
    );
    let li = 0;
    lampPositions.forEach(function (ls) {
      [-1, 1].forEach(function (side) {
        const wpPole = curve.toWorld(side * 9.0, ls, 3.6);
        dummy.position.set(wpPole.x, wpPole.y, wpPole.z);
        dummy.rotation.set(0, wpPole.heading, 0);
        dummy.updateMatrix();
        poleMesh.setMatrixAt(li, dummy.matrix);

        const wpBulb = curve.toWorld(side * 8.45, ls, 7.15);
        dummy.position.set(wpBulb.x, wpBulb.y, wpBulb.z);
        dummy.updateMatrix();
        bulbMesh.setMatrixAt(li, dummy.matrix);
        li++;
      });
    });
    poleMesh.instanceMatrix.needsUpdate = true;
    bulbMesh.instanceMatrix.needsUpdate = true;
    scene.add(poleMesh);
    scene.add(bulbMesh);

    // Parked Shoulder Cars
    const roadsideColors = ["#cbd5e1", "#60a5fa", "#fb923c", "#a78bfa", "#34d399", "#f472b6"];
    for (let s = 45; s < sEnd - 80; s += 170) {
      if ((s >= bridgeStart && s <= bridgeEnd) || (s >= tunnelStart && s <= tunnelEnd)) continue;
      const side = (Math.floor(s / 170) % 2 === 0) ? -1 : 1;
      const parked = CarModels.createCar({
        model: "roadster",
        color: roadsideColors[Math.floor(s) % roadsideColors.length],
        decal: "clean",
        isLocal: false,
        includeDriver: false,
      });
      const wp = curve.toWorld(side * 11.6, s, 0.06);
      parked.position.set(wp.x, wp.y, wp.z);
      parked.rotation.y = wp.heading + (side > 0 ? 0 : Math.PI);
      scene.add(parked);
    }

    // Start & Finish Gantries
    const checkTex = makeCheckeredTexture();
    scene.add(createGantry(3.2, "START", "#16a34a", checkTex, curve));
    scene.add(createGantry(trackLength, "FINISH", "#dc2626", checkTex, curve));

    // Road items: Fuel cans, Speed boosters, Big Standing Vehicles
    const obsShadowMat = new THREE.MeshBasicMaterial({
      map: CarModels.makeShadowTexture(),
      transparent: true,
      depthWrite: false,
    });
    const pickupMeshes = new Map();
    const animatedPickups = [];
    const hazardMats = [];
    items.forEach(function (item) {
      let mesh = null;
      if (item.type === "fuel") {
        mesh = createFuelCan();
        pickupMeshes.set(item.id, mesh);
        animatedPickups.push(mesh);
      } else if (item.type === "boost") {
        mesh = createSpeedBooster();
        pickupMeshes.set(item.id, mesh);
        animatedPickups.push(mesh);
      } else if (item.type === "obstacle") {
        mesh = createStandingVehicle(item.color, item.kind, hazardMats, obsShadowMat);
      }
      if (mesh) {
        const wp = curve.toWorld(item.x, item.z, 0);
        mesh.position.set(wp.x, wp.y, wp.z);
        if (item.type === "obstacle") mesh.rotation.y = wp.heading;
        scene.add(mesh);
      }
    });

    // Open-top Racer Cars (Apex Roadster or Formula Racer) + painted starting grid boxes
    const carMeshes = new Map();
    const startHeadlights = timeTheme === "night";
    grid.forEach(function (entry) {
      scene.add(createStartGridBox(entry.x, entry.z, curve));
      const isLocal = entry.user_id === localUserId;
      const car = CarModels.createCar({
        model: entry.car_model || "roadster",
        color: entry.car_color,
        decal: entry.car_decal || "stripes",
        name: entry.name,
        isLocal: isLocal,
        includeDriver: true,
        headlightsOn: startHeadlights,
        withSpotLight: isLocal,
      });
      const wp = curve.toWorld(entry.x, entry.z, 0);
      car.position.set(wp.x, wp.y, wp.z);
      car.rotation.y = wp.heading;
      scene.add(car);
      carMeshes.set(entry.user_id, {
        mesh: car,
        color: entry.car_color,
        name: entry.name,
        isLocal: isLocal,
        x: entry.x,
        z: entry.z,
      });
    });

    const particles = createParticlePool(scene);
    const skids = createSkidPool(scene);
    let shakeIntensity = 0;
    let camHeading = 0;
    let camInitialized = false;

    function updateDynamicLighting(progressS) {
      const inTunnel = progressS >= tunnelStart && progressS <= tunnelEnd;
      let nightFactor = initialTheme.nightFactor;

      if (isCycle) {
        const p = Math.max(0, Math.min(1, progressS / Math.max(1, trackLength)));
        let fromT, toT, t;
        if (p < 0.35) {
          fromT = PRESET_THEMES.morning;
          toT = PRESET_THEMES.day;
          t = p / 0.35;
        } else if (p < 0.72) {
          fromT = PRESET_THEMES.day;
          toT = PRESET_THEMES.sunset;
          t = (p - 0.35) / 0.37;
        } else {
          fromT = PRESET_THEMES.sunset;
          toT = PRESET_THEMES.night;
          t = (p - 0.72) / 0.28;
        }
        scene.background.lerpColors(fromT.sky, toT.sky, t);
        scene.fog.color.lerpColors(fromT.fog, toT.fog, t);
        hemiLight.color.lerpColors(fromT.hemiSky, toT.hemiSky, t);
        hemiLight.groundColor.lerpColors(fromT.hemiGround, toT.hemiGround, t);
        hemiLight.intensity = fromT.hemiInt + (toT.hemiInt - fromT.hemiInt) * t;
        sunLight.color.lerpColors(fromT.sunColor, toT.sunColor, t);
        sunLight.intensity = fromT.sunInt + (toT.sunInt - fromT.sunInt) * t;
        groundMat.color.lerpColors(fromT.grass, toT.grass, t);
        nightFactor = fromT.nightFactor + (toT.nightFactor - fromT.nightFactor) * t;

        // Smooth sun arc from morning east -> noon overhead -> sunset west -> moon
        const sunAngle = p * Math.PI;
        horizon.orb.position.set(
          Math.cos(sunAngle) * 200,
          Math.max(45, Math.sin(sunAngle) * 210),
          180
        );
        horizon.orbMat.color.setHex(nightFactor > 0.65 ? 0xe2e8f0 : 0xfef08a);
        horizon.cloudMat.opacity = 0.82 - nightFactor * 0.5;
      }

      const lightsOn = inTunnel || nightFactor > 0.45;
      carMeshes.forEach(function (rec) {
        const ud = rec.mesh.userData;
        if (ud.headlightBeams) {
          for (let i = 0; i < ud.headlightBeams.length; i++) {
            ud.headlightBeams[i].visible = lightsOn;
          }
        }
        if (ud.spotLight) {
          ud.spotLight.intensity = lightsOn ? 2.8 : 0;
        }
      });
    }

    function triggerShake(amount) {
      shakeIntensity = Math.max(shakeIntensity, amount || 0.45);
    }

    function laySkidMark(localX, sPos) {
      skids.lay(curve, localX, sPos);
    }

    function spawnEffect(localX, sPos, kind) {
      const wp = curve.toWorld(localX, sPos, 0);
      if (kind === "fuel") {
        particles.spawn(wp.x, wp.y + 1.0, wp.z, 0xfacc15, 16, 7, 5, 0.55);
        particles.spawn(wp.x, wp.y + 1.0, wp.z, 0xef4444, 10, 6, 4, 0.5);
      } else if (kind === "boost") {
        particles.spawn(wp.x, wp.y + 1.0, wp.z, 0x22d3ee, 18, 8, 5, 0.55);
      } else if (kind === "bump" || kind === "crash") {
        particles.spawn(wp.x, wp.y + 0.9, wp.z, 0xf97316, kind === "crash" ? 30 : 16, 9, 5, 0.55);
        triggerShake(kind === "crash" ? 0.95 : 0.48);
      } else if (kind === "smoke") {
        particles.spawn(wp.x - wp.tx * 1.6, wp.y + 0.25, wp.z - wp.tz * 1.6, 0xe2e8f0, 2, 1.8, 1.4, 0.4);
      } else if (kind === "spark") {
        particles.spawn(wp.x, wp.y + 0.4, wp.z, 0xfde047, 3, 4.5, 2.5, 0.3);
      } else if (kind === "confetti") {
        [0xff2a3c, 0xfacc15, 0x38bdf8, 0x10b981, 0xf43f5e].forEach(function (hex) {
          particles.spawn(wp.x, wp.y + 3.2, wp.z, hex, 14, 14, 9, 1.4);
        });
      }
    }

    function onResize() {
      const w = mountEl.clientWidth;
      const h = Math.max(1, mountEl.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    }
    window.addEventListener("resize", onResize);

    function markPickupCollected(item) {
      const mesh = pickupMeshes.get(item.id);
      if (mesh) {
        mesh.scale.set(0.35, 0.35, 0.35);
        mesh.position.y -= 0.45;
      }
      spawnEffect(item.x, item.z, item.type);
    }

    function updateCar(userId, localX, sPos, yaw, speed, boosting, braking, dt, blink, roll, pitch, steerInput) {
      const rec = carMeshes.get(userId);
      if (!rec) return;
      rec.x = localX;
      rec.z = sPos;
      const car = rec.mesh;

      const wp = curve.toWorld(localX, sPos, 0);
      car.position.set(wp.x, wp.y, wp.z);
      car.rotation.y = wp.heading + yaw;
      car.visible = blink ? Math.floor(performance.now() / 80) % 2 === 0 : true;

      const ud = car.userData;
      ud.bodyRig.rotation.z = roll || 0;
      ud.bodyRig.rotation.x = wp.pitch + (pitch || 0);

      const sVal = steerInput || 0;
      if (ud.driverHead) {
        ud.driverHead.rotation.y = sVal * 0.32;
        ud.driverHead.rotation.z = -sVal * 0.12;
      }
      if (ud.steerWheel) {
        ud.steerWheel.rotation.z = sVal * 0.65;
      }

      const spin = speed * dt * 2.4;
      for (let i = 0; i < ud.wheels.length; i++) {
        ud.wheels[i].rotation.x += spin;
      }
      for (let i = 0; i < ud.brakeLights.length; i++) {
        ud.brakeLights[i].material.color.setHex(braking ? 0xff2222 : 0x7f1d1d);
      }
      for (let i = 0; i < ud.flames.length; i++) {
        ud.flames[i].visible = !!boosting;
        if (boosting) ud.flames[i].scale.set(1, 1, 0.85 + Math.random() * 0.5);
      }
    }

    function updateCamera(localX, sPos, localYaw, boosting, drafting, dt) {
      updateDynamicLighting(sPos);

      const carW = curve.toWorld(localX, sPos, 0);
      const targetHeading = carW.heading + (localYaw || 0) * 0.28;

      if (!camInitialized) {
        camHeading = targetHeading;
        camInitialized = true;
      } else {
        let diff = targetHeading - camHeading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        camHeading += diff * Math.min(1, dt * 8.5);
      }

      const sinH = Math.sin(camHeading);
      const cosH = Math.cos(camHeading);
      const camDist = boosting ? 11.2 : 10.2;
      const desiredX = carW.x - sinH * camDist;
      const desiredY = carW.y + 4.95;
      const desiredZ = carW.z - cosH * camDist;

      let sx = 0;
      let sy = 0;
      if (shakeIntensity > 0.01) {
        sx = (Math.random() - 0.5) * shakeIntensity;
        sy = (Math.random() - 0.5) * shakeIntensity;
        shakeIntensity = Math.max(0, shakeIntensity - dt * 2.1);
      }

      const posLerp = Math.min(1, dt * 14);
      camera.position.x += (desiredX - camera.position.x) * posLerp + sx;
      camera.position.y += (desiredY - camera.position.y) * posLerp + sy;
      camera.position.z += (desiredZ - camera.position.z) * posLerp;

      const lookW = curve.toWorld(localX * 0.45, sPos + 24, 1.45);
      camera.lookAt(lookW.x, lookW.y, lookW.z);

      horizon.group.position.set(carW.x, carW.y, carW.z);

      const targetFov = boosting ? 76 : drafting ? 67 : 62;
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 7);
        camera.updateProjectionMatrix();
      }
    }

    let animTime = 0;
    function render(dt) {
      animTime += dt;
      for (let i = 0; i < animatedPickups.length; i++) {
        const sp = animatedPickups[i].userData.spinner;
        if (sp) {
          sp.rotation.y += dt * 2.4;
          sp.position.y = Math.sin(animTime * 3.5 + i) * 0.14;
        }
      }
      const hazOn = Math.floor(animTime * 3) % 2 === 0;
      const hazHex = hazOn ? 0xffa500 : 0x78350f;
      for (let i = 0; i < hazardMats.length; i++) {
        hazardMats[i].color.setHex(hazHex);
      }
      particles.update(dt);
      renderer.render(scene, camera);
    }

    function getRacerList() {
      const list = [];
      carMeshes.forEach(function (rec, uid) {
        list.push({
          user_id: uid,
          name: rec.name,
          color: rec.color,
          x: rec.x,
          z: rec.z,
          isLocal: rec.isLocal,
        });
      });
      return list;
    }

    function destroy() {
      window.removeEventListener("resize", onResize);
      renderer.dispose();
      mountEl.innerHTML = "";
    }

    return {
      updateCar,
      updateCamera,
      markPickupCollected,
      spawnEffect,
      laySkidMark,
      triggerShake,
      getRacerList,
      render,
      destroy,
    };
  }

  return { create };
})();
