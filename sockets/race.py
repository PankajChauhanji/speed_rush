"""
Real-time race socket handlers for ToyRush 3D.
Includes hot-path car_state relay, player_emote (horn/reactions), and race_finish.
"""
import logging

from flask import request

from config import Config
from game.manager import room_manager
from .common import broadcast_room
from . import director

log = logging.getLogger("toyrush_3d.race")


def register(socketio) -> None:
    @socketio.on("car_state")
    def handle_car_state(data):
        if not isinstance(data, dict):
            return
        lookup = room_manager.lookup_sid(request.sid)
        if not lookup:
            return
        code, user_id = lookup
        room = room_manager.get_room(code)
        if not room or room.state != "RACING":
            return

        player = room.get_player(user_id)
        if not player or player.spectator:
            return

        z_val = data.get("z")
        if isinstance(z_val, (int, float)):
            player.last_z = float(z_val)

        relay = {
            "u": user_id,
            "s": player.grid_slot,
            "x": data.get("x", 0),
            "z": data.get("z", 0),
            "v": data.get("v", 0),
            "y": data.get("y", 0),
            "b": 1 if data.get("b") else 0,
            "k": 1 if data.get("k") else 0,
        }
        socketio.emit("car_state", relay, to=code, include_self=False)

    @socketio.on("player_emote")
    def handle_player_emote(data):
        """Relay car horn or whitelisted quick emoji reaction to the room."""
        if not isinstance(data, dict):
            return
        lookup = room_manager.lookup_sid(request.sid)
        if not lookup:
            return
        code, user_id = lookup
        room = room_manager.get_room(code)
        if not room:
            return
        player = room.get_player(user_id)
        if not player:
            return

        kind = (data.get("kind") or "").strip()
        val = (data.get("val") or "").strip()
        if kind == "horn":
            val = "📯"
        elif kind == "emoji" and val in Config.ALLOWED_EMOJIS:
            pass
        else:
            return

        socketio.emit(
            "player_emote",
            {"u": user_id, "name": player.name, "color": player.car_color, "kind": kind, "val": val},
            to=code,
        )

    @socketio.on("race_finish")
    def handle_race_finish(data=None):
        data = data or {}
        lookup = room_manager.lookup_sid(request.sid)
        if not lookup:
            return
        code, user_id = lookup
        room = room_manager.get_room(code)
        if not room or room.state != "RACING":
            return

        finish_info = room.record_finish(user_id, stats=data.get("stats"))
        if not finish_info:
            return

        socketio.emit("player_finished", finish_info, to=code)

        if room.all_connected_racers_finished():
            results = room.finish_race()
            socketio.emit("race_ended", {"results": results}, to=code)
            broadcast_room(socketio, room)
        elif not room.finish_grace_started:
            room.finish_grace_started = True
            socketio.emit("finish_grace_started", {"seconds": Config.FINISH_GRACE_SEC}, to=code)
            director.start_finish_grace(socketio, code, room.race_gen)
