import test from 'node:test';
import assert from 'node:assert/strict';
import { assess, tempo } from '../src/assess.js';
import { planSwap, toNew, toOld } from '../src/retime.js';

const cuts = [1, 2, 3, 4, 4.5, 5, 5.5, 6, 7, 7.5, 8];
const edit = { duration: 9, moments: cuts.map(t => ({ t, cut: true, weight: 1 })), energy: Array.from({ length: 90 }, (_, i) => (i >= 40 && i < 60 ? 0.2 : 0.02)) };
const song = bpm => ({ duration: 60, loud: new Float32Array(6000).fill(0.5), beats: Array.from({ length: Math.floor((59 * bpm) / 60) }, (_, i) => ({ t: 0.2 + (i * 60) / bpm, strength: 1 })) });

test('the beat of an edit is found from its cuts', () => {
  const a = assess(edit);
  assert.ok(Math.abs(a.beat.bpm - 120) < 0.5, `${a.beat.bpm}`);
  assert.ok(a.steady);
  assert.ok(Math.abs(a.busy.from - 4) < 0.2, `${a.busy.from}`);
  assert.ok(Math.abs(tempo(song(97).beats.map(b => b.t)).bpm - 97) < 0.2);
});

test('whole edit moves nothing', () => {
  const p = planSwap('whole', edit, song(110), { start: 1, speed: 1 }, 120);
  assert.deepEqual(p.moments.map(m => m.t), cuts);
  assert.equal(p.retimed, false);
});

test('shot beats lands every cut and changes the length', () => {
  const p = planSwap('beats', edit, song(110), { start: 5, speed: 1 }, 120);
  assert.equal(p.hits.filter(Boolean).length, cuts.length);
  assert.ok(Math.abs(p.duration - (9 * 120) / 110) < 0.05, `${p.duration}`);
});

test('length keeps the length and lands more cuts', () => {
  const place = { start: 5, speed: 1 };
  const before = planSwap('whole', edit, song(110), place, 120).hits.filter(Boolean).length;
  const p = planSwap('length', edit, song(110), place, 120);
  assert.equal(p.duration, 9);
  assert.ok(p.hits.filter(Boolean).length > before);
  assert.ok(p.knots.every((k, i) => !i || k[1] > p.knots[i - 1][1]));
  for (const t of [0.3, 2.2, 6.6]) assert.ok(Math.abs(toOld(p.knots, toNew(p.knots, t)) - t) < 1e-9);
});
