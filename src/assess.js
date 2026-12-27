// Assesses an edit for music: its own beat, its pace, its busiest moment, and the songs that would suit it.
import { STEP } from './cuts.js';

/** The steady beat that a list of times follows best. strength is 1 when every time sits on it. */
export function tempo(times, weights = times.map(() => 1)) {
  const all = weights.reduce((s, w) => s + w, 0) || 1;
  const test = bpm => {
    let x = 0;
    let y = 0;
    times.forEach((t, i) => { const a = (2 * Math.PI * t * bpm) / 60; x += weights[i] * Math.cos(a); y += weights[i] * Math.sin(a); });
    return { bpm, strength: Math.hypot(x, y) / all, phase: ((Math.atan2(y, x) / (2 * Math.PI)) * 60) / bpm };
  };
  let best = { bpm: 120, strength: 0, phase: 0 };
  if (times.length < 3) return best;
  for (let b = 80; b < 160; b += 0.1) { const r = test(b); if (r.strength > best.strength + 1e-6) best = r; }
  const near = best.bpm;
  for (let b = near - 0.1; b <= near + 0.1; b += 0.01) { const r = test(b); if (r.strength > best.strength) best = r; }
  return best;
}

export function assess(edit) {
  const cuts = edit.moments.filter(m => m.cut).map(m => m.t);
  const beat = tempo(cuts);
  const shot = edit.duration / (cuts.length + 1);
  // The two seconds where the picture changes most.
  const n = Math.min(edit.energy.length, Math.round(2 / STEP));
  let sum = 0;
  let top = -1;
  let from = 0;
  for (let i = 0; i < edit.energy.length; i++) {
    sum += edit.energy[i] - (i >= n ? edit.energy[i - n] : 0);
    if (i >= n - 1 && sum > top + 1e-9) { top = sum; from = (i - n + 1) * STEP; }
  }
  return {
    cuts: cuts.length, beat, shot,
    steady: cuts.length >= 4 && beat.strength >= 0.8,
    pace: shot < 0.9 ? 'Fast' : shot < 2.2 ? 'Medium' : 'Calm',
    busy: { from, to: Math.min(edit.duration, from + n * STEP) },
  };
}
