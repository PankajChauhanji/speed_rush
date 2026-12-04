"""
Background race clock & countdown director for Speed Rush.

Uses non-blocking socketio.start_background_task + socketio.sleep (eventlet
greenlets) guarded by `room.race_gen` so stale timers from an ended or reset
race never interfere with a new race.
"""
import logging

from config import Config
from game.manager import room_manager
from .common import broadcast_room

log = logging.getLogger("speed_rush.director")


def start_countdown(socketio, code: str, race_gen: int, payload: dict) -> None:
    """Emit race_countdown, wait COUNTDOWN_SEC, then fire race_go."""
    socketio.emit("race_countdown", payload, to=code)

    def _countdown_task():
        socketio.sleep(Config.COUNTDOWN_SEC)
        room = room_manager.get_room(code)
        if not room or room.race_gen != race_gen or room.state != "COUNTDOWN":
            return
        server_ts = room.begin_racing()
        log.info("room %s: GO! (gen=%d)", code, race_gen)
        socketio.emit("race_go", {"server_ts": server_ts, "race_gen": race_gen}, to=code)
        broadcast_room(socketio, room)

    socketio.start_background_task(_countdown_task)


def start_finish_grace(socketio, code: str, race_gen: int) -> None:
    """Give remaining racers FINISH_GRACE_SEC after 1st place crosses."""
    def _grace_task():
        socketio.sleep(Config.FINISH_GRACE_SEC)
        room = room_manager.get_room(code)
        if not room or room.race_gen != race_gen or room.state != "RACING":
            return
        results = room.finish_race()
        log.info("room %s: finish grace expired, ending race", code)
        socketio.emit("race_ended", {"results": results}, to=code)
        broadcast_room(socketio, room)

    socketio.start_background_task(_grace_task)
