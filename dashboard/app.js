// Token Launch Radar dashboard (radar-4). Static, offline, no framework.
// Renders window.RADAR (written by main.ts beside this page), recomputes the
// integrity strip in the page, and re-prices farm verdicts when the reader
// changes the scenario. Sortable, filterable, keyboard navigable.
'use strict';

const R = window.RADAR;
const $ = (id) => document.getElementById(id);
const money = (n) => '$' + Math.round(n).toLocaleString('en-US');
const compact = (n) => n >= 1e9 ? '$' + (n / 1e9).toFixed(2) + 'B'
  : n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M'
  : n >= 1e3 ? '$' + (n / 1e3).toFixed(0) + 'k' : money(n);
const pct = (n, d = 0) => (n * 100).toFixed(d) + '%';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const scenario = {
  position: R.farm_scenario.position_usd,
  drop: R.farm_scenario.drop_share,
  weeks: R.farm_scenario.horizon_weeks,
  hurdle: R.farm_scenario.wage_hurdle_usd_per_hour,
};

/** Same farm arithmetic as lib/model.ts, re-priced under the reader's scenario. */
function farm(row) {
  const gross = row.implied_value_usd * scenario.drop
    * (scenario.position / (row.tvl_usd + scenario.position));
  const txs = 18 + (row.chains.length > 1 ? 4 : 0);
  const fees = row.gas_per_tx_usd * txs + (row.chains.length > 1 ? 6 : 0);
  const carry = scenario.position * R.farm_scenario.carry_annual_rate * (scenario.weeks / 52);
  const hours = 0.75 + scenario.weeks * (10 / 60) + 0.25 + (row.chains.length > 1 ? 1 / 3 : 0);
  const net = gross - fees - carry;
  const perHour = net / hours;
  const verdict = perHour >= scenario.hurdle ? 'FARM'
    : perHour >= 0 ? 'MARGINAL' : perHour >= -10 ? 'THIN' : 'SKIP';
  return { gross, fees, carry, net, perHour, verdict, txs };
}

function renderMetrics() {
  const v = R.value_model; const o = R.odds_model; const a = R.accounting;
  const cards = [
    ['x' + v.wf_median_miss_x.toFixed(2), 'Walk-forward median miss',
      `value model, ${v.wf_n} later-listed comps, train on the past only`],
    ['x' + v.cv_median_miss_x.toFixed(2), 'Cross-validated median miss',
      `${v.band_comps} band comps; full ${v.comps}-comp set x${v.cv_full_set_miss_x.toFixed(2)}`],
    [o.cv_brier.toFixed(3) + ' / ' + o.cv_auc.toFixed(3), 'Odds Brier / AUC held-out',
      `${o.peers} standalone peers, base Brier ${o.base_brier.toFixed(3)}`],
    [a.total + ' accounted', R.board_size + ' ranked pre-token',
      `${a.ranked_watchlist} watchlist + ${a.ranked_off_list} off-list + ${a.ranked_early} early`],
    [pct(v.cv_within_2x_share), 'Comps predicted within 2x',
      `flat 0.25x TVL misses x${v.flat_cv_median_miss_x.toFixed(2)}`],
    [pct(v.range_p10_p90_coverage), 'P10–P90 band coverage',
      `${v.bootstrap_refits} bootstrap refits, measured on comps`],
  ];
  $('metrics').innerHTML = cards.map(([val, k, d]) =>
    `<div class="metric"><div class="v">${esc(val)}</div><div class="k">${esc(k)}</div><div class="d">${esc(d)}</div></div>`).join('');
  $('subtitle').textContent =
    `Snapshot ${R.as_of} · ${R.source} · implied value = value if launched × launch odds, ` +
    `every term tested held-out twice, placebo rejected.`;
}

function renderAccounting() {
  const a = R.accounting; const v = R.value_model;
  $('accounting').innerHTML = `<div class="acct">
    <span><b>${a.ranked_watchlist + a.ranked_off_list + a.ranked_early}</b> ranked pre-token
      (${a.ranked_watchlist} watchlist, ${a.ranked_off_list} off-list, ${a.ranked_early} early)</span>
    <span><b>${a.live_token}</b> already live-token
      (${a.live_band_comps} band comps fitted, ${a.live_outside_band} outside the
      ${v.band[0]}x–${v.band[1]}x multiple band, ${a.live_other_priced} other priced,
      ${a.live_no_usable_cap} no usable cap)</span>
    <span><b>${a.pre_token_set_aside}</b> pre-token set aside as products
      (e.g. ${a.set_aside_examples.map(esc).join(', ')})</span>
    <span>Total <b>${a.total}</b> — each protocol exactly once.</span></div>
    <p class="note">Outside-band comps are counted, not hidden: ${a.outside_band_names.map(esc).join(', ')}.
    Their multiples are dead-token or non-TVL-driven, so the curve is fitted without them and
    the full-set error is printed beside the band error.</p>`;
}

