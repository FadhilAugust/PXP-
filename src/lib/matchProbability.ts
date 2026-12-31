import { LiveMatch, LiveMatchStatsResponse } from '../types/live';

export type PickGroup =
  | '1X2'
  | 'DOUBLE_CHANCE'
  | 'DNB'
  | 'BTTS'
  | 'OVER_UNDER'
  | 'HANDICAP'
  | 'HT'
  | 'CLEAN_SHEET'
  | 'CORNERS'
  | 'CARDS'
  | 'COMBO';

export interface PickOption {
  id: string;
  eventId: string;
  group: PickGroup;
  code: string;
  label: string;
  probability: number; // 0..1
  fairOdds: number | null;
  feedOdds: number | null;
  edgePct: number | null;
  statusNote?: 'HIT' | 'MISS' | null;
  detail?: string;
}

export interface ExactScoreOption {
  score: string;
  home: number;
  away: number;
  probability: number;
  fairOdds: number | null;
}

export interface MatchPredictionReport {
  eventId: string;
  matchLabel: string;
  leagueName: string;
  basisLabel: string;
  confidence: 'TINGGI' | 'SEDANG' | 'ESTIMASI';
  lambdaHomeFT: number;
  lambdaAwayFT: number;
  lambdaTotalFT: number;
  remLambdaHome: number;
  remLambdaAway: number;
  elapsedMinutes: number | null;
  isLiveAdjusted: boolean;
  isFinished: boolean;
  topRecommendations: PickOption[];
  oneXTwo: PickOption[];
  doubleChance: PickOption[];
  dnb: PickOption[];
  btts: PickOption[];
  overUnder: PickOption[];
  handicap: PickOption[];
  firstHalf: PickOption[];
  cleanSheet: PickOption[];
  combos: PickOption[];
  corners: PickOption[];
  cards: PickOption[];
  cornersBasis: string;
  cardsBasis: string;
  exactScores: ExactScoreOption[];
}

const MAX_GOALS = 9;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function poissonPmf(k: number, lambda: number): number {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  let logFact = 0;
  for (let i = 2; i <= k; i++) logFact += Math.log(i);
  return Math.exp(k * Math.log(lambda) - lambda - logFact);
}

function buildPoissonDist(lambda: number, maxK = MAX_GOALS): number[] {
  const dist: number[] = [];
  let sum = 0;
  for (let k = 0; k <= maxK; k++) {
    const p = poissonPmf(k, lambda);
    dist.push(p);
    sum += p;
  }
  if (sum > 0 && sum < 1) {
    dist[maxK] += 1 - sum;
  }
  return dist;
}

function poissonOverProb(lambda: number, line: number): number {
  const threshold = Math.floor(line) + 1;
  let under = 0;
  for (let k = 0; k < threshold; k++) {
    under += poissonPmf(k, lambda);
  }
  return clamp(1 - under, 0, 1);
}

function parseFormPPG(form: string): number | null {
  const clean = (form || '').toUpperCase().replace(/[^WDL]/g, '');
  if (!clean) return null;
  let pts = 0;
  for (const ch of clean) {
    if (ch === 'W') pts += 3;
    else if (ch === 'D') pts += 1;
  }
  return pts / clean.length;
}

function parseElapsedMinutes(match: LiveMatch): number | null {
  if (match.state === 'SCHEDULED' || match.state === 'POSTPONED') return 0;
  if (match.state === 'FT') return 90;
  if (match.state === 'HT') return 45;
  const clk = String(match.displayClock || match.stateDetail || '');
  const m = clk.match(/(\d+)/);
  if (!m) return 45;
  return clamp(Number(m[1]), 1, 90);
}

function calcFairOdds(prob: number): number | null {
  if (!Number.isFinite(prob) || prob <= 0.005) return null;
  return Math.round((1 / prob) * 100) / 100;
}

