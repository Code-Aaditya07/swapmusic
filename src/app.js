import { ambient } from './ambient.js';
import { HOP, dropIn, fitSong, listen } from './fit.js';
import { readEdit } from './read-edit.js';
import { saveEdit } from './save-edit.js';

const $ = id => document.getElementById(id);
const video = $('video');
const glow = ambient($('ambient'));
const modes = [...document.querySelectorAll('[data-mode]')];
const secs = v => `${v.toFixed(1)} s`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const S = { file: null, songFiles: [], url: null, edit: null, songs: [], song: null, mode: 'new', name: 'edit', saving: false, run: 0 };

let audio = null;
const ctx = () => (audio ??= new AudioContext());

const ERRORS = {
  'too-long': 'That video is longer than 2 minutes. Choose a shorter one.',
  unreadable: "This browser can't read that video. Export it as an H.264 MP4 and try again.",
  songs: "None of those songs could be read. Try an MP3 or WAV file.",
  demo: "The demo didn't load. Check your connection, or add your own files.",
};

function show(view) {
  document.body.dataset.view = view;
  $('again').hidden = view !== 'result';
}
function progress(title, note, v) {
  $('reading-title').textContent = title;
  $('reading-note').textContent = note;
  $('progress').style.transform = `scaleX(${v})`;
}

/* Reading ---------------------------------------------------------------- */

const counted = edit => {
  const cuts = edit.moments.filter(m => m.cut).length;
  return cuts >= 3 ? m => m.cut : () => true;
};
const tally = (hits, edit) => { const ok = counted(edit); return hits.filter((h, i) => h && ok(edit.moments[i])).length; };

const title = f => { const n = f.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Song'; return n[0].toUpperCase() + n.slice(1); };

async function addSong(file) {
  const buffer = await ctx().decodeAudioData(await file.arrayBuffer());
  const rate = 22050;
  const flat = new OfflineAudioContext(1, Math.ceil(buffer.duration * rate), rate);
  const src = flat.createBufferSource();
  src.buffer = buffer;
  src.connect(flat.destination);
  src.start();
  const heard = listen((await flat.startRendering()).getChannelData(0), rate);
  await wait(0); // let the page draw between two heavy steps
  const places = fitSong(S.edit, heard);
  // The place with the most cuts on a beat goes first. Ties keep the better overall match.
  const order = places.map((p, i) => ({ ...p, n: tally(p.hits, S.edit), i })).sort((a, b) => b.n - a.n || a.i - b.i);
  return { name: title(file.name), buffer, heard, places: order, at: 0, plain: tally(dropIn(S.edit, heard), S.edit) };
}

async function addSongs(files, from = 0) {
  let failed = 0;
  for (const [i, f] of files.entries()) {
    progress('Listening to the songs', `${i + 1} of ${files.length}: ${f.name}`, from + (1 - from) * (i / files.length));
    await wait(30);
    try { S.songs.push(await addSong(f)); } catch { failed++; }
  }
  S.songs.sort((a, b) => b.places[b.at].n - a.places[a.at].n || b.places[b.at].value - a.places[a.at].value);
  return failed;
}

async function begin() {
  if (!S.file || !S.songFiles.length) return;
  const run = ++S.run;
  $('error').textContent = '';
  if (S.url) URL.revokeObjectURL(S.url);
  S.url = URL.createObjectURL(S.file);
  S.name = S.file.name.replace(/\.[^.]+$/, '') || 'edit';
  S.songs = [];
  show('reading');
  progress('Finding every cut', 'Your video is not changed.', 0);
  try {
    S.edit = await readEdit(S.url, p => progress('Finding every cut', 'Your video is not changed.', p * 0.7));
    const failed = await addSongs(S.songFiles, 0.7);
    if (run !== S.run) return;
    if (!S.songs.length) throw new Error('songs');
    video.src = S.url;
    $('strip').replaceChildren(...S.edit.thumbs);
    $('end').textContent = secs(S.edit.duration);
    $('line').setAttribute('aria-valuemax', S.edit.duration.toFixed(1));
    show('result');
    glow(video);
    setMode('new');
    choose(S.songs[0]);
    moveHead(0);
    scrollTo(0, 0);
    $('status').textContent = failed ? `${failed === 1 ? 'One song' : `${failed} songs`} couldn't be read.` : '';
  } catch (e) {
    S.file = null;
    S.songFiles = [];
    $('edit-name').textContent = 'A finished event video, up to 2 minutes';
    $('song-names').textContent = 'One or more, MP3 or WAV';
    document.querySelectorAll('.drop').forEach(d => d.classList.remove('ready'));
    show('start');
    $('error').textContent = ERRORS[e.message] ?? ERRORS.unreadable;
  }
}

function take(kind, files) {
  if (!files.length || document.body.dataset.view === 'reading' || S.saving) return;
  if (kind === 'edit') { S.file = files[0]; $('edit-name').textContent = files[0].name; } else { S.songFiles = [...files]; $('song-names').textContent = files.length === 1 ? files[0].name : `${files.length} songs`; }
  document.querySelector(`[data-kind=${kind}]`).classList.add('ready');
  begin();
}

/* Result ----------------------------------------------------------------- */

const place = () => S.song.places[S.song.at];
const speedNote = v => { const p = Math.round((v - 1) * 1000) / 10; return p === 0 ? 'at its own speed' : `${Math.abs(p)}% ${p > 0 ? 'faster' : 'slower'}`; };

function choose(song) {
  S.song = song;
  const total = S.edit.moments.filter(counted(S.edit)).length;
  const p = place();
  $('hits').textContent = p.n;
  $('of').textContent = `of ${total} cuts on a beat`;
  $('summary').textContent = !total
    ? 'No cuts were found in this edit, so the song starts at its best part.'
    : `No cut has moved. ${song.name} starts ${secs(p.start)} in and plays ${speedNote(p.speed)}. Laid under the video from its beginning, it would land ${song.plain} of ${total}.`;
  $('songs').replaceChildren(...S.songs.map(s => {
    const q = s.places[s.at];
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.setAttribute('aria-pressed', s === song);
    const part = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; return e; };
    const meter = part('span', 'meter', '');
    const fill = document.createElement('i');
    fill.style.width = `${total ? (100 * q.n) / total : 0}%`;
    meter.append(fill);
    b.append(part('b', '', s.name), part('small', '', `From ${secs(q.start)}, ${speedNote(q.speed)}`), meter, part('span', 'n', `${q.n} of ${total}`));
    b.addEventListener('click', () => { const on = !video.paused; stop(); choose(s); setMode('new'); if (on) play(); });
    li.append(b);
    return li;
  }));
  $('spot').hidden = song.places.length < 2;
  draw();
}

