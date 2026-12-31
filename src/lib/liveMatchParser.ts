import {
  FeaturedPlayer,
  LiveKeyEvent,
  LiveLeagueMeta,
  LiveMarketQuote,
  LiveMatch,
  LiveMatchState,
  LiveMatchStatsResponse,
  LiveTeamStats,
} from '../types/live';

export function safeHttpsUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

export function americanToDecimal(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().toUpperCase();
  if (!s) return null;
  if (s === 'EVEN' || s === 'EV') return 2.0;
  const n = Number(s);
  if (!Number.isFinite(n) || n === 0) return null;
  if (n > 0) return Math.round((1 + n / 100) * 1000) / 1000;
  return Math.round((1 + 100 / Math.abs(n)) * 1000) / 1000;
}

export function parseLineNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().replace(/^[ou]/i, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function parseScoreVal(raw: unknown, state: LiveMatchState): number | null {
  if (state === 'SCHEDULED' || state === 'POSTPONED') return null;
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function mapEspnState(statusType: Record<string, unknown> | undefined): {
  state: LiveMatchState;
  detail: string;
} {
  const rawState = String(statusType?.state ?? 'pre').toLowerCase();
  const name = String(statusType?.name ?? '').toUpperCase();
  const detail = String(statusType?.shortDetail ?? statusType?.detail ?? '');

  if (name.includes('POSTPONED') || name.includes('CANCEL') || name.includes('DELAY')) {
    return { state: 'POSTPONED', detail: detail || 'POSTPONED' };
  }
  if (name.includes('HALFTIME') || detail.toUpperCase() === 'HT') {
    return { state: 'HT', detail: detail || 'HT' };
  }
  if (rawState === 'in') {
    return { state: 'LIVE', detail: detail || 'LIVE' };
  }
  if (rawState === 'post' || statusType?.completed === true) {
    return { state: 'FT', detail: detail || 'FT' };
  }
  return { state: 'SCHEDULED', detail: detail || 'Scheduled' };
}

function extractOddsQuote(oddsList: unknown): LiveMarketQuote | null {
  if (!Array.isArray(oddsList) || oddsList.length === 0) return null;
  const first = oddsList[0] as Record<string, unknown>;
  if (!first) return null;

  const providerObj = first.provider as Record<string, unknown> | undefined;
  const provider = String(providerObj?.displayName ?? providerObj?.name ?? 'Odds Provider');
  const ml = first.moneyline as Record<string, Record<string, Record<string, unknown>>> | undefined;
  const total = first.total as Record<string, Record<string, Record<string, unknown>>> | undefined;
  const spread = first.pointSpread as Record<string, Record<string, Record<string, unknown>>> | undefined;
  const drawOddsObj = first.drawOdds as Record<string, unknown> | undefined;

  const homeWin = americanToDecimal(ml?.home?.close?.odds ?? ml?.home?.open?.odds);
  const homeWinOpen = americanToDecimal(ml?.home?.open?.odds);
  const awayWin = americanToDecimal(ml?.away?.close?.odds ?? ml?.away?.open?.odds);
  const draw = americanToDecimal(
    ml?.draw?.close?.odds ?? ml?.draw?.open?.odds ?? drawOddsObj?.moneyLine
  );

  const overLine = parseLineNumber(total?.over?.close?.line ?? total?.over?.open?.line);
  const overOdds = americanToDecimal(total?.over?.close?.odds ?? total?.over?.open?.odds);
  const underOdds = americanToDecimal(total?.under?.close?.odds ?? total?.under?.open?.odds);

  const spreadLine = parseLineNumber(spread?.home?.close?.line ?? spread?.home?.open?.line);
  const spreadHomeOdds = americanToDecimal(spread?.home?.close?.odds ?? spread?.home?.open?.odds);
  const spreadAwayOdds = americanToDecimal(spread?.away?.close?.odds ?? spread?.away?.open?.odds);

  if (homeWin === null && overOdds === null && spreadHomeOdds === null) {
    return null;
  }

  return {
    provider,
    homeWin,
    draw,
    awayWin,
    homeWinOpen,
    overLine,
    overOdds,
    underOdds,
    spreadLine,
    spreadHomeOdds,
    spreadAwayOdds,
  };
}

export function extractLeagueIdFromUid(uid: unknown): string {
  if (typeof uid !== 'string') return '';
  const m = uid.match(/~l:(\d+)~/);
  return m ? m[1] : '';
}

function prettifySeasonSlug(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return 'World Football';
  const cleaned = raw
    .replace(/^\d{4}(?:-\d{2,4})?-/, '')
    .replace(/-/g, ' ')
    .trim();
  if (!cleaned || /^regular season$/i.test(cleaned)) return 'World Football';
  return cleaned.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function parseEspnScoreboard(
  payload: unknown,
  league?: LiveLeagueMeta | null
): LiveMatch[] {
  if (!payload || typeof payload !== 'object') return [];
  const events = (payload as { events?: unknown }).events;
  if (!Array.isArray(events)) return [];

  const results: LiveMatch[] = [];
  for (const rawEvent of events) {
    if (!rawEvent || typeof rawEvent !== 'object') continue;
    const ev = rawEvent as Record<string, unknown>;
    const eventId = String(ev.id ?? '').trim();
    if (!/^\d+$/.test(eventId)) continue;

    const comps = ev.competitions as Array<Record<string, unknown>> | undefined;
    const comp = comps?.[0];
    if (!comp) continue;

    const competitors = comp.competitors as Array<Record<string, unknown>> | undefined;
    const home = competitors?.find((c) => c.homeAway === 'home') ?? competitors?.[0];
    const away = competitors?.find((c) => c.homeAway === 'away') ?? competitors?.[1];
    if (!home || !away) continue;

    const homeTeamObj = (home.team ?? {}) as Record<string, unknown>;
    const awayTeamObj = (away.team ?? {}) as Record<string, unknown>;

    const statusObj = (comp.status ?? ev.status ?? {}) as Record<string, unknown>;
    const { state, detail } = mapEspnState(
      statusObj.type as Record<string, unknown> | undefined
    );
    const displayClock = String(statusObj.displayClock ?? '');

    const venueObj = (comp.venue ?? {}) as Record<string, unknown>;
    const links = ev.links as Array<Record<string, unknown>> | undefined;
    const espnLink = safeHttpsUrl(links?.[0]?.href) || `https://www.espn.com/soccer/match/_/gameId/${eventId}`;

    const leagueId = extractLeagueIdFromUid(ev.uid);
    const seasonObj = (ev.season ?? {}) as Record<string, unknown>;
    const fallbackLeagueName = prettifySeasonSlug(seasonObj.slug);

    results.push({
      eventId,
      leagueId,
      leagueSlug: league?.slug || (leagueId ? `id.${leagueId}` : 'all'),
      leagueName: league?.name || fallbackLeagueName,
      leagueShort: league?.shortName || fallbackLeagueName,
      country: league?.country || 'Global',
      kickoffISO: String(ev.date ?? ''),
      state,
      stateDetail: detail,
      displayClock,
      venue: String(venueObj.fullName ?? ''),
      homeTeamId: homeTeamObj.id ? String(homeTeamObj.id) : '',
      awayTeamId: awayTeamObj.id ? String(awayTeamObj.id) : '',
      homeTeam: String(homeTeamObj.displayName ?? homeTeamObj.name ?? 'Home'),
      awayTeam: String(awayTeamObj.displayName ?? awayTeamObj.name ?? 'Away'),
      homeAbbr: String(homeTeamObj.abbreviation ?? ''),
      awayAbbr: String(awayTeamObj.abbreviation ?? ''),
      homeLogo: safeHttpsUrl(homeTeamObj.logo),
      awayLogo: safeHttpsUrl(awayTeamObj.logo),
      homeForm: String(home.form ?? ''),
      awayForm: String(away.form ?? ''),
      homeScore: parseScoreVal(home.score, state),
      awayScore: parseScoreVal(away.score, state),
      htHome: null,
      htAway: null,
      odds: extractOddsQuote(comp.odds),
      sourceUrl: espnLink,
    });
  }
  return results;
}

export function extractLeagueMetaFromSummary(payload: unknown): {
  slug: string;
  name: string;
  shortName: string;
} | null {
  if (!payload || typeof payload !== 'object') return null;
  const header = (payload as { header?: { league?: Record<string, unknown> } }).header;
  const lg = header?.league;
  if (!lg) return null;
  const slug = String(lg.slug ?? '').trim();
  const name = String(lg.name ?? '').trim();
  const shortName = String(lg.shortName ?? lg.abbreviation ?? name).trim();
  if (!name) return null;
  return { slug: slug || 'all', name, shortName: shortName || name };
}

export function extractFeaturedPlayersFromSummary(
  payload: unknown,
  match: LiveMatch
): FeaturedPlayer[] {
  if (!payload || typeof payload !== 'object') return [];
  const p = payload as Record<string, unknown>;
  const header = (p.header ?? {}) as {
    league?: { name?: string };
    competitions?: Array<Record<string, unknown>>;
  };
  const leagueName = String(header.league?.name ?? match.leagueName);
  const comp = header.competitions?.[0] ?? {};
  const competitors = (comp.competitors as Array<Record<string, unknown>> | undefined) ?? [];

  const teamLogoMap = new Map<string, string>();
  for (const c of competitors) {
    const t = (c.team ?? {}) as Record<string, unknown>;
    const nm = String(t.displayName ?? t.name ?? '');
    const logos = t.logos as Array<{ href?: string }> | undefined;
    const logo = safeHttpsUrl(t.logo ?? logos?.[0]?.href);
    if (nm && logo) teamLogoMap.set(nm, logo);
  }

  const out: FeaturedPlayer[] = [];
  const seen = new Set<string>();
  const matchLabel = `${match.homeTeam} vs ${match.awayTeam}`;

  const pushPlayer = (item: {
    id: string;
    name: string;
    position: string;
    jersey: string;
    teamName: string;
    statHighlight: string;
    headshotUrl: string;
  }) => {
    const safeImg = safeHttpsUrl(item.headshotUrl);
    if (!safeImg || !item.name) return;
    const key = item.id || `${item.teamName}|${item.name}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      id: key,
      name: item.name,
      position: item.position || 'FW/MF',
      jersey: item.jersey || '',
      teamName: item.teamName,
      teamLogo: teamLogoMap.get(item.teamName) || (item.teamName === match.homeTeam ? match.homeLogo : match.awayLogo),
      leagueName,
      eventId: match.eventId,
      matchLabel,
      matchState: match.state,
      kickoffISO: match.kickoffISO,
      statHighlight: item.statHighlight,
      headshotUrl: safeImg,
      sourceUrl: match.sourceUrl,
    });
  };

  // 1. Prioritize actual matchday starters / players from summary.rosters
  const rosters = (p.rosters as Array<Record<string, unknown>> | undefined) ?? [];
  for (const rGroup of rosters) {
    const teamObj = (rGroup.team ?? {}) as Record<string, unknown>;
    const teamName = String(teamObj.displayName ?? '');
    const players = (rGroup.roster as Array<Record<string, unknown>> | undefined) ?? [];
    for (const pl of players) {
      const ath = (pl.athlete ?? {}) as Record<string, unknown>;
      const hs = (ath.headshot ?? {}) as Record<string, unknown>;
      if (!hs.href) continue;
      const posObj = (pl.position ?? ath.position ?? {}) as Record<string, unknown>;
      const isStarter = pl.starter === true;
      pushPlayer({
        id: String(ath.id ?? ''),
        name: String(ath.displayName ?? ath.fullName ?? ''),
        position: String(posObj.abbreviation ?? posObj.name ?? ''),
        jersey: String(pl.jersey ?? ath.jersey ?? ''),
        teamName,
        statHighlight: isStarter ? 'Starter XI' : 'Matchday Squad',
        headshotUrl: String(hs.href),
      });
    }
  }

  // 2. Also include match/season leaders from summary.leaders (covers pre-match games!)
  const leadersGroups = (p.leaders as Array<Record<string, unknown>> | undefined) ?? [];
  const labelMap: Record<string, string> = {
    goalsLeaders: 'Top Scorer',
    assistsLeaders: 'Top Assist',
    totalShots: 'Shots Leader',
    accuratePasses: 'Pass Leader',
    defensiveInterventions: 'Defense Leader',
    saves: 'GK Leader',
  };
  for (const lg of leadersGroups) {
    const teamObj = (lg.team ?? {}) as Record<string, unknown>;
    const teamName = String(teamObj.displayName ?? '');
    const categories = (lg.leaders as Array<Record<string, unknown>> | undefined) ?? [];
    for (const cat of categories) {
      const catName = String(cat.name ?? '');
      const top = (cat.leaders as Array<Record<string, unknown>> | undefined)?.[0];
      if (!top) continue;
      const ath = (top.athlete ?? {}) as Record<string, unknown>;
      const hs = (ath.headshot ?? {}) as Record<string, unknown>;
      if (!hs.href) continue;
      const posObj = (ath.position ?? {}) as Record<string, unknown>;
      const dispVal = String(top.displayValue ?? '').trim();
      const baseLbl = labelMap[catName] || String(cat.displayName ?? 'Key Player');
      pushPlayer({
        id: String(ath.id ?? ''),
        name: String(ath.displayName ?? ath.fullName ?? ''),
        position: String(posObj.abbreviation ?? ''),
        jersey: String(ath.jersey ?? ''),
        teamName,
        statHighlight: dispVal ? `${baseLbl} · ${dispVal}` : baseLbl,
        headshotUrl: String(hs.href),
      });
    }
  }

  return out;
}

export function extractFeaturedPlayersFromTeamRoster(
  payload: unknown,
  teamName: string,
  teamLogo: string,
  match: LiveMatch
): FeaturedPlayer[] {
  if (!payload || typeof payload !== 'object') return [];
  const athletes = (payload as { athletes?: Array<Record<string, unknown>> }).athletes ?? [];
  const out: FeaturedPlayer[] = [];
  for (const ath of athletes) {
    const hs = (ath.headshot ?? {}) as Record<string, unknown>;
    const safeImg = safeHttpsUrl(hs.href);
    if (!safeImg) continue;
    const posObj = (ath.position ?? {}) as Record<string, unknown>;
    out.push({
      id: String(ath.id ?? ''),
      name: String(ath.displayName ?? ath.fullName ?? ''),
      position: String(posObj.abbreviation ?? posObj.name ?? ''),
      jersey: String(ath.jersey ?? ''),
      teamName,
      teamLogo,
      leagueName: match.leagueName,
      eventId: match.eventId,
      matchLabel: `${match.homeTeam} vs ${match.awayTeam}`,
      matchState: match.state,
      kickoffISO: match.kickoffISO,
      statHighlight: 'Squad Player',
      headshotUrl: safeImg,
      sourceUrl: match.sourceUrl,
    });
    if (out.length >= 6) break;
  }
  return out;
}

function emptyTeamStats(): LiveTeamStats {
  return {
    possessionPct: null,
    totalShots: null,
    shotsOnTarget: null,
    corners: null,
    yellowCards: null,
    redCards: null,
    fouls: null,
    offsides: null,
    saves: null,
    accuratePasses: null,
    totalPasses: null,
  };
}

function parseTeamStatsArray(rawStats: unknown): LiveTeamStats {
  const out = emptyTeamStats();
  if (!Array.isArray(rawStats)) return out;
  const pickNum = (val: unknown): number | null => {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  };
  for (const item of rawStats) {
    if (!item || typeof item !== 'object') continue;
    const s = item as { name?: string; displayValue?: string };
    const name = String(s.name ?? '');
    const v = pickNum(s.displayValue);
    if (name === 'possessionPct') out.possessionPct = v;
    else if (name === 'totalShots') out.totalShots = v;
    else if (name === 'shotsOnTarget') out.shotsOnTarget = v;
    else if (name === 'wonCorners') out.corners = v;
    else if (name === 'yellowCards') out.yellowCards = v;
    else if (name === 'redCards') out.redCards = v;
    else if (name === 'foulsCommitted') out.fouls = v;
    else if (name === 'offsides') out.offsides = v;
    else if (name === 'saves') out.saves = v;
    else if (name === 'accuratePasses') out.accuratePasses = v;
    else if (name === 'totalPasses') out.totalPasses = v;
  }
  return out;
}

function parseMinuteNumber(clockStr: string): number | null {
  const m = clockStr.match(/^(\d+)/);
  return m ? Number(m[1]) : null;
}

export function parseEspnSummary(
  payload: unknown,
  leagueSlug: string,
  eventId: string
): LiveMatchStatsResponse {
  const p = (payload ?? {}) as Record<string, unknown>;
  const box = (p.boxscore ?? {}) as { teams?: Array<Record<string, unknown>> };
  const teams = box.teams ?? [];
  const homeObj = teams.find((t) => t.homeAway === 'home') ?? teams[0] ?? {};
  const awayObj = teams.find((t) => t.homeAway === 'away') ?? teams[1] ?? {};

  const header = (p.header ?? {}) as { competitions?: Array<Record<string, unknown>> };
  const comp = header.competitions?.[0] ?? {};
  const headerComps = (comp.competitors as Array<Record<string, unknown>> | undefined) ?? [];
  const homeHeader = headerComps.find((c) => c.homeAway === 'home') ?? headerComps[0] ?? {};
  const awayHeader = headerComps.find((c) => c.homeAway === 'away') ?? headerComps[1] ?? {};

  const homeTeam = String(
    ((homeObj.team ?? homeHeader.team) as Record<string, unknown> | undefined)?.displayName ?? 'Home'
  );
  const awayTeam = String(
    ((awayObj.team ?? awayHeader.team) as Record<string, unknown> | undefined)?.displayName ?? 'Away'
  );

  let htHome: number | null = null;
  let htAway: number | null = null;
  const details = (comp.details as Array<Record<string, unknown>> | undefined) ?? [];
  const statusObj = (comp.status as Record<string, unknown> | undefined) ?? {};
  const statusType = (statusObj.type as Record<string, unknown> | undefined) ?? {};
  const rawState = String(statusType.state ?? 'pre').toLowerCase();
  const period = Number(statusObj.period ?? 0);

  if (rawState === 'post' || period >= 2 || String(statusType.name ?? '').includes('HALFTIME')) {
    let hh = 0;
    let ha = 0;
    for (const d of details) {
      if (!d.scoringPlay) continue;
      const clockDisp = String((d.clock as Record<string, unknown> | undefined)?.displayValue ?? '');
      const min = parseMinuteNumber(clockDisp);
      if (min === null || min > 45) continue;
      const teamName = String((d.team as Record<string, unknown> | undefined)?.displayName ?? '');
      if (teamName === homeTeam) hh++;
      else if (teamName === awayTeam) ha++;
    }
    htHome = hh;
    htAway = ha;
  }

  const rawEvents = (p.keyEvents as Array<Record<string, unknown>> | undefined) ?? [];
  const keyEvents: LiveKeyEvent[] = [];
  for (const ke of rawEvents) {
    const typeText = String((ke.type as Record<string, unknown> | undefined)?.text ?? '');
    const tl = typeText.toLowerCase();
    const isGoal = tl.includes('goal') || tl.includes('penalty - scored');
    const isYellow = tl.includes('yellow card');
    const isRed = tl.includes('red card');
    if (!isGoal && !isYellow && !isRed && !tl.includes('halftime') && !tl.includes('end')) continue;
    keyEvents.push({
      clock: String((ke.clock as Record<string, unknown> | undefined)?.displayValue ?? ''),
      type: typeText,
      team: String((ke.team as Record<string, unknown> | undefined)?.displayName ?? ''),
      text: String(ke.text ?? ''),
      isGoal,
      isYellow,
      isRed,
    });
  }

  return {
    eventId,
    leagueSlug,
    fetchedAt: new Date().toISOString(),
    homeTeam,
    awayTeam,
    htHome,
    htAway,
    homeStats: parseTeamStatsArray(homeObj.statistics),
    awayStats: parseTeamStatsArray(awayObj.statistics),
    keyEvents: keyEvents.slice(0, 40),
    sourceUrl: `https://www.espn.com/soccer/match/_/gameId/${eventId}`,
  };
}
