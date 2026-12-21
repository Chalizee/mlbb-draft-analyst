import { VodAction } from './video';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Glyph } from '@/components/ChalizeMark';
import { pretty, timer, type Review } from '@/lib/coaching';
import { CURRENT, seasonTitle, workspacePath } from '@/lib/seasons';
import {
  analystDay, audiences, classify, dailyReport, isTriage, rules, scanSeason,
  type Audience, type GameScan,
} from '@/lib/autoAnalyst';
import { Blank, Head, type Board } from './ui';

type Day = ReturnType<typeof analystDay>;
type Entry = Day['queue'][number];
const gameLabel = (x: GameScan) => [x.session.time, x.session.opponent || 'Scrim',
  'G' + x.game.number, x.finished ? x.game.result : 'Pratinjau'].filter(Boolean).join(' · ');

export function Analyst({ board: b }: { board: Board }) {
  const scans = useMemo(() => scanSeason(b.sessions), [b.sessions]);
  const linked = scans.find((x) => x.game.id === b.jump ||
    x.signals.some((m) => m.moment.key === b.jump));
  const dates = Array.from(new Set(scans.map((x) => x.session.date)));
  const [date, setDate] = useState(linked?.session.date || scans.find((x) => x.finished)?.session.date || dates[0]);
  if (!dates.length) return (
    <Blank title="Auto Analyst">
      <p>{b.season === CURRENT
        ? 'Simpan timeline atau hasil screenshot seperti biasa. Momen prioritas akan muncul di sini. Pilih Finish session untuk laporan harian.'
        : 'Belum ada hasil atau timeline di musim ini.'}</p>
      <Link href={workspacePath('/scrims', b.season)}>Buka Scrims →</Link>
      {b.season === CURRENT && <p>Untuk melihat contoh dari arsip, pilih MAL Season 6 di atas.</p>}
    </Blank>
  );
  const day = analystDay(scans, date, [...b.reviews, ...b.triage]);
  return (
    <>
      <Head title="Auto Analyst" detail="Prioritas review dari timeline, hasil game dan checkpoint gold.">
        <select aria-label="Tanggal analisis" value={date} onChange={(e) => setDate(e.target.value)}>
          {dates.map((d) => <option key={d} value={d}>{pretty(d)} {d.slice(0, 4)}</option>)}
        </select>
      </Head>
      <DayView key={date} board={b} day={day} initial={linked?.session.date === date ? linked.game.id : ''} />
    </>
  );
}

