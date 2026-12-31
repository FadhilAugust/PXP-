import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  RefreshCw,
  Search,
} from 'lucide-react';
import darkStadiumBg from '../assets/images/dark_stadium_hero_bg_1798709840944.jpg';
import heroPlayerFallback from '../assets/images/matchday_hero_player_1798708678077.jpg';
import {
  FeaturedPlayer,
  FeaturedPlayersResponse,
  LIVE_LEAGUES,
  LiveFeedResponse,
  LiveMatch,
  LiveMatchStatsResponse,
} from '../types/live';
import { buildMatchPrediction, formatPct, PickOption, SimpleSlipLeg } from '../lib/matchProbability';
import { formatIDR } from '../lib/pxpMath';
import { formatOddsByMode, OddsFormat } from '../lib/oddsFormat';
import { sanitizeUrl } from '../lib/pxpParser';
import { MatchPicksPanel } from './MatchPicksPanel';

const TOP5_SLUGS = new Set(LIVE_LEAGUES.filter((l) => l.group === 'TOP5').map((l) => l.slug));
const EUROPE_SLUGS = new Set(
  LIVE_LEAGUES.filter((l) => l.group === 'TOP5' || l.group === 'EUROPE').map((l) => l.slug)
);

interface LiveMatchViewProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  timezone: string;
  oddsFormat: OddsFormat;
  portfolioStats: {
    bankrollIDR: number;
    roiPct: number;
    totalTickets: number;
    settledCount: number;
  };
  selectedPickIds: Set<string>;
  onTogglePick: (leg: SimpleSlipLeg) => void;
  onNotify: (type: 'ok' | 'warn' | 'error', message: string) => void;
}

function getDateOffsetYYYYMMDD(offsetDays: number, tz: string): string {
  const target = new Date(Date.now() + offsetDays * 86_400_000);
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return fmt.format(target).replace(/-/g, '');
  } catch {
    return target.toISOString().slice(0, 10).replace(/-/g, '');
  }
}

function yyyymmddToInputVal(s: string): string {
  if (!/^\d{8}$/.test(s)) return '';
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}

function formatTimeOnlyWIB(iso: string, tz: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
  } catch {
    return iso.slice(11, 16);
  }
}

function formatCountdownParts(m: LiveMatch, nowMs: number, tz: string): {
  topLabel: string;
  cells: Array<{ val: string; lbl: string }>;
} {
  if (m.state === 'LIVE') {
    return {
      topLabel: 'LIVE SEKARANG',
      cells: [
        { val: m.homeScore !== null ? String(m.homeScore) : '0', lbl: m.homeAbbr || 'HOME' },
        { val: m.awayScore !== null ? String(m.awayScore) : '0', lbl: m.awayAbbr || 'AWAY' },
        { val: m.displayClock || 'LIVE', lbl: 'MIN' },
      ],
    };
  }
  if (m.state === 'HT') {
    return {
      topLabel: 'HALF TIME',
      cells: [
        { val: String(m.homeScore ?? 0), lbl: m.homeAbbr || 'HOME' },
        { val: String(m.awayScore ?? 0), lbl: m.awayAbbr || 'AWAY' },
        { val: 'HT', lbl: 'BREAK' },
      ],
    };
  }
  if (m.state === 'FT') {
    return {
      topLabel: 'FULL TIME',
      cells: [
        { val: String(m.homeScore ?? 0), lbl: m.homeAbbr || 'HOME' },
        { val: String(m.awayScore ?? 0), lbl: m.awayAbbr || 'AWAY' },
        { val: 'FT', lbl: 'END' },
      ],
    };
  }

  const target = new Date(m.kickoffISO).getTime();
  if (!Number.isNaN(target) && target > nowMs) {
    const diff = Math.floor((target - nowMs) / 1000);
    const days = Math.floor(diff / 86400);
    const hrs = Math.floor((diff % 86400) / 3600);
    const mins = Math.floor((diff % 3600) / 60);
    const secs = diff % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    const dateLabel = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
      .format(new Date(target))
      .toUpperCase();
    return {
      topLabel: `${dateLabel} WIB`,
      cells: [
        { val: pad(days), lbl: 'DAY' },
        { val: pad(hrs), lbl: 'HR' },
        { val: pad(mins), lbl: 'MIN' },
        { val: pad(secs), lbl: 'SEC' },
      ],
    };
  }

  return {
    topLabel: `${formatTimeOnlyWIB(m.kickoffISO, tz)} WIB`,
    cells: [
      { val: '00', lbl: 'HR' },
      { val: '00', lbl: 'MIN' },
    ],
  };
}

const TeamCrest: React.FC<{
  logo: string;
  abbr: string;
  name: string;
  sizeClass?: string;
}> = ({ logo, abbr, name, sizeClass = 'w-6 h-6' }) => {
  const [broken, setBroken] = useState(false);
  const safeLogo = sanitizeUrl(logo);
  if (safeLogo && !broken) {
    return (
      <img
        src={safeLogo}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className={`${sizeClass} object-contain shrink-0`}
      />
    );
  }
  return (
    <div
      className={`${sizeClass} rounded-full flex items-center justify-center font-display font-bold text-[9.5px] bg-white/10 text-white/85 shrink-0`}
    >
      {(abbr || name.slice(0, 3)).slice(0, 3).toUpperCase()}
    </div>
  );
};

const HeroCrestRing: React.FC<{
  logo: string;
  abbr: string;
  name: string;
  pct: number;
  color: string;
}> = ({ logo, abbr, name, pct, color }) => {
  const r = 21;
  const circ = 2 * Math.PI * r;
  const dash = (Math.max(0, Math.min(100, pct)) / 100) * circ;
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative w-[50px] h-[50px] flex items-center justify-center">
        <svg viewBox="0 0 48 48" className="w-[50px] h-[50px] -rotate-90 absolute inset-0">
          <circle
            cx="24"
            cy="24"
            r={r}
            fill="rgba(255,255,255,0.03)"
            stroke="rgba(255,255,255,0.14)"
            strokeWidth="2.2"
          />
          <circle
            cx="24"
            cy="24"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="2.2"
            strokeDasharray={`${dash} ${circ}`}
            strokeLinecap="round"
          />
        </svg>
        <TeamCrest logo={logo} abbr={abbr} name={name} sizeClass="w-6 h-6" />
      </div>
      <span className="font-num text-[10.5px] font-semibold text-white/80">
        {Math.round(pct)}%
      </span>
    </div>
  );
};

