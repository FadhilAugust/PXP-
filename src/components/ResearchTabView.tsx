import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Plus,
  Search,
  Sparkles,
} from 'lucide-react';
import { MarketCategory, ResearchSource } from '../types/pxp';
import { DEFAULT_TEAM_ALIASES } from '../lib/pxpConstants';
import { parseIngestionInput, sanitizeUrl } from '../lib/pxpParser';
import { generateFactCheckPrompt } from '../lib/pxpPrompts';
import { PickGroup, SimpleSlipLeg } from '../lib/matchProbability';
import { formatOddsByMode, OddsFormat } from '../lib/oddsFormat';

function mapCategoryToPickGroup(cat: MarketCategory): PickGroup {
  switch (cat) {
    case MarketCategory.ONE_X_TWO:
      return '1X2';
    case MarketCategory.DOUBLE_CHANCE:
      return 'DOUBLE_CHANCE';
    case MarketCategory.DNB:
      return 'DNB';
    case MarketCategory.BTTS:
      return 'BTTS';
    case MarketCategory.OVER_UNDER:
    case MarketCategory.TEAM_TOTAL_HOME:
    case MarketCategory.TEAM_TOTAL_AWAY:
      return 'OVER_UNDER';
    case MarketCategory.ASIAN_HANDICAP:
      return 'HANDICAP';
    case MarketCategory.HT_FT:
      return 'HT';
    case MarketCategory.CORNERS_OU:
    case MarketCategory.CORNERS_TEAM_HOME:
    case MarketCategory.CORNERS_TEAM_AWAY:
    case MarketCategory.CORNERS_AH:
    case MarketCategory.CORNERS_1X2:
      return 'CORNERS';
    case MarketCategory.CARDS_OU:
    case MarketCategory.CARDS_AH:
    case MarketCategory.BOOKING_POINTS_OU:
      return 'CARDS';
    case MarketCategory.COMBO:
    default:
      return 'COMBO';
  }
}

interface ResearchTabViewProps {
  sources: ResearchSource[];
  onToggleSource: (id: string) => void;
  oddsFormat: OddsFormat;
  onAddParsedLeg: (leg: SimpleSlipLeg) => void;
  onNotify: (type: 'ok' | 'warn' | 'error', message: string) => void;
}

const SAMPLE_PASTE = `[Premier League]
Arsenal vs Liverpool
W1 1.95 X 3.60 W2 3.85
H1(-0.75) 1.92
TO 2.5 1.82
BTTS Yes 1.68
Corners Over 9.5 1.90`;

