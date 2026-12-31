import {
  BookingRules,
  MarketCategory,
  MarketPeriod,
  RealStats,
  SettlementOutcome,
  SystemPreset,
  TicketLeg,
} from '../types/pxp';

// --- Formatting helpers ---

export function formatIDR(amount: number | null | undefined, showSign = false): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  const rounded = Math.round(amount);
  const abs = Math.abs(rounded);
  const formatted = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  if (rounded < 0) return `-Rp ${formatted}`;
  if (showSign && rounded > 0) return `+Rp ${formatted}`;
  return `Rp ${formatted}`;
}

export function formatNum(val: number | null | undefined, decimals = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toFixed(decimals);
}

export function formatOdds(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toFixed(2);
}

export function formatPct(val: number | null | undefined, decimals = 2, showSign = false): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const prefix = showSign && val > 0 ? '+' : '';
  return `${prefix}${val.toFixed(decimals)}%`;
}

export function formatLine(line: number | null | undefined): string {
  if (line === null || line === undefined || !Number.isFinite(line)) return '';
  return line > 0 ? `+${line}` : `${line}`;
}

export function formatMarketSelection(
  category: MarketCategory,
  selection: string,
  line: number | null,
  period: MarketPeriod
): string {
  const pPrefix = period === 'HT' ? 'HT ' : '';
  if (category === MarketCategory.ONE_X_TWO) return `${pPrefix}1X2: ${selection}`;
  if (category === MarketCategory.DOUBLE_CHANCE) return `${pPrefix}DC: ${selection}`;
  if (category === MarketCategory.DNB) return `${pPrefix}${selection}`;
  if (category === MarketCategory.ASIAN_HANDICAP) {
    return `${pPrefix}AH ${selection} ${formatLine(line)}`;
  }
  if (category === MarketCategory.OVER_UNDER) {
    return `${pPrefix}${selection} ${line ?? ''} Gol`.trim();
  }
  if (category === MarketCategory.TEAM_TOTAL_HOME) {
    return `${pPrefix}Home ${selection} ${line ?? ''}`.trim();
  }
  if (category === MarketCategory.TEAM_TOTAL_AWAY) {
    return `${pPrefix}Away ${selection} ${line ?? ''}`.trim();
  }
  if (category === MarketCategory.BTTS) return `${pPrefix}BTTS ${selection}`;
  if (category === MarketCategory.CORNERS_OU) {
    return `${pPrefix}Corners ${selection} ${line ?? ''}`.trim();
  }
  if (category === MarketCategory.CORNERS_TEAM_HOME) {
    return `${pPrefix}Home Corners ${selection} ${line ?? ''}`.trim();
  }
  if (category === MarketCategory.CORNERS_TEAM_AWAY) {
    return `${pPrefix}Away Corners ${selection} ${line ?? ''}`.trim();
  }
  if (category === MarketCategory.CORNERS_AH) {
    return `${pPrefix}Corners AH ${selection} ${formatLine(line)}`;
  }
  if (category === MarketCategory.CORNERS_1X2) return `${pPrefix}Corners 1X2: ${selection}`;
  if (category === MarketCategory.CARDS_OU) {
    return `${pPrefix}Cards ${selection} ${line ?? ''}`.trim();
  }
  if (category === MarketCategory.CARDS_AH) {
    return `${pPrefix}Cards AH ${selection} ${formatLine(line)}`;
  }
  if (category === MarketCategory.BOOKING_POINTS_OU) {
    return `${pPrefix}Booking Pts ${selection} ${line ?? ''}`.trim();
  }
  if (category === MarketCategory.HT_FT) return `HT/FT ${selection}`;
  return `${pPrefix}${selection}`;
}

