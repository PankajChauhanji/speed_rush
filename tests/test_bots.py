"""Computer opponents: they race by the same rules as players.

  * driving: they finish, harder bots are faster, they mostly dodge traffic;
  * player rules: same top/boost speed caps, boosts only from boost cans,
    fuel drains and limps at zero, each bot collects its own cans;
  * collisions: same hit box and tiers as static/js/physics.js (compared
    against the real client physics when Node is installed);
  * traffic is autonomous: racing never changes where traffic is;
  * robustness: one failing bot never stops the others;
  * room rules: bots don't host or keep rooms alive.

Run: python -m unittest tests.test_bots
"""
import copy
import json
import shutil
import subprocess
import unittest
from pathlib import Path

from app import app, socketio
from config import Config
from game import bots as botlib
from game.manager import RoomManager, room_manager
from game.track import traffic_positions

DT = 1 / 30
NODE = shutil.which("node")
HARNESS = Path(__file__).with_name("physics_collisions.js")


def run_race(room, seconds, dt=DT, start=0.0):
    """Drive the room's bots in simulated time (race started at ``start``)."""
    finishes = []
    t = 0.0
    while t < seconds:
        t += dt
        finishes += room.step_bots(dt, now=start + t)
    return finishes


def lone_bot(level="hard", x=0.0, z=0.0):
    return botlib.BotDriver(level, x, z, seed=7)


def drive(drv, seconds, traffic=(), pickups=(), cars=(), track_length=10_000):
    traffic = sorted(traffic, key=lambda o: o["z"])
    tz = [o["z"] for o in traffic]
    pickups = sorted(pickups, key=lambda p: p["z"])
    t = 0.0
    top = 0.0
    while t < seconds:
        drv.step(DT, traffic, tz, pickups, list(cars), track_length)
        top = max(top, drv.v)
        t += DT
    return top


