// Draws a photo as it was given. If a clear version came with it, the reveal fades to that one.
const open = async blob => {
  const url = URL.createObjectURL(blob), img = new Image();
  try { img.src = url; await img.decode(); return img; } finally { URL.revokeObjectURL(url); }
};
export class Stage {
  constructor(el) { this.el = el; this.x = el.getContext('2d'); }
  async load(p, maxSide = 1800) {
    [this.img, this.clear] = await Promise.all([open(p.blob), p.clear && open(p.clear)]);
    const k = Math.min(1, maxSide / Math.max(p.w, p.h));
    this.el.width = Math.round(p.w * k); this.el.height = Math.round(p.h * k);
  }
  draw(shown = 0) {
    const { x, img, clear, el: { width: W, height: H } } = this;
    x.globalAlpha = 1; x.drawImage(img, 0, 0, W, H);
    if (!clear || !shown) return;
    const w = clear.naturalWidth, h = clear.naturalHeight, k = Math.min(W / w, H / h);
    x.globalAlpha = shown; x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.drawImage(clear, (W - w * k) / 2, (H - h * k) / 2, w * k, h * k); x.globalAlpha = 1;
  }
}
