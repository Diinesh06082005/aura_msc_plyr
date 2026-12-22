/**
 * Spatial Audio, Dolby-Style Surround & Mono Downmix DSP utilities
 * Powered by standard Web Audio API (zero external dependencies).
 */

export const SPATIAL_PATTERNS = {
  orbit: {
    id: 'orbit',
    name: '8D Orbit',
    icon: 'fa-globe',
    desc: '360° HRTF circle gliding around your head',
  },
  sweep: {
    id: 'sweep',
    name: 'L ↔ R Sweep',
    icon: 'fa-arrows-left-right',
    desc: 'Clean stereo ping-pong between Left & Right earbuds',
  },
  figure8: {
    id: 'figure8',
    name: 'Figure-8',
    icon: 'fa-infinity',
    desc: 'Weaves Left, Front, Right, and Back in an ∞ path',
  },
};

/**
 * Generates a smooth, airy synthetic stereo room impulse response
 * for the ConvolverNode (Dolby-style room depth & 8D externalization).
 */
export function createRoomImpulseResponse(ctx, duration = 1.45, decay = 2.8) {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * duration));
  const impulse = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch += 1) {
    const channelData = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i += 1) {
      const t = i / length;
      // Gentle pre-delay fade-in over first ~12ms so vocals stay sharp
      const attack = Math.min(1, i / (sampleRate * 0.012));
      const env = attack * Math.pow(1 - t, decay);
      // Decorrelated stereo noise lightly low-passed for warm airiness
      const white = Math.random() * 2 - 1;
      lp = lp * 0.45 + white * 0.55;
      channelData[i] = lp * env * 0.7;
    }
  }
  return impulse;
}

/**
 * Computes normalized coordinates (x in [-1,1], z in [-1,1], y in [-1,1])
 * for a given phase (radians), pattern, and depth [0..1].
 */
export function computeSpatialPosition(phase, pattern, depth = 0.95) {
  const d = Math.max(0, Math.min(1, Number(depth) || 0));
  if (pattern === 'sweep') {
    return {
      x: Math.sin(phase) * d,
      z: 0,
      y: 0,
    };
  }
  if (pattern === 'figure8') {
    return {
      x: Math.sin(phase) * d,
      z: Math.sin(phase * 2) * d * 0.85,
      y: Math.cos(phase) * d * 0.3,
    };
  }
  // Default: 'orbit' (8D circle)
  return {
    x: Math.sin(phase) * d,
    z: Math.cos(phase) * d,
    y: Math.sin(phase * 2) * d * 0.2,
  };
}

/**
 * Safely creates and wires the full Aura DSP graph:
 *
 *  source -> EQ (low/mid/high)
 *         -> Mono/Stereo Crossfade Bus (true channel sum when monoAudioEnabled)
 *         -> Dolby-Style Surround Rack (parallel dry + warmth/air/compressor + Haas widener + room reverb)
 *         -> Spatial Moving Engine (straight bypass | StereoPanner sweep | HRTF 3D Panner + subtle reverb)
 *         -> Master Safety Limiter -> Analyser -> Destination
 */
