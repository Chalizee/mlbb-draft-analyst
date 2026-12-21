import type { Brief } from './coaching';
import type { ScrimSession } from './scrimDatabase';

export type Anchor = { game: number; video: number };
export type GameVideo = { gameId: string; videoId: string; anchors: Anchor[] };
export type SessionVideo = { sessionId: string; games: GameVideo[] };

const idPattern = /^[a-zA-Z0-9_-]{11}$/;
const maxSeconds = 100 * 3600;
const seconds = (n: number) => Number.isInteger(n) && n >= 0 && n < maxSeconds;

export function videoClock(value: number) {
  const padded = (n: number) => String(Math.floor(n)).padStart(2, '0');
  return (value >= 3600 ? padded(value / 3600) + ':' : '') +
    padded(value / 60 % 60) + ':' + padded(value % 60);
}

export function parseVideoTime(raw: string) {
  const m = /^(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)$/.exec(raw.trim());
  if (!m || (m[1] && Number(m[2]) >= 60)) return null;
  const n = Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return seconds(n) ? n : null;
}

function parseStart(value: string) {
  if (/^\d+$/.test(value)) return seconds(+value) ? +value : null;
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
  if (!m || !value) return parseVideoTime(value);
  const n = Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
  return seconds(n) ? n : null;
}

// Discard tracking, playlist and share tokens. Never use a pasted URL as the target.
export function parseYouTube(raw: string) {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    const [path, id, ...rest] = url.pathname.split('/').filter(Boolean);
    if (rest.length) return null;
    const full = ['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname);
    const videoId = url.hostname === 'youtu.be' && !id ? path :
      full && path === 'watch' && !id ? url.searchParams.get('v') :
      full && ['live', 'embed', 'shorts'].includes(path) ? id : null;
    if (!videoId || !idPattern.test(videoId)) return null;
    const start = url.searchParams.get('t') ?? url.searchParams.get('start') ??
      new URLSearchParams(url.hash.slice(1)).get('t');
    return { videoId, at: start === null ? null : parseStart(start) };
  } catch {
    return null;
  }
}

export function videoUrl(videoId: string, at?: number) {
  if (!idPattern.test(videoId) || (at !== undefined && !seconds(at))) return '';
  return 'https://www.youtube.com/watch?v=' + videoId + (at === undefined ? '' : '&t=' + at + 's');
}

export function checkAnchors(points: Anchor[]) {
  if (!points.length || points[0].game !== 0) return 'Isi posisi video saat game mulai di 00:00.';
  for (const [i, p] of points.entries()) {
    if (!seconds(p.game) || !seconds(p.video)) return 'Cek format waktu. Pakai mm:ss atau hh:mm:ss.';
    const prev = points[i - 1];
    if (prev && (p.game <= prev.game || p.video - prev.video < p.game - prev.game))
      return 'Urutkan waktu game. Jarak waktu video harus mencakup waktu game dan pause.';
  }
  return '';
}

export function videoCue(source: GameVideo | undefined, startInGame: number) {
  if (!source || !Array.isArray(source.anchors) || checkAnchors(source.anchors) ||
      !Number.isFinite(startInGame)) return null;
  const start = Math.max(0, Math.floor(startInGame));
  const anchor = source.anchors.filter((p) => p.game <= start).at(-1)!;
  const at = anchor.video + start - anchor.game;
  const href = videoUrl(source.videoId, at);
  return href ? { at, href } : null;
}

// Use an internal session brief so viewer-facing Shared scrims and backups never carry VOD links.
export function setVideo(s: ScrimSession, gameId: string, source: GameVideo | null, item?: Brief): Brief {
  if (!s.games.some((g) => g.id === gameId) || (item && item.recording?.sessionId !== s.id) ||
      (source && (source.gameId !== gameId || !videoUrl(source.videoId) || checkAnchors(source.anchors))))
    throw Error('Periksa sesi, game dan titik sinkron.');
  const games = (item?.recording?.games || []).filter((r) => r.gameId !== gameId);
  if (source) games.push(source);
  return {
    id: 'vod:' + s.id, kind: 'brief', opponent: s.opponent, date: s.date, evidence: '', plans: [],
    revision: item?.revision ?? 0, season: s.season, updatedAt: '',
    recording: { sessionId: s.id, games },
  };
}
