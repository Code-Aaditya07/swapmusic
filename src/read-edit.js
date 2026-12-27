// Reads an edit in the browser: small pictures along it, then the exact time of every cut.
import { STEP, findMoments, frameChange } from './cuts.js';

const W = 36;
const H = 64;
export const MAX_SECONDS = 120;

const once = (el, ok) => new Promise((resolve, reject) => {
  const off = () => { el.removeEventListener(ok, done); el.removeEventListener('error', fail); };
  const done = () => { off(); resolve(); };
  const fail = () => { off(); reject(new Error('unreadable')); };
  el.addEventListener(ok, done);
  el.addEventListener('error', fail);
});

export async function seek(video, t) {
  if (Math.abs(video.currentTime - t) < 0.001 && video.readyState >= 2) return;
  const ready = once(video, 'seeked');
  video.currentTime = t;
  await ready;
}

export async function openVideo(url) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const ready = once(video, 'loadeddata');
  video.src = url;
  await ready;
  return video;
}

export async function readEdit(url, onProgress = () => {}) {
  const video = await openVideo(url);
  const { duration, videoWidth, videoHeight } = video;
  if (!Number.isFinite(duration) || duration < 2 || !videoWidth) throw new Error('unreadable');
  if (duration > MAX_SECONDS) throw new Error('too-long');

  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  const look = async t => {
    await seek(video, Math.min(duration - 0.02, t));
    g.drawImage(video, 0, 0, W, H);
    return Uint8Array.from(g.getImageData(0, 0, W, H).data);
  };

  const count = Math.floor(duration / STEP);
  const every = Math.max(1, Math.floor(count / 18));
  const pictures = [];
  const thumbs = [];
  for (let i = 0; i < count; i++) {
    pictures.push(await look(i * STEP));
    if (i % every === 0) {
      const t = document.createElement('canvas');
      t.height = 120;
      t.width = Math.round((120 * videoWidth) / videoHeight);
      t.getContext('2d').drawImage(video, 0, 0, t.width, t.height);
      thumbs.push(t);
    }
    onProgress(0.9 * (i / count));
  }
  const change = pictures.map((p, i) => (i ? frameChange(pictures[i - 1], p) : 0));

  // The change is somewhere between two looks. Halve that gap until the exact frame is known.
  const found = findMoments(change);
  const moments = [];
  for (const [n, m] of found.entries()) {
    let from = (m.i - 1) * STEP;
    let to = m.i * STEP;
    if (m.cut) {
      for (let k = 0; k < 4; k++) {
        const mid = (from + to) / 2;
        const p = await look(mid);
        if (frameChange(pictures[m.i - 1], p) > frameChange(p, pictures[m.i])) to = mid; else from = mid;
      }
    }
    moments.push({ t: m.cut ? to : (from + to) / 2, cut: m.cut, weight: m.cut ? 1 : 0.4 });
    onProgress(0.9 + 0.1 * ((n + 1) / found.length));
  }
  const energy = change.map(v => Math.min(v, 0.25));
  return { duration, moments, energy, thumbs, width: videoWidth, height: videoHeight };
}
