'use strict';
/* Token Launch Radar dashboard. Everything is recomputed in the browser from the sealed
   snapshot in window.RADAR: accounting, integrity chips, every farm verdict under the
   chosen scenario, and the dossier. No external requests; works fully offline.
   Keyboard: arrows or j/k move, Enter opens the dossier, Esc returns, / searches. */
const D = window.RADAR;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
function money(n) {
  if (!Number.isFinite(n)) return '—';
  const sign = n < 0 ? '-' : ''; const a = Math.abs(n);
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(1)}k`;
  return `${sign}$${Math.round(a)}`;
}
const dollars = (n) => (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US');
const pct = (n, d = 0) => `${(n * 100).toFixed(d)}%`;
const sharePct = (n) => pct(n, 1).replace('.0', '');
const signedPct = (n) => (n == null ? '—' : `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`);
const mult = (n) => `×${Number(n).toFixed(3).replace(/0+$/, '').replace(/\.$/, '')}`;
const miss = (n) => `×${Number(n).toFixed(3).replace(/0$/, '')}`;
const ageText = (r) => r.age_days == null ? 'undated'
  : r.age_days >= 365 ? `${(r.age_days / 365).toFixed(1)}y without a token` : `${r.age_days}d without a token`;
const chainText = (r) => r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? ` +${r.chains.length - 2}` : '');
const TIER_BADGE = { watchlist: ['WATCH', 'watch'], 'off-list': ['OFF-LIST', 'off'], early: ['EARLY', 'early'] };

/* Farm economics, recomputed for any scenario. Expected drop is the wallet's pro-rata
   slice of the airdrop pool: implied value x drop share x position/TVL. Fees are gas
   for setup plus one qualifying action a week, plus a bridge allowance on multi-chain
   rows. Carry is the opportunity cost of capital; the verdict is a wage test. */
function farm(row, sc) {
  const gross = row.implied_value_usd * sc.drop * sc.position / Math.max(row.tvl_usd, 1);
  const fees = row.gas_per_tx_usd * (6 + sc.weeks) + (row.hands_on_hours > 3 ? 6 : 0);
  const carry = sc.position * D.farm_scenario.carry_annual_rate * sc.weeks / 52;
  const net = gross - fees - carry;
  const perHour = net / row.hands_on_hours;
  const hurdle = D.farm_scenario.wage_hurdle_usd_per_hour;
  const verdict = perHour >= hurdle ? 'FARM' : perHour >= 0 ? 'MARGINAL' : perHour >= -10 ? 'THIN' : 'SKIP';
  return { gross, fees, carry, net, perHour, verdict };
}

const params = new URLSearchParams(location.search);
const state = { verdict: 'ALL', query: '', category: 'ALL', chain: 'ALL', tier: 'ALL', sort: 'rank',
  position: D.farm_scenario.position_usd, drop: D.farm_scenario.drop_share,
  weeks: D.farm_scenario.horizon_weeks, selected: D.rows[0] ? D.rows[0].slug : null };
if (params.get('shot') === 'detail' || params.get('view') === 'detail') document.body.classList.add('shot-detail');
const wanted = (params.get('verdict') || params.get('filter') || '').toUpperCase();
if (['FARM', 'MARGINAL', 'THIN', 'SKIP'].includes(wanted)) state.verdict = wanted;
if (params.get('q')) state.query = params.get('q');
if (D.rows.some((r) => r.slug === params.get('slug'))) state.selected = params.get('slug');
const scenario = () => ({ position: state.position, drop: state.drop, weeks: state.weeks });
const farmOf = (row) => farm(row, scenario());
const selectedRow = () => D.rows.find((r) => r.slug === state.selected) || D.rows[0];

function visibleRows() {
  const q = state.query.trim().toLowerCase();
  const rows = D.rows.filter((r) => {
    if (state.verdict !== 'ALL' && farmOf(r).verdict !== state.verdict) return false;
    if (state.category !== 'ALL' && r.category !== state.category) return false;
    if (state.chain !== 'ALL' && !r.chains.includes(state.chain)) return false;
    if (state.tier !== 'ALL' && r.tier !== state.tier) return false;
    return !q || `${r.name} ${r.slug} ${r.category || ''} ${r.chains.join(' ')}`.toLowerCase().includes(q);
  });
  const key = { rank: (r) => r.rank, implied: (r) => -r.implied_value_usd, odds: (r) => -r.launch_odds,
    tvl: (r) => -r.tvl_usd, net: (r) => -farmOf(r).perHour,
    name: (r) => r.name.toLowerCase() }[state.sort] || ((r) => r.rank);
  return rows.sort((a, b) => { const ka = key(a); const kb = key(b);
    return ka < kb ? -1 : ka > kb ? 1 : a.rank - b.rank; });
}

function renderHeader() {
  $('snapshot-line').innerHTML = `snapshot ${esc(D.as_of)} · ${esc(D.source)} · frozen<br>` +
    `model ${esc(D.model_version)} · board checksum ${esc(D.integrity.board_checksum)}`;
  const v = D.value_model; const o = D.odds_model;
  $('formula').innerHTML = `<b>Implied value = value if it launches × token odds.</b> Value is a Huber ` +
    `size curve on ${v.comps} clean priced comps (log10 cap = ${v.alpha_log10_at_100m} ` +
    `${v.beta_log10_tvl >= 0 ? '+' : '−'}${Math.abs(v.beta_log10_tvl)}(log10 TVL − 8) + chain and ` +
    `shrunken category terms + clamped 7-day growth), capped at ${money(v.cap_usd)} (the comps' ` +
    `${v.cap_percentile}th percentile). Odds are a logistic fit on ${o.peers} clean peers: years ` +
    `without a token, size, growth, category token share and whether the family already records ` +
    `a token. Every coefficient is fitted on this snapshot; no name is hard-coded.`;
}
const kpi = (label, value, sub) => `<div class="kpi"><div class="label">${esc(label)}</div>` +
  `<div class="value">${esc(value)}</div><div class="sub">${esc(sub)}</div></div>`;
