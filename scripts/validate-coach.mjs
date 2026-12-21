import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseYouTube, videoUrl, videoCue, videoClock, parseVideoTime, setVideo, checkAnchors } from '../src/lib/coachVideo.ts';
import { correctionCases, learningRows, recommend, referenceDate } from '../src/lib/coachInsights.ts';
import { newPlan } from '../src/lib/coaching.ts';
import { staffItemForSeason } from '../src/lib/seasons.ts';

const id = 'UnitTest_01';
const src = { videoId: id, gameId: 'one', anchors: [
  { game: 0, video: 3600 }, { game: 500, video: 4200 }, { game: 750, video: 4500 },
] };
const day = '2026-11-23';
function review(id, date = day, extra = {}) {
  return { id, who: 'Alpha', topic: 'Reset', grade:'Perlu ulang', createdAt: date,
    correction: 'Call keluar', moment: {date, sec:420, gameId: id}, ...extra };
}
const attempt = (id, date, grade, parentId = 'a', extra = {}) => review(id,date,{grade,parentId,...extra});

test('video IDs, channel formats, timestamp units and tracking parameters', () => {
  const expected = { videoId: id, at: 3690 };
  for (const url of ['https://youtu.be/' + id + '?si=unused&t=1h1m30s',
    'https://youtube.com/live/' + id + '?feature=share&t=3690',
    'https://www.youtube.com/watch?v=' + id + '&t=3690s',
    'https://m.youtube.com/watch?v=' + id + '#t=61m30s',
    'https://www.youtube.com/embed/' + id + '?start=3690']) {
    assert.deepEqual(parseYouTube(url), expected);
  }
  assert.equal(parseYouTube('https://youtube.com/live/' + id).at,null);
  assert.equal(videoUrl(id,0),'https://www.youtube.com/watch?v=' + id + '&t=0s');
  assert.equal(parseVideoTime('01:01:30'),3690);
  assert.equal(parseVideoTime('61:30'),3690);
  assert.equal(videoClock(3690),'01:01:30');
  for (const t of ['','-01:00','00:60','3:2','1:65:23']) assert.equal(parseVideoTime(t),null);
});

test('invalid providers and unsafe links are never opened', () => {
  for (const url of ['https://youtube.com.example.test/live/' + id, 'https://youtu.be/bad',
    'https://example.test/?v=' + id, 'https://youtube.com@evil.test/watch?v=' + id,
    'javascript:alert(1)','http://youtu.be/' + id, 'https://youtu.be/' + id + '/extra']) {
    assert.equal(parseYouTube(url), null);
  }
  assert.equal(videoCue(undefined,100), null);
  assert.equal(videoCue({...src, videoId:'unexpected&id'},10),null);
});

test('VOD start never goes into another game, pause anchors only affect later times', () => {
  assert.equal(videoCue(src, 12 - 30).at,3600);
  assert.equal(videoCue(src, 529 - 30).at,4099);
  assert.equal(videoCue(src, 530 - 30).at,4200);
  assert.equal(videoCue(src, 800 - 30).at,4520);
  assert.match(videoCue(src,770).href,/&t=4520s$/);
  assert(checkAnchors([{game:1,video:0}]));
  assert(checkAnchors([{game:0,video:0},{game:0,video:60}]));
  assert(checkAnchors([{game:0,video:300},{game:20,video:319}]));
});

test('session recording lives only in the staff brief, save and unlink are scoped by game', () => {
  const s = {id:'S',season:'mal-s6',games:[{id:'one'},{id:'two'}]};
  const raw = JSON.stringify(s);
  const a = setVideo(s,'one',src);
  const b = setVideo(s,'two',{...src,gameId:'two',anchors:[{game:0,video:6000}]},{...a,revision:2});
  assert.equal(b.revision,2);
  assert.equal(b.recording.games.length,2);
  assert.equal(a.recording.games.length,1);
  assert.equal(setVideo(s,'one',null,b).recording.games[0].gameId,'two');
  assert.throws(() => setVideo({...s,id:'other'},'one',src,b));
  assert.throws(() => staffItemForSeason(b,'mal-s7'));
  assert.equal(JSON.stringify(s),raw);
});

