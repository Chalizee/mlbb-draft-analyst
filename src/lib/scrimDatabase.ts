'use client';

import Dexie, { type EntityTable } from 'dexie';
import { CURRENT, LEGACY, pendingForSeason, seasonOf, type Season } from './seasons';
import { createClient as createSupabaseClient } from '@/lib/supabase/client';
import {
  isPrivateWorkspaceEnabled,
  isSupabaseConfigured,
} from '@/lib/supabase/config';

export const SCRIM_ROLES = ['EXP', 'Jungle', 'Mid', 'Gold', 'Roam'] as const;

export type ScrimRole = (typeof SCRIM_ROLES)[number];
export type ScrimSide = 'Blue' | 'Red';
export type ScrimResult = 'Win' | 'Loss';
export type ScrimStatus = 'Draft' | 'Complete' | 'Reviewed' | 'Shared';
export type ObjectiveOwner = 'Us' | 'Opponent' | 'None';
export type WorkspaceRole = 'owner' | 'editor' | 'viewer';
export type ScrimCaptureSource = 'Manual' | 'Live' | 'Screenshot';
export type ScrimDataCompleteness = 'Legacy' | 'Team only' | 'Full tracking';
export type ScrimLiveEventType =
  | 'player_death'
  | 'our_kill'
  | 'turtle'
  | 'lord'
  | 'tower'
  | 'review_marker';
export type ScrimLiveNoteCategory =
  | 'Review'
  | 'Draft'
  | 'Rotation'
  | 'Objective'
  | 'Teamfight'
  | 'Mistake'
  | 'Good Play';

export interface ScrimAccess {
  mode: 'local' | 'cloud' | 'blocked';
  workspaceId: string | null;
  workspaceName: string;
  userId: string | null;
  email: string;
  role: WorkspaceRole | null;
  canEdit: boolean;
  accessError?: string;
}

export interface ScrimPlayerGame {
  id: string;
  playerName: string;
  role: ScrimRole;
  hero: string;
  kills: number;
  deaths: number;
  assists: number;
  gold: number;
  damageDealt: number;
  damageTaken: number;
  turretDamage: number;
  teamfightParticipation?: number | null;
  notes: string;
}

export interface ScrimOpponentPlayerGame {
  id: string;
  playerName: string;
  role?: ScrimRole | null;
  hero: string;
  kills: number | null;
  deaths: number | null;
  assists: number | null;
  gold: number | null;
  damageDealt: number | null;
  damageTaken: number | null;
  turretDamage: number | null;
  teamfightParticipation?: number | null;
  notes: string;
}

export interface ScrimImportMeta {
  source: ScrimCaptureSource;
  importedAt?: string;
  battleId?: string;
  dataScreenshotName?: string;
  overviewScreenshotName?: string;
  ourStatsComplete?: boolean;
  opponentStatsComplete?: boolean;
  verified?: boolean;
}

export interface ScrimLiveNote {
  id: string;
  elapsedSeconds: number;
  category: ScrimLiveNoteCategory;
  text: string;
  createdAt: string;
}

export interface ScrimLiveClock {
  elapsedSeconds: number;
  startedAt: string | null;
}

export interface ScrimLiveEvent {
  /** Undo removes only the timestamp when results or manual totals own the count. */
  timelineOnly?: boolean;
  id: string;
  type: ScrimLiveEventType;
  elapsedSeconds: number;
  createdAt: string;
  owner?: Exclude<ObjectiveOwner, 'None'>;
  playerId?: string;
  playerName?: string;
  role?: ScrimRole;
  hero?: string;
  noteId?: string;
}

export interface ScrimGame {
  id: string;
  number: number;
  side: ScrimSide;
  result: ScrimResult;
  durationMinutes: number;
  teamKills: number;
  enemyKills: number;
  turtlesFor: number;
  turtlesAgainst: number;
  lordsFor: number;
  lordsAgainst: number;
  towersFor: number;
  towersAgainst: number;
  firstTurtle: ObjectiveOwner;
  firstLord: ObjectiveOwner;
  ourGold5: number;
  enemyGold5: number;
  ourGold10: number;
  enemyGold10: number;
  ourGold15: number;
  enemyGold15: number;
  goldDiff5: number;
  goldDiff10: number;
  goldDiff15: number;
  ourPicks: string[];
  enemyPicks: string[];
  ourBans: string[];
  enemyBans: string[];
  players: ScrimPlayerGame[];
  opponentPlayers?: ScrimOpponentPlayerGame[];
  importMeta?: ScrimImportMeta;
  liveClock?: ScrimLiveClock;
  liveNotes?: ScrimLiveNote[];
  liveEvents?: ScrimLiveEvent[];
  notes: string;
}