export function formatKickoffWIB(iso: string, tz = 'Asia/Jakarta'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    const parts = new Intl.DateTimeFormat('id-ID', {
      timeZone: tz,
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
    return `${parts} WIB`;
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ');
  }
}

// --- Odds conversion ---

export function parseOddsInput(raw: string): { decimal: number | null; format: string } {
  const cleaned = raw.trim().replace(/,/g, '.');
  if (!cleaned) return { decimal: null, format: 'EMPTY' };

  // Fractional e.g. 17/20
  const fracMatch = cleaned.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (fracMatch) {
    const num = Number(fracMatch[1]);
    const den = Number(fracMatch[2]);
    if (den > 0 && num >= 0) {
      const dec = 1 + num / den;
      if (dec > 1.0) return { decimal: roundTo(dec, 4), format: `FRAC:${cleaned}` };
    }
    return { decimal: null, format: 'INVALID' };
  }

  // American e.g. +150 or -118 (must have explicit +/- and integer >= 100)
  const amMatch = cleaned.match(/^([+-])(\d{3,4})$/);
  if (amMatch) {
    const sign = amMatch[1];
    const val = Number(amMatch[2]);
    if (val >= 100) {
      const dec = sign === '+' ? 1 + val / 100 : 1 + 100 / val;
      return { decimal: roundTo(dec, 4), format: `US:${cleaned}` };
    }
  }

  // Decimal
  const num = Number(cleaned);
  if (Number.isFinite(num) && num > 1.0 && num < 1000) {
    return { decimal: roundTo(num, 4), format: 'DEC' };
  }
  return { decimal: null, format: 'INVALID' };
}

export function roundTo(n: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round((n + Number.EPSILON) * f) / f;
}

// --- Probability, Vig / Overround & EV ---

export function impliedProbability(odds: number): number {
  if (!Number.isFinite(odds) || odds <= 1) return 0;
  return 1 / odds;
}

export function edgePct(trueProb: number | null, odds: number): number | null {
  if (trueProb === null || !Number.isFinite(trueProb) || !Number.isFinite(odds) || odds <= 1) {
    return null;
  }
  return (trueProb - 1 / odds) * 100;
}

export function evPct(trueProb: number | null, odds: number): number | null {
  if (trueProb === null || !Number.isFinite(trueProb) || !Number.isFinite(odds) || odds <= 1) {
    return null;
  }
  return (trueProb * odds - 1) * 100;
}

export interface OverroundResult {
  overround: number;
  vigPct: number;
  proportionalProbs: number[];
  powerProbs: number[];
  fairOddsProportional: number[];
  fairOddsPower: number[];
}

export function calculateOverround(oddsList: number[]): OverroundResult | null {
  if (oddsList.length < 2 || oddsList.some((o) => !Number.isFinite(o) || o <= 1)) {
    return null;
  }
  const implieds = oddsList.map((o) => 1 / o);
  const overround = implieds.reduce((a, b) => a + b, 0);
  const vigPct = (overround - 1) * 100;
  const proportionalProbs = implieds.map((p) => p / overround);

  // Power method (Shin-like simple exponent k such that sum((1/o)^k) = 1)
  let lo = 0.5;
  let hi = 2.5;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const sum = implieds.reduce((acc, p) => acc + p ** mid, 0);
    if (sum > 1) lo = mid;
    else hi = mid;
  }
  const k = (lo + hi) / 2;
  const powerProbs = implieds.map((p) => p ** k);

  return {
    overround,
    vigPct,
    proportionalProbs,
    powerProbs,
    fairOddsProportional: proportionalProbs.map((p) => 1 / p),
    fairOddsPower: powerProbs.map((p) => 1 / p),
  };
}

// --- Kelly Criterion ---

export function calculateKellyStakeIDR(
  trueProb: number | null,
  odds: number,
  bankrollIDR: number,
  kellyFraction: number,
  maxStakePct: number
): { fullKellyPct: number; appliedPct: number; stakeIDR: number } | null {
  if (
    trueProb === null ||
    !Number.isFinite(trueProb) ||
    !Number.isFinite(odds) ||
    odds <= 1 ||
    bankrollIDR <= 0
  ) {
    return null;
  }
  const b = odds - 1;
  const q = 1 - trueProb;
  const raw = (b * trueProb - q) / b;
  const fullKellyPct = Math.max(0, raw * 100);
  const appliedPct = Math.min(maxStakePct, fullKellyPct * kellyFraction);
  const rawIDR = (appliedPct / 100) * bankrollIDR;
  const stakeIDR = Math.floor(rawIDR / 1000) * 1000;
  return { fullKellyPct, appliedPct, stakeIDR: Math.max(0, stakeIDR) };
}

