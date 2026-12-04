"""
Speed Rush — Application Entrypoint.
"""
import eventlet
eventlet.monkey_patch()

import logging
import os

from flask import Flask, render_template, request
from flask_socketio import SocketIO

from config import Config
from game.manager import room_manager
from sockets import connection, lobby, race

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-7s %(name)s  %(message)s",
)
log = logging.getLogger("speed_rush")


def create_app() -> Flask:
    app = Flask(__name__)
    app.config.from_object(Config)
    return app


app = create_app()

socketio = SocketIO(
    app,
    async_mode="eventlet",
    cors_allowed_origins=app.config["CORS_ORIGINS"],
    logger=False,
    engineio_logger=False,
)

connection.register(socketio)
lobby.register(socketio)
race.register(socketio)
lobby.start_sweeper(socketio)


@app.route("/")
def index():
    return render_template("index.html", max_players=Config.MAX_PLAYERS)


@app.route("/api/create-room", methods=["POST"])
def create_room():
    data = request.get_json(silent=True) or {}
    user_id = (data.get("user_id") or "").strip()
    if not user_id:
        return {"error": "missing user_id"}, 400
    room = room_manager.create_room(host_id=user_id)
    log.info("room created: %s (host %s)", room.code, user_id)
    return {"code": room.code}, 201


@app.route("/room/<code>")
def room_page(code: str):
    return render_template(
        "room.html",
        room_code=code.upper(),
        max_players=Config.MAX_PLAYERS,
        car_colors=Config.CAR_COLORS,
        car_models=Config.CAR_MODELS,
        car_decals=Config.CAR_DECALS,
        track_presets=Config.TRACK_PRESETS,
        default_track_preset=Config.DEFAULT_TRACK_PRESET,
        time_themes=Config.TIME_THEMES,
        default_time_theme=Config.DEFAULT_TIME_THEME,
        max_boost_charges=Config.MAX_BOOST_CHARGES,
        allowed_emojis=Config.ALLOWED_EMOJIS,
    )


@app.route("/healthz")
def healthz():
    return {"status": "ok", "rooms": len(room_manager.rooms)}, 200


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    log.info("starting Speed Rush server on http://localhost:%d", port)
    socketio.run(app, host="0.0.0.0", port=port, debug=debug)
