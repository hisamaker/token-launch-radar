// Token Launch Radar — model "radar-2" (Comps x Odds).
//
// One sealed DefiLlama snapshot in, one ranked board out. Every figure on the board is
// derived from the snapshot's own records, in three steps, with no protocol name ever
// special-cased:
//
//   1. Comps value. Protocols whose token already trades (a market cap is recorded) teach
//      the market's pricing: an ordinary least-squares fit of log(market cap) on
//      log(TVL), plus a per-category adjustment (the category's median residual,
//      shrunk toward zero for small categories). A pre-token protocol's comps value is
//      what that fitted market would pay for its TVL in its category.
//   2. Growth. The protocol's own 7-day TVL change, clamped, moves the value by up to
//      -30% / +60% (weight 0.5), exactly as the figure is stated on the board.
//   3. Launch odds. Of the protocols DefiLlama has tracked for as long as this one, in
//      the same line of business, the share that already record a token. The headline
//      implied value is the expected value: comps value x growth x launch odds. The
//      detail view also shows the conditional value (comps x growth) so a reader can
//      see what the token would be worth if the launch comes, and the odds used.
//
// The board ranks pre-token protocols only. Protocols whose token already trades are
// kept apart as the live set: they are the evidence, never entries on the board.
// Wrapped, staked, bridged and versioned products of a protocol that already trades
// are excluded by the same rule the snapshot's watchlist states, because such a
// product's token already exists in another form. The watchlist itself is always
// covered in full: it is the floor, never the ceiling.
//
// The model validates itself on the live set and reports the result: the median
// absolute log error of the comps fit against the recorded market caps, the share of
// live protocols priced within a factor of two, and the same error for a flat
// 0.25 x TVL multiple, so a reader can see what the fit buys over the naive rule.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's version label: the dashboard names it and the board rows carry it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the dashboard's Live view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    version: string;
    comps_value_usd: number;
    conditional_value_usd: number;
    growth_pct: number;
    growth_multiplier: number;
    launch_odds: number;
    category_multiple: number;
  };
  farm_steps: string[];
}

/** The dashboard's view of one board row, with its live category peers. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  conditional_value_usd: number;
  launch_odds: number;
  growth_multiplier: number;
  category_multiple: number;
  on_watchlist: boolean;
  peers: { name: string; mcap_usd: number; tvl_usd: number }[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** The fitted comps model and its validation on the live set. */
