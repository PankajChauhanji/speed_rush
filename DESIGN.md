# Speed Rush — Technical Architecture & Game Design Specification

## 1. Tech Stack & `draw_hunt` Reuse Strategy

Speed Rush keeps **`draw_hunt`'s exact backend and deployment stack** so all room management, reconnection, and Render infrastructure work out of the box.

| Layer | Technology | Rationale |
| :--- | :--- | :--- |
| Backend | Python 3.12 + Flask 3.0.3 | Identical to `draw_hunt` |
| Real-time | Flask-SocketIO 5.4.1 + `eventlet==0.41.0` | Low-overhead WebSocket rooms & broadcast |
| Production Server | `gunicorn==23.0.0 --worker-class eventlet -w 1` | Mandatory single worker for in-memory rooms |
| 3D Engine | **Three.js** (r160+ via CDN or local `static/js/vendor/`) | Zero build step, tiny footprint, 60 FPS WebGL |
| Frontend UI | Vanilla HTML/CSS/JS | Matches `draw_hunt` — no React/Webpack needed |
| Hosting | Render (`render.yaml` + `Procfile`) | WebSocket-capable, Blueprint deploy |

### Exact File Reuse Map from `draw_hunt-main`

| `draw_hunt` File | Action in Speed Rush | Notes |
| :--- | :--- | :--- |
| `app.py` | **Reuse** | Swap `drawing, gameplay` socket registrations for `race` |
| `render.yaml`, `procfile`, `requirements.txt` | **Reuse verbatim** | Rename service to `speed_rush` in `render.yaml` |
| `game/manager.py` | **Reuse verbatim** | `RoomManager`, 4-letter codes, `sid` index, and `sweep()` need zero changes |
| `sockets/common.py` | **Reuse verbatim** | Shared error/validation helpers |
| `sockets/connection.py` | **Reuse verbatim** | Disconnect grace period & `room_update` broadcast |
| `static/js/identity.js` | **Reuse verbatim** | Change storage keys to `speed_rush_uid` / `speed_rush_name` |
| `static/js/socket.js` | **Reuse verbatim** | Socket.IO connection wrapper |
| `config.py` | **Adapt** | Keep room/lifecycle constants; replace drawing/scoring constants with racing physics & pickup constants |
| `game/player.py` | **Adapt** | Replace `score/has_guessed/is_drawer` with `car_color`, `grid_slot`, `finished`, `finish_time_ms` |
| `game/room.py` | **Adapt** | Replace drawer/word state with `track_seed`, `track_length`, `laps`, `race_start_ts`, `finish_order` |
| `sockets/lobby.py` | **Adapt** | Keep join/leave/host/sweeper; add `select_color` and race settings (`laps`/`track_length`) |
| `sockets/director.py` | **Adapt** | Replace turn/hint timer with `3-2-1-GO` countdown and finish-timeout greenlet |
| `game/words.py`, `game/scoring.py`, `sockets/drawing.py`, `sockets/gameplay.py`, `static/js/canvas.js`, `static/js/board.js`, `static/js/chat.js` | **Remove** | Replaced by `game/track.py`, `sockets/race.py`, and `static/js/{scene3d,physics,net_sync,hud}.js` |

---

## 2. Low-Latency Multiplayer Architecture

Latency is the make-or-break factor for a browser racing game hosted on Render (where round-trip time between friends can be 40–150 ms).

### Why "Client-Predicted Physics + Server Relay" Beats Pure Server Physics
Running full 60 Hz 3D physics on a single-process Python `eventlet` server on Render's free tier would introduce input lag (waiting for RTT on every steer/throttle keypress) and CPU jitter under 8 players. Because this is a **casual friends-only game** (not a competitive ranked esport), the optimal architecture is:

```text
Player A Browser (60 FPS local physics)
    │  emit('car_state', compact_dict) @ 20 Hz (every 50ms)
    ▼
Flask-SocketIO Server (Hot Path: blind relay to room, include_self=False)
    │  broadcast('car_state', ...)
    ▼
Player B..N Browsers (60 FPS render + 100ms interpolation buffer)
```

