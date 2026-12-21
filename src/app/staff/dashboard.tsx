import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Glyph } from '@/components/ChalizeMark';
import { analystDay, scanSeason } from '@/lib/autoAnalyst';
import { learningRows } from '@/lib/coachInsights';
import { days, monday, pretty, shift, timer, topicKey } from '@/lib/coaching';
import { CURRENT, workspacePath } from '@/lib/seasons';
import { Blank, Head, heading, type Board } from './ui';
import { VodAction } from './video';

export function Dashboard({ board: b }: { board: Board }) {
  const scans = useMemo(() => scanSeason(b.sessions), [b.sessions]);
  const end = b.asOf;
  const latest = scans.find((x) => x.finished && x.session.date <= end);
  const daily = latest && analystDay(scans, latest.session.date, [...b.reviews, ...b.triage]);
  const pending = daily?.queue.filter((q) => q.pending && q.scan.finished) || [];
  const open = b.cases.filter((x) => x.open);
  const due = open.filter((x) => x.dueNow);
  const { advice, practice } = b;
  const plan = b.plans.find((p) => p.week === monday(practice));
  const index = days.findIndex((_, i) => shift(monday(practice), i) === practice);
  const work = plan?.routine[index];
  const learning = learningRows(b.cases);
  const archive = b.season !== CURRENT;
  return (
    <div className="coach-grid">
      <section className="cs-card coach-focus">
        <div className="cs-line">
          <span>{archive ? 'Arsip' : practice !== end ? 'Minggu libur · Siapkan Senin' : 'Briefing hari ini'}</span>
          <span>{pretty(end)} {end.slice(0, 4)} · MYT</span>
        </div>
        <div>
          <h2>{advice.topic}</h2>
          <div className="coach-context">
            <strong>{advice.who}</strong> · {advice.reason}
          </div>
        </div>
        <div className="coach-drill">
          <div className="cs-line">{days[index]} · {pretty(practice)} {work?.time || ''}
            {' · '}{work?.work ? 'Training Plan' : 'Usulan latihan'}</div>
          <p>{work?.work || advice.drill}</p>
          <p>{work?.work ? advice.drill : advice.correction}</p>
        </div>
        <div className="coach-actions">
          <button className="cs-main" onClick={() => b.go('Training Plan', 'suggest')}>
            {plan ? 'Buka Training Plan' : 'Siapkan Training Plan'} →
          </button>
          {advice.root ? <button onClick={() => b.go('Review scrim', advice.root!.id)}>Buka bukti</button> :
            <Link className="staff-review-link" href={workspacePath('/scrims', b.season)}>Buka Scrims</Link>}
        </div>
      </section>
      <section className="cs-card coach-queue">
        <div className="cs-row">
          <h3>Uji berikutnya</h3>
          <div className="cs-line">{due.length} jatuh tempo</div>
        </div>
        {open.length === 0 && (
          <p>{b.cases.length ? 'Semua koreksi sudah lulus uji terakhir.' :
            'Saat coach memilih Valid mistake atau Perlu ulang, koreksi dan pemainnya muncul di sini.'}</p>
        )}
        {open.slice(0, 3).map(({root, due, dueNow, last}) =>
          <button key={root.id} className="coach-case" onClick={() => b.go('Uji ulang', root.id)}>
            <span>{root.who} · {root.topic}
              <small data-due={dueNow}>{last?.grade || 'Belum diuji'}{due && ' · ' + pretty(due)}</small>
            </span><Glyph name="next" size={15} />
          </button>)}
        <div className="coach-actions">
          <button onClick={() => b.go('Mistake Tracker', end)}>Koreksi terbuka · {open.length}</button>
          <button onClick={() => b.go('Player Learning')}>Player Learning →</button>
        </div>
      </section>
      <section className="cs-card coach-moments">
        <div className="cs-row">
          <div>
            <h3>Prioritas VOD</h3>
            <p>{daily ? pretty(daily.date) + ' · ' + daily.score + ' · ' + pending.length + ' momen belum ditinjau'
              : 'Menunggu sesi pertama yang selesai.'}</p>
          </div>
          <button onClick={() => b.go('Auto Analyst')}>Auto Analyst →</button>
        </div>
        {pending.slice(0,3).map(({signal: m, scan}) => (
          <div key={m.moment.key} className="coach-clip">
            <div>
              <div className="cs-line">{m.moment.opponent} · G{m.moment.game}
                {scan.warnings.length > 0 && ' · Cek data'}</div>
              <strong><time>{timer(m.moment.sec)}</time>{m.moment.label}</strong>
            </div>
            <div className="coach-actions">
              <VodAction board={b} moment={m.moment} start={m.from} />
              <button onClick={() => b.go('Auto Analyst', m.moment.key)}>Review →</button>
            </div>
          </div>
        ))}
        {!pending.length && <p>{daily ? 'Tidak ada momen prioritas yang tersisa untuk tanggal ini.' :
          'Simpan timeline dan hasil game seperti biasa. Pilih Finish session untuk menampilkan prioritas review.'}</p>}
      </section>
      <section className="cs-card coach-queue">
        <div className="cs-row">
          <h3>Perkembangan pemain</h3><Glyph name="player" />
        </div>
        {learning.length ? learning.slice(0,3).map((x) =>
          <div className="coach-stat" key={x.name}>
            <span>{x.name}<small>{x.open.length} koreksi terbuka</small></span>
            <strong>{x.assessed ? x.passed + '/' + x.assessed + ' mandiri' : 'Belum diuji'}</strong>
          </div>) : <p>Hasil uji mandiri akan terhitung dari review coach. Penilaian tim tetap terpisah dari pemain.</p>}
        <div className="coach-actions">
          <button onClick={() => b.go('Player Learning')}>Buka tracker →</button>
          <button onClick={() => b.go('Review scrim')}>Review scrim</button>
        </div>
      </section>
    </div>
  );
}

