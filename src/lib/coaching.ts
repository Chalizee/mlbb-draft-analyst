import type { SessionVideo } from './coachVideo';
import type { ScrimAccess, ScrimGame, ScrimSession } from './scrimDatabase';
import type { Season } from './seasons';

export const decisions = ['Mandiri', 'Dengan arahan', 'Perlu ulang', 'Bukti kurang'] as const;
export type Decision = (typeof decisions)[number];
export const levels = [
  'Belum dinilai',
  'Kenal konsep',
  'Bisa menjelaskan',
  'Dengan arahan',
  'Konsisten mandiri',
  'Adaptif',
];
export const days = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
export const concepts = [
  'Lock Area',
  'Mid Priority',
  'Reset',
  'Wave Management',
  'Objective Setup',
  'Rotasi',
  'Draft',
  'Komunikasi',
  'Teamfight',
  'Jungle Pathing',
  'Positioning',
];
export const roles = ['Team', 'Mid + Roam', 'Mid trio', 'EXP', 'Jungle', 'Mid', 'Gold', 'Roam'];

type Base = { id: string; revision: number; updatedAt: string; season?: Season };
export type Day = { time: string; work: string; result: string; level: number };
export type Plan = Base & {
  kind: 'plan';
  week: string;
  topic: string;
  who: string;
  target: string;
  routine: Day[];
  decision: string;
  reflection: string;
};
export type Moment = {
  key: string;
  sessionId: string;
  gameId: string;
  game: number;
  date: string;
  opponent: string;
  sec: number;
  label: string;
  source: 'Timeline' | 'Catatan' | 'Manual' | 'Drill';
};
export type Review = Base & {
  kind: 'review';
  autoDecision?: 'trade' | 'ignore' | 'valid' | 'pending';
  moment: Moment;
  topic: string;
  who: string;
  grade: Decision;
  evidence: string;
  cause: string;
  correction: string;
  firstAt: string;
  follow: string;
  parentId: string;
  archived: boolean;
  createdAt: string;
};
export type Scenario = { trigger: string; draft: string; call: string; exit: string };
export type Brief = Base & {
  recording?: SessionVideo;
  kind: 'brief';
  opponent: string;
  date: string;
  evidence: string;
  plans: Scenario[];
};
export type Item = Plan | Review | Brief;

export function canCoach(a: ScrimAccess) {
  return (
    a.canEdit &&
    (a.mode === 'local' ||
      (a.mode === 'cloud' && !!a.workspaceId && (a.role === 'owner' || a.role === 'editor')))
  );
}
export function todayMYT(date = new Date()) {
  return new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 10);
}
export function shift(date: string, delta: number) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
export function monday(date: string) {
  return shift(date, -((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7));
}
export function pretty(date: string) {
  return date
    ? new Date(date + 'T00:00:00Z').toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      })
    : 'Tanpa tanggal';
}
export function timer(t: number) {
  return [Math.floor(t / 60), Math.floor(t % 60)].map((n) => String(n).padStart(2, '0')).join(':');
}
export function parseClock(s: string) {
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(s.trim());
  return match ? 60 * Number(match[1]) + Number(match[2]) : null;
}
export const topicKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
export const blank = { revision: 0, updatedAt: '' };
export function newPlan(week: string, previous?: Plan): Plan {
  return {
    ...blank,
    id: 'plan:' + week,
    kind: 'plan',
    week,
    topic: previous?.topic ?? '',
    who: previous?.who ?? 'Team',
    target: previous?.target ?? '',
    decision: '',
    reflection: '',
    routine: days.map((_, i) => ({
      time: previous?.routine[i].time ?? (i === 0 ? '12:00' : ''),
      work: previous?.routine[i].work ?? '',
      result: '',
      level: 0,
    })),
  };
}
export function planAdvice(plan: Plan) {
  const recent = plan.routine.filter((d) => d.level > 0).map((d) => d.level);
  const n = recent.length;
  if (!n) return 'Nilai eksekusi di akhir latihan untuk menentukan langkah berikutnya.';
  if (n >= 2 && recent[n - 1] >= 4 && recent[n - 2] >= 4)
    return 'Dua penilaian terakhir minimal L4. Uji di matchup baru sebelum ganti fokus.';
  if (n >= 3 && recent.slice(-3).every((l) => l <= 2))
    return 'Coba cara mengajar lain. Mulai dari satu freeze frame dan minta pemain jelaskan pilihannya.';
  if (recent[n - 1] >= 4) return 'Coba sekali lagi tanpa arahan, dengan kondisi berbeda.';
  return 'Ulang fokus yang sama. Kurangi bantuan secara bertahap dan catat keputusan pemain.';
}

