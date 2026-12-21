import type { ScrimGame, ScrimLiveEvent as Event, ScrimSession } from './scrimDatabase';
import type { Review, Moment } from './coaching';

// Use the same windows as Team Performance. The Lord follow-up window is separate.
const CHAIN = 25, SETUP = 60, CONVERSION = 45, PUSH = 90;
const labels = { turtle: 'Turtle', lord: 'Lord', tower: 'turret' } as const;
type Objective = Event & { type: keyof typeof labels };
const isObjective = (e: Event): e is Objective =>
  e.type === 'turtle' || e.type === 'lord' || e.type === 'tower';
const sec = (e: Event) => e.elapsedSeconds;
const mmss = (n: number) =>
  [Math.floor(n / 60), Math.floor(n % 60)].map((i) => String(i).padStart(2, '0')).join(':');
const keyFor = (s: ScrimSession, g: ScrimGame, e: Event) => ['event', s.id, g.id, e.id].join(':');

export const rules = {
  setup: 'Death sebelum objektif',
  chain: 'Chain death',
  lord: 'Lord tanpa turret tercatat',
  lead: 'Keunggulan gold hilang',
  convert: 'Kill tanpa objektif tercatat',
};
type Rule = keyof typeof rules;
export type Signal = {
  rule: Rule;
  moment: Moment;
  rank: number;
  from: number;
  who: string;
  topic: string;
  evidence: string;
  question: string;
  correction: string;
  related: string[];
};
function lookup(g: ScrimGame, e: Event) {
  return (e.playerId && g.players?.find((p) => p.id === e.playerId)) ||
    (e.role && g.players?.find((p) => p.role === e.role)) || undefined;
}
function actor(g: ScrimGame, e: Event) {
  const p = lookup(g, e);
  return [e.role || p?.role, e.playerName || p?.playerName || e.hero || p?.hero]
    .filter(Boolean).join(' · ') || 'Pemain tim';
}
function checkpoints(g: ScrimGame) {
  // The entry field displays K, but totals in storage are gold units. Zero means unset.
  return ([5, 10, 15] as const).flatMap((min) => {
    const ours = g[`ourGold${min}`], theirs = g[`enemyGold${min}`];
    return ours > 0 && theirs > 0 ? [{ at: min * 60, diff: ours - theirs }] : [];
  });
}

function validate(g: ScrimGame, events: Event[], scored: boolean, duration: number) {
  const warnings: string[] = [];
  const deaths = events.filter((e) => e.type === 'player_death');
  const kills = events.filter((e) => e.type === 'our_kill').length;
  const players = g.players ?? [];
  const d = players.reduce((n, p) => n + p.deaths, 0);
  const k = players.reduce((n, p) => n + p.kills, 0);
  const fullRows = players.length === 5 && players.every((p) =>
    Number.isFinite(p.deaths) && Number.isFinite(p.kills));
  const box = fullRows && (g.importMeta?.ourStatsComplete || d + k > 0);
  const last = events.at(-1);
  const late = !!last && duration > 0 && sec(last) > duration + 15;
  if (late) warnings.push('Event terakhir ' + mmss(sec(last!)) + ' melewati durasi ' +
    mmss(duration) + '. Cek jam game.');
  if ((g.liveEvents?.length ?? 0) !== events.length)
    warnings.push('Ada event dengan waktu atau ID tidak valid. Event itu dilewati.');
  if (box && scored && k !== g.teamKills && (k > 0 || g.importMeta?.ourStatsComplete))
    warnings.push('Kill 5 pemain ' + k + ' · skor tim ' + g.teamKills + '.');
  // The observer can record deaths and objectives without any kill timestamps.
  const tracked = events.some((e) => e.type === 'player_death' || isObjective(e) || e.type === 'our_kill');
  const compareDeaths = !!box && scored && tracked &&
    (d > 0 || !!g.importMeta?.ourStatsComplete || players.every((p) => p.gold > 0));
  if (compareDeaths && deaths.length !== d)
    warnings.push('Death di timeline ' + deaths.length + ' · hasil 5 pemain ' + d + '.');
  if (compareDeaths && deaths.length === d && deaths.every((e) => lookup(g, e))) {
    const different = players.filter((p) => deaths.filter((e) => lookup(g, e) === p).length !== p.deaths);
    if (different.length)
      warnings.push('Cek pembagian death untuk ' + different.map((p) => p.role).join(', ') + '.');
  }
  if (scored && kills && kills !== g.teamKills)
    warnings.push('Kill di timeline ' + kills + ' · hasil tim ' + g.teamKills + '.');
  const objects = events.filter(isObjective);
  const ours = objects.filter((e) => e.owner === 'Us');
  const theirs = objects.filter((e) => e.owner === 'Opponent');
  const counts = [
    ['turtle', g.turtlesFor, g.turtlesAgainst],
    ['lord', g.lordsFor, g.lordsAgainst],
    ['tower', g.towersFor, g.towersAgainst],
  ] as const;
  const missing = counts.filter(([type, a, b]) =>
    (a > 0 && ours.filter((e) => e.type === type).length !== a) ||
    (b > 0 && theirs.filter((e) => e.type === type).length !== b));
  if (objects.length && missing.length)
    warnings.push('Jumlah di timeline berbeda dari total ' + missing.map(([t]) => labels[t]).join(', ') + '.');
  return { warnings, deaths, tracked, objects, ours, theirs, late,
    comparable: compareDeaths && duration > 0 && !warnings.length,
    canCheckConversion: !late && !missing.length && objects.length > 0 &&
      objects.every((e) => !!e.owner) && duration > 0 };
}

