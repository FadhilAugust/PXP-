import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import {
  ALLOWED_LEAGUE_SLUGS,
  FeaturedPlayer,
  FeaturedPlayersResponse,
  LIVE_LEAGUES,
  LiveFeedResponse,
  LiveMatch,
  LiveMatchStatsResponse,
} from './src/types/live';
import {
  extractFeaturedPlayersFromSummary,
  extractFeaturedPlayersFromTeamRoster,
  extractLeagueMetaFromSummary,
  parseEspnScoreboard,
  parseEspnSummary,
  safeHttpsUrl,
} from './src/lib/liveMatchParser';
import {
  extractLivescoreStarters,
  mergeGlobalMatches,
  parseLivescoreBoard,
  parseLivescoreSummary,
} from './src/lib/livescoreParser';

const PORT = 3000;
const app = express();
app.use(express.json({ limit: '12mb' }));

// Shared server-side Gemini client (never exposed to browser)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Simple short-lived caches to stay fast and polite to upstream endpoints
const scoreboardCache = new Map<string, { expiresAt: number; payload: LiveFeedResponse }>();
const statsCache = new Map<string, { expiresAt: number; payload: LiveMatchStatsResponse }>();
const rawSummaryCache = new Map<string, { expiresAt: number; payload: unknown }>();
const leagueMetaCache = new Map<string, { slug: string; name: string; shortName: string }>();
const featuredPlayersCache = new Map<string, { expiresAt: number; payload: FeaturedPlayersResponse }>();
const wikiActionPhotoCache = new Map<
  string,
  { expiresAt: number; result: { url: string; isLandscape: boolean } | null }
>();

const SAFE_LEAGUE_SLUG_RE = /^[a-z0-9._-]+$/i;

// Map numeric league IDs to real country/group labels when matching known leagues
const KNOWN_LEAGUE_BY_SLUG = new Map(LIVE_LEAGUES.map((l) => [l.slug, l]));

