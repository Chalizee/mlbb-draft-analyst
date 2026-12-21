import type { ScrimSession } from './scrimDatabase';
import type { Item } from './coaching';

export const CURRENT = 'mal-s7';
export const LEGACY = 'mal-s6';
export const seasons = [CURRENT, LEGACY] as const;
export type Season = (typeof seasons)[number];
export const seasonTitle = { [CURRENT]: 'MAL Season 7', [LEGACY]: 'MAL Season 6' };

// Untagged IndexedDB entries predate seasons. Never infer from an editable game date.
export function seasonOf(record: { season?: Season }): Season {
  return record.season ?? LEGACY;
}

export function seasonFromSearch(search: string): Season {
  return new URLSearchParams(search).get('season') === LEGACY ? LEGACY : CURRENT;
}

export function workspacePath(path: '/staff' | '/scrims', season: Season) {
  return path + (season === CURRENT ? '' : '?season=' + season);
}

export function sessionTotals(sessions: ScrimSession[]) {
  const totals = {
    [CURRENT]: { sessions: 0, games: 0 },
    [LEGACY]: { sessions: 0, games: 0 },
  };
  for (const s of sessions) {
    const row = totals[seasonOf(s)];
    row.sessions++;
    row.games += s.games.length;
  }
  return totals;
}

export function seasonForGame(sessions: ScrimSession[], game: string, fallback: Season) {
  const source = game && sessions.find((s) => s.games.some((g) => g.id === game));
  return source ? seasonOf(source) : fallback;
}

export function staffItemForSeason(item: Item, season: Season): Item {
  if (item.revision && seasonOf(item) !== season)
    throw Error('Catatan berasal dari musim lain.');
  // A plan is keyed by week. Both seasons can have a plan for the same Monday.
  // Existing reviews use unique session/game/event IDs for timeline linking.
  const id = item.kind === 'plan' && !item.revision
    ? 'plan:' + season + ':' + item.week
    : item.id;
  return { ...item, season, id };
}

export function playerKeyForSeason(key: string, season: Season) {
  return season === LEGACY ? key : season + ':' + key;
}

export function pendingForSeason(local: ScrimSession[], cloud: ScrimSession[], season: Season) {
  const online = new Map(cloud.map((s) => [s.id, s]));
  return local.filter((s) => {
    if (seasonOf(s) !== season) return false;
    const saved = online.get(s.id);
    // A stale local copy must never replace an archived game or switch its season.
    return !saved || (season === CURRENT && seasonOf(saved) === season && s.updatedAt > saved.updatedAt);
  });
}
