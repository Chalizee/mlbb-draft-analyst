type Timing = {
  elapsedSeconds: number;
  videoSeconds: number;
  check: boolean;
};
export type DeathHit = Timing & { slot: number };
export type ObjectiveHit = Timing & {
  type: 'turtle' | 'lord' | 'tower';
  side: 'Blue' | 'Red';
};
export type Hit = DeathHit | ObjectiveHit;
export class ObserverReader {
  readonly lastGood: number | null;
  readonly clock: number | null;
  readonly gaps: number;
  readonly objectives: { readonly missing: number };
  sample(frame: Uint8ClampedArray, time: number, channels?: number): Hit[];
}
export function shareGameWindow(): Promise<MediaStream>;
export function sensor(video: HTMLVideoElement): () => Uint8ClampedArray;
