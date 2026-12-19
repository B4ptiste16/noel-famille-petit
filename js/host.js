import { Game, makeChoices, shuffle, norm, cleanName } from './game.js';
import { connect, rid } from './net.js';
import * as db from './store.js';
import { Stage } from './stage.js';
import { openPack, openSlides } from './pack.js';
import { h, $, qr, lights, snow, sound, keepAwake } from './ui.js';

const app = $('#app');
let names = db.load('names', []);
let cfg = { duration: 20, choices: 6, max: 0, autoNext: false, skipOwn: true, secs: 8, order: 'shuffle', videoSound: false, showQr: true, guests: true, sound: true, ...db.load('cfg', {}) };
let code = db.load('code') ?? rid(6), played = db.load('played', {});
let photos = [], slides = [], tab = 'game', view = 'setup', busy = '', net = null, relays = 0;
let game = new Game(db.load('game')), timer = 0, pushT = 0, raf = 0, stage = null, stopSlides = null, idleT = 0, toastT = 0;
const online = new Map(), thumbs = new Map();
db.save('code', code); sound.mute(!cfg.sound);

const addUrl = () => new URL('add.html#' + code, location.href).href;
const joinUrl = () => new URL('play.html#' + code, location.href).href;
const shortUrl = () => (location.host + location.pathname.replace(/host(\.html)?$/, '')).replace(/\/$/, '');
const saveCfg = () => { db.save('cfg', cfg); sound.mute(!cfg.sound); };
const saveGame = () => db.save('game', game.save());
const saveNames = () => db.save('names', names);
const ready = () => photos.filter(p => names.includes(p.answer));
const num = n => n.toLocaleString('en');
const toast = m => { const t = $('#toast'); t.textContent = m; t.className = 'on'; clearTimeout(toastT); toastT = setTimeout(() => t.className = '', 6000); };
const thumb = (p, blob = p.blob, k = p.id) => { if (!thumbs.has(k)) thumbs.set(k, URL.createObjectURL(blob)); return thumbs.get(k); };
const forget = id => { for (const k of [id, id + ':clear']) { if (thumbs.has(k)) URL.revokeObjectURL(thumbs.get(k)); thumbs.delete(k); } };