// --- Settlement Multiplier & Quarter-Ball Engine ---

export function outcomeMultiplier(outcome: SettlementOutcome, odds: number): number {
  switch (outcome) {
    case SettlementOutcome.WIN:
      return odds;
    case SettlementOutcome.HALF_WIN:
      return (odds + 1) / 2;
    case SettlementOutcome.PUSH:
      return 1;
    case SettlementOutcome.HALF_LOSE:
      return 0.5;
    case SettlementOutcome.LOSE:
      return 0;
    case SettlementOutcome.PENDING:
    default:
      return odds; // Pending defaults to potential full multiplier for preview
  }
}

export function isQuarterLine(line: number): boolean {
  const frac = Math.abs(Math.round(line * 100) % 100);
  return frac === 25 || frac === 75;
}

function combineSubOutcomes(a: -1 | 0 | 1, b: -1 | 0 | 1): SettlementOutcome {
  const sum = a + b;
  if (sum === 2) return SettlementOutcome.WIN;
  if (sum === 1) return SettlementOutcome.HALF_WIN;
  if (sum === 0) return SettlementOutcome.PUSH;
  if (sum === -1) return SettlementOutcome.HALF_LOSE;
  return SettlementOutcome.LOSE;
}

function evalSingleHandicap(diff: number, line: number): -1 | 0 | 1 {
  const adjusted = diff + line;
  if (adjusted > 1e-9) return 1;
  if (adjusted < -1e-9) return -1;
  return 0;
}

export function settleHandicap(
  homeVal: number,
  awayVal: number,
  side: 'HOME' | 'AWAY',
  line: number
): SettlementOutcome {
  const diff = side === 'HOME' ? homeVal - awayVal : awayVal - homeVal;
  if (isQuarterLine(line)) {
    const a = evalSingleHandicap(diff, line - 0.25);
    const b = evalSingleHandicap(diff, line + 0.25);
    return combineSubOutcomes(a, b);
  }
  const res = evalSingleHandicap(diff, line);
  if (res === 1) return SettlementOutcome.WIN;
  if (res === -1) return SettlementOutcome.LOSE;
  return SettlementOutcome.PUSH;
}

function evalSingleOU(total: number, line: number, isOver: boolean): -1 | 0 | 1 {
  const delta = total - line;
  if (Math.abs(delta) < 1e-9) return 0;
  if (isOver) return delta > 0 ? 1 : -1;
  return delta < 0 ? 1 : -1;
}

export function settleOverUnder(
  total: number,
  line: number,
  selection: string
): SettlementOutcome {
  const isOver = selection.toLowerCase().startsWith('o');
  if (isQuarterLine(line)) {
    const a = evalSingleOU(total, line - 0.25, isOver);
    const b = evalSingleOU(total, line + 0.25, isOver);
    return combineSubOutcomes(a, b);
  }
  const res = evalSingleOU(total, line, isOver);
  if (res === 1) return SettlementOutcome.WIN;
  if (res === -1) return SettlementOutcome.LOSE;
  return SettlementOutcome.PUSH;
}

export function computeBookingPoints(
  yellow: number | null,
  red: number | null,
  rules: BookingRules
): number | null {
  if (yellow === null && red === null) return null;
  const y = yellow ?? 0;
  const r = red ?? 0;
  return y * rules.yellow + r * rules.directRed;
}

function resolveScoreForPeriod(
  stats: RealStats,
  period: MarketPeriod
): [number, number] | null {
  const h = period === 'HT' ? stats.htHome : stats.ftHome;
  const a = period === 'HT' ? stats.htAway : stats.ftAway;
  if (h === null || a === null) return null;
  return [h, a];
}

function resolveCornersForPeriod(
  stats: RealStats,
  period: MarketPeriod
): [number, number] | null {
  const h = period === 'HT' ? stats.cornersHtHome : stats.cornersFtHome;
  const a = period === 'HT' ? stats.cornersHtAway : stats.cornersFtAway;
  if (h === null || a === null) return null;
  return [h, a];
}

