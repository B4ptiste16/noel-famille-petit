// Phones and laptop talk through two free public MQTT relays at once, so either can fail.
// Everything is encrypted with a key derived from the room code. Game photos are never sent;
// photos that guests add to the slideshow are, in encrypted pieces.
import mqtt from '../vendor/mqtt.esm.js';
// Fastest first: photos go through the first one that is up. EMQX slows down and drops big messages.
const RELAYS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt'];
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const rid = (n = 10) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => ALPHABET[b % ALPHABET.length]).join('');
export const cleanCode = s => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

async function derive(code) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('unwrapped-v1'), iterations: 150000 }, base, 384));
  return {
    topic: 'unwrapped1/' + Array.from(bits.slice(0, 16), b => b.toString(16).padStart(2, '0')).join(''),
    key: await crypto.subtle.importKey('raw', bits.slice(16), 'AES-GCM', false, ['encrypt', 'decrypt']),
  };
}

// role 'host' hears the phones; role 'play' hears the host.
export async function connect(code, role, { onMessage, onStatus }) {
  const { topic, key } = await derive(code);
  const inbox = `${topic}/${role === 'host' ? 'up' : 'down'}`, outbox = `${topic}/${role === 'host' ? 'down' : 'up'}`;
  const seen = new Set(), live = new Set();
  const clients = RELAYS.map(url => {
    const c = mqtt.connect(url, { protocolVersion: 4, clientId: 'uw' + rid(16), clean: true, keepalive: 20, connectTimeout: 12000, reconnectPeriod: 2000, queueQoSZero: false });
    const down = () => { if (live.delete(url)) onStatus?.(live.size); };
    c.on('connect', () => c.subscribe(inbox, { qos: 0 }, err => { if (!err) { live.add(url); onStatus?.(live.size); } }));
    c.on('close', down); c.on('offline', down); c.on('error', () => {});
    c.on('message', async (_, data) => {
      try {
        const d = new Uint8Array(data);
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: d.slice(0, 12) }, key, d.slice(12));
        const m = JSON.parse(new TextDecoder().decode(plain));
        if (seen.has(m._)) return;
        seen.add(m._); if (seen.size > 800) seen.delete(seen.values().next().value);
        onMessage(m);
      } catch { /* not ours */ }
    });
    return c;
  });
  return {
    // Pass a number as 'via' to use just one relay (0 is the fastest): photos are too big to send twice.
    async send(msg, via) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify({ ...msg, _: rid(12) }))));
      const out = new Uint8Array(12 + body.length); out.set(iv); out.set(body, 12);
      const up = clients.filter(c => c.connected);
      for (const c of via === undefined ? up : up.slice(via % up.length).slice(0, 1)) c.publish(outbox, out, { qos: 0 });
    },
    wake() { for (const c of clients) if (!c.connected) c.reconnect(); },
    close() { for (const c of clients) c.end(true); },
  };
}
