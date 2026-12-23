import * as C from './core.js';
const { fmt, parseMoney, iso } = C;

/* ---------- storage: this phone only ---------- */
const KEY = 'tally.v1', PREV = 'tally.v1.prev';
let state = null, demo = false, broken = null;
function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(KEY);
    state = raw ? C.sanitize(JSON.parse(raw)) : null; broken = null;
  } catch (e) { state = null; broken = { raw, why: e.message }; }
}
function save() {
  if (demo) return true;
  try {
    const next = JSON.stringify(state), old = localStorage.getItem(KEY);
    if (old && old !== next) localStorage.setItem(PREV, old);
    localStorage.setItem(KEY, next);
    navigator.storage?.persist?.().catch(() => {});
    return true;
  } catch { return false; }
}
// Apply a change, store it, redraw. If storing fails, nothing changes.
function commit(fn, msg) {
  const before = JSON.stringify(state);
  fn(state);
  if (!save()) { state = JSON.parse(before); toast('Your phone refused to save that. Nothing was changed.'); return false; }
  closeSheet(); render();
  if (msg) toast(msg, () => { state = JSON.parse(before); save(); render(); });
  return true;
}

/* ---------- helpers ---------- */
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const h = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const money = (c, o) => (state?.settings.hide ? '$••••' : fmt(c, o));
const short = c => (state?.settings.hide ? '$••' : C.compact(c));
const whole = { cents: false };
const D = (s, o) => new Date(s + 'T12:00').toLocaleDateString('en-CA', o);
const day = s => D(s, { month: 'short', day: 'numeric', year: 'numeric' });
const mon = s => D(s.slice(0, 7) + '-15', { month: 'short', year: 'numeric' });
const acct = id => state.accounts.find(a => a.id === id);
const color = a => (a.slot < 8 ? `var(--s${a.slot})` : 'var(--axis)');
const meter = (frac, over, label) => `<div class="meter${over ? ' over' : ''}" role="img" aria-label="${h(label)}"><i style="width:${(Math.max(0, Math.min(1, frac)) * 100).toFixed(1)}%"></i></div>`;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const input = c => (c / 100).toFixed(2);
const installed = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const I = {
  home: '<path d="M4 20v-6h5v6M9 20V9h6v11M15 20V4h5v16M3 20h18"/>',
  accounts: '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10.5h18M7 15h4"/>',
  goals: '<path d="M6 21V4M6 5h12l-3 4 3 4H6"/>',
  spending: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9.5 8h5M9.5 12h5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  eyeoff: '<path d="M4 4l16 16M9.5 5.9A9 9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3 3.7M6 7.8A16 16 0 0 0 2.5 12S6 18.5 12 18.5c1.5 0 2.8-.4 4-1"/>',
  left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>',
};
const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;

let toastTimer;
function toast(msg, undo) {
  const t = $('#toast'); t.replaceChildren(Object.assign(document.createElement('span'), { textContent: msg }));
  if (undo) { const b = Object.assign(document.createElement('button'), { textContent: 'Undo' }); b.onclick = () => { undo(); toast('Undone'); }; t.append(b); }
  t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), undo ? 6000 : 3500);
}

/* ---------- screens ---------- */
let tab = 'home', step = null, range = null, spendMonth = null, what = null;
const top = (title, extra = '') => `<header class="top"><h1>${title}</h1><div>${extra}
  <button class="icon" data-act="hide" aria-label="${state.settings.hide ? 'Show' : 'Hide'} amounts">${icon(state.settings.hide ? 'eyeoff' : 'eye')}</button>
  <button class="icon" data-act="settings" aria-label="Settings and backup">${icon('gear')}</button></div></header>`;

function render() {
  const v = $('#view'), y = scrollY, nav = $('#tabs');
  nav.hidden = !state;
  if (!state) { v.innerHTML = broken ? recovery() : welcome(); return; }
  nav.innerHTML = [['home', 'Home'], ['accounts', 'Accounts'], ['plus'], ['goals', 'Goals'], ['spending', 'Spending']].map(([k, t]) => k === 'plus'
    ? `<button class="plus" data-act="entry" aria-label="Add, deduct or move money"><span>${icon('plus')}</span></button>`
    : `<button data-tab="${k}"${tab === k ? ' aria-current="page"' : ''}>${icon(k)}${t}</button>`).join('');
  v.innerHTML = (demo ? `<div class="note"><span>These are made-up numbers.</span><button class="link" data-act="leave-demo">Use mine</button></div>` : '') + screens[tab]();
  if (tab === 'home') drawChart();
  if (tab === 'goals') updateWhatIf();
  scrollTo(0, y);
}

const welcome = () => `<section class="welcome"><img src="icons/icon-180.png" alt="">
  <h1>Your net worth, kept on your phone</h1>
  <p>What you enter is saved on this device only. There's no account and nothing is uploaded.</p>
  ${isIOS() && !installed() ? `<div class="card"><h2>First, add Tally to your Home Screen</h2><ol class="sub"><li>In Safari, tap Share. It may be behind the three dots.</li><li>Tap Add to Home Screen.</li><li>Keep Open as Web App on, then tap Add.</li></ol><p class="sub">Then open it from the new icon. Anything you enter here in Safari won't carry over.</p></div>` : ''}
  <button class="btn" data-act="restore">Load my file</button>
  <button class="btn alt" data-act="fresh">Set it up myself</button>
  <button class="btn alt" data-act="demo">Look around with sample numbers</button></section>`;

const recovery = () => `<section class="welcome"><h1>Tally couldn't read your saved data</h1>
  <p>${h(broken.why)} Nothing has been deleted. Save a copy first, then restore.</p>
  <button class="btn" data-act="save-raw">Save a copy of the data</button>
  <button class="btn alt" data-act="use-prev">Go back one change</button>
  <button class="btn alt" data-act="restore">Restore from a backup</button></section>`;

function stepInfo(g) {
  const now = C.total(state), left = g.amount - now, name = g.name && g.id !== 'goal' ? h(g.name) + ', ' : '';
  if (g.done) return `<b>${name}${short(g.amount)}</b> reached.`;
  let need = '';
  if (g.date) {
    const m = C.dayNum(g.date) - C.dayNum(iso());
    const ex = state.extras.filter(x => !x.done && x.month <= g.date.slice(0, 7)).reduce((t, x) => t + x.amount, 0);
    need = m < 0 ? ` Its date has passed.` : ex >= left ? ` The one-time money you expect would cover it.` : ` That's ${money((left - ex) / Math.max(1, m / 30.44), whole)} a month${ex ? ' on top of the one-time money you expect' : ''}.`;
  }
  return `<b>${name}${short(g.amount)}</b>${g.date ? ' by ' + mon(g.date) : ''}: ${money(left, whole)} to go.${need}`;
}

