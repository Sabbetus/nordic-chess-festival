// Keeps a heading on one line: it starts at the size the stylesheet gives it and is made smaller, if needed, until it fits.
// A heading that would have to shrink a lot (a long title, a narrow phone) is not squeezed to an unreadable size: it keeps
// its normal size and wraps onto more lines instead.
export function fitTitles(selector: string, minPx = 18, minScale = 0.7): void {
  const els = [...document.querySelectorAll<HTMLElement>(selector)];
  const fit = () => {
    for (const el of els) {
      el.style.fontSize = '';
      el.style.whiteSpace = '';
      const normal = parseFloat(getComputedStyle(el).fontSize);
      const floor = Math.max(minPx, normal * minScale);
      let size = normal;
      while (el.scrollWidth > el.clientWidth + 0.5 && size > floor) {
        size -= 1;
        el.style.fontSize = `${size}px`;
      }
      if (el.scrollWidth > el.clientWidth + 0.5) {
        // Does not fit on one line even at the smallest allowed size.
        el.style.fontSize = '';
        el.style.whiteSpace = 'normal';
        size = normal;
      }
      // The final size, for neighbours that line up with the heading (see NewsCard).
      el.parentElement?.style.setProperty('--fit-size', `${size}px`);
    }
  };
  // A font that has just loaded is only used for the next frame, so measure after two frames.
  const later = () => requestAnimationFrame(() => requestAnimationFrame(fit));
  fit();
  // Make sure the face the heading uses is loaded, then measure with it.
  for (const el of els) document.fonts?.load(getComputedStyle(el).font, el.textContent ?? '').then(later, () => {});
  document.fonts?.ready.then(later);
  document.fonts?.addEventListener('loadingdone', later);
  window.addEventListener('load', later);
  for (const ms of [100, 300, 700, 1500, 3000]) setTimeout(fit, ms);
  let last = window.innerWidth;
  window.addEventListener('resize', () => { if (window.innerWidth !== last) { last = window.innerWidth; fit(); } });
}
