import React, { useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { LiveMatch, LiveMatchStatsResponse } from '../types/live';
import {
  buildMatchPrediction,
  formatPct,
  PickOption,
  SimpleSlipLeg,
} from '../lib/matchProbability';
import { formatOddsByMode, OddsFormat } from '../lib/oddsFormat';

interface MatchPicksPanelProps {
  match: LiveMatch;
  stats?: LiveMatchStatsResponse | null;
  statsLoading: boolean;
  statsError?: string;
  onRefreshStats: () => void;
  selectedPickIds: Set<string>;
  oddsFormat: OddsFormat;
  onTogglePick: (leg: SimpleSlipLeg) => void;
}

const ProbRing: React.FC<{
  pct: number;
  label: string;
  sub?: string;
  strokeColor: string;
}> = ({ pct, label, sub, strokeColor }) => {
  const clamped = Math.max(0, Math.min(100, pct));
  const r = 20;
  const circ = 2 * Math.PI * r;
  const dash = (clamped / 100) * circ;
  return (
    <div className="flex items-center gap-2.5">
      <div className="relative w-12 h-12 shrink-0 flex items-center justify-center">
        <svg viewBox="0 0 48 48" className="w-12 h-12 -rotate-90">
          <circle
            cx="24"
            cy="24"
            r={r}
            fill="none"
            stroke="rgba(255,255,255,0.12)"
            strokeWidth="2.5"
          />
          <circle
            cx="24"
            cy="24"
            r={r}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.5"
            strokeDasharray={`${dash} ${circ}`}
            strokeLinecap="round"
          />
        </svg>
        <span className="font-num text-[11px] font-bold text-white absolute">
          {Math.round(clamped)}%
        </span>
      </div>
      <div className="leading-tight">
        <div className="text-[11px] font-semibold text-white">{label}</div>
        {sub && <div className="font-num text-[10px] text-white/45">{sub}</div>}
      </div>
    </div>
  );
};

export const MatchPicksPanel: React.FC<MatchPicksPanelProps> = ({
  match,
  stats,
  statsLoading,
  statsError,
  onRefreshStats,
  selectedPickIds,
  oddsFormat,
  onTogglePick,
}) => {
  const [innerTab, setInnerTab] = useState<'PICKS' | 'STATS'>('PICKS');

  const report = useMemo(
    () => buildMatchPrediction(match, stats ?? null),
    [match, stats]
  );

  const toLeg = (pick: PickOption): SimpleSlipLeg => ({
    id: pick.id,
    eventId: match.eventId,
    matchLabel: `${match.homeTeam} vs ${match.awayTeam}`,
    leagueName: match.leagueName,
    group: pick.group,
    code: pick.code,
    label: pick.label,
    probability: pick.probability,
    odds: Math.max(1.01, pick.feedOdds ?? pick.fairOdds ?? 1.5),
    fairOdds: pick.fairOdds,
  });

  // Clean, flat sportsbook chip matching the Pinterest pin's [1x 1.23] [x 2.23] [2x 1.21] style
  const renderChip = (pick: PickOption, emphasize = false) => {
    const active = selectedPickIds.has(pick.id);
    const disabled = pick.statusNote === 'MISS' && report.isFinished;
    const oddsText = pick.feedOdds
      ? formatOddsByMode(pick.feedOdds, oddsFormat)
      : pick.fairOdds
        ? formatOddsByMode(pick.fairOdds, oddsFormat)
        : '';

    return (
      <button
        key={pick.id}
        type="button"
        disabled={disabled}
        onClick={() => onTogglePick(toLeg(pick))}
        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-[12px] transition-colors whitespace-nowrap border ${
          active
            ? 'bg-white text-[#0E0C0D] border-white font-semibold'
            : emphasize
              ? 'bg-white/[0.92] text-[#0E0C0D] border-white font-semibold hover:bg-white'
              : disabled
                ? 'bg-white/[0.02] text-white/25 border-white/[0.06] cursor-not-allowed'
                : 'bg-white/[0.05] text-white/90 border-white/[0.11] hover:bg-white/[0.12] hover:border-white/25'
        }`}
      >
        <span className={active || emphasize ? 'font-semibold' : 'text-white/80 font-medium'}>
          {pick.label}
        </span>
        <span
          className={`font-num font-bold ${
            active || emphasize
              ? 'text-[#0E0C0D]'
              : pick.statusNote === 'HIT' || pick.probability >= 0.65
                ? 'text-[#22C55E]'
                : pick.statusNote === 'MISS'
                  ? 'text-white/30'
                  : 'text-white'
          }`}
        >
          {formatPct(pick.probability)}
        </span>
        {oddsText && (
          <span
            className={`font-num text-[10.5px] ${
              active || emphasize ? 'text-black/55' : 'text-white/40'
            }`}
          >
            {pick.feedOdds ? `@${oddsText}` : oddsText}
          </span>
        )}
        {pick.statusNote === 'HIT' && !active && !emphasize && (
          <span className="text-[9px] font-bold uppercase tracking-wider text-[#22C55E]">
            HIT
          </span>
        )}
      </button>
    );
  };

  const renderRow = (title: string, note: string | null, picks: PickOption[], markBest = false) => {
    const bestId = markBest
      ? [...picks]
          .filter((p) => p.statusNote !== 'MISS')
          .sort((a, b) => b.probability - a.probability)[0]?.id
      : undefined;

    return (
      <div className="py-3 border-b border-white/[0.07] last:border-b-0 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4">
        <div className="sm:w-40 shrink-0">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-white/60">
            {title}
          </div>
          {note && <div className="text-[10px] text-white/35 mt-0.5">{note}</div>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 flex-1">
          {picks.map((p) => renderChip(p, false && p.id === bestId))}
        </div>
      </div>
    );
  };

  const statCompareRow = (
    label: string,
    homeVal: number | null,
    awayVal: number | null,
    suffix = ''
  ) => {
    const hv = homeVal ?? 0;
    const av = awayVal ?? 0;
    const sum = hv + av || 1;
    const hPct = homeVal === null && awayVal === null ? 50 : (hv / sum) * 100;
    return (
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px] font-num">
          <span className="text-white w-12 text-left font-medium">
            {homeVal !== null ? `${homeVal}${suffix}` : '—'}
          </span>
          <span className="text-white/45 font-sans text-[10px] uppercase tracking-[0.06em]">
            {label}
          </span>
          <span className="text-white w-12 text-right font-medium">
            {awayVal !== null ? `${awayVal}${suffix}` : '—'}
          </span>
        </div>
        <div className="h-[2px] bg-white/10 flex overflow-hidden">
          <div className="h-full bg-[#22C55E]" style={{ width: `${hPct}%` }} />
          <div className="h-full bg-white/30" style={{ width: `${100 - hPct}%` }} />
        </div>
      </div>
    );
  };

  const w1Pct = (report.oneXTwo[0]?.probability ?? 0) * 100;
  const xPct = (report.oneXTwo[1]?.probability ?? 0) * 100;
  const w2Pct = (report.oneXTwo[2]?.probability ?? 0) * 100;
  const bttsPct = (report.btts[0]?.probability ?? 0) * 100;

  return (
    <div className="space-y-4 text-white">
      {/* Top Ring Probability Summary + Minimal Underline Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
        <div className="flex flex-wrap items-center gap-5 sm:gap-7">
          <ProbRing
            pct={w1Pct}
            label={`W1 ${match.homeAbbr || 'Home'}`}
            sub={report.oneXTwo[0]?.feedOdds ? `@${formatOddsByMode(report.oneXTwo[0].feedOdds, oddsFormat)}` : undefined}
            strokeColor="#10B981"
          />
          <ProbRing
            pct={xPct}
            label="Seri (X)"
            sub={report.oneXTwo[1]?.feedOdds ? `@${formatOddsByMode(report.oneXTwo[1].feedOdds, oddsFormat)}` : undefined}
            strokeColor="rgba(236,238,242,0.55)"
          />
          <ProbRing
            pct={w2Pct}
            label={`W2 ${match.awayAbbr || 'Away'}`}
            sub={report.oneXTwo[2]?.feedOdds ? `@${formatOddsByMode(report.oneXTwo[2].feedOdds, oddsFormat)}` : undefined}
            strokeColor="#F59E0B"
          />
          <ProbRing
            pct={bttsPct}
            label="BTTS Yes"
            sub={report.btts[0]?.fairOdds ? `Fair ${formatOddsByMode(report.btts[0].fairOdds, oddsFormat)}` : undefined}
            strokeColor="#ECEEF2"
          />
        </div>

        <div className="flex items-center gap-5">
          <div className="flex items-center gap-4 text-[12px]">
            <button
              type="button"
              onClick={() => setInnerTab('PICKS')}
              className={`pb-1 border-b-2 transition-colors font-medium ${
                innerTab === 'PICKS'
                  ? 'text-white border-white'
                  : 'text-white/45 border-transparent hover:text-white/80'
              }`}
            >
              Semua Pick
            </button>
            <button
              type="button"
              onClick={() => setInnerTab('STATS')}
              className={`pb-1 border-b-2 transition-colors font-medium ${
                innerTab === 'STATS'
                  ? 'text-white border-white'
                  : 'text-white/45 border-transparent hover:text-white/80'
              }`}
            >
              Statistik Live
            </button>
          </div>

          <button
            type="button"
            onClick={onRefreshStats}
            disabled={statsLoading}
            title="Refresh data statistik"
            className="text-white/50 hover:text-white transition-colors disabled:opacity-40"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${statsLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Basis Line (single quiet sentence, zero noisy badges) */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/45">
        <span>
          Sumber hitung: <span className="text-white/75">{report.basisLabel}</span>
          {!report.isFinished && (
            <>
              {' '}· xG Est{' '}
              <span className="font-num text-white/80">
                {report.lambdaHomeFT} – {report.lambdaAwayFT}
              </span>
            </>
          )}
        </span>
        <span>Klik pilihan mana saja untuk masuk ke Slip</span>
      </div>

      {innerTab === 'PICKS' ? (
        <div className="space-y-4">
          {/* Top White Pill Strip (directly inspired by Pinterest pin bottom strip) */}
          {report.topRecommendations.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1 pb-2">
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.07em] text-white/45 mr-1">
                Saran Utama
              </span>
              {report.topRecommendations.map((pick, idx) =>
                renderChip(pick, idx === 0 || selectedPickIds.has(pick.id))
              )}
            </div>
          )}

          {/* Clean Editorial Market Rows — Zero Card Soup, Zero Heavy Progress Bars */}
          <div className="border-t border-white/[0.08]">
            {renderRow('1X2 (Full Time)', null, report.oneXTwo, true)}
            {renderRow('Double Chance', null, report.doubleChance)}
            {renderRow('Draw No Bet', 'Void jika seri', report.dnb)}
            {renderRow('BTTS', 'Kedua tim gol', report.btts)}
            {renderRow('Over / Under Gol', 'Total FT', report.overUnder)}
            {renderRow('Asian Handicap', 'Spread gol', report.handicap)}
            {renderRow('Babak 1 (HT)', 'Separuh laga', report.firstHalf)}
            {renderRow('Clean Sheet', 'Tanpa kebobolan', report.cleanSheet)}
            {renderRow('Combo Pick', 'Gabungan', report.combos)}
            {renderRow('Corner O/U', report.cornersBasis, report.corners)}
            {renderRow('Kartu O/U', report.cardsBasis, report.cards)}

            {/* Exact Scores Inline Strip */}
            <div className="py-3 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4">
              <div className="sm:w-40 shrink-0">
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-white/60">
                  Skor Prediksi
                </div>
                <div className="text-[10px] text-white/35 mt-0.5">4 skor paling mungkin</div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {report.exactScores.map((sc) => (
                  <div
                    key={sc.score}
                    className="inline-flex items-baseline gap-2 px-3 py-1.5 rounded-md bg-white/[0.04] border border-white/[0.09] font-num"
                  >
                    <span className="text-[13px] font-bold text-white">{sc.score}</span>
                    <span className="text-[11px] text-[#22C55E] font-semibold">
                      {formatPct(sc.probability)}
                    </span>
                    <span className="text-[10px] text-white/35">
                      {sc.fairOdds ? formatOddsByMode(sc.fairOdds, oddsFormat) : '—'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-1">
          {statsLoading && !stats ? (
            <div className="text-[12px] text-white/45 font-num">
              Mengambil statistik real-time dari ESPN...
            </div>
          ) : statsError && !stats ? (
            <div className="text-[12px] text-[#FCA5A5]">{statsError}</div>
          ) : stats ? (
            <>
              <div className="space-y-3">
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-white/55 border-b border-white/10 pb-2">
                  Statistik Pertandingan
                  {stats.htHome !== null ? ` · HT ${stats.htHome}-${stats.htAway}` : ''}
                </div>
                <div className="space-y-2.5">
                  {statCompareRow('Possession', stats.homeStats.possessionPct, stats.awayStats.possessionPct, '%')}
                  {statCompareRow('Shots', stats.homeStats.totalShots, stats.awayStats.totalShots)}
                  {statCompareRow('On Target', stats.homeStats.shotsOnTarget, stats.awayStats.shotsOnTarget)}
                  {statCompareRow('Corners', stats.homeStats.corners, stats.awayStats.corners)}
                  {statCompareRow('Yellow Cards', stats.homeStats.yellowCards, stats.awayStats.yellowCards)}
                  {statCompareRow('Red Cards', stats.homeStats.redCards, stats.awayStats.redCards)}
                  {statCompareRow('Fouls', stats.homeStats.fouls, stats.awayStats.fouls)}
                </div>
              </div>

              <div className="space-y-3">
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-white/55 border-b border-white/10 pb-2">
                  Timeline ({stats.keyEvents.length})
                </div>
                {stats.keyEvents.length === 0 ? (
                  <div className="text-[12px] text-white/45">
                    Belum ada kejadian gol/kartu tercatat.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1 text-[11.5px]">
                    {stats.keyEvents.map((ke, idx) => (
                      <div
                        key={`${ke.clock}-${idx}`}
                        className="flex items-start gap-2.5 border-b border-white/[0.06] pb-1.5 last:border-b-0"
                      >
                        <span className="font-num text-[10.5px] text-white/40 w-10 shrink-0">
                          {ke.clock || '—'}
                        </span>
                        <span
                          className={`font-num text-[10px] font-semibold shrink-0 w-9 ${
                            ke.isGoal
                              ? 'text-[#22C55E]'
                              : ke.isRed
                                ? 'text-[#EF4444]'
                                : ke.isYellow
                                  ? 'text-[#F59E0B]'
                                  : 'text-white/45'
                          }`}
                        >
                          {ke.isGoal ? 'GOL' : ke.isRed ? 'RED' : ke.isYellow ? 'YC' : 'INFO'}
                        </span>
                        <span className="text-white/85 leading-snug">{ke.text || ke.type}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="text-[12px] text-white/45">
              Statistik boxscore belum tersedia untuk laga ini.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
