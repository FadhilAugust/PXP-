import React, { useMemo } from 'react';
import { Trash2 } from 'lucide-react';
import { SavedSimpleTicket } from './QuickSlipDrawer';
import { formatPct } from '../lib/matchProbability';
import { formatIDR } from '../lib/pxpMath';
import {
  formatOddsByMode,
  getLegMultiplier,
  LegSimOutcome,
  OddsFormat,
} from '../lib/oddsFormat';

export type TicketLegStatus = 'PENDING' | LegSimOutcome;

interface BankrollTabViewProps {
  bankrollIDR: number;
  onChangeBankroll: (value: number) => void;
  tickets: SavedSimpleTicket[];
  oddsFormat: OddsFormat;
  onUpdateTicketLegStatus: (ticketId: string, legId: string, status: TicketLegStatus) => void;
  onDeleteTicket: (ticketId: string) => void;
  onGoToMatches: () => void;
}

function computeTicketSettlement(t: SavedSimpleTicket) {
  const outcomes = t.legs.map((l) => t.legStatuses?.[l.id] ?? 'PENDING');
  const hasPending = outcomes.includes('PENDING');
  let multiplier = 1;
  for (let i = 0; i < t.legs.length; i++) {
    const st = outcomes[i];
    if (st === 'PENDING') continue;
    multiplier *= getLegMultiplier(t.legs[i].odds, st);
  }
  const actualPayout = hasPending ? null : Math.round(t.stakeIDR * multiplier);
  const netProfit = actualPayout !== null ? actualPayout - t.stakeIDR : null;
  const ticketResult: 'PENDING' | 'WIN' | 'PUSH' | 'LOSE' = hasPending
    ? 'PENDING'
    : multiplier === 0
      ? 'LOSE'
      : Math.abs(multiplier - 1) < 1e-6
        ? 'PUSH'
        : multiplier > 1
          ? 'WIN'
          : 'LOSE';
  return { hasPending, effOdds: multiplier, actualPayout, netProfit, ticketResult };
}

