"""
Player model for Speed Rush.
"""
from dataclasses import dataclass, field

from config import Config


@dataclass(slots=True)
class Player:
    user_id: str
    name: str
    sid: str | None
    car_color: str = "#ff2a3c"
    car_model: str = "gt"
    # finish / rims / rim_color / livery / spoiler (see Config.CAR_STYLE_FIELDS)
    car_style: dict = field(default_factory=Config.default_car_style)
    grid_slot: int = 0
    connected: bool = True
    disconnected_at: float | None = None
    finished: bool = False
    finish_time_ms: int | None = None
    last_z: float = 0.0
    spectator: bool = False
    stats: dict = field(default_factory=dict)
    is_bot: bool = False
    bot_level: str | None = None

    # Latest car state reported this race, flushed to the room in batches by
    # the race ticker (sockets/director.py). Never sent in public().
    net_state: tuple | None = None
    net_dirty: bool = False
    last_state_at: float = 0.0
    last_emote_at: float = 0.0

    def reset_for_race(self, grid_slot: int, spectator: bool = False) -> None:
        self.grid_slot = grid_slot
        self.finished = False
        self.finish_time_ms = None
        self.last_z = 0.0
        self.spectator = spectator
        self.stats = {}
        self.net_state = None
        self.net_dirty = False
        self.last_state_at = 0.0

    def public(self) -> dict:
        return {
            "user_id": self.user_id,
            "name": self.name,
            "car_color": self.car_color,
            "car_model": self.car_model,
            "car_style": dict(self.car_style),
            "grid_slot": self.grid_slot,
            "connected": self.connected,
            "finished": self.finished,
            "finish_time_ms": self.finish_time_ms,
            "spectator": self.spectator,
            "is_bot": self.is_bot,
            "bot_level": self.bot_level,
        }
