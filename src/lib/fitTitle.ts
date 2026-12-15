// Sets a heading at the size that needs the fewest lines. It starts at the size the stylesheet gives it. If it does not fit on one
// line, it is made smaller (by at most 30 %, and never below minPx) as far as that saves lines, and then not any smaller than
// needed: a title that cannot fit on one line still wraps, but over as few lines as possible and as large as that allows.

/** The number of lines the text of a heading is laid out in. */
function lineCount(el: HTMLElement): number {
  const range = document.createRange();
  range.selectNodeContents(el);
  const tops = [...range.getClientRects()].filter((r) => r.width > 0).map((r) => r.top).sort((a, b) => a - b);
  if (!tops.length) return 1;
  const gap = parseFloat(getComputedStyle(el).fontSize) * 0.5; // boxes on the same line differ by far less than that
  let lines = 1;
  for (let i = 1; i < tops.length; i++) if (tops[i] - tops[i - 1] > gap) lines++;
  return lines;
}

export function fitTitles(selector: string, minPx = 18, minScale = 0.7): void {
  const els = [...document.querySelectorAll<HTMLElement>(selector)];
  for (const el of els) el.dataset.fitTitle = ''; // other scripts that resize headings leave these alone
  const fit = () => {
    for (const el of els) {
      el.style.fontSize = '';
      el.style.whiteSpace = 'normal'; // the stylesheet keeps titles on one line; here they may wrap
      el.style.hyphens = 'manual'; // between words only: a title never breaks a word in two (the stylesheet hyphenates headings)
      const normal = parseFloat(getComputedStyle(el).fontSize);
      const floor = Math.max(minPx, normal * minScale);
      el.style.fontSize = `${floor}px`;
      const fewest = lineCount(el); // the fewest lines this title can be laid out in
      let size = normal;
      el.style.fontSize = '';
      while (size > floor && lineCount(el) > fewest) {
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