async function fetchSummaryCached(eventId: string, timeoutMs = 6000): Promise<unknown> {
  const cached = rawSummaryCache.get(eventId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.payload;
  }
  const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/all/summary?event=${eventId}`;
  const json = await fetchJsonWithTimeout(url, timeoutMs);
  rawSummaryCache.set(eventId, { expiresAt: Date.now() + 25_000, payload: json });
  return json;
}

const BAD_PHOTO_TEXT_RE =
  /\b(fan|fans|crowd|supporter|supporters|ultras|tifo|spectator|spectators|audience|arriving|arrival|arrive|prior to|before the match|after the match|post[- ]?match|pre[- ]?match|leaving|outside|street|walking|family|child|children|kid|kids|son|daughter|baby|wife|girlfriend|partner|fiancee|wedding|selfie|autograph|signing|press|conference|interview|award|trophy|ceremony|medal|parade|bus|bench|dugout|dressing|locker|training|warmup|warm-up|warm_up|warming up|stadiums?|arena|stand|stands|banner|banners|flag|flags|manager|coach|referee|kit|jersey|shirt|logo|crest|badge|emblem|signature|statue|mural|collage|cartoon|illustration|painting|stamp|poster|map|chart|graph|screenshot|fifa|pes|svg)\b/i;

const POSITIVE_MATCH_DESC_RE =
  /\b(during|playing for|playing against|in a match|in the match|in action|lors du match|match between|against|versus|\bv\b|\bvs\b|world cup|premier league|champions league|europa league|fa cup|carabao|bundesliga|la liga|serie a|ligue 1|eredivisie|testspiel|freundschaftsspiel|qualifier|derby|fixture|kick|goal|celebrat|dribbl|tackl|shoot|heading)\b/i;

function normalizeFold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function titleMatchesPlayer(title: string, playerName: string): boolean {
  const normTitle = normalizeFold(title);
  const tokens = normalizeFold(playerName)
    .split(/\s+/)
    .filter(
      (t) =>
        t.length >= 3 &&
        !['van', 'den', 'der', 'de', 'del', 'dos', 'das', 'the', 'jun', 'jr'].includes(t)
    );
  if (tokens.length === 0) return false;
  const last = tokens[tokens.length - 1];
  if (normTitle.includes(last)) return true;
  if (tokens.length >= 2) {
    return tokens.every((t) => normTitle.includes(t));
  }
  return false;
}

interface CommonsPageImage {
  title?: string;
  imageinfo?: Array<{
    url?: string;
    thumburl?: string;
    width?: number;
    height?: number;
    mime?: string;
    extmetadata?: {
      ImageDescription?: { value?: string };
      Categories?: { value?: string };
    };
  }>;
}

function scoreMatchActionCandidate(
  title: string,
  ii: NonNullable<CommonsPageImage['imageinfo']>[number],
  playerName: string
): { url: string; isLandscape: boolean; score: number } | null {
  if (ii.mime !== 'image/jpeg') return null;
  const w = Number(ii.width ?? 0);
  const h = Number(ii.height ?? 0);
  if (w < 600 || h < 600) return null;
  const ratio = w / h;
  if (ratio < 0.52 || ratio > 2.15) return null;

  const cleanTitle = title.replace(/^File:/i, '');
  const descText = String(ii.extmetadata?.ImageDescription?.value ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);
  const catText = String(ii.extmetadata?.Categories?.value ?? '').slice(0, 400);

  // Reject any photo of fans, crowd, family, arriving outside, street, stadium exteriors, training, press, awards
  if (BAD_PHOTO_TEXT_RE.test(cleanTitle)) return null;
  if (BAD_PHOTO_TEXT_RE.test(descText)) return null;
  if (/\b(spectators|football fans|supporters|crowd|arrivals|families|children|stadiums|training)\b/i.test(catText)) {
    return null;
  }

  // Must actually name the player in filename OR ImageDescription (never random gallery shot!)
  const matchesPlayer =
    titleMatchesPlayer(cleanTitle, playerName) || titleMatchesPlayer(descText, playerName);
  if (!matchesPlayer) return null;

  const hasMatchProof =
    POSITIVE_MATCH_DESC_RE.test(descText) || /\b(v|vs|versus)\b/i.test(cleanTitle);

  const isLandscape = ratio >= 1.18 && w >= 1000;
  let score = 0;

  if (hasMatchProof) score += 120;
  else score -= 40; // Strongly deprioritize unverified photos without match context

  if (isLandscape) score += 80;
  else if (ratio >= 0.64) score += 20;

  if (/\b(2024|2025|2026)\b/.test(`${cleanTitle} ${descText}`)) score += 35;
  else if (/\b(2021|2022|2023)\b/.test(`${cleanTitle} ${descText}`)) score += 15;

  if (!/\band\b|,/i.test(cleanTitle)) score += 25; // Prefer solo player shot
  if (/\b(cropped)\b/i.test(cleanTitle)) score += hasMatchProof && !isLandscape ? 5 : -10;
  if (w >= 1400) score += 15;

  // Reject photos without match proof unless it's a very clean portrait/action filename with player name
  if (score < 20) return null;

  const candidateUrl = safeHttpsUrl(ii.thumburl || ii.url || '');
  if (!candidateUrl) return null;

  return { url: candidateUrl, isLandscape, score };
}

/**
 * Fetches a verified real in-match playing photo of a football player.
 * Prioritizes Wikipedia-curated player article images & Commons photos whose
 * description confirms ON-PITCH MATCH PLAY (strictly rejecting fans, family,
 * arriving/street shots, awards, training, and logos).
 */
async function fetchWikiActionPhoto(
  playerName: string
): Promise<{ url: string; isLandscape: boolean } | null> {
  const cleanName = playerName.trim();
  if (!cleanName || cleanName.length < 4) return null;
  const key = cleanName.toLowerCase();
  const cached = wikiActionPhotoCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.result;

  const headers = {
    Accept: 'application/json',
    'User-Agent': 'PXPSportsTerminal/1.0 (https://localhost)',
  };

  try {
    // 1. Verify footballer identity & pull list of Wikipedia article JPEG images in ONE call
    const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
      cleanName
    )}&prop=extracts|description|images&exintro=1&explaintext=1&exchars=260&imlimit=12&format=json&redirects=1`;
    const wCtrl = new AbortController();
    const wTimer = setTimeout(() => wCtrl.abort(), 4000);
    let wJson: {
      query?: {
        pages?: Record<
          string,
          {
            missing?: string;
            description?: string;
            extract?: string;
            images?: Array<{ title?: string }>;
          }
        >;
      };
    } | null = null;
    try {
      const resp = await fetch(wikiUrl, { signal: wCtrl.signal, headers });
      if (resp.ok) wJson = await resp.json();
    } finally {
      clearTimeout(wTimer);
    }

    const pageObj = Object.values(wJson?.query?.pages ?? {})[0];
    if (!pageObj || pageObj.missing !== undefined) {
      wikiActionPhotoCache.set(key, { expiresAt: Date.now() + 86_400_000, result: null });
      return null;
    }

    const desc = String(pageObj.description ?? '').toLowerCase();
    const extract = String(pageObj.extract ?? '').toLowerCase();
    const isFootballer =
      desc.includes('football') ||
      desc.includes('soccer') ||
      extract.includes('footballer') ||
      extract.includes('soccer player');
    if (!isFootballer) {
      wikiActionPhotoCache.set(key, { expiresAt: Date.now() + 86_400_000, result: null });
      return null;
    }

    const articleFileTitles = (pageObj.images ?? [])
      .map((im) => String(im.title ?? ''))
      .filter((t) => /^File:.*\.jpe?g$/i.test(t) && !BAD_PHOTO_TEXT_RE.test(t))
      .slice(0, 6);

    let best: { url: string; isLandscape: boolean; score: number } | null = null;

    // 2. Batch-inspect all Wikipedia article JPEG files on Commons (checks ImageDescription & exact resolution!)
    if (articleFileTitles.length > 0) {
      const infoUrl = `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(
        articleFileTitles.join('|')
      )}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1600&format=json`;
      const iCtrl = new AbortController();
      const iTimer = setTimeout(() => iCtrl.abort(), 4500);
      try {
        const resp = await fetch(infoUrl, { signal: iCtrl.signal, headers });
        if (resp.ok) {
          const iJson = (await resp.json()) as {
            query?: { pages?: Record<string, CommonsPageImage> };
          };
          for (const cp of Object.values(iJson?.query?.pages ?? {})) {
            const ii = cp.imageinfo?.[0];
            if (!ii || !cp.title) continue;
            const scored = scoreMatchActionCandidate(cp.title, ii, cleanName);
            if (scored && (!best || scored.score > best.score)) {
              best = scored;
            }
          }
        }
      } finally {
        clearTimeout(iTimer);
      }
    }

    // 3. Also search Commons explicitly for ON-PITCH match shots (`"Name" v` / `"Name" match`) only if no landscape match shot found yet
    if (!best || !best.isLandscape) {
      const commonsUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=10&gsrsearch=${encodeURIComponent(
        `${cleanName} v`
      )}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1600&format=json`;
      const cCtrl = new AbortController();
      const cTimer = setTimeout(() => cCtrl.abort(), 4500);
      try {
        const resp = await fetch(commonsUrl, { signal: cCtrl.signal, headers });
        if (resp.ok) {
          const cJson = (await resp.json()) as {
            query?: { pages?: Record<string, CommonsPageImage> };
          };
          for (const cp of Object.values(cJson?.query?.pages ?? {})) {
            const ii = cp.imageinfo?.[0];
            if (!ii || !cp.title) continue;
            const scored = scoreMatchActionCandidate(cp.title, ii, cleanName);
            if (scored && scored.score >= 120 && (!best || scored.score > best.score)) {
              best = scored;
            }
          }
        }
      } finally {
        clearTimeout(cTimer);
      }
    }

    const result = best ? { url: best.url, isLandscape: best.isLandscape } : null;
    wikiActionPhotoCache.set(key, { expiresAt: Date.now() + 86_400_000, result });
    return result;
  } catch {
    wikiActionPhotoCache.set(key, { expiresAt: Date.now() + 600_000, result: null });
    return null;
  }
}

function sortLiveMatches(matches: LiveMatch[]): LiveMatch[] {
  const rank: Record<LiveMatch['state'], number> = {
    LIVE: 0,
    HT: 1,
    SCHEDULED: 2,
    FT: 3,
    POSTPONED: 4,
  };
  return matches.sort((a, b) => {
    if (rank[a.state] !== rank[b.state]) return rank[a.state] - rank[b.state];
    return a.kickoffISO.localeCompare(b.kickoffISO);
  });
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 6000): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    return await resp.json();
  } finally {
    clearTimeout(timer);
  }
}

function defaultTodayYYYYMMDD(): string {
  // Default to WIB (Asia/Jakarta) calendar date so Indonesian users see "today's" slate immediately
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(new Date()).replace(/-/g, '');
}

// --- Real-time Football Scoreboard Proxy (ALL global ESPN soccer leagues) ---
app.get('/api/live-matches', async (req, res) => {
  try {
    const rawDate = String(req.query.date ?? '').trim();
    const date = /^\d{8}$/.test(rawDate) ? rawDate : defaultTodayYYYYMMDD();
    const rawLeagues = String(req.query.leagues ?? 'all').trim();
    const forceRefresh = req.query.force === '1';

    const cacheKey = `${date}|${rawLeagues}`;
    const cached = scoreboardCache.get(cacheKey);
    if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
      res.json(cached.payload);
      return;
    }

    const matches: LiveMatch[] = [];
    const errors: Array<{ league: string; message: string }> = [];
    let leaguesScanned: string[] = [];

    if (rawLeagues === 'all') {
      // Fetch ESPN global feed (with DraftKings odds & W-D-L form) AND LiveScore global feed
      // (which covers Wales JD Cymru Premier, Egypt Premier League/Cup/2. Div A, EPL, Scotland, Morocco, etc.) in parallel
      const espnUrl = `https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=${date}`;
      const lsUrl = `https://prod-public-api.livescore.com/v1/api/app/date/soccer/${date}/7?MD=1`;

      const [espnRes, lsRes] = await Promise.allSettled([
        fetchJsonWithTimeout(espnUrl, 8000),
        fetchJsonWithTimeout(lsUrl, 8000),
      ]);

      const espnParsed =
        espnRes.status === 'fulfilled' ? parseEspnScoreboard(espnRes.value, null) : [];
      const lsParsed =
        lsRes.status === 'fulfilled' ? parseLivescoreBoard(lsRes.value) : [];

      if (espnRes.status === 'rejected') {
        errors.push({
          league: 'ESPN Global',
          message: espnRes.reason instanceof Error ? espnRes.reason.message : 'Upstream error',
        });
      }
      if (lsRes.status === 'rejected') {
        errors.push({
          league: 'LiveScore Global',
          message: lsRes.reason instanceof Error ? lsRes.reason.message : 'Upstream error',
        });
      }

      // Resolve exact ESPN league names & slugs once per unique leagueId (cached in memory)
      const sampleByLeagueId = new Map<string, string>();
      for (const m of espnParsed) {
        if (m.leagueId && !leagueMetaCache.has(m.leagueId) && !sampleByLeagueId.has(m.leagueId)) {
          sampleByLeagueId.set(m.leagueId, m.eventId);
        }
      }

      const toResolve = Array.from(sampleByLeagueId.entries()).slice(0, 18);
      if (toResolve.length > 0) {
        await Promise.allSettled(
          toResolve.map(async ([leagueId, sampleEventId]) => {
            const sum = await fetchSummaryCached(sampleEventId, 5000);
            const meta = extractLeagueMetaFromSummary(sum);
            if (meta) leagueMetaCache.set(leagueId, meta);
          })
        );
      }

      for (const m of espnParsed) {
        if (m.leagueId) {
          const meta = leagueMetaCache.get(m.leagueId);
          if (meta) {
            const known = KNOWN_LEAGUE_BY_SLUG.get(meta.slug);
            m.leagueSlug = meta.slug;
            m.leagueName = meta.name;
            m.leagueShort = known?.shortName || meta.shortName;
            m.country = known?.country || 'Global';
          }
        }
      }

      const combined = mergeGlobalMatches(espnParsed, lsParsed);
      const leagueNamesSeen = new Set<string>();
      for (const m of combined) {
        leagueNamesSeen.add(m.leagueShort);
        matches.push(m);
      }
      leaguesScanned = Array.from(leagueNamesSeen);

      if (combined.length === 0 && espnRes.status === 'rejected' && lsRes.status === 'rejected') {
        res.status(502).json({
          error: 'Gagal terhubung ke sumber jadwal live ESPN & LiveScore. Silakan coba beberapa saat lagi.',
          errors,
        });
        return;
      }
    } else {
      let targetLeagues = LIVE_LEAGUES;
      if (rawLeagues === 'top5') {
        targetLeagues = LIVE_LEAGUES.filter((l) => l.group === 'TOP5');
      } else if (rawLeagues === 'europe') {
        targetLeagues = LIVE_LEAGUES.filter((l) => l.group === 'EUROPE' || l.group === 'TOP5');
      } else {
        const requested = rawLeagues
          .split(',')
          .map((s) => s.trim())
          .filter((s) => ALLOWED_LEAGUE_SLUGS.has(s) || (SAFE_LEAGUE_SLUG_RE.test(s) && !s.startsWith('id.')));
        if (requested.length > 0) {
          const knownMatches = LIVE_LEAGUES.filter((l) => requested.includes(l.slug));
          const customSlugs = requested.filter((s) => !ALLOWED_LEAGUE_SLUGS.has(s));
          targetLeagues = [
            ...knownMatches,
            ...customSlugs.map((slug) => ({
              slug,
              name: slug.toUpperCase(),
              shortName: slug.toUpperCase(),
              country: 'Global',
              group: 'OTHER' as const,
            })),
          ];
        }
      }

      const results = await Promise.allSettled(
        targetLeagues.map(async (league) => {
          const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${league.slug}/scoreboard?dates=${date}`;
          const json = await fetchJsonWithTimeout(url, 6000);
          return { league, matches: parseEspnScoreboard(json, league) };
        })
      );

      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        if (r.status === 'fulfilled') {
          matches.push(...r.value.matches);
        } else {
          errors.push({
            league: targetLeagues[i].shortName,
            message: r.reason instanceof Error ? r.reason.message : 'Upstream error',
          });
        }
      }

      if (matches.length === 0 && errors.length === targetLeagues.length) {
        res.status(502).json({
          error: 'Gagal terhubung ke sumber jadwal live ESPN. Silakan coba beberapa saat lagi.',
          errors,
        });
        return;
      }
      leaguesScanned = targetLeagues.map((l) => l.shortName);
    }

    sortLiveMatches(matches);

    const payload: LiveFeedResponse = {
      fetchedAt: new Date().toISOString(),
      date,
      source: 'LiveScore + ESPN Global Soccer API',
      leaguesScanned,
      errors,
      matches,
    };

    scoreboardCache.set(cacheKey, { expiresAt: Date.now() + 20_000, payload });
    res.json(payload);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Internal server error',
    });
  }
});

// --- Real-time Match Summary / Boxscore Stats (supports LiveScore ls-* & ALL ESPN leagues) ---
app.get('/api/live-matches/:leagueSlug/:eventId/stats', async (req, res) => {
  try {
    const leagueSlug = String(req.params.leagueSlug ?? '').trim();
    const eventId = String(req.params.eventId ?? '').trim();

    if (!SAFE_LEAGUE_SLUG_RE.test(leagueSlug) || !/^(?:ls-)?\d+$/.test(eventId)) {
      res.status(400).json({ error: 'Parameter leagueSlug atau eventId tidak valid.' });
      return;
    }

    const cacheKey = `${leagueSlug}|${eventId}`;
    const cached = statsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.payload);
      return;
    }

    let payload: LiveMatchStatsResponse;
    if (eventId.startsWith('ls-')) {
      const eid = eventId.slice(3);
      const [stRes, incRes] = await Promise.allSettled([
        fetchJsonWithTimeout(`https://prod-public-api.livescore.com/v1/api/app/statistics/soccer/${eid}?MD=1`, 6000),
        fetchJsonWithTimeout(`https://prod-public-api.livescore.com/v1/api/app/incidents/soccer/${eid}?MD=1`, 6000),
      ]);
      const stJson = stRes.status === 'fulfilled' ? stRes.value : {};
      const incJson = incRes.status === 'fulfilled' ? incRes.value : {};
      payload = parseLivescoreSummary(stJson, incJson, leagueSlug, eventId);
    } else {
      const json = await fetchSummaryCached(eventId, 6000);
      const meta = extractLeagueMetaFromSummary(json);
      payload = parseEspnSummary(json, meta?.slug || leagueSlug, eventId);
    }

    statsCache.set(cacheKey, { expiresAt: Date.now() + 15_000, payload });
    res.json(payload);
  } catch (err) {
    res.status(502).json({
      error: `Gagal mengambil statistik laga: ${err instanceof Error ? err.message : 'Upstream error'}`,
    });
  }
});

