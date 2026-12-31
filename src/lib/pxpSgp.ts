import {
  MarketCategory,
  SgpConflict,
  TicketLeg,
} from '../types/pxp';

interface AtomicSelection {
  kind: '1X2' | 'DC' | 'DNB' | 'AH' | 'OU_GOALS' | 'TT_HOME' | 'TT_AWAY' | 'BTTS' | 'CORNERS_OU' | 'CORNERS_TEAM' | 'CORNERS_AH' | 'CORNERS_1X2' | 'CARDS_OU' | 'CARDS_AH' | 'BOOKING_PTS' | 'HT_FT' | 'UNKNOWN';
  period: 'FT' | 'HT';
  pick: string;
  line: number | null;
}

function decomposeLeg(leg: TicketLeg): AtomicSelection[] {
  const sel = leg.selection.trim();
  const sl = sel.toLowerCase();
  const p = leg.period;

  if (leg.category === MarketCategory.COMBO) {
    const parts = sel.split(/[&+]/).map((s) => s.trim()).filter(Boolean);
    const out: AtomicSelection[] = [];
    for (const part of parts) {
      const pl = part.toLowerCase();
      if (pl === '1' || pl === 'w1' || pl === 'home') {
        out.push({ kind: '1X2', period: p, pick: '1', line: null });
      } else if (pl === 'x' || pl === 'draw') {
        out.push({ kind: '1X2', period: p, pick: 'X', line: null });
      } else if (pl === '2' || pl === 'w2' || pl === 'away') {
        out.push({ kind: '1X2', period: p, pick: '2', line: null });
      } else if (['1x', '12', 'x2'].includes(pl)) {
        out.push({ kind: 'DC', period: p, pick: pl.toUpperCase(), line: null });
      } else if (pl.includes('btts')) {
        out.push({
          kind: 'BTTS',
          period: p,
          pick: pl.includes('no') ? 'NO' : 'YES',
          line: null,
        });
      } else if (pl.includes('corner')) {
        const m = pl.match(/(\d+(?:\.\d+)?)/);
        out.push({
          kind: 'CORNERS_OU',
          period: p,
          pick: pl.includes('u') ? 'UNDER' : 'OVER',
          line: m ? Number(m[1]) : null,
        });
      } else {
        const ou = pl.match(/^(o|over|to|u|under|tu)\s*(\d+(?:\.\d+)?)$/);
        if (ou) {
          const isOver = ou[1].startsWith('o') || ou[1].startsWith('to');
          out.push({
            kind: 'OU_GOALS',
            period: p,
            pick: isOver ? 'OVER' : 'UNDER',
            line: Number(ou[2]),
          });
        } else {
          out.push({ kind: 'UNKNOWN', period: p, pick: part.toUpperCase(), line: leg.line });
        }
      }
    }
    return out;
  }

  const map: Record<MarketCategory, AtomicSelection['kind']> = {
    [MarketCategory.ONE_X_TWO]: '1X2',
    [MarketCategory.DOUBLE_CHANCE]: 'DC',
    [MarketCategory.DNB]: 'DNB',
    [MarketCategory.ASIAN_HANDICAP]: 'AH',
    [MarketCategory.OVER_UNDER]: 'OU_GOALS',
    [MarketCategory.TEAM_TOTAL_HOME]: 'TT_HOME',
    [MarketCategory.TEAM_TOTAL_AWAY]: 'TT_AWAY',
    [MarketCategory.BTTS]: 'BTTS',
    [MarketCategory.CORNERS_OU]: 'CORNERS_OU',
    [MarketCategory.CORNERS_TEAM_HOME]: 'CORNERS_TEAM',
    [MarketCategory.CORNERS_TEAM_AWAY]: 'CORNERS_TEAM',
    [MarketCategory.CORNERS_AH]: 'CORNERS_AH',
    [MarketCategory.CORNERS_1X2]: 'CORNERS_1X2',
    [MarketCategory.CARDS_OU]: 'CARDS_OU',
    [MarketCategory.CARDS_AH]: 'CARDS_AH',
    [MarketCategory.BOOKING_POINTS_OU]: 'BOOKING_PTS',
    [MarketCategory.HT_FT]: 'HT_FT',
    [MarketCategory.COMBO]: 'UNKNOWN',
  };

  let pick = sel.toUpperCase();
  if (map[leg.category] === '1X2') {
    pick = sl === 'w1' || sl === 'home' ? '1' : sl === 'w2' || sl === 'away' ? '2' : sl === 'draw' ? 'X' : pick;
  } else if (map[leg.category] === 'DNB') {
    pick = sl.includes('1') || sl.includes('home') ? '1' : '2';
  } else if (map[leg.category] === 'AH' || map[leg.category] === 'CORNERS_AH' || map[leg.category] === 'CARDS_AH') {
    pick = sl.includes('away') || sl.includes('2') || sl === 'h2' ? 'AWAY' : 'HOME';
  } else if (
    map[leg.category] === 'OU_GOALS' ||
    map[leg.category] === 'TT_HOME' ||
    map[leg.category] === 'TT_AWAY' ||
    map[leg.category] === 'CORNERS_OU' ||
    map[leg.category] === 'CORNERS_TEAM' ||
    map[leg.category] === 'CARDS_OU' ||
    map[leg.category] === 'BOOKING_PTS'
  ) {
    pick = sl.startsWith('o') || sl.startsWith('to') ? 'OVER' : 'UNDER';
  } else if (map[leg.category] === 'BTTS') {
    pick = sl.startsWith('y') || sl === 'gg' ? 'YES' : 'NO';
  }

  return [{ kind: map[leg.category], period: p, pick, line: leg.line }];
}

