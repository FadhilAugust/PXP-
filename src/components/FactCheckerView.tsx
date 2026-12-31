import React, { useMemo, useState } from 'react';
import { ClipboardCopy, Download, ExternalLink, Globe, Plus, Trash2 } from 'lucide-react';
import {
  ClaimStatus,
  MarketRecord,
  MatchClaim,
  MatchRecord,
  PxpSettings,
  ResearchSource,
} from '../types/pxp';
import { sanitizeUrl, splitThreadIntoClaims } from '../lib/pxpParser';
import { estimateTokens, generateFactCheckPrompt } from '../lib/pxpPrompts';
import { ClaimBadge } from './ui/Primitives';

interface FactCheckerViewProps {
  matches: MatchRecord[];
  markets: MarketRecord[];
  sources: ResearchSource[];
  activeSlipIds: string[];
  settings: PxpSettings;
  onAddClaims: (matchId: string, claimTexts: string[], origin: string) => void;
  onUpdateClaim: (matchId: string, claimId: string, patch: Partial<MatchClaim>) => void;
  onDeleteClaim: (matchId: string, claimId: string) => void;
  onNotify: (type: 'ok' | 'warn' | 'error', message: string) => void;
}

export const FactCheckerView: React.FC<FactCheckerViewProps> = ({
  matches,
  markets,
  sources,
  activeSlipIds,
  settings,
  onAddClaims,
  onUpdateClaim,
  onDeleteClaim,
  onNotify,
}) => {
  const [targetMatchId, setTargetMatchId] = useState<string>(matches[0]?.id ?? '');
  const [threadRaw, setThreadRaw] = useState('');
  const [threadOrigin, setThreadOrigin] = useState('Thread X / Telegram');

  // Prompt Generator state
  const [scope, setScope] = useState<'ALL' | 'SLIP'>('ALL');
  const [compactMode, setCompactMode] = useState(false);
  const [topics, setTopics] = useState({
    schedule: true,
    odds: true,
    xgForm: true,
    cornersCards: true,
    injuriesLineup: true,
    claims: true,
  });

  // Live server-side Grounding with Google Search state
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState('');
  const [liveResult, setLiveResult] = useState<{
    text: string;
    sources: Array<{ url: string; title?: string }>;
  } | null>(null);

  const activeMatchId = matches.some((m) => m.id === targetMatchId)
    ? targetMatchId
    : matches[0]?.id ?? '';

  const allClaims = useMemo(() => {
    const out: Array<{ match: MatchRecord; claim: MatchClaim }> = [];
    for (const m of matches) {
      for (const c of m.claims) out.push({ match: m, claim: c });
    }
    return out;
  }, [matches]);

  const integrityStats = useMemo(() => {
    const total = allClaims.length;
    const verified = allClaims.filter((x) => x.claim.status === ClaimStatus.VERIFIED_REAL).length;
    const partial = allClaims.filter((x) => x.claim.status === ClaimStatus.PARTIAL).length;
    const hoax = allClaims.filter((x) => x.claim.status === ClaimStatus.HOAX).length;
    const unchecked = allClaims.filter((x) => x.claim.status === ClaimStatus.NEEDS_CHECK).length;
    const checked = verified + partial + hoax;
    const accuracyPct = checked > 0 ? (verified / checked) * 100 : null;
    return { total, verified, partial, hoax, unchecked, accuracyPct };
  }, [allClaims]);

  const promptMatches = useMemo(() => {
    if (scope === 'SLIP') {
      const slipMatchIds = new Set(
        markets.filter((mk) => activeSlipIds.includes(mk.id)).map((mk) => mk.matchId)
      );
      return matches.filter((m) => slipMatchIds.has(m.id));
    }
    return matches;
  }, [scope, matches, markets, activeSlipIds]);

  const generatedPrompt = useMemo(
    () =>
      generateFactCheckPrompt({
        matches: promptMatches,
        markets,
        sources,
        topics,
        compact: compactMode,
        timezone: settings.timezone,
      }),
    [promptMatches, markets, sources, topics, compactMode, settings.timezone]
  );

  const handleSplitAndAdd = () => {
    if (!activeMatchId) {
      onNotify('warn', 'Tambahkan minimal 1 pertandingan di Workbench terlebih dahulu.');
      return;
    }
    const items = splitThreadIntoClaims(threadRaw);
    if (items.length === 0) {
      onNotify('warn', 'Tidak ada baris klaim yang cukup panjang (min. 8 karakter).');
      return;
    }
    onAddClaims(activeMatchId, items, threadOrigin.trim() || 'Thread');
    setThreadRaw('');
    onNotify('ok', `${items.length} klaim ditambahkan dengan status [NEEDS SEARCH CHECK].`);
  };

  const handleCopyPrompt = async (compactOverride?: boolean) => {
    const text =
      compactOverride !== undefined
        ? generateFactCheckPrompt({
            matches: promptMatches,
            markets,
            sources,
            topics,
            compact: compactOverride,
            timezone: settings.timezone,
          })
        : generatedPrompt;
    try {
      await navigator.clipboard.writeText(text);
      onNotify('ok', `Prompt (${compactOverride ? 'Compact' : 'Full'}) disalin untuk Google AI Studio.`);
    } catch {
      onNotify('warn', 'Gagal menyalin otomatis. Pilih dan salin manual dari kotak preview.');
    }
  };

  const handleDownloadTxt = () => {
    const blob = new Blob([generatedPrompt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pxp-factcheck-prompt-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleLiveFactCheck = async () => {
    if (!generatedPrompt.trim()) {
      onNotify('warn', 'Belum ada daftar laga atau klaim untuk dicek.');
      return;
    }
    setLiveLoading(true);
    setLiveError('');
    try {
      const resp = await fetch('/api/ai/factcheck', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: generatedPrompt }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error || `HTTP ${resp.status}`);
      }
      const rawSources: Array<{ url?: string; title?: string }> = Array.isArray(data?.sources)
        ? data.sources
        : [];
      const cleanSources = rawSources
        .map((s) => ({
          url: sanitizeUrl(String(s?.url ?? '')),
          title: typeof s?.title === 'string' && s.title.trim() ? s.title.trim() : undefined,
        }))
        .filter((s) => Boolean(s.url));
      setLiveResult({
        text: String(data?.text ?? '').trim(),
        sources: cleanSources,
      });
      onNotify('ok', `Cek fakta live selesai (${cleanSources.length} tautan sumber).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLiveError(msg);
      onNotify('error', `Cek fakta live gagal: ${msg}`);
    } finally {
      setLiveLoading(false);
    }
  };

  return (
    <div className="p-3 space-y-3">
      {/* Integrity KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
        {[
          { label: 'Total Klaim', val: integrityStats.total, cls: 'text-[#ECEEF2]' },
          { label: 'Verified Real', val: integrityStats.verified, cls: 'text-[#10B981]' },
          { label: 'Partial', val: integrityStats.partial, cls: 'text-[#F59E0B]' },
          { label: 'Hoax / False', val: integrityStats.hoax, cls: 'text-[#EF4444]' },
          { label: 'Needs Check', val: integrityStats.unchecked, cls: 'text-[#EF4444]' },
          {
            label: 'Akurasi Klaim',
            val: integrityStats.accuracyPct !== null ? `${integrityStats.accuracyPct.toFixed(1)}%` : '—',
            cls: 'text-[#ECEEF2]',
          },
        ].map((k) => (
          <div key={k.label} className="pxp-panel p-2.5">
            <div className="pxp-label">{k.label}</div>
            <div className={`font-num text-[18px] font-semibold mt-0.5 ${k.cls}`}>{k.val}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        {/* Left: Thread Claim Auditor */}
        <div className="space-y-3">
          <div className="pxp-panel p-3 space-y-2.5">
            <div className="pxp-label">Pecah Thread Menjadi Daftar Klaim</div>
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Pilih laga untuk klaim"
                value={activeMatchId}
                onChange={(e) => setTargetMatchId(e.target.value)}
                className="pxp-input"
              >
                {matches.length === 0 ? (
                  <option value="">Belum ada laga</option>
                ) : (
                  matches.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.homeTeam} vs {m.awayTeam}
                    </option>
                  ))
                )}
              </select>
              <input
                value={threadOrigin}
                onChange={(e) => setThreadOrigin(e.target.value)}
                placeholder="Asal thread (mis. X @akun)"
                className="pxp-input"
              />
            </div>
            <textarea
              rows={4}
              value={threadRaw}
              onChange={(e) => setThreadRaw(e.target.value)}
              placeholder={"Tempel isi thread (1 klaim per baris atau bullet):\n- Striker utama tim tuan rumah absen karena cedera lutut\n- 5 laga H2H terakhir selalu tembus Over 2.5 gol"}
              className="pxp-input w-full text-[11.5px]"
            />
            <button type="button" className="pxp-btn pxp-btn-win w-full" onClick={handleSplitAndAdd}>
              <Plus className="w-3.5 h-3.5" />
              Pecah & Tambahkan ke Audit Klaim
            </button>
          </div>

          <div className="pxp-panel p-3 space-y-2">
            <div className="pxp-label">Daftar Klaim Tercatat ({allClaims.length})</div>
            {allClaims.length === 0 ? (
              <div className="text-[11.5px] text-[#8490A0] p-3 border border-dashed border-[#222933]">
                Belum ada klaim thread yang tercatat.
              </div>
            ) : (
              <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                {allClaims.map(({ match, claim }) => (
                  <div
                    key={claim.id}
                    className="p-2.5 bg-[#090B0E] border border-[#222933] space-y-1.5 text-[11.5px]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[10px] text-[#8490A0]">
                          {match.homeTeam} vs {match.awayTeam} · {claim.origin}
                        </div>
                        <div className="text-[#ECEEF2] leading-snug mt-0.5">{claim.text}</div>
                      </div>
                      <button
                        type="button"
                        aria-label={`Hapus klaim ${claim.text.slice(0, 20)}`}
                        onClick={() => onDeleteClaim(match.id, claim.id)}
                        className="text-[#8490A0] hover:text-[#EF4444] shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <ClaimBadge status={claim.status} />
                      <select
                        aria-label="Ubah status klaim"
                        value={claim.status}
                        onChange={(e) =>
                          onUpdateClaim(match.id, claim.id, {
                            status: e.target.value as ClaimStatus,
                            checkedAt: new Date().toISOString(),
                          })
                        }
                        className="pxp-input py-0.5 text-[10.5px]"
                      >
                        {Object.values(ClaimStatus).map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      <input
                        value={claim.rebuttal}
                        onChange={(e) =>
                          onUpdateClaim(match.id, claim.id, { rebuttal: e.target.value })
                        }
                        placeholder="Catatan bukti / sanggahan..."
                        className="pxp-input text-[11px]"
                      />
                      <input
                        value={claim.evidenceUrl}
                        onChange={(e) =>
                          onUpdateClaim(match.id, claim.id, { evidenceUrl: e.target.value })
                        }
                        placeholder="URL sumber bukti..."
                        className="pxp-input text-[11px] font-num"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Google AI Studio Search Grounding Prompt Generator */}
        <div className="pxp-panel p-3 flex flex-col space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#222933] pb-2">
            <div>
              <h2 className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#ECEEF2]">
                Prompt Riset & Cek Fakta (Google Search Grounding)
              </h2>
              <div className="font-num text-[10px] text-[#8490A0]">
                {generatedPrompt.length} karakter · ~{estimateTokens(generatedPrompt)} token ·{' '}
                {sources.filter((s) => s.enabled).length} sumber aktif
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button type="button" className="pxp-btn pxp-btn-win" onClick={() => void handleCopyPrompt(false)}>
                <ClipboardCopy className="w-3.5 h-3.5" />
                Copy Full
              </button>
              <button type="button" className="pxp-btn" onClick={() => void handleCopyPrompt(true)}>
                Copy Compact
              </button>
              <button type="button" className="pxp-btn" onClick={handleDownloadTxt} aria-label="Download prompt .txt">
                <Download className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input type="radio" checked={scope === 'ALL'} onChange={() => setScope('ALL')} />
              <span>Semua Laga ({matches.length})</span>
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input type="radio" checked={scope === 'SLIP'} onChange={() => setScope('SLIP')} />
              <span>Hanya di Slip ({activeSlipIds.length} leg)</span>
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer ml-auto text-[#8490A0]">
              <input
                type="checkbox"
                checked={compactMode}
                onChange={(e) => setCompactMode(e.target.checked)}
              />
              <span>Preview Ringkas</span>
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[11px] bg-[#090B0E] p-2 border border-[#222933]">
            {([
              ['schedule', 'Jadwal / Kickoff WIB'],
              ['odds', 'Odds & Line Drift'],
              ['xgForm', 'xG & Form 5 Laga'],
              ['cornersCards', 'Corners & Cards'],
              ['injuriesLineup', 'Cedera & XI'],
              ['claims', 'Klaim Thread'],
            ] as Array<[keyof typeof topics, string]>).map(([k, label]) => (
              <label key={k} className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={topics[k]}
                  onChange={(e) => setTopics((prev) => ({ ...prev, [k]: e.target.checked }))}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          <textarea
            readOnly
            value={generatedPrompt}
            aria-label="Preview Prompt Riset & Cek Fakta"
            className="pxp-input flex-1 min-h-[260px] w-full font-num text-[11px] leading-relaxed text-[#D1D6DE]"
          />

          <div className="border-t border-[#222933] pt-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="pxp-label">Verifikasi Langsung (Search Grounding)</span>
              <button
                type="button"
                disabled={liveLoading}
                className="pxp-btn pxp-btn-win"
                onClick={() => void handleLiveFactCheck()}
              >
                <Globe className="w-3.5 h-3.5" />
                {liveLoading ? 'Mencari & Memverifikasi...' : 'Cek Fakta Live (Search Grounding)'}
              </button>
            </div>

            {liveError && (
              <div className="p-2 bg-[#EF4444]/10 border border-[#EF4444]/40 text-[#FECACA] text-[11px]">
                {liveError}
              </div>
            )}

            {liveResult && (
              <div className="p-2.5 bg-[#090B0E] border border-[#222933] space-y-2">
                <div className="pxp-label text-[#10B981]">Hasil Cek Fakta Live</div>
                <pre className="font-num text-[11px] text-[#ECEEF2] whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto">
                  {liveResult.text || 'Tidak ada teks hasil yang dikembalikan.'}
                </pre>
                {liveResult.sources.length > 0 && (
                  <div className="border-t border-[#222933] pt-2 space-y-1">
                    <div className="pxp-label">Sumber Rujukan ({liveResult.sources.length})</div>
                    <div className="flex flex-wrap gap-1.5">
                      {liveResult.sources.map((src, idx) => (
                        <a
                          key={`${src.url}-${idx}`}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] bg-[#151A22] border border-[#323C4A] text-[#10B981] hover:border-[#10B981] rounded-[2px] max-w-full"
                        >
                          <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                          <span className="truncate max-w-[240px]">{src.title || src.url}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