export interface FitReport {
  cohort_size: number;
  intercept: number;
  slope: number;
  median_abs_log_error: number;
  within_2x_share: number;
  flat_median_abs_log_error: number;
  global_rate: number;
  odds_buckets: { label: string; protocols: number; token_share: number }[];
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  fit: FitReport;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A whole day count from `listedAt` to `asOf`, clamped at zero; null when absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether DefiLlama records a token for the protocol (the launch already happened). */
function hasToken(p: SnapshotProtocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are products of another protocol's token, per the watchlist's own rule. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Whole words that mark a wrapped or staked product in a protocol's name. */
const PRODUCT_WORD = /\b(wrapped|staked|staking)\b/i;

/** Names that begin with an exchange's name are that exchange's product, not a launch candidate. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/** Whether a protocol is one the board may rank: pre-token and not a product of a traded token. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (PRODUCT_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

/** The fitted comps model: regression line, per-category adjustments and odds tables. */
export interface CompsModel {
  intercept: number;
  slope: number;
  categoryAdjustment: Map<string, number>;
  categoryMultiple: Map<string, number>;
  fit: FitReport;
  oddsFor: (p: SnapshotProtocol, age: number | null) => number;
}

const AGE_BUCKETS: { label: string; maxDays: number }[] = [
  { label: 'under 6 months', maxDays: 180 },
  { label: '6-12 months', maxDays: 365 },
  { label: '1-2 years', maxDays: 730 },
  { label: '2-3 years', maxDays: 1100 },
  { label: 'over 3 years', maxDays: Number.POSITIVE_INFINITY },
];

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Fit the comps model on the snapshot's live set: the protocols whose token trades. */
export function fitModel(snapshot: Snapshot): CompsModel {
  // The pricing cohort: a recorded market cap and TVL, and not an exchange's own listing.
  const cohort = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX');

  // Ordinary least squares of log(mcap) on log(tvl).
  let sx = 0;
  let sy = 0;
  for (const p of cohort) {
    sx += Math.log(p.tvl_usd);
    sy += Math.log(p.mcap_usd!);
  }
  const mx = sx / cohort.length;
  const my = sy / cohort.length;
  let sxy = 0;
  let sxx = 0;
  for (const p of cohort) {
    const dx = Math.log(p.tvl_usd) - mx;
    sxy += dx * (Math.log(p.mcap_usd!) - my);
    sxx += dx * dx;
  }
  const slope = sxx > 0 ? sxy / sxx : 1;
  const intercept = my - slope * mx;
  const predictLog = (tvl: number): number => intercept + slope * Math.log(tvl);

  // Per-category adjustment: the category's median residual, shrunk toward 0 by n/(n+4),
  // and the category's own median market-cap/TVL multiple for the detail view.
  const residuals = new Map<string, number[]>();
  const multiples = new Map<string, number[]>();
  for (const p of cohort) {
    const key = p.category ?? '(none)';
    const r = residuals.get(key) ?? [];
    r.push(Math.log(p.mcap_usd!) - predictLog(p.tvl_usd));
    residuals.set(key, r);
    const m = multiples.get(key) ?? [];
    m.push(p.mcap_usd! / p.tvl_usd);
    multiples.set(key, m);
  }
  const categoryAdjustment = new Map<string, number>();
  const categoryMultiple = new Map<string, number>();
  for (const [key, rs] of residuals) {
    categoryAdjustment.set(key, median(rs) * (rs.length / (rs.length + 4)));
    categoryMultiple.set(key, median(multiples.get(key)!));
  }

  // Validation on the same live set: how far the fit lands from the recorded caps,
  // against the flat 0.25 x TVL rule a naive board would use.
  let within2x = 0;
  const fitErrors: number[] = [];
  const flatErrors: number[] = [];
  for (const p of cohort) {
    const adj = categoryAdjustment.get(p.category ?? '(none)') ?? 0;
    const predicted = Math.exp(predictLog(p.tvl_usd) + adj);
    const err = Math.abs(Math.log(predicted / p.mcap_usd!));
    fitErrors.push(err);
    if (err <= Math.log(2)) within2x += 1;
    flatErrors.push(Math.abs(Math.log((0.25 * p.tvl_usd) / p.mcap_usd!)));
  }

  // Launch odds: the share of protocols that already record a token, by age bucket and
  // by category, smoothed toward the global rate so small groups stay honest.
  const dated = snapshot.protocols
    .map((p) => ({ p, age: ageDays(snapshot.as_of, p.listed_at) }))
    .filter((x) => x.age !== null) as { p: SnapshotProtocol; age: number }[];
  const globalRate = snapshot.protocols.filter(hasToken).length / snapshot.protocols.length;
  const bucketStats = AGE_BUCKETS.map((b) => {
    const members = dated.filter((x) => x.age < b.maxDays && (AGE_BUCKETS.indexOf(b) === 0 || x.age >= AGE_BUCKETS[AGE_BUCKETS.indexOf(b) - 1]!.maxDays));
    const hits = members.filter((x) => hasToken(x.p)).length;
    return { label: b.label, n: members.length, hits };
  });
  const categoryStats = new Map<string, { n: number; hits: number }>();
  for (const p of snapshot.protocols) {
    const key = p.category ?? '(none)';
    const s = categoryStats.get(key) ?? { n: 0, hits: 0 };
    s.n += 1;
    if (hasToken(p)) s.hits += 1;
    categoryStats.set(key, s);
  }
  const oddsFor = (p: SnapshotProtocol, age: number | null): number => {
    let hits = globalRate * 10;
    let n = 10;
    if (age !== null) {
      const idx = AGE_BUCKETS.findIndex((b) => age < b.maxDays);
      const b = bucketStats[idx === -1 ? AGE_BUCKETS.length - 1 : idx]!;
      hits += b.hits;
      n += b.n;
    }
    const c = categoryStats.get(p.category ?? '(none)');
    if (c !== undefined) {
      hits += c.hits;
      n += c.n;
    }
    return Math.min(0.97, Math.max(0.03, hits / n));
  };

  const fit: FitReport = {
    cohort_size: cohort.length,
    intercept: round4(intercept),
    slope: round4(slope),
    median_abs_log_error: round4(median(fitErrors)),
    within_2x_share: round4(within2x / cohort.length),
    flat_median_abs_log_error: round4(median(flatErrors)),
    global_rate: round4(globalRate),
    odds_buckets: bucketStats.map((b) => ({ label: b.label, protocols: b.n, token_share: b.n > 0 ? round4(b.hits / b.n) : 0 })),
  };
  return { intercept, slope, categoryAdjustment, categoryMultiple, fit, oddsFor };
}

/** The growth multiplier from a 7-day TVL change in per cent: clamped, weight 0.5. */
export function growthMultiplier(change7d: number | null): { pct: number; mult: number } {
  const raw = change7d ?? 0;
  const pct = Math.min(120, Math.max(-60, raw));
  return { pct, mult: 1 + (pct / 100) * 0.5 };
}

/** Score one pre-token protocol under the fitted model. */
export function scoreProtocol(
  p: SnapshotProtocol,
  asOf: string,
  model: CompsModel,
): { comps: number; conditional: number; implied: number; odds: number; growthPct: number; growthMult: number; age: number | null; categoryMultiple: number } {
  const age = ageDays(asOf, p.listed_at);
  const adj = model.categoryAdjustment.get(p.category ?? '(none)') ?? 0;
  const comps = Math.exp(model.intercept + model.slope * Math.log(Math.max(1, p.tvl_usd)) + adj);
  const { pct, mult } = growthMultiplier(p.change_7d);
  const conditional = comps * mult;
  const odds = model.oddsFor(p, age);
  return {
    comps: Math.max(1, Math.round(comps)),
    conditional: Math.max(1, Math.round(conditional)),
    implied: Math.max(1, Math.round(conditional * odds)),
    odds,
    growthPct: pct,
    growthMult: mult,
    age,
    categoryMultiple: model.categoryMultiple.get(p.category ?? '(none)') ?? 0,
  };
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one core action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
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

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. The plan is
 * derived from the protocol's own record (category, chains, TVL, age), never from a
 * hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = capital >= 150 ? 8 : 4;
  const steps: FarmStep[] = [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm with, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '15 minutes to set up',
    },
  ];
  if (p.chains.length > 1) {
    steps.push({
      text: `Repeat a small deposit on ${p.chains[1]}, the protocol's second chain, so the wallet is active in more than one of its markets.`,
      cost: 'about $25 of capital and $3 of bridge and gas fees',
      time: '20 minutes',
    });
  }
  steps.push(
    {
      text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote, and spread the activity over at least four separate weeks.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes there.`,
      cost: 'no fee to check, and never pay anyone to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it later.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  );
  return steps.slice(0, 7);
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: CompsModel): BoardRow[] {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  const scored = [...chosen.values()].map((p) => ({ p, s: scoreProtocol(p, snapshot.as_of, model) }));
  scored.sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map(({ p, s }, i) => ({
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    mcap_usd: p.mcap_usd,
    listed_at: p.listed_at,
    gecko_id: p.gecko_id,
    symbol: p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      version: MODEL_VERSION,
      comps_value_usd: s.comps,
      conditional_value_usd: s.conditional,
      growth_pct: round4(s.growthPct),
      growth_multiplier: round4(s.growthMult),
      launch_odds: round4(s.odds),
      category_multiple: round4(s.categoryMultiple),
    },
    farm_steps: farmSteps(p, s.age).map(stepText),
  }));
}

/** The live-token protocols, by market cap, for the dashboard's Live view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** The top live-token peers of one category, by market cap: the detail view's context. */
function peersFor(snapshot: Snapshot, category: string | null): { name: string; mcap_usd: number; tvl_usd: number }[] {
  if (category === null) return [];
  return snapshot.protocols
    .filter((p) => p.category === category && p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => b.mcap_usd! - a.mcap_usd!)
    .slice(0, 3)
    .map((p) => ({ name: p.name, mcap_usd: p.mcap_usd!, tvl_usd: p.tvl_usd }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const model = fitModel(snapshot);
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const watch = new Set(snapshot.watchlist);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !watch.has(r.slug)).length,
    live_size: live.length,
    fit: model.fit,
    rows: board.map((row) => ({
      rank: row.rank,
      slug: row.slug,
      name: row.name,
      category: row.category,
      chains: row.chains,
      tvl_usd: row.tvl_usd,
      change_7d: row.change_7d,
      listed_at: row.listed_at,
      age_days: row.age_days,
      implied_value_usd: row.implied_value_usd,
      conditional_value_usd: row.model.conditional_value_usd,
      launch_odds: row.model.launch_odds,
      growth_multiplier: row.model.growth_multiplier,
      category_multiple: row.model.category_multiple,
      on_watchlist: watch.has(row.slug),
      peers: peersFor(snapshot, row.category),
    })),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, values, farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100) return `the board holds ${board.length} rows, under the 100-row floor`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
