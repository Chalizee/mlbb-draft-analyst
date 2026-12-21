'use client';

import Link from 'next/link';
import {
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type ReactNode,
} from 'react';
import {
  SCRIM_ROLES,
  createScrimGame,
  createScrimSession,
  countUnsyncedLocalScrimSessions,
  deleteScrimSession,
  listScrimSessions,
  migrateLocalScrimSessions,
  playerDerivedStats,
  resolveScrimAccess,
  safeRate,
  saveLocalScrimSession,
  saveScrimSession,
  scrimDataCompleteness,
  type ObjectiveOwner,
  type ScrimAccess,
  type ScrimGame,
  type ScrimPlayerGame,
  type ScrimResult,
  type ScrimRole,
  type ScrimSession,
  type ScrimSide,
  type ScrimStatus,
} from '@/lib/scrimDatabase';
import ChalizeMark, { Glyph, type GlyphName } from '@/components/ChalizeMark';
import SeasonPicker from '@/components/scrims/SeasonPicker';
import {
  CURRENT, LEGACY, seasonFromSearch, seasonOf, seasonTitle, workspacePath, type Season,
} from '@/lib/seasons';
import { reviewPendingCapture } from '@/components/scrims/ObserverAssist';
import { scanGame } from '@/lib/autoAnalyst';
import { canCoach, timer } from '@/lib/coaching';
import { HERO_DATA } from '@/data/heroData';
import HeroAutocomplete, {
  PlayerHeroSelect,
} from '@/components/scrims/HeroAutocomplete';
import GoldCheckpoint from '@/components/scrims/GoldCheckpoint';
import LiveMatchMode, {
  LiveEventReview,
  LiveModeButton,
  LiveNotesReview,
} from '@/components/scrims/LiveMatchMode';
import PlayerPerformance from '@/components/scrims/PlayerPerformance';
import PlayerStatInput from '@/components/scrims/PlayerStatInput';
import OpponentInsights from '@/components/scrims/OpponentInsights';
import ScreenshotBoxScoreImporter from '@/components/scrims/ScreenshotBoxScoreImporter';
import TeamPerformance from '@/components/scrims/TeamPerformance';
import {
  PlayerNameInput,
  SmartInputActions,
} from '@/components/scrims/SmartPlayerInput';
import sessionRowStyles from '@/components/scrims/SessionRow.module.css';

type ScrimView = 'overview' | 'editor' | 'players' | 'team' | 'opponents';
type SaveState =
  | 'Saved online'
  | 'Saving'
  | 'Local backup'
  | 'Read only'
  | 'Sync failed';
type GoldMinute = 5 | 10 | 15;
type GoldOwner = 'ours' | 'enemy';
type CoverageFilter = 'all' | 'full' | 'legacy';

const GOLD_FIELDS = {
  5: { ours: 'ourGold5', enemy: 'enemyGold5', difference: 'goldDiff5' },
  10: { ours: 'ourGold10', enemy: 'enemyGold10', difference: 'goldDiff10' },
  15: { ours: 'ourGold15', enemy: 'enemyGold15', difference: 'goldDiff15' },
} as const;

const numberValue = (event: ChangeEvent<HTMLInputElement>) =>
  Number(event.target.value) || 0;

