/* Africa — Savanna & Desert. Loaded only when this location is chosen. */
(function () {
  "use strict";

  SceneryKit.register("africa", {
    theme: {
      sky: 0xb6d4e8,
      fog: 0xf0d6a6,
      fogNear: 170,
      fogFar: 460,
      hemiSky: 0xfff0d2,
      hemiGround: 0x8a6a3a,
      hemiInt: 1.05,
      sunColor: 0xffd29a,
      sunInt: 1.45,
      sunPos: [-90, 60, 40],
      sun: { color: 0xffe6b0, pos: [-190, 95, 160] },
      ground: { type: "sand", color: 0xffffff },
      sidewalk: 0xc29b70,
      water: 0x8a6a46,
      waterRough: 0.95,
      horizon: { type: "dunes", color: 0xd9b077, color2: 0xc8985a, mesa: 0xa5552e },
      clouds: { count: 4, opacity: 0.7 },
    },

    build: function (kit) {
      const T = kit.THREE;
      const z = kit.zones;
      const vc = kit.vcMat("africa");

      const adobe = [
        kit.facadeMat("af-adobe-1", { style: "adobe", wall: "#c98b55", glass: "#2b2018", frame: "#7a4f2c", mullion: false }),
        kit.facadeMat("af-adobe-2", { style: "adobe", wall: "#d9a066", glass: "#2b2018", frame: "#6b4423", mullion: false }),
        kit.facadeMat("af-adobe-3", { style: "adobe", wall: "#eadfc9", glass: "#2b2018", frame: "#3f6f8f", mullion: false }),
        kit.facadeMat("af-adobe-4", { style: "adobe", wall: "#b8724a", glass: "#2b2018", frame: "#e5d3b3", mullion: false }),
      ];
      const roofMat = kit.colorMat(0xb8875a);

      function adobeHouse(s, side) {
        const w = 7 + kit.rand() * 5, d = 7 + kit.rand() * 5, h = kit.rand() < 0.3 ? 6.2 : 3.4;
        const g = kit.building({ w: w, d: d, h: h, facade: kit.pick(adobe), roof: roofMat, cellW: 3.4, floorH: 3.1, parapet: 0.6 });
        // Protruding roof beams (vigas)
        const beams = [];
        const front = -side * (w / 2);
        for (let k = -2; k <= 2; k++) {
          beams.push(kit.box(0.9, 0.18, 0.18, 0x5b3a22, front - side * 0.3, h - 0.45, k * (d / 6)));
        }
        if (kit.rand() < 0.6) beams.push(kit.box(1.4, 2.2, 0.12, 0x4b2e1a, front - side * 0.06, 1.1, (kit.rand() - 0.5) * d * 0.4)); // door
        g.add(new T.Mesh(kit.merge(beams), vc));
        kit.place(g, side * (18 + w / 2 + kit.rand() * 8), s, 0, (kit.rand() - 0.5) * 0.3);
        return d;
      }

      const hut = kit.prop("af:hut", function () {
        return [
          kit.cyl(2.4, 2.5, 2.4, 0xa8743f, 0, 1.2, 0, 14),
          kit.cone(3.2, 2.6, 0xc9a35a, 0, 3.6, 0, 14),
          kit.box(0.9, 1.6, 0.2, 0x3b2616, 0, 0.8, 2.45),
        ];
      });
      const wall = kit.prop("af:wall", function () {
        return [kit.box(10, 1.4, 0.4, 0xb98250, 0, 0.7, 0)];
      });

      const huts = [], walls = [];
      [-1, 1].forEach(function (side) {
        let s = kit.sStart + 30;
        while (s < kit.sEnd - 30) {
          const zone = kit.zoneAt(s);
          if (zone === "bridge") { s = z.bridgeEnd + 30; continue; }
          if (zone === "tunnel") { s = z.tunnelEnd + 30; continue; }
          if (zone === "finale") { s = kit.trackLength + 90; continue; }
          if (kit.rand() < 0.55) {
            // A village cluster: houses + huts + compound walls
            const n = 2 + Math.floor(kit.rand() * 3);
            for (let i = 0; i < n; i++) s += adobeHouse(s, side) + 4 + kit.rand() * 6;
            for (let i = 0; i < 3; i++) {
              huts.push({ x: side * (34 + kit.rand() * 18), s: s - kit.rand() * 40, rot: kit.rand() * 6, scale: 0.85 + kit.rand() * 0.3 });
            }
            walls.push({ x: side * 16.5, s: s - 20, rot: 0 });
          }
          s += 50 + kit.rand() * 90; // open savanna between villages
        }
      });
      kit.scatter(hut, vc, huts);
      kit.scatter(wall, vc, walls);

      // Water tower near the start
      const towerParts = [];
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (c) {
        towerParts.push(kit.box(0.25, 12, 0.25, 0x6b5b4b, c[0] * 1.8, 6, c[1] * 1.8));
      });
      towerParts.push(kit.cyl(2.6, 2.6, 3.4, 0x9aa3ab, 0, 13.6, 0, 14));
      towerParts.push(kit.cone(2.8, 1.2, 0x7a838b, 0, 15.9, 0, 14));
      kit.addMerged([kit.placed(kit.merge(towerParts), 30, kit.sStart + 160, 0)], vc);

      // ---------------- savanna vegetation & rocks ----------------
      kit.scatter(kit.species.acacia(), vc, kit.along({ step: 26, offset: [18, 150], skip: ["tunnel"], chance: 0.55 }).map(function (p) {
        return { x: p.x, s: p.s, rot: kit.rand() * 6, scale: 0.8 + kit.rand() * 0.6 };
      }));
      kit.scatter(kit.species.baobab(), vc, kit.along({ step: 140, offset: [24, 90], skip: ["bridge", "tunnel", "finale"], chance: 0.6 }).map(function (p) {
        return { x: p.x, s: p.s, rot: kit.rand() * 6, scale: 0.9 + kit.rand() * 0.4 };
      }));
      kit.scatter(kit.species.palm(), vc, kit.along({ from: z.bridgeStart - 30, to: z.bridgeEnd + 30, step: 16, offset: [17, 40], chance: 0.6 }).map(function (p) {
        return { x: p.x, s: p.s, rot: kit.rand() * 6, scale: 0.9 + kit.rand() * 0.3 };
      }));
      kit.scatter(kit.species.bush(0x8c8c4a), vc, kit.along({ step: 7, offset: [15.5, 90], skip: ["tunnel"], chance: 0.35 }).map(function (p) {
        return { x: p.x, s: p.s, rot: kit.rand() * 6, scale: 0.5 + kit.rand() * 0.6 };
      }));
      kit.scatter(kit.species.rock(0x9a7653), vc, kit.along({ step: 22, offset: [16, 120], skip: ["bridge"], chance: 0.4 }).map(function (p) {
        return { x: p.x, s: p.s, rot: kit.rand() * 6, scale: 0.6 + kit.rand() * 1.4 };
      }));
      const post = kit.prop("af:post", function () {
        return [kit.box(0.16, 1.2, 0.16, 0x6b4a2b, 0, 0.6, 0), kit.box(0.08, 0.08, 6, 0x8b6a45, 0, 0.9, 3)];
      });
      kit.scatter(post, vc, kit.along({ step: 6, offset: [16.2, 16.2], skip: ["bridge", "tunnel", "finale"], chance: 0.8 }).map(function (p) {
        return { x: p.x, s: p.s, rot: 0 };
      }));
      kit.parkedCars({ step: 320, colors: ["#d9c4a0", "#f1f5f9", "#475569"], models: ["muscle", "gt"] });

      // ---------------- steel box-truss bridge over a dry riverbed ----------------
      const rust = 0x7a4a2c;
      const bp = [];
      const panel = 14, H = 9;
      for (let s = z.bridgeStart + 6; s < z.bridgeEnd - 6; s += panel) {
        const s2 = Math.min(z.bridgeEnd - 6, s + panel);
        [-1, 1].forEach(function (side) {
          const x = side * 9.1;
          bp.push(kit.beam([x, s, 0.6], [x, s2, 0.6], 0.32, rust, 4));
          bp.push(kit.beam([x, s, H], [x, s2, H], 0.32, rust, 4));
          bp.push(kit.beam([x, s, 0.6], [x, s, H], 0.26, rust, 4));
          bp.push(kit.beam([x, s, 0.6], [x, s2, H], 0.18, rust, 4));
        });
        bp.push(kit.beam([-9.1, s, H], [9.1, s, H], 0.22, rust, 4));
        bp.push(kit.beam([-9.1, s, H], [9.1, s2, H], 0.12, rust, 4));
      }
      kit.addMerged(bp, vc);
      // dry riverbed boulders
      kit.scatter(kit.species.rock(0x8a6f55), vc, kit.along({ from: z.bridgeStart, to: z.bridgeEnd, step: 18, offset: [18, 140], chance: 0.7 }).map(function (p) {
        return { x: p.x, s: p.s, rot: kit.rand() * 6, scale: 0.8 + kit.rand() * 1.6 };
      }));

      // ---------------- sandstone tunnel ----------------
      const tp = [];
      for (let s = z.tunnelStart; s < z.tunnelEnd; s += 12) {
        [-1, 1].forEach(function (side) {
          tp.push(kit.placed(kit.box(1.4, 8.4, 12.2, 0xb07a45, 0, 4.2, 0), side * 9.3, s + 6, 0));
        });
        tp.push(kit.placed(kit.box(19.8, 1.2, 12.2, 0x96643a, 0, 9, 0), 0, s + 6, 0));
        tp.push(kit.placed(kit.box(12, 0.15, 0.7, 0xffe9b8, 0, 8.35, 0), 0, s + 6, 0));
      }
      for (let s = z.tunnelStart - 10; s < z.tunnelEnd + 10; s += 22) {
        [-1, 1].forEach(function (side) {
          tp.push(kit.placed(kit.blob(20, 0xb9834e, 0, 3, 0, 1.0, 0.8, 1.2, 1), side * 28, s, 0));
        });
        tp.push(kit.placed(kit.blob(15, 0xc28e58, 0, 11.5, 0, 1.6, 0.35, 1.0, 1), 0, s, 0));
      }
      kit.addMerged(tp, vc);

      // ---------------- market finale: colourful tent canopies ----------------
      const tentColors = [0xe11d48, 0xf59e0b, 0x16a34a, 0x2563eb, 0x9333ea, 0xf97316];
      const tents = [];
      for (let s = z.stadiumStart; s < kit.trackLength + 60; s += 11) {
        [-1, 1].forEach(function (side) {
          const c = tentColors[Math.floor(kit.rand() * tentColors.length)];
          const g = [
            kit.box(0.12, 2.6, 0.12, 0x5b4630, -2.2, 1.3, -2.2), kit.box(0.12, 2.6, 0.12, 0x5b4630, 2.2, 1.3, -2.2),
            kit.box(0.12, 2.6, 0.12, 0x5b4630, -2.2, 1.3, 2.2), kit.box(0.12, 2.6, 0.12, 0x5b4630, 2.2, 1.3, 2.2),
            kit.cone(3.6, 1.6, c, 0, 3.4, 0, 4),
            kit.box(3.6, 0.9, 1.4, 0x8b5a2b, 0, 0.45, 0),
          ];
          g[4].rotateY(Math.PI / 4);
          tents.push(kit.placed(kit.merge(g), side * (18 + kit.rand() * 3), s, 0));
        });
      }
      kit.addMerged(tents, vc);
    },
  });
})();
