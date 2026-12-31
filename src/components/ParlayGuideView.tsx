import React from 'react';

const AH_ROWS = [
  { line: '0 (DNB)', win: 'Menang selisih ≥ 1 gol', push: 'Seri (uang kembali)', lose: 'Kalah ≥ 1 gol' },
  { line: '-0.25', win: 'Menang ≥ 1 gol', push: 'Seri → HALF LOSE (50% modal kembali)', lose: 'Kalah ≥ 1 gol' },
  { line: '+0.25', win: 'Menang ≥ 1 gol', push: 'Seri → HALF WIN (50% profit)', lose: 'Kalah ≥ 1 gol' },
  { line: '-0.5', win: 'Menang ≥ 1 gol', push: '—', lose: 'Seri atau kalah' },
  { line: '+0.5', win: 'Menang atau seri', push: '—', lose: 'Kalah ≥ 1 gol' },
  { line: '-0.75', win: 'Menang ≥ 2 gol', push: 'Menang 1 gol → HALF WIN', lose: 'Seri atau kalah' },
  { line: '+0.75', win: 'Menang atau seri', push: 'Kalah 1 gol → HALF LOSE', lose: 'Kalah ≥ 2 gol' },
  { line: '-1.0', win: 'Menang ≥ 2 gol', push: 'Menang tepat 1 gol (PUSH)', lose: 'Seri atau kalah' },
  { line: '-1.25', win: 'Menang ≥ 2 gol', push: 'Menang 1 gol → HALF LOSE', lose: 'Seri atau kalah' },
  { line: '-1.5', win: 'Menang ≥ 2 gol', push: '—', lose: 'Menang 1 gol, seri, atau kalah' },
];

const OU_ROWS = [
  { line: 'Over 2.0', desc: '3+ gol WIN · tepat 2 gol PUSH (odds 1.00) · 0–1 gol LOSE.' },
  { line: 'Over 2.25', desc: '3+ gol WIN · tepat 2 gol HALF LOSE (pengali 0.50) · 0–1 gol LOSE.' },
  { line: 'Over 2.5', desc: '3+ gol WIN · 0–2 gol LOSE. Tidak ada hasil seri/push.' },
  { line: 'Over 2.75', desc: '4+ gol WIN · tepat 3 gol HALF WIN (1 + (odds-1)/2) · 0–2 gol LOSE.' },
];

const MARKET_NOTES = [
  {
    title: 'Double Chance & DNB',
    body: '1X (Home/Seri), X2 (Away/Seri), 12 (bukan seri). Draw No Bet (DNB) mengembalikan modal jika berakhir seri di waktu normal 90 menit + injury time.',
  },
  {
    title: 'BTTS (Both Teams To Score)',
    body: 'Yes berarti kedua tim masing-masing mencetak minimal 1 gol (skor 1-1, 2-1, dst.). No jika salah satu atau kedua tim gagal mencetak gol.',
  },
  {
    title: 'Corners O/U',
    body: 'Menghitung jumlah sepak pojok yang benar-benar diambil (bukan sekadar diberikan wasit bila dibatalkan/waktu habis). Waktu standar 90 menit.',
  },
  {
    title: 'Cards & Booking Points',
    body: 'Aturan umum: Kartu Kuning = 10 poin, Kartu Merah langsung = 25 poin, dua kuning → merah maksimal 35 poin per pemain. Kartu pelatih/bench umumnya tidak dihitung.',
  },
];

