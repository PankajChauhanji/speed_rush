"""Small helpers shared across socket modules."""
import functools
import logging

from flask_socketio import emit

from game.manager import room_manager

log = logging.getLogger("speed_rush.sockets")

NS = "/"


def locked(handler):
    """Run a socket handler under the room manager lock (see game/manager.py)."""
    @functools.wraps(handler)
    def wrapper(*args, **kwargs):
        with room_manager.lock:
            return handler(*args, **kwargs)
    return wrapper


def room_error(message: str, reason: str = "") -> None:
    """Reply to the requesting socket only. ``reason`` is machine-readable."""
    emit("room_error", {"message": message, "reason": reason})


def broadcast_room(socketio, room) -> None:
    room.version += 1
    socketio.emit("room_update", room.public_state(), to=room.code)


def attach_socket(socketio, sid: str, code: str) -> None:
    socketio.server.enter_room(sid, code, namespace=NS)


def detach_socket(socketio, sid: str, code: str) -> None:
    try:
        socketio.server.leave_room(sid, code, namespace=NS)
    except Exception:  # socket already gone
        pass


def end_race(socketio, room, outcome: str) -> None:
    """Apply a race_outcome() verdict and tell the room. Caller holds the lock."""
    if outcome == "finish":
        results = room.finish_race()
        log.info("room %s: race ended (%d results)", room.code, len(results))
        socketio.emit("race_ended", {"results": results, "race_gen": room.race_gen}, to=room.code)
    elif outcome == "lobby":
        room.reset_to_lobby()
        log.info("room %s: race cancelled, back to lobby", room.code)
        socketio.emit("race_cancelled", {"message": "Race cancelled — no racers left."}, to=room.code)
    else:
        return
    broadcast_room(socketio, room)


def after_roster_change(socketio, room) -> None:
    """Broadcast a roster change and end/cancel the race if it no longer makes sense."""
    outcome = room.race_outcome()
    if outcome:
        end_race(socketio, room, outcome)
    elif room.has_connected():
        broadcast_room(socketio, room)