function compareAtomicPair(
  a: AtomicSelection,
  b: AtomicSelection
): { type: 'HARD_CONFLICT' | 'DEPENDENCY_CONFLICT'; reason: string } | null {
  // Same-period exact market overlaps
  if (a.period === b.period) {
    // 1X2 vs 1X2
    if (a.kind === '1X2' && b.kind === '1X2') {
      return {
        type: 'HARD_CONFLICT',
        reason:
          a.pick === b.pick
            ? 'Duplikasi pilihan 1X2 yang sama pada laga ini.'
            : `Kontradiksi 1X2 (${a.pick} vs ${b.pick}) tidak dapat terjadi bersamaan.`,
      };
    }
    // DC vs DC
    if (a.kind === 'DC' && b.kind === 'DC') {
      return {
        type: 'DEPENDENCY_CONFLICT',
        reason: `Dua pilihan Double Chance (${a.pick} & ${b.pick}) saling tumpang tindih/berlawanan.`,
      };
    }
    // 1X2 vs DC
    if (
      (a.kind === '1X2' && b.kind === 'DC') ||
      (a.kind === 'DC' && b.kind === '1X2')
    ) {
      const m = a.kind === '1X2' ? a : b;
      const dc = a.kind === 'DC' ? a : b;
      if (!dc.pick.includes(m.pick)) {
        return {
          type: 'HARD_CONFLICT',
          reason: `1X2 (${m.pick}) bertentangan mutlak dengan Double Chance (${dc.pick}).`,
        };
      }
      return {
        type: 'DEPENDENCY_CONFLICT',
        reason: `1X2 (${m.pick}) sudah mencakup / mengunci Double Chance (${dc.pick}).`,
      };
    }
    // 1X2 vs DNB
    if (
      (a.kind === '1X2' && b.kind === 'DNB') ||
      (a.kind === 'DNB' && b.kind === '1X2')
    ) {
      const m = a.kind === '1X2' ? a : b;
      const dnb = a.kind === 'DNB' ? a : b;
      if (m.pick !== dnb.pick) {
        return {
          type: 'HARD_CONFLICT',
          reason: `1X2 (${m.pick}) bertentangan dengan DNB (${dnb.pick}).`,
        };
      }
      return {
        type: 'DEPENDENCY_CONFLICT',
        reason: `1X2 (${m.pick}) dan DNB (${dnb.pick}) berkorelasi penuh (redundan).`,
      };
    }
    // 1X2 vs AH
    if (
      (a.kind === '1X2' && b.kind === 'AH') ||
      (a.kind === 'AH' && b.kind === '1X2')
    ) {
      const m = a.kind === '1X2' ? a : b;
      const ah = a.kind === 'AH' ? a : b;
      const sameSide =
        (m.pick === '1' && ah.pick === 'HOME') ||
        (m.pick === '2' && ah.pick === 'AWAY');
      if (!sameSide && m.pick !== 'X' && (ah.line ?? 0) <= -0.5) {
        return {
          type: 'HARD_CONFLICT',
          reason: `1X2 (${m.pick}) berlawanan dengan AH ${ah.pick} ${ah.line}.`,
        };
      }
      return {
        type: 'DEPENDENCY_CONFLICT',
        reason: `1X2 (${m.pick}) dan Asian Handicap (${ah.pick} ${ah.line}) berkorelasi tinggi pada laga yang sama.`,
      };
    }
    // AH vs AH
    if (a.kind === 'AH' && b.kind === 'AH') {
      if (a.pick !== b.pick) {
        return {
          type: 'HARD_CONFLICT',
          reason: `Dua sisi Asian Handicap berlawanan (${a.pick} vs ${b.pick}).`,
        };
      }
      return {
        type: 'DEPENDENCY_CONFLICT',
        reason: 'Dua pilihan Asian Handicap pada laga & periode yang sama tidak independen.',
      };
    }
    // O/U vs O/U same type
    if (
      a.kind === b.kind &&
      ['OU_GOALS', 'TT_HOME', 'TT_AWAY', 'CORNERS_OU', 'CORNERS_TEAM', 'CARDS_OU', 'BOOKING_PTS'].includes(a.kind)
    ) {
      if (a.pick !== b.pick) {
        if ((a.pick === 'OVER' && (a.line ?? 0) >= (b.line ?? 0)) || (a.pick === 'UNDER' && (a.line ?? 0) <= (b.line ?? 0))) {
          return {
            type: 'HARD_CONFLICT',
            reason: `Over/Under bertentangan (${a.pick} ${a.line} vs ${b.pick} ${b.line}).`,
          };
        }
      }
      return {
        type: 'DEPENDENCY_CONFLICT',
        reason: `Dua market ${a.kind} pada laga yang sama berkorelasi kuat.`,
      };
    }
    // BTTS vs BTTS
    if (a.kind === 'BTTS' && b.kind === 'BTTS') {
      return {
        type: 'HARD_CONFLICT',
        reason: `BTTS (${a.pick}) dan BTTS (${b.pick}) bentrok di laga yang sama.`,
      };
    }
    // BTTS Yes vs Under 1.5 Goals (mathematically impossible!)
    if (
      (a.kind === 'BTTS' && b.kind === 'OU_GOALS') ||
      (a.kind === 'OU_GOALS' && b.kind === 'BTTS')
    ) {
      const btts = a.kind === 'BTTS' ? a : b;
      const ou = a.kind === 'OU_GOALS' ? a : b;
      if (btts.pick === 'YES' && ou.pick === 'UNDER' && (ou.line ?? 99) < 2.0) {
        return {
          type: 'HARD_CONFLICT',
          reason: `Mustahil secara matematis: BTTS Yes membutuhkan minimal 2 gol (bertentangan dengan Under ${ou.line}).`,
        };
      }
      return {
        type: 'DEPENDENCY_CONFLICT',
        reason: `BTTS (${btts.pick}) dan Total Gol (${ou.pick} ${ou.line}) berkorelasi langsung.`,
      };
    }
    // Cards vs Booking Points
    if (
      (a.kind === 'CARDS_OU' && b.kind === 'BOOKING_PTS') ||
      (a.kind === 'BOOKING_PTS' && b.kind === 'CARDS_OU') ||
      (a.kind === 'CARDS_AH' && b.kind === 'CARDS_OU') ||
      (a.kind === 'CARDS_OU' && b.kind === 'CARDS_AH')
    ) {
      return {
        type: 'DEPENDENCY_CONFLICT',
        reason: 'Market Kartu dan Booking Points pada laga yang sama mengukur variabel yang sama.',
      };
    }
    // Corners FT vs Team Corners / AH / 1X2
    const cornerKinds = ['CORNERS_OU', 'CORNERS_TEAM', 'CORNERS_AH', 'CORNERS_1X2'];
    if (cornerKinds.includes(a.kind) && cornerKinds.includes(b.kind)) {
      return {
        type: 'DEPENDENCY_CONFLICT',
        reason: 'Dua market Corner pada laga & periode yang sama saling berkorelasi.',
      };
    }
    // Team Total vs 1X2 / BTTS
    if (
      ((a.kind === 'TT_HOME' || a.kind === 'TT_AWAY') && ['1X2', 'BTTS', 'OU_GOALS'].includes(b.kind)) ||
      ((b.kind === 'TT_HOME' || b.kind === 'TT_AWAY') && ['1X2', 'BTTS', 'OU_GOALS'].includes(a.kind))
    ) {
      return {
        type: 'DEPENDENCY_CONFLICT',
        reason: 'Team Total Gol berkorelasi langsung dengan hasil laga / BTTS / Total Gol.',
      };
    }
  }

  // Cross-period HT/FT checks
  if (a.kind === 'HT_FT' && b.kind === 'HT_FT') {
    return {
      type: 'HARD_CONFLICT',
      reason: `Dua pilihan HT/FT berbeda (${a.pick} vs ${b.pick}) tidak bisa terjadi bersamaan.`,
    };
  }
  if (
    (a.kind === 'HT_FT' && b.kind === '1X2') ||
    (a.kind === '1X2' && b.kind === 'HT_FT')
  ) {
    const hf = a.kind === 'HT_FT' ? a : b;
    const m = a.kind === '1X2' ? a : b;
    const [hfH, hfF] = hf.pick.split('/');
    if (m.period === 'FT' && hfF && hfF !== m.pick) {
      return {
        type: 'HARD_CONFLICT',
        reason: `HT/FT (${hf.pick}) bertentangan dengan FT 1X2 (${m.pick}).`,
      };
    }
    if (m.period === 'HT' && hfH && hfH !== m.pick) {
      return {
        type: 'HARD_CONFLICT',
        reason: `HT/FT (${hf.pick}) bertentangan dengan HT 1X2 (${m.pick}).`,
      };
    }
    return {
      type: 'DEPENDENCY_CONFLICT',
      reason: `HT/FT (${hf.pick}) mengunci hasil ${m.period} 1X2 (${m.pick}).`,
    };
  }

  // Catch-all: same matchId any pair in standard accumulator is dependent
  return {
    type: 'DEPENDENCY_CONFLICT',
    reason: 'Dua pilihan dari pertandingan yang sama memiliki korelasi Same-Game (tidak independen untuk perkalian parlay lurus).',
  };
}

