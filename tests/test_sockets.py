"""In-process socket tests for room joining, reconnection, leaving and cleanup.

Run: python -m unittest tests.test_sockets
"""
import unittest

from app import app, socketio
from config import Config
from game.manager import room_manager


def events(client, name=None):
    got = client.get_received()
    if name is None:
        return got
    return [e["args"][0] if e["args"] else None for e in got if e["name"] == name]


class SocketTestBase(unittest.TestCase):
    def setUp(self):
        with room_manager.lock:
            for code in list(room_manager.rooms):
                room_manager.delete_room(code)
            room_manager._retired_codes.clear()
        self.http = app.test_client()
        self.clients = []

    def tearDown(self):
        for c in self.clients:
            if c.is_connected():
                c.disconnect()

    def connect(self):
        c = socketio.test_client(app, flask_test_client=self.http)
        self.clients.append(c)
        return c

    def create_room(self, uid="host"):
        res = self.http.post("/api/create-room", json={"user_id": uid})
        self.assertEqual(res.status_code, 201)
        return res.get_json()["code"]

    def join(self, client, code, uid, name):
        client.emit("join_room", {"code": code, "user_id": uid, "name": name})
        return events(client)


class TestJoinAndRoster(SocketTestBase):
    def test_two_players_share_one_room(self):
        code = self.create_room("host")
        a, b = self.connect(), self.connect()
        got = self.join(a, code, "host", "Alex")
        self.assertTrue(any(e["name"] == "room_joined" for e in got))
        got = self.join(b, code, "guest", "Sam")
        joined = [e for e in got if e["name"] == "room_joined"][0]["args"][0]
        self.assertEqual(len(joined["room"]["players"]), 2)
        self.assertEqual(joined["room"]["host_id"], "host")

        # Host sees the guest arrive...
        updates = events(a, "room_update")
        self.assertEqual(len(updates[-1]["players"]), 2)
        # ...and both sockets really are in the same Socket.IO room.
        b.emit("player_emote", {"kind": "horn"})
        self.assertEqual(events(a, "player_emote")[0]["u"], "guest")

    def test_unknown_room_is_reported(self):
        c = self.connect()
        c.emit("join_room", {"code": "ZZZZ", "user_id": "x", "name": "X"})
        err = events(c, "room_error")[0]
        self.assertEqual(err["reason"], "room_not_found")

    def test_room_page_redirects_when_room_missing(self):
        res = self.http.get("/room/QQQQ")
        self.assertEqual(res.status_code, 302)
        self.assertIn("missing=QQQQ", res.headers["Location"])

    def test_room_full(self):
        code = self.create_room("u0")
        for i in range(Config.MAX_PLAYERS):
            self.join(self.connect(), code, f"u{i}", f"P{i}")
        extra = self.connect()
        extra.emit("join_room", {"code": code, "user_id": "late", "name": "Late"})
        self.assertEqual(events(extra, "room_error")[0]["reason"], "room_full")

    def test_codes_are_unique_and_not_reused_soon(self):
        codes = {self.create_room(f"h{i}") for i in range(50)}
        self.assertEqual(len(codes), 50)
        some = next(iter(codes))
        with room_manager.lock:
            room_manager.delete_room(some)
            self.assertIn(some, room_manager._retired_codes)


class TestReconnect(SocketTestBase):
    def test_stale_socket_disconnect_does_not_kick_reconnected_player(self):
        code = self.create_room("host")
        host = self.connect()
        self.join(host, code, "host", "Alex")
        old = self.connect()
        self.join(old, code, "guest", "Sam")

        # Guest's network flips: a new socket joins before the old one dies.
        new = self.connect()
        self.join(new, code, "guest", "Sam")
        self.assertEqual(len(events(old, "session_replaced")), 1)
        old.disconnect()

        room = room_manager.get_room(code)
        self.assertTrue(room.players["guest"].connected)
        # The live socket still acts as the guest.
        new.emit("player_emote", {"kind": "horn"})
        self.assertEqual(events(host, "player_emote")[0]["u"], "guest")

    def test_disconnect_then_rejoin_keeps_seat(self):
        code = self.create_room("host")
        host, guest = self.connect(), self.connect()
        self.join(host, code, "host", "Alex")
        self.join(guest, code, "guest", "Sam")
        guest.disconnect()
        room = room_manager.get_room(code)
        self.assertFalse(room.players["guest"].connected)
        again = self.connect()
        self.join(again, code, "guest", "Sam")
        self.assertTrue(room.players["guest"].connected)
        self.assertEqual(len(room.players), 2)

    def test_sync_reports_stale_socket(self):
        code = self.create_room("host")
        a = self.connect()
        self.join(a, code, "host", "Alex")
        ack = a.emit("sync", {"code": code}, callback=True)
        self.assertTrue(ack["room"])
        self.assertFalse(ack["stale"])

        stranger = self.connect()
        ack = stranger.emit("sync", {"code": code}, callback=True)
        self.assertTrue(ack["stale"])
        ack = stranger.emit("sync", {"code": "NOPE"}, callback=True)
        self.assertFalse(ack["room"])

    def test_unseated_socket_cannot_act(self):
        code = self.create_room("host")
        host = self.connect()
        self.join(host, code, "host", "Alex")
        intruder = self.connect()
        intruder.emit("start_race", {"code": code, "user_id": "host"})
        self.assertEqual(room_manager.get_room(code).state, "LOBBY")


