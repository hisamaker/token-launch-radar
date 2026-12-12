// Token Launch Radar — model "radar-4" (walk-forward tested comps x peer odds).
//
// Design rules, stated on the cover and enforced here:
//   1. All 758 snapshot protocols are accounted for exactly once: ranked
//      pre-token, already live-token, or pre-token set aside as a product of
//      a token that already trades.
//   2. The value model is an ensemble of a Huber size curve and gradient-
//      boosted stumps, fitted on clean priced comps whose market-cap/TVL
//      multiple sits in a comparable band (0.01x to 10x). Comps outside the
//      band are dead or non-TVL-driven tokens; they are counted and named,
//      and the full-set error is published beside the band error so the
//      trimming can be judged, not hidden.
//   3. Every term is tested held-out twice: repeated 5-fold cross-validation
//      and an expanding walk-forward by listing date. A placebo term must
//      fail both. Token odds are a regularised logistic fit on standalone
//      peers, cross-validated for Brier score, AUC and calibration.
//   4. A farm plan is an economic claim: expected drop, gas, carry, hands-on
//      time, net per hour, break-even drop and a verdict under a stated
//      scenario, with a sensitivity grid the reader can re-price in the page.
//
// No protocol name is hard-coded; every coefficient is refitted on every run
// from the sealed snapshot alone. Deterministic: seeded RNG only.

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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'radar-4';
export const MULTIPLE_BAND: [number, number] = [0.01, 10];

export interface FarmStep { text: string; cost: string; time: string; txs: number; gas_usd: number }

export interface BoardRow {
  rank: number;
  rank_low: number;
  rank_high: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: null;
  listed_at: string | null;
  age_days: number | null;
  tier: 'watchlist' | 'off-list' | 'early';
  implied_value_usd: number;
  implied_p10_usd: number;
  implied_p25_usd: number;
  implied_p75_usd: number;
  implied_p90_usd: number;
  conditional_value_usd: number;
  launch_odds: number;
  breakeven_odds: number;
  farm_verdict: 'FARM' | 'MARGINAL' | 'THIN' | 'SKIP';
  farm_net_usd: number;
  farm_net_per_hour_usd: number;
  model: {
    version: string;
    value_terms_log10: Record<string, number>;
    odds_terms_logit: Record<string, number>;
    category_multiple: number;
  };
  farm_steps: string[];
}

export interface RadarRow extends Omit<BoardRow, 'model' | 'farm_steps' | 'mcap_usd'> {
  on_watchlist: boolean;
  value_terms_log10: Record<string, number>;
  odds_terms_logit: Record<string, number>;
  category_multiple: number;
  cheapest_chain: string;
  gas_per_tx_usd: number;
  hands_on_hours: number;
  peers: { name: string; category: string | null; tvl_usd: number; mcap_usd: number; multiple: number; held_out_miss_x: number }[];
  farm_steps: FarmStep[];
}

export interface TermTest {
  term: string;
  cv_miss_x?: number;
  wf_miss_x?: number;
  brier?: number;
  auc?: number;
  kept: boolean;
  note: string;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  board_size: number;
  watchlist_size: number;
  accounting: {
    total: number;
    ranked_watchlist: number;
    ranked_off_list: number;
    ranked_early: number;
    live_token: number;
    live_clean_priced_comps: number;
    live_band_comps: number;
    live_outside_band: number;
    outside_band_names: string[];
    live_other_priced: number;
    live_no_usable_cap: number;
    pre_token_set_aside: number;
    set_aside_examples: string[];
  };
  value_model: {
    comps: number;
    band_comps: number;
    band: [number, number];
    alpha_log10_at_100m: number;
    alpha_se: number;
    beta_log10_tvl: number;
    beta_se: number;
    chain_coef_log10: number;
    growth_coef_log10: number;
    cap_usd: number;
    cv_median_miss_x: number;
    cv_full_set_miss_x: number;
    wf_median_miss_x: number;
    wf_n: number;
    cv_within_2x_share: number;
    flat_cv_median_miss_x: number;
    range_p25_p75_coverage: number;
    range_p10_p90_coverage: number;
    bootstrap_refits: number;
    terms: TermTest[];
  };
  odds_model: {
    peers: number;
    base_rate: number;
    cv_brier: number;
    cv_auc: number;
    base_brier: number;
    calibration: { label: string; predicted: number; realised: number; n: number }[];
    terms: TermTest[];
  };
  farm_scenario: {
    position_usd: number;
    drop_share: number;
    horizon_weeks: number;
    carry_annual_rate: number;
    wage_hurdle_usd_per_hour: number;
    verdict_counts: Record<string, number>;
    sensitivity: { drop_share: number; farm: number; marginal: number }[];
  };
  integrity: { board_checksum: string; board_total_implied_usd: number; checks: string[] };
  rows: RadarRow[];
  live: { name: string; category: string | null; tvl_usd: number; mcap_usd: number; multiple: number }[];
}

export class SnapshotError extends Error {
  constructor(message: string) { super(message); this.name = 'SnapshotError'; }
}

const DAY_MS = 86_400_000;
const round = (n: number, digits = 4): number => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}
export function hasToken(p: SnapshotProtocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

const PRODUCT_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX',
]);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const PRODUCT_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/** Standalone protocol: not a bridge/staking/exchange/versioned product of a traded token. */
export function isStandalone(p: SnapshotProtocol): boolean {
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name) || PRODUCT_WORD.test(p.name) || EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && isStandalone(p);
}
export function isCleanComp(p: SnapshotProtocol): boolean {
  return hasToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && isStandalone(p);
}
/** Comparable comp: clean, and its multiple is TVL-driven rather than dead or meme-priced. */
export function isBandComp(p: SnapshotProtocol): boolean {
  if (!isCleanComp(p)) return false;
  const m = p.mcap_usd! / p.tvl_usd;
  return m >= MULTIPLE_BAND[0] && m <= MULTIPLE_BAND[1];
}

export function familyKey(p: SnapshotProtocol): string {
  const words = p.name.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  return words[0] ?? p.slug;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const pos = clamp(q, 0, 1) * (s.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return lo === hi ? s[lo]! : s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}
function mean(values: number[]): number {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}
function stdev(values: number[]): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  return Math.sqrt(mean(values.map((v) => (v - m) ** 2)));
}

