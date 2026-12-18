/* USA — Metro City. Loaded only when this location is chosen.
 *
 * A downtown canyon of glass towers, art-deco stone and brick mid-rises with
 * shop fronts, tree-lined sidewalks full of street furniture, a red suspension
 * bridge over the bay, a tiled harbour tunnel and a floodlit stadium finale.
 * All textures are drawn on canvases (cached for the page lifetime); layout
 * only ever uses kit.rand so every race with the same seed is identical.
 */
(function () {
  "use strict";

  // ------------------------------------------------------------------
  // Canvas helpers (textures use their OWN seeded rng, never kit.rand, so a
  // cached texture can't change the layout of a later race).
  // ------------------------------------------------------------------
  function rngOf(k) {
    return SceneryKit.rng(SceneryKit.hashStr(k));
  }
  function fr(g, c, x, y, w, h) {
    g.fillStyle = c;
    g.fillRect(x, y, w, h);
  }
  function clamp(v, a, b) {
    return v < a ? a : v > b ? b : v;
  }
  function fit(g, text, font, px, maxW) {
    g.font = font.replace("#", px + "px");
    while (px > 8 && g.measureText(text).width > maxW) {
      px -= 1;
      g.font = font.replace("#", px + "px");
    }
  }

  // ------------------------------------------------------------------
  // Facade textures
  // ------------------------------------------------------------------
  /* Glass curtain wall. One tile = 4 bays x 4 floors (12 m x 15.2 m). */
  function glassMat(kit, key, o) {
    const tex = kit.canvasTexture("usa:glass:" + key, 512, 512, function (g, w, h) {
      const r = rngOf("glass:" + key);
      fr(g, o.wall, 0, 0, w, h);
      const B = 4, bw = w / B, fh = h / B;
      for (let f = 0; f < B; f++) {
        for (let b = 0; b < B; b++) {
          const x = b * bw, y = f * fh;
          const sp = g.createLinearGradient(0, y + fh - 30, 0, y + fh);
          sp.addColorStop(0, o.spand);
          sp.addColorStop(1, o.wall);
          g.fillStyle = sp;
          g.fillRect(x, y + fh - 30, bw, 30);
          const gx = x + 4, gy = y + 6, gw = bw - 8, gh = fh - 38;
          const gr = g.createLinearGradient(0, gy, 0, gy + gh);
          gr.addColorStop(0, o.sky);
          gr.addColorStop(0.5, o.glass);
          gr.addColorStop(1, o.deep);
          g.fillStyle = gr;
          g.fillRect(gx, gy, gw, gh);
          const v = r();
          fr(g, v < 0.5 ? "rgba(0,20,40," + (r() * 0.24).toFixed(2) + ")" : "rgba(255,255,255," + (r() * 0.12).toFixed(2) + ")", gx, gy, gw, gh);
          // reflected sky streak
          g.save();
          g.beginPath();
          g.rect(gx, gy, gw, gh);
          g.clip();
          g.fillStyle = "rgba(255,255,255,0.15)";
          const k = r() * gw * 0.7;
          g.beginPath();
          g.moveTo(gx + k, gy + gh);
          g.lineTo(gx + k + 22, gy + gh);
          g.lineTo(gx + k + 22 + gh * 0.6, gy);
          g.lineTo(gx + k + gh * 0.6, gy);
          g.closePath();
          g.fill();
          g.restore();
          const q = r();
          if (q < 0.2) {
            const bh = gh * (0.25 + r() * 0.65);
            fr(g, "rgba(238,232,216," + (0.55 + r() * 0.3).toFixed(2) + ")", gx, gy, gw, bh);
            for (let yy = gy + 3; yy < gy + bh; yy += 4) fr(g, "rgba(110,100,85,0.35)", gx, yy, gw, 1);
          } else if (q < 0.27) {
            fr(g, "rgba(255,216,150,0.5)", gx, gy, gw, gh);
          }
        }
      }
      // mullions + floor slabs
      for (let b = 0; b <= B; b++) {
        fr(g, o.frame, b * bw - 2, 0, 4, h);
        fr(g, "rgba(255,255,255,0.18)", b * bw + 2, 0, 1, h);
      }
      for (let f = 0; f <= B; f++) {
        fr(g, o.frame, 0, f * fh - 2, w, 6);
        fr(g, "rgba(255,255,255,0.14)", 0, f * fh + 4, w, 1);
      }
      if (o.fin) {
        for (let b = 0; b <= B; b++) {
          fr(g, o.fin, b * bw - 6, 0, 12, h);
          fr(g, "rgba(0,0,0,0.3)", b * bw + 6, 0, 3, h);
          fr(g, "rgba(255,255,255,0.25)", b * bw - 6, 0, 2, h);
        }
      }
    });
    return kit.lambert("usa:glass:" + key, { map: tex });
  }

  function drawSash(g, x, y, w, h, o, r) {
    fr(g, o.trim, x - 6, y - 10, w + 12, 8);
    fr(g, "rgba(0,0,0,0.22)", x - 6, y - 2, w + 12, 3);
    fr(g, "rgba(0,0,0,0.45)", x - 2, y - 2, w + 4, h + 4);
    fr(g, o.sash, x, y, w, h);
    const gr = g.createLinearGradient(0, y + 3, 0, y + h - 3);
    gr.addColorStop(0, "#32475c");
    gr.addColorStop(0.45, "#16212d");
    gr.addColorStop(1, "#0c1219");
    g.fillStyle = gr;
    g.fillRect(x + 3, y + 3, w - 6, h - 6);
    const q = r();
    if (q < 0.28) {
      const ch = (h - 6) * (0.3 + r() * 0.6);
      fr(g, "rgba(232,224,200," + (0.55 + r() * 0.3).toFixed(2) + ")", x + 3, y + 3, w - 6, ch);
    } else if (q < 0.38) {
      fr(g, "rgba(255,210,140,0.45)", x + 3, y + 3, w - 6, h - 6);
    } else if (q < 0.48) {
      fr(g, "#9aa1a8", x + 6, y + h * 0.55, w - 12, h * 0.4); // window AC unit
      fr(g, "#6d747b", x + 6, y + h * 0.55, w - 12, 3);
    }
    fr(g, "rgba(255,255,255,0.12)", x + 3, y + 3, w - 6, (h - 6) * 0.3);
    fr(g, o.sash, x + 3, y + h / 2 - 2, w - 6, 4); // meeting rail
    fr(g, o.sash, x + w / 2 - 2, y + 3, 4, h - 6);
    fr(g, o.trim, x - 6, y + h, w + 12, 6);
    fr(g, "rgba(0,0,0,0.28)", x - 4, y + h + 6, w + 8, 4);
  }

  /* Punched-window brick or stone wall. One tile = 3 bays x 2 floors (9 m x 6.8 m). */
  function punchedMat(kit, key, o) {
    const tex = kit.canvasTexture("usa:punched:" + key, 384, 256, function (g, w, h) {
      const r = rngOf("punched:" + key);
      fr(g, o.wall, 0, 0, w, h);
      if (o.brick) {
        for (let y = 0; y < h; y += 6) {
          for (let x = (y / 6) % 2 ? 0 : -8; x < w; x += 16) {
            const q = r();
            fr(g, q < 0.5 ? "rgba(0,0,0," + (r() * 0.13).toFixed(2) + ")" : "rgba(255,225,200," + (r() * 0.1).toFixed(2) + ")", x + 1, y + 1, 14, 4);
          }
          fr(g, "rgba(225,215,195,0.22)", 0, y + 5, w, 1);
        }
      } else {
        for (let y = 0; y < h; y += 14) {
          fr(g, "rgba(0,0,0,0.10)", 0, y + 13, w, 1);
          for (let x = (y / 14) % 2 ? 0 : 20; x < w; x += 40) fr(g, "rgba(0,0,0,0.07)", x, y, 1, 14);
          fr(g, "rgba(255,255,255," + (r() * 0.07).toFixed(2) + ")", r() * w, y, 40, 13);
        }
      }
      for (let f = 0; f < 2; f++) {
        for (let b = 0; b < 3; b++) {
          if (o.stone) drawSash(g, b * 128 + 38, f * 128 + 20, 52, 78, o, r);
          else drawSash(g, b * 128 + 34, f * 128 + 24, 60, 72, o, r);
        }
        // belt course
        fr(g, o.trim, 0, f * 128 + 118, w, 5);
        fr(g, "rgba(0,0,0,0.25)", 0, f * 128 + 123, w, 3);
        fr(g, "rgba(255,255,255,0.18)", 0, f * 128 + 118, w, 1);
      }
      if (o.pilaster) {
        for (let b = 0; b <= 3; b++) {
          const px = b * 128 - 8;
          fr(g, o.trim, px, 0, 16, h);
          fr(g, "rgba(0,0,0,0.25)", px + 16, 0, 4, h);
          fr(g, "rgba(255,255,255,0.22)", px, 0, 2, h);
        }
      }
      if (o.escape) {
        const dark = "#1c2026";
        [1].forEach(function (b) {
          const x0 = b * 128 + 4, x1 = b * 128 + 124;
          for (let f = 0; f < 2; f++) {
            const py = f * 128 + 104;
            fr(g, dark, x0, py, x1 - x0, 4);
            fr(g, "rgba(0,0,0,0.3)", x0, py + 4, x1 - x0, 3);
            fr(g, dark, x0, py - 30, x1 - x0, 2);
            for (let x = x0 + 2; x < x1; x += 7) fr(g, dark, x, py - 30, 1.5, 30);
            // ladder to the platform below (drawn twice so the tile repeats)
            [0, -256].forEach(function (off) {
              g.strokeStyle = dark;
              g.lineWidth = 2;
              g.beginPath();
              g.moveTo(x0 + 8, py + 4 + off);
              g.lineTo(x0 + 34, py + 128 + off);
              g.moveTo(x0 + 18, py + 4 + off);
              g.lineTo(x0 + 44, py + 128 + off);
              g.stroke();
              g.lineWidth = 1;
              g.beginPath();
              for (let t = 0.1; t < 1; t += 0.12) {
                g.moveTo(x0 + 8 + 26 * t, py + 4 + 124 * t + off);
                g.lineTo(x0 + 18 + 26 * t, py + 4 + 124 * t + off);
              }
              g.stroke();
            });
          }
        });
      }
    });
    return kit.lambert("usa:punched:" + key, { map: tex });
  }

  /* Double-height tower lobby: 12 m wide x 7.6 m tall. */
  function lobbyMat(kit, key, o) {
    const tex = kit.canvasTexture("usa:lobby:" + key, 512, 320, function (g, w, h) {
      const r = rngOf("lobby:" + key);
      fr(g, o.wall, 0, 0, w, h);
      for (let i = 0; i < 700; i++) fr(g, "rgba(255,255,255," + (r() * 0.07).toFixed(2) + ")", r() * w, r() * h, 3, 2);
      fr(g, o.base, 0, h - 34, w, 34);
      fr(g, "rgba(255,255,255,0.2)", 0, h - 35, w, 2);
      const gy = 64, gh = h - 34 - 64;
      for (let b = 0; b < 3; b++) {
        const gx = b * 170 + 8, gw = 154;
        const gr = g.createLinearGradient(0, gy, 0, gy + gh);
        gr.addColorStop(0, o.glass1);
        gr.addColorStop(1, o.glass2);
        g.fillStyle = gr;
        g.fillRect(gx, gy, gw, gh);
        // interior: columns + ceiling downlights
        fr(g, "rgba(30,34,40,0.55)", gx + 22 + r() * 20, gy + 20, 10, gh - 20);
        fr(g, "rgba(30,34,40,0.55)", gx + 100 + r() * 20, gy + 20, 10, gh - 20);
        for (let k = 0; k < 6; k++) fr(g, "rgba(255,236,190,0.85)", gx + 12 + k * 24, gy + 8, 8, 4);
        fr(g, "rgba(255,255,255,0.12)", gx, gy, gw, gh * 0.4);
        g.save();
        g.beginPath();
        g.rect(gx, gy, gw, gh);
        g.clip();
        g.fillStyle = "rgba(255,255,255,0.13)";
        g.beginPath();
        g.moveTo(gx + 20, gy + gh);
        g.lineTo(gx + 60, gy + gh);
        g.lineTo(gx + 130, gy);
        g.lineTo(gx + 90, gy);
        g.fill();
        g.restore();
        fr(g, o.frame, gx - 3, gy - 3, gw + 6, 4);
        fr(g, o.frame, gx + gw / 2 - 2, gy, 4, gh);
        fr(g, o.frame, gx - 3, gy + gh * 0.28, gw + 6, 3);
      }
      for (let b = 0; b <= 3; b++) fr(g, o.frame, b * 170 + 3, gy - 3, 6, gh + 3);
      // doors in the middle bay
      const dx = 170 + 30;
      fr(g, "rgba(10,14,20,0.55)", dx, gy + gh * 0.28 + 3, 94, gh * 0.72);
      fr(g, o.frame, dx - 3, gy + gh * 0.28 + 3, 100, 3);
      fr(g, o.frame, dx + 46, gy + gh * 0.28 + 3, 4, gh * 0.72);
      fr(g, "#f1d48a", dx + 36, gy + gh * 0.62, 3, 22);
      fr(g, "#f1d48a", dx + 58, gy + gh * 0.62, 3, 22);
      // fascia + wall lamps
      fr(g, "rgba(0,0,0,0.25)", 0, 52, w, 5);
      for (let k = 0; k < 4; k++) {
        fr(g, "#fff1c4", 40 + k * 140, 24, 6, 14);
        fr(g, "rgba(255,241,196,0.25)", 30 + k * 140, 16, 26, 30);
      }
    });
    return kit.lambert("usa:lobby:" + key, { map: tex });
  }

  /* Street-level shops: 4 x 3 atlas of 256 px slots, each 4.5 m wide. */
  const SHOPS = [
    { t: "DELI", band: "#14532d", fg: "#fde68a", aw: ["#15803d", "#f8fafc"], goods: ["#ef4444", "#facc15", "#22c55e", "#f97316"] },
    { t: "PIZZA", band: "#7f1d1d", fg: "#fef3c7", aw: ["#dc2626", "#fff7ed"], goods: ["#f59e0b", "#dc2626", "#fde68a"] },
    { t: "COFFEE", band: "#3b2a20", fg: "#fcd9b6", aw: null, goods: ["#78350f", "#d6b48a", "#fef3c7"], neon: "#fb923c" },
    { t: "BANK", band: "#1e293b", fg: "#fbbf24", aw: null, columns: true, goods: ["#475569"] },
    { t: "PHARMACY", band: "#f1f5f9", fg: "#0f766e", aw: null, cross: true, goods: ["#38bdf8", "#f8fafc", "#a7f3d0"] },
    { t: "BARBER", band: "#1e3a8a", fg: "#f8fafc", aw: ["#1d4ed8", "#f8fafc"], pole: true, goods: ["#94a3b8"] },
    { t: "DINER", band: "#0f172a", fg: "#fca5a5", aw: null, chrome: true, goods: ["#fecaca", "#e2e8f0"], neon: "#f43f5e" },
    { t: "BOOKS", band: "#4a2c17", fg: "#fde68a", aw: ["#7c2d12", "#fde68a"], goods: ["#b91c1c", "#1d4ed8", "#15803d", "#a16207"] },
    { t: "LAUNDRY", band: "#0e7490", fg: "#ecfeff", aw: null, goods: ["#e0f2fe", "#bae6fd"], neon: "#22d3ee" },
    { t: "SNEAKERS", band: "#111827", fg: "#a3e635", aw: null, goods: ["#ef4444", "#3b82f6", "#f8fafc", "#facc15"], neon: "#a3e635" },
    { t: "", door: true },
    { t: "", door: true, alt: true },
  ];
  function drawShop(g, sx, sy, S, r) {
    const W = 256;
    if (S.door) {
      fr(g, S.alt ? "#6e4a36" : "#8a3b2c", sx, sy, W, W);
      for (let y = 0; y < W; y += 6) {
        for (let x = (y / 6) % 2 ? 0 : -8; x < W; x += 16) {
          fr(g, r() < 0.5 ? "rgba(0,0,0," + (r() * 0.14).toFixed(2) + ")" : "rgba(255,225,200," + (r() * 0.1).toFixed(2) + ")", sx + x + 1, sy + y + 1, 14, 4);
        }
        fr(g, "rgba(225,215,195,0.2)", sx, sy + y + 5, W, 1);
      }
      fr(g, "#d8d1c2", sx, sy + 214, W, 42); // stone base
      fr(g, "rgba(0,0,0,0.25)", sx, sy + 214, W, 3);
      // two barred windows
      [26, 168].forEach(function (wx) {
        fr(g, "#e5dfd0", sx + wx - 5, sy + 96, 70, 4);
        fr(g, "#1a232d", sx + wx, sy + 100, 60, 82);
        fr(g, "rgba(255,255,255,0.14)", sx + wx, sy + 100, 60, 24);
        for (let x = 6; x < 60; x += 9) fr(g, "#0b0f14", sx + wx + x, sy + 100, 2, 82);
        fr(g, "#e5dfd0", sx + wx - 6, sy + 182, 72, 6);
      });
      // doorway with fanlight and steps
      fr(g, "#e5dfd0", sx + 96, sy + 70, 64, 150);
      fr(g, S.alt ? "#14532d" : "#1e3a5f", sx + 104, sy + 100, 48, 116);
      fr(g, "#0f172a", sx + 108, sy + 108, 18, 40);
      fr(g, "#0f172a", sx + 130, sy + 108, 18, 40);
      fr(g, "#f1d48a", sx + 124, sy + 160, 3, 12);
      g.fillStyle = "#1c2a3c";
      g.beginPath();
      g.arc(sx + 128, sy + 98, 24, Math.PI, 0);
      g.fill();
      fr(g, "rgba(255,255,255,0.3)", sx + 110, sy + 84, 36, 3);
      fr(g, "#b9b2a2", sx + 86, sy + 216, 84, 14);
      fr(g, "#a39c8c", sx + 80, sy + 230, 96, 14);
      return;
    }
    // pier + wall
    fr(g, "#3a3f47", sx, sy, W, W);
    fr(g, "#262a30", sx, sy, 8, W);
    fr(g, "#262a30", sx + W - 8, sy, 8, W);
    // sign band
    fr(g, S.band, sx + 8, sy + 16, W - 16, 52);
    fr(g, "rgba(255,255,255,0.18)", sx + 8, sy + 16, W - 16, 3);
    fr(g, "rgba(0,0,0,0.35)", sx + 8, sy + 65, W - 16, 3);
    g.textAlign = "center";
    g.textBaseline = "middle";
    fit(g, S.t, "bold #px Arial, sans-serif", 38, W - 44);
    g.fillStyle = "rgba(0,0,0,0.4)";
    g.fillText(S.t, sx + W / 2 + 2, sy + 44);
    g.fillStyle = S.fg;
    g.fillText(S.t, sx + W / 2, sy + 42);
    if (S.cross) {
      fr(g, "#16a34a", sx + 20, sy + 30, 22, 8);
      fr(g, "#16a34a", sx + 27, sy + 23, 8, 22);
    }
    if (S.pole) {
      fr(g, "#f8fafc", sx + 22, sy + 96, 10, 60);
      for (let y = 100; y < 156; y += 12) fr(g, y % 24 ? "#dc2626" : "#1d4ed8", sx + 22, sy + y, 10, 6);
    }
    // awning
    if (S.aw) {
      for (let x = 0; x < W - 8; x += 18) {
        fr(g, S.aw[(x / 18) % 2 ? 1 : 0], sx + 4 + x, sy + 70, 18, 34);
        g.fillStyle = S.aw[(x / 18) % 2 ? 1 : 0];
        g.beginPath();
        g.arc(sx + 13 + x, sy + 104, 9, 0, Math.PI);
        g.fill();
      }
      fr(g, "rgba(0,0,0,0.22)", sx + 4, sy + 92, W - 8, 12);
    } else {
      fr(g, "#1b1f24", sx + 8, sy + 72, W - 16, 6);
      if (S.neon) {
        fr(g, S.neon, sx + 30, sy + 84, 54, 6);
        fr(g, "rgba(255,255,255,0.35)", sx + 30, sy + 84, 54, 2);
      }
    }
    // window + door
    const wy = 112, wh = 98;
    fr(g, "#c9ccd1", sx + 14, sy + wy - 4, W - 28, wh + 8);
    const gr = g.createLinearGradient(0, sy + wy, 0, sy + wy + wh);
    gr.addColorStop(0, "#e9dcc0");
    gr.addColorStop(1, "#7f6f55");
    g.fillStyle = gr;
    g.fillRect(sx + 18, sy + wy, W - 36, wh);
    for (let k = 0; k < 3; k++) {
      const yy = sy + wy + 22 + k * 26;
      fr(g, "rgba(60,45,30,0.55)", sx + 18, yy + 10, 150, 3);
      const cols = S.goods;
      for (let x = sx + 24; x < sx + 160; x += 12) {
        if (r() < 0.8) fr(g, cols[Math.floor(r() * cols.length)], x, yy - 6 + (r() * 4 | 0), 8, 14);
      }
    }
    if (S.columns) {
      for (let x = 30; x < 160; x += 34) fr(g, "#d6d3d1", sx + x, sy + wy, 8, wh);
    }
    if (S.chrome) {
      fr(g, "#cbd5e1", sx + 14, sy + wy + wh - 4, W - 28, 6);
      fr(g, "#dc2626", sx + 14, sy + wy - 6, W - 28, 5);
    }
    fr(g, "rgba(120,170,210,0.2)", sx + 18, sy + wy, 150, wh);
    g.fillStyle = "rgba(255,255,255,0.22)";
    g.beginPath();
    g.moveTo(sx + 34, sy + wy + wh);
    g.lineTo(sx + 70, sy + wy + wh);
    g.lineTo(sx + 120, sy + wy);
    g.lineTo(sx + 84, sy + wy);
    g.fill();
    // door
    fr(g, "#c9ccd1", sx + 178, sy + wy - 4, 58, wh + 4);
    fr(g, "#10171e", sx + 182, sy + wy + 4, 50, wh - 4);
    fr(g, "rgba(255,255,255,0.15)", sx + 182, sy + wy + 4, 50, 28);
    fr(g, "#e5e7eb", sx + 184, sy + wy + 50, 3, 22);
    fr(g, S.neon || "#ef4444", sx + 188, sy + wy + 12, 38, 12); // OPEN sign
    fr(g, "rgba(255,255,255,0.5)", sx + 191, sy + wy + 16, 32, 3);
    // stall riser
    fr(g, "#23272d", sx + 8, sy + 212, W - 16, 44);
    fr(g, "rgba(255,255,255,0.1)", sx + 8, sy + 212, W - 16, 2);
  }
  function shopAtlas(kit) {
    const tex = kit.canvasTexture("usa:shops", 1024, 768, function (g) {
      const r = rngOf("usa:shops");
      for (let i = 0; i < SHOPS.length; i++) drawShop(g, (i % 4) * 256, Math.floor(i / 4) * 256, SHOPS[i], r);
    });
    return kit.lambert("usa:shops", { map: tex });
  }

  /* Rooftop billboards: 2 x 2 atlas of 512 x 256 ads. */
  const ADS = [
    { a: "#ef4444", b: "#7f1d1d", t1: "FIZZ-UP", t2: "Ice cold. Always.", fg: "#ffffff" },
    { a: "#1d4ed8", b: "#0b1f5c", t1: "LIBERTY AIR", t2: "Fly coast to coast", fg: "#fde68a" },
    { a: "#facc15", b: "#b45309", t1: "BIG STACK", t2: "Burgers & Shakes", fg: "#7f1d1d" },
    { a: "#14b8a6", b: "#0f4c5c", t1: "METRO BANK", t2: "Your city. Your money.", fg: "#ffffff" },
  ];
  function adsMat(kit) {
    const tex = kit.canvasTexture("usa:ads", 1024, 512, function (g, w, h) {
      ADS.forEach(function (a, i) {
        const x = (i % 2) * 512, y = Math.floor(i / 2) * 256;
        const gr = g.createLinearGradient(x, y, x + 512, y + 256);
        gr.addColorStop(0, a.a);
        gr.addColorStop(1, a.b);
        g.fillStyle = gr;
        g.fillRect(x, y, 512, 256);
        fr(g, "rgba(255,255,255,0.12)", x, y, 512, 60);
        g.textAlign = "center";
        g.textBaseline = "middle";
        fit(g, a.t1, "900 #px Arial, sans-serif", 78, 460);
        g.fillStyle = "rgba(0,0,0,0.35)";
        g.fillText(a.t1, x + 258, y + 108);
        g.fillStyle = a.fg;
        g.fillText(a.t1, x + 256, y + 105);
        fit(g, a.t2, "bold #px Arial, sans-serif", 34, 440);
        g.fillStyle = a.fg;
        g.fillText(a.t2, x + 256, y + 180);
        g.strokeStyle = "rgba(255,255,255,0.7)";
        g.lineWidth = 6;
        g.strokeRect(x + 8, y + 8, 496, 240);
      });
    });
    return kit.lambert("usa:ads", { map: tex });
  }

  /* Pavement textures (tile sizes noted at the call sites). */
  function sidewalkMat(kit) {
    const tex = kit.canvasTexture("usa:walk", 512, 512, function (g, w, h) {
      const r = rngOf("usa:walk");
      fr(g, "#b3b5b7", 0, 0, w, h);
      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          fr(g, "rgba(" + (r() < 0.5 ? "0,0,0," : "255,255,255,") + (r() * 0.07).toFixed(3) + ")", sx * 128, sy * 128, 128, 128);
        }
      }
      for (let i = 0; i < 3500; i++) fr(g, r() < 0.5 ? "rgba(0,0,0,0.07)" : "rgba(255,255,255,0.08)", r() * w, r() * h, 2, 2);
      for (let i = 0; i < 14; i++) {
        g.fillStyle = "rgba(60,55,50," + (0.05 + r() * 0.07).toFixed(2) + ")";
        g.beginPath();
        g.ellipse(r() * w, r() * h, 6 + r() * 16, 4 + r() * 10, r() * 3, 0, 7);
        g.fill();
      }
      for (let i = 0; i < 26; i++) fr(g, "rgba(80,72,66,0.55)", r() * w, r() * h, 3, 3); // gum
      for (let k = 0; k <= 4; k++) {
        fr(g, "rgba(70,72,76,0.8)", k * 128 - 1, 0, 2, h);
        fr(g, "rgba(70,72,76,0.8)", 0, k * 128 - 1, w, 2);
        fr(g, "rgba(255,255,255,0.35)", k * 128 + 1, 0, 1, h);
        fr(g, "rgba(255,255,255,0.35)", 0, k * 128 + 1, w, 1);
      }
      g.strokeStyle = "rgba(60,60,62,0.5)";
      g.lineWidth = 1;
      for (let i = 0; i < 6; i++) {
        let x = r() * w, y = r() * h;
        g.beginPath();
        g.moveTo(x, y);
        for (let k = 0; k < 5; k++) g.lineTo((x += (r() - 0.5) * 30), (y += (r() - 0.3) * 24));
        g.stroke();
      }
    });
    return kit.lambert("usa:walk", { map: tex });
  }
  function plazaMat(kit) {
    const tex = kit.canvasTexture("usa:plaza", 512, 512, function (g, w, h) {
      const r = rngOf("usa:plaza");
      fr(g, "#9b9d9d", 0, 0, w, h);
      for (let sy = 0; sy < 8; sy++) {
        for (let sx = 0; sx < 8; sx++) {
          fr(g, "rgba(" + (r() < 0.5 ? "0,0,0," : "255,255,255,") + (r() * 0.06).toFixed(3) + ")", sx * 64, sy * 64, 64, 64);
        }
      }
      // asphalt lot with parking bays
      fr(g, "#4a4e54", 24, 40, 260, 170);
      for (let i = 0; i < 1800; i++) fr(g, r() < 0.5 ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.07)", 24 + r() * 260, 40 + r() * 170, 2, 2);
      for (let x = 40; x < 280; x += 30) fr(g, "rgba(240,240,230,0.85)", x, 64, 3, 54);
      for (let x = 40; x < 280; x += 30) fr(g, "rgba(240,240,230,0.85)", x, 140, 3, 54);
      fr(g, "rgba(240,200,40,0.8)", 24, 126, 260, 3);
      for (let i = 0; i < 6; i++) {
        g.fillStyle = "rgba(20,20,22,0.25)";
        g.beginPath();
        g.ellipse(50 + r() * 220, 60 + r() * 140, 6, 12, 0, 0, 7);
        g.fill();
      }
      // concrete paving joints
      for (let k = 0; k <= 8; k++) {
        fr(g, "rgba(60,62,66,0.45)", k * 64, 0, 2, h);
        fr(g, "rgba(60,62,66,0.45)", 0, k * 64, w, 2);
      }
      for (let i = 0; i < 3000; i++) fr(g, r() < 0.5 ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.07)", r() * w, r() * h, 2, 2);
      // manhole
      [[400, 120], [150, 380]].forEach(function (m) {
        g.fillStyle = "#3a3d42";
        g.beginPath();
        g.arc(m[0], m[1], 12, 0, 7);
        g.fill();
        g.strokeStyle = "#202226";
        g.lineWidth = 2;
        g.stroke();
      });
    });
    return kit.lambert("usa:plaza", { map: tex });
  }
  function lawnMat(kit) {
    const tex = kit.canvasTexture("usa:lawn", 256, 256, function (g, w, h) {
      const r = rngOf("usa:lawn");
      fr(g, "#4f8a3a", 0, 0, w, h);
      for (let i = 0; i < 3000; i++) fr(g, ["#3f7a2c", "#62a048", "#5a9640", "#356b25"][(r() * 4) | 0], r() * w, r() * h, 2, 3);
      for (let i = 0; i < 40; i++) fr(g, ["#f8fafc", "#fde047", "#f9a8d4"][(r() * 3) | 0], r() * w, r() * h, 2, 2);
    });
    return kit.lambert("usa:lawn", { map: tex });
  }

  function flagMat(kit) {
    const tex = kit.canvasTexture("usa:flag", 190, 100, function (g, w, h) {
      for (let i = 0; i < 13; i++) fr(g, i % 2 ? "#f8fafc" : "#b91c1c", 0, (i * h) / 13, w, h / 13 + 1);
      fr(g, "#1e3a8a", 0, 0, w * 0.4, (h * 7) / 13);
      for (let y = 0; y < 5; y++) for (let x = 0; x < 6; x++) fr(g, "#f8fafc", 6 + x * 12, 6 + y * 11, 3, 3);
    }, { repeat: false });
    return kit.lambert("usa:flag", { map: tex, side: THREE.DoubleSide });
  }

  /* Gradient vertex colours by height (cheap shaded foliage). */
  function shade(geo, top, bot, y0, y1) {
    const p = geo.attributes.position, n = p.count, arr = new Float32Array(n * 3);
    const ct = new THREE.Color(top), cb = new THREE.Color(bot), c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      c.copy(cb).lerp(ct, clamp((p.getY(i) - y0) / (y1 - y0), 0, 1));
      arr[i * 3] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(arr, 3));
    return geo;
  }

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
      const rand = kit.rand;
      const L = kit.trackLength;
      const vc = kit.vcMat("usa");

      // ---------------- materials ----------------
      const GLASS = [
        { mat: glassMat(kit, "blue", { wall: "#1f2f44", frame: "#c9d3dd", spand: "#2c4562", sky: "#a9cdeb", glass: "#4a7cae", deep: "#243f61" }), cw: 12, fh: 15.2 },
        { mat: glassMat(kit, "teal", { wall: "#1c3b3c", frame: "#b9cfcd", spand: "#285251", sky: "#a6dcd4", glass: "#3f8e8a", deep: "#1b4a4a" }), cw: 12, fh: 15.2 },
        { mat: glassMat(kit, "silver", { wall: "#56606b", frame: "#e5e9ee", spand: "#6b7785", sky: "#e1edf7", glass: "#97b2c9", deep: "#5d7791", fin: "#d3d8de" }), cw: 12, fh: 15.2 },
        { mat: glassMat(kit, "bronze", { wall: "#3b3128", frame: "#a98a5a", spand: "#4e4034", sky: "#e6d7b5", glass: "#8a7655", deep: "#4a3d2c" }), cw: 12, fh: 15.2 },
      ];
      const BRICK = [
        { mat: punchedMat(kit, "red", { wall: "#8e3c2d", brick: true, trim: "#d8d0c0", sash: "#ebe5d8" }), cw: 9, fh: 6.8 },
        { mat: punchedMat(kit, "redfe", { wall: "#8a3a2c", brick: true, trim: "#d8d0c0", sash: "#ebe5d8", escape: true }), cw: 9, fh: 6.8 },
        { mat: punchedMat(kit, "brown", { wall: "#6c4733", brick: true, trim: "#e0d8c8", sash: "#f0eadc" }), cw: 9, fh: 6.8 },
        { mat: punchedMat(kit, "brownfe", { wall: "#684430", brick: true, trim: "#e0d8c8", sash: "#f0eadc", escape: true }), cw: 9, fh: 6.8 },
        { mat: punchedMat(kit, "tan", { wall: "#b89c74", brick: true, trim: "#efe6d2", sash: "#ffffff" }), cw: 9, fh: 6.8 },
      ];
      const STONE = { mat: punchedMat(kit, "stone", { wall: "#cbbd9f", stone: true, pilaster: true, trim: "#efe8d8", sash: "#5a4a36" }), cw: 9, fh: 6.8 };
      const lobbyDark = lobbyMat(kit, "dark", { wall: "#2b2f36", base: "#17191d", glass1: "#7ea6c8", glass2: "#27394d", frame: "#b79a62" });
      const lobbyStone = lobbyMat(kit, "stone", { wall: "#cbbd9f", base: "#8d8068", glass1: "#a9c3d6", glass2: "#3a4a5a", frame: "#7a5a2e" });
      const shopMat = shopAtlas(kit);
      const adMat = adsMat(kit);
      const flagM = flagMat(kit);
      const roofDark = kit.colorMat(0x3f444b);
      const roofGravel = kit.colorMat(0x6b6f74);
      const parapetMat = kit.colorMat(0x8b8f94);

      // ---------------- chunked collectors (merged per 160 m so they cull) ----------------
      const CH = 160;
      function collector(mat) {
        const m = {};
        return {
          add: function (geo, s) {
            const k = Math.floor(s / CH);
            (m[k] || (m[k] = [])).push(geo);
          },
          flush: function () {
            Object.keys(m).forEach(function (k) {
              kit.addMerged(m[k], mat);
            });
          },
        };
      }
      const detail = collector(vc);
      const shopsC = collector(shopMat);
      const lobbyDarkC = collector(lobbyDark);
      const lobbyStoneC = collector(lobbyStone);
      const adsC = collector(adMat);
      const flagsC = collector(flagM);
      const lampGlow = kit.lambert("usa:glow", { color: 0xfff2c0, emissive: 0xfff2c0 });

      function quadUV(w, h, u0, v0, u1, v1) {
        const g = new T.PlaneGeometry(w, h);
        const uv = g.attributes.uv;
        uv.setXY(0, u0, v1);
        uv.setXY(1, u1, v1);
        uv.setXY(2, u0, v0);
        uv.setXY(3, u1, v0);
        return g;
      }

      // ---------------- zones, parks ----------------
      const downtownEnd = z.bridgeStart - 40;
      const hillMargin = Math.min(70, Math.max(0, z.tunnelStart - z.bridgeEnd - 8));
      const parks = [];
      (function () {
        let s = 260 + rand() * 120;
        while (s < downtownEnd - 160) {
          const len = 36 + rand() * 20;
          const sd = rand() < 0.5 ? -1 : 1;
          parks.push({ a: s, b: s + len, side: sd });
          if (rand() < 0.35) parks.push({ a: s + 4, b: s + len - 4, side: -sd });
          s += 330 + rand() * 260;
        }
      })();
      function parkAt(s, side) {
        for (let i = 0; i < parks.length; i++) if (parks[i].side === side && s >= parks[i].a - 2 && s <= parks[i].b + 2) return parks[i];
        return null;
      }

      // ---------------- ground: pavement overlays ----------------
      const walkM = sidewalkMat(kit);
      const plazaM = plazaMat(kit);
      const lawnM = lawnMat(kit);
      function ribbonPieces(a, b, maxLen, fn) {
        const n = Math.max(1, Math.ceil((b - a) / maxLen));
        for (let i = 0; i < n; i++) fn(a + ((b - a) * i) / n, a + ((b - a) * (i + 1)) / n);
      }
      // concrete slabs over the whole sidewalk (all zones)
      [-1, 1].forEach(function (side) {
        ribbonPieces(kit.sStart, kit.sEnd, 180, function (a, b) {
          kit.root.add(new T.Mesh(kit.ribbon(a, b, 6, 7.2, side * 11.8, 0.03, 7.2), walkM));
        });
      });
      // urban ground (alleys, lots, plazas) behind the sidewalk; parks keep the grass
      const openSpans = [[kit.sStart, z.bridgeStart], [z.bridgeEnd, z.tunnelStart - hillMargin], [z.tunnelEnd + hillMargin, z.stadiumStart - 10], [L + 60, kit.sEnd]];
      [-1, 1].forEach(function (side) {
        openSpans.forEach(function (sp) {
          if (sp[1] - sp[0] < 8) return;
          let cuts = [sp[0]];
          parks.forEach(function (p) {
            if (p.side === side && p.b > sp[0] && p.a < sp[1]) {
              cuts.push(Math.max(sp[0], p.a), Math.min(sp[1], p.b));
            }
          });
          cuts.push(sp[1]);
          for (let i = 0; i < cuts.length; i += 2) {
            if (cuts[i + 1] - cuts[i] < 4) continue;
            ribbonPieces(cuts[i], cuts[i + 1], 150, function (a, b) {
              kit.root.add(new T.Mesh(kit.ribbon(a, b, 10, 58, side * (15.2 + 29), -0.01, 32), plazaM));
            });
          }
        });
      });
      // park lawns get a slightly lighter, flower-flecked grass patch
      parks.forEach(function (p) {
        kit.root.add(new T.Mesh(kit.ribbon(p.a, p.b, 6, 30, p.side * 31, -0.1, 16), lawnM));
      });

      // ---------------- buildings ----------------
      const FACE = 17.4;
      function pickF(list) {
        return list[Math.floor(rand() * list.length)];
      }

      /* A box section of a building, centred at local (ox, oz), base at oy. */
      function section(F, dC, wC, hC, ox, oz, oy, roof, parapet) {
        const d = dC * F.cw, w = wC * F.cw, h = hC * F.fh;
        const g = kit.building({ w: w, d: d, h: h, facade: F.mat, roof: roof || roofDark, cellW: F.cw, floorH: F.fh, parapet: parapet || 0, parapetMat: parapetMat });
        g.position.set(ox, oy, oz);
        return { g: g, w: w, d: d, h: h, ox: ox, oz: oz, oy: oy };
      }

      /* Rooftop clutter (local coords, top of the building at y). */
      function roofStuff(out, w, d, y, tall) {
        const n = tall ? 3 : 2 + Math.floor(rand() * 3);
        for (let i = 0; i < n; i++) {
          const x = (rand() - 0.5) * (w - 5), zz = (rand() - 0.5) * (d - 5);
          const k = rand();
          if (k < 0.4) {
            out.push(kit.box(2.6, 1.3, 1.8, 0xaeb3b9, x, y + 0.65, zz));
            out.push(kit.cyl(0.55, 0.55, 0.12, 0x3b4046, x - 0.5, y + 1.36, zz, 8));
            out.push(kit.box(0.5, 0.35, 1.6, 0x7c838b, x + 0.9, y + 1.45, zz));
          } else if (k < 0.65) {
            out.push(kit.box(3.2, 2.8, 3.2, 0x9ea4aa, x, y + 1.4, zz));
            out.push(kit.box(3.4, 0.25, 3.4, 0x6e747a, x, y + 2.9, zz));
          } else if (k < 0.8) {
            out.push(kit.box(2.2, 0.5, 3, 0xa8cde2, x, y + 0.25, zz));
            out.push(kit.box(2.4, 0.15, 3.2, 0x7b8188, x, y + 0.55, zz));
          } else {
            out.push(kit.cyl(0.12, 0.12, 2.4, 0x6e747a, x, y + 1.2, zz, 5));
            out.push(kit.cyl(0.3, 0.3, 0.25, 0x6e747a, x, y + 2.5, zz, 6));
            out.push(kit.cyl(0.12, 0.12, 1.8, 0x6e747a, x + 1.2, y + 0.9, zz + 0.5, 5));
          }
        }
        if (rand() < 0.5) {
          const ax = (rand() - 0.5) * (w - 6), az = (rand() - 0.5) * (d - 6), ah = 6 + rand() * 12;
          out.push(kit.cyl(0.08, 0.15, ah, 0x8f969d, ax, y + ah / 2, az, 5));
          out.push(kit.box(1.8, 0.08, 0.08, 0x8f969d, ax, y + ah * 0.7, az));
          out.push(kit.box(0.25, 0.25, 0.25, 0xff3b30, ax, y + ah + 0.1, az));
        }
      }
      function waterTank(out, x, y, zz) {
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (c) {
          out.push(kit.box(0.2, 3.2, 0.2, 0x4a3b2c, x + c[0] * 1.3, y + 1.6, zz + c[1] * 1.3));
        });
        out.push(kit.box(3.2, 0.18, 3.2, 0x4a3b2c, x, y + 3.2, zz));
        out.push(kit.cyl(1.8, 1.8, 3.4, 0x7a5a3c, x, y + 5, zz, 12));
        [4.1, 5.0, 5.9].forEach(function (yy) {
          out.push(kit.cyl(1.86, 1.86, 0.09, 0x2f2a25, x, y + yy, zz, 12));
        });
        out.push(kit.cone(2.05, 1.5, 0x4b4f55, x, y + 7.45, zz, 12));
      }

      /* Add local-space detail geometry for a building centred at (cx, sc). */
      function addDetail(list, cx, sc) {
        list.forEach(function (geo) {
          detail.add(kit.placed(geo, cx, sc, 0), sc);
        });
      }

      function crown(out, F, side, w, d, y, kind) {
        // kind: 0 penthouse + mast, 1 stepped art-deco spire, 2 flat clutter
        if (kind === 1) {
          out.push(kit.box(w * 0.7, 2.2, d * 0.7, 0xc8c2b0, 0, y + 1.1, 0));
          out.push(kit.box(w * 0.5, 3.0, d * 0.5, 0xd6d0be, 0, y + 3.7, 0));
          out.push(kit.box(w * 0.3, 3.5, d * 0.3, 0xe0dac8, 0, y + 6.9, 0));
          out.push(kit.cone(Math.min(w, d) * 0.19, 9, 0xb9bfc7, 0, y + 13.4, 0, 4));
          out.push(kit.cyl(0.07, 0.12, 12, 0xcfd4da, 0, y + 22, 0, 5));
          out.push(kit.box(0.28, 0.28, 0.28, 0xff3b30, 0, y + 28.1, 0));
        } else if (kind === 0) {
          out.push(kit.box(w * 0.55, 4.2, d * 0.5, 0x8b9199, 0, y + 2.1, 0));
          out.push(kit.box(w * 0.55 + 0.4, 0.4, d * 0.5 + 0.4, 0x6e747c, 0, y + 4.4, 0));
          for (let k = -2; k <= 2; k++) out.push(kit.box(0.2, 3, d * 0.5 + 0.06, 0x70777f, k * w * 0.1, y + 2.0, 0));
          out.push(kit.cyl(0.14, 0.24, 16, 0xa3a9b0, w * 0.15, y + 12, 0, 6));
          out.push(kit.box(2.6, 0.1, 0.1, 0xa3a9b0, w * 0.15, y + 15, 0));
          out.push(kit.box(0.3, 0.3, 0.3, 0xff3b30, w * 0.15, y + 20.2, 0));
        }
        roofStuff(out, w, d, y, kind !== 2);
      }

      /* One tower on `side` whose frontage starts at s0. Returns frontage length. */
      function tower(side, s0, row) {
        const kind = rand();
        let F = pickF(GLASS);
        let parts = [];
        let d0, cx, w0;
        const deco = kind > 0.72;
        if (deco) F = STONE;
        if (kind < 0.16 && row === 1) {
          // round glass tower
          const r = 9 + Math.floor(rand() * 4);
          const ncell = Math.round((2 * Math.PI * r) / 12);
          const hC = 4 + Math.floor(rand() * 3);
          const h = hC * 15.2;
          const geo = new T.CylinderGeometry(r, r, h, ncell * 4, 1, true);
          const uv = geo.attributes.uv;
          for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * ncell, uv.getY(i) * hC * 4);
          geo.translate(0, h / 2, 0);
          const body = new T.Mesh(geo, F.mat);
          const cap = new T.Mesh(new T.CircleGeometry(r, ncell * 4).rotateX(-Math.PI / 2).translate(0, h, 0), roofDark);
          const g = new T.Group();
          g.add(body);
          g.add(cap);
          d0 = r * 2;
          cx = side * (FACE + r);
          const sc = s0 + r;
          const o = [kit.cyl(r + 0.3, r + 0.3, 0.7, 0xcfd3d8, 0, h + 0.35, 0, ncell * 2), kit.cyl(r * 0.6, r * 0.6, 4, 0x8b9199, 0, h + 2.7, 0, 12), kit.cyl(0.12, 0.22, 14, 0xa3a9b0, 0, h + 11, 0, 5), kit.box(0.3, 0.3, 0.3, 0xff3b30, 0, h + 18.2, 0)];
          roofStuff(o, r * 1.6, r * 1.6, h, false);
          // lobby ring
          o.push(kit.box(r * 2.4, 0.4, 3, 0x30343a, -side * r, 4.4, 0));
          g.add(new T.Mesh(kit.merge(o), vc));
          kit.place(g, cx, sc, 0);
          return d0;
        }
        // box towers
        const baseD = deco ? 3 : 2 + (rand() < 0.45 ? 1 : 0);
        const baseW = deco ? 3 + (rand() < 0.5 ? 1 : 0) : 2 + (rand() < 0.4 ? 1 : 0);
        let hc0, hc1 = 0;
        const stepped = deco || rand() < 0.45;
        if (deco) {
          hc0 = 2 + Math.floor(rand() * 3);
          hc1 = 1 + Math.floor(rand() * 2);
        } else {
          hc0 = (stepped ? 3 : 4) + Math.floor(rand() * 3);
          hc1 = stepped ? 1 + Math.floor(rand() * 2) : 0;
        }
        d0 = baseD * F.cw;
        w0 = baseW * F.cw;
        cx = side * (FACE + w0 / 2);
        const sc = s0 + d0 / 2;
        const g = new T.Group();
        const sec0 = section(F, baseD, baseW, hc0, 0, 0, 0, roofDark, 0);
        g.add(sec0.g);
        let topY = sec0.h;
        let tw = w0, td = d0, toxx = 0, tozz = 0;
        if (hc1 > 0) {
          const dC = Math.max(1, baseD - 1), wC = Math.max(1, baseW - 1);
          const ox = side * (w0 - wC * F.cw) / 2;
          const oz = baseD > dC ? (rand() < 0.5 ? -1 : 1) * F.cw * 0.5 : 0;
          const s1 = section(F, dC, wC, hc1, ox, oz, topY, roofDark, 0);
          g.add(s1.g);
          topY += s1.h;
          tw = s1.w;
          td = s1.d;
          toxx = ox;
          tozz = oz;
          // setback ledge on the lower roof
          parts.push(kit.box(w0 + 0.5, 0.5, d0 + 0.5, 0xcfd3d8, 0, sec0.h + 0.0, 0));
          if (deco && hc0 + hc1 < 8 && rand() < 0.6) {
            const dC2 = Math.max(1, dC - 1), wC2 = Math.max(1, wC - 1);
            const ox2 = ox + side * (wC - wC2) * F.cw / 2;
            const s2 = section(F, dC2, wC2, 1, ox2, oz, topY, roofDark, 0);
            g.add(s2.g);
            parts.push(kit.box(s1.w + 0.4, 0.5, s1.d + 0.4, 0xcfd3d8, ox, topY, oz));
            topY += s2.h;
            tw = s2.w;
            td = s2.d;
            toxx = ox2;
          }
        }
        // crown
        const cr = [];
        crown(cr, F, side, tw, td, topY, deco ? 1 : rand() < 0.7 ? 0 : 2);
        cr.forEach(function (c) {
          c.translate(toxx, 0, tozz);
        });
        parts = parts.concat(cr);
        // coping on every roof edge
        parts.push(kit.box(tw + 0.4, 0.5, 0.5, 0xb7bcc2, toxx, topY + 0.25, tozz + td / 2));
        parts.push(kit.box(tw + 0.4, 0.5, 0.5, 0xb7bcc2, toxx, topY + 0.25, tozz - td / 2));
        parts.push(kit.box(0.5, 0.5, td, 0xb7bcc2, toxx + tw / 2, topY + 0.25, tozz));
        parts.push(kit.box(0.5, 0.5, td, 0xb7bcc2, toxx - tw / 2, topY + 0.25, tozz));
        g.add(new T.Mesh(kit.merge(parts), vc));
        kit.place(g, cx, sc, 0);
        // double-height lobby on the street face
        if (row === 1) {
          const lobH = 7.6;
          const lq = quadUV(d0, lobH, 0, 0, d0 / 12, 1);
          lq.rotateY(-side * Math.PI / 2);
          lq.translate(-side * (w0 / 2 + 0.05), lobH / 2, 0);
          (deco ? lobbyStoneC : lobbyDarkC).add(kit.placed(lq, cx, sc, 0), sc);
          const ld = [
            kit.box(1.8, 0.4, d0 * 0.45, 0x2b2f36, -side * (w0 / 2 + 0.9), 4.4, 0),
            kit.box(0.5, lobH, 0.7, 0xb7bcc2, -side * (w0 / 2 + 0.1), lobH / 2, d0 / 2 - 0.2),
            kit.box(0.5, lobH, 0.7, 0xb7bcc2, -side * (w0 / 2 + 0.1), lobH / 2, -d0 / 2 + 0.2),
            kit.box(0.9, 0.5, d0 + 0.2, 0x9ea4aa, -side * (w0 / 2 + 0.3), lobH + 0.2, 0),
            kit.cyl(0.07, 0.07, 6.5, 0xb0b5bb, -side * (w0 / 2 + 1.0), 3.9, d0 * 0.4 + 1, 5),
          ];
          if (rand() < 0.5) ld.push(kit.box(0.04, 1.1, 1.8, 0xffffff, -side * (w0 / 2 + 1.5), 6.3, d0 * 0.4 + 1.9));
          addDetail(ld, cx, sc);
          if (rand() < 0.55) flagAt(side, cx, sc, w0, d0, 6.2, d0 * 0.4 + 1);
        }
        return d0;
      }

      function flagAt(side, cx, sc, w, d, y, zz) {
        const fg = new T.PlaneGeometry(1.9, 1.0, 4, 1);
        const p = fg.attributes.position;
        for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin((p.getX(i) + 0.95) * 3.2) * 0.12);
        fg.translate(0.95, 0, 0);
        fg.rotateY(-side * Math.PI / 2);
        fg.translate(-side * (w / 2 + 1.1), y + 1.5, zz);
        flagsC.add(kit.placed(fg, cx, sc, 0), sc);
        const pole = kit.box(0.08, 0.08, 2.6, 0x3a3f46, -side * (w / 2 + 0.6), y + 1.95, zz + 0.9);
        pole.rotateX(0);
        detail.add(kit.placed(kit.box(1.4, 0.08, 0.08, 0x3a3f46, -side * (w / 2 + 0.6), y + 2.05, zz), cx, sc, 0), sc);
      }

      /* Brick / stone mid-rise with a row of shop fronts. */
      function midrise(side, s0, row) {
        const F = rand() < 0.18 ? STONE : pickF(BRICK);
        const dC = pickF([2, 2, 3, 3, 4]);
        const wC = 2 + Math.floor(rand() * 2);
        const hC = (row === 1 ? 2 : 3) + Math.floor(rand() * (row === 1 ? 4 : 4));
        const d = dC * F.cw, w = wC * F.cw, h = hC * F.fh;
        const cx = side * (FACE + w / 2), sc = s0 + d / 2;
        const g = kit.building({ w: w, d: d, h: h, facade: F.mat, roof: roofGravel, cellW: F.cw, floorH: F.fh, parapet: 0.9, parapetMat: parapetMat });
        kit.place(g, cx, sc, 0);
        const o = [];
        // cornice + quoins on the street side
        o.push(kit.box(1.0, 0.6, d + 0.9, 0xd8d0be, -side * (w / 2 + 0.25), h - 0.1, 0));
        o.push(kit.box(w + 0.9, 0.6, 1.0, 0xd8d0be, 0, h - 0.1, d / 2 + 0.2));
        o.push(kit.box(w + 0.9, 0.6, 1.0, 0xd8d0be, 0, h - 0.1, -d / 2 - 0.2));
        o.push(kit.box(0.7, h, 0.7, 0xcfc6b2, -side * (w / 2 + 0.02), h / 2, d / 2));
        o.push(kit.box(0.7, h, 0.7, 0xcfc6b2, -side * (w / 2 + 0.02), h / 2, -d / 2));
        o.push(kit.box(0.5, 0.45, d + 0.2, 0xcdc4b0, -side * (w / 2 + 0.12), 4.3, 0));
        // roof
        if (row === 1 && rand() < 0.6) waterTank(o, (rand() - 0.5) * w * 0.4, h + 0.9, (rand() - 0.5) * d * 0.4);
        roofStuff(o, w, d, h + 0.9, false);
        let bq = null;
        if (row === 1 && rand() < 0.14) bq = billboard(o, side, w, d, h + 0.9);
        // fire-escape stairs on the lower tiles are in the texture; add a canopy over doors
        addDetail(o, cx, sc);
        if (bq) adsC.add(kit.placed(bq, cx, sc, 0), sc);
        // shop fronts
        if (row === 1) {
          const slots = Math.max(2, Math.round(d / 4.5));
          const sw = d / slots;
          for (let i = 0; i < slots; i++) {
            const k = rand() < 0.14 ? 10 + (rand() < 0.5 ? 1 : 0) : Math.floor(rand() * 10);
            const col = k % 4, rw = Math.floor(k / 4);
            const q = quadUV(sw, 4.2, col / 4 + 0.003, 1 - (rw + 1) / 3 + 0.004, (col + 1) / 4 - 0.003, 1 - rw / 3 - 0.004);
            q.rotateY(-side * Math.PI / 2);
            q.translate(-side * (w / 2 + 0.04), 2.1, -d / 2 + sw * (i + 0.5));
            shopsC.add(kit.placed(q, cx, sc, 0), sc);
          }
          if (rand() < 0.3) flagAt(side, cx, sc, w, d, 4.6, (rand() - 0.5) * d * 0.5);
        }
        return d;
      }

      /* Rooftop billboard on two legs, angled toward oncoming traffic. */
      function billboard(o, side, w, d, y) {
        const bw = 12, bh = 4.6, by = y + 3.6;
        const ang = Math.atan2(-side * 0.5, -0.86);
        const bz = (rand() - 0.5) * d * 0.3;
        const k = Math.floor(rand() * 4);
        const q = quadUV(bw, bh, (k % 2) / 2 + 0.002, 1 - (Math.floor(k / 2) + 1) / 2 + 0.003, (k % 2) / 2 + 0.498, 1 - Math.floor(k / 2) / 2 - 0.003);
        q.rotateY(ang);
        q.translate(0, by, bz);
        const fr1 = kit.box(bw + 0.5, 0.35, 0.5, 0x30353b, 0, by + bh / 2 + 0.2, bz, ang);
        const fr2 = kit.box(bw + 0.5, 0.35, 0.5, 0x30353b, 0, by - bh / 2 - 0.2, bz, ang);
        o.push(fr1, fr2);
        o.push(kit.box(0.35, 3.8, 0.35, 0x4a4f56, -2.8, y + 1.9, bz));
        o.push(kit.box(0.35, 3.8, 0.35, 0x4a4f56, 2.8, y + 1.9, bz));
        o.push(kit.box(bw, bh, 0.15, 0x2a2e33, 0, by, bz, ang)); // backing
        return q;
      }

      /* Filler blocks further back: they build the skyline depth. */
      function backdrop(side, s0, row, downtown) {
        const F = pickF(GLASS);
        const dC = 2 + (rand() < 0.4 ? 1 : 0), wC = 2;
        const d = dC * F.cw, w = wC * F.cw;
        let hC;
        if (downtown) hC = row === 2 ? 5 + Math.floor(rand() * 5) : 6 + Math.floor(rand() * 7);
        else hC = row === 2 ? 2 + Math.floor(rand() * 3) : 3 + Math.floor(rand() * 5);
        const h = hC * F.fh;
        const lat = row === 2 ? 54 + rand() * 12 : 104 + rand() * 40;
        const cx = side * (lat + w / 2), sc = s0 + d / 2;
        const g = new T.Group();
        g.add(new T.Mesh(kit.wallsGeo(w, h, d, F.cw, F.fh), F.mat));
        g.add(new T.Mesh(kit.roofGeo(w, d, h), roofDark));
        kit.place(g, cx, sc, 0);
        if (rand() < 0.5) {
          const o = [kit.box(w * 0.5, 3.2, d * 0.5, 0x8b9199, 0, h + 1.6, 0)];
          if (rand() < 0.5) {
            o.push(kit.cyl(0.12, 0.2, 14, 0xa3a9b0, 0, h + 10, 0, 5));
            o.push(kit.box(0.3, 0.3, 0.3, 0xff3b30, 0, h + 17.2, 0));
          }
          addDetail(o, cx, sc);
        }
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
            s = L + 80;
            continue;
          }
          if (s > z.tunnelStart - hillMargin && s < z.tunnelEnd + hillMargin && hillMargin > 0) {
            s = z.tunnelEnd + hillMargin;
            continue;
          }
          const pk = parkAt(s, side);
          if (pk) {
            s = pk.b + 2;
            continue;
          }
          const downtown = s < downtownEnd;
          const roll = rand();
          let d;
          if (downtown && roll < 0.7) d = tower(side, s, 1);
          else d = midrise(side, s, 1);
          if (kit.zoneAt(s + d) !== "open") {
            s = s + d + 4;
            continue;
          }
          s += d + 3 + rand() * 9;
        }
        // second and third rows of towers (skyline depth)
        [2, 3].forEach(function (row) {
          let s2 = kit.sStart + 10 + rand() * 20;
          while (s2 < kit.sEnd - 30) {
            const zone = kit.zoneAt(s2);
            if (zone !== "open") {
              s2 = (zone === "bridge" ? z.bridgeEnd : zone === "tunnel" ? z.tunnelEnd : L + 80) + 20;
              continue;
            }
            if (hillMargin > 0 && s2 > z.tunnelStart - hillMargin && s2 < z.tunnelEnd + hillMargin) {
              s2 = z.tunnelEnd + hillMargin;
              continue;
            }
            const d = backdrop(side, s2, row, s2 < downtownEnd + 40);
            s2 += d + 4 + rand() * (row === 2 ? 14 : 30);
          }
        });
      });
      detail.flush();
      shopsC.flush();
      lobbyDarkC.flush();
      lobbyStoneC.flush();
      flagsC.flush();
      adsC.flush();

      // ---------------- legacy sections (kept until upgraded) ----------------
      legacy(kit, vc, z, downtownEnd);
    },
  });

  function legacy(kit, vc, z) {
    const T = kit.THREE;
    // Street furniture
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
    kit.parkedCars({ step: 120, colors: ["#facc15", "#facc15", "#0f172a", "#a8b3c1", "#f1f5f9", "#1d4ed8"], models: ["gt", "muscle", "gt", "hyper"] });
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
    kit.addMerged(bridgeParts, vc);
    tunnel(kit, vc, { wall: 0xc7c2b6, roof: 0x8f8a80, strip: 0xfff1c4, portal: 0x9b968c });
    stadium(kit, vc, { stand: 0x5b6470, seats: [0x1d4ed8, 0xb91c1c, 0xf1f5f9], roof: 0xe5e7eb });
  }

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
    kit.addMerged(parts, vc);
  }
})();
