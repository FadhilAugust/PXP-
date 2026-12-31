export enum VerificationStatus {
  VERIFIED_REAL = 'VERIFIED REAL',
  FROM_PASTE = 'FROM PASTE/1XBET',
  NEEDS_CHECK = 'NEEDS SEARCH CHECK',
}

export enum ClaimStatus {
  VERIFIED_REAL = 'VERIFIED REAL',
  PARTIAL = 'PARTIAL',
  HOAX = 'HOAX/FALSE',
  NEEDS_CHECK = 'NEEDS SEARCH CHECK',
}

export enum MatchStatus {
  SCHEDULED = 'SCHEDULED',
  LIVE = 'LIVE',
  FT = 'FT',
  POSTPONED = 'POSTPONED',
  CANCELLED = 'CANCELLED',
}

export enum MarketCategory {
  ONE_X_TWO = '1X2',
  DOUBLE_CHANCE = 'DOUBLE_CHANCE',
  DNB = 'DNB',
  ASIAN_HANDICAP = 'ASIAN_HANDICAP',
  OVER_UNDER = 'OVER_UNDER',
  TEAM_TOTAL_HOME = 'TEAM_TOTAL_HOME',
  TEAM_TOTAL_AWAY = 'TEAM_TOTAL_AWAY',
  BTTS = 'BTTS',
  CORNERS_OU = 'CORNERS_OU',
  CORNERS_TEAM_HOME = 'CORNERS_TEAM_HOME',
  CORNERS_TEAM_AWAY = 'CORNERS_TEAM_AWAY',
  CORNERS_AH = 'CORNERS_AH',
  CORNERS_1X2 = 'CORNERS_1X2',
  CARDS_OU = 'CARDS_OU',
  CARDS_AH = 'CARDS_AH',
  BOOKING_POINTS_OU = 'BOOKING_POINTS_OU',
  HT_FT = 'HT_FT',
  COMBO = 'COMBO',
}

export type MarketPeriod = 'FT' | 'HT';
export type OddsMode = 'PRE_MATCH' | 'LIVE';
export type DataOrigin = 'PASTE' | 'OCR' | 'MANUAL';
export type ProbSource = 'NONE' | 'MANUAL' | 'NO_VIG';

export enum SettlementOutcome {
  PENDING = 'PENDING',
  WIN = 'WIN',
  HALF_WIN = 'HALF_WIN',
  PUSH = 'PUSH',
  HALF_LOSE = 'HALF_LOSE',
  LOSE = 'LOSE',
}

export enum AbsenceStatus {
  OUT = 'OUT',
  DOUBTFUL = 'DOUBTFUL',
  SUSPENDED = 'SUSPENDED',
  PROBABLE = 'PROBABLE',
}

export type SourceCategory =
  | 'Odds & Pasaran'
  | 'Statistik & xG'
  | 'Form, H2H & Klasemen'
  | 'Berita Cedera & Susunan Pemain';

export type SourceAccessStatus =
  | 'OK'
  | 'GEO-BLOCK'
  | 'PAYWALL'
  | 'MIRROR/VPN'
  | 'UNCHECKED';

export type BetMode = 'SINGLE' | 'ACCUMULATOR' | 'SYSTEM';

export type SystemPreset =
  | 'CUSTOM'
  | 'TRIXIE'
  | 'PATENT'
  | 'YANKEE'
  | 'LUCKY_15'
  | 'CANADIAN';

export type TicketOverallStatus = 'OPEN' | 'WON' | 'LOST' | 'PUSH' | 'PARTIAL';

export interface RealStats {
  htHome: number | null;
  htAway: number | null;
  ftHome: number | null;
  ftAway: number | null;
  xgHome: number | null;
  xgAway: number | null;
  cornersHtHome: number | null;
  cornersHtAway: number | null;
  cornersFtHome: number | null;
  cornersFtAway: number | null;
  yellowHtHome: number | null;
  yellowHtAway: number | null;
  redHtHome: number | null;
  redHtAway: number | null;
  yellowHome: number | null;
  yellowAway: number | null;
  redHome: number | null;
  redAway: number | null;
  bookingPtsHome: number | null;
  bookingPtsAway: number | null;
}

export interface PlayerAbsence {
  id: string;
  team: 'HOME' | 'AWAY';
  player: string;
  position: string;
  status: AbsenceStatus;
  reason: string;
  sourceName: string;
  sourceUrl: string;
  verificationStatus: VerificationStatus;
}

export interface MatchClaim {
  id: string;
  text: string;
  origin: string;
  status: ClaimStatus;
  rebuttal: string;
  evidenceUrl: string;
  checkedAt: string | null;
}

