"""
Background tasks for Speed Rush (eventlet greenlets via socketio.start_background_task).

Per race (guarded by ``room.race_gen`` so a stale timer from an ended / reset
race can never touch a newer one):
  * countdown  -> race_go
  * finish grace after the first finisher
  * a hard time cap so an abandoned race always ends

Process-wide (started once from app.py):
  * race ticker: one batched ``cars`` packet per racing room per tick
  * sweeper: expires offline players, migrates hosts, deletes dead rooms
"""
import logging
import os
import time
import traceback

from config import Config
from game.manager import room_manager
from .common import broadcast_room, end_race

log = logging.getLogger("speed_rush.director")


def _live(code: str, race_gen: int, state: str):
    room = room_manager.get_room(code)
    if not room or room.race_gen != race_gen or room.state != state:
        return None
    return room


def start_countdown(socketio, code: str, race_gen: int, payload: dict) -> None:
    """Emit race_countdown, wait COUNTDOWN_SEC, then fire race_go."""
    socketio.emit("race_countdown", payload, to=code)

    def _countdown_task():
        socketio.sleep(Config.COUNTDOWN_SEC)
        with room_manager.lock:
            room = _live(code, race_gen, "COUNTDOWN")
            if not room:
                return
            server_ts = room.begin_racing()
            log.info("room %s: GO! (gen=%d)", code, race_gen)
            socketio.emit("race_go", {"server_ts": server_ts, "race_gen": race_gen}, to=code)
            broadcast_room(socketio, room)
            cap = room.race_max_sec()
        _start_race_cap(socketio, code, race_gen, cap)

    socketio.start_background_task(_countdown_task)


def racer_finished(socketio, room, info: dict) -> None:
    """A racer (human or bot - same rules) crossed the line. Caller holds the lock.

    Tells the room, ends the race if everyone is done, otherwise starts the
    finish grace countdown on the first finisher.
    """
    socketio.emit("player_finished", info, to=room.code)
    outcome = room.race_outcome()
    if outcome:
        end_race(socketio, room, outcome)
        return
    broadcast_room(socketio, room)
    if not room.finish_grace_started:
        room.finish_grace_started = True
        socketio.emit("finish_grace_started", {"seconds": Config.FINISH_GRACE_SEC}, to=room.code)
        start_finish_grace(socketio, room.code, room.race_gen)


def start_finish_grace(socketio, code: str, race_gen: int) -> None:
    """Give remaining racers FINISH_GRACE_SEC after 1st place crosses."""
    def _grace_task():
        socketio.sleep(Config.FINISH_GRACE_SEC)
        with room_manager.lock:
            room = _live(code, race_gen, "RACING")
            if room:
                log.info("room %s: finish grace expired", code)
                end_race(socketio, room, "finish")

    socketio.start_background_task(_grace_task)


def _start_race_cap(socketio, code: str, race_gen: int, seconds: float) -> None:
    def _cap_task():
        socketio.sleep(seconds)
        with room_manager.lock:
            room = _live(code, race_gen, "RACING")
            if room:
                log.info("room %s: race hit the %ds cap", code, int(seconds))
                end_race(socketio, room, "finish")

    socketio.start_background_task(_cap_task)


# ---------------------------------------------------------------------------
# Process-wide loops: started lazily IN THE SERVING PROCESS, watched for life.
#
# They must not be started at import time: under ``gunicorn --preload`` (or
# any pre-fork server) the app is imported in the master, the greenlets live
# there, and the worker that actually serves players never runs them - races
# start but no car is ever moved. ``ensure_background_tasks`` is called on
# every request / socket connect; it is a cheap pid + heartbeat check that
# (re)starts the loops when this process has none or one has stopped.
# ---------------------------------------------------------------------------
_loops = {"pid": None, "ticker_beat": 0.0, "sweeper_beat": 0.0, "ticker_gen": 0, "sweeper_gen": 0}
_STALE_SEC = 10.0  # a loop that has not beaten for this long is dead


