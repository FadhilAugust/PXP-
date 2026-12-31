import {
  MarketCategory,
  MarketPeriod,
  MatchRecord,
  OddsMode,
  StagedRow,
  TicketRecord,
  VerificationStatus,
} from '../types/pxp';
import { parseOddsInput } from './pxpMath';

export function sanitizeUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function normalizeTeamName(raw: string, aliases: Record<string, string>): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  const key = trimmed.toLowerCase();
  return aliases[key] ?? trimmed;
}

export function buildMatchKey(league: string, home: string, away: string): string {
  const slug = (s: string) =>
    s
      .toLowerCase()
      .replace(/\[demo\]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  return `${slug(league || 'general')}|${slug(home)}|${slug(away)}`;
}

export function findExistingMatchId(
  matches: MatchRecord[],
  home: string,
  away: string,
  aliases: Record<string, string>
): string | null {
  const nh = normalizeTeamName(home, aliases).toLowerCase();
  const na = normalizeTeamName(away, aliases).toLowerCase();
  for (const m of matches) {
    const mh = normalizeTeamName(m.homeTeam, aliases).toLowerCase();
    const ma = normalizeTeamName(m.awayTeam, aliases).toLowerCase();
    if (mh === nh && ma === na) return m.id;
  }
  return null;
}

function makeTempId(idx: number): string {
  return `stg-${Date.now().toString(36)}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
}

function sanitizeJsonText(raw: string): string {
  let txt = raw.trim();
  txt = txt.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  // Remove trailing commas before } or ]
  txt = txt.replace(/,\s*([}\]])/g, '$1');
  return txt;
}

function mapCategoryString(raw: string): MarketCategory {
  const s = (raw || '').toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  if (s.includes('COMBO')) return MarketCategory.COMBO;
  if (s.includes('HT_FT') || s.includes('HTFT')) return MarketCategory.HT_FT;
  if (s.includes('BOOKING')) return MarketCategory.BOOKING_POINTS_OU;
  if (s.includes('CARD') && s.includes('AH')) return MarketCategory.CARDS_AH;
  if (s.includes('CARD')) return MarketCategory.CARDS_OU;
  if (s.includes('CORNER') && s.includes('1X2')) return MarketCategory.CORNERS_1X2;
  if (s.includes('CORNER') && s.includes('AH')) return MarketCategory.CORNERS_AH;
  if (s.includes('CORNER') && s.includes('HOME')) return MarketCategory.CORNERS_TEAM_HOME;
  if (s.includes('CORNER') && s.includes('AWAY')) return MarketCategory.CORNERS_TEAM_AWAY;
  if (s.includes('CORNER')) return MarketCategory.CORNERS_OU;
  if (s.includes('BTTS') || s.includes('BOTH_TEAMS')) return MarketCategory.BTTS;
  if (s.includes('TEAM_TOTAL_HOME') || s.includes('TT_HOME')) return MarketCategory.TEAM_TOTAL_HOME;
  if (s.includes('TEAM_TOTAL_AWAY') || s.includes('TT_AWAY')) return MarketCategory.TEAM_TOTAL_AWAY;
  if (s.includes('DNB') || s.includes('DRAW_NO_BET')) return MarketCategory.DNB;
  if (s.includes('DOUBLE') || s === 'DC') return MarketCategory.DOUBLE_CHANCE;
  if (s.includes('AH') || s.includes('HANDICAP')) return MarketCategory.ASIAN_HANDICAP;
  if (s.includes('OVER') || s.includes('UNDER') || s === 'OU' || s === 'TOTAL') return MarketCategory.OVER_UNDER;
  return MarketCategory.ONE_X_TWO;
}

export interface ParseResult {
  detectedFormat: 'JSON' | 'CSV_TSV' | 'TEXT_1XBET' | 'EMPTY';
  rows: StagedRow[];
  unparsedLines: string[];
  errorMessage?: string;
}

export function parseIngestionInput(
  rawInput: string,
  options: {
    defaultLeague: string;
    defaultMode: OddsMode;
    defaultBookmaker: string;
    origin: 'PASTE' | 'OCR';
    aliases: Record<string, string>;
    existingMatches: MatchRecord[];
  }
): ParseResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { detectedFormat: 'EMPTY', rows: [], unparsedLines: [] };
  }

  // 1. Try JSON (supports both OCR schema and flat array; ignore [League Name] text headers)
  const jsonCandidate = sanitizeJsonText(trimmed);
  const looksLikeJson =
    jsonCandidate.startsWith('{') ||
    /^\[\s*(?:\{|\[|"|-?\d|true|false|null|\])/.test(jsonCandidate);
  if (looksLikeJson) {
    try {
      const parsed = JSON.parse(jsonCandidate);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.selections)
          ? parsed.selections
          : Array.isArray(parsed.markets)
            ? parsed.markets
            : null;
      if (list) {
        const globalMode: OddsMode =
          parsed?.mode === 'LIVE' ? 'LIVE' : options.defaultMode;
        const globalBookmaker = String(parsed?.bookmaker || options.defaultBookmaker || '1xBet');
        const rows: StagedRow[] = list.map((item: Record<string, unknown>, i: number) => {
          const home = normalizeTeamName(
            String(item.home_team ?? item.homeTeam ?? item.home ?? ''),
            options.aliases
          );
          const away = normalizeTeamName(
            String(item.away_team ?? item.awayTeam ?? item.away ?? ''),
            options.aliases
          );
          const league = String(item.league ?? options.defaultLeague ?? 'Unspecified');
          const oddsRaw = item.odds !== undefined && item.odds !== null ? String(item.odds) : '';
          const parsedOdds = parseOddsInput(oddsRaw);
          const confRaw = String(item.confidence ?? 'HIGH').toUpperCase();
          const confidence: 'HIGH' | 'MED' | 'LOW' =
            confRaw === 'LOW' ? 'LOW' : confRaw === 'MED' || confRaw === 'MEDIUM' ? 'MED' : 'HIGH';
          const lineVal =
            item.line !== undefined && item.line !== null && item.line !== ''
              ? Number(item.line)
              : null;
          const period: MarketPeriod = String(item.period ?? 'FT').toUpperCase() === 'HT' ? 'HT' : 'FT';
          const cat = mapCategoryString(String(item.market_category ?? item.category ?? '1X2'));
          const selection = String(item.selection ?? '').trim();
          const hasMissing = !home || !away || parsedOdds.decimal === null || !selection;
          return {
            tempId: makeTempId(i),
            selected: !hasMissing,
            matchIdExisting:
              home && away ? findExistingMatchId(options.existingMatches, home, away, options.aliases) : null,
            league,
            homeTeam: home,
            awayTeam: away,
            kickoffISO: String(item.kickoffISO ?? item.kickoff_raw ?? ''),
            category: cat,
            period,
            selection,
            line: Number.isFinite(lineVal) ? lineVal : null,
            odds: parsedOdds.decimal,
            oddsFormatOriginal: parsedOdds.format,
            mode: item.mode === 'LIVE' ? 'LIVE' : globalMode,
            bookmaker: String(item.bookmaker ?? globalBookmaker),
            origin: options.origin,
            verificationStatus:
              confidence === 'LOW' || hasMissing
                ? VerificationStatus.NEEDS_CHECK
                : VerificationStatus.FROM_PASTE,
            confidence,
            rawSnippet: String(item.raw_text ?? JSON.stringify(item).slice(0, 140)),
            errorNote: hasMissing ? 'Field wajib belum lengkap (tim/selection/odds).' : '',
          };
        });
        return { detectedFormat: 'JSON', rows, unparsedLines: [] };
      }
    } catch (err) {
      return {
        detectedFormat: 'JSON',
        rows: [],
        unparsedLines: [trimmed],
        errorMessage: `JSON tidak valid: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  // 2. Try TSV/CSV (tab or semicolon or comma with >= 4 cols per line)
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const firstLine = lines[0] ?? '';
  const delim = firstLine.includes('\t')
    ? '\t'
    : firstLine.includes(';')
      ? ';'
      : firstLine.split(',').length >= 5
        ? ','
        : null;

  if (delim && lines.length >= 1) {
    const splitCols = (l: string) => l.split(delim).map((c) => c.trim().replace(/^"|"$/g, ''));
    const headerCols = splitCols(firstLine).map((h) => h.toLowerCase());
    const looksLikeHeader = headerCols.some((h) =>
      ['home', 'away', 'team', 'match', 'odds', 'market', 'league', 'selection'].some((kw) => h.includes(kw))
    );
    const dataLines = looksLikeHeader ? lines.slice(1) : lines;
    const rows: StagedRow[] = [];
    const unparsedLines: string[] = [];

    const colIdx = (names: string[], fallback: number) => {
      if (!looksLikeHeader) return fallback;
      const found = headerCols.findIndex((h) => names.some((n) => h.includes(n)));
      return found >= 0 ? found : -1;
    };

    const iLeague = colIdx(['league', 'liga', 'comp'], 0);
    const iHome = colIdx(['home', 'tim 1'], 1);
    const iAway = colIdx(['away', 'tim 2'], 2);
    const iCat = colIdx(['market', 'cat', 'jenis'], 3);
    const iSel = colIdx(['selection', 'pick', 'pilihan'], 4);
    const iLine = colIdx(['line', 'hdp'], 5);
    const iOdds = colIdx(['odds', 'harga'], looksLikeHeader ? -1 : 5);

    dataLines.forEach((lineStr, idx) => {
      const cols = splitCols(lineStr);
      if (cols.length < 4) {
        unparsedLines.push(lineStr);
        return;
      }
      const league = iLeague >= 0 ? cols[iLeague] || options.defaultLeague : options.defaultLeague;
      const home = normalizeTeamName(iHome >= 0 ? cols[iHome] || '' : cols[1] || '', options.aliases);
      const away = normalizeTeamName(iAway >= 0 ? cols[iAway] || '' : cols[2] || '', options.aliases);
      const cat = mapCategoryString(iCat >= 0 ? cols[iCat] || '' : '1X2');
      const sel = iSel >= 0 ? cols[iSel] || '' : '';
      const rawLine = iLine >= 0 && cols[iLine] !== undefined ? cols[iLine] : '';
      const rawOdds =
        iOdds >= 0 && cols[iOdds] !== undefined ? cols[iOdds] : cols[cols.length - 1] ?? '';
      const parsedOdds = parseOddsInput(rawOdds);
      const lineNum =
        iLine !== iOdds && rawLine !== '' && !Number.isNaN(Number(rawLine))
          ? Number(rawLine)
          : null;
      const missing = !home || !away || parsedOdds.decimal === null || !sel;

      rows.push({
        tempId: makeTempId(idx),
        selected: !missing,
        matchIdExisting:
          home && away ? findExistingMatchId(options.existingMatches, home, away, options.aliases) : null,
        league,
        homeTeam: home,
        awayTeam: away,
        kickoffISO: '',
        category: cat,
        period: 'FT',
        selection: sel,
        line: lineNum,
        odds: parsedOdds.decimal,
        oddsFormatOriginal: parsedOdds.format,
        mode: options.defaultMode,
        bookmaker: options.defaultBookmaker,
        origin: options.origin,
        verificationStatus: missing ? VerificationStatus.NEEDS_CHECK : VerificationStatus.FROM_PASTE,
        confidence: missing ? 'LOW' : 'HIGH',
        rawSnippet: lineStr,
        errorNote: missing ? 'Kolom wajib kurang/odds tidak valid.' : '',
      });
    });

    return { detectedFormat: 'CSV_TSV', rows, unparsedLines };
  }

  // 3. Free-text 1xBet parser
  const rows: StagedRow[] = [];
  const unparsedLines: string[] = [];
  let ctxLeague = options.defaultLeague;
  let ctxHome = '';
  let ctxAway = '';
  let seq = 0;

  const pushMarket = (
    cat: MarketCategory,
    period: MarketPeriod,
    selection: string,
    line: number | null,
    rawOdds: string,
    snippet: string
  ) => {
    const parsedOdds = parseOddsInput(rawOdds);
    const missing = !ctxHome || !ctxAway || parsedOdds.decimal === null;
    rows.push({
      tempId: makeTempId(seq++),
      selected: !missing,
      matchIdExisting:
        ctxHome && ctxAway
          ? findExistingMatchId(options.existingMatches, ctxHome, ctxAway, options.aliases)
          : null,
      league: ctxLeague,
      homeTeam: ctxHome,
      awayTeam: ctxAway,
      kickoffISO: '',
      category: cat,
      period,
      selection,
      line,
      odds: parsedOdds.decimal,
      oddsFormatOriginal: parsedOdds.format,
      mode: options.defaultMode,
      bookmaker: options.defaultBookmaker,
      origin: options.origin,
      verificationStatus: missing ? VerificationStatus.NEEDS_CHECK : VerificationStatus.FROM_PASTE,
      confidence: missing ? 'LOW' : 'HIGH',
      rawSnippet: snippet,
      errorNote: missing ? 'Tentukan tim terlebih dahulu atau perbaiki odds.' : '',
    });
  };

  for (const line of lines) {
    // League context e.g. [Premier League] or League: La Liga
    const leagueMatch = line.match(/^(?:league|liga)\s*:\s*(.+)$/i) || line.match(/^\[([^\]]+)\]$/);
    if (leagueMatch) {
      ctxLeague = leagueMatch[1].trim();
      continue;
    }

    // Match header e.g. "Arsenal - Liverpool" or "Arsenal vs Liverpool"
    const matchHeader = line.match(/^([A-Za-z0-9.&' ]{2,40}?)\s+(?:vs\.?|v\.?|-|—|–)\s+([A-Za-z0-9.&' ]{2,40})$/i);
    if (matchHeader && !/\d+\.\d{2}/.test(line)) {
      ctxHome = normalizeTeamName(matchHeader[1], options.aliases);
      ctxAway = normalizeTeamName(matchHeader[2], options.aliases);
      continue;
    }

    let matchedAny = false;
    const period: MarketPeriod = /\b(?:ht|1h|first half|babak 1)\b/i.test(line) ? 'HT' : 'FT';

    // 1X2 inline tokens: W1 1.95 X 3.60 W2 3.85
    const oneXTwoRe = /\b(W1|W2|1|X|2)\s+@?\s*([+-]?\d+(?:[.,/]\d+)?)\b/gi;
    let m: RegExpExecArray | null;
    const tokenHits: Array<{ sel: string; odds: string }> = [];
    // Only run 1X2 regex if line doesn't look like AH / O/U / BTTS / Corners / Cards / HT/FT / Combo
    const isSpecialMarket = /\b(TO|TU|Over|Under|H1|H2|AH|BTTS|Corner|Card|Booking|DNB|1X|12|X2|HT\/FT)\b|[&+]/i.test(line);
    if (!isSpecialMarket) {
      while ((m = oneXTwoRe.exec(line)) !== null) {
        const rawSel = m[1].toUpperCase();
        const sel = rawSel === 'W1' ? '1' : rawSel === 'W2' ? '2' : rawSel;
        const oddsCheck = parseOddsInput(m[2]);
        if (oddsCheck.decimal !== null) {
          tokenHits.push({ sel, odds: m[2] });
        }
      }
      if (tokenHits.length > 0) {
        tokenHits.forEach((hit) =>
          pushMarket(MarketCategory.ONE_X_TWO, period, hit.sel, null, hit.odds, line)
        );
        matchedAny = true;
      }
    }

    // Double Chance: 1X 1.28 12 1.25 X2 1.85
    const dcRe = /\b(1X|12|X2)\s+@?\s*([+-]?\d+(?:[.,/]\d+)?)\b/gi;
    while ((m = dcRe.exec(line)) !== null) {
      pushMarket(MarketCategory.DOUBLE_CHANCE, period, m[1].toUpperCase(), null, m[2], line);
      matchedAny = true;
    }

    // DNB
    const dnbRe = /\bDNB\s*(1|2|Home|Away)\s+@?\s*([+-]?\d+(?:[.,/]\d+)?)\b/gi;
    while ((m = dnbRe.exec(line)) !== null) {
      const pick = m[1].toLowerCase().includes('2') || m[1].toLowerCase() === 'away' ? 'DNB 2' : 'DNB 1';
      pushMarket(MarketCategory.DNB, period, pick, null, m[2], line);
      matchedAny = true;
    }

    // Asian Handicap: H1(-0.25) 1.72, AH Home -0.75 1.92
    const ahRe = /\b(?:H([12])\s*\(\s*([+-]?\d+(?:\.\d+)?)\s*\)|AH\s+(Home|Away|1|2)\s+([+-]?\d+(?:\.\d+)?))\s+@?\s*([+-]?\d+(?:[.,/]\d+)?)\b/gi;
    while ((m = ahRe.exec(line)) !== null) {
      const side = (m[1] === '2' || (m[3] && /2|away/i.test(m[3]))) ? 'Away' : 'Home';
      const lineNum = Number(m[2] ?? m[4]);
      pushMarket(MarketCategory.ASIAN_HANDICAP, period, side, lineNum, m[5], line);
      matchedAny = true;
    }

    // Corners / Cards / Booking Points O/U
    const propOuRe = /\b(Corners?|Cards?|Booking(?:\s*Points?)?)\s+(Over|Under|TO|TU|O|U)\s*(\d+(?:\.\d+)?)\s+@?\s*([+-]?\d+(?:[.,/]\d+)?)\b/gi;
    while ((m = propOuRe.exec(line)) !== null) {
      const kindRaw = m[1].toLowerCase();
      const cat = kindRaw.startsWith('corner')
        ? MarketCategory.CORNERS_OU
        : kindRaw.startsWith('card')
          ? MarketCategory.CARDS_OU
          : MarketCategory.BOOKING_POINTS_OU;
      const sel = /^o|^t?o/i.test(m[2]) ? 'Over' : 'Under';
      pushMarket(cat, period, sel, Number(m[3]), m[4], line);
      matchedAny = true;
    }

    // Goals O/U (skip if propOu matched)
    if (!/\b(Corners?|Cards?|Booking)\b/i.test(line) && !/[&+]/.test(line)) {
      const ouRe = /\b(TO|TU|Over|Under)\s*(\d+(?:\.\d+)?)\s+@?\s*([+-]?\d+(?:[.,/]\d+)?)\b/gi;
      while ((m = ouRe.exec(line)) !== null) {
        const sel = /^(?:to|over)$/i.test(m[1]) ? 'Over' : 'Under';
        pushMarket(MarketCategory.OVER_UNDER, period, sel, Number(m[2]), m[3], line);
        matchedAny = true;
      }
    }

    // BTTS
    const bttsRe = /\bBTTS\s+(Yes|No|GG|NG)\s+@?\s*([+-]?\d+(?:[.,/]\d+)?)\b/gi;
    while ((m = bttsRe.exec(line)) !== null) {
      const sel = /^(?:yes|gg)$/i.test(m[1]) ? 'Yes' : 'No';
      pushMarket(MarketCategory.BTTS, period, sel, null, m[2], line);
      matchedAny = true;
    }

    // HT/FT
    const htftRe = /\bHT\/FT\s+([1X2]\/[1X2])\s+@?\s*([+-]?\d+(?:[.,/]\d+)?)\b/gi;
    while ((m = htftRe.exec(line)) !== null) {
      pushMarket(MarketCategory.HT_FT, 'FT', m[1].toUpperCase(), null, m[2], line);
      matchedAny = true;
    }

    // Combo e.g. "1 & O2.5 2.75"
    if (/[&]/.test(line)) {
      const comboMatch = line.match(/^(.+?&.+?)\s+@?\s*([+-]?\d+(?:[.,/]\d+)?)$/);
      if (comboMatch) {
        pushMarket(MarketCategory.COMBO, period, comboMatch[1].trim(), null, comboMatch[2], line);
        matchedAny = true;
      }
    }

    if (!matchedAny) {
      unparsedLines.push(line);
    }
  }

  return { detectedFormat: 'TEXT_1XBET', rows, unparsedLines };
}

export function splitThreadIntoClaims(threadText: string): string[] {
  return threadText
    .split(/\r?\n+/)
    .map((line) => line.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, '').trim())
    .filter((line) => line.length >= 8);
}

export function exportTicketsToCSV(tickets: TicketRecord[]): string {
  const headers = [
    'ID',
    'Label',
    'Mode',
    'Legs',
    'StakeIDR',
    'RawOdds',
    'EffOdds',
    'Status',
    'ActualPayoutIDR',
    'ActualProfitIDR',
    'CreatedAt',
  ];
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const rows = tickets.map((t) =>
    [
      t.id,
      t.label,
      t.betType === 'SYSTEM' ? `SYSTEM:${t.systemPreset}` : t.betType,
      t.legs.map((l) => `${l.matchLabel} [${l.selection}${l.line !== null ? ` ${l.line}` : ''} @${l.oddsAtPlacement}]`).join(' | '),
      t.stakeIDR,
      t.metrics.rawOdds.toFixed(3),
      t.metrics.effOdds.toFixed(3),
      t.overallStatus,
      t.actualPayoutIDR ?? '',
      t.actualProfitIDR ?? '',
      t.createdAt,
    ]
      .map(esc)
      .join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}
