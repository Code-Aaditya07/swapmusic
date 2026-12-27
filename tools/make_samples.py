"""Makes the demo edit and its songs from scratch, so nothing in the demo belongs to anyone else.
Usage: python tools/make_samples.py   (needs numpy, Pillow and ffmpeg)"""
import math, os, subprocess, tempfile, wave
import numpy as np
from PIL import Image, ImageDraw

SR, OUT = 44100, os.path.join(os.path.dirname(__file__), "..", "sample")
rng = np.random.default_rng(4)

def hit(x, at, s, gain):
    i = int(at * SR)
    if i < len(x): n = min(len(s), len(x) - i); x[i:i + n] += s[:n] * gain
def env(n, d): return np.exp(-np.arange(n) / SR * d)
def kick(): n = int(.26 * SR); t = np.arange(n) / SR; return np.sin(2 * np.pi * (46 * t + 9 * (1 - np.exp(-t * 32)))) * env(n, 13)
def snare(): n = int(.18 * SR); t = np.arange(n) / SR; return (rng.normal(0, .5, n) + .5 * np.sin(2 * np.pi * 190 * t)) * env(n, 24)
def hat(): n = int(.05 * SR); return np.diff(rng.normal(0, .4, n + 1)) * env(n, 85)
def tone(f, d, kind):
    n = int(d * SR); t = np.arange(n) / SR
    w = {"pad": sum(np.sin(2 * np.pi * f * k * t * (1 + .002 * k)) / k for k in (1, 2, 3)), "bass": np.tanh(2 * np.sin(2 * np.pi * f * t)), "pluck": np.sin(2 * np.pi * f * t + 2 * np.sin(2 * np.pi * f * 2 * t) * env(n, 9))}[kind]
    a = np.minimum(1, np.minimum(t / (.25 if kind == "pad" else .005), (d - t) / .05))
    return w * a * (env(n, 6) if kind == "pluck" else 1)
def song(bpm, bars, chords, drop, swing=0, lead=0.0):
    b = 60 / bpm; x = np.zeros(int((bars * 4 * b + lead + 1) * SR))
    K, S, H = kick(), snare(), hat()
    for bar in range(bars):
        full = bar >= drop; root = chords[bar % len(chords)]; at = lead + bar * 4 * b
        for k in (1, 1.26, 1.5): hit(x, at, tone(root * 2 * k, 4 * b, "pad"), .05 if full else .07)
        for q in range(4):
            t = at + q * b
            hit(x, t, K, .8 if full else .38)
            if full and q % 2: hit(x, t, S, .4)
            if full: hit(x, t + b / 2 + swing * b, H, .16); hit(x, t, tone(root / 2, b * .8, "bass"), .16)
            hit(x, t + (b / 2 if q % 2 else 0), tone(root * 4 * [1, 1.5, 1.26, 2][(q + bar) % 4], .4, "pluck"), .08 if full else .05)
    return np.tanh(x * 1.1) * .8
def write(x, path, *args):
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, "a.wav")
        with wave.open(p, "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes())
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", p, *args, path], check=True)

os.makedirs(OUT, exist_ok=True)
write(song(123.5, 22, [55, 65.4, 49, 73.4], 6, lead=.43), f"{OUT}/night-drive.dat", "-f", "mp3", "-b:a", "128k")
write(song(93, 15, [58.3, 51.9, 65.4, 49], 3, swing=.08, lead=.2), f"{OUT}/slow-tape.dat", "-f", "mp3", "-b:a", "128k")
write(song(141, 24, [61.7, 55, 49, 73.4], 8, lead=.3), f"{OUT}/glass-city.dat", "-f", "mp3", "-b:a", "128k")

# The edit: every cut sits on a beat of its own 120 BPM song. Calm first, then busy.
W, H, FPS, B = 540, 960, 30, .5
cuts = [2, 4, 6, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18, 20, 21, 22, 23, 24]
marks, total = [0] + cuts + [27], 27 * B
INK, C = (18, 6, 15), [(255, 210, 31), (255, 47, 94), (143, 234, 255), (255, 128, 0), (30, 84, 255), (255, 255, 255)]
def shot(i, k, t):  # i: which shot, k: 0..1 through it, t: seconds into it
    bg, a, b = C[(i * 5) % 6], C[(i * 5 + 2) % 6], INK
    if i % 4 == 1: bg, b = INK, C[(i + 3) % 6]
    im = Image.new("RGB", (W, H), bg); d = ImageDraw.Draw(im); punch = 1 + .35 * math.exp(-t * 9); cx, cy = W / 2, H / 2
    kind = i % 6
    if kind == 0:
        for r, c in ((330, b), (240, a), (150, b), (64, bg)): q = r * punch * (1 + .12 * k); d.ellipse((cx - q, cy - q, cx + q, cy + q), fill=c)
    elif kind == 1:
        for n in range(-2, 9): y = n * 150 + (t * 260) % 300 - 150; d.polygon([(0, y + 190), (W, y), (W, y + 75), (0, y + 265)], fill=a if n % 2 else b)
    elif kind == 2:
        for n in range(8):
            g = 2 * math.pi * n / 8 + t * 1.3; R = 1000 * punch; d.polygon([(cx, cy), (cx + R * math.cos(g), cy + R * math.sin(g)), (cx + R * math.cos(g + .39), cy + R * math.sin(g + .39))], fill=a)
        d.ellipse((cx - 110, cy - 110, cx + 110, cy + 110), fill=b)
    elif kind == 3:
        for x in range(4):
            for y in range(7): s = 50 * punch * (.65 + .35 * math.sin(t * 7 + x + y)); px, py = 68 + x * 135, 75 + y * 135; d.rounded_rectangle((px - s, py - s, px + s, py + s), 14, fill=a if (x + y) % 2 else b)
    elif kind == 4:
        for n in range(9): h = (.25 + .7 * abs(math.sin(n * 1.3 + t * 5))) * 620 * punch; x = 22 + n * 57; d.rounded_rectangle((x, cy - h / 2, x + 40, cy + h / 2), 20, fill=a if n % 3 else b)
    else:
        for r in range(6, 0, -1): g = t * .9 + r * .2; q = r * 105 * punch; d.polygon([(cx + q * math.cos(g + j * math.pi / 2), cy + q * math.sin(g + j * math.pi / 2)) for j in range(4)], fill=a if r % 2 else b)
    return im
with tempfile.TemporaryDirectory() as d:
    wav = f"{d}/old.wav"; write(song(120, 8, [65.4, 49, 55, 43.7], 2)[: int(total * SR)], wav)
    e = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-i", wav, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "24", "-g", "15", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", f"{OUT}/edit.mp4"], stdin=subprocess.PIPE)
    for f in range(int(total * FPS)):
        t = f / FPS; i = max(n for n, m in enumerate(marks[:-1]) if m * B <= t + 1e-6); a, b = marks[i] * B, marks[i + 1] * B
        e.stdin.write(shot(i, (t - a) / (b - a), t - a).tobytes())
    e.stdin.close(); raise SystemExit(e.wait())
