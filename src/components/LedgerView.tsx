import React, { useMemo, useState } from 'react';
import { Download, RefreshCw, Trash2 } from 'lucide-react';
import {
  MatchRecord,
  PxpSettings,
  SettlementOutcome,
  TicketOverallStatus,
  TicketRecord,
} from '../types/pxp';
import {
  formatIDR,
  formatMarketSelection,
  formatOdds,
  formatPct,
} from '../lib/pxpMath';
import { exportTicketsToCSV } from '../lib/pxpParser';
import { OutcomeBadge } from './ui/Primitives';

interface LedgerViewProps {
  tickets: TicketRecord[];
  matches: MatchRecord[];
  settings: PxpSettings;
  onAutoSettleAll: () => void;
  onUpdateTicketLegOutcome: (
    ticketId: string,
    marketId: string,
    outcome: SettlementOutcome
  ) => void;
  onDeleteTicket: (ticketId: string) => void;
  onNotify: (type: 'ok' | 'warn' | 'error', message: string) => void;
}

export const LedgerView: React.FC<LedgerViewProps> = ({
  tickets,
  settings,
  onAutoSettleAll,
  onUpdateTicketLegOutcome,
  onDeleteTicket,
  onNotify,
}) => {
  const [statusFilter, setStatusFilter] = useState<'ALL' | TicketOverallStatus>('ALL');

  const filtered = useMemo(
    () =>
      tickets
        .filter((t) => statusFilter === 'ALL' || t.overallStatus === statusFilter)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [tickets, statusFilter]
  );

  const summary = useMemo(() => {
    const settled = tickets.filter((t) => t.overallStatus !== 'OPEN');
    const stakedSettled = settled.reduce((a, t) => a + t.stakeIDR, 0);
    const totalProfit = settled.reduce((a, t) => a + (t.actualProfitIDR ?? 0), 0);
    const roi = stakedSettled > 0 ? (totalProfit / stakedSettled) * 100 : null;
    const won = settled.filter((t) => t.overallStatus === 'WON').length;
    const hitRate = settled.length > 0 ? (won / settled.length) * 100 : null;
    const openExposure = tickets
      .filter((t) => t.overallStatus === 'OPEN')
      .reduce((a, t) => a + t.stakeIDR, 0);
    return {
      totalTickets: tickets.length,
      openCount: tickets.length - settled.length,
      openExposure,
      stakedSettled,
      totalProfit,
      roi,
      hitRate,
    };
  }, [tickets]);

  const handleExportCsv = () => {
    const csv = exportTicketsToCSV(tickets);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pxp-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify('ok', `Ledger ${tickets.length} tiket diekspor ke CSV.`);
  };

  return (
    <div className="p-3 space-y-3">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        <div className="pxp-panel p-2.5">
          <div className="pxp-label">Bankroll Awal</div>
          <div className="font-num text-[15px] font-semibold mt-0.5">
            {formatIDR(settings.bankrollIDR)}
          </div>
        </div>
        <div className="pxp-panel p-2.5">
          <div className="pxp-label">Total Profit / Loss</div>
          <div
            className={`font-num text-[15px] font-semibold mt-0.5 ${
              summary.totalProfit > 0
                ? 'text-[#10B981]'
                : summary.totalProfit < 0
                  ? 'text-[#EF4444]'
                  : 'text-[#ECEEF2]'
            }`}
          >
            {formatIDR(summary.totalProfit, true)}
          </div>
        </div>
        <div className="pxp-panel p-2.5">
          <div className="pxp-label">ROI (Settled)</div>
          <div
            className={`font-num text-[15px] font-semibold mt-0.5 ${
              summary.roi === null
                ? 'text-[#8490A0]'
                : summary.roi >= 0
                  ? 'text-[#10B981]'
                  : 'text-[#EF4444]'
            }`}
          >
            {summary.roi !== null ? formatPct(summary.roi, 2, true) : '—'}
          </div>
        </div>
        <div className="pxp-panel p-2.5">
          <div className="pxp-label">Win Rate / Tiket</div>
          <div className="font-num text-[15px] font-semibold mt-0.5">
            {summary.hitRate !== null ? formatPct(summary.hitRate, 1) : '—'}{' '}
            <span className="text-[11px] text-[#8490A0] font-normal">({summary.totalTickets})</span>
          </div>
        </div>
        <div className="pxp-panel p-2.5">
          <div className="pxp-label">Open Exposure</div>
          <div className="font-num text-[15px] font-semibold mt-0.5 text-[#F59E0B]">
            {formatIDR(summary.openExposure)}
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#222933] pb-2">
        <div className="flex items-center gap-1">
          {(['ALL', 'OPEN', 'WON', 'PARTIAL', 'PUSH', 'LOST'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1 text-[10.5px] font-semibold border rounded-[2px] font-num ${
                statusFilter === st
                  ? 'bg-[#151A22] border-[#10B981]/60 text-[#10B981]'
                  : 'border-[#222933] text-[#8490A0] hover:text-[#ECEEF2]'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="pxp-btn pxp-btn-win" onClick={onAutoSettleAll}>
            <RefreshCw className="w-3.5 h-3.5" />
            Evaluasi Otomatis dari Data Real
          </button>
          <button
            type="button"
            className="pxp-btn"
            disabled={tickets.length === 0}
            onClick={handleExportCsv}
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Ticket List */}
      {filtered.length === 0 ? (
        <div className="pxp-panel p-8 text-center text-[12px] text-[#8490A0]">
          Belum ada tiket tersimpan di Ledger untuk filter ini.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((t) => {
            const statusCls =
              t.overallStatus === 'WON'
                ? 'text-[#10B981]'
                : t.overallStatus === 'LOST'
                  ? 'text-[#EF4444]'
                  : t.overallStatus === 'OPEN'
                    ? 'text-[#8490A0]'
                    : 'text-[#F59E0B]';
            return (
              <div key={t.id} className="pxp-panel overflow-hidden">
                <div className="px-3 py-2 bg-[#151A22] border-b border-[#222933] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className={`font-num text-[10.5px] font-bold ${statusCls}`}>
                      [{t.overallStatus}]
                    </span>
                    <span className="font-semibold text-[12.5px] text-[#ECEEF2] truncate">
                      {t.label}
                    </span>
                    <span className="font-num text-[10px] text-[#8490A0]">
                      {t.betType === 'SYSTEM' ? `${t.systemPreset} (${t.metrics.comboCount} bet)` : t.betType}
                      {t.sgpOverride ? ' · SGP MANUAL' : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-4 font-num text-[11px]">
                    <span>
                      <span className="text-[#8490A0]">Stake: </span>
                      {formatIDR(t.stakeIDR)}
                    </span>
                    <span>
                      <span className="text-[#8490A0]">Pot: </span>
                      {formatIDR(t.metrics.potentialGrossIDR)}
                    </span>
                    {t.actualPayoutIDR !== null && (
                      <span className={(t.actualProfitIDR ?? 0) >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'}>
                        Actual: {formatIDR(t.actualPayoutIDR)} ({formatIDR(t.actualProfitIDR, true)})
                      </span>
                    )}
                    <button
                      type="button"
                      aria-label={`Hapus tiket ${t.label}`}
                      onClick={() => onDeleteTicket(t.id)}
                      className="text-[#8490A0] hover:text-[#EF4444]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-[11px] border-collapse">
                    <tbody>
                      {t.legs.map((leg) => {
                        const effOutcome =
                          leg.manualSettlement ?? leg.autoSettlement ?? SettlementOutcome.PENDING;
                        return (
                          <tr key={leg.marketId} className="border-b border-[#222933] last:border-b-0">
                            <td className="p-2 text-[#ECEEF2] font-medium whitespace-nowrap">
                              {leg.matchLabel}
                              <span className="ml-2 text-[10px] text-[#8490A0]">{leg.league}</span>
                            </td>
                            <td className="p-2 text-[#ECEEF2]">
                              {formatMarketSelection(
                                leg.category,
                                leg.selection,
                                leg.line,
                                leg.period
                              )}
                            </td>
                            <td className="p-2 text-right font-num text-[#10B981]">
                              {formatOdds(leg.oddsAtPlacement)}
                            </td>
                            <td className="p-2 text-right w-20">
                              <OutcomeBadge outcome={effOutcome} />
                            </td>
                            <td className="p-2 text-right w-32">
                              <select
                                aria-label={`Settle leg ${leg.matchLabel}`}
                                value={effOutcome}
                                onChange={(e) =>
                                  onUpdateTicketLegOutcome(
                                    t.id,
                                    leg.marketId,
                                    e.target.value as SettlementOutcome
                                  )
                                }
                                className="pxp-input py-0.5 text-[10.5px] font-num w-full"
                              >
                                {Object.values(SettlementOutcome).map((o) => (
                                  <option key={o} value={o}>{o}</option>
                                ))}
                              </select>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
