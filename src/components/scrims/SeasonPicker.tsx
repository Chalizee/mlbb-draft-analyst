import { Glyph } from '@/components/ChalizeMark';
import { CURRENT, seasons, seasonTitle, sessionTotals, type Season } from '@/lib/seasons';
import type { ScrimSession } from '@/lib/scrimDatabase';
import styles from './SeasonPicker.module.css';

type Props = {
  value: Season;
  sessions: ScrimSession[];
  onChange: (season: Season) => void;
  disabled?: boolean;
  staff?: boolean;
};

export default function SeasonPicker({ value, sessions, onChange, disabled, staff }: Props) {
  const totals = sessionTotals(sessions);
  return (
    <div className={styles.bar}>
      <div className={styles.options} role="group" aria-label="Musim MAL">
        {seasons.map((season) => {
          const row = totals[season];
          return (
            <button
              type="button"
              key={season}
              aria-pressed={season === value}
              disabled={disabled}
              onClick={() => { if (season !== value) onChange(season); }}
            >
              <span>{seasonTitle[season]}<small>{season === CURRENT ? 'Aktif' : 'Arsip'}</small></span>
              <span>{row.sessions} sesi · {row.games} game</span>
            </button>
          );
        })}
      </div>
      {value !== CURRENT && (
        <div className={styles.notice} role="status">
          <Glyph name="shield" size={17} />
          {staff ? 'Catatan staf musim ini terpisah dari Season 7.' : 'Arsip hanya bisa dibaca. Pilih Season 7 untuk scrim baru.'}
        </div>
      )}
    </div>
  );
}
