"""
RoomManager: in-memory registry of all active Speed Rush rooms.

Reused directly from draw_hunt. A single shared instance (`room_manager`) holds
every room for this process, which is why production must run a single worker
(`gunicorn --worker-class eventlet -w 1 app:app`).
"""
import random
import time

from config import Config
from .room import Room


class RoomManager:
    def __init__(self):
        self.rooms: dict[str, Room] = {}
        self._sid_index: dict[str, tuple[str, str]] = {}

    def _generate_code(self) -> str:
        while True:
            code = "".join(
                random.choice(Config.CODE_ALPHABET) for _ in range(Config.CODE_LENGTH)
            )
            if code not in self.rooms:
                return code

    def create_room(self, host_id: str) -> Room:
        code = self._generate_code()
        room = Room(code=code, host_id=host_id)
        self.rooms[code] = room
        return room

    def get_room(self, code: str) -> Room | None:
        return self.rooms.get((code or "").upper())

    def delete_room(self, code: str) -> None:
        self.rooms.pop(code, None)

    def bind_sid(self, sid: str, code: str, user_id: str) -> None:
        self._sid_index[sid] = (code, user_id)

    def unbind_sid(self, sid: str) -> tuple[str, str] | None:
        return self._sid_index.pop(sid, None)

    def lookup_sid(self, sid: str) -> tuple[str, str] | None:
        return self._sid_index.get(sid)

    def sweep(self, now: float | None = None) -> dict:
        """Remove expired disconnected players, migrate host, delete empty rooms."""
        now = now if now is not None else time.time()
        roster_changed: set[str] = set()
        host_changed: dict[str, str] = {}
        deleted: list[str] = []

        for code, room in list(self.rooms.items()):
            expired = [
                uid for uid, p in room.players.items()
                if not p.connected
                and p.disconnected_at is not None
                and now - p.disconnected_at > Config.DISCONNECT_GRACE
            ]
            for uid in expired:
                room.remove_player(uid)
                roster_changed.add(code)

            if room.get_player(room.host_id) is None:
                new_host = room.reassign_host()
                if new_host:
                    host_changed[code] = new_host
                    roster_changed.add(code)

            if (
                not room.has_connected()
                and room.empty_since is not None
                and now - room.empty_since > Config.ROOM_EMPTY_GRACE
            ):
                self.delete_room(code)
                deleted.append(code)
                roster_changed.discard(code)
                host_changed.pop(code, None)

        return {"roster": roster_changed, "host": host_changed, "deleted": deleted}


room_manager = RoomManager()
