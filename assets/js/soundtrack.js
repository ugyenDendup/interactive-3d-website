import { assetBuffer } from './assets.js';

// Looping soundtrack through Web Audio: gapless loop (leading/trailing encoder silence trimmed),
// fades in/out, and an analyser that drives the little equaliser bars in the HUD.

function trimSilence(buffer, threshold = 1e-4, maxSeconds = 0.25) {
  const data = buffer.getChannelData(0);
  const limit = Math.min(data.length, Math.round(buffer.sampleRate * maxSeconds));
  let start = 0;
  while (start < limit && Math.abs(data[start]) < threshold) start++;
  let end = data.length - 1;
  while (data.length - 1 - end < limit && end > start && Math.abs(data[end]) < threshold) end--;
  return [start / buffer.sampleRate, (end + 1) / buffer.sampleRate];
}

export class Soundtrack {
  constructor({ src, button, volume = 0.55 }) {
    this.src = src;
    this.button = button;
    this.bars = [...button.querySelectorAll('i')];
    this.label = button.querySelector('[data-sound-label]');
    this.volume = volume;
    this.playing = false;
    this.available = true;
    this.ctx = null;
    this.buffer = null;
    this.loading = null;
    this.levels = new Float32Array(this.bars.length).fill(0.25);
    button.addEventListener('click', () => this.toggle());
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) this.ctx.suspend();
      else if (this.playing) this.ctx.resume();
    });
    this.#animateBars();
  }

  async #ensure() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx();
      this.gain = this.ctx.createGain();
      this.gain.gain.value = 0;
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.smoothingTimeConstant = 0.82;
      this.freq = new Uint8Array(this.analyser.frequencyBinCount);
      this.gain.connect(this.analyser).connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    if (!this.buffer) {
      this.loading ??= assetBuffer(this.src)
        .then((data) => this.ctx.decodeAudioData(data))
        .then((buf) => { this.buffer = buf; })
        .catch((err) => {
          console.warn(`Soundtrack unavailable (${this.src}):`, err.message);
          this.available = false;
          this.button.disabled = true;
          this.button.title = 'Soundtrack unavailable';
          if (this.label) this.label.textContent = 'No sound';
        });
      await this.loading;
    }
    if (this.buffer && !this.source) {
      this.source = this.ctx.createBufferSource();
      this.source.buffer = this.buffer;
      this.source.loop = true;
      const [start, end] = trimSilence(this.buffer);
      this.source.loopStart = start;
      this.source.loopEnd = end;
      this.source.connect(this.gain);
      this.source.start(0, start);
    }
  }

  async play() {
    this.playing = true;
    this.#syncUI();
    await this.#ensure();
    if (!this.available || !this.playing) return;
    const g = this.gain.gain;
    const now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(this.volume, now + 1.6);
  }

  pause() {
    this.playing = false;
    this.#syncUI();
    if (!this.ctx) return;
    const g = this.gain.gain;
    const now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + 0.6);
  }

  toggle() {
    if (!this.available) return;
    if (this.playing) this.pause();
    else this.play();
  }

  #syncUI() {
    this.button.setAttribute('aria-pressed', String(this.playing));
    if (this.label) this.label.textContent = this.playing ? 'Sound on' : 'Sound off';
  }

  #animateBars() {
    const frame = () => {
      if (this.analyser && this.ctx.state === 'running') this.analyser.getByteFrequencyData(this.freq);
      const n = this.bars.length;
      for (let i = 0; i < n; i++) {
        let target = 0.25;
        if (this.playing && this.freq) {
          const bin = Math.min(this.freq.length - 1, 1 + Math.round((i / (n - 1)) ** 1.6 * 14));
          target = 0.2 + (this.freq[bin] / 255) * 0.8;
        }
        this.levels[i] += (target - this.levels[i]) * 0.25;
        this.bars[i].style.transform = `scaleY(${this.levels[i].toFixed(3)})`;
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
}