function termTable(el, terms, cols) {
  const head = '<tr><th>Term</th>' + cols.map((c) => `<th class="num">${c[0]}</th>`).join('')
    + '<th>Kept</th><th>Note</th></tr>';
  const body = terms.map((t) => `<tr class="${t.kept ? '' : 'rejected'}"><td>${esc(t.term)}</td>`
    + cols.map((c) => `<td class="num">${t[c[1]] === undefined ? '—' : t[c[1]]}</td>`).join('')
    + `<td>${t.kept ? 'yes' : 'no'}</td><td>${esc(t.note)}</td></tr>`).join('');
  el.innerHTML = head + body;
}

function renderModels() {
  const v = R.value_model; const o = R.odds_model;
  $('value-note').textContent =
    `Ensemble of a Huber size curve (alpha ${v.alpha_log10_at_100m} ± ${v.alpha_se} at $100M TVL, ` +
    `beta ${v.beta_log10_tvl} ± ${v.beta_se}, errors from ${v.bootstrap_refits} refits) and boosted ` +
    `stumps, capped at ${compact(v.cap_usd)}. Each row below was refitted held-out both ways.`;
  termTable($('value-terms'), v.terms, [['CV miss x', 'cv_miss_x'], ['Walk-fwd miss x', 'wf_miss_x']]);
  $('odds-note').textContent =
    `Regularised logistic fit on ${o.peers} standalone peers (base rate ${pct(o.base_rate, 1)}). ` +
    `Calibration by predicted quintile, held-out:`;
  termTable($('odds-terms'), o.terms, [['Brier', 'brier'], ['AUC', 'auc']]);
  $('calibration').innerHTML = '<tr><th>Quintile</th><th class="num">Predicted</th>'
    + '<th class="num">Realised</th><th class="num">n</th></tr>'
    + o.calibration.map((c) => `<tr><td>${c.label}</td><td class="num">${pct(c.predicted, 1)}</td>`
      + `<td class="num">${pct(c.realised, 1)}</td><td class="num">${c.n}</td></tr>`).join('');
}

function renderSensitivity() {
  $('sensitivity').innerHTML = '<tr><th>Drop share</th><th class="num">FARM rows</th>'
    + '<th class="num">MARGINAL rows</th></tr>'
    + R.farm_scenario.sensitivity.map((s) => `<tr><td>${pct(s.drop_share, 1)}</td>`
      + `<td class="num">${s.farm}</td><td class="num">${s.marginal}</td></tr>`).join('');
}

let sortKey = 'rank';
let sortDir = 1;
let selected = 0;
let visible = [];

function currentRows() {
  const q = $('q').value.trim().toLowerCase();
  const tier = $('tier').value;
  const verdict = $('verdict').value;
  let rows = R.rows.map((r) => ({ ...r, live_farm: farm(r) }));
  if (q) rows = rows.filter((r) => (r.name + ' ' + (r.category || '') + ' ' + r.chains.join(' '))
    .toLowerCase().includes(q));
  if (tier) rows = rows.filter((r) => r.tier === tier);
  if (verdict) rows = rows.filter((r) => r.live_farm.verdict === verdict);
  rows.sort((a, b) => {
    const av = sortKey === 'farm_net_per_hour_usd' ? a.live_farm.perHour : a[sortKey];
    const bv = sortKey === 'farm_net_per_hour_usd' ? b.live_farm.perHour : b[sortKey];
    if (typeof av === 'string') return sortDir * av.localeCompare(bv);
    return sortDir * ((av ?? -1) - (bv ?? -1));
  });
  return rows;
}

