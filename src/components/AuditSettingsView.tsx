import React, { useMemo, useState } from 'react';
import { Trash2, Plus, Database } from 'lucide-react';
import { AuditEntry, PxpSettings } from '../types/pxp';
import { formatBytes, getStorageUsageBytes } from '../lib/pxpStorage';

interface AuditSettingsViewProps {
  auditLog: AuditEntry[];
  settings: PxpSettings;
  onUpdateSettings: (patch: Partial<PxpSettings>) => void;
  onOpenExportImport: () => void;
  onOpenReset: () => void;
}

export const AuditSettingsView: React.FC<AuditSettingsViewProps> = ({
  auditLog,
  settings,
  onUpdateSettings,
  onOpenExportImport,
  onOpenReset,
}) => {
  const [entityFilter, setEntityFilter] = useState<string>('ALL');
  const [aliasKey, setAliasKey] = useState('');
  const [aliasVal, setAliasVal] = useState('');

  const usage = getStorageUsageBytes();
  const filteredLog = useMemo(
    () =>
      auditLog.filter((a) => entityFilter === 'ALL' || a.entityType === entityFilter),
    [auditLog, entityFilter]
  );

  const addAlias = () => {
    if (!aliasKey.trim() || !aliasVal.trim()) return;
    onUpdateSettings({
      teamAliases: {
        ...settings.teamAliases,
        [aliasKey.trim().toLowerCase()]: aliasVal.trim(),
      },
    });
    setAliasKey('');
    setAliasVal('');
  };

  const removeAlias = (k: string) => {
    const next = { ...settings.teamAliases };
    delete next[k];
    onUpdateSettings({ teamAliases: next });
  };

  return (
    <div className="p-3 space-y-3">
      {/* Settings Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="pxp-panel p-3 space-y-3">
          <div className="pxp-label border-b border-[#222933] pb-1.5">
            Parameter Bankroll, Kelly & Booking Points
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <div>
              <label className="pxp-label block mb-1">Bankroll (IDR)</label>
              <input
                type="number"
                step="50000"
                value={settings.bankrollIDR}
                onChange={(e) => onUpdateSettings({ bankrollIDR: Number(e.target.value) || 0 })}
                className="pxp-input w-full font-num text-right"
              />
            </div>
            <div>
              <label className="pxp-label block mb-1">1 Unit (IDR)</label>
              <input
                type="number"
                step="10000"
                value={settings.unitSizeIDR}
                onChange={(e) => onUpdateSettings({ unitSizeIDR: Number(e.target.value) || 0 })}
                className="pxp-input w-full font-num text-right"
              />
            </div>
            <div>
              <label className="pxp-label block mb-1">Fraksi Kelly</label>
              <input
                type="number"
                step="0.05"
                min="0.05"
                max="1"
                value={settings.kellyFraction}
                onChange={(e) => onUpdateSettings({ kellyFraction: Number(e.target.value) || 0.25 })}
                className="pxp-input w-full font-num text-right"
              />
            </div>
            <div>
              <label className="pxp-label block mb-1">Max Stake (%)</label>
              <input
                type="number"
                step="0.5"
                value={settings.maxStakePct}
                onChange={(e) => onUpdateSettings({ maxStakePct: Number(e.target.value) || 5 })}
                className="pxp-input w-full font-num text-right"
              />
            </div>
            <div>
              <label className="pxp-label block mb-1">Drift Alert (%)</label>
              <input
                type="number"
                step="1"
                value={settings.oddsDriftWarnPct}
                onChange={(e) => onUpdateSettings({ oddsDriftWarnPct: Number(e.target.value) || 8 })}
                className="pxp-input w-full font-num text-right"
              />
            </div>
            <div>
              <label className="pxp-label block mb-1">Kartu Kuning (pts)</label>
              <input
                type="number"
                value={settings.bookingRules.yellow}
                onChange={(e) =>
                  onUpdateSettings({
                    bookingRules: {
                      ...settings.bookingRules,
                      yellow: Number(e.target.value) || 10,
                    },
                  })
                }
                className="pxp-input w-full font-num text-right"
              />
            </div>
            <div>
              <label className="pxp-label block mb-1">Merah Langsung (pts)</label>
              <input
                type="number"
                value={settings.bookingRules.directRed}
                onChange={(e) =>
                  onUpdateSettings({
                    bookingRules: {
                      ...settings.bookingRules,
                      directRed: Number(e.target.value) || 25,
                    },
                  })
                }
                className="pxp-input w-full font-num text-right"
              />
            </div>
            <div>
              <label className="pxp-label block mb-1">Maks 2K→M (pts)</label>
              <input
                type="number"
                value={settings.bookingRules.secondYellowMax}
                onChange={(e) =>
                  onUpdateSettings({
                    bookingRules: {
                      ...settings.bookingRules,
                      secondYellowMax: Number(e.target.value) || 35,
                    },
                  })
                }
                className="pxp-input w-full font-num text-right"
              />
            </div>
          </div>

          <div className="border-t border-[#222933] pt-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="font-num text-[11px] text-[#8490A0]">
              Storage: {formatBytes(usage.usedBytes)} / {formatBytes(usage.limitBytes)}
            </div>
            <div className="flex items-center gap-2">
              <button type="button" className="pxp-btn" onClick={onOpenExportImport}>
                <Database className="w-3.5 h-3.5" />
                Export / Import JSON
              </button>
              <button type="button" className="pxp-btn pxp-btn-danger" onClick={onOpenReset}>
                Reset Database
              </button>
            </div>
          </div>
        </div>

        {/* Team Aliases */}
        <div className="pxp-panel p-3 space-y-2.5">
          <div className="pxp-label border-b border-[#222933] pb-1.5">
            Normalisasi Alias Nama Tim ({Object.keys(settings.teamAliases).length})
          </div>
          <div className="flex gap-2">
            <input
              value={aliasKey}
              onChange={(e) => setAliasKey(e.target.value)}
              placeholder="Alias (mis. man utd)"
              className="pxp-input flex-1"
            />
            <input
              value={aliasVal}
              onChange={(e) => setAliasVal(e.target.value)}
              placeholder="Nama baku (Manchester United)"
              className="pxp-input flex-1"
            />
            <button type="button" className="pxp-btn" onClick={addAlias}>
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="max-h-40 overflow-y-auto border border-[#222933] divide-y divide-[#222933]">
            {Object.entries(settings.teamAliases).map(([k, v]) => (
              <div key={k} className="px-2 py-1 flex items-center justify-between text-[11px]">
                <span className="font-num">
                  <span className="text-[#8490A0]">{k}</span> →{' '}
                  <span className="text-[#ECEEF2]">{v}</span>
                </span>
                <button
                  type="button"
                  aria-label={`Hapus alias ${k}`}
                  onClick={() => removeAlias(k)}
                  className="text-[#8490A0] hover:text-[#EF4444]"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Audit Log */}
      <div className="pxp-panel overflow-x-auto">
        <div className="px-3 py-2 bg-[#151A22] border-b border-[#222933] flex items-center justify-between">
          <span className="pxp-label">Audit Log Perubahan Manual & Sistem ({filteredLog.length})</span>
          <select
            aria-label="Filter entitas audit log"
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            className="pxp-input py-0.5 text-[11px]"
          >
            <option value="ALL">Semua Entitas</option>
            <option value="MATCH">MATCH</option>
            <option value="MARKET">MARKET</option>
            <option value="TICKET">TICKET</option>
            <option value="CLAIM">CLAIM</option>
            <option value="ABSENCE">ABSENCE</option>
            <option value="SYSTEM">SYSTEM</option>
          </select>
        </div>
        {filteredLog.length === 0 ? (
          <div className="p-6 text-center text-[11.5px] text-[#8490A0]">
            Belum ada entri audit log.
          </div>
        ) : (
          <table className="w-full text-[11px] border-collapse">
            <thead>
              <tr className="border-b border-[#222933] text-[#8490A0] text-[10px] uppercase">
                <th className="p-2 text-left">Waktu</th>
                <th className="p-2 text-left">Entitas</th>
                <th className="p-2 text-left">Field</th>
                <th className="p-2 text-left">Lama → Baru</th>
                <th className="p-2 text-left">Alasan / Sumber</th>
              </tr>
            </thead>
            <tbody>
              {filteredLog.slice(0, 150).map((entry) => (
                <tr key={entry.id} className="border-b border-[#222933] hover:bg-[#19202A]">
                  <td className="p-2 font-num text-[#8490A0] whitespace-nowrap">
                    {entry.timestamp.slice(0, 19).replace('T', ' ')}
                  </td>
                  <td className="p-2 font-num text-[#ECEEF2] whitespace-nowrap">
                    {entry.entityType}
                  </td>
                  <td className="p-2 font-num text-[#8490A0] whitespace-nowrap">
                    {entry.field}
                  </td>
                  <td className="p-2 font-num">
                    <span className="text-[#8490A0]">{entry.oldValue || '—'}</span> →{' '}
                    <span className="text-[#10B981]">{entry.newValue || '—'}</span>
                  </td>
                  <td className="p-2 text-[#ECEEF2]">
                    {entry.reason}
                    {entry.sourceName && (
                      <span className="ml-1.5 text-[10px] text-[#8490A0] font-num">
                        [{entry.sourceName}]
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