const screens = {
  home() {
    const now = C.total(state), segs = C.segments(state), m = C.month(state, C.ym(iso()));
    const cur = segs.find(g => !g.done) || segs.at(-1), sel = segs.find(g => g.id === step) || cur;
    const plan = C.planToday(state), gap = plan === null ? null : now - plan, chg = m.saved + m.extra + m.market;
    const last = state.settings.lastCheckin, since = last ? C.dayNum(iso()) - C.dayNum(last) : null;
    const b = C.balances(state), pos = state.accounts.filter(a => b[a.id] > 0), sum = pos.reduce((t, a) => t + b[a.id], 0);
    const nb = state.settings.lastBackup, needBackup = !demo && state.entries.length > state.accounts.length && (!nb || C.dayNum(iso()) - C.dayNum(nb) > 30);
    return top('Tally') + `
    <section class="hero"><div class="big">${money(now, whole)}</div>
      <p>${chg ? `<b>${chg > 0 ? 'Up' : 'Down'} ${money(Math.abs(chg), whole)}</b> this month` : 'No change yet this month'}${gap === null ? '' : Math.abs(gap) < 10000 ? ', right on plan' : `, ${money(Math.abs(gap), whole)} ${gap > 0 ? 'ahead of' : 'behind'} plan`}</p>
      <div class="stairs">${segs.map((g, i) => `<button data-step="${h(g.id)}" aria-pressed="${g === sel}" aria-label="${short(g.amount)}, ${Math.round(g.fill * 100)}% done">
        <span class="step" style="height:${Math.round(segs.length === 1 ? 140 : 44 + 96 * i / (segs.length - 1))}px"><i style="height:${(g.fill * 100).toFixed(1)}%"></i></span><span class="lab">${g.done ? '✓ ' : ''}${short(g.amount)}</span></button>`).join('')}</div>
      <p class="stepinfo">${stepInfo(sel)}</p></section>
    ${since === null || since >= state.settings.every ? `<section class="card"><h2>${since === null ? 'Do your first check-in' : `It's been ${plural(since, 'day')} since your last check-in`}</h2><p class="sub" style="margin:4px 0 14px">Type in what each account shows today. It takes about two minutes.</p><button class="btn" data-act="checkin">Check in</button></section>` : ''}
    <section class="card"><div class="head"><h2>${D(iso(), { month: 'long' })}</h2>${since !== null && since < state.settings.every ? '<button class="link" data-act="checkin">Check in</button>' : ''}</div>
      <div class="split"><span>Saved</span><span class="num"><b>${money(m.saved, whole)}</b>${state.saveTarget ? ` of ${money(state.saveTarget, whole)}` : ''}</span></div>
      ${state.saveTarget ? meter(m.saved / state.saveTarget, false, 'Saved this month against target') : ''}
      <div class="stats"><div><span class="sub">Market moves</span><b>${money(m.market, { cents: false, sign: true })}</b></div><div><span class="sub">One-time money</span><b>${money(m.extra, { cents: false, sign: true })}</b></div></div></section>
    <section class="card"><div class="head"><h2>Net worth</h2><div class="seg" id="range"></div></div><div id="chart"></div></section>
    <section class="card"><div class="head"><h2>Where it sits</h2></div>
      ${sum ? `<div class="mix" aria-hidden="true">${pos.map(a => `<i style="flex:${b[a.id] / sum};background:${color(a)}"></i>`).join('')}</div>` : ''}
      ${state.accounts.map(a => accountRow(a, b, b[a.id] > 0 ? Math.round(b[a.id] / sum * 100) + '%' : '')).join('')}</section>
    <section class="card"><div class="head"><h2>Recent activity</h2>${state.entries.length ? '<button class="link" data-act="history">See all</button>' : ''}</div>${entryRows(state.entries, 4)}</section>
    ${needBackup ? `<div class="note"><span>${nb ? `Your last backup was ${day(nb)}.` : "You haven't saved a backup yet."}</span><button class="link" data-act="backup">Back up</button></div>` : ''}`;
  },

  accounts() {
    const b = C.balances(state);
    return top('Accounts') + Object.entries(C.KINDS).map(([k, t]) => {
      const list = state.accounts.filter(a => a.kind === k); if (!list.length) return '';
      return `<section class="card"><div class="head"><h2>${t}</h2><b class="num">${money(list.reduce((s, a) => s + b[a.id], 0))}</b></div>${list.map(a => accountRow(a, b, h(a.note))).join('')}</section>`;
    }).join('') + `<button class="btn" data-act="checkin">Check in all balances</button><button class="btn alt" data-act="account-new">Add an account</button>`;
  },

  goals() {
    const now = C.total(state), segs = C.segments(state), pc = C.pace(state), segPlan = C.project(state), actual = pc === null ? null : C.project(state, { save: pc });
    const w = what ||= { save: state.saveTarget, growth: state.growth }, max = Math.max(300000, Math.ceil(state.saveTarget * 2 / 50000) * 50000);
    return top('Goals') + `
    <section class="card"><div class="head"><h2>${money(state.goal.amount, whole)} net worth</h2><button class="link" data-act="goal">Edit</button></div>
      ${meter(now / state.goal.amount, false, 'Progress to goal')}
      <p>${segPlan.hit ? (segPlan.points.length < 2 ? 'You made it.' : `Saving ${money(state.saveTarget, whole)} a month gets you there in <b>${mon(segPlan.hit)}</b>.`) : 'At this saving target you never get there.'}${state.goal.date ? ` Your date is ${mon(state.goal.date)}.` : ''}</p>
      <p class="sub" style="margin-top:4px">${actual ? `Your recent average is ${money(pc, whole)} a month, which means ${actual.hit ? mon(actual.hit) : 'not getting there'}.` : 'After one full month, your real pace shows up here too.'}</p></section>
    <section class="card"><div class="head"><h2>Try a different pace</h2></div>
      <label class="field"><span class="split"><span>Saved each month</span><b class="num" id="w-save"></b></span><input type="range" id="r-save" min="0" max="${max}" step="2500" value="${w.save}"></label>
      <label class="field"><span class="split"><span>Yearly growth on investments</span><b class="num" id="w-growth"></b></span><input type="range" id="r-growth" min="-5" max="10" step="0.5" value="${w.growth}"></label>
      <p id="w-out" aria-live="polite"></p><p class="sub">Growth is a guess. Markets can fall for years.</p><button class="btn alt" data-act="use-whatif" id="w-use" style="margin-top:14px">Make this my target</button></section>
    <section class="card"><div class="head"><h2>Segments</h2><button class="link" data-act="ms-new">Add</button></div>
      ${segs.map((g, i) => `<button class="block${i ? '' : ' first'}" ${g.id === 'goal' ? 'data-act="goal"' : `data-ms="${h(g.id)}"`}><span class="split"><b>${g.done ? '✓ ' : ''}${short(g.amount)}${g.name && g.id !== 'goal' ? ` <span class="sub">${h(g.name)}</span>` : ''}</b><span class="sub">${g.done ? 'Reached' : g.date ? 'by ' + mon(g.date) : 'No date'}</span></span>${meter(g.fill, false, Math.round(g.fill * 100) + '% done')}</button>`).join('')}</section>
    <section class="card"><div class="head"><h2>Account targets</h2><button class="link" data-act="rule-new">Add</button></div>
      ${state.rules.map((r, i) => { const s = C.ruleStatus(state, r), left = r.amount - s.value; return `<button class="block${i ? '' : ' first'}" data-rule="${h(r.id)}"><span class="split"><b>${h(r.name)}</b><span class="num">${money(s.value, whole)} of ${money(r.amount, whole)}</span></span>${meter(s.frac, !s.ok, r.name)}<span class="${s.ok ? 'sub' : 'bad'}">${ruleText(r, s, left)}</span></button>`; }).join('') || '<p class="sub">Set a minimum, a maximum, or an amount to contribute.</p>'}</section>
    <section class="card"><div class="head"><h2>One-time money you expect</h2><button class="link" data-act="extra-new">Add</button></div>
      ${state.extras.map((x, i) => `<button class="row${i ? '' : ' first'}" data-extra="${h(x.id)}"><span class="grow"><b>${h(x.name)}</b><span class="sub">${x.done ? '✓ Arrived' : x.month < C.ym(iso()) ? `Expected ${mon(x.month)}, not in yet` : mon(x.month)}</span></span><span class="num">${money(x.amount, whole)}</span></button>`).join('') || '<p class="sub">A tax refund or bonus, for example. It counts toward your goal date.</p>'}</section>`;
  },

  spending() {
    const m = spendMonth ||= C.ym(iso()), s = C.spending(state, m), left = s.target - s.spent, yr = Object.keys(state.spend).filter(k => k.slice(0, 4) === m.slice(0, 4) && C.spending(state, k).spent);
    const avg = yr.length ? yr.reduce((t, k) => t + C.spending(state, k).spent, 0) / yr.length : 0;
    return top('Spending') + `<section class="card"><div class="head"><button class="icon" data-act="prev-month" aria-label="Previous month" style="margin:-8px">${icon('left')}</button><h2>${mon(m)}</h2><button class="icon" data-act="next-month" aria-label="Next month" style="margin:-8px" ${m >= C.ym(iso()) ? 'disabled hidden' : ''}>${icon('right')}</button>${m >= C.ym(iso()) ? '<span style="width:28px"></span>' : ''}</div>
      <div class="split"><span>Spent</span><span class="num"><b>${money(s.spent, whole)}</b> of ${money(s.target, whole)}</span></div>${meter(s.target ? s.spent / s.target : 0, left < 0, 'Spent against target')}
      <p class="${left < 0 ? 'bad' : 'sub'}">${left < 0 ? `Over by ${money(-left, whole)}` : `${money(left, whole)} left this month`}${yr.length > 1 ? `. ${m.slice(0, 4)} average is ${money(avg, whole)} a month` : ''}</p></section>
    <section class="card"><div class="head"><h2>Categories</h2><button class="link" data-act="cat-new">Add</button></div>
      ${s.rows.map((r, i) => `<button class="block${i ? '' : ' first'}" data-cat="${h(r.id)}"><span class="split"><span>${h(r.name)}</span><span class="num"><b>${money(r.spent, whole)}</b> of ${money(r.target, whole)}</span></span>${meter(r.target ? r.spent / r.target : +(r.spent > 0), r.spent > r.target, r.name)}${r.spent > r.target ? `<span class="bad">Over by ${money(r.spent - r.target, whole)}</span>` : ''}</button>`).join('') || '<p class="sub">Add the categories you want to keep an eye on.</p>'}</section>
    <p class="sub" style="padding:0 4px">Spending here is only compared with your targets. It doesn't change your account balances.</p>`;
  },
};
const ruleText = (r, s, left) => r.type === 'atleast' ? (s.ok ? (left ? `✓ ${money(-left, whole)} above your minimum` : '✓ Right at your minimum') : `Below your minimum by ${money(left, whole)}`)
  : r.type === 'atmost' ? (s.ok ? `✓ ${money(left, whole)} under your maximum` : `Over your maximum by ${money(-left, whole)}`)
  : !s.ok ? `Over the limit by ${money(-left, whole)}` : left === 0 ? '✓ All of it used' : `${money(left, whole)} left to contribute${r.to ? ' by ' + day(r.to) : ''}${r.from > iso() ? `. Counting starts ${day(r.from)}` : ''}`;
