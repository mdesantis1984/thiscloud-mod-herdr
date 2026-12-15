// Local measurement only: never retain samples or change transport PCM.
export const BAND_EDGES = Object.freeze([0, 125, 250, 500, 1000, 2000, 3000, 5000, 8000]);
const FFT_SIZE = 512;
const zeros = () => Array(8).fill(0);
const bounded = value => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;

export function pcmBands(samples) {
  const n = samples.length;
  if (n > FFT_SIZE) throw new Error('PCM frame limit');
  if (n < 2) return zeros();
  const real = new Float64Array(FFT_SIZE), imag = new Float64Array(FFT_SIZE);
  let mean = 0, windowEnergy = 0;
  for (let i = 0; i < n; i++) {
    real[i] = Number.isFinite(samples[i]) ? Math.max(-1, Math.min(1, samples[i] / 32768)) : 0;
    mean += real[i];
  }
  mean /= n;
  for (let i = 0; i < n; i++) {
    // Periodic Hann over the actual frame, then zero-pad; DC removal precedes windowing.
    const window = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n);
    real[i] = (real[i] - mean) * window;
    windowEnergy += window * window;
  }
  // In-place radix-2 FFT: 2304 butterflies maximum, independent of frame contents.
  for (let i = 1, j = 0; i < FFT_SIZE; i++) {
    let bit = FFT_SIZE >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [real[i], real[j]] = [real[j], real[i]];
  }
  for (let size = 2; size <= FFT_SIZE; size *= 2) {
    const stepReal = Math.cos(-2 * Math.PI / size), stepImag = Math.sin(-2 * Math.PI / size);
    for (let start = 0; start < FFT_SIZE; start += size) {
      let wr = 1, wi = 0;
      for (let k = 0; k < size / 2; k++) {
        const a = start + k, b = a + size / 2;
        const tr = wr * real[b] - wi * imag[b], ti = wr * imag[b] + wi * real[b];
        real[b] = real[a] - tr; imag[b] = imag[a] - ti;
        real[a] += tr; imag[a] += ti;
        const next = wr * stepReal - wi * stepImag;
        wi = wr * stepImag + wi * stepReal; wr = next;
      }
    }
  }
  const energy = zeros();
  for (let bin = 1, band = 0; bin <= FFT_SIZE / 2; bin++) {
    const hz = bin * 16000 / FFT_SIZE;
    while (band < 7 && hz >= BAND_EDGES[band + 1]) band++;
    // One-sided power, with Nyquist counted once; compensate Hann power, not peak gain.
    energy[band] += (bin === FFT_SIZE / 2 ? 1 : 2) * (real[bin] ** 2 + imag[bin] ** 2)
      / (FFT_SIZE * windowEnergy);
  }
  return energy.map(value => bounded(Math.sqrt(value)));
}

export class LevelMeter {
  constructor({ show, now = () => performance.now(), schedule = (fn, ms) => setInterval(fn, ms),
    unschedule = timer => clearInterval(timer) }) {
    Object.assign(this, { show, now, schedule, unschedule });
    this.generation = 0;
    this.mode = 'idle';
    this.text = '';
    this.value = zeros();
    this.target = zeros();
  }

  clear() {
    if (this.timer !== undefined) this.unschedule(this.timer);
    this.timer = undefined;
    ++this.generation;
    this.mode = 'idle';
    this.text = '';
    this.value = zeros();
    this.target = zeros();
    this.show(undefined);
  }

  state(state) {
    if (state === 'stopping' && this.mode === 'recording') {
      // Freeze the trace, not capture or final paste. The existing clock owns the exit.
      this.exitIntensity = this.intensity();
      this.value = this.visualLevels();
      this.exitAt = this.now();
      this.mode = 'fading';
      return;
    }
    // A normal STOP ACK clears the controller immediately; retain only the bounded visual exit.
    if (this.mode === 'fading' && ['stopping', 'idle', 'transcribing'].includes(state)) return;
    if (!['starting', 'recording'].includes(state)) return this.clear();
    const text = this.mode === 'starting' && state === 'recording' ? this.text : '';
    this.clear();
    this.text = text;
    this.mode = state;
    this.enterAt = this.lastTick = this.lastFrame = this.now();
    this.lastEnergy = Array(8).fill(this.now());
    this.publish();
    if (state !== 'recording') return;
    const generation = this.generation;
    this.timer = this.schedule(() => {
      if (generation !== this.generation) return;
      const now = this.now();
      if (this.mode === 'fading') {
        if (now - this.exitAt >= 200) return this.clear();
      } else {
        const dt = Math.max(0, now - this.lastTick), age = now - this.lastFrame;
        this.value = this.value.map((value, band) => {
          if (age >= 300 || now - this.lastEnergy[band] >= 300) return 0;
          // Time-domain interpolation only; frame callbacks never apply gain or decay.
          const target = this.target[band] * Math.exp(-Math.max(0, age - 50) / 120);
          const tau = target > value ? 60 : 120;
          const next = target + (value - target) * Math.exp(-dt / tau);
          return next < 0.001 ? 0 : bounded(next);
        });
      }
      this.lastTick = now;
      this.publish();
    }, 50);
  }