export function manualMoment(
  session: ScrimSession | undefined,
  game: ScrimGame | undefined,
  date: string,
): Moment {
  return {
    key: '',
    sessionId: session?.id ?? '',
    gameId: game?.id ?? '',
    game: game?.number ?? 0,
    date: session?.date || date,
    opponent: session?.opponent || '',
    sec: 0,
    label: '',
    source: 'Manual',
  };
}
export function momentsOf(s: ScrimSession, g: ScrimGame) {
  const base = manualMoment(s, g, '');
  const labels = {
    turtle: 'Turtle',
    lord: 'Lord',
    tower: 'Turret',
    our_kill: 'Kill tim',
    review_marker: 'Marker',
    player_death: 'Death',
  };
  const entries: Moment[] = [];
  for (const n of g.liveNotes ?? []) {
    entries.push({
      ...base,
      key: ['note', s.id, g.id, n.id].join(':'),
      sec: n.elapsedSeconds,
      label: n.category + ' · ' + (n.text?.trim() || 'Marker'),
      source: 'Catatan',
    });
  }
  for (const e of g.liveEvents ?? []) {
    // A marker and its editable note describe the same decision.
    if (e.type === 'review_marker' && e.noteId) continue;
    const player = g.players?.find((p) => p.id === e.playerId);
    const actor =
      e.type === 'player_death'
        ? e.playerName || player?.playerName || e.role || player?.role || e.hero
        : e.owner === 'Us'
          ? 'Tim kita'
          : e.owner === 'Opponent'
            ? 'Lawan'
            : '';
    entries.push({
      ...base,
      key: ['event', s.id, g.id, e.id].join(':'),
      sec: e.elapsedSeconds,
      label: [labels[e.type] ?? 'Event', actor].filter(Boolean).join(' · '),
      source: 'Timeline',
    });
  }
  return entries.filter((m) => Number.isFinite(m.sec)).sort((a, b) => a.sec - b.sec);
}
export function materialize(r: Review) {
  const m = r.moment,
    first = r.firstAt.trim();
  if (!r.topic.trim() || !r.who.trim() || !m.label.trim() || !m.date)
    throw Error('Lengkapi tanggal, momen, fokus dan pemain.');
  if (!decisions.includes(r.grade)) throw Error('Pilih penilaian coach.');
  if (first && (parseClock(first) === null || Number(parseClock(first)) > m.sec))
    throw Error('Titik awal harus mm:ss dan tidak melewati waktu momen.');
  if (r.grade === 'Perlu ulang' && (!r.cause.trim() || !r.correction.trim()))
    throw Error('Tulis penyebab dan koreksi agar bisa diuji ulang.');
  if (r.follow && r.follow < m.date) throw Error('Tanggal uji ulang tidak boleh sebelum momen.');
  return {
    ...r,
    topic: r.topic.trim(),
    who: r.who.trim(),
    firstAt: first ? timer(parseClock(first)!) : '',
    moment: { ...m, label: m.label.trim() },
  };
}
export function countGrades(rows: Review[]) {
  const valid = rows.filter((r) => !r.archived);
  const count = (value: Decision) => valid.filter((r) => r.grade === value).length;
  return {
    independent: count('Mandiri'),
    guided: count('Dengan arahan'),
    repeat: count('Perlu ulang'),
    unknown: count('Bukti kurang'),
    assessed: valid.length - count('Bukti kurang'),
  };
}
export function comparison(rows: Review[], week: string) {
  const prev = shift(week, -7),
    end = shift(week, 7);
  const grouped = new Map<string, { title: string; now: Review[]; prior: Review[] }>();
  for (const r of rows) {
    if (r.archived || r.moment.date < prev || r.moment.date >= end) continue;
    const key = topicKey(r.topic);
    if (!grouped.has(key)) grouped.set(key, { title: r.topic, now: [], prior: [] });
    const group = grouped.get(key)!;
    (r.moment.date < week ? group.prior : group.now).push(r);
  }
  return [...grouped.values()]
    .map((g) => ({ title: g.title, now: countGrades(g.now), prior: countGrades(g.prior) }))
    .sort((a, b) => b.now.repeat - a.now.repeat || b.now.assessed - a.now.assessed);
}
export function retests(rows: Review[], root: Review) {
  return rows
    .filter((r) => !r.archived && r.parentId === root.id)
    .sort(
      (a, b) => b.moment.date.localeCompare(a.moment.date) || b.createdAt.localeCompare(a.createdAt),
    );
}
export function progress(rows: Review[], root: Review) {
  const tests = retests(rows, root);
  const last = tests.find((t) => t.grade !== 'Bukti kurang');
  if (!last) return tests.length ? 'Perlu bukti' : 'Belum diuji';
  return last.grade === 'Mandiri'
    ? 'Lulus uji'
    : last.grade === 'Dengan arahan'
      ? 'Masih dibantu'
      : 'Ulang lagi';
}
