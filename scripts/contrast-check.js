/**
 * Contrast check for StudyOS screens. Paste the body of `check` into a page
 * (or run it with Playwright's page.evaluate) to list visible text below
 * WCAG AA: 4.5:1 for normal text, 3:1 for large text (24 px, or 18.7 px bold).
 * Backgrounds are composited up the tree (alpha included); pictures behind
 * cards count as the page canvas, which is why cards over art are kept opaque.
 */
function check() {
  const cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = (c) => {
    cv.clearRect(0, 0, 1, 1);
    cv.fillStyle = "#000";
    cv.fillStyle = c;
    cv.fillRect(0, 0, 1, 1);
    const d = cv.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const over = (top, under) => {
    const a = top[3];
    return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1);
  };
  const lum = ([r, g, b]) => {
    const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const canvas = rgba(getComputedStyle(document.body).backgroundColor);
  const base = canvas[3] ? canvas : rgba(getComputedStyle(document.documentElement).getPropertyValue("--color-canvas") || "#fff");
  const bgOf = (el) => {
    const stack = [];
    for (let e = el; e; e = e.parentElement) {
      const c = rgba(getComputedStyle(e).backgroundColor);
      if (c[3] > 0) stack.push(c);
      if (c[3] >= 1) break;
    }
    let col = [...base.slice(0, 3), 1];
    for (const c of stack.reverse()) col = over(c, col);
    return col;
  };
  const fails = [];
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || !n.textContent.trim() || seen.has(el)) continue;
    seen.add(el);
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    if (!r.width || !r.height || s.visibility === "hidden" || +s.opacity === 0) continue;
    if (el.closest("[aria-hidden='true'],.sr-only,svg")) continue;
    const fg = rgba(s.color);
    const bg = bgOf(el);
    const col = over(fg, bg);
    const L1 = lum(col);
    const L2 = lum(bg);
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(s.fontSize);
    const large = size >= 24 || (size >= 18.66 && +s.fontWeight >= 700);
    if (ratio < (large ? 3 : 4.5))
      fails.push({ text: n.textContent.trim().slice(0, 40), ratio: +ratio.toFixed(2), size });
  }
  return fails;
}
if (typeof module !== "undefined") module.exports = { check };