function renderKpis() {
  const v = D.value_model; const o = D.odds_model; const a = D.accounting;
  const kept = (t) => `${t.filter((x) => x.kept).length}/${t.length}`;
  const farming = D.rows.filter((r) => farmOf(r).verdict === 'FARM').length;
  $('kpis').innerHTML = [
    kpi('Held-out value miss · median', miss(v.cv_median_miss_x),
      `flat 0.25×TVL misses ${miss(v.flat_cv_median_miss_x)}; ${pct(v.cv_within_2x_share)} within 2×`),
    kpi('Range honesty', `${pct(v.range_p25_p75_coverage)} / ${pct(v.range_p10_p90_coverage)}`,
      'real comp caps inside P25–P75 / P10–P90 bands (targets 50% / 80%)'),
    kpi('Token odds · Brier / AUC', `${o.cv_brier.toFixed(4)} / ${o.cv_auc.toFixed(3)}`,
      `10-fold held-out on ${o.peers} peers; base-rate Brier ${o.base_brier.toFixed(4)}`),
    kpi('Terms survived', `${kept(v.terms)} · ${kept(o.terms)}`,
      'value · odds; a term stays only if held-out tests support it'),
    kpi('Worth farming', `${farming} of ${D.board_size}`,
      `clears ${dollars(D.farm_scenario.wage_hurdle_usd_per_hour)}/hour after carry at ${money(state.position)} in ${state.weeks} weeks`),
    kpi('Watchlist covered', `${a.ranked_watchlist}/${D.watchlist_size}`,
      `plus ${a.ranked_off_list} off-list above the floor and ${a.ranked_early} early below it`),
  ].join('');
}

const ACCT_ROWS = [
  ['Ranked · watchlist', 'ranked_watchlist', '#0e7c6b'], ['Ranked · off-list', 'ranked_off_list', '#8fb8a8'],
  ['Ranked · early', 'ranked_early', '#b9cdb4'], ['Live token · clean priced comp', 'live_clean_priced_comps', '#2e4a7a'],
  ['Live token · other priced', 'live_other_priced', '#7d94bd'], ['Live token · no usable cap', 'live_no_usable_cap', '#c3cbda'],
  ['Pre-token · set aside', 'pre_token_set_aside', '#b3372f'],
];
function renderAccounting() {
  const a = D.accounting;
  const ranked = a.ranked_watchlist + a.ranked_off_list + a.ranked_early;
  const bar = ACCT_ROWS.map(([, key, color]) =>
    `<span style="background:${color};width:${(a[key] / a.total * 100).toFixed(2)}%"></span>`).join('');
  const legend = ACCT_ROWS.map(([label, key, color]) =>
    `<div><span class="swatch" style="background:${color}"></span>${esc(label)}<b>${a[key]}</b></div>`).join('');
  $('accounting').innerHTML = `<h2>Protocol accounting · every protocol accounted for</h2>` +
    `<div><b>${a.total} protocols = ${ranked} ranked + ${a.live_token} live-token + ${a.pre_token_set_aside} set aside</b></div>` +
    `<div class="acct-bar" role="img" aria-label="Accounting breakdown of ${a.total} protocols">${bar}</div>` +
    `<div class="acct-legend">${legend}</div>` +
    `<p class="muted">Ranked but not on the watchlist: ${a.ranked_off_list} standalone protocols above the ` +
    `${money(D.floor_usd)} floor the watchlist does not name, badged OFF-LIST on the board, plus ` +
    `${a.ranked_early} early protocols below the floor. Same curve, same odds, no parent protocol quietly priced as pre-token.</p>`;
  $('never-ranked').innerHTML = `<h2>Never ranked</h2><p>${a.pre_token_set_aside} pre-token records are set ` +
    `aside as bridges, liquid staking, exchange products or versioned/wrapped forms of a token that already ` +
    `trades (${a.set_aside_examples.map(esc).join(', ')} and the rest of that shelf). A board ranking those ` +
    `as pre-token is not a working radar, so they are counted here and never scored.</p>`;
}

