// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds pre-token
// protocols below the watchlist floor: the early rows the radar exists to find. A protocol is pre-token when
// its index entry records no token (no market cap, no CoinGecko id, no symbol); the snapshot's live-token
// protocols are kept apart and shown as the market's own values, never mixed into the ranked board.
//
// IMPLIED VALUE
//
//   multiple = the market's own answer, read off the snapshot
//   growth   = clamp(change_7d, -60, +120) per cent
//   runway   = 0.55 + min(age_days, 1460) / 1460 x 0.75        (age_days unknown: 365)
//   implied  = max(1, round( tvl_usd x multiple x (1 + growth/100 x 0.5) x runway ))
//
// THE MULTIPLE IS NOT ASSUMED. The snapshot carries 128 protocols that already trade, each with both a
// TVL and a market cap. For those, mcap_usd / tvl_usd is the market's own verdict on what a dollar of that
// kind of TVL is worth as a token — no one has to guess it. Grouping those ratios by DefiLlama's category
// gives an empirical multiple per business model, and it varies by an order of magnitude: liquid staking
// tokens trade near 0.04x their TVL, canonical bridges near 0.75x, because one passes yield through and the
// other holds value that a token can claim. A category with few live members is shrunk toward the whole
// universe's median in proportion to its sample, so a single outlier cannot define a category:
//
//   multiple(c) = (n_c x median_c + PRIOR_WEIGHT x globalMedian) / (n_c + PRIOR_WEIGHT)
//
// Every figure in that line comes from the snapshot. The only stated constants are PRIOR_WEIGHT (how much
// evidence a new category needs before it outvotes the universe), the growth weight, the runway ramp and
// the clamps — and the dashboard prints all of them.
//
// WHY A RUNWAY FACTOR. A protocol that has run for years without issuing a token has accumulated the
// activity a launch would have to reward; the longer it has run, the more record there is to reward. A
// protocol listed last month has little. The factor rises with age to a cap of four years.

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

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  runway_floor: number;
  runway_range: number;
  runway_days: number;
  unknown_age_days: number;
  prior_weight: number;
  /** How many live samples a category needs before its own median is trusted over the universe median. */
  min_samples: number;
  /** The most any single live protocol's mcap/TVL may count for, so one outlier cannot define a category. */
  ratio_cap: number;
  multiple_floor: number;
  multiple_cap: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  runway_floor: 0.55,
  runway_range: 0.75,
  runway_days: 1460,
  unknown_age_days: 365,
  prior_weight: 10,
  min_samples: 3,
  ratio_cap: 3,
  multiple_floor: 0.02,
  multiple_cap: 1.5,
};

/** One category's evidence: the live-token ratios it was measured from, and the multiple they give. */
export interface CategoryEvidence {
  category: string;
  /** How many protocols of this category already trade, and so carry both a TVL and a market cap. */
  samples: number;
  /** The median mcap/TVL of those samples, or null when none trades. */
  median: number | null;
  /** The multiple the model uses, after shrinkage toward the universe median and the clamps. */
  multiple: number;
}

/** The whole derivation, as the dashboard shows it. */
export interface Multiples {
  /** How many protocols in the snapshot carry both a TVL and a market cap. */
  live_with_tvl: number;
  /** The median mcap/TVL across all of them: what a new category is shrunk toward. */
  global_median: number;
  categories: CategoryEvidence[];
}

const DAY_MS = 86_400_000;

/** The median of a non-empty list, else null. */
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A category's key: DefiLlama's own name, or one placeholder for the protocols it names none for. */
export function categoryKey(category: string | null): string {
  return category ?? 'Uncategorised';
}

/**
 * Derive every category's multiple from the snapshot's own live-token protocols. A protocol counts when it
 * has a token with a market cap and a TVL above zero; its ratio is mcap/TVL. Each category's median is
 * shrunk toward the universe median by PRIOR_WEIGHT pseudo-samples, then clamped.
 */
