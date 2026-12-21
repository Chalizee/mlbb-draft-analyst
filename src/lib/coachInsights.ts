import type { Plan, Review } from './coaching';
import type { ScrimSession } from './scrimDatabase';

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const units = new Set(['team', 'tim', 'mid + roam', 'mid trio', 'exp', 'jungle', 'mid', 'gold', 'roam']);
const known = (r: Review) => r.grade !== 'Bukti kurang';
function chronological(a: Review, b: Review) {
  return a.moment.date.localeCompare(b.moment.date) ||
    a.createdAt.localeCompare(b.createdAt);
}

export function referenceDate(current: boolean, today: string, sessions: ScrimSession[], reviews: Review[]) {
  if (current) return today;
  return [...sessions.map((s) => s.date), ...reviews.filter((r) => !r.archived).map((r) => r.moment.date)]
    .filter((d) => d && d <= today).sort().at(-1) || today;
}

// Only coach-confirmed corrections and linked retests are evidence of learning.
export function correctionCases(rows: Review[], end: string) {
  const visible = rows.filter((r) => !r.archived && r.moment.date <= end &&
    (!r.autoDecision || r.autoDecision === 'valid'));
  const children = new Map<string, Review[]>();
  for (const r of visible) {
    if (!r.parentId) continue;
    if (!children.has(r.parentId)) children.set(r.parentId, []);
    children.get(r.parentId)!.push(r);
  }
  return visible.filter((r) => !r.parentId && r.grade === 'Perlu ulang').map((root) => {
    const entries = (children.get(root.id) || []).filter((r) =>
      r.moment.date >= root.moment.date).sort(chronological);
    const tests = entries.filter(known);
    const last = tests.at(-1);
    const first = tests.findIndex((t) => t.grade === 'Mandiri');
    const days = first < 0 ? null :
      Math.round((Date.parse(tests[first].moment.date) - Date.parse(root.moment.date)) / 86400000);
    const due = entries.at(-1)?.follow || last?.follow || root.follow || '';
    return {
      root, entries, tests, last, due, days, firstTry: first < 0 ? null : first + 1,
      open: last?.grade !== 'Mandiri', dueNow: !!due && due <= end,
    };
  }).sort((a, b) => Number(b.open) - Number(a.open) || Number(b.dueNow) - Number(a.dueNow) ||
    (a.due || '9999').localeCompare(b.due || '9999') || chronological(b.root, a.root));
}
export type Correction = ReturnType<typeof correctionCases>[number];

function median(ns: number[]) {
  if (!ns.length) return null;
  const sorted = [...ns].sort((a, b) => a - b);
  return (sorted[Math.floor((ns.length - 1) / 2)] + sorted[Math.floor(ns.length / 2)]) / 2;
}

export function learningRows(cases: Correction[], since = '', topic = '') {
  const groups = new Map<string, Correction[]>();
  for (const c of cases) {
    if (topic && key(c.root.topic) !== key(topic)) continue;
    if (c.root.moment.date < since && !c.entries.some((r) => r.moment.date >= since)) continue;
    const name = key(c.root.who);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(c);
  }
  return Array.from(groups, ([name, items]) => {
    const tests = items.flatMap((c) => c.tests.filter((r) => r.moment.date >= since)).sort(chronological);
    const passed = tests.filter((r) => r.grade === 'Mandiri').length;
    const reached = items.filter((c) => c.firstTry && c.tests[c.firstTry - 1].moment.date >= since);
    const open = items.filter((c) => c.open);
    const topics = new Map<string, Set<string>>();
    for (const {root} of items) {
      if (root.moment.date < since || !root.moment.gameId) continue;
      const topic = key(root.topic);
      if (!topics.has(topic)) topics.set(topic, new Set());
      topics.get(topic)!.add(root.moment.gameId);
    }
    const repeats = Array.from(topics.values()).reduce((n, ids) => n + ids.size - 1, 0);
    return {
      name: items[0].root.who, group: units.has(name), items, open, repeats,
      assessed: tests.length, passed, last: tests.at(-1)?.grade, reached: reached.length,
      attempts: median(reached.map((c) => c.firstTry!)), days: median(reached.map((c) => c.days!)),
    };
  }).sort((a, b) => b.open.length - a.open.length || a.name.localeCompare(b.name));
}

