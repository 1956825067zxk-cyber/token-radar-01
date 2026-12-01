/** Core protocol record parsed from a sealed DefiLlama snapshot. */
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

/** Validated snapshot payload containing protocol metrics and watchlist slugs. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** Tunable parameters governing growth, maturity, and base scaling in radar-2. */
export interface ModelConstants {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

/** Default radar-2 valuation constants; category calibration supplies the primary scale. */
export const MODEL: ModelConstants = {
  base_multiple: 1,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
};

/** Identifier of the active valuation model. */
export const MODEL_VERSION = 'radar-2';

/** Upper bound on ranked pre-token rows; effectively uncapped for full-board coverage. */
export const EARLY_ROWS = 10000;

/** Number of top live-token benchmark rows included on the board. */
export const LIVE_ROWS = 24;

/** Regex matching versioned protocol suffixes excluded from pre-token ranking. */
export const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Per-category empirical mcap/TVL calibration entry shrunk toward the global median. */
export interface CalibrationRow {
  category: string;
  live_count: number;
  median_multiple: number | null;
  multiple: number;
}

/** Component breakdown of a protocol's implied fully-diluted valuation. */
export interface ImpliedBreakdown {
  implied: number;
  growth_pct: number;
  growth_mult: number;
  maturity_mult: number;
  breadth_mult: number;
  cat_multiple: number;
  age: number | null;
}

/** Ranked pre-token board row combining protocol data, valuation breakdown, and farm plan. */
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
    base_multiple: number;
    cat_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** Live-token reference row used to contextualize market multiples on the dashboard. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Thrown when raw snapshot JSON fails structural or semantic validation. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function parseUtcDateMs(dateText: string | null | undefined): number | null {
  if (typeof dateText !== 'string' || dateText.trim().length === 0) {
    return null;
  }
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText.trim());
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    const ms = Date.UTC(year, month - 1, day);
    const check = new Date(ms);
    if (
      check.getUTCFullYear() === year &&
      check.getUTCMonth() === month - 1 &&
      check.getUTCDate() === day
    ) {
      return ms;
    }
    return null;
  }
  const parsed = Date.parse(dateText);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Computes whole days elapsed from listedAt to asOf, clamped at 0, or null if unparseable. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  const asOfMs = parseUtcDateMs(asOf);
  const listedMs = parseUtcDateMs(listedAt);
  if (asOfMs === null || listedMs === null) {
    return null;
  }
  const wholeDays = Math.floor((asOfMs - listedMs) / 86_400_000);
  return Math.max(0, wholeDays);
}

/** Returns true when a protocol has no token market cap, CoinGecko ID, or ticker symbol. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Categories the house's own watchlist rule leaves out: a wrapped, staked or bridged product of a token that already trades is not a launch still to come. */
export const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** A whole word wrapped, staked or staking anywhere in the name. */
export const WRAPPED_WORD = /\bwrapped\b|\bstaked\b|\bstaking\b/i;

/** A name beginning with an exchange's name. */
export const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/**
 * Whether a protocol is one the board may rank: pre-token, and not a wrapped, staked or bridged
 * product of a token that already trades, not a centralised exchange, not a versioned pool.
 * The rule mirrors the snapshot's own watchlist rule, so the board never ranks WBTC, a staked-ETH
 * product or a bridge as a launch still to come: their token already trades.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  return (
    isPreToken(p) &&
    !EXCLUDED_CATEGORIES.has(p.category ?? '') &&
    !VERSIONED.test(p.name) &&
    !WRAPPED_WORD.test(p.name) &&
    !EXCHANGE_PREFIX.test(p.name)
  );
}

/**
 * Calibrates per-category mcap/TVL multiples solely from the snapshot's live-token protocols,
 * applying empirical Bayes shrinkage toward the global live median.
 */