export function deriveMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): Multiples {
  const ratios = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    // One very small protocol with a very large market cap can read as a huge ratio; cap what any single
    // record may contribute, so the median is not steered by an outlier in a small category.
    const ratio = Math.min(model.ratio_cap, p.mcap_usd / p.tvl_usd);
    all.push(ratio);
    const key = categoryKey(p.category);
    if (!ratios.has(key)) ratios.set(key, []);
    ratios.get(key)!.push(ratio);
  }
  const globalMedian = median(all) ?? 0.2;
  const categories: CategoryEvidence[] = [...ratios.entries()].map(([category, values]) => {
    const own = median(values);
    const n = values.length;
    // A category needs min_samples live members before its own median outvotes the universe; below that it
    // is the universe median, which is what an unmeasured category gets too.
    const trusted = own !== null && n >= model.min_samples;
    const shrunk = trusted ? (n * own + model.prior_weight * globalMedian) / (n + model.prior_weight) : globalMedian;
    return {
      category,
      samples: n,
      median: own === null ? null : round4(own),
      multiple: round4(Math.min(model.multiple_cap, Math.max(model.multiple_floor, shrunk))),
    };
  });
  categories.sort((a, b) => b.samples - a.samples || (a.category < b.category ? -1 : 1));
  return { live_with_tvl: all.length, global_median: round4(globalMedian), categories };
}

/** The multiple a category earns: its shrunk evidence, else the universe median. */
export function multipleFor(multiples: Multiples, category: string | null, model: ModelConstants = MODEL): number {
  const key = categoryKey(category);
  const found = multiples.categories.find((c) => c.category === key);
  const value = found === undefined ? multiples.global_median : found.multiple;
  return Math.min(model.multiple_cap, Math.max(model.multiple_floor, value));
}

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-3-empirical';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 260;

/** How many live-token protocols the Live token view carries, by market cap. */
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
    category_multiple: number;
    category_samples: number;
    growth_pct: number;
    growth_multiplier: number;
    runway_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with the farm plan generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  category_multiple: number;
  category_samples: number;
  growth_multiplier: number;
  runway_multiplier: number;
  /** Whether the snapshot's watchlist names this protocol, so the page can show the coverage it claims. */
  watchlisted: boolean;
  /** How likely this protocol is to issue a token at all, 0 to 100, from its own figures. */
  airdrop_score: number;
  /** Why it scored what it scored: the signals that moved it, strongest first. */
  airdrop_signals: AirdropSignal[];
  /** The score band's plain-language reading. */
  airdrop_band: string;
}

/** One signal behind a row's airdrop score: what was measured and what it did to the score. */
export interface AirdropSignal {
  label: string;
  /** What the snapshot says. */
  value: string;
  /** The points this signal contributed (may be negative). */
  points: number;
}

/**
 * An airdrop-likelihood score, 0 to 100, from the snapshot's own figures only.
 *
 * A value ranking says what a launch would be worth; it says nothing about whether one will happen. The
 * two are different questions and a farmer needs both. The score below reads four things a protocol cannot
 * fake and a token drop usually follows:
 *
 *   size      a protocol below the watchlist floor is unlikely to be worth the legal and market cost of a
 *             token at all. The signal rises with TVL against the floor and saturates at four times it.
 *   runway    a protocol that has run for years with no token has the activity record a drop would have to
 *             reward, and a team that has kept the option open this long usually uses it. Rises to 4 years.
 *   traction  a protocol whose TVL is growing is one whose team has something to capitalise. Clamped at
 *             +50%, since a single explosive week is noise, and negative growth costs points.
 *   position  a protocol that already has a token is out of scope by construction; one that records no
 *             token is the whole point. This is the gate, not a nudge.
 *
 * The weights are stated and printed on the page. Nothing is a list of names: the same function scores
 * every row from its own record, so the ranking is auditable line by line.
 */