export function buildAuraDspGraph(ctx, sourceNode) {
  // 1. 3-Band EQ
  const low = ctx.createBiquadFilter();
  low.type = 'lowshelf';
  low.frequency.value = 320;

  const mid = ctx.createBiquadFilter();
  mid.type = 'peaking';
  mid.frequency.value = 1000;
  mid.Q.value = 1;

  const high = ctx.createBiquadFilter();
  high.type = 'highshelf';
  high.frequency.value = 3200;

  sourceNode.connect(low).connect(mid).connect(high);

  // 2. Stereo vs True Mono Downmix Bus (click-free crossfade)
  const stereoBusGain = ctx.createGain();
  stereoBusGain.gain.value = 1;

  const monoBusGain = ctx.createGain();
  monoBusGain.gain.value = 0;

  const monoSplitter = ctx.createChannelSplitter(2);
  const monoL = ctx.createGain();
  const monoR = ctx.createGain();
  monoL.gain.value = 0.5;
  monoR.gain.value = 0.5;
  const monoSum = ctx.createGain();
  monoSum.gain.value = 1;
  const monoMerger = ctx.createChannelMerger(2);

  high.connect(stereoBusGain);
  high.connect(monoSplitter);
  monoSplitter.connect(monoL, 0);
  monoSplitter.connect(monoR, 1);
  monoL.connect(monoSum);
  monoR.connect(monoSum);
  monoSum.connect(monoMerger, 0, 0);
  monoSum.connect(monoMerger, 0, 1);
  monoMerger.connect(monoBusGain);

  const busOut = ctx.createGain();
  stereoBusGain.connect(busOut);
  monoBusGain.connect(busOut);

  // 3. Dolby-Style Surround Rack (parallel wet/dry)
  const spatialInput = ctx.createGain();

  const dolbyDryGain = ctx.createGain();
  dolbyDryGain.gain.value = 1;
  busOut.connect(dolbyDryGain).connect(spatialInput);

  // Warmth + presence + cinema dynamics compressor
  const dolbyLow = ctx.createBiquadFilter();
  dolbyLow.type = 'lowshelf';
  dolbyLow.frequency.value = 110;
  dolbyLow.gain.value = 4.5;

  const dolbyAir = ctx.createBiquadFilter();
  dolbyAir.type = 'highshelf';
  dolbyAir.frequency.value = 7200;
  dolbyAir.gain.value = 3.5;

  const dolbyComp = ctx.createDynamicsCompressor();
  dolbyComp.threshold.value = -16;
  dolbyComp.knee.value = 18;
  dolbyComp.ratio.value = 3.2;
  dolbyComp.attack.value = 0.008;
  dolbyComp.release.value = 0.18;

  const dolbyWetGain = ctx.createGain();
  dolbyWetGain.gain.value = 0;

  busOut.connect(dolbyLow).connect(dolbyAir).connect(dolbyComp);
  dolbyComp.connect(dolbyWetGain).connect(spatialInput);

  // Subtle Haas stereo widener on upper mids/highs
  const widenerHP = ctx.createBiquadFilter();
  widenerHP.type = 'highpass';
  widenerHP.frequency.value = 380;
  const widenerDelay = ctx.createDelay(0.05);
  widenerDelay.delayTime.value = 0.015;
  const widenerPan = ctx.createStereoPanner();
  widenerPan.pan.value = 0.85;
  const widenerGain = ctx.createGain();
  widenerGain.gain.value = 0;

  dolbyComp
    .connect(widenerHP)
    .connect(widenerDelay)
    .connect(widenerPan)
    .connect(widenerGain)
    .connect(spatialInput);

  // Shared procedural room convolver reverb
  const convolver = ctx.createConvolver();
  convolver.buffer = createRoomImpulseResponse(ctx, 1.45, 2.8);

  const dolbyReverbGain = ctx.createGain();
  dolbyReverbGain.gain.value = 0;
  dolbyComp.connect(convolver);
  convolver.connect(dolbyReverbGain).connect(spatialInput);

  // 4. Spatial Moving Audio Engine
  const masterBus = ctx.createGain();

  // Direct bypass path (Spatial OFF)
  const spatialBypassGain = ctx.createGain();
  spatialBypassGain.gain.value = 1;
  spatialInput.connect(spatialBypassGain).connect(masterBus);

  // Clean Stereo L <-> R Sweep path
  const sweepPanner = ctx.createStereoPanner();
  sweepPanner.pan.value = 0;
  const sweepGain = ctx.createGain();
  sweepGain.gain.value = 0;
  spatialInput.connect(sweepPanner).connect(sweepGain).connect(masterBus);

  // 8D Orbit / Figure-8 HRTF 3D Panner path
  const hrtfPanner = ctx.createPanner();
  hrtfPanner.panningModel = 'HRTF';
  hrtfPanner.distanceModel = 'inverse';
  hrtfPanner.refDistance = 1;
  hrtfPanner.maxDistance = 12;
  hrtfPanner.rolloffFactor = 1.1;
  if (hrtfPanner.positionX) {
    hrtfPanner.positionX.value = 0;
    hrtfPanner.positionY.value = 0;
    hrtfPanner.positionZ.value = -1;
  } else {
    hrtfPanner.setPosition(0, 0, -1);
  }

  const hrtfGain = ctx.createGain();
  hrtfGain.gain.value = 0;
  spatialInput.connect(hrtfPanner).connect(hrtfGain).connect(masterBus);

  // Dedicated ambient tail for 8D externalization
  const orbitReverbConvolver = ctx.createConvolver();
  orbitReverbConvolver.buffer = createRoomImpulseResponse(ctx, 1.1, 3.2);
  const orbitReverbGain = ctx.createGain();
  orbitReverbGain.gain.value = 0;
  hrtfPanner.connect(orbitReverbConvolver).connect(orbitReverbGain).connect(masterBus);

  // 5. Gentle Master Safety Limiter + Analyser -> Output
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -2.5;
  limiter.knee.value = 6;
  limiter.ratio.value = 10;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.1;

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 256;

  masterBus.connect(limiter).connect(analyser).connect(ctx.destination);

  return {
    eq: { low, mid, high },
    analyser,
    nodes: {
      stereoBusGain,
      monoBusGain,
      dolbyDryGain,
      dolbyWetGain,
      widenerGain,
      dolbyReverbGain,
      spatialBypassGain,
      sweepPanner,
      sweepGain,
      hrtfPanner,
      hrtfGain,
      orbitReverbGain,
    },
  };
}

