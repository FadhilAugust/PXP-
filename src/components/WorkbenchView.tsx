import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Plus, Check, Trash2, Edit3, AlertTriangle } from 'lucide-react';
import {
  MarketRecord,
  MatchRecord,
  MatchStatus,
  PxpSettings,
  VerificationStatus,
} from '../types/pxp';
import {
  calculateOverround,
  edgePct,
  evPct,
  formatKickoffWIB,
  formatMarketSelection,
  formatNum,
  formatOdds,
  formatPct,
} from '../lib/pxpMath';
import { EdgeBarSvg, SparklineSvg, StatusBadge } from './ui/Primitives';

interface WorkbenchViewProps {
  matches: MatchRecord[];
  markets: MarketRecord[];
  activeSlipIds: string[];
  settings: PxpSettings;
  searchQuery: string;
  onToggleSlipLeg: (marketId: string) => void;
  onLoadDemo: () => void;
  onClearDemo: () => void;
  onOpenIngestion: (matchIdForOverride?: string) => void;
  onApplyNoVigProb: (marketId: string, prob: number) => void;
  onUpdateMarketProb: (marketId: string, prob: number | null) => void;
  onDeleteMatch: (matchId: string) => void;
  onToggleDensity: () => void;
}

export const WorkbenchView: React.FC<WorkbenchViewProps> = ({
  matches,
  markets,
  activeSlipIds,
  settings,
  searchQuery,
  onToggleSlipLeg,
  onLoadDemo,
  onClearDemo,
  onOpenIngestion,
  onApplyNoVigProb,
  onUpdateMarketProb,
  onDeleteMatch,
  onToggleDensity,
}) => {
  const [leagueFilter, setLeagueFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [expandedIds, setExpandedIds] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState<'kickoff' | 'league' | 'markets'>('kickoff');

  const hasDemoData = matches.some((m) => m.isDemo);
  const leagues = useMemo(
    () => Array.from(new Set(matches.map((m) => m.league))).sort(),
    [matches]
  );

  const marketCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const mk of markets) {
      map.set(mk.matchId, (map.get(mk.matchId) ?? 0) + 1);
    }
    return map;
  }, [markets]);

  const filteredMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return matches
      .filter((m) => {
        if (leagueFilter !== 'ALL' && m.league !== leagueFilter) return false;
        if (statusFilter !== 'ALL' && m.verificationStatus !== statusFilter) return false;
        if (q) {
          const hay = `${m.homeTeam} ${m.awayTeam} ${m.league} ${m.notes}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'league') return a.league.localeCompare(b.league);
        if (sortBy === 'markets') {
          return (marketCountMap.get(b.id) ?? 0) - (marketCountMap.get(a.id) ?? 0);
        }
        return (a.kickoffISO || '9999').localeCompare(b.kickoffISO || '9999');
      });
  }, [matches, leagueFilter, statusFilter, searchQuery, sortBy, marketCountMap]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const compact = settings.densityMode === 'compact';

  const getDriftPct = (mk: MarketRecord): number | null => {
    if (mk.previousOdds === null || mk.previousOdds <= 1) return null;
    return ((mk.odds - mk.previousOdds) / mk.previousOdds) * 100;
  };

  if (matches.length === 0) {
    return (
      <div className="p-6 max-w-2xl mx-auto mt-10">
        <div className="pxp-panel p-6 space-y-4">
          <div className="space-y-1.5">
            <div className="pxp-label">Workbench Kosong</div>
            <h1 className="text-[18px] font-semibold text-[#ECEEF2]">
              Belum ada pertandingan atau odds tercatat
            </h1>
            <p className="text-[12.5px] text-[#8490A0] leading-relaxed">
              Demi mencegah halusinasi, PXP tidak pernah memuat data pertandingan fiktif secara
              otomatis. Mulai dengan menempel teks/JSON/tabel 1xBet di Ingestion Lab, atau muat 3
              laga contoh berlabel jelas [DEMO/SANDBOX] untuk menguji kalkulasi parlay dan SGP.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => onOpenIngestion()}
              className="pxp-btn pxp-btn-win"
            >
              Buka Ingestion Lab
            </button>
            <button type="button" onClick={onLoadDemo} className="pxp-btn">
              Muat Contoh Demo [DEMO/SANDBOX]
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-3 space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#222933]">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter liga"
            value={leagueFilter}
            onChange={(e) => setLeagueFilter(e.target.value)}
            className="pxp-input"
          >
            <option value="ALL">Semua Liga ({matches.length})</option>
            {leagues.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter status verifikasi"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="pxp-input"
          >
            <option value="ALL">Semua Status</option>
            <option value={VerificationStatus.VERIFIED_REAL}>[VERIFIED REAL]</option>
            <option value={VerificationStatus.FROM_PASTE}>[FROM PASTE/1XBET]</option>
            <option value={VerificationStatus.NEEDS_CHECK}>[NEEDS SEARCH CHECK]</option>
          </select>

          <select
            aria-label="Urutkan pertandingan"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'kickoff' | 'league' | 'markets')}
            className="pxp-input"
          >
            <option value="kickoff">Urut: Kickoff</option>
            <option value="league">Urut: Liga</option>
            <option value="markets">Urut: Jumlah Market</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          {hasDemoData && (
            <button type="button" onClick={onClearDemo} className="pxp-btn pxp-btn-danger">
              Hapus Data Demo
            </button>
          )}
          <button type="button" onClick={onToggleDensity} className="pxp-btn">
            Kerapatan: {compact ? 'Compact' : 'Standard'}
          </button>
        </div>
      </div>

      {/* Matches Data Grid */}
      <div className="pxp-panel overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className="pxp-th text-left w-6" aria-label="Expand" />
              <th className="pxp-th text-left">Pertandingan</th>
              <th className="pxp-th text-left">Liga</th>
              <th className="pxp-th text-left">Kickoff</th>
              <th className="pxp-th text-center">Laga</th>
              <th className="pxp-th text-right">Skor</th>
              <th className="pxp-th text-right">xG</th>
              <th className="pxp-th text-right">C/K</th>
              <th className="pxp-th text-right">Mkt</th>
              <th className="pxp-th text-center">Verif</th>
              <th className="pxp-th text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {filteredMatches.map((m) => {
              const isOpen = expandedIds.includes(m.id);
              const mMarkets = markets.filter((mk) => mk.matchId === m.id);
              const rs = m.realStats;
              const hasDriftAlert = mMarkets.some((mk) => {
                const d = getDriftPct(mk);
                return d !== null && Math.abs(d) >= settings.oddsDriftWarnPct;
              });
              const tdCls = compact ? 'pxp-td pxp-td-compact' : 'pxp-td';

              // Group markets by marketGroupKey for Overround / Vig calc
              const groups = new Map<string, MarketRecord[]>();
              for (const mk of mMarkets) {
                const key = mk.marketGroupKey || `${mk.matchId}|${mk.period}|${mk.category}`;
                const arr = groups.get(key) ?? [];
                arr.push(mk);
                groups.set(key, arr);
              }

              return (
                <React.Fragment key={m.id}>
                  <tr className="hover:bg-[#19202A] transition-colors">
                    <td className={tdCls}>
                      <button
                        type="button"
                        onClick={() => toggleExpand(m.id)}
                        aria-label={`${isOpen ? 'Tutup' : 'Buka'} detail ${m.homeTeam} vs ${m.awayTeam}`}
                        className="text-[#8490A0] hover:text-[#ECEEF2]"
                      >
                        {isOpen ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </td>
                    <td className={`${tdCls} min-w-[175px]`}>
                      <button
                        type="button"
                        onClick={() => toggleExpand(m.id)}
                        className="text-left group block max-w-[230px]"
                      >
                        <div className="font-semibold text-[#ECEEF2] group-hover:text-[#10B981] transition-colors leading-snug truncate">
                          {m.homeTeam} vs {m.awayTeam}
                        </div>
                        {(hasDriftAlert || m.claims.length > 0) && (
                          <div className="flex items-center gap-2 mt-0.5 font-num text-[9.5px] text-[#8490A0] whitespace-nowrap">
                            {hasDriftAlert && (
                              <span className="inline-flex items-center text-[#F59E0B]">
                                <AlertTriangle className="w-2.5 h-2.5 mr-0.5" />
                                DRIFT
                              </span>
                            )}
                            {m.claims.length > 0 && <span>{m.claims.length} klaim</span>}
                          </div>
                        )}
                      </button>
                    </td>
                    <td className={`${tdCls} text-[#8490A0] max-w-[125px] truncate`}>{m.league}</td>
                    <td className={`${tdCls} font-num text-[#8490A0] whitespace-nowrap text-[10.5px]`}>
                      {formatKickoffWIB(m.kickoffISO, settings.timezone).replace(' WIB', '')}
                    </td>
                    <td className={`${tdCls} text-center font-num text-[10px] whitespace-nowrap`}>
                      <span
                        className={
                          m.status === MatchStatus.FT
                            ? 'text-[#10B981]'
                            : m.status === MatchStatus.LIVE
                              ? 'text-[#F59E0B]'
                              : 'text-[#8490A0]'
                        }
                      >
                        {m.status === MatchStatus.SCHEDULED ? 'SCHED' : m.status}
                      </span>
                    </td>
                    <td className={`${tdCls} text-right font-num whitespace-nowrap`}>
                      {rs.ftHome !== null && rs.ftAway !== null
                        ? `${rs.ftHome}-${rs.ftAway}`
                        : '—'}
                    </td>
                    <td className={`${tdCls} text-right font-num text-[#8490A0] whitespace-nowrap text-[10.5px]`}>
                      {rs.xgHome !== null && rs.xgAway !== null
                        ? `${formatNum(rs.xgHome, 2)}-${formatNum(rs.xgAway, 2)}`
                        : '—'}
                    </td>
                    <td className={`${tdCls} text-right font-num text-[#8490A0] whitespace-nowrap text-[10.5px]`}>
                      {rs.cornersFtHome !== null && rs.cornersFtAway !== null
                        ? rs.cornersFtHome + rs.cornersFtAway
                        : '—'}
                      /
                      {rs.yellowHome !== null && rs.yellowAway !== null
                        ? rs.yellowHome + rs.yellowAway + (rs.redHome ?? 0) + (rs.redAway ?? 0)
                        : '—'}
                    </td>
                    <td className={`${tdCls} text-right font-num`}>{mMarkets.length}</td>
                    <td className={`${tdCls} text-center`}>
                      <StatusBadge status={m.verificationStatus} compact />
                    </td>
                    <td className={`${tdCls} text-right whitespace-nowrap`}>
                      <div className="inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => onOpenIngestion(m.id)}
                          aria-label={`Edit manual ${m.homeTeam} vs ${m.awayTeam}`}
                          className="p-1 text-[#8490A0] hover:text-[#ECEEF2]"
                          title="Manual Override & Audit"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteMatch(m.id)}
                          aria-label={`Hapus ${m.homeTeam} vs ${m.awayTeam}`}
                          className="p-1 text-[#8490A0] hover:text-[#EF4444]"
                          title="Hapus laga"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>

                  {/* Expanded Match Drawer */}
                  {isOpen && (
                    <tr className="bg-[#090B0E]">
                      <td colSpan={11} className="p-2.5 border-b border-[#323C4A]">
                        <div className="space-y-2.5">
                          {/* Markets Table */}
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="pxp-label">
                                Pasaran & Odds 1xBet ({mMarkets.length})
                              </span>
                              <button
                                type="button"
                                onClick={() => onOpenIngestion(m.id)}
                                className="text-[10px] font-semibold text-[#10B981] hover:underline"
                              >
                                + Override / Tambah Market
                              </button>
                            </div>
                            {mMarkets.length === 0 ? (
                              <div className="text-[11px] text-[#8490A0] p-2 border border-dashed border-[#222933]">
                                Belum ada market tercatat untuk laga ini.
                              </div>
                            ) : (
                              <div className="border border-[#222933] overflow-x-auto">
                                <table className="w-full text-[11px] border-collapse">
                                  <thead>
                                    <tr className="bg-[#151A22] border-b border-[#222933] text-[#8490A0] text-[9.5px] uppercase tracking-[0.04em]">
                                      <th className="text-left p-1.5">Pilihan</th>
                                      <th className="text-center p-1.5">Mode</th>
                                      <th className="text-right p-1.5">Odds</th>
                                      <th className="text-right p-1.5">Drift</th>
                                      <th className="text-right p-1.5">Vig · No-Vig</th>
                                      <th className="text-right p-1.5">Prob %</th>
                                      <th className="text-right p-1.5">Edge</th>
                                      <th className="text-right p-1.5">EV</th>
                                      <th className="text-center p-1.5">St</th>
                                      <th className="text-right p-1.5">Slip</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {mMarkets.map((mk) => {
                                      const inSlip = activeSlipIds.includes(mk.id);
                                      const grp = groups.get(mk.marketGroupKey) ?? [];
                                      const vigRes =
                                        grp.length >= 2
                                          ? calculateOverround(grp.map((x) => x.odds))
                                          : null;
                                      const idxInGrp = grp.findIndex((x) => x.id === mk.id);
                                      const noVigProb =
                                        vigRes && idxInGrp >= 0
                                          ? vigRes.proportionalProbs[idxInGrp]
                                          : null;
                                      const drift = getDriftPct(mk);
                                      const edge = edgePct(mk.userProb, mk.odds);
                                      const ev = evPct(mk.userProb, mk.odds);
                                      return (
                                        <tr
                                          key={mk.id}
                                          className="border-b border-[#222933] hover:bg-[#11151B]"
                                        >
                                          <td className="p-1.5 font-medium text-[#ECEEF2] whitespace-nowrap">
                                            {formatMarketSelection(
                                              mk.category,
                                              mk.selection,
                                              mk.line,
                                              mk.period
                                            )}
                                          </td>
                                          <td className="p-1.5 text-center font-num text-[9.5px] text-[#8490A0]">
                                            {mk.mode === 'LIVE' ? 'LIVE' : 'PRE'}
                                          </td>
                                          <td className="p-1.5 text-right font-num font-semibold text-[#ECEEF2]">
                                            {formatOdds(mk.odds)}
                                          </td>
                                          <td className="p-1.5 text-right font-num whitespace-nowrap">
                                            <div className="inline-flex items-center gap-1">
                                              <SparklineSvg
                                                width={36}
                                                height={14}
                                                values={mk.oddsHistory.map((h) => h.odds)}
                                              />
                                              <span
                                                className={`text-[10.5px] ${
                                                  drift === null
                                                    ? 'text-[#8490A0]'
                                                    : Math.abs(drift) >= settings.oddsDriftWarnPct
                                                      ? 'text-[#F59E0B]'
                                                      : 'text-[#8490A0]'
                                                }`}
                                              >
                                                {drift !== null ? formatPct(drift, 1, true) : '—'}
                                              </span>
                                            </div>
                                          </td>
                                          <td className="p-1.5 text-right font-num text-[10.5px] whitespace-nowrap">
                                            {vigRes && noVigProb !== null ? (
                                              <button
                                                type="button"
                                                onClick={() => onApplyNoVigProb(mk.id, noVigProb)}
                                                title="Klik untuk menyalin probabilitas No-Vig ke User Prob"
                                                className="text-[#8490A0] hover:text-[#10B981] underline decoration-dotted"
                                              >
                                                {vigRes.vigPct.toFixed(1)}%·{(noVigProb * 100).toFixed(1)}%
                                              </button>
                                            ) : (
                                              <span className="text-[#8490A0]">—</span>
                                            )}
                                          </td>
                                          <td className="p-1.5 text-right">
                                            <input
                                              type="number"
                                              step="1"
                                              min="1"
                                              max="99"
                                              aria-label={`User Prob % untuk ${mk.selection}`}
                                              value={
                                                mk.userProb !== null
                                                  ? (mk.userProb * 100).toFixed(1)
                                                  : ''
                                              }
                                              onChange={(e) => {
                                                const v = e.target.value;
                                                if (v === '') onUpdateMarketProb(mk.id, null);
                                                else {
                                                  const n = Number(v);
                                                  if (n > 0 && n < 100) {
                                                    onUpdateMarketProb(mk.id, n / 100);
                                                  }
                                                }
                                              }}
                                              placeholder="—"
                                              className="pxp-input w-14 text-right font-num py-0.5 px-1 text-[10.5px]"
                                            />
                                          </td>
                                          <td className="p-1.5 text-right whitespace-nowrap">
                                            <EdgeBarSvg edge={edge} />
                                          </td>
                                          <td
                                            className={`p-1.5 text-right font-num text-[10.5px] whitespace-nowrap ${
                                              ev === null
                                                ? 'text-[#8490A0]'
                                                : ev >= 0
                                                  ? 'text-[#10B981]'
                                                  : 'text-[#EF4444]'
                                            }`}
                                          >
                                            {ev !== null ? formatPct(ev, 1, true) : '—'}
                                          </td>
                                          <td className="p-1.5 text-center">
                                            <StatusBadge status={mk.verificationStatus} compact />
                                          </td>
                                          <td className="p-1.5 text-right">
                                            <button
                                              type="button"
                                              onClick={() => onToggleSlipLeg(mk.id)}
                                              aria-label={`${inSlip ? 'Keluarkan dari slip' : 'Tambah ke slip'} ${mk.selection} ${m.homeTeam} vs ${m.awayTeam}`}
                                              className={`px-1.5 py-0.5 text-[10px] font-semibold border rounded-[2px] inline-flex items-center gap-0.5 whitespace-nowrap ${
                                                inSlip
                                                  ? 'bg-[#10B981] border-[#10B981] text-[#06130d]'
                                                  : 'bg-[#151A22] border-[#323C4A] text-[#ECEEF2] hover:border-[#10B981]'
                                              }`}
                                            >
                                              {inSlip ? (
                                                <>
                                                  <Check className="w-2.5 h-2.5" />
                                                  Slip
                                                </>
                                              ) : (
                                                <>
                                                  <Plus className="w-2.5 h-2.5" />
                                                  Slip
                                                </>
                                              )}
                                            </button>
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>

                          {/* Metadata strip: absences, claims, notes */}
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[11px]">
                            <div className="p-2 bg-[#11151B] border border-[#222933] space-y-1">
                              <div className="pxp-label">Absensi / Cedera ({m.absences.length})</div>
                              {m.absences.length === 0 ? (
                                <div className="text-[#8490A0]">— (belum ada data)</div>
                              ) : (
                                m.absences.map((a) => (
                                  <div key={a.id} className="flex items-center justify-between gap-2">
                                    <span className="truncate">
                                      {a.player} ({a.team}/{a.status})
                                    </span>
                                    <StatusBadge status={a.verificationStatus} compact />
                                  </div>
                                ))
                              )}
                            </div>
                            <div className="p-2 bg-[#11151B] border border-[#222933] space-y-1">
                              <div className="pxp-label">Klaim Thread ({m.claims.length})</div>
                              {m.claims.length === 0 ? (
                                <div className="text-[#8490A0]">— (belum ada klaim)</div>
                              ) : (
                                m.claims.map((c) => (
                                  <div key={c.id} className="text-[#ECEEF2] leading-snug">
                                    <span className="font-num text-[10px] text-[#8490A0]">
                                      [{c.status}]{' '}
                                    </span>
                                    {c.text}
                                  </div>
                                ))
                              )}
                            </div>
                            <div className="p-2 bg-[#11151B] border border-[#222933] space-y-1">
                              <div className="pxp-label">Catatan & Sumber</div>
                              <div className="text-[#8490A0] leading-snug">
                                {m.notes || '—'}
                              </div>
                              {m.sourcesUsed.length > 0 && (
                                <div className="text-[10px] text-[#ECEEF2] font-num pt-1">
                                  Sumber: {m.sourcesUsed.join(' · ')}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