function measure(n: number | null) {
  return n === null ? '—' : String(n).replace('.', ',');
}

export function PlayerLearning({ board: b }: { board: Board }) {
  const [windowDays, setWindow] = useState(0);
  const [topic, setTopic] = useState('');
  const [person, setPerson] = useState('');
  const topics = Array.from(new Map(b.cases.map((x) => [topicKey(x.root.topic), x.root.topic])).values());
  const since = windowDays ? shift(b.asOf, 1 - windowDays) : '';
  const rows = learningRows(b.cases, since, topic);
  const people = learningRows(b.cases);
  const shown = rows.filter((row) => !person || topicKey(row.name) === person);
  return (
    <>
      <Head title="Player Learning Tracker" detail={'Hasil uji ulang yang dinilai coach sampai ' + pretty(b.asOf) + ' ' + b.asOf.slice(0,4)}>
        <button onClick={() => b.go('Mistake Tracker', b.asOf)}>Mistake Tracker →</button>
      </Head>
      <div className="coach-filters">
        <select aria-label="Periode belajar" value={windowDays} onChange={(e) => setWindow(+e.target.value)}>
          <option value={0}>Sepanjang musim</option>
          <option value={14}>14 hari terakhir</option>
          <option value={28}>28 hari terakhir</option>
        </select>
        <select aria-label="Fokus belajar" value={topic} onChange={(e) => setTopic(e.target.value)}>
          <option value="">Semua fokus</option>
          {topics.map((t) => <option key={t}>{t}</option>)}
        </select>
        <select aria-label="Pemain atau unit" value={person} onChange={(e) => setPerson(e.target.value)}>
          <option value="">Semua pemain dan unit</option>
          {people.map((r) => <option key={r.name} value={topicKey(r.name)}>{r.name}</option>)}
        </select>
      </div>
      <div className="cs-form">
        {!shown.length && <Blank title={people.length ? 'Belum ada hasil untuk filter ini' : 'Belum ada koreksi yang dikonfirmasi'}>
          <p>Pilih Valid mistake di Auto Analyst. Setelah latihan, nilai respons di Uji ulang.</p>
          <button onClick={() => b.go('Auto Analyst')}>Buka Auto Analyst</button>
        </Blank>}
        {shown.map((r) => <article className="cs-card coach-learning" key={r.name}>
          <div className="coach-summary">
            <div>
              <div className="cs-line">{r.group ? 'Unit / role' : 'Pemain'}</div>
              <h3>{r.name}</h3>
              <p>{r.open.length} terbuka · {r.reached} koreksi lulus pertama kali</p>
            </div>
            <div><span>Berulang</span><b>{r.repeats}</b><small>game tambahan</small></div>
            <div><span>Mandiri / uji</span><b>{r.assessed ? r.passed + '/' + r.assessed : '—'}</b>
              <small>{r.last ? 'Terakhir · ' + r.last : 'Belum dinilai'}</small></div>
            <div><span>Median uji</span><b>{measure(r.attempts)}</b><small>sampai mandiri</small></div>
            <div><span>Median hari</span><b>{measure(r.days)}</b><small>sampai mandiri</small></div>
          </div>
          <details>
            <summary>Riwayat koreksi · {r.items.length}</summary>
            {r.items.map((c) => (
              <div key={c.root.id} className="coach-detail">
                <div className="cs-row">
                  <strong>{c.root.topic} · {heading(c.root.moment)}</strong>
                  <div className="coach-actions">
                    <button onClick={() => b.go('Review scrim', c.root.id)}>Lihat review</button>
                    <button onClick={() => b.go('Uji ulang', c.root.id)}>Uji ulang →</button>
                  </div>
                </div>
                <p>{c.root.correction}</p>
                <p>{c.entries.length ? c.entries.map((t) => pretty(t.moment.date) + ' · ' + t.grade).join(' → ')
                  : 'Belum diuji'}</p>
              </div>
            ))}
          </details>
        </article>)}
        <details className="cs-card">
          <summary>Cara membaca angka</summary>
          <p>Berulang menghitung game tambahan dengan fokus koreksi yang sama selama periode terpilih.
            Dua momen di game yang sama tetap satu game.</p>
          <p>Mandiri dibandingkan dengan seluruh uji yang dinilai dalam periode ini. Bukti kurang, trade,
            Ignore, arsip, dan momen yang belum dikonfirmasi dikecualikan.</p>
          <p>Median dihitung untuk koreksi yang pertama kali lulus dalam periode ini, sejak koreksi awal.
            Nol hari berarti lulus di hari yang sama. Koreksi yang belum lulus ditampilkan terpisah.
            Riwayat menampilkan seluruh uji terkait. Bandingkan pemain dengan jumlah uji dan tingkat kesulitan setara.</p>
        </details>
      </div>
    </>
  );
}