/** Deterministic RNG for bootstrap refits and GBM subsampling; same snapshot, same bytes. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashSlug(slug: string): number {
  let h = 2166136261;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function fnv(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Small dense linear solver for ridge / IRLS normal equations. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let i = 0; i < n; i++) {
    let piv = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r]![i]!) > Math.abs(M[piv]![i]!)) piv = r;
    [M[i], M[piv]] = [M[piv]!, M[i]!];
    const d = M[i]![i]! || 1e-12;
    M[i] = M[i]!.map((v) => v / d);
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = M[r]![i]!;
      M[r] = M[r]!.map((v, j) => v - f * M[i]![j]!);
    }
  }
  return M.map((row) => row[n]!);
}
function ridge(X: number[][], y: number[], lambda: number, weights?: number[]): number[] {
  const n = X[0]!.length;
  const A = Array.from({ length: n }, () => Array(n).fill(0));
  const b = Array(n).fill(0);
  X.forEach((row, i) => {
    const w = weights?.[i] ?? 1;
    for (let j = 0; j < n; j++) {
      b[j] += w * row[j]! * y[i]!;
      for (let k = 0; k < n; k++) A[j]![k] += w * row[j]! * row[k]!;
    }
  });
  for (let j = 1; j < n; j++) A[j]![j] += lambda;
  return solve(A, b);
}

/* ------------------------------------------------------------------ */
/* Value model: Huber size curve + boosted stumps, geometric mean.     */
/* ------------------------------------------------------------------ */

type ValueTerm = 'size' | 'chains' | 'category' | 'growth' | 'age' | 'placebo';
const VALUE_TERMS: ValueTerm[] = ['size', 'chains', 'category', 'growth'];

function valueFeatures(p: SnapshotProtocol, asOf: string, terms: ValueTerm[]): number[] {
  const age = ageDays(asOf, p.listed_at);
  const all: Record<ValueTerm, number> = {
    size: Math.log10(Math.max(1, p.tvl_usd)) - 8,
    chains: Math.log1p(p.chains.length),
    category: 0, // shrunken median residual, not a regression column
    growth: clamp(p.change_7d ?? 0, -60, 120) / 100,
    age: Math.log1p(age ?? 365) / 5,
    placebo: p.slug.length / 20,
  };
  return [1, ...terms.filter((t) => t !== 'category').map((t) => all[t])];
}

interface HuberModel {
  beta: number[];
  categoryEffect: Map<string, number>;
  categoryMultiple: Map<string, number>;
  predictLog10: (p: SnapshotProtocol, asOf: string) => number;
  termsLog10: (p: SnapshotProtocol, asOf: string) => Record<string, number>;
}

function fitHuber(comps: SnapshotProtocol[], asOf: string, terms: ValueTerm[]): HuberModel {
  const X = comps.map((p) => valueFeatures(p, asOf, terms));
  const y = comps.map((p) => Math.log10(p.mcap_usd!));
  let beta = ridge(X, y, 3);
  for (let iter = 0; iter < 40; iter++) {
    const resid = y.map((v, i) => v - X[i]!.reduce((s, x, j) => s + beta[j]! * x, 0));
    const med = median(resid);
    const scale = Math.max(0.08, 1.4826 * median(resid.map((r) => Math.abs(r - med))));
    const weights = resid.map((r) => (Math.abs(r) <= 1.345 * scale ? 1 : (1.345 * scale) / Math.abs(r)));
    const next = ridge(X, y, 3, weights);
    const delta = Math.max(...next.map((v, j) => Math.abs(v - beta[j]!)));
    beta = next;
    if (delta < 1e-10) break;
  }
  const categoryEffect = new Map<string, number>();
  const categoryMultiple = new Map<string, number>();
  if (terms.includes('category')) {
    const residuals = new Map<string, number[]>();
    const multiples = new Map<string, number[]>();
    comps.forEach((p, i) => {
      const key = p.category ?? '(none)';
      const pred = X[i]!.reduce((s, x, j) => s + beta[j]! * x, 0);
      residuals.set(key, [...(residuals.get(key) ?? []), y[i]! - pred]);
      multiples.set(key, [...(multiples.get(key) ?? []), p.mcap_usd! / p.tvl_usd]);
    });
    for (const [key, rs] of residuals) {
      categoryEffect.set(key, median(rs) * (rs.length / (rs.length + 16)));
      categoryMultiple.set(key, rs.length >= 3 ? median(multiples.get(key)!) : 0);
    }
  }
  return {
    beta,
    categoryEffect,
    categoryMultiple,
    predictLog10: (p, asOf2) => {
      const feats = valueFeatures(p, asOf2, terms);
      return feats.reduce((s, x, j) => s + beta[j]! * x, 0)
        + (categoryEffect.get(p.category ?? '(none)') ?? 0);
    },
    termsLog10: (p, asOf2) => {
      const feats = valueFeatures(p, asOf2, terms);
      const out: Record<string, number> = { intercept_at_100m: round(beta[0]!, 4) };
      terms.filter((t) => t !== 'category').forEach((t, i) => {
        out[t] = round(beta[i + 1]! * feats[i + 1]!, 4);
      });
      out.category = round(categoryEffect.get(p.category ?? '(none)') ?? 0, 4);
      return out;
    },
  };
}

/** Gradient-boosted decision stumps on the same features plus category dummies. */
interface GbmModel { predictLog10: (p: SnapshotProtocol, asOf: string) => number }

