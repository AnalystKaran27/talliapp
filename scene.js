// The goal, drawn as a climb. The trail runs from the starting net worth to the goal amount.
const TRAIL = 'M44 446C112 428 176 448 236 424S306 384 236 364S104 370 140 326S268 316 264 284S180 264 206 232S266 212 256 184S262 156 270 142';
const trees = [[14, 470, 30], [34, 478, 22], [318, 474, 26], [340, 466, 36], [366, 476, 28], [384, 468, 34], [300, 480, 18]];
const stars = [[30, 150, 1.2], [70, 118, 1], [118, 168, 1.4], [152, 132, .9], [196, 118, 1.1], [330, 92, 1.3], [362, 140, 1], [304, 60, .9], [350, 34, 1.1], [20, 204, .9], [92, 208, 1]];

export function scene(segs, sel, now, start, label, esc) {
  const goal = segs.at(-1).amount, at = v => Math.max(0, Math.min(1, (v - start) / (goal - start || 1)));
  return `<svg class="scene" viewBox="0 0 390 484" preserveAspectRatio="xMidYMax slice" role="group" aria-label="Your climb to ${esc(label(goal))}" data-now="${at(now)}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--sky1)"/><stop offset=".55" stop-color="var(--sky2)"/><stop offset=".85" stop-color="var(--sky3)"/></linearGradient>
    <linearGradient id="lit" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--lit1)"/><stop offset="1" stop-color="var(--lit2)"/></linearGradient>
    <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--sh1)"/><stop offset="1" stop-color="var(--sh2)"/></linearGradient>
  </defs>
  <rect width="390" height="484" fill="url(#sky)"/>
  <g class="stars" fill="#fff">${stars.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>
  <circle class="sun" cx="72" cy="228" r="24"/>
  <path fill="var(--far)" d="M0 330L38 286 66 304 112 252 150 292 190 262 240 310 300 254 338 286 390 240V484H0Z"/>
  <path fill="var(--mid)" d="M0 388L46 342 84 360 128 318 180 366 390 330V484H0Z"/>
  <path fill="url(#lit)" d="M-6 484L30 430 74 396 118 338 152 300 180 252 208 220 236 172 270 140 298 178 322 204 352 262 396 312V484Z"/>
  <path fill="url(#shade)" d="M270 140L262 188 286 226 264 280 290 334 262 392 280 440 262 484H396V312L352 262 322 204 298 178Z"/>
  <path fill="var(--snow)" d="M270 140L298 178 310 191 294 188 284 202 272 186 260 204 250 188 238 196 224 192 236 172Z"/>
  <path class="trail rest" d="${TRAIL}"/><path class="trail done" d="${TRAIL}" pathLength="1"/>
  <g fill="var(--tree)"><path d="M0 466C70 446 130 474 200 468S330 452 390 464V484H0Z"/>${trees.map(([x, y, h]) => `<path d="M${x} ${y - h}l${h * .34} ${h}h${-h * .68}Z"/>`).join('')}</g>
  ${segs.map((g, i) => `<g class="stop${g.done ? ' done' : ''}${g.id === sel ? ' sel' : ''}" data-at="${at(g.amount)}" data-side="${i % 2}" data-step="${esc(g.id)}" role="button" tabindex="0" aria-pressed="${g.id === sel}" aria-label="${esc(label(g.amount))}${g.done ? ', reached' : ''}">
    <circle r="24" fill="transparent"/>${i === segs.length - 1
      ? '<path class="pole" d="M0 0V-34"/><path class="flag" d="M0 -34L22 -27 0 -19Z"/>' : '<circle class="pin" r="7"/>' + (g.done ? '<path class="tick" d="M-3 0l2.2 2.4 4-4.6"/>' : '')}
    ${segs.length <= 7 || g.id === sel || i === segs.length - 1 ? `<text>${esc(label(g.amount))}</text>` : ''}</g>`).join('')}
  <g class="me" aria-hidden="true"><circle class="pulse" r="9"/><circle class="core" r="8"/></g></svg>`;
}

// Positions need the real path, so they're set once the drawing is on the page.
export function place(svg, animate) {
  const path = svg.querySelector('.trail.done'), rest = svg.querySelector('.trail.rest'), len = rest.getTotalLength(), pt = f => rest.getPointAtLength(f * len);
  const put = (el, f) => { const p = pt(f); el.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`); return p; };
  for (const g of svg.querySelectorAll('.stop')) {
    const f = +g.dataset.at, p = put(g, f), t = g.querySelector('text'); if (!t) continue;
    const last = f >= 1, left = !last && p.x > 200;
    t.setAttribute('x', last ? -8 : left ? 15 : -15); t.setAttribute('y', last ? -22 : 5); t.setAttribute('text-anchor', last || !left ? 'end' : 'start');
  }
  const me = svg.querySelector('.me'), to = +svg.dataset.now, set = f => { path.style.strokeDasharray = `${f} 1.1`; put(me, f); };
  if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return set(to);
  const t0 = performance.now(), tick = t => { if (!svg.isConnected) return; const k = Math.min(1, (t - t0) / 1100); set(to * (1 - (1 - k) ** 3)); if (k < 1) requestAnimationFrame(tick); };
  set(0); requestAnimationFrame(tick);
}