/* ---------- network ---------- */
const isOn = pid => Date.now() - (online.get(pid) ?? 0) < 14000;
// Numbered, because the two relays can deliver out of order. The first change goes out at once;
// those right behind it are grouped, more so with a crowd, as every phone receives every update.
let seq = Date.now(), pushed = 0;
function push() {
  if (pushT) return;
  const gap = Object.keys(game.players).length > 12 ? 250 : 100;
  pushT = setTimeout(() => { pushT = 0; pushed = performance.now(); net?.send({ ...game.view(pushed), n: ++seq, add: +cfg.guests, go: goLabel() }); }, Math.max(0, pushed + gap - performance.now()));
}
async function openRoom() {
  net?.close(); net = null; relays = 0; const mine = code;
  const n = await connect(code, 'host', {
    onMessage: m => mine === code && onMessage(m),
    onStatus: s => { if (mine === code) { relays = s; paintStatus(); push(); } },
  });
  if (mine !== code) return n.close();
  net = n;
}
function onMessage(m) {
  if (m.t === 'photo') return onPhoto(m);
  if (typeof m.pid !== 'string') return;
  const was = isOn(m.pid), known = !!game.players[m.pid];
  if (m.t === 'hello') {
    if (!game.join(m.pid, m.name)) return;
    online.set(m.pid, Date.now());
    if (!known) { saveGame(); sound.join(); }
    push(); paintPeople();
  } else if (!known) push();
  else if (m.t === 'next') { // only from the leader, and only for the screen they were looking at
    online.set(m.pid, Date.now());
    if (m.pid === game.leader && m.st === game.step && goLabel()) go();
    push();
  } else if (m.t === 'ping') { online.set(m.pid, Date.now()); if (!was) paintPeople(); }
  else if (m.t === 'guess') {
    online.set(m.pid, Date.now());
    const r = game.guess(m.pid, m.qid, m.choice, m.el, performance.now());
    push();
    if (!r) return;
    saveGame(); sound.lock(); paintPeople();
    if (r !== 'wrong' && game.allDone(Object.keys(game.players).filter(isOn))) { clearTimeout(timer); timer = setTimeout(reveal, 900); }
  }
}
// Photos that guests send to the slideshow arrive in pieces, in any order.
const incoming = new Map(), saved = new Set(), MAX_PIECES = 200, MAX_SLIDES = 1000;
let fresh = [];
async function onPhoto({ id, i, n, d }) {
  if (typeof id !== 'string' || id.length > 20 || typeof d !== 'string' || d.length > 24000) return;
  if (!Number.isInteger(n) || n < 1 || n > MAX_PIECES || !Number.isInteger(i) || i < 0 || i >= n) return;
  const reply = r => net?.send({ t: 'got', id, ...r });
  if (saved.has(id)) return reply({ done: 1 });
  if (!cfg.guests) return reply({ bad: 'off' });
  if (slides.length >= MAX_SLIDES) return reply({ bad: 'full' });
  for (const [k, u] of incoming) if (Date.now() - u.at > 120000) incoming.delete(k);
  if (!incoming.has(id)) { if (incoming.size >= 40) return; incoming.set(id, { n, parts: new Map(), at: 0, saving: false }); }
  const u = incoming.get(id); if (u.n !== n) return;
  u.at = Date.now();
  if (!u.parts.has(i)) try { u.parts.set(i, Uint8Array.from(atob(d), c => c.charCodeAt(0))); } catch { return; }
  reply({ have: [...u.parts.keys()] });
  if (u.parts.size < n || u.saving) return;
  u.saving = true;
  try {
    // Redrawing the picture proves that it really is one.
    const { blob } = await db.importImage(new Blob(Array.from({ length: n }, (_, k) => u.parts.get(k)), { type: 'image/jpeg' }), 1600);
    const s = { id: rid(), at: Date.now(), video: false, guest: true, blob };
    await db.put('slides', s); slides.push(s); saved.add(id); reply({ done: 1 });
    if (view === 'slideshow') { fresh.push(s); stopSlides?.arrived(); }
    else if (view === 'setup' && tab === 'slides' && !busy) setup();
  } catch (e) { console.warn(e); reply({ bad: 'photo' }); }
  incoming.delete(id);
}
setInterval(() => { push(); paintPeople(); }, 3000);
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && net?.wake());
function kick(pid) {
  if (!confirm(`Take ${game.players[pid]?.name} out of the room? Their score is lost.`)) return;
  net?.send({ t: 'kick', pid }); game.remove(pid); online.delete(pid); saveGame(); push(); paintPeople();
}
function newRoom() {
  if (!confirm('Make a new room code? Everyone will have to scan again, and scores are cleared.')) return;
  code = rid(6); db.save('code', code); game = new Game(); online.clear(); saveGame(); openRoom(); setup();
}

/* ---------- setup ---------- */
const field = (label, ctl) => h('label.field', {}, h('span', {}, label), ctl);
const pick = (k, opts) => h('select', { onchange: e => { cfg[k] = opts[e.target.selectedIndex][0]; saveCfg(); } }, opts.map(([v, t]) => h('option', { value: v, selected: cfg[k] === v }, t)));
const check = (k, label) => h('label.check', {}, h('input', { type: 'checkbox', checked: cfg[k], onchange: e => { cfg[k] = e.target.checked; saveCfg(); if (k === 'guests') { push(); setup(); } } }), label);
function setup() {
  stop(); view = 'setup'; document.body.className = 'host';
  if (document.fullscreenElement) document.exitFullscreen();
  const top = window.scrollY;
  app.replaceChildren(h('div.setup', {},
    h('header.bar', {}, h('h1', {}, 'Noël Famille Petit'),
      h('nav', {}, [['game', 'Guessing game'], ['slides', 'Slideshow']].map(([id, t]) => h('button' + (tab === id ? '.on' : ''), { onclick: () => { tab = id; setup(); } }, t))),
      h('span', { id: 'status' })),
    busy && h('p.busy', {}, busy),
    tab === 'game' ? gameTab() : slidesTab()));
  paintStatus(); paintCounts(); window.scrollTo(0, top);
}
function paintStatus() {
  const s = $('#status'), w = $('#offline');
  if (s) { s.textContent = relays ? `Room ${code} is open` : 'Connecting…'; s.className = relays ? 'ok' : ''; }
  if (w) w.hidden = relays > 0;
}
function dropzone(label, hint, accept, fn) {
  const over = on => e => { e.preventDefault(); e.currentTarget.classList.toggle('over', on); };
  return h('label.drop', { ondragover: over(true), ondragleave: over(false), ondrop: e => { over(false)(e); fn([...e.dataTransfer.files]); } },
    h('input', { type: 'file', multiple: true, accept, onchange: e => { const f = [...e.target.files]; e.target.value = ''; fn(f); } }), h('b', {}, label), h('span', {}, hint));
}
// A drop that misses the box must not make the browser leave the page.
for (const ev of ['dragover', 'drop']) addEventListener(ev, e => e.preventDefault());

