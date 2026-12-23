import * as C from './core.js';
import { scene, place } from './scene.js';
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
  const before = JSON.stringify(state), was = C.total(state);
  fn(state);
  if (!save()) { state = JSON.parse(before); toast('Your phone refused to save that. Nothing was changed.'); return false; }
  closeSheet(); render();
  const hit = C.total(state) > was && C.segments(state).filter(g => g.done && g.amount > was).pop();
  if (hit) party(hit);
  if (msg) toast(msg, () => { state = JSON.parse(before); save(); closeSheet(); render(); });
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
  today: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/>',
  goal: '<path d="M2.5 19.5L10 6l4 6.5 2-3 5.5 10zM7.8 10l2.2 2 1.8-2"/>',
  accounts: '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10.5h18M7 15h4"/>',
  spending: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M8 3v4M16 3v4M8 14h2M14 14h2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  eyeoff: '<path d="M4 4l16 16M9.5 5.9A9 9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3 3.7M6 7.8A16 16 0 0 0 2.5 12S6 18.5 12 18.5c1.5 0 2.8-.4 4-1"/>',
};
const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;

let toastTimer;
function toast(msg, undo) {
  const t = $('#toast'); t.replaceChildren(Object.assign(document.createElement('span'), { textContent: msg }));
  if (undo) { const b = Object.assign(document.createElement('button'), { textContent: 'Undo' }); b.onclick = () => { undo(); toast('Undone'); }; t.append(b); }
  t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), undo ? 6000 : 3500);
}

/* ---------- where you are ---------- */
// Tabs swap in place. Detail pages go on the history stack, so the iPhone back swipe works.
const TABS = [['today', 'Today'], ['goal', 'Goal'], ['accounts', 'Accounts'], ['spending', 'Spending']];
let step = null, range = null, spendMonth = null, what = null;
const route = () => { const [p, id] = decodeURIComponent(location.hash.slice(1)).split('/'); return { page: pages[p] ? p : 'today', id }; };
const homeOf = { account: 'accounts', activity: 'accounts', category: 'spending', day: 'spending', settings: 'today' };
const scrolls = {};
function open(hash) { scrolls[location.hash] = scrollY; history.pushState({ in: 1 }, '', '#' + hash); render('push'); scrollTo(0, 0); }
function go(t) {
  const same = route().page === t; scrolls[location.hash] = scrollY; what = null;
  history.replaceState(null, '', '#' + t); render(same ? '' : 'tab');
  same ? scrollTo({ top: 0, behavior: 'smooth' }) : scrollTo(0, scrolls['#' + t] || 0);
}
const back = () => (history.state?.in ? history.back() : go(homeOf[route().page] || 'today'));
addEventListener('popstate', () => { closeSheet(); render('tab'); scrollTo(0, scrolls[location.hash] || 0); });

const today = () => iso();
const hour = () => new Date().getHours();
const tools = () => `<div><button class="icon" data-act="hide" aria-label="${state.settings.hide ? 'Show' : 'Hide'} amounts">${icon(state.settings.hide ? 'eyeoff' : 'eye')}</button></div>`;
const top = title => `<header class="top"><h1>${title}</h1>${tools()}</header>`;
const sub = (title, act = '') => `<header class="top"><button class="back" data-act="back">${icon('left')}${h(TABS.find(t => t[0] === homeOf[route().page])?.[1] || 'Back')}</button>${act}</header><h1 style="margin:4px 4px 16px;overflow-wrap:anywhere">${title}</h1>`;

function render(how = '') {
  const v = $('#view'), nav = $('#tabs'), y = scrollY;
  nav.hidden = !state;
  if (!state) { v.className = ''; v.innerHTML = broken ? recovery() : welcome(); return; }
  let { page, id } = route();
  if ((page === 'account' && !acct(id)) || (page === 'category' && !cat(id))) { page = homeOf[page]; history.replaceState(null, '', '#' + page); } // it was deleted
  const at = homeOf[page] || page;
  nav.innerHTML = `<div class="pill">${TABS.map(([k, t]) => `<button data-tab="${k}"${at === k ? ' aria-current="page"' : ''}>${icon(k)}${t}</button>`).join('')}</div><button class="plus" data-act="log" aria-label="Log money">${icon('plus')}</button>`;
  v.className = how;
  v.innerHTML = (demo && page !== 'goal' ? `<div class="note"><span>These are made-up numbers.</span><button class="link" data-act="leave-demo">Use mine</button></div>` : '') + pages[page](id);
  if (page === 'goal') { place($('.scene', v), how !== ''); drawChart($('#chart'), C.series(state), C.project(state)); updateWhatIf(); }
  if (page === 'account') drawChart($('#chart'), C.series(state, today(), id));
  if (!how) scrollTo(0, y);
}

