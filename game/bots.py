"""
Computer opponents for Speed Rush.

Bots are ordinary room players (is_bot=True, no socket). During a race the
server drives them in track coordinates (x = lateral, z = distance) at the
race ticker rate; their state goes out in the same batched ``cars`` packet as
human cars, so every client sees the same bots.

Driving model (cheap, deterministic enough, believable):
  * accelerate to a difficulty-scaled top speed, with a little "catch-up":
    ease off when far ahead of the humans, push when behind, never above
    the difficulty's own limit;
  * look ahead for standing vehicles in the current lane and change lanes;
    Easy bots react late and sometimes clip one (and lose speed, like you);
  * drift toward fuel/boost pickups, and fire boosts on long clear stretches.
"""
import math
import random

from config import Config

LEVELS = {
    #          top speed  reaction  mistake  boosts  lane-change rate
    "easy":   {"top": 0.80, "look": 26.0, "miss": 0.30, "boost_every": 60.0, "steer": 0.55},
    "medium": {"top": 0.91, "look": 38.0, "miss": 0.12, "boost_every": 34.0, "steer": 0.8},
    "hard":   {"top": 0.98, "look": 52.0, "miss": 0.03, "boost_every": 20.0, "steer": 1.0},
}
DEFAULT_LEVEL = "medium"

BOT_NAMES = ["Vega", "Nitro", "Kaze", "Blaze", "Orion", "Raptor", "Nova", "Zephyr", "Diesel", "Comet", "Turbo", "Echo"]
BOT_CARS = [
    ("muscle", {"livery": "stripes", "rims": "classic", "rim_color": "black", "spoiler": "lip"}),
    ("hyper", {"livery": "two_tone", "rims": "turbine", "rim_color": "gunmetal", "spoiler": "wing"}),
    ("gt", {"livery": "side", "rims": "mesh", "rim_color": "gold", "spoiler": "lip"}),
    ("formula", {"livery": "number", "rims": "sport", "rim_color": "silver", "spoiler": "none"}),
    ("gt", {"livery": "number", "rims": "sport", "rim_color": "black", "spoiler": "wing"}),
    ("hyper", {"livery": "carbon_hood", "rims": "mesh", "rim_color": "silver", "spoiler": "lip"}),
]


