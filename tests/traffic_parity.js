/* Runs static/js/traffic.js on the given obstacles at the given times.
 *   node tests/traffic_parity.js '<{"items": [...], "times": [...]}>'  */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const input = JSON.parse(process.argv[2]);
const sandbox = { window: {}, Math, console };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "static/js/traffic.js"), "utf8"), sandbox);
const out = {};
input.times.forEach(function (t) {
  const items = JSON.parse(JSON.stringify(input.items));
  sandbox.window.Traffic.update(items, t);
  out[t] = {};
  items.forEach(function (o) { out[t][o.id] = [o.z, o.v]; });
});
console.log(JSON.stringify(out));
