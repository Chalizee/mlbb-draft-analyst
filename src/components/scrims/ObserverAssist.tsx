import { useEffect, useRef, useState } from 'react';
import { makeId, type ScrimGame } from '@/lib/scrimDatabase';
import { canCount, objectiveLabels, mergeTimeline, ourHits, previewSlots, readExport, type Candidate } from './observerEvents';
import { ObserverReader, sensor, shareGameWindow, type Hit } from './observerReader';
import { Glyph } from '../ChalizeMark';
import css from './ObserverAssist.module.css';

type Props = {
  game: ScrimGame;
  onChange: (g: ScrimGame) => void;
  buttonClass?: string;
  // The isolated demo uses a placeholder player per slot and has no database access.
  standalone?: boolean;
  openOnMount?: boolean;
  onBusy?: (busy: boolean) => void;
};
function mmss(t: number) {
  return [Math.floor(t / 60), Math.floor(t % 60)].map(n => String(n).padStart(2, '0')).join(':');
}

function explain(error: unknown) {
  if (error instanceof Error && ['NotAllowedError', 'AbortError'].includes(error.name)) {
    return 'Berbagi dibatalkan. Pilih jendela MLBB atau gunakan MP4.';
  }
  return error instanceof Error ? error.message : 'Gagal membaca layar. Coba MP4.';
}

export function reviewPendingCapture() {
  const panel = document.querySelector<HTMLDialogElement>('dialog[data-observer][data-pending="true"]');
  if (!panel) return false;
  if (!panel.open) panel.showModal();
  return true;
}

