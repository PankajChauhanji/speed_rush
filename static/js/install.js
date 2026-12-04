/* Install Speed Rush to the home screen.
 *
 *  - Chrome / Edge / Samsung Internet (Android & desktop): the browser fires
 *    beforeinstallprompt; our "Install App" button opens the real prompt.
 *  - iPhone / iPad Safari (no prompt API): the button opens short steps
 *    (Share -> Add to Home Screen).
 *  - Already installed (running as the app): every install entry is hidden.
 *
 * Loaded in <head> so the beforeinstallprompt listener is attached before the
 * browser fires it. Also registers the service worker (static/sw.js).
 */
(function () {
  "use strict";

  let deferredPrompt = null;

  function isInstalled() {
    return (
      window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      window.navigator.standalone === true
    );
  }

  function platform() {
    const ua = navigator.userAgent || "";
    if (/iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "ios";
    if (/Android/i.test(ua)) return "android";
    return "desktop";
  }

  function paint() {
    const btn = document.getElementById("install-btn");
    if (!btn) return;
    const here = platform();
    // Phones always get the entry point (steps if there's no native prompt);
    // desktops only when the browser can actually install.
    const show = !isInstalled() && (deferredPrompt || here !== "desktop");
    btn.classList.toggle("hidden", !show);
  }

  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault(); // we show our own button instead of the mini-infobar
    deferredPrompt = e;
    paint();
  });

  window.addEventListener("appinstalled", function () {
    deferredPrompt = null;
    closeSteps();
    paint();
  });

  function openSteps() {
    const modal = document.getElementById("install-modal");
    if (!modal) return;
    const here = platform();
    modal.querySelectorAll("[data-platform]").forEach(function (el) {
      el.classList.toggle("hidden", el.dataset.platform !== here && !(here === "desktop" && el.dataset.platform === "android"));
    });
    modal.classList.remove("hidden");
  }

  function closeSteps() {
    const modal = document.getElementById("install-modal");
    if (modal) modal.classList.add("hidden");
  }

  async function install() {
    if (!deferredPrompt) {
      openSteps();
      return;
    }
    const prompt = deferredPrompt;
    deferredPrompt = null; // a prompt can only be used once
    prompt.prompt();
    try {
      await prompt.userChoice;
    } catch (e) {
      /* treated as dismissed */
    }
    paint();
  }

  function init() {
    const btn = document.getElementById("install-btn");
    if (btn) btn.addEventListener("click", install);
    const close = document.getElementById("install-close-btn");
    if (close) close.addEventListener("click", closeSteps);
    paint();
  }

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(function () {});
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