function DayView({ board: b, day, initial }: { board: Board; day: Day; initial: string }) {
  const [game, setGame] = useState(initial);
  const [more, setMore] = useState(false);
  const [history, setHistory] = useState(false);
  const report = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!initial || !new URLSearchParams(location.hash.slice(1)).has('report')) return;
    const frame = requestAnimationFrame(() => {
      report.current?.scrollIntoView({ block: 'start' });
      const url = new URL(location.href);
      url.hash = 'analyst=' + encodeURIComponent(initial);
      window.history.replaceState(window.history.state, "", url);
    });
    return () => cancelAnimationFrame(frame);
  }, [initial]);
  const shown = day.queue.filter((q) => !game || q.scan.game.id === game);
  // Open the exact dashboard pick first, even if several moments belong to the same game.
  const focus = shown.findIndex((q) => q.signal.moment.key === b.jump);
  if (game && focus > 0) shown.unshift(...shown.splice(focus, 1));
  const pending = shown.filter((q) => q.pending);
  const seen = shown.filter((q) => !q.pending);
  const list = history ? seen : pending;
  const preview = day.games.length - day.finished.length;
  const withoutTimeline = day.games.filter((x) => !x.tracked).length;
  const checks = day.games.filter((x) => x.warnings.length);
  return (
    <div className="aa-layout">
      <div className="aa-main">
        <div className="cs-row">
          <h3>Momen prioritas</h3>
          <select aria-label="Filter momen" value={game} onChange={(e) => {
            setGame(e.target.value);
            setHistory(false);
            setMore(false);
          }}>
            <option value="">Semua game · {day.games.length}</option>
            {day.games.map((x) => <option key={x.game.id} value={x.game.id}>{gameLabel(x)}</option>)}
          </select>
        </div>
        <div className="aa-switch">
          <button aria-pressed={!history} onClick={() => { setHistory(false); setMore(false); }}>
            Perlu review · {pending.length}
          </button>
          <button aria-pressed={history} onClick={() => { setHistory(true); setMore(false); }}>
            Keputusan · {seen.length}
          </button>
          <button className="aa-jump" onClick={() => report.current?.scrollIntoView({ block: 'start' })}>
            Laporan ↓
          </button>
        </div>
        {!list.length && <Blank title={history ? 'Belum ada keputusan' :
          seen.length ? 'Semua momen sudah ditinjau' : 'Belum ada momen prioritas'}>
          <p>{game ? 'Pilih semua game untuk melihat sesi lain di tanggal ini.' :
            'Sinyal hanya muncul saat ada data yang mendukung. Lihat cakupan di Cek data.'}</p>
          {game && <button onClick={() => setGame('')}>Semua game</button>}
        </Blank>}
        {(more ? list : list.slice(0, 3)).map((entry) =>
          <Incident key={entry.signal.moment.key} entry={entry} board={b} />)}
        {list.length > 3 && <button onClick={() => setMore(!more)}>
          {more ? 'Ringkas ke 3 momen' : 'Lihat ' + (list.length - 3) + ' momen lainnya'}
        </button>}
        <details className="aa-help">
          <summary>Cara membaca momen</summary>
          <p>Jam mengikuti timer game. Putar VOD 30 detik sebelum momen untuk mencari keputusan pertama.
            Gold menunjukkan rentang antara dua checkpoint. Waktu di video bisa berbeda.</p>
          <p>Death berjarak maksimal 25 detik digabung. Objektif lawan dalam 60 detik setelah death naik
            prioritas. Cek juga 45 detik setelah kill dan 90 detik setelah Lord jika ada data lanjutan.</p>
          <p>Valid mistake menyimpan saran koreksi ke Mistake Tracker. Cek dulu VOD dan comms untuk
            memastikan penyebabnya. Trade dan Ignore tidak dihitung dalam penilaian.</p>
        </details>
      </div>
      <aside className="aa-side">
        <section className="cs-card aa-checks">
          <div className="cs-line"><span>Cek data · satu hari</span><Glyph name="shield" /></div>
          <h3>{checks.length ? checks.length + ' game perlu dicek' : 'Tidak ada selisih terdeteksi'}</h3>
          <p>{day.games.length - withoutTimeline}/{day.games.length} game punya timeline · {
            day.games.filter((x) => x.comparable).length} cocok dengan hasil dan durasi.</p>
          {checks.length > 0 && <details open={checks.length < 3}>
            <summary>Lihat selisih</summary>
            {checks.map((x) => (
              <div key={x.game.id} className="aa-check">
                <strong>{gameLabel(x)}</strong>
                {x.warnings.map((w) => <p key={w}>{w}</p>)}
                <button onClick={() => b.go('Review scrim', x.game.id)}>Lihat timeline</button>
              </div>
            ))}
          </details>}
          {withoutTimeline > 0 && <p>Game tanpa timeline tetap bisa masuk laporan hasil. Event kosong tidak dihitung sebagai nol.</p>}
          {!!preview && <p>{preview} game pratinjau di luar laporan. Sesi masih Draft atau skor belum tersedia.</p>}
        </section>
        <div ref={report} className="aa-anchor">
          <Report board={b} day={day} />
        </div>
        <button onClick={() => b.go('Mistake Tracker', day.date)}>Mistake Tracker →</button>
      </aside>
    </div>
  );
}

