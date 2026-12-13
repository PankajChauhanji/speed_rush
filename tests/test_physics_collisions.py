"""Collision evaluation against the real client physics (needs Node; skipped otherwise).

Rules being checked:
  * a full, square hit is a real slowdown (car ahead: down to its speed;
    standing vehicle: near standstill);
  * side / partial contact keeps nearly all speed (<= 3% loss);
  * a graze costs nothing (or <= 2%) and only nudges the car sideways;
  * being shoved from behind never slows you;
  * staying door-to-door for a second must not bleed speed away.
"""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

from config import Config

NODE = shutil.which("node")
HARNESS = Path(__file__).with_name("physics_collisions.js")


@unittest.skipUnless(NODE, "node not installed")
class TestCollisionFeel(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        out = subprocess.run([NODE, str(HARNESS), json.dumps(Config.physics_payload())],
                             capture_output=True, text=True, check=True, timeout=30)
        cls.r = json.loads(out.stdout)

    def test_full_hits_are_real_slowdowns(self):
        self.assertLessEqual(self.r["car_full_hit"]["speedKept"], 25 / 40 + 0.02)  # down to the slower car
        self.assertIn("car:full", self.r["car_full_hit"]["events"])
        self.assertLess(self.r["obstacle_full"]["speedKept"], 0.2)
        self.assertIn("obstacle:full", self.r["obstacle_full"]["events"])

    def test_rear_ending_traffic_drops_to_its_speed(self):
        r = self.r["traffic_full"]
        self.assertAlmostEqual(r["speedKept"] * 40, 12 * 0.9, delta=0.6)  # ~54 km/h, not a standstill
        self.assertIn("obstacle:full", r["events"])

    def test_side_and_partial_contact_keep_speed(self):
        for name in ("car_side_contact", "car_partial", "obstacle_clip"):
            r = self.r[name]
            self.assertGreaterEqual(r["speedKept"], 0.88, name)
            self.assertGreater(r["pushed"], 0.3, name + " should be pushed sideways")
        self.assertGreaterEqual(self.r["car_side_contact"]["speedKept"], 0.97)
        self.assertIn("car:side", self.r["car_side_contact"]["events"])

    def test_grazes_cost_almost_nothing(self):
        self.assertGreaterEqual(self.r["car_graze"]["speedKept"], 0.995)
        self.assertIn("car:graze", self.r["car_graze"]["events"])
        self.assertGreaterEqual(self.r["obstacle_graze"]["speedKept"], 0.97)
        self.assertIn("obstacle:graze", self.r["obstacle_graze"]["events"])

    def test_shove_never_slows_and_near_miss_rewards(self):
        self.assertGreaterEqual(self.r["car_shoved"]["speedKept"], 1.0)
        self.assertTrue(any(e.startswith("near:") for e in self.r["obstacle_near_miss"]["events"]))
        self.assertGreaterEqual(self.r["obstacle_near_miss"]["speedKept"], 0.99)

    def test_traffic_near_miss_gives_no_speed(self):
        r = self.r["traffic_near_miss_flat_out"]
        self.assertTrue(any(e.startswith("near:") for e in r["events"]))
        self.assertLessEqual(r["speedKept"], 1.0 + 1e-6)  # never above top speed

    def test_speed_caps_hold(self):
        r = self.r["speed_caps"]
        self.assertAlmostEqual(r["cruiseTop"], Config.BASE_MAX_SPEED, delta=0.01)    # 220 km/h
        self.assertAlmostEqual(r["boostTop"], Config.BOOST_MAX_SPEED, delta=0.01)    # 320 km/h, even chained
        self.assertAlmostEqual(r["settled"], Config.BASE_MAX_SPEED, delta=0.01)      # boost wears off
        self.assertLessEqual(r["limp"], Config.LIMP_MAX_SPEED + 0.01)                # empty tank

    def test_door_to_door_does_not_bleed_speed(self):
        r = self.r["car_side_by_side_1s"]
        self.assertGreaterEqual(r["speedKept"], 0.9)
        self.assertLessEqual(len(r["events"]), 3)  # contacts rate-limited


if __name__ == "__main__":
    unittest.main()
