import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoSettleLeg,
  calculateKellyStakeIDR,
  calculateOverround,
  calculateStraightParlay,
  calculateSystemBets,
  formatIDR,
  getPresetSizes,
  parseOddsInput,
  settleHandicap,
  settleOverUnder,
} from './pxpMath';
import { checkSlipConflicts, hasHardConflict } from './pxpSgp';
import { parseIngestionInput, sanitizeUrl, splitThreadIntoClaims } from './pxpParser';
import { generateFactCheckPrompt } from './pxpPrompts';
import {
  americanToDecimal,
  extractFeaturedPlayersFromSummary,
  extractFeaturedPlayersFromTeamRoster,
  extractLeagueIdFromUid,
  extractLeagueMetaFromSummary,
  parseEspnScoreboard,
  parseEspnSummary,
} from './liveMatchParser';
import {
  buildMatchPrediction,
  findSimpleSlipConflicts,
} from './matchProbability';
import {
  formatOddsByMode,
  getEdgeVerdict,
  getLegMultiplier,
} from './oddsFormat';
import {
  extractLivescoreStarters,
  mergeGlobalMatches,
  parseLivescoreBoard,
  parseLivescoreDateISO,
  parseLivescoreSummary,
} from './livescoreParser';
import { LIVE_LEAGUES } from '../types/live';
import { DEFAULT_SETTINGS, DEFAULT_SOURCES, DEFAULT_TEAM_ALIASES, EMPTY_REAL_STATS } from './pxpConstants';
import {
  MarketCategory,
  SettlementOutcome,
  TicketLeg,
  VerificationStatus,
} from '../types/pxp';

test('exact 4-leg quarter-ball parlay test: Rp 100.000 -> Rp 131.400 (+31.40%)', () => {
  const ahOutcome = settleHandicap(1, 0, 'HOME', -0.75);
  assert.equal(ahOutcome, SettlementOutcome.HALF_WIN);

  const ouOutcome = settleOverUnder(2, 2.25, 'Over');
  assert.equal(ouOutcome, SettlementOutcome.HALF_LOSE);

  const res = calculateStraightParlay(
    [
      { odds: 1.80, userProb: 0.58, outcome: SettlementOutcome.WIN },
      { odds: 1.92, userProb: 0.54, outcome: ahOutcome },
      { odds: 1.95, userProb: 0.51, outcome: SettlementOutcome.PUSH },
      { odds: 2.00, userProb: 0.50, outcome: ouOutcome },
    ],
    100_000
  );

  assert.ok(Math.abs(res.effOdds - 1.314) < 1e-9);
  assert.equal(res.grossPayoutIDR, 131_400);
  assert.equal(res.netProfitIDR, 31_400);
  assert.ok(Math.abs(res.roiPct - 31.4) < 1e-9);
  assert.equal(formatIDR(res.grossPayoutIDR), 'Rp 131.400');
});

test('quarter-ball AH and O/U edge cases', () => {
  assert.equal(settleHandicap(0, 1, 'HOME', 0.75), SettlementOutcome.HALF_LOSE);
  assert.equal(settleHandicap(1, 1, 'HOME', -0.25), SettlementOutcome.HALF_LOSE);
  assert.equal(settleHandicap(1, 1, 'HOME', 0.25), SettlementOutcome.HALF_WIN);
  assert.equal(settleHandicap(2, 0, 'HOME', -1.75), SettlementOutcome.HALF_WIN);
  assert.equal(settleOverUnder(3, 2.75, 'Over'), SettlementOutcome.HALF_WIN);
  assert.equal(settleOverUnder(3, 2.75, 'Under'), SettlementOutcome.HALF_LOSE);
  assert.equal(settleOverUnder(2, 2.0, 'Over'), SettlementOutcome.PUSH);
});