function gameTab() {
  const add = h('input', { id: 'addname', placeholder: 'Add names, separated by commas', 'aria-label': 'Names', autocomplete: 'off' });
  const addNames = e => {
    e.preventDefault();
    for (const x of add.value.split(/[,;\n]/)) { const c = cleanName(x); if (c && !names.some(y => norm(y) === norm(c))) names.push(c); }
    saveNames(); setup(); $('#addname').focus();
  };
  const dropName = x => { if (photos.some(p => p.answer === x) && !confirm(`${x} is the answer to some photos. Remove anyway?`)) return; names = names.filter(y => y !== x); saveNames(); setup(); };
  return [
    h('section', {}, h('h2', {}, 'Who could be in the photos?'),
      h('form.row', { onsubmit: addNames }, add, h('button.btn', {}, 'Add')),
      h('div.chips', {}, names.map(x => h('span.chip', {}, x, h('button', { 'aria-label': `Remove ${x}`, onclick: () => dropName(x) }, '×'))))),
    h('section', {}, h('h2', {}, 'Photos to guess'),
      !photos.length && !busy && h('p', {}, 'No photos yet. Open the private host link to load them.'),
      h('p.warn', { id: 'todo' }),
      h('div.grid', {}, photos.map(card))),
    h('section', {}, h('h2', {}, 'Rules'), h('div.fields', {},
      field('Time per photo', pick('duration', [[10, '10 seconds'], [15, '15 seconds'], [20, '20 seconds'], [30, '30 seconds'], [45, '45 seconds']])),
      field('Names to choose from', pick('choices', [[4, '4 names'], [6, '6 names'], [8, '8 names'], [0, 'Everyone']])),
      field('Photos per game', pick('max', [[0, 'All of them'], [5, '5'], [10, '10'], [15, '15'], [20, '20'], [30, '30']])),
      check('autoNext', 'Move on without waiting for Next'), check('skipOwn', 'Players sit out their own photo'), check('sound', 'Sound effects')),
      h('button.link', { onclick: newRoom }, 'Make a new room code')),
    h('footer.start', {}, h('p', { id: 'count' }), h('button.btn.big', { id: 'showtv', onclick: () => { fullscreen(); lobby(); } }, 'Show on the TV'))];
}
// Kept apart from the page itself, so that naming a photo never redraws the list being worked through.
function paintCounts() {
  const warn = $('#todo'); if (!warn) return;
  const n = ready().length, todo = photos.length - n, people = Object.keys(game.players).length, ok = n > 0 && names.length > 1;
  warn.hidden = !todo; warn.textContent = todo === 1 ? '1 photo still needs a name before it can be played.' : `${todo} photos still need a name before they can be played.`;
  $('#count').textContent = ok ? `${n} ${n === 1 ? 'photo' : 'photos'} ready, ${people} ${people === 1 ? 'player' : 'players'} in the room` : 'Add at least two names and one named photo.';
  $('#showtv').disabled = !ok;
}
const cleanPlace = s => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
function card(p) {
  const keep = () => db.put('photos', p).catch(() => toast('This browser could not save that. Free some disk space.'));
  const setAnswer = e => { p.answer = names[e.target.selectedIndex - 1] ?? ''; e.target.closest('.card').classList.toggle('todo', !p.answer); paintCounts(); keep(); };
  const setPlace = e => { p.place = cleanPlace(e.target.value); keep(); };
  const remove = async () => { if (!confirm('Delete this photo from the game?')) return; await db.del('photos', p.id); db.save('dropped', [...db.load('dropped', []), p.id]); photos = photos.filter(q => q !== p); forget(p.id); setup(); };
  const asks = () => p.prompt === 'whose' ? 'Whose is this?' : 'Who is this?', flip = e => { p.prompt = p.prompt === 'whose' ? 'who' : 'whose'; e.currentTarget.textContent = asks(); keep(); };
  return h('article.card' + (names.includes(p.answer) ? '' : '.todo'), {},
    h('div.pic', {}, h('img', { src: p.clear ? thumb(p, p.clear, p.id + ':clear') : thumb(p), alt: '' }), p.clear && h('img.inset', { src: thumb(p), alt: 'Blurred version' }),
      h('button.ask', { title: 'Change the question', onclick: flip }, asks())),
    h('div.row', {}, h('select', { 'aria-label': 'Who is it?', onchange: setAnswer }, h('option', {}, 'Who is it?'), names.map(x => h('option', { selected: p.answer === x }, x))),
      h('button.x', { 'aria-label': 'Delete photo', onclick: remove }, '×')),
    h('input', { className: 'place', placeholder: 'Town', 'aria-label': 'Town', maxLength: 40, autocomplete: 'off', value: p.place ?? '', oninput: setPlace }));
}
async function importAll(files, one, what) {
  if (busy || !files.length) return;
  const bad = []; navigator.storage?.persist?.();
  for (const [i, f] of files.entries()) {
    busy = `Adding ${what} ${i + 1} of ${files.length}…`; const b = $('.busy'); if (b) b.textContent = busy; else if (view === 'setup') setup();
    try { await one(f, Date.now() + i / 1000); } catch (e) { console.warn(f.name, e); bad.push(e?.name === 'QuotaExceededError' ? `${f.name} (no space left)` : f.name); }
  }
  busy = ''; if (view === 'setup') setup();
  if (bad.length) toast(`Could not open ${bad.slice(0, 3).join(', ')}${bad.length > 3 ? ` and ${bad.length - 3} more` : ''}.`);
}
// Loads the encrypted photos that were published with the site, once per version.
// The family's slideshow pictures arrive through the same link. Each is taken once, so a removed one stays removed.
async function loadSlides() {
  const secret = db.load('key'); if (!secret) return;
  const got = new Set(db.load('gotSlides', []));
  try {
    const list = await openSlides(secret);
    for (const [at, p] of list.entries()) {
      if (got.has(p.id)) continue;
      const s = { id: p.id, at, video: false, blob: (await db.importImage(p.file)).blob };
      await db.put('slides', s); slides.push(s); got.add(p.id); db.save('gotSlides', [...got]);
      if (view === 'setup' && tab === 'slides' && !busy) setup();
    }
  } catch (e) { if (e.message !== 'missing') { console.warn(e); toast('The slideshow photos could not be loaded. Reload the page to try again.'); } }
}
async function loadPack() {
  const k = new URLSearchParams(location.hash.slice(1)).get('k');
  if (k) { db.save('key', k); history.replaceState(null, '', location.pathname); }
  const secret = db.load('key'); if (!secret) return;
  let pack;
  try { pack = await openPack(secret); }
  catch (e) { if (!photos.length) toast(e.message === 'missing' ? 'The photos are not on the site yet.' : 'Could not open the photos. Check the host link and the internet connection.'); return; }
  if (pack.version === db.load('pack') && photos.length) return;
  const next = [], say = t => { busy = t; const b = $('.busy'); if (b) b.textContent = t; else if (view === 'setup') setup(); };
  try {
    const dropped = db.load('dropped', []);
    for (const [i, p] of pack.photos.entries()) {
      if (dropped.includes(p.id)) continue;
      say(`Loading photo ${i + 1} of ${pack.photos.length}…`);
      const { blob, w, h } = await db.importImage(p.file), clear = p.clear && (await db.importImage(p.clear)).blob;
      next.push({ id: p.id, at: i, blob, w, h, clear, answer: p.answer, place: p.place ?? '', prompt: p.prompt });
    }
    // New photos join the old ones: names and answers already entered on this laptop stay.
    for (const p of next) { const old = photos.find(q => q.id === p.id); if (old) { p.answer = old.answer || p.answer; p.place = old.place || p.place; p.prompt = old.prompt; } }
    photos.forEach(p => forget(p.id)); photos = next;
    for (const x of pack.names) if (!names.some(y => norm(y) === norm(x))) names.push(x);
    saveNames(); await db.clear('photos'); for (const p of next) await db.put('photos', p); db.save('pack', pack.version);
  } catch (e) { console.warn(e); toast('The photos could not be loaded. Reload the page to try again.'); }
  busy = ''; if (view === 'setup') setup();
}
const addSlides = files => importAll(files, async (f, at) => {
  const s = { id: rid(), at, video: db.isVideo(f) };
  if (s.video) { await db.checkVideo(f); s.blob = f; } else s.blob = (await db.importImage(f, 2560)).blob;
  await db.put('slides', s); slides.push(s);
}, 'file');
function slidesTab() {
  const remove = async s => { await db.del('slides', s.id); slides = slides.filter(q => q !== s); forget(s.id); setup(); };
  const removeAll = async () => { if (!confirm(`Remove all ${slides.length} items from the slideshow?`)) return; await db.clear('slides'); slides.forEach(s => forget(s.id)); slides = []; setup(); };
  return [
    h('section', {}, h('h2', {}, 'Photos and videos for the evening'),
      dropzone('Drop photos and videos here, or click to choose', 'They loop on the TV until you stop them.', 'image/*,video/*,.heic,.heif,.mov', addSlides),
      h('div.grid.small', {}, slides.map(s => h('article.card', {}, h('div.pic', {}, s.video ? h('video', { muted: true, preload: 'metadata', src: thumb(s) }) : h('img', { src: thumb(s), alt: '' }), (s.video || s.guest) && h('span', {}, s.video ? 'Video' : 'Guest')),
        h('button.x', { 'aria-label': 'Remove', onclick: () => remove(s) }, '×')))),
      slides.length > 0 && h('button.link', { onclick: removeAll }, 'Remove everything')),
    h('section', {}, h('h2', {}, 'How it plays'), h('div.fields', {},
      field('Time per photo', pick('secs', [[5, '5 seconds'], [8, '8 seconds'], [12, '12 seconds'], [20, '20 seconds'], [30, '30 seconds']])),
      field('Order', pick('order', [['shuffle', 'Shuffled'], ['added', 'As added']])),
      check('guests', 'Guests can add photos from their phones'), check('showQr', 'Show the QR code'), check('videoSound', 'Play sound from videos'))),
    h('footer.start', {}, h('p', {}, slides.length ? `${slides.length} in the slideshow` : cfg.guests ? 'Empty for now. Guests can add the first photo.' : 'Add a photo or a video first.'),
      h('button.btn.big', { disabled: !slides.length && !cfg.guests, onclick: () => { fullscreen(); slideshow(); } }, 'Start the slideshow'))];
}

