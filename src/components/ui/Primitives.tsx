import React, { useEffect, useState } from 'react';
import { X, Upload, Download, AlertTriangle, CheckCircle2 } from 'lucide-react';
import {
  ClaimStatus,
  PxpState,
  SettlementOutcome,
  VerificationStatus,
} from '../../types/pxp';
import {
  buildExportEnvelope,
  formatBytes,
  getStorageUsageBytes,
  ImportValidationResult,
  validateImportPayload,
} from '../../lib/pxpStorage';

export const StatusBadge: React.FC<{ status: VerificationStatus; compact?: boolean }> = ({
  status,
  compact = false,
}) => {
  const cfg =
    status === VerificationStatus.VERIFIED_REAL
      ? {
          code: compact ? 'V' : 'VERIFIED REAL',
          color: 'text-[#10B981] bg-[#10B981]/12 border-[#10B981]/35',
        }
      : status === VerificationStatus.FROM_PASTE
        ? {
            code: compact ? 'P' : 'FROM PASTE/1XBET',
            color: 'text-[#F59E0B] bg-[#F59E0B]/12 border-[#F59E0B]/35',
          }
        : {
            code: compact ? '?' : 'NEEDS SEARCH CHECK',
            color: 'text-[#EF4444] bg-[#EF4444]/12 border-[#EF4444]/40',
          };

  return (
    <span
      title={status}
      className={`inline-flex items-center px-1.5 py-[1px] text-[10px] font-semibold tracking-[0.04em] border rounded-[2px] whitespace-nowrap shrink-0 font-num ${cfg.color}`}
    >
      [{cfg.code}]
    </span>
  );
};

export const ClaimBadge: React.FC<{ status: ClaimStatus }> = ({ status }) => {
  const cls =
    status === ClaimStatus.VERIFIED_REAL
      ? 'text-[#10B981] bg-[#10B981]/12 border-[#10B981]/35'
      : status === ClaimStatus.PARTIAL
        ? 'text-[#F59E0B] bg-[#F59E0B]/12 border-[#F59E0B]/35'
        : 'text-[#EF4444] bg-[#EF4444]/12 border-[#EF4444]/40';
  return (
    <span
      className={`inline-flex items-center px-1.5 py-[1px] text-[10px] font-semibold tracking-[0.04em] border rounded-[2px] whitespace-nowrap shrink-0 font-num ${cls}`}
    >
      [{status}]
    </span>
  );
};

export const OutcomeBadge: React.FC<{ outcome: SettlementOutcome }> = ({ outcome }) => {
  const map: Record<SettlementOutcome, { label: string; cls: string }> = {
    [SettlementOutcome.WIN]: {
      label: 'WIN',
      cls: 'text-[#10B981] bg-[#10B981]/12 border-[#10B981]/35',
    },
    [SettlementOutcome.HALF_WIN]: {
      label: 'HW',
      cls: 'text-[#F59E0B] bg-[#F59E0B]/12 border-[#F59E0B]/35',
    },
    [SettlementOutcome.PUSH]: {
      label: 'PUSH',
      cls: 'text-[#F59E0B] bg-[#F59E0B]/10 border-[#F59E0B]/30',
    },
    [SettlementOutcome.HALF_LOSE]: {
      label: 'HL',
      cls: 'text-[#F59E0B] bg-[#F59E0B]/12 border-[#F59E0B]/35',
    },
    [SettlementOutcome.LOSE]: {
      label: 'LOSE',
      cls: 'text-[#EF4444] bg-[#EF4444]/12 border-[#EF4444]/40',
    },
    [SettlementOutcome.PENDING]: {
      label: 'PEND',
      cls: 'text-[#8490A0] bg-[#151A22] border-[#323C4A]',
    },
  };
  const item = map[outcome];
  return (
    <span
      className={`inline-flex items-center px-1.5 py-[1px] text-[10px] font-semibold border rounded-[2px] whitespace-nowrap shrink-0 font-num ${item.cls}`}
    >
      {item.label}
    </span>
  );
};

export const SparklineSvg: React.FC<{ values: number[]; width?: number; height?: number }> = ({
  values,
  width = 56,
  height = 18,
}) => {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * (width - 2) + 1;
      const y = height - 2 - ((v - min) / span) * (height - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const last = values[values.length - 1];
  const first = values[0];
  const stroke = last < first ? '#10B981' : last > first ? '#F59E0B' : '#8490A0';
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="inline-block align-middle">
      <polyline fill="none" stroke={stroke} strokeWidth="1.25" points={pts} />
    </svg>
  );
};