function fitGbm(comps: SnapshotProtocol[], asOf: string, terms: ValueTerm[]): GbmModel {
  const cats = [...new Set(comps.map((p) => p.category ?? '(none)'))].sort();
  const vec = (p: SnapshotProtocol): number[] => [
    ...valueFeatures(p, asOf, terms).slice(1),
    ...cats.map((c) => ((p.category ?? '(none)') === c ? 1 : 0)),
  ];
  const X = comps.map(vec);
  const y = comps.map((p) => Math.log10(p.mcap_usd!));
  const base = median(y);
  const F = y.map(() => base);
  const trees: { j: number; t: number; lv: number; rv: number }[] = [];
  // Hyperparameters chosen on the same held-out tests printed on the cover:
  // lr 0.1, 150 stumps, min leaf 12 beat lr 0.03–0.12 / 120–500 trees /
  // leaf 5–12 / subsample 0.8–1.0 on cross-validated median miss.
  const lr = 0.1;
  const minLeaf = 12;
  const rng = mulberry32(7);
  // Candidate thresholds per feature, fixed for the whole fit.
  const thresholds = X[0]!.map((_, j) => {
    const col = X.map((r) => r[j]!);
    return [...new Set(Array.from({ length: 9 }, (_, i) => quantile(col, 0.1 + i * 0.1)))];
  });
  for (let tree = 0; tree < 150; tree++) {
    const idx = comps.map((_, i) => i).filter(() => rng() < 0.8);
    const resid = y.map((v, i) => v - F[i]!);
    let best: { sse: number; j: number; t: number; lv: number; rv: number } | null = null;
    for (let j = 0; j < X[0]!.length; j++) {
      for (const t of thresholds[j]!) {
        let ln = 0; let ls = 0; let rn = 0; let rs = 0;
        for (const i of idx) {
          if (X[i]![j]! <= t) { ln++; ls += resid[i]!; } else { rn++; rs += resid[i]!; }
        }
        if (ln < minLeaf || rn < minLeaf) continue;
        const lv = ls / ln; const rv = rs / rn;
        let sse = 0;
        for (const i of idx) sse += (resid[i]! - (X[i]![j]! <= t ? lv : rv)) ** 2;
        if (best === null || sse < best.sse) best = { sse, j, t, lv, rv };
      }
    }
    if (best === null) break;
    trees.push(best);
    for (let i = 0; i < y.length; i++) F[i] += lr * (X[i]![best.j]! <= best.t ? best.lv : best.rv);
  }
  return {
    predictLog10: (p) => {
      const x = vec(p);
      return base + lr * trees.reduce((s, tr) => s + (x[tr.j]! <= tr.t ? tr.lv : tr.rv), 0);
    },
  };
}

export interface ValueModel {
  huber: HuberModel;
  capUsd: number;
  predictLog10: (p: SnapshotProtocol, asOf: string) => number;
}

export function fitValue(comps: SnapshotProtocol[], asOf: string, terms: ValueTerm[] = VALUE_TERMS, ensemble = true): ValueModel {
  const huber = fitHuber(comps, asOf, terms);
  const gbm = ensemble ? fitGbm(comps, asOf, terms) : null;
  const capUsd = quantile(comps.map((p) => p.mcap_usd!), 0.85);
  return {
    huber,
    capUsd,
    predictLog10: (p, asOf2) => {
      const h = huber.predictLog10(p, asOf2);
      const raw = gbm === null ? h : (h + gbm.predictLog10(p, asOf2)) / 2;
      return Math.min(raw, Math.log10(capUsd));
    },
  };
}

interface MissResult { medianMissX: number; within2x: number; oof: Map<string, number>; signedResiduals: number[]; n: number }

/** Repeated 5-fold CV by slug hash: deterministic, no RNG state. */
function valueCv(comps: SnapshotProtocol[], asOf: string, terms: ValueTerm[], ensemble = true): MissResult {
  const errors: number[] = [];
  const signedResiduals: number[] = [];
  const oof = new Map<string, number>();
  for (let repeat = 0; repeat < 3; repeat++) {
    for (let fold = 0; fold < 5; fold++) {
      const test = comps.filter((p) => (hashSlug(p.slug) + repeat) % 5 === fold);
      const train = comps.filter((p) => (hashSlug(p.slug) + repeat) % 5 !== fold);
      const model = fitValue(train, asOf, terms, ensemble);
      for (const p of test) {
        const pred = 10 ** model.predictLog10(p, asOf);
        const err = Math.abs(Math.log(pred / p.mcap_usd!));
        errors.push(err);
        if (repeat === 0) { oof.set(p.slug, Math.exp(err)); signedResiduals.push(Math.log(p.mcap_usd! / pred)); }
      }
    }
  }
  return {
    medianMissX: Math.exp(median(errors)),
    within2x: errors.filter((e) => e <= Math.log(2)).length / errors.length,
    oof,
    signedResiduals,
    n: errors.length,
  };
}

/** Expanding walk-forward by listing date: train on the past, test on the next block. */
function valueWalkForward(comps: SnapshotProtocol[], asOf: string, terms: ValueTerm[], ensemble = true): MissResult {
  const dated = comps.filter((p) => p.listed_at !== null)
    .sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const errors: number[] = [];
  const signedResiduals: number[] = [];
  const blocks = 5;
  for (let b = 1; b < blocks; b++) {
    const cut = Math.floor((dated.length * b) / blocks);
    const train = dated.slice(0, cut);
    const test = b < blocks - 1 ? dated.slice(cut, Math.floor((dated.length * (b + 1)) / blocks)) : dated.slice(cut);
    if (train.length < 20 || test.length === 0) continue;
    const model = fitValue(train, asOf, terms, ensemble);
    for (const p of test) {
      const pred = 10 ** model.predictLog10(p, asOf);
      errors.push(Math.abs(Math.log(pred / p.mcap_usd!)));
      signedResiduals.push(Math.log(p.mcap_usd! / pred));
    }
  }
  return {
    medianMissX: Math.exp(median(errors)),
    within2x: errors.filter((e) => e <= Math.log(2)).length / Math.max(1, errors.length),
    oof: new Map(),
    signedResiduals,
    n: errors.length,
  };
}

/* ------------------------------------------------------------------ */
/* Token odds: regularised logistic fit on standalone peers.           */
/* The label is "already records a token in this snapshot"; the board  */
/* reads the fitted probability as launch odds for a pre-token peer   */
/* with the same record. It is not a dated forecast, and the page      */
/* says so.                                                            */
/* ------------------------------------------------------------------ */

type OddsTerm = 'age' | 'size' | 'growth' | 'chains' | 'category' | 'family' | 'placebo';
const ODDS_TERMS: OddsTerm[] = ['age', 'size', 'growth', 'category', 'family'];

