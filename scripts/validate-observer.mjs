// Local regression tests: node --experimental-strip-types --test scripts/validate-observer.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeTimeline, ourHits, previewSlots, readExport } from '../src/components/scrims/observerEvents.ts';
import { ObserverReader, sensor } from '../src/components/scrims/observerReader.js';

function game() {
  return {
    side: 'Blue', teamKills: 3, enemyKills: 1,
    players: ['a','b','c','d','e'].map((id, i) => ({ id, deaths: i, playerName: '' })),
    liveEvents: [{ id: 'manual', type: 'player_death', playerId: 'b', elapsedSeconds: 51 }],
    liveNotes: [{ id: 'keep' }],
  };
}
const ids = ['b', 'e', 'd', 'a', 'c'];
const time = '2000-01-01T00:00:00Z';
const events = [
  { type: 'death', side: 'Blue', hudSlot: 1, elapsedSeconds: 50 },
  { type: 'death', side: 'Red', hudSlot: 3, elapsedSeconds: 101 },
  { type: 'death', side: 'Blue', hudSlot: 2, elapsedSeconds: 101 },
  { type: 'death', side: 'Blue', hudSlot: 4, elapsedSeconds: 101 },
];
const encode = rows => JSON.stringify({schema: 'chalize.observer.v1', events: rows});

test('live HUD indices and imported slots agree, including simultaneous deaths', () => {
  const live = events.map(e => ({
    slot: e.hudSlot - 1 + (e.side === 'Red' ? 5 : 0), elapsedSeconds: e.elapsedSeconds, check: false,
  }));
  for (const side of ['Red','Blue']) {
    const parsed = readExport(encode(events), side);
    assert.deepEqual(ourHits(live, side), parsed.map(e => ({
      slot: e.slot, elapsedSeconds: e.elapsedSeconds, check: e.check,
    })));
  }
});

test('preserves counters and notes and ignores duplicate deaths for the same player only', () => {
  let n = 0;
  const nextId = () => String(++n);
  const g = game();
  const copy = structuredClone(g);
  const parsed = readExport(encode(events), g.side);
  const next = mergeTimeline(g, ids, parsed, nextId, time);
  assert.deepEqual(g, copy);
  assert.deepEqual({ ...next, liveEvents: g.liveEvents }, copy);
  const added = next.liveEvents.slice(1);
  assert.deepEqual(added.map(e => e.playerId), ['e', 'a']);
  assert.ok(added.every(e => e.timelineOnly === true && e.elapsedSeconds === 101));
  assert.equal(mergeTimeline(next, ids, parsed, nextId, time), next);
  assert.equal(mergeTimeline(g, ids, parsed.map(e => ({...e,skip:true})), nextId, time), g);
  assert.throws(() => mergeTimeline(g, Array(5).fill('a'), parsed, nextId, time));
});

test('invalid input never produces partial results', () => {
  for (const bad of [{hudSlot:0}, {hudSlot:6}, {side:'Other'}, {elapsedSeconds:-1},
    {elapsedSeconds:1.1}, {type:'tower'}]) {
    assert.throws(() => readExport(encode([...events, {...events[0], ...bad}]), 'Blue'));
  }
  assert.throws(() => readExport('{"events":[]}', 'Blue'));
});

test('standalone roster follows HUD slots, includes zero-death slots and preserves manual edits', () => {
  const g = game();
  g.players[1].playerName = 'Manual';
  const text = JSON.stringify({schema: 'chalize.observer.v1', events,
    roster: [
      {side:'Red',hudSlot:1,playerName:'Other side'},
      {side:'Blue',hudSlot:2,playerName:'Previous'},
      {side:'Blue',hudSlot:5,playerName:'Slot five'},
    ]});
  const players = previewSlots(text, g, readExport(text, g.side));
  assert.deepEqual(players.map(p=>p.playerName), ['', 'Manual', '', '', 'Slot five']);
});

test('blank frames never count, and unsupported aspect ratios stop the sensor', () => {
  const reader = new ObserverReader();
  const pixels = new Uint8ClampedArray(256 * 514 * 4);
  for (let i = 0; i < 20; i++) assert.deepEqual(reader.sample(pixels, i / 4), []);
  assert.equal(reader.clock, null);
  const old = globalThis.document;
  try {
    globalThis.document = { createElement: () => ({getContext: () => ({})}) };
    assert.throws(sensor({ videoWidth: 1280, videoHeight: 960 }), /16:9/);
  } finally {
    if (!old) delete globalThis.document;
    else globalThis.document = old;
  }
});

import { ObjectiveTracker } from '../src/components/scrims/observerObjectives.js';
const objective = (type, side, elapsedSeconds) => ({type, side, elapsedSeconds});
const objFile = events => JSON.stringify({schema:'chalize.observer.v2',events});
const review = [objective('turtle','Red',140), objective('tower','Blue',184),
  objective('tower','Blue',185), objective('turtle','Blue',294), objective('lord','Blue',610)];
