import React, { useMemo, useState } from 'react';
import { AlertOctagon, Trash2, ShieldAlert, PlusCircle } from 'lucide-react';
import {
  BetMode,
  MarketRecord,
  MatchRecord,
  PxpSettings,
  SettlementOutcome,
  SystemPreset,
  TicketLeg,
  TicketRecord,
} from '../types/pxp';
import {
  calculateKellyStakeIDR,
  calculateStraightParlay,
  calculateSystemBets,
  formatIDR,
  formatMarketSelection,
  formatOdds,
  formatPct,
  getPresetSizes,
  legDisplayMultiplierLabel,
} from '../lib/pxpMath';
import { checkSlipConflicts, hasHardConflict } from '../lib/pxpSgp';
import { StatusBadge } from './ui/Primitives';

interface SlipTerminalProps {
  matches: MatchRecord[];
  markets: MarketRecord[];
  activeSlipIds: string[];
  settings: PxpSettings;
  onRemoveLeg: (marketId: string) => void;
  onClearSlip: () => void;
  onSaveTicket: (ticket: TicketRecord) => void;
}

const OUTCOME_CYCLE: SettlementOutcome[] = [
  SettlementOutcome.WIN,
  SettlementOutcome.HALF_WIN,
  SettlementOutcome.PUSH,
  SettlementOutcome.HALF_LOSE,
  SettlementOutcome.LOSE,
];

const SYSTEM_PRESET_LABELS: Record<SystemPreset, string> = {
  CUSTOM: 'Round Robin (k/n)',
  TRIXIE: 'Trixie (3 leg · 4 bet)',
  PATENT: 'Patent (3 leg · 7 bet)',
  YANKEE: 'Yankee (4 leg · 11 bet)',
  LUCKY_15: 'Lucky 15 (4 leg · 15 bet)',
  CANADIAN: 'Canadian (5 leg · 26 bet)',
};

