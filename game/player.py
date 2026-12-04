"""
Player model for ToyRush 3D.
"""
from dataclasses import dataclass, field


@dataclass
class Player:
    user_id: str
    name: str
    sid: str
    car_color: str = "#ff2a3c"
    car_model: str = "roadster"
    car_decal: str = "stripes"
    grid_slot: int = 0
    connected: bool = True
    disconnected_at: float | None = None
    finished: bool = False
    finish_time_ms: int | None = None
    last_z: float = 0.0
    spectator: bool = False
    stats: dict = field(default_factory=dict)

    def reset_for_race(self, grid_slot: int, spectator: bool = False) -> None:
        self.grid_slot = grid_slot
        self.finished = False
        self.finish_time_ms = None
        self.last_z = 0.0
        self.spectator = spectator
        self.stats = {}

    def public(self) -> dict:
        return {
            "user_id": self.user_id,
            "name": self.name,
            "car_color": self.car_color,
            "car_model": self.car_model,
            "car_decal": self.car_decal,
            "grid_slot": self.grid_slot,
            "connected": self.connected,
            "finished": self.finished,
            "finish_time_ms": self.finish_time_ms,
            "spectator": self.spectator,
        }