test('no score for unconfirmed cases, unknown grades, future rows or orphaned retests', () => {
  const rows = [review('a'), review('trade', day, {autoDecision:'trade'}),
    review('ignore', day,{autoDecision:'ignore'}), review('later','2027-01-04'),
    review('archived',day,{archived:true}),attempt('x',day,'Bukti kurang'),
    attempt('y',day,'Mandiri','archived'),attempt('z',day,'Mandiri','a',{archived:true})];
  const cases = correctionCases(rows,day);
  assert.equal(cases.length,1);
  const [player] = learningRows(cases);
  assert.equal(player.assessed,0);
  assert.equal(player.days,null);
  assert.equal(player.open.length,1);
});

test('first independent response, repeat failure, unavailable evidence, and sample period', () => {
  const rows = [review('a'),attempt('1','2026-11-24','Dengan arahan'),attempt('2','2026-11-25','Bukti kurang'),
    attempt('3','2026-11-26','Mandiri'),attempt('4','2026-11-27','Perlu ulang')];
  const cases = correctionCases(rows.reverse(),'2026-11-30');
  const [x] = learningRows(cases);
  assert.deepEqual([x.assessed,x.passed,x.days,x.attempts,x.open.length],[3,1,3,2,1]);
  const [y] = learningRows(cases,'2026-11-26');
  assert.deepEqual([y.assessed,y.passed,y.days,y.attempts],[2,1,3,2]);
  assert.equal(learningRows(cases,'2026-11-27')[0].days,null);
  assert.equal(learningRows(cases,'2026-11-28').length,0);
});

test('count distinct games by topic, normalize player names, keep role and team separate', () => {
  const rows = [review('a'),review('b',day,{who:' alpha ',topic:'Reset '}),
    review('c',day,{who:'TEAM'}),review('d',day,{who:'Gold'}),
    review('e',day,{moment:{date:day,gameId:'a'}}),review('f',day,{topic:'Draft'})];
  const cases=correctionCases(rows,day);
  const result=learningRows(cases);
  assert.equal(result.length,3);
  assert.equal(result[0].repeats,1);
  assert.equal(result.filter((x)=>x.group).length,2);
  assert.equal(learningRows(cases,'','draft')[0].repeats,0);
});

test('median excludes unfinished corrections and includes same-day passes', () => {
  const rows=[review('a'),review('b'),review('c'),attempt('x',day,'Mandiri'),
    attempt('y','2026-11-24','Dengan arahan','b'),attempt('z','2026-11-26','Mandiri','b')];
  const [x]=learningRows(correctionCases(rows,'2026-11-30'));
  assert.deepEqual([x.days,x.attempts,x.reached,x.open.length],[1.5,1.5,2,1]);
});

test('recommendation respects the saved plan even when a different topic is due', () => {
  const plan={...newPlan(day),topic:'Lock Area',target:'Test plan'};
  const rows=[review('a'),review('b'),review('c',day,{topic:'Draft',follow:day})];
  const cases=correctionCases(rows,day);
  assert.equal(recommend(cases,undefined,day).topic,'Draft');
  assert.equal(recommend(cases,plan,day).topic,'Lock Area');
  plan.routine.forEach((d)=>{d.level=4});
  assert(!recommend(cases,plan,day).drill.includes('L4'));
  assert(recommend(cases,plan,'2026-11-24').drill.includes('L4'));
  assert.equal(recommend([],undefined,day).action,'start');
  const passed=correctionCases([review('a'),attempt('x',day,'Mandiri')],day);
  assert.equal(recommend(passed,undefined,day).action,'test');
});

test('archive period follows the most recent dated evidence, active season follows MYT', () => {
  const sessions=[{date:day}];
  assert.equal(referenceDate(true,'2026-12-21',sessions,[]),'2026-12-21');
  assert.equal(referenceDate(false,'2026-12-21',sessions,[]),day);
  assert.equal(referenceDate(false,'2026-12-21',sessions,[review('x','2026-12-02')]),'2026-12-02');
});