test('auto-settlement preserves null as PENDING and respects booking points', () => {
  const emptyStats = EMPTY_REAL_STATS();
  assert.equal(
    autoSettleLeg(MarketCategory.ONE_X_TWO, '1', null, 'FT', emptyStats, DEFAULT_SETTINGS.bookingRules),
    SettlementOutcome.PENDING
  );

  const statsWithZero = {
    ...EMPTY_REAL_STATS(),
    htHome: 0,
    htAway: 0,
    ftHome: 0,
    ftAway: 0,
    yellowHome: 2,
    yellowAway: 2,
    redHome: 1,
    redAway: 0,
  };
  assert.equal(
    autoSettleLeg(MarketCategory.OVER_UNDER, 'Under', 0.5, 'FT', statsWithZero, DEFAULT_SETTINGS.bookingRules),
    SettlementOutcome.WIN
  );
  // 4 yellows * 10 + 1 red * 25 = 65 booking points -> Over 55.5 WIN
  assert.equal(
    autoSettleLeg(MarketCategory.BOOKING_POINTS_OU, 'Over', 55.5, 'FT', statsWithZero, DEFAULT_SETTINGS.bookingRules),
    SettlementOutcome.WIN
  );
});

test('odds conversion (decimal, fractional, American) & overround/vig', () => {
  assert.equal(parseOddsInput('1.85').decimal, 1.85);
  assert.equal(parseOddsInput('17/20').decimal, 1.85);
  assert.equal(parseOddsInput('+150').decimal, 2.5);
  assert.ok(Math.abs((parseOddsInput('-118').decimal ?? 0) - 1.8475) < 0.001);

  const vig = calculateOverround([1.95, 3.60, 3.85]);
  assert.ok(vig !== null);
  assert.ok(vig.vigPct > 4 && vig.vigPct < 6);
  const sumProp = vig.proportionalProbs.reduce((a, b) => a + b, 0);
  const sumPow = vig.powerProbs.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sumProp - 1) < 1e-6);
  assert.ok(Math.abs(sumPow - 1) < 1e-6);
});

test('Kelly criterion and System/Round Robin (Trixie, Yankee, Banker)', () => {
  const kelly = calculateKellyStakeIDR(0.58, 2.0, 5_000_000, 0.25, 5);
  assert.ok(kelly !== null);
  assert.ok(kelly.stakeIDR > 0 && kelly.stakeIDR <= 250_000);
  assert.equal(kelly.stakeIDR % 1000, 0);

  const trixieSizes = getPresetSizes('TRIXIE', 3);
  const trixie = calculateSystemBets(
    [
      { id: '1', odds: 2.0, userProb: 0.55, outcome: SettlementOutcome.WIN },
      { id: '2', odds: 1.8, userProb: 0.58, outcome: SettlementOutcome.WIN },
      { id: '3', odds: 1.9, userProb: 0.55, outcome: SettlementOutcome.LOSE },
    ],
    trixieSizes,
    100_000,
    'TOTAL'
  );
  assert.equal(trixie.comboCount, 4); // 3 doubles + 1 treble
  // Only double (1,2) hits: stake 25_000 * 2.0 * 1.8 = 90_000
  assert.equal(trixie.scenarioGrossPayoutIDR, 90_000);
  assert.equal(trixie.scenarioNetProfitIDR, -10_000);

  const bankerSys = calculateSystemBets(
    [
      { id: 'b', odds: 1.5, userProb: 0.7, isBanker: true, outcome: SettlementOutcome.WIN },
      { id: 'r1', odds: 2.0, userProb: 0.55, outcome: SettlementOutcome.WIN },
      { id: 'r2', odds: 2.0, userProb: 0.55, outcome: SettlementOutcome.LOSE },
    ],
    [2],
    100_000,
    'TOTAL'
  );
  assert.equal(bankerSys.comboCount, 2); // (b,r1) and (b,r2)
  assert.equal(bankerSys.scenarioGrossPayoutIDR, 150_000);
});

