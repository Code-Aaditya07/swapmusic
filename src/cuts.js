// Finds the cuts and sudden movements in an edit from small pictures taken along it.

export const STEP = 0.1;

export function frameChange(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length / 255;
}

const median = a => [...a].sort((x, y) => x - y)[a.length >> 1] ?? 0;

/** Steps where the picture changes far more than just before and after. */
export function findMoments(change) {
  const out = [];
  // Nothing in the first or last moment counts: a song can't land on the very edge of a video.
  for (let i = 3; i < change.length - 1; i++) {
    const near = change.slice(Math.max(1, i - 5), i + 6).filter((_, k) => k !== Math.min(5, i - 1));
    const ratio = change[i] / Math.max(median(near), 0.004);
    const peak = change[i] >= (change[i - 1] ?? 0) && change[i] >= (change[i + 1] ?? 0);
    // In fast footage every step changes a lot, so a cut there only has to tower over its neighbours.
    const beside = Math.max(change[i - 1], change[i + 1] ?? 0);
    const cut = (change[i] > 0.1 && ratio > 2.4) || (change[i] > 0.05 && ratio > 8) || (change[i] > 0.2 && ratio > 1.6 && change[i] > beside * 1.45);
    const move = !cut && peak && change[i] > 0.05 && ratio > 1.8;
    const last = out[out.length - 1];
    if (!cut && !move) continue;
    if (last && i - last.i < 2) { if (cut && !last.cut) out[out.length - 1] = { i, cut }; continue; }
    out.push({ i, cut });
  }
  return out;
}