export const SlipTerminal: React.FC<SlipTerminalProps> = ({
  matches,
  markets,
  activeSlipIds,
  settings,
  onRemoveLeg,
  onClearSlip,
  onSaveTicket,
}) => {
  const [betMode, setBetMode] = useState<BetMode>('ACCUMULATOR');
  const [preset, setPreset] = useState<SystemPreset>('CUSTOM');
  const [customK, setCustomK] = useState<number>(2);
  const [stakeInputMode, setStakeInputMode] = useState<'TOTAL' | 'PER_BET'>('TOTAL');
  const [stakeIDR, setStakeIDR] = useState<number>(100_000);
  const [ticketLabel, setTicketLabel] = useState<string>('');
  const [bankerIds, setBankerIds] = useState<string[]>([]);
  const [simOutcomes, setSimOutcomes] = useState<Record<string, SettlementOutcome>>({});
  const [showWhatIf, setShowWhatIf] = useState<boolean>(false);
  const [showCompare, setShowCompare] = useState<boolean>(false);
  const [sgpOverride, setSgpOverride] = useState<boolean>(false);
  const [manualSgpOdds, setManualSgpOdds] = useState<string>('');

  const matchMap = useMemo(() => new Map(matches.map((m) => [m.id, m])), [matches]);

  const legs: TicketLeg[] = useMemo(() => {
    const out: TicketLeg[] = [];
    for (const id of activeSlipIds) {
      const mk = markets.find((m) => m.id === id);
      if (!mk) continue;
      const match = matchMap.get(mk.matchId);
      out.push({
        marketId: mk.id,
        matchId: mk.matchId,
        matchLabel: match ? `${match.homeTeam} vs ${match.awayTeam}` : 'Unknown Match',
        league: match?.league ?? '—',
        category: mk.category,
        period: mk.period,
        selection: mk.selection,
        line: mk.line,
        oddsAtPlacement: mk.odds,
        userProbAtPlacement: mk.userProb,
        verificationStatus: mk.verificationStatus,
        manualSettlement: null,
        isBanker: bankerIds.includes(mk.id),
      });
    }
    return out;
  }, [activeSlipIds, markets, matchMap, bankerIds]);

  const conflicts = useMemo(() => {
    if (betMode === 'SINGLE') return [];
    return checkSlipConflicts(legs);
  }, [legs, betMode]);

  const hardConflictExists = hasHardConflict(conflicts);
  const effectiveManualSgp =
    sgpOverride && !hardConflictExists && conflicts.length > 0 && Number(manualSgpOdds) > 1
      ? Number(manualSgpOdds)
      : null;

  const straightCalc = useMemo(() => {
    return calculateStraightParlay(
      legs.map((l) => ({
        odds: l.oddsAtPlacement,
        userProb: l.userProbAtPlacement,
        outcome: showWhatIf ? simOutcomes[l.marketId] ?? SettlementOutcome.WIN : SettlementOutcome.PENDING,
      })),
      stakeIDR,
      effectiveManualSgp
    );
  }, [legs, stakeIDR, simOutcomes, showWhatIf, effectiveManualSgp]);

  const systemSizes = useMemo(
    () => getPresetSizes(preset, legs.length, customK),
    [preset, legs.length, customK]
  );

  const systemCalc = useMemo(() => {
    return calculateSystemBets(
      legs.map((l) => ({
        id: l.marketId,
        odds: l.oddsAtPlacement,
        userProb: l.userProbAtPlacement,
        outcome: showWhatIf ? simOutcomes[l.marketId] ?? SettlementOutcome.WIN : SettlementOutcome.WIN,
        isBanker: bankerIds.includes(l.marketId),
      })),
      systemSizes,
      stakeIDR,
      stakeInputMode
    );
  }, [legs, systemSizes, stakeIDR, stakeInputMode, showWhatIf, simOutcomes, bankerIds]);

  const singleCalc = useMemo(() => {
    const perBet = stakeInputMode === 'PER_BET' ? stakeIDR : legs.length > 0 ? stakeIDR / legs.length : 0;
    const totalStake = perBet * legs.length;
    const totalGross = legs.reduce((acc, l) => {
      const out = showWhatIf ? simOutcomes[l.marketId] ?? SettlementOutcome.WIN : SettlementOutcome.WIN;
      const mult =
        out === SettlementOutcome.WIN
          ? l.oddsAtPlacement
          : out === SettlementOutcome.HALF_WIN
            ? (l.oddsAtPlacement + 1) / 2
            : out === SettlementOutcome.PUSH
              ? 1
              : out === SettlementOutcome.HALF_LOSE
                ? 0.5
                : 0;
      return acc + perBet * mult;
    }, 0);
    return {
      perBet: Math.round(perBet),
      totalStake: Math.round(totalStake),
      totalGross: Math.round(totalGross),
      totalNet: Math.round(totalGross - totalStake),
    };
  }, [legs, stakeIDR, stakeInputMode, showWhatIf, simOutcomes]);

  const kellyRef = useMemo(() => {
    if (betMode === 'SINGLE' || legs.length === 0) return null;
    return calculateKellyStakeIDR(
      straightCalc.trueProb,
      straightCalc.rawOdds,
      settings.bankrollIDR,
      settings.kellyFraction,
      settings.maxStakePct
    );
  }, [betMode, legs.length, straightCalc.trueProb, straightCalc.rawOdds, settings]);

  const blockedReason = useMemo(() => {
    if (legs.length === 0) return 'Tambahkan minimal 1 pilihan dari Workbench.';
    if (stakeIDR <= 0) return 'Nominal stake harus > Rp 0.';
    if (betMode !== 'SINGLE' && hardConflictExists) {
      return 'Blokir keras: terdapat kontradiksi logis (Hard Conflict) pada laga yang sama.';
    }
    if (betMode !== 'SINGLE' && conflicts.length > 0 && !sgpOverride) {
      return 'Blokir SGP: hapus leg konflik atau aktifkan Mode SGP Khusus Bookmaker.';
    }
    if (betMode !== 'SINGLE' && conflicts.length > 0 && sgpOverride && !effectiveManualSgp) {
      return 'Wajib isi Manual SGP Final Odds (> 1.00) dari 1xBet.';
    }
    if (betMode === 'SYSTEM' && systemCalc.comboCount === 0) {
      return 'Kombinasi sistem tidak valid (cek jumlah leg & Banker).';
    }
    return null;
  }, [legs.length, stakeIDR, betMode, hardConflictExists, conflicts.length, sgpOverride, effectiveManualSgp, systemCalc.comboCount]);

  const toggleBanker = (marketId: string) => {
    setBankerIds((prev) =>
      prev.includes(marketId) ? prev.filter((x) => x !== marketId) : [...prev, marketId]
    );
  };

  const cycleSimOutcome = (marketId: string) => {
    setSimOutcomes((prev) => {
      const cur = prev[marketId] ?? SettlementOutcome.WIN;
      const idx = OUTCOME_CYCLE.indexOf(cur);
      return { ...prev, [marketId]: OUTCOME_CYCLE[(idx + 1) % OUTCOME_CYCLE.length] };
    });
  };

  const handleSave = () => {
    if (blockedReason) return;
    const now = new Date().toISOString();
    const isSys = betMode === 'SYSTEM';
    const isSingle = betMode === 'SINGLE';
    const finalStake = isSys ? systemCalc.totalStakeIDR : isSingle ? singleCalc.totalStake : stakeIDR;
    const finalGross = isSys
      ? systemCalc.maxGrossPayoutIDR
      : isSingle
        ? singleCalc.totalGross
        : Math.round(stakeIDR * straightCalc.rawOdds);

    const record: TicketRecord = {
      id: `tkt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      label:
        ticketLabel.trim() ||
        `${betMode === 'ACCUMULATOR' ? 'Parlay' : betMode === 'SYSTEM' ? preset : 'Single'} ${legs.length}L`,
      betType: betMode,
      systemPreset: isSys ? preset : null,
      systemSize: isSys ? customK : null,
      bankerLegIds: isSys ? bankerIds.filter((id) => legs.some((l) => l.marketId === id)) : [],
      legs: legs.map((l) => ({ ...l, manualSettlement: null })),
      stakeIDR: finalStake,
      stakeInputMode,
      sgpOverride: sgpOverride && conflicts.length > 0,
      manualSgpOdds: effectiveManualSgp,
      metrics: {
        rawOdds: isSingle ? 0 : straightCalc.rawOdds,
        effOdds: isSys
          ? finalStake > 0
            ? finalGross / finalStake
            : 0
          : isSingle
            ? finalStake > 0
              ? finalGross / finalStake
              : 0
            : straightCalc.rawOdds,
        impliedProb: isSingle ? 0 : straightCalc.impliedProb,
        trueProb: isSingle ? null : straightCalc.trueProb,
        fairOdds: isSingle ? null : straightCalc.fairOdds,
        evPct: isSys ? systemCalc.totalEvPct : isSingle ? null : straightCalc.evPct,
        potentialGrossIDR: finalGross,
        potentialNetIDR: finalGross - finalStake,
        comboCount: isSys ? systemCalc.comboCount : isSingle ? legs.length : 1,
      },
      overallStatus: 'OPEN',
      actualPayoutIDR: null,
      actualProfitIDR: null,
      notes: '',
      createdAt: now,
      settledAt: null,
    };
    onSaveTicket(record);
    setTicketLabel('');
    setSgpOverride(false);
    setManualSgpOdds('');
    setSimOutcomes({});
    setBankerIds([]);
  };

  return (
    <div className="flex flex-col h-full bg-[#121217]">
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-[#25252F] bg-[#18181F] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-display text-[12px] font-bold uppercase tracking-[0.06em] text-white whitespace-nowrap">
            Slip Terminal
          </span>
          <span className="font-num text-[11px] text-[#9292A2]">({legs.length})</span>
        </div>
        {legs.length > 0 && (
          <button
            type="button"
            onClick={onClearSlip}
            className="text-[10px] font-semibold text-[#8490A0] hover:text-[#EF4444] uppercase tracking-[0.04em] whitespace-nowrap"
          >
            Kosongkan
          </button>
        )}
      </div>

      {/* Mode Switcher */}
      <div className="p-2 border-b border-[#25252F] grid grid-cols-3 gap-1 bg-[#0B0B0E]">
        {(['SINGLE', 'ACCUMULATOR', 'SYSTEM'] as BetMode[]).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setBetMode(m)}
            className={`py-1.5 text-[10px] font-bold uppercase tracking-[0.05em] rounded-full border transition-colors whitespace-nowrap ${
              betMode === m
                ? 'bg-[#C90E13] text-white border-[#E01B20]'
                : 'bg-transparent text-[#9292A2] border-transparent hover:text-white'
            }`}
          >
            {m === 'ACCUMULATOR' ? 'Parlay' : m === 'SYSTEM' ? 'System' : 'Single'}
          </button>
        ))}
      </div>

      {/* Scrollable Legs & Controls */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5">
        {legs.length === 0 ? (
          <div className="p-4 border border-dashed border-[#222933] text-center space-y-1.5">
            <PlusCircle className="w-4 h-4 text-[#8490A0] mx-auto" />
            <div className="text-[12px] text-[#ECEEF2]">Slip Kosong</div>
            <div className="text-[11px] text-[#8490A0] leading-relaxed">
              Pilih odds dari tabel Workbench untuk menghitung parlay lintas liga, EV, dan cek konflik SGP.
            </div>
          </div>
        ) : (
          <div className="space-y-1.5">
            {legs.map((leg) => {
              const simState = simOutcomes[leg.marketId] ?? SettlementOutcome.WIN;
              const simCls =
                simState === SettlementOutcome.WIN
                  ? 'text-[#10B981] border-[#10B981]/40 bg-[#10B981]/10'
                  : simState === SettlementOutcome.LOSE
                    ? 'text-[#EF4444] border-[#EF4444]/40 bg-[#EF4444]/10'
                    : 'text-[#F59E0B] border-[#F59E0B]/40 bg-[#F59E0B]/10';
              return (
                <div
                  key={leg.marketId}
                  className="p-2 bg-[#090B0E] border border-[#222933] rounded-[2px] space-y-1"
                >
                  <div className="flex items-start justify-between gap-1.5">
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-[#ECEEF2] truncate">
                        {leg.matchLabel}
                      </div>
                      <div className="text-[10px] text-[#8490A0] truncate">{leg.league}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveLeg(leg.marketId)}
                      aria-label={`Hapus leg ${leg.matchLabel}`}
                      className="text-[#8490A0] hover:text-[#EF4444] shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#ECEEF2] truncate">
                      {formatMarketSelection(leg.category, leg.selection, leg.line, leg.period)}
                    </span>
                    <span className="font-num text-[12px] font-semibold text-[#10B981] shrink-0">
                      {formatOdds(leg.oddsAtPlacement)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1.5 pt-0.5">
                    <div className="flex items-center gap-1.5">
                      <StatusBadge status={leg.verificationStatus} compact />
                      {leg.userProbAtPlacement !== null && (
                        <span className="font-num text-[10px] text-[#8490A0]">
                          p={(leg.userProbAtPlacement * 100).toFixed(0)}%
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      {betMode === 'SYSTEM' && (
                        <button
                          type="button"
                          onClick={() => toggleBanker(leg.marketId)}
                          className={`px-1.5 py-[1px] text-[9px] font-semibold border rounded-[2px] font-num ${
                            bankerIds.includes(leg.marketId)
                              ? 'text-[#10B981] border-[#10B981]/60 bg-[#10B981]/15'
                              : 'text-[#8490A0] border-[#222933] hover:text-[#ECEEF2]'
                          }`}
                        >
                          B
                        </button>
                      )}
                      {showWhatIf && (
                        <button
                          type="button"
                          onClick={() => cycleSimOutcome(leg.marketId)}
                          className={`px-1.5 py-[1px] text-[9px] font-semibold border rounded-[2px] font-num ${simCls}`}
                          title="Klik untuk ubah simulasi hasil leg"
                        >
                          {legDisplayMultiplierLabel(simState)}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* SGP Conflict Banner */}
        {conflicts.length > 0 && betMode !== 'SINGLE' && (
          <div className="p-2.5 bg-[#EF4444]/12 border border-[#EF4444]/60 rounded-[2px] space-y-2">
            <div className="flex items-center gap-1.5 text-[#EF4444] text-[11px] font-semibold uppercase tracking-[0.04em]">
              <AlertOctagon className="w-3.5 h-3.5 shrink-0" />
              <span>Konflik SGP Terdeteksi ({conflicts.length})</span>
            </div>
            <div className="space-y-1.5">
              {conflicts.map((c) => (
                <div key={c.id} className="text-[11px] border-t border-[#EF4444]/25 pt-1.5 space-y-1">
                  <div className="font-semibold text-[#FECACA]">
                    [{c.type === 'HARD_CONFLICT' ? 'HARD' : 'CORR'}] {c.matchLabel}
                  </div>
                  <div className="text-[#FCA5A5] leading-snug">{c.reason}</div>
                  <div className="flex gap-1.5 pt-0.5">
                    <button
                      type="button"
                      className="px-1.5 py-0.5 text-[10px] border border-[#EF4444]/50 text-[#FECACA] hover:bg-[#EF4444]/20"
                      onClick={() => onRemoveLeg(c.legA.marketId)}
                    >
                      Hapus {c.legA.selection}
                    </button>
                    <button
                      type="button"
                      className="px-1.5 py-0.5 text-[10px] border border-[#EF4444]/50 text-[#FECACA] hover:bg-[#EF4444]/20"
                      onClick={() => onRemoveLeg(c.legB.marketId)}
                    >
                      Hapus {c.legB.selection}
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {!hardConflictExists && (
              <div className="pt-1 border-t border-[#EF4444]/30 space-y-1.5">
                <label className="flex items-start gap-1.5 text-[10.5px] text-[#FECACA] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sgpOverride}
                    onChange={(e) => setSgpOverride(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    Mode SGP Khusus Bookmaker (jangan kalikan odds lurus; wajib input odds SGP manual 1xBet)
                  </span>
                </label>
                {sgpOverride && (
                  <div>
                    <label htmlFor="pxp-sgp-odds" className="pxp-label block mb-0.5 text-[#FCA5A5]">
                      Manual SGP Final Odds (1xBet)
                    </label>
                    <input
                      id="pxp-sgp-odds"
                      type="number"
                      step="0.01"
                      min="1.01"
                      value={manualSgpOdds}
                      onChange={(e) => setManualSgpOdds(e.target.value)}
                      placeholder="mis. 3.45"
                      className="pxp-input w-full font-num"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* System Controls */}
        {betMode === 'SYSTEM' && legs.length >= 2 && (
          <div className="p-2 bg-[#090B0E] border border-[#222933] space-y-2">
            <div>
              <label htmlFor="pxp-sys-preset" className="pxp-label block mb-1">
                Preset Akumulator Sistem
              </label>
              <select
                id="pxp-sys-preset"
                value={preset}
                onChange={(e) => setPreset(e.target.value as SystemPreset)}
                className="pxp-input w-full"
              >
                {Object.entries(SYSTEM_PRESET_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            {preset === 'CUSTOM' && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[#8490A0]">Ukuran Kombinasi (k dari {legs.length}):</span>
                <select
                  aria-label="Ukuran kombinasi k"
                  value={customK}
                  onChange={(e) => setCustomK(Number(e.target.value))}
                  className="pxp-input font-num w-20"
                >
                  {Array.from({ length: Math.max(1, legs.length) }, (_, i) => i + 1).map((k) => (
                    <option key={k} value={k}>
                      {k}/{legs.length}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#8490A0]">Jumlah Kombinasi:</span>
              <span className="font-num font-semibold text-[#ECEEF2]">{systemCalc.comboCount} bet</span>
            </div>
          </div>
        )}

        {/* What-If & Compare toggles */}
        {legs.length > 0 && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowWhatIf((v) => !v)}
              className={`pxp-btn flex-1 ${showWhatIf ? 'border-[#F59E0B]/60 text-[#F59E0B]' : ''}`}
            >
              Simulasi What-If
            </button>
            {legs.length >= 3 && (
              <button
                type="button"
                onClick={() => setShowCompare((v) => !v)}
                className={`pxp-btn flex-1 ${showCompare ? 'border-[#10B981]/60 text-[#10B981]' : ''}`}
              >
                Bandingkan
              </button>
            )}
          </div>
        )}

        {/* Mode Comparison Table */}
        {showCompare && legs.length >= 3 && (
          <div className="bg-[#090B0E] border border-[#222933] overflow-x-auto">
            <table className="w-full text-[10px] font-num">
              <thead>
                <tr className="border-b border-[#222933] text-[#8490A0]">
                  <th className="text-left p-1.5">MODE</th>
                  <th className="text-right p-1.5">BET</th>
                  <th className="text-right p-1.5">1 MISS</th>
                  <th className="text-right p-1.5">MAX</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-[#222933]">
                  <td className="p-1.5 text-[#ECEEF2]">Straight</td>
                  <td className="p-1.5 text-right">1</td>
                  <td className="p-1.5 text-right text-[#EF4444]">Rp 0</td>
                  <td className="p-1.5 text-right text-[#10B981]">
                    {formatIDR(Math.round(stakeIDR * straightCalc.rawOdds))}
                  </td>
                </tr>
                {[2, 3]
                  .filter((k) => k < legs.length)
                  .map((k) => {
                    const sc = calculateSystemBets(
                      legs.map((l) => ({ id: l.marketId, odds: l.oddsAtPlacement, userProb: l.userProbAtPlacement })),
                      [k],
                      stakeIDR,
                      'TOTAL'
                    );
                    return (
                      <tr key={k} className="border-b border-[#222933]">
                        <td className="p-1.5 text-[#ECEEF2]">RR {k}/{legs.length}</td>
                        <td className="p-1.5 text-right">{sc.comboCount}</td>
                        <td className="p-1.5 text-right text-[#F59E0B]">{formatIDR(sc.minReturnIfOneMissesIDR)}</td>
                        <td className="p-1.5 text-right text-[#10B981]">{formatIDR(sc.maxGrossPayoutIDR)}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Footer Stake & Metrics Readout */}
      <div className="p-2.5 border-t border-[#222933] bg-[#090B0E] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="pxp-stake-idr" className="pxp-label">
            Stake {betMode === 'SINGLE' || betMode === 'SYSTEM' ? `(${stakeInputMode})` : 'Total'}
          </label>
          {(betMode === 'SINGLE' || betMode === 'SYSTEM') && (
            <div className="flex border border-[#222933]">
              <button
                type="button"
                onClick={() => setStakeInputMode('TOTAL')}
                className={`px-1.5 py-0.5 text-[9px] font-semibold ${
                  stakeInputMode === 'TOTAL' ? 'bg-[#151A22] text-[#ECEEF2]' : 'text-[#8490A0]'
                }`}
              >
                TOTAL
              </button>
              <button
                type="button"
                onClick={() => setStakeInputMode('PER_BET')}
                className={`px-1.5 py-0.5 text-[9px] font-semibold ${
                  stakeInputMode === 'PER_BET' ? 'bg-[#151A22] text-[#ECEEF2]' : 'text-[#8490A0]'
                }`}
              >
                /BET
              </button>
            </div>
          )}
        </div>

        <input
          id="pxp-stake-idr"
          type="number"
          min="0"
          step="1000"
          value={stakeIDR}
          onChange={(e) => setStakeIDR(Math.max(0, Number(e.target.value) || 0))}
          className="pxp-input w-full font-num text-right text-[13px] font-semibold"
        />

        <div className="grid grid-cols-4 gap-1">
          {[
            { label: '0.5u', val: Math.round(settings.unitSizeIDR * 0.5) },
            { label: '1u', val: settings.unitSizeIDR },
            { label: '2u', val: settings.unitSizeIDR * 2 },
            { label: 'Kelly', val: kellyRef?.stakeIDR ?? null },
          ].map((p) => (
            <button
              key={p.label}
              type="button"
              disabled={p.val === null}
              onClick={() => p.val !== null && setStakeIDR(p.val)}
              className="py-1 text-[10px] font-num font-semibold border border-[#222933] bg-[#11151B] hover:border-[#323C4A] disabled:opacity-35 rounded-[2px]"
              title={p.val !== null ? formatIDR(p.val) : 'Lengkapi userProb pada semua leg'}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Numeric Readout Grid */}
        <div className="border border-[#222933] bg-[#11151B] p-2 space-y-1 text-[11px] font-num">
          {betMode === 'ACCUMULATOR' && (
            <>
              <div className="flex justify-between">
                <span className="text-[#8490A0] font-sans text-[10px] uppercase">Eff / Raw Odds</span>
                <span className="text-[#ECEEF2] font-semibold">
                  {formatOdds(straightCalc.effOdds)}{' '}
                  <span className="text-[#8490A0] font-normal">/ {formatOdds(straightCalc.rawOdds)}</span>
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8490A0] font-sans text-[10px] uppercase">Imp / True Prob</span>
                <span>
                  {formatPct(straightCalc.impliedProb * 100, 1)}{' '}
                  <span className="text-[#8490A0]">
                    / {straightCalc.trueProb !== null ? formatPct(straightCalc.trueProb * 100, 1) : '—'}
                  </span>
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8490A0] font-sans text-[10px] uppercase">Fair Odds / EV</span>
                <span>
                  {straightCalc.fairOdds !== null ? formatOdds(straightCalc.fairOdds) : '—'} /{' '}
                  <span
                    className={
                      straightCalc.evPct === null
                        ? 'text-[#8490A0]'
                        : straightCalc.evPct >= 0
                          ? 'text-[#10B981]'
                          : 'text-[#EF4444]'
                    }
                  >
                    {straightCalc.evPct !== null ? formatPct(straightCalc.evPct, 2, true) : '—'}
                  </span>
                </span>
              </div>
              <div className="border-t border-[#222933] pt-1 flex justify-between">
                <span className="text-[#8490A0] font-sans text-[10px] uppercase">
                  {showWhatIf ? 'Sim Payout' : 'Pot. Payout'}
                </span>
                <span className="text-[#ECEEF2] font-bold">{formatIDR(straightCalc.grossPayoutIDR)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8490A0] font-sans text-[10px] uppercase">Net Profit / ROI</span>
                <span className={straightCalc.netProfitIDR >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'}>
                  {formatIDR(straightCalc.netProfitIDR, true)} ({formatPct(straightCalc.roiPct, 1, true)})
                </span>
              </div>
            </>
          )}

          {betMode === 'SYSTEM' && (
            <>
              <div className="flex justify-between">
                <span className="text-[#8490A0] font-sans text-[10px] uppercase">Total Stake / Per Bet</span>
                <span>
                  {formatIDR(systemCalc.totalStakeIDR)} / {formatIDR(systemCalc.stakePerBetIDR)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8490A0] font-sans text-[10px] uppercase">Total EV</span>
                <span
                  className={
                    systemCalc.totalEvPct === null
                      ? 'text-[#8490A0]'
                      : systemCalc.totalEvPct >= 0
                        ? 'text-[#10B981]'
                        : 'text-[#EF4444]'
                  }
                >
                  {systemCalc.totalEvPct !== null
                    ? `${formatIDR(systemCalc.totalEvIDR, true)} (${formatPct(systemCalc.totalEvPct, 1, true)})`
                    : '—'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8490A0] font-sans text-[10px] uppercase">Max Payout</span>
                <span className="text-[#10B981] font-semibold">{formatIDR(systemCalc.maxGrossPayoutIDR)}</span>
              </div>
              <div className="border-t border-[#222933] pt-1 flex justify-between">
                <span className="text-[#8490A0] font-sans text-[10px] uppercase">
                  {showWhatIf ? 'Sim Return / P&L' : 'Jika 1 Leg Miss'}
                </span>
                <span className={showWhatIf ? (systemCalc.scenarioNetProfitIDR >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]') : 'text-[#F59E0B]'}>
                  {showWhatIf
                    ? `${formatIDR(systemCalc.scenarioGrossPayoutIDR)} (${formatIDR(systemCalc.scenarioNetProfitIDR, true)})`
                    : formatIDR(systemCalc.minReturnIfOneMissesIDR)}
                </span>
              </div>
            </>
          )}

          {betMode === 'SINGLE' && (
            <>
              <div className="flex justify-between">
                <span className="text-[#8490A0] font-sans text-[10px] uppercase">Total Risiko / Bet</span>
                <span>
                  {formatIDR(singleCalc.totalStake)} / {formatIDR(singleCalc.perBet)}
                </span>
              </div>
              <div className="border-t border-[#222933] pt-1 flex justify-between">
                <span className="text-[#8490A0] font-sans text-[10px] uppercase">Gross / Net</span>
                <span className={singleCalc.totalNet >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'}>
                  {formatIDR(singleCalc.totalGross)} ({formatIDR(singleCalc.totalNet, true)})
                </span>
              </div>
            </>
          )}
        </div>

        <input
          type="text"
          value={ticketLabel}
          onChange={(e) => setTicketLabel(e.target.value)}
          placeholder="Label tiket (opsional)"
          aria-label="Label tiket"
          className="pxp-input w-full"
        />

        {blockedReason && legs.length > 0 && (
          <div className="flex items-start gap-1.5 text-[10.5px] text-[#FCA5A5] leading-snug">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#EF4444]" />
            <span>{blockedReason}</span>
          </div>
        )}

        <button
          type="button"
          disabled={blockedReason !== null}
          onClick={handleSave}
          className="pxp-btn pxp-btn-win w-full py-2.5 text-[11.5px] font-bold uppercase tracking-[0.06em]"
        >
          Simpan Tiket ke Ledger
        </button>
      </div>
    </div>
  );
};