export const EdgeBarSvg: React.FC<{ edge: number | null }> = ({ edge }) => {
  if (edge === null || !Number.isFinite(edge)) {
    return <span className="font-num text-[#8490A0]">—</span>;
  }
  const clamped = Math.max(-20, Math.min(20, edge));
  const pct = (Math.abs(clamped) / 20) * 50;
  const isPos = edge >= 0;
  return (
    <div className="inline-flex items-center gap-1.5">
      <div className="relative w-12 h-2 bg-[#090B0E] border border-[#222933] overflow-hidden">
        <div className="absolute left-1/2 top-0 bottom-0 w-px bg-[#323C4A]" />
        <div
          className="absolute top-0 bottom-0"
          style={{
            left: isPos ? '50%' : `${50 - pct}%`,
            width: `${pct}%`,
            backgroundColor: isPos ? '#10B981' : '#EF4444',
          }}
        />
      </div>
      <span
        className={`font-num text-[11px] w-12 text-right ${
          isPos ? 'text-[#10B981]' : 'text-[#EF4444]'
        }`}
      >
        {isPos ? '+' : ''}
        {edge.toFixed(1)}%
      </span>
    </div>
  );
};

export const Modal: React.FC<{
  open: boolean;
  title: string;
  onClose: () => void;
  maxWidthClass?: string;
  children: React.ReactNode;
}> = ({ open, title, onClose, maxWidthClass = 'max-w-xl', children }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`w-full ${maxWidthClass} bg-[#121217] border border-[#353543] rounded-xl overflow-hidden flex flex-col max-h-[90vh]`}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#25252F] bg-[#18181F]">
          <h2 className="font-display text-[13px] font-bold tracking-[0.04em] uppercase text-white">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Tutup ${title}`}
            className="text-[#8490A0] hover:text-[#ECEEF2] p-0.5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
};

export interface ToastItem {
  id: string;
  type: 'ok' | 'warn' | 'error';
  message: string;
}

export const ToastStack: React.FC<{
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed top-16 right-4 z-[60] flex flex-col gap-2 max-w-sm">
      {toasts.map((t) => {
        const cls =
          t.type === 'ok'
            ? 'border-[#10B981]/60 text-white'
            : t.type === 'warn'
              ? 'border-[#F59E0B]/60 text-white'
              : 'border-[#EF4444]/70 text-[#FECACA]';
        const tag = t.type === 'ok' ? 'OK' : t.type === 'warn' ? 'WARN' : 'ERR';
        const tagClr =
          t.type === 'ok'
            ? 'text-[#10B981]'
            : t.type === 'warn'
              ? 'text-[#F59E0B]'
              : 'text-[#EF4444]';
        return (
          <div
            key={t.id}
            className={`flex items-start gap-2 px-3 py-2.5 bg-[#121217] border rounded-lg text-[12px] shadow-xl ${cls}`}
          >
            <span className={`font-num text-[10px] font-bold mt-[1px] shrink-0 ${tagClr}`}>
              [{tag}]
            </span>
            <span className="flex-1 leading-snug">{t.message}</span>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Tutup notifikasi"
              className="text-[#8490A0] hover:text-[#ECEEF2] shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};

export const ConfirmResetModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
}> = ({ open, onClose, onConfirm }) => {
  const [typed, setTyped] = useState('');
  useEffect(() => {
    if (!open) setTyped('');
  }, [open]);

  return (
    <Modal open={open} title="Reset Database Lokal" onClose={onClose} maxWidthClass="max-w-md">
      <div className="space-y-3 text-[12px]">
        <div className="flex items-start gap-2 p-2.5 bg-[#EF4444]/10 border border-[#EF4444]/40 text-[#FECACA]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#EF4444]" />
          <p className="leading-snug">
            Tindakan ini akan menghapus seluruh pertandingan, pasaran, tiket parlay, dan audit log di
            browser ini. Export JSON terlebih dahulu bila data masih diperlukan.
          </p>
        </div>
        <div>
          <label htmlFor="pxp-reset-confirm" className="block pxp-label mb-1">
            Ketik RESET untuk konfirmasi
          </label>
          <input
            id="pxp-reset-confirm"
            type="text"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="RESET"
            className="pxp-input w-full font-num"
          />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="pxp-btn" onClick={onClose}>
            Batal
          </button>
          <button
            type="button"
            className="pxp-btn pxp-btn-danger"
            disabled={typed.trim() !== 'RESET'}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            Hapus Semua Data
          </button>
        </div>
      </div>
    </Modal>
  );
};

