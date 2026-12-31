import React, { useState } from 'react';
import { Check, ExternalLink, Plus, Trash2 } from 'lucide-react';
import {
  ResearchSource,
  SourceAccessStatus,
  SourceCategory,
} from '../types/pxp';
import { sanitizeUrl } from '../lib/pxpParser';

interface SourcesViewProps {
  sources: ResearchSource[];
  oneXBetNotes: string;
  onUpdateSource: (id: string, patch: Partial<ResearchSource>) => void;
  onAddSource: (src: Omit<ResearchSource, 'id'>) => void;
  onDeleteSource: (id: string) => void;
  onUpdateOneXBetNotes: (notes: string) => void;
  onMarkAllCheckedToday: () => void;
}

const CATEGORIES: SourceCategory[] = [
  'Odds & Pasaran',
  'Statistik & xG',
  'Form, H2H & Klasemen',
  'Berita Cedera & Susunan Pemain',
];

const ACCESS_OPTIONS: SourceAccessStatus[] = [
  'OK',
  'GEO-BLOCK',
  'PAYWALL',
  'MIRROR/VPN',
  'UNCHECKED',
];

export const SourcesView: React.FC<SourcesViewProps> = ({
  sources,
  oneXBetNotes,
  onUpdateSource,
  onAddSource,
  onDeleteSource,
  onUpdateOneXBetNotes,
  onMarkAllCheckedToday,
}) => {
  const [onlyEnabled, setOnlyEnabled] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCat, setNewCat] = useState<SourceCategory>('Statistik & xG');
  const [newUrl, setNewUrl] = useState('');
  const [newGuide, setNewGuide] = useState('');

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onAddSource({
      name: newName.trim(),
      category: newCat,
      url: sanitizeUrl(newUrl) || 'https://',
      metricsGuide: newGuide.trim() || 'Sumber riset kustom',
      accessStatus: 'UNCHECKED',
      enabled: true,
      priority: 2,
      lastCheckedAt: null,
      notes: '',
      isCustom: true,
    });
    setNewName('');
    setNewUrl('');
    setNewGuide('');
  };

  const statusColor = (st: SourceAccessStatus) => {
    if (st === 'OK') return 'text-[#10B981]';
    if (st === 'GEO-BLOCK' || st === 'MIRROR/VPN') return 'text-[#F59E0B]';
    if (st === 'PAYWALL') return 'text-[#EF4444]';
    return 'text-[#8490A0]';
  };

  return (
    <div className="p-3 space-y-3">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#222933] pb-2">
        <div>
          <h1 className="text-[14px] font-semibold text-[#ECEEF2]">
            Registri Sumber Rujukan Riset Bola
          </h1>
          <div className="text-[11px] text-[#8490A0]">
            Sumber yang dicentang otomatis masuk ke Generator Prompt Riset & Cek Fakta.
          </div>
        </div>
        <div className="flex items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-[11px] text-[#ECEEF2] cursor-pointer">
            <input
              type="checkbox"
              checked={onlyEnabled}
              onChange={(e) => setOnlyEnabled(e.target.checked)}
            />
            Hanya tercentang ({sources.filter((s) => s.enabled).length})
          </label>
          <button type="button" className="pxp-btn" onClick={onMarkAllCheckedToday}>
            <Check className="w-3.5 h-3.5" />
            Tandai Dicek Hari Ini
          </button>
        </div>
      </div>

      {/* Special 1xBet Operational Notes */}
      <div className="pxp-panel p-3 space-y-1.5">
        <div className="pxp-label text-[#F59E0B]">
          Catatan Pembatasan Akses & Aturan 1xBet (Pre-Match vs Live / Settlement)
        </div>
        <textarea
          rows={3}
          value={oneXBetNotes}
          onChange={(e) => onUpdateOneXBetNotes(e.target.value)}
          aria-label="Catatan akses dan aturan 1xBet"
          className="pxp-input w-full text-[11.5px] leading-relaxed"
        />
      </div>

      {/* 4 Structured Categories */}
      <div className="space-y-3">
        {CATEGORIES.map((cat) => {
          const items = sources.filter(
            (s) => s.category === cat && (!onlyEnabled || s.enabled)
          );
          return (
            <div key={cat} className="pxp-panel overflow-x-auto">
              <div className="px-3 py-2 bg-[#151A22] border-b border-[#222933] flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#ECEEF2]">
                  {cat}
                </span>
                <span className="font-num text-[10px] text-[#8490A0]">
                  {items.filter((i) => i.enabled).length}/{items.length} aktif
                </span>
              </div>
              <table className="w-full text-[11.5px] border-collapse">
                <thead>
                  <tr className="border-b border-[#222933] text-[#8490A0] text-[10px] uppercase tracking-[0.05em]">
                    <th className="p-2 text-center w-10">Aktif</th>
                    <th className="p-2 text-left">Sumber</th>
                    <th className="p-2 text-left">Metrik Kunci</th>
                    <th className="p-2 text-left w-32">Akses</th>
                    <th className="p-2 text-left w-28">Dicek</th>
                    <th className="p-2 text-left">Catatan</th>
                    <th className="p-2 w-8" />
                  </tr>
                </thead>
                <tbody>
                  {items.map((src) => {
                    const safeHref = sanitizeUrl(src.url);
                    return (
                      <tr key={src.id} className="border-b border-[#222933] hover:bg-[#19202A]">
                        <td className="p-2 text-center">
                          <input
                            type="checkbox"
                            checked={src.enabled}
                            aria-label={`Aktifkan sumber ${src.name}`}
                            onChange={(e) =>
                              onUpdateSource(src.id, { enabled: e.target.checked })
                            }
                          />
                        </td>
                        <td className="p-2 whitespace-nowrap font-semibold text-[#ECEEF2]">
                          {safeHref ? (
                            <a
                              href={safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 hover:text-[#10B981]"
                            >
                              {src.name}
                              <ExternalLink className="w-3 h-3 text-[#8490A0]" />
                            </a>
                          ) : (
                            src.name
                          )}
                        </td>
                        <td className="p-2 text-[#8490A0] max-w-xs leading-snug">
                          {src.metricsGuide}
                        </td>
                        <td className="p-2">
                          <select
                            aria-label={`Status akses ${src.name}`}
                            value={src.accessStatus}
                            onChange={(e) =>
                              onUpdateSource(src.id, {
                                accessStatus: e.target.value as SourceAccessStatus,
                              })
                            }
                            className={`pxp-input w-full font-num text-[10.5px] ${statusColor(
                              src.accessStatus
                            )}`}
                          >
                            {ACCESS_OPTIONS.map((o) => (
                              <option key={o} value={o}>{o}</option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2 font-num text-[10.5px] text-[#8490A0] whitespace-nowrap">
                          {src.lastCheckedAt ? src.lastCheckedAt.slice(0, 10) : '—'}
                        </td>
                        <td className="p-2">
                          <input
                            value={src.notes}
                            onChange={(e) =>
                              onUpdateSource(src.id, { notes: e.target.value })
                            }
                            placeholder="Catatan akses..."
                            className="pxp-input w-full text-[11px]"
                          />
                        </td>
                        <td className="p-2 text-right">
                          {src.isCustom && (
                            <button
                              type="button"
                              aria-label={`Hapus sumber ${src.name}`}
                              onClick={() => onDeleteSource(src.id)}
                              className="text-[#8490A0] hover:text-[#EF4444]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>

      {/* Add Custom Source */}
      <form onSubmit={handleAdd} className="pxp-panel p-3 space-y-2">
        <div className="pxp-label">Tambah Sumber Rujukan Kustom</div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Nama situs / akun resmi"
            className="pxp-input"
          />
          <select
            value={newCat}
            onChange={(e) => setNewCat(e.target.value as SourceCategory)}
            className="pxp-input"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <input
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            placeholder="https://..."
            className="pxp-input font-num"
          />
          <input
            value={newGuide}
            onChange={(e) => setNewGuide(e.target.value)}
            placeholder="Metrik yang diambil"
            className="pxp-input"
          />
        </div>
        <button type="submit" className="pxp-btn">
          <Plus className="w-3.5 h-3.5" />
          Tambahkan Sumber
        </button>
      </form>
    </div>
  );
};
