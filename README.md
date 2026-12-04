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
│   ├── manager.py          # RoomManager + sid index + sweeper (reused from draw_hunt)
│   ├── player.py           # Player model (user_id, name, car_color, race state)
│   ├── room.py             # Room lifecycle, lobby settings, finish order
│   └── track.py            # Deterministic track layout generator (fuel, boosters, obstacles)
├── sockets/
│   ├── __init__.py
│   ├── common.py           # Shared socket helpers/guards (reused from draw_hunt)
│   ├── connection.py       # Connect/disconnect + grace period (reused from draw_hunt)
│   ├── lobby.py            # Create/join room, car color picker, start race
│   ├── director.py         # Countdown & race timer background greenlets
│   └── race.py             # Hot-path position relay + finish validation
├── static/
│   ├── css/
│   │   └── style.css       # Lobby UI + top HUD tiles styling
│   └── js/
│       ├── identity.js     # Persistent user_id & name (reused from draw_hunt)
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
   - Open a second **Incognito** window (so `localStorage` generates a distinct `user_id`), join with the 4-letter room code, pick another color, and click **Start Race**.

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