class TestBotDriving(unittest.TestCase):
    def setUp(self):
        self.mgr = RoomManager()
        self.room = self.mgr.create_room(host_id="h")
        self.room.add_or_reattach_player("h", "Human", "sid-h")
        self.room.set_track_preset("2km")
        self.room.track_length = 1000  # tests race a short 1 km track (presets start at 2 km)

    def _race(self, *levels):
        bots = [self.room.add_bot(lv)[0] for lv in levels]
        self.room.start_countdown()
        self.room.begin_racing(now=0.0)
        return bots

    def test_bots_drive_finish_and_hard_beats_easy(self):
        hard_wins = 0
        for trial in range(6):
            room = self.mgr.create_room(host_id=f"h{trial}")
            room.add_or_reattach_player(f"h{trial}", "Human", f"sid{trial}")
            room.set_track_preset("2km")
            room.track_length = 1000  # short 1 km track keeps the test fast
            easy, _ = room.add_bot("easy")
            hard, _ = room.add_bot("hard")
            room.start_countdown()
            room.begin_racing(now=0.0)
            finishes = run_race(room, 90)
            order = [f["user_id"] for f in finishes]
            self.assertEqual(set(order), {easy.user_id, hard.user_id}, "both bots finish 1 km")
            hard_wins += order[0] == hard.user_id
        self.assertGreaterEqual(hard_wins, 4)  # ~95% per race; 5-of-6 was flaky (~1 run in 40)

    def test_bots_mostly_dodge_traffic_and_report_stats(self):
        bot, = self._race("hard")
        finishes = run_race(self.room, 60)
        drv = self.room.bot_drivers[bot.user_id]
        self.assertTrue(drv.finished)
        self.assertLessEqual(drv.stats["bumps"], max(2, len(self.room._bot_obstacles) // 4))
        # Finish carries real stats (awards work for bots like for players)
        self.assertEqual(finishes[0]["user_id"], bot.user_id)
        self.assertEqual(set(self.room.players[bot.user_id].stats), {"boosts", "fuel", "bumps", "draft_sec", "near"})

    def test_bots_start_from_their_own_grid_spot(self):
        bots = self._race("easy", "medium", "hard")
        spots = {(self.room.bot_drivers[b.user_id].x, self.room.bot_drivers[b.user_id].z) for b in bots}
        self.assertEqual(len(spots), 3)
        run_race(self.room, 3)
        for b in bots:
            self.assertGreater(self.room.bot_drivers[b.user_id].z, 15.0)

    def test_traffic_is_autonomous(self):
        self._race("hard", "easy")
        before = copy.deepcopy(self.room._bot_obstacles)
        run_race(self.room, 40)
        self.assertEqual(self.room._bot_obstacles, before)  # racing never moves/edits traffic
        self.assertEqual(traffic_positions(before, 12.0), traffic_positions(self.room._bot_obstacles, 12.0))

    def test_race_waits_for_every_racer_and_ends_when_all_done(self):
        bot, = self._race("easy")
        self.room.record_finish("h", stats={}, now=30.0)
        self.assertIsNone(self.room.race_outcome())  # bot still racing: wait (finish grace caps it)
        run_race(self.room, 90)
        self.assertTrue(self.room.players[bot.user_id].finished)
        self.assertEqual(self.room.race_outcome(), "finish")

    def test_one_broken_bot_never_stops_the_others(self):
        good, bad = self._race("hard", "hard")

        def boom(*a, **k):
            raise RuntimeError("bad bot")
        self.room.bot_drivers[bad.user_id] = type("Broken", (), {"step": boom, "finished": False})()
        with self.assertLogs("speed_rush.room", level="ERROR"):
            run_race(self.room, 3)
        self.assertGreater(self.room.bot_drivers[good.user_id].z, 15.0)

    def test_bots_never_host_and_never_keep_room_alive(self):
        self.room.add_bot("medium")
        self.room.mark_disconnected("h")
        self.assertFalse(self.room.has_connected())
        self.room.remove_player("h")
        self.assertIsNone(self.room.reassign_host())

    def test_grid_capacity_and_lobby_only(self):
        for _ in range(Config.MAX_PLAYERS - 1):
            self.assertIsNotNone(self.room.add_bot("easy")[0])
        self.assertIsNone(self.room.add_bot("easy")[0])
        uid = next(u for u, p in self.room.players.items() if p.is_bot)
        self.room.start_countdown()
        self.assertFalse(self.room.remove_bot(uid))  # not during a race


class TestBotPlayerRules(unittest.TestCase):
    """The rules a player's car obeys, applied to a lone bot on an empty road."""

    def test_speed_caps_match_players(self):
        drv = lone_bot("hard")
        top = drive(drv, 25)
        self.assertLessEqual(top, Config.BASE_MAX_SPEED + 1e-6)          # 250 km/h
        self.assertGreater(top, Config.BASE_MAX_SPEED * 0.95)
        self.assertEqual(drv.stats["boosts"], 0)                       # no cans -> no boost

    def test_boost_only_from_cans_and_capped(self):
        drv = lone_bot("hard")
        cans = [{"id": i, "type": "boost", "x": 0.0, "z": 60.0 + i * 5} for i in range(5)]
        drive(drv, 6, pickups=cans)
        self.assertLessEqual(drv.charges, Config.MAX_BOOST_CHARGES)    # never holds more than a player
        self.assertGreaterEqual(drv.charges + drv.stats["boosts"], Config.MAX_BOOST_CHARGES)
        top = drive(drv, 25, pickups=cans)
        self.assertGreater(drv.stats["boosts"], 0)
        self.assertGreater(top, Config.BASE_MAX_SPEED + 3)
        self.assertLessEqual(top, Config.BOOST_MAX_SPEED + 1e-6)       # 380 km/h

    def test_fuel_drains_refills_and_limps_when_empty(self):
        drv = lone_bot("hard")
        drive(drv, 10)
        used = Config.FUEL_MAX - drv.fuel  # drains only while on the throttle, like a player
        self.assertLessEqual(used, Config.FUEL_DRAIN_DRIVE * 10 + 1e-6)
        self.assertGreater(used, Config.FUEL_DRAIN_DRIVE * 10 * 0.5)
        drv.fuel, drv.v = 0.0, 0.0
        drive(drv, 8)
        self.assertLessEqual(drv.v, Config.LIMP_MAX_SPEED + 1e-6)
        z = drv.z
        drive(drv, 1, pickups=[{"id": 99, "type": "fuel", "x": drv.x, "z": z + 8}])
        self.assertGreater(drv.fuel, 0.0)
        self.assertEqual(drv.stats["fuel"], 1)

    def test_each_bot_collects_its_own_cans(self):
        a, b = lone_bot("hard"), lone_bot("hard")
        can = [{"id": 1, "type": "boost", "x": 0.0, "z": 40.0}]
        drive(a, 4, pickups=can)
        drive(b, 4, pickups=can)
        self.assertEqual(a.charges + a.stats["boosts"], 1)
        self.assertEqual(b.charges + b.stats["boosts"], 1)


@unittest.skipUnless(NODE, "node not installed")
class TestBotCollisionsMatchPlayers(unittest.TestCase):
    """Same contact -> same result as the real client physics (tests/physics_collisions.js)."""

    @classmethod
    def setUpClass(cls):
        out = subprocess.run([NODE, str(HARNESS), json.dumps(Config.physics_payload())],
                             capture_output=True, text=True, check=True, timeout=30)
        cls.js = json.loads(out.stdout)

    def _bot_at_harness_start(self):
        # The harness car: z=100, 40 m/s, throttle held, one 1/60 s frame.
        drv = lone_bot("hard")
        v = 40.0
        v += Config.ACCEL_RATE * (1 - 0.35 * v / Config.BASE_MAX_SPEED) / 60
        drv.v, drv.x, drv.z = v, 0.0, 100.0 + v / 60
        drv.clock = 1.0
        return drv

    def _check(self, name, drv, x0=0.0):
        js = self.js[name]
        self.assertAlmostEqual(drv.v / 40.0, js["speedKept"], delta=0.006, msg=name)
        self.assertAlmostEqual(abs(drv.x - x0), js["pushed"], delta=0.02, msg=name)

    def test_traffic_tiers(self):
        cases = {
            "obstacle_full": {"x": 0.4, "z": 102.5, "v": 0.0},
            "traffic_full": {"x": 0.4, "z": 102.5, "v": 12.0},
            "obstacle_clip": {"x": 1.3, "z": 102.5, "v": 0.0},
            "obstacle_graze": {"x": 1.9, "z": 102.5, "v": 0.0},
        }
        for name, o in cases.items():
            drv = self._bot_at_harness_start()
            traffic = [dict(o, id=1)]
            drv._traffic_hits(traffic, [o["z"]])
            self._check(name, drv)

    def test_car_contact_tiers(self):
        cases = {  # (dz, dx, v) relative to the harness car before its frame
            "car_full_hit": (3.0, 0.3, 25), "car_side_contact": (0.5, 1.2, 40),
            "car_graze": (1.0, 1.8, 40), "car_shoved": (-3.0, 0.2, 48),
        }
        for name, (dz, dx, v) in cases.items():
            drv = self._bot_at_harness_start()
            drv._car_contacts([{"id": "car", "x": dx, "z": 100.0 + dz, "v": v}])
            self._check(name, drv)


class TestBotSockets(unittest.TestCase):
    def setUp(self):
        with room_manager.lock:
            for code in list(room_manager.rooms):
                room_manager.delete_room(code)
        self.http = app.test_client()

    def test_host_adds_and_removes_bots_guest_cannot(self):
        code = self.http.post("/api/create-room", json={"user_id": "host"}).get_json()["code"]
        host = socketio.test_client(app, flask_test_client=self.http)
        guest = socketio.test_client(app, flask_test_client=self.http)
        host.emit("join_room", {"code": code, "user_id": "host", "name": "Host"})
        guest.emit("join_room", {"code": code, "user_id": "guest", "name": "Guest"})
        room = room_manager.get_room(code)
        host.emit("add_bot", {"level": "hard"})
        guest.emit("add_bot", {"level": "easy"})
        bots = [p for p in room.players.values() if p.is_bot]
        self.assertEqual(len(bots), 1)
        self.assertEqual(bots[0].bot_level, "hard")
        host.emit("remove_bot", {"user_id": bots[0].user_id})
        self.assertFalse(any(p.is_bot for p in room.players.values()))
        host.emit("add_bot", {"level": "medium"})
        guest.emit("leave_room", {})
        host.emit("leave_room", {})
        self.assertIsNone(room_manager.get_room(code))  # only a bot left -> closed
        host.disconnect()
        guest.disconnect()


if __name__ == "__main__":
    unittest.main()
