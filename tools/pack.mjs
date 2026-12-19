// Builds the encrypted data/photos.bin and data/slides.bin from what tools/blur.py prepared in private/
// (never committed). `node tools/pack.mjs slides` rebuilds only the slideshow.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { randomBytes, createCipheriv } from 'node:crypto';
const only = process.argv[2];
function write(file, head, blobs) {
  const json = Buffer.from(JSON.stringify(head)), len = Buffer.alloc(4); len.writeUInt32BE(json.length);
  if (!existsSync('private/key.txt')) writeFileSync('private/key.txt', randomBytes(32).toString('base64url'));
  const key = readFileSync('private/key.txt', 'utf8').trim(), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), iv);
  mkdirSync('data', { recursive: true });
  const out = Buffer.concat([iv, c.update(Buffer.concat([len, json, ...blobs])), c.final(), c.getAuthTag()]);
  writeFileSync('data/' + file, out);
  console.log(`${file}: ${(out.length / 1e6).toFixed(1)} MB. Host link: host.html#k=${key}`);
}
function collect() {
  const blobs = []; let at = 0;
  return { blobs, add: name => { const b = readFileSync('private/' + name); blobs.push(b); const f = { name, at, size: b.length }; at += b.length; return f; } };
}

if (only !== 'slides') {
  const list = JSON.parse(readFileSync('private/photos.json', 'utf8')), names = list.names ?? [], seen = new Set(), photos = [], { blobs, add } = collect();
  for (const p of list.photos) {
    if (!p.id) throw new Error(`${p.file}: run tools/blur.py first`);
    if (seen.has(p.id)) { console.log(`Skipped ${p.file}: same picture twice`); continue; }
    seen.add(p.id);
    photos.push({ id: p.id, file: add(`blurred/${p.id}.jpg`), clear: add(`clear/${p.id}.jpg`), answer: p.answer ?? '', place: p.place ?? '', prompt: p.prompt ?? 'who' });
  }
  console.log(`Packed ${photos.length} photos`);
  write('photos.bin', { version: randomBytes(6).toString('hex'), names, photos }, blobs);
}
if (only !== 'photos' && existsSync('private/show')) {
  const { blobs, add } = collect();
  const slides = readdirSync('private/show').sort().map(n => ({ id: 'show-' + n.slice(4, -4), file: add('show/' + n) }));
  console.log(`Packed ${slides.length} slideshow pictures`);
  write('slides.bin', { slides }, blobs);
}
