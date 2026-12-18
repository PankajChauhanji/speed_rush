/* Procedural Web Audio for Speed GT (no audio files to download).
 *
 * Engine: two oscillators through a soft-clipping waveshaper and a low-pass
 * filter, driven through 6 gears (pitch climbs in a gear, drops on the shift,
 * with a short shift chirp), turbo whine on boost. Wind noise grows with
 * speed; tyre screech plays when braking hard or drifting.
 *
 * Ambience per location (startAmbience): a filtered noise bed plus sparse
 * one-shots (horns, birds, insects, a church bell) scheduled only while racing.
 */
window.RaceAudio = (function () {
  "use strict";

  let ctx = null;
  let master = null;
  let muted = false;
  let noiseBuf = null;

  function ensureContext() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);
    }
    if (ctx.state === "suspended") ctx.resume().catch(function () {});
    return ctx;
  }

  function noise() {
    if (!noiseBuf) {
      const len = ctx.sampleRate * 2;
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    return src;
  }

  function softClip(amount) {
    const n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
    }
    return curve;
  }

  // ------------------------------------------------------------------
  // Engine
  // ------------------------------------------------------------------
  const GEARS = [0, 55, 95, 140, 185, 230, 400]; // km/h shift points
  let eng = null;

  function startEngine() {
    const ac = ensureContext();
    if (!ac || eng) return;
    const e = {};
    e.oscA = ac.createOscillator();
    e.oscB = ac.createOscillator();
    e.oscA.type = "sawtooth";
    e.oscB.type = "square";
    e.shaper = ac.createWaveShaper();
    e.shaper.curve = softClip(2.2);
    e.filter = ac.createBiquadFilter();
    e.filter.type = "lowpass";
    e.filter.Q.value = 1.2;
    e.gain = ac.createGain();
    e.gain.gain.value = 0.0001;
    const bGain = ac.createGain();
    bGain.gain.value = 0.45;
    e.oscA.connect(e.shaper);
    e.oscB.connect(bGain).connect(e.shaper);
    e.shaper.connect(e.filter).connect(e.gain).connect(master);

    // Turbo whine
    e.turbo = ac.createOscillator();
    e.turbo.type = "sine";
    e.turboGain = ac.createGain();
    e.turboGain.gain.value = 0;
    e.turbo.connect(e.turboGain).connect(master);

    // Wind
    e.wind = noise();
    e.windFilter = ac.createBiquadFilter();
    e.windFilter.type = "bandpass";
    e.windFilter.frequency.value = 700;
    e.windFilter.Q.value = 0.6;
    e.windGain = ac.createGain();
    e.windGain.gain.value = 0;
    e.wind.connect(e.windFilter).connect(e.windGain).connect(master);

    // Tyre screech
    e.screech = noise();
    e.screechFilter = ac.createBiquadFilter();
    e.screechFilter.type = "bandpass";
    e.screechFilter.frequency.value = 2600;
    e.screechFilter.Q.value = 8;
    e.screechGain = ac.createGain();
    e.screechGain.gain.value = 0;
    e.screech.connect(e.screechFilter).connect(e.screechGain).connect(master);

    [e.oscA, e.oscB, e.turbo, e.wind, e.screech].forEach(function (n) { n.start(); });
    e.gear = 1;
    eng = e;
  }

  function updateEngine(speed, maxSpeed, boosting, drafting, extra) {
    if (muted || !eng || !ctx) return;
    const now = ctx.currentTime;
    const kmh = Math.max(0, speed) * 5;
    let gear = 1;
    while (gear < GEARS.length - 1 && kmh > GEARS[gear]) gear++;
    const lo = GEARS[gear - 1], hi = GEARS[gear];
    const frac = Math.max(0, Math.min(1, (kmh - lo) / (hi - lo)));
    if (gear > eng.gear) shiftChirp();
    eng.gear = gear;

    const rpm = 0.22 + 0.78 * frac;                    // 0.22 .. 1.0 within the gear
    const f = 42 + rpm * 118 + gear * 7 + (boosting ? 22 : 0);
    eng.oscA.frequency.setTargetAtTime(f, now, 0.035);
    eng.oscB.frequency.setTargetAtTime(f * 0.5, now, 0.035);
    eng.filter.frequency.setTargetAtTime(380 + rpm * 1500 + (boosting ? 700 : 0), now, 0.05);
    const load = extra && extra.accelerating ? 1 : 0.6;
    eng.gain.gain.setTargetAtTime(0.03 + 0.05 * rpm * load + (boosting ? 0.025 : 0), now, 0.06);

    eng.turbo.frequency.setTargetAtTime(1800 + rpm * 1600, now, 0.1);
    eng.turboGain.gain.setTargetAtTime(boosting ? 0.018 : 0.003 * rpm, now, 0.12);

    const r = Math.min(1.4, speed / Math.max(1, maxSpeed));
    eng.windGain.gain.setTargetAtTime(0.06 * r * r + (drafting ? 0.02 : 0), now, 0.2);
    eng.windFilter.frequency.setTargetAtTime(500 + r * 900, now, 0.2);

    const screech = extra && (extra.drifting || (extra.braking && speed > 14)) ? 0.035 : 0;
    eng.screechGain.gain.setTargetAtTime(screech, now, screech ? 0.03 : 0.12);
  }

  function shiftChirp() {
    if (!ctx || !eng) return;
    const now = ctx.currentTime;
    // brief torque cut + a little "chirp"
    eng.gain.gain.cancelScheduledValues(now);
    eng.gain.gain.setValueAtTime(eng.gain.gain.value, now);
    eng.gain.gain.linearRampToValueAtTime(0.012, now + 0.05);
    playTone(1300, 0.05, "square", 0.025, 900);
  }

  function stopEngine() {
    if (!eng) return;
    try {
      [eng.oscA, eng.oscB, eng.turbo, eng.wind, eng.screech].forEach(function (n) { n.stop(); });
      eng.gain.disconnect();
      eng.turboGain.disconnect();
      eng.windGain.disconnect();
      eng.screechGain.disconnect();
    } catch (e) {
      /* already stopped */
    }
    eng = null;
  }

  // ------------------------------------------------------------------
  // One-shot effects
  // ------------------------------------------------------------------
  function playTone(freq, duration, type, volume, slideToFreq, delay) {
    const ac = ensureContext();
    if (!ac) return;
    const t = ac.currentTime + (delay || 0);
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, t);
    if (slideToFreq) osc.frequency.exponentialRampToValueAtTime(slideToFreq, t + duration);
    gain.gain.setValueAtTime(volume || 0.12, t);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + duration);
    osc.connect(gain).connect(master);
    osc.start(t);
    osc.stop(t + duration + 0.03);
  }

  function noiseBurst(duration, filterType, f0, f1, volume, q) {
    const ac = ensureContext();
    if (!ac) return;
    const t = ac.currentTime;
    const src = noise();
    const filter = ac.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q || 1;
    filter.frequency.setValueAtTime(f0, t);
    if (f1) filter.frequency.exponentialRampToValueAtTime(f1, t + duration);
    const g = ac.createGain();
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + duration);
    src.connect(filter).connect(g).connect(master);
    src.start(t);
    src.stop(t + duration + 0.05);
  }

  function playCountdown(isGo) {
    if (isGo) playTone(880, 0.35, "triangle", 0.18, 1046);
    else playTone(440, 0.16, "triangle", 0.14);
  }
  function playFuelPickup() {
    playTone(523, 0.11, "sine", 0.14, 659);
    playTone(784, 0.16, "sine", 0.14, 987, 0.085);
  }
  function playBoostPickup() {
    playTone(620, 0.1, "triangle", 0.13, 920);
    playTone(980, 0.18, "triangle", 0.13, 1320, 0.075);
  }
  function playBoostIgnite() {
    noiseBurst(0.5, "bandpass", 400, 2600, 0.2, 1.2);
    playTone(160, 0.4, "sawtooth", 0.09, 520);
  }
  function playBump(isHeavy) {
    // Standing vehicle hit: deep thud + crunch
    playTone(isHeavy ? 95 : 140, isHeavy ? 0.4 : 0.2, "sine", isHeavy ? 0.35 : 0.2, 40);
    noiseBurst(isHeavy ? 0.35 : 0.18, "lowpass", isHeavy ? 1800 : 2600, 300, isHeavy ? 0.22 : 0.12);
  }
  function playCarBump(isHeavy) {
    // Car-to-car: metallic door bang
    playTone(isHeavy ? 180 : 240, 0.16, "square", isHeavy ? 0.12 : 0.08, 90);
    playTone(isHeavy ? 620 : 760, 0.12, "triangle", 0.05, 380);
    noiseBurst(0.14, "highpass", 1800, 900, isHeavy ? 0.14 : 0.08);
  }
  function playScrape() {
    // Light metal-on-metal scrape for grazes
    noiseBurst(0.22, "bandpass", 3200, 1800, 0.07, 6);
  }
  function playNearMiss() {
    noiseBurst(0.42, "bandpass", 300, 2400, 0.16, 2.5);
  }
  function playHorn() {
    playTone(440, 0.13, "sawtooth", 0.11);
    playTone(554, 0.13, "sawtooth", 0.1);
    playTone(440, 0.18, "sawtooth", 0.11, null, 0.155);
    playTone(554, 0.18, "sawtooth", 0.1, null, 0.155);
  }
  function playFinishFanfare() {
    [523, 659, 784, 1046].forEach(function (n, idx) {
      playTone(n, 0.28, "triangle", 0.15, null, idx * 0.095);
    });
  }

  // ------------------------------------------------------------------
  // Location ambience
  // ------------------------------------------------------------------
  let amb = null;
  const AMBIENCE = {
    usa: { filter: "lowpass", freq: 320, q: 0.7, vol: 0.05, gust: 0.15, events: [["honk", 6, 14]] },
    india: { filter: "bandpass", freq: 520, q: 0.6, vol: 0.035, gust: 0.1, events: [["bird", 1.5, 4], ["honk", 4, 9]] },
    africa: { filter: "bandpass", freq: 900, q: 0.5, vol: 0.04, gust: 0.5, events: [["insect", 3, 7], ["bird", 6, 12]] },
    europe: { filter: "lowpass", freq: 600, q: 0.4, vol: 0.045, gust: 0.6, events: [["bell", 18, 30]] },
    // River rush + mountain wind, with temple bells and Himalayan birds.
    uttarakhand: { filter: "bandpass", freq: 420, q: 0.45, vol: 0.05, gust: 0.45, events: [["bell", 9, 17], ["bird", 3, 8]] },
  };

  function ambientEvent(kind) {
    if (!ctx || muted) return;
    if (kind === "honk") {
      const f = 330 + Math.random() * 160;
      playTone(f, 0.22, "sawtooth", 0.018);
      playTone(f * 1.26, 0.22, "sawtooth", 0.014);
    } else if (kind === "bird") {
      const base = 2400 + Math.random() * 1600;
      for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) {
        playTone(base, 0.07, "sine", 0.02, base * 1.35, i * 0.11);
      }
    } else if (kind === "insect") {
      for (let i = 0; i < 6; i++) playTone(4200 + Math.random() * 400, 0.04, "square", 0.006, null, i * 0.05);
    } else if (kind === "bell") {
      [1, 2.01, 2.76, 4.07].forEach(function (h, i) {
        playTone(310 * h, 2.8 - i * 0.4, "sine", 0.025 / (i + 1));
      });
    }
  }

  function startAmbience(location) {
    stopAmbience();
    const ac = ensureContext();
    const spec = AMBIENCE[location];
    if (!ac || !spec) return;
    const a = { timers: [] };
    a.src = noise();
    a.filter = ac.createBiquadFilter();
    a.filter.type = spec.filter;
    a.filter.frequency.value = spec.freq;
    a.filter.Q.value = spec.q;
    a.gain = ac.createGain();
    a.gain.gain.value = spec.vol;
    // Slow gusts
    a.lfo = ac.createOscillator();
    a.lfo.frequency.value = 0.09;
    a.lfoGain = ac.createGain();
    a.lfoGain.gain.value = spec.vol * spec.gust;
    a.lfo.connect(a.lfoGain).connect(a.gain.gain);
    a.src.connect(a.filter).connect(a.gain).connect(master);
    a.src.start();
    a.lfo.start();
    spec.events.forEach(function (ev) {
      const schedule = function () {
        const wait = (ev[1] + Math.random() * (ev[2] - ev[1])) * 1000;
        a.timers.push(setTimeout(function () {
          if (amb !== a) return;
          if (document.visibilityState === "visible") ambientEvent(ev[0]);
          schedule();
        }, wait));
      };
      schedule();
    });
    amb = a;
  }

  function stopAmbience() {
    if (!amb) return;
    const a = amb;
    amb = null;
    a.timers.forEach(clearTimeout);
    try {
      a.src.stop();
      a.lfo.stop();
      a.gain.disconnect();
    } catch (e) {
      /* already stopped */
    }
  }

  function toggleMute() {
    muted = !muted;
    if (muted) {
      stopEngine();
      stopAmbience();
    } else {
      ensureContext();
    }
    return muted;
  }

  return {
    startEngine: startEngine,
    updateEngine: updateEngine,
    stopEngine: stopEngine,
    startAmbience: startAmbience,
    stopAmbience: stopAmbience,
    playCountdown: playCountdown,
    playFuelPickup: playFuelPickup,
    playBoostPickup: playBoostPickup,
    playBoostIgnite: playBoostIgnite,
    playBump: playBump,
    playCarBump: playCarBump,
    playScrape: playScrape,
    playNearMiss: playNearMiss,
    playHorn: playHorn,
    playFinishFanfare: playFinishFanfare,
    toggleMute: toggleMute,
    isMuted: function () { return muted; },
  };
})();
