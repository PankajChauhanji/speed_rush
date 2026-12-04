"""
Connection lifecycle handlers (reused from draw_hunt).

disconnect does NOT immediately remove the player or reassign the host so a
quick browser refresh reconnects cleanly within Config.DISCONNECT_GRACE.
"""
import logging

from flask import request

from game.manager import room_manager
from .common import broadcast_room

log = logging.getLogger("speed_rush.connection")


def register(socketio) -> None:
    @socketio.on("connect")
    def handle_connect():
        log.info("socket connected: sid=%s", request.sid)

    @socketio.on("disconnect")
    def handle_disconnect():
        log.info("socket disconnected: sid=%s", request.sid)
        lookup = room_manager.unbind_sid(request.sid)
        if not lookup:
            return
        code, user_id = lookup
        room = room_manager.get_room(code)
        if room is None:
            return
        room.mark_disconnected(user_id)
        if room.has_connected():
            broadcast_room(socketio, room)
