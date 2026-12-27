// The three ways to swap. "whole" moves only the song. "beats" and "length" also move the cuts,
// by playing each shot a little faster or slower.
import { STRONG, landed } from './fit.js';
import { tempo } from './assess.js';

const line = (k, t, a, b) => {
  if (t <= k[0][a]) return k[0][b] + t - k[0][a];
  const end = k[k.length - 1];
  if (t >= end[a]) return end[b] + t - end[a];
  let i = 1;
  while (k[i][a] < t) i++;
  const [p, q] = [k[i - 1], k[i]];
  return p[b] + ((t - p[a]) / (q[a] - p[a])) * (q[b] - p[b]);
};
/** From a time in the original video to the same picture's time in the new one, and back. */
export const toNew = (knots, t) => line(knots, t, 0, 1);
export const toOld = (knots, t) => line(knots, t, 1, 0);
export function rateAt(knots, t) {
  for (let i = 1; i < knots.length; i++) if (t < knots[i][0] - 0.004) return (knots[i][0] - knots[i - 1][0]) / (knots[i][1] - knots[i - 1][1]);
  return 1;
}

const nearest = (beats, t) => beats.reduce((m, b) => (Math.abs(b.t - t) < Math.abs(m - t) ? b.t : m), Infinity);

export function planSwap(keep, edit, song, place, oldBpm) {
  const d = edit.duration;
  const cuts = edit.moments.filter(m => m.cut).map(m => m.t);
  const strong = song.beats.filter(b => b.strength >= STRONG);
  let { start, speed } = place;
  let knots = [[0, 0], [d, d]];

  if (keep === 'length' && cuts.length) {
    // Every cut goes to its nearest clear beat, unless that would rush or drag a shot too much.
    const moved = [[0, 0]];
    cuts.forEach((c, i) => {
      const [c0, n0] = moved[moved.length - 1];
      const next = cuts[i + 1] ?? d;
      const fair = n => { const a = (n - n0) / (c - c0); const b = (next - n) / (next - c); return a > 0.55 && a < 1.8 && b > 0.55 && b < 1.8; };
      const n = (nearest(strong, start + c * speed) - start) / speed;
      if (Number.isFinite(n) && fair(n)) moved.push([c, n]); else if (fair(c)) moved.push([c, c]);
    });
    knots = [...moved, [d, d]];
  }

  if (keep === 'beats' && cuts.length) {
    // Every shot keeps the number of beats it had, counted on the new song's beat.
    const old = 60 / oldBpm;
    const grid = tempo(song.beats.map(b => b.t), song.beats.map(b => b.strength));
    let beat = 60 / grid.bpm;
    while (beat / old > 1.42) beat /= 2;
    while (beat / old < 0.7) beat *= 2;
    speed = 1;
    const first = (cuts[0] / old) * beat;
    const moved = [[0, 0], [cuts[0], first]];
    for (let i = 1; i < cuts.length; i++) moved.push([cuts[i], moved[i][1] + Math.max(0.5, Math.round((2 * (cuts[i] - cuts[i - 1])) / old) / 2) * beat]);
    const total = moved[moved.length - 1][1] + ((d - cuts[cuts.length - 1]) / old) * beat;
    start = grid.phase + Math.round((start + first - grid.phase) / beat) * beat - first;
    while (start + total > song.duration - 0.5) start -= beat;
    while (start < 0) start += beat;
    knots = [...moved.map(([c, n], i) => { const b = nearest(strong, start + n) - start; return [c, i && Math.abs(b - n) < 0.07 ? b : n]; }), [d, total]];
  }

  const moments = edit.moments.map(m => ({ ...m, t: toNew(knots, m.t) }));
  return { keep, start, speed, knots, moments, duration: knots[knots.length - 1][1], hits: landed(moments, song, start, speed), retimed: knots.length > 2 };
}