export function scanGame(s: ScrimSession, g: ScrimGame) {
  const scored = (g.teamKills > 0 || g.enemyKills > 0 || !!g.importMeta?.ourStatsComplete) &&
    (g.result === 'Win' || g.result === 'Loss');
  const duration = Math.round(g.durationMinutes * 60);
  const events = (g.liveEvents ?? []).filter((e) => e.id && Number.isFinite(sec(e)) && sec(e) >= 0)
    .sort((a, b) => sec(a) - sec(b));
  const { warnings, tracked, deaths, ours, theirs, comparable, canCheckConversion } =
    validate(g, events, scored, duration);
  const gold = checkpoints(g);
  const signals: Signal[] = [];
  function moment(e: Event, label: string): Moment {
    return { key: keyFor(s, g, e), sessionId: s.id, gameId: g.id, game: g.number,
      date: s.date, opponent: s.opponent, sec: sec(e), label, source: 'Timeline' };
  }
  const groups: Event[][] = [];
  for (const e of deaths) {
    const last = groups.at(-1);
    if (last && sec(e) - sec(last.at(-1)!) <= CHAIN && sec(e) - sec(last[0]) <= SETUP)
      last.push(e);
    else groups.push([e]);
  }
  const priority = { lord: 3, turtle: 2, tower: 1 };
  const used = new Set<string>();
  for (const group of groups) {
    const start = sec(group[0]), end = sec(group.at(-1)!);
    // One incident per fight, even if the enemy took both a turret and Lord.
    const conceded = theirs.filter((o) =>
      !used.has(o.id) && group.some((e) => sec(o) >= sec(e) && sec(o) - sec(e) <= SETUP));
    const big = [...conceded].sort((a, b) => priority[b.type] - priority[a.type])[0];
    if (!big && group.length < 2) continue;
    for (const e of conceded) used.add(e.id);
    const until = Math.max(end, ...conceded.map(sec));
    const nearby = events.filter((e) => sec(e) >= start && sec(e) <= until &&
      (group.includes(e) || e.type === 'our_kill' || (isObjective(e) && (ours.includes(e) || conceded.includes(e)))));
    const evidence = nearby.map((e) => mmss(sec(e)) + ' ' + (
      isObjective(e) ? labels[e.type] + (e.owner === 'Us' ? ' kita' : ' lawan')
        : e.type === 'our_kill' ? 'kill tim' : actor(g, e) + ' mati'
    )).join(' → ');
    const p = lookup(g, group[0]);
    const label = group.length + ' death' + (big ? ' · ' + labels[big.type] + ' lawan' : ' dalam ' + (end - start) + ' dtk');
    signals.push({
      rule: big ? 'setup' : 'chain',
      moment: moment(group[0], label), from: Math.max(0, start - 30),
      rank: (big ? 60 + 10 * priority[big.type] : 50) + group.length,
      who: group.length > 1 ? 'Team' : group[0].playerName || p?.playerName || group[0].role || p?.role || 'Team',
      topic: big ? 'Objective Setup' : 'Reset', evidence,
      related: group.map((e) => keyFor(s, g, e)),
      question: big ? 'Sebelum kontak pertama, siapa pegang mid prio dan info jungle lawan? Ada trade di sisi lain?'
        : 'Setelah death pertama, kapan masih bisa lepas dan siapa yang call reset?',
      correction: big ? 'Sebelum masuk river, konfirmasi mid prio, posisi jungler dan opsi trade.'
        : 'Setelah kehilangan satu pemain, call keluar atau lanjut beserta alasan dan jalur reset.',
    });
  }

  // An absent conversion is only meaningful with observable follow-up time.
  if (canCheckConversion) {
    const observedUntil = Math.max(sec(events.at(-1)!), g.liveClock?.elapsedSeconds ?? 0);
    const windowOpen = (e: Event, span: number) =>
      sec(e) + span <= duration && (sec(e) + span <= observedUntil || scored && !!g.importMeta?.verified);
    for (const e of ours) {
      if (e.type !== 'lord' || !windowOpen(e, PUSH) ||
          ![...ours, ...theirs].some((o) => o.type === 'tower') ||
          ours.some((o) => o.type === 'tower' && sec(o) >= sec(e) && sec(o) <= sec(e) + PUSH)) continue;
      signals.push({ rule: 'lord', moment: moment(e, rules.lord), from: Math.max(0, sec(e) - 30),
        rank: 65, topic: 'Wave Management', who: 'Team', related: [],
        evidence: 'Lord kita ' + mmss(sec(e)) + ' · tidak ada turret kita tercatat sampai ' + mmss(sec(e) + PUSH) + '.',
        question: 'Apa yang didapat dari Lord ini? Cek tekanan wave, reset dan ruang yang terbuka.',
        correction: 'Tentukan sisi Lord dan sinkronkan dua wave sebelum mulai push.' });
    }
    const kills = events.filter((e) => e.type === 'our_kill');
    let coveredUntil = -1;
    for (const e of kills) {
      if (kills.length !== g.teamKills || sec(e) <= coveredUntil || !windowOpen(e, CONVERSION) ||
          ours.some((o) => sec(o) >= sec(e) && sec(o) <= sec(e) + CONVERSION) ||
          signals.some((x) => x.rule === 'lord' ? sec(e) >= x.moment.sec && sec(e) <= x.moment.sec + PUSH :
            Math.abs(x.moment.sec - sec(e)) <= CHAIN)) continue;
      coveredUntil = sec(e) + CONVERSION;
      signals.push({ rule: 'convert', moment: moment(e, rules.convert), from: Math.max(0, sec(e) - 30),
        rank: 30, topic: 'Rotasi', who: 'Team', related: [],
        evidence: 'Kill tim ' + mmss(sec(e)) + ' · tidak ada objektif kita tercatat sampai ' + mmss(coveredUntil) + '.',
        question: 'Bisa ambil objektif, curi jungle, atau reset lebih dulu?',
        correction: 'Setelah pick-off, sebut target berikutnya dan cek HP serta wave sebelum lanjut.' });
    }
  }
  for (let i = 1; i < gold.length; i++) {
    const a = gold[i - 1], b = gold[i];
    if (a.diff <= 0 || b.diff > 0 || (duration > 0 && b.at > duration + 15)) continue;
    const evidence = mmss(a.at) + ' +' + a.diff + ' → ' + mmss(b.at) + ' ' + b.diff + ' gold.';
    signals.push({ rule: 'lead', topic: 'Reset', who: 'Team', rank: 55, from: a.at, related: [],
      moment: { key: ['gold', s.id, g.id, b.at].join(':'), sessionId: s.id, gameId: g.id,
        date: s.date, game: g.number, opponent: s.opponent, source: 'Manual', sec: b.at, label: rules.lead },
      evidence, question: 'Di antara kedua checkpoint, kapan kontrol map berubah?',
      correction: 'Setelah unggul, sepakati wave yang harus dijaga dan area yang bisa dikunci.' });
  }
  return { session: s, game: g, scored, tracked, comparable, warnings,
    finished: s.status !== 'Draft' && scored,
    available: scored || tracked || gold.length > 1 || warnings.length > 0,
    signals: signals.sort((a, b) => b.rank - a.rank || a.moment.sec - b.moment.sec) };
}
export type GameScan = ReturnType<typeof scanGame>;