export const BankrollTabView: React.FC<BankrollTabViewProps> = ({
  bankrollIDR,
  onChangeBankroll,
  tickets,
  oddsFormat,
  onUpdateTicketLegStatus,
  onDeleteTicket,
  onGoToMatches,
}) => {
  const summary = useMemo(() => {
    let totalStake = 0;
    let totalSettledStake = 0;
    let totalProfit = 0;
    let wins = 0;
    let settledCount = 0;

    for (const t of tickets) {
      totalStake += t.stakeIDR;
      const res = computeTicketSettlement(t);
      if (!res.hasPending && res.netProfit !== null) {
        settledCount += 1;
        totalSettledStake += t.stakeIDR;
        totalProfit += res.netProfit;
        if (res.ticketResult === 'WIN') wins += 1;
      }
    }
    const winRatePct = settledCount > 0 ? (wins / settledCount) * 100 : 0;
    const roiPct = totalSettledStake > 0 ? (totalProfit / totalSettledStake) * 100 : 0;
    return {
      totalStake,
      totalSettledStake,
      totalProfit,
      wins,
      settledCount,
      winRatePct,
      roiPct,
      currentBalance: bankrollIDR + totalProfit,
    };
  }, [tickets, bankrollIDR]);

  return (
    <section className="max-w-[1200px] mx-auto px-5 sm:px-9 pt-24 pb-16 space-y-7">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1E2530] pb-5">
        <div>
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#10B981]">
            Bankroll &amp; Settlement Tracker
          </div>
          <h1 className="font-display font-extrabold text-[28px] sm:text-[32px] text-[#ECEEF2] tracking-tight mt-1">
            Riwayat &amp; Bankroll
          </h1>
          <p className="text-[12.5px] text-[#8490A0] mt-1">
            Atur status hasil setiap leg (Win / Half Win / Push / Half Lose / Lose) untuk menghitung payout presisi dan ROI aktual.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label
              htmlFor="pxp-bankroll-input"
              className="block text-[10px] uppercase tracking-[0.06em] text-[#8490A0] mb-1"
            >
              Modal Awal (Rp)
            </label>
            <input
              id="pxp-bankroll-input"
              type="number"
              min={0}
              step={100_000}
              value={bankrollIDR}
              onChange={(e) => onChangeBankroll(Math.max(0, Number(e.target.value) || 0))}
              className="pxp-input w-40 font-num text-[12.5px]"
            />
          </div>
          <button
            type="button"
            onClick={onGoToMatches}
            className="px-4 py-2 rounded-md bg-[#ECEEF2] text-[#080A0E] hover:bg-white text-[12px] font-semibold transition-colors"
          >
            + Pilih Match
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-xl bg-[#11151D] border border-[#1E2530] p-4">
          <div className="text-[10px] uppercase tracking-[0.06em] text-[#8490A0]">Saldo Saat Ini</div>
          <div className="font-num font-bold text-[18px] text-[#ECEEF2] mt-1">
            {formatIDR(summary.currentBalance)}
          </div>
        </div>
        <div className="rounded-xl bg-[#11151D] border border-[#1E2530] p-4">
          <div className="text-[10px] uppercase tracking-[0.06em] text-[#8490A0]">Win Rate</div>
          <div className="font-num font-bold text-[18px] text-[#10B981] mt-1">
            {summary.settledCount > 0 ? `${summary.winRatePct.toFixed(1)}%` : '—'}
          </div>
          <div className="font-num text-[10px] text-[#8490A0] mt-0.5">
            {summary.wins}/{summary.settledCount} selesai
          </div>
        </div>
        <div className="rounded-xl bg-[#11151D] border border-[#1E2530] p-4">
          <div className="text-[10px] uppercase tracking-[0.06em] text-[#8490A0]">Total Modal</div>
          <div className="font-num font-bold text-[18px] text-[#ECEEF2] mt-1">
            {formatIDR(summary.totalStake)}
          </div>
        </div>
        <div className="rounded-xl bg-[#11151D] border border-[#1E2530] p-4">
          <div className="text-[10px] uppercase tracking-[0.06em] text-[#8490A0]">ROI Aktual</div>
          <div
            className={`font-num font-bold text-[18px] mt-1 ${
              summary.settledCount === 0
                ? 'text-[#8490A0]'
                : summary.roiPct >= 0
                  ? 'text-[#10B981]'
                  : 'text-[#EF4444]'
            }`}
          >
            {summary.settledCount === 0
              ? '—'
              : `${summary.roiPct >= 0 ? '+' : ''}${summary.roiPct.toFixed(2)}%`}
          </div>
        </div>
        <div className="rounded-xl bg-[#11151D] border border-[#1E2530] p-4 col-span-2 lg:col-span-1">
          <div className="text-[10px] uppercase tracking-[0.06em] text-[#8490A0]">Net Profit</div>
          <div
            className={`font-num font-bold text-[18px] mt-1 ${
              summary.settledCount === 0
                ? 'text-[#8490A0]'
                : summary.totalProfit >= 0
                  ? 'text-[#10B981]'
                  : 'text-[#EF4444]'
            }`}
          >
            {summary.settledCount === 0
              ? '—'
              : `${summary.totalProfit >= 0 ? '+' : ''}${formatIDR(summary.totalProfit)}`}
          </div>
        </div>
      </div>

      {/* Tickets List */}
      {tickets.length === 0 ? (
        <div className="rounded-xl bg-[#11151D] border border-[#1E2530] p-12 text-center space-y-2">
          <div className="font-display font-bold text-[16px] text-[#ECEEF2]">
            Belum ada tiket parlay tersimpan
          </div>
          <p className="text-[12.5px] text-[#8490A0]">
            Pilih pick dari Match Center atau parser 1xBet, buka Slip, lalu simpan tiket untuk melacak hasilnya di sini.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {tickets.map((t) => {
            const st = computeTicketSettlement(t);
            const badgeCls =
              st.ticketResult === 'WIN'
                ? 'text-[#10B981] bg-[#10B981]/12 border-[#10B981]/40'
                : st.ticketResult === 'LOSE'
                  ? 'text-[#EF4444] bg-[#EF4444]/12 border-[#EF4444]/40'
                  : st.ticketResult === 'PUSH'
                    ? 'text-[#F59E0B] bg-[#F59E0B]/12 border-[#F59E0B]/40'
                    : 'text-[#8490A0] bg-white/[0.04] border-[#1E2530]';

            return (
              <div
                key={t.id}
                className="rounded-xl bg-[#11151D] border border-[#1E2530] p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-display font-bold text-[15px] text-[#ECEEF2]">
                        {t.label}
                      </h3>
                      <span
                        className={`font-num text-[9.5px] font-bold px-1.5 py-0.5 rounded border ${badgeCls}`}
                      >
                        {st.ticketResult}
                      </span>
                    </div>
                    <div className="font-num text-[10.5px] text-[#8490A0] mt-0.5">
                      {new Date(t.createdAt).toLocaleString('id-ID', {
                        timeZone: 'Asia/Jakarta',
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}{' '}
                      WIB · Modal {formatIDR(t.stakeIDR)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteTicket(t.id)}
                    aria-label={`Hapus tiket ${t.label}`}
                    className="p-1.5 text-[#8490A0] hover:text-[#EF4444]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {/* Per-leg 5-state settlement selectors */}
                <div className="divide-y divide-[#1E2530] border-y border-[#1E2530]">
                  {t.legs.map((l) => {
                    const legStatus: TicketLegStatus = t.legStatuses?.[l.id] ?? 'PENDING';
                    return (
                      <div
                        key={l.id}
                        className="py-2.5 flex items-center justify-between gap-2 text-[12px]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-[#ECEEF2] font-medium truncate">
                            {l.matchLabel}
                          </div>
                          <div className="text-[11px] text-[#8490A0] font-num">
                            {l.label} · {formatPct(l.probability)} · @
                            {formatOddsByMode(l.odds, oddsFormat)}
                          </div>
                        </div>

                        <select
                          aria-label={`Status hasil untuk ${l.label}`}
                          value={legStatus}
                          onChange={(e) =>
                            onUpdateTicketLegStatus(
                              t.id,
                              l.id,
                              e.target.value as TicketLegStatus
                            )
                          }
                          className="bg-[#080A0E] border border-[#1E2530] rounded px-2 py-1 font-num text-[10.5px] font-semibold text-[#ECEEF2] shrink-0"
                        >
                          <option value="PENDING">PENDING</option>
                          <option value="WIN">WIN</option>
                          <option value="HALF_WIN">HALF WIN</option>
                          <option value="PUSH">PUSH</option>
                          <option value="HALF_LOSE">HALF LOSE</option>
                          <option value="LOSE">LOSE</option>
                        </select>
                      </div>
                    );
                  })}
                </div>

                {/* Footer Numbers */}
                <div className="grid grid-cols-3 gap-2 font-num text-[11px]">
                  <div>
                    <div className="text-[#8490A0] text-[9.5px] uppercase">True Prob</div>
                    <div className="text-[#10B981] font-semibold text-[13px]">
                      {formatPct(t.combinedProb)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#8490A0] text-[9.5px] uppercase">
                      {st.hasPending ? 'Total Odds' : 'Eff. Odds'}
                    </div>
                    <div className="text-[#ECEEF2] font-semibold text-[13px]">
                      {st.hasPending
                        ? formatOddsByMode(t.totalOdds, oddsFormat)
                        : `${st.effOdds.toFixed(3)}x`}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[#8490A0] text-[9.5px] uppercase">
                      {st.hasPending ? 'Est. Payout' : 'Payout Aktual'}
                    </div>
                    <div
                      className={`font-semibold text-[13px] ${
                        st.hasPending
                          ? 'text-[#ECEEF2]'
                          : (st.netProfit ?? 0) >= 0
                            ? 'text-[#10B981]'
                            : 'text-[#EF4444]'
                      }`}
                    >
                      {formatIDR(st.actualPayout ?? t.estPayoutIDR)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
