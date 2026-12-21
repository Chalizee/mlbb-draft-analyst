'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { correctionCases, recommend, referenceDate } from '@/lib/coachInsights';
import { Dashboard, PlayerLearning } from './dashboard';
import { SyncDialog } from './video';
import ChalizeMark, { Glyph } from '@/components/ChalizeMark';
import SeasonPicker from '@/components/scrims/SeasonPicker';
import {
  CURRENT, seasonForGame, seasonFromSearch, seasonOf, staffItemForSeason, workspacePath, type Season,
} from '@/lib/seasons';
import {
  listScrimSessions,
  resolveScrimAccess,
  type ScrimAccess,
  type ScrimSession,
} from '@/lib/scrimDatabase';
import { canCoach, concepts, monday, roles, shift, todayMYT, type Item } from '@/lib/coaching';
import { loadCoaching, saveCoaching } from '@/lib/coachingStore';
import { isTriage } from '@/lib/autoAnalyst';
import { Analyst } from './analyst';
import { Blank, type Board, type Tab, tabs } from './ui';
import { ReviewRoom } from './review';
import { Training } from './training';
import { Tracker, Retest } from './tracker';
import { MatchDay } from './brief';
import './staff.css';

type Seed = {
  access: ScrimAccess;
  items: Item[];
  sessions: ScrimSession[];
  today: string;
  initial: string;
  firstTab: Tab;
  season: Season;
};

export default function StaffWorkspace({ overview }: { overview?: ReactNode }) {
  const [seed, setSeed] = useState<Seed>();
  const [error, setError] = useState('');
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    let disposed = false;
    async function start() {
      const access = await resolveScrimAccess();
      if (!canCoach(access)) {
        if (!disposed) setBlocked(true);
        return;
      }
      const [sessions, items] = await Promise.all([listScrimSessions(access), loadCoaching(access)]);
      const hash = new URLSearchParams(location.hash.slice(1));
      const initial = hash.get('game') || hash.get('analyst') || hash.get('item') || '';
      const firstTab = hash.has('game') ? 'Review scrim' : hash.has('analyst') ? 'Auto Analyst'
        : tabs.find((t) => t === hash.get('tab')) || 'Dashboard';
      const season = seasonForGame(sessions, initial, seasonFromSearch(location.search));
      if (!disposed) setSeed({ access, sessions, items, today: todayMYT(), initial, firstTab, season });
    }
    start().catch(() => {
      if (!disposed) setError('Data belum bisa dimuat. Periksa koneksi atau akses tim.');
    });
    return () => {
      disposed = true;
    };
  }, []);
  if (seed) return <Workspace seed={seed} overview={overview} />;
  if (overview && (blocked || error)) return overview;
  return (
    <div className="scrim-page cs">
      <Blank title={blocked ? 'Khusus staf' : error || 'Membuka Staff Room…'}>
        {blocked ? (
          <>
            <p>Hanya owner dan editor workspace yang bisa membaca evaluasi.</p>
            <Link href="/scrims">Kembali ke Scrims</Link>
          </>
        ) : error ? (
          <button onClick={() => location.reload()}>Coba lagi</button>
        ) : null}
      </Blank>
    </div>
  );
}

function startWeek(seed: Seed, season: Season, gameId = '') {
  const matches = seed.sessions.filter((s) => seasonOf(s) === season);
  const date = gameId && matches.find((s) => s.games.some((g) => g.id === gameId))?.date;
  const last = season !== CURRENT && matches.map((s) => s.date).filter(Boolean).sort().at(-1);
  return monday(date || last || seed.today);
}

