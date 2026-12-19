// Pure game rules: no DOM, no network. The laptop is the only authority.
export const MAX_TRIES = 2;
export const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
export const cleanName = s => String(s ?? '').replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim().slice(0, 18);

// Speed: 1000 points for an instant answer, easing down to 400 at the buzzer.
// The curve is logarithmic, so the first seconds matter most.
export function speedPoints(elapsed, duration) {
  const t = Math.min(1, Math.max(0, elapsed / duration));
  return Math.round(1000 - 600 * Math.log1p(9 * t) / Math.log(10));
}
// Streak: x1, x1.25, x1.4, x1.5 ... x1.75 at 8. Each step is worth a bit less,
// so a hot streak pays without putting the leader out of reach.
export const streakMultiplier = streak => streak < 1 ? 1 : 1 + 0.25 * Math.log2(streak);

export function scoreGuess({ elapsed, duration, attempt, streak }) {
  const newStreak = attempt === 1 ? streak + 1 : Math.max(streak, 1); // a second-try save keeps the streak, without growing it
  const raw = speedPoints(elapsed, duration) * (attempt === 1 ? 1 : 0.5);
  return { streak: newStreak, gain: Math.round(raw * streakMultiplier(newStreak) / 10) * 10 };
}

export function shuffle(a, rnd = Math.random) {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export function makeChoices(answer, names, count, rnd = Math.random) {
  const others = shuffle(names.filter(n => n !== answer), rnd);
  const picked = [answer, ...others.slice(0, count ? count - 1 : others.length)];
  // A full list is alphabetical so a name is quick to find; a short one is shuffled.
  return picked.length > 8 ? picked.sort((a, b) => a.localeCompare(b)) : shuffle(picked, rnd);
}

export class Game {
  constructor(saved) {
    this.step = Date.now();                // changes with every screen, so a late 'Next' is never counted twice
    this.leader = saved?.leader ?? null;   // pid of the player whose phone has the Next button
    this.players = saved?.players ?? {};   // pid -> {name, score, streak, best, hits}
    this.phase = 'lobby';
    this.round = saved?.round ?? 0;        // rounds finished so far
    this.order = saved?.order ?? [];       // photo ids of the game under way
    this.q = null;
  }
  get phase() { return this.now; }
  set phase(p) { this.now = p; this.step++; }
  save() { return { leader: this.leader, players: this.players, round: this.round, order: this.order }; }

  join(pid, wanted) {
    const base = cleanName(wanted);
    if (!base || typeof pid !== 'string' || pid.length > 40) return null;
    const taken = new Set(Object.entries(this.players).filter(([id]) => id !== pid).map(([, p]) => norm(p.name)));
    let name = base;
    for (let i = 2; taken.has(norm(name)); i++) name = `${base} ${i}`;
    const p = this.players[pid];
    if (p) p.name = name;
    else this.players[pid] = { name, score: 0, streak: 0, best: 0, hits: 0 };
    return name;
  }
  remove(pid) { delete this.players[pid]; if (this.leader === pid) this.leader = null; if (this.q) delete this.q.by[pid]; }

  start(order) {
    this.order = order; this.round = 0; this.q = null;
    for (const p of Object.values(this.players)) Object.assign(p, { score: 0, streak: 0, best: 0, hits: 0 });
  }
  ask({ id, prompt, answer, place = '', choices, duration, skipOwn }) {
    this.q = { id, prompt, answer, place, choices, duration, skipOwn, startedAt: null, by: {} };
    this.phase = 'ready';
  }
  open(now) { this.q.startedAt = now; this.phase = 'question'; }
  isOwn(pid) { return !!this.q?.skipOwn && norm(this.players[pid]?.name ?? '') === norm(this.q.answer); }
  entry(pid) { return this.q.by[pid] ??= { tries: [], done: false, ok: false, gain: 0 }; }

  // Returns 'right' | 'wrong' | 'out' | null (ignored: late, repeated or invalid)
  guess(pid, qid, choice, reported, now) {
    const p = this.players[pid], q = this.q;
    if (!p || this.phase !== 'question' || q.id !== qid || this.isOwn(pid)) return null;
    if (!Number.isInteger(choice) || choice < 0 || choice >= q.choices.length) return null;
    const e = this.entry(pid);
    if (e.done || e.tries.includes(choice)) return null;
    const real = now - q.startedAt;
    // Trust the phone's own stopwatch, to cancel out network lag, but only within 1.5 s.
    const elapsed = Math.min(real, Math.max(Number.isFinite(reported) ? reported : real, real - 1500, 0));
    e.tries.push(choice);
    if (q.choices[choice] === q.answer) {
      const r = scoreGuess({ elapsed, duration: q.duration, attempt: e.tries.length, streak: p.streak });
      Object.assign(e, { done: true, ok: true, gain: r.gain, ms: elapsed });
      p.streak = r.streak; p.best = Math.max(p.best, r.streak); p.score += r.gain; p.hits++;
      return 'right';
    }
    if (e.tries.length >= MAX_TRIES) { e.done = true; p.streak = 0; return 'out'; }
    return 'wrong';
  }
  allDone(pids) {
    const left = pids.filter(id => this.players[id] && !this.isOwn(id));
    return left.length > 0 && left.every(id => this.q.by[id]?.done);
  }
  reveal() {
    if (this.phase !== 'question') return;
    for (const [pid, p] of Object.entries(this.players))
      if (!this.isOwn(pid) && !this.q.by[pid]?.ok) p.streak = 0;
    this.phase = 'reveal'; this.round++;
  }
  ranking() {
    let rank = 0, last = null;
    return Object.entries(this.players).map(([pid, p]) => ({ pid, ...p }))
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
      .map((p, i) => { if (p.score !== last) { rank = i + 1; last = p.score; } return { ...p, rank }; });
  }
  // What phones are allowed to know. The answer is only included once revealed.
  view(now) {
    const q = this.q, shown = this.phase === 'reveal' || this.phase === 'board';
    const players = {};
    for (const p of this.ranking()) {
      const e = q?.by[p.pid];
      players[p.pid] = { n: p.name, s: p.score, k: p.streak, r: p.rank,
        ...(e && { t: e.tries, d: +e.done, o: +e.ok, g: e.gain }), ...(q && this.isOwn(p.pid) && { own: 1 }) };
    }
    return { t: 'state', st: this.step, lead: this.leader, phase: this.phase, round: this.round, total: this.order.length, players,
      q: q && this.phase !== 'lobby' && this.phase !== 'final' ? { id: q.id, prompt: q.prompt, dur: q.duration,
        ...(this.phase !== 'ready' && { choices: q.choices }),
        ...(this.phase === 'question' && { el: now - q.startedAt }),
        ...(shown && { answer: q.choices.indexOf(q.answer), place: q.place }) } : null };
  }
}
