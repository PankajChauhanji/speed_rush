"""
Room state machine for Speed Rush.

States: LOBBY -> COUNTDOWN -> RACING -> FINISHED -> (LOBBY | COUNTDOWN)

Identity rules that keep a room consistent:
  * A player is keyed by user_id (one per browser tab, see static/js/identity.js).
  * Each player has exactly one live socket (``sid``). A newer socket for the
    same user_id takes the seat over; the old one is told and detached.
  * Only the player's *current* sid can mark them disconnected, so a late
    disconnect from an old socket never knocks a reconnected player offline.
"""
import logging
import math
import random
import time

from config import Config
from . import bots as botlib
from .player import Player
from .track import generate_track_items, traffic_positions

log = logging.getLogger("speed_rush.room")


RACE_STATES = ("COUNTDOWN", "RACING")


def _safe_num(val, lo, hi, cast):
    """Client-reported number -> clamped value; junk becomes ``lo``."""
    try:
        num = float(val)
    except (TypeError, ValueError):
        return cast(lo)
    if not math.isfinite(num):
        return cast(lo)
    return cast(min(hi, max(lo, num)))


class Room:
    def __init__(self, code: str, host_id: str, now: float | None = None):
        now = now if now is not None else time.time()
        self.code: str = code
        # The creator is reserved as host until they arrive (see add_or_reattach_player).
        self.host_id: str = host_id
        self.created_at: float = now
        self.players: dict[str, Player] = {}
        self.state: str = "LOBBY"

        self.track_preset: str = Config.DEFAULT_TRACK_PRESET
        self.track_length: int = Config.TRACK_PRESETS[self.track_preset]["length"]
        self.location: str = Config.DEFAULT_LOCATION
        self.track_seed: int = 0
        self.track_items: list[dict] = []

        self.race_gen: int = 0
        self.race_start_ts: float | None = None
        self.finish_order: list[str] = []
        self.finish_grace_started: bool = False
        self.last_results: list[dict] | None = None
        # Nobody has entered yet: counts as empty from birth so an abandoned
        # create is reaped (game/manager.py).
        self.empty_since: float | None = now
        self.ever_joined: bool = False
        self.host_arrived: bool = False
        # Bumped on every room_update broadcast; clients compare it in the
        # heartbeat to detect a missed update.
        self.version: int = 0
        # Per-race AI drivers (user_id -> BotDriver) and cached item lists.
        self.bot_drivers: dict = {}
        self._bot_obstacles: list = []
        self._bot_pickups: list = []

    # ---------- player roster ----------
    def get_player(self, user_id: str) -> Player | None:
        return self.players.get(user_id)

    def has_connected(self) -> bool:
        """Any HUMAN connected (bots never keep a room alive)."""
        return any(p.connected and not p.is_bot for p in self.players.values())

    def humans(self) -> list[Player]:
        return [p for p in self.players.values() if not p.is_bot]

    # ---------- computer opponents ----------
    def add_bot(self, level: str) -> tuple[Player | None, str | None]:
        if self.state not in ("LOBBY", "FINISHED"):
            return None, "Add computer racers before the race starts."
        if len(self.players) >= Config.MAX_PLAYERS:
            return None, f"The grid is full ({Config.MAX_PLAYERS} cars)."
        level = level if level in botlib.LEVELS else botlib.DEFAULT_LEVEL
        rng = random.Random()
        taken = {p.name for p in self.players.values()}
        count = sum(1 for p in self.players.values() if p.is_bot)
        name, model, style = botlib.pick_identity(taken, count, rng)
        uid = "bot_" + "%08x" % rng.getrandbits(32)
        full_style = Config.default_car_style()
        full_style.update(style)
        bot = Player(
            user_id=uid, name=name, sid=None, car_color=self._pick_default_color(),
            car_model=model, car_style=full_style, grid_slot=self._next_grid_slot(),
            connected=True, is_bot=True, bot_level=level,
        )
        self.players[uid] = bot
        return bot, None

    def remove_bot(self, user_id: str) -> bool:
        p = self.players.get(user_id)
        if not p or not p.is_bot or self.state not in ("LOBBY", "FINISHED"):
            return False
        del self.players[user_id]
        return True

    def _traffic_now(self, elapsed: float) -> list[dict]:
        """Every road vehicle where it is right now, sorted by z (never raises)."""
        try:
            pos = traffic_positions(self._bot_obstacles, elapsed)
            traffic = [{"id": o["id"], "x": o["x"], "z": pos[o["id"]][0], "v": pos[o["id"]][1]}
                       for o in self._bot_obstacles]
        except Exception:  # never let traffic stop the race: treat it as standing still
            log.exception("room %s: traffic positions failed", self.code)
            traffic = []
            for o in self._bot_obstacles:
                try:
                    traffic.append({"id": o["id"], "x": float(o["x"]), "z": float(o["z"]), "v": 0.0})
                except (KeyError, TypeError, ValueError):
                    continue
        traffic.sort(key=lambda o: o["z"])
        return traffic

    def _racer_cars(self, now: float) -> list[dict]:
        """Every racer on track as {"id","x","z","v"}; humans extrapolated to ``now``."""
        cars = []
        for p in self.players.values():
            if p.spectator or p.net_state is None:
                continue
            x, z, v = p.net_state[0], p.net_state[1], p.net_state[2]
            if not p.is_bot and p.last_state_at:
                z += v * min(0.25, max(0.0, now - p.last_state_at))  # their packet is a little old
            cars.append({"id": p.user_id, "x": x, "z": z, "v": v})
        return cars

    def step_bots(self, dt: float, now: float | None = None) -> list[dict]:
        """Drive every bot one tick. Returns finish infos for bots that crossed the line.

        Bots see exactly what a player sees: the same moving traffic, their own
        fuel/boost cans and every other racer. One failing bot is logged and
        skipped for this tick; it never stops the others.
        """
        if self.state != "RACING" or not self.bot_drivers:
            return []
        now = now if now is not None else time.time()
        traffic = self._traffic_now(now - (self.race_start_ts if self.race_start_ts is not None else now))
        traffic_z = [o["z"] for o in traffic]
        cars = self._racer_cars(now)
        finished = []
        for uid, drv in list(self.bot_drivers.items()):
            p = self.players.get(uid)
            if p is None or p.spectator:
                continue
            try:
                others = [c for c in cars if c["id"] != uid]
                drv.step(dt, traffic, traffic_z, self._bot_pickups, others, self.track_length)
                if not all(math.isfinite(val) for val in (drv.x, drv.z, drv.v)):
                    raise ValueError("non-finite bot state")
            except Exception:
                log.exception("room %s: bot %s failed this tick", self.code, p.name)
                continue
            if not p.finished:
                p.last_z = drv.z
            p.net_state = drv.net_state()
            p.net_dirty = True
            if drv.finished and not p.finished:
                info = self.record_finish(uid, stats=dict(drv.stats), now=now)
                if info:
                    finished.append(info)
        return finished

    def connected_racers(self) -> list[Player]:
        return [p for p in self.players.values() if p.connected and not p.spectator]

    def _pick_default_color(self) -> str:
        used = {p.car_color for p in self.players.values()}
        for hex_color in Config.CAR_COLOR_HEXES:
            if hex_color not in used:
                return hex_color
        return Config.CAR_COLOR_HEXES[len(self.players) % len(Config.CAR_COLOR_HEXES)]

    def _next_grid_slot(self) -> int:
        used = {p.grid_slot for p in self.players.values()}
        slot = 0
        while slot in used:
            slot += 1
        return slot

    def add_or_reattach_player(
        self, user_id: str, name: str, sid: str, now: float | None = None
    ) -> tuple[Player | None, str | None, str | None]:
        """Seat a player or reattach their existing seat to a new socket.

        Returns (player, error, replaced_sid). ``replaced_sid`` is the previous
        live socket of the same user_id (another tab / stale socket) which the
        caller must detach.
        """
        now = now if now is not None else time.time()
        clean_name = " ".join((name or "").split())[: Config.NAME_MAX_LEN]
        if not clean_name:
            return None, "Please enter a name.", None

        existing = self.players.get(user_id)
        if existing is not None:
            replaced = existing.sid if existing.sid and existing.sid != sid else None
            existing.sid = sid
            existing.name = clean_name
            existing.connected = True
            existing.disconnected_at = None
            self.empty_since = None
            self.ever_joined = True
            return existing, None, replaced

        if len(self.players) >= Config.MAX_PLAYERS:
            return None, f"Room is full (max {Config.MAX_PLAYERS} players).", None

        player = Player(
            user_id=user_id,
            name=clean_name,
            sid=sid,
            car_color=self._pick_default_color(),
            car_model=Config.DEFAULT_CAR_MODEL,
            grid_slot=self._next_grid_slot(),
            connected=True,
            # Late joiners watch the current race and line up for the next one.
            spectator=self.state in RACE_STATES,
        )
        self.players[user_id] = player
        self.empty_since = None
        self.ever_joined = True

        if user_id == self.host_id:
            self.host_arrived = True
        elif self.host_id not in self.players:
            # The creator keeps the crown reserved for a short while after
            # creating the room (their page may still be loading); after that,
            # or once they have been and gone, the first one in takes it.
            reserved = (
                not self.host_arrived
                and now - self.created_at < Config.UNJOINED_ROOM_TTL
            )
            if not reserved:
                self.host_id = user_id
                self.host_arrived = True
        return player, None, None

    def mark_disconnected(self, user_id: str, sid: str | None = None, now: float | None = None) -> bool:
        """Mark a player offline. With ``sid``, only if it is still their live socket."""
        player = self.players.get(user_id)
        if not player:
            return False
        if sid is not None and player.sid != sid:
            return False
        now = now if now is not None else time.time()
        player.connected = False
        player.disconnected_at = now
        player.sid = None
        player.net_dirty = False
        if not self.has_connected():
            self.empty_since = now
        return True

    def remove_player(self, user_id: str, now: float | None = None) -> Player | None:
        player = self.players.pop(user_id, None)
        if not self.has_connected() and self.empty_since is None:
            self.empty_since = now if now is not None else time.time()
        if player is not None and user_id == self.host_id:
            self.reassign_host()
        return player

    def reassign_host(self) -> str | None:
        for uid, p in self.players.items():
            if p.connected and not p.is_bot:
                self.host_id = uid
                return uid
        for uid, p in self.players.items():
            if not p.is_bot:
                self.host_id = uid
                return uid
        return None

    def forfeit(self, user_id: str) -> bool:
        """A racer quits the current race but stays in the room to watch."""
        if self.state not in RACE_STATES:
            return False
        player = self.players.get(user_id)
        if not player or player.spectator or player.finished:
            return False
        player.spectator = True
        player.net_state = None
        player.net_dirty = False
        return True

    def race_outcome(self) -> str | None:
        """What a roster change means for a race in progress.

        "lobby"  - countdown/race has no racers left: go back to lobby.
        "finish" - every remaining racer has finished: end the race now.
        None     - keep going.
        """
        if self.state not in RACE_STATES:
            return None
        # A racer who dropped is still in the race until the sweeper removes
        # them after DISCONNECT_GRACE, so a refresh never cancels a race.
        # Bots race like everyone else (the race waits for them to finish, up
        # to the finish grace), but a room with no humans left has no audience.
        racers = [p for p in self.players.values() if not p.spectator]
        if not any(not p.is_bot for p in racers):
            if self.state == "RACING" and self.finish_order:
                return "finish"
            return "lobby"
        if self.state == "RACING" and all(p.finished for p in racers):
            return "finish"
        return None

    # ---------- lobby customization & settings ----------
    def set_car_color(self, user_id: str, color: str) -> bool:
        if color not in Config.CAR_COLOR_HEXES:
            return False
        player = self.players.get(user_id)
        if not player:
            return False
        player.car_color = color
        return True

    def set_car_style(self, user_id: str, model: str | None = None, **style) -> bool:
        """Change the vehicle type and/or any modification. Unknown values are ignored."""
        player = self.players.get(user_id)
        if not player:
            return False
        changed = False
        if model and model in Config.CAR_MODEL_IDS and model != player.car_model:
            player.car_model = model
            changed = True
        for key, value in style.items():
            spec = Config.CAR_STYLE_FIELDS.get(key)
            if spec and value in spec[0] and player.car_style.get(key) != value:
                player.car_style[key] = value
                changed = True
        return changed

    def set_track_preset(self, preset: str) -> bool:
        if preset not in Config.TRACK_PRESETS:
            return False
        self.track_preset = preset
        self.track_length = Config.TRACK_PRESETS[preset]["length"]
        return True

    def set_location(self, location: str) -> bool:
        if location not in Config.LOCATIONS or location == self.location:
            return False
        self.location = location
        return True

    # ---------- race lifecycle ----------
    def start_countdown(self) -> dict:
        self.race_gen += 1
        self.state = "COUNTDOWN"
        self.race_start_ts = None
        self.finish_order = []
        self.finish_grace_started = False

        self.track_seed = random.randint(1000, 999_999)
        self.track_items = generate_track_items(self.track_length, self.track_seed)

        # Grid in join order: bots get no special place, like any other racer.
        active_players = [p for p in self.players.values() if p.connected]
        for p in self.players.values():
            if not p.connected:
                # Offline at the start: not on the grid, never a DNF row.
                p.reset_for_race(grid_slot=p.grid_slot, spectator=True)
        self.last_results = None
        per_row = 3
        row_spacing = 9.5
        grid = []
        for idx, player in enumerate(active_players):
            player.reset_for_race(grid_slot=idx, spectator=False)
            row = idx // per_row
            col = idx % per_row
            count_in_row = min(per_row, len(active_players) - row * per_row)
            lane_x = self._starting_x(col, count_in_row)
            col_stagger = col * 1.1 if count_in_row > 1 else 0.0
            start_z = round(-(row * row_spacing + col_stagger), 2)
            grid.append({
                "slot": idx,
                "user_id": player.user_id,
                "name": player.name,
                "car_color": player.car_color,
                "car_model": player.car_model,
                "car_style": dict(player.car_style),
                "is_bot": player.is_bot,
                "x": lane_x,
                "z": start_z,
            })

        # AI drivers for this race
        self.bot_drivers = {}
        for g in grid:
            p = self.players[g["user_id"]]
            if p.is_bot:
                self.bot_drivers[p.user_id] = botlib.BotDriver(
                    p.bot_level or botlib.DEFAULT_LEVEL, g["x"], g["z"], hash((self.track_seed, p.user_id)) & 0xFFFFFFFF
                )
        self._bot_obstacles = [i for i in self.track_items if i["type"] == "obstacle"]
        self._bot_pickups = sorted((i for i in self.track_items if i["type"] in ("fuel", "boost")),
                                   key=lambda i: i["z"])

        return {
            "race_gen": self.race_gen,
            "countdown_sec": Config.COUNTDOWN_SEC,
            "track_preset": self.track_preset,
            "track_length": self.track_length,
            "track_seed": self.track_seed,
            "location": self.location,
            "items": self.track_items,
            "physics": Config.physics_payload(),
            "grid": grid,
        }

    @staticmethod
    def _starting_x(col: int, count_in_row: int) -> float:
        if count_in_row <= 1:
            return 0.0
        spacing = 4.0
        total_span = spacing * (count_in_row - 1)
        return round(total_span / 2.0 - col * spacing, 2)

    def begin_racing(self, now: float | None = None) -> float:
        self.state = "RACING"
        self.race_start_ts = now if now is not None else time.time()
        return self.race_start_ts

    def record_finish(self, user_id: str, stats: dict | None = None, now: float | None = None) -> dict | None:
        if self.state != "RACING":
            return None
        player = self.players.get(user_id)
        if not player or player.spectator or player.finished:
            return None

        now = now if now is not None else time.time()
        elapsed_ms = int(max(0.0, (now - (self.race_start_ts if self.race_start_ts is not None else now)) * 1000.0))

        min_possible_ms = int((self.track_length / (Config.BOOST_MAX_SPEED * 1.15)) * 1000.0)
        if elapsed_ms < min_possible_ms:
            elapsed_ms = min_possible_ms

        player.finished = True
        player.finish_time_ms = elapsed_ms
        player.last_z = float(self.track_length)
        if isinstance(stats, dict):
            player.stats = {
                "boosts": _safe_num(stats.get("boosts"), 0, 99, int),
                "fuel": _safe_num(stats.get("fuel"), 0, 999, int),
                "bumps": _safe_num(stats.get("bumps"), 0, 9999, int),
                "draft_sec": round(_safe_num(stats.get("draft_sec"), 0.0, 3600.0, float), 1),
                "near": _safe_num(stats.get("near"), 0, 999, int),
            }
        self.finish_order.append(user_id)

        return {
            "user_id": player.user_id,
            "name": player.name,
            "car_color": player.car_color,
            "place": len(self.finish_order),
            "time_ms": elapsed_ms,
        }

    def all_connected_racers_finished(self) -> bool:
        racers = self.connected_racers()
        return len(racers) > 0 and all(p.finished for p in racers)

    def _compute_awards(self, racers: list[Player]) -> dict[str, list[str]]:
        """Compute lighthearted, casual fun awards per player."""
        awards: dict[str, list[str]] = {p.user_id: [] for p in racers}
        finished_racers = [p for p in racers if p.finished and p.stats]
        if not finished_racers:
            return awards

        # Clean Driver (0 bumps)
        for p in finished_racers:
            if p.stats.get("bumps", 0) == 0:
                awards[p.user_id].append("🛡️ Clean Driver")

        # Turbo Addict (most boosts used, >= 2)
        top_boost = max(finished_racers, key=lambda p: p.stats.get("boosts", 0))
        if top_boost.stats.get("boosts", 0) >= 2:
            awards[top_boost.user_id].append("🚀 Turbo Addict")

        # Fuel Hunter (most fuel cans collected, >= 2)
        top_fuel = max(finished_racers, key=lambda p: p.stats.get("fuel", 0))
        if top_fuel.stats.get("fuel", 0) >= 2:
            awards[top_fuel.user_id].append("⛽ Fuel Hunter")

        # Daredevil (most near misses / close overtakes, >= 3)
        top_near = max(finished_racers, key=lambda p: p.stats.get("near", 0))
        if top_near.stats.get("near", 0) >= 3:
            awards[top_near.user_id].append("😮 Daredevil")

        # Draft Master (longest slipstream, >= 1.5s)
        top_draft = max(finished_racers, key=lambda p: p.stats.get("draft_sec", 0.0))
        if top_draft.stats.get("draft_sec", 0.0) >= 1.5:
            awards[top_draft.user_id].append("💨 Draft Master")

        return awards

    def finish_race(self) -> list[dict]:
        self.state = "FINISHED"
        racers = [p for p in self.players.values() if not p.spectator]
        awards_map = self._compute_awards(racers)

        results = []
        seen = set()
        for uid in self.finish_order:
            p = self.players.get(uid)
            if p:
                seen.add(uid)
                results.append({
                    "place": len(results) + 1,
                    "user_id": p.user_id,
                    "name": p.name,
                    "car_color": p.car_color,
                    "car_model": p.car_model,
                    "finished": True,
                    "time_ms": p.finish_time_ms,
                    "awards": awards_map.get(uid, []),
                })

        unfinished = [p for uid, p in self.players.items() if uid not in seen and not p.spectator]
        unfinished.sort(key=lambda p: p.last_z, reverse=True)
        for p in unfinished:
            results.append({
                "place": len(results) + 1,
                "user_id": p.user_id,
                "name": p.name,
                "car_color": p.car_color,
                "car_model": p.car_model,
                "finished": False,
                "time_ms": None,
                "progress_pct": min(99, int((max(0.0, p.last_z) / self.track_length) * 100)),
                "awards": [],
            })

        # Per-race data is no longer needed once results exist.
        self.track_items = []
        self.bot_drivers = {}
        self._bot_obstacles = []
        self._bot_pickups = []
        for p in self.players.values():
            p.net_state = None
            p.net_dirty = False
        self.last_results = results
        return results

    def reset_to_lobby(self) -> None:
        self.race_gen += 1
        self.state = "LOBBY"
        self.race_start_ts = None
        self.finish_order = []
        self.finish_grace_started = False
        self.track_items = []
        self.track_seed = 0
        self.last_results = None
        self.bot_drivers = {}
        self._bot_obstacles = []
        self._bot_pickups = []
        for idx, p in enumerate(self.players.values()):
            p.reset_for_race(grid_slot=idx, spectator=False)

    def race_max_sec(self) -> float:
        km = self.track_length / 1000.0
        return Config.RACE_MAX_BASE_SEC + km * Config.RACE_MAX_SEC_PER_KM

    # ---------- netcode ----------
    def accept_car_state(self, user_id: str, data: dict, now: float) -> bool:
        """Validate and store a racer's reported state. Returns False if dropped."""
        if self.state != "RACING":
            return False
        player = self.players.get(user_id)
        if not player or player.spectator or not player.connected:
            return False
        if now - player.last_state_at < Config.CAR_STATE_MIN_GAP:
            return False

        def num(key, lo, hi):
            val = data.get(key, 0)
            if isinstance(val, bool) or not isinstance(val, (int, float)):
                return None
            val = float(val)
            if not math.isfinite(val):
                return None
            return min(hi, max(lo, val))

        edge = Config.ROAD_HALF_WIDTH + 3.0
        x = num("x", -edge, edge)
        z = num("z", -60.0, self.track_length + 400.0)
        v = num("v", -20.0, Config.BOOST_MAX_SPEED * 1.5)
        y = num("y", -math.pi, math.pi)
        if None in (x, z, v, y):
            return False

        player.last_state_at = now
        if not player.finished:
            player.last_z = z
        player.net_state = (
            round(x, 2), round(z, 2), round(v, 1), round(y, 3),
            1 if data.get("b") else 0, 1 if data.get("k") else 0,
        )
        player.net_dirty = True
        return True

    def take_net_batch(self, now: float | None = None) -> list[list]:
        """Pop every racer state reported since the last tick.

        Rows are keyed by grid slot (a small int every client already knows
        from the race grid) instead of the 34-char user_id: ~40% less traffic
        on the hottest packet in the game.

        With ``now``, a human's row is moved to that moment (their report can
        be up to ~50 ms old), so every row in the packet is for the same time
        as the packet's timestamp; bots are already computed for ``now``.
        """
        batch = []
        for p in self.players.values():
            if p.net_dirty and p.net_state is not None:
                row = [p.grid_slot, *p.net_state]
                if now is not None and not p.is_bot and p.last_state_at:
                    age = min(0.15, max(0.0, now - p.last_state_at))
                    row[2] = round(row[2] + row[3] * age, 2)
                batch.append(row)
                p.net_dirty = False
        return batch

    def active_race_payload(self) -> dict | None:
        """Everything a (re)joining client needs to rebuild the race in progress."""
        if self.state not in RACE_STATES:
            return None
        return {
            "race_gen": self.race_gen,
            "state": self.state,
            "countdown_sec": Config.COUNTDOWN_SEC,
            "track_preset": self.track_preset,
            "track_length": self.track_length,
            "track_seed": self.track_seed,
            "location": self.location,
            "items": self.track_items,
            "physics": Config.physics_payload(),
            "elapsed_ms": int((time.time() - self.race_start_ts) * 1000) if self.race_start_ts is not None else 0,
            "grid": [
                {
                    "slot": p.grid_slot,
                    "user_id": p.user_id,
                    "name": p.name,
                    "car_color": p.car_color,
                    "car_model": p.car_model,
                    "car_style": dict(p.car_style),
                    "x": p.net_state[0] if p.net_state else 0.0,
                    "z": p.last_z,
                    "finished": p.finished,
                }
                for p in self.players.values()
                if not p.spectator
            ],
        }

    def public_state(self) -> dict:
        return {
            "v": self.version,
            "race_gen": self.race_gen,
            "code": self.code,
            "host_id": self.host_id,
            "state": self.state,
            "track_preset": self.track_preset,
            "track_length": self.track_length,
            "location": self.location,
            "players": [p.public() for p in self.players.values()],
        }