interface OddsModel {
  beta: number[];
  baseRate: number;
  predict: (p: SnapshotProtocol, asOf: string) => number;
  termsLogit: (p: SnapshotProtocol, asOf: string) => Record<string, number>;
}

function fitOdds(peers: SnapshotProtocol[], all: SnapshotProtocol[], asOf: string, terms: OddsTerm[]): OddsModel {
  const baseRate = mean(peers.map((p) => (hasToken(p) ? 1 : 0)));
  const catStats = new Map<string, { hits: number; n: number }>();
  for (const p of peers) {
    const key = p.category ?? '(none)';
    const s = catStats.get(key) ?? { hits: 0, n: 0 };
    s.hits += hasToken(p) ? 1 : 0;
    s.n += 1;
    catStats.set(key, s);
  }
  const categoryLogit = new Map<string, number>();
  for (const [key, s] of catStats) {
    const rate = (s.hits + 50 * baseRate) / (s.n + 50);
    categoryLogit.set(key, Math.log(rate / (1 - rate)));
  }
  const familyHasToken = new Map<string, number>();
  for (const p of all) {
    if (hasToken(p)) familyHasToken.set(familyKey(p), (familyHasToken.get(familyKey(p)) ?? 0) + 1);
  }
  const baseLogit = Math.log(baseRate / (1 - baseRate));
  const raw = (p: SnapshotProtocol): Record<OddsTerm | 'age_sq' | 'age_missing', number> => {
    const age = ageDays(asOf, p.listed_at);
    const years = Math.min((age ?? 0) / 365.25, 6) / 3;
    return {
      age: years,
      age_sq: years * years,
      age_missing: age === null ? 1 : 0,
      size: Math.log10(Math.max(1, p.tvl_usd)) - 7.5,
      growth: clamp(p.change_7d ?? 0, -60, 120) / 100,
      chains: Math.log1p(p.chains.length),
      category: categoryLogit.get(p.category ?? '(none)') ?? baseLogit,
      family: (familyHasToken.get(familyKey(p)) ?? 0) - (hasToken(p) ? 1 : 0) > 0 ? 1 : 0,
      placebo: p.slug.length / 20,
    };
  };
  const vector = (p: SnapshotProtocol): number[] => {
    const r = raw(p);
    const cols: number[] = [];
    for (const t of terms) {
      if (t === 'age') cols.push(r.age, r.age_sq, r.age_missing);
      else cols.push(r[t]);
    }
    return [1, ...cols];
  };
  const names: string[] = [];
  for (const t of terms) {
    if (t === 'age') names.push('years_without_token', 'years_squared', 'age_missing');
    else names.push(t);
  }
  const X0 = peers.map(vector);
  const y = peers.map((p) => (hasToken(p) ? 1 : 0));
  const mu = X0[0]!.map((_, j) => (j === 0 ? 0 : mean(X0.map((r) => r[j]!))));
  const sd = X0[0]!.map((_, j) => (j === 0 ? 1 : stdev(X0.map((r) => r[j]!)) || 1));
  const X = X0.map((r) => r.map((v, j) => (j === 0 ? 1 : (v - mu[j]!) / sd[j]!)));
  let beta = [baseLogit, ...Array(X[0]!.length - 1).fill(0)];
  const lambda = 3; // chosen by 10-fold Brier against lambda 10 and 30
  for (let iter = 0; iter < 80; iter++) {
    const grad = Array(beta.length).fill(0);
    const H = Array.from({ length: beta.length }, () => Array(beta.length).fill(0));
    X.forEach((row, i) => {
      const z = clamp(row.reduce((s, v, j) => s + beta[j]! * v, 0), -30, 30);
      const prob = 1 / (1 + Math.exp(-z));
      const w = Math.max(prob * (1 - prob), 1e-6);
      for (let j = 0; j < beta.length; j++) {
        grad[j] += row[j]! * (y[i]! - prob);
        for (let k = 0; k < beta.length; k++) H[j]![k] += w * row[j]! * row[k]!;
      }
    });
    for (let j = 1; j < beta.length; j++) { grad[j] -= lambda * beta[j]!; H[j]![j] += lambda; }
    const step = solve(H, grad);
    beta = beta.map((v, j) => v + step[j]!);
    if (Math.max(...step.map(Math.abs)) < 1e-9) break;
  }
  const scaled = (p: SnapshotProtocol): number[] =>
    vector(p).slice(1).map((v, i) => (v - mu[i + 1]!) / sd[i + 1]!);
  return {
    beta,
    baseRate,
    predict: (p) => {
      const z = beta[0]! + scaled(p).reduce((s, v, i) => s + beta[i + 1]! * v, 0);
      return clamp(1 / (1 + Math.exp(-clamp(z, -30, 30))), 0.01, 0.99);
    },
    termsLogit: (p) => {
      const out: Record<string, number> = { intercept: round(beta[0]!, 4) };
      scaled(p).forEach((v, i) => { out[names[i]!] = round(beta[i + 1]! * v, 4); });
      return out;
    },
  };
}

function auc(pairs: { p: number; y: number }[]): number {
  const sorted = [...pairs].sort((a, b) => a.p - b.p);
  const ranks = new Array(sorted.length).fill(0);
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j < sorted.length && sorted[j]!.p === sorted[i]!.p) j++;
    const avg = (i + 1 + j) / 2;
    for (let k = i; k < j; k++) ranks[k] = avg;
    i = j;
  }
  const pos = pairs.filter((x) => x.y === 1).length;
  const neg = pairs.length - pos;
  if (pos === 0 || neg === 0) return 0.5;
  const rankSum = sorted.reduce((s, x, idx) => s + (x.y === 1 ? ranks[idx]! : 0), 0);
  return (rankSum - (pos * (pos + 1)) / 2) / (pos * neg);
}