export const ResearchTabView: React.FC<ResearchTabViewProps> = ({
  sources,
  onToggleSource,
  oddsFormat,
  onAddParsedLeg,
  onNotify,
}) => {
  const [rawPaste, setRawPaste] = useState('');
  const [defaultLeague, setDefaultLeague] = useState('Global Football');
  const [oddsMode, setOddsMode] = useState<'PRE_MATCH' | 'LIVE'>('PRE_MATCH');
  const [threadClaims, setThreadClaims] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const [factLoading, setFactLoading] = useState(false);
  const [factOutput, setFactOutput] = useState('');
  const [factSources, setFactSources] = useState<Array<{ title: string; uri: string }>>([]);
  const [factError, setFactError] = useState('');

  const parsedResult = useMemo(() => {
    if (!rawPaste.trim()) return null;
    return parseIngestionInput(rawPaste, {
      defaultLeague,
      defaultMode: oddsMode,
      defaultBookmaker: '1xBet',
      origin: 'PASTE',
      aliases: DEFAULT_TEAM_ALIASES,
      existingMatches: [],
    });
  }, [rawPaste, defaultLeague, oddsMode]);

  const generatedPrompt = useMemo(() => {
    const base = generateFactCheckPrompt({
      matches: [],
      markets: [],
      sources,
      topics: {
        schedule: true,
        odds: true,
        xgForm: true,
        cornersCards: true,
        injuriesLineup: true,
        claims: true,
      },
      compact: false,
      timezone: 'Asia/Jakarta',
    });
    if (!threadClaims.trim()) return base;
    return `${base}\n\nKLAIM / DAFTAR LAGA TAMBAHAN UNTUK DICEK:\n${threadClaims.trim()}`;
  }, [sources, threadClaims]);

  const groupedSources = useMemo(() => {
    const map = new Map<string, ResearchSource[]>();
    for (const s of sources) {
      const list = map.get(s.category) ?? [];
      list.push(s);
      map.set(s.category, list);
    }
    return Array.from(map.entries());
  }, [sources]);

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(generatedPrompt);
      setCopiedPrompt(true);
      onNotify('ok', 'Prompt cek fakta disalin ke clipboard.');
      window.setTimeout(() => setCopiedPrompt(false), 2000);
    } catch {
      onNotify('warn', 'Gagal menyalin otomatis. Silakan blok & salin manual.');
    }
  };

  const handleRunFactCheck = async () => {
    setFactLoading(true);
    setFactError('');
    setFactOutput('');
    setFactSources([]);
    try {
      const resp = await fetch('/api/ai/factcheck', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: generatedPrompt }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error || `HTTP ${resp.status}`);
      setFactOutput(String(data.text || ''));
      const grounding: Array<{ title?: string; uri?: string }> = Array.isArray(data.sources)
        ? data.sources
        : [];
      setFactSources(
        grounding
          .map((g) => ({
            title: String(g.title || g.uri || 'Sumber'),
            uri: sanitizeUrl(String(g.uri || '')),
          }))
          .filter((g) => Boolean(g.uri))
      );
      onNotify('ok', 'Verifikasi Google Search selesai.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menjalankan verifikasi web.';
      setFactError(msg);
      onNotify('error', msg);
    } finally {
      setFactLoading(false);
    }
  };

  const pushRowToSlip = (idx: number) => {
    if (!parsedResult) return;
    const row = parsedResult.rows[idx];
    if (!row || !row.odds || row.odds <= 1) return;
    const implied = 1 / row.odds;
    const matchLabel = `${row.homeTeam || 'TBD'} vs ${row.awayTeam || 'TBD'}`;
    const lineText = row.line !== null ? ` ${row.line > 0 ? `+${row.line}` : row.line}` : '';
    const pickLabel = `${row.category.replace(/_/g, ' ')} ${row.selection}${lineText}`;
    const leg: SimpleSlipLeg = {
      id: `paste-${row.tempId}`,
      eventId: `paste-${row.homeTeam}-${row.awayTeam}`.toLowerCase().replace(/\s+/g, '-'),
      matchLabel,
      leagueName: row.league || defaultLeague,
      group: mapCategoryToPickGroup(row.category),
      code: `${row.selection}${lineText}`,
      label: `${pickLabel} [1xBet]`,
      probability: implied,
      odds: row.odds,
      fairOdds: row.odds,
    };
    onAddParsedLeg(leg);
    onNotify('ok', `"${pickLabel}" masuk ke Slip Parlay.`);
  };

  const activeSourceCount = sources.filter((s) => s.enabled).length;

  return (
    <section className="max-w-[1320px] mx-auto px-5 sm:px-9 pt-24 pb-16 space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1E2530] pb-5">
        <div>
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#10B981]">
            Multi-Source Research &amp; 1xBet Odds Lab
          </div>
          <h1 className="font-display font-extrabold text-[28px] sm:text-[32px] text-[#ECEEF2] tracking-tight mt-1">
            Research &amp; Parser Odds
          </h1>
          <p className="text-[12.5px] text-[#8490A0] mt-1">
            Tempel teks/TSV/JSON dari 1xBet untuk langsung diekstrak ke Slip, centang sumber rujukan, dan verifikasi klaim dengan pencarian web.
          </p>
        </div>
        <div className="font-num text-[11px] text-[#8490A0]">
          Sumber aktif: <span className="text-[#10B981] font-semibold">{activeSourceCount}/{sources.length}</span>
        </div>
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* LEFT: Quick Paste / Smart Parser */}
        <div className="lg:col-span-7 space-y-5">
          <div className="rounded-xl bg-[#11151D] border border-[#1E2530] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display font-bold text-[15px] text-[#ECEEF2]">
                  1. Quick Paste &amp; Smart Parser (1xBet / TSV / JSON)
                </h2>
                <p className="text-[11.5px] text-[#8490A0] mt-0.5">
                  Mendukung format baris 1xBet, tabel CSV/TSV, atau JSON hasil OCR.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRawPaste(SAMPLE_PASTE)}
                className="px-3 py-1.5 rounded-md text-[11px] font-medium bg-white/[0.05] hover:bg-white/[0.1] border border-[#1E2530] text-[#ECEEF2]"
              >
                Isi Contoh
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] uppercase tracking-[0.06em] text-[#8490A0] mb-1">
                  Liga Default
                </label>
                <input
                  type="text"
                  value={defaultLeague}
                  onChange={(e) => setDefaultLeague(e.target.value)}
                  className="pxp-input w-full"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-[0.06em] text-[#8490A0] mb-1">
                  Mode Pasaran
                </label>
                <div className="flex items-center gap-1 p-0.5 rounded-md bg-[#080A0E] border border-[#1E2530]">
                  {(['PRE_MATCH', 'LIVE'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setOddsMode(m)}
                      className={`flex-1 py-1 rounded text-[11px] font-semibold transition-colors ${
                        oddsMode === m
                          ? 'bg-[#ECEEF2] text-[#080A0E]'
                          : 'text-[#8490A0] hover:text-[#ECEEF2]'
                      }`}
                    >
                      {m === 'PRE_MATCH' ? 'Pre-Match' : 'Live'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <textarea
              value={rawPaste}
              onChange={(e) => setRawPaste(e.target.value)}
              rows={7}
              placeholder="Tempel pasaran 1xBet di sini (contoh: Arsenal vs Liverpool / W1 1.95 X 3.60 W2 3.85)..."
              className="pxp-input w-full font-num text-[11.5px] leading-relaxed"
            />

            {parsedResult && (
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-[#8490A0]">
                    Format terdeteksi:{' '}
                    <strong className="text-[#ECEEF2] font-num">{parsedResult.detectedFormat}</strong>
                    {' · '}
                    <strong className="text-[#10B981] font-num">{parsedResult.rows.length}</strong> pasaran
                    {parsedResult.unparsedLines.length > 0 && (
                      <span className="text-[#F59E0B] font-num">
                        {' '}· {parsedResult.unparsedLines.length} baris dilewati
                      </span>
                    )}
                  </span>
                  {parsedResult.errorMessage && (
                    <span className="text-[#EF4444]">{parsedResult.errorMessage}</span>
                  )}
                </div>

                {parsedResult.rows.length > 0 && (
                  <div className="overflow-x-auto border border-[#1E2530] rounded-lg">
                    <table className="w-full border-collapse text-[11.5px]">
                      <thead>
                        <tr className="bg-[#080A0E] text-[10px] uppercase tracking-[0.05em] text-[#8490A0] border-b border-[#1E2530]">
                          <th className="py-2 px-3 text-left">Laga</th>
                          <th className="py-2 px-3 text-left">Market</th>
                          <th className="py-2 px-3 text-right">Odds ({oddsFormat})</th>
                          <th className="py-2 px-3 text-right">Implied %</th>
                          <th className="py-2 px-3 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E2530]">
                        {parsedResult.rows.map((r, idx) => {
                          const impliedPct = r.odds && r.odds > 1 ? (100 / r.odds).toFixed(1) : '—';
                          return (
                            <tr key={r.tempId} className="hover:bg-white/[0.02]">
                              <td className="py-2 px-3">
                                <div className="text-[#ECEEF2] font-medium">
                                  {r.homeTeam || '—'} vs {r.awayTeam || '—'}
                                </div>
                                <div className="text-[10px] text-[#8490A0]">{r.league}</div>
                              </td>
                              <td className="py-2 px-3 text-[#CBD5E1]">
                                <span className="font-num text-[10px] text-[#8490A0] mr-1">
                                  [{r.period}]
                                </span>
                                {r.category === MarketCategory.BTTS
                                  ? 'BTTS '
                                  : r.category === MarketCategory.CORNERS_OU
                                    ? 'Corners '
                                    : r.category === MarketCategory.CARDS_OU
                                      ? 'Cards '
                                      : r.category === MarketCategory.ASIAN_HANDICAP
                                        ? 'AH '
                                        : ''}
                                {r.selection}
                                {r.line !== null ? ` ${r.line > 0 ? `+${r.line}` : r.line}` : ''}
                              </td>
                              <td className="py-2 px-3 text-right font-num text-[#ECEEF2] font-semibold">
                                {formatOddsByMode(r.odds, oddsFormat)}
                              </td>
                              <td className="py-2 px-3 text-right font-num text-[#8490A0]">
                                {impliedPct !== '—' ? `${impliedPct}%` : '—'}
                              </td>
                              <td className="py-2 px-3 text-right">
                                <button
                                  type="button"
                                  disabled={!r.odds || r.odds <= 1}
                                  onClick={() => pushRowToSlip(idx)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[10.5px] font-semibold bg-[#10B981]/15 text-[#10B981] border border-[#10B981]/35 hover:bg-[#10B981]/25 disabled:opacity-30"
                                >
                                  <Plus className="w-3 h-3" />
                                  Slip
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
            )}
          </div>

          {/* Prompt Cek Fakta + Live Search Grounding */}
          <div className="rounded-xl bg-[#11151D] border border-[#1E2530] p-5 space-y-4">
            <div>
              <h2 className="font-display font-bold text-[15px] text-[#ECEEF2]">
                2. Verifikasi Klaim &amp; Prompt Cek Fakta
              </h2>
              <p className="text-[11.5px] text-[#8490A0] mt-0.5">
                Tulis pertandingan atau klaim thread yang ingin dicek ulang terhadap sumber resmi &amp; pencarian web.
              </p>
            </div>

            <textarea
              value={threadClaims}
              onChange={(e) => setThreadClaims(e.target.value)}
              rows={3}
              placeholder="Contoh: Cek starting XI terbaru, cedera pemain inti, dan rata-rata corner 5 H2H terakhir untuk laga malam ini..."
              className="pxp-input w-full text-[12px]"
            />

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleRunFactCheck()}
                disabled={factLoading}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-[12px] font-semibold bg-[#10B981] text-[#080A0E] hover:bg-[#34D399] disabled:opacity-50 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {factLoading ? 'Memverifikasi via Google Search...' : 'Jalankan Verifikasi Web'}
              </button>

              <button
                type="button"
                onClick={() => void handleCopyPrompt()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-[12px] font-semibold bg-white/[0.05] hover:bg-white/[0.1] border border-[#1E2530] text-[#ECEEF2] transition-colors"
              >
                {copiedPrompt ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#10B981]" />
                    Disalin
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy Prompt Cek Fakta
                  </>
                )}
              </button>
            </div>

            {factError && (
              <div className="p-3 rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/40 text-[12px] text-[#FCA5A5]">
                {factError}
              </div>
            )}

            {factOutput && (
              <div className="p-4 rounded-lg bg-[#080A0E] border border-[#1E2530] space-y-3">
                <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#10B981] flex items-center gap-1.5">
                  <Search className="w-3.5 h-3.5" />
                  Hasil Verifikasi Web
                </div>
                <div className="text-[12px] text-[#CBD5E1] whitespace-pre-wrap leading-relaxed">
                  {factOutput}
                </div>
                {factSources.length > 0 && (
                  <div className="pt-2 border-t border-[#1E2530] space-y-1">
                    <div className="text-[10px] uppercase tracking-[0.06em] text-[#8490A0]">
                      Rujukan Terverifikasi
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {factSources.map((s, idx) => (
                        <a
                          key={`${s.uri}-${idx}`}
                          href={s.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-[#10B981] hover:underline"
                        >
                          {s.title}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <details className="text-[11px] text-[#8490A0]">
              <summary className="cursor-pointer hover:text-[#ECEEF2] select-none">
                Lihat teks lengkap prompt anti-halusinasi ({generatedPrompt.length} karakter)
              </summary>
              <pre className="mt-2 p-3 rounded-lg bg-[#080A0E] border border-[#1E2530] font-num text-[10.5px] text-[#CBD5E1] whitespace-pre-wrap max-h-64 overflow-y-auto">
                {generatedPrompt}
              </pre>
            </details>
          </div>
        </div>

        {/* RIGHT: Structured Multi-Source Registry Checklist */}
        <aside className="lg:col-span-5">
          <div className="rounded-xl bg-[#11151D] border border-[#1E2530] p-5 space-y-5">
            <div>
              <h2 className="font-display font-bold text-[15px] text-[#ECEEF2]">
                Daftar Sumber Riset
              </h2>
              <p className="text-[11.5px] text-[#8490A0] mt-0.5">
                Centang sumber yang ikut dirujuk saat membuat prompt cek fakta.
              </p>
            </div>

            <div className="space-y-5">
              {groupedSources.map(([cat, list]) => (
                <div key={cat} className="space-y-2">
                  <div className="text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[#8490A0] border-b border-[#1E2530] pb-1.5">
                    {cat}
                  </div>
                  <div className="space-y-2">
                    {list.map((s) => {
                      const safe = sanitizeUrl(s.url);
                      return (
                        <div
                          key={s.id}
                          className="flex items-start gap-2.5 py-1.5 border-b border-[#1E2530]/60 last:border-b-0"
                        >
                          <input
                            type="checkbox"
                            id={`src-${s.id}`}
                            checked={s.enabled}
                            onChange={() => onToggleSource(s.id)}
                            className="mt-1 accent-[#10B981] shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <label
                                htmlFor={`src-${s.id}`}
                                className="text-[12.5px] font-semibold text-[#ECEEF2] cursor-pointer"
                              >
                                {s.name}
                              </label>
                              <div className="flex items-center gap-2 shrink-0">
                                {s.accessStatus !== 'OK' && (
                                  <span
                                    className={`font-num text-[9.5px] font-semibold px-1.5 py-0.5 rounded border ${
                                      s.accessStatus === 'GEO-BLOCK'
                                        ? 'text-[#F59E0B] border-[#F59E0B]/40 bg-[#F59E0B]/10'
                                        : 'text-[#8490A0] border-[#1E2530]'
                                    }`}
                                  >
                                    {s.accessStatus}
                                  </span>
                                )}
                                {safe && (
                                  <a
                                    href={safe}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`Buka ${s.name}`}
                                    className="text-[#8490A0] hover:text-[#ECEEF2]"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                            </div>
                            <p className="text-[11px] text-[#8490A0] leading-snug mt-0.5">
                              {s.metricsGuide}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
};
