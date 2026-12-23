// Pure logic: no DOM, no storage. All money is integer cents.
// Balances are never stored. They are the sum of the entries, so they can't drift.

export const VERSION = 2;
export const KINDS = { invest: 'Investments', cash: 'Cash', debt: 'Debt' };

let n = 0;
export const uid = () => Date.now().toString(36) + (n++).toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- dates ---------- */
export const iso = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const dayNum = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
export const fromDayNum = v => new Date(Math.round(v) * 864e5).toISOString().slice(0, 10);
export const ym = s => s.slice(0, 7);
export const addMonths = (m, k) => {
  const [y, mo] = m.split('-').map(Number); const t = y * 12 + mo - 1 + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};
export const monthEnd = m => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); };
const validDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && fromDayNum(dayNum(s)) === s;
const validMonth = s => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

/* ---------- money ---------- */
export function parseMoney(s) {
  if (typeof s === 'number') return Number.isFinite(s) ? Math.round(s * 100) : null;
  let t = String(s ?? '').replace(/[$\s\u00a0]/g, '').replace(/\u2212/g, '-');
  if (/^-?\d+,\d{1,2}$/.test(t)) t = t.replace(',', '.'); // decimal comma keyboards
  t = t.replace(/,/g, '');
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const v = Math.round(parseFloat(t) * 100);
  return Math.abs(v) <= 1e13 ? v : null;
}
export function fmt(c, { cents = true, sign = false } = {}) {
  const v = cents ? c : Math.round(c / 100) * 100;
  const s = (Math.abs(v) / 100).toLocaleString('en-CA', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
  return (v < 0 ? '\u2212' : sign && v > 0 ? '+' : '') + '$' + s;
}
export const compact = c => {
  const v = Math.abs(c) / 100, s = c < 0 ? '\u2212$' : '$';
  return v >= 1e6 ? s + +(v / 1e6).toFixed(1) + 'M' : v >= 1000 ? s + +(v / 1000).toFixed(1) + 'K' : s + Math.round(v);
};

/* ---------- state ---------- */
export const emptyState = () => ({
  app: 'tally', v: VERSION, accounts: [], entries: [], goal: { amount: 5000000, date: '' },
  milestones: [], rules: [], cats: [], spend: {}, log: [], saveTarget: 0, growth: 0, extras: [], payday: null,
  settings: { name: '', hide: false, every: 14, lastCheckin: '', lastBackup: '', lastPayday: '', spendStart: '', payFrom: '' },
});

// Files from version 1 have no icons and don't say which categories are bills, so go by the name.
const GUESS = [
  [/coffee|caf/i, '☕'], [/deliver|takeout/i, '🛵'], [/din(e|ing)|restaurant|eating|lunch/i, '🍜'], [/grocer|vending|food/i, '🛒'],
  [/transit|ride|uber|taxi|bus\b/i, '🚌'], [/gas\b|fuel|car\b|parking/i, '🚗'], [/shop|gift|cloth|fun|entertain/i, '🛍️'],
  [/travel|visa|flight|trip/i, '✈️', 1], [/util|phone|internet|power|hydro/i, '💡', 1], [/health|fitness|gym|medic|admin/i, '💪', 1],
  [/subscri|stream/i, '📺', 1], [/rent|hous|insur/i, '🏠', 1], [/cash|withdraw/i, '💵'],
];
export const guessCat = name => { const g = GUESS.find(([re]) => re.test(name)); return { icon: g ? g[1] : '✨', bill: !!(g && g[2]) }; };

// Everything read from a file or from storage goes through here.
export function sanitize(raw) {
  if (!raw || typeof raw !== 'object' || raw.app !== 'tally') throw new Error('This is not a Tally file.');
  if (raw.v > VERSION) throw new Error('This file is from a newer version. Reload the app while online, then try again.');
  const s = emptyState();
  const str = (x, max = 80) => (typeof x === 'string' ? x.slice(0, max) : '');
  const int = (x, d = 0) => (Number.isFinite(x) && Math.abs(x) <= 1e13 ? Math.round(x) : d);
  const pos = x => Math.max(0, int(x));
  const arr = x => (Array.isArray(x) ? x : []);
  const id = x => (typeof x === 'string' && /^[\w-]{1,40}$/.test(x) ? x : uid());
  arr(raw.accounts).forEach((a, i) => s.accounts.push({
    id: id(a.id), name: str(a.name) || 'Account', kind: KINDS[a.kind] ? a.kind : 'cash', note: str(a.note, 200), slot: int(a.slot, i),
  }));
  const ids = new Set(s.accounts.map(a => a.id));
  if (ids.size !== s.accounts.length) throw new Error('This file has duplicate accounts.');
  for (const e of arr(raw.entries)) {
    if (!validDate(e.date)) throw new Error('This file has an entry with a bad date.');
    const parts = arr(e.parts).filter(p => ids.has(p.a) && Number.isFinite(p.d)).map(p => ({ a: p.a, d: int(p.d), f: int(p.f) }));
    if (parts.length) s.entries.push({ id: id(e.id), ts: int(e.ts), date: e.date, kind: str(e.kind, 12) || 'add', note: str(e.note, 200), extra: !!e.extra, parts });
  }
  s.goal = { amount: pos(raw.goal?.amount) || 5000000, date: validDate(raw.goal?.date) ? raw.goal.date : '' };
  s.milestones = arr(raw.milestones).map(m => ({ id: id(m.id), name: str(m.name), amount: pos(m.amount), date: validDate(m.date) ? m.date : '' })).filter(m => m.amount);
  s.rules = arr(raw.rules).map(r => ({
    id: id(r.id), name: str(r.name) || 'Target', type: ['atleast', 'atmost', 'contribute'].includes(r.type) ? r.type : 'atleast',
    accounts: arr(r.accounts).filter(a => ids.has(a)), amount: pos(r.amount),
    from: validDate(r.from) ? r.from : '', to: validDate(r.to) ? r.to : '',
  })).filter(r => r.accounts.length);
  s.cats = arr(raw.cats).map(c => {
    const name = str(c.name) || 'Category', g = guessCat(name);
    return { id: id(c.id), name, target: pos(c.target), icon: str(c.icon, 16) || g.icon, bill: typeof c.bill === 'boolean' ? c.bill : g.bill };
  });
  const cids = new Set(s.cats.map(c => c.id));
  for (const [m, o] of Object.entries(raw.spend || {})) {
    if (!validMonth(m) || !o || typeof o !== 'object') continue;
    s.spend[m] = {};
    for (const [c, v] of Object.entries(o)) if (cids.has(c)) s.spend[m][c] = int(v);
  }
  const eids = new Set(s.entries.map(e => e.id));
  for (const l of arr(raw.log)) if (validDate(l.date) && cids.has(l.cat) && Number.isFinite(l.amount)) {
    s.log.push({ id: id(l.id), ts: int(l.ts), date: l.date, cat: l.cat, amount: int(l.amount), note: str(l.note, 200), entry: eids.has(l.entry) ? l.entry : '' });
  }
  const p = raw.payday;
  if (p && validDate(p.date) && ids.has(p.account)) {
    s.payday = { date: p.date, every: [7, 14, 28].includes(p.every) ? p.every : 14, amount: pos(p.amount), account: p.account, keep: pos(p.keep), to: ids.has(p.to) && p.to !== p.account ? p.to : '', from: validDate(p.from) ? p.from : '' };
  }
  s.saveTarget = pos(raw.saveTarget);
  s.growth = Math.min(30, Math.max(-30, Number(raw.growth) || 0));
  s.extras = arr(raw.extras).map(x => ({ id: id(x.id), name: str(x.name) || 'One-time money', amount: int(x.amount), month: validMonth(x.month) ? x.month : ym(iso()), done: !!x.done }));
  const t = raw.settings || {};
  const vd = x => (validDate(x) ? x : '');
  s.settings = { name: str(t.name, 40), hide: !!t.hide, every: Math.min(90, Math.max(1, int(t.every, 14))), lastCheckin: vd(t.lastCheckin), lastBackup: vd(t.lastBackup), lastPayday: vd(t.lastPayday), spendStart: vd(t.spendStart), payFrom: ids.has(t.payFrom) ? t.payFrom : '' };
  const months = Object.keys(s.spend).sort(); // older files have monthly totals but no start date
  if (!s.settings.spendStart && months.length) s.settings.spendStart = months[0] + '-01';
  return s;
}

/* ---------- entries: d = change in balance, f = the part that was real money in or out ---------- */
const mk = (kind, date, parts, note = '', extra = false) => ({ id: uid(), ts: Date.now(), date, kind, note, extra, parts });
export const openEntry = (a, amount, date) => mk('open', date, [{ a, d: amount, f: 0 }]);
export const addEntry = (a, amount, date, note, extra) => mk(amount < 0 ? 'deduct' : 'add', date, [{ a, d: amount, f: amount }], note, extra);
export const moveEntry = (a, b, amount, date, note) => mk('move', date, [{ a, d: -amount, f: -amount }, { a: b, d: amount, f: amount }], note);
// rows: [{a, balance, put}] where put is the deposited part of an investment's change
export function checkinEntry(s, rows, date, note = '') {
  const now = balances(s), parts = [];
  for (const r of rows) {
    const d = r.balance - (now[r.a] || 0);
    const inv = s.accounts.find(a => a.id === r.a)?.kind === 'invest';
    const f = inv ? r.put || 0 : d;
    if (d || f) parts.push({ a: r.a, d, f });
  }
  return mk('checkin', date, parts, note);
}

export function balances(s, upTo) {
  const b = Object.fromEntries(s.accounts.map(a => [a.id, 0]));
  for (const e of s.entries) if (!upTo || e.date <= upTo) for (const p of e.parts) b[p.a] += p.d;
  return b;
}
export const total = (s, upTo) => Object.values(balances(s, upTo)).reduce((x, y) => x + y, 0);
export const firstDate = s => s.entries.reduce((m, e) => (!m || e.date < m ? e.date : m), '');

// Net worth over time, or one account's balance if an id is given.
export function series(s, today = iso(), only) {
  const by = {};
  for (const e of s.entries) for (const p of e.parts) if (!only || p.a === only) by[e.date] = (by[e.date] || 0) + p.d;
  let t = 0;
  const out = Object.keys(by).sort().map(d => ({ date: d, value: (t += by[d]) }));
  if (out.length && out.at(-1).date < today) out.push({ date: today, value: t });
  return out;
}

export function month(s, m) {
  const r = { saved: 0, extra: 0, market: 0 };
  for (const e of s.entries) {
    if (ym(e.date) !== m || e.kind === 'open') continue;
    const d = e.parts.reduce((x, p) => x + p.d, 0), f = e.parts.reduce((x, p) => x + p.f, 0);
    r[e.extra ? 'extra' : 'saved'] += f;
    r.market += d - f;
  }
  return r;
}
// Average saved over up to three complete months. Null until one has gone by.
export function pace(s, today = iso()) {
  const first = firstDate(s); if (!first) return null;
  const v = [];
  for (let k = 1; k <= 3; k++) { const m = addMonths(ym(today), -k); if (first <= m + '-01') v.push(month(s, m).saved); }
  return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
}

/* ---------- projection ---------- */
// Month by month from today. Growth applies to investments only. New savings are assumed invested.
export function project(s, { save = s.saveTarget, growth = s.growth, today = iso(), months = 600 } = {}) {
  const b = balances(s);
  let inv = 0, rest = 0;
  for (const a of s.accounts) a.kind === 'invest' ? (inv += b[a.id]) : (rest += b[a.id]);
  const g = Math.pow(1 + growth / 100, 1 / 12) - 1, start = ym(today);
  const points = [{ date: today, value: inv + rest }];
  let hit = inv + rest >= s.goal.amount ? today : null;
  for (let k = 1; k <= months && !hit; k++) {
    const m = addMonths(start, k);
    // Extras still outstanding from this month or earlier are assumed to land next month.
    const ex = s.extras.filter(x => !x.done && (x.month === m || (k === 1 && x.month < m))).reduce((t, x) => t + x.amount, 0);
    inv = inv * (1 + g) + save + ex;
    points.push({ date: monthEnd(m), value: Math.round(inv + rest) });
    if (inv + rest >= s.goal.amount) hit = monthEnd(m);
  }
  return { hit, points };
}

/* ---------- goal, segments, targets ---------- */
export function segments(s) {
  const first = firstDate(s);
  const start = first ? total(s, first) : 0, now = total(s);
  const list = [...s.milestones].filter(m => m.amount < s.goal.amount && m.amount > start).sort((a, b) => a.amount - b.amount)
    .concat({ id: 'goal', name: 'Goal', amount: s.goal.amount, date: s.goal.date });
  let from = Math.min(start, list[0].amount);
  return list.map(m => {
    const span = m.amount - from;
    const g = { ...m, from, fill: span <= 0 ? +(now >= m.amount) : Math.max(0, Math.min(1, (now - from) / span)), done: now >= m.amount };
    from = m.amount; return g;
  });
}
// Where the segment dates say net worth should be today. Null without dates.
export function planToday(s, today = iso()) {
  const first = firstDate(s); if (!first) return null;
  const pts = [{ date: first, amount: total(s, first) }];
  for (const g of segments(s)) if (g.date && g.date > pts.at(-1).date) pts.push(g);
  if (pts.length < 2) return null;
  if (today >= pts.at(-1).date) return pts.at(-1).amount;
  const i = pts.findIndex(p => p.date > today), a = pts[Math.max(0, i - 1)], b = pts[Math.max(1, i)];
  return Math.round(a.amount + (b.amount - a.amount) * (dayNum(today) - dayNum(a.date)) / (dayNum(b.date) - dayNum(a.date)));
}
export function ruleStatus(s, r) {
  if (r.type !== 'contribute') {
    const b = balances(s), v = r.accounts.reduce((t, a) => t + (b[a] || 0), 0);
    return { value: v, ok: r.type === 'atleast' ? v >= r.amount : v <= r.amount, frac: r.amount ? Math.max(0, Math.min(1, v / r.amount)) : 1 };
  }
  // Contributions: money entering the set from outside. Moves inside it don't count, and withdrawals don't free up room.
  let v = 0;
  for (const e of s.entries) {
    if (e.kind === 'open' || (r.from && e.date < r.from) || (r.to && e.date > r.to)) continue;
    v += Math.max(0, e.parts.reduce((t, p) => t + (r.accounts.includes(p.a) ? p.f : 0), 0));
  }
  return { value: v, ok: v <= r.amount, frac: r.amount ? Math.min(1, v / r.amount) : 1 };
}

/* ---------- spending ---------- */
const sum = a => a.reduce((x, y) => x + y, 0);
const daysIn = m => +monthEnd(m).slice(8);
export const logged = (s, m, cat) => sum(s.log.filter(l => ym(l.date) === m && l.cat === cat).map(l => l.amount));
export function spending(s, m) {
  const o = s.spend[m] || {};
  const rows = s.cats.map(c => ({ ...c, spent: (o[c.id] || 0) + logged(s, m, c.id) }));
  return { rows, spent: sum(rows.map(r => r.spent)), target: sum(rows.map(r => r.target)) };
}
export const daySpend = (s, d) => {
  const bill = new Set(s.cats.filter(c => c.bill).map(c => c.id)), l = s.log.filter(x => x.date === d);
  return { all: sum(l.map(x => x.amount)), everyday: sum(l.filter(x => !bill.has(x.cat)).map(x => x.amount)) };
};
// What's left to spend today: this month's everyday money, minus what's gone, shared over the days left.
// Bills are left out. In the month tracking starts, only the days from then on count.
export function daily(s, today = iso()) {
  const m = ym(today), n = daysIn(m), d = +today.slice(8), first = s.settings.spendStart || today;
  const from = ym(first) === m ? +first.slice(8) : 1;
  const rows = spending(s, m).rows.filter(c => !c.bill), target = sum(rows.map(c => c.target));
  const budget = Math.round(target * (n - from + 1) / n), spent = sum(rows.map(c => c.spent)), now = daySpend(s, today).everyday;
  const allow = Math.max(0, Math.round((budget - (spent - now)) / (n - d + 1)));
  return { target, budget, spent, now, allow, left: allow - now, monthLeft: budget - spent, days: n - d + 1, next: d < n ? Math.max(0, Math.round((budget - spent) / (n - d))) : null };
}
export function week(s, today = iso()) {
  const t = dayNum(today), mon = t - ((t + 3) % 7); // day 0 was a Thursday
  return Array.from({ length: 7 }, (_, i) => { const date = fromDayNum(mon + i); return { date, spent: daySpend(s, date).everyday, future: date > today }; });
}
// Share of everyday spending that lands on Saturday and Sunday. Null until there's enough to go on.
export function weekendShare(s, m) {
  const bill = new Set(s.cats.filter(c => c.bill).map(c => c.id)), l = s.log.filter(x => ym(x.date) === m && !bill.has(x.cat)), t = sum(l.map(x => x.amount));
  if (l.length < 8 || t <= 0) return null;
  return sum(l.filter(x => [2, 3].includes(dayNum(x.date) % 7)).map(x => x.amount)) / t;
}

/* ---------- payday ---------- */
export function nextPayday(s, today = iso()) {
  const p = s.payday; if (!p) return null;
  let d = dayNum(p.date); const t = dayNum(today);
  if (d < t) d += Math.ceil((t - d) / p.every) * p.every;
  // A payday that wasn't recorded stays up for five more days.
  const prev = d - p.every;
  if (prev >= dayNum(p.date) && t - prev <= 5 && fromDayNum(prev) > s.settings.lastPayday) d = prev;
  if (fromDayNum(d) === s.settings.lastPayday) d += p.every;
  return { date: fromDayNum(d), days: d - t };
}
// How much can leave the pay account, given what's in it and what's still owed on cards.
export function sweep(s, balance, owed, today = iso()) {
  const p = s.payday, spare = Math.max(0, balance - owed - p.keep);
  const room = s.rules.filter(r => r.type === 'contribute' && r.accounts.includes(p.to) && !r.accounts.includes(p.account) && (!r.from || r.from <= today) && (!r.to || r.to >= today)).map(r => Math.max(0, r.amount - ruleStatus(s, r).value));
  const wait = !!p.from && today < p.from, max = room.length ? Math.min(...room) : Infinity;
  return { spare, move: wait || !p.to ? 0 : Math.min(spare, max), wait, capped: spare > max };
}
// Months sooner for an extra amount saved each month.
export function sooner(s, extra, today = iso()) {
  const a = project(s, { today }), b = project(s, { save: s.saveTarget + extra, today });
  return a.hit && b.hit ? a.points.length - b.points.length : null;
}

/* ---------- made-up sample ---------- */
export function sample(today = iso()) {
  const s = emptyState(), m = k => addMonths(ym(today), k), d = (k, day) => { const x = `${m(k)}-${day}`; return x > today ? today : x; };
  s.accounts = [
    { id: 'idx', name: 'Index fund', kind: 'invest', note: '', slot: 0 },
    { id: 'icash', name: 'Brokerage cash', kind: 'cash', note: '', slot: 1 },
    { id: 'rainy', name: 'Rainy day savings', kind: 'cash', note: 'Leave alone', slot: 2 },
    { id: 'chq', name: 'Chequing', kind: 'cash', note: '', slot: 3 },
  ];
  s.entries = [openEntry('idx', 1240000, d(-5, '01')), openEntry('icash', 30000, d(-5, '01')), openEntry('rainy', 500000, d(-5, '01')), openEntry('chq', 310000, d(-5, '01'))];
  [[90000, 21000], [70000, -34000], [110000, 42000], [85000, 15000], [60000, 9000]].forEach(([sv, mk2], i) => {
    s.entries.push(addEntry('chq', sv, d(i - 5, '15'), 'Payday'));
    s.entries.push(moveEntry('chq', 'idx', 60000, d(i - 5, '16'), 'Monthly buy'));
    const e = checkinEntry(s, [{ a: 'idx', balance: balances(s).idx + mk2, put: 0 }], d(i - 5, '28')); s.entries.push(e);
  });
  s.goal = { amount: 5000000, date: monthEnd(m(24)) };
  s.milestones = [{ id: 'm1', name: 'Halfway', amount: 2500000, date: monthEnd(m(-1)) }, { id: 'm2', name: '', amount: 3200000, date: monthEnd(m(7)) }, { id: 'm3', name: '', amount: 4000000, date: monthEnd(m(15)) }];
  s.rules = [
    { id: 'r1', name: 'Keep in chequing', type: 'atleast', accounts: ['chq'], amount: 300000, from: '', to: '' },
    { id: 'r2', name: 'Contribution room', type: 'contribute', accounts: ['idx', 'icash'], amount: 700000, from: d(-5, '01'), to: '' },
  ];
  s.cats = [['Groceries', 32000], ['Dining out', 12000], ['Coffee', 4500], ['Transit', 9000], ['Fun', 10000], ['Phone', 5500], ['Subscriptions', 2500]].map(([name, target], i) => ({ id: 'c' + i, name, target, ...guessCat(name) }));
  s.spend = { [m(-2)]: { c0: 33800, c1: 9900, c2: 5200, c3: 8300, c4: 12100, c5: 5500, c6: 2500 }, [m(-1)]: { c0: 30100, c1: 14300, c2: 4100, c3: 8800, c4: 7600, c5: 5500, c6: 2500 } };
  [6400, 0, 1375, 2850, 575, 0, 4120, 1890, 640, 3300, 0, 2260, 525, 1480, 5150, 0, 980, 3675, 610, 1240, 0, 2790, 550, 1830, 0, 4400, 700, 1500, 0, 900, 1200].forEach((amount, i) => {
    const date = `${m(0)}-${String(i + 1).padStart(2, '0')}`;
    if (amount && date <= today) s.log.push({ id: 'l' + i, ts: i, date, cat: amount < 800 ? 'c2' : 'c' + [0, 1, 3, 4][i % 4], amount, note: '', entry: '' });
  });
  if (today.slice(8) > '05') s.log.push({ id: 'lb', ts: 99, date: d(0, '05'), cat: 'c5', amount: 5500, note: '', entry: '' });
  s.payday = { date: fromDayNum(dayNum(today) + 2), every: 14, amount: 160000, account: 'chq', keep: 350000, to: 'idx', from: '' };
  s.settings.name = 'Sam'; s.settings.spendStart = d(-2, '01');
  s.saveTarget = 95000; s.growth = 5;
  s.extras = [{ id: 'x1', name: 'Tax refund', amount: 120000, month: m(3), done: false }];
  s.settings.lastCheckin = fromDayNum(dayNum(today) - 9);
  return s;
}
