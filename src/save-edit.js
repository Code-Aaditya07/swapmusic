// Saves the edit with its new song. The picture is copied as it is when the video allows it.
// Otherwise it is recorded while it plays, which takes as long as the video.
import { openVideo, seek } from './read-edit.js';
import { swapSound } from './swap-sound.js';

const TYPES = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
const LATE = 0.02;

/** place: { start, speed } in the song. voice: how loud the edit's own sound stays, 0 to 1. */
export async function saveEdit(file, url, song, place, voice, duration, move, onProgress = () => {}) {
  try { return { blob: await swapSound(file, song, place, voice, duration, move), ext: 'mp4', exact: true }; } catch (e) { if (move) throw new Error('needs-mp4'); /* otherwise record it instead */ }
  return record(url, song, place, voice, onProgress);
}

async function record(url, song, place, voice, onProgress) {
  const type = window.MediaRecorder && TYPES.find(t => MediaRecorder.isTypeSupported(t));
  if (!type) throw new Error('unsupported');
  const video = await openVideo(url);
  video.muted = false;
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const g = canvas.getContext('2d');
  const audio = new AudioContext();
  await audio.resume();
  const out = audio.createMediaStreamDestination();
  // The canvas hands each picture over about one frame late, so the sound waits for it.
  const together = audio.createDelay(0.1);
  together.delayTime.value = LATE;
  together.connect(out);
  const own = audio.createGain();
  own.gain.value = voice;
  audio.createMediaElementSource(video).connect(own).connect(together);
  const music = audio.createBufferSource();
  music.buffer = song;
  music.playbackRate.value = place.speed;
  const level = audio.createGain();
  music.connect(level).connect(together);

  const rec = new MediaRecorder(new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...out.stream.getAudioTracks()]), { mimeType: type, videoBitsPerSecond: 12_000_000 });
  const chunks = [];
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  const stopped = new Promise(r => { rec.onstop = r; });
  let going = false;
  // Browsers stop drawing hidden tabs, so everything waits until the person comes back.
  const onVisibility = async () => {
    if (!going) return;
    if (document.hidden) { rec.pause(); video.pause(); await audio.suspend(); }
    else { await audio.resume(); await video.play(); if (rec.state === 'paused') rec.resume(); }
  };
  document.addEventListener('visibilitychange', onVisibility);
  try {
    await seek(video, 0);
    g.drawImage(video, 0, 0);
    await video.play();
    const now = audio.currentTime;
    music.start(now, place.start + video.currentTime * place.speed);
    const end = now + video.duration - video.currentTime;
    level.gain.setValueAtTime(1, Math.max(now, end - 0.25));
    level.gain.linearRampToValueAtTime(0, end);
    rec.start(250);
    going = true;
    await new Promise(resolve => {
      const tick = () => {
        g.drawImage(video, 0, 0);
        onProgress(Math.min(1, video.currentTime / video.duration));
        if (video.ended || video.currentTime >= video.duration - 0.02) resolve();
        else requestAnimationFrame(tick);
      };
      tick();
    });
  } finally {
    going = false;
    document.removeEventListener('visibilitychange', onVisibility);
    if (rec.state !== 'inactive') { rec.stop(); await stopped; }
    audio.close();
    video.removeAttribute('src');
    video.load();
  }
  return { blob: new Blob(chunks, { type: type.split(';')[0] }), ext: type.startsWith('video/mp4') ? 'mp4' : 'webm' };
}
