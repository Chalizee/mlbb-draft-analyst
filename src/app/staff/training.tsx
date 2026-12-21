import { useState, type FormEvent } from 'react';
import {
  countGrades,
  days,
  levels,
  monday,
  newPlan,
  planAdvice,
  pretty,
  shift,
  topicKey,
  type Plan,
} from '@/lib/coaching';
import { Field, Head, Save, WeekPicker, type Board } from './ui';

const routine = [
  'Briefing dan satu klip contoh. Minta pemain jelaskan call.',
  'Ulang situasi yang sama dan koreksi satu hal.',
  'Ganti satu kondisi dan kurangi arahan.',
  'Coba di sisi atau matchup berbeda.',
  'Uji di scrim tanpa bantuan coach.',
  'Review bukti, tentukan fokus selanjutnya.',
];
const options = ['Lanjut fokus', 'Ulang materi', 'Ubah metode', 'Naik ke konsep baru'];
const templates = [
  {
    topic: 'Lock Area',
    who: 'Mid + Roam',
    target: 'Saat penjaga pindah, tim bisa membedakan akses yang perlu dijaga dan yang aman dilepas.',
    work: [
      'Briefing · Pause sebelum rotasi. Siapa yang perlu akses ini dan sampai kapan?',
      'ROAM pindah, MID putuskan apakah perlu cover. Ulangi saat sidelaner sudah aman.',
      'Ubah posisi lawan. Minta duo mid menyesuaikan tanpa petunjuk.',
      'Uji di sisi berlawanan. Cek apakah keduanya menjaga akses yang sama tanpa alasan.',
      'Scrim tanpa arahan. Simpan satu contoh cover dan satu contoh lepas area.',
      'Bandingkan dua momen. Tentukan kondisi yang mengubah call.',
    ],
  },
  {
    topic: 'Mid Priority',
    who: 'Mid trio',
    target:
      'Sebelum masuk river, trio menyesuaikan keputusan dengan wave, HP dan bantuan yang tersedia.',
    work: [
      'Briefing · Pause sesudah clear. Siapa yang bisa bergerak duluan?',
      'Ulang dengan kondisi HP berbeda. MID sebut waktunya, ROAM sebut akses aman.',
      'Ubah posisi JGL. Minta trio pilih masuk, tunggu, atau lepas.',
      'Ganti matchup dan tes lagi tanpa arahan.',
      'Scrim · Bandingkan satu contest dengan satu keputusan lepas.',
      'Review apakah keputusan masih sesuai dengan informasi terakhir.',
    ],
  },
  {
    topic: 'Objective Setup',
    who: 'Team',
    target: 'Tiap pemain bisa menjelaskan tugasnya dan kapan tim harus membatalkan contest.',
    work: [
      'Briefing · Pause sebelum objective. Tandai posisi, resource dan wave.',
      'Atur urutan datang. Ulang dengan satu pemain terlambat.',
      'Uji keputusan contest atau trade tanpa petunjuk.',
      'Ganti sisi dan timing wave. Cek ulang jalur datang.',
      'Scrim · Catat keputusan sebelum objektif beserta biayanya.',
      'Bandingkan hasil dengan call awal. Pilih satu koreksi.',
    ],
  },
];
function suggestedPlan(b: Board) {
  const plan = newPlan(b.week);
  const {topic, who, correction, drill} = b.advice;
  const template = templates.find((t) => topicKey(t.topic) === topicKey(topic));
  const work = template?.work || routine;
  const start = days.findIndex((_, i) => shift(b.week, i) === b.practice);
  return { ...plan, topic, who, target: correction.slice(0, 1500),
    routine: plan.routine.map((d, i) => {
      if (i < start) return {...d, time: ''};
      return {...d, work: i === start ? drill : work[i - start]};
    }),
  };
}

