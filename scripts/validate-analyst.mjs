import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  scanGame, scanSeason, classify, isTriage, analystDay, dailyReport,
} from '../src/lib/autoAnalyst.ts';
import { countGrades, materialize, momentsOf } from '../src/lib/coaching.ts';

const day = '2026-10-12';
const event = (type, elapsedSeconds, extra = {}) => ({
  id: type + elapsedSeconds, type, elapsedSeconds, ...extra,
});
const death = (t, role) => event('player_death', t, { role });
const their = (type, t) => event(type, t, { owner: 'Opponent' });
const our = (type, t) => event(type, t, { owner: 'Us' });
const game = (extra = {}) => ({
  id: 'game1', number: 1, durationMinutes: 16, teamKills: 5, enemyKills: 2, result: 'Loss',
  players: ['EXP', 'Mid', 'Roam', 'Gold', 'Jungle'].map((role, index) => ({
    role, id: 'p' + index, playerName: 'Test' + index, kills: 1, deaths: index < 2 ? 1 : 0,
  })),
  liveEvents: [death(120, 'EXP'), death(143, 'Mid'), their('tower', 155), their('turtle', 158)],
  ...extra,
});
const session = (extra = {}) => ({
  id: 's', games: [game()], opponent: 'Test Opponent', date: day, time: '17:00', status: 'Complete',
  ...extra,
});
const scan = (extra = {}) => scanGame(session(), game(extra));
const has = (g, type) => g.signals.some((m) => m.rule === type);

test('one ranked sequence, original order unchanged, trade visible, linked to actual first event', () => {
  const g = game();
  g.liveEvents = [...g.liveEvents.reverse(), our('our_kill', 128)];
  const before = JSON.stringify(g);
  const { signals } = scanGame(session(), g);
  assert.equal(signals.length, 1);
  const x = signals[0];
  assert.equal(x.rule, 'setup');
  assert.equal(x.from, 90);
  assert.equal(x.who, 'Team');
  assert.equal(x.moment.key, momentsOf(session(), g)[0].key);
  assert.match(x.evidence, /EXP.*kill tim.*Mid.*turret.*Turtle/);
  assert.equal(JSON.stringify(g), before);
});

test('chain 25s, setup 60s inclusive, start clamped at zero, death identity from row', () => {
  const a = scan({ liveEvents: [death(10, 'Gold'), death(35, 'Mid')] });
  assert.equal(a.signals[0].rule, 'chain');
  assert.equal(a.signals[0].from, 0);
  assert.equal(scan({ liveEvents: [death(10, 'Gold'), death(36, 'Mid')] }).signals.length, 0);
  const b = scan({ liveEvents: [death(43, 'Gold'), their('lord', 103)] });
  assert.equal(b.signals[0].who, 'Test3');
  assert.equal(scan({ liveEvents: [death(43, 'Gold'), their('lord', 104)] }).signals.length, 0);
});

test('no blank win, missing timeline is unknown and not zero, death-only observer has no kill warning', () => {
  const blank = game({ teamKills: 0, enemyKills: 0, players: [], liveEvents: [] });
  assert.equal(scanSeason([session({ games: [blank] })]).length, 0);
  const result = scan({ liveEvents: [] });
  assert.equal(result.finished, true);
  assert.equal(result.comparable, false);
  assert.deepEqual(result.warnings, []);
  assert.equal(scan().comparable, true);
  assert.deepEqual(scan().warnings, []);
  assert.equal(scan({players: []}).comparable, false);
  assert.equal(scan({liveEvents: [event('review_marker', 24)]}).warnings.length, 0);
});

test('only actual inconsistencies, with overrun tolerance and per-role attribution', () => {
  const alerts = scan({ liveEvents: [death(110, 'Mid'), their('lord', 976)], teamKills: 7 });
  assert.equal(alerts.warnings.length, 3);
  assert.match(alerts.warnings.join(' '), /Death di timeline 1 · hasil 5 pemain 2/);
  assert.equal(alerts.comparable, false);
  assert.equal(scan({liveEvents: [...game().liveEvents, their('lord', 975)]}).warnings.length, 0);
  assert.match(scan({liveEvents:[death(123, 'EXP'), death(150, 'EXP')]}).warnings[0], /EXP, Mid/);
  assert.match(scan({liveEvents:[death(-5, 'Mid')]}).warnings[0], /tidak valid/);
});

test('kill conversion requires coverage, observed time and complete kill counts', () => {
  const k = our('our_kill', 160);
  const line = [their('tower', 80), k, their('tower', 230)];
  assert(!has(scan({liveEvents: line}), 'convert'));
  assert(!has(scan({liveEvents: [k, death(260, 'Mid')], teamKills:1}), 'convert'));
  assert(!has(scan({liveEvents: [their('tower', 80), k], teamKills:1}), 'convert'));
  assert(!has(scan({liveEvents: [...line, our('turtle',205)], teamKills:1}), 'convert'));
  assert(has(scan({liveEvents: [...line, our('turtle',206)], teamKills:1}), 'convert'));
  assert(!has(scan({liveEvents: line, teamKills:1, towersFor:2}), 'convert'));
});