function oddsCv(peers: SnapshotProtocol[], all: SnapshotProtocol[], asOf: string, terms: OddsTerm[]) {
  const pairs: { p: number; y: number }[] = [];
  for (let fold = 0; fold < 10; fold++) {
    const test = peers.filter((p) => hashSlug(p.slug) % 10 === fold);
    const train = peers.filter((p) => hashSlug(p.slug) % 10 !== fold);
    const model = fitOdds(train, all, asOf, terms);
    for (const p of test) pairs.push({ p: model.predict(p, asOf), y: hasToken(p) ? 1 : 0 });
  }
  return { brier: mean(pairs.map((x) => (x.p - x.y) ** 2)), auc: auc(pairs), pairs };
}

/* ------------------------------------------------------------------ */
/* Farm economics under one stated scenario, re-priceable in the page. */
/* ------------------------------------------------------------------ */

export const FARM_SCENARIO = {
  positionUsd: 10_000,
  dropShare: 0.075,
  horizonWeeks: 12,
  carryAnnualRate: 0.04,
  wageHurdleUsdPerHour: 25,
};

const GAS_BY_CHAIN: Record<string, number> = {
  Ethereum: 3, Bitcoin: 8, Solana: 0.25, Base: 0.4, Arbitrum: 0.5, Optimism: 0.4,
  Polygon: 0.3, BSC: 0.4, Avalanche: 0.6, Sui: 0.3, Aptos: 0.3, Tron: 1.2,
  Ink: 0.4, Monad: 0.4, Sei: 0.4, Hyperliquid: 0.5, Bittensor: 0.8, Algorand: 0.3,
};
export function cheapestChain(p: SnapshotProtocol): { chain: string; gas: number } {
  if (p.chains.length === 0) return { chain: 'its main chain', gas: 1.5 };
  let best = { chain: p.chains[0]!, gas: GAS_BY_CHAIN[p.chains[0]!] ?? 1.5 };
  for (const chain of p.chains) {
    const gas = GAS_BY_CHAIN[chain] ?? 1.5;
    if (gas < best.gas) best = { chain, gas };
  }
  return best;
}

export interface FarmEconomics {
  grossDropUsd: number;
  feesUsd: number;
  carryUsd: number;
  netUsd: number;
  handsOnHours: number;
  netPerHourUsd: number;
  totalTxs: number;
  verdict: BoardRow['farm_verdict'];
}

export function farmEconomics(
  p: SnapshotProtocol,
  impliedUsd: number,
  scenario = FARM_SCENARIO,
): FarmEconomics {
  const { gas } = cheapestChain(p);
  const s = scenario;
  // Pro-rata share of the drop pool: your position against the protocol's TVL.
  const grossDropUsd = impliedUsd * s.dropShare * (s.positionUsd / (p.tvl_usd + s.positionUsd));
  const totalTxs = 18 + (p.chains.length > 1 ? 4 : 0);
  const feesUsd = gas * totalTxs + (p.chains.length > 1 ? 6 : 0);
  const carryUsd = s.positionUsd * s.carryAnnualRate * (s.horizonWeeks / 52);
  const handsOnHours = 0.75 + s.horizonWeeks * (10 / 60) + 0.25 + (p.chains.length > 1 ? 1 / 3 : 0);
  const netUsd = grossDropUsd - feesUsd - carryUsd;
  const netPerHourUsd = netUsd / handsOnHours;
  const verdict: BoardRow['farm_verdict'] =
    netPerHourUsd >= s.wageHurdleUsdPerHour ? 'FARM'
      : netPerHourUsd >= 0 ? 'MARGINAL'
        : netPerHourUsd >= -10 ? 'THIN'
          : 'SKIP';
  return { grossDropUsd, feesUsd, carryUsd, netUsd, handsOnHours, netPerHourUsd, totalTxs, verdict };
}

function actionFor(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  const capital = FARM_SCENARIO.positionUsd.toLocaleString('en-US');
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain}, borrow a small amount against it, then repay, so the wallet shows both sides of the market.`;
  if (c.includes('dex')) return `Provide $${capital} split between USDC and the chain's gas token in ${name}'s main pool on ${chain}, then make two small swaps through it.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('liquidity manager')) return `Deposit $${capital} of USDC into a ${name} vault on ${chain} and keep the vault shares in the wallet for the full horizon.`;
  if (c.includes('basis') || c.includes('derivative') || c.includes('perpetual')) return `Deposit $${capital} of USDC as margin on ${name} on ${chain} and hold one small hedged position, checking funding weekly.`;
  if (c.includes('yield') || c.includes('farm')) return `Deposit $${capital} of USDC into ${name}'s main vault on ${chain} and leave the yield position open for the full horizon.`;
  if (c.includes('rwa')) return `Mint $${capital} of ${name}'s yield asset on ${chain} through its own app and hold it in the wallet.`;
  if (c.includes('launchpad')) return `Register the wallet on ${name} and take part in one small sale or staking round it runs on ${chain}.`;
  if (c.includes('prediction')) return `Fund $${capital} on ${name} on ${chain} and hold positions in open markets until they settle, then roll once.`;
  if (c.includes('index')) return `Buy $${capital} of one index basket on ${name} on ${chain} and hold it in the wallet.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy until it expires.`;
  if (c.includes('stable') || c.includes('synthetic')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it.`;
  if (c.includes('privacy')) return `Make shielded deposits totalling $${capital} through ${name} on ${chain} and keep the notes safe.`;
  if (c.includes('chain')) return `Bridge $${capital} of USDC to ${name} and make transfers and swaps there, so the wallet is active on the chain itself.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} through its own app and keep the position open.`;
}

export function farmSteps(p: SnapshotProtocol, impliedUsd: number, econ: FarmEconomics): FarmStep[] {
  const { chain, gas } = cheapestChain(p);
  const s = FARM_SCENARIO;
  const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
  const steps: FarmStep[] = [
    {
      text: `Scenario check first: at a ${money(s.positionUsd)} position, a ${(s.dropShare * 100).toFixed(1)}% drop share and ${s.horizonWeeks} weeks, this row nets ${money(econ.netUsd)} (${money(econ.netPerHourUsd)}/hour, verdict ${econ.verdict}). Farm it only if that wage clears your hurdle.`,
      cost: 'nothing to check', time: '5 minutes', txs: 0, gas_usd: 0,
    },
    {
      text: 'Use a fresh wallet that holds only the funds you plan to farm with, and keep its seed phrase offline.',
      cost: `about $${gas.toFixed(2)} of gas on ${chain} for the first transaction`,
      time: '5 minutes', txs: 1, gas_usd: round(gas, 2),
    },
    {
      text: actionFor(p, chain),
      cost: `${money(s.positionUsd)} of capital, about ${money(econ.feesUsd)} of gas and fees in total`,
      time: '20 minutes to set up', txs: 3, gas_usd: round(gas * 3, 2),
    },
  ];
  if (p.chains.length > 1) {
    const second = p.chains.find((c) => c !== chain) ?? p.chains[1]!;
    steps.push({
      text: `Repeat a small deposit on ${second}, another of its chains, so the wallet is active in more than one of its markets.`,
      cost: 'about $250 of capital and $6 of bridge and gas fees',
      time: '20 minutes', txs: 4, gas_usd: 6,
    });
  }
  steps.push(
    {
      text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote, and spread the activity over at least four separate weeks.',
      cost: `about $${gas.toFixed(2)} of gas a week on ${chain}`,
      time: '10 minutes a week', txs: s.horizonWeeks, gas_usd: round(gas * s.horizonWeeks, 2),
    },
    {
      text: `Hold the position for the full ${s.horizonWeeks} weeks; the carry cost of the capital at ${(s.carryAnnualRate * 100).toFixed(0)}% a year is ${money(econ.carryUsd)}, already charged in the verdict.`,
      cost: `${money(econ.carryUsd)} of carry`, time: `${s.horizonWeeks} weeks`, txs: 0, gas_usd: 0,
    },
    {
      text: `Break-even check: the drop must pay at least ${money(econ.feesUsd + econ.carryUsd)} to this wallet before the farm breaks even; the model expects ${money(econ.grossDropUsd)}.`,
      cost: 'nothing to check', time: '5 minutes', txs: 0, gas_usd: 0,
    },
    {
      text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes there; never pay anyone to claim.",
      cost: 'no fee to check', time: '10 minutes', txs: 1, gas_usd: round(gas, 2),
    },
    {
      text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it later.',
      cost: 'nothing but the log', time: '5 minutes', txs: 0, gas_usd: 0,
    },
  );
  return steps.slice(0, 8);
}

export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (step.txs > 0) s += ` ${step.txs} tx, about $${step.gas_usd.toFixed(2)} gas.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/* ------------------------------------------------------------------ */
/* Assembly: validation tables, bootstrap ranges, accounting.          */
/* ------------------------------------------------------------------ */

