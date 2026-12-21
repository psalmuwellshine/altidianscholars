import { celebrate } from '../core/celebrate.js';
import { html, mount, icon, api, toast, pct, esc, dialog, siteOrigin, ago } from '../core/ui.js';
import { reportButton } from './report.js';
import { discussButton } from './discuss.js';
import { canSpeak, speak, stop as stopSpeech, speechState, nextRate, rateLabel, noVoiceHelp } from '../core/speech.js';
import { markBtn, weakCard } from './more.js';
import * as offpack from '../core/offlinepack.js';
import { quizCard, emptyState, scopeBar, inScope, currentScope, scopeState } from './shared.js';

const F = { course: '' };

export async function render({ S, user, config }) {
  const st = S.state; const best = (st.me && st.me.best) || {};
  const u = user(); const sc = currentScope(u);
  const pool = st.quizzes.filter((q) => inScope(S, u, sc, q.course));
  if (F.course && !pool.some((q) => q.course === F.course)) F.course = '';
  const courses = [...new Set(pool.map((q) => q.course))].sort();
  const list = pool.filter((q) => !F.course || q.course === F.course);
  const gate = config().requireLogin && !user();
  return html`<div class="sec-head"><div><h2>Quizzes</h2><p>Practise, see the right answer straight away, and climb the leaderboard.</p></div></div>
    ${gate ? html`<div class="alert info">You need an account to take quizzes and save your scores. <a href="#/login?next=%2Fquizzes">Log in</a> or <a href="#/register">create one free</a>.</div>` : ''}
    ${weakCard(S)}
    ${scopeBar(S, u, 'qz-scope')}
    ${courses.length > 1 ? html`<div class="filters"><button class="pill ${F.course ? '' : 'on'}" data-action="qz-course" data-v="" type="button">All courses</button>${courses.map((c) => html`<button class="pill ${F.course === c ? 'on' : ''}" data-action="qz-course" data-v="${c}" type="button">${c}</button>`)}</div>` : ''}
    ${list.length ? html`<div class="cards">${list.map((q) => quizCard(q, best[q.id], { missed: (st.me && st.me.missed || {})[q.id] }))}</div>` : emptyState('quiz', 'No quizzes yet', 'New quizzes will appear here soon.')}`;
}

/* ---------- quiz runner: normal, timed exam, or practising old mistakes ---------- */
let run = null;
let pending = null; // a saved run waiting for "Continue" or "Start over"

/* ---------- keeping a quiz in progress ----------
   Phones drop a page from memory when the student switches apps. The place and answers are saved on the phone
   after every move, so the quiz can be picked up again. */
