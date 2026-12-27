// Makes a phone-sized event poster from one moment of the video, for class and club groups.
export const POSTER = { w: 1080, h: 1920 };

function lines(g, text, width) {
  const out = [''];
  for (const word of text.split(/\s+/)) {
    const next = `${out[out.length - 1]} ${word}`.trim();
    if (g.measureText(next).width <= width || !out[out.length - 1]) out[out.length - 1] = next; else out.push(word);
  }
  return out;
}

export function drawPoster(canvas, picture, { name, host, when, where }) {
  const { w, h } = POSTER;
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  g.fillStyle = '#12060f';
  g.fillRect(0, 0, w, h);
  if (picture) {
    const k = Math.max(w / picture.width, h / picture.height);
    g.drawImage(picture, (w - picture.width * k) / 2, (h - picture.height * k) / 2, picture.width * k, picture.height * k);
  }
  const shade = g.createLinearGradient(0, h * 0.34, 0, h);
  shade.addColorStop(0, 'rgba(18,6,15,0)');
  shade.addColorStop(0.42, 'rgba(18,6,15,.86)');
  shade.addColorStop(1, 'rgba(18,6,15,.97)');
  g.fillStyle = shade;
  g.fillRect(0, 0, w, h);

  const left = 84;
  const wide = w - left * 2;
  let y = h - 150;
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#fff';
  g.font = '500 46px Instrument, sans-serif';
  for (const t of [where, when].filter(Boolean)) for (const l of lines(g, t, wide).reverse()) { g.fillText(l, left, y); y -= 64; }
  y -= 26;
  let size = 168;
  let title;
  do { g.font = `700 ${size}px Bricolage, sans-serif`; title = lines(g, name || 'Your event', wide); size -= 8; } while (size > 64 && (title.length > 3 || title.some(l => g.measureText(l).width > wide)));
  g.fillStyle = '#ffd21f';
  for (const l of title.reverse()) { g.fillText(l, left, y); y -= size * 1.02; }
  if (host) { g.fillStyle = '#fff'; g.font = '600 46px Instrument, sans-serif'; g.fillText(lines(g, host, wide)[0], left, y - 8); }
}

/** A message to paste into a class or club group. */
export const invite = ({ name, host, when, where }) => [name, host && `By ${host}`, when && `When: ${when}`, where && `Where: ${where}`].filter(Boolean).join('\n');