/* ---------- TV ---------- */
function fullscreen() { sound.unlock(); keepAwake(); document.documentElement.requestFullscreen?.().catch(() => {}); }
function stop() { clearTimeout(timer); cancelAnimationFrame(raf); stopSlides?.(); stopSlides = null; }
function tv(cls, ...kids) {
  stop(); view = cls; $('#toast').className = ''; document.body.className = 'host tv v-' + cls;
  const bulbs = lights(30);
  app.replaceChildren(bulbs, ...kids.flat().filter(Boolean), controls(), h('p', { id: 'offline', hidden: relays > 0 }, 'No internet connection. Phones cannot answer yet.'));
  return bulbs;
}
function controls() {
  const b = (t, f) => h('button', { onclick: f }, t), playing = ['ready', 'question', 'reveal', 'board'].includes(game.phase), show = view === 'slideshow';
  return h('div.controls', {},
    (show || game.phase !== 'lobby') && b('Next (space)', next),
    playing && h('select', { 'aria-label': 'Who leads', onchange: e => { setLeader(e.target.value); e.target.blur(); } }, h('option', { value: '' }, 'No leader'), Object.entries(game.players).map(([id, p]) => h('option', { value: id, selected: id === game.leader }, `${p.name} leads`))),
    playing && b('End game', () => confirm('End the game now and show the winners?') && final()),
    show && b('Remove this one', () => stopSlides?.remove()),
    !playing && !show && (slides.length > 0 || cfg.guests) && b('Slideshow', slideshow), show && ready().length > 0 && b('Go to the game', lobby),
    b('Full screen', () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {})),
    !playing && b('Back to setup', () => { game.phase = 'lobby'; push(); setup(); }));
}
addEventListener('mousemove', () => { document.body.classList.add('awake'); clearTimeout(idleT); idleT = setTimeout(() => document.body.classList.remove('awake'), 2500); });
addEventListener('keydown', e => {
  if (view === 'setup' || e.target.closest?.('button,input,select') || !['Space', 'ArrowRight'].includes(e.code)) return;
  e.preventDefault(); if (!e.repeat) next();
});
const joinCard = (title, url = joinUrl()) => h('div.joincard', {}, qr(url), h('div', {}, h('b', {}, title), h('span', {}, shortUrl()), h('strong', {}, code)));