const RUN_DAYS = 3;
let who = 'guest';
const runKey = (quizId, mode) => 'alt-run:' + who + ':' + quizId + ':' + mode;
const clearRun = (quizId, mode) => { try { localStorage.removeItem(runKey(quizId, mode)); } catch (e) { /* ignore */ } };
function saveRun() {
  if (!run || run.result || run.sending) return;
  const n = run.mode === 'cards' ? run.total - new Set(run.queue).size : run.answers.filter((a) => a !== null).length + run.i;
  if (!n) return clearRun(run.quiz.id, run.mode);
  const d = { v: 1, t: Date.now(), nq: run.quiz.questions.length, mode: run.mode, list: run.list, perm: run.perm, i: run.i, answers: run.answers, flags: Array.from(run.flags), endAt: run.endAt };
  if (run.mode === 'cards') Object.assign(d, { queue: run.queue, again: Array.from(run.again), total: run.total });
  try { localStorage.setItem(runKey(run.quiz.id, run.mode), JSON.stringify(d)); } catch (e) { /* storage full or blocked: the quiz still works */ }
}
function loadRun(quiz, mode) {
  try {
    const d = JSON.parse(localStorage.getItem(runKey(quiz.id, mode)) || 'null');
    const nq = quiz.questions.length;
    const okIdx = (a) => Array.isArray(a) && a.every((x) => Number.isInteger(x) && x >= 0 && x < nq);
    if (!d || d.v !== 1 || d.mode !== mode || d.nq !== nq || Date.now() - d.t > RUN_DAYS * 86400000) { clearRun(quiz.id, mode); return null; }
    if (!okIdx(d.list) || !d.list.length || !Array.isArray(d.answers) || d.answers.length !== nq || !d.perm || d.list.some((qi) => !Array.isArray(d.perm[qi]))) { clearRun(quiz.id, mode); return null; }
    if (!Number.isInteger(d.i) || d.i < 0 || d.i >= d.list.length) { clearRun(quiz.id, mode); return null; }
    if (mode === 'cards' && (!okIdx(d.queue) || !okIdx(d.again))) { clearRun(quiz.id, mode); return null; }
    return d;
  } catch (e) { return null; }
}
function restoreRun(quiz, d) {
  stopTimer();
  run = { quiz, mode: d.mode, list: d.list, perm: d.perm, i: d.i, answers: d.answers, flags: new Set(d.flags || []), picked: null, result: null, endAt: d.mode === 'exam' ? Number(d.endAt) || 0 : 0, tick: null };
  run.picked = d.mode === 'exam' ? null : run.answers[run.list[run.i]];
  if (d.mode === 'cards') { run.queue = d.queue; run.again = new Set(d.again); run.show = false; run.total = d.total; }
}
function resumeCard() {
  const { quiz, mode, saved: d } = pending;
  const done = mode === 'cards' ? d.total - new Set(d.queue).size : d.answers.filter((a) => a !== null).length;
  const total = mode === 'cards' ? d.total : d.list.length;
  const over = mode === 'exam' && d.endAt && Date.now() > d.endAt;
  return html`<div class="card" style="max-width:520px;margin:24px auto;text-align:center"><span class="ico-box brand">${icon('quiz', 24)}</span>
    <h2 style="margin:10px 0 6px">${over ? 'Your exam time ended' : 'Pick up where you stopped?'}</h2>
    <p class="muted">${quiz.title}: ${over ? 'the time ran out while you were away. Your answers are kept and will be submitted.' : done + ' of ' + total + ' ' + (mode === 'cards' ? 'cards done' : 'questions answered') + '. Saved ' + ago(d.t) + '.'}</p>
    <div class="row gap" style="margin-top:16px;justify-content:center"><button class="btn primary" data-action="qz-resume" type="button">${over ? 'Submit my answers' : 'Continue'}</button>${over ? '' : html`<button class="btn ghost" data-action="qz-fresh" type="button">Start over</button>`}</div></div>`;
}
const L = ['A', 'B', 'C', 'D'];
import { raw } from '../core/ui.js';
const raw0 = raw;

const stopTimer = () => { if (run && run.tick) { clearInterval(run.tick); run.tick = null; } };
window.addEventListener('hashchange', () => { if (run && !location.hash.startsWith('#/quiz/')) stopTimer(); });
const fmt = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const left = () => Math.max(0, Math.round((run.endAt - Date.now()) / 1000));

// Fresh random order every attempt. Fisher-Yates, so every order is equally likely.
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
// Options that point at other options ("All of the above", "Both A and B") only make sense in their written order.
const ORDER_BOUND = /\b(all|none|both|neither)\b[^.]{0,20}\b(of\s+)?(the\s+)?(above|these|those|options?)\b|\b(both|neither)\s+\(?[a-e]\)?\s+(and|nor)\s+\(?[a-e]\)?\b|\b(option|choice)s?\s+\(?[a-e]\)?\b|\b(a|b|c|d)\s+(and|&)\s+(a|b|c|d)\b/i;
const optionOrder = (q) => { const idx = q.o.map((_, i) => i); return q.o.some((o) => ORDER_BOUND.test(String(o))) ? idx : shuffle(idx); };
function start(quiz, mode, missed) {
  stopTimer(); clearRun(quiz.id, mode);
  const all = quiz.questions.map((_, i) => i);
  const list = shuffle(mode === 'practice' ? missed.slice() : all);
  // perm[qi][shownPosition] = original option index. Answers are always stored as the ORIGINAL index, so scoring and mistakes stay correct.
  const perm = {}; list.forEach((qi) => { perm[qi] = optionOrder(quiz.questions[qi]); });
  run = { quiz, mode, list, perm, i: 0, answers: all.map(() => null), flags: new Set(), picked: null, result: null, endAt: 0, tick: null };
  if (mode === 'cards') { run.queue = list.slice(); run.again = new Set(); run.show = false; run.total = list.length; }
}
// Time choices for a timed exam: 3, 2 or 1 questions a minute.
export const timeOptions = (n) => [[Math.ceil(n / 3), 'Fast', '3 questions a minute'], [Math.ceil(n / 2), 'Steady', '2 questions a minute'], [n, 'Relaxed', '1 question a minute']].filter((o, i, a) => a.findIndex((x) => x[0] === o[0]) === i);
function beginClock() {
  if (!run || run.mode !== 'exam' || !run.endAt || run.result || run.tick) return;
  run.tick = setInterval(() => {
    const t = document.getElementById('timer'); if (!t) { stopTimer(); return; }
    const r = left(); t.textContent = fmt(r); t.classList.toggle('low', r <= 60);
    if (r <= 0) { stopTimer(); toast('Time is up. Submitting your answers.', 'bad'); submit(); }
  }, 500);
}

