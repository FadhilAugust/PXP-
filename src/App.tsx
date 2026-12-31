/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { LiveMatchView } from './components/LiveMatchView';
import { QuickSlipDrawer, SavedSimpleTicket, TicketLegStatus } from './components/QuickSlipDrawer';
import { ResearchTabView } from './components/ResearchTabView';
import { BankrollTabView } from './components/BankrollTabView';
import { ParlayGuideView } from './components/ParlayGuideView';
import { ToastItem, ToastStack } from './components/ui/Primitives';
import { SimpleSlipLeg } from './lib/matchProbability';
import { getLegMultiplier, OddsFormat } from './lib/oddsFormat';
import { DEFAULT_SOURCES } from './lib/pxpConstants';
import { ResearchSource } from './types/pxp';

type MainTab = 'matches' | 'research' | 'bankroll' | 'guide';

const STORAGE_SLIP_KEY = 'pxp_simple_slip_v1';
const STORAGE_TICKETS_KEY = 'pxp_simple_tickets_v1';
const STORAGE_ODDS_FMT_KEY = 'pxp_odds_format_v1';
const STORAGE_BANKROLL_KEY = 'pxp_bankroll_idr_v1';
const STORAGE_SOURCES_KEY = 'pxp_sources_v1';

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function formatLiveClockWIB(): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date());
  } catch {
    return '--:--';
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<MainTab>('matches');
  const [searchQuery, setSearchQuery] = useState('');
  const [slipOpen, setSlipOpen] = useState(false);
  const [clockStr, setClockStr] = useState<string>(() => formatLiveClockWIB());
  const [oddsFormat, setOddsFormat] = useState<OddsFormat>(() => {
    const saved = loadJson<string>(STORAGE_ODDS_FMT_KEY, 'DEC');
    return saved === 'US' || saved === 'FRAC' ? saved : 'DEC';
  });
  const [bankrollIDR, setBankrollIDR] = useState<number>(() => {
    const saved = loadJson<number>(STORAGE_BANKROLL_KEY, 5_000_000);
    return Number.isFinite(saved) && saved >= 0 ? saved : 5_000_000;
  });
  const [sources, setSources] = useState<ResearchSource[]>(() => {
    const saved = loadJson<ResearchSource[]>(STORAGE_SOURCES_KEY, []);
    return Array.isArray(saved) && saved.length > 0 ? saved : DEFAULT_SOURCES;
  });
  const [slipLegs, setSlipLegs] = useState<SimpleSlipLeg[]>(() =>
    loadJson<SimpleSlipLeg[]>(STORAGE_SLIP_KEY, [])
  );
  const [tickets, setTickets] = useState<SavedSimpleTicket[]>(() =>
    loadJson<SavedSimpleTicket[]>(STORAGE_TICKETS_KEY, [])
  );
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    const id = window.setInterval(() => setClockStr(formatLiveClockWIB()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const notify = useCallback((type: 'ok' | 'warn' | 'error', message: string) => {
    const id = makeId('tst');
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SLIP_KEY, JSON.stringify(slipLegs));
    } catch {
      // ignore quota errors
    }
  }, [slipLegs]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_TICKETS_KEY, JSON.stringify(tickets));
    } catch {
      // ignore quota errors
    }
  }, [tickets]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ODDS_FMT_KEY, JSON.stringify(oddsFormat));
    } catch {
      // ignore quota errors
    }
  }, [oddsFormat]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_BANKROLL_KEY, JSON.stringify(bankrollIDR));
    } catch {
      // ignore quota errors
    }
  }, [bankrollIDR]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SOURCES_KEY, JSON.stringify(sources));
    } catch {
      // ignore quota errors
    }
  }, [sources]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSlipOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const portfolioStats = useMemo(() => {
    let totalSettledStake = 0;
    let totalProfit = 0;
    let settledCount = 0;
    for (const t of tickets) {
      const sts = t.legs.map((l) => t.legStatuses?.[l.id] ?? 'PENDING');
      if (sts.includes('PENDING')) continue;
      let mult = 1;
      for (let i = 0; i < t.legs.length; i++) {
        const st = sts[i];
        if (st !== 'PENDING') mult *= getLegMultiplier(t.legs[i].odds, st);
      }
      settledCount += 1;
      totalSettledStake += t.stakeIDR;
      totalProfit += Math.round(t.stakeIDR * mult) - t.stakeIDR;
    }
    const roiPct = totalSettledStake > 0 ? (totalProfit / totalSettledStake) * 100 : 0;
    return {
      bankrollIDR: bankrollIDR + totalProfit,
      roiPct,
      totalTickets: tickets.length,
      settledCount,
    };
  }, [tickets, bankrollIDR]);

  const selectedPickIds = useMemo(
    () => new Set(slipLegs.map((l) => l.id)),
    [slipLegs]
  );

  const handleTogglePick = useCallback((leg: SimpleSlipLeg) => {
    setSlipLegs((prev) => {
      const exists = prev.some((l) => l.id === leg.id);
      return exists ? prev.filter((l) => l.id !== leg.id) : [...prev, leg];
    });
  }, []);

  const handleAddParsedLeg = useCallback((leg: SimpleSlipLeg) => {
    setSlipLegs((prev) => {
      if (prev.some((l) => l.id === leg.id)) return prev;
      return [...prev, leg];
    });
    setSlipOpen(true);
  }, []);

  const handleRemoveLeg = useCallback((id: string) => {
    setSlipLegs((prev) => prev.filter((l) => l.id !== id));
  }, []);

  const handleUpdateOdds = useCallback((id: string, odds: number) => {
    setSlipLegs((prev) => prev.map((l) => (l.id === id ? { ...l, odds } : l)));
  }, []);

  const handleToggleSource = useCallback((id: string) => {
    setSources((prev) => prev.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s)));
  }, []);

  const handleSaveTicket = useCallback(
    (ticket: SavedSimpleTicket) => {
      setTickets((prev) => [ticket, ...prev]);
      setSlipLegs([]);
      setSlipOpen(false);
      notify('ok', `Tiket "${ticket.label}" disimpan ke Riwayat.`);
    },
    [notify]
  );

  const handleUpdateTicketLegStatus = useCallback(
    (ticketId: string, legId: string, status: TicketLegStatus) => {
      setTickets((prev) =>
        prev.map((t) =>
          t.id === ticketId
            ? {
                ...t,
                legStatuses: {
                  ...(t.legStatuses ?? {}),
                  [legId]: status,
                },
              }
            : t
        )
      );
    },
    []
  );

  const handleDeleteTicket = useCallback((id: string) => {
    setTickets((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const navItems: Array<{ id: MainTab; label: string }> = [
    { id: 'matches', label: 'Match Center' },
    { id: 'research', label: 'Research & 1xBet' },
    { id: 'bankroll', label: `Riwayat (${tickets.length})` },
    { id: 'guide', label: 'Kamus' },
  ];

  return (
    <div className="min-h-screen bg-[#080A0E] text-[#ECEEF2] relative">
      {/* Frosted Glass Floating Header */}
      <header className="pxp-glass-nav fixed top-0 inset-x-0 h-[62px] px-4 sm:px-9 flex items-center justify-between gap-4 z-40">
        <div className="flex items-center gap-6 sm:gap-8 min-w-0">
          <button
            type="button"
            onClick={() => setActiveTab('matches')}
            className="flex items-center gap-1.5 shrink-0"
          >
            <span className="font-display font-extrabold text-[18px] tracking-[-0.03em] text-[#ECEEF2] leading-none">
              PXP
            </span>
            <span className="font-num font-bold text-[10.5px] tracking-[0.14em] text-[#10B981] uppercase hidden sm:inline">
              SPORTS
            </span>
          </button>

          <nav className="flex items-center gap-4 sm:gap-6 overflow-x-auto" aria-label="Navigasi utama">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`text-[12px] sm:text-[12.5px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === item.id
                    ? 'text-[#ECEEF2]'
                    : 'text-[#8490A0] hover:text-[#ECEEF2]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Odds Format Toggle: DEC / US / FRAC */}
          <div
            className="hidden md:flex items-center p-0.5 rounded-full bg-white/[0.04] border border-white/10 font-num text-[10px]"
            role="group"
            aria-label="Format odds"
          >
            {(['DEC', 'US', 'FRAC'] as OddsFormat[]).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setOddsFormat(fmt)}
                className={`px-2 py-1 rounded-full font-semibold transition-colors ${
                  oddsFormat === fmt
                    ? 'bg-[#ECEEF2] text-[#080A0E]'
                    : 'text-[#8490A0] hover:text-[#ECEEF2]'
                }`}
              >
                {fmt}
              </button>
            ))}
          </div>

          <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-white/[0.04] border border-white/10 font-num text-[11px] text-[#CBD5E1]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
            <span>{clockStr}</span>
            <span className="text-[#8490A0]">WIB</span>
          </div>

          <button
            type="button"
            onClick={() => setSlipOpen(true)}
            className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold transition-colors whitespace-nowrap border ${
              slipLegs.length > 0
                ? 'bg-[#10B981] text-[#080A0E] border-[#10B981] hover:bg-[#34D399]'
                : 'bg-white/[0.07] text-[#ECEEF2] border-white/15 hover:bg-white/[0.14]'
            }`}
          >
            Slip ({slipLegs.length})
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="min-h-screen bg-[#080A0E]">
        {activeTab === 'matches' && (
          <LiveMatchView
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            timezone="Asia/Jakarta"
            oddsFormat={oddsFormat}
            portfolioStats={portfolioStats}
            selectedPickIds={selectedPickIds}
            onTogglePick={handleTogglePick}
            onNotify={notify}
          />
        )}

        {activeTab === 'research' && (
          <ResearchTabView
            sources={sources}
            onToggleSource={handleToggleSource}
            oddsFormat={oddsFormat}
            onAddParsedLeg={handleAddParsedLeg}
            onNotify={notify}
          />
        )}

        {activeTab === 'bankroll' && (
          <BankrollTabView
            bankrollIDR={bankrollIDR}
            onChangeBankroll={setBankrollIDR}
            tickets={tickets}
            oddsFormat={oddsFormat}
            onUpdateTicketLegStatus={handleUpdateTicketLegStatus}
            onDeleteTicket={handleDeleteTicket}
            onGoToMatches={() => setActiveTab('matches')}
          />
        )}

        {activeTab === 'guide' && <ParlayGuideView />}
      </main>

      <QuickSlipDrawer
        open={slipOpen}
        onClose={() => setSlipOpen(false)}
        legs={slipLegs}
        oddsFormat={oddsFormat}
        bankrollIDR={portfolioStats.bankrollIDR}
        onRemoveLeg={handleRemoveLeg}
        onUpdateOdds={handleUpdateOdds}
        onClear={() => setSlipLegs([])}
        onSaveTicket={handleSaveTicket}
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
