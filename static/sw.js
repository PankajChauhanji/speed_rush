/* Speed Rush service worker.
 *
 * It exists so the game can be installed to the home screen, and to show a
 * friendly page when there is no connection. It deliberately caches NO game
 * files: JS/CSS are already versioned (?v=<hash>) and cached by the browser,
 * so a deploy is picked up on the next load and nobody ever runs old code.
 *
 *   - page navigations: network first; offline -> small built-in notice page
 *   - everything else (static files, Socket.IO, API): not intercepted
 */
const VERSION = "speed-rush-sw-1";

const OFFLINE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Speed Rush — Offline</title>
<style>
  html,body{height:100%;margin:0;background:#070b18;color:#f8fafc;font-family:system-ui,sans-serif}
  main{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;text-align:center;padding:24px;box-sizing:border-box}
  h1{margin:0;font-size:1.5rem} p{margin:0;color:#94a3b8;max-width:300px;line-height:1.5}
  button{margin-top:8px;padding:12px 22px;border:0;border-radius:12px;font-weight:700;font-size:1rem;color:#fff;background:linear-gradient(135deg,#ff2a3c,#f97316)}
</style></head><body><main>
  <div style="font-size:3rem">🏎️</div>
  <h1>You're offline</h1>
  <p>Speed Rush races live with friends, so it needs an internet connection.</p>
  <button onclick="location.reload()">Try again</button>
</main></body></html>`;

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((k) => caches.delete(k)))) // nothing stale left behind
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return; // let the browser handle it
  event.respondWith(
    fetch(event.request).catch(
      () => new Response(OFFLINE_HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } })
    )
  );
});