export default function ObserverAssist({
  game, onChange, buttonClass, standalone = false, openOnMount = false, onBusy,
}: Props) {
  const preview = useRef<HTMLDivElement>(null);
  const [opening, setOpening] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const filePicker = useRef<HTMLInputElement>(null);
  const release = useRef<(() => void) | null>(null);
  const [mode, setMode] = useState<'live'|'file'|null>(null);
  const [notice, setNotice] = useState('');
  const [hits, setHits] = useState<Candidate[]>([]);
  const [all, setAll] = useState<Hit[]>([]);
  const [slots, setSlots] = useState<string[]>(() => standalone ? game.players.map(p => p.id) : ['', '', '', '', '']);
  const running = mode !== null;
  const busy = running || opening || hits.length > 0;
  const selected = hits.filter(h => !h.skip).length;
  const [filter, setFilter] = useState<'Semua'|'Death'|'Objektif'>('Semua');
  const needsRoster = hits.some(h => 'slot' in h && !h.skip);
  const mapped = !needsRoster || (slots.every(Boolean) && new Set(slots).size === 5);
  const state = hits.map((h,i) => ({h,i})).filter(({h}) =>
    filter === 'Semua' || (filter === 'Death') === ('slot' in h));
  if (running) state.reverse();
  const deathCount = hits.filter(h => 'slot' in h).length;
  const manual = (Object.keys(objectiveLabels) as (keyof typeof objectiveLabels)[])
    .filter(type => hits.some(h => 'type' in h && !h.skip && h.type === type) && !canCount(game, type));
  function edit(i: number, update: (e: Candidate) => Candidate) {
    setHits(old => old.map((x, k) => k === i ? update(x) : x));
  }
  function adjust(i: number, delta: number) {
    edit(i, e => ({ ...e, elapsedSeconds: Math.max(0, Math.min(5999, e.elapsedSeconds + delta)) }));
  }
  const side = game.side;

  useEffect(() => {
    const panel = dialog.current;
    if (openOnMount && panel && !panel.open) panel.showModal();
    return () => { release.current?.(); };
  }, [openOnMount]);
  useEffect(() => {
    onBusy?.(busy);
    if (!busy) return;
    function guard(evt: BeforeUnloadEvent) {
      evt.preventDefault();
      evt.returnValue = '';
    }
    function guardNavigation(event: MouseEvent) {
      if (!(event.target instanceof Element) || !event.target.closest('.app-sidebar a, .mobile-header a, .account-foot button')) return;
      if (reviewPendingCapture()) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener('beforeunload', guard);
    document.addEventListener('click', guardNavigation, true);
    return () => {
      window.removeEventListener('beforeunload', guard);
      document.removeEventListener('click', guardNavigation, true);
    };
  }, [busy, onBusy]);

  async function start(file?: File) {
    if (release.current || busy) return;
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.disablePictureInPicture = true;
    video.setAttribute('aria-label', 'Preview observer');
    preview.current?.replaceChildren(video);
    let stream: MediaStream | undefined;
    let timer: number | undefined;
    let url = '';
    let cancelled = false;
    const detector = new ObserverReader();
    function cleanup() {
      cancelled = true;
      window.clearInterval(timer);
      stream?.getTracks().forEach(track => {
        track.onended = null;
        track.stop();
      });
      video.onerror = video.onended = null;
      video.pause();
      video.remove();
      video.srcObject = null;
      video.removeAttribute('src');
      if (url) URL.revokeObjectURL(url);
      release.current = null;
    }
    function finish(message: string) {
      if (cancelled) return;
      cleanup();
      setMode(null);
      setNotice(message);
    }
    function end() {
      finish(detector.clock === null ? 'Jam belum terbaca. Cek layout observer 16:9.' :
        'Selesai · ' + detector.gaps + ' jeda pembacaan. ' +
        (detector.objectives.missing ? detector.objectives.missing + ' perubahan skor tanpa waktu pasti dilewati. ' : '') +
        'Periksa momen sebelum menyimpan.');
    }
    release.current = cleanup;
    setFilter('Semua');
    setMode(file ? 'file' : 'live');
    setAll([]);
    setNotice(file ? 'Membuka rekaman di browser…' : 'Pilih jendela game 16:9. Audio tidak direkam.');
    try {
      video.onerror = () => finish('Gagal membuka video. Gunakan MP4 H.264.');
      video.onended = end;
      if (file) {
        url = URL.createObjectURL(file);
        video.src = url;
      } else {
        stream = await shareGameWindow();
        if (cancelled) { stream.getTracks().forEach(t => t.stop()); return; }
        stream.getVideoTracks()[0].onended = end;
        video.srcObject = stream;
      }
      await video.play();
      if (cancelled) return;
      const read = sensor(video);
      let last = -1;
      timer = window.setInterval(() => {
        if (cancelled || video.readyState < 2 || !video.videoWidth) return;
        const t = video.currentTime;
        if (t - last < 0.21) return;
        last = t;
        try {
          const events = detector.sample(read(), t);
          const batch = ourHits(events, side);
          if (events.length) setAll(old => [...old, ...events]);
          if (batch.length) setHits(old => [...old, ...batch]);
          const locked = detector.lastGood !== null && t - detector.lastGood < 1.5;
          const clock = locked && detector.clock !== null ? 'Game ' + mmss(detector.clock) : 'Mencari jam game';
          const progress = file ? 'Video ' + mmss(t) + ' / ' + mmss(video.duration) + ' · ' : '';
          setNotice(progress + clock + ' · ' + detector.gaps + ' jeda');
        } catch (error) { finish(explain(error)); }
      }, 55);
    } catch (error) { finish(explain(error)); }
  }

  async function importFile(file: File) {
    if (busy || release.current) return;
    try {
      if (file.size > 1_000_000) throw new Error('Gunakan ekspor JSON dari tracker.');
      setOpening(true);
      const text = await file.text();
      if (release.current) return;
      const entries = readExport(text, side);
      if (standalone && entries.length) {
        onChange({ ...game, players: previewSlots(text, game, entries) });
      }
      setAll([]);
      setFilter('Semua');
      setHits(entries);
      setNotice(entries.length ? 'Impor selesai. Periksa nama, waktu dan side.' : 'Tidak ada momen untuk ' + side + '.');
    } catch (error) { setNotice(explain(error)); }
    finally { setOpening(false); }
  }

  function save() {
    if (running || !selected || !mapped) return;
    try {
      const next = mergeTimeline(game, slots, hits, () => makeId('live-event'), new Date().toISOString());
      const n = (next.liveEvents?.length ?? 0) - (game.liveEvents?.length ?? 0);
      if (n > 0) onChange(next);
      setHits([]);
      setAll([]);
      setNotice(n + ' ditambahkan ke timeline. ' + (selected - n) + ' duplikat dilewati.');
    } catch (error) { setNotice(explain(error)); }
  }

  const panel = <>
    <div className={css.actions}>
      <h2><Glyph name="scan" size={23} /> Auto Tracking</h2>
      {!standalone && <button type="button" onClick={() => dialog.current?.close()}>Minimize</button>}
    </div>
    {!standalone && <div className={css.sideBar}>
      <strong>Game {game.number} · Side tim</strong>
      <div>
        {(['Blue', 'Red'] as const).map(value => (
          <button type="button" key={value} aria-pressed={value === side} disabled={busy}
            onClick={() => {
              if (value === side) return;
              setSlots(['', '', '', '', '']);
              setNotice('');
              setAll([]);
              onChange({ ...game, side: value });
            }}>{value}</button>
        ))}
      </div>
    </div>}
    <p>Pilih jendela Mobile Legends di Google Play Games atau rekaman satu game (16:9). Biarkan tab terlihat saat melacak. Video dan audio tidak diunggah.</p>
    <div className={css.sources}>
      {running
        ? <button type="button" onClick={() => {release.current?.();setMode(null);setNotice('Dihentikan. Cek momen yang sudah terbaca.');}}>Hentikan</button>
        : <>
          <button type="button" className={css.primary} disabled={busy} onClick={() => void start()}><Glyph name="window" /> Lacak jendela MLBB</button>
          <button type="button" disabled={busy} onClick={() => filePicker.current?.click()}><Glyph name="film" /> Pilih MP4</button>
          <button type="button" disabled={busy} onClick={() => picker.current?.click()}>Impor JSON</button>
        </>}
      <input hidden type="file" aria-label="Pilih rekaman" accept=".mp4,video/mp4,video/webm" ref={filePicker} onChange={e => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (f) void start(f);
      }} />
      <input hidden type="file" aria-label="Pilih data tracker" accept=".json,application/json" ref={picker} onChange={e => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (f) void importFile(f);
      }} />
    </div>
    <div ref={preview} className={css.feed} hidden={!running} />
    {notice && <div role="status" className={css.status}>{notice}</div>}
    {(running || all.length > 0) && <div className={css.results}>
      <b>Blue · {all.filter(h => 'slot' in h && h.slot < 5).length} death</b>
      <b>Red · {all.filter(h => 'slot' in h && h.slot >= 5).length} death</b>
      <b>{all.filter(h => !('slot' in h)).length} objektif</b>
    </div>}
    {!standalone && <>
      <p>Urutkan pemain dari atas ke bawah sesuai panel {side === 'Blue' ? 'kiri' : 'kanan'} di layar observer. Bisa diisi setelah game.</p>
      <div className={css.slots}>
      {slots.map((id, index) => (
        <label key={index}>
          {side === 'Blue' ? 'Kiri' : 'Kanan'} {index + 1}
          <select value={id} onChange={e => {
            const value = e.target.value;
            setSlots(old => old.map((item,i) => i === index ? value : item));
          }}>
            <option value="">Pilih pemain</option>
            {game.players.map(p => <option key={p.id} value={p.id} disabled={slots.includes(p.id) && p.id !== id}>
              {p.playerName || p.role}{p.hero ? ' · ' + p.hero : ''}
            </option>)}
          </select>
        </label>
      ))}
      </div>
    </>}
    {hits.length > 0 && <>
      <div className={css.filters} aria-label="Filter hasil">
        {(['Semua','Death','Objektif'] as const).map((label,i) =>
          <button key={label} type="button" aria-pressed={filter === label} onClick={() => setFilter(label)}>
            {label} {[hits.length,deathCount,hits.length - deathCount][i]}
          </button>)}
      </div>
      <div className={css.queue}>
        {!state.length && <p>Belum ada momen di filter ini.</p>}
        {state.map(({h,i}) => {
          const stamp = mmss(h.elapsedSeconds);
          const name = 'slot' in h ? game.players.find(p => p.id === slots[h.slot]) : null;
          const label = 'slot' in h ? name?.playerName || name?.role || h.sourceName || 'Pilih pemain'
            : objectiveLabels[h.type];
          return <div className={css.row} key={i} data-skip={!!h.skip}>
            <label>
              <input type="checkbox" checked={!h.skip} onChange={() => edit(i,x => ({...x,skip:!x.skip}))}/>
              <time>{stamp}</time>
              <span>{'slot' in h && <small>#{h.slot + 1} </small>}{label}
                {h.check && <small className={css.check}>Cek waktu</small>}</span>
            </label>
            {'type' in h && <button type="button" data-side={h.side} disabled={running}
              aria-label={'Ganti side ' + label + ' ' + stamp + ', sekarang ' + h.side}
              title="Ganti side yang mengambil objektif"
              onClick={() => edit(i,x => 'side' in x ? {...x,side:x.side === 'Blue' ? 'Red' : 'Blue'} : x)}>
              {h.side}
            </button>}
            {!running && <div className={css.adjust}>
              <button type="button" disabled={h.elapsedSeconds === 0} aria-label={'Mundurkan ' + label + ' ' + stamp} onClick={() => adjust(i,-1)}>−1s</button>
              <button type="button" disabled={h.elapsedSeconds >= 5999} aria-label={'Majukan ' + label + ' ' + stamp} onClick={() => adjust(i,1)}>+1s</button>
            </div>}
          </div>;
        })}
      </div>
    </>}
    <p>Timeline mencatat death tim {side} serta Turtle, Lord, dan turret kedua tim. Skor kill dan KDA tetap dari screenshot.</p>
    {!mapped && <p className={css.check}>Lengkapi urutan lima pemain untuk menyimpan death.</p>}
    {!!manual.length && <p className={css.check}>Total manual {manual.map(k => objectiveLabels[k]).join(', ')} dipertahankan. Hanya waktunya yang disimpan.</p>}
    {!!hits.length && !running && <p>Klik Blue atau Red untuk koreksi side. Semua yang dicentang ikut disimpan, termasuk di filter lain.</p>}
    <div className={css.actions}>
      <button type="button" disabled={running || !hits.length} onClick={() => {
        if (window.confirm('Buang daftar yang belum disimpan?')) {setHits([]);setAll([]);setNotice('');}
      }}>Buang</button>
      <button type="button" className={css.primary} disabled={running || !mapped || !selected} onClick={save}>
        Simpan {selected} ke timeline
      </button>
    </div>
  </>;
  if (standalone) return <section className={css.inline}>{panel}</section>;
  return (
    <>
      <button type="button" className={[css.trigger,buttonClass].filter(Boolean).join(' ')} aria-label="Auto Tracking" data-active={busy} onClick={() => dialog.current?.showModal()}>
        <Glyph name="scan" size={15} />{running ? (mode === 'file' ? 'MP4 ' : 'LIVE ') : 'AUTO '}{hits.length || ''}
      </button>
      <dialog ref={dialog} data-observer="" data-pending={busy} className={css.dialog} aria-label="Auto Tracking">
        {panel}
      </dialog>
    </>
  );
}
