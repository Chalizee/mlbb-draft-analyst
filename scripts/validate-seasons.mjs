import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURRENT, LEGACY, pendingForSeason, playerKeyForSeason, seasonForGame, seasonFromSearch,
  seasonOf, sessionTotals, staffItemForSeason, workspacePath,
} from '../src/lib/seasons.ts';

const archive = { id: 'old', status: 'Draft', games: [{ id: 'g1' }, { id: 'g2' }], updatedAt: '2026-10-01' };
const current = { id: 'new', season: CURRENT, games: [{ id: 'g3' }], updatedAt: '2026-12-01' };

test('Untagged games and unfinished drafts stay archived regardless of date', () => {
  assert.equal(seasonOf({ ...archive, date: '2030-01-01' }), LEGACY);
  assert.equal(seasonOf({ ...current, date: '2026-08-01' }), CURRENT);
  const old = Array.from({length: 46}, (_, i) => ({...archive, games: Array(i < 34 ? 4 : 3)}));
  assert.deepEqual(sessionTotals(old), {
    [LEGACY]: { sessions: 46, games: 172 }, [CURRENT]: { sessions: 0, games: 0 },
  });
  assert.equal(sessionTotals([...old, current])[CURRENT].games, 1);
});
test('Default navigation opens S7 and older review links find the original game', () => {
  assert.equal(seasonFromSearch(''), CURRENT);
  assert.equal(seasonFromSearch('?season=unknown'), CURRENT);
  assert.equal(workspacePath('/scrims', CURRENT), '/scrims');
  const link = new URL(workspacePath('/staff', LEGACY), 'https://example.test');
  assert.equal(seasonFromSearch(link.search), LEGACY);
  assert.equal(seasonForGame([current, archive], 'g2', CURRENT), LEGACY);
  assert.equal(seasonForGame([current, archive], 'g3', LEGACY), CURRENT);
});
test('An archive upload cannot overwrite an existing row even if local data is newer', () => {
  const local = [{...archive, updatedAt:'2027-01-01'}, {...current, updatedAt:'2027-01-01'}];
  assert.deepEqual(pendingForSeason(local, [archive], LEGACY), []);
  assert.deepEqual(pendingForSeason(local, [], LEGACY), local.slice(0,1));
  assert.deepEqual(pendingForSeason(local, [archive,current], CURRENT), local.slice(1));
  assert.deepEqual(pendingForSeason([{...local[0],season:CURRENT}], [archive], CURRENT), []);
  assert.deepEqual(pendingForSeason([archive,current], [archive,current], CURRENT), []);
});
test('Archive flags for individual roster members are separate for the same name', () => {
  assert.equal(playerKeyForSeason('demo', LEGACY), 'demo');
  assert.notEqual(playerKeyForSeason('demo', LEGACY), playerKeyForSeason('demo', CURRENT));
});
test('Weekly plans can coexist and an existing review keeps its game key and season', () => {
  const plan = { id: 'plan:2026-12-21', kind: 'plan', week: '2026-12-21', revision: 0 };
  assert.notEqual(staffItemForSeason(plan, CURRENT).id, staffItemForSeason(plan, LEGACY).id);
  const old = {...plan, revision:1};
  assert.equal(staffItemForSeason(old, LEGACY).id, old.id);
  assert.throws(() => staffItemForSeason(old, CURRENT), /musim lain/);
  const item = { id:'event:legacy:g2:1', kind:'review', revision: 0 };
  assert.deepEqual(staffItemForSeason(item, LEGACY), {...item, season:LEGACY});
  for (const kind of ['plan', 'brief', 'review']) {
    const saved = { ...staffItemForSeason({ ...plan, kind }, CURRENT), revision: 1 };
    assert.deepEqual(staffItemForSeason(saved, CURRENT), saved);
    assert.throws(() => staffItemForSeason(saved, LEGACY), /musim lain/);
  }
});
