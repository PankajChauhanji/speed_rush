# Speed GT — Real-Time Multiplayer Group Racing Game

**Speed GT** is a lightweight, low-latency 3D multiplayer racing game built with **Flask**, **Flask-SocketIO**, and **Three.js**, designed for playing casually with friends in private rooms and deploying cleanly to **Render**.

It reuses the battle-tested room, lobby, identity, reconnection, and Render deployment foundation from **`draw_hunt`** (`app.py`, `game/manager.py`, `sockets/connection.py`, `static/js/identity.js`, `render.yaml`) and replaces the drawing canvas with a smooth 3D arcade toy-car racing engine.

## Highlights

- **Private Friend Rooms:** Create a room with a 4-letter code (no accounts, no login, no matchmaking) and start racing together when everyone is ready.
- **Toy-Car Lobby Picker:** Each player chooses a colorful toy-car paint scheme in the lobby. All cars share identical base stats for fair, casual fun.
- **Asphalt-Style Start & Controls:** Everyone launches simultaneously from the same starting line using simple keyboard controls (`Up`/`W` accelerate, `Down`/`S` brake, `Left`/`Right` or `A`/`D` steer, `Space` for full-throttle boost).
- **Shared Road Pickups:**
  - **Fuel Cans:** Driving through a fuel can refills your fuel tank. Cans never disappear for other players—everyone who passes through can collect them.
  - **Speed Boosters:** Collect booster pickups up to a capped reserve and fire them on demand with `Space`.
- **Light Road Obstacles:** Sparse standing vehicles on the track keep steering lively without frustrating physics.
- **Clean Top HUD:** Fuel and Speed Booster tiles sit prominently at the top of the screen.
- **Low-Latency First:** Client-predicted 60 FPS driving paired with compact 20 Hz WebSocket state relays and smooth remote-car interpolation.

## Documentation Index

| File | Purpose |
| :--- | :--- |
| `README.md` | Project overview, controls, local setup, and Render deployment |
| `REQUIREMENTS.md` | Functional & non-functional requirements, mechanics rules, and scope boundaries |
| `DESIGN.md` | Technical architecture, `draw_hunt` reuse map, 3D engine & low-latency netcode spec, Socket.IO contract, and state machine |
| `ROADMAP.md` | Step-by-step build phases (Phase 0–6) and multiplayer/latency testing checklist |

## Controls

| Key | Action |
| :--- | :--- |
| `Up Arrow` / `W` | Accelerate (increase speed) |
| `Down Arrow` / `S` | Brake / slow down |
| `Left Arrow` / `A` | Steer left |
| `Right Arrow` / `D` | Steer right |
| `Space` | Full throttle / activate collected Speed Booster |

## Project Structure

```text
speed_gt/
├── app.py                  # Flask + SocketIO entrypoint (reused from draw_hunt)
├── config.py               # Centralized race physics, room limits, and env vars
├── requirements.txt        # Pinned Flask, Flask-SocketIO, eventlet, gunicorn==23.0.0
├── Procfile                # Production single-worker start command
├── render.yaml             # Render Blueprint deployment config
├── game/
│   ├── __init__.py
│   ├── manager.py          # RoomManager: unique codes, sid index, sweeper, memory caps
│   ├── player.py           # Player model (user_id, name, car_color, race state)
│   ├── room.py             # Room lifecycle, lobby settings, finish order
│   └── track.py            # Deterministic track layout generator (fuel, boosters, obstacles)
├── sockets/
│   ├── __init__.py
│   ├── common.py           # Lock, broadcast, race-end helpers
│   ├── connection.py       # Connect/disconnect (stale-socket safe) + sync heartbeat
│   ├── lobby.py            # Create/join room, car color picker, start race
│   ├── director.py         # Countdown & race timer background greenlets
│   └── race.py             # Hot-path position relay + finish validation
├── static/
│   ├── css/
│   │   └── style.css       # Lobby UI + top HUD tiles styling
│   └── js/
│       ├── identity.js     # Per-tab user_id & name
│       ├── socket.js       # Socket.IO client wrapper (reused from draw_hunt)
│       ├── landing.js      # Create / join room page
│       ├── lobby.js        # Player roster, color picker, host controls
│       ├── hud.js          # Top HUD tiles (Fuel, Speed Boosters, position, speed)
│       ├── physics.js      # Client-side arcade car physics, fuel, boost, collisions
│       ├── scene3d.js      # Three.js renderer, procedural toy cars, road, pickups
│       └── net_sync.js     # 20 Hz state sender + remote car interpolation
└── templates/
    ├── index.html          # Landing page (Create / Join with 4-letter code)
    └── room.html           # Lobby view + fullscreen 3D race canvas + finish overlay
```