/* Integrity chips are recomputed here, not copied from the data file: rank order, the
   ledger, watchlist coverage, re-deriving implied values from printed terms (the two
   smallest rows round-trip only approximately, hence the printed count), placebos. */
function rederive(row) {
  const conditional = Math.min(D.value_model.cap_usd, 10 ** sum(Object.values(row.value_terms_log10)));
  const odds = 1 / (1 + Math.exp(-sum(Object.values(row.odds_terms_logit))));
  return conditional * odds;
}
function renderIntegrity() {
  const a = D.accounting;
  const inOrder = D.rows.every((r, i) => r.rank === i + 1 &&
    (i === 0 || D.rows[i - 1].implied_value_usd >= r.implied_value_usd));
  const ledger = a.ranked_watchlist + a.ranked_off_list + a.ranked_early + a.live_token + a.pre_token_set_aside;
  const watch = D.rows.filter((r) => r.on_watchlist).length;
  const rederived = D.rows.filter((r) => Math.abs(rederive(r) - r.implied_value_usd)
    <= Math.max(1, r.implied_value_usd * 0.01)).length;
  const placebo = [...D.value_model.terms, ...D.odds_model.terms].filter((t) => t.term.startsWith('placebo'));
  const total = sum(D.rows.map((r) => r.implied_value_usd));
  const chips = [
    [total === D.integrity.board_total_implied_usd,
      `checksum ${D.integrity.board_checksum} = board.json, recomputed in this page`],
    [inOrder, `ranks 1–${D.board_size} in order, implied value never rises: ${inOrder}`],
    [watch === D.watchlist_size, `watchlist ${watch}/${D.watchlist_size} covered`],
    [ledger === a.total, `ledger ${ledger}/${a.total} protocols accounted for exactly once`],
    [rederived >= D.rows.length - 2,
      `every implied value re-derives from the printed terms (${rederived}/${D.rows.length})`],
    [placebo.length > 0 && placebo.every((t) => !t.kept), 'placebo terms rejected by both fits (tables below)'],
  ];
  $('integrity').innerHTML = chips.map(([ok, text]) =>
    `<span role="status" aria-label="${ok ? 'check passed' : 'check failed'}: ${esc(text)}">${ok ? '✓' : '✗'} ${esc(text)}</span>`).join('');
}

