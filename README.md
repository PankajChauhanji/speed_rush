# Speed Rush — Real-Time Multiplayer Group Racing Game

**Speed Rush** is a lightweight, low-latency 3D multiplayer racing game built with **Flask**, **Flask-SocketIO**, and **Three.js**, designed for playing casually with friends in private rooms and deploying cleanly to **Render**.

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
speed_rush/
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
gunicorn --worker-class eventlet -w 1 --bind 0.0.0.0:$PORT app:app
```

> **Important:** Keep `gunicorn==23.0.0` pinned in `requirements.txt` (Gunicorn 26+ removed the bundled `eventlet` worker) and keep `-w 1` so friends joining the same room code always land in the same in-memory process.

### Blueprint Deployment Steps
1. Push the repository to GitHub.
2. In Render, click **New → Blueprint** and select the repository.
3. Render reads `render.yaml`, installs `requirements.txt`, generates `SECRET_KEY`, and boots the single-worker eventlet service.
4. Set `CORS_ORIGINS` to your deployed `https://<service>.onrender.com` URL.
5. Note: Render's free tier sleeps after 15 minutes of inactivity; the first visitor after sleep will wait ~30–60 seconds for a cold start.
