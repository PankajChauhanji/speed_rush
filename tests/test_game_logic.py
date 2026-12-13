"""Unit tests for Speed Rush pure game logic (no sockets required)."""
import unittest

from config import Config
from game.manager import RoomManager
from game.track import generate_track_items


class TestTrackGenerator(unittest.TestCase):
    def test_deterministic_generation(self):
        a = generate_track_items(5000, seed=4242)
        b = generate_track_items(5000, seed=4242)
        self.assertEqual(a, b)
        self.assertTrue(len(a) > 25)

    def test_contains_fuel_boost_and_obstacles(self):
        items = generate_track_items(3000, seed=12345)
        types = {i["type"] for i in items}
        self.assertEqual(types, {"fuel", "boost", "obstacle"})

    def test_start_and_finish_zones_clear(self):
        length = 5000
        items = generate_track_items(length, seed=999)
        for item in items:
            self.assertGreaterEqual(item["z"], 100.0)
            self.assertLessEqual(item["z"], length - 80.0)

    def test_obstacles_never_block_more_than_two_lanes(self):
        items = generate_track_items(7000, seed=777)
        obstacles = [i for i in items if i["type"] == "obstacle"]
        for obs in obstacles:
            nearby = [o for o in obstacles if abs(o["z"] - obs["z"]) < 20.0]
            lanes_blocked = {o["x"] for o in nearby}
            self.assertLessEqual(len(lanes_blocked), 2)


class TestRoomAndManager(unittest.TestCase):
    def test_room_lifecycle_styles_awards_and_cycle_theme(self):
        mgr = RoomManager()
        room = mgr.create_room(host_id="u1")
        self.assertEqual(room.track_length, 5000)
        self.assertEqual(room.location, "usa")

        p1, _, _ = room.add_or_reattach_player("u1", "Alex", "sid1")
        p2, _, _ = room.add_or_reattach_player("u2", "Sam", "sid2")
        self.assertNotEqual(p1.car_color, p2.car_color)

        self.assertTrue(room.set_car_color("u2", "#14532d"))
        self.assertTrue(room.set_car_style("u2", model="formula", livery="number", rims="mesh", rim_color="gold"))
        self.assertEqual(p2.car_model, "formula")
        self.assertEqual(p2.car_style["livery"], "number")
        self.assertEqual(p2.car_style["rim_color"], "gold")
        self.assertFalse(room.set_car_style("u2", model="tank"))
        self.assertFalse(room.set_car_style("u2", livery="flames", spoiler="rocket"))
        self.assertEqual(p2.car_style["spoiler"], "lip")  # junk ignored, default kept

        self.assertTrue(room.set_track_preset("1km"))
        self.assertTrue(room.set_location("europe"))
        self.assertFalse(room.set_location("mars"))

        payload = room.start_countdown()
        self.assertEqual(payload["location"], "europe")
        self.assertEqual(payload["grid"][1]["car_model"], "formula")
        self.assertEqual(payload["grid"][1]["car_style"]["rims"], "mesh")

        start_ts = room.begin_racing(now=1000.0)
        room.record_finish("u2", stats={"boosts": 3, "fuel": 2, "bumps": 0, "draft_sec": 2.4}, now=start_ts + 32.0)
        room.record_finish("u1", stats={"boosts": 1, "fuel": 1, "bumps": 2, "draft_sec": 0.2}, now=start_ts + 35.0)
        results = room.finish_race()
        self.assertEqual([r["user_id"] for r in results], ["u2", "u1"])
        self.assertIn("🛡️ Clean Driver", results[0]["awards"])
        self.assertIn("🚀 Turbo Addict", results[0]["awards"])

        room.reset_to_lobby()
        self.assertEqual(room.state, "LOBBY")

    def test_multi_row_staggered_grid_for_six_players(self):
        mgr = RoomManager()
        room = mgr.create_room(host_id="u1")
        for i in range(1, 7):
            room.add_or_reattach_player(f"u{i}", f"Racer{i}", f"sid{i}")
        grid = room.start_countdown()["grid"]
        self.assertEqual(len(grid), 6)
        self.assertGreater(grid[0]["z"], grid[3]["z"])
        self.assertLessEqual(grid[3]["z"], -9.5)

    def test_host_migration_and_sweeper(self):
        mgr = RoomManager()
        room = mgr.create_room(host_id="u1", now=90.0)
        room.add_or_reattach_player("u1", "Host", "sid1", now=91.0)
        room.add_or_reattach_player("u2", "Friend", "sid2", now=92.0)
        room.mark_disconnected("u1", now=100.0)
        mgr.sweep(now=100.0 + Config.HOST_GRACE - 1)
        self.assertEqual(room.host_id, "u1")
        changes = mgr.sweep(now=100.0 + Config.HOST_GRACE + 1)
        self.assertEqual(room.host_id, "u2")
        self.assertIn(room.code, changes["roster"])
        # Offline seat is removed after the disconnect grace.
        mgr.sweep(now=100.0 + Config.DISCONNECT_GRACE + 1)
        self.assertNotIn("u1", room.players)


if __name__ == "__main__":
    unittest.main()
