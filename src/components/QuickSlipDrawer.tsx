import React, { useMemo, useState } from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';
import {
  findSimpleSlipConflicts,
  formatPct,
  SimpleSlipLeg,
} from '../lib/matchProbability';
import { formatIDR } from '../lib/pxpMath';
import {
  formatOddsByMode,
  getEdgeVerdict,
  getLegMultiplier,
  LegSimOutcome,
  OddsFormat,
} from '../lib/oddsFormat';

export type TicketLegStatus = 'PENDING' | LegSimOutcome;

export interface SavedSimpleTicket {
  id: string;
  label: string;
  createdAt: string;
  stakeIDR: number;
  totalOdds: number;
  combinedProb: number;
  estPayoutIDR: number;
  legs: SimpleSlipLeg[];
  legStatuses?: Record<string, TicketLegStatus>;
}

interface QuickSlipDrawerProps {
  open: boolean;
  onClose: () => void;
  legs: SimpleSlipLeg[];
  oddsFormat: OddsFormat;
  bankrollIDR: number;
  onRemoveLeg: (id: string) => void;
  onUpdateOdds: (id: string, odds: number) => void;
  onClear: () => void;
  onSaveTicket: (ticket: SavedSimpleTicket) => void;
}

const SIM_OPTIONS: Array<{ value: LegSimOutcome; short: string }> = [
  { value: 'WIN', short: 'W' },
  { value: 'HALF_WIN', short: 'HW' },
  { value: 'PUSH', short: 'P' },
  { value: 'HALF_LOSE', short: 'HL' },
  { value: 'LOSE', short: 'L' },
];

