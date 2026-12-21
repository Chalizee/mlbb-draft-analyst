import type { ReactNode } from 'react';
import {
  pretty,
  shift,
  type Item,
  type Plan,
  type Review,
  type Brief,
  type Moment,
  timer,
} from '@/lib/coaching';
import type { ScrimSession } from '@/lib/scrimDatabase';
import type { Correction, Recommendation } from '@/lib/coachInsights';
import type { Season } from '@/lib/seasons';

export const tabs = [
  'Dashboard',
  'Auto Analyst',
  'Review scrim',
  'Training Plan',
  'Player Learning',
  'Mistake Tracker',
  'Uji ulang',
  'Match day',
] as const;
export type Tab = (typeof tabs)[number];
export type Board = {
  season: Season;
  sessions: ScrimSession[];
  plans: Plan[];
  reviews: Review[];
  triage: Review[];
  briefs: Brief[];
  videos: Brief[];
  syncVideo: (gameId: string) => void;
  asOf: string;
  practice: string;
  cases: Correction[];
  advice: Recommendation;
  week: string;
  today: string;
  saving: boolean;
  plan?: Plan;
  setWeek: (day: string) => void;
  go: (tab: Tab, id?: string) => void;
  edit: (item: Item) => Promise<boolean>;
  change: () => void;
  leave: () => boolean;
  jump: string;
};
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="cs-field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function Blank({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="cs-blank">
      <h3>{title}</h3>
      {children}
    </div>
  );
}
export function WeekPicker({ board: b }: { board: Board }) {
  return (
    <div className="cs-week">
      <button type="button" aria-label="Minggu sebelumnya" onClick={() => b.setWeek(shift(b.week, -7))}>
        ‹
      </button>
      <label>
        {pretty(b.week)} – {pretty(shift(b.week, 6))} {shift(b.week, 6).slice(0, 4)}
        <input
          aria-label="Pilih minggu"
          type="date"
          value={b.week}
          onChange={(e) => {
            if (e.target.value) b.setWeek(e.target.value);
          }}
        />
      </label>
      <button type="button" aria-label="Minggu berikutnya" onClick={() => b.setWeek(shift(b.week, 7))}>
        ›
      </button>
    </div>
  );
}
export function heading(m: Moment) {
  return [pretty(m.date), m.opponent, m.game ? 'G' + m.game : '', m.game || m.sec ? timer(m.sec) : '']
    .filter(Boolean)
    .join(' · ');
}
export function Head({
  title,
  detail,
  children,
}: {
  title: string;
  detail: string;
  children?: ReactNode;
}) {
  return (
    <header className="cs-row">
      <div>
        <h2>{title}</h2>
        <p>{detail}</p>
      </div>
      {children}
    </header>
  );
}
export function Save({ board: b, children }: { board: Board; children: ReactNode }) {
  return (
    <button type="submit" disabled={b.saving} className="cs-main">
      {b.saving ? 'Menyimpan…' : children}
    </button>
  );
}