test('SGP conflict detection blocks contradictions and decomposes combos', () => {
  const baseLeg = (id: string, matchId: string, category: MarketCategory, selection: string, line: number | null = null): TicketLeg => ({
    marketId: id,
    matchId,
    matchLabel: 'Arsenal vs Liverpool',
    league: 'EPL',
    category,
    period: 'FT',
    selection,
    line,
    oddsAtPlacement: 1.9,
    userProbAtPlacement: null,
    verificationStatus: VerificationStatus.FROM_PASTE,
    manualSettlement: null,
  });

  // BTTS Yes + Under 1.5 Goals => mathematically impossible HARD_CONFLICT
  const c1 = checkSlipConflicts([
    baseLeg('a', 'm1', MarketCategory.BTTS, 'Yes'),
    baseLeg('b', 'm1', MarketCategory.OVER_UNDER, 'Under', 1.5),
  ]);
  assert.equal(c1.length, 1);
  assert.equal(hasHardConflict(c1), true);

  // Combo "1 & Over 2.5" vs "2" => HARD_CONFLICT
  const c2 = checkSlipConflicts([
    baseLeg('c', 'm1', MarketCategory.COMBO, '1 & Over 2.5'),
    baseLeg('d', 'm1', MarketCategory.ONE_X_TWO, '2'),
  ]);
  assert.equal(hasHardConflict(c2), true);

  // Cross-match legs => zero conflicts
  const c3 = checkSlipConflicts([
    baseLeg('e', 'm1', MarketCategory.ONE_X_TWO, '1'),
    baseLeg('f', 'm2', MarketCategory.ONE_X_TWO, '1'),
  ]);
  assert.equal(c3.length, 0);
});

test('Smart Parser handles 1xBet text, JSON OCR fence, aliases, and unparsed lines', () => {
  const rawText = `[Premier League]
Man Utd - Spurs
W1 1.95 X 3.60 W2 3.85
H1(-0.75) 1.92
TO 2.5 1.82
BTTS Yes 1.68
Corners Over 9.5 1.90
Baris aneh tanpa odds sama sekali`;

  const res = parseIngestionInput(rawText, {
    defaultLeague: 'General',
    defaultMode: 'PRE_MATCH',
    defaultBookmaker: '1xBet',
    origin: 'PASTE',
    aliases: DEFAULT_TEAM_ALIASES,
    existingMatches: [],
  });
  assert.equal(res.detectedFormat, 'TEXT_1XBET');
  assert.equal(res.rows[0].homeTeam, 'Manchester United');
  assert.equal(res.rows[0].awayTeam, 'Tottenham Hotspur');
  assert.equal(res.rows.length, 7);
  assert.equal(res.unparsedLines.length, 1);

  const ocrJson = '```json\n{"mode":"LIVE","selections":[{"home_team":"PSG","away_team":"Inter","market_category":"OVER_UNDER","period":"FT","selection":"Over","line":2.5,"odds":null,"confidence":"LOW",}]}\n```';
  const ocrRes = parseIngestionInput(ocrJson, {
    defaultLeague: 'UCL',
    defaultMode: 'PRE_MATCH',
    defaultBookmaker: '1xBet',
    origin: 'OCR',
    aliases: DEFAULT_TEAM_ALIASES,
    existingMatches: [],
  });
  assert.equal(ocrRes.detectedFormat, 'JSON');
  assert.equal(ocrRes.rows[0].homeTeam, 'Paris Saint-Germain');
  assert.equal(ocrRes.rows[0].odds, null);
  assert.equal(ocrRes.rows[0].verificationStatus, VerificationStatus.NEEDS_CHECK);

  assert.equal(sanitizeUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeUrl('https://fbref.com/en/'), 'https://fbref.com/en/');
  assert.equal(splitThreadIntoClaims('1. Klaim pertama cukup panjang\n- Klaim kedua cukup panjang\nhi').length, 2);
});