function resolveCardsForPeriod(
  stats: RealStats,
  period: MarketPeriod
): { yh: number; ya: number; rh: number; ra: number } | null {
  if (period === 'HT') {
    if (stats.yellowHtHome === null || stats.yellowHtAway === null) return null;
    return {
      yh: stats.yellowHtHome,
      ya: stats.yellowHtAway,
      rh: stats.redHtHome ?? 0,
      ra: stats.redHtAway ?? 0,
    };
  }
  if (stats.yellowHome === null || stats.yellowAway === null) return null;
  return {
    yh: stats.yellowHome,
    ya: stats.yellowAway,
    rh: stats.redHome ?? 0,
    ra: stats.redAway ?? 0,
  };
}

function eval1X2Code(h: number, a: number): '1' | 'X' | '2' {
  if (h > a) return '1';
  if (h < a) return '2';
  return 'X';
}

function settleAtomicToken(
  token: string,
  stats: RealStats,
  period: MarketPeriod,
  bookingRules: BookingRules
): SettlementOutcome {
  const t = token.trim().toLowerCase();
  const score = resolveScoreForPeriod(stats, period);
  if (!score) return SettlementOutcome.PENDING;
  const [h, a] = score;
  const code = eval1X2Code(h, a);

  if (t === '1' || t === 'w1' || t === 'home') {
    return code === '1' ? SettlementOutcome.WIN : SettlementOutcome.LOSE;
  }
  if (t === 'x' || t === 'draw') {
    return code === 'X' ? SettlementOutcome.WIN : SettlementOutcome.LOSE;
  }
  if (t === '2' || t === 'w2' || t === 'away') {
    return code === '2' ? SettlementOutcome.WIN : SettlementOutcome.LOSE;
  }
  if (t === '1x') return code === '1' || code === 'X' ? SettlementOutcome.WIN : SettlementOutcome.LOSE;
  if (t === '12') return code === '1' || code === '2' ? SettlementOutcome.WIN : SettlementOutcome.LOSE;
  if (t === 'x2') return code === 'X' || code === '2' ? SettlementOutcome.WIN : SettlementOutcome.LOSE;
  if (t === 'btts yes' || t === 'btts_yes' || t === 'gg') {
    return h > 0 && a > 0 ? SettlementOutcome.WIN : SettlementOutcome.LOSE;
  }
  if (t === 'btts no' || t === 'btts_no' || t === 'ng') {
    return h === 0 || a === 0 ? SettlementOutcome.WIN : SettlementOutcome.LOSE;
  }
  const ouMatch = t.match(/^(?:o|over|tu|to|u|under)\s*(\d+(?:\.\d+)?)$/);
  if (ouMatch) {
    const isOver = t.startsWith('o') || t.startsWith('to');
    return settleOverUnder(h + a, Number(ouMatch[1]), isOver ? 'Over' : 'Under');
  }
  // Booking points fallback check unused here but kept clean
  void bookingRules;
  return SettlementOutcome.PENDING;
}