  intensity() {
    if (this.mode === 'fading') return this.exitIntensity * bounded(1 - (this.now() - this.exitAt) / 200);
    return this.mode === 'recording' ? bounded((this.now() - this.enterAt) / 200) : 1;
  }

  level(value) {
    if (this.mode !== 'recording') return;
    this.lastFrame = this.now();
    this.target = zeros().map((_, band) => bounded(value?.[band]));
    this.target.forEach((value, band) => { if (value > 0) this.lastEnergy[band] = this.lastFrame; });
  }

  preview(text) {
    if (!['starting', 'recording'].includes(this.mode)) return;
    this.text = text;
    this.publish();
  }

  visualLevels() {
    if (this.mode !== 'recording') return this.value;
    const now = this.now();
    // Taper the last 100ms of freshness without applying additional frame/tick decay.
    return this.value.map((value, band) => value * bounded((300 - Math.max(
      now - this.lastFrame, now - this.lastEnergy[band])) / 100));
  }

  publish() { this.show({ text: this.text, level: this.visualLevels(), intensity: this.intensity() }); }
}

export function renderMeter({ text, level, intensity = 1 }, width, theme,
  { visibleWidth, truncateToWidth, wrapTextWithAnsi, stripTerminalSequences, mixColors }) {
  width = Math.max(0, Math.floor(width));
  if (!width) return [];
  // Strip terminal commands before controls, so ANSI fragments never become visible text.
  const transcript = stripTerminalSequences(text).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
  if (width <= 4) return wrapTextWithAnsi(transcript, width).slice(-4)
    .map(line => theme.fg('muted', truncateToWidth(line, width, '')));
  const inner = width - 4;
  const row = content => {
    const clipped = truncateToWidth(content, inner, '');
    return theme.fg('border', '│ ') + clipped + ' '.repeat(Math.max(0, inner - visibleWidth(clipped))) + theme.fg('border', ' │');
  };
  // Three stacked rows of eight subcells; retain the normalized RMS display curve.
  const glyphs = ' ▁▂▃▄▅▆▇█';
  const heights = zeros().map((_, band) => Math.ceil(Math.sqrt(bounded(level?.[band])) * 24));
  // Eight adjacent cells plus one gutter; below this threshold text takes priority.
  const showGraph = inner >= 10;
  const textWidth = inner - (showGraph ? 9 : 0);
  const viewport = wrapTextWithAnsi(transcript, textWidth).slice(-4);
  // Warm red/yellow through green to cool blue/violet, using the active palette.
  const anchors = ['error', 'warning', 'success', 'mdLink', 'accent'];
  const colors = heights.map((_, band) => {
    const position = band * 4 / 7, left = Math.min(3, Math.floor(position));
    const color = mixColors(theme.colors[anchors[left]], theme.colors[anchors[left + 1]], position - left);
    // No public terminal background token: fade toward semantic dim instead of inventing black.
    return theme.colors.dim ? mixColors(theme.colors.dim, color, bounded(intensity)) : color;
  });
  const graph = [0, 1, 2, 3].map(index => {
    const bars = showGraph ? heights.map((height, band) => {
      // Rise from the bottom shared row; the top viewport row always stays blank.
      const segment = Math.max(0, Math.min(8, height - (3 - index) * 8));
      return segment > 0
        ? theme.style(glyphs[segment], { fg: colors[band], ...(theme.colors.dim ? {} : { faint: intensity < 0.5 }) })
        : ' ';
    }).join('') + ' ' : '';
    return row(bars + theme.fg('muted', truncateToWidth(viewport[index] ?? '', textWidth, '')));
  });
  return [
    theme.fg('border', '┌' + '─'.repeat(width - 2) + '┐'),
    row(theme.fg('accent', 'Dictado · Micrófono')),
    ...graph,
    theme.fg('border', '└' + '─'.repeat(width - 2) + '┘'),
  ];
}