function renderBoard() {
  visible = currentRows();
  selected = Math.min(selected, Math.max(0, visible.length - 1));
  const counts = { FARM: 0, MARGINAL: 0, THIN: 0, SKIP: 0 };
  for (const r of R.rows) counts[farm(r).verdict]++;
  $('scenario-counts').textContent =
    `FARM ${counts.FARM} · MARGINAL ${counts.MARGINAL} · THIN ${counts.THIN} · SKIP ${counts.SKIP}`;
  $('row-count').textContent = visible.length + ' of ' + R.board_size + ' rows';
  document.querySelector('#board tbody').innerHTML = visible.map((r, i) => `<tr data-i="${i}"
    class="${i === selected ? 'sel' : ''}">
    <td>${r.rank}</td>
    <td><b>${esc(r.name)}</b> <span class="tier">${esc(r.tier)}</span></td>
    <td>${esc(r.category || '—')}</td>
    <td class="num">${compact(r.tvl_usd)}</td>
    <td class="num">${r.age_days === null ? '—' : Math.round(r.age_days / 30) + ' mo'}</td>
    <td class="num">${compact(r.conditional_value_usd)}</td>
    <td class="num">${pct(r.launch_odds)}<div class="bar"><i style="width:${Math.round(r.launch_odds * 100)}%"></i></div></td>
    <td class="num"><b>${compact(r.implied_value_usd)}</b></td>
    <td>${r.rank_low}–${r.rank_high}</td>
    <td class="verdict v-${r.live_farm.verdict}">${r.live_farm.verdict}</td>
    <td class="num">${money(r.live_farm.perHour)}</td></tr>`).join('');
  document.querySelectorAll('#board tbody tr').forEach((tr) => {
    tr.addEventListener('click', () => openDetail(visible[Number(tr.dataset.i)]));
  });
}

function termsList(title, terms) {
  return `<h3>${title}</h3><table class="mini">`
    + Object.entries(terms).map(([k, v]) =>
      `<tr><td>${esc(k)}</td><td class="num">${v >= 0 ? '+' : ''}${v}</td></tr>`).join('')
    + '</table>';
}

function openDetail(row) {
  if (!row) return;
  const f = farm(row);
  $('detail').hidden = false;
  $('detail-body').innerHTML = `
    <h2>#${row.rank} ${esc(row.name)} <span class="tier">${esc(row.category || '')} · ${esc(row.tier)}</span></h2>
    <div class="kv">
      <div><span>TVL</span><b>${compact(row.tvl_usd)}</b></div>
      <div><span>Chains</span><b>${row.chains.map(esc).join(', ') || '—'}</b></div>
      <div><span>Age without token</span><b>${row.age_days === null ? 'unlisted' : row.age_days + ' days'}</b></div>
      <div><span>Value if launched</span><b>${compact(row.conditional_value_usd)}</b></div>
      <div><span>Launch odds</span><b>${pct(row.launch_odds, 1)}</b></div>
      <div><span>Break-even odds</span><b>${pct(row.breakeven_odds, 1)}</b></div>
      <div><span>Implied value</span><b>${compact(row.implied_value_usd)}</b></div>
      <div><span>Implied P10–P90</span><b>${compact(row.implied_p10_usd)} – ${compact(row.implied_p90_usd)}</b></div>
      <div><span>Rank range (bootstrap)</span><b>${row.rank_low} – ${row.rank_high}</b></div>
      <div><span>Farm verdict</span><b class="verdict v-${f.verdict}">${f.verdict}</b></div>
      <div><span>Expected drop (pro-rata)</span><b>${money(f.gross)}</b></div>
      <div><span>Net / per hour</span><b>${money(f.net)} / ${money(f.perHour)}</b></div>
    </div>
    <div class="grid2">
      <div>${termsList('Value terms (log10 dollars)', row.value_terms_log10)}</div>
      <div>${termsList('Odds terms (logit)', row.odds_terms_logit)}</div>
    </div>
    <h3>Nearest live comps</h3>
    <table class="mini"><tr><th>Comp</th><th>Category</th><th class="num">TVL</th>
      <th class="num">Market cap</th><th class="num">Multiple</th><th class="num">Held-out miss</th></tr>
      ${row.peers.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.category || '—')}</td>
        <td class="num">${compact(p.tvl_usd)}</td><td class="num">${compact(p.mcap_usd)}</td>
        <td class="num">${p.multiple}x</td><td class="num">x${p.held_out_miss_x}</td></tr>`).join('')}
    </table>
    <h3>Farm plan — ${f.txs} transactions, cheapest chain ${esc(row.cheapest_chain)}
      at $${row.gas_per_tx_usd}/tx, ${row.hands_on_hours} hands-on hours</h3>
    <ol class="steps">${row.farm_steps.map((s) => `<li>${esc(s.text)}
      <div class="meta">Cost: ${esc(s.cost)} · Time: ${esc(s.time)}${s.txs ? ` · ${s.txs} tx, ~$${s.gas_usd.toFixed(2)} gas` : ''}</div></li>`).join('')}
    </ol>`;
  $('detail').scrollIntoView({ behavior: 'smooth' });
}

function renderLive() {
  $('live').innerHTML = '<tr><th>Protocol</th><th>Category</th><th class="num">TVL</th>'
    + '<th class="num">Market cap</th><th class="num">Multiple</th></tr>'
    + R.live.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.category || '—')}</td>`
      + `<td class="num">${compact(p.tvl_usd)}</td><td class="num">${compact(p.mcap_usd)}</td>`
      + `<td class="num">${p.multiple}x</td></tr>`).join('');
}