function chooser() {
  const n = run.list.length;
  return html`<div class="row between small"><button class="btn ghost small" data-action="qz-quit" type="button">${icon('x', 15)} Leave</button><span class="muted">${n} questions</span></div>
    <h2 class="q-text">How much time do you want?</h2><p class="muted">Pick one. The timer starts as soon as you choose, and the exam submits itself when time is up.</p>
    <div class="opts">${timeOptions(n).map(([m, name, pace]) => html`<button class="opt" data-action="qz-time" data-min="${m}" type="button"><span class="l">${icon('clock', 18)}</span><span><b>${m} minute${m === 1 ? '' : 's'}</b> · ${name}<br><span class="tiny muted">${pace}</span></span></button>`)}</div>`;
}
function cardScreen() {
  const { quiz } = run;
  if (!run.queue.length) { const first = run.total - run.again.size; return html`<div class="result card pop"><div class="ring" style="--p:${pct(first, run.total)}"><b>${first}<small>/${run.total}</small></b></div><h2>Deck finished</h2><p class="muted" style="margin-top:6px">You knew <b>${first}</b> of ${run.total} the first time${run.again.size ? ', and went over ' + run.again.size + ' again until they stuck.' : '.'}</p>
    <div class="row gap wrap-r" style="justify-content:center;margin-top:20px"><button class="btn primary" data-action="qz-cards-again" type="button">${icon('refresh', 17)} Go again</button><a class="btn ghost" href="#/quizzes">All quizzes</a></div></div>`; }
  const qi = run.queue[0]; const q = quiz.questions[qi]; const done = run.total - new Set(run.queue).size;
  return html`<div class="row between small"><button class="btn ghost small" data-action="qz-quit" type="button">${icon('x', 15)} Leave</button><span class="muted"><b>${run.queue.length}</b> left</span></div>
    <div class="bar" style="margin-top:12px"><i style="width:${(done / run.total) * 100}%"></i></div>
    ${canSpeak() ? html`<div class="row gap-s listen-row"><button class="btn ghost small" data-action="sp-card" type="button">${icon(speechState() === 'playing' && !run.auto ? 'pause' : 'volume', 16)} ${speechState() === 'playing' && !run.auto ? 'Stop' : 'Listen'}</button><button class="btn ${run.auto ? 'primary' : 'ghost'} small" data-action="sp-auto" type="button">${icon(run.auto ? 'pause' : 'play', 16)} ${run.auto ? 'Stop auto' : 'Auto-play'}</button><button class="btn ghost small sp-rate" data-action="sp-rate" type="button" title="Reading speed">${rateLabel()}</button><button class="btn ghost small" data-action="sp-voice" type="button">Voice</button></div>` : ''}
    <div class="flash card ${run.show ? 'back' : ''}"><p class="tiny muted">${quiz.course} · ${quiz.title}</p><h2 class="q-text" style="margin:8px 0 0">${q.q}</h2>
      ${run.show ? html`<div class="flash-ans"><span class="chip good">${icon('check', 13)} Answer</span><p style="font-weight:700;margin:8px 0">${q.o[q.a]}</p>${q.e ? html`<p class="small muted">${q.e}</p>` : ''}</div>` : ''}</div>
    ${run.show ? html`<div class="row gap" style="margin-top:14px"><button class="btn ghost grow" data-action="qz-card-again" type="button">${icon('refresh', 16)} Again</button><button class="btn primary grow" data-action="qz-card-got" type="button">${icon('check', 16)} Got it</button></div>`
      : html`<div class="row between" style="margin-top:14px"><span>${markBtn('q', quiz.id, qi)}</span><button class="btn primary" data-action="qz-card-show" type="button">Show answer</button></div>`}`;
}
// CBT-style question navigator: jump to any question, see what is answered or flagged.
function navigator() {
  const n = run.list.length;
  const btns = run.list.map((qi, pos) => {
    const cls = ['qn', pos === run.i ? 'cur' : '', run.answers[qi] !== null ? 'ans' : '', run.flags.has(qi) ? 'flag' : ''].filter(Boolean).join(' ');
    const label = 'Question ' + (pos + 1) + (run.answers[qi] !== null ? ', answered' : ', unanswered') + (run.flags.has(qi) ? ', flagged' : '');
    return html`<button class="${cls}" data-action="qz-goto" data-n="${pos}" type="button" aria-label="${label}" ${pos === run.i ? raw0('aria-current="true"') : ''}>${pos + 1}</button>`;
  });
  const done = run.list.filter((qi) => run.answers[qi] !== null).length; const cq = run.list[run.i];
  return html`<div class="qnav-wrap"><div class="row between"><span class="qnav-title">Question navigator</span><button class="btn ghost small ${run.flags.has(cq) ? 'flagged' : ''}" data-action="qz-flag" type="button" aria-pressed="${run.flags.has(cq)}">${icon('flag', 15)} ${run.flags.has(cq) ? 'Flagged' : 'Flag this'}</button></div>
    <div class="qnav" role="group" aria-label="Question navigator">${btns}</div>
    <div class="qnav-key tiny"><span><i class="k ans"></i>Answered</span><span><i class="k"></i>Unanswered</span><span><i class="k flag"></i>Flagged</span><span style="margin-left:auto"><b>${done}</b> of ${n} answered</span></div></div>`;
}
function confirmSubmit() {
  const blank = run.list.filter((i) => run.answers[i] === null).length;
  const fl = run.list.filter((i) => run.flags.has(i)).length;
  const bits = [];
  if (blank) bits.push(blank + ' question' + (blank > 1 ? 's are' : ' is') + ' still unanswered');
  if (fl) bits.push(fl + ' flagged for review');
  return !bits.length || confirm(bits.join(' and ') + '. Submit anyway?');
}
function screen() {
  if (run.mode === 'cards') return cardScreen();
  if (run.mode === 'exam' && !run.endAt && !run.result) return chooser();
  const { quiz, mode } = run; const qi = run.list[run.i]; const q = quiz.questions[qi]; const n = run.list.length;
  const exam = mode === 'exam';
  const locked = !exam && run.picked !== null;
  const chosen = exam ? run.answers[qi] : run.picked;
  const last = run.i + 1 === n;
  return html`<div class="row between small"><button class="btn ghost small" data-action="qz-quit" type="button">${icon('x', 15)} Leave</button>
      ${exam ? html`<span class="timer" title="Time left"><b id="timer">${fmt(left())}</b></span>` : ''}<span class="muted row gap-s">${canSpeak() ? html`<button class="icon-btn small-ic" data-action="sp-quiz" type="button" aria-label="Read this question aloud" title="Read aloud">${icon(speechState() === 'playing' ? 'pause' : 'volume', 18)}</button>` : ''}<span><b>${run.i + 1}</b> of ${n}</span></span></div>
    ${mode === 'practice' ? html`<p class="small muted" style="margin-top:10px">Practising questions you got wrong before. No points here, but each right answer leaves your mistakes list.</p>` : ''}
    ${exam ? html`<p class="small muted" style="margin-top:10px">Exam mode: answers and explanations show only at the end. Change an answer any time before you submit.</p>` : ''}
    <div class="bar" style="margin-top:12px" role="progressbar" aria-valuemin="0" aria-valuemax="${n}" aria-valuenow="${run.i + (locked ? 1 : 0)}"><i style="width:${((run.i + (locked ? 1 : 0)) / n) * 100}%"></i></div>
    <h2 class="q-text">${q.q}</h2>
    <div class="opts">${run.perm[qi].map((oi, i) => {
      let cls = '';
      if (locked) cls = oi === q.a ? 'right' : (oi === chosen ? 'wrong' : '');
      else if (exam && oi === chosen) cls = 'sel';
      return html`<button class="opt ${cls}" data-action="qz-pick" data-i="${i}" type="button" ${locked ? raw0('disabled') : ''}><span class="l">${locked && oi === q.a ? icon('check', 18) : locked && oi === chosen ? icon('x', 18) : L[i]}</span><span>${q.o[oi]}</span></button>`;
    })}</div>
    ${locked && q.e ? html`<div class="expl"><b>Why: </b>${q.e}</div>` : ''}
    <div class="row between" style="margin-top:18px">
      <span>${markBtn('q', quiz.id, qi)} ${reportButton('question', quiz.id, qi)} ${(locked && !exam) ? discussButton(quiz.id, qi) : ''}</span>
      <span class="row gap-s">${exam && run.i > 0 ? html`<button class="btn ghost" data-action="qz-prev" type="button">Back</button>` : ''}
      ${(exam || locked) ? html`<button class="btn primary" data-action="qz-next" type="button">${last ? (exam ? 'Submit exam' : 'Finish') : 'Next question'} ${icon('arrow', 17)}</button>` : ''}</span></div>
    ${exam ? html`${navigator()}<div style="margin-top:14px;text-align:center"><button class="btn gold" data-action="qz-submit" type="button">Submit exam</button></div>` : ''}`;
}

