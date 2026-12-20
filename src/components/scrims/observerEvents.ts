import type { ScrimGame, ScrimLiveEvent, ScrimSide } from '@/lib/scrimDatabase';
import type { Hit, DeathHit, ObjectiveHit } from './observerReader';

type Objective = ObjectiveHit['type'];
type DeathRow = Pick<DeathHit, 'slot'> & { sourceName?: string };
export type Candidate = (DeathRow | Pick<ObjectiveHit, 'type' | 'side'>) & {
  elapsedSeconds: number;
  check: boolean;
  skip?: boolean;
};

export const objectiveLabels = { turtle: 'Turtle', lord: 'Lord', tower: 'Turret' } as const;
const sides = ['Blue', 'Red'];
const validTime = (s: number) => Number.isInteger(s) && s >= 0 && s <= 5999;

export function ourHits(hits: Hit[], side: ScrimSide): Candidate[] {
  const offset = side === 'Blue' ? 0 : 5;
  const rows: Candidate[] = [];
  for (const h of hits) {
    const timing = { elapsedSeconds: h.elapsedSeconds, check: h.check };
    if (!('slot' in h)) rows.push({ type: h.type, side: h.side, ...timing });
    else if (h.slot >= offset && h.slot < offset + 5) rows.push({ slot: h.slot - offset, ...timing });
  }
  return rows;
}

export function readExport(text: string, side: ScrimSide): Candidate[] {
  const data = JSON.parse(text);
  if (!['chalize.observer.v1', 'chalize.observer.v2'].includes(data?.schema) ||
      !Array.isArray(data.events) || data.events.length > 500) {
    throw new Error('Pilih file JSON dari Chalize Auto Tracking.');
  }
  const result: Candidate[] = [];
  for (const e of data.events) {
    if (!sides.includes(e?.side) || !validTime(e.elapsedSeconds)) {
      throw new Error('Side atau waktu tidak valid. Periksa file asli.');
    }
    const timing = { elapsedSeconds: e.elapsedSeconds, check: e.review === 'check' };
    if (data.schema === 'chalize.observer.v2' && typeof e.type === 'string' &&
        Object.hasOwn(objectiveLabels, e.type)) {
      result.push({ type: e.type, side: e.side, ...timing });
      continue;
    }
    if (e.type !== 'death' || !Number.isInteger(e.hudSlot) || e.hudSlot < 1 || e.hudSlot > 5) {
      throw new Error('Jenis momen atau slot pemain tidak valid.');
    }
    if (e.side === side) result.push({
      ...timing, slot: e.hudSlot - 1,
      sourceName: typeof e.playerName === 'string' ? e.playerName.slice(0, 48) : undefined,
    });
  }
  return result.sort((a,b) => a.elapsedSeconds - b.elapsedSeconds);
}

// Only the isolated demo can prefill names. Team workspaces require explicit roster mapping.
export function previewSlots(text: string, game: ScrimGame, entries: Candidate[]) {
  const roster = JSON.parse(text)?.roster;
  const fromFile = new Map<number, string>();
  for (const item of Array.isArray(roster) ? roster : []) {
    if (item?.side !== game.side || !Number.isInteger(item.hudSlot) ||
        item.hudSlot < 1 || item.hudSlot > 5 || typeof item.playerName !== 'string') continue;
    fromFile.set(item.hudSlot - 1, item.playerName.trim().slice(0, 40));
  }
  return game.players.map((p, i) => {
    if (p.playerName.trim()) return p;
    const row = entries.find(r => 'slot' in r && r.slot === i && r.sourceName);
    const name = fromFile.get(i) || (row && 'slot' in row && row.sourceName?.trim().slice(0, 40));
    return name ? { ...p, playerName: name } : p;
  });
}

const totals = {
  turtle: ['turtlesFor', 'turtlesAgainst'],
  lord: ['lordsFor', 'lordsAgainst'],
  tower: ['towersFor', 'towersAgainst'],
} as const;

