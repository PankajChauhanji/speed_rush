"""
RoomManager: in-memory registry of every live Speed Rush room.

One shared instance (`room_manager`) holds every room for this process, which
is why production must run a single worker
(`gunicorn --worker-class eventlet -w 1 wsgi:app`).

Memory hygiene (512 MB instance):
  * rooms nobody ever entered are deleted after UNJOINED_ROOM_TTL;
  * rooms with nobody connected are deleted after ROOM_EMPTY_GRACE;
  * players offline longer than DISCONNECT_GRACE lose their seat;
  * deleting a room also drops every socket binding that pointed at it;
  * the number of rooms is capped at MAX_ROOMS.
Nothing is persisted: a restart starts from a clean slate.
"""
import os
import random
import threading
import time

from config import Config
from .room import Room


class RoomFullError(Exception):
    """Raised when the server is at MAX_ROOMS."""


class _ProcessLocalRLock:
    """An RLock created on first use in the process that uses it.

    Under ``gunicorn --preload`` this module is imported in the master before
    the worker forks and eventlet-patches itself. A lock made at import time
    would be an unpatched OS lock that every greenlet of the worker "owns"
    (no mutual exclusion at all). Creating it lazily - and again after a
    fork - always yields the right (green) lock for the serving process.
    """

    __slots__ = ("_lock", "_pid")

    def __init__(self):
        self._lock = None
        self._pid = None

    def _get(self):
        pid = os.getpid()
        if self._lock is None or self._pid != pid:
            self._lock = threading.RLock()  # looked up now: the patched one in a worker
            self._pid = pid
        return self._lock

    def acquire(self, *args, **kwargs):
        return self._get().acquire(*args, **kwargs)

    def release(self):
        return self._get().release()

    def __enter__(self):
        return self._get().__enter__()

    def __exit__(self, *exc):
        return self._get().__exit__(*exc)


class RoomManager:
    def __init__(self):
        self.rooms: dict[str, Room] = {}
        # sid -> (code, user_id): which room/seat a live socket is attached to.
        self._sid_index: dict[str, tuple[str, str]] = {}
        # code -> time it was retired; not reissued until CODE_COOLDOWN passes.
        self._retired_codes: dict[str, float] = {}
        # Eventlet greenlets are cooperative, but an emit can yield mid-handler.
        # Every handler and background task mutates state under this lock so a
        # join, leave and sweep can never interleave half-way.
        self.lock = _ProcessLocalRLock()

    # ---------- rooms ----------
    def _generate_code(self, now: float) -> str:
        for _ in range(1000):
            code = "".join(random.choice(Config.CODE_ALPHABET) for _ in range(Config.CODE_LENGTH))
            if code in self.rooms:
                continue
            retired = self._retired_codes.get(code)
            if retired is not None and now - retired < Config.CODE_COOLDOWN:
                continue
            return code
        raise RoomFullError("could not allocate a room code")

    def create_room(self, host_id: str, now: float | None = None) -> Room:
        now = now if now is not None else time.time()
        # One open, never-entered room per creator: double-clicks or repeated
        # "Create" presses must not pile up empty rooms.
        for code, room in list(self.rooms.items()):
            if room.host_id == host_id and not room.ever_joined:
                self.delete_room(code, now=now)
        if len(self.rooms) >= Config.MAX_ROOMS:
            self.sweep(now=now)
            if len(self.rooms) >= Config.MAX_ROOMS:
                raise RoomFullError("too many rooms")
        code = self._generate_code(now)
        room = Room(code=code, host_id=host_id, now=now)
        self.rooms[code] = room
        return room

    def get_room(self, code: str) -> Room | None:
        return self.rooms.get((code or "").strip().upper())

    def delete_room(self, code: str, now: float | None = None) -> None:
        room = self.rooms.pop(code, None)
        if room is None:
            return
        self._retired_codes[code] = now if now is not None else time.time()
        for sid, (c, _uid) in list(self._sid_index.items()):
            if c == code:
                self._sid_index.pop(sid, None)
        room.players.clear()
        room.track_items = []
        room.last_results = None

    # ---------- socket bindings ----------
    def bind_sid(self, sid: str, code: str, user_id: str) -> None:
        self._sid_index[sid] = (code, user_id)

    def unbind_sid(self, sid: str) -> tuple[str, str] | None:
        return self._sid_index.pop(sid, None)

    def lookup_sid(self, sid: str) -> tuple[str, str] | None:
        return self._sid_index.get(sid)

    def resolve(self, sid: str):
        """(room, player) for a socket, only if it is that player's live socket."""
        entry = self._sid_index.get(sid)
        if not entry:
            return None, None
        room = self.rooms.get(entry[0])
        if room is None:
            self._sid_index.pop(sid, None)
            return None, None
        player = room.players.get(entry[1])
        if player is None or player.sid != sid:
            return room, None
        return room, player

    # ---------- housekeeping ----------
    def sweep(self, now: float | None = None) -> dict:
        """Expire offline players, migrate hosts, delete dead rooms.

        Returns {"roster": set(codes whose roster changed),
                 "deleted": [codes], "race": {code: "lobby"|"finish"}}.
        """
        now = now if now is not None else time.time()
        roster_changed: set[str] = set()
        race_changes: dict[str, str] = {}
        deleted: list[str] = []

        for code, room in list(self.rooms.items()):
            # Abandoned / empty rooms first.
            if not room.has_connected():
                limit = Config.ROOM_EMPTY_GRACE if room.ever_joined else Config.UNJOINED_ROOM_TTL
                since = room.empty_since if room.empty_since is not None else room.created_at
                if now - since > limit:
                    self.delete_room(code, now=now)
                    deleted.append(code)
                    continue

            expired = [
                uid for uid, p in room.players.items()
                if not p.connected
                and p.disconnected_at is not None
                and now - p.disconnected_at > Config.DISCONNECT_GRACE
            ]
            for uid in expired:
                room.remove_player(uid, now=now)
                roster_changed.add(code)

            host = room.players.get(room.host_id)
            host_gone = host is None and room.players and room.host_arrived
            host_stale = (
                host is not None
                and not host.connected
                and host.disconnected_at is not None
                and now - host.disconnected_at > Config.HOST_GRACE
                and any(p.connected for p in room.players.values())
            )
            if host_gone or host_stale:
                if room.reassign_host() is not None:
                    roster_changed.add(code)

            outcome = room.race_outcome()
            if outcome:
                race_changes[code] = outcome

        for code, retired_at in list(self._retired_codes.items()):
            if now - retired_at > Config.CODE_COOLDOWN:
                del self._retired_codes[code]

        return {"roster": roster_changed, "deleted": deleted, "race": race_changes}

    def stats(self) -> dict:
        players = sum(len(r.players) for r in self.rooms.values())
        online = sum(1 for r in self.rooms.values() for p in r.players.values() if p.connected)
        racing = sum(1 for r in self.rooms.values() if r.state in ("COUNTDOWN", "RACING"))
        return {
            "rooms": len(self.rooms),
            "racing": racing,
            "players": players,
            "online": online,
            "sockets": len(self._sid_index),
        }


room_manager = RoomManager()
