export interface LiveLeagueMeta {
  slug: string;
  name: string;
  shortName: string;
  country: string;
  group: 'TOP5' | 'EUROPE' | 'OTHER';
}

export const LIVE_LEAGUES: LiveLeagueMeta[] = [
  { slug: 'eng.1', name: 'English Premier League', shortName: 'EPL', country: 'England', group: 'TOP5' },
  { slug: 'esp.1', name: 'Spanish LALIGA', shortName: 'La Liga', country: 'Spain', group: 'TOP5' },
  { slug: 'ita.1', name: 'Italian Serie A', shortName: 'Serie A', country: 'Italy', group: 'TOP5' },
  { slug: 'ger.1', name: 'German Bundesliga', shortName: 'Bundesliga', country: 'Germany', group: 'TOP5' },
  { slug: 'fra.1', name: 'French Ligue 1', shortName: 'Ligue 1', country: 'France', group: 'TOP5' },
  { slug: 'uefa.champions', name: 'UEFA Champions League', shortName: 'UCL', country: 'Europe', group: 'EUROPE' },
  { slug: 'uefa.europa', name: 'UEFA Europa League', shortName: 'UEL', country: 'Europe', group: 'EUROPE' },
  { slug: 'eng.2', name: 'EFL Championship', shortName: 'Championship', country: 'England', group: 'OTHER' },
  { slug: 'ned.1', name: 'Dutch Eredivisie', shortName: 'Eredivisie', country: 'Netherlands', group: 'OTHER' },
  { slug: 'por.1', name: 'Portuguese Primeira Liga', shortName: 'Liga Portugal', country: 'Portugal', group: 'OTHER' },
  { slug: 'idn.1', name: 'Indonesian Liga 1', shortName: 'Liga 1 ID', country: 'Indonesia', group: 'OTHER' },
  { slug: 'ls.wales.cymru-premier', name: 'JD Cymru Premier', shortName: 'Cymru Premier', country: 'Wales', group: 'OTHER' },
  { slug: 'ls.egypt.premier-league', name: 'Egyptian Premier League', shortName: 'Egypt PL', country: 'Egypt', group: 'OTHER' },
  { slug: 'ls.egypt.cup', name: 'Egypt Cup', shortName: 'Egypt Cup', country: 'Egypt', group: 'OTHER' },
];

export const ALLOWED_LEAGUE_SLUGS = new Set(LIVE_LEAGUES.map((l) => l.slug));

export type LiveMatchState = 'LIVE' | 'HT' | 'FT' | 'SCHEDULED' | 'POSTPONED';

export interface LiveMarketQuote {
  provider: string;
  homeWin: number | null;
  draw: number | null;
  awayWin: number | null;
  homeWinOpen: number | null;
  overLine: number | null;
  overOdds: number | null;
  underOdds: number | null;
  spreadLine: number | null;
  spreadHomeOdds: number | null;
  spreadAwayOdds: number | null;
}

export interface LiveMatch {
  eventId: string;
  leagueId?: string;
  leagueSlug: string;
  leagueName: string;
  leagueShort: string;
  country: string;
  kickoffISO: string;
  state: LiveMatchState;
  stateDetail: string;
  displayClock: string;
  venue: string;
  homeTeamId?: string;
  awayTeamId?: string;
  homeTeam: string;
  awayTeam: string;
  homeAbbr: string;
  awayAbbr: string;
  homeLogo: string;
  awayLogo: string;
  homeForm: string;
  awayForm: string;
  homeScore: number | null;
  awayScore: number | null;
  htHome: number | null;
  htAway: number | null;
  odds: LiveMarketQuote | null;
  sourceUrl: string;
}

export interface LiveTeamStats {
  possessionPct: number | null;
  totalShots: number | null;
  shotsOnTarget: number | null;
  corners: number | null;
  yellowCards: number | null;
  redCards: number | null;
  fouls: number | null;
  offsides: number | null;
  saves: number | null;
  accuratePasses: number | null;
  totalPasses: number | null;
}

export interface LiveKeyEvent {
  clock: string;
  type: string;
  team: string;
  text: string;
  isGoal: boolean;
  isYellow: boolean;
  isRed: boolean;
}

export interface LiveMatchStatsResponse {
  eventId: string;
  leagueSlug: string;
  fetchedAt: string;
  homeTeam: string;
  awayTeam: string;
  htHome: number | null;
  htAway: number | null;
  homeStats: LiveTeamStats;
  awayStats: LiveTeamStats;
  keyEvents: LiveKeyEvent[];
  sourceUrl: string;
}

export interface LiveFeedResponse {
  fetchedAt: string;
  date: string;
  source: string;
  leaguesScanned: string[];
  errors: Array<{ league: string; message: string }>;
  matches: LiveMatch[];
}

export interface FeaturedPlayer {
  id: string;
  name: string;
  position: string;
  jersey: string;
  teamName: string;
  teamLogo: string;
  leagueName: string;
  eventId: string;
  matchLabel: string;
  matchState: LiveMatchState;
  kickoffISO: string;
  statHighlight: string;
  headshotUrl: string;
  photoStyle?: 'ACTION' | 'CUTOUT';
  sourceUrl: string;
}

export interface FeaturedPlayersResponse {
  fetchedAt: string;
  date: string;
  source: string;
  players: FeaturedPlayer[];
}
