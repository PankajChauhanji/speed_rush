/* Collision evaluation: runs the real static/js/physics.js in Node and
 * measures what each kind of contact does to the car.
 *   node tests/physics_collisions.js '<physics config JSON>'
 * Prints one JSON line with every scenario's result. */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const cfg = JSON.parse(process.argv[2]);
const sandbox = { window: { addEventListener() {}, removeEventListener() {} }, Math, console };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "static/js/physics.js"), "utf8"), sandbox);
const RacePhysics = sandbox.window.RacePhysics;
const DT = 1 / 60;
const SPEED = 40; // ~200 km/h

function run(setup) {
  const events = [];
  const cb = {
    onBump: (x, z, direct, kind) => events.push("obstacle:" + kind),
    onCarBump: (x, z, kind) => events.push("car:" + kind),
    onNearMiss: (label) => events.push("near:" + label),
  };
  const items = setup.items || [];
  // Start far from every item for the unlock frame, then place the car.
  const p = RacePhysics.create(cfg, 5000, items, { x: 0, z: 0 }, null, cb);
  p.step(DT, true, []);
  p.setTouchKey("up", true); // a racer is on the throttle
  p.state.speed = setup.speed || SPEED;
  p.state.x = setup.x || 0;
  p.state.z = setup.z || 100;
  const before = p.state.speed, x0 = p.state.x;
  for (let f = 0; f < (setup.frames || 1); f++) {
    p.step(DT, true, setup.cars ? setup.cars(p.state, f) : []);
  }
  return {
    speedKept: +(p.state.speed / before).toFixed(3),
    pushed: +Math.abs(p.state.x - x0).toFixed(2),
    events,
  };
}

const ahead = (dz, dx, v) => (st) => [{ id: "car", x: st.x + dx, z: st.z + dz, v }];
const results = {
  car_full_hit:     run({ cars: ahead(3.0, 0.3, 25) }),        // nose into a slower car, same lane
  car_side_contact: run({ cars: ahead(0.5, 1.2, 40) }),        // door to door
  car_partial:      run({ cars: ahead(3.0, 1.3, 30) }),        // offset overlap, not square
  car_graze:        run({ cars: ahead(1.0, 1.8, 40) }),        // barely touching
  car_shoved:       run({ cars: ahead(-3.0, 0.2, 48) }),       // hit from behind
  obstacle_full:    run({ items: [{ id: 1, type: "obstacle", x: 0.4, z: 102.5 }] }),
  // Rear-ending moving traffic (60 km/h = 12 m/s): drop to its speed, not to zero
  traffic_full:     run({ items: [{ id: 1, type: "obstacle", x: 0.4, z: 102.5, v: 12 }] }),
  obstacle_clip:    run({ items: [{ id: 1, type: "obstacle", x: 1.3, z: 102.5 }] }),
  obstacle_graze:   run({ items: [{ id: 1, type: "obstacle", x: 1.9, z: 102.5 }] }),
  obstacle_near_miss: run({ items: [{ id: 1, type: "obstacle", x: 2.6, z: 99.0 }] }),
  // Flat out past traffic for 1.5 s: a near miss is counted, but traffic never
  // changes your speed unless you hit it (no bonus above top speed).
  traffic_near_miss_flat_out: run({ speed: cfg.base_max_speed, frames: 90, items: [{ id: 1, type: "obstacle", x: 2.6, z: 99.0, v: 12 }] }),
  // Driving door-to-door for 1 s: contacts are rate-limited, speed must hold up
  car_side_by_side_1s: run({ frames: 60, cars: (st) => [{ id: "car", x: st.x + 1.2, z: st.z + 0.2, v: 40 }] }),
};
// Speed caps: cruise, chained boosts, settling back, and running out of fuel.
results.speed_caps = (function () {
  const p = RacePhysics.create(cfg, 1e6, [], { x: 0, z: 0 }, null, {});
  p.step(DT, true, []);
  p.setTouchKey("up", true);
  let cruiseTop = 0, boostTop = 0;
  for (let i = 0; i < 60 * 12; i++) { p.step(DT, true, []); cruiseTop = Math.max(cruiseTop, p.state.speed); }
  p.state.boostCharges = cfg.max_boost_charges;
  for (let b = 0; b < cfg.max_boost_charges; b++) {
    p.setTouchKey("boost", true);
    for (let i = 0; i < 60 * 3; i++) { p.step(DT, true, []); boostTop = Math.max(boostTop, p.state.speed); }
  }
  for (let i = 0; i < 60 * 8; i++) p.step(DT, true, []);
  const settled = p.state.speed;
  p.state.fuel = 0;
  for (let i = 0; i < 60 * 8; i++) p.step(DT, true, []);
  return { cruiseTop: cruiseTop, boostTop: boostTop, settled: settled, limp: p.state.speed };
})();
console.log(JSON.stringify(results));
