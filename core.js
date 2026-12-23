// Pure logic: no DOM, no storage. All money is integer cents.
// Balances are never stored. They are the sum of the entries, so they can't drift.

export const VERSION = 1;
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
  milestones: [], rules: [], cats: [], spend: {}, saveTarget: 0, growth: 0, extras: [],
  settings: { hide: false, every: 14, lastCheckin: '', lastBackup: '' },
});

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
  s.cats = arr(raw.cats).map(c => ({ id: id(c.id), name: str(c.name) || 'Category', target: pos(c.target) }));
  const cids = new Set(s.cats.map(c => c.id));
  for (const [m, o] of Object.entries(raw.spend || {})) {
    if (!validMonth(m) || !o || typeof o !== 'object') continue;
    s.spend[m] = {};
    for (const [c, v] of Object.entries(o)) if (cids.has(c)) s.spend[m][c] = int(v);
  }
  s.saveTarget = pos(raw.saveTarget);
  s.growth = Math.min(30, Math.max(-30, Number(raw.growth) || 0));
  s.extras = arr(raw.extras).map(x => ({ id: id(x.id), name: str(x.name) || 'One-time money', amount: int(x.amount), month: validMonth(x.month) ? x.month : ym(iso()), done: !!x.done }));
  const t = raw.settings || {};
  s.settings = { hide: !!t.hide, every: Math.min(90, Math.max(1, int(t.every, 14))), lastCheckin: validDate(t.lastCheckin) ? t.lastCheckin : '', lastBackup: validDate(t.lastBackup) ? t.lastBackup : '' };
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

export function series(s, today = iso()) {
  const by = {};
  for (const e of s.entries) by[e.date] = (by[e.date] || 0) + e.parts.reduce((x, p) => x + p.d, 0);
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

export function spending(s, m) {
  const o = s.spend[m] || {};
  const rows = s.cats.map(c => ({ ...c, spent: o[c.id] || 0 }));
  return { rows, spent: rows.reduce((t, r) => t + r.spent, 0), target: rows.reduce((t, r) => t + r.target, 0) };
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
  s.cats = [['Groceries', 32000], ['Dining out', 12000], ['Coffee', 4500], ['Transit', 9000], ['Fun', 10000]].map(([name, target], i) => ({ id: 'c' + i, name, target }));
  s.spend = { [m(-1)]: { c0: 30100, c1: 14300, c2: 4100, c3: 8800, c4: 7600 }, [m(0)]: { c0: 21400, c1: 13150, c2: 2600, c3: 6100, c4: 4000 } };
  s.saveTarget = 95000; s.growth = 5;
  s.extras = [{ id: 'x1', name: 'Tax refund', amount: 120000, month: m(3), done: false }];
  s.settings.lastCheckin = d(-1, '28');
  return s;
}