const accountRow = (a, b, sub) => `<button class="row" data-account="${h(a.id)}"><i class="dot" style="background:${color(a)}"></i><span class="grow"><span>${h(a.name)}</span>${sub ? `<span class="sub">${sub}</span>` : ''}</span><span class="num">${money(b[a.id])}</span></button>`;

const KIND = { open: 'Starting balance', add: 'Added', deduct: 'Deducted', move: 'Moved', checkin: 'Check-in' };
function entryRows(list, max = 1e9, only) {
  const rows = [...list].sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts).slice(0, max);
  return rows.map((e, i) => {
    const parts = only ? e.parts.filter(p => p.a === only) : e.parts;
    const v = e.kind === 'move' && !only ? e.parts.at(-1).d : parts.reduce((t, p) => t + p.d, 0);
    const where = e.kind === 'move' ? e.parts.map(p => h(acct(p.a)?.name)).join(' to ') : e.parts.length === 1 ? h(acct(e.parts[0].a)?.name) : plural(e.parts.length, 'account');
    return `<button class="row${i ? '' : ' first'}" data-entry="${h(e.id)}"><span class="grow"><span>${h(e.note) || KIND[e.kind] || 'Entry'}</span><span class="sub">${where}, ${day(e.date)}</span></span><span class="num ${e.kind === 'move' && !only ? '' : v > 0 ? 'good' : ''}">${money(v, { sign: e.kind !== 'move' || !!only })}</span></button>`;
  }).join('') || '<p class="sub">Nothing yet.</p>';
}

