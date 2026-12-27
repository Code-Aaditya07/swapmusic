// Gives an MP4 a new soundtrack without touching its picture.
// The original file is kept byte for byte. Only its index (moov) is retired, and a new one is added
// at the end that points to the same picture and to the new sound.

const RATE = 48000;
const FRAME = 1024;

const u32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = n => [(n >>> 8) & 255, n & 255];
const text = s => [...s].map(c => c.charCodeAt(0));
const zeros = n => new Array(n).fill(0);

function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
const box = (type, ...parts) => { const body = join(parts); return join([u32(body.length + 8), text(type), body]); };

function* boxes(b, from = 0, to = b.length) {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let at = from; at + 8 <= to;) {
    let size = view.getUint32(at);
    let head = 8;
    if (size === 1) { size = Number(view.getBigUint64(at + 8)); head = 16; } else if (size === 0) size = to - at;
    if (size < head || at + size > to) return;
    yield { type: String.fromCharCode(...b.subarray(at + 4, at + 8)), at, body: at + head, end: at + size };
    at += size;
  }
}
const inside = (b, parent, type) => [...boxes(b, parent.body, parent.end)].find(x => x.type === type);

/** Turns sound into AAC packets. */
async function encode(sound) {
  const config = { codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 2, bitrate: 192_000 };
  if (!window.AudioEncoder || !(await AudioEncoder.isConfigSupported(config)).supported) throw new Error('unsupported');
  const packets = [];
  let setup = null;
  let failed = null;
  const encoder = new AudioEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description) { const d = meta.decoderConfig.description; setup = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0)); }
      const p = new Uint8Array(chunk.byteLength);
      chunk.copyTo(p);
      packets.push(p);
    },
    error: e => { failed = e; },
  });
  encoder.configure(config);
  const L = sound.getChannelData(0);
  const R = sound.getChannelData(1);
  for (let at = 0; at < L.length; at += FRAME) {
    const data = new Float32Array(FRAME * 2);
    data.set(L.subarray(at, at + FRAME), 0);
    data.set(R.subarray(at, at + FRAME), FRAME);
    const piece = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: FRAME, numberOfChannels: 2, timestamp: Math.round((at / RATE) * 1e6), data });
    encoder.encode(piece);
    piece.close();
  }
  await encoder.flush();
  encoder.close();
  if (failed || !packets.length) throw failed ?? new Error('unsupported');
  return { packets, setup: setup ?? new Uint8Array([0x11, 0x90]) };
}

function soundTrack({ packets, setup }, id, offset, movieScale) {
  const length = packets.length * FRAME;
  const tag = (t, body) => [t, body.length, ...body];
  const esds = [...zeros(4), ...tag(3, [...u16(id), 0, ...tag(4, [0x40, 0x15, 0, 0, 0, ...u32(256000), ...u32(192000), ...tag(5, [...setup])]), ...tag(6, [2])])];
  const mp4a = box('mp4a', zeros(6), u16(1), zeros(8), u16(2), u16(16), zeros(4), u32(RATE * 65536), box('esds', esds));
  const matrix = [u32(65536), zeros(12), u32(65536), zeros(12), u32(0x40000000)];
  return box('trak',
    box('tkhd', [0, 0, 0, 3], zeros(8), u32(id), zeros(4), u32(Math.round((length / RATE) * movieScale)), zeros(8), u16(0), u16(1), u16(0x100), u16(0), ...matrix, zeros(8)),
    box('mdia',
      box('mdhd', zeros(12), u32(RATE), u32(length), u16(0x55c4), u16(0)),
      box('hdlr', zeros(8), text('soun'), zeros(12), text('Sound'), [0]),
      box('minf',
        box('smhd', zeros(8)),
        box('dinf', box('dref', zeros(4), u32(1), box('url ', [0, 0, 0, 1]))),
        box('stbl',
          box('stsd', zeros(4), u32(1), mp4a),
          box('stts', zeros(4), u32(1), u32(packets.length), u32(FRAME)),
          box('stsc', zeros(4), u32(1), u32(1), u32(packets.length), u32(1)),
          box('stsz', zeros(8), u32(packets.length), join(packets.map(p => u32(p.length)))),
          box('stco', zeros(4), u32(1), u32(offset))))));
}

/** The song (and as much of the edit's own sound as asked for), mixed for the length of the video. */
async function mix(bytes, song, place, voice, duration) {
  const o = new OfflineAudioContext(2, Math.ceil(duration * RATE), RATE);
  const music = o.createBufferSource();
  music.buffer = song;
  music.playbackRate.value = place.speed;
  const level = o.createGain();
  level.gain.setValueAtTime(1, Math.max(0, duration - 0.25));
  level.gain.linearRampToValueAtTime(0, duration);
  music.connect(level).connect(o.destination);
  music.start(0, place.start);
  if (voice > 0) {
    try {
      const own = o.createBufferSource();
      own.buffer = await o.decodeAudioData(bytes.slice().buffer);
      const g = o.createGain();
      g.gain.value = voice;
      own.connect(g).connect(o.destination);
      own.start();
    } catch { /* the edit has no sound of its own */ }
  }
  return o.startRendering();
}

/* Moving cuts without touching the pictures: only the time each one is shown changes. */

