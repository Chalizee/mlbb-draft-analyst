import { VodAction } from './video';
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { makeId } from '@/lib/scrimDatabase';
import { CURRENT, workspacePath } from '@/lib/seasons';
import {
  blank,
  countGrades,
  decisions,
  manualMoment,
  materialize,
  monday,
  momentsOf,
  parseClock,
  pretty,
  timer,
  type Moment,
  type Review,
  type Decision,
} from '@/lib/coaching';
import { Blank, Field, Head, Save, heading, type Board } from './ui';

const labelFor = (s: Board['sessions'][number]) =>
  [pretty(s.date), s.date?.slice(0, 4), s.time, '·', s.opponent || 'Tanpa lawan']
    .filter(Boolean)
    .join(' ');
function snapshot(b: Board, rev?: Review) {
  const sessions = b.sessions;
  const matches = (s: Board['sessions'][number], id: string) =>
    id === b.jump || b.jump.startsWith(['event', s.id, id, ''].join(':'));
  const s = rev
    ? sessions.find((s) => s.id === rev.moment.sessionId)
    : sessions.find((s) => s.games.some((g) => matches(s, g.id))) || sessions[0];
  return {
    session: s?.id || '',
    game: rev?.moment.gameId || s?.games.find((g) => matches(s, g.id))?.id || s?.games[0]?.id || '',
  };
}

