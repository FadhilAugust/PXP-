import { PxpState } from '../types/pxp';
import {
  DEFAULT_SETTINGS,
  DEFAULT_SOURCES,
  EMPTY_STATE,
  PXP_BACKUP_KEY,
  PXP_SCHEMA_VERSION,
  PXP_STORAGE_KEY,
} from './pxpConstants';

export function computeChecksum(payload: string): string {
  let hash = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function getStorageUsageBytes(): { usedBytes: number; limitBytes: number } {
  let usedBytes = 0;
  try {
    const raw = window.localStorage.getItem(PXP_STORAGE_KEY) ?? '';
    usedBytes = new Blob([raw]).size;
  } catch {
    usedBytes = 0;
  }
  return { usedBytes, limitBytes: 5 * 1024 * 1024 };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function migrateState(raw: unknown): PxpState {
  if (!raw || typeof raw !== 'object') return EMPTY_STATE();
  const obj = raw as Partial<PxpState>;
  return {
    schemaVersion: PXP_SCHEMA_VERSION,
    settings: {
      ...DEFAULT_SETTINGS,
      ...(obj.settings ?? {}),
      bookingRules: {
        ...DEFAULT_SETTINGS.bookingRules,
        ...(obj.settings?.bookingRules ?? {}),
      },
      teamAliases: {
        ...DEFAULT_SETTINGS.teamAliases,
        ...(obj.settings?.teamAliases ?? {}),
      },
    },
    matches: Array.isArray(obj.matches) ? obj.matches : [],
    markets: Array.isArray(obj.markets) ? obj.markets : [],
    tickets: Array.isArray(obj.tickets) ? obj.tickets : [],
    sources:
      Array.isArray(obj.sources) && obj.sources.length > 0
        ? obj.sources
        : DEFAULT_SOURCES.map((s) => ({ ...s })),
    auditLog: Array.isArray(obj.auditLog) ? obj.auditLog : [],
    activeSlipIds: Array.isArray(obj.activeSlipIds) ? obj.activeSlipIds : [],
  };
}

export function loadState(): { state: PxpState; warning?: string } {
  try {
    const raw = window.localStorage.getItem(PXP_STORAGE_KEY);
    if (!raw) return { state: EMPTY_STATE() };
    const parsed = JSON.parse(raw);
    return { state: migrateState(parsed) };
  } catch {
    return {
      state: EMPTY_STATE(),
      warning: 'Gagal membaca data localStorage. State kosong dimuat agar aplikasi tetap stabil.',
    };
  }
}

export function saveState(state: PxpState): { ok: boolean; error?: string } {
  try {
    const json = JSON.stringify(state);
    window.localStorage.setItem(PXP_STORAGE_KEY, json);
    return { ok: true };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'QuotaExceededError'
        ? 'Kuota localStorage penuh! Segera Export JSON dan hapus data lama/audit log.'
        : 'Gagal menyimpan data ke localStorage.';
    return { ok: false, error: msg };
  }
}

export function savePreImportBackup(current: PxpState): void {
  try {
    window.localStorage.setItem(PXP_BACKUP_KEY, JSON.stringify(current));
  } catch {
    // Ignore backup error if quota full
  }
}

export function buildExportEnvelope(state: PxpState): string {
  const dataStr = JSON.stringify(state);
  const envelope = {
    app: 'PXP',
    schemaVersion: PXP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    checksum: computeChecksum(dataStr),
    data: state,
  };
  return JSON.stringify(envelope, null, 2);
}

export interface ImportValidationResult {
  ok: boolean;
  error?: string;
  incomingState?: PxpState;
  checksumMatch?: boolean;
  diff?: {
    matchesNew: number;
    matchesDup: number;
    marketsNew: number;
    marketsDup: number;
    ticketsNew: number;
    ticketsDup: number;
    sourcesNew: number;
  };
}

export function validateImportPayload(
  rawJson: string,
  current: PxpState
): ImportValidationResult {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      ok: false,
      error: `Format JSON rusak: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  let candidate: unknown = parsed;
  let checksumMatch: boolean | undefined;
  if (parsed && typeof parsed === 'object' && 'data' in parsed && parsed.data) {
    candidate = parsed.data;
    if (typeof parsed.checksum === 'string') {
      checksumMatch = computeChecksum(JSON.stringify(candidate)) === parsed.checksum;
    }
  }

  if (!candidate || typeof candidate !== 'object') {
    return { ok: false, error: 'Struktur backup tidak dikenali.' };
  }

  const incoming = migrateState(candidate);
  const curMatchKeys = new Set(current.matches.map((m) => m.matchKey));
  const curMarketIds = new Set(current.markets.map((m) => m.id));
  const curTicketIds = new Set(current.tickets.map((t) => t.id));
  const curSourceIds = new Set(current.sources.map((s) => s.id));

  let matchesNew = 0;
  let matchesDup = 0;
  for (const m of incoming.matches) {
    if (curMatchKeys.has(m.matchKey)) matchesDup++;
    else matchesNew++;
  }
  let marketsNew = 0;
  let marketsDup = 0;
  for (const mk of incoming.markets) {
    if (curMarketIds.has(mk.id)) marketsDup++;
    else marketsNew++;
  }
  let ticketsNew = 0;
  let ticketsDup = 0;
  for (const tk of incoming.tickets) {
    if (curTicketIds.has(tk.id)) ticketsDup++;
    else ticketsNew++;
  }
  const sourcesNew = incoming.sources.filter((s) => !curSourceIds.has(s.id)).length;

  return {
    ok: true,
    incomingState: incoming,
    checksumMatch,
    diff: {
      matchesNew,
      matchesDup,
      marketsNew,
      marketsDup,
      ticketsNew,
      ticketsDup,
      sourcesNew,
    },
  };
}

export function mergeStates(current: PxpState, incoming: PxpState): PxpState {
  const matchByKey = new Map(current.matches.map((m) => [m.matchKey, m]));
  const matchIdRemap = new Map<string, string>();
  const mergedMatches = [...current.matches];

  for (const im of incoming.matches) {
    const existing = matchByKey.get(im.matchKey);
    if (existing) {
      matchIdRemap.set(im.id, existing.id);
    } else {
      mergedMatches.push(im);
      matchByKey.set(im.matchKey, im);
    }
  }

  const marketIds = new Set(current.markets.map((m) => m.id));
  const mergedMarkets = [...current.markets];
  for (const imk of incoming.markets) {
    if (!marketIds.has(imk.id)) {
      const remappedMatchId = matchIdRemap.get(imk.matchId) ?? imk.matchId;
      mergedMarkets.push({ ...imk, matchId: remappedMatchId });
      marketIds.add(imk.id);
    }
  }

  const ticketIds = new Set(current.tickets.map((t) => t.id));
  const mergedTickets = [...current.tickets];
  for (const itk of incoming.tickets) {
    if (!ticketIds.has(itk.id)) {
      mergedTickets.push(itk);
      ticketIds.add(itk.id);
    }
  }

  const sourceIds = new Set(current.sources.map((s) => s.id));
  const mergedSources = [...current.sources];
  for (const isrc of incoming.sources) {
    if (!sourceIds.has(isrc.id)) {
      mergedSources.push(isrc);
      sourceIds.add(isrc.id);
    }
  }

  const auditIds = new Set(current.auditLog.map((a) => a.id));
  const mergedAudit = [
    ...current.auditLog,
    ...incoming.auditLog.filter((a) => !auditIds.has(a.id)),
  ].sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  return {
    ...current,
    matches: mergedMatches,
    markets: mergedMarkets,
    tickets: mergedTickets,
    sources: mergedSources,
    auditLog: mergedAudit,
  };
}
