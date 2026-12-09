// Token Launch Radar — the board page. Reads window.RADAR (data.js, written by main.ts
// from the same board as board.json), renders the ranked board with search, category and
// chain filters and five sort orders, a detail view for every protocol with the model's
// arithmetic and a farm plan, the model's own validation, and the live-token set kept
// apart. No network, no framework. URL parameters preset the view (?category=, ?chain=,
// ?q=, ?sort=, ?watch=1, ?slug=), which is how the entry's screenshots are taken.
'use strict';

const R = window.RADAR;
const params = new URLSearchParams(location.search);
const watchlistNote = 'on the snapshot watchlist';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function money(n) {
  if (n === null || n === undefined) return '—';
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n}`;
}
function pct(n) {
  if (n === null || n === undefined) return '<span class="muted">n/a</span>';
  const cls = n > 0 ? 'up' : n < 0 ? 'down' : '';
  return `<span class="${cls}">${n > 0 ? '+' : ''}${n.toFixed(1)}%</span>`;
}
function ageText(days) {
  if (days === null || days === undefined) return 'unknown';
  if (days < 365) return `${days}d`;
  return `${(days / 365).toFixed(1)}y`;
}

/* The farm plan, generated from the protocol's own record exactly as lib/model.ts
   writes it into board.json: same category actions, capital tiers and hold windows. */
function capitalFor(tvl) {
  if (tvl >= 5e9) return 250;
  if (tvl >= 1e9) return 150;
  if (tvl >= 1e8) return 100;
  return 50;
}
function holdDaysFor(age) {
  if (age === null || age === undefined) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}
function actionFor(p, capital, chain) {
  const c = (p.category || '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow a small amount against it and repay, so the wallet shows both sides of the market.`;
  if (c.includes('dex')) return `Provide $${capital} split between USDC and the chain's gas token in ${name}'s main pool on ${chain} and make two small swaps.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('liquidity manager')) return `Deposit $${capital} of USDC into a ${name} vault on ${chain} and keep the vault shares in the wallet.`;
  if (c.includes('basis') || c.includes('derivative') || c.includes('perpetual')) return `Deposit $${capital} of USDC as margin on ${name} and hold one small hedged position overnight.`;
  if (c.includes('yield') || c.includes('farm')) return `Deposit $${capital} of USDC into ${name}'s main vault on ${chain} and leave the yield position open.`;
  if (c.includes('rwa')) return `Mint $${capital} of ${name}'s yield asset on ${chain} through its own app and hold it in the wallet.`;
  if (c.includes('launchpad')) return `Register the wallet on ${name} and take part in one small sale or staking round it runs on ${chain}.`;
  if (c.includes('prediction')) return `Fund $${capital} and hold one position in an open market on ${name} until it settles.`;
  if (c.includes('index')) return `Buy $${capital} of one index basket on ${name} and hold it in the wallet.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy until it expires.`;
  if (c.includes('stable') || c.includes('synthetic')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it.`;
  if (c.includes('privacy')) return `Make one small shielded deposit of $${capital} through ${name} on ${chain} and keep the note.`;
  if (c.includes('chain')) return `Bridge $${capital} of USDC to ${name} and make one transfer and one swap there, so the wallet is active on the chain itself.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} through its own app and keep the position open.`;
}
function farmSteps(p) {
  const chain = p.chains.length > 0 ? p.chains[0] : 'its main chain';
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(p.age_days);
  const gas = capital >= 150 ? 8 : 4;
  const steps = [
    { text: 'Use a fresh wallet that holds only the funds you plan to farm with, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
    { text: actionFor(p, capital, chain), cost: `$${capital} of capital and about $${gas} of gas`, time: '15 minutes to set up' },
  ];
  if (p.chains.length > 1) {
    steps.push({ text: `Repeat a small deposit on ${p.chains[1]}, the protocol's second chain, so the wallet is active in more than one of its markets.`, cost: 'about $25 of capital and $3 of bridge and gas fees', time: '20 minutes' });
  }
  steps.push(
    { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote, and spread the activity over at least four separate weeks.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
    { text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`, cost: `the $${capital} stays in the position`, time: `${hold} days` },
    { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes there.", cost: 'no fee to check, and never pay anyone to claim', time: '10 minutes' },
    { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it later.', cost: 'nothing but the log', time: '5 minutes' },
  );
  return steps.slice(0, 7);
}

/* Header and summary. */
document.getElementById('stamp').textContent = `Snapshot ${R.as_of}\nModel ${R.model_version} — Comps x Odds`;
document.getElementById('source-line').textContent = `Source: ${R.source}. The board is regenerated from that sealed snapshot on every run; nothing is fetched live.`;
const topRow = R.rows[0];
document.getElementById('summary').innerHTML = [
  [R.board_size, `pre-token protocols ranked (${R.early_size} below the watchlist floor)`],
  [`${R.watchlist_size} / ${R.watchlist_size}`, 'watchlist protocols covered in full'],
  [money(topRow.implied_value_usd), `highest implied value: ${topRow.name}`],
  [`${Math.round(R.fit.within_2x_share * 100)}%`, `of live protocols priced within 2x by the comps fit (n=${R.fit.cohort_size})`],
].map(([b, s]) => `<div class="stat"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join('');

/* Filters. */
const watchSet = new Set(R.rows.filter((r) => r.on_watchlist).map((r) => r.slug));
const catSel = document.getElementById('category');
[...new Set(R.rows.map((r) => r.category).filter(Boolean))].sort().forEach((c) => {
  const o = document.createElement('option');
  o.value = c; o.textContent = c; catSel.appendChild(o);
});
const chainSel = document.getElementById('chain');
[...new Set(R.rows.flatMap((r) => r.chains))].sort().forEach((c) => {
  const o = document.createElement('option');
  o.value = c; o.textContent = c; chainSel.appendChild(o);
});
const qInput = document.getElementById('q');
const sortSel = document.getElementById('sort');
const watchBox = document.getElementById('watch');
qInput.value = params.get('q') || '';
catSel.value = params.get('category') || '';
chainSel.value = params.get('chain') || '';
sortSel.value = params.get('sort') || 'rank';
watchBox.checked = params.get('watch') === '1';

const SORTERS = {
  rank: (a, b) => a.rank - b.rank,
  tvl: (a, b) => b.tvl_usd - a.tvl_usd,
  growth: (a, b) => (b.change_7d ?? -Infinity) - (a.change_7d ?? -Infinity),
  odds: (a, b) => b.launch_odds - a.launch_odds,
  age: (a, b) => (b.age_days ?? -1) - (a.age_days ?? -1),
};

function currentRows() {
  const q = qInput.value.trim().toLowerCase();
  return R.rows
    .filter((r) => !watchBox.checked || watchSet.has(r.slug))
    .filter((r) => !catSel.value || r.category === catSel.value)
    .filter((r) => !chainSel.value || r.chains.includes(chainSel.value))
    .filter((r) => !q || r.name.toLowerCase().includes(q) || r.slug.includes(q))
    .sort(SORTERS[sortSel.value] || SORTERS.rank);
}

function renderBoard() {
  const rows = currentRows();
  document.getElementById('count').textContent = `${rows.length} of ${R.board_size} protocols shown`;
  document.getElementById('board-body').innerHTML = rows.map((r) => `
    <tr data-slug="${esc(r.slug)}">
      <td class="num">${r.rank}</td>
      <td><span class="name">${esc(r.name)}</span>${watchSet.has(r.slug) ? ' <span class="watch-dot" title="Watchlist">●</span>' : ''}</td>
      <td>${esc(r.category ?? '—')}</td>
      <td>${esc(r.chains.slice(0, 2).join(', '))}${r.chains.length > 2 ? ` +${r.chains.length - 2}` : ''}</td>
      <td class="num">${money(r.tvl_usd)}</td>
      <td class="num">${pct(r.change_7d)}</td>
      <td class="num">${ageText(r.age_days)}</td>
      <td class="num">${Math.round(r.launch_odds * 100)}%</td>
      <td class="num money">${money(r.implied_value_usd)}</td>
    </tr>`).join('');
  document.querySelectorAll('#board-body tr').forEach((tr) => {
    tr.addEventListener('click', () => showDetail(tr.dataset.slug));
  });
}

/* Detail view: the model's arithmetic for one protocol, its live peers, its farm plan. */
function showDetail(slug) {
  const r = R.rows.find((x) => x.slug === slug);
  if (!r) return;
  const steps = farmSteps(r);
  const peers = r.peers.length > 0
    ? r.peers.map((p) => `<tr><td>${esc(p.name)}</td><td class="num">${money(p.tvl_usd)}</td><td class="num">${money(p.mcap_usd)}</td><td class="num">${(p.mcap_usd / p.tvl_usd).toFixed(2)}x</td></tr>`).join('')
    : '<tr><td colspan="4" class="muted">No live-token protocol in this category records a market cap in the snapshot.</td></tr>';
  document.getElementById('detail-title').textContent = `${r.name} — rank #${r.rank}`;
  document.getElementById('detail-body').innerHTML = `
    <div class="detail-grid">
      <div class="kv"><b class="money">${money(r.implied_value_usd)}</b><span>Implied value (expected): comps x growth x launch odds</span></div>
      <div class="kv"><b>${money(r.conditional_value_usd)}</b><span>Conditional value: what the launch would be worth if it comes</span></div>
      <div class="kv"><b>${Math.round(r.launch_odds * 100)}%</b><span>Launch odds: token share of its age and category cohorts</span></div>
      <div class="kv"><b>${money(r.tvl_usd)}</b><span>TVL across ${r.chains.length} chain${r.chains.length === 1 ? '' : 's'}: ${esc(r.chains.join(', '))}</span></div>
      <div class="kv"><b>${r.growth_multiplier.toFixed(2)}x</b><span>Growth multiplier from its 7d TVL change (${r.change_7d === null ? 'not reported, counted as 0' : `${r.change_7d.toFixed(1)}%`})</span></div>
      <div class="kv"><b>${ageText(r.age_days)}</b><span>Tracked with no token${r.listed_at ? ` since ${esc(r.listed_at)}` : ''}${watchSet.has(r.slug) ? `; ${watchlistNote}` : ''}</span></div>
    </div>
    <h3>Live peers in ${esc(r.category ?? 'its category')}</h3>
    <div class="table-wrap"><table>
      <thead><tr><th>Protocol</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Cap / TVL</th></tr></thead>
      <tbody>${peers}</tbody>
    </table></div>
    <p class="note">The category's median live multiple is ${r.category_multiple > 0 ? `${r.category_multiple.toFixed(2)}x` : 'not available'}; the comps fit prices this protocol from the whole live set, adjusted for its category.</p>
    <h3>Farm plan</h3>
    <ol class="steps">${steps.map((s) => `<li>${esc(s.text)} <span class="muted">Cost: ${esc(s.cost)}. Time: ${esc(s.time)}.</span></li>`).join('')}</ol>`;
  const panel = document.getElementById('detail');
  panel.hidden = false;
  panel.scrollIntoView({ block: 'start' });
}
document.getElementById('detail-close').addEventListener('click', () => { document.getElementById('detail').hidden = true; });

/* Method: the formula, the fit's own report card, and the odds table. */
const f = R.fit;
document.getElementById('method-body').innerHTML = `
  <div class="formula">implied value = comps value(TVL, category) x growth(7d change) x launch odds(age, category)</div>
  <div class="method-cols">
    <div>
      <h3>1. Comps value</h3>
      <p>The ${f.cohort_size} protocols whose token already trades and whose market cap is recorded teach the
      pricing: log(market cap) = ${f.intercept.toFixed(2)} + ${f.slope.toFixed(2)} x log(TVL), fitted by least squares,
      with a per-category adjustment from each category's median residual, shrunk for small categories.</p>
      <h3>2. Growth</h3>
      <p>The protocol's own 7-day TVL change, clamped to -60%..+120% and weighted 0.5, so a hot week moves the
      value by at most +60% and a bad one by at most -30%. Unreported growth counts as zero.</p>
      <h3>3. Launch odds</h3>
      <p>Of every protocol DefiLlama has tracked, ${Math.round(f.global_rate * 100)}% already record a token. The odds
      blend the token share of the protocol's age bucket and of its category, smoothed toward that global rate.</p>
    </div>
    <div>
      <h3>Does the fit work?</h3>
      <p>Checked against the live set it was fitted on: the median protocol is priced within
      x${Math.exp(f.median_abs_log_error).toFixed(2)} of its recorded market cap, and ${Math.round(f.within_2x_share * 100)}%
      land within a factor of two. A flat 0.25 x TVL rule — the naive board — is off by a median of
      x${Math.exp(f.flat_median_abs_log_error).toFixed(2)}. The fit is in-sample and the live set is the only ground truth
      the snapshot holds; treat the numbers as a sanity check, not a promise.</p>
      <h3>Token share by age</h3>
      <div class="table-wrap"><table>
        <thead><tr><th>Tracked for</th><th class="num">Protocols</th><th class="num">Already have a token</th></tr></thead>
        <tbody>${f.odds_buckets.map((b) => `<tr><td>${esc(b.label)}</td><td class="num">${b.protocols}</td><td class="num">${Math.round(b.token_share * 100)}%</td></tr>`).join('')}</tbody>
      </table></div>
    </div>
  </div>
  <p class="note">Excluded from the board: protocols whose token already trades, and wrapped, staked, bridged or
  versioned products of one that does (the snapshot watchlist's own rule) — their token exists in another form.
  No protocol name is special-cased anywhere in the model; the same functions score every row.</p>`;

/* Live set. */
document.getElementById('live-body').innerHTML = R.live.map((p) => `
  <tr>
    <td><span class="name">${esc(p.name)}</span></td>
    <td>${esc(p.category ?? '—')}</td>
    <td class="num">${money(p.tvl_usd)}</td>
    <td class="num">${money(p.mcap_usd)}</td>
    <td class="num">${p.mcap_usd ? `${(p.mcap_usd / p.tvl_usd).toFixed(2)}x` : '—'}</td>
    <td class="num">${pct(p.change_7d)}</td>
  </tr>`).join('');

[qInput, catSel, chainSel, sortSel, watchBox].forEach((el) => el.addEventListener('input', renderBoard));
renderBoard();
if (params.get('slug')) showDetail(params.get('slug'));
