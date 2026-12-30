// lib/services/bankJobAudio.ts
'use client';

let ctx: AudioContext | null = null;
let musicTimer: ReturnType<typeof setInterval> | null = null;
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

function playTone(
  freq: number,
  endFreq: number,
  duration: number,
  type: OscillatorType,
  gainPeak: number,
  startOffset = 0
) {
  const c = getCtx();
  if (!c) return;
  try {
    const now = c.currentTime + startOffset;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  } catch {
    // Ignore synth failure
  }
}

export const BankJobAudio = {
  unlock: () => {
    getCtx();
  },

  playDartHit: () => {
    playTone(320, 140, 0.07, 'triangle', 0.14);
  },

  playCodeCrack: () => {
    // Mechanical tumbler pop + crisp emerald unlock arpeggio
    playTone(220, 90, 0.09, 'square', 0.08, 0);
    playTone(523.25, 523.25, 0.18, 'triangle', 0.15, 0.05);
    playTone(659.25, 659.25, 0.2, 'triangle', 0.16, 0.13);
    playTone(1046.5, 1046.5, 0.34, 'sine', 0.18, 0.21);
  },

  playBust: () => {
    // Heavy alarm lock-down buzz
    playTone(180, 95, 0.22, 'sawtooth', 0.15, 0);
    playTone(145, 72, 0.28, 'sawtooth', 0.16, 0.18);
  },

  playUrgentTick: () => {
    playTone(980, 620, 0.045, 'square', 0.06);
  },

  playVaultOpen: () => {
    // Deep heavy steel rumble + triumphant brass chord
    playTone(95, 36, 0.75, 'sawtooth', 0.16, 0);
    [261.63, 329.63, 392.0, 523.25].forEach((freq, i) => {
      playTone(freq, freq, 0.85, 'triangle', 0.13, 0.12 + i * 0.07);
    });
    playTone(783.99, 1046.5, 0.5, 'sine', 0.11, 0.45);
  },

  playSiren: () => {
    // Classic short heist alarm sweep
    [0, 0.36, 0.72].forEach((offset) => {
      playTone(520, 880, 0.18, 'sawtooth', 0.1, offset);
      playTone(880, 480, 0.18, 'sawtooth', 0.1, offset + 0.18);
    });
  },

  startMusic: () => {
    if (musicTimer || typeof window === 'undefined') return;
    // Tense pulsing heist bassline (D minor ostinato)
    const bassLine = [73.42, 73.42, 87.31, 73.42, 65.41, 65.41, 82.41, 69.3];
    musicStep = 0;
    musicTimer = setInterval(() => {
      const c = getCtx();
      if (!c || c.state !== 'running') return;
      const note = bassLine[musicStep % bassLine.length];
      playTone(note, note * 0.98, 0.24, 'triangle', 0.07);
      if (musicStep % 2 === 1) {
        playTone(1850, 1200, 0.025, 'square', 0.015);
      }
      musicStep += 1;
    }, 340);
  },

  stopMusic: () => {
    if (musicTimer) {
      clearInterval(musicTimer);
      musicTimer = null;
    }
  },
};
