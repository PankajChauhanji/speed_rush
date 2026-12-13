"""End-to-end race flow through the REAL server loop (countdown task + race ticker).

Guards the "Quick Race: bots never leave the start line" bug: these tests
go through /api/create-room -> join_room -> start_race -> race_go -> ``cars``
packets, exactly like a browser, instead of calling room.step_bots directly.

Also checks that every static file the pages reference exists, and that the
client's list of required scripts matches real files (a missing upload used
to freeze the race with no visible error).

Run: python -m unittest tests.test_race_flow
"""
import os
import re
import unittest

import app as app_module
from app import app, socketio
from config import Config
from game.manager import room_manager

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class RaceFlowTest(unittest.TestCase):
    def setUp(self):
        with room_manager.lock:
            for code in list(room_manager.rooms):
                room_manager.delete_room(code)
        self.http = app.test_client()
        self._countdown = Config.COUNTDOWN_SEC
        Config.COUNTDOWN_SEC = 0.5  # keep the test quick; the tasks read it at call time
        self.client = None

    def tearDown(self):
        Config.COUNTDOWN_SEC = self._countdown
        if self.client and self.client.is_connected():
            self.client.disconnect()

    def _quick_race(self, bots=3):
        res = self.http.post("/api/create-room", json={"user_id": "solo", "bots": bots})
        self.assertEqual(res.status_code, 201)
        code = res.get_json()["code"]
        self.client = socketio.test_client(app, flask_test_client=self.http)
        self.client.emit("join_room", {"code": code, "name": "Solo", "user_id": "solo"})
        self.client.get_received()
        self.client.emit("start_race", {})
        return code

    def _collect(self, seconds):
        got = []
        socketio.sleep(seconds)  # lets the countdown task and the race ticker run
        for e in self.client.get_received():
            got.append((e["name"], e["args"][0] if e["args"] else None))
        return got

    def test_bots_drive_away_from_the_grid(self):
        code = self._quick_race(bots=3)
        got = self._collect(Config.COUNTDOWN_SEC + 3.0)
        names = [n for n, _ in got]
        self.assertIn("race_countdown", names)
        self.assertIn("race_go", names)

        grid = next(a for n, a in got if n == "race_countdown")["grid"]
        bot_slots = {g["slot"] for g in grid if g.get("is_bot")}
        self.assertEqual(len(bot_slots), 3)

        # Distinct starting spots: nobody shares a grid box.
        room = room_manager.get_room(code)
        slots = [p.grid_slot for p in room.players.values()]
        self.assertEqual(len(slots), len(set(slots)))

        cars = [a for n, a in got if n == "cars"]
        self.assertGreater(len(cars), 20, "race ticker sent too few car packets")
        first, last = {}, {}
        for packet in cars:
            for row in packet["c"]:
                slot, z = row[0], row[2]
                first.setdefault(slot, z)
                last[slot] = z
        for slot in bot_slots:
            self.assertIn(slot, last, f"bot in slot {slot} never appeared in a cars packet")
            self.assertGreater(last[slot] - first[slot], 20.0, f"bot in slot {slot} did not drive away")
        # Every packet carries the server race time; steady ~30 Hz cadence.
        ts = [p["t"] for p in cars]
        self.assertTrue(all(b > a for a, b in zip(ts, ts[1:])), "server time must increase")
        gaps = sorted(b - a for a, b in zip(ts, ts[1:]))
        self.assertTrue(25 <= gaps[len(gaps) // 2] <= 45, f"median tick gap {gaps[len(gaps) // 2]} ms")
        # Bots in different lanes / positions, not stacked on one spot.
        xs = {round(r[1], 1) for r in cars[-1]["c"]}
        self.assertGreater(len(xs), 1)

    def test_bots_still_drive_if_traffic_breaks(self):
        code = self._quick_race(bots=2)
        socketio.sleep(Config.COUNTDOWN_SEC + 0.2)
        with room_manager.lock:
            room = room_manager.get_room(code)
            self.assertEqual(room.state, "RACING")
            room._bot_obstacles.append({"broken": True})  # malformed traffic entry
            z0 = {uid: d.z for uid, d in room.bot_drivers.items()}
        with self.assertLogs("speed_rush.room", level="ERROR"):
            socketio.sleep(2.5)
        with room_manager.lock:
            for uid, drv in room.bot_drivers.items():
                self.assertGreater(drv.z - z0[uid], 15.0)


class StaticFilesTest(unittest.TestCase):
    def test_every_referenced_static_file_exists(self):
        self.assertEqual(app_module.missing_static_files(), [])

    def test_client_required_scripts_exist_and_are_loaded(self):
        with open(os.path.join(ROOT, "static/js/lobby.js"), encoding="utf-8") as fh:
            lobby = fh.read()
        block = re.search(r"const REQUIRED = \{(.*?)\};", lobby, re.S).group(1)
        files = re.findall(r'"(js/[^"]+)"', block)
        self.assertGreater(len(files), 10)
        with open(os.path.join(ROOT, "templates/room.html"), encoding="utf-8") as fh:
            room_html = fh.read()
        for f in files:
            self.assertTrue(os.path.isfile(os.path.join(ROOT, "static", f)), f)
            self.assertIn(f"filename='{f}'", room_html, f"{f} not loaded by room.html")


if __name__ == "__main__":
    unittest.main()
