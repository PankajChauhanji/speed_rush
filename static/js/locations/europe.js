/* Europe — Alpine Winter. Loaded only when this location is chosen. */
(function () {
  "use strict";

  SceneryKit.register("europe", {
    theme: {
      sky: 0xc5d0db,
      fog: 0xdbe3ea,
      fogNear: 90,
      fogFar: 340,
      hemiSky: 0xe8eff6,
      hemiGround: 0xb6c2cd,
      hemiInt: 1.15,
      sunColor: 0xe9eef5,
      sunInt: 0.8,
      sunPos: [40, 55, 80],
      sun: { color: 0xf1f5f9, pos: [120, 120, 200] },
      ground: { type: "snow", color: 0xffffff },
      sidewalk: 0xd9e1e8,
      water: 0xb5d3e6,
      waterRough: 0.35,
      horizon: { type: "alps", color: 0x6e7e8f, cap: 0xf6f8fb },
      clouds: { count: 22, opacity: 0.9, color: 0xe6ebf0 },
    },

    build: function (kit) {
      const T = kit.THREE;
      const z = kit.zones;
      const vc = kit.vcMat("europe");

      // Snow banks along both road edges
      const snowMat = kit.lambert("eu:snowbank", { color: 0xf4f7fa, side: T.DoubleSide });
      [-1, 1].forEach(function (side) {
        kit.root.add(new T.Mesh(kit.ribbon(kit.sStart, kit.sEnd, 6, 1.4, side * 8.75, 0.07), snowMat));
      });

      const timber = [
        kit.facadeMat("eu-timber-1", { style: "timber", wall: "#f1e8d8", timber: "#5a3a22", glass: "#26303a", frame: "#5a3a22" }),
        kit.facadeMat("eu-timber-2", { style: "timber", wall: "#efe1c4", timber: "#3f2a1a", glass: "#26303a", frame: "#3f2a1a" }),
        kit.facadeMat("eu-timber-3", { style: "timber", wall: "#e8eef0", timber: "#6b4428", glass: "#26303a", frame: "#6b4428" }),
      ];
      const chalet = kit.facadeMat("eu-chalet", { style: "grid", wall: "#8b5a2b", glass: "#26303a", frame: "#f1e8d8", sill: "#c9a77a", noiseColors: ["rgba(0,0,0,0.12)", "rgba(255,220,180,0.06)"] });
      const stone = kit.facadeMat("eu-stone", { style: "grid", wall: "#b9b2a6", glass: "#2b3440", frame: "#8f877b", noiseColors: ["rgba(0,0,0,0.12)", "rgba(255,255,255,0.08)"] });
      const snowRoof = kit.colorMat(0xf6f8fb);

      function house(s, side) {
        const isChalet = kit.rand() < 0.35;
        const w = 8 + kit.rand() * 4, d = 9 + kit.rand() * 4;
        const h = isChalet ? 5.5 : 6.4 + Math.floor(kit.rand() * 2) * 3;
        const g = kit.building({
          w: w, d: d, h: h, facade: isChalet ? chalet : kit.pick(timber), roof: snowRoof,
          cellW: 3, floorH: 3.1, gable: isChalet ? 2.6 : 3.6, overhang: isChalet ? 0.9 : 0.4,
        });
        const extras = [kit.box(0.9, 2.6, 0.9, 0x7c6f64, w * 0.25, h + 2.2, d * 0.15), kit.box(1.0, 0.25, 1.0, 0xf6f8fb, w * 0.25, h + 3.55, d * 0.15)];
        if (isChalet) extras.push(kit.box(0.8, 0.12, d * 0.8, 0x6b4428, -side * (w / 2 + 0.5), 3.1, 0)); // balcony
        g.add(new T.Mesh(kit.merge(extras), vc));
        kit.place(g, side * (17 + w / 2 + kit.rand() * 3), s, 0);
        return d;
      }

      function church(s, side) {
        const g = kit.building({ w: 12, d: 22, h: 11, facade: stone, roof: snowRoof, cellW: 4, floorH: 5.5, gable: 6, overhang: 0.4 });
        const tower = kit.building({ w: 5.5, d: 5.5, h: 24, facade: stone, roof: snowRoof, cellW: 2.75, floorH: 6 });
        tower.position.set(0, 0, 12);
        g.add(tower);
        const spire = [kit.cone(4.2, 12, 0x4b5563, 0, 30, 0, 4), kit.cyl(0.08, 0.08, 2, 0xd4a017, 0, 37, 0, 4)];
        spire[0].rotateY(Math.PI / 4);
        const sp = new T.Mesh(kit.merge(spire), vc);
        sp.position.set(0, 0, 12);
        g.add(sp);
        kit.place(g, side * 30, s, 0);
        return 34;
      }

      let nextChurch = kit.sStart + 420;
      [-1, 1].forEach(function (side) {
        let s = kit.sStart + 25;
        while (s < kit.sEnd - 30) {
          const zone = kit.zoneAt(s);
          if (zone === "bridge") { s = z.bridgeEnd + 25; continue; }
          if (zone === "tunnel") { s = z.tunnelEnd + 40; continue; }
          if (zone === "finale") { s = kit.trackLength + 80; continue; }
          let depth;
          if (side < 0 && s > nextChurch) {
            depth = church(s, side);
            nextChurch = s + 900 + kit.rand() * 300;
          } else {
            depth = house(s, side);
          }
          s += depth + 6 + kit.rand() * 22; // a village, not a city block
        }
      });

      // ---------------- pine forests, lanterns, fences ----------------
      const pine = kit.species.pine(true);
      kit.scatter(pine, vc, kit.along({ step: 9, offset: [30, 150], skip: ["tunnel"], chance: 0.55 }).map(function (p) {
        return { x: p.x, s: p.s, rot: kit.rand() * 6, scale: 0.9 + kit.rand() * 0.9 };
      }));
      kit.scatter(pine, vc, kit.along({ step: 16, offset: [14.5, 16], skip: ["bridge", "tunnel", "finale"], chance: 0.5 }).map(function (p) {
        return { x: p.x, s: p.s, rot: kit.rand() * 6, scale: 0.7 + kit.rand() * 0.4 };
      }));
      const lantern = kit.prop("eu:lantern", function () {
        return [
          kit.cyl(0.1, 0.14, 4.6, 0x1f2937, 0, 2.3, 0, 6),
          kit.box(0.55, 0.7, 0.55, 0x111827, 0, 4.9, 0),
          kit.box(0.4, 0.5, 0.4, 0xffe7a8, 0, 4.9, 0),
          kit.cone(0.45, 0.35, 0x111827, 0, 5.4, 0, 4),
          kit.box(0.6, 0.08, 0.6, 0xf6f8fb, 0, 5.62, 0),
        ];
      });
      kit.scatter(lantern, vc, kit.along({ step: 34, offset: [9.6, 9.6], skip: ["tunnel"] }).map(function (p) {
        return { x: p.x, s: p.s, rot: 0 };
      }));
      const fence = kit.prop("eu:fence", function () {
        return [
          kit.box(0.14, 1.1, 0.14, 0x6b4a2b, 0, 0.55, 0),
          kit.box(0.06, 0.12, 4, 0x7c5a36, 0, 0.75, 2),
          kit.box(0.06, 0.12, 4, 0x7c5a36, 0, 0.35, 2),
          kit.box(0.16, 0.08, 0.16, 0xf6f8fb, 0, 1.13, 0),
        ];
      });
      kit.scatter(fence, vc, kit.along({ step: 4, offset: [16.4, 16.4], skip: ["bridge", "tunnel", "finale"], chance: 0.9 }).map(function (p) {
        return { x: p.x, s: p.s, rot: 0 };
      }));
      kit.parkedCars({ step: 240, colors: ["#0f172a", "#a8b3c1", "#14532d", "#c8102e"], models: ["gt", "hyper"] });

      // ---------------- stone bridge with gate towers ----------------
      const bp = [];
      for (let s = z.bridgeStart; s < z.bridgeEnd; s += 8) {
        [-1, 1].forEach(function (side) {
          bp.push(kit.placed(kit.box(0.7, 1.2, 8.05, 0x9e978b, 0, 0.6, 0), side * 8.9, s + 4, 0));
          bp.push(kit.placed(kit.box(0.8, 0.12, 8.05, 0xf6f8fb, 0, 1.26, 0), side * 8.9, s + 4, 0));
        });
      }
      [z.bridgeStart + 10, z.bridgeEnd - 10].forEach(function (s) {
        [-1, 1].forEach(function (side) {
          bp.push(kit.placed(kit.box(5, 18, 6, 0x8f877b, 0, 9, 0), side * 11.8, s, 0));
          const roof = kit.cone(4.6, 6, 0x3f4651, 0, 21, 0, 4);
          roof.rotateY(Math.PI / 4);
          bp.push(kit.placed(roof, side * 11.8, s, 0));
          bp.push(kit.placed(kit.cone(2.6, 2.2, 0xf6f8fb, 0, 22.6, 0, 4), side * 11.8, s, 0));
        });
        bp.push(kit.placed(kit.box(28.6, 3, 4, 0x8f877b, 0, 13.5, 0), 0, s, 0));
      });
      kit.addMerged(bp, vc);

      // ---------------- tunnel under a snowy mountainside ----------------
      const tp = [];
      for (let s = z.tunnelStart; s < z.tunnelEnd; s += 12) {
        [-1, 1].forEach(function (side) {
          tp.push(kit.placed(kit.box(1.3, 8.2, 12.2, 0x8a8478, 0, 4.1, 0), side * 9.3, s + 6, 0));
        });
        tp.push(kit.placed(kit.box(19.8, 1.1, 12.2, 0x6f6a61, 0, 8.8, 0), 0, s + 6, 0));
        tp.push(kit.placed(kit.box(12, 0.15, 0.7, 0xfff1c4, 0, 8.2, 0), 0, s + 6, 0));
      }
      [z.tunnelStart, z.tunnelEnd].forEach(function (s) {
        tp.push(kit.placed(kit.box(4, 12, 3.5, 0x8f877b, 0, 6, 0), -11.5, s, 0));
        tp.push(kit.placed(kit.box(4, 12, 3.5, 0x8f877b, 0, 6, 0), 11.5, s, 0));
        tp.push(kit.placed(kit.box(27, 3, 3.5, 0x8f877b, 0, 10.8, 0), 0, s, 0));
      });
      for (let s = z.tunnelStart - 10; s < z.tunnelEnd + 10; s += 24) {
        [-1, 1].forEach(function (side) {
          tp.push(kit.placed(kit.blob(22, 0xe9eef3, 0, 2, 0, 1.1, 0.8, 1.2, 1), side * 30, s, 0));
        });
        tp.push(kit.placed(kit.blob(16, 0xf2f5f8, 0, 11, 0, 1.6, 0.35, 1.0, 1), 0, s, 0));
      }
      kit.addMerged(tp, vc);
      kit.scatter(pine, vc, kit.along({ from: z.tunnelStart, to: z.tunnelEnd, step: 10, offset: [16, 45], chance: 0.7 }).map(function (p) {
        return { x: p.x, s: p.s, y: 6 + kit.rand() * 6, rot: kit.rand() * 6, scale: 0.8 + kit.rand() * 0.5 };
      }));

      // ---------------- Christmas-market finale ----------------
      const stalls = [];
      for (let s = z.stadiumStart; s < kit.trackLength + 60; s += 10) {
        [-1, 1].forEach(function (side) {
          const p = [
            kit.box(4, 2.6, 3, 0x8b5a2b, 0, 1.3, 0),
            kit.box(4.2, 0.2, 3.4, 0xb91c1c, 0, 1.4, -side * 0.2),
          ];
          const roof = new T.ConeGeometry(3.3, 1.6, 4);
          roof.rotateY(Math.PI / 4);
          roof.scale(1, 1, 0.8);
          roof.translate(0, 3.4, 0);
          p.push(kit.tint(roof, 0xf6f8fb));
          for (let k = -1; k <= 1; k++) p.push(kit.box(0.25, 0.25, 0.25, k ? 0xfde68a : 0xf87171, k * 1.4, 2.65, -side * 1.55));
          stalls.push(kit.placed(kit.merge(p), side * (18 + kit.rand() * 2), s, 0));
        });
      }
      kit.addMerged(stalls, vc);

      // Falling snow around the camera
      return kit.snowfall(1500);
    },
  });
})();