/* ---------- chart ---------- */
function drawChart() {
  const el = $('#chart'), hist = C.series(state), proj = C.project(state);
  const thin = state.entries.every(e => e.kind === 'open'), mode = range || (thin ? 'goal' : 'past');
  $('#range').innerHTML = [['past', 'So far'], ['goal', 'To goal']].map(([k, t]) => `<button data-range="${k}" aria-pressed="${mode === k}">${t}</button>`).join('');
  if (mode === 'past' && thin) { el.innerHTML = '<p class="sub">Your history draws itself here from your second check-in on.</p>'; return; }
  const future = mode === 'goal' ? proj.points.slice(0, proj.hit ? undefined : 121) : [];
  const pts = [...hist.map(p => ({ ...p, k: 'Actual' })), ...future.slice(1).map(p => ({ ...p, k: 'Projected' }))];
  const W = el.clientWidth, H = 190, L = 44, R = 10, T = 12, B = 24;
  const xs = pts.map(p => C.dayNum(p.date)), x0 = xs[0], x1 = Math.max(xs.at(-1), x0 + 1);
  let lo = Math.min(...pts.map(p => p.value)), hi = Math.max(...pts.map(p => p.value), mode === 'goal' ? state.goal.amount : -Infinity);
  if (hi === lo) hi = lo + 100000;
  const raw = (hi - lo) / 3, p10 = 10 ** Math.floor(Math.log10(raw)), tick = [1, 2, 2.5, 5, 10].map(k => k * p10).find(k => k >= raw);
  lo = Math.floor(lo / tick) * tick; hi = Math.ceil(hi / tick) * tick;
  const X = d => L + (d - x0) / (x1 - x0) * (W - L - R), Y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const path = a => a.map((p, i) => `${i ? 'L' : 'M'}${X(C.dayNum(p.date)).toFixed(1)} ${Y(p.value).toFixed(1)}`).join('');
  let grid = ''; for (let v = lo; v <= hi + 1; v += tick) grid += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${short(v)}</text>`;
  const lastH = hist.at(-1), hitRow = proj.hit && mode === 'goal';
  const tbl = mode === 'past' ? [...pts].reverse() : pts.filter((p, i) => p.k === 'Projected' ? p.date.slice(5, 7) === '12' || i === pts.length - 1 : p === pts.findLast(q => q.k === 'Actual'));
  el.innerHTML = `<div class="read" aria-live="off"><b></b><span class="sub"></span></div>
    <div class="chart"><svg height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Net worth over time. The same numbers are in the table below.">${grid}
      <text x="${L}" y="${H - 4}">${mon(pts[0].date)}</text><text x="${W - R}" y="${H - 4}" text-anchor="end">${mon(pts.at(-1).date)}</text>
      ${mode === 'goal' ? `<line x1="${L}" x2="${W - R}" y1="${Y(state.goal.amount)}" y2="${Y(state.goal.amount)}" stroke="var(--ink2)" stroke-width="1.5" stroke-dasharray="6 4"/>` : `<path d="${path(hist)}L${X(xs.at(-1))} ${H - B}L${L} ${H - B}Z" fill="var(--accent)" opacity=".1"/>`}
      ${future.length ? `<path d="${path(future)}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-dasharray="2 5" stroke-linecap="round"/>` : ''}
      <path d="${path(hist)}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      <line class="cross" y1="${T}" y2="${H - B}" stroke="var(--axis)" visibility="hidden"/>
      <circle class="mark" r="5" fill="var(--accent)" stroke="var(--card)" stroke-width="2"/></svg></div>
    ${mode === 'goal' ? `<div class="keys"><span><svg><path d="M1 2h18" stroke="var(--accent)" stroke-width="2"/></svg>Actual</span><span><svg><path d="M1 2h18" stroke="var(--accent)" stroke-width="2" stroke-dasharray="2 5" stroke-linecap="round"/></svg>Projected</span><span><svg><path d="M1 2h18" stroke="var(--ink2)" stroke-width="1.5" stroke-dasharray="6 4"/></svg>Goal ${short(state.goal.amount)}</span></div>` : ''}
    <details><summary>View as a table</summary><table><tr><th>Date</th><th>Net worth</th></tr>${tbl.map(p => `<tr><td>${day(p.date)}${p.k === 'Projected' ? ', projected' : ''}</td><td>${money(p.value, whole)}</td></tr>`).join('')}</table></details>`;
  const mark = $('.mark', el), cross = $('.cross', el), box = $('.chart', el), svg = $('svg', box);
  const show = (p, live) => {
    const x = X(C.dayNum(p.date));
    mark.setAttribute('cx', x); mark.setAttribute('cy', Y(p.value));
    cross.setAttribute('x1', x); cross.setAttribute('x2', x); cross.setAttribute('visibility', live ? 'visible' : 'hidden');
    $('.read b', el).textContent = money(p.value, whole);
    $('.read span', el).textContent = `${day(p.date)}${p.k === 'Projected' ? ', projected' : ''}`;
  };
  const rest = () => (hitRow && pts.length > 1 ? show(pts.at(-1)) : show({ ...lastH, k: 'Actual' }));
  const at = e => {
    const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * W;
    show(pts.reduce((a, p) => Math.abs(X(C.dayNum(p.date)) - x) < Math.abs(X(C.dayNum(a.date)) - x) ? p : a), true);
  };
  box.onpointerdown = box.onpointermove = at; box.onpointerleave = box.onpointercancel = rest;
  rest();
}

/* ---------- sheets ---------- */
const dlg = $('#sheet');
let onSave = null;
function sheet(title, body, { saveLabel, save: fn, ready } = {}) {
  onSave = fn || null;
  dlg.innerHTML = `<form novalidate><div class="bar"><button type="button" class="link" data-act="close">${fn ? 'Cancel' : 'Done'}</button><h2>${title}</h2>${fn ? `<button class="link">${saveLabel || 'Save'}</button>` : '<span></span>'}</div><div class="body"><p class="err" role="alert"></p>${body}</div></form>`;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0; document.documentElement.style.overflow = 'hidden';
  ready?.(dlg);
}
const closeSheet = () => { if (dlg.open) dlg.close(); };
dlg.addEventListener('close', () => { document.documentElement.style.overflow = ''; onSave = null; });
dlg.addEventListener('submit', e => { e.preventDefault(); fail(''); if (onSave) onSave(dlg); });
dlg.addEventListener('click', e => { if (e.target === dlg) closeSheet(); });
function fail(msg, el) {
  $('.err', dlg).textContent = msg; $$('[aria-invalid]', dlg).forEach(x => x.removeAttribute('aria-invalid'));
  if (msg) { dlg.scrollTop = 0; el?.setAttribute('aria-invalid', 'true'); el?.focus(); }
  return false;
}
const val = n => $(`[name="${n}"]`, dlg)?.value.trim() ?? '';
// Reads a money field. Returns null after showing the problem.
function amt(n, what, { min = -Infinity, blank } = {}) {
  const el = $(`[name="${n}"]`, dlg);
  if (blank !== undefined && !el.value.trim()) return blank;
  const v = parseMoney(el.value);
  if (v === null || v < min) { fail(`Enter ${what} as a number, like 250 or 1,250.50.`, el); return null; }
  return v;
}
const F = {
  money: (n, label, v = '', hint = '', cls = '') => `<label class="field ${cls}"><span>${label}</span><input name="${n}" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${h(v)}">${hint ? `<span class="hint">${hint}</span>` : ''}</label>`,
  text: (n, label, v = '', ph = '') => `<label class="field"><span>${label}</span><input name="${n}" autocomplete="off" maxlength="80" value="${h(v)}" placeholder="${h(ph)}"></label>`,
  date: (n, label, v = '', max = '') => `<label class="field"><span>${label}</span><input type="date" name="${n}" value="${h(v)}" ${max ? `max="${max}"` : ''}></label>`,
  month: (n, label, v = '') => `<label class="field"><span>${label}</span><input type="month" name="${n}" value="${h(v)}" placeholder="2030-01"></label>`,
  select: (n, label, opts, v) => `<label class="field"><span>${label}</span><select name="${n}">${opts.map(([k, t]) => `<option value="${h(k)}"${k === v ? ' selected' : ''}>${h(t)}</option>`).join('')}</select></label>`,
  toggle: (n, label, on, hint = '') => `<label class="switch"><span>${label}${hint ? `<span class="hint" style="margin:0">${hint}</span>` : ''}</span><input type="checkbox" role="switch" name="${n}" ${on ? 'checked' : ''}></label>`,
  seg: (opts, v) => `<div class="seg">${opts.map(([k, t]) => `<button type="button" data-seg="${k}" aria-pressed="${k === v}">${t}</button>`).join('')}</div>`,
};
const accounts = () => state.accounts.map(a => [a.id, a.name]);
const del = (label, act) => `<button type="button" class="btn danger" data-act="${act}" data-confirm="Tap again to ${label.toLowerCase()}" style="margin-top:24px">${label}</button>`;
const pastDate = () => { const d = val('date') || iso(); return d > iso() ? (fail("Pick today or an earlier date.", $('[name=date]', dlg)), null) : d; };