export const QuickSlipDrawer: React.FC<QuickSlipDrawerProps> = ({
  open,
  onClose,
  legs,
  oddsFormat,
  bankrollIDR,
  onRemoveLeg,
  onUpdateOdds,
  onClear,
  onSaveTicket,
}) => {
  const [stakeIDR, setStakeIDR] = useState<number>(100_000);
  const [label, setLabel] = useState<string>('');
  const [simMap, setSimMap] = useState<Record<string, LegSimOutcome>>({});

  const conflicts = useMemo(() => findSimpleSlipConflicts(legs), [legs]);

  const metrics = useMemo(() => {
    if (legs.length === 0) {
      return {
        combinedProb: 0,
        fairOdds: 0,
        totalOdds: 1,
        estPayout: 0,
        simEffOdds: 1,
        simPayout: 0,
        simProfit: 0,
        evIDR: 0,
        evPct: 0,
        hasNonWinSim: false,
      };
    }
    const combinedProb = legs.reduce((acc, l) => acc * l.probability, 1);
    const fairOdds = combinedProb > 0 ? 1 / combinedProb : 0;
    const totalOdds = legs.reduce((acc, l) => acc * (l.odds > 1 ? l.odds : 1), 1);
    const estPayout = Math.round(stakeIDR * totalOdds);
    const evIDR = Math.round(combinedProb * estPayout - stakeIDR);
    const evPct = (combinedProb * totalOdds - 1) * 100;

    let simEffOdds = 1;
    let hasNonWinSim = false;
    for (const l of legs) {
      const outcome = simMap[l.id] ?? 'WIN';
      if (outcome !== 'WIN') hasNonWinSim = true;
      simEffOdds *= getLegMultiplier(l.odds, outcome);
    }
    const simPayout = Math.round(stakeIDR * simEffOdds);
    const simProfit = simPayout - stakeIDR;

    return {
      combinedProb,
      fairOdds,
      totalOdds,
      estPayout,
      simEffOdds,
      simPayout,
      simProfit,
      evIDR,
      evPct,
      hasNonWinSim,
    };
  }, [legs, stakeIDR, simMap]);

  if (!open) return null;

  const stakePct = bankrollIDR > 0 ? (stakeIDR / bankrollIDR) * 100 : 0;

  const handleSave = () => {
    if (legs.length === 0 || conflicts.length > 0) return;
    const initialStatuses: Record<string, TicketLegStatus> = {};
    for (const l of legs) {
      initialStatuses[l.id] = 'PENDING';
    }
    onSaveTicket({
      id: `tkt-${Date.now().toString(36)}`,
      label: label.trim() || `Parlay ${legs.length} Leg`,
      createdAt: new Date().toISOString(),
      stakeIDR,
      totalOdds: Math.round(metrics.totalOdds * 100) / 100,
      combinedProb: metrics.combinedProb,
      estPayoutIDR: metrics.estPayout,
      legs: [...legs],
      legStatuses: initialStatuses,
    });
    setLabel('');
    setSimMap({});
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-black/70"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative z-10 w-full max-w-[430px] h-full bg-[#11151D] border-l border-[#1E2530] flex flex-col">
        {/* Header */}
        <div className="px-4 py-3.5 bg-[#080A0E] border-b border-[#1E2530] flex items-center justify-between">
          <div>
            <h2 className="font-display font-bold text-[15px] text-[#ECEEF2]">
              Slip Parlay ({legs.length})
            </h2>
            <p className="text-[11px] text-[#8490A0]">
              Cek Edge VALUE/FAIR/SKIP, simulasi 5-kondisi &amp; bentrok SGP
            </p>
          </div>
          <div className="flex items-center gap-2">
            {legs.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSimMap({});
                  onClear();
                }}
                className="text-[11px] text-[#8490A0] hover:text-[#EF4444] font-semibold whitespace-nowrap shrink-0"
              >
                Hapus semua
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Slip"
              className="w-8 h-8 rounded-full bg-white/[0.06] text-[#ECEEF2]/80 hover:text-white flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {conflicts.length > 0 && (
            <div className="p-3 rounded-lg bg-[#EF4444]/12 border border-[#EF4444]/40 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-[#FCA5A5]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Konflik Same-Game Parlay terdeteksi
              </div>
              {conflicts.map((c, idx) => (
                <div key={idx} className="text-[11px] text-[#FECACA]">
                  {c}
                </div>
              ))}
            </div>
          )}

          {legs.length > 4 && (
            <div className="p-3 rounded-lg bg-[#F59E0B]/10 border border-[#F59E0B]/35 flex items-start gap-2 text-[11px] text-[#FCD34D]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#F59E0B]" />
              <span>
                Peringatan: Slip memiliki <strong>{legs.length} leg</strong>. Lebih dari 4 leg menurunkan probabilitas gabungan secara eksponensial.
              </span>
            </div>
          )}

          {legs.length === 0 ? (
            <div className="py-14 text-center space-y-2">
              <div className="font-display font-bold text-[15px] text-[#ECEEF2]">
                Slip masih kosong
              </div>
              <p className="text-[12px] text-[#8490A0] max-w-[270px] mx-auto">
                Klik pertandingan mana saja di Match Center lalu pilih pick (misal W1, BTTS Yes, atau Over 2.5) atau impor dari parser 1xBet.
              </p>
            </div>
          ) : (
            legs.map((leg) => {
              const evInfo = getEdgeVerdict(leg.probability, leg.odds);
              const verdictCls =
                evInfo.verdict === 'VALUE'
                  ? 'text-[#10B981] bg-[#10B981]/12 border-[#10B981]/40'
                  : evInfo.verdict === 'FAIR'
                    ? 'text-[#F59E0B] bg-[#F59E0B]/12 border-[#F59E0B]/40'
                    : 'text-[#EF4444] bg-[#EF4444]/12 border-[#EF4444]/40';
              const curSim: LegSimOutcome = simMap[leg.id] ?? 'WIN';

              return (
                <div
                  key={leg.id}
                  className="p-3 rounded-lg bg-[#080A0E] border border-[#1E2530] space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.05em] text-[#8490A0] truncate">
                        {leg.leagueName}
                      </div>
                      <div className="text-[12px] font-semibold text-[#ECEEF2] truncate">
                        {leg.matchLabel}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className="text-[11.5px] font-semibold text-[#ECEEF2]">
                          {leg.label}
                        </span>
                        <span
                          className={`font-num text-[9.5px] font-bold px-1.5 py-[1px] rounded border ${verdictCls}`}
                        >
                          {evInfo.verdict}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveLeg(leg.id)}
                      aria-label={`Hapus ${leg.label}`}
                      className="p-1 text-[#8490A0] hover:text-[#EF4444]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Per-leg Implied vs Est vs Edge */}
                  <div className="grid grid-cols-3 gap-1.5 font-num text-[10.5px] bg-[#11151D] border border-[#1E2530] rounded px-2.5 py-1.5">
                    <div>
                      <div className="text-[#8490A0] text-[9px] uppercase">Implied</div>
                      <div className="text-[#CBD5E1] font-semibold">{evInfo.impliedPct.toFixed(1)}%</div>
                    </div>
                    <div className="text-center">
                      <div className="text-[#8490A0] text-[9px] uppercase">Est. Prob</div>
                      <div className="text-[#10B981] font-semibold">{evInfo.estPct.toFixed(1)}%</div>
                    </div>
                    <div className="text-right">
                      <div className="text-[#8490A0] text-[9px] uppercase">Edge</div>
                      <div
                        className={`font-semibold ${
                          evInfo.edgePct > 3
                            ? 'text-[#10B981]'
                            : evInfo.edgePct >= 0
                              ? 'text-[#F59E0B]'
                              : 'text-[#EF4444]'
                        }`}
                      >
                        {evInfo.edgePct >= 0 ? `+${evInfo.edgePct.toFixed(1)}%` : `${evInfo.edgePct.toFixed(1)}%`}
                      </div>
                    </div>
                  </div>

                  {/* Odds Input + 5-State Sim Selector */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1" role="group" aria-label={`Simulasi hasil ${leg.label}`}>
                      {SIM_OPTIONS.map((opt) => {
                        const active = curSim === opt.value;
                        const activeCls =
                          opt.value === 'WIN'
                            ? 'bg-[#10B981] text-[#080A0E] border-[#10B981]'
                            : opt.value === 'LOSE'
                              ? 'bg-[#EF4444] text-white border-[#EF4444]'
                              : 'bg-[#F59E0B] text-[#080A0E] border-[#F59E0B]';
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            title={opt.value}
                            onClick={() =>
                              setSimMap((prev) => ({ ...prev, [leg.id]: opt.value }))
                            }
                            className={`px-1.5 py-0.5 rounded text-[9.5px] font-num font-bold border transition-colors ${
                              active
                                ? activeCls
                                : 'bg-[#11151D] text-[#8490A0] border-[#1E2530] hover:text-[#ECEEF2]'
                            }`}
                          >
                            {opt.short}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-[#8490A0]">
                        Odds ({formatOddsByMode(leg.odds, oddsFormat)}):
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        min="1.01"
                        value={leg.odds}
                        aria-label={`Odds untuk ${leg.label}`}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v >= 1.01) onUpdateOdds(leg.id, v);
                        }}
                        className="pxp-input w-[66px] text-right font-num text-[11px] py-1"
                      />
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Calculator */}
        {legs.length > 0 && (
          <div className="p-4 bg-[#080A0E] border-t border-[#1E2530] space-y-3">
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="p-2.5 rounded-lg bg-[#11151D] border border-[#1E2530]">
                <div className="text-[#8490A0] text-[9.5px] uppercase tracking-[0.04em]">
                  True Parlay Prob
                </div>
                <div className="font-num font-bold text-[18px] text-[#10B981] mt-0.5">
                  {formatPct(metrics.combinedProb)}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#11151D] border border-[#1E2530]">
                <div className="text-[#8490A0] text-[9.5px] uppercase tracking-[0.04em]">
                  Total Odds ({oddsFormat})
                </div>
                <div className="font-num font-bold text-[18px] text-[#ECEEF2] mt-0.5">
                  {formatOddsByMode(metrics.totalOdds, oddsFormat)}
                </div>
              </div>
            </div>

            <div className="space-y-1 text-[11px] font-num">
              <div className="flex items-center justify-between">
                <span className="text-[#8490A0]">Fair Odds (dari True Prob)</span>
                <span className="text-[#ECEEF2]">
                  {formatOddsByMode(metrics.fairOdds, oddsFormat)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#8490A0]">Expected Value (EV)</span>
                <span className={metrics.evIDR >= 0 ? 'text-[#10B981] font-semibold' : 'text-[#EF4444] font-semibold'}>
                  {metrics.evIDR >= 0 ? `+${formatIDR(metrics.evIDR)}` : `-${formatIDR(Math.abs(metrics.evIDR))}`} (
                  {metrics.evPct >= 0 ? `+${metrics.evPct.toFixed(1)}%` : `${metrics.evPct.toFixed(1)}%`})
                </span>
              </div>
              {metrics.hasNonWinSim && (
                <div className="flex items-center justify-between pt-1 border-t border-[#1E2530]">
                  <span className="text-[#F59E0B]">Simulasi Eff. Odds</span>
                  <span className="text-[#F59E0B] font-semibold">
                    {metrics.simEffOdds.toFixed(3)}x → {formatIDR(metrics.simPayout)}
                  </span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] text-[#8490A0] uppercase mb-1">
                  Modal (Rp) · {stakePct.toFixed(1)}% BR
                </label>
                <input
                  type="number"
                  min={1000}
                  step={10000}
                  value={stakeIDR}
                  onChange={(e) => setStakeIDR(Math.max(0, Number(e.target.value) || 0))}
                  className="pxp-input w-full font-num text-[12px]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[#8490A0] uppercase mb-1">
                  Nama Tiket
                </label>
                <input
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={`Parlay ${legs.length} Leg`}
                  className="pxp-input w-full text-[12px]"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#1E2530]">
              <span className="text-[11px] text-[#8490A0]">
                {metrics.hasNonWinSim ? 'Payout Simulasi' : 'Estimasi Payout'}
              </span>
              <span className="font-num font-bold text-[18px] text-[#ECEEF2]">
                {formatIDR(metrics.hasNonWinSim ? metrics.simPayout : metrics.estPayout)}
              </span>
            </div>

            <button
              type="button"
              disabled={conflicts.length > 0}
              onClick={handleSave}
              className="w-full py-2.5 rounded-md bg-[#ECEEF2] hover:bg-white disabled:bg-white/10 disabled:text-white/30 text-[#080A0E] font-display font-bold text-[12.5px] tracking-[0.02em] transition-colors"
            >
              Simpan Tiket ke Riwayat
            </button>
          </div>
        )}
      </aside>
    </div>
  );
};