test('Lord push has a 90s observation window and needs a tower feed', () => {
  const line = [our('lord', 600), their('tower', 705)];
  assert(has(scan({liveEvents:line}), 'lord'));
  assert(!has(scan({liveEvents:[...line, our('tower', 690)]}), 'lord'));
  assert(!has(scan({liveEvents:[our('lord',600), their('lord',810)]}), 'lord'));
  assert(!has(scan({liveEvents:line,durationMinutes:11}), 'lord'));
});

test('gold reversal requires two real pairs and records an interval, not an invented event', () => {
  const row = {ourGold5:11200,enemyGold5:10100,enemyGold10:25000};
  assert(!has(scan(row), 'lead'));
  const x = scan({...row,ourGold10:23800}).signals.find((m) => m.rule === 'lead');
  assert.equal(x.from,300);
  assert.equal(x.moment.sec,600);
  assert.match(x.evidence,/\+1100.*-1200/);
  assert.equal(materialize(classify(x,'valid')).moment.source, 'Manual');
});

test('one click to tracker, trade/ignore/reopen excluded, no hidden writes or duplicate review', () => {
  const scans = scanSeason([session()]);
  const x = scans[0].signals[0];
  const trade = {...classify(x,'trade'),revision:1,season:'mal-s7'};
  const ignored = classify(x,'ignore',trade);
  const open = classify(x,'pending',ignored);
  const valid = materialize(classify(x,'valid',open));
  assert.deepEqual([trade,ignored,open,valid].map(isTriage),[true,true,true,false]);
  assert.equal(valid.revision,1);
  assert.equal(valid.season,'mal-s7');
  assert.equal(countGrades([valid]).repeat,1);
  assert.equal(valid.firstAt,'');
  assert.equal(analystDay(scans, day, [trade]).queue[0].pending,false);
  assert.equal(analystDay(scans, day, [open]).queue[0].pending,true);
  const manual = {...valid, id:x.related[1], autoDecision:undefined};
  assert.equal(analystDay(scans, day, [manual]).queue[0].record.id,manual.id);
  assert.throws(()=>classify(x,'trade',manual));
  assert.throws(()=>classify(x,'ignore',{...valid,archived:true}));
});

test('daily audience boundaries, draft and future excluded, repeated pattern across scrims', () => {
  const block = (id,date,status='Complete')=>session({id,date,status,opponent:'Block'+id,games:[game({id:'game'+id})]});
  const scans = scanSeason([block('A',day),block('B',day),block('Draft',day,'Draft'),
    block('Past','2026-10-08'),block('Future','2026-10-13'),block('Older','2026-09-30')]);
  const rows = scans.map((x)=>({...classify(x.signals[0],'valid'),cause:'PRIVATE CAUSE',evidence:'PRIVATE NOTES'}));
  const data = analystDay(scans,day,rows);
  assert.equal(data.finished.length,2);
  assert.equal(data.results.length,2);
  assert.match(data.trend,/2\/2.*1\/1/);
  const report = (a)=>dailyReport(data,a,'Test season');
  assert.match(report('Head Coach'),/2 sesi.*2 game.*2L/);
  assert.match(report('Head Coach'),/Objective Setup berulang di 2 game/);
  assert.match(report('Players'),/mid prio/);
  assert.doesNotMatch(report('Players'),/PRIVATE|Block|Test1/);
  assert.doesNotMatch(report('Management'),/PRIVATE|Block|Test1|mid prio|Objective Setup/);
  assert.doesNotMatch(report('Head Coach'),/BlockDraft|BlockFuture|BlockPast/);
  assert.equal(dailyReport(analystDay(scans,'2026-09-01',[]),'Management','Test season'),'');
  const ungraded = analystDay(scans,day,[]);
  assert.doesNotMatch(dailyReport(ungraded,'Players','Test season'),/mid prio|death|05:/);
});

test('recurring patterns count other games once, exclude trade, unreliable games and future data', () => {
  const scans = scanSeason([session(), ...['A','B','C','D'].map((id) => session({
    id,date:id==='D'?'2026-10-14':'2026-10-10',games:[game({id,durationMinutes:id==='C'?1:16})],
  }))]);
  const prior = scans.find((x) => x.game.id === 'B');
  assert.match(analystDay(scans,day,[]).queue[0].pattern,/2 dari 2/);
  assert.equal(analystDay(scans,day,[classify(prior.signals[0],'trade')]).queue[0].pattern,'');
});
