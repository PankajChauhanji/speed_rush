/* Live 3D Lobby Showroom Turntable for Speed Rush.
 * Renders a slowly rotating 3D preview of the player's chosen car model, paint, and decal.
 */
window.LobbyShowroom = (function () {
  "use strict";

  function create(mountEl) {
    if (!mountEl || typeof THREE === "undefined") return null;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, mountEl.clientWidth / Math.max(1, mountEl.clientHeight), 0.2, 50);
    camera.position.set(4.1, 2.35, 4.4);
    camera.lookAt(0, 0.72, 0);

    const dpr = window.devicePixelRatio || 1;
    const renderer = new THREE.WebGLRenderer({ antialias: dpr < 1.5, alpha: true, stencil: false });
    renderer.setPixelRatio(Math.min(dpr, 1.5));
    renderer.setSize(mountEl.clientWidth, mountEl.clientHeight);
    mountEl.innerHTML = "";
    mountEl.appendChild(renderer.domElement);

    scene.add(new THREE.HemisphereLight(0xf0f9ff, 0x1e293b, 1.25));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(5, 8, 6);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.85);
    rimLight.position.set(-5, 4, -5);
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

    function setCar(model, color, decal) {
      if (carGroup) {
        CarModels.disposeTree(carGroup);
      }
      carGroup = CarModels.createCar({
        model: model,
        color: color,
        decal: decal,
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
      angle += 0.017;
      if (carGroup) {
        carGroup.rotation.y = angle;
      }
      renderer.render(scene, camera);
    }

    function onResize() {
      if (!mountEl.clientWidth || !mountEl.clientHeight) return;
      camera.aspect = mountEl.clientWidth / mountEl.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(mountEl.clientWidth, mountEl.clientHeight);
    }
    window.addEventListener("resize", onResize);

    animate();

    return {
      setCar,
      resize: onResize,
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