// The leader's phone shows this on its button. Null means there is nothing to press right now.
const resumable = () => { const left = game.order.slice(game.round); return game.round > 0 && left.length > 0 && left.every(id => ready().some(p => p.id === id)); };
function goLabel() {
  switch (game.phase) {
    case 'question': return 'Show the answer';
    case 'reveal': return game.round >= game.order.length ? 'Next: the winners' : 'Next: leaderboard';
    case 'board': return `Next: photo ${game.round + 1}`;
    case 'final': return 'Back to the lobby';
    case 'lobby': return !ready().length ? null : view === 'lobby' ? (resumable() ? `Resume at photo ${game.round + 1}` : 'Start the game') : view === 'slideshow' ? 'Go to the game' : null;
  }
  return null;
}
function go() { if (view === 'lobby') begin(resumable()); else if (view === 'slideshow') lobby(); else next(); }
function setLeader(pid) { game.leader = game.players[pid] ? pid : null; saveGame(); push(); paintPeople(); paintHint(); }
const waiting = () => cfg.autoNext ? '' : game.players[game.leader] ? `${game.players[game.leader].name} presses Next when everyone is ready` : 'Press space when everyone is ready';
function paintHint() { const x = $('#hint'); if (x) x.textContent = waiting(); }

function lobby() {
  game.phase = 'lobby';
  const going = resumable();
  tv('lobby', h('main', {}, h('div.left', {}, h('h1', {}, 'Noël Famille Petit'), h('p', {}, 'Guess who is hiding in the photo. Two tries. Faster is better.'), h('div', { id: 'people' }),
    h('div.row', {}, going && h('button.btn.big', { onclick: () => begin(true) }, `Resume at photo ${game.round + 1}`), h('button.btn.big' + (going ? '.quiet' : ''), { onclick: () => begin(false) }, going ? 'New game' : 'Start the game'))), joinCard('Scan to join')));
  snow(app); push(); paintPeople();
}
function paintPeople() {
  paintCounts();
  const box = $('#people'); if (!box) return;
  const ids = Object.keys(game.players), label = id => game.players[id].name;
  if (view === 'lobby') {
    // Redraw only when something changed, so that a click is never lost.
    const now = JSON.stringify([game.leader, ids.map(id => [label(id), isOn(id)])]); if (box.dataset.now === now) return; box.dataset.now = now;
    const chip = id => h('span.chip' + (isOn(id) ? '' : '.away') + (id === game.leader ? '.leads' : ''), {},
      h('button.who', { title: 'Choose who leads', 'aria-pressed': String(id === game.leader), onclick: () => setLeader(id === game.leader ? null : id) }, label(id), id === game.leader && ' leads'),
      h('button', { 'aria-label': `Remove ${label(id)}`, onclick: () => kick(id) }, '×'));
    return box.replaceChildren(...[h('h2', {}, ids.length ? `${ids.length} ${ids.length === 1 ? 'player' : 'players'}` : 'Waiting for the first player'),
      ids.length > 0 && h('p', {}, game.players[game.leader] ? `${label(game.leader)} has the Next button on their phone.` : 'Click a name to choose who leads the game.'), h('div.chips' + (ids.length > 14 ? '.many' : ''), {}, ids.map(chip))].filter(Boolean));
  }
  if (view !== 'question') return;
  const inplay = ids.filter(id => isOn(id) && !game.isOwn(id)), done = inplay.filter(id => game.q.by[id]?.done);
  box.replaceChildren(h('strong', {}, `${done.length}/${inplay.length}`), h('span', {}, 'locked in'), h('div.chips', {}, done.map(id => h('span.chip', {}, label(id)))));
}
function begin(resume) {
  sound.unlock();
  if (!Object.keys(game.players).length && !confirm('Nobody has joined yet. Start anyway?')) return;
  if (!resume) {
    const pool = shuffle(ready()).sort((a, b) => (played[a.id] ?? 0) - (played[b.id] ?? 0)); // unseen photos first
    if (!pool.length) return setup();
    game.start(shuffle(cfg.max ? pool.slice(0, cfg.max) : pool).map(p => p.id));
  }
  saveGame(); ask();
}
// The largest size that fits the space while keeping the photo's shape.
function fit(cv, photo) {
  onresize = () => {
    const box = cv.closest('.frame'); if (!box) return;
    const pad = innerHeight * .024, k = Math.min((box.clientWidth - pad) / photo.w, (box.clientHeight - pad) / photo.h);
    cv.style.width = photo.w * k + 'px'; cv.style.height = photo.h * k + 'px';
  };
  onresize();
}
const skipBroken = () => { game.order.splice(game.round, 1); return game.round < game.order.length ? ask() : final(); };
async function ask() {
  clearTimeout(timer);
  const photo = photos.find(p => p.id === game.order[game.round]);
  if (!photo) return skipBroken();
  game.ask({ id: photo.id + rid(4), prompt: photo.prompt, answer: photo.answer, place: photo.place, choices: makeChoices(photo.answer, names, cfg.choices), duration: cfg.duration * 1000, skipOwn: cfg.skipOwn });
  const qid = game.q.id, cv = h('canvas'), st = new Stage(cv);
  try { await st.load(photo); } catch { toast('One photo could not be opened, so it was skipped.'); return skipBroken(); }
  if (game.q?.id !== qid || game.phase !== 'ready') return;
  st.draw();
  const count = h('b', {}, '3'), wrap = h('div.wrap', {}, h('i'), h('i'), count);
  const bulbs = tv('question', h('main', {}, h('div.frame', {}, h('div.photo', {}, cv, wrap)),
    h('aside', {}, h('p', {}, `Photo ${game.round + 1} of ${game.order.length}`), h('h1', {}, photo.prompt === 'whose' ? 'Whose is this?' : 'Who is this?'), h('div', { id: 'people' }), h('div.mini', {}, qr(joinUrl()), h('span', {}, `Join late: ${code}`)))));
  stage = { st, cv, photo, bulbs, wrap }; fit(cv, photo); push(); paintPeople(); sound.tick();
  const down = n => { if (!n) return open(); count.textContent = n; sound.tick(); timer = setTimeout(down, 900, n - 1); };
  timer = setTimeout(down, 900, 2);
}
function open() {
  clearTimeout(timer);
  game.open(performance.now()); push(); sound.go(); stage.wrap.classList.add('open'); paintPeople();
  const { bulbs } = stage, q = game.q; let sec = 5;
  timer = setTimeout(reveal, q.duration);
  const loop = () => {
    const t = Math.min(1, (performance.now() - q.startedAt) / q.duration), left = (1 - t) * q.duration / 1000;
    bulbs.set(1 - t);
    if (left <= sec && sec > 0) { sec--; sound.tick(); }
    raf = requestAnimationFrame(loop);
  };
  loop();
}
function reveal() {
  if (game.phase !== 'question') return;
  const q = game.q, { photo, st, cv } = stage;
  game.reveal(); saveGame(); played[photo.id] = (played[photo.id] ?? 0) + 1; db.save('played', played); push();
  const right = Object.entries(q.by).filter(([id, e]) => e.ok && game.players[id]).sort((a, b) => b[1].gain - a[1].gain);
  const line = ([id, e], i) => h('li', { style: { '--i': i } }, h('span', {}, game.players[id].name), game.players[id].streak > 1 && h('em', {}, `x${game.players[id].streak}`), h('b', {}, `+${num(e.gain)}`));
  tv('reveal', h('main', {}, h('div.frame', {}, h('div.photo', {}, cv)), h('aside', {}, h('p', {}, photo.prompt === 'whose' ? 'It belongs to' : 'It was'), h('h1', {}, q.answer), q.place && h('p.where', {}, q.place),
    h('p.story', {}, photo.prompt === 'whose' ? `${q.answer}, tell us about it!` : q.place ? `${q.answer}, what were you doing there?` : `${q.answer}, what were you doing?`),
    right.length ? h('ol.gains', {}, right.slice(0, 6).map(line), right.length > 6 && h('li', {}, h('span', {}, `and ${right.length - 6} more`))) : h('p', {}, 'Nobody got it!'), h('p.hint', { id: 'hint' }, waiting()))));
  fit(cv, photo); sound.reveal();
  const s = performance.now(), loop = () => { const u = Math.min(1, (performance.now() - s) / 1100); st.draw(1 - (1 - u) ** 3); if (u < 1) raf = requestAnimationFrame(loop); };
  loop();
  if (cfg.autoNext) timer = setTimeout(next, 6500);
}
function board() {
  game.phase = 'board'; push();
  const list = game.ranking().slice(0, 36), cols = list.length > 20 ? 3 : list.length > 8 ? 2 : 1, left = game.order.length - game.round;
  tv('scores', h('main', {}, h('h1', {}, 'Leaderboard'),
    h('ol.ranks' + ['', '.two', '.two.three'][cols - 1], { style: { '--n': Math.ceil(list.length / cols) } }, list.map((p, i) => h('li', { style: { '--i': Math.min(i, 12) } }, h('i', {}, String(p.rank)), h('span', {}, p.name), p.streak > 1 && h('em', {}, `x${p.streak}`), h('b', {}, num(p.score))))),
    h('p', {}, left === 1 ? 'Last photo coming up' : `${left} photos to go`), h('p.hint', { id: 'hint' }, waiting())));
  if (cfg.autoNext) timer = setTimeout(next, 5500);
}
function final() {
  game.phase = 'final'; game.round = game.order.length; saveGame(); push();
  const r = game.ranking(), step = (p, n) => p && h('div.step.s' + n, {}, h('span', {}, p.name), h('b', {}, num(p.score)), h('i', {}, String(p.rank)));
  tv('final', h('main' + (r.length > 12 ? '.many' : ''), {}, h('h1', {}, !r[0]?.score ? 'Merry Christmas!' : r[1]?.score === r[0].score ? 'It is a tie!' : `${r[0].name} wins!`), h('div.podium', {}, step(r[1], 2), step(r[0], 1), step(r[2], 3)),
    r.length > 3 && h('p', {}, r.slice(3, 40).map(p => h('span', {}, `${p.rank}. ${p.name} ${num(p.score)}`))), h('button.btn', { onclick: lobby }, 'Back to the lobby')));
  snow(app, 110); sound.final();
}
function next() {
  if (view === 'slideshow') return stopSlides?.skip();
  switch (game.phase) { // during 'ready' the short countdown just runs
    case 'question': return reveal();
    case 'reveal': return game.round >= game.order.length ? final() : board();
    case 'board': return ask();
    case 'final': return lobby();
  }
}