export function airdropScore(protocol: SnapshotProtocol, asOf: string, floorUsd: number): { score: number; signals: AirdropSignal[]; band: string } {
  const signals: AirdropSignal[] = [];
  let score = 0;

  // Size: TVL against the watchlist floor, saturating at four times the floor.
  const ratio = floorUsd > 0 ? protocol.tvl_usd / floorUsd : 0;
  const sizePoints = Math.round(Math.min(1, ratio / 4) * 40);
  score += sizePoints;
  signals.push({
    label: 'Size against the floor',
    value: `${ratio.toFixed(2)}× the ${(floorUsd / 1e6).toFixed(0)}M floor`,
    points: sizePoints,
  });

  // Runway: how long it has run with no token, saturating at four years.
  const age = ageDays(asOf, protocol.listed_at);
  const runwayYears = age === null ? null : age / 365;
  const runwayPoints = Math.round(Math.min(1, (age ?? 365) / 1460) * 30);
  score += runwayPoints;
  signals.push({
    label: 'Runway with no token',
    value: runwayYears === null ? 'listing date unknown, counted as one year' : `${runwayYears.toFixed(1)} years`,
    points: runwayPoints,
  });

  // Traction: seven-day TVL growth, clamped to +50% so one explosive week cannot carry a row.
  const growth = protocol.change_7d;
  const clamped = growth === null ? 0 : Math.min(50, Math.max(-50, growth));
  const tractionPoints = Math.round((clamped / 50) * 20);
  score += tractionPoints;
  signals.push({
    label: 'Seven-day traction',
    value: growth === null ? 'no figure reported' : `${growth.toFixed(1)}%`,
    points: tractionPoints,
  });

  // Position: the gate. A protocol that records no token is the subject; one that trades is not.
  const preToken = isPreToken(protocol);
  const positionPoints = preToken ? 10 : -100;
  score += positionPoints;
  signals.push({
    label: 'Token position',
    value: preToken ? 'records no token' : `already trades (${protocol.symbol ?? 'a token'})`,
    points: positionPoints,
  });

  const final = Math.max(0, Math.min(100, score));
  const band = final >= 80 ? 'Very likely' : final >= 60 ? 'Likely' : final >= 40 ? 'Possible' : final >= 20 ? 'Unlikely' : 'Very unlikely';
  return { score: final, signals, band };
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  /** The market's own multiple on this protocol: mcap / TVL, or null when it has no market cap. */
  market_multiple: number | null;
}

/** Everything the dashboard needs: the board, the live set, the derivation, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  multiples: Multiples;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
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

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The three multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  multiples: Multiples,
): { implied: number; multiple: number; samples: number; growthPct: number; growthMult: number; runwayMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const multiple = multipleFor(multiples, protocol.category, model);
  const found = multiples.categories.find((c) => c.category === categoryKey(protocol.category));
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const runwayMult =
    model.runway_floor + (Math.min(Math.max(ageForModel, 0), model.runway_days) / model.runway_days) * model.runway_range;
  const implied = Math.max(1, Math.round(protocol.tvl_usd * multiple * growthMult * runwayMult));
  return { implied, multiple, samples: found === undefined ? 0 : found.samples, growthPct, growthMult, runwayMult, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/**
 * The categories the house's watchlist rules exclude. This board applies the house's definition of "still
 * waiting on a launch of its own" and then removes only its SIZE floor, so the rule is applied consistently
 * one way or the other. A bridge holds value that already trades (Base Bridge, USDT0), a liquid-staking
 * receipt is the chain's staking asset with a wrapper, and an exchange is not going to issue a launch token
 * of its own; ranking those as pre-token launches would put WBTC and Robinhood at the top of a radar whose
 * whole purpose is to find the protocols that have NOT issued anything yet.
 */
