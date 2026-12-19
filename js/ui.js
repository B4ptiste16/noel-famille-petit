import { qrcode } from '../vendor/qrcode.mjs';
// Builds DOM safely: names typed on phones are only ever inserted as text.
export function h(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(x => x != null && x !== false));
  return el;
}
export const $ = s => document.querySelector(s);
export function qr(text) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), m = 3, S = n + m * 2; let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
  const box = h('div.qr', { role: 'img', 'aria-label': 'QR code to join' });
  box.innerHTML = `<svg viewBox="0 0 ${S} ${S}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${S}v${S}H0z"/><path fill="#08291f" d="${d}"/></svg>`;
  return box;
}
// The string of fairy lights. It is also the timer: bulbs go out as time runs out.
const COLOURS = ['#ff5d6c', '#ffd166', '#8ee3b5', '#ffb3c6', '#7cc8ff'];
export function lights(count = 24, sag = 34) {
  const W = count * 42, H = 70, swags = Math.max(2, Math.round(count / 6)), sw = W / swags;
  const y = x => { const u = (x % sw) / sw; return 6 + sag * 4 * u * (1 - u); };
  let wire = ''; for (let x = 0; x <= W; x += 4) wire += `${x ? 'L' : 'M'}${x} ${y(x).toFixed(1)}`;
  let bulbs = '';
  for (let i = 0; i < count; i++) {
    const x = (i + .5) * W / count;
    bulbs += `<g class="bulb" style="--c:${COLOURS[i % COLOURS.length]};--i:${i}" transform="translate(${x.toFixed(1)} ${y(x).toFixed(1)})"><rect x="-2.6" y="-1" width="5.2" height="6" rx="1" fill="#062219"/><path d="M0 5c5 4 6.5 9 0 18c-6.5-9-5-14 0-18z"/></g>`;
  }
  const el = h('div.lights', { 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}"><path d="${wire}" fill="none" stroke="#062219" stroke-width="2.2"/>${bulbs}</svg>`;
  const bs = [...el.querySelectorAll('.bulb')];
  el.set = left => { const on = Math.ceil(left * count - 1e-6); bs.forEach((b, i) => b.classList.toggle('off', i >= on)); el.classList.toggle('hurry', left > 0 && left < .25); };
  return el;
}
export function snow(host, n = 60) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = h('canvas.snow', { 'aria-hidden': 'true' }); host.prepend(c);
  const x = c.getContext('2d');
  const f = Array.from({ length: n }, () => ({ x: Math.random(), y: Math.random(), r: 1 + Math.random() * 3.5, v: .02 + Math.random() * .05, p: Math.random() * 6 }));
  let last = performance.now();
  const step = t => {
    if (!c.isConnected) return;
    const W = c.clientWidth, H = c.clientHeight, dt = Math.max(0, Math.min(.1, (t - last) / 1000)); last = t;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    x.clearRect(0, 0, W, H); x.fillStyle = 'rgba(255,255,255,.75)';
    for (const s of f) { s.y += s.v * dt; if (s.y > 1.02) { s.y = -.02; s.x = Math.random(); } x.beginPath(); x.arc((s.x + Math.sin(t / 2500 + s.p) * .012) * W, s.y * H, s.r * H / 900, 0, 7); x.fill(); }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
let ac, muted = false;
export const sound = {
  unlock() { try { ac ??= new AudioContext(); ac.resume(); } catch {} },
  mute(v) { muted = v; },
  play(notes, type = 'triangle', gain = .12) {
    if (!ac || muted) return;
    for (const [f, at, len] of notes) {
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at;
      o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + len);
      o.connect(g).connect(ac.destination); o.start(t); o.stop(t + len + .02);
    }
  },
  join() { this.play([[784, 0, .25], [1047, .09, .4]]); },
  tick() { this.play([[660, 0, .12]]); },
  go() { this.play([[988, 0, .15], [1319, .1, .5]]); },
  lock() { this.play([[1568, 0, .18]], 'sine', .06); },
  // Opening notes of Jingle Bells (1857, public domain)
  reveal() { this.play([[659, 0, .18], [659, .18, .18], [659, .36, .4]]); },
  final() { this.play([[659, 0, .2], [659, .2, .2], [659, .4, .4], [659, .8, .2], [659, 1, .2], [659, 1.2, .4], [659, 1.6, .2], [784, 1.8, .2], [523, 2, .3], [587, 2.3, .12], [659, 2.4, .9]]); },
};
let want = false;
const grab = async () => { if (want && document.visibilityState === 'visible') try { await navigator.wakeLock?.request('screen'); } catch {} };
export function keepAwake() { if (!want) { want = true; document.addEventListener('visibilitychange', grab); } grab(); }