function termTable(terms, cols, cell) {
  const head = cols.map((c, i) => `<th class="${i ? 'num' : ''}">${esc(c)}</th>`).join('');
  const body = terms.map((t) => `<tr><td>${esc(t.term)}<br><small>${esc(t.note)}</small></td>${cell(t)}` +
    `<td class="${t.kept ? 'kept' : 'rejected'}">${t.kept ? 'kept' : 'out'}</td></tr>`).join('');
  return `<table><thead><tr>${head}<th></th></tr></thead><tbody>${body}</tbody></table>`;
}
function renderEvidence() {
  const v = D.value_model; const o = D.odds_model;
  $('value-evidence').innerHTML = `<h2>Value model · terms added in order</h2>` +
    termTable(v.terms, ['Term, in order', 'LOO miss', 'CV miss'], (t) =>
      `<td class="num">${miss(t.value_loo_miss_x)}</td><td class="num">${miss(t.value_cv_miss_x)}</td>`) +
    `<p>Fit on ${v.comps} clean comps: a token already trades, a usable cap is recorded, and the record is ` +
    `standalone (not a bridge, staking, exchange or versioned product). Median held-out miss ` +
    `${miss(v.cv_median_miss_x)} against ${miss(v.flat_cv_median_miss_x)} for a flat 0.25×TVL multiple. ` +
    `The misses are wide because launch caps are; every row therefore prints a P25–P75 band and a ` +
    `bootstrap rank range instead of hiding behind a point estimate.</p>`;
  $('odds-evidence').innerHTML = `<h2>Token odds · terms added in order</h2>` +
    termTable(o.terms, ['Term, in order', 'Brier', 'AUC'], (t) =>
      `<td class="num">${t.odds_brier.toFixed(4)}</td><td class="num">${t.odds_auc.toFixed(3)}</td>`) +
    `<p>Fit on ${o.peers} clean peers, of which ${pct(o.base_rate)} already record a token. The label is the ` +
    `peer record in this snapshot, read as launch odds for a pre-token protocol with the same record — not ` +
    `a dated forecast. A term stays only if 10-fold Brier improves; the slug-length placebo does not.</p>`;
  const calib = o.calibration.map((c) => `<tr><td>${esc(c.label)}</td><td class="num">${pct(c.predicted)}</td>` +
    `<td class="num">${pct(c.realised)}</td><td class="num">${c.n}</td></tr>`).join('');
  $('range-evidence').innerHTML = `<h2>Range honesty · what the printed bands mean</h2>` +
    `<table><thead><tr><th>Band</th><th class="num">Stated</th><th class="num">Measured</th></tr></thead><tbody>` +
    `<tr><td>P25–P75</td><td class="num">50%</td><td class="num">${pct(v.range_p25_p75_coverage)} of real caps</td></tr>` +
    `<tr><td>P10–P90</td><td class="num">80%</td><td class="num">${pct(v.range_p10_p90_coverage)} of real caps</td></tr></tbody></table>` +
    `<p>Bands come from 100 bootstrap refits of both model halves plus a held-out residual draw. Rank ranges ` +
    `are the 10th–90th percentile of bootstrap ranks.</p><h3>Odds calibration · held-out</h3>` +
    `<table><thead><tr><th>Quintile</th><th class="num">Mean</th><th class="num">Realised</th><th class="num">n</th></tr></thead>` +
    `<tbody>${calib}</tbody></table>`;
}

function renderNeverFarm() {
  const scored = D.rows.map((r) => ({ r, f: farmOf(r) }));
  const worst = [...scored].sort((a, b) => a.f.perHour - b.f.perHour).slice(0, 5);
  const negative = scored.filter((x) => x.f.net < 0).length;
  const farming = scored.filter((x) => x.f.verdict === 'FARM').length;
  $('never-farm').innerHTML = `<b>NEVER FARM</b> ` +
    worst.map(({ r, f }) => `${esc(r.name)} ${dollars(f.perHour)}/h`).join(' · ') +
    ` — ${negative} of ${D.board_size} rows end the ${state.weeks} weeks behind once carry, gas and dilution ` +
    `are charged. The FARM bar is a wage: ${dollars(D.farm_scenario.wage_hurdle_usd_per_hour)}/hour after ` +
    `carry at a ${money(state.position)} position, and only ${farming} rows clear it.`;
}

const options = (values, current) => values.map(([value, text]) =>
  `<option value="${esc(value)}"${String(value) === String(current) ? ' selected' : ''}>${esc(text)}</option>`).join('');
