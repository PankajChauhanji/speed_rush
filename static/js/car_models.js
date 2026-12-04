/* Shared 3D Open-Top Car Builder for Speed Rush (used by both Lobby Showroom & Race Scene).
 *
 * Supports two distinct open-top car models:
 *  - "roadster": Apex Roadster (sculpted convertible sports car + chrome roll bar)
 *  - "f1":       Formula Racer (tapered nose cone, front wing, exposed wide open wheels, high rear wing)
 * Plus 3 decals ("stripes", "bolt", "clean") and an animated driver sitting in the cockpit.
 */
window.CarModels = (function () {
  "use strict";

  function makeShadowTexture() {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext("2d");
    const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 60);
    grad.addColorStop(0, "rgba(15, 23, 42, 0.55)");
    grad.addColorStop(1, "rgba(15, 23, 42, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }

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
    sprite.scale.set(3.5, 0.88, 1);
    sprite.position.set(0, 2.8, 0);
    return sprite;
  }

  function buildRoadsterGeometry() {
    const s = new THREE.Shape();
    s.moveTo(-2.05, 0.28);
    s.lineTo(2.02, 0.28);
    s.quadraticCurveTo(2.18, 0.34, 2.14, 0.58);
    s.quadraticCurveTo(1.88, 0.86, 0.92, 0.92);
    s.lineTo(0.56, 0.72);
    s.lineTo(-0.85, 0.72);
    s.lineTo(-1.12, 0.96);
    s.lineTo(-1.98, 0.92);
    s.quadraticCurveTo(-2.12, 0.82, -2.08, 0.42);
    s.closePath();

    const geo = new THREE.ExtrudeGeometry(s, {
      depth: 1.88,
      bevelEnabled: true,
      bevelThickness: 0.11,
      bevelSize: 0.08,
      bevelSegments: 3,
    });
    geo.translate(0, 0, -0.94);
    geo.rotateY(-Math.PI / 2);
    geo.computeVertexNormals();
    return geo;
  }

  function buildF1TubGeometry() {
    // Sleek narrow Formula nose & monocoque tub
    const s = new THREE.Shape();
    s.moveTo(-1.95, 0.24);
    s.lineTo(2.25, 0.24);
    s.lineTo(2.42, 0.38);       // sharp F1 nose tip
    s.quadraticCurveTo(1.85, 0.64, 0.85, 0.76);
    s.lineTo(0.55, 0.62);       // open cockpit cutout
    s.lineTo(-0.78, 0.62);
    s.lineTo(-1.05, 1.18);      // overhead airbox scoop
    s.lineTo(-1.82, 0.88);      // tapered engine cover
    s.lineTo(-2.02, 0.40);
    s.closePath();

    const geo = new THREE.ExtrudeGeometry(s, {
      depth: 0.96,
      bevelEnabled: true,
      bevelThickness: 0.09,
      bevelSize: 0.06,
      bevelSegments: 3,
    });
    geo.translate(0, 0, -0.48);
    geo.rotateY(-Math.PI / 2);
    geo.computeVertexNormals();
    return geo;
  }

  let sharedShadowMat = null;
  let sharedRoadsterGeo = null;
  let sharedF1TubGeo = null;

  function ensureShared() {
    if (!sharedShadowMat) {
      sharedShadowMat = new THREE.MeshBasicMaterial({
        map: makeShadowTexture(),
        transparent: true,
        depthWrite: false,
      });
      sharedRoadsterGeo = buildRoadsterGeometry();
      sharedF1TubGeo = buildF1TubGeometry();
      // Reused by every car for the whole page life: disposeTree skips them.
      sharedShadowMat.userData.shared = true;
      sharedRoadsterGeo.userData.shared = true;
      sharedF1TubGeo.userData.shared = true;
    }
  }

  function addDriverAndWheel(bodyRig, colorHex, yBase, zOffset, chromeMat, leatherMat) {
    // Steering wheel
    const steerWheel = new THREE.Group();
    steerWheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.034, 8, 16), leatherMat));
    steerWheel.add(new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.04, 0.04), chromeMat));
    steerWheel.position.set(0, yBase + 0.32, zOffset + 0.52);
    steerWheel.rotation.x = -0.35;
    bodyRig.add(steerWheel);

    const suitMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45 });
    const accentMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35 });
    const visorMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.9 });

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.33, 0.60, 12), suitMat);
    torso.position.set(0, yBase + 0.36, zOffset - 0.08);
    torso.rotation.x = 0.14;
    bodyRig.add(torso);

    const shoulders = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.17, 0.30), accentMat);
    shoulders.position.set(0, yBase + 0.56, zOffset - 0.06);
    bodyRig.add(shoulders);

    [-0.27, 0.27].forEach(function (ax) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.068, 0.56, 8), suitMat);
      arm.rotation.x = Math.PI / 2 - 0.25;
      arm.rotation.z = ax > 0 ? 0.24 : -0.24;
      arm.position.set(ax, yBase + 0.43, zOffset + 0.24);
      bodyRig.add(arm);
    });

    const driverHead = new THREE.Group();
    driverHead.position.set(0, yBase + 0.85, zOffset - 0.04);
    driverHead.add(new THREE.Mesh(new THREE.SphereGeometry(0.30, 16, 14), suitMat));

    const helmetStripe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.61, 0.61), accentMat);
    helmetStripe.position.y = 0.02;
    driverHead.add(helmetStripe);

    const visor = new THREE.Mesh(
      new THREE.SphereGeometry(0.285, 14, 10, -Math.PI * 0.35, Math.PI * 0.7, Math.PI * 0.28, Math.PI * 0.34),
      visorMat
    );
    visor.rotation.y = Math.PI / 2;
    visor.position.z = 0.04;
    driverHead.add(visor);
    bodyRig.add(driverHead);

    return { driverHead, steerWheel };
  }

  function createCar(options) {
    ensureShared();
    const opts = options || {};
    const model = opts.model === "f1" ? "f1" : "roadster";
    const colorHex = opts.color || "#ff2a3c";
    const decal = opts.decal || "stripes";
    const labelName = opts.name || null;
    const isLocal = !!opts.isLocal;
    const includeDriver = opts.includeDriver !== false;

    const root = new THREE.Group();
    const bodyRig = new THREE.Group();
    root.add(bodyRig);

    const paintMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.20,
      metalness: 0.26,
    });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65 });
    const leatherMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.18, metalness: 0.88 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 });
    const boltMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    const windshieldMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      roughness: 0.08,
      metalness: 0.35,
      transparent: true,
      opacity: 0.5,
    });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.88 });
    const headMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
    const brakeMat = new THREE.MeshBasicMaterial({ color: 0x991b1b });
    const flameMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.92 });
    const flameCoreMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.95 });

    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 5.2), sharedShadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    root.add(shadow);

    let driverRefs = { driverHead: null, steerWheel: null };
    let wheelCoords = [];
    let wheelRadius = 0.42;
    let wheelWidth = 0.36;

    if (model === "f1") {
      // ---- FORMULA OPEN-WHEEL RACER ----
      bodyRig.add(new THREE.Mesh(sharedF1TubGeo, paintMat));

      // Wide sculpted sidepods
      [-0.68, 0.68].forEach(function (sx) {
        const pod = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 1.95), paintMat);
        pod.position.set(sx, 0.50, -0.35);
        bodyRig.add(pod);
        const intake = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.30, 0.08), trimMat);
        intake.position.set(sx, 0.52, 0.64);
        bodyRig.add(intake);
      });

      // Wide F1 front wing
      const frontWing = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.09, 0.52), paintMat);
      frontWing.position.set(0, 0.24, 2.22);
      bodyRig.add(frontWing);
      [-1.16, 1.16].forEach(function (ex) {
        const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.56), trimMat);
        endplate.position.set(ex, 0.32, 2.22);
        bodyRig.add(endplate);
      });

      // Suspension wishbone arms to open wheels
      [1.45, -1.35].forEach(function (wz) {
        const axle = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.07, 0.12), trimMat);
        axle.position.set(0, 0.44, wz);
        bodyRig.add(axle);
      });

      // Tall F1 Rear Wing
      [-0.62, 0.62].forEach(function (sx) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.68, 0.36), trimMat);
        strut.position.set(sx, 0.92, -1.92);
        bodyRig.add(strut);
      });
      const rWing = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.11, 0.48), paintMat);
      rWing.position.set(0, 1.28, -1.96);
      rWing.rotation.x = 0.14;
      bodyRig.add(rWing);

      // Cockpit floor & small aero screen
      const floor = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.1, 1.35), leatherMat);
      floor.position.set(0, 0.60, -0.1);
      bodyRig.add(floor);
      const aero = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.24, 0.07), windshieldMat);
      aero.position.set(0, 0.88, 0.58);
      aero.rotation.x = -0.68;
      bodyRig.add(aero);

      // Decals
      if (decal === "stripes") {
        [-0.14, 0.14].forEach(function (dx) {
          const st = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 1.6), stripeMat);
          st.position.set(dx, 0.72, 1.48);
          st.rotation.x = 0.2;
          bodyRig.add(st);
        });
      } else if (decal === "bolt") {
        [-0.93, 0.93].forEach(function (sx) {
          const b = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 1.55), boltMat);
          b.position.set(sx, 0.54, -0.35);
          bodyRig.add(b);
        });
      }

      if (includeDriver) {
        driverRefs = addDriverAndWheel(bodyRig, colorHex, 0.64, -0.14, chromeMat, leatherMat);
      }

      wheelRadius = 0.44;
      wheelWidth = 0.44;
      wheelCoords = [
        [-1.12, 0.44, 1.45],
        [1.12, 0.44, 1.45],
        [-1.16, 0.44, -1.35],
        [1.16, 0.44, -1.35],
      ];
    } else {
      // ---- APEX OPEN-TOP ROADSTER ----
      bodyRig.add(new THREE.Mesh(sharedRoadsterGeo, paintMat));

      [-0.88, 0.88].forEach(function (sx) {
        const sill = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.32, 1.55), paintMat);
        sill.position.set(sx, 0.84, -0.15);
        bodyRig.add(sill);
      });

      const cockpitFloor = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.12, 1.48), leatherMat);
      cockpitFloor.position.set(0, 0.72, -0.16);
      bodyRig.add(cockpitFloor);

      const dash = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.26, 0.36), trimMat);
      dash.position.set(0, 0.92, 0.58);
      bodyRig.add(dash);

      const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.48, 0.07), windshieldMat);
      windshield.position.set(0, 1.15, 0.68);
      windshield.rotation.x = -0.58;
      bodyRig.add(windshield);

      const wsFrame = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.06, 0.08), chromeMat);
      wsFrame.position.set(0, 1.35, 0.56);
      bodyRig.add(wsFrame);

      const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.68, 0.18), leatherMat);
      seatBack.position.set(0, 1.06, -0.68);
      seatBack.rotation.x = -0.18;
      bodyRig.add(seatBack);

      const rollBar = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.065, 8, 16, Math.PI), chromeMat);
      rollBar.position.set(0, 1.02, -0.88);
      bodyRig.add(rollBar);

      const frontSplitter = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.14, 0.35), trimMat);
      frontSplitter.position.set(0, 0.29, 2.04);
      bodyRig.add(frontSplitter);

      const grille = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.22, 0.08), trimMat);
      grille.position.set(0, 0.50, 2.18);
      bodyRig.add(grille);

      const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.22, 0.22), trimMat);
      diffuser.position.set(0, 0.34, -2.08);
      bodyRig.add(diffuser);

      [-1.06, 1.06].forEach(function (mx) {
        const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.22), paintMat);
        mirror.position.set(mx, 1.02, 0.56);
        bodyRig.add(mirror);
      });

      [-0.66, 0.66].forEach(function (sx) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 0.22), trimMat);
        strut.position.set(sx, 1.08, -1.85);
        bodyRig.add(strut);
      });
      const wing = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.1, 0.42), paintMat);
      wing.position.set(0, 1.26, -1.92);
      wing.rotation.x = 0.08;
      bodyRig.add(wing);

      // Decals
      if (decal === "stripes") {
        [-0.18, 0.18].forEach(function (dx) {
          const st = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 1.18), stripeMat);
          st.position.set(dx, 0.94, 1.46);
          st.rotation.x = 0.12;
          bodyRig.add(st);
        });
      } else if (decal === "bolt") {
        [-1.03, 1.03].forEach(function (sx) {
          const b = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.15, 2.55), boltMat);
          b.position.set(sx, 0.62, 0.0);
          bodyRig.add(b);
        });
      }

      if (includeDriver) {
        driverRefs = addDriverAndWheel(bodyRig, colorHex, 0.72, -0.18, chromeMat, leatherMat);
      }

      wheelCoords = [
        [-1.04, 0.42, 1.28],
        [1.04, 0.42, 1.28],
        [-1.04, 0.42, -1.24],
        [1.04, 0.42, -1.24],
      ];
    }

    // Shared 4 Alloy Wheels
    const wheels = [];
    const tireGeo = new THREE.CylinderGeometry(wheelRadius, wheelRadius, wheelWidth, 18);
    tireGeo.rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(wheelRadius * 0.62, wheelRadius * 0.62, wheelWidth + 0.02, 12);
    rimGeo.rotateZ(Math.PI / 2);
    const lugGeo = new THREE.CylinderGeometry(0.09, 0.09, wheelWidth + 0.04, 8);
    lugGeo.rotateZ(Math.PI / 2);

    wheelCoords.forEach(function (pos) {
      const wGroup = new THREE.Group();
      wGroup.add(new THREE.Mesh(tireGeo, tireMat));
      wGroup.add(new THREE.Mesh(rimGeo, chromeMat));
      wGroup.add(new THREE.Mesh(lugGeo, trimMat));
      wGroup.position.set(pos[0], pos[1], pos[2]);
      root.add(wGroup);
      wheels.push(wGroup);
    });

    // Headlights + toggleable night beams (so Dynamic Day-to-Night Cycle turns them on smoothly!)
    const headlightBeams = [];
    const hlGeo = new THREE.BoxGeometry(0.38, 0.13, 0.12);
    const hlX = model === "f1" ? 0.34 : 0.66;
    const hlZ = model === "f1" ? 2.15 : 2.08;
    [-hlX, hlX].forEach(function (lx) {
      const hl = new THREE.Mesh(hlGeo, headMat);
      hl.position.set(lx, 0.58, hlZ);
      bodyRig.add(hl);

      const beamGeo = new THREE.ConeGeometry(2.1, 18, 12, 1, true);
      beamGeo.rotateX(-Math.PI / 2);
      const beam = new THREE.Mesh(
        beamGeo,
        new THREE.MeshBasicMaterial({
          color: 0xfef9c3,
          transparent: true,
          opacity: 0.15,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      beam.position.set(lx, 0.52, hlZ + 9.0);
      beam.visible = !!opts.headlightsOn;
      bodyRig.add(beam);
      headlightBeams.push(beam);
    });

    let spotLight = null;
    if (isLocal && opts.withSpotLight) {
      spotLight = new THREE.SpotLight(0xfef9c3, opts.headlightsOn ? 2.8 : 0, 82, Math.PI / 4, 0.45, 1.1);
      spotLight.position.set(0, 1.1, 2.0);
      const target = new THREE.Object3D();
      target.position.set(0, 0.2, 28);
      bodyRig.add(target);
      spotLight.target = target;
      bodyRig.add(spotLight);
    }

    // Dual LED Brake lights
    const blGeo = new THREE.BoxGeometry(0.50, 0.14, 0.08);
    const brakeLights = [];
    const blX = model === "f1" ? 0.38 : 0.58;
    [-blX, blX].forEach(function (lx) {
      const bl = new THREE.Mesh(blGeo, brakeMat.clone());
      bl.position.set(lx, 0.68, -2.08);
      bodyRig.add(bl);
      brakeLights.push(bl);
    });

    // Dual Turbo Boost Flames
    const flameGeo = new THREE.ConeGeometry(0.24, 1.55, 10);
    flameGeo.rotateX(-Math.PI / 2);
    const coreGeo = new THREE.ConeGeometry(0.13, 0.95, 8);
    coreGeo.rotateX(-Math.PI / 2);
    const flames = [];
    [-0.42, 0.42].forEach(function (lx) {
      const fg = new THREE.Group();
      fg.add(new THREE.Mesh(flameGeo, flameMat));
      const core = new THREE.Mesh(coreGeo, flameCoreMat);
      core.position.z = 0.25;
      fg.add(core);
      fg.position.set(lx, 0.36, -2.92);
      fg.visible = false;
      bodyRig.add(fg);
      flames.push(fg);
    });

    if (!isLocal && labelName) {
      root.add(makeNametagSprite(labelName));
    }

    root.userData = {
      bodyRig,
      wheels,
      brakeLights,
      flames,
      headlightBeams,
      spotLight,
      driverHead: driverRefs.driverHead,
      steerWheel: driverRefs.steerWheel,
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

  return { createCar, makeShadowTexture, disposeTree };
})();
