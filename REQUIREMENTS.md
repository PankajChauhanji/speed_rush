# ToyRush 3D — Product Requirements Document (PRD)

## 1. Product Vision & Goals

ToyRush 3D is a lightweight, browser-based 3D multiplayer racing game built with **Flask + Flask-SocketIO** for small groups of friends. Players create a private room, share a short room code, pick colorful toy cars, and race simultaneously from the same starting line.

### Core Principles
- **Friends-Only Casual Fun:** Zero accounts, zero global rankings, zero ELO/MMR, zero database overhead.
- **Instant Access:** Runs in any modern desktop browser via URL; no downloads or installs.
- **Smoothness Over Realism:** Arcade physics, simple procedural toy-car 3D graphics, and low-latency state syncing so the race feels responsive even over average home internet connections.
- **Reuse `draw_hunt` Core:** Carry over the existing room lifecycle, 4-letter room codes, reconnection grace periods, host migration, and Render deployment configuration so development focuses almost entirely on the 3D racing experience.

---

## 2. Target Audience & Session Profile

| Attribute | Target Specification |
| :--- | :--- |
| Players per room | 2 to 8 players (configurable cap up to 10; 1-player practice/solo test supported in dev) |
| Session length | 1.5 to 3 minutes per race, with instant "Race Again" in the same room |
| Platform | Desktop web browsers (Chrome, Firefox, Edge, Safari) with keyboard controls |
| Hosting | Single-process Python web service on Render (free or starter tier) |

---

## 3. Functional Requirements

### 3.1 Room Creation, Joining & Lobby (Reused from `draw_hunt`)
- **FR-01 — Create Room:** Any visitor can create a private room and receive a unique 4-letter code (unambiguous alphabet excluding `I` and `O`). The creator becomes the room host.
- **FR-02 — Join by Code:** Friends enter a nickname (max 20 chars) and the 4-letter code (or open `/room/<CODE>` directly) to join the live lobby.
- **FR-03 — Car Color Selection:** Each player in the lobby selects their toy car's color from a curated palette of bright, distinct colors (e.g., Red, Blue, Yellow, Green, Orange, Purple, Cyan, Pink). Multiple players may pick any available color (or optionally warn/highlight duplicates while keeping selection effortless).
- **FR-04 — Host Controls:** The host can configure simple race presets (e.g., Track Length: Short / Medium / Long, or 1–3 Laps) and click **Start Race** once ready.
- **FR-05 — Host Migration & Reconnection:** If a player refreshes or briefly drops (within the 15-second grace period), their stable client `user_id` reattaches them. If the host leaves, host privileges automatically transfer to the next connected player.

### 3.2 Race Start & Controls
- **FR-06 — Simultaneous Starting Grid:** All players spawn side-by-side (or in a compact 2-row grid if >4 players) on the exact same starting line, Asphalt-style, facing down the track.
- **FR-07 — Synchronized Countdown:** A server-synchronized `3 — 2 — 1 — GO!` countdown locks movement until `GO!` so every player starts at the same moment regardless of load time.
- **FR-08 — Simple Arcade Controls:**
  - `Up Arrow` / `W`: Accelerate (increase speed up to max base speed).
  - `Down Arrow` / `S`: Brake / slow down (reduce speed; gentle reverse only if stopped, optional).
  - `Left Arrow` / `A` and `Right Arrow` / `D`: Steer smoothly left and right across the road width.
  - `Spacebar`: Full throttle / engage Speed Booster when boost charges are available.

### 3.3 Core Racing Mechanics
- **FR-09 — Equal Vehicle Performance:** Every car has the exact same acceleration curve, handling, and base maximum speed. Car color is purely cosmetic.
- **FR-10 — Shared Starting Fuel:** Every player starts the race with the exact same fuel level (e.g., 100%). Fuel drains steadily while accelerating and at a higher rate while boosting.
- **FR-11 — Multi-Player Fuel Cans:**
  - Bright, clearly visible fuel cans are placed along the road.
  - Driving through a fuel can increases the player's fuel (capped at 100%).
  - **Shared availability:** A fuel can does **not** disappear for other players when collected—every player who drives through that spot can pick it up.
  - To prevent a single player from stopping on top of one can to farm infinite fuel, each can grants fuel once per player per pass (re-arming on the next lap or after a short per-player cooldown).