### Three Event Paths (Mirroring `draw_hunt`'s Philosophy)
1. **Hot Path (`car_state` — relay only):**
   - Client sends its own car state every **50 ms (20 Hz)** only while `state == "RACING"`.
   - Server does **zero physics math** on this event—it stamps server time (optional) and immediately calls `socketio.emit("car_state", payload, to=code, include_self=False)`.
   - Payload uses short keys to keep packets ~65 bytes:
     ```json
     {"u": "u_abc123", "x": 1.42, "z": 312.8, "v": 48.5, "yaw": -0.06, "b": 1}
     ```
     - `u`: `user_id` (or compact 1-byte `slot` index `0..7` assigned at race start to shrink packets even further!)
     - `x`: lateral lane position (meters, e.g. `-6.0` to `+6.0`)
     - `z`: forward track distance (meters, `0` to `track_length`)
     - `v`: current forward speed (m/s)
     - `yaw`: visual steering angle (radians)
     - `b`: `1` if speed booster flame is active, `0` otherwise
2. **Authoritative Race Path (`start_race`, `lap_complete`, `race_finish`):**
   - Server generates the deterministic `track_seed` and `track_layout` once per race.
   - Server controls the synchronized `3-2-1-GO` start timestamp (`race_start_ts`).
   - Server records official `finish_order` and `finish_time_ms` when clients emit `race_finish` (with a basic sanity check that elapsed time is physically plausible given track length and max boosted speed).
3. **Lifecycle Path (`connect`, `disconnect`, `join_room`, `select_color`):**
   - Handled identically to `draw_hunt` with a 15-second reconnect grace period.

### Making Remote Cars Look Silky Smooth (Client Interpolation)
- Each remote car stores a tiny ring buffer of its last 3 received snapshots `(t_recv, x, z, yaw, v, b)`.
- The renderer displays remote cars **~80–100 ms behind real time**, smoothly linearly interpolating (`lerp`) between the two snapshots bracketing `now - 90ms`.
- If a packet arrives late (brief Wi-Fi spike), the client gently extrapolates forward using the last known velocity `v` for up to 200 ms, then smoothly blends back when the next packet arrives—zero teleporting or stuttering.

### Force WebSocket Transport
In `static/js/socket.js`, configure Socket.IO to prefer pure WebSockets so Render doesn't fall back to high-latency HTTP long-polling:
```javascript
const socket = io({ transports: ["websocket", "polling"], upgrade: true });
```

---

## 3. 3D World, Track & Toy-Car Design (Three.js)

### 3.1 Coordinate System & Track Geometry
To keep 3D rendering ultra-fast, steering intuitive, and networking trivial:
- **Track layout:** A wide, straight-or-gently-curving multi-lane highway (e.g., **4 lanes**, total road width `14` units, `x ∈ [-7, +7]`) extending along the `-Z` axis (or `Z` from `0` to `TRACK_LENGTH`, e.g. `2400` units ≈ 70–90 seconds per race).
- **Why a straight/gentle-S-curve highway works best for v1:**
  - Every player sees the starting line, upcoming fuel cans, boosters, and standing cars clearly down the road—just like classic arcade Asphalt sprints.
  - Visual variety comes from colorful roadside props (low-poly trees, distance markers, start/finish checkered gantry arches, road stripes, and gentle elevation/hill waves if desired) using **Three.js `InstancedMesh`** so the entire track renders in under 15 draw calls.

### 3.2 Procedural Toy-Car Model
No external 3D `.glb` files needed—each car is a `THREE.Group` assembled from ~10 primitives:
- **Lower chassis:** Rounded/beveled box in the player's chosen `car_color`.
- **Cabin / roof:** Slightly smaller box on top in white/cream with dark-tinted windshield strips.
- **4 chunky wheels:** Black cylinders with bright white hubcaps that rotate proportionally to `speed * dt` and turn slightly with `steer`.
- **Headlights & brake lights:** Two emissive yellow dots in front; two red dots in back that brighten when braking (`Down`/`S`).
- **Boost exhaust:** Two glowing cyan/orange cones behind the rear bumper that scale up when `Space` boost is active.
- **Floating nametag:** Lightweight HTML/Canvas sprite above remote cars showing player name and live distance/position.

### 3.3 Shared Pickups & Sparse Obstacles (`game/track.py`)
When the host starts a race, the server generates a deterministic `track_layout` (list of `{id, type, lane_x, z}`) and sends it in the `race_countdown` payload. Every client renders the exact same road items:

| Item Type | Placement Rules | Player Interaction | Shared Across Players? |
| :--- | :--- | :--- | :--- |
| **Fuel Can** (bright red/yellow jerrycan, spinning) | Every `~220–280` units, placed in random lanes with guaranteed reachability | Driving within pickup radius (`1.6` units) adds `+30%` fuel (clamped to `100%`) | **Yes.** Never despawns for other players. Local client marks `can.id` as collected (dims/fades it slightly for *this* player only so they know they took it) and never double-triggers it on the same pass. |
| **Speed Booster** (glowing cyan chevron/orb, bobbing) | Every `~300–380` units, staggered away from fuel cans | Driving within pickup radius adds `+1` boost charge if `boost_charges < MAX_BOOST_CHARGES` (3) | **Yes.** Never despawns for other players. Local client dims it for this player after pickup. |
| **Standing Vehicle** (neutral grey/white/beige parked toy van or sedan) | Sparse: ~1 obstacle every `~180–240` units, **never** blocking more than 2 of the 4 lanes at the same `z`, and **never** within 120 units of the start line or inside a pickup | AABB collision reduces speed by `45%`, nudges car away from obstacle, triggers `0.6s` bump flash/grace | Static for all players; cars pass through other *player* cars (ghosted car-to-car collision in v1) so network jitter never causes unfair physics pinballing. |

> **Design Note on Car-to-Car Collisions:** Keeping player-to-player cars non-colliding (ghosted) in v1 is a deliberate low-latency trick used by many web racers. With 80–150 ms ping, physical player-to-player bumping causes rubber-banding and frustration. Standing road obstacles still provide solid collision dodging!

---

## 4. Arcade Physics & Tuning Constants (`config.py`)

All gameplay tuning lives in `config.py` and is sent to clients in the `race_countdown` payload so server and clients stay 100% in sync:

| Constant | Default Value | Description |
| :--- | :--- | :--- |
| `MAX_PLAYERS` | `8` | Max racers per room (fits comfortably on starting grid) |
| `TRACK_LENGTH` | `2400` | Track length in meters (~75s race at average speed) |
| `ROAD_HALF_WIDTH` | `7.0` | Playable road from `x = -7.0` to `+7.0` (4 lanes of `3.5`m) |
| `BASE_MAX_SPEED` | `36.0` | Normal top speed (m/s) — identical for all players |
| `BOOST_MAX_SPEED` | `52.0` | Full-throttle boosted top speed (m/s, ~+44%) |
| `LIMP_MAX_SPEED` | `12.0` | Max speed when fuel hits `0%` (lets player reach next can) |
| `ACCEL_RATE` | `18.0` | Forward acceleration when holding `Up`/`W` (m/s²) |
| `BRAKE_RATE` | `28.0` | Deceleration when holding `Down`/`S` (m/s²) |
| `COAST_DECEL` | `6.0` | Natural rolling slowdown when no throttle pressed (m/s²) |
| `STEER_SPEED` | `11.0` | Lateral lane-change speed (m/s) |
| `FUEL_MAX` | `100.0` | Starting and maximum fuel |
| `FUEL_DRAIN_DRIVE` | `2.6` | Fuel drained per second while accelerating |
| `FUEL_DRAIN_BOOST` | `4.5` | Fuel drained per second while boosting |
| `FUEL_CAN_REFILL` | `30.0` | Fuel restored per fuel can |
| `MAX_BOOST_CHARGES` | `3` | Maximum speed booster tiles a player can hold at once |
| `BOOST_DURATION_SEC` | `2.5` | Duration of each activated speed booster charge |
| `OBSTACLE_SPEED_MULT` | `0.55` | Speed multiplier on hitting a standing vehicle |
| `STATE_SEND_HZ` | `20` | Client position broadcast rate (every 50 ms) |
| `FINISH_GRACE_SEC` | `20` | Seconds remaining players have to finish after 1st place crosses |

### Car Color Palette (Lobby Picker)
8 high-contrast toy colors defined in `config.py`:
`#ef4444` (Cherry Red), `#3b82f6` (Cobalt Blue), `#eab308` (Sunny Yellow), `#22c55e` (Lime Green), `#f97316` (Tangerine), `#a855f7` (Grape Purple), `#06b6d4` (Sky Cyan), `#ec4899` (Bubblegum Pink).

---

## 5. Top HUD Layout Specification

The HUD is a lightweight HTML/CSS overlay positioned at the **top** of the fullscreen Three.js canvas (`pointer-events: none`), keeping the road ahead unobstructed:

- **Top-Left Tile — Position & Progress:**
  - Live rank badge (`1st / 5`) + mini progress bar showing your car's dot and friends' colored dots along the track.
- **Top-Center Tiles — Fuel & Speed Boosters (Primary Focus):**
  - **Fuel Tile:** Icon + segmented/smooth horizontal bar (`0–100%`). Shifts Green (`>50%`) → Amber (`25–50%`) → Pulsing Red (`<25%`). Shows `"LOW FUEL!"` badge below 20%.
  - **Speed Booster Tile:** 3 distinct glowing slot tiles (`[⚡] [⚡] [ ]`) matching `MAX_BOOST_CHARGES`. Pressing `Space` illuminates the active slot with a draining countdown bar and `"BOOST!"` indicator.