## Quick Start (Local Development)

Requires **Python 3.10+** (Python 3.12 recommended to match `render.yaml`).

1. **Create a virtual environment and install dependencies:**
   ```bash
   python -m venv venv
   source venv/bin/activate      # Windows: venv\Scripts\activate
   pip install -r requirements.txt
   ```
2. **Run the server:**
   ```bash
   python app.py
   ```
3. **Test multiplayer locally:**
   - Open `http://localhost:5000` in your main browser, create a room, and pick a car color.
   - Open a second **tab** (each tab is its own racer — `user_id` lives in `sessionStorage`), join with the 4-letter room code, pick another color, and click **Start Race**.
4. **Run the tests:**
   ```bash
   python -m unittest tests.test_game_logic tests.test_sockets
   ```

## Rooms, Reconnection & Cleanup

| Situation | What happens |
| :--- | :--- |
| Create room | `POST /api/create-room` reserves a unique 4-letter code. Codes of closed rooms are not reused for 15 min, so an old link never lands in a stranger's room. |
| Join by code | The landing page checks `GET /api/room/<code>` first; `/room/<code>` for a missing room redirects home with a message. |
| Refresh / network drop | The seat (and car, mid-race) is kept for `DISCONNECT_GRACE` (20 s); the same tab reattaches to it. A late `disconnect` from an old socket is ignored. |
| Same racer opened in two tabs | The newest socket takes the seat; the old tab shows "Opened somewhere else". |
| Phone slept / missed update | The page sends a `sync` heartbeat every 8 s and re-joins if the server doesn't have its socket on file or it missed a `room_update`. |
| Host drops | Crown moves after `HOST_GRACE` (6 s); immediately if the host leaves. |
| Leave / Exit | Lobby **Leave**, in-race **✕ Exit** (or `Esc`) → *Leave Room* or *Stop & Watch*, and **Leave Room** on the results screen. The race ends or returns to lobby when no unfinished racer is left. |
| Server restart / room deleted | Clients see a "Room closed" notice instead of a dead lobby. |
| Memory | Never-entered rooms are deleted after 2 min, empty rooms after 60 s, races are time-capped, live rooms are capped at 400. `GET /healthz` reports rooms / players / sockets. |

During a race, clients send their car state at 20 Hz and the server sends **one batched `cars` packet per room per tick** instead of relaying every packet to every player.

## Race Locations

The host picks a location in the lobby (it replaces the old time-of-day themes):

| Location | Look |
| :--- | :--- |
| 🇺🇸 USA — Metro City | Glass skyscrapers with setbacks, brick blocks with shops and rooftop water tanks, yellow cabs, red suspension bridge, tiled tunnel, stadium |
| 🇮🇳 India — Hill Town | Colourful 2–4 storey homes with balconies and black water tanks, temples, palms and banyans, auto-rickshaws, Howrah-style truss bridge, hill tunnel, cricket stadium |
| 🌍 Africa — Savanna & Desert | Adobe houses with roof beams, round thatched huts, acacia and baobab trees, dunes and mesas, rusty truss bridge over a dry riverbed, sandstone tunnel, market tents |
| 🇪🇺 Europe — Alpine Winter | Snowfall, half-timbered houses and chalets with snowy roofs, stone church, pine forests, the Alps, stone bridge with gate towers, Christmas market |
| 🏔️ Uttarakhand — Himalayan Climb | A real climb from Rishikesh (340 m) to Kedarnath (3,583 m): the Ganga, Devprayag, a gorge viaduct with prayer flags, a hill tunnel, Gangotri / Badrinath / Kedarnath temples, snow peaks and snowfall. The HUD shows your altitude and announces each place. |

