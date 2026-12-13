"""
Lobby & room lifecycle socket handlers for Speed Rush.

Flow:
  landing page  --POST /api/create-room-->  reserve a unique code (host reserved)
  room page     --join_room-->              seat / reattach this socket, broadcast roster
  room page     --sync (every few s)-->     heartbeat; client re-joins if stale
  room page     --leave_room (ack)-->       seat removed immediately, client goes home

Every handler resolves the caller from its *socket* (never from a user_id in
the payload), so nobody can act as another player or in another room.
"""
import logging

from flask import request

from config import Config
from game.manager import room_manager
from .common import (
    after_roster_change, attach_socket, broadcast_room, detach_socket,
    locked, room_error,
)
from . import director

log = logging.getLogger("speed_rush.lobby")

USER_ID_MAX = 64


def _seated():
    """(room, player) for the calling socket, or (None, None)."""
    return room_manager.resolve(request.sid)


def _drop_binding(socketio, sid: str, keep_code: str | None = None, keep_uid: str | None = None):
    """Detach ``sid`` from whatever seat it held before (if it is a different one)."""
    lookup = room_manager.lookup_sid(sid)
    if not lookup or lookup == (keep_code, keep_uid):
        return
    old_code, old_uid = lookup
    room_manager.unbind_sid(sid)
    detach_socket(socketio, sid, old_code)
    old_room = room_manager.get_room(old_code)
    if old_room and old_room.mark_disconnected(old_uid, sid=sid):
        after_roster_change(socketio, old_room)