export function autoSettleLeg(
  category: MarketCategory,
  selection: string,
  line: number | null,
  period: MarketPeriod,
  stats: RealStats,
  bookingRules: BookingRules
): SettlementOutcome {
  const sel = selection.trim();
  const selLower = sel.toLowerCase();

  if (category === MarketCategory.ONE_X_TWO) {
    const s = resolveScoreForPeriod(stats, period);
    if (!s) return SettlementOutcome.PENDING;
    const res = eval1X2Code(s[0], s[1]);
    const pick = selLower === 'w1' || selLower === 'home' ? '1' : selLower === 'w2' || selLower === 'away' ? '2' : selLower === 'draw' ? 'X' : sel.toUpperCase();
    return res === pick ? SettlementOutcome.WIN : SettlementOutcome.LOSE;
  }

  if (category === MarketCategory.DOUBLE_CHANCE) {
    const s = resolveScoreForPeriod(stats, period);
    if (!s) return SettlementOutcome.PENDING;
    const res = eval1X2Code(s[0], s[1]);
    const pick = sel.toUpperCase();
    return pick.includes(res) ? SettlementOutcome.WIN : SettlementOutcome.LOSE;
  }

  if (category === MarketCategory.DNB) {
    const s = resolveScoreForPeriod(stats, period);
    if (!s) return SettlementOutcome.PENDING;
    if (s[0] === s[1]) return SettlementOutcome.PUSH;
    const homePick = selLower.includes('1') || selLower.includes('home');
    return (homePick && s[0] > s[1]) || (!homePick && s[1] > s[0])
      ? SettlementOutcome.WIN
      : SettlementOutcome.LOSE;
  }

  if (category === MarketCategory.ASIAN_HANDICAP) {
    const s = resolveScoreForPeriod(stats, period);
    if (!s || line === null) return SettlementOutcome.PENDING;
    const side: 'HOME' | 'AWAY' =
      selLower.includes('away') || selLower.includes('2') || selLower === 'h2' ? 'AWAY' : 'HOME';
    return settleHandicap(s[0], s[1], side, line);
  }

  if (category === MarketCategory.OVER_UNDER) {
    const s = resolveScoreForPeriod(stats, period);
    if (!s || line === null) return SettlementOutcome.PENDING;
    return settleOverUnder(s[0] + s[1], line, sel);
  }

  if (category === MarketCategory.TEAM_TOTAL_HOME) {
    const s = resolveScoreForPeriod(stats, period);
    if (!s || line === null) return SettlementOutcome.PENDING;
    return settleOverUnder(s[0], line, sel);
  }

  if (category === MarketCategory.TEAM_TOTAL_AWAY) {
    const s = resolveScoreForPeriod(stats, period);
    if (!s || line === null) return SettlementOutcome.PENDING;
    return settleOverUnder(s[1], line, sel);
  }

  if (category === MarketCategory.BTTS) {
    const s = resolveScoreForPeriod(stats, period);
    if (!s) return SettlementOutcome.PENDING;
    const bothScored = s[0] > 0 && s[1] > 0;
    const pickYes = selLower.startsWith('y') || selLower === 'gg';
    return bothScored === pickYes ? SettlementOutcome.WIN : SettlementOutcome.LOSE;
  }

  if (category === MarketCategory.CORNERS_OU) {
    const c = resolveCornersForPeriod(stats, period);
    if (!c || line === null) return SettlementOutcome.PENDING;
    return settleOverUnder(c[0] + c[1], line, sel);
  }

  if (category === MarketCategory.CORNERS_TEAM_HOME) {
    const c = resolveCornersForPeriod(stats, period);
    if (!c || line === null) return SettlementOutcome.PENDING;
    return settleOverUnder(c[0], line, sel);
  }

  if (category === MarketCategory.CORNERS_TEAM_AWAY) {
    const c = resolveCornersForPeriod(stats, period);
    if (!c || line === null) return SettlementOutcome.PENDING;
    return settleOverUnder(c[1], line, sel);
  }

  if (category === MarketCategory.CORNERS_AH) {
    const c = resolveCornersForPeriod(stats, period);
    if (!c || line === null) return SettlementOutcome.PENDING;
    const side: 'HOME' | 'AWAY' =
      selLower.includes('away') || selLower.includes('2') ? 'AWAY' : 'HOME';
    return settleHandicap(c[0], c[1], side, line);
  }

  if (category === MarketCategory.CORNERS_1X2) {
    const c = resolveCornersForPeriod(stats, period);
    if (!c) return SettlementOutcome.PENDING;
    const res = eval1X2Code(c[0], c[1]);
    return res === sel.toUpperCase() ? SettlementOutcome.WIN : SettlementOutcome.LOSE;
  }

  if (category === MarketCategory.CARDS_OU) {
    const cd = resolveCardsForPeriod(stats, period);
    if (!cd || line === null) return SettlementOutcome.PENDING;
    return settleOverUnder(cd.yh + cd.ya + cd.rh + cd.ra, line, sel);
  }

  if (category === MarketCategory.CARDS_AH) {
    const cd = resolveCardsForPeriod(stats, period);
    if (!cd || line === null) return SettlementOutcome.PENDING;
    const side: 'HOME' | 'AWAY' =
      selLower.includes('away') || selLower.includes('2') ? 'AWAY' : 'HOME';
    return settleHandicap(cd.yh + cd.rh, cd.ya + cd.ra, side, line);
  }

  if (category === MarketCategory.BOOKING_POINTS_OU) {
    if (line === null) return SettlementOutcome.PENDING;
    let totalPts: number | null = null;
    if (period === 'FT' && stats.bookingPtsHome !== null && stats.bookingPtsAway !== null) {
      totalPts = stats.bookingPtsHome + stats.bookingPtsAway;
    } else {
      const cd = resolveCardsForPeriod(stats, period);
      if (cd) {
        const hp = computeBookingPoints(cd.yh, cd.rh, bookingRules) ?? 0;
        const ap = computeBookingPoints(cd.ya, cd.ra, bookingRules) ?? 0;
        totalPts = hp + ap;
      }
    }
    if (totalPts === null) return SettlementOutcome.PENDING;
    return settleOverUnder(totalPts, line, sel);
  }

  if (category === MarketCategory.HT_FT) {
    const ht = resolveScoreForPeriod(stats, 'HT');
    const ft = resolveScoreForPeriod(stats, 'FT');
    if (!ht || !ft) return SettlementOutcome.PENDING;
    const actual = `${eval1X2Code(ht[0], ht[1])}/${eval1X2Code(ft[0], ft[1])}`;
    return actual === sel.toUpperCase() ? SettlementOutcome.WIN : SettlementOutcome.LOSE;
  }

  if (category === MarketCategory.COMBO) {
    const parts = sel.split(/[&+]/).map((p) => p.trim()).filter(Boolean);
    if (parts.length < 2) return SettlementOutcome.PENDING;
    const sub = parts.map((p) => settleAtomicToken(p, stats, period, bookingRules));
    if (sub.includes(SettlementOutcome.LOSE)) return SettlementOutcome.LOSE;
    if (sub.includes(SettlementOutcome.PENDING)) return SettlementOutcome.PENDING;
    if (sub.includes(SettlementOutcome.HALF_LOSE)) return SettlementOutcome.HALF_LOSE;
    if (sub.includes(SettlementOutcome.HALF_WIN)) return SettlementOutcome.HALF_WIN;
    if (sub.every((x) => x === SettlementOutcome.PUSH)) return SettlementOutcome.PUSH;
    return SettlementOutcome.WIN;
  }

  return SettlementOutcome.PENDING;
}

