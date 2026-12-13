"""
Deterministic track item generator for Speed Rush.

Generates road items for a race from a numeric seed:
- Fuel cans: evenly spaced so every player can always stay fueled.
  Shared across all players (never despawns for others).
- Speed boosters: staggered away from fuel cans; capped per player client-side.
- Standing vehicles: sparse parked cars/vans, never blocking more than 2 of
  the 4 lanes at any Z band, and never placed in the start/finish safety zones.
"""
import random

from config import Config

# Everyday traffic colours (muted, so they never look like a player's car).
OBSTACLE_COLORS = ["#e5e7eb", "#9ca3af", "#4b5563", "#1f2937", "#7f1d1d", "#1e3a5f", "#d6d3d1", "#365314"]

# Traffic drives forward in its lane at 40-80 km/h (displayed km/h = m/s x 5).
TRAFFIC_MIN_SPEED = 8.0
TRAFFIC_MAX_SPEED = 16.0
TRAFFIC_GAP = 10.0  # metres kept behind a slower vehicle in the same lane


def traffic_positions(obstacles: list[dict], t: float) -> dict[int, tuple[float, float]]:
    """Where every traffic vehicle is at race time t: {id: (z, speed)}.

    Pure function of the race's items and time, mirrored exactly in
    static/js/traffic.js, so the server (bots) and every player agree on
    where each vehicle is. A vehicle that catches a slower one in its lane
    queues TRAFFIC_GAP behind it and takes its speed.
    """
    t = max(0.0, t)
    lanes: dict[float, list[dict]] = {}
    for o in obstacles:
        lanes.setdefault(o["x"], []).append(o)
    out: dict[int, tuple[float, float]] = {}
    for lane in lanes.values():
        lane.sort(key=lambda o: o["z"], reverse=True)  # front first
        prev_z = None
        prev_v = None
        for o in lane:
            v = o.get("v", 0.0)
            z = o["z"] + v * t
            if prev_z is not None and z > prev_z - TRAFFIC_GAP:
                z = prev_z - TRAFFIC_GAP
                v = min(v, prev_v)
            out[o["id"]] = (z, v)
            prev_z, prev_v = z, v
    return out


def generate_track_items(track_length: int, seed: int) -> list[dict]:
    """Return a deterministic list of road items sorted by Z distance."""
    rng = random.Random(seed)
    lanes = list(Config.LANE_CENTERS)
    items: list[dict] = []
    next_id = 1

    start_safe_z = 110.0
    finish_safe_z = max(start_safe_z + 100.0, float(track_length) - 90.0)

    # 1. Fuel cans every ~220-270m (guaranteed reachability)
    z = 190.0
    fuel_zones: list[tuple[float, float]] = []
    while z < finish_safe_z:
        lane_x = rng.choice(lanes)
        items.append({
            "id": next_id,
            "type": "fuel",
            "x": lane_x,
            "z": round(z, 1),
        })
        fuel_zones.append((z, lane_x))
        next_id += 1
        z += rng.uniform(220.0, 270.0)

    # 2. Speed boosters every ~300-370m, offset from fuel cans
    z = 145.0
    boost_zones: list[tuple[float, float]] = []
    while z < finish_safe_z:
        # Pick a lane not overlapping a nearby fuel can
        blocked_lanes = {
            fx for (fz, fx) in fuel_zones if abs(fz - z) < 35.0
        }
        candidate_lanes = [lx for lx in lanes if lx not in blocked_lanes] or lanes
        lane_x = rng.choice(candidate_lanes)
        items.append({
            "id": next_id,
            "type": "boost",
            "x": lane_x,
            "z": round(z, 1),
        })
        boost_zones.append((z, lane_x))
        next_id += 1
        z += rng.uniform(300.0, 370.0)

    # 3. Sparse standing vehicles every ~185-245m, max 1-2 per Z band (never >2 of 4 lanes)
    z = 150.0
    while z < finish_safe_z:
        # Avoid placing a standing car directly on top of a fuel can or booster
        pickup_lanes = {
            px for (pz, px) in (fuel_zones + boost_zones) if abs(pz - z) < 28.0
        }
        available_lanes = [lx for lx in lanes if lx not in pickup_lanes]
        if available_lanes:
            # Mostly 1 standing vehicle, occasionally 2 (never more than 2 of 4 lanes)
            count = 2 if (len(available_lanes) >= 3 and rng.random() < 0.25) else 1
            chosen_lanes = rng.sample(available_lanes, k=min(count, 2, len(available_lanes)))
            for lane_x in chosen_lanes:
                items.append({
                    "id": next_id,
                    "type": "obstacle",
                    "x": lane_x,
                    "z": round(z + rng.uniform(-6.0, 6.0), 1),
                    "color": rng.choice(OBSTACLE_COLORS),
                    "kind": rng.choice(["sedan", "sedan", "sedan", "van", "truck"]),
                    "v": round(rng.uniform(TRAFFIC_MIN_SPEED, TRAFFIC_MAX_SPEED), 2),
                })
                next_id += 1
        z += rng.uniform(185.0, 245.0)

    items.sort(key=lambda item: item["z"])
    return items
