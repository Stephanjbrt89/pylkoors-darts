// lib/services/soundService.ts
export type SoundCategory =
  | '180'
  | 'bust'
  | 'win'
  | 'record'
  | 'spin'
  | 'fight-start'
  | 'hit-light'
  | 'hit-heavy'
  | 'hit-critical'
  | 'heal'
  | 'combo'
  | 'ko';

const SOUND_FILES: Record<'180' | 'bust' | 'win' | 'record', string[]> = {
  '180': ['/sounds/180.mp3'],
  bust: [
    '/sounds/bust.mp3',
    '/sounds/bust_1.mp3',
    '/sounds/bust_2.mp3',
    '/sounds/bust_3.mp3',
    '/sounds/bust_4.mp3',
    '/sounds/bust_5.mp3',
    '/sounds/bust_6.mp3',
  ],
  win: [
    '/sounds/win.mp3',
    '/sounds/win_1.mp3',
    '/sounds/win_2.mp3',
    '/sounds/win_3.mp3',
    '/sounds/win_4.mp3',
    '/sounds/win_5.mp3',
  ],
  record: [
    '/sounds/record.mp3',
    '/sounds/record_1.mp3',
    '/sounds/record_2.mp3',
    '/sounds/record_3.mp3',
    '/sounds/record_4.mp3',
    '/sounds/record_5.mp3',
  ],
};

let audioCtx: AudioContext | null = null;
let unlockBound = false;
const bufferCache = new Map<string, AudioBuffer>();

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
    }
  }
  return audioCtx;
}

function unlockAudio() {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
}

if (typeof window !== 'undefined' && !unlockBound) {
  unlockBound = true;
  window.addEventListener('pointerdown', unlockAudio, { passive: true });
  window.addEventListener('keydown', unlockAudio, { passive: true });
}

function playSpinTick() {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(900, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(320, ctx.currentTime + 0.035);
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.04);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.045);
  } catch {
    // Ignore synth failure
  }
}

function getReadyCtx(): AudioContext | null {
  const ctx = getAudioContext();
  if (!ctx) return null;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  return ctx;
}

function playNoiseBurst(ctx: AudioContext, startAt: number, duration: number, freq: number, gainPeak: number) {
  const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(freq, startAt);
  filter.Q.value = 1.4;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(gainPeak, startAt);
  gain.gain.exponentialRampToValueAtTime(0.001, startAt + duration);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  source.start(startAt);
}

function playFightStart() {
  const ctx = getReadyCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    // Deep arcade brass gong + sharp strike chime
    const freqs = [146.8, 220, 293.6, 587.3];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * (idx === 0 ? 0.96 : 1.01), now + 0.55);
      gain.gain.setValueAtTime(idx === 0 ? 0.12 : 0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.7);
    });
    playNoiseBurst(ctx, now, 0.12, 1600, 0.14);
  } catch {
    // Ignore synth failure
  }
}

function playHit(severity: 'light' | 'heavy' | 'critical') {
  const ctx = getReadyCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const config =
      severity === 'critical'
        ? { startFreq: 190, endFreq: 38, duration: 0.34, punchGain: 0.32, noiseFreq: 1400, noiseGain: 0.28 }
        : severity === 'heavy'
          ? { startFreq: 165, endFreq: 44, duration: 0.24, punchGain: 0.26, noiseFreq: 1100, noiseGain: 0.22 }
          : { startFreq: 145, endFreq: 55, duration: 0.15, punchGain: 0.2, noiseFreq: 950, noiseGain: 0.16 };

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(config.startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(config.endFreq, now + config.duration);
    gain.gain.setValueAtTime(config.punchGain, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + config.duration + 0.04);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + config.duration + 0.06);

    playNoiseBurst(ctx, now, 0.1, config.noiseFreq, config.noiseGain);

    if (severity === 'critical') {
      const crack = ctx.createOscillator();
      const cGain = ctx.createGain();
      crack.type = 'sawtooth';
      crack.frequency.setValueAtTime(520, now + 0.02);
      crack.frequency.exponentialRampToValueAtTime(110, now + 0.22);
      cGain.gain.setValueAtTime(0.14, now + 0.02);
      cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      crack.connect(cGain);
      cGain.connect(ctx.destination);
      crack.start(now + 0.02);
      crack.stop(now + 0.26);
    }
  } catch {
    // Ignore synth failure
  }
}

function playHeal() {
  const ctx = getReadyCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((f, idx) => {
      const start = now + idx * 0.06;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, start);
      gain.gain.setValueAtTime(0.11, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  } catch {
    // Ignore synth failure
  }
}

function playCombo(pitchStep = 0) {
  const ctx = getReadyCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const base = 660 * Math.pow(1.12, Math.min(pitchStep, 5));
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.setValueAtTime(base * 1.25, now + 0.06);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);
  } catch {
    // Ignore synth failure
  }
}

function playKo() {
  const ctx = getReadyCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    // Heavy sub-bass drop + resonant gong ring
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(140, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.7);
    subGain.gain.setValueAtTime(0.35, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.85);

    [196, 261.6, 392, 523.2].forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(f, now + 0.02);
      osc.frequency.exponentialRampToValueAtTime(f * 0.92, now + 0.9);
      g.gain.setValueAtTime(0.06, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + 0.02);
      osc.stop(now + 1.0);
    });

    playNoiseBurst(ctx, now, 0.28, 700, 0.24);
  } catch {
    // Ignore synth failure
  }
}

async function playViaWebAudio(url: string): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => {});
  }
  if (ctx.state !== 'running') return false;

  let buffer = bufferCache.get(url);
  if (!buffer) {
    const res = await fetch(url);
    if (!res.ok) return false;
    const arrayBuffer = await res.arrayBuffer();
    buffer = await ctx.decodeAudioData(arrayBuffer);
    bufferCache.set(url, buffer);
  }

  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  gain.gain.value = 0.8;
  source.buffer = buffer;
  source.connect(gain);
  gain.connect(ctx.destination);
  source.start(0);
  return true;
}

export const SoundService = {
  unlock: unlockAudio,
  play: (category: SoundCategory, pitchStep = 0) => {
    if (typeof window === 'undefined') return;

    if (category === 'spin') {
      playSpinTick();
      return;
    }
    if (category === 'fight-start') {
      playFightStart();
      return;
    }
    if (category === 'hit-light') {
      playHit('light');
      return;
    }
    if (category === 'hit-heavy') {
      playHit('heavy');
      return;
    }
    if (category === 'hit-critical') {
      playHit('critical');
      return;
    }
    if (category === 'heal') {
      playHeal();
      return;
    }
    if (category === 'combo') {
      playCombo(pitchStep);
      return;
    }
    if (category === 'ko') {
      playKo();
      return;
    }

    const candidates = SOUND_FILES[category];
    if (!candidates || candidates.length === 0) return;
    const url = candidates[Math.floor(Math.random() * candidates.length)];

    void playViaWebAudio(url)
      .then((played) => {
        if (played) return;
        const audio = new Audio(url);
        audio.volume = 0.8;
        void audio.play().catch((err) => {
          console.warn('Audio playback blocked or failed:', url, err);
        });
      })
      .catch(() => {
        try {
          const audio = new Audio(url);
          audio.volume = 0.8;
          void audio.play().catch(() => {});
        } catch {
          // Ignore playback error
        }
      });
  },
};