export function isTriage(r: Review) {
  return !!r.autoDecision && r.autoDecision !== 'valid';
}

export function classify(signal: Signal, choice: NonNullable<Review['autoDecision']>, previous?: Review): Review {
  const { moment, topic, who, question, correction, evidence } = signal;
  // An existing human review always wins. Manual edits remove the quick-action flag.
  if (previous && (!previous.autoDecision || previous.id !== moment.key || previous.archived || previous.parentId))
    throw Error('Buka review yang sudah tersimpan.');
  return {
    kind: 'review', id: moment.key, moment, autoDecision: choice, who, topic, evidence,
    grade: choice === 'valid' ? 'Perlu ulang' : 'Bukti kurang',
    cause: choice === 'valid' ? 'Perlu cek VOD. ' + question : '',
    correction: choice === 'valid' ? correction : '',
    follow: '', firstAt: '', parentId: '', archived: false,
    revision: previous?.revision ?? 0, season: previous?.season, updatedAt: '',
    createdAt: previous?.createdAt || new Date().toISOString(),
  };
}

export function scanSeason(sessions: ScrimSession[]) {
  return sessions.flatMap((s) => s.games.map((g) => scanGame(s, g)))
    .filter((x) => x.available && x.session.date)
    .sort((a, b) => b.session.date.localeCompare(a.session.date) ||
      (b.session.time || '').localeCompare(a.session.time || '') || a.game.number - b.game.number);
}