// After a quiz: what happens to the missed questions, and where to work next.
function recapHtml(r) {
  const c = r.recap; if (!c) return '';
  const weak = (c.weak || []).slice(0, 3);
  if (!c.reviewTomorrow && !weak.length) return '';
  return html`<div class="card flat" style="margin-top:16px;text-align:left">
    ${c.reviewTomorrow ? html`<p class="small"><b>${icon('refresh', 15)} ${c.reviewTomorrow} missed question${c.reviewTomorrow === 1 ? '' : 's'} will come back for review tomorrow</b>, then again after a few days, until they stick. <a href="#/review">Open Review</a></p>` : ''}
    ${weak.length ? html`<p class="small" style="margin-top:${c.reviewTomorrow ? '10px' : '0'}"><b>Where to work next</b></p><div class="row gap-s wrap-r" style="margin-top:6px">${weak.map((w) => html`<a class="chip bad" href="#/quiz/${w.id}">${w.title} · ${w.pct}%</a>`)}</div>` : ''}</div>`;
}
function resultScreen() {
  const { quiz, result: r } = run;
  if (run.mode === 'practice') {
    const rest = r.left.length;
    return html`<div class="result card pop"><div class="ring" style="--p:${pct(r.fixed, r.tried || 1)}"><b>${r.fixed}<small>/${r.tried}</small></b></div>
      <h2>${rest ? 'Good practice!' : 'Mistakes cleared! 🔥'}</h2>
      <p class="muted" style="margin-top:6px">${r.fixed} fixed. ${rest ? html`<b>${rest}</b> still to go in ${quiz.title}.` : html`Nothing left to practise in ${quiz.title}.`}</p>
      <div class="row gap wrap-r" style="justify-content:center;margin-top:20px">
        ${rest ? html`<button class="btn primary" data-action="qz-practice-again" type="button">${icon('refresh', 17)} Practise the rest</button>` : ''}
        <a class="btn ghost" href="#/quizzes">All quizzes</a></div></div>`;
  }
  const p = pct(r.correct, r.total);
  const msg = p === 100 ? 'Flawless! 🔥' : p >= 70 ? 'Strong work!' : p >= 50 ? 'Good effort. Go again?' : 'Keep practising, you will get there.';
  const nm = (r.missed || []).length;
  return html`<div class="result card pop"><div class="ring" style="--p:${p}"><b>${p}<small>%</small></b></div>
    <h2>${run.mode === 'exam' ? 'Exam finished. ' : ''}${msg}</h2><p class="muted" style="margin-top:6px">You got <b>${r.correct}</b> of <b>${r.total}</b> in ${quiz.title}.</p>
    ${r.offlineSaved ? html`<div class="alert info" style="margin-top:14px">${icon('refresh', 18)} Saved on this phone. It will count on Ranks and in your best scores when you are back online and logged in.</div>` : ''}
    <p style="margin-top:12px">${r.offlineSaved ? '' : r.improved ? html`<span class="chip good">${icon('star', 13)} New best score</span>` : html`<span class="chip grey">Your best score stays the same</span>`} ${r.rank ? html`<span class="chip brand">${r.rank} · ${r.points} pts</span>` : ''}</p>
    ${r.newBadges && r.newBadges.length ? html`<div class="alert warning" style="margin-top:16px">${icon('medal', 18)} New badge${r.newBadges.length > 1 ? 's' : ''} unlocked: <b>${r.newBadges.join(', ')}</b></div>` : ''}
    ${r.guest ? html`<div class="alert info" style="margin-top:16px">Create an account to keep your scores safe. <a href="#/register">Sign up</a></div>` : ''}
    ${recapHtml(r)}
    <div class="row gap wrap-r" style="justify-content:center;margin-top:20px">
      ${nm && !r.guest && !r.offlineSaved ? html`<button class="btn primary" data-action="qz-mistakes" type="button">${icon('refresh', 17)} Practise my ${nm} mistake${nm > 1 ? 's' : ''}</button>` : ''}
      <button class="btn ${nm && !r.guest && !r.offlineSaved ? 'ghost' : 'primary'}" data-action="qz-again" type="button">${icon('refresh', 17)} Try again</button>
      <button class="btn gold" data-action="qz-review" type="button">Review answers</button>
      ${r.guest || r.offlineSaved ? '' : html`<button class="btn ghost" data-action="qz-share-score" type="button">${icon('share', 17)} Share my score</button>`}
      <a class="btn ghost" href="#/quizzes">All quizzes</a></div></div>
    <div id="review"></div>`;
}
function reviewHtml() {
  const { quiz } = run;
  return html`<h3 style="margin:28px 0 12px">Your answers</h3>${quiz.questions.map((q, i) => {
    const a = run.answers[i]; const ok = a === q.a;
    return html`<div class="card flat" style="margin-bottom:12px"><div class="row gap-s">${ok ? html`<span class="chip good">${icon('check', 13)} Correct</span>` : html`<span class="chip bad">${icon("x", 13)} Wrong</span>`}<span class="muted small">Question ${i + 1}</span></div>
      <p style="font-weight:700;margin:8px 0">${q.q}</p>
      <p class="small"><b>Your answer:</b> ${a === null || a === undefined ? '— skipped' : q.o[a]}</p>
      ${ok ? '' : html`<p class="small"><b>Correct answer:</b> ${q.o[q.a]}</p>`}
      ${q.e ? html`<p class="small muted" style="margin-top:6px">${q.e}</p>` : ''}
      <p style="margin-top:8px">${markBtn('q', quiz.id, i)} ${reportButton('question', quiz.id, i)} ${discussButton(quiz.id, i)}</p></div>`;
  })}`;
}
/* ---- reading aloud ---- */
const quizQ = (qi) => run.quiz.questions[qi];
const answerText = (q) => `Answer. ${q.o[q.a]}.${q.e ? ' ' + q.e : ''}`;
const questionText = (qi) => { const q = quizQ(qi); return q.q + '. ' + run.perm[qi].map((oi, i) => `Option ${L[i]}. ${q.o[oi]}.`).join(' '); };
function startSpeech(text, onend) {
  const help = noVoiceHelp(); if (help) { toast(help, 'bad'); return false; }
  const r = run;
  return speak(text, { watch: document.getElementById('runner'), onstate: () => { if (run === r && document.getElementById('runner')) draw(); }, onend });
}
function autoOff() { if (run && run.auto) { run.auto = false; stopSpeech(); } }
function autoStep() {
  const r = run;
  if (!r || !r.auto || r.mode !== 'cards') return;
  if (!r.queue.length) { r.auto = false; draw(); return; }
  const key = r.queue[0]; const q = r.quiz.questions[key]; const same = () => run === r && r.auto && r.queue[0] === key;
  const wait = (ms, f) => setTimeout(() => { if (same()) f(); }, ms);
  r.show = false; draw();
  startSpeech(q.q, () => wait(1800, () => { r.show = true; draw(); startSpeech(answerText(q), () => wait(1600, () => { r.queue.shift(); r.show = false; autoStep(); })); }));
}
const draw = () => { if (run && run.result) clearRun(run.quiz.id, run.mode); else saveRun(); mount(document.getElementById('runner'), run.result ? resultScreen() : screen()); beginClock(); };

