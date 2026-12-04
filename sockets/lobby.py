"""
Lobby & room lifecycle socket handlers for Speed Rush.
"""
import logging

from flask import request
from flask_socketio import emit, join_room as sio_join, leave_room as sio_leave

from config import Config
from game.manager import room_manager
from .common import broadcast_room
from . import director

log = logging.getLogger("speed_rush.lobby")


def register(socketio) -> None:
    @socketio.on("join_room")
    def handle_join_room(data):
        data = data or {}
        code = (data.get("code") or "").strip().upper()
        name = (data.get("name") or "").strip()
        user_id = (data.get("user_id") or "").strip()

        if not user_id:
            emit("error", {"message": "Missing player identity."})
            return

        room = room_manager.get_room(code)
        if room is None:
            emit("error", {"message": f"Room '{code}' not found. Check the code or create a new room."})
            return

        player, err = room.add_or_reattach_player(user_id=user_id, name=name, sid=request.sid)
        if err:
            emit("error", {"message": err})
            return

        room_manager.bind_sid(request.sid, code, user_id)
        sio_join(code)
        log.info("player %s (%s) joined room %s", player.name, user_id, code)

        joined_payload = {
            "room": room.public_state(),
            "you": player.public(),
        }
        if room.state in ("COUNTDOWN", "RACING"):
            joined_payload["active_race"] = {
                "race_gen": room.race_gen,
                "state": room.state,
                "track_preset": room.track_preset,
                "track_length": room.track_length,
                "track_seed": room.track_seed,
                "time_theme": room.time_theme,
                "items": room.track_items,
                "physics": Config.physics_payload(),
                "grid": [
                    {
                        "slot": p.grid_slot,
                        "user_id": p.user_id,
                        "name": p.name,
                        "car_color": p.car_color,
                        "car_model": p.car_model,
                        "car_decal": p.car_decal,
                        "x": 0.0,
                        "z": p.last_z,
                    }
                    for p in room.players.values()
                    if not p.spectator
                ],
            }

        emit("room_joined", joined_payload)
        broadcast_room(socketio, room)

    @socketio.on("select_color")
    def handle_select_color(data):
        data = data or {}
        lookup = room_manager.lookup_sid(request.sid)
        if not lookup:
            return
        code, user_id = lookup
        room = room_manager.get_room(code)
        if not room or room.state != "LOBBY":
            return

        color = (data.get("color") or "").strip().lower()
        if room.set_car_color(user_id, color):
            broadcast_room(socketio, room)

    @socketio.on("select_car_style")
    def handle_select_car_style(data):
        data = data or {}
        lookup = room_manager.lookup_sid(request.sid)
        if not lookup:
            return
        code, user_id = lookup
        room = room_manager.get_room(code)
        if not room or room.state != "LOBBY":
            return

        model = (data.get("model") or "").strip().lower() or None
        decal = (data.get("decal") or "").strip().lower() or None
        if room.set_car_style(user_id, model=model, decal=decal):
            broadcast_room(socketio, room)

    @socketio.on("update_settings")
    def handle_update_settings(data):
        data = data or {}
        lookup = room_manager.lookup_sid(request.sid)
        if not lookup:
            return
        code, user_id = lookup
        room = room_manager.get_room(code)
        if not room or room.state != "LOBBY":
            return
        if room.host_id != user_id:
            emit("error", {"message": "Only the host can change race settings."})
            return

        changed = False
        if "track_preset" in data:
            preset = (data.get("track_preset") or "").strip().lower()
            if room.set_track_preset(preset):
                changed = True
        if "time_theme" in data:
            theme = (data.get("time_theme") or "").strip().lower()
            if room.set_time_theme(theme):
                changed = True
        if changed:
            broadcast_room(socketio, room)

    @socketio.on("start_race")
    def handle_start_race(data=None):
        lookup = room_manager.lookup_sid(request.sid)
        if not lookup:
            return
        code, user_id = lookup
        room = room_manager.get_room(code)
        if not room:
            return
        if room.host_id != user_id:
            emit("error", {"message": "Only the host can start the race."})
            return
        if room.state not in ("LOBBY", "FINISHED"):
            return

        connected = [p for p in room.players.values() if p.connected]
        if len(connected) < Config.MIN_PLAYERS:
            emit("error", {"message": f"Need at least {Config.MIN_PLAYERS} player to start."})
            return

        payload = room.start_countdown()
        broadcast_room(socketio, room)
        director.start_countdown(socketio, code, room.race_gen, payload)

    @socketio.on("return_to_lobby")
    def handle_return_to_lobby(data=None):
        lookup = room_manager.lookup_sid(request.sid)
        if not lookup:
            return
        code, user_id = lookup
        room = room_manager.get_room(code)
        if not room:
            return
        if room.host_id != user_id:
            emit("error", {"message": "Only the host can return the room to lobby."})
            return

        room.reset_to_lobby()
        broadcast_room(socketio, room)

    @socketio.on("leave_room")
    def handle_leave_room(data=None):
        lookup = room_manager.unbind_sid(request.sid)
        if not lookup:
            return
        code, user_id = lookup
        sio_leave(code)
        room = room_manager.get_room(code)
        if not room:
            return
        room.remove_player(user_id)
        if room.get_player(room.host_id) is None:
            room.reassign_host()
        if room.has_connected():
            broadcast_room(socketio, room)


def start_sweeper(socketio) -> None:
    def _sweep_loop():
        while True:
            socketio.sleep(Config.SWEEP_INTERVAL)
            changes = room_manager.sweep()
            for code in changes["roster"]:
                room = room_manager.get_room(code)
                if room and room.has_connected():
                    broadcast_room(socketio, room)
            for code in changes["deleted"]:
                log.info("sweeper deleted empty room: %s", code)

    socketio.start_background_task(_sweep_loop)
