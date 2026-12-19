import { connect, rid, cleanCode } from './net.js';
import { importImage } from './store.js';
import { h, $, lights, snow, keepAwake } from './ui.js';
const code = cleanCode(location.hash.slice(1)), app = $('#app'), CHUNK = 15000, WAIT = 5000, waiting = new Map();
addEventListener('hashchange', () => location.reload());
let net = null, heard = 0, allowed = true, queue = [], working = false;

const note = h('p.note', { hidden: true, role: 'status' }), list = h('ul.sends');
const input = h('input', { type: 'file', accept: 'image/*,.heic,.heif', multiple: true, onchange: e => { const f = [...e.target.files]; e.target.value = ''; add(f); } });
app.append(lights(12), h('main', {}, h('h2', {}, 'Add your photos to the TV'), note,
  h('label.btn.big.pickfile', {}, input, 'Choose photos'), list, h('a.btn.quiet', { href: 'play.html#' + code }, 'Join the guessing game')));
snow(app, 30);

function status() {
  const lost = Date.now() - heard > 10000;
  note.hidden = !lost && allowed;
  note.textContent = code.length < 6 ? 'This link is incomplete. Scan the QR code on the TV again.' : !allowed ? 'The host has turned off guest photos.' : heard ? 'Lost the TV. Reconnecting…' : 'Looking for the TV…';
  input.disabled = !allowed || code.length < 6;
}
function add(files) {
  keepAwake();
  for (const file of files) {
    const label = h('span', {}, 'Waiting'), bar = h('progress', { max: 1, value: 0 }), img = h('img', { alt: '' });
    const job = { file, label, bar, img, row: h('li', {}, img, h('div', {}, label, bar)) };
    list.prepend(job.row); queue.push(job);
  }
  work();
}
async function work() {
  if (working) return; working = true;
  for (let job; job = queue.shift();) {
    try {
      job.label.textContent = 'Preparing';
      const { blob } = await importImage(job.file, 1600, .82);
      job.img.src = URL.createObjectURL(blob);
      job.label.textContent = 'Sending';
      await upload(new Uint8Array(await blob.arrayBuffer()), p => job.bar.value = p);
      job.label.textContent = 'On its way to the TV'; job.row.className = 'ok';
    } catch (e) {
      job.label.textContent = e.message === 'off' ? 'Guest photos are turned off' : e.message === 'full' ? 'The slideshow is full' : 'This photo could not be added'; job.row.className = 'bad';
    }
    job.bar.remove(); job.file = null;
  }
  working = false;
}
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
// Sends a photo in pieces. The laptop answers with the pieces it has, so anything lost is sent again.
function upload(bytes, progress) {
  const id = rid(12), n = Math.ceil(bytes.length / CHUNK), sent = new Map(), tries = new Map(); let have = new Set();
  return new Promise((res, rej) => {
    const finish = f => { clearInterval(t); waiting.delete(id); f(); };
    const pump = () => {
      const now = Date.now(); let busy = 0;
      for (let i = 0; i < n; i++) if (!have.has(i) && now - (sent.get(i) ?? 0) < WAIT) busy++;
      const send = i => { const k = tries.get(i) ?? 0; tries.set(i, k + 1); sent.set(i, now); net?.send({ t: 'photo', id, i, n, d: b64(bytes.subarray(i * CHUNK, (i + 1) * CHUNK)) }, k); }; // each retry switches relay
      for (let i = 0; i < n && busy < 4; i++) if (!have.has(i) && now - (sent.get(i) ?? 0) >= WAIT) { send(i); busy++; }
      if (have.size === n && now - sent.get(0) > 6000) send(0); // everything arrived but no "saved" yet: ask again
    };
    waiting.set(id, m => {
      if (m.done) return finish(res);
      if (m.bad) return finish(() => rej(new Error(m.bad)));
      have = new Set(m.have); progress(have.size / n); pump();
    });
    const t = setInterval(pump, 700); pump();
  });
}
if (code.length === 6) connect(code, 'play', { onMessage(m) {
  if (m.t === 'state') { heard = Date.now(); allowed = m.add !== 0; status(); }
  if (m.t === 'got') { heard = Date.now(); waiting.get(m.id)?.(m); }
} }).then(n => net = n, () => { note.textContent = 'This browser could not connect. Try Safari or Chrome.'; });
setInterval(status, 2000); status();
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && net?.wake());
addEventListener('beforeunload', e => { if (working) e.preventDefault(); });
