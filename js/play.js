import { connect, rid, cleanCode } from './net.js';
import { h, $, lights, snow, keepAwake } from './ui.js';
const app = $('#app');
const ls = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { return null; } };
let code = cleanCode(location.hash.slice(1)), name = ls('uw.me') ?? '', pid, net = null, state = null, heard = 0, joinedAt = 0;
let key = '', startedAt = {}, pending = null, bulbs = null, note = '';
addEventListener('hashchange', () => location.reload());

// The leader's button sits outside the screens, so redrawing them never swallows a tap.
const nextBtn = h('button', { onclick: pressNext }), leadBar = h('div', { id: 'lead', hidden: true }, nextBtn);
let nextTimer = 0, step = 0, stepAt = 0;
document.body.append(leadBar);
function paintLead() {
  const me = state?.players[pid];
  if (state && state.st !== step) { step = state.st; stepAt = performance.now(); clearInterval(nextTimer); nextTimer = 0; nextBtn.classList.remove('sent'); }
  // During a question the leader plays too, so the button waits until they have answered.
  const mine = !!me && state.lead === pid && !!state.go && (state.phase !== 'question' || !!(me.d || me.own));
  leadBar.hidden = !mine; document.body.classList.toggle('leading', mine);
  if (mine && !nextTimer) nextBtn.textContent = state.go;
}
function pressNext() {
  if (nextTimer || !state || performance.now() - stepAt < 600) return; // a double tap must not skip a screen
  const st = state.st, send = () => net?.send({ t: 'next', pid, st });
  nextBtn.classList.add('sent'); nextTimer = setInterval(send, 900); send(); // repeat until the laptop moves on
}

function joinScreen() {
  key = 'join'; document.body.dataset.tone = '';
  const c = h('input', { id: 'c', value: code, maxLength: 7, autocomplete: 'off', required: true, autocapitalize: 'characters' });
  const n = h('input', { id: 'n', value: name, maxLength: 18, autocomplete: 'given-name', required: true, enterKeyHint: 'go' });
  const submit = e => {
    e.preventDefault(); name = n.value.trim(); const wanted = cleanCode(c.value);
    if (wanted.length < 6) { note = 'The room code has 6 letters and numbers.'; return joinScreen(); }
    if (name) enter(wanted);
  };
  app.replaceChildren(lights(12), h('main.center', {}, h('h1', {}, 'Noël Famille Petit'), note && h('p.note', {}, note),
    h('form', { onsubmit: submit }, h('label', { htmlFor: 'n' }, 'Your first name'), n,
      code.length === 6 ? h('p.small', {}, `Room ${code}`) : [h('label', { htmlFor: 'c' }, 'Room code from the TV'), c],
      h('button.btn', {}, 'Join the game'))));
  snow(app, 30);
}
function leave(why = '') {
  net?.close(); net = null; state = null; ls('uw.in', ''); note = why; clearInterval(nextTimer); nextTimer = 0; paintLead(); joinScreen();
}
async function enter(c) {
  code = c; note = ''; ls('uw.me', name); ls('uw.in', c);
  pid = ls('uw.pid.' + c); if (!pid) { pid = rid(12); ls('uw.pid.' + c, pid); }
  history.replaceState(null, '', '#' + c);
  keepAwake(); joinedAt = Date.now(); saidHello = seen = 0; message('Finding the room…', 'Keep this page open.');
  net?.close(); net = null;
  try { net = await connect(code, 'play', { onMessage, onStatus: n => n && hello() }); }
  catch { leave('This browser could not connect. Try opening the link in Safari or Chrome.'); }
}
let saidHello = 0, seen = 0;
const hello = () => { if (Date.now() - saidHello < 800) return; saidHello = Date.now(); net?.send({ t: 'hello', pid, name }); };
function onMessage(m) {
  if (!net) return;
  if (m.t === 'kick' && m.pid === pid) { ls('uw.pid.' + code, ''); return leave('You were taken out of the room. You can join again.'); }
  if (m.t !== 'state') return;
  heard = Date.now();
  if (m.n <= seen) return; // the slower relay can deliver old news late
  seen = m.n;
  if (!m.players[pid]) return hello();
  state = m; render(); paintLead();
}
setInterval(() => {
  if (!net) return;
  state ? net.send({ t: 'ping', pid }) : hello();
  document.body.classList.toggle('lost', !!state && Date.now() - heard > 10000);
  if (!state && key === 'finding' && Date.now() - joinedAt > 12000) {
    message('Still looking for the room', `Check that the TV shows the code ${code}.`); key = 'looking';
    app.querySelector('main').append(h('button.btn.quiet', { onclick: () => { code = ''; leave(); } }, 'Change the code'));
  }
}, 4000);
function message(title, sub) { key = 'finding'; document.body.dataset.tone = ''; app.replaceChildren(lights(12), h('main.center', {}, h('h2', {}, title), h('p', {}, sub))); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && net) { net.wake(); hello(); } });