**Load only what's used:** each location is its own script (`static/js/locations/<id>.js`). The browser downloads only the selected one — preloaded when the host picks it, or awaited during the countdown. Shared building blocks (facade textures with real floor/window sizing, walls/roofs, instanced trees, horizon, snowfall) live in `static/js/scenery_kit.js`. Adding a location = one new file + one entry in `Config.LOCATIONS`.

## Computer Racers, Sound & Controls

- **AI opponents** (`game/bots.py`): the host adds bots in the lobby (+ Easy / + Medium / + Hard, removable). A bot is a racer like any other, only driven by the server: a deliberately simple model that plays by the **same rules as a player's car**, all read from `config.py` (250 km/h cap, 380 km/h boosted; fuel that drains and limps at zero; boosts only from boost cans it collects; its own fuel/boost cans; the same traffic hit box and full/side/graze tiers; car-to-car contact and slipstream with everyone). Difficulty changes only the driver: look-ahead, reaction time, misjudgements, throttle pace and how fast it uses a boost; no catch-up, no free boosts. Bots take their grid spot in join order, finish through the same flow as players (first finisher starts the finish countdown; the race ends when every racer is done), earn awards from real stats, never host and never keep a room alive. The server drives them in the race ticker and sends them in the same batched `cars` packet. `tests/test_bots.py` checks the rules and compares bot collision results with the real client physics.
- **Collisions are tiered by how square the hit is** (checked by `tests/test_physics_collisions.py`, which runs the real `physics.js` in Node):

  | Contact | Speed kept | Effect |
  | :--- | :--- | :--- |
  | Full hit into a slower car ahead (same lane) | down to that car's speed | big shake, debris, crunch, red impact flash, strong vibration |
  | Side / partial contact with a car | ~98% | pushed apart, sparks, door bang, light shake |
  | Light graze | ~100% | nudged sideways, sparks, scrape sound |
  | Shoved from behind | +3% | small push forward |
  | Full hit on a parked vehicle | ~8% | crash |
  | Clipping / brushing a parked vehicle | 90% / 98% | sparks, small push |
- **Moving traffic**: road vehicles (sedans, vans, box trucks) drive forward in their lane at a random 40–80 km/h each, queueing 10 m behind a slower vehicle in the same lane. Their position is a pure function of race time (`game/track.py:traffic_positions`, mirrored in `static/js/traffic.js`; `tests/test_traffic.py` checks both give identical positions), so every player and every bot sees each vehicle in the same place. Bright red tail lights with a glow (unaffected by fog) keep them visible at speed. Traffic is autonomous: it never reacts to racers, and it affects a car (player or bot) only by colliding with it - near misses count for the Daredevil award but give no speed. Rear-ending a moving vehicle drops you to its speed; parked vehicles still stop you. All traffic is drawn with 9 instanced draw calls.
- Near misses and close overtakes give a short speed burst and count toward the 😮 Daredevil award.
- **Home page**: Quick Race (a room pre-filled with Easy/Medium/Hard bots) or Race with Friends (private room), plus join-by-code.
- **Sound** (`static/js/audio.js`, all procedural): 6-gear engine with shift chirps and turbo whine, wind and tyre screech, car-contact and near-miss effects, and per-location ambience (city horns, Indian birds and traffic, desert wind and insects, Alpine wind and a church bell).
- **Phone steering**: on-screen buttons. (Tilt steering still exists in `lobby.js` but is switched off for now: `TILT_ENABLED = false`.)

## Garage & Cars

