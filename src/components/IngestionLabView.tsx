import React, { useEffect, useState } from 'react';
import {
  ClipboardCopy,
  Upload,
  RotateCw,
  ZoomIn,
  ZoomOut,
  Trash2,
  Check,
} from 'lucide-react';
import {
  AbsenceStatus,
  MarketCategory,
  MarketPeriod,
  MarketRecord,
  MatchRecord,
  MatchStatus,
  OddsMode,
  PxpSettings,
  RealStats,
  ResearchSource,
  StagedRow,
  VerificationStatus,
} from '../types/pxp';
import { EMPTY_REAL_STATS, MARKET_CATEGORY_LABELS } from '../lib/pxpConstants';
import { parseIngestionInput } from '../lib/pxpParser';
import { STRICT_OCR_EXTRACTION_PROMPT } from '../lib/pxpPrompts';
import { StatusBadge } from './ui/Primitives';

interface IngestionLabViewProps {
  matches: MatchRecord[];
  markets: MarketRecord[];
  sources: ResearchSource[];
  settings: PxpSettings;
  initialOverrideMatchId?: string | null;
  onCommitStaged: (rows: StagedRow[]) => void;
  onSaveManualMatch: (
    match: MatchRecord,
    reason: string,
    sourceName: string,
    evidenceUrl: string
  ) => void;
  onAddManualMarket: (
    matchId: string,
    payload: {
      category: MarketCategory;
      period: MarketPeriod;
      selection: string;
      line: number | null;
      odds: number;
      mode: OddsMode;
      userProb: number | null;
      verificationStatus: VerificationStatus;
      sourceName: string;
      evidenceUrl: string;
      reason: string;
    }
  ) => void;
  onAddAbsence: (
    matchId: string,
    absence: {
      team: 'HOME' | 'AWAY';
      player: string;
      position: string;
      status: AbsenceStatus;
      reason: string;
      sourceName: string;
      sourceUrl: string;
      verificationStatus: VerificationStatus;
    }
  ) => void;
  onNotify: (type: 'ok' | 'warn' | 'error', message: string) => void;
}

type IngestTab = 'PASTE' | 'OCR' | 'MANUAL';

