export type OddsFormat = 'DEC' | 'US' | 'FRAC';

export function formatOddsByMode(decimalOdds: number | null | undefined, mode: OddsFormat): string {
  if (decimalOdds === null || decimalOdds === undefined || !Number.isFinite(decimalOdds) || decimalOdds <= 1) {
    return '—';
  }
  if (mode === 'DEC') {
    return decimalOdds.toFixed(2);
  }
  if (mode === 'US') {
    if (decimalOdds >= 2) {
      return `+${Math.round((decimalOdds - 1) * 100)}`;
    }
    return `${Math.round(-100 / (decimalOdds - 1))}`;
  }
  // FRAC: clean reduced fraction rounded to nearest common denominator
  const net = decimalOdds - 1;
  const dens = [1, 2, 4, 5, 8, 10, 20, 25, 100];
  let bestNum = Math.round(net * 100);
  let bestDen = 100;
  let bestErr = Number.POSITIVE_INFINITY;
  for (const d of dens) {
    const n = Math.max(1, Math.round(net * d));
    const err = Math.abs(n / d - net);
    if (err < bestErr) {
      bestErr = err;
      bestNum = n;
      bestDen = d;
    }
    if (err < 0.008) break;
  }
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const g = gcd(bestNum, bestDen);
  return `${bestNum / g}/${bestDen / g}`;
}

export function getEdgeVerdict(estProb: number, decimalOdds: number): {
  impliedPct: number;
  estPct: number;
  edgePct: number;
  verdict: 'VALUE' | 'FAIR' | 'SKIP';
} {
  const impliedPct = decimalOdds > 1 ? (1 / decimalOdds) * 100 : 100;
  const estPct = estProb * 100;
  const edgePct = Math.round((estPct - impliedPct) * 10) / 10;
  const verdict: 'VALUE' | 'FAIR' | 'SKIP' =
    edgePct > 3 ? 'VALUE' : edgePct >= 0 ? 'FAIR' : 'SKIP';
  return {
    impliedPct: Math.round(impliedPct * 10) / 10,
    estPct: Math.round(estPct * 10) / 10,
    edgePct,
    verdict,
  };
}

export type LegSimOutcome = 'WIN' | 'HALF_WIN' | 'PUSH' | 'HALF_LOSE' | 'LOSE';

export function getLegMultiplier(odds: number, outcome: LegSimOutcome): number {
  const safeOdds = odds > 1 ? odds : 1;
  switch (outcome) {
    case 'WIN':
      return safeOdds;
    case 'HALF_WIN':
      return 1 + (safeOdds - 1) / 2;
    case 'PUSH':
      return 1;
    case 'HALF_LOSE':
      return 0.5;
    case 'LOSE':
      return 0;
  }
}