const welcome = () => `<section class="welcome"><img src="icons/icon-180.png" alt="">
  <h1>Your climb, kept on your phone</h1>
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

/* ---------- pieces ---------- */
const cat = id => state.cats.find(c => c.id === id);
const uses = () => { const n = {}; state.log.slice(-80).forEach(l => { n[l.cat] = (n[l.cat] || 0) + 1; }); return [...state.cats].sort((a, b) => (n[b.id] || 0) - (n[a.id] || 0) || a.bill - b.bill); };
const chip = (c, on) => `<button type="button" class="chip" data-chip="${h(c.id)}"${on === undefined ? '' : ` aria-pressed="${on}"`}><em aria-hidden="true">${h(c.icon)}</em><span>${h(c.name)}</span></button>`;
const next = (emoji, title, text, attr, btn) => `<${attr ? `button ${attr}` : 'div'} class="next"><em aria-hidden="true">${emoji}</em><span class="grow"><b>${title}</b><span class="sub">${text}</span></span>${btn ? `<span class="link" style="margin:0;display:grid;place-items:center">${btn}</span>` : ''}</${attr ? 'button' : 'div'}>`;
const inDays = n => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);
const logRows = (list, showDay) => [...list].sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts).map((l, i) => `<button class="row${i ? '' : ' first'}" data-log="${h(l.id)}"><em style="font-style:normal;font-size:22px" aria-hidden="true">${h(cat(l.cat).icon)}</em><span class="grow"><span>${h(l.note || cat(l.cat).name)}</span>${showDay ? `<span class="sub">${day(l.date)}</span>` : l.note ? `<span class="sub">${h(cat(l.cat).name)}</span>` : ''}</span><span class="num">${money(l.amount)}</span></button>`).join('');

function gauge(d) {
  // A half circle that empties as the day's money goes.
  const f = d.allow > 0 ? Math.max(0, Math.min(1, d.left / d.allow)) : 0, over = d.left < 0;
  const arc = 'M24 150A126 126 0 0 1 276 150';
  return `<section class="gauge"><svg viewBox="0 0 300 164" aria-hidden="true"><path d="${arc}" fill="none" stroke="var(--track)" stroke-width="18" stroke-linecap="round"/>${f > .01 || over ? `<path d="${arc}" pathLength="100" fill="none" stroke="var(${over ? '--bad-mark' : '--accent'})" stroke-width="18" stroke-linecap="round" stroke-dasharray="${over ? 100 : (f * 100).toFixed(1)} 200"/>` : ''}</svg>
    <div class="mid"><span>${over ? 'Over today by' : 'Safe to spend today'}</span><div class="big">${money(Math.abs(d.left), Math.abs(d.left) >= 10000 ? whole : undefined)}</div></div></section>
    <p class="lead" style="text-align:center;margin:10px 12px 20px">${d.monthLeft < 0 ? `<b>${money(-d.monthLeft, whole)}</b> over your everyday budget this month` : `<b>${money(d.monthLeft, whole)}</b> for the next ${plural(d.days, 'day')}${d.now && d.next !== null ? `. Tomorrow: <b>${money(d.next, whole)}</b>` : ''}`}</p>`;
}
function weekBars() {
  const w = C.week(state), d = C.daily(state), max = Math.max(d.allow * 1.25, ...w.map(x => x.spent), 100), H = 96, sum = w.reduce((t, x) => t + x.spent, 0);
  return `<section class="card"><div class="head"><h2>This week</h2><b class="num">${money(sum, whole)}</b></div><div class="week">${w.map(x => `<button data-open="day/${x.date}" class="${x.date === today() ? 'now' : ''}" aria-label="${day(x.date)}, ${money(x.spent)}" ${x.future ? 'disabled' : ''}><i class="${x.spent <= 0 ? 'zero' : x.spent > d.allow ? 'over' : ''}" style="height:${Math.max(4, x.spent / max * H).toFixed(0)}px;${x.future ? 'visibility:hidden' : ''}"></i>${D(x.date, { weekday: 'narrow' })}</button>`).join('')}${d.allow ? `<div class="cap" style="bottom:${(24 + d.allow / max * H).toFixed(0)}px"></div>` : ''}</div>
    <p class="sub" style="margin-top:10px">Dashed line: today's allowance of ${money(d.allow)}. Bills aren't counted.</p></section>`;
}
function upNext() {
  const s = state.settings, out = [], pd = C.nextPayday(state);
  if (!s.name || !state.payday) out.push(next('👋', 'Make it yours', 'Add your name and payday', 'data-act="setup"', 'Set up'));
  for (const r of state.rules) { const x = C.ruleStatus(state, r); if (!x.ok && r.type !== 'atmost') out.push(next('⚠️', h(r.name), r.type === 'atleast' ? `Below your minimum by ${money(r.amount - x.value, whole)}` : `Over the limit by ${money(x.value - r.amount, whole)}`, `data-rule="${h(r.id)}"`)); }
  if (pd) out.push(next('💸', pd.days < 0 ? 'Record your payday' : `Payday ${inDays(pd.days)}`, pd.days > 0 ? D(pd.date, { weekday: 'long', month: 'short', day: 'numeric' }) : 'See what you can move to your goal', 'data-act="payday"', pd.days < 2 ? 'Plan it' : ''));
  const since = s.lastCheckin ? C.dayNum(today()) - C.dayNum(s.lastCheckin) : null;
  if (since === null || since >= s.every) out.push(next('🧭', since === null ? 'Do your first check-in' : 'Time for a check-in', since === null ? 'Match Tally to your real balances' : `Last one was ${plural(since, 'day')} ago`, 'data-act="checkin"', 'Start'));
  for (const x of state.extras) if (!x.done && x.month <= C.ym(today())) out.push(next('📬', `Did your ${h(x.name.toLowerCase())} arrive?`, money(x.amount, whole), `data-extra="${h(x.id)}"`));
  if (!demo && state.entries.length + state.log.length > state.accounts.length + 3 && (!s.lastBackup || C.dayNum(today()) - C.dayNum(s.lastBackup) > 30)) out.push(next('🗂️', 'Save a backup', s.lastBackup ? `Last one was ${day(s.lastBackup)}` : 'Your numbers only exist on this phone', 'data-act="backup"', 'Save'));
  return out.map(x => `<section class="card">${x}</section>`).join('');
}
const segDate = g => (g.date ? 'by ' + mon(g.date) : 'no date');
function climbStrip() {
  const segs = C.segments(state), now = C.total(state), start = segs[0].from, goal = segs.at(-1).amount, at = v => (Math.max(0, Math.min(1, (v - start) / (goal - start || 1))) * 100).toFixed(1) + '%', cur = segs.find(g => !g.done);
  return `<button class="card" data-tab="goal"><span class="split"><h2>${cur ? `Next checkpoint: ${short(cur.amount)}` : 'Goal reached'}</h2><span class="sub">${cur ? segDate(cur) : ''}</span></span><span class="climb" style="display:block" aria-hidden="true"><i style="width:calc(${at(now)} + 8px)"></i>${segs.map(g => `<b class="${g.done ? 'done' : ''}" style="left:${at(g.amount)}"></b>`).join('')}<u style="left:${at(now)}"></u></span><span class="split sub"><span>${money(now, whole)} now</span><span>${cur ? `${money(cur.amount - now, whole)} to go` : ''}</span></span></button>`;
}

function stepCard(g) {
  const now = C.total(state), left = g.amount - now, i = C.segments(state).findIndex(x => x.id === g.id) + 1, isGoal = g.id === 'goal';
  let need = '';
  if (!g.done && g.date) {
    const m = C.dayNum(g.date) - C.dayNum(today()), ex = state.extras.filter(x => !x.done && x.month <= g.date.slice(0, 7)).reduce((t, x) => t + x.amount, 0);
    need = m < 0 ? 'Its date has passed. Pick a new one.' : ex >= left ? 'The one-time money you expect would cover it.' : `You need ${money((left - ex) / Math.max(1, m / 30.44), whole)} a month${ex ? ' on top of the one-time money you expect' : ''}.`;
  }
  return `<section class="card lift"><div class="head" style="margin-bottom:6px"><h2>${isGoal ? 'The summit' : `Checkpoint ${i}`}: ${short(g.amount)}${g.name && !isGoal ? `, ${h(g.name)}` : ''}</h2><button class="link" ${isGoal ? 'data-act="goal"' : `data-ms="${h(g.id)}"`}>Edit</button></div>
    ${g.done ? `<p>✓ Reached</p>` : `<div class="split"><b class="big" style="font-size:30px">${money(left, whole)}</b><span class="sub">to go, ${segDate(g)}</span></div>${meter(g.fill, false, Math.round(g.fill * 100) + '% of this stretch done')}<p class="sub">${need}</p>`}</section>`;
}

/* ---------- pages ---------- */
const pages = {
  today() {
    const n = state.settings.name, d = C.daily(state), logs = state.log.filter(l => l.date === today()), H = hour();
    return `<header class="top"><div style="display:block"><p class="sub">${D(today(), { weekday: 'long', month: 'long', day: 'numeric' })}</p><h1 style="font-size:24px">${H < 5 ? 'Still up' : H < 12 ? 'Good morning' : H < 18 ? 'Good afternoon' : 'Good evening'}${n ? ', ' + h(n) : ''}</h1></div><div>${tools()}<button class="me-btn" data-open="settings" aria-label="Settings and backup">${n ? h([...n][0].toUpperCase()) : '☰'}</button></div></header>
    ${state.cats.some(c => !c.bill) ? gauge(d) : `<section class="card"><h2>Set a few spending targets</h2><p class="sub" style="margin:4px 0 14px">Tally then works out what's safe to spend each day.</p><button class="btn" data-act="cat-new">Add a category</button></section>`}
    ${state.cats.length ? `<div class="chips" style="margin-bottom:12px">${uses().slice(0, 4).map(c => chip(c)).join('')}</div>` : ''}
    ${logs.length ? `<section class="card"><div class="head"><h2>Logged today</h2></div>${logRows(logs)}</section>` : ''}
    ${upNext()}${climbStrip()}${state.cats.length ? weekBars() : ''}`;
  },

  goal() {
    const now = C.total(state), segs = C.segments(state), sel = segs.find(g => g.id === step) || segs.find(g => !g.done) || segs.at(-1), plan = C.planToday(state), gap = plan === null ? null : now - plan;
    const p = C.project(state), pc = C.pace(state), real = pc === null ? null : C.project(state, { save: pc }), m = C.month(state, C.ym(today())), so = C.sooner(state, 10000);
    what ||= { save: state.saveTarget, growth: state.growth };
    const max = Math.max(300000, Math.ceil(state.saveTarget * 2 / 50000) * 50000), extras = state.extras.filter(x => !x.done);
    return `<section class="summit">${top('Goal')}<div class="fig"><div class="big">${money(now, whole)}</div><p style="margin-top:4px;font-weight:600">${Math.floor(Math.max(0, now / state.goal.amount) * 100)}% of ${short(state.goal.amount)}</p>${gap === null || Math.abs(gap) < 10000 ? '' : `<p style="font-size:14px">${money(Math.abs(gap), whole)} ${gap > 0 ? 'ahead of' : 'behind'} plan</p>`}</div>${scene(segs, sel.id, now, segs[0].from, short, h)}</section>
    ${stepCard(sel)}
    <section class="card"><div class="head"><h2>${D(today(), { month: 'long' })}</h2><button class="link" data-act="goal">Edit target</button></div>
      <div class="split"><span>Saved</span><span class="num"><b>${money(m.saved, whole)}</b>${state.saveTarget ? ` of ${money(state.saveTarget, whole)}` : ''}</span></div>${state.saveTarget ? meter(m.saved / state.saveTarget, false, 'Saved this month against target') : ''}
      <div class="stats"><div><span class="sub">Market moves</span><b>${money(m.market, { cents: false, sign: true })}</b></div><div><span class="sub">One-time money</span><b>${money(m.extra, { cents: false, sign: true })}</b></div></div></section>
    <section class="card"><p class="sub">At your target pace you reach ${short(state.goal.amount)} in</p><div class="big m" id="w-date">${p.hit ? mon(p.hit) : 'Not yet'}</div>
      <p class="lead" id="w-out">${real ? `At your recent average of ${money(pc, whole)} a month, it's ${real.hit ? mon(real.hit) : 'out of reach'}.` : ''} ${so > 0 ? `Every extra ${money(10000, whole)} a month gets you there ${plural(so, 'month')} sooner.` : ''}</p>
      <label class="field" style="margin-top:18px"><span class="split"><span>Saved each month</span><b class="num" id="w-save"></b></span><input type="range" id="r-save" min="0" max="${max}" step="2500" value="${what.save}"></label>
      <label class="field" style="margin-bottom:4px"><span class="split"><span>Yearly growth on investments</span><b class="num" id="w-growth"></b></span><input type="range" id="r-growth" min="-5" max="10" step="0.5" value="${what.growth}"></label><p class="sub">Growth is a guess. Markets can fall for years.</p>
      <button class="btn" data-act="use-whatif" id="w-use" style="margin-top:14px" hidden>Make this my target</button></section>
    <section class="card"><div class="head"><h2>Net worth</h2><div class="seg" id="range"></div></div><div id="chart"></div></section>
    <section class="card"><div class="head"><h2>Checkpoints</h2><button class="link" data-act="ms-new">Add</button></div>${segs.map((g, i) => `<button class="row${i ? '' : ' first'}" ${g.id === 'goal' ? 'data-act="goal"' : `data-ms="${h(g.id)}"`}><span class="grow"><b>${g.done ? '✓ ' : ''}${short(g.amount)}</b>${g.name && g.id !== 'goal' ? `<span class="sub">${h(g.name)}</span>` : ''}</span><span class="sub">${g.done ? 'Reached' : segDate(g)}</span></button>`).join('')}</section>
    <section class="card"><div class="head"><h2>One-time money coming</h2><button class="link" data-act="extra-new">Add</button></div>${extras.map((x, i) => `<button class="row${i ? '' : ' first'}" data-extra="${h(x.id)}"><span class="grow"><b>${h(x.name)}</b><span class="sub">${x.month < C.ym(today()) ? `Expected ${mon(x.month)}, not in yet` : mon(x.month)}</span></span><span class="num">${money(x.amount, whole)}</span></button>`).join('') || '<p class="sub">A tax refund or bonus, for example. It counts toward your goal date.</p>'}</section>`;
  },

  accounts() {
    const b = C.balances(state), pos = state.accounts.filter(a => b[a.id] > 0).sort((x, y) => b[y.id] - b[x.id]), last = state.settings.lastCheckin;
    return top('Accounts') + `<div style="padding:0 4px"><div class="big">${money(C.total(state), whole)}</div>${pos.length ? `<div class="stack" role="img" aria-label="${h(pos.map(a => a.name + ' ' + money(b[a.id], whole)).join(', '))}">${pos.map(a => `<i style="flex:${b[a.id]};background:${color(a)}"></i>`).join('')}</div>` : ''}</div>
    <div class="btns" style="margin:12px 0 4px"><button class="btn" data-act="checkin">Check in</button><button class="btn alt" style="background:var(--card)" data-act="move">Move money</button></div><p class="sub" style="padding:4px 4px 0">${last ? `Balances last checked ${day(last)}.` : 'Check in to match these to your real balances.'}</p>
    ${Object.entries(C.KINDS).map(([k, t]) => { const list = state.accounts.filter(a => a.kind === k); return list.length ? `<div class="h2"><h2>${t}</h2><b class="num">${money(list.reduce((x, a) => x + b[a.id], 0), whole)}</b></div>${list.map(a => accCard(a, b[a.id])).join('')}` : ''; }).join('')}
    ${state.rules.filter(r => r.type === 'contribute' || r.accounts.length > 1).map(ruleCard).join('') && `<div class="h2"><h2>Targets across accounts</h2></div>${state.rules.filter(r => r.type === 'contribute' || r.accounts.length > 1).map(ruleCard).join('')}`}
    <button class="btn alt" style="background:var(--card);margin-top:16px" data-act="account-new">Add an account</button><button class="btn alt" style="background:var(--card)" data-act="rule-new">Add a target</button><button class="btn alt" style="background:var(--card)" data-open="activity">See all activity</button>`;
  },

  account(id) {
    const a = acct(id); if (!a) return pages.accounts();
    const v = C.balances(state)[id], debt = a.kind === 'debt', rules = state.rules.filter(r => r.accounts.includes(id));
    return sub(h(a.name), `<button class="link" data-act="account-edit" data-id="${h(id)}">Edit</button>`) + `<div style="padding:0 4px"><div class="big m">${money(v)}</div>${a.note ? `<p class="lead">${h(a.note)}</p>` : ''}</div>
    <div class="btns"><button class="btn" data-log-mode="in" data-id="${h(id)}">${debt ? 'Pay down' : 'Add'}</button><button class="btn alt" style="background:var(--card)" data-log-mode="out" data-id="${h(id)}">${debt ? 'Owe more' : 'Deduct'}</button><button class="btn alt" style="background:var(--card)" data-act="set-balance" data-id="${h(id)}">Set balance</button></div>
    <section class="card"><div id="chart"></div></section>${rules.map(ruleCard).join('')}
    <section class="card"><div class="head"><h2>Activity</h2></div>${entryRows(state.entries.filter(e => e.parts.some(p => p.a === id)), 60, id)}</section>`;
  },
  activity: () => sub('Activity') + `<section class="card">${entryRows(state.entries)}</section>`,

  spending() {
    const m = spendMonth ||= C.ym(today()), s = C.spending(state, m), left = s.target - s.spent, cur = m === C.ym(today()), dim = +C.monthEnd(m).slice(8), we = C.weekendShare(state, m);
    const months = Array.from({ length: 6 }, (_, i) => C.addMonths(m, i - 5)).map(k => [k, C.spending(state, k).spent]), has = months.filter(x => x[1]).length > 1, mx = Math.max(...months.map(x => x[1]), 1);
    const tile = r => { const f = r.target ? r.spent / r.target : +(r.spent > 0), over = r.spent > r.target; return `<button class="tile" data-open="category/${h(r.id)}"><span class="t"><em aria-hidden="true">${h(r.icon)}</em><svg class="ring" viewBox="0 0 38 38" aria-hidden="true"><circle cx="19" cy="19" r="15.5" fill="none" stroke="var(--track)" stroke-width="6"/>${f > 0 ? `<circle cx="19" cy="19" r="15.5" pathLength="100" fill="none" stroke="var(${over ? '--bad-mark' : '--accent'})" stroke-width="6" stroke-dasharray="${Math.min(100, f * 100).toFixed(0)} 200"/>` : ''}</svg></span><b>${money(r.spent, whole)}</b><span>${h(r.name)}</span><span class="${over ? 'bad' : 'sub'}">${over ? `Over by ${money(r.spent - r.target, whole)}` : `${money(r.target - r.spent, whole)} left`}</span></button>`; };
    const every = s.rows.filter(r => !r.bill), bills = s.rows.filter(r => r.bill);
    return top('Spending') + `<section class="card"><div class="head"><button class="icon" data-act="prev-month" aria-label="Previous month" style="margin:-8px">${icon('left')}</button><h2>${D(m + '-15', { month: 'long', year: 'numeric' })}</h2>${cur ? '<span style="width:28px"></span>' : `<button class="icon" data-act="next-month" aria-label="Next month" style="margin:-8px">${icon('right')}</button>`}</div>
      <div class="split"><b class="big m">${money(s.spent, whole)}</b><span class="sub">of ${money(s.target, whole)}</span></div><div class="pace">${meter(s.target ? s.spent / s.target : 0, left < 0, 'Spent against target')}${cur ? `<s style="left:${(+today().slice(8) / dim * 100).toFixed(1)}%"></s>` : ''}</div>
      <p class="${left < 0 ? 'bad' : 'sub'}">${left < 0 ? `Over by ${money(-left, whole)}` : `${money(left, whole)} left`}${cur ? '. The line marks how far through the month you are.' : ''}</p></section>
    <section class="card">${calendar(m)}${we === null ? '' : `<p class="sub" style="margin-top:12px">Weekends are <b>${Math.round(we * 100)}%</b> of your everyday spending this month.${we > .4 ? ' They only make up about 29% of the days.' : ''}</p>`}</section>
    <div class="h2"><h2>Everyday</h2><button class="link" data-act="cat-new">Add category</button></div><div class="tiles">${every.map(tile).join('')}</div>
    ${bills.length ? `<div class="h2"><h2>Bills and bigger things</h2></div><div class="tiles">${bills.map(tile).join('')}</div>` : ''}
    ${has ? `<section class="card"><div class="head"><h2>Month by month</h2></div><div class="cols">${months.map(([k, v]) => `<span>${v ? short(v) : ''}<i style="height:${(v / mx * 70).toFixed(0)}px"></i>${D(k + '-15', { month: 'short' })}</span>`).join('')}</div></section>` : ''}`;
  },
  category(id) {
    const c = cat(id); if (!c) return pages.spending();
    const m = spendMonth ||= C.ym(today()), r = C.spending(state, m).rows.find(x => x.id === id), over = r.spent > r.target;
    const months = Array.from({ length: 6 }, (_, i) => C.addMonths(m, i - 5)).map(k => [k, C.spending(state, k).rows.find(x => x.id === id).spent]), mx = Math.max(...months.map(x => x[1]), 1), list = state.log.filter(l => l.cat === id);
    return sub(`${h(c.icon)} ${h(c.name)}`, `<button class="link" data-cat="${h(id)}">Edit</button>`) + `<section class="card"><div class="split"><b class="big m">${money(r.spent, whole)}</b><span class="sub">of ${money(r.target, whole)} in ${mon(m)}</span></div>${meter(r.target ? r.spent / r.target : +(r.spent > 0), over, c.name)}<p class="${over ? 'bad' : 'sub'}">${over ? `Over by ${money(r.spent - r.target, whole)}` : `${money(r.target - r.spent, whole)} left`}</p></section>
    <div class="btns"><button class="btn" data-chip="${h(id)}">Log spending</button><button class="btn alt" style="background:var(--card)" data-act="set-total" data-id="${h(id)}">Set month's total</button></div>
    <section class="card"><div class="head"><h2>Month by month</h2></div><div class="cols">${months.map(([k, v]) => `<span>${v ? short(v) : ''}<i style="height:${(v / mx * 70).toFixed(0)}px"></i>${D(k + '-15', { month: 'short' })}</span>`).join('')}</div></section>
    <section class="card"><div class="head"><h2>Logged</h2></div>${logRows(list.slice(-60), true) || '<p class="sub">Nothing yet.</p>'}</section>`;
  },
  day(d) {
    if (!/^\d{4}-\d\d-\d\d$/.test(d || '')) return pages.spending();
    const l = state.log.filter(x => x.date === d);
    return sub(D(d, { weekday: 'long', month: 'long', day: 'numeric' })) + `<div style="padding:0 4px 16px"><div class="big m">${money(C.daySpend(state, d).all)}</div></div>${l.length ? `<section class="card">${logRows(l)}</section>` : '<p class="sub" style="padding:0 4px 16px">Nothing logged this day.</p>'}<button class="btn" data-act="log-day" data-id="${d}">Log something for this day</button>`;
  },

  settings() {
    const s = state.settings, pd = C.nextPayday(state);
    return sub('Settings') + `<section class="card"><button class="row first" data-act="setup"><span class="grow"><b>Name and payday</b><span class="sub">${s.name ? h(s.name) : 'No name yet'}, ${pd ? `next payday ${day(pd.date)}` : 'no payday yet'}</span></span></button>
      <label class="row"><span class="grow">Check-in reminder</span><select id="every" style="background:var(--fill);border:0;border-radius:10px;padding:10px;font-size:16px">${[['7', 'Weekly'], ['14', 'Every 2 weeks'], ['30', 'Monthly']].map(([k, t]) => `<option value="${k}"${+k === s.every ? ' selected' : ''}>${t}</option>`).join('')}</select></label></section>
    <section class="card"><h2>Backup</h2><p class="sub" style="margin:4px 0 14px">Your numbers exist only on this phone. If you delete Tally or lose the phone, a backup file is the only way back. ${s.lastBackup ? `Last saved ${day(s.lastBackup)}.` : 'None saved yet.'}</p>
      <button class="btn" data-act="backup">Save a backup file</button><button class="btn alt" data-act="copy">Copy backup as text</button><button class="btn alt" data-act="restore">Restore from a backup</button></section>
    <section class="card"><h2>Privacy</h2><p class="sub" style="margin-top:4px">Tally has no account, tracking or server storage. Its code can only contact the address it came from, to fetch updates. A backup file isn't encrypted, so keep it somewhere you trust.</p></section>
    ${demo ? '' : '<button class="btn danger" style="background:var(--card)" data-act="erase" data-confirm="Tap again to erase everything">Erase everything on this phone</button>'}`;
  },
};

function calendar(m) {
  const n = +C.monthEnd(m).slice(8), off = (C.dayNum(m + '-01') + 3) % 7, days = Array.from({ length: n }, (_, i) => { const d = `${m}-${String(i + 1).padStart(2, '0')}`; return [d, C.daySpend(state, d).all]; });
  const v = days.map(x => x[1]).filter(x => x > 0).sort((a, b) => a - b), q = f => v[Math.min(v.length - 1, Math.floor(v.length * f))] || 0, cuts = [q(.25), q(.5), q(.75)];
  const lvl = x => (x <= 0 ? 0 : x <= cuts[0] ? 1 : x <= cuts[1] ? 2 : x <= cuts[2] ? 3 : 4);
  return `<div class="cal">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(x => `<span>${x}</span>`).join('')}${'<span></span>'.repeat(off)}${days.map(([d, x]) => { const L = lvl(x), fut = d > today(); return `<button data-open="day/${d}" class="${d === today() ? 'today' : ''}" ${fut ? 'disabled' : ''} aria-label="${day(d)}, ${money(x)}" style="background:${fut ? 'transparent' : `var(--h${L})`};color:${L >= 3 ? 'var(--on-heat' + L + ')' : fut ? 'var(--ink2)' : 'var(--ink)'}">${+d.slice(8)}</button>`; }).join('')}</div><div class="scale" aria-hidden="true">Less${[0, 1, 2, 3, 4].map(i => `<i style="background:var(--h${i})"></i>`).join('')}More</div>`;
}

const ruleText = (r, s, left) => r.type === 'atleast' ? (s.ok ? (left ? `✓ ${money(-left, whole)} above your minimum` : '✓ Right at your minimum') : `Below your minimum by ${money(left, whole)}`)
  : r.type === 'atmost' ? (s.ok ? `✓ ${money(left, whole)} under your maximum` : `${money(-left, whole)} above your target`)
  : !s.ok ? `Over the limit by ${money(-left, whole)}` : left === 0 ? '✓ All of it used' : `${money(left, whole)} left${r.to ? ' until ' + day(r.to) : ''}${r.from > today() ? `. Counting starts ${day(r.from)}` : ''}`;
function ruleCard(r) {
  const s = C.ruleStatus(state, r), bad = !s.ok && r.type !== 'atmost';
  return `<button class="card" data-rule="${h(r.id)}"><span class="split"><b>${h(r.name)}</b><span class="num">${money(s.value, whole)} of ${money(r.amount, whole)}</span></span>${meter(s.frac, bad, r.name)}<span class="${bad ? 'bad' : 'sub'}">${ruleText(r, s, r.amount - s.value)}</span></button>`;
}
function accCard(a, v) {
  // Minimums and maximums for this one account are drawn on its level bar.
  const own = state.rules.filter(r => r.accounts.length === 1 && r.accounts[0] === a.id && r.type !== 'contribute'), ser = C.series(state, today(), a.id), max = Math.max(v, ...own.map(r => r.amount)) * 1.12 || 1;
  const lo = Math.min(...ser.map(p => p.value)), hi = Math.max(...ser.map(p => p.value)), x0 = ser.length ? C.dayNum(ser[0].date) : 0, x1 = ser.length ? C.dayNum(ser.at(-1).date) : 1;
  const spark = ser.length > 2 && hi > lo ? `<svg class="spark" viewBox="0 0 84 34" aria-hidden="true"><path d="${ser.map((p, i) => `${i ? 'L' : 'M'}${(2 + (C.dayNum(p.date) - x0) / (x1 - x0 || 1) * 76).toFixed(1)} ${(30 - (p.value - lo) / (hi - lo) * 26).toFixed(1)}`).join('')}" fill="none" stroke="${color(a)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>` : '';
  const marks = [...new Set(own.map(r => r.amount))].sort((x, y) => x - y), pct = x => x / max * 100;
  const labels = marks.filter((x, i) => !i || pct(x) - pct(marks[i - 1]) > 14);
  return `<button class="card acc" data-open="account/${h(a.id)}"><span class="split"><span class="name"><i class="dot" style="background:${color(a)}"></i>${h(a.name)}</span>${spark}</span><span class="val" style="display:block">${money(v)}</span>
    ${own.length ? `<span class="level" style="display:block;--c:${color(a)}" aria-hidden="true"><i style="width:${Math.max(0, pct(v)).toFixed(1)}%"></i>${marks.map(x => `<s style="left:${pct(x).toFixed(1)}%"></s>`).join('')}${labels.map(x => `<span style="left:${Math.min(90, Math.max(8, pct(x))).toFixed(1)}%">${short(x)}</span>`).join('')}</span>${own.map(r => { const s = C.ruleStatus(state, r), bad = !s.ok && r.type === 'atleast'; return `<span class="tag${bad ? ' warn' : ''}" style="margin:0 6px 4px 0">${ruleText(r, s, r.amount - s.value)}</span>`; }).join('')}` : a.note ? `<span class="sub">${h(a.note)}</span>` : ''}</button>`;
}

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
function drawChart(el, hist, proj) {
  const thin = hist.length < 2 || hist.every(p => p.value === hist[0].value), mode = proj ? range || (thin ? 'goal' : 'past') : 'past';
  if (proj) $('#range').innerHTML = [['past', 'So far'], ['goal', 'To goal']].map(([k, t]) => `<button data-range="${k}" aria-pressed="${mode === k}">${t}</button>`).join('');
  if (mode === 'past' && thin) { el.innerHTML = '<p class="sub">Your history draws itself here from your second check-in on.</p>'; return; }
  const future = proj && mode === 'goal' ? proj.points.slice(0, proj.hit ? undefined : 121) : [];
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
  const lastH = hist.at(-1), hitRow = proj?.hit && mode === 'goal';
  const tbl = mode === 'past' ? [...pts].reverse() : pts.filter((p, i) => p.k === 'Projected' ? p.date.slice(5, 7) === '12' || i === pts.length - 1 : p === pts.findLast(q => q.k === 'Actual'));
  el.innerHTML = `<div class="read" aria-live="off"><b></b><span class="sub"></span></div>
    <div class="chart"><svg height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Balance over time. The same numbers are in the table below.">${grid}
      <text x="${L}" y="${H - 4}">${mon(pts[0].date)}</text><text x="${W - R}" y="${H - 4}" text-anchor="end">${mon(pts.at(-1).date)}</text>
      ${mode === 'goal' ? `<line x1="${L}" x2="${W - R}" y1="${Y(state.goal.amount)}" y2="${Y(state.goal.amount)}" stroke="var(--ink2)" stroke-width="1.5" stroke-dasharray="6 4"/>` : `<path d="${path(hist)}L${X(xs.at(-1))} ${H - B}L${L} ${H - B}Z" fill="var(--accent)" opacity=".1"/>`}
      ${future.length ? `<path d="${path(future)}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-dasharray="2 5" stroke-linecap="round"/>` : ''}
      <path d="${path(hist)}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      <line class="cross" y1="${T}" y2="${H - B}" stroke="var(--axis)" visibility="hidden"/>
      <circle class="mark" r="5" fill="var(--accent)" stroke="var(--card)" stroke-width="2"/></svg></div>
    ${mode === 'goal' ? `<div class="keys"><span><svg><path d="M1 2h18" stroke="var(--accent)" stroke-width="2"/></svg>Actual</span><span><svg><path d="M1 2h18" stroke="var(--accent)" stroke-width="2" stroke-dasharray="2 5" stroke-linecap="round"/></svg>Projected</span><span><svg><path d="M1 2h18" stroke="var(--ink2)" stroke-width="1.5" stroke-dasharray="6 4"/></svg>Goal ${short(state.goal.amount)}</span></div>` : ''}
    <details><summary>View as a table</summary><table><tr><th>Date</th><th>Amount</th></tr>${tbl.map(p => `<tr><td>${day(p.date)}${p.k === 'Projected' ? ', projected' : ''}</td><td>${money(p.value, whole)}</td></tr>`).join('')}</table></details>`;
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

/* ---------- logging money ---------- */
// One pad for everything: spending, money in, money out, moves.
function logSheet({ mode = 'spent', cat: c = null, account = null, date = today(), edit = null, extra = null } = {}) {
  if (!state.accounts.length && !state.cats.length) return accountSheet();
  if (mode === 'spent' && !state.cats.length) mode = 'in';
  const old = edit && state.log.find(l => l.id === edit), x = extra && state.extras.find(e => e.id === extra), recent = [...state.entries].reverse().find(e => e.kind === 'add' || e.kind === 'deduct')?.parts[0].a;
  const first = account || (acct(recent) ? recent : (state.accounts.find(a => a.kind === 'cash') || state.accounts[0])?.id);
  let text = old ? String(old.amount / 100) : x ? String(x.amount / 100) : '', m = mode; if (old) { c = old.cat; date = old.date; }
  const cats = uses(), modes = [...(state.cats.length ? [['spent', 'Spent']] : []), ...(state.accounts.length ? [['in', 'Money in'], ['out', 'Money out']] : []), ...(state.accounts.length > 1 ? [['move', 'Move']] : [])];
  sheet(old ? 'Edit' : 'Log money', `${old ? '' : F.seg(modes, m)}<div class="show" aria-live="polite"></div><div id="ctx"></div>
    <div class="pad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'].map(k => `<button type="button" data-key="${k}"${k === '⌫' ? ' aria-label="Delete"' : ''}>${k}</button>`).join('')}</div><div id="more"></div>
    <button class="btn">Save</button>${old ? del('Delete', 'del-log') : ''}`, {
    ready() {
      dlg.target = edit;
      const show = () => { const s = $('.show', dlg); s.textContent = '$' + (text ? text.replace(/^\d+/, d => (+d).toLocaleString('en-CA')) : '0'); s.classList.toggle('empty', !text); };
      const ctx = () => {
        const when = F.date('date', 'Date', val('date') || date, today()), note = F.text('note', 'Note (optional)', val('note') || old?.note || x?.name || '');
        const pick = (n, l, v) => F.select(n, l, accounts(), v), a = val('a') || first, b = val('b') || state.accounts.find(q => q.id !== a)?.id;
        $('#ctx', dlg).innerHTML = m === 'spent' ? `<div class="cats">${cats.map(k => chip(k, k.id === c)).join('')}</div>` : m === 'move' ? `<div class="pair">${pick('a', 'From', a)}${pick('b', 'To', b)}</div>` : pick('a', 'Account', a);
        $('#more', dlg).innerHTML = m === 'spent' ? `<div class="pair">${F.select('from', 'Paid from', [['', 'Credit card'], ...state.accounts.filter(q => q.kind === 'cash').map(q => [q.id, q.name])], old ? state.entries.find(e => e.id === old.entry)?.parts[0].a || '' : state.settings.payFrom)}${when}</div>${note}`
          : when + note + (m === 'move' ? '' : m === 'in' ? F.toggle('extra', 'One-time money', !!x, 'A gift or refund, kept out of your monthly saving') : '<p class="sub" style="margin-bottom:14px">For rent, card payments and anything you don\'t track as spending.</p>');
        const on = $('.cats [aria-pressed=true]', dlg); if (on) on.parentElement.scrollLeft = on.offsetLeft - 120;
      };
      dlg.onseg = k => { m = k; ctx(); };
      dlg.onchip = k => { c = k; $$('.cats .chip', dlg).forEach(b => b.setAttribute('aria-pressed', b.dataset.chip === k)); };
      dlg.onkey = k => {
        if (k === '⌫') text = text.slice(0, -1);
        else if (k === '.') { if (!text.includes('.')) text = (text || '0') + '.'; }
        else if (/^\d{8}$|\.\d\d$/.test(text)) return; else text = text === '0' ? k : text + k;
        show();
      };
      show(); ctx();
    },
    save() {
      const v = parseMoney(text.replace(/\.$/, '')); if (!v || v < 1) return fail('Enter an amount first.');
      const d = pastDate(); if (!d) return; const note = val('note');
      if (m === 'spent') {
        if (!c) return fail('Pick what it was for.');
        const from = val('from'), l = { id: old?.id || C.uid(), ts: old?.ts || Date.now(), date: d, cat: c, amount: v, note, entry: '' }, e = from && C.addEntry(from, -v, d, note || cat(c).name);
        if (e) l.entry = e.id;
        commit(s => {
          if (old) { s.log = s.log.filter(q => q.id !== old.id); s.entries = s.entries.filter(q => q.id !== old.entry || !old.entry); }
          s.log.push(l); if (e) s.entries.push(e); if (!old) s.settings.payFrom = from;
          if (!s.settings.spendStart || d < s.settings.spendStart) s.settings.spendStart = d;
        }, `${cat(c).icon} ${money(v)} logged`);
        return;
      }
      const a = val('a'), b = val('b'); if (m === 'move' && a === b) return fail('Pick two different accounts.');
      const e = m === 'move' ? C.moveEntry(a, b, v, d, note) : C.addEntry(a, m === 'out' ? -v : v, d, note, m === 'in' && $('[name=extra]', dlg).checked);
      commit(s => { s.entries.push(e); const y = s.extras.find(q => q.id === extra); if (y) y.done = true; }, m === 'move' ? `Moved ${money(v)} to ${acct(b).name}` : `${acct(a).name} is now ${money(C.balances(state)[a] + (m === 'out' ? -v : v))}`);
    },
  });
}
function totalSheet(id) {
  const c = cat(id), m = spendMonth, now = C.spending(state, m).rows.find(r => r.id === id).spent;
  sheet(h(c.name), F.money('amount', `Total for ${mon(m)}`, input(now), "Use this if you'd rather enter one number than log each purchase.", 'amount'), {
    save() { const v = amt('amount', 'the total', { min: 0 }); if (v !== null) commit(s => { (s.spend[m] ||= {})[id] = v - C.logged(s, m, id); if (!s.settings.spendStart || m + '-01' < s.settings.spendStart) s.settings.spendStart = m === C.ym(s.settings.spendStart || today()) ? s.settings.spendStart || today() : m + '-01'; }, `${c.name} is now ${money(v)}`); },
  });
}

function setupSheet() {
  const s = state.settings, p = state.payday, cash = state.accounts.filter(a => a.kind === 'cash'), acc = p?.account || cash[0]?.id;
  sheet('Make it yours', F.text('name', 'Your name', s.name) + (cash.length ? `<h2 style="margin:20px 0 4px">Payday</h2><p class="sub" style="margin-bottom:14px">Tally counts down to it, then works out what you can move to your goal.</p>
    ${F.date('date', 'Next payday', p ? C.nextPayday(state).date : '')}<div class="pair">${F.select('every', 'How often', [['7', 'Weekly'], ['14', 'Every 2 weeks'], ['28', 'Every 4 weeks']], String(p?.every || 14))}${F.money('amount', 'Take-home pay', p?.amount ? input(p.amount) : '')}</div>
    ${F.select('account', 'Paid into', cash.map(a => [a.id, a.name]), acc)}${F.money('keep', 'Always leave this much there', p ? input(p.keep) : '')}
    ${F.select('to', 'Move the rest to', state.accounts.filter(a => a.kind !== 'debt').map(a => [a.id, a.name]), p?.to || state.accounts.find(a => a.kind === 'invest')?.id)}${F.date('from', 'Start moving money on (optional)', p?.from)}` : ''), {
    save() {
      const name = val('name'), date = val('date'); let pay = null;
      if (date) {
        const amount = amt('amount', 'your pay', { min: 0, blank: 0 }), keep = amount === null ? null : amt('keep', 'the amount to leave', { min: 0, blank: 0 }); if (keep === null) return;
        if (val('account') === val('to')) return fail('Pick a different account to move money to.');
        pay = { date, every: +val('every'), amount, account: val('account'), keep, to: val('to'), from: val('from') };
      }
      commit(q => { q.settings.name = name; q.payday = pay; }, 'Saved');
    },
  });
}
function paydaySheet() {
  const p = state.payday, n = C.nextPayday(state), b = C.balances(state), a = acct(p.account), to = acct(p.to), due = n.days <= 0;
  sheet(`Payday, ${D(n.date, { month: 'short', day: 'numeric' })}`, `<p class="sub" style="margin-bottom:16px">${due ? 'Check your account, then record the plan.' : `This is a preview. Record it once you've been paid, ${inDays(n.days)}.`}</p>
    ${F.money('bal', `${h(a.name)} after payday`, input(b[a.id] + p.amount), 'Filled in with your last balance plus your pay. Change it to match your bank.')}
    ${F.money('owed', 'Still owed on credit cards', '', 'This stays in the account so your next card payment is covered.')}
    <div class="card" style="background:var(--fill);margin:4px 0 16px" id="plan" aria-live="polite"></div>`, {
    saveLabel: due ? 'Record' : 'Done',
    ready() {
      const calc = () => {
        const bal = parseMoney(val('bal')) ?? 0, r = C.sweep(state, bal, parseMoney(val('owed')) || 0, today()); dlg.plan = r;
        $('#plan', dlg).innerHTML = `<div class="split"><span>Leave in ${h(a.name)}</span><b class="num">${money(bal - r.move, whole)}</b></div><div class="split" style="margin-top:10px"><span>Move to ${h(to?.name || 'your goal')}</span><b class="big" style="font-size:30px">${money(r.move, whole)}</b></div><p class="sub" style="margin-top:8px">${r.wait ? `You set moves to start ${day(p.from)}, so nothing moves yet. ${money(r.spare, whole)} is spare.` : r.capped ? `${money(r.spare, whole)} is spare, but that's all the contribution room you have left.` : r.spare ? `This keeps ${money(p.keep, whole)} plus what you owe on cards.` : `Nothing spare this time. You're keeping ${money(p.keep, whole)} plus what you owe on cards.`}</p>`;
      };
      $$('input', dlg).forEach(el => { el.oninput = calc; }); calc();
    },
    save() {
      if (!due) return closeSheet();
      const bal = amt('bal', 'the balance', { min: 0 }); if (bal === null || amt('owed', 'what you owe', { min: 0, blank: 0 }) === null) return;
      const r = dlg.plan, e = C.checkinEntry(state, [{ a: a.id, balance: bal }], today(), 'Payday');
      commit(s => { if (e.parts.length) s.entries.push(e); if (r.move) s.entries.push(C.moveEntry(a.id, p.to, r.move, today(), 'Payday plan')); s.settings.lastPayday = n.date; }, r.move ? `${money(r.move, whole)} moved in Tally. Now make the transfer at your bank.` : 'Payday recorded');
    },
  });
}
function party(g) {
  const segs = C.segments(state);
  sheet('', `<div class="party">${scene(segs, g.id, C.total(state), segs[0].from, short, h)}<div class="big">${short(g.amount)}</div><p class="lead" style="font-size:18px;margin-bottom:24px">${g.id === 'goal' ? 'You reached the summit.' : 'Checkpoint reached.'}</p><button type="button" class="btn" data-act="close">Keep climbing</button></div>`, { ready() { place($('.scene', dlg), true); } });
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
  listSheet('milestones', id, m ? 'Edit checkpoint' : 'New checkpoint', F.money('amount', 'Net worth to reach', m ? input(m.amount) : '') + F.date('date', 'By (optional)', m?.date) + F.text('name', 'Name (optional)', m?.name), () => {
    const amount = amt('amount', 'the amount', { min: 1 }); if (amount === null) return;
    if (amount >= state.goal.amount) return fail(`Keep it below your ${money(state.goal.amount, whole)} goal.`, $('[name=amount]', dlg));
    const start = C.total(state, C.firstDate(state)); if (amount <= start) return fail(`You started at ${money(start, whole)}, so pick something higher.`, $('[name=amount]', dlg));
    return { amount, date: val('date'), name: val('name') };
  }, 'checkpoint');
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
  dlg.ongo = () => logSheet({ mode: 'in', extra: id });
}
function catSheet(id) {
  const c = cat(id);
  listSheet('cats', id, c ? 'Edit category' : 'New category', F.text('name', 'Name', c?.name, 'Groceries') + `<div class="pair">${F.text('icon', 'Emoji', c?.icon, '🛒')}${F.money('target', 'Monthly target', c ? input(c.target) : '')}</div>` + F.toggle('bill', 'Bill or bigger expense', c?.bill, 'Left out of your daily allowance'), () => {
    const name = val('name'); if (!name) return fail('Give it a name.', $('[name=name]', dlg));
    const target = amt('target', 'the target', { min: 0, blank: 0 }); return target === null ? null : { name, target, bill: $('[name=bill]', dlg).checked, icon: [...val('icon')].slice(0, 8).join('') || C.guessCat(name).icon };
  }, 'category and its history');
}
/* ---------- backup and restore ---------- */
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
function fresh(p = 'today') { step = range = spendMonth = what = null; history.replaceState(null, '', '#' + p); }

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
        fresh(); closeSheet(); render('tab'); scrollTo(0, 0); toast('Loaded onto this phone');
      };
    },
  });
}

/* ---------- actions ---------- */
function updateWhatIf() {
  const r = C.project(state, what), same = what.save === state.saveTarget && what.growth === state.growth;
  $('#w-save').textContent = money(what.save, whole); $('#w-growth').textContent = what.growth + '%';
  $('#w-date').textContent = r.hit ? mon(r.hit) : 'Out of reach'; $('#w-use').hidden = same;
}
const actions = {
  close: () => closeSheet(), back, log: () => logSheet(), move: () => (state.accounts.length > 1 ? logSheet({ mode: 'move' }) : accountSheet()), checkin: () => checkinSheet(), restore: () => restoreSheet(), goal: () => goalSheet(), setup: () => setupSheet(), payday: () => paydaySheet(),
  hide() { state.settings.hide = !state.settings.hide; save(); render(); },
  fresh() { state = C.emptyState(); demo = false; save(); fresh('accounts'); render(); accountSheet(); },
  demo() { state = C.sample(); demo = true; fresh(); render('tab'); },
  'leave-demo'() { demo = false; load(); fresh(); render(); },
  'account-new': () => accountSheet(), 'account-edit': d => accountSheet(d.id), 'set-balance': d => checkinSheet([d.id]), 'set-total': d => totalSheet(d.id), 'log-day': d => logSheet({ date: d.id }),
  'ms-new': () => msSheet(), 'rule-new': () => (state.accounts.length ? ruleSheet() : accountSheet()), 'extra-new': () => extraSheet(), 'cat-new': () => catSheet(),
  'prev-month'() { spendMonth = C.addMonths(spendMonth, -1); render(); }, 'next-month'() { spendMonth = C.addMonths(spendMonth, 1); render(); },
  'use-whatif'() { commit(s => { s.saveTarget = what.save; s.growth = what.growth; }, 'Target updated'); },
  async backup() { if (await shareText(backupText(), `tally-backup-${iso()}`)) markBackup('Backup saved'); },
  async copy() { try { await navigator.clipboard.writeText(backupText()); markBackup('Copied. Paste it somewhere safe.'); } catch { toast("Couldn't copy. Save a backup file instead."); } },
  'save-raw': () => shareText(broken.raw || '', `tally-unreadable-${iso()}`),
  'use-prev'() { try { state = C.sanitize(JSON.parse(localStorage.getItem(PREV))); broken = null; save(); render(); } catch { toast("There's no earlier copy that works."); } },
  'del-account'() { const id = dlg.target; commit(s => {
    s.accounts = s.accounts.filter(a => a.id !== id); if (s.payday?.account === id) s.payday = null; else if (s.payday?.to === id) s.payday.to = ''; if (s.settings.payFrom === id) s.settings.payFrom = '';
    s.entries.forEach(e => { e.parts = e.parts.filter(p => p.a !== id); }); s.entries = s.entries.filter(e => e.parts.length);
    s.rules.forEach(r => { r.accounts = r.accounts.filter(a => a !== id); }); s.rules = s.rules.filter(r => r.accounts.length);
    const left = new Set(s.entries.map(e => e.id)); s.log.forEach(l => { if (!left.has(l.entry)) l.entry = ''; });
  }, 'Account deleted'); },
  'del-log'() { const l = state.log.find(x => x.id === dlg.target); commit(s => { s.log = s.log.filter(x => x.id !== l.id); if (l.entry) s.entries = s.entries.filter(e => e.id !== l.entry); }, 'Deleted'); },
  'del-entry'() { const id = dlg.target; commit(s => { s.entries = s.entries.filter(e => e.id !== id); s.log = s.log.filter(l => l.entry !== id); }, 'Entry deleted'); },
  'del-item'() { const [k, id] = dlg.target; commit(s => { s[k] = s[k].filter(x => x.id !== id); if (k === 'cats') { Object.values(s.spend).forEach(o => delete o[id]); s.log = s.log.filter(l => l.cat !== id); } }, 'Deleted'); },
  erase() { localStorage.removeItem(KEY); localStorage.removeItem(PREV); state = null; fresh(); closeSheet(); render(); toast('Everything on this phone was erased'); },
};
document.addEventListener('click', e => {
  const b = e.target.closest('button, [role=button]'); if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.confirm && !d.armed) { d.armed = 1; const t = b.textContent; b.textContent = d.confirm; setTimeout(() => { delete d.armed; b.textContent = t; }, 4000); return; }
  if (d.act) actions[d.act](d);
  else if (d.tab) go(d.tab);
  else if (d.open) open(d.open);
  else if (d.key) dlg.onkey(d.key);
  else if (d.chip) dlg.open ? dlg.onchip?.(d.chip) : logSheet({ cat: d.chip });
  else if (d.logMode) logSheet({ mode: d.logMode, account: d.id });
  else if (d.log) logSheet({ edit: d.log });
  else if (d.step) { if (dlg.open) return; step = d.step; render(); }
  else if (d.range) { range = d.range; drawChart($('#chart'), C.series(state), C.project(state)); }
  else if (d.entry) entryDetail(d.entry);
  else if (d.ms) msSheet(d.ms); else if (d.rule) ruleSheet(d.rule); else if (d.extra) extraSheet(d.extra); else if (d.cat) catSheet(d.cat);
  else if (d.seg) { $$('[data-seg]', b.parentElement).forEach(x => x.setAttribute('aria-pressed', x === b)); dlg.onseg?.(d.seg); }
  else if (d.go) dlg.ongo?.(d.go);
});
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('g[role=button]')) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
  if (dlg.open && $('.pad', dlg) && !e.target.matches('input, select, textarea')) { const k = e.key === 'Backspace' ? '⌫' : e.key; if (/^[\d.⌫]$/.test(k)) dlg.onkey(k); }
});
document.addEventListener('input', e => {
  if (e.target.id === 'r-save') what.save = +e.target.value; else if (e.target.id === 'r-growth') what.growth = +e.target.value; else return;
  updateWhatIf();
});
document.addEventListener('change', e => { if (e.target.id === 'every') { state.settings.every = +e.target.value; save(); } });
addEventListener('storage', e => { if (e.key === KEY && !demo) { load(); render(); } });
let width = innerWidth; addEventListener('resize', () => { if (state && innerWidth !== width) { width = innerWidth; render(); } });
let shown = iso(); document.addEventListener('visibilitychange', () => { if (!document.hidden && shown !== iso()) { shown = iso(); if (!dlg.open) render(); } });

load(); render();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const had = !!navigator.serviceWorker.controller, fresher = () => { if (had) toast('Tally has an update. Close and reopen it to see it.'); };
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(r => r.active?.postMessage('check')).catch(() => {});
  navigator.serviceWorker.addEventListener('message', e => { if (e.data === 'updated') fresher(); });
  navigator.serviceWorker.addEventListener('controllerchange', fresher);
}