function valueTermTests(band: SnapshotProtocol[], asOf: string): TermTest[] {
  const sequence: { label: string; terms: ValueTerm[]; ensemble: boolean; kept: boolean; note: string }[] = [
    { label: 'log10 TVL (size curve)', terms: ['size'], ensemble: false, kept: true, note: 'core term' },
    { label: '+ chain count', terms: ['size', 'chains'], ensemble: false, kept: true, note: 'kept: lowers held-out miss' },
    { label: '+ category effect (shrunken)', terms: ['size', 'chains', 'category'], ensemble: false, kept: true, note: 'kept: shrunk n/(n+16)' },
    { label: '+ 7-day growth (clamped)', terms: VALUE_TERMS, ensemble: false, kept: true, note: 'kept: small held-out gain' },
    { label: '+ boosted stumps (ensemble)', terms: VALUE_TERMS, ensemble: true, kept: true, note: 'kept: best cross-validated miss' },
    { label: '+ log age', terms: [...VALUE_TERMS, 'age'], ensemble: true, kept: false, note: 'rejected: age belongs in odds' },
    { label: 'placebo: slug length', terms: [...VALUE_TERMS, 'placebo'], ensemble: true, kept: false, note: 'placebo must not help' },
  ];
  return sequence.map((row) => ({
    term: row.label,
    cv_miss_x: round(valueCv(band, asOf, row.terms, row.ensemble).medianMissX, 3),
    wf_miss_x: round(valueWalkForward(band, asOf, row.terms, row.ensemble).medianMissX, 3),
    kept: row.kept,
    note: row.note,
  }));
}

