"""Moving traffic: server (bots) and every client must agree on positions."""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

from game.track import TRAFFIC_GAP, TRAFFIC_MAX_SPEED, TRAFFIC_MIN_SPEED, generate_track_items, traffic_positions

NODE = shutil.which("node")
HARNESS = Path(__file__).with_name("traffic_parity.js")


class TestTraffic(unittest.TestCase):
    def setUp(self):
        self.obstacles = [i for i in generate_track_items(7000, 9001) if i["type"] == "obstacle"]

    def test_speeds_in_range(self):
        for o in self.obstacles:
            self.assertGreaterEqual(o["v"], TRAFFIC_MIN_SPEED)
            self.assertLessEqual(o["v"], TRAFFIC_MAX_SPEED)  # 40-80 km/h

    def test_no_vehicle_drives_through_another(self):
        for t in (0, 10, 45, 90, 180, 400):
            pos = traffic_positions(self.obstacles, t)
            lanes = {}
            for o in self.obstacles:
                lanes.setdefault(o["x"], []).append(pos[o["id"]][0])
            for zs in lanes.values():
                zs.sort()
                for a, b in zip(zs, zs[1:]):
                    self.assertGreaterEqual(b - a, TRAFFIC_GAP - 1e-6, f"t={t}")

    def test_everyone_moves_forward(self):
        p0 = traffic_positions(self.obstacles, 0)
        p1 = traffic_positions(self.obstacles, 20)
        for o in self.obstacles:
            self.assertGreater(p1[o["id"]][0], p0[o["id"]][0] + 100)

    @unittest.skipUnless(NODE, "node not installed")
    def test_python_and_javascript_agree(self):
        times = [0, 5.5, 33.3, 120, 300]
        out = subprocess.run([NODE, str(HARNESS), json.dumps({"items": self.obstacles, "times": times})],
                             capture_output=True, text=True, check=True, timeout=30)
        js = json.loads(out.stdout)
        worst = 0.0
        for t in times:
            py = traffic_positions(self.obstacles, t)
            for o in self.obstacles:
                jz, jv = js[str(t) if str(t) in js else str(int(t))][str(o["id"])]
                worst = max(worst, abs(jz - py[o["id"]][0]), abs(jv - py[o["id"]][1]))
        self.assertLess(worst, 1e-6, f"server/client traffic differ by {worst}")


if __name__ == "__main__":
    unittest.main()