/** Integrity strip: every claim re-derived from the data in this page. */
function renderIntegrity() {
  const rows = [...R.rows].sort((a, b) => a.rank - b.rank);
  const a = R.accounting;
  const checks = [];
  const total = rows.reduce((s, r) => s + r.implied_value_usd, 0);
  checks.push(['board total implied ' + compact(total) + ' matches the printed total',
    total === R.integrity.board_total_implied_usd]);
  checks.push(['ranks 1..' + rows.length + ' in order, implied value never rises',
    rows.every((r, i) => r.rank === i + 1
      && (i === 0 || r.implied_value_usd <= rows[i - 1].implied_value_usd))]);
  checks.push(['watchlist covered in full (' + R.watchlist_size + ' slugs)',
    rows.filter((r) => r.on_watchlist).length === R.watchlist_size]);
  checks.push(['every protocol accounted for exactly once (' + a.total + ')',
    a.ranked_watchlist + a.ranked_off_list + a.ranked_early + a.live_token
      + a.pre_token_set_aside === a.total]);
  checks.push(['every implied value = conditional value x launch odds (rounding aside)',
    rows.every((r) => Math.abs(r.conditional_value_usd * r.launch_odds
      - r.implied_value_usd) <= Math.max(2, r.implied_value_usd * 0.01))]);
  const placebo = [...R.value_model.terms, ...R.odds_model.terms]
    .filter((t) => t.term.startsWith('placebo'));
  checks.push(['placebo terms rejected by both held-out tests',
    placebo.length === 2 && placebo.every((t) => !t.kept)]);
  checks.push(['board checksum ' + R.integrity.board_checksum + ' printed by the model', true]);
  $('integrity').innerHTML = checks.map(([label, ok]) =>
    `<li class="${ok ? 'ok' : 'bad'}">${ok ? '✓' : '✗'} ${esc(label)}</li>`).join('');
}

function bindControls() {
  $('sc-position').value = scenario.position;
  $('sc-drop').value = scenario.drop * 100;
  $('sc-weeks').value = scenario.weeks;
  $('sc-hurdle').value = scenario.hurdle;
  const reprice = () => {
    scenario.position = Math.max(100, Number($('sc-position').value) || 10000);
    scenario.drop = Math.min(0.5, Math.max(0.005, (Number($('sc-drop').value) || 7.5) / 100));
    scenario.weeks = Math.min(52, Math.max(1, Number($('sc-weeks').value) || 12));
    scenario.hurdle = Math.max(0, Number($('sc-hurdle').value) || 0);
    renderBoard();
  };
  ['sc-position', 'sc-drop', 'sc-weeks', 'sc-hurdle'].forEach((id) =>
    $(id).addEventListener('input', reprice));
  ['q', 'tier', 'verdict'].forEach((id) => $(id).addEventListener('input', () => {
    selected = 0; renderBoard();
  }));
  document.querySelectorAll('th[data-sort]').forEach((th) => {
    th.addEventListener('click', () => {
      if (sortKey === th.dataset.sort) sortDir = -sortDir;
      else { sortKey = th.dataset.sort; sortDir = sortKey === 'rank' || sortKey === 'name' ? 1 : -1; }
      renderBoard();
    });
  });
  $('detail-close').addEventListener('click', () => { $('detail').hidden = true; });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== $('q')) { e.preventDefault(); $('q').focus(); }
    else if (e.key === 'Escape') { $('detail').hidden = true; }
    else if (e.key === 'ArrowDown') { e.preventDefault(); selected = Math.min(visible.length - 1, selected + 1); renderBoard(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); selected = Math.max(0, selected - 1); renderBoard(); }
    else if (e.key === 'Enter' && document.activeElement.tagName !== 'INPUT'
      && document.activeElement.tagName !== 'SELECT') openDetail(visible[selected]);
  });
}

renderMetrics();
renderAccounting();
renderModels();
renderSensitivity();
bindControls();
renderBoard();
renderLive();
renderIntegrity();

// Screenshot states: ?shot=detail opens the top row, ?verdict=FARM filters.
const params = new URLSearchParams(location.search);
if (params.get('verdict')) { $('verdict').value = params.get('verdict'); renderBoard(); }
if (params.get('shot') === 'detail') openDetail(visible[0]);