test('Fact-check prompt includes anti-hallucination rule and active sources', () => {
  const prompt = generateFactCheckPrompt({
    matches: [],
    markets: [],
    sources: DEFAULT_SOURCES,
    topics: {
      schedule: true,
      odds: true,
      xgForm: true,
      cornersCards: false,
      injuriesLineup: true,
      claims: true,
    },
    compact: false,
    timezone: 'Asia/Jakarta',
  });
  assert.ok(prompt.includes('NOT FOUND / TIDAK TERVERIFIKASI'));
  assert.ok(prompt.includes('FBref'));
  assert.ok(prompt.includes('Bagian B'));
});

test('ESPN liveMatchParser parses scoreboard, odds conversion, and summary stats', () => {
  assert.equal(americanToDecimal('+150'), 2.5);
  assert.equal(americanToDecimal('-120'), 1.833);
  assert.equal(americanToDecimal('EVEN'), 2.0);
  assert.equal(americanToDecimal(null), null);

  const mockBoard = {
    events: [
      {
        id: '401879182',
        date: '2026-12-31T15:00Z',
        status: { displayClock: "62'", type: { state: 'in', name: 'STATUS_IN_PROGRESS', shortDetail: "62'" } },
        competitions: [
          {
            venue: { fullName: 'Elland Road' },
            competitors: [
              { homeAway: 'home', score: '2', form: 'WWLDW', team: { displayName: 'Leeds United', abbreviation: 'LEE', logo: 'https://a.espncdn.com/leeds.png' } },
              { homeAway: 'away', score: '1', form: 'LDLLL', team: { displayName: 'Everton', abbreviation: 'EVE', logo: 'javascript:alert(1)' } },
            ],
            odds: [
              {
                provider: { displayName: 'DraftKings' },
                moneyline: { home: { open: { odds: '-115' }, close: { odds: '-120' } }, draw: { close: { odds: '+255' } }, away: { close: { odds: '+360' } } },
                total: { over: { close: { line: 'o2.5', odds: '+105' } }, under: { close: { line: 'u2.5', odds: '-135' } } },
                pointSpread: { home: { close: { line: '-0.5', odds: '-135' } }, away: { close: { line: '+0.5', odds: '-105' } } },
              },
            ],
          },
        ],
      },
    ],
  };

  const parsed = parseEspnScoreboard(mockBoard, LIVE_LEAGUES[0]);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].state, 'LIVE');
  assert.equal(parsed[0].homeScore, 2);
  assert.equal(parsed[0].awayScore, 1);
  assert.equal(parsed[0].awayLogo, ''); // javascript: URL blocked!
  assert.equal(parsed[0].odds?.provider, 'DraftKings');
  assert.equal(parsed[0].odds?.homeWin, 1.833);
  assert.equal(parsed[0].odds?.overLine, 2.5);
  assert.equal(parsed[0].odds?.spreadLine, -0.5);

  const mockSummary = {
    boxscore: {
      teams: [
        { homeAway: 'home', team: { displayName: 'Leeds United' }, statistics: [{ name: 'wonCorners', displayValue: '7' }, { name: 'yellowCards', displayValue: '2' }, { name: 'possessionPct', displayValue: '58.4' }] },
        { homeAway: 'away', team: { displayName: 'Everton' }, statistics: [{ name: 'wonCorners', displayValue: '3' }, { name: 'yellowCards', displayValue: '3' }, { name: 'redCards', displayValue: '1' }] },
      ],
    },
    header: {
      competitions: [
        {
          status: { period: 2, type: { state: 'post', name: 'STATUS_FULL_TIME' } },
          details: [
            { scoringPlay: true, clock: { displayValue: "18'" }, team: { displayName: 'Leeds United' } },
            { scoringPlay: true, clock: { displayValue: "60'" }, team: { displayName: 'Everton' } },
          ],
        },
      ],
    },
    keyEvents: [
      { type: { text: 'Goal' }, clock: { displayValue: "18'" }, team: { displayName: 'Leeds United' }, text: 'Goal Leeds!' },
      { type: { text: 'Yellow Card' }, clock: { displayValue: "33'" }, team: { displayName: 'Everton' }, text: 'YC Everton' },
    ],
  };

  const sum = parseEspnSummary(mockSummary, 'eng.1', '401879182');
  assert.equal(sum.htHome, 1);
  assert.equal(sum.htAway, 0);
  assert.equal(sum.homeStats.corners, 7);
  assert.equal(sum.awayStats.redCards, 1);
  assert.equal(sum.keyEvents.length, 2);
});

