/* Live 3D garage showroom for Speed Rush.
 * A slowly rotating, studio-lit preview of the player's car. The same canvas
 * moves into the "Modify Car" screen (moveTo) so changes preview live.
 */
window.LobbyShowroom = (function () {
  "use strict";

  function create(mountEl) {
    if (!mountEl || typeof THREE === "undefined") return null;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, mountEl.clientWidth / Math.max(1, mountEl.clientHeight), 0.2, 50);
    camera.position.set(5.0, 2.1, 5.3);
    camera.lookAt(0, 0.5, 0);

    const dpr = window.devicePixelRatio || 1;
    const renderer = new THREE.WebGLRenderer({ antialias: dpr < 1.5, alpha: true, stencil: false });
    renderer.setPixelRatio(Math.min(dpr, 1.5));
    renderer.setSize(mountEl.clientWidth, mountEl.clientHeight);
    mountEl.innerHTML = "";
    mountEl.appendChild(renderer.domElement);

    // Studio lighting: soft sky fill, warm key, cool rim to outline the body.
    scene.add(new THREE.HemisphereLight(0xe8f0ff, 0x1a2234, 0.9));
    const keyLight = new THREE.DirectionalLight(0xfff6e8, 1.6);
    keyLight.position.set(5, 8, 6);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.5);
    fillLight.position.set(-6, 3, 4);
    scene.add(fillLight);
    const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.9);
    rimLight.position.set(-4, 4, -6);
    scene.add(rimLight);

    // Sleek glossy showroom turntable disc
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(2.65, 2.85, 0.22, 36),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.25, metalness: 0.65 })
    );
    base.position.y = -0.12;
    scene.add(base);

    const glowRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.68, 0.045, 8, 48),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    glowRing.rotation.x = Math.PI / 2;
    glowRing.position.y = 0.0;
    scene.add(glowRing);

    let carGroup = null;
    let rafId = null;
    let angle = 0.65;

    // Fit the camera to the car for any preview shape (wide card, tall phone).
    const VIEW_DIR = new THREE.Vector3(0.68, 0.26, 0.72).normalize();
    const FIT_RADIUS = 2.75;
    function frame() {
      const vfov = (camera.fov * Math.PI) / 180;
      const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
      const dist = FIT_RADIUS / Math.sin(Math.min(vfov, hfov) / 2);
      camera.position.copy(VIEW_DIR).multiplyScalar(dist);
      camera.position.y += 0.35;
      camera.lookAt(0, 0.5, 0);
    }

    // Drag to look around the car; the turntable resumes after a pause.
    let dragging = false;
    let dragX = 0;
    let lastInteract = 0;
    const el = renderer.domElement;
    el.style.touchAction = "pan-y"; // vertical swipes still scroll the page
    el.style.cursor = "grab";
    el.addEventListener("pointerdown", function (e) {
      dragging = true;
      dragX = e.clientX;
      lastInteract = performance.now();
      el.style.cursor = "grabbing";
      try {
        el.setPointerCapture(e.pointerId);
      } catch (err) {
        /* not supported */
      }
    });
    el.addEventListener("pointermove", function (e) {
      if (!dragging) return;
      angle += (e.clientX - dragX) * 0.012;
      dragX = e.clientX;
      lastInteract = performance.now();
      if (carGroup) carGroup.rotation.y = angle;
    });
    function endDrag() {
      dragging = false;
      el.style.cursor = "grab";
      lastInteract = performance.now();
    }
    el.addEventListener("pointerup", endDrag);
    el.addEventListener("pointercancel", endDrag);

    let lastKey = "";
    function setCar(car) {
      const key = JSON.stringify(car);
      if (key === lastKey && carGroup) return; // nothing changed: skip the rebuild
      lastKey = key;
      if (carGroup) {
        CarModels.disposeTree(carGroup);
      }
      carGroup = CarModels.createCar({
        model: car.model,
        color: car.color,
        style: car.style,
        number: car.number,
        isLocal: true,
        includeDriver: true,
      });
      carGroup.rotation.y = angle;
      scene.add(carGroup);
    }

    let paused = false;
    let lastDraw = 0;
    function animate() {
      if (paused) {
        rafId = null;
        return;
      }
      rafId = requestAnimationFrame(animate);
      // A slow turntable needs no more than ~30 fps: half the GPU/battery.
      const now = performance.now();
      if (now - lastDraw < 32) return;
      lastDraw = now;
      if (!dragging && now - lastInteract > 2500) angle += 0.012;
      if (carGroup) {
        carGroup.rotation.y = angle;
      }
      renderer.render(scene, camera);
    }

    function onResize() {
      if (!mountEl.clientWidth || !mountEl.clientHeight) return;
      camera.aspect = mountEl.clientWidth / mountEl.clientHeight;
      camera.updateProjectionMatrix();
      frame();
      renderer.setSize(mountEl.clientWidth, mountEl.clientHeight);
    }
    window.addEventListener("resize", onResize);

    frame();
    animate();

    return {
      setCar,
      resize: onResize,
      setAngle: function (a) {
        angle = a;
        lastInteract = performance.now();
        if (carGroup) carGroup.rotation.y = angle;
        renderer.render(scene, camera);
      },
      // Re-parent the canvas (garage card <-> Modify Car screen).
      moveTo: function (el) {
        if (!el || el === mountEl) return;
        mountEl = el;
        el.appendChild(renderer.domElement);
        onResize();
      },
      // No need to spin a hidden turntable while the race renders.
      pause: function () {
        paused = true;
        if (rafId) cancelAnimationFrame(rafId);
        rafId = null;
      },
      resume: function () {
        if (!paused) return;
        paused = false;
        onResize();
        if (!rafId) animate();
      },
      destroy: function () {
        paused = true;
        if (rafId) cancelAnimationFrame(rafId);
        window.removeEventListener("resize", onResize);
        CarModels.disposeTree(scene);
        renderer.dispose();
        if (renderer.forceContextLoss) renderer.forceContextLoss();
        mountEl.innerHTML = "";
      },
    };
  }

  return { create };
})();