function entrySheet(mode = 'add', id, extra) {
  if (!state.accounts.length) return accountSheet();
  const x = extra && state.extras.find(e => e.id === extra), lastUsed = [...state.entries].reverse().find(e => e.kind === 'add' || e.kind === 'deduct')?.parts[0].a,
    first = acct(lastUsed) || state.accounts.find(a => a.kind === 'cash') || state.accounts[0];
  let m = mode;
  sheet('Money in or out', `${F.seg([['add', 'Add'], ['deduct', 'Deduct'], ...(state.accounts.length > 1 ? [['move', 'Move']] : [])], m)}
    ${F.money('amount', 'Amount', x ? input(x.amount) : '', '', 'amount')}
    ${F.select('a', 'Account', accounts(), id || first.id)}
    <div id="to">${F.select('b', 'To', accounts(), (state.accounts.find(a => a.id !== (id || first.id)) || first).id)}</div>
    ${F.date('date', 'Date', iso(), iso())}${F.text('note', 'Note (optional)', x?.name || '')}
    <div id="one">${F.toggle('extra', 'One-time money', !!x, 'A gift or refund, kept out of your monthly saving')}</div>`, {
    ready() {
      const sync = () => {
        const debt = acct(val('a'))?.kind === 'debt';
        $('[data-seg=add]', dlg).textContent = debt ? 'Pay down' : 'Add'; $('[data-seg=deduct]', dlg).textContent = debt ? 'Owe more' : 'Deduct';
        $('#to').hidden = m !== 'move'; $('#one').hidden = m === 'move';
        $('[name=a]', dlg).closest('label').firstElementChild.textContent = m === 'move' ? 'From' : 'Account';
      };
      dlg.onseg = k => { m = k; sync(); }; $('[name=a]', dlg).onchange = sync; sync(); if (!x) $('[name=amount]', dlg).focus();
    },
    save() {
      const v = amt('amount', 'an amount', { min: 1 }); if (v === null) return;
      const date = pastDate(); if (!date) return;
      const a = val('a'), b = val('b'), note = val('note');
      if (m === 'move' && a === b) return fail('Pick two different accounts.');
      const e = m === 'move' ? C.moveEntry(a, b, v, date, note) : C.addEntry(a, m === 'deduct' ? -v : v, date, note, $('[name=extra]', dlg).checked);
      commit(s => { s.entries.push(e); const y = s.extras.find(q => q.id === extra); if (y) y.done = true; },
        m === 'move' ? `Moved ${money(v)} to ${acct(b).name}` : `${acct(a).name} is now ${money(C.balances(state)[a] + (m === 'deduct' ? -v : v))}`);
    },
  });
}

function checkinSheet(ids) {
  const list = state.accounts.filter(a => !ids || ids.includes(a.id)), b = C.balances(state);
  if (!list.length) return accountSheet();
  sheet(ids ? 'Update balance' : 'Check in', `<p class="sub" style="margin-bottom:18px">Enter what each account shows right now. Leave anything that hasn't changed.</p>
    ${list.map((a, i) => `<div>${F.money('b' + i, `${h(a.name)}${a.kind === 'debt' ? ' (what you owe)' : ''}`, input(a.kind === 'debt' ? -b[a.id] : b[a.id]))}
      ${a.kind === 'invest' ? `<div id="p${i}" hidden>${F.money('p' + i, `How much of that did you put in or take out?`, '', 'Leave blank if it was all the market. Use a minus for money out.')}</div>` : ''}</div>`).join('')}`, {
    ready() {
      list.forEach((a, i) => {
        const el = $(`[name=b${i}]`, dlg); el.onfocus = () => setTimeout(() => el.select(), 0);
        if (a.kind === 'invest') el.oninput = () => { const v = parseMoney(el.value); $('#p' + i).hidden = v === null || v === b[a.id]; };
      });
    },
    save() {
      const rows = [];
      for (let i = 0; i < list.length; i++) {
        const a = list[i], v = amt('b' + i, `the balance for ${a.name}`); if (v === null) return;
        const put = a.kind === 'invest' && !$('#p' + i).hidden ? amt('p' + i, 'the amount you put in', { blank: 0 }) : 0; if (put === null) return;
        rows.push({ a: a.id, balance: a.kind === 'debt' ? -v : v, put });
      }
      const e = C.checkinEntry(state, rows, iso()), f = e.parts.reduce((t, p) => t + p.f, 0), d = e.parts.reduce((t, p) => t + p.d, 0);
      commit(s => { if (e.parts.length) s.entries.push(e); if (!ids) s.settings.lastCheckin = iso(); },
        e.parts.length ? `${money(f, { cents: false, sign: true })} saved, ${money(d - f, { cents: false, sign: true })} from the market` : 'No changes since last time');
    },
  });
}

