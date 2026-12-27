// Paints a tiny copy of the playing video. CSS blurs it into light behind the glass.
export function ambient(canvas) {
  const g = canvas.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let video = null;
  let until = 0;
  let timer = 0;

  const paint = () => {
    if (video?.readyState >= 2) {
      g.globalAlpha = calm ? 1 : 0.22; // blend, so cuts fade instead of flashing
      g.drawImage(video, 0, 0, canvas.width, canvas.height);
    }
    if ((video && !video.paused && !calm) || performance.now() < until) timer = setTimeout(paint, 90);
    else timer = 0;
  };
  const wake = () => {
    until = performance.now() + 1800;
    if (!timer) paint();
  };

  return next => {
    if (video !== next) {
      for (const e of ['play', 'seeked', 'loadeddata']) {
        video?.removeEventListener(e, wake);
        next.addEventListener(e, wake);
      }
      video = next;
    }
    wake();
  };
}