// --- Straight Parlay Calculation ---

export interface ParlayCalcResult {
  rawOdds: number;
  effOdds: number;
  impliedProb: number;
  trueProb: number | null;
  fairOdds: number | null;
  evPct: number | null;
  grossPayoutIDR: number;
  netProfitIDR: number;
  roiPct: number;
}

export function calculateStraightParlay(
  legs: Array<{ odds: number; userProb: number | null; outcome?: SettlementOutcome }>,
  stakeIDR: number,
  manualOddsOverride?: number | null
): ParlayCalcResult {
  if (legs.length === 0) {
    return {
      rawOdds: 0,
      effOdds: 0,
      impliedProb: 0,
      trueProb: null,
      fairOdds: null,
      evPct: null,
      grossPayoutIDR: 0,
      netProfitIDR: 0,
      roiPct: 0,
    };
  }

  const rawOdds =
    manualOddsOverride && manualOddsOverride > 1
      ? manualOddsOverride
      : legs.reduce((acc, l) => acc * l.odds, 1);

  const effOdds =
    manualOddsOverride && manualOddsOverride > 1
      ? legs.some((l) => l.outcome === SettlementOutcome.LOSE)
        ? 0
        : manualOddsOverride
      : legs.reduce(
          (acc, l) => acc * outcomeMultiplier(l.outcome ?? SettlementOutcome.PENDING, l.odds),
          1
        );

  const impliedProb = rawOdds > 1 ? 1 / rawOdds : 0;
  const allHaveProb = legs.every(
    (l) => l.userProb !== null && l.userProb !== undefined && Number.isFinite(l.userProb) && l.userProb > 0 && l.userProb < 1
  );
  const trueProb = allHaveProb ? legs.reduce((acc, l) => acc * (l.userProb as number), 1) : null;
  const fairOdds = trueProb && trueProb > 0 ? 1 / trueProb : null;
  const ev = trueProb !== null ? (trueProb * rawOdds - 1) * 100 : null;

  const grossPayoutIDR = Math.round(stakeIDR * effOdds);
  const netProfitIDR = grossPayoutIDR - stakeIDR;
  const roiPct = stakeIDR > 0 ? (netProfitIDR / stakeIDR) * 100 : 0;

  return {
    rawOdds,
    effOdds,
    impliedProb,
    trueProb,
    fairOdds,
    evPct: ev,
    grossPayoutIDR,
    netProfitIDR,
    roiPct,
  };
}