export const ExportImportModal: React.FC<{
  open: boolean;
  onClose: () => void;
  state: PxpState;
  onImport: (incoming: PxpState, mode: 'MERGE' | 'REPLACE') => void;
  onNotify: (type: 'ok' | 'warn' | 'error', message: string) => void;
}> = ({ open, onClose, state, onImport, onNotify }) => {
  const [validation, setValidation] = useState<ImportValidationResult | null>(null);
  const [importMode, setImportMode] = useState<'MERGE' | 'REPLACE'>('MERGE');
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => {
    if (!open) setValidation(null);
  }, [open]);

  const usage = getStorageUsageBytes();

  const downloadFile = (content: string, filename: string, mime = 'application/json') => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportFull = () => {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    const payload = buildExportEnvelope(state);
    downloadFile(payload, `pxp-backup-${stamp}.json`);
    onNotify('ok', `Backup JSON diekspor (${formatBytes(new Blob([payload]).size)}).`);
  };

  const handleFile = async (file: File) => {
    const text = await file.text();
    const res = validateImportPayload(text, state);
    setValidation(res);
  };

  return (
    <Modal open={open} title="Export / Import Data JSON" onClose={onClose} maxWidthClass="max-w-lg">
      <div className="space-y-4 text-[12px]">
        <div className="p-3 bg-[#090B0E] border border-[#222933] flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="pxp-label">Penggunaan Penyimpanan Lokal</div>
            <div className="font-num text-[13px] text-[#ECEEF2] mt-0.5">
              {formatBytes(usage.usedBytes)} / {formatBytes(usage.limitBytes)}
            </div>
            <div className="text-[11px] text-[#8490A0] font-num">
              {state.matches.length} laga · {state.markets.length} market · {state.tickets.length} tiket
            </div>
          </div>
          <button type="button" className="pxp-btn pxp-btn-win" onClick={handleExportFull}>
            <Download className="w-3.5 h-3.5" />
            Export Full JSON
          </button>
        </div>

        <div className="space-y-2">
          <div className="pxp-label">Import File Backup JSON</div>
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void handleFile(f);
            }}
            className={`flex flex-col items-center justify-center gap-1.5 border border-dashed rounded-[2px] p-5 cursor-pointer transition-colors ${
              dragOver
                ? 'border-[#10B981] bg-[#10B981]/10'
                : 'border-[#323C4A] bg-[#090B0E] hover:border-[#8490A0]'
            }`}
          >
            <Upload className="w-4 h-4 text-[#8490A0]" />
            <span className="text-[12px] text-[#ECEEF2]">
              Seret file .json ke sini atau klik untuk memilih
            </span>
            <span className="text-[11px] text-[#8490A0]">
              Backup otomatis dibuat sebelum Replace All
            </span>
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {validation && !validation.ok && (
          <div className="p-2.5 bg-[#EF4444]/10 border border-[#EF4444]/40 text-[#FECACA] text-[12px]">
            {validation.error}
          </div>
        )}

        {validation && validation.ok && validation.diff && validation.incomingState && (
          <div className="p-3 bg-[#090B0E] border border-[#323C4A] space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[#10B981] font-semibold text-[11px]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Validasi JSON Lolos
              </span>
              {validation.checksumMatch !== undefined && (
                <span
                  className={`font-num text-[10px] ${
                    validation.checksumMatch ? 'text-[#10B981]' : 'text-[#F59E0B]'
                  }`}
                >
                  CHECKSUM: {validation.checksumMatch ? 'MATCH' : 'MODIFIED'}
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2 font-num text-[11px]">
              <div className="p-2 bg-[#11151B] border border-[#222933]">
                <div className="text-[#8490A0] text-[10px]">LAGA</div>
                <div>+{validation.diff.matchesNew} baru / {validation.diff.matchesDup} ada</div>
              </div>
              <div className="p-2 bg-[#11151B] border border-[#222933]">
                <div className="text-[#8490A0] text-[10px]">MARKET</div>
                <div>+{validation.diff.marketsNew} baru / {validation.diff.marketsDup} ada</div>
              </div>
              <div className="p-2 bg-[#11151B] border border-[#222933]">
                <div className="text-[#8490A0] text-[10px]">TIKET</div>
                <div>+{validation.diff.ticketsNew} baru / {validation.diff.ticketsDup} ada</div>
              </div>
            </div>

            <div className="flex items-center gap-4">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="pxp-import-mode"
                  checked={importMode === 'MERGE'}
                  onChange={() => setImportMode('MERGE')}
                />
                <span>Merge (tambah yang baru saja)</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="pxp-import-mode"
                  checked={importMode === 'REPLACE'}
                  onChange={() => setImportMode('REPLACE')}
                />
                <span className="text-[#F59E0B]">Replace All</span>
              </label>
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" className="pxp-btn" onClick={() => setValidation(null)}>
                Batal
              </button>
              <button
                type="button"
                className="pxp-btn pxp-btn-win"
                onClick={() => {
                  onImport(validation.incomingState!, importMode);
                  onClose();
                }}
              >
                Terapkan Import ({importMode})
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
