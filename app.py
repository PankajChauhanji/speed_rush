"""
Speed GT — Application Entrypoint.
"""
import os
import sys

# Under gunicorn the eventlet worker patches itself after it forks. Patching
# here would also patch the gunicorn MASTER when Render preloads the app
# (GUNICORN_CMD_ARGS=--preload), which crashes its signal loop with
# "do not call blocking functions from the mainloop".
if "gunicorn" not in os.path.basename(sys.argv[0] if sys.argv else ""):
    import eventlet
    eventlet.monkey_patch()

import gzip
import hashlib
import logging
import re

from flask import Flask, redirect, render_template, request, send_from_directory, url_for
from flask_socketio import SocketIO
from werkzeug.middleware.proxy_fix import ProxyFix

from config import Config
from game.manager import RoomFullError, room_manager
from sockets import connection, director, lobby, race

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-7s %(name)s  %(message)s",
)
log = logging.getLogger("speed_rush")

CODE_RE = re.compile(r"^[%s]{%d}$" % (Config.CODE_ALPHABET, Config.CODE_LENGTH))


def create_app() -> Flask:
    app = Flask(__name__)
    app.config.from_object(Config)
    # Versioned static URLs (?v=<content hash>) can be cached "forever":
    # a deploy that changes a file changes its URL, so nobody runs old JS/CSS.
    app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 60 * 60 * 24 * 365
    # Behind Render's proxy the request arrives as plain http; trust its
    # X-Forwarded-Proto so absolute URLs (share image) are https.
    app.wsgi_app = ProxyFix(app.wsgi_app, x_proto=1)
    return app


app = create_app()

_static_hashes: dict[tuple[str, float], str] = {}


def _static_version(filename: str) -> str:
    """Short content hash, recomputed only when the file's mtime changes."""
    path = os.path.join(app.static_folder, filename)
    try:
        mtime = os.stat(path).st_mtime
    except OSError:
        return "0"
    key = (filename, mtime)
    ver = _static_hashes.get(key)
    if ver is None:
        with open(path, "rb") as fh:
            ver = hashlib.md5(fh.read()).hexdigest()[:10]
        for old_key in [k for k in _static_hashes if k[0] == filename]:
            del _static_hashes[old_key]
        _static_hashes[key] = ver
    return ver


SHARE_IMAGE = "img/og-speedgt.jpg"  # 1200x630 link-preview card


@app.context_processor
def _share_meta():
    """Absolute URLs for the Open Graph / Twitter link-preview tags.

    Chat apps and social sites fetch these without running any JavaScript, so
    they must be real, absolute URLs. PUBLIC_URL (e.g. https://speedgt.onrender.com)
    overrides auto-detection.
    """
    base = (os.environ.get("PUBLIC_URL") or request.url_root).rstrip("/")
    return {
        "share_image": base + url_for("static", filename=SHARE_IMAGE),
        "share_url": base + request.path,
        "share_site": base + "/",
    }


@app.url_defaults
def _version_static_urls(endpoint, values):
    if endpoint == "static" and "filename" in values and "v" not in values:
        values["v"] = _static_version(values["filename"])


# Compressed copies of versioned static files, built once per file version
# (~60 KB total for this app). Cuts first-load JS/CSS transfer by ~75%.
_gzip_cache: dict[tuple[str, str], bytes] = {}
_GZIP_TYPES = ("application/javascript", "text/javascript", "text/css", "text/html")


def _maybe_gzip(response):
    if (
        response.status_code != 200
        or "gzip" not in request.headers.get("Accept-Encoding", "")
        or response.headers.get("Content-Encoding")
        or response.mimetype not in _GZIP_TYPES
    ):
        return response
    response.direct_passthrough = False
    version = request.args.get("v")
    key = (request.path, version) if (request.endpoint == "static" and version) else None
    body = _gzip_cache.get(key) if key else None
    if body is None:
        raw = response.get_data()
        if len(raw) < 1024:
            return response
        body = gzip.compress(raw, compresslevel=6)
        if key:
            _gzip_cache[key] = body
    response.set_data(body)
    response.headers["Content-Encoding"] = "gzip"
    response.headers["Content-Length"] = str(len(body))
    response.headers.add("Vary", "Accept-Encoding")
    return response


@app.after_request
def _cache_headers(response):
    if request.endpoint == "static" and request.args.get("v"):
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    elif request.endpoint not in ("static", "favicon", "manifest"):
        # Pages and API answers always come fresh: no stale room page / state.
        response.headers["Cache-Control"] = "no-store, max-age=0"
    return _maybe_gzip(response)


socketio = SocketIO(
    app,
    async_mode="eventlet",
    cors_allowed_origins=app.config["CORS_ORIGINS"],
    ping_interval=Config.PING_INTERVAL,
    ping_timeout=Config.PING_TIMEOUT,
    max_http_buffer_size=Config.MAX_HTTP_BUFFER,
    # No per-socket copy of the Flask session: saves memory, nothing uses it.
    manage_session=False,
    logger=False,
    engineio_logger=False,
)