// --- System / Round Robin Generator ---

export function getPresetSizes(preset: SystemPreset, n: number, customK?: number): number[] {
  switch (preset) {
    case 'TRIXIE':
      return n === 3 ? [2, 3] : [2, 3].filter((k) => k <= n);
    case 'PATENT':
      return [1, 2, 3].filter((k) => k <= n);
    case 'YANKEE':
      return [2, 3, 4].filter((k) => k <= n);
    case 'LUCKY_15':
      return [1, 2, 3, 4].filter((k) => k <= n);
    case 'CANADIAN':
      return [2, 3, 4, 5].filter((k) => k <= n);
    case 'CUSTOM':
    default: {
      const k = Math.max(1, Math.min(n, customK ?? 2));
      return [k];
    }
  }
}

export function combinations<T>(items: T[], k: number): T[][] {
  if (k === 0) return [[]];
  if (k > items.length) return [];
  if (k === items.length) return [items.slice()];
  const result: T[][] = [];
  const recur = (start: number, curr: T[]) => {
    if (curr.length === k) {
      result.push(curr.slice());
      return;
    }
    for (let i = start; i <= items.length - (k - curr.length); i++) {
      curr.push(items[i]);
      recur(i + 1, curr);
      curr.pop();
    }
  };
  recur(0, []);
  return result;
}

export interface SystemComboLine {
  indices: number[];
  size: number;
  odds: number;
  effOdds: number;
  stakeIDR: number;
  payoutIDR: number;
  trueProb: number | null;
}

export interface SystemCalcResult {
  combos: SystemComboLine[];
  comboCount: number;
  totalStakeIDR: number;
  stakePerBetIDR: number;
  maxGrossPayoutIDR: number;
  scenarioGrossPayoutIDR: number;
  scenarioNetProfitIDR: number;
  scenarioRoiPct: number;
  totalEvIDR: number | null;
  totalEvPct: number | null;
  minReturnIfOneMissesIDR: number;
}

