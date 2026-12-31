import {
  LiveKeyEvent,
  LiveMatch,
  LiveMatchState,
  LiveMatchStatsResponse,
  LiveTeamStats,
} from '../types/live';
import { safeHttpsUrl } from './liveMatchParser';

const LIVESCORE_LOGO_BASE = 'https://lsm-static-prod.livescore.com/medium/';

/**
 * Converts LiveScore `Esd` numeric timestamp (YYYYMMDDHHmmss) already localized
 * to GMT+7 (when queried with `/7`) into a standard UTC ISO string.
 */
export function parseLivescoreDateISO(esd: unknown): string {
  const s = String(esd ?? '').trim();
  if (!/^\d{14}$/.test(s)) return '';
  const iso = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}+07:00`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

export function mapLivescoreState(rawEps: unknown): {
  state: LiveMatchState;
  detail: string;
  displayClock: string;
} {
  const eps = String(rawEps ?? '').trim();
  const up = eps.toUpperCase();

  if (!eps || up === 'NS' || up === 'TBA') {
    return { state: 'SCHEDULED', detail: 'Scheduled', displayClock: '' };
  }
  if (up === 'HT') {
    return { state: 'HT', detail: 'HT', displayClock: 'HT' };
  }
  if (up === 'FT' || up === 'AET' || up === 'AP' || up === 'AFTER ET' || up === 'AFTER PENS') {
    return { state: 'FT', detail: eps, displayClock: '' };
  }
  if (up.includes('POSTP') || up.includes('CANC') || up.includes('ABD') || up.includes('DELAY') || up.includes('INT')) {
    return { state: 'POSTPONED', detail: eps, displayClock: '' };
  }
  // Numeric running clock like "62'", "45+2'", "LIVE", "1H", "2H"
  return { state: 'LIVE', detail: eps, displayClock: eps };
}

function toNumOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function buildScoreLogo(img: unknown): string {
  const s = typeof img === 'string' ? img.trim().replace(/^\/+/, '') : '';
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return safeHttpsUrl(s);
  return safeHttpsUrl(`${LIVESCORE_LOGO_BASE}${s}`);
}

export function parseLivescoreBoard(payload: unknown): LiveMatch[] {
  if (!payload || typeof payload !== 'object') return [];
  const stages = (payload as { Stages?: unknown }).Stages;
  if (!Array.isArray(stages)) return [];

  const results: LiveMatch[] = [];
  for (const rawStage of stages) {
    if (!rawStage || typeof rawStage !== 'object') continue;
    const stage = rawStage as Record<string, unknown>;
    const country = String(stage.Cnm ?? 'Global').trim();
    const stageName = String(stage.Snm ?? 'Football').trim();
    const ccd = String(stage.Ccd ?? 'world').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-');
    const scd = String(stage.Scd ?? 'league').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-');
    const leagueSlug = `ls.${ccd}.${scd}`;
    const leagueName = country && !stageName.toLowerCase().includes(country.toLowerCase())
      ? `${country} — ${stageName}`
      : stageName;

    const events = Array.isArray(stage.Events) ? stage.Events : [];
    for (const rawEv of events) {
      if (!rawEv || typeof rawEv !== 'object') continue;
      const ev = rawEv as Record<string, unknown>;
      const eid = String(ev.Eid ?? '').trim();
      if (!/^\d+$/.test(eid)) continue;

      const t1 = ((ev.T1 as Array<Record<string, unknown>> | undefined) ?? [])[0] ?? {};
      const t2 = ((ev.T2 as Array<Record<string, unknown>> | undefined) ?? [])[0] ?? {};
      const homeTeam = String(t1.Nm ?? 'Home').trim();
      const awayTeam = String(t2.Nm ?? 'Away').trim();

      const { state, detail, displayClock } = mapLivescoreState(ev.Eps);
      const isActiveOrDone = state === 'LIVE' || state === 'HT' || state === 'FT';

      results.push({
        eventId: `ls-${eid}`,
        leagueId: `${ccd}.${scd}`,
        leagueSlug,
        leagueName,
        leagueShort: stageName,
        country: country || 'Global',
        kickoffISO: parseLivescoreDateISO(ev.Esd),
        state,
        stateDetail: detail,
        displayClock,
        venue: '',
        homeTeamId: t1.ID ? String(t1.ID) : '',
        awayTeamId: t2.ID ? String(t2.ID) : '',
        homeTeam,
        awayTeam,
        homeAbbr: String(t1.Abr ?? homeTeam.slice(0, 3).toUpperCase()),
        awayAbbr: String(t2.Abr ?? awayTeam.slice(0, 3).toUpperCase()),
        homeLogo: buildScoreLogo(t1.Img),
        awayLogo: buildScoreLogo(t2.Img),
        homeForm: '',
        awayForm: '',
        homeScore: isActiveOrDone ? toNumOrNull(ev.Tr1) : null,
        awayScore: isActiveOrDone ? toNumOrNull(ev.Tr2) : null,
        htHome: isActiveOrDone ? toNumOrNull(ev.Trh1) : null,
        htAway: isActiveOrDone ? toNumOrNull(ev.Trh2) : null,
        odds: null,
        sourceUrl: `https://www.livescore.com/en/football/${ccd}/${scd}/`,
      });
    }
  }
  return results;
}