export interface ScrimSession {
  id: string;
  season?: Season;
  opponent: string;
  date: string;
  time: string;
  patch: string;
  roster: string;
  focus: string;
  status: ScrimStatus;
  games: ScrimGame[];
  sessionNotes: string;
  createdAt: string;
  updatedAt: string;
}

class ScrimTrackerDatabase extends Dexie {
  sessions!: EntityTable<ScrimSession, 'id'>;

  constructor() {
    super('ChalizeScrimTracker');
    this.version(1).stores({
      sessions: 'id, opponent, date, status, updatedAt',
    });
  }
}

let database: ScrimTrackerDatabase | null = null;
let localSaveQueue: Promise<void> = Promise.resolve();
let cloudSaveQueue: Promise<void> = Promise.resolve();
const PRIVATE_WORKSPACE_STORAGE_KEY = 'chalize-private-workspace-id';

export function getScrimDatabase() {
  if (typeof window === 'undefined') {
    return null;
  }

  if (!database) {
    database = new ScrimTrackerDatabase();
  }

  return database;
}

export function makeId(prefix: string) {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }

  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function createPlayerRow(role: ScrimRole): ScrimPlayerGame {
  return {
    id: makeId('player'),
    playerName: '',
    role,
    hero: '',
    kills: 0,
    deaths: 0,
    assists: 0,
    gold: 0,
    damageDealt: 0,
    damageTaken: 0,
    turretDamage: 0,
    notes: '',
  };
}

export function createScrimGame(number: number): ScrimGame {
  return {
    id: makeId('game'),
    number,
    side: number % 2 === 1 ? 'Blue' : 'Red',
    result: 'Win',
    durationMinutes: 15,
    teamKills: 0,
    enemyKills: 0,
    turtlesFor: 0,
    turtlesAgainst: 0,
    lordsFor: 0,
    lordsAgainst: 0,
    towersFor: 0,
    towersAgainst: 0,
    firstTurtle: 'None',
    firstLord: 'None',
    ourGold5: 0,
    enemyGold5: 0,
    ourGold10: 0,
    enemyGold10: 0,
    ourGold15: 0,
    enemyGold15: 0,
    goldDiff5: 0,
    goldDiff10: 0,
    goldDiff15: 0,
    ourPicks: [],
    enemyPicks: [],
    ourBans: [],
    enemyBans: [],
    players: SCRIM_ROLES.map(createPlayerRow),
    liveClock: {
      elapsedSeconds: 0,
      startedAt: null,
    },
    liveNotes: [],
    liveEvents: [],
    notes: '',
  };
}