export function calculateSystemBets(
  legs: Array<{
    id: string;
    odds: number;
    userProb: number | null;
    outcome?: SettlementOutcome;
    isBanker?: boolean;
  }>,
  sizes: number[],
  stakeIDR: number,
  stakeInputMode: 'TOTAL' | 'PER_BET'
): SystemCalcResult {
  const bankers = legs.filter((l) => l.isBanker);
  const rotators = legs.filter((l) => !l.isBanker);

  const rawCombos: Array<{ legObjs: typeof legs; indices: number[] }> = [];
  const idxMap = new Map(legs.map((l, i) => [l.id, i]));

  for (const k of sizes) {
    const needed = k - bankers.length;
    if (needed < 0) continue;
    if (needed === 0) {
      rawCombos.push({
        legObjs: bankers.slice(),
        indices: bankers.map((l) => idxMap.get(l.id) ?? 0),
      });
    } else if (needed <= rotators.length) {
      for (const picked of combinations(rotators, needed)) {
        const group = [...bankers, ...picked];
        rawCombos.push({
          legObjs: group,
          indices: group.map((l) => idxMap.get(l.id) ?? 0),
        });
      }
    }
  }

  const comboCount = rawCombos.length;
  if (comboCount === 0) {
    return {
      combos: [],
      comboCount: 0,
      totalStakeIDR: 0,
      stakePerBetIDR: 0,
      maxGrossPayoutIDR: 0,
      scenarioGrossPayoutIDR: 0,
      scenarioNetProfitIDR: 0,
      scenarioRoiPct: 0,
      totalEvIDR: null,
      totalEvPct: null,
      minReturnIfOneMissesIDR: 0,
    };
  }

  const stakePerBetIDR =
    stakeInputMode === 'PER_BET' ? stakeIDR : stakeIDR / comboCount;
  const totalStakeIDR =
    stakeInputMode === 'PER_BET' ? stakeIDR * comboCount : stakeIDR;

  const combos: SystemComboLine[] = rawCombos.map(({ legObjs, indices }) => {
    const odds = legObjs.reduce((a, l) => a * l.odds, 1);
    const effOdds = legObjs.reduce(
      (a, l) => a * outcomeMultiplier(l.outcome ?? SettlementOutcome.WIN, l.odds),
      1
    );
    const allProb = legObjs.every((l) => l.userProb !== null && l.userProb !== undefined && l.userProb > 0);
    const trueProb = allProb
      ? legObjs.reduce((a, l) => a * (l.userProb as number), 1)
      : null;
    return {
      indices,
      size: legObjs.length,
      odds,
      effOdds,
      stakeIDR: stakePerBetIDR,
      payoutIDR: stakePerBetIDR * effOdds,
      trueProb,
    };
  });

  const maxGrossPayoutIDR = Math.round(
    combos.reduce((a, c) => a + c.stakeIDR * c.odds, 0)
  );
  const scenarioGrossPayoutIDR = Math.round(
    combos.reduce((a, c) => a + c.payoutIDR, 0)
  );
  const scenarioNetProfitIDR = scenarioGrossPayoutIDR - Math.round(totalStakeIDR);
  const scenarioRoiPct =
    totalStakeIDR > 0 ? (scenarioNetProfitIDR / totalStakeIDR) * 100 : 0;

  const allHaveEv = combos.every((c) => c.trueProb !== null);
  const totalEvIDR = allHaveEv
    ? Math.round(
        combos.reduce(
          (a, c) => a + c.stakeIDR * ((c.trueProb as number) * c.odds - 1),
          0
        )
      )
    : null;
  const totalEvPct =
    totalEvIDR !== null && totalStakeIDR > 0
      ? (totalEvIDR / totalStakeIDR) * 100
      : null;

  // Worst-case return if 1 leg loses
  let minReturnIfOneMissesIDR = maxGrossPayoutIDR;
  for (const missLeg of legs) {
    let sum = 0;
    rawCombos.forEach((rc, i) => {
      const hit = rc.legObjs.some((l) => l.id === missLeg.id);
      if (!hit) sum += combos[i].stakeIDR * combos[i].odds;
    });
    minReturnIfOneMissesIDR = Math.min(minReturnIfOneMissesIDR, Math.round(sum));
  }

  return {
    combos,
    comboCount,
    totalStakeIDR: Math.round(totalStakeIDR),
    stakePerBetIDR: Math.round(stakePerBetIDR),
    maxGrossPayoutIDR,
    scenarioGrossPayoutIDR,
    scenarioNetProfitIDR,
    scenarioRoiPct,
    totalEvIDR,
    totalEvPct,
    minReturnIfOneMissesIDR,
  };
}

export function deriveOverallTicketStatus(legs: TicketLeg[]): 'OPEN' | 'WON' | 'LOST' | 'PUSH' | 'PARTIAL' {
  const statuses = legs.map((l) => l.manualSettlement ?? l.autoSettlement ?? SettlementOutcome.PENDING);
  if (statuses.some((s) => s === SettlementOutcome.PENDING)) return 'OPEN';
  if (statuses.every((s) => s === SettlementOutcome.PUSH)) return 'PUSH';
  if (statuses.some((s) => s === SettlementOutcome.LOSE)) return 'LOST';
  if (statuses.every((s) => s === SettlementOutcome.WIN || s === SettlementOutcome.PUSH)) return 'WON';
  return 'PARTIAL';
}

export function legDisplayMultiplierLabel(outcome: SettlementOutcome): string {
  switch (outcome) {
    case SettlementOutcome.WIN:
      return 'W';
    case SettlementOutcome.HALF_WIN:
      return 'HW';
    case SettlementOutcome.PUSH:
      return 'PUSH';
    case SettlementOutcome.HALF_LOSE:
      return 'HL';
    case SettlementOutcome.LOSE:
      return 'L';
    default:
      return 'PEND';
  }
}