// Celebrate real wins only: a better score than before, a perfect score, or a new rank. Never for a first low score.
function cheer(mode, r, quiz) {
  if (mode === 'practice' || !r || r.guest || r.offlineSaved) return;
  const full = r.total > 0 && r.correct === r.total;
  if (r.rankUp) { celebrate({ kind: 'rank', title: 'New rank: ' + r.rank, text: 'Your points moved you up. Keep going.' }); return; }
  if (r.improved && r.prevBest) { celebrate({ kind: 'best', title: 'New personal best!', text: r.correct + '/' + r.total + ' on ' + quiz.title + ' (was ' + r.prevBest.correct + ')' }); return; }
  if (full) celebrate({ kind: 'best', title: 'Perfect score!', text: r.total + '/' + r.total + ' on ' + quiz.title });
}
let ctxRef = null;
async function submit() {
  if (!run || run.result || run.sending) return;
  run.sending = true; stopTimer();
  const { S, user, load } = ctxRef;
  try {
    if (run.mode === 'practice') {
      const map = {}; run.list.forEach((i) => { if (run.answers[i] !== null) map[i] = run.answers[i]; });
      run.result = await api('POST', '/api/scores/practice', { quizId: run.quiz.id, answers: map, deviceId: S.device });
    } else {
      const r = await api('POST', '/api/scores', { quizId: run.quiz.id, answers: run.answers, deviceId: S.device });
      r.guest = !user(); run.result = r;
    }
    run.sending = false; draw(); window.scrollTo(0, 0); load().catch(() => {}); cheer(run.mode, run.result, run.quiz);
  } catch (e) {
    // No internet: mark it here, keep the answers, and send them when the student is back online and logged in.
    const u = user();
    if (e && e.status === 0 && run.mode !== 'practice' && u) {
      const qz = run.quiz; const missed = []; let correct = 0;
      qz.questions.forEach((x, i) => { if (run.answers[i] === x.a) correct++; else missed.push(i); });
      if (offpack.enqueue(u.id, qz.id, run.answers)) { run.result = { correct, total: qz.questions.length, improved: false, points: 0, rank: '', newBadges: [], missed, recap: null, guest: false, offlineSaved: true }; run.sending = false; draw(); window.scrollTo(0, 0); return; }
    }
    run.sending = false; toast(e.message, 'bad'); if (run.mode === 'exam') beginClock();
  }
}

