// Builds the encrypted data/photos.bin from what tools/blur.py prepared in private/ (never committed).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { randomBytes, createCipheriv } from 'node:crypto';
const list = JSON.parse(readFileSync('private/photos.json', 'utf8')), names = list.names ?? [], blobs = [], seen = new Set(); let at = 0;
const add = name => { const b = readFileSync('private/' + name); blobs.push(b); const f = { name, at, size: b.length }; at += b.length; return f; };
const photos = [];
for (const p of list.photos) {
  if (!p.id) throw new Error(`${p.file}: run tools/blur.py first`);
  if (seen.has(p.id)) { console.log(`Skipped ${p.file}: same picture twice`); continue; }
  seen.add(p.id);
  photos.push({ id: p.id, file: add(`blurred/${p.id}.jpg`), clear: add(`clear/${p.id}.jpg`), answer: p.answer ?? '', place: p.place ?? '', prompt: p.prompt ?? 'who' });
}
const head = Buffer.from(JSON.stringify({ version: randomBytes(6).toString('hex'), names, photos }));
const len = Buffer.alloc(4); len.writeUInt32BE(head.length);
if (!existsSync('private/key.txt')) writeFileSync('private/key.txt', randomBytes(32).toString('base64url'));
const key = readFileSync('private/key.txt', 'utf8').trim(), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), iv);
mkdirSync('data', { recursive: true });
const out = Buffer.concat([iv, c.update(Buffer.concat([len, head, ...blobs])), c.final(), c.getAuthTag()]);
writeFileSync('data/photos.bin', out);
console.log(`Packed ${photos.length} photos, ${(out.length / 1e6).toFixed(1)} MB. Host link: host.html#k=${key}`);