export function canCount(game: ScrimGame, type: Objective) {
  // Unmatched manual totals are authoritative. Only add timestamps in this case.
  const prior = (game.liveEvents ?? []).filter(e => e.type === type && !e.timelineOnly);
  const [ours, theirs] = totals[type];
  if ((game[ours] ?? 0) !== prior.filter(e => e.owner === 'Us').length ||
      (game[theirs] ?? 0) !== prior.filter(e => e.owner === 'Opponent').length) return false;
  if (type === 'tower') return true;
  const key = type === 'lord' ? 'firstLord' : 'firstTurtle';
  return (game[key] ?? 'None') === (prior.sort(byTime)[0]?.owner ?? 'None');
}

function byTime(a: {elapsedSeconds: number}, b: {elapsedSeconds: number}) {
  return a.elapsedSeconds - b.elapsedSeconds;
}

// Pure merge. A failed review cannot leave a partially updated score or roster.
export function mergeTimeline(game: ScrimGame, slots: string[], rows: Candidate[],
  id: () => string, createdAt: string): ScrimGame {
  const players = slots.map(s => game.players.find(p => p.id === s));
  const selected = rows.filter(e => !e.skip).sort(byTime);
  if (selected.some(e => 'slot' in e) &&
      (slots.length !== 5 || new Set(slots).size !== 5 || players.some(p => !p))) {
    throw new Error('Cocokkan tiap slot dengan pemain yang berbeda.');
  }
  const existing = game.liveEvents ?? [];
  const events = [...existing];
  const next = { ...game, liveEvents: events };
  const matched = new Set<string>();
  for (const row of selected) {
    const elapsedSeconds = row.elapsedSeconds;
    if (!validTime(elapsedSeconds)) throw new Error('Waktu tidak valid.');
    const close = (e: ScrimLiveEvent) => Math.abs(e.elapsedSeconds - elapsedSeconds) <= 2;
    if ('slot' in row) {
      const p = players[row.slot];
      if (!p) throw new Error('Slot pemain tidak valid.');
      if (events.some(e => e.type === 'player_death' && e.playerId === p.id && close(e))) continue;
      events.push({
        id: id(), type: 'player_death', owner: 'Opponent', timelineOnly: true,
        playerId: p.id, playerName: p.playerName, role: p.role, hero: p.hero,
        elapsedSeconds, createdAt,
      });
      continue;
    }
    const type = row.type;
    if (!Object.hasOwn(totals, type) || !sides.includes(row.side)) throw new Error('Objektif tidak valid.');
    const owner = row.side === game.side ? 'Us' : 'Opponent';
    const sameType = events.filter(e => e.type === type);
    if (type === 'tower') {
      // Two turrets really can fall in one second. Match prior events one-to-one.
      const match = existing.find(e => e.type === type && e.owner === owner && !matched.has(e.id) && close(e));
      if (match) { matched.add(match.id); continue; }
      if (sameType.filter(e => e.owner === owner).length >= 9)
        throw new Error('Maksimal 9 turret per tim. Periksa momen yang dicentang.');
    } else {
      const match = sameType.find(close);
      if (match?.owner === owner) continue;
      if (match) throw new Error('Side objektif berbeda pada waktu yang sama. Periksa timeline.');
      if (type === 'turtle' && sameType.length >= 3)
        throw new Error('Maksimal 3 Turtle per game. Periksa momen yang dicentang.');
    }
    const timelineOnly = !canCount(game, type);
    events.push({ id: id(), type, owner, elapsedSeconds, createdAt, timelineOnly });
    if (!timelineOnly) {
      const key = totals[type][owner === 'Us' ? 0 : 1];
      next[key] = (next[key] ?? 0) + 1;
      if (type !== 'tower') {
        const first = type === 'lord' ? 'firstLord' : 'firstTurtle';
        next[first] = events.filter(e => e.type === type && !e.timelineOnly).sort(byTime)[0].owner!;
      }
    }
  }
  return events.length > existing.length ? next : game;
}
