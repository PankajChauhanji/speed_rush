"""Small helpers shared across socket modules."""


def broadcast_room(socketio, room) -> None:
    socketio.emit("room_update", room.public_state(), to=room.code)