function draw() {
  const c = $('graph');
  if (!S.song || !c.clientWidth) return;
  const dpr = devicePixelRatio || 1;
  const w = c.clientWidth;
  const h = c.clientHeight;
  c.width = w * dpr;
  c.height = h * dpr;
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  const { start, speed, hits } = place();
  const d = S.edit.duration;
  const loud = S.song.heard.loud;
  const from = start / HOP;
  const per = (d * speed) / HOP / w;
  let top = 0.001;
  for (let i = 0; i < w * per; i++) top = Math.max(top, loud[Math.floor(from + i)] || 0);
  const mid = h * 0.6;
  for (let x = 0; x < w; x += 4) {
    let v = 0;
    for (let i = Math.floor(from + x * per); i < from + (x + 4) * per; i++) v = Math.max(v, loud[i] || 0);
    const tall = 2 + (v / top) * h * 0.34;
    g.fillStyle = `hsl(${350 - (x / w) * 120} 80% 72%)`;
    g.fillRect(x, mid - tall, 2.4, tall * 2);
  }
  const ok = counted(S.edit);
  S.edit.moments.forEach((m, i) => {
    if (!ok(m)) return;
    const x = (m.t / d) * w;
    g.strokeStyle = hits[i] ? '#ffd21f' : 'rgba(255,255,255,.55)';
    g.fillStyle = '#ffd21f';
    g.lineWidth = hits[i] ? 2 : 1.5;
    g.setLineDash(hits[i] ? [] : [3, 5]);
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, h - 16);
    g.stroke();
    g.setLineDash([]);
    g.beginPath();
    g.arc(x, h - 11, hits[i] ? 5.5 : 4.5, 0, 7);
    if (hits[i]) g.fill(); else g.stroke();
  });
}

function moveHead(t) {
  $('head').style.left = `${Math.min(100, (100 * t) / S.edit.duration)}%`;
  $('clock').textContent = secs(t);
  $('line').setAttribute('aria-valuenow', t.toFixed(1));
  $('line').setAttribute('aria-valuetext', secs(t));
}

/* Playing ---------------------------------------------------------------- */

let music = null; // { node, at: when it began, from: where in the song }