class TestLeave(SocketTestBase):
    def test_leave_removes_player_and_moves_host(self):
        code = self.create_room("host")
        host, guest = self.connect(), self.connect()
        self.join(host, code, "host", "Alex")
        self.join(guest, code, "guest", "Sam")
        ack = host.emit("leave_room", {}, callback=True)
        self.assertTrue(ack["ok"])
        room = room_manager.get_room(code)
        self.assertNotIn("host", room.players)
        self.assertEqual(room.host_id, "guest")
        self.assertEqual(events(guest, "room_update")[-1]["host_id"], "guest")

    def test_last_player_leaving_closes_room(self):
        code = self.create_room("host")
        host = self.connect()
        self.join(host, code, "host", "Alex")
        host.emit("leave_room", {}, callback=True)
        self.assertIsNone(room_manager.get_room(code))

    def test_leaving_mid_race_ends_race_when_rest_finished(self):
        code = self.create_room("host")
        host, guest = self.connect(), self.connect()
        self.join(host, code, "host", "Alex")
        self.join(guest, code, "guest", "Sam")
        host.emit("start_race", {})
        room = room_manager.get_room(code)
        self.assertEqual(room.state, "COUNTDOWN")
        with room_manager.lock:
            room.begin_racing()
        room.race_start_ts -= 600  # pretend a long race so the time floor is irrelevant
        host.emit("race_finish", {"stats": {"boosts": "junk"}})
        events(guest)
        guest.emit("leave_room", {}, callback=True)
        self.assertEqual(room.state, "FINISHED")
        results = events(host, "race_ended")[0]["results"]
        self.assertEqual([r["user_id"] for r in results], ["host"])

    def test_forfeit_keeps_player_as_spectator(self):
        code = self.create_room("host")
        host, guest = self.connect(), self.connect()
        self.join(host, code, "host", "Alex")
        self.join(guest, code, "guest", "Sam")
        host.emit("start_race", {})
        room = room_manager.get_room(code)
        with room_manager.lock:
            room.begin_racing()
        ack = guest.emit("forfeit_race", {}, callback=True)
        self.assertTrue(ack["ok"])
        self.assertTrue(room.players["guest"].spectator)
        self.assertEqual(room.state, "RACING")
        ack = host.emit("forfeit_race", {}, callback=True)
        # No racers left -> back to lobby.
        self.assertEqual(room.state, "LOBBY")

    def test_refresh_mid_race_keeps_race_until_grace_expires(self):
        code = self.create_room("host")
        host = self.connect()
        self.join(host, code, "host", "Alex")
        host.emit("start_race", {})
        room = room_manager.get_room(code)
        with room_manager.lock:
            room.begin_racing()
        host.disconnect()
        self.assertEqual(room.state, "RACING")  # a refresh must not cancel it
        again = self.connect()
        got = self.join(again, code, "host", "Alex")
        joined = [e for e in got if e["name"] == "room_joined"][0]["args"][0]
        self.assertEqual(joined["active_race"]["state"], "RACING")

        again.disconnect()
        dropped_at = room.players["host"].disconnected_at
        with room_manager.lock:
            changes = room_manager.sweep(now=dropped_at + Config.DISCONNECT_GRACE + 1)
        self.assertEqual(changes["race"].get(code), "lobby")