export const LiveMatchView: React.FC<LiveMatchViewProps> = ({
  searchQuery,
  onSearchChange,
  timezone,
  oddsFormat,
  portfolioStats,
  selectedPickIds,
  onTogglePick,
  onNotify,
}) => {
  const [dateKey, setDateKey] = useState<string>(() => getDateOffsetYYYYMMDD(0, timezone));
  const [leagueFilter, setLeagueFilter] = useState<string>('all');
  const [stateFilter, setStateFilter] = useState<'ALL' | 'LIVE' | 'SCHEDULED' | 'FT'>('ALL');
  const [refreshSec, setRefreshSec] = useState<number>(30);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [feed, setFeed] = useState<LiveFeedResponse | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [statsMap, setStatsMap] = useState<Record<string, LiveMatchStatsResponse>>({});
  const [statsLoadingId, setStatsLoadingId] = useState<string | null>(null);
  const [statsErrorMap, setStatsErrorMap] = useState<Record<string, string>>({});
  const [heroImgFailed, setHeroImgFailed] = useState<boolean>(false);
  const [autoFallbackNote, setAutoFallbackNote] = useState<string>('');

  const [spotlightIdx, setSpotlightIdx] = useState<number>(0);
  const [featuredPlayers, setFeaturedPlayers] = useState<FeaturedPlayer[]>([]);
  const [playersLoading, setPlayersLoading] = useState<boolean>(true);
  const [playerIdx, setPlayerIdx] = useState<number>(0);
  const [playerImgErrorMap, setPlayerImgErrorMap] = useState<Record<string, boolean>>({});
  const [preferredEventId, setPreferredEventId] = useState<string>('');

  const scoreboardRef = useRef<HTMLElement>(null);
  const mountedRef = useRef(true);
  const hasFeedRef = useRef(false);
  const userPickedDateRef = useRef(false);
  const autoTriedRef = useRef(false);
  const playersReqSeqRef = useRef(0);

  const selectDateManual = (nextKey: string) => {
    userPickedDateRef.current = true;
    setAutoFallbackNote('');
    setPreferredEventId('');
    setSpotlightIdx(0);
    setPlayerIdx(0);
    setDateKey(nextKey);
  };

  useEffect(() => {
    mountedRef.current = true;
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      mountedRef.current = false;
      window.clearInterval(t);
    };
  }, []);

  const fetchFeed = useCallback(
    async (force = false, silent = false) => {
      if (!silent && !hasFeedRef.current) setLoading(true);
      setRefreshing(true);
      setErrorMsg('');
      try {
        const url = `/api/live-matches?date=${encodeURIComponent(dateKey)}&leagues=all${
          force ? '&force=1' : ''
        }`;
        const resp = await fetch(url);
        const data = (await resp.json()) as LiveFeedResponse & { error?: string };
        if (!resp.ok) throw new Error(data?.error || `HTTP ${resp.status}`);

        if (
          mountedRef.current &&
          !userPickedDateRef.current &&
          !autoTriedRef.current &&
          Array.isArray(data.matches) &&
          data.matches.length === 0
        ) {
          autoTriedRef.current = true;
          const candidates = [
            { key: getDateOffsetYYYYMMDD(1, timezone), label: 'jadwal terdekat (besok)' },
            { key: getDateOffsetYYYYMMDD(-1, timezone), label: 'hasil terbaru (kemarin)' },
          ];
          for (const c of candidates) {
            const altResp = await fetch(
              `/api/live-matches?date=${encodeURIComponent(c.key)}&leagues=all`
            );
            if (!altResp.ok) continue;
            const altData = (await altResp.json()) as LiveFeedResponse;
            if (Array.isArray(altData.matches) && altData.matches.length > 0) {
              if (mountedRef.current) {
                hasFeedRef.current = true;
                setAutoFallbackNote(`Menampilkan ${c.label}.`);
                setDateKey(c.key);
                setFeed(altData);
              }
              return;
            }
          }
        }
        if (mountedRef.current) {
          hasFeedRef.current = true;
          setFeed(data as LiveFeedResponse);
        }
      } catch (err) {
        if (mountedRef.current) {
          const msg = err instanceof Error ? err.message : 'Gagal memuat jadwal live.';
          setErrorMsg(msg);
          if (!silent) onNotify('error', msg);
        }
      } finally {
        if (mountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [dateKey, onNotify, timezone]
  );

  useEffect(() => {
    void fetchFeed(false, false);
  }, [fetchFeed]);

  // Fetch real starting football players for tonight / selected date (or selected match)
  useEffect(() => {
    const seq = ++playersReqSeqRef.current;
    setPlayersLoading(true);
    const qs = new URLSearchParams({ date: dateKey });
    if (preferredEventId) qs.set('eventId', preferredEventId);

    fetch(`/api/featured-players?${qs.toString()}`)
      .then(async (resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return (await resp.json()) as FeaturedPlayersResponse;
      })
      .then((data) => {
        if (!mountedRef.current || playersReqSeqRef.current !== seq) return;
        const list = Array.isArray(data.players) ? data.players : [];
        setFeaturedPlayers(list);
        setPlayerIdx(0);
      })
      .catch(() => {
        if (!mountedRef.current || playersReqSeqRef.current !== seq) return;
        setFeaturedPlayers([]);
      })
      .finally(() => {
        if (mountedRef.current && playersReqSeqRef.current === seq) {
          setPlayersLoading(false);
        }
      });
  }, [dateKey, preferredEventId]);

  useEffect(() => {
    if (refreshSec <= 0) return;
    const timer = window.setInterval(() => {
      void fetchFeed(true, true);
    }, refreshSec * 1000);
    return () => window.clearInterval(timer);
  }, [refreshSec, fetchFeed]);

  const loadStats = async (match: LiveMatch, force = false) => {
    if (!force && statsMap[match.eventId]) return;
    setStatsLoadingId(match.eventId);
    setStatsErrorMap((prev) => {
      const next = { ...prev };
      delete next[match.eventId];
      return next;
    });
    try {
      const resp = await fetch(
        `/api/live-matches/${encodeURIComponent(match.leagueSlug)}/${encodeURIComponent(
          match.eventId
        )}/stats`
      );
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error || `HTTP ${resp.status}`);
      if (mountedRef.current) {
        setStatsMap((prev) => ({ ...prev, [match.eventId]: data as LiveMatchStatsResponse }));
      }
    } catch (err) {
      if (mountedRef.current) {
        setStatsErrorMap((prev) => ({
          ...prev,
          [match.eventId]: err instanceof Error ? err.message : 'Gagal memuat statistik.',
        }));
      }
    } finally {
      if (mountedRef.current) setStatsLoadingId(null);
    }
  };

  const toggleExpand = (m: LiveMatch) => {
    if (expandedId === m.eventId) {
      setExpandedId(null);
      return;
    }
    setPreferredEventId(m.eventId);
    setExpandedId(m.eventId);
    void loadStats(m);
  };

  const focusMatchInBoard = (m: LiveMatch) => {
    setPreferredEventId(m.eventId);
    setStateFilter('ALL');
    setExpandedId(m.eventId);
    void loadStats(m);
    window.setTimeout(() => {
      const el = document.getElementById(`live-row-${m.eventId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        scoreboardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 60);
  };

  const allMatches = feed?.matches ?? [];

  const availableLeagues = useMemo(() => {
    const map = new Map<
      string,
      { slug: string; name: string; shortName: string; country: string; count: number }
    >();
    for (const m of allMatches) {
      const existing = map.get(m.leagueSlug);
      if (existing) existing.count += 1;
      else {
        map.set(m.leagueSlug, {
          slug: m.leagueSlug,
          name: m.leagueName,
          shortName: m.leagueShort,
          country: m.country,
          count: 1,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      b.count !== a.count ? b.count - a.count : a.name.localeCompare(b.name)
    );
  }, [allMatches]);

  useEffect(() => {
    if (
      leagueFilter !== 'all' &&
      leagueFilter !== 'top5' &&
      leagueFilter !== 'europe' &&
      allMatches.length > 0 &&
      !availableLeagues.some((l) => l.slug === leagueFilter)
    ) {
      setLeagueFilter('all');
    }
  }, [allMatches.length, availableLeagues, leagueFilter]);

  const counts = useMemo(() => {
    const live = allMatches.filter((m) => m.state === 'LIVE' || m.state === 'HT').length;
    const upcoming = allMatches.filter((m) => m.state === 'SCHEDULED').length;
    const ft = allMatches.filter((m) => m.state === 'FT').length;
    return { total: allMatches.length, live, upcoming, ft };
  }, [allMatches]);

  const filteredMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allMatches.filter((m) => {
      if (leagueFilter === 'top5' && !TOP5_SLUGS.has(m.leagueSlug)) return false;
      if (leagueFilter === 'europe' && !EUROPE_SLUGS.has(m.leagueSlug)) return false;
      if (
        leagueFilter !== 'all' &&
        leagueFilter !== 'top5' &&
        leagueFilter !== 'europe' &&
        m.leagueSlug !== leagueFilter
      ) {
        return false;
      }
      if (stateFilter === 'LIVE' && m.state !== 'LIVE' && m.state !== 'HT') return false;
      if (stateFilter === 'SCHEDULED' && m.state !== 'SCHEDULED') return false;
      if (stateFilter === 'FT' && m.state !== 'FT') return false;
      if (q) {
        const hay = `${m.homeTeam} ${m.awayTeam} ${m.leagueName} ${m.leagueShort} ${m.venue} ${m.country}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allMatches, leagueFilter, stateFilter, searchQuery]);

  const spotlightPool = useMemo(() => {
    const isUnfiltered = !searchQuery.trim() && leagueFilter === 'all' && stateFilter === 'ALL';
    if (isUnfiltered && featuredPlayers.length > 0 && allMatches.length > 0) {
      const byId = new Map(allMatches.map((m) => [m.eventId, m]));
      const out: LiveMatch[] = [];
      const seen = new Set<string>();
      for (const p of featuredPlayers) {
        const match = byId.get(p.eventId);
        if (match && !seen.has(match.eventId)) {
          seen.add(match.eventId);
          out.push(match);
        }
        if (out.length >= 3) break;
      }
      if (out.length < 3) {
        for (const m of allMatches) {
          if (!seen.has(m.eventId)) {
            seen.add(m.eventId);
            out.push(m);
          }
          if (out.length >= 3) break;
        }
      }
      return out;
    }
    const pool = filteredMatches.length > 0 ? filteredMatches : allMatches;
    return pool.slice(0, 3);
  }, [filteredMatches, allMatches, featuredPlayers, searchQuery, leagueFilter, stateFilter]);

  const activeSpotlight =
    spotlightPool.length > 0 ? spotlightPool[spotlightIdx % spotlightPool.length] : null;
  const activeSpotlightPred = useMemo(
    () =>
      activeSpotlight
        ? buildMatchPrediction(activeSpotlight, statsMap[activeSpotlight.eventId] ?? null)
        : null,
    [activeSpotlight, statsMap]
  );

  // Sync featured player photo automatically when clicking 01/02/03 or right crest rail
  const selectSpotlight = (idx: number) => {
    setSpotlightIdx(idx);
    const target = spotlightPool[idx];
    if (target) setPreferredEventId(target.eventId);
  };

  // Unique club crests for the subtle right vertical rail (exact nod to Pinterest pin!)
  const clubRailItems = useMemo(() => {
    const out: Array<{ key: string; logo: string; abbr: string; name: string; match: LiveMatch }> = [];
    const seen = new Set<string>();
    for (const m of allMatches) {
      if (m.homeLogo && !seen.has(m.homeTeam)) {
        seen.add(m.homeTeam);
        out.push({ key: `${m.eventId}-h`, logo: m.homeLogo, abbr: m.homeAbbr, name: m.homeTeam, match: m });
      }
      if (out.length >= 6) break;
      if (m.awayLogo && !seen.has(m.awayTeam)) {
        seen.add(m.awayTeam);
        out.push({ key: `${m.eventId}-a`, logo: m.awayLogo, abbr: m.awayAbbr, name: m.awayTeam, match: m });
      }
      if (out.length >= 6) break;
    }
    return out;
  }, [allMatches]);

  const usablePlayers = useMemo(
    () => featuredPlayers.filter((p) => sanitizeUrl(p.headshotUrl) && !playerImgErrorMap[p.id]),
    [featuredPlayers, playerImgErrorMap]
  );
  const activePlayer =
    usablePlayers.length > 0 ? usablePlayers[playerIdx % usablePlayers.length] : null;
  const activePlayerIdx = usablePlayers.length > 0 ? playerIdx % usablePlayers.length : 0;

  const groupedByLeague = useMemo(() => {
    const map = new Map<string, { label: string; country: string; items: LiveMatch[] }>();
    for (const m of filteredMatches) {
      const existing = map.get(m.leagueSlug);
      if (existing) existing.items.push(m);
      else map.set(m.leagueSlug, { label: m.leagueName, country: m.country, items: [m] });
    }
    return Array.from(map.entries());
  }, [filteredMatches]);

  const todayKey = getDateOffsetYYYYMMDD(0, timezone);
  const yesterdayKey = getDateOffsetYYYYMMDD(-1, timezone);
  const tomorrowKey = getDateOffsetYYYYMMDD(1, timezone);

  const heroQuickPickToLeg = (pick: PickOption, m: LiveMatch): SimpleSlipLeg => ({
    id: pick.id,
    eventId: m.eventId,
    matchLabel: `${m.homeTeam} vs ${m.awayTeam}`,
    leagueName: m.leagueName,
    group: pick.group,
    code: pick.code,
    label: pick.label,
    probability: pick.probability,
    odds: Math.max(1.01, pick.feedOdds ?? pick.fairOdds ?? 1.5),
    fairOdds: pick.fairOdds,
  });

  const countdown = activeSpotlight ? formatCountdownParts(activeSpotlight, nowMs, timezone) : null;

  return (
    <div className="min-h-screen bg-[#080A0E]">
      {/* === FULL-BLEED REAL IN-MATCH PLAYER HERO === */}
      <section className="pxp-hero-stage relative min-h-[610px] lg:h-[670px] overflow-hidden pt-[62px] bg-[#080A0E]">
        {activePlayer ? (
          activePlayer.photoStyle === 'ACTION' ? (
            <>
              {/* Real full-bleed landscape playing photo edge-to-edge (no second fake stadium behind!) */}
              <img
                key={`bg-action-${activePlayer.id}`}
                src={sanitizeUrl(activePlayer.headshotUrl)}
                alt={`${activePlayer.name} — ${activePlayer.teamName}`}
                referrerPolicy="no-referrer"
                onError={() =>
                  setPlayerImgErrorMap((prev) => ({ ...prev, [activePlayer.id]: true }))
                }
                className="absolute inset-0 w-full h-full object-cover object-[center_8%] select-none pointer-events-none"
              />
              {/* Clean editorial scrims only for text contrast — center player stays crisp & full-color */}
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-r from-[#080A0E]/82 via-[#080A0E]/10 to-[#080A0E]/80 pointer-events-none"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#080A0E] via-[#080A0E]/16 to-[#080A0E]/38 pointer-events-none"
              />
            </>
          ) : (
            <>
              {/* Portrait real in-match photo: use its OWN blurred ambient photo to fill the entire hero (zero fake separate stadium!) */}
              <img
                key={`bg-blur-${activePlayer.id}`}
                src={sanitizeUrl(activePlayer.headshotUrl)}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover object-center scale-110 blur-3xl brightness-[0.38] saturate-125 select-none pointer-events-none"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-r from-[#080A0E]/80 via-transparent to-[#080A0E]/82 pointer-events-none"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#080A0E] via-[#080A0E]/15 to-[#080A0E]/40 pointer-events-none"
              />
            </>
          )
        ) : (
          <>
            {/* Initial load / empty fallback only */}
            <img
              src={darkStadiumBg}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover object-right opacity-70 select-none pointer-events-none"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-r from-[#080A0E] via-[#080A0E]/45 to-[#080A0E]/85 pointer-events-none"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-[#080A0E] via-transparent to-[#080A0E]/45 pointer-events-none"
            />
          </>
        )}

        {/* Hero 4-Column Layout: Left Quiet Rail | Center Open Stage (or Fallback Portrait) | Right Editorial Match | Far-Right Club Crest Rail */}
        <div className="relative z-10 h-full max-w-[1440px] mx-auto px-5 sm:px-9 grid grid-cols-1 lg:grid-cols-[190px_minmax(280px,430px)_1fr_54px] gap-6 items-end">
          {/* LEFT RAIL: Real Portfolio Sparkline + Starting Player Mini-Badge + Active Leagues */}
          <div className="hidden lg:flex flex-col justify-between h-full py-10">
            <div className="space-y-1.5">
              {/* Minimalist sparkline accent */}
              <svg viewBox="0 0 110 28" className="w-[100px] h-7 text-[#ECEEF2]/70 mb-1" fill="none">
                <polyline
                  points="2,22 16,18 28,20 40,9 52,15 66,7 80,14 96,10 108,4"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle
                  cx="108"
                  cy="4"
                  r="2.4"
                  fill={portfolioStats.roiPct < 0 && portfolioStats.settledCount > 0 ? '#EF4444' : '#10B981'}
                />
              </svg>
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="font-num font-bold text-[19px] text-[#ECEEF2] leading-none">
                  {formatIDR(portfolioStats.bankrollIDR)}
                </span>
                {portfolioStats.settledCount > 0 && (
                  <span
                    className={`font-num text-[10.5px] font-semibold ${
                      portfolioStats.roiPct >= 0 ? 'text-[#10B981]' : 'text-[#EF4444]'
                    }`}
                  >
                    {portfolioStats.roiPct >= 0 ? '+' : ''}
                    {portfolioStats.roiPct.toFixed(1)}%
                  </span>
                )}
              </div>
              <div className="text-[11px] text-[#8490A0]">
                {portfolioStats.totalTickets > 0
                  ? `Bankroll · ${portfolioStats.totalTickets} tiket`
                  : `${counts.total} Laga (${counts.live} live)`}
              </div>
            </div>

            {/* Real Starting Player Mini Credit */}
            <div className="space-y-3">
              {activePlayer && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <div className="w-12 h-12 rounded-full overflow-hidden bg-white/[0.06] border border-white/12 flex items-end justify-center shrink-0">
                      <img
                        src={sanitizeUrl(activePlayer.headshotUrl)}
                        alt={activePlayer.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover object-top"
                      />
                    </div>
                    {usablePlayers.length > 1 && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-label="Pemain sebelumnya"
                          onClick={() => {
                            const nextIdx =
                              (playerIdx - 1 + usablePlayers.length) % usablePlayers.length;
                            setPlayerIdx(nextIdx);
                            const p = usablePlayers[nextIdx];
                            const sIdx = spotlightPool.findIndex((m) => m.eventId === p?.eventId);
                            if (sIdx >= 0) setSpotlightIdx(sIdx);
                          }}
                          className="w-6 h-6 rounded-full border border-white/15 bg-white/[0.04] hover:bg-white/[0.12] text-white/75 flex items-center justify-center"
                        >
                          <ChevronLeft className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          aria-label="Pemain berikutnya"
                          onClick={() => {
                            const nextIdx = (playerIdx + 1) % usablePlayers.length;
                            setPlayerIdx(nextIdx);
                            const p = usablePlayers[nextIdx];
                            const sIdx = spotlightPool.findIndex((m) => m.eventId === p?.eventId);
                            if (sIdx >= 0) setSpotlightIdx(sIdx);
                          }}
                          className="w-6 h-6 rounded-full border border-white/15 bg-white/[0.04] hover:bg-white/[0.12] text-white/75 flex items-center justify-center"
                        >
                          <ChevronRight className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="text-[13px] font-bold text-white leading-snug">
                      {activePlayer.name}
                    </div>
                    <div className="text-[10.5px] text-white/50 leading-snug mt-0.5">
                      {activePlayer.teamName}
                      <br />
                      {activePlayer.statHighlight}
                      {usablePlayers.length > 1 ? ` · ${activePlayerIdx + 1}/${usablePlayers.length}` : ''}
                    </div>
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-white/[0.08]">
                <div className="font-display font-bold text-[30px] text-white leading-none tabular-nums">
                  {availableLeagues.length}
                </div>
                <div className="text-[11px] text-white/45 mt-1">
                  Liga Dunia Aktif
                </div>
              </div>
            </div>
          </div>

          {/* CENTER: Open stage for full-bleed ACTION photo; only fallback portrait/cutout renders here */}
          <div className="relative flex items-end justify-center self-end h-[220px] sm:h-[280px] lg:h-[580px] pointer-events-none">
            {activePlayer?.photoStyle === 'ACTION' ? null : activePlayer ? (
              <img
                key={activePlayer.id}
                src={sanitizeUrl(activePlayer.headshotUrl)}
                alt={`${activePlayer.name} — ${activePlayer.teamName}`}
                referrerPolicy="no-referrer"
                onError={() =>
                  setPlayerImgErrorMap((prev) => ({ ...prev, [activePlayer.id]: true }))
                }
                className={`${
                  activePlayer.headshotUrl.includes('wikimedia.org')
                    ? 'pxp-action-hero-blend'
                    : 'pxp-player-blend'
                } max-h-full w-auto max-w-full object-contain object-bottom scale-[1.03] origin-bottom select-none`}
              />
            ) : playersLoading ? (
              <div className="mb-20 text-[11px] uppercase tracking-[0.1em] text-white/35">
                Memuat pemain...
              </div>
            ) : !heroImgFailed ? (
              <img
                src={heroPlayerFallback}
                alt="Matchday spotlight"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="pxp-hero-portrait-mask max-h-[94%] w-auto object-cover object-top select-none opacity-85"
              />
            ) : null}
          </div>

          {/* RIGHT EDITORIAL MATCH SPOTLIGHT */}
          <div className="flex flex-col justify-end pb-9 lg:pb-12 space-y-6">
            {activeSpotlight && activeSpotlightPred ? (
              <>
                {/* Top Metrics Row: Circular Probability Rings + Countdown / Live Clock */}
                <div className="flex flex-wrap items-center justify-between gap-6">
                  <div className="flex items-center gap-3.5">
                    <HeroCrestRing
                      logo={activeSpotlight.homeLogo}
                      abbr={activeSpotlight.homeAbbr}
                      name={activeSpotlight.homeTeam}
                      pct={(activeSpotlightPred.oneXTwo[0]?.probability ?? 0) * 100}
                      color="#22C55E"
                    />
                    <span className="w-6 h-6 rounded-full bg-white text-[#0E0C0D] font-display font-black text-[9px] flex items-center justify-center shrink-0 mb-4">
                      VS
                    </span>
                    <HeroCrestRing
                      logo={activeSpotlight.awayLogo}
                      abbr={activeSpotlight.awayAbbr}
                      name={activeSpotlight.awayTeam}
                      pct={(activeSpotlightPred.oneXTwo[2]?.probability ?? 0) * 100}
                      color="#E5E7EB"
                    />
                  </div>

                  {countdown && (
                    <div className="text-left space-y-2">
                      <div className="font-num text-[9.5px] font-semibold tracking-[0.08em] text-[#8490A0]">
                        {countdown.topLabel}
                      </div>
                      <div className="flex items-baseline gap-2.5 font-display">
                        {countdown.cells.map((c, i) => (
                          <React.Fragment key={c.lbl}>
                            {i > 0 && (
                              <span className="text-white/30 text-[16px] font-light">:</span>
                            )}
                            <div className="flex flex-col items-center">
                              <span className="text-[20px] font-bold leading-none text-[#ECEEF2] tabular-nums">
                                {c.val}
                              </span>
                              <span className="font-num text-[8.5px] text-[#8490A0] mt-1">
                                {c.lbl}
                              </span>
                            </div>
                          </React.Fragment>
                        ))}
                      </div>
                      {/* Compact Live 1X2 Odds Strip */}
                      <div className="inline-flex items-center gap-2 font-num text-[10.5px] px-2.5 py-1 rounded bg-[#11151D]/80 border border-[#1E2530] text-[#CBD5E1]">
                        <span>
                          <span className="text-[#8490A0]">1:</span>{' '}
                          <strong className="text-[#ECEEF2]">
                            {formatOddsByMode(
                              activeSpotlightPred.oneXTwo[0]?.feedOdds ??
                                activeSpotlightPred.oneXTwo[0]?.fairOdds,
                              oddsFormat
                            )}
                          </strong>
                        </span>
                        <span className="text-[#1E2530]">|</span>
                        <span>
                          <span className="text-[#8490A0]">X:</span>{' '}
                          <strong className="text-[#ECEEF2]">
                            {formatOddsByMode(
                              activeSpotlightPred.oneXTwo[1]?.feedOdds ??
                                activeSpotlightPred.oneXTwo[1]?.fairOdds,
                              oddsFormat
                            )}
                          </strong>
                        </span>
                        <span className="text-[#1E2530]">|</span>
                        <span>
                          <span className="text-[#8490A0]">2:</span>{' '}
                          <strong className="text-[#ECEEF2]">
                            {formatOddsByMode(
                              activeSpotlightPred.oneXTwo[2]?.feedOdds ??
                                activeSpotlightPred.oneXTwo[2]?.fairOdds,
                              oddsFormat
                            )}
                          </strong>
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Editorial Match Title */}
                <div className="space-y-2 max-w-[540px]">
                  <div className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-white/45">
                    {activeSpotlight.leagueName}
                    {activeSpotlight.venue ? ` · ${activeSpotlight.venue}` : ''}
                  </div>
                  <h1 className="font-display font-extrabold text-[32px] sm:text-[42px] lg:text-[44px] leading-[1.06] tracking-[-0.025em] text-white">
                    {activeSpotlight.homeTeam} vs {activeSpotlight.awayTeam}
                  </h1>
                </div>

                {/* Minimal Inline Action Row (matches Read Story / Live Score / Statistics in pin) */}
                <div className="flex flex-wrap items-center gap-6">
                  <button
                    type="button"
                    onClick={() => focusMatchInBoard(activeSpotlight)}
                    className="inline-flex items-center gap-2.5 text-[12px] font-semibold text-white hover:text-white/80 transition-colors"
                  >
                    <span className="w-7 h-7 rounded-full bg-white text-[#0E0C0D] flex items-center justify-center">
                      <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
                    </span>
                    Lihat Pick &amp; %
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      scoreboardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    className="inline-flex items-center gap-2 text-[12px] font-medium text-white/65 hover:text-white transition-colors"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                    Semua Pertandingan ({counts.total})
                  </button>

                  {activePlayer && (
                    <span className="lg:hidden text-[11px] text-white/55">
                      Pemain: <strong className="text-white">{activePlayer.name}</strong> ({activePlayer.teamName})
                    </span>
                  )}
                </div>

                {/* Crisp White 1X2 Pick Strip + Switcher Circles 01 / 02 / 03 */}
                <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeSpotlightPred.oneXTwo.map((pick, idx) => {
                      const active = selectedPickIds.has(pick.id);
                      const shortCode = idx === 0 ? '1x' : idx === 1 ? 'x' : '2x';
                      return (
                        <button
                          key={pick.id}
                          type="button"
                          onClick={() => onTogglePick(heroQuickPickToLeg(pick, activeSpotlight))}
                          className={`px-3.5 py-2 rounded-md text-[12px] font-num inline-flex items-center gap-2 transition-colors ${
                            active
                              ? 'bg-[#22C55E] text-[#0E0C0D] font-bold'
                              : 'bg-[#F5F5F7] text-[#0E0C0D] hover:bg-white font-semibold'
                          }`}
                        >
                          <span className="opacity-55 font-sans font-medium">{shortCode}</span>
                          <span>{formatPct(pick.probability)}</span>
                          <span className="opacity-65 text-[10.5px]">
                            @{formatOddsByMode(pick.feedOdds ?? pick.fairOdds, oddsFormat)}
                          </span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => focusMatchInBoard(activeSpotlight)}
                      className="px-3.5 py-2 rounded-md bg-white/[0.06] border border-white/15 text-white/85 hover:bg-white/[0.14] text-[12px] font-medium transition-colors"
                    >
                      + BTTS {formatPct(activeSpotlightPred.btts[0]?.probability ?? 0)}
                    </button>
                  </div>

                  {/* Minimalist Circular Switchers: 01 02 03 */}
                  {spotlightPool.length > 1 && (
                    <div className="flex items-center gap-2">
                      {spotlightPool.map((sm, idx) => {
                        const isCur = idx === spotlightIdx % spotlightPool.length;
                        return (
                          <button
                            key={sm.eventId}
                            type="button"
                            onClick={() => selectSpotlight(idx)}
                            aria-label={`Spotlight ${sm.homeTeam} vs ${sm.awayTeam}`}
                            className={`w-8 h-8 rounded-full font-num text-[10.5px] font-semibold flex items-center justify-center border transition-colors ${
                              isCur
                                ? 'border-white text-white bg-white/[0.08]'
                                : 'border-white/18 text-white/45 hover:text-white hover:border-white/40'
                            }`}
                          >
                            0{idx + 1}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="space-y-3 pb-6">
                <h1 className="font-display font-extrabold text-[36px] text-white">
                  {loading ? 'Memuat Pertandingan...' : 'Tidak ada jadwal pada tanggal ini'}
                </h1>
                {!loading && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => selectDateManual(yesterdayKey)}
                      className="px-4 py-2 rounded-full border border-white/20 text-[12px] text-white hover:bg-white/10"
                    >
                      Kemarin
                    </button>
                    <button
                      type="button"
                      onClick={() => selectDateManual(tomorrowKey)}
                      className="px-4 py-2 rounded-full bg-white text-[#0E0C0D] text-[12px] font-semibold"
                    >
                      Besok
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* FAR-RIGHT VERTICAL CLUB CREST RAIL (matches Pinterest pin!) */}
          <div className="hidden xl:flex flex-col items-center justify-center gap-4 h-full border-l border-white/[0.07] pl-4 py-12">
            {clubRailItems.map((item) => (
              <button
                key={item.key}
                type="button"
                title={`${item.match.homeTeam} vs ${item.match.awayTeam}`}
                onClick={() => focusMatchInBoard(item.match)}
                className="w-9 h-9 rounded-full bg-white/[0.04] hover:bg-white/[0.14] border border-white/10 flex items-center justify-center transition-colors"
              >
                <TeamCrest logo={item.logo} abbr={item.abbr} name={item.name} sizeClass="w-5 h-5" />
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* === CLEAN GLOBAL SCOREBOARD & INLINE PICKS === */}
      <section ref={scoreboardRef} className="max-w-[1400px] mx-auto px-5 sm:px-9 py-8 space-y-5">
        {/* Minimalist Hairline Controls Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.09]">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Cari tim / liga..."
                aria-label="Cari pertandingan live"
                className="bg-white/[0.04] border border-white/12 rounded-full pl-8 pr-3 py-1.5 text-[12px] text-white placeholder:text-white/35 w-44 sm:w-52 focus:outline-none focus:border-white/35"
              />
            </div>

            <div className="flex items-center gap-1 p-0.5 rounded-full bg-white/[0.03] border border-white/10">
              {[
                { key: yesterdayKey, lbl: 'Kemarin' },
                { key: todayKey, lbl: 'Hari Ini' },
                { key: tomorrowKey, lbl: 'Besok' },
              ].map((d) => (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => selectDateManual(d.key)}
                  className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors ${
                    dateKey === d.key
                      ? 'bg-white text-[#0E0C0D] font-semibold'
                      : 'text-white/55 hover:text-white'
                  }`}
                >
                  {d.lbl}
                </button>
              ))}
            </div>

            <input
              type="date"
              aria-label="Pilih tanggal jadwal bola"
              value={yyyymmddToInputVal(dateKey)}
              onChange={(e) => {
                const v = e.target.value.replace(/-/g, '');
                if (/^\d{8}$/.test(v)) selectDateManual(v);
              }}
              className="bg-white/[0.04] border border-white/12 rounded-full px-3 py-1.5 font-num text-[11.5px] text-white focus:outline-none focus:border-white/35"
            />

            <select
              aria-label="Filter liga live"
              value={leagueFilter}
              onChange={(e) => setLeagueFilter(e.target.value)}
              className="bg-[#161314] border border-white/12 rounded-full px-3 py-1.5 text-[11.5px] text-white max-w-[250px] focus:outline-none focus:border-white/35"
            >
              <option value="all">
                Semua Liga Dunia ({availableLeagues.length} liga · {allMatches.length} laga)
              </option>
              <option value="top5">Top 5 Eropa</option>
              <option value="europe">Top 5 + UCL/UEL</option>
              {availableLeagues.map((l) => (
                <option key={l.slug} value={l.slug}>
                  {l.name} ({l.count})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-0.5 rounded-full bg-white/[0.03] border border-white/10">
              {([
                { id: 'ALL', label: 'Semua' },
                { id: 'LIVE', label: 'Live' },
                { id: 'SCHEDULED', label: 'Akan Main' },
                { id: 'FT', label: 'FT' },
              ] as const).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStateFilter(st.id)}
                  className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors whitespace-nowrap ${
                    stateFilter === st.id
                      ? 'bg-white text-[#0E0C0D] font-semibold'
                      : 'text-white/55 hover:text-white'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            <select
              aria-label="Interval auto refresh"
              value={refreshSec}
              onChange={(e) => setRefreshSec(Number(e.target.value))}
              className="bg-[#161314] border border-white/12 rounded-full px-2.5 py-1.5 font-num text-[11px] text-white/80 focus:outline-none"
            >
              <option value={0}>OFF</option>
              <option value={15}>15s</option>
              <option value={30}>30s</option>
              <option value={60}>60s</option>
            </select>

            <button
              type="button"
              disabled={refreshing}
              onClick={() => void fetchFeed(true, false)}
              className="w-8 h-8 rounded-full bg-white/[0.05] border border-white/12 text-white/75 hover:text-white flex items-center justify-center disabled:opacity-40"
              aria-label="Refresh skor"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Quiet Attribution Line */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/40">
          <span>
            LiveScore + ESPN Global API (semua liga dunia incl. Wales &amp; Mesir)
            {autoFallbackNote ? ` · ${autoFallbackNote}` : ''}
          </span>
          <span className="font-num">
            Update: {feed?.fetchedAt ? `${formatTimeOnlyWIB(feed.fetchedAt, timezone)} WIB` : '—'}
          </span>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/35 text-[#FECACA] text-[12px]">
            {errorMsg}
          </div>
        )}

        {loading && !feed && (
          <div className="divide-y divide-white/[0.07]">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-14 flex items-center justify-between">
                <div className="h-3 w-56 bg-white/[0.06] rounded" />
                <div className="h-3 w-24 bg-white/[0.06] rounded" />
              </div>
            ))}
          </div>
        )}

        {!loading && !errorMsg && groupedByLeague.length === 0 && (
          <div className="py-12 text-center space-y-3 border border-white/10 rounded-xl bg-white/[0.02]">
            <div className="font-display font-bold text-[16px] text-white">
              Tidak ada pertandingan pada tanggal atau filter ini
            </div>
            <div className="flex justify-center gap-2 pt-1">
              <button
                type="button"
                className="px-4 py-1.5 rounded-full border border-white/15 text-[12px] text-white hover:bg-white/10"
                onClick={() => selectDateManual(yesterdayKey)}
              >
                Lihat Kemarin
              </button>
              <button
                type="button"
                className="px-4 py-1.5 rounded-full bg-white text-[#0E0C0D] text-[12px] font-semibold"
                onClick={() => selectDateManual(tomorrowKey)}
              >
                Lihat Besok
              </button>
            </div>
          </div>
        )}

        {/* Grouped League Scoreboards (Clean Dark Editorial Hairlines) */}
        <div className="space-y-7">
          {groupedByLeague.map(([slug, grp]) => (
            <div key={slug} className="space-y-1">
              <div className="flex items-baseline justify-between pb-2 border-b border-white/15">
                <h2 className="font-display font-bold text-[13px] uppercase tracking-[0.06em] text-white">
                  {grp.label}
                </h2>
                <span className="font-num text-[11px] text-white/40">{grp.items.length} laga</span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="text-[10px] font-semibold uppercase tracking-[0.06em] text-white/40">
                      <th className="py-2.5 w-7" aria-label="Expand" />
                      <th className="py-2.5 text-left w-24">Waktu</th>
                      <th className="py-2.5 text-left">Pertandingan</th>
                      <th className="py-2.5 text-center w-20">Skor</th>
                      <th className="py-2.5 text-right hidden md:table-cell">W1 / X / W2</th>
                      <th className="py-2.5 text-right hidden sm:table-cell w-24">BTTS Yes</th>
                      <th className="py-2.5 text-right w-28">Pick</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {grp.items.map((m) => {
                      const isOpen = expandedId === m.eventId;
                      const stData = statsMap[m.eventId];
                      const quickPred = buildMatchPrediction(m, stData ?? null);
                      const w1 = quickPred.oneXTwo[0]?.probability ?? 0;
                      const draw = quickPred.oneXTwo[1]?.probability ?? 0;
                      const w2 = quickPred.oneXTwo[2]?.probability ?? 0;
                      const bttsYes = quickPred.btts[0]?.probability ?? 0;
                      const isLive = m.state === 'LIVE' || m.state === 'HT';

                      return (
                        <React.Fragment key={m.eventId}>
                          <tr
                            id={`live-row-${m.eventId}`}
                            className={`transition-colors scroll-mt-[74px] ${
                              isOpen ? 'bg-white/[0.05]' : 'hover:bg-white/[0.03]'
                            }`}
                          >
                            <td className="py-3 pr-2">
                              <button
                                type="button"
                                onClick={() => toggleExpand(m)}
                                aria-label={`${isOpen ? 'Tutup' : 'Buka'} pick ${m.homeTeam} vs ${m.awayTeam}`}
                                className="text-white/40 hover:text-white"
                              >
                                {isOpen ? (
                                  <ChevronDown className="w-4 h-4" />
                                ) : (
                                  <ChevronRight className="w-4 h-4" />
                                )}
                              </button>
                            </td>

                            <td
                              className={`py-3 pr-3 font-num text-[11px] whitespace-nowrap ${
                                m.state === 'LIVE'
                                  ? 'text-[#22C55E] font-semibold'
                                  : m.state === 'HT'
                                    ? 'text-[#F59E0B] font-semibold'
                                    : m.state === 'FT'
                                      ? 'text-white/40'
                                      : 'text-white/75'
                              }`}
                            >
                              {m.state === 'SCHEDULED'
                                ? `${formatTimeOnlyWIB(m.kickoffISO, timezone)} WIB`
                                : m.state === 'LIVE'
                                  ? `LIVE ${m.displayClock}`
                                  : m.state}
                            </td>

                            <td className="py-3 pr-3">
                              <button
                                type="button"
                                onClick={() => toggleExpand(m)}
                                className="text-left group block w-full"
                              >
                                <div className="flex items-center gap-2 text-[13px] font-semibold text-white group-hover:text-white/80">
                                  <TeamCrest
                                    logo={m.homeLogo}
                                    abbr={m.homeAbbr}
                                    name={m.homeTeam}
                                    sizeClass="w-5 h-5"
                                  />
                                  <span className="truncate">{m.homeTeam}</span>
                                  <span className="text-white/35 font-normal text-[11px]">vs</span>
                                  <TeamCrest
                                    logo={m.awayLogo}
                                    abbr={m.awayAbbr}
                                    name={m.awayTeam}
                                    sizeClass="w-5 h-5"
                                  />
                                  <span className="truncate">{m.awayTeam}</span>
                                </div>
                                {(m.venue || m.homeForm || m.awayForm) && (
                                  <div className="text-[10.5px] text-white/35 font-num mt-0.5 truncate">
                                    {m.homeForm && <span>{m.homeAbbr || 'H'}: {m.homeForm}</span>}
                                    {m.homeForm && m.awayForm && <span> · </span>}
                                    {m.awayForm && <span>{m.awayAbbr || 'A'}: {m.awayForm}</span>}
                                    {(m.homeForm || m.awayForm) && m.venue && <span> · </span>}
                                    {m.venue && <span className="font-sans">{m.venue}</span>}
                                  </div>
                                )}
                              </button>
                            </td>

                            <td
                              className={`py-3 text-center font-display font-bold text-[15px] tabular-nums whitespace-nowrap ${
                                isLive ? 'text-[#22C55E]' : 'text-white'
                              }`}
                            >
                              {m.homeScore !== null && m.awayScore !== null
                                ? `${m.homeScore} – ${m.awayScore}`
                                : '—'}
                            </td>

                            <td className="py-3 pl-3 text-right font-num text-[11.5px] whitespace-nowrap hidden md:table-cell">
                              <span title={quickPred.basisLabel} className="text-white/60">
                                <span className={w1 >= draw && w1 >= w2 ? 'text-white font-semibold' : ''}>
                                  {Math.round(w1 * 100)}%
                                </span>
                                <span className="text-white/25"> / </span>
                                <span className={draw > w1 && draw > w2 ? 'text-white font-semibold' : ''}>
                                  {Math.round(draw * 100)}%
                                </span>
                                <span className="text-white/25"> / </span>
                                <span className={w2 > w1 && w2 >= draw ? 'text-white font-semibold' : ''}>
                                  {Math.round(w2 * 100)}%
                                </span>
                              </span>
                            </td>

                            <td className="py-3 pl-3 text-right font-num text-[11.5px] whitespace-nowrap hidden sm:table-cell">
                              <span className={bttsYes >= 0.55 ? 'text-[#22C55E] font-semibold' : 'text-white/60'}>
                                {formatPct(bttsYes)}
                              </span>
                            </td>

                            <td className="py-3 pl-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => toggleExpand(m)}
                                  className={`px-3 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                                    isOpen
                                      ? 'bg-white text-[#0E0C0D] border-white'
                                      : 'bg-white/[0.05] text-white/85 border-white/15 hover:bg-white/[0.12]'
                                  }`}
                                >
                                  {isOpen ? 'Tutup' : 'Lihat Pick'}
                                </button>
                                {sanitizeUrl(m.sourceUrl) && (
                                  <a
                                    href={sanitizeUrl(m.sourceUrl)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`Buka ${m.homeTeam} vs ${m.awayTeam} di ESPN`}
                                    className="p-1 text-white/35 hover:text-white"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                )}
                              </div>
                            </td>
                          </tr>

                          {/* Expanded Clean Editorial Pick Breakdown */}
                          {isOpen && (
                            <tr className="bg-[#11151D]">
                              <td colSpan={7} className="px-4 sm:px-6 py-5 border-b border-[#1E2530]">
                                <MatchPicksPanel
                                  match={m}
                                  stats={stData ?? null}
                                  statsLoading={statsLoadingId === m.eventId}
                                  statsError={statsErrorMap[m.eventId]}
                                  onRefreshStats={() => void loadStats(m, true)}
                                  selectedPickIds={selectedPickIds}
                                  oddsFormat={oddsFormat}
                                  onTogglePick={onTogglePick}
                                />
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