connection.register(socketio)
lobby.register(socketio)
race.register(socketio)
# Race ticker + sweeper start in the process that serves players (first
# request / socket connect), never at import - see director.ensure_background_tasks.


@app.before_request
def _ensure_loops():
    director.ensure_background_tasks(socketio)


def missing_static_files() -> list[str]:
    """Static files the pages reference that are not on disk.

    Files are copied to the server by hand, so a forgotten new file is the most
    likely deploy problem; it is logged loudly at startup instead of turning
    into a race where nothing moves.
    """
    wanted = set()
    tpl_dir = os.path.join(app.root_path, "templates")
    for name in os.listdir(tpl_dir):
        if name.endswith(".html"):
            with open(os.path.join(tpl_dir, name), encoding="utf-8") as fh:
                wanted.update(re.findall(r"filename=['\"]([^'\"]+)['\"]", fh.read()))
    wanted.update(f"js/locations/{loc}.js" for loc in Config.LOCATIONS)
    return sorted(f for f in wanted if not os.path.isfile(os.path.join(app.static_folder, f)))


for _missing in missing_static_files():
    log.error("MISSING static file static/%s - upload it, the game needs it", _missing)


@app.route("/")
def index():
    return render_template("index.html", max_players=Config.MAX_PLAYERS)


@app.route("/api/create-room", methods=["POST"])
def create_room():
    data = request.get_json(silent=True) or {}
    user_id = str(data.get("user_id") or "").strip()[:64]
    if not user_id:
        return {"error": "missing user_id"}, 400
    try:
        bots = max(0, min(5, int(data.get("bots") or 0)))  # Quick Race: room comes with AI racers
    except (TypeError, ValueError):
        bots = 0
    with room_manager.lock:
        try:
            room = room_manager.create_room(host_id=user_id)
            for level in ["easy", "medium", "hard", "medium", "hard"][:bots]:
                room.add_bot(level)
        except RoomFullError:
            log.warning("create-room refused: server at room cap")
            return {"error": "Server is busy right now. Try again in a minute."}, 503
    log.info("room created: %s (host %s) [%d rooms]", room.code, user_id, len(room_manager.rooms))
    return {"code": room.code}, 201


@app.route("/api/room/<code>")
def room_status(code: str):
    """Lets the landing page check a code before navigating to it."""
    code = (code or "").strip().upper()
    with room_manager.lock:
        room = room_manager.get_room(code) if CODE_RE.match(code) else None
        if room is None:
            return {"exists": False}, 200
        return {
            "exists": True,
            "state": room.state,
            "players": len(room.players),
            "full": len(room.players) >= Config.MAX_PLAYERS,
            "host_name": host.name if (host := room.players.get(room.host_id)) else None,
        }, 200


@app.route("/room/<code>")
def room_page(code: str):
    code = (code or "").strip().upper()
    with room_manager.lock:
        exists = CODE_RE.match(code) and room_manager.get_room(code) is not None
    if not exists:
        return redirect(url_for("index", missing=code[:8]))
    return render_template(
        "room.html",
        room_code=code,
        max_players=Config.MAX_PLAYERS,
        car_colors=Config.CAR_COLORS,
        car_models=Config.CAR_MODELS,
        garage=Config.garage_catalog(),
        track_presets=Config.TRACK_PRESETS,
        default_track_preset=Config.DEFAULT_TRACK_PRESET,
        locations=Config.LOCATIONS,
        default_location=Config.DEFAULT_LOCATION,
        location_scripts={
            loc: url_for("static", filename=f"js/locations/{loc}.js") for loc in Config.LOCATIONS
        },
        max_boost_charges=Config.MAX_BOOST_CHARGES,
        allowed_emojis=Config.ALLOWED_EMOJIS,
    )


# ---- Install-to-home-screen (PWA) ----
# The service worker must be served from "/" so its scope covers the whole site.
@app.route("/sw.js")
def service_worker():
    resp = send_from_directory(app.static_folder, "sw.js", mimetype="application/javascript", max_age=0)
    resp.headers["Service-Worker-Allowed"] = "/"
    return resp


@app.route("/manifest.json")
def manifest():
    return send_from_directory(app.static_folder, "manifest.json", mimetype="application/manifest+json", max_age=3600)


@app.route("/favicon.ico")
def favicon():
    return send_from_directory(
        os.path.join(app.static_folder, "icons"), "icon-192.png", mimetype="image/png", max_age=86400
    )


@app.route("/healthz")
def healthz():
    with room_manager.lock:
        stats = room_manager.stats()
    # ticker_age_s should stay well under 1 s; a large value means car sync is down.
    return {"status": "ok", **stats, **director.loop_status()}, 200


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    log.info("starting Speed GT server on http://localhost:%d", port)
    socketio.run(app, host="0.0.0.0", port=port, debug=debug, use_reloader=False)
