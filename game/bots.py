"""
Computer opponents for Speed GT.

A bot is an ordinary racer that happens to be driven by the server: it is a
room Player (is_bot=True, no socket), its car goes out in the same batched
``cars`` packet as everyone else's, and it finishes, places and earns awards
the same way.

Deliberately a SIMPLE model (easy to change, cheap to run for many rooms),
but it plays by the SAME RULES as a player's car (static/js/physics.js), all
read from config.py so a tuning change applies to players and bots alike:

  * same top speed / boost speed / acceleration curve / braking / coasting;
  * fuel drains while driving and boosting; at 0 the car limps;
  * boosts come only from boost cans it drives over (max charges), and fuel
    only from fuel cans - each bot collects its own, like each player;
  * traffic collisions use the same hit box and tiers (full / side / graze);
  * car-to-car contact and slipstream with every other racer, human or bot.

What differs per difficulty is only the DRIVER: how far ahead it looks, how
fast it reacts, how often it misjudges, how hard it holds the throttle and
how quickly it uses a boost. No rubber-banding, no free boosts.

Traffic is autonomous (game/track.py:traffic_positions): it never reacts to
anyone, and it only affects a bot by colliding with it.
"""
import bisect
import math
import random

from config import Config

LEVELS = {
    #  pace: how close to top speed it holds the throttle
    #  look: metres it scans ahead; react: seconds between decisions
    #  miss: chance a decision is a misjudgement (keeps its lane)
    #  steer: share of full steering rate; boost_wait: hesitation before boosting
    #  fuel_low: below this fuel % it actively goes for fuel cans
    #  greed: how much it is willing to change lanes for a boost can
    #  draft: how much it likes a lane that tucks it into another car's slipstream
    #  smart_boost: fires a boost early when full and another boost can is coming (no
    #               wasted pickups) - a good player's trick
    # (medium and hard are ~20% sharper than the first version: longer look, quicker
    #  reactions, fewer misjudgements, faster boost decisions; easy is unchanged.)
    "easy":   {"pace": 0.86, "look": 34.0, "react": 0.45, "miss": 0.25, "steer": 0.65, "boost_wait": 4.0, "fuel_low": 40.0, "greed": 6.0, "draft": 0.0, "smart_boost": False},
    "medium": {"pace": 0.97, "look": 58.0, "react": 0.22, "miss": 0.08, "steer": 1.0, "boost_wait": 1.2, "fuel_low": 55.0, "greed": 17.0, "draft": 7.0, "smart_boost": False},
    "hard":   {"pace": 1.0, "look": 77.0, "react": 0.12, "miss": 0.024, "steer": 1.0, "boost_wait": 0.24, "fuel_low": 65.0, "greed": 34.0, "draft": 16.0, "smart_boost": True},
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

MAX_SUBSTEP = 0.035          # integrate at >= ~30 Hz whatever the ticker does
EDGE = Config.ROAD_HALF_WIDTH - 1.15
CAR_HIT_DX = 1.95            # car-to-car contact box (same as physics.js)
CAR_HIT_DZ = 4.4


class BotDriver:
    """Per-race state of one computer racer."""

    __slots__ = ("level", "rng", "x", "z", "v", "yaw", "target_x", "fuel", "charges",
                 "boost_left", "grace", "clock", "think_left", "boost_hold", "draft",
                 "drafting", "near_burst", "braking", "finished", "stats",
                 "_collected", "_pick_i", "_bumped_until", "_ever_bumped", "_near_ids",
                 "_car_until", "_car_last_dz")

    def __init__(self, level: str, start_x: float, start_z: float, seed: int):
        self.level = LEVELS.get(level, LEVELS[DEFAULT_LEVEL])
        self.rng = random.Random(seed)
        self.x = float(start_x)
        self.z = float(start_z)
        self.v = 0.0
        self.yaw = 0.0
        self.target_x = self._nearest_lane(start_x)
        self.fuel = Config.FUEL_MAX
        self.charges = 0
        self.boost_left = 0.0
        self.grace = 0.0
        self.clock = 0.0
        self.think_left = self.rng.random() * self.level["react"]  # don't all decide on the same tick
        self.boost_hold = self.level["boost_wait"] * self.rng.random()
        self.draft = 0.0
        self.drafting = False
        self.near_burst = 0.0
        self.braking = False
        self.finished = False
        self.stats = {"boosts": 0, "fuel": 0, "bumps": 0, "draft_sec": 0.0, "near": 0}
        self._collected: set = set()
        self._pick_i = 0
        self._bumped_until: dict = {}
        self._ever_bumped: set = set()
        self._near_ids: set = set()
        self._car_until: dict = {}
        self._car_last_dz: dict = {}

    # ------------------------------------------------------------------ API
    def step(self, dt: float, traffic: list, traffic_z: list, pickups: list,
             cars: list, track_length: float) -> None:
        """Advance ``dt`` seconds.

        traffic:   moving vehicles right now, [{"id","x","z","v"}] sorted by z
        traffic_z: their z values (same order), for bisect
        pickups:   fuel / boost cans [{"id","type","x","z"}] sorted by z
        cars:      every OTHER racer [{"id","x","z","v"}]
        """
        dt = max(0.0, min(float(dt), 0.25))
        while dt > 1e-6:
            h = min(dt, MAX_SUBSTEP)
            self._substep(h, traffic, traffic_z, pickups, cars, track_length)
            dt -= h

    def net_state(self) -> tuple:
        return (round(self.x, 2), round(self.z, 2), round(self.v, 1), round(self.yaw, 3),
                1 if self.boost_left > 0 else 0, 1 if self.braking else 0)

    # -------------------------------------------------------------- helpers
    @staticmethod
    def _nearest_lane(x: float) -> float:
        return min(Config.LANE_CENTERS, key=lambda lane: abs(lane - x))

    def _blocker(self, lane_x: float, traffic: list, traffic_z: list, cars: list, look: float):
        """Nearest thing in ``lane_x`` we would run into: (dz, its speed) or None.

        dz <= 0 means something is right beside us in that lane (unsafe to enter).
        """
        width = Config.OBSTACLE_HIT_DX + 0.3
        best = None
        i = bisect.bisect_left(traffic_z, self.z - 6.0)
        for o in traffic[i:]:
            dz = o["z"] - self.z
            if dz > look:
                break
            if abs(o["x"] - lane_x) < width and (o["v"] < self.v - 0.5 or dz < 8.0):
                best = (dz, o["v"])
                break  # sorted by z: the first one is the nearest
        for c in cars:
            dz = c["z"] - self.z
            if -6.0 <= dz <= look and abs(c["x"] - lane_x) < CAR_HIT_DX + 0.4 and (c["v"] < self.v - 0.5 or dz < 6.0):
                if best is None or dz < best[0]:
                    best = (dz, c["v"])
        return best

    def _pickup_in_lane(self, lane_x: float, pickups: list, look: float):
        for k in range(self._pick_i, len(pickups)):
            p = pickups[k]
            dz = p["z"] - self.z
            if dz > look:
                break
            if dz > 4.0 and p["id"] not in self._collected and abs(p["x"] - lane_x) < 1.2:
                return p["type"]
        return None

    def _choose_lane(self, traffic, traffic_z, pickups, cars, look):
        if self.rng.random() < self.level["miss"]:
            return  # misjudged: keeps doing what it was doing
        current = self._nearest_lane(self.target_x)
        best_lane, best_score = current, -math.inf
        for lane in Config.LANE_CENTERS:
            if abs(lane - self.x) > 7.5:
                continue  # one or two lanes at a time, like a person
            blk = self._blocker(lane, traffic, traffic_z, cars, look)
            gap = look if blk is None else blk[0]
            if gap <= 0:
                continue  # someone beside us there
            score = gap - abs(lane - self.x) * 2.0
            if lane == current:
                score += 6.0  # don't weave without a reason
            if self.level["draft"] and self.v > 18:
                # tuck in behind a car ahead: free speed from the slipstream
                for c in cars:
                    if 4.0 < c["z"] - self.z < 28.0 and abs(c["x"] - lane) < 2.4:
                        score += self.level["draft"]
                        break
            kind = self._pickup_in_lane(lane, pickups, look)
            if kind == "fuel" and self.fuel < self.level["fuel_low"]:
                score += 30.0
            elif kind == "boost" and self.charges < Config.MAX_BOOST_CHARGES:
                score += self.level["greed"]
            if score > best_score:
                best_lane, best_score = lane, score
        self.target_x = best_lane

    # ------------------------------------------------------------ one tick
    def _substep(self, h, traffic, traffic_z, pickups, cars, track_length):
        C = Config
        lv = self.level
        self.clock += h
        self.grace = max(0.0, self.grace - h)
        self.near_burst = max(0.0, self.near_burst - h)
        self.boost_left = max(0.0, self.boost_left - h)
        if self.fuel <= 0:
            self.boost_left = 0.0
        boosting = self.boost_left > 0
        self.braking = False

        if self.finished:  # cruise past the line like a player does
            target = 18.0
            if self.v > target:
                self.v = max(target, self.v - C.COAST_DECEL * 2.0 * h)
            else:
                self.v = min(target, self.v + C.ACCEL_RATE * 0.5 * h)
            self.z += self.v * h
            self.x += (0.0 - self.x) * min(1.0, h * 1.6)
            self.yaw *= 0.85
            return

        # ---- slipstream (same rule as players) ----
        in_slip = self.v > 18 and any(
            4.0 < c["z"] - self.z < 28.0 and abs(c["x"] - self.x) < 2.4 for c in cars)
        self.draft = min(1.0, self.draft + h * 1.25) if in_slip else max(0.0, self.draft - h * 1.8)
        self.drafting = self.draft >= 0.75
        if self.drafting:
            self.stats["draft_sec"] += h

        mult = (C.DRAFT_BONUS_MULT if self.drafting else 1.0) * (1.06 if self.near_burst > 0 else 1.0)
        top = C.LIMP_MAX_SPEED if self.fuel <= 0 else C.BOOST_MAX_SPEED if boosting else C.BASE_MAX_SPEED * mult

        # ---- the driver: look, decide (with a reaction time), press pedals ----
        look = lv["look"] + self.v * 0.5
        self.think_left -= h
        if self.think_left <= 0:
            self.think_left = lv["react"] * (0.7 + self.rng.random() * 0.6)
            self._choose_lane(traffic, traffic_z, pickups, cars, look)
            self._maybe_boost(traffic, traffic_z, cars, look, pickups, track_length)

        up, down = True, False
        ahead = self._blocker(self.x, traffic, traffic_z, cars, look)
        if ahead is not None and ahead[0] > 0:
            closing = self.v - ahead[1]
            stop_need = closing * closing / (2.0 * C.BRAKE_RATE) + 6.0
            changing = abs(self.target_x - self.x) > 1.2 and self._nearest_lane(self.target_x) != self._nearest_lane(self.x)
            if closing > 0 and ahead[0] < stop_need and not changing:
                up, down = False, True
        if up and not boosting and self.v >= C.BASE_MAX_SPEED * lv["pace"] * mult:
            up = False  # holds a pace instead of flooring it

        # ---- car physics (same formulas as static/js/physics.js) ----
        # Engine / boost push only up to the cap; above it the car settles down
        if boosting:
            if self.v < top:
                self.v = min(top, self.v + C.ACCEL_RATE * C.BOOST_ACCEL_MULT * h)
        elif up:
            ratio = min(1.0, self.v / max(1.0, top))
            if self.v < top:
                self.v = min(top, self.v + C.ACCEL_RATE * (1.0 - 0.35 * ratio) * (1.25 if self.drafting else 1.0) * h)
        elif down:
            self.braking = True
            self.v -= C.BRAKE_RATE * h
        else:
            self.v -= C.COAST_DECEL * h
        if self.v > top:
            self.v = max(top, self.v - C.COAST_DECEL * 1.8 * h)
        self.v = max(0.0, self.v)

        if boosting:
            self.fuel = max(0.0, self.fuel - C.FUEL_DRAIN_BOOST * h)
        elif up and self.v > 1:
            self.fuel = max(0.0, self.fuel - C.FUEL_DRAIN_DRIVE * h)

        # Steering toward the chosen lane at the player's steering rate
        steer_rate = C.STEER_SPEED * lv["steer"] * min(1.0, 0.35 + self.v / 16.0)
        dx = self.target_x - self.x
        move = max(-steer_rate * h, min(steer_rate * h, dx)) if self.v > 0.5 else 0.0
        self.x += move
        self.yaw += ((move / h) * 0.012 - self.yaw) * min(1.0, h * 11.0)
        if self.x < -EDGE or self.x > EDGE:
            self.x = max(-EDGE, min(EDGE, self.x))
            self.v *= 0.985 ** (h * 60.0)

        self.z += self.v * h

        self._car_contacts(cars)
        self._pickups(pickups)
        self._traffic_hits(traffic, traffic_z)

        if self.z >= track_length:
            self.finished = True

    def _maybe_boost(self, traffic, traffic_z, cars, look, pickups, track_length):
        C = Config
        if self.charges <= 0 or self.boost_left > 0 or self.fuel <= 10.0:
            return
        if self.v < C.BASE_MAX_SPEED * 0.7:
            return
        # Same "is the road clear?" test at every level (a longer look must
        # not make a better driver more timid); skill = how fast it commits.
        clear_needed = 45.0 + self.v * 0.5
        if self._blocker(self.x, traffic, traffic_z, cars, clear_needed) is not None:
            self.boost_hold = self.level["boost_wait"] * (0.5 + self.rng.random())
            return
        # Skilled drivers do not sit on a full boost reserve with another can ahead,
        # and spend what is left before the line instead of crossing with it unused.
        rushed = False
        if self.level["smart_boost"] or self.level["pace"] >= 0.97:
            if track_length - self.z < 420.0:
                rushed = True
            elif self.level["smart_boost"] and self.charges >= C.MAX_BOOST_CHARGES:
                for k in range(self._pick_i, len(pickups)):
                    pk = pickups[k]
                    dz = pk["z"] - self.z
                    if dz > 170.0:
                        break
                    if dz > 4.0 and pk["type"] == "boost" and pk["id"] not in self._collected:
                        rushed = True
                        break
        if not rushed:
            self.boost_hold -= self.level["react"]
            if self.boost_hold > 0:
                return
        self.charges -= 1
        self.boost_left = C.BOOST_DURATION_SEC
        self.stats["boosts"] += 1
        self.boost_hold = self.level["boost_wait"] * (0.5 + self.rng.random())

    def _car_contacts(self, cars):
        for c in cars:
            cid = c["id"]
            dz = c["z"] - self.z
            dx = c["x"] - self.x
            adx = abs(dx)
            prev = self._car_last_dz.get(cid)
            self._car_last_dz[cid] = dz
            if (prev is not None and prev > 0 >= dz and 1.95 <= adx < 3.3
                    and self.v - c["v"] > 5 and self.v > 22):
                self.near_burst = 1.3  # close overtake on another racer
                self.stats["near"] += 1
            if abs(dz) > CAR_HIT_DZ or adx > CAR_HIT_DX:
                continue
            if self._car_until.get(cid, 0.0) > self.clock:
                continue
            self._car_until[cid] = self.clock + 0.6
            away = -1.0 if dx >= 0 else 1.0
            closing = self.v - c["v"]
            if dz > 2.2 and adx < 1.0 and closing > 3:
                self.v = min(self.v, c["v"] * 0.97)
                if closing > 12:
                    self.boost_left = 0.0
                self.x += away * 0.8
            elif dz < -2.2 and adx < 1.0:
                self.v += 1.0
                self.x += away * 0.35
            elif adx < 1.5:
                self.v *= 0.98
                self.x += away * 1.1
            else:
                self.x += away * 0.7
            self.grace = max(self.grace, 0.25)
            self.x = max(-EDGE, min(EDGE, self.x))

    def _pickups(self, pickups):
        C = Config
        n = len(pickups)
        while self._pick_i < n and pickups[self._pick_i]["z"] < self.z - C.PICKUP_DZ:
            self._pick_i += 1
        k = self._pick_i
        while k < n and pickups[k]["z"] <= self.z + C.PICKUP_DZ:
            p = pickups[k]
            k += 1
            if p["id"] in self._collected or abs(p["x"] - self.x) >= C.PICKUP_DX:
                continue
            self._collected.add(p["id"])
            if p["type"] == "fuel":
                self.fuel = min(C.FUEL_MAX, self.fuel + C.FUEL_CAN_REFILL)
                self.stats["fuel"] += 1
            elif p["type"] == "boost" and self.charges < C.MAX_BOOST_CHARGES:
                self.charges += 1

    def _traffic_hits(self, traffic, traffic_z):
        C = Config
        i = bisect.bisect_left(traffic_z, self.z - 7.0)
        for o in traffic[i:]:
            dz = o["z"] - self.z
            if dz > 9.0:
                break
            dx = abs(o["x"] - self.x)
            oid = o["id"]
            # Near miss: counted for awards only - traffic gives no speed
            if (oid not in self._near_ids and oid not in self._ever_bumped and -3.0 < dz < -0.5
                    and C.OBSTACLE_HIT_DX <= dx < 3.3 and self.v > 24):
                self._near_ids.add(oid)
                self.stats["near"] += 1
            if self.grace > 0 or self._bumped_until.get(oid, 0.0) > self.clock:
                continue
            if dx >= C.OBSTACLE_HIT_DX or abs(dz) >= C.OBSTACLE_HIT_DZ:
                continue
            self._bumped_until[oid] = self.clock + C.OBSTACLE_RECHIT_SEC
            self._ever_bumped.add(oid)
            self.grace = C.OBSTACLE_GRACE_SEC
            self.stats["bumps"] += 1
            push = 1.0 if self.x >= o["x"] else -1.0
            if dx < C.OBSTACLE_FULL_DX and dz > -1.0:
                self.v = max(1.5, self.v * C.OBSTACLE_REAR_CRASH_MULT, o["v"] * 0.9)
                self.boost_left = 0.0
                self.x += push * 1.6
            elif dx >= C.OBSTACLE_GRAZE_DX:
                self.v *= C.OBSTACLE_GRAZE_MULT
                self.x += push * 0.7
            else:
                self.v *= C.OBSTACLE_SIDESWIPE_MULT
                self.x += push * 1.1
            self.x = max(-EDGE, min(EDGE, self.x))
            # A real driver then picks a lane away from what it just hit
            self.target_x = self._nearest_lane(self.x + push * 2.5)


def pick_identity(taken_names: set[str], count: int, rng: random.Random) -> tuple[str, str, dict]:
    names = [n for n in BOT_NAMES if n not in taken_names] or BOT_NAMES
    name = rng.choice(names)
    model, style = BOT_CARS[count % len(BOT_CARS)]
    return name, model, dict(style)