export const ParlayGuideView: React.FC = () => {
  return (
    <section className="max-w-[1160px] mx-auto px-5 sm:px-9 pt-24 pb-16 space-y-8">
      <div className="border-b border-[#1E2530] pb-5">
        <div className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#10B981]">
          Referensi Cepat Market &amp; Matematika
        </div>
        <h1 className="font-display font-extrabold text-[28px] sm:text-[32px] text-[#ECEEF2] tracking-tight mt-1">
          Kamus Parlay &amp; Rumus EV
        </h1>
        <p className="text-[12.5px] text-[#8490A0] mt-1">
          Panduan settlement 5-kondisi (Win, Half Win, Push, Half Lose, Lose) serta cara membaca Value, Edge, dan Expected Value.
        </p>
      </div>

      {/* Exact 5-State Formula Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-xl bg-[#11151D] border border-[#1E2530] p-5 space-y-2">
          <div className="text-[10.5px] uppercase tracking-[0.07em] text-[#8490A0] font-semibold">
            Implied Prob &amp; Edge
          </div>
          <div className="font-num text-[13px] text-[#ECEEF2] space-y-1">
            <div>Implied % = 1 / Odds × 100%</div>
            <div>Edge % = Est. Prob % − Implied %</div>
          </div>
          <div className="pt-2 flex flex-wrap gap-2 font-num text-[10px] font-bold">
            <span className="px-2 py-0.5 rounded bg-[#10B981]/15 text-[#10B981] border border-[#10B981]/35">
              VALUE &gt; +3%
            </span>
            <span className="px-2 py-0.5 rounded bg-[#F59E0B]/15 text-[#F59E0B] border border-[#F59E0B]/35">
              FAIR 0–3%
            </span>
            <span className="px-2 py-0.5 rounded bg-[#EF4444]/15 text-[#EF4444] border border-[#EF4444]/35">
              SKIP &lt; 0%
            </span>
          </div>
        </div>

        <div className="rounded-xl bg-[#11151D] border border-[#1E2530] p-5 space-y-2">
          <div className="text-[10.5px] uppercase tracking-[0.07em] text-[#8490A0] font-semibold">
            True Prob &amp; EV Parlay
          </div>
          <div className="font-num text-[13px] text-[#ECEEF2] space-y-1">
            <div>True Prob = P₁ × P₂ × … × Pₙ</div>
            <div>EV (Rp) = (True Prob × Payout) − Modal</div>
          </div>
          <p className="text-[11px] text-[#8490A0] pt-1 leading-snug">
            Hindari menumpuk lebih dari 4 leg karena probabilitas gabungan turun eksponensial.
          </p>
        </div>

        <div className="rounded-xl bg-[#11151D] border border-[#1E2530] p-5 space-y-2">
          <div className="text-[10.5px] uppercase tracking-[0.07em] text-[#8490A0] font-semibold">
            Pengali Settlement 5-Kondisi
          </div>
          <ul className="font-num text-[11.5px] text-[#CBD5E1] space-y-1">
            <li><span className="text-[#10B981]">WIN</span> → Odds</li>
            <li><span className="text-[#F59E0B]">HALF WIN</span> → 1 + (Odds − 1) / 2</li>
            <li><span className="text-[#8490A0]">PUSH</span> → 1.00</li>
            <li><span className="text-[#F59E0B]">HALF LOSE</span> → 0.50</li>
            <li><span className="text-[#EF4444]">LOSE</span> → 0.00</li>
          </ul>
        </div>
      </div>

      {/* Asian Handicap Matrix */}
      <div className="rounded-xl bg-[#11151D] border border-[#1E2530] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1E2530]">
          <h2 className="font-display font-bold text-[15px] text-[#ECEEF2]">
            Tabel Asian Handicap (Quarter-Ball &amp; Full Line)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12px]">
            <thead>
              <tr className="bg-[#080A0E] text-[10px] uppercase tracking-[0.06em] text-[#8490A0] border-b border-[#1E2530]">
                <th className="py-2.5 px-4 text-left w-28">Line</th>
                <th className="py-2.5 px-4 text-left">Win</th>
                <th className="py-2.5 px-4 text-left">Seri / Split</th>
                <th className="py-2.5 px-4 text-left">Lose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2530]">
              {AH_ROWS.map((r) => (
                <tr key={r.line} className="hover:bg-white/[0.02]">
                  <td className="py-2.5 px-4 font-num font-bold text-[#ECEEF2]">{r.line}</td>
                  <td className="py-2.5 px-4 text-[#10B981]">{r.win}</td>
                  <td className="py-2.5 px-4 text-[#F59E0B]">{r.push}</td>
                  <td className="py-2.5 px-4 text-[#CBD5E1]">{r.lose}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Over/Under & Market Notes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl bg-[#11151D] border border-[#1E2530] p-5 space-y-3">
          <h2 className="font-display font-bold text-[15px] text-[#ECEEF2] border-b border-[#1E2530] pb-2">
            Over / Under Gol (.0 / .25 / .5 / .75)
          </h2>
          <div className="space-y-2.5">
            {OU_ROWS.map((row) => (
              <div key={row.line} className="flex gap-3 text-[12px]">
                <span className="font-num font-bold text-[#10B981] w-24 shrink-0">{row.line}</span>
                <span className="text-[#CBD5E1] leading-snug">{row.desc}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl bg-[#11151D] border border-[#1E2530] p-5 space-y-3">
          <h2 className="font-display font-bold text-[15px] text-[#ECEEF2] border-b border-[#1E2530] pb-2">
            Catatan Market Populer
          </h2>
          <div className="space-y-3">
            {MARKET_NOTES.map((m) => (
              <div key={m.title}>
                <div className="text-[12.5px] font-semibold text-[#ECEEF2]">{m.title}</div>
                <p className="text-[11.5px] text-[#8490A0] leading-snug mt-0.5">{m.body}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