const ord = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
const num = n => n.toLocaleString('en');
const streakText = k => k > 1 ? `${k} in a row` : '';
const head = me => h('header', {}, h('b', {}, me.n), h('span', {}, streakText(me.k)), h('b', {}, num(me.s)));
const board = () => h('ol.board', {}, Object.entries(state.players).sort((a, b) => a[1].r - b[1].r).map(([id, p]) =>
  h('li' + (id === pid ? '.me' : ''), {}, h('i', {}, String(p.r)), h('span', {}, p.n), p.k > 1 && h('em', {}, `x${p.k}`), h('b', {}, num(p.s)))));
function shake() {
  app.classList.remove('shake'); void app.offsetWidth; app.classList.add('shake');
  navigator.vibrate?.([90, 50, 90]);
}
app.addEventListener('animationend', e => { if (e.target === app) app.classList.remove('shake'); });

function render() {
  const me = state.players[pid], q = state.q, tries = me.t?.length ?? 0, live = state.phase === 'question';
  if (live && !(q.id in startedAt)) startedAt = { [q.id]: performance.now() - q.el };
  if (pending && (!live || pending.qid !== q.id || me.d || me.t?.includes(pending.choice))) { clearInterval(pending.timer); pending = null; }
  const k = [state.phase, q?.id, tries, me.d, me.own, state.phase === 'lobby' ? [me.n, me.s, state.add, state.lead === pid] : ['board', 'final'].includes(state.phase) ? JSON.stringify(state.players) : ''].join(), [, lastQ, lastTries] = key.split(',');
  // Leave the screen alone unless something that matters here changed, so taps are never lost.
  if (k === key) return;
  const justMissed = live && lastQ === q.id && tries > +lastTries && !me.o;
  key = k; bulbs = null;
  const tone = t => document.body.dataset.tone = t;
  const big = (title, sub, t = '') => { tone(t); app.replaceChildren(head(me), h('main.center', {}, h('h2', {}, title), sub && h('p', {}, sub))); };
  switch (state.phase) {
    case 'lobby': big(`You're in, ${me.n}!`, state.lead === pid ? 'You lead the game. Press the button below when everyone is ready to move on.' : 'Watch the TV. The game starts soon.'); if (state.add) app.querySelector('main').append(h('a.btn.quiet', { href: 'add.html#' + code }, 'Add photos to the slideshow')); break;
    case 'ready': big('Eyes on the TV', `Photo ${state.round + 1} of ${state.total}`); break;
    case 'question':
      if (me.own) big('This one is yours!', 'Keep a straight face. You sit this one out and your streak is safe.', 'own');
      else if (me.o) big(`+${num(me.g)}`, tries > 1 ? 'Got it on the second try.' : streakText(me.k) || 'Right first time!', 'good');
      else if (me.d) big('Not this time', 'Both guesses used. The answer is coming up.', 'bad');
      else {
        tone(''); bulbs = lights(12);
        app.replaceChildren(head(me), bulbs, h('main', {}, h('h2', {}, tries ? 'Wrong! One more guess' : q.prompt === 'whose' ? 'Whose is this?' : 'Who is this?'),
          h('div.choices' + (q.choices.length > 8 ? '.many' : ''), {}, q.choices.map((c, i) => h('button', { disabled: !!me.t?.includes(i), onclick: e => guess(i, e.currentTarget) }, c)))));
      }
      if (justMissed) shake();
      break;
    case 'reveal': {
      const ans = q.choices[q.answer], where = q.place ? ` ${q.place}.` : '';
      if (me.own) big('Your secret is out', q.prompt === 'whose' ? 'Tell everyone about it!' : 'Tell everyone what you were doing!', 'own');
      else if (me.o) big(`+${num(me.g)}`, `It was ${ans}.${where} You are ${ord(me.r)}.`, 'good');
      else big(ans, `${q.place ? q.place + '. ' : ''}${tries ? 'Get the next one!' : 'You did not guess in time.'}`, 'bad');
      break;
    }
    case 'board': tone(''); app.replaceChildren(head(me), h('main', {}, h('h2', {}, `You are ${ord(me.r)}`), board())); break;
    case 'final': tone(me.r === 1 ? 'good' : ''); app.replaceChildren(head(me), h('main', {}, h('h2', {}, me.r === 1 ? 'You won!' : `You finished ${ord(me.r)}`), board())); break;
  }
}
function guess(choice, btn) {
  if (pending) return;
  const q = state.q, el = performance.now() - startedAt[q.id];
  btn.classList.add('sent');
  const send = () => net?.send({ t: 'guess', pid, qid: q.id, choice, el });
  pending = { qid: q.id, choice, timer: setInterval(send, 900) }; // repeat until the laptop confirms
  send();
}
(function tick() {
  if (bulbs && state?.q) bulbs.set(Math.max(0, 1 - (performance.now() - startedAt[state.q.id]) / state.q.dur));
  requestAnimationFrame(tick);
})();
// A refresh in the middle of the party goes straight back in.
if (code.length === 6 && name && ls('uw.in') === code) enter(code); else joinScreen();
