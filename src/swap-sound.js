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

/** Returns a new MP4, or throws 'not-mp4' or 'unsupported' so the caller can fall back to recording. */
export async function swapSound(file, song, place, voice, duration) {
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
  const data = box('mdat', ...sound.packets);
  const index = box('moov', mvhd, bytes.slice(picture.at, picture.end), soundTrack(sound, id, kept.length + 8, scale));
  return new Blob([kept, data, index], { type: 'video/mp4' });
}