export function calibrate(snapshot: Snapshot): {
  global_median: number;
  rows: CalibrationRow[];
} {
  const allRatios: number[] = [];
  const categoryRatios = new Map<string, number[]>();
  const allCategories = new Set<string>();

  for (const p of snapshot.protocols) {
    if (isPreToken(p)) {
      if (p.category !== null) {
        allCategories.add(p.category);
      }
      continue;
    }
    if (
      p.mcap_usd !== null &&
      Number.isFinite(p.mcap_usd) &&
      p.mcap_usd > 0 &&
      Number.isFinite(p.tvl_usd) &&
      p.tvl_usd > 0
    ) {
      const ratio = p.mcap_usd / p.tvl_usd;
      const cat = p.category ?? 'Other';
      allRatios.push(ratio);
      allCategories.add(cat);
      const bucket = categoryRatios.get(cat);
      if (bucket) {
        bucket.push(ratio);
      } else {
        categoryRatios.set(cat, [ratio]);
      }
    }
  }

  const globalMedian = allRatios.length > 0 ? medianOf(allRatios) : 0.25;
  const sortedCategories = Array.from(allCategories).sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );

  const rows: CalibrationRow[] = sortedCategories.map((category) => {
    const ratios = categoryRatios.get(category) ?? [];
    const liveCount = ratios.length;
    if (liveCount === 0) {
      return {
        category,
        live_count: 0,
        median_multiple: null,
        multiple: round4(clamp(globalMedian, 0.08, 0.8)),
      };
    }
    const medianMultiple = medianOf(ratios);
    const shrunk = (liveCount * medianMultiple + 6 * globalMedian) / (liveCount + 6);
    return {
      category,
      live_count: liveCount,
      median_multiple: medianMultiple,
      multiple: round4(clamp(shrunk, 0.08, 0.8)),
    };
  });

  return { global_median: globalMedian, rows };
}

/**
 * Computes radar-2 implied valuation from TVL, calibrated category multiple,
 * clamped 7d growth, age-based maturity ramp, and multichain breadth bonus.
 */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  calibration: { global_median: number; rows: CalibrationRow[] },
  model: ModelConstants = MODEL,
): ImpliedBreakdown {
  const growthPct = clamp(
    protocol.change_7d ?? 0,
    model.growth_floor,
    model.growth_cap,
  );
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;

  const age = ageDays(asOf, protocol.listed_at);
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) *
      model.maturity_range;

  const breadthMult =
    1 + 0.01 * Math.min(Math.max(protocol.chains.length - 1, 0), 10);

  const lookupCategory = protocol.category ?? 'Other';
  const matchedRow = calibration.rows.find((r) => r.category === lookupCategory);
  const catMultiple = matchedRow
    ? matchedRow.multiple
    : round4(clamp(calibration.global_median, 0.08, 0.8));

  const rawImplied =
    protocol.tvl_usd *
    model.base_multiple *
    catMultiple *
    growthMult *
    maturityMult *
    breadthMult;
  const implied = Math.max(1, Math.round(rawImplied));

  return {
    implied,
    growth_pct: growthPct,
    growth_mult: round4(growthMult),
    maturity_mult: round4(maturityMult),
    breadth_mult: round4(breadthMult),
    cat_multiple: round4(catMultiple),
    age,
  };
}

/** Returns top live non-CEX protocols sorted by market cap descending, then TVL descending. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => {
      const mcapDiff = (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0);
      if (mcapDiff !== 0) {
        return mcapDiff;
      }
      const tvlDiff = b.tvl_usd - a.tvl_usd;
      if (tvlDiff !== 0) {
        return tvlDiff;
      }
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    })
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: [...p.chains],
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/**
 * Builds the ranked pre-token board from watchlist slugs plus all remaining rankable
 * protocols, scored via live-market calibration and sorted by implied value descending.
 */