const update = (game, rows) => {
  let n = game.liveEvents.length;
  return mergeTimeline(game, [], rows, () => String(++n), time);
};

test('objective flags accept both sides while death rows follow the selected roster', () => {
  for (const side of ['Red', 'Blue']) {
    const got = readExport(objFile([...review,...events]),side);
    const live = [...events.map(e => ({slot: e.hudSlot - 1 + (e.side === 'Red' ? 5 : 0),
      elapsedSeconds:e.elapsedSeconds, check:false})), ...review.map(e => ({...e,check:false}))];
    assert.deepEqual(ourHits(live,side).map(h=>('slot' in h?{...h,sourceName:undefined}:h)),got);
    assert.equal(got.filter(h=>'type' in h).length,5);
  }
  for (const bad of [{type:'kill'}, {type:'__proto__'}, {side:null}, {elapsedSeconds:6000}])
    assert.throws(()=>readExport(objFile([...review,{...review[0],...bad}]),'Blue'));
});

test('counts confirmed objectives, preserves rapid towers, re-imports and red perspective', () => {
  const g={...game(),side:'Red'};
  const next = update(g,review.slice().reverse());
  assert.equal(next.firstTurtle,'Us');
  assert.equal(next.turtlesFor,1);
  assert.equal(next.turtlesAgainst,1);
  assert.equal(next.towersAgainst,2);
  assert.equal(next.firstLord,'Opponent');
  assert.equal(next.lordsAgainst,1);
  assert.equal(update(next,review),next);
  assert.equal(next.teamKills,g.teamKills);
  assert.equal(next.enemyKills,g.enemyKills);
  assert.deepEqual(next.players,g.players);
  const earlier = update(next,[objective('turtle','Blue',135)]);
  assert.equal(earlier.firstTurtle,'Opponent');
  assert.equal(next.firstTurtle,'Us');
  assert.equal(update(next,[{...review[0],elapsedSeconds:141}]),next);
});

test('objective totals already entered manually are never double-counted', () => {
  const g = {...game(),turtlesFor:2,turtlesAgainst:1,firstTurtle:'Us',towersFor:4};
  const next = update(g,review.slice(0,4));
  assert.deepEqual({...next,liveEvents:g.liveEvents},g);
  assert.ok(next.liveEvents.slice(1).every(e=>e.timelineOnly));
  assert.equal(update(next,review.slice(0,4)),next);
});

test('blocks conflict, invalid type and impossible totals atomically', () => {
  const g = game();
  const copy = structuredClone(g);
  assert.throws(()=>update(g,[...review,objective('turtle','Blue',139)]), /Side/);
  assert.throws(()=>update(g,[...review,objective('turtle','Blue',410),objective('turtle','Red',520)]),/3 Turtle/);
  assert.throws(()=>update(g,Array.from({length:10},(_,i)=>objective('tower','Blue',i*10))),/9 turret/);
  assert.throws(()=>update(g,[...review,objective('foo','Red',700)]));
  assert.deepEqual(g,copy);
});

test('counters debounce, establish a midgame baseline and do not extrapolate from a jump', () => {
  const reader = new ObjectiveTracker([]);
  const frames = (values,s) => [0,.25,.5].flatMap(d=>reader.update(values,null,s,s+d));
  assert.deepEqual(frames([0,2,1,0],307),[]);
  assert.deepEqual(reader.update([0,5,1,0],null,308,308),[]);
  assert.deepEqual(frames([0,2,1,0],309),[]);
  const towers=frames([0,3,2,0],310);
  assert.deepEqual(towers.map(x=>[x.side,x.type,x.elapsedSeconds,x.check]),
    [['Blue','tower',310,false],['Red','tower',310,false]]);
  const jump=frames([0,5,2,0],317);
  assert.equal(jump.length,1);
  assert.ok(jump[0].check);
  assert.equal(reader.missing,1);
  assert.deepEqual(frames([0,5,2,0],318),[]);
  assert.deepEqual(frames([0,4,1,0],319),[]);
});

test('a Turtle banner must persist and should only count once', () => {
  const reader=new ObjectiveTracker([]);
  const hit=(side,t)=>reader.update([null,null,null,null],side,Math.floor(t),t);
  assert.deepEqual(hit('Red',120),[]);
  assert.deepEqual(hit(null,120.25),[]);
  assert.deepEqual(hit('Blue',124),[]);
  assert.deepEqual(hit('Blue',124.25),[{...objective('turtle','Blue',124),check:false,videoSeconds:124}]);
  assert.deepEqual(hit('Blue',124.75),[]);
  assert.deepEqual(hit('Red',250),[]);
  assert.equal(hit('Red',250.5)[0].side,'Red');
});