export type Recommendation = {
  topic: string; who: string; reason: string; correction: string; drill: string;
  action: 'plan' | 'repeat' | 'test' | 'start'; root?: Review;
};

export function recommend(cases: Correction[], plan: Plan | undefined, until: string): Recommendation {
  if (plan) {
    const evaluated = plan.routine.filter((d, i) =>
      Date.parse(plan.week) + i * 86400000 <= Date.parse(until) && d.level > 0);
    const recent = evaluated.slice(-2);
    const ready = recent.length === 2 && recent.every((d) => d.level >= 4);
    const stuck = evaluated.length >= 3 && evaluated.slice(-3).every((d) => d.level <= 2);
    const related = cases.find((c) => c.open && key(c.root.topic) === key(plan.topic) &&
      (key(plan.who) === 'team' || key(plan.who) === key(c.root.who)));
    return { action: 'plan', topic: plan.topic, who: plan.who, correction: plan.target, root: related?.root,
      reason: 'Fokus minggu ini · ' + evaluated.length + ' hari sudah dinilai.',
      drill: stuck ? 'Tiga penilaian terakhir masih di L1–L2. Coba satu freeze frame dan minta pemain jelaskan pilihannya.'
        : ready ? 'Dua penilaian terakhir minimal L4. Ubah matchup dan uji tanpa arahan.'
        : related ? related.root.correction : 'Ulangi situasi ini dengan satu kondisi berbeda. Minta pemain menjelaskan call.' };
  }
  const topics = new Map<string, Correction[]>();
  for (const c of cases) {
    if (!c.open) continue;
    const topic = key(c.root.topic);
    if (!topics.has(topic)) topics.set(topic, []);
    topics.get(topic)!.push(c);
  }
  const options = [...topics.values()].map((list) => {
    const games = new Set(list.map((c) => c.root.moment.gameId).filter(Boolean)).size;
    const due = list.filter((c) => c.due && c.due <= until).length;
    return { list, games, due };
  }).sort((a, b) => b.due - a.due || b.games - a.games || b.list.length - a.list.length);
  if (options.length) {
    const {list, games, due} = options[0];
    const {root, last} = list[0];
    const who = list.every((c) => key(c.root.who) === key(root.who)) ? root.who : 'Team';
    return { action: 'repeat', topic: root.topic, who, root, correction: root.correction,
      reason: list.length + ' koreksi terbuka' + (games ? ' · ' + games + ' game' : '') +
        (due ? ' · ' + due + ' jatuh tempo' : '') + '.',
      drill: last?.grade === 'Dengan arahan' ? 'Ulangi situasi yang sama dan biarkan pemain ambil keputusan tanpa petunjuk.'
        : last?.grade === 'Perlu ulang' ? 'Pause sebelum keputusan pertama. Bandingkan dua pilihan lalu ulangi skenarionya.'
        : 'Putar ulang momen sebelum kontak pertama. Minta pemain pilih call dan jelaskan risikonya.' };
  }
  const passed = [...cases].sort((a,b) => chronological(b.last!, a.last!))[0];
  if (passed) {
    const {root} = passed;
    return { action: 'test', topic: root.topic, who: root.who, root, correction: root.correction,
      reason: 'Koreksi ini sudah lulus uji terakhir.', drill: 'Ganti sisi atau matchup untuk menguji konsistensi tanpa arahan.' };
  }
  return { action: 'start', topic: 'Mid Priority', who: 'Mid trio',
    reason: 'Usulan awal untuk trio mid. Belum ada koreksi terkonfirmasi di musim ini.',
    correction: 'Sebelum masuk river, cek wave, HP duo mid dan posisi jungler lawan.',
    drill: 'Bandingkan dua skenario. Menang clear tapi kehilangan HP, lalu kalah clear dengan HP unggul. Siapa bisa gerak dulu?' };
}