- **Vehicle types** (looks only, all drive the same): GT Coupé, Muscle, Hypercar, Formula.
- **Modify Car** screen (live 3D preview, drag to rotate): paint colour + finish (gloss / metallic / matte / pearl), rim style + rim finish, livery (stripes, side stripe, race number, carbon hood, two-tone) and rear spoiler. The catalogue lives in `Config` (`CAR_MODELS`, `CAR_STYLE_FIELDS`…) and the server validates every choice.
- Cars are built procedurally in `static/js/car_models.js`: lofted bodies with wheel arches, clear-coat paint with environment reflections, tinted glass, LED head/tail lights, multi-spoke rims with brake calipers. Night driving shows a soft light pool on the road instead of beam cones.
- The last build is remembered per device (`localStorage`) and re-applied in the next room.
- Top speed 250 km/h, 380 km/h with boost (`BASE_MAX_SPEED` / `BOOST_MAX_SPEED`, shown as m/s × 5).

## Connection Reliability

- Socket.IO and Three.js are served from `static/js/vendor/` (no third-party CDN on the room page).
- The client connects with HTTP long-polling first, then upgrades to WebSocket, so it works on networks that block WebSockets.
- The room page shows "Connecting… / Joining room…" until the server confirms the seat, and a clear message if the server can't be reached.
- Invite: **Copy**, **Share** (native share sheet) and **WhatsApp**. Opening a room link joins directly with the saved name, or asks for one first.

## Performance Notes

- **Static scenery batching** (`static/js/static_batch.js`): every mesh that never moves is merged by material into one geometry per 220 m cell and its matrices are frozen. A 7 km track goes from ~3,100 meshes to ~1,100 (≈550 static batches), with per-frame CPU roughly halved.
- **Particles and skid marks** are two `InstancedMesh`es (1 draw call each instead of up to 360).
- **Adaptive resolution**: phones render at ≤1.5× pixel density without MSAA; resolution steps down if a visible, focused tab can't hold ~45 fps, and back up after sustained headroom.
- **HUD** writes to the DOM only when a value changes; minimap at ~30 Hz.
- **Netcode**: `car_state` is handled by a raw python-socketio handler (no Flask request context); the server sends one `cars` packet per room at 30 Hz with grid slots instead of user ids. The ticker idles at 2 Hz when no race is running.
- Debug in the browser console during a race: `__sr.stats()` (draw calls, meshes, pixel ratio), `__sr.fps`, `__sr.frameMs`.

Static JS/CSS URLs carry a content hash (`?v=…`) and are cached long-term; HTML and API responses are `no-store`, so after a deploy nobody runs old code.

## Environment Variables

| Variable | Purpose | Local Default |
| :--- | :--- | :--- |
| `SECRET_KEY` | Flask session secret (auto-generated on Render) | `dev-secret-change-me-in-prod` |
| `CORS_ORIGINS` | Allowed Socket.IO origins (set to Render URL in prod) | `*` |
| `PORT` | Server port | `5000` |
| `FLASK_DEBUG` | Enable debug mode (`1` or `0`) | `0` |

## Deploying on Render

Because all room state lives in memory inside a single Python process (identical to `draw_hunt`), **you must run exactly one Gunicorn worker**:

```bash
gunicorn --worker-class eventlet -w 1 --bind 0.0.0.0:$PORT wsgi:app
```

> **Use `wsgi:app`, not `app:app`.** Render adds `--preload` through `GUNICORN_CMD_ARGS`. With `app:app` the game is then loaded (and eventlet-patched) in the gunicorn *master*: the race ticker never runs in the worker, so races start but no car moves, rooms are never swept, and the master crashes on signals (`do not call blocking functions from the mainloop`). `wsgi.py` imports nothing, so the game always loads inside the worker. `/healthz` shows `ticker_age_s` (should stay under 1 s) and the `pid` it runs in.

> **Important:** Keep `gunicorn==23.0.0` pinned in `requirements.txt` (Gunicorn 26+ removed the bundled `eventlet` worker) and keep `-w 1` so friends joining the same room code always land in the same in-memory process.

### Blueprint Deployment Steps
1. Push the repository to GitHub.
2. In Render, click **New → Blueprint** and select the repository.
3. Render reads `render.yaml`, installs `requirements.txt`, generates `SECRET_KEY`, and boots the single-worker eventlet service.
4. Set `CORS_ORIGINS` to your deployed `https://<service>.onrender.com` URL.
5. Note: Render's free tier sleeps after 15 minutes of inactivity; the first visitor after sleep will wait ~30–60 seconds for a cold start.