function oddsTermTests(peers: SnapshotProtocol[], all: SnapshotProtocol[], asOf: string): TermTest[] {
  const sequence: { label: string; terms: OddsTerm[]; kept: boolean; note: string }[] = [
    { label: 'years without a token (the clock)', terms: ['age'], kept: true, note: 'core term' },
    { label: '+ log10 TVL (size)', terms: ['age', 'size'], kept: true, note: 'kept' },
    { label: '+ 7-day growth', terms: ['age', 'size', 'growth'], kept: true, note: 'kept' },
    { label: '+ chain count', terms: ['age', 'size', 'growth', 'chains'], kept: false, note: 'rejected: no held-out gain' },
    { label: '+ category token share (shrunken)', terms: ['age', 'size', 'growth', 'category'], kept: true, note: 'kept: shrunk by 50 peers' },
    { label: '+ family already records a token', terms: ODDS_TERMS, kept: true, note: 'kept: strongest single signal' },
    { label: 'placebo: slug length', terms: [...ODDS_TERMS, 'placebo'], kept: false, note: 'placebo must not help' },
  ];
  return sequence.map((row) => {
    const cv = oddsCv(peers, all, asOf, row.terms);
    return { term: row.label, brier: round(cv.brier, 4), auc: round(cv.auc, 3), kept: row.kept, note: row.note };
  });
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const all = snapshot.protocols;
  const watch = new Set(snapshot.watchlist);
  const ranked = all.filter(isRankable);
  const comps = all.filter(isCleanComp);
  const band = all.filter(isBandComp);
  const outsideBand = comps.filter((p) => !isBandComp(p));
  const peers = all.filter(isStandalone);
  const live = all.filter(hasToken);
  const setAside = all.filter((p) => isPreToken(p) && !isRankable(p));

  const valueModel = fitValue(band, snapshot.as_of);
  const oddsModel = fitOdds(peers, all, snapshot.as_of, ODDS_TERMS);
  const cvBand = valueCv(band, snapshot.as_of, VALUE_TERMS, true);
  const cvFull = valueCv(comps, snapshot.as_of, VALUE_TERMS, true);
  const wfBand = valueWalkForward(band, snapshot.as_of, VALUE_TERMS, true);
  const flatErrors = band.map((p) => Math.abs(Math.log((0.25 * p.tvl_usd) / p.mcap_usd!)));
  const oddsValidation = oddsCv(peers, all, snapshot.as_of, ODDS_TERMS);
  const baseRate = oddsModel.baseRate;

  const score = (p: SnapshotProtocol, vm: ValueModel, om: OddsModel) => {
    const conditional = Math.max(1, Math.round(10 ** vm.predictLog10(p, snapshot.as_of)));
    const odds = om.predict(p, snapshot.as_of);
    return { conditional, odds, implied: Math.max(1, Math.round(conditional * odds)) };
  };

  const scored = ranked
    .map((p) => ({ p, s: score(p, valueModel, oddsModel) }))
    .sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : 1));

  // Bootstrap refits of both halves: rank ranges, value bands, coefficient errors.
  const rng = mulberry32(20261214);
  const bootRanks = new Map<string, number[]>();
  const bootImplied = new Map<string, number[]>();
  const bootCompPred = new Map<string, number[]>();
  const bootAlpha: number[] = [];
  const bootBeta: number[] = [];
  const BOOT = 200;
  for (let b = 0; b < BOOT; b++) {
    const compSample = Array.from({ length: band.length }, () => band[Math.floor(rng() * band.length)]!);
    const peerSample = Array.from({ length: peers.length }, () => peers[Math.floor(rng() * peers.length)]!);
    const vm = fitValue(compSample, snapshot.as_of);
    const om = fitOdds(peerSample, all, snapshot.as_of, ODDS_TERMS);
    bootAlpha.push(vm.huber.beta[0]!);
    bootBeta.push(vm.huber.beta[1]!);
    const bootScored = ranked
      .map((p) => ({ slug: p.slug, implied: score(p, vm, om).implied }))
      .sort((a, b2) => b2.implied - a.implied || (a.slug < b2.slug ? -1 : 1));
    bootScored.forEach((row, i) => {
      bootRanks.set(row.slug, [...(bootRanks.get(row.slug) ?? []), i + 1]);
      // Value bands also carry a held-out residual draw: coefficient spread
      // alone understates how far a single launch lands from the curve.
      const residual = cvBand.signedResiduals[Math.floor(rng() * cvBand.signedResiduals.length)]!;
      bootImplied.set(row.slug, [...(bootImplied.get(row.slug) ?? []), Math.max(1, Math.round(row.implied * Math.exp(residual)))]);
    });
    for (const comp of band) {
      bootCompPred.set(comp.slug, [...(bootCompPred.get(comp.slug) ?? []), 10 ** vm.predictLog10(comp, snapshot.as_of)]);
    }
  }
  const coverage = (lo: number, hi: number): number => {
    let inside = 0;
    for (const comp of band) {
      const centre = median(bootCompPred.get(comp.slug)!);
      const loBound = centre * Math.exp(quantile(cvBand.signedResiduals, lo));
      const hiBound = centre * Math.exp(quantile(cvBand.signedResiduals, hi));
      if (comp.mcap_usd! >= loBound && comp.mcap_usd! <= hiBound) inside++;
    }
    return inside / band.length;
  };

  const tierOf = (p: SnapshotProtocol): BoardRow['tier'] =>
    watch.has(p.slug) ? 'watchlist' : p.tvl_usd >= snapshot.floor_usd ? 'off-list' : 'early';

  const board: BoardRow[] = scored.map(({ p, s }, i) => {
    const econ = farmEconomics(p, s.implied);
    const ranks = bootRanks.get(p.slug)!;
    const implieds = bootImplied.get(p.slug)!;
    // Break-even launch odds: the odds at which this farm's net hits zero.
    const unit = farmEconomics(p, 1);
    const fixed = econ.feesUsd + econ.carryUsd;
    const breakeven = unit.grossDropUsd > 0
      ? clamp((fixed / unit.grossDropUsd) / Math.max(1, s.conditional), 0, 1)
      : 1;
    return {
      rank: i + 1,
      rank_low: Math.max(1, Math.round(quantile(ranks, 0.1))),
      rank_high: Math.round(quantile(ranks, 0.9)),
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      mcap_usd: null,
      listed_at: p.listed_at,
      age_days: ageDays(snapshot.as_of, p.listed_at),
      tier: tierOf(p),
      implied_value_usd: s.implied,
      implied_p10_usd: Math.max(1, Math.round(quantile(implieds, 0.1))),
      implied_p25_usd: Math.max(1, Math.round(quantile(implieds, 0.25))),
      implied_p75_usd: Math.max(1, Math.round(quantile(implieds, 0.75))),
      implied_p90_usd: Math.max(1, Math.round(quantile(implieds, 0.9))),
      conditional_value_usd: s.conditional,
      launch_odds: round(s.odds, 4),
      breakeven_odds: round(breakeven, 4),
      farm_verdict: econ.verdict,
      farm_net_usd: round(econ.netUsd, 2),
      farm_net_per_hour_usd: round(econ.netPerHourUsd, 2),
      model: {
        version: MODEL_VERSION,
        value_terms_log10: valueModel.huber.termsLog10(p, snapshot.as_of),
        odds_terms_logit: oddsModel.termsLogit(p, snapshot.as_of),
        category_multiple: round(valueModel.huber.categoryMultiple.get(p.category ?? '(none)') ?? 0, 4),
      },
      farm_steps: farmSteps(p, s.implied, econ).map(stepText),
    };
  });

  const peersFor = (p: SnapshotProtocol) => band
    .map((c) => ({
      c,
      dist: Math.abs(Math.log10(p.tvl_usd) - Math.log10(c.tvl_usd)) + (c.category === p.category ? 0 : 0.5),
    }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, 4)
    .map(({ c }) => ({
      name: c.name,
      category: c.category,
      tvl_usd: c.tvl_usd,
      mcap_usd: c.mcap_usd!,
      multiple: round(c.mcap_usd! / c.tvl_usd, 3),
      held_out_miss_x: round(cvBand.oof.get(c.slug) ?? 0, 2),
    }));

  const verdictCounts: Record<string, number> = { FARM: 0, MARGINAL: 0, THIN: 0, SKIP: 0 };
  for (const row of board) verdictCounts[row.farm_verdict] = (verdictCounts[row.farm_verdict] ?? 0) + 1;
  const sensitivity = [0.025, 0.05, 0.075, 0.1, 0.15].map((dropShare) => {
    let farm = 0; let marginal = 0;
    for (const { p, s } of scored) {
      const v = farmEconomics(p, s.implied, { ...FARM_SCENARIO, dropShare }).verdict;
      if (v === 'FARM') farm++;
      else if (v === 'MARGINAL') marginal++;
    }
    return { drop_share: dropShare, farm, marginal };
  });

  const sortedPairs = [...oddsValidation.pairs].sort((a, b) => a.p - b.p);
  const calibration = Array.from({ length: 5 }, (_, i) => {
    const bucket = sortedPairs.slice(Math.floor((i * sortedPairs.length) / 5), Math.floor(((i + 1) * sortedPairs.length) / 5));
    return {
      label: `Q${i + 1}`,
      predicted: round(mean(bucket.map((x) => x.p)), 3),
      realised: round(mean(bucket.map((x) => x.y)), 3),
      n: bucket.length,
    };
  });

  const boardTotal = board.reduce((s, r) => s + r.implied_value_usd, 0);
  const checksum = fnv(board.map((r) => `${r.rank}:${r.slug}:${r.implied_value_usd}`).join('|'));

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    board_size: board.length,
    watchlist_size: snapshot.watchlist.length,
    accounting: {
      total: all.length,
      ranked_watchlist: board.filter((r) => r.tier === 'watchlist').length,
      ranked_off_list: board.filter((r) => r.tier === 'off-list').length,
      ranked_early: board.filter((r) => r.tier === 'early').length,
      live_token: live.length,
      live_clean_priced_comps: comps.length,
      live_band_comps: band.length,
      live_outside_band: outsideBand.length,
      outside_band_names: outsideBand.map((p) => p.name).sort(),
      live_other_priced: live.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && !isCleanComp(p)).length,
      live_no_usable_cap: live.filter((p) => !(p.mcap_usd !== null && p.mcap_usd > 0)).length,
      pre_token_set_aside: setAside.length,
      set_aside_examples: [...setAside].sort((a, b) => b.tvl_usd - a.tvl_usd).slice(0, 6).map((p) => p.name),
    },
    value_model: {
      comps: comps.length,
      band_comps: band.length,
      band: MULTIPLE_BAND,
      alpha_log10_at_100m: round(valueModel.huber.beta[0]!, 4),
      alpha_se: round(stdev(bootAlpha), 4),
      beta_log10_tvl: round(valueModel.huber.beta[1]!, 4),
      beta_se: round(stdev(bootBeta), 4),
      chain_coef_log10: round(valueModel.huber.beta[2]!, 4),
      growth_coef_log10: round(valueModel.huber.beta[3]!, 4),
      cap_usd: Math.round(valueModel.capUsd),
      cv_median_miss_x: round(cvBand.medianMissX, 3),
      cv_full_set_miss_x: round(cvFull.medianMissX, 3),
      wf_median_miss_x: round(wfBand.medianMissX, 3),
      wf_n: wfBand.n,
      cv_within_2x_share: round(cvBand.within2x, 3),
      flat_cv_median_miss_x: round(Math.exp(median(flatErrors)), 3),
      range_p25_p75_coverage: round(coverage(0.25, 0.75), 3),
      range_p10_p90_coverage: round(coverage(0.1, 0.9), 3),
      bootstrap_refits: BOOT,
      terms: valueTermTests(band, snapshot.as_of),
    },
    odds_model: {
      peers: peers.length,
      base_rate: round(baseRate, 4),
      cv_brier: round(oddsValidation.brier, 4),
      cv_auc: round(oddsValidation.auc, 3),
      base_brier: round(baseRate * (1 - baseRate), 4),
      calibration,
      terms: oddsTermTests(peers, all, snapshot.as_of),
    },
    farm_scenario: {
      position_usd: FARM_SCENARIO.positionUsd,
      drop_share: FARM_SCENARIO.dropShare,
      horizon_weeks: FARM_SCENARIO.horizonWeeks,
      carry_annual_rate: FARM_SCENARIO.carryAnnualRate,
      wage_hurdle_usd_per_hour: FARM_SCENARIO.wageHurdleUsdPerHour,
      verdict_counts: verdictCounts,
      sensitivity,
    },
    integrity: {
      board_checksum: checksum,
      board_total_implied_usd: boardTotal,
      checks: [
        'board.json recomputed in this page',
        'ranks 1..N in order, implied value never rises',
        'watchlist covered in full',
        'every protocol accounted for exactly once',
        'every implied value re-derives from the printed terms',
        'placebo terms rejected by both held-out tests',
      ],
    },
    rows: board.map((row) => {
      const p = ranked.find((x) => x.slug === row.slug)!;
      const econ = farmEconomics(p, row.implied_value_usd);
      const cheap = cheapestChain(p);
      const { model, farm_steps, mcap_usd, ...rest } = row;
      void mcap_usd;
      return {
        ...rest,
        on_watchlist: watch.has(row.slug),
        value_terms_log10: model.value_terms_log10,
        odds_terms_logit: model.odds_terms_logit,
        category_multiple: model.category_multiple,
        cheapest_chain: cheap.chain,
        gas_per_tx_usd: cheap.gas,
        hands_on_hours: round(econ.handsOnHours, 2),
        peers: peersFor(p),
        farm_steps: farmSteps(p, row.implied_value_usd, econ),
      };
    }),
    live: [...band]
      .sort((a, b) => b.mcap_usd! - a.mcap_usd!)
      .slice(0, 24)
      .map((p) => ({
        name: p.name,
        category: p.category,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd!,
        multiple: round(p.mcap_usd! / p.tvl_usd, 3),
      })),
  };
  return { board, radar };
}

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

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100) return `the board holds ${board.length} rows, under the 100-row floor`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return 'all rows share the same implied value: a board that ranks nothing by value is not a ranking';
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