function Workspace({ seed, overview }: { seed: Seed; overview?: ReactNode }) {
  const router = useRouter();
  const [sync, setSync] = useState('');
  const [today, setToday] = useState(seed.today);
  useEffect(() => {
    const tick = window.setInterval(() => setToday(todayMYT()), 60000);
    return () => window.clearInterval(tick);
  }, []);
  const [season, setSeason] = useState(seed.season);
  const [allItems, setItems] = useState(seed.items);
  const sessions = useMemo(() => seed.sessions.filter((s) => seasonOf(s) === season), [seed.sessions, season]);
  const items = allItems.filter((i) => seasonOf(i) === season);

  const [tab, setTab] = useState<Tab>(overview ? 'Dashboard' : seed.firstTab);
  const [jump, setJump] = useState(seed.initial);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState('');
  const dirty = useRef(false);
  const lock = useRef(false);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const plans = items.filter((i) => i.kind === 'plan');
  const allReviews = items
    .filter((i) => i.kind === 'review')
    .sort(
      (a, b) => b.moment.date.localeCompare(a.moment.date) || b.updatedAt.localeCompare(a.updatedAt),
    );
  // Trade, Ignore and reopened suggestions are not assessed opportunities.
  const reviews = allReviews.filter((r) => !isTriage(r));
  const asOf = referenceDate(season === CURRENT, today, sessions, reviews);
  const practice = new Date(asOf + 'T00:00:00Z').getUTCDay() === 0 ? shift(asOf, 1) : asOf;
  const cases = correctionCases(reviews, asOf);
  const advice = recommend(cases, plans.find((p) => p.week === monday(practice)), asOf);
  const [week, setWeek] = useState(() => seed.initial === 'suggest' ? monday(practice) :
    startWeek(seed, seed.season, seed.initial));
  const plan = plans.find((p) => p.week === week);
  const allBriefs = items.filter((i) => i.kind === 'brief');
  const briefs = allBriefs.filter((i) => !i.recording).sort((a, b) => b.date.localeCompare(a.date));
  const topics = [
    ...new Set([...plans.map((p) => p.topic), ...reviews.map((r) => r.topic), ...concepts]),
  ];
  const people = [
    ...new Set([
      ...roles,
      ...reviews.map((r) => r.who),
      ...sessions
        .slice(0, 20)
        .flatMap((s) => s.games.flatMap((g) => (g.players ?? []).map((p) => p.playerName)))
        .filter(Boolean),
    ]),
  ];

  useEffect(() => {
    function warn(e: BeforeUnloadEvent) {
      if (dirty.current || lock.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    }
    function follow(e: MouseEvent) {
      if (!(e.target instanceof Element) || !e.target.closest('a,.account-foot button') ||
          e.target.closest('a[target="_blank"]')) return;
      if (
        lock.current ||
        (dirty.current && !window.confirm('Tinggalkan perubahan yang belum disimpan?'))
      ) {
        e.preventDefault();
        e.stopPropagation();
      } else dirty.current = false;
    }
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', follow, true);
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('click', follow, true);
    };
  }, []);
  function leave() {
    if (lock.current || (dirty.current && !window.confirm('Tinggalkan perubahan yang belum disimpan?')))
      return false;
    dirty.current = false;
    setNotice('');
    setProblem('');
    return true;
  }
  async function edit(item: Item) {
    if (lock.current) return false;
    lock.current = true;
    setSaving(true);
    setProblem('');
    setNotice('');
    try {
      const updated = await saveCoaching(seed.access, staffItemForSeason(item, season));
      setItems((all) => [updated, ...all.filter((i) => i.id !== updated.id)]);
      dirty.current = false;
      setNotice(seed.access.mode === 'cloud' ? 'Tersimpan di workspace' : 'Tersimpan di browser ini');
      return true;
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Gagal menyimpan. Coba lagi.');
      return false;
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }
  function switchSeason(next: Season) {
    if (!leave()) return;
    setSeason(next);
    setWeek(startWeek(seed, next));
    setJump('');
    window.history.replaceState(window.history.state, '', overview ?
      (next === CURRENT ? '/' : '/?season=' + next) : workspacePath('/staff', next));
  }
  const board: Board = {
    season,
    sessions,
    plans,
    reviews,
    triage: allReviews.filter(isTriage),
    briefs,
    week,
    plan,
    today, asOf, practice, cases, advice,
    videos: allBriefs.filter((i) => !!i.recording),
    syncVideo(id) {
      if (dirty.current) {
        setProblem('Simpan perubahan review dulu sebelum mengatur VOD.');
        return;
      }
      if (!lock.current) setSync(id);
    },
    jump,
    saving,
    edit,
    leave,
    change() {
      dirty.current = true;
      setNotice('');
      setProblem('');
    },
    setWeek(d) {
      const w = monday(d);
      if (w !== week && leave()) setWeek(w);
    },
    go(next, id = '') {
      if (leave()) {
        if (overview) {
          router.push(workspacePath('/staff', season) + '#' + new URLSearchParams({ tab: next, item: id }));
          return;
        }
        if ((next === 'Training Plan' || next === 'Mistake Tracker') && id)
          setWeek(monday(id === 'suggest' ? practice : id));
        setJump(id);
        setTab(next);
        window.scrollTo(0, 0);
      }
    },
  };
  const icons = ['overview', 'scan', 'input', 'sessions', 'player', 'target', 'resume', 'trophy'] as const;
  const syncedSession = sessions.find((s) => s.games.some((g) => g.id === sync));
  return (
    <div className="page-wrap scrim-page cs">
      <header className="scrim-header">
        <div>
          <p className="eyebrow">
            <i aria-hidden="true" />
            SRG Academy
          </p>
          <h1>
            {overview ? <>Coach <em>Dashboard</em></> : <>Staff <em>Room</em></>}
          </h1>
          <div className="save-indicator">
            <i />
            <span>{seed.access.mode === 'cloud' ? 'Private staff' : 'Local mode'}</span>
            <small>MYT</small>
          </div>
        </div>
        <div className="team-art" aria-hidden="true">
          <ChalizeMark width={150} />
        </div>
      </header>
      <SeasonPicker value={season} sessions={seed.sessions} disabled={saving} onChange={switchSeason} staff />
      {!overview && <nav className="scrim-tabs" aria-label="Staff Room">
        {tabs.map((t, i) => (
          <button
            type="button"
            key={t}
            className={t === tab ? 'active' : ''}
            aria-pressed={t === tab}
            onClick={() => {
              if (t !== tab) board.go(t);
            }}
          >
            <Glyph name={icons[i]} size={17} />
            {t}
          </button>
        ))}
      </nav>}
      <datalist id="cs-topics">
        {topics.map((t) => (
          <option value={t} key={t} />
        ))}
      </datalist>
      <datalist id="cs-people">
        {people.map((t) => (
          <option value={t} key={t} />
        ))}
      </datalist>
      {(notice || problem) && (
        <div className="cs-toast" role={problem ? 'alert' : 'status'}>
          {problem || notice}
          <button
            aria-label="Tutup pesan"
            onClick={() => {
              setProblem('');
              setNotice('');
            }}
          >
            ×
          </button>
        </div>
      )}
      <fieldset className="cs-body" key={season} disabled={saving}>
        {overview || tab === 'Dashboard' ? <Dashboard board={board} /> : null}
        {!overview && tab === 'Player Learning' && <PlayerLearning board={board} />}
        {!overview && tab === 'Auto Analyst' && <Analyst board={board} />}
        {tab === 'Review scrim' && <ReviewRoom board={board} />}
        {tab === 'Training Plan' && <Training key={week + ':' + (plan?.revision || 0)} board={board} />}
        {tab === 'Mistake Tracker' && <Tracker board={board} />}
        {tab === 'Uji ulang' && <Retest board={board} />}
        {tab === 'Match day' && <MatchDay board={board} />}
      </fieldset>
      {overview && <details className="coach-overview"><summary>Scouting overview</summary>{overview}</details>}
      {syncedSession && <SyncDialog board={board} session={syncedSession} gameId={sync}
        error={problem} close={() => { dirty.current = false; setSync(''); setProblem(''); }} />}
    </div>
  );
}