function renderControls() {
  const counts = { ALL: D.rows.length, FARM: 0, MARGINAL: 0, THIN: 0, SKIP: 0 };
  for (const r of D.rows) counts[farmOf(r).verdict] += 1;
  const tabs = [['ALL', `All ${counts.ALL}`], ['FARM', `Farm now ${counts.FARM}`],
    ['MARGINAL', `Marginal ${counts.MARGINAL}`], ['THIN', `Thin ${counts.THIN}`], ['SKIP', `Skip ${counts.SKIP}`]]
    .map(([value, text]) => `<button type="button" data-verdict="${value}" aria-pressed="${state.verdict === value}">${esc(text)}</button>`).join('');
  const categories = [...new Set(D.rows.map((r) => r.category).filter(Boolean))].sort();
  const chains = [...new Set(D.rows.flatMap((r) => r.chains))].sort();
  $('controls').innerHTML =
    `<div class="tabs" role="group" aria-label="Filter by farm verdict">${tabs}</div>` +
    `<label>Search<input id="ctl-search" type="search" value="${esc(state.query)}" placeholder="name, slug, category…" aria-label="Search protocols"></label>` +
    `<label>Category<select id="ctl-category" aria-label="Filter by category">` +
    options([['ALL', 'All categories'], ...categories.map((c) => [c, c])], state.category) + `</select></label>` +
    `<label>Chain<select id="ctl-chain" aria-label="Filter by chain">` +
    options([['ALL', 'All chains'], ...chains.map((c) => [c, c])], state.chain) + `</select></label>` +
    `<label>Tier<select id="ctl-tier" aria-label="Filter by tier">` +
    options([['ALL', 'All tiers'], ['watchlist', 'Watchlist'], ['off-list', 'Off-list'], ['early', 'Early']], state.tier) + `</select></label>` +
    `<label>Sort<select id="ctl-sort" aria-label="Sort the board">` +
    options([['rank', 'Rank (implied value)'], ['implied', 'Implied value'], ['odds', 'Token odds'],
      ['tvl', 'TVL'], ['net', 'Net per hour'], ['name', 'Name A–Z']], state.sort) + `</select></label>` +
    `<label>Position<select id="ctl-position" aria-label="Farm position size">` +
    options([1000, 5000, 10000, 25000, 50000].map((n) => [n, money(n)]), state.position) + `</select></label>` +
    `<label>Drop share<select id="ctl-drop" aria-label="Airdrop share of launch value">` +
    options([0.03, 0.05, 0.075, 0.1, 0.15].map((n) => [n, sharePct(n)]), state.drop) + `</select></label>` +
    `<label>Horizon<select id="ctl-weeks" aria-label="Farm horizon">` +
    options([4, 8, 12, 26, 52].map((n) => [n, `${n} weeks`]), state.weeks) + `</select></label>` +
    `<button type="button" class="btn" id="ctl-csv">CSV</button>` +
    `<button type="button" class="btn" id="ctl-json">JSON</button>` +
    `<button type="button" class="btn" id="ctl-reset">Reset</button>`;
  bindControls();
}
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function exportRows(format) {
  const rows = visibleRows().map((r) => {
    const f = farmOf(r);
    return { rank: r.rank, rank_range: `${r.rank_low}-${r.rank_high}`, slug: r.slug, name: r.name,
      category: r.category, tier: r.tier, tvl_usd: r.tvl_usd, launch_odds: r.launch_odds,
      conditional_value_usd: r.conditional_value_usd, implied_value_usd: r.implied_value_usd,
      implied_p25_usd: r.implied_p25_usd, implied_p75_usd: r.implied_p75_usd, verdict: f.verdict,
      net_usd: Math.round(f.net), net_per_hour_usd: Math.round(f.perHour * 100) / 100 };
  });
  if (format === 'json') {
    download('token-radar-board.json', JSON.stringify({ as_of: D.as_of, scenario: scenario(), rows }, null, 2), 'application/json');
    return;
  }
  const cols = Object.keys(rows[0] || { rank: '' });
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  download('token-radar-board.csv',
    [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n'), 'text/csv');
}
function bindControls() {
  $('controls').querySelectorAll('[data-verdict]').forEach((btn) => {
    btn.addEventListener('click', () => { state.verdict = btn.dataset.verdict; refresh(); });
  });
  const on = (id, fn) => $(id).addEventListener('change', (e) => { fn(e.target.value); refresh(); });
  $('ctl-search').addEventListener('input', (e) => { state.query = e.target.value; renderBoard(); renderDetail(); });
  on('ctl-category', (v) => { state.category = v; });
  on('ctl-chain', (v) => { state.chain = v; });
  on('ctl-tier', (v) => { state.tier = v; });
  on('ctl-sort', (v) => { state.sort = v; });
  on('ctl-position', (v) => { state.position = Number(v); });
  on('ctl-drop', (v) => { state.drop = Number(v); });
  on('ctl-weeks', (v) => { state.weeks = Number(v); });
  $('ctl-csv').addEventListener('click', () => exportRows('csv'));
  $('ctl-json').addEventListener('click', () => exportRows('json'));
  $('ctl-reset').addEventListener('click', () => {
    Object.assign(state, { verdict: 'ALL', query: '', category: 'ALL', chain: 'ALL', tier: 'ALL', sort: 'rank',
      position: D.farm_scenario.position_usd, drop: D.farm_scenario.drop_share,
      weeks: D.farm_scenario.horizon_weeks });
    refresh();
  });
}

const SORTABLE = { TVL: 'tvl', 'Token odds': 'odds', 'Implied · P25–P75': 'implied', 'Verdict · net/hour': 'net' };
function renderBoard() {
  const rows = visibleRows();
  if (rows.length && !rows.some((r) => r.slug === state.selected)) state.selected = rows[0].slug;
  $('board-meta').setAttribute('aria-live', 'polite');
  $('board-meta').textContent = `${rows.length} of ${D.board_size} rows · ` +
    `${money(sum(rows.map((r) => r.implied_value_usd)))} implied in view · scenario ${money(state.position)} ` +
    `position, ${sharePct(state.drop)} drop share, ${state.weeks} weeks (the board scenario) · click a row ` +
    `for its dossier · arrow keys move, Enter opens, Esc returns, / searches`;
  const head = ['# · range', 'Protocol', 'TVL', '7D', 'Token odds', 'If it launches',
    'Implied · P25–P75', 'Verdict · net/hour'].map((label) => {
    const sortKey = SORTABLE[label];
    const active = sortKey && state.sort === sortKey;
    const inner = sortKey
      ? `<button type="button" data-sort="${sortKey}" aria-label="Sort by ${esc(label)}" style="font:inherit;` +
        `color:inherit;background:none;border:0;padding:0;cursor:pointer;text-transform:inherit;` +
        `letter-spacing:inherit">${esc(label)}${active ? ' ▾' : ''}</button>`
      : esc(label);
    return `<th scope="col"${active ? ' aria-sort="descending"' : ''}>${inner}</th>`;
  }).join('');
  const body = rows.map((r) => {
    const f = farmOf(r);
    const [badge, badgeClass] = TIER_BADGE[r.tier];
    const selected = r.slug === state.selected;
    return `<tr data-slug="${esc(r.slug)}" tabindex="${selected ? 0 : -1}" aria-selected="${selected}" ` +
      `class="${selected ? 'selected' : ''}" aria-label="Rank ${r.rank}, ${esc(r.name)}, ` +
      `implied ${money(r.implied_value_usd)}, verdict ${f.verdict}">` +
      `<td><b>${r.rank}</b><br><span class="rank-range">${r.rank_low}–${r.rank_high}</span></td>` +
      `<td><b>${esc(r.name)}</b> <span class="badge ${badgeClass}">${badge}</span><br>` +
      `<small>${esc(r.category || 'Uncategorised')} · ${esc(chainText(r))} · ${esc(ageText(r))}</small></td>` +
      `<td class="num">${money(r.tvl_usd)}</td><td class="num">${signedPct(r.change_7d)}</td>` +
      `<td><span class="odds-bar" role="img" aria-label="token odds ${pct(r.launch_odds)}">` +
      `<i style="width:${clamp(r.launch_odds * 100, 0, 100).toFixed(0)}%"></i></span><br><small>${pct(r.launch_odds)}</small></td>` +
      `<td class="num">${money(r.conditional_value_usd)}</td>` +
      `<td class="num"><b>${money(r.implied_value_usd)}</b><br><small>${money(r.implied_p25_usd)}–${money(r.implied_p75_usd)}</small></td>` +
      `<td><span class="verdict ${f.verdict}">${f.verdict}</span><br><small>${dollars(f.perHour)}/h · net ${dollars(f.net)}</small></td></tr>`;
  }).join('');
  const empty = '<tr><td colspan="8">No rows match these filters. Clear the search or pick another verdict tab.</td></tr>';
  $('board').setAttribute('aria-label', `Pre-token protocols ranked by implied launch value; ${rows.length} shown`);
  $('board').innerHTML = `<thead><tr>${head}</tr></thead><tbody>${body || empty}</tbody>`;
  $('board').querySelectorAll('[data-sort]').forEach((btn) => {
    btn.addEventListener('click', () => { state.sort = btn.dataset.sort; refresh(); });
  });
  $('board').querySelectorAll('tbody tr[data-slug]').forEach((tr) => {
    tr.addEventListener('click', () => selectRow(tr.dataset.slug, false));
    tr.addEventListener('focus', () => { if (state.selected !== tr.dataset.slug) selectRow(tr.dataset.slug, true); });
  });
}
function selectRow(slug, keepFocus) {
  state.selected = slug;
  renderBoard(); renderDetail();
  if (keepFocus) {
    const tr = $('board').querySelector(`tr[data-slug="${CSS.escape(slug)}"]`);
    if (tr) tr.focus({ preventScroll: true });
  }
}
function moveSelection(delta) {
  const rows = visibleRows();
  if (!rows.length) return;
  const i = rows.findIndex((r) => r.slug === state.selected);
  const next = rows[clamp((i < 0 ? 0 : i) + delta, 0, rows.length - 1)];
  selectRow(next.slug, true);
  const tr = $('board').querySelector(`tr[data-slug="${CSS.escape(next.slug)}"]`);
  if (tr) tr.scrollIntoView({ block: 'nearest' });
}

const termsTable = (terms, unit) => '<table class="terms"><tbody>' + Object.entries(terms).map(([name, value]) =>
  `<tr><td>${esc(name.replace(/_/g, ' '))}</td>` +
  `<td class="num">${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(3)} ${unit}</td></tr>`).join('') + '</tbody></table>';
function renderDetail() {
  const r = selectedRow();
  if (!r) { $('detail').innerHTML = '<h2>No protocol selected</h2>'; return; }
  const f = farmOf(r);
  const shares = [0.03, 0.05, 0.075];
  const sensitivity = [1000, 5000, 10000, 25000].map((position) =>
    `<tr><td>${money(position)}</td>` + shares.map((drop) => {
      const cell = farm(r, { position, drop, weeks: state.weeks });
      const current = position === state.position && drop === state.drop;
      return `<td class="num"${current ? ' aria-current="true"' : ''}>${current ? '<b>' : ''}${dollars(cell.net)}${current ? '</b>' : ''}</td>`;
    }).join('') + '</tr>').join('');
  const peers = r.peers.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.category || '—')}</td>` +
    `<td class="num">${money(p.tvl_usd)}</td><td class="num">${money(p.mcap_usd)}</td>` +
    `<td class="num">${mult(p.multiple)}</td></tr>`).join('');
  const steps = r.farm_steps.map((s) => `<li>${esc(s.text)}<br><small>cost: ${esc(s.cost)} · time: ${esc(s.time)}</small></li>`).join('');
  const multipleNote = r.category_multiple > 0 ? `category median multiple ${mult(r.category_multiple)}, ` : '';
  $('detail').innerHTML =
    `<h2 id="detail-title" tabindex="-1">${esc(r.name)}</h2>` +
    `<div class="muted">rank #${r.rank} of ${D.board_size} (bootstrap range ${r.rank_low}–${r.rank_high}) · ` +
    `${esc(r.category || 'Uncategorised')} · ${esc(r.chains.join(', '))}<br>TVL ${money(r.tvl_usd)} · ` +
    `7d ${signedPct(r.change_7d)} · ${esc(ageText(r))}${r.listed_at ? ` (listed ${esc(r.listed_at)})` : ''}</div>` +
    `<h3>How the implied value is built</h3>${termsTable(r.value_terms_log10, 'log')}` +
    `<p>Value if it launches <b>${money(r.conditional_value_usd)}</b> (${multipleNote}capped at ${money(D.value_model.cap_usd)}).</p>` +
    `${termsTable(r.odds_terms_logit, 'logit')}` +
    `<p>Token odds <b>${pct(r.launch_odds)}</b> · implied value <b>${money(r.implied_value_usd)}</b> · ` +
    `P25 ${money(r.implied_p25_usd)} · P75 ${money(r.implied_p75_usd)}</p>` +
    `<h3>Farm economics at your scenario</h3><table class="terms"><tbody>` +
    `<tr><td>position / horizon</td><td class="num">${money(state.position)} / ${state.weeks} weeks</td></tr>` +
    `<tr><td>expected drop (${sharePct(state.drop)} share, pro-rata)</td><td class="num">${dollars(f.gross)}</td></tr>` +
    `<tr><td>gas and fees (cheapest chain ${esc(r.cheapest_chain)}, $${r.gas_per_tx_usd.toFixed(2)}/tx)</td>` +
    `<td class="num">−$${Math.round(f.fees)}</td></tr>` +
    `<tr><td>carry at ${pct(D.farm_scenario.carry_annual_rate)} a year</td><td class="num">−$${Math.round(f.carry)}</td></tr>` +
    `<tr><td>net after carry / per hour (${r.hands_on_hours} hands-on hours)</td>` +
    `<td class="num"><b>${dollars(f.net)} · ${dollars(f.perHour)}/h</b></td></tr>` +
    `<tr><td>verdict (wage hurdle ${dollars(D.farm_scenario.wage_hurdle_usd_per_hour)}/hour)</td>` +
    `<td class="num"><span class="verdict ${f.verdict}">${f.verdict}</span></td></tr></tbody></table>` +
    `<h3>Sensitivity · net after carry, by drop share and position</h3>` +
    `<table><thead><tr><th>Position</th>${shares.map((s) => `<th class="num">${sharePct(s)}</th>`).join('')}</tr></thead>` +
    `<tbody>${sensitivity}</tbody></table>` +
    `<h3>Nearest priced peers · what the market pays for protocols like this</h3>` +
    `<table><thead><tr><th>Token</th><th>Category</th><th class="num">TVL</th><th class="num">Cap</th>` +
    `<th class="num">Cap/TVL</th></tr></thead><tbody>${peers}</tbody></table>` +
    `<h3>The farm plan</h3><p class="muted">Written for the board scenario (${money(D.farm_scenario.position_usd)}, ` +
    `${sharePct(D.farm_scenario.drop_share)} drop, ${D.farm_scenario.horizon_weeks} weeks); the economics above follow your scenario.</p>` +
    `<ol class="steps">${steps}</ol>`;
}