function accountDetail(id) {
  const a = acct(id), v = C.balances(state)[id];
  sheet(h(a.name), `<div class="hero" style="padding:0"><div class="big" style="font-size:40px">${money(v)}</div>${a.note ? `<p>${h(a.note)}</p>` : ''}</div>
    <div class="btns"><button type="button" class="btn" data-go="add">${a.kind === 'debt' ? 'Pay down' : 'Add'}</button><button type="button" class="btn alt" data-go="deduct">${a.kind === 'debt' ? 'Owe more' : 'Deduct'}</button>${state.accounts.length > 1 ? '<button type="button" class="btn alt" data-go="move">Move</button>' : ''}</div>
    <button type="button" class="btn alt" data-go="set">Set the balance</button><button type="button" class="btn alt" data-go="edit">Edit account</button>
    <h2 style="margin:24px 0 4px">Activity</h2>${entryRows(state.entries.filter(e => e.parts.some(p => p.a === id)), 60, id)}`, {
    ready() { dlg.ongo = k => (k === 'set' ? checkinSheet([id]) : k === 'edit' ? accountSheet(id) : entrySheet(k, id)); },
  });
}
function accountSheet(id) {
  const a = id && acct(id);
  sheet(a ? 'Edit account' : 'New account', `${F.text('name', 'Name', a?.name, 'Chequing')}${F.select('kind', 'Type', Object.entries(C.KINDS), a?.kind || 'cash')}
    ${a ? '' : F.money('bal', 'Balance today', '', 'For a debt, enter what you owe.')}${F.text('note', 'Note (optional)', a?.note)}${a ? del('Delete account and its history', 'del-account') : ''}`, {
    ready() { dlg.target = id; if (!a) $('[name=name]', dlg).focus(); },
    save() {
      const name = val('name'), kind = val('kind'), note = val('note'); if (!name) return fail('Give the account a name.', $('[name=name]', dlg));
      if (a) return commit(s => {
        const t = s.accounts.find(q => q.id === id);
        // Debts are stored as negative balances, so switching to or from a debt flips the sign.
        if ((t.kind === 'debt') !== (kind === 'debt')) s.entries.forEach(e => e.parts.forEach(p => { if (p.a === id) { p.d = -p.d; p.f = -p.f; } }));
        Object.assign(t, { name, kind, note });
      }, 'Account updated');
      const v = amt('bal', 'the balance', { blank: 0 }); if (v === null) return;
      const nid = C.uid(), used = new Set(state.accounts.map(q => q.slot)); let slot = 0; while (used.has(slot)) slot++;
      commit(s => { s.accounts.push({ id: nid, name, kind, note, slot }); s.entries.push(C.openEntry(nid, kind === 'debt' ? -v : v, iso())); }, `${name} added`);
    },
  });
}
function entryDetail(id) {
  const e = state.entries.find(x => x.id === id);
  sheet(h(e.note) || KIND[e.kind] || 'Entry', `<p class="sub">${day(e.date)}${e.extra ? ', one-time money' : ''}</p>
    ${e.parts.map((p, i) => `<div class="row${i ? '' : ' first'}"><span class="grow"><span>${h(acct(p.a)?.name)}</span>${p.f !== p.d && e.kind !== 'open' ? `<span class="sub">${money(p.f, { sign: true })} put in, ${money(p.d - p.f, { sign: true })} market</span>` : ''}</span><span class="num">${money(p.d, { sign: true })}</span></div>`).join('')}
    <p class="sub" style="margin-top:12px">Deleting this puts the balances back to what they'd be without it.</p>${del('Delete entry', 'del-entry')}`, { ready() { dlg.target = id; } });
}

