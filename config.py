"""
Central configuration for Speed GT.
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

    # ---- Garage: vehicle types ----
    # Every type drives the same (fair racing); they differ in looks only.
    CAR_MODELS = [
        {"id": "gt", "label": "GT Coupé", "tag": "Balanced grand tourer"},
        {"id": "muscle", "label": "Muscle", "tag": "Long hood, big V8 attitude"},
        {"id": "hyper", "label": "Hypercar", "tag": "Low, wide, mid-engine"},
        {"id": "formula", "label": "Formula", "tag": "Open-wheel single seater"},
    ]
    CAR_MODEL_IDS = [m["id"] for m in CAR_MODELS]
    DEFAULT_CAR_MODEL = "gt"

    # ---- Modify: paint ----
    CAR_COLORS = [
        {"name": "Rosso Red", "hex": "#c8102e"},
        {"name": "Race Blue", "hex": "#1d4ed8"},
        {"name": "Midnight", "hex": "#0f172a"},
        {"name": "Arctic White", "hex": "#f1f5f9"},
        {"name": "Graphite", "hex": "#475569"},
        {"name": "Silver", "hex": "#a8b3c1"},
        {"name": "Giallo", "hex": "#facc15"},
        {"name": "Lime", "hex": "#65a30d"},
        {"name": "British Green", "hex": "#14532d"},
        {"name": "Papaya", "hex": "#f97316"},
        {"name": "Ultra Violet", "hex": "#6d28d9"},
        {"name": "Teal", "hex": "#0e7490"},
    ]
    CAR_COLOR_HEXES = [c["hex"] for c in CAR_COLORS]
    CAR_FINISHES = [
        {"id": "gloss", "label": "Gloss"},
        {"id": "metallic", "label": "Metallic"},
        {"id": "matte", "label": "Matte"},
        {"id": "pearl", "label": "Pearl"},
    ]

    # ---- Modify: wheels ----
    CAR_RIMS = [
        {"id": "sport", "label": "Sport 5-Spoke"},
        {"id": "mesh", "label": "Mesh"},
        {"id": "turbine", "label": "Turbine"},
        {"id": "classic", "label": "Deep Dish"},
    ]
    RIM_COLORS = [
        {"id": "silver", "label": "Silver", "hex": "#cbd5e1"},
        {"id": "gunmetal", "label": "Gunmetal", "hex": "#3f4652"},
        {"id": "black", "label": "Black", "hex": "#111318"},
        {"id": "gold", "label": "Gold", "hex": "#c9a227"},
        {"id": "bronze", "label": "Bronze", "hex": "#8c5a2b"},
        {"id": "white", "label": "White", "hex": "#f8fafc"},
    ]

    # ---- Modify: body ----
    CAR_LIVERIES = [
        {"id": "none", "label": "Clean"},
        {"id": "stripes", "label": "Racing Stripes"},
        {"id": "side", "label": "Side Stripe"},
        {"id": "number", "label": "Race Number"},
        {"id": "carbon_hood", "label": "Carbon Hood"},
        {"id": "two_tone", "label": "Two-Tone"},
    ]
    CAR_SPOILERS = [
        {"id": "none", "label": "None"},
        {"id": "lip", "label": "Ducktail Lip"},
        {"id": "wing", "label": "GT Wing"},
    ]

    # Every customisable field: name -> (allowed ids, default).
    CAR_STYLE_FIELDS = {
        "finish": ([f["id"] for f in CAR_FINISHES], "metallic"),
        "rims": ([r["id"] for r in CAR_RIMS], "sport"),
        "rim_color": ([c["id"] for c in RIM_COLORS], "gunmetal"),
        "livery": ([l["id"] for l in CAR_LIVERIES], "none"),
        "spoiler": ([s["id"] for s in CAR_SPOILERS], "lip"),
    }

    @classmethod
    def default_car_style(cls) -> dict:
        return {k: default for k, (_, default) in cls.CAR_STYLE_FIELDS.items()}

    @classmethod
    def garage_catalog(cls) -> dict:
        """Everything the garage UI needs, sent once with the room page."""
        return {
            "models": cls.CAR_MODELS,
            "colors": cls.CAR_COLORS,
            "finishes": cls.CAR_FINISHES,
            "rims": cls.CAR_RIMS,
            "rim_colors": cls.RIM_COLORS,
            "liveries": cls.CAR_LIVERIES,
            "spoilers": cls.CAR_SPOILERS,
        }

    # ---- Allowed Quick Reactions ----
    ALLOWED_EMOJIS = ["🔥", "😂", "💨", "👋"]

    # ---- Track Presets (default 5 km targets ~2 min; max 10 km) ----
    TRACK_PRESETS = {
        "2km": {"label": "2.0 km — Quick Sprint (~1 min)", "length": 2000},
        "5km": {"label": "5.0 km — Grand Prix (~2 min)", "length": 5000},
        "7km": {"label": "7.0 km — Endurance (~3 min)", "length": 7000},
        "10km": {"label": "10 km — Marathon (~4 min)", "length": 10000},
    }
    DEFAULT_TRACK_PRESET = "5km"

    # ---- Race locations ----
    # Each location is a separate scenery module (static/js/locations/<id>.js)
    # that the browser downloads only when that location is chosen.
    LOCATIONS = {
        "usa": {"label": "USA", "flag": "🇺🇸", "title": "Metro City", "blurb": "Skyscrapers, yellow cabs, a red suspension bridge"},
        "india": {"label": "India", "flag": "🇮🇳", "title": "Hill Town", "blurb": "Colourful homes, palms, temples and green hills"},
        "africa": {"label": "Africa", "flag": "🌍", "title": "Savanna & Desert", "blurb": "Dunes, adobe villages, acacia and baobab trees"},
        "europe": {"label": "Europe", "flag": "🇪🇺", "title": "Alpine Winter", "blurb": "Snowfall, timber houses, pine forests and the Alps"},
        # A climb: the road really gains height ("climb_per_km" metres per km of
        # track, shaped by the "altitude" table of [track fraction, metres]).
        "uttarakhand": {
            "label": "Uttarakhand", "flag": "🏔️", "title": "Himalayan Climb",
            "blurb": "Climb from Rishikesh by the Ganga to Gangotri, Badrinath and Kedarnath under the snow peaks",
            "climb_per_km": 76,
            "altitude": [[0.0, 340], [0.17, 830], [0.35, 1150], [0.62, 2620], [0.80, 3100], [0.88, 3300], [0.97, 3583], [1.0, 3583]],
        },
    }
    DEFAULT_LOCATION = "usa"

    # ---- Road Geometry ----
    LANE_CENTERS = [-5.25, -1.75, 1.75, 5.25]
    ROAD_HALF_WIDTH = 7.0

    # ---- Arcade Physics ----
    # Displayed km/h = m/s x 5  ->  250 km/h top speed, 380 km/h boosted.
    BASE_MAX_SPEED = 50.0
    BOOST_MAX_SPEED = 76.0
    LIMP_MAX_SPEED = 12.0
    ACCEL_RATE = 10.0
    BOOST_ACCEL_MULT = 2.0
    BRAKE_RATE = 29.0
    COAST_DECEL = 3.6
    STEER_SPEED = 12.5
    DRAFT_BONUS_MULT = 1.12

    # ---- Fuel & Speed Boosters ----
    FUEL_MAX = 100.0
    FUEL_DRAIN_DRIVE = 2.4
    FUEL_DRAIN_BOOST = 4.2
    FUEL_CAN_REFILL = 32.0
    MAX_BOOST_CHARGES = 3
    BOOST_DURATION_SEC = 2.8

    # ---- Fair Relative Obstacles Collisions ----
    # Collisions with standing vehicles, by how square the hit is:
    OBSTACLE_REAR_CRASH_MULT = 0.08  # full hit, nose into it: near standstill
    OBSTACLE_SIDESWIPE_MULT = 0.90   # clipped a corner: small loss
    OBSTACLE_GRAZE_MULT = 0.98       # brushed past the side: almost nothing
    OBSTACLE_GRACE_SEC = 0.70
    # Hit box and tiers (|dx| = sideways offset between car and vehicle centres).
    # Shared by players (static/js/physics.js) and bots (game/bots.py).
    OBSTACLE_HIT_DX = 2.2            # closer than this sideways ...
    OBSTACLE_HIT_DZ = 3.9            # ... and this along the road = contact
    OBSTACLE_FULL_DX = 1.0           # below: full nose-on hit
    OBSTACLE_GRAZE_DX = 1.6          # at/above: graze; in between: side clip
    OBSTACLE_RECHIT_SEC = 1.0        # the same vehicle can't hit you again sooner
    PICKUP_DX = 2.0                  # fuel / boost can pickup box
    PICKUP_DZ = 2.6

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
            "obstacle_graze_mult": cls.OBSTACLE_GRAZE_MULT,
            "obstacle_grace_sec": cls.OBSTACLE_GRACE_SEC,
            "obstacle_hit_dx": cls.OBSTACLE_HIT_DX,
            "obstacle_hit_dz": cls.OBSTACLE_HIT_DZ,
            "obstacle_full_dx": cls.OBSTACLE_FULL_DX,
            "obstacle_graze_dx": cls.OBSTACLE_GRAZE_DX,
            "obstacle_rechit_sec": cls.OBSTACLE_RECHIT_SEC,
            "pickup_dx": cls.PICKUP_DX,
            "pickup_dz": cls.PICKUP_DZ,
            "state_send_hz": cls.STATE_SEND_HZ,
            "post_finish_wait_sec": cls.POST_FINISH_WAIT_SEC,
        }