const tableOf = (b, x, n) => { const v = new DataView(b.buffer, b.byteOffset + x.body + 8, x.end - x.body - 8); return Array.from({ length: n }, (_, i) => [v.getUint32(i * 8), v.getInt32(i * 8 + 4)]); };
const spread = rows => rows.flatMap(([n, v]) => new Array(n).fill(v));
const pack = list => { const rows = []; for (const v of list) { const last = rows[rows.length - 1]; if (last && last[1] === v) last[0]++; else rows.push([1, v]); } return join([u32(rows.length), ...rows.map(([n, v]) => [...u32(n), ...u32(v)])]); };
const rebuild = (b, x, change) => (change[x.type] ? change[x.type](x) : ['trak', 'mdia', 'minf', 'stbl', 'edts'].includes(x.type) ? box(x.type, ...[...boxes(b, x.body, x.end)].map(k => rebuild(b, k, change))) : b.slice(x.at, x.end));
function withLength(b, x, at0, at1, value) {
  const out = b.slice(x.at, x.end);
  const v = new DataView(out.buffer);
  if (out[8] === 1) v.setBigUint64(at1, BigInt(value)); else v.setUint32(at0, value);
  return out;
}

function retime(b, trak, move, duration, movieScale) {
  const mdia = inside(b, trak, 'mdia');
  const mdhd = inside(b, mdia, 'mdhd');
  const stbl = inside(b, inside(b, mdia, 'minf'), 'stbl');
  const view = new DataView(b.buffer);
  const scale = view.getUint32(mdhd.at + (b[mdhd.body] === 1 ? 28 : 20));
  const count = x => view.getUint32(x.body + 4);
  const stts = inside(b, stbl, 'stts');
  const ctts = inside(b, stbl, 'ctts');
  const edts = inside(b, trak, 'edts');
  const elst = edts && inside(b, edts, 'elst');
  if (elst && count(elst) !== 1) throw new Error('not-mp4');
  const long = elst && b[elst.body] === 1;
  const zero = elst ? (long ? Number(view.getBigInt64(elst.body + 16)) : view.getInt32(elst.body + 12)) : 0;
  const at = x => zero + Math.round(move((x - zero) / scale) * scale);
  let now = 0;
  const steps = spread(tableOf(b, stts, count(stts)));
  const decode = steps.map(s => { const t = now; now += s; return t; });
  const shown = ctts ? spread(tableOf(b, ctts, count(ctts))).map((o, i) => decode[i] + o) : decode;
  const decode2 = [...decode, now].map(at);
  const change = {
    tkhd: x => withLength(b, x, 28, 36, Math.round(duration * movieScale)),
    mdhd: x => withLength(b, x, 24, 32, decode2[decode2.length - 1] - decode2[0]),
    elst: x => withLength(b, x, 16, 16, Math.round(duration * movieScale)),
    stts: () => box('stts', zeros(4), pack(steps.map((_, i) => decode2[i + 1] - decode2[i]))),
    ctts: () => box('ctts', zeros(4), pack(shown.map((s, i) => at(s) - decode2[i]))),
  };
  return rebuild(b, trak, change);
}

/** Returns a new MP4, or throws 'not-mp4' or 'unsupported' so the caller can fall back to recording. */
export async function swapSound(file, song, place, voice, duration, move = null) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const top = [...boxes(bytes)];
  const moov = top.find(b => b.type === 'moov');
  if (!moov || !top.some(b => b.type === 'mdat') || inside(bytes, moov, 'mvex') || bytes.length > 2 ** 31) throw new Error('not-mp4');
  const picture = [...boxes(bytes, moov.body, moov.end)].filter(b => b.type === 'trak').find(t => {
    const mdia = inside(bytes, t, 'mdia');
    const hdlr = mdia && inside(bytes, mdia, 'hdlr');
    return hdlr && String.fromCharCode(...bytes.subarray(hdlr.body + 8, hdlr.body + 12)) === 'vide';
  });
  const head = inside(bytes, moov, 'mvhd');
  if (!picture || !head) throw new Error('not-mp4');

  const sound = await encode(await mix(bytes, song, place, voice, duration));
  const last = top[top.length - 1];
  const kept = bytes.slice(0, last.end);
  // A last box may say "up to the end of the file", which stops being true once something follows it.
  if (new DataView(bytes.buffer).getUint32(last.at) === 0) kept.set(u32(last.end - last.at), last.at);
  kept.set(text('free'), moov.at + 4);

  const mvhd = bytes.slice(head.at, head.end);
  const view = new DataView(mvhd.buffer);
  const scale = view.getUint32(mvhd[8] === 1 ? 28 : 20);
  const id = view.getUint32(mvhd.length - 4);
  view.setUint32(mvhd.length - 4, id + 1);
  const long = Math.round(duration * scale);
  if (mvhd[8] === 1) view.setBigUint64(32, BigInt(long)); else view.setUint32(24, long);
  const film = move ? retime(bytes, picture, move, duration, scale) : bytes.slice(picture.at, picture.end);
  const data = box('mdat', ...sound.packets);
  const index = box('moov', mvhd, film, soundTrack(sound, id, kept.length + 8, scale));
  return new Blob([kept, data, index], { type: 'video/mp4' });
}
