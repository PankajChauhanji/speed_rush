"""
Room state machine for Speed Rush.
"""
import random
import time

from config import Config
from .player import Player
from .track import generate_track_items


class Room:
    def __init__(self, code: str, host_id: str):
        self.code: str = code
        self.host_id: str = host_id
        self.players: dict[str, Player] = {}
        self.state: str = "LOBBY"

        self.track_preset: str = Config.DEFAULT_TRACK_PRESET
        self.track_length: int = Config.TRACK_PRESETS[self.track_preset]["length"]
        self.time_theme: str = Config.DEFAULT_TIME_THEME
        self.track_seed: int = 0
        self.track_items: list[dict] = []

        self.race_gen: int = 0
        self.race_start_ts: float | None = None
        self.finish_order: list[str] = []
        self.finish_grace_started: bool = False
        self.empty_since: float | None = None

    # ---------- player roster ----------
    def get_player(self, user_id: str) -> Player | None:
        return self.players.get(user_id)

    def has_connected(self) -> bool:
        return any(p.connected for p in self.players.values())

    def connected_racers(self) -> list[Player]:
        return [p for p in self.players.values() if p.connected and not p.spectator]

    def _pick_default_color(self) -> str:
        used = {p.car_color for p in self.players.values()}
        for hex_color in Config.CAR_COLOR_HEXES:
            if hex_color not in used:
                return hex_color
        return Config.CAR_COLOR_HEXES[len(self.players) % len(Config.CAR_COLOR_HEXES)]

    def add_or_reattach_player(self, user_id: str, name: str, sid: str) -> tuple[Player | None, str | None]:
        clean_name = (name or "").strip()[: Config.NAME_MAX_LEN]
        if not clean_name:
            return None, "Please enter a name."

        existing = self.players.get(user_id)
        if existing is not None:
            existing.sid = sid
            existing.name = clean_name
            existing.connected = True
            existing.disconnected_at = None
            self.empty_since = None
            return existing, None

        if len(self.players) >= Config.MAX_PLAYERS:
            return None, f"Room is full (max {Config.MAX_PLAYERS} players)."

        is_late_joiner = self.state in ("COUNTDOWN", "RACING")
        player = Player(
            user_id=user_id,
            name=clean_name,
            sid=sid,
            car_color=self._pick_default_color(),
            car_model=Config.DEFAULT_CAR_MODEL,
            car_decal=Config.DEFAULT_CAR_DECAL,
            grid_slot=len(self.players),
            connected=True,
            spectator=is_late_joiner,
        )
        self.players[user_id] = player
        self.empty_since = None

        if self.host_id not in self.players:
            self.host_id = user_id

        return player, None

    def mark_disconnected(self, user_id: str, now: float | None = None) -> None:
        player = self.players.get(user_id)
        if not player:
            return
        now = now if now is not None else time.time()
        player.connected = False
        player.disconnected_at = now
        if not self.has_connected():
            self.empty_since = now

    def remove_player(self, user_id: str) -> None:
        self.players.pop(user_id, None)
        if not self.has_connected() and self.empty_since is None:
            self.empty_since = time.time()

    def reassign_host(self) -> str | None:
        for uid, p in self.players.items():
            if p.connected:
                self.host_id = uid
                return uid
        for uid in self.players:
            self.host_id = uid
            return uid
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

    def set_car_style(self, user_id: str, model: str | None = None, decal: str | None = None) -> bool:
        player = self.players.get(user_id)
        if not player:
            return False
        changed = False
        if model and model in Config.CAR_MODEL_IDS:
            player.car_model = model
            changed = True
        if decal and decal in Config.CAR_DECAL_IDS:
            player.car_decal = decal
            changed = True
        return changed

    def set_track_preset(self, preset: str) -> bool:
        if preset not in Config.TRACK_PRESETS:
            return False
        self.track_preset = preset
        self.track_length = Config.TRACK_PRESETS[preset]["length"]
        return True

    def set_time_theme(self, theme: str) -> bool:
        if theme not in Config.TIME_THEMES:
            return False
        self.time_theme = theme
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

        active_players = [p for p in self.players.values() if p.connected]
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
                "car_decal": player.car_decal,
                "x": lane_x,
                "z": start_z,
            })

        return {
            "race_gen": self.race_gen,
            "countdown_sec": Config.COUNTDOWN_SEC,
            "track_preset": self.track_preset,
            "track_length": self.track_length,
            "track_seed": self.track_seed,
            "time_theme": self.time_theme,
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
        elapsed_ms = int(max(0.0, (now - (self.race_start_ts or now)) * 1000.0))

        min_possible_ms = int((self.track_length / (Config.BOOST_MAX_SPEED * 1.15)) * 1000.0)
        if elapsed_ms < min_possible_ms:
            elapsed_ms = min_possible_ms

        player.finished = True
        player.finish_time_ms = elapsed_ms
        player.last_z = float(self.track_length)
        if isinstance(stats, dict):
            player.stats = {
                "boosts": int(stats.get("boosts", 0) or 0),
                "fuel": int(stats.get("fuel", 0) or 0),
                "bumps": int(stats.get("bumps", 0) or 0),
                "draft_sec": round(float(stats.get("draft_sec", 0.0) or 0.0), 1),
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
        for place, uid in enumerate(self.finish_order, start=1):
            p = self.players.get(uid)
            if p:
                seen.add(uid)
                results.append({
                    "place": place,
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

        return results

    def reset_to_lobby(self) -> None:
        self.race_gen += 1
        self.state = "LOBBY"
        self.race_start_ts = None
        self.finish_order = []
        self.finish_grace_started = False
        for idx, p in enumerate(self.players.values()):
            p.reset_for_race(grid_slot=idx, spectator=False)

    def public_state(self) -> dict:
        return {
            "code": self.code,
            "host_id": self.host_id,
            "state": self.state,
            "track_preset": self.track_preset,
            "track_length": self.track_length,
            "time_theme": self.time_theme,
            "players": [p.public() for p in self.players.values()],
        }