test('global leagues & real featured player extraction from ESPN summary/roster', () => {
  assert.equal(extractLeagueIdFromUid('s:600~l:18992~e:401800001'), '18992');
  assert.equal(extractLeagueIdFromUid('invalid'), '');

  const globalBoard = {
    events: [
      {
        id: '70123456',
        uid: 's:600~l:18992~e:70123456',
        date: '2026-12-31T17:00Z',
        season: { slug: '2026-27-saudi-pro-league' },
        status: { displayClock: '', type: { state: 'pre', name: 'STATUS_SCHEDULED', shortDetail: 'Scheduled' } },
        competitions: [
          {
            competitors: [
              { homeAway: 'home', team: { id: '9001', displayName: 'Al Taawoun', abbreviation: 'TAA' } },
              { homeAway: 'away', team: { id: '9002', displayName: 'Al Ittihad', abbreviation: 'ITT' } },
            ],
          },
        ],
      },
    ],
  };

  const parsedGlobal = parseEspnScoreboard(globalBoard, null);
  assert.equal(parsedGlobal.length, 1);
  assert.equal(parsedGlobal[0].leagueId, '18992');
  assert.equal(parsedGlobal[0].leagueSlug, 'id.18992');
  assert.equal(parsedGlobal[0].leagueName, 'Saudi Pro League');
  assert.equal(parsedGlobal[0].homeTeamId, '9001');

  const mockGlobalSummary = {
    header: {
      league: { slug: 'ksa.1', name: 'Saudi Pro League', shortName: 'Saudi Pro' },
      competitions: [
        {
          competitors: [
            { team: { displayName: 'Al Taawoun', logos: [{ href: 'https://a.espncdn.com/taa.png' }] } },
            { team: { displayName: 'Al Ittihad', logos: [{ href: 'https://a.espncdn.com/itt.png' }] } },
          ],
        },
      ],
    },
    rosters: [
      {
        team: { displayName: 'Al Ittihad' },
        roster: [
          {
            starter: true,
            jersey: '9',
            position: { abbreviation: 'FW' },
            athlete: {
              id: '233217',
              displayName: 'Karim Benzema',
              headshot: { href: 'https://a.espncdn.com/i/headshots/soccer/players/full/233217.png' },
            },
          },
          {
            starter: true,
            athlete: {
              id: '999',
              displayName: 'Bad Url Player',
              headshot: { href: 'javascript:alert(1)' },
            },
          },
        ],
      },
    ],
    leaders: [
      {
        team: { displayName: 'Al Taawoun' },
        leaders: [
          {
            name: 'goalsLeaders',
            leaders: [
              {
                displayValue: '10 Goals',
                athlete: {
                  id: '233217', // duplicate ID should be deduped!
                  displayName: 'Karim Benzema',
                  headshot: { href: 'https://a.espncdn.com/i/headshots/soccer/players/full/233217.png' },
                },
              },
            ],
          },
          {
            name: 'assistsLeaders',
            leaders: [
              {
                displayValue: '7 Assists',
                athlete: {
                  id: '456789',
                  displayName: 'Alvaro Medran',
                  position: { abbreviation: 'MF' },
                  headshot: { href: 'https://a.espncdn.com/i/headshots/soccer/players/full/456789.png' },
                },
              },
            ],
          },
        ],
      },
    ],
  };

  const meta = extractLeagueMetaFromSummary(mockGlobalSummary);
  assert.deepEqual(meta, { slug: 'ksa.1', name: 'Saudi Pro League', shortName: 'Saudi Pro' });

  const players = extractFeaturedPlayersFromSummary(mockGlobalSummary, parsedGlobal[0]);
  assert.equal(players.length, 2); // bad url rejected + duplicate id deduped
  assert.equal(players[0].name, 'Karim Benzema');
  assert.equal(players[0].statHighlight, 'Starter XI');
  assert.equal(players[1].name, 'Alvaro Medran');
  assert.equal(players[1].statHighlight, 'Top Assist · 7 Assists');

  const rosterPlayers = extractFeaturedPlayersFromTeamRoster(
    {
      athletes: [
        { id: '11', displayName: 'Valid Keeper', jersey: '1', position: { abbreviation: 'GK' }, headshot: { href: 'https://a.espncdn.com/p11.png' } },
        { id: '12', displayName: 'No Photo', position: { abbreviation: 'DF' } },
      ],
    },
    'Al Taawoun',
    'https://a.espncdn.com/taa.png',
    parsedGlobal[0]
  );
  assert.equal(rosterPlayers.length, 1);
  assert.equal(rosterPlayers[0].name, 'Valid Keeper');
});