function goalSheet() {
  sheet('Your goal', `${F.money('amount', 'Net worth goal', input(state.goal.amount))}${F.date('date', 'Reach it by (optional)', state.goal.date)}
    ${F.money('save', 'Save each month', input(state.saveTarget))}<label class="field"><span>Yearly growth on investments, %</span><input name="growth" inputmode="decimal" value="${state.growth}"></label>`, {
    save() {
      const a = amt('amount', 'your goal', { min: 1 }), v = a === null ? null : amt('save', 'your saving target', { min: 0, blank: 0 }); if (v === null) return;
      const g = Number(val('growth').replace(',', '.') || 0); if (!(Math.abs(g) <= 30)) return fail('Enter growth between -30 and 30.', $('[name=growth]', dlg));
      what = null; commit(s => { s.goal = { amount: a, date: val('date') }; s.saveTarget = v; s.growth = g; }, 'Goal updated');
    },
  });
}
// One editor for the simple lists: segments, account targets, expected money, categories.
function listSheet(key, id, title, body, read, noun) {
  sheet(title, body + (id ? del(`Delete ${noun}`, 'del-item') : ''), {
    ready() { dlg.target = [key, id]; },
    save() { const v = read(); if (v) commit(s => { const i = s[key].findIndex(x => x.id === id); i < 0 ? s[key].push({ id: C.uid(), ...v }) : (s[key][i] = { ...s[key][i], ...v }); }, 'Saved'); },
  });
}
function msSheet(id) {
  const m = state.milestones.find(x => x.id === id);
  listSheet('milestones', id, m ? 'Edit segment' : 'New segment', F.money('amount', 'Net worth to reach', m ? input(m.amount) : '') + F.date('date', 'By (optional)', m?.date) + F.text('name', 'Name (optional)', m?.name), () => {
    const amount = amt('amount', 'the amount', { min: 1 }); if (amount === null) return;
    if (amount >= state.goal.amount) return fail(`Keep it below your ${money(state.goal.amount, whole)} goal.`, $('[name=amount]', dlg));
    const start = C.total(state, C.firstDate(state)); if (amount <= start) return fail(`You started at ${money(start, whole)}, so pick something higher.`, $('[name=amount]', dlg));
    return { amount, date: val('date'), name: val('name') };
  }, 'segment');
}
function ruleSheet(id) {
  const r = state.rules.find(x => x.id === id), y = iso().slice(0, 4);
  listSheet('rules', id, r ? 'Edit target' : 'New target', F.text('name', 'Name', r?.name, 'Keep in chequing')
    + F.select('type', 'What to track', [['atleast', 'Keep at least this much'], ['atmost', 'Keep no more than this'], ['contribute', 'Contribute this much']], r?.type)
    + F.money('amount', 'Amount', r ? input(r.amount) : '') + `<fieldset style="border:0;padding:0;margin-bottom:16px"><legend class="legend">Accounts</legend>${state.accounts.map(a => F.toggle('acc-' + a.id, h(a.name), r?.accounts.includes(a.id))).join('')}</fieldset>
    <div id="dates">${F.date('from', 'Count from', r?.from || y + '-01-01')}${F.date('to', 'Until', r?.to || y + '-12-31')}<p class="hint">Counts money entering these accounts from outside them. Moves between them don't count.</p></div>`, () => {
    const name = val('name'); if (!name) return fail('Give the target a name.', $('[name=name]', dlg));
    const amount = amt('amount', 'the amount', { min: 0 }); if (amount === null) return;
    const accs = state.accounts.filter(a => $(`[name="acc-${a.id}"]`, dlg).checked).map(a => a.id); if (!accs.length) return fail('Pick at least one account.');
    const c = val('type') === 'contribute'; if (c && val('from') && val('to') && val('from') > val('to')) return fail('The end date is before the start date.');
    return { name, type: val('type'), amount, accounts: accs, from: c ? val('from') : '', to: c ? val('to') : '' };
  }, 'target');
  const t = $('[name=type]', dlg), sync = () => { $('#dates').hidden = t.value !== 'contribute'; }; t.onchange = sync; sync();
}
function extraSheet(id) {
  const x = state.extras.find(e => e.id === id);
  listSheet('extras', id, x ? 'Expected money' : 'New expected money', (x && !x.done ? `<button type="button" class="btn" data-go="arrived" style="margin-bottom:20px">It arrived</button>` : '')
    + F.text('name', 'What is it?', x?.name, 'Tax refund') + F.money('amount', 'Amount', x ? input(x.amount) : '') + F.month('month', 'Month', x?.month || C.addMonths(C.ym(iso()), 1)), () => {
    const name = val('name'); if (!name) return fail('Give it a name.', $('[name=name]', dlg));
    const amount = amt('amount', 'the amount', { min: 1 }); if (amount === null) return;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(val('month'))) return fail('Pick a month.', $('[name=month]', dlg));
    return { name, amount, month: val('month'), done: x?.done || false };
  }, 'expected money');
  dlg.ongo = () => entrySheet('add', null, id);
}
function catSheet(id) {
  const c = state.cats.find(x => x.id === id);
  listSheet('cats', id, c ? 'Edit category' : 'New category', F.text('name', 'Name', c?.name, 'Groceries') + F.money('target', 'Monthly target', c ? input(c.target) : ''), () => {
    const name = val('name'); if (!name) return fail('Give it a name.', $('[name=name]', dlg));
    const target = amt('target', 'the target', { min: 0, blank: 0 }); return target === null ? null : { name, target };
  }, 'category and its history');
}
function spendSheet(id) {
  const c = state.cats.find(x => x.id === id), m = spendMonth, now = state.spend[m]?.[id] || 0; let mode = 'add';
  sheet(h(c.name), `${F.seg([['add', 'Add to it'], ['set', 'Set the total']], mode)}${F.money('amount', mon(m), '', `${money(now)} so far, target ${money(c.target)}`, 'amount')}<button type="button" class="btn alt" data-go="edit">Edit name or target</button>`, {
    ready() { const el = $('[name=amount]', dlg); el.focus(); dlg.ongo = () => catSheet(id); dlg.onseg = k => { mode = k; el.value = k === 'set' && now ? input(now) : ''; el.focus(); }; },
    save() {
      const v = amt('amount', 'the amount', mode === 'set' ? { min: 0 } : {}); if (v === null) return;
      commit(s => { (s.spend[m] ||= {})[id] = Math.max(0, mode === 'add' ? now + v : v); }, `${c.name} is now ${money(Math.max(0, mode === 'add' ? now + v : v))}`);
    },
  });
}