export function buildBoard(
  snapshot: Snapshot,
  farmSteps: (p: SnapshotProtocol, age: number | null) => string[],
  model: ModelConstants = MODEL,
): BoardRow[] {
  const bySlug = new Map<string, SnapshotProtocol>();
  for (const p of snapshot.protocols) {
    bySlug.set(p.slug, p);
  }

  const chosen: SnapshotProtocol[] = [];
  const seen = new Set<string>();

  for (const slug of snapshot.watchlist) {
    if (seen.has(slug)) {
      continue;
    }
    const protocol = bySlug.get(slug);
    if (protocol) {
      seen.add(slug);
      chosen.push(protocol);
    }
  }

  for (const p of snapshot.protocols) {
    if (!seen.has(p.slug) && isRankable(p)) {
      seen.add(p.slug);
      chosen.push(p);
    }
  }

  const calibration = calibrate(snapshot);
  const scored = chosen
    .map((protocol) => {
      const breakdown = impliedValue(protocol, snapshot.as_of, calibration, model);
      return { protocol, breakdown };
    })
    .sort((a, b) => {
      const diff = b.breakdown.implied - a.breakdown.implied;
      if (diff !== 0) {
        return diff;
      }
      return a.protocol.slug < b.protocol.slug
        ? -1
        : a.protocol.slug > b.protocol.slug
          ? 1
          : 0;
    })
    .slice(0, EARLY_ROWS);

  return scored.map(({ protocol, breakdown }, index) => ({
    rank: index + 1,
    slug: protocol.slug,
    name: protocol.name,
    category: protocol.category,
    chains: [...protocol.chains],
    tvl_usd: protocol.tvl_usd,
    change_7d: protocol.change_7d,
    mcap_usd: protocol.mcap_usd,
    listed_at: protocol.listed_at,
    gecko_id: protocol.gecko_id,
    symbol: protocol.symbol,
    token_status: 'pre-token',
    age_days: breakdown.age,
    implied_value_usd: breakdown.implied,
    model: {
      base_multiple: model.base_multiple,
      cat_multiple: breakdown.cat_multiple,
      growth_pct: breakdown.growth_pct,
      growth_multiplier: breakdown.growth_mult,
      maturity_multiplier: breakdown.maturity_mult,
      breadth_multiplier: breakdown.breadth_mult,
      age_days: breakdown.age,
    },
    farm_steps: farmSteps(protocol, breakdown.age),
  }));
}