test('matchProbability produces coherent 1X2/BTTS/OU/AH/Combo probabilities across pre-match, live, and FT', () => {
  const preMatch = {
    eventId: '1001',
    leagueSlug: 'eng.1',
    leagueName: 'Premier League',
    leagueShort: 'EPL',
    country: 'England',
    kickoffISO: '2026-12-31T19:00Z',
    state: 'SCHEDULED' as const,
    stateDetail: 'Scheduled',
    displayClock: '',
    venue: 'Anfield',
    homeTeam: 'Liverpool',
    awayTeam: 'Arsenal',
    homeAbbr: 'LIV',
    awayAbbr: 'ARS',
    homeLogo: '',
    awayLogo: '',
    homeForm: 'WWWDW',
    awayForm: 'WLDWW',
    homeScore: null,
    awayScore: null,
    htHome: null,
    htAway: null,
    odds: {
      provider: 'DraftKings',
      homeWin: 1.95,
      draw: 3.6,
      awayWin: 3.9,
      homeWinOpen: 2.0,
      overLine: 2.5,
      overOdds: 1.8,
      underOdds: 2.05,
      spreadLine: -0.5,
      spreadHomeOdds: 1.95,
      spreadAwayOdds: 1.9,
    },
    sourceUrl: 'https://www.espn.com',
  };

  const pre = buildMatchPrediction(preMatch, null);
  assert.equal(pre.confidence, 'TINGGI');
  const sum1x2 = pre.oneXTwo.reduce((acc, p) => acc + p.probability, 0);
  assert.ok(Math.abs(sum1x2 - 1) < 0.01);
  assert.ok(pre.oneXTwo[0].probability > pre.oneXTwo[2].probability);
  const sumBtts = pre.btts[0].probability + pre.btts[1].probability;
  assert.ok(Math.abs(sumBtts - 1) < 0.001);
  const hMinus05 = pre.handicap.find((h) => h.code === 'H-0.5');
  const aPlus05 = pre.handicap.find((h) => h.code === 'A+0.5');
  assert.ok(hMinus05 && aPlus05);
  assert.ok(Math.abs(hMinus05.probability + aPlus05.probability - 1) < 0.001);
  assert.ok(pre.topRecommendations.length >= 3);
  assert.ok(pre.exactScores.length === 4);

  // Live match 2-0 at 75': W1 high & Over 1.5 HIT (100%)
  const liveMatch = {
    ...preMatch,
    state: 'LIVE' as const,
    displayClock: "75'",
    homeScore: 2,
    awayScore: 0,
  };
  const live = buildMatchPrediction(liveMatch, null);
  assert.equal(live.isLiveAdjusted, true);
  assert.ok(live.oneXTwo[0].probability > 0.9);
  const o15 = live.overUnder.find((o) => o.code === 'O1.5');
  assert.equal(o15?.probability, 1);

  // FT 2-1: W1=100%, BTTS Yes=100%, Over 2.5=100%
  const ftMatch = {
    ...preMatch,
    state: 'FT' as const,
    homeScore: 2,
    awayScore: 1,
  };
  const ft = buildMatchPrediction(ftMatch, null);
  assert.equal(ft.oneXTwo[0].probability, 1);
  assert.equal(ft.oneXTwo[2].probability, 0);
  assert.equal(ft.btts[0].probability, 1);
  assert.equal(ft.overUnder.find((o) => o.code === 'O2.5')?.probability, 1);

  // Simple slip conflict check
  const conflicts = findSimpleSlipConflicts([
    {
      id: '1001|BTTS|YES',
      eventId: '1001',
      matchLabel: 'Liverpool vs Arsenal',
      leagueName: 'EPL',
      group: 'BTTS',
      code: 'YES',
      label: 'BTTS Yes',
      probability: 0.6,
      odds: 1.8,
      fairOdds: 1.67,
    },
    {
      id: '1001|OVER_UNDER|U1.5',
      eventId: '1001',
      matchLabel: 'Liverpool vs Arsenal',
      leagueName: 'EPL',
      group: 'OVER_UNDER',
      code: 'U1.5',
      label: 'Under 1.5 Gol',
      probability: 0.25,
      odds: 3.5,
      fairOdds: 4.0,
    },
  ]);
  assert.equal(conflicts.length, 1);
});

