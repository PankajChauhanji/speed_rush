"""Remote cars stay smooth under network jitter (needs Node; skipped otherwise).

Regression for "cars stop for a moment and jump": snapshots used to be placed
on their ARRIVAL time, so bunched or late packets showed as stop-and-go.
Also checks the buffer (= added delay) adapts: small on good links, larger
only where the connection is jittery.

Run: python -m unittest tests.test_net_sync
"""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

NODE = shutil.which("node")
HARNESS = Path(__file__).with_name("net_sync_smooth.js")


@unittest.skipUnless(NODE, "node not installed")
class TestNetSyncSmooth(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        out = subprocess.run([NODE, str(HARNESS)], capture_output=True, text=True, check=True, timeout=60)
        cls.r = json.loads(out.stdout)

    def test_cars_never_stop_or_go_backwards(self):
        for jitter, r in self.r.items():
            self.assertGreater(r["minStep"], 0.0, f"jitter {jitter} ms")

    def test_steady_driving_is_smooth(self):
        # One-frame error in metres = m/s / 60; a car moves ~0.7 m per frame.
        for jitter, r in self.r.items():
            self.assertLess(r["fwdErr"] / 60, 0.2, f"forward, jitter {jitter} ms")
            self.assertLess(r["sideErr"], 2.0, f"sideways, jitter {jitter} ms")

    def test_buffer_adapts_to_the_connection(self):
        self.assertLessEqual(self.r["10"]["bufferMs"], 75)      # good link: low delay
        self.assertLessEqual(self.r["40"]["bufferMs"], 110)     # normal Wi-Fi
        self.assertLessEqual(self.r["80"]["bufferMs"], 160)     # jittery mobile: more buffer
        self.assertGreater(self.r["80"]["bufferMs"], self.r["10"]["bufferMs"] + 30)

    def test_network_stall_recovers_without_a_jump(self):
        for jitter, r in self.r.items():
            self.assertLess(r["stallSnapM"], 0.6, f"jitter {jitter} ms")

if __name__ == "__main__":
    unittest.main()
