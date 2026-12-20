// Read the observer HUD, never the underlying game. The first 514 rows are the
// original clock + player strips, followed by 48 rows of counters and the banner.
const counterLayout = [
  ['lord', 'Blue', 18], ['tower', 'Blue', 103],
  ['tower', 'Red', 142], ['lord', 'Red', 223],
];

// Zero-mean correlation uses the same glyphs as the game clock. The counters
// are translucent and sit on top of a changing background.
function normalize(a) {
  let sum = 0, norm = 0;
  for (const v of a) sum += v;
  const mean = sum / a.length;
  for (let i = 0; i < a.length; i++) {
    a[i] -= mean;
    norm += a[i] * a[i];
  }
  if (!norm) return 0;
  const scale = Math.sqrt(norm);
  for (let i = 0; i < a.length; i++) a[i] /= scale;
  return scale / Math.sqrt(a.length);
}

function counter(raw, channels, x, models, pixels, scores) {
  scores.fill(-1);
  for (const dx of [-1, 0, 1]) {
    let n = 0;
    for (let y = 534; y < 555; y++) {
      let j = (256 * y + x + dx) * channels;
      for (let k = 0; k < 14; k++, j += channels)
        pixels[n++] = Math.min(raw[j], raw[j + 1], raw[j + 2]);
    }
    if (normalize(pixels) < 15) continue;
    for (let d = 0; d < models.length; d++) {
      const model = models[d];
      let score = 0;
      for (let i = 0; i < n; i++) score += model[i] * pixels[i];
      scores[d] = Math.max(scores[d], score);
    }
  }
  let best = -1, second = -1, value = null;
  scores.forEach((score, d) => {
    if (score > best) {
      second = best;
      best = score;
      value = d;
    } else if (score > second) second = score;
  });
  return best > 0.72 && best - second > 0.055 ? value : null;
}

// The timer is not enough to identify a Turtle. Check contrasts across its
// notification icon and read the team tint separately, ignoring hero kills.
function turtleSide(raw, channels) {
  function area(x, y, w, h, tint) {
    let sum = 0;
    for (let row = 0; row < h; row++) {
      let j = ((514 + y + row) * 256 + x) * channels;
      for (let i = 0; i < w; i++, j += channels) {
        sum += tint ? raw[j + 2] - raw[j] : (raw[j] + raw[j + 1] + raw[j + 2]) / 3;
      }
    }
    return sum / (w * h);
  }
  const top = area(239, 81, 16, 4, true);
  const mid = area(235, 89, 8, 4, true);
  if (top < 25 || mid > -10 || top - mid < 55) return null;
  if (area(231, 85, 12, 4) - area(243, 85, 12, 4) < 23 ||
      area(235, 89, 4, 4) - area(235, 93, 4, 4) < 25) return null;
  const tint = area(50, 84, 18, 18, true);
  if (tint > 35) return 'Blue';
  if (tint < -4) return 'Red';
  return null;
}

export class ObjectiveTracker {
  constructor(templates) {
    this.models = templates.map(template => {
      const copy = template.slice();
      normalize(copy);
      return copy;
    });
    this.pixels = new Float32Array(14 * 21);
    this.scores = new Float32Array(10);
    this.counters = counterLayout.map(() => ({ value: null, lastStable: null }));
    this.lastTurtle = -Infinity;
    this.turtles = 0;
    this.banner = null;
    this.missing = 0;
  }

  sample(raw, channels, seconds, time) {
    if (raw.length < 256 * 646 * channels) return [];
    return this.update(counterLayout.map(([, , x]) =>
      counter(raw, channels, x, this.models, this.pixels, this.scores)),
    turtleSide(raw, channels), seconds, time);
  }

  update(values, banner, seconds, time) {
    const out = [];
    const videoSeconds = Math.round(time * 1000) / 1000;
    this.counters.forEach((s, i) => {
      const [type, side] = counterLayout[i];
      const value = values[i];
      if (value === null || (s.value !== null && value < s.value)) return;
      if (value === s.value) {
        s.lastStable = time;
        s.pending = null;
        return;
      }
      if (!s.pending || s.pending.value !== value || time - s.pending.last > 1) {
        s.pending = { value, last: time, count: 1, elapsedSeconds: seconds, videoSeconds };
        return;
      }
      const p = s.pending;
      p.last = time;
      p.count++;
      if (p.count < 3 || time - p.videoSeconds < 0.35) return;
      // Starting mid-game establishes a baseline, not a pile of phantom events.
      // A jump can only date the latest increase. Flag it for human review.
      if (s.value !== null) {
        const jumps = value - s.value;
        this.missing += jumps - 1;
        out.push({ type, side, elapsedSeconds: p.elapsedSeconds, videoSeconds: p.videoSeconds,
          check: jumps > 1 || p.videoSeconds - s.lastStable > 1.5 });
      }
      s.value = value;
      s.lastStable = time;
      s.pending = null;
    });
    if (!banner || this.turtles >= 3 || seconds - this.lastTurtle < 60) {
      this.banner = null;
    } else if (!this.banner || this.banner.side !== banner || time - this.banner.videoSeconds > 0.9) {
      this.banner = { type: 'turtle', side: banner, elapsedSeconds: seconds, videoSeconds, check: false };
    } else if (time - this.banner.videoSeconds >= 0.14) {
      out.push(this.banner);
      this.lastTurtle = this.banner.elapsedSeconds;
      this.turtles++;
      this.banner = null;
    }
    return out;
  }
}