export function ReviewRoom({ board: b }: { board: Board }) {
  const fromTracker = b.reviews.find((r) => r.id === b.jump);
  const [which, setWhich] = useState(() => snapshot(b, fromTracker));
  const [pick, setPick] = useState(fromTracker?.id ?? (b.jump.startsWith('event:') ? b.jump : ''));
  const [search, setSearch] = useState('');
  const s = b.sessions.find((r) => r.id === which.session);
  const g = s?.games.find((r) => r.id === which.game);
  const raw = s && g ? momentsOf(s, g) : [];
  const selected = b.reviews.find((r) => r.id === pick);
  const records = b.reviews.filter(
    (r) =>
      r.moment.sessionId === which.session &&
      r.moment.gameId === which.game &&
      r.moment.source !== 'Drill',
  );
  const byKey = new Map(records.map((r) => [r.id, r]));
  const entries = raw.map((m) => byKey.get(m.key)?.moment || m);
  for (const r of records) if (!entries.some((e) => e.key === r.id)) entries.push(r.moment);
  entries.sort((a, b) => a.sec - b.sec);
  const chosen =
    selected?.moment || entries.find((e) => e.key === pick) || (pick !== 'new' ? entries[0] : null);
  const m = chosen || manualMoment(s, g, b.today);
  const review = selected || byKey.get(m.key);
  const plan = b.plans.find((p) => p.week === monday(m.date || b.today));
  const counts = countGrades(records);
  const sessions = b.sessions.filter((session) =>
    labelFor(session).toLowerCase().includes(search.toLowerCase()),
  );
  function switchGame(session: string, game: string) {
    if (b.leave()) {
      setWhich({ session, game });
      setPick('');
    }
  }
  function focus(key: string) {
    if (key === m.key && key) return;
    if (b.leave()) setPick(key);
  }
  return (
    <>
      <Head
        title="Review scrim"
        detail={
          plan
            ? 'Fokus · ' + plan.topic + ' · ' + plan.who
            : 'Pilih satu keputusan untuk dibahas bersama pemain.'
        }
      >
        <div className="cs-actions">
          {g && <button onClick={() => b.go('Auto Analyst', g.id)}>Analisis game</button>}
          <button onClick={() => b.go('Training Plan', m.date || b.today)}>
            {plan ? 'Lihat training' : 'Buat training plan'} →
          </button>
        </div>
      </Head>
      <div className="cs-controls">
        <Field label="Cari sesi">
          <input
            type="search"
            placeholder="Lawan atau tanggal"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </Field>
        <Field label="Sesi scrim">
          <select
            value={which.session}
            onChange={(e) => {
              const next = b.sessions.find((x) => x.id === e.target.value);
              switchGame(next?.id || '', next?.games[0]?.id || '');
              setSearch('');
            }}
          >
            {s && !sessions.includes(s) && <option value={s.id}>{labelFor(s)}</option>}
            {!sessions.length && search && <option disabled>Tidak ada hasil</option>}
            {sessions.map((x) => (
              <option key={x.id} value={x.id}>
                {labelFor(x)}
              </option>
            ))}
            <option value="">Tanpa sesi · catatan manual</option>
          </select>
        </Field>
        {s && (
          <Field label="Game">
            <select value={which.game} onChange={(e) => switchGame(s.id, e.target.value)}>
              {s.games.map((x) => (
                <option key={x.id} value={x.id}>
                  G{x.number} · {x.side}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      <div className="cs-split">
        <aside className="cs-rail">
          <div className="cs-line">
            <span>Momen game</span>
            <span>{entries.length}</span>
          </div>
          <button className="cs-add" onClick={() => focus('new')}>
            + Momen manual
          </button>
          {!entries.length && (
            <div className="cs-hint">
              {b.season === CURRENT
                ? 'Belum ada timeline. Tambah momen manual atau simpan hasil Auto Tracking di '
                : 'Tambahkan momen manual untuk evaluasi atau lihat arsip di '}
              <Link href={workspacePath('/scrims', b.season)}>Scrims</Link>.
            </div>
          )}
          <div className="cs-items">
            {entries.map((e) => {
              const item = byKey.get(e.key);
              return (
                <button
                  type="button"
                  className="cs-entry"
                  aria-pressed={m.key === e.key}
                  key={e.key}
                  onClick={() => focus(e.key)}
                >
                  <span>
                    <time>{timer(e.sec)}</time>
                    {e.source}
                  </span>
                  <strong>{e.label}</strong>
                  {item && (
                    <small data-grade={item.grade}>
                      {item.archived ? 'Diarsipkan' : item.grade + ' · ' + item.topic}
                    </small>
                  )}
                </button>
              );
            })}
          </div>
          <div className="cs-summary">
            <span>
              <b>{counts.independent}</b> Mandiri
            </span>
            <span>
              <b>{counts.guided}</b> Dibantu
            </span>
            <span>
              <b>{counts.repeat}</b> Perlu ulang
            </span>
            <span>
              <b>{counts.unknown}</b> Bukti kurang
            </span>
          </div>
        </aside>
        <ReviewForm
          key={[m.key, which.game, which.session, pick, review?.revision].join('/')}
          board={b}
          moment={m}
          review={review}
          saved={(id) => setPick(id)}
          nearby={raw.filter((x) => x.sec <= m.sec && x.sec >= m.sec - 30 && x.key !== m.key)}
        />
      </div>
    </>
  );
}

export function ReviewForm({
  board: b,
  moment: m,
  review: r,
  saved,
  nearby = [],
  parent: original,
}: {
  board: Board;
  moment: Moment;
  review?: Review;
  saved: (id: string) => void;
  nearby?: Moment[];
  parent?: Review;
}) {
  const plan = b.plans.find((p) => p.week === monday(m.date || b.today));
  const [grade, setGrade] = useState<Decision | undefined>(r?.grade);
  const [error, setError] = useState('');
  const [related, link] = useState(r?.parentId || original?.id || '');
  const parent = original || b.reviews.find((x) => x.id === related);
  const candidates = b.reviews.filter(
    (x) => !x.archived && !x.parentId && x.grade === 'Perlu ulang' && x.id !== r?.id,
  );
  const manual = m.source === 'Manual',
    drill = m.source === 'Drill',
    trial = !!parent;
  const children = r && b.reviews.some((x) => x.parentId === r.id && !x.archived);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    const data = new FormData(e.currentTarget);
    const val = (key: string) => String(data.get(key) ?? '').trim();
    const sec = manual ? parseClock(val('time')) : m.sec;
    if (sec === null) return setError('Masukkan waktu mm:ss, misalnya 05:42.');
    if (!grade) return setError('Pilih satu penilaian sebelum menyimpan.');
    if (children && grade !== 'Perlu ulang')
      return setError('Arsipkan hasil uji terkait dulu sebelum mengubah kategori.');
    const id = r?.id || m.key || makeId('review');
    // A deliberate manual save supersedes triage and disables quick undo.
    const existing = r || b.triage.find((x) => x.id === id);
    const date = val('date') || m.date;
    if (parent && date < parent.moment.date) return setError('Pilih tanggal sejak review awal.');
    if (parent && m.gameId && parent.moment.gameId === m.gameId && sec <= parent.moment.sec)
      return setError('Untuk game yang sama, pilih momen setelah kejadian pertama.');
    try {
      const next = materialize({
        ...blank,
        id,
        season: existing?.season,
        revision: existing?.revision || 0,
        kind: 'review',
        moment: {
          ...m,
          key: id,
          sec,
          date,
          label: val('label') || m.label,
          opponent: val('opponent') || m.opponent,
        },
        topic: parent?.topic || val('topic'),
        who: parent?.who || val('who'),
        grade,
        evidence: val('evidence'),
        cause: val('cause'),
        correction: val('correction'),
        firstAt: val('first'),
        follow: grade === 'Perlu ulang' ? val('follow') : '',
        parentId: r?.parentId || parent?.id || '',
        archived: false,
        createdAt: existing?.createdAt || new Date().toISOString(),
      });
      if (await b.edit(next)) saved(id);
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : 'Cek isian.');
    }
  }
  if (r?.archived)
    return (
      <Blank title="Review ini diarsipkan">
        <p>{r.moment.label}</p>
        <button onClick={() => void b.edit({ ...r, archived: false })}>Pulihkan review</button>
      </Blank>
    );
  return (
    <form
      className="cs-card cs-form"
      onChange={() => {
        b.change();
        setError('');
      }}
      onSubmit={submit}
    >
      <div>
        <div className="cs-line">
          <span>{drill ? 'Uji keputusan' : manual ? 'Momen manual' : heading(m)}</span>
          <span>{r ? 'Tersimpan' : 'Review baru'}</span>
        </div>
        <h3>{drill ? 'Bagaimana hasil uji ulang?' : manual ? 'Catat momen penting' : m.label}</h3>
        {!drill && !manual && (
          <div className="cs-log">
            {[...nearby, m].map((e) => (
              <div key={e.key}>
                <time>{timer(e.sec)}</time>
                <span>{e.label}</span>
              </div>
            ))}
          </div>
        )}
        {!drill && <VodAction board={b} moment={m} />}
        {!drill && !manual && (
          <p>
            Untuk review VOD, mulai dari {timer(Math.max(0, m.sec - 30))} di jam game. Isi call perlu
            dikonfirmasi dari comms.
          </p>
        )}
      </div>
      {(manual || drill) && (
        <div className="cs-grid">
          {!m.sessionId && (
            <Field label="Tanggal momen">
              <input type="date" name="date" required defaultValue={m.date} min={parent?.moment.date} />
            </Field>
          )}
          {!m.sessionId && (
            <Field label="Lawan / latihan">
              <input
                name="opponent"
                maxLength={100}
                defaultValue={m.opponent}
                placeholder="Scrim atau drill"
              />
            </Field>
          )}
          {manual && (
            <Field label="Waktu game">
              <input
                name="time"
                required
                defaultValue={timer(m.sec)}
                placeholder="05:42"
                maxLength={5}
              />
            </Field>
          )}
          <Field label={drill ? 'Situasi yang diuji' : 'Momen'}>
            <input
              name="label"
              maxLength={200}
              required
              defaultValue={m.label}
              placeholder="Contoh · JGL masuk river"
            />
          </Field>
        </div>
      )}
      {!original && !r && candidates.length > 0 && (
        <Field label="Hubungkan ke koreksi">
          <select value={related} onChange={(e) => link(e.target.value)}>
            <option value="">Review baru</option>
            {candidates.map((x) => (
              <option key={x.id} value={x.id}>
                {x.topic} · {x.who} · {heading(x.moment)} · {x.moment.label}
              </option>
            ))}
          </select>
        </Field>
      )}
      {parent && !original && (
        <p className="cs-hint">
          Uji ulang · {parent.who} · {parent.topic} · {parent.correction}
        </p>
      )}
      {children && <p>Fokus dan pemain terkait dengan hasil uji yang sudah tersimpan.</p>}
      {!parent && (
        <div className="cs-grid">
          <Field label="Fokus / kategori">
            <input
              readOnly={!!children}
              list="cs-topics"
              name="topic"
              required
              maxLength={80}
              defaultValue={r?.topic || plan?.topic || ''}
              placeholder="Pilih atau ketik konsep"
            />
          </Field>
          <Field label="Pemain / unit">
            <input
              readOnly={!!children}
              list="cs-people"
              name="who"
              maxLength={100}
              required
              defaultValue={r?.who || plan?.who || 'Team'}
            />
          </Field>
        </div>
      )}
      <Field label={drill ? 'Respons dan alasan pemain' : 'Bukti dari VOD / comms'}>
        <textarea
          name="evidence"
          maxLength={2500}
          required={drill}
          rows={2}
          defaultValue={r?.evidence}
          placeholder={
            drill
              ? 'Call, alasan, dan respons saat kondisi berubah'
              : 'Apa yang terlihat atau terdengar?'
          }
        />
      </Field>
      <div>
        <div className="cs-line">Penilaian coach</div>
        <div className="cs-choices">
          {decisions.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={d === grade}
              onClick={() => {
                setGrade(d);
                b.change();
                setError('');
              }}
            >
              {d}
            </button>
          ))}
        </div>
      </div>
      <div className="cs-grid">
        {!drill && (
          <Field label="Awal perubahan (mm:ss)">
            <input name="first" defaultValue={r?.firstAt} maxLength={5} placeholder="Opsional · 05:24" />
          </Field>
        )}
        <Field label="Uji lagi pada">
          <input
            name="follow"
            type="date"
            defaultValue={r?.follow}
            disabled={grade !== 'Perlu ulang'}
            min={m.date}
          />
        </Field>
      </div>
      <Field label={grade === 'Perlu ulang' ? 'Penyebab pertama *' : 'Alasan penilaian'}>
        <textarea
          name="cause"
          rows={2}
          maxLength={2000}
          required={grade === 'Perlu ulang'}
          defaultValue={r?.cause}
          placeholder="Keputusan apa yang mengubah situasi?"
        />
      </Field>
      <Field label={grade === 'Perlu ulang' ? 'Koreksi untuk diuji *' : 'Catatan berikutnya'}>
        <textarea
          name="correction"
          rows={2}
          maxLength={2000}
          required={grade === 'Perlu ulang'}
          defaultValue={r?.correction}
          placeholder="Apa yang harus dilakukan saat situasi serupa muncul?"
        />
      </Field>
      {error && <p role="alert">{error}</p>}
      <div className="cs-actions">
        {r && !children && (
          <button
            type="button"
            onClick={async () => {
              if (
                window.confirm('Arsipkan review ini? Data scrim tetap utuh.') &&
                (await b.edit({ ...r, archived: true }))
              )
                saved(r.id);
            }}
          >
            Arsipkan
          </button>
        )}
        {r && r.grade === 'Perlu ulang' && !drill && (
          <button type="button" onClick={() => b.go('Uji ulang', r.id)}>
            Uji ulang
          </button>
        )}
        <Save board={b}>{trial ? 'Simpan hasil uji' : r ? 'Simpan perubahan' : 'Simpan review'}</Save>
      </div>
    </form>
  );
}