function normTeamToken(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(fc|afc|cf|sc|ac|as|fk|cd|ud|club|united|city)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function teamsRoughlyMatch(a: string, b: string): boolean {
  const na = normTeamToken(a);
  const nb = normTeamToken(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 4 && nb.length >= 4 && (na.includes(nb) || nb.includes(na))) return true;
  return false;
}

/**
 * Merges ESPN global matches (which include real DraftKings odds & W-D-L form)
 * with LiveScore global matches (which include Wales JD Cymru Premier, Egypt
 * Premier League / Cup / 2. Div A, EPL, Scotland, Morocco, Iraq, Oman, etc.).
 * Never duplicates fixtures playing on the same day.
 */
export function mergeGlobalMatches(
  espnMatches: LiveMatch[],
  livescoreMatches: LiveMatch[]
): LiveMatch[] {
  const merged: LiveMatch[] = espnMatches.map((m) => ({ ...m }));

  for (const ls of livescoreMatches) {
    const existing = merged.find(
      (em) =>
        teamsRoughlyMatch(em.homeTeam, ls.homeTeam) &&
        teamsRoughlyMatch(em.awayTeam, ls.awayTeam)
    );
    if (existing) {
      // Enrich ESPN entry with missing logo/scores/HT without losing odds/form
      if (!existing.homeLogo && ls.homeLogo) existing.homeLogo = ls.homeLogo;
      if (!existing.awayLogo && ls.awayLogo) existing.awayLogo = ls.awayLogo;
      if (existing.htHome === null && ls.htHome !== null) existing.htHome = ls.htHome;
      if (existing.htAway === null && ls.htAway !== null) existing.htAway = ls.htAway;
      continue;
    }
    merged.push(ls);
  }

  return merged;
}

function emptyStats(): LiveTeamStats {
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

function mapLsTeamStat(raw: Record<string, unknown> | undefined): LiveTeamStats {
  if (!raw) return emptyStats();
  const shon = toNumOrNull(raw.Shon);
  const shof = toNumOrNull(raw.Shof);
  const shbl = toNumOrNull(raw.Shbl);
  const totalShots =
    shon !== null || shof !== null || shbl !== null
      ? (shon ?? 0) + (shof ?? 0) + (shbl ?? 0)
      : toNumOrNull(raw.Goa);
  const yc = toNumOrNull(raw.Ycs);
  const yrc = toNumOrNull(raw.YRcs);
  const rc = toNumOrNull(raw.Rcs);
  return {
    possessionPct: toNumOrNull(raw.Pss),
    totalShots,
    shotsOnTarget: shon,
    corners: toNumOrNull(raw.Cos),
    yellowCards: yc,
    redCards: rc !== null || yrc !== null ? (rc ?? 0) + (yrc ?? 0) : null,
    fouls: toNumOrNull(raw.Fls),
    offsides: toNumOrNull(raw.Ofs),
    saves: toNumOrNull(raw.Gks),
    accuratePasses: null,
    totalPasses: null,
  };
}

export function parseLivescoreSummary(
  statsPayload: unknown,
  incidentsPayload: unknown,
  leagueSlug: string,
  eventId: string,
  homeTeam = 'Home',
  awayTeam = 'Away'
): LiveMatchStatsResponse {
  const statArr = Array.isArray((statsPayload as { Stat?: unknown })?.Stat)
    ? ((statsPayload as { Stat: Array<Record<string, unknown>> }).Stat)
    : [];
  const homeRaw = statArr.find((s) => Number(s.Tnb) === 1);
  const awayRaw = statArr.find((s) => Number(s.Tnb) === 2);

  const incObj = (incidentsPayload ?? {}) as Record<string, unknown>;
  const htHome = toNumOrNull(incObj.Trh1);
  const htAway = toNumOrNull(incObj.Trh2);

  const keyEvents: LiveKeyEvent[] = [];
  const incsByHalf = (incObj.Incs ?? {}) as Record<string, Array<Record<string, unknown>>>;
  for (const halfKey of ['1', '2']) {
    const items = Array.isArray(incsByHalf[halfKey]) ? incsByHalf[halfKey] : [];
    for (const item of items) {
      const min = item.Min !== undefined ? `${item.Min}'` : '';
      const nm = Number(item.Nm);
      const teamName = nm === 1 ? homeTeam : nm === 2 ? awayTeam : '';
      const sub = Array.isArray(item.Incs) ? (item.Incs as Array<Record<string, unknown>>) : [];
      const itCode = Number(item.IT ?? sub[0]?.IT ?? 0);
      const scorer = String(item.Pn ?? sub[0]?.Pn ?? item.Ln ?? '').trim();
      const scoreArr = Array.isArray(item.Sc) ? item.Sc : null;
      const scText = scoreArr && scoreArr.length === 2 ? ` (${scoreArr[0]}-${scoreArr[1]})` : '';

      // LiveScore incident types: 36/37/39 = goal/pen/og, 43 = yellow, 44/45 = 2nd yellow/red
      const isGoal = itCode === 36 || itCode === 37 || itCode === 39 || (scoreArr !== null && scoreArr.length === 2 && itCode !== 43 && itCode !== 44 && itCode !== 45);
      const isYellow = itCode === 43;
      const isRed = itCode === 44 || itCode === 45;
      if (!isGoal && !isYellow && !isRed) continue;

      const label = isGoal ? `Goal${scText}` : isRed ? 'Red Card' : 'Yellow Card';
      keyEvents.push({
        clock: min,
        type: label,
        team: teamName,
        text: `${label}${scorer ? ` — ${scorer}` : ''}${teamName ? ` (${teamName})` : ''}`,
        isGoal,
        isYellow,
        isRed,
      });
    }
  }

  return {
    eventId,
    leagueSlug,
    fetchedAt: new Date().toISOString(),
    homeTeam,
    awayTeam,
    htHome,
    htAway,
    homeStats: mapLsTeamStat(homeRaw),
    awayStats: mapLsTeamStat(awayRaw),
    keyEvents: keyEvents.slice(0, 40),
    sourceUrl: `https://www.livescore.com/en/football/`,
  };
}

export interface LivescoreStarterCandidate {
  id: string;
  name: string;
  position: string;
  jersey: string;
  teamName: string;
  teamLogo: string;
  rating: number | null;
  isOutfield: boolean;
}

/**
 * Extracts real Starting XI players from LiveScore lineups JSON, ranking
 * outfield stars with highest match rating first for action-photo lookup.
 */
export function extractLivescoreStarters(
  lineupsPayload: unknown,
  match: LiveMatch
): LivescoreStarterCandidate[] {
  if (!lineupsPayload || typeof lineupsPayload !== 'object') return [];
  const lu = (lineupsPayload as { Lu?: unknown }).Lu;
  if (!Array.isArray(lu)) return [];

  const candidates: LivescoreStarterCandidate[] = [];
  for (const side of lu) {
    if (!side || typeof side !== 'object') continue;
    const s = side as Record<string, unknown>;
    const tnb = Number(s.Tnb);
    const teamName = tnb === 1 ? match.homeTeam : match.awayTeam;
    const teamLogo = tnb === 1 ? match.homeLogo : match.awayLogo;
    const players = Array.isArray(s.Ps) ? (s.Ps as Array<Record<string, unknown>>) : [];

    // First 11 players in LiveScore `Ps` are the actual Starting XI
    for (const pl of players.slice(0, 11)) {
      const fn = String(pl.Fn ?? '').trim();
      const ln = String(pl.Ln ?? '').trim();
      const fullName = `${fn} ${ln}`.trim();
      if (!fullName) continue;
      const posNum = Number(pl.Pos ?? 0);
      const posName = String(pl.Pon ?? '').trim();
      const rtRaw = (pl.Rating as { Rt?: unknown } | undefined)?.Rt;
      const rating = toNumOrNull(rtRaw);
      candidates.push({
        id: `ls-p-${pl.Aid ?? pl.Pid ?? fullName.toLowerCase().replace(/\s+/g, '-')}`,
        name: fullName,
        position: posName || (posNum === 1 ? 'GK' : posNum === 2 ? 'DF' : posNum === 3 ? 'MF' : 'FW'),
        jersey: pl.Snu !== undefined ? String(pl.Snu) : '',
        teamName,
        teamLogo,
        rating,
        isOutfield: posNum !== 1,
      });
    }
  }

  return candidates.sort((a, b) => {
    if (a.isOutfield !== b.isOutfield) return a.isOutfield ? -1 : 1;
    return (b.rating ?? 0) - (a.rating ?? 0);
  });
}