test('oddsFormat helpers convert DEC/US/FRAC, classify edge verdicts, and compute 5-state multipliers', () => {
  assert.equal(formatOddsByMode(2.5, 'DEC'), '2.50');
  assert.equal(formatOddsByMode(2.5, 'US'), '+150');
  assert.equal(formatOddsByMode(1.5, 'US'), '-200');
  assert.equal(formatOddsByMode(2.5, 'FRAC'), '3/2');
  assert.equal(formatOddsByMode(1.5, 'FRAC'), '1/2');
  assert.equal(formatOddsByMode(null, 'DEC'), '—');

  assert.equal(getEdgeVerdict(0.55, 2.0).verdict, 'VALUE'); // 55% vs 50% = +5%
  assert.equal(getEdgeVerdict(0.52, 2.0).verdict, 'FAIR');  // 52% vs 50% = +2%
  assert.equal(getEdgeVerdict(0.45, 2.0).verdict, 'SKIP');  // 45% vs 50% = -5%

  assert.equal(getLegMultiplier(2.2, 'WIN'), 2.2);
  assert.ok(Math.abs(getLegMultiplier(2.2, 'HALF_WIN') - 1.6) < 1e-9);
  assert.equal(getLegMultiplier(2.2, 'PUSH'), 1);
  assert.equal(getLegMultiplier(2.2, 'HALF_LOSE'), 0.5);
  assert.equal(getLegMultiplier(2.2, 'LOSE'), 0);
});