function trend(scans: GameScan[], day: string) {
  const before = new Date(day + 'T00:00:00Z');
  if (!Number.isFinite(before.getTime())) return '';
  before.setUTCDate(before.getUTCDate() - 7);
  const since = before.toISOString().slice(0, 10);
  const usable = scans.filter((x) => x.finished && x.comparable && x.session.date >= since);
  const now = usable.filter((x) => x.session.date === day);
  const prior = usable.filter((x) => x.session.date < day);
  if (!now.length) return '';
  const count = (xs: GameScan[]) => xs.filter((x) => x.signals.some((m) => m.rule === 'setup')).length;
  return 'Death ≤60 dtk sebelum objektif lawan di ' + count(now) + '/' + now.length +
    ' game hari ini' + (prior.length ? ' dan ' + count(prior) + '/' + prior.length +
      ' game dalam 7 hari sebelumnya' : '') + '. Termasuk trade. Hanya timeline yang cocok dengan hasil.';
}

export function analystDay(scans: GameScan[], date: string, reviews: Review[]) {
  const games = scans.filter((x) => x.session.date === date);
  const finished = games.filter((x) => x.finished);
  const gameIds = new Set(finished.map((x) => x.game.id));
  const results = reviews.filter((r) => !isTriage(r) && !r.archived && gameIds.has(r.moment.gameId) &&
    r.moment.date === date);
  const byId = new Map(reviews.map((r) => [r.id, r]));
  // Compare across sessions, not subsequent games or other seasons. Count games, never hits.
  const recent = scans.filter((x) => x.session.date < date && x.finished && x.comparable).slice(0, 10);
  const repeat = new Map<Rule, number>();
  for (const x of recent) {
    const seen = new Set<Rule>();
    for (const m of x.signals) {
      const r = byId.get(m.moment.key);
      if (r && (r.archived || r.autoDecision === 'trade' || r.autoDecision === 'ignore' ||
        (!isTriage(r) && r.grade !== 'Perlu ulang'))) continue;
      seen.add(m.rule);
    }
    for (const rule of seen) repeat.set(rule, (repeat.get(rule) || 0) + 1);
  }
  const queue = games.flatMap((x) => x.signals.map((signal) => {
    const manual = signal.related.map((id) => byId.get(id)).find((r) => r && !isTriage(r));
    const record = manual || byId.get(signal.moment.key);
    const hits = repeat.get(signal.rule) ?? 0;
    const pattern = x.comparable && (signal.rule === 'setup' || signal.rule === 'chain') && hits >= 2
      ? 'Pola ' + rules[signal.rule].toLowerCase() + ' juga muncul di ' + hits + ' dari ' +
        recent.length + ' game sebelumnya dengan data cocok.' : '';
    return { scan: x, signal, record, pattern, pending: !record || record.autoDecision === 'pending' };
  })).sort((a, b) => Number(b.scan.finished) - Number(a.scan.finished) ||
    Number(!!a.scan.warnings.length) - Number(!!b.scan.warnings.length) ||
    b.signal.rank - a.signal.rank || a.signal.moment.sec - b.signal.moment.sec);
  const wins = finished.filter((x) => x.game.result === 'Win').length;
  const score = wins + 'W · ' + (finished.length - wins) + 'L';
  return { date, games, queue, results, finished, score, trend: trend(scans, date) };
}

export const audiences = ['Head Coach', 'Players', 'Management'] as const;
export type Audience = (typeof audiences)[number];
const locationOf = (m: Moment) => [m.opponent, 'G' + m.game, mmss(m.sec)].filter(Boolean).join(' · ');

