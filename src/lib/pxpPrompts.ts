import {
  MarketRecord,
  MatchRecord,
  ResearchSource,
} from '../types/pxp';
import { formatKickoffWIB, formatMarketSelection, formatOdds } from './pxpMath';

export const STRICT_OCR_EXTRACTION_PROMPT = `Anda adalah mesin ekstraksi OCR khusus kupon dan tampilan pasaran sepak bola (1xBet).

ATURAN ANTI-HALUSINASI (WAJIB):
1. Baca HANYA teks dan angka yang benar-benar terlihat jelas di gambar.
2. DILARANG menebak, melengkapi, atau mengarang angka odds, line handicap, nama tim, atau liga yang buram, terpotong, atau tertutup watermark. Jika tidak terbaca jelas, isi nilai null dan jelaskan di array "image_issues".
3. Pisahkan dengan tegas apakah tampilan berstatus "PRE_MATCH", "LIVE", atau "UNKNOWN".
4. Kembalikan HANYA JSON murni (tanpa penjelasan tambahan di luar blok JSON) sesuai skema persis berikut:

{
  "bookmaker": "1xBet",
  "mode": "PRE_MATCH",
  "match_clock_if_live": null,
  "currency": "IDR",
  "captured_odds_total_if_slip": null,
  "image_issues": [],
  "selections": [
    {
      "home_team": "Nama Tim Tuan Rumah",
      "away_team": "Nama Tim Tamu",
      "league": "Nama Liga atau null",
      "kickoff_raw": "Teks waktu kickoff jika terlihat atau null",
      "market_category": "1X2 | DOUBLE_CHANCE | DNB | ASIAN_HANDICAP | OVER_UNDER | BTTS | CORNERS_OU | CARDS_OU | BOOKING_POINTS_OU | HT_FT | COMBO",
      "period": "FT | HT",
      "selection": "1 | X | 2 | Home | Away | Over | Under | Yes | No | ...",
      "line": -0.75,
      "odds": 1.92,
      "confidence": "HIGH | MED | LOW",
      "raw_text": "potongan teks asli pada gambar"
    }
  ]
}`;

export interface FactCheckPromptOptions {
  matches: MatchRecord[];
  markets: MarketRecord[];
  sources: ResearchSource[];
  topics: {
    schedule: boolean;
    odds: boolean;
    xgForm: boolean;
    cornersCards: boolean;
    injuriesLineup: boolean;
    claims: boolean;
  };
  compact: boolean;
  timezone: string;
}

