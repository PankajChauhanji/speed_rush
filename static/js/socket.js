/* WebSocket-first Socket.IO connector for ToyRush 3D. */
window.GameSocket = (function () {
  "use strict";

  function connect() {
    return io({
      transports: ["websocket", "polling"],
      upgrade: true,
      reconnection: true,
      reconnectionDelay: 500,
      reconnectionDelayMax: 3000,
    });
  }

  return { connect };
})();