class BotDriver:
    """Per-race driving state for one bot."""

    __slots__ = ("level", "x", "z", "v", "target_x", "boost_left", "next_boost",
                 "hit_ids", "slow_left", "yaw", "rng", "finished")

    def __init__(self, level: str, start_x: float, start_z: float, seed: int):
        self.level = LEVELS.get(level, LEVELS[DEFAULT_LEVEL])
        self.x = start_x
        self.z = start_z
        self.v = 0.0
        self.target_x = self._nearest_lane(start_x)
        self.boost_left = 0.0
        self.rng = random.Random(seed)
        self.next_boost = 8.0 + self.rng.random() * self.level["boost_every"]
        self.hit_ids: set[int] = set()
        self.slow_left = 0.0
        self.yaw = 0.0
        self.finished = False

    @staticmethod
    def _nearest_lane(x: float) -> float:
        return min(Config.LANE_CENTERS, key=lambda lane: abs(lane - x))

    def _lane_blocked(self, lane_x: float, obstacles: list[dict], ahead: float) -> bool:
        for item in obstacles:
            dz = item["z"] - self.z
            if dz < -4:
                continue
            if dz > ahead:
                break
            # A vehicle much faster than us would not be in the way; traffic never is
            if abs(item["x"] - lane_x) < 2.3 and item.get("v", 0.0) < self.v + 2:
                return True
        return False

    def step(self, dt: float, elapsed: float, obstacles: list[dict], pickups: list[dict],
             human_lead_z: float | None, track_length: float) -> None:
        lv = self.level
        if self.finished:
            # Cruise past the line like a player does.
            self.v += (18.0 - self.v) * min(1.0, dt * 0.8)
            self.z += self.v * dt
            return

        # ---- target speed (difficulty + mild catch-up) ----
        top = Config.BASE_MAX_SPEED * lv["top"]
        if human_lead_z is not None:
            gap = human_lead_z - self.z            # >0: humans ahead of the bot
            catch = max(-0.14, min(0.08, gap / 900.0))
            top *= 1.0 + catch
        top = min(top, Config.BASE_MAX_SPEED * lv["top"] * 1.08)

        # Boost on clear stretches
        self.next_boost -= dt
        if self.boost_left <= 0 and self.next_boost <= 0 and self.v > top * 0.85 \
                and not self._lane_blocked(self.x, obstacles, 90):
            self.boost_left = Config.BOOST_DURATION_SEC
            self.next_boost = lv["boost_every"] * (0.7 + self.rng.random() * 0.6)
        if self.boost_left > 0:
            self.boost_left -= dt
            top = Config.BOOST_MAX_SPEED * (0.9 + lv["top"] * 0.1)

        if self.slow_left > 0:  # recovering from a bump
            self.slow_left -= dt
            top = min(top, 12.0)

        accel = Config.ACCEL_RATE * (2.0 if self.boost_left > 0 else 1.0)
        if self.v < top:
            self.v = min(top, self.v + accel * (1.0 - 0.3 * self.v / max(1.0, top)) * dt)
        else:
            self.v = max(top, self.v - Config.COAST_DECEL * 2.0 * dt)

        # ---- lane choice: dodge standing vehicles, drift to pickups ----
        look = lv["look"] + self.v * 0.4
        current_lane = self._nearest_lane(self.target_x)
        if self._lane_blocked(current_lane, obstacles, look):
            if self.rng.random() > lv["miss"] * dt * 10:  # Easy bots sometimes react too late
                options = sorted(Config.LANE_CENTERS, key=lambda lane: abs(lane - self.x))
                for lane in options:
                    if not self._lane_blocked(lane, obstacles, look):
                        self.target_x = lane
                        break
        else:
            for item in pickups:
                dz = item["z"] - self.z
                if dz < 6:
                    continue
                if dz > look:
                    break
                lane = self._nearest_lane(item["x"])
                if abs(lane - self.x) <= 3.6 and not self._lane_blocked(lane, obstacles, look):
                    self.target_x = lane
                    break

        # Steer toward the target lane at a human-like rate
        steer = Config.STEER_SPEED * lv["steer"] * min(1.0, 0.35 + self.v / 16)
        dx = self.target_x - self.x
        move = max(-steer * dt, min(steer * dt, dx))
        self.x += move
        self.yaw += ((move / max(dt, 1e-3)) * 0.012 - self.yaw) * min(1.0, dt * 8)

        self.z += self.v * dt

        # ---- collisions with standing vehicles (same rules as players) ----
        for item in obstacles:
            dz = item["z"] - self.z
            if dz < -4:
                continue
            if dz > 4:
                break
            if item["id"] in self.hit_ids:
                continue
            if abs(item["x"] - self.x) < 2.0 and abs(dz) < 3.6:
                self.hit_ids.add(item["id"])
                off = abs(item["x"] - self.x)  # same tiers as players
                if off < 1.0:
                    # Full hit: down to the vehicle's own speed (near zero if parked)
                    self.v = max(1.5, self.v * Config.OBSTACLE_REAR_CRASH_MULT, item.get("v", 0.0) * 0.9)
                    self.slow_left = 0.6 if item.get("v", 0.0) > 0 else 1.2
                    self.boost_left = 0
                elif off < 1.6:
                    self.v *= Config.OBSTACLE_SIDESWIPE_MULT
                else:
                    self.v *= Config.OBSTACLE_GRAZE_MULT
                self.target_x = self._nearest_lane(self.x + (2.5 if self.x <= item["x"] else -2.5))

        if self.z >= track_length:
            self.finished = True

    def net_state(self) -> tuple:
        return (round(self.x, 2), round(self.z, 2), round(self.v, 1), round(self.yaw, 3),
                1 if self.boost_left > 0 else 0, 0)


def pick_identity(taken_names: set[str], count: int, rng: random.Random) -> tuple[str, str, dict]:
    names = [n for n in BOT_NAMES if n not in taken_names] or BOT_NAMES
    name = rng.choice(names)
    model, style = BOT_CARS[count % len(BOT_CARS)]
    return name, model, dict(style)