function Incident({ entry, board: b }: { entry: Entry; board: Board }) {
  const { scan, signal: m, record, pending } = entry;
  const notes = (scan.game.liveNotes || []).filter((n) =>
    n.text?.trim() && n.elapsedSeconds >= m.from && n.elapsedSeconds <= m.moment.sec);
  const hidden = record && isTriage(record);
  const canChange = record?.autoDecision && !record.archived && !record.parentId &&
    record.id === m.moment.key && !b.reviews.some((r) => r.parentId === record.id);
  const save = (decision: NonNullable<Review['autoDecision']>) =>
    void b.edit(classify(m, decision, record));
  const review = record && !hidden ? record.id : m.moment.key;
  const state = record?.archived ? 'Diarsipkan' : record?.autoDecision === 'trade' ? 'Intentional trade'
    : record?.autoDecision === 'ignore' ? 'Ignore' : record?.autoDecision === 'valid' ? 'Valid mistake' : record?.grade;
  return <article className="cs-card aa-incident">
    <div className="cs-line">
      <span>{gameLabel(scan)}</span>
      {scan.warnings.length > 0 && <strong className="aa-warn">Cek data</strong>}
    </div>
    <h3><time>{timer(m.moment.sec)}</time>{m.moment.label}</h3>
    <p className="aa-evidence">{m.evidence}</p>
    <div className="aa-cue">
      <span><Glyph name="film" size={15} /> {m.rule === 'lead' ? 'Cek sejak' : 'Mulai VOD'} {timer(m.from)} · jam game</span>
      <span>{rules[m.rule]} · {m.topic}</span>
    </div>
    <VodAction board={b} moment={m.moment} start={m.from} />
    {entry.pattern && <p className="aa-pattern">{entry.pattern}</p>}
    {notes.length > 0 && <details><summary>Catatan saat game · {notes.length}</summary>
      {notes.map((n) => <p key={n.id}>{timer(n.elapsedSeconds)} · {n.text}</p>)}
    </details>}
    <p>{m.question}</p>
    {pending ? (
      <>
        <details><summary>Usulan koreksi · {m.who}</summary><p>{m.correction}</p></details>
        <div className="aa-actions">
          <button className="cs-main" onClick={() => save('valid')}>Valid mistake</button>
          <button onClick={() => save('trade')}>Intentional trade</button>
          <button onClick={() => save('ignore')}>Ignore</button>
          {m.rule !== 'lead' && <button onClick={() => b.go('Review scrim', review)}>Timeline ↗</button>}
        </div>
      </>
    ) : (
      <div className="aa-actions">
        <strong>{state}</strong>
        {record && !hidden && <button onClick={() => b.go('Review scrim', record.id)}>Buka review</button>}
        {canChange && <button onClick={() => save('pending')}>Tinjau lagi</button>}
      </div>
    )}
  </article>;
}

function Report({ board: b, day }: { board: Board; day: Day }) {
  const [audience, setAudience] = useState<Audience>('Head Coach');
  const [copied, setCopied] = useState('');
  const [failed, setFailed] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const report = dailyReport(day, audience, seasonTitle[b.season]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(report);
      setCopied(report);
      setFailed('');
    } catch {
      field.current?.select();
      setFailed(report);
    }
  }
  return <section className="cs-card aa-report">
    <div className="cs-line"><span>Daily Report</span>{report && <b>{day.score}</b>}</div>
    <h3>{pretty(day.date)} · {day.finished.length} game selesai</h3>
    {report ? (
      <>
        <div className="aa-switch">
          {audiences.map((x) => <button key={x} aria-pressed={x === audience}
            onClick={() => { setAudience(x); setCopied(''); setFailed(''); }}>{x}</button>)}
        </div>
        <textarea ref={field} aria-label="Draf laporan" readOnly rows={Math.min(15, Math.max(6, report.split('\n').length + 4))}
          value={report} />
        <p>Cek draf sebelum dibagikan. Laporan mencakup semua sesi selesai pada tanggal ini.</p>
        <button className="cs-main" onClick={copy}>{report === copied ? 'Tersalin ✓' : 'Salin laporan'}</button>
        {report === failed && <p role="status">Gunakan menu Salin pada teks yang dipilih.</p>}
      </>
    ) : <p>Laporan otomatis siap setelah ada skor dan sesi selesai.</p>}
  </section>;
}
