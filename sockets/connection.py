"""
Connection lifecycle + heartbeat.

disconnect does NOT remove the player: a refresh or network blip reattaches to
the same seat within Config.DISCONNECT_GRACE. It is also ignored when the
disconnecting socket is no longer the player's live one (they already
reconnected on a new socket, or another tab took the seat over).
"""
import logging

from flask import request

from game.manager import room_manager
from .common import after_roster_change, locked
from . import director

log = logging.getLogger("speed_rush.connection")


def register(socketio) -> None:
    @socketio.on("connect")
    def handle_connect(*_args):
        director.ensure_background_tasks(socketio)
        log.debug("socket connected: sid=%s", request.sid)

    @socketio.on("disconnect")
    @locked
    def handle_disconnect(*_args):
        sid = request.sid
        lookup = room_manager.unbind_sid(sid)
        if not lookup:
            return
        code, user_id = lookup
        room = room_manager.get_room(code)
        if room is None:
            return
        if not room.mark_disconnected(user_id, sid=sid):
            return  # stale socket: the player is already on a newer one
        log.info("player %s dropped from room %s", user_id, code)
        after_roster_change(socketio, room)

    @socketio.on("sync")
    @locked
    def handle_sync(data=None):
        """Heartbeat. The ack itself proves the socket is alive end to end.

        ``stale`` tells the client the server does not have this socket on file
        for its seat (or its seat is gone); ``v`` lets it notice a missed
        room_update. Either way the client cures it by re-sending join_room.
        """
        data = data if isinstance(data, dict) else {}
        code = (data.get("code") or "").strip().upper()
        room = room_manager.get_room(code)
        if room is None:
            return {"ok": True, "room": False}
        room_of_sid, player = room_manager.resolve(request.sid)
        seated = player is not None and room_of_sid is room
        return {
            "ok": True,
            "room": True,
            "stale": not seated,
            "v": room.version,
            "state": room.state,
            "race_gen": room.race_gen,
        }