function makePick(
  eventId: string,
  group: PickGroup,
  code: string,
  label: string,
  prob: number,
  feedOdds: number | null = null,
  opts?: { detail?: string; isFinished?: boolean; isLiveAdjusted?: boolean }
): PickOption {
  let p = clamp(prob, 0, 1);
  if (p >= 0.999999) p = 1;
  else if (p <= 0.000001) p = 0;
  const fairOdds = calcFairOdds(p);
  // Never compare live/FT probabilities against stale pre-match odds
  const validFeedOdds =
    !opts?.isFinished && !opts?.isLiveAdjusted && feedOdds && feedOdds > 1
      ? feedOdds
      : null;
  const edgePct =
    validFeedOdds !== null
      ? Math.round((p * validFeedOdds - 1) * 1000) / 10
      : null;

  let statusNote: 'HIT' | 'MISS' | null = null;
  if (p >= 0.9999) statusNote = 'HIT';
  else if (p <= 0.0001) statusNote = 'MISS';

  return {
    id: `${eventId}|${group}|${code}`,
    eventId,
    group,
    code,
    label,
    probability: p,
    fairOdds,
    feedOdds: validFeedOdds,
    edgePct,
    statusNote,
    detail: opts?.detail,
  };
}

function solveLambdaTotalFromOverUnder(overLine: number, pOverTarget: number): number {
  let lo = 0.8;
  let hi = 5.2;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    const p = poissonOverProb(mid, overLine);
    if (p < pOverTarget) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function solveSplitFrom1X2(
  lambdaTotal: number,
  pHomeTarget: number,
  pDrawTarget: number,
  pAwayTarget: number
): { lh: number; la: number } {
  let bestS = 0.5;
  let bestErr = Number.POSITIVE_INFINITY;

  const evalSplit = (s: number) => {
    const lh = lambdaTotal * s;
    const la = lambdaTotal * (1 - s);
    const dh = buildPoissonDist(lh, 7);
    const da = buildPoissonDist(la, 7);
    let pH = 0;
    let pD = 0;
    let pA = 0;
    for (let h = 0; h <= 7; h++) {
      for (let a = 0; a <= 7; a++) {
        const pr = dh[h] * da[a];
        if (h > a) pH += pr;
        else if (h === a) pD += pr;
        else pA += pr;
      }
    }
    return (
      (pH - pHomeTarget) ** 2 +
      (pD - pDrawTarget) ** 2 +
      (pA - pAwayTarget) ** 2
    );
  };

  for (let s = 0.14; s <= 0.86; s += 0.02) {
    const err = evalSplit(s);
    if (err < bestErr) {
      bestErr = err;
      bestS = s;
    }
  }
  for (let s = Math.max(0.1, bestS - 0.025); s <= Math.min(0.9, bestS + 0.025); s += 0.0025) {
    const err = evalSplit(s);
    if (err < bestErr) {
      bestErr = err;
      bestS = s;
    }
  }

  return {
    lh: clamp(lambdaTotal * bestS, 0.25, 4.2),
    la: clamp(lambdaTotal * (1 - bestS), 0.2, 4.0),
  };
}

export function buildMatchPrediction(
  match: LiveMatch,
  stats?: LiveMatchStatsResponse | null
): MatchPredictionReport {
  const odds = match.odds;
  let lambdaHomeFT = 1.45;
  let lambdaAwayFT = 1.18;
  let basisLabel = 'Baseline Liga Global (belum ada odds/form)';
  let confidence: 'TINGGI' | 'SEDANG' | 'ESTIMASI' = 'ESTIMASI';

  // 1. If real market odds exist from ESPN feed, calibrate exact Poisson lambdas via No-Vig
  if (
    odds &&
    odds.homeWin &&
    odds.draw &&
    odds.awayWin &&
    odds.homeWin > 1.01 &&
    odds.draw > 1.01 &&
    odds.awayWin > 1.01
  ) {
    const invH = 1 / odds.homeWin;
    const invD = 1 / odds.draw;
    const invA = 1 / odds.awayWin;
    const sumInv = invH + invD + invA;
    const pH = invH / sumInv;
    const pD = invD / sumInv;
    const pA = invA / sumInv;

    let lambdaTotal = 2.68;
    if (
      odds.overLine !== null &&
      odds.overOdds &&
      odds.underOdds &&
      odds.overOdds > 1.01 &&
      odds.underOdds > 1.01
    ) {
      const invO = 1 / odds.overOdds;
      const invU = 1 / odds.underOdds;
      const pOverNoVig = clamp(invO / (invO + invU), 0.08, 0.92);
      // Approximate whole/half lines directly via Poisson CDF
      const effLine = odds.overLine;
      lambdaTotal = solveLambdaTotalFromOverUnder(effLine, pOverNoVig);
      // Refine slightly if draw prob implies very tight/low-scoring fixture
      if (pD > 0.31) lambdaTotal = Math.min(lambdaTotal, 2.55);
    }

    const { lh, la } = solveSplitFrom1X2(lambdaTotal, pH, pD, pA);
    lambdaHomeFT = lh;
    lambdaAwayFT = la;
    basisLabel = `Kalibrasi No-Vig ${odds.provider} + Poisson`;
    confidence = 'TINGGI';
  } else {
    // 2. Fallback transparently to real ESPN recent form strings (W/D/L)
    const ppgH = parseFormPPG(match.homeForm);
    const ppgA = parseFormPPG(match.awayForm);
    if (ppgH !== null || ppgA !== null) {
      const hVal = ppgH ?? 1.35;
      const aVal = ppgA ?? 1.25;
      const diff = (hVal - aVal) / 3; // roughly -1 .. +1
      lambdaHomeFT = clamp(1.42 * Math.exp(0.42 * diff), 0.55, 2.85);
      lambdaAwayFT = clamp(1.18 * Math.exp(-0.42 * diff), 0.45, 2.55);
      basisLabel = `Estimasi Form Terakhir (${match.homeForm || '-'} / ${match.awayForm || '-'})`;
      confidence = 'SEDANG';
    }
  }

  const elapsed = parseElapsedMinutes(match);
  const isFinished = match.state === 'FT';
  const isLive = match.state === 'LIVE' || match.state === 'HT';
  const curH = (isLive || isFinished) && match.homeScore !== null ? match.homeScore : 0;
  const curA = (isLive || isFinished) && match.awayScore !== null ? match.awayScore : 0;

  let remLambdaHome = lambdaHomeFT;
  let remLambdaAway = lambdaAwayFT;
  let isLiveAdjusted = false;

  if (isFinished) {
    remLambdaHome = 0;
    remLambdaAway = 0;
    isLiveAdjusted = true;
    basisLabel = `Skor Akhir Real (${curH}-${curA}) · Evaluasi 100%`;
    confidence = 'TINGGI';
  } else if (isLive && elapsed !== null) {
    const remFrac = clamp((90 - elapsed) / 90, 0.04, 1.0);
    remLambdaHome = lambdaHomeFT * remFrac;
    remLambdaAway = lambdaAwayFT * remFrac;

    // Gently blend live shooting pressure when match stats are loaded and >= 15 min played
    const hs = stats?.homeStats;
    const as = stats?.awayStats;
    if (elapsed >= 15 && hs && as && hs.totalShots !== null && as.totalShots !== null) {
      const totalShots = hs.totalShots + as.totalShots;
      if (totalShots >= 4) {
        const homeShotShare = (hs.totalShots + 1) / (totalShots + 2);
        const totalPace = clamp((totalShots / elapsed) * 90, 12, 36);
        const paceFactor = clamp(totalPace / 23, 0.72, 1.38);
        const liveRemTotal = (lambdaHomeFT + lambdaAwayFT) * remFrac * paceFactor;
        const liveH = liveRemTotal * clamp(homeShotShare, 0.22, 0.78);
        const liveA = liveRemTotal - liveH;
        remLambdaHome = remLambdaHome * 0.65 + liveH * 0.35;
        remLambdaAway = remLambdaAway * 0.65 + liveA * 0.35;
      }
    }
    isLiveAdjusted = true;
    basisLabel = `${basisLabel} · Live ${match.displayClock || `${elapsed}'`} (${curH}-${curA})`;
  }

  // Exact full-time score matrix conditioned on current score (curH, curA)
  const distRemH = buildPoissonDist(remLambdaHome, MAX_GOALS);
  const distRemA = buildPoissonDist(remLambdaAway, MAX_GOALS);

  let pW1 = 0;
  let pX = 0;
  let pW2 = 0;
  let pBttsYes = 0;
  let pHomeCS = 0;
  let pAwayCS = 0;
  const overMap: Record<string, number> = {
    '0.5': 0,
    '1.5': 0,
    '2.5': 0,
    '3.5': 0,
    '4.5': 0,
  };
  let pW1AndO15 = 0;
  let pW2AndO15 = 0;
  let p1XAndU35 = 0;
  let pX2AndU35 = 0;
  let pBttsAndO25 = 0;

  // Asian handicap helpers: perspective is 'HOME' (fh - fa + line > 0) or 'AWAY' (fa - fh + line > 0)
  const evalSpreadCover = (line: number, side: 'HOME' | 'AWAY') => {
    let winProb = 0;
    let pushProb = 0;
    for (let k = 0; k <= MAX_GOALS; k++) {
      for (let m = 0; m <= MAX_GOALS; m++) {
        const pr = distRemH[k] * distRemA[m];
        const margin = side === 'HOME' ? curH + k - (curA + m) : curA + m - (curH + k);
        const diff = margin + line;
        if (diff > 0.001) winProb += pr;
        else if (Math.abs(diff) <= 0.001) pushProb += pr;
      }
    }
    const denom = 1 - pushProb;
    return { winProb, pushProb, effProb: denom > 0.001 ? winProb / denom : 0.5 };
  };

  const scoreCells: ExactScoreOption[] = [];

  for (let k = 0; k <= MAX_GOALS; k++) {
    for (let m = 0; m <= MAX_GOALS; m++) {
      const fh = curH + k;
      const fa = curA + m;
      const pr = distRemH[k] * distRemA[m];
      const tot = fh + fa;

      if (fh > fa) pW1 += pr;
      else if (fh === fa) pX += pr;
      else pW2 += pr;

      if (fh > 0 && fa > 0) pBttsYes += pr;
      if (fa === 0) pHomeCS += pr;
      if (fh === 0) pAwayCS += pr;

      if (tot > 0.5) overMap['0.5'] += pr;
      if (tot > 1.5) overMap['1.5'] += pr;
      if (tot > 2.5) overMap['2.5'] += pr;
      if (tot > 3.5) overMap['3.5'] += pr;
      if (tot > 4.5) overMap['4.5'] += pr;

      if (fh > fa && tot > 1.5) pW1AndO15 += pr;
      if (fh < fa && tot > 1.5) pW2AndO15 += pr;
      if (fh >= fa && tot < 3.5) p1XAndU35 += pr;
      if (fh <= fa && tot < 3.5) pX2AndU35 += pr;
      if (fh > 0 && fa > 0 && tot > 2.5) pBttsAndO25 += pr;

      if (fh <= 5 && fa <= 5) {
        scoreCells.push({
          score: `${fh}-${fa}`,
          home: fh,
          away: fa,
          probability: pr,
          fairOdds: calcFairOdds(pr),
        });
      }
    }
  }

  scoreCells.sort((a, b) => b.probability - a.probability);
  const exactScores = scoreCells.slice(0, 4);

  const pickOpts = { isFinished, isLiveAdjusted: isLive };

  const oneXTwo: PickOption[] = [
    makePick(match.eventId, '1X2', '1', `W1 (${match.homeAbbr || match.homeTeam})`, pW1, odds?.homeWin ?? null, pickOpts),
    makePick(match.eventId, '1X2', 'X', 'X (Seri / Draw)', pX, odds?.draw ?? null, pickOpts),
    makePick(match.eventId, '1X2', '2', `W2 (${match.awayAbbr || match.awayTeam})`, pW2, odds?.awayWin ?? null, pickOpts),
  ];

  const doubleChance: PickOption[] = [
    makePick(match.eventId, 'DOUBLE_CHANCE', '1X', `1X (${match.homeAbbr || 'Home'} / Seri)`, pW1 + pX, null, pickOpts),
    makePick(match.eventId, 'DOUBLE_CHANCE', '12', '12 (Tidak Seri)', pW1 + pW2, null, pickOpts),
    makePick(match.eventId, 'DOUBLE_CHANCE', 'X2', `X2 (Seri / ${match.awayAbbr || 'Away'})`, pX + pW2, null, pickOpts),
  ];

  const dnbDenom = pW1 + pW2 || 1;
  const dnb: PickOption[] = [
    makePick(match.eventId, 'DNB', 'DNB1', `DNB ${match.homeAbbr || 'Home'}`, pW1 / dnbDenom, null, { detail: `Push ${Math.round(pX * 100)}%`, ...pickOpts }),
    makePick(match.eventId, 'DNB', 'DNB2', `DNB ${match.awayAbbr || 'Away'}`, pW2 / dnbDenom, null, { detail: `Push ${Math.round(pX * 100)}%`, ...pickOpts }),
  ];

  const btts: PickOption[] = [
    makePick(match.eventId, 'BTTS', 'YES', 'BTTS Yes', pBttsYes, null, pickOpts),
    makePick(match.eventId, 'BTTS', 'NO', 'BTTS No', 1 - pBttsYes, null, pickOpts),
  ];

  const overLines = ['0.5', '1.5', '2.5', '3.5', '4.5'];
  const overUnder: PickOption[] = [];
  for (const lnStr of overLines) {
    const ln = Number(lnStr);
    const pOv = overMap[lnStr] ?? 0;
    const matchFeedLine = odds?.overLine === ln;
    overUnder.push(
      makePick(match.eventId, 'OVER_UNDER', `O${lnStr}`, `Over ${lnStr}`, pOv, matchFeedLine ? odds?.overOdds ?? null : null, pickOpts),
      makePick(match.eventId, 'OVER_UNDER', `U${lnStr}`, `Under ${lnStr}`, 1 - pOv, matchFeedLine ? odds?.underOdds ?? null : null, pickOpts)
    );
  }

  // Asian Handicap options (include feed spread line if non-standard)
  const ahLinesSet = new Set<number>([-1.5, -0.5, 0.5, 1.5]);
  if (odds?.spreadLine !== null && odds?.spreadLine !== undefined) {
    ahLinesSet.add(odds.spreadLine);
  }
  const ahLines = Array.from(ahLinesSet).sort((a, b) => a - b);
  const handicap: PickOption[] = [];
  for (const ln of ahLines) {
    const homeCov = evalSpreadCover(ln, 'HOME');
    const awayCov = evalSpreadCover(-ln, 'AWAY');
    const fmtH = ln > 0 ? `+${ln}` : `${ln}`;
    const fmtA = -ln > 0 ? `+${-ln}` : `${-ln}`;
    const isFeed = odds?.spreadLine === ln;
    handicap.push(
      makePick(
        match.eventId,
        'HANDICAP',
        `H${fmtH}`,
        `${match.homeAbbr || 'Home'} ${fmtH}`,
        homeCov.pushProb > 0.001 ? homeCov.effProb : homeCov.winProb,
        isFeed ? odds?.spreadHomeOdds ?? null : null,
        {
          detail: homeCov.pushProb > 0.001 ? `Push ${Math.round(homeCov.pushProb * 100)}%` : undefined,
          ...pickOpts,
        }
      ),
      makePick(
        match.eventId,
        'HANDICAP',
        `A${fmtA}`,
        `${match.awayAbbr || 'Away'} ${fmtA}`,
        awayCov.pushProb > 0.001 ? awayCov.effProb : awayCov.winProb,
        isFeed ? odds?.spreadAwayOdds ?? null : null,
        {
          detail: awayCov.pushProb > 0.001 ? `Push ${Math.round(awayCov.pushProb * 100)}%` : undefined,
          ...pickOpts,
        }
      )
    );
  }

  // First Half (HT) matrix
  let htH = 0;
  let htA = 0;
  let htUseActual = false;
  if (isFinished || match.state === 'HT' || (isLive && (elapsed ?? 0) >= 45)) {
    if (stats?.htHome !== null && stats?.htHome !== undefined && stats?.htAway !== null && stats?.htAway !== undefined) {
      htH = stats.htHome;
      htA = stats.htAway;
      htUseActual = true;
    } else if (match.state === 'HT') {
      htH = curH;
      htA = curA;
      htUseActual = true;
    }
  }

  const distHTH = htUseActual ? buildPoissonDist(0, 6) : buildPoissonDist(lambdaHomeFT * 0.45, 6);
  const distHTA = htUseActual ? buildPoissonDist(0, 6) : buildPoissonDist(lambdaAwayFT * 0.45, 6);
  let pHt1 = 0;
  let pHtX = 0;
  let pHt2 = 0;
  let pHtO05 = 0;
  let pHtBtts = 0;
  for (let h = 0; h <= 6; h++) {
    for (let a = 0; a <= 6; a++) {
      const fh = htUseActual ? htH + h : h;
      const fa = htUseActual ? htA + a : a;
      const pr = distHTH[h] * distHTA[a];
      if (fh > fa) pHt1 += pr;
      else if (fh === fa) pHtX += pr;
      else pHt2 += pr;
      if (fh + fa > 0.5) pHtO05 += pr;
      if (fh > 0 && fa > 0) pHtBtts += pr;
    }
  }
  const firstHalf: PickOption[] = [
    makePick(match.eventId, 'HT', 'HT1', 'HT 1', pHt1, null, { isFinished: htUseActual, isLiveAdjusted: isLive }),
    makePick(match.eventId, 'HT', 'HTX', 'HT X', pHtX, null, { isFinished: htUseActual, isLiveAdjusted: isLive }),
    makePick(match.eventId, 'HT', 'HT2', 'HT 2', pHt2, null, { isFinished: htUseActual, isLiveAdjusted: isLive }),
    makePick(match.eventId, 'HT', 'HTO0.5', 'HT O 0.5', pHtO05, null, { isFinished: htUseActual, isLiveAdjusted: isLive }),
    makePick(match.eventId, 'HT', 'HTBTTS', 'HT BTTS Yes', pHtBtts, null, { isFinished: htUseActual, isLiveAdjusted: isLive }),
  ];

  const cleanSheet: PickOption[] = [
    makePick(match.eventId, 'CLEAN_SHEET', 'CSH', `${match.homeAbbr || 'Home'} CS`, pHomeCS, null, pickOpts),
    makePick(match.eventId, 'CLEAN_SHEET', 'CSA', `${match.awayAbbr || 'Away'} CS`, pAwayCS, null, pickOpts),
  ];

  const combos: PickOption[] = [
    makePick(match.eventId, 'COMBO', '1&O1.5', 'W1 & Over 1.5', pW1AndO15, null, pickOpts),
    makePick(match.eventId, 'COMBO', '2&O1.5', 'W2 & Over 1.5', pW2AndO15, null, pickOpts),
    makePick(match.eventId, 'COMBO', '1X&U3.5', '1X & Under 3.5', p1XAndU35, null, pickOpts),
    makePick(match.eventId, 'COMBO', 'X2&U3.5', 'X2 & Under 3.5', pX2AndU35, null, pickOpts),
    makePick(match.eventId, 'COMBO', 'BTTS&O2.5', 'BTTS Yes & Over 2.5', pBttsAndO25, null, pickOpts),
  ];

  // Corners & Cards Poisson projections (real boxscore pace if available!)
  const curCorners =
    stats?.homeStats.corners !== null &&
    stats?.homeStats.corners !== undefined &&
    stats?.awayStats.corners !== null &&
    stats?.awayStats.corners !== undefined
      ? stats.homeStats.corners + stats.awayStats.corners
      : null;

  let remCornersLambda = 9.8;
  let baseCorners = 0;
  let cornersBasis = 'Rata-rata global (~9.8 corner/laga)';
  if (isFinished && curCorners !== null) {
    baseCorners = curCorners;
    remCornersLambda = 0;
    cornersBasis = `Real FT: ${curCorners} corner`;
  } else if (isLive && curCorners !== null && elapsed !== null && elapsed >= 5) {
    baseCorners = curCorners;
    const rate = clamp(curCorners / elapsed, 0.06, 0.22);
    const blendedRate = rate * 0.5 + (9.8 / 90) * 0.5;
    remCornersLambda = blendedRate * Math.max(2, 90 - elapsed);
    cornersBasis = `Proyeksi live (${curCorners} di ${elapsed}')`;
  }

  const corners: PickOption[] = [8.5, 9.5, 10.5].flatMap((ln) => {
    const pOver =
      remCornersLambda === 0
        ? baseCorners > ln
          ? 1
          : 0
        : baseCorners > ln
          ? 1
          : poissonOverProb(remCornersLambda, ln - baseCorners);
    return [
      makePick(match.eventId, 'CORNERS', `CO${ln}`, `Corner Over ${ln}`, pOver, null, { isFinished: remCornersLambda === 0 }),
      makePick(match.eventId, 'CORNERS', `CU${ln}`, `Corner Under ${ln}`, 1 - pOver, null, { isFinished: remCornersLambda === 0 }),
    ];
  });

  const curCards =
    stats?.homeStats.yellowCards !== null &&
    stats?.homeStats.yellowCards !== undefined &&
    stats?.awayStats.yellowCards !== null &&
    stats?.awayStats.yellowCards !== undefined
      ? stats.homeStats.yellowCards +
        stats.awayStats.yellowCards +
        (stats.homeStats.redCards ?? 0) +
        (stats.awayStats.redCards ?? 0)
      : null;

  let remCardsLambda = 4.1;
  let baseCards = 0;
  let cardsBasis = 'Rata-rata global (~4.1 kartu/laga)';
  if (isFinished && curCards !== null) {
    baseCards = curCards;
    remCardsLambda = 0;
    cardsBasis = `Real FT: ${curCards} kartu`;
  } else if (isLive && curCards !== null && elapsed !== null && elapsed >= 10) {
    baseCards = curCards;
    const rate = clamp(curCards / elapsed, 0.02, 0.12);
    const blendedRate = rate * 0.45 + (4.1 / 90) * 0.55;
    remCardsLambda = blendedRate * Math.max(2, 90 - elapsed);
    cardsBasis = `Proyeksi live (${curCards} di ${elapsed}')`;
  }

  const cards: PickOption[] = [3.5, 4.5, 5.5].flatMap((ln) => {
    const pOver =
      remCardsLambda === 0
        ? baseCards > ln
          ? 1
          : 0
        : baseCards > ln
          ? 1
          : poissonOverProb(remCardsLambda, ln - baseCards);
    return [
      makePick(match.eventId, 'CARDS', `KO${ln}`, `Kartu Over ${ln}`, pOver, null, { isFinished: remCardsLambda === 0 }),
      makePick(match.eventId, 'CARDS', `KU${ln}`, `Kartu Under ${ln}`, 1 - pOver, null, { isFinished: remCardsLambda === 0 }),
    ];
  });

  // Curated Top 4 Recommended Picks across distinct markets (always populate up to 4 cards cleanly)
  const best1x2 = [...oneXTwo].sort((a, b) => b.probability - a.probability)[0];
  const bestDC = [...doubleChance].sort((a, b) => b.probability - a.probability)[0];
  const bestBtts = [...btts].sort((a, b) => b.probability - a.probability)[0];
  const bestOUActive = [...overUnder]
    .filter((o) => isFinished || (o.probability > 0.35 && o.probability < 0.995))
    .sort((a, b) => b.probability - a.probability)[0];
  const bestCorner = [...corners]
    .filter((o) => isFinished || (o.probability > 0.45 && o.probability < 0.995))
    .sort((a, b) => b.probability - a.probability)[0];
  const bestCard = [...cards]
    .filter((o) => isFinished || (o.probability > 0.45 && o.probability < 0.995))
    .sort((a, b) => b.probability - a.probability)[0];
  const bestCombo = [...combos]
    .filter((o) => isFinished || (o.probability > 0.40 && o.probability < 0.995))
    .sort((a, b) => b.probability - a.probability)[0];

  const primaryPool = [
    best1x2,
    bestBtts,
    bestOUActive,
    bestDC,
    bestCombo,
    bestCorner,
    bestCard,
  ]
    .filter((x): x is PickOption => Boolean(x))
    .filter((x) => isFinished || (x.probability > 0.4 && x.probability < 0.995));

  primaryPool.sort((a, b) => {
    const aScore = a.probability + (a.edgePct && a.edgePct > 0 ? 0.08 : 0);
    const bScore = b.probability + (b.edgePct && b.edgePct > 0 ? 0.08 : 0);
    return bScore - aScore;
  });

  // Deduplicate by id and take top 4
  const seenTop = new Set<string>();
  const topRecommendations: PickOption[] = [];
  for (const item of primaryPool) {
    if (seenTop.has(item.id)) continue;
    seenTop.add(item.id);
    topRecommendations.push(item);
    if (topRecommendations.length >= 4) break;
  }

  return {
    eventId: match.eventId,
    matchLabel: `${match.homeTeam} vs ${match.awayTeam}`,
    leagueName: match.leagueName,
    basisLabel,
    confidence,
    lambdaHomeFT: Math.round(lambdaHomeFT * 100) / 100,
    lambdaAwayFT: Math.round(lambdaAwayFT * 100) / 100,
    lambdaTotalFT: Math.round((lambdaHomeFT + lambdaAwayFT) * 100) / 100,
    remLambdaHome: Math.round(remLambdaHome * 100) / 100,
    remLambdaAway: Math.round(remLambdaAway * 100) / 100,
    elapsedMinutes: elapsed,
    isLiveAdjusted,
    isFinished,
    topRecommendations,
    oneXTwo,
    doubleChance,
    dnb,
    btts,
    overUnder,
    handicap,
    firstHalf,
    cleanSheet,
    combos,
    corners,
    cards,
    cornersBasis,
    cardsBasis,
    exactScores,
  };
}

export function formatPct(p: number): string {
  return `${(clamp(p, 0, 1) * 100).toFixed(1)}%`;
}

export interface SimpleSlipLeg {
  id: string;
  eventId: string;
  matchLabel: string;
  leagueName: string;
  group: PickGroup;
  code: string;
  label: string;
  probability: number;
  odds: number;
  fairOdds: number | null;
}

export function findSimpleSlipConflicts(legs: SimpleSlipLeg[]): string[] {
  const conflicts: string[] = [];
  const byEvent = new Map<string, SimpleSlipLeg[]>();
  for (const l of legs) {
    const arr = byEvent.get(l.eventId) ?? [];
    arr.push(l);
    byEvent.set(l.eventId, arr);
  }

  for (const [, group] of byEvent) {
    if (group.length < 2) continue;
    const codes = new Set(group.map((g) => g.code));
    const matchName = group[0].matchLabel;

    if (
      (codes.has('1') && codes.has('2')) ||
      (codes.has('1') && codes.has('X')) ||
      (codes.has('X') && codes.has('2'))
    ) {
      conflicts.push(`${matchName}: Bentrok 1X2 (tidak bisa pilih dua hasil FT berbeda).`);
    }
    if (codes.has('1') && codes.has('X2')) {
      conflicts.push(`${matchName}: Bentrok W1 dengan X2.`);
    }
    if (codes.has('2') && codes.has('1X')) {
      conflicts.push(`${matchName}: Bentrok W2 dengan 1X.`);
    }
    if (codes.has('X') && codes.has('12')) {
      conflicts.push(`${matchName}: Bentrok Seri (X) dengan 12.`);
    }
    if (codes.has('YES') && codes.has('NO')) {
      conflicts.push(`${matchName}: Bentrok BTTS Yes dengan BTTS No.`);
    }
    if (codes.has('YES') && (codes.has('U0.5') || codes.has('U1.5'))) {
      conflicts.push(`${matchName}: BTTS Yes mustahil jika Under 1.5 Gol.`);
    }
    if (codes.has('YES') && (codes.has('CSH') || codes.has('CSA'))) {
      conflicts.push(`${matchName}: BTTS Yes bentrok dengan Clean Sheet.`);
    }
    if (codes.has('DNB1') && codes.has('DNB2')) {
      conflicts.push(`${matchName}: Bentrok DNB Home dengan DNB Away.`);
    }
    for (const ln of ['0.5', '1.5', '2.5', '3.5', '4.5']) {
      if (codes.has(`O${ln}`) && codes.has(`U${ln}`)) {
        conflicts.push(`${matchName}: Bentrok Over ${ln} dengan Under ${ln}.`);
      }
    }
    for (const ln of ['8.5', '9.5', '10.5']) {
      if (codes.has(`CO${ln}`) && codes.has(`CU${ln}`)) {
        conflicts.push(`${matchName}: Bentrok Corner Over ${ln} dengan Under ${ln}.`);
      }
    }
    for (const ln of ['3.5', '4.5', '5.5']) {
      if (codes.has(`KO${ln}`) && codes.has(`KU${ln}`)) {
        conflicts.push(`${matchName}: Bentrok Kartu Over ${ln} dengan Under ${ln}.`);
      }
    }
  }
  return conflicts;
}