const NOT_A_LAUNCH_CATEGORY = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** A whole word in a protocol's name that marks it a wrapped or staked product of something that trades. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** The exchanges whose own products are not independent launches. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a protocol is still waiting on a launch of its own: the house's watchlist definition, with no size
 * floor. It records no token, its name is not a version of another protocol, its category is not a bridge or
 * a staking receipt, its name carries no wrapped/staked/staking word, and it is not an exchange's product.
 * WBTC is Bitcoin on Ethereum and Binance Bitcoin is Binance's; neither is awaiting a launch.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (p.category !== null && NOT_A_LAUNCH_CATEGORY.has(p.category)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  return !EXCHANGE_PREFIXES.some((prefix) => p.name.startsWith(prefix));
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL, multiples?: Multiples): BoardRow[] {
  const evidence = multiples ?? deriveMultiples(snapshot, model);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but the
  // board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The radar beyond the watchlist. The watchlist is the house's line at a size, drawn with its own
  // exclusions; it is a floor, never a ceiling. So every OTHER pre-token protocol the snapshot carries is
  // ranked too, above the floor as well as below it: a protocol that records no token and is not an
  // exchange is exactly the subject this radar exists to find, whatever its TVL. Capping the early set by
  // TVL would hide the smaller ones the house's floor already hides, which is the one thing a radar must
  // not do. The cap is only the gate's 4,000-row ceiling.
  const beyond = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, Math.max(0, 4000 - chosen.size));
  for (const p of beyond) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => ({ p, ...impliedValue(p, snapshot.as_of, model, evidence) }));
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      category_multiple: round4(s.multiple),
      category_samples: s.samples,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      runway_multiplier: round4(s.runwayMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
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
  if (p.tvl_usd >= 5_000_000_000) return 400;
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 100_000_000) return 150;
  return 100;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** What the protocol's category makes a farmer do, with the mechanics that category actually rewards. */
interface Mechanics {
  /** The qualifying action, in the words a farmer can follow. */
  action: (name: string, chain: string, capital: number) => string;
  /** A second, cheaper action that keeps the wallet in the protocol's own record. */
  upkeep: string;
  /** What can go wrong, and what to watch. */
  risk: string;
}

const LENDING: Mechanics = {
  action: (n, c, k) => `Supply $${k} of USDC to ${n} on ${c}, then borrow 30% of it against the deposit and supply that too, so the position is live in two markets.`,
  upkeep: 'One repay-and-redraw each week keeps the borrow side counted without touching the deposit.',
  risk: 'Watch the borrow rate: if it passes the supply rate, close the loop and stay in the deposit alone.',
};

const DEX: Mechanics = {
  action: (n, c, k) => `Provide $${k} as a 50/50 USDC-and-major pair to ${n}'s deepest pool on ${c}, inside the range the pool has traded for the last week.`,
  upkeep: 'Rebalance the range once a week when price leaves it, and claim fees into the position rather than to the wallet.',
  risk: 'Impermanent loss is the real cost; size the position so a 20% move costs less than the expected reward.',
};

const PERPS: Mechanics = {
  action: (n, c, k) => `Deposit $${k} of USDC as margin on ${n} on ${c} and trade one small round trip a week at under 2x leverage.`,
  upkeep: 'Volume, not size, is what counts: a few small round trips a week beat one large position.',
  risk: 'Never leave more margin than you can lose; a liquidation wipes the record you were farming.',
};

const BRIDGE: Mechanics = {
  action: (n, c, k) => `Bridge $${k} of USDC to ${c} through ${n} and use the bridged funds in that chain's main lending market for a week before bridging back.`,
  upkeep: 'Repeat the round trip monthly so both directions of the bridge are in its record.',
  risk: 'Bridge risk is contract risk: never move more than you would leave for a month.',
};