def register(socketio) -> None:
    @socketio.on("join_room")
    @locked
    def handle_join_room(data=None):
        data = data if isinstance(data, dict) else {}
        code = (data.get("code") or "").strip().upper()
        name = data.get("name") or ""
        user_id = (data.get("user_id") or "").strip()[:USER_ID_MAX]
        sid = request.sid

        if not user_id:
            return room_error("Missing player identity. Reload the page.", "no_identity")

        room = room_manager.get_room(code)
        if room is None:
            return room_error(
                f"Room {code or '????'} doesn't exist anymore. Create a new room or check the code.",
                "room_not_found",
            )

        # This socket might still be bound to another seat (e.g. a reused tab).
        _drop_binding(socketio, sid, keep_code=room.code, keep_uid=user_id)

        player, err, replaced_sid = room.add_or_reattach_player(user_id=user_id, name=name, sid=sid)
        if err:
            reason = "room_full" if "full" in err.lower() else "bad_name"
            return room_error(err, reason)

        if replaced_sid:
            # Same identity opened elsewhere (duplicated tab) or an old socket
            # that never disconnected cleanly: the newest socket wins.
            room_manager.unbind_sid(replaced_sid)
            detach_socket(socketio, replaced_sid, room.code)
            socketio.emit(
                "session_replaced",
                {"message": "This racer was opened in another tab or window."},
                to=replaced_sid,
            )

        room_manager.bind_sid(sid, room.code, user_id)
        attach_socket(socketio, sid, room.code)
        log.info("player %s (%s) joined room %s [%d players]",
                 player.name, user_id, room.code, len(room.players))

        room.version += 1
        payload = {"room": room.public_state(), "you": player.public()}
        race = room.active_race_payload()
        if race:
            payload["active_race"] = race
        if room.state == "FINISHED" and room.last_results:
            payload["last_results"] = room.last_results
        socketio.emit("room_joined", payload, to=sid)
        socketio.emit("room_update", payload["room"], to=room.code, skip_sid=sid)

    @socketio.on("select_color")
    @locked
    def handle_select_color(data=None):
        data = data if isinstance(data, dict) else {}
        room, player = _seated()
        if not player or room.state not in ("LOBBY", "FINISHED"):
            return
        color = (data.get("color") or "").strip().lower()
        if room.set_car_color(player.user_id, color):
            broadcast_room(socketio, room)

    @socketio.on("select_car_style")
    @locked
    def handle_select_car_style(data=None):
        data = data if isinstance(data, dict) else {}
        room, player = _seated()
        if not player or room.state not in ("LOBBY", "FINISHED"):
            return
        model = str(data.get("model") or "").strip().lower() or None
        style = {
            key: str(data.get(key) or "").strip().lower()
            for key in Config.CAR_STYLE_FIELDS
            if key in data
        }
        if room.set_car_style(player.user_id, model=model, **style):
            broadcast_room(socketio, room)

    @socketio.on("add_bot")
    @locked
    def handle_add_bot(data=None):
        data = data if isinstance(data, dict) else {}
        room, player = _seated()
        if not player:
            return
        if room.host_id != player.user_id:
            return room_error("Only the host can add computer racers.", "not_host")
        bot, err = room.add_bot(str(data.get("level") or "").strip().lower())
        if err:
            return room_error(err, "bot_refused")
        log.info("room %s: bot %s (%s) added", room.code, bot.name, bot.bot_level)
        broadcast_room(socketio, room)

    @socketio.on("remove_bot")
    @locked
    def handle_remove_bot(data=None):
        data = data if isinstance(data, dict) else {}
        room, player = _seated()
        if not player or room.host_id != player.user_id:
            return
        if room.remove_bot(str(data.get("user_id") or "")):
            broadcast_room(socketio, room)

    @socketio.on("update_settings")
    @locked
    def handle_update_settings(data=None):
        data = data if isinstance(data, dict) else {}
        room, player = _seated()
        if not player or room.state != "LOBBY":
            return
        if room.host_id != player.user_id:
            return room_error("Only the host can change race settings.", "not_host")

        changed = False
        if "track_preset" in data:
            changed |= room.set_track_preset((data.get("track_preset") or "").strip().lower())
        if "location" in data:
            changed |= room.set_location(str(data.get("location") or "").strip().lower())
        if changed:
            broadcast_room(socketio, room)

    @socketio.on("start_race")
    @locked
    def handle_start_race(data=None):
        room, player = _seated()
        if not player:
            return room_error("You're not seated in this room — reconnecting…", "not_seated")
        if room.host_id != player.user_id:
            return room_error("Only the host can start the race.", "not_host")
        if room.state not in ("LOBBY", "FINISHED"):
            return

        connected = [p for p in room.players.values() if p.connected]
        if len(connected) < Config.MIN_PLAYERS:
            return room_error(f"Need at least {Config.MIN_PLAYERS} player to start.", "not_enough")

        payload = room.start_countdown()
        log.info("room %s: countdown (gen=%d, %d racers)", room.code, room.race_gen, len(payload["grid"]))
        # race_countdown first, so clients build the race before they see the
        # COUNTDOWN roster (otherwise they'd think they missed it and re-join).
        director.start_countdown(socketio, room.code, room.race_gen, payload)
        broadcast_room(socketio, room)

    @socketio.on("return_to_lobby")
    @locked
    def handle_return_to_lobby(data=None):
        room, player = _seated()
        if not player:
            return
        if room.host_id != player.user_id:
            return room_error("Only the host can return the room to lobby.", "not_host")
        if room.state == "LOBBY":
            return
        room.reset_to_lobby()
        broadcast_room(socketio, room)

    @socketio.on("forfeit_race")
    @locked
    def handle_forfeit(data=None):
        """Quit the current race but stay in the room as a spectator."""
        room, player = _seated()
        if not player or not room.forfeit(player.user_id):
            return {"ok": False}
        log.info("room %s: %s forfeited", room.code, player.user_id)
        socketio.emit("player_forfeited", {"user_id": player.user_id, "name": player.name}, to=room.code)
        after_roster_change(socketio, room)
        return {"ok": True}

    @socketio.on("leave_room")
    @locked
    def handle_leave_room(data=None):
        """Leave for good. Acked so the client can navigate only once it's done."""
        sid = request.sid
        lookup = room_manager.unbind_sid(sid)
        if not lookup:
            return {"ok": True}
        code, user_id = lookup
        detach_socket(socketio, sid, code)
        room = room_manager.get_room(code)
        if room is None:
            return {"ok": True}
        player = room.players.get(user_id)
        if player is None or player.sid != sid:
            return {"ok": True}  # a newer socket owns this seat; leave it alone
        room.remove_player(user_id)
        log.info("player %s left room %s [%d left]", user_id, code, len(room.players))
        if not room.humans():
            room_manager.delete_room(code)  # only bots left: close the room
            log.info("room %s closed (last player left)", code)
            return {"ok": True}
        after_roster_change(socketio, room)
        return {"ok": True}