/** Parses and strictly validates a sealed snapshot JSON payload into typed Snapshot data. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new SnapshotError(`Invalid snapshot JSON: ${msg}`);
  }

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new SnapshotError('Snapshot root must be a JSON object.');
  }

  const obj = raw as Record<string, unknown>;

  if (typeof obj.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(obj.as_of)) {
    throw new SnapshotError('Snapshot "as_of" must be a YYYY-MM-DD string.');
  }
  if (parseUtcDateMs(obj.as_of) === null) {
    throw new SnapshotError(`Snapshot "as_of" is not a valid calendar date: ${obj.as_of}`);
  }

  if (typeof obj.source !== 'string' || obj.source.trim().length === 0) {
    throw new SnapshotError('Snapshot "source" must be a non-empty string.');
  }

  if (
    typeof obj.floor_usd !== 'number' ||
    !Number.isSafeInteger(obj.floor_usd) ||
    obj.floor_usd <= 0
  ) {
    throw new SnapshotError('Snapshot "floor_usd" must be a positive safe integer.');
  }

  if (!Array.isArray(obj.protocols)) {
    throw new SnapshotError('Snapshot "protocols" must be an array.');
  }

  if (!Array.isArray(obj.watchlist)) {
    throw new SnapshotError('Snapshot "watchlist" must be an array.');
  }
  const watchlist: string[] = [];
  for (let i = 0; i < obj.watchlist.length; i++) {
    const item = obj.watchlist[i];
    if (typeof item !== 'string' || item.trim().length === 0) {
      throw new SnapshotError(`Snapshot watchlist[${i}] must be a non-empty string.`);
    }
    watchlist.push(item);
  }

  const protocols: SnapshotProtocol[] = [];
  for (let i = 0; i < obj.protocols.length; i++) {
    const entry = obj.protocols[i];
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new SnapshotError(`Snapshot protocols[${i}] must be an object.`);
    }
    const rec = entry as Record<string, unknown>;

    if (typeof rec.slug !== 'string' || rec.slug.trim().length === 0) {
      throw new SnapshotError(`Snapshot protocols[${i}].slug must be a non-empty string.`);
    }
    if (typeof rec.name !== 'string' || rec.name.trim().length === 0) {
      throw new SnapshotError(`Snapshot protocols[${i}].name must be a non-empty string.`);
    }
    if (typeof rec.tvl_usd !== 'number' || !Number.isFinite(rec.tvl_usd)) {
      throw new SnapshotError(`Snapshot protocols[${i}].tvl_usd must be a finite number.`);
    }

    const category =
      typeof rec.category === 'string' && rec.category.trim().length > 0
        ? rec.category
        : null;
    const chains = Array.isArray(rec.chains)
      ? rec.chains.filter((c): c is string => typeof c === 'string' && c.length > 0)
      : [];
    const change_7d =
      typeof rec.change_7d === 'number' && Number.isFinite(rec.change_7d)
        ? rec.change_7d
        : null;
    const mcap_usd =
      typeof rec.mcap_usd === 'number' && Number.isFinite(rec.mcap_usd)
        ? rec.mcap_usd
        : null;
    const listed_at =
      typeof rec.listed_at === 'string' && rec.listed_at.trim().length > 0
        ? rec.listed_at
        : null;
    const gecko_id =
      typeof rec.gecko_id === 'string' && rec.gecko_id.trim().length > 0
        ? rec.gecko_id
        : null;
    const symbol =
      typeof rec.symbol === 'string' && rec.symbol.trim().length > 0
        ? rec.symbol
        : null;

    protocols.push({
      slug: rec.slug,
      name: rec.name,
      category,
      chains,
      tvl_usd: rec.tvl_usd,
      change_7d,
      mcap_usd,
      listed_at,
      gecko_id,
      symbol,
    });
  }

  return {
    as_of: obj.as_of,
    source: obj.source,
    floor_usd: obj.floor_usd,
    protocols,
    watchlist,
  };
}

/** Validates board invariants against the source snapshot; returns null when valid. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const boardSlugs = new Set<string>();
  for (let i = 0; i < board.length; i++) {
    const row = board[i];
    boardSlugs.add(row.slug);

    if (row.rank !== i + 1) {
      return `Invalid rank at index ${i}: expected ${i + 1}, got ${row.rank}.`;
    }

    if (
      typeof row.implied_value_usd !== 'number' ||
      !Number.isSafeInteger(row.implied_value_usd) ||
      row.implied_value_usd <= 0
    ) {
      return `Invalid implied_value_usd for ${row.slug}: ${row.implied_value_usd}.`;
    }

    if (i > 0 && row.implied_value_usd > board[i - 1].implied_value_usd) {
      return `Non-monotonic implied_value_usd at rank ${row.rank} (${row.slug}).`;
    }

    if (
      !Array.isArray(row.farm_steps) ||
      row.farm_steps.length < 3 ||
      row.farm_steps.length > 12
    ) {
      return `Invalid farm_steps count for ${row.slug}: must be 3..12.`;
    }

    for (let j = 0; j < row.farm_steps.length; j++) {
      const step = row.farm_steps[j];
      if (typeof step !== 'string' || step.length < 20 || step.length > 600) {
        return `Invalid farm_steps[${j}] length for ${row.slug}: must be 20..600 chars.`;
      }
    }
  }

  for (const slug of snapshot.watchlist) {
    if (!boardSlugs.has(slug)) {
      return `Missing watchlist slug on board: ${slug}.`;
    }
  }

  if (board.length >= 2) {
    const first = board[0].implied_value_usd;
    const allEqual = board.every((row) => row.implied_value_usd === first);
    if (allEqual) {
      return 'All board rows have identical implied_value_usd.';
    }
  }

  return null;
}

/** Structured farming step before serialization into a board row. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** Format a FarmStep into a bounded 20..600 character instruction string. */
export function stepText(step: FarmStep): string {
  let out = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (out.length > 600) {
    out = `${out.slice(0, 597)}...`;
  }
  if (out.length < 20) {
    out += " Hold the position and check the protocol's own page.";
  }
  return out;
}

/** Primary chain label for a protocol, defaulting when chains are absent. */
export function chainOf(p: SnapshotProtocol): string {
  const first = p.chains?.[0]?.trim();
  return first ? first : 'its main chain';
}

/** Suggested test capital in USD scaled by protocol TVL. */
export function capitalFor(p: SnapshotProtocol): number {
  const tvl = p.tvl_usd ?? 0;
  if (tvl >= 5e9) return 250;
  if (tvl >= 1e9) return 150;
  if (tvl >= 1e8) return 100;
  return 50;
}