const STAKING: Mechanics = {
  action: (n, c, k) => `Stake $${k} of the chain's staking asset through ${n} on ${c} and keep the receipt token rather than selling it.`,
  upkeep: 'Leave the receipt in the protocol, not in a wallet: the position, not the balance, is what is counted.',
  risk: 'Check the validator set and the slashing record before committing; a slashed position is a total loss.',
};

/** A risk curator does not take a deposit of its own: it runs vaults on other people's markets. */
const CURATOR: Mechanics = {
  action: (n, c, k) => `Supply $${k} of USDC to a vault ${n} curates on ${c}, through that vault's own deposit page, and keep the vault shares rather than the underlying.`,
  upkeep: 'Do not move the shares; instead supply once more to a second vault the same curator runs, so both are in its record.',
  risk: 'Read which markets the curator allocates to and its fee before depositing; a curator can move your funds to a thinner market.',
};

const ALLOCATOR: Mechanics = {
  action: (n, c, k) => `Deposit $${k} of USDC into a ${n} strategy on ${c} and keep the receipt token it issues.`,
  upkeep: 'Claim the strategy rewards to the same wallet and leave them there, so the balance and the position both show.',
  risk: 'Ask which venues the allocator routes to; an allocator with one venue is that venue with an extra fee.',
};

const RWA: Mechanics = {
  action: (n, c, k) => `Open ${n}'s subscription page on ${c}, complete its investor check, and subscribe $${k} of the tokenised asset, keeping the minimum holding it requires.`,
  upkeep: 'Hold through the next distribution date; a redemption inside the first period usually forfeits the accrual.',
  risk: 'These are permissioned instruments: check the lock-up, the transfer restrictions and who the issuer is before subscribing.',
};

const CDP: Mechanics = {
  action: (n, c, k) => `Deposit $${k} of collateral into ${n} on ${c} and mint about 40% of its value in the protocol's stable, then hold the stable rather than selling it.`,
  upkeep: 'Repay and re-mint a small slice each month so both sides of the position stay in the record.',
  risk: 'Watch the collateral ratio: a 20% fall in the collateral can liquidate the position and end the record.',
};

const BASIS: Mechanics = {
  action: (n, c, k) => `Deposit $${k} of USDC into ${n}'s basis strategy on ${c} and leave it through at least one funding period.`,
  upkeep: 'Keep the position open across a funding flip; the strategy earns on the spread, not on a single day.',
  risk: 'The trade is only as safe as its venue: read which exchange the hedge sits on and what happens if it halts.',
};

const CHAIN: Mechanics = {
  action: (n, c, k) => `Bridge $${k} of USDC onto ${n}, swap half for the chain's gas token, and use both in its main lending market for a month.`,
  upkeep: 'Do one swap and one supply each month so the wallet is active on the chain, not only bridged to it.',
  risk: 'A new chain carries bridge and sequencer risk; keep the position small enough to abandon.',
};

const PAYMENTS: Mechanics = {
  action: (n, c, k) => `Route $${k} of a real payment through ${n} on ${c} and settle it end to end, rather than only opening an account.`,
  upkeep: 'Send one small payment a month through the same route so the volume recurs.',
  risk: 'Check the settlement asset and the counterparty before moving size; a payment rail fails at the settlement step.',
};

const RESTAKING: Mechanics = {
  action: (n, c, k) => `Restake $${k} of the chain's staking asset through ${n} on ${c}, choosing one operator by name, and keep the receipt.`,
  upkeep: 'Leave the receipt with the operator rather than in a wallet; the delegation, not the balance, is what counts.',
  risk: 'Restaking adds slashing conditions on top of staking; pick an operator whose record you can read.',
};

const VAULT: Mechanics = {
  action: (n, c, k) => `Deposit $${k} of USDC into a ${n} vault on ${c} with a curator you can name, and keep the vault shares.`,
  upkeep: 'Move the shares to a second vault once a month so both curators see the wallet.',
  risk: "Read the vault's fee and its withdrawal delay before depositing; some lock funds for days.",
};