export function Training({ board: b }: { board: Board }) {
  const suggested = b.jump === 'suggest' && b.week === monday(b.practice) && !b.plan;
  const [plan, setPlan] = useState(() => b.plan || (suggested ? suggestedPlan(b) : newPlan(b.week)));
  const prior = b.plans.find((p) => p.week === shift(b.week, -7));
  const [error, setError] = useState('');
  const patch = (change: Partial<Plan>) => {
    setPlan({ ...plan, ...change });
    b.change();
    setError('');
  };
  function preset(t: (typeof templates)[number]) {
    patch({
      topic: t.topic,
      who: t.who,
      target: t.target,
      routine: plan.routine.map((d, i) => ({ ...d, work: t.work[i] })),
    });
  }
  const thisWeek = b.reviews.filter(
    (r) =>
      !r.archived &&
      r.moment.date >= b.week &&
      r.moment.date < shift(b.week, 7) &&
      topicKey(r.topic) === topicKey(plan.topic),
  );
  const grades = countGrades(thisWeek);
  const last = plan.routine.filter((d) => d.level > 0).at(-1)?.level;
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (
      !plan.topic.trim() ||
      !plan.who.trim() ||
      !plan.target.trim() ||
      !plan.routine.some((d) => d.work.trim())
    ) {
      return setError('Isi fokus, pemain, target dan setidaknya satu latihan.');
    }
    await b.edit({
      ...plan,
      topic: plan.topic.trim(),
      who: plan.who.trim(),
      target: plan.target.trim(),
    });
  }
  return (
    <>
      <Head title="Training Plan" detail="Satu fokus per minggu · Jadwal MYT">
        <WeekPicker board={b} />
      </Head>
      <form className="cs-form" onSubmit={submit}>
        <div className="cs-card cs-form">
          <div className="cs-row">
            <div className="cs-line">{plan.revision ? 'Program tersimpan' : suggested ? 'Usulan coach · Belum disimpan' : 'Program baru'}</div>
            <div className="cs-actions">
              {prior && !b.plan && (
                <button
                  type="button"
                  onClick={() => {
                    if (b.leave()) patch(newPlan(b.week, prior));
                  }}
                >
                  Salin minggu lalu
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  patch({ routine: plan.routine.map((d, i) => ({ ...d, work: d.work || routine[i] })) })
                }
              >
                Isi hari kosong dari template
              </button>
            </div>
          </div>
          {!plan.revision &&
            !plan.topic &&
            !plan.target &&
            !plan.routine.some((d) => d.work || d.result || d.level) && (
              <div className="cs-row">
                <span className="cs-muted">Mulai dari program contoh</span>
                <div className="cs-actions">
                  {templates.map((t) => (
                    <button key={t.topic} type="button" onClick={() => preset(t)}>
                      {t.topic}
                    </button>
                  ))}
                </div>
              </div>
            )}
          <div className="cs-grid">
            <Field label="Fokus minggu ini">
              <input
                required
                list="cs-topics"
                placeholder="Contoh · Lock Area"
                value={plan.topic}
                maxLength={80}
                onChange={(e) => patch({ topic: e.target.value })}
              />
            </Field>
            <Field label="Target pemain / unit">
              <input
                required
                list="cs-people"
                value={plan.who}
                maxLength={100}
                onChange={(e) => patch({ who: e.target.value })}
              />
            </Field>
          </div>
          <Field label="Standar keberhasilan">
            <textarea
              rows={2}
              required
              maxLength={1500}
              value={plan.target}
              onChange={(e) => patch({ target: e.target.value })}
              placeholder="Tindakan apa yang harus terlihat tanpa arahan?"
            />
          </Field>
        </div>
        <div className="cs-card">
          <div className="cs-row">
            <h3>Jadwal & mastery</h3>
            <span className="cs-muted">Minggu · Libur penuh</span>
          </div>
          <div className="cs-gridhead">
            <span>Hari / MYT</span>
            <span>Materi & drill</span>
            <span>Hasil latihan</span>
            <span>Level</span>
          </div>
          {plan.routine.map((day, i) => {
            function update(changes: Partial<typeof day>) {
              patch({ routine: plan.routine.map((d, j) => (j === i ? { ...d, ...changes } : d)) });
            }
            return (
              <div className="cs-day" key={i} data-today={shift(b.week, i) === b.today}>
                <div>
                  <strong>
                    {days[i]} <small>{pretty(shift(b.week, i))}</small>
                  </strong>
                  <input
                    type="time"
                    value={day.time}
                    aria-label={'Jam ' + days[i]}
                    onChange={(e) => update({ time: e.target.value })}
                  />
                </div>
                <textarea
                  aria-label={'Latihan ' + days[i]}
                  maxLength={1200}
                  rows={3}
                  value={day.work}
                  onChange={(e) => update({ work: e.target.value })}
                  placeholder="Fokus, drill, slot scrim…"
                />
                <textarea
                  aria-label={'Hasil ' + days[i]}
                  maxLength={1200}
                  rows={3}
                  value={day.result}
                  onChange={(e) => update({ result: e.target.value })}
                  placeholder="Catatan coach…"
                />
                <select
                  value={day.level}
                  aria-label={'Level ' + days[i]}
                  onChange={(e) => update({ level: Number(e.target.value) })}
                >
                  {levels.map((label, k) => (
                    <option key={label} value={k}>
                      {k ? 'L' + k + ' · ' : ''}
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
        <div className="cs-card cs-form">
          <div className="cs-line">
            Evaluasi · {last ? 'L' + last + ' · ' + levels[last] : 'Belum dinilai'}
          </div>
          <div className="cs-hint">
            <strong>Usulan untuk coach</strong> · {planAdvice(plan)}
          </div>
          {plan.topic.trim() && (
            <p>
              Review fokus ini, semua unit · {grades.independent} mandiri, {grades.guided} dibantu,{' '}
              {grades.repeat} perlu ulang, {grades.unknown} bukti kurang.
            </p>
          )}
          <Field label="Keputusan coach">
            <select value={plan.decision} onChange={(e) => patch({ decision: e.target.value })}>
              <option value="">Belum diputuskan</option>
              {options.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </Field>
          <Field label="Catatan untuk minggu depan">
            <textarea
              maxLength={2000}
              rows={2}
              value={plan.reflection}
              onChange={(e) => patch({ reflection: e.target.value })}
              placeholder="Apa yang perlu dipertahankan atau diubah?"
            />
          </Field>
        </div>
        <div className="cs-dock">
          {error ? (
            <p role="alert">{error}</p>
          ) : (
            <span>
              {pretty(plan.week)} · {plan.topic || 'Fokus belum dipilih'}
            </span>
          )}
          <Save board={b}>Simpan plan</Save>
        </div>
      </form>
    </>
  );
}