test('livescoreParser parses Wales Cymru Premier & Egypt leagues, merges without duplicates, and extracts starters', () => {
  assert.equal(parseLivescoreDateISO(20261231193000), '2026-12-31T12:30:00.000Z');

  const lsBoard = {
    Stages: [
      {
        Cnm: 'Wales',
        Snm: 'JD Cymru Premier',
        Ccd: 'wales',
        Scd: 'cymru-premier',
        Events: [
          {
            Eid: '1813223',
            Esd: 20261231193000,
            Eps: 'NS',
            T1: [{ ID: '2738', Nm: 'Airbus UK Broughton', Abr: 'AIR', Img: 'enet/2200.png' }],
            T2: [{ ID: '2831', Nm: "Connah's Quay", Abr: 'CON', Img: 'enet/2193.png' }],
          },
        ],
      },
      {
        Cnm: 'Egypt',
        Snm: 'Premier League',
        Ccd: 'egypt',
        Scd: 'premier-league',
        Events: [
          {
            Eid: '1900001',
            Esd: 20261230220000,
            Eps: 'FT',
            Tr1: '2',
            Tr2: '1',
            Trh1: '1',
            Trh2: '0',
            T1: [{ ID: '5001', Nm: 'Al Ahly', Abr: 'AHL', Img: 'enet/5001.png' }],
            T2: [{ ID: '5002', Nm: 'Zamalek', Abr: 'ZAM', Img: 'enet/5002.png' }],
          },
        ],
      },
      {
        Cnm: 'England',
        Snm: 'Premier League',
        Ccd: 'england',
        Scd: 'premier-league',
        Events: [
          {
            Eid: '1793690',
            Esd: 20261231023000,
            Eps: 'FT',
            Tr1: '1',
            Tr2: '3',
            T1: [{ ID: '1', Nm: 'Coventry City', Abr: 'COV' }],
            T2: [{ ID: '2', Nm: 'Brentford', Abr: 'BRE' }],
          },
        ],
      },
    ],
  };

  const parsed = parseLivescoreBoard(lsBoard);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].eventId, 'ls-1813223');
  assert.equal(parsed[0].leagueSlug, 'ls.wales.cymru-premier');
  assert.equal(parsed[0].country, 'Wales');
  assert.equal(parsed[1].leagueSlug, 'ls.egypt.premier-league');
  assert.equal(parsed[1].homeScore, 2);
  assert.equal(parsed[1].awayScore, 1);

  const espnDup = [
    {
      ...parsed[2],
      eventId: '999999',
      homeTeam: 'Coventry',
      awayTeam: 'Brentford FC',
      odds: {
        provider: 'DraftKings',
        homeWin: 3.1,
        draw: 3.4,
        awayWin: 2.2,
        homeWinOpen: null,
        overLine: 2.5,
        overOdds: 1.85,
        underOdds: 1.95,
        spreadLine: null,
        spreadHomeOdds: null,
        spreadAwayOdds: null,
      },
    },
  ];
  const merged = mergeGlobalMatches(espnDup, parsed);
  assert.equal(merged.length, 3); // deduplicated Coventry vs Brentford while keeping Wales & Egypt!
  assert.equal(merged[0].odds?.provider, 'DraftKings');

  const st = parseLivescoreSummary(
    { Stat: [{ Tnb: 1, Pss: 42, Shon: 4, Shof: 3, Shbl: 2, Cos: 5, Ycs: 2, Rcs: 0, Fls: 10 }] },
    { Trh1: 1, Trh2: 0, Incs: { '1': [{ Min: 12, Nm: 1, IT: 36, Pn: 'M. Salah', Sc: [1, 0] }] } },
    'ls.egypt.premier-league',
    'ls-1900001',
    'Al Ahly',
    'Zamalek'
  );
  assert.equal(st.homeStats.totalShots, 9);
  assert.equal(st.homeStats.corners, 5);
  assert.equal(st.htHome, 1);
  assert.equal(st.keyEvents[0].isGoal, true);

  const starters = extractLivescoreStarters(
    {
      Lu: [
        {
          Tnb: 1,
          Ps: [
            { Aid: '1', Fn: 'Carl', Ln: 'Rushworth', Pos: 1, Pon: 'Goalkeeper', Snu: 1, Rating: { Rt: 8.5 } },
            { Aid: '2', Fn: 'Mohamed', Ln: 'Salah', Pos: 4, Pon: 'Forward', Snu: 11, Rating: { Rt: 8.1 } },
            { Aid: '3', Fn: 'Declan', Ln: 'Rice', Pos: 3, Pon: 'Midfielder', Snu: 41, Rating: { Rt: 7.4 } },
          ],
        },
      ],
    },
    parsed[1]
  );
  assert.equal(starters[0].name, 'Mohamed Salah'); // outfield ranked before GK
});
