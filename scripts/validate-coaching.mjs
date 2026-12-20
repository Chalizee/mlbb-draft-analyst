import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canCoach,
  comparison,
  countGrades,
  materialize,
  monday,
  momentsOf,
  newPlan,
  parseClock,
  planAdvice,
  progress,
  todayMYT,
} from '../src/lib/coaching.ts';

const row = (grade, date = '2026-12-21', extra = {}) => ({
  id: 'r1',
  parentId: '',
  topic: 'Lock Area',
  who: 'Team',
  grade,
  moment: { date, sec: 144, label: 'river' },
  createdAt: date,
  cause: 'Check',
  correction: 'Reset',
  firstAt: '02:00',
  follow: '',
  ...extra,
});
test('Week follows MYT and crosses year-end without shifting Sunday', () => {
  assert.equal(todayMYT(new Date('2026-12-20T16:00:00Z')), '2026-12-21');
  assert.equal(monday('2027-01-03'), '2026-12-28');
  assert.equal(monday('2027-01-04'), '2027-01-04');
});
test('Private workspace staff only, even with an authenticated device', () => {
  const valid = { mode: 'cloud', workspaceId: 'one', canEdit: true };
  for (const role of ['owner', 'editor']) assert.equal(canCoach({ ...valid, role }), true);
  for (const role of ['viewer', null, '']) assert.equal(canCoach({ ...valid, role }), false);
  assert.equal(canCoach({ ...valid, role: 'owner', mode: 'blocked' }), false);
  assert.equal(canCoach({ ...valid, role: 'editor', workspaceId: '' }), false);
  assert.equal(canCoach({ ...valid, role: 'owner', canEdit: false }), false);
});
test('Program copies activities, never the mastery, outcome or decision', () => {
  const p = newPlan('2026-12-21');
  p.topic = 'Setup';
  p.decision = 'Ulang';
  p.routine[0].work = 'Pause';
  p.routine[0].result = 'partial';
  p.routine[0].level = 3;
  const n = newPlan('2026-12-28', p);
  assert.equal(n.routine.length, 6);
  assert.equal(n.topic, 'Setup');
  assert.equal(n.decision, '');
  assert.deepEqual(n.routine[0], { time: '12:00', work: 'Pause', result: '', level: 0 });
  assert.equal(p.routine[0].level, 3);
});
test('Recommendation asks coach to retest mastery and never decides automatically', () => {
  const p = newPlan('2026-12-21');
  p.routine[0].level = 4;
  assert.match(planAdvice(p), /sekali lagi/);
  p.routine[1].level = 5;
  assert.match(planAdvice(p), /matchup/);
  assert.equal(p.decision, '');
});
test('Live note and marker map to one opportunity, simultaneous events stay distinct', () => {
  const game = {
    id: 'G1',
    number: 1,
    liveNotes: [{ id: 'N1', elapsedSeconds: 40, text: 'Safe', category: 'Review' }],
    liveEvents: [
      { type: 'review_marker', id: 'marker', noteId: 'N1', elapsedSeconds: 40 },
      { type: 'player_death', id: 'A', elapsedSeconds: 44, role: 'Mid' },
      { type: 'tower', id: 'B', elapsedSeconds: 44, owner: 'Us' },
    ],
  };
  const before = JSON.stringify(game);
  const ms = momentsOf({ id: 'S' }, game);
  assert.equal(ms.length, 3);
  assert.equal(new Set(ms.map((x) => x.key)).size, 3);
  assert.match(ms[1].label, /Mid/);
  assert.equal(JSON.stringify(game), before);
});
test('A death is never a diagnosis and the first change cannot follow the event', () => {
  assert.equal(parseClock('01:60'), null);
  assert.equal(parseClock('00:00'), 0);
  assert.throws(() => materialize(row('Perlu ulang', undefined, { cause: '' })));
  assert.throws(() => materialize(row('Perlu ulang', undefined, { correction: ' ' })));
  assert.throws(() => materialize(row('Perlu ulang', undefined, { firstAt: '02:25' })));
  assert.throws(() => materialize(row('Perlu ulang', undefined, { follow: '2026-12-19' })));
  assert.equal(materialize(row('Mandiri')).grade, 'Mandiri');
});
test('Ignore unknowns and archives in denominator, merge equivalent topics, exclude other weeks', () => {
  const rows = [
    row('Dengan arahan'),
    row('Perlu ulang', '2026-12-27', { topic: ' lock  area ' }),
    row('Mandiri', '2026-12-14'),
    row('Perlu ulang', '2026-12-28'),
    row('Perlu ulang', undefined, { archived: true }),
    row('Bukti kurang'),
  ];
  const groups = comparison(rows, '2026-12-21');
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].now, { independent: 0, repeat: 1, guided: 1, unknown: 1, assessed: 2 });
  assert.equal(groups[0].prior.assessed, 1);
  assert.equal(countGrades([]).assessed, 0);
});
test('Latest conclusive test controls follow-up, original case stays available', () => {
  const base = row('Perlu ulang'),
    tryRow = (grade, d, props = {}) => row(grade, d, { id: d, parentId: base.id, ...props });
  const rows = [base, tryRow('Mandiri', '2026-12-22'), tryRow('Bukti kurang', '2026-12-23')];
  assert.equal(progress(rows, base), 'Lulus uji');
  rows.push(tryRow('Perlu ulang', '2026-12-24'));
  assert.equal(progress(rows, base), 'Ulang lagi');
  rows.push(tryRow('Mandiri', '2026-12-25', { archived: true }));
  assert.equal(progress(rows, base), 'Ulang lagi');
  assert.equal(base.grade, 'Perlu ulang');
});
