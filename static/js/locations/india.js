/* India — Hill Town. Loaded only when this location is chosen. */
(function () {
  "use strict";

  SceneryKit.register("india", {
    theme: {
      sky: 0xa9d2ec,
      fog: 0xe6dcc4,
      fogNear: 150,
      fogFar: 430,
      hemiSky: 0xfff3dc,
      hemiGround: 0x6b5a3a,
      hemiInt: 1.0,
      sunColor: 0xffe2b4,
      sunInt: 1.35,
      sunPos: [-60, 85, 50],
      sun: { color: 0xfff1cc, pos: [-150, 160, 170] },
      ground: { type: "dry", color: 0xffffff },
      sidewalk: 0xa8624a,
      water: 0x4f7d6c,
      horizon: { type: "hills", color: 0x5d8c55, far: 0x93b39b },
      clouds: { count: 10, opacity: 0.8 },
    },

    build: function (kit) {
      const T = kit.THREE;
      const z = kit.zones;
      const vc = kit.vcMat("india");

      const paints = [
        ["pink", "#f2a7b8"], ["yellow", "#f6d36b"], ["turq", "#7fcfc4"],
        ["white", "#f0ece2"], ["saffron", "#f3a35a"], ["green", "#b5d88a"], ["blue", "#9cc3e6"],
      ];
      const facades = paints.map(function (p) {
        return kit.facadeMat("india-" + p[0], { style: "grid", wall: p[1], glass: "#2a3138", frame: "#f8f6f0", sill: "#e9e2d2" });
      });
      const shops = ["#c2410c", "#15803d", "#1d4ed8", "#b91c1c", "#7c3aed"].map(function (c, i) {
        return kit.facadeMat("india-shop-" + i, { style: "shop", wall: "#5b5048", sign: c, shutter: "#6b7280" });
      });
      const roofMat = kit.colorMat(0xb7ada0);
      const parapetMat = kit.colorMat(0xe7e0d2);

      // ---------------- homes ----------------
      function home(s, side) {
        const floors = 2 + Math.floor(kit.rand() * 3);
        const w = 8 + kit.rand() * 5, d = 9 + kit.rand() * 5, h = floors * 3.1;
        const g = kit.building({
          w: w, d: d, h: h, facade: kit.pick(facades), roof: roofMat, cellW: 3.2, floorH: 3.1,
          base: kit.rand() < 0.7 ? kit.pick(shops) : null, baseH: 3.3, baseCellW: 3.6,
          parapet: 0.9, parapetMat: parapetMat,
        });
        const extras = [];
        const front = -side * (w / 2); // road-facing wall (local x)
        // Balconies with railings on upper floors, facing the road
        for (let f = 1; f < floors; f++) {
          extras.push(kit.box(1.1, 0.18, d * 0.5, 0xd6cfc2, front - side * 0.55, f * 3.1, 0));
          extras.push(kit.box(0.08, 0.9, d * 0.5, 0x374151, front - side * 1.08, f * 3.1 + 0.5, 0));
        }
        // Black rooftop water tank (a familiar sight) + stair cabin
        if (kit.rand() < 0.85) {
          extras.push(kit.cyl(0.75, 0.75, 1.4, 0x1c1c1c, w * 0.15, h + 1.6, d * 0.2, 12));
          extras.push(kit.box(1.8, 0.9, 1.8, 0xd6cfc2, w * 0.15, h + 0.45, d * 0.2));
        }
        if (kit.rand() < 0.5) extras.push(kit.box(2.4, 2.4, 2.6, 0xe7e0d2, -w * 0.2, h + 1.2, -d * 0.2));
        // Sun shades over windows of the top floor
        extras.push(kit.box(0.7, 0.08, d * 0.9, 0x9ca3af, front - side * 0.35, h - 0.35, 0));
        g.add(new T.Mesh(kit.merge(extras), vc));
        kit.place(g, side * (17 + w / 2), s, 0);
        return d;
      }

      function temple(s, side) {
        const parts = [];
        parts.push(kit.box(14, 1.2, 14, 0xd8c7a6, 0, 0.6, 0));
        parts.push(kit.box(9, 6, 9, 0xf3e7cf, 0, 4.2, 0));
        parts.push(kit.box(10, 0.6, 10, 0xe2a64a, 0, 7.4, 0));
        // Stepped shikhara spire
        for (let i = 0; i < 7; i++) {
          const sz = 7 - i * 0.85;
          parts.push(kit.box(sz, 1.6, sz, i % 2 ? 0xf0d9a8 : 0xe9c88a, 0, 8.5 + i * 1.5, 0));
        }
        parts.push(kit.blob(1.0, 0xd4a017, 0, 19.6, 0, 1, 1.2, 1));
        parts.push(kit.cyl(0.06, 0.06, 4, 0x5b4630, 0, 22, 0, 4));
        const flag = new T.BufferGeometry();
        flag.setAttribute("position", new T.Float32BufferAttribute([0, 23.8, 0, 2.2, 23.2, 0, 0, 22.4, 0], 3));
        flag.setIndex([0, 1, 2, 0, 2, 1]);
        flag.computeVertexNormals();
        parts.push(kit.tint(flag, 0xf97316));
        const g = new T.Group();
        g.add(new T.Mesh(kit.merge(parts), vc));
        kit.place(g, side * 26, s, 0);
        return 16;
      }

      let nextTemple = kit.sStart + 300;
      [-1, 1].forEach(function (side) {
        let s = kit.sStart + 25 + (side > 0 ? 7 : 0);
        while (s < kit.sEnd - 30) {
          const zone = kit.zoneAt(s);
          if (zone === "bridge") { s = z.bridgeEnd + 20; continue; }
          if (zone === "tunnel") { s = z.tunnelEnd + 25; continue; }
          if (zone === "finale") { s = kit.trackLength + 80; continue; }
          let depth;
          if (side > 0 && s > nextTemple) {
            depth = temple(s, side);
            nextTemple = s + 650 + kit.rand() * 300;
          } else {
            depth = home(s, side);
          }
          s += depth + 1.5 + kit.rand() * 6; // tightly packed streets
        }
      });

      // ---------------- trees, poles, rickshaws ----------------
      kit.scatter(kit.species.palm(), vc, kit.along({ step: 22, offset: [14, 15.5], skip: ["tunnel", "finale"], chance: 0.55 }).map(function (p) {
        return { x: p.x, s: p.s, rot: kit.rand() * 6, scale: 0.85 + kit.rand() * 0.35 };
      }));
      kit.scatter(kit.species.palm(), vc, kit.along({ step: 14, offset: [36, 110], skip: ["tunnel"], chance: 0.4 }).map(function (p) {
        return { x: p.x, s: p.s, rot: kit.rand() * 6, scale: 0.9 + kit.rand() * 0.5 };
      }));
      kit.scatter(kit.species.broadleaf(0x2f6b2a), vc, kit.along({ step: 30, offset: [34, 120], skip: ["tunnel"], chance: 0.5 }).map(function (p) {
        return { x: p.x, s: p.s, rot: kit.rand() * 6, sx: 1.6, sy: 1.25, sz: 1.6 };
      }));
      kit.scatter(kit.species.bush(0x4f7a2e), vc, kit.along({ step: 9, offset: [15.6, 30], skip: ["bridge", "tunnel"], chance: 0.3 }).map(function (p) {
        return { x: p.x, s: p.s, rot: kit.rand() * 6, scale: 0.7 + kit.rand() * 0.6 };
      }));

      const pole = kit.prop("india:pole", function () {
        return [
          kit.box(0.28, 9, 0.28, 0x9ca3af, 0, 4.5, 0),
          kit.box(2.2, 0.15, 0.15, 0x6b7280, 0, 8.4, 0),
          kit.box(0.6, 0.18, 0.3, 0x374151, -1.0, 7.6, 0),
          kit.box(0.5, 0.05, 0.25, 0xfff7e0, -1.0, 7.5, 0),
        ];
      });
      kit.scatter(pole, vc, kit.along({ step: 40, offset: [9.8, 9.8], skip: ["tunnel"] }).map(function (p) {
        return { x: p.x, s: p.s, rot: p.side > 0 ? 0 : Math.PI };
      }));

      const rickshaw = kit.prop("india:rickshaw", function () {
        return [
          kit.box(1.3, 0.5, 2.4, 0xf2c200, 0, 0.55, 0),
          kit.box(1.3, 0.75, 1.3, 0x1f8a3a, 0, 1.15, -0.45),
          kit.box(1.36, 0.08, 2.0, 0x111111, 0, 1.75, -0.2),
          kit.box(0.08, 0.95, 0.08, 0x111111, -0.6, 1.25, 0.75),
          kit.box(0.08, 0.95, 0.08, 0x111111, 0.6, 1.25, 0.75),
          kit.box(1.2, 0.5, 0.06, 0x7dd3fc, 0, 1.25, 0.78),
          // wheels: cylinders turned onto a sideways axle
          kit.part(new T.CylinderGeometry(0.28, 0.28, 0.2, 10), 0x111111, 0, 0.3, 1.0, 0, 0, Math.PI / 2),
          kit.part(new T.CylinderGeometry(0.28, 0.28, 0.2, 10), 0x111111, -0.62, 0.3, -0.8, 0, 0, Math.PI / 2),
          kit.part(new T.CylinderGeometry(0.28, 0.28, 0.2, 10), 0x111111, 0.62, 0.3, -0.8, 0, 0, Math.PI / 2),
        ];
      });
      kit.scatter(rickshaw, vc, kit.along({ step: 95, offset: [10.6, 10.6], skip: ["bridge", "tunnel", "finale"], chance: 0.7 }).map(function (p) {
        return { x: p.x, s: p.s, rot: (p.side > 0 ? 0 : Math.PI) + (kit.rand() - 0.5) * 0.4 };
      }));
      kit.parkedCars({ step: 210, colors: ["#f1f5f9", "#a8b3c1", "#c8102e", "#475569"], models: ["gt", "muscle"] });

      // ---------------- Howrah-style steel cantilever bridge ----------------
      const steel = 0x5c6670;
      const parts = [];
      const span0 = z.bridgeStart + 10, span1 = z.bridgeEnd - 10;
      const L = span1 - span0;
      const topY = function (s) {
        // Tall at the two main towers (1/4 and 3/4), dipping between
        const t = (s - span0) / L;
        return 9 + 22 * Math.pow(Math.sin(Math.PI * 2 * t - Math.PI / 2) * 0.5 + 0.5, 1.4);
      };
      const panel = 18;
      [-1, 1].forEach(function (side) {
        const x = side * 9.2;
        for (let s = span0; s < span1; s += panel) {
          const s2 = Math.min(span1, s + panel);
          const y1 = topY(s), y2 = topY(s2);
          parts.push(kit.beam([x, s, 0.8], [x, s2, 0.8], 0.35, steel, 4));
          parts.push(kit.beam([x, s, y1], [x, s2, y2], 0.35, steel, 4));
          parts.push(kit.beam([x, s, 0.8], [x, s, y1], 0.28, steel, 4));
          parts.push(kit.beam([x, s, 0.8], [x, s2, y2], 0.18, steel, 4));
          parts.push(kit.beam([x, s2, 0.8], [x, s, y1], 0.18, steel, 4));
        }
      });
      for (let s = span0; s < span1; s += panel * 2) {
        const y = topY(s);
        parts.push(kit.beam([-9.2, s, y], [9.2, s, y], 0.25, steel, 4));
      }
      kit.addMerged(parts, vc);

      // ---------------- tunnel through a green hill ----------------
      const t = [];
      for (let s = z.tunnelStart; s < z.tunnelEnd; s += 12) {
        [-1, 1].forEach(function (side) {
          t.push(kit.placed(kit.box(1.3, 8.2, 12.2, 0x8a7d6b, 0, 4.1, 0), side * 9.3, s + 6, 0));
        });
        t.push(kit.placed(kit.box(19.8, 1.1, 12.2, 0x6f6455, 0, 8.8, 0), 0, s + 6, 0));
        t.push(kit.placed(kit.box(12, 0.15, 0.7, 0xfff1c4, 0, 8.2, 0), 0, s + 6, 0));
      }
      [z.tunnelStart, z.tunnelEnd].forEach(function (s) {
        t.push(kit.placed(kit.box(4, 12, 3.5, 0x9b8b73, 0, 6, 0), -11.5, s, 0));
        t.push(kit.placed(kit.box(4, 12, 3.5, 0x9b8b73, 0, 6, 0), 11.5, s, 0));
        t.push(kit.placed(kit.box(27, 3, 3.5, 0x9b8b73, 0, 10.8, 0), 0, s, 0));
      });
      kit.addMerged(t, vc);
      const hill = [];
      for (let s = z.tunnelStart - 10; s < z.tunnelEnd + 10; s += 26) {
        [-1, 1].forEach(function (side) {
          hill.push(kit.placed(kit.blob(22, 0x4f7f3f, 0, 2, 0, 1.1, 0.75, 1.2, 1), side * 30, s, 0));
        });
        hill.push(kit.placed(kit.blob(16, 0x5a8a45, 0, 11, 0, 1.6, 0.35, 1.0, 1), 0, s, 0));
      }
      kit.addMerged(hill, vc);

      // ---------------- cricket stadium finale ----------------
      const st = [];
      const seatColors = [0x1d4ed8, 0xf97316, 0xf1f5f9, 0x15803d];
      for (let s = z.stadiumStart; s < kit.trackLength + 50; s += 60) {
        [-1, 1].forEach(function (side) {
          for (let tier = 0; tier < 6; tier++) {
            const x = side * (19 + tier * 2.2);
            const hh = 1 + tier * 1.3;
            st.push(kit.placed(kit.box(2.2, hh, 56, 0xd8d0c0, 0, hh / 2, 0), x, s, 0));
            st.push(kit.placed(kit.box(2.0, 0.35, 55, seatColors[tier % 4], 0, hh + 0.15, 0), x, s, 0));
          }
        });
      }
      [z.stadiumStart + 30, kit.trackLength - 30].forEach(function (s) {
        [-1, 1].forEach(function (side) {
          st.push(kit.placed(kit.cyl(0.4, 0.6, 30, 0xb0b7c0, 0, 15, 0, 8), side * 36, s, 0));
          st.push(kit.placed(kit.box(6, 3, 0.6, 0xfefce8, 0, 30.5, 0), side * 36, s, 0));
        });
      });
      kit.addMerged(st, vc);
    },
  });
})();