export const runner = {
  needsLogin: ({ config }) => config().requireLogin,
  async render(ctx, { id }, query) {
    const { S } = ctx; ctxRef = ctx;
    const quiz = S.state.quizzes.find((q) => q.id === id);
    if (!quiz) return html`<div class="empty">${icon('quiz', 34)}<h3>Quiz not available</h3><p>It may have been removed or hidden.</p><p style="margin-top:14px"><a class="btn primary" href="#/quizzes">Back to quizzes</a></p></div>`;
    if (quiz.locked) return html`<div class="empty">${icon('lock', 34)}<h3>This quiz is locked</h3><p>Unlock it to take it.</p><p style="margin-top:14px"><a class="btn primary" href="#/quizzes">Back to quizzes</a></p></div>`;
    const missed = ((S.state.me && S.state.me.missed) || {})[quiz.id] || [];
    let mode = query && query.get('mode');
    if (mode === 'practice' && !missed.length) mode = 'full';
    if (mode !== 'exam' && mode !== 'practice' && mode !== 'cards') mode = 'full';
    who = ctx.user() ? ctx.user().id : 'guest';
    const saved = loadRun(quiz, mode);
    if (saved) { pending = { quiz, mode, saved }; run = null; } else { pending = null; start(quiz, mode, missed); }
    return html`<div class="runner ${quiz.paid ? 'no-copy' : ''}" id="runner"></div>`;
  },
  after() { if (pending) mount(document.getElementById('runner'), resumeCard()); else if (run) draw(); },
};
runner.needsLogin.displayName = 'needsLogin';

