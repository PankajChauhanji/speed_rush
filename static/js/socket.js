/* Socket.IO connector for Speed Rush: websocket first, polling fallback,
 * reconnects forever with a capped back-off. */
window.GameSocket = (function () {
  "use strict";

  function connect() {
    return io({
      transports: ["websocket", "polling"],
      upgrade: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 500,
      reconnectionDelayMax: 4000,
      randomizationFactor: 0.4,
      timeout: 8000,
    });
  }

  return { connect };
})();