/* ---------- settings, backup, restore ---------- */
function settingsSheet() {
  const b = state.settings.lastBackup;
  sheet('Settings', `<h2>Backup</h2><p class="sub" style="margin:4px 0 14px">Your numbers exist only on this phone. If you delete Tally or lose the phone, a backup file is the only way back. ${b ? `Last saved ${day(b)}.` : 'None saved yet.'}</p>
    <button type="button" class="btn" data-act="backup">Save a backup file</button><button type="button" class="btn alt" data-act="copy">Copy backup as text</button><button type="button" class="btn alt" data-act="restore">Restore from a backup</button>
    <h2 style="margin:28px 0 12px">Check-ins</h2>${F.select('every', 'Remind me on the Home tab', [['7', 'Every week'], ['14', 'Every two weeks'], ['30', 'Every month']], String(state.settings.every))}
    <h2 style="margin:28px 0 4px">Privacy</h2><p class="sub">Tally has no account, tracking or server storage. Its code can only contact the address it came from, to fetch updates. A backup file isn't encrypted, so keep it somewhere you trust.</p>
    ${demo ? '' : del('Erase everything on this phone', 'erase')}`, {
    ready() { $('[name=every]', dlg).onchange = e => { state.settings.every = +e.target.value; save(); render(); }; },
  });
}
async function shareText(text, base) {
  // iOS saves through the share sheet. Elsewhere, a normal download.
  for (const [ext, type] of [['json', 'application/json'], ['txt', 'text/plain']]) {
    const file = new File([text], `${base}.${ext}`, { type });
    if (isIOS() && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' })), a = Object.assign(document.createElement('a'), { href: url, download: `${base}.json` });
  a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000); return true;
}
const backupText = () => JSON.stringify({ ...state, settings: { ...state.settings, lastBackup: iso() } }, null, 1);
const markBackup = msg => { state.settings.lastBackup = iso(); save(); closeSheet(); render(); toast(msg); };

function restoreSheet() {
  sheet('Load a file', `<p class="sub" style="margin-bottom:16px">Choose a Tally file from the Files app, or paste its text.</p>
    <label class="btn">Choose a file<input type="file" name="file" accept=".json,.txt,application/json,text/plain" style="position:absolute;opacity:0;width:1px;height:1px"></label>
    <label class="field" style="margin-top:24px"><span>Or paste the text</span><textarea name="text" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea></label><button type="button" class="btn alt" data-go="paste">Use pasted text</button>`, {
    ready() {
      $('[name=file]', dlg).onchange = async e => { const f = e.target.files[0]; if (f) { if (f.size > 2e7) return fail('That file is too big to be a Tally file.'); preview(await f.text()); } };
      dlg.ongo = () => preview(val('text'));
    },
  });
}
function preview(text) {
  let s; try { s = C.sanitize(JSON.parse(text)); } catch (e) { return fail(e instanceof SyntaxError ? "That isn't a Tally file, or part of it is missing." : e.message); }
  const last = s.entries.reduce((m, e) => (e.date > m ? e.date : m), ''), replacing = (state && !demo) || broken;
  sheet('Check before loading', `<div class="hero" style="padding:0 0 8px"><div class="big" style="font-size:40px">${fmt(C.total(s))}</div><p>${plural(s.accounts.length, 'account')}${last ? `, up to ${day(last)}` : ''}</p></div>
    ${s.accounts.map((a, i) => `<div class="row${i ? '' : ' first'}"><span class="grow">${h(a.name)}</span><span class="num">${fmt(C.balances(s)[a.id])}</span></div>`).join('')}
    ${replacing ? '<p class="bad" style="margin-top:16px">This replaces everything now in Tally on this phone.</p>' : ''}<button type="button" class="btn" data-go="load" style="margin-top:20px">${replacing ? 'Replace with this file' : 'Load this file'}</button>`, {
    ready() {
      dlg.ongo = () => {
        const old = [state, demo, broken]; state = s; demo = false; broken = null;
        if (!save()) { [state, demo, broken] = old; return fail('Your phone refused to save this file. Nothing was changed.'); }
        tab = 'home'; step = range = spendMonth = what = null; closeSheet(); render(); scrollTo(0, 0); toast('Loaded onto this phone');
      };
    },
  });
}

/* ---------- actions ---------- */
function updateWhatIf() {
  const r = C.project(state, what), same = what.save === state.saveTarget && what.growth === state.growth;
  $('#w-save').textContent = money(what.save, whole); $('#w-growth').textContent = what.growth + '%';
  $('#w-out').innerHTML = r.hit ? `You'd reach ${short(state.goal.amount)} in <b>${mon(r.hit)}</b>.` : `You wouldn't reach ${short(state.goal.amount)} within 50 years.`;
  $('#w-use').hidden = same;
}
const go = t => { tab = t; what = null; render(); scrollTo(0, 0); };
const actions = {
  close: closeSheet, entry: () => entrySheet(), checkin: () => checkinSheet(), settings: settingsSheet, restore: restoreSheet, goal: goalSheet,
  hide() { state.settings.hide = !state.settings.hide; save(); render(); },
  fresh() { state = C.emptyState(); demo = false; save(); tab = 'accounts'; render(); accountSheet(); },
  demo() { state = C.sample(); demo = true; tab = 'home'; render(); },
  'leave-demo'() { demo = false; load(); tab = 'home'; step = range = spendMonth = what = null; render(); },
  'account-new': () => accountSheet(), 'ms-new': () => msSheet(), 'rule-new': () => (state.accounts.length ? ruleSheet() : accountSheet()), 'extra-new': () => extraSheet(), 'cat-new': () => catSheet(),
  history: () => sheet('All activity', entryRows(state.entries)),
  'prev-month'() { spendMonth = C.addMonths(spendMonth, -1); render(); }, 'next-month'() { spendMonth = C.addMonths(spendMonth, 1); render(); },
  'use-whatif'() { commit(s => { s.saveTarget = what.save; s.growth = what.growth; }, 'Target updated'); },
  async backup() { if (await shareText(backupText(), `tally-backup-${iso()}`)) markBackup('Backup saved'); },
  async copy() { try { await navigator.clipboard.writeText(backupText()); markBackup('Copied. Paste it somewhere safe.'); } catch { fail("Couldn't copy. Save a backup file instead."); } },
  'save-raw': () => shareText(broken.raw || '', `tally-unreadable-${iso()}`),
  'use-prev'() { try { state = C.sanitize(JSON.parse(localStorage.getItem(PREV))); broken = null; save(); render(); } catch { toast("There's no earlier copy that works."); } },
  'del-account'() { const id = dlg.target; commit(s => {
    s.accounts = s.accounts.filter(a => a.id !== id);
    s.entries.forEach(e => { e.parts = e.parts.filter(p => p.a !== id); }); s.entries = s.entries.filter(e => e.parts.length);
    s.rules.forEach(r => { r.accounts = r.accounts.filter(a => a !== id); }); s.rules = s.rules.filter(r => r.accounts.length);
  }, 'Account deleted'); },
  'del-entry'() { const id = dlg.target; commit(s => { s.entries = s.entries.filter(e => e.id !== id); }, 'Entry deleted'); },
  'del-item'() { const [k, id] = dlg.target; commit(s => { s[k] = s[k].filter(x => x.id !== id); if (k === 'cats') Object.values(s.spend).forEach(o => delete o[id]); }, 'Deleted'); },
  erase() { localStorage.removeItem(KEY); localStorage.removeItem(PREV); state = null; closeSheet(); render(); toast('Everything on this phone was erased'); },
};
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if (d.confirm && !d.armed) { d.armed = 1; const t = b.textContent; b.textContent = d.confirm; setTimeout(() => { delete d.armed; b.textContent = t; }, 4000); return; }
  if (d.act) actions[d.act]();
  else if (d.tab) go(d.tab);
  else if (d.step) { step = d.step; render(); }
  else if (d.range) { range = d.range; drawChart(); }
  else if (d.account) accountDetail(d.account);
  else if (d.entry) entryDetail(d.entry);
  else if (d.ms) msSheet(d.ms); else if (d.rule) ruleSheet(d.rule); else if (d.extra) extraSheet(d.extra); else if (d.cat) spendSheet(d.cat);
  else if (d.seg) { $$('[data-seg]', b.parentElement).forEach(x => x.setAttribute('aria-pressed', x === b)); dlg.onseg?.(d.seg); }
  else if (d.go) dlg.ongo?.(d.go);
});
document.addEventListener('input', e => {
  if (e.target.id === 'r-save') what.save = +e.target.value; else if (e.target.id === 'r-growth') what.growth = +e.target.value; else return;
  updateWhatIf();
});
addEventListener('storage', e => { if (e.key === KEY && !demo) { load(); render(); } });
addEventListener('resize', () => { if (state && tab === 'home') drawChart(); });
let shown = iso(); document.addEventListener('visibilitychange', () => { if (!document.hidden && shown !== iso()) { shown = iso(); if (!dlg.open) render(); } });

load(); render();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(r => r.active?.postMessage('check')).catch(() => {});
  navigator.serviceWorker.addEventListener('message', e => { if (e.data === 'updated') toast('Tally has an update. It loads next time you open it.'); });
}
