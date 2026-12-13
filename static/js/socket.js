/* Socket.IO connector for Speed Rush.
 *
 * Same strategy as Super Cards: start on HTTP long-polling, which works on
 * every network (office proxies, strict mobile carriers, antivirus filters),
 * then upgrade to WebSocket automatically when the network allows it. Racing
 * traffic runs over the WebSocket once upgraded.
 *
 * (Forcing WebSocket first meant that on a network that blocks WebSockets the
 * page never connected at all: Socket.IO 4.7 does not fall back by itself.)
 */
window.GameSocket = (function () {
  "use strict";

  function connect() {
    if (typeof window.io !== "function") return null; // library failed to load
    return io({
      transports: ["polling", "websocket"],
      upgrade: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 500,
      reconnectionDelayMax: 4000,
      randomizationFactor: 0.4,
      timeout: 10000,
    });
  }

  return { connect };
})();