/* Sharing: a link that opens the quiz. Someone who is not logged in is sent to log in or sign up first, then straight to the quiz. */
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) { /* fall through */ }
  try { const ta = document.createElement('textarea'); ta.value = t; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok; } catch (e) { return false; }
}
// Opens the phone's share sheet when there is one; otherwise a dialog that stays until closed.
async function shareOut(title, text, url) {
  try { if (navigator.share) { await navigator.share({ title, text, url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  const all = text + '\n' + url; const enc = encodeURIComponent(all);
  const { box } = dialog(html`<div class="sheet"><h3>Share</h3><p class="tiny muted">Send this to your class group.</p>
    <textarea class="share-text" readonly rows="7">${all}</textarea>
    <div class="more-list"><button class="btn primary" data-sh="copy" type="button">${icon('file', 16)} Copy message</button>
      <a class="btn ghost" href="https://wa.me/?text=${enc}" target="_blank" rel="noopener noreferrer">WhatsApp</a>
      <a class="btn ghost" href="https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}" target="_blank" rel="noopener noreferrer">Telegram</a></div>
    <button class="btn ghost block" data-close type="button">Done</button></div>`);
  const ta = box.querySelector('textarea'); const cb = box.querySelector('[data-sh=copy]');
  cb.addEventListener('click', async () => { ta.select(); cb.textContent = (await copyText(all)) ? 'Copied ✓' : 'Press and hold the text to copy'; });
}
export const actions = {
  'quiz-share'(el) {
    const d = el.dataset; const url = siteOrigin() + '/#/quiz/' + d.id;
    const sh = document.querySelector('.sheet .btn.block');
    shareOut(d.title, `Try this quiz on Altidian: ${d.course}, ${d.title} (${d.n} questions). Instant answers, and it counts on the leaderboard.`, url).then(() => { if (sh && sh.isConnected) sh.click(); }); // close the ⋯ menu once shared
  },
  'qz-share-score'() {
    if (!run || !run.result) return; const r = run.result; const q = run.quiz;
    shareOut(q.title, `I got ${r.correct}/${r.total} (${pct(r.correct, r.total)}%) in ${q.course}: ${q.title} on Altidian. Can you beat me?`, siteOrigin() + '/#/quiz/' + q.id);
  },
  'qz-scope': (el, ev, { renderView }) => { scopeState.v = el.dataset.v; F.course = ''; renderView(); },
  'qz-course': (el, ev, { renderView }) => { F.course = el.dataset.v; renderView(); },
  'qz-pick'(el) {
    if (!run || run.result) return;
    const qi = run.list[run.i]; const v = run.perm[qi][Number(el.dataset.i)];
    if (run.mode === 'exam') { run.answers[qi] = v; run.picked = v; draw(); return; }
    if (run.picked !== null) return;
    run.picked = v; run.answers[qi] = v; draw();
    const nx = document.querySelector('[data-action="qz-next"]'); if (nx) nx.focus();
  },
  'qz-resume'() { if (!pending) return; restoreRun(pending.quiz, pending.saved); pending = null; draw(); window.scrollTo(0, 0); },
  'qz-fresh'(el, ev, ctx) { if (!pending) return; const { quiz, mode } = pending; pending = null; const missed = ((ctx.S.state.me && ctx.S.state.me.missed) || {})[quiz.id] || []; start(quiz, mode, missed); draw(); window.scrollTo(0, 0); },
  'qz-time'(el) { if (!run || run.endAt) return; run.endAt = Date.now() + Number(el.dataset.min) * 60000; draw(); window.scrollTo(0, 0); },
  'qz-card-show'() { autoOff(); run.show = true; draw(); },
  'sp-card'() {
    if (!run || run.mode !== 'cards') return;
    if (speechState() !== 'idle') { stopSpeech(); run.auto = false; draw(); return; }
    const q = run.quiz.questions[run.queue[0]];
    if (!startSpeech(run.show ? answerText(q) : q.q)) return;
  },
  'sp-auto'() {
    if (!run || run.mode !== 'cards') return;
    if (run.auto) { autoOff(); draw(); return; }
    if (!canSpeak() || noVoiceHelp()) { toast(noVoiceHelp() || 'Reading aloud is not supported on this phone.', 'bad'); return; }
    run.auto = true; autoStep();
  },
  'sp-quiz'() {
    if (!run || run.mode === 'cards' || run.result) return;
    if (speechState() !== 'idle') { stopSpeech(); draw(); return; }
    const qi = run.list[run.i]; const q = quizQ(qi); const locked = run.mode !== 'exam' && run.picked !== null;
    startSpeech(locked ? answerText(q) : questionText(qi));
  },
  'qz-card-got'() { autoOff(); run.queue.shift(); run.show = false; draw(); },
  'qz-card-again'() { autoOff(); const i = run.queue.shift(); run.again.add(i); run.queue.splice(Math.min(3, run.queue.length), 0, i); run.show = false; draw(); },
  'qz-cards-again'() { start(run.quiz, 'cards'); draw(); },
  'qz-goto'(el) {
    if (!run || run.result || run.mode !== 'exam') return;
    const n = Number(el.dataset.n); if (!(n >= 0 && n < run.list.length) || n === run.i) return;
    run.i = n; run.picked = null; draw(); window.scrollTo(0, 0);
  },
  'qz-flag'() { if (!run || run.mode !== 'exam' || run.result) return; const qi = run.list[run.i]; run.flags.has(qi) ? run.flags.delete(qi) : run.flags.add(qi); draw(); },
  async 'qz-submit'(el, ev, ctx) { if (!run || run.mode !== 'exam' || run.result) return; ctxRef = ctx; if (!confirmSubmit()) return; el.disabled = true; await submit(); el.disabled = false; },
  'qz-prev'() { if (!run || run.i === 0) return; run.i--; run.picked = null; draw(); window.scrollTo(0, 0); },
  async 'qz-next'(el, ev, ctx) {
    if (!run) return; ctxRef = ctx;
    const exam = run.mode === 'exam';
    if (!exam && run.picked === null) return;
    if (run.i + 1 < run.list.length) { run.i++; run.picked = null; draw(); window.scrollTo(0, 0); return; }
    if (exam && !confirmSubmit()) return;
    el.disabled = true; await submit(); el.disabled = false;
  },
  'qz-again'() { start(run.quiz, run.mode === 'practice' ? 'full' : run.mode); draw(); window.scrollTo(0, 0); },
  'qz-mistakes'() { start(run.quiz, 'practice', run.result.missed); draw(); window.scrollTo(0, 0); },
  'qz-practice-again'() { start(run.quiz, 'practice', run.result.left); draw(); window.scrollTo(0, 0); },
  'qz-review'() { const b = document.getElementById('review'); b.innerHTML = reviewHtml().s; b.scrollIntoView({ behavior: 'smooth' }); },
  'qz-quit'(el, ev, { go }) { if (run.result || run.mode === 'cards' || (run.mode === 'exam' && !run.endAt) || true) { stopTimer(); if (!run.result) saveRun(); go('/quizzes'); } },
};
