// lib/services/puttPuttAudio.ts
// Lightweight Web Audio synthesizer for Putt Putt SFX and cheerful island loop

let ctx: AudioContext | null = null;
let musicInterval: ReturnType<typeof setInterval> | null = null;
let musicStep = 0;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) ctx = new AudioCtx();
  }
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  return ctx;
}

function tone(
  freq: number,
  endFreq: number,
  duration: number,
  type: OscillatorType,
  gainPeak: number,
  delay = 0
) {
  const c = getCtx();
  if (!c) return;
  try {
    const t = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + duration);
    g.gain.setValueAtTime(gainPeak, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  } catch {
    // ignore audio synth error
  }
}

export const PuttPuttAudio = {
  playStroke(powerRatio: number) {
    const base = 180 + powerRatio * 140;
    tone(base, 72, 0.11, 'triangle', 0.22);
    tone(base * 2.1, base * 0.9, 0.05, 'sine', 0.08);
  },

  playWall() {
    tone(290, 140, 0.06, 'triangle', 0.12);
  },

  playBumper() {
    tone(520, 880, 0.08, 'sine', 0.2);
    tone(1040, 620, 0.12, 'triangle', 0.12, 0.02);
  },

  playSlingshot() {
    tone(240, 740, 0.11, 'sawtooth', 0.1);
    tone(480, 960, 0.09, 'triangle', 0.1, 0.03);
  },

  playSpinner() {
    tone(380, 220, 0.08, 'square', 0.07);
  },

  playBooster() {
    tone(320, 920, 0.22, 'sawtooth', 0.08);
    tone(640, 1280, 0.18, 'sine', 0.07, 0.03);
  },

  playBelt() {
    tone(220, 460, 0.16, 'triangle', 0.09);
    tone(330, 620, 0.14, 'sine', 0.05, 0.03);
  },

  playSand() {
    const c = getCtx();
    if (!c) return;
    try {
      const dur = 0.18;
      const len = Math.floor(c.sampleRate * dur);
      const buf = c.createBuffer(1, len, c.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = c.createBufferSource();
      src.buffer = buf;
      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 950;
      const g = c.createGain();
      g.gain.setValueAtTime(0.12, c.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
      src.connect(filter);
      filter.connect(g);
      g.connect(c.destination);
      src.start();
    } catch {
      // ignore
    }
  },

  playLipSkip() {
    tone(420, 290, 0.08, 'triangle', 0.16);
    tone(510, 340, 0.09, 'triangle', 0.12, 0.07);
  },

  playCupSink(isAce: boolean) {
    // Hollow cup plunk
    tone(220, 95, 0.1, 'sine', 0.24);
    tone(140, 65, 0.14, 'triangle', 0.18, 0.06);
    // Bright arcade chime
    const notes = isAce ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [523.25, 659.25, 783.99];
    notes.forEach((f, idx) => {
      tone(f, f * 1.01, isAce ? 0.34 : 0.22, 'triangle', 0.14, 0.12 + idx * 0.07);
    });
  },

  playRoundComplete() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5];
    notes.forEach((f, i) => {
      tone(f, f, i === notes.length - 1 ? 0.55 : 0.2, 'triangle', 0.13, i * 0.11);
    });
  },

  startMusic() {
    if (musicInterval || typeof window === 'undefined') return;
    // Breezy sunlit island marimba-like arpeggio
    const melody = [523.25, 659.25, 783.99, 659.25, 587.33, 739.99, 880.0, 739.99, 523.25, 659.25, 783.99, 1046.5];
    const bass = [130.81, 146.83, 164.81, 196.0];
    musicStep = 0;
    musicInterval = setInterval(() => {
      const m = melody[musicStep % melody.length];
      tone(m, m, 0.18, 'sine', 0.035);
      if (musicStep % 3 === 0) {
        const b = bass[Math.floor(musicStep / 3) % bass.length];
        tone(b, b, 0.32, 'triangle', 0.03);
      }
      musicStep++;
    }, 340);
  },

  stopMusic() {
    if (musicInterval) {
      clearInterval(musicInterval);
      musicInterval = null;
    }
  },
};