export function dailyReport(day: ReturnType<typeof analystDay>, audience: Audience, season: string) {
  const { date, finished, score, queue, results, trend } = day;
  if (!finished.length) return '';
  const lines = [season + ' · ' + date + ' · ' + audience,
    new Set(finished.map((x) => x.session.id)).size + ' sesi · ' + finished.length + ' game · ' + score];
  const actions = results.filter((r) => r.grade === 'Perlu ulang' && r.correction);
  const good = results.filter((r) => r.grade === 'Mandiri');
  const coached = results.filter((r) => r.grade === 'Dengan arahan');
  if (audience === 'Management') {
    const rosters = new Set(finished.map((x) => x.game.players?.map((p) => p.playerName?.trim().toLowerCase())
      .filter(Boolean).sort()).filter((players) => players?.length === 5).map((players) => players.join('|')));
    const tests = results.filter((r) => r.parentId && r.grade !== 'Bukti kurang');
    lines.push(rosters.size ? rosters.size + ' kombinasi roster lengkap tercatat.' : 'Data roster belum lengkap.',
      tests.length ? 'Uji ulang mandiri ' + tests.filter((r) => r.grade === 'Mandiri').length + '/' +
        tests.length + ' kesempatan.' : 'Belum ada hasil uji ulang dalam scrim hari ini.',
      actions.length ? actions.length + ' koreksi untuk latihan lanjutan.' : 'Evaluasi staf masih berjalan.');
    return lines.join('\n');
  }
  if (audience === 'Players') {
    const feedback = new Map<string, string>();
    for (const r of [...actions, ...coached, ...good]) {
      if (feedback.has(r.who)) continue;
      const advice = r.grade === 'Mandiri' ? 'Pertahankan ' + r.topic + ' tanpa arahan.'
        : r.correction || 'Ulangi ' + r.topic + ' tanpa arahan.';
      feedback.set(r.who, r.who + ' · G' + r.moment.game + ' ' + mmss(r.moment.sec) + ' — ' + advice);
    }
    if (feedback.size) lines.push('', 'Fokus pemain', ...feedback.values());
    else lines.push('Belum ada feedback yang dikonfirmasi coach. Siapkan satu keputusan untuk dibahas.');
    return lines.join('\n');
  }
  const checks = finished.filter((x) => x.warnings.length);
  const pending = queue.filter((q) => q.scan.finished && q.pending);
  const covered = finished.filter((x) => x.tracked).length;
  lines.push(...[...new Set(finished.map((x) => x.session))].map((s) => {
    const block = finished.filter((x) => x.session === s);
    return [s.time, s.opponent || 'Scrim', block.map((x) =>
      'G' + x.game.number + ' ' + x.game.result[0]).join(' · ')].filter(Boolean).join(' · ');
  }), '', 'Timeline ' + covered + '/' + finished.length + ' game · ' + checks.length + ' game perlu dicek.');
  if (trend) lines.push(trend);
  if (pending.length) {
    lines.push('', 'Prioritas VOD · perlu konfirmasi', ...pending.slice(0, 3).map(({ signal: m, scan }) =>
      locationOf(m.moment) + ' · ' + m.moment.label + ' · mulai ' + mmss(m.from) +
        (scan.warnings.length ? ' · cek data' : '')));
  }
  const topics = new Map<string, Set<string>>();
  for (const r of actions) {
    if (!topics.has(r.topic)) topics.set(r.topic, new Set());
    topics.get(r.topic)!.add(r.moment.gameId);
  }
  lines.push('', 'Penilaian coach · ' + good.length + ' mandiri · ' + coached.length + ' dengan arahan · ' +
    actions.length + ' perlu ulang.');
  for (const [topic, ids] of topics) if (ids.size > 1) lines.push(topic + ' berulang di ' + ids.size + ' game.');
  const common = [...topics].sort((a, b) => b[1].size - a[1].size)[0];
  const focus = actions.find((r) => r.topic === common?.[0]);
  if (focus) lines.push('Latihan berikutnya · ' + focus.who + ' · ' + focus.correction);
  else if (pending.length) lines.push('Bahas dulu · ' + pending[0].signal.question);
  else if (good.length) lines.push('Uji ' + good[0].topic + ' di matchup berbeda tanpa arahan.');
  else lines.push('Belum ada koreksi terkonfirmasi untuk latihan berikutnya.');
  return lines.join('\n');
}
