/* USA — Metro City. Loaded only when this location is chosen. */
(function () {
  "use strict";

  SceneryKit.register("usa", {
    theme: {
      sky: 0x8fc4ec,
      fog: 0xc6dbee,
      fogNear: 180,
      fogFar: 470,
      hemiSky: 0xeef6ff,
      hemiGround: 0x4b5643,
      hemiInt: 1.05,
      sunColor: 0xfff3dc,
      sunInt: 1.3,
      sunPos: [70, 95, 40],
      sun: { color: 0xfff7e0, pos: [150, 175, 180] },
      ground: { type: "grass", color: 0xe8f0dc },
      sidewalk: 0xa7adb6,
      water: 0x2a5f8f,
      horizon: { type: "skyline", color: 0x7f91a6, color2: 0x95a6ba, hill: 0x8597aa },
      clouds: { count: 14, opacity: 0.85 },
    },

    build: function (kit) {
      const T = kit.THREE;
      const z = kit.zones;

      // ---------------- materials ----------------
      const glassBlue = kit.facadeMat("usa-glass-blue", { style: "curtain", wall: "#24364d", glass: "#4f7aa8", frame: "#1b2635" });
      const glassTeal = kit.facadeMat("usa-glass-teal", { style: "curtain", wall: "#20403f", glass: "#4c8c8a", frame: "#1a2c2b" });
      const glassSilver = kit.facadeMat("usa-glass-silver", { style: "curtain", wall: "#59636e", glass: "#9fb3c6", frame: "#3d454d" });
      const brickRed = kit.facadeMat("usa-brick-red", { style: "brick", wall: "#8a3b2c", glass: "#1d2630", frame: "#d9d2c5", sill: "#cfc6b6" });
      const brickBrown = kit.facadeMat("usa-brick-brown", { style: "brick", wall: "#6e4a36", glass: "#1d2630", frame: "#e3ddd0", sill: "#d6cdbd" });
      const stone = kit.facadeMat("usa-stone", { style: "grid", wall: "#c9bb9e", glass: "#25303b", frame: "#efe8da", sill: "#b9ab8e" });
      const shops = [
        kit.facadeMat("usa-shop-1", { style: "shop", wall: "#2b2f36", sign: "#b91c1c", shutter: "#3b4048" }),
        kit.facadeMat("usa-shop-2", { style: "shop", wall: "#2b2f36", sign: "#1d4ed8", shutter: "#4a4f57" }),
        kit.facadeMat("usa-shop-3", { style: "shop", wall: "#2b2f36", sign: "#15803d", shutter: "#3b4048" }),
      ];
      const roofDark = kit.colorMat(0x3f444b);
      const roofGravel = kit.colorMat(0x6b6f74);
      const parapetMat = kit.colorMat(0x8b8f94);
      const vc = kit.vcMat("usa");

      // ---------------- buildings ----------------
      const downtownEnd = z.bridgeStart - 40;
      function tower(x, s, side) {
        const w = 18 + kit.rand() * 10, d = 18 + kit.rand() * 12;
        const h1 = 55 + kit.rand() * 70;
        const facade = kit.pick([glassBlue, glassTeal, glassSilver]);
        const g = kit.building({ w: w, d: d, h: h1, facade: facade, roof: roofDark, cellW: 3, floorH: 3.8, parapet: 0.8, parapetMat: parapetMat });
        // Setback crown
        const w2 = w * 0.7, d2 = d * 0.7, h2 = 12 + kit.rand() * 18;
        const crown = kit.building({ w: w2, d: d2, h: h2, facade: facade, roof: roofDark, cellW: 3, floorH: 3.8 });
        crown.position.y = h1;
        g.add(crown);
        const extras = [kit.box(w2 * 0.5, 2.5, d2 * 0.4, 0x7d8288, 0, h1 + h2 + 1.25, 0)];
        if (kit.rand() < 0.6) extras.push(kit.cyl(0.25, 0.35, 14, 0x9ca3af, 0, h1 + h2 + 9, 0, 6));
        g.add(new T.Mesh(kit.merge(extras), vc));
        kit.place(g, side * (18 + w / 2), s, 0);
        return d;
      }
      function midrise(x, s, side) {
        const w = 12 + kit.rand() * 8, d = 14 + kit.rand() * 8;
        const h = 14 + kit.rand() * 18;
        const facade = kit.pick([brickRed, brickBrown, stone, brickRed]);
        const g = kit.building({
          w: w, d: d, h: h, facade: facade, roof: roofGravel, cellW: 3, floorH: 3.4,
          base: kit.pick(shops), baseH: 4.2, baseCellW: 4.5, parapet: 1.0, parapetMat: parapetMat,
        });
        // Classic NYC rooftop water tank on wooden legs
        if (facade !== stone && kit.rand() < 0.7) {
          const tx = (kit.rand() - 0.5) * w * 0.4, tz = (kit.rand() - 0.5) * d * 0.4;
          const parts = [];
          [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (c) {
            parts.push(kit.box(0.2, 3, 0.2, 0x4a3b2c, tx + c[0] * 1.2, h + 1.5, tz + c[1] * 1.2));
          });
          parts.push(kit.cyl(1.8, 1.8, 3.6, 0x7a5a3c, tx, h + 4.8, tz, 12));
          parts.push(kit.cone(2.0, 1.4, 0x4b4f55, tx, h + 7.3, tz, 12));
          g.add(new T.Mesh(kit.merge(parts), vc));
        }
        // AC units
        g.add(new T.Mesh(kit.merge([kit.box(2, 1.2, 1.5, 0x9ca3af, -w * 0.25, h + 0.6, d * 0.25), kit.box(1.6, 1, 1.2, 0x9ca3af, w * 0.2, h + 0.5, -d * 0.2)]), vc));
        kit.place(g, side * (17 + w / 2), s, 0);
        return d;
      }
      [-1, 1].forEach(function (side) {
        let s = kit.sStart + 30;
        while (s < kit.sEnd - 30) {
          const zone = kit.zoneAt(s);
          if (zone === "bridge" || zone === "tunnel") {
            s = (zone === "bridge" ? z.bridgeEnd : z.tunnelEnd) + 20;
            continue;
          }
          if (zone === "finale") {
            s = kit.trackLength + 80;
            continue;
          }
          const depth = s < downtownEnd && kit.rand() < 0.7 ? tower(0, s, side) : midrise(0, s, side);
          s += depth + 3 + kit.rand() * 10;
        }
      });

      // ---------------- street furniture ----------------
      const lamp = kit.prop("usa:lamp", function () {
        return [
          kit.cyl(0.11, 0.15, 8, 0x4b5563, 0, 4, 0, 6),
          kit.box(2.4, 0.12, 0.14, 0x4b5563, -1.2, 7.9, 0),
          kit.box(0.9, 0.18, 0.4, 0x374151, -2.3, 7.8, 0),
          kit.box(0.7, 0.05, 0.3, 0xfffbe6, -2.3, 7.69, 0),
        ];
      });
      kit.scatter(lamp, vc, kit.along({ step: 42, offset: [9.6, 9.6], skip: ["tunnel"], from: kit.sStart + 20 }).map(function (p) {
        return { x: p.x, s: p.s, rot: p.side > 0 ? 0 : Math.PI };
      }));
      kit.scatter(kit.species.broadleaf(0x3f7a3a), vc, kit.along({ step: 26, offset: [13.6, 13.9], skip: ["bridge", "tunnel", "finale"], chance: 0.8 }).map(function (p) {
        return { x: p.x, s: p.s, rot: kit.rand() * 6, scale: 0.8 + kit.rand() * 0.35 };
      }));
      kit.scatter(kit.species.broadleaf(0x4d8a3f), vc, kit.along({ step: 18, offset: [40, 120], skip: ["bridge", "tunnel"], chance: 0.35 }).map(function (p) {
        return { x: p.x, s: p.s, rot: kit.rand() * 6, scale: 1 + kit.rand() * 0.6 };
      }));

      // Overhead green highway signs
      const signTex = kit.canvasTexture("usa:sign", 512, 128, function (g, w, h) {
        g.fillStyle = "#0f6b3a";
        g.fillRect(0, 0, w, h);
        g.strokeStyle = "#ffffff";
        g.lineWidth = 5;
        g.strokeRect(6, 6, w - 12, h - 12);
        g.fillStyle = "#ffffff";
        g.font = "bold 46px Arial, sans-serif";
        g.fillText("Downtown  ↑", 28, 62);
        g.font = "bold 30px Arial, sans-serif";
        g.fillText("EXIT 12  ·  Bay Bridge", 28, 104);
      }, { repeat: false });
      const signMat = kit.lambert("usa:signmat", { map: signTex });
      [0.18, 0.86].forEach(function (f) {
        const s = kit.trackLength * f;
        if (kit.zoneAt(s) !== "open") return;
        const frame = [];
        [-1, 1].forEach(function (side) {
          frame.push(kit.cyl(0.25, 0.3, 8, 0x6b7280, side * 9.4, 4, 0, 8));
        });
        frame.push(kit.box(19.2, 0.5, 0.5, 0x6b7280, 0, 7.6, 0));
        const g = new T.Group();
        g.add(new T.Mesh(kit.merge(frame), vc));
        const board = new T.Mesh(new T.PlaneGeometry(9, 2.3), signMat);
        board.position.set(0, 8.9, -0.3);
        board.rotation.y = Math.PI;
        g.add(board);
        kit.place(g, 0, s, 0);
      });

      // Parked cars, plenty of yellow cabs
      kit.parkedCars({ step: 120, colors: ["#facc15", "#facc15", "#0f172a", "#a8b3c1", "#f1f5f9", "#1d4ed8"], models: ["gt", "muscle", "gt", "hyper"] });

      // ---------------- suspension bridge ----------------
      const red = 0xb4362b;
      const towersAt = [z.bridgeStart + 55, z.bridgeEnd - 55];
      const towerH = 46;
      const bridgeParts = [];
      towersAt.forEach(function (ts) {
        [-1, 1].forEach(function (side) {
          bridgeParts.push(kit.placed(kit.box(2.4, towerH, 2.4, red, 0, towerH / 2, 0), side * 10.6, ts, 0));
        });
        [12, 26, 40, towerH - 1].forEach(function (y) {
          bridgeParts.push(kit.placed(kit.box(21.2, 1.6, 1.8, red, 0, y, 0), 0, ts, 0));
        });
      });
      // Main cables: tower top -> sag -> tower top, plus back-stays to the shores
      [-1, 1].forEach(function (side) {
        const x = side * 10.3;
        // Back-stays anchor at the bridge ends (never past them into the street)
        const stay = 50;
        const cableY = function (s) {
          const a = towersAt[0], b = towersAt[1];
          if (s <= a) return 2 + (towerH - 2) * (s - (a - stay)) / stay;
          if (s >= b) return 2 + (towerH - 2) * ((b + stay) - s) / stay;
          const t = (s - a) / (b - a);
          return towerH - (towerH - 6) * 4 * t * (1 - t);
        };
        let prev = null;
        for (let s = towersAt[0] - stay; s <= towersAt[1] + stay; s += 10) {
          const pt = [x, s, cableY(s)];
          if (prev) bridgeParts.push(kit.beam(prev, pt, 0.28, red, 6));
          if (s > towersAt[0] && s < towersAt[1] && Math.round(s) % 20 === 0) {
            bridgeParts.push(kit.beam([x, s, 1.2], pt, 0.06, 0x8f2a20, 4));
          }
          prev = pt;
        }
      });
      // Deck railings
      for (let s = z.bridgeStart; s < z.bridgeEnd; s += 12) {
        [-1, 1].forEach(function (side) {
          bridgeParts.push(kit.beam([side * 8.7, s, 1.1], [side * 8.7, s + 12, 1.1], 0.08, 0xb4362b, 4));
          bridgeParts.push(kit.placed(kit.box(0.15, 1.1, 0.15, 0x8f2a20, 0, 0.55, 0), side * 8.7, s, 0));
        });
      }
      kit.addMerged(bridgeParts, vc);

      // ---------------- tunnel ----------------
      tunnel(kit, vc, { wall: 0xc7c2b6, roof: 0x8f8a80, strip: 0xfff1c4, portal: 0x9b968c });

      // ---------------- finale stadium ----------------
      stadium(kit, vc, { stand: 0x5b6470, seats: [0x1d4ed8, 0xb91c1c, 0xf1f5f9], roof: 0xe5e7eb });
    },
  });

  function tunnel(kit, vc, c) {
    const z = kit.zones;
    const parts = [];
    for (let s = z.tunnelStart; s < z.tunnelEnd; s += 12) {
      [-1, 1].forEach(function (side) {
        parts.push(kit.placed(kit.box(1.2, 8.4, 12.2, c.wall, 0, 4.2, 0), side * 9.3, s + 6, 0));
      });
      parts.push(kit.placed(kit.box(19.8, 1.0, 12.2, c.roof, 0, 8.9, 0), 0, s + 6, 0));
      parts.push(kit.placed(kit.box(13, 0.15, 0.8, c.strip, 0, 8.35, 0), 0, s + 6, 0));
    }
    [z.tunnelStart, z.tunnelEnd].forEach(function (s) {
      parts.push(kit.placed(kit.box(3.5, 11, 3, c.portal, 0, 5.5, 0), -11, s, 0));
      parts.push(kit.placed(kit.box(3.5, 11, 3, c.portal, 0, 5.5, 0), 11, s, 0));
      parts.push(kit.placed(kit.box(26, 2.6, 3, c.portal, 0, 10.2, 0), 0, s, 0));
    });
    kit.addMerged(parts, vc);
  }

  function stadium(kit, vc, c) {
    const z = kit.zones;
    const parts = [];
    for (let s = z.stadiumStart; s < kit.trackLength + 50; s += 60) {
      [-1, 1].forEach(function (side) {
        for (let tier = 0; tier < 5; tier++) {
          const x = side * (19 + tier * 2.4);
          parts.push(kit.placed(kit.box(2.4, 1.2 + tier * 1.4, 56, c.stand, 0, (1.2 + tier * 1.4) / 2, 0), x, s, 0));
          parts.push(kit.placed(kit.box(2.2, 0.35, 55, c.seats[tier % c.seats.length], 0, 1.2 + tier * 1.4 + 0.15, 0), x, s, 0));
        }
        parts.push(kit.placed(kit.box(13, 0.5, 58, c.roof, 0, 10.5, 0), side * 25, s, 0));
      });
    }
    [z.stadiumStart + 20, kit.trackLength - 40].forEach(function (s) {
      [-1, 1].forEach(function (side) {
        parts.push(kit.placed(kit.cyl(0.35, 0.5, 26, 0x9ca3af, 0, 13, 0, 8), side * 34, s, 0));
        parts.push(kit.placed(kit.box(4.4, 2.4, 0.6, 0xfefce8, 0, 26.5, 0), side * 34, s, 0));
      });
    });
    kit.addMerged(parts, vc);
  }
})();