// --- Real Players Playing Tonight / Selected Date (REAL IN-MATCH ACTION PHOTOS first!) ---
app.get('/api/featured-players', async (req, res) => {
  try {
    const rawDate = String(req.query.date ?? '').trim();
    const date = /^\d{8}$/.test(rawDate) ? rawDate : defaultTodayYYYYMMDD();
    const rawEventId = String(req.query.eventId ?? '').trim();
    const preferredEventId = /^(?:ls-)?\d+$/.test(rawEventId) ? rawEventId : '';

    const cacheKey = `${date}|${preferredEventId || 'any'}`;
    const cached = featuredPlayersCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.payload);
      return;
    }

    // Grab the merged global matches for `date`
    const sbCached = scoreboardCache.get(`${date}|all`);
    let matches: LiveMatch[] = [];
    if (sbCached && sbCached.expiresAt > Date.now()) {
      matches = sbCached.payload.matches;
    } else {
      const [espnRes, lsRes] = await Promise.allSettled([
        fetchJsonWithTimeout(`https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=${date}`, 7000),
        fetchJsonWithTimeout(`https://prod-public-api.livescore.com/v1/api/app/date/soccer/${date}/7?MD=1`, 7000),
      ]);
      const espnParsed = espnRes.status === 'fulfilled' ? parseEspnScoreboard(espnRes.value, null) : [];
      const lsParsed = lsRes.status === 'fulfilled' ? parseLivescoreBoard(lsRes.value) : [];
      matches = sortLiveMatches(mergeGlobalMatches(espnParsed, lsParsed));
    }

    // Prioritize preferred eventId first, then top-flight LiveScore matches (real lineups!) + ESPN matches
    const ordered: LiveMatch[] = [];
    if (preferredEventId) {
      const found = matches.find((m) => m.eventId === preferredEventId);
      if (found) ordered.push(found);
    }
    const bigFirst = [...matches].sort((a, b) => {
      const score = (m: LiveMatch) => {
        const ln = `${m.country} ${m.leagueName}`.toLowerCase();
        if (ln.includes('premier league') && ln.includes('england')) return 0;
        if (ln.includes('la liga') || ln.includes('serie a') || ln.includes('bundesliga') || ln.includes('ligue 1')) return 1;
        if (ln.includes('saudi') || ln.includes('scotland') || ln.includes('portugal')) return 2;
        if (ln.includes('wales') || ln.includes('cymru') || ln.includes('egypt')) return 3;
        return 4;
      };
      return score(a) - score(b);
    });
    for (const m of bigFirst) {
      if (m.eventId !== preferredEventId) ordered.push(m);
      if (ordered.length >= 10) break;
    }

    const players: FeaturedPlayer[] = [];
    const seen = new Set<string>();
    const addUnique = (arr: FeaturedPlayer[]) => {
      for (const pl of arr) {
        const nameKey = pl.name.trim().toLowerCase();
        if (seen.has(pl.id) || seen.has(nameKey)) continue;
        seen.add(pl.id);
        seen.add(nameKey);
        players.push(pl);
      }
    };

    // 1. Pull real Starting XI players from LiveScore lineups and fetch REAL in-match action photos
    const lsOrdered = ordered.filter((m) => m.eventId.startsWith('ls-')).slice(0, 5);
    const starterHits: Array<{ cand: ReturnType<typeof extractLivescoreStarters>[number]; match: LiveMatch }> = [];
    const lsLineupResults = await Promise.allSettled(
      lsOrdered.map(async (m) => {
        const eid = m.eventId.slice(3);
        const luJson = await fetchJsonWithTimeout(
          `https://prod-public-api.livescore.com/v1/api/app/lineups/soccer/${eid}?MD=1`,
          5000
        );
        return { m, starters: extractLivescoreStarters(luJson, m) };
      })
    );

    for (const r of lsLineupResults) {
      if (r.status === 'fulfilled') {
        for (const cand of r.value.starters.slice(0, 5)) {
          starterHits.push({ cand, match: r.value.m });
        }
      }
    }

    // Look up crisp real in-match action photos via Wikimedia Commons / Wikipedia (capped to 10 fast lookups)
    const wikiLookupTargets = starterHits.slice(0, 10);
    if (wikiLookupTargets.length > 0) {
      const actionRes = await Promise.allSettled(
        wikiLookupTargets.map(async ({ cand, match }) => {
          const hit = await fetchWikiActionPhoto(cand.name);
          if (!hit) return null;
          return {
            id: cand.id,
            name: cand.name,
            position: cand.position,
            jersey: cand.jersey,
            teamName: cand.teamName,
            teamLogo: cand.teamLogo,
            leagueName: match.leagueName,
            eventId: match.eventId,
            matchLabel: `${match.homeTeam} vs ${match.awayTeam}`,
            matchState: match.state,
            kickoffISO: match.kickoffISO,
            statHighlight: cand.rating
              ? `Starter XI · Rating ${cand.rating.toFixed(1)}`
              : 'Starter XI',
            headshotUrl: hit.url,
            photoStyle: (hit.isLandscape ? 'ACTION' : 'CUTOUT') as 'ACTION' | 'CUTOUT',
            sourceUrl: match.sourceUrl,
          };
        })
      );
      for (const r of actionRes) {
        if (r.status === 'fulfilled' && r.value) addUnique([r.value]);
      }
    }

    // 2. Also grab ESPN matchday summaries (and upgrade them with real in-match action photos when available!)
    const espnOrdered = ordered.filter((m) => /^\d+$/.test(m.eventId)).slice(0, 5);
    if (players.length < 10 && espnOrdered.length > 0) {
      const sumResults = await Promise.allSettled(
        espnOrdered.map(async (m) => {
          const sum = await fetchSummaryCached(m.eventId, 5000);
          const meta = extractLeagueMetaFromSummary(sum);
          if (meta && m.leagueId) {
            leagueMetaCache.set(m.leagueId, meta);
            m.leagueSlug = meta.slug;
            m.leagueName = meta.name;
          }
          return extractFeaturedPlayersFromSummary(sum, m);
        })
      );

      const espnCandidates: FeaturedPlayer[] = [];
      for (const r of sumResults) {
        if (r.status === 'fulfilled') espnCandidates.push(...r.value);
      }

      // Upgrade top 6 ESPN candidates with real playing action photos when found
      const upgraded = await Promise.allSettled(
        espnCandidates.slice(0, 6).map(async (pl) => {
          const hit = await fetchWikiActionPhoto(pl.name);
          if (hit) {
            return {
              ...pl,
              headshotUrl: hit.url,
              photoStyle: (hit.isLandscape ? 'ACTION' : 'CUTOUT') as 'ACTION' | 'CUTOUT',
            };
          }
          return { ...pl, photoStyle: 'CUTOUT' as const };
        })
      );
      for (const u of upgraded) {
        if (u.status === 'fulfilled') addUnique([u.value]);
      }
      for (const pl of espnCandidates.slice(6)) {
        addUnique([{ ...pl, photoStyle: 'CUTOUT' }]);
      }
    }

    // 3. Final fallback: club roster headshots if still fewer than 4
    if (players.length < 4) {
      const rosterJobs: Array<{ match: LiveMatch; slug: string; teamId: string; teamName: string; teamLogo: string }> = [];
      for (const m of espnOrdered) {
        if (!m.leagueSlug || m.leagueSlug.startsWith('id.') || !SAFE_LEAGUE_SLUG_RE.test(m.leagueSlug)) {
          continue;
        }
        if (m.homeTeamId && /^\d+$/.test(m.homeTeamId)) {
          rosterJobs.push({ match: m, slug: m.leagueSlug, teamId: m.homeTeamId, teamName: m.homeTeam, teamLogo: m.homeLogo });
        }
        if (m.awayTeamId && /^\d+$/.test(m.awayTeamId)) {
          rosterJobs.push({ match: m, slug: m.leagueSlug, teamId: m.awayTeamId, teamName: m.awayTeam, teamLogo: m.awayLogo });
        }
        if (rosterJobs.length >= 4) break;
      }

      const rosterRes = await Promise.allSettled(
        rosterJobs.map(async (j) => {
          const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${j.slug}/teams/${j.teamId}/roster`;
          const json = await fetchJsonWithTimeout(url, 5000);
          return extractFeaturedPlayersFromTeamRoster(json, j.teamName, j.teamLogo, j.match);
        })
      );

      for (const r of rosterRes) {
        if (r.status === 'fulfilled') {
          addUnique(r.value.map((pl) => ({ ...pl, photoStyle: 'CUTOUT' as const })));
        }
      }
    }

    // Always put verified wide LANDSCAPE in-match action photos first for full-bleed hero
    players.sort((a, b) => {
      const ra = a.photoStyle === 'ACTION' ? 0 : 1;
      const rb = b.photoStyle === 'ACTION' ? 0 : 1;
      return ra - rb;
    });

    const payload: FeaturedPlayersResponse = {
      fetchedAt: new Date().toISOString(),
      date,
      source: 'LiveScore & ESPN Starting XI + Wikimedia In-Match Action Photos',
      players: players.slice(0, 16),
    };

    featuredPlayersCache.set(cacheKey, { expiresAt: Date.now() + 300_000, payload });
    res.json(payload);
  } catch (err) {
    res.status(502).json({
      error: `Gagal memuat pemain unggulan: ${err instanceof Error ? err.message : 'Upstream error'}`,
    });
  }
});

// --- Server-side Gemini Multimodal OCR for 1xBet Screenshots ---
app.post('/api/ai/ocr', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'GEMINI_API_KEY belum terkonfigurasi di environment server.',
      });
      return;
    }
    const { imageBase64, mimeType, prompt } = (req.body ?? {}) as {
      imageBase64?: string;
      mimeType?: string;
      prompt?: string;
    };
    const allowedMimes = ['image/png', 'image/jpeg', 'image/webp'];
    if (!imageBase64 || typeof imageBase64 !== 'string' || !allowedMimes.includes(String(mimeType))) {
      res.status(400).json({ error: 'Data gambar atau format MIME tidak valid (PNG/JPG/WEBP).' });
      return;
    }
    if (!prompt || typeof prompt !== 'string') {
      res.status(400).json({ error: 'Prompt ekstraksi tidak boleh kosong.' });
      return;
    }

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: [
        {
          type: 'image',
          mime_type: mimeType,
          data: imageBase64,
        },
        {
          type: 'text',
          text: prompt,
        },
      ],
      store: false,
    });

    const text = interaction.output_text ?? '';
    res.json({ text });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal menjalankan OCR server.',
    });
  }
});

// --- Server-side Gemini Google Search Grounding Fact-Checker ---
app.post('/api/ai/factcheck', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'GEMINI_API_KEY belum terkonfigurasi di environment server.',
      });
      return;
    }
    const { prompt } = (req.body ?? {}) as { prompt?: string };
    if (!prompt || typeof prompt !== 'string' || prompt.trim().length < 10) {
      res.status(400).json({ error: 'Prompt riset/cek fakta terlalu pendek.' });
      return;
    }

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: prompt.slice(0, 20_000),
      tools: [{ type: 'google_search' }],
      store: false,
    });

    const sources: Array<{ url: string; title?: string }> = [];
    const seen = new Set<string>();
    for (const step of interaction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url && !seen.has(ann.url)) {
                seen.add(ann.url);
                sources.push({ url: ann.url, title: ann.title });
              }
            }
          }
        }
      }
    }

    res.json({
      text: interaction.output_text ?? '',
      sources,
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal menjalankan verifikasi Search Grounding.',
    });
  }
});

// Mount Vite in dev or serve built dist/ in production
async function start() {
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PXP server listening on http://localhost:${PORT}`);
  });
}

void start();
