"""
Central configuration for Speed Rush.
"""
import os


class Config:
    # ---- Flask ----
    SECRET_KEY = os.environ.get("SECRET_KEY", "dev-secret-change-me-in-prod")

    # ---- Socket.IO ----
    CORS_ORIGINS = os.environ.get("CORS_ORIGINS", "*")

    # ---- Rooms ----
    MAX_PLAYERS = 8
    MIN_PLAYERS = 1
    CODE_LENGTH = 4
    CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ"
    NAME_MAX_LEN = 20

    # ---- Lifecycle / cleanup (seconds) ----
    # A dropped player keeps their seat this long so a refresh / network blip
    # reattaches them to the same car instead of creating a duplicate.
    DISCONNECT_GRACE = 20
    # A disconnected host hands the crown to a connected player after this long.
    HOST_GRACE = 6
    # A room with nobody connected is deleted after this long.
    ROOM_EMPTY_GRACE = 60
    # A room created over HTTP that nobody ever entered is deleted after this long.
    UNJOINED_ROOM_TTL = 120
    # A deleted room's code is not handed out again for this long, so an old
    # shared link can never drop someone into a stranger's new room.
    CODE_COOLDOWN = 15 * 60
    # Hard cap on live rooms (512 MB Render instance; one room is a few KB).
    MAX_ROOMS = 400
    SWEEP_INTERVAL = 3

    # ---- Socket.IO transport ----
    PING_INTERVAL = 10
    PING_TIMEOUT = 15
    MAX_HTTP_BUFFER = 64 * 1024
    # Ignore car_state packets that arrive faster than this (anti-flood).
    CAR_STATE_MIN_GAP = 0.025
    EMOTE_MIN_GAP = 0.5

    # ---- Vibrant Glossy Car Paint Palette ----
    CAR_COLORS = [
        {"name": "Ferrari Crimson", "hex": "#ff2a3c"},
        {"name": "Electric Sapphire", "hex": "#2563eb"},
        {"name": "Solar Gold", "hex": "#facc15"},
        {"name": "Emerald Neon", "hex": "#10b981"},
        {"name": "Sunset Orange", "hex": "#ff6b1a"},
        {"name": "Hyper Violet", "hex": "#9333ea"},
        {"name": "Aqua Turbo", "hex": "#06b6d4"},
        {"name": "Magenta Pop", "hex": "#f43f5e"},
    ]
    CAR_COLOR_HEXES = [c["hex"] for c in CAR_COLORS]

    # ---- Car Models (open-top designs) & Decals ----
    CAR_MODELS = [
        {"id": "roadster", "label": "🏎️ Apex Roadster"},
        {"id": "f1", "label": "🏁 Formula Racer"},
    ]
    CAR_MODEL_IDS = [m["id"] for m in CAR_MODELS]
    DEFAULT_CAR_MODEL = "roadster"

    CAR_DECALS = [
        {"id": "stripes", "label": "Twin Stripes"},
        {"id": "bolt", "label": "Turbo Bolt"},
        {"id": "clean", "label": "Pure Gloss"},
    ]
    CAR_DECAL_IDS = [d["id"] for d in CAR_DECALS]
    DEFAULT_CAR_DECAL = "stripes"

    # ---- Allowed Quick Reactions ----
    ALLOWED_EMOJIS = ["🔥", "😂", "💨", "👋"]

    # ---- Track Presets (KM; default 5 km targets ~2.5 min) ----
    TRACK_PRESETS = {
        "1km": {"label": "1.0 km — Quick Sprint (~35s)", "length": 1000},
        "3km": {"label": "3.0 km — City Run (~1.5 min)", "length": 3000},
        "5km": {"label": "5.0 km — Grand Prix (~2.5 min)", "length": 5000},
        "7km": {"label": "7.0 km — Endurance (~3.5 min)", "length": 7000},
    }
    DEFAULT_TRACK_PRESET = "5km"

    # ---- Time of Day Themes (including Dynamic Morning -> Day -> Sunset -> Night!) ----
    TIME_THEMES = {
        "cycle": {"label": "🌅→🌙 Full Day Cycle"},
        "day": {"label": "☀️ Sunny Day"},
        "sunset": {"label": "🌅 Golden Sunset"},
        "night": {"label": "🌙 Neon Night"},
    }
    DEFAULT_TIME_THEME = "cycle"

    # ---- Road Geometry ----
    LANE_CENTERS = [-5.25, -1.75, 1.75, 5.25]
    ROAD_HALF_WIDTH = 7.0

    # ---- Arcade Physics ----
    BASE_MAX_SPEED = 36.0
    BOOST_MAX_SPEED = 56.0
    LIMP_MAX_SPEED = 12.0
    ACCEL_RATE = 7.5
    BOOST_ACCEL_MULT = 2.0
    BRAKE_RATE = 24.0
    COAST_DECEL = 3.2
    STEER_SPEED = 11.5
    DRAFT_BONUS_MULT = 1.12

    # ---- Fuel & Speed Boosters ----
    FUEL_MAX = 100.0
    FUEL_DRAIN_DRIVE = 2.4
    FUEL_DRAIN_BOOST = 4.2
    FUEL_CAN_REFILL = 32.0
    MAX_BOOST_CHARGES = 3
    BOOST_DURATION_SEC = 2.8

    # ---- Fair Relative Obstacles Collisions ----
    OBSTACLE_SIDESWIPE_MULT = 0.65   # Grazing side touch keeps momentum fair
    OBSTACLE_REAR_CRASH_MULT = 0.08  # Full rear-end crash drops speed near zero
    OBSTACLE_GRACE_SEC = 0.70

    # ---- Race Flow & Netcode ----
    COUNTDOWN_SEC = 3
    FINISH_GRACE_SEC = 20
    # Safety net: a race nobody finishes (everyone idle / AFK) still ends.
    RACE_MAX_BASE_SEC = 120
    RACE_MAX_SEC_PER_KM = 75
    POST_FINISH_WAIT_SEC = 10
    STATE_SEND_HZ = 20      # client -> server car_state rate
    STATE_FLUSH_HZ = 30     # server -> clients batched ``cars`` rate (less queueing delay)

    @classmethod
    def physics_payload(cls) -> dict:
        return {
            "road_half_width": cls.ROAD_HALF_WIDTH,
            "lane_centers": cls.LANE_CENTERS,
            "base_max_speed": cls.BASE_MAX_SPEED,
            "boost_max_speed": cls.BOOST_MAX_SPEED,
            "limp_max_speed": cls.LIMP_MAX_SPEED,
            "accel_rate": cls.ACCEL_RATE,
            "boost_accel_mult": cls.BOOST_ACCEL_MULT,
            "brake_rate": cls.BRAKE_RATE,
            "coast_decel": cls.COAST_DECEL,
            "steer_speed": cls.STEER_SPEED,
            "draft_bonus_mult": cls.DRAFT_BONUS_MULT,
            "fuel_max": cls.FUEL_MAX,
            "fuel_drain_drive": cls.FUEL_DRAIN_DRIVE,
            "fuel_drain_boost": cls.FUEL_DRAIN_BOOST,
            "fuel_can_refill": cls.FUEL_CAN_REFILL,
            "max_boost_charges": cls.MAX_BOOST_CHARGES,
            "boost_duration_sec": cls.BOOST_DURATION_SEC,
            "obstacle_sideswipe_mult": cls.OBSTACLE_SIDESWIPE_MULT,
            "obstacle_rear_crash_mult": cls.OBSTACLE_REAR_CRASH_MULT,
            "obstacle_grace_sec": cls.OBSTACLE_GRACE_SEC,
            "state_send_hz": cls.STATE_SEND_HZ,
            "post_finish_wait_sec": cls.POST_FINISH_WAIT_SEC,
        }
