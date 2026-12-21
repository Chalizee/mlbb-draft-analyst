import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Glyph } from '@/components/ChalizeMark';
import {
  checkAnchors, parseVideoTime, parseYouTube, setVideo, videoClock, videoCue, videoUrl,
} from '@/lib/coachVideo';
import type { ScrimSession } from '@/lib/scrimDatabase';
import type { Moment } from '@/lib/coaching';
import { Field, type Board } from './ui';

export function VodAction({ board: b, moment, start }: {
  board: Board; moment: Moment; start?: number;
}) {
  const { sessionId, gameId } = moment;
  if (!gameId || !b.sessions.some((s) => s.id === sessionId && s.games.some((g) => g.id === gameId))) return null;
  const source = b.videos.find((v) => v.recording?.sessionId === sessionId)
    ?.recording?.games.find((v) => v.gameId === gameId);
  const cue = videoCue(source, start ?? moment.sec - 30);
  return <div className="vod-controls">
    {cue && <a className="vod-play" href={cue.href} target="_blank" rel="noopener noreferrer"
      title="Buka momen di YouTube"><Glyph name="film" size={16} /> Buka VOD · {videoClock(cue.at)}</a>}
    <button type="button" onClick={() => b.syncVideo(gameId)}>
      {cue ? 'Atur sinkron' : 'Hubungkan VOD'}
    </button>
  </div>;
}

export function SyncDialog({ board: b, session, gameId, close, error }: {
  board: Board; session: ScrimSession; gameId: string; close: () => void; error: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const saved = b.videos.find((v) => v.recording?.sessionId === session.id);
  const games = saved?.recording?.games || [];
  const current = games.find((v) => v.gameId === gameId);
  const prior = games.at(-1);
  const number = session.games.find((g) => g.id === gameId)?.number;
  const [url, setUrl] = useState(() => videoUrl(current?.videoId || prior?.videoId || ''));
  const [points, setPoints] = useState(() => current?.anchors.map((p) => ({
    game: videoClock(p.game), video: videoClock(p.video),
  })) || [{ game: '00:00', video: '' }]);
  const [message, setMessage] = useState('');
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  function change() {
    b.change();
    setMessage('');
  }
  function updateUrl(value: string) {
    const parsed = parseYouTube(value);
    const previous = parseYouTube(url);
    setUrl(value);
    if (parsed && parsed.at !== null) {
      setPoints([{ game: '00:00', video: videoClock(parsed.at) }]);
    } else if (previous && previous.videoId !== parsed?.videoId) {
      setPoints([{ game: '00:00', video: '' }]);
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    const video = parseYouTube(url);
    if (!video) return setMessage('Masukkan link HTTPS dari youtube.com atau youtu.be.');
    const anchors = points.map((p) => ({
      game: parseVideoTime(p.game) ?? -1, video: parseVideoTime(p.video) ?? -1,
    }));
    const invalid = checkAnchors(anchors);
    if (invalid) return setMessage(invalid);
    if (games.some((g) => g.gameId !== gameId && g.videoId === video.videoId &&
        g.anchors[0]?.video === anchors[0].video)) {
      return setMessage('Game lain di video ini sudah memakai waktu mulai yang sama. Cek kembali posisi 00:00.');
    }
    const next = setVideo(session, gameId, { gameId, videoId: video.videoId, anchors }, saved);
    if (await b.edit(next)) close();
  }
  async function unlink() {
    if (window.confirm('Lepas tautan VOD game ini? Timeline dan video tetap utuh.') &&
        await b.edit(setVideo(session, gameId, null, saved))) close();
  }
  return <dialog className="vod-modal" ref={ref} aria-labelledby="vod-title"
    onCancel={(e) => { e.preventDefault(); if (!b.saving) close(); }}>
    <form onSubmit={submit} onChange={change}>
      <fieldset className="cs-body" disabled={b.saving}>
        <div className="cs-form">
          <div>
            <div className="cs-line">{session.opponent} · G{number} · Khusus staf</div>
            <h2 id="vod-title">Sinkronkan VOD</h2>
            <p>Di rekaman YouTube, cari saat timer game menunjukkan 00:00.
              Salin link dengan waktu mulai atau isi posisi videonya sekali.</p>
          </div>
          <Field label="Link YouTube">
            <input value={url} onChange={(e) => updateUrl(e.target.value)} autoComplete="off" required
              placeholder="https://www.youtube.com/live/…" />
          </Field>
          {!current && prior && <p>Link terakhir di sesi ini sudah terisi. Cek waktu mulai game yang baru.</p>}
          {points.map((point, i) => <div key={i} className="vod-point">
            <Field label={i === 0 ? 'Awal game' : 'Jam game setelah pause'}>
              <input value={point.game} readOnly={!i} required placeholder="mm:ss"
                onChange={(e) => setPoints(points.map((p,j) => i === j ? {...p, game:e.target.value} : p))} />
            </Field>
            <Field label={i === 0 ? 'Posisi video' : 'Video setelah pause'}>
              <input required value={point.video} placeholder="hh:mm:ss"
                onChange={(e) => setPoints(points.map((p,j) => i === j ? {...p, video:e.target.value} : p))} />
            </Field>
            {i > 0 && <button type="button" aria-label={'Hapus titik ' + i}
              onClick={() => { change(); setPoints(points.filter((_,j) => j !== i)); }}>×</button>}
          </div>)}
          <div><button type="button" onClick={() => {
            change();
            setPoints([...points, {game:'',video:''}]);
          }}>+ Titik setelah pause</button></div>
          <p>Gunakan mm:ss atau hh:mm:ss. Staf menyimpan ID video dan posisi waktu. Video tetap di YouTube.</p>
          {(message || error) && <p role="alert">{message || error}</p>}
          <div className="cs-actions">
            {current && <button type="button" onClick={unlink}>Lepas VOD</button>}
            <button type="button" onClick={close}>Batal</button>
            <button type="submit" className="cs-main">{b.saving ? 'Menyimpan…' : 'Simpan VOD'}</button>
          </div>
        </div>
      </fieldset>
    </form>
  </dialog>;
}