export function createScrimSession(): ScrimSession {
  const now = new Date();
  const localDate = new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 10);

  return {
    id: makeId('session'),
    season: CURRENT,
    opponent: '',
    date: localDate,
    time: now.toTimeString().slice(0, 5),
    patch: '',
    roster: '',
    focus: '',
    status: 'Draft',
    games: [createScrimGame(1)],
    sessionNotes: '',
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

export function parseHeroList(value: string) {
  return value
    .split(',')
    .map((hero) => hero.trim())
    .filter(Boolean);
}

export function formatHeroList(heroes: string[]) {
  return heroes.join(', ');
}

export function safeRate(numerator: number, denominator: number) {
  return denominator > 0 ? numerator / denominator : 0;
}

export function playerDerivedStats(player: ScrimPlayerGame, game: ScrimGame) {
  const minutes = Math.max(game.durationMinutes, 1);

  return {
    kda: (player.kills + player.assists) / Math.max(player.deaths, 1),
    kp: safeRate(player.kills + player.assists, game.teamKills) * 100,
    gpm: player.gold / minutes,
    dpm: player.damageDealt / minutes,
    dtpm: player.damageTaken / minutes,
    turretDpm: player.turretDamage / minutes,
  };
}

export function scrimDataCompleteness(game: ScrimGame): ScrimDataCompleteness {
  if (game.importMeta?.opponentStatsComplete) return 'Full tracking';
  if (game.importMeta?.ourStatsComplete || game.importMeta?.source) {
    return 'Team only';
  }
  return 'Legacy';
}

export function hasOpponentBoxScore(game: ScrimGame) {
  return Boolean(
    game.opponentPlayers?.some(
      (player) =>
        player.playerName.trim() ||
        player.hero.trim() ||
        player.kills !== null ||
        player.gold !== null ||
        player.damageDealt !== null,
    ),
  );
}

async function listLocalScrimSessions() {
  const db = getScrimDatabase();
  if (!db) return [];
  return db.sessions.orderBy('updatedAt').reverse().toArray();
}

export function saveLocalScrimSession(session: ScrimSession) {
  const operation = localSaveQueue
    .catch(() => undefined)
    .then(async () => {
      const db = getScrimDatabase();
      if (!db) return;
      await db.sessions.put(session);
    });
  localSaveQueue = operation;
  return operation;
}

async function deleteLocalScrimSession(sessionId: string) {
  const db = getScrimDatabase();
  if (!db) return;
  await db.sessions.delete(sessionId);
}

function takePrivateAccessToken() {
  if (typeof window === 'undefined' || !isPrivateWorkspaceEnabled) return '';
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const token = params.get('access')?.trim() ?? '';

  if (token) {
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${window.location.search}`,
    );
  }

  return token;
}

function storedPrivateWorkspaceId() {
  if (typeof window === 'undefined') return '';

  try {
    return window.localStorage.getItem(PRIVATE_WORKSPACE_STORAGE_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

function rememberPrivateWorkspaceId(workspaceId: string) {
  if (typeof window === 'undefined' || !workspaceId) return;

  try {
    window.localStorage.setItem(PRIVATE_WORKSPACE_STORAGE_KEY, workspaceId);
  } catch {
    // Safari can block storage in private mode. The current page still works,
    // but the private link will need to be opened again in a normal tab.
  }
}

function forgetPrivateWorkspaceId() {
  if (typeof window === 'undefined') return;

  try {
    window.localStorage.removeItem(PRIVATE_WORKSPACE_STORAGE_KEY);
  } catch {
    // Ignore browser storage restrictions.
  }
}

function blockedAccess(accessError = ''): ScrimAccess {
  return {
    mode: 'blocked',
    workspaceId: null,
    workspaceName: '',
    userId: null,
    email: '',
    role: null,
    canEdit: false,
    accessError,
  };
}

export async function resolveScrimAccess(): Promise<ScrimAccess> {
  if (!isSupabaseConfigured) {
    return {
      mode: 'local',
      workspaceId: null,
      workspaceName: 'Local workspace',
      userId: null,
      email: '',
      role: null,
      canEdit: true,
    };
  }

  const supabase = createSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase client is not configured.');
  }

  const privateAccessToken = takePrivateAccessToken();
  let claimedWorkspaceId = '';
  let {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && isPrivateWorkspaceEnabled && privateAccessToken) {
    const { data, error } = await supabase.auth.signInAnonymously();
    if (error || !data.user) {
      return blockedAccess(
        'Private access could not start. Enable Anonymous Sign-Ins in Supabase, then open the link again.',
      );
    }
    user = data.user;
  }

  if (!user) {
    return blockedAccess();
  }

  if (isPrivateWorkspaceEnabled && privateAccessToken) {
    const { data, error } = await supabase.rpc('claim_private_workspace', {
      private_token: privateAccessToken,
    });
    const claim = Array.isArray(data) ? data[0] : data;

    if (error) {
      return blockedAccess(
        'Private workspace database setup is incomplete. Run the supplied Supabase SQL, then open the link again.',
      );
    }
    if (!claim) {
      return blockedAccess(
        'This private link is invalid or has been deactivated.',
      );
    }

    claimedWorkspaceId =
      typeof claim.workspace_id === 'string' ? claim.workspace_id : '';
    if (!claimedWorkspaceId) {
      return blockedAccess(
        'The private link did not return a workspace. Open the link again.',
      );
    }
    rememberPrivateWorkspaceId(claimedWorkspaceId);
  }

  const preferredWorkspaceId =
    claimedWorkspaceId || storedPrivateWorkspaceId();
  let membership = null;

  if (preferredWorkspaceId) {
    const { data, error } = await supabase
      .from('workspace_members')
      .select('workspace_id, role, workspaces(name)')
      .eq('workspace_id', preferredWorkspaceId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (error) throw new Error(error.message);
    membership = data;

    if (!membership && claimedWorkspaceId) {
      return blockedAccess(
        'This device could not join the workspace from that private link.',
      );
    }
    if (!membership) forgetPrivateWorkspaceId();
  }

  if (!membership) {
    const { data: memberships, error } = await supabase
      .from('workspace_members')
      .select('workspace_id, role, created_at, workspaces(name)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(2);

    if (error) throw new Error(error.message);

    if ((memberships?.length ?? 0) > 1) {
      return blockedAccess(
        'This browser is connected to more than one team workspace. Open the private editor link again to choose the correct one.',
      );
    }

    membership = memberships?.[0] ?? null;
    if (membership) rememberPrivateWorkspaceId(membership.workspace_id);
  }

  if (!membership) {
    return blockedAccess(
      isPrivateWorkspaceEnabled
        ? 'This device is not connected to the private workspace yet.'
        : '',
    );
  }

  const role = membership.role as WorkspaceRole;
  const workspaceValue = membership.workspaces as
    | { name?: string }
    | Array<{ name?: string }>
    | null;
  const workspaceName = Array.isArray(workspaceValue)
    ? workspaceValue[0]?.name
    : workspaceValue?.name;

  return {
    mode: 'cloud',
    workspaceId: membership.workspace_id as string,
    workspaceName: workspaceName ?? 'Team workspace',
    userId: user.id,
    email: user.email ?? 'Private device',
    role,
    canEdit: role === 'owner' || role === 'editor',
  };
}

function sessionRow(session: ScrimSession, access: ScrimAccess) {
  return {
    id: session.id,
    season: seasonOf(session),
    workspace_id: access.workspaceId,
    created_by: access.userId,
    opponent: session.opponent,
    session_date: session.date || null,
    status: session.status,
    data: session,
    created_at: session.createdAt,
    updated_at: session.updatedAt,
  };
}

export async function listScrimSessions(access?: ScrimAccess) {
  if (!access || access.mode === 'local') {
    return listLocalScrimSessions();
  }

  if (access.mode === 'blocked' || !access.workspaceId) return [];

  const supabase = createSupabaseClient();
  if (!supabase) return listLocalScrimSessions();

  const sessions: ScrimSession[] = [];
  for (;;) {
    const { data, error } = await supabase
      .from('scrim_sessions')
      .select('data,season')
      .eq('workspace_id', access.workspaceId)
      .order('updated_at', { ascending: false })
      .order('id')
      .range(sessions.length, sessions.length + 249);
    if (error) throw new Error(error.message);
    for (const row of data) {
      if (row.season !== CURRENT && row.season !== LEGACY)
        throw new Error('Musim belum dikenali. Muat ulang halaman untuk memperbarui aplikasi.');
      // The database owns the season, including sessions from a pre-upgrade browser.
      sessions.push({ ...row.data, season: row.season });
    }
    if (data.length < 250) return sessions;
  }
}

export async function saveScrimSession(
  session: ScrimSession,
  access?: ScrimAccess,
) {
  if (seasonOf(session) !== CURRENT) throw new Error('Arsip scrim hanya bisa dibaca.');
  await saveLocalScrimSession(session);

  if (!access || access.mode === 'local') return 'local' as const;
  if (access.mode !== 'cloud' || !access.canEdit) return 'readonly' as const;
  const supabase = createSupabaseClient();
  if (!supabase) return 'local' as const;

  const operation = cloudSaveQueue
    .catch(() => undefined)
    .then(async () => {
      const { error } = await supabase
        .from('scrim_sessions')
        .upsert(sessionRow(session, access), { onConflict: 'id' });
      if (error) throw new Error(error.message);
    });
  cloudSaveQueue = operation;
  await operation;
  return 'cloud' as const;
}

export async function deleteScrimSession(
  session: ScrimSession,
  access?: ScrimAccess,
) {
  if (seasonOf(session) !== CURRENT) throw new Error('Arsip scrim hanya bisa dibaca.');
  const sessionId = session.id;
  if (access?.mode === 'blocked' || (access && !access.canEdit)) {
    throw new Error('This workspace is read only.');
  }

  if (access?.mode === 'cloud') {
    if (!access.workspaceId) throw new Error('Workspace is not available.');
    const supabase = createSupabaseClient();
    if (!supabase) throw new Error('Supabase client is not configured.');

    const { error } = await supabase
      .from('scrim_sessions')
      .delete()
      .eq('id', sessionId)
      .eq('season', CURRENT)
      .eq('workspace_id', access.workspaceId);

    if (error) throw new Error(error.message);
  }

  await deleteLocalScrimSession(sessionId);
  return access?.mode === 'cloud' ? ('cloud' as const) : ('local' as const);
}

export async function countUnsyncedLocalScrimSessions(
  cloudSessions: ScrimSession[],
) {
  const localSessions = await listLocalScrimSessions();
  return {
    [CURRENT]: pendingForSeason(localSessions, cloudSessions, CURRENT).length,
    [LEGACY]: pendingForSeason(localSessions, cloudSessions, LEGACY).length,
  };
}

export async function migrateLocalScrimSessions(access: ScrimAccess, season: Season) {
  if (
    access.mode !== 'cloud' ||
    !access.canEdit ||
    !access.workspaceId ||
    !access.userId
  ) {
    throw new Error('Only an owner or editor can migrate local scrims.');
  }

  const [localSessions, cloudSessions] = await Promise.all([
    listLocalScrimSessions(),
    listScrimSessions(access),
  ]);
  const sessions = pendingForSeason(localSessions, cloudSessions, season);
  if (sessions.length === 0) return 0;

  const supabase = createSupabaseClient();
  if (!supabase) throw new Error('Supabase client is not configured.');

  const { error } = await supabase
    .from('scrim_sessions')
    .upsert(
      sessions.map((session) => sessionRow(session, access)),
      { onConflict: 'id', ignoreDuplicates: season === LEGACY },
    );

  if (error) throw new Error(error.message);
  return sessions.length;
}
