// Photos and videos live in this browser (IndexedDB), and nowhere else.
let dbp;
const open = () => dbp ??= new Promise((res, rej) => {
  const r = indexedDB.open('unwrapped', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('photos', { keyPath: 'id' }); r.result.createObjectStore('slides', { keyPath: 'id' }); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const run = async (store, mode, f) => {
  const db = await open();
  return new Promise((res, rej) => {
    const tx = db.transaction(store, mode), r = f(tx.objectStore(store));
    tx.oncomplete = () => res(r.result); tx.onerror = tx.onabort = () => rej(tx.error);
  });
};
export const all = async s => (await run(s, 'readonly', o => o.getAll())).sort((a, b) => a.at - b.at);
export const put = (s, v) => run(s, 'readwrite', o => o.put(v));
export const del = (s, id) => run(s, 'readwrite', o => o.delete(id));
export const clear = s => run(s, 'readwrite', o => o.clear());
export const load = (k, d) => { try { return JSON.parse(localStorage.getItem('uw.' + k)) ?? d; } catch { return d; } };
export const save = (k, v) => localStorage.setItem('uw.' + k, JSON.stringify(v));

const isHeic = f => /\.(heic|heif)$/i.test(f.name) || /hei[cf]/.test(f.type);
export const isVideo = f => f.type.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(f.name);

async function decode(file) {
  const url = URL.createObjectURL(file);
  try { const i = new Image(); i.src = url; await i.decode(); return i; }
  finally { setTimeout(() => URL.revokeObjectURL(url), 5000); }
}
// Any picture in, a right-way-up JPEG of sensible size out (with no location data left in it).
export async function importImage(file, max = 2200, quality = 0.88) {
  let img;
  try { img = await decode(file); }
  catch (e) {
    if (!isHeic(file)) throw e;
    const { heicTo } = await import('../vendor/heic-to.min.js');
    img = await decode(await heicTo({ blob: file, type: 'image/jpeg', quality: 0.9 }));
  }
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', quality));
  return { blob, w: c.width, h: c.height };
}
// A video is kept as it is, but only if this browser can really show a frame of it.
export function checkVideo(file) {
  return new Promise((res, rej) => {
    const v = document.createElement('video'), url = URL.createObjectURL(file);
    const end = ok => { clearTimeout(t); v.onloadeddata = v.onerror = null; const good = ok && v.videoWidth > 0; v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); good ? res() : rej(new Error('video')); };
    const t = setTimeout(() => end(false), 15000);
    v.muted = true; v.preload = 'auto'; v.onloadeddata = () => end(true); v.onerror = () => end(false); v.src = url;
  });
}
