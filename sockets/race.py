"""
Real-time race socket handlers for Speed Rush.

car_state is NOT relayed one packet at a time (that is N x N emits per tick).
Each report is validated and stored on the player; the race ticker in
sockets/director.py sends one batched ``cars`` packet per room per tick.
"""
import logging
import time

from flask import request

from config import Config
from game.manager import room_manager
from .common import broadcast_room, end_race, locked
from . import director

log = logging.getLogger("speed_rush.race")


def register(socketio) -> None:
    def handle_car_state(sid, data=None):
        """Hot path: ~20 events/s per racer.

        Registered on the raw python-socketio server, NOT via @socketio.on:
        Flask-SocketIO wraps every event in a Flask request context and decodes
        the session cookie, which this handler never needs.
        """
        if not isinstance(data, dict):
            return
        with room_manager.lock:
            room, player = room_manager.resolve(sid)
            if player:
                room.accept_car_state(player.user_id, data, time.time())

    socketio.server.on("car_state", handle_car_state, namespace="/")

    @socketio.on("player_emote")
    @locked
    def handle_player_emote(data=None):
        """Relay a car horn or whitelisted quick reaction to the room."""
        if not isinstance(data, dict):
            return
        room, player = room_manager.resolve(request.sid)
        if not player:
            return
        now = time.time()
        if now - player.last_emote_at < Config.EMOTE_MIN_GAP:
            return

        kind = (data.get("kind") or "").strip()
        val = (data.get("val") or "").strip()
        if kind == "horn":
            val = "📯"
        elif not (kind == "emoji" and val in Config.ALLOWED_EMOJIS):
            return
        player.last_emote_at = now
        socketio.emit(
            "player_emote",
            {"u": player.user_id, "name": player.name, "color": player.car_color, "kind": kind, "val": val},
            to=room.code,
        )

    @socketio.on("race_finish")
    @locked
    def handle_race_finish(data=None):
        data = data if isinstance(data, dict) else {}
        room, player = room_manager.resolve(request.sid)
        if not player or room.state != "RACING":
            return

        finish_info = room.record_finish(player.user_id, stats=data.get("stats"))
        if not finish_info:
            return

        socketio.emit("player_finished", finish_info, to=room.code)
        broadcast_room(socketio, room)

        outcome = room.race_outcome()
        if outcome:
            end_race(socketio, room, outcome)
        elif not room.finish_grace_started:
            room.finish_grace_started = True
            socketio.emit("finish_grace_started", {"seconds": Config.FINISH_GRACE_SEC}, to=room.code)
            director.start_finish_grace(socketio, room.code, room.race_gen)
