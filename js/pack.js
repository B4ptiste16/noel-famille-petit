// The family photos are published as one encrypted file. Only the host link holds the key.
// Layout once decrypted: header length (4 bytes), JSON header, then the image files end to end.
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function unpack(secret, name) {
  const r = await fetch(`data/${name}.bin`, { cache: 'no-cache' });
  if (!r.ok) throw new Error('missing');
  const d = new Uint8Array(await r.arrayBuffer());
  const key = await crypto.subtle.importKey('raw', unb64(secret), 'AES-GCM', false, ['decrypt']);
  const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: d.slice(0, 12) }, key, d.slice(12));
  const n = new DataView(raw).getUint32(0), head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, n)));
  const file = f => f && new File([new Uint8Array(raw, 4 + n + f.at, f.size)], f.name);
  return { head, file };
}
export async function openPack(secret) {
  const { head, file } = await unpack(secret, 'photos');
  return { version: head.version, names: head.names, photos: head.photos.map(p => ({ ...p, file: file(p.file), clear: file(p.clear) })) };
}
export async function openSlides(secret) {
  const { head, file } = await unpack(secret, 'slides');
  return head.slides.map(s => ({ id: s.id, file: file(s.file) }));
}