export const IngestionLabView: React.FC<IngestionLabViewProps> = ({
  matches,
  sources,
  settings,
  initialOverrideMatchId,
  onCommitStaged,
  onSaveManualMatch,
  onAddManualMarket,
  onAddAbsence,
  onNotify,
}) => {
  const [tab, setTab] = useState<IngestTab>(initialOverrideMatchId ? 'MANUAL' : 'PASTE');

  // --- Jalur 1: Quick Paste ---
  const [rawPaste, setRawPaste] = useState('');
  const [defaultLeague, setDefaultLeague] = useState('Premier League');
  const [defaultMode, setDefaultMode] = useState<OddsMode>('PRE_MATCH');
  const [defaultBookmaker, setDefaultBookmaker] = useState('1xBet');
  const [detectedFormat, setDetectedFormat] = useState<string>('');
  const [stagedRows, setStagedRows] = useState<StagedRow[]>([]);
  const [unparsedLines, setUnparsedLines] = useState<string[]>([]);
  const [parseError, setParseError] = useState<string>('');

  // --- Jalur 2: OCR Helper ---
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageMime, setImageMime] = useState<string>('image/png');
  const [imgZoom, setImgZoom] = useState<number>(1);
  const [imgRotate, setImgRotate] = useState<number>(0);
  const [ocrJsonPaste, setOcrJsonPaste] = useState('');
  const [ocrLoading, setOcrLoading] = useState(false);

  // --- Jalur 3: Manual Override ---
  const [selectedMatchId, setSelectedMatchId] = useState<string>(
    initialOverrideMatchId || matches[0]?.id || 'NEW'
  );
  const [mHome, setMHome] = useState('');
  const [mAway, setMAway] = useState('');
  const [mLeague, setMLeague] = useState('');
  const [mCountry, setMCountry] = useState('');
  const [mKickoff, setMKickoff] = useState('');
  const [mStatus, setMStatus] = useState<MatchStatus>(MatchStatus.SCHEDULED);
  const [mVerify, setMVerify] = useState<VerificationStatus>(VerificationStatus.FROM_PASTE);
  const [mNotes, setMNotes] = useState('');
  const [mStats, setMStats] = useState<RealStats>(EMPTY_REAL_STATS());
  const [mReason, setMReason] = useState('');
  const [mSourceName, setMSourceName] = useState('');
  const [mEvidenceUrl, setMEvidenceUrl] = useState('');

  // Manual Market sub-form
  const [mkCat, setMkCat] = useState<MarketCategory>(MarketCategory.ASIAN_HANDICAP);
  const [mkPeriod, setMkPeriod] = useState<MarketPeriod>('FT');
  const [mkSel, setMkSel] = useState('Home');
  const [mkLine, setMkLine] = useState('-0.75');
  const [mkOdds, setMkOdds] = useState('1.92');
  const [mkMode, setMkMode] = useState<OddsMode>('PRE_MATCH');
  const [mkProb, setMkProb] = useState('');
  const [mkStatus, setMkStatus] = useState<VerificationStatus>(VerificationStatus.FROM_PASTE);
  const [mkSrc, setMkSrc] = useState('1xBet');
  const [mkUrl, setMkUrl] = useState('');
  const [mkReason, setMkReason] = useState('');

  // Manual Absence sub-form
  const [abTeam, setAbTeam] = useState<'HOME' | 'AWAY'>('HOME');
  const [abPlayer, setAbPlayer] = useState('');
  const [abPos, setAbPos] = useState('FW');
  const [abStatus, setAbStatus] = useState<AbsenceStatus>(AbsenceStatus.OUT);
  const [abReason, setAbReason] = useState('');
  const [abSrc, setAbSrc] = useState('Situs Resmi Klub');
  const [abUrl, setAbUrl] = useState('');
  const [abVerify, setAbVerify] = useState<VerificationStatus>(VerificationStatus.NEEDS_CHECK);

  useEffect(() => {
    if (initialOverrideMatchId) {
      setTab('MANUAL');
      setSelectedMatchId(initialOverrideMatchId);
    }
  }, [initialOverrideMatchId]);

  useEffect(() => {
    if (selectedMatchId === 'NEW') {
      setMHome('');
      setMAway('');
      setMLeague('');
      setMCountry('');
      setMKickoff('');
      setMStatus(MatchStatus.SCHEDULED);
      setMVerify(VerificationStatus.FROM_PASTE);
      setMNotes('');
      setMStats(EMPTY_REAL_STATS());
      return;
    }
    const existing = matches.find((m) => m.id === selectedMatchId);
    if (!existing) return;
    setMHome(existing.homeTeam);
    setMAway(existing.awayTeam);
    setMLeague(existing.league);
    setMCountry(existing.country);
    setMKickoff(existing.kickoffISO ? existing.kickoffISO.slice(0, 16) : '');
    setMStatus(existing.status);
    setMVerify(existing.verificationStatus);
    setMNotes(existing.notes);
    setMStats({ ...existing.realStats });
    setMSourceName(existing.sourcesUsed[0] ?? '');
  }, [selectedMatchId, matches]);

  const runParse = (inputText: string, origin: 'PASTE' | 'OCR') => {
    const res = parseIngestionInput(inputText, {
      defaultLeague,
      defaultMode,
      defaultBookmaker,
      origin,
      aliases: settings.teamAliases,
      existingMatches: matches,
    });
    setDetectedFormat(res.detectedFormat);
    setStagedRows(res.rows);
    setUnparsedLines(res.unparsedLines);
    setParseError(res.errorMessage ?? '');
    if (res.rows.length > 0) {
      onNotify('ok', `Berhasil mem-parse ${res.rows.length} baris ke Staging (${res.detectedFormat}).`);
    } else if (res.errorMessage) {
      onNotify('error', res.errorMessage);
    } else {
      onNotify('warn', 'Tidak ada baris pasaran yang dikenali. Cek daftar Unparsed Lines.');
    }
  };

  const handleImageFile = (file: File) => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      onNotify('error', 'Format gambar harus PNG, JPG, atau WEBP.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      onNotify('error', 'Ukuran gambar melebihi batas 10 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setImagePreview(String(reader.result));
      setImageMime(file.type);
      setImgZoom(1);
      setImgRotate(0);
    };
    reader.readAsDataURL(file);
  };

  const handleClipboardPaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const f = items[i].getAsFile();
        if (f) handleImageFile(f);
        break;
      }
    }
  };

  const handleDirectGeminiOcr = async () => {
    if (!imagePreview) {
      onNotify('warn', 'Upload screenshot kupon/pasaran terlebih dahulu.');
      return;
    }
    setOcrLoading(true);
    try {
      const base64Data = imagePreview.split(',')[1] ?? '';
      const resp = await fetch('/api/ai/ocr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: base64Data,
          mimeType: imageMime,
          prompt: STRICT_OCR_EXTRACTION_PROMPT,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error || `HTTP ${resp.status}`);
      }
      const textOut = String(data?.text ?? '').trim();
      if (!textOut) throw new Error('Respons OCR server kosong.');
      setOcrJsonPaste(textOut);
      runParse(textOut, 'OCR');
    } catch (err) {
      onNotify(
        'error',
        `OCR Server gagal: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setOcrLoading(false);
    }
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify('ok', `${label} disalin ke clipboard.`);
    } catch {
      onNotify('warn', 'Gagal menyalin otomatis. Salin teks secara manual.');
    }
  };

  const updateStaged = (tempId: string, patch: Partial<StagedRow>) => {
    setStagedRows((prev) =>
      prev.map((r) => (r.tempId === tempId ? { ...r, ...patch } : r))
    );
  };

  const handleCommit = () => {
    const valid = stagedRows.filter(
      (r) => r.selected && r.homeTeam.trim() && r.awayTeam.trim() && r.odds !== null && r.odds > 1
    );
    if (valid.length === 0) {
      onNotify('warn', 'Tidak ada baris valid yang dicentang untuk disimpan.');
      return;
    }
    onCommitStaged(valid);
    setStagedRows((prev) => prev.filter((r) => !valid.includes(r)));
  };

  const parseNullableNum = (v: string): number | null => {
    if (v.trim() === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  const submitManualMatch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mHome.trim() || !mAway.trim()) {
      onNotify('error', 'Nama tim Home dan Away wajib diisi.');
      return;
    }
    if (
      mVerify === VerificationStatus.VERIFIED_REAL &&
      !mSourceName.trim() &&
      !mEvidenceUrl.trim()
    ) {
      onNotify(
        'error',
        'Status [VERIFIED REAL] wajib menyertakan Nama Sumber Rujukan atau URL bukti.'
      );
      return;
    }
    const existing = selectedMatchId !== 'NEW' ? matches.find((m) => m.id === selectedMatchId) : undefined;
    const now = new Date().toISOString();
    const record: MatchRecord = {
      id: existing?.id ?? `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      matchKey: `${(mLeague || 'general').toLowerCase().replace(/[^a-z0-9]+/g, '-')}|${mHome
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')}|${mAway.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      league: mLeague.trim() || 'Unspecified',
      country: mCountry.trim(),
      season: existing?.season ?? '2026/27',
      kickoffISO: mKickoff ? new Date(mKickoff).toISOString() : '',
      status: mStatus,
      homeTeam: mHome.trim(),
      awayTeam: mAway.trim(),
      aliases: existing?.aliases ?? { home: [], away: [] },
      realStats: { ...mStats },
      absences: existing?.absences ?? [],
      claims: existing?.claims ?? [],
      notes: mNotes,
      verificationStatus: mVerify,
      sourcesUsed: mSourceName
        ? Array.from(new Set([...(existing?.sourcesUsed ?? []), mSourceName]))
        : existing?.sourcesUsed ?? [],
      isDemo: existing?.isDemo,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    onSaveManualMatch(record, mReason || 'Manual override laga/statistik', mSourceName, mEvidenceUrl);
    setSelectedMatchId(record.id);
    setMReason('');
  };

  const submitManualMarket = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedMatchId === 'NEW') {
      onNotify('warn', 'Simpan atau pilih pertandingan terlebih dahulu.');
      return;
    }
    const oddsNum = Number(mkOdds);
    if (!Number.isFinite(oddsNum) || oddsNum <= 1) {
      onNotify('error', 'Odds harus angka desimal > 1.00.');
      return;
    }
    if (mkStatus === VerificationStatus.VERIFIED_REAL && !mkSrc.trim() && !mkUrl.trim()) {
      onNotify('error', 'Status [VERIFIED REAL] wajib menyertakan sumber atau URL bukti.');
      return;
    }
    const needsLine = [
      MarketCategory.ASIAN_HANDICAP,
      MarketCategory.OVER_UNDER,
      MarketCategory.TEAM_TOTAL_HOME,
      MarketCategory.TEAM_TOTAL_AWAY,
      MarketCategory.CORNERS_OU,
      MarketCategory.CORNERS_TEAM_HOME,
      MarketCategory.CORNERS_TEAM_AWAY,
      MarketCategory.CORNERS_AH,
      MarketCategory.CARDS_OU,
      MarketCategory.CARDS_AH,
      MarketCategory.BOOKING_POINTS_OU,
    ].includes(mkCat);
    const parsedProb = mkProb.trim() === '' ? null : Number(mkProb) / 100;
    onAddManualMarket(selectedMatchId, {
      category: mkCat,
      period: mkPeriod,
      selection: mkSel.trim(),
      line: needsLine ? parseNullableNum(mkLine) : null,
      odds: oddsNum,
      mode: mkMode,
      userProb: parsedProb && parsedProb > 0 && parsedProb < 1 ? parsedProb : null,
      verificationStatus: mkStatus,
      sourceName: mkSrc.trim(),
      evidenceUrl: mkUrl.trim(),
      reason: mkReason.trim() || 'Input market manual',
    });
    setMkReason('');
  };

  const submitAbsence = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedMatchId === 'NEW') {
      onNotify('warn', 'Pilih pertandingan terlebih dahulu.');
      return;
    }
    if (!abPlayer.trim()) {
      onNotify('error', 'Nama pemain wajib diisi.');
      return;
    }
    if (abVerify === VerificationStatus.VERIFIED_REAL && !abSrc.trim() && !abUrl.trim()) {
      onNotify('error', 'Status [VERIFIED REAL] wajib menyertakan sumber atau URL bukti.');
      return;
    }
    onAddAbsence(selectedMatchId, {
      team: abTeam,
      player: abPlayer.trim(),
      position: abPos.trim(),
      status: abStatus,
      reason: abReason.trim(),
      sourceName: abSrc.trim(),
      sourceUrl: abUrl.trim(),
      verificationStatus: abVerify,
    });
    setAbPlayer('');
    setAbReason('');
  };

  return (
    <div className="p-3 space-y-3">
      {/* Header Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#222933] pb-2">
        <div className="flex items-center gap-1">
          {([
            { id: 'PASTE', label: '1. Quick Paste / Parser' },
            { id: 'OCR', label: '2. Screenshot / OCR Helper' },
            { id: 'MANUAL', label: '3. Manual Override & Audit' },
          ] as Array<{ id: IngestTab; label: string }>).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 text-[11px] font-semibold border rounded-[2px] whitespace-nowrap transition-colors ${
                tab === t.id
                  ? 'bg-[#151A22] border-[#10B981]/60 text-[#10B981]'
                  : 'bg-transparent border-[#222933] text-[#8490A0] hover:text-[#ECEEF2]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="text-[11px] text-[#8490A0]">
          Semua jalur masuk melewati Staging Preview sebelum masuk database.
        </div>
      </div>

      {/* JALUR 1: QUICK PASTE */}
      {tab === 'PASTE' && (
        <div className="pxp-panel p-3 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label htmlFor="ing-league" className="pxp-label block mb-1">
                Default Liga
              </label>
              <input
                id="ing-league"
                value={defaultLeague}
                onChange={(e) => setDefaultLeague(e.target.value)}
                className="pxp-input w-full"
              />
            </div>
            <div>
              <label htmlFor="ing-mode" className="pxp-label block mb-1">
                Mode Odds
              </label>
              <select
                id="ing-mode"
                value={defaultMode}
                onChange={(e) => setDefaultMode(e.target.value as OddsMode)}
                className="pxp-input w-full"
              >
                <option value="PRE_MATCH">PRE_MATCH</option>
                <option value="LIVE">LIVE</option>
              </select>
            </div>
            <div>
              <label htmlFor="ing-bm" className="pxp-label block mb-1">
                Bookmaker
              </label>
              <input
                id="ing-bm"
                value={defaultBookmaker}
                onChange={(e) => setDefaultBookmaker(e.target.value)}
                className="pxp-input w-full"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="ing-textarea" className="pxp-label">
                Tempel Teks 1xBet / TSV / CSV / JSON
              </label>
              <button
                type="button"
                className="text-[10px] text-[#10B981] hover:underline"
                onClick={() =>
                  setRawPaste(`[Premier League]
Arsenal - Liverpool
W1 1.95 X 3.60 W2 3.85
H1(-0.75) 1.92
TO 2.5 1.82
TU 2.5 2.02
BTTS Yes 1.68
Corners Over 9.5 1.90
HT/FT 1/1 2.95`)
                }
              >
                Isi Contoh Format 1xBet
              </button>
            </div>
            <textarea
              id="ing-textarea"
              rows={7}
              value={rawPaste}
              onChange={(e) => setRawPaste(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  runParse(rawPaste, 'PASTE');
                }
              }}
              placeholder="Tempel teks salinan 1xBet, tabel Excel/CSV/TSV, atau blok JSON hasil AI Studio..."
              className="pxp-input w-full font-num text-[11.5px] leading-relaxed"
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-[#8490A0]">
              Mendukung odds desimal (1.85), fraksional (17/20), dan Amerika (-118 / +150). Shortcut: Ctrl+Enter.
            </span>
            <button
              type="button"
              className="pxp-btn pxp-btn-win"
              onClick={() => runParse(rawPaste, 'PASTE')}
            >
              Parse ke Staging Table
            </button>
          </div>
        </div>
      )}

      {/* JALUR 2: OCR HELPER */}
      {tab === 'OCR' && (
        <div
          className="grid grid-cols-1 lg:grid-cols-2 gap-3"
          onPaste={handleClipboardPaste}
        >
          <div className="pxp-panel p-3 space-y-3">
            <div className="flex items-center justify-between">
              <span className="pxp-label">Upload Screenshot Kupon / Pasaran 1xBet</span>
              {imagePreview && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    className="pxp-btn py-0.5 px-1.5"
                    aria-label="Zoom out"
                    onClick={() => setImgZoom((z) => Math.max(0.5, z - 0.25))}
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    className="pxp-btn py-0.5 px-1.5"
                    aria-label="Zoom in"
                    onClick={() => setImgZoom((z) => Math.min(2.5, z + 0.25))}
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    className="pxp-btn py-0.5 px-1.5"
                    aria-label="Putar 90 derajat"
                    onClick={() => setImgRotate((r) => (r + 90) % 360)}
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    className="pxp-btn pxp-btn-danger py-0.5 px-1.5"
                    aria-label="Hapus gambar"
                    onClick={() => setImagePreview(null)}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {!imagePreview ? (
              <label
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) handleImageFile(f);
                }}
                className="flex flex-col items-center justify-center gap-2 border border-dashed border-[#323C4A] bg-[#090B0E] h-52 cursor-pointer hover:border-[#8490A0]"
              >
                <Upload className="w-5 h-5 text-[#8490A0]" />
                <span className="text-[12px] text-[#ECEEF2]">
                  Seret gambar, klik pilih file, atau tekan Ctrl+V
                </span>
                <span className="text-[10.5px] text-[#8490A0]">PNG / JPG / WEBP · maks 10 MB</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImageFile(f);
                    e.target.value = '';
                  }}
                />
              </label>
            ) : (
              <div className="bg-[#090B0E] border border-[#222933] h-64 overflow-auto flex items-center justify-center p-2">
                <img
                  src={imagePreview}
                  alt="Preview kupon 1xBet"
                  className="max-w-none transition-transform duration-150"
                  style={{
                    transform: `scale(${imgZoom}) rotate(${imgRotate}deg)`,
                    maxHeight: '220px',
                  }}
                />
              </div>
            )}

            <div className="border-t border-[#222933] pt-2.5 space-y-2">
              <button
                type="button"
                disabled={ocrLoading || !imagePreview}
                className="pxp-btn pxp-btn-win w-full"
                onClick={() => void handleDirectGeminiOcr()}
              >
                {ocrLoading ? 'Mengekstrak via Server OCR...' : 'Ekstrak Otomatis via Server OCR'}
              </button>
              <div className="text-[10.5px] text-[#8490A0] leading-snug">
                Ekstraksi dijalankan di sisi server menggunakan prompt anti-halusinasi ketat, lalu otomatis masuk ke Staging Table.
              </div>
            </div>
          </div>

          <div className="pxp-panel p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="pxp-label">Strict OCR Extraction Prompt (Zero-API Mode)</span>
              <button
                type="button"
                className="pxp-btn py-1 px-2"
                onClick={() => void copyText(STRICT_OCR_EXTRACTION_PROMPT, 'Prompt OCR Ketat')}
              >
                <ClipboardCopy className="w-3 h-3" />
                Copy Prompt
              </button>
            </div>
            <pre className="p-2 bg-[#090B0E] border border-[#222933] text-[10.5px] font-num text-[#8490A0] max-h-40 overflow-y-auto whitespace-pre-wrap leading-relaxed">
              {STRICT_OCR_EXTRACTION_PROMPT}
            </pre>
            <div>
              <label htmlFor="ocr-json-out" className="pxp-label block mb-1">
                Tempel JSON Output OCR dari AI Studio
              </label>
              <textarea
                id="ocr-json-out"
                rows={4}
                value={ocrJsonPaste}
                onChange={(e) => setOcrJsonPaste(e.target.value)}
                placeholder='{"bookmaker":"1xBet","mode":"PRE_MATCH","selections":[...]}'
                className="pxp-input w-full font-num text-[11px]"
              />
            </div>
            <button
              type="button"
              className="pxp-btn pxp-btn-win w-full"
              onClick={() => runParse(ocrJsonPaste, 'OCR')}
            >
              Parse JSON OCR ke Staging Table
            </button>
          </div>
        </div>
      )}

      {/* JALUR 3: MANUAL OVERRIDE */}
      {tab === 'MANUAL' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          <form onSubmit={submitManualMatch} className="pxp-panel p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#222933] pb-2">
              <span className="pxp-label">Edit / Tambah Pertandingan & Statistik Real</span>
              <select
                aria-label="Pilih pertandingan untuk override"
                value={selectedMatchId}
                onChange={(e) => setSelectedMatchId(e.target.value)}
                className="pxp-input max-w-[240px]"
              >
                <option value="NEW">+ Laga Baru</option>
                {matches.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.homeTeam} vs {m.awayTeam}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="pxp-label block mb-1">Tim Home</label>
                <input value={mHome} onChange={(e) => setMHome(e.target.value)} className="pxp-input w-full" />
              </div>
              <div>
                <label className="pxp-label block mb-1">Tim Away</label>
                <input value={mAway} onChange={(e) => setMAway(e.target.value)} className="pxp-input w-full" />
              </div>
              <div>
                <label className="pxp-label block mb-1">Liga</label>
                <input value={mLeague} onChange={(e) => setMLeague(e.target.value)} className="pxp-input w-full" />
              </div>
              <div>
                <label className="pxp-label block mb-1">Kickoff (Lokal)</label>
                <input
                  type="datetime-local"
                  value={mKickoff}
                  onChange={(e) => setMKickoff(e.target.value)}
                  className="pxp-input w-full font-num"
                />
              </div>
              <div>
                <label className="pxp-label block mb-1">Status Laga</label>
                <select
                  value={mStatus}
                  onChange={(e) => setMStatus(e.target.value as MatchStatus)}
                  className="pxp-input w-full"
                >
                  {Object.values(MatchStatus).map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="pxp-label block mb-1">Status Verifikasi</label>
                <select
                  value={mVerify}
                  onChange={(e) => setMVerify(e.target.value as VerificationStatus)}
                  className="pxp-input w-full"
                >
                  {Object.values(VerificationStatus).map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="border-t border-[#222933] pt-2">
              <div className="pxp-label mb-1.5">Statistik Real (Kosongkan = null, bukan 0)</div>
              <div className="grid grid-cols-4 gap-2 font-num">
                {([
                  ['htHome', 'HT Home'],
                  ['htAway', 'HT Away'],
                  ['ftHome', 'FT Home'],
                  ['ftAway', 'FT Away'],
                  ['xgHome', 'xG Home'],
                  ['xgAway', 'xG Away'],
                  ['cornersFtHome', 'Crn FT H'],
                  ['cornersFtAway', 'Crn FT A'],
                  ['cornersHtHome', 'Crn HT H'],
                  ['cornersHtAway', 'Crn HT A'],
                  ['yellowHome', 'Kuning H'],
                  ['yellowAway', 'Kuning A'],
                  ['redHome', 'Merah H'],
                  ['redAway', 'Merah A'],
                  ['bookingPtsHome', 'BP Home'],
                  ['bookingPtsAway', 'BP Away'],
                ] as Array<[keyof RealStats, string]>).map(([field, label]) => (
                  <div key={field}>
                    <label className="block text-[9.5px] text-[#8490A0] mb-0.5">{label}</label>
                    <input
                      type="number"
                      step={field.startsWith('xg') ? '0.01' : '1'}
                      value={mStats[field] ?? ''}
                      onChange={(e) =>
                        setMStats((prev) => ({
                          ...prev,
                          [field]: parseNullableNum(e.target.value),
                        }))
                      }
                      placeholder="—"
                      className="pxp-input w-full text-right font-num"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="pxp-label block mb-1">Sumber Rujukan</label>
                <select
                  value={mSourceName}
                  onChange={(e) => setMSourceName(e.target.value)}
                  className="pxp-input w-full"
                >
                  <option value="">— Pilih sumber —</option>
                  {sources.map((s) => (
                    <option key={s.id} value={s.name}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="pxp-label block mb-1">URL Bukti</label>
                <input
                  value={mEvidenceUrl}
                  onChange={(e) => setMEvidenceUrl(e.target.value)}
                  placeholder="https://..."
                  className="pxp-input w-full font-num"
                />
              </div>
            </div>

            <div>
              <label className="pxp-label block mb-1">Catatan Audit / Alasan Override</label>
              <input
                value={mReason}
                onChange={(e) => setMReason(e.target.value)}
                placeholder="mis. Update skor FT terkonfirmasi via Flashscore"
                className="pxp-input w-full"
              />
            </div>

            <button type="submit" className="pxp-btn pxp-btn-win w-full">
              Simpan Perubahan Laga + Catat Audit Log
            </button>
          </form>

          <div className="space-y-3">
            {/* Manual Market Add */}
            <form onSubmit={submitManualMarket} className="pxp-panel p-3 space-y-2.5">
              <div className="pxp-label border-b border-[#222933] pb-1.5">
                Tambah / Override Market Odds
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="pxp-label block mb-0.5">Kategori Market</label>
                  <select
                    value={mkCat}
                    onChange={(e) => setMkCat(e.target.value as MarketCategory)}
                    className="pxp-input w-full"
                  >
                    {Object.entries(MARKET_CATEGORY_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>{lbl}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="pxp-label block mb-0.5">Periode</label>
                  <select
                    value={mkPeriod}
                    onChange={(e) => setMkPeriod(e.target.value as MarketPeriod)}
                    className="pxp-input w-full"
                  >
                    <option value="FT">FT</option>
                    <option value="HT">HT</option>
                  </select>
                </div>
                <div>
                  <label className="pxp-label block mb-0.5">Selection</label>
                  <input value={mkSel} onChange={(e) => setMkSel(e.target.value)} className="pxp-input w-full" />
                </div>
                <div>
                  <label className="pxp-label block mb-0.5">Line</label>
                  <input
                    type="number"
                    step="0.25"
                    value={mkLine}
                    onChange={(e) => setMkLine(e.target.value)}
                    placeholder="— "
                    className="pxp-input w-full font-num"
                  />
                </div>
                <div>
                  <label className="pxp-label block mb-0.5">Odds (Dec)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="1.01"
                    value={mkOdds}
                    onChange={(e) => setMkOdds(e.target.value)}
                    className="pxp-input w-full font-num"
                  />
                </div>
                <div>
                  <label className="pxp-label block mb-0.5">Mode</label>
                  <select
                    value={mkMode}
                    onChange={(e) => setMkMode(e.target.value as OddsMode)}
                    className="pxp-input w-full"
                  >
                    <option value="PRE_MATCH">PRE_MATCH</option>
                    <option value="LIVE">LIVE</option>
                  </select>
                </div>
                <div>
                  <label className="pxp-label block mb-0.5">User Prob (%)</label>
                  <input
                    type="number"
                    step="0.5"
                    value={mkProb}
                    onChange={(e) => setMkProb(e.target.value)}
                    placeholder="opsional"
                    className="pxp-input w-full font-num"
                  />
                </div>
                <div>
                  <label className="pxp-label block mb-0.5">Status</label>
                  <select
                    value={mkStatus}
                    onChange={(e) => setMkStatus(e.target.value as VerificationStatus)}
                    className="pxp-input w-full"
                  >
                    {Object.values(VerificationStatus).map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={mkSrc}
                  onChange={(e) => setMkSrc(e.target.value)}
                  placeholder="Sumber (mis. 1xBet)"
                  className="pxp-input w-full"
                />
                <input
                  value={mkUrl}
                  onChange={(e) => setMkUrl(e.target.value)}
                  placeholder="URL bukti (opsional)"
                  className="pxp-input w-full font-num"
                />
              </div>
              <button type="submit" className="pxp-btn pxp-btn-win w-full">
                Simpan Market ke Laga Terpilih
              </button>
            </form>

            {/* Manual Absence Add */}
            <form onSubmit={submitAbsence} className="pxp-panel p-3 space-y-2.5">
              <div className="pxp-label border-b border-[#222933] pb-1.5">
                Tambah Absensi / Cedera / Suspensi Pemain
              </div>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={abTeam}
                  onChange={(e) => setAbTeam(e.target.value as 'HOME' | 'AWAY')}
                  className="pxp-input"
                >
                  <option value="HOME">HOME</option>
                  <option value="AWAY">AWAY</option>
                </select>
                <input
                  value={abPlayer}
                  onChange={(e) => setAbPlayer(e.target.value)}
                  placeholder="Nama Pemain"
                  className="pxp-input col-span-2"
                />
                <input
                  value={abPos}
                  onChange={(e) => setAbPos(e.target.value)}
                  placeholder="Posisi (FW/MF/DF)"
                  className="pxp-input"
                />
                <select
                  value={abStatus}
                  onChange={(e) => setAbStatus(e.target.value as AbsenceStatus)}
                  className="pxp-input"
                >
                  {Object.values(AbsenceStatus).map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <select
                  value={abVerify}
                  onChange={(e) => setAbVerify(e.target.value as VerificationStatus)}
                  className="pxp-input"
                >
                  {Object.values(VerificationStatus).map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <input
                value={abReason}
                onChange={(e) => setAbReason(e.target.value)}
                placeholder="Alasan cedera / akumulasi kartu"
                className="pxp-input w-full"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={abSrc}
                  onChange={(e) => setAbSrc(e.target.value)}
                  placeholder="Sumber"
                  className="pxp-input"
                />
                <input
                  value={abUrl}
                  onChange={(e) => setAbUrl(e.target.value)}
                  placeholder="URL bukti"
                  className="pxp-input font-num"
                />
              </div>
              <button type="submit" className="pxp-btn w-full">
                Catat Absensi Pemain
              </button>
            </form>
          </div>
        </div>
      )}

      {/* STAGING PREVIEW TABLE (Shared for Jalur 1 & 2) */}
      {(tab === 'PASTE' || tab === 'OCR') && (stagedRows.length > 0 || unparsedLines.length > 0 || parseError) && (
        <div className="pxp-panel p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="pxp-label">Staging Preview Table ({stagedRows.length} baris)</span>
              {detectedFormat && (
                <span className="font-num text-[10px] text-[#10B981]">
                  FORMAT: {detectedFormat}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="pxp-btn"
                onClick={() => {
                  setStagedRows([]);
                  setUnparsedLines([]);
                  setParseError('');
                }}
              >
                Bersihkan Staging
              </button>
              <button
                type="button"
                disabled={stagedRows.filter((r) => r.selected).length === 0}
                className="pxp-btn pxp-btn-win"
                onClick={handleCommit}
              >
                <Check className="w-3.5 h-3.5" />
                Commit Baris Tercentang ({stagedRows.filter((r) => r.selected).length})
              </button>
            </div>
          </div>

          {parseError && (
            <div className="p-2 bg-[#EF4444]/10 border border-[#EF4444]/40 text-[#FECACA] text-[11px]">
              {parseError}
            </div>
          )}

          {stagedRows.length > 0 && (
            <div className="border border-[#222933] overflow-x-auto">
              <table className="w-full text-[11px] border-collapse">
                <thead>
                  <tr className="bg-[#151A22] border-b border-[#222933] text-[#8490A0] text-[10px] uppercase">
                    <th className="p-1.5 text-center">Simpan</th>
                    <th className="p-1.5 text-left">Liga</th>
                    <th className="p-1.5 text-left">Home</th>
                    <th className="p-1.5 text-left">Away</th>
                    <th className="p-1.5 text-left">Market</th>
                    <th className="p-1.5 text-left">Pick</th>
                    <th className="p-1.5 text-right">Line</th>
                    <th className="p-1.5 text-right">Odds</th>
                    <th className="p-1.5 text-left">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {stagedRows.map((row) => (
                    <tr key={row.tempId} className="border-b border-[#222933] hover:bg-[#11151B]">
                      <td className="p-1.5 text-center">
                        <input
                          type="checkbox"
                          checked={row.selected}
                          onChange={(e) => updateStaged(row.tempId, { selected: e.target.checked })}
                        />
                      </td>
                      <td className="p-1">
                        <input
                          value={row.league}
                          onChange={(e) => updateStaged(row.tempId, { league: e.target.value })}
                          className="pxp-input py-0.5 px-1 w-28 text-[11px]"
                        />
                      </td>
                      <td className="p-1">
                        <input
                          value={row.homeTeam}
                          onChange={(e) => updateStaged(row.tempId, { homeTeam: e.target.value })}
                          className="pxp-input py-0.5 px-1 w-28 text-[11px]"
                        />
                      </td>
                      <td className="p-1">
                        <input
                          value={row.awayTeam}
                          onChange={(e) => updateStaged(row.tempId, { awayTeam: e.target.value })}
                          className="pxp-input py-0.5 px-1 w-28 text-[11px]"
                        />
                      </td>
                      <td className="p-1">
                        <select
                          value={row.category}
                          onChange={(e) =>
                            updateStaged(row.tempId, { category: e.target.value as MarketCategory })
                          }
                          className="pxp-input py-0.5 px-1 text-[11px]"
                        >
                          {Object.entries(MARKET_CATEGORY_LABELS).map(([k, lbl]) => (
                            <option key={k} value={k}>{lbl}</option>
                          ))}
                        </select>
                      </td>
                      <td className="p-1">
                        <input
                          value={row.selection}
                          onChange={(e) => updateStaged(row.tempId, { selection: e.target.value })}
                          className="pxp-input py-0.5 px-1 w-20 text-[11px]"
                        />
                      </td>
                      <td className="p-1 text-right">
                        <input
                          type="number"
                          step="0.25"
                          value={row.line ?? ''}
                          onChange={(e) =>
                            updateStaged(row.tempId, { line: parseNullableNum(e.target.value) })
                          }
                          placeholder="—"
                          className="pxp-input py-0.5 px-1 w-[68px] text-right font-num text-[11px]"
                        />
                      </td>
                      <td className="p-1 text-right">
                        <input
                          type="number"
                          step="0.01"
                          value={row.odds ?? ''}
                          onChange={(e) =>
                            updateStaged(row.tempId, { odds: parseNullableNum(e.target.value) })
                          }
                          placeholder="NULL"
                          className="pxp-input py-0.5 px-1 w-16 text-right font-num text-[11px]"
                        />
                        {row.oddsFormatOriginal !== 'DEC' && (
                          <div className="text-[9px] text-[#F59E0B] font-num">
                            {row.oddsFormatOriginal}
                          </div>
                        )}
                      </td>
                      <td className="p-1.5">
                        <StatusBadge status={row.verificationStatus} compact />
                        {row.matchIdExisting && (
                          <span className="ml-1 text-[9.5px] font-num text-[#10B981]">MERGE</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {unparsedLines.length > 0 && (
            <div className="p-2.5 bg-[#F59E0B]/10 border border-[#F59E0B]/40 space-y-1">
              <div className="pxp-label text-[#F59E0B]">
                Unparsed Lines ({unparsedLines.length}) — Tidak Ada Data yang Dibuang Diam-Diam
              </div>
              <pre className="font-num text-[11px] text-[#FDE68A] whitespace-pre-wrap">
                {unparsedLines.join('\n')}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
