"""
Deterministic track item generator for ToyRush 3D.

Generates road items for a race from a numeric seed:
- Fuel cans: evenly spaced so every player can always stay fueled.
  Shared across all players (never despawns for others).
- Speed boosters: staggered away from fuel cans; capped per player client-side.
- Standing vehicles: sparse parked cars/vans, never blocking more than 2 of
  the 4 lanes at any Z band, and never placed in the start/finish safety zones.
"""
import random

from config import Config

# Neutral colors for parked obstacle vehicles so they never confuse with
# vibrant player toy cars.
OBSTACLE_COLORS = ["#94a3b8", "#cbd5e1", "#64748b", "#d6d3d1"]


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
                    "kind": "van" if rng.random() < 0.4 else "sedan",
                })
                next_id += 1
        z += rng.uniform(185.0, 245.0)

    items.sort(key=lambda item: item["z"])
    return items