function silence() {
  if (music) { try { music.node.stop(); } catch { /* already finished */ } music.node.disconnect(); }
  music = null;
}
function sing() {
  silence();
  if (S.mode !== 'new') return;
  const p = place();
  const a = ctx();
  const late = a.outputLatency || 0; // start a little ahead, so it is heard on time
  const from = p.start + (video.currentTime + late) * p.speed;
  if (from >= S.song.buffer.duration) return;
  const node = a.createBufferSource();
  node.buffer = S.song.buffer;
  node.playbackRate.value = p.speed;
  node.connect(a.destination);
  node.start(0, from);
  music = { node, at: a.currentTime, from, late };
}
function stop() { video.pause(); silence(); }
function setMode(m) {
  S.mode = m;
  modes.forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === m));
  video.muted = false;
  video.volume = m === 'old' ? 1 : $('voice').value / 100;
  if (!video.paused) sing();
}
async function play() {
  if (video.currentTime >= S.edit.duration - 0.08) video.currentTime = 0;
  try { await ctx().resume(); await video.play(); } catch { /* a newer action replaced this one */ }
}
function follow() {
  if (video.paused || !S.edit) return;
  if (music) {
    const p = place();
    const sung = music.from + (ctx().currentTime - music.at) * p.speed;
    const wanted = p.start + (video.currentTime + music.late) * p.speed;
    if (Math.abs(sung - wanted) > 0.045) sing();
  }
  moveHead(video.currentTime);
  requestAnimationFrame(follow);
}
video.addEventListener('playing', () => { sing(); $('play').textContent = 'Pause'; video.parentElement.classList.add('playing'); follow(); });
video.addEventListener('waiting', silence);
video.addEventListener('pause', () => { silence(); $('play').textContent = 'Play'; video.parentElement.classList.remove('playing'); });
video.addEventListener('seeked', () => { if (!S.edit) return; moveHead(video.currentTime); if (!video.paused) sing(); });

const toggle = () => (video.paused ? play() : stop());
$('play').addEventListener('click', toggle);
video.addEventListener('click', toggle);
modes.forEach(b => b.addEventListener('click', () => { setMode(b.dataset.mode); if (video.paused) play(); }));
$('voice').addEventListener('input', () => { if (S.mode === 'new') video.volume = $('voice').value / 100; });
$('spot').addEventListener('click', () => {
  const on = !video.paused;
  stop();
  S.song.at = (S.song.at + 1) % S.song.places.length;
  choose(S.song);
  if (on) play();
});

const line = $('line');
const go = t => { video.currentTime = Math.min(S.edit.duration - 0.02, Math.max(0, t)); moveHead(video.currentTime); };
const point = e => { const b = line.getBoundingClientRect(); go(((e.clientX - b.left) / b.width) * S.edit.duration); };
line.addEventListener('pointerdown', e => { line.setPointerCapture(e.pointerId); point(e); });
line.addEventListener('pointermove', e => { if (line.hasPointerCapture(e.pointerId)) point(e); });
line.addEventListener('keydown', e => {
  const by = { ArrowLeft: -0.5, ArrowRight: 0.5 }[e.key];
  if (by) { e.preventDefault(); go(video.currentTime + by); }
  if (e.key === ' ') { e.preventDefault(); toggle(); }
});

/* Files and saving ------------------------------------------------------- */

$('edit-file').addEventListener('change', e => { take('edit', [...e.target.files]); e.target.value = ''; });
$('song-files').addEventListener('change', e => { take('songs', [...e.target.files]); e.target.value = ''; });
$('more-songs').addEventListener('change', async e => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length || S.saving) return;
  stop();
  $('status').textContent = '';
  show('reading');
  const failed = await addSongs(files);
  show('result');
  choose(S.songs[0]);
  if (failed) $('status').textContent = `${failed === 1 ? 'One song' : `${failed} songs`} couldn't be read.`;
});
document.querySelectorAll('.drop').forEach(d => {
  d.addEventListener('dragover', e => { e.preventDefault(); d.classList.add('over'); });
  d.addEventListener('dragleave', () => d.classList.remove('over'));
  d.addEventListener('drop', e => { e.preventDefault(); d.classList.remove('over'); take(d.dataset.kind, [...e.dataTransfer.files]); });
});
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => e.preventDefault());

$('demo').addEventListener('click', async () => {
  $('demo').disabled = true;
  try {
    // The songs are MP3s named .dat, because download managers take over anything called .mp3.
    const get = async n => { const r = await fetch(`sample/${n}`); if (!r.ok) throw new Error(); const b = await r.blob(); if (!b.size) throw new Error(); return new File([b], n); };
    const [edit, ...songs] = await Promise.all(['edit.mp4', 'slow-tape.dat', 'glass-city.dat', 'night-drive.dat'].map(get));
    S.file = edit;
    S.songFiles = songs;
    begin();
  } catch { $('error').textContent = ERRORS.demo; }
  $('demo').disabled = false;
});
$('again').addEventListener('click', () => { location.reload(); });

$('save').addEventListener('click', async () => {
  if (S.saving) return;
  S.saving = true;
  stop();
  const lock = on => ['save', 'spot', 'again', 'more-songs'].forEach(i => { $(i).disabled = on; });
  lock(true);
  $('status').textContent = 'Saving.';
  try {
    const { blob, ext } = await saveEdit(S.file, S.url, S.song.buffer, place(), $('voice').value / 100, S.edit.duration, p => { $('status').textContent = `Saving, ${Math.round(p * 100)}%. Keep this tab open.`; });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${S.name} - ${S.song.name}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    $('status').textContent = 'Saved to your downloads.';
  } catch { $('status').textContent = "The video couldn't be saved in this browser. Try Chrome or Edge."; }
  lock(false);
  S.saving = false;
});
new ResizeObserver(draw).observe($('graph'));
