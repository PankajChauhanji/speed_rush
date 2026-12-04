/* Procedural Web Audio API Engine & Race Sound Synthesizer for ToyRush 3D.
 * Includes speed-reactive engine, turbo whoosh, countdown beeps, pickup chimes,
 * side-swipe & heavy rear-crash thuds, finish fanfare, and playful dual-tone car horn!
 */
window.RaceAudio = (function () {
  "use strict";

  let ctx = null;
  let muted = false;
  let engineOsc = null;
  let engineSub = null;
  let engineFilter = null;
  let engineGain = null;
  let engineRunning = false;

  function ensureContext() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(function () {});
    }
    return ctx;
  }

  function startEngine() {
    const ac = ensureContext();
    if (!ac || engineRunning) return;

    engineOsc = ac.createOscillator();
    engineSub = ac.createOscillator();
    engineFilter = ac.createBiquadFilter();
    engineGain = ac.createGain();

    engineOsc.type = "sawtooth";
    engineSub.type = "triangle";
    engineOsc.frequency.value = 58;
    engineSub.frequency.value = 29;

    engineFilter.type = "lowpass";
    engineFilter.frequency.value = 240;
    engineGain.gain.value = 0.001;

    engineOsc.connect(engineFilter);
    engineSub.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(ac.destination);

    engineOsc.start();
    engineSub.start();
    engineRunning = true;
  }

  function updateEngine(speed, maxSpeed, boosting, drafting) {
    if (muted || !engineRunning || !ctx || !engineOsc) return;
    const now = ctx.currentTime;
    const ratio = Math.min(1.6, Math.max(0, speed / Math.max(1, maxSpeed)));
    const baseFreq = 54 + ratio * 125 + (boosting ? 38 : 0) + (drafting ? 12 : 0);
    engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.06);
    engineSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.06);
    engineFilter.frequency.setTargetAtTime(220 + ratio * 520 + (boosting ? 450 : 0), now, 0.06);
    const targetGain = 0.035 + Math.min(1, ratio) * 0.045 + (boosting ? 0.03 : 0);
    engineGain.gain.setTargetAtTime(targetGain, now, 0.08);
  }

  function stopEngine() {
    if (!engineRunning) return;
    try {
      if (engineOsc) engineOsc.stop();
      if (engineSub) engineSub.stop();
    } catch (e) {}
    engineOsc = null;
    engineSub = null;
    engineFilter = null;
    engineGain = null;
    engineRunning = false;
  }

  function playTone(freq, duration, type, volume, slideToFreq) {
    const ac = ensureContext();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, now);
    if (slideToFreq) {
      osc.frequency.exponentialRampToValueAtTime(slideToFreq, now + duration);
    }
    gain.gain.setValueAtTime(volume || 0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playCountdown(isGo) {
    if (isGo) playTone(880, 0.35, "triangle", 0.18, 1046);
    else playTone(440, 0.16, "triangle", 0.14);
  }

  function playFuelPickup() {
    playTone(523, 0.11, "sine", 0.14, 659);
    setTimeout(function () {
      playTone(784, 0.16, "sine", 0.14, 987);
    }, 85);
  }

  function playBoostPickup() {
    playTone(620, 0.1, "triangle", 0.13, 920);
    setTimeout(function () {
      playTone(980, 0.18, "triangle", 0.13, 1320);
    }, 75);
  }

  function playBoostIgnite() {
    const ac = ensureContext();
    if (!ac) return;
    const bufferSize = Math.floor(ac.sampleRate * 0.45);
    const buffer = ac.createBuffer(1, bufferSize, ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
    const noise = ac.createBufferSource();
    noise.buffer = buffer;
    const filter = ac.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(400, ac.currentTime);
    filter.frequency.exponentialRampToValueAtTime(2400, ac.currentTime + 0.35);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.18, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.45);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ac.destination);
    noise.start();
    playTone(180, 0.38, "sawtooth", 0.1, 520);
  }

  function playBump(isHeavy) {
    if (isHeavy) {
      playTone(115, 0.34, "sawtooth", 0.25, 34);
      playTone(80, 0.28, "square", 0.14, 28);
    } else {
      playTone(155, 0.18, "sawtooth", 0.16, 65);
    }
  }

  function playHorn() {
    // Classic playful dual-tone "beep-beep!" car horn
    playTone(440, 0.13, "sawtooth", 0.11);
    playTone(554, 0.13, "sawtooth", 0.10);
    setTimeout(function () {
      playTone(440, 0.18, "sawtooth", 0.11);
      playTone(554, 0.18, "sawtooth", 0.10);
    }, 155);
  }

  function playFinishFanfare() {
    [523, 659, 784, 1046].forEach(function (n, idx) {
      setTimeout(function () {
        playTone(n, 0.28, "triangle", 0.15);
      }, idx * 95);
    });
  }

  function toggleMute() {
    muted = !muted;
    if (muted) stopEngine();
    else ensureContext();
    return muted;
  }

  return {
    startEngine,
    updateEngine,
    stopEngine,
    playCountdown,
    playFuelPickup,
    playBoostPickup,
    playBoostIgnite,
    playBump,
    playHorn,
    playFinishFanfare,
    toggleMute,
  };
})();
