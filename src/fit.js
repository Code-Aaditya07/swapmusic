// Finds the part of a song that fits an edit whose cuts must not move.
// Pure functions, so the same code runs in the page and in the tests.

export const HOP = 0.01;        // seconds between looks at the song
export const NEAR = 0.05;       // a beat this close to a cut feels in sync
const MAX_CHANGE = 0.04;        // the song may play up to 4% faster or slower
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/* The song -------------------------------------------------------------- */

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const step = (-2 * Math.PI) / len;
    for (let k = 0; k < len / 2; k++) {
      const c = Math.cos(step * k);
      const s = Math.sin(step * k);
      for (let i = k; i < n; i += len) {
        const j = i + len / 2;
        const x = re[j] * c - im[j] * s;
        const y = re[j] * s + im[j] * c;
        re[j] = re[i] - x; im[j] = im[i] - y;
        re[i] += x; im[i] += y;
      }
    }
  }
}

/**
 * Listens for moments where new sound arrives, with drums counting most.
 * Returns the beats people hear as { t, strength 0..1 } and loudness for every HOP.
 */
export function listen(samples, rate) {
  const N = 1024;
  const hop = HOP * rate;
  const count = Math.max(0, Math.floor((samples.length - N) / hop));
  const edges = Array.from({ length: 25 }, (_, b) => Math.round(2 * (N / 4) ** (b / 24)));
  const window = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const rise = new Float32Array(count);
  const loud = new Float32Array(count);
  const history = [];
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let f = 0; f < count; f++) {
    const at = Math.round(f * hop);
    let power = 0;
    im.fill(0);
    for (let i = 0; i < N; i++) { const v = samples[at + i]; power += v * v; re[i] = v * window[i]; }
    loud[f] = Math.sqrt(power / N);
    fft(re, im);
    const bands = [];
    for (let b = 0; b < 24; b++) {
      let sum = 0;
      const to = Math.max(edges[b + 1], edges[b] + 1);
      for (let k = edges[b]; k < to; k++) sum += Math.hypot(re[k], im[k]);
      bands.push(Math.log1p(4 * sum / (to - edges[b])));
    }
    const before = history.length > 2 ? history[history.length - 3] : null;
    if (before) for (let b = 0; b < 24; b++) rise[f] += Math.max(0, bands[b] - before[b]) * (b < 9 ? 2 : 1);
    history.push(bands);
    if (history.length > 3) history.shift();
  }

  const reach = 60;
  const beats = [];
  const sums = new Float64Array(count + 1);
  for (let f = 0; f < count; f++) sums[f + 1] = sums[f] + rise[f];
  for (let f = 3; f < count - 3; f++) {
    const a = Math.max(0, f - reach);
    const b = Math.min(count, f + reach);
    const usual = (sums[b] - sums[a]) / (b - a);
    if (rise[f] < 1.5 * usual + 0.6) continue;
    if ([1, 2, 3].some(d => rise[f - d] > rise[f] || rise[f + d] >= rise[f])) continue;
    const t = (f * hop + N * 0.62) / rate; // where in the window a new sound first stands out
    const last = beats[beats.length - 1];
    if (last && t - last.t < 0.09) { if (rise[f] > last.strength) beats[beats.length - 1] = { t, strength: rise[f] }; } else beats.push({ t, strength: rise[f] });
  }
  const strong = beats.map(b => b.strength).sort((a, b) => a - b)[Math.floor(beats.length * 0.9)] || 1;
  return { beats: beats.map(b => ({ t: b.t, strength: clamp(b.strength / strong) })), loud, duration: samples.length / rate };
}

/* The match ------------------------------------------------------------- */

/** How close each moment of the song is to a strong beat, for every HOP. */
function beatMap({ beats, duration }) {
  const map = new Float32Array(Math.ceil(duration / HOP) + 1);
  const reach = Math.round(NEAR / HOP);
  for (const b of beats) {
    const c = Math.round(b.t / HOP);
    for (let d = -reach; d <= reach; d++) {
      const i = c + d;
      if (i >= 0 && i < map.length) map[i] = Math.max(map[i], b.strength * (1 - Math.abs(b.t - i * HOP) / (NEAR * 1.4)));
    }
  }
  return map;
}

export const STRONG = 0.35;

/** Which moments of the edit land on a beat. Song time = start + video time * speed. */
export function landed(moments, song, start, speed) {
  return moments.map(m => {
    const at = start + m.t * speed;
    let best = null;
    for (const b of song.beats) {
      if (b.t > at + NEAR * 2) break;
      const off = Math.abs(b.t - at) / speed;
      if (off <= NEAR && b.strength >= STRONG && (best === null || off < best)) best = off;
    }
    return best !== null;
  });
}

function shape(values, parts) {
  const out = Array.from({ length: parts }, (_, i) => {
    const a = Math.floor((i * values.length) / parts);
    const b = Math.max(a + 1, Math.floor(((i + 1) * values.length) / parts));
    let s = 0;
    for (let k = a; k < b; k++) s += values[k] ?? 0;
    return s / (b - a);
  });
  const m = out.reduce((s, v) => s + v, 0) / parts;
  const size = Math.sqrt(out.reduce((s, v) => s + (v - m) ** 2, 0)) || 1;
  return out.map(v => (v - m) / size);
}

/**
 * edit: { duration, moments: [{ t, weight }], energy: [movement over time] }
 * Tries every start and a few speeds, and returns the best different places in the song.
 */
export function fitSong(edit, song, places = 5) {
  const map = beatMap(song);
  const weight = edit.moments.reduce((s, m) => s + m.weight, 0) || 1;
  const speeds = [];
  for (let c = -MAX_CHANGE; c <= MAX_CHANGE + 1e-9; c += 0.005) speeds.push(1 + c);
  // Stop where the music does, not where the file does, so the song never runs out under the video.
  const top = song.loud.reduce((m, v) => Math.max(m, v), 0);
  let end = song.loud.length;
  while (end > 1 && song.loud[end - 1] < top * 0.15) end--;
  const found = [];
  for (const speed of speeds) {
    const last = Math.max(0, end * HOP - edit.duration * speed);
    for (let s = 0; s <= last; s += HOP) {
      let sum = 0;
      for (const m of edit.moments) sum += m.weight * (map[Math.round((s + m.t * speed) / HOP)] || 0);
      const value = sum / weight - Math.abs(speed - 1) * 0.8;
      if (value > 0.12) found.push({ start: s, speed, value });
    }
  }
  found.sort((a, b) => b.value - a.value);

  // Among the best, prefer where the song is loud when the picture is busy, so drops meet action.
  const picture = shape(edit.energy, 8);
  const pool = [];
  for (const f of found) {
    if (pool.length >= 400) break;
    if (pool.some(p => Math.abs(p.start - f.start) < 0.3)) continue;
    const a = Math.floor(f.start / HOP);
    const b = Math.floor((f.start + edit.duration * f.speed) / HOP);
    const sound = shape(song.loud.subarray(a, b), 8);
    pool.push({ ...f, value: f.value + 0.2 * picture.reduce((s, v, i) => s + v * sound[i], 0) });
  }
  pool.sort((a, b) => b.value - a.value);
  const best = [];
  for (const p of pool) if (best.length < places && best.every(b => Math.abs(b.start - p.start) > 1.5)) best.push(p);
  if (!best.length) best.push({ start: 0, speed: 1, value: 0 });
  return best.map(b => ({ ...b, hits: landed(edit.moments, song, b.start, b.speed) }));
}

/** What you'd get by just laying the song under the video from its beginning. */
export const dropIn = (edit, song) => landed(edit.moments, song, 0, 1);
