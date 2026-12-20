import Image from 'next/image';

export default function ChalizeMark({ width = 44 }: { width?: number }) {
  return <Image src="/images/srg.webp" alt="Selangor Red Giants" width={width} height={Math.round(width * 595 / 640)} unoptimized />;
}

const paths = {
  overview: 'M3 3h7v9H3zM14 3h7v5h-7zM3 16h7v5H3zM14 12h7v9h-7z',
  scout: 'M20 20l-4-4M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM7 11h1.7l1.4-3 1.4 5 1.3-2H15',
  scrims: 'M4 20l4-4m-4-2 6 6M7 13l10-10h4v4L11 17m4-2 5 5m-6 0 6-6M9 7 5 3H2v4l4 4',
  sessions: 'M4 5h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm4-3v6m8-6v6M3 11h18m-14 4h2m3 0h2',
  input: 'M7 4h-2a2 2 0 0 0-2 2v14a1 1 0 0 0 1 1h10m3-12V6a2 2 0 0 0-2-2h-2M7 2h6v5H7zM7 11h5m-5 4h3m2 6 1-4 7-7 3 3-7 7-4 1Z',
  player: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1',
  team: 'M12 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM2 20v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1m1-15a3.5 3.5 0 0 1 0 6.7m2 2.5c3 1 4 2.5 4 5.8',
  target: 'M21 12a9 9 0 1 1-9-9M17 12a5 5 0 1 1-5-5m0 5 9-9m-4 0v4h4',
  scan: 'M3 8V5q0-2 2-2h3m8 0h3q2 0 2 2v3M3 16v3q0 2 2 2h3m8 0h3q2 0 2-2v-3M2 12h5l2-4 4 8 3-6 1 2h5',
  trophy: 'M6 4h12v5a6 6 0 0 1-12 0V4Zm0 2H2v1c0 3 2 5 5 5m11-6h4v1c0 3-2 5-5 5m-5 3v5m-5 1h10',
  download: 'M12 2v13m-5-5 5 5 5-5M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4',
  resume: 'M5 4v5h5M5 9a8 8 0 1 1 0 7m7-9v5l3 2',
  next: 'M9 6l6 6-6 6',
  back: 'M20 12H4m7-7-7 7 7 7',
  trash: 'M3 6h18M6 6l1 15h10l1-15m-9 0V3h6v3m-5 4v7m4-7v7',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
  plus: 'M12 4v16M4 12h16',
  window: 'M3 4h18v12H3zM12 16v4m-5 0h10',
  film: 'M3 4h18v16H3zM6 4v16M18 4v16M3 9h3m-3 6h3m12-6h3m-3 6h3M10 9l4 3-4 3V9Z',
  shield: 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5l-8-3ZM8 12l3 3 5-6',
};

export type GlyphName = keyof typeof paths;
export function Glyph({ name, size = 18 }: { name: GlyphName; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}
