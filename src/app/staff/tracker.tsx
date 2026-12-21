import { VodAction } from './video';
import { useState } from 'react';
import {
  comparison,
  manualMoment,
  pretty,
  progress,
  retests,
  topicKey,
  type Review,
  type Moment,
} from '@/lib/coaching';
import { Blank, Head, Field, WeekPicker, heading, type Board } from './ui';
import { ReviewForm } from './review';

function roots(b: Board) {
  return b.reviews.filter((r) => !r.archived && !r.parentId && r.grade === 'Perlu ulang');
}
function fraction(n: number, d: number) {
  return d ? n + ' / ' + d : '—';
}
function lastDue(b: Board, r: Review) {
  const latest = retests(b.reviews, r).find((t) => t.grade !== 'Bukti kurang');
  return latest ? latest.follow : r.follow;
}

export function Tracker({ board: b }: { board: Board }) {
  const [person, setPerson] = useState('');
  const [focus, setFocus] = useState('');
  const [status, setStatus] = useState('open');
  const [source, setSource] = useState('all');
  const reviewed = b.reviews.filter((r) => !r.archived);
  const people = [...new Set(reviewed.map((r) => r.who))];
  const filtered = reviewed.filter((r) => !person || person === r.who);
  const table = comparison(
    filtered.filter((r) => source === 'all' || (source === 'drill') === (r.moment.source === 'Drill')),
    b.week,
  );
  const topics = [...new Set(filtered.map((r) => r.topic))];
  const cases = roots(b)
    .filter((r) => !person || person === r.who)
    .filter((r) => !focus || topicKey(focus) === topicKey(r.topic));
  const shown = cases.filter(
    (r) => status === 'all' || (status === 'done') === (progress(b.reviews, r) === 'Lulus uji'),
  );
  const archives = b.reviews.filter((r) => r.archived);
  return (
    <>
      <Head
        title="Mistake Tracker"
        detail="Perlu ulang / kesempatan yang dinilai. Bukti kurang dikeluarkan."
      >
        <WeekPicker board={b} />
      </Head>
      <div className="cs-card cs-form">
        <div className="cs-row">
          <h3>Perbandingan mingguan</h3>
          <div className="cs-actions">
            <select
              aria-label="Sumber penilaian"
              value={source}
              onChange={(e) => setSource(e.target.value)}
            >
              <option value="all">Review dan drill</option>
              <option value="review">Review saja</option>
              <option value="drill">Drill saja</option>
            </select>
            <select
              aria-label="Filter pemain"
              value={person}
              onChange={(e) => {
                setPerson(e.target.value);
                setFocus('');
              }}
            >
              <option value="">Semua pemain dan unit</option>
              {people.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </div>
        </div>
        <p>
          Setiap review atau uji ulang mewakili satu kesempatan. Perbandingan hanya mencakup momen yang
          dicatat.
        </p>
        {table.length ? (
          <table>
            <thead>
              <tr>
                <th>Fokus</th>
                <th>Sebelumnya</th>
                <th>Minggu pilihan</th>
                <th>Mandiri</th>
              </tr>
            </thead>
            <tbody>
              {table.map((x) => (
                <tr key={x.title}>
                  <td>{x.title}</td>
                  <td>{fraction(x.prior.repeat, x.prior.assessed)}</td>
                  <td>
                    <b>{fraction(x.now.repeat, x.now.assessed)}</b>
                  </td>
                  <td>{fraction(x.now.independent, x.now.assessed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="cs-hint">
            Belum ada review untuk periode ini. Coba minggu lain atau simpan evaluasi dari Review scrim.
          </p>
        )}
      </div>
      <div className="cs-row cs-section">
        <div>
          <h3>Tindak lanjut · {shown.length}</h3>
          <p>Semua minggu · Satu kasus beserta riwayat uji ulangnya.</p>
        </div>
        <div className="cs-actions">
          <select aria-label="Filter fokus" value={focus} onChange={(e) => setFocus(e.target.value)}>
            <option value="">Semua fokus</option>
            {topics.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <select aria-label="Filter progres" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="open">Perlu tindak lanjut</option>
            <option value="done">Lulus uji</option>
            <option value="all">Semua status</option>
          </select>
        </div>
      </div>
      <div className="cs-form">
        {!shown.length && (
          <Blank title="Belum ada kasus di daftar ini">
            <p>Pilih Perlu ulang di Review scrim untuk mencatat penyebab dan koreksi.</p>
            <button onClick={() => b.go('Review scrim')}>Buka review →</button>
          </Blank>
        )}
        {shown.map((r) => {
          const state = progress(b.reviews, r);
          const due = lastDue(b, r);
          const tests = retests(b.reviews, r);
          return (
            <article key={r.id} className="cs-card cs-form">
              <div className="cs-row">
                <div>
                  <div className="cs-line">{heading(r.moment)}</div>
                  <h3>
                    {r.topic} · {r.who}
                  </h3>
                </div>
                <span className="cs-pill" data-done={state === 'Lulus uji'}>
                  {state}
                  {due && state !== 'Lulus uji' ? ' · ' + pretty(due) : ''}
                </span>
              </div>
              <div className="cs-facts">
                <div>
                  <span>Momen</span>
                  {r.moment.label}
                </div>
                <div>
                  <span>Penyebab {r.firstAt && '· ' + r.firstAt}</span>
                  {r.cause}
                </div>
                <div>
                  <span>Koreksi</span>
                  {r.correction}
                </div>
              </div>
              <VodAction board={b} moment={r.moment} />
              {!!tests.length && (
                <details>
                  <summary>Riwayat uji · {tests.length}</summary>
                  {tests.map((t) => (
                    <p key={t.id}>
                      {heading(t.moment)} · {t.grade} · {t.evidence}
                    </p>
                  ))}
                </details>
              )}
              <div className="cs-actions">
                <button onClick={() => b.go('Review scrim', r.id)}>Lihat review</button>
                <button className="cs-main" onClick={() => b.go('Uji ulang', r.id)}>
                  Uji ulang →
                </button>
              </div>
            </article>
          );
        })}
        {!!archives.length && (
          <details className="cs-card">
            <summary>Arsip evaluasi · {archives.length}</summary>
            {archives.map((r) => (
              <div key={r.id} className="cs-row cs-section">
                <p>
                  {heading(r.moment)} · {r.topic} · {r.moment.label}
                </p>
                <button
                  disabled={
                    !!r.parentId &&
                    !reviewed.some((x) => x.id === r.parentId && x.grade === 'Perlu ulang')
                  }
                  onClick={() => void b.edit({ ...r, archived: false })}
                >
                  Pulihkan
                </button>
              </div>
            ))}
          </details>
        )}
      </div>
    </>
  );
}

export function Retest({ board: b }: { board: Board }) {
  const cases = roots(b);
  const [choice, setChoice] = useState(
    b.jump || cases.find((r) => progress(b.reviews, r) !== 'Lulus uji')?.id || cases[0]?.id || '',
  );
  const [editing, setEditing] = useState('');
  const [show, setShow] = useState(false);
  const current = cases.find((r) => r.id === choice);
  const tests = current ? retests(b.reviews, current) : [];
  const test = tests.find((t) => t.id === editing);
  const m: Moment = { ...manualMoment(undefined, undefined, b.today), source: 'Drill' };
  return (
    <>
      <Head
        title="Uji ulang"
        detail="Biarkan pemain jawab dulu. Ubah satu kondisi dan cek apakah call ikut berubah."
      >
        <button onClick={() => b.go('Mistake Tracker')}>Mistake Tracker →</button>
      </Head>
      {!current ? (
        <Blank title="Belum ada koreksi untuk diuji">
          <p>Mulai dari momen yang dinilai Perlu ulang. Hasil tiap percobaan disimpan terpisah.</p>
          <button className="cs-main" onClick={() => b.go('Review scrim')}>
            Pilih momen
          </button>
        </Blank>
      ) : (
        <>
          <div className="cs-controls">
            <Field label="Kasus yang diuji">
              <select
                value={choice}
                onChange={(e) => {
                  if (b.leave()) {
                    setChoice(e.target.value);
                    setEditing('');
                    setShow(false);
                  }
                }}
              >
                {cases.map((r) => (
                  <option key={r.id} value={r.id}>
                    {heading(r.moment)} · {r.topic} · {r.who} · {r.moment.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="cs-split">
            <aside className="cs-rail">
              <div className="cs-line">{current.who}</div>
              <h3>{current.topic}</h3>
              <p>{heading(current.moment)}</p>
              <div className="cs-hint">
                Pause {current.firstAt ? 'di ' + current.firstAt : 'sebelum kejadian'}. Apa call lu? Info
                apa yang bisa bikin lu batal?
              </div>
              <button type="button" onClick={() => setShow(!show)} aria-expanded={show}>
                {show ? 'Tutup' : 'Buka'} koreksi coach
              </button>
              {show && (
                <div className="cs-facts">
                  <div>
                    <span>Penyebab</span>
                    {current.cause}
                  </div>
                  <div>
                    <span>Koreksi</span>
                    {current.correction}
                  </div>
                </div>
              )}
              <div className="cs-line">Riwayat · {tests.length}</div>
              <button
                className="cs-add"
                onClick={() => {
                  if (editing && b.leave()) setEditing('');
                }}
              >
                + Uji baru
              </button>
              {tests.map((t) => (
                <button
                  key={t.id}
                  className="cs-entry"
                  aria-pressed={test?.id === t.id}
                  onClick={() => {
                    if (t.id !== editing && b.leave()) setEditing(t.id);
                  }}
                >
                  <span>
                    {pretty(t.moment.date)} · {t.grade}
                  </span>
                  <strong>{t.moment.label}</strong>
                </button>
              ))}
            </aside>
            <ReviewForm
              key={choice + ':' + editing + ':' + (test?.revision || 0)}
              board={b}
              moment={test?.moment || m}
              parent={current}
              review={test}
              saved={setEditing}
            />
          </div>
        </>
      )}
    </>
  );
}
