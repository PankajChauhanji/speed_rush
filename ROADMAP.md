# ToyRush 3D — Phased Implementation Roadmap

Build in this exact order—each phase produces a runnable, testable milestone. Because the room/socket/Render core is carried over from **`draw_hunt`**, Phase 0 and Phase 1 take minimal time and let you focus immediately on the 3D racing experience.

## Phase 0 — Fork & Strip `draw_hunt` Skeleton

**Goal:** Clean Flask-SocketIO + Render-ready base with zero drawing code left over.

* Copy `app.py`, `requirements.txt`, `procfile`, `render.yaml`, `game/manager.py`, `sockets/common.py`, `sockets/connection.py`, `static/js/identity.js`, `static/js/socket.js`, and `templates/index.html` from `draw_hunt`.

* Remove drawing-specific modules (`game/words.py`, `game/scoring.py`, `sockets/drawing.py`, `sockets/gameplay.py`, `static/js/canvas.js`, `static/js/board.js`, `static/js/chat.js`, `data/json/words_bank.json`).

* Update `config.py` with the racing constants from `DESIGN.md` and keep `render.yaml` pinned to `gunicorn --worker-class eventlet -w 1`.

* **Done when:** `python app.py` boots cleanly, `/healthz` returns `200 OK`, and two browser tabs connect via Socket.IO.

## Phase 1 — Lobby & Toy-Car Color Picker

**Goal:** Friends can create a room, join by 4-letter code, choose their car color, and see each other live.

* Update `game/player.py` (`car_color`, `grid_slot`, `finished`, `finish_time_ms`) and `game/room.py` (`state`, `track_length`, `track_items`, `finish_order`).

* Adapt `sockets/lobby.py` to handle `join_room`, `select_color`, `update_settings` (Short / Medium / Long track), and `start_race`.

* Build `templates/room.html` and `static/js/lobby.js` with:

  * Copyable 4-letter room code banner.

  * 8 colorful car-swatch buttons with instant preview.

  * Live player list showing each friend's name, chosen car color badge, and host crown.

* **Done when:** Two browser windows join the same code, switch car colors in real time, and see updates instantly.

## Phase 2 — Three.js 3D Scene, Toy Cars & Local Driving

**Goal:** Smooth 60 FPS solo driving down a 3D road with Asphalt-style controls.

* Include Three.js (ES module CDN or vendored `three.module.min.js`) in `templates/room.html`.

* Build `static/js/scene3d.js`:

  * Sky, directional sunlight + ambient light, multi-lane road with dashed lane dividers, side curbs, start/finish checkered gantries, and instanced roadside trees/markers.

  * `createToyCar(color, name)` helper returning a low-poly toy car `THREE.Group` with spinning wheels, headlights, brake lights, and boost flame cones.

  * Smooth chase camera following behind and slightly above the player's car (with a subtle FOV widen during boost).

* Build `static/js/physics.js`:

  * Keyboard listeners for `Up`/`W`, `Down`/`S`, `Left`/`A`, `Right`/`D`, and `Space`.

  * Acceleration, braking, coasting, steering, road-edge guardrails, and clamped `dt` (`<= 0.05s`).

* **Done when:** You can drive a colorful toy car smoothly from `z = 0` to the finish line at a locked 60 FPS.

## Phase 3 — Fuel Cans, Speed Boosters, Obstacles & Top HUD Tiles

**Goal:** Complete core arcade gameplay loop locally before adding multiplayer sync.

* Build `game/track.py` to generate a deterministic, fair track layout:

  * Evenly spaced **Fuel Cans** (bright spinning jerrycans).

  * Staggered **Speed Boosters** (glowing cyan chevrons/orbs).

  * Sparse **Standing Vehicles** (parked boxy vans/sedans, never blocking >2 of 4 lanes).

* Wire pickup & collision logic in `static/js/physics.js`:

  * Fuel drains while driving/boosting; passing a fuel can adds `+30%` fuel (clamped to `100%`) and marks that can collected *locally* (never despawning for others).

  * Empty fuel drops max speed to `LIMP_MAX_SPEED` so players can still reach the next can.

  * Passing a speed booster adds `+1` charge up to `MAX_BOOST_CHARGES` (3); pressing `Space` fires a 2.5s full-throttle boost.

  * Hitting a standing vehicle cuts speed by 45% with a short bump & 0.6s grace flash.

* Build `static/js/hud.js` and CSS for the **Top HUD**:

  * Top-center **Fuel Tile** (bar + low-fuel pulse) and **Speed Booster Tile** (3 charge slots + active glow).

  * Top-left live rank & mini track progress bar; top-right speedometer.

* **Done when:** You can manage fuel, collect & fire up to 3 speed boosters, dodge standing vehicles, and see all tiles update cleanly at the top of the screen.

## Phase 4 — Low-Latency Multiplayer Sync & Interpolation

**Goal:** Everyone sees each other's colorful toy cars racing smoothly in real time.

* Build `sockets/race.py`:

  * Hot-path `car_state` handler that relays compact `{s, x, z, v, yaw, b}` packets to the room with `include_self=False` and zero server-side physics overhead.

* Build `static/js/net_sync.js`:

  * Emit local `car_state` at **20 Hz (every 50 ms)** during `RACING`.

  * Maintain a 3-snapshot interpolation buffer per remote car (\~90 ms render delay) with gentle 200 ms dead-reckoning fallback on packet jitter.

  * Render remote car brake/boost visuals and floating nametags.

* **Done when:** 3+ tabs race simultaneously from the same starting line with smooth, jitter-free car movement.

## Phase 5 — Synchronized Start, Finish Screen & Instant Rematch

**Goal:** End-to-end playable group game loop.

* Build `sockets/director.py`:

  * `start_race` emits `race_countdown` with the generated track layout and grid slots, sleeps 3 seconds (`eventlet.sleep`), then emits `race_go`.

  * When the first player finishes, starts a 20-second finish countdown so stragglers aren't stuck forever; ends immediately once all connected players finish.

* Add `race_finish` and `return_to_lobby` handlers in `sockets/race.py` and `sockets/lobby.py`.

* Build the casual finish overlay (placement list with car colors and times + host **Race Again** / **Back to Lobby** buttons).

* **Done when:** A group can play 3 consecutive races in the same room with zero page reloads.

## Phase 6 — Edge Cases, Network Testing & Render Deployment

**Goal:** Production-ready deployment for real friends over the internet.

* Handle edge cases from `DESIGN.md` Section 9: mid-race disconnect, page refresh reconnect, late-joiner spectator mode, background-tab `dt` clamping, and empty-room cleanup.

* **Deploy to Render** via `render.yaml` Blueprint; set `CORS_ORIGINS` to your Render URL.

* **Real-Network Testing Checklist:**

  * \[ \] Test with 4–6 tabs locally to verify 60 FPS and clean starting-grid placement.

  * \[ \] Simulate 100–150 ms latency (Chrome DevTools → Network → Throttling) to confirm local controls stay instant and remote cars stay smooth.

  * \[ \] Verify two players driving through the **same** fuel can and speed booster both receive the pickup.

  * \[ \] Verify collecting a 4th speed booster while already holding 3 respects the cap.

  * \[ \] Disconnect/refresh both a regular player and the host mid-race and verify graceful recovery.

  * \[ \] Test live on Render with at least 2 friends on different networks (Wi-Fi + mobile hotspot).