class TestNetcodeAndCleanup(SocketTestBase):
    def test_car_state_is_validated_and_batched(self):
        code = self.create_room("host")
        host, guest = self.connect(), self.connect()
        self.join(host, code, "host", "Alex")
        self.join(guest, code, "guest", "Sam")
        host.emit("start_race", {})
        room = room_manager.get_room(code)
        with room_manager.lock:
            room.begin_racing()
        guest.emit("car_state", {"x": 1.5, "z": 120.0, "v": 30, "y": 0.1, "b": 1})
        host.emit("car_state", {"x": float("nan"), "z": 1, "v": 1, "y": 0})
        batch = room.take_net_batch()
        self.assertEqual(len(batch), 1)
        self.assertEqual(batch[0][0], room.players["guest"].grid_slot)
        self.assertEqual(batch[0][2], 120.0)
        self.assertEqual(room.take_net_batch(), [])

    def test_unjoined_and_empty_rooms_are_reaped(self):
        code = self.create_room("lonely")
        room = room_manager.get_room(code)
        with room_manager.lock:
            room_manager.sweep(now=room.created_at + Config.UNJOINED_ROOM_TTL + 1)
        self.assertIsNone(room_manager.get_room(code))

        code = self.create_room("host")
        c = self.connect()
        self.join(c, code, "host", "Alex")
        c.disconnect()
        room = room_manager.get_room(code)
        with room_manager.lock:
            room_manager.sweep(now=room.empty_since + Config.ROOM_EMPTY_GRACE + 1)
        self.assertIsNone(room_manager.get_room(code))
        self.assertEqual(room_manager.stats()["sockets"], 0)

    def test_repeat_create_by_same_user_does_not_pile_up(self):
        for _ in range(5):
            self.create_room("clicky")
        self.assertEqual(len(room_manager.rooms), 1)

    def test_pages_are_not_cached_and_assets_are_versioned(self):
        res = self.http.get("/")
        self.assertIn("no-store", res.headers["Cache-Control"])
        code = self.create_room("host")
        html = self.http.get(f"/room/{code}").get_data(as_text=True)
        self.assertIn("lobby.js?v=", html)
        import re
        js = re.search(r'src="(/static/js/scene3d\.js\?v=[^"]+)"', html).group(1)
        res = self.http.get(js, headers={"Accept-Encoding": "gzip"})
        self.assertEqual(res.headers.get("Content-Encoding"), "gzip")
        self.assertIn("immutable", res.headers["Cache-Control"])


class TestLocations(SocketTestBase):
    def test_host_sets_location_guests_cannot(self):
        code = self.create_room("host")
        host, guest = self.connect(), self.connect()
        self.join(host, code, "host", "Alex")
        self.join(guest, code, "guest", "Sam")
        room = room_manager.get_room(code)
        self.assertEqual(room.location, "usa")
        host.emit("update_settings", {"location": "india"})
        self.assertEqual(room.location, "india")
        guest.emit("update_settings", {"location": "europe"})
        self.assertEqual(room.location, "india")
        host.emit("update_settings", {"location": "mars"})
        self.assertEqual(room.location, "india")
        host.emit("start_race", {})
        payload = [e for e in events(guest, "race_countdown")][-1]
        self.assertEqual(payload["location"], "india")

    def test_room_page_lists_only_location_scripts_not_loads(self):
        code = self.create_room("host")
        html = self.http.get(f"/room/{code}").get_data(as_text=True)
        self.assertIn("locations/usa.js?v=", html)          # URL known to the page...
        self.assertNotIn('src="/static/js/locations/', html)  # ...but never loaded up-front
        self.assertIn("locations/uttarakhand.js?v=", html)
        for loc in ("usa", "india", "africa", "europe", "uttarakhand"):
            self.assertEqual(self.http.get(f"/static/js/locations/{loc}.js").status_code, 200)


class TestInstallable(SocketTestBase):
    def test_manifest_service_worker_and_icons(self):
        res = self.http.get("/manifest.json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.mimetype, "application/manifest+json")
        manifest = res.get_json(force=True)
        for icon in manifest["icons"]:
            self.assertEqual(self.http.get(icon["src"]).status_code, 200, icon["src"])
        sw = self.http.get("/sw.js")
        self.assertEqual(sw.status_code, 200)
        self.assertEqual(sw.headers.get("Service-Worker-Allowed"), "/")
        self.assertEqual(self.http.get("/favicon.ico").status_code, 200)
        page = self.http.get("/").get_data(as_text=True)
        self.assertIn('rel="manifest"', page)
        self.assertIn("install.js?v=", page)

if __name__ == "__main__":
    unittest.main()