- **Top-Right Tile — Speedometer & Controls Hint:**
  - Digital km/h readout (mapped cleanly from `v`) + subtle toggleable key hint (`↑↓←→` + `SPACE`).

---

## 6. Core Data Models (Server State)

```python
@dataclass
class Player:
    user_id: str
    name: str
    sid: str
    car_color: str = "#ef4444"
    grid_slot: int = 0                 # 0..7 starting line position
    connected: bool = True
    disconnected_at: float | None = None
    finished: bool = False
    finish_time_ms: int | None = None
    last_z: float = 0.0                # for live rank/reconnect snapshot

@dataclass
class Room:
    code: str
    host_id: str
    players: dict[str, Player]
    state: str = "LOBBY"               # LOBBY | COUNTDOWN | RACING | FINISHED
    track_length: int = 2400
    track_seed: int = 0
    track_items: list[dict] = ...      # generated by game/track.py
    race_start_ts: float | None = None # Unix timestamp when GO! fires
    finish_order: list[str] = ...      # list of user_ids in finish order
```

---

## 7. Socket.IO Event Contract

### Client → Server

| Event | Payload | Action |
| :--- | :--- | :--- |
| `join_room` | `{code, name, user_id}` | Add or reattach player; return full `room_state` |
| `select_color` | `{code, color}` | Validate against `CAR_COLORS`; broadcast `room_update` |
| `update_settings` | `{code, track_length}` | Host only; update track preset in lobby |
| `start_race` | `{code}` | Host only; assign grid slots, generate track, start `3-2-1` countdown |
| `car_state` | `{code, s, x, z, v, yaw, b}` | **Hot path:** relay immediately to room (`include_self=False`) |
| `race_finish` | `{code, client_ms}` | Mark player finished, compute server elapsed time, check if race ended |
| `return_to_lobby` | `{code}` | Host only; reset race state back to `LOBBY` for rematch |
| `leave_room` | `{code}` | Graceful exit |

### Server → Client

| Event | Payload | Meaning |
| :--- | :--- | :--- |
| `room_joined` | `{room, you}` | Confirmation + full room snapshot |
| `room_update` | `{code, host_id, state, players, settings}` | Roster, car colors, or host changed |
| `race_countdown` | `{countdown_sec, track_length, items, physics, grid}` | Load 3D track, place cars on starting line, show `3-2-1` |
| `race_go` | `{server_ts}` | Unlock controls; start race timer |
| `car_state` | `{s, x, z, v, yaw, b}` | Update remote car interpolation buffer |
| `player_finished` | `{user_id, name, car_color, place, time_ms}` | Toast notification + update finish board |
| `race_ended` | `{results}` | Show casual podium / finish summary overlay |
| `error` | `{message}` | Invalid code, room full, or non-host action |

---

## 8. Race State Machine

```text
LOBBY ──(host: start_race)──► COUNTDOWN (3s) ──(timer)──► RACING
  ▲                                                          │
  │                                  (all finished OR 20s grace after 1st)
  │                                                          ▼
  └──────────────(host: return_to_lobby)───────────────── FINISHED
```

---

## 9. Edge Cases & Resilience

| Scenario | Handling |
| :--- | :--- |
| **Player refreshes during lobby** | Reconnects via `localStorage` `user_id` within 15s grace; keeps name, color, and host status. |
| **Player disconnects mid-race** | Car fades/pauses on other screens; race continues uninterrupted for everyone else. |
| **Late joiner while race is running** | Joins as a spectator (free camera or follow-leader view) and automatically joins the grid on the next race. |
| **Host disconnects mid-race** | Next connected player is promoted to host so they can trigger **Race Again** after finish. |
| **Tab switched to background** | `requestAnimationFrame` pauses in background tabs; clamp `dt = Math.min(rawDt, 0.05)` so cars never teleport through obstacles on tab return. |
| **High-latency spike (>300ms)** | Remote car caps dead-reckoning at 200ms and eases smoothly into the next received snapshot. |
| **Player runs out of fuel** | Speed smoothly caps at `LIMP_MAX_SPEED` (12 m/s) instead of stopping dead, guaranteeing they can always reach the next fuel can. |
| **Player tries to farm one fuel can** | Each pickup ID is tracked in a local `Set` per player; once collected, it cannot be collected again on that pass. |
