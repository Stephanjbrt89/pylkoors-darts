'use client';

export interface FightCallout {
  key: number;
  text: string;
  subtext?: string;
  tone: 'round' | 'fight' | 'combo' | 'critical' | 'ko' | 'perfect';
}

const TONE_STYLES: Record<
  FightCallout['tone'],
  { text: string; bar: string; sub: string }
> = {
  round: {
    text: 'from-slate-100 via-white to-slate-300',
    bar: 'from-transparent via-slate-900/80 to-transparent border-white/25',
    sub: 'text-amber-300',
  },
  fight: {
    text: 'from-amber-200 via-yellow-400 to-orange-500',
    bar: 'from-transparent via-red-900/80 to-transparent border-amber-400/60',
    sub: 'text-white',
  },
  combo: {
    text: 'from-cyan-200 via-sky-300 to-blue-400',
    bar: 'from-transparent via-slate-950/75 to-transparent border-sky-400/50',
    sub: 'text-amber-300',
  },
  critical: {
    text: 'from-yellow-200 via-amber-400 to-red-500',
    bar: 'from-transparent via-red-950/85 to-transparent border-amber-300/70',
    sub: 'text-yellow-200',
  },
  ko: {
    text: 'from-red-300 via-red-500 to-amber-400',
    bar: 'from-transparent via-black/90 to-transparent border-red-500/80',
    sub: 'text-amber-300',
  },
  perfect: {
    text: 'from-yellow-100 via-amber-300 to-yellow-500',
    bar: 'from-transparent via-amber-950/85 to-transparent border-yellow-300/80',
    sub: 'text-white',
  },
};

export function FightCalloutOverlay({ callout }: { callout: FightCallout | null }) {
  if (!callout) return null;
  const style = TONE_STYLES[callout.tone];

  return (
    <div className="pointer-events-none fixed inset-0 z-[140] flex items-center justify-center overflow-hidden">
      <div
        key={callout.key}
        className="animate-callout-slam flex flex-col items-center justify-center px-16 py-4"
      >
        <div
          className={`absolute inset-x-[-20vw] h-[72%] bg-gradient-to-r ${style.bar} border-y-2 backdrop-blur-[1px] -z-10`}
        />
        <span
          className={`font-arcade italic font-black uppercase leading-none tracking-tight text-transparent bg-clip-text bg-gradient-to-b ${style.text} ${
            callout.tone === 'ko' || callout.tone === 'fight'
              ? 'text-8xl sm:text-9xl md:text-[11rem]'
              : 'text-6xl sm:text-7xl md:text-8xl'
          }`}
          style={{
            filter: 'drop-shadow(0 8px 0 rgba(0,0,0,0.85)) drop-shadow(0 0 28px rgba(0,0,0,0.65))',
          }}
        >
          {callout.text}
        </span>
        {callout.subtext && (
          <span
            className={`font-arcade italic font-extrabold uppercase tracking-[0.28em] text-xl sm:text-2xl mt-1 ${style.sub}`}
            style={{ textShadow: '0 3px 0 rgba(0,0,0,0.9)' }}
          >
            {callout.subtext}
          </span>
        )}
      </div>
    </div>
  );
}