export interface MatchRecord {
  id: string;
  matchKey: string;
  league: string;
  country: string;
  season: string;
  kickoffISO: string;
  status: MatchStatus;
  homeTeam: string;
  awayTeam: string;
  aliases: { home: string[]; away: string[] };
  realStats: RealStats;
  absences: PlayerAbsence[];
  claims: MatchClaim[];
  notes: string;
  verificationStatus: VerificationStatus;
  sourcesUsed: string[];
  isDemo?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OddsSnapshot {
  odds: number;
  mode: OddsMode;
  capturedAt: string;
  origin: DataOrigin;
}

export interface MarketRecord {
  id: string;
  matchId: string;
  bookmaker: string;
  mode: OddsMode;
  category: MarketCategory;
  selection: string;
  line: number | null;
  period: MarketPeriod;
  odds: number;
  previousOdds: number | null;
  oddsHistory: OddsSnapshot[];
  userProb: number | null;
  probSource: ProbSource;
  marketGroupKey: string;
  isLocked: boolean;
  verificationStatus: VerificationStatus;
  origin: DataOrigin;
  rawSnippet: string;
  evidenceUrl: string;
  sourceName: string;
  isDemo?: boolean;
  updatedAt: string;
}

export interface TicketLeg {
  marketId: string;
  matchId: string;
  matchLabel: string;
  league: string;
  category: MarketCategory;
  period: MarketPeriod;
  selection: string;
  line: number | null;
  oddsAtPlacement: number;
  userProbAtPlacement: number | null;
  verificationStatus: VerificationStatus;
  manualSettlement: SettlementOutcome | null;
  autoSettlement?: SettlementOutcome;
  isBanker?: boolean;
}

export interface TicketMetrics {
  rawOdds: number;
  effOdds: number;
  impliedProb: number;
  trueProb: number | null;
  fairOdds: number | null;
  evPct: number | null;
  potentialGrossIDR: number;
  potentialNetIDR: number;
  comboCount: number;
}

export interface TicketRecord {
  id: string;
  label: string;
  betType: BetMode;
  systemPreset: SystemPreset | null;
  systemSize: number | null;
  bankerLegIds: string[];
  legs: TicketLeg[];
  stakeIDR: number;
  stakeInputMode: 'TOTAL' | 'PER_BET';
  sgpOverride: boolean;
  manualSgpOdds: number | null;
  metrics: TicketMetrics;
  overallStatus: TicketOverallStatus;
  actualPayoutIDR: number | null;
  actualProfitIDR: number | null;
  notes: string;
  isDemo?: boolean;
  createdAt: string;
  settledAt: string | null;
}

export interface ResearchSource {
  id: string;
  name: string;
  category: SourceCategory;
  url: string;
  metricsGuide: string;
  accessStatus: SourceAccessStatus;
  enabled: boolean;
  priority: number;
  lastCheckedAt: string | null;
  notes: string;
  isCustom?: boolean;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  entityType: 'MATCH' | 'MARKET' | 'TICKET' | 'CLAIM' | 'ABSENCE' | 'SOURCE' | 'SETTINGS' | 'SYSTEM';
  entityId: string;
  field: string;
  oldValue: string;
  newValue: string;
  reason: string;
  sourceName: string;
  evidenceUrl: string;
  statusAfter: string;
}

export interface BookingRules {
  yellow: number;
  directRed: number;
  secondYellowMax: number;
}

export interface PxpSettings {
  bankrollIDR: number;
  unitSizeIDR: number;
  kellyFraction: number;
  maxStakePct: number;
  timezone: string;
  bookingRules: BookingRules;
  minEdgePct: number;
  oddsDriftWarnPct: number;
  densityMode: 'compact' | 'standard';
  oneXBetNotes: string;
  teamAliases: Record<string, string>;
}

export interface PxpState {
  schemaVersion: number;
  settings: PxpSettings;
  matches: MatchRecord[];
  markets: MarketRecord[];
  tickets: TicketRecord[];
  sources: ResearchSource[];
  auditLog: AuditEntry[];
  activeSlipIds: string[];
}

export interface StagedRow {
  tempId: string;
  selected: boolean;
  matchIdExisting: string | null;
  league: string;
  homeTeam: string;
  awayTeam: string;
  kickoffISO: string;
  category: MarketCategory;
  period: MarketPeriod;
  selection: string;
  line: number | null;
  odds: number | null;
  oddsFormatOriginal: string;
  mode: OddsMode;
  bookmaker: string;
  origin: DataOrigin;
  verificationStatus: VerificationStatus;
  confidence: 'HIGH' | 'MED' | 'LOW';
  rawSnippet: string;
  errorNote: string;
}

export type SgpConflictType = 'HARD_CONFLICT' | 'DEPENDENCY_CONFLICT';

export interface SgpConflict {
  id: string;
  matchId: string;
  matchLabel: string;
  legA: TicketLeg;
  legB: TicketLeg;
  type: SgpConflictType;
  reason: string;
}

export type AppView =
  | 'live'
  | 'workbench'
  | 'ingestion'
  | 'sources'
  | 'factcheck'
  | 'ledger'
  | 'audit';