export default function ScrimsPage() {
  const [allSessions, setSessions] = useState<ScrimSession[]>([]);
  const [season, setSeason] = useState<Season>(CURRENT);
  const archive = season !== CURRENT;
  const sessions = useMemo(
    () => allSessions.filter((session) => seasonOf(session) === season),
    [allSessions, season],
  );
  const [activeSession, setActiveSession] = useState<ScrimSession | null>(null);
  const [waitingForInput, setWaitingForInput] = useState(false);
  const [activeGameId, setActiveGameId] = useState('');
  const [view, setView] = useState<ScrimView>('overview');
  const [hydrated, setHydrated] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('Local backup');
  const [reportCopied, setReportCopied] = useState(false);
  const [access, setAccess] = useState<ScrimAccess | null>(null);
  const [localCounts, setLocalCounts] = useState({ [CURRENT]: 0, [LEGACY]: 0 });
  const localSessionCount = localCounts[season];
  const [migrating, setMigrating] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [migrationState, setMigrationState] = useState('');
  const [smartInputMessage, setSmartInputMessage] = useState('');
  const [liveMode, setLiveMode] = useState<false | 'manual' | 'observer'>(false);
  const [search, setSearch] = useState('');
  const [coverageFilter, setCoverageFilter] = useState<CoverageFilter>('all');

  useEffect(() => {
    let cancelled = false;

    void resolveScrimAccess()
      .then(async (resolvedAccess) => {
        const storedSessions = await listScrimSessions(resolvedAccess);
        const localCount =
          resolvedAccess.mode === 'cloud' && resolvedAccess.canEdit
            ? await countUnsyncedLocalScrimSessions(storedSessions)
            : { [CURRENT]: 0, [LEGACY]: 0 };

        if (cancelled) return;
        setSeason(seasonFromSearch(window.location.search));
        setAccess(resolvedAccess);
        setSessions(storedSessions);
        setLocalCounts(localCount);
        setHydrated(true);
        setSaveState(
          resolvedAccess.mode === 'cloud'
            ? resolvedAccess.canEdit
              ? 'Saved online'
              : 'Read only'
            : resolvedAccess.mode === 'local'
              ? 'Local backup'
              : 'Read only',
        );
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadError(
          error instanceof Error ? error.message : 'Could not load scrim data.',
        );
        setHydrated(true);
        setSaveState('Sync failed');
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hydrated || !activeSession || waitingForInput || !access?.canEdit ||
      seasonOf(activeSession) !== CURRENT || archive) return;
    let cancelled = false;

    const timer = window.setTimeout(() => {
      void saveScrimSession(activeSession, access)
        .then((target) => {
          if (cancelled) return;
          setSessions((current) => {
            const remaining = current.filter(
              (item) => item.id !== activeSession.id,
            );
            return [activeSession, ...remaining].sort((a, b) =>
              b.updatedAt.localeCompare(a.updatedAt),
            );
          });
          setSaveState(target === 'cloud' ? 'Saved online' : 'Local backup');
        })
        .catch(() => {
          if (cancelled) return;
          setSaveState('Sync failed');
        });
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [access, activeSession, archive, hydrated, waitingForInput]);

  useEffect(() => {
    function protectPendingSave(event: BeforeUnloadEvent) {
      if (saveState !== 'Saving') return;
      event.preventDefault();
    }

    window.addEventListener('beforeunload', protectPendingSave);
    return () => window.removeEventListener('beforeunload', protectPendingSave);
  }, [saveState]);

  const allGames = useMemo(
    () => sessions.flatMap((session) => session.games),
    [sessions],
  );
  const dashboardSessions = useMemo(
    () =>
      activeSession && !waitingForInput
        ? [
            activeSession,
            ...sessions.filter((session) => session.id !== activeSession.id),
          ]
        : sessions,
    [activeSession, sessions, waitingForInput],
  );
  const playerNameHistory = useMemo(
    () => buildPlayerNameHistory(dashboardSessions),
    [dashboardSessions],
  );
  const patchHistory = useMemo(
    () => buildPatchHistory(dashboardSessions),
    [dashboardSessions],
  );
  const opponentRows = useMemo(() => buildOpponentDashboard(sessions), [sessions]);
  const visibleSessions = useMemo(
    () =>
      sessions.filter((session) => {
        const query = search.trim().toLowerCase();
        if (query && ![session.opponent, session.patch, session.roster, session.focus]
          .some(value => value?.toLowerCase().includes(query))) return false;
        if (coverageFilter === 'all') return true;
        const hasFull = session.games.some(
          (game) => scrimDataCompleteness(game) === 'Full tracking',
        );
        const hasLegacyOrTeamOnly = session.games.some(
          (game) => scrimDataCompleteness(game) !== 'Full tracking',
        );
        return coverageFilter === 'full' ? hasFull : hasLegacyOrTeamOnly;
      }),
    [coverageFilter, search, sessions],
  );

  const activeGame =
    activeSession?.games.find((game) => game.id === activeGameId) ??
    activeSession?.games[0] ??
    null;
  const analysis = useMemo(() =>
    access && canCoach(access) && view === 'editor' && !liveMode && !waitingForInput &&
    activeSession?.date && activeGame ? scanGame(activeSession, activeGame) : null,
  [access, view, liveMode, waitingForInput, activeSession, activeGame]);
  const analystLink = analysis?.available && (saveState === 'Saved online' || saveState === 'Local backup')
    ? workspacePath('/staff', season) + '#analyst=' + encodeURIComponent(analysis.game.id) : '';
  const selectedDraftHeroes = activeGame
    ? [
        ...activeGame.ourPicks,
        ...activeGame.enemyPicks,
        ...activeGame.ourBans,
        ...activeGame.enemyBans,
      ]
    : [];

  function commit(next: ScrimSession) {
    if (!access?.canEdit || archive || seasonOf(next) !== CURRENT) return;
    const stampedSession = {
      ...next,
      updatedAt: new Date().toISOString(),
    };
    setSaveState('Saving');
    setWaitingForInput(false);
    setReportCopied(false);
    setActiveSession(stampedSession);
    void saveLocalScrimSession(stampedSession).catch(() => {
      setSaveState('Sync failed');
    });
  }

  function newSession(fromTab = false) {
    if (!access?.canEdit || archive) return;
    const session = createScrimSession();
    session.patch = patchHistory[0] ?? '';
    const lineup = findLatestLineup(dashboardSessions);
    const filled = fillPlayerNames(session.games[0], lineup, true);
    session.games[0] = filled.game;
    // Visiting Match Input alone must not create a game in history.
    setWaitingForInput(fromTab);
    setActiveSession(session);
    setActiveGameId(session.games[0].id);
    setView('editor');
    setLiveMode(false);
    if (!fromTab) setSaveState('Saving');
    setSmartInputMessage(
      filled.count > 0
        ? `${filled.count} player names copied from the latest lineup.`
        : '',
    );
  }

  function openSession(session: ScrimSession) {
    if (seasonOf(session) !== season) return;
    setWaitingForInput(false);
    setActiveSession(session);
    setActiveGameId(session.games[0]?.id ?? '');
    setView('editor');
    setLiveMode(false);
    setSmartInputMessage('');
    setSaveState(
      access?.mode === 'cloud'
        ? access.canEdit
          ? 'Saved online'
          : 'Read only'
        : 'Local backup',
    );
  }

  function updateSession<K extends keyof ScrimSession>(
    field: K,
    value: ScrimSession[K],
  ) {
    if (!activeSession) return;
    commit({ ...activeSession, [field]: value });
  }

  function updateGame<K extends keyof ScrimGame>(
    field: K,
    value: ScrimGame[K],
  ) {
    if (!activeSession || !activeGame) return;
    commit({
      ...activeSession,
      games: activeSession.games.map((game) =>
        game.id === activeGame.id ? { ...game, [field]: value } : game,
      ),
    });
  }

  function replaceActiveGame(nextGame: ScrimGame) {
    if (!activeSession || !activeGame || nextGame.id !== activeGame.id) return;
    commit({
      ...activeSession,
      games: activeSession.games.map((game) =>
        game.id === activeGame.id ? nextGame : game,
      ),
    });
  }

  function finishLiveGame(nextGame: ScrimGame) {
    replaceActiveGame({
      ...nextGame,
      importMeta: {
        ...nextGame.importMeta,
        source:
          nextGame.importMeta?.source === 'Screenshot'
            ? 'Screenshot'
            : 'Live',
        verified: true,
      },
    });
    setLiveMode(false);
    setSmartInputMessage('Live capture saved. Review the remaining game fields below.');
  }

  function updateOurPicks(heroes: string[]) {
    if (!activeSession || !activeGame) return;
    commit({
      ...activeSession,
      games: activeSession.games.map((game) =>
        game.id === activeGame.id
          ? {
              ...game,
              ourPicks: heroes,
              players: game.players.map((player) =>
                player.hero && !heroes.includes(player.hero)
                  ? { ...player, hero: '' }
                  : player,
              ),
            }
          : game,
      ),
    });
  }

  function updateGoldTotal(
    minute: GoldMinute,
    owner: GoldOwner,
    totalGold: number,
  ) {
    if (!activeSession || !activeGame) return;
    const fields = GOLD_FIELDS[minute];
    const currentOurGold = activeGame[fields.ours] ?? 0;
    const currentEnemyGold = activeGame[fields.enemy] ?? 0;
    const nextOurGold = owner === 'ours' ? totalGold : currentOurGold;
    const nextEnemyGold = owner === 'enemy' ? totalGold : currentEnemyGold;

    commit({
      ...activeSession,
      games: activeSession.games.map((game) =>
        game.id === activeGame.id
          ? {
              ...game,
              [fields.ours]: nextOurGold,
              [fields.enemy]: nextEnemyGold,
              [fields.difference]: nextOurGold - nextEnemyGold,
            }
          : game,
      ),
    });
  }

  function updatePlayer<K extends keyof ScrimPlayerGame>(
    playerId: string,
    field: K,
    value: ScrimPlayerGame[K],
  ) {
    if (!activeSession || !activeGame) return;
    commit({
      ...activeSession,
      games: activeSession.games.map((game) =>
        game.id === activeGame.id
          ? {
              ...game,
              players: game.players.map((player) =>
                player.id === playerId ? { ...player, [field]: value } : player,
              ),
            }
          : game,
      ),
    });
  }

  function fillNamesFromLastLineup() {
    if (!activeSession || !activeGame) return;
    const lineup = findLineupForGame(
      activeSession,
      activeGame.id,
      dashboardSessions,
    );
    const filled = fillPlayerNames(activeGame, lineup, false);

    if (filled.count === 0) {
      setSmartInputMessage(
        Object.keys(lineup).length > 0
          ? 'All available player names are already filled.'
          : 'No previous lineup found yet. Enter each name once for the next game.',
      );
      return;
    }

    commit({
      ...activeSession,
      games: activeSession.games.map((game) =>
        game.id === activeGame.id ? filled.game : game,
      ),
    });
    setSmartInputMessage(`${filled.count} player names filled from lineup history.`);
  }

  function autoAssignPlayerHeroes() {
    if (!activeSession || !activeGame) return;
    const assignment = assignHeroesByRole(activeGame);

    if (assignment.assigned === 0) {
      setSmartInputMessage(
        assignment.unresolved > 0
          ? `${assignment.unresolved} flex pick${assignment.unresolved === 1 ? '' : 's'} still need manual role selection.`
          : 'No unassigned Our Picks found.',
      );
      return;
    }

    commit({
      ...activeSession,
      games: activeSession.games.map((game) =>
        game.id === activeGame.id
          ? { ...game, players: assignment.players }
          : game,
      ),
    });
    setSmartInputMessage(
      `${assignment.assigned} hero${assignment.assigned === 1 ? '' : 'es'} assigned safely${
        assignment.unresolved > 0
          ? `; ${assignment.unresolved} flex pick${assignment.unresolved === 1 ? '' : 's'} left for manual selection.`
          : '.'
      }`,
    );
  }

  function addGame(moveToNewGame = true) {
    if (!activeSession) return;
    let game = createScrimGame(activeSession.games.length + 1);
    const previousGame = activeSession.games[activeSession.games.length - 1];
    if (previousGame) {
      game = fillPlayerNames(game, lineupFromGame(previousGame), true).game;
    }
    commit({ ...activeSession, games: [...activeSession.games, game] });
    if (moveToNewGame) setActiveGameId(game.id);
    setSmartInputMessage('Lineup copied from the previous game.');
  }

  function saveAndNext() {
    if (!activeSession || !activeGame) return;
    const currentIndex = activeSession.games.findIndex(
      (game) => game.id === activeGame.id,
    );
    const nextGame = activeSession.games[currentIndex + 1];
    if (nextGame) {
      setActiveGameId(nextGame.id);
      setSmartInputMessage('');
    } else {
      addGame(true);
    }
  }

  function removeActiveGame() {
    if (!activeSession || !activeGame || activeSession.games.length <= 1) {
      return;
    }

    const currentIndex = activeSession.games.findIndex(
      (game) => game.id === activeGame.id,
    );
    const confirmed = window.confirm(
      `Delete Game ${activeGame.number}?\n\nThe other games in this session will stay saved.`,
    );
    if (!confirmed) return;

    const remainingGames = activeSession.games
      .filter((game) => game.id !== activeGame.id)
      .map((game, index) => ({ ...game, number: index + 1 }));
    const nextActiveGame =
      remainingGames[Math.min(currentIndex, remainingGames.length - 1)];

    commit({ ...activeSession, games: remainingGames });
    setActiveGameId(nextActiveGame.id);
    setSmartInputMessage(
      `Game ${activeGame.number} deleted. Remaining games renumbered.`,
    );
  }

  function finishSession() {
    if (!activeSession) return;
    updateSession('status', 'Complete');
  }

  async function removeSession(session: ScrimSession) {
    if (!access?.canEdit || archive || seasonOf(session) !== CURRENT) return;
    const opponent = session.opponent || 'Untitled scrim';
    const confirmed = window.confirm(
      `Delete “${opponent}” (${formatShortDate(session.date)}, ${session.games.length} game${session.games.length === 1 ? '' : 's'})?\n\nThis session cannot be restored.`,
    );
    if (!confirmed) return;

    const wasActive = activeSession?.id === session.id;
    if (wasActive) {
      setActiveSession(null);
      setActiveGameId('');
      setView('overview');
    }
    setSaveState('Saving');
    setLoadError('');

    try {
      const target = await deleteScrimSession(session, access);
      setSessions((current) =>
        current.filter((item) => item.id !== session.id),
      );
      setSaveState(target === 'cloud' ? 'Saved online' : 'Local backup');
    } catch (error: unknown) {
      if (wasActive) setActiveSession(session);
      setLoadError(
        error instanceof Error ? error.message : 'Could not delete the session.',
      );
      setSaveState('Sync failed');
    }
  }

  async function migrateLocalData() {
    if (!access?.canEdit || migrating || saveState === 'Saving') return;

    setMigrating(true);
    setMigrationState('Migrating local sessions…');
    try {
      const migrated = await migrateLocalScrimSessions(access, season);
      const cloudSessions = await listScrimSessions(access);
      setSessions(cloudSessions);
      setMigrationState(
        `${migrated} local session${migrated === 1 ? '' : 's'} copied online.`,
      );
      setLocalCounts(await countUnsyncedLocalScrimSessions(cloudSessions));
      setSaveState('Saved online');
    } catch (error) {
      setMigrationState(
        error instanceof Error ? error.message : 'Migration failed.',
      );
    } finally {
      setMigrating(false);
    }
  }

  async function copyReport() {
    if (!activeSession) return;
    await navigator.clipboard.writeText(buildSessionReport(activeSession));
    setReportCopied(true);
  }

  function downloadBackup() {
    const backup = sessions.map((s) => ({ ...s, season: seasonOf(s) }));
    const blob = new Blob([JSON.stringify(backup, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `chalize-scrims-${season}-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const totalWins = allGames.filter((game) => game.result === 'Win').length;
  const draftSession = sessions.find((session) => session.status === 'Draft');
  const viewer = access?.mode === 'cloud' && !access.canEdit;
  const readOnly = archive || viewer;
  const changing = migrating || Boolean(liveMode) || saveState === 'Saving';
  function switchSeason(next: Season) {
    if (changing || reviewPendingCapture()) return;
    if (saveState === 'Sync failed' && activeSession &&
      !window.confirm('Sinkronisasi gagal. Tinggalkan sesi ini dan pindah musim?')) return;
    setSeason(next);
    setActiveSession(null);
    setActiveGameId('');
    setWaitingForInput(false);
    setSmartInputMessage('');
    setReportCopied(false);
    setMigrationState('');
    setSearch('');
    setCoverageFilter('all');
    if (view === 'editor') setView('overview');
    window.history.replaceState(null, '', workspacePath('/scrims', next));
  }
  const availableLineup =
    activeSession && activeGame
      ? findLineupForGame(activeSession, activeGame.id, dashboardSessions)
      : {};

  if (hydrated && access?.mode === 'blocked') {
    return (
      <div className="page-wrap scrim-page">
        <header className="scrim-header">
          <div>
            <p className="eyebrow">CHALIZE / SECURE WORKSPACE</p>
            <h1>Access is waiting for approval.</h1>
            <p>
              Akun {access.email || 'ini'} sudah login, tetapi belum dimasukkan
              ke workspace tim.
            </p>
          </div>
        </header>
        <div className="empty-panel access-empty">
          <span>NO WORKSPACE ROLE</span>
          <h3>Ask the owner to add this account.</h3>
          <p>
            Setelah role Owner, Editor, atau Viewer diberikan, refresh halaman
            ini untuk membuka data tim.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="page-wrap scrim-page"
      data-read-only={readOnly ? 'true' : 'false'}
    >
      <header className="scrim-header">
        <div>
          <p className="eyebrow"><i aria-hidden="true" /> SRG Academy</p>
          <h1>Scrim <em>Tracker</em></h1>
          <div className="save-indicator" data-state={archive ? 'Read only' : saveState} role="status">
            <i />
            <span>{!hydrated ? 'Syncing…' : archive ? 'Read only' : waitingForInput && view === 'editor' ? 'New session' : saveState}</span>
            <small>{access?.mode === 'cloud' ? access.workspaceName : 'Browser storage'}</small>
          </div>
        </div>
        <div className="team-art" aria-hidden="true"><ChalizeMark width={150} /></div>
      </header>

      {hydrated && access && (
        <SeasonPicker value={season} sessions={allSessions} disabled={changing} onChange={switchSeason} />
      )}

      {loadError && (
        <div className="workspace-alert danger">
          <strong>Cloud sync could not start.</strong>
          <span>{loadError}</span>
        </div>
      )}

      {access?.mode === 'cloud' && access.canEdit && localSessionCount > 0 && (
        <div className="workspace-alert">
          <div>
            <strong>{localSessionCount} local scrim session found</strong>
            <span>
              Salin ke {seasonTitle[season]}. Backup lokal tetap tersimpan.
            </span>
          </div>
          <button
            className="secondary-button"
            type="button"
            onClick={migrateLocalData}
            disabled={changing}
          >
            Migrate to cloud
          </button>
          {migrationState && <small>{migrationState}</small>}
        </div>
      )}

      {viewer && (
        <div className="workspace-alert viewer-alert">
          <div>
            <strong>Management view · read only</strong>
            <span>
              Hanya session berstatus Shared yang ditampilkan. Data tidak dapat
              diubah dari akun ini.
            </span>
          </div>
        </div>
      )}

      <nav className="scrim-tabs" aria-label="Scrim workspace">
        <TabButton active={view === 'overview'} onClick={() => { if (!reviewPendingCapture()) setView('overview'); }}>
          <Glyph name="sessions" size={16} /> Sessions
        </TabButton>
        <TabButton
          active={view === 'editor'}
          onClick={() => activeSession ? setView('editor') : newSession(true)}
          disabled={!activeSession && (!hydrated || readOnly || !access?.canEdit)}
        >
          <Glyph name="input" size={16} /> Match Input
        </TabButton>
        <TabButton active={view === 'players'} onClick={() => { if (!reviewPendingCapture()) setView('players'); }}>
          <Glyph name="player" size={16} /> Player Performance
        </TabButton>
        <TabButton active={view === 'team'} onClick={() => { if (!reviewPendingCapture()) setView('team'); }}>
          <Glyph name="team" size={16} /> Team Performance
        </TabButton>
        <TabButton active={view === 'opponents'} onClick={() => { if (!reviewPendingCapture()) setView('opponents'); }}>
          <Glyph name="target" size={16} /> Opponent Insights
        </TabButton>
      </nav>

      {view === 'overview' && (
        <section className="scrim-overview">
          {(!readOnly || sessions.length > 0) && <div className="scrim-actions">
            {!readOnly && (
              <button className="primary-button" type="button" disabled={!hydrated || !access?.canEdit} onClick={() => newSession()}>
                <Glyph name="plus" /> New Scrim Session
              </button>
            )}
            {!readOnly && draftSession && (
              <button
                className="secondary-button"
                type="button"
                onClick={() => openSession(draftSession)}
              >
                <Glyph name="resume" /> Resume draft
              </button>
            )}
            {sessions.length > 0 && (
              <button
                className="ghost-button"
                type="button"
                onClick={downloadBackup}
              >
                <Glyph name="download" /> Download backup
              </button>
            )}
          </div>}

          <div className="scrim-metric-grid">
            <Metric icon="sessions" label="Sessions" value={sessions.length} detail={sessions.filter(s => s.status === 'Draft').length + ' drafts'} />
            <Metric icon="scrims" label="Games" value={allGames.length} detail="including drafts" />
            <Metric
              icon="trophy"
              label="Game record"
              value={`${totalWins}-${allGames.length - totalWins}`}
              detail={`${Math.round(safeRate(totalWins, allGames.length) * 100)}% win rate`}
            />
            <Metric
              icon="target"
              label="Opponents"
              value={opponentRows.length}
              detail="teams faced"
            />
          </div>

          <div className="session-search">
            <h2>Session history</h2>
            <label className="session-query">
              <Glyph name="search" size={16} />
              <input type="search" aria-label="Find a session" placeholder="Search opponent, patch, roster…" value={search} onChange={event => setSearch(event.target.value)} />
            </label>
            <label className="coverage-filter">
              <select
                aria-label="Data coverage"
                value={coverageFilter}
                onChange={(event) =>
                  setCoverageFilter(event.target.value as CoverageFilter)
                }
              >
                <option value="all">All data</option>
                <option value="full">Full tracking only</option>
                <option value="legacy">Legacy / team only</option>
              </select>
            </label>
          </div>

          {!hydrated ? (
            <div className="empty-panel">Loading secure scrim data…</div>
          ) : sessions.length === 0 ? (
            <div className="empty-panel">
              <Glyph name="scrims" size={28} />
              <h3>{seasonTitle[season]} · Belum ada sesi</h3>
              <p>
                {viewer ? 'Belum ada sesi yang dibagikan untuk musim ini.'
                  : archive ? 'Belum ada scrim yang tersimpan di arsip ini.'
                  : 'Mulai scrim pertama dengan roster dan statistik baru. Riwayat sebelumnya tetap ada di MAL Season 6.'}
              </p>
              {!readOnly && (
                <button className="primary-button" type="button" onClick={() => newSession()}>
                  Create first session
                </button>
              )}
            </div>
          ) : (
            <div className="session-list">
              {visibleSessions.length === 0 && (
                <div className="empty-panel compact-empty">
                  No sessions match your search or filter.
                </div>
              )}
              {visibleSessions.map((session) => {
                const wins = session.games.filter(
                  (game) => game.result === 'Win',
                ).length;
                const fullGames = session.games.filter(
                  (game) => scrimDataCompleteness(game) === 'Full tracking',
                ).length;
                return (
                  <div
                    className={`${sessionRowStyles.row} ${
                      readOnly ? sessionRowStyles.readOnly : ''
                    }`}
                    key={session.id}
                  >
                    <button
                      className={`session-card ${sessionRowStyles.openButton}`}
                      type="button"
                      onClick={() => openSession(session)}
                    >
                      <div className="session-date">
                        <strong>{formatShortDate(session.date)}</strong>
                        <span>{session.time || '—'}</span>
                      </div>
                      <div className="session-opponent">
                        <small>OPPONENT</small>
                        <strong>{session.opponent || 'Untitled scrim'}</strong>
                        <span>{session.focus || 'No focus note'}</span>
                      </div>
                      <div className="session-record">
                        <small>RECORD</small>
                        <strong>
                          {wins}-{session.games.length - wins}
                        </strong>
                        <span>{session.games.length} games</span>
                        <em
                          className="coverage-badge"
                          data-coverage={fullGames > 0 ? 'full' : 'legacy'}
                        >
                          {fullGames > 0
                            ? `${fullGames}/${session.games.length} full`
                            : 'Legacy'}
                        </em>
                      </div>
                      <StatusBadge status={session.status} />
                      <b><Glyph name="next" /></b>
                    </button>
                    {!readOnly && (
                      <button
                        className={sessionRowStyles.deleteButton}
                        type="button"
                        aria-label={`Delete ${session.opponent || 'Untitled scrim'} session`}
                        onClick={() => void removeSession(session)}
                      >
                        <Glyph name="trash" size={16} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {view === 'editor' && activeSession && (
        <section className={readOnly ? 'scrim-editor read-only' : 'scrim-editor'}>
          <div className="editor-toolbar">
            <button
              className="back-button"
              type="button"
              onClick={() => { if (!reviewPendingCapture()) setView('overview'); }}
            >
              <Glyph name="back" size={16} /> All sessions
            </button>
            <div>
              {readOnly && <StatusBadge status={activeSession.status} />}
              {!readOnly && (
                <select
                  aria-label="Session status"
                  value={activeSession.status}
                  onChange={(event) =>
                    updateSession('status', event.target.value as ScrimStatus)
                  }
                >
                  <option value="Draft">Draft</option>
                  <option value="Complete">Complete</option>
                  <option value="Reviewed">Reviewed</option>
                  <option value="Shared">Shared</option>
                </select>
              )}
            </div>
          </div>

          <fieldset className="form-panel session-setup" disabled={readOnly}>
            <div className="panel-title">
              <span>01</span>
              <div>
                <h2>Session setup</h2>
              </div>
            </div>
            <div className="form-grid">
              <Field label="Opponent" className="field-wide">
                <input
                  value={activeSession.opponent}
                  placeholder="ONIC Indonesia"
                  onChange={(event) =>
                    updateSession('opponent', event.target.value)
                  }
                />
              </Field>
              <Field label="Date">
                <input
                  type="date"
                  value={activeSession.date}
                  onChange={(event) => updateSession('date', event.target.value)}
                />
              </Field>
              <Field label="Start time">
                <input
                  type="time"
                  value={activeSession.time}
                  onChange={(event) => updateSession('time', event.target.value)}
                />
              </Field>
              <Field label="Patch">
                <input
                  list="scrim-patch-history"
                  value={activeSession.patch}
                  placeholder="1.9.xx"
                  onChange={(event) => updateSession('patch', event.target.value)}
                />
                <datalist id="scrim-patch-history">
                  {patchHistory.map((patch) => (
                    <option value={patch} key={patch} />
                  ))}
                </datalist>
              </Field>
              <Field label="Roster">
                <input
                  value={activeSession.roster}
                  placeholder="Main roster / trial roster"
                  onChange={(event) => updateSession('roster', event.target.value)}
                />
              </Field>
              <Field label="Session focus" className="field-wide">
                <input
                  value={activeSession.focus}
                  placeholder="Early-game setup, new EXP trial, objective control…"
                  onChange={(event) => updateSession('focus', event.target.value)}
                />
              </Field>
            </div>
          </fieldset>

          <div className="game-switcher">
            <div className="game-list">
              {activeSession.games.map((game) => (
                <button
                  key={game.id}
                  type="button"
                  disabled={liveMode && activeGame?.id !== game.id}
                  className={activeGame?.id === game.id ? 'active' : ''}
                  onClick={() => {
                    setActiveGameId(game.id);
                    setSmartInputMessage('');
                  }}
                >
                  <span>Game {game.number}</span>
                  <small className={game.result === 'Win' ? 'win' : 'loss'}>
                    {game.result === 'Win' ? 'W' : 'L'}
                  </small>
                  <i
                    className="game-coverage-dot"
                    data-coverage={scrimDataCompleteness(game)}
                    title={scrimDataCompleteness(game)}
                  />
                </button>
              ))}
              {!readOnly && !liveMode && (
                <button className="add-game-button" type="button" onClick={() => addGame()}>
                  <Glyph name="plus" size={16} /> Add game
                </button>
              )}
              {access?.canEdit && !liveMode && activeGame && !waitingForInput &&
                (saveState === 'Saved online' || saveState === 'Local backup') && (
                <Link className="staff-review-link" href={workspacePath('/staff', season)+'#game='+encodeURIComponent(activeGame.id)}>
                  <Glyph name="team" size={16} /> Review game
                </Link>
              )}
            </div>
            {!readOnly && !liveMode && activeGame && (
              <div className="game-tools">
                <LiveModeButton onClick={() => {
                  setSmartInputMessage('');
                  setLiveMode('manual');
                }} />
                <button type="button" className="primary-button tracking-button" onClick={() => {
                  setSmartInputMessage('');
                  setLiveMode('observer');
                }}>
                  <Glyph name="scan" size={19} /> Auto Tracking
                </button>
              </div>
            )}
          </div>

          {analysis?.available && (
            <div className="analyst-strip">
              <div>
                <strong>Auto Analyst · G{analysis.game.number}</strong>
                {analysis.signals.length > 0 && <span>{analysis.signals.length} momen · mulai review dari {
                  timer(analysis.signals[0].from)} di jam game</span>}
                {!analysis.tracked && <span>Timeline belum tersedia</span>}
                {analysis.warnings.length > 0 && <span className="analyst-warning">{analysis.warnings.join(' ')}</span>}
              </div>
              {analystLink ? (
                <Link className="staff-review-link" href={analystLink}>
                  <Glyph name="scan" size={16} /> Buka Auto Analyst →
                </Link>
              ) : <span>{saveState === 'Saving' ? 'Menyimpan…' : 'Tunggu sinkronisasi'}</span>}
            </div>
          )}

          {activeGame && liveMode && (
            <LiveMatchMode
              key={activeGame.id}
              openObserver={liveMode === 'observer'}
              game={activeGame}
              opponent={activeSession.opponent}
              patch={activeSession.patch}
              sessions={dashboardSessions}
              saveState={saveState}
              onChange={replaceActiveGame}
              onExit={() => setLiveMode(false)}
              onFinish={finishLiveGame}
            />
          )}

          {activeGame && !liveMode && (
            <>
              <fieldset className="form-panel" disabled={readOnly}>
                <div className="panel-title">
                  <span>02</span>
                  <div>
                    <h2>Game {activeGame.number}</h2>
                  </div>
                </div>

                <div className="result-strip">
                  <Segmented
                    label="Result"
                    value={activeGame.result}
                    options={['Win', 'Loss']}
                    onChange={(value) => updateGame('result', value as ScrimResult)}
                  />
                  <Segmented
                    label="Side"
                    value={activeGame.side}
                    options={['Blue', 'Red']}
                    onChange={(value) => updateGame('side', value as ScrimSide)}
                  />
                  <Field label="Duration (minutes)">
                    <input
                      type="number"
                      min="1"
                      step="0.1"
                      value={activeGame.durationMinutes}
                      onChange={(event) =>
                        updateGame('durationMinutes', numberValue(event))
                      }
                    />
                  </Field>
                  <Field label="Team kills">
                    <input
                      type="number"
                      min="0"
                      value={activeGame.teamKills}
                      onChange={(event) =>
                        updateGame('teamKills', numberValue(event))
                      }
                    />
                  </Field>
                  <Field label="Enemy kills">
                    <input
                      type="number"
                      min="0"
                      value={activeGame.enemyKills}
                      onChange={(event) =>
                        updateGame('enemyKills', numberValue(event))
                      }
                    />
                  </Field>
                </div>

                <div className="subsection-title">
                  <h3>Objective control</h3>
                  <span>OURS / THEIRS</span>
                </div>
                <div className="objective-grid">
                  <CounterPair
                    label="Turtles · OUR : ENEMY"
                    ours={activeGame.turtlesFor}
                    theirs={activeGame.turtlesAgainst}
                    onOurs={(value) => updateGame('turtlesFor', value)}
                    onTheirs={(value) => updateGame('turtlesAgainst', value)}
                  />
                  <CounterPair
                    label="Lords · OUR : ENEMY"
                    ours={activeGame.lordsFor}
                    theirs={activeGame.lordsAgainst}
                    onOurs={(value) => updateGame('lordsFor', value)}
                    onTheirs={(value) => updateGame('lordsAgainst', value)}
                  />
                  <CounterPair
                    label="Towers · OUR : ENEMY"
                    ours={activeGame.towersFor}
                    theirs={activeGame.towersAgainst}
                    onOurs={(value) => updateGame('towersFor', value)}
                    onTheirs={(value) => updateGame('towersAgainst', value)}
                  />
                  <Field label="First turtle">
                    <ObjectiveSelect
                      value={activeGame.firstTurtle}
                      onChange={(value) => updateGame('firstTurtle', value)}
                    />
                  </Field>
                  <Field label="First lord">
                    <ObjectiveSelect
                      value={activeGame.firstLord}
                      onChange={(value) => updateGame('firstLord', value)}
                    />
                  </Field>
                </div>

                <div className="subsection-title">
                  <h3>Gold checkpoints</h3>
                  <span>TOTAL GOLD IN K · LEAD AUTO-CALCULATED</span>
                </div>
                <div className="gold-grid">
                  {([5, 10, 15] as const).map((minute) => {
                    const fields = GOLD_FIELDS[minute];
                    return (
                      <GoldCheckpoint
                        key={`${activeGame.id}-gold-${minute}`}
                        minute={minute}
                        ourGold={activeGame[fields.ours] ?? 0}
                        enemyGold={activeGame[fields.enemy] ?? 0}
                        disabled={Boolean(readOnly)}
                        onOurGoldChange={(totalGold) =>
                          updateGoldTotal(minute, 'ours', totalGold)
                        }
                        onEnemyGoldChange={(totalGold) =>
                          updateGoldTotal(minute, 'enemy', totalGold)
                        }
                      />
                    );
                  })}
                </div>
              </fieldset>

              <div className="form-panel">
                <div className="panel-title">
                  <span>03</span>
                  <div>
                    <h2>Draft sequence</h2>
                    <p>
                      Ketik beberapa huruf lalu pilih hero dari database. Urutan
                      chip tetap disimpan untuk membaca pola fase draft.
                    </p>
                  </div>
                </div>
                <div className="draft-input-grid">
                  <HeroAutocomplete
                    key={`our-picks-${activeGame.id}`}
                    label="Our picks (P1 → P5)"
                    value={activeGame.ourPicks}
                    placeholder="Cari Fredrinn, Valentina…"
                    slotPrefix="P"
                    unavailableNames={selectedDraftHeroes}
                    disabled={Boolean(readOnly)}
                    onChange={updateOurPicks}
                  />
                  <HeroAutocomplete
                    key={`enemy-picks-${activeGame.id}`}
                    label="Enemy picks (P1 → P5)"
                    value={activeGame.enemyPicks}
                    placeholder="Cari Joy, Harith…"
                    slotPrefix="P"
                    unavailableNames={selectedDraftHeroes}
                    disabled={Boolean(readOnly)}
                    onChange={(heroes) => updateGame('enemyPicks', heroes)}
                  />
                  <HeroAutocomplete
                    key={`our-bans-${activeGame.id}`}
                    label="Our bans (B1 → B5)"
                    value={activeGame.ourBans}
                    placeholder="Cari Fanny, Zhuxin…"
                    slotPrefix="B"
                    unavailableNames={selectedDraftHeroes}
                    disabled={Boolean(readOnly)}
                    onChange={(heroes) => updateGame('ourBans', heroes)}
                  />
                  <HeroAutocomplete
                    key={`enemy-bans-${activeGame.id}`}
                    label="Enemy bans (B1 → B5)"
                    value={activeGame.enemyBans}
                    placeholder="Cari Lukas, Kalea…"
                    slotPrefix="B"
                    unavailableNames={selectedDraftHeroes}
                    disabled={Boolean(readOnly)}
                    onChange={(heroes) => updateGame('enemyBans', heroes)}
                  />
                </div>
              </div>

              <ScreenshotBoxScoreImporter
                key={`score-importer-${activeGame.id}`}
                game={activeGame}
                disabled={Boolean(readOnly)}
                onApply={replaceActiveGame}
              />

              <div className="form-panel player-input-panel">
                <div className="panel-title">
                  <span>05</span>
                  <div>
                    <h2>Player box score</h2>
                    <p>
                      Nama roster dan hero bisa diisi semi-otomatis, lalu isi angka
                      mentah. KDA, KP, GPM, DPM, dan durability dihitung otomatis.
                    </p>
                  </div>
                </div>
                <SmartInputActions
                  hasLineup={Object.keys(availableLineup).length > 0}
                  hasPicks={activeGame.ourPicks.length > 0}
                  disabled={Boolean(readOnly)}
                  message={smartInputMessage}
                  onFillLineup={fillNamesFromLastLineup}
                  onAssignHeroes={autoAssignPlayerHeroes}
                />
                <div className="player-table-wrap">
                  <table className="player-input-table">
                    <thead>
                      <tr>
                        <th>Role / player</th>
                        <th>Hero</th>
                        <th>K</th>
                        <th>D</th>
                        <th>A</th>
                        <th>Gold</th>
                        <th>Damage</th>
                        <th>Taken</th>
                        <th>Turret</th>
                        <th>Auto metrics</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeGame.players.map((player) => {
                        const derived = playerDerivedStats(player, activeGame);
                        return (
                          <tr key={player.id}>
                            <td>
                              <span className="role-label">{player.role}</span>
                              <PlayerNameInput
                                role={player.role}
                                value={player.playerName}
                                suggestions={playerNameHistory[player.role]}
                                disabled={Boolean(readOnly)}
                                onChange={(value) =>
                                  updatePlayer(
                                    player.id,
                                    'playerName',
                                    value,
                                  )
                                }
                              />
                            </td>
                            <td>
                              <PlayerHeroSelect
                                value={player.hero}
                                ourPicks={activeGame.ourPicks}
                                unavailableNames={activeGame.players
                                  .filter((item) => item.id !== player.id)
                                  .map((item) => item.hero)
                                  .filter(Boolean)}
                                label={`${player.role} hero`}
                                disabled={Boolean(readOnly)}
                                onChange={(heroName) =>
                                  updatePlayer(
                                    player.id,
                                    'hero',
                                    heroName,
                                  )
                                }
                              />
                            </td>
                            {(['kills', 'deaths', 'assists'] as const).map(
                              (field) => (
                                <td key={field}>
                                  <PlayerStatInput
                                    value={player[field]}
                                    label={`${player.role} ${field}`}
                                    disabled={Boolean(readOnly)}
                                    onChange={(value) =>
                                      updatePlayer(
                                        player.id,
                                        field,
                                        value,
                                      )
                                    }
                                  />
                                </td>
                              ),
                            )}
                            {(
                              [
                                ['gold', 'Gold'],
                                ['damageDealt', 'Damage'],
                                ['damageTaken', 'Taken'],
                                ['turretDamage', 'Turret'],
                              ] as const
                            ).map(([field]) => (
                              <td key={field}>
                                <PlayerStatInput
                                  value={player[field]}
                                  label={`${player.role} ${field}`}
                                  allowCompact
                                  disabled={Boolean(readOnly)}
                                  onChange={(value) =>
                                    updatePlayer(
                                      player.id,
                                      field,
                                      value,
                                    )
                                  }
                                />
                              </td>
                            ))}
                            <td>
                              <span>
                                {derived.kda.toFixed(1)} KDA ·{' '}
                                {Math.round(derived.kp)}% KP
                              </span>
                              <small>
                                {Math.round(derived.dpm)} DPM ·{' '}
                                {Math.round(derived.gpm)} GPM
                              </small>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="form-panel">
                <div className="panel-title compact">
                  <span>06</span>
                  <div>
                    <h2>Review notes</h2>
                    <p>Keputusan, pattern, atau konteks yang angka tidak tangkap.</p>
                  </div>
                </div>
                <LiveEventReview events={activeGame.liveEvents} />
                <LiveNotesReview
                  notes={activeGame.liveNotes}
                  readOnly={Boolean(readOnly)}
                  onChange={
                    readOnly
                      ? undefined
                      : (notes) => updateGame('liveNotes', notes)
                  }
                />
                <textarea
                  className="game-notes"
                  readOnly={readOnly}
                  value={activeGame.notes}
                  placeholder="Contoh: tempo turun setelah first lord; enemy selalu buka map lewat EXP..."
                  onChange={(event) => updateGame('notes', event.target.value)}
                />
              </div>

              {!readOnly && (
                <div className="editor-actions">
                  {analystLink && analysis?.finished && (
                    <Link className="staff-review-link" href={analystLink + '&report=1'}>
                      <Glyph name="input" size={16} /> Daily Report →
                    </Link>
                  )}
                  {activeSession.games.length > 1 && (
                    <button
                      className="secondary-button"
                      type="button"
                      style={{
                        borderColor: 'rgba(255, 123, 114, 0.28)',
                        color: 'var(--danger)',
                      }}
                      onClick={removeActiveGame}
                    >
                      Delete Game {activeGame.number}
                    </button>
                  )}
                  <button
                    className="secondary-button"
                    type="button"
                    onClick={saveAndNext}
                  >
                    Save game & next →
                  </button>
                  <button
                    className="primary-button"
                    type="button"
                    onClick={finishSession}
                  >
                    Finish session
                  </button>
                </div>
              )}
            </>
          )}

          <SessionReport
            session={activeSession}
            copied={reportCopied}
            onCopy={copyReport}
            onConclusion={(value) => updateSession('sessionNotes', value)}
            onReviewed={() => updateSession('status', 'Reviewed')}
            onShared={() => updateSession('status', 'Shared')}
            canEdit={!readOnly}
          />
        </section>
      )}

      {view === 'players' && (
        <PlayerPerformance key={season} sessions={dashboardSessions} access={access} season={season} />
      )}

      {view === 'team' && (
        <TeamPerformance key={season} sessions={dashboardSessions} />
      )}

      {view === 'opponents' && (
        <OpponentInsights key={season} sessions={dashboardSessions} />
      )}
    </div>
  );
}

function TabButton({
  children,
  active,
  disabled,
  onClick,
}: {
  children: ReactNode;
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" aria-current={active ? 'page' : undefined} className={active ? 'active' : ''} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}

function Field({
  label,
  children,
  className = '',
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`form-field ${className}`}>
      <span>{label}</span>
      {children}
    </label>
  );
}

function Metric({
  icon,
  label,
  value,
  detail,
}: {
  label: string;
  value: ReactNode;
  detail: string;
  icon?: GlyphName;
}) {
  return (
    <article className="scrim-metric">
      <span>{icon && <Glyph name={icon} size={17} />} {label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </article>
  );
}

function StatusBadge({ status }: { status: ScrimStatus }) {
  return <span className={`status-badge ${status.toLowerCase()}`}>{status}</span>;
}

function Segmented({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  return (
    <div className="segmented-field">
      <span>{label}</span>
      <div>
        {options.map((option) => (
          <button
            type="button"
            key={option}
            className={value === option ? 'active' : ''}
            onClick={() => onChange(option)}
          >
            {option}
          </button>
        ))}
      </div>
    </div>
  );
}

function CounterPair({
  label,
  ours,
  theirs,
  onOurs,
  onTheirs,
}: {
  label: string;
  ours: number;
  theirs: number;
  onOurs: (value: number) => void;
  onTheirs: (value: number) => void;
}) {
  return (
    <div className="counter-pair">
      <span>{label}</span>
      <div>
        <input
          aria-label={`${label} for us`}
          type="number"
          min="0"
          value={ours}
          onChange={(event) => onOurs(numberValue(event))}
        />
        <b>:</b>
        <input
          aria-label={`${label} for opponent`}
          type="number"
          min="0"
          value={theirs}
          onChange={(event) => onTheirs(numberValue(event))}
        />
      </div>
    </div>
  );
}

function ObjectiveSelect({
  value,
  onChange,
}: {
  value: ObjectiveOwner;
  onChange: (value: ObjectiveOwner) => void;
}) {
  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value as ObjectiveOwner)}
    >
      <option value="None">Not recorded</option>
      <option value="Us">Us</option>
      <option value="Opponent">Opponent</option>
    </select>
  );
}

function SessionReport({
  session,
  copied,
  onCopy,
  onConclusion,
  onReviewed,
  onShared,
  canEdit,
}: {
  session: ScrimSession;
  copied: boolean;
  onCopy: () => void;
  onConclusion: (value: string) => void;
  onReviewed: () => void;
  onShared: () => void;
  canEdit: boolean;
}) {
  const games = session.games;
  const wins = games.filter((game) => game.result === 'Win').length;
  const objectiveFor = games.reduce(
    (sum, game) => sum + game.turtlesFor + game.lordsFor,
    0,
  );
  const objectiveAgainst = games.reduce(
    (sum, game) => sum + game.turtlesAgainst + game.lordsAgainst,
    0,
  );
  const blue = games.filter((game) => game.side === 'Blue');
  const red = games.filter((game) => game.side === 'Red');
  const blueWins = blue.filter((game) => game.result === 'Win').length;
  const redWins = red.filter((game) => game.result === 'Win').length;
  const enemyPicks = topValues(games.flatMap((game) => game.enemyPicks), 4);
  const enemyBans = topValues(games.flatMap((game) => game.enemyBans), 4);

  return (
    <section className="report-panel">
      <div className="report-head">
        <div>
          <p className="eyebrow">AUTO REPORT / REVIEW REQUIRED</p>
          <h2>{session.opponent || 'Untitled session'} review</h2>
          <p>
            Sistem merangkum data yang diinput. Coach tetap memutuskan konteks dan
            apa yang layak dibagikan.
          </p>
        </div>
        <StatusBadge status={session.status} />
      </div>

      <div className="report-summary-grid">
        <Metric
          label="Series"
          value={`${wins}-${games.length - wins}`}
          detail={`${games.length} games`}
        />
        <Metric
          label="Blue side"
          value={`${blueWins}-${blue.length - blueWins}`}
          detail={`${blue.length} games`}
        />
        <Metric
          label="Red side"
          value={`${redWins}-${red.length - redWins}`}
          detail={`${red.length} games`}
        />
        <Metric
          label="Major objectives"
          value={`${objectiveFor}-${objectiveAgainst}`}
          detail="turtles + lords"
        />
      </div>

      <div className="report-patterns">
        <PatternList label="ENEMY PICK PRIORITY" values={enemyPicks} />
        <PatternList label="ENEMY BANS" values={enemyBans} />
      </div>

      <label className="form-field report-conclusion">
        <span>Coach conclusion — added to the report</span>
        <textarea
          value={session.sessionNotes}
          placeholder="What actually mattered? What should the team repeat, fix, or test next?"
          onChange={(event) => onConclusion(event.target.value)}
          readOnly={!canEdit}
        />
      </label>

      <pre>{buildSessionReport(session)}</pre>

      <div className="report-actions">
        <button className="secondary-button" type="button" onClick={onCopy}>
          {copied ? 'Copied ✓' : 'Copy review report'}
        </button>
        {canEdit &&
          session.status !== 'Reviewed' &&
          session.status !== 'Shared' && (
          <button className="primary-button" type="button" onClick={onReviewed}>
            Mark as reviewed
          </button>
        )}
        {canEdit && session.status === 'Reviewed' && (
          <button className="primary-button" type="button" onClick={onShared}>
            Share with management →
          </button>
        )}
        {session.status === 'Shared' && (
          <span className="shared-confirmation">Visible to management ✓</span>
        )}
      </div>
    </section>
  );
}

function PatternList({ label, values }: { label: string; values: string[] }) {
  return (
    <div className="pattern-list">
      <span>{label}</span>
      <div>
        {values.length > 0 ? (
          values.map((value) => <b key={value}>{value}</b>)
        ) : (
          <small>No draft data</small>
        )}
      </div>
    </div>
  );
}

function formatShortDate(date: string) {
  if (!date) return 'No date';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  }).format(new Date(`${date}T00:00:00`));
}

function topValues(values: string[], limit: number) {
  const counts = new Map<string, number>();
  values
    .map((value) => value.trim())
    .filter(Boolean)
    .forEach((value) => {
      const key = value.toLowerCase();
      const existing = [...counts.keys()].find(
        (candidate) => candidate.toLowerCase() === key,
      );
      counts.set(existing ?? value, (counts.get(existing ?? value) ?? 0) + 1);
    });

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([value, count]) => `${value} ×${count}`);
}

function buildSessionReport(session: ScrimSession) {
  const games = session.games;
  const wins = games.filter((game) => game.result === 'Win').length;
  const blue = games.filter((game) => game.side === 'Blue');
  const red = games.filter((game) => game.side === 'Red');
  const blueWins = blue.filter((game) => game.result === 'Win').length;
  const redWins = red.filter((game) => game.result === 'Win').length;
  const firstTurtles = games.filter((game) => game.firstTurtle !== 'None');
  const ourFirstTurtles = firstTurtles.filter(
    (game) => game.firstTurtle === 'Us',
  ).length;
  const enemyPicks = topValues(games.flatMap((game) => game.enemyPicks), 4);
  const enemyBans = topValues(games.flatMap((game) => game.enemyBans), 4);
  const notes = games
    .filter((game) => game.notes.trim())
    .map((game) => `G${game.number}: ${game.notes.trim()}`);

  return [
    `SCRIM REVIEW — ${session.opponent || 'Untitled opponent'}`,
    `${session.date}${session.time ? ` · ${session.time}` : ''}${session.patch ? ` · Patch ${session.patch}` : ''}`,
    '',
    `Record: ${wins}-${games.length - wins} (${games.length} games)`,
    `Side split: Blue ${blueWins}-${blue.length - blueWins} · Red ${redWins}-${red.length - redWins}`,
    `First turtle: ${ourFirstTurtles}/${firstTurtles.length || 0} recorded games`,
    `Enemy pick priority: ${enemyPicks.join(', ') || 'not recorded'}`,
    `Enemy bans: ${enemyBans.join(', ') || 'not recorded'}`,
    session.focus ? `Session focus: ${session.focus}` : '',
    session.roster ? `Roster: ${session.roster}` : '',
    notes.length ? `\nGame notes:\n${notes.join('\n')}` : '',
    session.sessionNotes ? `\nCoach conclusion:\n${session.sessionNotes}` : '',
    '',
    session.status === 'Shared'
      ? 'Status: shared with management.'
      : session.status === 'Reviewed'
        ? 'Status: reviewed by coach; ready to share.'
        : 'Status: requires coach review before sharing.',
  ]
    .filter((line) => line !== '')
    .join('\n');
}

type PlayerLineup = Partial<Record<ScrimRole, string>>;

function buildPatchHistory(sessions: ScrimSession[]) {
  const seen = new Set<string>();

  return [...sessions]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((session) => session.patch.trim())
    .filter((patch) => {
      if (!patch) return false;
      const key = normalizeLookup(patch);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function buildPlayerNameHistory(
  sessions: ScrimSession[],
): Record<ScrimRole, string[]> {
  const history = Object.fromEntries(
    SCRIM_ROLES.map((role) => [role, [] as string[]]),
  ) as Record<ScrimRole, string[]>;

  sessions.forEach((session) => {
    [...session.games].reverse().forEach((game) => {
      game.players.forEach((player) => {
        const name = player.playerName.trim();
        if (!name) return;
        const alreadyStored = history[player.role].some(
          (candidate) => normalizeLookup(candidate) === normalizeLookup(name),
        );
        if (!alreadyStored) history[player.role].push(name);
      });
    });
  });

  return history;
}

function lineupFromGame(game: ScrimGame): PlayerLineup {
  return game.players.reduce<PlayerLineup>((lineup, player) => {
    const name = player.playerName.trim();
    if (name) lineup[player.role] = name;
    return lineup;
  }, {});
}

function findLatestLineup(sessions: ScrimSession[]): PlayerLineup {
  const lineup: PlayerLineup = {};

  for (const session of sessions) {
    for (let index = session.games.length - 1; index >= 0; index -= 1) {
      for (const player of session.games[index].players) {
        const name = player.playerName.trim();
        if (name && !lineup[player.role]) lineup[player.role] = name;
      }
      if (SCRIM_ROLES.every((role) => Boolean(lineup[role]))) return lineup;
    }
  }

  return lineup;
}

function findLineupForGame(
  session: ScrimSession,
  gameId: string,
  sessions: ScrimSession[],
): PlayerLineup {
  const lineup: PlayerLineup = {};
  const currentIndex = session.games.findIndex((game) => game.id === gameId);

  for (let index = currentIndex - 1; index >= 0; index -= 1) {
    const previous = lineupFromGame(session.games[index]);
    SCRIM_ROLES.forEach((role) => {
      if (!lineup[role] && previous[role]) lineup[role] = previous[role];
    });
  }

  const historical = findLatestLineup(
    sessions.filter((candidate) => candidate.id !== session.id),
  );
  SCRIM_ROLES.forEach((role) => {
    if (!lineup[role] && historical[role]) lineup[role] = historical[role];
  });

  return lineup;
}

function fillPlayerNames(
  game: ScrimGame,
  lineup: PlayerLineup,
  overwrite: boolean,
) {
  let count = 0;
  const players = game.players.map((player) => {
    const nextName = lineup[player.role]?.trim();
    if (!nextName || (!overwrite && player.playerName.trim())) return player;
    if (player.playerName.trim() === nextName) return player;
    count += 1;
    return { ...player, playerName: nextName };
  });

  return { game: { ...game, players }, count };
}

function assignHeroesByRole(game: ScrimGame) {
  let players = game.players.map((player) => ({ ...player }));
  const usedHeroes = new Set(
    players.map((player) => normalizeLookup(player.hero)).filter(Boolean),
  );
  const remainingHeroes = game.ourPicks.filter(
    (hero) => !usedHeroes.has(normalizeLookup(hero)),
  );
  const blankRoles = players
    .filter((player) => !player.hero.trim())
    .map((player) => player.role);
  const candidates = remainingHeroes.map((heroName) => {
    const hero = HERO_DATA.find(
      (candidate) =>
        normalizeLookup(candidate.name) === normalizeLookup(heroName),
    );
    const roles = hero
      ? blankRoles.filter((role) =>
          hero.laneRecommendation.some(
            (lane) => normalizeLookup(lane) === normalizeLookup(role),
          ),
        )
      : blankRoles;
    return { heroName, heroKey: normalizeLookup(heroName), roles };
  });
  const matchings: Array<Map<string, ScrimRole>> = [];

  function findMatchings(
    index: number,
    usedRoles: Set<ScrimRole>,
    matching: Map<string, ScrimRole>,
  ) {
    if (index === candidates.length) {
      matchings.push(new Map(matching));
      return;
    }

    const candidate = candidates[index];
    candidate.roles.forEach((role) => {
      if (usedRoles.has(role)) return;
      usedRoles.add(role);
      matching.set(candidate.heroKey, role);
      findMatchings(index + 1, usedRoles, matching);
      matching.delete(candidate.heroKey);
      usedRoles.delete(role);
    });
  }

  findMatchings(0, new Set<ScrimRole>(), new Map<string, ScrimRole>());

  const forcedAssignments = new Map<ScrimRole, string>();
  if (matchings.length > 0) {
    candidates.forEach((candidate) => {
      const role = matchings[0].get(candidate.heroKey);
      if (
        role &&
        matchings.every(
          (matching) => matching.get(candidate.heroKey) === role,
        )
      ) {
        forcedAssignments.set(role, candidate.heroName);
      }
    });
  }

  players = players.map((player) => {
    if (player.hero.trim()) return player;
    const heroName = forcedAssignments.get(player.role);
    return heroName ? { ...player, hero: heroName } : player;
  });
  const assigned = forcedAssignments.size;

  return {
    players,
    assigned,
    unresolved: Math.max(remainingHeroes.length - assigned, 0),
  };
}

function normalizeLookup(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

interface OpponentDashboardRow {
  name: string;
  sessions: number;
  games: number;
  wins: number;
  averageDuration: number;
  firstTurtleRate: number;
  topPicks: string[];
  topBans: string[];
  ourPicks: string[];
}

function buildOpponentDashboard(
  sessions: ScrimSession[],
): OpponentDashboardRow[] {
  const groups = new Map<string, ScrimSession[]>();

  sessions.forEach((session) => {
    const name = session.opponent.trim();
    if (!name) return;
    const key = name.toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), session]);
  });

  return [...groups.values()]
    .map((group) => {
      const games = group.flatMap((session) => session.games);
      const recordedFirstTurtles = games.filter(
        (game) => game.firstTurtle !== 'None',
      );
      return {
        name: group[0].opponent,
        sessions: group.length,
        games: games.length,
        wins: games.filter((game) => game.result === 'Win').length,
        averageDuration:
          games.reduce((sum, game) => sum + game.durationMinutes, 0) /
          Math.max(games.length, 1),
        firstTurtleRate:
          safeRate(
            recordedFirstTurtles.filter(
              (game) => game.firstTurtle === 'Opponent',
            ).length,
            recordedFirstTurtles.length,
          ) * 100,
        topPicks: topValues(games.flatMap((game) => game.enemyPicks), 5),
        topBans: topValues(games.flatMap((game) => game.enemyBans), 5),
        ourPicks: topValues(games.flatMap((game) => game.ourPicks), 5),
      };
    })
    .sort((a, b) => b.games - a.games);
}