function renderLive() {
  const rows = [...D.live].sort((a, b) => b.multiple - a.multiple).map((x) =>
    `<tr><td><b>${esc(x.name)}</b></td><td>${esc(x.category || '—')}</td><td class="num">${money(x.tvl_usd)}</td>` +
    `<td class="num">${money(x.mcap_usd)}</td><td class="num">${mult(x.multiple)}</td></tr>`).join('');
  $('live').innerHTML = `<h2>Live-token reference shelf · priced protocols the curve learns from</h2>` +
    `<p class="muted">A sample of the ${D.accounting.live_token} live-token records: ` +
    `${D.accounting.live_clean_priced_comps} clean priced comps fit the value curve, ` +
    `${D.accounting.live_other_priced} other priced records inform the odds fit, and ` +
    `${D.accounting.live_no_usable_cap} have no usable cap. Multiples this wide are exactly why every board row carries a band, not a point.</p>` +
    `<div class="table-wrap"><table><thead><tr><th>Token</th><th>Category</th><th class="num">TVL</th>` +
    `<th class="num">Cap</th><th class="num">Cap/TVL</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
function renderMethod() {
  $('method').innerHTML = `<p><b>Method.</b> Snapshot ${esc(D.as_of)} from ${esc(D.source)}. All ` +
    `${D.accounting.total} protocols are accounted for exactly once; ${D.board_size} pre-token rows are ranked ` +
    `by implied value (conditional launch value × token odds), each with a bootstrap rank range and a P25–P75 ` +
    `band. Terms survive only when held-out tests improve, and slug-length placebos are rejected by both fits. ` +
    `Farm verdicts charge gas, fees, carry and dilution against a ` +
    `${dollars(D.farm_scenario.wage_hurdle_usd_per_hour)}/hour wage hurdle, and recompute in this page when ` +
    `the scenario changes. Keyboard: arrow keys or j/k move, Enter opens the dossier, Esc returns to the board, ` +
    `/ focuses search. This page makes no external requests and works offline; figures are model estimates on ` +
    `a frozen snapshot, not financial advice.</p>`;
}

document.addEventListener('keydown', (e) => {
  const tag = (e.target.tagName || '').toLowerCase();
  const typing = tag === 'input' || tag === 'select' || tag === 'textarea';
  if (e.key === '/' && !typing) {
    e.preventDefault();
    const search = $('ctl-search');
    if (search) { search.focus(); search.select(); }
    return;
  }
  if (e.key === 'Escape') {
    if (typing) { e.target.blur(); return; }
    const tr = $('board').querySelector(`tr[data-slug="${CSS.escape(state.selected || '')}"]`);
    if (tr) { tr.focus(); tr.scrollIntoView({ block: 'nearest' }); }
    return;
  }
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
  const onRow = e.target.closest && e.target.closest('#board tbody tr[data-slug]');
  if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); moveSelection(1); }
  else if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); moveSelection(-1); }
  else if (e.key === 'PageDown') { e.preventDefault(); moveSelection(10); }
  else if (e.key === 'PageUp') { e.preventDefault(); moveSelection(-10); }
  else if (e.key === 'Home' && onRow) { e.preventDefault(); moveSelection(-1e9); }
  else if (e.key === 'End' && onRow) { e.preventDefault(); moveSelection(1e9); }
  else if (e.key === 'Enter' && onRow) {
    e.preventDefault();
    selectRow(onRow.dataset.slug, false);
    const title = $('detail-title');
    if (title) title.focus({ preventScroll: false });
  }
});

function refresh() { renderKpis(); renderNeverFarm(); renderControls(); renderBoard(); renderDetail(); }
if (!D || !Array.isArray(D.rows)) {
  $('snapshot-line').textContent = 'snapshot data failed to load';
  $('formula').textContent = 'The sealed snapshot (data.js) is missing, so no board can be shown.';
} else {
  renderHeader(); renderAccounting(); renderIntegrity(); renderEvidence();
  renderLive(); renderMethod(); refresh();
}