/* ---------- slideshow ---------- */
function slideshow() {
  if (!slides.length && !cfg.guests) return;
  game.phase = 'lobby'; push(); fresh = [];
  const box = h('div.slides');
  tv('slideshow', box, cfg.showQr && (cfg.guests ? joinCard('Scan to add your photos', addUrl()) : joinCard('Scan to join the game')));
  let list = [], cur = null, t = 0, dead = false, turn = 0, fails = 0;
  const drop = f => { if (!f) return; f.el.querySelector('video')?.pause(); f.el.remove(); URL.revokeObjectURL(f.url); };
  const advance = async () => {
    if (dead) return; clearTimeout(t); const me = ++turn;
    list = list.filter(s => slides.includes(s)); fresh = fresh.filter(s => slides.includes(s));
    if (!slides.length) { drop(cur); cur = null; if (!box.querySelector('.empty')) box.append(h('h1.empty', {}, 'Your photos go here')); return; }
    box.querySelector('.empty')?.remove();
    if (!list.length && !fresh.length) { list = cfg.order === 'shuffle' ? shuffle(slides) : [...slides]; if (list.length > 1 && list[0] === cur?.item) list.push(list.shift()); }
    const item = fresh.shift() ?? list.shift(), url = URL.createObjectURL(item.blob);
    const media = item.video ? h('video', { muted: !cfg.videoSound, playsInline: true, preload: 'auto', src: url }) : h('img', { src: url, alt: '' });
    const el = h('div.slide', {}, !item.video && h('img.back', { src: url, alt: '' }), media), mine = { item, el, url };
    try {
      if (item.video) { box.append(el); try { await media.play(); } catch (e) { if (e.name !== 'NotAllowedError') throw e; media.muted = true; await media.play(); } }
      else { await media.decode(); box.append(el); media.classList.add(Math.random() < .5 ? 'in' : 'out'); media.style.animationDuration = cfg.secs + 2 + 's'; }
    } catch { drop(mine); if (!dead && me === turn) t = setTimeout(advance, ++fails > slides.length ? 5000 : 50); return; }
    if (dead || me !== turn) return drop(mine);
    fails = 0; void el.offsetWidth; el.classList.add('on'); const old = cur; cur = mine; old?.el.classList.remove('on'); setTimeout(drop, 1300, old);
    if (item.video) { media.onended = media.onerror = () => cur === mine && advance(); t = setTimeout(advance, (Number.isFinite(media.duration) ? media.duration : 60) * 1000 + 8000); } // backstop if a video stalls
    else t = setTimeout(advance, cfg.secs * 1000);
  };
  stopSlides = () => { dead = true; clearTimeout(t); box.querySelectorAll('video').forEach(v => v.pause()); if (cur) URL.revokeObjectURL(cur.url); };
  stopSlides.skip = advance;
  stopSlides.arrived = () => { if (!cur && slides.length === 1) advance(); };
  stopSlides.remove = async () => {
    const s = cur?.item; if (!s) return;
    slides = slides.filter(q => q !== s); forget(s.id); advance(); await db.del('slides', s.id); toast('Removed from the slideshow.');
  };
  advance();
}

/* ---------- go ---------- */
async function main() {
  if (navigator.locks) {
    const ok = await new Promise(r => navigator.locks.request('unwrapped-host', { ifAvailable: true }, l => { r(!!l); return l && new Promise(() => {}); }));
    if (!ok) return app.replaceChildren(h('div.setup', {}, h('h1', {}, 'Already open'), h('p', {}, 'The game is open in another tab. Use that one, or close it and reload this page.')));
  }
  try { [photos, slides] = await Promise.all([db.all('photos'), db.all('slides')]); } catch { toast('This browser is not letting the page save photos. Avoid private windows.'); }
  setup(); loadPack(); loadSlides(); openRoom().catch(() => toast('Could not open the room. Reload the page.'));
}
main();