export function generateFactCheckPrompt(opts: FactCheckPromptOptions): string {
  const today = new Date().toLocaleString('id-ID', {
    timeZone: opts.timezone || 'Asia/Jakarta',
    dateStyle: 'full',
    timeStyle: 'short',
  });

  const activeSources = opts.sources.filter((s) => s.enabled);
  const selectedTopics: string[] = [];
  if (opts.topics.schedule) selectedTopics.push('Jadwal resmi, status laga, & kickoff WIB');
  if (opts.topics.odds) selectedTopics.push('Odds terbaru 1xBet / pergerakan line (jika terakses, cantumkan jam cek)');
  if (opts.topics.xgForm) selectedTopics.push('xG, xGA, dan form 5 laga terakhir kandang/tandang');
  if (opts.topics.cornersCards) selectedTopics.push('Rata-rata Corners FT/HT, Kartu Kuning/Merah, & profil wasit');
  if (opts.topics.injuriesLineup) selectedTopics.push('Absensi pemain (OUT/DOUBTFUL/SUSPENDED) & prediksi/rilis XI');
  if (opts.topics.claims) selectedTopics.push('Audit kebenaran setiap klaim thread satu per satu');

  const lines: string[] = [];
  lines.push(
    opts.compact
      ? `PERAN: Auditor fakta sepak bola berbasis Google Search Grounding.`
      : `PERAN: Anda adalah analis & auditor fakta sepak bola independen. WAJIB aktifkan Grounding with Google Search untuk setiap klaim di bawah ini.`
  );
  lines.push(`WAKTU ACUAN: ${today} (${opts.timezone || 'Asia/Jakarta'})`);
  lines.push('');

  lines.push('ATURAN ANTI-HALUSINASI (TIDAK BOLEH DILANGGAR):');
  lines.push('1. WAJIB cantumkan URL sumber dan tanggal publikasi/pembaruan untuk setiap fakta terverifikasi.');
  lines.push('2. Jika suatu data (terutama odds spesifik 1xBet, geo-blocked page, atau starting XI final) tidak ditemukan di hasil pencarian, tulis persis: NOT FOUND / TIDAK TERVERIFIKASI.');
  lines.push('3. DILARANG mengarang skor, jumlah corner, kartu, absensi pemain, maupun odds.');
  lines.push('4. Bedakan tegas nilai 0 nyata dengan data belum tersedia (null).');
  lines.push('');

  if (selectedTopics.length > 0) {
    lines.push('FOKUS VERIFIKASI:');
    selectedTopics.forEach((t, i) => lines.push(`${i + 1}. ${t}`));
    lines.push('');
  }

  lines.push(`SUMBER RUJUKAN PRIORITAS (${activeSources.length} tercentang):`);
  if (activeSources.length === 0) {
    lines.push('- (Belum ada sumber tercentang di Registry PXP)');
  } else {
    activeSources.forEach((s) => {
      lines.push(
        opts.compact
          ? `- ${s.name} [${s.category}]`
          : `- ${s.name} (${s.category} · akses: ${s.accessStatus}) — ${s.url}`
      );
    });
  }
  lines.push('');

  lines.push(`DAFTAR PERTANDINGAN (${opts.matches.length}):`);
  if (opts.matches.length === 0) {
    lines.push('- (Tidak ada pertandingan dipilih)');
  } else {
    opts.matches.forEach((m, idx) => {
      lines.push(
        `\n[${idx + 1}] ${m.homeTeam} vs ${m.awayTeam} | ${m.league} | Kickoff: ${formatKickoffWIB(m.kickoffISO, opts.timezone)} | Status Laga: ${m.status} | Label Data: [${m.verificationStatus}]`
      );
      if (!opts.compact) {
        const rs = m.realStats;
        const scoreStr =
          rs.ftHome !== null && rs.ftAway !== null
            ? `FT ${rs.ftHome}-${rs.ftAway} (HT ${rs.htHome ?? '—'}-${rs.htAway ?? '—'})`
            : 'Belum ada skor final';
        const xgStr =
          rs.xgHome !== null && rs.xgAway !== null
            ? `xG ${rs.xgHome}-${rs.xgAway}`
            : 'xG: NULL';
        lines.push(`    Statistik tercatat: ${scoreStr} | ${xgStr} | Corner FT: ${rs.cornersFtHome ?? '—'}-${rs.cornersFtAway ?? '—'} | Kuning: ${rs.yellowHome ?? '—'}-${rs.yellowAway ?? '—'}`);
      }

      const mMarkets = opts.markets.filter((mk) => mk.matchId === m.id);
      if (mMarkets.length > 0) {
        const summary = mMarkets
          .slice(0, opts.compact ? 4 : 10)
          .map(
            (mk) =>
              `${formatMarketSelection(mk.category, mk.selection, mk.line, mk.period)} @ ${formatOdds(mk.odds)} [${mk.verificationStatus}]`
          )
          .join('; ');
        lines.push(`    Pasaran tercatat: ${summary}`);
      }

      if (m.absences.length > 0 && !opts.compact) {
        lines.push(
          `    Absensi tercatat: ${m.absences.map((a) => `${a.player} (${a.team}/${a.status}) [${a.verificationStatus}]`).join(', ')}`
        );
      }

      if (opts.topics.claims && m.claims.length > 0) {
        lines.push('    KLAIM THREAD UNTUK DIAUDIT:');
        m.claims.forEach((c, ci) => {
          lines.push(`      ${idx + 1}.${ci + 1} [${c.status}] "${c.text}"`);
        });
      }
    });
  }

  lines.push('');
  lines.push('FORMAT OUTPUT YANG DIHARAPKAN:');
  lines.push('Bagian A — Tabel Verifikasi Klaim:');
  lines.push('| KLAIM | STATUS (VERIFIED REAL / PARTIAL / HOAX/FALSE / NOT FOUND) | BUKTI & KOREKSI | URL & TANGGAL |');
  if (!opts.compact) {
    lines.push('');
    lines.push('Bagian B — JSON Siap Import Kembali ke PXP Ingestion Lab:');
    lines.push('```json');
    lines.push('[');
    lines.push('  {');
    lines.push('    "league": "...",');
    lines.push('    "home_team": "...",');
    lines.push('    "away_team": "...",');
    lines.push('    "market_category": "1X2",');
    lines.push('    "period": "FT",');
    lines.push('    "selection": "1",');
    lines.push('    "line": null,');
    lines.push('    "odds": null,');
    lines.push('    "confidence": "HIGH | MED | LOW",');
    lines.push('    "raw_text": "ringkasan sumber & tanggal"');
    lines.push('  }');
    lines.push(']');
    lines.push('```');
  }

  return lines.join('\n');
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
