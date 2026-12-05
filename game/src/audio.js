// Sound only: tiny WebAudio synth, no files. The context is created lazily on the
// first user gesture (browsers block audio before that); in shot mode or a headless
// run it simply never starts and every call is a no-op.
export function createAudio() {
  let context = null;
  let master = null;
  let thrustNodes = null;
  let muted = false;

  function ensure() {
    if (context !== null) return context;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return null;
      context = new AudioContext();
      master = context.createGain();
      master.gain.value = 0.16;
      master.connect(context.destination);
    } catch {
      context = null;
    }
    return context;
  }

  /** Call from any user gesture so later blips are allowed to sound. */
  function unlock() {
    const ctx = ensure();
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  function blip(freq, duration, type, volume, slideTo) {
    if (muted) return;
    const ctx = ensure();
    if (!ctx || !master || ctx.state !== 'running') return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), ctx.currentTime + duration);
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(master);
    osc.start();
    osc.stop(ctx.currentTime + duration + 0.02);
  }

  function setThrust(on) {
    if (muted) on = false;
    const ctx = ensure();
    if (!ctx || !master) return;
    if (on && ctx.state === 'running' && thrustNodes === null) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      osc.type = 'sawtooth';
      osc.frequency.value = 52;
      filter.type = 'lowpass';
      filter.frequency.value = 320;
      gain.gain.value = 0.05;
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      osc.start();
      thrustNodes = { osc, gain };
    } else if (!on && thrustNodes !== null) {
      try {
        thrustNodes.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
        thrustNodes.osc.stop(ctx.currentTime + 0.3);
      } catch { /* already stopped */ }
      thrustNodes = null;
    }
  }

  return {
    unlock,
    toggleMute() {
      muted = !muted;
      if (muted) setThrust(false);
      return muted;
    },
    scanTick() { blip(880, 0.07, 'sine', 0.25, 1320); },
    scanDone() { blip(523, 0.12, 'triangle', 0.35); setTimeout(() => blip(784, 0.2, 'triangle', 0.35), 110); },
    mineTick() { blip(190, 0.08, 'square', 0.12, 140); },
    dock() { blip(392, 0.1, 'triangle', 0.3); setTimeout(() => blip(523, 0.16, 'triangle', 0.3), 90); },
    sell() { blip(659, 0.1, 'triangle', 0.3); setTimeout(() => blip(988, 0.22, 'triangle', 0.3), 100); },
    hit() { blip(140, 0.25, 'sawtooth', 0.4, 60); },
    win() { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => blip(f, 0.3, 'triangle', 0.3), i * 130)); },
    lose() { [392, 330, 262, 196].forEach((f, i) => setTimeout(() => blip(f, 0.35, 'triangle', 0.3), i * 160)); },
    setThrust,
  };
}