const GENERIC: Mechanics = {
  action: (n, c, k) => `Deposit $${k} of USDC into ${n} on ${c} and keep the position open.`,
  upkeep: 'One small action a week — a deposit, a claim or a vote — keeps the wallet in the protocol record.',
  risk: 'Check the protocol has an audit and a live withdrawals page before committing capital.',
};

/**
 * The mechanics a protocol's category earns. Most specific first: a curator is not a vault, an allocator is
 * not a lending market, and a chain is not a bridge.
 */
export function mechanicsFor(category: string | null): Mechanics {
  const c = (category ?? '').toLowerCase();
  if (/risk curator/.test(c)) return CURATOR;
  if (/allocator/.test(c)) return ALLOCATOR;
  if (/perpetual|derivative|options/.test(c)) return PERPS;
  if (/basis trading/.test(c)) return BASIS;
  if (/rwa|real world/.test(c)) return RWA;
  if (/cdp|collateral market/.test(c)) return CDP;
  if (/dex|amm|exchange/.test(c)) return DEX;
  if (/restak/.test(c)) return RESTAKING;
  if (/lending/.test(c)) return LENDING;
  if (/bridge|canonical/.test(c)) return BRIDGE;
  if (/staking/.test(c)) return STAKING;
  if (/chain\b|l1|l2|rollup/.test(c)) return CHAIN;
  if (/payment/.test(c)) return PAYMENTS;
  if (/curator|vault|yield|farm/.test(c)) return VAULT;
  return GENERIC;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. The plan is derived from the
 * protocol's own record (category, chains, TVL, age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const m = mechanicsFor(p.category);
  const gas = capital >= 250 ? 8 : 4;
  // How big the position is against the protocol itself: a concrete size, not a slogan.
  const shareBps = p.tvl_usd > 0 ? Math.max(1, Math.round((capital / p.tvl_usd) * 1e6) / 100) : null;
  const tvlText = p.tvl_usd >= 1e9 ? `$${(p.tvl_usd / 1e9).toFixed(2)}B` : `$${Math.round(p.tvl_usd / 1e6)}M`;
  const sizeNote =
    shareBps === null ? '' : ` — ${shareBps} basis point${shareBps === 1 ? '' : 's'} of its ${tvlText} TVL`;
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: m.action(p.name, chain, capital),
      cost: `$${capital} of capital${sizeNote}, and about $${gas} of gas`,
      time: '15 minutes to set up',
    },
    { text: m.upkeep, cost: 'about $2 of gas a week', time: '10 minutes a week' },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    { text: m.risk, cost: 'nothing to check, and never pay to claim', time: '10 minutes to review' },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes; write the wallet, the dates and every transaction in a farm log.`,
      cost: 'no fee to check, and nothing but the log',
      time: '15 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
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
      market_multiple: p.mcap_usd === null || p.tvl_usd <= 0 ? null : round4(p.mcap_usd / p.tvl_usd),
    }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow, watchlist: readonly string[], protocol: SnapshotProtocol, floorUsd: number, asOf: string): RadarRow {
  const airdrop = airdropScore(protocol, asOf, floorUsd);
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    category_multiple: row.model.category_multiple,
    category_samples: row.model.category_samples,
    growth_multiplier: row.model.growth_multiplier,
    runway_multiplier: row.model.runway_multiplier,
    watchlisted: watchlist.includes(row.slug),
    airdrop_score: airdrop.score,
    airdrop_signals: airdrop.signals,
    airdrop_band: airdrop.band,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const multiples = deriveMultiples(snapshot, model);
  const board = buildBoard(snapshot, model, multiples);
  const live = liveRows(snapshot);
  const index = bySlug(snapshot.protocols);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    multiples,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map((row) => radarRow(row, snapshot.watchlist, index.get(row.slug)!, snapshot.floor_usd, snapshot.as_of)),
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

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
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