def ensure_background_tasks(socketio) -> None:
    pid = os.getpid()
    now = time.time()
    if _loops["pid"] != pid:
        _loops["pid"] = pid
        _loops["ticker_beat"] = _loops["sweeper_beat"] = now
        log.info("starting race ticker + sweeper in process %d", pid)
        start_race_ticker(socketio)
        start_sweeper(socketio)
        return
    if now - _loops["ticker_beat"] > _STALE_SEC:
        log.error("race ticker stopped (%.0fs silent) - restarting", now - _loops["ticker_beat"])
        _loops["ticker_beat"] = now
        start_race_ticker(socketio)
    if now - _loops["sweeper_beat"] > max(_STALE_SEC, Config.SWEEP_INTERVAL * 3):
        log.error("sweeper stopped - restarting")
        _loops["sweeper_beat"] = now
        start_sweeper(socketio)


def loop_status() -> dict:
    now = time.time()
    return {
        "pid": os.getpid(),
        "loops_pid": _loops["pid"],
        "ticker_age_s": round(now - _loops["ticker_beat"], 2) if _loops["ticker_beat"] else None,
        "sweeper_age_s": round(now - _loops["sweeper_beat"], 2) if _loops["sweeper_beat"] else None,
    }


def start_race_ticker(socketio) -> None:
    # A newer ticker (watchdog restart) retires this one: never two at once,
    # or bots would be driven twice per tick.
    _loops["ticker_gen"] += 1
    my_gen = _loops["ticker_gen"]
    interval = 1.0 / max(1, Config.STATE_FLUSH_HZ)
    idle_interval = 0.5

    def _tick_loop():
        racing = False
        last = time.time()
        next_at = last
        while True:
            # Steady cadence: sleep until the next tick's slot, not a fixed
            # interval after this tick's work (that drifts and arrives uneven).
            # Nobody racing anywhere: wake twice a second, not 30 times.
            next_at += interval if racing else idle_interval
            delay = next_at - time.time()
            if delay < -0.25:  # fell far behind (stall): resync instead of bursting
                next_at = time.time()
                delay = 0.0
            socketio.sleep(max(0.0, delay))
            if my_gen != _loops["ticker_gen"]:
                return
            now = time.time()
            _loops["ticker_beat"] = now
            dt = min(0.1, now - last)  # clamp: a stalled loop must not teleport bots
            last = now
            try:
                with room_manager.lock:
                    racing = False
                    outgoing = []
                    finishes = []
                    for code, room in room_manager.rooms.items():
                        if room.state != "RACING":
                            continue
                        racing = True
                        # Drive the computer opponents, then batch every car.
                        # One faulty room must never freeze the cars in every other room.
                        try:
                            for info in room.step_bots(dt):
                                finishes.append((code, info))
                        except Exception:
                            log.error("room %s: bots failed:\n%s", code, traceback.format_exc())
                        batch = room.take_net_batch(now)
                        if batch:
                            # t: race time (ms) these positions are for. Clients
                            # interpolate on it, not on arrival time, so network
                            # jitter never shows up as stop-and-go cars.
                            t_ms = int((now - room.race_start_ts) * 1000) if room.race_start_ts is not None else 0
                            outgoing.append((code, {"g": room.race_gen, "t": t_ms, "c": batch}))
                    for code, info in finishes:
                        room = room_manager.get_room(code)
                        if room and room.state == "RACING":
                            racer_finished(socketio, room, info)
                for code, packet in outgoing:
                    socketio.emit("cars", packet, to=code)
            except Exception:
                log.error("race ticker failed:\n%s", traceback.format_exc())

    socketio.start_background_task(_tick_loop)


def start_sweeper(socketio) -> None:
    _loops["sweeper_gen"] += 1
    my_gen = _loops["sweeper_gen"]

    def _sweep_loop():
        while True:
            socketio.sleep(Config.SWEEP_INTERVAL)
            if my_gen != _loops["sweeper_gen"]:
                return
            _loops["sweeper_beat"] = time.time()
            try:
                with room_manager.lock:
                    changes = room_manager.sweep(now=time.time())
                    for code in changes["deleted"]:
                        log.info("sweeper deleted room %s", code)
                    for code, outcome in changes["race"].items():
                        room = room_manager.get_room(code)
                        if room:
                            end_race(socketio, room, outcome)
                            changes["roster"].discard(code)
                    for code in changes["roster"]:
                        room = room_manager.get_room(code)
                        if room and room.has_connected():
                            broadcast_room(socketio, room)
            except Exception:
                log.error("sweeper failed:\n%s", traceback.format_exc())

    socketio.start_background_task(_sweep_loop)