export function checkSlipConflicts(legs: TicketLeg[]): SgpConflict[] {
  const conflicts: SgpConflict[] = [];

  for (let i = 0; i < legs.length; i++) {
    for (let j = i + 1; j < legs.length; j++) {
      const legA = legs[i];
      const legB = legs[j];
      if (legA.matchId !== legB.matchId) continue;

      const atomsA = decomposeLeg(legA);
      const atomsB = decomposeLeg(legB);

      let chosen: { type: 'HARD_CONFLICT' | 'DEPENDENCY_CONFLICT'; reason: string } | null = null;
      for (const aa of atomsA) {
        for (const ab of atomsB) {
          const res = compareAtomicPair(aa, ab);
          if (res) {
            if (!chosen || (res.type === 'HARD_CONFLICT' && chosen.type !== 'HARD_CONFLICT')) {
              chosen = res;
            }
          }
        }
      }

      if (chosen) {
        conflicts.push({
          id: `${legA.marketId}::${legB.marketId}`,
          matchId: legA.matchId,
          matchLabel: legA.matchLabel,
          legA,
          legB,
          type: chosen.type,
          reason: chosen.reason,
        });
      }
    }
  }

  return conflicts;
}

export function hasHardConflict(conflicts: SgpConflict[]): boolean {
  return conflicts.some((c) => c.type === 'HARD_CONFLICT');
}
