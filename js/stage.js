// Draws a photo partly hidden: either a close crop, or a soft blur over one area.
export const DEFAULTS = { fx: .5, fy: .42, size: .4 };
export const ellipse = p => ({ rx: p.size * .7, ry: p.size * 1.05 });
// The crop, as fractions of the picture. It eases out over the round so it gets easier.
export function crop(p, progress = 0) {
  const s = Math.min(1, p.size * (1 + .6 * progress)), c = f => Math.min(1 - s, Math.max(0, f - s / 2));
  return { x: c(p.fx), y: c(p.fy), s };
}
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });

// Shrink to a handful of pixels, then grow back in smooth doublings. Works in every browser.
function blurred(img, w, h, smallW) {
  let c = canvas(smallW, Math.max(2, smallW * h / w));
  // Halve repeatedly on the way down so that every source pixel is averaged in.
  let src = img, sw = w, sh = h;
  while (sw / 2 > c.width) { const n = canvas(sw / 2, sh / 2); n.getContext('2d').drawImage(src, 0, 0, n.width, n.height); src = n; sw = n.width; sh = n.height; }
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  while (c.width < w / 2) { const n = canvas(c.width * 2, c.height * 2), x = n.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, n.width, n.height); c = n; }
  const out = canvas(w, h); out.getContext('2d').drawImage(c, 0, 0, out.width, out.height);
  return out;
}
export class Stage {
  constructor(el) { this.el = el; this.x = el.getContext('2d'); }
  async load(photo, maxSide = 1400) {
    const url = URL.createObjectURL(photo.blob), img = new Image();
    try { img.src = url; await img.decode(); } finally { URL.revokeObjectURL(url); }
    this.set(img, photo, maxSide);
  }
  set(img, photo, maxSide = 1400) {
    const k = Math.min(1, maxSide / Math.max(photo.w, photo.h));
    this.img = img; this.p = photo; this.el.width = Math.round(photo.w * k); this.el.height = Math.round(photo.h * k);
    this.layers = null;
    if (photo.effect === 'blur') {
      const { width: W, height: H } = this.el, e = ellipse(photo);
      this.layers = [4.5, 6.5, 9].map(across => {
        const c = blurred(img, W, H, Math.max(4, Math.round(across / (2 * e.rx)))), x = c.getContext('2d');
        x.globalCompositeOperation = 'destination-in'; x.translate(photo.fx * W, photo.fy * H); x.scale(e.rx * W, e.ry * H);
        const g = x.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, '#000'); g.addColorStop(.82, '#000'); g.addColorStop(1, 'transparent');
        x.fillStyle = g; x.beginPath(); x.arc(0, 0, 1, 0, 7); x.fill();
        return c;
      });
    }
  }
  // progress: 0..1 through the round. shown: 0 hidden .. 1 fully revealed.
  draw(progress, shown = 0) {
    const { x, img, p, el: { width: W, height: H } } = this;
    const full = { w: img.naturalWidth, h: img.naturalHeight };
    if (p.effect === 'blur') {
      x.globalAlpha = 1; x.drawImage(img, 0, 0, W, H);
      const at = Math.min(1.999, progress * 2), i = Math.floor(at), f = at - i;
      x.globalAlpha = 1 - shown; x.drawImage(this.layers[i], 0, 0);
      x.globalAlpha = f * (1 - shown); x.drawImage(this.layers[i + 1], 0, 0); x.globalAlpha = 1;
    } else {
      const c = crop(p, progress), m = (a, b) => a + (b - a) * shown, s = m(c.s, 1);
      x.drawImage(img, m(c.x, 0) * full.w, m(c.y, 0) * full.h, s * full.w, s * full.h, 0, 0, W, H);
    }
  }
}
