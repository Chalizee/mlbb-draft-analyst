import { useState, type FormEvent } from 'react';
import { blank, pretty, topicKey, type Brief } from '@/lib/coaching';
import { makeId } from '@/lib/scrimDatabase';
import { Field, Head, Save, type Board } from './ui';

export function MatchDay({ board: b }: { board: Board }) {
  const [id, setId] = useState(b.briefs[0]?.id || '');
  const item = b.briefs.find((x) => x.id === id);
  return (
    <>
      <Head title="Match day" detail="Brief internal untuk persiapan seri.">
        <button
          type="button"
          onClick={() => {
            if (b.leave()) setId('');
          }}
          disabled={!id}
        >
          + Brief baru
        </button>
      </Head>
      {b.briefs.length > 0 && (
        <div className="cs-controls">
          <Field label="Brief tersimpan">
            <select
              value={id}
              onChange={(e) => {
                if (b.leave()) setId(e.target.value);
              }}
            >
              <option value="">Buat brief baru</option>
              {b.briefs.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.date} · {x.opponent}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}
      <EditBrief key={id + ':' + item?.revision} item={item} board={b} saved={setId} />
    </>
  );
}

function EditBrief({
  item,
  board: b,
  saved,
}: {
  item?: Brief;
  board: Board;
  saved: (id: string) => void;
}) {
  const [name, setName] = useState(item?.opponent ?? '');
  const [error, setError] = useState('');
  const opponents = [...new Set(b.sessions.map((s) => s.opponent).filter(Boolean))];
  const sessions = b.sessions.filter(
    (s) => name.trim() && topicKey(s.opponent || '') === topicKey(name),
  );
  const prior = sessions.filter((s) => s.status !== 'Draft').flatMap((s) => s.games);
  const cases = b.reviews.filter(
    (r) =>
      name.trim() &&
      !r.archived &&
      topicKey(r.moment.opponent || '') === topicKey(name) &&
      r.grade === 'Perlu ulang',
  );
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const get = (key: string) => String(data.get(key) || '').trim();
    const plans = [0, 1].map((i) => ({
      trigger: get('trigger' + i),
      draft: get('draft' + i),
      call: get('call' + i),
      exit: get('exit' + i),
    }));
    if (!name.trim() || !plans[0].trigger || !plans[0].call)
      return setError('Lengkapi lawan, situasi A dan call pembuka.');
    const next: Brief = {
      ...blank,
      kind: 'brief',
      season: item?.season,
      revision: item?.revision || 0,
      id: item?.id || makeId('brief'),
      opponent: name.trim(),
      date: get('date'),
      evidence: get('evidence'),
      plans,
    };
    if (await b.edit(next)) saved(next.id);
  }
  return (
    <form
      className="cs-form"
      onChange={() => {
        b.change();
        setError('');
      }}
      onSubmit={submit}
    >
      <div className="cs-card cs-form">
        <div className="cs-grid">
          <Field label="Lawan">
            <input
              required
              maxLength={120}
              list="cs-enemies"
              value={name}
              placeholder="Nama tim"
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <datalist id="cs-enemies">
            {opponents.map((o) => (
              <option value={o} key={o} />
            ))}
          </datalist>
          <Field label="Tanggal seri">
            <input required type="date" name="date" defaultValue={item?.date || b.today} />
          </Field>
        </div>
        {name.trim() && (
          <div className="cs-hint">
            {prior.length
              ? prior.length +
                ' game di luar draft · ' +
                prior.filter((g) => g.result === 'Win').length +
                ' menang · ' +
                prior.filter((g) => g.side === 'Blue').length +
                ' Blue'
              : 'Belum ada game selesai dengan nama ini.'}
            {cases.slice(0, 3).map((r) => (
              <div key={r.id}>
                {pretty(r.moment.date)} · {r.topic} · {r.correction}
              </div>
            ))}
          </div>
        )}
        <Field label="Bukti / pola lawan">
          <textarea
            name="evidence"
            rows={2}
            defaultValue={item?.evidence}
            maxLength={2500}
            placeholder="Catat sumber, patch, dan jumlah game yang mendukung."
          />
        </Field>
      </div>
      <div className="cs-grid">
        {[0, 1].map((i) => (
          <div className="cs-card cs-form" key={i}>
            <h3>Skenario {i ? 'B' : 'A'}</h3>
            <Field label="Kalau lawan…">
              <input
                name={'trigger' + i}
                defaultValue={item?.plans[i]?.trigger}
                maxLength={220}
                required={!i}
              />
            </Field>
            <Field label="Persiapan draft">
              <textarea
                name={'draft' + i}
                defaultValue={item?.plans[i]?.draft}
                rows={2}
                maxLength={1200}
              />
            </Field>
            <Field label="Call pembuka">
              <textarea
                name={'call' + i}
                defaultValue={item?.plans[i]?.call}
                rows={2}
                maxLength={1200}
                required={!i}
              />
            </Field>
            <Field label="Kapan ganti rencana">
              <textarea
                name={'exit' + i}
                defaultValue={item?.plans[i]?.exit}
                rows={2}
                maxLength={1200}
              />
            </Field>
          </div>
        ))}
      </div>
      <div className="cs-actions">
        {error && <p role="alert">{error}</p>}
        <Save board={b}>Simpan brief</Save>
      </div>
    </form>
  );
}