- **FR-12 — Low / Empty Fuel Behavior:**
  - When fuel drops below a warning threshold (e.g., 25%), the Fuel HUD tile pulses/highlights.
  - If fuel hits `0%`, the car does **not** permanently die or disconnect—it drops to a slow "limp/coast" speed so the player can still limp forward to the next fuel can and stay in the fun.
- **FR-13 — Speed Boosters (Capped Reserve):**
  - Glowing speed-booster pickups are placed along the road (also collectible by every player who passes through them, without despawning for others).
  - Collecting a booster adds 1 charge (or +25% boost meter) up to a strict maximum cap (e.g., **max 3 booster charges**). Pickups collected while at max cap are simply ignored.
  - Pressing `Spacebar` consumes a booster charge (or drains the boost meter while held) to push the car above normal max speed for a short burst (e.g., +45% top speed for 2.5 seconds) with visual feedback (speed lines / exhaust trail / slight FOV kick).
- **FR-14 — Road Obstacles (Standing Vehicles):**
  - A small, well-spaced number of stationary (parked/standing) vehicles are placed in specific lanes along the track—sparse enough to keep the road readable and fun, never cluttered.
  - Colliding with a standing vehicle causes a brief speed drop and a gentle sideways/backward bump (no complex crashes, flipping, or elimination) plus brief post-bump invulnerability (~0.6s) so cars never get stuck.
- **FR-15 — Track Boundaries:** Soft guardrails/curbs along the left and right edges keep cars on the road; brushing a rail gently slows the car and nudges it inward rather than trapping it.

### 3.4 Visuals & Top HUD
- **FR-16 — Toy-Car Aesthetics:** Simple, vibrant, low-poly toy cars built procedurally in 3D (colored chassis, white/tinted cabin, 4 chunky wheels, headlights, brake lights, floating player nametag above each car).
- **FR-17 — Top HUD Tiles:**
  - Prominent, glanceable tiles anchored at the **top** of the viewport:
    1. **Fuel Tile:** Shows current fuel bar/percentage with color state (green → amber → flashing red).
    2. **Speed Booster Tile:** Shows collected booster charges as discrete lit tiles/slots (e.g., 3 slots `[⚡][⚡][ ]`) up to the cap, plus an active boost glow when `Space` is engaged.
  - Compact secondary race info at the top corners: live position (`2 / 6`), progress/lap (`Lap 1/2` or `%`), and speedometer.

### 3.5 Race Finish & Replay Loop
- **FR-18 — Casual Finish Screen:** As players cross the finish line, their finish order and race time are recorded. Once all players finish (or a short 20-second finish countdown expires after 1st place crosses), a lighthearted finish overlay shows everyone's placement and car color.
- **FR-19 — Instant Rematch:** The host clicks **Back to Lobby** or **Race Again** to immediately start another race without recreating the room or re-sharing the code.

---

## 4. Non-Functional Requirements

| Category | Requirement |
| :--- | :--- |
| **Latency & Feel** | Local car controls respond with **0 ms perceived input lag** (100% client-side prediction). Remote cars update smoothly at 60 FPS via interpolation over 15–20 Hz WebSocket relays. |
| **Bandwidth** | Each client sends ≤ 20 small JSON packets/sec (~60–80 bytes each), keeping total room traffic well under 15 KB/s even with 8 players. |
| **Frame Rate** | Stable 60 FPS on integrated laptop GPUs (no heavy textures, shadows optional/lightweight, procedural low-poly geometry only). |
| **Deployment** | Runs on Render free/starter tier using a single Gunicorn + eventlet worker (`-w 1`), zero external database, zero build pipeline required for frontend JS. |
| **Simplicity** | Vanilla JavaScript + Three.js ES module (CDN or vendored static file) matching `draw_hunt`'s zero-bundler frontend philosophy. |

---

## 5. Explicitly Out of Scope (v1)

To keep the project clean, fast to build, and true to "group fun":
- User accounts, authentication, or persistent profiles.
- Global leaderboards, ratings, ELO, or database storage.
- Realistic suspension physics, drifting/gearboxes, car upgrades, or destructible vehicles.
- Voice chat or heavy asset downloads (`.glb` models, high-res skyboxes, audio packs).
- Public matchmaking or room browser.
