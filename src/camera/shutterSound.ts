/*
 * Mechanical shutter sound synthesised with Web Audio (no audio files):
 * mirror slap + first curtain, second curtain, then the film-advance ratchet.
 * Must first be called from a user gesture (iOS unlocks audio on tap).
 */

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;

function audio(): AudioContext | null {
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** Call inside the first tap so iOS allows sound later. */
export function unlockAudio() {
  audio();
}

function click(a: AudioContext, t: number, gain: number, freq: number, dur: number) {
  const src = a.createBufferSource();
  src.buffer = noise;
  const bp = a.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = freq;
  bp.Q.value = 1.4;
  const g = a.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.0015);
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  src.connect(bp).connect(g).connect(a.destination);
  src.start(t, Math.random() * 0.3);
  src.stop(t + dur + 0.02);
}

function thump(a: AudioContext, t: number, gain: number) {
  const o = a.createOscillator();
  o.type = "sine";
  o.frequency.setValueAtTime(180, t);
  o.frequency.exponentialRampToValueAtTime(60, t + 0.05);
  const g = a.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + 0.08);
}

export function playShutter(opts: { advance?: boolean } = {}) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.005;
  // Mirror up + first curtain
  thump(a, t, 0.5);
  click(a, t, 0.9, 3200, 0.03);
  click(a, t + 0.004, 0.5, 1400, 0.05);
  // Second curtain
  click(a, t + 0.075, 0.8, 2600, 0.035);
  thump(a, t + 0.078, 0.3);
  if (opts.advance !== false) {
    // Lever wind: a run of ratchet ticks
    const start = t + 0.2;
    for (let i = 0; i < 11; i++) {
      const tt = start + i * 0.026 + Math.random() * 0.004;
      click(a, tt, 0.16 + Math.random() * 0.05, 4200 + Math.random() * 900, 0.014);
    }
    click(a, start + 11 * 0.026 + 0.02, 0.35, 1800, 0.04);
  }
}

export function playTick() {
  const a = audio();
  if (!a) return;
  click(a, a.currentTime + 0.002, 0.12, 5200, 0.012);
}

export function haptic(ms = 12) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* not supported (iOS) */
  }
}
