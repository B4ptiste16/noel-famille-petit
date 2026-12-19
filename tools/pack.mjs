// Builds data/photos.bin from private/photos.json:
// { "names": ["Ana"], "photos": [{ "file": "1.jpg", "answer": "Ana", "clear": "1-clear.jpg", "prompt": "whose" }] }
// "clear" (shown at the reveal) and "prompt" are optional. private/ is never committed.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { randomBytes, createCipheriv } from 'node:crypto';
const list = JSON.parse(readFileSync('private/photos.json', 'utf8')), blobs = []; let at = 0;
const add = name => { if (!name) return; const b = readFileSync('private/' + name); blobs.push(b); const f = { name, at, size: b.length }; at += b.length; return f; };
for (const p of list.photos) if (!list.names.includes(p.answer)) throw new Error(`${p.file}: "${p.answer}" is not in names`);
const head = Buffer.from(JSON.stringify({ version: randomBytes(6).toString('hex'), names: list.names, photos: list.photos.map(p => ({ file: add(p.file), clear: add(p.clear), answer: p.answer, prompt: p.prompt ?? 'who' })) }));
const len = Buffer.alloc(4); len.writeUInt32BE(head.length);
if (!existsSync('private/key.txt')) writeFileSync('private/key.txt', randomBytes(32).toString('base64url'));
const key = readFileSync('private/key.txt', 'utf8').trim(), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), iv);
mkdirSync('data', { recursive: true });
writeFileSync('data/photos.bin', Buffer.concat([iv, c.update(Buffer.concat([len, head, ...blobs])), c.final(), c.getAuthTag()]));
console.log(`Packed ${list.photos.length} photos. Host link: host.html#k=${key}`);