/** Minimum holding window in days based on protocol listing age. */
export function holdDaysFor(age: number | null | undefined): number {
  if (age == null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** Core category-specific setup action naming the protocol, chain, and capital. */
export function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const rawCat = (p.category ?? '').trim();
  const cat = rawCat.toLowerCase();

  if (cat.includes('risk curator') || cat.includes('curator') || cat.includes('allocator')) {
    return `Deposit $${capital} into a ${p.name} vault on ${chain} and keep the vault shares.`;
  }
  if (cat.includes('rwa')) {
    return `Mint $${capital} of the yield-bearing asset on ${p.name} on ${chain} and hold it.`;
  }
  if (cat.includes('basis trading') || cat.includes('basis')) {
    return `Open a delta-neutral basis position on ${p.name} on ${chain} with $${capital} as margin.`;
  }
  if (cat.includes('lend') || cat.includes('cdp') || cat.includes('collateral')) {
    return `Supply $${capital} of USDC on ${p.name} on ${chain} and keep the position open.`;
  }
  if (cat.includes('dex') || cat.includes('yield') || cat.includes('leveraged farm')) {
    return `Provide $${capital} of liquidity to the main pool on ${p.name} on ${chain}.`;
  }
  if (cat.includes('bridge') || cat.includes('canonical bridge')) {
    return `Bridge $${capital} of USDC through ${p.name} to ${chain} and use the bridged funds in its app.`;
  }
  if (cat.includes('staking') || cat.includes('restak')) {
    return `Stake $${capital} of the staking asset for ${chain} on ${p.name} and keep the receipt.`;
  }
  if (cat.includes('perpetual') || cat.includes('derivative')) {
    return `Deposit $${capital} of USDC as margin on ${p.name} on ${chain} and open one small hedge.`;
  }
  if (cat.includes('prediction')) {
    return `Fund ${p.name} on ${chain} with $${capital} and place one market position.`;
  }
  if (cat.includes('stable')) {
    return `Mint or deposit $${capital} of the stable asset on ${p.name} on ${chain}.`;
  }
  if (cat.includes('insurance')) {
    return `Buy $${capital} of cover on ${p.name} on ${chain} and keep the policy active.`;
  }
  if (rawCat === 'Chain') {
    return `Bridge $${capital} to ${p.name} on ${chain} and use its native apps.`;
  }
  if (cat.includes('governance')) {
    return `Acquire $${capital} of the governance asset on ${p.name} on ${chain} only if one already exists, or else deposit $${capital} and vote.`;
  }
  return `Deposit $${capital} of USDC into ${p.name} on ${chain} and keep the position open.`;
}

/** Category-specific weekly qualifying maintenance action. */
export function weeklyFor(p: SnapshotProtocol, _capital: number, chain: string): string {
  const cat = (p.category ?? '').trim().toLowerCase();

  if (cat.includes('risk curator') || cat.includes('curator') || cat.includes('allocator')) {
    return `Each week, check the rebalance note for the ${p.name} vault on ${chain} and keep the shares.`;
  }
  if (cat.includes('rwa')) {
    return `Each week, check the redemption window on ${p.name} on ${chain} and keep holding the position.`;
  }
  if (cat.includes('lend') || cat.includes('cdp') || cat.includes('collateral')) {
    return `Each week, borrow a small amount against your ${p.name} supply on ${chain}, then repay part of it.`;
  }
  if (cat.includes('dex') || cat.includes('yield') || cat.includes('leveraged farm')) {
    return `Each week, swap a small amount through the main ${p.name} pool on ${chain}.`;
  }
  if (cat.includes('bridge') || cat.includes('canonical bridge')) {
    return `Each week, bridge a small amount back or forth across ${p.name} on ${chain}.`;
  }
  if (cat.includes('staking') || cat.includes('restak')) {
    return `Each week, claim rewards on ${p.name} on ${chain} if any are available, else add a small top-up.`;
  }
  if (cat.includes('perpetual') || cat.includes('derivative')) {
    return `Each week, close and reopen one small hedge on ${p.name} on ${chain}.`;
  }
  if (cat.includes('prediction')) {
    return `Each week, settle one small market position on ${p.name} on ${chain}.`;
  }
  if (cat.includes('stable')) {
    return `Each week, mint or redeem a small amount of the stable asset on ${p.name} on ${chain}.`;
  }
  if (cat.includes('insurance')) {
    return `Each week, renew or review your cover on ${p.name} on ${chain}.`;
  }
  return `Each week, make one small deposit, swap or vote on ${p.name} on ${chain}.`;
}

/** Concrete category-specific risk reminder for the farm log step. */
export function riskFor(p: SnapshotProtocol): string {
  const cat = (p.category ?? '').trim().toLowerCase();

  if (cat.includes('risk curator') || cat.includes('curator') || cat.includes('allocator')) {
    return "Watch the vault closely because the curator's strategy can change and past vault returns do not repeat.";
  }
  if (cat.includes('rwa')) {
    return "Watch redemption windows and the issuer's backing reports before committing capital.";
  }
  if (cat.includes('basis trading') || cat.includes('basis')) {
    return 'Watch funding closely because the basis can flip negative and funding can turn against the position.';
  }
  if (cat.includes('lend') || cat.includes('cdp') || cat.includes('collateral')) {
    return 'Watch liquidation thresholds closely because positions can be liquidated when collateral prices fall.';
  }
  if (cat.includes('dex') || cat.includes('yield') || cat.includes('leveraged farm')) {
    return "Watch for impermanent loss if the pool's ratio moves significantly.";
  }
  if (cat.includes('bridge') || cat.includes('canonical bridge')) {
    return "Watch bridge limits and the destination chain's finality before transferring funds.";
  }
  if (cat.includes('staking') || cat.includes('restak')) {
    return 'Plan around unbonding delays of days to weeks before needing liquidity back.';
  }
  if (cat.includes('perpetual') || cat.includes('derivative')) {
    return 'Watch funding rates and liquidation prices closely on open margin positions.';
  }
  if (cat.includes('stable')) {
    return 'Watch liquidity closely because the peg can slip and redemptions can pause.';
  }
  if (cat.includes('prediction')) {
    return 'Size positions carefully because a market can resolve against the position.';
  }
  if (cat.includes('insurance')) {
    return "Read the terms carefully because a claim can be denied when the policy's terms are not met.";
  }
  return 'Watch smart-contract risk and only farm what you can afford to lose.';
}

/** Build the 6 structured farming steps for a protocol and listing age. */
export function farmStepList(p: SnapshotProtocol, age: number | null | undefined): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const setupGas = capital >= 150 ? 8 : 4;

  return [
    {
      text: 'Use a fresh wallet holding only farm funds and keep the seed phrase offline.',
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and about $${setupGas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: weeklyFor(p, capital, chain),
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.",
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `${riskFor(p)} Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** Build formatted step strings for a protocol and listing age. */
export function farmSteps(p: SnapshotProtocol, age: number | null | undefined): string[] {
  return farmStepList(p, age).map(stepText);
}

/** Compact dashboard row exported into the RADAR payload; farm steps ride along so the page and board.json agree. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  cat_multiple: number;
  watchlist: boolean;
  farm_steps: string[];
}

/** Map a full board row to a compact RadarRow. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category ?? 'Other',
    chains: [...row.chains],
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
    cat_multiple: row.model.cat_multiple,
    watchlist: false, // set by buildRadar, which owns the watchlist set
    farm_steps: [...row.farm_steps],
  };
}

/** Dashboard payload shape serialized for the static web view. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  global_median: number;
  calibration: CalibrationRow[];
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  excluded_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Build deterministic board rows and the compact dashboard payload from a snapshot. */
export function buildRadar(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, farmSteps, model);
  const live = liveRows(snapshot);
  // One calibration for the whole run: the same numbers score the board and fill the dashboard's table.
  const { global_median, rows: calibration } = calibrate(snapshot);

  const watchlist = new Set(snapshot.watchlist);
  const early = board.filter((row) => !watchlist.has(row.slug));
  // Pre-token protocols the board sets aside: wrapped, staked or bridged products of a token
  // that already trades, centralised exchanges and versioned pools. Shown as a count so the
  // reader sees what was left out and why.
  const excluded_size = snapshot.protocols.filter((p) => isPreToken(p) && !isRankable(p)).length;

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    global_median,
    calibration,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early.length,
    live_size: live.length,
    excluded_size,
    rows: board.map((r) => {
      const row = radarRow(r);
      row.watchlist = watchlist.has(r.slug);
      return row;
    }),
    live,
  };

  return { board, radar };
}

/** Serialize radar payload into a browser script assignment for data.js. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

