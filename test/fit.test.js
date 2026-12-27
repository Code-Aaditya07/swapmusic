import test from 'node:test';
import assert from 'node:assert/strict';
import { dropIn, fitSong, listen } from '../src/fit.js';
import { findMoments, frameChange } from '../src/cuts.js';

const RATE = 22050;

/** A drum track: a click on every beat, with a quiet pad so it isn't silent in between. */
function song({ bpm, seconds, offset = 0.3, quietUntil = 0 }) {
  const x = new Float32Array(seconds * RATE);
  for (let i = 0; i < x.length; i++) x[i] = 0.02 * Math.sin(i * 0.06);
  const times = [];
  for (let t = offset; t < seconds - 0.2; t += 60 / bpm) {
    times.push(t);
    const at = Math.round(t * RATE);
    const size = t < quietUntil ? 0.4 : 0.7;
    for (let i = 0; i < 2400 && at + i < x.length; i++) x[at + i] += size * Math.sin(2 * Math.PI * 80 * (i / RATE)) * Math.exp(-i / 500) + size * 0.3 * (Math.sin(i * 1.9) * Math.exp(-i / 60));
  }
  return { ...listen(x, RATE), times };
}
const edit = (times, duration, energy = [1, 1]) => ({ duration, energy, moments: times.map(t => ({ t, weight: 1, cut: true })) });
const count = hits => hits.filter(Boolean).length;

test('beats are heard within 20 milliseconds', () => {
  const s = song({ bpm: 120, seconds: 12 });
  for (const t of s.times.slice(1, -1)) {
    const off = Math.min(...s.beats.map(b => Math.abs(b.t - t)));
    assert.ok(off < 0.02, `beat at ${t.toFixed(2)} is off by ${off.toFixed(3)}`);
  }
});

test('a song at the same tempo is moved until every cut lands', () => {
  const s = song({ bpm: 120, seconds: 30, offset: 0.37 });
  const e = edit([1, 2, 2.5, 3.5, 4, 5, 6.5], 8);
  assert.ok(count(dropIn(e, s)) <= 1);
  assert.equal(count(fitSong(e, s)[0].hits), 7);
});

test('a slightly faster song is slowed to fit', () => {
  const best = fitSong(edit([1, 2, 3, 4, 5, 6, 7, 8, 9], 10), song({ bpm: 123, seconds: 40 }))[0];
  assert.ok(best.speed < 0.985 && best.speed > 0.965, `speed ${best.speed}`);
  assert.equal(count(best.hits), 9);
});

test('a song with the wrong rhythm is not reported as a perfect fit', () => {
  const best = fitSong(edit([0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5], 6), song({ bpm: 92, seconds: 30 }))[0];
  assert.ok(count(best.hits) <= 6, `${count(best.hits)} of 10`);
});

test('the loud part of the song meets the busy part of the picture', () => {
  const s = song({ bpm: 120, seconds: 40, quietUntil: 20 });
  const best = fitSong(edit([1, 2, 3, 4, 5, 6, 7], 8, [0, 0, 0, 0, 1, 1, 1, 1]), s)[0];
  assert.ok(best.start > 13 && best.start < 19, `starts at ${best.start}`);
});

test('a song shorter than the video still gives a result', () => {
  const r = fitSong(edit([1, 2, 3], 10), song({ bpm: 120, seconds: 5 }));
  assert.equal(r[0].hits.length, 3);
});

test('cuts are found, slow movement is not a cut', () => {
  assert.equal(frameChange(new Uint8Array(4), new Uint8Array(4).fill(255)), 1);
  const found = findMoments([0, .01, .01, .01, .4, .01, .01, .01, .01, .35, .01, .01]);
  assert.deepEqual(found.map(m => m.i), [4, 9]);
  assert.deepEqual(findMoments(Array(20).fill(0.03)), []);
});

test('a cut between two fast-moving shots is still found', () => {
  const change = Array.from({ length: 40 }, (_, i) => (i === 20 ? 0.36 : 0.17));
  assert.deepEqual(findMoments(change), [{ i: 20, cut: true }]);
});

test('steady fast movement and the opening flash are not cuts', () => {
  const change = Array.from({ length: 40 }, (_, i) => (i === 1 ? 0.4 : 0.17 + 0.01 * (i % 3)));
  assert.deepEqual(findMoments(change).filter(m => m.cut), []);
});