/**
 * Plays a pleasant stereo test chime sweeping smoothly Left bud -> Center -> Right bud -> Center.
 * Returns a cleanup cancel function.
 */
export function playSpatialTestSweep(existingCtx, onProgress, onDone) {
  let ctx = existingCtx;
  let ownsCtx = false;
  try {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      ctx = new AudioCtx();
      ownsCtx = true;
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const duration = 3.4;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'sine';
    osc2.type = 'triangle';
    // Warm major-fifth chime pitch glide
    osc1.frequency.setValueAtTime(392, now); // G4
    osc1.frequency.linearRampToValueAtTime(523.25, now + duration * 0.5); // C5
    osc1.frequency.linearRampToValueAtTime(440, now + duration); // A4

    osc2.frequency.setValueAtTime(587.33, now); // D5
    osc2.frequency.linearRampToValueAtTime(659.25, now + duration * 0.5); // E5
    osc2.frequency.linearRampToValueAtTime(523.25, now + duration); // C5

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(0.16, now + 0.18);
    env.gain.setValueAtTime(0.15, now + duration - 0.55);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.28;

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(-1, now); // Full Left earbud
    panner.pan.linearRampToValueAtTime(0, now + duration * 0.25); // Center
    panner.pan.linearRampToValueAtTime(1, now + duration * 0.5); // Full Right earbud
    panner.pan.linearRampToValueAtTime(0, now + duration * 0.75); // Center
    panner.pan.linearRampToValueAtTime(-1, now + duration); // Back Left

    osc1.connect(env);
    osc2.connect(osc2Gain).connect(env);
    env.connect(panner).connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + duration + 0.05);
    osc2.stop(now + duration + 0.05);

    const startMs = performance.now();
    let rafId = null;
    const tick = () => {
      const elapsed = (performance.now() - startMs) / 1000;
      const t = Math.min(1, elapsed / duration);
      // Matches linear pan keyframe curve: -1 -> 0 -> 1 -> 0 -> -1
      let x = -1;
      if (t <= 0.5) x = -1 + t * 4;
      else x = 1 - (t - 0.5) * 4;
      onProgress?.(x, 0, t);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        onDone?.();
        if (ownsCtx) {
          setTimeout(() => ctx.close().catch(() => {}), 300);
        }
      }
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      try {
        osc1.stop();
        osc2.stop();
      } catch {
        // ignore
      }
      if (ownsCtx) ctx.close().catch(() => {});
    };
  } catch (err) {
    console.warn('Spatial test sweep failed:', err);
    onDone?.();
    return () => {};
  }
}
