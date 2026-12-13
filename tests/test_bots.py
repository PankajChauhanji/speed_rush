"""Computer opponents: driving, finishing, room rules."""
import unittest

from app import app, socketio
from config import Config
from game import bots as botlib
from game.manager import RoomManager, room_manager


def run_race(room, seconds, dt=1 / 30):
    finishes = []
    t = 0.0
    while t < seconds:
        finishes += room.step_bots(dt)
        t += dt
    return finishes


class TestBotDriving(unittest.TestCase):
    def setUp(self):
        self.mgr = RoomManager()
        self.room = self.mgr.create_room(host_id="h")
        self.room.add_or_reattach_player("h", "Human", "sid-h")
        self.room.set_track_preset("1km")

    def test_bots_drive_finish_and_hard_beats_easy(self):
        hard_wins = 0
        for trial in range(6):
            room = self.mgr.create_room(host_id=f"h{trial}")
            room.add_or_reattach_player(f"h{trial}", "Human", f"sid{trial}")
            room.set_track_preset("1km")
            easy, _ = room.add_bot("easy")
            hard, _ = room.add_bot("hard")
            room.start_countdown()
            room.begin_racing(now=0.0)
            finishes = run_race(room, 80)
            order = [f["user_id"] for f in finishes]
            self.assertEqual(set(order), {easy.user_id, hard.user_id}, "both bots finish 1 km")
            hard_wins += order[0] == hard.user_id
        self.assertGreaterEqual(hard_wins, 5)

    def test_bots_mostly_dodge_standing_vehicles(self):
        bot, _ = self.room.add_bot("hard")
        self.room.start_countdown()
        self.room.begin_racing(now=0.0)
        run_race(self.room, 40)
        drv = self.room.bot_drivers[bot.user_id]
        obstacles = len(self.room._bot_obstacles)
        self.assertTrue(drv.finished)
        self.assertLessEqual(len(drv.hit_ids), max(1, obstacles // 4))

    def test_race_waits_for_humans_not_bots(self):
        bot, _ = self.room.add_bot("hard")
        self.room.start_countdown()
        self.room.begin_racing(now=0.0)
        run_race(self.room, 60)
        self.assertTrue(self.room.players[bot.user_id].finished)
        self.assertIsNone(self.room.race_outcome())  # human still racing
        self.room.record_finish("h", stats={}, now=100.0)
        self.assertEqual(self.room.race_outcome(), "finish")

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
