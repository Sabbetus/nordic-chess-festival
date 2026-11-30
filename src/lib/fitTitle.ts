// Keeps a heading on one line: it starts at the size the stylesheet gives it and is made smaller, if needed, until it fits.
export function fitTitles(selector: string, minPx = 18): void {
  const els = [...document.querySelectorAll<HTMLElement>(selector)];
  const fit = () => {
    for (const el of els) {
      el.style.fontSize = '';
      let size = parseFloat(getComputedStyle(el).fontSize);
      while (el.scrollWidth > el.clientWidth + 0.5 && size > minPx) {
        size -= 1;
        el.style.fontSize = `${size}px`;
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
